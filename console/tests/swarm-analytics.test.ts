import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentCoordinationAndEnvHubStore } from '../agent-env-mcp-server/src/store/agent-coordination-hub.js'

const home = await mkdtemp(join(tmpdir(), 'swarm-analytics-'))
try {
  const path = join(home, 'hub.json')
  const hub = new AgentCoordinationAndEnvHubStore(path)
  const deps = {
    orchestrator: { listProjects: async () => [{ id: 'empty', workstreams: [] }, { id: 'busy', workstreams: [] }] },
  } as unknown as Parameters<typeof hub.getAutonomousSwarmAnalyticsReport>[0]
  await writeFile(path, JSON.stringify({ blackboardSlots: [], autonomousSwarmRounds: { busy: [{
    projectId: 'busy', roundId: 'round', strategy: 'critical_path_first', bids: [], assignments: [],
    parallelJobs: [], totalWorkstreamsCount: 1, parallelWavesCount: 1, autoApprovedPeerReviewsCount: 0,
    parallelJobsLaunchedCount: 1, parallelJobsSucceededCount: 0, totalSwarmDurationMs: 2000, totalSwarmTokens: 50,
  }] } }))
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
} finally {
  await rm(home, { recursive: true, force: true })
}
