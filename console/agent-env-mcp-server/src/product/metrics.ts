/**
 * Product metrics with one source.
 *
 * Every number here is counted from a store that already exists: the trace log,
 * the outcome ledger (C1), the cost receipts (C6), the approval gate and the
 * learning stores (C2, C3). Nothing is typed in by hand and nothing keeps a
 * second counter beside the real one, so a number the console shows after a
 * restart is the same number the files hold.
 *
 * Two windows are answered — 7 and 30 days — plus the SLO table and one alert
 * per breached target. A metric with no data says `no_data`; a metric whose
 * target needs a baseline this home does not have says `no_slo`. Neither is
 * reported as a success.
 */
import type { ApprovalRequestRecord, PolicyStore } from '../store/policies.js'
import type { GroundedReflectionStore } from '../store/grounded-reflections.js'
import type { OutcomeRecord, OutcomeStore } from '../store/outcomes.js'
import type { PromotionDecision, PromotionStore } from '../store/promotions.js'
import type { Receipt, ReceiptStore } from '../store/routing.js'
import type { TraceEvent, TraceStore } from '../store/traces.js'

export const PRODUCT_METRICS_VERSION = 1
export const PRODUCT_METRICS_WINDOWS = [7, 30] as const
export type ProductWindowDays = (typeof PRODUCT_METRICS_WINDOWS)[number]

export const PRODUCT_METRIC_IDS = ['ttfs', 'autonomy', 'costPerTask', 'approvalTime', 'learningQuality'] as const
export type ProductMetricId = (typeof PRODUCT_METRIC_IDS)[number]

export type ProductDirection = 'lower_is_better' | 'higher_is_better' | 'measure'
export type ProductMetricState = 'ok' | 'warning' | 'critical' | 'no_slo' | 'no_data'
export type ProductAlertSeverity = 'warning' | 'critical'

/**
 * The targets, and the only place they are written. The runbook repeats them in
 * a line the docs check compares with this table, so a target cannot move in
 * the code without the page failing.
 *
 * `target` is the 0.7 promise from the plan's 3.8 table, except where the plan
 * documents only a 1.0 goal; `stretch` is the 1.0 goal. `measure` means the plan
 * asks for a measurement, not a threshold.
 */
export const PRODUCT_SLO = {
  ttfs: { target: 15, stretch: 5, direction: 'lower_is_better', unit: 'minutes', scope: '0.7' },
  autonomy: { target: 0.5, stretch: 0.8, direction: 'higher_is_better', unit: 'ratio', scope: '0.7' },
  costPerTask: { target: null, stretch: null, direction: 'measure', unit: 'usd', scope: 'none' },
  approvalTime: { target: 5, stretch: 5, direction: 'lower_is_better', unit: 'minutes', scope: '1.0' },
  learningQuality: { target: 1, stretch: 1, direction: 'higher_is_better', unit: 'ratio', scope: '1.0' },
} as const satisfies Record<
  ProductMetricId,
  {
    target: number | null
    stretch: number | null
    direction: ProductDirection
    unit: string
    scope: '0.7' | '1.0' | 'none'
  }
>

export interface ProductAlert {
  /** Stable: SLO_<METRIC>_<SEVERITY>. A caller can branch on it. */
  code: string
  metric: ProductMetricId
  severity: ProductAlertSeverity
  observed: number
  target: number
  message: string
}

export interface ProductMetric {
  id: ProductMetricId
  label: string
  unit: string
  direction: ProductDirection
  value: number | null
  state: ProductMetricState
  target: number | null
  stretch: number | null
  targetScope: '0.7' | '1.0' | 'none'
  samples: number
  /** What the number was counted from, so a reader can check it. */
  sources: Record<string, number>
  note: string | null
}

export interface ProductWindow {
  days: ProductWindowDays
  since: string
  until: string
  metrics: ProductMetric[]
  alerts: ProductAlert[]
}

export interface ProductSources {
  traces: TraceStore
  outcomes: OutcomeStore
  receipts: ReceiptStore
  policies: PolicyStore
  reflections: GroundedReflectionStore
  promotions: PromotionStore
}

export interface ProductReport {
  version: typeof PRODUCT_METRICS_VERSION
  generatedAt: string
  windows: ProductWindow[]
  slo: typeof PRODUCT_SLO
  /** Every store the numbers came from, with the lines the reader could not parse. */
  sources: {
    traces: { events: number; skipped: number }
    outcomes: { records: number; skipped: number }
    receipts: { records: number; skipped: number }
    approvals: number
    reflections: { total: number; skipped: number }
    promotions: { total: number; skipped: number }
  }
  firstRecordAt: string | null
  /** Metrics that a window cannot bound; their card says so. */
  windowIndependent: ProductMetricId[]
  /** Metrics from the plan's table that this module does not claim to compute yet. */
  deferred: Array<{ id: string; needs: string }>
}

const METRIC_LABELS: Record<ProductMetricId, string> = {
  ttfs: 'TTFS - time to first success',
  autonomy: 'Autonomy rate - success without an approval in the middle',
  costPerTask: 'Cost per task',
  approvalTime: 'Approval time',
  learningQuality: 'Learning quality',
}

const ALERT_ID: Record<ProductMetricId, string> = {
  ttfs: 'TTFS',
  autonomy: 'AUTONOMY',
  costPerTask: 'COST_PER_TASK',
  approvalTime: 'APPROVAL_TIME',
  learningQuality: 'LEARNING_QUALITY',
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!
}

function round(value: number | null, digits = 4): number | null {
  if (value === null) return null
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function earliest(values: Array<string | undefined | null>): string | null {
  let best: string | null = null
  for (const value of values) {
    if (typeof value !== 'string') continue
    if (best === null || value < best) best = value
  }
  return best
}

function elapsedMinutes(fromIso: string, toIso: string): number {
  return (Date.parse(toIso) - Date.parse(fromIso)) / 60_000
}

/**
 * One verdict per metric. A target is breached when the value is worse than it:
 * above for lower-is-better, below for higher-is-better. A breach of half again
 * the distance is critical, which for lower-is-better means 1.5x the target and
 * for higher-is-better means 0.5x it.
 */
function judge(
  id: ProductMetricId,
  value: number | null,
  samples: number,
  sources: Record<string, number>,
  note: string | null,
): { metric: ProductMetric; alert: ProductAlert | null } {
  const slo = PRODUCT_SLO[id]
  const direction: ProductDirection = slo.direction
  const target: number | null = slo.target
  const base: Omit<ProductMetric, 'state'> = {
    id,
    label: METRIC_LABELS[id],
    unit: slo.unit,
    direction,
    value: round(value),
    target: slo.target,
    stretch: slo.stretch,
    targetScope: slo.scope,
    samples,
    sources,
    note,
  }
  if (direction === 'measure' || target === null) {
    return {
      metric: { ...base, state: value === null ? 'no_data' : 'no_slo' },
      alert: null,
    }
  }
  if (value === null || samples === 0) {
    return { metric: { ...base, state: 'no_data' }, alert: null }
  }
  const worse = direction === 'lower_is_better' ? value > target : value < target
  if (!worse) return { metric: { ...base, state: 'ok' }, alert: null }

  const critical = direction === 'lower_is_better' ? value > target * 1.5 : value < target * 0.5
  const severity: ProductAlertSeverity = critical ? 'critical' : 'warning'
  const code = `SLO_${ALERT_ID[id]}_${severity.toUpperCase()}`
  return {
    metric: { ...base, state: severity },
    alert: {
      code,
      metric: id,
      severity,
      observed: round(value) ?? 0,
      target,
      message:
        slo.direction === 'lower_is_better'
          ? `${METRIC_LABELS[id]}: ${round(value)} ${slo.unit}, target ${target} ${slo.unit}.`
          : `${METRIC_LABELS[id]}: ${round(value)}, target ${target}.`,
    },
  }
}

export interface CollectedRecords {
  traces: TraceEvent[]
  outcomes: OutcomeRecord[]
  receipts: Receipt[]
  approvals: ApprovalRequestRecord[]
  reflections: { grounded: number; rejected: number; skipped: number; total: number }
  promotions: PromotionDecision[]
  promotionSkipped: number
  outcomeSkipped: number
  receiptSkipped: number
}

/**
 * Read every store once. The trace log keeps its retention window, the ledgers
 * keep their own line counts, and a line the reader could not parse is counted
 * rather than hidden.
 */
export async function collectRecords(sources: ProductSources): Promise<CollectedRecords> {
  const [traces, outcomePage, receiptPage, approvals, reflectionPage, promotionPage] = await Promise.all([
    sources.traces.read({ limit: 4000 }),
    sources.outcomes.all(),
    sources.receipts.allWithSkipped(),
    sources.policies.listApprovals(),
    sources.reflections.list({ limit: 500 }),
    sources.promotions.all(),
  ])
  return {
    traces: [...traces].reverse(),
    outcomes: outcomePage.records,
    outcomeSkipped: outcomePage.skippedLines,
    receipts: receiptPage.receipts,
    receiptSkipped: receiptPage.skippedLines,
    approvals,
    reflections: {
      grounded: reflectionPage.byStatus.grounded,
      rejected: reflectionPage.byStatus.rejected,
      skipped: reflectionPage.skippedLines,
      total: reflectionPage.total,
    },
    promotions: promotionPage.decisions,
    promotionSkipped: promotionPage.skippedLines,
  }
}

export type MetricLang = 'pl' | 'en'

/** Server text follows the language the console asked for, so an English screen
 *  never shows a Polish note produced on the server. */
const pick = (lang: MetricLang, pl: string, en: string): string => (lang === 'en' ? en : pl)

export function computeWindow(
  records: CollectedRecords,
  days: ProductWindowDays,
  now = new Date(),
  lang: MetricLang = 'pl',
): ProductWindow {
  const until = now.toISOString()
  const sinceMs = now.getTime() - days * 86_400_000
  const since = new Date(sinceMs).toISOString()
  const inWindow = (at: string | undefined | null): boolean => typeof at === 'string' && at >= since && at <= until

  const outcomes = records.outcomes.filter((record) => inWindow(record.at))
  const approvals = records.approvals.filter((record) => inWindow(record.createdAt))
  const receipts = records.receipts.filter((record) => inWindow(record.at))
  const promotions = records.promotions.filter((record) => inWindow(record.at))

  const metrics: ProductMetric[] = []
  const alerts: ProductAlert[] = []
  const push = (id: ProductMetricId, value: number | null, samples: number, sources: Record<string, number>, note: string | null) => {
    const judged = judge(id, value, samples, sources, note)
    metrics.push(judged.metric)
    if (judged.alert) alerts.push(judged.alert)
  }

  // TTFS: from the first record this home holds to the first successful run.
  // Both ends are the ledger's own timestamps, so it is a measurement, not an
  // installation claim.
  const firstRecordAt = earliest([
    ...records.traces.map((event) => event.ts),
    ...records.outcomes.map((record) => record.at),
    ...records.receipts.map((record) => record.at),
    ...records.approvals.map((record) => record.createdAt),
  ])
  const firstSuccess = records.outcomes
    .filter((record) => record.outcome === 'success')
    .sort((a, b) => a.at.localeCompare(b.at))[0]
  if (firstRecordAt && firstSuccess) {
    push(
      'ttfs',
      Math.max(0, elapsedMinutes(firstRecordAt, firstSuccess.at)),
      1,
      { outcomes: records.outcomes.length, traces: records.traces.length },
      'Minutes from the first write in the home to the first task with outcome: success. Independent of the window.',
    )
  } else {
    push('ttfs', null, 0, { outcomes: records.outcomes.length }, pick(lang, firstSuccess ? 'No first write yet.' : 'No task with outcome: success.', firstSuccess ? 'No first record yet.' : 'No task with outcome: success.'))
  }

  // Autonomy: a success whose session carries no approval request. A success
  // with no session id cannot be linked either way, so it is reported apart.
  const approvalSessions = new Set(approvals.map((record) => record.sessionId).filter(Boolean))
  const successes = outcomes.filter((record) => record.outcome === 'success')
  const linked = successes.filter((record) => Boolean(record.sessionId))
  const autonomous = linked.filter((record) => !approvalSessions.has(record.sessionId!))
  push(
    'autonomy',
    linked.length > 0 ? autonomous.length / linked.length : null,
    linked.length,
    {
      successes: successes.length,
      linked: linked.length,
      unlinked: successes.length - linked.length,
      approvalSessions: approvalSessions.size,
    },
    'Successes whose session has no approval request; successes without a sessionId are counted separately as unlinked.',
  )

  // Cost per task: median of the summed receipt cost of successful tasks. The
  // receipts already hold the baseline price, so the saving is measured, not
  // promised.
  const byTask = new Map<string, { cost: number; baseline: number }>()
  for (const receipt of receipts) {
    if (receipt.outcome !== 'success' || !receipt.taskId) continue
    const entry = byTask.get(receipt.taskId) ?? { cost: 0, baseline: 0 }
    entry.cost += receipt.costUsd
    entry.baseline += receipt.baselineCostUsd ?? receipt.costUsd
    byTask.set(receipt.taskId, entry)
  }
  const taskCosts = [...byTask.values()]
  const medianCost = median(taskCosts.map((task) => task.cost))
  const medianBaseline = median(taskCosts.map((task) => task.baseline))
  const savingPct = medianCost !== null && medianBaseline !== null && medianBaseline > 0 ? 1 - medianCost / medianBaseline : null
  push(
    'costPerTask',
    medianCost,
    taskCosts.length,
    {
      receipts: receipts.length,
      tasks: taskCosts.length,
      unlinkedReceipts: receipts.filter((receipt) => !receipt.taskId).length,
      medianBaselineUsd: round(medianBaseline) ?? 0,
      savingPct: round(savingPct) ?? 0,
    },
    savingPct === null
      ? pick(lang, 'No task with a success and a receipt yet; a −20% target needs a baseline.', 'No task with both a success and a receipt; the -20% target needs a baseline.')
      : `Median against the receipt baseline price: ${(savingPct * 100).toFixed(1)}% saved. The -20% plan target needs a 0.6 benchmark on the same task set, so no alert is raised.`,
  )

  // Approval time: median from a request to its decision.
  const decided = approvals.filter((record) => record.decidedAt)
  const approvalMinutes = decided.map((record) => elapsedMinutes(record.createdAt, record.decidedAt!))
  push(
    'approvalTime',
    median(approvalMinutes),
    decided.length,
    {
      requests: approvals.length,
      decided: decided.length,
      pending: approvals.filter((record) => record.status === 'pending').length,
    },
    'Median from approval request to decision; unresolved requests stay out of the median.',
  )

  // Learning quality: the share of rejected reflections (reported, no target)
  // and the share of accepted promotions that name evidence (target 100%).
  const accepted = promotions.filter((decision) => decision.status === 'accepted')
  const withEvidence = accepted.filter((decision) => (decision.evidence?.runIds?.length ?? 0) > 0)
  const reflectionTotal = records.reflections.grounded + records.reflections.rejected
  push(
    'learningQuality',
    accepted.length > 0 ? withEvidence.length / accepted.length : null,
    accepted.length,
    {
      promotions: promotions.length,
      accepted: accepted.length,
      withEvidence: withEvidence.length,
      reflectionsGrounded: records.reflections.grounded,
      reflectionsRejected: records.reflections.rejected,
      rejectedShare: reflectionTotal > 0 ? round(records.reflections.rejected / reflectionTotal) ?? 0 : 0,
    },
    'The value is the share of accepted promotions that carry evidence (runIds). The share of rejected reflections is in sources.rejectedShare and has no threshold.',
  )

  return { days, since, until, metrics, alerts }
}

export function computeReport(records: CollectedRecords, now = new Date(), lang: MetricLang = 'pl'): ProductReport {
  const firstRecordAt = earliest([
    ...records.traces.map((event) => event.ts),
    ...records.outcomes.map((record) => record.at),
    ...records.receipts.map((record) => record.at),
    ...records.approvals.map((record) => record.createdAt),
  ])
  return {
    version: PRODUCT_METRICS_VERSION,
    generatedAt: now.toISOString(),
    windows: PRODUCT_METRICS_WINDOWS.map((days) => computeWindow(records, days, now, lang)),
    slo: PRODUCT_SLO,
    sources: {
      traces: { events: records.traces.length, skipped: 0 },
      outcomes: { records: records.outcomes.length, skipped: records.outcomeSkipped },
      receipts: { records: records.receipts.length, skipped: records.receiptSkipped },
      approvals: records.approvals.length,
      reflections: {
        total: records.reflections.total,
        skipped: records.reflections.skipped,
      },
      promotions: { total: records.promotions.length, skipped: records.promotionSkipped },
    },
    firstRecordAt,
    windowIndependent: ['ttfs'],
    deferred: [
      { id: 'escapeRate', needs: pick(lang, 'benchmark 3.9 (obserwacja poza MCP)', 'benchmark 3.9 (observation outside MCP)') },
      { id: 'retention', needs: 'home_id in traces' },
      { id: 'rollbackRate', needs: 'A6 (deploy history)' },
    ],
  }
}

export async function collectProductReport(
  sources: ProductSources,
  now = new Date(),
  lang: MetricLang = 'pl',
): Promise<ProductReport> {
  return computeReport(await collectRecords(sources), now, lang)
}
