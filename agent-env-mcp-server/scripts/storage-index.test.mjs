#!/usr/bin/env node
/**
 * Parity and safety tests for the derived SQLite index: same results as the
 * JSON path, external file changes, compaction, corrupt-index recovery, the
 * explicit JSON opt-out, and concurrent writers in separate processes.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { appendFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { writeFileAtomic } from '../dist/lib/fsx.js'
import { MemoryStore } from '../dist/store/memory.js'
import { SkillStore } from '../dist/store/skills.js'
import { TraceStore } from '../dist/store/traces.js'

const WORDS = ['deploy', 'retry', 'queue', 'postgres', 'vite', 'worker', 'cache', 'token', 'release']
const storeUrl = pathToFileURL(new URL('../dist/store/memory.js', import.meta.url).pathname).href

let hasSqlite = false
try {
  await import('node:sqlite')
  hasSqlite = true
} catch {
  hasSqlite = false
}

async function withBackend(value, fn) {
  const previous = process.env.AGENT_ENV_STORAGE_BACKEND
  process.env.AGENT_ENV_STORAGE_BACKEND = value
  try {
    return await fn()
  } finally {
    if (previous === undefined) delete process.env.AGENT_ENV_STORAGE_BACKEND
    else process.env.AGENT_ENV_STORAGE_BACKEND = previous
  }
}

async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

function note(index) {
  const word = WORDS[index % WORDS.length]
  const other = WORDS[(index * 5) % WORDS.length]
  const author = index % 2 === 0 ? 'bench-a' : 'bench-b'
  const stamp = new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString()
  return {
    key: `bench/${word}-${index}`,
    value: `Note ${index} about ${word} and ${other}. ${index % 3 === 0 ? 'The queue path must stay under 50 ms.' : 'Plain value text.'}`,
    tags: [word, index % 4 === 0 ? 'ops' : 'bench'],
    author,
    authors: index % 6 === 0 ? [author, 'reviewer'] : [author],
    sessionId: 'seed',
    createdAt: stamp,
    updatedAt: stamp,
  }
}

const QUERIES = [
  { query: 'deploy', limit: 20, offset: 0 },
  { query: 'retry backoff', limit: 20, offset: 0 },
  { query: 'queue', tags: ['ops'], author: 'bench-a', limit: 20, offset: 0 },
  { query: '50 ms', limit: 20, offset: 0 },
  { query: 'qu', limit: 20, offset: 0 },
  { query: '7', limit: 5, offset: 2 },
  { query: '', tags: ['ops'], limit: 7, offset: 1 },
  { query: '', author: 'reviewer', limit: 10, offset: 0 },
  { query: 'postgres', tags: ['bench'], author: 'bench-a', limit: 5, offset: 1 },
  { query: 'bench/queue-7', limit: 20, offset: 0 },
  { query: 'nothing-matches-this', limit: 20, offset: 0 },
]

async function seedMemory(dir) {
  return withBackend('json', async () => {
    const store = new MemoryStore(dir)
    await store.init()
    for (let index = 0; index < 180; index += 1) {
      const record = note(index)
      await store.set(record.key, record.value, record.tags, 'overwrite', { author: record.author, sessionId: record.sessionId })
    }
    return store
  })
}

test('memory index returns the same hits and pages as JSON, including external writes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-env-index-memory-'))
  try {
    await seedMemory(dir)

    const baseline = await withBackend('json', async () => {
      const store = new MemoryStore(dir)
      const searches = []
      for (const query of QUERIES) searches.push(await store.search(query))
      const list = await store.list()
      const pages = [
        await store.listPage({ tags: ['ops'], limit: 5, offset: 1 }),
        await store.listPage({ author: 'reviewer', limit: 6, offset: 0 }),
        await store.listPage({ limit: 3, offset: 4 }),
      ]
      return { searches, list, pages }
    })

    const indexed = await withBackend('sqlite', async () => {
      const store = new MemoryStore(dir)
      const searches = []
      for (const query of QUERIES) searches.push(await store.search(query))
      const list = await store.list()
      const pages = [
        await store.listPage({ tags: ['ops'], limit: 5, offset: 1 }),
        await store.listPage({ author: 'reviewer', limit: 6, offset: 0 }),
        await store.listPage({ limit: 3, offset: 4 }),
      ]

      // A new file written by another process must be picked up by reconcile.
      await new Promise((resolve) => setTimeout(resolve, 15))
      const external = { ...note(999), key: 'external/note', value: 'externalonlyword arrives from outside' }
      await writeFile(join(dir, 'external-note.json'), `${JSON.stringify(external, null, 2)}\n`)
      const foundExternal = await store.search({ query: 'externalonlyword', limit: 5, offset: 0 })

      // An update from another writer (atomic replace) must be reindexed.
      await new Promise((resolve) => setTimeout(resolve, 15))
      const targetPath = join(dir, 'bench-deploy-0.json')
      const existing = JSON.parse(await readFile(targetPath, 'utf8'))
      existing.value = 'updated outside with externalupdateword'
      existing.updatedAt = new Date(Date.UTC(2026, 1, 1)).toISOString()
      await writeFileAtomic(targetPath, `${JSON.stringify(existing, null, 2)}\n`)
      const foundUpdated = await store.search({ query: 'externalupdateword', limit: 5, offset: 0 })

      const deleted = await store.delete('bench/deploy-9')
      const afterDelete = await store.search({ query: 'deploy', limit: 50, offset: 0 })

      return { searches, list, pages, foundExternal, foundUpdated, deleted, afterDelete }
    })

    assert.deepEqual(indexed.searches, baseline.searches)
    assert.deepEqual(indexed.list, baseline.list)
    assert.deepEqual(indexed.pages, baseline.pages)
    for (const index of [2, 6, 8]) assert.ok(indexed.searches[index].total > 0, `query ${index} should not be empty`)
    assert.equal(indexed.foundExternal.total, 1)
    assert.equal(indexed.foundExternal.hits[0].key, 'external/note')
    assert.equal(indexed.foundUpdated.total, 1)
    assert.equal(indexed.foundUpdated.hits[0].key, 'bench/deploy-0')
    assert.equal(indexed.deleted, true)
    assert.ok(indexed.afterDelete.hits.every((hit) => hit.key !== 'bench/deploy-9'))
    assert.equal(await exists(join(dir, 'bench-deploy-9.json')), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('two stores sharing a directory see each other through the shared index', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-env-index-shared-'))
  try {
    await withBackend('sqlite', async () => {
      const first = new MemoryStore(dir)
      const second = new MemoryStore(dir)
      await first.set('team/decision', 'Use D1', ['team', 'decision'], 'overwrite', { author: 'planner' })
      assert.equal((await first.listPage({ author: 'planner' })).total, 1)
      await second.set('team/decision', 'Reviewer: confirmed.', undefined, 'append', { author: 'reviewer' })
      const byPlanner = await first.listPage({ author: 'planner' })
      assert.equal(byPlanner.total, 1)
      assert.deepEqual(byPlanner.records[0].authors, ['planner', 'reviewer'])
      const found = await first.search({ query: 'confirmed', author: 'reviewer', limit: 20, offset: 0 })
      assert.equal(found.total, 1)
      assert.equal(found.hits[0].author, 'reviewer')
    })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('JSON opt-out never creates an index and matches the default path', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-env-index-off-'))
  try {
    await seedMemory(dir)
    const result = await withBackend('json', async () => {
      const store = new MemoryStore(dir)
      const search = await store.search({ query: 'deploy', limit: 10, offset: 0 })
      const page = await store.listPage({ limit: 5, offset: 0 })
      return { search, page }
    })
    assert.equal(result.search.total > 0, true)
    assert.equal(result.page.total, 180)
    assert.equal(await exists(join(dir, '.index')), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a corrupt index is rebuilt from JSON without losing notes', { skip: hasSqlite ? false : 'node:sqlite is unavailable on this runtime' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-env-index-corrupt-'))
  try {
    await seedMemory(dir)
    await withBackend('sqlite', async () => {
      const store = new MemoryStore(dir)
      const first = await store.search({ query: 'deploy', limit: 10, offset: 0 })
      assert.ok(first.total > 0)
    })
    await writeFile(join(dir, '.index', 'memory.sqlite'), 'this is not a sqlite database')
    for (const suffix of ['-wal', '-shm']) await rm(join(dir, '.index', `memory.sqlite${suffix}`), { force: true })
    const rebuilt = await withBackend('sqlite', async () => {
      const store = new MemoryStore(dir)
      return store.search({ query: 'deploy', limit: 60, offset: 0 })
    })
    assert.ok(rebuilt.total > 0)
    assert.ok(rebuilt.hits.every((hit) => hit.key.startsWith('bench/deploy-')))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('ten writer processes lose no notes and leave a consistent index', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-env-index-writers-'))
  try {
    await seedMemory(dir)
    await withBackend('sqlite', async () => {
      const store = new MemoryStore(dir)
      await store.listPage({ limit: 1 })
    })
    const child = `
      import { MemoryStore } from ${JSON.stringify(storeUrl)};
      const store = new MemoryStore(process.env.BENCH_DIR);
      await store.init();
      await store.listPage({ limit: 1 });
      const id = process.env.WORKER_ID;
      for (let index = 0; index < 6; index += 1) {
        await store.set('concurrent/worker-' + id + '-' + index, 'value ' + id + ' ' + index, ['concurrent'], 'overwrite', { author: 'writer-' + id });
      }
    `
    const runs = await Promise.all(Array.from({ length: 10 }, (_, id) => new Promise((resolve) => {
      const proc = spawn(process.execPath, ['--input-type=module', '-e', child], {
        env: { ...process.env, BENCH_DIR: dir, WORKER_ID: String(id), AGENT_ENV_STORAGE_BACKEND: 'sqlite' },
        stdio: ['ignore', 'ignore', 'pipe'],
      })
      let stderr = ''
      proc.stderr.on('data', (chunk) => { stderr += chunk })
      proc.on('close', (code) => resolve({ code, stderr }))
    })))
    for (const run of runs) assert.equal(run.code, 0, run.stderr)

    const result = await withBackend('sqlite', async () => {
      const store = new MemoryStore(dir)
      return store.listPage({ tags: ['concurrent'], limit: 100, offset: 0 })
    })
    assert.equal(result.total, 60)
    assert.equal(new Set(result.records.map((record) => record.key)).size, 60)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

function traceEvent(index, overrides = {}) {
  const tool = WORDS[index % WORDS.length]
  const status = index % 5 === 0 ? 'error' : 'ok'
  return {
    id: `tr_test_${index}`,
    ts: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
    sessionId: `session-${index % 4}`,
    agent: index % 2 === 0 ? 'bench-a' : 'bench-b',
    kind: 'tool',
    tool,
    status,
    durationMs: (index * 13) % 400,
    args: `{"q":"${tool}"}`,
    ...(status === 'error' ? { error: `failure ${index % 3}` } : {}),
    outputChars: 100 + index,
    tokens: 20 + index,
    ...overrides,
  }
}

async function compareTraceModes(originalEvents) {
  const root = await mkdtemp(join(tmpdir(), 'agent-env-index-trace-'))
  try {
    const jsonDir = join(root, 'json')
    const sqliteDir = join(root, 'sqlite')
    await mkdir(jsonDir, { recursive: true })
    await mkdir(sqliteDir, { recursive: true })
    const lines = `${originalEvents.map((event) => JSON.stringify(event)).join('\n')}\n`
    await writeFile(join(jsonDir, 'events.jsonl'), lines)
    await writeFile(join(sqliteDir, 'events.jsonl'), lines)

    const run = (dir) => withBackend(dir === jsonDir ? 'json' : 'sqlite', async () => {
      const store = new TraceStore(dir, 30)
      const results = {}
      results.all = await store.read({ limit: 100 })
      results.limited = await store.read({ limit: 7 })
      results.tool = await store.read({ tool: 'deploy', limit: 5 })
      results.status = await store.read({ status: 'error', limit: 8 })
      results.session = await store.read({ sessionId: 'session-2', limit: 20 })
      results.since = await store.read({ since: originalEvents[50].ts, limit: 100 })
      results.summary = await store.summary()
      const analysis = await store.analyze({})
      delete analysis.generatedAt
      results.analysis = analysis
      results.lines = (await readFile(join(dir, 'events.jsonl'), 'utf8')).trim().split('\n').length
      return results
    })

    const json = await run(jsonDir)
    const sqlite = await run(sqliteDir)
    assert.deepEqual(sqlite, json)

    // Appends go through record(), then through the index on the next read.
    const appended = await withBackend('sqlite', async () => {
      const store = new TraceStore(sqliteDir, 30)
      const recorded = store.record({ sessionId: 'live', agent: 'bench-a', kind: 'tool', tool: 'indexed-tool', status: 'ok', durationMs: 12 })
      await store.waitForPending()
      const afterRecord = await store.read({ sessionId: 'live', limit: 5 })
      const external = { ...traceEvent(500), id: 'tr_external', sessionId: 'external', tool: 'outside-tool' }
      await new Promise((resolve) => setTimeout(resolve, 15))
      await appendFile(join(sqliteDir, 'events.jsonl'), `${JSON.stringify(external)}\n`, 'utf8')
      const afterExternal = await store.read({ tool: 'outside-tool', limit: 5 })
      const summary = await store.summary()
      const lines = (await readFile(join(sqliteDir, 'events.jsonl'), 'utf8')).trim().split('\n').length
      return { recordedId: recorded.id, afterRecord, afterExternal, summary, lines }
    })
    assert.equal(appended.afterRecord.length, 1)
    assert.equal(appended.afterRecord[0].id, appended.recordedId)
    assert.equal(appended.afterExternal.length, 1)
    assert.equal(appended.afterExternal[0].id, 'tr_external')
    assert.equal(appended.lines, 30)
    assert.equal(appended.summary.events, 30)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('trace index matches JSON/JSONL reads, analysis and retention compaction', async () => {
  const events = Array.from({ length: 65 }, (_, index) => traceEvent(index))
  await compareTraceModes(events)
})

test('invalid skill attachments leave instructions and existing files unchanged', async () => {
  const home = await mkdtemp(join(tmpdir(), 'skill-write-'))
  try {
    const store = new SkillStore(home)
    const input = { name: 'procedure', description: 'test', instructions: 'original', overwrite: true }
    await store.save(input)
    await assert.rejects(store.save({
      ...input, instructions: 'uncommitted', files: { 'notes/file.txt': 'first', 'SKILL.md': 'second' },
    }))
    assert.equal((await store.read(input.name)).instructions.trim(), 'original')
    assert.deepEqual(await readdir(join(home, input.name)), ['SKILL.md'])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('handover lookup by session includes records beyond the first 500', async () => {
  const { HandoverStore } = await import('../dist/store/handovers.js')
  const home = await mkdtemp(join(tmpdir(), 'handover-history-'))
  try {
    const store = new HandoverStore(home)
    for (let n = 0; n <= 500; n++) {
      const row = { id: 'key-' + n, sessionId: 'session-' + n, title: 'Handover', updatedAt: new Date(n).toISOString() }
      await writeFile(join(home, row.id + '.json'), JSON.stringify(row))
    }
    assert.equal((await store.list(5)).length, 5)
    assert.equal((await store.get('session-0'))?.id, 'key-0')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
