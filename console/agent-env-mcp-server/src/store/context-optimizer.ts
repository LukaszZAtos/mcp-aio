/**
 * R225: context optimizer packs and learned relevance weights.
 *
 * Only item metadata is stored (source type, source reference, token count and
 * relevance) plus the redacted query terms. No prompt text, excerpt or secret
 * is kept in this file. Feedback changes source-type and term weights; no rule
 * keys on a tool id or tool name.
 */
import { randomBytes } from 'node:crypto'
import { dirname } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { tokenBudgetCallCostUsd } from '../lib/token-period-budget.js'
import {
  CONTEXT_WEIGHT_DEFAULTS,
  type ContextSourceType,
  type ContextWeights,
} from '../lib/context-optimizer.js'

export type ContextFeedbackOutcome = 'success' | 'partial' | 'failed' | 'unknown'

/**
 * R243: real R225 metrics for the Continuous Improvement `context` category.
 * Every field is computed from stored packs, feedback, item relevance and the
 * model pricing catalog; nothing is hand-entered.
 */
export interface ContextExperimentSnapshot {
  packs: number
  feedbackRecords: number
  feedbackSuccess: number
  feedbackPartial: number
  feedbackFailed: number
  feedbackUnknown: number
  usedItems: number
  includedItems: number
  tokensPackBefore: number | null
  tokensPackAfter: number | null
  tokensSaved: number | null
  tokensSavedPct: number | null
  relevanceAccuracyBefore: number | null
  relevanceAccuracyAfter: number | null
  taskSuccess: number | null
  costBeforeUsd: number | null
  costAfterUsd: number | null
  lastPackId: string | null
  lastFeedbackAt: string | null
}

export interface StoredContextItem {
  id: string
  sourceType: ContextSourceType
  sourceRef: string
  tokens: number
  relevance: number
}

export interface StoredContextPack {
  id: string
  createdAt: string
  sessionId: string | null
  queryHash: string
  queryTerms: string[]
  maxTokenBudget: number
  packageTokens: number
  sourceTokens: number
  includedItems: number
  rejectedItems: number
  items: StoredContextItem[]
}

export interface ContextFeedbackRecord {
  id: string
  at: string
  packId: string
  usedItemIds: string[]
  unusedItemIds: string[]
  outcome: ContextFeedbackOutcome
  sourceDeltas: Record<string, number>
  termDelta: number
}

interface ContextOptimizerState {
  version: 1
  sourceWeights: Record<string, number>
  termWeights: Record<string, number>
  packs: StoredContextPack[]
  feedback: ContextFeedbackRecord[]
}

const MAX_PACKS = 50
const MAX_FEEDBACK = 200
const SOURCE_STEP = 0.06
const TERM_STEP = 0.03
const SOURCE_TYPES: ContextSourceType[] = [
  'prompt_history',
  'handover',
  'handoff_capsule',
  'trace_pattern',
  'memory',
  'reflection',
  'skill',
  'knowledge',
  'fact',
  'rag',
  'instinct',
]
const OUTCOMES: ContextFeedbackOutcome[] = ['success', 'partial', 'failed', 'unknown']
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function emptyState(): ContextOptimizerState {
  return { version: 1, sourceWeights: {}, termWeights: {}, packs: [], feedback: [] }
}

function ownNumber(weights: Record<string, number>, key: string): number | undefined {
  if (!Object.prototype.hasOwnProperty.call(weights, key)) return undefined
  const value = weights[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalizeWeights(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, number> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (RESERVED_KEYS.has(key)) continue
    if (typeof value === 'number' && Number.isFinite(value)) out[key.slice(0, 60)] = value
  }
  return out
}

function normalizeStoredItem(raw: unknown): StoredContextItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.id !== 'string' || !obj.id) return null
  const sourceType = SOURCE_TYPES.includes(obj.sourceType as ContextSourceType)
    ? (obj.sourceType as ContextSourceType)
    : null
  if (!sourceType) return null
  return {
    id: obj.id.slice(0, 80),
    sourceType,
    sourceRef: typeof obj.sourceRef === 'string' ? obj.sourceRef.slice(0, 160) : '',
    tokens: Math.max(0, Math.round(finiteNumber(obj.tokens, 0))),
    relevance: clamp(finiteNumber(obj.relevance, 0), 0, 1),
  }
}

function normalizePack(raw: unknown): StoredContextPack | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.id !== 'string' || !obj.id) return null
  const items = Array.isArray(obj.items)
    ? obj.items
        .map(normalizeStoredItem)
        .filter((item): item is StoredContextItem => item !== null)
        .slice(0, 100)
    : []
  const queryTerms = Array.isArray(obj.queryTerms)
    ? obj.queryTerms
        .filter((term): term is string => typeof term === 'string' && term.length > 0)
        .map((term) => term.slice(0, 40))
        .slice(0, 20)
    : []
  return {
    id: obj.id.slice(0, 80),
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : '',
    sessionId: typeof obj.sessionId === 'string' && obj.sessionId ? obj.sessionId.slice(0, 120) : null,
    queryHash: typeof obj.queryHash === 'string' ? obj.queryHash.slice(0, 128) : '',
    queryTerms,
    maxTokenBudget: Math.max(0, Math.round(finiteNumber(obj.maxTokenBudget, 0))),
    packageTokens: Math.max(0, Math.round(finiteNumber(obj.packageTokens, 0))),
    sourceTokens: Math.max(0, Math.round(finiteNumber(obj.sourceTokens, 0))),
    includedItems: Math.max(0, Math.round(finiteNumber(obj.includedItems, items.length))),
    rejectedItems: Math.max(0, Math.round(finiteNumber(obj.rejectedItems, 0))),
    items,
  }
}

function normalizeFeedback(raw: unknown): ContextFeedbackRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.id !== 'string' || !obj.id) return null
  const stringList = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, 100) : []
  const sourceDeltas: Record<string, number> = {}
  if (obj.sourceDeltas && typeof obj.sourceDeltas === 'object' && !Array.isArray(obj.sourceDeltas)) {
    for (const [key, value] of Object.entries(obj.sourceDeltas as Record<string, unknown>)) {
      if (RESERVED_KEYS.has(key)) continue
      if (typeof value === 'number' && Number.isFinite(value)) sourceDeltas[key.slice(0, 60)] = value
    }
  }
  return {
    id: obj.id.slice(0, 80),
    at: typeof obj.at === 'string' ? obj.at.slice(0, 40) : '',
    packId: typeof obj.packId === 'string' ? obj.packId.slice(0, 80) : '',
    usedItemIds: stringList(obj.usedItemIds),
    unusedItemIds: stringList(obj.unusedItemIds),
    outcome: OUTCOMES.includes(obj.outcome as ContextFeedbackOutcome)
      ? (obj.outcome as ContextFeedbackOutcome)
      : 'unknown',
    sourceDeltas,
    termDelta: finiteNumber(obj.termDelta, 0),
  }
}

function normalizeState(raw: unknown): ContextOptimizerState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyState()
  const obj = raw as Record<string, unknown>
  const packs = Array.isArray(obj.packs)
    ? obj.packs
        .map(normalizePack)
        .filter((pack): pack is StoredContextPack => pack !== null)
        .slice(0, MAX_PACKS)
    : []
  const feedback = Array.isArray(obj.feedback)
    ? obj.feedback
        .map(normalizeFeedback)
        .filter((entry): entry is ContextFeedbackRecord => entry !== null)
        .slice(-MAX_FEEDBACK)
    : []
  return {
    version: 1,
    sourceWeights: normalizeWeights(obj.sourceWeights),
    termWeights: normalizeWeights(obj.termWeights),
    packs,
    feedback,
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

export class ContextOptimizerStore {
  readonly filePath: string
  private readonly lockDir: string

  constructor(filePath: string) {
    this.filePath = filePath
    this.lockDir = dirname(filePath)
  }

  async init(): Promise<void> {
    await ensureDir(this.lockDir)
  }

  private async load(): Promise<ContextOptimizerState> {
    const raw = await readTextFile(this.filePath)
    if (!raw) return emptyState()
    try {
      return normalizeState(JSON.parse(raw))
    } catch {
      return emptyState()
    }
  }

  private async save(state: ContextOptimizerState): Promise<void> {
    await this.init()
    await writeFileAtomic(this.filePath, `${JSON.stringify(state, null, 2)}\n`)
  }

  async weights(): Promise<ContextWeights> {
    const state = await this.load()
    return { sourceWeights: { ...state.sourceWeights }, termWeights: { ...state.termWeights } }
  }

  async savePack(input: {
    sessionId?: string | null
    queryHash: string
    queryTerms: string[]
    maxTokenBudget: number
    packageTokens: number
    sourceTokens: number
    includedItems: number
    rejectedItems: number
    items: StoredContextItem[]
  }): Promise<StoredContextPack> {
    return withLock(this.lockDir, 'context-optimizer', async () => {
      const state = await this.load()
      const pack: StoredContextPack = {
        id: `copt_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`,
        createdAt: new Date().toISOString(),
        sessionId: input.sessionId ?? null,
        queryHash: input.queryHash,
        queryTerms: input.queryTerms.slice(0, 20),
        maxTokenBudget: input.maxTokenBudget,
        packageTokens: input.packageTokens,
        sourceTokens: input.sourceTokens,
        includedItems: input.includedItems,
        rejectedItems: input.rejectedItems,
        items: input.items.slice(0, 100),
      }
      state.packs = [pack, ...state.packs].slice(0, MAX_PACKS)
      await this.save(state)
      return pack
    })
  }

  async getPack(packId?: string | null, sessionId?: string | null): Promise<StoredContextPack | null> {
    const state = await this.load()
    if (packId) return state.packs.find((pack) => pack.id === packId) ?? null
    if (sessionId) return state.packs.find((pack) => pack.sessionId === sessionId) ?? state.packs[0] ?? null
    return state.packs[0] ?? null
  }

  async applyFeedback(input: {
    packId?: string | null
    sessionId?: string | null
    usedItemIds: string[]
    outcome: ContextFeedbackOutcome
  }): Promise<{
    ok: boolean
    error?: string
    feedback?: ContextFeedbackRecord
    pack?: StoredContextPack
    weights?: ContextWeights
  }> {
    return withLock(this.lockDir, 'context-optimizer', async () => {
      const state = await this.load()
      const pack = input.packId
        ? state.packs.find((item) => item.id === input.packId)
        : input.sessionId
          ? (state.packs.find((item) => item.sessionId === input.sessionId) ?? state.packs[0])
          : state.packs[0]
      if (!pack) return { ok: false, error: 'No context pack found. Run context_optimizer with action "pack" first.' }

      const validIds = new Set(pack.items.map((item) => item.id))
      const usedSet = new Set(input.usedItemIds.filter((id) => validIds.has(id)))
      const usedItemIds = [...usedSet]
      const unusedItemIds = pack.items.filter((item) => !usedSet.has(item.id)).map((item) => item.id)
      const direction =
        input.outcome === 'success' ? 1 : input.outcome === 'partial' ? 0.5 : input.outcome === 'failed' ? -1 : 0
      const sourceDeltas: Record<string, number> = {}

      if (direction !== 0) {
        const bySource = new Map<string, { used: number; unused: number }>()
        for (const item of pack.items) {
          const counts = bySource.get(item.sourceType) ?? { used: 0, unused: 0 }
          if (usedSet.has(item.id)) counts.used += 1
          else counts.unused += 1
          bySource.set(item.sourceType, counts)
        }
        for (const [sourceType, counts] of bySource) {
          const total = counts.used + counts.unused
          if (total === 0) continue
          const perItemUnused = -0.2 * Math.max(0, direction)
          const average = (counts.used * direction + counts.unused * perItemUnused) / total
          const delta = SOURCE_STEP * average
          sourceDeltas[sourceType] = round(delta)
          if (RESERVED_KEYS.has(sourceType)) continue
          const previous = ownNumber(state.sourceWeights, sourceType) ?? 1
          state.sourceWeights[sourceType] = round(
            clamp(previous + delta, CONTEXT_WEIGHT_DEFAULTS.sourceMin, CONTEXT_WEIGHT_DEFAULTS.sourceMax),
          )
        }

        const termDirection =
          input.outcome === 'success' ? (usedItemIds.length > 0 ? 0.4 : -0.1) : input.outcome === 'partial' ? 0.2 : -0.4
        const termDelta = TERM_STEP * termDirection
        for (const term of pack.queryTerms) {
          if (RESERVED_KEYS.has(term)) continue
          const previous = ownNumber(state.termWeights, term) ?? 1
          state.termWeights[term] = round(clamp(previous + termDelta, CONTEXT_WEIGHT_DEFAULTS.termMin, CONTEXT_WEIGHT_DEFAULTS.termMax))
        }
        const feedback: ContextFeedbackRecord = {
          id: `coptfb_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`,
          at: new Date().toISOString(),
          packId: pack.id,
          usedItemIds,
          unusedItemIds,
          outcome: input.outcome,
          sourceDeltas,
          termDelta: round(termDelta),
        }
        state.feedback = [...state.feedback, feedback].slice(-MAX_FEEDBACK)
        await this.save(state)
        return {
          ok: true,
          pack,
          feedback,
          weights: { sourceWeights: { ...state.sourceWeights }, termWeights: { ...state.termWeights } },
        }
      }

      const feedback: ContextFeedbackRecord = {
        id: `coptfb_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`,
        at: new Date().toISOString(),
        packId: pack.id,
        usedItemIds,
        unusedItemIds,
        outcome: input.outcome,
        sourceDeltas,
        termDelta: 0,
      }
      state.feedback = [...state.feedback, feedback].slice(-MAX_FEEDBACK)
      await this.save(state)
      return {
        ok: true,
        pack,
        feedback,
        weights: { sourceWeights: { ...state.sourceWeights }, termWeights: { ...state.termWeights } },
      }
    })
  }

  /**
   * R243: aggregate real pack and feedback data for the Continuous Improvement
   * context experiment and cycle. `tokensPackBefore` is the mean source tokens
   * per pack and `tokensPackAfter` is the mean package tokens per pack;
   * `relevanceAccuracyBefore` is the mean ranker relevance of packed items and
   * `relevanceAccuracyAfter` is the observed used/included share.
   */
  async experimentSnapshot(): Promise<ContextExperimentSnapshot> {
    const state = await this.load()
    const packs = state.packs
    const packById = new Map(packs.map((pack) => [pack.id, pack]))
    const mean = (values: number[]): number | null =>
      values.length > 0 ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : null

    const tokensPackBefore = mean(packs.map((pack) => pack.sourceTokens))
    const tokensPackAfter = mean(packs.map((pack) => pack.packageTokens))
    const tokensSaved =
      tokensPackBefore !== null && tokensPackAfter !== null ? round(tokensPackBefore - tokensPackAfter) : null
    const tokensSavedPct =
      tokensSaved !== null && tokensPackBefore !== null && tokensPackBefore > 0
        ? round((tokensSaved / tokensPackBefore) * 100)
        : null

    const allItems = packs.flatMap((pack) => pack.items)
    const relevanceAccuracyBefore = mean(
      allItems.map((item) => Math.min(1, Math.max(0, item.relevance))),
    )
    const includedItems = allItems.length

    let usedItems = 0
    let feedbackSuccess = 0
    let feedbackPartial = 0
    let feedbackFailed = 0
    let feedbackUnknown = 0
    let outcomeScoreSum = 0
    let outcomeKnown = 0
    const accuracySamples: number[] = []
    for (const feedback of state.feedback) {
      if (feedback.outcome === 'success') {
        feedbackSuccess += 1
        outcomeScoreSum += 1
        outcomeKnown += 1
      } else if (feedback.outcome === 'partial') {
        feedbackPartial += 1
        outcomeScoreSum += 0.5
        outcomeKnown += 1
      } else if (feedback.outcome === 'failed') {
        feedbackFailed += 1
        outcomeKnown += 1
      } else {
        feedbackUnknown += 1
      }
      const pack = packById.get(feedback.packId)
      if (!pack || pack.items.length === 0) continue
      const validIds = new Set(pack.items.map((item) => item.id))
      const usedInPack = feedback.usedItemIds.filter((id) => validIds.has(id)).length
      usedItems += usedInPack
      accuracySamples.push(usedInPack / pack.items.length)
    }
    const relevanceAccuracyAfter = mean(accuracySamples)
    const taskSuccess = outcomeKnown > 0 ? round(outcomeScoreSum / outcomeKnown) : null

    const costBeforeUsd =
      tokensPackBefore !== null ? tokenBudgetCallCostUsd({ inputTokens: tokensPackBefore, outputTokens: 0 }) : null
    const costAfterUsd =
      tokensPackAfter !== null ? tokenBudgetCallCostUsd({ inputTokens: tokensPackAfter, outputTokens: 0 }) : null

    return {
      packs: packs.length,
      feedbackRecords: state.feedback.length,
      feedbackSuccess,
      feedbackPartial,
      feedbackFailed,
      feedbackUnknown,
      usedItems,
      includedItems,
      tokensPackBefore,
      tokensPackAfter,
      tokensSaved,
      tokensSavedPct,
      relevanceAccuracyBefore,
      relevanceAccuracyAfter,
      taskSuccess,
      costBeforeUsd,
      costAfterUsd,
      lastPackId: packs[0]?.id ?? null,
      lastFeedbackAt: state.feedback[state.feedback.length - 1]?.at ?? null,
    }
  }
}
