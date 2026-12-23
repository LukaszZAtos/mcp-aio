import type { OutcomeRecord } from '../store/outcomes.js'
import type { TokenPublicRecord } from '../store/tokens.js'
import type { TraceEvent } from '../store/traces.js'
import { tokenBudgetWindow, type TokenBudgetConfig } from './token-period-budget.js'

export const DEFAULT_BLENDED_USD_PER_MTOK = 3.0

export interface PeriodValueReport {
  generatedAt: string
  days: number
  windowStartIso: string
  windowEndIso: string
  pricingBasis: {
    defaultBlendedUsdPerMTok: number
    note: string
  }
  metrics: {
    totalCalls: number
    okCalls: number
    errorCalls: number
    successRatePct: number | null
    p50DurationMs: number | null
    p95DurationMs: number | null
    outcomes: {
      total: number
      success: number
      partial: number
      failed: number
      unknown: number
      verifiedRatePct: number | null
    }
    tokens: {
      total: number
      measuredCount: number
      estimatedCount: number
    }
    estimatedCostUsd: number
    costPerVerifiedOutcomeUsd: number | null
  }
  topTools: Array<{
    tool: string
    calls: number
    errors: number
    tokens: number
    p95Ms: number | null
  }>
  topFailures: Array<{
    tool: string
    count: number
    lastAt: string
  }>
  recommendations: string[]
}

export interface AgentPanelEntry {
  tokenId: string
  label: string
  role: string
  mcpProfile: string | null
  active: boolean
  expired: boolean
  revoked: boolean
  expiresAt: string | null
  lastUsedAt: string | null
  activity: {
    calls: number
    errors: number
    errorRatePct: number | null
    tokens: number
    estimatedCostUsd: number
    topTools: string[]
  }
  budget: {
    period: string
    mode: string
    limitTokens: number | null
    limitUsd: number | null
    tokenUtilizationPct: number | null
    costUtilizationPct: number | null
    warningPct: number
    overBudget: boolean
  } | null
  status: 'healthy' | 'warning' | 'over_budget' | 'inactive' | 'revoked'
}

export interface AgentPanelReport {
  generatedAt: string
  days: number
  windowStartIso: string
  windowEndIso: string
  summary: {
    totalAgents: number
    healthy: number
    warning: number
    overBudget: number
    inactive: number
    revoked: number
    totalCalls: number
    totalTokens: number
    totalEstimatedCostUsd: number
  }
  agents: AgentPanelEntry[]
}

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round(sorted[idx] ?? 0)
}

function roundUsd(amount: number): number {
  return Math.round(amount * 1_000_000) / 1_000_000
}

function roundPct(num: number, denom: number): number | null {
  if (denom <= 0) return null
  return Math.round((num / denom) * 10_000) / 100
}

function estimateUsdForTokens(tokens: number, budget: TokenBudgetConfig | null): number {
  if (tokens <= 0) return 0
  let rate = DEFAULT_BLENDED_USD_PER_MTOK
  if (budget) {
    if (typeof budget.inputUsdPerMTok === 'number' && typeof budget.outputUsdPerMTok === 'number') {
      rate = (budget.inputUsdPerMTok + budget.outputUsdPerMTok) / 2
    } else if (typeof budget.inputUsdPerMTok === 'number') {
      rate = budget.inputUsdPerMTok
    } else if (typeof budget.outputUsdPerMTok === 'number') {
      rate = budget.outputUsdPerMTok
    }
  }
  return (tokens / 1_000_000) * rate
}

function inWindow(iso: string | undefined, startMs: number, endMs: number): boolean {
  if (!iso) return false
  const ms = Date.parse(iso)
  return Number.isFinite(ms) && ms >= startMs && ms <= endMs
}

/** Usage of one token inside a period window; the end is exclusive, like the budget counter. */
function tokenUsageInPeriod(
  traces: TraceEvent[],
  tokenId: string,
  startMs: number,
  endMs: number,
): { calls: number; errors: number; tokens: number; toolCounts: Map<string, number> } {
  const agg = { calls: 0, errors: 0, tokens: 0, toolCounts: new Map<string, number>() }
  for (const ev of traces) {
    if (ev.tokenId !== tokenId) continue
    const ms = Date.parse(ev.ts)
    if (!Number.isFinite(ms) || ms < startMs || ms >= endMs) continue
    agg.calls++
    if (ev.status === 'error') agg.errors++
    const tok = typeof ev.tokens === 'number' && Number.isFinite(ev.tokens) && ev.tokens > 0 ? ev.tokens : 0
    agg.tokens += tok
    if (ev.tool) agg.toolCounts.set(ev.tool, (agg.toolCounts.get(ev.tool) ?? 0) + 1)
  }
  return agg
}

export function buildPeriodValueReport(opts: {
  days: number
  nowMs?: number
  traces: TraceEvent[]
  outcomes: OutcomeRecord[]
  tokensWithBudgets: Array<{ record: TokenPublicRecord; budget: TokenBudgetConfig | null }>
}): PeriodValueReport {
  const days = Math.max(1, Math.min(Math.trunc(opts.days || 7), 90))
  const endMs = opts.nowMs ?? Date.now()
  const startMs = endMs - days * 86_400_000

  const budgetByToken = new Map<string, TokenBudgetConfig | null>()
  for (const item of opts.tokensWithBudgets) {
    budgetByToken.set(item.record.id, item.budget)
  }

  const windowTraces = opts.traces.filter((t) => inWindow(t.ts, startMs, endMs))
  const windowOutcomes = opts.outcomes.filter((o) => inWindow(o.at, startMs, endMs))

  let okCalls = 0
  let errorCalls = 0
  let totalTokens = 0
  let measuredCount = 0
  let estimatedCount = 0
  let totalCostUsd = 0
  const durations: number[] = []

  const toolStats = new Map<
    string,
    { calls: number; errors: number; tokens: number; durations: number[]; lastErrorAt: string }
  >()

  for (const ev of windowTraces) {
    if (ev.status === 'ok') okCalls++
    else errorCalls++
    if (typeof ev.durationMs === 'number' && Number.isFinite(ev.durationMs) && ev.durationMs >= 0) {
      durations.push(ev.durationMs)
    }
    const tok = typeof ev.tokens === 'number' && Number.isFinite(ev.tokens) && ev.tokens > 0 ? ev.tokens : 0
    totalTokens += tok
    if (ev.tokensMeasured === true) measuredCount++
    else if (tok > 0) estimatedCount++

    const budget = ev.tokenId ? (budgetByToken.get(ev.tokenId) ?? null) : null
    totalCostUsd += estimateUsdForTokens(tok, budget)

    const toolName = ev.tool || ev.kind || 'unknown'
    const stats = toolStats.get(toolName) ?? { calls: 0, errors: 0, tokens: 0, durations: [], lastErrorAt: '' }
    stats.calls++
    if (ev.status === 'error') {
      stats.errors++
      if (ev.ts > stats.lastErrorAt) stats.lastErrorAt = ev.ts
    }
    stats.tokens += tok
    if (typeof ev.durationMs === 'number' && Number.isFinite(ev.durationMs) && ev.durationMs >= 0) {
      stats.durations.push(ev.durationMs)
    }
    toolStats.set(toolName, stats)
  }

  const outcomeCounts = {
    total: windowOutcomes.length,
    success: windowOutcomes.filter((o) => o.outcome === 'success').length,
    partial: windowOutcomes.filter((o) => o.outcome === 'partial').length,
    failed: windowOutcomes.filter((o) => o.outcome === 'failed').length,
    unknown: windowOutcomes.filter((o) => o.outcome === 'unknown').length,
  }

  const totalCalls = windowTraces.length
  const estimatedCostUsd = roundUsd(totalCostUsd)
  const costPerVerifiedOutcomeUsd =
    outcomeCounts.success > 0 ? roundUsd(estimatedCostUsd / outcomeCounts.success) : null

  const topTools = [...toolStats.entries()]
    .map(([tool, s]) => ({
      tool,
      calls: s.calls,
      errors: s.errors,
      tokens: s.tokens,
      p95Ms: percentile(s.durations, 95),
    }))
    .sort((a, b) => b.calls - a.calls)
    .slice(0, 10)

  const topFailures = [...toolStats.entries()]
    .filter(([, s]) => s.errors > 0)
    .map(([tool, s]) => ({
      tool,
      count: s.errors,
      lastAt: s.lastErrorAt,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)

  const recommendations: string[] = []
  if (totalCalls === 0) {
    recommendations.push('No tool calls recorded in this window; verify client traffic or widen days.')
  } else {
    const worstFailure = topFailures[0]
    if (worstFailure && worstFailure.count >= 3) {
      recommendations.push(`Investigate recurring errors in "${worstFailure.tool}" (${worstFailure.count} failures).`)
    }
    if (estimatedCount > measuredCount && totalTokens > 0) {
      recommendations.push('More calls use estimated token counts than measured tokenizer counts.')
    }
    if (outcomeCounts.total === 0) {
      recommendations.push('No verified outcomes recorded in this window; attach outcome_record evidence to track ROI.')
    } else if (outcomeCounts.success < outcomeCounts.failed) {
      recommendations.push('Failed outcomes outnumber verified successes; review recent error traces.')
    }
  }

  const panel = buildAgentPanelReport(opts)
  const overBudgetCount = panel.summary.overBudget
  if (overBudgetCount > 0) {
    recommendations.push(`${overBudgetCount} token/agent account(s) exceeded configured period budget.`)
  }

  return {
    generatedAt: new Date(endMs).toISOString(),
    days,
    windowStartIso: new Date(startMs).toISOString(),
    windowEndIso: new Date(endMs).toISOString(),
    pricingBasis: {
      defaultBlendedUsdPerMTok: DEFAULT_BLENDED_USD_PER_MTOK,
      note: 'Uses per-token input/output rates when configured on the token budget, otherwise the blended default estimate.',
    },
    metrics: {
      totalCalls,
      okCalls,
      errorCalls,
      successRatePct: roundPct(okCalls, totalCalls),
      p50DurationMs: percentile(durations, 50),
      p95DurationMs: percentile(durations, 95),
      outcomes: {
        ...outcomeCounts,
        verifiedRatePct: roundPct(outcomeCounts.success, outcomeCounts.total),
      },
      tokens: {
        total: totalTokens,
        measuredCount,
        estimatedCount,
      },
      estimatedCostUsd,
      costPerVerifiedOutcomeUsd,
    },
    topTools,
    topFailures,
    recommendations,
  }
}

export function buildAgentPanelReport(opts: {
  days: number
  nowMs?: number
  traces: TraceEvent[]
  outcomes: OutcomeRecord[]
  tokensWithBudgets: Array<{ record: TokenPublicRecord; budget: TokenBudgetConfig | null }>
}): AgentPanelReport {
  const days = Math.max(1, Math.min(Math.trunc(opts.days || 7), 90))
  const endMs = opts.nowMs ?? Date.now()
  const startMs = endMs - days * 86_400_000

  const windowTraces = opts.traces.filter((t) => inWindow(t.ts, startMs, endMs))
  const byToken = new Map<string, { calls: number; errors: number; tokens: number; toolCounts: Map<string, number> }>()

  for (const ev of windowTraces) {
    if (!ev.tokenId) continue
    const agg = byToken.get(ev.tokenId) ?? { calls: 0, errors: 0, tokens: 0, toolCounts: new Map() }
    agg.calls++
    if (ev.status === 'error') agg.errors++
    const tok = typeof ev.tokens === 'number' && Number.isFinite(ev.tokens) && ev.tokens > 0 ? ev.tokens : 0
    agg.tokens += tok
    if (ev.tool) {
      agg.toolCounts.set(ev.tool, (agg.toolCounts.get(ev.tool) ?? 0) + 1)
    }
    byToken.set(ev.tokenId, agg)
  }

  let totalCalls = 0
  let totalTokens = 0
  let totalCostUsd = 0

  const agents: AgentPanelEntry[] = opts.tokensWithBudgets.map(({ record, budget }) => {
    const agg = byToken.get(record.id) ?? { calls: 0, errors: 0, tokens: 0, toolCounts: new Map() }
    const estimatedCostUsd = roundUsd(estimateUsdForTokens(agg.tokens, budget))
    totalCalls += agg.calls
    totalTokens += agg.tokens
    totalCostUsd += estimatedCostUsd

    const topTools = [...agg.toolCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name]) => name)

    let budgetView: AgentPanelEntry['budget'] = null
    let overBudget = false
    let nearLimit = false
    if (budget) {
      // Budget limits apply to one budget period (day/week/month), so compare the usage
      // of the current period with the limit, never the whole report window.
      const periodWindow = tokenBudgetWindow(budget.period, endMs)
      const periodAgg = tokenUsageInPeriod(opts.traces, record.id, periodWindow.windowStartMs, periodWindow.windowEndMs)
      const periodCostUsd = roundUsd(estimateUsdForTokens(periodAgg.tokens, budget))
      const tokenUtilizationPct = budget.limitTokens !== null ? roundPct(periodAgg.tokens, budget.limitTokens) : null
      const costUtilizationPct = budget.limitUsd !== null ? roundPct(periodCostUsd, budget.limitUsd) : null
      overBudget =
        (budget.limitTokens !== null && periodAgg.tokens > budget.limitTokens) ||
        (budget.limitUsd !== null && periodCostUsd > budget.limitUsd)
      const warnPct = budget.warningPct ?? 80
      nearLimit =
        (tokenUtilizationPct !== null && tokenUtilizationPct >= warnPct) ||
        (costUtilizationPct !== null && costUtilizationPct >= warnPct)
      budgetView = {
        period: budget.period,
        mode: budget.mode,
        limitTokens: budget.limitTokens,
        limitUsd: budget.limitUsd,
        tokenUtilizationPct,
        costUtilizationPct,
        warningPct: warnPct,
        overBudget,
      }
    }

    const revoked = Boolean(record.revokedAt)
    const status: AgentPanelEntry['status'] = revoked
      ? 'revoked'
      : overBudget
        ? 'over_budget'
        : nearLimit || (agg.calls >= 3 && agg.errors / agg.calls >= 0.25)
          ? 'warning'
          : agg.calls === 0
            ? 'inactive'
            : 'healthy'

    // Never include token prefix, hash or secret material.
    return {
      tokenId: record.id,
      label: record.label,
      role: record.role,
      mcpProfile: record.mcpProfile ?? null,
      active: Boolean(record.active),
      expired: Boolean(record.expired),
      revoked,
      expiresAt: record.expiresAt ?? null,
      lastUsedAt: record.lastUsedAt ?? null,
      activity: {
        calls: agg.calls,
        errors: agg.errors,
        errorRatePct: roundPct(agg.errors, agg.calls),
        tokens: agg.tokens,
        estimatedCostUsd,
        topTools,
      },
      budget: budgetView,
      status,
    }
  })

  agents.sort((a, b) => b.activity.calls - a.activity.calls)

  return {
    generatedAt: new Date(endMs).toISOString(),
    days,
    windowStartIso: new Date(startMs).toISOString(),
    windowEndIso: new Date(endMs).toISOString(),
    summary: {
      totalAgents: agents.length,
      healthy: agents.filter((a) => a.status === 'healthy').length,
      warning: agents.filter((a) => a.status === 'warning').length,
      overBudget: agents.filter((a) => a.status === 'over_budget').length,
      inactive: agents.filter((a) => a.status === 'inactive').length,
      revoked: agents.filter((a) => a.status === 'revoked').length,
      totalCalls,
      totalTokens,
      totalEstimatedCostUsd: roundUsd(totalCostUsd),
    },
    agents,
  }
}
