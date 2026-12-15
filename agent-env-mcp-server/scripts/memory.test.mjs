import assert from 'node:assert/strict'
import { mkdtemp, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { MemoryStore } from '../dist/store/memory.js'

test('colliding notes survive concurrent writes, deletion and import', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'memory-collision-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = new MemoryStore(dir)
  const keys = ['a b', 'a-b', 'a/b']
  await Promise.all(keys.map(key => store.set(key, key, [], 'overwrite')))
  for (const key of keys) assert.equal((await store.get(key)).value, key)
  for (const key of keys.slice(0, 2)) assert.ok(await store.delete(key))
  const note = await store.set(keys[2], 'extra', [], 'append')
  assert.equal(note.value, 'a/b\nextra')
  assert.equal((await store.list()).length, 1)
  await store.delete(note.key)
  const results = await Promise.all([1, 2].map(() => store.importRecord(note, { overwrite: false })))
  assert.deepEqual(results.sort(), ['imported', 'skipped'])
})

test('updates and deletes a legacy note at its original filename', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'memory-legacy-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = new MemoryStore(dir)
  await store.set('a b', 'old', [], 'overwrite')
  await rename(join(dir, 'a-b.json'), join(dir, 'a-b-legacy.json'))
  await store.set('a-b', 'keep', [], 'overwrite')
  await store.set('a b', 'new', [], 'overwrite')
  assert.equal((await store.list()).length, 2)
  assert.equal((await store.get('a b')).value, 'new')
  assert.ok(await store.delete('a b'))
  assert.equal(await store.get('a b'), null)
  assert.equal((await store.get('a-b')).value, 'keep')
})
