import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

import type { DatabaseSync } from 'node:sqlite'

import type { MemoryRecord } from './memory.js'
import { isMissingFile } from './storage-index.js'

interface MemoryRow {
  key: string
  value: string
  tags: string
  author: string | null
  authors: string
  session_id: string | null
  created_at: string
  updated_at: string
}

interface FileStamp {
  fileName: string
  mtimeMs: number
  size: number
}

const SELECT_COLUMNS = 'r.key, r.value, r.tags, r.author, r.authors, r.session_id, r.created_at, r.updated_at'

function parseRows(rows: MemoryRow[]): MemoryRecord[] {
  return rows.map((row) => ({
    key: row.key,
    value: row.value,
    tags: JSON.parse(row.tags) as string[],
    author: row.author,
    authors: JSON.parse(row.authors) as string[],
    sessionId: row.session_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

function toRow(record: MemoryRecord) {
  return {
    keyLc: record.key.toLowerCase(),
    valueLc: record.value.toLowerCase(),
    tagsLc: record.tags.map((tag) => tag.toLowerCase()).join('\n'),
    authorsLc: record.authors.map((item) => item.toLowerCase()).join('\n'),
    tagsJson: JSON.stringify(record.tags),
    authorsJson: JSON.stringify(record.authors),
  }
}

/**
 * Derived SQLite index for notes. Every row holds a copy of the note so list
 * pages do not read source files, while FTS5 only carries the short metadata
 * (key, tags, authors). Values are matched with SQLite's C-level `instr`, which
 * keeps the index near the size of the JSON source instead of tripling it.
 */
export class MemoryIndex {
  private readonly db: DatabaseSync
  private synced = false

  private readonly getByKey
  private readonly delFts
  private readonly delTags
  private readonly insRecord
  private readonly updRecord
  private readonly insFts
  private readonly insTag
  private readonly delRecord
  private readonly getMeta
  private readonly setMeta

  constructor(private readonly dir: string, DatabaseSync: new (path: string) => DatabaseSync) {
    this.db = new DatabaseSync(join(dir, '.index', 'memory.sqlite'))
    // The index is derived: a lost or corrupt database is rebuilt from JSON.
    this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA journal_size_limit = 16777216; PRAGMA wal_autocheckpoint = 4000;')
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS memory_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        key TEXT NOT NULL UNIQUE,
        value TEXT NOT NULL,
        tags TEXT NOT NULL,
        author TEXT,
        authors TEXT NOT NULL,
        session_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        file_name TEXT NOT NULL,
        file_mtime REAL NOT NULL DEFAULT 0,
        file_size INTEGER NOT NULL DEFAULT 0,
        key_lc TEXT NOT NULL,
        value_lc TEXT NOT NULL,
        tags_lc TEXT NOT NULL,
        authors_lc TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS memory_tags (
        record_id INTEGER NOT NULL,
        tag TEXT NOT NULL,
        PRIMARY KEY (record_id, tag)
      ) WITHOUT ROWID;
      CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
        key_lc, tags_lc, authors_lc, content='', contentless_delete=1, tokenize='trigram'
      );
      CREATE INDEX IF NOT EXISTS memory_updated ON memory_records(updated_at DESC);
      CREATE TABLE IF NOT EXISTS memory_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `)
    this.getByKey = this.db.prepare('SELECT id FROM memory_records WHERE key = ?')
    this.delFts = this.db.prepare('DELETE FROM memory_fts WHERE rowid = ?')
    this.delTags = this.db.prepare('DELETE FROM memory_tags WHERE record_id = ?')
    this.insRecord = this.db.prepare(`
      INSERT INTO memory_records (key, value, tags, author, authors, session_id, created_at, updated_at,
        file_name, file_mtime, file_size, key_lc, value_lc, tags_lc, authors_lc)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    this.updRecord = this.db.prepare(`
      UPDATE memory_records SET value = ?, tags = ?, author = ?, authors = ?, session_id = ?, created_at = ?,
        updated_at = ?, file_name = ?, file_mtime = ?, file_size = ?, key_lc = ?, value_lc = ?, tags_lc = ?,
        authors_lc = ? WHERE id = ?
    `)
    this.insFts = this.db.prepare('INSERT INTO memory_fts (rowid, key_lc, tags_lc, authors_lc) VALUES (?, ?, ?, ?)')
    this.insTag = this.db.prepare('INSERT OR IGNORE INTO memory_tags (record_id, tag) VALUES (?, ?)')
    this.delRecord = this.db.prepare('DELETE FROM memory_records WHERE id = ?')
    this.getMeta = this.db.prepare('SELECT value FROM memory_meta WHERE key = ?')
    this.setMeta = this.db.prepare('INSERT INTO memory_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  }

  close(): void {
    try {
      this.db.close()
    } catch {
      // already closed
    }
  }

  private stamp(): number | null {
    const row = this.getMeta.get('dir_mtime') as { value: string } | undefined
    if (!row) return null
    const parsed = Number(row.value)
    return Number.isFinite(parsed) ? parsed : null
  }

  private writeStamp(mtimeMs: number): void {
    this.setMeta.run('dir_mtime', String(mtimeMs))
  }

  private upsertNoTx(record: MemoryRecord, file: FileStamp): void {
    const row = toRow(record)
    const existing = this.getByKey.get(record.key) as { id: number } | undefined
    let id: number
    if (existing) {
      id = existing.id
      this.delFts.run(id)
      this.delTags.run(id)
      this.updRecord.run(
        record.value, row.tagsJson, record.author, row.authorsJson, record.sessionId, record.createdAt,
        record.updatedAt, file.fileName, file.mtimeMs, file.size, row.keyLc, row.valueLc, row.tagsLc, row.authorsLc, id,
      )
    } else {
      const result = this.insRecord.run(
        record.key, record.value, row.tagsJson, record.author, row.authorsJson, record.sessionId,
        record.createdAt, record.updatedAt, file.fileName, file.mtimeMs, file.size, row.keyLc, row.valueLc,
        row.tagsLc, row.authorsLc,
      )
      id = Number(result.lastInsertRowid)
    }
    this.insFts.run(id, row.keyLc, row.tagsLc, row.authorsLc)
    for (const tag of record.tags) this.insTag.run(id, tag)
  }

  private deleteNoTx(id: number): void {
    this.delFts.run(id)
    this.delTags.run(id)
    this.delRecord.run(id)
  }

  async upsert(record: MemoryRecord, file: FileStamp, dirMtimeMs?: number): Promise<void> {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.upsertNoTx(record, file)
      if (dirMtimeMs !== undefined) this.writeStamp(dirMtimeMs)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  async removeByKey(key: string, dirMtimeMs?: number): Promise<void> {
    const existing = this.getByKey.get(key) as { id: number } | undefined
    if (!existing) return
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.deleteNoTx(existing.id)
      if (dirMtimeMs !== undefined) this.writeStamp(dirMtimeMs)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /**
   * Brings the index in line with the source directory. The directory mtime
   * stamp makes warm reads one `stat`; when another process adds or atomically
   * replaces a file, the stamp changes and only files whose mtime/size differs
   * from the indexed row are read again.
   */
  async syncFromFiles(reader: (path: string) => Promise<MemoryRecord | null>): Promise<void> {
    let dirStat
    try {
      dirStat = await stat(this.dir)
    } catch (error) {
      if (isMissingFile(error)) return
      throw error
    }
    if (this.synced) {
      const stamped = this.stamp()
      if (stamped !== null && stamped === dirStat.mtimeMs) return
    }

    let names: string[]
    try {
      names = (await readdir(this.dir)).filter((name) => name.endsWith('.json'))
    } catch {
      return
    }
    const current = new Set(names)
    const existing = new Map(
      (this.db.prepare('SELECT id, file_name, file_mtime, file_size FROM memory_records').all() as { id: number; file_name: string; file_mtime: number; file_size: number }[])
        .map((row) => [row.file_name, row]),
    )
    for (let offset = 0; offset < names.length; offset += 200) {
      const slice = names.slice(offset, offset + 200)
      const prepared = await Promise.all(slice.map(async (name) => {
        try {
          const info = await stat(join(this.dir, name))
          const previous = existing.get(name)
          if (previous && previous.file_mtime === info.mtimeMs && previous.file_size === info.size) {
            return { name, skip: true as const }
          }
          const record = await reader(join(this.dir, name))
          return { name, skip: false as const, record, mtimeMs: info.mtimeMs, size: info.size, previous }
        } catch {
          return { name, skip: false as const, record: null, mtimeMs: 0, size: 0, previous: existing.get(name) }
        }
      }))
      this.db.exec('BEGIN IMMEDIATE')
      try {
        for (const entry of prepared) {
          if (entry.skip) continue
          if (entry.record) {
            this.upsertNoTx(entry.record, { fileName: entry.name, mtimeMs: entry.mtimeMs, size: entry.size })
          } else if (entry.previous) {
            this.deleteNoTx(entry.previous.id)
          }
        }
        this.db.exec('COMMIT')
      } catch (error) {
        this.db.exec('ROLLBACK')
        throw error
      }
    }
    const stale = [...existing.values()].filter((row) => !current.has(row.file_name))
    if (stale.length > 0) {
      this.db.exec('BEGIN IMMEDIATE')
      try {
        for (const row of stale) this.deleteNoTx(row.id)
        this.db.exec('COMMIT')
      } catch (error) {
        this.db.exec('ROLLBACK')
        throw error
      }
    }
    this.synced = true
    this.writeStamp(dirStat.mtimeMs)
  }

  private whereFor(options: { query?: string; tags?: string[]; author?: string }): { where: string; params: string[] } {
    const terms = (options.query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)
    const wanted = (options.tags ?? []).map((tag) => tag.trim().toLowerCase()).filter(Boolean)
    const author = options.author?.trim().toLowerCase() ?? ''
    const clauses: string[] = []
    const params: string[] = []
    for (const term of terms) {
      if ([...term].length >= 3) {
        clauses.push('(r.id IN (SELECT rowid FROM memory_fts WHERE memory_fts MATCH ?) OR instr(r.value_lc, ?) > 0)')
        params.push(`"${term.replaceAll('"', '""')}"`, term)
      } else {
        clauses.push('(instr(r.key_lc, ?) > 0 OR instr(r.value_lc, ?) > 0 OR instr(r.tags_lc, ?) > 0 OR instr(r.authors_lc, ?) > 0)')
        params.push(term, term, term, term)
      }
    }
    for (const tag of new Set(wanted)) {
      clauses.push('EXISTS (SELECT 1 FROM memory_tags t WHERE t.record_id = r.id AND t.tag = ?)')
      params.push(tag)
    }
    if (author) {
      clauses.push("instr(char(10) || r.authors_lc || char(10), char(10) || ? || char(10)) > 0")
      params.push(author)
    }
    return { where: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '', params }
  }

  /** Superset of the legacy substring matches for a query; ranking stays in JS. */
  candidates(options: { query: string; tags?: string[]; author?: string }): MemoryRecord[] {
    const { where, params } = this.whereFor(options)
    const rows = this.db.prepare(`
      SELECT ${SELECT_COLUMNS} FROM memory_records r ${where} ORDER BY r.updated_at DESC
    `).all(...params) as unknown as MemoryRow[]
    return parseRows(rows)
  }

  list(options: { tags?: string[]; author?: string } = {}): MemoryRecord[] {
    const { where, params } = this.whereFor(options)
    const rows = this.db.prepare(`
      SELECT ${SELECT_COLUMNS} FROM memory_records r ${where} ORDER BY r.updated_at DESC
    `).all(...params) as unknown as MemoryRow[]
    return parseRows(rows)
  }

  page(options: { tags?: string[]; author?: string; limit?: number; offset?: number } = {}): { total: number; records: MemoryRecord[] } {
    const { where, params } = this.whereFor(options)
    const count = this.db.prepare(`SELECT count(*) AS n FROM memory_records r ${where}`).get(...params) as { n: number }
    const limit = options.limit === undefined ? -1 : Math.max(0, options.limit)
    const offset = Math.max(0, options.offset ?? 0)
    const rows = this.db.prepare(`
      SELECT ${SELECT_COLUMNS} FROM memory_records r ${where} ORDER BY r.updated_at DESC LIMIT ? OFFSET ?
    `).all(...params, limit, offset) as unknown as MemoryRow[]
    return { total: count.n, records: parseRows(rows) }
  }
}
