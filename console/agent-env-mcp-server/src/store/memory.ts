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

/** What a note is. A decision and a scratch note age differently, so they are not one bucket. */
export const MEMORY_KINDS = [
  'context',
  'decision',
  'fact',
  'handoff',
  'lesson',
  'note',
  'preference',
  'runbook',
] as const
export type MemoryKind = (typeof MEMORY_KINDS)[number]

/** How far a note travels: one project, the whole team, or one person. */
export const MEMORY_SCOPES = ['project', 'team', 'user'] as const
export type MemoryScope = (typeof MEMORY_SCOPES)[number]

/** Unreviewed notes are hypotheses; `reviewed` means a human or a verifier accepted the claim. */
export const MEMORY_TRUST_LEVELS = ['unreviewed', 'reviewed'] as const
export type MemoryTrust = (typeof MEMORY_TRUST_LEVELS)[number]

export const DEFAULT_MEMORY_KIND: MemoryKind = 'note'
export const DEFAULT_MEMORY_SCOPE: MemoryScope = 'team'
export const DEFAULT_MEMORY_TRUST: MemoryTrust = 'unreviewed'

/**
 * Unknown values fall back to the default instead of throwing: a note written by an
 * older build (or a hand-edited file) must stay readable. Filtering, by contrast, is
 * exact — see `list`/`search`, where an unknown filter matches nothing rather than
 * silently widening to "all kinds".
 */
export function normalizeMemoryKind(raw: unknown): MemoryKind {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  return (MEMORY_KINDS as readonly string[]).includes(value) ? (value as MemoryKind) : DEFAULT_MEMORY_KIND
}

export function normalizeMemoryScope(raw: unknown): MemoryScope {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  return (MEMORY_SCOPES as readonly string[]).includes(value) ? (value as MemoryScope) : DEFAULT_MEMORY_SCOPE
}

export function normalizeMemoryTrust(raw: unknown): MemoryTrust {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  return (MEMORY_TRUST_LEVELS as readonly string[]).includes(value)
    ? (value as MemoryTrust)
    : DEFAULT_MEMORY_TRUST
}

export interface MemoryRecord {
  key: string
  value: string
  tags: string[]
  author: string | null
  authors: string[]
  sessionId: string | null
  /** Always present: a note saved before types existed reads as `note`/`team`/`unreviewed`. */
  kind: MemoryKind
  scope: MemoryScope
  trust: MemoryTrust
  createdAt: string
  updatedAt: string
}

export interface MemorySearchHit {
  key: string
  tags: string[]
  kind: MemoryKind
  scope: MemoryScope
  trust: MemoryTrust
  score: number
  excerpt: string
  updatedAt: string
}

/** Filters shared by `list` and `search`; every set filter must match. */
export interface MemoryFilter {
  kind?: MemoryKind
  scope?: MemoryScope
  trust?: MemoryTrust
}

function matchesFilter(record: MemoryRecord, filter: MemoryFilter | undefined): boolean {
  if (!filter) return true
  if (filter.kind && record.kind !== filter.kind) return false
  if (filter.scope && record.scope !== filter.scope) return false
  if (filter.trust && record.trust !== filter.trust) return false
  return true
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
    kind: normalizeMemoryKind(obj.kind),
    scope: normalizeMemoryScope(obj.scope),
    trust: normalizeMemoryTrust(obj.trust),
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
    meta?: {
      author?: string | null
      sessionId?: string | null
      kind?: MemoryKind
      scope?: MemoryScope
      trust?: MemoryTrust
    },
  ): Promise<MemoryRecord> {
    const normalized = this.normalizeKey(key)
    const filePath = join(this.dir, keyToFileName(normalized))

    return withLock(this.lockDir, `memory-${keyToFileName(normalized)}`, async () => {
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
        kind: normalizeMemoryKind(meta?.kind ?? existing?.kind),
        scope: normalizeMemoryScope(meta?.scope ?? existing?.scope),
        // Trust only ratchets up: appending to a reviewed note must not quietly make
        // claims unreviewed again, and merging raw text must not launder trust.
        trust:
          meta?.trust === 'reviewed' || existing?.trust === 'reviewed' ? 'reviewed' : normalizeMemoryTrust(meta?.trust),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }

      await writeFileAtomic(filePath, JSON.stringify(record, null, 2))
      return record
    })
  }

  async list(options?: { prefix?: string; tag?: string } & MemoryFilter): Promise<MemoryRecord[]> {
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
        if (prefix && !item.key.toLowerCase().startsWith(prefix)) return false
        if (tag && !item.tags.some((t) => t.toLowerCase() === tag)) return false
        return matchesFilter(item, options)
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async search(options: {
    query: string
    tag?: string
    limit?: number
    offset?: number
  } & MemoryFilter): Promise<{ hits: MemorySearchHit[]; total: number }> {
    const all = await this.list({
      tag: options.tag,
      kind: options.kind,
      scope: options.scope,
      trust: options.trust,
    })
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
          kind: record.kind,
          scope: record.scope,
          trust: record.trust,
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
    return withLock(this.lockDir, `memory-${keyToFileName(normalized)}`, async () => {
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
    await withLock(this.lockDir, 'memory-replace-all', async () => {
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
