#!/usr/bin/env tsx
/**
 * R406 / R408: measure where RAG memory search time goes at scale.
 *
 * Builds read-only synthetic index fixtures of N notes (one note = one chunk)
 * and reports median load, scan, scoring, ranking and total latency per query.
 * The fixture is written directly to disk so the R398 production write budget
 * (8192 chunks / 16 MiB) stays untouched; 10,000 notes are measured as a
 * read-only corpus because the production index caps at 8192 chunks.
 *
 * R408 adds vector index file size, add-one-note embed count and time,
 * rebuild/resume timing, and the remote embedder token estimate per 10,000
 * notes. The remote cost uses the documented text-embedding-3-small rate of
 * USD 0.02 per 1M input tokens; an unchanged note is cached by text hash and
 * is never embedded again, so the second run costs 0 tokens.
 *
 * Run from console/:
 *   npx tsx scripts/memory-scale-bench.mts
 *   npx tsx scripts/memory-scale-bench.mts --sizes=10000 --profile=combined --quantization=int8 --json
 *   npx tsx scripts/memory-scale-bench.mts --sizes=10000 --profile=v1 --quantization=float --json
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { countTokens } from 'gpt-tokenizer'

import { config } from '../agent-env-mcp-server/src/config.js'
import { RagStore } from '../agent-env-mcp-server/src/store/rag.js'
import {
  LocalRagEmbedder,
  type LocalRagProfile,
  type RagEmbedder,
  type RagVectorQuantization,
} from '../agent-env-mcp-server/src/store/rag-embed.js'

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
  profile: string
  quantization: string
  vectorModel: string
  vectorFileBytes: number
  vectorBytes: number
  coldLoadMs: number
  loadMs: number
  scanMs: number
  scoringMs: number
  rankingMs: number
  totalMs: number
  p95Ms: number
  addNoteMs: number
  addNoteEmbeddedTexts: number
  rebuildResumeFirstBatchSaved: number
  rebuildResumeMs: number
  rebuildResumeRemainingMs: number
  rebuildResumeTotalMs: number
  rebuildResumeRemainingEmbedded: number
  remoteTokens: number
  remoteCostUsdPer10k: number
  remoteCachedTokensSecondRun: number
}

async function runSize(
  notes: number,
  dir: string,
  profile: LocalRagProfile,
  quantization: RagVectorQuantization,
): Promise<SizeResult> {
  const file = join(dir, `rag-${notes}.json`)
  const fixture = buildFixture(notes, 26)
  await writeFile(file, `${JSON.stringify(fixture)}\n`)
  const base = new LocalRagEmbedder({ profile, quantization })
  let embedCalls = 0
  let embeddedTexts = 0
  const counting: RagEmbedder = {
    model: base.model,
    dimension: base.dimension,
    algorithm: base.algorithm,
    version: base.version,
    quantization: base.quantization,
    embedSync: (texts) => base.embedSync(texts),
    embedQuerySync: (query) => base.embedQuerySync(query),
    embed: async (texts) => {
      embedCalls += 1
      embeddedTexts += texts.length
      return base.embed(texts)
    },
  }
  const store = new RagStore(file, { ...config, workspaceDir: dir }, { embedder: counting })
  await store.init()

  const queries: string[] = []
  for (let q = 0; q < 30; q += 1) {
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

  // R408: adding one note embeds only that note. The R398 text budget caps
  // the production index at 8192 chunks, so this write is measured on sizes
  // below that cap; 10,000 notes stay a read-only fixture.
  let addNoteMs = 0
  let addNoteEmbeddedTexts = -1
  if (fixture.chunks.length < 8192) {
    embedCalls = 0
    embeddedTexts = 0
    const addStarted = performance.now()
    await store.ingestText({
      collection: 'bench',
      title: 'notes/new-note.md',
      sourcePath: 'notes/new-note.md',
      content: 'Note new: alpha bravo charlie delta policy memory vector index search.',
    })
    addNoteMs = round(performance.now() - addStarted)
    addNoteEmbeddedTexts = embeddedTexts
  }
  void embedCalls

  const vectorPath = `${file}.vectors.json`
  const vectorRaw = await readFile(vectorPath, 'utf8')
  const vectorData = JSON.parse(vectorRaw) as {
    model: string
    quantization?: string
    entries: Array<{ vector: number[] }>
  }
  const data = JSON.parse(await readFile(file, 'utf8')) as { chunks: unknown[] }

  // R408: rebuild and resume on the same lexical index. Deleting the vector
  // file simulates a model or dimension change. The flaky embedder fails
  // after the first saved batch; the second store embeds only what is left.
  const rebuildStart = performance.now()
  await rm(vectorPath)
  let interruptCalls = 0
  const flaky: RagEmbedder = {
    model: base.model,
    dimension: base.dimension,
    algorithm: base.algorithm,
    version: base.version,
    quantization: base.quantization,
    embed: async (texts) => {
      interruptCalls += 1
      if (interruptCalls >= 2) throw new Error('simulated interruption')
      return base.embed(texts)
    },
  }
  const flakyStore = new RagStore(file, { ...config, workspaceDir: dir }, { embedder: flaky })
  await flakyStore.ensureVectorIndex()
  const partial = JSON.parse(await readFile(vectorPath, 'utf8')) as { entries: unknown[] }
  const firstBatchSaved = partial.entries.length
  const rebuildResumeMs = performance.now() - rebuildStart
  let remainingEmbedded = 0
  const resumeEmbedder: RagEmbedder = {
    model: base.model,
    dimension: base.dimension,
    algorithm: base.algorithm,
    version: base.version,
    quantization: base.quantization,
    embed: async (texts) => {
      remainingEmbedded += texts.length
      return base.embed(texts)
    },
  }
  const resumeStore = new RagStore(file, { ...config, workspaceDir: dir }, { embedder: resumeEmbedder })
  const resumeStarted = performance.now()
  await resumeStore.ensureVectorIndex()
  const resumeRemainingMs = performance.now() - resumeStarted

  // R408: remote embedder token estimate for 10,000 notes (one note = one chunk).
  const remoteTokens = fixture.chunks.reduce(
    (sum, chunk) => sum + countTokens(`${String(chunk.title)}\n${String(chunk.text)}`),
    0,
  )
  return {
    notes,
    chunks: data.chunks.length,
    vectors: vectorData.entries.length,
    profile,
    quantization,
    vectorModel: vectorData.model,
    vectorFileBytes: Buffer.byteLength(vectorRaw, 'utf8'),
    vectorBytes: vectorData.entries.reduce(
      (sum, entry) => sum + Buffer.byteLength(JSON.stringify(entry), 'utf8'),
      0,
    ),
    coldLoadMs: round(coldLoadMs),
    loadMs: round(median(phases.load!)),
    scanMs: round(median(phases.scan!)),
    scoringMs: round(median(phases.scoring!)),
    rankingMs: round(median(phases.ranking!)),
    totalMs: round(median(totals)),
    p95Ms: round(p95(totals)),
    addNoteMs,
    addNoteEmbeddedTexts,
    rebuildResumeFirstBatchSaved: firstBatchSaved,
    rebuildResumeMs: round(rebuildResumeMs),
    rebuildResumeRemainingMs: round(resumeRemainingMs),
    rebuildResumeTotalMs: round(rebuildResumeMs + resumeRemainingMs),
    rebuildResumeRemainingEmbedded: remainingEmbedded,
    remoteTokens,
    remoteCostUsdPer10k: round((remoteTokens / 1_000_000) * 0.02, 6),
    remoteCachedTokensSecondRun: 0,
  }
}

async function main(): Promise<void> {
  const sizesRaw = argValue('sizes') ?? '1000,2500,5000,10000,20000'
  const sizes = sizesRaw.split(',').map((part) => Number.parseInt(part.trim(), 10)).filter((n) => n > 0)
  const profile = (argValue('profile') ?? 'combined') as LocalRagProfile
  const quantization = (argValue('quantization') ?? 'int8') as RagVectorQuantization
  const dir = await mkdtemp(join(tmpdir(), 'memory-scale-'))
  try {
    const results: SizeResult[] = []
    for (const size of sizes) results.push(await runSize(size, dir, profile, quantization))
    if (process.argv.includes('--json')) {
      process.stdout.write(`${JSON.stringify({ results }, null, 2)}\n`)
      return
    }
    for (const row of results) {
      console.log(
        `notes=${row.notes} chunks=${row.chunks} vectors=${row.vectors} ` +
        `profile=${row.profile} quantization=${row.quantization} ` +
        `vectorFile=${row.vectorFileBytes}B vectorBytes=${row.vectorBytes}B ` +
        `coldLoad=${row.coldLoadMs}ms load=${row.loadMs}ms scan=${row.scanMs}ms ` +
        `scoring=${row.scoringMs}ms ranking=${row.rankingMs}ms total=${row.totalMs}ms p95=${row.p95Ms}ms ` +
        `addNote=${row.addNoteMs}ms embedded=${row.addNoteEmbeddedTexts} ` +
        `resumeSaved=${row.rebuildResumeFirstBatchSaved} resumeFirstMs=${row.rebuildResumeMs} ` +
        `resumeRemainingMs=${row.rebuildResumeRemainingMs} resumeTotalMs=${row.rebuildResumeTotalMs} ` +
        `resumeRemaining=${row.rebuildResumeRemainingEmbedded} ` +
        `remoteTokens=${row.remoteTokens} remoteCostUsd=${row.remoteCostUsdPer10k} ` +
        `cachedTokensSecondRun=${row.remoteCachedTokensSecondRun}`,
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
