import assert from 'node:assert/strict'

import {
  compareSkillVersions,
  computeSkillEffectiveness,
  filterOutcomesToOwnedSessions,
} from '../agent-env-mcp-server/src/lib/skill-effectiveness.js'

const now = Date.parse('2026-12-23T20:00:00.000Z')

// 1. Real-task effectiveness aggregation, window filtering, slug filter, confidence tiers.
const eff = computeSkillEffectiveness({
  days: 7,
  nowMs: now,
  outcomes: [
    {
      at: '2026-12-23T18:00:00.000Z',
      outcome: 'success',
      evidence: { skillSlug: 'pg-backup', skillVersion: 'v1' },
      durationMs: 1200,
      tokens: 400,
      costUsd: 0.004,
    },
    {
      at: '2026-12-23T17:00:00.000Z',
      outcome: 'failure',
      meta: { skillSlug: 'pg-backup', skillVersion: 'v1' },
      durationMs: 2400,
      tokens: 800,
      costUsd: 0.008,
    },
    {
      // Outside 7-day window -> must be excluded.
      at: '2026-12-01T00:00:00.000Z',
      outcome: 'success',
      meta: { skillSlug: 'pg-backup', skillVersion: 'v1' },
      durationMs: 100,
    },
  ],
  traces: [
    {
      ts: '2026-12-23T16:00:00.000Z',
      tool: 'skill_run',
      status: 'ok',
      durationMs: 1000,
      tokens: 300,
      args: JSON.stringify({ slug: 'pg-backup', version: 'v1' }),
    },
    {
      ts: '2026-12-23T15:00:00.000Z',
      tool: 'skill_run',
      status: 'ok',
      durationMs: 1100,
      tokens: 320,
      args: JSON.stringify({ slug: 'pg-backup', version: 'v1' }),
    },
    {
      ts: '2026-12-23T14:00:00.000Z',
      tool: 'skill_run',
      status: 'ok',
      durationMs: 1300,
      tokens: 350,
      args: JSON.stringify({ slug: 'pg-backup', version: 'v1' }),
    },
    {
      ts: '2026-12-23T14:00:00.000Z',
      tool: 'skill_run',
      status: 'ok',
      durationMs: 500,
      args: JSON.stringify({ slug: 'other-skill' }),
    },
  ],
})
assert.equal(eff.totalObservedRuns, 6)
const pg = eff.skills.find((s) => s.slug === 'pg-backup')
assert.ok(pg)
assert.equal(pg.sampleSize, 5)
assert.equal(pg.passed, 4)
assert.equal(pg.failed, 1)
assert.equal(pg.passRatePct, 80)
assert.equal(pg.confidence, 'low')
assert.equal(pg.totalCostMicroUsd, 12_000)

const filtered = computeSkillEffectiveness({
  days: 7,
  slugFilter: 'other-skill',
  nowMs: now,
  outcomes: [],
  traces: [
    {
      ts: '2026-12-23T14:00:00.000Z',
      tool: 'skill_run',
      status: 'ok',
      args: JSON.stringify({ slug: 'other-skill' }),
    },
  ],
})
assert.equal(filtered.skills.length, 1)
assert.equal(filtered.skills[0]?.confidence, 'insufficient')

// 2. Paired A/B promotion: 4 tasks, zero regressions, zero incidents -> promote.
const promote = compareSkillVersions({
  baselineVersion: 'v1',
  candidateVersion: 'v2',
  trials: [
    { taskId: 't1', runId: 'b1', version: 'v1', status: 'pass', durationMs: 1000, costMicroUsd: 100 },
    { taskId: 't2', runId: 'b2', version: 'v1', status: 'fail', durationMs: 1200, costMicroUsd: 120 },
    { taskId: 't3', runId: 'b3', version: 'v1', status: 'pass', durationMs: 900, costMicroUsd: 90 },
    { taskId: 't4', runId: 'b4', version: 'v1', status: 'fail', durationMs: 1100, costMicroUsd: 110 },
    { taskId: 't1', runId: 'c1', version: 'v2', status: 'pass', durationMs: 800, costMicroUsd: 80 },
    { taskId: 't2', runId: 'c2', version: 'v2', status: 'pass', durationMs: 900, costMicroUsd: 90 },
    { taskId: 't3', runId: 'c3', version: 'v2', status: 'pass', durationMs: 850, costMicroUsd: 85 },
    { taskId: 't4', runId: 'c4', version: 'v2', status: 'pass', durationMs: 950, costMicroUsd: 95 },
  ],
})
assert.equal(promote.ok, true)
if (promote.ok) {
  assert.equal(promote.recommendation, 'promote')
  assert.equal(promote.deltas.passRateDeltaPct, 50)
  assert.deepEqual(promote.improvedTasks, ['t2', 't4'])
  assert.deepEqual(promote.regressedTasks, [])
  assert.ok(promote.deltas.medianLatencyDeltaMs !== null && promote.deltas.medianLatencyDeltaMs < 0)
  assert.ok(promote.deltas.costDeltaMicroUsd < 0)
}

// 3. Reject duplicate runId.
const dup = compareSkillVersions({
  baselineVersion: 'v1',
  candidateVersion: 'v2',
  trials: [
    { taskId: 't1', runId: 'same', version: 'v1', status: 'pass' },
    { taskId: 't1', runId: 'same', version: 'v1', status: 'pass' },
    { taskId: 't1', runId: 'c1', version: 'v2', status: 'pass' },
  ],
})
assert.equal(dup.ok, false)
if (!dup.ok) assert.equal(dup.code, 'duplicate_run_id')

// 4. Reject unequal trial counts per task.
const unequal = compareSkillVersions({
  baselineVersion: 'v1',
  candidateVersion: 'v2',
  trials: [
    { taskId: 't1', runId: 'b1', version: 'v1', status: 'pass' },
    { taskId: 't1', runId: 'b2', version: 'v1', status: 'fail' },
    { taskId: 't1', runId: 'c1', version: 'v2', status: 'pass' },
  ],
})
assert.equal(unequal.ok, false)
if (!unequal.ok) assert.equal(unequal.code, 'unequal_trial_counts')

// 5. Reject unmatched task sets.
const unmatched = compareSkillVersions({
  baselineVersion: 'v1',
  candidateVersion: 'v2',
  trials: [
    { taskId: 't1', runId: 'b1', version: 'v1', status: 'pass' },
    { taskId: 't2', runId: 'c1', version: 'v2', status: 'pass' },
  ],
})
assert.equal(unmatched.ok, false)
if (!unmatched.ok) assert.equal(unmatched.code, 'unmatched_tasks')

// 6. Regression forces reject even when overall pass rate improves.
const regressed = compareSkillVersions({
  baselineVersion: 'v1',
  candidateVersion: 'v2',
  trials: [
    { taskId: 't1', runId: 'b1', version: 'v1', status: 'pass' },
    { taskId: 't2', runId: 'b2', version: 'v1', status: 'fail' },
    { taskId: 't3', runId: 'b3', version: 'v1', status: 'fail' },
    { taskId: 't1', runId: 'c1', version: 'v2', status: 'fail' },
    { taskId: 't2', runId: 'c2', version: 'v2', status: 'pass' },
    { taskId: 't3', runId: 'c3', version: 'v2', status: 'pass' },
  ],
})
assert.equal(regressed.ok, true)
if (regressed.ok) {
  assert.equal(regressed.recommendation, 'reject')
  assert.deepEqual(regressed.regressedTasks, ['t1'])
}

// 7. Fewer than 3 paired tasks -> hold.
const hold = compareSkillVersions({
  baselineVersion: 'v1',
  candidateVersion: 'v2',
  trials: [
    { taskId: 't1', runId: 'b1', version: 'v1', status: 'fail' },
    { taskId: 't1', runId: 'c1', version: 'v2', status: 'pass' },
  ],
})
assert.equal(hold.ok, true)
if (hold.ok) assert.equal(hold.recommendation, 'hold')

// 8. Outcome ledger scoping: a non-operator counts only outcomes of owned sessions; an operator sees all.
const scopedOutcomes = [
  { sessionId: 's-owned', outcome: 'success', meta: { skillSlug: 'pg-backup' } },
  { sessionId: 's-foreign', outcome: 'success', meta: { skillSlug: 'pg-backup' } },
  { outcome: 'success', meta: { skillSlug: 'pg-backup' } },
]
const ownedOnly = filterOutcomesToOwnedSessions(scopedOutcomes, new Set(['s-owned']), false)
assert.equal(ownedOnly.length, 1)
assert.equal(ownedOnly[0]!.sessionId, 's-owned')
assert.equal(filterOutcomesToOwnedSessions(scopedOutcomes, new Set(['s-owned']), true).length, 3)

console.log('PASS skill-effectiveness tests (aggregation, confidence, promote/hold/reject, duplicate/unequal/unmatched rejection)')
