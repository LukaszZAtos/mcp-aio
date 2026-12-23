import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { TASK_JOB_RETENTION_MS, TaskJobStore, type TaskJobStatus } from '../agent-env-mcp-server/src/store/task-jobs.js'

const input = { tool: 'demo', args: {}, profile: 'full', tokenId: null, ttlMs: 120000, pollIntervalMs: 10 }

function runtimeTestConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: process.cwd(),
    sandboxDir: join(home, 'sandbox'),
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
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
    readOnly: false,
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
    ssrfAllowLocal: true,
    tokenBudgetPerCall: 25_000,
    tokenBudgetPerSession: 2_000_000,
    tokenBudgetWarningPct: 80,
    tokenBudgetHardStopPct: 100,
  }
}

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'task-queue-'))
  const a = new TaskJobStore(dir)
  const b = new TaskJobStore(dir)
  await a.init()
  t.after(async () => {
    a.dispose()
    b.dispose()
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  return { a, b }
}

async function waitFor(store: TaskJobStore, id: string, status: TaskJobStatus) {
  const deadline = Date.now() + 10000
  while (Date.now() < deadline) {
    const task = await store.get(id)
    if (task?.status === status) return task
    await sleep(10)
  }
  assert.fail('Timed out waiting for ' + status)
}

test('live peer survives init and only disposed owners are recovered', async t => {
  const { a, b } = await setup(t)
  const { taskId } = await a.create(input)
  await b.init()
  assert.equal((await a.get(taskId))?.status, 'working')
  a.dispose()
  await b.init()
  assert.equal((await b.get(taskId))?.status, 'failed')
})

test('working acknowledgements never dispatch and concurrent replies resume only once', async t => {
  const { a, b } = await setup(t)
  const { taskId } = await a.create(input)
  const calls: unknown[] = []
  const run = async (answers: unknown) => {
    calls.push(answers)
    return { content: [] }
  }
  for (const store of [a, b]) store.setFallbackRunner((_tool, _args, answers) => run(answers))
  await a.answer(taskId, {})
  assert.deepEqual(calls, [])
  await a.pause(taskId, { prompt: {} }, null, run)
  await Promise.all([
    a.answer(taskId, { prompt: { yes: true } }),
    b.answer(taskId, { prompt: { yes: true } }),
  ])
  await waitFor(a, taskId, 'completed')
  assert.deepEqual(calls, [{ prompt: { yes: true } }])
})

test('multi-step requests receive the newest answers merged with earlier replies', async t => {
  const { a } = await setup(t)
  const { taskId } = await a.create(input)
  const observed: unknown[] = []
  a.run(taskId, async answers => {
    observed.push(answers)
    return observed.length < 3 ? { resultType: 'input_required', inputRequests: {} } : { content: [] }
  }, 0)
  await waitFor(a, taskId, 'input_required')
  await a.answer(taskId, { first: 1 })
  await waitFor(a, taskId, 'input_required')
  await a.answer(taskId, { second: 2 })
  await waitFor(a, taskId, 'completed')
  assert.deepEqual(observed, [null, { first: 1 }, { first: 1, second: 2 }])
})

test('expired tasks never start, resume or count as active', async t => {
  const { a } = await setup(t)
  const now = Date.now()
  const expired = await a.create({ ...input, now: now - 100, ttlMs: 100 })
  let starts = 0
  a.run(expired.taskId, async () => { starts++; return {} }, 0)
  assert.equal((await a.cancel(expired.taskId))?.expired, true)
  for (let i = 0; i < 51; i++) await a.create({ ...input, now })
  const first = await a.page(now, 0, 50)
  assert.equal(first.counts.total, 52)
  assert.equal(first.counts.active, 51)
  assert.equal(first.counts.expired, 1)
  assert.equal(first.page.nextOffset, 50)
  const last = await a.page(now, 50, 50)
  assert.equal(last.page.nextOffset, null)
  assert.equal(new Set([...first.items, ...last.items].map(r => r.taskId)).size, 52)
  assert.equal((await a.page(now, 0, 5, 'expired')).items[0]?.taskId, expired.taskId)
  assert.equal(starts, 0)
})

test('late completion cannot override a cancellation by another store', async t => {
  const { a, b } = await setup(t)
  const { taskId } = await a.create(input)
  let release!: () => void
  const blocked = new Promise<void>(resolve => { release = resolve })
  let started!: () => void
  const entered = new Promise<void>(resolve => { started = resolve })
  a.run(taskId, async () => {
    started()
    await blocked
    return { content: [] }
  }, 0)
  const timeout = setTimeout(() => assert.fail('runner never started'), 10000)
  try {
    await entered
    assert.equal((await b.cancel(taskId))?.status, 'cancelled')
    release()
    await sleep(100)
    assert.equal((await a.get(taskId))?.status, 'cancelled')
  } finally {
    release()
    clearTimeout(timeout)
  }
})

test('paused job resumes on a peer and persists a failure for invalid results', async t => {
  const { a, b } = await setup(t)
  const { taskId } = await a.create(input)
  await a.pause(taskId, { continue: {} }, null)
  a.dispose()
  await b.init()
  b.setFallbackRunner(async (_, __, answers) => ({ answers, unsupported: 1n }))
  await b.answer(taskId, { continue: true })
  const failed = await waitFor(b, taskId, 'failed')
  assert.match(failed.error!.message, /BigInt/i)
})

test('R285 task input resume delivers answers to the handler through the runtime fallback', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'task-input-runtime-'))
  const home = join(dir, 'home')
  await mkdir(home, { recursive: true })
  const { createUnifiedStores, buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
  const stores = await createUnifiedStores(runtimeTestConfig(home))
  t.after(async () => {
    stores.taskJobs.dispose()
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const { server } = buildMcpServerInstance(stores, {
    sessionId: 'r285-task-input',
    agent: 'r285-task-input',
    profile: 'full',
    enforcePolicyGates: false,
  })
  let seen: unknown = 'not-called'
  const registerProbe = server.registerTool.bind(server) as unknown as (
    name: string,
    config: unknown,
    handler: (...args: unknown[]) => unknown,
  ) => unknown
  registerProbe(
    'r285_task_input_probe',
    {
      description: 'Test-only task input probe',
      inputSchema: z.object({}),
    },
    async (_args: unknown, ctx?: unknown) => {
      seen = (ctx as { mcpReq?: { inputResponses?: unknown } } | undefined)?.mcpReq?.inputResponses
      const answers = (seen ?? {}) as Record<string, unknown>
      if (!answers.confirm) {
        return { resultType: 'input_required', inputRequests: { confirm: { method: 'elicitation/create' } } }
      }
      return { content: [{ type: 'text', text: 'resumed with answer' }] }
    },
  )
  const record = await stores.taskJobs.create({
    tool: 'r285_task_input_probe',
    args: {},
    ttlMs: 120000,
    pollIntervalMs: 10,
    profile: 'full',
    tokenId: null,
  })
  await stores.taskJobs.pause(record.taskId, { confirm: { method: 'elicitation/create' } }, null)
  const answer = { action: 'accept', content: { confirm: true } }
  await stores.taskJobs.answer(record.taskId, { confirm: answer })
  const deadline = Date.now() + 3000
  while (Date.now() < deadline && seen === 'not-called') await sleep(10)
  assert.deepEqual(seen, { confirm: answer }, 'the resumed handler must see inputResponses')
  const done = await waitFor(stores.taskJobs, record.taskId, 'completed')
  assert.match(JSON.stringify(done.result), /resumed with answer/)
})

test('R285 a task that requests input resumes with the answers visible to the handler', async t => {
  const { a } = await setup(t)
  const { taskId } = await a.create(input)
  const observed: unknown[] = []
  a.run(taskId, async answers => {
    observed.push(answers)
    const seen = answers as Record<string, unknown> | null
    if (!seen?.confirm) {
      return { resultType: 'input_required', inputRequests: { confirm: { method: 'elicitation/create' } } }
    }
    return { content: [{ type: 'text', text: `confirmed:${JSON.stringify(seen.confirm)}` }] }
  }, 0)
  await waitFor(a, taskId, 'input_required')
  const answer = { action: 'accept', content: { confirm: true } }
  const resumed = await a.answer(taskId, { confirm: answer })
  assert.equal(resumed?.status, 'working')
  const done = await waitFor(a, taskId, 'completed')
  assert.deepEqual(observed, [null, { confirm: answer }])
  assert.match(JSON.stringify(done.result), /confirmed/)
})

test('R285 partial inputResponses keep the task waiting and expose only pending requests', async t => {
  const { a } = await setup(t)
  const { taskId } = await a.create(input)
  const calls: unknown[] = []
  a.run(taskId, async answers => {
    calls.push(answers)
    const seen = (answers ?? {}) as Record<string, unknown>
    if (!seen.first || !seen.second) {
      return {
        resultType: 'input_required',
        inputRequests: { first: { method: 'elicitation/create' }, second: { method: 'elicitation/create' } },
      }
    }
    return { content: [{ type: 'text', text: 'both inputs received' }] }
  }, 0)
  const parked = await waitFor(a, taskId, 'input_required')
  assert.deepEqual(Object.keys(parked.inputRequests ?? {}).sort(), ['first', 'second'])
  const afterFirst = await a.answer(taskId, { first: { action: 'accept', content: { confirm: true } } })
  assert.equal(afterFirst?.status, 'input_required')
  assert.deepEqual(Object.keys(afterFirst?.inputRequests ?? {}), ['second'])
  assert.deepEqual(afterFirst?.inputResponses, { first: { action: 'accept', content: { confirm: true } } })
  await sleep(30)
  assert.deepEqual(calls, [null], 'a partial answer must not resume the handler')
  assert.equal((await a.get(taskId))?.status, 'input_required')
  const afterSecond = await a.answer(taskId, { second: { action: 'accept', content: { confirm: true } } })
  assert.equal(afterSecond?.status, 'working')
  const done = await waitFor(a, taskId, 'completed')
  assert.deepEqual(calls, [
    null,
    {
      first: { action: 'accept', content: { confirm: true } },
      second: { action: 'accept', content: { confirm: true } },
    },
  ])
  assert.match(JSON.stringify(done.result), /both inputs received/)
})

test('R285 duplicate answer for an already answered request is ignored without resuming', async t => {
  const { a } = await setup(t)
  const { taskId } = await a.create(input)
  const calls: unknown[] = []
  await a.pause(taskId, { first: {}, second: {} }, null, async answers => {
    calls.push(answers)
    return { content: [] }
  })
  await a.answer(taskId, { first: { ok: true } })
  const before = await a.get(taskId)
  assert.equal(before?.status, 'input_required')
  assert.deepEqual(Object.keys(before?.inputRequests ?? {}), ['second'])
  const duplicate = await a.answer(taskId, { first: { ok: false } })
  assert.equal(duplicate?.status, 'input_required')
  const after = await a.get(taskId)
  assert.deepEqual(after?.inputRequests, { second: {} })
  assert.deepEqual(after?.inputResponses, { first: { ok: true } })
  assert.deepEqual(calls, [], 'a duplicate answer must not resume the handler')
  await a.answer(taskId, { second: { ok: true } })
  await waitFor(a, taskId, 'completed')
  assert.deepEqual(calls, [{ first: { ok: true }, second: { ok: true } }])
})

test('R285 unknown request id answer is ignored with no state change', async t => {
  const { a } = await setup(t)
  const { taskId } = await a.create(input)
  const calls: unknown[] = []
  await a.pause(taskId, { confirm: {} }, null, async answers => {
    calls.push(answers)
    return { content: [] }
  })
  const before = await a.get(taskId)
  const answered = await a.answer(taskId, { unknown: { action: 'accept' } })
  assert.equal(answered?.status, 'input_required')
  const after = await a.get(taskId)
  assert.deepEqual(after?.inputRequests, { confirm: {} })
  assert.equal(after?.inputResponses, before?.inputResponses)
  assert.equal(after?.lastUpdatedAt, before?.lastUpdatedAt)
  await sleep(30)
  assert.deepEqual(calls, [], 'an unknown request id must not resume the handler')
  assert.equal((await a.get(taskId))?.status, 'input_required')
})

test('R285 cancel while waiting for input cancels the task and later answers do not resume it', async t => {
  const { a } = await setup(t)
  const { taskId } = await a.create(input)
  const calls: unknown[] = []
  await a.pause(taskId, { confirm: {} }, null, async answers => {
    calls.push(answers)
    return { content: [] }
  })
  const cancelled = await a.cancel(taskId)
  assert.equal(cancelled?.status, 'cancelled')
  const later = await a.answer(taskId, { confirm: { action: 'accept' } })
  assert.equal(later?.status, 'cancelled')
  await sleep(30)
  assert.deepEqual(calls, [], 'a cancelled task must not resume')
  assert.equal((await a.get(taskId))?.status, 'cancelled')
})

test('queue summaries omit payloads and follow peer updates, deletion and expiry', async t => {
  const { a, b } = await setup(t)
  const now = Date.now()
  const job = await a.create({ ...input, tool: 'workflow_run', args: { value: 'private' }, now })
  await a.create({ ...input, tool: 'different_tool', now })
  const first = await a.page(now, 0, 5, 'active', ' WoRkFlOw ')
  assert.equal(first.counts.total, 2)
  assert.equal(first.page.matched, 1)
  assert.equal(first.items[0]?.taskId, job.taskId)
  assert.ok(!('args' in first.items[0]!))
  assert.ok(!('result' in first.items[0]!))
  assert.ok(!('tokenId' in first.items[0]!))
  assert.deepEqual((await a.list()).find(row => row.taskId === job.taskId)?.args, job.args)
  await b.cancel(job.taskId)
  assert.equal((await a.page(now, 0, 5, 'active', 'workflow')).page.matched, 0)
  assert.equal((await a.page(now, 0, 5, 'cancelled', job.taskId.toUpperCase())).page.matched, 1)
  assert.equal((await a.page(now + input.ttlMs, 0, 5, 'cancelled')).page.matched, 0)
  assert.equal((await a.page(now + input.ttlMs, 0, 5, 'expired')).page.matched, 2)
  await b.remove(job.taskId)
  assert.equal((await a.page(now, 0, 5)).counts.total, 1)
})

test('paused tasks release their continuation at expiry', async t => {
  const { a } = await setup(t)
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  const job = await a.create(input)
  await a.pause(job.taskId, { choose: {} }, null, async () => ({}))
  assert.equal((await a.page(Date.now(), 0, 5, 'input_required')).page.matched, 1)
  assert.equal(a['live'].size, 1)
  t.mock.timers.tick(input.ttlMs)
  assert.equal(a['live'].size, 0)
  assert.equal((await a.answer(job.taskId, {}))?.expired, true)
})

test('R177 pruneExpired removes old terminal tasks and keeps active, fresh and corrupt files', async t => {
  const { a } = await setup(t)
  const base = Date.now()
  const ttl = 1_000
  const pruneNow = base + ttl + TASK_JOB_RETENTION_MS + 1_000
  const oldTerminal = await a.create({ ...input, ttlMs: ttl, now: base })
  await a.cancel(oldTerminal.taskId)
  const recentTerminal = await a.create({
    ...input,
    ttlMs: ttl,
    now: pruneNow - ttl - Math.floor(TASK_JOB_RETENTION_MS / 2),
  })
  await a.cancel(recentTerminal.taskId)
  const active = await a.create({ ...input, ttlMs: ttl, now: base })
  const paused = await a.create({ ...input, ttlMs: ttl, now: base })
  await a.pause(paused.taskId, { choose: {} }, null)
  const corruptPath = join(a.dir, 'task_corrupt.json')
  await writeFile(corruptPath, '{"taskId":')

  assert.equal(await a.pruneExpired(pruneNow), 1)
  assert.equal(await a.get(oldTerminal.taskId), null)
  assert.equal(existsSync(join(a.dir, oldTerminal.taskId + '.json')), false)
  assert.equal((await a.get(recentTerminal.taskId))?.status, 'cancelled')
  assert.equal((await a.get(active.taskId))?.status, 'working')
  assert.equal((await a.get(paused.taskId))?.status, 'input_required')
  assert.equal(await readFile(corruptPath, 'utf8'), '{"taskId":')
})

test('R177 init prunes tasks past TTL and retention without touching active work', async t => {
  const { a, b } = await setup(t)
  const base = Date.now()
  const ttl = 1_000
  const oldTerminal = await a.create({ ...input, ttlMs: ttl, now: base })
  await a.cancel(oldTerminal.taskId)
  const active = await a.create({ ...input, ttlMs: ttl, now: base })
  const later = base + ttl + TASK_JOB_RETENTION_MS + 1_000
  t.mock.timers.enable({ apis: ['Date'], now: later })
  await b.init()
  assert.equal(existsSync(join(a.dir, oldTerminal.taskId + '.json')), false)
  assert.equal(existsSync(join(a.dir, active.taskId + '.json')), true)
})

test('R186 task ids carry 128 random bits and legacy ids still work', async t => {
  const { a, b } = await setup(t)
  const now = Date.now()
  const created = []
  for (let i = 0; i < 24; i += 1) created.push(await a.create({ ...input, now: now + i }))
  const ids = created.map(record => record.taskId)
  for (const id of ids) {
    assert.match(id, /^task_[0-9a-f]{32}$/, `new task id must carry 128 bits of hex: ${id}`)
  }
  assert.equal(new Set(ids).size, ids.length, 'new task ids must be unique')
  // No base36 creation timestamp prefix: the id is pure random hex after task_.
  assert.equal(ids.some(id => id.startsWith(`task_${now.toString(36)}`)), false)

  // A legacy task_<base36><10 hex> record is still readable, cancellable and prunable.
  const legacyId = 'task_mslqi5lf2bac53eed'
  const seed = JSON.parse(await readFile(join(a.dir, `${ids[0]}.json`), 'utf8')) as Record<string, unknown>
  await writeFile(
    join(a.dir, `${legacyId}.json`),
    `${JSON.stringify({ ...seed, taskId: legacyId, now: undefined }, null, 2)}\n`,
  )
  assert.equal((await b.get(legacyId))?.taskId, legacyId, 'legacy id must be readable')
  assert.equal((await a.cancel(legacyId))?.status, 'cancelled', 'legacy id must be cancellable')

  const oldLegacyId = 'task_legacy00000000deadbeef'
  const oldStamp = new Date(now - 1_000 - TASK_JOB_RETENTION_MS - 60_000).toISOString()
  await writeFile(
    join(a.dir, `${oldLegacyId}.json`),
    `${JSON.stringify({
      ...seed,
      taskId: oldLegacyId,
      status: 'cancelled',
      ttlMs: 1_000,
      createdAt: oldStamp,
      lastUpdatedAt: oldStamp,
      finishedAt: oldStamp,
    }, null, 2)}\n`,
  )
  assert.ok((await b.pruneExpired(now)) >= 1, 'prune must remove an expired legacy terminal task')
  assert.equal(await b.get(oldLegacyId), null, 'pruned legacy id must be gone')
  assert.equal(existsSync(join(a.dir, `${oldLegacyId}.json`)), false)
})

test('R196 dojo scheduler tick handles store errors without unhandled rejections', async t => {
  const { DojoTaskSchedulerService } = await import('../src/server/dojo-scheduler.js')
  const unhandled: unknown[] = []
  const onUnhandled = (reason: unknown) => {
    unhandled.push(reason)
  }
  process.on('unhandledRejection', onUnhandled)
  const logs: string[] = []
  const originalError = console.error
  console.error = (...args: unknown[]) => {
    logs.push(args.map((arg) => String(arg)).join(' '))
  }
  t.after(() => {
    process.off('unhandledRejection', onUnhandled)
    console.error = originalError
  })
  const hub = { subscribe: () => () => {}, publish: () => {} }

  // Direct tick: the first store call throws, the tick resolves to an empty
  // result, the safe log has no error message or secret, and the next tick works.
  let directCalls = 0
  const directStore = {
    listAll: async () => ({ tasks: [], executions: [] }),
    listDueTasks: async () => {
      directCalls += 1
      if (directCalls === 1) {
        const error = new Error('SECRET_ARG_TOKEN=abc') as Error & { code?: string }
        error.name = 'StoreError'
        error.code = 'EIO'
        throw error
      }
      return []
    },
  }
  const direct = new DojoTaskSchedulerService(
    { dojoScheduler: directStore } as any,
    {} as any,
    {} as any,
    hub as any,
    () => 1,
  )
  t.after(() => direct.stop())
  const failedTick = await direct.tickDueTasks(1000, 'cron_tick')
  assert.deepEqual(failedTick.triggered, [])
  assert.equal(failedTick.offlineMode, false)
  assert.equal(directCalls, 1)
  assert.equal(logs.length, 1)
  assert.match(logs[0]!, /\[dojo-scheduler\] tick failed \(StoreError, code EIO\)/)
  assert.equal(logs[0]!.includes('SECRET_ARG_TOKEN'), false, 'safe log must not contain the error message')
  const nextTick = await direct.tickDueTasks(2000, 'cron_tick')
  assert.deepEqual(nextTick.triggered, [])
  assert.equal(directCalls, 2, 'the next tick must still call the store')

  // Timer loop: the first interval tick fails, the loop catches it and the
  // following tick runs.
  let timerCalls = 0
  const timerStore = {
    listAll: async () => ({ tasks: [], executions: [] }),
    listDueTasks: async () => {
      timerCalls += 1
      if (timerCalls === 1) throw new Error('SECRET_TIMER_ARG=xyz')
      return []
    },
  }
  const timerService = new DojoTaskSchedulerService(
    { dojoScheduler: timerStore } as any,
    {} as any,
    {} as any,
    hub as any,
    () => 1,
  )
  t.after(() => timerService.stop())
  timerService.startBackgroundLoop(1)
  const deadline = Date.now() + 7000
  while (timerCalls < 2 && Date.now() < deadline) await sleep(100)
  timerService.stop()
  assert.ok(timerCalls >= 2, 'the timer must keep ticking after a failed tick')
  await sleep(50)
  assert.deepEqual(unhandled, [], 'the background loop must not emit unhandledRejection')
  assert.equal(logs.some((line) => line.includes('SECRET_TIMER_ARG')), false)
})

test('queue reports skipped records across filters and recovers after repair', async t => {
  const { a, b } = await setup(t)
  const { taskId } = await a.create(input)
  const path = join(a.dir, taskId + '.json')
  const original = await readFile(path, 'utf8')
  const record = JSON.parse(original)
  await a.create(input)
  const page = () => a.page(Date.now(), 0, 10)
  assert.equal((await page()).counts.total, 2)
  await writeFile(path, '{"args":"private"')
  await mkdir(join(a.dir, 'task_directory.json'))
  const partial = await page()
  assert.equal(partial.counts.total, 1)
  assert.deepEqual(partial.diagnostics, { skipped: 2 })
  assert.equal(JSON.stringify(partial).includes('private'), false)
  await rm(join(a.dir, 'task_directory.json'), { recursive: true })
  for (const patch of [{ version: 2, owner: null }, { status: 'unknown' }, { createdAt: 'bad' },
    { ttlMs: -1 }, { taskId: 'other' }]) {
    const raw = JSON.stringify({ ...record, ...patch })
    await writeFile(path, raw)
    await b.init()
    assert.equal(await readFile(path, 'utf8'), raw)
    assert.equal((await a.page(Date.now(), 0, 1, 'failed')).diagnostics.skipped, 1)
    assert.equal(await a.get(taskId), null)
  }
  await writeFile(path, original)
  assert.equal((await page()).diagnostics.skipped, 0)
  assert.equal((await page()).counts.total, 2)
})
