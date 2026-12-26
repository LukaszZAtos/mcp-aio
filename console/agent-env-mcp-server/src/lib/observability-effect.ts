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
  let status: EffectStatus
  if (before.calls === 0 || after.calls === 0) {
    status = 'INSUFFICIENT_DATA'
  } else if (after.errorRate < before.errorRate) {
    status = 'IMPROVED'
  } else if (after.errorRate > before.errorRate) {
    status = 'WORSE'
  } else {
    status = 'UNCHANGED'
  }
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
