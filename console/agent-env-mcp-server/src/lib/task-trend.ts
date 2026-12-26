/**
 * R523: post-evidence effect trend for resolved recommendation tasks and the
 * automatic regression rule that reopens a resolved task.
 *
 * Trend windows are consecutive after the evidence date:
 *   1x: (E, E + 1 * afterMinutes]
 *   2x: (E + 1 * afterMinutes, E + 3 * afterMinutes]
 *   4x: (E + 3 * afterMinutes, E + 7 * afterMinutes]
 * The baseline is the `windowMinutes` window ending at E. A task regresses
 * when any window is WORSE against that baseline or when the original error
 * pattern returns with at least its original error count.
 */
import type { ObservabilityTask, TaskRegressionInput, TaskVerificationInput } from '../store/observability-tasks.js'
import type { ObservabilityFeedbackReport } from '../store/observability-feedback.js'
import type { TraceEvent } from '../store/traces.js'
import {
  feedbackCallSamples,
  measurePostEvidenceTrend,
  traceSamples,
  type EffectSample,
  type EffectStatus,
  type PostEvidenceTrend,
  type PostEvidenceTrendWindow,
} from './observability-effect.js'
import {
  LATENCY_REGRESSION_MIN_MS,
  LATENCY_REGRESSION_MIN_SAMPLES,
  LATENCY_REGRESSION_RATIO,
} from './trace-anomaly.js'
import { isValidationFailure, normalizeFeedbackError } from './tool-learning.js'
import { toolGroupFor } from './tool-observability.js'

export const REGRESSION_TRIGGERS = ['error_rate', 'pattern_recurrence', 'p95_latency'] as const
export type RegressionTrigger = (typeof REGRESSION_TRIGGERS)[number]

export interface TaskTrendWindow extends PostEvidenceTrendWindow {
  patternErrors: number | null
  recurrence: boolean
  p95Regression: boolean
  triggers: RegressionTrigger[]
}

export interface TaskTrend extends Omit<PostEvidenceTrend, 'windows'> {
  status: EffectStatus
  windows: TaskTrendWindow[]
  originalPatternCount: number | null
  patternRecurrence: boolean
  p95RegressionDetected: boolean
  p95RegressionWindow: TaskTrendWindow | null
  regressionDetected: boolean
  regressionWindow: TaskTrendWindow | null
  errorReductionPct: number | null
  verificationEligible: boolean
  /** R526: the full 4x window has ended (nowMs >= window.endAt). */
  verifiedWindowComplete: boolean
  verificationWindow: TaskTrendWindow | null
  verificationLink: string | null
}

function taskTimeMs(value: string | null | undefined): number {
  if (!value) return Number.NaN
  return Date.parse(value)
}

/**
 * R525 composite task ordering: open regressed tasks whose regression window
 * is WORSE come first, highest error count first, then ties by error rate and
 * oldest regression. All other open tasks follow from oldest to newest, then
 * non-open tasks from newest to oldest. Task id is the final stable tie-break.
 */
export function compareTasksByRegression(a: ObservabilityTask, b: ObservabilityTask): number {
  const rank = (task: ObservabilityTask): number => {
    if (task.status === 'open' && task.regressed && task.lastRegression) {
      return task.lastRegression.windowStatus === 'WORSE' ? 0 : 1
    }
    return task.status === 'open' ? 1 : 2
  }
  const ra = rank(a)
  const rb = rank(b)
  if (ra !== rb) return ra - rb
  if (ra === 0) {
    const regA = a.lastRegression!
    const regB = b.lastRegression!
    const errors = regB.errors - regA.errors
    if (errors !== 0) return errors
    const rateA = regA.calls > 0 ? regA.errors / regA.calls : 0
    const rateB = regB.calls > 0 ? regB.errors / regB.calls : 0
    if (rateB !== rateA) return rateB - rateA
    const atA = taskTimeMs(regA.at ?? a.regressedAt)
    const atB = taskTimeMs(regB.at ?? b.regressedAt)
    const oldest = (Number.isFinite(atA) ? atA : Number.MAX_SAFE_INTEGER) - (Number.isFinite(atB) ? atB : Number.MAX_SAFE_INTEGER)
    if (oldest !== 0) return oldest
    return a.id.localeCompare(b.id)
  }
  if (ra === 1) {
    const createdA = taskTimeMs(a.createdAt)
    const createdB = taskTimeMs(b.createdAt)
    const oldest = (Number.isFinite(createdA) ? createdA : Number.MAX_SAFE_INTEGER) - (Number.isFinite(createdB) ? createdB : Number.MAX_SAFE_INTEGER)
    if (oldest !== 0) return oldest
    return a.id.localeCompare(b.id)
  }
  const updatedA = taskTimeMs(a.updatedAt ?? a.createdAt)
  const updatedB = taskTimeMs(b.updatedAt ?? b.createdAt)
  const newest = (Number.isFinite(updatedB) ? updatedB : 0) - (Number.isFinite(updatedA) ? updatedA : 0)
  if (newest !== 0) return newest
  return a.id.localeCompare(b.id)
}

export function sortTasksByRegression(tasks: readonly ObservabilityTask[]): ObservabilityTask[] {
  return [...tasks].sort(compareTasksByRegression)
}

function numberValue(value: number | string | null | undefined): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function originalPatternCount(task: ObservabilityTask): number | null {
  if (task.kind === 'feedback_error_pattern') {
    return numberValue(task.numbers.count) ?? numberValue(task.numbers.errors)
  }
  if (task.kind === 'validation_error_group') {
    return numberValue(task.numbers.validationErrors)
  }
  return null
}

function feedbackPatternKey(task: ObservabilityTask): string | null {
  const message = typeof task.numbers.message === 'string' ? task.numbers.message : undefined
  return normalizeFeedbackError(message)?.key ?? null
}

export function taskEffectSamples(
  task: ObservabilityTask,
  events: readonly TraceEvent[],
  reports: readonly ObservabilityFeedbackReport[],
): EffectSample[] {
  if (task.kind === 'feedback_error_pattern') {
    const key = feedbackPatternKey(task)
    return feedbackCallSamples(reports, {
      tool: task.subject,
      errorPredicate: (call) => {
        if (!key) return false
        return normalizeFeedbackError(call.error)?.key === key
      },
    })
  }
  if (task.kind === 'validation_error_group') {
    return traceSamples(events, (event) => {
      const tool = event.tool?.trim()
      return Boolean(tool && toolGroupFor(tool) === task.subject)
    })
  }
  return traceSamples(events, (event) => event.tool?.trim() === task.subject)
}

function patternErrorsInWindow(
  task: ObservabilityTask,
  events: readonly TraceEvent[],
  reports: readonly ObservabilityFeedbackReport[],
  startMs: number,
  endMs: number,
  horizonMs: number,
): number | null {
  const effectiveEndMs = Math.min(endMs, horizonMs)
  if (task.kind === 'feedback_error_pattern') {
    const key = feedbackPatternKey(task)
    if (!key) return 0
    let count = 0
    for (const report of reports) {
      for (const call of report.calls) {
        if (call.tool !== task.subject || call.result !== 'error') continue
        if (normalizeFeedbackError(call.error)?.key !== key) continue
        const tsMs = Date.parse(call.time)
        if (!Number.isFinite(tsMs) || tsMs <= startMs || tsMs > effectiveEndMs) continue
        count += 1
      }
    }
    return count
  }
  if (task.kind === 'validation_error_group') {
    let count = 0
    for (const event of events) {
      if (event.kind !== 'tool') continue
      const tool = event.tool?.trim()
      if (!tool || toolGroupFor(tool) !== task.subject) continue
      if (!isValidationFailure(event)) continue
      const tsMs = Date.parse(event.ts)
      if (!Number.isFinite(tsMs) || tsMs <= startMs || tsMs > effectiveEndMs) continue
      count += 1
    }
    return count
  }
  return null
}

export function buildTaskTrend(
  task: ObservabilityTask,
  events: readonly TraceEvent[],
  reports: readonly ObservabilityFeedbackReport[],
  options: { nowMs?: number } = {},
): TaskTrend | null {
  const evidenceRaw = task.evidence?.recordedAt ?? task.resolvedAt
  const evidenceMs = evidenceRaw ? Date.parse(evidenceRaw) : Number.NaN
  if (!Number.isFinite(evidenceMs)) return null
  const nowMs = options.nowMs ?? Date.now()
  const samples = taskEffectSamples(task, events, reports)
  const base = measurePostEvidenceTrend(samples, {
    evidenceAt: evidenceMs,
    windowMinutes: task.windowMinutes,
    afterMinutes: task.afterMinutes,
    taskId: task.id,
    nowMs,
  })
  if (!base) return null
  const expectedOriginal = originalPatternCount(task)
  const windows: TaskTrendWindow[] = base.windows.map((window) => {
    const patternErrors = patternErrorsInWindow(
      task,
      events,
      reports,
      Date.parse(window.startAt),
      Date.parse(window.endAt),
      nowMs,
    )
    const recurrence =
      expectedOriginal !== null &&
      expectedOriginal > 0 &&
      patternErrors !== null &&
      patternErrors >= expectedOriginal
    const baselineP95 = base.baseline.p95Ms
    const p95Regression =
      base.baseline.latencySamples >= LATENCY_REGRESSION_MIN_SAMPLES &&
      window.latencySamples >= LATENCY_REGRESSION_MIN_SAMPLES &&
      baselineP95 > 0 &&
      window.p95Ms >= LATENCY_REGRESSION_MIN_MS &&
      window.p95Ms / baselineP95 >= LATENCY_REGRESSION_RATIO
    const triggers: RegressionTrigger[] = []
    if (window.status === 'WORSE') triggers.push('error_rate')
    if (recurrence) triggers.push('pattern_recurrence')
    if (p95Regression) triggers.push('p95_latency')
    return { ...window, patternErrors, recurrence, p95Regression, triggers }
  })
  const regressionWindows = windows.filter(
    (window) => window.triggers.length > 0,
  )
  const regressionWindow = regressionWindows.length > 0 ? regressionWindows[regressionWindows.length - 1]! : null
  const p95RegressionWindows = windows.filter((window) => window.p95Regression)
  const p95RegressionWindow = p95RegressionWindows.length > 0 ? p95RegressionWindows[p95RegressionWindows.length - 1]! : null
  const window2x = windows.find((window) => window.label === '2x') ?? null
  const window4x = windows.find((window) => window.label === '4x') ?? null
  const baselineErrors = base.baseline.errors
  const errorReductionPct =
    window4x && baselineErrors > 0
      ? Math.round(((baselineErrors - window4x.errors) / baselineErrors) * 1000) / 10
      : null
  const verifiedWindowComplete = Boolean(window4x && nowMs >= Date.parse(window4x.endAt))
  const verificationEligible = Boolean(
    window4x &&
      verifiedWindowComplete &&
      window4x.status === 'IMPROVED' &&
      window2x &&
      window2x.status !== 'WORSE' &&
      baselineErrors > 0 &&
      window4x.errors * 2 <= baselineErrors,
  )
  const verificationLink = window4x
    ? `/api/observability/tasks/${encodeURIComponent(task.id)}/trend?measurement=${encodeURIComponent(window4x.measurementId)}`
    : null
  return {
    ...base,
    status: base.verdict,
    windows,
    originalPatternCount: expectedOriginal,
    patternRecurrence: windows.some((window) => window.recurrence),
    p95RegressionDetected: p95RegressionWindow !== null,
    p95RegressionWindow,
    regressionDetected: regressionWindow !== null,
    regressionWindow,
    errorReductionPct,
    verificationEligible,
    verifiedWindowComplete,
    verificationWindow: verificationEligible ? window4x : null,
    verificationLink,
  }
}

export function buildTaskRegression(
  task: ObservabilityTask,
  trend: TaskTrend | null,
  nowMs: number = Date.now(),
): TaskRegressionInput | null {
  if (!trend || (task.status !== 'resolved' && task.status !== 'verified') || !trend.regressionWindow) return null
  const offending = trend.regressionWindow
  const measurementId = offending.measurementId
  const link = `/api/observability/tasks/${encodeURIComponent(task.id)}/trend?measurement=${encodeURIComponent(measurementId)}`
  const detailParts = [trend.verdictSentence]
  if (offending.recurrence && offending.status !== 'WORSE') {
    detailParts.push(
      `The same error pattern returned with ${offending.patternErrors ?? 0} error(s) after the evidence date (original count ${trend.originalPatternCount}).`,
    )
  }
  if (offending.p95Regression) {
    const ratio = trend.baseline.p95Ms > 0 ? Math.round((offending.p95Ms / trend.baseline.p95Ms) * 100) / 100 : 0
    detailParts.push(
      `P95 latency rose from ${trend.baseline.p95Ms} ms to ${offending.p95Ms} ms (${ratio}x) against the baseline in the ${offending.label} window.`,
    )
  }
  return {
    measurementId,
    link,
    trigger: offending.triggers[0] ?? 'error_rate',
    triggers: offending.triggers,
    windowLabel: offending.label,
    windowStatus: offending.status,
    calls: offending.calls,
    errors: offending.errors,
    originalCount: trend.originalPatternCount,
    patternErrors: offending.patternErrors,
    patternRecurrence: offending.recurrence,
    p95Ms: offending.p95Ms,
    baselineP95Ms: trend.baseline.p95Ms,
    p95Regression: offending.p95Regression,
    detail: detailParts.join(' '),
  }
}

export function buildTaskVerification(
  task: ObservabilityTask,
  trend: TaskTrend | null,
  nowMs: number = Date.now(),
): TaskVerificationInput | null {
  if (!trend || task.status !== 'resolved' || !trend.verificationEligible || trend.regressionDetected || !trend.verificationWindow) {
    return null
  }
  const window4x = trend.verificationWindow
  const link = `/api/observability/tasks/${encodeURIComponent(task.id)}/trend?measurement=${encodeURIComponent(window4x.measurementId)}`
  const baseline = trend.baseline
  const reductionPct = trend.errorReductionPct ?? 0
  const detail = `4x window is IMPROVED with ${window4x.errors}/${window4x.calls} errors (${Math.round(window4x.errorRate * 1000) / 10}%) against baseline ${baseline.errors}/${baseline.calls} (${Math.round(baseline.errorRate * 1000) / 10}%), error count down ${reductionPct}%; 2x window is ${trend.windows.find((window) => window.label === '2x')?.status ?? 'INSUFFICIENT_DATA'}. Measurement: ${link}`
  return {
    measurementId: window4x.measurementId,
    link,
    windowLabel: '4x',
    windowStatus: window4x.status,
    calls: window4x.calls,
    errors: window4x.errors,
    baselineCalls: baseline.calls,
    baselineErrors: baseline.errors,
    baselineErrorRate: baseline.errorRate,
    errorRate: window4x.errorRate,
    reductionPct,
    detail,
  }
}


/** R526: SLA aging for an open regressed task (default 60 minutes). */
export interface TaskSla {
  targetMinutes: number
  regressedAt: string
  dueAt: string
  ageMinutes: number
  remainingMinutes: number
  state: 'ok' | 'at_risk' | 'breached' | 'snoozed'
  snoozedUntil: string | null
  snoozeActive: boolean
  assignee: string | null
  team: string | null
  onCall: string | null
  acknowledged: boolean
}

export const TASK_SLA_TARGET_MINUTES = 60

export function taskQueueSla(
  task: Pick<ObservabilityTask, 'status' | 'regressed' | 'regressedAt' | 'lastRegression' | 'snoozedUntil' | 'assignee' | 'team' | 'onCall' | 'acknowledged'>,
  nowMs: number,
  targetMinutes: number = TASK_SLA_TARGET_MINUTES,
): TaskSla | null {
  if (task.status !== 'open' || !task.regressed) return null
  const rawAt = task.regressedAt ?? task.lastRegression?.at ?? null
  const regressedMs = rawAt ? Date.parse(rawAt) : Number.NaN
  if (!Number.isFinite(regressedMs)) return null
  const target = Math.max(1, targetMinutes)
  const dueMs = regressedMs + target * 60_000
  const snoozedMs = task.snoozedUntil ? Date.parse(task.snoozedUntil) : Number.NaN
  const snoozeActive = Number.isFinite(snoozedMs) && snoozedMs > nowMs
  const ageMinutes = Math.max(0, Math.round(((nowMs - regressedMs) / 60_000) * 10) / 10)
  const remainingMinutes = Math.round(((dueMs - nowMs) / 60_000) * 10) / 10
  let state: TaskSla['state'] = nowMs >= dueMs ? 'breached' : nowMs - regressedMs >= target * 60_000 * 0.75 ? 'at_risk' : 'ok'
  if (snoozeActive) state = 'snoozed'
  return {
    targetMinutes: target,
    regressedAt: new Date(regressedMs).toISOString(),
    dueAt: new Date(dueMs).toISOString(),
    ageMinutes,
    remainingMinutes,
    state,
    snoozedUntil: Number.isFinite(snoozedMs) ? new Date(snoozedMs).toISOString() : null,
    snoozeActive,
    assignee: task.assignee ?? null,
    team: task.team ?? null,
    onCall: task.onCall ?? null,
    acknowledged: Boolean(task.acknowledged),
  }
}

/** R526: Markdown rendering of the task investigation bundle. */
export function renderTaskInvestigationMarkdown(report: Record<string, any>): string {
  const task = (report.task ?? {}) as Record<string, any>
  const trend = report.trend as TaskTrend | null
  const windows = Array.isArray(report.windows) ? (report.windows as Array<Record<string, any>>) : []
  const history = Array.isArray(report.history) ? (report.history as Array<Record<string, any>>) : []
  const links = Array.isArray(report.proofLinks) ? (report.proofLinks as Array<Record<string, any>>) : []
  const hashes = (report.exportHashes ?? {}) as Record<string, any>
  const lines: string[] = [
    `# Investigation report: task ${String(task.id ?? '')}`,
    '',
    `Format: ${String(report.format ?? 'mcp-aio-task-investigation-v1')}`,
    `Generated: ${String(report.generatedAt ?? '')}`,
    '',
    '## Task',
    '',
    `- Subject: ${String(task.subjectType ?? 'tool')} ${String(task.subject ?? '')} (group ${String(task.group ?? 'other')})`,
    `- Kind: ${String(task.kind ?? '')}; severity: ${String(task.severity ?? '')}; status: ${String(task.status ?? '')}`,
    `- Recommendation: ${String(task.recommendationId ?? '')}`,
    `- Age: ${String(task.ageMinutes ?? 0)} minutes`,
    `- Evidence: ${String(task.evidence?.description ?? task.evidence?.commit ?? task.evidence?.sha ?? 'none')}`,
    `- Surface pin at accept: ${String(task.acceptedSurfacePin?.toolDescriptionsDigest ?? 'none')}`,
    '',
    '## Measurements and windows',
    '',
    trend ? `- Verdict: ${trend.verdict}; 4x complete: ${String(trend.verifiedWindowComplete)}; verification eligible: ${String(trend.verificationEligible)}` : '- Trend: none',
  ]
  if (windows.length > 0) {
    lines.push('', '| Window | Calls | Errors | Error rate | P95 ms | Status | Triggers | Measurement |', '| --- | --- | --- | --- | --- | --- | --- | --- |')
    for (const window of windows) {
      lines.push(`| ${String(window.label)} | ${String(window.calls)} | ${String(window.errors)} | ${String(window.errorRate)} | ${String(window.p95Ms)} | ${String(window.status)} | ${(window.triggers ?? []).join(', ') || 'none'} | ${String(window.measurementId)} |`)
    }
  }
  lines.push('', '## History', '')
  if (history.length === 0) lines.push('- No history entries.')
  for (const entry of history) {
    lines.push(`- ${String(entry.at)} ${String(entry.actor)} ${String(entry.action)}${entry.statusFrom || entry.statusTo ? ` (${String(entry.statusFrom ?? 'none')} -> ${String(entry.statusTo ?? 'none')})` : ''}${entry.detail ? `: ${String(entry.detail)}` : ''}`)
  }
  lines.push('', '## Proof links', '')
  if (links.length === 0) lines.push('- No proof links.')
  for (const link of links) lines.push(`- ${String(link.label)}: \`${String(link.href)}\``)
  lines.push('', '## Export hashes', '', `- Algorithm: ${String(hashes.algorithm ?? 'sha256')}`, `- JSON digest: ${String(hashes.json ?? '')}`, `- Markdown digest: ${String(hashes.markdown ?? '')}`, '')
  return lines.join('\n')
}


/** R527: daily recommendation effectiveness from real stored tasks. */
export interface RecommendationEffectivenessBucket {
  date: string
  recommendations: number
  open: number
  resolved: number
  verified: number
  regressed: number
  dismissed: number
  effective: number
  resolutionRatePct: number
  verificationRatePct: number
  regressionRatePct: number
  effectiveRatePct: number
}

export interface RecommendationEffectivenessTotals extends Omit<RecommendationEffectivenessBucket, 'date'> {
  meanResolutionMinutes: number
  meanVerificationMinutes: number
}

export interface RecommendationEffectivenessTimeline {
  generatedAt: string
  days: number
  from: string
  to: string
  totals: RecommendationEffectivenessTotals
  buckets: RecommendationEffectivenessBucket[]
}

const EFFECTIVENESS_DAY_MS = 24 * 60 * 60_000

function pct(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : 0
}

function roundMinutes(ms: number): number {
  return Math.round((ms / 60_000) * 10) / 10
}

export function buildRecommendationEffectivenessTimeline(
  tasks: readonly ObservabilityTask[],
  options: { nowMs?: number; days?: number } = {},
): RecommendationEffectivenessTimeline {
  const nowMs = options.nowMs ?? Date.now()
  const days = Math.max(1, Math.min(365, Math.round(options.days ?? 30)))
  const todayStartMs = Math.floor(nowMs / EFFECTIVENESS_DAY_MS) * EFFECTIVENESS_DAY_MS
  const startMs = todayStartMs - (days - 1) * EFFECTIVENESS_DAY_MS
  const counters = Array.from({ length: days }, () => ({
    recommendations: 0,
    open: 0,
    resolved: 0,
    verified: 0,
    regressed: 0,
    dismissed: 0,
    effective: 0,
  }))
  let resolutionMs = 0
  let resolutionCount = 0
  let verificationMs = 0
  let verificationCount = 0
  for (const task of tasks) {
    const createdMs = Date.parse(task.createdAt)
    if (!Number.isFinite(createdMs) || createdMs < startMs || createdMs > nowMs) continue
    const index = Math.min(days - 1, Math.floor((createdMs - startMs) / EFFECTIVENESS_DAY_MS))
    const bucket = counters[index]
    if (!bucket) continue
    const verified = task.verified || task.status === 'verified'
    const regressed = task.regressed || task.regressionCount > 0
    const resolved = task.status === 'resolved' || task.status === 'verified' || task.resolvedAt !== null
    const dismissed = task.status === 'dismissed'
    const effective = verified && !regressed
    bucket.recommendations += 1
    if (task.status === 'open') bucket.open += 1
    if (resolved) bucket.resolved += 1
    if (verified) bucket.verified += 1
    if (regressed) bucket.regressed += 1
    if (dismissed) bucket.dismissed += 1
    if (effective) bucket.effective += 1
    const resolvedAtMs = task.resolvedAt ? Date.parse(task.resolvedAt) : Number.NaN
    if (resolved && Number.isFinite(resolvedAtMs) && resolvedAtMs >= createdMs) {
      resolutionMs += resolvedAtMs - createdMs
      resolutionCount += 1
    }
    const verifiedAtRaw = task.verifiedAt ?? task.lastVerification?.at ?? null
    const verifiedAtMs = verifiedAtRaw ? Date.parse(verifiedAtRaw) : Number.NaN
    if (verified && Number.isFinite(verifiedAtMs) && verifiedAtMs >= createdMs) {
      verificationMs += verifiedAtMs - createdMs
      verificationCount += 1
    }
  }
  const buckets: RecommendationEffectivenessBucket[] = counters.map((bucket, index) => ({
    date: new Date(startMs + index * EFFECTIVENESS_DAY_MS).toISOString().slice(0, 10),
    ...bucket,
    resolutionRatePct: pct(bucket.resolved, bucket.recommendations),
    verificationRatePct: pct(bucket.verified, bucket.recommendations),
    regressionRatePct: pct(bucket.regressed, bucket.recommendations),
    effectiveRatePct: pct(bucket.effective, bucket.recommendations),
  }))
  const total = buckets.reduce(
    (acc, bucket) => ({
      recommendations: acc.recommendations + bucket.recommendations,
      open: acc.open + bucket.open,
      resolved: acc.resolved + bucket.resolved,
      verified: acc.verified + bucket.verified,
      regressed: acc.regressed + bucket.regressed,
      dismissed: acc.dismissed + bucket.dismissed,
      effective: acc.effective + bucket.effective,
    }),
    { recommendations: 0, open: 0, resolved: 0, verified: 0, regressed: 0, dismissed: 0, effective: 0 },
  )
  return {
    generatedAt: new Date(nowMs).toISOString(),
    days,
    from: new Date(startMs).toISOString(),
    to: new Date(nowMs).toISOString(),
    totals: {
      ...total,
      resolutionRatePct: pct(total.resolved, total.recommendations),
      verificationRatePct: pct(total.verified, total.recommendations),
      regressionRatePct: pct(total.regressed, total.recommendations),
      effectiveRatePct: pct(total.effective, total.recommendations),
      meanResolutionMinutes: resolutionCount > 0 ? roundMinutes(resolutionMs / resolutionCount) : 0,
      meanVerificationMinutes: verificationCount > 0 ? roundMinutes(verificationMs / verificationCount) : 0,
    },
    buckets,
  }
}
