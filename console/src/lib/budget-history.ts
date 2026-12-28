/** R554: budget history range filtering and period sums. */
export interface BudgetHistoryPoint {
  at: string
  periodStart?: string
  calls: number
  tokens: number
  usd: number
  deltaCalls?: number
  deltaTokens?: number
  deltaUsd?: number
}

export interface BudgetPeriodSummary {
  fromMs: number
  toMs: number
  calls: number
  tokens: number
  usd: number
  points: Array<{ at: string; calls: number; tokens: number; usd: number }>
}

export function samplesInRange<T extends { at: string }>(history: T[], fromMs: number, toMs: number): T[] {
  return history.filter((sample) => {
    const atMs = Date.parse(sample.at)
    return Number.isFinite(atMs) && atMs >= fromMs && atMs <= toMs
  })
}

/** Sums per-sample deltas (never cumulative counters) for a period window. */
export function summarizeBudgetRange(history: BudgetHistoryPoint[], fromMs: number, toMs: number): BudgetPeriodSummary {
  let calls = 0
  let tokens = 0
  let usd = 0
  const points: Array<{ at: string; calls: number; tokens: number; usd: number }> = []
  for (const sample of samplesInRange(history, fromMs, toMs)) {
    const deltaCalls = Math.max(0, Number(sample.deltaCalls ?? 0))
    const deltaTokens = Math.max(0, Number(sample.deltaTokens ?? 0))
    const deltaUsd = Math.max(0, Number(sample.deltaUsd ?? 0))
    calls += deltaCalls
    tokens += deltaTokens
    usd += deltaUsd
    points.push({ at: sample.at, calls: deltaCalls, tokens: deltaTokens, usd: deltaUsd })
  }
  return { fromMs, toMs, calls, tokens, usd: Math.round(usd * 1e8) / 1e8, points }
}

export function parseDateTimeLocalMs(value: string): number | null {
  if (!value.trim()) return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

export {
  computeBudgetHistoryForecast,
  type BudgetForecastLimitKind,
  type BudgetForecastSample,
  type BudgetForecastStatus,
  type BudgetHistoryForecast,
} from '../../agent-env-mcp-server/src/lib/budget-forecast'
