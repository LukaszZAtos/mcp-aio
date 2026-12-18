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
import {
  CONTEXT_WEIGHT_DEFAULTS,
  type ContextSourceType,
  type ContextWeights,
} from '../lib/context-optimizer.js'

export type ContextFeedbackOutcome = 'success' | 'partial' | 'failed' | 'unknown'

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

function emptyState(): ContextOptimizerState {
  return { version: 1, sourceWeights: {}, termWeights: {}, packs: [], feedback: [] }
}

function normalizeWeights(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, number> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'number' && Number.isFinite(value)) out[key.slice(0, 60)] = value
  }
  return out
}

function normalizeState(raw: unknown): ContextOptimizerState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyState()
  const obj = raw as Record<string, unknown>
  const packs = Array.isArray(obj.packs)
    ? (obj.packs as StoredContextPack[]).filter((pack) => pack && typeof pack.id === 'string').slice(0, MAX_PACKS)
    : []
  const feedback = Array.isArray(obj.feedback)
    ? (obj.feedback as ContextFeedbackRecord[]).filter((entry) => entry && typeof entry.id === 'string').slice(-MAX_FEEDBACK)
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
          const previous = state.sourceWeights[sourceType] ?? 1
          state.sourceWeights[sourceType] = round(
            clamp(previous + delta, CONTEXT_WEIGHT_DEFAULTS.sourceMin, CONTEXT_WEIGHT_DEFAULTS.sourceMax),
          )
        }

        const termDirection =
          input.outcome === 'success' ? (usedItemIds.length > 0 ? 0.4 : -0.1) : input.outcome === 'partial' ? 0.2 : -0.4
        const termDelta = TERM_STEP * termDirection
        for (const term of pack.queryTerms) {
          const previous = state.termWeights[term] ?? 1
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
}
