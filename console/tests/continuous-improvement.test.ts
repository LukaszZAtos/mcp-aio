/**
 * R226 Continuous Improvement suite.
 *
 * Covers: experiment record + read, frozen-set SHA-256 check, cycle proposals
 * from data, adopt/revert rules, KPI trend, empty state, R225 context metrics
 * and secret redaction. Run from console/:
 *   npx tsx tests/continuous-improvement.test.ts
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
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
  type ImprovementExperiment,
} from '../agent-env-mcp-server/src/store/continuous-improvement.js'
import { OutcomeStore } from '../agent-env-mcp-server/src/store/outcomes.js'
import { registerContinuousImprovementTools, type ContinuousImprovementDeps } from '../agent-env-mcp-server/src/tools/continuous-improvement.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const FROZEN_FILE = join(repoRoot, DEFAULT_FROZEN_SET.path)
const RAW_SECRET = 'sk-proj-CIINTERRUPTEDSECRET12345678901234567890'

type Registered = { description?: string; inputSchema?: unknown; annotations?: Record<string, unknown> }
type Handler = (args: Record<string, any>) => Promise<{ isError?: boolean; content: Array<{ type: string; text?: string }> }>

function parse(reply: { isError?: boolean; content: Array<{ type: string; text?: string }> }): any {
  const text = reply.content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n')
  return JSON.parse(text)
}

async function main(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'ci-r226-'))
  try {
    const store = new ContinuousImprovementStore(join(dir, 'improvement', 'experiments.json'), { workspaceDir: repoRoot })
    await store.init()
    const outcomes = new OutcomeStore(join(dir, 'outcomes.jsonl'))
    await outcomes.init()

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
    let feedbackSummary: { total: number; last24h: number; last7d: number; byType: Record<string, number>; byTool: Record<string, number>; latestAt: string | null } = {
      total: 0,
      last24h: 0,
      last7d: 0,
      byType: {},
      byTool: {},
      latestAt: null,
    }
    let journalRecords: any[] = []
    const deps: ContinuousImprovementDeps = {
      config: { ...config, home: dir, workspaceDir: repoRoot },
      store,
      outcomes,
      traces: emptyTraces as unknown as ContinuousImprovementDeps['traces'],
      journal: { list: async () => journalRecords } as unknown as ContinuousImprovementDeps['journal'],
      feedback: { summary: async () => feedbackSummary } as unknown as ContinuousImprovementDeps['feedback'],
      context: { sessionId: 'test', agent: 'test-agent' },
    }
    registerContinuousImprovementTools(fakeServer as any, deps)

    // 0. Registered tool contract: 3 tools, required description sections, limits, annotations.
    assert.deepEqual([...tools.keys()].sort(), [
      'continuous_improvement_cycle',
      'continuous_improvement_experiment',
      'continuous_improvement_report',
    ])
    for (const [name, tool] of tools) {
      const description = String(tool.config.description ?? '')
      assert.ok(description.length >= 120 && description.length <= 350, `${name} description length ${description.length} must be 120-350`)
      assert.match(description, /When to use: .+\./)
      assert.match(description, /Returns: .+\./)
      assert.match(description, /Side effects: .+\./)
      assert.equal(Object.keys((tool.config.inputSchema as { shape?: Record<string, unknown> }).shape ?? {}).length <= 8, true, `${name} has <= 8 top-level params`)
      for (const key of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) {
        assert.equal(typeof tool.config.annotations?.[key], 'boolean', `${name} annotation ${key}`)
      }
    }

    // 1. Empty state: cycle has no proposals and names the next step; report has no KPIs.
    const emptyCycle = parse(await tools.get('continuous_improvement_cycle')!.handler({ limit: 3 }))
    assert.deepEqual(emptyCycle.proposals, [])
    assert.deepEqual(emptyCycle.deviations, [])
    assert.ok(typeof emptyCycle.hint === 'string' && emptyCycle.hint.length > 20)
    const emptyReport = parse(await tools.get('continuous_improvement_report')!.handler({ format: 'both', save: false }))
    assert.equal(emptyReport.kpis.length, 0)
    assert.equal(emptyReport.summary.experiments, 0)
    assert.match(emptyReport.markdown, /insufficient_data/)
    assert.match(emptyReport.markdown, /Continuous Improvement report/)
    const emptyList = parse(await tools.get('continuous_improvement_experiment')!.handler({ action: 'list' }))
    assert.equal(emptyList.count, 0)

    // 2. Frozen set: the R221 frozen set matches its published SHA-256; wrong hash is refused.
    const frozenBytes = await readFile(FROZEN_FILE)
    const frozenSha = createHash('sha256').update(frozenBytes).digest('hex')
    assert.equal(frozenSha, DEFAULT_FROZEN_SET.sha256, 'R221 frozen set SHA-256 matches the published digest')
    const frozenPath = DEFAULT_FROZEN_SET.path
    const recordBase = {
      action: 'record',
      category: 'tool_search',
      title: 'General description hint test',
      description: 'Test a general hint change on the frozen R221 set; no query or tool-name rule.',
      options: {
        hypothesis: { statement: 'The general hint raises top-1 by at least 5%', metric: 'top1', expectedDirection: 'increase', expectedDeltaPct: 5 },
        before: { value: 0.58, sampleSize: 72 },
        measurement: { frozenSetName: 'r221-blind-set', frozenSetPath: frozenPath, frozenSetSha256: frozenSha, controlMode: 'before_after' },
        versions: { console: '0.1.72', profile: 'full' },
        rollback: 'Remove the hint and rerun the R221 blind set.',
      },
    }
    const badHash = await tools.get('continuous_improvement_experiment')!.handler({
      ...recordBase,
      options: { ...recordBase.options, measurement: { ...recordBase.options.measurement, frozenSetSha256: 'a'.repeat(64) } },
    })
    assert.equal(badHash.isError, true)
    assert.match(badHash.content[0]!.text!, /frozen set checksum mismatch/)
    const shortHash = await tools.get('continuous_improvement_experiment')!.handler({
      ...recordBase,
      options: { ...recordBase.options, measurement: { ...recordBase.options.measurement, frozenSetSha256: 'abc123' } },
    })
    assert.equal(shortHash.isError, true)

    // Record + read + verify persisted file.
    const recorded = parse(await tools.get('continuous_improvement_experiment')!.handler(recordBase))
    assert.equal(recorded.ok, true)
    const expA = recorded.experiment as ImprovementExperiment
    assert.equal(expA.measurement.frozenSetVerified, true)
    assert.equal(expA.decision.status, 'pending')
    assert.equal(expA.measurement.frozenSetSha256, frozenSha)
    const fetched = parse(await tools.get('continuous_improvement_experiment')!.handler({ action: 'get', id: expA.id }))
    assert.equal(fetched.experiment.id, expA.id)
    assert.equal(fetched.experiment.title, recordBase.title)
    const listed = parse(await tools.get('continuous_improvement_experiment')!.handler({ action: 'list', category: 'tool_search' }))
    assert.equal(listed.count, 1)

    // R239: frozenSetPath must stay inside workspaceDir by path segment, not by a string prefix.
    const boundaryStore = new ContinuousImprovementStore(join(dir, 'boundary', 'experiments.json'), { workspaceDir: join(dir, 'ws') })
    await boundaryStore.init()
    await mkdir(join(dir, 'ws'), { recursive: true })
    await mkdir(join(dir, 'ws2'), { recursive: true })
    await writeFile(join(dir, 'ws', 'frozen.txt'), 'inside\n', 'utf8')
    await writeFile(join(dir, 'ws2', 'frozen.txt'), 'sibling\n', 'utf8')
    const insideSha = createHash('sha256').update('inside\n').digest('hex')
    const siblingSha = createHash('sha256').update('sibling\n').digest('hex')
    const boundaryBase = {
      category: 'tool_search' as const,
      title: 'Boundary frozen set',
      description: 'Frozen set path must not escape the workspace through a sibling prefix.',
      hypothesis: { statement: 'Boundary check', metric: 'top1', expectedDirection: 'increase' as const },
      before: { value: 1 },
      measurement: { frozenSetName: 'boundary', controlMode: 'before_after' as const },
    }
    const insideRecord = await boundaryStore.record({
      ...boundaryBase,
      measurement: { ...boundaryBase.measurement, frozenSetPath: 'frozen.txt', frozenSetSha256: insideSha },
    })
    assert.equal(insideRecord.measurement.frozenSetVerified, true, 'a frozen set inside workspaceDir verifies')
    const siblingRecord = await boundaryStore.record({
      ...boundaryBase,
      measurement: { ...boundaryBase.measurement, frozenSetPath: '../ws2/frozen.txt', frozenSetSha256: siblingSha },
    })
    assert.equal(siblingRecord.measurement.frozenSetVerified, false, 'a sibling directory sharing the workspace prefix is outside workspaceDir')
    await writeFile(join(dir, 'outside-frozen.txt'), 'outside\n', 'utf8')
    await symlink(join(dir, 'outside-frozen.txt'), join(dir, 'ws', 'link.txt'))
    const outsideLinkSha = createHash('sha256').update('outside\n').digest('hex')
    const linkRecord = await boundaryStore.record({
      ...boundaryBase,
      title: 'Symlinked frozen set',
      measurement: { ...boundaryBase.measurement, frozenSetPath: 'link.txt', frozenSetSha256: outsideLinkSha },
    })
    assert.equal(linkRecord.measurement.frozenSetVerified, false, 'a workspace symlink pointing outside must not verify a frozen set')

    // 3. Decision rules: cannot decide before measure; non-improving cannot be adopted; revert needs rollback.
    const earlyDecide = await tools.get('continuous_improvement_experiment')!.handler({
      action: 'decide',
      id: expA.id,
      options: { decision: 'adopted' },
    })
    assert.equal(earlyDecide.isError, true)
    assert.match(earlyDecide.content[0]!.text!, /no after measurement yet/)

    const measured = parse(await tools.get('continuous_improvement_experiment')!.handler({
      action: 'measure',
      id: expA.id,
      options: { after: { value: 0.65, sampleSize: 72, notes: 'Rerun on the same frozen set' } },
    }))
    assert.equal(measured.experiment.result.delta, 0.07)
    assert.ok(Math.abs(measured.experiment.result.deltaPct - 12.069) < 0.01)
    assert.equal(measured.experiment.result.meetsHypothesis, true)
    assert.equal(measured.suggestedDecision, 'adopted')
    const adopted = parse(await tools.get('continuous_improvement_experiment')!.handler({
      action: 'decide',
      id: expA.id,
      options: { decision: 'adopted', reason: 'Hypothesis met on the frozen set' },
    }))
    assert.equal(adopted.experiment.decision.status, 'adopted')
    assert.equal(adopted.outcome.outcome, 'success')
    await outcomes.waitForPending()
    const outcomeAfterAdopt = await outcomes.all()
    assert.equal(outcomeAfterAdopt.records.length, 1)
    assert.equal(outcomeAfterAdopt.records[0]!.source, 'continuous_improvement')
    assert.equal(outcomeAfterAdopt.records[0]!.kind, 'experiment_adopted')
    assert.equal((outcomeAfterAdopt.records[0]!.evidence as any).experimentId, expA.id)
    const reDecide = await tools.get('continuous_improvement_experiment')!.handler({
      action: 'decide',
      id: expA.id,
      options: { decision: 'inconclusive', reason: 'second decision' },
    })
    assert.equal(reDecide.isError, true, 'a decided experiment cannot be decided again')
    assert.match(reDecide.content[0]!.text!, /already has decision adopted/)
    await outcomes.waitForPending()
    assert.equal((await outcomes.all()).records.length, 1, 'a refused second decision appends no outcome')

    // Non-improving experiment: adopted is refused, reverted without rollback is refused, reverted with rollback succeeds.
    const expB = parse(await tools.get('continuous_improvement_experiment')!.handler({
      ...recordBase,
      title: 'Non-improving cost change',
      category: 'cost',
      options: { ...recordBase.options, hypothesis: { statement: 'Token cost drops by at least 20%', metric: 'cost_tokens', unit: 'tokens', expectedDirection: 'decrease', expectedDeltaPct: 20 }, before: { value: 1000 } },
    })).experiment as ImprovementExperiment
    const measuredB = parse(await tools.get('continuous_improvement_experiment')!.handler({
      action: 'measure',
      id: expB.id,
      options: { after: { value: 950 } },
    }))
    assert.equal(measuredB.experiment.result.meetsHypothesis, false)
    assert.equal(measuredB.suggestedDecision, 'reverted')
    const badAdopt = await tools.get('continuous_improvement_experiment')!.handler({
      action: 'decide',
      id: expB.id,
      options: { decision: 'adopted' },
    })
    assert.equal(badAdopt.isError, true)
    assert.match(badAdopt.content[0]!.text!, /did not meet its hypothesis/)
    const badRevert = await tools.get('continuous_improvement_experiment')!.handler({
      action: 'decide',
      id: expB.id,
      options: { decision: 'reverted', rollback: 'no' },
    })
    assert.equal(badRevert.isError, true)
    assert.match(badRevert.content[0]!.text!, /rollback description/)
    const reverted = parse(await tools.get('continuous_improvement_experiment')!.handler({
      action: 'decide',
      id: expB.id,
      options: { decision: 'reverted', rollback: 'Restore the previous cost setting and rerun the frozen set.', rollbackApplied: true },
    }))
    assert.equal(reverted.experiment.decision.status, 'reverted')
    assert.equal(reverted.experiment.decision.rollbackApplied, true)
    assert.equal(reverted.outcome.outcome, 'failed')

    // 4. R225 context experiment with secondary metrics (tokens_pack, relevance_accuracy, task_success, cost).
    const contextExp = parse(await tools.get('continuous_improvement_experiment')!.handler({
      action: 'record',
      category: 'context',
      title: 'R225 context pack on blind set',
      description: 'Context pack experiment: tokens, relevance accuracy, task success and cost.',
      options: {
        hypothesis: { statement: 'Pack tokens drop by at least 25% with task success unchanged', metric: 'tokens_pack', unit: 'tokens', expectedDirection: 'decrease', expectedDeltaPct: 25 },
        before: { value: 12000 },
        measurement: { frozenSetName: 'r221-blind-set', frozenSetPath: frozenPath, frozenSetSha256: frozenSha, controlMode: 'before_after' },
        links: { hypothesisId: 'hyp_r225_context_pack', feedbackIds: ['fb_r225_1'] },
      },
    })).experiment as ImprovementExperiment
    parse(await tools.get('continuous_improvement_experiment')!.handler({
      action: 'measure',
      id: contextExp.id,
      options: {
        after: { value: 8000 },
        secondaryMetrics: [
          { metric: 'relevance_accuracy', before: 0.8, after: 0.82, higherIsBetter: true },
          { metric: 'task_success', before: 0.7, after: 0.7, higherIsBetter: true },
          { metric: 'cost', unit: 'usd', before: 0.4, after: 0.3, higherIsBetter: false },
        ],
      },
    }))
    const contextDecided = parse(await tools.get('continuous_improvement_experiment')!.handler({
      action: 'decide',
      id: contextExp.id,
      options: { decision: 'adopted', reason: 'Pack tokens -33%, task success unchanged' },
    }))
    assert.equal(contextDecided.experiment.decision.status, 'adopted')

    // 5. Cycle proposes 1-3 hypotheses from real data in the blocks.
    // Real outcome ledger records (one failure), feedback summary, journal record and trace counters drive it.
    await outcomes.append({ source: 'test_sample', kind: 'sample_run', outcome: 'failed' })
    // R225 context optimizer writes its feedback/outcome here; one failed run feeds the cycle.
    await outcomes.append({ source: 'context_optimizer', kind: 'context_pack_eval', outcome: 'failed' })
    await outcomes.waitForPending()
    feedbackSummary = { total: 3, last24h: 1, last7d: 2, byType: { bug: 1, wish: 1, other: 1 }, byTool: {}, latestAt: new Date().toISOString() }
    journalRecords = [{
      id: 'jour_r226_demo',
      skillSlug: 'demo-skill',
      title: 'Demo skill refactor',
      category: 'refactor',
      beforeAfterComparison: { costDeltaPct: 35, successRateDeltaPct: 0 },
    }]
    const cycle = parse(await tools.get('continuous_improvement_cycle')!.handler({ limit: 3 }))
    assert.ok(cycle.proposals.length >= 1 && cycle.proposals.length <= 3)
    assert.equal(cycle.dataSources.outcomes >= 3, true)
    assert.equal(cycle.dataSources.feedback, 3)
    assert.equal(cycle.dataSources.journalRecords, 1)
    const contextProposal = cycle.proposals.find((p: any) => p.category === 'context')
    assert.ok(contextProposal, 'context experiment is one proposed hypothesis')
    assert.deepEqual(contextProposal.expectedMetrics, ['tokens_pack', 'relevance_accuracy', 'task_success', 'cost'])
    assert.equal(contextProposal.measurement.frozenSetName, 'r221-blind-set')
    assert.equal(contextProposal.measurement.frozenSetSha256, DEFAULT_FROZEN_SET.sha256)
    for (const p of cycle.proposals) {
      assert.ok(p.hypothesis.statement.length > 10)
      assert.ok(p.hypothesis.expectedDirection === 'increase' || p.hypothesis.expectedDirection === 'decrease')
      assert.ok(typeof p.hypothesis.expectedDeltaPct === 'number' && p.hypothesis.expectedDeltaPct > 0)
      assert.equal(p.hypothesis.metric.includes('.'), false)
    }
    const cycleOne = parse(await tools.get('continuous_improvement_cycle')!.handler({ limit: 1 }))
    assert.equal(cycleOne.proposals.length, 1)
    const cycleFiltered = parse(await tools.get('continuous_improvement_cycle')!.handler({ category: 'context' }))
    assert.equal(cycleFiltered.proposals.every((p: any) => p.category === 'context'), true)
    assert.ok(cycleFiltered.proposals.length >= 1)

    // Pure builder: no tool id/name rule, deterministic order and top-3 cap.
    const pureInput = {
      generatedAt: '2026-12-18T00:00:00.000Z',
      outcomes: { runs: 10, green: 6, red: 4, unknown: 0, successRate: 0.6, bySource: [] },
      traces: { events: 20, errors: 3, calls: 20, errorRate: 0.15 },
      journal: [{ id: 'j1', skillSlug: 'demo', title: 'Demo', category: 'refactor', costDeltaPct: 40, successRateDeltaPct: -10 }],
      feedback: { total: 5, last7d: 3, byType: { bug: 2, other: 3 } },
      experiments: [],
      contextOutcomes: { records: 0, failed: 0 },
    }
    const pureA = buildCycleProposals(pureInput, 3)
    const pureB = buildCycleProposals(pureInput, 3)
    assert.deepEqual(pureA, pureB)
    assert.ok(pureA.deviations.length > 3, 'more deviations than the cap')
    assert.equal(pureA.proposals.length, 3)
    assert.equal(pureA.deviations[0]!.severity >= pureA.deviations[1]!.severity, true)
    assert.equal(JSON.stringify(pureA).includes('toolId'), false)
    const scopedToolSearch = buildCycleProposals(pureInput, 3, 'tool_search')
    assert.equal(scopedToolSearch.proposals.length, 1, 'category filter runs before the top-3 selection')
    assert.equal(scopedToolSearch.proposals[0]!.sourceDeviation, 'dev_trace_errors')
    assert.equal(scopedToolSearch.deviations.every((row) => row.category === 'tool_search'), true)

    // 6. KPI trend: current/previous/change/changePct/trend/improving for experiment metrics and outcomes.
    const baseExperiment = (id: string, patch: Partial<ImprovementExperiment>): ImprovementExperiment => ({
      version: 1,
      id,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      category: 'context',
      title: id,
      description: 'fixture',
      versions: { console: '0.1.72' },
      hypothesis: { statement: 'x', metric: 'tokens_pack', expectedDirection: 'decrease' },
      measurement: { frozenSetName: 'fixture', frozenSetSha256: 'a'.repeat(64), controlMode: 'before_after', frozenSetVerified: false },
      before: { value: 1000 },
      decision: { status: 'pending' },
      ...patch,
    }) as ImprovementExperiment
    const fixtures: ImprovementExperiment[] = [
      baseExperiment('ci_1', {
        createdAt: '2026-12-01T00:00:00.000Z',
        after: { value: 700 },
        result: { delta: -300, deltaPct: -30, meetsHypothesis: true, measuredAt: '2026-12-02T00:00:00.000Z' },
        decision: { status: 'adopted' },
        secondaryMetrics: [
          { metric: 'task_success', before: 0.7, after: 0.7, higherIsBetter: true },
          { metric: 'cost', before: 0.4, after: 0.3, higherIsBetter: false },
        ],
      }),
      baseExperiment('ci_2', {
        createdAt: '2026-12-03T00:00:00.000Z',
        before: { value: 700 },
        after: { value: 600 },
        result: { delta: -100, deltaPct: -14.2857, meetsHypothesis: true, measuredAt: '2026-12-04T00:00:00.000Z' },
        decision: { status: 'reverted' },
      }),
      baseExperiment('ci_3', {
        createdAt: '2026-12-05T00:00:00.000Z',
        before: { value: 900 },
        after: { value: 950 },
        result: { delta: 50, deltaPct: 5.5556, meetsHypothesis: false, measuredAt: '2026-12-06T00:00:00.000Z' },
        decision: { status: 'inconclusive' },
      }),
    ]
    const outcomeFixtures = [
      { at: '2026-12-01T00:00:00.000Z', outcome: 'success' },
      { at: '2026-12-02T00:00:00.000Z', outcome: 'success' },
      { at: '2026-12-03T00:00:00.000Z', outcome: 'success' },
      { at: '2026-12-04T00:00:00.000Z', outcome: 'failed' },
    ]
    const report = buildKpiReport(fixtures, outcomeFixtures, '2026-12-18T00:00:00.000Z')
    const tokensKpi = report.kpis.find((k) => k.id === 'tokens_pack')!
    assert.deepEqual(
      { current: tokensKpi.current, previous: tokensKpi.previous, change: tokensKpi.change, changePct: tokensKpi.changePct, trend: tokensKpi.trend, improving: tokensKpi.improving, higherIsBetter: tokensKpi.higherIsBetter },
      { current: 950, previous: 900, change: 50, changePct: 5.5556, trend: 'up', improving: false, higherIsBetter: false },
    )
    const taskKpi = report.kpis.find((k) => k.id === 'task_success')!
    assert.equal(taskKpi.trend, 'flat')
    assert.equal(taskKpi.improving, null)
    const costKpi = report.kpis.find((k) => k.id === 'cost')!
    assert.equal(costKpi.current, 0.3)
    assert.equal(costKpi.previous, 0.4)
    assert.equal(costKpi.trend, 'down')
    assert.equal(costKpi.improving, true, 'lower cost is an improvement')
    const outcomeKpi = report.kpis.find((k) => k.id === 'outcome_success_rate')!
    assert.equal(outcomeKpi.previous, 1)
    assert.equal(outcomeKpi.current, 0.5)
    assert.equal(outcomeKpi.change, -0.5)
    assert.equal(outcomeKpi.trend, 'down')
    assert.equal(outcomeKpi.improving, false)
    const revertKpi = report.kpis.find((k) => k.id === 'revert_rate')!
    assert.equal(revertKpi.trend, 'up')
    assert.equal(revertKpi.improving, false)
    assert.deepEqual(report.summary, { experiments: 3, adopted: 1, reverted: 1, inconclusive: 1, pending: 0, outcomeRuns: 4 })
    const markdown = renderContinuousImprovementReport(report)
    assert.match(markdown, /\| tokens_pack \| — \| 950 \| 900 \| 50 \| 5.5556% \| up \| no \| experiment ledger \|/)
    assert.match(markdown, /\| outcome_success_rate \| ratio \| 0\.5 \| 1 \| -0\.5 \| -50% \| down \| no \| outcome ledger \|/)
    const weirdReport = buildKpiReport(
      [baseExperiment('ci_weird', { hypothesis: { statement: 'x', metric: 'a|b\nc', expectedDirection: 'increase' } })],
      [],
      '2026-12-18T00:00:00.000Z',
    )
    const weirdMarkdown = renderContinuousImprovementReport(weirdReport)
    assert.match(weirdMarkdown, /\| a\\\|b c \|/, 'pipes and newlines in a metric are escaped in the Markdown table')

    // Tool report + save: JSON and Markdown files are written from the real ledger.
    const savedReply = await tools.get('continuous_improvement_report')!.handler({ format: 'both', save: true })
    const saved = parse(savedReply)
    assert.ok(saved.files && saved.files.json && saved.files.markdown, `save reply: ${JSON.stringify(savedReply)}`)
    const savedJson = JSON.parse(await readFile(saved.files.json, 'utf8'))
    assert.equal(savedJson.generatedAt, saved.generatedAt)
    const savedMd = await readFile(saved.files.markdown, 'utf8')
    assert.match(savedMd, /Continuous Improvement report/)
    assert.ok(saved.kpis.some((k: any) => k.id === 'tokens_pack' && k.trend === 'insufficient_data' || k.trend === 'down'))
    assert.equal(saved.summary.experiments, 3)
    const limited = parse(await tools.get('continuous_improvement_report')!.handler({ format: 'json', limit: 1 }))
    assert.equal(limited.summary.experiments, 1, 'limit caps the experiments included in the KPI calculation')
    assert.deepEqual(limited.kpis, limited.json.kpis, 'top-level kpis match the JSON report')
    assert.equal(limited.json.summary.experiments, 1)
    assert.equal(limited.json.kpis.some((k: any) => k.id === 'revert_rate'), false, 'one experiment cannot produce a revert_rate KPI')

    // 7. No secrets in stored experiment or report files.
    const secretRecord = parse(await tools.get('continuous_improvement_experiment')!.handler({
      ...recordBase,
      title: `Hint test with token ${RAW_SECRET}`,
      description: `Do not store ${RAW_SECRET} in the ledger`,
      options: {
        ...recordBase.options,
        before: { value: 1, notes: `token=${RAW_SECRET}` },
        rollback: `remove ${RAW_SECRET}`,
      },
    }))
    assert.ok(secretRecord.experiment.id)
    const rawFile = await readFile(store.filePath, 'utf8')
    assert.equal(rawFile.includes(RAW_SECRET), false, 'raw secret must not appear in the experiment ledger')
    assert.equal(rawFile.includes('[REDACTED'), true, 'secret marker is present')
    const savedJsonRaw = await readFile(saved.files.json, 'utf8')
    assert.equal(savedJsonRaw.includes(RAW_SECRET), false)
    assert.equal((await readFile(saved.files.markdown, 'utf8')).includes(RAW_SECRET), false)
    await rm(saved.files.json)
    await writeFile(join(dir, 'improvement', 'placeholder.txt'), 'ok')

    console.log('continuous-improvement.test.ts: ok (ledger, frozen set, cycle, adopt/revert, KPI trend, R225 context, redaction)')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error('continuous-improvement.test.ts: failed', error)
  process.exitCode = 1
})
