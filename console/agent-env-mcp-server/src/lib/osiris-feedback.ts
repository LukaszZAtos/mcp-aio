/**
 * R529: osiris-lite feedback loop.
 *
 * Tool calls whose name starts with `osiris_` are collected from MCP-AIO trace
 * events and from external observability feedback reports. The read model
 * shows usage (calls), errors, tokens and estimated or reported cost per
 * tool, and turns repeated errors and high cost into development
 * recommendations for MCP-AIO itself. Existing tools and stores are read-only
 * here; no call is replayed or sent to an outside service.
 */
import type { TraceEvent } from '../store/traces.js'
import type { ObservabilityFeedbackCall, ObservabilityFeedbackReport } from '../store/observability-feedback.js'
import type { ObservabilityTask } from '../store/observability-tasks.js'
import { redactText } from './redact.js'

export const OSIRIS_FEEDBACK_FORMAT = 'mcp-aio-osiris-feedback-v1' as const
export const OSIRIS_TOOL_PREFIX = 'osiris_'
export const OSIRIS_ERROR_MIN_COUNT = 3
export const OSIRIS_ERROR_RATE_MIN = 0.3
export const OSIRIS_COST_MIN_USD = 0.01
export const OSIRIS_TOKENS_MIN = 50_000
export const OSIRIS_AVG_TOKENS_MIN = 20_000

export interface OsirisToolRow {
  tool: string
  calls: number
  errors: number
  errorRate: number
  tokens: number
  costUsd: number
  avgDurationMs: number | null
  p95DurationMs: number
  lastCallAt: string | null
  topError: string | null
  topErrorCount: number
}

export interface OsirisDevelopmentRecommendation {
  id: string
  kind: 'osiris_error_pattern' | 'osiris_cost_hotspot'
  severity: 'high' | 'medium' | 'low'
  subject: string
  reason: string
  action: string
  numbers: Record<string, number | string | null>
}

export interface OsirisFeedbackReadModel {
  format: typeof OSIRIS_FEEDBACK_FORMAT
  generatedAt: string
  window: { minutes: number; startAt: string; endAt: string }
  pricing: { costPerMillionTokensUsd: number; note: string }
  summary: {
    calls: number
    errors: number
    errorRate: number
    tokens: number
    costUsd: number
    tools: number
    sources: string[]
  }
  tools: OsirisToolRow[]
  recommendations: OsirisDevelopmentRecommendation[]
}

function normalizeOsirisError(value: string | undefined): { key: string; text: string } | null {
  if (typeof value !== 'string') return null
  const text = redactText(value).replace(/\s+/g, ' ').trim().slice(0, 500)
  if (!text) return null
  return { key: text.toLowerCase(), text }
}

export function isOsirisToolName(tool: string | null | undefined): boolean {
  return typeof tool === 'string' && tool.trim().startsWith(OSIRIS_TOOL_PREFIX)
}

function round(value: number, digits = 4): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round(sorted[index] ?? 0)
}

interface CallObs {
  tool: string
  tsMs: number
  ok: boolean
  durationMs?: number
  tokens: number
  costUsd: number
  errorText?: string
  source: string
}

function callFromTrace(event: TraceEvent, ratePerMillion: number): CallObs | null {
  if (event.kind !== 'tool' || !isOsirisToolName(event.tool)) return null
  const tsMs = Date.parse(event.ts)
  if (!Number.isFinite(tsMs)) return null
  const tokensRaw = typeof event.tokens === 'number' && Number.isFinite(event.tokens) && event.tokens > 0
    ? event.tokens
    : typeof event.resultTokens === 'number' && Number.isFinite(event.resultTokens) && event.resultTokens > 0
      ? event.resultTokens
      : 0
  const metaCost = typeof event.meta?.costUsd === 'number' && Number.isFinite(event.meta.costUsd) && event.meta.costUsd >= 0
    ? event.meta.costUsd
    : null
  const errorText = event.status === 'error'
    ? (typeof event.error === 'string' ? event.error : 'error')
    : undefined
  return {
    tool: event.tool!.trim().slice(0, 128),
    tsMs,
    ok: !(event.status === 'error' || event.meta?.failure === true),
    ...(typeof event.durationMs === 'number' && Number.isFinite(event.durationMs) && event.durationMs >= 0 ? { durationMs: event.durationMs } : {}),
    tokens: Math.round(tokensRaw),
    costUsd: metaCost ?? (tokensRaw * ratePerMillion) / 1_000_000,
    ...(errorText ? { errorText: redactText(errorText).slice(0, 500) } : {}),
    source: 'trace',
  }
}

function callFromFeedback(call: ObservabilityFeedbackCall, report: ObservabilityFeedbackReport, ratePerMillion: number): CallObs | null {
  if (!isOsirisToolName(call.tool)) return null
  const tsMs = Date.parse(call.time)
  if (!Number.isFinite(tsMs)) return null
  const tokens = typeof call.tokens === 'number' && Number.isFinite(call.tokens) && call.tokens > 0 ? Math.round(call.tokens) : 0
  const costUsd = typeof call.costUsd === 'number' && Number.isFinite(call.costUsd) && call.costUsd >= 0
    ? call.costUsd
    : (tokens * ratePerMillion) / 1_000_000
  return {
    tool: call.tool.trim().slice(0, 128),
    tsMs,
    ok: call.result === 'ok',
    ...(typeof call.durationMs === 'number' && Number.isFinite(call.durationMs) && call.durationMs >= 0 ? { durationMs: call.durationMs } : {}),
    tokens,
    costUsd,
    ...(call.error ? { errorText: redactText(call.error).slice(0, 500) } : {}),
    source: report.source,
  }
}

export function buildOsirisFeedbackReadModel(
  events: readonly TraceEvent[],
  reports: readonly ObservabilityFeedbackReport[],
  options: { nowMs?: number; windowMinutes?: number; costPerMillionTokensUsd?: number } = {},
): OsirisFeedbackReadModel {
  const nowMs = options.nowMs ?? Date.now()
  const windowMinutes = Math.max(1, Math.min(525_600, Math.round(options.windowMinutes ?? 1440)))
  const ratePerMillion = Math.max(0, Math.min(1000, options.costPerMillionTokensUsd ?? 0.6))
  const startMs = nowMs - windowMinutes * 60_000
  const observations: CallObs[] = []
  for (const event of events) {
    const obs = callFromTrace(event, ratePerMillion)
    if (obs && obs.tsMs >= startMs && obs.tsMs <= nowMs) observations.push(obs)
  }
  for (const report of reports) {
    for (const call of report.calls) {
      const obs = callFromFeedback(call, report, ratePerMillion)
      if (obs && obs.tsMs >= startMs && obs.tsMs <= nowMs) observations.push(obs)
    }
  }
  const byTool = new Map<string, CallObs[]>()
  const sources = new Set<string>()
  for (const obs of observations) {
    const list = byTool.get(obs.tool) ?? []
    list.push(obs)
    byTool.set(obs.tool, list)
    sources.add(obs.source)
  }
  const tools: OsirisToolRow[] = []
  const recommendations: OsirisDevelopmentRecommendation[] = []
  let totalCalls = 0
  let totalErrors = 0
  let totalTokens = 0
  let totalCost = 0
  for (const [tool, list] of byTool.entries()) {
    list.sort((a, b) => a.tsMs - b.tsMs)
    const calls = list.length
    const errors = list.filter((call) => !call.ok).length
    const errorRate = calls > 0 ? errors / calls : 0
    const tokens = list.reduce((sum, call) => sum + call.tokens, 0)
    const costUsd = list.reduce((sum, call) => sum + call.costUsd, 0)
    const durations = list
      .map((call) => call.durationMs)
      .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    const errorCounts = new Map<string, { count: number; text: string }>()
    for (const call of list) {
      if (call.ok || !call.errorText) continue
      const normalized = normalizeOsirisError(call.errorText)
      if (!normalized) continue
      const existing = errorCounts.get(normalized.key)
      if (existing) existing.count += 1
      else errorCounts.set(normalized.key, { count: 1, text: normalized.text })
    }
    const topErrorEntry = [...errorCounts.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))[0]
    const row: OsirisToolRow = {
      tool,
      calls,
      errors,
      errorRate: round(errorRate, 3),
      tokens,
      costUsd: round(costUsd, 6),
      avgDurationMs: durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
      p95DurationMs: percentile(durations, 95),
      lastCallAt: new Date(list[list.length - 1]!.tsMs).toISOString(),
      topError: topErrorEntry?.text ?? null,
      topErrorCount: topErrorEntry?.count ?? 0,
    }
    tools.push(row)
    totalCalls += calls
    totalErrors += errors
    totalTokens += tokens
    totalCost += costUsd
    if (errors >= OSIRIS_ERROR_MIN_COUNT || (calls >= OSIRIS_ERROR_MIN_COUNT && errorRate >= OSIRIS_ERROR_RATE_MIN)) {
      const severity: OsirisDevelopmentRecommendation['severity'] = errors >= 5 || errorRate >= 0.5 ? 'high' : 'medium'
      recommendations.push({
        id: `osiris_error_pattern:${tool}`,
        kind: 'osiris_error_pattern',
        severity,
        subject: tool,
        reason: `${errors}/${calls} osiris call(s) for ${tool} failed (${round(errorRate * 100, 1)}%)${topErrorEntry ? `; top error: ${topErrorEntry.text}` : ''} in ${windowMinutes} min.`,
        action: `Fix the ${tool} integration in MCP-AIO: check the upstream schema and bridge mapping, add one valid example, and retest with a real osiris call.`,
        numbers: {
          calls,
          errors,
          errorRate: round(errorRate, 3),
          topErrorCount: topErrorEntry?.count ?? 0,
          tokens,
          costUsd: round(costUsd, 6),
          windowMinutes,
        },
      })
    }
    const avgTokens = calls > 0 ? tokens / calls : 0
    if (costUsd >= OSIRIS_COST_MIN_USD || tokens >= OSIRIS_TOKENS_MIN || (calls >= 2 && avgTokens >= OSIRIS_AVG_TOKENS_MIN)) {
      recommendations.push({
        id: `osiris_cost_hotspot:${tool}`,
        kind: 'osiris_cost_hotspot',
        severity: costUsd >= 0.25 || tokens >= 500_000 ? 'high' : 'medium',
        subject: tool,
        reason: `${tool} used ${tokens} token(s) and about $${round(costUsd, 4)} across ${calls} call(s) (avg ${Math.round(avgTokens)} tokens/call) in ${windowMinutes} min.`,
        action: `Reduce ${tool} cost in MCP-AIO: cache or batch repeated calls, trim the tool result before it returns to the agent, and move callers to the gateway profile when the full schema is not needed.`,
        numbers: {
          calls,
          tokens,
          avgTokensPerCall: Math.round(avgTokens),
          costUsd: round(costUsd, 6),
          windowMinutes,
        },
      })
    }
  }
  tools.sort((a, b) => b.calls - a.calls || b.costUsd - a.costUsd || a.tool.localeCompare(b.tool))
  recommendations.sort((a, b) => (a.severity === b.severity ? a.id.localeCompare(b.id) : a.severity === 'high' ? -1 : b.severity === 'high' ? 1 : -1))
  return {
    format: OSIRIS_FEEDBACK_FORMAT,
    generatedAt: new Date(nowMs).toISOString(),
    window: {
      minutes: windowMinutes,
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(nowMs).toISOString(),
    },
    pricing: {
      costPerMillionTokensUsd: ratePerMillion,
      note: 'Uses explicit costUsd when reported, otherwise tokens x AGENT_ENV_OSIRIS_COST_PER_MILLION_TOKENS_USD.',
    },
    summary: {
      calls: totalCalls,
      errors: totalErrors,
      errorRate: totalCalls > 0 ? round(totalErrors / totalCalls, 3) : 0,
      tokens: totalTokens,
      costUsd: round(totalCost, 6),
      tools: tools.length,
      sources: [...sources].sort(),
    },
    tools: tools.slice(0, 100),
    recommendations: recommendations.slice(0, 50),
  }
}

// R530: effectiveness metric for the automatic osiris_* task loop:
// recommendation accepted -> task created -> evidence recorded -> verified
// (or regressed). The read model is derived only from stored tasks.
export const OSIRIS_TASK_LOOP_FORMAT = 'mcp-aio-osiris-task-loop-v1' as const
export const OSIRIS_TASK_STALL_MS = 24 * 60 * 60_000

export interface OsirisTaskLoopRow {
  id: string
  recommendationId: string
  kind: string
  subject: string
  severity: string
  status: string
  createdAt: string
  resolvedAt: string | null
  verifiedAt: string | null
  evidence: { commit: string | null; sha: string | null; description: string | null; recordedAt: string | null } | null
  verificationMeasurementId: string | null
  regressionCount: number
  regressed: boolean
  effective: boolean
  ageMinutes: number
  stalled: boolean
  team: string | null
  onCall: string | null
  assignee: string | null
  link: string
}

export interface OsirisTaskLoop {
  format: typeof OSIRIS_TASK_LOOP_FORMAT
  generatedAt: string
  stallThresholdMinutes: number
  totals: {
    total: number
    open: number
    accepted: number
    resolved: number
    verified: number
    dismissed: number
    effective: number
    regressed: number
    evidenceBacked: number
    stalled: number
    effectiveRatePct: number
    resolutionRatePct: number
  }
  byKind: Record<string, number>
  tasks: OsirisTaskLoopRow[]
}

export function buildOsirisTaskLoop(
  tasks: readonly ObservabilityTask[],
  options: { nowMs?: number; stallMs?: number } = {},
): OsirisTaskLoop {
  const nowMs = options.nowMs ?? Date.now()
  const stallMs = Math.max(1_000, Math.min(30 * 24 * 60 * 60_000, Math.trunc(options.stallMs ?? OSIRIS_TASK_STALL_MS)))
  const relevant = tasks.filter((task) => isOsirisToolName(task.kind) || isOsirisToolName(task.recommendationId.split(':')[0]))
  const totals = { total: relevant.length, open: 0, accepted: 0, resolved: 0, verified: 0, dismissed: 0, effective: 0, regressed: 0, evidenceBacked: 0, stalled: 0 }
  const byKind: Record<string, number> = {}
  for (const task of relevant) {
    byKind[task.kind] = (byKind[task.kind] ?? 0) + 1
    if (task.status === 'open') totals.open += 1
    else if (task.status === 'accepted') totals.accepted += 1
    else if (task.status === 'resolved') totals.resolved += 1
    else if (task.status === 'verified') totals.verified += 1
    else if (task.status === 'dismissed') totals.dismissed += 1
    if (task.evidence) totals.evidenceBacked += 1
    if (task.regressed) totals.regressed += 1
    if (task.verified && !task.regressed) totals.effective += 1
    const createdMs = Date.parse(task.createdAt)
    const waitingForVerification = (task.status === 'accepted' || task.status === 'resolved') && !task.verified
    if (waitingForVerification && Number.isFinite(createdMs) && nowMs - createdMs >= stallMs) totals.stalled += 1
  }
  const pct = (part: number): number => totals.total > 0 ? Math.round((part / totals.total) * 1000) / 10 : 0
  const rows: OsirisTaskLoopRow[] = relevant
    .slice()
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id))
    .slice(0, 50)
    .map((task) => {
      const createdMs = Date.parse(task.createdAt)
      const ageMs = Number.isFinite(createdMs) ? Math.max(0, nowMs - createdMs) : 0
      const stalled = (task.status === 'accepted' || task.status === 'resolved') && !task.verified && ageMs >= stallMs
      return {
        id: task.id,
        recommendationId: task.recommendationId,
        kind: task.kind,
        subject: task.subject,
        severity: task.severity,
        status: task.status,
        createdAt: task.createdAt,
        resolvedAt: task.resolvedAt,
        verifiedAt: task.verifiedAt,
        evidence: task.evidence
          ? {
            commit: task.evidence.commit ? redactText(task.evidence.commit).slice(0, 120) : null,
            sha: task.evidence.sha ? redactText(task.evidence.sha).slice(0, 120) : null,
            description: task.evidence.description ? redactText(task.evidence.description).replace(/\s+/g, ' ').trim().slice(0, 240) : null,
            recordedAt: task.evidence.recordedAt ?? null,
          }
          : null,
        verificationMeasurementId: task.verifyMeasurementId,
        regressionCount: task.regressionCount,
        regressed: task.regressed,
        effective: task.verified && !task.regressed,
        ageMinutes: Math.round(ageMs / 60_000),
        stalled,
        team: task.team,
        onCall: task.onCall,
        assignee: task.assignee,
        link: `/api/observability/tasks/${encodeURIComponent(task.id)}/report`,
      }
    })
  return {
    format: OSIRIS_TASK_LOOP_FORMAT,
    generatedAt: new Date(nowMs).toISOString(),
    stallThresholdMinutes: Math.max(1, Math.round(stallMs / 60_000)),
    totals: {
      ...totals,
      effectiveRatePct: pct(totals.effective),
      resolutionRatePct: pct(totals.resolved + totals.verified),
    },
    byKind,
    tasks: rows,
  }
}
