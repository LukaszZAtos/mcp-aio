import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isVisibleResourceAlert } from '../agent-env-mcp-server/src/lib/notification-visibility.js'
import { ResourceNotificationStore } from '../agent-env-mcp-server/src/store/resource-notifications-setup.js'
import { OrchestratorStore } from '../agent-env-mcp-server/src/store/orchestrator.js'

const home = await mkdtemp(join(tmpdir(), 'notification-targets-'))
try {
  const alerts = new ResourceNotificationStore(home)
  const orchestrator = new OrchestratorStore(join(home, 'projects.json'))
  const project = await orchestrator.createProject({
    name: 'Isolation', goal: 'Pause exactly one task', status: 'active',
    resourceBudget: { maxMemoryBytes: 64000, maxTokenBudget: 16000 },
    workstreams: ['first', 'second'].map(agentId => ({ agentId, agentName: 'Shared', skillSlug: 'shared', goal: agentId, role: 'test' })),
  })
  const target = project.workstreams.find(w => w.agentId === 'second')!
  const run = { id: 'real-run', skillSlug: 'shared', status: 'running', tokensUsed: 9500, maxTokenBudget: 10000, title: 'Run' }
  const cancelled: string[] = []
  let memoryBytes = 100000
  const deps = {
    orchestrator, runs: { list: async () => [run], get: async () => run },
    traces: {}, memory: { list: async () => [{ author: 'second', key: 'key', tags: [], value: 'x'.repeat(memoryBytes) },
      { author: 'Shared', key: 'first-extra', tags: [], value: 'x'.repeat(100000) }] },
    resourceGovernor: { evaluate: async () => ({ metrics: { tokenBudgetUtilizationPct: 0, memoryUtilizationPct: 0, activeRunsCount: 1 } }) },
    onPauseRun: async (id: string) => { cancelled.push(id); return true },
  } as unknown as Parameters<typeof alerts.pollGovernorNotifications>[0] & Parameters<typeof alerts.pauseTaskFromNotification>[1]
  const pause = (id: string) => alerts.pauseTaskFromNotification(id, deps)
  const simulation = await alerts.simulateOrRegisterBudgetAlert({
    agentId: 'second', taskTitle: 'Simulation', projectId: project.id, workstreamId: target.id, runId: run.id,
    resourceType: 'token_budget', tokensUsed: 9000, maxTokenBudget: 10000,
  })
  const before = await orchestrator.listProjects()
  assert.equal((await pause(simulation.id)).paused, false)
  assert.deepEqual(await orchestrator.listProjects(), before)
  const first = await alerts.pollGovernorNotifications(deps)
  assert.ok(!first.notifications.some(n => n.agentId === 'first'), 'shared skill, name and key prefix are not task links')
  const mixed = { status: 'active', resourceType: 'combined', tokenUtilizationPct: 90, memoryUtilizationPct: 20 }
  assert.equal(isVisibleResourceAlert(mixed, { ...first.config, includeTokenAlerts: false }), false)
  assert.equal(isVisibleResourceAlert(mixed, { ...first.config, includeMemoryAlerts: false }), true)
  const old = first.notifications.find(n => n.resourceType === 'memory_budget')!
  memoryBytes = 1
  run.tokensUsed = 1
  const recovered = await alerts.pollGovernorNotifications(deps)
  assert.deepEqual(recovered.notifications.map(n => n.id), [simulation.id])
  assert.equal((await pause(old.id)).paused, false)
  run.tokensUsed = 9500
  memoryBytes = 100000
  await alerts.configureService({ includeTokenAlerts: false, includeMemoryAlerts: false })
  assert.equal((await alerts.pollGovernorNotifications(deps)).summary.activeToastCount, 0)
  await alerts.configureService({ includeTokenAlerts: true, includeMemoryAlerts: true, autoToastEnabled: false })
  assert.equal((await alerts.pollGovernorNotifications(deps)).summary.activeToastCount, 0)
  await alerts.configureService({ autoToastEnabled: true })
  const { notifications } = await alerts.pollGovernorNotifications(deps)
  const memory = notifications.find(n => n.resourceType === 'memory_budget' && n.workstreamId === target.id)!
  assert.notEqual(memory.id, old.id)
  const tokens = notifications.find(n => n.taskKind === 'dojo_run' && n.runId === run.id)!
  await orchestrator.upsertWorkstream(project.id, {
    workstreamId: target.id, agentId: target.agentId, lastRunId: 'replacement', status: 'running',
  })
  const reassigned = await orchestrator.getProject(project.id)
  assert.equal((await pause(memory.id)).paused, false)
  assert.deepEqual(await orchestrator.getProject(project.id), reassigned)
  const refreshed = await alerts.pollGovernorNotifications(deps)
  const replacement = refreshed.notifications.find(n => n.workstreamId === target.id && n.resourceType === 'memory_budget')!
  assert.notEqual(replacement.id, memory.id)
  assert.equal((await pause(memory.id)).paused, false)
  assert.equal((await pause(replacement.id)).workstreamPaused, true)
  const after = await orchestrator.getProject(project.id)
  assert.equal(after?.workstreams.find(w => w.id === target.id)?.status, 'paused')
  assert.notEqual(after?.workstreams.find(w => w.agentId === 'first')?.status, 'paused')
  assert.deepEqual(cancelled, [])
  assert.equal((await pause(tokens.id)).runPaused, true)
  assert.equal((await pause(tokens.id)).paused, false)
  assert.deepEqual(cancelled, [run.id])
  assert.deepEqual(await orchestrator.getProject(project.id), after)
  await orchestrator.upsertWorkstream(project.id, { workstreamId: target.id, agentId: target.agentId, status: 'done' })
  const completed = await alerts.pollGovernorNotifications(deps)
  assert.deepEqual(completed.notifications.filter(n => n.workstreamId === target.id).map(n => n.id), [simulation.id])
  console.log('PASS isolated simulations and exact memory and token alert targets')
} finally {
  await rm(home, { recursive: true, force: true })
}
