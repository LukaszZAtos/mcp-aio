/**
 * R555: exhaustion forecast from sampled budget history.
 *
 * No new dependencies: linear burn rate from the latest period window samples,
 * an ETA to the nearest configured limit and an ok/warning/critical status.
 * Too few samples return an explicit insufficient-data status, never NaN.
 */
export type BudgetForecastStatus = 'ok' | 'warning' | 'critical' | 'insufficient-data'
export type BudgetForecastLimitKind = 'calls' | 'tokens' | 'usd'

export interface BudgetForecastSample {
  at: string
  periodStart?: string
  calls: number
  tokens: number
  usd: number
  deltaCalls?: number
  deltaTokens?: number
  deltaUsd?: number
}

export interface BudgetHistoryForecast {
  status: BudgetForecastStatus
  sufficientData: boolean
  reason: string | null
  sampleCount: number
  windowMinutes: number | null
  ratePerHour: { calls: number; tokens: number; usd: number } | null
  etaAt: string | null
  etaMs: number | null
  limitKind: BudgetForecastLimitKind | null
  current: { calls: number; tokens: number; usd: number }
  limit: number | null
  projected: { calls: number; tokens: number; usd: number }
  projectedPct: number | null
  warningPct: number
  windowEnd: string | null
  message: string
}

export interface BudgetForecastOptions {
  nowMs?: number
  limitCalls?: number | null
  limitTokens?: number | null
  limitUsd?: number | null
  warningPct?: number
  windowEnd?: string | null
}

function rounded(value: number): number {
  return Math.round(value * 1e8) / 1e8
}

export function computeBudgetHistoryForecast(
  history: BudgetForecastSample[],
  options: BudgetForecastOptions = {},
): BudgetHistoryForecast {
  const nowMs = options.nowMs ?? Date.now()
  const warningPct = Number.isFinite(options.warningPct) && (options.warningPct as number) > 0 ? (options.warningPct as number) : 80
  const windowEndMs = options.windowEnd ? Date.parse(options.windowEnd) : Number.NaN
  const latestPeriodStart = history.length > 0 ? history[history.length - 1]?.periodStart ?? null : null
  const points = history
    .filter((sample) => Number.isFinite(Date.parse(sample.at)))
    .filter((sample) => latestPeriodStart === null || sample.periodStart === undefined || sample.periodStart === latestPeriodStart)
    .sort((left, right) => Date.parse(left.at) - Date.parse(right.at))
  const last = points[points.length - 1]
  const current = {
    calls: Math.max(0, Number(last?.calls) || 0),
    tokens: Math.max(0, Number(last?.tokens) || 0),
    usd: rounded(Math.max(0, Number(last?.usd) || 0)),
  }
  const base = {
    sampleCount: points.length,
    current,
    projected: { ...current },
    warningPct,
    windowEnd: options.windowEnd && Number.isFinite(windowEndMs) ? new Date(windowEndMs).toISOString() : null,
  }
  const insufficient = (reason: string, message: string): BudgetHistoryForecast => ({
    ...base,
    status: 'insufficient-data',
    sufficientData: false,
    reason,
    windowMinutes: null,
    ratePerHour: null,
    etaAt: null,
    etaMs: null,
    limitKind: null,
    limit: null,
    projectedPct: null,
    message,
  })
  if (points.length === 0) return insufficient('no-samples', 'Not enough samples for a forecast: no history yet.')
  if (points.length < 2) {
    return insufficient('need-two-samples', `Not enough samples for a forecast: ${points.length} of 2 needed.`)
  }
  const first = points[0]!
  const firstAt = Date.parse(first.at)
  const lastAt = Date.parse(last!.at)
  const spanMs = lastAt - firstAt
  if (!Number.isFinite(spanMs) || spanMs <= 0) {
    return insufficient('zero-span', 'Not enough samples for a forecast: sample timestamps do not span any time.')
  }
  let deltaCalls = 0
  let deltaTokens = 0
  let deltaUsd = 0
  for (const sample of points) {
    deltaCalls += Math.max(0, Number(sample.deltaCalls ?? 0))
    deltaTokens += Math.max(0, Number(sample.deltaTokens ?? 0))
    deltaUsd += Math.max(0, Number(sample.deltaUsd ?? 0))
  }
  if (deltaCalls === 0 && deltaTokens === 0 && deltaUsd === 0) {
    deltaCalls = Math.max(0, Number(last!.calls) - Number(first.calls))
    deltaTokens = Math.max(0, Number(last!.tokens) - Number(first.tokens))
    deltaUsd = Math.max(0, Number(last!.usd) - Number(first.usd))
  }
  const perMsCalls = deltaCalls / spanMs
  const perMsTokens = deltaTokens / spanMs
  const perMsUsd = deltaUsd / spanMs
  const endMs = Number.isFinite(windowEndMs) ? windowEndMs : lastAt + 60 * 60 * 1000
  const remainingMs = Math.max(0, endMs - nowMs)
  const projected = {
    calls: last!.calls + perMsCalls * remainingMs,
    tokens: last!.tokens + perMsTokens * remainingMs,
    usd: rounded(last!.usd + perMsUsd * remainingMs),
  }
  const allLimits: Array<{ kind: BudgetForecastLimitKind; limit: number | null; rate: number; value: number; projectedValue: number }> = [
    { kind: 'calls', limit: options.limitCalls ?? null, rate: perMsCalls, value: current.calls, projectedValue: projected.calls },
    { kind: 'tokens', limit: options.limitTokens ?? null, rate: perMsTokens, value: current.tokens, projectedValue: projected.tokens },
    { kind: 'usd', limit: options.limitUsd ?? null, rate: perMsUsd, value: current.usd, projectedValue: projected.usd },
  ]
  const limits = allLimits.filter(
    (entry) => typeof entry.limit === 'number' && Number.isFinite(entry.limit) && entry.limit > 0 && entry.limit !== null,
  )
  let status: BudgetForecastStatus = 'ok'
  let limitKind: BudgetForecastLimitKind | null = null
  let limit: number | null = null
  let etaMs: number | null = null
  let projectedPct: number | null = null
  let maxPct = 0
  let nearestEta: number | null = null
  for (const entry of limits) {
    const pct = (entry.projectedValue / (entry.limit as number)) * 100
    if (pct >= maxPct) {
      maxPct = pct
      projectedPct = Math.round(pct * 100) / 100
      limitKind = entry.kind
      limit = entry.limit
    }
    const remaining = (entry.limit as number) - entry.value
    const rate = entry.rate
    const eta = remaining <= 0 ? 0 : rate > 0 ? remaining / rate : Number.POSITIVE_INFINITY
    if (Number.isFinite(eta) && (nearestEta === null || eta < nearestEta)) nearestEta = eta
  }
  if (limits.length > 0) {
    if (limits.some((entry) => entry.projectedValue >= (entry.limit as number) || entry.value >= (entry.limit as number))) {
      status = 'critical'
    } else if (limits.some((entry) => (entry.projectedValue / (entry.limit as number)) * 100 >= warningPct)) {
      status = 'warning'
    }
    etaMs = nearestEta
  }
  const ratePerHour = {
    calls: Math.round(perMsCalls * 60 * 60 * 1000 * 1000) / 1000,
    tokens: Math.round(perMsTokens * 60 * 60 * 1000 * 1000) / 1000,
    usd: rounded(perMsUsd * 60 * 60 * 1000),
  }
  const message =
    limits.length === 0
      ? 'Forecast computed; no limit configured.'
      : status === 'critical'
        ? `Projected ${limitKind} usage ${Math.round(maxPct)}% of the limit before the window ends.`
        : status === 'warning'
          ? `Projected ${limitKind} usage ${Math.round(maxPct)}% reaches the warning threshold.`
          : `Projected ${limitKind} usage ${Math.round(maxPct)}% stays within the limit.`
  return {
    ...base,
    status,
    sufficientData: true,
    reason: limits.length === 0 ? 'no-limit' : null,
    windowMinutes: Math.round((spanMs / 60_000) * 100) / 100,
    ratePerHour,
    etaAt: etaMs !== null && Number.isFinite(etaMs) ? new Date(nowMs + etaMs).toISOString() : null,
    etaMs: etaMs !== null && Number.isFinite(etaMs) ? Math.round(etaMs) : null,
    limitKind,
    limit,
    projected: {
      calls: Math.round(projected.calls * 1000) / 1000,
      tokens: Math.round(projected.tokens * 1000) / 1000,
      usd: projected.usd,
    },
    projectedPct,
    message,
  }
}
