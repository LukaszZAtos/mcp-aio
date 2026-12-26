/**
 * R520: data-driven recommendations and feedback quality built on the R519
 * tool behaviour read model. Pure functions, zero new dependencies, no new
 * thresholds for existing gates: error-rate and P95 rules reuse the alerts
 * already produced by trace-anomaly (>= 40% and >= 5 errors; >= 2.5x baseline
 * P95 with >= 500 ms recent P95 and >= 5 samples on both sides).
 *
 * New recommendation rules are local and documented:
 * - large schema payload at low usage: input schema >= 2048 bytes and <= 2
 *   calls in the window (the 397-tool snapshot has a median of ~493 bytes;
 *   2048 bytes is the 10-tool tail, 4616 bytes the maximum).
 * - never used: a registered catalogue tool with zero calls in visible traces.
 * - repeated validation errors in a group: >= 3 validation errors in the
 *   window across the tools of one group.
 */
import type { TraceEvent } from '../store/traces.js'
import type { ObservabilityFeedbackCall, ObservabilityFeedbackReport } from '../store/observability-feedback.js'
import { redactText } from './redact.js'
import {
  buildToolObservability,
  toolGroupFor,
  type ToolObservabilityReport,
  type ToolObservabilityRow,
} from './tool-observability.js'
import { FEEDBACK_MAX_CALLS_PER_REPORT, FEEDBACK_MAX_REPORT_BYTES } from '../store/observability-feedback.js'

export const TOOL_RECOMMENDATIONS_FORMAT = 'mcp-aio-tool-recommendations-v1' as const
export const TOOL_LEARNING_FEEDBACK_FORMAT = 'mcp-aio-observability-feedback-v1' as const
export const TOOL_EXPORT_FORMAT = 'mcp-aio-tool-observability-export-v1' as const

export const RECOMMENDATION_SCHEMA_BYTES_MIN = 2048
export const RECOMMENDATION_LOW_USAGE_MAX_CALLS = 2
export const RECOMMENDATION_VALIDATION_MIN_ERRORS = 3
export const FEEDBACK_QUALITY_MIN_CALLS = 5

export const RECOMMENDATION_KINDS = [
  'high_error_rate',
  'p95_regression',
  'large_schema_low_usage',
  'never_used',
  'validation_error_group',
] as const
export type RecommendationKind = (typeof RECOMMENDATION_KINDS)[number]

export type RecommendationSeverity = 'high' | 'medium' | 'low'

export interface RecommendationNumbers {
  [key: string]: number | string | null
}

export interface ToolRecommendation {
  id: string
  kind: RecommendationKind
  severity: RecommendationSeverity
  subjectType: 'tool' | 'group'
  subject: string
  group: string
  reason: string
  numbers: RecommendationNumbers
  action: string
}

export interface ToolSchemaInfo {
  tool: string
  group: string
  schemaBytes: number
}

export interface ToolRecommendationsOptions {
  nowMs?: number
  windowMinutes?: number
  name?: string | null
  group?: string | null
  kind?: string | null
  limit?: number
  offset?: number
}

export interface ToolRecommendationsReport {
  format: typeof TOOL_RECOMMENDATIONS_FORMAT
  generatedAt: string
  window: { minutes: number; startAt: string; endAt: string }
  filters: { name: string | null; group: string | null; kind: RecommendationKind | null }
  paging: { limit: number; offset: number; total: number; returned: number; hasMore: boolean; nextOffset: number | null }
  summary: {
    total: number
    high: number
    medium: number
    low: number
    byKind: Record<RecommendationKind, number>
  }
  recommendations: ToolRecommendation[]
}

export interface FeedbackSourceQuality {
  source: string
  reports: number
  calls: number
  okCalls: number
  errorCalls: number
  errorRate: number
  successRate: number
  tools: number
  toolNames: string[]
  avgDurationMs: number | null
  lastReceivedAt: string
  lastCallAt: string | null
  quality: 'good' | 'fair' | 'poor' | 'limited'
}

export interface FeedbackSummary {
  format: typeof TOOL_LEARNING_FEEDBACK_FORMAT
  generatedAt: string
  sources: FeedbackSourceQuality[]
  totals: {
    sources: number
    reports: number
    calls: number
    okCalls: number
    errorCalls: number
    errorRate: number
    successRate: number
    tools: number
  }
}

export type FeedbackValidationResult =
  | { ok: true; report: { source: string; calls: ObservabilityFeedbackCall[]; generatedAt?: string } }
  | { ok: false; status: 400 | 413; code: string; message: string }

const VALIDATION_ERROR_RE =
  /(invalid (arguments|params|parameters|input)|validation (error|failed|failure)|required (field|property|parameter)|missing (field|property|required|parameter)|unknown (argument|parameter|field)|unexpected (argument|parameter|field)|wrong type|invalid_type|must be (a|an|string|number|boolean|array|object)|expected .*received|-32602)/i
const SOURCE_RE = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$/
const TOOL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/@-]{0,127}$/
const KIND_ORDER: Readonly<Record<RecommendationKind, number>> = {
  high_error_rate: 0,
  p95_regression: 1,
  large_schema_low_usage: 2,
  validation_error_group: 3,
  never_used: 4,
}
const SEVERITY_ORDER: Readonly<Record<RecommendationSeverity, number>> = { high: 0, medium: 1, low: 2 }

function round(value: number, digits = 2): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const value = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : Number.parseInt(String(raw ?? ''), 10)
  if (!Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, Math.round(value)))
}

function isKnownKind(value: unknown): value is RecommendationKind {
  return typeof value === 'string' && (RECOMMENDATION_KINDS as readonly string[]).includes(value)
}

export function isValidationFailure(event: TraceEvent): boolean {
  if (event.kind !== 'tool') return false
  if (event.status !== 'error' && event.meta?.failure !== true) return false
  const meta = event.meta ?? {}
  const candidates = [
    event.error,
    typeof meta.error === 'string' ? meta.error : null,
    typeof meta.code === 'string' ? meta.code : null,
    typeof meta.reason === 'string' ? meta.reason : null,
    typeof meta.failureKind === 'string' ? meta.failureKind : null,
  ]
  if (candidates.some((value) => typeof value === 'string' && VALIDATION_ERROR_RE.test(value))) return true
  const kind = typeof meta.failureKind === 'string' ? meta.failureKind : ''
  return kind === 'invalid_arguments' || kind === 'missing_field' || kind === 'wrong_type'
}

function loadAllRows(events: readonly TraceEvent[], options: { nowMs: number; windowMinutes: number }): {
  rows: Map<string, ToolObservabilityRow>
  report: ToolObservabilityReport
} {
  const rows = new Map<string, ToolObservabilityRow>()
  let report: ToolObservabilityReport | null = null
  let offset = 0
  for (let page = 0; page < 50; page += 1) {
    const current = buildToolObservability(events, {
      nowMs: options.nowMs,
      windowMinutes: options.windowMinutes,
      limit: 100,
      offset,
    })
    if (!report) report = current
    for (const row of current.tools) rows.set(row.tool, row)
    if (!current.paging.hasMore || current.paging.nextOffset === null) break
    offset = current.paging.nextOffset
  }
  if (!report) {
    report = buildToolObservability(events, { nowMs: options.nowMs, windowMinutes: options.windowMinutes })
  }
  return { rows, report }
}

export function buildToolRecommendations(
  events: readonly TraceEvent[],
  catalog: readonly ToolSchemaInfo[],
  options: ToolRecommendationsOptions = {},
): ToolRecommendationsReport {
  const nowMs = options.nowMs ?? Date.now()
  const windowMinutes = clampInt(options.windowMinutes, 60, 1, 1440)
  const windowMs = windowMinutes * 60_000
  const limit = clampInt(options.limit, 25, 1, 100)
  const offset = clampInt(options.offset, 0, 0, 1_000_000)
  const rawName = typeof options.name === 'string' ? options.name.trim().slice(0, 120) : ''
  const nameFilter = rawName ? rawName.toLowerCase() : null
  const rawGroup = typeof options.group === 'string' ? options.group.trim().toLowerCase().slice(0, 80) : ''
  const groupFilter = rawGroup || null
  const kindFilter = isKnownKind(options.kind) ? options.kind : null
  const recentStartMs = nowMs - windowMs

  const catalogByTool = new Map<string, ToolSchemaInfo>()
  for (const entry of catalog) {
    const tool = entry.tool.trim()
    if (!tool || catalogByTool.has(tool)) continue
    catalogByTool.set(tool, {
      tool,
      group: entry.group || toolGroupFor(tool),
      schemaBytes: Number.isFinite(entry.schemaBytes) && entry.schemaBytes >= 0 ? Math.round(entry.schemaBytes) : 0,
    })
  }
  const { rows, report } = loadAllRows(events, { nowMs, windowMinutes })

  const allToolCalls = new Map<string, number>()
  const validationByGroup = new Map<string, { validationErrors: number; totalErrors: number; calls: number; tools: Set<string> }>()
  let toolEvents = 0
  for (const event of events) {
    if (event.kind !== 'tool') continue
    const tool = event.tool?.trim()
    if (!tool) continue
    const tsMs = Date.parse(event.ts)
    if (!Number.isFinite(tsMs) || tsMs > nowMs) continue
    toolEvents += 1
    allToolCalls.set(tool, (allToolCalls.get(tool) ?? 0) + 1)
    if (tsMs <= recentStartMs) continue
    const group = toolGroupFor(tool)
    const groupStats = validationByGroup.get(group) ?? { validationErrors: 0, totalErrors: 0, calls: 0, tools: new Set<string>() }
    groupStats.calls += 1
    if (event.status === 'error' || event.meta?.failure === true) {
      groupStats.totalErrors += 1
      if (isValidationFailure(event)) {
        groupStats.validationErrors += 1
        groupStats.tools.add(tool)
      }
    }
    validationByGroup.set(group, groupStats)
  }

  const recommendations: ToolRecommendation[] = []

  for (const alert of report.alerts) {
    if (alert.subjectType !== 'tool') continue
    const tool = alert.subject
    const row = rows.get(tool)
    const group = row?.group ?? toolGroupFor(tool)
    if (alert.kind === 'error_rate_surge') {
      const calls = Math.round(alert.metrics.recentCalls ?? row?.calls ?? 0)
      const errors = Math.round(alert.metrics.recentErrors ?? row?.errors ?? 0)
      const errorRate = alert.metrics.errorRate ?? row?.errorRate ?? 0
      recommendations.push({
        id: `high_error_rate:${tool}`,
        kind: 'high_error_rate',
        severity: alert.severity,
        subjectType: 'tool',
        subject: tool,
        group,
        reason: `Error rate ${round(errorRate * 100, 1)}% (${errors}/${calls} calls in ${windowMinutes} min).`,
        numbers: { calls, errors, errorRate: round(errorRate, 3), windowMinutes },
        action: `Run the failing inputs of ${tool} against tool_describe and check the last schema or credential change.`,
      })
    } else if (alert.kind === 'latency_regression') {
      const recentP95Ms = alert.metrics.recentP95Ms ?? row?.p95Ms ?? 0
      const baselineP95Ms = alert.metrics.baselineP95Ms ?? 0
      const ratio = alert.metrics.ratio ?? (baselineP95Ms > 0 ? recentP95Ms / baselineP95Ms : 0)
      recommendations.push({
        id: `p95_regression:${tool}`,
        kind: 'p95_regression',
        severity: alert.severity,
        subjectType: 'tool',
        subject: tool,
        group,
        reason: `P95 latency ${recentP95Ms} ms vs ${baselineP95Ms} ms baseline (${round(ratio, 2)}x, ${Math.round(alert.metrics.recentSamples ?? 0)} recent samples).`,
        numbers: {
          recentP95Ms: round(recentP95Ms, 1),
          baselineP95Ms: round(baselineP95Ms, 1),
          ratio: round(ratio, 2),
          recentSamples: Math.round(alert.metrics.recentSamples ?? 0),
          baselineSamples: Math.round(alert.metrics.baselineSamples ?? 0),
          windowMinutes,
        },
        action: `Compare the slowest ${tool} calls with the previous window and check its upstream dependency or payload size.`,
      })
    }
  }

  for (const entry of catalogByTool.values()) {
    const row = rows.get(entry.tool)
    const calls = row?.calls ?? 0
    if (entry.schemaBytes >= RECOMMENDATION_SCHEMA_BYTES_MIN && calls <= RECOMMENDATION_LOW_USAGE_MAX_CALLS) {
      recommendations.push({
        id: `large_schema_low_usage:${entry.tool}`,
        kind: 'large_schema_low_usage',
        severity: entry.schemaBytes >= 4096 ? 'medium' : 'low',
        subjectType: 'tool',
        subject: entry.tool,
        group: entry.group,
        reason: `Input schema is ${entry.schemaBytes} bytes with ${calls} call(s) in ${windowMinutes} min.`,
        numbers: { schemaBytes: entry.schemaBytes, schemaKiB: round(entry.schemaBytes / 1024, 2), calls, windowMinutes },
        action: `Move ${entry.tool} callers to the gateway or coding profile so its schema is loaded on demand.`,
      })
    }
    if ((allToolCalls.get(entry.tool) ?? 0) === 0) {
      recommendations.push({
        id: `never_used:${entry.tool}`,
        kind: 'never_used',
        severity: 'low',
        subjectType: 'tool',
        subject: entry.tool,
        group: entry.group,
        reason: `No calls in ${toolEvents} retained tool events (${windowMinutes} min window shown).`,
        numbers: { callsAllTime: 0, toolEvents, schemaBytes: entry.schemaBytes, windowMinutes },
        action: `Hide ${entry.tool} from the active profile with excludedTools until a task needs it.`,
      })
    }
  }

  for (const [group, stats] of validationByGroup.entries()) {
    if (stats.validationErrors < RECOMMENDATION_VALIDATION_MIN_ERRORS) continue
    const toolsAffected = [...stats.tools].sort()
    recommendations.push({
      id: `validation_error_group:${group}`,
      kind: 'validation_error_group',
      severity: stats.validationErrors >= 5 ? 'medium' : 'low',
      subjectType: 'group',
      subject: group,
      group,
      reason: `${stats.validationErrors} validation errors across ${toolsAffected.length} tool(s) in group ${group} (${stats.calls} calls in ${windowMinutes} min).`,
      numbers: {
        validationErrors: stats.validationErrors,
        totalErrors: stats.totalErrors,
        calls: stats.calls,
        toolsAffected: toolsAffected.length,
        topTool: toolsAffected[0] ?? null,
        windowMinutes,
      },
      action: `Add one valid argument example for group ${group} and check the field names callers send.`,
    })
  }

  const filtered = recommendations.filter((recommendation) => {
    if (nameFilter && !recommendation.subject.toLowerCase().includes(nameFilter) && !recommendation.group.toLowerCase().includes(nameFilter)) {
      return false
    }
    if (groupFilter && recommendation.group.toLowerCase() !== groupFilter) return false
    if (kindFilter && recommendation.kind !== kindFilter) return false
    return true
  })
  filtered.sort((a, b) => {
    const sev = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
    if (sev !== 0) return sev
    const kind = KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
    if (kind !== 0) return kind
    const subject = a.subject.localeCompare(b.subject)
    if (subject !== 0) return subject
    return a.id.localeCompare(b.id)
  })

  const byKind = Object.fromEntries(RECOMMENDATION_KINDS.map((kind) => [kind, 0])) as Record<RecommendationKind, number>
  for (const recommendation of filtered) byKind[recommendation.kind] += 1
  const total = filtered.length
  const paged = filtered.slice(offset, offset + limit)
  const nextOffset = offset + paged.length < total ? offset + paged.length : null

  return {
    format: TOOL_RECOMMENDATIONS_FORMAT,
    generatedAt: new Date(nowMs).toISOString(),
    window: {
      minutes: windowMinutes,
      startAt: new Date(recentStartMs).toISOString(),
      endAt: new Date(nowMs).toISOString(),
    },
    filters: { name: nameFilter, group: groupFilter, kind: kindFilter },
    paging: {
      limit,
      offset,
      total,
      returned: paged.length,
      hasMore: nextOffset !== null,
      nextOffset,
    },
    summary: {
      total,
      high: filtered.filter((item) => item.severity === 'high').length,
      medium: filtered.filter((item) => item.severity === 'medium').length,
      low: filtered.filter((item) => item.severity === 'low').length,
      byKind,
    },
    recommendations: paged,
  }
}

function redactFeedbackText(value: string, max: number): string {
  return redactText(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)
}

export function validateFeedbackReport(raw: unknown): FeedbackValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, status: 400, code: 'FEEDBACK_INVALID', message: 'Body must be a JSON object.' }
  }
  let serializedBytes = 0
  try {
    serializedBytes = Buffer.byteLength(JSON.stringify(raw))
  } catch {
    return { ok: false, status: 400, code: 'FEEDBACK_INVALID', message: 'Body must be serializable JSON.' }
  }
  if (serializedBytes > FEEDBACK_MAX_REPORT_BYTES) {
    return {
      ok: false,
      status: 413,
      code: 'FEEDBACK_TOO_LARGE',
      message: `Report is ${serializedBytes} bytes; limit is ${FEEDBACK_MAX_REPORT_BYTES}.`,
    }
  }
  const body = raw as Record<string, unknown>
  const source = typeof body.source === 'string' ? body.source.trim() : ''
  if (!source || !SOURCE_RE.test(source)) {
    return {
      ok: false,
      status: 400,
      code: 'FEEDBACK_INVALID',
      message: 'source must be 1-64 characters: letters, digits, dot, underscore, colon, at or hyphen.',
    }
  }
  let generatedAt: string | undefined
  if (body.generatedAt !== undefined) {
    const parsed = typeof body.generatedAt === 'string' ? Date.parse(body.generatedAt) : Number.NaN
    if (!Number.isFinite(parsed)) {
      return { ok: false, status: 400, code: 'FEEDBACK_INVALID', message: 'generatedAt must be an ISO timestamp.' }
    }
    generatedAt = new Date(parsed).toISOString()
  }
  if (!Array.isArray(body.calls)) {
    return { ok: false, status: 400, code: 'FEEDBACK_INVALID', message: 'calls must be an array.' }
  }
  if (body.calls.length === 0) {
    return { ok: false, status: 400, code: 'FEEDBACK_INVALID', message: 'calls must hold at least one call.' }
  }
  if (body.calls.length > FEEDBACK_MAX_CALLS_PER_REPORT) {
    return {
      ok: false,
      status: 400,
      code: 'FEEDBACK_TOO_MANY_CALLS',
      message: `Report has ${body.calls.length} calls; limit is ${FEEDBACK_MAX_CALLS_PER_REPORT}.`,
    }
  }
  const calls: ObservabilityFeedbackCall[] = []
  for (let index = 0; index < body.calls.length; index += 1) {
    const item = body.calls[index]
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, status: 400, code: 'FEEDBACK_INVALID', message: `calls[${index}] must be an object.` }
    }
    const row = item as Record<string, unknown>
    const tool = typeof row.tool === 'string' ? row.tool.trim() : ''
    if (!tool || !TOOL_NAME_RE.test(tool)) {
      return { ok: false, status: 400, code: 'FEEDBACK_INVALID', message: `calls[${index}].tool is missing or not a valid tool name.` }
    }
    let timeMs = Number.NaN
    if (typeof row.time === 'number' && Number.isFinite(row.time) && row.time > 0) timeMs = row.time
    else if (typeof row.time === 'string') timeMs = Date.parse(row.time)
    if (!Number.isFinite(timeMs)) {
      return { ok: false, status: 400, code: 'FEEDBACK_INVALID', message: `calls[${index}].time must be an ISO timestamp or epoch ms.` }
    }
    if (row.result !== 'ok' && row.result !== 'error') {
      return { ok: false, status: 400, code: 'FEEDBACK_INVALID', message: `calls[${index}].result must be "ok" or "error".` }
    }
    const call: ObservabilityFeedbackCall = {
      tool,
      time: new Date(timeMs).toISOString(),
      result: row.result,
    }
    if (row.error !== undefined) {
      if (typeof row.error !== 'string') {
        return { ok: false, status: 400, code: 'FEEDBACK_INVALID', message: `calls[${index}].error must be a string.` }
      }
      const error = redactFeedbackText(row.error, 500)
      if (error) call.error = error
    }
    if (row.durationMs !== undefined) {
      if (typeof row.durationMs !== 'number' || !Number.isFinite(row.durationMs) || row.durationMs < 0 || row.durationMs > 3_600_000) {
        return { ok: false, status: 400, code: 'FEEDBACK_INVALID', message: `calls[${index}].durationMs must be 0-3600000.` }
      }
      call.durationMs = Math.round(row.durationMs)
    }
    if (row.tokens !== undefined) {
      if (typeof row.tokens !== 'number' || !Number.isFinite(row.tokens) || row.tokens < 0 || row.tokens > 10_000_000) {
        return { ok: false, status: 400, code: 'FEEDBACK_INVALID', message: `calls[${index}].tokens must be 0-10000000.` }
      }
      call.tokens = Math.round(row.tokens)
    }
    calls.push(call)
  }
  return { ok: true, report: { source, calls, ...(generatedAt ? { generatedAt } : {}) } }
}

export function buildFeedbackSummary(
  reports: readonly ObservabilityFeedbackReport[],
  nowMs: number = Date.now(),
): FeedbackSummary {
  const bySource = new Map<string, ObservabilityFeedbackReport[]>()
  for (const report of reports) {
    const list = bySource.get(report.source) ?? []
    list.push(report)
    bySource.set(report.source, list)
  }
  const sources: FeedbackSourceQuality[] = []
  let totalCalls = 0
  let totalOk = 0
  const allTools = new Set<string>()
  for (const [source, list] of bySource.entries()) {
    const toolSet = new Set<string>()
    let calls = 0
    let okCalls = 0
    let durationSum = 0
    let durationCount = 0
    let lastReceivedAt = ''
    let lastCallAt: string | null = null
    for (const report of list) {
      if (report.receivedAt > lastReceivedAt) lastReceivedAt = report.receivedAt
      for (const call of report.calls) {
        calls += 1
        if (call.result === 'ok') okCalls += 1
        toolSet.add(call.tool)
        allTools.add(call.tool)
        if (typeof call.durationMs === 'number' && Number.isFinite(call.durationMs)) {
          durationSum += call.durationMs
          durationCount += 1
        }
        if (!lastCallAt || call.time > lastCallAt) lastCallAt = call.time
      }
    }
    totalCalls += calls
    totalOk += okCalls
    const errorCalls = calls - okCalls
    const successRate = calls > 0 ? okCalls / calls : 0
    const quality: FeedbackSourceQuality['quality'] =
      calls < FEEDBACK_QUALITY_MIN_CALLS ? 'limited' : successRate >= 0.95 ? 'good' : successRate >= 0.8 ? 'fair' : 'poor'
    sources.push({
      source,
      reports: list.length,
      calls,
      okCalls,
      errorCalls,
      errorRate: calls > 0 ? round(errorCalls / calls, 3) : 0,
      successRate: calls > 0 ? round(successRate, 3) : 0,
      tools: toolSet.size,
      toolNames: [...toolSet].sort(),
      avgDurationMs: durationCount > 0 ? Math.round(durationSum / durationCount) : null,
      lastReceivedAt,
      lastCallAt,
      quality,
    })
  }
  sources.sort((a, b) => {
    if (b.calls !== a.calls) return b.calls - a.calls
    return a.source.localeCompare(b.source)
  })
  const totalErrors = totalCalls - totalOk
  return {
    format: TOOL_LEARNING_FEEDBACK_FORMAT,
    generatedAt: new Date(nowMs).toISOString(),
    sources,
    totals: {
      sources: sources.length,
      reports: reports.length,
      calls: totalCalls,
      okCalls: totalOk,
      errorCalls: totalErrors,
      errorRate: totalCalls > 0 ? round(totalErrors / totalCalls, 3) : 0,
      successRate: totalCalls > 0 ? round(totalOk / totalCalls, 3) : 0,
      tools: allTools.size,
    },
  }
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function buildToolObservabilityCsv(report: ToolObservabilityReport): string {
  const header = [
    'tool',
    'group',
    'calls',
    'errors',
    'error_rate',
    'p50_ms',
    'p95_ms',
    'p99_ms',
    'avg_payload_bytes',
    'max_payload_bytes',
    'last_call_at',
    'previous_calls',
    'calls_delta_pct',
    'error_rate_delta_pts',
    'p95_delta_pct',
    'avg_payload_delta_pct',
    'alert_count',
    'alert_kinds',
  ]
  const lines = [header.join(',')]
  for (const row of report.tools) {
    lines.push(
      [
        row.tool,
        row.group,
        row.calls,
        row.errors,
        row.errorRate,
        row.p50Ms,
        row.p95Ms,
        row.p99Ms,
        row.avgPayloadBytes,
        row.maxPayloadBytes,
        row.lastCallAt,
        row.trend.previousCalls,
        row.trend.callsDeltaPct,
        row.trend.errorRateDeltaPts,
        row.trend.p95DeltaPct,
        row.trend.avgPayloadDeltaPct,
        row.alerts.length,
        row.alerts.map((alert) => alert.kind).join('|'),
      ]
        .map(csvCell)
        .join(','),
    )
  }
  return `${lines.join('\n')}\n`
}
