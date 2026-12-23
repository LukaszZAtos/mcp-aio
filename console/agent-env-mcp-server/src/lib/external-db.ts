/**
 * External & workspace read-only database adapters for `db_list`, `db_schema` and `db_query`.
 *
 * Supported prefixes:
 * - `ws:<relative-path>`   Local SQLite file inside an allowed workspace root (opened strictly read-only)
 * - `redis:<profile>`      Native Node RESP client (zero npm deps) restricted to read-only commands
 * - `pg:<profile>`         PostgreSQL via `psql` (`shell: false`, password via `PGPASSWORD`, read-only transaction)
 * - `mysql:<profile>`      MySQL/MariaDB via `mysql` (`shell: false`, password via `MYSQL_PWD`, read-only session)
 *
 * Profiles are read from `AGENT_ENV_DB_PROFILES` JSON (map of name -> connection URL)
 * or SecretStore keys (`db_pg_<name>`, `db_mysql_<name>`, `db_redis_<name>`).
 * Writes through `db_execute` are always refused for these prefixes.
 */
import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import net from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import tls from 'node:tls'
import { promisify } from 'node:util'

import type { Config } from '../config.js'
import type { SecretStore } from '../store/secrets.js'
import { resolveWorkspaceTarget } from './workspace-roots.js'

const execFileAsync = promisify(execFile)

export type ExternalDbKind = 'ws' | 'pg' | 'mysql' | 'redis'

export interface ExternalDbProfileSummary {
  name: string
  kind: Exclude<ExternalDbKind, 'ws'>
  source: 'env' | 'secret'
}

export interface ParsedExternalDbSpec {
  kind: ExternalDbKind
  target: string
}

const READONLY_SQL_PREFIX_RE = /^\s*(select|with|explain|show|describe|desc|values)\b/i
const FORBIDDEN_SQL_RE =
  /\b(insert|update|delete|drop|alter|create|truncate|replace|grant|revoke|copy|attach|detach|load_extension|into\s+outfile|into\s+dumpfile|pragma\s+\w+\s*=)\b/i

export const REDIS_READONLY_COMMANDS = new Set([
  'PING',
  'INFO',
  'DBSIZE',
  'SCAN',
  'GET',
  'MGET',
  'TYPE',
  'TTL',
  'PTTL',
  'HGETALL',
  'HGET',
  'HLEN',
  'LLEN',
  'LRANGE',
  'SCARD',
  'SMEMBERS',
  'ZCARD',
  'ZRANGE',
  'EXISTS',
])

const MAX_OUTPUT_BYTES = 2 * 1024 * 1024
const QUERY_TIMEOUT_MS = 15_000

export function parseExternalDbSpec(raw: string): ParsedExternalDbSpec | null {
  const trimmed = raw.trim()
  const match = /^(ws|pg|mysql|redis):(.+)$/i.exec(trimmed)
  if (!match) return null
  const kind = match[1]!.toLowerCase() as ExternalDbKind
  const target = match[2]!.trim()
  if (!target) return null
  return { kind, target }
}

function stripSqlCommentsAndStrings(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/"(?:""|[^"])*"/g, '""')
}

export function assertReadOnlyExternalSql(sql: string): string {
  const trimmed = sql.trim()
  if (!trimmed) throw new Error('SQL query must not be empty.')
  if (trimmed.length > 20_000) throw new Error('SQL query exceeds the 20,000 character limit.')
  const stripped = stripSqlCommentsAndStrings(trimmed).trim()
  const withoutTrailingSemi = stripped.replace(/;+\s*$/, '')
  if (withoutTrailingSemi.includes(';')) {
    throw new Error('Only one SQL statement per call is allowed (multiple statements blocked).')
  }
  if (!READONLY_SQL_PREFIX_RE.test(withoutTrailingSemi)) {
    throw new Error('Only read-only SELECT / WITH / EXPLAIN / SHOW queries are allowed on external databases.')
  }
  if (FORBIDDEN_SQL_RE.test(withoutTrailingSemi)) {
    throw new Error('Query contains a forbidden write or administrative clause on a read-only external database.')
  }
  return trimmed.replace(/;+\s*$/, '')
}

function readEnvDbProfiles(): Record<string, string> {
  const raw = process.env.AGENT_ENV_DB_PROFILES?.trim()
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, string> = {}
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof val === 'string' && val.trim()) {
        out[key.trim().toLowerCase()] = val.trim()
      }
    }
    return out
  } catch {
    return {}
  }
}

export async function listExternalDbProfiles(secrets?: SecretStore): Promise<ExternalDbProfileSummary[]> {
  const items: ExternalDbProfileSummary[] = []
  const seen = new Set<string>()
  const envProfiles = readEnvDbProfiles()
  for (const [name, rawUrl] of Object.entries(envProfiles)) {
    const lower = rawUrl.toLowerCase()
    const kind: Exclude<ExternalDbKind, 'ws'> | null =
      lower.startsWith('postgres://') || lower.startsWith('postgresql://')
        ? 'pg'
        : lower.startsWith('mysql://')
          ? 'mysql'
          : lower.startsWith('redis://') || lower.startsWith('rediss://')
            ? 'redis'
            : null
    if (!kind) continue
    const key = `${kind}:${name}`
    if (!seen.has(key)) {
      seen.add(key)
      items.push({ name: key, kind, source: 'env' })
    }
  }
  if (secrets) {
    try {
      const names = await secrets.names()
      for (const secretName of names) {
        const m = /^db_(pg|mysql|redis)_([a-z0-9_-]+)$/i.exec(secretName)
        if (!m) continue
        const kind = m[1]!.toLowerCase() as Exclude<ExternalDbKind, 'ws'>
        const key = `${kind}:${m[2]!.toLowerCase()}`
        if (!seen.has(key)) {
          seen.add(key)
          items.push({ name: key, kind, source: 'secret' })
        }
      }
    } catch {
      // ignore secret store read errors during listing
    }
  }
  return items.sort((a, b) => a.name.localeCompare(b.name))
}

async function resolveProfileUrl(
  kind: Exclude<ExternalDbKind, 'ws'>,
  profileName: string,
  secrets?: SecretStore,
): Promise<string> {
  const cleanName = profileName.trim().toLowerCase()
  const envProfiles = readEnvDbProfiles()
  const direct = envProfiles[`${kind}:${cleanName}`] ?? envProfiles[cleanName]
  if (direct) return direct
  if (secrets) {
    const secretVal = await secrets.get(`db_${kind}_${cleanName}`).catch(() => null)
    if (secretVal?.trim()) return secretVal.trim()
  }
  throw new Error(
    `Database profile "${kind}:${cleanName}" is not configured. Define AGENT_ENV_DB_PROFILES JSON or store secret "db_${kind}_${cleanName}".`,
  )
}

// --- Native Node RESP Client (Redis read-only, zero dependencies) ---

function encodeRespCommand(args: readonly string[]): Buffer {
  const parts: string[] = [`*${args.length}\r\n`]
  for (const arg of args) {
    const byteLen = Buffer.byteLength(arg, 'utf8')
    parts.push(`$${byteLen}\r\n${arg}\r\n`)
  }
  return Buffer.from(parts.join(''), 'utf8')
}

interface ParseResult {
  value: unknown
  offset: number
}

function parseRespValue(buf: Buffer, offset = 0): ParseResult | null {
  if (offset >= buf.length) return null
  const prefix = String.fromCharCode(buf[offset]!)
  const crlf = buf.indexOf('\r\n', offset + 1)
  if (crlf === -1) return null
  const header = buf.subarray(offset + 1, crlf).toString('utf8')
  const next = crlf + 2

  if (prefix === '+') return { value: header, offset: next }
  if (prefix === '-') throw new Error(`Redis error: ${header}`)
  if (prefix === ':') return { value: Number.parseInt(header, 10), offset: next }
  if (prefix === '$') {
    const len = Number.parseInt(header, 10)
    if (len < 0) return { value: null, offset: next }
    if (buf.length < next + len + 2) return null
    return { value: buf.subarray(next, next + len).toString('utf8'), offset: next + len + 2 }
  }
  if (prefix === '*') {
    const count = Number.parseInt(header, 10)
    if (count < 0) return { value: null, offset: next }
    const items: unknown[] = []
    let cur = next
    for (let i = 0; i < count; i += 1) {
      const parsed = parseRespValue(buf, cur)
      if (!parsed) return null
      items.push(parsed.value)
      cur = parsed.offset
    }
    return { value: items, offset: cur }
  }
  throw new Error(`Unsupported Redis RESP prefix: "${prefix}"`)
}

export function splitRedisCommand(input: string): string[] {
  const args: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!
    if (quote) {
      if (ch === quote) quote = null
      else if (ch === '\\' && i + 1 < input.length) {
        current += input[i + 1]!
        i += 1
      } else current += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (/\s/.test(ch)) {
      if (current) {
        args.push(current)
        current = ''
      }
    } else {
      current += ch
    }
  }
  if (current) args.push(current)
  return args
}

export function assertRedisReadOnlyCommand(args: readonly string[]): string[] {
  if (args.length === 0) throw new Error('Redis command must not be empty.')
  const cmd = args[0]!.toUpperCase()
  if (!REDIS_READONLY_COMMANDS.has(cmd)) {
    throw new Error(
      `Redis command "${cmd}" is blocked. Allowed read-only commands: ${[...REDIS_READONLY_COMMANDS].join(', ')}.`,
    )
  }
  return [cmd, ...args.slice(1)]
}

export async function execRedisReadOnly(
  rawUrl: string,
  commandArgs: readonly string[],
  options?: { timeoutMs?: number },
): Promise<unknown> {
  const safeArgs = assertRedisReadOnlyCommand(commandArgs)
  const parsedUrl = new URL(rawUrl)
  if (parsedUrl.protocol !== 'redis:' && parsedUrl.protocol !== 'rediss:') {
    throw new Error(`Invalid Redis URL scheme "${parsedUrl.protocol}". Use redis:// or rediss://.`)
  }
  const host = parsedUrl.hostname
  const port = parsedUrl.port ? Number.parseInt(parsedUrl.port, 10) : 6379
  const password = parsedUrl.password ? decodeURIComponent(parsedUrl.password) : ''
  const username = parsedUrl.username ? decodeURIComponent(parsedUrl.username) : ''
  const dbNum = parsedUrl.pathname.replace(/^\//, '')
  const timeoutMs = options?.timeoutMs ?? 8_000

  const preflight: string[][] = []
  if (password) {
    preflight.push(username ? ['AUTH', username, password] : ['AUTH', password])
  }
  if (dbNum && /^\d+$/.test(dbNum) && dbNum !== '0') {
    preflight.push(['SELECT', dbNum])
  }
  const queue = [...preflight, safeArgs]

  return new Promise((resolve, reject) => {
    let settled = false
    let buf: Buffer = Buffer.alloc(0)
    let pendingIdx = 0

    const socket =
      parsedUrl.protocol === 'rediss:'
        ? tls.connect({ host, port, servername: host })
        : net.createConnection({ host, port })

    const finish = (err: Error | null, result?: unknown) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        socket.destroy()
      } catch {
        // ignore
      }
      if (err) reject(err)
      else resolve(result)
    }

    const timer = setTimeout(() => {
      finish(new Error(`Redis request timed out after ${timeoutMs} ms.`))
    }, timeoutMs)

    socket.on('error', (err) => finish(err))
    socket.on('connect', () => {
      const chunks = queue.map((cmd) => encodeRespCommand(cmd))
      socket.write(Buffer.concat(chunks))
    })
    socket.on('data', (chunk: Buffer) => {
      if (settled) return
      buf = Buffer.concat([buf, chunk])
      if (buf.length > MAX_OUTPUT_BYTES) {
        finish(new Error('Redis response exceeded the 2 MiB safety limit.'))
        return
      }
      try {
        while (pendingIdx < queue.length) {
          const parsed = parseRespValue(buf, 0)
          if (!parsed) break
          buf = buf.subarray(parsed.offset)
          pendingIdx += 1
          if (pendingIdx === queue.length) {
            finish(null, parsed.value)
            return
          }
        }
      } catch (err) {
        finish(err instanceof Error ? err : new Error(String(err)))
      }
    })
  })
}

// --- Workspace read-only SQLite helper ---

function normalizeRowValue(value: unknown): unknown {
  if (typeof value === 'bigint') return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString()
  if (value instanceof Uint8Array) return `<BLOB ${value.byteLength}B>`
  return value
}

export async function inspectExternalDbSchema(
  spec: ParsedExternalDbSpec,
  config: Config,
  secrets?: SecretStore,
  clientRoots?: () => string[],
): Promise<Record<string, unknown>> {
  if (spec.kind === 'ws') {
    const { target } = await resolveWorkspaceTarget(config, 'workspace', spec.target, clientRoots)
    const info = await stat(target)
    if (!info.isFile()) throw new Error(`Workspace database "${spec.target}" is not a file.`)
    const db = new DatabaseSync(target, { readOnly: true })
    try {
      const objects = db
        .prepare("SELECT name, type, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
        .all() as Array<{ name: string; type: string; tbl_name: string; sql: string | null }>
      return {
        database: `ws:${spec.target}`,
        readOnly: true,
        bytes: info.size,
        tables: objects
          .filter((o) => o.type === 'table' || o.type === 'view')
          .map((o) => {
            const safeIdent = `"${o.name.replace(/"/g, '""')}"`
            const cols = db.prepare(`PRAGMA table_info(${safeIdent})`).all()
            return { name: o.name, type: o.type, sql: o.sql ?? '', columns: cols }
          }),
      }
    } finally {
      db.close()
    }
  }

  if (spec.kind === 'redis') {
    const url = await resolveProfileUrl('redis', spec.target, secrets)
    const [dbsize, info] = await Promise.all([
      execRedisReadOnly(url, ['DBSIZE']),
      execRedisReadOnly(url, ['INFO', 'server']),
    ])
    return {
      database: `redis:${spec.target}`,
      readOnly: true,
      dbsize,
      info: typeof info === 'string' ? info.slice(0, 4000) : info,
    }
  }

  if (spec.kind === 'pg') {
    const schemaSql =
      "SELECT table_schema, table_name, table_type FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY table_schema, table_name LIMIT 200"
    return queryExternalDb(spec, schemaSql, [], 200, config, secrets, clientRoots)
  }

  // mysql
  const schemaSql =
    "SELECT table_schema, table_name, table_type FROM information_schema.tables WHERE table_schema NOT IN ('information_schema','mysql','performance_schema','sys') ORDER BY table_schema, table_name LIMIT 200"
  return queryExternalDb(spec, schemaSql, [], 200, config, secrets, clientRoots)
}

export async function queryExternalDb(
  spec: ParsedExternalDbSpec,
  sql: string,
  params: unknown[] | undefined,
  limit: number,
  config: Config,
  secrets?: SecretStore,
  clientRoots?: () => string[],
): Promise<Record<string, unknown>> {
  const started = Date.now()
  const safeLimit = Math.min(Math.max(Math.floor(limit || 200), 1), 1000)

  if (spec.kind === 'ws') {
    const safeSql = assertReadOnlyExternalSql(sql)
    const { target } = await resolveWorkspaceTarget(config, 'workspace', spec.target, clientRoots)
    const db = new DatabaseSync(target, { readOnly: true })
    try {
      const stmt = db.prepare(safeSql)
      const coerced = (params ?? []).map((v) =>
        v === null || v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint' ? v : JSON.stringify(v),
      )
      const rawRows = stmt.all(...coerced) as Array<Record<string, unknown>>
      const truncated = rawRows.length > safeLimit
      const rows = rawRows.slice(0, safeLimit).map((row) => {
        const clean: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(row)) clean[k] = normalizeRowValue(v)
        return clean
      })
      const columns = rows.length > 0 ? Object.keys(rows[0]!) : []
      return {
        database: `ws:${spec.target}`,
        readOnly: true,
        columns,
        rows,
        rowCount: rows.length,
        truncated,
        durationMs: Date.now() - started,
      }
    } finally {
      db.close()
    }
  }

  if (spec.kind === 'redis') {
    const url = await resolveProfileUrl('redis', spec.target, secrets)
    const args = splitRedisCommand(sql)
    const result = await execRedisReadOnly(url, args)
    return {
      database: `redis:${spec.target}`,
      readOnly: true,
      command: args[0]?.toUpperCase(),
      result,
      durationMs: Date.now() - started,
    }
  }

  const safeSql = assertReadOnlyExternalSql(sql)
  const rawUrl = await resolveProfileUrl(spec.kind, spec.target, secrets)
  const parsedUrl = new URL(rawUrl)

  if (spec.kind === 'pg') {
    const password = parsedUrl.password ? decodeURIComponent(parsedUrl.password) : ''
    const cleanUrl = new URL(rawUrl)
    cleanUrl.password = ''
    const wrapped = `SELECT COALESCE(json_agg(t), '[]'::json) FROM (SELECT * FROM (${safeSql}) AS _q LIMIT ${safeLimit}) t;`
    try {
      const { stdout } = await execFileAsync(
        'psql',
        [cleanUrl.toString(), '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', 'SET default_transaction_read_only = on;', '-c', wrapped],
        {
          shell: false,
          timeout: QUERY_TIMEOUT_MS,
          maxBuffer: MAX_OUTPUT_BYTES,
          env: { ...process.env, PGPASSWORD: password },
        },
      )
      const jsonLine = stdout.trim().split('\n').filter(Boolean).pop() ?? '[]'
      const rows = JSON.parse(jsonLine) as Array<Record<string, unknown>>
      return {
        database: `pg:${spec.target}`,
        readOnly: true,
        columns: rows.length > 0 ? Object.keys(rows[0]!) : [],
        rows,
        rowCount: rows.length,
        truncated: rows.length >= safeLimit,
        durationMs: Date.now() - started,
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (code === 'ENOENT') {
        throw new Error('PostgreSQL CLI ("psql") is not installed on this host. Install postgresql-client to query pg:<profile>.')
      }
      throw err
    }
  }

  // mysql
  const password = parsedUrl.password ? decodeURIComponent(parsedUrl.password) : ''
  const host = parsedUrl.hostname || '127.0.0.1'
  const port = parsedUrl.port || '3306'
  const user = parsedUrl.username ? decodeURIComponent(parsedUrl.username) : 'root'
  const dbName = parsedUrl.pathname.replace(/^\//, '')
  const mysqlArgs = ['-h', host, '-P', port, '-u', user, '--batch', '--raw', '-e', `SET SESSION TRANSACTION READ ONLY; ${safeSql};`]
  if (dbName) mysqlArgs.splice(mysqlArgs.indexOf('-e'), 0, '-D', dbName)
  try {
    const { stdout } = await execFileAsync('mysql', mysqlArgs, {
      shell: false,
      timeout: QUERY_TIMEOUT_MS,
      maxBuffer: MAX_OUTPUT_BYTES,
      env: { ...process.env, MYSQL_PWD: password },
    })
    const lines = stdout.trim().split(/\r?\n/).filter(Boolean)
    if (lines.length === 0) {
      return { database: `mysql:${spec.target}`, readOnly: true, columns: [], rows: [], rowCount: 0, truncated: false, durationMs: Date.now() - started }
    }
    const columns = lines[0]!.split('\t')
    const dataLines = lines.slice(1)
    const truncated = dataLines.length > safeLimit
    const rows = dataLines.slice(0, safeLimit).map((line) => {
      const parts = line.split('\t')
      const obj: Record<string, unknown> = {}
      columns.forEach((col, idx) => {
        obj[col] = parts[idx] === 'NULL' ? null : (parts[idx] ?? null)
      })
      return obj
    })
    return {
      database: `mysql:${spec.target}`,
      readOnly: true,
      columns,
      rows,
      rowCount: rows.length,
      truncated,
      durationMs: Date.now() - started,
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT') {
      throw new Error('MySQL CLI ("mysql") is not installed on this host. Install mysql-client to query mysql:<profile>.')
    }
    throw err
  }
}
