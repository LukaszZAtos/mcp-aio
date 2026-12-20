/**
 * R226 Continuous Improvement: one experiment ledger and one measurable cycle.
 *
 * It does not replace the existing learning blocks, it joins them:
 *  - optimization_journal_* keeps skill-refactor records; an experiment can link
 *    one by `optimizationJournalId`;
 *  - agent_efficiency_hypothesis_ledger keeps hypotheses; an experiment can link
 *    one by `hypothesisId`;
 *  - outcome_record/outcome_query keep verdicts; cycle reads them and every
 *    adopted/reverted decision appends one outcome line;
 *  - submit_feedback keeps user reports; cycle reads the feedback summary;
 *  - R225 context optimizer experiments use category `context` and may carry
 *    secondary metrics (tokens_pack, relevance_accuracy, task_success, cost).
 *
 * An experiment is stored only after it names a frozen set with a SHA-256 hash
 * and a control mode (before/after or control group). A non-improving result
 * can be adopted only as inconclusive or reverted, and a revert needs a
 * rollback description. No rule in this module keys on a tool id, name or query.
 */
import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { redactMessage, redactText } from '../lib/redact.js'

export const IMPROVEMENT_CATEGORIES = ['context', 'tool_search', 'hints', 'cost', 'scanner', 'interface'] as const
export type ImprovementCategory = (typeof IMPROVEMENT_CATEGORIES)[number]

export const IMPROVEMENT_DECISIONS = ['pending', 'adopted', 'reverted', 'inconclusive'] as const
export type ImprovementDecision = (typeof IMPROVEMENT_DECISIONS)[number]

export type ImprovementDirection = 'increase' | 'decrease'

export interface ImprovementHypothesis {
  statement: string
  metric: string
  unit?: string
  expectedDirection: ImprovementDirection
  expectedDeltaPct?: number
}

export interface ImprovementValue {
  value: number
  sampleSize?: number
  notes?: string
}

export interface ImprovementMeasurement {
  frozenSetName: string
  frozenSetPath?: string
  frozenSetSha256: string
  controlMode: 'before_after' | 'control_group'
  controlDescription?: string
  frozenSetVerified: boolean
}

export interface ImprovementSecondaryMetric {
  metric: string
  unit?: string
  higherIsBetter?: boolean
  before?: number
  after?: number
}

export interface ImprovementResult {
  delta: number
  deltaPct: number | null
  meetsHypothesis: boolean
  measuredAt: string
}

export interface ImprovementDecisionRecord {
  status: ImprovementDecision
  decidedAt?: string
  decidedBy?: string
  reason?: string
  rollback?: string
  rollbackApplied?: boolean
}

export interface ImprovementLinks {
  optimizationJournalId?: string
  hypothesisId?: string
  outcomeId?: string
  feedbackIds?: string[]
}

export interface ImprovementVersions {
  console: string
  server?: string
  profile?: string
  toolset?: string
}

export interface ImprovementExperiment {
  version: 1
  id: string
  createdAt: string
  updatedAt: string
  category: ImprovementCategory
  title: string
  description: string
  versions: ImprovementVersions
  hypothesis: ImprovementHypothesis
  measurement: ImprovementMeasurement
  before: ImprovementValue
  after?: ImprovementValue
  result?: ImprovementResult
  decision: ImprovementDecisionRecord
  secondaryMetrics?: ImprovementSecondaryMetric[]
  links?: ImprovementLinks
  author: string
}

export interface ImprovementExperimentInput {
  category: ImprovementCategory
  title: string
  description: string
  hypothesis: ImprovementHypothesis
  measurement: {
    frozenSetName: string
    frozenSetPath?: string
    frozenSetSha256: string
    controlMode: 'before_after' | 'control_group'
    controlDescription?: string
  }
  before: ImprovementValue
  versions?: Partial<ImprovementVersions>
  secondaryMetrics?: ImprovementSecondaryMetric[]
  links?: ImprovementLinks
  rollback?: string
  author?: string
  consoleVersion?: string
}

interface ImprovementFile {
  version: 1
  experiments: ImprovementExperiment[]
}

const SHA256_HEX = /^[a-f0-9]{64}$/i

function round(value: number, digits = 4): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function isImprovementFile(value: unknown): boolean {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Array.isArray((value as Partial<ImprovementFile>).experiments)
  )
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function computeResult(
  before: ImprovementValue,
  after: ImprovementValue,
  hypothesis: ImprovementHypothesis,
  measuredAt = new Date().toISOString(),
): ImprovementResult {
  const delta = round(after.value - before.value)
  const deltaPct = before.value === 0 ? null : round((delta / Math.abs(before.value)) * 100)
  const rightDirection = hypothesis.expectedDirection === 'increase' ? delta > 0 : delta < 0
  const targetMet =
    hypothesis.expectedDeltaPct === undefined
      ? true
      : deltaPct !== null && Math.abs(deltaPct) >= hypothesis.expectedDeltaPct
  return {
    delta,
    deltaPct,
    meetsHypothesis: rightDirection && targetMet,
    measuredAt,
  }
}

export interface CycleOutcomeData {
  runs: number
  green: number
  red: number
  unknown: number
  successRate: number | null
  lastFailure?: { kind: string; at: string; firstFailure?: string } | null
  bySource: Array<{ source: string; runs: number; green: number; red: number; unknown: number }>
}

export interface CycleTraceData {
  events: number
  errors: number
  calls?: number
  errorRate?: number
  averageMs?: number
  averageTokens?: number
}

export interface CycleJournalData {
  id: string
  skillSlug: string
  title: string
  category: string
  costDeltaPct: number
  successRateDeltaPct: number
}

export interface CycleFeedbackData {
  total: number
  last7d: number
  byType: Record<string, number>
}

export interface CycleInput {
  generatedAt: string
  outcomes: CycleOutcomeData | null
  traces: CycleTraceData | null
  journal: CycleJournalData[]
  feedback: CycleFeedbackData | null
  experiments: ImprovementExperiment[]
  contextOutcomes?: {
    records: number
    failed: number
    success?: number
    partial?: number
    unknown?: number
    packs?: number
    tokensPackBefore?: number | null
    tokensPackAfter?: number | null
    tokensSaved?: number | null
    tokensSavedPct?: number | null
    relevanceAccuracyBefore?: number | null
    relevanceAccuracyAfter?: number | null
    taskSuccessBefore?: number | null
    taskSuccessAfter?: number | null
    costBeforeUsd?: number | null
    costAfterUsd?: number | null
  }
}

export interface CycleDeviation {
  id: string
  category: ImprovementCategory
  severity: number
  metric: string
  summary: string
  evidence: Record<string, unknown>
}

export interface CycleProposal {
  id: string
  category: ImprovementCategory
  title: string
  description: string
  hypothesis: ImprovementHypothesis
  expectedMetrics: string[]
  measurement: {
    frozenSetName: string
    frozenSetPath: string
    frozenSetSha256: string
    controlMode: 'before_after' | 'control_group'
  }
  rollback: string
  sourceDeviation: string
}

export interface CycleResult {
  generatedAt: string
  deviations: CycleDeviation[]
  proposals: CycleProposal[]
  pendingExperiments: Array<{ id: string; title: string; category: ImprovementCategory; status: ImprovementDecision }>
  dataSources: {
    outcomes: number
    traceEvents: number
    journalRecords: number
    feedback: number
    experiments: number
    contextOutcomes: number
  }
  hint: string | null
}

/** Frozen R221 blind set: the default measurement set for tool search, hints and context. */
export const DEFAULT_FROZEN_SET = {
  name: 'r221-blind-set',
  path: 'console/scripts/agent-ux-r221-blind-queries.json',
  sha256: '8574583a5c73380673f9db3ae9f5d12367da23ce4844c4c2c005eb5833d3be33',
}

function proposal(
  category: ImprovementCategory,
  title: string,
  description: string,
  hypothesis: ImprovementHypothesis,
  expectedMetrics: string[],
  sourceDeviation: string,
  controlMode: 'before_after' | 'control_group' = 'before_after',
): CycleProposal {
  return {
    id: `prop_${category}_${hypothesis.metric}`,
    category,
    title,
    description,
    hypothesis,
    expectedMetrics,
    measurement: {
      frozenSetName: DEFAULT_FROZEN_SET.name,
      frozenSetPath: DEFAULT_FROZEN_SET.path,
      frozenSetSha256: DEFAULT_FROZEN_SET.sha256,
      controlMode,
    },
    rollback: `Revert the ${category} change to the previous code or setting and rerun ${DEFAULT_FROZEN_SET.name} to confirm the baseline.`,
    sourceDeviation,
  }
}

/**
 * Pick 1-3 largest deviations from the current data and turn each into a
 * hypothesis with a target and a frozen-set experiment draft. Deterministic for
 * the same input, so tests and reports can compare runs.
 */
export function buildCycleProposals(input: CycleInput, limit = 3, category?: ImprovementCategory): CycleResult {
  const deviations: CycleDeviation[] = []
  const outcomes = input.outcomes
  const traces = input.traces
  const contextOutcomes = input.contextOutcomes ?? { records: 0, failed: 0 }

  if (outcomes && outcomes.runs > 0 && outcomes.red > 0 && outcomes.successRate !== null && outcomes.successRate < 0.9) {
    const shortfall = Math.max(5, Math.round((0.9 - outcomes.successRate) * 100))
    deviations.push({
      id: 'dev_outcome_success',
      category: 'hints',
      severity: round(outcomes.red / Math.max(outcomes.runs, 1)),
      metric: 'outcome_success_rate',
      summary: `Outcome ledger success rate is ${(outcomes.successRate * 100).toFixed(1)}% with ${outcomes.red} failed run(s) of ${outcomes.runs}.`,
      evidence: {
        runs: outcomes.runs,
        green: outcomes.green,
        red: outcomes.red,
        successRate: outcomes.successRate,
        ...(outcomes.lastFailure ? { lastFailure: outcomes.lastFailure } : {}),
      },
    })
    void shortfall
  }

  if (traces && traces.errors > 0) {
    const calls = traces.calls ?? Math.max(traces.events, 1)
    const errorRate = traces.errorRate ?? traces.errors / Math.max(calls, 1)
    if (errorRate > 0.02) {
      deviations.push({
        id: 'dev_trace_errors',
        category: 'tool_search',
        severity: round(errorRate),
        metric: 'trace_error_rate',
        summary: `Trace analysis shows ${traces.errors} error(s); error rate is ${(errorRate * 100).toFixed(1)}%.`,
        evidence: { events: traces.events, errors: traces.errors, errorRate: round(errorRate) },
      })
    }
  }

  for (const record of input.journal) {
    const badCost = record.costDeltaPct > 0
    const badSuccess = record.successRateDeltaPct < 0
    if (!badCost && !badSuccess) continue
    const severity = Math.min(1, Math.max(Math.abs(record.costDeltaPct), Math.abs(record.successRateDeltaPct)) / 100)
    const category: ImprovementCategory = badSuccess ? 'hints' : 'cost'
    deviations.push({
      id: `dev_journal_${record.id}`,
      category,
      severity: round(severity),
      metric: badSuccess ? 'success_rate' : 'cost_tokens',
      summary: `Optimization journal record "${record.title}" shows cost delta ${record.costDeltaPct}% and success-rate delta ${record.successRateDeltaPct}%.`,
      evidence: {
        optimizationJournalId: record.id,
        skillSlug: record.skillSlug,
        costDeltaPct: record.costDeltaPct,
        successRateDeltaPct: record.successRateDeltaPct,
      },
    })
  }

  if (input.feedback && input.feedback.total > 0) {
    const bugReports = Object.entries(input.feedback.byType)
      .filter(([type]) => /bug|missing|wish/i.test(type))
      .reduce((sum, [, count]) => sum + count, 0)
    if (bugReports > 0 && input.feedback.last7d > 0) {
      deviations.push({
        id: 'dev_feedback_bugs',
        category: 'interface',
        severity: round(Math.min(1, bugReports / Math.max(input.feedback.total, 1))),
        metric: 'feedback_bug_reports',
        summary: `${bugReports} bug or missing-feature feedback report(s) among ${input.feedback.total} total; ${input.feedback.last7d} in the last 7 days.`,
        evidence: { total: input.feedback.total, last7d: input.feedback.last7d, bugReports, byType: input.feedback.byType },
      })
    }
  }

  const hasContextExperiment = input.experiments.some((experiment) => experiment.category === 'context')
  if (contextOutcomes.records > 0) {
    const failed = contextOutcomes.failed
    const success = contextOutcomes.success ?? 0
    const partial = contextOutcomes.partial ?? 0
    const metricBits: string[] = []
    if (isFiniteNumber(contextOutcomes.tokensPackBefore) && isFiniteNumber(contextOutcomes.tokensPackAfter)) {
      metricBits.push(
        `tokens_pack ${contextOutcomes.tokensPackBefore} -> ${contextOutcomes.tokensPackAfter}` +
          (isFiniteNumber(contextOutcomes.tokensSavedPct) ? ` (${contextOutcomes.tokensSavedPct}%)` : ''),
      )
    }
    if (isFiniteNumber(contextOutcomes.relevanceAccuracyBefore) && isFiniteNumber(contextOutcomes.relevanceAccuracyAfter)) {
      metricBits.push(`relevance_accuracy ${contextOutcomes.relevanceAccuracyBefore} -> ${contextOutcomes.relevanceAccuracyAfter}`)
    }
    if (isFiniteNumber(contextOutcomes.taskSuccessAfter)) {
      metricBits.push(
        isFiniteNumber(contextOutcomes.taskSuccessBefore)
          ? `task_success ${contextOutcomes.taskSuccessBefore} -> ${contextOutcomes.taskSuccessAfter}`
          : `task_success ${contextOutcomes.taskSuccessAfter}`,
      )
    }
    if (isFiniteNumber(contextOutcomes.costBeforeUsd) && isFiniteNumber(contextOutcomes.costAfterUsd)) {
      metricBits.push(`cost ${contextOutcomes.costBeforeUsd} -> ${contextOutcomes.costAfterUsd} usd`)
    }
    const summary =
      `Context optimizer feedback reports ${success} successful, ${partial} partial and ${failed} failed of ${contextOutcomes.records} recorded run(s).` +
      (metricBits.length > 0 ? ` Metrics: ${metricBits.join(', ')}.` : '')
    deviations.push({
      id: 'dev_context_outcomes',
      category: 'context',
      severity:
        failed > 0
          ? round(Math.min(1, failed / Math.max(contextOutcomes.records, 1)))
          : 0.35,
      metric: 'task_success',
      summary,
      evidence: contextOutcomes,
    })
  } else if (!hasContextExperiment && traces && traces.events > 0) {
    deviations.push({
      id: 'dev_context_baseline',
      category: 'context',
      severity: 0.4,
      metric: 'tokens_pack',
      summary: `No context-pack experiment is recorded yet; traces hold ${traces.events} event(s) with average ${traces.averageTokens ?? 0} tokens per call.`,
      evidence: { events: traces.events, averageTokens: traces.averageTokens ?? null, recordedContextExperiments: 0 },
    })
  }

  for (const experiment of input.experiments) {
    if (experiment.decision.status === 'reverted' || (experiment.after && experiment.result && !experiment.result.meetsHypothesis && experiment.decision.status === 'pending')) {
      deviations.push({
        id: `dev_experiment_${experiment.id}`,
        category: experiment.category,
        severity: 0.5,
        metric: experiment.hypothesis.metric,
        summary: `Experiment "${experiment.title}" is ${experiment.decision.status === 'reverted' ? 'reverted' : 'pending a non-improving result'}; verify the class-level fix in a new set.`,
        evidence: { experimentId: experiment.id, status: experiment.decision.status, result: experiment.result ?? null },
      })
    }
  }

  const scoped = category ? deviations.filter((deviation) => deviation.category === category) : deviations
  scoped.sort((a, b) => b.severity - a.severity || a.id.localeCompare(b.id))
  const selected = scoped.slice(0, Math.max(1, Math.min(3, limit)))
  const proposals: CycleProposal[] = []
  for (const deviation of selected) {
    if (deviation.metric === 'outcome_success_rate') {
      proposals.push(
        proposal(
          'hints',
          'Raise outcome success rate with a general hint or search fix',
          `Use the outcome failures as evidence and test a general fix with a before/after run on the frozen set. Do not tune a query, id or tool name.`,
          {
            statement: `A general fix in ${deviation.category} raises the outcome success rate by at least 15% with no drop in task success.`,
            metric: 'outcome_success_rate',
            unit: 'ratio',
            expectedDirection: 'increase',
            expectedDeltaPct: 15,
          },
          ['outcome_success_rate', 'task_success'],
          deviation.id,
        ),
      )
    } else if (deviation.metric === 'trace_error_rate') {
      proposals.push(
        proposal(
          'tool_search',
          'Lower trace error rate with a general ranking or description fix',
          `Group the failing trace calls into one error class and test a general fix with a before/after comparison.`,
          {
            statement: 'A general fix lowers the trace error rate by at least 20% on the frozen set without lower top-1.',
            metric: 'trace_error_rate',
            unit: 'ratio',
            expectedDirection: 'decrease',
            expectedDeltaPct: 20,
          },
          ['trace_error_rate', 'top1', 'mrr'],
          deviation.id,
        ),
      )
    } else if (deviation.metric === 'task_success' || deviation.metric === 'tokens_pack') {
      proposals.push(
        proposal(
          'context',
          'Measure the context pack (R225) on tokens, accuracy, task success and cost',
          `Run the context optimizer experiment on the frozen set and record tokens_pack, relevance_accuracy, task_success and cost. Outcome and feedback records from R225 feed this ledger.`,
          {
            statement: 'The context pack cuts pack tokens by at least 25% with no drop in task success and relevance accuracy.',
            metric: 'tokens_pack',
            unit: 'tokens',
            expectedDirection: 'decrease',
            expectedDeltaPct: 25,
          },
          ['tokens_pack', 'relevance_accuracy', 'task_success', 'cost'],
          deviation.id,
        ),
      )
    } else if (deviation.metric === 'cost_tokens' || deviation.metric === 'success_rate') {
      proposals.push(
        proposal(
          deviation.category,
          `Act on optimization journal record for "${String(deviation.evidence.skillSlug ?? 'skill')}"`,
          'Re-measure the change on the frozen set; adopt only when the hypothesis is met, otherwise revert with a rollback note.',
          {
            statement:
              deviation.metric === 'cost_tokens'
                ? 'A general cost fix lowers token cost by at least 10% with no success-rate drop.'
                : 'A general hint fix raises success rate by at least 10% with no token-cost growth.',
            metric: deviation.metric,
            expectedDirection: deviation.metric === 'cost_tokens' ? 'decrease' : 'increase',
            expectedDeltaPct: 10,
          },
          deviation.metric === 'cost_tokens' ? ['cost_tokens', 'success_rate'] : ['success_rate', 'cost_tokens'],
          deviation.id,
        ),
      )
    } else if (deviation.metric === 'feedback_bug_reports') {
      proposals.push(
        proposal(
          'interface',
          'Reduce bug and missing-feature feedback with a general interface fix',
          'Cluster the feedback reports and test one general interface fix on the frozen set.',
          {
            statement: 'A general interface fix lowers bug and missing-feature feedback by at least 20% with no task-success drop.',
            metric: 'feedback_bug_reports',
            unit: 'reports',
            expectedDirection: 'decrease',
            expectedDeltaPct: 20,
          },
          ['feedback_bug_reports', 'task_success'],
          deviation.id,
        ),
      )
    } else {
      const experiment = input.experiments.find((row) => deviation.id === `dev_experiment_${row.id}`)
      if (experiment) {
        proposals.push(
          proposal(
            experiment.category,
            `Verify or revert experiment "${experiment.title}"`,
            'Repeat the measurement on a new frozen set; keep the change only when the hypothesis is met, otherwise revert and record the rollback.',
            { ...experiment.hypothesis, statement: `${experiment.hypothesis.statement} (re-test)` },
            [experiment.hypothesis.metric],
            deviation.id,
            experiment.measurement.controlMode,
          ),
        )
      }
    }
  }

  const pendingExperiments = input.experiments
    .filter((experiment) => experiment.decision.status === 'pending')
    .map((experiment) => ({
      id: experiment.id,
      title: experiment.title,
      category: experiment.category,
      status: experiment.decision.status,
    }))

  const noData =
    (outcomes?.runs ?? 0) === 0 &&
    (traces?.events ?? 0) === 0 &&
    input.journal.length === 0 &&
    (input.feedback?.total ?? 0) === 0 &&
    input.experiments.length === 0 &&
    contextOutcomes.records === 0

  return {
    generatedAt: input.generatedAt,
    deviations: scoped,
    proposals,
    pendingExperiments,
    dataSources: {
      outcomes: outcomes?.runs ?? 0,
      traceEvents: traces?.events ?? 0,
      journalRecords: input.journal.length,
      feedback: input.feedback?.total ?? 0,
      experiments: input.experiments.length,
      contextOutcomes: contextOutcomes.records,
    },
    hint: noData
      ? 'No data yet: record outcomes with outcome_record, run tool calls that write traces, or record a baseline experiment first.'
      : null,
  }
}

export interface KpiObservation {
  value: number
  at: string
  experimentId: string
  phase: 'before' | 'after'
}

export interface KpiRow {
  id: string
  label: string
  unit: string | null
  current: number | null
  previous: number | null
  change: number | null
  changePct: number | null
  trend: 'up' | 'down' | 'flat' | 'insufficient_data'
  higherIsBetter: boolean
  improving: boolean | null
  observations: number
  source: string
}

export interface OutcomeRecordLike {
  at: string
  outcome: string
}

export interface KpiReport {
  generatedAt: string
  kpis: KpiRow[]
  summary: {
    experiments: number
    adopted: number
    reverted: number
    inconclusive: number
    pending: number
    outcomeRuns: number
  }
}

function kpiRow(
  id: string,
  label: string,
  unit: string | null,
  current: number | null,
  previous: number | null,
  higherIsBetter: boolean,
  observations: number,
  source: string,
): KpiRow {
  if (current === null || previous === null) {
    return {
      id,
      label,
      unit,
      current,
      previous,
      change: null,
      changePct: null,
      trend: 'insufficient_data',
      higherIsBetter,
      improving: null,
      observations,
      source,
    }
  }
  const change = round(current - previous)
  const changePct = previous === 0 ? null : round((change / Math.abs(previous)) * 100)
  const trend = change > 0 ? 'up' : change < 0 ? 'down' : 'flat'
  return {
    id,
    label,
    unit,
    current: round(current),
    previous: round(previous),
    change,
    changePct,
    trend,
    higherIsBetter,
    improving: change === 0 ? null : higherIsBetter ? change > 0 : change < 0,
    observations,
    source,
  }
}

/**
 * Build the KPI list: current vs previous value, change, change percent and
 * trend. Metric KPIs come from experiment before/after observations (including
 * R225 secondary metrics); outcome success rate comes from the outcome ledger
 * split into an older half and a newer half.
 */
export function buildKpiReport(
  experiments: ImprovementExperiment[],
  outcomes: OutcomeRecordLike[],
  generatedAt = new Date().toISOString(),
): KpiReport {
  const byMetric = new Map<string, Array<KpiObservation & { unit?: string; higherIsBetter?: boolean }>>()
  const add = (
    metric: string,
    value: number,
    at: string,
    experimentId: string,
    phase: 'before' | 'after',
    unit?: string,
    higherIsBetter?: boolean,
  ) => {
    const list = byMetric.get(metric) ?? []
    list.push({ value, at, experimentId, phase, ...(unit ? { unit } : {}), ...(higherIsBetter === undefined ? {} : { higherIsBetter }) })
    byMetric.set(metric, list)
  }
  const ordered = [...experiments].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  for (const experiment of ordered) {
    const primaryHigherIsBetter = experiment.hypothesis.expectedDirection === 'increase'
    add(experiment.hypothesis.metric, experiment.before.value, experiment.createdAt, experiment.id, 'before', experiment.hypothesis.unit, primaryHigherIsBetter)
    if (experiment.after && experiment.result) {
      add(experiment.hypothesis.metric, experiment.after.value, experiment.result.measuredAt, experiment.id, 'after', experiment.hypothesis.unit, primaryHigherIsBetter)
    }
    for (const secondary of experiment.secondaryMetrics ?? []) {
      const better =
        secondary.higherIsBetter ??
        (secondary.metric === 'cost' || secondary.metric === 'cost_tokens' || secondary.metric === 'tokens_pack' ? false : true)
      if (isFiniteNumber(secondary.before)) {
        add(secondary.metric, secondary.before, experiment.createdAt, experiment.id, 'before', secondary.unit, better)
      }
      if (isFiniteNumber(secondary.after) && experiment.result) {
        add(secondary.metric, secondary.after, experiment.result.measuredAt, experiment.id, 'after', secondary.unit, better)
      }
    }
  }

  const kpis: KpiRow[] = []
  for (const [metric, list] of [...byMetric.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    list.sort((a, b) => a.at.localeCompare(b.at) || (a.phase === b.phase ? 0 : a.phase === 'before' ? -1 : 1))
    const current = list.length >= 1 ? list[list.length - 1]! : null
    const previous = list.length >= 2 ? list[list.length - 2]! : null
    const higherIsBetter = current?.higherIsBetter ?? true
    kpis.push(
      kpiRow(
        metric,
        metric.replace(/_/g, ' '),
        current?.unit ?? null,
        current?.value ?? null,
        previous?.value ?? null,
        higherIsBetter,
        list.length,
        'experiment ledger',
      ),
    )
  }

  if (outcomes.length >= 2) {
    const sorted = [...outcomes].sort((a, b) => a.at.localeCompare(b.at))
    const middle = Math.floor(sorted.length / 2)
    const rate = (rows: OutcomeRecordLike[]): number | null => {
      if (rows.length === 0) return null
      const green = rows.filter((row) => row.outcome === 'success').length
      return round(green / rows.length)
    }
    const previous = rate(sorted.slice(0, middle))
    const current = rate(sorted.slice(middle))
    kpis.push(kpiRow('outcome_success_rate', 'outcome success rate', 'ratio', current, previous, true, sorted.length, 'outcome ledger'))
  } else if (outcomes.length === 1) {
    kpis.push(kpiRow('outcome_success_rate', 'outcome success rate', 'ratio', outcomes[0]!.outcome === 'success' ? 1 : 0, null, true, 1, 'outcome ledger'))
  }

  const decided = ordered.filter((experiment) => experiment.decision.status === 'adopted' || experiment.decision.status === 'reverted')
  if (decided.length >= 2) {
    const middle = Math.floor(decided.length / 2)
    const revertRate = (rows: ImprovementExperiment[]): number =>
      round(rows.filter((row) => row.decision.status === 'reverted').length / Math.max(rows.length, 1))
    kpis.push(
      kpiRow(
        'revert_rate',
        'revert rate',
        'ratio',
        revertRate(decided.slice(middle)),
        revertRate(decided.slice(0, middle)),
        false,
        decided.length,
        'experiment ledger',
      ),
    )
  }

  return {
    generatedAt,
    kpis,
    summary: {
      experiments: ordered.length,
      adopted: ordered.filter((row) => row.decision.status === 'adopted').length,
      reverted: ordered.filter((row) => row.decision.status === 'reverted').length,
      inconclusive: ordered.filter((row) => row.decision.status === 'inconclusive').length,
      pending: ordered.filter((row) => row.decision.status === 'pending').length,
      outcomeRuns: outcomes.length,
    },
  }
}

function markdownCell(value: string | null | undefined): string {
  return String(value ?? '—').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ')
}

export function renderContinuousImprovementReport(report: KpiReport): string {
  const lines = [
    '# Continuous Improvement report',
    '',
    `Generated: ${report.generatedAt}`,
    '',
    `Experiments: ${report.summary.experiments} total, ${report.summary.adopted} adopted, ${report.summary.reverted} reverted, ${report.summary.inconclusive} inconclusive, ${report.summary.pending} pending. Outcome runs: ${report.summary.outcomeRuns}.`,
    '',
    '| KPI | Unit | Current | Previous | Change | Change % | Trend | Improving | Source |',
    '| --- | --- | ---: | ---: | ---: | ---: | --- | --- | --- |',
  ]
  if (report.kpis.length === 0) {
    lines.push('| — | — | — | — | — | — | insufficient_data | — | no data yet |')
  } else {
    for (const kpi of report.kpis) {
      const num = (value: number | null): string => (value === null ? '—' : String(value))
      lines.push(
        `| ${markdownCell(kpi.id)} | ${markdownCell(kpi.unit)} | ${num(kpi.current)} | ${num(kpi.previous)} | ${num(kpi.change)} | ${kpi.changePct === null ? '—' : `${kpi.changePct}%`} | ${kpi.trend} | ${kpi.improving === null ? '—' : kpi.improving ? 'yes' : 'no'} | ${markdownCell(kpi.source)} |`,
      )
    }
  }
  lines.push('', 'Trend is the latest observation vs the one before it; `improving` uses the metric direction.', '')
  return lines.join('\n')
}

export class ContinuousImprovementStore {
  private readonly file: string
  readonly reportsDir: string
  private readonly workspaceDir: string | undefined

  constructor(file: string, options?: { workspaceDir?: string }) {
    this.file = resolve(file)
    this.reportsDir = join(dirname(this.file), 'reports')
    this.workspaceDir = options?.workspaceDir ? resolve(options.workspaceDir) : undefined
  }

  get filePath(): string {
    return this.file
  }

  private get lockDir(): string {
    return join(dirname(this.file), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
    await ensureDir(this.lockDir)
    await readJsonStateFile(this.file, { store: 'continuous-improvement', validate: isImprovementFile })
  }

  private async load(): Promise<ImprovementExperiment[]> {
    const read = await readJsonStateFile(this.file, { store: 'continuous-improvement', validate: isImprovementFile })
    if (!read.ok) throw read.error
    if (read.missing) return []
    return (read.value as ImprovementFile).experiments.filter(
      (item): item is ImprovementExperiment => Boolean(item) && typeof item.id === 'string' && typeof item.title === 'string',
    )
  }

  private async save(experiments: ImprovementExperiment[]): Promise<void> {
    const payload: ImprovementFile = { version: 1, experiments }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async list(filter?: { category?: ImprovementCategory; status?: ImprovementDecision; limit?: number }): Promise<ImprovementExperiment[]> {
    const all = await this.load()
    const filtered = all.filter((item) => {
      if (filter?.category && item.category !== filter.category) return false
      if (filter?.status && item.decision.status !== filter.status) return false
      return true
    })
    const limit = Math.min(Math.max(filter?.limit ?? 50, 1), 500)
    return filtered.slice(-limit).reverse()
  }

  async get(id: string): Promise<ImprovementExperiment | null> {
    const all = await this.load()
    return all.find((item) => item.id === id) ?? null
  }

  private async verifyFrozenSet(measurement: ImprovementExperimentInput['measurement']): Promise<boolean> {
    if (!SHA256_HEX.test(measurement.frozenSetSha256)) {
      throw new Error('measurement.frozenSetSha256 must be a 64-character SHA-256 hex digest recorded before the first run')
    }
    if (measurement.frozenSetPath && this.workspaceDir) {
      const full = resolve(this.workspaceDir, measurement.frozenSetPath)
      const rel = relative(this.workspaceDir, full)
      if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return false
      try {
        const bytes = await readFile(full)
        const actual = createHash('sha256').update(bytes).digest('hex')
        if (actual.toLowerCase() !== measurement.frozenSetSha256.toLowerCase()) {
          throw new Error(
            `frozen set checksum mismatch for ${measurement.frozenSetPath}: expected ${measurement.frozenSetSha256}, got ${actual}. Do not edit a frozen set after its first run; use a new set.`,
          )
        }
        return true
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('frozen set checksum mismatch')) throw error
        return false
      }
    }
    return false
  }

  async record(input: ImprovementExperimentInput): Promise<ImprovementExperiment> {
    if (!IMPROVEMENT_CATEGORIES.includes(input.category)) throw new Error(`Unknown experiment category: ${input.category}`)
    if (!input.hypothesis.metric.trim()) throw new Error('hypothesis.metric is required')
    if (!input.hypothesis.statement.trim()) throw new Error('hypothesis.statement is required')
    if (!isFiniteNumber(input.before.value)) throw new Error('before.value must be a finite number')
    if (!input.measurement.controlMode || !['before_after', 'control_group'].includes(input.measurement.controlMode)) {
      throw new Error('measurement.controlMode must be before_after or control_group')
    }
    const verified = await this.verifyFrozenSet(input.measurement)
    const safe = redactMessage({
      category: input.category,
      title: input.title.trim(),
      description: input.description.trim(),
      hypothesis: input.hypothesis,
      before: input.before,
      secondaryMetrics: input.secondaryMetrics,
      links: input.links,
      rollback: input.rollback,
      controlDescription: input.measurement.controlDescription,
      frozenSetName: input.measurement.frozenSetName.trim(),
      frozenSetPath: input.measurement.frozenSetPath,
    })
    return withLock(this.lockDir, 'continuous-improvement', async () => {
      const all = await this.load()
      const now = new Date().toISOString()
      const record: ImprovementExperiment = {
        version: 1,
        id: `ci_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        createdAt: now,
        updatedAt: now,
        category: input.category,
        title: redactText(safe.title).slice(0, 200),
        description: redactText(safe.description).slice(0, 4000),
        versions: {
          console: input.versions?.console?.trim() || input.consoleVersion || '0.1.75',
          ...(input.versions?.server ? { server: redactText(input.versions.server).slice(0, 40) } : {}),
          ...(input.versions?.profile ? { profile: redactText(input.versions.profile).slice(0, 60) } : {}),
          ...(input.versions?.toolset ? { toolset: redactText(input.versions.toolset).slice(0, 120) } : {}),
        },
        hypothesis: {
          statement: redactText(safe.hypothesis.statement).slice(0, 1000),
          metric: redactText(safe.hypothesis.metric).slice(0, 80),
          ...(safe.hypothesis.unit ? { unit: redactText(safe.hypothesis.unit).slice(0, 40) } : {}),
          expectedDirection: safe.hypothesis.expectedDirection,
          ...(isFiniteNumber(safe.hypothesis.expectedDeltaPct) ? { expectedDeltaPct: safe.hypothesis.expectedDeltaPct } : {}),
        },
        measurement: {
          frozenSetName: redactText(safe.frozenSetName).slice(0, 160),
          ...(safe.frozenSetPath ? { frozenSetPath: redactText(safe.frozenSetPath).slice(0, 400) } : {}),
          frozenSetSha256: input.measurement.frozenSetSha256.toLowerCase(),
          controlMode: input.measurement.controlMode,
          ...(safe.controlDescription ? { controlDescription: redactText(safe.controlDescription).slice(0, 1000) } : {}),
          frozenSetVerified: verified,
        },
        before: {
          value: input.before.value,
          ...(isFiniteNumber(input.before.sampleSize) ? { sampleSize: input.before.sampleSize } : {}),
          ...(input.before.notes ? { notes: redactText(input.before.notes).slice(0, 1000) } : {}),
        },
        decision: { status: 'pending' },
        ...(Array.isArray(input.secondaryMetrics) && input.secondaryMetrics.length > 0
          ? {
              secondaryMetrics: input.secondaryMetrics.map((metric) => ({
                metric: redactText(metric.metric).slice(0, 80),
                ...(metric.unit ? { unit: redactText(metric.unit).slice(0, 40) } : {}),
                ...(metric.higherIsBetter === undefined ? {} : { higherIsBetter: metric.higherIsBetter }),
                ...(isFiniteNumber(metric.before) ? { before: metric.before } : {}),
                ...(isFiniteNumber(metric.after) ? { after: metric.after } : {}),
              })),
            }
          : {}),
        ...(input.links
          ? {
              links: {
                ...(input.links.optimizationJournalId ? { optimizationJournalId: redactText(input.links.optimizationJournalId).slice(0, 80) } : {}),
                ...(input.links.hypothesisId ? { hypothesisId: redactText(input.links.hypothesisId).slice(0, 80) } : {}),
                ...(input.links.outcomeId ? { outcomeId: redactText(input.links.outcomeId).slice(0, 80) } : {}),
                ...(input.links.feedbackIds ? { feedbackIds: input.links.feedbackIds.slice(0, 20).map((id) => redactText(id).slice(0, 80)) } : {}),
              },
            }
          : {}),
        author: redactText(input.author?.trim() || 'agent'),
      }
      if (input.rollback) {
        record.decision.rollback = redactText(input.rollback).slice(0, 1000)
      }
      all.push(record)
      await this.save(all)
      return record
    })
  }

  async measure(input: {
    id: string
    after: ImprovementValue
    secondaryMetrics?: ImprovementSecondaryMetric[]
    author?: string
  }): Promise<ImprovementExperiment> {
    if (!isFiniteNumber(input.after.value)) throw new Error('after.value must be a finite number')
    return withLock(this.lockDir, 'continuous-improvement', async () => {
      const all = await this.load()
      const index = all.findIndex((item) => item.id === input.id)
      if (index < 0) throw new Error(`Experiment "${input.id}" not found. Use action=list to find an experiment id.`)
      const current = all[index]!
      if (current.decision.status !== 'pending') {
        throw new Error(`Experiment "${input.id}" already has decision ${current.decision.status}; record a new experiment instead.`)
      }
      const now = new Date().toISOString()
      const result = computeResult(current.before, input.after, current.hypothesis, now)
      current.after = {
        value: input.after.value,
        ...(isFiniteNumber(input.after.sampleSize) ? { sampleSize: input.after.sampleSize } : {}),
        ...(input.after.notes ? { notes: redactText(input.after.notes).slice(0, 1000) } : {}),
      }
      current.result = result
      current.updatedAt = now
      if (Array.isArray(input.secondaryMetrics) && input.secondaryMetrics.length > 0) {
        current.secondaryMetrics = input.secondaryMetrics.map((metric) => ({
          metric: redactText(metric.metric).slice(0, 80),
          ...(metric.unit ? { unit: redactText(metric.unit).slice(0, 40) } : {}),
          ...(metric.higherIsBetter === undefined ? {} : { higherIsBetter: metric.higherIsBetter }),
          ...(isFiniteNumber(metric.before) ? { before: metric.before } : {}),
          ...(isFiniteNumber(metric.after) ? { after: metric.after } : {}),
        }))
      }
      all[index] = current
      await this.save(all)
      return current
    })
  }

  /** Apply a decision. A non-improving result can never be adopted. */
  async decide(input: {
    id: string
    decision: Exclude<ImprovementDecision, 'pending'>
    reason?: string
    rollback?: string
    rollbackApplied?: boolean
    author?: string
  }): Promise<ImprovementExperiment> {
    if (!['adopted', 'reverted', 'inconclusive'].includes(input.decision)) {
      throw new Error('decision must be adopted, reverted or inconclusive')
    }
    return withLock(this.lockDir, 'continuous-improvement', async () => {
      const all = await this.load()
      const index = all.findIndex((item) => item.id === input.id)
      if (index < 0) throw new Error(`Experiment "${input.id}" not found. Use action=list to find an experiment id.`)
      const current = all[index]!
      if (current.decision.status !== 'pending') {
        throw new Error(`Experiment "${input.id}" already has decision ${current.decision.status}; record a new experiment instead.`)
      }
      if (!current.result || !current.after) {
        throw new Error(`Experiment "${input.id}" has no after measurement yet; call action=measure before deciding.`)
      }
      if (input.decision === 'adopted' && !current.result.meetsHypothesis) {
        throw new Error(
          `Experiment "${input.id}" did not meet its hypothesis (delta ${current.result.delta}, deltaPct ${current.result.deltaPct ?? 'n/a'}). A non-improving result must be decided as reverted or inconclusive.`,
        )
      }
      if (input.decision === 'reverted') {
        const rollback = (input.rollback ?? current.decision.rollback ?? '').trim()
        if (rollback.length < 4) {
          throw new Error('A reverted decision needs a rollback description (options.rollback) that says how to undo the change.')
        }
        current.decision.rollback = redactText(rollback).slice(0, 1000)
      }
      const now = new Date().toISOString()
      current.decision = {
        ...current.decision,
        status: input.decision,
        decidedAt: now,
        decidedBy: input.author?.trim() || 'agent',
        ...(input.reason ? { reason: redactText(input.reason).slice(0, 1000) } : {}),
        ...(input.rollbackApplied === undefined ? {} : { rollbackApplied: input.rollbackApplied }),
      }
      current.updatedAt = now
      all[index] = current
      await this.save(all)
      return current
    })
  }

  async saveReport(name: string, body: string): Promise<string> {
    if (!/^[a-z0-9-]+(\.[a-z0-9]+)?$/i.test(name)) throw new Error('Report name may contain only letters, digits, hyphens and one extension.')
    await ensureDir(this.reportsDir)
    const target = join(this.reportsDir, name)
    await writeFileAtomic(target, body)
    return target
  }
}
