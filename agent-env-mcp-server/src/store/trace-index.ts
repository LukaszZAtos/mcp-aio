import { open, stat } from 'node:fs/promises'
import { join } from 'node:path'

import type { DatabaseSync } from 'node:sqlite'

import { readTextFile } from '../lib/fsx.js'
import { isMissingFile } from './storage-index.js'
import type { TraceEvent, TraceFilter } from './traces.js'

interface TraceRow {
  event_json: string
}

interface TraceState {
  offset: number
  mtime: number
  size: number
}

function isTraceEvent(value: unknown): value is TraceEvent {
  if (typeof value !== 'object' || value === null) return false
  const event = value as Partial<TraceEvent>
  return typeof event.id === 'string' && typeof event.ts === 'string' && typeof event.sessionId === 'string'
}

function parseLines(text: string): TraceEvent[] {
  const events: TraceEvent[] = []
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (isTraceEvent(parsed)) events.push(parsed)
    } catch {
      // A truncated trailing line (killed mid-write) is skipped, not fatal.
    }
  }
  return events
}

/**
 * Derived SQLite index for traces. The full event JSON is stored once and the
 * filter columns are expression indexes over it, so the index stays close to
 * the JSONL file size. The file remains the source of truth.
 */
export class TraceIndex {
  private readonly db: DatabaseSync

  private readonly ins
  private readonly stateRow
  private readonly setState

  constructor(dir: string, DatabaseSync: new (path: string) => DatabaseSync) {
    this.db = new DatabaseSync(join(dir, '.index', 'traces.sqlite'))
    // Derived index: the JSONL file is the durable copy and rebuilds this.
    this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA journal_size_limit = 16777216; PRAGMA wal_autocheckpoint = 4000;')
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS trace_events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        event_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS trace_session ON trace_events(json_extract(event_json, '$.sessionId'), seq);
      CREATE INDEX IF NOT EXISTS trace_tool ON trace_events(json_extract(event_json, '$.tool'), seq);
      CREATE INDEX IF NOT EXISTS trace_status ON trace_events(json_extract(event_json, '$.status'), seq);
      CREATE INDEX IF NOT EXISTS trace_kind ON trace_events(json_extract(event_json, '$.kind'), seq);
      CREATE INDEX IF NOT EXISTS trace_ts ON trace_events(json_extract(event_json, '$.ts'), seq);
      CREATE TABLE IF NOT EXISTS trace_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        offset INTEGER NOT NULL,
        mtime REAL NOT NULL,
        size INTEGER NOT NULL
      );
    `)
    this.ins = this.db.prepare('INSERT OR IGNORE INTO trace_events (id, event_json) VALUES (?, ?)')
    this.stateRow = this.db.prepare('SELECT offset, mtime, size FROM trace_state WHERE id = 1')
    this.setState = this.db.prepare(`
      INSERT INTO trace_state (id, offset, mtime, size) VALUES (1, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET offset = excluded.offset, mtime = excluded.mtime, size = excluded.size
    `)
  }

  close(): void {
    try {
      this.db.close()
    } catch {
      // already closed
    }
  }

  private insertEvents(events: TraceEvent[]): void {
    if (events.length === 0) return
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const event of events) this.ins.run(event.id, JSON.stringify(event))
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  reset(): void {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.exec('DELETE FROM trace_events; DELETE FROM trace_state;')
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /** Rebuilds from the whole JSONL file. Used on first sync, truncation and compaction. */
  async rebuild(file: string): Promise<void> {
    const raw = (await readTextFile(file)) ?? ''
    const events = parseLines(raw)
    const info = await stat(file).catch(() => null)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.exec('DELETE FROM trace_events; DELETE FROM trace_state;')
      for (const event of events) this.ins.run(event.id, JSON.stringify(event))
      if (info) this.setState.run(info.size, info.mtimeMs, info.size)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /** Applies appended lines from the current byte offset; rebuilds on shrink/rewrite. */
  async sync(file: string): Promise<void> {
    let info
    try {
      info = await stat(file)
    } catch (error) {
      if (isMissingFile(error)) {
        this.reset()
        return
      }
      throw error
    }
    const state = this.stateRow.get() as TraceState | undefined
    const rewritten = !state || info.size < state.size || (info.size === state.size && info.mtimeMs !== state.mtime)
    if (rewritten) {
      await this.rebuild(file)
      return
    }
    if (info.size === state.size && info.mtimeMs === state.mtime && state.offset === info.size) return
    if (info.size <= state.offset) {
      this.setState.run(state.offset, info.mtimeMs, info.size)
      return
    }

    const length = info.size - state.offset
    const handle = await open(file, 'r')
    let buffer: Buffer
    try {
      buffer = Buffer.alloc(length)
      await handle.read(buffer, 0, length, state.offset)
    } finally {
      await handle.close()
    }
    // Only consume complete lines; a half-written trailing line is read again later.
    const lastNewline = buffer.lastIndexOf(0x0a)
    if (lastNewline === -1) {
      this.setState.run(state.offset, info.mtimeMs, info.size)
      return
    }
    const complete = buffer.subarray(0, lastNewline + 1).toString('utf8')
    this.insertEvents(parseLines(complete))
    this.setState.run(state.offset + lastNewline + 1, info.mtimeMs, info.size)
  }

  private whereFor(filter: TraceFilter): { where: string; params: string[] } {
    const clauses: string[] = []
    const params: string[] = []
    if (filter.sessionId) {
      clauses.push("json_extract(event_json, '$.sessionId') = ?")
      params.push(filter.sessionId)
    }
    if (filter.tool) {
      clauses.push("json_extract(event_json, '$.tool') = ?")
      params.push(filter.tool)
    }
    if (filter.status) {
      clauses.push("json_extract(event_json, '$.status') = ?")
      params.push(filter.status)
    }
    if (filter.kind) {
      clauses.push("json_extract(event_json, '$.kind') = ?")
      params.push(filter.kind)
    }
    const since = filter.since ? Date.parse(filter.since) : Number.NaN
    if (Number.isFinite(since)) {
      // ISO timestamps sort lexicographically; legacy compares parsed millis.
      clauses.push("json_extract(event_json, '$.ts') >= ?")
      params.push(new Date(since).toISOString())
    }
    return { where: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '', params }
  }

  read(filter: TraceFilter, retention: number): TraceEvent[] {
    const { where, params } = this.whereFor(filter)
    const limit = Math.max(1, Math.min(filter.limit ?? 100, retention))
    const rows = this.db.prepare(`
      SELECT event_json FROM trace_events ${where} ORDER BY seq DESC LIMIT ?
    `).all(...params, limit) as unknown as TraceRow[]
    return rows.reverse().map((row) => JSON.parse(row.event_json) as TraceEvent)
  }

  count(): number {
    return (this.db.prepare('SELECT count(*) AS n FROM trace_events').get() as { n: number }).n
  }

  summary(): { events: number; sessions: number; lastAt: string | null; errors: number } {
    const row = this.db.prepare(`
      SELECT count(*) AS events,
        count(DISTINCT json_extract(event_json, '$.sessionId')) AS sessions,
        sum(CASE WHEN json_extract(event_json, '$.status') = 'error' THEN 1 ELSE 0 END) AS errors,
        max(seq) AS last_seq
      FROM trace_events
    `).get() as { events: number; sessions: number; errors: number | null; last_seq: number | null }
    const last = row.last_seq
      ? (this.db.prepare("SELECT json_extract(event_json, '$.ts') AS ts FROM trace_events WHERE seq = ?").get(row.last_seq) as { ts: string } | undefined)
      : undefined
    return { events: row.events, sessions: row.sessions, lastAt: last?.ts ?? null, errors: row.errors ?? 0 }
  }
}
