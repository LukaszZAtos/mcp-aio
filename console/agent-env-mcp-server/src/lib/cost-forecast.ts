/**
 * Predictive token and cost burn-rate forecaster across active agent tokens.
 * Combines recent trace velocity with configured period budgets to project
 * window-end exhaustion, hours-to-limit, top cost drivers, and remediation.
 * Pure ASCII English, zero external dependencies.
 */
import type { TraceEvent } from '../store/traces.js'

export type CostExhaustionRisk = 'healthy' | 'warning' | 'critical' | 'exceeded'

export interface CostForecastBudgetInput {
  tokenId: string
  label?: string | null
  profile?: string | null
  period: 'day' | 'week' | 'month'
  mode: 'report' | 'enforce' | 'log-only'
  limitTokens: number | null
  limitUsd: number | null
  usedTokens: number
  usedUsd: number
  warningPct: number
  windowStartMs: number
  windowEndMs: number
}

export interface TokenCostForecastEntry {
  tokenId: string
  label: string | null
  profile: string | null
  period: 'day' | 'week' | 'month'
  mode: 'report' | 'enforce' | 'log-only'
  usedTokens: number
  limitTokens: number | null
  usedUsd: number
  limitUsd: number | null
  burnTokensPerHour: number
  burnUsdPerHour: number
  remainingHoursInWindow: number
  projectedEndOfWindowTokens: number
  projectedEndOfWindowUsd: number
  projectedTokenPct: number | null
  projectedUsdPct: number | null
  hoursUntilTokenLimitExhausted: number | null
  hoursUntilUsdLimitExhausted: number | null
  exhaustionRisk: CostExhaustionRisk
}

export interface CostDriverEntry {
  tool: string
  calls: number
  tokens: number
  sharePct: number
  estimatedUsd: number
}

export interface CostForecastRecommendation {
  severity: 'high' | 'medium' | 'low'
  code: string
  subject: string
  message: string
  endpoint: string
}

export interface CostForecastReport {
  format: 'mcp-aio-cost-forecast-v1'
  generatedAt: string
  lookbackMinutes: number
  defaultUsdPerMillionTokens: number
  fleet: {
    recentCalls: number
    recentTokens: number
    burnTokensPerHour: number
    burnUsdPerHour: number
    projectedDailyTokens: number
    projectedDailyUsd: number
    configuredBudgets: number
    exceededCount: number
    criticalCount: number
    warningCount: number
    healthyCount: number
  }
  tokens: TokenCostForecastEntry[]
  topCostDrivers: CostDriverEntry[]
  recommendations: CostForecastRecommendation[]
}

const RISK_ORDER: Readonly<Record<CostExhaustionRisk, number>> = {
  exceeded: 0,
  critical: 1,
  warning: 2,
  healthy: 3,
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

function estimateEventTokens(event: TraceEvent): number {
  if (typeof event.tokens === 'number' && Number.isFinite(event.tokens) && event.tokens >= 0) {
    return event.tokens
  }
  if (typeof event.resultTokens === 'number' && Number.isFinite(event.resultTokens) && event.resultTokens >= 0) {
    return event.resultTokens
  }
  if (typeof event.outputChars === 'number' && Number.isFinite(event.outputChars) && event.outputChars > 0) {
    return Math.ceil(event.outputChars / 4)
  }
  return 0
}

export function buildCostForecastReport(input: {
  events: readonly TraceEvent[]
  budgets: readonly CostForecastBudgetInput[]
  nowMs?: number
  lookbackMinutes?: number
  defaultUsdPerMillionTokens?: number
}): CostForecastReport {
  const nowMs = input.nowMs ?? Date.now()
  const lookbackMinutes = Math.max(5, Math.min(1440, Math.round(input.lookbackMinutes ?? 60)))
  const usdPerMTok = Math.max(
    0.01,
    Math.min(500, Number.isFinite(input.defaultUsdPerMillionTokens) ? input.defaultUsdPerMillionTokens! : 3.0),
  )
  const lookbackStartMs = nowMs - lookbackMinutes * 60_000
  const lookbackHours = lookbackMinutes / 60

  const tokensByTokenId = new Map<string, number>()
  const driverStats = new Map<string, { calls: number; tokens: number }>()
  let recentCalls = 0
  let recentTokens = 0

  for (const event of input.events) {
    if (event.kind !== 'tool') continue
    const tsMs = Date.parse(event.ts)
    if (!Number.isFinite(tsMs) || tsMs <= lookbackStartMs || tsMs > nowMs) continue
    const tok = estimateEventTokens(event)
    recentCalls += 1
    recentTokens += tok

    if (event.tokenId && event.tokenId.trim()) {
      const tid = event.tokenId.trim()
      tokensByTokenId.set(tid, (tokensByTokenId.get(tid) ?? 0) + tok)
    }

    if (event.tool) {
      const agg = driverStats.get(event.tool) ?? { calls: 0, tokens: 0 }
      agg.calls += 1
      agg.tokens += tok
      driverStats.set(event.tool, agg)
    }
  }

  const fleetBurnTokensPerHour = round2(recentTokens / lookbackHours)
  const fleetBurnUsdPerHour = round6((fleetBurnTokensPerHour / 1_000_000) * usdPerMTok)

  const tokens: TokenCostForecastEntry[] = []
  let exceededCount = 0
  let criticalCount = 0
  let warningCount = 0
  let healthyCount = 0

  for (const b of input.budgets) {
    const recentTok = tokensByTokenId.get(b.tokenId) ?? 0
    const burnTokensPerHour = round2(recentTok / lookbackHours)
    const burnUsdPerHour = round6((burnTokensPerHour / 1_000_000) * usdPerMTok)
    const remainingHoursInWindow = round2(Math.max(0, (b.windowEndMs - nowMs) / 3_600_000))
    const projectedEndOfWindowTokens = Math.round(b.usedTokens + burnTokensPerHour * remainingHoursInWindow)
    const projectedEndOfWindowUsd = round6(b.usedUsd + burnUsdPerHour * remainingHoursInWindow)
    const projectedTokenPct =
      b.limitTokens !== null && b.limitTokens > 0
        ? round2((projectedEndOfWindowTokens / b.limitTokens) * 100)
        : null
    const projectedUsdPct =
      b.limitUsd !== null && b.limitUsd > 0
        ? round2((projectedEndOfWindowUsd / b.limitUsd) * 100)
        : null
    const hoursUntilTokenLimitExhausted =
      b.limitTokens !== null
        ? b.usedTokens >= b.limitTokens
          ? 0
          : burnTokensPerHour > 0
            ? round2((b.limitTokens - b.usedTokens) / burnTokensPerHour)
            : null
        : null
    const hoursUntilUsdLimitExhausted =
      b.limitUsd !== null
        ? b.usedUsd >= b.limitUsd
          ? 0
          : burnUsdPerHour > 0
            ? round2((b.limitUsd - b.usedUsd) / burnUsdPerHour)
            : null
        : null

    let exhaustionRisk: CostExhaustionRisk = 'healthy'
    if (
      (b.limitTokens !== null && b.usedTokens >= b.limitTokens) ||
      (b.limitUsd !== null && b.usedUsd >= b.limitUsd)
    ) {
      exhaustionRisk = 'exceeded'
      exceededCount += 1
    } else if (
      (projectedTokenPct !== null && projectedTokenPct >= 100) ||
      (projectedUsdPct !== null && projectedUsdPct >= 100) ||
      (hoursUntilTokenLimitExhausted !== null && hoursUntilTokenLimitExhausted <= 2) ||
      (hoursUntilUsdLimitExhausted !== null && hoursUntilUsdLimitExhausted <= 2)
    ) {
      exhaustionRisk = 'critical'
      criticalCount += 1
    } else if (
      (projectedTokenPct !== null && projectedTokenPct >= b.warningPct) ||
      (projectedUsdPct !== null && projectedUsdPct >= b.warningPct) ||
      (hoursUntilTokenLimitExhausted !== null && hoursUntilTokenLimitExhausted <= 6) ||
      (hoursUntilUsdLimitExhausted !== null && hoursUntilUsdLimitExhausted <= 6)
    ) {
      exhaustionRisk = 'warning'
      warningCount += 1
    } else {
      healthyCount += 1
    }

    tokens.push({
      tokenId: b.tokenId,
      label: b.label ?? null,
      profile: b.profile ?? null,
      period: b.period,
      mode: b.mode,
      usedTokens: b.usedTokens,
      limitTokens: b.limitTokens,
      usedUsd: round6(b.usedUsd),
      limitUsd: b.limitUsd,
      burnTokensPerHour,
      burnUsdPerHour,
      remainingHoursInWindow,
      projectedEndOfWindowTokens,
      projectedEndOfWindowUsd,
      projectedTokenPct,
      projectedUsdPct,
      hoursUntilTokenLimitExhausted,
      hoursUntilUsdLimitExhausted,
      exhaustionRisk,
    })
  }

  tokens.sort((a, b) => {
    const riskDiff = RISK_ORDER[a.exhaustionRisk] - RISK_ORDER[b.exhaustionRisk]
    if (riskDiff !== 0) return riskDiff
    if (b.burnTokensPerHour !== a.burnTokensPerHour) return b.burnTokensPerHour - a.burnTokensPerHour
    return a.tokenId.localeCompare(b.tokenId)
  })

  const topCostDrivers: CostDriverEntry[] = [...driverStats.entries()]
    .map(([tool, agg]) => ({
      tool,
      calls: agg.calls,
      tokens: agg.tokens,
      sharePct: recentTokens > 0 ? round2((agg.tokens / recentTokens) * 100) : 0,
      estimatedUsd: round6((agg.tokens / 1_000_000) * usdPerMTok),
    }))
    .sort((a, b) => b.tokens - a.tokens || a.tool.localeCompare(b.tool))
    .slice(0, 10)

  const recommendations: CostForecastRecommendation[] = []
  for (const entry of tokens) {
    if (entry.exhaustionRisk === 'exceeded' || entry.exhaustionRisk === 'critical') {
      if (entry.mode !== 'enforce') {
        recommendations.push({
          severity: 'high',
          code: 'budget_enforce_recommended',
          subject: entry.label ?? entry.tokenId,
          message: `Token "${entry.label ?? entry.tokenId}" is ${entry.exhaustionRisk} in report-only mode; switch budget mode to enforce or tighten loop guard.`,
          endpoint: '/api/tokens',
        })
      }
      if (entry.profile === 'full' || entry.profile === 'research') {
        recommendations.push({
          severity: 'medium',
          code: 'profile_rightsize_gateway',
          subject: entry.label ?? entry.tokenId,
          message: `Token "${entry.label ?? entry.tokenId}" uses "${entry.profile}" profile while burning ${entry.burnTokensPerHour} tokens/h; consider gateway profile to cut schema overhead.`,
          endpoint: '/api/tokens',
        })
      }
    }
  }

  const topDriver = topCostDrivers[0]
  if (topDriver && topDriver.sharePct >= 40 && recentTokens >= 20_000) {
    recommendations.push({
      severity: 'medium',
      code: 'dominant_tool_cost_driver',
      subject: topDriver.tool,
      message: `Tool "${topDriver.tool}" drives ${topDriver.sharePct}% of recent token spend (${topDriver.tokens} tokens). Consider enabling gateway cache or compact outputs.`,
      endpoint: '/api/operator/gateway-cache',
    })
  }

  return {
    format: 'mcp-aio-cost-forecast-v1',
    generatedAt: new Date(nowMs).toISOString(),
    lookbackMinutes,
    defaultUsdPerMillionTokens: usdPerMTok,
    fleet: {
      recentCalls,
      recentTokens,
      burnTokensPerHour: fleetBurnTokensPerHour,
      burnUsdPerHour: fleetBurnUsdPerHour,
      projectedDailyTokens: Math.round(fleetBurnTokensPerHour * 24),
      projectedDailyUsd: round6(fleetBurnUsdPerHour * 24),
      configuredBudgets: tokens.length,
      exceededCount,
      criticalCount,
      warningCount,
      healthyCount,
    },
    tokens,
    topCostDrivers,
    recommendations,
  }
}
