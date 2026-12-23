import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ResumableRunStore } from '../agent-env-mcp-server/src/lib/resumable-run.js'

const tempDir = await mkdtemp(join(tmpdir(), 'resumable-run-'))
try {
  const store = new ResumableRunStore(tempDir)

  // 1. Create a 5-domain run (repo, test, file, browser, service) with a cost budget.
  const run = await store.create({
    title: 'Release workflow',
    projectId: 'proj_demo',
    costBudgetMicroUsd: 1000,
    steps: [
      { id: 'repo', title: 'Inspect repo', domain: 'repo' },
      { id: 'test', title: 'Run unit tests', domain: 'test' },
      { id: 'file', title: 'Generate bundle', domain: 'file' },
      { id: 'browser', title: 'Smoke check UI', domain: 'browser' },
      { id: 'service', title: 'Verify health', domain: 'service' },
    ],
  })
  assert.equal(run.status, 'not_started')

  // 2. Checkpoint step 1 passed + idempotent duplicate attemptKey does NOT double-charge.
  const cp1 = await store.checkpointStep({
    runId: run.runId,
    stepId: 'repo',
    status: 'passed',
    evidence: 'HEAD verified',
    costDeltaMicroUsd: 200,
    attemptKey: 'repo-attempt-1',
  })
  assert.equal(cp1?.duplicateSkipped, false)
  assert.equal(cp1?.run.spentMicroUsd, 200)
  // Step 2 is still not_run, so overall status MUST be incomplete (NEVER completed!).
  assert.equal(cp1?.run.status, 'incomplete')

  const dup = await store.checkpointStep({
    runId: run.runId,
    stepId: 'repo',
    status: 'passed',
    costDeltaMicroUsd: 200,
    attemptKey: 'repo-attempt-1',
  })
  assert.equal(dup?.duplicateSkipped, true)
  assert.equal(dup?.run.spentMicroUsd, 200)

  // 3. Reload store (simulated restart) and resume — skips 'repo', points to 'test'.
  const reloaded = new ResumableRunStore(tempDir)
  const plan = await reloaded.getResumePlan(run.runId)
  assert.ok(plan)
  assert.equal(plan.canResume, true)
  assert.deepEqual(plan.completedStepIds, ['repo'])
  assert.equal(plan.nextStep?.id, 'test')
  assert.equal(plan.remainingBudgetMicroUsd, 800)

  // 4. Mark test failed -> status is 'failed' (distinct from 'not_run' / 'incomplete').
  const failCp = await reloaded.checkpointStep({
    runId: run.runId,
    stepId: 'test',
    status: 'failed',
    evidence: '1 test failed',
    costDeltaMicroUsd: 100,
  })
  assert.equal(failCp?.run.status, 'failed')
  const retryPlan = await reloaded.getResumePlan(run.runId)
  assert.equal(retryPlan?.nextStep?.id, 'test')

  // 5. Complete remaining steps within budget -> status becomes 'completed'.
  for (const id of ['test', 'file', 'browser', 'service']) {
    await reloaded.checkpointStep({
      runId: run.runId,
      stepId: id,
      status: 'passed',
      evidence: 'ok',
      costDeltaMicroUsd: 100,
    })
  }
  const donePlan = await reloaded.getResumePlan(run.runId)
  assert.equal(donePlan?.status, 'completed')
  assert.equal(donePlan?.canResume, false)
  assert.equal(donePlan?.reason, 'already_completed')

  // 6. Cost budget exceeded halts further resume.
  const overRun = await reloaded.create({
    title: 'Budget guard run',
    costBudgetMicroUsd: 100,
    steps: [
      { id: 's1', title: 'Step 1', domain: 'repo' },
      { id: 's2', title: 'Step 2', domain: 'test' },
    ],
  })
  const overCp = await reloaded.checkpointStep({
    runId: overRun.runId,
    stepId: 's1',
    status: 'running',
    costDeltaMicroUsd: 250,
  })
  assert.equal(overCp?.run.status, 'budget_exceeded')
  const overPlan = await reloaded.getResumePlan(overRun.runId)
  assert.equal(overPlan?.canResume, false)
  assert.equal(overPlan?.reason, 'cost_budget_exceeded')

  // 7. A skipped required step keeps the run incomplete and can be retried from the resume plan.
  const skipRun = await reloaded.create({
    title: 'Skip guard run',
    steps: [
      { id: 's1', title: 'Step 1', domain: 'repo' },
      { id: 's2', title: 'Step 2', domain: 'test' },
    ],
  })
  const skipCp = await reloaded.checkpointStep({ runId: skipRun.runId, stepId: 's1', status: 'skipped' })
  assert.notEqual(skipCp?.run.status, 'completed')
  const skipPlan = await reloaded.getResumePlan(skipRun.runId)
  assert.equal(skipPlan?.canResume, true)
  assert.equal(skipPlan?.nextStep?.id, 's1')
  assert.equal(skipPlan?.reason, 'resume_at_skipped')

  console.log('PASS resumable-run tests (idempotency, restart resume, not_run vs failed, budget guard, skipped retry)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
