import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentCoordinationAndEnvHubStore } from '../agent-env-mcp-server/src/store/agent-coordination-hub.js'

const home = await mkdtemp(join(tmpdir(), 'swarm-analytics-'))
try {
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
