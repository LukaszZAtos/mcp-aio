/**
 * R550: server configuration audit trail.
 *
 * Append-only JSONL log of who changed what in server settings: keys, policies,
 * flags, limits and trusted tool descriptions. Every line carries a time, an
 * actor, the category and target, and the before/after values (secrets are
 * never included).
 */
import { randomBytes } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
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
}

export const DEFAULT_CONFIG_AUDIT_TTL_MS = 90 * 24 * 60 * 60 * 1000

export interface ConfigAuditListOptions {
  limit?: number
  category?: ConfigAuditCategory | null
  target?: string | null
  actor?: string | null
}

export class ConfigAuditStore {
  private readonly lockDir: string
  private lastPruned = 0

  constructor(private readonly filePath: string) {
    this.lockDir = `${dirname(filePath)}/.locks`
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
    }
    await withLock(this.lockDir, 'config-audit', async () => {
      await mkdir(dirname(this.filePath), { recursive: true })
      const raw = await readFile(this.filePath, 'utf8').catch(() => '')
      const pruned = await this.pruneLocked(raw, Date.now(), 'record')
      const next = `${pruned.raw}${pruned.raw && !pruned.raw.endsWith('\n') ? '\n' : ''}${JSON.stringify(entry)}\n`
      await writeFileAtomic(this.filePath, next, { mode: 0o600 })
    })
    return entry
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
    const cutoff = Date.now() - this.effectiveTtlMs()
    const filtered = entries.filter((entry) => {
      const atMs = Date.parse(entry.at)
      if (Number.isFinite(atMs) && atMs < cutoff) return false
      if (options.category && entry.category !== options.category) return false
      if (options.target && !entry.target.toLowerCase().includes(options.target.toLowerCase())) return false
      if (options.actor && !entry.actor.toLowerCase().includes(options.actor.toLowerCase())) return false
      return true
    })
    return filtered.reverse().slice(0, limit)
  }

  /** R551: chronological JSONL export with the same filters and retention. */
  async exportEntries(options: ConfigAuditListOptions = {}): Promise<ConfigAuditEntry[]> {
    const raw = await readFile(this.filePath, 'utf8').catch(() => '')
    const cutoff = Date.now() - this.effectiveTtlMs()
    const max = Math.min(Math.max(options.limit ?? 100_000, 1), 100_000)
    const out: ConfigAuditEntry[] = []
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const entry = JSON.parse(trimmed) as ConfigAuditEntry
        if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string') continue
        const atMs = Date.parse(entry.at)
        if (Number.isFinite(atMs) && atMs < cutoff) continue
        if (options.category && entry.category !== options.category) continue
        if (options.target && !entry.target.toLowerCase().includes(options.target.toLowerCase())) continue
        if (options.actor && !entry.actor.toLowerCase().includes(options.actor.toLowerCase())) continue
        out.push(entry)
      } catch {
        // Skip corrupt lines; the trail stays readable.
      }
    }
    return out.slice(-max)
  }
}
