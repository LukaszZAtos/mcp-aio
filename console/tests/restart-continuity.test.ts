/**
 * R8a restart continuity suite.
 *
 * Proves that task plans, handover notes and the "last worked on" pointer live
 * on disk under AGENT_ENV_HOME, survive a server restart (the server is closed
 * and new stores are opened from the same home), and that repeated identical
 * writes do not create duplicates or change IDs/timestamps. No Docker needed.
 *
 * Run from console/:
 *   npx tsx tests/restart-continuity.test.ts
 */
import assert from 'node:assert/strict'
import { storagePressure } from '../src/server/storage-pressure.js'

import { startupTiming } from '../src/server/startup-timing.js'
import { createHash, generateKeyPairSync, sign as cryptoSign, type KeyObject } from 'node:crypto'
import { resolveUpstreamNames } from '../agent-env-mcp-server/src/federation/names.js'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { canonicalJson } from '../agent-env-mcp-server/src/lib/canonical.js'
import { AUTO_UPDATE_MAX_ARCHIVE_BYTES, AUTO_UPDATE_MAX_ATTEMPTS, AutoUpdateManager, updateCommandError, type AutoUpdateDeps } from '../src/server/auto-update.js'
import { runUpdateCommand } from '../agent-env-mcp-server/src/update-cli.js'
import { releaseKeyIdFor, type TrustedReleaseKey } from '../src/server/release-manifest.js'
import { UpstreamStore } from '../agent-env-mcp-server/src/federation/store.js'
import type { RawPinnedResponse, SsrfOptions } from '../agent-env-mcp-server/src/lib/ssrf.js'

{
  const log: unknown[] = []
  let free = 6
  let calls = 0
  const probe = storagePressure('/privatefixture', async () => {
    calls++
    if (free < 0) throw new Error('privatefixture')
    return { blocks: 100, bsize: 4096, bavail: free }
  }, line => log.push(line))
  const [first, second] = await Promise.all([probe(), probe()])
  assert.equal(calls, 1)
  assert.deepEqual(first, { status: 'ok', totalBytes: 409600, availableBytes: 24576 })
  assert.deepEqual(first, second)
  for (free of [5, 4, 1, 0, -1, 101, 9]) await probe()
  assert.deepEqual(log, [
    { level: 'warning', msg: 'storage_pressure', status: 'low' },
    { level: 'error', msg: 'storage_pressure', status: 'critical' },
    { level: 'warning', msg: 'storage_pressure', status: 'unknown' },
    { level: 'info', msg: 'storage_pressure', status: 'ok' },
  ])
  console.log('PASS storage pressure thresholds, transition logs, failures and concurrent reads')
}

function testConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: process.cwd(),
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    sandboxDir: join(home, 'sandbox'),
    tracesDir: join(home, 'traces'),
    handoversDir: join(home, 'handovers'),
    snapshotsDir: join(home, 'snapshots'),
    appsDir: join(home, 'apps'),
    browserDir: join(home, 'browser'),
    sourcesCacheDir: join(home, 'sources-cache'),
    tokensFile: join(home, 'tokens.json'),
    appsFile: join(home, 'apps.json'),
    sourcesFile: join(home, 'sources.json'),
    tasksFile: join(home, 'tasks.json'),
    secretsFile: join(home, 'secrets.json'),
    graphFile: join(home, 'graph.json'),
    embeddingsFile: join(home, 'embeddings.json'),
    policiesFile: join(home, 'policies.json'),
    approvalsFile: join(home, 'approvals.json'),
    reflectionsFile: join(home, 'reflections.json'),
    evalsFile: join(home, 'evals.json'),
    runsFile: join(home, 'runs.json'),
    pagesDeploymentsFile: join(home, 'cloudflare-pages.json'),
    databasesDir: join(home, 'databases'),
    mcpBridgeFile: join(home, 'mcp-bridge.json'),
    automationsFile: join(home, 'automations.json'),
    inferenceProvidersFile: join(home, 'inference-providers.json'),
    inferenceTimeoutMs: 30_000,
    ragIndexFile: join(home, 'rag-index.json'),
    testRunsDir: join(home, 'test-runs'),
    outcomesFile: join(home, 'outcomes', 'outcomes.jsonl'),
    groundedReflectionsFile: join(home, 'reflections', 'grounded.jsonl'),
    promotionsFile: join(home, 'promotions', 'promotions.jsonl'),
    candidatesFile: join(home, 'trajectories', 'candidates.jsonl'),
    goldenTasksDir: join(home, 'golden', 'tasks'),
    goldenRunsFile: join(home, 'golden', 'runs.jsonl'),
    goldenScheduleFile: join(home, 'golden', 'schedule.json'),
    pricesFile: join(home, 'routing', 'prices.json'),
    routesFile: join(home, 'routing', 'routes.jsonl'),
    receiptsFile: join(home, 'routing', 'receipts.jsonl'),
    budgetsFile: join(home, 'budgets.json'),
    budgetsJournalFile: join(home, 'budgets.jsonl'),
    adviceFile: join(home, 'optimization', 'advice.jsonl'),
    consentsFile: join(home, 'consents', 'consents.jsonl'),
    irreversibleGuard: false,
    accessMode: 'write',
    minRoutingTokens: 1_000,
    routingOverheadUsd: 0.00002,
    workflowsFile: join(home, 'workflows.json'),
    promptsFile: join(home, 'prompts.json'),
    orchestratorFile: join(home, 'orchestrator.json'),
    goalsFile: join(home, 'goals.json'),
    artifactsDir: join(home, 'artifacts'),
    guardConfigFile: join(home, 'context-guard.json'),
    browserSessionTtlMs: 300_000,
    maxBrowserSessions: 3,
    cloudflareApiBase: 'https://api.cloudflare.com/client/v4',
    cloudflareApiToken: '',
    cloudflareAccountId: '',
    cloudflareTimeoutMs: 30_000,
    uiToken: '',
    authMaxFailures: 10,
    authLockMs: 5 * 60_000,
  }
}

type ToolJson = Record<string, unknown>

interface OpenServer {
  stores: Awaited<ReturnType<typeof import('../agent-env-mcp-server/src/runtime.js').createUnifiedStores>>
  close: () => Promise<void>
  call: (name: string, args?: Record<string, unknown>) => Promise<ToolJson>
  readResume: () => Promise<Record<string, any>>
}

async function openServer(home: string, sessionId: string, agent: string): Promise<OpenServer> {
  const { createUnifiedStores, buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
  const { Client } = await import('@modelcontextprotocol/client')
  const { InMemoryTransport } = await import('@modelcontextprotocol/server')

  const stores = await createUnifiedStores(testConfig(home))
  const { server } = buildMcpServerInstance(stores, {
    sessionId,
    agent,
    enforcePolicyGates: false,
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'restart-continuity-client', version: '1.0.0' })
  await client.connect(clientTransport)

  const call = async (name: string, args: Record<string, unknown> = {}): Promise<ToolJson> => {
    const result = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean
      content?: Array<{ text?: string }>
    }
    const text = result.content?.[0]?.text ?? ''
    if (result.isError) throw new Error(`${name} failed: ${text}`)
    return JSON.parse(text) as ToolJson
  }

  const readResume = async (): Promise<Record<string, any>> => {
    const result = await client.readResource({ uri: 'agentenv://resume' })
    const text = String((result.contents[0] as { text?: string } | undefined)?.text ?? '')
    return JSON.parse(text) as Record<string, any>
  }

  const close = async (): Promise<void> => {
    await client.close().catch(() => undefined)
    await server.close().catch(() => undefined)
  }

  return { stores, close, call, readResume }
}

async function main(): Promise<void> {
  const diagnostic = updateCommandError([
    'npm error code ETIMEDOUT', 'npm error syscall connect', 'npm error errno -110',
    'npm error network request failed?token=private-value', 'npm notice New major version of npm available!',
    'npm notice To update run: npm install -g npm@12', 'npm notice',
    'npm error A complete log of this run can be found in: /staging/log',
  ].join('\r\n'))
  assert.match(diagnostic, /code ETIMEDOUT/)
  assert.match(diagnostic, /errno -110/)
  assert.doesNotMatch(diagnostic, /notice|private-value|staging/)
  assert.equal(updateCommandError('one\ntwo\nthree\nfour\n'), 'two | three | four')
  const buildFailure = updateCommandError([
    'Error: Cannot find native binding', "  Error: Cannot find module 'test-binding'?token=private-value",
    "  code: 'MODULE_NOT_FOUND',", '  }', '}', 'Node.js v22.23.4',
  ].join('\n'))
  assert.match(buildFailure, /Cannot find native binding/)
  assert.match(buildFailure, /MODULE_NOT_FOUND/)
  assert.doesNotMatch(buildFailure, /private-value|Node.js v/)
  const home = join('/tmp', `restart-continuity-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(home, { recursive: true })
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

  const sessionA = 'sess-restart-a'
  const agentA = 'restart-agent-a'
  const sessionB = 'sess-restart-b'
  const agentB = 'restart-agent-b'

  let projectId = ''
  let taskId = ''
  let taskCreatedAt = ''
  let taskUpdatedAt = ''
  let handoverId = ''
  let handoverCreatedAt = ''
  let handoverUpdatedAt = ''
  let planId = ''
  let planCreatedAt = ''
  let planUpdatedAt = ''
  let snapshotBefore: Record<string, any> = {}

  // ---- First process: write the plan, task and handover, repeat each save. ----
  const first = await openServer(home, sessionA, agentA)
  try {
    const project = await first.stores.orchestrator.createProject({
      name: 'R8a restart continuity',
      goal: 'Prove that work state survives a server restart',
      createdBy: agentA,
    })
    projectId = project.id

    const taskArgs = {
      title: 'Ship resume resource',
      note: 'Keep task, handover and last-worked-on pointer durable across restarts.',
      status: 'doing',
    }
    const task1 = (await first.call('task_add', taskArgs)).task as Record<string, any>
    taskId = task1.id
    taskCreatedAt = task1.createdAt
    taskUpdatedAt = task1.updatedAt
    assert.equal(task1.sessionId, sessionA, 'task stores the creating session ID')

    await sleep(15)
    const taskAgain = (await first.call('task_add', taskArgs)).task as Record<string, any>
    assert.equal(taskAgain.id, task1.id, 'repeated task_add returns the same task')
    assert.equal(taskAgain.createdAt, task1.createdAt, 'repeated task_add keeps createdAt')
    assert.equal(taskAgain.updatedAt, task1.updatedAt, 'repeated task_add keeps updatedAt')

    await sleep(15)
    const taskUpdated = await first.call('task_update', { id: taskId, ...taskArgs })
    assert.equal((taskUpdated.task as Record<string, any>).updatedAt, task1.updatedAt, 'no-op task_update keeps updatedAt')
    const taskList = await first.call('task_list', { detail: 'full' })
    assert.equal(taskList.count, 1, 'task board has one task, no duplicate')

    const handoverArgs = {
      title: 'R8a handover',
      summary: 'Resume resource is in place; verify restart continuity.',
      done: ['Added resume pointer store', 'Added agentenv://resume'],
      next: ['Run restart test', 'Push and check CI'],
      blockers: [],
      artifacts: ['console/agent-env-mcp-server/src/store/resume.ts'],
    }
    const handover1 = (await first.call('handover_save', handoverArgs)).handover as Record<string, any>
    handoverId = handover1.id
    handoverCreatedAt = handover1.createdAt
    handoverUpdatedAt = handover1.updatedAt
    assert.equal(handover1.sessionId, sessionA)

    await sleep(15)
    const handoverAgain = (await first.call('handover_save', handoverArgs)).handover as Record<string, any>
    assert.equal(handoverAgain.id, handover1.id, 'repeated handover_save returns the same handover')
    assert.equal(handoverAgain.createdAt, handoverCreatedAt, 'repeated handover_save keeps createdAt')
    assert.equal(handoverAgain.updatedAt, handoverUpdatedAt, 'repeated handover_save keeps updatedAt')
    const handoverList = await first.call('handover_list', { limit: 20 })
    assert.equal(handoverList.count, 1, 'handover list has one entry, no duplicate')

    const planArgs = {
      projectId,
      planTitle: 'Signed resume continuity plan',
      planSummary: 'Persist the resume pointer and read it back after a restart.',
      proposedSteps: [
        { action: 'Write the durable resume pointer', toolName: 'task_add', expectedOutcome: 'Pointer and task on disk' },
        { action: 'Read agentenv://resume after restart', toolName: 'handover_list', expectedOutcome: 'Same IDs and timestamps' },
      ],
      targetPaths: ['console/agent-env-mcp-server/src/store/resume.ts'],
    }
    const plan1 = (await first.call('orchestrator_submit_task_plan', planArgs)).review as Record<string, any>
    planId = plan1.id
    planCreatedAt = plan1.createdAt
    planUpdatedAt = plan1.updatedAt
    assert.equal(plan1.authorSessionId, sessionA, 'plan stores the submitting session ID')

    await sleep(15)
    const planAgain = (await first.call('orchestrator_submit_task_plan', planArgs)).review as Record<string, any>
    assert.equal(planAgain.id, planId, 'repeated plan submit returns the same review')
    assert.equal(planAgain.version, plan1.version, 'repeated plan submit keeps the version')
    assert.equal(planAgain.createdAt, planCreatedAt, 'repeated plan submit keeps createdAt')
    assert.equal(planAgain.updatedAt, planUpdatedAt, 'repeated plan submit keeps updatedAt')
    assert.equal(planAgain.planSha256, plan1.planSha256)
    assert.equal((await first.stores.orchestrator.listTaskPlanReviews(projectId)).length, 1, 'one task plan, no duplicate')

    snapshotBefore = await first.readResume()
    assert.equal(snapshotBefore.lastWorkedOn.sessionId, sessionA)
    assert.equal(snapshotBefore.lastWorkedOn.action, 'plan_save')
    assert.equal(snapshotBefore.lastWorkedOn.id, planId)
    assert.equal(snapshotBefore.lastPlan.source, 'orchestrator')
    assert.equal(snapshotBefore.lastPlan.id, planId)
    assert.equal(snapshotBefore.lastPlan.sessionId, sessionA)
    assert.equal(snapshotBefore.lastPlan.title, planArgs.planTitle)
    assert.equal(snapshotBefore.lastHandover.id, handoverId)
    assert.equal(snapshotBefore.lastHandover.sessionId, sessionA)
    assert.equal(snapshotBefore.lastHandover.updatedAt, handoverUpdatedAt)
    assert.equal(snapshotBefore.activeTask.id, taskId)
    assert.equal(snapshotBefore.activeTask.status, 'doing')
    assert.equal(snapshotBefore.activeTask.sessionId, sessionA)
    assert.equal(snapshotBefore.activeTask.updatedAt, taskUpdatedAt)
  } finally {
    await first.close()
  }

  // ---- Second process: reopen the same home in a new session. ----
  const second = await openServer(home, sessionB, agentB)
  try {
    const snapshotAfter = await second.readResume()
    const { _untrustedContent: beforeMarker, ...beforeData } = snapshotBefore
    const { _untrustedContent: afterMarker, ...afterData } = snapshotAfter
    assert.deepEqual(afterData, beforeData, 'resume snapshot is identical after the restart')
    assert.equal(afterMarker?.dataOnly, true, 'resume resource crosses the untrusted boundary')
    assert.equal(afterMarker?.source, 'resource:resume')
    assert.equal(afterMarker?.hash, beforeMarker?.hash, 'resume content hash is stable across restart')

    const taskListAfter = await second.call('task_list', { detail: 'full' })
    assert.equal(taskListAfter.count, 1, 'restart keeps one task, no duplicate')
    const taskAfter = (taskListAfter.tasks as Array<Record<string, any>>)[0]
    assert.equal(taskAfter.id, taskId)
    assert.equal(taskAfter.createdAt, taskCreatedAt)
    assert.equal(taskAfter.updatedAt, taskUpdatedAt)
    assert.equal(taskAfter.sessionId, sessionA)

    const handoverListAfter = await second.call('handover_list', { limit: 20 })
    assert.equal(handoverListAfter.count, 1, 'restart keeps one handover, no duplicate')
    const handoverAfter = (handoverListAfter.handovers as Array<Record<string, any>>)[0]
    assert.equal(handoverAfter.id, handoverId)
    assert.equal(handoverAfter.createdAt, handoverCreatedAt)
    assert.equal(handoverAfter.updatedAt, handoverUpdatedAt)

    const plansAfter = await second.stores.orchestrator.listTaskPlanReviews(projectId)
    assert.equal(plansAfter.length, 1, 'restart keeps one plan, no duplicate')
    assert.equal(plansAfter[0].id, planId)
    assert.equal(plansAfter[0].createdAt, planCreatedAt)
    assert.equal(plansAfter[0].updatedAt, planUpdatedAt)
    assert.equal(plansAfter[0].authorSessionId, sessionA)

    // A resumed session can keep working without duplicating the task; the
    // pointer moves to the new session while the record timestamps stay put.
    const resumedUpdate = await second.call('task_update', { id: taskId, status: 'doing' })
    assert.equal((resumedUpdate.task as Record<string, any>).id, taskId)
    const snapshotResumed = await second.readResume()
    assert.equal(snapshotResumed.lastWorkedOn.sessionId, sessionB)
    assert.equal(snapshotResumed.lastWorkedOn.id, taskId)
    assert.equal((await second.call('task_list', { detail: 'full' })).count, 1, 'resumed update adds no duplicate')
  } finally {
    await second.close()
    // Background store writers can finish one more file right after close();
    // ENOTEMPTY on a recursive rm is retried by Node when maxRetries is set.
    await rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  }

  await runAutoUpdateTests()
  await runFederationUpstreamRestartTests()
  await runFederationUpstreamReplicaTests()
  await runFederationUpstreamProbeRestartTests()
  await runFederationUpstreamListenReprobeTests()
  process.stdout.write('RESTART CONTINUITY SUITE PASSED\n')
}

/** R358: upstream records load from disk without blocking server start or using the network. */
async function runFederationUpstreamRestartTests(): Promise<void> {
  const dir = join('/tmp', `federation-restart-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(dir, { recursive: true })
  const ENV_VAR = 'UPSTREAM_RESTART_TOKEN'
  const CANARY = 'sk-r358-restart-CANARY-4c2b'
  const previousEnv = process.env[ENV_VAR]
  process.env[ENV_VAR] = CANARY
  try {
    const cfg = testConfig(dir)
    const noDns = async (): Promise<Array<{ address: string; family: number }>> => {
      throw new Error('upstream load must not resolve DNS')
    }
    const first = new UpstreamStore(cfg, { resolveHost: noDns })
    assert.equal(first.start(), undefined, 'store start() must not block server start')
    const created = await first.upsert({
      name: 'uprestart',
      url: 'https://93.184.216.34/mcp',
      transport: 'streamable-http',
      auth: { header: 'Authorization', envVar: ENV_VAR, prefix: 'Bearer ' },
    })
    assert.equal(created.created, true)
    assert.equal(created.record.status, 'probing')
    const disabled = await first.upsert({
      name: 'updisabled',
      url: 'https://93.184.216.34:443/mcp',
      transport: 'streamable-http',
      enabled: false,
    })
    assert.equal(disabled.created, true)
    assert.equal(disabled.record.status, 'disabled')
    const disk = await readFile(join(dir, 'upstreams.json'), 'utf8')
    assert.ok(!disk.includes(CANARY), 'the secret value must not reach disk')
    assert.ok(disk.includes(ENV_VAR), 'the env var name is stored')

    const snapshotPath = join(dir, 'test-probe-snapshot.json')
    const lists = [{ name: created.record.name, tools: [{ name: 'find' }, { name: 'find' }] },
      { name: 'docs', tools: [{ name: 'help' }] }]
    await writeFile(snapshotPath, JSON.stringify(resolveUpstreamNames(lists)))
    const second = new UpstreamStore(cfg, { resolveHost: noDns })
    assert.equal(second.start(), undefined, 'restart start() must not block')
    const loaded = await second.list()
    assert.equal(loaded.length, 2, 'both records survive a restart')
    const probe = loaded.find((record) => record.name === 'uprestart')
    assert.ok(probe, 'enabled record is loaded')
    assert.equal(probe.id, created.record.id)
    const replay = resolveUpstreamNames([lists[1], { name: probe.name, tools: lists[0].tools }])
    assert.equal(JSON.stringify(replay), await readFile(snapshotPath, 'utf8'))
    assert.equal(replay[1].tools[1].resolvedName, 'uprestart__find__2')
    assert.equal(probe.status, 'probing')
    assert.equal(probe.createdAt, created.record.createdAt)
    assert.equal(probe.auth?.envVar, ENV_VAR)
    assert.equal(JSON.stringify(loaded).includes(CANARY), false, 'loaded records carry no secret value')
    assert.equal(loaded.find((record) => record.name === 'updisabled')?.status, 'disabled')
    // Independent instances share a file lock, but each has already loaded
    // the same original state. A later write must not resurrect a deletion.
    await first.remove(disabled.record.id)
    const added = await second.upsert({
      name: 'newdocs', url: 'https://93.184.216.34/mcp', transport: 'streamable-http',
    })
    const reopened = new UpstreamStore(cfg, { resolveHost: noDns })
    assert.equal(await reopened.get(disabled.record.id), null, 'a stale writer resurrected a removed upstream')
    assert.equal((await first.get(added.record.id))?.name, 'newdocs')
    await Promise.all(['docsone', 'docstwo'].map((name, index) =>
      (index ? second : first).upsert({ name, url: 'https://93.184.216.34/mcp', transport: 'streamable-http' })))
    assert.deepEqual((await reopened.list()).map(record => record.name).sort(),
      ['docsone', 'docstwo', 'newdocs', 'uprestart'])
    console.log('PASS federation upstream restart: records load from disk without blocking start or network')
  } finally {
    if (previousEnv === undefined) delete process.env[ENV_VAR]
    else process.env[ENV_VAR] = previousEnv
    await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  }
}

/** T122 / R380: two store instances see each other's writes without a restart. */
async function runFederationUpstreamReplicaTests(): Promise<void> {
  const dir = join('/tmp', `federation-replica-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(dir, { recursive: true })
  const ENV_VAR = 'UPSTREAM_REPLICA_TOKEN'
  const CANARY = 'sk-r380-replica-CANARY-9a7c'
  const previousEnv = process.env[ENV_VAR]
  process.env[ENV_VAR] = CANARY
  let releaseHold: () => void = () => undefined
  let holdGate: Promise<void> | null = null
  let onInitialize: () => void = () => undefined
  const json = (payload: unknown): RawPinnedResponse => ({
    status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' },
    body: Buffer.from(JSON.stringify(payload)),
  })
  const transport: NonNullable<SsrfOptions['transport']> = async (_url, _pinned, init) => {
    const parsed = JSON.parse(init.body || '{}') as { id?: number; method?: string }
    const method = parsed.method ?? ''
    if (method === 'initialize') {
      onInitialize()
      if (holdGate) await holdGate
      return json({
        jsonrpc: '2.0', id: parsed.id,
        result: { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'fake-r380', version: '1' } },
      })
    }
    if (method === 'notifications/initialized') return { status: 202, statusText: 'Accepted', headers: {}, body: Buffer.alloc(0) }
    if (method === 'tools/list') return json({ jsonrpc: '2.0', id: parsed.id, result: { tools: [{
      name: 'lookup', description: 'Find docs', inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
    }] } })
    throw new Error(`unexpected fake upstream method ${method}`)
  }
  try {
    const cfg = testConfig(dir)
    const noDns = async (): Promise<Array<{ address: string; family: number }>> => {
      throw new Error('store operations must not resolve DNS')
    }
    const publicDns = async (): Promise<Array<{ address: string; family: number }>> => [{ address: '93.184.216.34', family: 4 }]
    const a = new UpstreamStore(cfg, { resolveHost: noDns })
    const b = new UpstreamStore(cfg, { resolveHost: publicDns, probe: { transport, env: {} } })
    assert.equal(a.start(), undefined, 'instance A start() must not block')
    assert.equal(b.start(), undefined, 'instance B start() must not block')

    const baseUrl = 'https://93.184.216.34/mcp'
    const auth = { header: 'Authorization' as const, envVar: ENV_VAR, prefix: 'Bearer ' }
    const created = await a.upsert({ name: 'replicaone', url: baseUrl, transport: 'streamable-http', auth })
    assert.equal((await b.get(created.record.id))?.name, 'replicaone', 'instance B sees the create without restart')
    assert.equal((await b.list()).length, 1)
    assert.equal((await b.publicCatalog())[0]?.auth?.envVar, ENV_VAR)

    const updated = await a.upsert({
      name: 'replicaone', url: baseUrl, transport: 'streamable-http',
      auth: { header: 'X-API-Key', envVar: ENV_VAR },
    })
    const seenUpdate = await b.get(created.record.id)
    assert.equal(seenUpdate?.auth?.header, 'X-API-Key', 'instance B sees the auth metadata update without restart')
    assert.equal(seenUpdate?.status, 'probing')
    assert.equal(seenUpdate?.updatedAt, updated.record.updatedAt)

    await a.upsert({ name: 'replicaone', url: baseUrl, transport: 'streamable-http', auth: { header: 'X-API-Key', envVar: ENV_VAR }, enabled: false })
    const seenDisable = await b.get(created.record.id)
    assert.equal(seenDisable?.enabled, false, 'instance B sees the disable without restart')
    assert.equal(seenDisable?.status, 'disabled')

    const diskAfterAuth = await readFile(join(dir, 'upstreams.json'), 'utf8')
    assert.equal(diskAfterAuth.includes(CANARY), false, 'the secret value must not reach disk')
    assert.ok(diskAfterAuth.includes(ENV_VAR))
    assert.equal(JSON.stringify(await b.list()).includes(CANARY), false, 'instance B responses carry no secret value')
    assert.equal(JSON.stringify(await b.publicCatalog()).includes(CANARY), false)

    await a.remove(created.record.id)
    assert.equal(await b.get(created.record.id), null, 'instance B sees the delete without restart')
    assert.equal((await b.list()).length, 0)

    // A concurrent delete must win over an in-flight probe from another instance.
    const race = await a.upsert({ name: 'replicarace', url: baseUrl, transport: 'streamable-http' })
    let resolveStarted!: () => void
    const started = new Promise<void>(resolve => { resolveStarted = resolve })
    holdGate = new Promise<void>(resolve => { releaseHold = resolve })
    onInitialize = resolveStarted
    const probeRun = b.probe(race.record.id)
    await started
    await a.remove(race.record.id)
    releaseHold()
    releaseHold = () => undefined
    holdGate = null
    onInitialize = () => undefined
    await assert.rejects(() => probeRun, /Upstream changed/, 'the in-flight probe must fail after the other instance deleted the record')
    const reopened = new UpstreamStore(cfg, { resolveHost: noDns })
    assert.equal(await reopened.get(race.record.id), null, 'the deleted record is not resurrected')
    assert.deepEqual((await reopened.list()).map(record => record.name).sort(), [])

    // The 10-record cap applies across both instances.
    for (let i = 0; i < 10; i += 1) {
      const writer = i % 2 ? b : a
      await writer.upsert({ name: `replica${i}`, url: baseUrl, transport: 'streamable-http' })
    }
    assert.equal((await b.list()).length, 10)
    await assert.rejects(
      () => b.upsert({ name: 'replicaextra', url: baseUrl, transport: 'streamable-http' }),
      /At most 10 upstream records/,
      'instance B sees the full 10-record limit set by both instances',
    )
    const disk = JSON.parse(await readFile(join(dir, 'upstreams.json'), 'utf8')) as {
      version: number
      upstreams: Array<{ name: string }>
    }
    assert.equal(disk.version, 1, 'upstream store file version stays 1')
    assert.equal(disk.upstreams.length, 10)
    assert.equal(JSON.stringify(disk).includes(CANARY), false)
    console.log('PASS federation replica visibility: instance B sees create/update/disable/delete without restart, concurrent delete wins, 10-record cap and no secret on disk or responses')
  } finally {
    releaseHold()
    holdGate = null
    onInitialize = () => undefined
    if (previousEnv === undefined) delete process.env[ENV_VAR]
    else process.env[ENV_VAR] = previousEnv
    await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  }
}

/** R361: restart re-probes enabled records without blocking, keeps pin/names, drift stays degraded. */
async function runFederationUpstreamProbeRestartTests(): Promise<void> {
  const dir = join('/tmp', `federation-probe-restart-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(dir, { recursive: true })
  const URL = 'https://docs.example.com/mcp'
  const resolveHost = async (): Promise<Array<{ address: string; family: number }>> => [{ address: '93.184.216.34', family: 4 }]
  let description = 'Find docs'
  let hold: { promise: Promise<void>; started: () => void } | null = null
  const calls: string[] = []
  const json = (payload: unknown, extraHeaders: Record<string, string> = {}): RawPinnedResponse => ({
    status: 200, statusText: 'OK', headers: { 'content-type': 'application/json', ...extraHeaders },
    body: Buffer.from(JSON.stringify(payload)),
  })
  const transport: NonNullable<SsrfOptions['transport']> = async (_url, _pinned, init) => {
    const body = init.body ?? ''
    const parsed = JSON.parse(body || '{}') as { id?: number; method?: string }
    calls.push(parsed.method ?? '')
    if (hold) { hold.started(); await hold.promise }
    if (parsed.method === 'notifications/initialized') return { status: 202, statusText: 'Accepted', headers: {}, body: Buffer.alloc(0) }
    if (parsed.method === 'initialize') return json({
      jsonrpc: '2.0', id: parsed.id,
      result: { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'fake-r361', version: '1' } },
    }, { 'mcp-session-id': 'sess-r361-restart' })
    return json({ jsonrpc: '2.0', id: parsed.id, result: { tools: [{
      name: 'lookup', description, inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
    }] } })
  }
  try {
    const store1 = new UpstreamStore({ home: dir }, { resolveHost, probe: { transport, env: {} } })
    const created = await store1.upsert({ name: 'docs', url: URL, transport: 'streamable-http' })
    const id = created.record.id
    const ready = await store1.probe(id)
    assert.equal(ready.status, 'ready')
    const pin = ready.pin
    assert.match(pin ?? '', /^[a-f0-9]{64}$/)
    const names = (await store1.get(id))?.snapshot?.tools.map(tool => tool.resolvedName)
    assert.deepEqual(names, ['docs__lookup'])

    // Restart: start() returns without reading network; the background probe is held while status is probing.
    let releaseHold!: () => void
    let startedHold!: () => void
    const held = new Promise<void>(resolve => { releaseHold = resolve })
    const started = new Promise<void>(resolve => { startedHold = resolve })
    hold = { promise: held, started: startedHold }
    const store2 = new UpstreamStore({ home: dir }, { resolveHost, probe: { transport, env: {} } })
    assert.equal(store2.start(), undefined, 'restart start() must not block')
    const pending = store2.reprobeEnabled()
    await started
    let settled = false
    void pending.then(() => { settled = true })
    await new Promise<void>(resolve => setImmediate(resolve))
    assert.equal(settled, false, 'background reprobe must not block start or the caller')
    const during = await store2.get(id)
    assert.equal(during?.status, 'probing', 'enabled record is probing while the background probe is in flight')
    releaseHold()
    await pending
    hold = null
    const after = await store2.get(id)
    assert.equal(after?.status, 'ready')
    assert.equal(after?.pin, pin, 'same pin survives the restart probe')
    assert.deepEqual(after?.snapshot?.tools.map(tool => tool.resolvedName), names, 'same resolved names survive restart')

    // Changed digest after restart stays degraded until the owner approves the new digest.
    description = 'Find docs changed beyond preview'
    const store3 = new UpstreamStore({ home: dir }, { resolveHost, probe: { transport, env: {} } })
    await store3.reprobeEnabled()
    const drifted = await store3.get(id)
    assert.equal(drifted?.status, 'degraded', 'changed digest stays degraded after restart')
    assert.equal(drifted?.pin, pin, 'old pin stays until approved')
    assert.equal(drifted?.pendingDigest !== undefined, true)
    assert.notEqual(drifted?.pendingDigest, pin)
    const approved = await store3.probe(id, drifted!.pendingDigest)
    assert.equal(approved.status, 'ready')
    assert.equal(approved.pin, drifted?.pendingDigest)
    assert.equal(approved.driftDetected, false)
    const final = await store3.get(id)
    assert.equal(final?.status, 'ready')
    assert.equal(final?.pin, approved.pin)
    assert.deepEqual(final?.snapshot?.tools.map(tool => tool.resolvedName), ['docs__lookup'])
    assert.ok(calls.includes('tools/list'))
    console.log('PASS federation probe restart: background probe non-blocking, same pin/names kept, changed digest stays degraded, approveDigest restores ready')
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  }
}

/** T121 / R378: the real listen path starts one background reprobe per enabled record. */
async function runFederationUpstreamListenReprobeTests(): Promise<void> {
  const dir = join('/tmp', `federation-listen-reprobe-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(dir, { recursive: true })
  const docsUrl = 'https://docs.example.com/mcp'
  const driftUrl = 'https://drift.example.com/mcp'
  const disabledUrl = 'https://disabled.example.com/mcp'
  const resolveHost = async (): Promise<Array<{ address: string; family: number }>> => [{ address: '93.184.216.34', family: 4 }]
  let driftDescription = 'Find docs'
  const calls: Array<{ host: string; method: string }> = []
  const toolsLists = new Map<string, number>()
  let holdGate: Promise<void> | null = null
  let releaseHold: () => void = () => undefined
  let startedCount = 0
  let onProbeStarted: () => void = () => undefined
  const json = (payload: unknown): RawPinnedResponse => ({
    status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' },
    body: Buffer.from(JSON.stringify(payload)),
  })
  const transport: NonNullable<SsrfOptions['transport']> = async (url, _pinned, init) => {
    const host = new URL(String(url)).hostname
    const parsed = JSON.parse(init.body || '{}') as { id?: number; method?: string }
    const method = parsed.method ?? ''
    calls.push({ host, method })
    if (method === 'notifications/initialized') return { status: 202, statusText: 'Accepted', headers: {}, body: Buffer.alloc(0) }
    if (method === 'initialize') return json({
      jsonrpc: '2.0', id: parsed.id,
      result: { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: host, version: '1' } },
    })
    if (method === 'tools/list') {
      toolsLists.set(host, (toolsLists.get(host) ?? 0) + 1)
      if (holdGate && (host === 'docs.example.com' || host === 'drift.example.com')) {
        startedCount += 1
        if (startedCount >= 2) onProbeStarted?.()
        await holdGate
      }
      const description = host === 'drift.example.com' ? driftDescription : 'Find docs'
      return json({ jsonrpc: '2.0', id: parsed.id, result: { tools: [{
        name: 'lookup', description, inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
      }] } })
    }
    throw new Error(`unexpected fake upstream method ${method}`)
  }
  const upstreamOptions = { resolveHost, probe: { transport, env: {} } }
  const store = new UpstreamStore({ home: dir }, upstreamOptions)
  let appObj: Awaited<ReturnType<typeof import('../server.js').createMcpAioApp>> | null = null
  let server: ReturnType<typeof createServer> | null = null
  try {
    const docs = await store.upsert({ name: 'docs', url: docsUrl, transport: 'streamable-http' })
    const drift = await store.upsert({ name: 'drift', url: driftUrl, transport: 'streamable-http' })
    const disabled = await store.upsert({ name: 'disabled', url: disabledUrl, transport: 'streamable-http', enabled: false })
    const docsReady = await store.probe(docs.record.id)
    const driftReady = await store.probe(drift.record.id)
    assert.equal(docsReady.status, 'ready')
    assert.equal(driftReady.status, 'ready')
    const docsPin = docsReady.pin
    const driftPin = driftReady.pin
    assert.ok(docsPin && driftPin)
    driftDescription = 'Find docs changed beyond preview'
    calls.length = 0
    toolsLists.clear()

    const { createMcpAioApp, listenWithUpstreamReprobe, consoleBindHost } = await import('../server.js')
    const warnings: string[] = []
    const fast = startupTiming(() => 4999, message => warnings.push(message))
    fast('listen')
    assert.equal(warnings.length, 0)
    let clock = 200
    const phase = startupTiming(() => clock, message => warnings.push(message))
    phase('modules')
    appObj = await createMcpAioApp(testConfig(dir), {
      disableScheduler: true,
      upstreams: upstreamOptions,
      startupPhase: label => { clock += 100; phase(label) },
    })
    phase('routes')
    clock = 5000
    phase('listen')
    phase('listen')
    assert.equal(warnings.length, 1)
    const startup = JSON.parse(warnings[0]!)
    assert.equal(startup.msg, 'console_startup_slow')
    assert.equal(startup.durationMs, 5000)
    assert.deepEqual(startup.phasesMs, {
      modules: 200, home: 100, migration: 100, setup: 100, init: 100, integrity: 100,
      seed: 100, extensions: 100, routes: 0, listen: 4100,
    })
    assert.equal(calls.length, 0, 'creating the app and store start must not probe')
    let resolveStarted!: () => void
    const started = new Promise<void>(resolve => { resolveStarted = resolve })
    onProbeStarted = resolveStarted
    holdGate = new Promise<void>(resolve => { releaseHold = resolve })
    server = createServer(appObj.app)
    assert.equal(consoleBindHost({}), '0.0.0.0')
    const bindHost = consoleBindHost({ AGENT_ENV_BIND_HOST: '127.0.0.1' })
    listenWithUpstreamReprobe(server, 0, bindHost, appObj.stores.upstreams)
    await once(server, 'listening')
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    assert.equal(address.address, '127.0.0.1', 'the managed console must bind only to loopback')
    const base = `http://127.0.0.1:${address.port}`
    await Promise.race([started, new Promise<never>((_, reject) => {
      const timer = setTimeout(() => reject(new Error('background reprobe did not start after listen')), 2000)
      timer.unref?.()
    })])
    assert.equal(startedCount, 2, 'one background probe starts for each enabled record')
    const docsDuring = await appObj.stores.upstreams.get(docs.record.id)
    const driftDuring = await appObj.stores.upstreams.get(drift.record.id)
    assert.equal(docsDuring?.status, 'probing')
    assert.equal(driftDuring?.status, 'probing')
    const health = await fetch(`${base}/api/health`)
    const healthBody = (await health.json()) as { ok?: boolean }
    assert.equal(health.status, 200, 'health must answer while background probes are held')
    assert.equal(healthBody.ok, true)
    assert.equal(calls.some(call => call.host === 'disabled.example.com'), false, 'disabled record must be skipped')
    assert.equal(toolsLists.get('disabled.example.com') ?? 0, 0)
    releaseHold()
    releaseHold = () => undefined
    holdGate = null
    const deadline = Date.now() + 5000
    let finalDocs = await appObj.stores.upstreams.get(docs.record.id)
    let finalDrift = await appObj.stores.upstreams.get(drift.record.id)
    while ((finalDocs?.status === 'probing' || finalDrift?.status === 'probing') && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10))
      finalDocs = await appObj.stores.upstreams.get(docs.record.id)
      finalDrift = await appObj.stores.upstreams.get(drift.record.id)
    }
    assert.notEqual(finalDocs?.status, 'probing', 'docs background reprobe must finish')
    assert.notEqual(finalDrift?.status, 'probing', 'drift background reprobe must finish')
    assert.equal(finalDocs?.status, 'ready')
    assert.equal(finalDocs?.pin, docsPin, 'same pin survives the real listen reprobe')
    assert.deepEqual(finalDocs?.snapshot?.tools.map(tool => tool.resolvedName), ['docs__lookup'])
    assert.equal(finalDrift?.status, 'degraded', 'changed digest stays degraded after the real listen reprobe')
    assert.equal(finalDrift?.pin, driftPin, 'old pin stays until approved')
    assert.ok(finalDrift?.pendingDigest && finalDrift.pendingDigest !== driftPin)
    assert.equal(finalDrift?.failure, 'digest_drift')
    assert.equal(toolsLists.get('docs.example.com'), 1, 'exactly one background probe per enabled record')
    assert.equal(toolsLists.get('drift.example.com'), 1, 'exactly one background probe per enabled record')
    assert.equal(toolsLists.get('disabled.example.com') ?? 0, 0)
    assert.equal(calls.filter(call => call.host === 'docs.example.com' && call.method === 'initialize').length, 1)
    const disk = JSON.parse(await readFile(join(dir, 'upstreams.json'), 'utf8')) as {
      version: number
      upstreams: Array<{ id: string; status: string }>
    }
    assert.equal(disk.version, 1, 'upstream store file version stays 1')
    assert.equal(disk.upstreams.find(record => record.id === disabled.record.id)?.status, 'disabled')
    console.log('PASS federation listen reprobe: health answers while probes are held, one probe per enabled record, disabled skipped, same pin/names and drift degraded')
  } finally {
    releaseHold()
    holdGate = null
    onProbeStarted = () => undefined
    if (server) {
      server.closeAllConnections?.()
      if (server.listening) await new Promise<void>(resolve => server!.close(() => resolve()))
    }
    if (appObj) await appObj.stopBackground().catch(() => undefined)
    await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  }
}

/** R148: auto-update unit and process tests with a mocked GitHub and build. */
async function runAutoUpdateTests(): Promise<void> {
  const root = join('/tmp', `auto-update-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(root, { recursive: true })
  const previousUiToken = process.env.AGENT_ENV_UI_TOKEN
  process.env.AGENT_ENV_UI_TOKEN = 'ui-secret-token-value-123456'
  try {
    const SHA_A = 'a'.repeat(40)
    const SHA_B = 'b'.repeat(40)
    const SHA_C = 'c'.repeat(40)
    const SHA_D = 'd'.repeat(40)
    const SHA_E = 'e'.repeat(40)
    const SHA_F = 'f'.repeat(40)
    const env = {
      AGENT_ENV_AUTO_UPDATE: '1',
      AGENT_ENV_AUTO_UPDATE_DIR: '',
      AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS: '12',
      AGENT_ENV_AUTO_UPDATE_BRANCH: 'main',
    }
    let nowMs = Date.parse('2026-12-17T10:00:00Z')

    type ManifestReply = {
      manifest?: string
      signature?: string
      manifestStatus?: number
      signatureStatus?: number
    }
    type HarnessOverrides = Partial<AutoUpdateDeps> & {
      enabled?: boolean
      failBuild?: boolean
      failHealth?: boolean
      rawEnv?: NodeJS.ProcessEnv
      manifestReply?: ManifestReply
      manifestFor?: (sha: string) => ManifestReply
      tarFor?: (sha: string) => { bytes?: Uint8Array; contentLength?: number } | undefined
      extractError?: string
      fetchExtra?: (url: string) => Response | null | Promise<Response | null>
    }

    const manifestSource: Record<string, string> = {
      'package.json': '{"name":"root","version":"0.1.73"}\n',
      'console/package.json': '{"name":"console","version":"0.1.73"}\n',
      'console/dist-server/server.mjs': '// built server\n',
    }
    const releaseKeyPair = generateKeyPairSync('ed25519')
    const otherReleaseKeyPair = generateKeyPairSync('ed25519')
    const releasePublicPem = releaseKeyPair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
    const releaseKeyId = releaseKeyIdFor(releasePublicPem)
    const trustedReleaseKeys: TrustedReleaseKey[] = [
      { keyId: releaseKeyId, publicKeyPem: releasePublicPem, status: 'active' },
    ]
    function buildManifest(sha: string, privateKey: KeyObject = releaseKeyPair.privateKey): ManifestReply {
      const files = Object.keys(manifestSource)
        .sort()
        .map((path) => {
          const bytes = Buffer.from(manifestSource[path]!, 'utf8')
          return { path, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length }
        })
      const manifest = {
        schemaVersion: 1,
        product: 'mcp-aio',
        version: '0.1.73',
        tag: 'v0.1.73',
        commit: sha,
        createdAt: '2026-12-20T00:00:00Z',
        algorithm: 'Ed25519',
        hashAlgorithm: 'SHA-256',
        keyId: releaseKeyId,
        treeDigest: createHash('sha256').update(canonicalJson(files)).digest('hex'),
        files,
      }
      const raw = canonicalJson(manifest)
      return {
        manifest: raw,
        signature: cryptoSign(null, Buffer.from(raw, 'utf8'), privateKey).toString('base64url'),
      }
    }

    type Counters = { fetch: string[]; extract: number; build: number; restart: number; health: number }
    function harness(name: string, shaRef: () => string, overrides: HarnessOverrides = {}) {
      const {
        enabled, failBuild, failHealth, rawEnv, manifestReply, manifestFor, tarFor, extractError, watch, fetchExtra, ...managerOverrides
      } = overrides
      const dir = join(root, name)
      const counters: Counters = { fetch: [], extract: 0, build: 0, restart: 0, health: 0 }
      const logs: string[] = []
      const restarts: string[] = []
      const fetchMock = (async (input: string | URL | Request) => {
        const url = String(input)
        counters.fetch.push(url)
        assert.ok(url.startsWith('https://'), `auto-update must only fetch HTTPS: ${url}`)
        if (fetchExtra) {
          const extra = await fetchExtra(url)
          if (extra) return extra
        }
        if (url.includes('/commits/')) {
          return new Response(JSON.stringify({ sha: shaRef() }), { status: 200, headers: { 'Content-Type': 'application/json' } })
        }
        if (url.includes('/tar.gz/')) {
          const sha = /\/tar\.gz\/([0-9a-f]{40})$/.exec(url)?.[1] ?? ''
          const tar = tarFor?.(sha)
          const headers: Record<string, string> = {}
          if (tar?.contentLength !== undefined) headers['content-length'] = String(tar.contentLength)
          return new Response((tar?.bytes ?? new Uint8Array([1, 2, 3])) as BodyInit, { status: 200, headers })
        }
        const manifestMatch = /\/([0-9a-f]{40})\/release-manifest\.json(\.sig)?$/.exec(url)
        if (manifestMatch) {
          const sha = manifestMatch[1]!
          const reply = manifestFor?.(sha) ?? manifestReply ?? {}
          const isSignature = Boolean(manifestMatch[2])
          const body = isSignature ? reply.signature : reply.manifest
          const status = isSignature
            ? (reply.signatureStatus ?? (body ? 200 : 404))
            : (reply.manifestStatus ?? (body ? 200 : 404))
          return body && status === 200
            ? new Response(body, { status: 200 })
            : new Response('not found', { status })
        }
        return new Response('not found', { status: 404 })
      }) as typeof globalThis.fetch
      const manager = new AutoUpdateManager(root, {
        env: rawEnv
          ? { ...rawEnv, AGENT_ENV_AUTO_UPDATE_DIR: dir }
          : { ...env, AGENT_ENV_AUTO_UPDATE_DIR: dir, AGENT_ENV_AUTO_UPDATE: enabled === false ? '0' : '1' } as NodeJS.ProcessEnv,
        now: () => nowMs,
        log: (line) => logs.push(line),
        fetch: fetchMock,
        freePort: async () => 0,
        extractTarball: async (_archive, destination) => {
          counters.extract += 1
          if (extractError) throw new Error(extractError)
          await mkdir(join(destination, 'console', 'dist-server'), { recursive: true })
          for (const [rel, content] of Object.entries(manifestSource)) {
            await writeFile(join(destination, ...rel.split('/')), content)
          }
        },
        runCommand: async (command, args, cwd) => {
          if (failBuild && cwd.endsWith('console') && args.includes('build')) {
            throw new Error('build failed ghp_secret123456 ui-secret-token-value-123456')
          }
          counters.build += 1
          void command
        },
        healthCheck: async ({ home }) => {
          assert.ok(home.startsWith(join(dir, 'tmp', 'probe-')))
          assert.deepEqual(await readdir(home), [])
          await writeFile(join(home, 'probe-state'), 'temporary')
          counters.health += 1
          if (failHealth) throw new Error('health endpoint returned 500')
        },
        watch: watch ?? (async () => undefined),
        restart: async ({ sha }) => {
          counters.restart += 1
          restarts.push(sha)
        },
        ...managerOverrides,
      })
      return { dir, manager, counters, logs, restarts }
    }
    const readState = async (dir: string) => JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')) as Record<string, any>
    const assertCleanState = async (dir: string, extra = ''): Promise<void> => {
      const raw = await readFile(join(dir, 'state.json'), 'utf8')
      assert.doesNotThrow(() => JSON.parse(raw), 'state.json must be complete JSON')
      assert.ok(!/\n\s+at /.test(`${raw}${extra}`), 'state and logs must not contain a stack trace')
      const tempFiles = (await readdir(dir)).filter((name) => name.endsWith('.tmp'))
      assert.deepEqual(tempFiles, [], 'atomic state write leaves no temporary file')
    }

    {
      const h = harness('concurrent', () => SHA_A)
      const [a, b] = await Promise.all([h.manager.checkOnce(), h.manager.checkOnce()])
      assert.equal(a.lastResult, 'success')
      assert.equal(b.currentSha, SHA_A)
      assert.equal(h.counters.restart, 1)
      assert.equal(h.counters.fetch.length, 4, 'commit, tarball, checksum lookup and the missing manifest check')
    }

    {
      const h = harness('stop-before-load', () => SHA_A, { initialDelayMs: 0 })
      h.manager.start()
      h.manager.start()
      h.manager.stop()
      await new Promise(resolve => setTimeout(resolve, 50))
      assert.equal(h.counters.fetch.length, 0)
    }

    {
      // A slow build leaves only 1 ms until the saved 12-hour deadline.
      let clock = nowMs
      let notify!: () => void
      const checkedAgain = new Promise<void>(resolve => { notify = resolve })
      let checks = 0
      const h = harness('deadline', () => {
        if (++checks === 2) notify()
        return SHA_A
      }, {
        now: () => clock,
        initialDelayMs: 1,
        restart: async () => { clock += 12 * 3_600_000 - 1 },
      })
      let timeout: NodeJS.Timeout | undefined
      try {
        h.manager.start()
        await Promise.race([checkedAgain, new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('missed saved update deadline')), 5000)
        })])
        h.manager.stop()
        await h.manager.checkOnce()
        assert.equal(checks, 2)
      } finally {
        clearTimeout(timeout)
        h.manager.stop()
      }
    }

    // The current link survives a missing or truncated state file. Never
    // remove and rebuild its target just because bookkeeping was lost.
    {
      const h = harness('lost-state', () => SHA_A)
      assert.equal((await h.manager.checkOnce()).lastResult, 'success')
      const marker = join(h.dir, 'versions', SHA_A, 'live-marker')
      await writeFile(marker, 'still serving')
      await writeFile(join(h.dir, 'state.json'), '{')
      const recovered = await h.manager.checkOnce()
      assert.equal(recovered.lastResult, 'idle')
      assert.equal(recovered.currentSha, SHA_A)
      assert.equal(await readFile(marker, 'utf8'), 'still serving')
      assert.equal(h.counters.restart, 1)
      assert.equal(h.counters.extract, 1)
      await assertCleanState(h.dir)
    }

    // A failed atomic rename must not leave .current-* symlinks behind.
    {
      const h = harness('blocked-link', () => SHA_A)
      await mkdir(join(h.dir, 'current'), { recursive: true })
      const failed = await h.manager.checkOnce()
      assert.equal(failed.lastResult, 'rollback')
      assert.deepEqual((await readdir(h.dir)).filter(name => name.startsWith('.current-')), [])
      assert.deepEqual(await readdir(join(h.dir, 'current')), [])
      assert.equal(h.counters.restart, 0)
    }

    // A cached rollback candidate must survive a failed download or build.
    {
      const h = harness('keep-rollback-cache', () => SHA_B, { failBuild: true })
      const cached = join(h.dir, 'versions', SHA_B)
      await mkdir(cached, { recursive: true })
      await writeFile(join(cached, 'marker'), 'previous build')
      const failed = await h.manager.checkOnce()
      assert.equal(failed.lastResult, 'rollback')
      assert.equal(await readFile(join(cached, 'marker'), 'utf8'), 'previous build')
      assert.deepEqual(await readdir(join(h.dir, 'tmp')), [])
    }

    // Re-check the link after the build, before replacing a version on disk.
    {
      const h = harness('changed-link', () => SHA_B, {
        runCommand: async (_command, args) => {
          if (!args.includes('build')) return
          const active = join(h.dir, 'versions', SHA_B)
          await mkdir(active, { recursive: true })
          await writeFile(join(active, 'marker'), 'active')
          await symlink(`versions/${SHA_B}`, join(h.dir, 'current'))
        },
      })
      const refused = await h.manager.checkOnce()
      assert.match(String(refused.reason), /refusing to replace the active version/)
      assert.equal(await readFile(join(h.dir, 'current', 'marker'), 'utf8'), 'active')
      assert.deepEqual(await readdir(join(h.dir, 'tmp')), [])
      assert.equal(h.counters.restart, 0)
    }

    // 1a. R382: with no auto-update environment variable the 12-hour default is on.
    {
      const h = harness('default-enabled', () => SHA_A, { rawEnv: {} })
      assert.equal(h.manager.config.enabled, true, 'auto-update must be on with zero config')
      assert.equal(h.manager.config.intervalHours, 12, 'default interval stays 12 hours')
      const state = await h.manager.checkOnce()
      assert.equal(state.lastResult, 'success')
      assert.equal(h.counters.restart, 1)
    }

    // 1b. Explicit off: no GitHub call, no build, no state file, no restart.
    {
      let sha = SHA_A
      const h = harness('disabled', () => sha, { enabled: false })
      const state = await h.manager.checkOnce()
      assert.equal(state.lastResult, 'idle')
      assert.equal(h.counters.fetch.length, 0, 'disabled auto-update must not call GitHub')
      assert.equal(h.counters.extract, 0)
      assert.equal(h.counters.build, 0)
      assert.equal(h.counters.restart, 0)
      assert.equal(existsSync(join(h.dir, 'state.json')), false, 'disabled auto-update writes no state')
      sha = SHA_A
      const snap = await h.manager.snapshot()
      assert.equal(snap.enabled, false)
    }

    // A dropped transfer can reuse this stage. No retry on integrity or build failures.
    for (const failure of ['reset', 'persistent', 'integrity', 'build']) {
      let installs = 0
      let builds = 0
      const h = harness('install-' + failure, () => SHA_A, {
        runCommand: async (_command, args, cwd) => {
          assert.ok(cwd.endsWith('console'))
          if (args[0] === 'ci') assert.ok(args.includes('--include=dev'))
          if (args[0] === 'ci') {
            installs++
            if (failure === 'integrity') throw new Error('npm error code EINTEGRITY')
            if (failure === 'persistent' || (failure === 'reset' && installs === 1)) {
              throw new Error('npm ci exited 152: npm error code ECONNRESET | npm error syscall read')
            }
            if (installs === 2) {
              assert.ok(args.includes('--prefer-offline'))
              assert.ok(args.includes('--maxsockets=2'))
            }
          } else {
            builds++
            if (failure === 'build') throw new Error('npm error code ECONNRESET')
          }
        },
      })
      const state = await h.manager.checkOnce()
      assert.equal(installs, failure === 'reset' || failure === 'persistent' ? 2 : 1)
      assert.equal(builds, failure === 'reset' || failure === 'build' ? 1 : 0)
      assert.equal(state.lastResult, failure === 'reset' ? 'success' : 'rollback')
      assert.equal(h.counters.restart, failure === 'reset' ? 1 : 0)
    }

    // 2. New SHA: download, build, health check, switch and restart; same SHA then does nothing.
    {
      let sha = SHA_A
      const h = harness('success', () => sha)
      const state = await h.manager.checkOnce()
      assert.equal(state.lastResult, 'success')
      assert.equal(state.currentSha, SHA_A)
      assert.equal(state.foundSha, SHA_A)
      assert.equal(h.counters.extract, 1)
      assert.equal(h.counters.build, 2, 'only console runs npm ci and npm run build')
      assert.equal(h.counters.health, 1)
      assert.deepEqual((await readdir(join(h.dir, 'tmp'))).filter(name => name.startsWith('probe-')), [])
      assert.equal(h.counters.restart, 1)
      assert.deepEqual(h.restarts, [SHA_A])
      assert.equal(await readlink(join(h.dir, 'current')), `versions/${SHA_A}`)
      assert.ok(state.nextCheckAt, 'next check is recorded')
      const snap = await h.manager.snapshot()
      assert.equal(snap.state.lastCheckAt, new Date(nowMs).toISOString())
      assert.equal(snap.state.lastResult, 'success')
      assert.ok(!JSON.stringify(snap).includes('ui-secret-token-value-123456'), 'snapshot carries no secrets')

      nowMs += 13 * 3_600_000
      const again = await h.manager.checkOnce()
      assert.equal(again.lastResult, 'idle')
      assert.equal(again.reason, 'up_to_date')
      assert.equal(h.counters.extract, 1, 'no new SHA means no download')
      assert.equal(h.counters.restart, 1, 'no new SHA means no restart')
      assert.equal(h.counters.fetch.filter((url) => url.includes('/tar.gz/')).length, 1)
      assert.ok(again.lastCheckAt)
    }

    // 2b. R382: a signed manifest verifies; a bad signature refuses and keeps the old build.
    {
      let sha = SHA_A
      const h = harness('manifest-bad-signature', () => sha, {
        manifest: { trustedKeys: trustedReleaseKeys },
        manifestFor: (candidate) => candidate === SHA_A
          ? buildManifest(SHA_A)
          : buildManifest(SHA_B, otherReleaseKeyPair.privateKey),
      })
      const first = await h.manager.checkOnce()
      assert.equal(first.lastResult, 'success', 'valid signed manifest updates')
      assert.equal(h.counters.build, 2)
      assert.equal(h.counters.restart, 1)
      assert.ok(h.counters.fetch.some((url) => url.endsWith('/release-manifest.json')))

      sha = SHA_B
      const refused = await h.manager.checkOnce()
      assert.equal(refused.lastResult, 'rollback')
      assert.match(
        String(refused.reason),
        /manifest failed: MANIFEST_SIGNATURE_INVALID: the Ed25519 signature does not verify; old version kept/,
      )
      assert.equal(refused.currentSha, SHA_A, 'bad signature keeps the old build current')
      assert.equal(refused.pendingSha, null)
      assert.equal(await readlink(join(h.dir, 'current')), `versions/${SHA_A}`)
      assert.equal(h.counters.build, 2, 'bad signature refuses before npm runs')
      assert.equal(h.counters.restart, 1, 'bad signature never restarts')
      assert.ok(h.logs.some((line) => line.includes('MANIFEST_SIGNATURE_INVALID')))
      await assertCleanState(h.dir, h.logs.join('\n'))
    }

    // 2c. R382: a manifest without a trusted key refuses and keeps the old build.
    {
      let sha = SHA_A
      const h = harness('manifest-no-key', () => sha, {
        manifestFor: (candidate) => buildManifest(candidate),
      })
      const refused = await h.manager.checkOnce()
      assert.equal(refused.lastResult, 'rollback')
      assert.match(String(refused.reason), /manifest failed: MANIFEST_KEY_UNKNOWN/)
      assert.equal(h.counters.build, 0)
      assert.equal(h.counters.restart, 0)
      await assertCleanState(h.dir, h.logs.join('\n'))
    }

    // 2d. R382: a half-downloaded archive refuses, keeps the old build and leaves valid state.
    {
      let sha = SHA_A
      const h = harness('half-download', () => sha, {
        manifest: { trustedKeys: trustedReleaseKeys },
        manifestFor: (candidate) => buildManifest(candidate),
        tarFor: (candidate) => candidate === SHA_B
          ? { bytes: new Uint8Array([1, 2, 3]), contentLength: 999 }
          : undefined,
      })
      assert.equal((await h.manager.checkOnce()).lastResult, 'success')
      sha = SHA_B
      const refused = await h.manager.checkOnce()
      assert.equal(refused.lastResult, 'rollback')
      assert.match(
        String(refused.reason),
        /download failed: tarball download was incomplete \(received 3 of 999 bytes\); old version kept/,
      )
      assert.equal(refused.currentSha, SHA_A)
      assert.equal(refused.pendingSha, null)
      assert.equal(await readlink(join(h.dir, 'current')), `versions/${SHA_A}`)
      assert.equal(h.counters.build, 2, 'half download refuses before npm runs')
      assert.equal(h.counters.restart, 1)
      await assertCleanState(h.dir, h.logs.join('\n'))
    }

    // 2e. R382: a truncated archive that tar cannot read refuses with a clear reason.
    {
      const h = harness('bad-archive', () => SHA_B, {
        extractError: 'gzip: stdin: unexpected end of file',
      })
      const refused = await h.manager.checkOnce()
      assert.equal(refused.lastResult, 'rollback')
      assert.match(String(refused.reason), /download failed: tarball archive is incomplete or unreadable/)
      assert.equal(h.counters.build, 0)
      assert.equal(h.counters.restart, 0)
      await assertCleanState(h.dir, h.logs.join('\n'))
    }

    // 2f. R382: the new build fails its health check and the old build stays current.
    {
      let sha = SHA_A
      const h = harness('health-fail-old-kept', () => sha, {
        manifest: { trustedKeys: trustedReleaseKeys },
        manifestFor: (candidate) => buildManifest(candidate),
        healthCheck: async ({ versionDir }) => {
          assert.equal(versionDir, join(h.dir, 'tmp', `${sha}-src`))
          if (sha === SHA_B) throw new Error('health endpoint returned 500')
        },
      })
      assert.equal((await h.manager.checkOnce()).lastResult, 'success')
      sha = SHA_B
      const cached = join(h.dir, 'versions', SHA_B)
      await mkdir(cached, { recursive: true })
      await writeFile(join(cached, 'marker'), 'known build')
      const refused = await h.manager.checkOnce()
      assert.equal(refused.lastResult, 'rollback')
      assert.equal(await readFile(join(cached, 'marker'), 'utf8'), 'known build')
      assert.deepEqual(await readdir(join(h.dir, 'tmp')), [])
      assert.match(String(refused.reason), /health failed: health endpoint returned 500; old version kept/)
      assert.equal(refused.currentSha, SHA_A)
      assert.equal(refused.pendingSha, null)
      assert.equal(await readlink(join(h.dir, 'current')), `versions/${SHA_A}`)
      assert.equal(h.counters.restart, 1, 'failed health check never restarts onto the new build')
      assert.ok(h.logs.some((line) => line.includes('health failed')))
      await assertCleanState(h.dir, h.logs.join('\n'))
    }

    // 2g. R395: a build that passes health but fails a tool call after the switch\n    // rolls back, restarts the previous build and blocks the failed SHA.
    {
      let sha = SHA_A
      const h = harness('post-switch-watch-fail', () => sha, {
        manifest: { trustedKeys: trustedReleaseKeys },
        manifestFor: (candidate) => buildManifest(candidate),
        watch: async ({ sha: candidate }) => {
          if (candidate === SHA_B) throw new Error('tool call task_list failed: task_list failed after switch')
        },
      })
      assert.equal((await h.manager.checkOnce()).lastResult, 'success')
      sha = SHA_B
      const failed = await h.manager.checkOnce()
      assert.equal(failed.lastResult, 'rollback')
      assert.match(
        String(failed.reason),
        new RegExp(`^watch failed: tool call task_list failed: task_list failed after switch; rolled back to ${SHA_A}; old version kept$`),
      )
      assert.equal(failed.currentSha, SHA_A)
      assert.equal(failed.pendingSha, null)
      assert.equal(await readlink(join(h.dir, 'current')), `versions/${SHA_A}`)
      assert.equal(failed.failedSha, SHA_B)
      assert.equal(failed.failedAttempts, AUTO_UPDATE_MAX_ATTEMPTS)
      assert.deepEqual(h.restarts, [SHA_A, SHA_A], 'new build does not restart; previous build restarts on rollback')
      assert.ok(h.logs.some((line) => line.includes('watch failed: tool call task_list failed')))
      const buildsAfter = h.counters.build
      const extractsAfter = h.counters.extract
      const again = await h.manager.checkOnce()
      assert.equal(again.reason, 'attempt_limit_reached', 'failed version is not retried in a loop')
      assert.equal(again.failedAttempts, AUTO_UPDATE_MAX_ATTEMPTS)
      assert.equal(h.counters.build, buildsAfter)
      assert.equal(h.counters.extract, extractsAfter)
      assert.equal(h.counters.restart, 2)
      assert.equal(await readlink(join(h.dir, 'current')), `versions/${SHA_A}`)
      await assertCleanState(h.dir, h.logs.join('\n'))
    }

    // 2h. R395: update --status and update --rollback work on the saved state.
    {
      let sha = SHA_A
      const h = harness('manual-update-command', () => sha)
      assert.equal((await h.manager.checkOnce()).lastResult, 'success')
      sha = SHA_B
      assert.equal((await h.manager.checkOnce()).lastResult, 'success')
      assert.equal(await readlink(join(h.dir, 'current')), `versions/${SHA_B}`)
      let out = ''
      let errText = ''
      const runCli = (args: string[]) => runUpdateCommand(args, {
        env: { AGENT_ENV_AUTO_UPDATE_DIR: h.dir },
        home: h.dir,
        stdout: (text) => { out += text },
        stderr: (text) => { errText += text },
      })
      assert.equal(await runCli(['--status']), 0)
      assert.match(out, new RegExp(`current version: ${SHA_B}`))
      assert.match(out, new RegExp(`previous version: ${SHA_A}`))
      assert.match(out, /last attempt result: success/)
      assert.match(out, /why: updated/)
      out = ''
      assert.equal(await runCli(['--rollback']), 0)
      assert.match(out, new RegExp(`rollback: current ${SHA_B} -> ${SHA_A}`))
      assert.equal(await readlink(join(h.dir, 'current')), `versions/${SHA_A}`)
      const after = await readState(h.dir)
      assert.equal(after.currentSha, SHA_A)
      assert.equal(after.previousSha, SHA_B)
      assert.equal(after.lastResult, 'rollback')
      assert.match(String(after.reason), /manual rollback/)
      assert.equal(after.failedSha, SHA_B)
      assert.equal(after.failedAttempts, AUTO_UPDATE_MAX_ATTEMPTS)
      assert.equal(after.lastSuccessSha, SHA_A)
      assert.equal(errText, '')
      await assertCleanState(h.dir)
      out = ''
      assert.equal(await runCli(['--status']), 0)
      assert.match(out, new RegExp(`current version: ${SHA_A}`))
      assert.match(out, new RegExp(`previous version: ${SHA_B}`))
      assert.match(out, /last attempt result: rollback/)
      assert.match(out, /why: manual rollback/)
      out = ''
      errText = ''
      const empty = harness('manual-empty', () => SHA_A)
      assert.equal(await runUpdateCommand(['--rollback'], {
        env: { AGENT_ENV_AUTO_UPDATE_DIR: empty.dir },
        home: empty.dir,
        stdout: (text) => { out += text },
        stderr: (text) => { errText += text },
      }), 1)
      assert.match(errText, /rollback refused: no previous good build is available/)
      assert.equal(out, '')
    }

    // 2i. R404: watchdog restarts a dead serving build, rolls back after the retry
    // limit, skips while the update path is switching, and leaves a held lock alone.
    {
      const WA = '1'.repeat(40)
      const WB = '2'.repeat(40)
      const WC = '3'.repeat(40)
      let restarts: string[] = []
      const h = harness('watchdog', () => WA)
      const versions = join(h.dir, 'versions')
      for (const sha of [WA, WB, WC]) await mkdir(join(versions, sha, 'console', 'dist-server'), { recursive: true })
      const setCurrent = async (sha: string): Promise<void> => {
        const temp = join(h.dir, `.current-${sha.slice(0, 4)}`)
        await rm(temp, { force: true })
        await symlink(`versions/${sha}`, temp)
        await (await import('node:fs/promises')).rename(temp, join(h.dir, 'current'))
      }
      const setState = async (extra: Record<string, unknown>): Promise<void> => {
        await writeFile(join(h.dir, 'state.json'), `${JSON.stringify({
          version: 1, lastCheckAt: new Date(nowMs).toISOString(), lastResult: 'success', reason: 'updated',
          foundSha: WB, previousSha: null, pendingSha: null, lastSuccessSha: WB, failedSha: null,
          failedAttempts: 0, retryAfterAt: null, nextCheckAt: null, updatedAt: new Date(nowMs).toISOString(),
          ...extra,
        }, null, 2)}\n`)
      }

      // A dead serving build is restarted once and recovers.
      await setCurrent(WB)
      await setState({ currentSha: WB, previousSha: WA, lastSuccessSha: WB })
      let first = true
      const managerOneShot = new AutoUpdateManager(root, {
        env: { ...env, AGENT_ENV_AUTO_UPDATE_DIR: h.dir, AGENT_ENV_AUTO_UPDATE: '1' },
        now: () => nowMs,
        log: (line) => h.logs.push(line),
        watchdogRetries: 2,
        watchdogBackoffMs: 0,
        watchdogTimeoutMs: 100,
        watchdogSleep: async () => undefined,
        watchdogProbe: async () => {
          if (first) {
            first = false
            throw new Error('serving build did not answer /api/health in time')
          }
        },
        watchdogRestart: async ({ sha }) => {
          restarts.push(sha)
        },
      })
      assert.equal(await managerOneShot.watchdogOnce(), 'restart')
      assert.deepEqual(restarts, [WB], 'watchdog restarts the serving build')
      let st = await readState(h.dir)
      assert.equal(st.lastWatchdogEvent, 'watchdog_restart')
      assert.equal(st.watchdogRestarts, 1)
      assert.equal(st.watchdogRetries, 0, 'retry count resets after recovery')
      assert.match(String(st.watchdogReason), new RegExp(`^watchdog failed: serving build did not answer /api/health in time; restarted ${WB} \\(attempt 1/2\\)$`))
      assert.equal(await readlink(join(h.dir, 'current')), `versions/${WB}`)

      // A build that never comes back is rolled back after two restarts.
      await setCurrent(WC)
      await setState({ currentSha: WC, previousSha: WB, lastSuccessSha: WB, lastWatchdogEvent: 'watchdog_restart', watchdogRestarts: 1 })
      restarts = []
      // Use a manager whose probe always fails.
      const managerDead = new AutoUpdateManager(root, {
        env: { ...env, AGENT_ENV_AUTO_UPDATE_DIR: h.dir, AGENT_ENV_AUTO_UPDATE: '1' },
        now: () => nowMs,
        log: (line) => h.logs.push(line),
        watchdogRetries: 2,
        watchdogBackoffMs: 0,
        watchdogTimeoutMs: 100,
        watchdogSleep: async () => undefined,
        watchdogProbe: async () => { throw new Error('tool call task_list failed: serving build returned an error') },
        watchdogRestart: async ({ sha }) => { restarts.push(sha) },
      })
      assert.equal(await managerDead.watchdogOnce(), 'rollback')
      assert.deepEqual(restarts, [WC, WC, WB], 'two restarts, then the previous build restarts')
      st = await readState(h.dir)
      assert.equal(st.currentSha, WB)
      assert.equal(st.lastSuccessSha, WB)
      assert.equal(st.lastWatchdogEvent, 'watchdog_rollback')
      assert.equal(st.failedSha, WC)
      assert.equal(st.failedAttempts, AUTO_UPDATE_MAX_ATTEMPTS)
      assert.equal(st.failedShas[WC], AUTO_UPDATE_MAX_ATTEMPTS)
      assert.match(String(st.watchdogReason), new RegExp(`^watchdog failed: tool call task_list failed: serving build returned an error; restarted 2 times; rolled back to ${WB}; old version kept$`))
      assert.equal(st.lastResult, 'rollback')
      assert.equal(st.reason, st.watchdogReason)
      assert.equal(await readlink(join(h.dir, 'current')), `versions/${WB}`)
      assert.ok(Date.parse(st.nextCheckAt) > nowMs, 'next update check moves by the interval')
      assert.ok(Date.parse(st.watchdogNextCheckAt) > nowMs, 'next watchdog check is recorded')
      await assertCleanState(h.dir, h.logs.join('\n'))

      // The update path sets switching while it replaces the server; the
      // watchdog skips that state and does not restart anything.
      await setState({
        currentSha: WB, previousSha: WA, lastSuccessSha: WB, switching: true,
        lastResult: 'rollback', reason: 'watchdog failed: test; rolled back to previous; old version kept',
        failedSha: WC, failedAttempts: AUTO_UPDATE_MAX_ATTEMPTS, failedShas: { [WC]: AUTO_UPDATE_MAX_ATTEMPTS },
        nextCheckAt: new Date(nowMs + 12 * 3_600_000).toISOString(),
        lastWatchdogEvent: 'watchdog_rollback', watchdogRestarts: 2,
      })
      restarts = []
      assert.equal(await managerDead.watchdogOnce(), 'skipped')
      assert.deepEqual(restarts, [], 'watchdog never restarts during an intentional switch')
      st = await readState(h.dir)
      assert.equal(st.lastWatchdogEvent, 'watchdog_skipped')
      assert.equal(st.watchdogReason, 'update switch in progress')

      // A held updater lock makes the watchdog leave without probing or restarting.
      const lockDir = join(h.dir, '.locks')
      await mkdir(lockDir, { recursive: true })
      const lockPath = join(lockDir, 'auto-update.lock')
      await writeFile(lockPath, JSON.stringify({ pid: process.pid, ts: Date.now(), nonce: 'r404-held' }))
      assert.equal(await managerDead.watchdogOnce(), 'lock_held')
      assert.deepEqual(restarts, [], 'held lock means no restart')
      await rm(lockPath, { force: true })

      // --status --json is machine-readable and includes every R404 field.
      let out = ''
      let errText = ''
      const runCli = (args: string[]) => runUpdateCommand(args, {
        env: { AGENT_ENV_AUTO_UPDATE_DIR: h.dir },
        home: h.dir,
        stdout: (text) => { out += text },
        stderr: (text) => { errText += text },
      })
      assert.equal(await runCli(['--status', '--json']), 0)
      const status = JSON.parse(out) as Record<string, any>
      assert.equal(status.currentVersion, WB)
      assert.equal(status.previousVersion, WA)
      assert.equal(status.lastAttempt.result, 'rollback')
      assert.equal(status.lastWatchdogEvent.event, 'watchdog_skipped')
      assert.equal(status.lastWatchdogEvent.reason, 'update switch in progress')
      assert.equal(status.retryCounts.watchdogRestarts, 2)
      assert.equal(status.failedShas.find((entry: any) => entry.sha === WC)?.attempts, AUTO_UPDATE_MAX_ATTEMPTS)
      assert.ok(status.nextCheckAt)
      assert.ok(status.watchdogNextCheckAt)
      assert.equal(status.switching, true)

      // --watch with a held lock exits clean instead of starting a second build.
      out = ''
      errText = ''
      await writeFile(lockPath, JSON.stringify({ pid: process.pid, ts: Date.now(), nonce: 'r404-held-2' }))
      assert.equal(await runCli(['--watch']), 0)
      assert.match(errText, /watchdog: update lock is held; exiting clean/)
      assert.equal(out, '')
      await rm(lockPath, { force: true })

      // The update path really sets switching=true while the post-switch watch runs.
      let sawSwitching = false
      const hSwitch = harness('watchdog-switching-flag', () => WA, {
        watch: async () => {
          const watched = JSON.parse(await readFile(join(hSwitch.dir, 'state.json'), 'utf8')) as Record<string, unknown>
          sawSwitching = watched.switching === true
        },
      })
      assert.equal((await hSwitch.manager.checkOnce()).lastResult, 'success')
      assert.equal(sawSwitching, true, 'update path sets switching before the switch')
      assert.equal((await readState(hSwitch.dir)).switching, false)
    }

    // A failed third release must leave both healthy asset directories addressable.
    for (const failure of ['health', 'restart']) {
      let sha = SHA_A
      const failThird = async () => {
        if (sha === SHA_C) throw new Error('third release failed')
      }
      const h = harness('retain-assets-' + failure, () => sha,
        failure === 'health' ? { healthCheck: failThird } : { restart: failThird })
      assert.equal((await h.manager.checkOnce()).lastResult, 'success')
      sha = SHA_B
      assert.equal((await h.manager.checkOnce()).previousSha, SHA_A)
      sha = SHA_C
      assert.equal((await h.manager.checkOnce()).lastResult, 'rollback')
      const saved = await readState(h.dir)
      assert.equal(saved.currentSha, SHA_B)
      assert.equal(saved.previousSha, SHA_A, failure)
      assert.equal(await readlink(join(h.dir, 'current')), `versions/${SHA_B}`)
    }

    // Exercise the real entrypoint after the updater has handed off a pending release.
    for (const failure of ['exit', 'signal']) {
      let sha = SHA_A
      const snapshots: Record<string, unknown>[] = []
      const h = harness('entrypoint-rollback-' + failure, () => sha, {
        restart: async ({ versionDir }) => {
          if (sha !== SHA_C) return
          const entry = (dir: string) => join(dir, 'console', 'dist-server', 'server.mjs')
          await writeFile(entry(versionDir), failure === 'exit' ? 'process.exit(1)' : "process.kill(process.pid, 'SIGKILL')")
          await writeFile(entry(join(h.dir, 'versions', SHA_B)), 'process.exit(0)')
          execFileSync(process.execPath, [fileURLToPath(new URL('../bin/entrypoint.mjs', import.meta.url))], {
            env: { AGENT_ENV_AUTO_UPDATE_DIR: h.dir, AGENT_ENV_HOME: h.dir },
            timeout: 15_000,
            stdio: 'pipe',
          })
          snapshots.push(await readState(h.dir))
          throw new Error('test handoff finished')
        },
      })
      await h.manager.checkOnce()
      sha = SHA_B
      await h.manager.checkOnce()
      sha = SHA_C
      await h.manager.checkOnce()
      assert.equal(snapshots.length, 1)
      assert.equal(snapshots[0]!.lastResult, 'rollback')
      assert.equal(snapshots[0]!.failedSha, SHA_C)
      assert.equal(snapshots[0]!.currentSha, SHA_B)
      assert.equal(snapshots[0]!.previousSha, SHA_A)
      assert.equal(snapshots[0]!.pendingSha, null)
      assert.ok(!('rollbackAssetsSha' in snapshots[0]!))
    }

    // 2j. R433: download integrity checks (size first, then SHA-256) with offline mocks.
    {
      const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
      const defaultBytes = new Uint8Array([1, 2, 3])
      const defaultSha = sha256(defaultBytes)
      const checksumFileUrl = 'https://github.com/LukaszZAtos/mcp-aio/releases/download/v0.1.75/SHA256SUMS'
      const releasesWithChecksumFile = (checksums: Record<string, string>) => (url: string): Response | null => {
        if (url.startsWith('https://api.github.com/repos/LukaszZAtos/mcp-aio/releases')) {
          return new Response(JSON.stringify([
            { assets: [{ name: 'SHA256SUMS', browser_download_url: checksumFileUrl }] },
          ]), { status: 200, headers: { 'Content-Type': 'application/json' } })
        }
        if (url === checksumFileUrl) {
          return new Response(
            `${Object.entries(checksums).map(([sha, digest]) => `${digest}  mcp-aio-${sha}.tar.gz`).join('\n')}\n`,
            { status: 200 },
          )
        }
        return null
      }
      const releasesWithDigest = (sha: string, digest: string) => (url: string): Response | null =>
        url.startsWith('https://api.github.com/repos/LukaszZAtos/mcp-aio/releases')
          ? new Response(JSON.stringify([
              { assets: [{ name: `mcp-aio-${sha}.tar.gz`, digest: `sha256:${digest}` }] },
            ]), { status: 200, headers: { 'Content-Type': 'application/json' } })
          : null
      const releasesEmpty = (url: string): Response | null =>
        url.startsWith('https://api.github.com/repos/LukaszZAtos/mcp-aio/releases')
          ? new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })
          : null
      const statusFor = async (dir: string, args: string[]): Promise<{ text: string; json: Record<string, any> }> => {
        let out = ''
        let errText = ''
        const code = await runUpdateCommand(args, {
          env: { AGENT_ENV_AUTO_UPDATE_DIR: dir },
          home: dir,
          stdout: (text) => { out += text },
          stderr: (text) => { errText += text },
        })
        assert.equal(code, 0, errText)
        return { text: out, json: args.includes('--json') ? JSON.parse(out) as Record<string, any> : {} }
      }

      // Matching checksum (SHA256SUMS asset in a GitHub release) proceeds.
      {
        const h = harness('checksum-match', () => SHA_A, {
          fetchExtra: releasesWithChecksumFile({ [SHA_A]: defaultSha }),
        })
        const state = await h.manager.checkOnce()
        assert.equal(state.lastResult, 'success')
        assert.equal(state.lastChecksumStatus, 'matched')
        assert.equal(state.lastExpectedSha256, defaultSha)
        assert.equal(state.lastActualSha256, defaultSha)
        assert.match(String(state.lastSourceUrl), new RegExp(`/tar\\.gz/${SHA_A}$`))
        assert.equal(h.counters.extract, 1)
        assert.equal(h.counters.build, 2)
        assert.equal(h.counters.restart, 1)
        assert.ok(h.counters.fetch.includes(checksumFileUrl), 'SHA256SUMS asset is fetched')
        assert.ok(!h.logs.some((line) => line.includes('compatible mode')), 'a matched checksum logs no compat warning')
        const text = await statusFor(h.dir, ['--status'])
        assert.match(text.text, new RegExp(`last attempt source: https://codeload\\.github\\.com/LukaszZAtos/mcp-aio/tar\\.gz/${SHA_A}`))
        assert.match(text.text, new RegExp(`last attempt expected sha256: ${defaultSha}`))
        assert.match(text.text, new RegExp(`last attempt actual sha256: ${defaultSha}`))
        assert.match(text.text, /last attempt result: success/)
        const json = await statusFor(h.dir, ['--status', '--json'])
        assert.equal(json.json.lastAttempt.sourceUrl, state.lastSourceUrl)
        assert.equal(json.json.lastAttempt.expectedSha256, defaultSha)
        assert.equal(json.json.lastAttempt.actualSha256, defaultSha)
        assert.equal(json.json.lastAttempt.checksumStatus, 'matched')
        assert.equal(json.json.lastAttempt.result, 'success')
      }

      // A release asset digest from the GitHub release API also works.
      {
        const h = harness('checksum-asset-digest', () => SHA_A, {
          fetchExtra: releasesWithDigest(SHA_A, defaultSha),
        })
        const state = await h.manager.checkOnce()
        assert.equal(state.lastResult, 'success')
        assert.equal(state.lastChecksumStatus, 'matched')
        assert.equal(state.lastExpectedSha256, defaultSha)
        assert.ok(!h.counters.fetch.includes(checksumFileUrl), 'asset digest needs no checksum file download')
      }

      // One corrupted byte is refused; the old version and current link stay untouched.
      {
        let sha = SHA_A
        const h = harness('checksum-mismatch', () => sha, {
          tarFor: (candidate) => candidate === SHA_B
            ? { bytes: new Uint8Array([1, 2, 4]), contentLength: 3 }
            : undefined,
          fetchExtra: releasesWithChecksumFile({ [SHA_A]: defaultSha, [SHA_B]: defaultSha }),
        })
        assert.equal((await h.manager.checkOnce()).lastResult, 'success')
        sha = SHA_B
        const corrupted = new Uint8Array([1, 2, 4])
        const actualSha = sha256(corrupted)
        const failed = await h.manager.checkOnce()
        assert.equal(failed.lastResult, 'rollback')
        assert.equal(
          failed.reason,
          `download failed: tarball sha256 mismatch (expected ${defaultSha}, got ${actualSha}); old version kept`,
        )
        assert.equal(failed.currentSha, SHA_A, 'running version stays current')
        assert.equal(failed.lastExpectedSha256, defaultSha)
        assert.equal(failed.lastActualSha256, actualSha)
        assert.equal(failed.lastChecksumStatus, 'mismatch')
        assert.equal(failed.lastSourceUrl, `https://codeload.github.com/LukaszZAtos/mcp-aio/tar.gz/${SHA_B}`)
        assert.equal(await readlink(join(h.dir, 'current')), `versions/${SHA_A}`, 'current link is untouched')
        assert.ok(existsSync(join(h.dir, 'versions', SHA_A)))
        assert.equal(h.counters.extract, 1, 'mismatch refuses before unpacking')
        assert.equal(h.counters.build, 2, 'mismatch refuses before npm runs')
        assert.equal(h.counters.restart, 1, 'mismatch never restarts')
        assert.deepEqual(await readdir(join(h.dir, 'tmp')), [], 'mismatch deletes the temp file')
        const failureLogs = h.logs.filter((line) => line.includes('tarball sha256 mismatch'))
        assert.equal(failureLogs.length, 1, 'one plain line in the update log')
        assert.match(failureLogs[0]!, /; old version kept$/)
        assert.ok(!failureLogs[0]!.includes('\n'), 'the log line has no embedded newline')
        const text = await statusFor(h.dir, ['--status'])
        assert.match(text.text, new RegExp(`last attempt source: https://codeload\\.github\\.com/LukaszZAtos/mcp-aio/tar\\.gz/${SHA_B}`))
        assert.match(text.text, new RegExp(`last attempt expected sha256: ${defaultSha}`))
        assert.match(text.text, new RegExp(`last attempt actual sha256: ${actualSha}`))
        assert.match(text.text, /last attempt result: rollback/)
        const json = await statusFor(h.dir, ['--status', '--json'])
        assert.equal(json.json.lastAttempt.sourceUrl, failed.lastSourceUrl)
        assert.equal(json.json.lastAttempt.expectedSha256, defaultSha)
        assert.equal(json.json.lastAttempt.actualSha256, actualSha)
        assert.equal(json.json.lastAttempt.checksumStatus, 'mismatch')
        assert.equal(json.json.lastAttempt.result, 'rollback')
      }

      // Truncated and empty downloads are refused before hashing or unpacking.
      {
        const h = harness('checksum-empty', () => SHA_A, {
          tarFor: () => ({ bytes: new Uint8Array([]), contentLength: 0 }),
        })
        const failed = await h.manager.checkOnce()
        assert.equal(failed.lastResult, 'rollback')
        assert.equal(failed.reason, 'download failed: tarball download was empty; old version kept')
        assert.equal(failed.currentSha, null)
        assert.equal(failed.lastActualSha256, null)
        assert.equal(failed.lastChecksumStatus, 'not_checked')
        assert.equal(existsSync(join(h.dir, 'current')), false)
        assert.equal(h.counters.extract, 0)
        assert.equal(h.counters.build, 0)
        assert.equal(h.counters.restart, 0)
        assert.deepEqual(await readdir(join(h.dir, 'tmp')), [])
        assert.ok(!h.counters.fetch.some((url) => url.includes('/releases')), 'empty is refused before checksum lookup')
      }
      {
        const h = harness('checksum-truncated', () => SHA_A, {
          tarFor: () => ({ bytes: new Uint8Array([1, 2]), contentLength: 4 }),
        })
        const failed = await h.manager.checkOnce()
        assert.equal(failed.lastResult, 'rollback')
        assert.match(String(failed.reason), /^download failed: tarball download was incomplete \(received 2 of 4 bytes\); old version kept$/)
        assert.equal(failed.lastActualSha256, null)
        assert.equal(failed.lastChecksumStatus, 'not_checked')
        assert.equal(h.counters.extract, 0)
        assert.ok(!h.counters.fetch.some((url) => url.includes('/releases')))
        assert.deepEqual(await readdir(join(h.dir, 'tmp')), [])
      }

      // Oversized downloads are refused before hashing: declared length and streamed body.
      {
        const h = harness('checksum-oversized-declared', () => SHA_A, {
          tarFor: () => ({ bytes: new Uint8Array([1, 2, 3]), contentLength: AUTO_UPDATE_MAX_ARCHIVE_BYTES + 1 }),
        })
        const failed = await h.manager.checkOnce()
        assert.equal(failed.lastResult, 'rollback')
        assert.match(
          String(failed.reason),
          new RegExp(`^download failed: tarball download is too large \\(declared ${AUTO_UPDATE_MAX_ARCHIVE_BYTES + 1} bytes, limit ${AUTO_UPDATE_MAX_ARCHIVE_BYTES} bytes\\); old version kept$`),
        )
        assert.equal(failed.lastActualSha256, null, 'oversized archive is refused before hashing')
        assert.equal(failed.lastChecksumStatus, 'not_checked')
        assert.equal(h.counters.extract, 0)
        assert.ok(!h.counters.fetch.some((url) => url.includes('/releases')), 'oversized refuses before checksum lookup')
        assert.deepEqual(await readdir(join(h.dir, 'tmp')), [])
      }
      {
        const h = harness('checksum-oversized-stream', () => SHA_A, {
          maxArchiveBytes: 4,
          tarFor: () => ({ bytes: new Uint8Array([1, 2, 3, 4, 5]) }),
        })
        const failed = await h.manager.checkOnce()
        assert.equal(failed.lastResult, 'rollback')
        assert.match(
          String(failed.reason),
          /^download failed: tarball download is too large \(received more than 4 bytes\); old version kept$/,
        )
        assert.equal(failed.lastActualSha256, null, 'streamed oversized archive is refused before hashing')
        assert.equal(failed.lastChecksumStatus, 'not_checked')
        assert.equal(h.counters.extract, 0)
        assert.ok(!h.counters.fetch.some((url) => url.includes('/releases')))
        assert.deepEqual(await readdir(join(h.dir, 'tmp')), [])
      }

      // Missing checksum follows the documented compat default: warn and continue.
      {
        const h = harness('checksum-missing-compat', () => SHA_A, { fetchExtra: releasesEmpty })
        const state = await h.manager.checkOnce()
        assert.equal(state.lastResult, 'success')
        assert.equal(state.lastChecksumStatus, 'missing')
        assert.equal(state.lastExpectedSha256, null)
        assert.equal(state.lastActualSha256, defaultSha)
        assert.equal(state.lastSourceUrl, `https://codeload.github.com/LukaszZAtos/mcp-aio/tar.gz/${SHA_A}`)
        assert.equal(h.counters.extract, 1)
        assert.equal(h.counters.restart, 1)
        assert.ok(h.logs.some((line) => line.includes(
          `no sha256 checksum published for ${SHA_A}; checksum not verified (compatible mode)`,
        )))
        const text = await statusFor(h.dir, ['--status'])
        assert.match(text.text, /last attempt expected sha256: none published/)
        assert.match(text.text, new RegExp(`last attempt actual sha256: ${defaultSha}`))
        assert.match(text.text, /last attempt result: success/)
        const json = await statusFor(h.dir, ['--status', '--json'])
        assert.equal(json.json.lastAttempt.expectedSha256, null)
        assert.equal(json.json.lastAttempt.actualSha256, defaultSha)
        assert.equal(json.json.lastAttempt.checksumStatus, 'missing')
      }

      // Strict flag refuses a missing checksum and keeps the old version.
      {
        const h = harness('checksum-missing-strict', () => SHA_A, {
          rawEnv: { ...env, AGENT_ENV_AUTO_UPDATE_REQUIRE_CHECKSUM: '1' },
          fetchExtra: releasesEmpty,
        })
        assert.equal(h.manager.config.requireChecksum, true)
        const failed = await h.manager.checkOnce()
        assert.equal(failed.lastResult, 'rollback')
        assert.equal(failed.reason, `download failed: no published sha256 checksum for ${SHA_A} (strict mode); old version kept`)
        assert.equal(failed.lastChecksumStatus, 'missing')
        assert.equal(failed.lastActualSha256, defaultSha)
        assert.equal(failed.currentSha, null)
        assert.equal(existsSync(join(h.dir, 'current')), false)
        assert.equal(h.counters.extract, 0)
        assert.equal(h.counters.build, 0)
        assert.equal(h.counters.restart, 0)
        assert.deepEqual(await readdir(join(h.dir, 'tmp')), [])
        assert.ok(h.logs.some((line) => line.includes('strict mode') && line.endsWith('; old version kept')))
      }

      // A checksum from a network response is untrusted; non-64-hex is rejected.
      {
        const h = harness('checksum-invalid-format', () => SHA_A, {
          fetchExtra: releasesWithChecksumFile({ [SHA_A]: 'not-a-sha256' }),
        })
        const failed = await h.manager.checkOnce()
        assert.equal(failed.lastResult, 'rollback')
        assert.equal(
          failed.reason,
          'download failed: published sha256 checksum is invalid: SHA256SUMS checksum is not 64 hex characters; old version kept',
        )
        assert.equal(failed.lastChecksumStatus, 'invalid')
        assert.equal(failed.lastExpectedSha256, null)
        assert.equal(failed.currentSha, null)
        assert.equal(existsSync(join(h.dir, 'current')), false)
        assert.equal(h.counters.extract, 0)
        assert.equal(h.counters.restart, 0)
        assert.deepEqual(await readdir(join(h.dir, 'tmp')), [])
      }
      {
        const h = harness('checksum-invalid-digest', () => SHA_A, {
          fetchExtra: releasesWithDigest(SHA_A, 'abc123'),
        })
        const failed = await h.manager.checkOnce()
        assert.equal(failed.lastResult, 'rollback')
        assert.match(String(failed.reason), /^download failed: published sha256 checksum is invalid: release asset digest is not sha256:<64 hex>; old version kept$/)
        assert.equal(failed.lastChecksumStatus, 'invalid')
        assert.equal(h.counters.extract, 0)
        assert.deepEqual(await readdir(join(h.dir, 'tmp')), [])
      }
    }

    // 3. Build failure and health failure roll back, stay on the previous version and do not restart.
    for (const [name, sha, overrides] of [
      ['build-fail', SHA_C, { failBuild: true }],
      ['health-fail', SHA_B, { failHealth: true }],
    ] as const) {
      const h = harness(name, () => sha, overrides as Partial<AutoUpdateDeps> & { failBuild?: boolean; failHealth?: boolean })
      const state = await h.manager.checkOnce()
      assert.equal(state.lastResult, 'rollback', `${name} must record rollback`)
      assert.deepEqual((await readdir(join(h.dir, 'tmp'))).filter(name => name.startsWith('probe-')), [])
      assert.equal(state.pendingSha, null)
      assert.equal(state.currentSha, null)
      assert.equal(state.failedSha, sha)
      assert.equal(state.failedAttempts, 1)
      assert.equal(h.counters.restart, 0, `${name} must not restart onto bad code`)
      assert.equal(existsSync(join(h.dir, 'current')), false, `${name} must not switch current`)
      assert.match(String(state.reason), new RegExp(name === 'build-fail' ? 'build failed' : 'health'))
      assert.ok(state.nextCheckAt && state.retryAfterAt, `${name} records next check`)
      const raw = await readFile(join(h.dir, 'state.json'), 'utf8')
      const allLogs = h.logs.join('\n')
      for (const text of [raw, allLogs]) {
        assert.ok(!text.includes('ghp_secret123456'), 'GitHub token must be redacted')
        assert.ok(!text.includes('ui-secret-token-value-123456'), 'env secret must be redacted')
      }
    }

    // 4. Backoff: three failed attempts for one SHA, then stop until a new SHA; new SHA starts fresh.
    {
      let sha = SHA_D
      const h = harness('backoff', () => sha, { failHealth: true })
      const first = await h.manager.checkOnce()
      assert.equal(first.failedAttempts, 1)
      // A retry before retryAfterAt does no work.
      const early = await h.manager.checkOnce()
      assert.equal(early.reason, 'backoff')
      assert.equal(h.counters.extract, 1)
      for (let attempt = 2; attempt <= 3; attempt += 1) {
        nowMs = Date.parse(String((await readState(h.dir)).retryAfterAt)) + 1000
        const state = await h.manager.checkOnce()
        assert.equal(state.failedAttempts, attempt)
        assert.equal(state.lastResult, 'rollback')
      }
      assert.equal(h.counters.extract, 3)
      nowMs = Date.parse(String((await readState(h.dir)).retryAfterAt)) + 1000
      const stopped = await h.manager.checkOnce()
      assert.equal(stopped.reason, 'attempt_limit_reached')
      assert.equal(stopped.failedAttempts, 3)
      assert.equal(h.counters.extract, 3, 'attempt limit stops retries for the same SHA')
      assert.equal(h.counters.restart, 0)

      // A different SHA is allowed again.
      sha = SHA_E
      const fresh = harness('backoff-new-sha', () => sha, {})
      // Copy the limit state so the same SHA failure history is visible.
      await mkdir(fresh.dir, { recursive: true })
      await writeFile(join(fresh.dir, 'state.json'), `${JSON.stringify(stopped, null, 2)}\n`)
      nowMs += 60_000
      const updated = await fresh.manager.checkOnce()
      assert.equal(updated.lastResult, 'success')
      assert.equal(updated.currentSha, SHA_E)
      assert.equal(updated.failedAttempts, 0)
      assert.equal(fresh.counters.restart, 1)
    }

    // 5. Secret text inside a raw error never reaches state or logs.
    {
      const h = harness('redaction', () => SHA_F, { failBuild: true })
      const state = await h.manager.checkOnce()
      assert.match(String(state.reason), /\[REDACTED\]/)
      const raw = await readFile(join(h.dir, 'state.json'), 'utf8')
      const combined = `${raw}\n${h.logs.join('\n')}`
      assert.ok(!combined.includes('ghp_secret123456'))
      assert.ok(!combined.includes('ui-secret-token-value-123456'))
    }
  } finally {
    if (previousUiToken === undefined) delete process.env.AGENT_ENV_UI_TOKEN
    else process.env.AGENT_ENV_UI_TOKEN = previousUiToken
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exit(1)
})
