import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport, Server } from '@modelcontextprotocol/server'
import { TraceStore } from '../agent-env-mcp-server/src/store/traces.js'
import { redactMessage, redactText } from '../agent-env-mcp-server/src/lib/redact.js'

// A catalog contains thousands of strings. Take one environment snapshot
// per message and pick up rotations before the next response.
const originalEnv = process.env
let snapshots = 0
try {
  const values = { SAMPLE_API_KEY: 'synthetic-key-one' }
  process.env = new Proxy(values, {
    ownKeys(target) { snapshots++; return Reflect.ownKeys(target) },
  })
  const sample = { rows: ['synthetic-key-one', 'explicit-secret', { title: 'api-key: sample-token' }] }
  assert.deepEqual(redactMessage(sample, ['explicit-secret']), {
    rows: ['[REDACTED]', '[REDACTED]', { title: 'api-key: [REDACTED]' }],
  })
  assert.equal(snapshots, 1)
  values.SAMPLE_API_KEY = 'synthetic-key-two'
  assert.deepEqual(redactMessage(['synthetic-key-two', 'ordinary']), ['[REDACTED]', 'ordinary'])
  assert.equal(snapshots, 2)
} finally {
  process.env = originalEnv
}

{
  const original = process.env
  try {
    const secret = 'synthetic-key-"quoted"\nline'
    process.env = { SAMPLE_TOKEN: 'synthetic-key', SAMPLE_PASSWORD: secret }
    assert.equal(redactText(secret), '[REDACTED]')
    assert.equal(redactText(JSON.stringify(secret)), '"[REDACTED]"')
    assert.deepEqual(redactMessage([JSON.stringify({ text: secret })]), ['{"text":"[REDACTED]"}'])
  } finally {
    process.env = original
  }
}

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

const { createCatalogCache } = await import('../src/server/catalog-cache.js')
let clock = 0
const cached = createCatalogCache(10, () => clock)
const load = async () => [{ name: 'example', inputSchema: { type: 'object' as const } }]
const initial = await cached('', load)
assert.equal(await cached('', load), initial)
clock = 10
assert.notEqual(await cached('', load), initial)
const healed = await cached('healed', load)
assert.notEqual(await cached('healed-again', load), healed)
assert.notEqual(await cached(null, load), await cached(null, load))
await assert.rejects(cached('', async () => { throw new Error('offline') }), /offline/)
let resolveSlow!: (tools: Awaited<ReturnType<typeof load>>) => void
const slow = new Promise<Awaited<ReturnType<typeof load>>>(resolve => { resolveSlow = resolve })
const pending = cached('previous', () => slow)
const current = await cached('current', load)
resolveSlow(await load())
await pending
assert.equal(await cached('current', load), current)
console.log('Catalog cache expiry, invalidation, failures and concurrent refresh passed')

// Sustained reads reuse only definitions. Bound their age even under continuous traffic.
let time = 0
const active = createCatalogCache(10_000, () => time)
const activeEntry = await active('stable', load)
for (time = 9_000; time < 60_000; time += 9_000) {
  assert.equal(await active('stable', load), activeEntry)
}
time = 60_000
const freshEntry = await active('stable', load)
assert.notEqual(freshEntry, activeEntry)
time += 9_999
assert.equal(await active('stable', load), freshEntry)
time += 10_000
assert.notEqual(await active('stable', load), freshEntry)
console.log('Catalog idle and absolute expiry passed')

const concurrent = createCatalogCache()
let builds = 0
const counted = async () => { builds++; return load() }
const burst = await Promise.all(Array.from({ length: 10 }, () => concurrent('same', counted)))
assert.equal(builds, 1)
assert.ok(burst.every(result => result === burst[0]))
await Promise.all([concurrent(null, counted), concurrent(null, counted)])
assert.equal(builds, 3)
const fail = async () => { builds++; throw new Error('registry offline') }
await Promise.all([1, 2].map(() => assert.rejects(concurrent('bad', fail), /registry offline/)))
assert.equal(builds, 4)
await concurrent('bad', counted)
assert.equal(builds, 5)

const owner = new AbortController()
const stuck = concurrent('cancel', () => new Promise<never>(() => {}), owner.signal)
const followers = [concurrent('cancel', counted), concurrent('cancel', counted)]
await Promise.resolve()
owner.abort()
await assert.rejects(stuck, /catalog_owner_cancelled/)
const [a1, a2] = await Promise.all(followers)
assert.equal(a1, a2)
assert.equal(builds, 6)
console.log('Catalog burst, dynamic bypass, failure recovery and owner cancellation passed')

const stale = new AbortController()
const obsolete = concurrent('old', () => new Promise<never>(() => {}), stale.signal)
const waiting = concurrent('old', counted)
const fresh = await concurrent('fresh', counted)
stale.abort()
await assert.rejects(obsolete, /catalog_owner_cancelled/)
await waiting
assert.equal(await concurrent('fresh', counted), fresh)
