import assert from 'node:assert/strict'
import { appendFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { TraceStore } from '../agent-env-mcp-server/src/store/traces.js'

const event = { sessionId: 'demo', agent: 'tester', kind: 'tool', status: 'ok' } as const

async function setup(t: TestContext, retention = 4000) {
  const dir = await mkdtemp(join(tmpdir(), 'trace-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return { store: new TraceStore(dir, retention), file: join(dir, 'events.jsonl') }
}

test('bad trace lines do not break summaries or filtered reads', async t => {
  const { store, file } = await setup(t)
  await appendFile(file, 'null\n42\n[]\n{}\n{\n')
  const good = store.record(event)
  assert.deepEqual(await store.read({ sessionId: event.sessionId }), [good])
  assert.equal((await store.summary()).events, 1)
  assert.deepEqual(await store.read({ limit: 0 }), [])
})

test('failed background writes are reported without payloads and later writes recover', async t => {
  const { store, file } = await setup(t)
  const warn = t.mock.method(console, 'warn', () => {})
  await mkdir(file)
  store.record({ ...event, args: 'private' })
  await store.waitForPending()
  assert.equal(warn.mock.callCount(), 1)
  assert.doesNotMatch(JSON.stringify(warn.mock.calls[0].arguments), /private|trace-test-/)
  await rm(file, { recursive: true })
  const good = store.record(event)
  assert.deepEqual(await store.read(), [good])
})

test('a warm cache respects the same retention threshold as a cold read', async t => {
  const { store } = await setup(t, 2)
  store.record(event)
  await store.read()
  const second = store.record(event)
  const third = store.record(event)
  assert.deepEqual(await store.read(), [third, second])
})

test('compaction preserves writes queued during a read', async t => {
  const { store, file } = await setup(t, 2)
  for (let i = 0; i < 3; i++) store.record(event)
  await store.waitForPending()
  const pending = store.summary()
  const latest = store.record(event)
  await pending
  await store.waitForPending()
  const reopened = new TraceStore(dirname(file), 2)
  assert.equal((await reopened.read())[0]?.id, latest.id)
})
