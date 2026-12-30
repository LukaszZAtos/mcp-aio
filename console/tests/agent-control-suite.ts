/**
 * Suites 77-80: the Agent Control Center.
 *
 * The store, the MCP tools, the REST API and the console view each get their
 * own suite. They read the same numbers, so a change in one must show up in the
 * other three.
 */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { Config } from '../agent-env-mcp-server/src/config.js'
import { createUnifiedStores } from '../agent-env-mcp-server/src/runtime.js'

type ConfigFor = (home: string) => Config

export async function runAgentRegistryStoreSuite(tempRoot: string): Promise<void> {
  // 77. Agent registry store: a versioned file with migration, stable ids, full
  // change history, the command inbox, swarms and activity built only from the
  // traces, runs, outcomes and cost ledger that already exist.
  const {
    AgentControlStore,
    migrateAgentStoreDocument,
    collectAgentActivity,
    collectFleetReport,
    agentLimitState,
    utcDayWindow,
    AGENT_STORE_VERSION,
  } = await import('../agent-env-mcp-server/src/store/agent-control.js')
  const { TokenStore } = await import('../agent-env-mcp-server/src/store/tokens.js')

  const home = join(tempRoot, 'agent-control-store')
  await mkdir(home, { recursive: true })

  // 77a. A legacy document is adopted, a newer one is refused.
  const legacy = {
    agents: [
      { id: 'agt_legacy001', name: 'Legacy', role: 'helper', status: 'enabled', createdAt: '2026-01-01T00:00:00.000Z' },
    ],
    commands: [
      { id: 'cmd_legacy001', agentId: 'agt_legacy001', text: 'old work', createdAt: '2026-01-01T00:00:00.000Z' },
    ],
  }
  await writeFile(join(home, 'agents.json'), JSON.stringify(legacy), 'utf8')
  const store = new AgentControlStore(join(home, 'agents.json'))
  await store.init()
  const adopted = await store.listAgents()
  assert.equal(adopted.length, 1)
  assert.equal(adopted[0]!.history.length, 0)
  assert.deepEqual(adopted[0]!.limits, { maxCostUsd: null, maxTasksPerDay: null })
  assert.equal(adopted[0]!.sessionId, 'agt_legacy001')
  assert.throws(
    () => migrateAgentStoreDocument({ ...legacy, version: AGENT_STORE_VERSION + 1 }),
    /newer than this release/,
    'a store from a newer release must be refused, not rewritten',
  )

  // 77b. Create, unique name, update with history, disable and enable.
  const alpha = await store.createAgent(
    {
      name: 'Alpha',
      role: 'researcher',
      description: 'Reads sources',
      model: 'gemini-2.5-flash',
      allowedGroups: ['memory'],
      maxCostUsd: 2.5,
      maxTasksPerDay: 40,
    },
    'operator',
  )
  assert.match(alpha.id, /^agt_[0-9a-f]{10}$/)
  assert.equal(alpha.status, 'enabled')
  assert.equal(alpha.history.length, 1)
  assert.equal(alpha.limits.maxCostUsd, 2.5)
  await assert.rejects(store.createAgent({ name: 'Alpha', role: 'other' }, 'operator'), /already exists/)

  const updated = await store.updateAgent(alpha.id, { role: 'lead researcher', maxCostUsd: 5 }, 'operator')
  assert.equal(updated.role, 'lead researcher')
  assert.ok(updated.history.length >= 2)
  const change = updated.history.at(-1)!.changes.find((entry) => entry.field === 'role')
  assert.equal(change?.before, 'researcher')
  assert.equal(change?.after, 'lead researcher')

  const disabled = await store.setEnabled(alpha.id, false, 'operator', 'pause')
  assert.equal(disabled.status, 'disabled')
  assert.ok(disabled.disabledAt)
  assert.equal((await store.takeInbox(alpha.id)).commands.length, 0)
  assert.match((await store.takeInbox(alpha.id)).note, /disabled/)
  await store.setEnabled(alpha.id, true, 'operator')

  const attached = await store.attachToken(alpha.id, { tokenId: 'tok_test', prefix: 'aenv_test' }, 'operator', 'issued')
  assert.equal(attached.tokenPrefix, 'aenv_test')
  assert.equal((await store.clearToken(alpha.id, 'operator', 'revoked')).tokenPrefix, null)

  // 77c. Command lifecycle: queued, sent on inbox read, ack, result.
  const beta = await store.createAgent({ name: 'Beta', role: 'builder' }, 'operator')
  const queued = await store.createCommand({
    agentId: alpha.id,
    text: 'Summarise the open tasks',
    priority: 'high',
    createdBy: 'operator',
  })
  assert.match(queued.id, /^cmd_[0-9a-f]{10}$/)
  assert.equal(queued.status, 'queued')
  const inbox = await store.takeInbox(alpha.id)
  assert.equal(inbox.commands.length, 1)
  assert.equal(inbox.commands[0]!.status, 'sent')
  assert.equal((await store.takeInbox(alpha.id)).commands[0]!.status, 'sent', 'a sent command stays visible')
  const acked = await store.acknowledgeCommand(queued.id, 'alpha')
  assert.equal(acked.status, 'ack')
  assert.ok(acked.ackAt)
  const done = await store.finishCommand(queued.id, { outcome: 'done', resultSummary: 'Summarised 3 tasks' })
  assert.equal(done.status, 'done')
  assert.equal(done.resultSummary, 'Summarised 3 tasks')

  // 77d. Swarms: modes decide who gets a command, results land on the board.
  const parallel = await store.createSwarm(
    { name: 'Parallel pair', task: 'Audit the repository', leadAgentId: alpha.id, memberIds: [beta.id], mode: 'parallel' },
    'operator',
  )
  assert.match(parallel.id, /^swm_[0-9a-f]{10}$/)
  const parallelRun = await store.startSwarm(parallel.id, () => ({ text: 'Audit the repository' }))
  assert.equal(parallelRun.memberRuns.length, 2)
  assert.equal(parallelRun.status, 'running')
  const swarmCommands = (await store.listCommands({ limit: 100 })).filter((command) => command.swarmId === parallel.id)
  assert.equal(swarmCommands.length, 2)
  await store.finishCommand(swarmCommands[0]!.id, { outcome: 'done', resultSummary: 'part A' })
  assert.equal((await store.getSwarm(parallel.id))!.status, 'running')
  await store.finishCommand(swarmCommands[1]!.id, { outcome: 'done', resultSummary: 'part B' })
  const finished = await store.getSwarm(parallel.id)
  assert.equal(finished!.status, 'completed')
  assert.deepEqual(
    finished!.memberRuns.map((member) => member.outputSummary).sort(),
    ['part A', 'part B'],
  )

  const sequential = await store.createSwarm(
    { name: 'Sequential pair', task: 'Ship the fix', leadAgentId: alpha.id, memberIds: [beta.id], mode: 'sequential' },
    'operator',
  )
  const first = await store.startSwarm(sequential.id, member => ({
    text: 'Ship the fix for ' + member.name, requiresApproval: member.id === beta.id,
  }))
  assert.equal(first.memberRuns.length, 1)
  assert.equal((await store.takeInbox(beta.id)).commands.length, 0)
  const firstId = first.memberRuns[0]!.commandId!
  const reopened = new AgentControlStore(join(home, 'agents.json'))
  await reopened.init()
  await Promise.all([store, reopened].map(client =>
    client.finishCommand(firstId, { outcome: 'done', resultSummary: 'tests passed' })))
  const next = (await reopened.getSwarm(sequential.id))!
  assert.equal(next.status, 'running')
  assert.equal(next.memberRuns.length, 2)
  const delivery = (await reopened.takeInbox(beta.id)).commands
  assert.equal(delivery.length, 1)
  assert.equal(delivery[0]!.text, 'Ship the fix for Beta')
  assert.equal(delivery[0]!.requiresApproval, true)
  assert.equal(next.memberRuns[1]!.commandId, delivery[0]!.id)
  await reopened.acknowledgeCommand(delivery[0]!.id, 'Beta')
  assert.equal((await store.getSwarm(sequential.id))!.memberRuns[1]!.status, 'running')
  await store.finishCommand(delivery[0]!.id, { outcome: 'done', resultSummary: 'approved' })
  const completed = (await store.getSwarm(sequential.id))!
  assert.equal(completed.status, 'completed')
  assert.deepEqual(completed.memberRuns.map(run => run.outputSummary), ['tests passed', 'approved'])

  const retry = await store.startSwarm(sequential.id, () => ({ text: 'Second pass' }))
  await store.finishCommand(firstId, { outcome: 'failed', error: 'late result' })
  assert.deepEqual(await store.getSwarm(sequential.id), retry)
  await store.finishCommand(retry.memberRuns[0]!.commandId!, { outcome: 'failed', error: 'blocked' })
  assert.equal((await store.getSwarm(sequential.id))!.status, 'failed')
  assert.equal((await store.takeInbox(beta.id)).commands.length, 0)

  const three = await store.createSwarm({
    name: 'Sequential trio', task: 'Review', leadAgentId: alpha.id,
    memberIds: ['Alpha', beta.id, 'Beta', 'Legacy'], mode: 'sequential',
  }, 'operator')
  assert.deepEqual(three.memberIds, [alpha.id, beta.id, adopted[0]!.id])
  const review = await store.startSwarm(three.id, member => ({ text: 'Review ' + member.name }))
  await store.finishCommand(review.memberRuns[0]!.commandId!, { outcome: 'done' })
  assert.equal((await store.takeInbox(adopted[0]!.id)).commands.some(c => c.swarmId === three.id), false)
  const middle = (await reopened.takeInbox(beta.id)).commands[0]!
  await reopened.finishCommand(middle.id, { outcome: 'done' })
  const last = (await store.takeInbox(adopted[0]!.id)).commands.filter(c => c.swarmId === three.id)
  assert.equal(last.length, 1)
  await store.finishCommand(last[0]!.id, { outcome: 'done' })
  assert.equal((await store.getSwarmBoard(three.id))!.swarm.status, 'completed')

  const unavailable = await store.startSwarm(three.id, () => ({ text: 'Another pass' }))
  await store.setEnabled(beta.id, false, 'operator')
  await store.finishCommand(unavailable.memberRuns[0]!.commandId!, { outcome: 'done' })
  const stopped = await reopened.getSwarm(three.id)
  assert.equal(stopped!.status, 'partial')
  assert.equal(stopped!.memberRuns[1]!.status, 'failed')
  await assert.rejects(store.startSwarm(three.id, () => ({ text: 'Retry' })), /disabled/)
  await store.setEnabled(beta.id, true, 'operator')
  assert.equal((await store.takeInbox(beta.id)).commands.length, 0)
  assert.equal((await store.takeInbox(adopted[0]!.id)).commands.some(c => c.swarmId === three.id), false)

  const led = await store.createSwarm(
    { name: 'Lead decides', task: 'Plan the release', leadAgentId: alpha.id, memberIds: [beta.id], mode: 'lead_decides' },
    'operator',
  )
  assert.equal((await store.startSwarm(led.id, () => ({ text: 'Plan the release' }))).memberRuns.length, 1)

  await store.setEnabled(beta.id, false, 'operator')
  await assert.rejects(
    store.createSwarm(
      { name: 'Blocked', task: 'x', leadAgentId: alpha.id, memberIds: [beta.id], mode: 'parallel' },
      'operator',
    ),
    /disabled/,
  )

  // 77e. Activity comes from the existing sources, never from a second counter.
  // Anchor at noon UTC: every fixture stays on one UTC day even when the suite
  // runs just after midnight.
  const today = new Date() // date-audit: allow daily usage fixture uses today key
  const now = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), 12, 0, 0)
  const iso = (minutesAgo: number): string => new Date(now - minutesAgo * 60_000).toISOString()
  const sources = {
    traces: {
      read: async () => [
        { id: 't1', ts: iso(30), sessionId: alpha.sessionId, agent: 'Alpha', kind: 'tool', tool: 'memory_list', status: 'ok', durationMs: 100, tokens: 10 },
        { id: 't2', ts: iso(20), sessionId: alpha.sessionId, agent: 'Alpha', kind: 'tool', tool: 'memory_list', status: 'ok', durationMs: 300, tokens: 20 },
        { id: 't3', ts: iso(10), sessionId: alpha.sessionId, agent: 'Alpha', kind: 'tool', tool: 'fs_read', status: 'error', durationMs: 200, tokens: 5 },
        { id: 't4', ts: iso(5), sessionId: 'other', agent: 'Beta', kind: 'tool', tool: 'git_status', status: 'ok', durationMs: 50 },
      ],
    },
    runs: {
      list: async () => [
        { id: 'run_1', sessionId: alpha.sessionId, title: 'Audit the repository', status: 'succeeded', updatedAt: iso(10) },
        { id: 'run_2', sessionId: 'other', title: 'Elsewhere', status: 'failed', updatedAt: iso(5) },
      ],
    },
    outcomes: {
      all: async () => ({
        records: [
          { version: 1, id: 'o1', at: iso(20), source: 'test', kind: 'test_run', outcome: 'success', evidence: {}, agent: 'Alpha' },
          { version: 1, id: 'o2', at: iso(10), source: 'test', kind: 'test_run', outcome: 'failed', evidence: {}, agent: 'Alpha' },
        ],
      }),
    },
    costLedger: async () => [
      { agentId: alpha.id, agentName: 'Alpha', costUsd: 0.125, totalTokens: 400, recordedAt: iso(10) },
      { agentId: 'other', agentName: 'Other', costUsd: 9, totalTokens: 9000, recordedAt: iso(60) },
    ],
  }
  const activity = await collectAgentActivity((await store.getAgent(alpha.id))!, sources as never)
  assert.equal(activity.calls, 3)
  assert.equal(activity.errors, 1)
  assert.equal(activity.medianLatencyMs, 200)
  assert.equal(activity.successRatePct, 50)
  assert.equal(activity.topTools[0]!.tool, 'memory_list')
  assert.equal(activity.topTools[0]!.calls, 2)
  assert.equal(activity.costUsd, 0.125)
  assert.equal(activity.runs, 1)
  assert.equal(activity.lastTask, 'Audit the repository')
  assert.equal(activity.timeline.length, 1)
  assert.equal(activity.todayCostUsd, 0.125, 'daily cost counts only this agent and today')
  assert.equal(activity.todayTasks, 1, 'daily tasks count only this agent and today')
  assert.equal(activity.limitStatus.allowed, true)
  assert.equal(activity.limitStatus.used.tasks, 1)

  // 77e2. R155: pure limit state, boundary = limit, UTC midnight reset.
  const dayNow = Date.UTC(2026, 11, 17, 23, 59, 59)
  const dayWindow = utcDayWindow(dayNow)
  assert.equal(dayWindow.day, '2026-12-17')
  assert.equal(dayWindow.resetsAt, '2026-12-18T00:00:00.000Z')
  const noLimit = agentLimitState(
    { name: 'Free', limits: { maxCostUsd: null, maxTasksPerDay: null } },
    { todayCostUsd: 12, todayTasks: 99, now: dayNow },
  )
  assert.equal(noLimit.allowed, true)
  assert.equal(noLimit.reason, null)
  assert.deepEqual(noLimit.remaining, { costUsd: null, tasks: null })
  const underTaskLimit = agentLimitState(
    { name: 'Alpha', limits: { maxCostUsd: null, maxTasksPerDay: 1 } },
    { todayCostUsd: 0, todayTasks: 0, now: dayNow },
  )
  assert.equal(underTaskLimit.allowed, true)
  assert.equal(underTaskLimit.remaining.tasks, 1)
  const overTaskLimit = agentLimitState(
    { name: 'Alpha', limits: { maxCostUsd: null, maxTasksPerDay: 1 } },
    { todayCostUsd: 0, todayTasks: 1, now: dayNow },
  )
  assert.equal(overTaskLimit.allowed, false)
  assert.equal(overTaskLimit.reason, 'task_limit')
  assert.equal(overTaskLimit.remaining.tasks, 0)
  assert.match(overTaskLimit.next_step ?? '', /Agent Control Center/)
  assert.match(overTaskLimit.next_step ?? '', /00:00 UTC/)
  assert.equal(overTaskLimit.resetsAt, '2026-12-18T00:00:00.000Z')
  const atCostLimit = agentLimitState(
    { name: 'Alpha', limits: { maxCostUsd: 0.5, maxTasksPerDay: null } },
    { todayCostUsd: 0.5, todayTasks: 0, now: dayNow },
  )
  assert.equal(atCostLimit.allowed, false, 'cost equal to the limit blocks the next call')
  assert.equal(atCostLimit.reason, 'cost_limit')
  assert.equal(atCostLimit.remaining.costUsd, 0)
  const underCostLimit = agentLimitState(
    { name: 'Alpha', limits: { maxCostUsd: 0.5, maxTasksPerDay: null } },
    { todayCostUsd: 0.49, todayTasks: 0, now: dayNow },
  )
  assert.equal(underCostLimit.allowed, true)

  const fleet = await collectFleetReport(
    await store.listAgents(),
    sources as never,
    await store.listCommands({ limit: 100 }),
  )
  assert.equal(fleet.totals.agents, 3)
  assert.equal(fleet.totals.calls, 4)
  assert.equal(fleet.totals.errors, 1)
  const alphaOpen = (await store.listCommands({ agentId: alpha.id, limit: 100 })).filter((command) =>
    ['queued', 'sent', 'ack'].includes(command.status),
  ).length
  assert.equal(fleet.agents.find((entry) => entry.agentName === 'Alpha')!.openCommands, alphaOpen)

  // Similar names must not move costs or task limits between agents.
  const overlap = {
    ...alpha, id: 'agt_1234567890', sessionId: 'agt_1234567890', name: 'Alpha QA',
  }
  const reads = { traces: 0, runs: 0, outcomes: 0, ledger: 0 }
  const shared = {
    traces: { read: async () => {
      reads.traces++
      return [
        { id: 'other', ts: iso(2), sessionId: overlap.sessionId, agent: 'agent:Alpha QA', tool: 'fs_read', status: 'error' },
        { id: 'mine', ts: iso(1), sessionId: 'test', agent: 'Agent: Alpha', tool: 'task_list', status: 'ok' },
      ]
    } },
    runs: { list: async () => {
      reads.runs++
      return [{ id: 'other', sessionId: overlap.sessionId, personaName: 'Alpha QA', createdAt: iso(2), title: 'Other work' }]
    } },
    outcomes: { all: async () => {
      reads.outcomes++
      return { records: [{ agent: 'Alpha QA', outcome: 'failed', at: iso(1), kind: 'test' }] }
    } },
    costLedger: async () => {
      reads.ledger++
      return [
        { agentId: overlap.id, agentName: 'Alpha', costUsd: 99, totalTokens: 100, recordedAt: iso(1) },
        { agentId: 'external', agentName: 'agent:Alpha QA', costUsd: 1, totalTokens: 50, recordedAt: iso(2) },
        { agentId: alpha.id, agentName: 'Old name', costUsd: 0.01, totalTokens: 5, recordedAt: iso(3) },
      ]
    },
  }
  const totals = await collectFleetReport([alpha, overlap], shared as never)
  assert.equal(totals.agents[0]!.todayCostUsd, 0.01)
  assert.equal(totals.agents[0]!.todayTasks, 0)
  assert.equal(totals.agents[0]!.lastTask, null)
  assert.equal(totals.agents[0]!.successRatePct, 100)
  assert.deepEqual(totals.agents[0]!.recentCalls.map(call => call.tool), ['task_list'])
  assert.equal(totals.agents[1]!.todayCostUsd, 100)
  assert.equal(totals.totals.calls, 2)
  assert.equal(totals.totals.costUsd, 100.01)
  assert.deepEqual(reads, { traces: 1, runs: 1, outcomes: 1, ledger: 1 })

  // The board limit applies after selecting this swarm, even on a busy host.
  const busyFile = join(home, 'busy.json')
  const busy = migrateAgentStoreDocument(JSON.parse(await readFile(join(home, 'agents.json'), 'utf8')))
  busy.commands.unshift(...Array.from({ length: 501 }, (_, n) => ({
    ...queued, id: 'cmd_other' + n, createdAt: '2099-01-01T00:00:00.000Z',
  })))
  await writeFile(busyFile, JSON.stringify(busy))
  const busyBoard = await new AgentControlStore(busyFile).getSwarmBoard(parallel.id)
  assert.equal(busyBoard!.commands.length, 2)
  const busyCommands = await new AgentControlStore(busyFile).commandOverview(20, alpha.id)
  assert.equal(busyCommands.recent.length, 20)
  assert.equal(busyCommands.counts.get(alpha.id), alphaOpen + 501)
  // Detailed histories rotate independently. Reopening must preserve the
  // current UTC day's usage without attributing another session's label.
  const { RunStore } = await import('../agent-env-mcp-server/src/store/runs.js')
  const { AgentCostAttributionStore } = await import('../agent-env-mcp-server/src/store/cost-attribution-vault.js')
  const historyHome = join(home, 'history')
  await mkdir(historyHome)
  const runFile = join(historyHome, 'runs.json')
  const stamp = new Date().toISOString()
  const runs = Array.from({ length: 300 }, (_, n) => ({
    id: 'run_' + n, status: 'succeeded', createdAt: stamp, personaName: alpha.name,
    sessionId: n < 3 ? alpha.sessionId : overlap.sessionId,
  }))
  const ledger = runs.map(run => ({
    agentId: run.sessionId, agentName: alpha.name, recordedAt: stamp, costUsd: 0.25, totalTokens: 1,
  })).reverse()
  await writeFile(runFile, JSON.stringify({ version: 1, runs }))
  await writeFile(join(historyHome, 'cost-attribution.json'), JSON.stringify({ version: 1, ledger, budgets: [] }))
  const reopen = () => ({
    ...sources, runs: new RunStore(runFile),
    costLedger: () => new AgentCostAttributionStore(historyHome).activityHistory(),
  })
  for (let i = 0; i < 4; i++) {
    await new RunStore(runFile).create({ sessionId: overlap.sessionId, title: 'other', prompt: 'other' })
    await new AgentCostAttributionStore(historyHome).recordAttribution({
      agentId: overlap.id, projectId: 'test', workflowName: 'other', promptTokens: 1, completionTokens: 1,
    })
    const retained = await collectAgentActivity(alpha, reopen() as never)
    assert.equal(retained.todayTasks, 3)
    assert.equal(retained.todayCostUsd, 0.75)
    assert.equal((await reopen().runs.listForActivity()).records.length, 300)
    assert.equal((await reopen().costLedger()).records.length, 300)
  }
  const tomorrow = await collectAgentActivity(alpha, reopen() as never, { now: Date.parse(stamp) + 86_400_000 })
  assert.equal(tomorrow.todayTasks, 0)
  assert.equal(tomorrow.todayCostUsd, 0)

  const concurrent = await Promise.all(Array.from({ length: 5 }, (_, i) =>
    new AgentCostAttributionStore(historyHome).recordAttribution({
      agentId: alpha.id, projectId: 'test', workflowName: 'parallel-' + i, promptTokens: 10000, completionTokens: 500,
    })))
  const savedIds = new Set((await reopen().costLedger()).records.map(row => row.id))
  assert.equal(concurrent.filter(row => savedIds.has(row.id)).length, 5)

  const historyPath = join(historyHome, 'cost-attribution.json')
  await writeFile(historyPath, '{"version":1,"ledger":')
  await assert.rejects(new AgentCostAttributionStore(historyHome).recordAttribution({
    agentId: alpha.id, projectId: 'test', workflowName: 'broken', promptTokens: 1, completionTokens: 1,
  }))
  assert.equal(await readFile(historyPath, 'utf8'), '{"version":1,"ledger":')

  await writeFile(runFile, '{"version":1,"runs":null}')
  await assert.rejects(new RunStore(runFile).create({
    sessionId: alpha.sessionId, title: 'broken', prompt: 'broken',
  }), /Invalid runs store/)
  assert.equal(await readFile(runFile, 'utf8'), '{"version":1,"runs":null}')

  // 77f. A token keeps the agent link and never the secret; disk holds a hash only.
  const tokens = new TokenStore(join(home, 'tokens.json'))
  await tokens.init()
  const minted = await tokens.create({
    label: 'agent:Alpha',
    agentId: alpha.id,
    scopes: ['agents:read', 'agents:command'],
    defaultSessionId: alpha.sessionId,
  })
  assert.equal(minted.record.agentId, alpha.id)
  const tokenFile = await readFile(join(home, 'tokens.json'), 'utf8')
  assert.ok(tokenFile.includes('tokenHash'))
  assert.ok(!tokenFile.includes(minted.token), 'the plaintext token must never reach the store')
  const verified = await tokens.verify(minted.token)
  assert.equal(verified?.agentId, alpha.id)
  assert.equal((await tokens.revoke(minted.record.id))?.active, false)
  assert.equal(await tokens.verify(minted.token), null)
}

export async function runAgentControlToolsSuite(tempRoot: string, configFor: ConfigFor): Promise<void> {
  // 78. Agent Control Center through a real MCP client: create an agent, read
  // its stats, send and return a command, run a swarm, and prove the consent
  // gate blocks a privileged command and a disable until consent is granted.
  const { buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
  const { Client } = await import('@modelcontextprotocol/client')
  const { InMemoryTransport } = await import('@modelcontextprotocol/server')
  const { classifyIrreversibleCall } = await import('../agent-env-mcp-server/src/irreversible/guard.js')

  const home = join(tempRoot, 'agent-control-tools')
  const stores = await createUnifiedStores(configFor(home))
  const { server } = buildMcpServerInstance(stores, {
    sessionId: 'agent-control-suite',
    agent: 'agent-control-tester',
    irreversibleGuard: true,
    accessMode: 'write',
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'agent-control-suite-client', version: '0.1.26' })
  await client.connect(clientTransport)

  const call = async (tool: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name: tool, arguments: args })
    const text = Array.isArray(result.content)
      ? result.content
          .map((item) => (typeof item === 'object' && item && 'text' in item ? String(item.text) : ''))
          .join('\n')
      : ''
    let json: Record<string, any> = {}
    try {
      json = JSON.parse(text) as Record<string, any>
    } catch {
      json = { raw: text }
    }
    return { isError: Boolean(result.isError), text, json }
  }

  try {
    // 78a. Register an agent and get its token once.
    const created = await call('agent_create', {
      name: 'Scout',
      role: 'source reader',
      description: 'Reads sources and reports',
      model: 'gemini-2.5-flash',
      allowedGroups: ['memory', 'files'],
      maxCostUsd: 3,
      maxTasksPerDay: 20,
    })
    assert.equal(created.isError, false, created.text)
    const agentId = created.json.agent.id as string
    assert.match(agentId, /^agt_[0-9a-f]{10}$/)
    assert.ok(String(created.json.token).startsWith('aenv_'))
    assert.equal(created.json.agent.tokenPrefix, String(created.json.token).slice(0, 12))
    assert.equal(created.json.agent.history.length, 2, 'registration and token issue are both in the history')
    assert.equal(created.json.limitStatus.allowed, true)
    assert.equal(created.json.limitStatus.used.tasks, 0)
    assert.equal(created.json.limitStatus.limits.maxCostUsd, 3)

    const list = await call('agent_list', {})
    assert.equal(list.json.count, 1)
    const fetched = await call('agent_get', { agentId })
    assert.equal(fetched.json.agent.id, agentId)
    assert.equal(fetched.json.limitStatus.allowed, true)
    assert.equal(fetched.json.todayUsage.tasks, 0)

    const updated = await call('agent_update', { agentId, role: 'lead source reader' })
    assert.equal(updated.json.agent.role, 'lead source reader')
    assert.equal(updated.json.limitStatus.allowed, true)
    assert.ok(updated.json.agent.history.some((entry: Record<string, any>) => entry.action === 'updated'))

    // 78b. A normal command travels through the inbox.
    const sent = await call('agent_command_send', { agentId, text: 'List the open tasks', priority: 'high' })
    assert.equal(sent.isError, false, sent.text)
    const commandId = sent.json.command.id as string
    assert.equal(sent.json.command.status, 'queued')

    const inbox = await call('agent_inbox', { agentId })
    assert.equal(inbox.json.commands.length, 1)
    assert.equal(inbox.json.commands[0].status, 'sent')
    await call('agent_command_ack', { commandId })
    const returned = await call('agent_command_result', { commandId, outcome: 'done', resultSummary: '3 open tasks' })
    assert.equal(returned.json.command.status, 'done')

    // 78c. A privileged command needs consent, and the same call passes after it.
    const privilegedArgs = { agentId, text: 'Publish version 1.0.0', requiresApproval: true }
    const blocked = await call('agent_command_send', privilegedArgs)
    assert.equal(blocked.isError, true)
    assert.ok(blocked.text.includes('IRREVERSIBLE_CONSENT_REQUIRED:agent_privileged_command'), blocked.text)
    const privilegedMatch = classifyIrreversibleCall('agent_command_send', privilegedArgs)!
    await stores.consents.grant({
      action: privilegedMatch.action.id,
      grantedBy: 'operator-a',
      paramsHash: privilegedMatch.paramsHash,
      ttlMs: 10 * 60_000,
    })
    const allowed = await call('agent_command_send', privilegedArgs)
    assert.equal(allowed.isError, false, allowed.text)
    assert.equal(allowed.json.command.requiresApproval, true)

    // 78d. Stats and activity read the existing sources.
    const stats = await call('agent_stats', {})
    assert.equal(stats.isError, false, stats.text)
    assert.equal(stats.json.totals.agents, 1)
    assert.equal(stats.json.empty, false)
    assert.ok(Array.isArray(stats.json.stats))
    const activity = await call('agent_activity', { agentId })
    assert.equal(activity.json.activity.agentId, agentId)
    assert.equal(activity.json.activity.openCommands, 1)
    assert.equal((await call('agent_stats', { agentId })).json.stats.openCommands, 1)
    await stores.agentControl.finishCommand(allowed.json.command.id, { outcome: 'done' })
    assert.equal((await call('agent_stats', { agentId })).json.stats.openCommands, 0)
    assert.equal((await call('agent_activity', { agentId })).json.activity.openCommands, 0)
    assert.ok(Array.isArray(activity.json.commands))

    // 78e. Swarms split one task and show who did what.
    const second = await call('agent_create', { name: 'Builder', role: 'builder' })
    const builderId = second.json.agent.id as string
    const swarm = await call('swarm_create', {
      name: 'Release pair',
      task: 'Prepare the release notes',
      leadAgentId: agentId,
      memberIds: [builderId],
      mode: 'parallel',
    })
    assert.equal(swarm.isError, false, swarm.text)
    const swarmId = swarm.json.swarm.id as string
    const ran = await call('swarm_run', { swarmId })
    assert.equal(ran.isError, false, ran.text)
    assert.equal(ran.json.swarm.memberRuns.length, 2)
    const board = await call('swarm_status', { swarmId })
    assert.equal(board.json.commands.length, 2)
    assert.equal(board.json.swarm.status, 'running')

    const sequence = await call('swarm_create', {
      name: 'Sequential release', task: 'Original task', leadAgentId: agentId, memberIds: [builderId], mode: 'sequential',
    })
    const sequenceId = sequence.json.swarm.id
    const sequenceRun = await call('swarm_run', { swarmId: sequenceId, task: 'Updated task' })
    const leadId = sequenceRun.json.swarm.memberRuns[0].commandId
    const status = () => call('swarm_status', { swarmId: sequenceId })
    assert.equal((await status()).json.commands.length, 1)
    await stores.agentControl.finishCommand(leadId, { outcome: 'done' })
    const updatedBoard = await status()
    assert.equal(updatedBoard.json.commands.length, 2)
    const secondId = updatedBoard.json.swarm.memberRuns[1].commandId
    const followup = updatedBoard.json.commands.find((item: { id: string }) => item.id === secondId)
    assert.equal(followup.agentId, builderId)
    assert.match(followup.text, /Updated task/)
    assert.doesNotMatch(followup.text, /run first/)
    await call('agent_command_result', { commandId: secondId, outcome: 'done' })
    assert.equal((await status()).json.swarm.status, 'completed')

    // 78f. Disable is behind the gate; after consent the inbox is empty.
    const disableArgs = { agentId, reason: 'pause' }
    const disableBlocked = await call('agent_disable', disableArgs)
    assert.equal(disableBlocked.isError, true)
    assert.ok(disableBlocked.text.includes('IRREVERSIBLE_CONSENT_REQUIRED:agent_disable'), disableBlocked.text)
    const disableMatch = classifyIrreversibleCall('agent_disable', disableArgs)!
    await stores.consents.grant({
      action: disableMatch.action.id,
      grantedBy: 'operator-a',
      paramsHash: disableMatch.paramsHash,
      ttlMs: 10 * 60_000,
    })
    const disabled = await call('agent_disable', disableArgs)
    assert.equal(disabled.isError, false, disabled.text)
    const emptyInbox = await call('agent_inbox', { agentId })
    assert.equal(emptyInbox.json.commands.length, 0)
    const enabled = await call('agent_enable', { agentId })
    assert.equal(enabled.json.agent.status, 'enabled')

    // 78g. Revoking the token needs consent and makes the secret unusable.
    const revokeArgs = { agentId }
    const revokeBlocked = await call('agent_revoke_token', revokeArgs)
    assert.equal(revokeBlocked.isError, true)
    const revokeMatch = classifyIrreversibleCall('agent_revoke_token', revokeArgs)!
    await stores.consents.grant({
      action: revokeMatch.action.id,
      grantedBy: 'operator-a',
      paramsHash: revokeMatch.paramsHash,
      ttlMs: 10 * 60_000,
    })
    const revoked = await call('agent_revoke_token', revokeArgs)
    assert.equal(revoked.isError, false, revoked.text)
    assert.equal(revoked.json.agent.tokenPrefix, null)
    // A queued run consumes the last slot before another writer can enter.
    const capped = await stores.agentControl.createAgent({
      name: 'Concurrent runs', role: 'reader', maxTasksPerDay: 1,
    }, 'operator')
    const request = {
      accountingAgentId: capped.id, sessionId: 'private-run-session', tokenId: 'test-owner',
      title: 'quota', prompt: 'quota test',
    }
    const race = await Promise.allSettled(Array.from({ length: 5 }, (_, i) =>
      stores.runs.create({ ...request, idempotencyKey: 'quota-' + i })))
    const accepted = race.filter(result => result.status === 'fulfilled')
    assert.equal(accepted.length, 1)
    for (const result of race) {
      if (result.status === 'rejected') assert.equal(result.reason.code, 'AGENT_LIMIT_EXCEEDED')
    }
    const winner = accepted[0]!.value.run
    const replay = await stores.runs.create({ ...request, idempotencyKey: winner.idempotencyKey })
    assert.equal(replay.created, false)
    assert.equal(replay.run.id, winner.id)
    assert.equal(winner.sessionId, request.sessionId)
    const implicitReplay = await stores.runs.create({
      ...request, accountingAgentId: undefined, sessionId: capped.sessionId, idempotencyKey: winner.idempotencyKey,
    })
    assert.equal(implicitReplay.run.id, winner.id)
    assert.equal(implicitReplay.created, false)
    await assert.rejects(stores.runs.create({
      ...request, accountingAgentId: undefined, sessionId: capped.sessionId,
    }), { code: 'AGENT_LIMIT_EXCEEDED' })
    const quotaStats = await call('agent_activity', { agentId: capped.id })
    assert.equal(quotaStats.json.activity.todayTasks, 1)
  } finally {
    await client.close().catch(() => undefined)
    await server.close().catch(() => undefined)
  }
}

export async function runAgentControlRestSuite(tempRoot: string, configFor: ConfigFor): Promise<void> {
  // 79. The console REST API: registry, stats, activity, command inbox, swarms
  // and the consent gate. The same numbers the MCP tools return.
  const { createMcpAioApp } = await import('../server.js')
  const { classifyIrreversibleCall } = await import('../agent-env-mcp-server/src/irreversible/guard.js')

  const home = join(tempRoot, 'agent-control-rest')
  const { app, stores, stopBackground } = await createMcpAioApp(configFor(home), { disableScheduler: true })
  const srv = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolveListening, rejectListening) => {
    srv.once('listening', resolveListening)
    srv.once('error', rejectListening)
  })
  try {
    const address = srv.address()
    assert.ok(address && typeof address === 'object')
    const base = `http://127.0.0.1:${address.port}`
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'agent-center-pass' }),
    })
    assert.equal(claim.status, 201)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` }

    // 79a. Empty state names the next step.
    const empty = await fetch(`${base}/api/agents`, { headers })
    assert.equal(empty.status, 200)
    const emptyBody = (await empty.json()) as Record<string, any>
    assert.equal(emptyBody.empty, true)
    assert.equal(emptyBody.totals.agents, 0)

    // 79b. Create an agent; the response carries the token once and the record.
    const createRes = await fetch(`${base}/api/agents`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Rest Scout',
        role: 'verifier',
        allowedGroups: ['memory', 'files'],
        maxCostUsd: 1.5,
        maxTasksPerDay: 12,
      }),
    })
    assert.equal(createRes.status, 201)
    const createdBody = (await createRes.json()) as Record<string, any>
    const agentId = createdBody.agent.id as string
    const rawToken = createdBody.token as string
    assert.ok(rawToken.startsWith('aenv_'))
    assert.equal(createdBody.limitStatus.allowed, true)
    assert.equal(createdBody.limitStatus.limits.maxTasksPerDay, 12)
    assert.equal(createdBody.agent.sessionId, agentId)
    assert.deepEqual(createdBody.agent.allowedGroups, ['files', 'memory'])

    // 79c. The token appears in Access & Secrets with its agent link and scopes.
    const accessRes = await fetch(`${base}/api/access`, { headers })
    const accessBody = (await accessRes.json()) as Record<string, any>
    const tokenRecord = (accessBody.tokens as Array<Record<string, any>>).find((token) => token.agentId === agentId)
    assert.ok(tokenRecord, 'the agent token must carry agentId')
    assert.ok((tokenRecord!.scopes as string[]).includes('agents:command'))
    assert.ok((tokenRecord!.scopes as string[]).includes('agents:read'))
    assert.ok((accessBody.scopes as string[]).includes('agents:write'))

    // 79d. Registry, stats and detail agree.
    const listRes = await fetch(`${base}/api/agents`, { headers })
    const listBody = (await listRes.json()) as Record<string, any>
    assert.equal(listBody.totals.agents, 1)
    assert.equal(listBody.totals.enabled, 1)
    assert.ok(Array.isArray(listBody.agents[0].stats.topTools))
    const statsRes = await fetch(`${base}/api/agents/stats`, { headers })
    const statsBody = (await statsRes.json()) as Record<string, any>
    assert.equal(statsBody.totals.agents, 1)
    assert.equal(typeof statsBody.stateCounts.idle, 'number')
    const detailRes = await fetch(`${base}/api/agents/${agentId}`, { headers })
    assert.equal(detailRes.status, 200)
    const detailBody = (await detailRes.json()) as Record<string, any>
    assert.equal(detailBody.agent.id, agentId)
    assert.equal(detailBody.stats.agentId, agentId)
    assert.equal(detailBody.stats.limitStatus.allowed, true)
    assert.equal(typeof detailBody.stats.todayTasks, 'number')
    assert.equal(typeof detailBody.stats.todayCostUsd, 'number')

    // 79e. Commands: normal, privileged (428), then the inbox and result routes.
    const commandRes = await fetch(`${base}/api/agents/${agentId}/commands`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text: 'Check the docs', priority: 'normal' }),
    })
    assert.equal(commandRes.status, 201)
    const commandId = ((await commandRes.json()) as Record<string, any>).command.id as string

    for (const endpoint of ['/api/agents/' + agentId, '/api/agents/stats', '/api/agents']) {
      const current = await (await fetch(base + endpoint, { headers })).json() as Record<string, any>
      assert.equal((current.totals ?? current.stats).openCommands, 1, endpoint)
    }
    const privilegedBody = { text: 'Deploy to production', requiresApproval: true }
    const privilegedRes = await fetch(`${base}/api/agents/${agentId}/commands`, {
      method: 'POST',
      headers,
      body: JSON.stringify(privilegedBody),
    })
    assert.equal(privilegedRes.status, 428)
    const privilegedJson = (await privilegedRes.json()) as Record<string, any>
    assert.equal(privilegedJson.action, 'agent_privileged_command')
    assert.ok(String(privilegedJson.error).includes('IRREVERSIBLE_CONSENT_REQUIRED'))

    const privilegedMatch = classifyIrreversibleCall('agent_command_send', {
      agentId,
      requiresApproval: true,
      approveAction: undefined,
    })!
    await stores.consents.grant({
      action: privilegedMatch.action.id,
      grantedBy: 'operator-a',
      paramsHash: privilegedMatch.paramsHash,
      ttlMs: 10 * 60_000,
    })
    const privilegedAllowed = await fetch(`${base}/api/agents/${agentId}/commands`, {
      method: 'POST',
      headers,
      body: JSON.stringify(privilegedBody),
    })
    assert.equal(privilegedAllowed.status, 201)

    const ackRes = await fetch(`${base}/api/agent-commands/${commandId}/ack`, {
      method: 'POST',
      headers,
      body: '{}',
    })
    assert.equal(ackRes.status, 200)
    const resultRes = await fetch(`${base}/api/agent-commands/${commandId}/result`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ outcome: 'done', resultSummary: 'docs are current' }),
    })
    assert.equal(resultRes.status, 200)
    assert.equal(((await resultRes.json()) as Record<string, any>).command.status, 'done')

    // 79f. Update, disable gate, disable after consent, enable.
    const patchRes = await fetch(`${base}/api/agents/${agentId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ description: 'Reads and verifies sources' }),
    })
    assert.equal(patchRes.status, 200)
    const disableArgs = { agentId, reason: 'rest test' }
    const disableBlocked = await fetch(`${base}/api/agents/${agentId}/disable`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ reason: 'rest test' }),
    })
    assert.equal(disableBlocked.status, 428)
    const disableMatch = classifyIrreversibleCall('agent_disable', disableArgs)!
    await stores.consents.grant({
      action: disableMatch.action.id,
      grantedBy: 'operator-a',
      paramsHash: disableMatch.paramsHash,
      ttlMs: 10 * 60_000,
    })
    const disableRes = await fetch(`${base}/api/agents/${agentId}/disable`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ reason: 'rest test' }),
    })
    assert.equal(disableRes.status, 200)
    const choices = async () => (await (await fetch(base + '/api/agents?view=run-quotas', { headers })).json())
    assert.deepEqual(await choices(), { agents: [] })
    const quotaRun = { title: 'quota check', prompt: 'quota test', personaSlug: 'none', accountingAgentId: agentId }
    const disabledRun = await fetch(base + '/api/runs', { method: 'POST', headers, body: JSON.stringify(quotaRun) })
    assert.equal(disabledRun.status, 403)
    assert.equal((await disabledRun.json() as { code: string }).code, 'AGENT_DISABLED')
    const enableRes = await fetch(`${base}/api/agents/${agentId}/enable`, { method: 'POST', headers, body: '{}' })
    assert.equal(enableRes.status, 200)
    assert.deepEqual(await choices(), { agents: [{ id: agentId, name: (await stores.agentControl.getAgent(agentId))!.name }] })

    // 79g. Swarms through REST.
    const swarmRes = await fetch(`${base}/api/swarms`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Rest pair',
        task: 'Verify the docs',
        leadAgentId: agentId,
        memberIds: [agentId],
        mode: 'parallel',
      }),
    })
    assert.equal(swarmRes.status, 201)
    const swarmId = ((await swarmRes.json()) as Record<string, any>).swarm.id as string
    const runRes = await fetch(`${base}/api/swarms/${swarmId}/run`, { method: 'POST', headers, body: '{}' })
    assert.equal(runRes.status, 200)
    const runBody = (await runRes.json()) as Record<string, any>
    assert.equal(runBody.swarm.memberRuns.length, 1)
    const swarmList = await fetch(`${base}/api/swarms`, { headers })
    assert.equal(((await swarmList.json()) as Record<string, any>).count, 1)

    const post = async (path: string, body: object, expected = 200) => {
      const response = await fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) })
      assert.equal(response.status, expected, path)
      return await response.json() as Record<string, any>
    }
    const limited = await post('/api/agents', { name: 'Run quota', role: 'reader', maxTasksPerDay: 1 }, 201)
    const limitedId = limited.agent.id
    await stores.runs.create({ title: 'first', prompt: 'first task', sessionId: limitedId })
    const over = await post('/api/runs', { ...quotaRun, accountingAgentId: limitedId }, 429)
    assert.equal(over.code, 'AGENT_LIMIT_EXCEEDED')
    assert.match(over.resetsAt, /T00:00:00.000Z$/)
    await post('/api/runs', { ...quotaRun, accountingAgentId: 'agt_0000000000' }, 404)
    await post('/api/runs', { ...quotaRun, accountingAgentId: 'invalid' }, 400)
    const reviewer = await post('/api/agents', { name: 'Rest Reviewer', role: 'reviewer' }, 201)
    const chain = await post('/api/swarms', {
      name: 'Rest review', task: 'Original task', mode: 'sequential',
      leadAgentId: agentId, memberIds: [reviewer.agent.id],
    }, 201)
    const path = '/api/swarms/' + chain.swarm.id
    const started = await post(path + '/run', { task: 'Review the changelog' })
    const leadCommand = started.swarm.memberRuns[0].commandId
    const complete = (id: string) => post('/api/agent-commands/' + id + '/result', { outcome: 'done' })
    await Promise.all([complete(leadCommand), complete(leadCommand)])
    const readBoard = async () => await (await fetch(base + path, { headers })).json() as Record<string, any>
    const board = await readBoard()
    assert.equal(board.swarm.status, 'running')
    assert.equal(board.commands.length, 2)
    const review = board.commands.find((cmd: { agentId: string }) => cmd.agentId === reviewer.agent.id)
    assert.match(review.text, /Review the changelog/)
    assert.doesNotMatch(review.text, /run first/)
    await complete(review.id)
    assert.equal((await readBoard()).swarm.status, 'completed')

    // 79h. A token without agents:read is refused.
    const narrow = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ label: 'narrow-reader', scopes: ['traces:read'] }),
    })
    assert.equal(narrow.status, 201)
    const narrowToken = ((await narrow.json()) as Record<string, any>).token as string
    const forbidden = await fetch(`${base}/api/agents`, { headers: { Authorization: `Bearer ${narrowToken}` } })
    assert.equal(forbidden.status, 403)
  } finally {
    stopBackground()
    srv.closeAllConnections?.()
    await new Promise<void>((resolveClose) => srv.close(() => resolveClose()))
  }
}

export async function runAgentControlViewSuite(tempRoot: string): Promise<void> {
  // 80. The console view and its one text module: responsive on four widths,
  // accessible labels, tables in an overflow container, English strings, and
  // the docs, version and irreversible registry that ship with the feature.
  void tempRoot
  const dojo = await readFile(join(process.cwd(), 'src/views/DojoRunsView.tsx'), 'utf8')
  // HTML number inputs measure the step from min. With min=500 and step=1000
  // Chromium blocked the default 24000 token draft before POST /api/runs.
  const field = dojo.match(/id="run-tokens"[^>]+/)?.[0] ?? ''
  const minimum = Number(field.match(/min=\{(\d+)\}/)?.[1])
  const maximum = Number(field.match(/max=\{(\d+)\}/)?.[1])
  const step = Number(field.match(/step=\{(\d+)\}/)?.[1] ?? 1)
  const initial = Number(dojo.match(/\[maxTokenBudget, setMaxTokenBudget\] = useState\((\d+)\)/)?.[1])
  for (const budget of [500, initial, 24000, 24001, 150000]) {
    assert.ok(budget >= minimum && budget <= maximum && (budget - minimum) % step === 0, 'valid Dojo budget ' + budget)
  }
  assert.ok(dojo.includes('accountingAgentId: accountingAgentId || undefined'))
  const viewSource = await readFile(join(process.cwd(), 'src/views/AgentControlCenterView.tsx'), 'utf8')
  const textSource = await readFile(join(process.cwd(), 'src/lib/agent-control-text.ts'), 'utf8')
  const appSource = await readFile(join(process.cwd(), 'src/App.tsx'), 'utf8')
  const typesSource = await readFile(join(process.cwd(), 'src/types.ts'), 'utf8')

  assert.ok(viewSource.includes("from '../lib/agent-control-text'"), 'the view reads one text module')
  assert.ok(viewSource.includes('overflow-x-auto'), 'tables scroll inside their own box')
  assert.ok(viewSource.includes('min-w-[720px]'), 'the wide table keeps its columns and scrolls')
  assert.ok(viewSource.includes('sm:grid-cols-2'))
  assert.ok(viewSource.includes('md:grid-cols-2'))
  assert.ok(viewSource.includes('xl:grid-cols-5'))
  assert.ok(viewSource.includes('role="alertdialog"'), 'the consent prompt is announced')
  assert.ok(viewSource.includes('aria-pressed'), 'selectable agent rows and group chips carry state')
  assert.ok(viewSource.includes('<caption'), 'every data table has a caption for a screen reader')
  assert.ok(viewSource.includes('aria-label={AGENT_TEXT.charts.states}'), 'the status ring has a text label')
  assert.ok(viewSource.includes('truncate') && viewSource.includes('title='), 'long values truncate with a title')
  assert.ok(!/[ąćęłńóśźż]/i.test(viewSource), 'new product text is English')
  assert.ok(!/[ąćęłńóśźż]/i.test(textSource), 'new product text is English')
  assert.ok(textSource.includes('Agent Control Center'))
  assert.ok(appSource.includes("section === 'agents'"))
  assert.ok(typesSource.includes("'agents'"))

  // 80f. The URL carries the route, the search and the open tab. The parser and
  // the composer are pure, so the cases below need no browser: an empty value,
  // a special character, a Polish letter and an unknown parameter each have one
  // expected answer.
  const { parseViewUrl, composeViewUrl, matchesSearch, cleanSearch, withParam } = await import('../src/lib/view-url.js')
  const viewOptions = {
    views: ['overview', 'coordination-hub', 'database'] as const,
    tabs: ['environment', 'blackboard_locks'] as const,
    defaultTab: 'environment',
  }
  assert.deepEqual(parseViewUrl('', viewOptions), { view: 'overview', q: '', tab: null }, 'an empty URL is the default screen')
  assert.deepEqual(
    parseViewUrl('?view=coordination-hub&q=lock&tab=blackboard_locks', viewOptions),
    { view: 'coordination-hub', q: 'lock', tab: 'blackboard_locks' },
    'the three parameters are read together',
  )
  assert.deepEqual(
    parseViewUrl('?view=nope&tab=nope&q=%20%20', viewOptions),
    { view: 'overview', q: '', tab: null },
    'an unknown route, an unknown tab and a blank search fall back to the defaults',
  )
  assert.deepEqual(
    parseViewUrl('?tab=environment', viewOptions),
    { view: 'overview', q: '', tab: null },
    'the default tab is not a state of its own',
  )

  // A search with spaces, quotes, an ampersand, a percent sign and Polish
  // letters goes into the URL and comes back unchanged.
  const typed = 'analiza ryzyka: "lock" & 100% / zażółć gęślą jaźń'
  const written = composeViewUrl(
    '',
    { view: 'coordination-hub', q: typed, tab: 'blackboard_locks' },
    viewOptions,
  )
  assert.equal(
    written,
    `?view=coordination-hub&${new URLSearchParams({ q: typed }).toString()}&tab=blackboard_locks`,
    'the composer encodes every character the search can hold',
  )
  assert.equal(parseViewUrl(written, viewOptions).q, typed, 'the search survives the round trip')

  // A parameter that carries no information leaves the URL, and a parameter the
  // console does not own stays where it was.
  assert.equal(
    composeViewUrl('?lang=en&view=database&q=abc&tab=blackboard_locks', { view: 'overview', q: '', tab: null }, viewOptions),
    '?lang=en',
    'a default route, an empty search and a missing tab are all absent from the URL',
  )
  assert.equal(
    composeViewUrl('?lang=en&view=overview', { view: 'overview', q: '  zażółć  ', tab: 'environment' }, viewOptions),
    '?lang=en&q=za%C5%BC%C3%B3%C5%82%C4%87',
    'the search is trimmed, encoded and kept next to a parameter the console does not own',
  )
  assert.equal(cleanSearch('  a\u0000b  '), 'a b', 'a control character becomes a space')
  assert.equal(cleanSearch('x'.repeat(400)).length, 120, 'a very long search is capped')
  assert.ok(matchesSearch('Zażółć gęślą jaźń', 'zażół'), 'a search ignores case and Polish letters')
  assert.ok(matchesSearch('anything', ''), 'an empty search matches every row')
  assert.ok(!matchesSearch('Recent runs', 'reflections'), 'a search that misses returns nothing')

  // 80g. The second step of the same mechanism: every route that owns a search
  // or a tab group takes its state from these three parameters. The tab lists
  // come from `view-tabs`, so the console and this test cannot drift apart.
  const { ROUTE_TABS, tabBelongsToRoute } = await import('../src/lib/view-tabs.js')
  const tabbedRoutes = Object.keys(ROUTE_TABS).sort()
  assert.deepEqual(
    tabbedRoutes,
    ['agent-efficiency', 'automations', 'coordination-hub', 'mcp-catalog', 'skills-evals', 'workspace'],
    'every route with a tab group is listed once',
  )
  const tabLists = ROUTE_TABS as unknown as Record<string, readonly string[]>
  for (const route of tabbedRoutes) {
    const tabs = [...tabLists[route]]
    const options = { views: ['overview', route], tabs, defaultTab: tabs[0] }
    assert.ok(tabBelongsToRoute(route, tabs[tabs.length - 1]), `${route} accepts its last tab`)
    assert.ok(!tabBelongsToRoute(route, 'not_a_tab'), `${route} refuses a tab it does not have`)
    for (const tab of tabs) {
      const isDefault = tab === tabs[0]
      assert.equal(
        parseViewUrl(`?view=${route}&tab=${tab}`, options).tab,
        isDefault ? null : tab,
        `${route}: the tab ${tab} is read back from the link`,
      )
      assert.equal(
        parseViewUrl(composeViewUrl('', { view: route, q: '', tab: isDefault ? null : tab }, options), options).tab,
        isDefault ? null : tab,
        `${route}: the tab ${tab} survives a link`,
      )
    }
  }

  // The same search works on every route that owns a list or a table filter:
  // the text goes in, comes back unchanged, and the route stays beside it.
  const searchRoutes = [
    'overview',
    'agent-efficiency',
    'automations',
    'batches',
    'cloudflare',
    'coordination-hub',
    'cost-attribution',
    'graph',
    'heatmap',
    'interaction-log',
    'knowledge-vault',
    'mcp-catalog',
    'mcp-fleet',
    'memory-fusion',
    'optimization-journal',
    'reflections',
    'sandboxes',
    'skills-evals',
    'timeline',
    'workspace',
  ]
  const typedOnRoute = 'Zażółć gęślą jaźń & 50% "quoted" / a+b'
  for (const route of searchRoutes) {
    const options = { views: ['overview', route] }
    const link = composeViewUrl('', { view: route, q: typedOnRoute, tab: null }, options)
    const back = parseViewUrl(link, options)
    assert.equal(back.q, typedOnRoute, `${route}: the search survives the link`)
    assert.equal(back.view, route, `${route}: the search does not move the route`)
  }

  // A tab click keeps the search and a search keeps the tab: neither write
  // drops the other's parameter.
  const tabAndSearch = withParam('?view=skills-evals&q=diff', 'tab', 'evals')
  assert.deepEqual(
    parseViewUrl(tabAndSearch, { views: ['skills-evals'], tabs: [...tabLists['skills-evals']], defaultTab: 'instructions' }),
    { view: 'skills-evals', q: 'diff', tab: 'evals' },
    'a tab click keeps the search',
  )
  assert.equal(withParam('', 'q', '   '), '', 'a blank search removes the parameter')
  assert.equal(
    composeViewUrl('', { view: 'skills-evals', q: '  ', tab: 'evals' }, { views: ['skills-evals'], tabs: [...tabLists['skills-evals']], defaultTab: 'instructions' }),
    '?view=skills-evals&tab=evals',
    'an empty search leaves the tab alone',
  )

  const pkg = JSON.parse(await readFile(join(process.cwd(), 'package.json'), 'utf8')) as { version: string }
  assert.equal(pkg.version, '0.1.76')
  const changelog = await readFile(join(process.cwd(), 'CHANGELOG.md'), 'utf8')
  assert.ok(changelog.includes('0.1.68') && changelog.includes('0.1.69') && changelog.includes('0.1.70') && changelog.includes('0.1.72') && changelog.includes('0.1.73') && changelog.includes('0.1.74') && changelog.includes('0.1.75') && changelog.includes('0.1.76'))
  const runbook = await readFile(join(process.cwd(), 'docs', 'operator-runbook.md'), 'utf8')
  assert.ok(runbook.includes('Agent Control Center'))
  const plan = await readFile(join(process.cwd(), '..', 'docs', 'all-in-one-plan.md'), 'utf8')
  assert.ok(plan.includes('Agent Control Center'))

  const { IRREVERSIBLE_ACTIONS } = await import('../agent-env-mcp-server/src/irreversible/registry.js')
  const ids = IRREVERSIBLE_ACTIONS.map((action) => action.id)
  for (const id of ['agent_disable', 'agent_token_revoke', 'agent_privileged_command']) {
    assert.ok(ids.includes(id), `${id} must be in the irreversible registry`)
  }
  const { SCOPES } = await import('../agent-env-mcp-server/src/store/tokens.js')
  for (const scope of ['agents:read', 'agents:write', 'agents:command']) {
    assert.ok((SCOPES as readonly string[]).includes(scope), `${scope} must be a known scope`)
  }
}
