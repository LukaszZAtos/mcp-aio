import { createHash } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { safeHead, safeSlice, safeTail } from '../lib/text-safety.js'
import { corruptionSummary, quarantineDirFor, quarantineFile, type CorruptSummary } from './quarantine.js'

const ARTIFACT_ID_RE = /^art_[a-f0-9]{16}$/

/** R86: default artifact housekeeping limits; configured through AGENT_ENV_*. */
export const DEFAULT_ARTIFACT_TTL_MS = 24 * 3600_000
export const DEFAULT_MAX_ARTIFACT_BYTES = 24 * 1024 * 1024 // one complete result may be at most 24 MB
export const DEFAULT_MAX_ARTIFACT_STORE_BYTES = 128 * 1024 * 1024
export const DEFAULT_MAX_ARTIFACT_ENTRIES = 200

export interface ArtifactStoreOptions {
  now?: () => number
  ttlMs?: number
  maxArtifactBytes?: number
  maxTotalBytes?: number
  maxEntries?: number
  /** R89: lightweight change notifications for the Events extension. */
  onEvent?: (input: {
    name: 'artifact.created' | 'artifact.deleted'
    ownerId: string | null
    data: Record<string, unknown>
  }) => Promise<void> | void
}

/** Who asks for an artifact. An operator (console / local studio) sees all. */
export interface ArtifactAccess {
  ownerId?: string | null
  operator?: boolean
}

/** The result was larger than the artifact store can keep complete. */
export class ArtifactTooLargeError extends Error {
  readonly code = 'RESULT_TOO_LARGE'
  readonly totalBytes: number
  readonly limitBytes: number
  constructor(totalBytes: number, limitBytes: number, reason: string) {
    super(
      `The complete result is ${totalBytes} bytes, above the artifact limit of ${limitBytes} bytes (${reason}). Narrow the request (smaller limit or range, a filter, or a smaller page) and retry.`,
    )
    this.name = 'ArtifactTooLargeError'
    this.totalBytes = totalBytes
    this.limitBytes = limitBytes
  }
}

export interface ArtifactRecord {
  id: string
  sha256: string
  tool: string
  sessionId: string
  agent: string
  /** R86: token/caller that created the artifact; other callers cannot read it. */
  ownerId?: string | null
  argsPreview: string
  totalChars: number
  totalBytes: number
  totalLines: number
  inlineCharsReturned: number
  savedChars: number
  savedEstimatedTokens: number
  previewHead: string
  previewTail: string
  createdAt: string
  lastAccessedAt: string
  /** R86: expired artifacts are removed by the next store operation. */
  expiresAt?: string | null
}

interface ArtifactIndexFile {
  version: 1
  artifacts: ArtifactRecord[]
}

export interface ArtifactReadResult {
  artifact: ArtifactRecord
  offsetLine: number
  limitLines: number
  returnedLines: number
  totalLines: number
  hasMore: boolean
  nextOffsetLine: number | null
  content: string
  maxChars: number
  totalChars: number
  totalBytes: number
  returnedChars: number
  truncated: boolean
  lineTruncated: boolean
}

export interface ArtifactGrepMatch {
  lineNumber: number
  line: string
  before: string[]
  after: string[]
}

export interface ArtifactGrepResult {
  artifact: ArtifactRecord
  pattern: string
  regex: boolean
  matches: ArtifactGrepMatch[]
  totalMatches: number
  truncated: boolean
}

export interface ArtifactStoreStats {
  totalArtifacts: number
  totalBytesStored: number
  totalSavedChars: number
  totalSavedEstimatedTokens: number
}

function assertValidArtifactId(id: string): string {
  const clean = id.trim()
  if (!ARTIFACT_ID_RE.test(clean)) {
    throw new Error(`Invalid artifact id "${clean}". Expected the format art_<16 hex characters>.`)
  }
  return clean
}

function isUnsafeRegexPattern(pattern: string): boolean {
  // Reject nested quantifiers / catastrophic backtracking constructs
  if (pattern.length > 200) return true
  if (/\([^)]*[+*][^)]*\)[+*?]/.test(pattern)) return true
  if (/([+*?])\1/.test(pattern)) return true
  return false
}

function positiveInt(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback
}

/**
 * An artifact belongs to the caller that caused it. A caller with an ownerId
 * sees only its own artifacts; the operator (console, tests, local server
 * without a token) sees all. A legacy record without ownerId is operator-only.
 */
export function canAccessArtifact(record: ArtifactRecord, access?: ArtifactAccess): boolean {
  if (!access || access.operator) return true
  const owner = access.ownerId ?? null
  if (!owner) return true
  return typeof record.ownerId === 'string' && record.ownerId === owner
}

export class ArtifactSpillStore {
  private readonly dir: string
  private readonly indexFile: string
  private readonly ttlMs: number
  private readonly maxArtifactBytes: number
  private readonly maxTotalBytes: number
  private readonly maxEntries: number
  private readonly now: () => number
  private readonly onEvent: ArtifactStoreOptions['onEvent']

  constructor(dir: string, options: ArtifactStoreOptions = {}) {
    this.dir = resolve(dir)
    this.indexFile = join(this.dir, 'index.json')
    this.ttlMs = positiveInt(options.ttlMs, DEFAULT_ARTIFACT_TTL_MS)
    this.maxArtifactBytes = positiveInt(options.maxArtifactBytes, DEFAULT_MAX_ARTIFACT_BYTES)
    this.maxTotalBytes = positiveInt(options.maxTotalBytes, DEFAULT_MAX_ARTIFACT_STORE_BYTES)
    this.maxEntries = positiveInt(options.maxEntries, DEFAULT_MAX_ARTIFACT_ENTRIES)
    this.onEvent = options.onEvent
    this.now = options.now ?? (() => Date.now())
  }

  private get lockDir(): string {
    return join(this.dir, '.locks')
  }

  private async notify(name: 'artifact.created' | 'artifact.deleted', ownerId: string | null, data: Record<string, unknown>): Promise<void> {
    if (!this.onEvent) return
    try {
      await this.onEvent({ name, ownerId, data })
    } catch {
      // Event logging never fails an artifact operation.
    }
  }

  private payloadPath(id: string): string {
    const safeId = assertValidArtifactId(id)
    const target = resolve(this.dir, `${safeId}.txt`)
    if (!target.startsWith(`${this.dir}${sep}`)) {
      throw new Error('The artifact path is outside the target directory.')
    }
    return target
  }

  async init(): Promise<void> {
    await ensureDir(this.dir)
    await ensureDir(this.lockDir)
    await this.pruneExpired()
  }

  /** Unreadable artifact index of this store, already moved out of the way. */
  corruption(): CorruptSummary {
    return corruptionSummary('artifacts')
  }

  /** Reads the index once so an unreadable one moves to quarantine at startup. */
  async scanCorruption(): Promise<CorruptSummary> {
    await this.loadIndex()
    return this.corruption()
  }

  private async quarantineIndex(reason: 'invalid JSON' | 'record does not match the schema'): Promise<void> {
    await quarantineFile({
      store: 'artifacts',
      key: 'index',
      file: this.indexFile,
      reason,
      quarantineDir: quarantineDirFor(this.dir, 'artifacts'),
    })
  }

  private async loadIndex(): Promise<ArtifactRecord[]> {
    const raw = await readTextFile(this.indexFile)
    if (!raw) return []
    let parsed: Partial<ArtifactIndexFile>
    try {
      parsed = JSON.parse(raw) as Partial<ArtifactIndexFile>
    } catch {
      await this.quarantineIndex('invalid JSON')
      return []
    }
    if (!Array.isArray(parsed.artifacts)) {
      await this.quarantineIndex('record does not match the schema')
      return []
    }
    const valid = parsed.artifacts.filter(
      (item): item is ArtifactRecord => Boolean(item) && typeof item.id === 'string' && ARTIFACT_ID_RE.test(item.id),
    )
    if (valid.length !== parsed.artifacts.length) {
      // Do not drop a bad entry on the floor: keep the whole index for recovery.
      await this.quarantineIndex('record does not match the schema')
      return []
    }
    return valid
  }

  private async saveIndex(artifacts: ArtifactRecord[]): Promise<void> {
    const payload: ArtifactIndexFile = {
      version: 1,
      artifacts,
    }
    await writeFileAtomic(this.indexFile, `${JSON.stringify(payload, null, 2)}\n`)
  }

  private expired(record: ArtifactRecord, nowMs: number): boolean {
    if (typeof record.expiresAt !== 'string' || !record.expiresAt) return false
    const expires = Date.parse(record.expiresAt)
    return Number.isFinite(expires) && expires <= nowMs
  }

  /** Removes expired artifacts and their files. Safe to call at any time. */
  async pruneExpired(): Promise<number> {
    return withLock(this.lockDir, 'artifacts', async () => {
      const list = await this.loadIndex()
      const nowMs = this.now()
      const kept: ArtifactRecord[] = []
      let removed = 0
      for (const record of list) {
        if (this.expired(record, nowMs)) {
          await rm(this.payloadPath(record.id), { force: true }).catch(() => undefined)
          removed += 1
        } else {
          kept.push(record)
        }
      }
      if (removed > 0) await this.saveIndex(kept)
      return removed
    })
  }

  private async pruneUnauthorized(records: ArtifactRecord[], access?: ArtifactAccess): Promise<ArtifactRecord[]> {
    if (!access || access.operator) return records
    return records.filter((record) => canAccessArtifact(record, access))
  }

  async spill(input: {
    tool: string
    sessionId: string
    agent: string
    ownerId?: string | null
    argsPreview: string
    content: string
    inlineCharsReturned: number
    previewHeadChars?: number
    previewTailChars?: number
  }): Promise<{ artifact: ArtifactRecord; deduplicated: boolean }> {
    const bytes = Buffer.byteLength(input.content, 'utf8')
    if (bytes > this.maxArtifactBytes) {
      throw new ArtifactTooLargeError(bytes, this.maxArtifactBytes, 'one artifact')
    }
    if (bytes > this.maxTotalBytes) {
      throw new ArtifactTooLargeError(bytes, this.maxTotalBytes, 'artifact store capacity')
    }
    const content = input.content
    const sha256 = createHash('sha256').update(content, 'utf8').digest('hex')
    const ownerId = input.ownerId ?? null
    // Include the owner in the id: two callers with identical content never
    // share (or overwrite) each other's artifact.
    const id = `art_${createHash('sha256').update(`${ownerId ?? 'operator'}|${sha256}`, 'utf8').digest('hex').slice(0, 16)}`
    const nowMs = this.now()
    const now = new Date(nowMs).toISOString()
    const expiresAt = new Date(nowMs + this.ttlMs).toISOString()
    const totalChars = content.length
    const totalBytes = bytes
    const totalLines = content.length === 0 ? 0 : content.split('\n').length
    const savedChars = Math.max(0, totalChars - Math.max(0, input.inlineCharsReturned))
    const savedEstimatedTokens = Math.ceil(savedChars / 4)
    const headLen = Math.min(Math.max(input.previewHeadChars ?? 1_200, 200), 4_000)
    const tailLen = Math.min(Math.max(input.previewTailChars ?? 600, 100), 2_000)
    const previewHead = safeHead(content, headLen)
    const previewTail = totalChars > headLen + tailLen ? safeTail(content, tailLen) : ''

    return withLock(this.lockDir, 'artifacts', async () => {
      await ensureDir(this.dir)
      const rawList = await this.loadIndex()
      const live = rawList.filter((record) => !this.expired(record, nowMs))
      for (const expired of rawList) {
        if (this.expired(expired, nowMs)) {
          await rm(this.payloadPath(expired.id), { force: true }).catch(() => undefined)
        }
      }
      const existing = live.find((a) => a.id === id)
      const filePath = this.payloadPath(id)

      if (existing) {
        existing.lastAccessedAt = now
        existing.expiresAt = expiresAt
        const existingContent = await readTextFile(filePath)
        if (existingContent === null) {
          await writeFileAtomic(filePath, content)
        }
        await this.saveIndex(live)
        return { artifact: existing, deduplicated: true }
      }

      // Enforce both the entry count and the total bytes budget by evicting
      // the least recently used artifacts; never cut the new artifact.
      const nextList = [null, ...live] as Array<ArtifactRecord | null>
      let totalBytesStored = live.reduce((sum, item) => sum + item.totalBytes, 0)
      while (
        nextList.length - 1 >= this.maxEntries ||
        totalBytesStored + totalBytes > this.maxTotalBytes
      ) {
        const victimIndex = (() => {
          let index = -1
          let oldest = Infinity
          for (let i = 1; i < nextList.length; i += 1) {
            const record = nextList[i]!
            const stamp = Date.parse(record.lastAccessedAt || record.createdAt)
            if (Number.isFinite(stamp) && stamp < oldest) {
              oldest = stamp
              index = i
            }
          }
          return index >= 1 ? index : nextList.length - 1
        })()
        if (victimIndex < 1) break
        const [victim] = nextList.splice(victimIndex, 1)
        if (victim) {
          totalBytesStored = Math.max(0, totalBytesStored - victim.totalBytes)
          await rm(this.payloadPath(victim.id), { force: true }).catch(() => undefined)
        }
      }
      if (totalBytesStored + totalBytes > this.maxTotalBytes) {
        throw new ArtifactTooLargeError(totalBytes, this.maxTotalBytes, 'artifact store capacity')
      }

      await writeFileAtomic(filePath, content)

      const record: ArtifactRecord = {
        id,
        sha256,
        tool: input.tool,
        sessionId: input.sessionId,
        agent: input.agent,
        ownerId,
        argsPreview: safeSlice(input.argsPreview, 0, 300),
        totalChars,
        totalBytes,
        totalLines,
        inlineCharsReturned: input.inlineCharsReturned,
        savedChars,
        savedEstimatedTokens,
        previewHead,
        previewTail,
        createdAt: now,
        lastAccessedAt: now,
        expiresAt,
      }
      nextList[0] = record
      await this.saveIndex(nextList.filter((item): item is ArtifactRecord => item !== null))
      await this.notify('artifact.created', record.ownerId ?? null, {
        artifactId: record.id,
        tool: record.tool,
        totalBytes: record.totalBytes,
      })
      return { artifact: record, deduplicated: false }
    })
  }

  async list(
    filter?: { sessionId?: string; tool?: string; limit?: number; access?: ArtifactAccess },
  ): Promise<ArtifactRecord[]> {
    await this.pruneExpired()
    const all = await this.loadIndex()
    const visible = await this.pruneUnauthorized(all, filter?.access)
    const filtered = visible.filter((a) => {
      if (filter?.sessionId && a.sessionId !== filter.sessionId) return false
      if (filter?.tool && a.tool !== filter.tool) return false
      return true
    })
    const limit = Math.min(Math.max(filter?.limit ?? 50, 1), 200)
    return filtered.slice(0, limit)
  }

  async get(id: string, access?: ArtifactAccess): Promise<ArtifactRecord | null> {
    const safeId = assertValidArtifactId(id)
    await this.pruneExpired()
    const all = await this.loadIndex()
    const found = all.find((a) => a.id === safeId) ?? null
    if (!found || !canAccessArtifact(found, access)) return null
    return found
  }

  /** R86: the complete immutable artifact payload for resources/read. */
  async readFull(id: string, access?: ArtifactAccess): Promise<{ artifact: ArtifactRecord; content: string } | null> {
    const safeId = assertValidArtifactId(id)
    const artifact = await this.get(safeId, access)
    if (!artifact) return null
    const content = await readTextFile(this.payloadPath(safeId))
    if (content === null) return null
    return { artifact, content }
  }

  async readLines(
    id: string,
    opts?: { offsetLine?: number; limitLines?: number; maxChars?: number; access?: ArtifactAccess },
  ): Promise<ArtifactReadResult | null> {
    const safeId = assertValidArtifactId(id)
    const artifact = await this.get(safeId, opts?.access)
    if (!artifact) return null
    const raw = await readTextFile(this.payloadPath(safeId))
    if (raw === null) return null

    const lines = raw.split('\n')
    const offsetLine = Math.max(1, Math.floor(opts?.offsetLine ?? 1))
    const limitLines = Math.min(Math.max(1, Math.floor(opts?.limitLines ?? 120)), 500)
    const maxChars = Math.min(Math.max(500, Math.floor(opts?.maxChars ?? 16_000)), 48_000)

    const startIdx = Math.min(offsetLine - 1, lines.length)
    const slice = lines.slice(startIdx, startIdx + limitLines)
    let out = ''
    let actualLines = 0
    let lineTruncated = false
    for (let i = 0; i < slice.length; i += 1) {
      let lineText = `${startIdx + i + 1}: ${slice[i]}`
      if (out.length > 0 && out.length + lineText.length + 1 > maxChars) {
        break
      }
      if (out.length === 0 && lineText.length > maxChars) {
        lineText = `${safeSlice(lineText, 0, Math.max(0, maxChars - 1))}…`
        lineTruncated = true
      }
      out += (out.length > 0 ? '\n' : '') + lineText
      actualLines += 1
    }
    const nextIdx = startIdx + actualLines
    const hasMore = nextIdx < lines.length

    return {
      artifact,
      offsetLine,
      limitLines,
      returnedLines: actualLines,
      totalLines: lines.length,
      hasMore,
      nextOffsetLine: hasMore ? nextIdx + 1 : null,
      content: out,
      maxChars,
      totalChars: raw.length,
      totalBytes: Buffer.byteLength(raw, 'utf8'),
      returnedChars: out.length,
      truncated: hasMore || lineTruncated,
      lineTruncated,
    }
  }

  async grep(
    id: string,
    opts: {
      pattern: string
      regex?: boolean
      ignoreCase?: boolean
      contextLines?: number
      maxMatches?: number
      access?: ArtifactAccess
    },
  ): Promise<ArtifactGrepResult | null> {
    const safeId = assertValidArtifactId(id)
    const artifact = await this.get(safeId, opts.access)
    if (!artifact) return null
    const raw = await readTextFile(this.payloadPath(safeId))
    if (raw === null) return null

    const pattern = opts.pattern.trim()
    if (!pattern || pattern.length > 200) {
      throw new Error('The search pattern must be 1 to 200 characters.')
    }

    const useRegex = Boolean(opts.regex)
    const ignoreCase = opts.ignoreCase !== false
    const contextLines = Math.min(Math.max(0, Math.floor(opts.contextLines ?? 1)), 5)
    const maxMatches = Math.min(Math.max(1, Math.floor(opts.maxMatches ?? 40)), 100)

    let findMatchIndex: (line: string) => number
    if (useRegex) {
      if (isUnsafeRegexPattern(pattern)) {
        throw new Error('RegExp pattern rejected due to ReDoS risk (quantifiers too complex).')
      }
      let re: RegExp
      try {
        re = new RegExp(pattern, ignoreCase ? 'i' : '')
      } catch (err) {
        throw new Error(`Invalid regular expression: ${err instanceof Error ? err.message : String(err)}`)
      }
      findMatchIndex = (line) => {
        const m = re.exec(line)
        return m ? m.index : -1
      }
    } else {
      const needle = ignoreCase ? pattern.toLowerCase() : pattern
      findMatchIndex = (line) => (ignoreCase ? line.toLowerCase().indexOf(needle) : line.indexOf(needle))
    }

    const lines = raw.split('\n')
    const matches: ArtifactGrepMatch[] = []
    let totalMatches = 0

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!
      const matchIdx = findMatchIndex(line)
      if (matchIdx !== -1) {
        totalMatches += 1
        if (matches.length < maxMatches) {
          const before = contextLines > 0 ? lines.slice(Math.max(0, i - contextLines), i) : []
          const after = contextLines > 0 ? lines.slice(i + 1, Math.min(lines.length, i + 1 + contextLines)) : []
          let excerpt = line
          if (line.length > 600) {
            const winStart = Math.max(0, matchIdx - 200)
            const winEnd = Math.min(line.length, winStart + 600)
            excerpt = `${winStart > 0 ? '…' : ''}${safeSlice(line, winStart, winEnd)}${winEnd < line.length ? '…' : ''}`
          }
          matches.push({
            lineNumber: i + 1,
            line: excerpt,
            before: before.map((l) => safeSlice(l, 0, 300)),
            after: after.map((l) => safeSlice(l, 0, 300)),
          })
        }
      }
    }

    return {
      artifact,
      pattern,
      regex: useRegex,
      matches,
      totalMatches,
      truncated: totalMatches > matches.length,
    }
  }

  async remove(id: string, access?: ArtifactAccess): Promise<boolean> {
    const safeId = assertValidArtifactId(id)
    return withLock(this.lockDir, 'artifacts', async () => {
      const list = await this.loadIndex()
      const idx = list.findIndex((a) => a.id === safeId)
      if (idx === -1) return false
      const record = list[idx]!
      if (!canAccessArtifact(record, access)) return false
      list.splice(idx, 1)
      await this.saveIndex(list)
      await rm(this.payloadPath(safeId), { force: true }).catch(() => undefined)
      await this.notify('artifact.deleted', record.ownerId ?? null, { artifactId: safeId })
      return true
    })
  }

  async stats(access?: ArtifactAccess): Promise<ArtifactStoreStats> {
    await this.pruneExpired()
    const all = await this.pruneUnauthorized(await this.loadIndex(), access)
    let totalBytesStored = 0
    let totalSavedChars = 0
    let totalSavedEstimatedTokens = 0
    for (const a of all) {
      totalBytesStored += a.totalBytes
      totalSavedChars += a.savedChars
      totalSavedEstimatedTokens += a.savedEstimatedTokens
    }
    return {
      totalArtifacts: all.length,
      totalBytesStored,
      totalSavedChars,
      totalSavedEstimatedTokens,
    }
  }
}
