import { createHash } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { corruptionSummary, quarantineDirFor, quarantineFile, type CorruptSummary } from './quarantine.js'

const ARTIFACT_ID_RE = /^art_[a-f0-9]{16}$/
const MAX_ARTIFACTS_RETENTION = 200
const MAX_ARTIFACT_BYTES = 8 * 1024 * 1024 // 8 MB hard cap per spilled artifact

export interface ArtifactRecord {
  id: string
  sha256: string
  tool: string
  sessionId: string
  agent: string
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

export class ArtifactSpillStore {
  private readonly dir: string
  private readonly indexFile: string

  constructor(dir: string) {
    this.dir = resolve(dir)
    this.indexFile = join(this.dir, 'index.json')
  }

  private get lockDir(): string {
    return join(this.dir, '.locks')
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

  async spill(input: {
    tool: string
    sessionId: string
    agent: string
    argsPreview: string
    content: string
    inlineCharsReturned: number
    previewHeadChars?: number
    previewTailChars?: number
  }): Promise<{ artifact: ArtifactRecord; deduplicated: boolean }> {
    const cappedContent =
      Buffer.byteLength(input.content, 'utf8') > MAX_ARTIFACT_BYTES
        ? `${input.content.slice(0, MAX_ARTIFACT_BYTES)}\n...[TRUNCATED_AT_8MB_ARTIFACT_CAP]`
        : input.content

    const sha256 = createHash('sha256').update(cappedContent, 'utf8').digest('hex')
    const id = `art_${sha256.slice(0, 16)}`
    const now = new Date().toISOString()
    const totalChars = cappedContent.length
    const totalBytes = Buffer.byteLength(cappedContent, 'utf8')
    const totalLines = cappedContent.length === 0 ? 0 : cappedContent.split('\n').length
    const savedChars = Math.max(0, totalChars - Math.max(0, input.inlineCharsReturned))
    const savedEstimatedTokens = Math.ceil(savedChars / 4)
    const headLen = Math.min(Math.max(input.previewHeadChars ?? 1_200, 200), 4_000)
    const tailLen = Math.min(Math.max(input.previewTailChars ?? 600, 100), 2_000)
    const previewHead = cappedContent.slice(0, headLen)
    const previewTail = totalChars > headLen + tailLen ? cappedContent.slice(-tailLen) : ''

    return withLock(this.lockDir, 'artifacts', async () => {
      await ensureDir(this.dir)
      const list = await this.loadIndex()
      const existing = list.find((a) => a.id === id)
      const filePath = this.payloadPath(id)

      if (existing) {
        existing.lastAccessedAt = now
        // Ensure payload file still exists on disk
        const existingContent = await readTextFile(filePath)
        if (existingContent === null) {
          await writeFileAtomic(filePath, cappedContent)
        }
        await this.saveIndex(list)
        return { artifact: existing, deduplicated: true }
      }

      await writeFileAtomic(filePath, cappedContent)

      const record: ArtifactRecord = {
        id,
        sha256,
        tool: input.tool,
        sessionId: input.sessionId,
        agent: input.agent,
        argsPreview: input.argsPreview.slice(0, 300),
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
      }

      const nextList = [record, ...list]
      if (nextList.length > MAX_ARTIFACTS_RETENTION) {
        const evicted = nextList.splice(MAX_ARTIFACTS_RETENTION)
        for (const old of evicted) {
          await rm(this.payloadPath(old.id), { force: true }).catch(() => undefined)
        }
      }
      await this.saveIndex(nextList)
      return { artifact: record, deduplicated: false }
    })
  }

  async list(filter?: { sessionId?: string; tool?: string; limit?: number }): Promise<ArtifactRecord[]> {
    const all = await this.loadIndex()
    const filtered = all.filter((a) => {
      if (filter?.sessionId && a.sessionId !== filter.sessionId) return false
      if (filter?.tool && a.tool !== filter.tool) return false
      return true
    })
    const limit = Math.min(Math.max(filter?.limit ?? 50, 1), 200)
    return filtered.slice(0, limit)
  }

  async get(id: string): Promise<ArtifactRecord | null> {
    const safeId = assertValidArtifactId(id)
    const all = await this.loadIndex()
    return all.find((a) => a.id === safeId) ?? null
  }

  async readLines(
    id: string,
    opts?: { offsetLine?: number; limitLines?: number; maxChars?: number },
  ): Promise<ArtifactReadResult | null> {
    const safeId = assertValidArtifactId(id)
    const artifact = await this.get(safeId)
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
    for (let i = 0; i < slice.length; i += 1) {
      const lineText = `${startIdx + i + 1}: ${slice[i]}`
      if (out.length > 0 && out.length + lineText.length + 1 > maxChars) {
        break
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
    },
  ): Promise<ArtifactGrepResult | null> {
    const safeId = assertValidArtifactId(id)
    const artifact = await this.get(safeId)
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
            excerpt = `${winStart > 0 ? '…' : ''}${line.slice(winStart, winEnd)}${winEnd < line.length ? '…' : ''}`
          }
          matches.push({
            lineNumber: i + 1,
            line: excerpt,
            before: before.map((l) => l.slice(0, 300)),
            after: after.map((l) => l.slice(0, 300)),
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

  async remove(id: string): Promise<boolean> {
    const safeId = assertValidArtifactId(id)
    return withLock(this.lockDir, 'artifacts', async () => {
      const list = await this.loadIndex()
      const idx = list.findIndex((a) => a.id === safeId)
      if (idx === -1) return false
      list.splice(idx, 1)
      await this.saveIndex(list)
      await rm(this.payloadPath(safeId), { force: true }).catch(() => undefined)
      return true
    })
  }

  async stats(): Promise<ArtifactStoreStats> {
    const all = await this.loadIndex()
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
