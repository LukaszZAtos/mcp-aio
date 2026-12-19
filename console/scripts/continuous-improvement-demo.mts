/**
 * R226 + R243 Continuous Improvement demo.
 *
 * Part 1: example inputs (labelled) on the real store and pure cycle/report logic.
 * Part 2: real R225 flow through the registered tools:
 *   context_optimizer pack -> feedback -> continuous_improvement_cycle ->
 *   continuous_improvement_experiment record/measure (no manual before/after) ->
 *   continuous_improvement_report (deltas for tokens_pack, relevance_accuracy,
 *   task_success and cost).
 * The frozen set is the real R221 file, checked against its published SHA-256.
 *
 * Run from console/: npx tsx scripts/continuous-improvement-demo.mts
 */
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import {
  buildCycleProposals,
  buildKpiReport,
  ContinuousImprovementStore,
  DEFAULT_FROZEN_SET,
  renderContinuousImprovementReport,
} from '../agent-env-mcp-server/src/store/continuous-improvement.js'
import { ContextOptimizerStore } from '../agent-env-mcp-server/src/store/context-optimizer.js'
import { OutcomeStore } from '../agent-env-mcp-server/src/store/outcomes.js'
import { PromptHistoryStore } from '../agent-env-mcp-server/src/store/prompt-history.js'
import {
  registerContinuousImprovementTools,
  type ContinuousImprovementDeps,
} from '../agent-env-mcp-server/src/tools/continuous-improvement.js'
import {
  registerContextOptimizerTool,
  type ContextOptimizerDeps,
} from '../agent-env-mcp-server/src/tools/context-optimizer.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')

type Handler = (args: Record<string, any>) => Promise<{ isError?: boolean; content: Array<{ type: string; text?: string }> }>

function parse(reply: { isError?: boolean; content: Array<{ type: string; text?: string }> }): any {
  const text = reply.content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n')
  return JSON.parse(text)
}

async function realR225Flow(parentDir: string, frozenPath: string, frozenSha: string): Promise<void> {
  const dir = join(parentDir, 'real-r225')
  const optimizer = new ContextOptimizerStore(join(dir, 'context-optimizer.json'))
  await optimizer.init()
  const promptHistory = new PromptHistoryStore(join(dir, 'prompt-history.jsonl'))
  await promptHistory.init()
  const outcomes = new OutcomeStore(join(dir, 'outcomes.jsonl'))
  await outcomes.init()
  const store = new ContinuousImprovementStore(join(dir, 'improvement', 'experiments.json'), { workspaceDir: repoRoot })
  await store.init()

  // R225 prompt history baseline: 1 success and 2 failed work outcomes -> task_success before = 0.3333.
  for (const outcome of ['failed', 'failed', 'success'] as const) {
    await promptHistory.record({
      prompt: 'release manifest digest context check before deploy',
      profile: 'coding',
      tool: 'memory_search',
      inputTokens: 110,
      outputTokens: 25,
      durationMs: 20,
      outcome,
    })
  }

  const tools = new Map<string, Handler>()
  const fakeServer = {
    registerTool(name: string, _toolConfig: unknown, handler: Handler) {
      tools.set(name, handler)
    },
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
  registerContextOptimizerTool(fakeServer as any, contextDeps, { sessionId: 'demo-r243', agent: 'demo-agent' })

  // 1. context_optimizer pack -> feedback (real pack and real outcome ledger row).
  const packed = parse(
    await tools.get('context_optimizer')!({
      action: 'pack',
      query: 'release manifest digest context check',
      tokenBudget: 350,
    }),
  )
  const feedback = parse(
    await tools.get('context_optimizer')!({
      action: 'feedback',
      packId: packed.packId,
      usedItemIds: packed.items.map((item: any) => item.id),
      outcome: 'success',
    }),
  )
  console.log(`\nReal R225 flow: pack ${packed.packId} sourceTokens=${packed.metrics.sourceTokens} packageTokens=${packed.metrics.packageTokens}`)
  console.log(`feedback: outcome=success usedItems=${feedback.metrics.usedItems}/${feedback.metrics.includedItems} relevanceAccuracy=${feedback.metrics.relevanceAccuracy} ledgerId=${feedback.outcomeLedgerId}`)

  const ciDeps: ContinuousImprovementDeps = {
    config: { ...config, home: dir, workspaceDir: repoRoot },
    store,
    outcomes,
    traces: {
      summary: async () => ({ events: 0, sessions: 0, lastAt: null, errors: 0 }),
      analyze: async () => ({ totals: { events: 0, calls: 0, errors: 0, errorRate: 0, averageMs: 0, averageTokens: 0 } }),
    } as unknown as ContinuousImprovementDeps['traces'],
    journal: noList as unknown as ContinuousImprovementDeps['journal'],
    feedback: {
      summary: async () => ({ total: 0, last24h: 0, last7d: 0, byType: {}, byTool: {}, latestAt: null }),
    } as unknown as ContinuousImprovementDeps['feedback'],
    contextOptimizer: optimizer,
    promptHistory,
    context: { sessionId: 'demo-r243', agent: 'demo-agent' },
  }
  registerContinuousImprovementTools(fakeServer as any, ciDeps)

  // 2. Cycle sees the feedback row as category context with real metrics.
  const cycle = parse(await tools.get('continuous_improvement_cycle')!({ limit: 3 }))
  console.log(`cycle: dataSources.contextOutcomes=${cycle.dataSources.contextOutcomes} deviations=${cycle.deviations.map((d: any) => d.id).join(',')}`)
  console.log(`cycle context summary: ${cycle.deviations.find((d: any) => d.id === 'dev_context_outcomes')?.summary}`)
  console.log(`cycle context proposal: ${cycle.proposals.find((p: any) => p.category === 'context')?.expectedMetrics.join(', ')}`)

  // 3. Record + measure without manual before/after: values come from R225 packs, feedback, history and pricing.
  const recorded = parse(
    await tools.get('continuous_improvement_experiment')!({
      action: 'record',
      category: 'context',
      title: 'R225 context pack real flow (demo)',
      description: 'Before/after values are computed from real R225 context packs and feedback, not example inputs.',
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
    }),
  )
  const exp = recorded.experiment
  console.log(`recorded: ${exp.id} before=${exp.before.value} (from ${recorded.contextMetrics.packs} real pack)`)
  console.log(`secondary before: ${exp.secondaryMetrics.map((m: any) => `${m.metric}=${m.before}`).join(', ')}`)
  await new Promise((resolve) => setTimeout(resolve, 5))
  const measured = parse(
    await tools.get('continuous_improvement_experiment')!({
      action: 'measure',
      id: exp.id,
      options: {},
    }),
  )
  const result = measured.experiment.result
  console.log(`measured: before=${measured.experiment.before.value} after=${measured.experiment.after.value} delta=${result.delta} deltaPct=${result.deltaPct}% meetsHypothesis=${result.meetsHypothesis}`)
  console.log(`secondary after: ${measured.experiment.secondaryMetrics.map((m: any) => `${m.metric}=${m.before}->${m.after}`).join(', ')}`)
  const report = parse(await tools.get('continuous_improvement_report')!({ format: 'json', save: false }))
  for (const kpi of report.kpis) {
    console.log(`KPI ${kpi.id}: ${kpi.previous} -> ${kpi.current} (${kpi.trend}, improving=${kpi.improving})`)
  }
  void frozenPath
}

async function main(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'ci-demo-'))
  try {
    const frozenPath = join(repoRoot, DEFAULT_FROZEN_SET.path)
    const frozenSha = createHash('sha256').update(await readFile(frozenPath)).digest('hex')
    console.log(`frozen set: ${DEFAULT_FROZEN_SET.path}`)
    console.log(`sha256: ${frozenSha} (matches published: ${frozenSha === DEFAULT_FROZEN_SET.sha256})`)

    const store = new ContinuousImprovementStore(join(dir, 'improvement', 'experiments.json'), { workspaceDir: repoRoot })
    await store.init()
    const outcomes = new OutcomeStore(join(dir, 'outcomes.jsonl'))
    await outcomes.init()

    // Example inputs (labelled): one R225 context-pack experiment on the R221 frozen set.
    const recorded = await store.record({
      category: 'context',
      title: 'R225 context pack on the R221 frozen set (demo)',
      description: 'Example inputs: before/after pack tokens, relevance accuracy, task success and cost.',
      hypothesis: { statement: 'Pack tokens drop by at least 20% with task success unchanged or better', metric: 'tokens_pack', unit: 'tokens', expectedDirection: 'decrease', expectedDeltaPct: 20 },
      before: { value: 1000, sampleSize: 72 },
      measurement: { frozenSetName: 'r221-blind-set', frozenSetPath: DEFAULT_FROZEN_SET.path, frozenSetSha256: frozenSha, controlMode: 'before_after' },
      secondaryMetrics: [{ metric: 'relevance_accuracy', higherIsBetter: true, before: 0.8 }],
      rollback: 'Disable the context pack and rerun the R221 blind set.',
    })
    console.log(`recorded: ${recorded.id} category=${recorded.category} frozenSetVerified=${recorded.measurement.frozenSetVerified} decision=${recorded.decision.status}`)
    const measured = await store.measure({
      id: recorded.id,
      after: { value: 760, sampleSize: 72 },
      secondaryMetrics: [
        { metric: 'relevance_accuracy', higherIsBetter: true, before: 0.8, after: 0.82 },
        { metric: 'task_success', higherIsBetter: true, before: 0.7, after: 0.72 },
        { metric: 'cost', unit: 'usd', higherIsBetter: false, before: 0.4, after: 0.32 },
      ],
    })
    console.log(`measured: before=${measured.before.value} after=${measured.after?.value} delta=${measured.result?.delta} deltaPct=${measured.result?.deltaPct} meetsHypothesis=${measured.result?.meetsHypothesis}`)
    const decided = await store.decide({ id: recorded.id, decision: 'adopted', reason: 'Hypothesis met: tokens -24%, task success +0.02' })
    console.log(`decision: ${decided.decision.status} rollback="${decided.decision.rollback}"`)
    outcomes.append({ source: 'continuous_improvement', kind: 'experiment_adopted', outcome: 'success', evidence: { experimentId: decided.id, metric: 'tokens_pack', deltaPct: decided.result?.deltaPct ?? null } })

    const all = await store.list({ limit: 50 })
    const report = buildKpiReport(all, (await outcomes.all()).records)
    console.log('\nKPI report (computed from the stored ledger):')
    console.log(renderContinuousImprovementReport(report))

    // Example cycle input: two failed runs, trace errors, two bug reports and one failed R225 context run.
    const cycle = buildCycleProposals(
      {
        generatedAt: new Date().toISOString(),
        outcomes: { runs: 4, green: 2, red: 2, unknown: 0, successRate: 0.5, bySource: [] },
        traces: { events: 30, errors: 3, calls: 30, errorRate: 0.1 },
        journal: [],
        feedback: { total: 4, last7d: 2, byType: { bug: 1, other: 3 } },
        experiments: all,
        contextOutcomes: { records: 1, failed: 1 },
      },
      3,
    )
    console.log('Cycle proposals (example cycle input):')
    for (const proposal of cycle.proposals) {
      console.log(`- [${proposal.category}] ${proposal.hypothesis.metric} ${proposal.hypothesis.expectedDirection} >= ${proposal.hypothesis.expectedDeltaPct}% — ${proposal.hypothesis.statement}`)
    }

    await realR225Flow(dir, frozenPath, frozenSha)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
