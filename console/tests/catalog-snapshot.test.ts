import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport, Server } from '@modelcontextprotocol/server'
import { TraceStore } from '../agent-env-mcp-server/src/store/traces.js'

const server = new Server({ name: 'catalog-test', version: '1' }, { capabilities: { tools: {} } })
const client = new Client({ name: 'catalog-reader', version: '1' })
const [a, b] = InMemoryTransport.createLinkedPair()
let pages = 0
server.setRequestHandler('tools/list', request => {
  pages++
  assert.equal(request.params?.cursor, pages === 1 ? undefined : 'next')
  return {
    tools: [{ name: 'tool_' + pages, inputSchema: { type: 'object' as const } }],
    ...(pages === 1 ? { nextCursor: 'next' } : {}),
  }
})
try {
  await server.connect(b)
  await client.connect(a)
  assert.deepEqual((await client.listTools()).tools.map(t => t.name), ['tool_1', 'tool_2'])
} finally {
  await Promise.all([client.close(), server.close()])
}

const dir = await mkdtemp(join(tmpdir(), 'catalog-snapshot-'))
try {
  const traces = new TraceStore(dir)
  for (const [tokenId, tool] of [['a','first'], ['b','private'], ['a','last']] as const) {
    traces.record({ tokenId, tool, kind: 'tool', agent: 'test', sessionId: 'session', status: 'ok' })
  }
  await traces.waitForPending()
  const scope = { access: { ownerId: 'a' }, limit: 1000 }
  const recent = await traces.read(scope)
  const snapshot = traces.analyzeSnapshot(Object.freeze(recent))
  assert.deepEqual(recent.map(t => t.tool), ['last', 'first'])
  assert.deepEqual(snapshot.tools, (await traces.analyze(scope)).tools)
  assert.deepEqual(snapshot.tools.map(t => t.tool).sort(), ['first', 'last'])
} finally {
  await rm(dir, { recursive: true, force: true })
}
console.log('Catalog pagination and owner-scoped snapshot passed')
