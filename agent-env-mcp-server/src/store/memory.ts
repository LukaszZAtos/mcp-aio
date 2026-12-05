import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, readTextFile, removeTree, shortHash, slugify, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

export interface MemoryRecord {
  key: string
  value: string
  tags: string[]
  /** Agent label of the latest write; null for notes written before attribution existed. */
  author: string | null
  /** Every agent label that has written this key, oldest first. */
  authors: string[]
  /** Session that performed the latest write, when known. */
  sessionId: string | null
  createdAt: string
  updatedAt: string
}

export type MatchField = 'key' | 'tag' | 'value' | 'author'

export interface MemoryHit {
  key: string
  tags: string[]
  author: string | null
  updatedAt: string
  /** A window around the first match, never the whole note. */
  snippet: string
  score: number
  /** Which parts of the record the query matched, strongest first. */
  matched: MatchField[]
}

export interface MemoryWriteContext {
  author: string
  sessionId?: string
}

function normalizeTags(tags: string[] | undefined): string[] {
  if (!tags) return []
  const seen = new Set<string>()
  for (const tag of tags) {
    const clean = tag.trim().toLowerCase()
    if (clean) seen.add(clean)
  }
  return [...seen].sort()
}

function normalizeAuthors(value: unknown, fallback: string | null): string[] {
  const seen = new Set<string>()
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item !== 'string') continue
      const clean = item.trim()
      if (clean) seen.add(clean)
    }
  }
  if (fallback) seen.add(fallback)
  return [...seen]
}

const SNIPPET_CHARS = 200

/** A window around the first matching term, or the head of the note. */
function snippetFor(record: MemoryRecord, terms: string[]): string {
  const flat = record.value.replace(/\s+/g, ' ').trim()
  if (flat.length === 0) return ''
  const lower = flat.toLowerCase()
  let at = -1
  let length = 0
  for (const term of terms) {
    const index = lower.indexOf(term)
    if (index === -1) continue
    if (at === -1 || index < at) {
      at = index
      length = term.length
    }
  }
  if (at === -1) return flat.slice(0, SNIPPET_CHARS)
  const start = Math.max(0, at - 60)
  const end = Math.min(flat.length, at + length + 120)
  const text = `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`
  return text.length > SNIPPET_CHARS ? `${text.slice(0, SNIPPET_CHARS - 1)}…` : text
}

/** Runs `read` over `items` with a bounded number in flight. */
async function mapLimit<T, R>(items: T[], limit: number, read: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await read(items[index]!)
    }
  })
  await Promise.all(workers)
  return results
}

/** One JSON file per key under the memory directory. Small and greppable. */
export class MemoryStore {
  constructor(private readonly dir: string) {}

  async init(): Promise<void> {
    await ensureDir(this.dir)
  }

  private fileFor(key: string): string {
    return join(this.dir, `${slugify(key, 'memory')}.json`)
  }

  /** Lock files sit in .locks inside the shared directory; listings only read *.json. */

  private async readFile(path: string): Promise<MemoryRecord | null> {
    const raw = await readTextFile(path)
    if (raw === null) return null
    try {
      const parsed = JSON.parse(raw) as Partial<MemoryRecord>
      if (typeof parsed.key !== 'string' || typeof parsed.value !== 'string') return null
      const author = typeof parsed.author === 'string' && parsed.author.trim() ? parsed.author.trim() : null
      return {
        key: parsed.key,
        value: parsed.value,
        tags: Array.isArray(parsed.tags) ? parsed.tags.filter((tag): tag is string => typeof tag === 'string') : [],
        author,
        authors: normalizeAuthors(parsed.authors, author),
        sessionId: typeof parsed.sessionId === 'string' && parsed.sessionId.trim() ? parsed.sessionId.trim() : null,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date(0).toISOString(),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
      }
    } catch {
      return null
    }
  }

  /** Every record, newest first. Corrupt files are skipped instead of failing the call. */
  async list(): Promise<MemoryRecord[]> {
    await this.init()
    let names: string[]
    try {
      names = await readdir(this.dir)
    } catch {
      return []
    }
    // Bounded concurrency: a thousand notes are read in one go, ten thousand
    // still finish quickly without opening them all at once.
    const files = names.filter((name) => name.endsWith('.json'))
    const records = (await mapLimit(files, 32, (name) => this.readFile(join(this.dir, name)))).filter(
      (record): record is MemoryRecord => record !== null,
    )
    return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async get(key: string): Promise<MemoryRecord | null> {
    const direct = await this.readFile(this.fileFor(key))
    if (direct && direct.key === key) return direct
    // Slug collisions: fall back to an exact scan.
    const all = await this.list()
    return all.find((record) => record.key === key) ?? null
  }

  async set(
    key: string,
    value: string,
    tags: string[] | undefined,
    mode: 'overwrite' | 'append',
    context?: MemoryWriteContext,
  ): Promise<MemoryRecord> {
    await this.init()
    const author = context?.author.trim() || null
    return withLock(join(this.dir, '.locks'), `note-${slugify(key, 'memory')}-${shortHash(key)}`, async () => {
      const existing = await this.get(key)
      const now = new Date().toISOString()
      const nextValue = mode === 'append' && existing ? `${existing.value}\n${value}` : value
      const record: MemoryRecord = {
        key,
        value: nextValue,
        tags: normalizeTags(tags ?? existing?.tags),
        author: author ?? existing?.author ?? null,
        authors: normalizeAuthors(existing?.authors, author ?? existing?.author ?? null),
        sessionId: context?.sessionId ?? existing?.sessionId ?? null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }
      // A key whose slug collides with another key gets a hashed suffix.
      const base = this.fileFor(key)
      const occupant = await this.readFile(base)
      const path = occupant && occupant.key !== key ? join(this.dir, `${slugify(key, 'memory')}-${shortHash(key)}.json`) : base
      await writeFileAtomic(path, `${JSON.stringify(record, null, 2)}\n`)
      return record
    })
  }

  async delete(key: string): Promise<boolean> {
    const path = this.fileFor(key)
    const direct = await this.readFile(path)
    if (direct && direct.key === key) {
      await removeTree(path)
      return true
    }
    const collided = join(this.dir, `${slugify(key, 'memory')}-${shortHash(key)}.json`)
    const record = await this.readFile(collided)
    if (record && record.key === key) {
      await removeTree(collided)
      return true
    }
    const found = await this.get(key)
    if (!found) return false
    const actual = this.fileFor(found.key)
    await removeTree(actual)
    return true
  }

  /**
   * Ranks notes instead of listing matches: an exact key beats a key prefix,
   * which beats a tag, which beats the body. Every term of the query must match
   * somewhere (key, tags, value or author), and the newest note wins a tie.
   */
  async search(options: { query: string; tags?: string[]; author?: string; limit: number; offset: number }): Promise<{
    total: number
    hits: MemoryHit[]
  }> {
    const needle = options.query.trim().toLowerCase()
    const terms = needle.split(/\s+/).filter(Boolean)
    const wanted = normalizeTags(options.tags)
    const author = options.author?.trim().toLowerCase() ?? ''
    const all = await this.list()
    const hits: MemoryHit[] = []

    for (const record of all) {
      if (wanted.length > 0 && !wanted.every((tag) => record.tags.includes(tag))) continue
      if (author && !record.authors.some((item) => item.toLowerCase() === author)) continue

      const key = record.key.toLowerCase()
      const tagList = record.tags.map((tag) => tag.toLowerCase())
      const value = record.value.toLowerCase()
      const authors = record.authors.map((item) => item.toLowerCase())
      let score = 0
      let termsHit = 0
      const matched = new Set<MatchField>()

      for (const term of terms) {
        let hit = false
        // An exact key or a key prefix is the strongest signal: the caller
        // already knows what the note is called.
        if (key === term) score += 100
        else if (key.startsWith(term)) score += 30
        else if (key.includes(term)) score += 20
        if (key === term || key.includes(term)) {
          matched.add('key')
          hit = true
        }

        if (tagList.includes(term)) score += 25
        else if (tagList.some((tag) => tag.includes(term))) score += 12
        if (tagList.some((tag) => tag.includes(term))) {
          matched.add('tag')
          hit = true
        }

        const at = value.indexOf(term)
        if (at !== -1) {
          score += 8
          // A term that opens the note is usually what the note is about.
          if (at < 120) score += 2
          matched.add('value')
          hit = true
        }

        if (authors.some((item) => item.includes(term))) {
          score += 3
          matched.add('author')
          hit = true
        }

        if (hit) termsHit += 1
      }

      // Every term has to land somewhere, otherwise "deploy kubernetes" would
      // return every note that mentions either one.
      if (terms.length > 0 && termsHit < terms.length) continue
      hits.push({
        key: record.key,
        tags: record.tags,
        author: record.author,
        updatedAt: record.updatedAt,
        snippet: snippetFor(record, terms),
        score,
        matched: (['key', 'tag', 'value', 'author'] as MatchField[]).filter((field) => matched.has(field)),
      })
    }

    // Without a query every note is a hit: recency is the only order that helps.
    hits.sort((a, b) => b.score - a.score || b.updatedAt.localeCompare(a.updatedAt))
    return { total: hits.length, hits: hits.slice(options.offset, options.offset + options.limit) }
  }

  /** One note from an archive, written the same way memory_set writes it. */
  async importRecord(record: MemoryRecord, options: { overwrite: boolean }): Promise<'imported' | 'skipped' | 'overwritten'> {
    await this.init()
    const existing = await this.get(record.key)
    if (existing && !options.overwrite) return 'skipped'
    return withLock(join(this.dir, '.locks'), `note-${slugify(record.key, 'memory')}-${shortHash(record.key)}`, async () => {
      const base = this.fileFor(record.key)
      const occupant = await this.readFile(base)
      const path = occupant && occupant.key !== record.key ? join(this.dir, `${slugify(record.key, 'memory')}-${shortHash(record.key)}.json`) : base
      await writeFileAtomic(path, `${JSON.stringify(record, null, 2)}\n`)
      return existing ? 'overwritten' : 'imported'
    })
  }
}
