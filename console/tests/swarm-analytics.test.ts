import { AgentHealthGuardianStore, DojoComparisonService } from '../agent-env-mcp-server/src/store/dojo-comparison-guardian.js'
import { buildAgentExecutiveSummary } from '../agent-env-mcp-server/src/store/dojo-templates-executive.js'
import { OptimizationJournalStore } from '../agent-env-mcp-server/src/store/optimization-journal.js'
import { EvalStore } from '../agent-env-mcp-server/src/store/evals.js'
import { SkillStore } from '../agent-env-mcp-server/src/store/skills.js'
import { RunStore } from '../agent-env-mcp-server/src/store/runs.js'
import { TeamSkillMatrixStore } from '../agent-env-mcp-server/src/store/team-skill-matrix.js'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentCoordinationAndEnvHubStore } from '../agent-env-mcp-server/src/store/agent-coordination-hub.js'

const home = await mkdtemp(join(tmpdir(), 'swarm-analytics-'))
try {
  const journalFile = join(home, 'executive-journal.json')
  const executiveDeps = {
    journal: new OptimizationJournalStore(journalFile),
    traces: { analyze: async () => ({ tools: [], duplicates: [] }) },
    teamSkillMatrix: { evaluateMatrix: async () => ({ summary: { teamCoveragePct: 0 }, knowledgeGaps: [] }) },
  } as unknown as Parameters<typeof buildAgentExecutiveSummary>[0]
  const empty = await buildAgentExecutiveSummary(executiveDeps)
  assert.deepEqual(empty.topEfficiencyWins, [])
  assert.deepEqual(empty.immediateSkillOpportunities, [])
  assert.ok(Object.values(empty.teamSummary).every(value => value === 0))
  const optimizations = Array.from({ length: 51 }, (_, index) => ({
    id: 'win-' + index, skillSlug: 'check', evidenceTraceIds: [],
    beforeAfterComparison: {
      costBeforeTokens: 100, costAfterTokens: 100 - index, costDeltaPct: -index,
      latencyBeforeMs: 100, latencyAfterMs: index, latencyDeltaPct: index - 100, successRateDeltaPct: 0,
    },
  }))
  await writeFile(journalFile, JSON.stringify({ version: 1, optimizations }))
  const executive = await buildAgentExecutiveSummary(executiveDeps)
  assert.equal(executive.teamSummary.totalOptimizationsRecorded, 51)
  assert.deepEqual(executive.topEfficiencyWins.map(w => w.tokenSavingsPct), [49, 48, 47])
  assert.equal(executive.teamSummary.estimatedTeamTokensSavedPer100Runs, 4800)
  console.log('PASS empty executive report, zero readiness, real totals and ranking over 50 recent records')

  const simulatedEntry = {
    ...optimizations[0], id: 'legacy-training', title: 'Auto-Assign Training: QA → Audit',
    category: 'tool_group_prune', diffMarkdown: '--- a/agent/qa/profile',
    beforeAfterComparison: {
      latencyBeforeMs: 4800, latencyAfterMs: 2650, latencyDeltaPct: -44.8,
      costBeforeTokens: 6200, costAfterTokens: 3400, costDeltaPct: -45.2, successRateDeltaPct: 20,
    },
  }
  const estimate = { ...optimizations[1], id: 'estimate', metricSource: 'estimate' }
  const history = JSON.stringify({ version: 1, optimizations: [simulatedEntry, estimate] })
  await writeFile(journalFile, history)
  const journal = executiveDeps.journal
  assert.deepEqual((await journal.list()).map(r => r.metricSource), ['simulation', 'estimate'])
  assert.equal((await journal.get('legacy-training'))?.metricSource, 'simulation')
  assert.deepEqual((await buildAgentExecutiveSummary(executiveDeps)).topEfficiencyWins, [])
  assert.equal(await readFile(journalFile, 'utf8'), history)
  const similar = { ...simulatedEntry, id: 'real', diffMarkdown: '--- a/measured' }
  await writeFile(journalFile, JSON.stringify({ version: 1, optimizations: [simulatedEntry, estimate, similar] }))
  assert.deepEqual((await journal.list({ recordedOnly: true, limit: 1 })).map(r => r.id), ['real'])
  assert.deepEqual((await journal.executiveWindow()).recent.map(r => r.id), ['real'])
  console.log('PASS historical training and estimates stay visible but cannot displace recorded comparisons')

  const guardian = new AgentHealthGuardianStore(join(home, 'guardian'))
  const guardianRuns = new RunStore(join(home, 'guardian-runs.json'))
  await guardian.init()
  await guardianRuns.init()
  const guardianFile = join(home, 'guardian', 'agent-health-guardian.json')
  async function checkUnchangedScan() {
    await utimes(guardianFile, 1000000000, 1000000000)
    const before = await stat(guardianFile)
    await guardian.scanRunsForStuckProcesses(guardianRuns, undefined, { autoTriggerResetAndRetry: false })
    const after = await stat(guardianFile)
    assert.equal(after.mtimeMs, before.mtimeMs, 'an unchanged Guardian scan must not rewrite persisted state')
  }
  await checkUnchangedScan()
  const simulatedLoop = await guardian.simulateStuckAgentProcess(guardianRuns)
  assert.equal(simulatedLoop.scanResult.activeStuckCount, 1)
  await guardianRuns.transition(simulatedLoop.stuckRun.id, 'failed')
  const historyOnly = await guardian.scanRunsForStuckProcesses(guardianRuns, undefined, { autoTriggerResetAndRetry: false })
  assert.equal(historyOnly.activeStuckCount, 0)
  assert.equal(historyOnly.incidents[0]?.runStatus, 'failed')
  const historyRetry = await guardian.scanRunsForStuckProcesses(guardianRuns, undefined, { autoTriggerResetAndRetry: true })
  assert.equal(historyRetry.autoRetriedResults.length, 0, 'a historical failed incident requires manual recovery')
  const nextLoop = await guardian.simulateStuckAgentProcess(guardianRuns)
  assert.equal(nextLoop.scanResult.activeStuckCount, 1)
  assert.deepEqual(nextLoop.scanResult.activeIncidentIds,
    nextLoop.scanResult.incidents.filter(i => i.runId === nextLoop.stuckRun.id).map(i => i.id))
  // Same run, new failure after recovery. Keep the incident identity, but
  // report the current tool, count and error code instead of the previous loop.
  await guardianRuns.appendStep(nextLoop.stuckRun.id, {
    kind: 'tool_result', title: 'Read complete', tool: 'workspace_read_file',
  })
  for (let i = 0; i < 2; i++) {
    await guardianRuns.appendStep(nextLoop.stuckRun.id, {
      kind: 'error', tool: 'env_check', title: 'Check failed',
      outputExcerpt: JSON.stringify({ error: { code: 'ENV_UNAVAILABLE', message: 'detail' } }, null, 2),
    })
  }
  const updatedScan = await guardian.scanRunsForStuckProcesses(guardianRuns, undefined, { autoTriggerResetAndRetry: false })
  assert.deepEqual(updatedScan.activeIncidentIds, nextLoop.scanResult.activeIncidentIds)
  const incident = updatedScan.incidents.find(i => i.id === updatedScan.activeIncidentIds[0])!
  assert.equal(incident.affectedTool, 'env_check')
  assert.equal(incident.patternKind, 'repeating_tool_error')
  assert.equal(incident.errorSignature, 'env_check :: ENV_UNAVAILABLE')
  await checkUnchangedScan()
  assert.equal(incident.repeatingErrorCount, 2)
  assert.equal(incident.errorExcerpts.length, 2)
  assert.ok(incident.updatedPromptParameters.updatedPrompt.includes(incident.errorSignature))
  const healthy = {
    ...nextLoop.stuckRun, id: 'healthy-check', steps: [1, 2].map(index => ({
      index, kind: 'tool_result', title: 'Result', tool: 'env_check',
      outputExcerpt: '{\n  "errors": 0, "timeout": 5000, "error": null\n}',
    })),
  }
  const comparison = new DojoComparisonService()
  const check = { ...healthy, status: 'succeeded', tokensUsed: 7, stepsUsed: 1, errorReason: null, steps: [
    { index: 1, kind: 'tool_call', tool: 'env_check', title: 'Check error logs' },
    { ...healthy.steps[0], index: 2, outputExcerpt: '{"errors":0,"timeout":5000,"example":"ERROR ENOENT"}' },
  ] }
  const interrupted = { ...check, id: 'interrupted', status: 'failed', steps: [
    { index: 1, kind: 'error', tool: 'sandbox_list', title: 'Unavailable', outputExcerpt: 'Offline' },
  ] }
  const queued = { ...check, id: 'waiting', status: 'queued', tokensUsed: 0, stepsUsed: 0, startedAt: null, finishedAt: null, steps: [] }
  await writeFile(join(home, 'guardian-runs.json'), JSON.stringify({ version: 1, runs: [check, interrupted, queued] }))
  const diagnosticReport = await comparison.compareRuns(guardianRuns, undefined, { runAId: check.id, runBId: interrupted.id })
  assert.equal(diagnosticReport.runA.id, check.id)
  assert.equal(diagnosticReport.runA.errorStepCount, 0)
  assert.equal(diagnosticReport.runA.tokensUsed, 7)
  assert.equal(diagnosticReport.runA.toolCallCount, 1)
  assert.equal(diagnosticReport.runA.toolBreakdown[0]?.calls, 1)
  assert.equal(diagnosticReport.runA.stepsUsed, 1)
  assert.equal(diagnosticReport.runA.toolBreakdown[0]?.errors, 0)
  assert.equal(diagnosticReport.runB.errorStepCount, 1)
  const overlay = diagnosticReport.deltas.diffHighlightOverlay
  assert.equal(overlay.rootCauseCategory, 'unknown')
  for (const artifact of overlay.diffArtifacts) {
    assert.doesNotMatch(artifact.rawA, /FAILED:|THROW:|"hasUnresolvedError": true/)
    assert.equal(artifact.impactOnOutcome, 'neutral')
  }
  const queuedReport = await comparison.compareRuns(guardianRuns, undefined, { runAId: interrupted.id, runBId: queued.id })
  assert.equal(queuedReport.runB.tokensUsed, 0)
  assert.equal(queuedReport.runB.totalLatencyMs, 0)
  assert.equal(queuedReport.runB.stepsUsed, 0)
  assert.equal(queuedReport.deltas.winnerRunId, '')
  assert.equal(queuedReport.deltas.winnerLabel, 'Not ranked')
  assert.equal(queuedReport.deltas.regressionAnalysis.hasPerformanceRegression, false)
  assert.ok(queuedReport.deltas.metricComparisons.every(m => m.betterRun === 'tie'))
  const baselineA = 'run_hist_baseline_v1_unoptimized'
  const baselineB = 'run_hist_baseline_v2_optimized'
  const mixed = await comparison.compareRuns(guardianRuns, undefined, { runAId: check.id, runBId: baselineA })
  assert.equal(mixed.deltas.winnerRunId, '')
  const baselines = await comparison.compareRuns(guardianRuns, undefined, { runAId: baselineA, runBId: baselineB })
  assert.equal(baselines.deltas.winnerRunId, baselineB)
  assert.equal(baselines.deltas.regressionAnalysis.hasPerformanceRegression, false)
  assert.ok(baselines.deltas.memoryGraphMutations.runAMutations.totalMutationCount > 0)
  assert.ok(baselines.deltas.memoryGraphMutations.runBMutations.totalMutationCount > 0)
  const pendingOverlay = queuedReport.deltas.diffHighlightOverlay
  assert.match(pendingOverlay.failureVsSuccessVerdict, /queued/)
  assert.doesNotMatch(pendingOverlay.failureVsSuccessVerdict, /succeeded|workspace_read_file/i)
  assert.doesNotMatch(pendingOverlay.diffArtifacts.find(a => a.category === 'code_payload')!.rawB, /succeeded/)
  console.log('PASS Dojo uses recorded outcomes for diagnostics, failures and unfinished runs')
  assert.equal(overlay.modifiedKeysCount, 0)
  assert.equal(diagnosticReport.deltas.memoryGraphMutations.runAMutations.totalMutationCount, 0)
  const writes = { ...check, id: 'writes', steps: [
    { index: 1, kind: 'tool_call', tool: 'memory_get', argsSummary: '{"key":"read-only"}' },
    { index: 2, kind: 'tool_result', tool: 'memory_get' },
    { index: 3, kind: 'tool_call', tool: 'memory_set', argsSummary: '{"key":"failed"}' },
    { index: 4, kind: 'error', tool: 'memory_set', title: 'Denied' },
    { index: 5, kind: 'tool_call', tool: 'memory_set', argsSummary: '{"key":"saved","value":"truncated' },
    { index: 6, kind: 'tool_result', tool: 'memory_set' },
    { index: 7, kind: 'tool_call', tool: 'graph_link', argsSummary: '{"toId":"linked"}' },
    { index: 8, kind: 'tool_result', tool: 'graph_link' },
    { index: 9, kind: 'tool_call', tool: 'memory_set', argsSummary: '{"key":"unfinished"}' },
  ] }
  await writeFile(join(home, 'guardian-runs.json'), JSON.stringify({ version: 1, runs: [check, writes] }))
  const changes = await comparison.compareRuns(guardianRuns, undefined, { runAId: check.id, runBId: writes.id })
  const snapshot = changes.deltas.memoryGraphMutations.runBMutations
  assert.deepEqual(snapshot.memoryKeysMutated, ['saved'])
  assert.deepEqual(snapshot.graphNodesMutated, ['linked'])
  assert.equal(snapshot.totalMutationCount, 2)
  assert.equal(changes.deltas.diffHighlightOverlay.modifiedKeysCount, 2)
  console.log('PASS Dojo counts completed writes without synthetic checkpoints, reads or failed calls')
  const diagnostics = { ...healthy, id: 'step-limit', status: 'failed', steps: [
    { kind: 'tool_call', tool: 'sandbox_list', title: 'List' },
    { kind: 'tool_result', tool: 'sandbox_list', outputExcerpt: '{"timeout":5000}' },
    { kind: 'tool_call', tool: 'env_check', title: 'Check' },
    { kind: 'tool_result', tool: 'env_check', outputExcerpt: '{\n  "error":null\n}' },
    { kind: 'system', title: 'Step limit reached' },
  ] }
  const separated = { ...healthy, id: 'separated', steps: [
    { kind: 'error', title: 'Read failed', tool: 'workspace_read_file' },
    { kind: 'tool_result', title: 'Check passed', tool: 'env_check' },
    { kind: 'error', title: 'List failed', tool: 'sandbox_list' },
  ] }
  const recovered = { ...nextLoop.stuckRun, id: 'recovered-check', steps: [
    ...nextLoop.stuckRun.steps, { kind: 'tool_result', tool: 'workspace_read_file', title: 'Read complete' },
  ] }
  await writeFile(join(home, 'guardian-runs.json'), JSON.stringify({ version: 1, runs: [healthy, recovered, diagnostics, separated] }))
  const healthyScan = await guardian.scanRunsForStuckProcesses(guardianRuns, undefined, { autoTriggerResetAndRetry: false })
  assert.equal(healthyScan.activeStuckCount, 0, 'successful JSON and resolved error sequences cannot trigger an alert')
  assert.equal(healthyScan.newlyDetectedIncidents.length, 0)
  const recent = Array.from({ length: 205 }, (_, i) => ({
    ...nextLoop.stuckRun, id: 'later-' + i, status: 'succeeded', steps: [],
    createdAt: new Date(Date.parse(nextLoop.stuckRun.createdAt) + i + 1).toISOString(),
  }))
  await writeFile(join(home, 'guardian-runs.json'), JSON.stringify({ version: 1, runs: [nextLoop.stuckRun, ...recent] }))
  // Selection is independent of the recent list, even beyond the 200-row API ceiling.
  const selected = await comparison.compareRuns(guardianRuns, undefined, {
    runAId: nextLoop.stuckRun.id, runBId: 'later-0',
  })
  assert.equal(selected.runA.id, nextLoop.stuckRun.id)
  assert.equal(selected.runB.id, 'later-0')
  assert.ok(selected.availableRuns.some(r => r.id === 'later-0'))
  assert.ok(selected.availableRuns.length <= 104)
  const onlyB = await comparison.compareRuns(guardianRuns, undefined, { runBId: 'later-204' })
  assert.equal(onlyB.runB.id, 'later-204')
  assert.notEqual(onlyB.runA.id, onlyB.runB.id)
  for (const input of [{ runAId: 'evicted' }, { runBId: 'evicted' }]) {
    await assert.rejects(comparison.compareRuns(guardianRuns, undefined, input), /run not found/i)
  }
  console.log('PASS Dojo honors retained IDs and never substitutes another run for a missing selection')
  const olderLoop = await guardian.scanRunsForStuckProcesses(guardianRuns, undefined, { autoTriggerResetAndRetry: false })
  assert.deepEqual(olderLoop.activeIncidentIds, nextLoop.scanResult.activeIncidentIds, 'older running processes stay visible')
  const retry = await guardian.scanRunsForStuckProcesses(guardianRuns, undefined, { autoTriggerResetAndRetry: true })
  assert.deepEqual(retry.autoRetriedResults.map(r => r.incident.runId), [nextLoop.stuckRun.id])
  const retried = retry.autoRetriedResults[0]!.incident
  const cascade = { ...healthy, id: 'cascade', steps: [
    { kind: 'error', tool: 'env_check', title: 'Cannot check environment' },
    { kind: 'tool_call', tool: 'sandbox_list', title: 'List' },
    { kind: 'error', tool: 'sandbox_list', title: 'List failed', outputExcerpt: '{\n  "code":' },
  ] }
  await writeFile(join(home, 'guardian-runs.json'), JSON.stringify({ version: 1, runs: [
    cascade, { ...cascade, id: retried.runId, status: 'cancelled' },
  ] }))
  const rescan = await guardian.scanRunsForStuckProcesses(guardianRuns, undefined, { autoTriggerResetAndRetry: false })
  const live = rescan.incidents.find(i => i.runId === cascade.id)!
  assert.equal(live.patternKind, 'consecutive_error_loop')
  assert.equal(live.errorSignature, 'sandbox_list :: List failed')
  assert.deepEqual(rescan.incidents.find(i => i.id === retried.id), retried, 'retry evidence stays frozen')
  class ChangingRuns extends RunStore {
    override async listForGuardian() {
      const snapshot = await super.listForGuardian()
      await this.appendStep(cascade.id, { kind: 'tool_result', title: 'Result', tool: 'sandbox_list' })
      for (let i = 0; i < 2; i++) {
        await this.appendStep(cascade.id, { kind: 'error', tool: 'memory_get', title: 'Read failed' })
      }
      return snapshot
    }
  }
  const changing = new ChangingRuns(join(home, 'guardian-runs.json'))
  const stale = await guardian.scanRunsForStuckProcesses(changing, undefined, { autoTriggerResetAndRetry: true })
  assert.equal(stale.autoRetriedResults.length, 0, 'a stale prompt cannot restart a changed run')
  assert.equal((await changing.get(cascade.id))?.status, 'running')
  const refreshed = await guardian.scanRunsForStuckProcesses(changing, undefined, { autoTriggerResetAndRetry: false })
  assert.equal(refreshed.incidents.find(i => i.id === live.id)?.affectedTool, 'memory_get')
  console.log('PASS Guardian retains failed incidents and alerts only for a currently repeating run')

  // Two clients can submit the same repair through the run and incident routes.
  const secondGuardian = new AgentHealthGuardianStore(join(home, 'guardian'))
  const concurrent = await guardian.simulateStuckAgentProcess(guardianRuns)
  const runId = concurrent.stuckRun.id
  const incidentId = concurrent.scanResult.incidents.find(i => i.runId === runId)!.id
  await guardianRuns.transition(runId, 'failed')
  let launches = 0
  const startRunHook = async () => {
    launches++
    await new Promise(resolve => setTimeout(resolve, 50))
    return (await guardianRuns.create({ sessionId: 'repair', title: 'Retry', prompt: 'Check' })).run
  }
  const [first, duplicate] = await Promise.all([
    guardian.triggerResetAndRetry(guardianRuns, { runId, startRunHook }),
    secondGuardian.triggerResetAndRetry(guardianRuns, { incidentId, startRunHook }),
  ])
  assert.equal(launches, 1, 'a concurrent request must not relaunch the repair')
  assert.equal(duplicate.retryRun.id, first.retryRun.id)
  assert.equal(duplicate.incident.retryAttempt, 1)
  await guardianRuns.transition(first.retryRun.id, 'failed')
  const second = await guardian.triggerResetAndRetry(guardianRuns, { incidentId, startRunHook })
  assert.equal(second.incident.retryAttempt, 2)
  assert.equal(launches, 2)
  const removed = JSON.parse(await readFile(join(home, 'guardian-runs.json'), 'utf8'))
  removed.runs = removed.runs.filter((run: { id: string }) => run.id !== second.retryRun.id)
  await writeFile(join(home, 'guardian-runs.json'), JSON.stringify(removed))
  await assert.rejects(guardian.triggerResetAndRetry(guardianRuns, { incidentId, startRunHook }), /retry limit/i)
  assert.equal(launches, 2, 'removing an old retry cannot replenish the attempt budget')
  await assert.rejects(guardian.triggerResetAndRetry(guardianRuns, {
    incidentId, runId: 'another-run', startRunHook,
  }), /matching Health Guardian incident/)
  const auto = await guardian.simulateStuckAgentProcess(guardianRuns)
  const scans = await Promise.all([guardian, secondGuardian].map(client =>
    client.scanRunsForStuckProcesses(guardianRuns, undefined, { autoTriggerResetAndRetry: true, startRunHook })))
  const repaired = scans.flatMap(scan => scan.autoRetriedResults.map(r => r.incident.runId))
  assert.deepEqual(repaired.sort(), [auto.stuckRun.id, cascade.id].sort())
  assert.equal(launches, 4, 'two scans launch one repair per active run')
  console.log('PASS Guardian serializes competing repairs and retains the retry limit after eviction')

  // Eligibility for recovery must come from the retained repair run, not a launch.
  const metricsRuns = new RunStore(join(home, 'metrics-runs.json'))
  const metrics = new AgentHealthGuardianStore(join(home, 'metrics'), metricsRuns)
  const initial = await metrics.getRecoveryLogsAndEfficacy()
  assert.deepEqual(initial.recoveryCycles, [])
  assert.deepEqual(initial.aggregatedLogs, [])
  assert.equal(initial.overallRecoveryEfficacyScore, null)
  const { run: measuredRun } = await metricsRuns.create({
    sessionId: 'measured-session', title: 'Checks', prompt: 'Check', model: 'test-model', skillSlug: 'test-skill',
  })
  await metricsRuns.transition(measuredRun.id, 'running')
  for (let i = 0; i < 2; i++) await metricsRuns.appendStep(measuredRun.id, { kind: 'error', tool: 'env_check', title: 'Unavailable' })
  await metrics.scanRunsForStuckProcesses(metricsRuns, undefined, { autoTriggerResetAndRetry: false })
  const repair = await metrics.triggerResetAndRetry(metricsRuns, { runId: measuredRun.id })
  const pending = repair.recoveryAnalytics
  assert.equal(pending.totalRetryEvents, 1)
  assert.equal(pending.totalAutoResetEvents, 0)
  assert.equal(pending.recoveryCycles[0]?.cycleStatus, 'in_recovery')
  assert.equal(pending.successfulRecoveryRatePct, null)
  assert.equal(pending.timedRecoveryCount, 0)
  assert.equal(pending.tokenSavingsMeasured, false)
  assert.equal(pending.aggregatedLogs.some(log => log.recoverySucceeded), false)
  const legacyFile = join(home, 'metrics', 'agent-health-guardian.json')
  const legacyState = JSON.parse(await readFile(legacyFile, 'utf8'))
  const launch = legacyState.recoveryLogs.find((e: { eventType: string }) => e.eventType === 'retry_launched')
  Object.assign(launch, { eventType: 'recovery_verified', recoverySucceeded: true, durationToRecoverMs: 1180 })
  legacyState.recoveryLogs.push({ ...launch, incidentId: 'guardian_inc_hist_sec_audit_01' })
  await writeFile(legacyFile, JSON.stringify(legacyState))
  const migrated = await metrics.getRecoveryLogsAndEfficacy()
  assert.equal(migrated.aggregatedLogs.some(e => e.incidentId === 'guardian_inc_hist_sec_audit_01'), false)
  assert.equal(migrated.aggregatedLogs.some(e => e.recoverySucceeded), false)
  assert.equal(migrated.totalRetryEvents, 1)
  assert.equal(migrated.recoveryCycles[0]?.cycleStatus, 'in_recovery')
  await metricsRuns.transition(repair.retryRun.id, 'failed')
  const failed = await metrics.getRecoveryLogsAndEfficacy()
  assert.equal(failed.successfulRecoveryRatePct, 0)
  assert.equal(failed.recoveryCycles[0]?.stages[3]?.status, 'failed')
  assert.equal(failed.timedRecoveryCount, 0)
  const again = await metrics.triggerResetAndRetry(metricsRuns, { incidentId: repair.incident.id })
  await metricsRuns.transition(again.retryRun.id, 'running')
  const finished = await metricsRuns.transition(again.retryRun.id, 'succeeded')
  const verified = await metrics.getRecoveryLogsAndEfficacy({ eventType: 'recovery_verified' })
  assert.equal(verified.totalRetryEvents, 2)
  assert.equal(verified.successfulRecoveryRatePct, 100)
  assert.equal(verified.avgTimeToRecoverMs, Date.parse(finished.finishedAt!) - Date.parse(repair.incident.detectedAt))
  assert.equal(verified.aggregatedLogs.length, 1)
  assert.equal(verified.aggregatedLogs[0]?.retryRunId, finished.id)
  assert.equal(verified.aggregatedLogs[0]?.recoverySucceeded, true)
  const demo = await metrics.simulateStuckAgentProcess(metricsRuns)
  const demoRetry = await metrics.triggerResetAndRetry(metricsRuns, { runId: demo.stuckRun.id })
  await metricsRuns.transition(demoRetry.retryRun.id, 'failed')
  const withDemo = await metrics.getRecoveryLogsAndEfficacy()
  assert.equal(withDemo.recoveryCycles.filter(c => c.simulated).length, 1)
  assert.equal(withDemo.totalRetryEvents, 2)
  assert.equal(withDemo.successfulRecoveryRatePct, 100)
  assert.equal(withDemo.configEfficacyScores[0]?.model, 'test-model')
  await writeFile(join(home, 'metrics-runs.json'), JSON.stringify({ version: 1, runs: [] }))
  const evicted = await metrics.getRecoveryLogsAndEfficacy()
  assert.equal(evicted.successfulRecoveryRatePct, null)
  assert.equal(evicted.recoveryCycles.find(c => !c.simulated)?.cycleStatus, 'unknown')
  assert.equal(evicted.aggregatedLogs.some(e => e.recoverySucceeded), false)
  console.log('PASS Guardian distinguishes launch, failed retry and verified recovery')

  const runsFile = join(home, 'runs.json')
  const runs = new RunStore(runsFile)
  const simulated = {
    id: 'legacy', sessionId: 'ses_swarm_project_agent', title: '[Autonomous Swarm Wave #1] worker',
    finalOutput: 'Autonomiczny artefakt Wave #1 (worker)', skillSlug: 'audit-test', status: 'succeeded',
    steps: [{ tool: 'orchestrator_sync' }, { tool: 'orchestrator_checkpoint_workstream' }],
    createdAt: '2026-01-03T00:00:00Z', accountingAgentId: 'worker', tokenId: 'owner',
  }
  const real = { ...simulated, id: 'real', finalOutput: 'checked', createdAt: '2026-01-02T00:00:00Z' }
  const unknown = { ...real, id: 'unknown', accountingAgentId: undefined, tokenId: 'other', createdAt: '2026-01-01T00:00:00Z' }
  await writeFile(runsFile, JSON.stringify({ version: 1, runs: [simulated, real, unknown] }))
  assert.deepEqual((await runs.list(1)).map(r => r.id), ['real'])
  assert.deepEqual((await runs.list(10, { ownerId: 'owner' }, 'history')).map(r => r.id), ['legacy', 'real'])
  assert.equal(await runs.get('legacy', { ownerId: 'other' }), null)
  assert.equal((await runs.listForActivity()).records.length, 3)
  const matrix = new TeamSkillMatrixStore(join(home, 'matrix.json'))
  const matrixDeps = {
    runs, skills: { list: async () => [] },
    orchestrator: { listProjects: async () => [{ workstreams: [{
      id: 'assigned', agentId: 'worker', agentName: 'Worker', allowedToolGroups: [],
      skillSlug: 'assigned-only', lastRunId: 'real', role: 'test',
    }] }] },
  } as unknown as Parameters<typeof matrix.evaluateMatrix>[0]
  for (let read = 0; read < 2; read++) {
    const report = await matrix.evaluateMatrix(matrixDeps)
    const worker = report.agents.find(a => a.agentId === 'worker')!
    assert.deepEqual(worker.recentSuccessfulRuns, { 'audit-test': 1 })
    assert.deepEqual(worker.skillProficiencies, {})
    assert.ok(report.agents.every(a => !a.skillProficiencies['audit-test']))
    assert.ok(report.agents.filter(a => a.agentId !== 'worker').every(a => !a.recentSuccessfulRuns?.['audit-test']))
  }
  console.log('PASS legacy history, owner isolation, measured pagination and skill attribution')

  const skills = new SkillStore(join(home, 'skills'))
  const evals = new EvalStore(join(home, 'evals.json'))
  const trainingRuns = new RunStore(join(home, 'training-runs.json'), async run => { assert.ok(run.accountingAgentId) })
  const trainingDeps = { skills, evals, runs: trainingRuns }
  const assignment = { agentId: 'worker', skillSlug: 'training-demo', targetProficiencyScore: 98 }
  const assigned = await matrix.autoAssignTraining(assignment, trainingDeps)
  assert.equal(assigned.training.status, 'in_progress')
  assert.deepEqual(assigned.training.addedToolGroups, [])
  assert.equal(assigned.training.newScore, 0)
  assert.equal(assigned.training.trainingCheckpointId, null)
  assert.equal((await matrix.autoAssignTraining(assignment, trainingDeps)).training.id, assigned.training.id)
  await assert.rejects(matrix.autoAssignTraining({ ...assignment, requirementId: 'missing' }, trainingDeps))
  const version = assigned.training.assignedVersion!
  async function evaluate(agentId: string, skillVersion: string, passed: boolean, empty = false, trainingAssignmentId = assigned.training.id) {
    const { run } = await trainingRuns.create({
      sessionId: 'training', title: 'Evidence', prompt: 'Check output', accountingAgentId: agentId,
      skillSlug: assignment.skillSlug, skillVersion, evalSuiteId: 'suite', trainingAssignmentId,
    })
    await trainingRuns.transition(run.id, 'running')
    await trainingRuns.transition(run.id, 'succeeded')
    return evals.recordResult({
      runId: run.id, sessionId: run.sessionId, skillVersion, skillSlug: assignment.skillSlug,
      suiteId: 'suite', suiteName: 'Check output', passed, totalAssertions: empty ? 0 : 1,
      passedAssertions: passed && !empty ? 1 : 0, tokensUsed: 0, durationMs: 1, stepsUsed: 1,
      assertionOutcomes: empty ? [] : [{ assertionId: 'a', kind: 'output_contains', description: 'Check', passed, evidence: 'test' }],
    })
  }
  await evaluate('worker', version, true, false, 'another-assignment')
  await evaluate('another', version, true)
  await evaluate('worker', 'wrong-version', true)
  await evaluate('worker', version, false)
  await evaluate('worker', version, true, true)
  const waiting = await matrix.evaluateMatrix(trainingDeps)
  assert.equal(waiting.summary.completedTrainingsCount, 0)
  assert.equal(waiting.recentTrainings[0]!.status, 'in_progress')
  const proof = await evaluate('worker', version, true)
  for (let read = 0; read < 2; read++) {
    const verified = await matrix.evaluateMatrix(trainingDeps)
    assert.equal(verified.summary.completedTrainingsCount, 1)
    assert.equal(verified.recentTrainings[0]!.evaluationId, proof.id)
    assert.equal(verified.recentTrainings[0]!.dojoRunId, proof.runId)
    const agent = verified.agents.find(a => a.agentId === 'worker')!
    assert.deepEqual(agent.primaryToolGroups, assigned.agent.primaryToolGroups)
    assert.equal(agent.skillProficiencies[assignment.skillSlug]?.verifiedRunsCount, 1)
    assert.equal(agent.skillProficiencies[assignment.skillSlug]?.proficiencyScore, 0)
  }
  console.log('PASS assignment waits for matching evidence and counts a passing suite once')

  const path = join(home, 'hub.json')
  const hub = new AgentCoordinationAndEnvHubStore(path)
  const deps = {
    orchestrator: { listProjects: async () => [{ id: 'empty', workstreams: [] }, { id: 'busy', status: 'active', workstreams: [] }] },
  } as unknown as Parameters<typeof hub.getAutonomousSwarmAnalyticsReport>[0]
  await writeFile(path, JSON.stringify({ blackboardSlots: [], autonomousSwarmRounds: { busy: [{
    projectId: 'busy', roundId: 'round', strategy: 'critical_path_first', bids: [], assignments: [],
    parallelJobs: [], totalWorkstreamsCount: 1, parallelWavesCount: 1, autoApprovedPeerReviewsCount: 0,
    parallelJobsLaunchedCount: 1, parallelJobsSucceededCount: 0, totalSwarmDurationMs: 2000, totalSwarmTokens: 50,
  }] } }))
  const before = await readFile(path, 'utf8')
  const cycleDeps = deps as Parameters<typeof hub.executeAutonomousSwarmCycle>[0]
  for (const projectId of ['unknown', '', '  ']) {
    for (const action of ['toggle_autonomous_mode', 'renegotiate_distribution', 'run_autonomous_cycle'] as const) {
      await assert.rejects(hub.executeAutonomousSwarmCycle(cycleDeps, { projectId, action }), /PROJECT_NOT_FOUND/)
      assert.equal(await readFile(path, 'utf8'), before)
    }
    await assert.rejects(hub.getAutonomousSwarmStatusReport(deps, projectId), /PROJECT_NOT_FOUND/)
  }
  assert.equal((await hub.getAutonomousSwarmStatusReport(deps)).projectId, 'busy')
  assert.equal((await hub.getAutonomousSwarmStatusReport(deps, 'empty')).projectId, 'empty')
  for (const id of ['unknown', 'empty']) {
    const report = await hub.getAutonomousSwarmAnalyticsReport(deps, id)
    assert.equal(report.summary.activeSwarmProjectsCount, id === 'empty' ? 1 : 0)
    assert.equal(report.summary.totalNegotiationRoundsCount, 0)
    assert.equal(report.summary.swarmThroughputTasksPerMin, 0)
    assert.equal(report.summary.swarmThroughputTokensPerSec, 0)
    assert.deepEqual(report.agentPerformanceMatrix, [])
    assert.deepEqual(report.activeTaskThroughputItems, [])
    assert.deepEqual(report.throughputTimelineSeries, [])
    assert.ok(report.strategyBreakdown.every(row => row.roundsCount === 0))
  }
  const report = await hub.getAutonomousSwarmAnalyticsReport(deps)
  assert.equal(report.summary.totalNegotiationRoundsCount, 1)
  assert.equal(report.metricSource, 'simulation')
  assert.equal(report.summary.firstRoundConsensusRatePct, null)
  assert.equal(report.summary.pathLeaseAutoDeconflictRatePct, null)
  assert.equal(report.summary.swarmThroughputTasksPerMin, 0)
  assert.equal(report.summary.swarmThroughputTokensPerSec, 25)
  assert.equal(report.throughputTimelineSeries[0].throughputTasksPerMin, 0)
  assert.equal(report.strategyBreakdown.reduce((n, row) => n + row.roundsCount, 0), 1)
  const emptyDeps = { ...cycleDeps, orchestrator: { listProjects: async () => [] } } as unknown as typeof cycleDeps
  await assert.rejects(hub.getAutonomousSwarmStatusReport(emptyDeps), /NO_ACTIVE_PROJECT/)
  await assert.rejects(hub.executeAutonomousSwarmCycle(emptyDeps, {}), /NO_ACTIVE_PROJECT/)
  assert.equal(await readFile(path, 'utf8'), before)
  const changed = await hub.executeAutonomousSwarmCycle(cycleDeps, {
    projectId: 'empty', action: 'toggle_autonomous_mode', enabled: true,
  })
  assert.equal(changed.projectId, 'empty')
  assert.equal(changed.config.enabled, true)
  assert.equal(changed.swarmMetrics.avgNegotiationConsensusPct, null)
  assert.equal(changed.swarmMetrics.zeroHumanInterventionRatePct, null)
  assert.equal((await hub.getAutonomousSwarmStatusReport(deps, 'busy')).config.enabled, false)
  const task = {
    id: 'todo', agentId: 'auditor-gamma', agentName: 'Solo', goal: 'Check changes', status: 'idle',
    ownedPaths: [], readOnlyPaths: [], allowedToolGroups: [], dependsOnWorkstreams: [],
  }
  const solo = {
    id: 'solo', name: 'Solo', workstreams: [task, { ...task, id: 'finished', status: 'done' }],
    overlaps: [], dependencyAnalysis: { nodeMetrics: {} },
  }
  const original = structuredClone(solo)
  const readOnly = { orchestrator: { listProjects: async () => [solo] } } as unknown as typeof cycleDeps
  const projected = await hub.executeAutonomousSwarmCycle(readOnly, {
    projectId: 'solo', action: 'run_autonomous_cycle', enabled: true, maxParallelJobs: 2,
  })
  assert.deepEqual(solo, original)
  assert.equal(projected.config.enabled, false)
  assert.equal(projected.config.maxParallelJobs, 4)
  const round = projected.latestNegotiationRound!
  assert.equal(round.metricSource, 'simulation')
  assert.equal(round.assignments.length, 1)
  assert.equal(round.assignments[0].peerReviewSignoffAgentId, null)
  assert.equal(round.assignments[0].peerReviewSignoffVerdict, 'unassigned')
  assert.deepEqual(round.bids[0].proposedOwnedPaths, [])
  assert.equal(round.parallelJobs[0].dojoRunId, null)
  assert.equal(round.parallelJobs[0].verificationReceiptSha256, null)
  assert.equal(round.autoApprovedPeerReviewsCount, 0)
  const legacy = { ...solo, id: 'legacy', workstreams: [
    { ...task, id: 'linked', status: 'done', lastRunId: 'old' },
    { ...task, id: 'superseded', status: 'done', lastRunId: 'real' },
    { ...task, id: 'archived', status: 'done', lastRunId: 'earlier',
      progressNote: '[Autonomous swarm wave #2] Executed in parallel in the Dojo (earlier, SHA-256: abc).' },
  ] }
  await writeFile(path, JSON.stringify({ blackboardSlots: [], autonomousSwarmRounds: { legacy: [{
    bids: [], parallelJobsSucceededCount: 2, deconflictedPathCollisionsCount: 0,
    parallelJobs: [{ workstreamId: 'linked', dojoRunId: 'old' }, { workstreamId: 'superseded', dojoRunId: 'past' }],
  }] } }))
  const legacyDeps = { orchestrator: { listProjects: async () => [legacy] } } as unknown as typeof cycleDeps
  const historical = await hub.getAutonomousSwarmStatusReport(legacyDeps, 'legacy')
  assert.deepEqual(historical.legacySimulationWorkstreamIds, ['linked', 'archived'])
} finally {
  await rm(home, { recursive: true, force: true })
}
