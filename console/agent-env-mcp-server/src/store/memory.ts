import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { mergePathRefs, pathRefsForValue, pathTemplate, type StoredPathRef } from '../lib/memory-paths.js'
import { createReflectionTarget } from './reflection-write.js'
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

interface MemoryWriteMeta {
  author?: string | null
  sessionId?: string | null
  workspaceDir?: string | null
  reflection?: {
    id: string
    recovering: boolean
    prepare: (target: string, previous: MemoryRecord | null) => Promise<void>
  }
}

export interface MemoryRecord {
  lastReflectionWrite?: string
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
  /** Internal fingerprints for workspace paths cited in the value. */
  pathRefs?: StoredPathRef[]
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

/** Keys in different parent paths are separate namespaces (for example different profiles). */
function memoryKeyNamespace(key: string): string {
  const slash = key.lastIndexOf('/')
  return slash > 0 ? key.slice(0, slash) : ''
}

/** Public profile label for a memory key: its parent-path namespace, or "root". */
export function memoryProfileForKey(key: string): string {
  return memoryKeyNamespace(key.trim().replace(/^\/+|\/+$/g, '')) || 'root'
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
  const pathRefs = Array.isArray(obj.pathRefs)
    ? obj.pathRefs
        .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry))
        .map((entry) => ({
          path: typeof entry.path === 'string' ? entry.path.trim().replace(/\\/g, '/') : '',
          size: typeof entry.size === 'number' && Number.isFinite(entry.size) && entry.size >= 0 ? entry.size : -1,
          sha256: typeof entry.sha256 === 'string' ? entry.sha256.trim() : '',
        }))
        .filter((entry) => entry.path && entry.size >= 0 && entry.sha256.length === 64)
    : []
  const now = new Date(0).toISOString()
  return {
    ...(typeof obj.lastReflectionWrite === 'string' ? { lastReflectionWrite: obj.lastReflectionWrite } : {}),
    key: obj.key.trim().replace(/^\/+|\/+$/g, ''),
    value,
    tags: normalizeStringList(obj.tags, true),
    author,
    authors,
    sessionId: typeof obj.sessionId === 'string' && obj.sessionId.trim() ? obj.sessionId.trim() : null,
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : now,
    supersededBy: typeof obj.supersededBy === 'string' && obj.supersededBy.trim() ? obj.supersededBy.trim() : null,
    ...(pathRefs.length > 0 ? { pathRefs } : {}),
  }
}

export class MemoryStore {
  private listScan: Promise<MemoryRecord[]> | undefined
  private readonly lockDir: string

  constructor(private readonly dir: string) {
    this.lockDir = join(dir, '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(this.dir)
    await this.recoverIfPending()
  }

  private get pendingPath(): string {
    return join(this.dir, '.pending-supersession')
  }

  private get stagingPath(): string {
    return join(this.lockDir, 'memory-restore-stage')
  }

  private get readyPath(): string {
    return join(this.dir, '.memory-restore-ready')
  }

  private hasPendingWrite(): boolean {
    return existsSync(this.pendingPath) || existsSync(this.readyPath) || existsSync(this.stagingPath)
  }

  private async recoverIfPending(): Promise<void> {
    if (this.hasPendingWrite()) await this.withWriter(async () => {})
  }

  private withWriter<T>(operation: () => Promise<T>): Promise<T> {
    return withLock(this.lockDir, 'memory-write', async () => {
      if (existsSync(this.stagingPath)) await rm(this.stagingPath, { recursive: true })
      if (existsSync(this.readyPath)) await this.finishRestore()
      const raw = await readTextFile(this.pendingPath)
      if (raw !== null) {
        const pending = JSON.parse(raw)
        if (pending?.version !== 1 || typeof pending.key !== 'string' ||
            typeof pending.updatedAt !== 'string' || !Array.isArray(pending.previous) ||
            !pending.previous.every((key: unknown) => typeof key === 'string' && key !== pending.key)) {
          throw new Error('invalid_memory_supersession')
        }
        // The atomic target rename is the commit point. Before it, no old
        // record has changed. After it, completing the links is idempotent.
        const target = await this.readRecord(pending.key, true)
        if (target && target.updatedAt === pending.updatedAt && !target.supersededBy) {
          await this.finishSupersession(target.key, pending.previous)
        }
        await unlink(this.pendingPath)
      }
      return operation()
    })
  }

  private async finishSupersession(target: string, previous: string[]): Promise<void> {
    for (const key of previous) {
      const old = await this.readRecord(key, true)
      if (!old || old.supersededBy) continue
      await writeFileAtomic(join(this.dir, keyToFileName(key)), JSON.stringify({ ...old, supersededBy: target }, null, 2))
    }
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

  private async quarantine(filePath: string, key: string, reason: 'invalid JSON' | 'record does not match the schema', writerLocked: boolean): Promise<MemoryRecord | null> {
    // The path can now contain a different, valid record. Re-read under
    // the same lock used by save/restore before renaming anything.
    if (!writerLocked) return this.withWriter(() => this.readRecordFile(filePath, key, true))
    await quarantineFile({
      store: 'memory',
      key,
      file: filePath,
      reason,
      quarantineDir: quarantineDirFor(this.dir, 'memory'),
    })
    return null
  }

  async get(key: string): Promise<MemoryRecord | null> {
    await this.recoverIfPending()
    return this.readRecord(key, false)
  }

  private async readRecord(key: string, writerLocked: boolean): Promise<MemoryRecord | null> {
    const normalized = this.normalizeKey(key)
    const filePath = join(this.dir, keyToFileName(normalized))
    return this.readRecordFile(filePath, normalized, writerLocked)
  }

  private async readRecordFile(filePath: string, key: string, writerLocked: boolean): Promise<MemoryRecord | null> {
    const raw = await readTextFile(filePath)
    if (raw === null) return null
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return this.quarantine(filePath, key, 'invalid JSON', writerLocked)
    }
    const record = normalizeMemoryRecord(parsed)
    if (!record) {
      return this.quarantine(filePath, key, 'record does not match the schema', writerLocked)
    }
    return record
  }

  async set(
    key: string,
    value: string,
    tags: string[] | unknown = [],
    mode: 'overwrite' | 'append' = 'overwrite',
    meta?: MemoryWriteMeta,
  ): Promise<MemoryRecord> {
    return (await this.save(key, value, tags, mode, meta)).record
  }

  /**
   * Save with offline dedupe and contradiction handling.
   *
   * - A near-identical value in the same key namespace (same parent path)
   *   returns the existing note, updates its updatedAt and writes no second
   *   entry (action "duplicate"). Keys outside that parent path stay isolated.
   * - A contradicting value in the same key namespace creates the new note and
   *   marks each older contradicting note with supersededBy; the old notes stay
   *   on disk. For the
   *   same key, the new fact is saved under a derived key so the old note remains
   *   readable at its original key.
   * - Non-contradicting same-key overwrites keep their update semantics. Append
   *   adds the chunk, but repeating a chunk the note already ends with returns
   *   action "duplicate" without appending it again (retry-safe append).
   */
  async save(
    key: string,
    value: string,
    tags: string[] | unknown = [],
    mode: 'overwrite' | 'append' = 'overwrite',
    meta?: MemoryWriteMeta,
  ): Promise<MemorySaveResult> {
    const normalized = this.normalizeKey(key)
    const filePath = join(this.dir, keyToFileName(normalized))

    // Duplicate merging and supersession can write keys other than the
    // requested one. Serialize the entire read/modify/write across writers.
    return this.withWriter(async () => {
      const existing = await this.readRecord(normalized, true)
      const all = await this.readRecords(true)
      const namespace = memoryKeyNamespace(normalized)
      const active = all.filter((record) =>
        !record.supersededBy && record.key !== normalized && memoryKeyNamespace(record.key) === namespace,
      )
      const author = meta?.author ?? existing?.author ?? null
      const workspaceDir = meta?.workspaceDir?.trim() || undefined
      const incomingPathRefs = await pathRefsForValue(value, workspaceDir)
      const incomingTags = normalizeStringList(tags, true)
      const withoutPathRefs = <T extends MemoryRecord>(record: T): Omit<T, 'pathRefs'> => {
        const { pathRefs: _internalPathRefs, ...rest } = record
        return rest
      }
      const prepare = async (record: MemoryRecord, previous: MemoryRecord | null) => {
        if (meta?.reflection) {
          await meta.reflection.prepare(record.key, previous)
          record.lastReflectionWrite = meta.reflection.id
        } else if (previous?.lastReflectionWrite) {
          record.lastReflectionWrite = previous.lastReflectionWrite
        }
      }

      if (mode === 'append' && existing && !existing.supersededBy) {
        const trimmedExisting = existing.value.trimEnd()
        const repeatedChunk = existing.value === value || trimmedExisting.endsWith(`\n\n${value.trimEnd()}`)
        if (repeatedChunk) {
          const nextAuthor = author ?? existing.author
          const mergedTags = unionStrings(existing.tags, incomingTags)
          const mergedAuthors = author ? unionStrings(existing.authors, [author]) : existing.authors
          const changed =
            mergedTags.length !== existing.tags.length ||
            mergedAuthors.length !== existing.authors.length ||
            nextAuthor !== existing.author ||
            (meta?.sessionId !== undefined && meta.sessionId !== existing.sessionId)
          let record: MemoryRecord = existing
          if (changed) {
            record = {
              ...existing,
              tags: mergedTags,
              author: nextAuthor,
              authors: mergedAuthors,
              sessionId: meta?.sessionId ?? existing.sessionId,
              updatedAt: nextTimestamp(existing.updatedAt),
            }
            await prepare(record, existing)
            await writeFileAtomic(filePath, JSON.stringify(record, null, 2))
          }
          return {
            record,
            action: 'duplicate',
            duplicate: true,
            duplicateOf: existing.key,
            superseded: [],
            message: `Duplicate append: memory note "${existing.key}" already contains this appended value; no extra content was written.`,
          }
        }
      }

      if (
        mode === 'overwrite' && existing && !existing.supersededBy &&
        incomingPathRefs.length > 0 && existing.value !== value &&
        pathTemplate(existing.value, workspaceDir) === pathTemplate(value, workspaceDir)
      ) {
        const nextPathRefs = await mergePathRefs(existing.pathRefs, value, workspaceDir)
        const record: MemoryRecord = {
          ...withoutPathRefs(existing),
          value,
          ...(nextPathRefs.length > 0 ? { pathRefs: nextPathRefs } : {}),
          tags: unionStrings(existing.tags, incomingTags),
          author,
          authors: author ? unionStrings(existing.authors, [author]) : existing.authors,
          sessionId: meta?.sessionId ?? existing.sessionId,
          updatedAt: nextTimestamp(existing.updatedAt),
        }
        await prepare(record, existing)
        await writeFileAtomic(filePath, JSON.stringify(record, null, 2))
        return {
          record,
          action: 'duplicate',
          duplicate: true,
          duplicateOf: existing.key,
          superseded: [],
          message: `Duplicate fact: kept existing memory note "${existing.key}" and refreshed its stored path; no new entry was created.`,
        }
      }

      if (mode === 'overwrite' && existing && !existing.supersededBy && areDuplicateFacts(existing.value, value)) {
        const pathRefresh =
          incomingPathRefs.length > 0 &&
          existing.value !== value &&
          pathTemplate(existing.value, workspaceDir) === pathTemplate(value, workspaceDir)
        const nextValue = pathRefresh ? value : existing.value
        const nextPathRefs = await mergePathRefs(existing.pathRefs, nextValue, workspaceDir)
        const record: MemoryRecord = {
          ...withoutPathRefs(existing),
          ...(pathRefresh ? { value: nextValue } : {}),
          ...(nextPathRefs.length > 0 ? { pathRefs: nextPathRefs } : {}),
          tags: unionStrings(existing.tags, incomingTags),
          author,
          authors: author ? unionStrings(existing.authors, [author]) : existing.authors,
          sessionId: meta?.sessionId ?? existing.sessionId,
          updatedAt: nextTimestamp(existing.updatedAt),
        }
        await prepare(record, existing)
        await writeFileAtomic(filePath, JSON.stringify(record, null, 2))
        return {
          record,
          action: 'duplicate',
          duplicate: true,
          duplicateOf: existing.key,
          superseded: [],
          message: pathRefresh
            ? `Duplicate fact: kept existing memory note "${existing.key}" and refreshed its stored path; no new entry was created.`
            : `Duplicate fact: kept existing memory note "${existing.key}" and updated its updatedAt; no new entry was created.`,
        }
      }

      if (mode === 'overwrite') {
        const duplicate = active
          .map((record) => ({ record, similarity: factJaccard(record.value, value) }))
          .filter((item) => item.similarity >= DUPLICATE_JACCARD_THRESHOLD)
          .sort((a, b) => b.similarity - a.similarity || b.record.updatedAt.localeCompare(a.record.updatedAt))[0]
        if (duplicate) {
          const target = duplicate.record
          const pathRefresh =
            incomingPathRefs.length > 0 &&
            target.value !== value &&
            pathTemplate(target.value, workspaceDir) === pathTemplate(value, workspaceDir)
          const nextValue = pathRefresh ? value : target.value
          const nextPathRefs = await mergePathRefs(target.pathRefs, nextValue, workspaceDir)
          const updated: MemoryRecord = {
            ...withoutPathRefs(target),
            ...(pathRefresh ? { value: nextValue } : {}),
            ...(nextPathRefs.length > 0 ? { pathRefs: nextPathRefs } : {}),
            tags: unionStrings(target.tags, incomingTags),
            author: target.author ?? author,
            authors: author ? unionStrings(target.authors, [author]) : target.authors,
            sessionId: target.sessionId ?? meta?.sessionId ?? null,
            updatedAt: nextTimestamp(target.updatedAt),
          }
          await prepare(updated, target)
          await writeFileAtomic(join(this.dir, keyToFileName(target.key)), JSON.stringify(updated, null, 2))
          return {
            record: updated,
            action: 'duplicate',
            duplicate: true,
            duplicateOf: target.key,
            superseded: [],
            message: pathRefresh
              ? `Duplicate fact: kept existing memory note "${target.key}" and refreshed its stored path; no new entry for "${normalized}" was created.`
              : `Duplicate fact: kept existing memory note "${target.key}" and updated its updatedAt; no new entry for "${normalized}" was created.`,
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
      const nextPathRefs = await mergePathRefs(replacedExisting?.pathRefs, nextValue, workspaceDir)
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
        ...(nextPathRefs.length > 0 ? { pathRefs: nextPathRefs } : {}),
      }

      const superseded: string[] = []
      if (sameKeyContradiction && existing) superseded.push(existing.key)
      if (mode === 'overwrite') {
        for (const old of active) {
          if (!isContradictingFact(old.value, value)) continue
          superseded.push(old.key)
        }
      }

      const journal = async () => {
        if (superseded.length) {
          await writeFileAtomic(this.pendingPath, JSON.stringify({
            version: 1, key: targetKey, updatedAt: record.updatedAt, previous: superseded,
          }), { mode: 0o600 })
        }
      }
      try {
        const reflection = meta?.reflection
        if (reflection && !replacedExisting) {
          record.lastReflectionWrite = reflection.id
          await createReflectionTarget(targetFilePath, JSON.stringify(record, null, 2),
            reflection.id, reflection.recovering, async () => {
              await journal()
              await reflection.prepare(targetKey, null)
            })
        } else {
          await prepare(record, replacedExisting)
          await journal()
          await writeFileAtomic(targetFilePath, JSON.stringify(record, null, 2))
        }
      } catch (error) {
        if (superseded.length) await rm(this.pendingPath, { force: true })
        throw error
      }
      if (superseded.length > 0) {
        await this.finishSupersession(targetKey, superseded)
        await unlink(this.pendingPath)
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

  async count(): Promise<number> {
    return (await (this.listScan ??= this.scanForList())).length
  }

  async list(options?: { prefix?: string; tag?: string; activeOnly?: boolean }): Promise<MemoryRecord[]> {
    const records = await (this.listScan ??= this.scanForList())
    const prefix = options?.prefix?.trim().toLowerCase()
    const tag = options?.tag?.trim().toLowerCase()
    const result: MemoryRecord[] = []
    for (const item of records) {
      if (options?.activeOnly && item.supersededBy) continue
      if (prefix && !item.key.toLowerCase().startsWith(prefix)) continue
      if (tag && !item.tags.some(t => t.toLowerCase() === tag)) continue
      result.push({ ...item, tags: [...item.tags], authors: [...item.authors] })
    }
    return result
  }

  private async scanForList(): Promise<MemoryRecord[]> {
    let before
    let records: MemoryRecord[]
    try {
      await this.recoverIfPending()
      await ensureDir(this.dir)
      before = await stat(this.dir, { bigint: true })
      records = await this.readRecords(false)
    } finally {
      // Close enrollment before checking the snapshot. A caller arriving
      // after that check must never join an older, already validated read.
      this.listScan = undefined
    }
    const after = await stat(this.dir, { bigint: true })
    if (before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs ||
        before.ino !== after.ino || before.dev !== after.dev || this.hasPendingWrite()) {
      return this.withWriter(() => this.readRecords(true))
    }
    return records
  }

  private async readRecords(writerLocked: boolean): Promise<MemoryRecord[]> {
    const entries = await readdir(this.dir, { withFileTypes: true }).catch(() => [])
    const items: MemoryRecord[] = []
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const filePath = join(this.dir, entry.name)
      const record = await this.readRecordFile(filePath, memoryKeyFromFileName(entry.name), writerLocked)
      if (record) items.push(record)
    }

    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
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
    return this.withWriter(async () => {
      try {
        await unlink(filePath)
        return true
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return false
        throw error
      }
    })
  }

  /**
   * R454 / T179: consolidate an explicit duplicate group by keeping one active
   * target note and marking only the listed duplicate keys supersededBy it.
   * Values stay on disk (no delete), tags are merged into the target, and the
   * whole read/modify/write runs under the existing writer lock.
   */
  async consolidateDuplicates(
    keepKey: string,
    duplicateKeys: string[],
    options: { tags?: string[]; author?: string } = {},
  ): Promise<{ target: MemoryRecord; superseded: string[] }> {
    const keep = this.normalizeKey(keepKey)
    const duplicates = Array.from(new Set(duplicateKeys.map((key) => this.normalizeKey(key)))).filter(
      (key) => key !== keep,
    )
    if (duplicates.length === 0) throw new Error('At least one duplicate key is required.')
    return this.withWriter(async () => {
      const all = await this.readRecords(true)
      const byKey = new Map(all.map((record) => [record.key, record]))
      const target = byKey.get(keep)
      if (!target || target.supersededBy) {
        throw new Error(`Keep key "${keep}" is missing or already superseded.`)
      }
      const namespace = memoryKeyNamespace(keep)
      for (const key of duplicates) {
        const record = byKey.get(key)
        if (!record) throw new Error(`Duplicate key "${key}" was not found.`)
        if (record.supersededBy) throw new Error(`Duplicate key "${key}" is already superseded.`)
        if (memoryKeyNamespace(key) !== namespace) {
          throw new Error(`Duplicate key "${key}" is in a different namespace than "${keep}".`)
        }
      }
      const mergedTags = unionStrings(target.tags, [
        ...(options.tags ?? []),
        ...duplicates.flatMap((key) => byKey.get(key)?.tags ?? []),
      ])
      const mergedAuthors = options.author
        ? unionStrings(target.authors, [options.author])
        : target.authors
      const updatedTarget: MemoryRecord = {
        ...target,
        tags: mergedTags,
        author: options.author ?? target.author,
        authors: mergedAuthors,
        updatedAt: nextTimestamp(target.updatedAt),
      }
      await writeFileAtomic(join(this.dir, keyToFileName(keep)), JSON.stringify(updatedTarget, null, 2))
      for (const key of duplicates) {
        const record = byKey.get(key)!
        const updated: MemoryRecord = { ...record, supersededBy: keep }
        await writeFileAtomic(join(this.dir, keyToFileName(key)), JSON.stringify(updated, null, 2))
      }
      return { target: updatedTarget, superseded: duplicates }
    })
  }

  // The committed manifest remains intact while files move into place.
  // Recovery skips completed moves and retries cleanup before admitting writes.
  private async finishRestore(): Promise<void> {
    const manifest = JSON.parse(await readFile(join(this.readyPath, 'manifest'), 'utf8'))
    if (manifest?.version !== 1 || !Array.isArray(manifest.files) ||
        !manifest.files.every((name: unknown) => typeof name === 'string' && /^[A-Za-z0-9_-]+\.json$/.test(name))) {
      throw new Error('invalid_memory_restore')
    }
    const targets = new Set<string>(manifest.files)
    const remaining = new Set(await readdir(this.readyPath))
    for (const name of targets) {
      const destination = join(this.dir, name)
      if (remaining.has(name)) await rename(join(this.readyPath, name), destination)
      else if (!(await stat(destination)).isFile()) throw new Error('missing_memory_restore_record')
    }
    for (const entry of await readdir(this.dir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.json') && !targets.has(entry.name)) {
        await unlink(join(this.dir, entry.name))
      }
    }
    // Move the marker out of the committed state before removing it.
    await rename(this.readyPath, this.stagingPath)
    await rm(this.stagingPath, { recursive: true })
  }

  async replaceAll(records: MemoryRecord[]): Promise<void> {
    await ensureDir(this.dir)
    await this.withWriter(async () => {
      const files = new Set<string>()
      await mkdir(this.stagingPath, { mode: 0o700 })
      try {
        for (const rec of records) {
          const normalized = normalizeMemoryRecord(rec)
          if (!normalized?.key || typeof rec.value !== 'string') throw new Error('invalid_memory_restore_record')
          const name = keyToFileName(normalized.key)
          if (files.has(name)) throw new Error('duplicate_memory_restore_key')
          files.add(name)
          await writeFile(join(this.stagingPath, name), JSON.stringify(normalized, null, 2), { mode: 0o600 })
        }
        // A directory collision would otherwise make every later recovery fail.
        for (const entry of await readdir(this.dir, { withFileTypes: true })) {
          if (files.has(entry.name) && !entry.isFile()) throw new Error('invalid_memory_restore_destination')
        }
        await writeFile(join(this.stagingPath, 'manifest'), JSON.stringify({ version: 1, files: [...files] }), { mode: 0o600 })
        await rename(this.stagingPath, this.readyPath)
      } catch (error) {
        await rm(this.stagingPath, { recursive: true, force: true })
        throw error
      }
      await this.finishRestore()
    })
  }
}
