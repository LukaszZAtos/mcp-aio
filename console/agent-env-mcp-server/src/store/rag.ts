import { createHash, randomBytes } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, join, relative } from 'node:path'

import type { Config } from '../config.js'
import { ensureDir, resolveInsideReal, walk, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'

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
}

const COLLECTION_RE = /^[a-z0-9][a-z0-9_-]{0,48}$/i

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

function normalizeCollection(raw?: string): string {
  const clean = (raw ?? 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
  if (!clean || !COLLECTION_RE.test(clean)) return 'default'
  return clean
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_./-]+/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2)
}

function trigramMap(text: string): Map<string, number> {
  const clean = text.toLowerCase().replace(/\s+/g, ' ').trim()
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

    while (i < lines.length) {
      const line = lines[i]!
      if (buf.length > 0 && charCount + line.length > maxChars) {
        break
      }
      buf.push(line)
      charCount += line.length + 1
      i += 1
    }

    const joined = buf.join('\n').trim()
    if (joined) {
      chunks.push({
        text: joined,
        startLine: startIdx + 1,
        endLine: i,
        tokenCount: Math.max(1, Math.ceil(joined.length / 4)),
      })
    }

    if (i >= lines.length) break
    // Only overlap when the next chunk can include at least one new line.
    let nextStart = i
    let size = lines[i]!.length
    while (nextStart > startIdx + 1 && i - nextStart < overlapLines) {
      size += lines[nextStart - 1]!.length + 1
      if (size > maxChars) break
      nextStart--
    }
    i = nextStart
  }

  return chunks
}

function isIndexableRelativePath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/')
  const parts = normalized.split('/')
  if (parts.some((p) => IGNORED_PATH_SEGMENTS.has(p))) return false
  if (SENSITIVE_FILE_RE.test(normalized)) return false
  const base = parts[parts.length - 1] ?? ''
  if (base === 'Dockerfile' || base === 'Makefile' || base === 'README') return true
  const ext = extname(base).toLowerCase()
  return ALLOWED_TEXT_EXTENSIONS.has(ext)
}

function isRagIndexFile(value: unknown): boolean {
  const v = value as Partial<RagIndexFile> | null
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  return Array.isArray(v.documents) && Array.isArray(v.chunks)
}

export class RagStore {
  private readonly lockDir: string

  constructor(
    private readonly filePath: string,
    private readonly config: Config,
  ) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const read = await readJsonStateFile(this.filePath, { store: 'rag', validate: isRagIndexFile })
    if (read.ok && read.missing) {
      await this.writeFile({ version: 1, documents: [], chunks: [] })
    }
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
    }
  }

  private async writeFile(data: RagIndexFile): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify(data, null, 2)}\n`)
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

  async ingestText(input: {
    collection?: string
    title: string
    content: string
    sourcePath?: string | null
    tags?: string[]
    chunkSize?: number
  }): Promise<{ document: RagDocumentRecord; replaced: boolean; chunksAdded: number }> {
    const collection = normalizeCollection(input.collection)
    const title = input.title.trim().slice(0, 180)
    if (!title) throw new Error('A document title is required for indexing.')
    const content = input.content.trim()
    if (!content) throw new Error('The document content must not be empty.')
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

    return withLock(this.lockDir, 'rag-index', async () => {
      const data = await this.readFile()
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

      const docId = existing?.id ?? `doc_${randomBytes(5).toString('hex')}`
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

      // Enforce safe global cap (max 6000 chunks)
      if (data.chunks.length > 6000) {
        throw new Error(
          'The RAG index exceeded the limit of 6000 chunks. Remove unneeded documents before adding more.',
        )
      }

      await this.writeFile(data)
      return { document: docRecord, replaced: existingIdx >= 0, chunksAdded: Math.max(0, builtChunks.length - (existing?.chunkCount ?? 0)) }
    })
  }

  async indexWorkspace(input: {
    collection?: string
    path?: string
    maxFiles?: number
    extensions?: string[]
  }): Promise<{
    collection: string
    indexedFiles: number
    skippedFiles: number
    totalChunksAdded: number
    files: string[]
  }> {
    const collection = normalizeCollection(input.collection ?? 'workspace')
    const relTarget = (input.path ?? '.').trim() || '.'
    const absTarget = await resolveInsideReal(this.config.workspaceDir, relTarget)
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
    let candidateFiles: string[] = []
    if (st.isFile()) {
      const rel = relative(this.config.workspaceDir, absTarget).replace(/\\/g, '/')
      if (isIndexableRelativePath(rel) && st.size <= RAG_MAX_FILE_BYTES && st.size > 0) candidateFiles = [rel]
    } else {
      const entries = await walk(absTarget, { limit: maxFiles * 4, depth: 6 })
      const baseRel = relative(this.config.workspaceDir, absTarget).replace(/\\/g, '/')
      for (const entry of entries) {
        if (entry.type !== 'file') continue
        const fullRel = baseRel ? `${baseRel}/${entry.path}` : entry.path
        if (!isIndexableRelativePath(fullRel)) continue
        if (extAllow && !extAllow.has(extname(fullRel).toLowerCase())) continue
        if (entry.size > RAG_MAX_FILE_BYTES || entry.size === 0) continue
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
        const absFile = await resolveInsideReal(this.config.workspaceDir, relPath)
        const buf = await readFile(absFile)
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
          tags: ['workspace', extname(relPath).replace('.', '') || 'file'],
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

  async search(input: { query: string; collection?: string; limit?: number }): Promise<{
    query: string
    collection: string | null
    totalCandidates: number
    hits: RagSearchHit[]
  }> {
    const query = input.query.trim()
    if (!query) {
      return {
        query: '',
        collection: input.collection ?? null,
        totalCandidates: 0,
        hits: [],
      }
    }
    const collectionFilter = input.collection?.trim() ? normalizeCollection(input.collection) : null
    const limit = Math.min(Math.max(input.limit ?? 8, 1), 30)

    const data = await this.readFile()
    const docById = new Map(data.documents.map((d) => [d.id, d]))
    const candidates = collectionFilter ? data.chunks.filter((c) => c.collection === collectionFilter) : data.chunks
    if (candidates.length === 0) {
      return {
        query,
        collection: collectionFilter,
        totalCandidates: 0,
        hits: [],
      }
    }

    const qTokens = tokenize(query)
    const qUnique = [...new Set(qTokens)]
    const qTrigrams = trigramMap(query)

    // Compute document frequency (DF) for BM25
    const df = new Map<string, number>()
    const chunkTokensList: string[][] = []
    let totalLen = 0

    for (const chunk of candidates) {
      const toks = tokenize(`${chunk.title} ${chunk.text}`)
      chunkTokensList.push(toks)
      totalLen += toks.length
      const seen = new Set(toks)
      for (const qt of qUnique) {
        if (seen.has(qt)) df.set(qt, (df.get(qt) ?? 0) + 1)
      }
    }

    const avgLen = Math.max(1, totalLen / candidates.length)
    const N = candidates.length
    const k1 = 1.5
    const b = 0.75
    const lowerQuery = query.toLowerCase()

    const scored: RagSearchHit[] = []
    for (let i = 0; i < candidates.length; i += 1) {
      const chunk = candidates[i]!
      const toks = chunkTokensList[i]!
      const tf = new Map<string, number>()
      for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1)

      let bm25 = 0
      for (const qt of qUnique) {
        const f = tf.get(qt) ?? 0
        if (f === 0) continue
        const nq = df.get(qt) ?? 0
        const idf = Math.log(1 + (N - nq + 0.5) / (nq + 0.5))
        bm25 += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * toks.length) / avgLen)))
      }

      const triScore = cosineSimilarity(qTrigrams, trigramMap(`${chunk.title}\n${chunk.text}`))
      const match = chunk.text.toLowerCase().indexOf(lowerQuery)
      const excerptStart = Math.max(0, match - 160)
      const exactBonus = match >= 0 ? 1.25 : 0
      const titleBonus = chunk.title.toLowerCase().includes(lowerQuery) ? 0.9 : 0

      const hybridScore = bm25 * 0.65 + triScore * 3.0 + exactBonus + titleBonus
      if (hybridScore <= 0.12) continue

      const doc = docById.get(chunk.docId)
      scored.push({
        score: Number(hybridScore.toFixed(4)),
        docId: chunk.docId,
        collection: chunk.collection,
        title: chunk.title,
        sourcePath: chunk.sourcePath,
        chunkIndex: chunk.chunkIndex,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        excerpt: chunk.text.slice(excerptStart, excerptStart + 700),
        tags: doc?.tags ?? [],
      })
    }

    scored.sort((a, bScore) => bScore.score - a.score)
    return {
      query,
      collection: collectionFilter,
      totalCandidates: candidates.length,
      hits: scored.slice(0, limit),
    }
  }

  async deleteDocument(docId: string): Promise<boolean> {
    return withLock(this.lockDir, 'rag-index', async () => {
      const data = await this.readFile()
      const before = data.documents.length
      data.documents = data.documents.filter((d) => d.id !== docId)
      data.chunks = data.chunks.filter((c) => c.docId !== docId)
      if (data.documents.length === before) return false
      await this.writeFile(data)
      return true
    })
  }

  async deleteCollection(collection: string): Promise<number> {
    const col = normalizeCollection(collection)
    return withLock(this.lockDir, 'rag-index', async () => {
      const data = await this.readFile()
      const before = data.documents.length
      data.documents = data.documents.filter((d) => d.collection !== col)
      data.chunks = data.chunks.filter((c) => c.collection !== col)
      const removed = before - data.documents.length
      if (removed > 0) await this.writeFile(data)
      return removed
    })
  }
}
