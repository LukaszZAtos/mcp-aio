import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

import { ensureDir, resolveInsideReal } from '../lib/fsx.js'

const DB_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,48}$/
const FORBIDDEN_SQL_RE =
  /\b(attach\s+database|attach\b|detach\b|load_extension|sqlite_master\s*=|writable_schema|trusted_schema)\b/i
const READONLY_PREFIX_RE = /^\s*(select|with|explain|values)\b/i
const ALLOWED_WRITE_PREFIX_RE =
  /^\s*(insert|update|delete|replace|create\s+(?:table|unique\s+index|index|view|trigger)|alter\s+table|drop\s+(?:table|index|view|trigger))\b/i

export interface SqliteDatabaseSummary {
  name: string
  bytes: number
  updatedAt: string
  tablesCount: number
}

export interface SqliteColumnInfo {
  cid: number
  name: string
  type: string
  notnull: boolean
  defaultValue: string | null
  pk: boolean
}

export interface SqliteTableSchema {
  name: string
  type: 'table' | 'view'
  sql: string
  rowCount: number | null
  columns: SqliteColumnInfo[]
}

export interface SqliteSchemaView {
  database: string
  bytes: number
  tables: SqliteTableSchema[]
  indexes: Array<{ name: string; tableName: string; sql: string }>
}

export interface SqliteQueryResult {
  database: string
  columns: string[]
  rows: Record<string, unknown>[]
  rowCount: number
  truncated: boolean
  durationMs: number
}

export interface SqliteExecuteResult {
  database: string
  changes: number
  lastInsertRowid: number | string
  durationMs: number
}

export function normalizeDatabaseName(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/\.sqlite3?$/i, '')
  if (!DB_NAME_RE.test(clean)) {
    throw new Error(
      `Invalid SQLite database name: "${raw}". Use lowercase letters, digits, dashes or underscores (1-49 characters).`,
    )
  }
  return clean
}

function stripSqlCommentsAndStrings(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/"(?:""|[^"])*"/g, '""')
}

function assertSingleSafeStatement(sql: string): string {
  const trimmed = sql.trim()
  if (!trimmed) {
    throw new Error('The SQL query must not be empty.')
  }
  if (trimmed.length > 20_000) {
    throw new Error('The SQL query exceeds the 20000 character limit.')
  }
  const stripped = stripSqlCommentsAndStrings(trimmed).trim()
  const withoutTrailingSemi = stripped.replace(/;+\s*$/, '')
  if (withoutTrailingSemi.includes(';')) {
    throw new Error('Only one SQL statement per call is allowed (a semicolon was found in the query).')
  }
  if (FORBIDDEN_SQL_RE.test(withoutTrailingSemi)) {
    throw new Error('The command contains a blocked security clause (ATTACH/DETACH/LOAD_EXTENSION/PRAGMA).')
  }
  return withoutTrailingSemi
}

function coerceSqlParams(params?: unknown[]): SQLInputValue[] {
  if (!Array.isArray(params)) return []
  return params.map((v) => {
    if (v === null || v === undefined) return null
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') return v
    if (typeof v === 'boolean') return v ? 1 : 0
    return JSON.stringify(v)
  })
}

function sanitizeIdentifier(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

function normalizeRowValue(value: unknown): unknown {
  if (typeof value === 'bigint') return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString()
  if (value instanceof Uint8Array) return `<BLOB ${value.byteLength}B>`
  return value
}

export class SqliteStore {
  constructor(private readonly databasesDir: string) {}

  async init(): Promise<void> {
    await ensureDir(this.databasesDir)
  }

  private async resolveDbPath(name: string): Promise<{
    normalized: string
    fullPath: string
  }> {
    const normalized = normalizeDatabaseName(name)
    const fullPath = await resolveInsideReal(this.databasesDir, `${normalized}.sqlite`)
    return { normalized, fullPath }
  }

  private openDb(fullPath: string): DatabaseSync {
    const db = new DatabaseSync(fullPath)
    db.exec('PRAGMA trusted_schema = OFF; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;')
    return db
  }

  async listDatabases(): Promise<SqliteDatabaseSummary[]> {
    await this.init()
    const entries = await readdir(this.databasesDir, {
      withFileTypes: true,
    }).catch(() => [])
    const results: SqliteDatabaseSummary[] = []
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.sqlite')) continue
      const name = entry.name.slice(0, -'.sqlite'.length)
      if (!DB_NAME_RE.test(name)) continue
      const fullPath = join(this.databasesDir, entry.name)
      const info = await stat(fullPath).catch(() => null)
      if (!info) continue
      let tablesCount = 0
      try {
        const db = this.openDb(fullPath)
        try {
          const row = db
            .prepare(
              "SELECT COUNT(*) as cnt FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%'",
            )
            .get() as { cnt?: number } | undefined
          tablesCount = Number(row?.cnt ?? 0)
        } finally {
          db.close()
        }
      } catch {
        tablesCount = 0
      }
      results.push({
        name,
        bytes: info.size,
        updatedAt: info.mtime.toISOString(),
        tablesCount,
      })
    }
    return results.sort((a, b) => a.name.localeCompare(b.name))
  }

  async createDatabase(name: string): Promise<SqliteDatabaseSummary> {
    await this.init()
    const { normalized, fullPath } = await this.resolveDbPath(name)
    const db = this.openDb(fullPath)
    try {
      db.exec('PRAGMA user_version = 1;')
    } finally {
      db.close()
    }
    const info = await stat(fullPath)
    return {
      name: normalized,
      bytes: info.size,
      updatedAt: info.mtime.toISOString(),
      tablesCount: 0,
    }
  }

  async deleteDatabase(name: string): Promise<{ deleted: boolean; name: string }> {
    await this.init()
    const { normalized, fullPath } = await this.resolveDbPath(name)
    await rm(fullPath, { force: true })
    await rm(`${fullPath}-wal`, { force: true }).catch(() => undefined)
    await rm(`${fullPath}-shm`, { force: true }).catch(() => undefined)
    return { deleted: true, name: normalized }
  }

  async getSchema(name: string): Promise<SqliteSchemaView> {
    await this.init()
    const { normalized, fullPath } = await this.resolveDbPath(name)
    const info = await stat(fullPath).catch(() => null)
    if (!info) {
      throw new Error(`SQLite database "${normalized}" does not exist.`)
    }
    const db = this.openDb(fullPath)
    try {
      const objects = db
        .prepare(
          "SELECT name, type, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
        )
        .all() as Array<{
        name: string
        type: string
        tbl_name: string
        sql: string | null
      }>

      const tables: SqliteTableSchema[] = []
      const indexes: Array<{ name: string; tableName: string; sql: string }> = []

      for (const obj of objects) {
        if (obj.type === 'index') {
          indexes.push({
            name: obj.name,
            tableName: obj.tbl_name,
            sql: obj.sql ?? '',
          })
          continue
        }
        if (obj.type !== 'table' && obj.type !== 'view') continue

        const safeIdent = sanitizeIdentifier(obj.name)
        const rawCols = db.prepare(`PRAGMA table_info(${safeIdent})`).all() as Array<{
          cid: number
          name: string
          type: string
          notnull: number
          dflt_value: string | null
          pk: number
        }>
        let rowCount: number | null = null
        try {
          const cntRow = db.prepare(`SELECT COUNT(*) AS cnt FROM ${safeIdent}`).get() as { cnt?: number } | undefined
          rowCount = Number(cntRow?.cnt ?? 0)
        } catch {
          rowCount = null
        }

        tables.push({
          name: obj.name,
          type: obj.type === 'view' ? 'view' : 'table',
          sql: obj.sql ?? '',
          rowCount,
          columns: rawCols.map((c) => ({
            cid: c.cid,
            name: c.name,
            type: c.type || 'ANY',
            notnull: Boolean(c.notnull),
            defaultValue: c.dflt_value,
            pk: Boolean(c.pk),
          })),
        })
      }

      return {
        database: normalized,
        bytes: info.size,
        tables,
        indexes,
      }
    } finally {
      db.close()
    }
  }

  async query(name: string, sql: string, params?: unknown[], limit = 200): Promise<SqliteQueryResult> {
    await this.init()
    const { normalized, fullPath } = await this.resolveDbPath(name)
    const stripped = assertSingleSafeStatement(sql)
    if (!READONLY_PREFIX_RE.test(stripped)) {
      throw new Error(
        'The db_query tool accepts read queries only (SELECT / WITH / EXPLAIN / VALUES). Use db_execute for writes.',
      )
    }
    const maxRows = Math.max(1, Math.min(limit, 1000))
    const bound = coerceSqlParams(params)
    const started = Date.now()

    const db = this.openDb(fullPath)
    try {
      const stmt = db.prepare(sql.trim().replace(/;+\s*$/, ''))
      const rawRows = stmt.all(...bound) as Record<string, unknown>[]
      const truncated = rawRows.length > maxRows
      const sliced = rawRows.slice(0, maxRows).map((row) => {
        const out: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(row)) {
          out[k] = normalizeRowValue(v)
        }
        return out
      })
      const columns = sliced.length > 0 ? Object.keys(sliced[0]!) : []
      return {
        database: normalized,
        columns,
        rows: sliced,
        rowCount: rawRows.length,
        truncated,
        durationMs: Date.now() - started,
      }
    } finally {
      db.close()
    }
  }

  async execute(name: string, sql: string, params?: unknown[]): Promise<SqliteExecuteResult> {
    await this.init()
    const { normalized, fullPath } = await this.resolveDbPath(name)
    const stripped = assertSingleSafeStatement(sql)
    if (!ALLOWED_WRITE_PREFIX_RE.test(stripped)) {
      throw new Error(
        'The db_execute tool accepts single INSERT, UPDATE, DELETE, REPLACE, CREATE, ALTER or DROP statements.',
      )
    }
    const bound = coerceSqlParams(params)
    const started = Date.now()

    const db = this.openDb(fullPath)
    try {
      const stmt = db.prepare(sql.trim().replace(/;+\s*$/, ''))
      const result = stmt.run(...bound)
      const lastId =
        typeof result.lastInsertRowid === 'bigint'
          ? Number.isSafeInteger(Number(result.lastInsertRowid))
            ? Number(result.lastInsertRowid)
            : result.lastInsertRowid.toString()
          : Number(result.lastInsertRowid ?? 0)
      return {
        database: normalized,
        changes: Number(result.changes ?? 0),
        lastInsertRowid: lastId,
        durationMs: Date.now() - started,
      }
    } finally {
      db.close()
    }
  }
}
