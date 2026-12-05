#!/usr/bin/env node
/**
 * Measures `memory_search` on a large store, because the docs quote those
 * numbers and a quote without a run is a guess.
 *
 *   npm run bench:memory            # 10 000 notes, 30 searches
 *   npm run bench:memory -- 5000    # a smaller fixture
 *
 * The fixture is written into a temporary directory and removed afterwards, so
 * it never touches the real memory. Searches go through `MemoryStore.search`,
 * the code path the tool uses; the tool adds only JSON encoding on top.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { MemoryStore } from '../dist/store/memory.js'

const notes = Number.parseInt(process.argv[2] ?? process.env.BENCH_NOTES ?? '10000', 10)
const searches = Number.parseInt(process.env.BENCH_SEARCHES ?? '30', 10)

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

const queries = [
  'deploy',
  'retry backoff',
  'postgres',
  'cloudflare token',
  'bench/queue-7',
  'metric latency',
  'nothing-matches-this',
  'release rollback',
]

function percentile(values, ratio) {
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1))
  return sorted[index]
}

const dir = await mkdtemp(join(tmpdir(), 'agent-env-bench-'))
try {
  const store = new MemoryStore(dir)
  await store.init()

  const writeStart = Date.now()
  const batch = 200
  for (let index = 0; index < notes; index += batch) {
    const slice = []
    for (let inner = index; inner < Math.min(notes, index + batch); inner += 1) {
      const now = new Date(Date.now() - inner * 1000).toISOString()
      const record = {
        key: keyFor(inner),
        value: valueFor(inner),
        tags: [WORDS[inner % WORDS.length], 'bench'],
        author: inner % 2 === 0 ? 'bench-a' : 'bench-b',
        authors: [inner % 2 === 0 ? 'bench-a' : 'bench-b'],
        sessionId: 'bench',
        createdAt: now,
        updatedAt: now,
      }
      slice.push(writeFile(join(dir, `bench-${inner}.json`), `${JSON.stringify(record)}\n`))
    }
    await Promise.all(slice)
  }
  const writeMs = Date.now() - writeStart

  const timings = []
  let hits = 0
  for (let round = 0; round < searches; round += 1) {
    const query = queries[round % queries.length]
    const started = Date.now()
    const result = await store.search({ query, limit: 20, offset: 0 })
    timings.push(Date.now() - started)
    hits += result.hits.length
  }

  const total = timings.reduce((sum, value) => sum + value, 0)
  console.log(`bench:memory  ${notes} notes, ${searches} searches, ${hits} hits`)
  console.log(`  fixture write  ${writeMs} ms`)
  console.log(`  search p50     ${percentile(timings, 0.5)} ms`)
  console.log(`  search p95     ${percentile(timings, 0.95)} ms`)
  console.log(`  search worst   ${Math.max(...timings)} ms`)
  console.log(`  search mean    ${(total / timings.length).toFixed(1)} ms`)
  console.log(`  searches/sec   ${(searches / (total / 1000)).toFixed(1)}`)
} finally {
  await rm(dir, { recursive: true, force: true })
}
