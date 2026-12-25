import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { DojoScheduleStore } from '../agent-env-mcp-server/src/store/dojo-scheduler.js'
import { RunStore } from '../agent-env-mcp-server/src/store/runs.js'
import { DojoTaskSchedulerService } from '../src/server/dojo-scheduler.js'

const HOUR = 3_600_000
const root = await mkdtemp(join(tmpdir(), 'dojo-recovery-'))
let starts = 0
let folder = 0

async function setup(finishBeforeReturn?: string) {
  const dir = join(root, String(++folder))
  const file = join(dir, 'schedules.json')
  const store = new DojoScheduleStore(file)
  await store.init()
  const service = () => new DojoTaskSchedulerService(...([
    { dojoScheduler: new DojoScheduleStore(file), runs: new RunStore(join(dir, 'runs.json')), orchestrator: { listProjects: async () => [] } },
    { startRun: async () => {
      const id = `run-${++starts}`
      if (finishBeforeReturn) await saveRun(id, finishBeforeReturn)
      return { run: { id } }
    } },
    {}, { subscribe: () => () => {}, publish: () => {} }, () => 0,
  ] as unknown as ConstructorParameters<typeof DojoTaskSchedulerService>))
  const add = (catchUpMissedRuns = true) => store.createTask({
    name: 'demo', prompt: 'demo', intervalMinutes: 60, registeredByAgent: 'test', allowedToolGroups: [], catchUpMissedRuns,
    nextRunAtOverride: new Date(Date.now() - 1_000).toISOString(),
  } as unknown as Parameters<DojoScheduleStore['createTask']>[0])
  const saveRun = (id: string, status: string) =>
    writeFile(join(dir, 'runs.json'), JSON.stringify({ runs: [{ id, status, errorReason: status === 'failed' ? 'offline' : null }] }))
  return { store, service, add, saveRun }
}

try {
  // A fast runner may finish before the scheduler even knows the run ID.
  for (const status of ['succeeded', 'failed']) {
    const { store, service, add } = await setup(status)
    const task = await add()
    const scheduler = service()
    const first = await scheduler.triggerTaskNow(task.id)
    assert.equal((await store.getTask(task.id))?.lastStatus, status)
    assert.equal(await store.finalizeExecutionByRunId(first.runId!, { status: 'failed', summary: 'late', durationMs: 1 }), false)
    const second = await scheduler.triggerTaskNow(task.id)
    assert.notEqual(second.runId, first.runId)
    assert.equal((await store.getTask(task.id))?.offlineRunCount, 2)
  }

  // Two schedulers and a manual trigger start a due task once.
  {
    const { store, service, add, saveRun } = await setup()
    const task = await add()
    const [a, b] = [service(), service()]
    const results = await Promise.all([a.tickDueTasks(), b.tickDueTasks()])
    assert.equal(results.flatMap((result) => result.triggered).length, 1)
    await assert.rejects(a.triggerTaskNow(task.id), /already running/)
    const runId = (await store.getTask(task.id))!.lastRunId!

    // After a restart the finished run is picked up and the task runs again.
    await saveRun(runId, 'failed')
    const restarted = service()
    assert.equal((await restarted.tickDueTasks()).triggered.length, 0)
    const saved = await store.getTask(task.id)
    assert.deepEqual([saved?.lastStatus, saved?.lastError, saved?.consecutiveFailures], ['failed', 'offline', 1])
    assert.equal(await store.finalizeExecutionByRunId(runId, { status: 'failed', summary: 'late', durationMs: 0 }), false)
    assert.equal((await store.getTask(task.id))?.consecutiveFailures, 1, 'an outcome counts once')
    assert.equal((await restarted.tickDueTasks(Date.now() + 2 * HOUR)).triggered.length, 1)
  }

  // A run cut off by the restart stays unfinished in the run store.
  {
    const { store, service, add, saveRun } = await setup()
    const task = await add()
    const live = service()
    await live.tickDueTasks()
    const runId = (await store.getTask(task.id))!.lastRunId!
    await saveRun(runId, 'running')
    assert.equal((await live.tickDueTasks(Date.now() + 2 * HOUR)).triggered.length, 0, 'the owner still tracks its run')
    const restarted = service()
    assert.equal((await restarted.tickDueTasks()).triggered.length, 0, 'a recent run may belong to another process')
    assert.equal((await restarted.tickDueTasks(Date.now() + 2 * HOUR)).triggered.length, 1)
    const { executions } = await store.listAll()
    assert.match(executions.find((item) => item.runId === runId)!.summary, /server stopped/)
  }

  // A process that stopped between the claim and the run releases the task.
  {
    const { store, service, add } = await setup()
    const task = await add()
    assert.ok(await store.markTaskStarted(task.id))
    assert.equal(await store.markTaskStarted(task.id), null)
    assert.equal((await service().tickDueTasks(Date.now() + 2 * HOUR)).triggered.length, 1)
  }

  // catchUpMissedRuns: false waits for the next date after downtime.
  {
    const { store, service, add } = await setup()
    const task = await add(false)
    const instance = service()
    assert.equal((await instance.tickDueTasks()).triggered.length, 0)
    const saved = await store.getTask(task.id)
    assert.equal(saved?.runCount, 0)
    assert.ok(Date.parse(saved!.nextRunAt!) > Date.now())
    assert.equal((await instance.tickDueTasks(Date.now() + 2 * HOUR)).triggered.length, 1)
  }
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5 })
}
console.log('dojo-schedule-recovery: ok')
