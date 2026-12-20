import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { config } from '../agent-env-mcp-server/src/config.js'
import { AppsManager } from '../agent-env-mcp-server/src/apps/manager.js'
import { AppStore } from '../agent-env-mcp-server/src/store/apps.js'
import { TaskStore } from '../agent-env-mcp-server/src/store/tasks.js'
import assert from 'node:assert/strict'
import { registerEnvTools } from '../agent-env-mcp-server/src/tools/env.js'

let overview!: () => Promise<{ content: { text: string }[] }>
let broken = true
const empty = { list: async () => [] }
const read = async () => {
  if (broken) throw new Error('private storage detail')
  return []
}
const args = [
  { registerTool(name: string, _: unknown, handler: typeof overview) {
    if (name === 'env_overview') overview = handler
  } },
  { workspaceDir: process.cwd(), name: 'recovery' },
  { list: async () => [{ key: 'available' }] },
  { list: read },
  { summary: async () => ({ events: 3 }) },
  { overview: async () => ({ sessionIds: ['session-a'], recent: [{ id: 'key-a', sessionId: 'session-a' }] }) },
  { list: async () => ({ apps: [], engine: { available: false } }) },
  empty,
  { counts: async () => ({ done: 2 }) },
  { names: read },
] as unknown as Parameters<typeof registerEnvTools>
registerEnvTools(...args)
const raw = (await overview()).content[0].text
assert(!raw.includes('private storage detail'))
const partial = JSON.parse(raw)
assert.equal(partial.partial, true)
assert.deepEqual(partial.unavailable, ['secrets', 'skills'])
assert.deepEqual(partial.memoryKeys, ['available'])
assert.deepEqual(partial.skills, [])
for (const key of ['skills', 'secrets']) assert.equal(partial.counts[key], null)
assert.equal(partial.counts.traces, 3)
assert.equal(partial.counts.handovers, 1)
assert.deepEqual(partial.recentHandovers.map((h: { id: string }) => h.id), ['key-a'])
broken = false
const recovered = JSON.parse((await overview()).content[0].text)
assert.equal(recovered.partial, undefined)
assert.equal(recovered.counts.skills, 0)

const dir = await mkdtemp(join(tmpdir(), 'dashboard-availability-'))
const now = Date.now
try {
  const taskFile = join(dir, 'tasks.json')
  const tasks = new TaskStore(taskFile)
  const rows = Array.from({ length: 103 }, (_, n) => ({
    id: String(n), status: n % 2 ? 'doing' : 'todo', updatedAt: new Date(n * 1000).toISOString(),
  }))
  await writeFile(taskFile, JSON.stringify({ version: 1, tasks: rows }))
  const snapshot = await tasks.overview()
  assert.deepEqual(snapshot.recent, await tasks.list({ limit: 100 }))
  assert.deepEqual(snapshot.counts, await tasks.counts())
  assert.equal(snapshot.counts.open, 103)
  assert.equal(snapshot.recent[0]?.id, '102')
  assert.deepEqual(snapshot.openTasks, snapshot.recent.slice(0, 8))

  const mixed = rows.map((row, i) => ({
    ...row, sessionId: i < 2 ? 'mine' : 'other',
    status: i < 2 ? row.status : i % 2 ? 'done' : 'dropped',
  }))
  await writeFile(taskFile, JSON.stringify({ version: 1, tasks: mixed }))
  const mine = await tasks.overview(new Set(['mine']))
  assert.deepEqual(mine.counts, { total: 2, todo: 1, doing: 1, done: 0, dropped: 0, open: 2 })
  assert.deepEqual(mine.recent.map(t => t.id), ['1', '0'])
  assert.deepEqual(mine.openTasks.map(t => t.id), ['1', '0'])
  const all = await tasks.overview()
  assert.equal(all.counts.total, 103)
  assert.equal(all.counts.open, 2)
  assert.deepEqual(all.openTasks.map(t => t.id), ['1', '0'])
  assert.equal((await tasks.overview(new Set())).counts.total, 0)

  if (process.platform !== 'win32') {
    const binary = join(dir, 'docker')
    const calls = binary + '.calls'
    await writeFile(binary, `#!/bin/sh
echo probe >> "$0.calls"
test -e "$0.down" && exit 1
echo 'client|server'
`, { mode: 0o755 })
    const apps = new AppsManager({ ...config, dockerBin: binary }, new AppStore(join(dir, 'apps.json')))
    let clock = now()
    Date.now = () => clock
    assert.deepEqual(await Promise.all(Array.from({ length: 16 }, () => apps.dashboardAvailability())), Array(16).fill(true))
    await writeFile(binary + '.down', '')
    assert.equal(await apps.dashboardAvailability(), true)
    assert.equal(await readFile(calls, 'utf8'), 'probe\n')
    assert.equal((await apps.list()).engine.available, false)
    clock += 30_000
    assert.equal(await apps.dashboardAvailability(), false)
    await rm(binary + '.down')
    clock += 4_999
    assert.equal(await apps.dashboardAvailability(), false)
    clock++
    assert.equal(await apps.dashboardAvailability(), true)
    assert.equal(await readFile(calls, 'utf8'), 'probe\n'.repeat(4))
  }
  console.log('PASS overview task totals, concurrent Docker probe, live app list and recovery')
} finally {
  Date.now = now
  await rm(dir, { recursive: true, force: true })
}
