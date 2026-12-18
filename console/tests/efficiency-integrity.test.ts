import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentEfficiencyHubStore } from '../agent-env-mcp-server/src/store/agent-efficiency-hub.js'

const home = await mkdtemp(join(tmpdir(), 'efficiency-integrity-'))
async function load() {
  const store = new AgentEfficiencyHubStore(home)
  await store.init()
  return store
}
try {
  const fresh = (await load()).getOverviewReport()
  assert.equal(fresh.summary.totalEfficiencyInvocations, 0)
  assert.equal(fresh.summary.totalTokensSavedByHub, 0)
  assert.equal(fresh.summary.averageGroundingScorePct, null)
  assert.equal(fresh.hypotheses.length, 0)
  const legacy: Record<string, number[]> = {
    fuzzy_ast_patch: [14, 34200, 11], symbol_skeleton_indexer: [29, 148500, 6],
    pre_exec_dry_run: [18, 21600, 9], hypothesis_ledger: [23, 31850, 15],
    budgeted_context_packer: [35, 89400, 8], anti_hallucination_grounding: [19, 15200, 12],
    adaptive_model_tier_router: [41, 64000, 5], malformed_json_auto_repair: [24, 28800, 24],
    resumable_checkpoint_cursor: [16, 42000, 10], idempotency_side_effect_guard: [27, 19500, 15],
  }
  await writeFile(join(home, 'agent-efficiency-hub.json'), JSON.stringify({
    hypotheses: [{ id: 'real', status: 'untested', hypothesisStatement: 'real observation' }],
    recentDryRuns: [{ id: 'dryrun_seed_01', createdAt: '2026-12-07T09:15:00.000Z' }],
    pillarStats: Object.fromEntries(Object.entries(legacy).map(([id, [usageCount, tokensSavedTotal, preventedFailuresTotal]]) =>
      [id, { usageCount, tokensSavedTotal, preventedFailuresTotal }])),
  }))
  const migrated = await load()
  const report = migrated.getOverviewReport()
  assert.equal(report.summary.totalEfficiencyInvocations, 1)
  assert.equal(report.summary.totalTokensSavedByHub, 850)
  assert.equal(report.summary.totalPreventedAgentFailures, 1)
  assert.equal(report.hypotheses[0]?.id, 'real')
  assert.equal(report.recentDryRuns.length, 0)
  await migrated.manageHypothesisLedger({ action: 'propose', hypothesisStatement: 'another observation' })
  const reloaded = (await load()).getOverviewReport()
  assert.equal(reloaded.summary.totalEfficiencyInvocations, 2)
  assert.equal(reloaded.hypotheses.length, 2)
  console.log('PASS empty efficiency metrics, legacy demo removal, real usage preserved after restart')
} finally {
  await rm(home, { recursive: true, force: true })
}
