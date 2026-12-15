import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { TraceStore } from '../agent-env-mcp-server/src/store/traces.js'

test('trace retention preserves concurrent writes and recovers after torn records', async t => {
  const tempRoot = await mkdtemp(join(tmpdir(), 'mcp-traces-'))
  t.after(() => rm(tempRoot, { recursive: true, force: true }))
  const dir = join(tempRoot, 'trace-regressions')
  const path = join(dir, 'events.jsonl')
  const store = new TraceStore(dir, 4)
  const peer = new TraceStore(dir, 4)
  const event = { sessionId: 'test', kind: 'tool' as const, agent: 'agent', status: 'ok' as const }
  for (let i = 0; i < 20; i++) store.record({ ...event, id: String(i) })
  await store.waitForPending()
  const disk = await readFile(path, 'utf8')
  assert.equal(disk.trim().split('\n').length, 4)
  assert.deepEqual((await store.read()).map(e => e.id), ['19', '18', '17', '16'])
  assert.deepEqual(await store.read({ limit: 0 }), [])
  assert.equal(await readFile(path, 'utf8'), disk)

  await writeFile(path, 'null\n42\n{}\n' + disk + '{"partial":')
  assert.equal((await store.summary()).events, 4)
  const meta = { label: 'original' }
  store.record({ ...event, id: 'after', meta })
  meta.label = 'changed'
  await store.waitForPending()
  assert.equal((await store.read())[0]?.meta?.label, 'original')
  for (let i = 0; i < 8; i++) {
    store.record({ ...event, id: 'left' + i })
    peer.record({ ...event, id: 'right' + i })
    await Promise.all([store.waitForPending(), peer.waitForPending()])
    const ids = (await store.read()).map(e => e.id)
    assert.equal(ids.length, 4)
    assert.ok(ids.includes('left' + i) && ids.includes('right' + i))
    assert.ok((await readFile(path, 'utf8')).trim().split('\n').length <= 5)
  }

  await writeFile(path, '{"unfinished":')
  peer.record({ ...event, id: 'complete' })
  assert.deepEqual((await peer.read()).map(e => e.id), ['complete'])
  const cyclic: Record<string, unknown> = {}
  cyclic.self = cyclic
  peer.record({ ...event, id: 'cyclic', meta: cyclic })
  assert.equal((await peer.read())[0]?.meta?.serializationFailed, true)
  peer.record({ ...event, id: 'traced', traceId: '0123456789abcdef0123456789abcdef' })
  assert.deepEqual((await peer.read({ traceId: '0123456789abcdef0123456789abcdef' })).map(e => e.id), ['traced'])
})
