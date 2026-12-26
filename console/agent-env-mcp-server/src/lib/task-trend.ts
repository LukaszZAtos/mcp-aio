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
import { isValidationFailure, normalizeFeedbackError } from './tool-learning.js'
import { toolGroupFor } from './tool-observability.js'

export interface TaskTrendWindow extends PostEvidenceTrendWindow {
  patternErrors: number | null
  recurrence: boolean
}

export interface TaskTrend extends Omit<PostEvidenceTrend, 'windows'> {
  status: EffectStatus
  windows: TaskTrendWindow[]
  originalPatternCount: number | null
  patternRecurrence: boolean
  regressionDetected: boolean
  regressionWindow: TaskTrendWindow | null
  errorReductionPct: number | null
  verificationEligible: boolean
  verificationWindow: TaskTrendWindow | null
  verificationLink: string | null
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
): number | null {
  if (task.kind === 'feedback_error_pattern') {
    const key = feedbackPatternKey(task)
    if (!key) return 0
    let count = 0
    for (const report of reports) {
      for (const call of report.calls) {
        if (call.tool !== task.subject || call.result !== 'error') continue
        if (normalizeFeedbackError(call.error)?.key !== key) continue
        const tsMs = Date.parse(call.time)
        if (!Number.isFinite(tsMs) || tsMs <= startMs || tsMs > endMs) continue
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
      if (!Number.isFinite(tsMs) || tsMs <= startMs || tsMs > endMs) continue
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
  const samples = taskEffectSamples(task, events, reports)
  const base = measurePostEvidenceTrend(samples, {
    evidenceAt: evidenceMs,
    windowMinutes: task.windowMinutes,
    afterMinutes: task.afterMinutes,
    taskId: task.id,
    nowMs: options.nowMs,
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
    )
    const recurrence =
      expectedOriginal !== null &&
      expectedOriginal > 0 &&
      patternErrors !== null &&
      patternErrors >= expectedOriginal
    return { ...window, patternErrors, recurrence }
  })
  const regressionWindows = windows.filter((window) => window.status === 'WORSE' || window.recurrence)
  const regressionWindow = regressionWindows.length > 0 ? regressionWindows[regressionWindows.length - 1]! : null
  const window2x = windows.find((window) => window.label === '2x') ?? null
  const window4x = windows.find((window) => window.label === '4x') ?? null
  const baselineErrors = base.baseline.errors
  const errorReductionPct =
    window4x && baselineErrors > 0
      ? Math.round(((baselineErrors - window4x.errors) / baselineErrors) * 1000) / 10
      : null
  const verificationEligible = Boolean(
    window4x &&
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
    regressionDetected: regressionWindow !== null,
    regressionWindow,
    errorReductionPct,
    verificationEligible,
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
  const detail =
    offending.recurrence && offending.status !== 'WORSE'
      ? `${trend.verdictSentence} The same error pattern returned with ${offending.patternErrors ?? 0} error(s) after the evidence date (original count ${trend.originalPatternCount}).`
      : trend.verdictSentence
  return {
    measurementId,
    link,
    windowLabel: offending.label,
    windowStatus: offending.status,
    calls: offending.calls,
    errors: offending.errors,
    originalCount: trend.originalPatternCount,
    patternErrors: offending.patternErrors,
    patternRecurrence: offending.recurrence,
    detail,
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
