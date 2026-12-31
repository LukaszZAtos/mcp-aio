/**
 * R583: header-keyed metering (SEP-2243 Mcp-Method / Mcp-Name).
 *
 * Pure read model over existing TraceEvent rows. Every call is attributed to
 * the header value when present, with the JSON-RPC body as the fallback; a
 * header/body mismatch stays visible as its own counter. No store, dependency
 * or blocking path is added here.
 */
import type { TraceEvent } from '../store/traces.js'
import { roundUsd, tokenBudgetCallCostUsd } from './token-period-budget.js'

export const HEADER_METERING_EXPORT_VERSION = 1
export const HEADER_METERING_FORMAT = 'mcp-aio-header-metering-v1' as const
export const HEADER_METERING_DEFAULT_LIMIT = 1000
export const HEADER_METERING_MAX_LIMIT = 5000
export const HEADER_METERING_MAX_GROUPS = 500

export type HeaderMeteringSource = 'header' | 'body-fallback' | 'header-mismatch'

export interface HeaderMeteringRow {
  keyId: string
  method: string
  name: string | null
  source: HeaderMeteringSource
  calls: number
  errors: number
  tokens: number
  resultTokens: number
  costUsd: number
  mismatches: number
  durationMs: number
  p50Ms: number | null
  p95Ms: number | null
  lastCallAt: string | null
}

export interface HeaderMeteringFilters {
  method?: string | null
  name?: string | null
  keyId?: string | null
  fromMs?: number | null
  toMs?: number | null
  limit?: number
}

export interface HeaderMeteringReport {
  format: typeof HEADER_METERING_FORMAT
  exportVersion: typeof HEADER_METERING_EXPORT_VERSION
  generatedAt: string
  filters: {
    method: string | null
    name: string | null
    keyId: string | null
    from: string | null
    to: string | null
  }
  summary: {
    eventsAnalyzed: number
    calls: number
    errors: number
    tokens: number
    resultTokens: number
    costUsd: number
    methods: number
    names: number
    missingHeaders: number
    mismatch: {
      traced: number
      rejected: number
      total: number
    }
    overflow: {
      hit: boolean
      limit: number
      droppedEvents: number
    }
  }
  byMethod: Array<{
    method: string
    calls: number
    errors: number
    tokens: number
    costUsd: number
    missingHeaders: number
    mismatches: number
  }>
  byName: Array<{
    name: string | null
    calls: number
    errors: number
    tokens: number
    costUsd: number
    missingHeaders: number
    mismatches: number
  }>
  rows: HeaderMeteringRow[]
  paging: {
    limit: number
    rowLimit: number
    totalRows: number
    returnedRows: number
    truncated: boolean
  }
}

interface ResolvedAttribution {
  keyId: string
  method: string
  name: string | null
  source: HeaderMeteringSource
  mismatch: boolean
}

const SOURCES = new Set<HeaderMeteringSource>(['header', 'body-fallback', 'header-mismatch'])

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function sourceOf(value: unknown): HeaderMeteringSource | null {
  return typeof value === 'string' && SOURCES.has(value as HeaderMeteringSource) ? (value as HeaderMeteringSource) : null
}

/** Resolve attribution from a trace event, with body fallback for legacy rows. */
export function resolveHeaderMeteringAttribution(event: TraceEvent): ResolvedAttribution {
  const meta = asRecord(event.meta) ?? {}
  const keyId = textOrNull(event.tokenId) ?? 'operator'
  const headerMethod = textOrNull(meta.mcpHeaderMethod) ?? textOrNull(meta.mcpMethodHeader)
  const headerName = textOrNull(meta.mcpHeaderName) ?? textOrNull(meta.mcpNameHeader)
  const bodyMethod = textOrNull(meta.mcpBodyMethod) ?? textOrNull(meta.mcpMethodHeader)
  const bodyName = textOrNull(meta.mcpBodyName) ?? textOrNull(event.tool)
  const source =
    sourceOf(event.mcpAttribution) ??
    sourceOf(meta.mcpAttribution) ??
    sourceOf(meta.mcpMeteringSource) ??
    (event.mcpHeaderMismatch === true || meta.mcpHeaderMismatch === true ? 'header-mismatch' : 'body-fallback')
  const topMethod = textOrNull(event.mcpMethod)
  const topName = event.mcpName !== undefined ? textOrNull(event.mcpName) : null
  const method =
    topMethod ??
    textOrNull(meta.mcpMeteringMethod) ??
    headerMethod ??
    bodyMethod ??
    (event.kind === 'tool' ? 'tools/call' : 'unknown')
  const name =
    topName ??
    textOrNull(meta.mcpMeteringName) ??
    (source === 'header' || source === 'header-mismatch' ? headerName : null) ??
    bodyName ??
    null
  const mismatch =
    event.mcpHeaderMismatch === true || meta.mcpHeaderMismatch === true || source === 'header-mismatch'
  return {
    keyId,
    method,
    name,
    source: mismatch && source === 'header' ? 'header-mismatch' : source,
    mismatch,
  }
}

function eventCostUsd(event: TraceEvent): number {
  if (typeof event.costUsd === 'number' && Number.isFinite(event.costUsd)) return roundUsd(event.costUsd)
  const meta = asRecord(event.meta) ?? {}
  const tokens = Math.max(0, Number(event.tokens) || 0)
  const resultTokens = Math.max(0, Number(event.resultTokens) || 0)
  const input =
    typeof meta.inputTokensMeasured === 'number' ? Math.max(0, meta.inputTokensMeasured) : Math.max(0, tokens - resultTokens)
  const output =
    typeof meta.outputTokensMeasured === 'number' ? Math.max(0, meta.outputTokensMeasured) : resultTokens
  return roundUsd(tokenBudgetCallCostUsd({ inputTokens: input, outputTokens: output }))
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index] ?? null
}

function normalizeLimit(value: unknown): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
  if (!Number.isFinite(parsed)) return HEADER_METERING_DEFAULT_LIMIT
  return Math.max(1, Math.min(HEADER_METERING_MAX_LIMIT, Math.floor(parsed)))
}

export function buildHeaderMeteringReport(
  events: TraceEvent[],
  options: HeaderMeteringFilters & { rejectedHeaderMismatches?: number; nowMs?: number } = {},
): HeaderMeteringReport {
  const methodFilter = options.method?.trim() || null
  const nameFilter = options.name?.trim() || null
  const keyFilter = options.keyId?.trim() || null
  const fromMs = typeof options.fromMs === 'number' && Number.isFinite(options.fromMs) ? options.fromMs : null
  const toMs = typeof options.toMs === 'number' && Number.isFinite(options.toMs) ? options.toMs : null
  const limit = normalizeLimit(options.limit)
  const rejectedHeaderMismatches = Math.max(0, Math.round(Number(options.rejectedHeaderMismatches) || 0))
  const generatedAt = new Date(options.nowMs ?? Date.now()).toISOString()

  interface Group {
    row: HeaderMeteringRow
    durations: number[]
  }
  const groups = new Map<string, Group>()
  let eventsAnalyzed = 0
  let overflowDropped = 0
  let overflowHit = false
  let tracedMismatches = 0
  let missingHeaders = 0
  let calls = 0
  let errors = 0
  let tokens = 0
  let resultTokens = 0
  let costUsd = 0
  const methodMap = new Map<string, HeaderMeteringReport['byMethod'][number]>()
  const nameMap = new Map<string, HeaderMeteringReport['byName'][number]>()

  for (const event of events) {
    if (event.kind !== 'tool') continue
    if (asRecord(event.meta)?.dispatched === true) continue
    const tsMs = Date.parse(event.ts)
    if (fromMs !== null && (!Number.isFinite(tsMs) || tsMs < fromMs)) continue
    if (toMs !== null && (!Number.isFinite(tsMs) || tsMs > toMs)) continue
    const attribution = resolveHeaderMeteringAttribution(event)
    if (methodFilter && attribution.method !== methodFilter) continue
    if (nameFilter && (attribution.name ?? '') !== nameFilter) continue
    if (keyFilter && attribution.keyId !== keyFilter) continue
    eventsAnalyzed += 1
    calls += 1
    const isError = event.status === 'error'
    if (isError) errors += 1
    const eventTokens = Math.max(0, Number(event.tokens) || 0)
    const eventResultTokens = Math.max(0, Number(event.resultTokens) || 0)
    const eventCost = eventCostUsd(event)
    tokens += eventTokens
    resultTokens += eventResultTokens
    costUsd = roundUsd(costUsd + eventCost)
    const eventMismatch = attribution.mismatch ? 1 : 0
    const eventMissingHeader = attribution.source === 'body-fallback' ? 1 : 0
    if (eventMismatch) tracedMismatches += 1
    if (eventMissingHeader) missingHeaders += 1
    const duration = Math.max(0, Number(event.durationMs) || 0)

    const groupKey = `${attribution.keyId}\u0000${attribution.method}\u0000${attribution.name ?? ''}\u0000${attribution.source}`
    let group = groups.get(groupKey)
    if (!group) {
      if (groups.size >= HEADER_METERING_MAX_GROUPS) {
        overflowHit = true
        overflowDropped += 1
        continue
      }
      group = {
        row: {
          keyId: attribution.keyId,
          method: attribution.method,
          name: attribution.name,
          source: attribution.source,
          calls: 0,
          errors: 0,
          tokens: 0,
          resultTokens: 0,
          costUsd: 0,
          mismatches: 0,
          durationMs: 0,
          p50Ms: null,
          p95Ms: null,
          lastCallAt: null,
        },
        durations: [],
      }
      groups.set(groupKey, group)
    }
    group.row.calls += 1
    if (isError) group.row.errors += 1
    group.row.tokens += eventTokens
    group.row.resultTokens += eventResultTokens
    group.row.costUsd = roundUsd(group.row.costUsd + eventCost)
    group.row.mismatches += eventMismatch
    group.row.durationMs += duration
    group.durations.push(duration)
    if (!group.row.lastCallAt || event.ts > group.row.lastCallAt) group.row.lastCallAt = event.ts

    let methodRow = methodMap.get(attribution.method)
    if (!methodRow) {
      methodRow = { method: attribution.method, calls: 0, errors: 0, tokens: 0, costUsd: 0, missingHeaders: 0, mismatches: 0 }
      methodMap.set(attribution.method, methodRow)
    }
    methodRow.calls += 1
    if (isError) methodRow.errors += 1
    methodRow.tokens += eventTokens
    methodRow.costUsd = roundUsd(methodRow.costUsd + eventCost)
    methodRow.missingHeaders += eventMissingHeader
    methodRow.mismatches += eventMismatch

    const nameKey = attribution.name ?? ''
    let nameRow = nameMap.get(nameKey)
    if (!nameRow) {
      nameRow = { name: attribution.name, calls: 0, errors: 0, tokens: 0, costUsd: 0, missingHeaders: 0, mismatches: 0 }
      nameMap.set(nameKey, nameRow)
    }
    nameRow.calls += 1
    if (isError) nameRow.errors += 1
    nameRow.tokens += eventTokens
    nameRow.costUsd = roundUsd(nameRow.costUsd + eventCost)
    nameRow.missingHeaders += eventMissingHeader
    nameRow.mismatches += eventMismatch
  }

  const allRows = [...groups.values()].map(({ row, durations }) => {
    const sorted = [...durations].sort((a, b) => a - b)
    return {
      ...row,
      p50Ms: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
    }
  })
  allRows.sort(
    (a, b) =>
      b.calls - a.calls ||
      b.tokens - a.tokens ||
      a.method.localeCompare(b.method) ||
      (a.name ?? '').localeCompare(b.name ?? '') ||
      a.source.localeCompare(b.source) ||
      a.keyId.localeCompare(b.keyId),
  )
  const byMethod = [...methodMap.values()].sort(
    (a, b) => b.calls - a.calls || b.tokens - a.tokens || a.method.localeCompare(b.method),
  )
  const byName = [...nameMap.values()].sort(
    (a, b) =>
      b.calls - a.calls ||
      b.tokens - a.tokens ||
      (a.name ?? '').localeCompare(b.name ?? ''),
  )
  const rows = allRows.slice(0, limit)
  return {
    format: HEADER_METERING_FORMAT,
    exportVersion: HEADER_METERING_EXPORT_VERSION,
    generatedAt,
    filters: {
      method: methodFilter,
      name: nameFilter,
      keyId: keyFilter,
      from: fromMs === null ? null : new Date(fromMs).toISOString(),
      to: toMs === null ? null : new Date(toMs).toISOString(),
    },
    summary: {
      eventsAnalyzed,
      calls,
      errors,
      tokens,
      resultTokens,
      costUsd,
      methods: methodMap.size,
      names: nameMap.size,
      missingHeaders,
      mismatch: {
        traced: tracedMismatches,
        rejected: rejectedHeaderMismatches,
        total: tracedMismatches + rejectedHeaderMismatches,
      },
      overflow: {
        hit: overflowHit,
        limit: HEADER_METERING_MAX_GROUPS,
        droppedEvents: overflowDropped,
      },
    },
    byMethod,
    byName,
    rows,
    paging: {
      limit,
      rowLimit: HEADER_METERING_MAX_LIMIT,
      totalRows: allRows.length,
      returnedRows: rows.length,
      truncated: allRows.length > rows.length,
    },
  }
}

export const HEADER_METERING_CSV_COLUMNS = [
  'export_version',
  'key_id',
  'method',
  'name',
  'source',
  'calls',
  'errors',
  'tokens',
  'result_tokens',
  'cost_usd',
  'mismatches',
  'duration_ms',
  'p50_ms',
  'p95_ms',
  'last_call_at',
] as const

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function renderHeaderMeteringCsv(report: HeaderMeteringReport): string {
  const rows: Array<Array<unknown>> = [[...HEADER_METERING_CSV_COLUMNS]]
  for (const row of report.rows) {
    rows.push([
      report.exportVersion,
      row.keyId,
      row.method,
      row.name ?? '',
      row.source,
      row.calls,
      row.errors,
      row.tokens,
      row.resultTokens,
      row.costUsd,
      row.mismatches,
      row.durationMs,
      row.p50Ms ?? '',
      row.p95Ms ?? '',
      row.lastCallAt ?? '',
    ])
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\n') + '\n'
}
