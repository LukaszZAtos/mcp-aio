import { createHash } from 'node:crypto'
import { readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { directFiles, type RestoreJournal } from './restore-journal.js'

export interface MemoryRecord {
  key: string
  value: string
  tags: string[]
  author: string | null
  authors: string[]
  sessionId: string | null
  createdAt: string
  updatedAt: string
}

export interface MemorySearchHit {
  key: string
  tags: string[]
  score: number
  excerpt: string
  updatedAt: string
}

function keyToFileName(key: string): string {
  const name = `${Buffer.from(key, 'utf8').toString('base64url')}.json`
  // Preserve existing filenames. A dot cannot occur in a base64url key.
  return name.length <= 255 ? name : `sha256.${createHash('sha256').update(key).digest('hex')}.json`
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
  const key = obj.key.trim().replace(/^\/+|\/+$/g, '')
  if (!key || !Object.hasOwn(obj, 'value')) return null
  const value = typeof obj.value === 'string' ? obj.value : String(obj.value ?? '')
  const author = typeof obj.author === 'string' && obj.author.trim() ? obj.author.trim() : null
  const authors = normalizeStringList(obj.authors, false)
  if (author && !authors.includes(author)) authors.push(author)
  const now = new Date(0).toISOString()
  return {
    key,
    value,
    tags: normalizeStringList(obj.tags, true),
    author,
    authors,
    sessionId: typeof obj.sessionId === 'string' && obj.sessionId.trim() ? obj.sessionId.trim() : null,
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : now,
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

  private async readRecord(fileName: string): Promise<MemoryRecord | null> {
    const raw = await readTextFile(join(this.dir, fileName))
    if (raw === null) return null
    let record: MemoryRecord | null
    try {
      record = normalizeMemoryRecord(JSON.parse(raw))
    } catch {
      throw new Error('Invalid JSON in memory record.')
    }
    if (!record || (keyToFileName(record.key) !== fileName && `${record.key.replaceAll('/', '__')}.json` !== fileName)) {
      throw new Error('Invalid memory record or mismatched key.')
    }
    return record
  }

  async get(key: string): Promise<MemoryRecord | null> {
    const normalized = this.normalizeKey(key)
    const record = await this.readRecord(keyToFileName(normalized))
    if (record && record.key !== normalized) throw new Error('Memory key mismatch.')
    return record
  }

  async set(
    key: string,
    value: string,
    tags: string[] | unknown = [],
    mode: 'overwrite' | 'append' = 'overwrite',
    meta?: { author?: string | null; sessionId?: string | null },
  ): Promise<MemoryRecord> {
    const normalized = this.normalizeKey(key)
    const filePath = join(this.dir, keyToFileName(normalized))

    return withLock(this.lockDir, 'memory-replace-all', async () => {
      const existing = await this.get(normalized)
      const now = new Date().toISOString()
      const author = meta?.author ?? existing?.author ?? null
      const authorsSet = new Set<string>(existing?.authors ?? [])
      if (author) authorsSet.add(author)

      const incomingTags = normalizeStringList(tags, true)
      const mergedTags = Array.from(
        new Set(mode === 'append' ? [...(existing?.tags ?? []), ...incomingTags] : incomingTags),
      )

      const nextValue =
        mode === 'append' && existing
          ? `${existing.value.trimEnd()}\n\n${value}`
          : value

      const record: MemoryRecord = {
        key: normalized,
        value: nextValue,
        tags: mergedTags,
        author,
        authors: Array.from(authorsSet),
        sessionId: meta?.sessionId ?? existing?.sessionId ?? null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }

      await writeFileAtomic(filePath, JSON.stringify(record, null, 2))
      return record
    })
  }

  async list(options?: { prefix?: string; tag?: string }): Promise<MemoryRecord[]> {
    return this.listRecords(false, options)
  }

  async listForSnapshot(): Promise<MemoryRecord[]> {
    return withLock(this.lockDir, 'memory-replace-all', () => this.listRecords(true))
  }

  private async listRecords(strict: boolean, options?: { prefix?: string; tag?: string }): Promise<MemoryRecord[]> {
    await ensureDir(this.dir)
    const entries = await readdir(this.dir, { withFileTypes: true })
    const items: MemoryRecord[] = []
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      try {
        const record = await this.readRecord(entry.name)
        if (record) items.push(record)
        else if (strict) throw new Error('Memory record disappeared during snapshot.')
      } catch (error) {
        if (strict) throw error
      }
    }

    const prefix = options?.prefix?.trim().toLowerCase()
    const tag = options?.tag?.trim().toLowerCase()

    return items
      .filter((item) => {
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
  }): Promise<{ hits: MemorySearchHit[]; total: number }> {
    const all = await this.list({ tag: options.tag })
    const query = options.query.trim().toLowerCase()
    const terms = query.split(/\s+/).filter(Boolean)

    const scored: MemorySearchHit[] = []
    for (const record of all) {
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
    return withLock(this.lockDir, 'memory-replace-all', async () => {
      try {
        await unlink(filePath)
        return true
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return false
        throw error
      }
    })
  }

  async replaceAll(records: MemoryRecord[], journal?: RestoreJournal): Promise<void> {
    await ensureDir(this.dir)
    await withLock(this.lockDir, 'memory-replace-all', async () => {
      const files = journal?.filesFor(this.lockDir, 'memory-replace-all') ?? directFiles
      const entries = await readdir(this.dir, { withFileTypes: true })
      const targetFiles = new Map<string, MemoryRecord>()
      for (const rec of records) {
        const normalized = normalizeMemoryRecord(rec)
        if (!normalized) throw new Error('Invalid memory record in snapshot.')
        const fileName = keyToFileName(normalized.key)
        if (targetFiles.has(fileName)) throw new Error('Duplicate memory key in snapshot.')
        targetFiles.set(fileName, normalized)
      }
      for (const [fileName, normalized] of targetFiles) {
        await files.write(join(this.dir, fileName), JSON.stringify(normalized, null, 2))
      }
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.json')) continue
        if (!targetFiles.has(entry.name)) await files.unlink(join(this.dir, entry.name))
      }
    })
  }
}
