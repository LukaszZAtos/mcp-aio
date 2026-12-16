import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { TaskJobStore, type TaskJobStatus } from '../agent-env-mcp-server/src/store/task-jobs.js'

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
