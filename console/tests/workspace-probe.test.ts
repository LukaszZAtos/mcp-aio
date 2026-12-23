import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workspaceProbe } from '../src/server/workspace-probe.js'

test('workspace diagnosis only compares a visible project and a full revision', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'probe-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const hash = 'a'.repeat(40)
  let calls = 0
  const log = async () => {
    calls++
    return { isRepo: true, commits: [{ hash }] }
  }
  assert.equal((await workspaceProbe(join(dir, 'missing'), log)).state, 'unreadable')
  await writeFile(join(dir, '.private'), '')
  assert.equal((await workspaceProbe(dir, log)).state, 'empty')
  assert.equal(calls, 0)
  await writeFile(join(dir, 'project'), '')
  const first = await workspaceProbe(dir, log)
  assert.equal(first.state, 'detected')
  const match = await workspaceProbe(dir, log, hash.toUpperCase())
  assert.notEqual(match.attempt, first.attempt)
  assert.equal(match.state, 'match')
  assert.equal((await workspaceProbe(dir, log, 'b'.repeat(40))).state, 'mismatch')
  for (const isRepo of [false, true]) {
    const result = await workspaceProbe(dir, async () => ({ isRepo, commits: [] }))
    assert.equal(result.state, isRepo ? 'noHead' : 'noRepo')
  }
  const failure = await workspaceProbe(dir, async () => { throw new Error(dir) })
  assert.equal(failure.state, 'gitError')
  assert.deepEqual(Object.keys(failure).sort(), ['attempt', 'state'])
})
