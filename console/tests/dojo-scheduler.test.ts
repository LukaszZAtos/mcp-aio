import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Client } from '@modelcontextprotocol/client'
import { McpServer, InMemoryTransport } from '@modelcontextprotocol/server'
import { DojoScheduleStore } from '../agent-env-mcp-server/src/store/dojo-scheduler.js'
import { RunStore } from '../agent-env-mcp-server/src/store/runs.js'
import { registerDojoSchedulerAndInteractionTools } from '../agent-env-mcp-server/src/tools/dojo-scheduler.js'
import { DojoTaskSchedulerService } from '../src/server/dojo-scheduler.js'

const input = { name: 'nightly', prompt: 'check', registeredByAgent: 'test', nextRunAtOverride: '2020-01-01T00:00:00Z' }

test('two schedulers launch once and recover a missed terminal event after restart', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dojo-restart-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'tasks.json')
  const runsFile = join(dir, 'runs.json')
  const store = new DojoScheduleStore(file)
  const task = await store.createTask(input)
  let starts = 0
  const service = () => {
    const deps = [
      { dojoScheduler: new DojoScheduleStore(file), runs: new RunStore(runsFile), orchestrator: { listProjects: async () => [] } },
      { startRun: async () => ({ run: { id: 'run-' + ++starts } }) },
      {}, { subscribe: () => () => {}, publish: () => {} }, () => 0,
    ] as unknown as ConstructorParameters<typeof DojoTaskSchedulerService>
    const instance = new DojoTaskSchedulerService(...deps)
    t.after(() => instance.stop())
    return instance
  }
  const skipped = await store.createTask({ ...input, catchUpMissedRuns: false })
  const a = service()
  const b = service()
  const results = await Promise.all([a.tickDueTasks(), b.tickDueTasks()])
  assert.equal(results.flatMap(r => r.triggered).length, 1)
  const deferred = await store.getTask(skipped.id)
  assert.equal(deferred?.runCount, 0)
  assert.ok(Date.parse(deferred!.nextRunAt!) > Date.now())
  await assert.rejects(a.triggerTaskNow(task.id), /already running/)
  assert.equal(starts, 1)
  a.stop()
  b.stop()
  await writeFile(runsFile, JSON.stringify({ runs: [{ id: 'run-1', status: 'failed', errorReason: 'offline' }] }))
  const restarted = service()
  await restarted.tickDueTasks()
  const saved = await store.getTask(task.id)
  assert.equal(saved?.lastStatus, 'failed')
  assert.equal(saved?.lastError, 'offline')
  assert.equal(saved?.consecutiveFailures, 1)
  assert.equal(await store.finalizeExecutionByRunId('run-1', { status: 'failed', summary: 'late', durationMs: 0 }), false)
  assert.equal((await store.getTask(task.id))?.consecutiveFailures, 1)
  assert.equal(starts, 1)
  assert.equal(await store.markTaskStarted(task.id, Date.now(), { onlyDue: true }), null)
  await store.updateTask(task.id, { enabled: false })
  assert.equal(await store.markTaskStarted(task.id, Date.now(), { onlyDue: true }), null)
  await writeFile(file, '{"tasks":[')
  await assert.rejects(store.createTask(input), /schedule store/)
  assert.equal(await readFile(file, 'utf8'), '{"tasks":[')
})

test('dojo_schedule_list filters before paging across the retained execution history', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dojo-pages-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'tasks.json')
  const store = new DojoScheduleStore(file)
  const task = await store.createTask(input)
  const executions = Array.from({ length: 120 }, (_, i) => ({
    id: String(i), taskId: task.id, status: i < 2 ? 'failed' : 'succeeded', createdAt: new Date(i * 1000).toISOString(),
  }))
  await writeFile(file, JSON.stringify({ version: 1, tasks: [task], executions }))
  const server = new McpServer({ name: 'dojo', version: '1' })
  const unused = {} as never
  registerDojoSchedulerAndInteractionTools(server, {
    dojoScheduler: store, interactionLogs: unused, collaborations: unused, orchestrator: unused,
  }, { agent: 'tester', sessionId: 'test' })
  const client = new Client({ name: 'test', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
  t.after(async () => { await client.close(); await server.close() })
  const created = await client.callTool({ name: 'dojo_schedule_create', arguments: {
    name: 'skip late', prompt: 'check docs', catchUpMissedRuns: false,
  } })
  assert.ok(!created.isError)
  assert.equal((created.structuredContent as { task: { catchUpMissedRuns: boolean } }).task.catchUpMissedRuns, false)
  for (const offset of [0, 1]) {
    const response = await client.callTool({ name: 'dojo_schedule_list', arguments: {
      taskId: task.id, status: 'failed', offset, limit: 1,
    } })
    assert.ok(!response.isError)
    const page = response.structuredContent as { totalExecutions: number; nextOffset: number | null; recentExecutions: { id: string }[] }
    assert.equal(page.totalExecutions, 2)
    assert.equal(page.nextOffset, offset ? null : 1)
    assert.equal(page.recentExecutions[0]?.id, offset ? '0' : '1')
  }
})
