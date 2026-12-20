#!/usr/bin/env tsx
/**
 * R406: measure where RAG memory search time goes at scale.
 *
 * Builds read-only synthetic index fixtures of N notes (one note = one chunk)
 * and reports median load, scan, scoring, ranking and total latency per query.
 * The fixture is written directly to disk so the R398 production write budget
 * (8192 chunks / 16 MiB) stays untouched; 10,000 notes are measured as a
 * read-only corpus because the production index caps at 8192 chunks.
 *
 * Run from console/:
 *   npx tsx scripts/memory-scale-bench.mts
 *   npx tsx scripts/memory-scale-bench.mts --sizes=1000,10000 --json
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import { RagStore } from '../agent-env-mcp-server/src/store/rag.js'

function argValue(name: string): string | null {
  const prefix = `--${name}=`
  const hit = process.argv.find((arg) => arg.startsWith(prefix))
  if (hit) return hit.slice(prefix.length)
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? (process.argv[index + 1] ?? null) : null
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!
}

function p95(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const rank = Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)
  return sorted[Math.max(0, rank)]!
}

const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits

// Fixed vocabulary so the corpus is deterministic and every query has real hits.
const WORDS = [
  'alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel',
  'india', 'juliet', 'kilo', 'lima', 'mike', 'november', 'oscar', 'papa',
  'quebec', 'romeo', 'sierra', 'tango', 'uniform', 'victor', 'whiskey', 'xray',
  'yankee', 'zulu', 'retry', 'backup', 'restore', 'policy', 'memory', 'vector',
  'index', 'search', 'ranking', 'budget', 'window', 'release', 'deploy', 'gate',
  'note', 'error', 'timeout', 'queue', 'worker', 'cache', 'token', 'stream',
]

function noteText(index: number, wordsPerNote: number): string {
  const out: string[] = []
  let state = (index + 1) * 2654435761
  for (let i = 0; i < wordsPerNote; i += 1) {
    state = (state * 1664525 + 1013904223) >>> 0
    out.push(WORDS[state % WORDS.length]!)
  }
  return `Note ${index}: ${out.join(' ')}`
}

function buildFixture(count: number, wordsPerNote: number): {
  version: 1
  documents: Array<Record<string, unknown>>
  chunks: Array<Record<string, unknown>>
} {
  const documents: Array<Record<string, unknown>> = []
  const chunks: Array<Record<string, unknown>> = []
  for (let i = 0; i < count; i += 1) {
    const docId = `note_${String(i).padStart(5, '0')}`
    const title = `notes/note-${String(i).padStart(5, '0')}.md`
    const text = noteText(i, wordsPerNote)
    documents.push({
      id: docId,
      collection: 'bench',
      title,
      sourcePath: title,
      tags: ['bench'],
      contentHash: `hash_${i}`,
      chunkCount: 1,
      chunkSize: 1100,
      charCount: text.length,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    chunks.push({
      id: `${docId}_c0`,
      docId,
      collection: 'bench',
      title,
      sourcePath: title,
      chunkIndex: 0,
      startLine: 1,
      endLine: 1,
      text,
      tokenCount: Math.ceil(text.length / 4),
    })
  }
  return { version: 1, documents, chunks }
}

interface SizeResult {
  notes: number
  chunks: number
  vectors: number
  coldLoadMs: number
  loadMs: number
  scanMs: number
  scoringMs: number
  rankingMs: number
  totalMs: number
  p95Ms: number
}

async function runSize(notes: number, dir: string): Promise<SizeResult> {
  const file = join(dir, `rag-${notes}.json`)
  const fixture = buildFixture(notes, 26)
  await writeFile(file, `${JSON.stringify(fixture)}\n`)
  const store = new RagStore(file, { ...config, workspaceDir: dir })
  await store.init()
  const vectorSync = (store as unknown as { ensureVectorIndex?: () => Promise<void> }).ensureVectorIndex
  if (typeof vectorSync === 'function') await vectorSync.call(store)

  const queryState = { n: 0 }
  const queries: string[] = []
  for (let q = 0; q < 30; q += 1) {
    queryState.n = q
    const words: string[] = []
    let state = (q + 7) * 40503
    for (let i = 0; i < 4; i += 1) {
      state = (state * 1664525 + 1013904223) >>> 0
      words.push(WORDS[state % WORDS.length]!)
    }
    queries.push(words.join(' '))
  }

  // Cold load: first search after the index file appears.
  const phases: Record<string, number[]> = { load: [], scan: [], scoring: [], ranking: [] }
  const totals: number[] = []
  let coldLoadMs = 0
  for (let q = 0; q < queries.length; q += 1) {
    const started = performance.now()
    await store.search({
      query: queries[q]!,
      collection: 'bench',
      limit: 5,
      profile: (phase, ms) => {
        if (q === 0 && phase === 'load') coldLoadMs = ms
        // Keep warm-cache numbers comparable: skip the cold cache build.
        if (q === 0) return
        phases[phase]!.push(ms)
      },
    })
    if (q > 0) totals.push(performance.now() - started)
  }
  const data = JSON.parse(await (await import('node:fs/promises')).readFile(file, 'utf8')) as {
    chunks: unknown[]
  }
  let vectors = 0
  try {
    const raw = await (await import('node:fs/promises')).readFile(`${file}.vectors.json`, 'utf8')
    vectors = (JSON.parse(raw) as { entries?: unknown[] }).entries?.length ?? 0
  } catch {
    vectors = 0
  }
  return {
    notes,
    chunks: data.chunks.length,
    vectors,
    coldLoadMs: round(coldLoadMs),
    loadMs: round(median(phases.load!)),
    scanMs: round(median(phases.scan!)),
    scoringMs: round(median(phases.scoring!)),
    rankingMs: round(median(phases.ranking!)),
    totalMs: round(median(totals)),
    p95Ms: round(p95(totals)),
  }
}

async function main(): Promise<void> {
  const sizesRaw = argValue('sizes') ?? '1000,2500,5000,10000,20000'
  const sizes = sizesRaw.split(',').map((part) => Number.parseInt(part.trim(), 10)).filter((n) => n > 0)
  const dir = await mkdtemp(join(tmpdir(), 'memory-scale-'))
  try {
    const results: SizeResult[] = []
    for (const size of sizes) results.push(await runSize(size, dir))
    if (process.argv.includes('--json')) {
      process.stdout.write(`${JSON.stringify({ results }, null, 2)}\n`)
      return
    }
    for (const row of results) {
      console.log(
        `notes=${row.notes} chunks=${row.chunks} vectors=${row.vectors} ` +
        `coldLoad=${row.coldLoadMs}ms load=${row.loadMs}ms scan=${row.scanMs}ms ` +
        `scoring=${row.scoringMs}ms ranking=${row.rankingMs}ms total=${row.totalMs}ms p95=${row.p95Ms}ms`,
      )
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
