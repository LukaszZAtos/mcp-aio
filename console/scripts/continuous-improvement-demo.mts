/**
 * R226 Continuous Improvement demo. Runs the real store and pure cycle/report
 * logic on one small example dataset: the example before/after values are
 * inputs, and every delta, KPI row and proposal is computed by the code.
 * The frozen set is the real R221 file, checked against its published SHA-256.
 *
 * Run from console/: npx tsx scripts/continuous-improvement-demo.mts
 */
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  buildCycleProposals,
  buildKpiReport,
  ContinuousImprovementStore,
  DEFAULT_FROZEN_SET,
  renderContinuousImprovementReport,
} from '../agent-env-mcp-server/src/store/continuous-improvement.js'
import { OutcomeStore } from '../agent-env-mcp-server/src/store/outcomes.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')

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
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
