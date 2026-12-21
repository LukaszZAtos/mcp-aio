#!/usr/bin/env tsx
/**
 * R408: development set evaluator for local embedding candidates.
 *
 * Builds the same repository corpus as memory-recall-eval once with a
 * lexical-only store, then writes a vector index for each candidate embedder
 * and measures recall@1/@5 overall and per query/target language, the
 * lexical-only baseline, exact-keyword-free subset, index file size and
 * search latency. The dev set is separate from both frozen sets.
 *
 * Run from console/:
 *   npx tsx scripts/memory-dev-eval.mts --variant=v1
 *   npx tsx scripts/memory-dev-eval.mts --variant=all
 */
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import { RagStore } from '../agent-env-mcp-server/src/store/rag.js'
import {
  LocalRagEmbedder,
  RAG_EMBED_VERSION,
  type RagEmbedder,
} from '../agent-env-mcp-server/src/store/rag-embed.js'

interface DevQuestion {
  id: string
  category: string
  pair: string
  queryLanguage: string
  targetLanguage: string
  query: string
  expected: { path: string }
}

const consoleRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(consoleRoot, '..')
const evalDir = join(consoleRoot, 'docs', 'eval', 'memory-recall')
const devPath = join(evalDir, 'memory-recall-dev-questions.json')
const sidecarPath = `${devPath}.sha256`

const ALLOWED_TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.md', '.mdx', '.txt',
  '.yaml', '.yml', '.toml', '.html', '.css', '.scss', '.sql', '.sh', '.py',
  '.go', '.rs', '.java', '.kt', '.rb', '.php', '.c', '.h', '.cpp', '.hpp',
  '.xml', '.csv', '.graphql', '.prisma', '.dockerfile',
])
const MAX_FILE_BYTES = 256_000
const JSON_CHUNK_SIZE = 3000
const PROOF_MARKDOWN_CHUNK_SIZE = 1500

function argValue(name: string): string | null {
  const prefix = `--${name}=`
  const hit = process.argv.find((arg) => arg.startsWith(prefix))
  if (hit) return hit.slice(prefix.length)
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? (process.argv[index + 1] ?? null) : null
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex')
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
    if (rel === 'console/docs/proof/r332-memory-recall.md' || rel === 'console/docs/proof/r359-memory-recall.md' ||
        rel === 'console/docs/proof/r392-memory-close.md' || rel === 'console/docs/proof/r398-memory-budget.md' ||
        rel === 'console/docs/proof/r406-vector-memory.md' || rel === 'console/docs/proof/r408-vector-refine.md') return true
    if (rel.startsWith('console/docs/proof/r373-shots/')) return true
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

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!
}

function p95(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1))]!
}

const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits

interface VariantDef {
  name: string
  make: () => RagEmbedder
}

function variantDefs(only: string | null): VariantDef[] {
  const all: VariantDef[] = [
    { name: 'v1-float', make: () => new LocalRagEmbedder({ profile: 'v1', quantization: 'float' }) },
    { name: 'v1-int8', make: () => new LocalRagEmbedder({ profile: 'v1', quantization: 'int8' }) },
    { name: 'bigram', make: () => new LocalRagEmbedder({ profile: 'bigram', quantization: 'float' }) },
    { name: 'glossary', make: () => new LocalRagEmbedder({ profile: 'glossary', quantization: 'float' }) },
    { name: 'combined', make: () => new LocalRagEmbedder({ profile: 'combined', quantization: 'float' }) },
    { name: 'combined-int8', make: () => new LocalRagEmbedder({ profile: 'combined', quantization: 'int8' }) },
    { name: 'combined-d128', make: () => new LocalRagEmbedder({ profile: 'combined', quantization: 'int8', dimension: 128 }) },
    { name: 'combined-d256', make: () => new LocalRagEmbedder({ profile: 'combined', quantization: 'int8', dimension: 256 }) },
    { name: 'glossary-d256', make: () => new LocalRagEmbedder({ profile: 'glossary', quantization: 'int8', dimension: 256 }) },
    { name: 'v1-d256', make: () => new LocalRagEmbedder({ profile: 'v1', quantization: 'int8', dimension: 256 }) },
    { name: 'final-float', make: () => new LocalRagEmbedder({ profile: 'combined', quantization: 'float', dimension: 128 }) },
    { name: 'final', make: () => new LocalRagEmbedder() },
  ]
  if (!only || only === 'all') return all
  const match = all.find((variant) => variant.name === only)
  if (!match) throw new Error(`unknown variant ${only}`)
  return [match]
}

interface VariantResult {
  variant: string
  model: string
  algorithm: string
  dimension: number
  quantization: string
  vectorFileBytes: number
  vectorFileBytesRawDecimal: number
  total: { recallAt1: number; recallAt5: number; medianMs: number; p95Ms: number }
  byLanguage: Record<string, { count: number; recallAt1: number; recallAt5: number }>
  byPair: Record<string, { count: number; recallAt1: number; recallAt5: number }>
  lexicalBaseline: { recallAt1: number; recallAt5: number }
  keywordFree: { count: number; recallAt1: number; recallAt5: number; lexicalRecallAt1: number; lexicalRecallAt5: number }
  vectorOnly: { recallAt1: number; recallAt5: number; medianTargetCos: number; medianMaxCos: number }
  details: Array<{ id: string; pair: string; keywordFree: boolean; rank: number | null; lexicalRank: number | null; vectorRank: number | null; targetCos: number; maxCos: number; top: string[]; scores: number[]; ms: number }>
}

function rate(results: Array<{ rank: number | null }>): { recallAt1: number; recallAt5: number } {
  if (results.length === 0) return { recallAt1: 0, recallAt5: 0 }
  const at1 = results.filter((r) => r.rank === 1).length
  const at5 = results.filter((r) => r.rank !== null && r.rank <= 5).length
  return { recallAt1: round(at1 / results.length, 4), recallAt5: round(at5 / results.length, 4) }
}

async function buildLexicalIndex(file: string): Promise<{ chunks: number; files: number }> {
  const store = new RagStore(file, { ...config, workspaceDir: repoRoot }, { embedder: null })
  await store.init()
  const files = await corpusFiles()
  for (const source of files) {
    const content = await readFile(source, 'utf8')
    const rel = relative(repoRoot, source).replace(/\\/g, '/')
    const extension = extname(rel).toLowerCase()
    const chunkSize = extension === '.json' ? JSON_CHUNK_SIZE
      : extension === '.md' && rel.startsWith('console/docs/proof/') ? PROOF_MARKDOWN_CHUNK_SIZE
      : undefined
    await store.ingestText({
      collection: 'eval-workspace',
      ...(chunkSize ? { chunkSize } : {}),
      title: rel,
      sourcePath: rel,
      content,
      tags: ['eval', 'workspace', extname(rel).replace('.', '') || 'file'],
    })
  }
  const collections = await store.listCollections()
  return { chunks: collections.totalChunks, files: files.length }
}

function textHash(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16)
}

async function writeVectors(file: string, embedder: RagEmbedder): Promise<{ bytes: number }> {
  const data = JSON.parse(await readFile(file, 'utf8')) as {
    chunks: Array<{ id: string; title: string; text: string }>
  }
  const quantization = typeof (embedder as unknown as { quantization?: string }).quantization === 'string'
    ? (embedder as unknown as { quantization: string }).quantization
    : 'float'
  const vectors = await embedder.embed(data.chunks.map((chunk) => `${chunk.title}\n${chunk.text}`))
  const entries = data.chunks.map((chunk, i) => {
    const raw = vectors[i]!
    const vector = quantization === 'int8'
      ? raw.map((value) => Math.max(-127, Math.min(127, Math.round(value * 127))))
      : raw.map((value) => Number(value.toFixed(6)))
    return { chunkId: chunk.id, textHash: textHash(chunk.text), vector }
  })
  entries.sort((a, b) => a.chunkId.localeCompare(b.chunkId))
  const header = {
    version: RAG_EMBED_VERSION,
    model: embedder.model,
    dimension: embedder.dimension,
    algorithm: embedder.algorithm,
    quantization,
    entries,
  }
  const vectorPath = `${file}.vectors.json`
  const text = `${JSON.stringify(header, null, 0)}\n`
  await writeFile(vectorPath, text)
  return { bytes: Buffer.byteLength(text, 'utf8') }
}

async function evaluateVariant(
  variant: VariantDef,
  questions: DevQuestion[],
  lexicalFile: string,
  lexicalResults: Map<string, { rank: number | null; tokensShared: boolean }>,
  chunks: number,
): Promise<VariantResult> {
  const embedder = variant.make()
  const vectorPath = `${lexicalFile}.vectors.json`
  const { bytes } = await writeVectors(lexicalFile, embedder)
  const weightRaw = argValue('weight')
  const minCosRaw = argValue('min-cosine')
  const lexScaleRaw = argValue('lex-scale')
  const storeOptions: Record<string, unknown> = { embedder }
  if (weightRaw !== null) storeOptions.fusionVectorWeight = Number(weightRaw)
  if (minCosRaw !== null) storeOptions.vectorMinCosine = Number(minCosRaw)
  if (lexScaleRaw !== null) storeOptions.fusionLexicalScale = Number(lexScaleRaw)
  const store = new RagStore(lexicalFile, { ...config, workspaceDir: repoRoot }, storeOptions as never)
  await store.init()
  // Warm cache.
  await store.search({ collection: 'eval-workspace', query: 'warm up the dev query set', limit: 5 })
  const rows: Array<{
    question: DevQuestion
    rank: number | null
    ms: number
    lexicalRank: number | null
    keywordFree: boolean
    top: string[]
    scores: number[]
    vectorRank?: number | null
    targetCos?: number
    maxCos?: number
  }> = []
  for (const question of questions) {
    const started = performance.now()
    const response = await store.search({ query: question.query, collection: 'eval-workspace', limit: 5 })
    const ms = performance.now() - started
    const predicted = response.hits.map((hit) => hit.sourcePath ?? hit.title)
    const rank = predicted.indexOf(question.expected.path) + 1
    const lexical = lexicalResults.get(question.id)!
    rows.push({
      question,
      rank: rank > 0 ? rank : null,
      ms,
      lexicalRank: lexical.rank,
      keywordFree: !lexical.tokensShared,
      top: predicted.slice(0, 5),
      scores: response.hits.slice(0, 5).map((hit) => hit.score),
    })
  }
  const byLanguage: VariantResult['byLanguage'] = {}
  const byPair: VariantResult['byPair'] = {}
  for (const row of rows) {
    const lang = row.question.queryLanguage
    byLanguage[lang] ??= { count: 0, recallAt1: 0, recallAt5: 0 }
    byLanguage[lang]!.count += 1
    const pairKey = row.question.pair
    byPair[pairKey] ??= { count: 0, recallAt1: 0, recallAt5: 0 }
    byPair[pairKey]!.count += 1
  }
  for (const key of Object.keys(byLanguage)) {
    const subset = rows.filter((row) => row.question.queryLanguage === key)
    Object.assign(byLanguage[key]!, rate(subset))
  }
  for (const key of Object.keys(byPair)) {
    const subset = rows.filter((row) => row.question.pair === key)
    Object.assign(byPair[key]!, rate(subset))
  }
  const keywordFreeRows = rows.filter((row) => row.keywordFree)
  const quantization = (embedder as unknown as { quantization?: string }).quantization ?? 'float'
  // Raw vector-only ranking: rank all chunks by cosine for each dev query.
  const lexData = JSON.parse(await readFile(lexicalFile, 'utf8')) as {
    chunks: Array<{ id: string; sourcePath: string | null; title: string }>
  }
  const lexChunkById = new Map(lexData.chunks.map((chunk) => [chunk.id, chunk]))
  const vecFile = JSON.parse(await readFile(vectorPath, 'utf8')) as {
    entries: Array<{ chunkId: string; vector: number[] }>
  }
  const vecEntries: Array<{ source: string; vector: number[]; norm: number }> = []
  for (const entry of vecFile.entries) {
    const chunk = lexChunkById.get(entry.chunkId)
    if (!chunk) continue
    let norm = 0
    for (const value of entry.vector) norm += value * value
    if (norm <= 0) continue
    vecEntries.push({ source: chunk.sourcePath ?? chunk.title, vector: entry.vector, norm: Math.sqrt(norm) })
  }
  const cosine = (a: number[], b: number[], bNorm: number): number => {
    let dot = 0
    for (let i = 0; i < a.length; i += 1) dot += a[i]! * b[i]!
    return dot / bNorm
  }
  const cosineMap = new Map<string, { rank: number | null; targetCos: number; maxCos: number }>()
  for (const question of questions) {
    const queryVector = embedder.embedQuerySync
      ? embedder.embedQuerySync(question.query)
      : embedder.embedSync
        ? embedder.embedSync([question.query])[0]!
        : (await embedder.embed([question.query]))[0]!
    const scored = vecEntries.map((entry, index) => ({
      index,
      source: entry.source,
      cos: cosine(queryVector, entry.vector, entry.norm),
    }))
    scored.sort((a, b) => b.cos - a.cos || a.index - b.index)
    const predicted = scored.slice(0, 5).map((row) => row.source)
    const rank = predicted.indexOf(question.expected.path) + 1
    let targetCos = 0
    let found = false
    for (const row of scored) {
      if (row.source === question.expected.path) {
        if (!found) {
          targetCos = row.cos
          found = true
        }
      }
    }
    cosineMap.set(question.id, {
      rank: rank > 0 ? rank : null,
      targetCos: round(targetCos, 4),
      maxCos: round(scored[0]?.cos ?? 0, 4),
    })
  }
  for (const row of rows) {
    const c = cosineMap.get(row.question.id)!
    row.vectorRank = c.rank
    row.targetCos = c.targetCos
    row.maxCos = c.maxCos
  }
  const vectorOnlyRows = rows.map((row) => ({ rank: row.vectorRank ?? null }))
  return {
    variant: variant.name,
    model: embedder.model,
    algorithm: embedder.algorithm,
    dimension: embedder.dimension,
    quantization,
    vectorFileBytes: bytes,
    vectorFileBytesRawDecimal: bytes,
    total: {
      ...rate(rows),
      medianMs: round(median(rows.map((row) => row.ms))),
      p95Ms: round(p95(rows.map((row) => row.ms))),
    },
    byLanguage,
    byPair,
    lexicalBaseline: rate(rows.map((row) => ({ rank: row.lexicalRank }))),
    keywordFree: {
      count: keywordFreeRows.length,
      ...rate(keywordFreeRows),
      lexicalRecallAt1: rate(keywordFreeRows.map((row) => ({ rank: row.lexicalRank }))).recallAt1,
      lexicalRecallAt5: rate(keywordFreeRows.map((row) => ({ rank: row.lexicalRank }))).recallAt5,
    },
    vectorOnly: {
      ...rate(vectorOnlyRows),
      medianTargetCos: round(median(rows.map((row) => row.targetCos ?? 0))),
      medianMaxCos: round(median(rows.map((row) => row.maxCos ?? 0))),
    },
    details: rows.map((row) => ({
      id: row.question.id,
      pair: row.question.pair,
      keywordFree: row.keywordFree,
      rank: row.rank,
      lexicalRank: row.lexicalRank,
      vectorRank: row.vectorRank ?? null,
      targetCos: row.targetCos ?? 0,
      maxCos: row.maxCos ?? 0,
      top: row.top,
      scores: row.scores,
      ms: round(row.ms),
    })),
  }
  void chunks
  void vectorPath
}

/** Token overlap check between query and the expected document's chunks. */
async function lexicalOverlap(
  questions: DevQuestion[],
  lexicalFile: string,
): Promise<Map<string, { rank: number | null; tokensShared: boolean }>> {
  const data = JSON.parse(await readFile(lexicalFile, 'utf8')) as {
    chunks: Array<{ sourcePath: string | null; title: string; text: string }>
  }
  const chunksByPath = new Map<string, string>()
  for (const chunk of data.chunks) {
    const key = chunk.sourcePath ?? chunk.title
    chunksByPath.set(key, `${chunksByPath.get(key) ?? ''}\n${chunk.text}`)
  }
  const stop = new Set(['a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'do', 'for', 'from', 'how', 'in', 'is', 'it', 'of', 'on', 'or', 'that', 'the', 'this', 'to', 'what', 'when', 'where', 'which', 'who', 'why', 'with', 'does', 'jest', 'jak', 'gdzie', 'jaka', 'jakie', 's\u0105', 'sa', 'w', 'z', 'na', 'do', 'i', 'o'])
  const stored = new RagStore(lexicalFile, { ...config, workspaceDir: repoRoot }, { embedder: null })
  const out = new Map<string, { rank: number | null; tokensShared: boolean }>()
  for (const question of questions) {
    const response = await stored.search({ query: question.query, collection: 'eval-workspace', limit: 5 })
    const predicted = response.hits.map((hit) => hit.sourcePath ?? hit.title)
    const rank = predicted.indexOf(question.expected.path) + 1
    const expectedText = (chunksByPath.get(question.expected.path) ?? '').toLowerCase()
    const queryTokens = (question.query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length >= 3 && !stop.has(t))
    const shared = queryTokens.filter((token) => expectedText.includes(token))
    out.set(question.id, { rank: rank > 0 ? rank : null, tokensShared: shared.length > 0 })
  }
  return out
}

async function main(): Promise<void> {
  const text = await readFile(devPath, 'utf8')
  const sidecar = (await readFile(sidecarPath, 'utf8')).trim().split(/\s+/)[0] ?? ''
  const actual = sha256(text)
  if (!sidecar || sidecar !== actual) {
    throw new Error(`dev set hash mismatch: sidecar=${sidecar || '(empty)'} actual=${actual}`)
  }
  const parsed = JSON.parse(text) as { questions: DevQuestion[] }
  const questions = parsed.questions
  const only = argValue('variant')
  const tempDir = await mkdtemp(join(tmpdir(), 'memory-dev-'))
  try {
    const lexicalFile = join(tempDir, 'dev-index.json')
    const corpus = await buildLexicalIndex(lexicalFile)
    const lexicalResults = await lexicalOverlap(questions, lexicalFile)
    const results: VariantResult[] = []
    for (const variant of variantDefs(only)) {
      results.push(await evaluateVariant(variant, questions, lexicalFile, lexicalResults, corpus.chunks))
    }
    const report = {
      devSet: { path: relative(repoRoot, devPath).replace(/\\/g, '/'), sha256: sidecar, questions: questions.length },
      corpus,
      fusion: {
        weight: argValue('weight') !== null ? Number(argValue('weight')) : 1.0,
        lexicalScale: argValue('lex-scale') !== null ? Number(argValue('lex-scale')) : 5,
        minCosine: argValue('min-cosine') !== null ? Number(argValue('min-cosine')) : 0.25,
      },
      results,
    }
    console.log(JSON.stringify(report, null, 2))
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
