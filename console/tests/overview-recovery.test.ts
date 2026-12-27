import { mkdir, mkdtemp, rename, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { config } from '../agent-env-mcp-server/src/config.js'
import { AppsManager } from '../agent-env-mcp-server/src/apps/manager.js'
import { AppStore } from '../agent-env-mcp-server/src/store/apps.js'
import { SkillStore } from '../agent-env-mcp-server/src/store/skills.js'
import { OutcomeStore } from '../agent-env-mcp-server/src/store/outcomes.js'
import { TraceStore } from '../agent-env-mcp-server/src/store/traces.js'
import { SchemaTooNewError } from '../agent-env-mcp-server/src/store/schema.js'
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
  { overview: read },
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

// A busy hub must still get its orientation inline, not a notice about an artifact.
const longText = 'Guide users through a workflow. '.repeat(20).trim()
const busy = [...args] as unknown[]
busy[2] = { list: async () => Array.from({ length: 200 }, (_, i) => ({ key: `project/coordination/a-rather-long-memory-key-${i}` })) }
busy[3] = { overview: async () => Array.from({ length: 60 }, (_, i) => ({ slug: `skill-${i}`, name: `skill-${i}`, description: longText })) }
registerEnvTools(...(busy as Parameters<typeof registerEnvTools>))
const summaryText = (await overview()).content[0].text
const summary = JSON.parse(summaryText)
assert.ok(summaryText.length < 12_000, `the default overview must stay small, got ${summaryText.length} characters`)
assert.equal(summary.toolGroupCounts.environment, 3)
assert.equal(summary.counts.skills, 60)
assert.ok(summary.skills.every((s: { description: string }) => s.description.length <= 120 && s.description.endsWith('…')))
assert.match(summary.more, /tool_search/)
assert.ok(summary.manualSetup.postman)

const dir = await mkdtemp(join(tmpdir(), 'dashboard-availability-'))
const now = Date.now
try {
  const skillsDir = join(dir, 'skills')
  const skills = new SkillStore(skillsDir)
  for (const slug of ['a', 'b', 'empty', '.hidden']) await mkdir(join(skillsDir, slug), { recursive: true })
  await writeFile(join(skillsDir, 'a', 'SKILL.md'), '---\nname: Zed\ndescription: Check\n---\nInstructions')
  await writeFile(join(skillsDir, 'b', 'SKILL.md'), 'Legacy instructions')
  await writeFile(join(skillsDir, '.hidden', 'SKILL.md'), 'Hidden')
  const projected = (await skills.list()).map(({ slug, name, description }) => ({ slug, name, description }))
  assert.equal(projected.length, 2)
  assert.deepEqual(await skills.overview(), projected)
  await writeFile(join(skillsDir, 'a', 'SKILL.md'), '---\nschema_version: 9999\n---\nFuture')
  await assert.rejects(skills.overview(), SchemaTooNewError)

  const traceDir = join(dir, 'traces')
  const traces = new TraceStore(traceDir, 6000)
  await traces.init()
  const records = Array.from({ length: 5003 }, (_, i) => ({
    sessionId: i === 0 ? 'first' : i > 5000 ? 'private' : 'recent',
    tokenId: i === 5002 ? null : i === 5001 ? 'other' : 'mine',
    ts: new Date(i).toISOString(), status: i === 0 ? 'error' : 'ok',
  }))
  await writeFile(join(traceDir, 'events.jsonl'), records.map(row => JSON.stringify(row)).join('\n') + '\n')
  const scoped = await traces.overview({ ownerId: 'mine' })
  assert.deepEqual(scoped.sessionIds, ['first', 'recent'])
  assert.deepEqual(scoped.summary, { events: 5001, sessions: 2, errors: 1, lastAt: new Date(5000).toISOString() })
  const operator = await traces.overview({ operator: true })
  assert.equal(operator.summary.events, 5003)
  assert.deepEqual(operator.sessionIds, [])
  assert.deepEqual(operator.summary, await traces.summary())
  assert.deepEqual((await traces.overview({})).summary, { events: 0, sessions: 0, errors: 0, lastAt: null })

  const tail = records.slice(0, 3).map((row, i) => JSON.stringify({ ...row, id: 'id-' + i, agent: 'żółć' }) + '\n')
  const lastTwo = Buffer.byteLength(tail.slice(1).join(''))
  for (const [budget, expected] of [[lastTwo, ['id-2', 'id-1']], [lastTwo - 1, ['id-2']]] as const) {
    await writeFile(join(traceDir, 'events.jsonl'), tail.join(''))
    const limited = new TraceStore(traceDir, 10, { maxReadBytes: budget })
    assert.deepEqual((await limited.read()).map(event => event.id), expected)
    assert.deepEqual((await limited.read()).map(event => event.id), expected)
  }

  // Pause compaction after the tail read while a second instance appends.
  await writeFile(join(traceDir, 'events.jsonl'), tail.join(''))
  const trimming = new TraceStore(traceDir, 10, { maxReadBytes: lastTwo })
  const writer = new TraceStore(traceDir)
  const reader = trimming as unknown as { readTail: (path: string, size: number, bytes: number) => Promise<string> }
  const originalRead = reader.readTail.bind(trimming)
  reader.readTail = async (...args) => {
    const snapshot = await originalRead(...args)
    writer.record({ id: 'later', sessionId: 's', agent: 'test', kind: 'tool', status: 'ok' })
    await writer.waitForPendingStrict()
    return snapshot
  }
  await trimming.summary()
  assert.equal((await writer.read())[0]?.id, 'later', 'trimming a stale snapshot must not erase a later append')

  // The next request must not join an old read after a local append.
  await writeFile(join(traceDir, 'events.jsonl'), tail.join(''))
  let afterAppend: Promise<string | undefined> | undefined
  reader.readTail = async (...args) => {
    reader.readTail = originalRead
    const snapshot = await originalRead(...args)
    trimming.record({ id: 'local', sessionId: 's', agent: 'test', kind: 'tool', status: 'ok' })
    await trimming.waitForPendingStrict()
    afterAppend = trimming.read().then(events => events[0]?.id)
    return snapshot
  }
  await trimming.summary()
  assert.equal(await afterAppend, 'local')

  // record() returns immediately. A failure before the next caller awaits the
  // queue must not be an unhandled rejection, and strict callers must see it.
  const background = new TraceStore(join(dir, 'background-traces'))
  let attempted!: () => void
  const writing = new Promise<void>(resolve => { attempted = resolve })
  const failed = new Error('test trace serialization failed')
  const event = { sessionId: 's', agent: 'test', kind: 'tool', status: 'ok' } as const
  background.record({ ...event, meta: { toJSON() { attempted(); throw failed } } })
  await writing
  await new Promise(resolve => setImmediate(resolve))
  await assert.rejects(background.waitForPendingStrict(), error => error === failed)
  background.record({ ...event, id: 'recovered' })
  await background.waitForPendingStrict()
  assert.deepEqual((await background.read()).map(item => item.id), ['recovered'])

  const occupied = join(dir, 'occupied')
  await writeFile(occupied, 'not a directory')
  const brokenStore = new TraceStore(join(occupied, 'traces'))
  brokenStore.record(event)
  await assert.rejects(brokenStore.waitForPendingStrict(), { code: 'ENOTDIR' })
  await brokenStore.waitForPending()
  console.log('PASS failed trace writes remain observable without terminating the server')

  // OutcomeStore.append also returns before its queued JSON serialization.
  const ledger = new OutcomeStore(join(dir, 'background-outcomes.jsonl'))
  const sample = { source: 'test_sample', kind: 'sample_run', outcome: 'failed' } as const
  const discarded = ledger.append(sample)
  Object.defineProperty(discarded, 'toJSON', { value: () => { throw failed } })
  await new Promise(resolve => setImmediate(resolve))
  await ledger.waitForPending()
  assert.equal((await ledger.record(sample)).ok, true)
  const unavailable = new OutcomeStore(join(occupied, 'ledger.jsonl'))
  assert.equal((await unavailable.record(sample)).ok, false)
  console.log('PASS failed background outcome writes do not mask later durable results')

  const cached = new TraceStore(join(dir, 'cached-traces'), 2)
  for (let n = 0; n < 3; n++) {
    cached.record({ id: String(n), sessionId: 's', agent: 'test', kind: 'tool', status: 'ok' })
    await cached.waitForPendingStrict()
    await cached.summary()
  }
  assert.deepEqual((await cached.read()).map(event => event.id), ['2', '1'])

  // An atomic replacement can have exactly the same length and different owners.
  const replaced = new TraceStore(traceDir)
  const path = join(traceDir, 'events.jsonl')
  const original = JSON.stringify({ id: 'old', tokenId: 'aa', sessionId: 'old', status: 'ok' }) + '\n'
  const replacement = original.replaceAll('old', 'new').replace('aa', 'bb')
  assert.equal(Buffer.byteLength(original), Buffer.byteLength(replacement))
  await writeFile(path, original)
  assert.deepEqual((await replaced.overview({ ownerId: 'aa' })).sessionIds, ['old'])
  await writeFile(path + '.tmp', replacement)
  await rename(path + '.tmp', path)
  assert.equal((await replaced.overview({ ownerId: 'aa' })).summary.events, 0)
  assert.deepEqual((await replaced.overview({ ownerId: 'bb' })).sessionIds, ['new'])
  await writeFile(path + '.tmp', original)
  await rename(path + '.tmp', path)
  replaced.record({ id: 'extra', sessionId: 's', agent: 'test', kind: 'tool', status: 'ok' })
  await replaced.waitForPendingStrict()
  assert.deepEqual((await replaced.read()).map(event => event.id), ['extra', 'old'])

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

await import('./cron-and-trace-recovery.test.js')
await import('./dojo-schedule-recovery.test.js')
await import('./mime-shim.test.js')
await import('./tool-error-recovery.test.js')
