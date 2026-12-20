import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { describeError, fail, okJson } from '../lib/result.js'
import {
  buildCycleProposals,
  buildKpiReport,
  ContinuousImprovementStore,
  IMPROVEMENT_CATEGORIES,
  renderContinuousImprovementReport,
  type CycleInput,
  type ImprovementCategory,
  type ImprovementDecision,
  type ImprovementExperiment,
  type ImprovementSecondaryMetric,
  type KpiReport,
} from '../store/continuous-improvement.js'
import type { ContextExperimentSnapshot, ContextOptimizerStore } from '../store/context-optimizer.js'
import type { OptimizationJournalStore } from '../store/optimization-journal.js'
import type { OutcomeStore, OutcomeTrend } from '../store/outcomes.js'
import type { FeedbackStore } from '../store/feedback.js'
import type { PromptHistoryStore } from '../store/prompt-history.js'
import type { TraceStore } from '../store/traces.js'

export interface ContinuousImprovementDeps {
  config: Config
  store: ContinuousImprovementStore
  outcomes: OutcomeStore
  traces: TraceStore
  journal: OptimizationJournalStore
  feedback: FeedbackStore
  /** R243: real R225 context optimizer data for the context category. */
  contextOptimizer?: ContextOptimizerStore
  /** R243: R225 prompt history for the task_success baseline. */
  promptHistory?: PromptHistoryStore
  context: { sessionId: string; agent: string }
}

export type ContextExperimentMetrics = ContextExperimentSnapshot & {
  taskSuccessBefore: number | null
  taskSuccessAfter: number | null
}

export function asCategory(value: string | undefined): ImprovementCategory | undefined {
  if (!value) return undefined
  return (IMPROVEMENT_CATEGORIES as readonly string[]).includes(value) ? (value as ImprovementCategory) : undefined
}

/** R243: read real R225 pack/feedback metrics plus the prompt-history task success baseline. */
export async function collectContextExperimentMetrics(
  deps: Pick<ContinuousImprovementDeps, 'contextOptimizer' | 'promptHistory'>,
): Promise<ContextExperimentMetrics | null> {
  if (!deps.contextOptimizer) return null
  let snapshot: ContextExperimentSnapshot
  try {
    snapshot = await deps.contextOptimizer.experimentSnapshot()
  } catch {
    return null
  }
  let taskSuccessBefore: number | null = null
  if (deps.promptHistory) {
    try {
      const listed = await deps.promptHistory.list({ scanAll: true })
      let score = 0
      let known = 0
      for (const entry of listed.entries) {
        if (entry.tool === 'context_optimizer' || entry.source === 'context_optimizer') continue
        if (entry.outcome === 'success') {
          score += 1
          known += 1
        } else if (entry.outcome === 'partial') {
          score += 0.5
          known += 1
        } else if (entry.outcome === 'failed') {
          known += 1
        }
      }
      if (known > 0) taskSuccessBefore = Math.round((score / known) * 10000) / 10000
    } catch {
      taskSuccessBefore = null
    }
  }
  return { ...snapshot, taskSuccessBefore, taskSuccessAfter: snapshot.taskSuccess }
}

function metricBeforeValue(metrics: ContextExperimentMetrics, metric: string): number | null {
  if (metric === 'relevance_accuracy') return metrics.relevanceAccuracyBefore
  if (metric === 'task_success') return metrics.taskSuccessBefore
  if (metric === 'cost') return metrics.costBeforeUsd
  return null
}

/**
 * R243: fill missing secondary metric values from real R225 data. Explicit
 * caller values stay; missing before/after values come from packs and feedback.
 */
function mergeContextSecondaryMetrics(
  metrics: ContextExperimentMetrics,
  phase: 'before' | 'after',
  explicit?: ImprovementSecondaryMetric[],
  previous?: ImprovementSecondaryMetric[],
): ImprovementSecondaryMetric[] | undefined {
  const map = new Map<string, ImprovementSecondaryMetric>()
  for (const row of previous ?? []) map.set(row.metric, { ...row })
  for (const row of explicit ?? []) map.set(row.metric, { ...(map.get(row.metric) ?? {}), ...row })
  const definitions: Array<{ metric: string; unit?: string; higherIsBetter: boolean; value: number | null }> = [
    { metric: 'relevance_accuracy', higherIsBetter: true, value: phase === 'before' ? metrics.relevanceAccuracyBefore : metrics.relevanceAccuracyAfter },
    { metric: 'task_success', higherIsBetter: true, value: phase === 'before' ? metrics.taskSuccessBefore : metrics.taskSuccessAfter },
    { metric: 'cost', unit: 'usd', higherIsBetter: false, value: phase === 'before' ? metrics.costBeforeUsd : metrics.costAfterUsd },
  ]
  for (const definition of definitions) {
    const existing =
      map.get(definition.metric) ??
      ({ metric: definition.metric, ...(definition.unit ? { unit: definition.unit } : {}), higherIsBetter: definition.higherIsBetter } as ImprovementSecondaryMetric)
    if (existing.higherIsBetter === undefined) existing.higherIsBetter = definition.higherIsBetter
    if (definition.unit && !existing.unit) existing.unit = definition.unit
    if (definition.value !== null && Number.isFinite(definition.value)) {
      if (phase === 'before') {
        if (existing.before === undefined) existing.before = definition.value
      } else {
        if (existing.after === undefined) existing.after = definition.value
        if (existing.before === undefined) {
          const beforeValue = metricBeforeValue(metrics, definition.metric)
          if (beforeValue !== null) existing.before = beforeValue
        }
      }
    } else if (phase === 'after' && existing.before === undefined) {
      const beforeValue = metricBeforeValue(metrics, definition.metric)
      if (beforeValue !== null) existing.before = beforeValue
    }
    if (existing.before !== undefined || existing.after !== undefined) map.set(definition.metric, existing)
  }
  const rows = [...map.values()]
  return rows.length > 0 ? rows : undefined
}

/** Read the live blocks (outcomes, traces, journal, feedback, ledger) into cycle input. */
export async function collectCycleInput(deps: ContinuousImprovementDeps, now = new Date().toISOString()): Promise<CycleInput> {
  const experiments = await deps.store.list({ limit: 500 })
  let trend: (OutcomeTrend & { skippedLines?: number }) | null = null
  let outcomeRecords: Array<Record<string, any>> = []
  try {
    trend = await deps.outcomes.trend({ limit: 200 })
    outcomeRecords = (await deps.outcomes.all()).records as unknown as Array<Record<string, any>>
  } catch {
    trend = null
  }
  let traces: CycleInput['traces'] = null
  try {
    const summary = await deps.traces.summary()
    const analysis = summary.events > 0 ? await deps.traces.analyze({}) : null
    traces = {
      events: summary.events,
      errors: analysis?.totals.errors ?? summary.errors,
      ...(analysis
        ? {
            calls: analysis.totals.calls,
            errorRate: analysis.totals.errorRate,
            averageMs: analysis.totals.averageMs,
            averageTokens: analysis.totals.averageTokens,
          }
        : {}),
    }
  } catch {
    traces = null
  }
  let journal: CycleInput['journal'] = []
  try {
    const records = await deps.journal.list({ limit: 100, recordedOnly: true })
    journal = records.map((record) => ({
      id: record.id,
      skillSlug: record.skillSlug,
      title: record.title,
      category: record.category,
      costDeltaPct: record.beforeAfterComparison.costDeltaPct,
      successRateDeltaPct: record.beforeAfterComparison.successRateDeltaPct,
    }))
  } catch {
    journal = []
  }
  let feedback: CycleInput['feedback'] = null
  try {
    const summary = await deps.feedback.summary()
    feedback = { total: summary.total, last7d: summary.last7d, byType: summary.byType }
  } catch {
    feedback = null
  }
  const contextRecords = outcomeRecords.filter((record) => {
    const source = String(record.source ?? '').toLowerCase()
    const kind = String(record.kind ?? '').toLowerCase()
    return source.includes('context') || kind.includes('context_pack') || kind.includes('context_optimizer')
  })
  const contextMetrics = await collectContextExperimentMetrics(deps)
  const ledgerFailed = contextRecords.filter((record) => record.outcome === 'failed').length
  const ledgerSuccess = contextRecords.filter((record) => record.outcome === 'success').length
  const ledgerPartial = contextRecords.filter((record) => record.outcome === 'partial').length
  const ledgerUnknown = contextRecords.filter((record) => record.outcome === 'unknown').length
  const snapshotFeedback = contextMetrics?.feedbackRecords ?? 0
  const contextRecordsCount = Math.max(contextRecords.length, snapshotFeedback)
  const hasLedgerContext = contextRecords.length > 0
  // R261: when the R225 store holds more feedback than the ledger (for example direct
  // store feedback beside ledger rows), count all feedback from the snapshot so the
  // success/partial/failed/unknown breakdown always sums to `records`.
  const useSnapshotCounts = contextMetrics !== null && snapshotFeedback > contextRecords.length
  const contextOutcomes: NonNullable<CycleInput['contextOutcomes']> = {
    records: contextRecordsCount,
    failed: useSnapshotCounts ? contextMetrics!.feedbackFailed : hasLedgerContext ? ledgerFailed : (contextMetrics?.feedbackFailed ?? 0),
    success: useSnapshotCounts ? contextMetrics!.feedbackSuccess : hasLedgerContext ? ledgerSuccess : (contextMetrics?.feedbackSuccess ?? 0),
    partial: useSnapshotCounts ? contextMetrics!.feedbackPartial : hasLedgerContext ? ledgerPartial : (contextMetrics?.feedbackPartial ?? 0),
    unknown: useSnapshotCounts ? contextMetrics!.feedbackUnknown : hasLedgerContext ? ledgerUnknown : (contextMetrics?.feedbackUnknown ?? 0),
    ...(contextMetrics && contextMetrics.packs > 0
      ? {
          packs: contextMetrics.packs,
          tokensPackBefore: contextMetrics.tokensPackBefore,
          tokensPackAfter: contextMetrics.tokensPackAfter,
          tokensSaved: contextMetrics.tokensSaved,
          tokensSavedPct: contextMetrics.tokensSavedPct,
          relevanceAccuracyBefore: contextMetrics.relevanceAccuracyBefore,
          relevanceAccuracyAfter: contextMetrics.relevanceAccuracyAfter,
          taskSuccessBefore: contextMetrics.taskSuccessBefore,
          taskSuccessAfter: contextMetrics.taskSuccessAfter,
          costBeforeUsd: contextMetrics.costBeforeUsd,
          costAfterUsd: contextMetrics.costAfterUsd,
        }
      : {}),
  }
  return {
    generatedAt: now,
    outcomes: trend
      ? {
          runs: trend.runs,
          green: trend.green,
          red: trend.red,
          unknown: trend.unknown,
          successRate: trend.successRate,
          lastFailure: trend.lastFailure,
          bySource: trend.bySource.map((row) => ({ source: row.source, runs: row.runs, green: row.green, red: row.red, unknown: row.unknown })),
        }
      : null,
    traces,
    journal,
    feedback,
    experiments,
    contextOutcomes,
  }
}

export async function collectKpiReport(deps: ContinuousImprovementDeps, now = new Date().toISOString(), limit = 500): Promise<KpiReport> {
  const capped = Math.min(Math.max(Math.trunc(limit), 1), 500)
  const experiments = await deps.store.list({ limit: capped })
  const outcomes = await deps.outcomes.all()
  return buildKpiReport(experiments, outcomes.records, now)
}

export function registerContinuousImprovementTools(server: McpServer, deps: ContinuousImprovementDeps): void {
  server.registerTool(
    'continuous_improvement_cycle',
    {
      title: 'Run the Continuous Improvement cycle and propose 1-3 experiments',
      description:
        'Rank the biggest deviations from outcomes, traces, journal, feedback and R225 context records and draft 1-3 experiments. When to use: before continuous_improvement_experiment. Returns: deviations, proposals with frozen-set SHA-256 and control mode. Side effects: read-only; no ranking change.',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(3).default(3).describe('How many proposals to return, 1-3'),
        category: z
          .enum(IMPROVEMENT_CATEGORIES)
          .optional()
          .describe('Only keep deviations of this category'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const input = await collectCycleInput(deps)
        const result = buildCycleProposals(input, args.limit, args.category)
        return okJson({ ok: true, ...result })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'continuous_improvement_experiment',
    {
      title: 'Record, measure, decide or list Continuous Improvement experiments',
      description:
        'One experiment ledger for context, tool search, hints, cost, scanner and interface changes. When to use: record, measure, decide, list or get experiments; not optimization_journal_record. Returns: stored experiment and outcome on decide. Side effects: writes the ledger and one outcome line.',
      inputSchema: z.object({
        action: z.enum(['record', 'measure', 'decide', 'list', 'get']).describe('Ledger action'),
        id: z.string().min(1).max(80).optional().describe('Experiment id for get, measure or decide'),
        category: z.enum(IMPROVEMENT_CATEGORIES).optional().describe('Category for record or list filter'),
        title: z.string().min(2).max(200).optional(),
        description: z.string().min(4).max(4000).optional(),
        options: z
          .object({
            hypothesis: z
              .object({
                statement: z.string().min(4).max(1000),
                metric: z.string().min(1).max(80),
                unit: z.string().max(40).optional(),
                expectedDirection: z.enum(['increase', 'decrease']),
                expectedDeltaPct: z.number().min(0).max(10_000).optional(),
              })
              .optional(),
            before: z
              .object({
                value: z.number(),
                sampleSize: z.number().int().min(0).max(1_000_000).optional(),
                notes: z.string().max(1000).optional(),
              })
              .optional(),
            after: z
              .object({
                value: z.number(),
                sampleSize: z.number().int().min(0).max(1_000_000).optional(),
                notes: z.string().max(1000).optional(),
              })
              .optional(),
            measurement: z
              .object({
                frozenSetName: z.string().min(1).max(160),
                frozenSetPath: z.string().max(400).optional(),
                frozenSetSha256: z.string().min(16).max(128),
                controlMode: z.enum(['before_after', 'control_group']),
                controlDescription: z.string().max(1000).optional(),
              })
              .optional(),
            secondaryMetrics: z
              .array(
                z.object({
                  metric: z.string().min(1).max(80),
                  unit: z.string().max(40).optional(),
                  higherIsBetter: z.boolean().optional(),
                  before: z.number().optional(),
                  after: z.number().optional(),
                }),
              )
              .max(10)
              .optional(),
            decision: z.enum(['adopted', 'reverted', 'inconclusive']).optional(),
            reason: z.string().max(1000).optional(),
            rollback: z.string().max(1000).optional(),
            rollbackApplied: z.boolean().optional(),
            versions: z
              .object({
                console: z.string().max(40).optional(),
                server: z.string().max(40).optional(),
                profile: z.string().max(60).optional(),
                toolset: z.string().max(120).optional(),
              })
              .optional(),
            links: z
              .object({
                optimizationJournalId: z.string().max(80).optional(),
                hypothesisId: z.string().max(80).optional(),
                outcomeId: z.string().max(80).optional(),
                feedbackIds: z.array(z.string().max(80)).max(20).optional(),
              })
              .optional(),
            status: z.enum(['pending', 'adopted', 'reverted', 'inconclusive']).optional(),
            limit: z.number().int().min(1).max(500).optional(),
            author: z.string().max(80).optional(),
          })
          .optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const options = args.options ?? {}
        if (args.action === 'list') {
          const experiments = await deps.store.list({
            category: args.category,
            ...(options.status ? { status: options.status as ImprovementDecision } : {}),
            limit: options.limit ?? 50,
          })
          return okJson({ ok: true, count: experiments.length, experiments })
        }
        if (args.action === 'get') {
          if (!args.id) return fail('options.id is required for action=get.', 'Call action=list to see experiment ids.')
          const experiment = await deps.store.get(args.id)
          if (!experiment) return fail(`Experiment "${args.id}" not found.`, 'Call action=list to see experiment ids.')
          return okJson({ ok: true, experiment })
        }
        if (args.action === 'record') {
          const contextMetrics = args.category === 'context' ? await collectContextExperimentMetrics(deps) : null
          let before = options.before
          let secondaryMetrics = options.secondaryMetrics
          if (args.category === 'context' && contextMetrics && contextMetrics.packs > 0) {
            if (!before) {
              if (contextMetrics.tokensPackBefore === null) {
                return fail('No R225 context pack tokens found for the context experiment.', 'Run context_optimizer with action "pack" first.')
              }
              before = {
                value: contextMetrics.tokensPackBefore,
                sampleSize: contextMetrics.packs,
                notes: 'R225 context optimizer: mean source tokens per pack',
              }
            }
            secondaryMetrics = mergeContextSecondaryMetrics(contextMetrics, 'before', options.secondaryMetrics)
          }
          if (!args.category || !args.title || !args.description || !options.hypothesis || !before || !options.measurement) {
            if (args.category === 'context' && !before) {
              return fail(
                'record with category context needs options.before or R225 context optimizer data (context_optimizer action "pack").',
                'Run context_optimizer with action "pack" first or pass options.before explicitly.',
              )
            }
            return fail(
              'record needs category, title, description and options.hypothesis, options.before and options.measurement.',
              'See console/docs/continuous-improvement.md for the record shape.',
            )
          }
          const experiment = await deps.store.record({
            category: args.category,
            title: args.title,
            description: args.description,
            hypothesis: options.hypothesis,
            measurement: options.measurement,
            before,
            secondaryMetrics,
            links: options.links,
            rollback: options.rollback,
            versions: options.versions,
            author: options.author ?? deps.context.agent,
            consoleVersion: deps.config.version || '0.1.75',
          })
          return okJson({ ok: true, experiment, ...(contextMetrics ? { contextMetrics } : {}) })
        }
        if (!args.id) return fail(`options.id is required for action=${args.action}.`, 'Call action=list to see experiment ids.')
        if (args.action === 'measure') {
          let contextMetrics: ContextExperimentMetrics | null = null
          let after = options.after
          let secondaryMetrics = options.secondaryMetrics
          let currentExperiment: ImprovementExperiment | null = null
          try {
            currentExperiment = await deps.store.get(args.id)
          } catch {
            currentExperiment = null
          }
          if (currentExperiment?.category === 'context') {
            contextMetrics = await collectContextExperimentMetrics(deps)
            if (contextMetrics && (contextMetrics.packs > 0 || contextMetrics.feedbackRecords > 0)) {
              if (!after) {
                if (contextMetrics.feedbackRecords === 0 || contextMetrics.tokensPackAfter === null) {
                  return fail(
                    'measure with category context needs options.after or R225 feedback (context_optimizer action "feedback").',
                    'Run context_optimizer with action "feedback" first or pass options.after explicitly.',
                  )
                }
                after = {
                  value: contextMetrics.tokensPackAfter,
                  sampleSize: contextMetrics.feedbackRecords,
                  notes: 'R225 context optimizer: mean package tokens per pack after feedback',
                }
              }
              secondaryMetrics = mergeContextSecondaryMetrics(
                contextMetrics,
                'after',
                options.secondaryMetrics,
                currentExperiment.secondaryMetrics,
              )
            }
          }
          if (!after) {
            return fail('measure needs options.after with a numeric value.', 'Run the frozen-set comparison first or record a context experiment over R225 data.')
          }
          const experiment = await deps.store.measure({
            id: args.id,
            after,
            secondaryMetrics,
            author: options.author ?? deps.context.agent,
          })
          return okJson({
            ok: true,
            experiment,
            suggestedDecision: experiment.result?.meetsHypothesis ? 'adopted' : 'reverted',
            ...(contextMetrics ? { contextMetrics } : {}),
          })
        }
        if (!options.decision) {
          return fail('decide needs options.decision (adopted, reverted or inconclusive).', 'Measure the experiment first.')
        }
        const experiment = await deps.store.decide({
          id: args.id,
          decision: options.decision,
          reason: options.reason,
          rollback: options.rollback,
          rollbackApplied: options.rollbackApplied,
          author: options.author ?? deps.context.agent,
        })
        const outcome = deps.outcomes.append({
          source: 'continuous_improvement',
          kind: `experiment_${options.decision}`,
          outcome: options.decision === 'adopted' ? 'success' : options.decision === 'reverted' ? 'failed' : 'unknown',
          evidence: {
            experimentId: experiment.id,
            category: experiment.category,
            metric: experiment.hypothesis.metric,
            before: experiment.before.value,
            after: experiment.after?.value ?? null,
            delta: experiment.result?.delta ?? null,
            deltaPct: experiment.result?.deltaPct ?? null,
            decision: options.decision,
            frozenSetSha256: experiment.measurement.frozenSetSha256,
          },
        })
        await deps.outcomes.waitForPending()
        return okJson({ ok: true, experiment, outcome: { id: outcome.id, at: outcome.at, outcome: outcome.outcome } })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'continuous_improvement_report',
    {
      title: 'Build the Continuous Improvement KPI report with trend and export JSON or Markdown',
      description:
        'KPI rows (current, previous, change, trend, improving) from the experiment and outcome ledgers. When to use: show progress or export JSON/Markdown; not outcome_summary. Returns: kpis, summary and optional report text or saved file paths. Side effects: read-only unless save=true.',
      inputSchema: z.object({
        format: z.enum(['json', 'markdown', 'both']).default('both').describe('Report format to return'),
        save: z.boolean().default(false).describe('Write the report files under $AGENT_ENV_HOME/improvement/reports'),
        limit: z.number().int().min(1).max(500).default(100).describe('Maximum experiments included in the KPI calculation'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const report = await collectKpiReport(deps, undefined, args.limit)
        const markdown = renderContinuousImprovementReport(report)
        const files: Record<string, string> = {}
        if (args.save) {
          const stamp = new Date().toISOString().replace(/[:.]/g, '-')
          if (args.format !== 'markdown') files.json = await deps.store.saveReport(`continuous-improvement-${stamp}.json`, `${JSON.stringify(report, null, 2)}\n`)
          if (args.format !== 'json') files.markdown = await deps.store.saveReport(`continuous-improvement-${stamp}.md`, markdown)
        }
        return okJson({
          ok: true,
          generatedAt: report.generatedAt,
          summary: report.summary,
          kpis: report.kpis,
          ...(args.format !== 'markdown' ? { json: report } : {}),
          ...(args.format !== 'json' ? { markdown } : {}),
          ...(Object.keys(files).length > 0 ? { files } : {}),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

export type { ImprovementExperiment }
