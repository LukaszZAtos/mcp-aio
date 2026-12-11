/**
 * The budget guard, spelled out once so the tools cannot disagree:
 * a forecast from history, a state per envelope (ok, degrade, stop) and a
 * decision for the call that is about to start.
 */
import type { Receipt } from '../store/routing.js'
import { statusOf, type BudgetEnvelope, type EnvelopeStatus } from '../store/budgets.js'

export interface Forecast {
  taskClass: string
  steps: number
  source: 'history' | 'price_list'
  samples: number
  medianCostPerCallUsd: number
  medianTokensPerCall: number
  estimatedCostUsd: number
  estimatedTokens: number
  fits: boolean | null
  warnings: string[]
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!
}

/**
 * The forecast reads what happened: the median cost and token count of the C6
 * receipts for this task class, times the number of steps the caller expects.
 * With no receipts it falls back to the price list for one call and says so.
 */
export function forecastTask(input: {
  taskClass: string
  steps: number
  receipts: Receipt[]
  envelopes: BudgetEnvelope[]
  fallbackCostPerCallUsd: number
  fallbackTokensPerCall: number
}): Forecast {
  const history = input.receipts.filter((receipt) => receipt.taskClass === input.taskClass)
  const source = history.length > 0 ? 'history' : 'price_list'
  const medianCostPerCallUsd = history.length > 0 ? median(history.map((receipt) => receipt.costUsd)) : input.fallbackCostPerCallUsd
  const medianTokensPerCall =
    history.length > 0
      ? median(history.map((receipt) => receipt.tokensIn + receipt.tokensOut))
      : input.fallbackTokensPerCall
  const estimatedCostUsd = medianCostPerCallUsd * input.steps
  const estimatedTokens = Math.round(medianTokensPerCall * input.steps)

  const warnings: string[] = []
  if (source === 'price_list') {
    warnings.push('no_history: no receipt for this task class yet, so the forecast uses one call at the baseline price')
  }
  let fits: boolean | null = input.envelopes.length === 0 ? null : true
  for (const envelope of input.envelopes) {
    const status = statusOf(envelope, input.receipts)
    const projected = status.spendUsd + estimatedCostUsd
    const projectedTokens = status.spendTokens + estimatedTokens
    if (projected > envelope.limitUsd || projectedTokens > envelope.limitTokens) {
      fits = false
      warnings.push(
        `over_budget: ${envelope.id} allows $${envelope.limitUsd} and ${envelope.limitTokens} tokens; the forecast needs $${projected.toFixed(6)} and ${projectedTokens} tokens (spent $${status.spendUsd.toFixed(6)})`,
      )
    } else if (status.state === 'degrade') {
      warnings.push(
        `degrade: ${envelope.id} is at ${(status.usedPct ?? 0).toFixed(2)}%, so the route goes to the cheaper tier`,
      )
    }
  }
  return {
    taskClass: input.taskClass,
    steps: input.steps,
    source,
    samples: history.length,
    medianCostPerCallUsd,
    medianTokensPerCall,
    estimatedCostUsd,
    estimatedTokens,
    fits,
    warnings,
  }
}

/**
 * The state a call would leave the envelope in, so the guard degrades on the
 * spend that is about to happen, not only on the spend that already happened.
 */
export function projectedState(
  envelope: BudgetEnvelope,
  spendUsd: number,
  spendTokens: number,
  estimateUsd: number,
  estimateTokens: number,
): 'ok' | 'degrade' | 'stop' {
  const projectedUsdPct = envelope.limitUsd > 0 ? ((spendUsd + estimateUsd) / envelope.limitUsd) * 100 : 0
  const projectedTokenPct =
    envelope.limitTokens > 0 ? ((spendTokens + estimateTokens) / envelope.limitTokens) * 100 : 0
  const worst = Math.max(projectedUsdPct, projectedTokenPct)
  if (worst > envelope.hardStopPct) return 'stop'
  if (worst >= envelope.degradeAtPct) return 'degrade'
  return 'ok'
}

export interface GuardDecision {
  allowed: boolean
  policy: 'ok' | 'degrade' | 'stop'
  statuses: EnvelopeStatus[]
  estimateUsd: number
  projectedUsd: number | null
  projectedTokens: number | null
  reason: string | null
  /** The envelope that tripped the stop or the degrade, when one did. */
  envelopeId: string | null
}

/**
 * The hard stop: when spend plus the estimate passes the hard stop of any
 * matching envelope, the call is refused with a reason, so no work starts.
 */
export function guardCall(input: {
  statuses: EnvelopeStatus[]
  estimateUsd: number
  estimateTokens: number
  taskId: string | null
  agent: string | null
}): GuardDecision {
  if (input.statuses.length === 0) {
    return {
      allowed: true,
      policy: 'ok',
      statuses: [],
      estimateUsd: input.estimateUsd,
      projectedUsd: null,
      projectedTokens: null,
      reason: null,
      envelopeId: null,
    }
  }
  let projectedUsd: number | null = null
  let projectedTokens: number | null = null
  for (const status of input.statuses) {
    const projected = status.spendUsd + input.estimateUsd
    const projectedTokensForEnvelope = status.spendTokens + input.estimateTokens
    const limitUsd = (status.envelope.limitUsd * status.envelope.hardStopPct) / 100
    const limitTokens = (status.envelope.limitTokens * status.envelope.hardStopPct) / 100
    projectedUsd = projectedUsd === null ? projected : Math.max(projectedUsd, projected)
    projectedTokens = projectedTokens === null ? projectedTokensForEnvelope : Math.max(projectedTokens, projectedTokensForEnvelope)
    if (projected > limitUsd || projectedTokensForEnvelope > limitTokens) {
      return {
        allowed: false,
        policy: 'stop',
        statuses: input.statuses,
        estimateUsd: input.estimateUsd,
        projectedUsd: projected,
        projectedTokens: projectedTokensForEnvelope,
        envelopeId: status.envelope.id,
        reason: `budget_exceeded: ${status.envelope.id} allows $${status.envelope.limitUsd} and ${status.envelope.limitTokens} tokens at the ${status.envelope.hardStopPct}% stop; spent $${status.spendUsd.toFixed(6)} plus $${input.estimateUsd.toFixed(6)} estimated is $${projected.toFixed(6)} and ${projectedTokensForEnvelope} tokens, so the call is refused and no work starts`,
      }
    }
  }
  const degraded = input.statuses.some(
    (status) =>
      status.state === 'degrade' ||
      projectedState(status.envelope, status.spendUsd, status.spendTokens, input.estimateUsd, input.estimateTokens) ===
        'degrade',
  )
  return {
    allowed: true,
    policy: degraded ? 'degrade' : 'ok',
    statuses: input.statuses,
    estimateUsd: input.estimateUsd,
    projectedUsd,
    projectedTokens,
    envelopeId: degraded
      ? (input.statuses.find(
          (status) =>
            status.state === 'degrade' ||
            projectedState(status.envelope, status.spendUsd, status.spendTokens, input.estimateUsd, input.estimateTokens) ===
              'degrade',
        )?.envelope.id ?? null)
      : null,
    reason: degraded
      ? `budget_degrade: ${input.statuses
          .map((status) => {
            const projectedUsdPct =
              status.envelope.limitUsd > 0
                ? ((status.spendUsd + input.estimateUsd) / status.envelope.limitUsd) * 100
                : 0
            const projectedTokenPct =
              status.envelope.limitTokens > 0
                ? ((status.spendTokens + input.estimateTokens) / status.envelope.limitTokens) * 100
                : 0
            const pct = Math.max(projectedUsdPct, projectedTokenPct)
            return `${status.envelope.id} would reach ${pct.toFixed(2)}% of $${status.envelope.limitUsd}`
          })
          .join(', ')}; use the cheaper tier (model_route with this budget picks the cheapest model)`
      : null,
  }
}
