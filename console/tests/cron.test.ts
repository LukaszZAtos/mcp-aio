import assert from 'node:assert/strict'
import test from 'node:test'
import { computeNextRunIso, matchesCronExpression, validateCronExpression } from '../agent-env-mcp-server/src/store/automations.js'

test('cron validates fields and finds distant dates', () => {
  const next = (cronExpr: string, from: Date) =>
    computeNextRunIso({ cronExpr, enabled: true, intervalMinutes: 60 }, from.getTime())
  assert.equal(next('0 0 1 * *', new Date(2026, 0, 2)), new Date(2026, 1, 1).toISOString())
  assert.equal(next('0 12 29 2 *', new Date(2025, 2, 1)), new Date(2028, 1, 29, 12).toISOString())
  assert.equal(next('5-20/5,45 * * * *', new Date(2026, 0, 1, 10, 5, 59)), new Date(2026, 0, 1, 10, 10).toISOString())
  assert.ok(matchesCronExpression('0 12 * * 7', new Date(2026, 0, 4, 12)))
  for (const field of ['60', '*/0', '5,,6', '10-2', '1/2/3']) {
    assert.throws(() => validateCronExpression(field + ' * * * *'))
  }
  assert.throws(() => validateCronExpression('0 0 31 2 *'))
})

test('cron_list previews five runs without changing stored jobs', async t => {
  const { Client } = await import('@modelcontextprotocol/client')
  const { McpServer, InMemoryTransport } = await import('@modelcontextprotocol/server')
  const { AutomationStore } = await import('../agent-env-mcp-server/src/store/automations.js')
  const { registerAutomationTools } = await import('../agent-env-mcp-server/src/tools/automations.js')
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = await mkdtemp(join(tmpdir(), 'cron-preview-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = new AutomationStore(join(dir, 'jobs.json'))
  const server = new McpServer({ name: 'cron', version: '1' })
  registerAutomationTools(server, store, { sessionId: 'test', agent: 'tester' })
  const client = new Client({ name: 'test', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
  t.after(async () => { await client.close(); await server.close() })
  const call = async (args: Record<string, string | number>) => {
    const response = await client.callTool({ name: 'cron_list', arguments: args })
    return { isError: response.isError, data: response.structuredContent as Record<string, unknown> | undefined }
  }
  const result = await call({ previewCron: '*/15 * * * *' })
  const runs = result.data?.runs as string[]
  assert.equal(runs.length, 5)
  assert.ok(result.data?.timeZone)
  assert.ok(runs.every((run, i) => new Date(run).getMinutes() % 15 === 0 && (!i || run > runs[i - 1]!)))
  assert.equal((await call({ previewCron: '0 0 31 2 *' })).isError, true)
  assert.deepEqual((await call({})).data?.cronJobs, [])
  const input = { name: 'sample', actionType: 'agent_run' as const, prompt: 'check', author: 'test' }
  const job = await store.createCronJob(input)
  const other = await store.createCronJob(input)
  for (const id of [job.id, job.id, other.id]) {
    const claim = await store.claimCronJob(id, 'manual')
    assert.ok(claim)
    await store.recordCronFinished(id, claim.claimId, { status: 'error', summary: 'failed', durationMs: 12 })
  }
  const filter = { jobId: job.id, status: 'error', limit: 1 }
  const first = (await call(filter)).data!
  assert.equal(first.totalExecutions, 2)
  assert.equal(first.nextOffset, 1)
  const last = (await call({ ...filter, offset: 1 })).data!
  assert.equal(last.nextOffset, null)
  assert.notDeepEqual(first.recentExecutions, last.recentExecutions)
  assert.equal((await call({ status: 'ok' })).data?.totalExecutions, 0)
})

test('Dojo preserves due dates and rejects overflow without evicting schedules', async t => {
  const { DojoScheduleStore } = await import('../agent-env-mcp-server/src/store/dojo-scheduler.js')
  const { mkdtemp, rm, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = await mkdtemp(join(tmpdir(), 'dojo-limit-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'schedules.json')
  const store = new DojoScheduleStore(file)
  const input = { name: 'scheduled', prompt: 'check', registeredByAgent: 'test' }
  const due = '2024-01-01T00:00:00.000Z'
  const first = await store.createTask({ ...input, enabled: true, nextRunAtOverride: due })
  assert.equal((await store.updateTask(first.id, { prompt: 'edited', enabled: true })).nextRunAt, due)
  assert.equal((await store.updateTask(first.id, { enabled: false })).nextRunAt, null)
  const tasks = Array.from({ length: 149 }, (_, i) => ({ ...first, id: String(i) }))
  await writeFile(file, JSON.stringify({ version: 1, tasks, executions: [] }))
  const results = await Promise.allSettled([store.createTask(input), store.createTask(input)])
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  await assert.rejects(store.createTask(input), /limit reached/)
  assert.equal((await store.listAll()).tasks.length, 150)
  assert.equal((await store.getTask('0'))?.nextRunAt, due)
})

test('cron claims serialize across stores and stale completions cannot replace a new run', async t => {
  const { AutomationStore } = await import('../agent-env-mcp-server/src/store/automations.js')
  const { mkdtemp, rm, writeFile, readFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = await mkdtemp(join(tmpdir(), 'cron-claim-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'jobs.json')
  const a = new AutomationStore(file)
  const b = new AutomationStore(file)
  const input = { name: 'job', actionType: 'agent_run' as const, prompt: 'check', author: 'test', enabled: true }
  const job = await a.createCronJob(input)
  const id = job.id
  assert.equal(await b.claimCronJob(id, 'scheduled'), null)
  const due = '2024-01-01T00:00:00Z'
  await writeFile(file, JSON.stringify({ version: 1, cronJobs: [{ ...job, nextRunAt: due }] }))
  assert.equal((await a.toggleCronJob(id, true)).nextRunAt, due)
  const claims = await Promise.all([a.claimCronJob(id, 'scheduled'), b.claimCronJob(id, 'manual')])
  assert.equal(claims.filter(Boolean).length, 1)
  assert.equal(await b.recoverInterruptedCronJobs(), 0)
  assert.equal((await b.listDueCronJobs()).length, 0)
  assert.ok(!JSON.stringify(await a.listAll()).includes('claimId'))
  const saved = JSON.parse(await readFile(file, 'utf8'))
  saved.claims[id].ownerInstance = 'previous-process'
  await writeFile(file, JSON.stringify(saved))
  assert.equal(await b.recoverInterruptedCronJobs(), 1)
  assert.equal(await b.recoverInterruptedCronJobs(), 0)
  assert.equal((await a.listAll()).executions[0]?.status, 'error')
  assert.equal(await a.claimCronJob(id, 'scheduled'), null)
  const next = await b.claimCronJob(id, 'manual')
  assert.ok(next)
  const outcome = { status: 'ok' as const, summary: 'done', durationMs: 1 }
  assert.equal(await a.recordCronFinished(id, claims.find(Boolean)!.claimId, outcome), null)
  assert.ok(await b.recordCronFinished(id, next.claimId, outcome))
  assert.equal(await b.recordCronFinished(id, next.claimId, outcome), null)
  assert.equal((await a.getCronJob(id))?.runCount, 2)
  for (const raw of ['{', '', '{"cronJobs":false}', '{"version":2}']) {
    await writeFile(file, raw)
    await assert.rejects(a.createCronJob(input), /automation store/)
    assert.equal(await readFile(file, 'utf8'), raw)
  }
})
