import { __t, formatNumber, formatPercent, localeId, type CatalogKey } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { AlertTriangle, CheckCircle2, Clock, HeartPulse, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'

interface CallHealthViewProps {
  refreshSignal: number
}

type CircuitState = 'closed' | 'open' | 'half-open'
type MetricKey =
  | 'calls'
  | 'errors'
  | 'timeouts'
  | 'retries'
  | 'circuitOpens'
  | 'idempotentReplays'

interface CallHealthTotals {
  calls: number | null
  errors: number | null
  timeouts: number | null
  retries: number | null
  circuitOpens: number | null
  idempotentReplays: number | null
}

interface CircuitRow {
  dependency: string
  state: CircuitState | null
  opens: number | null
  openUntil: number | null
  lastError: string | null
}

interface ToolMetric {
  tool: string
  errors: number | null
  circuitBlocked: number | null
}

interface CallHealthData {
  totals: CallHealthTotals
  circuits: CircuitRow[] | null
  tools: ToolMetric[] | null
}

interface TracePoint {
  ts: string
  kind: string
  status: string | null
  failure: boolean
}

interface HourBucket {
  start: number
  calls: number
  errors: number
}

interface CircuitTableRow {
  dependency: string
  state: CircuitState | null
  reopenAt: number | null
  seconds: number | null
  errors: number | null
  blocks: number | null
}

const DEPENDENCIES = ['web', 'http', 'browser', 'deploy', 'bridge', 'mail'] as const
const CHART_HOURS = 12
const AUTO_REFRESH_MS = 30_000

const METRICS: Array<{ key: MetricKey; labelKey: CatalogKey }> = [
  { key: 'calls', labelKey: 'callHealth.metric.calls' },
  { key: 'errors', labelKey: 'callHealth.metric.errors' },
  { key: 'timeouts', labelKey: 'callHealth.metric.timeouts' },
  { key: 'retries', labelKey: 'callHealth.metric.retries' },
  { key: 'circuitOpens', labelKey: 'callHealth.metric.circuitOpens' },
  { key: 'idempotentReplays', labelKey: 'callHealth.metric.idempotentReplays' },
]

const STATE_META: Record<
  CircuitState,
  { labelKey: CatalogKey; box: string; icon: typeof CheckCircle2; iconClass: string }
> = {
  closed: {
    labelKey: 'callHealth.state.closed',
    box: 'border-ok/60 bg-ok/20',
    icon: CheckCircle2,
    iconClass: 'text-ok',
  },
  open: {
    labelKey: 'callHealth.state.open',
    box: 'border-danger/70 bg-danger/20',
    icon: AlertTriangle,
    iconClass: 'text-danger',
  },
  'half-open': {
    labelKey: 'callHealth.state.halfOpen',
    box: 'border-warn/60 bg-warn/20',
    icon: Clock,
    iconClass: 'text-warn',
  },
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function timestampOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function isCircuitState(value: unknown): value is CircuitState {
  return value === 'closed' || value === 'open' || value === 'half-open'
}

function parseCircuit(value: unknown): CircuitRow | null {
  if (!isRecord(value)) return null
  const dependency = strOrNull(value.dependency)
  if (!dependency) return null
  return {
    dependency,
    state: isCircuitState(value.state) ? value.state : null,
    opens: numOrNull(value.opens),
    openUntil: timestampOrNull(value.openUntil),
    lastError: strOrNull(value.lastError),
  }
}

function parseToolMetric(value: unknown): ToolMetric | null {
  if (!isRecord(value)) return null
  const tool = strOrNull(value.tool)
  if (!tool) return null
  return {
    tool,
    errors: numOrNull(value.errors),
    circuitBlocked: numOrNull(value.circuitBlocked),
  }
}

function parseResilience(raw: unknown): CallHealthData {
  const root = isRecord(raw) ? raw : {}
  const totalsRaw = isRecord(root.totals) ? root.totals : null
  const totals: CallHealthTotals = {
    calls: numOrNull(totalsRaw?.calls),
    errors: numOrNull(totalsRaw?.errors),
    timeouts: numOrNull(totalsRaw?.timeouts),
    retries: numOrNull(totalsRaw?.retries),
    circuitOpens: numOrNull(totalsRaw?.circuitOpens),
    idempotentReplays: numOrNull(totalsRaw?.idempotentReplays),
  }
  const circuits = Array.isArray(root.circuits)
    ? (root.circuits.map(parseCircuit).filter((row) => row !== null) as CircuitRow[])
    : null
  const tools = Array.isArray(root.tools)
    ? (root.tools.map(parseToolMetric).filter((row) => row !== null) as ToolMetric[])
    : null
  return { totals, circuits, tools }
}

type ToolAlertSeverity = 'high' | 'medium' | 'low'

interface ToolAlert {
  id: string
  kind: string
  severity: ToolAlertSeverity
  subject: string
  summary: string
}

interface ToolObsRow {
  tool: string
  group: string
  calls: number
  errors: number
  errorRate: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  avgPayloadBytes: number
  maxPayloadBytes: number
  lastCallAt: string
  trend: {
    previousCalls: number
    callsDeltaPct: number | null
    errorRateDeltaPts: number | null
    p95DeltaPct: number | null
    avgPayloadDeltaPct: number | null
  }
  alerts: ToolAlert[]
}

interface FeedbackWorstToolRow {
  tool: string
  errors: number
  calls: number
  errorRate: number
}

interface FeedbackSourceRow {
  source: string
  reports: number
  calls: number
  okCalls: number
  errorCalls: number
  successRate: number
  errorRate: number
  tools: number
  worstTools: FeedbackWorstToolRow[]
  avgDurationMs: number | null
  lastReceivedAt: string
  quality: 'good' | 'fair' | 'poor' | 'limited'
}

interface ToolObsData {
  windowMinutes: number
  paging: { limit: number; offset: number; total: number; returned: number; hasMore: boolean; nextOffset: number | null }
  facets: { groups: string[] }
  alerts: ToolAlert[]
  tools: ToolObsRow[]
  feedback: { sources: FeedbackSourceRow[] }
}

type EffectStatus = 'IMPROVED' | 'UNCHANGED' | 'WORSE' | 'INSUFFICIENT_DATA'

interface EffectWindowStats {
  calls: number
  errors: number
  errorRate: number
  p95Ms: number
  latencySamples: number
}

interface EffectMeasurement {
  status: EffectStatus
  baselineAt: string | null
  windowMinutes: number
  afterMinutes: number
  before: EffectWindowStats
  after: EffectWindowStats
}

interface RecommendationRow {
  id: string
  kind: string
  severity: ToolAlertSeverity
  subjectType: string
  subject: string
  group: string
  reason: string
  numbers: Record<string, number | string | null>
  action: string
  effect: EffectMeasurement
}

interface RecommendationData {
  windowMinutes: number
  paging: { limit: number; offset: number; total: number; returned: number; hasMore: boolean; nextOffset: number | null }
  summary: { total: number; high: number; medium: number; low: number }
  recommendations: RecommendationRow[]
}

type TaskStatus = 'open' | 'accepted' | 'resolved' | 'verified' | 'dismissed'

interface TaskEvidence {
  commit: string | null
  sha: string | null
  description: string | null
  recordedAt: string | null
}

interface TaskTrendWindowRow {
  label: string
  status: EffectStatus
  calls: number
  errors: number
  patternErrors: number | null
  recurrence: boolean
}

interface TaskTrendRow {
  verdict: EffectStatus
  verdictSentence: string
  windows: TaskTrendWindowRow[]
  regressionDetected: boolean
  patternRecurrence: boolean
  errorReductionPct: number | null
  verificationEligible: boolean
  verificationLink: string | null
}

interface TaskVerificationRow {
  at: string
  measurementId: string
  link: string
  calls: number
  errors: number
  baselineCalls: number
  baselineErrors: number
  reductionPct: number
}

interface RegressionSummaryItem {
  taskId: string
  subject: string
  group: string
  regressedAt: string
  fromStatus: string
  windowLabel: string | null
  windowStatus: string | null
  calls: number
  errors: number
  errorRate: number
  link: string
}

interface RegressionSummary {
  open: number
  verified: number
  oldest: RegressionSummaryItem | null
  worst: RegressionSummaryItem | null
}

interface RecommendationTaskRow {
  id: string
  recommendationId: string
  kind: string
  severity: string
  subject: string
  group: string
  action: string
  reason: string
  status: TaskStatus
  createdAt: string
  updatedAt: string
  ageMinutes: number
  evidence: TaskEvidence | null
  trend: TaskTrendRow | null
  regressed: boolean
  regressionCount: number
  lastRegression: { measurementId: string; link: string; windowLabel: string | null; detail: string } | null
  verified: boolean
  verifiedAt: string | null
  verifyMeasurementId: string | null
  lastVerification: TaskVerificationRow | null
}

interface RecommendationTasksData {
  tasks: RecommendationTaskRow[]
  summary: { total: number; open: number; accepted: number; resolved: number; verified: number; dismissed: number }
  regressionSummary: RegressionSummary
  paging: { limit: number; offset: number; total: number; returned: number; hasMore: boolean; nextOffset: number | null }
}

function parseEffect(value: unknown): EffectMeasurement {
  const root = isRecord(value) ? value : {}
  const before = isRecord(root.before) ? root.before : {}
  const after = isRecord(root.after) ? root.after : {}
  const status: EffectStatus =
    root.status === 'IMPROVED' || root.status === 'UNCHANGED' || root.status === 'WORSE' || root.status === 'INSUFFICIENT_DATA'
      ? root.status
      : 'INSUFFICIENT_DATA'
  const stats = (source: Record<string, unknown>): EffectWindowStats => ({
    calls: numOrZero(source.calls),
    errors: numOrZero(source.errors),
    errorRate: numOrZero(source.errorRate),
    p95Ms: numOrZero(source.p95Ms),
    latencySamples: numOrZero(source.latencySamples),
  })
  return {
    status,
    baselineAt: strOrNull(root.baselineAt),
    windowMinutes: numOrZero(root.windowMinutes) || 60,
    afterMinutes: numOrZero(root.afterMinutes) || 60,
    before: stats(before),
    after: stats(after),
  }
}

function parseTaskTrend(value: unknown): TaskTrendRow | null {
  if (!isRecord(value)) return null
  const verdict: EffectStatus =
    value.verdict === 'IMPROVED' || value.verdict === 'UNCHANGED' || value.verdict === 'WORSE' || value.verdict === 'INSUFFICIENT_DATA'
      ? value.verdict
      : 'INSUFFICIENT_DATA'
  const windows: TaskTrendWindowRow[] = []
  if (Array.isArray(value.windows)) {
    for (const item of value.windows) {
      if (!isRecord(item)) continue
      const status: EffectStatus =
        item.status === 'IMPROVED' || item.status === 'UNCHANGED' || item.status === 'WORSE' || item.status === 'INSUFFICIENT_DATA'
          ? item.status
          : 'INSUFFICIENT_DATA'
      windows.push({
        label: strOrNull(item.label) ?? '',
        status,
        calls: numOrZero(item.calls),
        errors: numOrZero(item.errors),
        patternErrors: numOrNullOr(item.patternErrors),
        recurrence: item.recurrence === true,
      })
    }
  }
  return {
    verdict,
    verdictSentence: strOrNull(value.verdictSentence) ?? '',
    windows,
    regressionDetected: value.regressionDetected === true,
    patternRecurrence: value.patternRecurrence === true,
    errorReductionPct: numOrNullOr(value.errorReductionPct),
    verificationEligible: value.verificationEligible === true,
    verificationLink: strOrNull(value.verificationLink),
  }
}

function parseRegressionSummaryItem(value: unknown): RegressionSummaryItem | null {
  if (!isRecord(value)) return null
  const taskId = strOrNull(value.taskId)
  if (!taskId) return null
  return {
    taskId,
    subject: strOrNull(value.subject) ?? '',
    group: strOrNull(value.group) ?? '',
    regressedAt: strOrNull(value.regressedAt) ?? '',
    fromStatus: strOrNull(value.fromStatus) ?? 'resolved',
    windowLabel: strOrNull(value.windowLabel),
    windowStatus: strOrNull(value.windowStatus),
    calls: numOrZero(value.calls),
    errors: numOrZero(value.errors),
    errorRate: numOrZero(value.errorRate),
    link: strOrNull(value.link) ?? '',
  }
}

function parseRecommendationTasks(raw: unknown): RecommendationTasksData {
  const root = isRecord(raw) ? raw : {}
  const pagingRec = isRecord(root.paging) ? root.paging : {}
  const summaryRec = isRecord(root.summary) ? root.summary : {}
  const tasks: RecommendationTaskRow[] = []
  if (Array.isArray(root.tasks)) {
    for (const item of root.tasks) {
      if (!isRecord(item)) continue
      const id = strOrNull(item.id)
      const recommendationId = strOrNull(item.recommendationId)
      if (!id || !recommendationId) continue
      const status: TaskStatus =
        item.status === 'open' || item.status === 'accepted' || item.status === 'resolved' || item.status === 'verified' || item.status === 'dismissed'
          ? item.status
          : 'open'
      const evidenceRec = isRecord(item.evidence) ? item.evidence : null
      const lastRegressionRec = isRecord(item.lastRegression) ? item.lastRegression : null
      const verificationRec = isRecord(item.lastVerification) ? item.lastVerification : null
      tasks.push({
        id,
        recommendationId,
        kind: strOrNull(item.kind) ?? '',
        severity: strOrNull(item.severity) ?? 'low',
        subject: strOrNull(item.subject) ?? '',
        group: strOrNull(item.group) ?? 'other',
        action: strOrNull(item.action) ?? '',
        reason: strOrNull(item.reason) ?? '',
        status,
        createdAt: strOrNull(item.createdAt) ?? '',
        updatedAt: strOrNull(item.updatedAt) ?? '',
        ageMinutes: numOrZero(item.ageMinutes),
        evidence: evidenceRec
          ? {
              commit: strOrNull(evidenceRec.commit),
              sha: strOrNull(evidenceRec.sha),
              description: strOrNull(evidenceRec.description),
              recordedAt: strOrNull(evidenceRec.recordedAt),
            }
          : null,
        trend: parseTaskTrend(item.trend),
        regressed: item.regressed === true,
        regressionCount: numOrZero(item.regressionCount),
        lastRegression: lastRegressionRec
          ? {
              measurementId: strOrNull(lastRegressionRec.measurementId) ?? '',
              link: strOrNull(lastRegressionRec.link) ?? '',
              windowLabel: strOrNull(lastRegressionRec.windowLabel),
              detail: strOrNull(lastRegressionRec.detail) ?? '',
            }
          : null,
        verified: item.verified === true || status === 'verified',
        verifiedAt: strOrNull(item.verifiedAt),
        verifyMeasurementId: strOrNull(item.verifyMeasurementId),
        lastVerification: verificationRec
          ? {
              at: strOrNull(verificationRec.at) ?? '',
              measurementId: strOrNull(verificationRec.measurementId) ?? '',
              link: strOrNull(verificationRec.link) ?? '',
              calls: numOrZero(verificationRec.calls),
              errors: numOrZero(verificationRec.errors),
              baselineCalls: numOrZero(verificationRec.baselineCalls),
              baselineErrors: numOrZero(verificationRec.baselineErrors),
              reductionPct: numOrZero(verificationRec.reductionPct),
            }
          : null,
      })
    }
  }
  const regSummaryRec = isRecord(root.regressionSummary) ? root.regressionSummary : {}
  return {
    tasks,
    summary: {
      total: numOrZero(summaryRec.total),
      open: numOrZero(summaryRec.open),
      accepted: numOrZero(summaryRec.accepted),
      resolved: numOrZero(summaryRec.resolved),
      verified: numOrZero(summaryRec.verified),
      dismissed: numOrZero(summaryRec.dismissed),
    },
    regressionSummary: {
      open: numOrZero(regSummaryRec.open),
      verified: numOrZero(regSummaryRec.verified),
      oldest: parseRegressionSummaryItem(regSummaryRec.oldest),
      worst: parseRegressionSummaryItem(regSummaryRec.worst),
    },
    paging: {
      limit: numOrZero(pagingRec.limit) || 10,
      offset: numOrZero(pagingRec.offset),
      total: numOrZero(pagingRec.total),
      returned: numOrZero(pagingRec.returned),
      hasMore: pagingRec.hasMore === true,
      nextOffset: numOrNullOr(pagingRec.nextOffset),
    },
  }
}

function numOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function numOrNullOr(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function parseToolAlert(value: unknown): ToolAlert | null {
  if (!isRecord(value)) return null
  const subject = strOrNull(value.subject)
  const summary = strOrNull(value.summary)
  const severity = value.severity === 'high' || value.severity === 'medium' || value.severity === 'low'
    ? value.severity
    : 'low'
  if (!subject || !summary) return null
  return {
    id: strOrNull(value.id) ?? `${severity}:${subject}`,
    kind: strOrNull(value.kind) ?? 'anomaly',
    severity,
    subject,
    summary,
  }
}

function parseToolObservability(raw: unknown): ToolObsData {
  const root = isRecord(raw) ? raw : {}
  const windowRec = isRecord(root.window) ? root.window : {}
  const pagingRec = isRecord(root.paging) ? root.paging : {}
  const facetsRec = isRecord(root.facets) ? root.facets : {}
  const alerts = Array.isArray(root.alerts)
    ? (root.alerts.map(parseToolAlert).filter((item) => item !== null) as ToolAlert[])
    : []
  const tools: ToolObsRow[] = []
  if (Array.isArray(root.tools)) {
    for (const item of root.tools) {
      if (!isRecord(item)) continue
      const tool = strOrNull(item.tool)
      if (!tool) continue
      const trendRec = isRecord(item.trend) ? item.trend : {}
      const rowAlerts = Array.isArray(item.alerts)
        ? (item.alerts.map(parseToolAlert).filter((alert) => alert !== null) as ToolAlert[])
        : []
      tools.push({
        tool,
        group: strOrNull(item.group) ?? 'other',
        calls: numOrZero(item.calls),
        errors: numOrZero(item.errors),
        errorRate: numOrZero(item.errorRate),
        p50Ms: numOrZero(item.p50Ms),
        p95Ms: numOrZero(item.p95Ms),
        p99Ms: numOrZero(item.p99Ms),
        avgPayloadBytes: numOrZero(item.avgPayloadBytes),
        maxPayloadBytes: numOrZero(item.maxPayloadBytes),
        lastCallAt: strOrNull(item.lastCallAt) ?? '',
        trend: {
          previousCalls: numOrZero(trendRec.previousCalls),
          callsDeltaPct: numOrNullOr(trendRec.callsDeltaPct),
          errorRateDeltaPts: numOrNullOr(trendRec.errorRateDeltaPts),
          p95DeltaPct: numOrNullOr(trendRec.p95DeltaPct),
          avgPayloadDeltaPct: numOrNullOr(trendRec.avgPayloadDeltaPct),
        },
        alerts: rowAlerts,
      })
    }
  }
  const feedbackRec = isRecord(root.feedback) ? root.feedback : {}
  const feedbackSources: FeedbackSourceRow[] = []
  if (Array.isArray(feedbackRec.sources)) {
    for (const item of feedbackRec.sources) {
      if (!isRecord(item)) continue
      const source = strOrNull(item.source)
      if (!source) continue
      const quality =
        item.quality === 'good' || item.quality === 'fair' || item.quality === 'poor' || item.quality === 'limited'
          ? item.quality
          : 'limited'
      const worstTools: FeedbackWorstToolRow[] = []
      if (Array.isArray(item.worstTools)) {
        for (const worst of item.worstTools) {
          if (!isRecord(worst)) continue
          const tool = strOrNull(worst.tool)
          if (!tool) continue
          worstTools.push({
            tool,
            errors: numOrZero(worst.errors),
            calls: numOrZero(worst.calls),
            errorRate: numOrZero(worst.errorRate),
          })
        }
      }
      feedbackSources.push({
        source,
        reports: numOrZero(item.reports),
        calls: numOrZero(item.calls),
        okCalls: numOrZero(item.okCalls),
        errorCalls: numOrZero(item.errorCalls),
        successRate: numOrZero(item.successRate),
        errorRate: numOrZero(item.errorRate),
        tools: numOrZero(item.tools),
        worstTools,
        avgDurationMs: numOrNullOr(item.avgDurationMs),
        lastReceivedAt: strOrNull(item.lastReceivedAt) ?? '',
        quality,
      })
    }
  }
  return {
    windowMinutes: numOrZero(windowRec.minutes) || 60,
    paging: {
      limit: numOrZero(pagingRec.limit) || 10,
      offset: numOrZero(pagingRec.offset),
      total: numOrZero(pagingRec.total),
      returned: numOrZero(pagingRec.returned),
      hasMore: pagingRec.hasMore === true,
      nextOffset: numOrNullOr(pagingRec.nextOffset),
    },
    facets: {
      groups: Array.isArray(facetsRec.groups)
        ? facetsRec.groups.filter((group): group is string => typeof group === 'string')
        : [],
    },
    alerts,
    tools,
    feedback: { sources: feedbackSources },
  }
}

function parseRecommendations(raw: unknown): RecommendationData {
  const root = isRecord(raw) ? raw : {}
  const windowRec = isRecord(root.window) ? root.window : {}
  const pagingRec = isRecord(root.paging) ? root.paging : {}
  const summaryRec = isRecord(root.summary) ? root.summary : {}
  const recommendations: RecommendationRow[] = []
  if (Array.isArray(root.recommendations)) {
    for (const item of root.recommendations) {
      if (!isRecord(item)) continue
      const kind = strOrNull(item.kind)
      const subject = strOrNull(item.subject)
      if (!kind || !subject) continue
      const severity = item.severity === 'high' || item.severity === 'medium' || item.severity === 'low' ? item.severity : 'low'
      const numbersRec = isRecord(item.numbers) ? item.numbers : {}
      const numbers: Record<string, number | string | null> = {}
      for (const [key, value] of Object.entries(numbersRec)) {
        if (typeof value === 'number' || typeof value === 'string' || value === null) numbers[key] = value
      }
      recommendations.push({
        id: strOrNull(item.id) ?? `${kind}:${subject}`,
        kind,
        severity,
        subjectType: strOrNull(item.subjectType) ?? 'tool',
        subject,
        group: strOrNull(item.group) ?? 'other',
        reason: strOrNull(item.reason) ?? '',
        numbers,
        action: strOrNull(item.action) ?? '',
        effect: parseEffect(item.effect),
      })
    }
  }
  return {
    windowMinutes: numOrZero(windowRec.minutes) || 60,
    paging: {
      limit: numOrZero(pagingRec.limit) || 5,
      offset: numOrZero(pagingRec.offset),
      total: numOrZero(pagingRec.total),
      returned: numOrZero(pagingRec.returned),
      hasMore: pagingRec.hasMore === true,
      nextOffset: numOrNullOr(pagingRec.nextOffset),
    },
    summary: {
      total: numOrZero(summaryRec.total),
      high: numOrZero(summaryRec.high),
      medium: numOrZero(summaryRec.medium),
      low: numOrZero(summaryRec.low),
    },
    recommendations,
  }
}

function signedPct(value: number | null): string {
  if (value === null) return '—'
  const digits = value > 0 ? `+${formatNumber(value, { maximumFractionDigits: 1 })}%` : `${formatNumber(value, { maximumFractionDigits: 1 })}%`
  return digits
}

const ALERT_BOX: Record<ToolAlertSeverity, string> = {
  high: 'border-danger/70 bg-danger/20 text-danger',
  medium: 'border-warn/60 bg-warn/20 text-warn',
  low: 'border-ph-faint bg-ph/10 text-ph',
}

const ALERT_LABEL: Record<ToolAlertSeverity, CatalogKey> = {
  high: 'toolObs.alert.high',
  medium: 'toolObs.alert.medium',
  low: 'toolObs.alert.low',
}

const OBS_SORTS: Array<{ value: string; labelKey: CatalogKey }> = [
  { value: 'p95Ms', labelKey: 'toolObs.sort.p95Ms' },
  { value: 'calls', labelKey: 'toolObs.sort.calls' },
  { value: 'errors', labelKey: 'toolObs.sort.errors' },
  { value: 'errorRate', labelKey: 'toolObs.sort.errorRate' },
  { value: 'avgPayloadBytes', labelKey: 'toolObs.sort.avgPayloadBytes' },
  { value: 'lastCallAt', labelKey: 'toolObs.sort.lastCallAt' },
]
const OBS_LIMIT = 10
const REC_LIMIT = 5

const REC_KINDS: Array<{ value: string; labelKey: CatalogKey }> = [
  { value: '', labelKey: 'learn.filter.all' },
  { value: 'high_error_rate', labelKey: 'learn.kind.high_error_rate' },
  { value: 'p95_regression', labelKey: 'learn.kind.p95_regression' },
  { value: 'large_schema_low_usage', labelKey: 'learn.kind.large_schema_low_usage' },
  { value: 'validation_error_group', labelKey: 'learn.kind.validation_error_group' },
  { value: 'feedback_error_pattern', labelKey: 'learn.kind.feedback_error_pattern' },
  { value: 'open_regressions', labelKey: 'learn.kind.open_regressions' },
  { value: 'never_used', labelKey: 'learn.kind.never_used' },
]

const REC_KIND_LABEL: Record<string, CatalogKey> = {
  high_error_rate: 'learn.kind.high_error_rate',
  p95_regression: 'learn.kind.p95_regression',
  large_schema_low_usage: 'learn.kind.large_schema_low_usage',
  never_used: 'learn.kind.never_used',
  validation_error_group: 'learn.kind.validation_error_group',
  feedback_error_pattern: 'learn.kind.feedback_error_pattern',
  open_regressions: 'learn.kind.open_regressions',
}

const REC_REASON_KEYS: Record<string, CatalogKey> = {
  high_error_rate: 'learn.reason.high_error_rate',
  p95_regression: 'learn.reason.p95_regression',
  large_schema_low_usage: 'learn.reason.large_schema_low_usage',
  never_used: 'learn.reason.never_used',
  validation_error_group: 'learn.reason.validation_error_group',
  feedback_error_pattern: 'learn.reason.feedback_error_pattern',
  open_regressions: 'learn.reason.open_regressions',
}

const REC_ACTION_KEYS: Record<string, CatalogKey> = {
  high_error_rate: 'learn.action.high_error_rate',
  p95_regression: 'learn.action.p95_regression',
  large_schema_low_usage: 'learn.action.large_schema_low_usage',
  never_used: 'learn.action.never_used',
  validation_error_group: 'learn.action.validation_error_group',
  feedback_error_pattern: 'learn.action.feedback_error_pattern',
  open_regressions: 'learn.action.open_regressions',
}

const QUALITY_LABEL: Record<FeedbackSourceRow['quality'], CatalogKey> = {
  good: 'learn.feedback.quality.good',
  fair: 'learn.feedback.quality.fair',
  poor: 'learn.feedback.quality.poor',
  limited: 'learn.feedback.quality.limited',
}

const EFFECT_LABEL: Record<EffectStatus, CatalogKey> = {
  IMPROVED: 'learn.effect.improved',
  UNCHANGED: 'learn.effect.unchanged',
  WORSE: 'learn.effect.worse',
  INSUFFICIENT_DATA: 'learn.effect.insufficient',
}

const EFFECT_BOX: Record<EffectStatus, string> = {
  IMPROVED: 'border-ok/60 bg-ok/20 text-ok',
  UNCHANGED: 'border-ph-faint bg-ph/10 text-ph',
  WORSE: 'border-danger/70 bg-danger/20 text-danger',
  INSUFFICIENT_DATA: 'border-line bg-raised text-muted-ink',
}

const TASK_STATUS_LABEL: Record<TaskStatus, CatalogKey> = {
  open: 'learn.tasks.status.open',
  accepted: 'learn.tasks.status.accepted',
  resolved: 'learn.tasks.status.resolved',
  verified: 'learn.tasks.status.verified',
  dismissed: 'learn.tasks.status.dismissed',
}

function parseTraceEvents(raw: unknown): TracePoint[] {
  if (!isRecord(raw) || !Array.isArray(raw.events)) return []
  const points: TracePoint[] = []
  for (const item of raw.events) {
    if (!isRecord(item)) continue
    const ts = strOrNull(item.ts)
    const kind = strOrNull(item.kind)
    if (!ts || !kind) continue
    const meta = isRecord(item.meta) ? item.meta : null
    points.push({
      ts,
      kind,
      status: strOrNull(item.status),
      failure: meta?.failure === true,
    })
  }
  return points
}

function dependencyOfTool(tool: string): string | null {
  if (tool === 'web_fetch' || tool.startsWith('web_')) return 'web'
  if (tool === 'http_request' || tool.startsWith('http_')) return 'http'
  if (tool.startsWith('browser_')) return 'browser'
  if (tool.startsWith('deploy_') || tool.startsWith('pr_')) return 'deploy'
  if (tool === 'mcp_bridge_call' || tool.startsWith('bridge_')) return 'bridge'
  if (/^(mail|email|imap|gmail)_/.test(tool)) return 'mail'
  return null
}

function sumOrNull(values: Array<number | null>): number | null {
  let total = 0
  for (const value of values) {
    if (value === null) return null
    total += value
  }
  return total
}

function aggregateDependency(
  tools: ToolMetric[] | null,
  dependency: string,
): { errors: number | null; blocks: number | null } {
  if (!tools) return { errors: null, blocks: null }
  const rows = tools.filter((row) => dependencyOfTool(row.tool) === dependency)
  return {
    errors: sumOrNull(rows.map((row) => row.errors)),
    blocks: sumOrNull(rows.map((row) => row.circuitBlocked)),
  }
}

function formatTime(ms: number): string {
  return new Intl.DateTimeFormat(localeId(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(ms))
}

function hourLabel(ms: number): string {
  return String(new Date(ms).getHours()).padStart(2, '0')
}

function signedDelta(delta: number): string {
  return delta > 0 ? `+${formatNumber(delta)}` : formatNumber(delta)
}

export function CallHealthView({ refreshSignal }: CallHealthViewProps) {
  const [data, setData] = useState<CallHealthData | null>(null)
  const [previousTotals, setPreviousTotals] = useState<CallHealthTotals | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastReadAt, setLastReadAt] = useState<string | null>(null)
  const [traceEvents, setTraceEvents] = useState<TracePoint[] | null>(null)
  const [traceError, setTraceError] = useState(false)
  const [chartNow, setChartNow] = useState<number>(() => Date.now())
  const [obs, setObs] = useState<ToolObsData | null>(null)
  const [obsLoading, setObsLoading] = useState(true)
  const [obsError, setObsError] = useState<string | null>(null)
  const [obsNameInput, setObsNameInput] = useState('')
  const [obsFilters, setObsFilters] = useState({ name: '', group: '', sort: 'p95Ms', order: 'desc', offset: 0 })
  const [recs, setRecs] = useState<RecommendationData | null>(null)
  const [recsLoading, setRecsLoading] = useState(true)
  const [recsError, setRecsError] = useState<string | null>(null)
  const [recFilters, setRecFilters] = useState({ kind: '', offset: 0 })
  const [tasks, setTasks] = useState<RecommendationTasksData | null>(null)
  const [taskFilter, setTaskFilter] = useState<'all' | 'open_regressions' | 'verified'>('all')
  const [tasksLoading, setTasksLoading] = useState(true)
  const [tasksError, setTasksError] = useState<string | null>(null)

  const previousRef = useRef<CallHealthTotals | null>(null)
  const inFlightRef = useRef(false)

  const loadObs = useCallback(async () => {
    setObsLoading(true)
    try {
      const params = new URLSearchParams({
        windowMinutes: '60',
        limit: String(OBS_LIMIT),
        offset: String(obsFilters.offset),
        sort: obsFilters.sort,
        order: obsFilters.order,
      })
      if (obsFilters.name) params.set('name', obsFilters.name)
      if (obsFilters.group) params.set('group', obsFilters.group)
      const raw = await apiRequest<unknown>(`/api/observability/tools?${params.toString()}`)
      setObs(parseToolObservability(raw))
      setObsError(null)
    } catch (err) {
      setObsError(err instanceof Error ? err.message : __t('toolObs.loadError'))
    } finally {
      setObsLoading(false)
    }
  }, [obsFilters])

  const loadRecs = useCallback(async () => {
    setRecsLoading(true)
    try {
      const params = new URLSearchParams({
        windowMinutes: '60',
        limit: String(REC_LIMIT),
        offset: String(recFilters.offset),
      })
      if (recFilters.kind) params.set('kind', recFilters.kind)
      const raw = await apiRequest<unknown>(`/api/observability/recommendations?${params.toString()}`)
      setRecs(parseRecommendations(raw))
      setRecsError(null)
    } catch (err) {
      setRecsError(err instanceof Error ? err.message : __t('learn.loadError'))
    } finally {
      setRecsLoading(false)
    }
  }, [recFilters])

  const loadTasks = useCallback(async () => {
    setTasksLoading(true)
    try {
      const params = new URLSearchParams({ limit: '10' })
      if (taskFilter === 'open_regressions') {
        params.set('status', 'open')
        params.set('regressed', '1')
      } else if (taskFilter === 'verified') {
        params.set('verified', '1')
      }
      const raw = await apiRequest<unknown>(`/api/observability/tasks?${params.toString()}`)
      setTasks(parseRecommendationTasks(raw))
      setTasksError(null)
    } catch (err) {
      setTasksError(err instanceof Error ? err.message : __t('learn.tasks.loadError'))
    } finally {
      setTasksLoading(false)
    }
  }, [taskFilter])

  useEffect(() => {
    void loadObs()
  }, [loadObs, refreshSignal])

  useEffect(() => {
    void loadRecs()
  }, [loadRecs, refreshSignal])

  useEffect(() => {
    void loadTasks()
  }, [loadTasks, refreshSignal])

  const load = useCallback(async () => {
    if (inFlightRef.current) return
    inFlightRef.current = true
    setLoading(true)
    try {
      const [resilienceResult, tracesResult] = await Promise.allSettled([
        apiRequest<unknown>('/api/mcp/resilience'),
        apiRequest<unknown>('/api/traces?limit=1000'),
      ])
      if (resilienceResult.status === 'rejected') throw resilienceResult.reason

      const parsed = parseResilience(resilienceResult.value)
      const previous = previousRef.current
      previousRef.current = parsed.totals
      setPreviousTotals(previous)
      setData(parsed)
      setError(null)
      setLastReadAt(new Date().toISOString())

      if (tracesResult.status === 'fulfilled') {
        setTraceEvents(parseTraceEvents(tracesResult.value))
        setTraceError(false)
      } else {
        setTraceError(true)
      }
      setChartNow(Date.now())
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('callHealth.loadError'))
    } finally {
      inFlightRef.current = false
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshSignal])

  useEffect(() => {
    const timer = window.setInterval(() => {
      void load()
      void loadObs()
      void loadRecs()
      void loadTasks()
    }, AUTO_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load, loadObs, loadRecs, loadTasks])

  const circuitRows = useMemo<CircuitTableRow[]>(() => {
    if (!data) return []
    return DEPENDENCIES.map((dependency) => {
      const known = data.circuits !== null
      const circuit = data.circuits?.find((row) => row.dependency === dependency) ?? null
      const state: CircuitState | null = !known
        ? null
        : circuit
          ? circuit.state
          : 'closed'
      const reopenAt = state === 'open' ? circuit?.openUntil ?? null : null
      const seconds = reopenAt !== null ? Math.max(0, Math.ceil((reopenAt - chartNow) / 1000)) : null
      const aggregated = aggregateDependency(data.tools, dependency)
      return {
        dependency,
        state,
        reopenAt,
        seconds,
        errors: aggregated.errors,
        blocks: aggregated.blocks,
      }
    })
  }, [data, chartNow])

  const chart = useMemo(() => {
    if (traceEvents === null) return null
    const endHour = Math.floor(chartNow / 3_600_000)
    const start = (endHour - (CHART_HOURS - 1)) * 3_600_000
    const buckets: HourBucket[] = Array.from({ length: CHART_HOURS }, (_, index) => ({
      start: start + index * 3_600_000,
      calls: 0,
      errors: 0,
    }))
    let totalCalls = 0
    let totalErrors = 0
    for (const point of traceEvents) {
      if (point.kind !== 'tool') continue
      const timestamp = Date.parse(point.ts)
      if (!Number.isFinite(timestamp) || timestamp < start || timestamp >= start + CHART_HOURS * 3_600_000) {
        continue
      }
      const index = Math.min(CHART_HOURS - 1, Math.floor((timestamp - start) / 3_600_000))
      if (index < 0) continue
      buckets[index]!.calls += 1
      totalCalls += 1
      if (point.status === 'error' || point.failure) {
        buckets[index]!.errors += 1
        totalErrors += 1
      }
    }
    const maxValue = Math.max(1, ...buckets.map((bucket) => bucket.calls), ...buckets.map((bucket) => bucket.errors))
    return {
      buckets,
      totalCalls,
      totalErrors,
      maxValue,
      any: totalCalls > 0 || totalErrors > 0,
    }
  }, [traceEvents, chartNow])

  const deltaText = useCallback(
    (key: MetricKey): string => {
      if (!data) return __t('callHealth.noData')
      const value = data.totals[key]
      if (value === null) return __t('callHealth.noData')
      if (!previousTotals) return __t('callHealth.firstRead')
      const previous = previousTotals[key]
      if (previous === null) return __t('callHealth.noData')
      if (value === previous) return __t('callHealth.deltaSame')
      return __t('callHealth.deltaMove', { delta: signedDelta(value - previous) })
    },
    [data, previousTotals],
  )

  const recParams = (rec: RecommendationRow): Record<string, string> => {
    const n = rec.numbers
    return {
      subject: rec.subject,
      group: rec.group,
      rate: formatNumber(numOrZero(n.errorRate) * 100, { maximumFractionDigits: 1 }),
      errors: formatNumber(numOrZero(n.errors)),
      validationErrors: formatNumber(numOrZero(n.validationErrors)),
      calls: formatNumber(numOrZero(n.calls)),
      minutes: formatNumber(numOrZero(n.windowMinutes)),
      recent: formatNumber(numOrZero(n.recentP95Ms), { maximumFractionDigits: 1 }),
      baseline: formatNumber(numOrZero(n.baselineP95Ms), { maximumFractionDigits: 1 }),
      ratio: formatNumber(numOrZero(n.ratio), { maximumFractionDigits: 2 }),
      samples: formatNumber(numOrZero(n.recentSamples)),
      schema: formatNumber(numOrZero(n.schemaBytes)),
      events: formatNumber(numOrZero(n.toolEvents)),
      tools: formatNumber(numOrZero(n.toolsAffected)),
      count: formatNumber(numOrZero(n.count)),
      message: typeof n.message === 'string' ? n.message : '',
      sources: typeof n.sourceNames === 'string' ? n.sourceNames : formatNumber(numOrZero(n.sources)),
      open: formatNumber(numOrZero(n.open)),
      windowLabel: typeof n.windowLabel === 'string' ? n.windowLabel : '',
      windowStatus: typeof n.windowStatus === 'string' ? n.windowStatus : '',
      taskId: typeof n.taskId === 'string' ? n.taskId : '',
    }
  }
  const recReason = (rec: RecommendationRow): string => {
    const key = REC_REASON_KEYS[rec.kind]
    return key ? __t(key, recParams(rec)) : rec.reason
  }
  const recAction = (rec: RecommendationRow): string => {
    const key = REC_ACTION_KEYS[rec.kind]
    return key ? __t(key, recParams(rec)) : rec.action
  }
  const feedbackSources = obs?.feedback.sources ?? []

  const banner = (
    <div className="tube phosphor">
      <div className="tube-content flex flex-col gap-4 p-5 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-2">
            <HeartPulse className="h-4 w-4 shrink-0" aria-hidden="true" />
            <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('callHealth.title')}</h2>
          </div>
          <p className="text-body text-ink">{__t('callHealth.subtitle')}</p>
          <p className="font-mono text-micro tabular-nums text-ink">
            {lastReadAt
              ? __t('callHealth.lastRead', { when: formatTimestamp(lastReadAt) })
              : loading
                ? __t('callHealth.loading')
                : __t('callHealth.noData')}
            <br />
            {__t('callHealth.autoRefresh')}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void load()
              void loadObs()
              void loadRecs()
              void loadTasks()
            }}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 border-2 border-ph-faint px-3 py-1.5 text-body text-ph hover:bg-ph/15"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading || obsLoading || recsLoading || tasksLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{__t('callHealth.refresh')}</span>
          </button>
        </div>
      </div>
      <div className="tube-layer tube-scanlines" aria-hidden="true" />
      <div className="tube-layer tube-vignette" aria-hidden="true" />
    </div>
  )

  if (!data) {
    return (
      <div className="space-y-4">
        {banner}
        {error ? (
          <div role="alert" className="border-2 border-danger/70 bg-danger/30 p-3.5 text-body text-ink">
            {error === __t('callHealth.loadError') ? error : `${__t('callHealth.loadError')} ${error}`}
          </div>
        ) : (
          <p role="status" className="p-4 text-ph-dim">
            {__t('callHealth.loading')}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {banner}

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void load()}
        />
      )}

      <section aria-labelledby="tool-observability-heading" className="space-y-3 border-2 border-ph-faint bg-surface p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="tool-observability-heading" className="text-lead uppercase tracking-wide text-ph">
            {__t('toolObs.title')}
          </h3>
          <span className="font-mono text-micro text-muted-ink">
            {obs ? __t('toolObs.window', { minutes: formatNumber(obs.windowMinutes) }) : __t('callHealth.loading')}
          </span>
        </div>
        <p className="text-body text-ink">{__t('toolObs.subtitle')}</p>

        {obsError && (
          <ListState kind="error" message={safeErrorMessage(obsError, __t('toolObs.loadError'))} onAction={() => void loadObs()} />
        )}

        {obs && obs.alerts.length > 0 && (
          <div className="space-y-1.5">
            <h4 className="font-mono text-micro uppercase tracking-wide text-ph">
              {__t('toolObs.alert.heading', { count: formatNumber(obs.alerts.length) })}
            </h4>
            <ul className="space-y-1">
              {obs.alerts.map((alert) => (
                <li
                  key={alert.id}
                  className={`flex flex-wrap items-baseline gap-x-2 border-l-2 px-2 py-1 text-micro ${ALERT_BOX[alert.severity]}`}
                >
                  <span className="font-mono uppercase">{__t(ALERT_LABEL[alert.severity])}</span>
                  <span className="font-mono text-ph">{alert.subject}</span>
                  <span className="text-ink">{alert.summary}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {obs && obs.alerts.length === 0 && (
          <p className="font-mono text-micro text-muted-ink">{__t('toolObs.alert.none')}</p>
        )}

        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            setObsFilters((current) => ({ ...current, name: obsNameInput.trim().slice(0, 120), offset: 0 }))
          }}
        >
          <label className="flex min-w-0 flex-col gap-1 font-mono text-micro text-muted-ink">
            <span>{__t('toolObs.filter.name')}</span>
            <input
              type="search"
              value={obsNameInput}
              onChange={(event) => setObsNameInput(event.target.value)}
              placeholder={__t('toolObs.filter.namePlaceholder')}
              className="min-h-8 w-40 border border-ph-faint bg-bg px-2 py-1 font-mono text-micro text-ink"
            />
          </label>
          <label className="flex flex-col gap-1 font-mono text-micro text-muted-ink">
            <span>{__t('toolObs.filter.group')}</span>
            <select
              value={obsFilters.group}
              onChange={(event) =>
                setObsFilters((current) => ({ ...current, group: event.target.value, offset: 0 }))
              }
              className="min-h-8 border border-ph-faint bg-bg px-2 py-1 font-mono text-micro text-ink"
            >
              <option value="">{__t('toolObs.filter.allGroups')}</option>
              {(obs?.facets.groups ?? []).map((group) => (
                <option key={group} value={group}>
                  {group}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 font-mono text-micro text-muted-ink">
            <span>{__t('toolObs.sort.label')}</span>
            <select
              value={obsFilters.sort}
              onChange={(event) =>
                setObsFilters((current) => ({ ...current, sort: event.target.value, offset: 0 }))
              }
              className="min-h-8 border border-ph-faint bg-bg px-2 py-1 font-mono text-micro text-ink"
            >
              {OBS_SORTS.map((option) => (
                <option key={option.value} value={option.value}>
                  {__t(option.labelKey)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="inline-flex min-h-8 cursor-pointer items-center border-2 border-ph-faint px-3 py-1.5 text-micro text-ph hover:bg-ph/15"
          >
            {__t('toolObs.filter.apply')}
          </button>
        </form>

        <div className="overflow-x-auto" tabIndex={0} aria-label={__t('toolObs.title')}>
          <table className="w-full min-w-[54rem] border-collapse text-left text-micro">
            <thead>
              <tr className="border-b border-line text-muted-ink">
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('toolObs.col.tool')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('toolObs.col.group')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('toolObs.col.calls')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('toolObs.col.errors')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('toolObs.col.errorRate')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('toolObs.col.latency')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('toolObs.col.payload')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('toolObs.col.lastCall')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('toolObs.col.trend')}</th>
              </tr>
            </thead>
            <tbody>
              {obsLoading && !obs && (
                <tr>
                  <td colSpan={9} className="px-2 py-2 text-ink">{__t('toolObs.loading')}</td>
                </tr>
              )}
              {obs && obs.tools.length === 0 && !obsLoading && (
                <tr>
                  <td colSpan={9} className="px-2 py-2 text-ink">{__t('toolObs.noData')}</td>
                </tr>
              )}
              {(obs?.tools ?? []).map((row) => {
                const trendText =
                  row.trend.previousCalls > 0
                    ? `${signedPct(row.trend.callsDeltaPct)} / ${signedPct(row.trend.errorRateDeltaPts)} / ${signedPct(row.trend.avgPayloadDeltaPct)}`
                    : '—'
                return (
                  <tr key={row.tool} className="border-b border-line align-top">
                    <td className="break-words px-2 py-1.5 font-mono text-ink">
                      <span>{row.tool}</span>
                      {row.alerts.length > 0 && (
                        <span className="ml-1 inline-flex items-center gap-1 border border-danger/70 bg-danger/20 px-1 text-micro text-danger">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          {__t('toolObs.alert.badge', { count: formatNumber(row.alerts.length) })}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-muted-ink">{row.group}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatNumber(row.calls)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatNumber(row.errors)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatPercent(row.errorRate, 1)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                      {formatNumber(row.p50Ms)} / {formatNumber(row.p95Ms)} / {formatNumber(row.p99Ms)}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                      {formatNumber(row.avgPayloadBytes)} / {formatNumber(row.maxPayloadBytes)}
                    </td>
                    <td className="px-2 py-1.5 font-mono text-micro text-ink">{formatTimestamp(row.lastCallAt)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink" title={row.trend.previousCalls > 0 ? undefined : __t('toolObs.trendNone')}>
                      {trendText}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {obs && (
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-micro text-muted-ink">
            <span>
              {__t('toolObs.paging', {
                from: formatNumber(obs.paging.total === 0 ? 0 : obs.paging.offset + 1),
                to: formatNumber(obs.paging.offset + obs.paging.returned),
                total: formatNumber(obs.paging.total),
              })}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={obs.paging.offset <= 0}
                onClick={() =>
                  setObsFilters((current) => ({ ...current, offset: Math.max(0, current.offset - OBS_LIMIT) }))
                }
                className="inline-flex min-h-8 cursor-pointer items-center border border-ph-faint px-2 py-1 text-micro text-ph hover:bg-ph/15 disabled:cursor-default disabled:opacity-40"
              >
                {__t('toolObs.prev')}
              </button>
              <button
                type="button"
                disabled={!obs.paging.hasMore}
                onClick={() =>
                  setObsFilters((current) => ({ ...current, offset: obs.paging.nextOffset ?? current.offset }))
                }
                className="inline-flex min-h-8 cursor-pointer items-center border border-ph-faint px-2 py-1 text-micro text-ph hover:bg-ph/15 disabled:cursor-default disabled:opacity-40"
              >
                {__t('toolObs.next')}
              </button>
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="tool-learning-heading" className="space-y-3 border-2 border-ph-faint bg-surface p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="tool-learning-heading" className="text-lead uppercase tracking-wide text-ph">
            {__t('learn.title')}
          </h3>
          <span className="font-mono text-micro text-muted-ink">
            {recs ? __t('toolObs.window', { minutes: formatNumber(recs.windowMinutes) }) : __t('callHealth.loading')}
          </span>
        </div>
        <p className="text-body text-ink">{__t('learn.subtitle')}</p>

        {recsError && (
          <ListState kind="error" message={safeErrorMessage(recsError, __t('learn.loadError'))} onAction={() => void loadRecs()} />
        )}

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 font-mono text-micro text-muted-ink">
            <span>{__t('learn.filter.kind')}</span>
            <select
              value={recFilters.kind}
              onChange={(event) => setRecFilters({ kind: event.target.value, offset: 0 })}
              className="min-h-8 border border-ph-faint bg-bg px-2 py-1 font-mono text-micro text-ink"
            >
              {REC_KINDS.map((item) => (
                <option key={item.value || 'all'} value={item.value}>
                  {__t(item.labelKey)}
                </option>
              ))}
            </select>
          </label>
          {recs && (
            <span className="pb-1 font-mono text-micro text-muted-ink">
              {__t('learn.summary', {
                total: formatNumber(recs.summary.total),
                high: formatNumber(recs.summary.high),
                medium: formatNumber(recs.summary.medium),
                low: formatNumber(recs.summary.low),
              })}
            </span>
          )}
        </div>

        <div className="overflow-x-auto border border-line">
          <table className="w-full border-collapse text-left text-micro">
            <thead>
              <tr className="border-b border-line text-muted-ink">
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.severity')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.kind')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.subject')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.reason')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.effect')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.action')}</th>
              </tr>
            </thead>
            <tbody>
              {recsLoading && !recs && (
                <tr>
                  <td colSpan={6} className="px-2 py-2 text-ink">{__t('learn.loading')}</td>
                </tr>
              )}
              {recs && recs.recommendations.length === 0 && !recsLoading && (
                <tr>
                  <td colSpan={6} className="px-2 py-2 text-ink">{__t('learn.none')}</td>
                </tr>
              )}
              {(recs?.recommendations ?? []).map((rec) => (
                <tr key={rec.id} className="border-b border-line align-top">
                  <td className="px-2 py-1.5">
                    <span className={`inline-flex border border-current/40 px-1 font-mono text-micro uppercase ${ALERT_BOX[rec.severity]}`}>
                      {__t(ALERT_LABEL[rec.severity])}
                    </span>
                  </td>
                  <td className="px-2 py-1.5 text-ink">
                    {REC_KIND_LABEL[rec.kind] ? __t(REC_KIND_LABEL[rec.kind]!) : rec.kind}
                  </td>
                  <td className="break-words px-2 py-1.5 font-mono text-ink">{rec.subject}</td>
                  <td className="px-2 py-1.5 text-ink">{recReason(rec)}</td>
                  <td className="px-2 py-1.5 align-top">
                    <span
                      className={`inline-flex border px-1 font-mono text-micro uppercase ${EFFECT_BOX[rec.effect.status]}`}
                    >
                      {__t(EFFECT_LABEL[rec.effect.status])}
                    </span>
                    <div className="mt-1 font-mono text-micro text-muted-ink">
                      {__t('learn.effect.summary', {
                        beforeErrors: formatNumber(rec.effect.before.errors),
                        afterErrors: formatNumber(rec.effect.after.errors),
                        beforeCalls: formatNumber(rec.effect.before.calls),
                        afterCalls: formatNumber(rec.effect.after.calls),
                        beforeP95: formatNumber(rec.effect.before.p95Ms, { maximumFractionDigits: 1 }),
                        afterP95: formatNumber(rec.effect.after.p95Ms, { maximumFractionDigits: 1 }),
                      })}
                    </div>
                    {rec.effect.baselineAt && (
                      <div className="mt-0.5 font-mono text-micro text-muted-ink">
                        {__t('learn.effect.baseline', { at: formatTimestamp(rec.effect.baselineAt) })}
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-ink">{recAction(rec)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {recs && (
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-micro text-muted-ink">
            <span>
              {__t('toolObs.paging', {
                from: formatNumber(recs.paging.total === 0 ? 0 : recs.paging.offset + 1),
                to: formatNumber(recs.paging.offset + recs.paging.returned),
                total: formatNumber(recs.paging.total),
              })}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={recs.paging.offset <= 0}
                onClick={() => setRecFilters((current) => ({ ...current, offset: Math.max(0, current.offset - REC_LIMIT) }))}
                className="inline-flex min-h-8 cursor-pointer items-center border border-ph-faint px-2 py-1 text-micro text-ph hover:bg-ph/15 disabled:cursor-default disabled:opacity-40"
              >
                {__t('toolObs.prev')}
              </button>
              <button
                type="button"
                disabled={!recs.paging.hasMore}
                onClick={() => setRecFilters((current) => ({ ...current, offset: recs.paging.nextOffset ?? current.offset }))}
                className="inline-flex min-h-8 cursor-pointer items-center border border-ph-faint px-2 py-1 text-micro text-ph hover:bg-ph/15 disabled:cursor-default disabled:opacity-40"
              >
                {__t('toolObs.next')}
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2 border-t border-line pt-3">
          <h4 className="font-mono text-micro uppercase tracking-wide text-ph">{__t('learn.feedback.title')}</h4>
          <p className="text-micro text-muted-ink">{__t('learn.feedback.subtitle')}</p>
          <div className="overflow-x-auto border border-line">
            <table className="w-full border-collapse text-left text-micro">
              <thead>
                <tr className="border-b border-line text-muted-ink">
                  <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.feedback.source')}</th>
                  <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.feedback.quality')}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('learn.feedback.reports')}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('learn.feedback.calls')}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('learn.feedback.success')}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('learn.feedback.tools')}</th>
                  <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.feedback.worst')}</th>
                  <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.feedback.last')}</th>
                </tr>
              </thead>
              <tbody>
                {!obs && (
                  <tr>
                    <td colSpan={8} className="px-2 py-2 text-ink">{__t('learn.loading')}</td>
                  </tr>
                )}
                {obs && feedbackSources.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-2 py-2 text-ink">{__t('learn.feedback.empty')}</td>
                  </tr>
                )}
                {feedbackSources.map((row) => (
                  <tr key={row.source} className="border-b border-line align-top">
                    <td className="break-words px-2 py-1.5 font-mono text-ink">{row.source}</td>
                    <td className="px-2 py-1.5 text-ink">{__t(QUALITY_LABEL[row.quality])}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatNumber(row.reports)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatNumber(row.calls)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatPercent(row.successRate, 1)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatNumber(row.tools)}</td>
                    <td className="px-2 py-1.5 font-mono text-ink">
                      {row.worstTools.length === 0
                        ? '—'
                        : row.worstTools
                            .slice(0, 3)
                            .map((worst) => `${worst.tool} (${formatNumber(worst.errors)})`)
                            .join(', ')}
                    </td>
                    <td className="px-2 py-1.5 font-mono text-ink">{row.lastReceivedAt ? formatTimestamp(row.lastReceivedAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-2 border-t border-line pt-3">
          <h4 className="font-mono text-micro uppercase tracking-wide text-ph">{__t('learn.tasks.title')}</h4>
          <p className="text-micro text-muted-ink">{__t('learn.tasks.subtitle')}</p>
          <div className="flex flex-wrap items-center justify-between gap-2 border border-line bg-raised px-2 py-1.5 text-micro">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono uppercase text-ph">{__t('learn.regressions.title')}</span>
              <span className="font-mono text-ink">
                {__t('learn.regressions.open', { count: formatNumber(tasks?.regressionSummary.open ?? 0) })}
              </span>
              <span className="font-mono text-ink">
                {__t('learn.regressions.fromVerified', { count: formatNumber(tasks?.regressionSummary.verified ?? 0) })}
              </span>
              {tasks?.regressionSummary.oldest && (
                <span className="text-muted-ink">
                  {__t('learn.regressions.oldest', { subject: tasks.regressionSummary.oldest.subject })}
                </span>
              )}
              {tasks?.regressionSummary.worst && (
                <span className="text-muted-ink">
                  {__t('learn.regressions.worst', {
                    subject: tasks.regressionSummary.worst.subject,
                    rate: formatNumber(tasks.regressionSummary.worst.errorRate * 100, { maximumFractionDigits: 1 }),
                  })}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href="/api/observability/tasks?status=open&regressed=1"
                onClick={(event) => {
                  event.preventDefault()
                  setTaskFilter('open_regressions')
                }}
                className="font-mono text-ph underline"
              >
                {__t('learn.regressions.link')}
              </a>
              <button
                type="button"
                onClick={() => setTaskFilter('verified')}
                className="font-mono text-ph underline"
              >
                {__t('learn.regressions.verifiedLink')}
              </button>
              {taskFilter !== 'all' && (
                <button type="button" onClick={() => setTaskFilter('all')} className="font-mono text-muted-ink underline">
                  {__t('learn.regressions.clear')}
                </button>
              )}
            </div>
          </div>
          {tasksError && (
            <ListState
              kind="error"
              message={safeErrorMessage(tasksError, __t('learn.tasks.loadError'))}
              onAction={() => void loadTasks()}
            />
          )}
          <div className="overflow-x-auto border border-line">
            <table className="w-full border-collapse text-left text-micro">
              <thead>
                <tr className="border-b border-line text-muted-ink">
                  <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.tasks.col.status')}</th>
                  <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.tasks.col.recommendation')}</th>
                  <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.tasks.col.evidence')}</th>
                  <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.tasks.col.trend')}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('learn.tasks.col.age')}</th>
                </tr>
              </thead>
              <tbody>
                {tasksLoading && !tasks && (
                  <tr>
                    <td colSpan={5} className="px-2 py-2 text-ink">{__t('learn.tasks.loading')}</td>
                  </tr>
                )}
                {tasks && tasks.tasks.length === 0 && !tasksLoading && (
                  <tr>
                    <td colSpan={5} className="px-2 py-2 text-ink">{__t('learn.tasks.empty')}</td>
                  </tr>
                )}
                {(tasks?.tasks ?? []).map((task) => {
                  const evidenceParts = task.evidence
                    ? [
                        task.evidence.commit ? `commit ${task.evidence.commit}` : null,
                        task.evidence.sha ? `sha ${task.evidence.sha}` : null,
                        task.evidence.description ? task.evidence.description : null,
                      ].filter((part): part is string => Boolean(part))
                    : []
                  return (
                    <tr key={task.id} className="border-b border-line align-top">
                      <td className="px-2 py-1.5">
                        <span className="inline-flex border border-line bg-raised px-1 font-mono text-micro uppercase text-ink">
                          {__t(TASK_STATUS_LABEL[task.status])}
                        </span>
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="break-words font-mono text-ink">{task.subject}</div>
                        <div className="text-micro text-muted-ink">
                          {REC_KIND_LABEL[task.kind] ? __t(REC_KIND_LABEL[task.kind]!) : task.kind}
                        </div>
                        <div className="break-words text-micro text-muted-ink">{task.action}</div>
                      </td>
                      <td className="break-words px-2 py-1.5 text-ink">
                        {evidenceParts.length > 0 ? evidenceParts.join(' · ') : __t('learn.tasks.noEvidence')}
                      </td>
                      <td className="px-2 py-1.5 align-top">
                        {task.trend ? (
                          <div className="space-y-1" title={__t('learn.trend.verdict')}>
                            <div className="flex flex-wrap items-center gap-1">
                              <span className={`inline-flex border px-1 font-mono text-micro uppercase ${EFFECT_BOX[task.trend.verdict]}`}>
                                {__t(EFFECT_LABEL[task.trend.verdict])}
                              </span>
                              {task.regressed && (
                                <span className="inline-flex border border-danger/70 bg-danger/20 px-1 font-mono text-micro uppercase text-danger">
                                  {__t('learn.trend.regressed')}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {task.trend.windows.map((window) => (
                                <span
                                  key={window.label}
                                  className={`inline-flex border px-1 font-mono text-micro ${EFFECT_BOX[window.status]}`}
                                  title={`${window.label}: ${window.status} (${window.calls} calls, ${window.errors} errors)`}
                                >
                                  {window.label} {window.status === 'IMPROVED' ? '\u2191' : window.status === 'WORSE' ? '\u2193' : window.status === 'UNCHANGED' ? '=' : '\u00b7'}
                                </span>
                              ))}
                            </div>
                            {task.trend.verdictSentence && (
                              <div className="break-words text-micro text-muted-ink">{task.trend.verdictSentence}</div>
                            )}
                            {task.lastRegression && (
                              <a
                                className="inline-block break-all font-mono text-micro text-ph underline"
                                href={task.lastRegression.link}
                              >
                                {task.lastRegression.windowLabel ?? task.lastRegression.measurementId}
                              </a>
                            )}
                            {task.verified && task.lastVerification?.link && (
                              <a
                                className="inline-block break-all font-mono text-micro text-ph underline"
                                href={task.lastVerification.link}
                              >
                                {__t('learn.trend.verified', { pct: formatNumber(task.lastVerification.reductionPct, { maximumFractionDigits: 1 }) })}
                              </a>
                            )}
                          </div>
                        ) : (
                          <span className="text-micro text-muted-ink">{__t('learn.trend.noData')}</span>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {__t('learn.tasks.ageMinutes', { minutes: formatNumber(task.ageMinutes) })}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section aria-labelledby="call-health-totals-heading" className="space-y-3">
        <h3 id="call-health-totals-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('callHealth.section.totals')}
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {METRICS.map((metric) => {
            const value = data.totals[metric.key]
            return (
              <article key={metric.key} className="rounded-lg border border-line bg-surface p-4">
                <h4 className="text-body font-medium text-ink">{__t(metric.labelKey)}</h4>
                <p className="mt-2 font-mono text-2xl tabular-nums text-ph">
                  {value === null ? __t('callHealth.noData') : formatNumber(value)}
                </p>
                <p className="mt-1 font-mono text-micro text-muted-ink">{deltaText(metric.key)}</p>
              </article>
            )
          })}
        </div>
      </section>

      <section aria-labelledby="call-health-circuits-heading" className="space-y-3">
        <h3 id="call-health-circuits-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('callHealth.section.circuits')}
        </h3>
        <p className="text-body text-ink">{__t('callHealth.circuitsNote')}</p>
        <div className="overflow-x-auto" tabIndex={0} aria-label={__t('callHealth.section.circuits')}>
          <table className="w-full min-w-[44rem] border-collapse text-left text-micro">
            <thead>
              <tr className="border-b border-line text-muted-ink">
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('callHealth.table.dependency')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('callHealth.table.state')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('callHealth.table.reopen')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('callHealth.table.errors')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('callHealth.table.blocks')}</th>
              </tr>
            </thead>
            <tbody>
              {circuitRows.map((row) => {
                const meta = row.state ? STATE_META[row.state] : null
                return (
                  <tr key={row.dependency} className="border-b border-line align-top">
                    <td className="break-words px-2 py-1.5 font-mono text-ink">{row.dependency}</td>
                    <td className="px-2 py-1.5">
                      {meta && row.state ? (
                        <span
                          className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-micro text-ink ${meta.box}`}
                        >
                          <meta.icon className={`h-3 w-3 shrink-0 ${meta.iconClass}`} aria-hidden="true" />
                          <span>{__t(meta.labelKey)}</span>
                        </span>
                      ) : (
                        <span className="text-ink">{__t('callHealth.noData')}</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-ink">
                      {row.state === null ? (
                        __t('callHealth.noData')
                      ) : row.state === 'open' ? (
                        row.reopenAt === null ? (
                          __t('callHealth.noData')
                        ) : (
                          <span className="inline-flex flex-wrap items-baseline gap-x-2">
                            <span className="font-mono tabular-nums">{formatTime(row.reopenAt)}</span>
                            <span className="font-mono text-micro text-muted-ink">
                              {row.seconds !== null && row.seconds > 0
                                ? __t('callHealth.reopenIn', { seconds: formatNumber(row.seconds) })
                                : __t('callHealth.afterCooldown')}
                            </span>
                          </span>
                        )
                      ) : (
                        <span aria-hidden="true">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                      {row.errors === null ? __t('callHealth.noData') : formatNumber(row.errors)}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                      {row.blocks === null ? __t('callHealth.noData') : formatNumber(row.blocks)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="call-health-chart-heading" className="space-y-3">
        <h3 id="call-health-chart-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('callHealth.section.chart')}
        </h3>
        <div className="rounded-lg border border-line bg-surface p-4">
          {traceError ? (
            <p className="text-body text-ink">{__t('callHealth.chartError')}</p>
          ) : chart === null ? (
            <p className="text-body text-ink">{__t('callHealth.loading')}</p>
          ) : chart.any ? (
            <>
              <p className="text-body text-ink">
                {__t('callHealth.chartPeriod', {
                  hours: formatNumber(CHART_HOURS),
                  calls: formatNumber(chart.totalCalls),
                  errors: formatNumber(chart.totalErrors),
                })}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-micro text-muted-ink">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2 w-3 bg-ph" aria-hidden="true" />
                  {__t('callHealth.chartCalls')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2 w-3 bg-danger" aria-hidden="true" />
                  {__t('callHealth.chartErrors')}
                </span>
              </div>
              <div
                className="mt-3 flex items-end gap-1"
                role="img"
                aria-label={__t('callHealth.chartPeriod', {
                  hours: formatNumber(CHART_HOURS),
                  calls: formatNumber(chart.totalCalls),
                  errors: formatNumber(chart.totalErrors),
                })}
              >
                {chart.buckets.map((bucket) => (
                  <div
                    key={bucket.start}
                    className="flex min-w-0 flex-1 flex-col items-center gap-1"
                    title={__t('callHealth.chartBucketTitle', {
                      hour: hourLabel(bucket.start),
                      calls: formatNumber(bucket.calls),
                      errors: formatNumber(bucket.errors),
                    })}
                  >
                    <div className="flex h-36 w-full items-end justify-center gap-0.5">
                      <div
                        className="w-2/5 bg-ph"
                        style={{ height: `${(bucket.calls / chart.maxValue) * 100}%` }}
                      />
                      <div
                        className="w-2/5 bg-danger"
                        style={{ height: `${(bucket.errors / chart.maxValue) * 100}%` }}
                      />
                    </div>
                    <span className="font-mono text-micro tabular-nums text-muted-ink">
                      {hourLabel(bucket.start)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-body text-ink">{__t('callHealth.chartEmpty')}</p>
          )}
        </div>
      </section>
    </div>
  )
}
