/**
 * Optional SQLite FTS5 sidecar index for RagStore using Node's built-in `node:sqlite`.
 *
 * Accelerates candidate pre-filtering on large corpora and supports Unicode
 * diacritic-insensitive matching (`unicode61 remove_diacritics 2`) for Polish/English
 * queries. Fails gracefully if SQLite FTS5 is unavailable or the file cannot be opened;
 * the JSON lexical index remains the authoritative source of truth.
 */
import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

export interface RagFtsChunkInput {
  id: string
  collection: string
  title: string
  sourcePath: string | null
  text: string
}

export interface RagFtsStats {
  available: boolean
  file: string
  chunksCount: number
  bytes: number
}

function escapeFtsTerm(raw: string): string | null {
  const clean = raw
    .replace(/["'()*^:+\-~\\/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (clean.length < 2) return null
  return `"${clean.replace(/"/g, '""')}"`
}

export function buildFtsMatchQuery(terms: readonly string[], maxTerms = 24): string | null {
  const unique: string[] = []
  const seen = new Set<string>()
  for (const term of terms) {
    const escaped = escapeFtsTerm(term)
    if (!escaped || seen.has(escaped)) continue
    seen.add(escaped)
    unique.push(escaped)
    if (unique.length >= maxTerms) break
  }
  if (unique.length === 0) return null
  return unique.join(' OR ')
}

export function computeChunksSignature(chunks: readonly RagFtsChunkInput[]): string {
  const hash = createHash('sha256')
  hash.update(String(chunks.length))
  for (const chunk of chunks) {
    hash.update('\0')
    hash.update(chunk.id)
    hash.update('\0')
    hash.update(chunk.collection)
    hash.update('\0')
    hash.update(String(chunk.text.length))
  }
  return hash.digest('hex').slice(0, 24)
}

export class RagFtsSidecar {
  private lastSyncedSignature: string | null = null
  private available = true

  constructor(readonly filePath: string) {}

  private open(): DatabaseSync | null {
    if (!this.available) return null
    try {
      const db = new DatabaseSync(this.filePath)
      db.exec('PRAGMA journal_mode = WAL;')
      db.exec('PRAGMA synchronous = NORMAL;')
      db.exec(
        "CREATE VIRTUAL TABLE IF NOT EXISTS rag_fts USING fts5(chunk_id UNINDEXED, collection UNINDEXED, title, source_path, text, tokenize='unicode61 remove_diacritics 2');",
      )
      db.exec('CREATE TABLE IF NOT EXISTS rag_fts_meta (key TEXT PRIMARY KEY, value TEXT);')
      return db
    } catch {
      this.available = false
      return null
    }
  }

  /** Incrementally replace chunks for a single document (O(docChunks)). */
  upsertDocChunks(docId: string, docChunks: readonly RagFtsChunkInput[], allChunks: readonly RagFtsChunkInput[]): boolean {
    const signature = computeChunksSignature(allChunks)
    const db = this.open()
    if (!db) return false
    let closed = false
    const safeClose = () => {
      if (!closed) {
        closed = true
        try { db.close() } catch { /* ignore */ }
      }
    }
    try {
      const existingMeta = db.prepare('SELECT value FROM rag_fts_meta WHERE key = ?').get('chunk_count') as
        | { value?: string }
        | undefined
      if (!existingMeta) {
        safeClose()
        return this.syncChunks(allChunks, true)
      }
      db.exec('BEGIN IMMEDIATE;')
      try {
        db.prepare('DELETE FROM rag_fts WHERE chunk_id LIKE ?;').run(`${docId}_c%`)
        const insert = db.prepare(
          'INSERT INTO rag_fts (chunk_id, collection, title, source_path, text) VALUES (?, ?, ?, ?, ?);',
        )
        for (const chunk of docChunks) {
          insert.run(chunk.id, chunk.collection, chunk.title, chunk.sourcePath ?? '', chunk.text)
        }
        db.prepare('INSERT OR REPLACE INTO rag_fts_meta (key, value) VALUES (?, ?);').run('signature', signature)
        db.prepare('INSERT OR REPLACE INTO rag_fts_meta (key, value) VALUES (?, ?);').run(
          'chunk_count',
          String(allChunks.length),
        )
        db.exec('COMMIT;')
        this.lastSyncedSignature = signature
        return true
      } catch (err) {
        try { db.exec('ROLLBACK;') } catch { /* ignore */ }
        throw err
      }
    } catch {
      return false
    } finally {
      safeClose()
    }
  }

  /** Incrementally delete chunks for a single document (O(docChunks)). */
  deleteDocChunks(docId: string, allChunks: readonly RagFtsChunkInput[]): boolean {
    const signature = computeChunksSignature(allChunks)
    const db = this.open()
    if (!db) return false
    try {
      db.exec('BEGIN IMMEDIATE;')
      try {
        db.prepare('DELETE FROM rag_fts WHERE chunk_id LIKE ?;').run(`${docId}_c%`)
        db.prepare('INSERT OR REPLACE INTO rag_fts_meta (key, value) VALUES (?, ?);').run('signature', signature)
        db.prepare('INSERT OR REPLACE INTO rag_fts_meta (key, value) VALUES (?, ?);').run(
          'chunk_count',
          String(allChunks.length),
        )
        db.exec('COMMIT;')
        this.lastSyncedSignature = signature
        return true
      } catch (err) {
        try { db.exec('ROLLBACK;') } catch { /* ignore */ }
        throw err
      }
    } catch {
      return false
    } finally {
      try { db.close() } catch { /* ignore */ }
    }
  }

  /** Rebuild the sidecar index when chunk signature changed. Returns true when synced. */
  syncChunks(chunks: readonly RagFtsChunkInput[], force = false): boolean {
    const signature = computeChunksSignature(chunks)
    if (!force && this.lastSyncedSignature === signature) return true
    const db = this.open()
    if (!db) return false
    try {
      if (!force) {
        const metaRow = db.prepare('SELECT value FROM rag_fts_meta WHERE key = ?').get('signature') as
          | { value?: string }
          | undefined
        if (metaRow?.value === signature) {
          this.lastSyncedSignature = signature
          return true
        }
      }
      db.exec('BEGIN IMMEDIATE;')
      try {
        db.exec('DELETE FROM rag_fts;')
        const insert = db.prepare(
          'INSERT INTO rag_fts (chunk_id, collection, title, source_path, text) VALUES (?, ?, ?, ?, ?);',
        )
        for (const chunk of chunks) {
          insert.run(
            chunk.id,
            chunk.collection,
            chunk.title,
            chunk.sourcePath ?? '',
            chunk.text,
          )
        }
        db.prepare('INSERT OR REPLACE INTO rag_fts_meta (key, value) VALUES (?, ?);').run('signature', signature)
        db.prepare('INSERT OR REPLACE INTO rag_fts_meta (key, value) VALUES (?, ?);').run(
          'chunk_count',
          String(chunks.length),
        )
        db.exec('COMMIT;')
        this.lastSyncedSignature = signature
        return true
      } catch (err) {
        try {
          db.exec('ROLLBACK;')
        } catch {
          // ignore rollback error
        }
        throw err
      }
    } catch {
      return false
    } finally {
      try {
        db.close()
      } catch {
        // ignore close error
      }
    }
  }

  /** Query matching chunk IDs ranked by SQLite FTS5 BM25. Returns null if unavailable. */
  queryCandidateIds(
    terms: readonly string[],
    collection: string | null,
    limit = 400,
    expectedSignature?: string,
  ): string[] | null {
    const matchExpr = buildFtsMatchQuery(terms)
    if (!matchExpr) return []
    const db = this.open()
    if (!db) return null
    try {
      if (expectedSignature) {
        const metaRow = db.prepare('SELECT value FROM rag_fts_meta WHERE key = ?').get('signature') as
          | { value?: string }
          | undefined
        if (metaRow?.value !== expectedSignature) {
          return null
        }
      }
      const cappedLimit = Math.min(Math.max(1, Math.floor(limit)), 1000)
      const rows = collection
        ? (db
            .prepare(
              'SELECT chunk_id FROM rag_fts WHERE rag_fts MATCH ? AND collection = ? ORDER BY bm25(rag_fts, 0.0, 0.0, 3.0, 2.0, 1.0) LIMIT ?;',
            )
            .all(matchExpr, collection, cappedLimit) as Array<{ chunk_id?: string }>)
        : (db
            .prepare(
              'SELECT chunk_id FROM rag_fts WHERE rag_fts MATCH ? ORDER BY bm25(rag_fts, 0.0, 0.0, 3.0, 2.0, 1.0) LIMIT ?;',
            )
            .all(matchExpr, cappedLimit) as Array<{ chunk_id?: string }>)
      return rows
        .map((row) => (typeof row.chunk_id === 'string' ? row.chunk_id : ''))
        .filter((id) => id.length > 0)
    } catch {
      return null
    } finally {
      try {
        db.close()
      } catch {
        // ignore close error
      }
    }
  }

  stats(): RagFtsStats {
    let bytes = 0
    try {
      bytes = statSync(this.filePath).size
    } catch {
      return { available: this.available, file: this.filePath, chunksCount: 0, bytes: 0 }
    }
    const db = this.open()
    if (!db) {
      return { available: false, file: this.filePath, chunksCount: 0, bytes }
    }
    try {
      const row = db.prepare('SELECT value FROM rag_fts_meta WHERE key = ?').get('chunk_count') as
        | { value?: string }
        | undefined
      const count = row?.value ? Number.parseInt(row.value, 10) : 0
      return {
        available: true,
        file: this.filePath,
        chunksCount: Number.isFinite(count) ? count : 0,
        bytes,
      }
    } catch {
      return { available: false, file: this.filePath, chunksCount: 0, bytes }
    } finally {
      try {
        db.close()
      } catch {
        // ignore close error
      }
    }
  }
}
