import assert from 'node:assert/strict'
import test from 'node:test'
import { searchToolCatalog } from '../agent-env-mcp-server/src/tools/tool-search.js'

test('search ranks exact names and bilingual intent above incidental mentions', () => {
  for (const q of ['wyszukaj notatkę', 'find my notes', 'memory_search']) {
    const catalog = ['memory_delete', 'memory_search', 'browser_open'].map(name => ({
      name, group: 'test', title: name, description: '', source: 'builtin' as const,
    }))
    const page = searchToolCatalog(catalog, { query: q })
    assert.equal(page.matches[0]?.name, 'memory_search')
    assert.ok(!page.matches.some(hit => hit.name === 'browser_open'))
  }
})

test('tool_search respects the live catalog, macro filter and page boundaries', async t => {
  const { Client } = await import('@modelcontextprotocol/client')
  const { McpServer, InMemoryTransport } = await import('@modelcontextprotocol/server')
  const { registerSourceTools } = await import('../agent-env-mcp-server/src/tools/sources.js')
  const server = new McpServer({ name: 'catalog', version: '1' })
  const names = ['macro_alpha', 'macro_beta', 'custom_other', 'memory_get']
  const catalog = names.map(name => ({ name, title: name, description: '' }))
  // Only tool_search is invoked. Fail if it tries to access unrelated stores.
  const unused = new Proxy({}, { get() { throw new Error('unexpected store access') } }) as never
  registerSourceTools(server, unused, unused, unused, unused, { getToolCatalog: () => catalog })
  const client = new Client({ name: 'test', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
  t.after(async () => { await client.close(); await server.close() })
  const search = async (args: Record<string, unknown>) => {
    const response = await client.callTool({ name: 'tool_search', arguments: args })
    assert.ok(!response.isError)
    return response.structuredContent as { matches: { tool: string }[]; total: number; nextOffset: number | null }
  }
  const first = await search({ group: 'macro', limit: 1 })
  assert.equal(first.total, 2)
  assert.equal(first.nextOffset, 1)
  const last = await search({ group: 'macro', limit: 1, offset: first.nextOffset })
  assert.deepEqual([...first.matches, ...last.matches].map(m => m.tool), ['macro_alpha', 'macro_beta'])
  assert.equal(last.nextOffset, null)
  assert.deepEqual((await search({ offset: 100 })).matches, [])
  catalog.length = 0
  assert.equal((await search({})).total, 0)
})

test('Code Mode pages search results and preserves JSON under output limits', async t => {
  const { Client } = await import('@modelcontextprotocol/client')
  const { McpServer, InMemoryTransport } = await import('@modelcontextprotocol/server')
  const { registerGatewayTools } = await import('../agent-env-mcp-server/src/tools/gateway.js')
  const server = new McpServer({ name: 'gateway', version: '1' })
  registerGatewayTools(server, {
    listDispatchableCatalog: () => ['memory_set', 'memory_search'].map(name => ({ name, title: name, description: '' })),
    isToolDispatchable: () => false,
    invokeGuardedTool: async () => { throw new Error('unexpected dispatch') },
    maxOutputChars: 400,
  })
  const client = new Client({ name: 'test', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
  t.after(async () => { await client.close(); await server.close() })
  const run = async (code: string) => {
    const response = await client.callTool({ name: 'code_mode_exec', arguments: { code } })
    assert.ok(!response.isError)
    const text = (response.content as { text: string }[])[0]!.text
    assert.ok(text.length <= 400)
    return JSON.parse(text)
  }
  const page = await run(`return mcp.search('wyszukaj notatki', {limit: 1})`)
  assert.equal(page.result.matches[0].tool, 'memory_search')
  assert.equal(page.result.nextOffset, 1)
  const next = await run(`return mcp.search('wyszukaj notatki', {limit: 1, offset: 1})`)
  assert.equal(next.result.matches[0].tool, 'memory_set')
  assert.equal(next.result.nextOffset, null)
  const big = await run(`return '"'.repeat(1000)`)
  assert.ok(big.truncated && big.result.preview.length > 0)
  assert.equal(big.result.originalChars, 2002)
  assert.ok((await run(`console.log('x'.repeat(500)); return 42`)).truncated)
})
