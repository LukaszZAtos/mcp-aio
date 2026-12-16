import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { withLock } from '../agent-env-mcp-server/src/lib/lock.js'

for (const age of [0, 40_000]) {
  test(`an occupied lock aged ${age}ms survives a wait timeout`, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'lock-test-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const path = join(dir, 'job.lock')
    const now = Date.now()
    const stamp = new Date(now - age)
    const owner = JSON.stringify({ pid: process.pid, ts: stamp.getTime() })
    await writeFile(path, owner)
    await utimes(path, stamp, stamp)
    // Move past the wait deadline immediately after acquisition starts.
    const clock = t.mock.method(Date, 'now', () => now + 16_000)
    clock.mock.mockImplementationOnce(() => now)
    await assert.rejects(withLock(dir, 'job', async () => assert.fail('entered occupied lock')), { code: 'ETIMEDOUT' })
    assert.equal(await readFile(path, 'utf8'), owner)
    await rm(path)
    assert.equal(await withLock(dir, 'job', async () => 42), 42)
  })
}

test('an abandoned partial lock can still be recovered', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'lock-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'job.lock')
  await writeFile(path, '{')
  await utimes(path, new Date(0), new Date(0))
  assert.equal(await withLock(dir, 'job', async () => 42), 42)
})
