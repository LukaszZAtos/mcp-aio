import { redactText } from './agent-env-mcp-server/src/lib/redact.js'
import type { TraceEvent } from './agent-env-mcp-server/src/store/traces.js'
import { TOOL_GROUPS } from './agent-env-mcp-server/src/tools/env.js'

export type AuditResult = 'success' | 'error' | 'refusal'
export type AuditRangePreset = 'hour' | 'day' | 'week' | 'custom'

export interface AuditQuery {
  range: AuditRangePreset
  fromMs: number
  toMs: number
  tool?: string
  group?: string
  profile?: string
  session?: string
  result?: AuditResult
  limit: number
}

export interface AuditItem {
  id: string
  ts: string
  tool: string
  group: string
  sessionId: string
  agent: string
  profile: string | null
  result: AuditResult
  status: 'ok' | 'error'
  durationMs: number | null
  args: string
  resultChars: number | null
  resultBytes: number | null
  resultTokens: number | null
  errorCode: string | null
  error: string | null
  traceId: string | null
}

export interface AuditFacets {
  tools: string[]
  groups: string[]
  profiles: string[]
  sessions: string[]
  results: AuditResult[]
}

export interface AuditPage {
  items: AuditItem[]
  total: number
  nextCursor: string | null
  facets: AuditFacets
  installationCalls: number
}

const TOOL_GROUP = new Map<string, string>()
for (const entry of TOOL_GROUPS) {
  for (const tool of entry.tools) {
    if (!TOOL_GROUP.has(tool)) TOOL_GROUP.set(tool, entry.group)
  }
}

const REFUSAL_CODE = /TOKEN_BUDGET|APPROVAL_REQUIRED|POLICY|DENIED|REFUSED|FORBIDDEN|CONSENT|UNAUTHORIZED|PERMISSION|INPUT_REQUIRED/i

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

function errorCodeOf(event: TraceEvent): string | null {
  const meta = event.meta
  if (meta) {
    const explicit = textOrNull(meta.errorCode) ?? textOrNull(meta.code)
    if (explicit) return explicit
  }
  if (event.status !== 'error' || !event.error) return null
  const trimmed = event.error.trim()
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>
      const error = parsed.error
      if (typeof error === 'object' && error !== null) {
        const code = textOrNull((error as Record<string, unknown>).code)
        if (code) return code
      }
      const code = textOrNull(parsed.code)
      if (code) return code
    } catch {
      // fall through to the text pattern
    }
  }
  const match = trimmed.match(/\b([A-Z][A-Z0-9_]{2,})\b/)
  return match ? match[1]! : null
}

export function auditResult(event: TraceEvent, code = errorCodeOf(event)): AuditResult {
  if (event.status !== 'error') return 'success'
  const meta = event.meta ?? {}
  const refusedByMeta =
    meta.refused === true ||
    meta.budgetStop === true ||
    meta.budgetPerCallStop === true ||
    meta.approvalRequired === true ||
    meta.inputRequired === true
  if (refusedByMeta || (code !== null && REFUSAL_CODE.test(code))) return 'refusal'
  return 'error'
}

export function toolGroupOf(event: TraceEvent): string {
  const tool = event.tool ?? ''
  const mapped = TOOL_GROUP.get(tool)
  if (mapped) return mapped
  const metaGroup = textOrNull(event.meta?.group)
  return metaGroup ?? 'other'
}

function encodeCursor(item: AuditItem): string {
  return Buffer.from(JSON.stringify({ ts: item.ts, id: item.id }), 'utf8').toString('base64url')
}

function decodeCursor(raw: string): { ts: string; id: string } | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Record<string, unknown>
    if (typeof parsed.ts === 'string' && typeof parsed.id === 'string') return { ts: parsed.ts, id: parsed.id }
  } catch {
    // malformed cursor means the first page
  }
  return null
}

export function parseAuditQuery(
  query: Record<string, unknown>,
  now = Date.now(),
): { ok: true; query: AuditQuery; cursor: string | null } | { ok: false; error: string } {
  const single = (value: unknown): string | undefined => {
    const raw = Array.isArray(value) ? value[0] : value
    return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined
  }
  const rangeRaw = single(query.range) ?? 'day'
  if (rangeRaw !== 'hour' && rangeRaw !== 'day' && rangeRaw !== 'week' && rangeRaw !== 'custom') {
    return { ok: false, error: 'range must be hour, day, week or custom' }
  }
  let fromMs: number
  let toMs: number
  if (rangeRaw === 'custom') {
    const fromRaw = single(query.from)
    const toRaw = single(query.to)
    toMs = toRaw ? Date.parse(toRaw) : now
    fromMs = fromRaw ? Date.parse(fromRaw) : Number.NaN
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
      return { ok: false, error: 'custom range needs valid from and to dates' }
    }
    if (fromMs > toMs) {
      return { ok: false, error: 'from must not be after to' }
    }
  } else {
    const windowMs = (rangeRaw === 'hour' ? 3_600_000 : rangeRaw === 'day' ? 86_400_000 : 7 * 86_400_000)
    toMs = now
    fromMs = now - windowMs
  }
  const resultRaw = single(query.result)
  if (resultRaw && resultRaw !== 'success' && resultRaw !== 'error' && resultRaw !== 'refusal') {
    return { ok: false, error: 'result must be success, error or refusal' }
  }
  const limitRaw = Number.parseInt(String(single(query.limit) ?? '50'), 10)
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : 50
  return {
    ok: true,
    query: {
      range: rangeRaw,
      fromMs,
      toMs,
      tool: single(query.tool),
      group: single(query.group),
      profile: single(query.profile),
      session: single(query.session),
      result: resultRaw as AuditResult | undefined,
      limit,
    },
    cursor: single(query.cursor) ?? null,
  }
}

function toItem(event: TraceEvent, extraSecrets: string[]): AuditItem {
  const code = errorCodeOf(event)
  const result = auditResult(event, code)
  const tool = event.tool ?? 'unknown'
  const rawArgs = event.args ?? ''
  const args = redactText(rawArgs, extraSecrets).slice(0, 4000)
  const error = event.error ? redactText(event.error, extraSecrets).slice(0, 500) : null
  return {
    id: event.id,
    ts: event.ts,
    tool,
    group: toolGroupOf(event),
    sessionId: event.sessionId,
    agent: event.agent,
    profile: event.profile ?? null,
    result,
    status: event.status,
    durationMs: typeof event.durationMs === 'number' ? event.durationMs : null,
    args,
    resultChars: typeof event.outputChars === 'number' ? event.outputChars : null,
    resultBytes: typeof event.outputBytes === 'number' ? event.outputBytes : null,
    resultTokens: typeof event.resultTokens === 'number' ? event.resultTokens : null,
    errorCode: code,
    error,
    traceId: event.traceId ?? null,
  }
}

function uniqueSorted(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => typeof value === 'string' && value.length > 0))].sort(
    (a, b) => a.localeCompare(b),
  )
}

export function buildAudit(
  events: TraceEvent[],
  query: AuditQuery,
  options: { extraSecrets?: string[]; cursor?: string | null } = {},
): AuditPage {
  const extraSecrets = options.extraSecrets ?? []
  const toolEvents = events.filter((event) => event.kind === 'tool')
  const inWindow = toolEvents.filter((event) => {
    const ts = Date.parse(event.ts)
    return Number.isFinite(ts) && ts >= query.fromMs && ts <= query.toMs
  })
  const facets: AuditFacets = {
    tools: uniqueSorted(inWindow.map((event) => event.tool)),
    groups: uniqueSorted(inWindow.map((event) => toolGroupOf(event))),
    profiles: uniqueSorted(inWindow.map((event) => event.profile)),
    sessions: uniqueSorted(inWindow.map((event) => event.sessionId)).slice(0, 200),
    results: ['success', 'error', 'refusal'],
  }
  const filtered = inWindow.filter((event) => {
    if (query.tool && event.tool !== query.tool) return false
    if (query.group && toolGroupOf(event) !== query.group) return false
    if (query.profile && (event.profile ?? '') !== query.profile) return false
    if (query.session && event.sessionId !== query.session) return false
    if (query.result && auditResult(event) !== query.result) return false
    return true
  })
  const sorted = [...filtered].sort((a, b) => {
    const byTs = b.ts.localeCompare(a.ts)
    if (byTs !== 0) return byTs
    return b.id.localeCompare(a.id)
  })
  const cursor = options.cursor ? decodeCursor(options.cursor) : null
  const afterCursor = cursor
    ? sorted.filter((event) => event.ts < cursor.ts || (event.ts === cursor.ts && event.id < cursor.id))
    : sorted
  const page = afterCursor.slice(0, query.limit).map((event) => toItem(event, extraSecrets))
  const hasMore = afterCursor.length > query.limit
  return {
    items: page,
    total: sorted.length,
    nextCursor: hasMore && page.length > 0 ? encodeCursor(page[page.length - 1]!) : null,
    facets,
    installationCalls: toolEvents.length,
  }
}

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  const text = String(value)
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

export const AUDIT_CSV_HEADER = [
  'time',
  'tool',
  'group',
  'profile',
  'session',
  'agent',
  'result',
  'status',
  'duration_ms',
  'result_chars',
  'result_bytes',
  'result_tokens',
  'error_code',
  'error',
  'arguments',
]

export function auditCsv(items: AuditItem[]): string {
  const lines = [AUDIT_CSV_HEADER.join(',')]
  for (const item of items) {
    lines.push(
      [
        item.ts,
        item.tool,
        item.group,
        item.profile,
        item.sessionId,
        item.agent,
        item.result,
        item.status,
        item.durationMs,
        item.resultChars,
        item.resultBytes,
        item.resultTokens,
        item.errorCode,
        item.error,
        item.args,
      ]
        .map(csvCell)
        .join(','),
    )
  }
  return `${lines.join('\r\n')}\r\n`
}
