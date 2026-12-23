/**
 * R225: deterministic ranking and compression for the context optimizer.
 *
 * Every candidate keeps its source citation. Duplicate excerpts and duplicate
 * source references are removed, the relevance score uses query overlap,
 * authority, recency and learned source/term weights, and the final markdown
 * package never exceeds the hard token budget.
 */
import { createHash } from 'node:crypto'

import { ragAlias } from './rag-terms.js'
import { redactText } from './redact.js'

export type ContextSourceType =
  | 'prompt_history'
  | 'handover'
  | 'handoff_capsule'
  | 'trace_pattern'
  | 'memory'
  | 'reflection'
  | 'skill'
  | 'knowledge'
  | 'fact'
  | 'rag'
  | 'instinct'

export interface ContextWeights {
  sourceWeights: Record<string, number>
  termWeights: Record<string, number>
}

export interface ContextCandidate {
  sourceType: ContextSourceType
  sourceRef: string
  title: string
  excerpt: string
  timestamp?: string
  authority?: number
  contentHash?: string
}

export interface PackedContextItem {
  id: string
  sourceType: ContextSourceType
  sourceRef: string
  citation: string
  title: string
  excerpt: string
  relevance: number
  tokens: number
}

export interface ContextPackMetrics {
  maxTokenBudget: number
  packageTokens: number
  sourceTokens: number
  candidateItems: number
  includedItems: number
  rejectedItems: number
  rejectedBy: { duplicate: number; lowRelevance: number; budget: number }
  reductionPct: number
}

export interface PackedContext {
  package: string
  items: PackedContextItem[]
  metrics: ContextPackMetrics
  queryTerms: string[]
  queryHash: string
}

const DEFAULT_AUTHORITY: Record<ContextSourceType, number> = {
  fact: 0.95,
  knowledge: 0.92,
  instinct: 0.9,
  skill: 0.86,
  handoff_capsule: 0.86,
  handover: 0.82,
  reflection: 0.78,
  rag: 0.76,
  prompt_history: 0.72,
  trace_pattern: 0.7,
  memory: 0.68,
}

export const CONTEXT_WEIGHT_DEFAULTS = {
  sourceMin: 0.5,
  sourceMax: 1.8,
  termMin: 0.75,
  termMax: 1.3,
  minRelevance: 0.22,
  maxExcerptChars: 500,
  maxTitleChars: 120,
} as const

export function estimateTokens(text: string): number {
  return Math.max(0, Math.ceil(text.length / 4))
}

export function tokenizeContext(text: string): string[] {
  const terms = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}_-]+/u)
    .map((term) => term.trim())
    .filter((term) => term.length >= 3)
  if (terms.length > 0) return [...new Set(terms)]
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/[^\p{L}\p{N}_-]+/u)
        .map((term) => term.trim())
        .filter((term) => term.length >= 2),
    ),
  ]
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Read only an own numeric weight, so inherited keys like `constructor` or `__proto__` never score. */
function ownWeight(weights: Record<string, number> | undefined, key: string): number | undefined {
  if (!weights || !Object.prototype.hasOwnProperty.call(weights, key)) return undefined
  const value = weights[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function normalizeForDedupe(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function recencyScore(timestamp: string | undefined, nowMs: number): number {
  if (!timestamp) return 0
  const parsed = Date.parse(timestamp)
  if (!Number.isFinite(parsed)) return 0
  const ageDays = Math.max(0, (nowMs - parsed) / 86_400_000)
  return Math.max(0, 1 - ageDays / 30) * 0.05
}

function roundScore(value: number): number {
  return Math.round(value * 10_000) / 10_000
}

function clipExcerpt(excerpt: string, budgetChars: number): string {
  const limit = Math.max(0, Math.min(CONTEXT_WEIGHT_DEFAULTS.maxExcerptChars, budgetChars))
  if (excerpt.length <= limit) return excerpt
  if (limit <= 1) return ''
  return `${excerpt.slice(0, Math.max(1, limit - 1)).trimEnd()}…`
}

export function rankAndPack(input: {
  query: string
  maxTokenBudget: number
  candidates: ContextCandidate[]
  weights?: ContextWeights
  extraSecrets?: string[]
  now?: number
}): PackedContext {
  const extraSecrets = input.extraSecrets ?? []
  const budget = Math.max(120, Math.round(input.maxTokenBudget))
  const nowMs = input.now ?? Date.now()
  const safeQuery = redactText(input.query, extraSecrets).replace(/\s+/g, ' ').trim().slice(0, 300)
  const queryLower = input.query.trim().toLowerCase()
  const queryTerms = tokenizeContext(input.query).slice(0, 24)
  const safeTerms = [...new Set(queryTerms.map((term) => redactText(term, extraSecrets).slice(0, 40)).filter(Boolean))].slice(0, 20)
  const sourceWeights = input.weights?.sourceWeights ?? {}
  const termWeights = input.weights?.termWeights ?? {}

  let sourceTokens = 0
  const scored = input.candidates.map((candidate) => {
    const sourceRef = redactText(candidate.sourceRef, extraSecrets).replace(/\s+/g, ' ').trim().slice(0, 160) ||
      candidate.sourceType
    const title = redactText(candidate.title, extraSecrets).replace(/\s+/g, ' ').trim().slice(0, CONTEXT_WEIGHT_DEFAULTS.maxTitleChars) ||
      sourceRef
    const excerpt = redactText(candidate.excerpt, extraSecrets).replace(/\s+/g, ' ').trim().slice(0, CONTEXT_WEIGHT_DEFAULTS.maxExcerptChars)
    const citation = `${candidate.sourceType}:${sourceRef}`
    const text = `${title} ${excerpt} ${sourceRef}`.toLowerCase()
    // A natural-language RAG match can be an abbreviated identifier.
    // Match aliases as whole identifier parts, never inside unrelated words.
    const parts = candidate.sourceType === 'rag'
      ? new Set(text.split(/[^\p{L}\p{N}]+/u).map(ragAlias))
      : null
    const matched = queryTerms.filter(term => text.includes(term) || parts?.has(ragAlias(term)))
    const overlap = queryTerms.length > 0 ? matched.length / queryTerms.length : 0
    const phrase = queryLower.length >= 3 && text.includes(queryLower) ? 0.12 : 0
    const authority = clamp(candidate.authority ?? DEFAULT_AUTHORITY[candidate.sourceType] ?? 0.65, 0, 1)
    const recency = recencyScore(candidate.timestamp, nowMs)
    const sourceWeight = clamp(ownWeight(sourceWeights, candidate.sourceType) ?? 1, 0.3, 2.5)
    const termWeight =
      queryTerms.length > 0
        ? queryTerms.reduce((sum, term) => sum + clamp(ownWeight(termWeights, term) ?? 1, 0.5, 2), 0) / queryTerms.length
        : 1
    const relevance = roundScore((0.7 * overlap + 0.2 * authority + phrase + recency) * sourceWeight * termWeight)
    const candidateTokens = estimateTokens(title) + estimateTokens(excerpt) + 4
    sourceTokens += candidateTokens
    const fingerprint =
      candidate.contentHash ??
      createHash('sha256').update(normalizeForDedupe(excerpt || title), 'utf8').digest('hex')
    return {
      candidate,
      sourceRef,
      title,
      excerpt,
      citation,
      relevance,
      candidateTokens,
      fingerprint,
    }
  })

  scored.sort((a, b) => b.relevance - a.relevance || a.candidateTokens - b.candidateTokens || a.citation.localeCompare(b.citation))

  const rejectedBy = { duplicate: 0, lowRelevance: 0, budget: 0 }
  const seenFingerprints = new Set<string>()
  const seenSources = new Set<string>()
  const eligible: typeof scored = []
  for (const item of scored) {
    if (item.relevance < CONTEXT_WEIGHT_DEFAULTS.minRelevance) {
      rejectedBy.lowRelevance += 1
      continue
    }
    if (seenFingerprints.has(item.fingerprint) || seenSources.has(item.citation)) {
      rejectedBy.duplicate += 1
      continue
    }
    seenFingerprints.add(item.fingerprint)
    seenSources.add(item.citation)
    eligible.push(item)
  }

  let packageText = `# Context pack (${budget} token budget)\nQuery: ${safeQuery}`.trimEnd()
  const items: PackedContextItem[] = []
  const pushLine = (line: string): void => {
    packageText = `${packageText}\n${line}`
  }

  for (const item of eligible) {
    const buildLine = (excerpt: string): string =>
      `- ${item.title}: ${excerpt} [source: ${item.citation}; relevance ${item.relevance}]`
    const fullLine = buildLine(item.excerpt)
    if (estimateTokens(`${packageText}\n${fullLine}`) <= budget) {
      pushLine(fullLine)
      items.push({
        id: `item-${items.length + 1}`,
        sourceType: item.candidate.sourceType,
        sourceRef: item.sourceRef,
        citation: item.citation,
        title: item.title,
        excerpt: item.excerpt,
        relevance: item.relevance,
        tokens: estimateTokens(fullLine),
      })
      continue
    }
    const emptyLineTokens = estimateTokens(`${packageText}\n${buildLine('')}`)
    const available = budget - emptyLineTokens
    if (available >= 8) {
      const trimmed = clipExcerpt(item.excerpt, available * 4)
      if (trimmed) {
        const shortLine = buildLine(trimmed)
        if (estimateTokens(`${packageText}\n${shortLine}`) <= budget) {
          pushLine(shortLine)
          items.push({
            id: `item-${items.length + 1}`,
            sourceType: item.candidate.sourceType,
            sourceRef: item.sourceRef,
            citation: item.citation,
            title: item.title,
            excerpt: trimmed,
            relevance: item.relevance,
            tokens: estimateTokens(shortLine),
          })
          continue
        }
      }
    }
    rejectedBy.budget += 1
  }

  if (items.length === 0) {
    const emptyText = `${packageText}\nNo matching context found in this workspace.`
    if (estimateTokens(emptyText) <= budget) packageText = emptyText
  }

  const packageTokens = estimateTokens(packageText)
  const includedItems = items.length
  const rejectedItems = rejectedBy.duplicate + rejectedBy.lowRelevance + rejectedBy.budget
  const reductionPct = sourceTokens > 0 ? Math.max(0, Math.round((1 - packageTokens / sourceTokens) * 1000) / 10) : 0
  const queryHash = createHash('sha256').update(queryLower, 'utf8').digest('hex')

  return {
    package: packageText,
    items,
    metrics: {
      maxTokenBudget: budget,
      packageTokens,
      sourceTokens,
      candidateItems: input.candidates.length,
      includedItems,
      rejectedItems,
      rejectedBy,
      reductionPct,
    },
    queryTerms: safeTerms,
    queryHash,
  }
}
