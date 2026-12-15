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
  const call = async (args: Record<string, string>) => {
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
})
