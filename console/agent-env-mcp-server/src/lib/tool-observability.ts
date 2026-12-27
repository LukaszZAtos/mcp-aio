/**
 * R519: tool behaviour read model and per-tool anomaly alerts.
 *
 * Reads the trace events the console already stores (TraceStore) and builds one
 * paged, sorted, filtered view per tool. It adds no store and no new metric
 * pipeline: the counters, percentiles, payload sizes and window trend come from
 * the same TraceEvent rows as trace-anomaly, and tool alerts come from the
 * existing analyzeTraceAnomalies() engine.
 *
 * Pure function, zero external dependencies.
 */
import type { TraceEvent } from '../store/traces.js'
import { TOOL_GROUPS } from '../tools/env.js'
import { analyzeTraceAnomalies, type TraceAnomalyFinding } from './trace-anomaly.js'
import { measureTraceEffect, type EffectMeasurement } from './observability-effect.js'

export const TOOL_OBSERVABILITY_FORMAT = 'mcp-aio-tool-observability-v1' as const

export const TOOL_OBSERVABILITY_SORT_KEYS = [
  'tool',
  'calls',
  'errors',
  'errorRate',
  'p50Ms',
  'p95Ms',
  'p99Ms',
  'avgPayloadBytes',
  'maxPayloadBytes',
  'lastCallAt',
] as const

export type ToolObservabilitySortKey = (typeof TOOL_OBSERVABILITY_SORT_KEYS)[number]
export type ToolObservabilityOrder = 'asc' | 'desc'

export interface ToolWindowTrend {
  /** Calls in the previous window of the same length. */
  previousCalls: number
  /** Percent change vs the previous window; null when the previous window had no calls. */
  callsDeltaPct: number | null
  /** Percentage-point change in error rate; null when the previous window had no calls. */
  errorRateDeltaPts: number | null
  /** Percent change of P95 latency; null when the previous window had no calls. */
  p95DeltaPct: number | null
  /** Percent change of average payload bytes; null when the previous window had no calls. */
  avgPayloadDeltaPct: number | null
}

export interface ToolObservabilityRow {
  tool: string
  group: string
  calls: number
  errors: number
  errorRate: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  avgPayloadBytes: number
  maxPayloadBytes: number
  lastCallAt: string
  trend: ToolWindowTrend
  alerts: TraceAnomalyFinding[]
  effect: EffectMeasurement
}

export interface ToolObservabilityReport {
  format: typeof TOOL_OBSERVABILITY_FORMAT
  generatedAt: string
  window: {
    minutes: number
    startAt: string
    endAt: string
    previousStartAt: string
    previousEndAt: string
  }
  filters: {
    name: string | null
    group: string | null
  }
  facets: {
    groups: string[]
  }
  sort: {
    by: ToolObservabilitySortKey
    order: ToolObservabilityOrder
  }
  paging: {
    limit: number
    offset: number
    total: number
    returned: number
    hasMore: boolean
    nextOffset: number | null
  }
  effectWindow: { windowMinutes: number; afterMinutes: number }
  summary: {
    tools: number
    calls: number
    errors: number
    errorRate: number
    alerts: number
    highAlerts: number
  }
  alerts: TraceAnomalyFinding[]
  tools: ToolObservabilityRow[]
}

export interface ToolObservabilityOptions {
  nowMs?: number
  windowMinutes?: number
  name?: string | null
  group?: string | null
  sort?: string | null
  order?: string | null
  limit?: number
  offset?: number
  afterMinutes?: number
}

const TOOL_GROUP_MAP = new Map<string, string>()
for (const entry of TOOL_GROUPS) {
  for (const tool of entry.tools) TOOL_GROUP_MAP.set(tool, entry.group)
}

export function toolGroupFor(tool: string): string {
  return TOOL_GROUP_MAP.get(tool) ?? 'other'
}

const SORT_DEFAULT_ORDER: Readonly<Record<ToolObservabilitySortKey, ToolObservabilityOrder>> = {
  tool: 'asc',
  calls: 'desc',
  errors: 'desc',
  errorRate: 'desc',
  p50Ms: 'desc',
  p95Ms: 'desc',
  p99Ms: 'desc',
  avgPayloadBytes: 'desc',
  maxPayloadBytes: 'desc',
  lastCallAt: 'desc',
}

const KNOWN_SORTS = new Set<string>(TOOL_OBSERVABILITY_SORT_KEYS)

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : Number.parseInt(String(raw ?? ''), 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(min, Math.min(max, Math.round(parsed)))
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round(sorted[idx] ?? 0)
}

function failureOf(event: TraceEvent): boolean {
  return event.status === 'error' || event.meta?.failure === true
}

/** R8d byte size when present; outputChars when outputBytes is missing; result tokens as a last estimate. */
function payloadBytesOf(event: TraceEvent): number {
  if (typeof event.outputBytes === 'number' && Number.isFinite(event.outputBytes) && event.outputBytes >= 0) {
    return Math.round(event.outputBytes)
  }
  if (typeof event.outputChars === 'number' && Number.isFinite(event.outputChars) && event.outputChars >= 0) {
    return Math.round(event.outputChars)
  }
  if (typeof event.resultTokens === 'number' && Number.isFinite(event.resultTokens) && event.resultTokens >= 0) {
    return Math.round(event.resultTokens * 4)
  }
  return 0
}

function pctChange(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return round1(((current - previous) / previous) * 100)
}

interface Bucket {
  events: TraceEvent[]
  calls: number
  errors: number
  durations: number[]
  payloads: number[]
  lastCallMs: number
  lastCallAt: string
}

function emptyBucket(): Bucket {
  return { events: [], calls: 0, errors: 0, durations: [], payloads: [], lastCallMs: Number.NEGATIVE_INFINITY, lastCallAt: '' }
}

function addToBucket(bucket: Bucket, event: TraceEvent): void {
  bucket.events.push(event)
  bucket.calls += 1
  if (failureOf(event)) bucket.errors += 1
  if (typeof event.durationMs === 'number' && Number.isFinite(event.durationMs) && event.durationMs >= 0) {
    bucket.durations.push(event.durationMs)
  }
  bucket.payloads.push(payloadBytesOf(event))
  const tsMs = Date.parse(event.ts)
  if (tsMs >= bucket.lastCallMs) {
    bucket.lastCallMs = tsMs
    bucket.lastCallAt = event.ts
  }
}

function summarizeBucket(bucket: Bucket) {
  const errorRate = bucket.calls > 0 ? Number((bucket.errors / bucket.calls).toFixed(3)) : 0
  const p50Ms = percentile(bucket.durations, 50)
  const p95Ms = percentile(bucket.durations, 95)
  const p99Ms = percentile(bucket.durations, 99)
  const payloadSum = bucket.payloads.reduce((sum, value) => sum + value, 0)
  const avgPayloadBytes = bucket.calls > 0 ? Math.round(payloadSum / bucket.calls) : 0
  const maxPayloadBytes = bucket.payloads.length > 0 ? Math.max(...bucket.payloads) : 0
  return { errorRate, p50Ms, p95Ms, p99Ms, avgPayloadBytes, maxPayloadBytes }
}

export function buildToolObservability(
  events: readonly TraceEvent[],
  options: ToolObservabilityOptions = {},
): ToolObservabilityReport {
  const nowMs = options.nowMs ?? Date.now()
  const windowMinutes = clampInt(options.windowMinutes, 60, 1, 1440)
  const windowMs = windowMinutes * 60_000
  const limit = clampInt(options.limit, 25, 1, 100)
  const offset = clampInt(options.offset, 0, 0, 1_000_000)
  const rawName = typeof options.name === 'string' ? options.name.trim().slice(0, 120) : ''
  const nameFilter = rawName ? rawName.toLowerCase() : null
  const rawGroup = typeof options.group === 'string' ? options.group.trim().toLowerCase().slice(0, 80) : ''
  const groupFilter = rawGroup || null
  const rawSort = typeof options.sort === 'string' ? options.sort.trim() : ''
  const sortBy: ToolObservabilitySortKey = KNOWN_SORTS.has(rawSort) ? (rawSort as ToolObservabilitySortKey) : 'calls'
  const order: ToolObservabilityOrder =
    options.order === 'asc' || options.order === 'desc' ? options.order : SORT_DEFAULT_ORDER[sortBy]

  const afterMinutes = clampInt(options.afterMinutes, 60, 1, 1440)
  const recentStartMs = nowMs - windowMs
  const previousStartMs = nowMs - 2 * windowMs
  const recentByTool = new Map<string, Bucket>()
  const previousByTool = new Map<string, Bucket>()
  const allEventsByTool = new Map<string, TraceEvent[]>()

  for (const event of events) {
    if (event.kind !== 'tool') continue
    const tool = event.tool?.trim()
    if (!tool) continue
    const allList = allEventsByTool.get(tool) ?? []
    allList.push(event)
    allEventsByTool.set(tool, allList)
    const tsMs = Date.parse(event.ts)
    if (!Number.isFinite(tsMs) || tsMs > nowMs) continue
    if (tsMs > recentStartMs) {
      const bucket = recentByTool.get(tool) ?? emptyBucket()
      addToBucket(bucket, event)
      recentByTool.set(tool, bucket)
    } else if (tsMs > previousStartMs) {
      const bucket = previousByTool.get(tool) ?? emptyBucket()
      addToBucket(bucket, event)
      previousByTool.set(tool, bucket)
    }
  }

  // Tool alerts come from the existing trace-anomaly engine over the same
  // owner-scoped events. Per-tool findings only; token-level findings stay in
  // /api/operator/anomalies.
  const anomalyReport = analyzeTraceAnomalies(events, {
    nowMs,
    recentWindowMs: windowMs,
    baselineWindowMs: windowMs,
  })
  const facets = {
    groups: [...new Set([...recentByTool.keys()].map((tool) => toolGroupFor(tool)))].sort(),
  }
  const matchesFilters = (tool: string): boolean => {
    if (nameFilter && !tool.toLowerCase().includes(nameFilter)) return false
    if (groupFilter && toolGroupFor(tool) !== groupFilter) return false
    return true
  }
  const alerts = anomalyReport.findings.filter(
    (finding) => finding.subjectType === 'tool' && matchesFilters(finding.subject),
  )
  const alertsByTool = new Map<string, TraceAnomalyFinding[]>()
  for (const alert of alerts) {
    const list = alertsByTool.get(alert.subject) ?? []
    list.push(alert)
    alertsByTool.set(alert.subject, list)
  }

  const rows: ToolObservabilityRow[] = []
  for (const [tool, bucket] of recentByTool.entries()) {
    if (!matchesFilters(tool)) continue
    const group = toolGroupFor(tool)
    const current = summarizeBucket(bucket)
    const previous = previousByTool.get(tool)
    const previousSummary = previous ? summarizeBucket(previous) : null
    const trend: ToolWindowTrend = {
      previousCalls: previous?.calls ?? 0,
      callsDeltaPct: previousSummary ? pctChange(bucket.calls, previous!.calls) : null,
      errorRateDeltaPts: previousSummary
        ? round1((current.errorRate - previousSummary.errorRate) * 100)
        : null,
      p95DeltaPct: previousSummary ? pctChange(current.p95Ms, previousSummary.p95Ms) : null,
      avgPayloadDeltaPct: previousSummary ? pctChange(current.avgPayloadBytes, previousSummary.avgPayloadBytes) : null,
    }
    rows.push({
      tool,
      group,
      calls: bucket.calls,
      errors: bucket.errors,
      errorRate: current.errorRate,
      p50Ms: current.p50Ms,
      p95Ms: current.p95Ms,
      p99Ms: current.p99Ms,
      avgPayloadBytes: current.avgPayloadBytes,
      maxPayloadBytes: current.maxPayloadBytes,
      lastCallAt: bucket.lastCallAt,
      trend,
      alerts: alertsByTool.get(tool) ?? [],
      effect: measureTraceEffect(allEventsByTool.get(tool) ?? [], { windowMinutes, afterMinutes }),
    })
  }

  rows.sort((a, b) => {
    let diff = 0
    if (sortBy === 'tool') diff = a.tool.localeCompare(b.tool)
    else if (sortBy === 'lastCallAt') {
      const aMs = Date.parse(a.lastCallAt)
      const bMs = Date.parse(b.lastCallAt)
      diff = (Number.isFinite(aMs) ? aMs : 0) - (Number.isFinite(bMs) ? bMs : 0)
    }
    else diff = a[sortBy] - b[sortBy]
    if (diff !== 0) return order === 'asc' ? diff : -diff
    return a.tool.localeCompare(b.tool)
  })

  const total = rows.length
  const totalCalls = rows.reduce((sum, row) => sum + row.calls, 0)
  const totalErrors = rows.reduce((sum, row) => sum + row.errors, 0)
  const highAlerts = alerts.filter((alert) => alert.severity === 'high').length
  const paged = rows.slice(offset, offset + limit)
  const nextOffset = offset + paged.length < total ? offset + paged.length : null

  return {
    format: TOOL_OBSERVABILITY_FORMAT,
    generatedAt: new Date(nowMs).toISOString(),
    window: {
      minutes: windowMinutes,
      startAt: new Date(recentStartMs).toISOString(),
      endAt: new Date(nowMs).toISOString(),
      previousStartAt: new Date(previousStartMs).toISOString(),
      previousEndAt: new Date(recentStartMs).toISOString(),
    },
    filters: {
      name: nameFilter,
      group: groupFilter,
    },
    facets,
    sort: {
      by: sortBy,
      order,
    },
    paging: {
      limit,
      offset,
      total,
      returned: paged.length,
      hasMore: nextOffset !== null,
      nextOffset,
    },
    effectWindow: { windowMinutes, afterMinutes },
    summary: {
      tools: total,
      calls: totalCalls,
      errors: totalErrors,
      errorRate: totalCalls > 0 ? Number((totalErrors / totalCalls).toFixed(3)) : 0,
      alerts: alerts.length,
      highAlerts,
    },
    alerts,
    tools: paged,
  }
}
