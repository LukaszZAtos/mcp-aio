
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import { nodeRef } from '../../agent-env-mcp-server/src/store/graph.js'
import type { SkillRecord } from '../../agent-env-mcp-server/src/store/skills.js'
import {
  buildSkillDocumentText,
  buildSkillMatchReason,
  cosineSimilarity,
  searchSkillsLocalVector,
} from '../../agent-env-mcp-server/src/lib/skill-vectors.js'
import { indexEntityEmbedding, isGeminiConfigured } from './ai-engine.js'

export interface SkillSemanticHit {
  slug: string
  name: string
  description: string
  latestVersion: string
  updatedAt: string
  similarity: number
  similarityPct: number
  matchedConcepts: string[]
  matchedTerms: string[]
  excerpt: string
  vectorSource: 'gemini-embedding-2' | 'local-vector-cosine'
}

export interface SkillSemanticSearchResponse {
  query: string
  engine: 'gemini-embedding-2' | 'local-vector-cosine'
  totalSkills: number
  indexedSkills: number
  hits: SkillSemanticHit[]
}

async function loadAllSkillRecords(stores: UnifiedStores): Promise<SkillRecord[]> {
  const list = await stores.skills.list()
  const records = await Promise.all(list.map((meta) => stores.skills.read(meta.slug)))
  return records.filter((r): r is SkillRecord => r !== null)
}

async function embedQueryWithGemini(query: string): Promise<number[] | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) return null
  const { GoogleGenAI } = await import('@google/genai')
  const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } })
  const res = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: [query.slice(0, 1200)],
  })
  const values = res.embeddings?.[0]?.values
  return Array.isArray(values) && values.length > 0 ? values : null
}

export async function reindexAllSkillVectors(
  stores: UnifiedStores,
): Promise<{ engine: 'gemini-embedding-2' | 'local-vector-cosine'; totalSkills: number; indexedCount: number; failedCount: number }> {
  const skills = await loadAllSkillRecords(stores)
  if (!isGeminiConfigured()) {
    return {
      engine: 'local-vector-cosine',
      totalSkills: skills.length,
      indexedCount: skills.length,
      failedCount: 0,
    }
  }

  let indexedCount = 0
  let failedCount = 0
  for (const skill of skills) {
    try {
      const ok = await indexEntityEmbedding(stores, {
        kind: 'skill',
        id: skill.slug,
        title: skill.name,
        excerpt: skill.description.slice(0, 220),
        text: buildSkillDocumentText(skill),
      })
      if (ok) indexedCount += 1
      else failedCount += 1
    } catch {
      failedCount += 1
    }
  }

  return {
    engine: indexedCount > 0 ? 'gemini-embedding-2' : 'local-vector-cosine',
    totalSkills: skills.length,
    indexedCount: indexedCount > 0 ? indexedCount : skills.length,
    failedCount,
  }
}

export async function semanticSearchSkills(
  stores: UnifiedStores,
  input: {
    query: string
    limit?: number
    minSimilarity?: number
    autoIndex?: boolean
  },
): Promise<SkillSemanticSearchResponse> {
  const query = input.query.trim()
  const limit = Math.max(1, Math.min(input.limit ?? 8, 25))
  const skills = await loadAllSkillRecords(stores)

  if (!query || skills.length === 0) {
    return {
      query,
      engine: isGeminiConfigured() ? 'gemini-embedding-2' : 'local-vector-cosine',
      totalSkills: skills.length,
      indexedSkills: 0,
      hits: [],
    }
  }

  // Try real Gemini vector embeddings (gemini-embedding-2) first when configured
  if (isGeminiConfigured()) {
    try {
      let allEmbeddings = await stores.graph.loadEmbeddings()
      let skillVecMap = new Map(
        allEmbeddings.filter((e) => e.kind === 'skill').map((e) => [e.id, e]),
      )

      // Lazily embed any skills missing from the vector store (bounded to avoid latency spikes)
      if (input.autoIndex !== false) {
        const missing = skills.filter((s) => !skillVecMap.has(s.slug)).slice(0, 15)
        if (missing.length > 0) {
          for (const skill of missing) {
            await indexEntityEmbedding(stores, {
              kind: 'skill',
              id: skill.slug,
              title: skill.name,
              excerpt: skill.description.slice(0, 220),
              text: buildSkillDocumentText(skill),
            }).catch(() => false)
          }
          allEmbeddings = await stores.graph.loadEmbeddings()
          skillVecMap = new Map(
            allEmbeddings.filter((e) => e.kind === 'skill').map((e) => [e.id, e]),
          )
        }
      }

      if (skillVecMap.size > 0) {
        const queryVec = await embedQueryWithGemini(query)
        if (queryVec && queryVec.length > 0) {
          const minSim = input.minSimilarity ?? 0.25
          const scored: SkillSemanticHit[] = []
          for (const skill of skills) {
            const emb = skillVecMap.get(skill.slug) ?? skillVecMap.get(nodeRef('skill', skill.slug))
            if (!emb) continue
            const sim = cosineSimilarity(queryVec, emb.vector)
            if (sim < minSim) continue
            const reason = buildSkillMatchReason(query, skill)
            scored.push({
              slug: skill.slug,
              name: skill.name,
              description: skill.description,
              latestVersion: skill.latestVersion ?? 'v1',
              updatedAt: skill.updatedAt,
              similarity: Number(sim.toFixed(4)),
              similarityPct: Math.round(sim * 100),
              matchedConcepts: reason.matchedConcepts,
              matchedTerms: reason.matchedTerms,
              excerpt: reason.excerpt,
              vectorSource: 'gemini-embedding-2',
            })
          }

          if (scored.length > 0) {
            scored.sort((a, b) => b.similarity - a.similarity)
            return {
              query,
              engine: 'gemini-embedding-2',
              totalSkills: skills.length,
              indexedSkills: skillVecMap.size,
              hits: scored.slice(0, limit),
            }
          }
        }
      }
    } catch {
      // Transparently fall through to local L2 cosine vector engine
    }
  }

  // Deterministic local L2-normalized semantic vector similarity fallback
  const localHits = searchSkillsLocalVector(skills, query, limit, input.minSimilarity ?? 0.04)
  return {
    query,
    engine: 'local-vector-cosine',
    totalSkills: skills.length,
    indexedSkills: skills.length,
    hits: localHits.map((m) => ({
      slug: m.skill.slug,
      name: m.skill.name,
      description: m.skill.description,
      latestVersion: m.skill.latestVersion ?? 'v1',
      updatedAt: m.skill.updatedAt,
      similarity: m.similarity,
      similarityPct: m.similarityPct,
      matchedConcepts: m.matchedConcepts,
      matchedTerms: m.matchedTerms,
      excerpt: m.excerpt,
      vectorSource: 'local-vector-cosine',
    })),
  }
}
