import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, readTextFile, removeTree, shortHash, slugify, writeFileAtomic } from '../lib/fsx.js'

export interface MemoryRecord {
  key: string
  value: string
  tags: string[]
  createdAt: string
  updatedAt: string
}

export interface MemoryHit {
  key: string
  tags: string[]
  updatedAt: string
  excerpt: string
  score: number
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

function excerptFor(record: MemoryRecord, query: string): string {
  const flat = record.value.replace(/\s+/g, ' ').trim()
  if (!query) return flat.slice(0, 160)
  const at = flat.toLowerCase().indexOf(query.toLowerCase())
  if (at === -1) return flat.slice(0, 160)
  const start = Math.max(0, at - 60)
  const end = Math.min(flat.length, at + query.length + 100)
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`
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

  private async readFile(path: string): Promise<MemoryRecord | null> {
    const raw = await readTextFile(path)
    if (raw === null) return null
    try {
      const parsed = JSON.parse(raw) as Partial<MemoryRecord>
      if (typeof parsed.key !== 'string' || typeof parsed.value !== 'string') return null
      return {
        key: parsed.key,
        value: parsed.value,
        tags: Array.isArray(parsed.tags) ? parsed.tags.filter((tag): tag is string => typeof tag === 'string') : [],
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
    const records: MemoryRecord[] = []
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const record = await this.readFile(join(this.dir, name))
      if (record) records.push(record)
    }
    return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async get(key: string): Promise<MemoryRecord | null> {
    const direct = await this.readFile(this.fileFor(key))
    if (direct && direct.key === key) return direct
    // Slug collisions: fall back to an exact scan.
    const all = await this.list()
    return all.find((record) => record.key === key) ?? null
  }

  async set(key: string, value: string, tags: string[] | undefined, mode: 'overwrite' | 'append'): Promise<MemoryRecord> {
    await this.init()
    const existing = await this.get(key)
    const now = new Date().toISOString()
    const nextValue = mode === 'append' && existing ? `${existing.value}\n${value}` : value
    const record: MemoryRecord = {
      key,
      value: nextValue,
      tags: normalizeTags(tags ?? existing?.tags),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    // A key whose slug collides with another key gets a hashed suffix.
    const base = this.fileFor(key)
    const occupant = await this.readFile(base)
    const path = occupant && occupant.key !== key ? join(this.dir, `${slugify(key, 'memory')}-${shortHash(key)}.json`) : base
    await writeFileAtomic(path, `${JSON.stringify(record, null, 2)}\n`)
    return record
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

  async search(options: { query: string; tags?: string[]; limit: number; offset: number }): Promise<{
    total: number
    hits: MemoryHit[]
  }> {
    const needle = options.query.trim().toLowerCase()
    const wanted = normalizeTags(options.tags)
    const all = await this.list()
    const hits: MemoryHit[] = []
    for (const record of all) {
      if (wanted.length > 0 && !wanted.every((tag) => record.tags.includes(tag))) continue
      let score = 0
      if (needle) {
        if (record.key.toLowerCase() === needle) score += 10
        if (record.key.toLowerCase().includes(needle)) score += 5
        if (record.tags.some((tag) => tag.includes(needle))) score += 3
        if (record.value.toLowerCase().includes(needle)) score += 2
        if (score === 0) continue
      }
      hits.push({
        key: record.key,
        tags: record.tags,
        updatedAt: record.updatedAt,
        excerpt: excerptFor(record, needle),
        score,
      })
    }
    hits.sort((a, b) => b.score - a.score || b.updatedAt.localeCompare(a.updatedAt))
    return { total: hits.length, hits: hits.slice(options.offset, options.offset + options.limit) }
  }
}
