#!/usr/bin/env tsx
/**
 * R332 / T101: measure the knowledge store on the frozen 40-question set.
 * R339 / T105: fixed regression gate around the same frozen set.
 *
 * Measures recall@1, recall@5, median latency and p95 latency for:
 * - the RAG index over the workspace docs, proofs, source files and memory notes
 * - tool_search over the full 391-tool catalogue (tool-finding questions)
 *
 * The script verifies the frozen question-set SHA-256 before it runs any query.
 * It never changes the question file. Thresholds live in
 * scripts/memory-recall-gate-config.json next to this script.
 *
 * Run from console/:
 *   npx tsx scripts/memory-recall-eval.mts --label before --write docs/eval/memory-recall/run-before.json
 *   npx tsx scripts/memory-recall-eval.mts --gate
 *   npx tsx scripts/memory-recall-eval.mts --gate --report=<path/to/report.json>
 */
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import { RAG_INGEST_BATCH_SIZE, type RagIngestInput, RagStore } from '../agent-env-mcp-server/src/store/rag.js'
import { searchToolCatalog } from '../agent-env-mcp-server/src/tools/tool-search.js'
import { loadSnapshotCatalog } from './lib/agent-ux-scale.mts'
import {
  assertCompleteRecallCorpus,
  evaluateMemoryRecallGate,
  loadMemoryRecallGateConfig,
  renderMemoryRecallGateResult,
} from './lib/memory-recall-gate.mts'

interface FrozenQuestion {
  id: string
  category: 'tool' | 'doc' | 'constant' | 'proof' | 'memory'
  query: string
  expected: { path: string; tool?: string; constant?: string }
}

interface FrozenSet {
  schema: string
  frozenAt: string
  questions: FrozenQuestion[]
}

interface QueryResult {
  id: string
  category: string
  query: string
  expected: string
  rank: number | null
  predicted: string[]
  ms: number
}

const consoleRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(consoleRoot, '..')
const evalDir = join(consoleRoot, 'docs', 'eval', 'memory-recall')
const paraphraseSet = (process.argv.find((arg) => arg.startsWith('--set='))?.slice(6) ??
  (process.argv.includes('--set') ? (process.argv[process.argv.indexOf('--set') + 1] ?? 'main') : 'main')) === 'paraphrase'
const questionsPath = join(
  evalDir,
  paraphraseSet ? 'memory-recall-paraphrase-questions.json' : 'memory-recall-questions.json',
)
const sidecarPath = `${questionsPath}.sha256`
const gateConfigPath = join(dirname(fileURLToPath(import.meta.url)), 'memory-recall-gate-config.json')
const snapshotPath = join(consoleRoot, 'docs', 'proof-agent-ux', 'tools-snapshot.json')

const ALLOWED_TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.md', '.mdx', '.txt',
  '.yaml', '.yml', '.toml', '.html', '.css', '.scss', '.sql', '.sh', '.py',
  '.go', '.rs', '.java', '.kt', '.rb', '.php', '.c', '.h', '.cpp', '.hpp',
  '.xml', '.csv', '.graphql', '.prisma', '.dockerfile',
])
const MAX_FILE_BYTES = 256_000
// Keep the full proof archive in the evaluation without changing the chunk
// boundaries for user documentation, source code or memory notes.
const JSON_CHUNK_SIZE = 3000
const PROOF_MARKDOWN_CHUNK_SIZE = 1500
const REPEATS = 7
const WARMUP_PASSES = 1

function argValue(name: string): string | null {
  const prefix = `--${name}=`
  const hit = process.argv.find((arg) => arg.startsWith(prefix))
  if (hit) return hit.slice(prefix.length)
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? (process.argv[index + 1] ?? null) : null
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

function round(value: number, digits = 3): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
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

function spreadStats(values: number[]): {
  samples: number
  min: number
  median: number
  p95: number
  max: number
  spread: number
  stdev: number
} {
  if (values.length === 0) {
    return { samples: 0, min: 0, median: 0, p95: 0, max: 0, spread: 0, stdev: 0 }
  }
  const sorted = [...values].sort((a, b) => a - b)
  const mean = sorted.reduce((acc, value) => acc + value, 0) / sorted.length
  const variance = sorted.reduce((acc, value) => acc + (value - mean) ** 2, 0) / Math.max(sorted.length - 1, 1)
  return {
    samples: sorted.length,
    min: round(sorted[0]!),
    median: round(median(sorted)),
    p95: round(p95(sorted)),
    max: round(sorted[sorted.length - 1]!),
    spread: round(sorted[sorted.length - 1]! - sorted[0]!),
    stdev: round(Math.sqrt(variance)),
  }
}

async function walkFiles(dir: string, skip: (fullPath: string) => boolean): Promise<string[]> {
  const out: string[] = []
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (skip(full)) continue
    if (entry.isDirectory()) {
      out.push(...(await walkFiles(full, skip)))
      continue
    }
    if (!entry.isFile()) continue
    const ext = extname(entry.name).toLowerCase()
    if (!ALLOWED_TEXT_EXTENSIONS.has(ext)) continue
    const info = await stat(full)
    if (info.size === 0 || info.size > MAX_FILE_BYTES) continue
    out.push(full)
  }
  return out
}

async function corpusFiles(): Promise<string[]> {
  const files: string[] = []
  const docsDir = join(consoleRoot, 'docs')
  for (const entry of (await readdir(docsDir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isFile() && entry.name.endsWith('.md')) files.push(join(docsDir, entry.name))
  }
  const skip = (full: string): boolean => {
    const rel = relative(repoRoot, full).replace(/\\/g, '/')
    // A proof that quotes the frozen questions must not enter the measured corpus.
    if (rel === 'console/docs/proof/r332-memory-recall.md' || rel === 'console/docs/proof/r359-memory-recall.md' || rel === 'console/docs/proof/r392-memory-close.md' || rel === 'console/docs/proof/r398-memory-budget.md' || rel === 'console/docs/proof/r406-vector-memory.md' || rel === 'console/docs/proof/r408-vector-refine.md') return true
    // Screenshot audit JSON is machine capture metadata, not documentation.
    if (rel.startsWith('console/docs/proof/r373-shots/')) return true
    if (/^console\/docs\/proof\/(?:.*\/)?r\d+-axe-.*\.json$/.test(rel)) return true
    return false
  }
  files.push(...(await walkFiles(join(docsDir, 'proof'), skip)))
  files.push(...(await walkFiles(join(consoleRoot, 'agent-env-mcp-server', 'src', 'lib'), skip)))
  files.push(...(await walkFiles(join(consoleRoot, 'agent-env-mcp-server', 'src', 'tools'), skip)))
  files.push(...(await walkFiles(join(consoleRoot, 'agent-env-mcp-server', 'src', 'paid'), skip)))
  files.push(join(repoRoot, 'agent-env-mcp-server', 'docs', 'memory.md'))
  files.push(...(await walkFiles(join(evalDir, 'memory-notes'), skip)))
  return [...new Set(files)].sort()
}

async function verifyFrozenSet(): Promise<{ text: string; set: FrozenSet; sidecar: string; questionsHash: string }> {
  const text = await readFile(questionsPath, 'utf8')
  const sidecarRaw = (await readFile(sidecarPath, 'utf8')).trim()
  const sidecar = sidecarRaw.split(/\s+/)[0] ?? ''
  const actual = sha256Hex(text)
  if (!sidecar || sidecar !== actual) {
    throw new Error(`frozen question set hash mismatch: sidecar=${sidecar || '(empty)'} actual=${actual}`)
  }
  const parsed = JSON.parse(text) as FrozenSet
  if (!paraphraseSet && parsed.questions.length !== 40) {
    throw new Error(`frozen set must have 40 questions, got ${parsed.questions.length}`)
  }
  if (paraphraseSet && parsed.questions.length < 1) {
    throw new Error('paraphrase frozen set must have at least one question')
  }
  const ids = new Set(parsed.questions.map((q) => q.id))
  if (ids.size !== parsed.questions.length) throw new Error('frozen set has duplicate question ids')
  for (const question of parsed.questions) {
    if (!question.expected.path) throw new Error(`question ${question.id} has no expected path`)
    if (question.category === 'tool' && !question.expected.tool) {
      throw new Error(`tool question ${question.id} has no expected tool`)
    }
  }
  return { text, set: parsed, sidecar, questionsHash: actual }
}

async function buildRagIndex(tempDir: string): Promise<{ store: RagStore; stats: { files: number; chunks: number; bytes: number } }> {
  const store = new RagStore(join(tempDir, 'rag-index.json'), { ...config, workspaceDir: repoRoot }, {
    // Measure the whole corpus independently of operator retention settings.
    maxChunks: 16_384,
    maxBytes: 32 * 1024 * 1024,
  })
  await store.init()
  const files = await corpusFiles()
  let bytes = 0
  const batch: RagIngestInput[] = []
  let expectedChunks = 0
  for (const file of files) {
    const content = await readFile(file, 'utf8')
    bytes += Buffer.byteLength(content, 'utf8')
    const rel = relative(repoRoot, file).replace(/\\/g, '/')
    const extension = extname(rel).toLowerCase()
    const chunkSize = extension === '.json' ? JSON_CHUNK_SIZE
      : extension === '.md' && rel.startsWith('console/docs/proof/') ? PROOF_MARKDOWN_CHUNK_SIZE
      : undefined
    batch.push({
      collection: 'eval-workspace',
      ...(chunkSize ? { chunkSize } : {}),
      title: rel,
      sourcePath: rel,
      content,
      tags: ['eval', 'workspace', extname(rel).replace('.', '') || 'file'],
    })
    if (batch.length === RAG_INGEST_BATCH_SIZE || file === files.at(-1)) {
      for (const result of await store.ingestTextBatch(batch)) expectedChunks += result.chunksAdded
      batch.length = 0
    }
  }
  const collections = await store.listCollections()
  assertCompleteRecallCorpus(expectedChunks, collections.totalChunks)
  return { store, stats: { files: files.length, chunks: collections.totalChunks, bytes } }
}

async function measureRag(
  questions: FrozenQuestion[],
  store: RagStore,
): Promise<{
  results: QueryResult[]
  recallAt1: number
  recallAt5: number
  medianMs: number
  p95Ms: number
  latencySpread: ReturnType<typeof spreadStats>
}> {
  // R366: warm every query path with the same fixed question set before any
  // timed repetition. These passes are excluded from the report and gate.
  for (let pass = 0; pass < WARMUP_PASSES; pass += 1) {
    for (const question of questions) {
      await store.search({ query: question.query, collection: 'eval-workspace', limit: 5 })
    }
  }
  const results: QueryResult[] = []
  for (const question of questions) {
    const latencies: number[] = []
    let predicted: string[] = []
    for (let repeat = 0; repeat < REPEATS; repeat += 1) {
      const started = performance.now()
      const response = await store.search({ query: question.query, collection: 'eval-workspace', limit: 5 })
      latencies.push(performance.now() - started)
      if (repeat === 0) {
        predicted = response.hits.map((hit) => hit.sourcePath ?? hit.title)
      }
    }
    const rank = predicted.indexOf(question.expected.path) + 1
    results.push({
      id: question.id,
      category: question.category,
      query: question.query,
      expected: question.expected.path,
      rank: rank > 0 ? rank : null,
      predicted,
      ms: round(median(latencies)),
    })
  }
  const latencies = results.map((item) => item.ms)
  const hit1 = results.filter((item) => item.rank === 1).length
  const hit5 = results.filter((item) => item.rank !== null && item.rank <= 5).length
  return {
    results,
    recallAt1: round(hit1 / results.length, 4),
    recallAt5: round(hit5 / results.length, 4),
    medianMs: round(median(latencies)),
    p95Ms: round(p95(latencies)),
    latencySpread: spreadStats(latencies),
  }
}

async function measureToolSearch(
  questions: FrozenQuestion[],
): Promise<{
  results: QueryResult[]
  catalogTools: number
  recallAt1: number
  recallAt5: number
  medianMs: number
  p95Ms: number
  latencySpread: ReturnType<typeof spreadStats>
}> {
  const catalog = await loadSnapshotCatalog(snapshotPath)
  searchToolCatalog(catalog, { query: 'warm up the tool search catalog', limit: 5 })
  const toolQuestions = questions.filter((question) => question.category === 'tool')
  for (let pass = 0; pass < WARMUP_PASSES; pass += 1) {
    for (const question of toolQuestions) {
      searchToolCatalog(catalog, { query: question.query, limit: 5 })
    }
  }
  const results: QueryResult[] = []
  for (const question of toolQuestions) {
    const expected = question.expected.tool!
    const latencies: number[] = []
    let predicted: string[] = []
    for (let repeat = 0; repeat < REPEATS; repeat += 1) {
      const started = performance.now()
      const response = searchToolCatalog(catalog, { query: question.query, limit: 5 })
      latencies.push(performance.now() - started)
      if (repeat === 0) predicted = response.matches.map((match) => match.name)
    }
    const rank = predicted.indexOf(expected) + 1
    results.push({
      id: question.id,
      category: question.category,
      query: question.query,
      expected,
      rank: rank > 0 ? rank : null,
      predicted,
      ms: round(median(latencies)),
    })
  }
  const latencies = results.map((item) => item.ms)
  const hit1 = results.filter((item) => item.rank === 1).length
  const hit5 = results.filter((item) => item.rank !== null && item.rank <= 5).length
  return {
    results,
    catalogTools: catalog.length,
    recallAt1: round(hit1 / results.length, 4),
    recallAt5: round(hit5 / results.length, 4),
    medianMs: round(median(latencies)),
    p95Ms: round(p95(latencies)),
    latencySpread: spreadStats(latencies),
  }
}

async function printGateResult(report: unknown, frozenSidecar: string): Promise<void> {
  const reportSha = (report as { frozenSet?: { sha256?: unknown } } | null)?.frozenSet?.sha256
  if (reportSha !== frozenSidecar) {
    throw new Error(
      `gate report frozen set hash mismatch: report=${typeof reportSha === 'string' ? reportSha : '(missing)'} frozen=${frozenSidecar}`,
    )
  }
  const config = await loadMemoryRecallGateConfig(gateConfigPath)
  const result = evaluateMemoryRecallGate(report, config.thresholds)
  for (const line of renderMemoryRecallGateResult(result)) console.log(line)
  if (!result.passed) process.exitCode = 1
}

function markdownSummary(label: string, report: Record<string, unknown>): string {
  const rag = report.rag as { recallAt1: number; recallAt5: number; medianMs: number; p95Ms: number }
  const tool = report.toolSearch as { recallAt1: number; recallAt5: number; medianMs: number; p95Ms: number }
  return [
    `label=${label}`,
    `rag recall@1=${rag.recallAt1} recall@5=${rag.recallAt5} median=${rag.medianMs}ms p95=${rag.p95Ms}ms`,
    `tool_search recall@1=${tool.recallAt1} recall@5=${tool.recallAt5} median=${tool.medianMs}ms p95=${tool.p95Ms}ms`,
  ].join('\n')
}

async function main(): Promise<void> {
  const jsonMode = hasFlag('json')
  if (jsonMode) {
    console.log = (...args: unknown[]) => console.error(...args)
  }
  const label = argValue('label') ?? 'run'
  const writePath = argValue('write')
  const gate = hasFlag('gate')
  const reportPath = argValue('report')
  const frozen = await verifyFrozenSet()
  if (reportPath) {
    if (!gate) throw new Error('--report is only supported with --gate')
    const report = JSON.parse(await readFile(resolve(consoleRoot, reportPath), 'utf8')) as unknown
    await printGateResult(report, frozen.sidecar)
    return
  }
  const startedAt = new Date().toISOString()
  const tempDir = await mkdtemp(join(tmpdir(), 'memory-recall-'))
  try {
    const { store, stats } = await buildRagIndex(tempDir)
    const rag = await measureRag(frozen.set.questions, store)
    const toolSearch = await measureToolSearch(frozen.set.questions)
    const report = {
      label,
      generatedAt: startedAt,
      frozenSet: {
        path: relative(repoRoot, questionsPath).replace(/\\/g, '/'),
        sha256: frozen.sidecar,
        setId: paraphraseSet ? 'paraphrase' : 'main',
        questions: frozen.set.questions.length,
        categories: frozen.set.questions.reduce<Record<string, number>>((acc, question) => {
          acc[question.category] = (acc[question.category] ?? 0) + 1
          return acc
        }, {}),
      },
      corpus: {
        files: stats.files,
        jsonChunkSize: JSON_CHUNK_SIZE,
        proofMarkdownChunkSize: PROOF_MARKDOWN_CHUNK_SIZE,
        chunks: stats.chunks,
        bytes: stats.bytes,
        collection: 'eval-workspace',
        source: 'console docs top level + console docs/proof + agent-env src lib/tools/paid + agent-env-mcp-server/docs/memory.md + frozen memory notes',
      },
      measurement: {
        repeatsPerQuery: REPEATS,
        warmupPasses: WARMUP_PASSES,
        ragQuestionCount: frozen.set.questions.length,
        toolSearchQuestionCount: frozen.set.questions.filter((q) => q.category === 'tool').length,
        latency: `median of ${REPEATS} in-process repetitions per question after ${WARMUP_PASSES} excluded warm-up pass over the fixed question set, then median and nearest-rank p95 across questions; full spread is reported`,
      },
      rag,
      toolSearch,
    }
    const json = `${JSON.stringify(report, null, 2)}\n`
    if (writePath) {
      const target = resolve(consoleRoot, writePath)
      await writeFile(target, json, 'utf8')
      console.log(`WROTE ${target}`)
    }
    console.log(markdownSummary(label, report))
    console.log(`frozen_set_sha256=${frozen.sidecar}`)
    console.log(`corpus_files=${stats.files} corpus_chunks=${stats.chunks} json_chunk_size=${JSON_CHUNK_SIZE} proof_markdown_chunk_size=${PROOF_MARKDOWN_CHUNK_SIZE}`)
    if (gate) await printGateResult(report, frozen.sidecar)
    if (jsonMode) process.stdout.write(`${JSON.stringify(report)}\n`)
    else if (!hasFlag('no-json')) console.log(JSON.stringify(report))
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
