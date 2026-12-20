/** R345. Exercise the shipped HTTP gateway with an isolated home and local tools. */
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const home = await mkdtemp(join(tmpdir(), 'gateway-observability-'))
const token = randomUUID()
Object.assign(process.env, {
  HOME: home, AGENT_ENV_HOME: home, AGENT_ENV_WORKSPACE_DIR: home,
  AGENT_ENV_UI_TOKEN: token, AGENT_ENV_SKILL_SYNC: '0', AGENT_ENV_AUTO_UPDATE: '0',
})
try {
  const { config } = await import('../agent-env-mcp-server/src/config.js')
  assert.equal(config.home, home)
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(config, { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  const client = new Client({ name: 'gateway-observability', version: '1.0.0' })
  try {
    await once(server, 'listening')
    const address = server.address()
    assert(address && typeof address !== 'string')
    const endpoint = new URL('http://127.0.0.1:' + address.port + '/mcp?profile=gateway')
    await client.connect(new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { Authorization: 'Bearer ' + token } },
    }))
    assert.equal((await client.listTools()).tools.length, 5)
    async function run(code: string, maxCalls = 12) {
      const result = await client.callTool({ name: 'code_mode_exec', arguments: { code, maxCalls } })
      const block = result.content.find(item => item.type === 'text')
      assert(block?.type === 'text')
      const body = JSON.parse(block.text)
      if (result.isError) throw new Error(body.message ?? body.error)
      return body
    }

    const exact = await run("console.log('x'.repeat(500)); return 1")
    const overflow = await run("console.log('x'.repeat(499) + '😀'); for(let i=0;i<52;i++) console.warn(i); return 2")
    const circular = await run("const item = {}; item.self = item; console.log(item); console.log(17n); return 3")
    const parallel = await run(`
      const calls = await Promise.allSettled(['task_list', 'handover_list'].map(t => mcp.call(t, {})))
      return calls.map(c => c.status === 'fulfilled' ? c.value.ok : c.reason.message.includes('CODE_MODE_MAX_CALLS') ? 'limit' : 'error')
    `, 1)
    assert.equal(exact.logs[0].length, 500)
    assert.equal(exact.logLoss, undefined)
    assert.equal(overflow.logs.length, 50)
    assert.equal(overflow.logs[0], 'x'.repeat(499))
    assert.equal(overflow.logs[49], '[warn] 48')
    assert.deepEqual(overflow.logLoss, { clipped: 1, dropped: 3, unserializable: 0 })
    assert.deepEqual(circular.logLoss, { clipped: 0, dropped: 0, unserializable: 2 })
    assert.equal(circular.logs.length, 0)
    assert.deepEqual(parallel.result, [true, 'limit'])
    assert.equal(parallel.callsCount, 1)
    assert.equal(parallel.calls[0].tool, 'task_list')
    assert.equal(parallel.calls[0].pending, undefined)
    const mixed = await run(`
      const calls = await Promise.allSettled([
        mcp.callProjected('task_list', {}, ['count']),
        mcp.call('handover_list', {}),
        mcp.call('task_list', {}),
      ])
      return calls.map(c => c.status)
    `, 2)
    assert.deepEqual(mixed.result, ['fulfilled', 'fulfilled', 'rejected'])
    assert.deepEqual(mixed.calls.map((c: {tool: string}) => c.tool), ['task_list', 'handover_list'])
    assert.deepEqual(mixed.calls.map((c: {index: number}) => c.index), [1, 2])
    const failure = await client.callTool({
      name: 'code_mode_exec',
      arguments: { code: "console.error('x'.repeat(501)); throw new Error('test failure')" },
    })
    assert(failure.isError)
    const errorText = failure.content.find(item => item.type === 'text')
    assert(errorText?.type === 'text')
    const details = JSON.parse(JSON.parse(errorText.text).hint)
    assert.deepEqual(details.logLoss, { clipped: 1, dropped: 0, unserializable: 0 })
    assert.equal(details.logs[0], '[error] ' + 'x'.repeat(500))
    console.log(JSON.stringify({
      exact: exact.logs[0].length, retained: overflow.logs.length, firstWellFormed: !/[\uD800-\uDFFF]/u.test(overflow.logs[0]),
      loss: overflow.logLoss ?? null, unprintableLines: circular.logs.length, unprintable: circular.logLoss ?? null,
      parallel: parallel.result, calls: parallel.callsCount,
    }))
  } finally {
    await client.close()
    server.close()
    await stopBackground()
  }
} finally {
  await rm(home, { recursive: true, force: true })
}
