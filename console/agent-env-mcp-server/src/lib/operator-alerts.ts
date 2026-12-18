/**
 * R223 (G4): shared helpers for operator alerts (budget thresholds and SLO
 * changes). Alerts never carry raw token ids, prompts, tool arguments, result
 * content or secrets: the token is a short derived label (`tok_<8 hex>`), and
 * the numeric fields come from the budget snapshot.
 */
import { createHash } from 'node:crypto'

import type { TokenBudgetSnapshot } from './token-period-budget.js'

/** Short label for OTel attributes and alert payloads; never the raw token id. */
export function shortTokenLabel(tokenId: string | null | undefined): string {
  if (!tokenId) return 'operator'
  return `tok_${createHash('sha256').update(tokenId, 'utf8').digest('hex').slice(0, 8)}`
}

export interface BudgetAlertData {
  tokenRef: string
  period: string
  mode: string
  threshold: 'warning' | 'exceeded'
  state: TokenBudgetSnapshot['state']
  usedTokens: number
  limitTokens: number | null
  usedTokensPct: number | null
  usedUsd: number
  limitUsd: number | null
  usedUsdPct: number | null
  usedPct: number
  warningPct: number
  calls: number
  windowStart: string
  windowEnd: string
  resetsAt: string
  detail: string
  forecast: TokenBudgetSnapshot['forecast']
}

export function buildBudgetAlertData(input: {
  snapshot: TokenBudgetSnapshot
  tokenId: string | null | undefined
  threshold: 'warning' | 'exceeded'
}): BudgetAlertData {
  const snapshot = input.snapshot
  return {
    tokenRef: shortTokenLabel(input.tokenId),
    period: snapshot.period,
    mode: snapshot.mode,
    threshold: input.threshold,
    state: snapshot.state,
    usedTokens: snapshot.usedTokens,
    limitTokens: snapshot.limitTokens,
    usedTokensPct: snapshot.usedTokensPct,
    usedUsd: snapshot.usedUsd,
    limitUsd: snapshot.limitUsd,
    usedUsdPct: snapshot.usedUsdPct,
    usedPct: snapshot.usedPct,
    warningPct: snapshot.warningPct,
    calls: snapshot.calls,
    windowStart: snapshot.windowStart,
    windowEnd: snapshot.windowEnd,
    resetsAt: snapshot.resetsAt,
    detail:
      snapshot.forecast.daysToLimit === null
        ? `${snapshot.usedPct}% used; projected ${snapshot.forecast.projectedTokens} tokens / ${snapshot.forecast.projectedUsd} USD by window end`
        : `${snapshot.usedPct}% used; limit in ${snapshot.forecast.daysToLimit} day(s) at the current rate`,
    forecast: snapshot.forecast,
  }
}
