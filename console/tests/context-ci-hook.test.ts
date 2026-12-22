/**
 * R243: R225 context optimizer -> R226 Continuous Improvement end-to-end.
 *
 * Flow: context_optimizer pack -> feedback (outcome ledger row) ->
 * continuous_improvement_cycle (category context) ->
 * continuous_improvement_experiment record/measure without manual before/after
 * (computed from real R225 packs, feedback, prompt history and pricing) ->
 * continuous_improvement_report deltas for tokens_pack, relevance_accuracy,
 * task_success and cost. Run from console/:
 *   npx tsx tests/context-ci-hook.test.ts
 */
import assert from 'node:assert/strict'
import { checkUpstreamBudget } from '../scripts/upstream-budget-check.mts'
import { validateProfileTokenCostReport } from '../scripts/lib/profile-token-cost.mts'
import { profileCostRecommendation } from '../agent-env-mcp-server/src/doctor.js'
import { createHash } from 'node:crypto'
import { appendFile, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import { tokenBudgetCallCostUsd } from '../agent-env-mcp-server/src/lib/token-period-budget.js'
import {
  ContinuousImprovementStore,
  DEFAULT_FROZEN_SET,
  type ImprovementSecondaryMetric,
} from '../agent-env-mcp-server/src/store/continuous-improvement.js'
import { ContextOptimizerStore } from '../agent-env-mcp-server/src/store/context-optimizer.js'
import { OutcomeStore } from '../agent-env-mcp-server/src/store/outcomes.js'
import { PromptHistoryStore } from '../agent-env-mcp-server/src/store/prompt-history.js'
import {
  collectContextExperimentMetrics,
  registerContinuousImprovementTools,
  type ContinuousImprovementDeps,
} from '../agent-env-mcp-server/src/tools/continuous-improvement.js'
import {
  registerContextOptimizerTool,
  type ContextOptimizerDeps,
} from '../agent-env-mcp-server/src/tools/context-optimizer.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const FROZEN_FILE = join(repoRoot, DEFAULT_FROZEN_SET.path)

type Registered = { description?: string; inputSchema?: unknown; annotations?: Record<string, unknown> }
type Handler = (args: Record<string, any>) => Promise<{ isError?: boolean; content: Array<{ type: string; text?: string }> }>

function parse(reply: { isError?: boolean; content: Array<{ type: string; text?: string }> }): any {
  const text = reply.content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n')
  return JSON.parse(text)
}

function near(actual: unknown, expected: number, tolerance = 0.01, message = ''): void {
  assert.equal(typeof actual, 'number', `${message}: expected a number, got ${String(actual)}`)
  assert.ok(Math.abs((actual as number) - expected) <= tolerance, `${message}: expected ${expected}, got ${String(actual)}`)
}

async function checkProfileTokenCostArtifact(): Promise<void> {
  const jsonPath = join(repoRoot, 'src', 'profile-token-cost.generated.json')
  const markdownPath = join(consoleRoot, 'docs', 'profile-token-cost.md')
  const [rawJson, markdown] = await Promise.all([readFile(jsonPath, 'utf8'), readFile(markdownPath, 'utf8')])
  const report = JSON.parse(rawJson) as { profiles: Array<Record<string, any>> } & Record<string, any>
  assert.deepEqual(
    validateProfileTokenCostReport(report, markdown),
    [],
    'committed profile token cost report has all 7 profiles, positive numbers and the required recommendation text',
  )
  assert.equal(report.profiles.length, 7, 'report has all 7 profiles')
  assert.match(markdown, /Every tool the host lists is paid for before the first question\./)
  assert.match(markdown, /it needs `tool_search` called first, so it costs one extra round trip per unfamiliar tool\./)

  const missing = structuredClone(report)
  missing.profiles = missing.profiles.filter((row) => row.id !== 'ops')
  assert.ok(
    validateProfileTokenCostReport(missing, markdown).some((problem) => problem.includes('missing profile ops')),
    'a report missing a profile fails',
  )

  const zeroTools = structuredClone(report)
  zeroTools.profiles = zeroTools.profiles.map((row) => (row.id === 'gateway' ? { ...row, tools: 0 } : row))
  assert.ok(
    validateProfileTokenCostReport(zeroTools, markdown).some((problem) => problem.includes('gateway: tools must be a positive integer')),
    'a profile with zero tools fails',
  )

  const dropped = structuredClone(report)
  dropped.profiles = dropped.profiles.map((row) => {
    if (row.id !== 'full') return row
    const copy = { ...row }
    delete copy.estimatedTokens
    return copy
  })
  assert.ok(
    validateProfileTokenCostReport(dropped, markdown).some((problem) => problem.includes('full: estimatedTokens')),
    'a JSON artifact missing its estimated token number fails',
  )

  const droppedChars = structuredClone(report)
  droppedChars.profiles = droppedChars.profiles.map((row) => {
    if (row.id !== 'coding') return row
    const copy = { ...row }
    delete copy.jsonChars
    return copy
  })
  assert.ok(
    validateProfileTokenCostReport(droppedChars, markdown).some((problem) => problem.includes('coding: jsonChars')),
    'a JSON artifact missing its JSON chars number fails',
  )

  const badEstimate = structuredClone(report)
  badEstimate.profiles = badEstimate.profiles.map((row) =>
    row.id === 'minimal' ? { ...row, estimatedTokens: Number(row.estimatedTokens) + 1 } : row,
  )
  assert.ok(
    validateProfileTokenCostReport(badEstimate, markdown).some((problem) => problem.includes('estimatedTokens') && problem.includes('ceil(jsonChars / 4)')),
    'an estimated token number that does not match ceil(jsonChars / 4) fails',
  )

  for (const [profile, tools] of [
    ['full', 391],
    ['ops', 229],
  ] as const) {
    const hint = profileCostRecommendation(`http://127.0.0.1:3000/mcp?profile=${profile}`, tools)
    assert.ok(hint, `doctor recommends a cheaper profile for ${profile}`)
    assert.equal(hint.status, 'warn', 'doctor profile recommendation stays warn-only')
    assert.match(hint.detail, /gateway, minimal or coding/, 'doctor recommendation names cheaper profiles')
    assert.match(hint.detail, /tools\/list token cost/, 'doctor recommendation explains the token cost')
  }
  for (const profile of ['gateway', 'minimal', 'coding', 'orchestrator', 'research'] as const) {
    assert.equal(
      profileCostRecommendation(`http://127.0.0.1:3000/mcp?profile=${profile}`, 5),
      null,
      `doctor does not warn for the ${profile} profile`,
    )
  }
}

async function main(): Promise<void> {
  await checkProfileTokenCostArtifact()
  assert.equal(await checkUpstreamBudget(2525), 5956)
  assert.equal(await checkUpstreamBudget(6569), 10000)
  await assert.rejects(checkUpstreamBudget(6570), /reference window/)
  const dir = await mkdtemp(join(tmpdir(), 'r243-context-ci-'))
  try {
    const optimizer = new ContextOptimizerStore(join(dir, 'context-optimizer.json'))
    await optimizer.init()
    const promptHistory = new PromptHistoryStore(join(dir, 'prompt-history.jsonl'))
    await promptHistory.init()
    const outcomes = new OutcomeStore(join(dir, 'outcomes.jsonl'))
    await outcomes.init()
    const store = new ContinuousImprovementStore(join(dir, 'improvement', 'experiments.json'), { workspaceDir: repoRoot })
    await store.init()

    // R225 baseline task success in prompt history: 1 success, 0 partial, 2 failed -> 0.3333.
    await promptHistory.record({
      prompt: 'release manifest digest check before deploy',
      profile: 'coding',
      tool: 'memory_search',
      inputTokens: 120,
      outputTokens: 30,
      durationMs: 25,
      outcome: 'failed',
    })
    await promptHistory.record({
      prompt: 'verify release manifest digest context pack',
      profile: 'coding',
      tool: 'memory_search',
      inputTokens: 110,
      outputTokens: 28,
      durationMs: 22,
      outcome: 'failed',
    })
    await promptHistory.record({
      prompt: 'context pack digest manifest release review',
      profile: 'coding',
      tool: 'memory_search',
      inputTokens: 100,
      outputTokens: 25,
      durationMs: 20,
      outcome: 'success',
    })

    const tools = new Map<string, { config: Registered; handler: Handler }>()
    const fakeServer = {
      registerTool(name: string, toolConfig: Registered, handler: Handler) {
        tools.set(name, { config: toolConfig, handler })
      },
    }

    const emptyTraces = {
      summary: async () => ({ events: 0, sessions: 0, lastAt: null, errors: 0 }),
      analyze: async () => ({ totals: { events: 0, calls: 0, errors: 0, errorRate: 0, averageMs: 0, averageTokens: 0 } }),
    }
    const noList = { list: async () => [] }
    const memoryHits = Array.from({ length: 12 }, (_, index) => ({
      key: index < 2 ? `release/manifest-digest-context-${index}` : `release/context-note-${index}`,
      excerpt:
        index < 2
          ? `Release manifest digest context check note ${index}: verify the release manifest digest and context pack before deploy step ${index}. `.repeat(4)
          : `Release context note ${index}: deploy reminder for the release team before deploy.`,
      updatedAt: `2026-12-1${index % 9}T10:00:00.000Z`,
    }))
    const contextDeps: ContextOptimizerDeps = {
      config: { ...config, home: dir, workspaceDir: repoRoot },
      optimizer,
      promptHistory,
      handovers: noList as unknown as ContextOptimizerDeps['handovers'],
      traces: { read: async () => [] } as unknown as ContextOptimizerDeps['traces'],
      memory: {
        search: async () => ({ hits: memoryHits, total: memoryHits.length }),
        list: async () => [],
      } as unknown as ContextOptimizerDeps['memory'],
      skills: noList as unknown as ContextOptimizerDeps['skills'],
      reflections: noList as unknown as ContextOptimizerDeps['reflections'],
      groundedReflections: {
        list: async () => ({ records: [], total: 0, skippedLines: 0, byStatus: { grounded: 0, rejected: 0 }, file: '' }),
      } as unknown as ContextOptimizerDeps['groundedReflections'],
      knowledgeVault: { listEntries: async () => [] } as unknown as ContextOptimizerDeps['knowledgeVault'],
      rag: { search: async () => ({ query: '', collection: null, totalCandidates: 0, hits: [] }) } as unknown as ContextOptimizerDeps['rag'],
      coordinationHub: { listHandoffCapsules: async () => [] } as unknown as ContextOptimizerDeps['coordinationHub'],
      secrets: { rawValues: async () => [] } as unknown as ContextOptimizerDeps['secrets'],
      outcomes,
    }
    registerContextOptimizerTool(fakeServer as any, contextDeps, { sessionId: 'ses-r243', agent: 'test-agent' })

    // 1. Real pack: context_optimizer action pack builds a budgeted pack from real candidate sources.
    const packedReply = await tools.get('context_optimizer')!.handler({
      action: 'pack',
      query: 'release manifest digest context check',
      tokenBudget: 350,
    })
    assert.notEqual(packedReply.isError, true, `pack failed: ${packedReply.content[0]?.text}`)
    const packed = parse(packedReply)
    assert.equal(packed.ok, true)
    assert.ok(packed.packId, 'pack returns a packId')
    assert.ok(packed.items.length >= 1, 'pack includes at least one item')
    assert.ok(packed.metrics.sourceTokens > packed.metrics.packageTokens, 'source tokens exceed package tokens')
    assert.ok(packed.metrics.reductionPct > 5, `pack reduces tokens by more than 5% (got ${packed.metrics.reductionPct})`)

    // 2. Real feedback: context_optimizer action feedback writes the outcome ledger row with pack metrics.
    const itemIds = packed.items.map((item: any) => item.id)
    const feedbackReply = await tools.get('context_optimizer')!.handler({
      action: 'feedback',
      packId: packed.packId,
      usedItemIds: itemIds,
      outcome: 'success',
    })
    assert.notEqual(feedbackReply.isError, true, `feedback failed: ${feedbackReply.content[0]?.text}`)
    const feedback = parse(feedbackReply)
    assert.equal(feedback.metrics.includedItems, itemIds.length)
    assert.equal(feedback.metrics.usedItems, itemIds.length)
    assert.equal(feedback.metrics.relevanceAccuracy, 1)
    assert.equal(feedback.metrics.sourceTokens, packed.metrics.sourceTokens)
    assert.equal(feedback.metrics.packageTokens, packed.metrics.packageTokens)
    const ledger = await outcomes.all()
    assert.equal(ledger.records.length, 1)
    const row = ledger.records[0]!
    assert.equal(row.source, 'context_optimizer')
    assert.equal(row.kind, 'context_pack_feedback')
    assert.equal(row.outcome, 'success')
    const evidence = row.evidence as any
    assert.equal(evidence.packId, packed.packId)
    assert.equal(evidence.sourceTokens, packed.metrics.sourceTokens)
    assert.equal(evidence.packageTokens, packed.metrics.packageTokens)
    assert.equal(evidence.usedItems, itemIds.length)
    assert.equal(evidence.workPerformed, false)

    // 3. Continuous Improvement tools with real R225 stores wired in (as runtime.ts does).
    const ciDeps: ContinuousImprovementDeps = {
      config: { ...config, home: dir, workspaceDir: repoRoot },
      store,
      outcomes,
      traces: emptyTraces as unknown as ContinuousImprovementDeps['traces'],
      journal: { list: async () => [] } as unknown as ContinuousImprovementDeps['journal'],
      feedback: {
        summary: async () => ({ total: 0, last24h: 0, last7d: 0, byType: {}, byTool: {}, latestAt: null }),
      } as unknown as ContinuousImprovementDeps['feedback'],
      contextOptimizer: optimizer,
      promptHistory,
      context: { sessionId: 'test', agent: 'test-agent' },
    }
    registerContinuousImprovementTools(fakeServer as any, ciDeps)

    // 4. Cycle sees the successful feedback as category context with real metrics.
    const cycle = parse(await tools.get('continuous_improvement_cycle')!.handler({ limit: 3 }))
    assert.equal(cycle.dataSources.contextOutcomes, 1)
    const contextDeviation = cycle.deviations.find((d: any) => d.id === 'dev_context_outcomes')
    assert.ok(contextDeviation, 'cycle reports a context deviation for feedback even without failures')
    assert.equal(contextDeviation.category, 'context')
    assert.equal(contextDeviation.evidence.success, 1)
    assert.equal(contextDeviation.evidence.failed, 0)
    assert.equal(contextDeviation.evidence.tokensPackBefore, packed.metrics.sourceTokens)
    assert.equal(contextDeviation.evidence.tokensPackAfter, packed.metrics.packageTokens)
    assert.equal(contextDeviation.evidence.relevanceAccuracyAfter, 1)
    assert.equal(contextDeviation.evidence.taskSuccessAfter, 1)
    assert.ok(contextDeviation.summary.includes('tokens_pack'), 'deviation summary names tokens_pack')
    const contextProposal = cycle.proposals.find((p: any) => p.category === 'context')
    assert.ok(contextProposal, 'cycle proposes a context experiment')
    assert.deepEqual(contextProposal.expectedMetrics, ['tokens_pack', 'relevance_accuracy', 'task_success', 'cost'])

    // 5. Record context experiment with NO manual before: values come from real R225 data.
    const frozenBytes = await readFile(FROZEN_FILE)
    const frozenSha = createHash('sha256').update(frozenBytes).digest('hex')
    assert.equal(frozenSha, DEFAULT_FROZEN_SET.sha256, 'R221 frozen set SHA-256 matches the published digest')
    const recordedReply = await tools.get('continuous_improvement_experiment')!.handler({
      action: 'record',
      category: 'context',
      title: 'R225 context pack real flow',
      description: 'Measure the R225 context pack on real pack and feedback data; no manual before/after values.',
      options: {
        hypothesis: {
          statement: 'Context pack cuts tokens_pack by at least 5% with task success unchanged or better',
          metric: 'tokens_pack',
          unit: 'tokens',
          expectedDirection: 'decrease',
          expectedDeltaPct: 5,
        },
        measurement: {
          frozenSetName: 'r221-blind-set',
          frozenSetPath: DEFAULT_FROZEN_SET.path,
          frozenSetSha256: frozenSha,
          controlMode: 'before_after',
        },
        rollback: 'Disable the R225 context pack hint and rerun the frozen set.',
      },
    })
    assert.notEqual(recordedReply.isError, true, `record failed: ${recordedReply.content[0]?.text}`)
    const recorded = parse(recordedReply)
    const experiment = recorded.experiment
    assert.equal(recorded.ok, true)
    assert.equal(experiment.before.value, packed.metrics.sourceTokens)
    assert.equal(experiment.before.sampleSize, 1)
    assert.equal(recorded.contextMetrics.packs, 1)
    assert.equal(recorded.contextMetrics.feedbackRecords, 1)
    const beforeSecondary = new Map<string, ImprovementSecondaryMetric>(
      experiment.secondaryMetrics.map((metric: ImprovementSecondaryMetric) => [metric.metric, metric]),
    )
    assert.equal(beforeSecondary.size, 3, 'record fills relevance_accuracy, task_success and cost before values')
    near(
      beforeSecondary.get('relevance_accuracy')?.before,
      packed.items.reduce((sum: number, item: any) => sum + Math.min(1, Math.max(0, item.relevance)), 0) / packed.items.length,
      0.01,
      'relevance before',
    )
    near(beforeSecondary.get('task_success')?.before, 1 / 3, 0.0001, 'task_success prompt-history baseline')
    assert.equal(beforeSecondary.get('cost')?.before, tokenBudgetCallCostUsd({ inputTokens: packed.metrics.sourceTokens, outputTokens: 0 }))

    // 6. Measure context experiment with NO manual after: deltas come from real R225 data.
    await new Promise((resolve) => setTimeout(resolve, 5))
    const measuredReply = await tools.get('continuous_improvement_experiment')!.handler({
      action: 'measure',
      id: experiment.id,
      options: {},
    })
    assert.notEqual(measuredReply.isError, true, `measure failed: ${measuredReply.content[0]?.text}`)
    const measured = parse(measuredReply)
    const measuredExp = measured.experiment
    assert.equal(measuredExp.after.value, packed.metrics.packageTokens)
    assert.equal(measuredExp.after.sampleSize, 1)
    assert.ok(measuredExp.result.delta < 0, 'tokens_pack delta is negative')
    assert.equal(measuredExp.result.meetsHypothesis, true)
    assert.equal(measured.suggestedDecision, 'adopted')
    const afterSecondary = new Map<string, ImprovementSecondaryMetric>(
      measuredExp.secondaryMetrics.map((metric: ImprovementSecondaryMetric) => [metric.metric, metric]),
    )
    assert.equal(afterSecondary.get('relevance_accuracy')?.after, 1)
    assert.equal(afterSecondary.get('task_success')?.after, 1)
    assert.equal(afterSecondary.get('task_success')?.before, beforeSecondary.get('task_success')?.before)
    assert.equal(afterSecondary.get('cost')?.after, tokenBudgetCallCostUsd({ inputTokens: packed.metrics.packageTokens, outputTokens: 0 }))
    assert.ok((afterSecondary.get('cost')?.after ?? Infinity) < (afterSecondary.get('cost')?.before ?? 0), 'cost drops with fewer tokens')
    assert.equal(measured.contextMetrics.feedbackRecords, 1)

    // 7. KPI report shows real deltas and improving trends for all four context metrics.
    const report = parse(await tools.get('continuous_improvement_report')!.handler({ format: 'both', save: false }))
    const kpis = new Map<string, any>(report.kpis.map((kpi: any) => [kpi.id, kpi]))
    for (const id of ['tokens_pack', 'relevance_accuracy', 'task_success', 'cost']) {
      assert.ok(kpis.has(id), `KPI report includes ${id}`)
    }
    assert.equal(kpis.get('tokens_pack')!.current, packed.metrics.packageTokens)
    assert.equal(kpis.get('tokens_pack')!.previous, packed.metrics.sourceTokens)
    assert.equal(kpis.get('tokens_pack')!.trend, 'down')
    assert.equal(kpis.get('tokens_pack')!.improving, true)
    assert.equal(kpis.get('relevance_accuracy')!.trend, 'up')
    assert.equal(kpis.get('relevance_accuracy')!.improving, true)
    assert.equal(kpis.get('task_success')!.trend, 'up')
    assert.equal(kpis.get('task_success')!.improving, true)
    assert.equal(kpis.get('cost')!.trend, 'down')
    assert.equal(kpis.get('cost')!.improving, true)

    // 8. Failed feedback still drives the cycle with failure severity and zero-success metrics.
    const pack2Reply = await tools.get('context_optimizer')!.handler({
      action: 'pack',
      query: 'release manifest digest context check',
      tokenBudget: 120,
    })
    const packed2 = parse(pack2Reply)
    await tools.get('context_optimizer')!.handler({
      action: 'feedback',
      packId: packed2.packId,
      usedItemIds: [],
      outcome: 'failed',
    })
    const cycle2 = parse(await tools.get('continuous_improvement_cycle')!.handler({ limit: 3 }))
    assert.equal(cycle2.dataSources.contextOutcomes, 2)
    const failedDeviation = cycle2.deviations.find((d: any) => d.id === 'dev_context_outcomes')
    assert.ok(failedDeviation)
    assert.equal(failedDeviation.evidence.failed, 1)
    assert.equal(failedDeviation.evidence.success, 1)
    assert.ok(failedDeviation.severity > 0.35, 'a failed feedback raises severity above the success-only baseline')

    // 9. R261: direct store feedback next to a ledger row counts in the cycle summary.
    const direct = await optimizer.applyFeedback({ packId: packed.packId, usedItemIds: [itemIds[0]], outcome: 'success' })
    assert.equal(direct.ok, true, 'direct store feedback must apply')
    const cycle3 = parse(await tools.get('continuous_improvement_cycle')!.handler({ limit: 3 }))
    assert.equal(cycle3.dataSources.contextOutcomes, 3)
    const directDeviation = cycle3.deviations.find((d: any) => d.id === 'dev_context_outcomes')
    assert.ok(directDeviation, 'cycle reports the context deviation with direct store feedback')
    assert.equal(directDeviation.evidence.success, 2, 'direct store feedback adds to the success count')
    assert.equal(directDeviation.evidence.failed, 1)
    assert.equal(
      directDeviation.evidence.success + directDeviation.evidence.failed,
      directDeviation.evidence.records,
      'cycle context counts sum to the recorded feedback total',
    )

    // 10. R261: the task_success baseline uses the whole prompt history, not only the newest 500 entries.
    const bulkLines = Array.from({ length: 600 }, (_, index) =>
      JSON.stringify({
        version: 1,
        id: `ph_bulk_${index}`,
        ts: '2026-12-02T00:00:00.000Z',
        contentHash: 'b'.repeat(64),
        snippet: `bulk prompt number ${index}`,
        profile: 'coding',
        tool: 'memory_search',
        toolsUsed: ['memory_search'],
        inputTokens: 5,
        outputTokens: 2,
        durationMs: 1,
        outcome: 'failed',
        source: 'tool_call',
      }),
    )
    await appendFile(promptHistory.filePath, `${bulkLines.join('\n')}\n`)
    const baselineMetrics = await collectContextExperimentMetrics({ contextOptimizer: optimizer, promptHistory })
    assert.equal(
      baselineMetrics?.taskSuccessBefore,
      Math.round((1 / 603) * 10000) / 10000,
      'prompt-history baseline counts the oldest stored entries too',
    )

    console.log('context-ci-hook.test.ts: ok (pack -> feedback -> cycle, real experiment deltas, KPI report, failure handling)')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
