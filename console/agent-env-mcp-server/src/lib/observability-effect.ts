/**
 * R522: closed-loop effect measurement for recommendations and feedback
 * error patterns. Compares a buffer window before the first detection with a
 * following window after it. A missing "after" sample set is always
 * INSUFFICIENT_DATA and never IMPROVED.
 */
import type { TraceEvent } from '../store/traces.js'
import type { ObservabilityFeedbackCall, ObservabilityFeedbackReport } from '../store/observability-feedback.js'

export const EFFECT_STATUSES = ['IMPROVED', 'UNCHANGED', 'WORSE', 'INSUFFICIENT_DATA'] as const
export type EffectStatus = (typeof EFFECT_STATUSES)[number]

export interface EffectWindowStats {
  calls: number
  errors: number
  errorRate: number
  p95Ms: number
  latencySamples: number
}

export interface EffectMeasurement {
  status: EffectStatus
  baselineAt: string | null
  firstDetectedAt: string | null
  windowMinutes: number
  afterMinutes: number
  beforeStartAt: string | null
  beforeEndAt: string | null
  afterStartAt: string | null
  afterEndAt: string | null
  before: EffectWindowStats
  after: EffectWindowStats
}

export interface EffectSample {
  tsMs: number
  error: boolean
  durationMs?: number
  patternError?: boolean
}

export type TrendWindowLabel = '1x' | '2x' | '4x'

export interface PostEvidenceTrendWindow {
  label: TrendWindowLabel
  multiplier: number
  startAt: string
  endAt: string
  calls: number
  errors: number
  errorRate: number
  p95Ms: number
  latencySamples: number
  baselineErrorRate: number
  status: EffectStatus
  measurementId: string
  patternErrors?: number | null
  recurrence?: boolean
}

export interface PostEvidenceTrend {
  evidenceAt: string
  windowMinutes: number
  afterMinutes: number
  baseline: EffectWindowStats
  windows: PostEvidenceTrendWindow[]
  verdict: EffectStatus
  verdictSentence: string
  latestMeasurementId: string | null
  evaluatedAt: string
}

export interface PostEvidenceTrendOptions {
  evidenceAt: number
  windowMinutes?: number
  afterMinutes?: number
  taskId?: string
  nowMs?: number
}

export interface EffectOptions {
  baselineAt?: number | null
  windowMinutes?: number
  afterMinutes?: number
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : Number.parseInt(String(raw ?? ''), 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(min, Math.min(max, Math.round(parsed)))
}

function round(value: number, digits = 3): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round(sorted[idx] ?? 0)
}

function emptyStats(): EffectWindowStats {
  return { calls: 0, errors: 0, errorRate: 0, p95Ms: 0, latencySamples: 0 }
}

/**
 * Compare error rates with integer cross-multiplication. Rounded errorRate
 * values hide small differences on large samples (1/10000 vs 2/10000 both
 * round to 0), so the status must use the exact counts.
 */
function compareErrorRates(before: EffectWindowStats, after: EffectWindowStats): EffectStatus {
  const left = after.errors * before.calls
  const right = before.errors * after.calls
  if (left < right) return 'IMPROVED'
  if (left > right) return 'WORSE'
  return 'UNCHANGED'
}

function statsFor(samples: readonly EffectSample[], startMs: number, endMs: number, includeStart: boolean): EffectWindowStats {
  let calls = 0
  let errors = 0
  const durations: number[] = []
  for (const sample of samples) {
    if (!Number.isFinite(sample.tsMs)) continue
    const afterStart = includeStart ? sample.tsMs >= startMs : sample.tsMs > startMs
    if (!afterStart || sample.tsMs > endMs) continue
    calls += 1
    if (sample.error) errors += 1
    if (typeof sample.durationMs === 'number' && Number.isFinite(sample.durationMs) && sample.durationMs >= 0) {
      durations.push(sample.durationMs)
    }
  }
  return {
    calls,
    errors,
    errorRate: calls > 0 ? round(errors / calls, 3) : 0,
    p95Ms: percentile(durations, 95),
    latencySamples: durations.length,
  }
}

/** First detection: earliest error sample, or earliest sample when there is no error. */
export function baselineFromSamples(samples: readonly EffectSample[], preferErrors = true): number | null {
  const errors = samples.filter((sample) => sample.error)
  const pool = preferErrors && errors.length > 0 ? errors : samples
  let earliest: number | null = null
  for (const sample of pool) {
    if (!Number.isFinite(sample.tsMs)) continue
    if (earliest === null || sample.tsMs < earliest) earliest = sample.tsMs
  }
  return earliest
}

export function measureEffect(samples: readonly EffectSample[], options: EffectOptions = {}): EffectMeasurement {
  const windowMinutes = clampInt(options.windowMinutes, 60, 1, 1440)
  const afterMinutes = clampInt(options.afterMinutes, 60, 1, 1440)
  const baselineMs =
    typeof options.baselineAt === 'number' && Number.isFinite(options.baselineAt) ? options.baselineAt : null
  if (baselineMs === null) {
    return {
      status: 'INSUFFICIENT_DATA',
      baselineAt: null,
      firstDetectedAt: null,
      windowMinutes,
      afterMinutes,
      beforeStartAt: null,
      beforeEndAt: null,
      afterStartAt: null,
      afterEndAt: null,
      before: emptyStats(),
      after: emptyStats(),
    }
  }
  const beforeStartMs = baselineMs - windowMinutes * 60_000
  const beforeEndMs = baselineMs
  const afterStartMs = baselineMs
  const afterEndMs = baselineMs + afterMinutes * 60_000
  const before = statsFor(samples, beforeStartMs, beforeEndMs, true)
  const after = statsFor(samples, afterStartMs, afterEndMs, false)
  const status: EffectStatus =
    before.calls === 0 || after.calls === 0 ? 'INSUFFICIENT_DATA' : compareErrorRates(before, after)
  const baselineIso = new Date(baselineMs).toISOString()
  return {
    status,
    baselineAt: baselineIso,
    firstDetectedAt: baselineIso,
    windowMinutes,
    afterMinutes,
    beforeStartAt: new Date(beforeStartMs).toISOString(),
    beforeEndAt: new Date(beforeEndMs).toISOString(),
    afterStartAt: new Date(afterStartMs).toISOString(),
    afterEndAt: new Date(afterEndMs).toISOString(),
    before,
    after,
  }
}

export function traceSamples(
  events: readonly TraceEvent[],
  predicate?: (event: TraceEvent) => boolean,
): EffectSample[] {
  const samples: EffectSample[] = []
  for (const event of events) {
    if (event.kind !== 'tool') continue
    if (predicate && !predicate(event)) continue
    const tsMs = Date.parse(event.ts)
    if (!Number.isFinite(tsMs)) continue
    const sample: EffectSample = {
      tsMs,
      error: event.status === 'error' || event.meta?.failure === true,
    }
    if (typeof event.durationMs === 'number' && Number.isFinite(event.durationMs) && event.durationMs >= 0) {
      sample.durationMs = event.durationMs
    }
    samples.push(sample)
  }
  return samples
}

export function measureTraceEffect(
  events: readonly TraceEvent[],
  options: {
    predicate?: (event: TraceEvent) => boolean
    preferErrors?: boolean
    windowMinutes?: number
    afterMinutes?: number
  } = {},
): EffectMeasurement {
  const samples = traceSamples(events, options.predicate)
  const baselineAt = baselineFromSamples(samples, options.preferErrors ?? true)
  return measureEffect(samples, {
    baselineAt,
    windowMinutes: options.windowMinutes,
    afterMinutes: options.afterMinutes,
  })
}

export function measurePostEvidenceTrend(
  samples: readonly EffectSample[],
  options: PostEvidenceTrendOptions,
): PostEvidenceTrend | null {
  if (!Number.isFinite(options.evidenceAt)) return null
  const windowMinutes = clampInt(options.windowMinutes, 60, 1, 1440)
  const afterMinutes = clampInt(options.afterMinutes, 60, 1, 1440)
  const nowMs = options.nowMs ?? Date.now()
  const evidenceMs = options.evidenceAt
  const afterMs = afterMinutes * 60_000
  // Ignore samples dated after the evaluation time; future-dated clock skew
  // must not feed a trend window that has not happened yet.
  const horizonSamples = samples.filter((sample) => Number.isFinite(sample.tsMs) && sample.tsMs <= nowMs)
  const baseline = statsFor(horizonSamples, evidenceMs - windowMinutes * 60_000, evidenceMs, true)
  const segments: Array<{ label: TrendWindowLabel; multiplier: number; startMs: number; endMs: number }> = [
    { label: '1x', multiplier: 1, startMs: evidenceMs, endMs: evidenceMs + afterMs },
    { label: '2x', multiplier: 2, startMs: evidenceMs + afterMs, endMs: evidenceMs + 3 * afterMs },
    { label: '4x', multiplier: 4, startMs: evidenceMs + 3 * afterMs, endMs: evidenceMs + 7 * afterMs },
  ]
  const taskKey = options.taskId ?? 'task'
  const windows: PostEvidenceTrendWindow[] = segments.map((segment) => {
    const stats = statsFor(horizonSamples, segment.startMs, segment.endMs, false)
    const status: EffectStatus =
      baseline.calls === 0 || stats.calls === 0 ? 'INSUFFICIENT_DATA' : compareErrorRates(baseline, stats)
    const measurementId = `trend:${taskKey}:${segment.label}:${Math.floor(segment.endMs / 1000)}`
    return {
      label: segment.label,
      multiplier: segment.multiplier,
      startAt: new Date(segment.startMs).toISOString(),
      endAt: new Date(segment.endMs).toISOString(),
      calls: stats.calls,
      errors: stats.errors,
      errorRate: stats.errorRate,
      p95Ms: stats.p95Ms,
      latencySamples: stats.latencySamples,
      baselineErrorRate: baseline.errorRate,
      status,
      measurementId,
    }
  })
  const latestWithCalls = [...windows].reverse().find((window) => window.calls > 0) ?? null
  const verdict: EffectStatus =
    baseline.calls === 0 || latestWithCalls === null ? 'INSUFFICIENT_DATA' : latestWithCalls.status
  const verdictSentence = (() => {
    if (verdict === 'INSUFFICIENT_DATA' || latestWithCalls === null) {
      return 'Resolved task has INSUFFICIENT_DATA: no comparable calls after the evidence date.'
    }
    const beforePct = Math.round(baseline.errorRate * 1000) / 10
    const afterPct = Math.round(latestWithCalls.errorRate * 1000) / 10
    return `Resolved task is ${verdict}: error rate ${beforePct}% (${baseline.errors}/${baseline.calls}) before the evidence date to ${afterPct}% (${latestWithCalls.errors}/${latestWithCalls.calls}) in the ${latestWithCalls.label} window.`
  })()
  return {
    evidenceAt: new Date(evidenceMs).toISOString(),
    windowMinutes,
    afterMinutes,
    baseline,
    windows,
    verdict,
    verdictSentence,
    latestMeasurementId: latestWithCalls?.measurementId ?? windows[windows.length - 1]?.measurementId ?? null,
    evaluatedAt: new Date(nowMs).toISOString(),
  }
}

export function feedbackCallSamples(
  reports: readonly ObservabilityFeedbackReport[],
  options: {
    tool?: string | null
    errorPredicate?: (call: ObservabilityFeedbackCall, report: ObservabilityFeedbackReport) => boolean
  } = {},
): EffectSample[] {
  const samples: EffectSample[] = []
  for (const report of reports) {
    for (const call of report.calls) {
      if (options.tool && call.tool !== options.tool) continue
      const tsMs = Date.parse(call.time)
      if (!Number.isFinite(tsMs)) continue
      const matchingError =
        call.result === 'error' && (!options.errorPredicate || options.errorPredicate(call, report))
      const sample: EffectSample = { tsMs, error: matchingError }
      if (typeof call.durationMs === 'number' && Number.isFinite(call.durationMs) && call.durationMs >= 0) {
        sample.durationMs = call.durationMs
      }
      samples.push(sample)
    }
  }
  return samples
}

export function measureFeedbackEffect(
  reports: readonly ObservabilityFeedbackReport[],
  options: {
    tool?: string | null
    errorPredicate?: (call: ObservabilityFeedbackCall, report: ObservabilityFeedbackReport) => boolean
    preferErrors?: boolean
    baselineAt?: number | null
    windowMinutes?: number
    afterMinutes?: number
  } = {},
): EffectMeasurement {
  const samples = feedbackCallSamples(reports, {
    tool: options.tool,
    errorPredicate: options.errorPredicate,
  })
  const baselineAt =
    options.baselineAt !== undefined
      ? options.baselineAt
      : baselineFromSamples(samples, options.preferErrors ?? true)
  return measureEffect(samples, {
    baselineAt,
    windowMinutes: options.windowMinutes,
    afterMinutes: options.afterMinutes,
  })
}
