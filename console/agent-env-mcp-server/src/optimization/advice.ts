/**
 * When optimization is not worth doing.
 *
 * The plan asks for a decision with numbers, not an opinion: a task that is too
 * short, a router overhead above 3% of the task cost, a history too noisy to
 * trust, or an envelope that is already at its stop. Each answer carries the
 * number that decided it, so the ledger can show "it was not worth it" apart
 * from "it failed".
 */
import { PriceStore, type PriceCatalog, type Receipt } from '../store/routing.js'

export const DEFAULT_MIN_ROUTING_TOKENS = 2_000
export const DEFAULT_OVERHEAD_USD = 0.00002
export const OVERHEAD_LIMIT_PCT = 3

export type AdviceDecision = 'optimize' | 'do_not_optimize'

export interface AdviceInput {
  taskClass: string
  tokensIn: number
  tokensOut: number
  receipts: Receipt[]
  prices: PriceCatalog
  minRoutingTokens: number
  overheadUsd: number
  budget?: { id: string; state: 'ok' | 'degrade' | 'stop'; remainingUsd: number } | null
}

export interface Advice {
  version: 1
  taskClass: string
  decision: AdviceDecision
  reason: string
  code:
    | 'short_task'
    | 'overhead_above_limit'
    | 'high_variance'
    | 'no_saving'
    | 'budget_exhausted'
    | 'no_data'
    | 'worth_it'
    | 'budget_degrade'
  numbers: {
    tokens: number
    minRoutingTokens: number
    samples: number
    taskCostUsd: number | null
    cheapestCostUsd: number | null
    expectedSavingPct: number | null
    overheadUsd: number
    overheadSharePct: number | null
    variationPct: number | null
    budgetRemainingUsd: number | null
  }
  details: string[]
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!
}

/** Coefficient of variation: how much the cost of this class jumps around. */
export function variationPct(costs: number[]): number | null {
  if (costs.length < 2) return null
  const mean = costs.reduce((sum, value) => sum + value, 0) / costs.length
  if (mean <= 0) return null
  const variance = costs.reduce((sum, value) => sum + (value - mean) ** 2, 0) / costs.length
  return (Math.sqrt(variance) / mean) * 100
}

export function advise(input: AdviceInput): Advice {
  const tokens = input.tokensIn + input.tokensOut
  const classReceipts = input.receipts.filter((receipt) => receipt.taskClass === input.taskClass)
  const catalogPrices = Object.entries(input.prices.models)
  const baselineModel = input.prices.baselineModel
  const baselinePrice = input.prices.models[baselineModel] ?? null
  const cheapest = [...catalogPrices].sort(
    (a, b) =>
      PriceStore.cost(a[1], input.tokensIn, input.tokensOut) -
      PriceStore.cost(b[1], input.tokensIn, input.tokensOut),
  )[0]

  const taskCostUsd = baselinePrice ? PriceStore.cost(baselinePrice, input.tokensIn, input.tokensOut) : null
  const cheapestCostUsd = cheapest ? PriceStore.cost(cheapest[1], input.tokensIn, input.tokensOut) : null
  const expectedSavingPct =
    taskCostUsd !== null && cheapestCostUsd !== null && taskCostUsd > 0
      ? ((taskCostUsd - cheapestCostUsd) / taskCostUsd) * 100
      : null
  const overheadSharePct =
    taskCostUsd !== null && taskCostUsd > 0 ? (input.overheadUsd / taskCostUsd) * 100 : null
  const variation = variationPct(classReceipts.map((receipt) => receipt.costUsd))

  const numbers: Advice['numbers'] = {
    tokens,
    minRoutingTokens: input.minRoutingTokens,
    samples: classReceipts.length,
    taskCostUsd,
    cheapestCostUsd,
    expectedSavingPct,
    overheadUsd: input.overheadUsd,
    overheadSharePct,
    variationPct: variation,
    budgetRemainingUsd: input.budget ? input.budget.remainingUsd : null,
  }

  const details: string[] = []
  const base = (code: Advice['code'], reason: string): Advice => ({
    version: 1,
    taskClass: input.taskClass,
    decision: code === 'worth_it' || code === 'budget_degrade' ? 'optimize' : 'do_not_optimize',
    reason,
    code,
    numbers,
    details,
  })

  if (tokens < input.minRoutingTokens) {
    details.push(
      `the task is ${tokens} tokens, below the ${input.minRoutingTokens} token threshold at which routing starts`,
    )
    return base(
      'short_task',
      `do_not_optimize: short_task — ${tokens} tokens is below the ${input.minRoutingTokens} token threshold, so the routing decision costs more than it can save`,
    )
  }

  if (input.budget && input.budget.state === 'stop') {
    details.push(`envelope ${input.budget.id} is at its hard stop with $${input.budget.remainingUsd.toFixed(6)} left`)
    return base(
      'budget_exhausted',
      `do_not_optimize: budget_exhausted — ${input.budget.id} is at the hard stop, so the call is refused before any route matters`,
    )
  }

  if (classReceipts.length === 0) {
    details.push('no receipt names this task class, so there is no measured saving to compare')
    return base(
      'no_data',
      'do_not_optimize: no_data — no receipt names this task class, so the saving cannot be measured; the router keeps its baseline until it does',
    )
  }

  if (overheadSharePct !== null && overheadSharePct >= OVERHEAD_LIMIT_PCT) {
    details.push(
      `the routing decision costs $${input.overheadUsd.toFixed(6)}, ${overheadSharePct.toFixed(2)}% of the $${(taskCostUsd ?? 0).toFixed(6)} task, above the ${OVERHEAD_LIMIT_PCT}% limit`,
    )
    return base(
      'overhead_above_limit',
      `do_not_optimize: overhead_above_limit — the $${input.overheadUsd.toFixed(6)} routing decision is ${overheadSharePct.toFixed(2)}% of the $${(taskCostUsd ?? 0).toFixed(6)} task cost, above the ${OVERHEAD_LIMIT_PCT}% limit`,
    )
  }

  if (variation !== null && variation > 100) {
    details.push(
      `the cost of this class varies by ${variation.toFixed(2)}% around its mean across ${classReceipts.length} receipt(s), so a saving cannot be predicted`,
    )
    return base(
      'high_variance',
      `do_not_optimize: high_variance — the cost of ${input.taskClass} varies by ${variation.toFixed(2)}% across ${classReceipts.length} receipt(s), above 100%, so routing would trade a known cost for a guess`,
    )
  }

  if (expectedSavingPct === null || expectedSavingPct <= 0) {
    details.push('the cheapest priced model is not cheaper than the baseline for this size')
    return base(
      'no_saving',
      'do_not_optimize: no_saving — the cheapest priced model costs the same or more than the baseline for this size',
    )
  }

  if (input.budget && input.budget.state === 'degrade') {
    details.push(`envelope ${input.budget.id} is at the degrade share, so the cheaper tier matters`)
    return base(
      'budget_degrade',
      `optimize: budget_degrade — ${input.budget.id} is at the degrade share and the cheaper tier saves ${expectedSavingPct.toFixed(2)}%`,
    )
  }

  details.push(
    `saving ${expectedSavingPct.toFixed(2)}% against an overhead of ${(overheadSharePct ?? 0).toFixed(2)}% on ${classReceipts.length} measured receipt(s)`,
  )
  return base(
    'worth_it',
    `optimize: worth_it — the cheaper model saves ${expectedSavingPct.toFixed(2)}% and the routing overhead is ${(overheadSharePct ?? 0).toFixed(2)}% of the task cost, below the ${OVERHEAD_LIMIT_PCT}% limit`,
  )
}

/** The router reads this before it picks anything. */
export function routingAllowed(advice: Advice): boolean {
  return advice.decision === 'optimize'
}
