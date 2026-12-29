/**
 * R568/R569: derive tool-group latency limits from a window of previous CI runs.
 * R569 widens the window to 10 CI runs and reports a per-metric limit trend.
 *
 * The gate stores one observation per CI artifact (`checks[].actualMs`). The
 * limit for each metric is 1.5x the worst value in the window, rounded up to
 * 5 ms with a 25 ms floor. There are no per-metric hand-written limits.
 */
export const LATENCY_METRICS = [
  'evaluationP95Ms',
  'deployP95Ms',
  'medianGroupP95Ms',
  'sourcesP95Ms',
  'auditP95Ms',
  'environmentP95Ms',
  'evalCompareP95Ms',
  'deployStatusP95Ms',
] as const

export type LatencyMetric = (typeof LATENCY_METRICS)[number]

export interface LatencyObservation {
  run: string | number
  createdAt?: string | null
  values: Partial<Record<LatencyMetric, number>>
}

export interface DerivedLatencyLimits {
  limits: Record<LatencyMetric, number>
  observedMax: Record<LatencyMetric, number>
  formula: string
  factor: number
  minLimitMs: number
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Read `actualMs` values from one artifact (`checks` array), or from a bare checks array. */
export function valuesFromLatencyArtifact(input: unknown): Partial<Record<LatencyMetric, number>> {
  const checks = Array.isArray(input)
    ? input
    : input && typeof input === 'object' && Array.isArray((input as { checks?: unknown }).checks)
      ? (input as { checks: unknown[] }).checks
      : []
  const out: Partial<Record<LatencyMetric, number>> = {}
  for (const check of checks) {
    if (!check || typeof check !== 'object') continue
    const name = (check as { name?: unknown }).name
    const actual = finiteNumber((check as { actual?: unknown; actualMs?: unknown }).actual) ??
      finiteNumber((check as { actualMs?: unknown }).actualMs)
    if (typeof name === 'string' && (LATENCY_METRICS as readonly string[]).includes(name) && actual !== null) {
      out[name as LatencyMetric] = actual
    }
  }
  return out
}

/** Accept either the committed window file or a bare artifact; return normalised observations. */
export function observationsFromLatencyHistory(input: unknown): LatencyObservation[] {
  if (input && typeof input === 'object' && Array.isArray((input as { observations?: unknown }).observations)) {
    return (input as { observations: unknown[] }).observations
      .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
      .map((row, index) => {
        const values = row.values && typeof row.values === 'object'
          ? valuesFromLatencyArtifact({ checks: Object.entries(row.values as Record<string, unknown>).map(([name, actual]) => ({ name, actual })) })
          : {}
        return {
          run: typeof row.run === 'number' || typeof row.run === 'string' ? row.run : `history-${index}`,
          createdAt: typeof row.createdAt === 'string' ? row.createdAt : null,
          values,
        }
      })
      .filter((row) => Object.keys(row.values).length > 0)
  }
  const values = valuesFromLatencyArtifact(input)
  return Object.keys(values).length > 0 ? [{ run: 'artifact', values }] : []
}

export function deriveLatencyLimits(
  observations: LatencyObservation[],
  options: { factor?: number; minLimitMs?: number } = {},
): DerivedLatencyLimits {
  const factor = options.factor ?? 1.5
  const minLimitMs = options.minLimitMs ?? 25
  const limits = {} as Record<LatencyMetric, number>
  const observedMax = {} as Record<LatencyMetric, number>
  for (const metric of LATENCY_METRICS) {
    const values = observations
      .map((row) => row.values[metric])
      .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    if (values.length === 0) throw new Error(`tool-group-latency: no history for ${metric}`)
    const worst = Math.max(...values)
    observedMax[metric] = worst
    limits[metric] = Math.max(minLimitMs, Math.ceil((worst * factor) / 5) * 5)
  }
  return {
    limits,
    observedMax,
    formula: `ceil5(max(observed) * ${factor}); min ${minLimitMs} ms`,
    factor,
    minLimitMs,
  }
}

export interface LatencyLimitTrendMetric {
  points: Array<{ run: string | number; observedMs: number; limitMs: number }>
  firstLimitMs: number
  lastLimitMs: number
  deltaMs: number
  deltaPct: number | null
  direction: 'up' | 'down' | 'flat'
}

export interface LatencyLimitTrend {
  windowSize: number
  observations: number
  metrics: Record<LatencyMetric, LatencyLimitTrendMetric>
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/** Per-observation limit (`max(minLimitMs, ceil5(observed * factor))`) in chronological order (oldest first). */
export function deriveLatencyLimitTrend(
  observations: LatencyObservation[],
  options: { factor?: number; minLimitMs?: number } = {},
): LatencyLimitTrend {
  const factor = options.factor ?? 1.5
  const minLimitMs = options.minLimitMs ?? 25
  const ordered = [...observations].reverse()
  const metrics = {} as Record<LatencyMetric, LatencyLimitTrendMetric>
  for (const metric of LATENCY_METRICS) {
    const points = ordered.flatMap((row) => {
      const observed = row.values[metric]
      if (typeof observed !== 'number' || !Number.isFinite(observed)) return []
      return [{ run: row.run, observedMs: observed, limitMs: Math.max(minLimitMs, Math.ceil((observed * factor) / 5) * 5) }]
    })
    if (points.length === 0) throw new Error(`tool-group-latency: no history for ${metric}`)
    const firstLimitMs = points[0]!.limitMs
    const lastLimitMs = points[points.length - 1]!.limitMs
    const deltaMs = lastLimitMs - firstLimitMs
    metrics[metric] = {
      points,
      firstLimitMs,
      lastLimitMs,
      deltaMs,
      deltaPct: firstLimitMs > 0 ? round2((deltaMs / firstLimitMs) * 100) : null,
      direction: deltaMs > 0 ? 'up' : deltaMs < 0 ? 'down' : 'flat',
    }
  }
  return { windowSize: ordered.length, observations: ordered.length, metrics }
}
