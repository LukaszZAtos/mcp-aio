import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'

export type GraphEntityKind =
  | 'memory'
  | 'skill'
  | 'task'
  | 'trace'
  | 'session'
  | 'handover'
  | 'reflection'
  | 'eval'
  | 'run'

export type GraphRelation =
  | 'derived_from_trace'
  | 'validates_skill'
  | 'improves_skill'
  | 'relates_to'
  | 'blocks_task'
  | 'produced_by_run'
  | 'evidences_finding'
  | 'authored_in_session'

export interface KnowledgeEdge {
  id: string
  fromKind: GraphEntityKind
  fromId: string
  toKind: GraphEntityKind
  toId: string
  relation: GraphRelation
  note: string | null
  weight: number
  author: string
  implicit?: boolean
  createdAt: string
}

export interface KnowledgeNode {
  ref: string
  kind: GraphEntityKind
  id: string
  label: string
  subtitle: string
  updatedAt: string
  degree: number
}

export interface EmbeddingRecord {
  ref: string
  kind: 'memory' | 'skill' | 'reflection'
  id: string
  title: string
  excerpt: string
  vector: number[]
  updatedAt: string
}

interface GraphFile {
  version: 1
  edges: KnowledgeEdge[]
}

interface EmbeddingsFile {
  version: 1
  items: EmbeddingRecord[]
}

function isGraphFile(value: unknown): value is GraphFile {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray((value as Partial<GraphFile>).edges)
}

function isEmbeddingsFile(value: unknown): value is EmbeddingsFile {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray((value as Partial<EmbeddingsFile>).items)
}

export function nodeRef(kind: GraphEntityKind, id: string): string {
  return `${kind}:${id}`
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < a.length; i += 1) {
    const va = a[i]!
    const vb = b[i]!
    dot += va * vb
    normA += va * va
    normB += vb * vb
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB)
  return denom === 0 ? 0 : dot / denom
}

export class GraphStore {
  private readonly file: string
  private readonly embeddingsFile: string

  constructor(file: string, embeddingsFile: string) {
    this.file = file
    this.embeddingsFile = embeddingsFile
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
    await ensureDir(dirname(this.embeddingsFile))
    await readJsonStateFile(this.file, { store: 'graph', validate: isGraphFile })
    await readJsonStateFile(this.embeddingsFile, { store: 'graph-embeddings', validate: isEmbeddingsFile })
  }

  private get lockDir(): string {
    return join(dirname(this.file), '.locks')
  }

  private async loadEdges(): Promise<KnowledgeEdge[]> {
    const read = await readJsonStateFile(this.file, { store: 'graph', validate: isGraphFile })
    if (!read.ok) throw read.error
    if (read.missing) return []
    const parsed = read.value as GraphFile
    return parsed.edges.filter(
      (edge): edge is KnowledgeEdge =>
        typeof edge?.id === 'string' &&
        typeof edge?.fromKind === 'string' &&
        typeof edge?.fromId === 'string' &&
        typeof edge?.toKind === 'string' &&
        typeof edge?.toId === 'string' &&
        typeof edge?.relation === 'string',
    )
  }

  private async saveEdges(edges: KnowledgeEdge[]): Promise<void> {
    await this.init()
    const payload: GraphFile = { version: 1, edges }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async addEdge(input: {
    fromKind: GraphEntityKind
    fromId: string
    toKind: GraphEntityKind
    toId: string
    relation: GraphRelation
    note?: string | null
    weight?: number
    author?: string
  }): Promise<KnowledgeEdge> {
    const fromId = input.fromId.trim()
    const toId = input.toId.trim()
    if (!fromId || !toId) throw new Error('Both source and target entity IDs are required.')
    return withLock(this.lockDir, 'graph-edges', async () => {
      const edges = await this.loadEdges()
      const existing = edges.find(
        (e) =>
          e.fromKind === input.fromKind &&
          e.fromId === fromId &&
          e.toKind === input.toKind &&
          e.toId === toId &&
          e.relation === input.relation,
      )
      const now = new Date().toISOString()
      if (existing) {
        existing.note = input.note?.trim() ?? existing.note
        existing.weight = typeof input.weight === 'number' ? Math.max(0.1, Math.min(10, input.weight)) : existing.weight
        existing.author = input.author?.trim() || existing.author
        await this.saveEdges(edges)
        return existing
      }
      const created: KnowledgeEdge = {
        id: `edg_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        fromKind: input.fromKind,
        fromId,
        toKind: input.toKind,
        toId,
        relation: input.relation,
        note: input.note?.trim() || null,
        weight: typeof input.weight === 'number' ? Math.max(0.1, Math.min(10, input.weight)) : 1,
        author: input.author?.trim() || 'operator',
        createdAt: now,
      }
      edges.push(created)
      await this.saveEdges(edges)
      return created
    })
  }

  async removeEdge(id: string): Promise<boolean> {
    return withLock(this.lockDir, 'graph-edges', async () => {
      const edges = await this.loadEdges()
      const next = edges.filter((e) => e.id !== id)
      if (next.length === edges.length) return false
      await this.saveEdges(next)
      return true
    })
  }

  async replaceAllEdges(edges: KnowledgeEdge[]): Promise<void> {
    await withLock(this.lockDir, 'graph-edges', async () => {
      const valid = edges.filter(
        (edge): edge is KnowledgeEdge =>
          typeof edge?.id === 'string' &&
          typeof edge?.fromKind === 'string' &&
          typeof edge?.fromId === 'string' &&
          typeof edge?.toKind === 'string' &&
          typeof edge?.toId === 'string' &&
          typeof edge?.relation === 'string',
      )
      await this.saveEdges(valid)
    })
  }

  async listEdges(filter?: { kind?: GraphEntityKind; entityId?: string; relation?: GraphRelation }): Promise<KnowledgeEdge[]> {
    const edges = await this.loadEdges()
    return edges
      .filter((edge) => {
        if (filter?.relation && edge.relation !== filter.relation) return false
        if (filter?.kind && edge.fromKind !== filter.kind && edge.toKind !== filter.kind) return false
        if (filter?.entityId && edge.fromId !== filter.entityId && edge.toId !== filter.entityId) return false
        return true
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async neighbors(targetKind: GraphEntityKind, targetId: string, depth = 2): Promise<{ root: string; edges: KnowledgeEdge[]; visited: string[] }> {
    const allEdges = await this.loadEdges()
    const root = nodeRef(targetKind, targetId)
    const visited = new Set<string>([root])
    const collected = new Map<string, KnowledgeEdge>()
    let frontier = [root]
    const maxDepth = Math.max(1, Math.min(4, depth))

    for (let step = 0; step < maxDepth; step += 1) {
      const nextFrontier: string[] = []
      for (const current of frontier) {
        for (const edge of allEdges) {
          const left = nodeRef(edge.fromKind, edge.fromId)
          const right = nodeRef(edge.toKind, edge.toId)
          if (left === current || right === current) {
            collected.set(edge.id, edge)
            const other = left === current ? right : left
            if (!visited.has(other)) {
              visited.add(other)
              nextFrontier.push(other)
            }
          }
        }
      }
      frontier = nextFrontier
      if (frontier.length === 0) break
    }

    return {
      root,
      edges: [...collected.values()],
      visited: [...visited],
    }
  }

  async upsertEmbedding(item: EmbeddingRecord): Promise<void> {
    await withLock(this.lockDir, 'graph-embeddings', async () => {
      const all = await this.loadEmbeddings()
      const idx = all.findIndex((existing) => existing.ref === item.ref)
      if (idx >= 0) {
        all[idx] = item
      } else {
        all.push(item)
      }
      const payload: EmbeddingsFile = { version: 1, items: all.slice(-2000) }
      await writeFileAtomic(this.embeddingsFile, `${JSON.stringify(payload)}\n`)
    })
  }

  async loadEmbeddings(): Promise<EmbeddingRecord[]> {
    const read = await readJsonStateFile(this.embeddingsFile, { store: 'graph-embeddings', validate: isEmbeddingsFile })
    if (!read.ok) throw read.error
    if (read.missing) return []
    const parsed = read.value as EmbeddingsFile
    return parsed.items.filter((item): item is EmbeddingRecord => typeof item?.ref === 'string' && Array.isArray(item?.vector))
  }

  async semanticSearch(queryVector: number[], limit = 10): Promise<Array<Omit<EmbeddingRecord, 'vector'> & { similarity: number }>> {
    const all = await this.loadEmbeddings()
    return all
      .map((item) => ({
        ref: item.ref,
        kind: item.kind,
        id: item.id,
        title: item.title,
        excerpt: item.excerpt,
        updatedAt: item.updatedAt,
        similarity: Math.round(cosineSimilarity(queryVector, item.vector) * 1000) / 1000,
      }))
      .filter((item) => item.similarity > 0.15)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, limit)
  }
}
