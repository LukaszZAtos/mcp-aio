import { readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import {
  corruptionSummary,
  memoryKeyFromFileName,
  quarantineDirFor,
  quarantineFile,
  type CorruptSummary,
} from './quarantine.js'
import {
  DUPLICATE_JACCARD_THRESHOLD,
  areDuplicateFacts,
  factJaccard,
  isContradictingFact,
} from './memory-facts.js'

export interface MemoryRecord {
  key: string
  value: string
  tags: string[]
  author: string | null
  authors: string[]
  sessionId: string | null
  createdAt: string
  updatedAt: string
  /** Key of the newer fact that superseded this note, or null while active. */
  supersededBy: string | null
}

export interface MemorySearchHit {
  key: string
  tags: string[]
  score: number
  excerpt: string
  updatedAt: string
  supersededBy: string | null
}

export type MemorySaveAction = 'created' | 'updated' | 'duplicate'

export interface MemorySaveResult {
  record: MemoryRecord
  action: MemorySaveAction
  duplicate: boolean
  duplicateOf: string | null
  superseded: string[]
  message: string
}

function nextTimestamp(previous?: string): string {
  const now = Date.now()
  const prev = previous ? Date.parse(previous) : Number.NaN
  return new Date(Number.isFinite(prev) && now <= prev ? prev + 1 : now).toISOString()
}

function unionStrings(left: string[], right: string[]): string[] {
  return Array.from(new Set([...left, ...right]))
}

function keyToFileName(key: string): string {
  return `${Buffer.from(key, 'utf8').toString('base64url')}.json`
}

export function normalizeStringList(raw: unknown, lowerCase = false): string[] {
  const source: unknown[] = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : []
  const seen = new Set<string>()
  for (const entry of source) {
    if (typeof entry !== 'string' && typeof entry !== 'number' && typeof entry !== 'boolean') continue
    const clean = (lowerCase ? String(entry).trim().toLowerCase() : String(entry).trim())
    if (clean) seen.add(clean)
  }
  return Array.from(seen)
}

function normalizeMemoryRecord(parsed: unknown): MemoryRecord | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const obj = parsed as Record<string, unknown>
  if (typeof obj.key !== 'string' || !obj.key.trim()) return null
  const value = typeof obj.value === 'string' ? obj.value : String(obj.value ?? '')
  const author = typeof obj.author === 'string' && obj.author.trim() ? obj.author.trim() : null
  const authors = normalizeStringList(obj.authors, false)
  if (author && !authors.includes(author)) authors.push(author)
  const now = new Date(0).toISOString()
  return {
    key: obj.key.trim().replace(/^\/+|\/+$/g, ''),
    value,
    tags: normalizeStringList(obj.tags, true),
    author,
    authors,
    sessionId: typeof obj.sessionId === 'string' && obj.sessionId.trim() ? obj.sessionId.trim() : null,
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : now,
    supersededBy: typeof obj.supersededBy === 'string' && obj.supersededBy.trim() ? obj.supersededBy.trim() : null,
  }
}

export class MemoryStore {
  private readonly lockDir: string

  constructor(private readonly dir: string) {
    this.lockDir = join(dir, '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(this.dir)
  }

  private normalizeKey(raw: string): string {
    const cleaned = raw.trim().replace(/^\/+|\/+$/g, '')
    if (!cleaned) throw new Error('Memory key cannot be empty.')
    return cleaned
  }

  /** Unreadable records of this store, already moved out of the way. */
  corruption(): CorruptSummary {
    return corruptionSummary('memory')
  }

  /** Reads every record once so unreadable ones move to quarantine at startup. */
  async scanCorruption(): Promise<CorruptSummary> {
    await this.list()
    return this.corruption()
  }

  private async quarantine(filePath: string, key: string, reason: 'invalid JSON' | 'record does not match the schema'): Promise<void> {
    await quarantineFile({
      store: 'memory',
      key,
      file: filePath,
      reason,
      quarantineDir: quarantineDirFor(this.dir, 'memory'),
    })
  }

  async get(key: string): Promise<MemoryRecord | null> {
    const normalized = this.normalizeKey(key)
    const filePath = join(this.dir, keyToFileName(normalized))
    const raw = await readTextFile(filePath)
    if (!raw) return null
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      await this.quarantine(filePath, normalized, 'invalid JSON')
      return null
    }
    const record = normalizeMemoryRecord(parsed)
    if (!record) {
      await this.quarantine(filePath, normalized, 'record does not match the schema')
      return null
    }
    return record
  }

  async set(
    key: string,
    value: string,
    tags: string[] | unknown = [],
    mode: 'overwrite' | 'append' = 'overwrite',
    meta?: { author?: string | null; sessionId?: string | null },
  ): Promise<MemoryRecord> {
    return (await this.save(key, value, tags, mode, meta)).record
  }

  /**
   * Save with offline dedupe and contradiction handling.
   *
   * - A near-identical value returns the existing note, updates its updatedAt
   *   and writes no second entry (action "duplicate").
   * - A contradicting value creates the new note and marks each older
   *   contradicting note with supersededBy; the old notes stay on disk. For the
   *   same key, the new fact is saved under a derived key so the old note remains
   *   readable at its original key.
   * - Non-contradicting same-key overwrites keep their update semantics (append still appends).
   */
  async save(
    key: string,
    value: string,
    tags: string[] | unknown = [],
    mode: 'overwrite' | 'append' = 'overwrite',
    meta?: { author?: string | null; sessionId?: string | null },
  ): Promise<MemorySaveResult> {
    const normalized = this.normalizeKey(key)
    const filePath = join(this.dir, keyToFileName(normalized))

    // Duplicate merging and supersession can write keys other than the
    // requested one. Serialize the entire read/modify/write across writers.
    return withLock(this.lockDir, 'memory-write', async () => {
      const existing = await this.get(normalized)
      const all = await this.list()
      const active = all.filter((record) => !record.supersededBy && record.key !== normalized)
      const author = meta?.author ?? existing?.author ?? null
      const incomingTags = normalizeStringList(tags, true)

      if (mode === 'overwrite' && existing && !existing.supersededBy && areDuplicateFacts(existing.value, value)) {
        const record: MemoryRecord = {
          ...existing,
          tags: unionStrings(existing.tags, incomingTags),
          author,
          authors: author ? unionStrings(existing.authors, [author]) : existing.authors,
          sessionId: meta?.sessionId ?? existing.sessionId,
          updatedAt: nextTimestamp(existing.updatedAt),
        }
        await writeFileAtomic(filePath, JSON.stringify(record, null, 2))
        return {
          record,
          action: 'duplicate',
          duplicate: true,
          duplicateOf: existing.key,
          superseded: [],
          message: `Duplicate fact: kept existing memory note "${existing.key}" and updated its updatedAt; no new entry was created.`,
        }
      }

      if (mode === 'overwrite') {
        const duplicate = active
          .map((record) => ({ record, similarity: factJaccard(record.value, value) }))
          .filter((item) => item.similarity >= DUPLICATE_JACCARD_THRESHOLD)
          .sort((a, b) => b.similarity - a.similarity || b.record.updatedAt.localeCompare(a.record.updatedAt))[0]
        if (duplicate) {
          const target = duplicate.record
          const updated: MemoryRecord = {
            ...target,
            tags: unionStrings(target.tags, incomingTags),
            author: target.author ?? author,
            authors: author ? unionStrings(target.authors, [author]) : target.authors,
            sessionId: target.sessionId ?? meta?.sessionId ?? null,
            updatedAt: nextTimestamp(target.updatedAt),
          }
          await writeFileAtomic(join(this.dir, keyToFileName(target.key)), JSON.stringify(updated, null, 2))
          return {
            record: updated,
            action: 'duplicate',
            duplicate: true,
            duplicateOf: target.key,
            superseded: [],
            message: `Duplicate fact: kept existing memory note "${target.key}" and updated its updatedAt; no new entry for "${normalized}" was created.`,
          }
        }
      }

      const now = nextTimestamp(existing?.updatedAt)
      const sameKeyContradiction =
        mode === 'overwrite' && existing !== null && !existing.supersededBy && isContradictingFact(existing.value, value)
      // Reasserting an archived value is a new revision. Preserve prior
      // links (A -> B -> A') instead of refreshing the hidden original.
      const newRevision = sameKeyContradiction || (mode === 'overwrite' && Boolean(existing?.supersededBy))
      let targetKey = normalized
      let targetFilePath = filePath
      if (newRevision) {
        targetKey = this.deriveSupersedingKey(normalized, all)
        targetFilePath = join(this.dir, keyToFileName(targetKey))
      }
      const replacedExisting = mode === 'append' ? existing : newRevision ? null : existing
      const authorsSet = new Set<string>(replacedExisting?.authors ?? [])
      if (author) authorsSet.add(author)
      const mergedTags = Array.from(
        new Set(mode === 'append' ? [...(replacedExisting?.tags ?? []), ...incomingTags] : incomingTags),
      )
      const nextValue =
        mode === 'append' && replacedExisting ? `${replacedExisting.value.trimEnd()}\n\n${value}` : value
      const record: MemoryRecord = {
        key: targetKey,
        value: nextValue,
        tags: mergedTags,
        author,
        authors: Array.from(authorsSet),
        sessionId: meta?.sessionId ?? replacedExisting?.sessionId ?? null,
        createdAt: replacedExisting?.createdAt ?? now,
        updatedAt: now,
        supersededBy: mode === 'append' ? replacedExisting?.supersededBy ?? null : null,
      }

      const superseded: string[] = []
      if (sameKeyContradiction && existing) superseded.push(existing.key)
      if (mode === 'overwrite') {
        for (const old of active) {
          if (!isContradictingFact(old.value, value)) continue
          superseded.push(old.key)
        }
      }

      await writeFileAtomic(targetFilePath, JSON.stringify(record, null, 2))
      for (const oldKey of superseded) {
        const old = all.find((item) => item.key === oldKey)
        if (!old) continue
        const updatedOld: MemoryRecord = { ...old, supersededBy: targetKey }
        await writeFileAtomic(join(this.dir, keyToFileName(oldKey)), JSON.stringify(updatedOld, null, 2))
      }

      if (superseded.length > 0) {
        return {
          record,
          action: 'created',
          duplicate: false,
          duplicateOf: null,
          superseded,
          message: sameKeyContradiction && existing
            ? `Saved contradicting fact as new memory note "${targetKey}" and marked "${existing.key}" as superseded (supersededBy: "${targetKey}"); the old note stays readable.`
            : `Saved new memory note "${targetKey}" and marked ${superseded.length} contradicting older note(s) as superseded: ${superseded.join(', ')}.`,
        }
      }
      return {
        record,
        action: replacedExisting ? 'updated' : 'created',
        duplicate: false,
        duplicateOf: null,
        superseded: [],
        message: replacedExisting ? `Updated memory note "${targetKey}".` : `Saved new memory note "${targetKey}".`,
      }
    })
  }

  private deriveSupersedingKey(normalized: string, all: MemoryRecord[]): string {
    const base = normalized.length > 180 ? normalized.slice(0, 180) : normalized
    const taken = new Set(all.map((record) => record.key))
    let counter = 2
    let candidate = `${base}~${counter}`
    while (candidate === normalized || taken.has(candidate)) {
      counter += 1
      candidate = `${base}~${counter}`
    }
    return candidate
  }

  async list(options?: { prefix?: string; tag?: string; activeOnly?: boolean }): Promise<MemoryRecord[]> {
    await ensureDir(this.dir)
    const entries = await readdir(this.dir, { withFileTypes: true }).catch(() => [])
    const items: MemoryRecord[] = []
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const filePath = join(this.dir, entry.name)
      const raw = await readTextFile(filePath)
      if (!raw) continue
      const key = memoryKeyFromFileName(entry.name)
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        await this.quarantine(filePath, key, 'invalid JSON')
        continue
      }
      const normalized = normalizeMemoryRecord(parsed)
      if (!normalized) {
        await this.quarantine(filePath, key, 'record does not match the schema')
        continue
      }
      items.push(normalized)
    }

    const prefix = options?.prefix?.trim().toLowerCase()
    const tag = options?.tag?.trim().toLowerCase()

    return items
      .filter((item) => {
        if (options?.activeOnly && item.supersededBy) return false
        if (prefix && !item.key.toLowerCase().startsWith(prefix)) return false
        if (tag && !item.tags.some((t) => t.toLowerCase() === tag)) return false
        return true
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async search(options: {
    query: string
    tag?: string
    limit?: number
    offset?: number
    includeSuperseded?: boolean
  }): Promise<{ hits: MemorySearchHit[]; total: number }> {
    const visible = await this.list({ tag: options.tag, activeOnly: !options.includeSuperseded })
    const query = options.query.trim().toLowerCase()
    const terms = query.split(/\s+/).filter(Boolean)

    const scored: MemorySearchHit[] = []
    for (const record of visible) {
      const keyLower = record.key.toLowerCase()
      const valLower = record.value.toLowerCase()
      const tagsLower = record.tags.join(' ').toLowerCase()

      let score = 0
      if (!query) {
        score = 1
      } else {
        if (keyLower.includes(query)) score += 10
        if (tagsLower.includes(query)) score += 6
        if (valLower.includes(query)) score += 5
        for (const term of terms) {
          if (keyLower.includes(term)) score += 4
          if (tagsLower.includes(term)) score += 3
          if (valLower.includes(term)) score += 2
        }
      }

      if (score > 0) {
        const idx = query ? valLower.indexOf(terms[0] ?? query) : 0
        const start = idx > 40 ? idx - 40 : 0
        const excerpt = record.value.slice(start, start + 220).replace(/\s+/g, ' ').trim()
        scored.push({
          key: record.key,
          tags: record.tags,
          score,
          excerpt,
          updatedAt: record.updatedAt,
          supersededBy: record.supersededBy,
        })
      }
    }

    scored.sort((a, b) => b.score - a.score || b.updatedAt.localeCompare(a.updatedAt))
    const offset = options.offset ?? 0
    const limit = options.limit ?? 20
    return {
      hits: scored.slice(offset, offset + limit),
      total: scored.length,
    }
  }

  async delete(key: string): Promise<boolean> {
    const normalized = this.normalizeKey(key)
    const filePath = join(this.dir, keyToFileName(normalized))
    return withLock(this.lockDir, 'memory-write', async () => {
      try {
        await unlink(filePath)
        return true
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return false
        throw error
      }
    })
  }

  async replaceAll(records: MemoryRecord[]): Promise<void> {
    await ensureDir(this.dir)
    await withLock(this.lockDir, 'memory-write', async () => {
      const entries = await readdir(this.dir, { withFileTypes: true }).catch(() => [])
      const targetFiles = new Set<string>()
      for (const rec of records) {
        const normalized = normalizeMemoryRecord(rec)
        if (!normalized) continue
        const fileName = keyToFileName(normalized.key)
        targetFiles.add(fileName)
        await writeFileAtomic(join(this.dir, fileName), JSON.stringify(normalized, null, 2))
      }
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.json')) continue
        if (!targetFiles.has(entry.name)) {
          await unlink(join(this.dir, entry.name)).catch(() => undefined)
        }
      }
    })
  }
}
