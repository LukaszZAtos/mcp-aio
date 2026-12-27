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
 *
 * R521 adds the feedback read side: a report list with filters, feedback
 * insights (top error tools, grouped redacted messages, feedback-only error
 * tools) and the new feedback_error_pattern recommendation (the same validation
 * error in one tool >= 3 times in external feedback reports). Existing rules
 * and thresholds are unchanged.
 */
import { createHash } from 'node:crypto'
import type { TraceEvent } from '../store/traces.js'
import type { ObservabilityFeedbackCall, ObservabilityFeedbackReport } from '../store/observability-feedback.js'
import type { ObservabilityTask } from '../store/observability-tasks.js'
import { redactText } from './redact.js'
import {
  buildToolObservability,
  toolGroupFor,
  type ToolObservabilityReport,
  type ToolObservabilityRow,
} from './tool-observability.js'
import {
  EFFECT_STATUSES,
  measureFeedbackEffect,
  measureTraceEffect,
  type EffectMeasurement,
  type EffectStatus,
} from './observability-effect.js'
import { FEEDBACK_MAX_CALLS_PER_REPORT, FEEDBACK_MAX_REPORT_BYTES } from '../store/observability-feedback.js'
import { buildOsirisFeedbackReadModel } from './osiris-feedback.js'

export const TOOL_RECOMMENDATIONS_FORMAT = 'mcp-aio-tool-recommendations-v1' as const
export const TOOL_LEARNING_FEEDBACK_FORMAT = 'mcp-aio-observability-feedback-v1' as const
export const TOOL_EXPORT_FORMAT = 'mcp-aio-tool-observability-export-v1' as const

export const RECOMMENDATION_SCHEMA_BYTES_MIN = 2048
export const RECOMMENDATION_LOW_USAGE_MAX_CALLS = 2
export const RECOMMENDATION_VALIDATION_MIN_ERRORS = 3
export const RECOMMENDATION_FEEDBACK_ERROR_MIN_COUNT = 3
export const FEEDBACK_QUALITY_MIN_CALLS = 5

export const RECOMMENDATION_KINDS = [
  'high_error_rate',
  'p95_regression',
  'large_schema_low_usage',
  'never_used',
  'validation_error_group',
  'feedback_error_pattern',
  'open_regressions',
  'osiris_error_pattern',
  'osiris_cost_hotspot',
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
  /** R533: deterministic impact score (0-100) from kind and severity. */
  impact: number
  /** R533: 1-based global rank after filters, sorted by impact, severity, calls. */
  rank: number
  effect: EffectMeasurement
}

export interface RecommendationGroupSummary {
  rank: number
  group: string
  total: number
  high: number
  medium: number
  low: number
  impact: number
  calls: number
  byKind: Partial<Record<RecommendationKind, number>>
}

export interface NeverUsedSummary {
  count: number
  groups: Record<string, number>
  /** Present only when expansion was requested (expand=never_used or kind=never_used). */
  tools?: string[]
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
  afterMinutes?: number
  reports?: readonly ObservabilityFeedbackReport[]
  tasks?: readonly ObservabilityTask[]
  /** R529: estimated USD per 1M tokens for osiris_* cost recommendations. */
  osirisCostPerMillionTokensUsd?: number
  /** R533: only recommendations backed by real calls (excludes never_used and zero-call schemas). */
  dataOnly?: boolean
  /** R533: high, medium or low severity filter. */
  severity?: string | null
  /** R533: 'never_used' expands the folded never_used group into recommendations. */
  expand?: string | null
  /** R535: opaque cursor from paging.nextCursor; freezes the snapshot at cursor.asOf. */
  after?: string | null
  /** R537: requested page size/offset bound into a v3 cursor context. */
  cursorLimit?: number
  cursorOffset?: number
  /** R537: explicit opt-in for changing page size/offset with a cursor. */
  allowPageSizeChange?: boolean
}

export interface ToolRecommendationsReport {
  format: typeof TOOL_RECOMMENDATIONS_FORMAT
  generatedAt: string
  window: { minutes: number; startAt: string; endAt: string }
  filters: {
    name: string | null
    group: string | null
    kind: RecommendationKind | null
    dataOnly: boolean
    severity: RecommendationSeverity | null
    expand: 'never_used' | null
    after: string | null
  }
  paging: {
    limit: number
    offset: number
    total: number
    returned: number
    hasMore: boolean
    nextOffset: number | null
    /** R535: cursor for the next page, built from the last returned row and snapshot time. */
    nextCursor: string | null
    after: string | null
  }
  effectWindow: { windowMinutes: number; afterMinutes: number }
  summary: {
    total: number
    high: number
    medium: number
    low: number
    byKind: Record<RecommendationKind, number>
    byEffect: Record<EffectStatus, number>
    neverUsed: NeverUsedSummary
    groups: RecommendationGroupSummary[]
  }
  recommendations: ToolRecommendation[]
}

export interface FeedbackWorstTool {
  tool: string
  errors: number
  calls: number
  errorRate: number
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
  worstTools: FeedbackWorstTool[]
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

export interface FeedbackInsightsWindow {
  minutes: number | null
  startAt: string | null
  endAt: string
}

export interface FeedbackErrorToolStat {
  tool: string
  group: string
  errors: number
  calls: number
  errorRate: number
  sources: string[]
  lastErrorAt: string | null
  effect: EffectMeasurement
}

export interface FeedbackErrorMessageStat {
  message: string
  count: number
  tools: string[]
  sources: string[]
  lastSeenAt: string | null
  effect: EffectMeasurement
}

export interface FeedbackErrorPatternStat {
  tool: string
  group: string
  message: string
  count: number
  sources: string[]
  lastSeenAt: string | null
  effect: EffectMeasurement
}

export interface FeedbackOnlyErrorToolStat {
  tool: string
  group: string
  errors: number
  calls: number
  errorRate: number
  sources: string[]
  lastErrorAt: string | null
  localErrors: 0
}

export interface FeedbackInsights {
  window: FeedbackInsightsWindow
  effectWindow: { windowMinutes: number; afterMinutes: number }
  topErrorTools: FeedbackErrorToolStat[]
  topErrorMessages: FeedbackErrorMessageStat[]
  errorPatterns: FeedbackErrorPatternStat[]
  feedbackOnlyErrorTools: FeedbackOnlyErrorToolStat[]
}

export interface FeedbackReadModel extends FeedbackSummary, FeedbackInsights {}

export interface FeedbackInsightsOptions {
  nowMs?: number
  windowMinutes?: number | null
  afterMinutes?: number
  topLimit?: number
}

export interface FeedbackReportListOptions {
  nowMs?: number
  source?: string | null
  windowMinutes?: number | null
  result?: string | null
  tool?: string | null
  limit?: number
  offset?: number
}

export interface FeedbackReportRow {
  id: string
  source: string
  receivedAt: string
  calls: number
  matchedCalls: number
  okCalls: number
  errorCalls: number
  tools: string[]
  lastCallAt: string | null
}

export interface FeedbackReportList {
  generatedAt: string
  filters: {
    source: string | null
    windowMinutes: number | null
    result: 'ok' | 'error' | null
    tool: string | null
  }
  window: FeedbackInsightsWindow
  paging: {
    limit: number
    offset: number
    total: number
    returned: number
    hasMore: boolean
    nextOffset: number | null
  }
  reports: FeedbackReportRow[]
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
  feedback_error_pattern: 4,
  never_used: 5,
  open_regressions: 6,
  osiris_error_pattern: 7,
  osiris_cost_hotspot: 8,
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

function loadAllRows(events: readonly TraceEvent[], options: { nowMs: number; windowMinutes: number; afterMinutes?: number }): {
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
      afterMinutes: options.afterMinutes,
      limit: 100,
      offset,
    })
    if (!report) report = current
    for (const row of current.tools) rows.set(row.tool, row)
    if (!current.paging.hasMore || current.paging.nextOffset === null) break
    offset = current.paging.nextOffset
  }
  if (!report) {
    report = buildToolObservability(events, { nowMs: options.nowMs, windowMinutes: options.windowMinutes, afterMinutes: options.afterMinutes })
  }
  return { rows, report }
}

function recommendationEffect(
  recommendation: Omit<ToolRecommendation, 'effect' | 'impact' | 'rank'>,
  events: readonly TraceEvent[],
  reports: readonly ObservabilityFeedbackReport[],
  windowMinutes: number,
  afterMinutes: number,
): EffectMeasurement {
  if (recommendation.kind === 'feedback_error_pattern') {
    const message = typeof recommendation.numbers.message === 'string' ? recommendation.numbers.message : ''
    const patternKey = normalizeFeedbackError(message)?.key ?? null
    return measureFeedbackEffect(reports, {
      tool: recommendation.subject,
      errorPredicate: (call) => {
        if (!patternKey) return false
        return normalizeFeedbackError(call.error)?.key === patternKey
      },
      windowMinutes,
      afterMinutes,
    })
  }
  if (recommendation.kind === 'validation_error_group') {
    return measureTraceEffect(events, {
      predicate: (event) => {
        const tool = event.tool?.trim()
        return Boolean(tool && toolGroupFor(tool) === recommendation.subject)
      },
      windowMinutes,
      afterMinutes,
    })
  }
  return measureTraceEffect(events, {
    predicate: (event) => event.tool?.trim() === recommendation.subject,
    windowMinutes,
    afterMinutes,
  })
}

const IMPACT_BY_KIND: Record<RecommendationKind, number> = {
  open_regressions: 85,
  high_error_rate: 80,
  osiris_error_pattern: 75,
  p95_regression: 60,
  feedback_error_pattern: 55,
  validation_error_group: 50,
  osiris_cost_hotspot: 45,
  large_schema_low_usage: 25,
  never_used: 10,
}

/** R533: deterministic 0-100 impact from kind and severity. */
export function recommendationImpact(recommendation: Pick<ToolRecommendation, 'kind' | 'severity'>): number {
  const base = IMPACT_BY_KIND[recommendation.kind] ?? 10
  const bump = recommendation.severity === 'high' ? 15 : recommendation.severity === 'medium' ? 5 : 0
  return Math.max(0, Math.min(100, base + bump))
}

/** R533: number of calls a recommendation is based on, used as a stable tie-breaker. */
export function recommendationCalls(recommendation: Pick<ToolRecommendation, 'numbers'>): number {
  for (const key of ['calls', 'callsAllTime', 'count'] as const) {
    const value = recommendation.numbers[key]
    if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.trunc(value))
  }
  return 0
}


/** R535: sort key in the exact recommendation order (impact, severity, calls, kind, subject, id). */
export type RecommendationSortKey = readonly [number, number, number, number, string, string]

export const RECOMMENDATION_CURSOR_VERSION = 3
export const RECOMMENDATION_LEGACY_CURSOR_VERSIONS = [2] as const

export interface RecommendationCursor {
  v: 2 | 3
  asOf: number
  filtersHash: string
  /** R537: present on v3 cursors and covered by filtersHash. */
  limit?: number
  offset?: number
  key: RecommendationSortKey
}

export interface RecommendationFilterContext {
  windowMinutes: number
  afterMinutes: number
  limit: number
  offset: number
  name: string | null
  group: string | null
  kind: RecommendationKind | null
  severity: RecommendationSeverity | null
  dataOnly: boolean
  expand: 'never_used' | null
  hash: string
}

/** R536/R537: normalize recommendation filters and hash the exact context bound to a cursor.
 * v3 includes the requested page size and offset; the legacy v2 hash is kept only
 * to accept cursors issued by older clients and upgrade them on the next page. */
export function recommendationFilterContext(
  options: ToolRecommendationsOptions = {},
  contextMode: { legacy?: boolean } = {},
): RecommendationFilterContext {
  const windowMinutes = clampInt(options.windowMinutes, 60, 1, 1440)
  const afterMinutes = clampInt(options.afterMinutes, 60, 1, 1440)
  const rawName = typeof options.name === 'string' ? options.name.trim().slice(0, 120) : ''
  const name = rawName ? rawName.toLowerCase() : null
  const rawGroup = typeof options.group === 'string' ? options.group.trim().toLowerCase().slice(0, 80) : ''
  const group = rawGroup || null
  const kind = isKnownKind(options.kind) ? options.kind : null
  const rawSeverity = typeof options.severity === 'string' ? options.severity.trim().toLowerCase() : ''
  const severity = isKnownSeverity(rawSeverity) ? rawSeverity : null
  const dataOnly = options.dataOnly === true
  const rawExpand = typeof options.expand === 'string' ? options.expand.trim().toLowerCase() : ''
  const expand: 'never_used' | null = rawExpand === 'never_used' || kind === 'never_used' ? 'never_used' : null
  const legacy = contextMode.legacy === true
  const limit = clampInt(options.cursorLimit ?? options.limit, 25, 1, 1000)
  const offset = clampInt(options.cursorOffset ?? options.offset, 0, 0, 1_000_000)
  const hash = createHash('sha256').update(JSON.stringify({
    v: legacy ? 2 : RECOMMENDATION_CURSOR_VERSION,
    windowMinutes,
    afterMinutes,
    name,
    group,
    kind,
    severity,
    dataOnly,
    expand,
    ...(legacy ? {} : { limit, offset }),
  }), 'utf8').digest('hex')
  return { windowMinutes, afterMinutes, limit, offset, name, group, kind, severity, dataOnly, expand, hash }
}

/** R537: validate a cursor against the current request, with optional explicit page-size changes. */
export function recommendationCursorMatchesContext(
  cursor: RecommendationCursor,
  options: ToolRecommendationsOptions = {},
  allowPageSizeChange = false,
): boolean {
  if (cursor.v === 2) return cursor.filtersHash === recommendationFilterContext(options, { legacy: true }).hash
  const contextOptions = allowPageSizeChange && cursor.limit !== undefined && cursor.offset !== undefined
    ? { ...options, cursorLimit: cursor.limit, cursorOffset: cursor.offset }
    : options
  return cursor.filtersHash === recommendationFilterContext(contextOptions).hash
}

export function recommendationSortKey(
  recommendation: Pick<ToolRecommendation, 'impact' | 'severity' | 'kind' | 'subject' | 'id' | 'numbers'>,
): RecommendationSortKey {
  return [
    recommendation.impact,
    SEVERITY_ORDER[recommendation.severity] ?? 9,
    recommendationCalls(recommendation),
    KIND_ORDER[recommendation.kind] ?? 99,
    recommendation.subject,
    recommendation.id,
  ]
}

export function compareRecommendationSortKeys(a: RecommendationSortKey, b: RecommendationSortKey): number {
  if (a[0] !== b[0]) return b[0] - a[0]
  // Lower severity/kind order values rank first (high before medium/low).
  if (a[1] !== b[1]) return a[1] - b[1]
  if (a[2] !== b[2]) return b[2] - a[2]
  if (a[3] !== b[3]) return a[3] - b[3]
  const subject = a[4].localeCompare(b[4])
  if (subject !== 0) return subject
  return a[5].localeCompare(b[5])
}

export function compareRecommendations(
  a: Pick<ToolRecommendation, 'impact' | 'severity' | 'kind' | 'subject' | 'id' | 'numbers'>,
  b: Pick<ToolRecommendation, 'impact' | 'severity' | 'kind' | 'subject' | 'id' | 'numbers'>,
): number {
  return compareRecommendationSortKeys(recommendationSortKey(a), recommendationSortKey(b))
}

export function encodeRecommendationCursor(
  asOf: number,
  key: RecommendationSortKey,
  filtersHash: string,
  limit = 25,
  offset = 0,
): string {
  return Buffer.from(JSON.stringify({
    v: RECOMMENDATION_CURSOR_VERSION,
    asOf: Math.trunc(asOf),
    filtersHash,
    limit: clampInt(limit, 25, 1, 1000),
    offset: clampInt(offset, 0, 0, 1_000_000),
    key: [...key],
  }), 'utf8').toString('base64url')
}

export function parseRecommendationCursor(raw: string): { ok: true; cursor: RecommendationCursor } | { ok: false; error: string } {
  if (!/^[A-Za-z0-9_-]{8,2048}$/.test(raw)) return { ok: false, error: 'malformed_cursor' }
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<RecommendationCursor>
    if (!parsed || typeof parsed !== 'object' || (parsed.v !== RECOMMENDATION_CURSOR_VERSION && parsed.v !== 2)) return { ok: false, error: 'invalid_cursor_version' }
    if (typeof parsed.asOf !== 'number' || !Number.isSafeInteger(parsed.asOf) || parsed.asOf <= 0) return { ok: false, error: 'invalid_cursor_time' }
    if (typeof parsed.filtersHash !== 'string' || !/^[a-f0-9]{64}$/.test(parsed.filtersHash)) return { ok: false, error: 'invalid_cursor_filters' }
    if (parsed.v === RECOMMENDATION_CURSOR_VERSION) {
      if (typeof parsed.limit !== 'number' || !Number.isSafeInteger(parsed.limit) || parsed.limit < 1 || parsed.limit > 1000) return { ok: false, error: 'invalid_cursor_paging' }
      if (typeof parsed.offset !== 'number' || !Number.isSafeInteger(parsed.offset) || parsed.offset < 0 || parsed.offset > 1_000_000) return { ok: false, error: 'invalid_cursor_paging' }
    }
    if (!Array.isArray(parsed.key) || parsed.key.length !== 6) return { ok: false, error: 'invalid_cursor_key' }
    const [impact, severity, calls, kind, subject, id] = parsed.key as unknown[]
    if (
      typeof impact !== 'number' || !Number.isFinite(impact) ||
      typeof severity !== 'number' || !Number.isFinite(severity) ||
      typeof calls !== 'number' || !Number.isFinite(calls) ||
      typeof kind !== 'number' || !Number.isFinite(kind) ||
      typeof subject !== 'string' || typeof id !== 'string' ||
      subject.length > 400 || id.length > 500
    ) {
      return { ok: false, error: 'invalid_cursor_key' }
    }
    const base = { asOf: parsed.asOf, filtersHash: parsed.filtersHash, key: [impact, severity, calls, kind, subject, id] as RecommendationSortKey }
    return {
      ok: true,
      cursor: parsed.v === 2
        ? { v: 2, ...base }
        : { v: 3, ...base, limit: parsed.limit as number, offset: parsed.offset as number },
    }
  } catch {
    return { ok: false, error: 'malformed_cursor' }
  }
}

/** R533: dataOnly keeps recommendations supported by at least one real call. */
export function isDataBackedRecommendation(recommendation: Pick<ToolRecommendation, 'kind' | 'numbers'>): boolean {
  if (recommendation.kind === 'never_used') return false
  if (recommendation.kind === 'large_schema_low_usage') return recommendationCalls(recommendation) > 0
  return true
}

function isKnownSeverity(value: string): value is RecommendationSeverity {
  return value === 'high' || value === 'medium' || value === 'low'
}

function recommendationCsvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

/** R534: CSV header shared by the buffered and streamed export paths. */
export const RECOMMENDATION_CSV_HEADER = 'rank,id,kind,severity,impact,subject_type,subject,group,calls,effect_status,reason,action\n'

/** R533/R534: CSV data rows without the header, usable page by page. */
export function buildRecommendationsCsvRows(recommendations: readonly ToolRecommendation[]): string {
  if (recommendations.length === 0) return ''
  return `${recommendations.map((rec) => [
    rec.rank, rec.id, rec.kind, rec.severity, rec.impact, rec.subjectType, rec.subject, rec.group,
    recommendationCalls(rec), rec.effect.status, redactFeedbackText(rec.reason, 400), redactFeedbackText(rec.action, 400),
  ].map(recommendationCsvCell).join(',')).join('\n')}\n`
}

/** R533: recommendation list CSV with the same rank, impact and filters as the API. */
export function buildRecommendationsCsv(recommendations: readonly ToolRecommendation[]): string {
  return RECOMMENDATION_CSV_HEADER + buildRecommendationsCsvRows(recommendations)
}

export function buildToolRecommendations(
  events: readonly TraceEvent[],
  catalog: readonly ToolSchemaInfo[],
  options: ToolRecommendationsOptions = {},
): ToolRecommendationsReport {
  const rawAfter = typeof options.after === 'string' ? options.after.trim() : ''
  const parsedCursor = rawAfter ? parseRecommendationCursor(rawAfter) : null
  const cursor = parsedCursor && parsedCursor.ok ? parsedCursor.cursor : null
  const filterContext = recommendationFilterContext(options)
  // R536/R537: a cursor is bound to filters, window and (v3) page size/offset; an
  // explicit allowPageSizeChange lets a client keep its filter context and change paging.
  if (cursor && !recommendationCursorMatchesContext(cursor, options, options.allowPageSizeChange === true)) {
    throw Object.assign(new Error('INVALID_RECOMMENDATION_CURSOR_CONTEXT'), { code: 'INVALID_RECOMMENDATION_CURSOR_CONTEXT' })
  }
  const nowMs = cursor ? cursor.asOf : (options.nowMs ?? Date.now())
  const windowMinutes = filterContext.windowMinutes
  const windowMs = windowMinutes * 60_000
  const limit = clampInt(options.limit, 25, 1, 100)
  const offset = clampInt(options.offset, 0, 0, 1_000_000)
  const nameFilter = filterContext.name
  const groupFilter = filterContext.group
  const kindFilter = filterContext.kind
  const severityFilter = filterContext.severity
  const dataOnly = filterContext.dataOnly
  const expandFilter = filterContext.expand
  const expandNeverUsed = expandFilter === 'never_used'
  const afterMinutes = filterContext.afterMinutes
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
  const { rows, report } = loadAllRows(events, { nowMs, windowMinutes, afterMinutes })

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

  const recommendations: Omit<ToolRecommendation, 'effect' | 'impact' | 'rank'>[] = []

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

  // R521: the same validation error in one tool repeated in external feedback.
  const feedbackPatterns = new Map<
    string,
    { tool: string; message: string; key: string; count: number; sources: Set<string>; lastSeenAt: string }
  >()
  for (const report of options.reports ?? []) {
    for (const call of report.calls) {
      if (call.result !== 'error') continue
      const errorInfo = normalizeFeedbackError(call.error)
      if (!errorInfo || !VALIDATION_ERROR_RE.test(errorInfo.text)) continue
      const tsMs = Date.parse(call.time)
      if (!Number.isFinite(tsMs) || tsMs <= recentStartMs || tsMs > nowMs) continue
      const tool = call.tool.trim()
      if (!tool) continue
      const key = `${tool}\u0000${errorInfo.key}`
      const existing = feedbackPatterns.get(key)
      if (existing) {
        existing.count += 1
        existing.sources.add(report.source)
        if (call.time > existing.lastSeenAt) existing.lastSeenAt = call.time
      } else {
        feedbackPatterns.set(key, {
          tool,
          message: errorInfo.text,
          key: errorInfo.key,
          count: 1,
          sources: new Set([report.source]),
          lastSeenAt: call.time,
        })
      }
    }
  }
  const feedbackPatternList = [...feedbackPatterns.values()]
    .filter((pattern) => pattern.count >= RECOMMENDATION_FEEDBACK_ERROR_MIN_COUNT)
    .sort((a, b) => b.count - a.count || a.tool.localeCompare(b.tool) || a.key.localeCompare(b.key))
  for (const pattern of feedbackPatternList) {
    const sourceNames = [...pattern.sources].sort()
    recommendations.push({
      id: `feedback_error_pattern:${pattern.tool}:${pattern.key.slice(0, 80)}`,
      kind: 'feedback_error_pattern',
      severity: pattern.count >= 10 ? 'high' : 'medium',
      subjectType: 'tool',
      subject: pattern.tool,
      group: toolGroupFor(pattern.tool),
      reason: `${pattern.count} feedback calls for ${pattern.tool} failed with the same validation error in ${windowMinutes} min: ${pattern.message}`,
      numbers: {
        count: pattern.count,
        errors: pattern.count,
        sources: sourceNames.length,
        sourceNames: sourceNames.join(', '),
        message: pattern.message,
        windowMinutes,
      },
      action: `Add one valid argument example for ${pattern.tool} and check the field names callers send; this message comes from feedback sources: ${sourceNames.join(', ')}.`,
    })
  }

  // R529: osiris-lite calls (tools named osiris_*) feed development
  // recommendations for MCP-AIO itself. Derived from traces and feedback
  // reports in the same window, with a configurable per-token cost estimate.
  const osiris = buildOsirisFeedbackReadModel(events, options.reports ?? [], {
    nowMs,
    windowMinutes,
    costPerMillionTokensUsd: options.osirisCostPerMillionTokensUsd,
  })
  for (const item of osiris.recommendations) {
    recommendations.push({
      id: item.id,
      kind: item.kind,
      severity: item.severity,
      subjectType: 'tool',
      subject: item.subject,
      group: toolGroupFor(item.subject),
      reason: item.reason,
      numbers: item.numbers,
      action: item.action,
    })
  }

  // R524: open regressions are an alert with one concrete step. A task that
  // was verified before it regressed stays in the read model as an open task.
  const openRegressed = (options.tasks ?? []).filter(
    (task) => task.status === 'open' && task.regressed && task.lastRegression,
  )
  const openFromVerified = openRegressed.filter(
    (task) => (task.lastRegression?.fromStatus ?? task.regressedFrom) === 'verified',
  ).length
  for (const task of openRegressed) {
    const regression = task.lastRegression!
    const fromVerified = (regression.fromStatus ?? task.regressedFrom) === 'verified'
    const errorRate = regression.calls > 0 ? round(regression.errors / regression.calls, 3) : 0
    const p95Trigger = regression.p95Regression && regression.windowStatus !== 'WORSE'
    const trigger = p95Trigger
      ? `P95 latency rose to ${regression.p95Ms ?? 0} ms from ${regression.baselineP95Ms ?? 0} ms baseline`
      : `${regression.errors}/${regression.calls} errors`
    recommendations.push({
      id: `open_regressions:${task.subject}:${task.id}`,
      kind: 'open_regressions',
      severity: regression.windowStatus === 'WORSE' ? 'high' : 'medium',
      subjectType: task.subjectType === 'group' ? 'group' : 'tool',
      subject: task.subject,
      group: task.group,
      reason: `${task.subject} regressed after the ${regression.windowLabel ?? 'post-evidence'} window (${regression.windowStatus}): ${trigger}${fromVerified ? ' after verification' : ''}.`,
      numbers: {
        open: openRegressed.length,
        verified: openFromVerified,
        calls: regression.calls,
        errors: regression.errors,
        errorRate,
        p95Ms: regression.p95Ms,
        baselineP95Ms: regression.baselineP95Ms,
        windowLabel: regression.windowLabel,
        windowStatus: regression.windowStatus,
        taskId: task.id,
        measurementId: regression.measurementId,
      },
      action: `Open ${regression.link}, compare the regression window with the baseline, fix the new error, and resolve the task with fresh evidence.`,
    })
  }

  const recommendationsWithEffect: ToolRecommendation[] = recommendations.map((recommendation) => ({
    ...recommendation,
    impact: recommendationImpact(recommendation),
    rank: 0,
    effect: recommendationEffect(recommendation, events, options.reports ?? [], windowMinutes, afterMinutes),
  }))

  const filtered = recommendationsWithEffect.filter((recommendation) => {
    if (nameFilter && !recommendation.subject.toLowerCase().includes(nameFilter) && !recommendation.group.toLowerCase().includes(nameFilter)) {
      return false
    }
    if (groupFilter && recommendation.group.toLowerCase() !== groupFilter) return false
    if (kindFilter && recommendation.kind !== kindFilter) return false
    if (severityFilter && recommendation.severity !== severityFilter) return false
    if (dataOnly && !isDataBackedRecommendation(recommendation)) return false
    return true
  })
  const neverUsedAll = filtered.filter((recommendation) => recommendation.kind === 'never_used')
  const visible = expandNeverUsed ? filtered : filtered.filter((recommendation) => recommendation.kind !== 'never_used')
  visible.sort(compareRecommendations)
  visible.forEach((recommendation, index) => { recommendation.rank = index + 1 })

  const byKind = Object.fromEntries(RECOMMENDATION_KINDS.map((kind) => [kind, 0])) as Record<RecommendationKind, number>
  const byEffect = Object.fromEntries(EFFECT_STATUSES.map((status) => [status, 0])) as Record<EffectStatus, number>
  for (const recommendation of filtered) byKind[recommendation.kind] += 1
  for (const recommendation of visible) byEffect[recommendation.effect.status] += 1
  const neverUsedGroups: Record<string, number> = {}
  for (const recommendation of neverUsedAll) {
    neverUsedGroups[recommendation.group] = (neverUsedGroups[recommendation.group] ?? 0) + 1
  }
  const neverUsedSummary: NeverUsedSummary = {
    count: neverUsedAll.length,
    groups: Object.fromEntries(Object.entries(neverUsedGroups).sort(([a], [b]) => a.localeCompare(b))),
    ...(expandNeverUsed ? { tools: neverUsedAll.map((recommendation) => recommendation.subject).sort() } : {}),
  }
  const groupMap = new Map<string, RecommendationGroupSummary>()
  for (const recommendation of visible) {
    const row = groupMap.get(recommendation.group) ?? {
      rank: 0, group: recommendation.group, total: 0, high: 0, medium: 0, low: 0, impact: 0, calls: 0, byKind: {},
    }
    row.total += 1
    row[recommendation.severity] += 1
    row.impact = Math.max(row.impact, recommendation.impact)
    row.calls += recommendationCalls(recommendation)
    row.byKind[recommendation.kind] = (row.byKind[recommendation.kind] ?? 0) + 1
    groupMap.set(recommendation.group, row)
  }
  const groups = [...groupMap.values()].sort((a, b) =>
    b.impact - a.impact || b.total - a.total || a.group.localeCompare(b.group),
  )
  groups.forEach((group, index) => { group.rank = index + 1 })
  const total = visible.length
  // R535: cursor paging walks rows strictly after the cursor key in the frozen snapshot.
  let cursorOffset = 0
  let cursorStart = 0
  let remaining = visible
  if (cursor) {
    const firstAfter = visible.findIndex((recommendation) => compareRecommendationSortKeys(recommendationSortKey(recommendation), cursor.key) > 0)
    cursorOffset = firstAfter === -1 ? total : firstAfter
    cursorStart = cursorOffset
    remaining = firstAfter === -1 ? [] : visible.slice(firstAfter)
  }
  const pageStart = cursor ? 0 : offset
  const consumed = cursor ? cursorStart + pageStart : offset
  const paged = remaining.slice(pageStart, pageStart + limit)
  const nextOffset = consumed + paged.length < total ? consumed + paged.length : null
  const lastPaged = paged[paged.length - 1]
  const nextCursor = nextOffset !== null && lastPaged
    ? encodeRecommendationCursor(nowMs, recommendationSortKey(lastPaged), filterContext.hash, filterContext.limit, filterContext.offset)
    : null

  return {
    format: TOOL_RECOMMENDATIONS_FORMAT,
    generatedAt: new Date(nowMs).toISOString(),
    window: {
      minutes: windowMinutes,
      startAt: new Date(recentStartMs).toISOString(),
      endAt: new Date(nowMs).toISOString(),
    },
    filters: { name: nameFilter, group: groupFilter, kind: kindFilter, dataOnly, severity: severityFilter, expand: expandFilter, after: cursor ? rawAfter : null },
    paging: {
      limit,
      offset: consumed,
      total,
      returned: paged.length,
      hasMore: nextOffset !== null,
      nextOffset,
      nextCursor,
      after: cursor ? rawAfter : null,
    },
    effectWindow: { windowMinutes, afterMinutes },
    summary: {
      total,
      high: visible.filter((item) => item.severity === 'high').length,
      medium: visible.filter((item) => item.severity === 'medium').length,
      low: visible.filter((item) => item.severity === 'low').length,
      byKind,
      byEffect,
      neverUsed: neverUsedSummary,
      groups,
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
    if (row.costUsd !== undefined) {
      if (typeof row.costUsd !== 'number' || !Number.isFinite(row.costUsd) || row.costUsd < 0 || row.costUsd > 1000) {
        return { ok: false, status: 400, code: 'FEEDBACK_INVALID', message: `calls[${index}].costUsd must be 0-1000.` }
      }
      call.costUsd = Math.round(row.costUsd * 1_000_000) / 1_000_000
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
    const toolCounts = new Map<string, { calls: number; errors: number }>()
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
        const toolStats = toolCounts.get(call.tool) ?? { calls: 0, errors: 0 }
        toolStats.calls += 1
        if (call.result === 'ok') okCalls += 1
        else toolStats.errors += 1
        toolCounts.set(call.tool, toolStats)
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
    const worstTools: FeedbackWorstTool[] = [...toolCounts.entries()]
      .filter(([, stats]) => stats.errors > 0)
      .map(([tool, stats]) => ({
        tool,
        errors: stats.errors,
        calls: stats.calls,
        errorRate: stats.calls > 0 ? round(stats.errors / stats.calls, 3) : 0,
      }))
      .sort((a, b) => b.errors - a.errors || b.errorRate - a.errorRate || a.tool.localeCompare(b.tool))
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
      worstTools,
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

export function normalizeFeedbackError(value: string | undefined): { key: string; text: string } | null {
  if (typeof value !== 'string') return null
  const text = redactFeedbackText(value, 500).replace(/\s+/g, ' ').trim()
  if (!text) return null
  return { key: text.toLowerCase(), text }
}

function feedbackWindowBounds(nowMs: number, windowMinutes: number | null | undefined): {
  window: FeedbackInsightsWindow
  startMs: number | null
} {
  if (windowMinutes === null || windowMinutes === undefined) {
    return { window: { minutes: null, startAt: null, endAt: new Date(nowMs).toISOString() }, startMs: null }
  }
  const minutes = clampInt(windowMinutes, 60, 1, 1440)
  const startMs = nowMs - minutes * 60_000
  return {
    window: { minutes, startAt: new Date(startMs).toISOString(), endAt: new Date(nowMs).toISOString() },
    startMs,
  }
}

/** R521: feedback aggregates built from stored reports, separate from trace metrics. */
export function buildFeedbackInsights(
  reports: readonly ObservabilityFeedbackReport[],
  events: readonly TraceEvent[] = [],
  options: FeedbackInsightsOptions = {},
): FeedbackInsights {
  const nowMs = options.nowMs ?? Date.now()
  const { window: windowInfo, startMs } = feedbackWindowBounds(nowMs, options.windowMinutes)
  const topLimit = clampInt(options.topLimit, 10, 1, 100)
  const effectWindowMinutes = clampInt(options.windowMinutes ?? 60, 60, 1, 1440)
  const afterMinutes = clampInt(options.afterMinutes, 60, 1, 1440)

  const localErrorTools = new Set<string>()
  for (const event of events) {
    if (event.kind !== 'tool') continue
    if (event.status !== 'error' && event.meta?.failure !== true) continue
    const tool = event.tool?.trim()
    if (!tool) continue
    if (startMs !== null) {
      const tsMs = Date.parse(event.ts)
      if (!Number.isFinite(tsMs) || tsMs < startMs) continue
    }
    localErrorTools.add(tool)
  }

  const toolStats = new Map<
    string,
    { calls: number; errors: number; sources: Set<string>; lastErrorAt: string | null }
  >()
  const messageStats = new Map<
    string,
    { message: string; count: number; tools: Set<string>; sources: Set<string>; lastSeenAt: string }
  >()
  const patternStats = new Map<
    string,
    { tool: string; key: string; message: string; count: number; sources: Set<string>; lastSeenAt: string }
  >()
  for (const report of reports) {
    for (const call of report.calls) {
      const tsMs = Date.parse(call.time)
      if (!Number.isFinite(tsMs)) continue
      if (startMs !== null && tsMs < startMs) continue
      const tool = call.tool.trim()
      if (!tool) continue
      const stat = toolStats.get(tool) ?? { calls: 0, errors: 0, sources: new Set<string>(), lastErrorAt: null }
      stat.calls += 1
      if (call.result === 'error') {
        stat.errors += 1
        stat.sources.add(report.source)
        if (!stat.lastErrorAt || call.time > stat.lastErrorAt) stat.lastErrorAt = call.time
        const errorInfo = normalizeFeedbackError(call.error)
        if (errorInfo) {
          const patternKey = `${tool}\u0000${errorInfo.key}`
          const patternExisting = patternStats.get(patternKey)
          if (patternExisting) {
            patternExisting.count += 1
            patternExisting.sources.add(report.source)
            if (call.time > patternExisting.lastSeenAt) patternExisting.lastSeenAt = call.time
          } else {
            patternStats.set(patternKey, {
              tool,
              key: errorInfo.key,
              message: errorInfo.text,
              count: 1,
              sources: new Set([report.source]),
              lastSeenAt: call.time,
            })
          }
          const existing = messageStats.get(errorInfo.key)
          if (existing) {
            existing.count += 1
            existing.tools.add(tool)
            existing.sources.add(report.source)
            if (call.time > existing.lastSeenAt) existing.lastSeenAt = call.time
          } else {
            messageStats.set(errorInfo.key, {
              message: errorInfo.text,
              count: 1,
              tools: new Set([tool]),
              sources: new Set([report.source]),
              lastSeenAt: call.time,
            })
          }
        }
      }
      toolStats.set(tool, stat)
    }
  }

  const topErrorTools: FeedbackErrorToolStat[] = [...toolStats.entries()]
    .filter(([, stat]) => stat.errors > 0)
    .map(([tool, stat]) => ({
      tool,
      group: toolGroupFor(tool),
      errors: stat.errors,
      calls: stat.calls,
      errorRate: stat.calls > 0 ? round(stat.errors / stat.calls, 3) : 0,
      sources: [...stat.sources].sort(),
      lastErrorAt: stat.lastErrorAt,
      effect: measureFeedbackEffect(reports, {
        tool,
        windowMinutes: effectWindowMinutes,
        afterMinutes,
      }),
    }))
    .sort((a, b) => b.errors - a.errors || b.errorRate - a.errorRate || a.tool.localeCompare(b.tool))
    .slice(0, topLimit)

  const topErrorMessages: FeedbackErrorMessageStat[] = [...messageStats.entries()]
    .map(([messageKey, stat]) => ({
      message: stat.message,
      count: stat.count,
      tools: [...stat.tools].sort(),
      sources: [...stat.sources].sort(),
      lastSeenAt: stat.lastSeenAt,
      effect: measureFeedbackEffect(reports, {
        errorPredicate: (call) => normalizeFeedbackError(call.error)?.key === messageKey,
        windowMinutes: effectWindowMinutes,
        afterMinutes,
      }),
    }))
    .sort((a, b) => b.count - a.count || a.message.localeCompare(b.message))
    .slice(0, topLimit)

  const errorPatterns: FeedbackErrorPatternStat[] = [...patternStats.values()]
    .map((stat) => ({
      tool: stat.tool,
      group: toolGroupFor(stat.tool),
      message: stat.message,
      count: stat.count,
      sources: [...stat.sources].sort(),
      lastSeenAt: stat.lastSeenAt,
      effect: measureFeedbackEffect(reports, {
        tool: stat.tool,
        errorPredicate: (call) => normalizeFeedbackError(call.error)?.key === stat.key,
        windowMinutes: effectWindowMinutes,
        afterMinutes,
      }),
    }))
    .sort((a, b) => b.count - a.count || a.tool.localeCompare(b.tool) || a.message.localeCompare(b.message))
    .slice(0, 100)

  const feedbackOnlyErrorTools: FeedbackOnlyErrorToolStat[] = [...toolStats.entries()]
    .filter(([tool, stat]) => stat.errors > 0 && !localErrorTools.has(tool))
    .map(([tool, stat]) => ({
      tool,
      group: toolGroupFor(tool),
      errors: stat.errors,
      calls: stat.calls,
      errorRate: stat.calls > 0 ? round(stat.errors / stat.calls, 3) : 0,
      sources: [...stat.sources].sort(),
      lastErrorAt: stat.lastErrorAt,
      localErrors: 0 as const,
    }))
    .sort((a, b) => b.errors - a.errors || b.errorRate - a.errorRate || a.tool.localeCompare(b.tool))
    .slice(0, topLimit)

  return {
    window: windowInfo,
    effectWindow: { windowMinutes: effectWindowMinutes, afterMinutes },
    topErrorTools,
    topErrorMessages,
    errorPatterns,
    feedbackOnlyErrorTools,
  }
}

export function buildFeedbackReadModel(
  reports: readonly ObservabilityFeedbackReport[],
  events: readonly TraceEvent[] = [],
  options: FeedbackInsightsOptions = {},
): FeedbackReadModel {
  const nowMs = options.nowMs ?? Date.now()
  return {
    ...buildFeedbackSummary(reports, nowMs),
    ...buildFeedbackInsights(reports, events, { ...options, nowMs }),
  }
}

/** R521: owner-scoped list of saved feedback reports with filters and paging. */
export function listFeedbackReports(
  reports: readonly ObservabilityFeedbackReport[],
  options: FeedbackReportListOptions = {},
): FeedbackReportList {
  const nowMs = options.nowMs ?? Date.now()
  const rawSource = typeof options.source === 'string' ? options.source.trim() : ''
  const sourceFilter = rawSource ? rawSource.toLowerCase() : null
  const rawResult = typeof options.result === 'string' ? options.result.trim().toLowerCase() : ''
  const resultFilter: 'ok' | 'error' | null = rawResult === 'ok' || rawResult === 'error' ? rawResult : null
  const rawTool = typeof options.tool === 'string' ? options.tool.trim() : ''
  const toolFilter = rawTool ? rawTool.toLowerCase() : null
  const hasWindow = options.windowMinutes !== null && options.windowMinutes !== undefined
  const windowMinutes = hasWindow ? clampInt(options.windowMinutes, 60, 1, 1440) : null
  const { window: windowInfo, startMs } = feedbackWindowBounds(nowMs, windowMinutes)
  const limit = clampInt(options.limit, 25, 1, 100)
  const offset = clampInt(options.offset, 0, 0, 1_000_000)
  const hasCallFilter = resultFilter !== null || toolFilter !== null || startMs !== null

  const rows: FeedbackReportRow[] = []
  for (const report of reports) {
    if (sourceFilter && report.source.toLowerCase() !== sourceFilter) continue
    const matched = hasCallFilter
      ? report.calls.filter((call) => {
          if (resultFilter && call.result !== resultFilter) return false
          if (toolFilter && !call.tool.toLowerCase().includes(toolFilter)) return false
          if (startMs !== null) {
            const tsMs = Date.parse(call.time)
            if (!Number.isFinite(tsMs) || tsMs < startMs) return false
          }
          return true
        })
      : report.calls
    if (hasCallFilter && matched.length === 0) continue
    const matchedTools = new Set<string>()
    let matchedOk = 0
    let matchedError = 0
    let lastCallAt: string | null = null
    for (const call of matched) {
      matchedTools.add(call.tool)
      if (call.result === 'ok') matchedOk += 1
      else matchedError += 1
      if (!lastCallAt || call.time > lastCallAt) lastCallAt = call.time
    }
    rows.push({
      id: report.id,
      source: report.source,
      receivedAt: report.receivedAt,
      calls: report.calls.length,
      matchedCalls: matched.length,
      okCalls: matchedOk,
      errorCalls: matchedError,
      tools: [...matchedTools].sort(),
      lastCallAt,
    })
  }
  rows.sort((a, b) => {
    const aMs = Date.parse(a.receivedAt)
    const bMs = Date.parse(b.receivedAt)
    const received = (Number.isFinite(bMs) ? bMs : 0) - (Number.isFinite(aMs) ? aMs : 0)
    if (received !== 0) return received
    return a.id.localeCompare(b.id)
  })
  const total = rows.length
  const paged = rows.slice(offset, offset + limit)
  const nextOffset = offset + paged.length < total ? offset + paged.length : null
  return {
    generatedAt: new Date(nowMs).toISOString(),
    filters: {
      source: sourceFilter,
      windowMinutes,
      result: resultFilter,
      tool: toolFilter,
    },
    window: windowInfo,
    paging: {
      limit,
      offset,
      total,
      returned: paged.length,
      hasMore: nextOffset !== null,
      nextOffset,
    },
    reports: paged,
  }
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export interface ToolObservabilityCsvEffectRow {
  id: string
  scope: string
  kind: string
  subject: string
  status: string
  baselineAt: string | null
  windowMinutes: number
  afterMinutes: number
  beforeCalls: number
  beforeErrors: number
  beforeErrorRate: number
  beforeP95Ms: number
  afterCalls: number
  afterErrors: number
  afterErrorRate: number
  afterP95Ms: number
}

export interface ToolObservabilityCsvTaskRow {
  id: string
  recommendationId: string
  kind: string
  subject: string
  status: string
  createdAt: string
  updatedAt: string
  ageMinutes: number
  evidenceCommit: string
  evidenceSha: string
  evidenceDescription: string
  verified?: boolean
}

export interface ToolObservabilityCsvVerifiedRow {
  taskId: string
  recommendationId: string
  subject: string
  kind: string
  verifiedAt: string
  measurementId: string
  link: string
  windowLabel: string
  calls: number
  errors: number
  baselineCalls: number
  baselineErrors: number
  reductionPct: number
}

export interface ToolObservabilityCsvRegressionSummaryRow {
  open: number
  verified: number
  fromResolved: number
  oldestTaskId: string
  oldestSubject: string
  oldestAt: string
  worstTaskId: string
  worstSubject: string
  worstErrorRate: number
  worstErrors: number
  worstCalls: number
  triggerCounts?: Record<string, number>
  queue?: Record<string, number>
}

export interface ToolObservabilityCsvTaskSummary {
  status: string
  count: number
}

export interface ToolObservabilityCsvRegressionRow {
  taskId: string
  recommendationId: string
  subject: string
  reason: string
  at: string
  actor: string
  measurementId: string
  trigger?: string
  triggers?: string
  surfaceDigest?: string
  surfaceChanged?: boolean | string
  windowLabel: string
  windowStatus: string
  calls: number
  errors: number
  patternErrors: number | string
  patternRecurrence: boolean
  link: string
  detail: string
  fromStatus?: string
}

export interface ToolObservabilityCsvFeedback {
  sources?: readonly FeedbackSourceQuality[]
  topErrorTools?: readonly FeedbackErrorToolStat[]
  topErrorMessages?: readonly FeedbackErrorMessageStat[]
  feedbackOnlyErrorTools?: readonly FeedbackOnlyErrorToolStat[]
  effects?: readonly ToolObservabilityCsvEffectRow[]
  tasks?: readonly ToolObservabilityCsvTaskRow[]
  taskSummary?: readonly ToolObservabilityCsvTaskSummary[]
  regressions?: readonly ToolObservabilityCsvRegressionRow[]
  verified?: readonly ToolObservabilityCsvVerifiedRow[]
  regressionSummary?: ToolObservabilityCsvRegressionSummaryRow | null
}

export function buildToolObservabilityCsv(
  report: ToolObservabilityReport,
  feedback?: ToolObservabilityCsvFeedback,
): string {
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
  const hasFeedbackSections = Boolean(
    feedback &&
      (feedback.sources !== undefined ||
        feedback.topErrorTools !== undefined ||
        feedback.topErrorMessages !== undefined ||
        feedback.feedbackOnlyErrorTools !== undefined),
  )
  if (feedback && hasFeedbackSections) {
    lines.push('', '[feedback_sources]')
    lines.push(['source', 'quality', 'reports', 'calls', 'ok_calls', 'error_calls', 'success_rate', 'error_rate', 'tools', 'worst_tools', 'last_received_at'].join(','))
    for (const source of feedback.sources ?? []) {
      lines.push(
        [
          source.source,
          source.quality,
          source.reports,
          source.calls,
          source.okCalls,
          source.errorCalls,
          source.successRate,
          source.errorRate,
          source.tools,
          source.worstTools.map((worst) => `${worst.tool}:${worst.errors}`).join('|'),
          source.lastReceivedAt,
        ]
          .map(csvCell)
          .join(','),
      )
    }
    lines.push('', '[feedback_top_error_tools]')
    lines.push(['tool', 'group', 'errors', 'calls', 'error_rate', 'sources', 'last_error_at'].join(','))
    for (const row of feedback.topErrorTools ?? []) {
      lines.push(
        [row.tool, row.group, row.errors, row.calls, row.errorRate, row.sources.join('|'), row.lastErrorAt]
          .map(csvCell)
          .join(','),
      )
    }
    lines.push('', '[feedback_top_error_messages]')
    lines.push(['message', 'count', 'tools', 'sources', 'last_seen_at'].join(','))
    for (const row of feedback.topErrorMessages ?? []) {
      lines.push(
        [row.message, row.count, row.tools.join('|'), row.sources.join('|'), row.lastSeenAt]
          .map(csvCell)
          .join(','),
      )
    }
    lines.push('', '[feedback_only_error_tools]')
    lines.push(['tool', 'group', 'errors', 'calls', 'error_rate', 'sources', 'last_error_at'].join(','))
    for (const row of feedback.feedbackOnlyErrorTools ?? []) {
      lines.push(
        [row.tool, row.group, row.errors, row.calls, row.errorRate, row.sources.join('|'), row.lastErrorAt]
                  .map(csvCell)
        .join(','),
      )
    }
  }
  if (feedback?.effects) {
    lines.push('', '[effects]')
    lines.push([
      'id',
      'scope',
      'kind',
      'subject',
      'status',
      'baseline_at',
      'window_minutes',
      'after_minutes',
      'before_calls',
      'before_errors',
      'before_error_rate',
      'before_p95_ms',
      'after_calls',
      'after_errors',
      'after_error_rate',
      'after_p95_ms',
    ].join(','))
    for (const row of feedback.effects) {
      lines.push(
        [
          row.id,
          row.scope,
          row.kind,
          row.subject,
          row.status,
          row.baselineAt,
          row.windowMinutes,
          row.afterMinutes,
          row.beforeCalls,
          row.beforeErrors,
          row.beforeErrorRate,
          row.beforeP95Ms,
          row.afterCalls,
          row.afterErrors,
          row.afterErrorRate,
          row.afterP95Ms,
        ]
          .map(csvCell)
          .join(','),
      )
    }
  }
  if (feedback?.tasks) {
    lines.push('', '[task_summary]')
    lines.push(['status', 'count'].join(','))
    const summary = feedback.taskSummary ?? (['open', 'accepted', 'resolved', 'verified', 'dismissed'] as const).map((status) => ({
      status,
      count: feedback.tasks!.filter((task) => task.status === status).length,
    }))
    for (const row of summary) {
      lines.push([row.status, row.count].map(csvCell).join(','))
    }
    lines.push('', '[tasks]')
    lines.push([
      'id',
      'recommendation_id',
      'kind',
      'subject',
      'status',
      'created_at',
      'updated_at',
      'age_minutes',
      'evidence_commit',
      'evidence_sha',
      'evidence_description',
      'verified',
    ].join(','))
    for (const row of feedback.tasks) {
      lines.push(
        [
          row.id,
          row.recommendationId,
          row.kind,
          row.subject,
          row.status,
          row.createdAt,
          row.updatedAt,
          row.ageMinutes,
          row.evidenceCommit,
          row.evidenceSha,
          row.evidenceDescription,
          row.verified === true,
        ]
          .map(csvCell)
          .join(','),
      )
    }
  }
  if (feedback?.regressions) {
    lines.push('', '[regressions]')
    lines.push([
      'task_id',
      'recommendation_id',
      'subject',
      'reason',
      'at',
      'actor',
      'measurement_id',
      'window_label',
      'window_status',
      'calls',
      'errors',
      'pattern_errors',
      'pattern_recurrence',
      'link',
      'detail',
      'from_status',
      'trigger',
      'triggers',
      'surface_digest',
      'surface_changed',
    ].join(','))
    for (const row of feedback.regressions) {
      lines.push(
        [
          row.taskId,
          row.recommendationId,
          row.subject,
          row.reason,
          row.at,
          row.actor,
          row.measurementId,
          row.windowLabel,
          row.windowStatus,
          row.calls,
          row.errors,
          row.patternErrors,
          row.patternRecurrence,
          row.link,
          row.detail,
          row.fromStatus ?? '',
          row.trigger ?? 'error_rate',
          row.triggers ?? row.trigger ?? 'error_rate',
          row.surfaceDigest ?? '',
          row.surfaceChanged ?? '',
        ]
          .map(csvCell)
          .join(','),
      )
    }
  }
  if (feedback?.regressionSummary) {
    lines.push('', '[regression_summary]')
    lines.push(['metric', 'value'].join(','))
    const summary = feedback.regressionSummary
    for (const [key, value] of [
      ['open', summary.open],
      ['verified', summary.verified],
      ['from_resolved', summary.fromResolved],
      ['oldest_task_id', summary.oldestTaskId],
      ['oldest_subject', summary.oldestSubject],
      ['oldest_at', summary.oldestAt],
      ['worst_task_id', summary.worstTaskId],
      ['worst_subject', summary.worstSubject],
      ['worst_error_rate', summary.worstErrorRate],
      ['worst_errors', summary.worstErrors],
      ['worst_calls', summary.worstCalls],
      ['trigger_error_rate', summary.triggerCounts?.error_rate ?? 0],
      ['trigger_pattern_recurrence', summary.triggerCounts?.pattern_recurrence ?? 0],
      ['trigger_p95_latency', summary.triggerCounts?.p95_latency ?? 0],
      ['queue_unassigned', summary.queue?.unassigned ?? 0],
      ['queue_acknowledged', summary.queue?.acknowledged ?? 0],
      ['queue_snoozed', summary.queue?.snoozed ?? 0],
      ['queue_sla_at_risk', summary.queue?.slaAtRisk ?? 0],
      ['queue_sla_breached', summary.queue?.slaBreached ?? 0],
    ] as const) {
      lines.push([key, value].map(csvCell).join(','))
    }
  }
  if (feedback?.verified) {
    lines.push('', '[verified]')
    lines.push([
      'task_id',
      'recommendation_id',
      'subject',
      'kind',
      'verified_at',
      'measurement_id',
      'link',
      'window_label',
      'calls',
      'errors',
      'baseline_calls',
      'baseline_errors',
      'reduction_pct',
    ].join(','))
    for (const row of feedback.verified) {
      lines.push(
        [
          row.taskId,
          row.recommendationId,
          row.subject,
          row.kind,
          row.verifiedAt,
          row.measurementId,
          row.link,
          row.windowLabel,
          row.calls,
          row.errors,
          row.baselineCalls,
          row.baselineErrors,
          row.reductionPct,
        ]
          .map(csvCell)
          .join(','),
      )
    }
  }
  return `${lines.join('\n')}\n`
}
