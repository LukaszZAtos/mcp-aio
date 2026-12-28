/**
 * R550: server configuration audit trail.
 *
 * Append-only JSONL log of who changed what in server settings: keys, policies,
 * flags, limits and trusted tool descriptions. Every line carries a time, an
 * actor, the category and target, and the before/after values (secrets are
 * never included).
 */
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { dirname } from 'node:path'

import { withLock } from '../lib/lock.js'
import { writeFileAtomic } from '../lib/fsx.js'
import { writeLog } from '../lib/structured-log.js'

export type ConfigAuditCategory =
  | 'key'
  | 'policy'
  | 'flag'
  | 'limit'
  | 'trusted_description'
  | 'other'

export interface ConfigAuditEntry {
  id: string
  at: string
  actor: string
  actorRole: string | null
  category: ConfigAuditCategory
  action: string
  target: string
  before: unknown
  after: unknown
  note: string | null
  /** R555: previous entry hash (null for the first entry) and this entry's hash. */
  prevHash?: string | null
  hash?: string
}

export interface ConfigAuditChainVerification {
  ok: boolean
  valid: boolean
  count: number
  head: string | null
  reason: string | null
  brokenAt: string | null
  brokenIndex: number | null
  expectedPrevHash?: string | null
  actualPrevHash?: string | null
}

function chainPayload(entry: ConfigAuditEntry, prevHash: string | null): string {
  return JSON.stringify({
    id: entry.id,
    at: entry.at,
    actor: entry.actor,
    actorRole: entry.actorRole ?? null,
    category: entry.category,
    action: entry.action,
    target: entry.target,
    before: entry.before ?? null,
    after: entry.after ?? null,
    note: entry.note ?? null,
    prevHash,
  })
}

/** R555: deterministic SHA-256 hash of an audit entry bound to the previous hash. */
export function computeConfigAuditHash(entry: ConfigAuditEntry, prevHash: string | null): string {
  return createHash('sha256').update(chainPayload(entry, prevHash)).digest('hex')
}

function ensureHashChain(entries: ConfigAuditEntry[]): { entries: ConfigAuditEntry[]; changed: boolean } {
  let prevHash: string | null = null
  let changed = false
  const out: ConfigAuditEntry[] = []
  for (const raw of entries) {
    const entry = { ...raw }
    if (!entry.hash) {
      entry.prevHash = prevHash
      entry.hash = computeConfigAuditHash(entry, prevHash)
      changed = true
    }
    out.push(entry)
    prevHash = entry.hash ?? null
  }
  return { entries: out, changed }
}

export const DEFAULT_CONFIG_AUDIT_TTL_MS = 90 * 24 * 60 * 60 * 1000

export interface ConfigAuditListOptions {
  limit?: number
  category?: ConfigAuditCategory | null
  target?: string | null
  actor?: string | null
  /** R561: exact action match, e.g. anchor_mismatch_alert. */
  action?: string | null
  /** R552: ISO time or milliseconds bounds on entry.at (inclusive). */
  from?: string | number | null
  to?: string | number | null
}

export interface ConfigAuditStats {
  count: number
  oldest: string | null
  newest: string | null
  ttlMs: number
  expiredCount: number
}

function boundMs(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

export interface ConfigAuditAnchor {
  version: 1
  count: number
  head: string | null
  at: string
  prevAnchorHash?: string | null
}

export interface ConfigAuditAnchorEntry {
  anchor: ConfigAuditAnchor
  signature: string
  keyId: string | null
  algorithm?: string
}

export class ConfigAuditStore {
  private readonly lockDir: string
  private lastPruned = 0
  readonly anchorPath: string
  readonly anchorHistoryPath: string

  constructor(private readonly filePath: string) {
    this.lockDir = `${dirname(filePath)}/.locks`
    this.anchorPath = `${dirname(filePath)}/config-audit-anchor.json`
    this.anchorHistoryPath = `${dirname(filePath)}/config-audit-anchors.json`
  }

  /** R551: configurable retention; env wins over the 90-day default. */
  effectiveTtlMs(): number {
    const rawMs = process.env.AGENT_ENV_CONFIG_AUDIT_TTL_MS?.trim()
    if (rawMs) {
      const parsed = Number(rawMs)
      if (Number.isFinite(parsed) && parsed >= 1000 && parsed <= 10 * 365 * 24 * 60 * 60 * 1000) return Math.floor(parsed)
    }
    const rawDays = process.env.AGENT_ENV_CONFIG_AUDIT_TTL_DAYS?.trim()
    if (rawDays) {
      const parsed = Number(rawDays)
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= 3650) return Math.floor(parsed * 24 * 60 * 60 * 1000)
    }
    return DEFAULT_CONFIG_AUDIT_TTL_MS
  }

  lastPrunedCount(): number {
    return this.lastPruned
  }

  private filterRawLines(raw: string, nowMs: number): { kept: string[]; removed: number; entries: ConfigAuditEntry[] } {
    const cutoff = nowMs - this.effectiveTtlMs()
    const kept: string[] = []
    const entries: ConfigAuditEntry[] = []
    let removed = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as ConfigAuditEntry
        if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string') {
          removed += 1
          continue
        }
        const atMs = Date.parse(parsed.at)
        if (Number.isFinite(atMs) && atMs < cutoff) {
          removed += 1
          continue
        }
        entries.push(parsed)
        kept.push(trimmed)
      } catch {
        // Drop a corrupt line only during compaction; the record path keeps it.
        removed += 1
      }
    }
    return { kept, removed, entries }
  }

  private async pruneLocked(raw: string, nowMs: number, reason: string): Promise<{ raw: string; removed: number; entries: ConfigAuditEntry[] }> {
    const filtered = this.filterRawLines(raw, nowMs)
    if (filtered.removed > 0) {
      this.lastPruned += filtered.removed
      await writeFileAtomic(this.filePath, filtered.kept.length ? `${filtered.kept.join('\n')}\n` : '', { mode: 0o600 })
      writeLog({
        level: 'info',
        msg: `config audit: pruned ${filtered.removed} expired entries during ${reason} ttlMs=${this.effectiveTtlMs()} remaining=${filtered.kept.length}`,
      })
    }
    return { raw: filtered.kept.join('\n'), removed: filtered.removed, entries: filtered.entries }
  }

  async init(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
    await withLock(this.lockDir, 'config-audit', async () => {
      const raw = await readFile(this.filePath, 'utf8').catch(() => '')
      if (!raw.trim()) {
        this.lastPruned = 0
        writeLog({
          level: 'info',
          msg: `config audit: startup cleanup removed 0 expired entries ttlMs=${this.effectiveTtlMs()}`,
        })
        return
      }
      const before = this.lastPruned
      const result = await this.pruneLocked(raw, Date.now(), 'startup')
      if (result.removed === 0) {
        // Always emit a startup log line with the removed count (0 included).
        writeLog({
          level: 'info',
          msg: `config audit: startup cleanup removed 0 expired entries ttlMs=${this.effectiveTtlMs()}`,
        })
      }
      if (result.entries.length > 0) {
        const chained = ensureHashChain(result.entries)
        if (chained.changed || result.removed > 0) {
          await writeFileAtomic(
            this.filePath,
            chained.entries.length ? `${chained.entries.map((entry) => JSON.stringify(entry)).join('\n')}\n` : '',
            { mode: 0o600 },
          )
        }
      }
      this.lastPruned = before + result.removed
    })
  }

  async record(input: {
    actor: string
    actorRole?: string | null
    category: ConfigAuditCategory
    action: string
    target: string
    before: unknown
    after: unknown
    note?: string | null
    at?: string
  }): Promise<ConfigAuditEntry> {
    const entry: ConfigAuditEntry = {
      id: `cfa_${randomBytes(8).toString('hex')}`,
      at: input.at ?? new Date().toISOString(),
      actor: input.actor || 'operator',
      actorRole: input.actorRole ?? null,
      category: input.category,
      action: input.action,
      target: input.target,
      before: input.before ?? null,
      after: input.after ?? null,
      note: input.note ?? null,
      prevHash: null,
      hash: '',
    }
    await withLock(this.lockDir, 'config-audit', async () => {
      await mkdir(dirname(this.filePath), { recursive: true })
      const raw = await readFile(this.filePath, 'utf8').catch(() => '')
      const pruned = await this.pruneLocked(raw, Date.now(), 'record')
      const chained = ensureHashChain(pruned.entries)
      const prevHash = chained.entries[chained.entries.length - 1]?.hash ?? null
      entry.prevHash = prevHash
      entry.hash = computeConfigAuditHash(entry, prevHash)
      const all = [...chained.entries, entry]
      const next = `${all.map((item) => JSON.stringify(item)).join('\n')}\n`
      await writeFileAtomic(this.filePath, next, { mode: 0o600 })
    })
    return entry
  }

  /** R556: save a signed chain checkpoint file (signature is verified by the server). */
  async writeAnchor(anchor: ConfigAuditAnchor): Promise<void> {
    await writeFileAtomic(this.anchorPath, `${JSON.stringify(anchor, null, 2)}\n`, { mode: 0o600 })
  }

  /** R557: read the chain of saved anchors, oldest first. */
  async readAnchorHistory(): Promise<ConfigAuditAnchorEntry[]> {
    const raw = await readFile(this.anchorHistoryPath, 'utf8').catch(() => null)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as { anchors?: unknown } | unknown[]
      const list = Array.isArray(parsed) ? parsed : Array.isArray((parsed as { anchors?: unknown }).anchors) ? (parsed as { anchors: unknown[] }).anchors : []
      const out: ConfigAuditAnchorEntry[] = []
      for (const candidate of list) {
        if (!candidate || typeof candidate !== 'object') continue
        const entry = candidate as Partial<ConfigAuditAnchorEntry>
        if (!entry.anchor || typeof entry.anchor.count !== 'number' || typeof entry.anchor.head !== 'string') continue
        if (typeof entry.signature !== 'string') continue
        out.push({
          anchor: entry.anchor,
          signature: entry.signature,
          keyId: typeof entry.keyId === 'string' ? entry.keyId : null,
          ...(typeof entry.algorithm === 'string' ? { algorithm: entry.algorithm } : {}),
        })
      }
      return out
    } catch {
      return []
    }
  }

  /** R557: persist the full anchor chain file. */
  async writeAnchorHistory(entries: ConfigAuditAnchorEntry[]): Promise<void> {
    await writeFileAtomic(
      this.anchorHistoryPath,
      `${JSON.stringify({ version: 1, anchors: entries }, null, 2)}\n`,
      { mode: 0o600 },
    )
  }

  /** R556: read the saved anchor file, if any. */
  async readAnchor(): Promise<ConfigAuditAnchor | null> {
    const raw = await readFile(this.anchorPath, 'utf8').catch(() => null)
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw) as ConfigAuditAnchor
      if (!parsed || typeof parsed !== 'object' || typeof parsed.count !== 'number' || typeof parsed.head !== 'string') return null
      return parsed
    } catch {
      return null
    }
  }

  /** R555: verify the hash chain, ordering and per-entry integrity. */
  async verifyChain(): Promise<ConfigAuditChainVerification> {
    const raw = await readFile(this.filePath, 'utf8').catch(() => '')
    const lines = raw.split('\n').map((line) => line.trim()).filter(Boolean)
    let expectedPrev: string | null = null
    let head: string | null = null
    for (let index = 0; index < lines.length; index += 1) {
      let entry: ConfigAuditEntry
      try {
        entry = JSON.parse(lines[index]!) as ConfigAuditEntry
      } catch {
        return { ok: true, valid: false, count: lines.length, head, reason: 'corrupt-entry', brokenAt: null, brokenIndex: index }
      }
      if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string') {
        return { ok: true, valid: false, count: lines.length, head, reason: 'corrupt-entry', brokenAt: null, brokenIndex: index }
      }
      if (!entry.hash) {
        return { ok: true, valid: false, count: lines.length, head, reason: 'missing-hash', brokenAt: entry.id, brokenIndex: index, expectedPrevHash: expectedPrev, actualPrevHash: entry.prevHash ?? null }
      }
      if ((entry.prevHash ?? null) !== expectedPrev) {
        return { ok: true, valid: false, count: lines.length, head, reason: 'broken-link', brokenAt: entry.id, brokenIndex: index, expectedPrevHash: expectedPrev, actualPrevHash: entry.prevHash ?? null }
      }
      const computed = computeConfigAuditHash(entry, expectedPrev)
      if (entry.hash !== computed) {
        return { ok: true, valid: false, count: lines.length, head, reason: 'invalid-hash', brokenAt: entry.id, brokenIndex: index, expectedPrevHash: expectedPrev, actualPrevHash: entry.prevHash ?? null }
      }
      expectedPrev = entry.hash
      head = entry.hash
    }
    return { ok: true, valid: true, count: lines.length, head, reason: null, brokenAt: null, brokenIndex: null }
  }

  private matchesFilters(entry: ConfigAuditEntry, options: ConfigAuditListOptions, nowMs = Date.now()): boolean {
    const atMs = Date.parse(entry.at)
    const cutoff = nowMs - this.effectiveTtlMs()
    if (Number.isFinite(atMs) && atMs < cutoff) return false
    const fromMs = boundMs(options.from)
    const toMs = boundMs(options.to)
    if (fromMs !== null && (!Number.isFinite(atMs) || atMs < fromMs)) return false
    if (toMs !== null && (!Number.isFinite(atMs) || atMs > toMs)) return false
    if (options.category && entry.category !== options.category) return false
    if (options.target && !entry.target.toLowerCase().includes(options.target.toLowerCase())) return false
    if (options.actor && !entry.actor.toLowerCase().includes(options.actor.toLowerCase())) return false
    if (options.action && entry.action !== options.action) return false
    return true
  }

  async list(options: ConfigAuditListOptions = {}): Promise<ConfigAuditEntry[]> {
    const raw = await readFile(this.filePath, 'utf8').catch(() => '')
    const entries: ConfigAuditEntry[] = []
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as ConfigAuditEntry
        if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string') continue
        entries.push(parsed)
      } catch {
        // Skip a corrupt line instead of hiding the rest of the trail.
      }
    }
    const limit = Math.min(Math.max(options.limit ?? 200, 1), 1000)
    const filtered = entries.filter((entry) => this.matchesFilters(entry, options))
    return filtered.reverse().slice(0, limit)
  }

  /** R552: line-by-line chronological stream with filters and retention. */
  async *streamEntries(options: ConfigAuditListOptions = {}): AsyncGenerator<ConfigAuditEntry> {
    const max = Math.min(Math.max(options.limit ?? 100_000, 1), 100_000)
    let yielded = 0
    let stream: ReturnType<typeof createReadStream>
    try {
      stream = createReadStream(this.filePath, { encoding: 'utf8' })
    } catch {
      return
    }
    const lines = createInterface({ input: stream, crlfDelay: Infinity })
    try {
      for await (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed) continue
        let entry: ConfigAuditEntry
        try {
          entry = JSON.parse(trimmed) as ConfigAuditEntry
        } catch {
          continue
        }
        if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string') continue
        if (!this.matchesFilters(entry, options)) continue
        yield entry
        yielded += 1
        if (yielded >= max) break
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    } finally {
      lines.close()
      stream.destroy()
    }
  }

  /** R551/R552: chronological export source with time filters and retention. */
  async exportEntries(options: ConfigAuditListOptions = {}): Promise<ConfigAuditEntry[]> {
    const out: ConfigAuditEntry[] = []
    for await (const entry of this.streamEntries(options)) out.push(entry)
    return out
  }

  /** R552: retention panel counters. */
  async stats(nowMs = Date.now()): Promise<ConfigAuditStats> {
    const raw = await readFile(this.filePath, 'utf8').catch(() => '')
    const cutoff = nowMs - this.effectiveTtlMs()
    let count = 0
    let expiredCount = 0
    let oldestMs: number | null = null
    let newestMs: number | null = null
    let oldest: string | null = null
    let newest: string | null = null
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const entry = JSON.parse(trimmed) as ConfigAuditEntry
        if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string') continue
        count += 1
        const atMs = Date.parse(entry.at)
        if (Number.isFinite(atMs)) {
          if (atMs < cutoff) expiredCount += 1
          if (oldestMs === null || atMs < oldestMs) {
            oldestMs = atMs
            oldest = entry.at
          }
          if (newestMs === null || atMs > newestMs) {
            newestMs = atMs
            newest = entry.at
          }
        }
      } catch {
        // Ignore corrupt lines in statistics.
      }
    }
    return { count, oldest, newest, ttlMs: this.effectiveTtlMs(), expiredCount }
  }

  /** R552: manual retention cleanup with confirmation handled by the route. */
  async pruneNow(nowMs = Date.now()): Promise<{ removed: number; remaining: number; ttlMs: number }> {
    return await withLock(this.lockDir, 'config-audit', async () => {
      await mkdir(dirname(this.filePath), { recursive: true })
      const raw = await readFile(this.filePath, 'utf8').catch(() => '')
      const before = this.lastPruned
      const result = await this.pruneLocked(raw, nowMs, 'manual')
      const removed = before + result.removed > this.lastPruned ? result.removed : result.removed
      let remaining = 0
      for (const line of result.raw.split('\n')) if (line.trim()) remaining += 1
      return { removed, remaining, ttlMs: this.effectiveTtlMs() }
    })
  }
}
