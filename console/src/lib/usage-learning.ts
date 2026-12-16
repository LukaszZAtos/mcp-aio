/**
 * Read-only view model for GET /api/usage-learning.
 *
 * The live endpoint returns the same report as the `usage_learning_report`
 * tool. This helper keeps the empty-state check and the token-waste estimate
 * out of the view so tests can cover both without a browser.
 */

export interface UsageReportToolRow {
  tool: string
  calls: number
  errors: number
  resultTokens: number
  avgResultTokens: number
  lastUsed: string | null
  weight: number
}

export interface UsageZeroHitQuery {
  query: string
  ts: string
}

export interface UsageTransitionPair {
  from: string
  to: string
  count: number
  weight?: number
  share?: number
  lastSeen?: string
}

export interface UsageTransitionHint {
  enabled?: boolean
  minObservations?: number
  leadRatio?: number
  maxGapMs?: number
  shown?: number
  followed?: number
  missed?: number
  expired?: number
  followedRate?: number
  estimatedStepsSaved?: number
}

export interface UsageTransitions {
  totalPairs?: number
  pairs?: UsageTransitionPair[]
  hint?: UsageTransitionHint
}

export interface UsageLearningApiReport {
  generatedAt: string
  enabled: boolean
  rankingEnabled: boolean
  file: string
  config: {
    rankingWeight: number
    decayHalfLifeMs: number
    ttlMs: number
    maxBytes: number
    pinLimit: number
  }
  totals: {
    toolsUsed: number
    calls: number
    queries: number
    zeroResultQueries: number
    top1: number
    top3: number
    later: number
    none: number
  }
  topTokenTools: UsageReportToolRow[]
  usage: UsageReportToolRow[]
  zeroHitQueries: UsageZeroHitQuery[]
  neverUsedTools: string[]
  queryClasses: AlignLeftUnknown[]
  recentQueries: AlignLeftUnknown[]
  ranking: {
    pinned: string[]
    weight: number
    decayHalfLifeMs: number
  }
  /** R63: optional so an older API or a disabled store still reads cleanly. */
  transitions?: UsageTransitions | null
}

type AlignLeftUnknown = Record<string, unknown>

export interface UsageLearningApiResponse extends UsageLearningApiReport {
  ok: boolean
}

export interface UsageTransitionPairSummary {
  from: string
  to: string
  count: number
}

export interface UsageTransitionHintSummary {
  enabled: boolean
  shown: number
  followed: number
  missed: number
  expired: number
  followedRate: number
  estimatedStepsSaved: number
}

export interface UsageTransitionsSummary {
  totalPairs: number
  pairs: UsageTransitionPairSummary[]
  hint: UsageTransitionHintSummary
}

export interface UsageLearningLiveSummary {
  isEmpty: boolean
  enabled: boolean
  rankingEnabled: boolean
  generatedAt: string
  totalCalls: number
  totalQueries: number
  toolsUsed: number
  topTools: UsageReportToolRow[]
  neverUsedCount: number
  neverUsedSample: string[]
  zeroHitCount: number
  zeroHitQueries: UsageZeroHitQuery[]
  missedTop1Queries: number
  avgSearchTokens: number
  wastedTokensEstimate: number
  transitions: UsageTransitionsSummary | null
}

const TOP_TOOLS_LIMIT = 10
const NEVER_USED_SAMPLE_LIMIT = 12
const ZERO_HITS_LIMIT = 10
const TRANSITION_PAIRS_LIMIT = 20

function nonNegativeNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0
}

/** Defensive read of the optional R63 `transitions` block. */
export function readTransitions(raw: unknown): UsageTransitionsSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const source = raw as Record<string, unknown>
  const rawPairs = Array.isArray(source.pairs) ? source.pairs : []
  const pairs: UsageTransitionPairSummary[] = []
  for (const item of rawPairs) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const row = item as Record<string, unknown>
    if (typeof row.from !== 'string' || !row.from || typeof row.to !== 'string' || !row.to) continue
    pairs.push({ from: row.from, to: row.to, count: nonNegativeNumber(row.count) })
    if (pairs.length >= TRANSITION_PAIRS_LIMIT) break
  }
  const rawHint =
    source.hint && typeof source.hint === 'object' && !Array.isArray(source.hint)
      ? (source.hint as Record<string, unknown>)
      : {}
  const hint: UsageTransitionHintSummary = {
    enabled: rawHint.enabled !== false,
    shown: nonNegativeNumber(rawHint.shown),
    followed: nonNegativeNumber(rawHint.followed),
    missed: nonNegativeNumber(rawHint.missed),
    expired: nonNegativeNumber(rawHint.expired),
    followedRate: Math.min(1, nonNegativeNumber(rawHint.followedRate)),
    estimatedStepsSaved: nonNegativeNumber(rawHint.estimatedStepsSaved),
  }
  const totalPairs = Math.max(nonNegativeNumber(source.totalPairs), pairs.length)
  return { totalPairs, pairs, hint }
}

export function isUsageLearningEmpty(report: UsageLearningApiReport): boolean {
  return (
    report.totals.calls === 0 &&
    report.totals.queries === 0 &&
    report.usage.length === 0 &&
    report.zeroHitQueries.length === 0
  )
}

export function summarizeLiveUsage(report: UsageLearningApiReport): UsageLearningLiveSummary {
  const empty = isUsageLearningEmpty(report)
  const topTools = [...report.usage]
    .sort((a, b) => b.calls - a.calls || b.resultTokens - a.resultTokens || a.tool.localeCompare(b.tool))
    .slice(0, TOP_TOOLS_LIMIT)
  const neverUsedTools = Array.isArray(report.neverUsedTools) ? report.neverUsedTools : []
  const zeroHitQueries = Array.isArray(report.zeroHitQueries) ? report.zeroHitQueries : []
  const missedTop1Queries = Math.max(0, report.totals.queries - report.totals.top1)
  const searchRow = report.usage.find((row) => row.tool === 'tool_search')
  const avgSearchTokens = Math.max(0, searchRow?.avgResultTokens ?? 0)
  const wastedTokensEstimate = Math.round(missedTop1Queries * avgSearchTokens)
  return {
    isEmpty: empty,
    enabled: report.enabled === true,
    rankingEnabled: report.rankingEnabled === true,
    generatedAt: report.generatedAt,
    totalCalls: report.totals.calls,
    totalQueries: report.totals.queries,
    toolsUsed: report.totals.toolsUsed,
    topTools,
    neverUsedCount: neverUsedTools.length,
    neverUsedSample: neverUsedTools.slice(0, NEVER_USED_SAMPLE_LIMIT),
    zeroHitCount: report.totals.zeroResultQueries,
    zeroHitQueries: zeroHitQueries.slice(0, ZERO_HITS_LIMIT),
    missedTop1Queries,
    avgSearchTokens,
    wastedTokensEstimate,
    transitions: readTransitions(report.transitions),
  }
}
