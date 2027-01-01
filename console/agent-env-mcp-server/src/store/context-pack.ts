/**
 * R592: durable context pack metadata, previews and per-key/per-project limits.
 *
 * A stored pack keeps the redacted package text (needed for the console
 * preview), its SHA-256 hash, byte size, token counter, clipped sections and
 * clipped items with reasons. Limits live in the same state file; a key limit
 * can only tighten a project limit, and both override the default. State is
 * written atomically under a lock with mode 0600.
 */
import { randomBytes } from 'node:crypto'
import { dirname } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import {
  CONTEXT_PACK_DEFAULT_LIMIT,
  CONTEXT_PACK_MAX_LIMIT,
  CONTEXT_PACK_MIN_LIMIT,
  normalizeContextPackLimit,
  normalizeContextPackPeriod,
  type BuiltContextPack,
  type ContextPackClippedItem,
  type ContextPackPeriod,
  type ContextPackSectionInfo,
} from '../lib/context-pack.js'
import { withLock } from '../lib/lock.js'

export type ContextPackLimitScope = 'default' | 'key' | 'project'

export interface StoredContextPack extends BuiltContextPack {
  id: string
  createdAt: string
  limitSource: 'default' | 'project' | 'key' | 'request'
  keyId: string | null
  actor: string
  source: 'agent' | 'console' | 'cli' | 'test'
}

export interface ContextPackLimitInfo {
  before: { scope: ContextPackLimitScope; id: string | null; limit: number } | null
  after: { scope: ContextPackLimitScope; id: string | null; limit: number } | null
}

interface ContextPackState {
  version: 1
  defaultLimit?: number
  keys: Record<string, number>
  projects: Record<string, number>
  packs: StoredContextPack[]
}

const MAX_PACKS = 50
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function emptyState(): ContextPackState {
  return { version: 1, keys: {}, projects: {}, packs: [] }
}

function clampLimit(value: number): number {
  const normalized = normalizeContextPackLimit(value)
  if (normalized !== null) return normalized
  return Math.min(CONTEXT_PACK_MAX_LIMIT, Math.max(CONTEXT_PACK_MIN_LIMIT, Math.round(value) || CONTEXT_PACK_DEFAULT_LIMIT))
}

function normalizeLimitMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, number> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>).slice(0, 500)) {
    if (RESERVED_KEYS.has(key) || typeof value !== 'number' || !Number.isFinite(value)) continue
    const limit = normalizeContextPackLimit(value)
    if (limit !== null) out[key.slice(0, 120)] = limit
  }
  return out
}

function normalizeClipped(raw: unknown): ContextPackClippedItem[] {
  if (!Array.isArray(raw)) return []
  const out: ContextPackClippedItem[] = []
  for (const entry of raw.slice(0, 300)) {
    if (!entry || typeof entry !== 'object') continue
    const item = entry as Record<string, unknown>
    const section = item.section === 'handovers' || item.section === 'prompts' || item.section === 'traces' ? item.section : null
    if (!section || typeof item.id !== 'string') continue
    out.push({
      section,
      id: item.id.slice(0, 80),
      title: typeof item.title === 'string' ? item.title.slice(0, 160) : '',
      reason: item.reason === 'trimmed-to-fit' ? 'trimmed-to-fit' : 'budget',
      originalTokens: Math.max(0, Math.round(Number(item.originalTokens) || 0)),
      includedTokens: Math.max(0, Math.round(Number(item.includedTokens) || 0)),
      droppedTokens: Math.max(0, Math.round(Number(item.droppedTokens) || 0)),
    })
  }
  return out
}

function normalizeSections(raw: unknown): ContextPackSectionInfo[] {
  if (!Array.isArray(raw)) return []
  const out: ContextPackSectionInfo[] = []
  for (const entry of raw.slice(0, 3)) {
    if (!entry || typeof entry !== 'object') continue
    const item = entry as Record<string, unknown>
    const id = item.id === 'handovers' || item.id === 'prompts' || item.id === 'traces' ? item.id : null
    if (!id) continue
    out.push({
      id,
      priority: Math.max(1, Math.round(Number(item.priority) || 1)),
      candidates: Math.max(0, Math.round(Number(item.candidates) || 0)),
      included: Math.max(0, Math.round(Number(item.included) || 0)),
      clipped: Math.max(0, Math.round(Number(item.clipped) || 0)),
      tokens: Math.max(0, Math.round(Number(item.tokens) || 0)),
      minTokens: Math.max(0, Math.round(Number(item.minTokens) || 0)),
      budgetTokens: Math.max(0, Math.round(Number(item.budgetTokens) || 0)),
      budgetSharePct: Math.round((Number(item.budgetSharePct) || 0) * 100) / 100,
      demand: Math.round((Number(item.demand) || 0) * 10_000) / 10_000,
    })
  }
  return out
}

function normalizePack(raw: unknown): StoredContextPack | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.id !== 'string' || typeof obj.package !== 'string' || typeof obj.hash !== 'string') return null
  const usedTokens = Math.max(0, Math.round(Number(obj.usedTokens) || 0))
  const limitTokens = normalizeContextPackLimit(Number(obj.limitTokens)) ?? CONTEXT_PACK_DEFAULT_LIMIT
  const period = normalizeContextPackPeriod(obj.period)
  const sourceCountsRaw = obj.sourceCounts && typeof obj.sourceCounts === 'object' ? (obj.sourceCounts as Record<string, unknown>) : {}
  return {
    version: 1,
    format: 'mcp-aio/context-pack/v1',
    package: obj.package,
    hash: obj.hash.slice(0, 64),
    bytes: Math.max(0, Math.round(Number(obj.bytes) || Buffer.byteLength(obj.package, 'utf8'))),
    chars: Math.max(0, Math.round(Number(obj.chars) || obj.package.length)),
    usedTokens,
    limitTokens,
    remainingTokens: Math.max(0, limitTokens - usedTokens),
    utilizationPct: Math.round((usedTokens / limitTokens) * 10_000) / 100,
    tokenEstimate: typeof obj.tokenEstimate === 'string' && obj.tokenEstimate ? obj.tokenEstimate : 'ceil(chars/4)',
    tokensMeasured: obj.tokensMeasured === true,
    tokenizer: typeof obj.tokenizer === 'string' && obj.tokenizer ? obj.tokenizer : 'gpt-tokenizer',
    tokenizerEncoding: typeof obj.tokenizerEncoding === 'string' && obj.tokenizerEncoding ? obj.tokenizerEncoding : 'r50k_base',
    tokenizerVersion: typeof obj.tokenizerVersion === 'string' && obj.tokenizerVersion ? obj.tokenizerVersion : '4.1.2',
    ...(typeof obj.tokenEstimateReason === 'string' && obj.tokenEstimateReason ? { tokenEstimateReason: obj.tokenEstimateReason.slice(0, 300) } : {}),
    query: typeof obj.query === 'string' ? obj.query.slice(0, 300) : '',
    projectId: typeof obj.projectId === 'string' && obj.projectId ? obj.projectId.slice(0, 64) : null,
    period,
    includedItems: Math.max(0, Math.round(Number(obj.includedItems) || 0)),
    candidateItems: Math.max(0, Math.round(Number(obj.candidateItems) || 0)),
    sourceTokens: Math.max(0, Math.round(Number(obj.sourceTokens) || 0)),
    sections: normalizeSections(obj.sections),
    clippedSections: Math.max(0, Math.round(Number(obj.clippedSections) || 0)),
    clippedItems: Math.max(0, Math.round(Number(obj.clippedItems) || 0)),
    clipped: normalizeClipped(obj.clipped),
    sourceCounts: {
      handovers: Math.max(0, Math.round(Number(sourceCountsRaw.handovers) || 0)),
      prompts: Math.max(0, Math.round(Number(sourceCountsRaw.prompts) || 0)),
      traces: Math.max(0, Math.round(Number(sourceCountsRaw.traces) || 0)),
    },
    truncated: obj.truncated === true,
    allocation: {
      headerTokens: Math.max(0, Math.round(Number((obj.allocation as Record<string, unknown> | undefined)?.headerTokens) || 0)),
      sectionBudgetTokens: Math.max(0, Math.round(Number((obj.allocation as Record<string, unknown> | undefined)?.sectionBudgetTokens) || 0)),
      minShare: {
        handovers: Math.max(0, Number((obj.allocation as Record<string, any> | undefined)?.minShare?.handovers) || 0),
        prompts: Math.max(0, Number((obj.allocation as Record<string, any> | undefined)?.minShare?.prompts) || 0),
        traces: Math.max(0, Number((obj.allocation as Record<string, any> | undefined)?.minShare?.traces) || 0),
      },
      maxSingleSourceShare: Math.max(0, Number((obj.allocation as Record<string, unknown> | undefined)?.maxSingleSourceShare) || 0),
      adaptive: true,
    },
    id: obj.id.slice(0, 80),
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : '',
    limitSource:
      obj.limitSource === 'key' || obj.limitSource === 'request' || obj.limitSource === 'project' ? obj.limitSource : 'default',
    keyId: typeof obj.keyId === 'string' && obj.keyId ? obj.keyId.slice(0, 120) : null,
    actor: typeof obj.actor === 'string' ? obj.actor.slice(0, 120) : 'operator',
    source:
      obj.source === 'agent' || obj.source === 'console' || obj.source === 'cli' || obj.source === 'test'
        ? obj.source
        : 'console',
  }
}

function normalizeState(raw: unknown): ContextPackState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyState()
  const obj = raw as Record<string, unknown>
  const packs = Array.isArray(obj.packs)
    ? obj.packs
        .map(normalizePack)
        .filter((pack): pack is StoredContextPack => pack !== null)
        .slice(0, MAX_PACKS)
    : []
  const defaultLimit = typeof obj.defaultLimit === 'number' ? normalizeContextPackLimit(obj.defaultLimit) : null
  return {
    version: 1,
    ...(defaultLimit !== null ? { defaultLimit } : {}),
    keys: normalizeLimitMap(obj.keys),
    projects: normalizeLimitMap(obj.projects),
    packs,
  }
}

export class ContextPackStore {
  readonly filePath: string
  private readonly lockDir: string

  constructor(filePath: string) {
    this.filePath = filePath
    this.lockDir = dirname(filePath)
  }

  async init(): Promise<void> {
    await ensureDir(this.lockDir)
  }

  private async load(): Promise<ContextPackState> {
    const raw = await readTextFile(this.filePath)
    if (!raw) return emptyState()
    try {
      return normalizeState(JSON.parse(raw))
    } catch {
      return emptyState()
    }
  }

  private async save(state: ContextPackState): Promise<void> {
    await this.init()
    await writeFileAtomic(this.filePath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 })
  }

  async limits(defaultLimit = CONTEXT_PACK_DEFAULT_LIMIT): Promise<{
    defaultLimit: number
    defaultOverride: number | null
    keys: Record<string, number>
    projects: Record<string, number>
  }> {
    const state = await this.load()
    return {
      defaultLimit: state.defaultLimit ?? clampLimit(defaultLimit),
      defaultOverride: state.defaultLimit ?? null,
      keys: { ...state.keys },
      projects: { ...state.projects },
    }
  }

  async resolveLimit(
    defaultLimit: number,
    input: { keyId?: string | null; projectId?: string | null; requested?: number | null },
  ): Promise<{
    limitTokens: number
    baseLimit: number
    source: 'default' | 'project' | 'key' | 'request'
    requested: number | null
    keyLimit: number | null
    projectLimit: number | null
    defaultLimit: number
  }> {
    const state = await this.load()
    const fallback = state.defaultLimit ?? clampLimit(defaultLimit)
    const keyId = typeof input.keyId === 'string' && input.keyId.trim() ? input.keyId.trim().slice(0, 120) : ''
    const projectId = typeof input.projectId === 'string' && input.projectId.trim() ? input.projectId.trim().slice(0, 120) : ''
    const keyLimit = keyId && Object.prototype.hasOwnProperty.call(state.keys, keyId) ? state.keys[keyId]! : null
    const projectLimit =
      projectId && Object.prototype.hasOwnProperty.call(state.projects, projectId) ? state.projects[projectId]! : null
    let baseLimit = fallback
    let source: 'default' | 'project' | 'key' = 'default'
    if (projectLimit !== null) {
      baseLimit = projectLimit
      source = 'project'
    }
    if (keyLimit !== null && (projectLimit === null || keyLimit < baseLimit)) {
      baseLimit = keyLimit
      source = 'key'
    }
    let limitTokens = baseLimit
    let finalSource: 'default' | 'project' | 'key' | 'request' = source
    const requested = input.requested !== undefined && input.requested !== null ? normalizeContextPackLimit(input.requested) : null
    if (requested !== null && requested < baseLimit) {
      limitTokens = requested
      finalSource = 'request'
    }
    return {
      limitTokens,
      baseLimit,
      source: finalSource,
      requested,
      keyLimit,
      projectLimit,
      defaultLimit: fallback,
    }
  }

  async setLimit(input: {
    scope: ContextPackLimitScope
    id?: string | null
    limit: number
  }): Promise<ContextPackLimitInfo & { limits: Awaited<ReturnType<ContextPackStore['limits']>> }> {
    const limit = normalizeContextPackLimit(input.limit)
    if (limit === null) {
      throw new Error(`limit must be an integer between ${CONTEXT_PACK_MIN_LIMIT} and ${CONTEXT_PACK_MAX_LIMIT}`)
    }
    const id = input.scope === 'default' ? null : (input.id ?? '').trim().slice(0, 120) || null
    if (input.scope !== 'default' && !id) throw new Error('id is required for key and project limits')
    return withLock(this.lockDir, 'context-pack-state', async () => {
      const state = await this.load()
      let before: ContextPackLimitInfo['before'] = null
      if (input.scope === 'default') before = state.defaultLimit ? { scope: 'default', id: null, limit: state.defaultLimit } : null
      else if (id) {
        const map = input.scope === 'key' ? state.keys : state.projects
        if (Object.prototype.hasOwnProperty.call(map, id)) before = { scope: input.scope, id, limit: map[id]! }
      }
      if (input.scope === 'default') state.defaultLimit = limit
      else if (input.scope === 'key' && id && !RESERVED_KEYS.has(id)) state.keys[id] = limit
      else if (input.scope === 'project' && id && !RESERVED_KEYS.has(id)) state.projects[id] = limit
      await this.save(state)
      return {
        before,
        after: { scope: input.scope, id, limit },
        limits: { defaultLimit: state.defaultLimit ?? CONTEXT_PACK_DEFAULT_LIMIT, defaultOverride: state.defaultLimit ?? null, keys: { ...state.keys }, projects: { ...state.projects } },
      }
    })
  }

  async deleteLimit(input: {
    scope: ContextPackLimitScope
    id?: string | null
  }): Promise<ContextPackLimitInfo & { limits: Awaited<ReturnType<ContextPackStore['limits']>> }> {
    const id = input.scope === 'default' ? null : (input.id ?? '').trim().slice(0, 120) || null
    if (input.scope !== 'default' && !id) throw new Error('id is required for key and project limits')
    return withLock(this.lockDir, 'context-pack-state', async () => {
      const state = await this.load()
      let before: ContextPackLimitInfo['before'] = null
      if (input.scope === 'default') {
        if (state.defaultLimit) before = { scope: 'default', id: null, limit: state.defaultLimit }
        delete state.defaultLimit
      } else if (input.scope === 'key' && id) {
        if (Object.prototype.hasOwnProperty.call(state.keys, id)) before = { scope: 'key', id, limit: state.keys[id]! }
        delete state.keys[id]
      } else if (input.scope === 'project' && id) {
        if (Object.prototype.hasOwnProperty.call(state.projects, id)) before = { scope: 'project', id, limit: state.projects[id]! }
        delete state.projects[id]
      }
      await this.save(state)
      return {
        before,
        after: null,
        limits: { defaultLimit: state.defaultLimit ?? CONTEXT_PACK_DEFAULT_LIMIT, defaultOverride: state.defaultLimit ?? null, keys: { ...state.keys }, projects: { ...state.projects } },
      }
    })
  }

  async savePack(
    built: BuiltContextPack,
    meta: {
      limitSource: StoredContextPack['limitSource']
      keyId?: string | null
      actor?: string | null
      source?: StoredContextPack['source']
    },
  ): Promise<StoredContextPack> {
    return withLock(this.lockDir, 'context-pack-state', async () => {
      const state = await this.load()
      const pack: StoredContextPack = {
        ...built,
        id: `cpack_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`,
        createdAt: new Date().toISOString(),
        limitSource: meta.limitSource,
        keyId: meta.keyId ? meta.keyId.slice(0, 120) : null,
        actor: (meta.actor ?? 'operator').slice(0, 120),
        source: meta.source ?? 'console',
      }
      state.packs = [pack, ...state.packs].slice(0, MAX_PACKS)
      await this.save(state)
      return pack
    })
  }

  async listPacks(options?: {
    projectId?: string | null
    fromMs?: number | null
    toMs?: number | null
    limit?: number
  }): Promise<StoredContextPack[]> {
    const state = await this.load()
    const limit = Math.max(1, Math.min(options?.limit ?? 20, MAX_PACKS))
    const projectId = options?.projectId?.trim() || null
    return state.packs
      .filter((pack) => {
        if (projectId && pack.projectId !== projectId) return false
        const at = Date.parse(pack.createdAt)
        if (options?.fromMs !== undefined && options?.fromMs !== null && (!Number.isFinite(at) || at < options.fromMs)) return false
        if (options?.toMs !== undefined && options?.toMs !== null && (!Number.isFinite(at) || at > options.toMs)) return false
        return true
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
      .slice(0, limit)
  }

  async getPack(id: string): Promise<StoredContextPack | null> {
    const state = await this.load()
    return state.packs.find((pack) => pack.id === id) ?? null
  }
}
