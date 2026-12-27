import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, join, relative } from 'node:path'

import type { Config } from '../config.js'
import { convertDocument } from '../lib/document-convert.js'
import { ensureDir, resolveInsideReal, walk, writeFileAtomic } from '../lib/fsx.js'
import { resolveWorkspaceTarget } from '../lib/workspace-roots.js'
import { computeChunksSignature, RagFtsSidecar, type RagFtsStats } from './rag-fts.js'
import { readJsonStateFile } from '../lib/json-store.js'
import {
  ragIndexTerm,
  ragQueryTermVariants,
  ragStem,
  RAG_QUERY_STOPWORDS,
} from './rag-lexicon.js'
import {
  LocalRagEmbedder,
  ragBilingualExpansions,
  RAG_EMBED_BATCH,
  RAG_EMBED_VERSION,
  resolveRagEmbedder,
  type RagEmbedder,
} from './rag-embed.js'
import { withLock } from '../lib/lock.js'

export interface RagChunkSource {
  docId: string
  title: string
  sourcePath: string | null
  chunkIndex: number
  startLine: number
  endLine: number
}

export interface RagChunk {
  id: string
  docId: string
  collection: string
  title: string
  sourcePath: string | null
  chunkIndex: number
  startLine: number
  endLine: number
  text: string
  tokenCount: number
  /** R398: number of real searches that returned this chunk. */
  answeredQueries?: number
  /** R398: true for the one-chunk summary that keeps a file findable. */
  isSummary?: boolean
  /** R398: source path and line span of every part merged into this chunk. */
  sources?: RagChunkSource[]
}

export interface RagEvictionRecord {
  at: string
  reason: 'lowest-value'
  chunkId: string
  docId: string
  collection: string
  sourcePath: string | null
  startLine: number
  endLine: number
  answeredQueries: number
  updatedAt: string
  sectionWeight: number
  replacedBySummaryChunkId?: string
}

export interface RagDocumentRecord {
  id: string
  collection: string
  title: string
  sourcePath: string | null
  tags: string[]
  contentHash: string
  chunkCount: number
  chunkSize?: number
  charCount: number
  createdAt: string
  updatedAt: string
}

export interface RagSearchHit {
  score: number
  docId: string
  collection: string
  title: string
  sourcePath: string | null
  chunkIndex: number
  startLine: number
  endLine: number
  excerpt: string
  tags: string[]
}

export interface RagCollectionSummary {
  name: string
  documentsCount: number
  chunksCount: number
  totalChars: number
  updatedAt: string
}

interface RagIndexFile {
  version: 1
  documents: RagDocumentRecord[]
  chunks: RagChunk[]
  evictionLog?: RagEvictionRecord[]
}

/** R406: one stored vector with the hash of the chunk text it belongs to. */
export interface RagVectorEntry {
  chunkId: string
  textHash: string
  vector: number[]
}

/** R406: vector index stored beside the lexical index. */
export interface RagVectorIndexFile {
  version: number
  model: string
  dimension: number
  algorithm: string
  /** R408: storage encoding, 'float' or 'int8'. */
  quantization?: string
  entries: RagVectorEntry[]
}

/** R406: vector search fusion weights and limits. */
/** Weight of the lexical score in the fused score. */
export const RAG_FUSION_LEXICAL_WEIGHT = 1
/** Weight of the vector cosine similarity for a vector-only hit (R408: 1.0). */
export const RAG_FUSION_VECTOR_WEIGHT = 1.0
/** R408: cosine bonus for lexical hits on ASCII/English queries (keeps lexical order stable). */
export const RAG_FUSION_LEXICAL_COSINE_WEIGHT = 0.2
/** R408: cosine bonus for lexical hits on queries with non-ASCII letters (PL/EN coverage). */
export const RAG_FUSION_BILINGUAL_COSINE_WEIGHT = 1.0
/** R408: cosine lead a near-tie lower lexical hit needs to pass the top lexical hit. */
export const RAG_FUSION_OVERTAKE_COSINE_MARGIN = 0.2
/** R408: a lower lexical hit must be within this fraction of the top lexical score to pass it. */
export const RAG_FUSION_OVERTAKE_RAW_RATIO = 0.05
/** Minimum cosine similarity for a vector-only hit. */
export const RAG_VECTOR_MIN_COSINE = 0.25
/** R408: lexical score scale K in lexical/(lexical+K); 0 disables normalization. */
export const RAG_FUSION_LEXICAL_SCALE = 5
/** Maximum number of vector-only hits considered per query. */
export const RAG_VECTOR_CANDIDATE_LIMIT = 60
// R398: index budget. Both caps come from the document set, not from the
// recall gate. The evaluated document set on main is 471 files / 5464 chunks
// / 5.0 MiB of source text, so the budget is about 1.5x the chunk count and
// about 2.5x the indexed chunk text (overlap makes chunk text larger than
// source text).
/** Maximum number of chunks in one RAG index. */
export const RAG_INDEX_MAX_CHUNKS = 8192
/** Maximum total UTF-8 bytes of all chunk texts in one RAG index. */
export const RAG_INDEX_MAX_BYTES = 16 * 1024 * 1024
/** R406: vector data has its own budget and never evicts text chunks. */
/** Maximum number of vectors stored in one vector index. */
export const RAG_VECTOR_MAX_ENTRIES = RAG_INDEX_MAX_CHUNKS
/** Maximum UTF-8 bytes of all serialized vector entries. */
export const RAG_VECTOR_MAX_BYTES = 12 * 1024 * 1024
/** Vector metadata version stored with the vector index. */
export const RAG_VECTOR_INDEX_VERSION = RAG_EMBED_VERSION
/** Minimum token-set Jaccard overlap for consolidating two chunks. */
export const RAG_CONSOLIDATION_OVERLAP = 0.6
/** Minimum distinct tokens a chunk needs to consolidate by overlap. */
export const RAG_CONSOLIDATION_MIN_TOKENS = 4
/** A term in more chunks than this is too common to identify a duplicate pair. */
export const RAG_CONSOLIDATION_MAX_POSTING = 64
/** Hard cap on candidate pairs, so a large index cannot exhaust the Map limit. */
export const RAG_CONSOLIDATION_MAX_PAIRS = 500_000
/** Extra text kept from the weaker side of a merged pair. */
export const RAG_MERGE_EXTRA_CHARS = 400
/** Maximum characters of one summary chunk. */
export const RAG_SUMMARY_MAX_CHARS = 280
/** Clear reason code when a write cannot fit inside the index budget. */
export const RAG_INDEX_FULL_CODE = 'RAG_INDEX_FULL'

const COLLECTION_RE = /^[a-z0-9][a-z0-9_-]{0,48}$/i

// R359: ranking weights and thresholds. Each is one fixed general number used
// for every query; none keys on a specific text, id, path or tool name.
/** Title (file path) field weight in the BM25F-style term score. */
export const RAG_TITLE_WEIGHT = 1.5
/** Markdown section-heading field weight in the same score. */
export const RAG_HEADING_WEIGHT = 0.3
/** Trigram similarity weight added to the lexical score. */
export const RAG_TRIGRAM_WEIGHT = 3.0
/** Multiplier for each repeated hit from the same file. */
export const RAG_SAME_FILE_PENALTY = 0.72
/** Strength of the short-quoted keyword-list penalty (0 disables it). */
export const RAG_LIST_PENALTY = 0.65
/** Short-quoted token density above which a chunk counts as a keyword list. */
export const RAG_LIST_DENSITY_FLOOR = 0.4
/** Density range over which the list penalty reaches full strength. */
export const RAG_LIST_DENSITY_RANGE = 0.5
/** Minimum final score for a hit to be returned. */
export const RAG_MIN_SCORE = 0.12

/** True when a final score clears the minimum hit threshold. */
export function isRagScoreAccepted(score: number): boolean {
  return Number.isFinite(score) && score > RAG_MIN_SCORE
}

const ALLOWED_TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.mdx',
  '.txt',
  '.yaml',
  '.yml',
  '.toml',
  '.html',
  '.css',
  '.scss',
  '.sql',
  '.sh',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.rb',
  '.php',
  '.c',
  '.h',
  '.cpp',
  '.hpp',
  '.xml',
  '.csv',
  '.graphql',
  '.prisma',
  '.dockerfile',
])

const IGNORED_PATH_SEGMENTS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.agent-env',
  'coverage',
  '.cache',
  '__pycache__',
])

const SENSITIVE_FILE_RE =
  /(?:^|\/)(?:\.env(?:\..+)?|id_rsa.*|id_ed25519.*|.*\.(?:pem|key|p12|pfx|jks|crt|sqlite|db|lock))$/i

export class InvalidRagCollectionError extends Error {
  constructor() {
    super('Invalid RAG collection name. Use the collection identifier from the collection list.')
  }
}

export class RagIndexFullError extends Error {
  readonly code = RAG_INDEX_FULL_CODE
  constructor(chunks: number, bytes: number, maxChunks: number, maxBytes: number) {
    super(
      `${RAG_INDEX_FULL_CODE}: the RAG index cannot fit this write (${chunks} chunks, ${bytes} bytes; budget ${maxChunks} chunks / ${maxBytes} bytes). Remove unneeded documents before adding more.`,
    )
    this.name = 'RagIndexFullError'
  }
}

function normalizeCollection(raw?: string): string {
  const clean = (raw ?? 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
  if (!COLLECTION_RE.test(clean)) throw new InvalidRagCollectionError()
  return clean
}

// Query-side function words live in rag-lexicon.ts.
const QUERY_STOPWORDS = RAG_QUERY_STOPWORDS

function rawTokenParts(text: string): string[] {
  // R332 / T101: index both the whole token and its identifier parts.
  // `STATE_FILE_MAX_BYTES_DEFAULT` contributes state/file/max/bytes/default,
  // `readJsonStateFile` contributes read/json/state/file, and path segments
  // contribute their words. Natural-language queries can then match code,
  // constants, file paths and memory-note keys without exact spelling.
  const camelSplit = text.replace(/([\p{Ll}\p{N}])([\p{Lu}])/gu, '$1 $2').toLowerCase()
  const rawTokens = camelSplit.replace(/[^\p{L}\p{N}_./-]+/gu, ' ').split(/\s+/).filter(Boolean)
  const out: string[] = []
  for (const raw of rawTokens) {
    if (raw.length >= 2) out.push(raw)
    for (const part of raw.split(/[_./-]+/u)) {
      if (part.length >= 2) out.push(part)
    }
  }
  return out
}

function tokenizeQuery(text: string): string[] {
  const out: string[] = []
  for (const raw of rawTokenParts(text)) {
    // Check both sides of translation, before plural normalization turns
    // "does" into "doe" or a Polish question word contributes "what".
    if (QUERY_STOPWORDS.has(raw)) continue
    if (raw === 'jest' && (text.toLowerCase() === raw || /\bJest\b/.test(text))) {
      out.push(raw)
      continue
    }
    const variants = ragQueryTermVariants(raw)
    if (QUERY_STOPWORDS.has(variants[0] ?? raw)) continue
    for (const term of variants) out.push(term)
  }
  return out
}

function tokenize(text: string): string[] {
  return rawTokenParts(text).map(ragIndexTerm)
}

const HEADING_LINE_RE = /^ {0,3}#{1,6}\s+\S/
// Only trim at a heading when the earlier part already fills most of a chunk;
// this keeps the chunk count close to plain packing and avoids tiny chunks.
const SECTION_MIN_RATIO = 0.6

function markdownHeadingText(lines: string[]): string {
  return lines.filter((line) => HEADING_LINE_RE.test(line)).join('\n')
}

// R398: section key, lexical overlap and merge helpers for consolidation,
// eviction and summary chunks.
const RAG_SECTION_HEADING_RE = /^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/

function chunkSectionKey(chunk: RagChunk): string {
  for (const line of chunk.text.split('\n')) {
    const match = RAG_SECTION_HEADING_RE.exec(line)
    if (match) return match[1]!.trim().toLowerCase()
  }
  return ''
}

function chunkSectionWeight(chunk: RagChunk): number {
  return chunkSectionKey(chunk) ? 1 : 0
}

function ragChunkTerms(chunk: RagChunk): Set<string> {
  return new Set(tokenize(chunk.text).filter((term) => term.length >= 2))
}

function ragJaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let shared = 0
  for (const term of a) if (b.has(term)) shared += 1
  return shared / (a.size + b.size - shared)
}

function ragSourceOf(chunk: RagChunk): RagChunkSource {
  return {
    docId: chunk.docId,
    title: chunk.title,
    sourcePath: chunk.sourcePath,
    chunkIndex: chunk.chunkIndex,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
  }
}

function ragChunkSources(chunk: RagChunk): RagChunkSource[] {
  return chunk.sources && chunk.sources.length > 0 ? chunk.sources : [ragSourceOf(chunk)]
}

function sameRagSource(a: RagChunkSource, b: RagChunkSource): boolean {
  return a.docId === b.docId && a.sourcePath === b.sourcePath &&
    a.chunkIndex === b.chunkIndex && a.startLine === b.startLine && a.endLine === b.endLine
}

// Keep the strongest text plus lines from the weaker part that carry terms the
// strongest part does not have. Near-duplicates often differ by one fact or
// identifier; keeping those lines keeps the answer findable after the merge.
function mergedRagText(strongest: RagChunk, other: RagChunk): string {
  const strongTerms = ragChunkTerms(strongest)
  const extra: string[] = []
  let extraChars = 0
  for (const line of other.text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (strongest.text.includes(trimmed)) continue
    const terms = tokenize(trimmed).filter((term) => term.length >= 2)
    if (!terms.some((term) => !strongTerms.has(term))) continue
    if (extraChars + trimmed.length > RAG_MERGE_EXTRA_CHARS) continue
    extra.push(trimmed)
    extraChars += trimmed.length + 1
  }
  return extra.length > 0 ? `${strongest.text}\n${extra.join('\n')}` : strongest.text
}

function tokenCounts(tokens: string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1)
  return counts
}

// R359: share of word tokens that sit inside short quoted literals (at most
// 24 characters). Synonym tables and similar keyword lists have a very high
// share; prose, docs, memory notes and ordinary code have a low share.
function shortQuotedTokenDensity(text: string): number {
  const total = (text.match(/[\p{L}\p{N}_]+/gu) ?? []).length
  if (total === 0) return 0
  let quoted = 0
  for (const match of text.matchAll(/(['"])([^'"\n]{1,24})\1/g)) {
    quoted += (match[2]!.match(/[\p{L}\p{N}_]+/gu) ?? []).length
  }
  return Math.min(1, quoted / total)
}

// Keep the excerpt verbatim. For natural-language questions, center the
// window on the densest group of distinct matching terms, including code
// identifiers. Only the final page of hits needs this work.
function evidenceExcerpt(text: string, query: string, terms: Set<string>): string {
  const size = 700
  if (text.length <= size) return text
  const exact = text.toLowerCase().indexOf(query)
  let start = 0
  if (exact >= 0) {
    start = exact - Math.min(160, Math.max(0, size - query.length))
  } else {
    let best = 0
    const positions = new Map<string, number>()
    for (const word of text.matchAll(/[\p{L}\p{N}_./-]+/gu)) {
      const offset = word.index
      const matches = tokenize(word[0]).filter(term => terms.has(term))
      if (!matches.length) continue
      for (const [term, pos] of positions) if (offset - pos > 480) positions.delete(term)
      for (const term of matches) positions.set(term, offset)
      if (positions.size > best) {
        best = positions.size
        start = Math.min(...positions.values()) - 100
      }
    }
  }
  start = Math.max(0, Math.min(start, text.length - size))
  if (/[\uDC00-\uDFFF]/.test(text[start]!)) start--
  return text.slice(Math.max(start, 0), Math.max(start, 0) + size).replace(/[\uD800-\uDBFF]$/, '')
}

function trigramMapFromNormalized(clean: string): Map<string, number> {
  const map = new Map<string, number>()
  if (clean.length < 3) {
    if (clean) map.set(clean, 1)
    return map
  }
  const capped = clean.slice(0, 3000)
  for (let i = 0; i <= capped.length - 3; i += 1) {
    const tri = capped.slice(i, i + 3)
    map.set(tri, (map.get(tri) ?? 0) + 1)
  }
  return map
}

function normalizeTrigramText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 3000)
}

function trigramMap(text: string): Map<string, number> {
  return trigramMapFromNormalized(normalizeTrigramText(text))
}

function cosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0
  let dot = 0
  let normA = 0
  let normB = 0
  for (const [k, v] of a) {
    normA += v * v
    const bv = b.get(k)
    if (bv) dot += v * bv
  }
  for (const v of b.values()) normB += v * v
  if (normA === 0 || normB === 0) return 0
  return dot / (Math.sqrt(normA) * Math.sqrt(normB))
}

function chunkTextWithLines(
  text: string,
  maxChars = 1100,
  overlapLines = 3,
): Array<{
  text: string
  startLine: number
  endLine: number
  tokenCount: number
}> {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const chunks: Array<{
    text: string
    startLine: number
    endLine: number
    tokenCount: number
  }> = []
  let i = 0

  while (i < lines.length) {
    const longLine = lines[i]!
    if (longLine.length > maxChars) {
      // Keep original line references and never split a UTF-16 surrogate pair.
      for (let offset = 0; offset < longLine.length;) {
        let end = Math.min(offset + maxChars, longLine.length)
        if (end < longLine.length && /[\uD800-\uDBFF]/.test(longLine[end - 1]!)) end--
        const part = longLine.slice(offset, end)
        if (part.trim()) chunks.push({ text: part, startLine: i + 1, endLine: i + 1, tokenCount: Math.ceil(part.length / 4) })
        offset = end
      }
      i++
      continue
    }
    let charCount = 0
    const startIdx = i
    const buf: string[] = []
    // R359: index of the last markdown heading that starts a later section in
    // this buffer. When the buffer would overflow, a trim at that boundary
    // keeps the next section intact instead of cutting it in the middle.
    let lastHeadingIndex = -1
    let trimmedAtHeading = false

    while (i < lines.length) {
      const line = lines[i]!
      if (buf.length > 0 && charCount + line.length > maxChars) {
        if (lastHeadingIndex > 0) {
          const prefixChars = buf.slice(0, lastHeadingIndex).join('\n').length
          if (prefixChars >= maxChars * SECTION_MIN_RATIO) {
            trimmedAtHeading = true
            break
          }
        }
        break
      }
      buf.push(line)
      if (buf.length > 1 && HEADING_LINE_RE.test(line)) lastHeadingIndex = buf.length - 1
      charCount += line.length + 1
      i += 1
    }

    if (trimmedAtHeading) {
      const keep = buf.slice(0, lastHeadingIndex)
      const first = keep.findIndex(line => line.trim().length > 0)
      if (first >= 0) {
        let last = keep.length - 1
        while (last > first && !keep[last]!.trim()) last--
        const joinedPrefix = keep.slice(first, last + 1).join('\n').trim()
        chunks.push({
          text: joinedPrefix,
          startLine: startIdx + first + 1,
          endLine: startIdx + last + 1,
          tokenCount: Math.max(1, Math.ceil(joinedPrefix.length / 4)),
        })
      }
      i = startIdx + keep.length
      continue
    }

    const first = buf.findIndex(line => line.trim().length > 0)
    if (first >= 0) {
      let last = buf.length - 1
      while (last > first && !buf[last]!.trim()) last--
      const joined = buf.slice(first, last + 1).join('\n').trim()
      chunks.push({
        text: joined,
        startLine: startIdx + first + 1,
        endLine: startIdx + last + 1,
        tokenCount: Math.max(1, Math.ceil(joined.length / 4)),
      })
    }

    if (i >= lines.length) break
    // Only overlap when the next chunk can include at least one new line.
    // Overlap never crosses a markdown heading: start at the heading instead.
    let nextStart = i
    let size = lines[i]!.length
    while (nextStart > startIdx + 1 && i - nextStart < overlapLines) {
      size += lines[nextStart - 1]!.length + 1
      if (size > maxChars) break
      nextStart--
    }
    if (HEADING_LINE_RE.test(lines[i]!) || HEADING_LINE_RE.test(lines[nextStart]!)) {
      nextStart = i
    } else {
      for (let j = nextStart + 1; j < i; j += 1) {
        if (HEADING_LINE_RE.test(lines[j]!)) {
          nextStart = j
          break
        }
      }
    }
    i = nextStart
  }

  return chunks
}

const CONVERTIBLE_DOC_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.xlsx',
  '.pptx',
  '.odt',
  '.ods',
  '.odp',
  '.epub',
  '.eml',
  '.ics',
])
const RAG_MAX_DOC_FILE_BYTES = 4 * 1024 * 1024

function isIndexableRelativePath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/')
  const parts = normalized.split('/')
  if (parts.some((p) => IGNORED_PATH_SEGMENTS.has(p))) return false
  if (SENSITIVE_FILE_RE.test(normalized)) return false
  const base = parts[parts.length - 1] ?? ''
  if (base === 'Dockerfile' || base === 'Makefile' || base === 'README') return true
  const ext = extname(base).toLowerCase()
  return ALLOWED_TEXT_EXTENSIONS.has(ext) || CONVERTIBLE_DOC_EXTENSIONS.has(ext)
}

function isRagIndexFile(value: unknown): boolean {
  const v = value as Partial<RagIndexFile> | null
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  return Array.isArray(v.documents) && Array.isArray(v.chunks)
}

interface RagSearchCache {
  data: RagIndexFile
  docById: Map<string, RagDocumentRecord>
  bodyTerms: Array<{ length: number; frequencies: Map<string, number> }>
  titleTerms: Array<{ length: number; frequencies: Map<string, number> }>
  headingTerms: Array<{ length: number; frequencies: Map<string, number> }>
  listDensity: number[]
  embedder: RagEmbedder | null
  lowerText: string[]
  titleLower: string[]
  trigramText: string[]
  chunkVectors: Float32Array | null
  chunkVectorNorms: Float32Array | null
  chunkVectorPresent: Uint8Array | null
  vectorDimension: number
}

export const RAG_INGEST_BATCH_SIZE = 64

export type RagIngestInput = {
  collection?: string
  title: string
  content: string
  sourcePath?: string | null
  tags?: string[]
  chunkSize?: number
}

type RagIngestResult = { document: RagDocumentRecord; replaced: boolean; chunksAdded: number }

export interface RagStoreOptions {
  maxChunks?: number
  maxBytes?: number
  /** R406: explicit embedder for tests; undefined uses the config/env choice. */
  embedder?: RagEmbedder | null
  vectorMaxEntries?: number
  vectorMaxBytes?: number
  /** R408: test/dev override of the fusion weights; production uses constants. */
  fusionVectorWeight?: number
  fusionLexicalCosineWeight?: number
  fusionBilingualCosineWeight?: number
  fusionLexicalScale?: number
  vectorMinCosine?: number
}

/** R408: rebuild state reported by vectorStatus(). */
export type RagVectorRebuildState = 'empty' | 'missing' | 'needs-rebuild' | 'in-progress' | 'current'

/** R408: read-only visibility report for the vector side of memory search. */
export interface RagVectorStatus {
  searchMode: 'hybrid' | 'lexical'
  embedder: {
    name: string
    model: string
    algorithm: string
    dimension: number
    quantization: string
    profile: string | null
  } | null
  vectors: {
    file: string
    exists: boolean
    fileBytes: number
    count: number
    usableCount: number
    bytes: number
    maxEntries: number
    maxBytes: number
    indexChunks: number
    pendingChunks: number
    rebuildState: RagVectorRebuildState
    header: {
      version: number
      model: string
      dimension: number
      algorithm: string
      quantization: string
    } | null
  }
  lexical: { file: string; fileBytes: number; chunks: number }
}

export class RagStore {
  private readonly lockDir: string
  private readonly maxChunks: number
  private readonly maxBytes: number
  private readonly vectorFilePath: string
  private readonly ftsSidecar: RagFtsSidecar
  private readonly vectorMaxEntries: number
  private readonly vectorMaxBytes: number
  private readonly fusionVectorWeight: number
  private readonly fusionLexicalCosineWeight: number
  private readonly fusionBilingualCosineWeight: number
  private readonly fusionLexicalScale: number
  private readonly vectorMinCosine: number
  private readonly embedderOption: RagEmbedder | null | undefined
  private embedderPromise: Promise<RagEmbedder | null> | null = null
  private readonly pendingHits = new Map<string, number>()
  private searchCache: { stamp: string; ready: Promise<RagSearchCache> } | null = null

  constructor(
    private readonly filePath: string,
    private readonly config: Config,
    options?: RagStoreOptions,
  ) {
    this.lockDir = join(dirname(filePath), '.locks')
    const envMaxChunks = Number.parseInt(process.env.AGENT_ENV_RAG_MAX_CHUNKS?.trim() ?? '', 10)
    const envMaxBytes = Number.parseInt(process.env.AGENT_ENV_RAG_MAX_BYTES?.trim() ?? '', 10)
    this.maxChunks =
      options?.maxChunks ??
      (Number.isFinite(envMaxChunks)
        ? Math.min(100_000, Math.max(100, envMaxChunks))
        : RAG_INDEX_MAX_CHUNKS)
    this.maxBytes =
      options?.maxBytes ??
      (Number.isFinite(envMaxBytes)
        ? Math.min(256 * 1024 * 1024, Math.max(1024 * 1024, envMaxBytes))
        : RAG_INDEX_MAX_BYTES)
    this.vectorFilePath = `${filePath}.vectors.json`
    this.ftsSidecar = new RagFtsSidecar(`${filePath}.fts.sqlite`)
    this.vectorMaxEntries = options?.vectorMaxEntries ?? RAG_VECTOR_MAX_ENTRIES
    this.vectorMaxBytes = options?.vectorMaxBytes ?? RAG_VECTOR_MAX_BYTES
    this.fusionVectorWeight = options?.fusionVectorWeight ?? RAG_FUSION_VECTOR_WEIGHT
    this.fusionLexicalCosineWeight = options?.fusionLexicalCosineWeight ?? RAG_FUSION_LEXICAL_COSINE_WEIGHT
    this.fusionBilingualCosineWeight = options?.fusionBilingualCosineWeight ?? RAG_FUSION_BILINGUAL_COSINE_WEIGHT
    this.fusionLexicalScale = options?.fusionLexicalScale ?? RAG_FUSION_LEXICAL_SCALE
    this.vectorMinCosine = options?.vectorMinCosine ?? RAG_VECTOR_MIN_COSINE
    this.embedderOption = options?.embedder
  }

  /** R406: path of the vector index file beside the lexical index. */
  get vectorIndexFile(): string {
    return this.vectorFilePath
  }

  /** Path of the optional SQLite FTS5 sidecar index beside the lexical index. */
  get ftsIndexFile(): string {
    return this.ftsSidecar.filePath
  }

  /** Stats for the optional SQLite FTS5 sidecar index. */
  ftsStats(): RagFtsStats {
    return this.ftsSidecar.stats()
  }

  /** Rebuild the SQLite FTS5 sidecar from the current lexical index. */
  async rebuildFtsIndex(): Promise<boolean> {
    const data = await this.readFile()
    return this.ftsSidecar.syncChunks(data.chunks)
  }

  /** Direct FTS5 query (diacritic-insensitive BM25). Returns null if unavailable. */
  async queryFts(query: string, collection?: string | null, limit = 50): Promise<string[] | null> {
    const terms = tokenizeQuery(query)
    if (terms.length === 0) return []
    const data = await this.readFile()
    const sig = computeChunksSignature(data.chunks)
    let ids = this.ftsSidecar.queryCandidateIds(terms, collection ?? null, limit, sig)
    if (ids === null) {
      if (this.ftsSidecar.syncChunks(data.chunks, true)) {
        ids = this.ftsSidecar.queryCandidateIds(terms, collection ?? null, limit, sig)
      }
    }
    return ids
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const read = await readJsonStateFile(this.filePath, { store: 'rag', validate: isRagIndexFile })
    if (read.ok && read.missing) {
      await this.writeFile({ version: 1, documents: [], chunks: [] })
    }
    await this.ensureVectorIndex()
  }

  private async resolveEmbedder(): Promise<RagEmbedder | null> {
    if (this.embedderOption !== undefined) return this.embedderOption
    if (!this.embedderPromise) {
      this.embedderPromise = resolveRagEmbedder(this.config).catch(() => null)
    }
    return this.embedderPromise
  }

  private chunkTextHash(text: string): string {
    return createHash('sha256').update(text).digest('hex').slice(0, 16)
  }

  private async readVectorFile(): Promise<RagVectorIndexFile | null> {
    const read = await readJsonStateFile(this.vectorFilePath, {
      store: 'rag-vectors',
      validate: (value) => {
        const v = value as Partial<RagVectorIndexFile> | null
        return Boolean(v) && typeof v === 'object' && !Array.isArray(v) && Array.isArray(v!.entries)
      },
    })
    if (!read.ok || read.missing) return null
    const parsed = read.value as RagVectorIndexFile
    return {
      version: typeof parsed.version === 'number' ? parsed.version : 0,
      model: typeof parsed.model === 'string' ? parsed.model : '',
      dimension: typeof parsed.dimension === 'number' ? parsed.dimension : 0,
      algorithm: typeof parsed.algorithm === 'string' ? parsed.algorithm : '',
      quantization: typeof parsed.quantization === 'string' ? parsed.quantization : 'float',
      entries: parsed.entries.filter(
        (entry): entry is RagVectorEntry =>
          Boolean(entry) && typeof entry.chunkId === 'string' && Array.isArray(entry.vector),
      ),
    }
  }

  private async writeVectorFile(file: RagVectorIndexFile): Promise<void> {
    const entries = [...file.entries].sort((a, b) => a.chunkId.localeCompare(b.chunkId))
    await ensureDir(dirname(this.vectorFilePath))
    await writeFileAtomic(
      this.vectorFilePath,
      `${JSON.stringify({ ...file, entries }, null, 0)}\n`,
    )
    this.searchCache = null
  }

  private vectorEntryBytes(entry: RagVectorEntry): number {
    return Buffer.byteLength(JSON.stringify(entry), 'utf8')
  }

  private compareChunkValue(
    a: { chunk: RagChunk; docUpdatedAt: string },
    b: { chunk: RagChunk; docUpdatedAt: string },
  ): number {
    const aAnswered = (a.chunk.answeredQueries ?? 0) > 0 ? 1 : 0
    const bAnswered = (b.chunk.answeredQueries ?? 0) > 0 ? 1 : 0
    return (aAnswered - bAnswered) ||
      a.docUpdatedAt.localeCompare(b.docUpdatedAt) ||
      (chunkSectionWeight(a.chunk) - chunkSectionWeight(b.chunk)) ||
      (a.chunk.sourcePath ?? a.chunk.title).localeCompare(b.chunk.sourcePath ?? b.chunk.title) ||
      (a.chunk.chunkIndex - b.chunk.chunkIndex) ||
      a.chunk.id.localeCompare(b.chunk.id)
  }

  private enforceVectorBudget(file: RagVectorIndexFile, data: RagIndexFile): void {
    const chunkById = new Map(data.chunks.map((chunk) => [chunk.id, chunk]))
    const docAt = new Map(data.documents.map((doc) => [doc.id, doc.updatedAt]))
    const known = file.entries.filter((entry) => chunkById.has(entry.chunkId))
    let bytes = known.reduce((sum, entry) => sum + this.vectorEntryBytes(entry), 0)
    const removable = [...known].sort((a, b) => {
      const ca = chunkById.get(a.chunkId)!
      const cb = chunkById.get(b.chunkId)!
      return this.compareChunkValue(
        { chunk: ca, docUpdatedAt: docAt.get(ca.docId) ?? '' },
        { chunk: cb, docUpdatedAt: docAt.get(cb.docId) ?? '' },
      )
    })
    while (removable.length > 0 && (removable.length > this.vectorMaxEntries || bytes > this.vectorMaxBytes)) {
      const victim = removable.shift()!
      bytes -= this.vectorEntryBytes(victim)
    }
    const keep = new Set(removable.map((entry) => entry.chunkId))
    file.entries = known.filter((entry) => keep.has(entry.chunkId))
  }

  private roundVector(vector: number[]): number[] {
    return vector.map((value) => Number((Number.isFinite(value) ? value : 0).toFixed(6)))
  }

  /** R408: signed int8 scalar quantization, scale 127. */
  private quantizeVector(vector: number[]): number[] {
    return vector.map((value) => {
      const finite = Number.isFinite(value) ? value : 0
      return Math.max(-127, Math.min(127, Math.round(finite * 127)))
    })
  }

  /** R406: align the vector index with the current chunks. Runs on writes, never on search. */
  private async syncVectors(data: RagIndexFile): Promise<void> {
    const embedder = await this.resolveEmbedder()
    if (!embedder) return
    if (embedder.dimension <= 0) {
      // Remote embedder without a configured dimension: learn it from a probe.
      try {
        await embedder.embed(['dimension probe'])
      } catch {
        return
      }
      if (embedder.dimension <= 0) return
    }
    const existing = await this.readVectorFile()
    const quantization = embedder.quantization ?? 'float'
    const matchesHeader = Boolean(existing) &&
      existing!.version === RAG_VECTOR_INDEX_VERSION &&
      existing!.model === embedder.model &&
      existing!.dimension === embedder.dimension &&
      existing!.algorithm === embedder.algorithm &&
      (existing!.quantization ?? 'float') === quantization
    const chunkById = new Map(data.chunks.map((chunk) => [chunk.id, chunk]))
    const hashById = new Map<string, string>()
    const hashOf = (chunk: RagChunk): string => {
      const known = hashById.get(chunk.id)
      if (known !== undefined) return known
      const hash = this.chunkTextHash(chunk.text)
      hashById.set(chunk.id, hash)
      return hash
    }
    let entries: RagVectorEntry[] = matchesHeader
      ? existing!.entries.filter((entry) => {
          const chunk = chunkById.get(entry.chunkId)
          return Boolean(chunk) && entry.textHash === hashOf(chunk!)
        })
      : []
    const have = new Set(entries.map((entry) => entry.chunkId))
    const missing = data.chunks.filter((chunk) => !have.has(chunk.id))
    const header: RagVectorIndexFile = {
      version: RAG_VECTOR_INDEX_VERSION,
      model: embedder.model,
      dimension: embedder.dimension,
      algorithm: embedder.algorithm,
      quantization,
      entries,
    }
    const existingCount = existing?.entries.length ?? -1
    let dirty = !existing || !matchesHeader || missing.length > 0 ||
      entries.length !== existingCount
    if (!existing && data.chunks.length === 0) dirty = false
    if (!dirty) return
    // Rebuild or incremental update in batches. Saving after each batch keeps
    // a rebuild resumable: the saved header and entries are valid progress.
    for (let start = 0; start < missing.length; start += RAG_EMBED_BATCH) {
      const batch = missing.slice(start, start + RAG_EMBED_BATCH)
      let vectors: number[][]
      try {
        vectors = await embedder.embed(batch.map((chunk) => `${chunk.title}\n${chunk.text}`))
      } catch {
        // Embedding failure keeps the lexical index usable; stop vector work.
        break
      }
      if (vectors.length !== batch.length) break
      for (let i = 0; i < batch.length; i += 1) {
        const chunk = batch[i]!
        const vector = vectors[i]!
        if (!Array.isArray(vector) || vector.length !== embedder.dimension) break
        entries.push({
          chunkId: chunk.id,
          textHash: hashOf(chunk),
          vector: quantization === 'int8'
            ? this.quantizeVector(vector)
            : this.roundVector(vector),
        })
      }
      header.entries = entries
      header.dimension = embedder.dimension
      this.enforceVectorBudget(header, data)
      entries = header.entries
      await this.writeVectorFile(header)
    }
    header.entries = entries
    header.dimension = embedder.dimension
    this.enforceVectorBudget(header, data)
    await this.writeVectorFile(header)
  }

  /** R406: rebuild/refresh the vector index on startup or after a model change. */
  async ensureVectorIndex(): Promise<void> {
    await withLock(this.lockDir, 'rag-index', async () => {
      const data = await this.readFile()
      await this.syncVectors(data)
    })
  }

  private async readFile(): Promise<RagIndexFile> {
    const read = await readJsonStateFile(this.filePath, { store: 'rag', validate: isRagIndexFile })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, documents: [], chunks: [] }
    const parsed = read.value as RagIndexFile
    return {
      version: 1,
      documents: Array.isArray(parsed.documents) ? parsed.documents : [],
      chunks: Array.isArray(parsed.chunks) ? parsed.chunks : [],
      ...(Array.isArray(parsed.evictionLog) ? { evictionLog: parsed.evictionLog } : {}),
    }
  }

  private async writeFile(data: RagIndexFile): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify(data, null, 2)}\n`)
    this.searchCache = null
  }

  private async fileStamp(): Promise<string> {
    // Atomic replacements can preserve size and mtime across workers.
    const info = await stat(this.filePath, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    return info ? `${info.dev}:${info.ino}:${info.ctimeNs}:${info.mtimeNs}:${info.size}` : 'missing'
  }

  private async readSearchCache(): Promise<RagSearchCache> {
    const stamp = await this.fileStamp()
    if (this.searchCache?.stamp === stamp) return this.searchCache.ready
    // Share only the index build, never query results. A newer file or a
    // local write can replace this entry while the read is still pending.
    const entry = { stamp, ready: this.buildSearchCache() }
    this.searchCache = entry
    try {
      return await entry.ready
    } catch (error) {
      if (this.searchCache === entry) this.searchCache = null
      throw error
    }
  }

  private async buildSearchCache(): Promise<RagSearchCache> {
    const data = await this.readFile()
    // Reuse term strings across chunks without retaining a global vocabulary.
    const vocabulary = new Map<string, string>()
    const intern = (term: string) => {
      const known = vocabulary.get(term)
      if (known !== undefined) return known
      vocabulary.set(term, term)
      return term
    }
    const buildTerms = (chunk: RagChunk, tokens: string[]) => {
      const frequencies = new Map<string, number>()
      for (const token of tokens) frequencies.set(intern(token), (frequencies.get(token) ?? 0) + 1)
      return { length: tokens.length, frequencies }
    }
    const embedder = await this.resolveEmbedder()
    let chunkVectors: Float32Array | null = null
    let chunkVectorNorms: Float32Array | null = null
    let chunkVectorPresent: Uint8Array | null = null
    let vectorDimension = 0
    if (embedder && embedder.dimension > 0 && data.chunks.length > 0) {
      const vectorFile = await this.readVectorFile().catch(() => null)
      if (vectorFile &&
          vectorFile.version === RAG_VECTOR_INDEX_VERSION &&
          vectorFile.model === embedder.model &&
          vectorFile.dimension === embedder.dimension &&
          vectorFile.algorithm === embedder.algorithm &&
          (vectorFile.quantization ?? 'float') === (embedder.quantization ?? 'float')) {
        const dim = embedder.dimension
        const entryById = new Map(vectorFile.entries.map((entry) => [entry.chunkId, entry]))
        // One contiguous Float32Array keeps the per-query vector scan cheap.
        const packed = new Float32Array(data.chunks.length * dim)
        const norms = new Float32Array(data.chunks.length)
        const present = new Uint8Array(data.chunks.length)
        let usable = 0
        for (let i = 0; i < data.chunks.length; i += 1) {
          const chunk = data.chunks[i]!
          const entry = entryById.get(chunk.id)
          if (!entry || entry.vector.length !== dim) continue
          if (entry.textHash && entry.textHash !== this.chunkTextHash(chunk.text)) continue
          const base = i * dim
          let norm = 0
          for (let d = 0; d < dim; d += 1) {
            const value = entry.vector[d]!
            packed[base + d] = value
            norm += value * value
          }
          if (norm <= 0) continue
          norms[i] = Math.sqrt(norm)
          present[i] = 1
          usable += 1
        }
        if (usable > 0) {
          chunkVectors = packed
          chunkVectorNorms = norms
          chunkVectorPresent = present
          vectorDimension = dim
        }
      }
    }
    return {
      data,
      docById: new Map(data.documents.map((d) => [d.id, d])),
      bodyTerms: data.chunks.map(chunk => buildTerms(chunk, tokenize(chunk.text))),
      titleTerms: data.chunks.map(chunk => buildTerms(chunk, tokenize(chunk.title))),
      headingTerms: data.chunks.map(chunk => buildTerms(chunk, tokenize(markdownHeadingText(chunk.text.split('\n'))))),
      listDensity: data.chunks.map(chunk => shortQuotedTokenDensity(chunk.text)),
      lowerText: data.chunks.map(chunk => chunk.text.toLowerCase()),
      titleLower: data.chunks.map(chunk => chunk.title.toLowerCase()),
      trigramText: data.chunks.map(chunk => normalizeTrigramText(`${chunk.title}\n${chunk.text}`)),
      embedder,
      chunkVectors,
      chunkVectorNorms,
      chunkVectorPresent,
      vectorDimension,
    }
  }

  private ragIndexBytes(chunks: RagChunk[]): number {
    let total = 0
    for (const chunk of chunks) total += Buffer.byteLength(chunk.text, 'utf8')
    return total
  }

  private applyPendingHits(data: RagIndexFile): Map<string, number> {
    const applied = new Map(this.pendingHits)
    if (applied.size === 0) return applied
    for (const chunk of data.chunks) {
      const hits = applied.get(chunk.id)
      if (hits) chunk.answeredQueries = (chunk.answeredQueries ?? 0) + hits
    }
    return applied
  }

  private clearAppliedHits(applied: Map<string, number>): void {
    for (const [id, count] of applied) {
      const left = (this.pendingHits.get(id) ?? 0) - count
      if (left > 0) this.pendingHits.set(id, left)
      else this.pendingHits.delete(id)
    }
  }

  private buildSummaryChunk(doc: RagDocumentRecord, source: RagChunk | null): RagChunk {
    const heading = source ? chunkSectionKey(source) : ''
    const body = source ? source.text.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
    const text = [doc.title, heading, body].filter(Boolean).join('. ').slice(0, RAG_SUMMARY_MAX_CHARS)
    const sources = source ? ragChunkSources(source) : []
    return {
      id: `${doc.id}_summary`,
      docId: doc.id,
      collection: doc.collection,
      title: doc.title,
      sourcePath: doc.sourcePath,
      chunkIndex: 0,
      startLine: 1,
      endLine: 1,
      text,
      tokenCount: Math.max(1, Math.ceil(text.length / 4)),
      isSummary: true,
      answeredQueries: 0,
      ...(sources.length > 0 ? { sources } : {}),
    }
  }

  private findConsolidationPair(data: RagIndexFile): [number, number] | null {
    const items: Array<{ index: number; chunk: RagChunk; terms: Set<string>; section: string; fileKey: string }> = []
    for (let index = 0; index < data.chunks.length; index += 1) {
      const chunk = data.chunks[index]!
      if (chunk.isSummary) continue
      items.push({
        index,
        chunk,
        terms: ragChunkTerms(chunk),
        section: chunkSectionKey(chunk),
        fileKey: `${chunk.collection}\u0000${chunk.docId}`,
      })
    }
    let best: { a: number; b: number; score: number } | null = null
    const consider = (a: number, b: number, sameSection: boolean) => {
      if (a === b) return
      const left = items[a]!
      const right = items[b]!
      if (left.chunk.collection !== right.chunk.collection) return
      const overlap = ragJaccard(left.terms, right.terms)
      if (!sameSection) {
        if (left.terms.size < RAG_CONSOLIDATION_MIN_TOKENS || right.terms.size < RAG_CONSOLIDATION_MIN_TOKENS) return
        if (overlap < RAG_CONSOLIDATION_OVERLAP) return
      }
      const score = sameSection ? 1 + overlap : overlap
      const lo = Math.min(left.index, right.index)
      const hi = Math.max(left.index, right.index)
      if (!best || score > best.score || (score === best.score && (lo < best.a || (lo === best.a && hi < best.b)))) {
        best = { a: lo, b: hi, score }
      }
    }
    const bySection = new Map<string, number[]>()
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!
      if (!item.section) continue
      const key = `${item.fileKey}\u0000${item.section}`
      const list = bySection.get(key)
      if (list) list.push(i)
      else bySection.set(key, [i])
    }
    for (const list of bySection.values()) {
      if (list.length < 2) continue
      for (let x = 0; x < list.length; x += 1) {
        for (let y = x + 1; y < list.length; y += 1) consider(list[x]!, list[y]!, true)
      }
    }
    const postings = new Map<string, number[]>()
    for (let i = 0; i < items.length; i += 1) {
      for (const term of items[i]!.terms) {
        const list = postings.get(term)
        if (!list) postings.set(term, [i])
        else if (list.length < RAG_CONSOLIDATION_MAX_POSTING) list.push(i)
      }
    }
    const shared = new Map<string, number>()
    scanPairs: for (const list of postings.values()) {
      if (list.length < 2) continue
      for (let x = 0; x < list.length; x += 1) {
        for (let y = x + 1; y < list.length; y += 1) {
          const key = `${list[x]!}:${list[y]!}`
          shared.set(key, (shared.get(key) ?? 0) + 1)
          if (shared.size >= RAG_CONSOLIDATION_MAX_PAIRS) break scanPairs
        }
      }
    }
    for (const [key, count] of shared) {
      const [a, b] = key.split(':').map(Number) as [number, number]
      const left = items[a]!
      const right = items[b]!
      if (left.terms.size < RAG_CONSOLIDATION_MIN_TOKENS || right.terms.size < RAG_CONSOLIDATION_MIN_TOKENS) continue
      const union = left.terms.size + right.terms.size - count
      if (union <= 0) continue
      if (count / union < RAG_CONSOLIDATION_OVERLAP) continue
      consider(a, b, false)
    }
    if (!best) return null
    const chosen = best as { a: number; b: number; score: number }
    return [items[chosen.a]!.index, items[chosen.b]!.index]
  }

  private mergeChunkPair(data: RagIndexFile, aIndex: number, bIndex: number, updatedAt: Map<string, string>): void {
    const a = data.chunks[aIndex]!
    const b = data.chunks[bIndex]!
    const aAt = updatedAt.get(a.docId) ?? ''
    const bAt = updatedAt.get(b.docId) ?? ''
    const aTerms = ragChunkTerms(a).size
    const bTerms = ragChunkTerms(b).size
    const aStronger = aTerms !== bTerms
      ? aTerms > bTerms
      : a.tokenCount !== b.tokenCount
        ? a.tokenCount > b.tokenCount
        : aAt > bAt || (aAt === bAt && a.id <= b.id)
    const strongest = aStronger ? a : b
    const other = aStronger ? b : a
    // Chunk positions are comparable only within one document. For equally
    // recent documents cite the source that supplied the main text.
    const primary = aAt !== bAt
      ? (aAt > bAt ? a : b)
      : a.docId === b.docId && a.chunkIndex !== b.chunkIndex
        ? (a.chunkIndex < b.chunkIndex ? a : b)
        : strongest
    const sources: RagChunkSource[] = []
    for (const source of [...ragChunkSources(a), ...ragChunkSources(b)]) {
      if (!sources.some((known) => sameRagSource(known, source))) sources.push(source)
    }
    const text = mergedRagText(strongest, other)
    const merged: RagChunk = {
      ...primary,
      text,
      tokenCount: Math.max(1, Math.ceil(text.length / 4)),
      answeredQueries: (a.answeredQueries ?? 0) + (b.answeredQueries ?? 0),
      sources,
    }
    delete merged.isSummary
    const lo = Math.min(aIndex, bIndex)
    const hi = Math.max(aIndex, bIndex)
    data.chunks[lo] = merged
    data.chunks.splice(hi, 1)
  }

  private enforceRagBudget(data: RagIndexFile, now: string): void {
    const evictionLog = data.evictionLog ?? (data.evictionLog = [])
    const over = () => data.chunks.length > this.maxChunks || this.ragIndexBytes(data.chunks) > this.maxBytes
    const updatedAt = () => new Map(data.documents.map((doc) => [doc.id, doc.updatedAt]))
    // 1. Consolidate near-duplicates until the write fits or no pair remains.
    while (over()) {
      const pair = this.findConsolidationPair(data)
      if (!pair) break
      this.mergeChunkPair(data, pair[0], pair[1], updatedAt())
    }
    // 2. Never lose a whole file: a document with no chunks of its own is
    // still represented when it is a merged source; otherwise it gets a
    // summary chunk.
    const represented = new Set<string>()
    for (const chunk of data.chunks) {
      represented.add(chunk.docId)
      for (const source of chunk.sources ?? []) represented.add(source.docId)
    }
    for (const doc of data.documents) {
      if (!represented.has(doc.id)) data.chunks.push(this.buildSummaryChunk(doc, null))
    }
    // 3. Evict the lowest-value chunks and record every drop.
    while (over()) {
      const docById = new Map(data.documents.map((doc) => [doc.id, doc]))
      const counts = new Map<string, number>()
      for (const chunk of data.chunks) counts.set(chunk.docId, (counts.get(chunk.docId) ?? 0) + 1)
      const candidate = data.chunks
        .filter((chunk) => {
          if (chunk.isSummary) return false
          const count = counts.get(chunk.docId) ?? 0
          if (count <= 1) {
            if (data.chunks.length > this.maxChunks) return false
            const doc = docById.get(chunk.docId)
            if (!doc) return true
            const summaryBytes = Buffer.byteLength(this.buildSummaryChunk(doc, chunk).text, 'utf8')
            return summaryBytes < Buffer.byteLength(chunk.text, 'utf8')
          }
          return true
        })
        .sort((a, b) => {
          const aDocAt = docById.get(a.docId)?.updatedAt ?? ''
          const bDocAt = docById.get(b.docId)?.updatedAt ?? ''
          const aAnswered = (a.answeredQueries ?? 0) > 0 ? 1 : 0
          const bAnswered = (b.answeredQueries ?? 0) > 0 ? 1 : 0
          return (aAnswered - bAnswered) ||
            aDocAt.localeCompare(bDocAt) ||
            (chunkSectionWeight(a) - chunkSectionWeight(b)) ||
            (a.sourcePath ?? a.title).localeCompare(b.sourcePath ?? b.title) ||
            (a.chunkIndex - b.chunkIndex) ||
            a.id.localeCompare(b.id)
        })
      const victim = candidate[0]
      if (!victim) break
      const victimIndex = data.chunks.indexOf(victim)
      if (victimIndex < 0) break
      data.chunks.splice(victimIndex, 1)
      const doc = docById.get(victim.docId)
      let replacedBySummaryChunkId: string | undefined
      if (doc && !data.chunks.some((chunk) => chunk.docId === doc.id)) {
        const summary = this.buildSummaryChunk(doc, victim)
        data.chunks.push(summary)
        replacedBySummaryChunkId = summary.id
      }
      evictionLog.push({
        at: now,
        reason: 'lowest-value',
        chunkId: victim.id,
        docId: victim.docId,
        collection: victim.collection,
        sourcePath: victim.sourcePath,
        startLine: victim.startLine,
        endLine: victim.endLine,
        answeredQueries: victim.answeredQueries ?? 0,
        updatedAt: doc?.updatedAt ?? '',
        sectionWeight: chunkSectionWeight(victim),
        ...(replacedBySummaryChunkId ? { replacedBySummaryChunkId } : {}),
      })
    }
    if (over()) {
      throw new RagIndexFullError(data.chunks.length, this.ragIndexBytes(data.chunks), this.maxChunks, this.maxBytes)
    }
    const counts = new Map<string, number>()
    for (const chunk of data.chunks) counts.set(chunk.docId, (counts.get(chunk.docId) ?? 0) + 1)
    for (const doc of data.documents) doc.chunkCount = counts.get(doc.id) ?? 0
  }

  async listCollections(): Promise<{
    collections: RagCollectionSummary[]
    documents: RagDocumentRecord[]
    totalChunks: number
  }> {
    const data = await this.readFile()
    const byCol = new Map<string, RagCollectionSummary>()
    for (const doc of data.documents) {
      const existing = byCol.get(doc.collection)
      if (!existing) {
        byCol.set(doc.collection, {
          name: doc.collection,
          documentsCount: 1,
          chunksCount: doc.chunkCount,
          totalChars: doc.charCount,
          updatedAt: doc.updatedAt,
        })
      } else {
        existing.documentsCount += 1
        existing.chunksCount += doc.chunkCount
        existing.totalChars += doc.charCount
        if (doc.updatedAt > existing.updatedAt) existing.updatedAt = doc.updatedAt
      }
    }
    const collections = [...byCol.values()].sort((a, b) => a.name.localeCompare(b.name))
    const documents = [...data.documents].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return { collections, documents, totalChunks: data.chunks.length }
  }

  async ingestText(input: RagIngestInput): Promise<RagIngestResult> {
    return (await this.commitTexts([input], false))[0]!
  }

  /** For offline index builds. Reject the entire batch instead of evicting earlier chunks. */
  async ingestTextBatch(inputs: readonly RagIngestInput[]): Promise<RagIngestResult[]> {
    if (!inputs.length) return []
    if (inputs.length > RAG_INGEST_BATCH_SIZE) throw new RangeError(`A RAG batch accepts at most ${RAG_INGEST_BATCH_SIZE} documents.`)
    return this.commitTexts(inputs, true)
  }

  private async commitTexts(inputs: readonly RagIngestInput[], requireFullCorpus: boolean): Promise<RagIngestResult[]> {
    return withLock(this.lockDir, 'rag-index', async () => {
      const data = await this.readFile()
      const appliedHits = this.applyPendingHits(data)
      const results = inputs.map((input) => this.applyText(data, input))
      if (results.every((result) => !result.replaced && result.chunksAdded === 0)) return results
      if (requireFullCorpus) {
        const bytes = this.ragIndexBytes(data.chunks)
        if (data.chunks.length > this.maxChunks || bytes > this.maxBytes) {
          throw new RagIndexFullError(data.chunks.length, bytes, this.maxChunks, this.maxBytes)
        }
      } else {
        this.enforceRagBudget(data, results[0]!.document.updatedAt)
      }
      await this.syncVectors(data)
      await this.writeFile(data)
      this.clearAppliedHits(appliedHits)
      return results
    })
  }

  private applyText(data: RagIndexFile, input: RagIngestInput): RagIngestResult {
    const collection = normalizeCollection(input.collection)
    const title = input.title.trim().slice(0, 180)
    if (!title) throw new Error('A document title is required for indexing.')
    // Blank lines are significant for source coordinates and cache invalidation.
    const content = input.content
    if (!content.trim()) throw new Error('The document content must not be empty.')
    if (content.length > 512_000) {
      throw new Error('The document goes over the 512 KB limit for a single RAG entry.')
    }

    const chunkSize = Math.min(Math.max(input.chunkSize ?? 1100, 300), 3000)
    const contentHash = createHash('sha256').update(content).digest('hex').slice(0, 24)
    const sourcePath = input.sourcePath ? input.sourcePath.trim().replace(/\\/g, '/') : null
    const tags = (input.tags ?? [])
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 12)

    const now = new Date().toISOString()

    const existingIdx = data.documents.findIndex(
      (d) =>
        d.collection === collection &&
        ((sourcePath && d.sourcePath === sourcePath) ||
          (!sourcePath && !d.sourcePath && d.title.toLowerCase() === title.toLowerCase())),
    )

    const existing = existingIdx >= 0 ? data.documents[existingIdx]! : null
    if (existing && existing.contentHash === contentHash && existing.title === title &&
        (input.chunkSize === undefined || existing.chunkSize === chunkSize) &&
        (input.tags === undefined || JSON.stringify(existing.tags) === JSON.stringify(tags))) {
      return { document: existing, replaced: false, chunksAdded: 0 }
    }

    // R406: deterministic document id so the same corpus produces the same
    // lexical and vector index bytes across runs.
    const docId = existing?.id ?? `doc_${createHash('sha256')
      .update(`${collection}\u0000${sourcePath ?? ''}\u0000${title.toLowerCase()}`)
      .digest('hex')
      .slice(0, 10)}`
    const rawChunks = chunkTextWithLines(content, chunkSize)
    const builtChunks: RagChunk[] = rawChunks.map((c, idx) => ({
      id: `${docId}_c${idx}`,
      docId,
      collection,
      title,
      sourcePath,
      chunkIndex: idx,
      startLine: c.startLine,
      endLine: c.endLine,
      text: c.text,
      tokenCount: c.tokenCount,
    }))

    const docRecord: RagDocumentRecord = {
      id: docId,
      collection,
      title,
      sourcePath,
      tags: input.tags === undefined && existing ? existing.tags : tags,
      chunkSize,
      contentHash,
      chunkCount: builtChunks.length,
      charCount: content.length,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }

    data.chunks = data.chunks.filter((c) => c.docId !== docId)
    data.chunks.push(...builtChunks)
    if (existingIdx >= 0) {
      data.documents[existingIdx] = docRecord
    } else {
      data.documents.push(docRecord)
    }

    return { document: docRecord, replaced: existingIdx >= 0, chunksAdded: Math.max(0, builtChunks.length - (existing?.chunkCount ?? 0)) }
  }

  async indexWorkspace(input: {
    collection?: string
    path?: string
    maxFiles?: number
    extensions?: string[]
    extraRoots?: string[]
  }): Promise<{
    collection: string
    indexedFiles: number
    skippedFiles: number
    totalChunksAdded: number
    files: string[]
  }> {
    const collection = normalizeCollection(input.collection ?? 'workspace')
    const relTarget = (input.path ?? '.').trim() || '.'
    const { root: targetRoot, target: absTarget } = await resolveWorkspaceTarget(
      this.config,
      'workspace',
      relTarget,
      input.extraRoots ? () => input.extraRoots! : undefined,
    )
    const st = await stat(absTarget).catch(() => null)
    if (!st) {
      throw new Error(`Path "${relTarget}" does not exist in the workspace.`)
    }

    const maxFiles = Math.min(Math.max(input.maxFiles ?? 80, 1), 200)
    const extAllow =
      input.extensions && input.extensions.length > 0
        ? new Set(input.extensions.map((e) => (e.startsWith('.') ? e.toLowerCase() : `.${e.toLowerCase()}`)))
        : null

    const RAG_MAX_FILE_BYTES = 256_000
    const acceptsFile = (path: string, size: number) => {
      const ext = extname(path).toLowerCase()
      const cap = CONVERTIBLE_DOC_EXTENSIONS.has(ext) ? RAG_MAX_DOC_FILE_BYTES : RAG_MAX_FILE_BYTES
      return size > 0 && size <= cap && isIndexableRelativePath(path) &&
        (!extAllow || extAllow.has(ext))
    }

    let candidateFiles: string[] = []
    if (st.isFile()) {
      const rel = relative(targetRoot, absTarget).replace(/\\/g, '/')
      if (acceptsFile(rel, st.size)) candidateFiles = [rel]
    } else {
      const entries = await walk(absTarget, { limit: maxFiles * 4, depth: 6 })
      const baseRel = relative(targetRoot, absTarget).replace(/\\/g, '/')
      for (const entry of entries) {
        if (entry.type !== 'file') continue
        const fullRel = baseRel ? `${baseRel}/${entry.path}` : entry.path
        if (!acceptsFile(fullRel, entry.size)) continue
        candidateFiles.push(fullRel)
        if (candidateFiles.length >= maxFiles) break
      }
    }

    let indexedFiles = 0
    let skippedFiles = 0
    let totalChunksAdded = 0
    const indexedList: string[] = []

    for (const relPath of candidateFiles) {
      try {
        const absFile = await resolveInsideReal(targetRoot, relPath)
        const buf = await readFile(absFile)
        const ext = extname(relPath).toLowerCase()
        if (CONVERTIBLE_DOC_EXTENSIONS.has(ext)) {
          if (buf.byteLength > RAG_MAX_DOC_FILE_BYTES) {
            skippedFiles += 1
            continue
          }
          const converted = convertDocument(relPath, buf, { maxChars: 120_000 })
          if (!converted.markdown.trim()) {
            skippedFiles += 1
            continue
          }
          const res = await this.ingestText({
            collection,
            title: relPath,
            sourcePath: relPath,
            content: converted.markdown,
            tags: ['workspace', converted.format],
          })
          indexedFiles += 1
          totalChunksAdded += res.chunksAdded
          indexedList.push(relPath)
          continue
        }
        if (buf.byteLength > RAG_MAX_FILE_BYTES) {
          skippedFiles += 1
          continue
        }
        // Skip binary files containing null bytes
        if (buf.includes(0)) {
          skippedFiles += 1
          continue
        }
        const text = buf.toString('utf8')
        const res = await this.ingestText({
          collection,
          title: relPath,
          sourcePath: relPath,
          content: text,
          tags: ['workspace', ext.replace('.', '') || 'file'],
        })
        indexedFiles += 1
        totalChunksAdded += res.chunksAdded
        indexedList.push(relPath)
      } catch {
        skippedFiles += 1
      }
    }

    return {
      collection,
      indexedFiles,
      skippedFiles,
      totalChunksAdded,
      files: indexedList,
    }
  }

  async search(input: {
    query: string
    collection?: string
    limit?: number
    /** R406: optional phase timings for the benchmark script. No effect on results. */
    profile?: (phase: 'load' | 'scan' | 'scoring' | 'ranking', ms: number) => void
  }): Promise<{
    query: string
    collection: string | null
    totalCandidates: number
    hits: RagSearchHit[]
  }> {
    const profile = input.profile
    let profileLast = performance.now()
    const mark = (phase: 'load' | 'scan' | 'scoring' | 'ranking') => {
      if (!profile) return
      const now = performance.now()
      profile(phase, now - profileLast)
      profileLast = now
    }
    const query = input.query.trim()
    if (!query) {
      return {
        query: '',
        collection: input.collection ?? null,
        totalCandidates: 0,
        hits: [],
      }
    }
    const collectionFilter = input.collection === undefined ? null : normalizeCollection(input.collection)
    const limit = Math.min(Math.max(input.limit ?? 8, 1), 30)

    const cached = await this.readSearchCache()
    mark('load')
    const { data, docById } = cached
    const candidateIndices: number[] = []
    for (let i = 0; i < data.chunks.length; i += 1) {
      const chunk = data.chunks[i]!
      if (!collectionFilter || chunk.collection === collectionFilter) candidateIndices.push(i)
    }
    const candidates = candidateIndices.map((index) => data.chunks[index]!)
    if (candidates.length === 0) {
      return {
        query,
        collection: collectionFilter,
        totalCandidates: 0,
        hits: [],
      }
    }

    const qInitial = [...new Set(tokenizeQuery(query))]
    if (qInitial.length === 0) {
      mark('scan')
      return { query, collection: collectionFilter, totalCandidates: candidates.length, hits: [] }
    }
    const qTrigrams = trigramMap(query)
    const lowerQuery = query.toLowerCase()
    const k1 = 1.5
    const b = 0.75
    const N = candidates.length

    // R359: BM25F-style score with three fields (body, title path, markdown
    // headings) and length normalisation over the weighted field lengths.
    interface QueryFields {
      df: Map<string, number>
      tfs: Array<Map<string, number>>
      lengths: number[]
      avgLen: number
    }
    const collectFields = (terms: string[]): QueryFields => {
      const df = new Map<string, number>()
      const tfs: Array<Map<string, number>> = new Array(candidates.length)
      const lengths: number[] = new Array(candidates.length)
      let totalLength = 0
      for (let i = 0; i < candidates.length; i += 1) {
        const chunkIndex = candidateIndices[i]!
        const body = cached.bodyTerms[chunkIndex]!
        const title = cached.titleTerms[chunkIndex]!
        const heading = cached.headingTerms[chunkIndex]!
        const weightedLength = body.length +
          RAG_TITLE_WEIGHT * title.length +
          RAG_HEADING_WEIGHT * heading.length
        lengths[i] = weightedLength
        totalLength += weightedLength
        const tf = new Map<string, number>()
        for (const term of terms) {
          const count =
            (body.frequencies.get(term) ?? 0) +
            RAG_TITLE_WEIGHT * (title.frequencies.get(term) ?? 0) +
            RAG_HEADING_WEIGHT * (heading.frequencies.get(term) ?? 0)
          if (count > 0) tf.set(term, count)
        }
        tfs[i] = tf
        for (const key of tf.keys()) df.set(key, (df.get(key) ?? 0) + 1)
      }
      return { df, tfs, lengths, avgLen: Math.max(1, totalLength / candidates.length) }
    }

    let qUnique = qInitial
    let fields = collectFields(qUnique)
    // R359 light-stemming backoff: only when no indexed chunk contains the
    // exact query term, also try its light stem. The exact term always stays
    // first and no document term is changed.
    const stemBackoff: string[] = []
    for (const term of qUnique) {
      if ((fields.df.get(term) ?? 0) > 0) continue
      const stemmed = ragStem(term)
      if (stemmed && stemmed !== term && !qUnique.includes(stemmed) && !stemBackoff.includes(stemmed)) {
        stemBackoff.push(stemmed)
      }
    }
    if (stemBackoff.length > 0) {
      qUnique = [...qUnique, ...stemBackoff]
      fields = collectFields(qUnique)
    }
    const qSet = new Set(qUnique)
    const { df, tfs, lengths, avgLen } = fields
    mark('scan')

    // First pass: lexical BM25F and exact-title overlap for every candidate.
    // Trigrams rerank the strongest lexical candidates only; this keeps query
    // latency low and stops trigram noise from lifting unrelated chunks.
    const baseScores: number[] = new Array(candidates.length)
    const idfByTerm = new Map<string, number>()
    for (const term of qUnique) {
      const nq = df.get(term) ?? 0
      idfByTerm.set(term, Math.log(1 + (N - nq + 0.5) / (nq + 0.5)))
    }
    for (let i = 0; i < candidates.length; i += 1) {
      const chunk = candidates[i]!
      const len = lengths[i]!
      const tf = tfs[i]!
      let bm25 = 0
      for (const term of qUnique) {
        const f = tf.get(term) ?? 0
        if (f === 0) continue
        const idf = idfByTerm.get(term) ?? 0
        bm25 += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * len) / avgLen)))
      }
      const titleExact = cached.titleLower[candidateIndices[i]!]!.includes(lowerQuery)
      const titleFrequencies = cached.titleTerms[candidateIndices[i]!]!.frequencies
      const titleTermHits = qUnique.filter((term) => titleFrequencies.has(term)).length
      baseScores[i] = bm25 * 0.65 + (titleExact ? 0.9 : 0) + titleTermHits * 0.3
    }
    const RERANK_LIMIT = 160
    const rerankIndices = candidates.length <= RERANK_LIMIT
      ? candidates.map((_, index) => index)
      : candidates
          .map((_, index) => index)
          .filter((index) => baseScores[index]! > 0)
          .sort((a, b) => baseScores[b]! - baseScores[a]! || a - b)
          .slice(0, RERANK_LIMIT)

    const scored: Array<RagSearchHit & { chunkId: string; rawScore: number; candIndex: number }> = []
    for (const i of rerankIndices) {
      const chunk = candidates[i]!
      const chunkIndex = candidateIndices[i]!
      const match = cached.lowerText[chunkIndex]!.indexOf(lowerQuery)
      const titleExact = cached.titleLower[chunkIndex]!.includes(lowerQuery)
      const triScore = baseScores[i]! > 0 || match >= 0 || titleExact
        ? cosineSimilarity(qTrigrams, trigramMapFromNormalized(cached.trigramText[chunkIndex]!))
        : 0
      const exactBonus = match >= 0 ? 1.25 : 0
      const density = cached.listDensity[candidateIndices[i]!] ?? 0
      const listFactor = 1 - RAG_LIST_PENALTY * Math.min(1, Math.max(0, (density - RAG_LIST_DENSITY_FLOOR) / RAG_LIST_DENSITY_RANGE))
      const hybridScore = (baseScores[i]! + triScore * RAG_TRIGRAM_WEIGHT + exactBonus) * listFactor
      if (!isRagScoreAccepted(hybridScore)) continue

      const doc = docById.get(chunk.docId)
      scored.push({
        chunkId: chunk.id,
        score: Number(hybridScore.toFixed(4)),
        rawScore: hybridScore,
        candIndex: i,
        docId: chunk.docId,
        collection: chunk.collection,
        title: chunk.title,
        sourcePath: chunk.sourcePath,
        chunkIndex: chunk.chunkIndex,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        excerpt: chunk.text,
        tags: doc?.tags ?? [],
      })
    }
    mark('scoring')

    // R406/R408: hybrid fusion. Only runs when a vector index for the
    // current embedder/model/dimension is present. Without it the lexical
    // path above is unchanged and byte-identical to the pre-vector ranking.
    if (cached.embedder && cached.chunkVectors && cached.chunkVectorNorms && cached.chunkVectorPresent) {
      const embedder = cached.embedder
      try {
        const queryVector = embedder.embedQuerySync
          ? embedder.embedQuerySync(query)
          : embedder.embedSync
            ? embedder.embedSync([query])[0]
            : (await embedder.embed([query]))[0]
        if (queryVector && queryVector.length === embedder.dimension) {
          const dim = cached.vectorDimension
          const packed = cached.chunkVectors
          const norms = cached.chunkVectorNorms
          const present = cached.chunkVectorPresent
          let qNorm = 0
          for (let d = 0; d < dim; d += 1) qNorm += queryVector[d]! * queryVector[d]!
          if (qNorm > 0) {
            const qScale = 1 / Math.sqrt(qNorm)
            // Lexical hits gain a cosine bonus: fused = lexical + w * cosine.
            // Non-ASCII (Polish) queries use the higher bilingual weight because
            // their lexical overlap is weaker than English queries.
            const lexicalCosWeight = /[^\x00-\x7F]/.test(query)
              ? this.fusionBilingualCosineWeight
              : this.fusionLexicalCosineWeight
            const lexicalCos: number[] = new Array<number>(scored.length).fill(0)
            for (let hitIndex = 0; hitIndex < scored.length; hitIndex += 1) {
              const hit = scored[hitIndex]!
              const chunkIndex = candidateIndices[hit.candIndex]!
              let cos = 0
              if (present[chunkIndex]) {
                const base = chunkIndex * dim
                let dot = 0
                for (let d = 0; d < dim; d += 1) {
                  dot += packed[base + d]! * queryVector[d]!
                }
                cos = dot * qScale / norms[chunkIndex]!
                if (cos < 0) cos = 0
              }
              const lexicalPart = this.fusionLexicalScale > 0
                ? hit.rawScore / (hit.rawScore + this.fusionLexicalScale)
                : RAG_FUSION_LEXICAL_WEIGHT * hit.rawScore
              const cosWeight = this.fusionLexicalScale > 0
                ? lexicalCosWeight
                : this.fusionVectorWeight
              lexicalCos[hitIndex] = cos
              hit.score = Number((
                lexicalPart + cosWeight * cos
              ).toFixed(4))
            }
            // R408: the strongest lexical match stays the top lexical candidate;
            // lower lexical hits may reorder by cosine but never pass it.
            if (this.fusionLexicalScale > 0 && scored.length > 1) {
              let topLexical = 0
              for (let i = 1; i < scored.length; i += 1) {
                if (scored[i]!.rawScore > scored[topLexical]!.rawScore) topLexical = i
              }
              const topScore = scored[topLexical]!.score
              const topCos = lexicalCos[topLexical] ?? 0
              const topRaw = scored[topLexical]!.rawScore
              for (let i = 0; i < scored.length; i += 1) {
                if (i === topLexical || scored[i]!.score < topScore) continue
                const nearTie = scored[i]!.rawScore >= topRaw * (1 - RAG_FUSION_OVERTAKE_RAW_RATIO)
                const strongCosine = (lexicalCos[i] ?? 0) >= topCos + RAG_FUSION_OVERTAKE_COSINE_MARGIN
                if (!nearTie || !strongCosine) {
                  scored[i]!.score = Number((topScore - 0.0001).toFixed(4))
                }
              }
            }
            // Vector-only hits: scan every chunk (not just lexical candidates)
            // so a strong cosine can surface a chunk that the exact words miss.
            const lexicalIds = new Set(scored.map((hit) => hit.chunkId))
            const allChunks = cached.data.chunks
            // R408: a vector-only hit must share at least one character
            // trigram with a non-stopword query token or a bilingual
            // expansion token. The small local hash embedder can give
            // unrelated chunks a moderate cosine through hash collisions;
            // shared trigrams allow real spelling overlap and translations
            // but keep unrelated chunks out.
            const queryNeedles = new Set<string>()
            for (const raw of rawTokenParts(query)) {
              if (QUERY_STOPWORDS.has(raw)) continue
              for (const term of [raw, ...ragBilingualExpansions(raw)]) {
                const normalized = term.normalize('NFKC').toLowerCase()
                if (normalized.length < 3) continue
                const padded = `^${normalized}$`
                for (let n = 0; n + 3 <= padded.length; n += 1) queryNeedles.add(padded.slice(n, n + 3))
              }
            }
            const groundedInChunk = (chunkIndex: number): boolean => {
              const text = `${cached.titleLower[chunkIndex]!}\n${cached.lowerText[chunkIndex]!}`
              for (const needle of queryNeedles) {
                if (text.includes(needle)) return true
              }
              return false
            }
            const extra: Array<{ i: number; cos: number }> = []
            for (let i = 0; i < allChunks.length; i += 1) {
              if (!present[i] || lexicalIds.has(allChunks[i]!.id)) continue
              if (collectionFilter && allChunks[i]!.collection !== collectionFilter) continue
              const base = i * dim
              let dot = 0
              for (let d = 0; d < dim; d += 1) {
                dot += packed[base + d]! * queryVector[d]!
              }
              const cos = dot * qScale / norms[i]!
              if (cos < this.vectorMinCosine) continue
              if (!groundedInChunk(i)) continue
              extra.push({ i, cos })
            }
            extra.sort((a, b) => b.cos - a.cos || a.i - b.i)
            for (const { i, cos } of extra.slice(0, RAG_VECTOR_CANDIDATE_LIMIT)) {
              const chunk = allChunks[i]!
              const density = cached.listDensity[i] ?? 0
              const listFactor = 1 - RAG_LIST_PENALTY * Math.min(1, Math.max(0, (density - RAG_LIST_DENSITY_FLOOR) / RAG_LIST_DENSITY_RANGE))
              const fused = this.fusionVectorWeight * cos * listFactor
              const doc = docById.get(chunk.docId)
              scored.push({
                chunkId: chunk.id,
                score: Number(fused.toFixed(4)),
                rawScore: 0,
                candIndex: -1,
                docId: chunk.docId,
                collection: chunk.collection,
                title: chunk.title,
                sourcePath: chunk.sourcePath,
                chunkIndex: chunk.chunkIndex,
                startLine: chunk.startLine,
                endLine: chunk.endLine,
                excerpt: chunk.text,
                tags: doc?.tags ?? [],
              })
            }
          }
        }
      } catch {
        // Embedding failure keeps the lexical ranking; no partial fusion.
      }
    }

    // Deterministic order: score, then path/title, chunk index and document id.
    const compareHits = (a: RagSearchHit, b: RagSearchHit): number =>
      b.score - a.score ||
      (a.sourcePath ?? a.title).localeCompare(b.sourcePath ?? b.title) ||
      a.chunkIndex - b.chunkIndex ||
      a.docId.localeCompare(b.docId)
    scored.sort(compareHits)

    // R359: each repeated chunk from the same file gets a fixed multiplicative
    // penalty, so one long file cannot fill the result list.
    const seenPerDoc = new Map<string, number>()
    const ranked = scored.map((hit) => {
      const seen = seenPerDoc.get(hit.docId) ?? 0
      seenPerDoc.set(hit.docId, seen + 1)
      return seen === 0
        ? hit
        : { ...hit, score: Number((hit.score * RAG_SAME_FILE_PENALTY ** seen).toFixed(4)) }
    })
    ranked.sort(compareHits)
    const top = ranked.slice(0, limit)
    // R398: mark chunks that answered a real query so eviction keeps them.
    for (const hit of top) {
      this.pendingHits.set(hit.chunkId, (this.pendingHits.get(hit.chunkId) ?? 0) + 1)
    }
    mark('ranking')
    return {
      query,
      collection: collectionFilter,
      totalCandidates: candidates.length,
      hits: top.map(hit => ({
        score: hit.score,
        docId: hit.docId,
        collection: hit.collection,
        title: hit.title,
        sourcePath: hit.sourcePath,
        chunkIndex: hit.chunkIndex,
        startLine: hit.startLine,
        endLine: hit.endLine,
        excerpt: evidenceExcerpt(hit.excerpt, lowerQuery, qSet),
        tags: hit.tags,
      })),
    }
  }

  /**
   * R408: visibility report for the vector side of memory search. It is
   * read-only and never embeds or writes. The status command prints it.
   */
  async vectorStatus(): Promise<RagVectorStatus> {
    const embedder = await this.resolveEmbedder()
    const data = await this.readFile()
    const existing = await this.readVectorFile().catch(() => null)
    const info = await stat(this.vectorFilePath).catch(() => null)
    const lexicalInfo = await stat(this.filePath).catch(() => null)
    const quantization = embedder?.quantization ?? 'float'
    const matchesHeader = Boolean(embedder && existing) &&
      existing!.version === RAG_VECTOR_INDEX_VERSION &&
      existing!.model === embedder!.model &&
      existing!.dimension === embedder!.dimension &&
      existing!.algorithm === embedder!.algorithm &&
      (existing!.quantization ?? 'float') === quantization
    const chunkById = new Map(data.chunks.map((chunk) => [chunk.id, chunk]))
    let embedded = 0
    let bytes = 0
    if (existing) {
      for (const entry of existing.entries) {
        const chunk = chunkById.get(entry.chunkId)
        if (!chunk) continue
        if (entry.textHash && entry.textHash !== this.chunkTextHash(chunk.text)) continue
        if (matchesHeader && entry.vector.length === (embedder?.dimension ?? 0)) embedded += 1
        bytes += this.vectorEntryBytes(entry)
      }
    }
    const pendingChunks = matchesHeader ? Math.max(0, data.chunks.length - embedded) : data.chunks.length
    let rebuildState: RagVectorRebuildState
    if (data.chunks.length === 0) rebuildState = 'empty'
    else if (!existing) rebuildState = 'missing'
    else if (!matchesHeader) rebuildState = 'needs-rebuild'
    else if (pendingChunks === 0) rebuildState = 'current'
    else rebuildState = embedded > 0 ? 'in-progress' : 'needs-rebuild'
    const local = embedder instanceof LocalRagEmbedder ? embedder : null
    return {
      searchMode: embedder && matchesHeader && embedded > 0 ? 'hybrid' : 'lexical',
      embedder: embedder
        ? {
            name: embedder.model,
            model: embedder.model,
            algorithm: embedder.algorithm,
            dimension: embedder.dimension,
            quantization,
            profile: local ? local.profile : null,
          }
        : null,
      vectors: {
        file: this.vectorFilePath,
        exists: Boolean(existing),
        fileBytes: info?.size ?? 0,
        count: existing?.entries.length ?? 0,
        usableCount: embedded,
        bytes,
        maxEntries: this.vectorMaxEntries,
        maxBytes: this.vectorMaxBytes,
        indexChunks: data.chunks.length,
        pendingChunks,
        rebuildState,
        header: existing
          ? {
              version: existing.version,
              model: existing.model,
              dimension: existing.dimension,
              algorithm: existing.algorithm,
              quantization: existing.quantization ?? 'float',
            }
          : null,
      },
      lexical: {
        file: this.filePath,
        fileBytes: lexicalInfo?.size ?? 0,
        chunks: data.chunks.length,
      },
    }
  }

  async deleteDocument(docId: string): Promise<boolean> {
    return withLock(this.lockDir, 'rag-index', async () => {
      const data = await this.readFile()
      const before = data.documents.length
      data.documents = data.documents.filter((d) => d.id !== docId)
      data.chunks = data.chunks.filter((c) => c.docId !== docId)
      if (data.documents.length === before) return false
      await this.syncVectors(data)
      await this.writeFile(data)
      return true
    })
  }

  async deleteCollection(collection: string): Promise<number> {
    // Never slugify a destructive target. Only accept an actual collection ID.
    if (!COLLECTION_RE.test(collection)) throw new InvalidRagCollectionError()
    const col = collection.toLowerCase()
    return withLock(this.lockDir, 'rag-index', async () => {
      const data = await this.readFile()
      const before = data.documents.length
      data.documents = data.documents.filter((d) => d.collection !== col)
      data.chunks = data.chunks.filter((c) => c.collection !== col)
      const removed = before - data.documents.length
      if (removed > 0) {
        await this.syncVectors(data)
        await this.writeFile(data)
      }
      return removed
    })
  }
}
