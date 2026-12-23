/**
 * Deterministic developer utility toolkit (`GET /api/utils/ops`, `POST /api/utils/run`).
 *
 * Pure Node (`node:crypto`), zero external deps, zero subprocesses, zero eval.
 * Strict input bounds keep every operation fast and safe for agents.
 */
import { createHash, createHmac, randomUUID } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { isPrivateOrReservedIp } from './ssrf.js'

export const DEV_TOOLKIT_OPS = [
  'hash',
  'uuid',
  'jwt_decode',
  'cron_explain',
  'regex_test',
  'base64_encode',
  'base64_decode',
  'url_encode',
  'url_decode',
  'json_query',
  'text_diff',
  'semver_compare',
  'csv_to_json',
  'json_to_csv',
  'yaml_to_json',
  'ip_cidr',
] as const

export type DevToolkitOp = (typeof DEV_TOOLKIT_OPS)[number]

export type DevToolkitResult =
  | { ok: true; op: DevToolkitOp; [key: string]: unknown }
  | { ok: false; error: string }

const MAX_TEXT_BYTES = 256 * 1024
const MAX_REGEX_PATTERN = 300
const MAX_REGEX_TEXT = 32 * 1024
const MAX_DIFF_LINES = 2_000

function checkString(val: unknown, label: string, maxBytes = MAX_TEXT_BYTES): string | null {
  if (typeof val !== 'string') return null
  if (Buffer.byteLength(val, 'utf8') > maxBytes) {
    throw new Error(`${label} exceeds ${maxBytes} bytes.`)
  }
  return val
}

function runHash(input: Record<string, unknown>): DevToolkitResult {
  const text = checkString(input.text, 'text')
  if (text === null) return { ok: false, error: 'hash requires string "text".' }
  const rawAlgo = typeof input.algorithm === 'string' ? input.algorithm.trim().toLowerCase() : 'sha256'
  if (!['sha256', 'sha512', 'sha1', 'md5'].includes(rawAlgo)) {
    return { ok: false, error: 'algorithm must be one of sha256, sha512, sha1, md5.' }
  }
  const hmacKey = input.hmacKey === undefined ? null : checkString(input.hmacKey, 'hmacKey', 16 * 1024)
  if (input.hmacKey !== undefined && hmacKey === null) {
    return { ok: false, error: 'hmacKey must be a string when provided.' }
  }
  const digest = hmacKey !== null
    ? createHmac(rawAlgo, hmacKey).update(text, 'utf8')
    : createHash(rawAlgo).update(text, 'utf8')
  const buf = digest.digest()
  return {
    ok: true,
    op: 'hash',
    algorithm: rawAlgo,
    hmac: hmacKey !== null,
    hex: buf.toString('hex'),
    base64: buf.toString('base64'),
  }
}

function runUuid(input: Record<string, unknown>): DevToolkitResult {
  const rawCount = typeof input.count === 'number' && Number.isFinite(input.count) ? Math.trunc(input.count) : 1
  const count = Math.min(Math.max(rawCount, 1), 20)
  const values = Array.from({ length: count }, () => randomUUID())
  return { ok: true, op: 'uuid', count, values }
}

function decodeBase64Url(segment: string): string {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/')
  const padLen = (4 - (padded.length % 4)) % 4
  return Buffer.from(`${padded}${'='.repeat(padLen)}`, 'base64').toString('utf8')
}

function runJwtDecode(input: Record<string, unknown>): DevToolkitResult {
  const token = checkString(input.token, 'token', 16 * 1024)
  if (!token) return { ok: false, error: 'jwt_decode requires string "token".' }
  const parts = token.trim().split('.')
  if (parts.length !== 3 || !parts[0] || !parts[1]) {
    return { ok: false, error: 'Token does not have 3 dot-separated JWT segments.' }
  }
  try {
    const header = JSON.parse(decodeBase64Url(parts[0])) as Record<string, unknown>
    const payload = JSON.parse(decodeBase64Url(parts[1])) as Record<string, unknown>
    const nowSec = Math.floor(Date.now() / 1000)
    const iat = typeof payload.iat === 'number' ? payload.iat : null
    const exp = typeof payload.exp === 'number' ? payload.exp : null
    return {
      ok: true,
      op: 'jwt_decode',
      header,
      payload,
      signatureLength: parts[2]!.length,
      issuedAtIso: iat !== null ? new Date(iat * 1000).toISOString() : null,
      expiresAtIso: exp !== null ? new Date(exp * 1000).toISOString() : null,
      expired: exp !== null ? exp <= nowSec : null,
      secondsRemaining: exp !== null ? exp - nowSec : null,
    }
  } catch {
    return { ok: false, error: 'JWT header or payload is not valid Base64URL JSON.' }
  }
}

function parseCronField(field: string, min: number, max: number): Set<number> | null {
  const set = new Set<number>()
  for (const part of field.split(',')) {
    const trimmed = part.trim()
    if (!trimmed) return null
    const [rangePart, stepRaw] = trimmed.split('/')
    const step = stepRaw === undefined ? 1 : Number.parseInt(stepRaw, 10)
    if (!Number.isInteger(step) || step <= 0 || step > max - min + 1) return null
    let start = min
    let end = max
    if (rangePart !== '*') {
      if (rangePart!.includes('-')) {
        const [a, b] = rangePart!.split('-').map((x) => Number.parseInt(x, 10))
        if (!Number.isInteger(a) || !Number.isInteger(b) || a! < min || b! > max || a! > b!) return null
        start = a!
        end = b!
      } else {
        const single = Number.parseInt(rangePart!, 10)
        if (!Number.isInteger(single) || single < min || single > max) return null
        start = single
        end = stepRaw === undefined ? single : max
      }
    }
    for (let v = start; v <= end; v += step) set.add(v)
  }
  return set.size > 0 ? set : null
}

function runCronExplain(input: Record<string, unknown>): DevToolkitResult {
  const expression = checkString(input.expression, 'expression', 120)?.trim()
  if (!expression) return { ok: false, error: 'cron_explain requires 5-field "expression".' }
  const fields = expression.split(/\s+/)
  if (fields.length !== 5) {
    return { ok: false, error: 'Expected standard 5-field cron expression (minute hour dom month dow).' }
  }
  const minutes = parseCronField(fields[0]!, 0, 59)
  const hours = parseCronField(fields[1]!, 0, 23)
  const doms = parseCronField(fields[2]!, 1, 31)
  const months = parseCronField(fields[3]!, 1, 12)
  const dows = parseCronField(fields[4]!, 0, 6)
  if (!minutes || !hours || !doms || !months || !dows) {
    return { ok: false, error: `Invalid cron expression "${expression}".` }
  }

  const count = Math.min(Math.max(typeof input.count === 'number' ? Math.trunc(input.count) : 5, 1), 10)
  const fromMs = typeof input.fromIso === 'string' && Number.isFinite(Date.parse(input.fromIso))
    ? Date.parse(input.fromIso)
    : Date.now()
  const cursor = new Date(fromMs)
  cursor.setUTCSeconds(0, 0)
  cursor.setUTCMinutes(cursor.getUTCMinutes() + 1)

  const maxLimitMs = fromMs + 366 * 86_400_000
  const nextRunsUtc: string[] = []
  let iterations = 0
  const maxIterations = 600_000

  while (nextRunsUtc.length < count && cursor.getTime() <= maxLimitMs && iterations < maxIterations) {
    iterations += 1
    if (!months.has(cursor.getUTCMonth() + 1)) {
      cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1)
      cursor.setUTCHours(0, 0, 0, 0)
      continue
    }
    if (!doms.has(cursor.getUTCDate()) || !dows.has(cursor.getUTCDay())) {
      cursor.setUTCDate(cursor.getUTCDate() + 1)
      cursor.setUTCHours(0, 0, 0, 0)
      continue
    }
    if (!hours.has(cursor.getUTCHours())) {
      cursor.setUTCHours(cursor.getUTCHours() + 1, 0, 0, 0)
      continue
    }
    if (!minutes.has(cursor.getUTCMinutes())) {
      cursor.setUTCMinutes(cursor.getUTCMinutes() + 1, 0, 0)
      continue
    }
    nextRunsUtc.push(cursor.toISOString())
    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1, 0, 0)
  }

  const summary = `minute=${fields[0]} hour=${fields[1]} dom=${fields[2]} month=${fields[3]} dow=${fields[4]} (UTC)`
  return { ok: true, op: 'cron_explain', expression, summary, nextRunsUtc }
}

interface RegexTestParams {
  pattern: string
  text: string
  flags: string
}

function parseRegexTest(input: Record<string, unknown>): RegexTestParams | DevToolkitResult {
  const pattern = checkString(input.pattern, 'pattern', MAX_REGEX_PATTERN)
  const text = checkString(input.text, 'text', MAX_REGEX_TEXT)
  if (pattern === null || text === null) {
    return { ok: false, error: 'regex_test requires string "pattern" and "text".' }
  }
  const rawFlags = typeof input.flags === 'string' ? input.flags : 'g'
  const flags = [...new Set(rawFlags.split('').filter((ch) => 'gimsu'.includes(ch)))].join('')
  try {
    new RegExp(pattern, flags)
  } catch (err) {
    return { ok: false, error: `Invalid regular expression: ${err instanceof Error ? err.message : String(err)}` }
  }
  return { pattern, text, flags }
}

function runRegexTest(input: Record<string, unknown>): DevToolkitResult {
  const parsed = parseRegexTest(input)
  if ('ok' in parsed) return parsed
  const { pattern, text, flags } = parsed
  const re = new RegExp(pattern, flags)
  const matches: Array<{ match: string; index: number; groups: string[] }> = []
  let truncated = false
  if (re.global) {
    let m: RegExpExecArray | null
    while ((m = re.exec(text)) !== null) {
      if (matches.length >= 50) { truncated = true; break }
      matches.push({ match: m[0], index: m.index, groups: m.slice(1).map((g) => g ?? '') })
      if (m[0].length === 0) re.lastIndex += 1
    }
  } else {
    const m = re.exec(text)
    if (m) matches.push({ match: m[0], index: m.index, groups: m.slice(1).map((g) => g ?? '') })
  }
  return { ok: true, op: 'regex_test', matched: matches.length > 0, count: matches.length, truncated, matches }
}

const REGEX_TEST_TIMEOUT_MS = 250

const REGEX_WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads')
const re = new RegExp(workerData.pattern, workerData.flags)
const matches = []
let truncated = false
if (re.global) {
  let m
  while ((m = re.exec(workerData.text)) !== null) {
    if (matches.length >= 50) { truncated = true; break }
    matches.push({ match: m[0], index: m.index, groups: m.slice(1).map((g) => g ?? '') })
    if (m[0].length === 0) re.lastIndex += 1
  }
} else {
  const m = re.exec(workerData.text)
  if (m) matches.push({ match: m[0], index: m.index, groups: m.slice(1).map((g) => g ?? '') })
}
parentPort.postMessage({
  ok: true,
  op: 'regex_test',
  matched: matches.length > 0,
  count: matches.length,
  truncated,
  matches,
})
`

/**
 * Run a developer utility. `regex_test` runs in a short-lived worker with a
 * hard timeout so a pathological user pattern cannot block the event loop
 * (ReDoS). All other operations are synchronous and already input-bounded.
 */
export async function runDevUtilityAsync(input: Record<string, unknown>): Promise<DevToolkitResult> {
  const op = typeof input.op === 'string' ? input.op.trim().toLowerCase() : ''
  if (op !== 'regex_test') return runDevUtility(input)
  const parsed = parseRegexTest(input)
  if ('ok' in parsed) return parsed
  return await runRegexInWorker(parsed)
}

function runRegexInWorker(params: RegexTestParams): Promise<DevToolkitResult> {
  return new Promise((resolve) => {
    const worker = new Worker(REGEX_WORKER_SOURCE, {
      eval: true,
      workerData: params,
    })
    let settled = false
    const finish = (result: DevToolkitResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      void worker.terminate().catch(() => {})
      resolve(result)
    }
    const timer = setTimeout(() => {
      finish({ ok: false, error: `Regular expression evaluation exceeded ${REGEX_TEST_TIMEOUT_MS} ms.` })
    }, REGEX_TEST_TIMEOUT_MS)
    worker.on('message', (message: { result?: DevToolkitResult } & DevToolkitResult) => {
      finish(message && typeof message === 'object' && 'result' in message && message.result ? message.result : message)
    })
    worker.on('error', (err) => {
      finish({ ok: false, error: `Regular expression evaluation failed: ${err instanceof Error ? err.message : String(err)}` })
    })
    worker.on('exit', (code) => {
      if (code !== 0) finish({ ok: false, error: `Regular expression worker exited with code ${code}.` })
    })
  })
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep)
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {}
    for (const k of Object.keys(value as Record<string, unknown>).sort((a, b) => a.localeCompare(b))) {
      sorted[k] = sortKeysDeep((value as Record<string, unknown>)[k])
    }
    return sorted
  }
  return value
}

function queryJsonPath(root: unknown, path: string): unknown {
  const cleaned = path.trim().replace(/^\$\.?/, '')
  if (!cleaned) return root
  const tokens: Array<{ key?: string; index?: number; wildcard?: boolean }> = []
  const re = /([^[.\]]+)|\[(\*|\d+)\]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(cleaned)) !== null) {
    if (m[1] !== undefined) tokens.push({ key: m[1] })
    else if (m[2] === '*') tokens.push({ wildcard: true })
    else tokens.push({ index: Number.parseInt(m[2]!, 10) })
  }

  const walk = (node: unknown, idx: number): unknown => {
    if (idx >= tokens.length) return node
    if (node === null || node === undefined) return undefined
    const tok = tokens[idx]!
    if (tok.wildcard) {
      if (!Array.isArray(node)) return undefined
      return node.map((item) => walk(item, idx + 1))
    }
    if (tok.index !== undefined) {
      if (!Array.isArray(node)) return undefined
      return walk(node[tok.index], idx + 1)
    }
    if (typeof node === 'object' && !Array.isArray(node)) {
      return walk((node as Record<string, unknown>)[tok.key!], idx + 1)
    }
    return undefined
  }
  return walk(root, 0)
}

function runJsonQuery(input: Record<string, unknown>): DevToolkitResult {
  let parsed: unknown
  if (typeof input.data === 'string') {
    const text = checkString(input.data, 'data')!
    try {
      parsed = JSON.parse(text)
    } catch {
      return { ok: false, error: 'data string is not valid JSON.' }
    }
  } else if (input.data !== undefined) {
    parsed = input.data
  } else {
    return { ok: false, error: 'json_query requires "data" (JSON object/array or JSON string).' }
  }
  const path = typeof input.path === 'string' ? input.path : ''
  const format = typeof input.format === 'string' ? input.format : 'pretty'
  const selected = path ? queryJsonPath(parsed, path) : parsed
  const value = format === 'sort_keys' ? sortKeysDeep(selected) : selected
  const formatted =
    value === undefined
      ? ''
      : format === 'minify'
        ? JSON.stringify(value)
        : JSON.stringify(value, null, 2)
  return { ok: true, op: 'json_query', path, value: value ?? null, formatted }
}

function runTextDiff(input: Record<string, unknown>): DevToolkitResult {
  const aText = checkString(input.a, 'a')
  const bText = checkString(input.b, 'b')
  if (aText === null || bText === null) return { ok: false, error: 'text_diff requires strings "a" and "b".' }
  const aLines = aText.split(/\r?\n/)
  const bLines = bText.split(/\r?\n/)
  if (aLines.length > MAX_DIFF_LINES || bLines.length > MAX_DIFF_LINES) {
    return { ok: false, error: `text_diff supports up to ${MAX_DIFF_LINES} lines per side.` }
  }
  // Bound LCS DP table to <= 250k cells; fall back to simple prefix/suffix line comparison if larger.
  const n = aLines.length
  const m = bLines.length
  const out: string[] = []
  let added = 0
  let removed = 0
  let unchanged = 0

  if (n * m <= 250_000) {
    const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        dp[i]![j] = aLines[i] === bLines[j]
          ? dp[i + 1]![j + 1]! + 1
          : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
      }
    }
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (aLines[i] === bLines[j]) {
        out.push(` ${aLines[i]}`)
        unchanged += 1
        i += 1
        j += 1
      } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
        out.push(`-${aLines[i]}`)
        removed += 1
        i += 1
      } else {
        out.push(`+${bLines[j]}`)
        added += 1
        j += 1
      }
    }
    while (i < n) { out.push(`-${aLines[i]}`); removed += 1; i += 1 }
    while (j < m) { out.push(`+${bLines[j]}`); added += 1; j += 1 }
  } else {
    const maxLen = Math.max(n, m)
    for (let k = 0; k < maxLen; k += 1) {
      if (k < n && k < m && aLines[k] === bLines[k]) { out.push(` ${aLines[k]}`); unchanged += 1 }
      else {
        if (k < n) { out.push(`-${aLines[k]}`); removed += 1 }
        if (k < m) { out.push(`+${bLines[k]}`); added += 1 }
      }
    }
  }
  return { ok: true, op: 'text_diff', added, removed, unchanged, unified: out.join('\n') }
}

function parseSemverFull(raw: string): { major: number; minor: number; patch: number; pre: string | null } | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(raw.trim())
  if (!m) return null
  return {
    major: Number.parseInt(m[1]!, 10),
    minor: Number.parseInt(m[2]!, 10),
    patch: Number.parseInt(m[3]!, 10),
    pre: m[4] ?? null,
  }
}

function runSemverCompare(input: Record<string, unknown>): DevToolkitResult {
  const aRaw = checkString(input.a, 'a', 80)
  const bRaw = checkString(input.b, 'b', 80)
  if (!aRaw || !bRaw) return { ok: false, error: 'semver_compare requires strings "a" and "b".' }
  const a = parseSemverFull(aRaw)
  const b = parseSemverFull(bRaw)
  if (!a || !b) return { ok: false, error: 'Both values must be valid semver strings (e.g. 1.2.3 or v2.0.0-alpha.1).' }
  let cmp = 0
  if (a.major !== b.major) cmp = a.major < b.major ? -1 : 1
  else if (a.minor !== b.minor) cmp = a.minor < b.minor ? -1 : 1
  else if (a.patch !== b.patch) cmp = a.patch < b.patch ? -1 : 1
  else if (a.pre !== b.pre) {
    if (a.pre === null) cmp = 1
    else if (b.pre === null) cmp = -1
    else cmp = a.pre.localeCompare(b.pre) < 0 ? -1 : 1
  }
  return {
    ok: true,
    op: 'semver_compare',
    a: aRaw.trim(),
    b: bRaw.trim(),
    comparison: cmp,
    relation: cmp < 0 ? '<' : cmp > 0 ? '>' : '=',
  }
}

const MAX_CSV_ROWS = 1_000

function parseDelimitedText(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1 }
        else quoted = false
      } else field += ch
    } else if (ch === '"' && field.length === 0) {
      quoted = true
    } else if (ch === delimiter) {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1
      row.push(field)
      if (row.some((c) => c.length > 0)) rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    if (row.some((c) => c.length > 0)) rows.push(row)
  }
  return rows
}

function resolveDelimiter(raw: unknown): string | null {
  if (raw === undefined) return ','
  if (raw === ',' || raw === '\t' || raw === ';') return raw
  return null
}

function runCsvToJson(input: Record<string, unknown>): DevToolkitResult {
  const text = checkString(input.text, 'text')
  if (text === null) return { ok: false, error: 'csv_to_json requires string "text".' }
  const delimiter = resolveDelimiter(input.delimiter)
  if (!delimiter) return { ok: false, error: 'delimiter must be ",", "\\t" or ";".' }
  const allRows = parseDelimitedText(text.replace(/^\uFEFF/, ''), delimiter)
  if (allRows.length === 0) return { ok: true, op: 'csv_to_json', headers: [], count: 0, truncated: false, rows: [] }
  const headers = allRows[0]!.map((h, i) => h.trim() || `col_${i + 1}`)
  const dataRows = allRows.slice(1)
  const truncated = dataRows.length > MAX_CSV_ROWS
  const rows = dataRows.slice(0, MAX_CSV_ROWS).map((cells) => {
    const obj: Record<string, string> = {}
    headers.forEach((h, idx) => { obj[h] = cells[idx] ?? '' })
    return obj
  })
  return { ok: true, op: 'csv_to_json', headers, count: rows.length, truncated, rows }
}

function escapeCsvCell(val: unknown, delimiter: string): string {
  const s = val === null || val === undefined ? '' : (typeof val === 'object' ? JSON.stringify(val) : String(val))
  if (s.includes('"') || s.includes(delimiter) || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`
  }
  return s
}

function runJsonToCsv(input: Record<string, unknown>): DevToolkitResult {
  const delimiter = resolveDelimiter(input.delimiter)
  if (!delimiter) return { ok: false, error: 'delimiter must be ",", "\\t" or ";".' }
  let parsed: unknown
  if (typeof input.data === 'string') {
    const text = checkString(input.data, 'data')!
    try { parsed = JSON.parse(text) } catch { return { ok: false, error: 'data string is not valid JSON.' } }
  } else {
    parsed = input.data
  }
  if (!Array.isArray(parsed)) return { ok: false, error: 'json_to_csv requires an array of objects in "data".' }
  const truncated = parsed.length > MAX_CSV_ROWS
  const items = parsed.slice(0, MAX_CSV_ROWS)
  const headers: string[] = []
  for (const item of items) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      for (const k of Object.keys(item as Record<string, unknown>)) {
        if (!headers.includes(k)) headers.push(k)
      }
    }
  }
  const lines = [headers.map((h) => escapeCsvCell(h, delimiter)).join(delimiter)]
  for (const item of items) {
    const rec = item && typeof item === 'object' && !Array.isArray(item) ? (item as Record<string, unknown>) : {}
    lines.push(headers.map((h) => escapeCsvCell(rec[h], delimiter)).join(delimiter))
  }
  return { ok: true, op: 'json_to_csv', headers, count: items.length, truncated, csv: lines.join('\n') }
}

function parseYamlScalar(raw: string): unknown {
  const s = raw.trim()
  if (s === '' || s === 'null' || s === '~') return null
  if (s === 'true') return true
  if (s === 'false') return false
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1)
  }
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s)
  if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('{') && s.endsWith('}'))) {
    try { return JSON.parse(s) } catch { return s }
  }
  return s
}

function stripYamlComment(line: string): string {
  let inQuote: string | null = null
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!
    if (inQuote) {
      if (ch === inQuote && line[i - 1] !== '\\') inQuote = null
    } else if (ch === '"' || ch === "'") {
      inQuote = ch
    } else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]!))) {
      return line.slice(0, i).trimEnd()
    }
  }
  return line
}

function parseSimpleYaml(text: string): unknown {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((raw) => stripYamlComment(raw))
    .filter((l) => l.trim().length > 0 && l.trim() !== '---' && l.trim() !== '...')
    .map((l) => ({ indent: l.length - l.trimStart().length, text: l.trim() }))

  if (lines.length === 0) return null

  const parseBlock = (startIdx: number, minIndent: number): { value: unknown; nextIdx: number } => {
    const first = lines[startIdx]!
    if (first.text.startsWith('- ') || first.text === '-') {
      const arr: unknown[] = []
      let i = startIdx
      while (i < lines.length && lines[i]!.indent === minIndent && (lines[i]!.text.startsWith('- ') || lines[i]!.text === '-')) {
        const rest = lines[i]!.text.slice(1).trim()
        if (!rest) {
          if (i + 1 < lines.length && lines[i + 1]!.indent > minIndent) {
            const sub = parseBlock(i + 1, lines[i + 1]!.indent)
            arr.push(sub.value)
            i = sub.nextIdx
          } else {
            arr.push(null)
            i += 1
          }
          continue
        }
        const kv = /^([A-Za-z0-9_.-]+):\s*(.*)$/.exec(rest)
        if (kv) {
          const obj: Record<string, unknown> = {}
          if (kv[2]!.length > 0) obj[kv[1]!] = parseYamlScalar(kv[2]!)
          else if (i + 1 < lines.length && lines[i + 1]!.indent > minIndent) {
            const sub = parseBlock(i + 1, lines[i + 1]!.indent)
            obj[kv[1]!] = sub.value
            i = sub.nextIdx - 1
          } else obj[kv[1]!] = null
          i += 1
          while (i < lines.length && lines[i]!.indent > minIndent) {
            const itemKv = /^([A-Za-z0-9_.-]+):\s*(.*)$/.exec(lines[i]!.text)
            if (!itemKv) { i += 1; continue }
            if (itemKv[2]!.length > 0) { obj[itemKv[1]!] = parseYamlScalar(itemKv[2]!); i += 1 }
            else if (i + 1 < lines.length && lines[i + 1]!.indent > lines[i]!.indent) {
              const sub = parseBlock(i + 1, lines[i + 1]!.indent)
              obj[itemKv[1]!] = sub.value
              i = sub.nextIdx
            } else { obj[itemKv[1]!] = null; i += 1 }
          }
          arr.push(obj)
        } else {
          arr.push(parseYamlScalar(rest))
          i += 1
        }
      }
      return { value: arr, nextIdx: i }
    }

    const obj: Record<string, unknown> = {}
    let i = startIdx
    while (i < lines.length && lines[i]!.indent === minIndent) {
      const m = /^(['"]?[^:'"]+['"]?):\s*(.*)$/.exec(lines[i]!.text)
      if (!m) { i += 1; continue }
      const key = m[1]!.replace(/^['"]|['"]$/g, '')
      const rest = m[2]!.trim()
      if (rest.length > 0) {
        obj[key] = parseYamlScalar(rest)
        i += 1
      } else if (i + 1 < lines.length && lines[i + 1]!.indent > minIndent) {
        const sub = parseBlock(i + 1, lines[i + 1]!.indent)
        obj[key] = sub.value
        i = sub.nextIdx
      } else {
        obj[key] = null
        i += 1
      }
    }
    return { value: obj, nextIdx: i }
  }

  return parseBlock(0, lines[0]!.indent).value
}

function runYamlToJson(input: Record<string, unknown>): DevToolkitResult {
  const text = checkString(input.text, 'text')
  if (text === null) return { ok: false, error: 'yaml_to_json requires string "text".' }
  try {
    const value = parseSimpleYaml(text)
    return { ok: true, op: 'yaml_to_json', value, formatted: JSON.stringify(value, null, 2) }
  } catch (err) {
    return { ok: false, error: `Failed to parse YAML: ${err instanceof Error ? err.message : String(err)}` }
  }
}

function parseIpv4Int(raw: string): number | null {
  const parts = raw.trim().split('.')
  if (parts.length !== 4) return null
  let num = 0
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null
    const octet = Number.parseInt(p, 10)
    if (octet < 0 || octet > 255) return null
    num = ((num << 8) | octet) >>> 0
  }
  return num >>> 0
}

function intToIpv4(num: number): string {
  return [
    (num >>> 24) & 255,
    (num >>> 16) & 255,
    (num >>> 8) & 255,
    num & 255,
  ].join('.')
}

function runIpCidr(input: Record<string, unknown>): DevToolkitResult {
  const rawCidr = checkString(input.cidr, 'cidr', 64)?.trim()
  if (!rawCidr) return { ok: false, error: 'ip_cidr requires string "cidr" (e.g. "192.168.1.0/24").' }
  const slash = rawCidr.indexOf('/')
  if (slash <= 0) return { ok: false, error: 'Expected IPv4 CIDR notation like 192.168.1.0/24.' }
  const ipStr = rawCidr.slice(0, slash)
  const prefixStr = rawCidr.slice(slash + 1)
  if (!/^\d{1,2}$/.test(prefixStr)) return { ok: false, error: 'CIDR prefix must be an integer 0–32.' }
  const prefix = Number.parseInt(prefixStr, 10)
  if (prefix < 0 || prefix > 32) return { ok: false, error: 'CIDR prefix must be between 0 and 32.' }
  const ipInt = parseIpv4Int(ipStr)
  if (ipInt === null) return { ok: false, error: `Invalid IPv4 address "${ipStr}".` }

  const mask = prefix === 0 ? 0 : ((0xffffffff << (32 - prefix)) >>> 0)
  const wildcard = (~mask) >>> 0
  const network = (ipInt & mask) >>> 0
  const broadcast = (network | wildcard) >>> 0
  const totalAddresses = Math.pow(2, 32 - prefix)
  const usableHosts = prefix === 32 ? 1 : (prefix === 31 ? 2 : Math.max(0, totalAddresses - 2))
  const firstHost = prefix >= 31 ? network : ((network + 1) >>> 0)
  const lastHost = prefix >= 31 ? broadcast : ((broadcast - 1) >>> 0)

  let contains: boolean | null = null
  if (typeof input.containsIp === 'string' && input.containsIp.trim()) {
    const checkInt = parseIpv4Int(input.containsIp)
    if (checkInt === null) return { ok: false, error: `Invalid containsIp "${input.containsIp}".` }
    contains = ((checkInt & mask) >>> 0) === network
  }

  return {
    ok: true,
    op: 'ip_cidr',
    cidr: rawCidr,
    ip: ipStr,
    prefix,
    network: intToIpv4(network),
    broadcast: intToIpv4(broadcast),
    firstHost: intToIpv4(firstHost),
    lastHost: intToIpv4(lastHost),
    netmask: intToIpv4(mask),
    wildcardMask: intToIpv4(wildcard),
    totalAddresses,
    usableHosts,
    isPrivate: isPrivateOrReservedIp(ipStr),
    contains,
  }
}

export function runDevUtility(input: Record<string, unknown>): DevToolkitResult {
  try {
    const op = typeof input.op === 'string' ? input.op.trim().toLowerCase() : ''
    switch (op) {
      case 'hash': return runHash(input)
      case 'uuid': return runUuid(input)
      case 'jwt_decode': return runJwtDecode(input)
      case 'cron_explain': return runCronExplain(input)
      case 'regex_test': return runRegexTest(input)
      case 'base64_encode': {
        const text = checkString(input.text, 'text')
        if (text === null) return { ok: false, error: 'base64_encode requires string "text".' }
        return { ok: true, op: 'base64_encode', result: Buffer.from(text, 'utf8').toString('base64') }
      }
      case 'base64_decode': {
        const text = checkString(input.text, 'text')
        if (text === null) return { ok: false, error: 'base64_decode requires string "text".' }
        return { ok: true, op: 'base64_decode', result: Buffer.from(text, 'base64').toString('utf8') }
      }
      case 'url_encode': {
        const text = checkString(input.text, 'text')
        if (text === null) return { ok: false, error: 'url_encode requires string "text".' }
        return { ok: true, op: 'url_encode', result: encodeURIComponent(text) }
      }
      case 'url_decode': {
        const text = checkString(input.text, 'text')
        if (text === null) return { ok: false, error: 'url_decode requires string "text".' }
        return { ok: true, op: 'url_decode', result: decodeURIComponent(text) }
      }
      case 'json_query': return runJsonQuery(input)
      case 'text_diff': return runTextDiff(input)
      case 'semver_compare': return runSemverCompare(input)
      case 'csv_to_json': return runCsvToJson(input)
      case 'json_to_csv': return runJsonToCsv(input)
      case 'yaml_to_json': return runYamlToJson(input)
      case 'ip_cidr': return runIpCidr(input)
      default:
        return { ok: false, error: `Unknown op "${op}". Supported: ${DEV_TOOLKIT_OPS.join(', ')}.` }
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
