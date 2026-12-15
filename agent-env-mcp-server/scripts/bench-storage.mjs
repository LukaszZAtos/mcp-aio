#!/usr/bin/env node
/**
 * Storage benchmark on the real stores: plain JSON/JSONL
 * (AGENT_ENV_STORAGE_BACKEND=json) against the default hybrid path
 * (JSON source of truth + SQLite WAL/FTS5 index, Node 22+).
 *
 *   node scripts/bench-storage.mjs                 # 1k, 10k, 100k
 *   node scripts/bench-storage.mjs 1000 10000      # chosen sizes
 *   node scripts/bench-storage.mjs --out proof/storage-bench-after.json
 *   node scripts/bench-storage.mjs --worker <legacy|sqlite> <dir> <id> <count>
 *
 * Fixtures live in temporary directories and are removed afterwards.
 */
import { spawn } from 'node:child_process'
import { appendFile, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ensureDir, slugify } from '../dist/lib/fsx.js'
import { MemoryStore } from '../dist/store/memory.js'
import { TraceStore } from '../dist/store/traces.js'

const SIZES = process.argv.slice(2).filter((arg) => /^\d+$/.test(arg)).map(Number)
const notesSizes = SIZES.length > 0 ? SIZES : [1000, 10000, 100000]

const WORDS = [
  'deploy', 'retry', 'queue', 'postgres', 'vite', 'worker', 'cache', 'token',
  'release', 'rollback', 'docker', 'cloudflare', 'window', 'column', 'parser',
  'latency', 'metric', 'schema', 'backup', 'restore', 'browser', 'sandbox',
]

function keyFor(index) {
  return `bench/${WORDS[index % WORDS.length]}-${index}`
}

function valueFor(index) {
  return [
    `Note ${index} about ${WORDS[index % WORDS.length]} and ${WORDS[(index * 7) % WORDS.length]}.`,
    `The ${WORDS[(index * 3) % WORDS.length]} path must stay under ${index % 500} ms.`,
    'Decision: keep the plain-file store until the measurement says otherwise.',
  ].join(' ')
}

function recordFor(index) {
  const author = index % 2 === 0 ? 'bench-a' : 'bench-b'
  const now = new Date(Date.now() - index * 1000).toISOString()
  return {
    key: keyFor(index),
    value: valueFor(index),
    tags: [WORDS[index % WORDS.length], 'bench'],
    author,
    authors: [author],
    sessionId: 'bench',
    createdAt: now,
    updatedAt: now,
  }
}

const QUERIES = [
  { query: 'deploy', limit: 20, offset: 0 },
  { query: 'retry backoff', limit: 20, offset: 0 },
  { query: 'postgres', limit: 20, offset: 0 },
  { query: 'queue', tags: ['ops'], author: 'bench-a', limit: 20, offset: 0 },
  { query: 'cloudflare token', limit: 20, offset: 0 },
  { query: 'bench/queue-7', limit: 20, offset: 0 },
  { query: 'metric latency', limit: 20, offset: 0 },
  { query: 'nothing-matches-this', limit: 20, offset: 0 },
  { query: '50 ms', limit: 20, offset: 0 },
  { query: 'release rollback', tags: ['bench'], limit: 20, offset: 0 },
  { query: '', tags: ['postgres'], limit: 20, offset: 0 },
]

function percentile(values, ratio) {
  if (values.length === 0) return 0
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1))
  return sorted[index]
}

function round(value, digits = 2) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function stats(timings) {
  if (timings.length === 0) return { p50: 0, p95: 0, max: 0, mean: 0 }
  const total = timings.reduce((sum, value) => sum + value, 0)
  return {
    p50: round(percentile(timings, 0.5)),
    p95: round(percentile(timings, 0.95)),
    max: round(Math.max(...timings)),
    mean: round(total / timings.length),
  }
}

async function timeIt(fn) {
  const started = performance.now()
  const result = await fn()
  return { ms: performance.now() - started, result }
}

async function dirSize(path, options = {}) {
  let total = 0
  let entries
  try {
    entries = await readdir(path, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const entry of entries) {
    if (options.onlyJson && entry.name === '.index') continue
    const full = join(path, entry.name)
    if (entry.isDirectory()) total += await dirSize(full, options)
    else if (entry.isFile()) total += (await stat(full)).size
  }
  return total
}

async function checkpointIndex(dir) {
  try {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(dir, '.index', dir.endsWith('memory') ? 'memory.sqlite' : 'traces.sqlite'))
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    } finally {
      db.close()
    }
  } catch {
    // no index (legacy) or SQLite unavailable
  }
}

async function writeBatch(dir, records) {
  await ensureDir(dir)
  const batch = 200
  for (let index = 0; index < records.length; index += batch) {
    const slice = records.slice(index, index + batch)
    await Promise.all(slice.map(async (record) => {
      await writeFile(join(dir, `${slugify(record.key, 'memory')}.json`), `${JSON.stringify(record, null, 2)}\n`)
    }))
  }
}

function traceEventFor(index, total, prefix = '') {
  const tool = WORDS[index % WORDS.length]
  const status = index % 11 === 0 ? 'error' : 'ok'
  return {
    id: `tr_${prefix}bench_${total}_${index}`,
    ts: new Date(Date.now() - (total - index) * 1000).toISOString(),
    sessionId: `s-${index % 50}`,
    agent: index % 2 === 0 ? 'bench-a' : 'bench-b',
    kind: 'tool',
    tool,
    status,
    durationMs: (index * 37) % 900,
    args: `{"q":"${tool}","page":${index % 20}}`,
    ...(status === 'error' ? { error: `bench failure ${index % 5}` } : {}),
    outputChars: 120 + (index % 400),
    tokens: 30 + (index % 100),
  }
}

function setBackend(mode) {
  process.env.AGENT_ENV_STORAGE_BACKEND = mode === 'legacy' ? 'json' : 'sqlite'
}

async function workerMain(mode, dir, id, count) {
  setBackend(mode)
  const store = new MemoryStore(dir)
  await store.init()
  if (mode === 'sqlite') await store.listPage({ limit: 1 })
  for (let offset = 0; offset < count; offset += 1) {
    await store.set(`concurrent/writer-${id}-${offset}`, `writer ${id} item ${offset}`, ['concurrent'], 'overwrite', {
      author: `writer-${id}`,
      sessionId: 'bench-concurrent',
    })
  }
}

async function runWorkers(mode, dir, workers = 10, perWorker = 10) {
  await ensureDir(dir)
  const script = fileURLToPath(import.meta.url)
  const started = performance.now()
  const exits = await Promise.all(Array.from({ length: workers }, (_, id) => new Promise((resolve) => {
    const child = spawn(process.execPath, [script, '--worker', mode, dir, String(id), String(perWorker)], {
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let stderr = ''
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('close', (code) => resolve({ code, stderr }))
  })))
  const ms = performance.now() - started
  setBackend(mode)
  const store = new MemoryStore(dir)
  const listed = await store.listPage({ tags: ['concurrent'], limit: 500, offset: 0 })
  return {
    ms: round(ms),
    workers,
    writes: workers * perWorker,
    failures: exits.filter((entry) => entry.code !== 0).length,
    stored: listed.total,
    lostWrites: workers * perWorker - listed.total,
    stderr: exits.filter((entry) => entry.stderr).map((entry) => entry.stderr.trim().slice(0, 500)),
  }
}

async function measureMode(mode, dir, notes, peakRef) {
  setBackend(mode)
  const memoryDir = join(dir, 'memory')
  const traceDir = join(dir, 'traces')
  const records = Array.from({ length: notes }, (_, index) => recordFor(index))
  const traceEvents = Array.from({ length: notes }, (_, index) => traceEventFor(index, notes))

  const fixtureTiming = await timeIt(() => writeBatch(memoryDir, records))
  const store = new MemoryStore(memoryDir)
  await store.init()
  const memoryJsonBytes = await dirSize(memoryDir, { onlyJson: true })

  // First index read builds the derived database from the JSON source.
  const buildTiming = await timeIt(() => store.listPage({ limit: 1 }))

  const getTimings = []
  for (let round = 0; round < 60; round += 1) {
    const key = keyFor((round * 7919) % notes)
    const { ms, result } = await timeIt(() => store.get(key))
    if (!result) throw new Error(`get missed ${key} in ${mode}`)
    getTimings.push(ms)
  }

  const setTimings = []
  const setCount = Math.min(50, notes)
  for (let round = 0; round < setCount; round += 1) {
    const key = keyFor(round)
    const { ms } = await timeIt(() => store.set(key, `${valueFor(round)} update-${round}`, ['bench'], 'overwrite', {
      author: 'bench-writer', sessionId: 'bench-set',
    }))
    setTimings.push(ms)
  }

  const searchOps = notes <= 1000 ? 22 : notes <= 10000 ? 11 : 5
  const searchTimings = []
  const signatures = []
  for (let round = 0; round < searchOps; round += 1) {
    const query = QUERIES[round % QUERIES.length]
    const { ms, result } = await timeIt(() => store.search(query))
    searchTimings.push(ms)
    if (round < QUERIES.length) signatures.push(result.hits.map((hit) => `${hit.key}:${hit.score}`).join('|'))
  }

  const fullList = await timeIt(() => store.list())
  const pageTimings = []
  for (let round = 0; round < 5; round += 1) {
    const { ms } = await timeIt(() => store.listPage({ tags: ['bench'], limit: 50, offset: 0 }))
    pageTimings.push(ms)
  }

  // Traces: the JSONL file is written directly; both stores warm up once.
  await ensureDir(traceDir)
  const jsonl = `${traceEvents.map((event) => JSON.stringify(event)).join('\n')}\n`
  await writeFile(join(traceDir, 'events.jsonl'), jsonl)
  const traceStore = new TraceStore(traceDir, notes)
  const traceWarmup = await timeIt(() => traceStore.read({ limit: 100 }))
  const traceReadTimings = []
  for (let round = 0; round < 7; round += 1) {
    const filter = round % 3 === 0 ? { limit: 100 } : round % 3 === 1 ? { tool: 'deploy', limit: 100 } : { status: 'error', limit: 100 }
    const { ms } = await timeIt(() => traceStore.read(filter))
    traceReadTimings.push(ms)
  }
  const summaryTiming = await timeIt(() => traceStore.summary())
  const appendCount = 100
  const appendTiming = await timeIt(async () => {
    for (let index = 0; index < appendCount; index += 1) {
      const event = traceEventFor(notes + index, notes + appendCount, 'append_')
      traceStore.record({
        sessionId: event.sessionId,
        agent: event.agent,
        kind: event.kind,
        tool: event.tool,
        status: event.status,
        durationMs: event.durationMs,
        args: event.args,
        error: event.error,
        outputChars: event.outputChars,
        tokens: event.tokens,
      })
    }
    await traceStore.waitForPending()
  })

  if (mode === 'sqlite') {
    await checkpointIndex(memoryDir)
    await checkpointIndex(traceDir)
  }
  const memoryIndexBytes = mode === 'sqlite' ? await dirSize(join(memoryDir, '.index')) : 0
  const traceJsonBytes = (await stat(join(traceDir, 'events.jsonl'))).size
  const traceIndexBytes = mode === 'sqlite' ? await dirSize(join(traceDir, '.index')) : 0

  const concurrent = await runWorkers(mode, join(dir, 'writers'), 10, 10)

  peakRef.value = Math.max(peakRef.value, process.memoryUsage().rss)

  return {
    fixtureMs: round(fixtureTiming.ms),
    indexBuildMs: round(buildTiming.ms),
    traceWarmupMs: round(traceWarmup.ms),
    rssPeakMb: round(peakRef.value / 1024 / 1024, 1),
    memoryJsonBytes,
    memoryIndexBytes,
    memoryIndexRatio: mode === 'sqlite' ? round(memoryIndexBytes / Math.max(memoryJsonBytes, 1), 3) : 0,
    traceJsonBytes,
    traceIndexBytes,
    traceIndexRatio: mode === 'sqlite' ? round(traceIndexBytes / Math.max(traceJsonBytes, 1), 3) : 0,
    get: stats(getTimings),
    set: stats(setTimings),
    search: stats(searchTimings),
    searchOps,
    listFullMs: round(fullList.ms),
    listPage: stats(pageTimings),
    traceRead: stats(traceReadTimings),
    traceSummaryMs: round(summaryTiming.ms),
    traceAppend100Ms: round(appendTiming.ms),
    concurrent,
    signatures,
  }
}

async function benchmarkSize(notes) {
  const root = await mkdtemp(join(tmpdir(), `agent-env-storage-${notes}-`))
  try {
    const result = { notes }
    for (const mode of ['legacy', 'sqlite']) {
      const peak = { value: 0 }
      const dir = join(root, mode)
      await ensureDir(dir)
      result[mode] = await measureMode(mode, dir, notes, peak)
    }
    return result
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

function evaluate(all) {
  const checks = []
  for (const size of all) {
    const legacy = size.legacy
    const sqlite = size.sqlite
    const searchSpeedup = sqlite.search.p95 > 0 ? legacy.search.p95 / sqlite.search.p95 : Infinity
    checks.push({
      name: `search results match JSON at ${size.notes}`,
      actual: 'key:score signatures',
      pass: JSON.stringify(legacy.signatures) === JSON.stringify(sqlite.signatures),
    })
    checks.push({
      name: `search p95 speedup at ${size.notes}`,
      actual: round(searchSpeedup, 1),
      pass: size.notes < 10000 ? true : searchSpeedup >= 10,
    })
    checks.push({
      name: `concurrent writers at ${size.notes}`,
      actual: `${sqlite.concurrent.failures} failed, ${sqlite.concurrent.lostWrites} lost / ${sqlite.concurrent.writes}`,
      pass: sqlite.concurrent.failures === 0 && sqlite.concurrent.lostWrites === 0 && sqlite.concurrent.stored === sqlite.concurrent.writes,
    })
    checks.push({
      name: `memory index/source at ${size.notes}`,
      actual: `${sqlite.memoryIndexRatio}x`,
      // ~2x target; 1k is dominated by fixed SQLite page overhead.
      pass: size.notes <= 1000 ? sqlite.memoryIndexRatio <= 2.5 : sqlite.memoryIndexRatio <= 2.05,
    })
    checks.push({
      name: `trace index/source at ${size.notes}`,
      actual: `${sqlite.traceIndexRatio}x`,
      pass: size.notes <= 1000 ? sqlite.traceIndexRatio <= 2.5 : sqlite.traceIndexRatio <= 2.05,
    })
  }
  return checks
}

function printTable(all, checks) {
  console.log('')
  console.log('bench:storage — JSON/JSONL vs default hybrid (JSON + SQLite WAL/FTS5)')
  console.log('')
  console.log('size   impl    search p50  search p95  get p50  set p50  list p50  list50 p50  trace read p50  append100  writers  rss    disk')
  console.log('-----  ------  ----------  ----------  -------  -------  --------  ----------  --------------  ---------  -------  -----  -----')
  for (const size of all) {
    for (const mode of ['legacy', 'sqlite']) {
      const row = size[mode]
      const disk = mode === 'sqlite'
        ? row.memoryJsonBytes + row.memoryIndexBytes + row.traceJsonBytes + row.traceIndexBytes
        : row.memoryJsonBytes + row.traceJsonBytes
      console.log(
        `${String(size.notes).padEnd(5)}  ${mode.padEnd(6)}  ${String(row.search.p50).padStart(10)}  ${String(row.search.p95).padStart(10)}  ` +
        `${String(row.get.p50).padStart(7)}  ${String(row.set.p50).padStart(7)}  ${String(row.listFullMs).padStart(8)}  ` +
        `${String(row.listPage.p50).padStart(10)}  ${String(row.traceRead.p50).padStart(14)}  ${String(row.traceAppend100Ms).padStart(9)}  ` +
        `${`${row.concurrent.failures}/${row.concurrent.writes}`.padStart(7)}  ${String(row.rssPeakMb).padStart(5)}  ${(disk / 1024 / 1024).toFixed(1)} MB`,
      )
    }
  }
  console.log('')
  for (const size of all) {
    const l = size.legacy
    const s = size.sqlite
    console.log(
      `${size.notes}: search speedup ${(l.search.p95 / Math.max(s.search.p95, 0.001)).toFixed(1)}x; ` +
      `index/source memory ${s.memoryIndexRatio}x trace ${s.traceIndexRatio}x; ` +
      `build memory ${s.indexBuildMs} ms trace-warmup ${s.traceWarmupMs} ms; ` +
      `fixture ${l.fixtureMs} vs ${s.fixtureMs} ms; writers ${l.concurrent.ms} vs ${s.concurrent.ms} ms`,
    )
  }
  console.log('')
  console.log('thresholds:')
  for (const check of checks) console.log(`  ${check.pass ? 'PASS' : 'FAIL'}  ${check.name}: ${check.actual}`)
  console.log('')
  console.log('write diagnostics (not an activation gate; write latency is noisy on a shared runner):')
  for (const size of all) {
    const l = size.legacy
    const s = size.sqlite
    console.log(
      `  ${size.notes}: set p50 ${s.set.p50} vs ${l.set.p50} ms, set p95 ${s.set.p95} vs ${l.set.p95} ms; ` +
      `trace append100 ${s.traceAppend100Ms} vs ${l.traceAppend100Ms} ms`,
    )
  }
  console.log('')
}

async function main() {
  if (process.argv[2] === '--worker') {
    const [, , , mode, dir, id, count] = process.argv
    await workerMain(mode, dir, id, count)
    return
  }
  const results = []
  for (const notes of notesSizes) {
    process.stderr.write(`benchmarking ${notes} notes...\n`)
    results.push(await benchmarkSize(notes))
  }
  const checks = evaluate(results)
  printTable(results, checks)
  const outIndex = process.argv.indexOf('--out')
  const out = outIndex !== -1 ? process.argv[outIndex + 1] : null
  const payload = {
    generatedAt: new Date().toISOString(),
    node: process.version,
    platform: `${process.platform} ${process.arch}`,
    thresholds: {
      searchP95SpeedupAt10kAnd100k: 10,
      concurrentWriters: 10,
      lostWritesAllowed: 0,
      memoryIndexToSourceRatioApproxMax: 2,
    },
    checks,
    results,
  }
  if (out) {
    await mkdir(join(out, '..'), { recursive: true })
    await writeFile(out, `${JSON.stringify(payload, null, 2)}\n`)
    console.log(`wrote ${out}`)
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
