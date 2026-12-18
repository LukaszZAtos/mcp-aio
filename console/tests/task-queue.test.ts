import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { TASK_JOB_RETENTION_MS, TaskJobStore, type TaskJobStatus } from '../agent-env-mcp-server/src/store/task-jobs.js'

const input = { tool: 'demo', args: {}, profile: 'full', tokenId: null, ttlMs: 120000, pollIntervalMs: 10 }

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
  await Promise.all([a.answer(taskId, { yes: true }), b.answer(taskId, { yes: true })])
  await waitFor(a, taskId, 'completed')
  assert.deepEqual(calls, [{ yes: true }])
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
  await a.pause(taskId, { choose: {} }, null)
  a.dispose()
  await b.init()
  b.setFallbackRunner(async (_, __, answers) => ({ answers, unsupported: 1n }))
  await b.answer(taskId, { continue: true })
  const failed = await waitFor(b, taskId, 'failed')
  assert.match(failed.error!.message, /BigInt/i)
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
