/**
 * R54: local usage learning.
 *
 * Counts tool calls and tool_search queries inside AGENT_ENV_HOME, keeps a
 * small decaying weight for ranking and a pinned list for the gateway profile,
 * and builds the "where tokens are burned" report. Nothing leaves the machine.
 *
 * The store is bounded: a fixed number of tools, query classes and pending
 * searches, a byte cap, a TTL and an off switch (AGENT_ENV_USAGE_LEARNING=0).
 */
import { createHash, randomBytes } from 'node:crypto'
import { dirname } from 'node:path'

import { byteLimitFromEnv, FileTooLargeError, readTextFileCapped } from '../lib/bounded-read.js'
import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { MEASURED_SCHEMA_TOKENS } from '../lib/schema-tokens.generated.js'

// submit_feedback is bookkeeping, not a task step; it must not steer ranking or hints.
export const USAGE_META_TOOLS = new Set(['tool_search', 'tool_describe', 'tool_dispatch', 'code_mode_exec', 'submit_feedback'])
export const USAGE_PENDING_TTL_MS = 5 * 60_000
const MAX_TOOLS = 400
const MAX_QUERIES = 200
const MAX_PENDING = 40
const MAX_ZERO_QUERIES = 30
const MAX_RECENT = 50
const MAX_CLASS_TOOLS = 30
const MAX_TRANSITIONS = 400
const MAX_FAILURE_PAIRS = 400
const MAX_SEARCH_WINDOWS = 64

export const FAILURE_KINDS = ['unknown_tool', 'invalid_arguments', 'missing_field', 'wrong_type'] as const
export type FailureKind = (typeof FAILURE_KINDS)[number]

export const DEFAULT_HINT_MIN_OBSERVATIONS = 5
export const DEFAULT_HINT_LEAD_RATIO = 1.5
export const DEFAULT_TASK_GAP_MS = 5 * 60_000
export const DEFAULT_SEARCH_HINT_MIN_CALLS = 3
export const DEFAULT_SEARCH_HINT_TOKEN_RATIO = 1
export const DEFAULT_CALLER_WARMUP_OBSERVATIONS = 5
export const DEFAULT_MAX_CALLER_SPACES = 32
const MAX_CALLER_PINS = 5

export type SearchOutcome = 'top1' | 'top3' | 'later' | 'none'

export interface UsageLearningSettings {
  enabled: boolean
  ranking: boolean
  rankingWeight: number
  decayHalfLifeMs: number
  ttlMs: number
  maxBytes: number
  pinLimit: number
  /** R63: attach small next-step hints to successful results. Default true. */
  hints?: boolean
  /** Minimum decayed observations for a hinted pair. Default 5. */
  hintMinObservations?: number
  /** A hinted tool must lead the next candidate by this ratio. Default 1.5. */
  hintLeadRatio?: number
  /** Calls farther apart than this start a new task. Default 5 minutes. */
  taskGapMs?: number
  /** R127: global keeps one shared store; caller isolates ranking per token hash. */
  scope?: 'global' | 'caller'
  /** Minimum successful calls of one tool in a caller space before it ranks on its own. */
  callerWarmupObservations?: number
  /** LRU cap for caller spaces; the least recently used space is dropped. */
  maxCallerSpaces?: number
  /** R152: attach next_step after tool_search when search cost crosses the numeric threshold. Default true. */
  searchHint?: boolean
  /** R152: tool_search calls without a successful tool_dispatch before the hint. Default 3. */
  searchHintMinCalls?: number
  /** R152: hint when searchTokens > schemaSavedTokens * ratio. Default 1. */
  searchHintTokenRatio?: number
}

export interface TransitionEntry {
  from: string
  to: string
  count: number
  weight: number
  updatedAt: string
  /** R72: observations added in this process (not loaded from the file). */
  processCount: number
  /** R72: observations loaded from the file at startup. */
  persistedCount: number
}

interface StepSession {
  scopeKey?: string
  tool: string
  ts: number
  hint?: string[]
}

interface StepInput {
  tool: string
  isError: boolean
  showHint?: boolean
  sessionId?: string | null
  now?: number
}

export interface HintStatsEntry {
  shown: number
  followed: number
  missed: number
  expired: number
  updatedAt: string
}

export interface NextHintItem {
  tool: string
  p: number
  n: number
}

export interface NextHint {
  next_likely: NextHintItem[]
}

export interface ToolUsageEntry {
  tool: string
  calls: number
  inputRequests?: number
  errors: number
  resultTokens: number
  lastUsed: string | null
  /** Decaying usage weight; incremented on successful calls and decayed on use. */
  usageWeight: number
  /** Decaying weight of calls that picked this tool after a search. */
  selectedWeight: number
  /** Decaying weight of searches that showed this tool but never called it. */
  rejectedWeight: number
  weightUpdatedAt: string | null
}

export interface ClassToolWeight {
  picks: number
  rejects: number
  updatedAt: string
}

export interface QueryClassEntry {
  classKey: string
  queries: number
  zeroResults: number
  top1: number
  top3: number
  later: number
  none: number
  lastSeen: string
  toolWeights: Record<string, ClassToolWeight>
}

export interface PendingSearch {
  scopeKey?: string
  id: string
  ts: number
  classKey: string
  query: string
  matches: string[]
}

export interface RecentQueryEntry {
  query: string
  classKey: string
  ts: string
  outcome: SearchOutcome
  chosen: string | null
}

export interface ZeroQueryEntry {
  query: string
  classKey: string
  ts: string
}

export interface FailureCounterEntry {
  count: number
  hinted: number
  lastSeen: string
}

export interface FailurePairEntry extends FailureCounterEntry {
  kind: FailureKind
  tool: string
  queryClass: string | null
}

export interface SearchWindowEntry {
  searchCalls: number
  describeCalls: number
  dispatchCalls: number
  dispatchSuccesses: number
  searchTokens: number
  schemaSavedTokens: number
  hintShown: number
  lastSeen: string
}

export interface SearchOverheadReport {
  /** R152: this block is a measurement, not ranking input. */
  measurementOnly: true
  note: string
  windows: number
  searchCalls: number
  describeCalls: number
  dispatchCalls: number
  dispatchSuccesses: number
  searchTokens: number
  schemaSavedTokens: number
  overheadRatio: number
  searchTokensPctOfSaved: number
  dispatchSuccessPct: number
  hintShown: number
  threshold: { enabled: boolean; minCalls: number; tokenRatio: number }
  byWindow: Array<{
    window: string
    searchCalls: number
    describeCalls: number
    dispatchCalls: number
    dispatchSuccesses: number
    searchTokens: number
    schemaSavedTokens: number
    overheadRatio: number
    searchTokensPctOfSaved: number
    hintShown: number
    lastSeen: string
  }>
}

export interface UsageLearningState {
  version: 1
  updatedAt: string
  config: {
    rankingWeight: number
    decayHalfLifeMs: number
    ttlMs: number
    pinLimit: number
  }
  tools: Record<string, ToolUsageEntry>
  queries: Record<string, QueryClassEntry>
  pending: PendingSearch[]
  zeroQueries: ZeroQueryEntry[]
  recentQueries: RecentQueryEntry[]
  transitions: Record<string, TransitionEntry>
  hintStats: HintStatsEntry
  /** R72: last successful call and pending hint survive a process restart. */
  stepSessions: StepSession[]
  callsTotal: number
  queriesTotal: number
  /** R69: all failed calls ever (never pruned); the per-pair rows follow the TTL. */
  failureTotal: number
  failureHintedTotal: number
  failureByKind: Record<string, FailureCounterEntry>
  failureByTool: Record<string, FailureCounterEntry>
  failurePairs: Record<string, FailurePairEntry>
  /** R152: anonymous per-session/window search cost counters; no query text. */
  searchWindows: Record<string, SearchWindowEntry>
}

export interface CallerSpaceEntry {
  updatedAt: string
  state: UsageLearningState
}

export interface UsageRankingProvider {
  /** Caller profiles fall back to the full global ranking when no candidate has relevant feedback. */
  globalFallback?: () => UsageRankingProvider
  /** With a query class, require positive caller feedback for that class as well as warmup. */
  hasPersonalHistory?: (toolName: string, queryClass?: string) => boolean
  /** Small decaying bonus for a matching tool, negative for rejected ones. */
  boost: (toolName: string, queryClass: string) => number
  /** Up to pinLimit most used tools, in order; only filled for the gateway profile. */
  pinned: string[]
}

export interface UsageReportTool {
  tool: string
  calls: number
  inputRequests?: number
  errors: number
  resultTokens: number
  avgResultTokens: number
  lastUsed: string | null
  weight: number
}

export interface UsageLearningReport {
  generatedAt: string
  enabled: boolean
  rankingEnabled: boolean
  file: string
  config: {
    rankingWeight: number
    decayHalfLifeMs: number
    ttlMs: number
    maxBytes: number
    pinLimit: number
    scope: 'global' | 'caller'
  }
  totals: {
    toolsUsed: number
    calls: number
    queries: number
    zeroResultQueries: number
    top1: number
    top3: number
    later: number
    none: number
  }
  topTokenTools: UsageReportTool[]
  usage: UsageReportTool[]
  zeroHitQueries: Array<{ query: string; ts: string }>
  neverUsedTools: string[]
  queryClasses: QueryClassEntry[]
  recentQueries: RecentQueryEntry[]
  ranking: {
    pinned: string[]
    weight: number
    decayHalfLifeMs: number
  }
  transitions: {
    totalPairs: number
    sources: {
      process: number
      persisted: number
      mixed: number
      processObservations: number
      persistedObservations: number
    }
    pairs: Array<{
      from: string
      to: string
      count: number
      weight: number
      share: number
      lastSeen: string
      source: 'process' | 'persisted' | 'mixed'
      processCount: number
      persistedCount: number
    }>
    hint: {
      enabled: boolean
      minObservations: number
      leadRatio: number
      maxGapMs: number
      shown: number
      followed: number
      missed: number
      expired: number
      followedRate: number
      /** Upper-bound proxy: each followed hint is assumed to replace one wrong step. */
      estimatedStepsSaved: number
    }
  }
  failures: {
    total: number
    inTtl: number
    withHint: number
    withHintTotal: number
    byKind: Record<FailureKind, number>
    byTool: Array<{ tool: string; count: number; hinted: number; lastSeen: string }>
    pairs: Array<{
      kind: FailureKind
      tool: string
      queryClass: string | null
      count: number
      hinted: number
      lastSeen: string
    }>
    example: {
      kind: FailureKind
      tool: string
      queryClass: string | null
      count: number
      description: string
    } | null
  }
  searchOverhead: SearchOverheadReport
}

function emptyState(settings: UsageLearningSettings, now: number): UsageLearningState {
  return {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    config: {
      rankingWeight: settings.rankingWeight,
      decayHalfLifeMs: settings.decayHalfLifeMs,
      ttlMs: settings.ttlMs,
      pinLimit: settings.pinLimit,
    },
    tools: {},
    queries: {},
    pending: [],
    zeroQueries: [],
    recentQueries: [],
    transitions: {},
    hintStats: { shown: 0, followed: 0, missed: 0, expired: 0, updatedAt: new Date(now).toISOString() },
    stepSessions: [],
    callsTotal: 0,
    queriesTotal: 0,
    failureTotal: 0,
    failureHintedTotal: 0,
    failureByKind: {},
    failureByTool: {},
    failurePairs: {},
    searchWindows: {},
  }
}

function successfulCalls(stats: ToolUsageEntry | undefined): number {
  return stats ? Math.max(0, stats.calls - stats.errors - (stats.inputRequests ?? 0)) : 0
}

function newToolStats(tool: string): ToolUsageEntry {
  return {
    tool,
    calls: 0,
    errors: 0,
    resultTokens: 0,
    lastUsed: null,
    usageWeight: 0,
    selectedWeight: 0,
    rejectedWeight: 0,
    weightUpdatedAt: null,
  }
}

function schemaSavedTokensForFixedProfile(): number {
  const fixedTokens = MEASURED_SCHEMA_TOKENS.coding?.tokens ?? 0
  const gatewayTokens = MEASURED_SCHEMA_TOKENS.gateway?.tokens ?? 0
  return Math.max(0, Math.round(fixedTokens - gatewayTokens))
}

function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}\u2026` : clean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export class UsageLearningStore {
  private state: UsageLearningState
  private settings: UsageLearningSettings
  private dirty = false
  private callerDirty = false
  private flushTimer: NodeJS.Timeout | null = null
  private closed = false
  private loaded = false
  private inCallerSpace = false
  private globalStateRef: UsageLearningState | null = null
  private readonly callerSpaces = new Map<string, CallerSpaceEntry>()
  private readonly nowFn: () => number
  private readonly callerIdFn: (() => string | null) | null
  private readonly searchSession?: () => string | null | undefined
  readonly callerFilePath: string

  constructor(
    readonly filePath: string,
    settings: UsageLearningSettings,
    options?: { now?: () => number; callerId?: () => string | null; callerFile?: string; searchSession?: () => string | null | undefined },
  ) {
    this.settings = { ...settings }
    this.nowFn = options?.now ?? (() => Date.now())
    this.callerIdFn = options?.callerId ?? null
    this.searchSession = options?.searchSession
    this.callerFilePath = options?.callerFile ?? callerFileFor(filePath)
    this.state = emptyState(settings, this.nowFn())
  }

  get scope(): 'global' | 'caller' {
    return this.settings.scope === 'caller' ? 'caller' : 'global'
  }

  get callerWarmupObservations(): number {
    return Math.max(1, this.settings.callerWarmupObservations ?? DEFAULT_CALLER_WARMUP_OBSERVATIONS)
  }

  get maxCallerSpaces(): number {
    return Math.max(1, this.settings.maxCallerSpaces ?? DEFAULT_MAX_CALLER_SPACES)
  }

  get enabled(): boolean {
    return this.settings.enabled
  }

  get rankingEnabled(): boolean {
    return this.settings.enabled && this.settings.ranking
  }

  get hintsEnabled(): boolean {
    return this.settings.enabled && this.settings.hints !== false
  }

  get hintMinObservations(): number {
    return Math.max(1, this.settings.hintMinObservations ?? DEFAULT_HINT_MIN_OBSERVATIONS)
  }

  get hintLeadRatio(): number {
    return Math.max(1, this.settings.hintLeadRatio ?? DEFAULT_HINT_LEAD_RATIO)
  }

  get taskGapMs(): number {
    return Math.max(1_000, this.settings.taskGapMs ?? DEFAULT_TASK_GAP_MS)
  }

  get searchHintEnabled(): boolean {
    return this.settings.enabled && this.settings.searchHint !== false
  }

  get searchHintMinCalls(): number {
    return Math.max(1, Math.floor(this.settings.searchHintMinCalls ?? DEFAULT_SEARCH_HINT_MIN_CALLS))
  }

  get searchHintTokenRatio(): number {
    const value = Number(this.settings.searchHintTokenRatio ?? DEFAULT_SEARCH_HINT_TOKEN_RATIO)
    return Number.isFinite(value) && value >= 0 ? value : DEFAULT_SEARCH_HINT_TOKEN_RATIO
  }

  private now(): number {
    return this.nowFn()
  }

  private iso(ts: number): string {
    return new Date(ts).toISOString()
  }

  private decay(weight: number, updatedAt: string | null | undefined, now: number): number {
    if (!weight) return 0
    if (!updatedAt) return andDecayFallback(weight)
    const at = Date.parse(updatedAt)
    if (!Number.isFinite(at)) return weight
    const age = Math.max(0, now - at)
    const halfLife = Math.max(1, this.settings.decayHalfLifeMs)
    return weight * Math.pow(0.5, age / halfLife)
  }

  private bumpToolWeight(
    stats: ToolUsageEntry,
    field: 'usageWeight' | 'selectedWeight' | 'rejectedWeight',
    now: number,
  ): void {
    // All three weights share one timestamp. Advance them together before
    // counting the new observation, including when a call resolves a search.
    const factor = this.decay(1, stats.weightUpdatedAt, now)
    stats.usageWeight *= factor
    stats.selectedWeight *= factor
    stats.rejectedWeight *= factor
    stats[field] = Math.min(1000, stats[field] + 1)
    stats.weightUpdatedAt = this.iso(now)
  }

  /** Load the JSON file once. A broken file is ignored, never fatal. */
  async init(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    if (!this.settings.enabled) return
    try {
      const raw = await readTextFileCapped(
        this.filePath,
        Math.max(1024, this.settings.maxBytes),
        'AGENT_ENV_USAGE_LEARNING_MAX_BYTES',
      )
      if (raw !== null) {
        const loaded = this.parseState(JSON.parse(raw) as unknown)
        if (loaded) {
          this.state = loaded
          this.pruneExpired(this.now())
          this.enforceLimits()
        }
      }
    } catch (error) {
      if (error instanceof FileTooLargeError) {
        this.loaded = false
        throw error
      }
      // No file or a damaged file: start empty. Usage data is advisory.
    }
    if (this.scope === 'caller') await this.initCallerSpaces()
  }

  private async initCallerSpaces(): Promise<void> {
    try {
      const raw = await readTextFileCapped(
        this.callerFilePath,
        this.callerByteLimit(),
        'AGENT_ENV_USAGE_LEARNING_CALLER_MAX_BYTES',
      )
      if (raw === null) return
      const parsed = JSON.parse(raw) as unknown
      if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.spaces)) return
      this.callerSpaces.clear()
      for (const [key, value] of Object.entries(parsed.spaces)) {
        if (!/^[a-f0-9]{64}$/.test(key) || !isRecord(value)) continue
        const state = this.parseState(value.state)
        if (!state) continue
        const updatedAt = typeof value.updatedAt === 'string' ? value.updatedAt : state.updatedAt
        this.callerSpaces.set(key, { updatedAt, state })
      }
      // Prune expired rows and enforce the LRU cap on load.
      const now = this.now()
      for (const [key, space] of [...this.callerSpaces.entries()]) {
        this.runOnState(space.state, () => {
          this.pruneExpired(now)
          this.enforceLimits()
        })
        if (this.stateIsEmpty(space.state)) this.callerSpaces.delete(key)
      }
      this.enforceCallerSpaceCap()
    } catch (error) {
      if (error instanceof FileTooLargeError) throw error
      // Missing or damaged caller file: start with no caller spaces.
    }
  }

  private parseState(parsed: unknown): UsageLearningState | null {
    if (isRecord(parsed) && parsed.version === 1) {
        const tools: Record<string, ToolUsageEntry> = {}
        if (isRecord(parsed.tools)) {
          for (const [name, value] of Object.entries(parsed.tools)) {
            if (!isRecord(value)) continue
            tools[name] = {
              tool: name,
              calls: Number(value.calls) || 0,
              errors: Number(value.errors) || 0,
              ...(Number.isSafeInteger(value.inputRequests) && Number(value.inputRequests) > 0
                ? { inputRequests: Number(value.inputRequests) } : {}),
              resultTokens: Number(value.resultTokens) || 0,
              lastUsed: typeof value.lastUsed === 'string' ? value.lastUsed : null,
              usageWeight: Number(value.usageWeight) || 0,
              selectedWeight: Number(value.selectedWeight) || 0,
              rejectedWeight: Number(value.rejectedWeight) || 0,
              weightUpdatedAt: typeof value.weightUpdatedAt === 'string' ? value.weightUpdatedAt : null,
            }
          }
        }
        const queries: Record<string, QueryClassEntry> = {}
        if (isRecord(parsed.queries)) {
          for (const [key, value] of Object.entries(parsed.queries)) {
            if (!isRecord(value)) continue
            const toolWeights: Record<string, ClassToolWeight> = {}
            if (isRecord(value.toolWeights)) {
              for (const [tool, w] of Object.entries(value.toolWeights)) {
                if (!isRecord(w)) continue
                toolWeights[tool] = {
                  picks: Number(w.picks) || 0,
                  rejects: Number(w.rejects) || 0,
                  updatedAt: typeof w.updatedAt === 'string' ? w.updatedAt : this.iso(this.now()),
                }
              }
            }
            queries[key] = {
              classKey: key,
              queries: Number(value.queries) || 0,
              zeroResults: Number(value.zeroResults) || 0,
              top1: Number(value.top1) || 0,
              top3: Number(value.top3) || 0,
              later: Number(value.later) || 0,
              none: Number(value.none) || 0,
              lastSeen: typeof value.lastSeen === 'string' ? value.lastSeen : this.iso(this.now()),
              toolWeights,
            }
          }
        }
        const pending: PendingSearch[] = []
        if (Array.isArray(parsed.pending)) {
          for (const item of parsed.pending) {
            if (!isRecord(item) || typeof item.classKey !== 'string' || !Array.isArray(item.matches)) continue
            pending.push({
              ...(typeof item.scopeKey === 'string' && /^[a-f0-9]{64}$/.test(item.scopeKey) ? { scopeKey: item.scopeKey } : {}),
              id: typeof item.id === 'string' ? item.id : `srch_${randomBytes(4).toString('hex')}`,
              ts: Number(item.ts) || this.now(),
              classKey: item.classKey,
              query: typeof item.query === 'string' ? item.query : '',
              matches: item.matches.filter((name): name is string => typeof name === 'string').slice(0, 8),
            })
          }
        }
        const zeroQueries: ZeroQueryEntry[] = Array.isArray(parsed.zeroQueries)
          ? parsed.zeroQueries
              .filter((item): item is Record<string, unknown> => isRecord(item) && typeof item.query === 'string')
              .map((item) => ({
                query: item.query as string,
                classKey: typeof item.classKey === 'string' ? item.classKey : 'general',
                ts: typeof item.ts === 'string' ? item.ts : this.iso(this.now()),
              }))
          : []
        const recentQueries: RecentQueryEntry[] = Array.isArray(parsed.recentQueries)
          ? parsed.recentQueries
              .filter((item): item is Record<string, unknown> => isRecord(item) && typeof item.query === 'string')
              .map((item) => ({
                query: item.query as string,
                classKey: typeof item.classKey === 'string' ? item.classKey : 'general',
                ts: typeof item.ts === 'string' ? item.ts : this.iso(this.now()),
                outcome: normalizeOutcome(item.outcome),
                chosen: typeof item.chosen === 'string' ? item.chosen : null,
              }))
          : []
        const transitions: Record<string, TransitionEntry> = {}
        if (isRecord(parsed.transitions)) {
          for (const [key, value] of Object.entries(parsed.transitions)) {
            if (!isRecord(value) || typeof value.from !== 'string' || typeof value.to !== 'string') continue
            const count = Number(value.count) || 0
            transitions[key] = {
              from: value.from,
              to: value.to,
              count,
              weight: Number(value.weight) || 0,
              updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : this.iso(this.now()),
              // R72: everything loaded from the file is persisted history; new
              // observations in this process are counted separately.
              processCount: 0,
              persistedCount: count,
            }
          }
        }
        // A legacy cursor has no owner and can only continue in the unscoped stream.
        const legacy = isRecord(parsed.lastSuccess) ? parsed.lastSuccess : null
        const legacyHint = isRecord(parsed.pendingHint) ? parsed.pendingHint : null
        const rows = Array.isArray(parsed.stepSessions) ? parsed.stepSessions :
          legacy ? [{ ...legacy, hint: legacyHint?.tools }] : []
        const stepSessions: StepSession[] = []
        for (const row of rows.slice(-MAX_SEARCH_WINDOWS)) {
          if (!isRecord(row) || typeof row.tool !== 'string' || !Number.isFinite(row.ts)) continue
          if (row.scopeKey !== undefined && (typeof row.scopeKey !== 'string' || !/^[a-f0-9]{64}$/.test(row.scopeKey))) continue
          stepSessions.push({
            scopeKey: row.scopeKey, tool: row.tool, ts: Number(row.ts),
            hint: Array.isArray(row.hint) ? row.hint.filter((name): name is string => typeof name === 'string').slice(0, 2) : undefined,
          })
        }
        const rawHints = isRecord(parsed.hintStats) ? parsed.hintStats : {}
        const hintStats: HintStatsEntry = {
          shown: Number(rawHints.shown) || 0,
          followed: Number(rawHints.followed) || 0,
          missed: Number(rawHints.missed) || 0,
          expired: Number(rawHints.expired) || 0,
          updatedAt: typeof rawHints.updatedAt === 'string' ? rawHints.updatedAt : this.iso(this.now()),
        }
        const failureByKind: Record<string, FailureCounterEntry> = {}
        const loadCounters = (source: unknown, target: Record<string, FailureCounterEntry>) => {
          if (!isRecord(source)) return
          for (const [key, item] of Object.entries(source)) {
            if (!isRecord(item)) continue
            target[key] = {
              count: Number(item.count) || 0,
              hinted: Number(item.hinted) || 0,
              lastSeen: typeof item.lastSeen === 'string' ? item.lastSeen : this.iso(this.now()),
            }
          }
        }
        loadCounters(parsed.failureByKind, failureByKind)
        const failureByTool: Record<string, FailureCounterEntry> = {}
        loadCounters(parsed.failureByTool, failureByTool)
        const failurePairs: Record<string, FailurePairEntry> = {}
        if (isRecord(parsed.failurePairs)) {
          for (const [key, item] of Object.entries(parsed.failurePairs)) {
            if (!isRecord(item) || typeof item.kind !== 'string' || typeof item.tool !== 'string') continue
            if (!(FAILURE_KINDS as readonly string[]).includes(item.kind)) continue
            failurePairs[key] = {
              kind: item.kind as FailureKind,
              tool: item.tool,
              queryClass: typeof item.queryClass === 'string' ? item.queryClass : null,
              count: Number(item.count) || 0,
              hinted: Number(item.hinted) || 0,
              lastSeen: typeof item.lastSeen === 'string' ? item.lastSeen : this.iso(this.now()),
            }
          }
        }
        const searchWindows: Record<string, SearchWindowEntry> = {}
        if (isRecord(parsed.searchWindows)) {
          for (const [key, item] of Object.entries(parsed.searchWindows)) {
            if (!/^[a-f0-9]{16}$/.test(key) && key !== 'anonymous') continue
            if (!isRecord(item)) continue
            searchWindows[key] = {
              searchCalls: Number(item.searchCalls) || 0,
              describeCalls: Number(item.describeCalls) || 0,
              dispatchCalls: Number(item.dispatchCalls) || 0,
              dispatchSuccesses: Number(item.dispatchSuccesses) || 0,
              searchTokens: Number(item.searchTokens) || 0,
              schemaSavedTokens: Number(item.schemaSavedTokens) || 0,
              hintShown: Number(item.hintShown) || 0,
              lastSeen: typeof item.lastSeen === 'string' ? item.lastSeen : this.iso(this.now()),
            }
          }
        }
        return {
          version: 1,
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : this.iso(this.now()),
          config: {
            rankingWeight: this.settings.rankingWeight,
            decayHalfLifeMs: this.settings.decayHalfLifeMs,
            ttlMs: this.settings.ttlMs,
            pinLimit: this.settings.pinLimit,
          },
          tools,
          queries,
          pending,
          zeroQueries,
          recentQueries,
          transitions,
          hintStats,
          stepSessions,
          callsTotal: Number(parsed.callsTotal) || 0,
          queriesTotal: Number(parsed.queriesTotal) || 0,
          failureTotal: Number(parsed.failureTotal) || 0,
          failureHintedTotal: Number(parsed.failureHintedTotal) || 0,
          failureByKind,
          failureByTool,
          failurePairs,
          searchWindows,
        }
    }
    return null
  }

  /**
   * R69: record one failed call by kind and target. No argument text and no
   * user value is stored: `tool` is the tool name (or `tool_search`), and
   * `queryClass` is the R54 keyword class, never the raw query.
   */
  recordFailure(input: {
    kind: FailureKind
    tool: string
    queryClass?: string | null
    hinted?: boolean
    now?: number
  }): void {
    if (!this.settings.enabled) return
    if (!(FAILURE_KINDS as readonly string[]).includes(input.kind)) return
    const tool = sanitizeFailureLabel(input.tool) || 'unknown'
    const queryClass = input.tool === 'tool_search' && input.queryClass ? truncate(input.queryClass, 80) : null
    const now = input.now ?? this.now()
    this.pruneExpired(now)
    const ts = this.iso(now)
    const bump = (target: Record<string, FailureCounterEntry>, key: string) => {
      const current = target[key] ?? { count: 0, hinted: 0, lastSeen: ts }
      current.count += 1
      if (input.hinted) current.hinted += 1
      current.lastSeen = ts
      target[key] = current
    }
    bump(this.state.failureByKind, input.kind)
    bump(this.state.failureByTool, tool)
    const pairKey = `${input.kind}|${tool}|${queryClass ?? ''}`
    const pair = this.state.failurePairs[pairKey] ?? {
      kind: input.kind,
      tool,
      queryClass,
      count: 0,
      hinted: 0,
      lastSeen: ts,
    }
    pair.count += 1
    if (input.hinted) pair.hinted += 1
    pair.lastSeen = ts
    this.state.failurePairs[pairKey] = pair
    this.state.failureTotal += 1
    if (input.hinted) this.state.failureHintedTotal += 1
    this.enforceLimits()
    this.touch()
  }

  /** Record one tool call. Meta gateway tools are counted but never resolve a search. */
  recordToolCall(input: {
    tool: string
    isError?: boolean
    inputRequired?: boolean
    resultTokens?: number
    sessionId?: string | null
    now?: number
  }): void {
    if (!this.settings.enabled) return
    this.recordToolCallCore(input)
    const caller = this.resolveCallerKey()
    if (!caller) return
    this.withCallerSpace(caller, () => this.recordToolCallCore(input), input.now)
  }

  private recordToolCallCore(input: {
    tool: string
    isError?: boolean
    inputRequired?: boolean
    resultTokens?: number
    sessionId?: string | null
    now?: number
  }): void {
    const tool = String(input.tool ?? '').trim()
    if (!tool) return
    const now = input.now ?? this.now()
    this.pruneExpired(now)
    const stats = this.state.tools[tool] ?? newToolStats(tool)
    this.state.tools[tool] = stats
    stats.calls += 1
    if (input.isError) stats.errors += 1
    else if (input.inputRequired) stats.inputRequests = (stats.inputRequests ?? 0) + 1
    stats.resultTokens += Math.max(0, Math.round(Number(input.resultTokens) || 0))
    stats.lastUsed = this.iso(now)
    if (!input.isError && !input.inputRequired) {
      this.bumpToolWeight(stats, 'usageWeight', now)
    }
    this.state.callsTotal += 1
    this.updateSearchWindow(tool, input, now)
    // A request for missing input leaves the selection pending for the resumed call.
    if (!USAGE_META_TOOLS.has(tool) && (!input.inputRequired || input.isError)) {
      this.resolvePendingWithTool(input.isError ? null : tool, now, this.searchScope(input.sessionId))
    }
    this.enforceLimits()
    this.touch()
  }

  private updateSearchWindow(
    tool: string,
    input: { isError?: boolean; inputRequired?: boolean; resultTokens?: number; sessionId?: string | null },
    now: number,
  ): void {
    if (tool !== 'tool_search' && tool !== 'tool_describe' && tool !== 'tool_dispatch') return
    const key = this.searchWindowKey(input.sessionId)
    const existing = this.state.searchWindows[key]
    const entry: SearchWindowEntry = existing ?? {
      searchCalls: 0,
      describeCalls: 0,
      dispatchCalls: 0,
      dispatchSuccesses: 0,
      searchTokens: 0,
      schemaSavedTokens: schemaSavedTokensForFixedProfile(),
      hintShown: 0,
      lastSeen: this.iso(now),
    }
    if (tool === 'tool_search') {
      entry.searchCalls += 1
      entry.searchTokens += Math.max(0, Math.round(Number(input.resultTokens) || 0))
    } else if (tool === 'tool_describe') {
      entry.describeCalls += 1
    } else {
      entry.dispatchCalls += 1
      if (!input.isError && !input.inputRequired) entry.dispatchSuccesses += 1
    }
    entry.lastSeen = this.iso(now)
    this.state.searchWindows[key] = entry
  }

  /**
   * R152: after a successful tool_search, return one short numeric next_step
   * when search cost crosses the configured threshold. Counters only: no
   * query text, no tool-name rules and no ranking change.
   */
  searchOverheadHint(input: { sessionId?: string | null; now?: number } = {}): string | null {
    if (!this.enabled || !this.searchHintEnabled) return null
    const now = input.now ?? this.now()
    this.pruneExpired(now)
    const entry = this.state.searchWindows[this.searchWindowKey(input.sessionId)]
    if (!entry) return null
    const reasons: string[] = []
    if (entry.searchCalls >= this.searchHintMinCalls && entry.dispatchSuccesses === 0) {
      reasons.push(`${entry.searchCalls} tool_search calls without a successful tool_dispatch`)
    }
    const tokenLimit = entry.schemaSavedTokens * this.searchHintTokenRatio
    if (entry.schemaSavedTokens > 0 && entry.searchTokens > tokenLimit) {
      reasons.push(`search result tokens ${entry.searchTokens} exceed saved schema tokens ${entry.schemaSavedTokens}`)
    }
    if (reasons.length === 0) return null
    entry.hintShown += 1
    entry.lastSeen = this.iso(now)
    this.enforceLimits()
    this.touch()
    return `Stop searching (${reasons.join('; ')}). Use a fixed profile (?profile=coding or ?profile=minimal) or call tool_describe with the chosen tool names instead of another tool_search.`
  }

  // Keep the persisted window format, but ignore transient HTTP request IDs.
  private searchWindowKey(sessionId?: string | null): string {
    return this.searchScope(sessionId)?.slice(0, 16) ?? 'anonymous'
  }

  // Ranking can be global, but a choice must belong to the same caller and session.
  private searchScope(sessionId?: string | null): string | undefined {
    const caller = this.callerIdFn?.()?.trim() || null
    const override = this.searchSession?.()
    const session = (override === undefined ? sessionId : override)?.trim() || null
    if (!caller && !session) return undefined
    return createHash('sha256').update(JSON.stringify([caller, session])).digest('hex')
  }

  /** An excluded search supersedes the last one without teaching picks or rejections. */
  interruptSearch(sessionId?: string | null): void {
    if (!this.settings.enabled) return
    const scope = this.searchScope(sessionId)
    const now = this.now()
    const matchesScope = (item: PendingSearch) => item.scopeKey === scope
    const close = () => {
      this.pruneExpired(now)
      for (const item of this.state.pending) {
        if (matchesScope(item)) this.resolvePending(item, 'none', null, now, false)
      }
      this.touch()
    }
    if (this.state.pending.some(matchesScope)) close()
    const caller = this.resolveCallerKey()
    if (caller && this.callerSpaces.get(caller)?.state.pending.some(matchesScope)) {
      this.withCallerSpace(caller, close, now)
    }
  }

  /** Record one tool_search query and its ordered matches (best first). */
  recordSearch(input: {
    query: string
    classKey: string
    matches: string[]
    sessionId?: string | null
    now?: number
  }): void {
    if (!this.settings.enabled) return
    this.recordSearchCore(input)
    const caller = this.resolveCallerKey()
    if (!caller) return
    this.withCallerSpace(caller, () => this.recordSearchCore(input), input.now)
  }

  private recordSearchCore(input: {
    query: string
    classKey: string
    matches: string[]
    sessionId?: string | null
    now?: number
  }): void {
    const now = input.now ?? this.now()
    this.pruneExpired(now)
    const scopeKey = this.searchScope(input.sessionId)
    for (const pending of this.state.pending) {
      if (pending.scopeKey === scopeKey) this.resolvePending(pending, 'none', null, now)
    }
    const classKey = input.classKey || 'general'
    const entry = this.state.queries[classKey] ?? {
      classKey,
      queries: 0,
      zeroResults: 0,
      top1: 0,
      top3: 0,
      later: 0,
      none: 0,
      lastSeen: this.iso(now),
      toolWeights: {},
    }
    this.state.queries[classKey] = entry
    entry.queries += 1
    entry.lastSeen = this.iso(now)
    const matches = [...new Set(input.matches.filter((name) => typeof name === 'string' && name.trim()))].slice(0, 8)
    if (matches.length === 0) {
      entry.zeroResults += 1
      this.state.zeroQueries.push({
        query: truncate(input.query, 160),
        classKey,
        ts: this.iso(now),
      })
    }
    this.state.queriesTotal += 1
    this.state.pending.push({
      scopeKey,
      id: `srch_${randomBytes(4).toString('hex')}`,
      ts: now,
      classKey,
      query: truncate(input.query, 160),
      matches,
    })
    this.enforceLimits()
    this.touch()
  }

  /**
   * R63: count the previous -> next tool pair and return a small next-step
   * hint for the current tool. Pairs need two consecutive successful calls in
   * the same caller and session within taskGapMs; an error breaks the pair. Gateway meta
   * tools are skipped so nested dispatch calls appear as real steps.
   */
  nextStep(input: StepInput): NextHint | null {
    if (!this.settings.enabled) return null
    const caller = this.resolveCallerKey()
    if (!caller) return this.nextStepCore(input)
    let hint: NextHint | null = null
    this.withCallerSpace(caller, () => {
      hint = this.nextStepCore(input, true)
    }, input.now)
    return hint
  }

  private nextStepCore(
    input: StepInput,
    fallbackGlobal = false,
  ): NextHint | null {
    const tool = String(input.tool ?? '').trim()
    if (!tool || USAGE_META_TOOLS.has(tool)) return null
    const now = input.now ?? this.now()
    const scopeKey = this.searchScope(input.sessionId)
    const size = this.state.stepSessions.length
    this.pruneExpired(now)
    const sessions = this.state.stepSessions
    const index = sessions.findIndex(row => row.scopeKey === scopeKey)
    const previous = index < 0 ? undefined : sessions.splice(index, 1)[0]
    if (previous?.hint) {
      if (!input.isError && previous.hint.includes(tool)) this.state.hintStats.followed += 1
      else this.state.hintStats.missed += 1
      this.state.hintStats.updatedAt = this.iso(now)
    }
    if (input.isError) {
      if (sessions.length !== size) this.touch()
      return null
    }
    // Learn the new pair only after predicting from earlier observations.
    let hint: NextHint | null = null
    if (this.hintsEnabled && input.showHint !== false) {
      hint = this.buildHint(tool, now)
      if (!hint && fallbackGlobal) hint = this.buildGlobalFallbackHint(tool, now)
    }
    if (previous && now >= previous.ts) this.bumpTransition(previous.tool, tool, now)
    sessions.push({ scopeKey, tool, ts: now, hint: hint?.next_likely.map(item => item.tool) })
    if (sessions.length > MAX_SEARCH_WINDOWS) sessions.shift()
    if (hint) {
      this.state.hintStats.shown += 1
      this.state.hintStats.updatedAt = this.iso(now)
    }
    this.enforceLimits()
    this.touch()
    return hint
  }

  private buildHint(from: string, now: number): NextHint | null {
    const outgoing = Object.values(this.state.transitions)
      .filter((entry) => entry.from === from)
      .map((entry) => ({ to: entry.to, count: entry.count, weight: this.decay(entry.weight, entry.updatedAt, now) }))
      .filter((entry) => entry.weight > 0)
      .sort((a, b) => b.weight - a.weight || b.count - a.count || a.to.localeCompare(b.to))
    if (outgoing.length === 0) return null
    const total = outgoing.reduce((sum, entry) => sum + entry.weight, 0)
    if (total <= 0) return null
    const items: NextHintItem[] = []
    for (let index = 0; index < Math.min(outgoing.length, 2); index += 1) {
      const current = outgoing[index]!
      const next = outgoing[index + 1]?.weight ?? 0
      if (current.count < this.hintMinObservations) break
      if (next > 0 && current.weight + 1e-9 < this.hintLeadRatio * next) break
      items.push({ tool: current.to, p: Math.round((current.weight / total) * 100) / 100, n: current.count })
    }
    return items.length > 0 ? { next_likely: items } : null
  }

  private bumpTransition(from: string, to: string, now: number): void {
    const key = `${from}->${to}`
    const existing = this.state.transitions[key]
    if (existing) {
      existing.count += 1
      existing.processCount += 1
      existing.weight = Math.min(1000, this.decay(existing.weight, existing.updatedAt, now) + 1)
      existing.updatedAt = this.iso(now)
      return
    }
    this.state.transitions[key] = {
      from,
      to,
      count: 1,
      weight: 1,
      updatedAt: this.iso(now),
      processCount: 1,
      persistedCount: 0,
    }
  }

  private resolvePendingWithTool(tool: string | null, now: number, scopeKey?: string): void {
    // recordToolCallCore has already expired old entries.
    const pending = this.state.pending.filter(item => item.scopeKey === scopeKey)
    if (!pending.length) return
    for (const item of pending.slice(0, -1)) this.resolvePending(item, 'none', null, now)
    const latest = pending[pending.length - 1]!
    // A runtime error is not evidence that the suggested tools were irrelevant.
    // Close the search as a non-hit without training on the failed attempt.
    if (tool === null) return this.resolvePending(latest, 'none', null, now, false)
    const index = latest.matches.indexOf(tool)
    const outcome: SearchOutcome =
      index === 0 ? 'top1' : index > 0 && index <= 2 ? 'top3' : index > 2 ? 'later' : 'none'
    this.resolvePending(latest, outcome, index >= 0 ? tool : null, now)
  }

  private resolvePending(pending: PendingSearch, outcome: SearchOutcome, chosen: string | null, now: number, learn = true): void {
    this.state.pending = this.state.pending.filter((item) => item.id !== pending.id)
    const entry = this.state.queries[pending.classKey]
    if (!entry) return
    entry.lastSeen = this.iso(now)
    if (outcome === 'top1') entry.top1 += 1
    else if (outcome === 'top3') entry.top3 += 1
    else if (outcome === 'later') entry.later += 1
    else entry.none += 1
    const bump = (tool: string, field: 'picks' | 'rejects') => {
      const stats = this.state.tools[tool] ?? newToolStats(tool)
      this.state.tools[tool] = stats
      const current = entry.toolWeights[tool] ?? { picks: 0, rejects: 0, updatedAt: this.iso(now) }
      current.picks = this.decay(current.picks, current.updatedAt, now)
      current.rejects = this.decay(current.rejects, current.updatedAt, now)
      current[field] = Math.min(1000, current[field] + 1)
      current.updatedAt = this.iso(now)
      entry.toolWeights[tool] = current
      this.bumpToolWeight(stats, field === 'picks' ? 'selectedWeight' : 'rejectedWeight', now)
      const keys = Object.keys(entry.toolWeights)
      if (keys.length > MAX_CLASS_TOOLS) {
        keys
          .sort((a, b) => {
            const wa = entry.toolWeights[a]!
            const wb = entry.toolWeights[b]!
            return wb.picks + wb.rejects - (wa.picks + wa.rejects)
          })
          .slice(MAX_CLASS_TOOLS)
          .forEach((key) => delete entry.toolWeights[key])
      }
    }
    if (learn) {
      if (chosen) bump(chosen, 'picks')
      for (const name of pending.matches) {
        if (name !== chosen) bump(name, 'rejects')
      }
    }
    this.state.recentQueries.push({
      query: pending.query,
      classKey: pending.classKey,
      ts: this.iso(now),
      outcome,
      chosen,
    })
    if (this.state.recentQueries.length > MAX_RECENT) {
      this.state.recentQueries = this.state.recentQueries.slice(-MAX_RECENT)
    }
  }

  private pruneExpired(now: number): void {
    const ttl = Math.max(1, this.settings.ttlMs)
    const fresh = (iso: string | null): boolean => {
      if (!iso) return false
      const at = Date.parse(iso)
      return Number.isFinite(at) && now - at <= ttl
    }
    for (const [name, stats] of Object.entries(this.state.tools)) {
      const last = stats.lastUsed ?? stats.weightUpdatedAt
      if (!fresh(last)) delete this.state.tools[name]
    }
    for (const [key, entry] of Object.entries(this.state.queries)) {
      if (!fresh(entry.lastSeen)) {
        delete this.state.queries[key]
        continue
      }
      // A frequently searched class can outlive individual choices within it.
      for (const [tool, feedback] of Object.entries(entry.toolWeights)) {
        if (!fresh(feedback.updatedAt)) delete entry.toolWeights[tool]
      }
    }
    this.state.pending = this.state.pending.filter((item) => now - item.ts <= USAGE_PENDING_TTL_MS)
    this.state.zeroQueries = this.state.zeroQueries.filter((item) => fresh(item.ts))
    this.state.recentQueries = this.state.recentQueries.filter((item) => fresh(item.ts))
    for (const [key, entry] of Object.entries(this.state.transitions)) {
      if (!fresh(entry.updatedAt)) delete this.state.transitions[key]
    }
    if (!fresh(this.state.hintStats.updatedAt)) {
      this.state.hintStats = { shown: 0, followed: 0, missed: 0, expired: 0, updatedAt: this.iso(now) }
    }
    for (const [key, entry] of Object.entries(this.state.failureByKind)) {
      if (!fresh(entry.lastSeen)) delete this.state.failureByKind[key]
    }
    for (const [key, entry] of Object.entries(this.state.failureByTool)) {
      if (!fresh(entry.lastSeen)) delete this.state.failureByTool[key]
    }
    for (const [key, entry] of Object.entries(this.state.failurePairs)) {
      if (!fresh(entry.lastSeen)) delete this.state.failurePairs[key]
    }
    for (const [key, entry] of Object.entries(this.state.searchWindows)) {
      if (!fresh(entry.lastSeen)) delete this.state.searchWindows[key]
    }
    this.state.stepSessions = this.state.stepSessions.filter(row => {
      if (now - row.ts <= this.taskGapMs) return true
      if (row.hint) {
        this.state.hintStats.expired += 1
        this.state.hintStats.updatedAt = this.iso(now)
      }
      return false
    })
  }

  private enforceLimits(): void {
    const now = this.now()
    const toolEntries = Object.entries(this.state.tools)
    if (toolEntries.length > MAX_TOOLS) {
      toolEntries
        .sort((a, b) => {
          const wa = this.decay(a[1].usageWeight, a[1].weightUpdatedAt, now)
          const wb = this.decay(b[1].usageWeight, b[1].weightUpdatedAt, now)
          return wb - wa || a[0].localeCompare(b[0])
        })
        .slice(MAX_TOOLS)
        .forEach(([name]) => delete this.state.tools[name])
    }
    const queryEntries = Object.entries(this.state.queries)
    if (queryEntries.length > MAX_QUERIES) {
      queryEntries
        .sort((a, b) => b[1].lastSeen.localeCompare(a[1].lastSeen))
        .slice(MAX_QUERIES)
        .forEach(([key]) => delete this.state.queries[key])
    }
    if (this.state.pending.length > MAX_PENDING) {
      this.state.pending = this.state.pending.slice(-MAX_PENDING)
    }
    if (this.state.zeroQueries.length > MAX_ZERO_QUERIES) {
      this.state.zeroQueries = this.state.zeroQueries.slice(-MAX_ZERO_QUERIES)
    }
    if (this.state.recentQueries.length > MAX_RECENT) {
      this.state.recentQueries = this.state.recentQueries.slice(-MAX_RECENT)
    }
    const transitionEntries = Object.entries(this.state.transitions)
    if (transitionEntries.length > MAX_TRANSITIONS) {
      transitionEntries
        .sort((a, b) => {
          const wa = this.decay(a[1].weight, a[1].updatedAt, now)
          const wb = this.decay(b[1].weight, b[1].updatedAt, now)
          return wb - wa || a[0].localeCompare(b[0])
        })
        .slice(MAX_TRANSITIONS)
        .forEach(([key]) => delete this.state.transitions[key])
    }
    const failurePairEntries = Object.entries(this.state.failurePairs)
    if (failurePairEntries.length > MAX_FAILURE_PAIRS) {
      failurePairEntries
        .sort((a, b) => b[1].count - a[1].count || b[1].lastSeen.localeCompare(a[1].lastSeen))
        .slice(MAX_FAILURE_PAIRS)
        .forEach(([key]) => delete this.state.failurePairs[key])
    }
    const failureToolEntries = Object.entries(this.state.failureByTool)
    if (failureToolEntries.length > MAX_TOOLS) {
      failureToolEntries
        .sort((a, b) => b[1].count - a[1].count || b[1].lastSeen.localeCompare(a[1].lastSeen))
        .slice(MAX_TOOLS)
        .forEach(([key]) => delete this.state.failureByTool[key])
    }
    const searchWindowEntries = Object.entries(this.state.searchWindows)
    if (searchWindowEntries.length > MAX_SEARCH_WINDOWS) {
      searchWindowEntries
        .sort((a, b) => b[1].lastSeen.localeCompare(a[1].lastSeen))
        .slice(MAX_SEARCH_WINDOWS)
        .forEach(([key]) => delete this.state.searchWindows[key])
    }
  }

  /** Ranking provider for tool_search. Pinned list is filled only when asked (gateway). */
  rankingProvider(options?: { pin?: boolean; now?: number }): UsageRankingProvider | null {
    if (!this.rankingEnabled) return null
    const now = options?.now ?? this.now()
    this.pruneExpired(now)
    const weight = Math.max(0, this.settings.rankingWeight)
    const caller = this.resolveCallerKey()
    const space = caller ? this.callerSpaces.get(caller) : undefined
    // A provider can serve several searches within one request. Sort global
    // pins at most once and only when this provider actually needs them.
    let global: UsageRankingProvider | undefined
    const globalRanking = (): UsageRankingProvider => {
      global ??= {
        pinned: options?.pin ? this.pinnedOn(this.state, now, Math.max(0, this.settings.pinLimit)) : [],
        boost: (toolName, queryClass) => this.boostOn(this.state, toolName, queryClass, now, weight),
      }
      return global
    }
    if (space) {
      this.runOnState(space.state, () => this.pruneExpired(now))
      const warmup = this.callerWarmupObservations
      const callerWarm = (toolName: string): boolean => successfulCalls(space.state.tools[toolName]) >= warmup
      const callerHasWarmTool = Object.values(space.state.tools).some(
        (stats) => successfulCalls(stats) >= warmup && !USAGE_META_TOOLS.has(stats.tool),
      )
      const pinned = !options?.pin ? [] : callerHasWarmTool
        ? this.pinnedOn(space.state, now, Math.min(MAX_CALLER_PINS, Math.max(0, this.settings.pinLimit)), warmup)
        : globalRanking().pinned
      return {
        pinned,
        globalFallback: globalRanking,
        hasPersonalHistory: (toolName, queryClass) => {
          if (!callerWarm(toolName)) return false
          if (queryClass === undefined) return true
          const feedback = space.state.queries[queryClass]?.toolWeights[toolName]
          return !!feedback && feedback.picks > feedback.rejects
        },
        boost: (toolName: string, queryClass: string): number =>
          this.boostOn(callerWarm(toolName) ? space.state : this.state, toolName, queryClass, now, weight),
      }
    }
    return globalRanking()
  }

  private boostOn(
    state: UsageLearningState,
    toolName: string,
    queryClass: string,
    now: number,
    weight: number,
  ): number {
    let score = 0
    const stats = state.tools[toolName]
    if (stats) {
      const usage = this.decay(stats.usageWeight, stats.weightUpdatedAt, now)
      const selected = this.decay(stats.selectedWeight, stats.weightUpdatedAt, now)
      const rejected = this.decay(stats.rejectedWeight, stats.weightUpdatedAt, now)
      score += weight * 0.15 * Math.min(1, Math.log1p(usage) / Math.log(16))
      score += weight * 0.2 * Math.min(1, selected / 4)
      score -= weight * 0.15 * Math.min(1, rejected / 4)
    }
    const cls = state.queries[queryClass]?.toolWeights[toolName]
    if (cls) {
      const picks = this.decay(cls.picks, cls.updatedAt, now)
      const rejects = this.decay(cls.rejects, cls.updatedAt, now)
      score += weight * 0.75 * Math.min(1, picks / 3)
      score -= weight * 0.35 * Math.min(1, rejects / 3)
    }
    return score
  }

  /** Highest-used tools (up to pinLimit), meta tools excluded. */
  pinnedTools(now = this.now()): string[] {
    if (!this.rankingEnabled) return []
    this.pruneExpired(now)
    return this.pinnedOn(this.state, now, Math.max(0, this.settings.pinLimit))
  }

  private pinnedOn(state: UsageLearningState, now: number, limit: number, minimumCalls = 1): string[] {
    const scored = Object.values(state.tools)
      .filter((stats) => successfulCalls(stats) >= minimumCalls && !USAGE_META_TOOLS.has(stats.tool))
      .map((stats) => ({
        tool: stats.tool,
        weight: this.decay(stats.usageWeight, stats.weightUpdatedAt, now),
        calls: successfulCalls(stats),
      }))
      .filter((item) => item.weight > 0)
      .sort((a, b) => b.weight - a.weight || b.calls - a.calls || a.tool.localeCompare(b.tool))
    return scored.slice(0, limit).map((item) => item.tool)
  }

  /** Report: the most expensive tools, zero-hit queries and never-used tools. */
  report(options?: { limit?: number; catalogTools?: string[]; now?: number }): UsageLearningReport {
    const now = options?.now ?? this.now()
    this.pruneExpired(now)
    const limit = Math.min(Math.max(options?.limit ?? 10, 1), 100)
    const stats = Object.values(this.state.tools)
    const toReportTool = (stats: ToolUsageEntry): UsageReportTool => ({
      tool: stats.tool,
      calls: stats.calls,
      errors: stats.errors,
      ...(stats.inputRequests ? { inputRequests: stats.inputRequests } : {}),
      resultTokens: stats.resultTokens,
      avgResultTokens: stats.calls > 0 ? Math.round(stats.resultTokens / stats.calls) : 0,
      lastUsed: stats.lastUsed,
      weight: Math.round(this.decay(stats.usageWeight, stats.weightUpdatedAt, now) * 1000) / 1000,
    })
    const usage = stats
      .filter((item) => item.calls > 0 || item.resultTokens > 0)
      .map(toReportTool)
      .sort((a, b) => b.calls - a.calls || b.resultTokens - a.resultTokens || a.tool.localeCompare(b.tool))
    const topTokenTools = [...usage]
      .sort((a, b) => b.resultTokens - a.resultTokens || b.calls - a.calls || a.tool.localeCompare(b.tool))
      .slice(0, limit)
    const usedNames = new Set(stats.filter((item) => item.calls > 0).map((item) => item.tool))
    const catalog = options?.catalogTools
    const neverUsedTools = catalog
      ? [...new Set(catalog)]
          .filter((name) => !USAGE_META_TOOLS.has(name) && !usedNames.has(name))
          .sort()
      : []
    const queryEntries = Object.values(this.state.queries)
    const totals = {
      toolsUsed: usedNames.size,
      calls: stats.reduce((sum, item) => sum + item.calls, 0),
      queries: queryEntries.reduce((sum, item) => sum + item.queries, 0),
      zeroResultQueries: queryEntries.reduce((sum, item) => sum + item.zeroResults, 0),
      top1: queryEntries.reduce((sum, item) => sum + item.top1, 0),
      top3: queryEntries.reduce((sum, item) => sum + item.top3, 0),
      later: queryEntries.reduce((sum, item) => sum + item.later, 0),
      none: queryEntries.reduce((sum, item) => sum + item.none, 0),
    }
    return {
      generatedAt: this.iso(now),
      enabled: this.settings.enabled,
      rankingEnabled: this.rankingEnabled,
      file: this.filePath,
      config: {
        rankingWeight: this.settings.rankingWeight,
        decayHalfLifeMs: this.settings.decayHalfLifeMs,
        ttlMs: this.settings.ttlMs,
        maxBytes: this.settings.maxBytes,
        pinLimit: this.settings.pinLimit,
        scope: this.scope,
      },
      totals,
      topTokenTools,
      usage: usage.slice(0, limit),
      zeroHitQueries: this.state.zeroQueries
        .slice()
        .sort((a, b) => b.ts.localeCompare(a.ts))
        .slice(0, limit)
        .map((item) => ({ query: item.query, ts: item.ts })),
      neverUsedTools,
      queryClasses: queryEntries
        .slice()
        .sort((a, b) => b.queries - a.queries || b.lastSeen.localeCompare(a.lastSeen))
        .slice(0, limit),
      recentQueries: this.state.recentQueries.slice(-limit).reverse(),
      ranking: {
        pinned: this.pinnedTools(now),
        weight: Math.max(0, this.settings.rankingWeight),
        decayHalfLifeMs: this.settings.decayHalfLifeMs,
      },
      transitions: this.transitionReport(limit, now),
      failures: this.failureReport(limit),
      searchOverhead: this.searchOverheadReport(),
    }
  }

  private searchOverheadReport(): UsageLearningReport['searchOverhead'] {
    const entries = Object.entries(this.state.searchWindows)
      .map(([window, entry]) => ({ window, ...entry }))
      .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))
    const sum = (pick: (entry: SearchWindowEntry) => number): number =>
      entries.reduce((total, entry) => total + pick(entry), 0)
    const searchCalls = sum((entry) => entry.searchCalls)
    const describeCalls = sum((entry) => entry.describeCalls)
    const dispatchCalls = sum((entry) => entry.dispatchCalls)
    const dispatchSuccesses = sum((entry) => entry.dispatchSuccesses)
    const searchTokens = sum((entry) => entry.searchTokens)
    const schemaSavedTokens = sum((entry) => entry.schemaSavedTokens)
    const hintShown = sum((entry) => entry.hintShown)
    const pct = (value: number, total: number): number => (total > 0 ? Math.round((value / total) * 1000) / 10 : 0)
    const ratio = (tokens: number, saved: number): number =>
      saved > 0 ? Math.round((tokens / saved) * 1000) / 1000 : 0
    return {
      measurementOnly: true,
      note: 'Measurement only: compares tool_search result tokens with estimated schema tokens saved by the gateway profile over the fixed coding profile. It is not ranking input and does not change result order or tools/list.',
      windows: entries.length,
      searchCalls,
      describeCalls,
      dispatchCalls,
      dispatchSuccesses,
      searchTokens,
      schemaSavedTokens,
      overheadRatio: ratio(searchTokens, schemaSavedTokens),
      searchTokensPctOfSaved: pct(searchTokens, schemaSavedTokens),
      dispatchSuccessPct: pct(dispatchSuccesses, dispatchCalls),
      hintShown,
      threshold: {
        enabled: this.searchHintEnabled,
        minCalls: this.searchHintMinCalls,
        tokenRatio: this.searchHintTokenRatio,
      },
      byWindow: entries.slice(0, 20).map((entry) => ({
        window: entry.window,
        searchCalls: entry.searchCalls,
        describeCalls: entry.describeCalls,
        dispatchCalls: entry.dispatchCalls,
        dispatchSuccesses: entry.dispatchSuccesses,
        searchTokens: entry.searchTokens,
        schemaSavedTokens: entry.schemaSavedTokens,
        overheadRatio: ratio(entry.searchTokens, entry.schemaSavedTokens),
        searchTokensPctOfSaved: pct(entry.searchTokens, entry.schemaSavedTokens),
        hintShown: entry.hintShown,
        lastSeen: entry.lastSeen,
      })),
    }
  }

  private failureReport(limit: number): UsageLearningReport['failures'] {
    const byKind = Object.fromEntries(FAILURE_KINDS.map((kind) => [kind, 0])) as Record<FailureKind, number>
    for (const kind of FAILURE_KINDS) byKind[kind] = this.state.failureByKind[kind]?.count ?? 0
    const pairs = Object.values(this.state.failurePairs)
      .filter((entry) => entry.count > 0)
      .sort(
        (a, b) =>
          b.count - a.count ||
          b.hinted - a.hinted ||
          b.lastSeen.localeCompare(a.lastSeen) ||
          a.tool.localeCompare(b.tool) ||
          a.kind.localeCompare(b.kind),
      )
    const inTtl = pairs.reduce((sum, entry) => sum + entry.count, 0)
    const withHint = pairs.reduce((sum, entry) => sum + entry.hinted, 0)
    const topPair = pairs[0]
    const byTool = Object.entries(this.state.failureByTool)
      .map(([tool, entry]) => ({ tool, count: entry.count, hinted: entry.hinted, lastSeen: entry.lastSeen }))
      .sort((a, b) => b.count - a.count || b.lastSeen.localeCompare(a.lastSeen) || a.tool.localeCompare(b.tool))
      .slice(0, limit)
    return {
      total: this.state.failureTotal,
      inTtl,
      withHint,
      withHintTotal: this.state.failureHintedTotal,
      byKind,
      byTool,
      pairs: pairs.slice(0, limit).map((entry) => ({
        kind: entry.kind,
        tool: entry.tool,
        queryClass: entry.queryClass,
        count: entry.count,
        hinted: entry.hinted,
        lastSeen: entry.lastSeen,
      })),
      example: topPair
        ? {
            kind: topPair.kind,
            tool: topPair.tool,
            queryClass: topPair.queryClass,
            count: topPair.count,
            description: failureDescription(topPair.kind),
          }
        : null,
    }
  }

  private transitionReport(limit: number, now: number): UsageLearningReport['transitions'] {
    const rows = Object.values(this.state.transitions)
      .map((entry) => ({
        from: entry.from,
        to: entry.to,
        count: entry.count,
        weight: this.decay(entry.weight, entry.updatedAt, now),
        lastSeen: entry.updatedAt,
        processCount: entry.processCount,
        persistedCount: entry.persistedCount,
      }))
      .filter((entry) => entry.weight > 0)
    const totalByFrom = new Map<string, number>()
    for (const row of rows) totalByFrom.set(row.from, (totalByFrom.get(row.from) ?? 0) + row.weight)
    const pairs = rows
      .sort((a, b) => b.weight - a.weight || b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
      .slice(0, limit)
      .map((row) => ({
        from: row.from,
        to: row.to,
        count: row.count,
        weight: Math.round(row.weight * 1000) / 1000,
        share: Math.round((row.weight / (totalByFrom.get(row.from) ?? row.weight)) * 10000) / 10000,
        lastSeen: row.lastSeen,
        source: (row.processCount > 0 && row.persistedCount > 0
          ? 'mixed'
          : row.persistedCount > 0
            ? 'persisted'
            : 'process') as 'process' | 'persisted' | 'mixed',
        processCount: row.processCount,
        persistedCount: row.persistedCount,
      }))
    const sources = {
      process: rows.filter((row) => row.processCount > 0 && row.persistedCount === 0).length,
      persisted: rows.filter((row) => row.persistedCount > 0 && row.processCount === 0).length,
      mixed: rows.filter((row) => row.processCount > 0 && row.persistedCount > 0).length,
      processObservations: rows.reduce((sum, row) => sum + row.processCount, 0),
      persistedObservations: rows.reduce((sum, row) => sum + row.persistedCount, 0),
    }
    const hs = this.state.hintStats
    const resolved = hs.followed + hs.missed
    return {
      totalPairs: Object.keys(this.state.transitions).length,
      sources,
      pairs,
      hint: {
        enabled: this.hintsEnabled,
        minObservations: this.hintMinObservations,
        leadRatio: this.hintLeadRatio,
        maxGapMs: this.taskGapMs,
        shown: hs.shown,
        followed: hs.followed,
        missed: hs.missed,
        expired: hs.expired,
        followedRate: resolved > 0 ? Math.round((hs.followed / resolved) * 10000) / 10000 : 0,
        estimatedStepsSaved: hs.followed,
      },
    }
  }

  private resolveCallerKey(): string | null {
    if (this.scope !== 'caller' || !this.callerIdFn) return null
    const raw = String(this.callerIdFn() ?? '').trim()
    if (!raw) return null
    return createHash('sha256').update(raw).digest('hex')
  }

  private runOnState<T>(state: UsageLearningState, fn: () => T): T {
    const previous = this.state
    this.state = state
    try {
      return fn()
    } finally {
      this.state = previous
    }
  }

  private stateIsEmpty(state: UsageLearningState): boolean {
    return (
      Object.keys(state.tools).length === 0 &&
      Object.keys(state.queries).length === 0 &&
      Object.keys(state.transitions).length === 0 &&
      Object.keys(state.failurePairs).length === 0 &&
      Object.keys(state.searchWindows).length === 0 &&
      state.stepSessions.length === 0
    )
  }

  private withCallerSpace(key: string, fn: () => void, now?: number): void {
    const ts = now ?? this.now()
    const space = this.getOrCreateCallerSpace(key, ts)
    const previous = this.state
    this.globalStateRef = previous
    this.state = space.state
    const previousFlag = this.inCallerSpace
    this.inCallerSpace = true
    try {
      fn()
    } finally {
      this.inCallerSpace = previousFlag
      this.state = previous
      this.globalStateRef = null
    }
    space.updatedAt = this.iso(ts)
    this.callerDirty = true
  }

  private getOrCreateCallerSpace(key: string, ts: number): CallerSpaceEntry {
    const existing = this.callerSpaces.get(key)
    if (existing) {
      existing.updatedAt = this.iso(ts)
      return existing
    }
    const entry: CallerSpaceEntry = { updatedAt: this.iso(ts), state: emptyState(this.settings, ts) }
    this.callerSpaces.set(key, entry)
    this.enforceCallerSpaceCap()
    return this.callerSpaces.get(key) ?? entry
  }

  private enforceCallerSpaceCap(): void {
    const cap = this.maxCallerSpaces
    if (this.callerSpaces.size <= cap) return
    const entries = [...this.callerSpaces.entries()].sort((a, b) => {
      const ta = Date.parse(a[1].updatedAt)
      const tb = Date.parse(b[1].updatedAt)
      return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0)
    })
    for (const [key] of entries.slice(0, this.callerSpaces.size - cap)) this.callerSpaces.delete(key)
  }

  private buildGlobalFallbackHint(from: string, now: number): NextHint | null {
    if (!this.globalStateRef) return null
    const callerCalls = Object.values(this.state.tools).reduce((sum, stats) => sum + successfulCalls(stats), 0)
    if (callerCalls >= this.callerWarmupObservations) return null
    const callerState = this.state
    this.state = this.globalStateRef
    try {
      return this.buildHint(from, now)
    } finally {
      this.state = callerState
    }
  }

  /** Snapshot of the raw state (tests and the simulation). */
  snapshot(): UsageLearningState {
    return JSON.parse(JSON.stringify(this.state)) as UsageLearningState
  }

  private touch(): void {
    if (this.closed) return
    if (this.inCallerSpace) this.callerDirty = true
    else this.dirty = true
    if (this.flushTimer) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      void this.writeNow()
    }, 100)
    this.flushTimer.unref?.()
  }

  private serialize(): string {
    this.state.updatedAt = this.iso(this.now())
    this.state.config = {
      rankingWeight: this.settings.rankingWeight,
      decayHalfLifeMs: this.settings.decayHalfLifeMs,
      ttlMs: this.settings.ttlMs,
      pinLimit: this.settings.pinLimit,
    }
    // writeNow appends a newline which counts towards the reader's byte limit.
    return this.trimState(this.state, Math.max(1024, this.settings.maxBytes) - 1)
  }

  private trimState(state: UsageLearningState, maxBytes: number): string {
    let raw = JSON.stringify(state)
    let guard = 0
    while (Buffer.byteLength(raw, 'utf8') > maxBytes && guard < 20) {
      guard += 1
      // Byte cap: keep the most valuable rows, drop oldest low-use ones.
      const toolEntries = Object.entries(state.tools).sort((a, b) => b[1].usageWeight - a[1].usageWeight)
      const queryEntries = Object.entries(state.queries).sort((a, b) => b[1].lastSeen.localeCompare(a[1].lastSeen))
      const keepTools = Math.max(0, Math.min(toolEntries.length, Math.floor(toolEntries.length / 2)))
      const keepQueries = Math.max(0, Math.min(queryEntries.length, Math.floor(queryEntries.length / 2)))
      state.tools = Object.fromEntries(toolEntries.slice(0, keepTools))
      state.queries = Object.fromEntries(queryEntries.slice(0, keepQueries))
      // A negative zero slice keeps the final row forever. Drop the older half.
      if (state.zeroQueries.length > 0) state.zeroQueries = state.zeroQueries.slice(Math.ceil(state.zeroQueries.length / 2))
      if (state.recentQueries.length > 0) state.recentQueries = state.recentQueries.slice(Math.ceil(state.recentQueries.length / 2))
      // Preserve a resumable request while its owning query still fits.
      state.pending = state.pending.filter(item => Object.hasOwn(state.queries, item.classKey))
      if (state.stepSessions.length > 1) state.stepSessions = state.stepSessions.slice(Math.ceil(state.stepSessions.length / 2))
      // R72: the byte cap drops the oldest pairs first and keeps the newest.
      const transitionEntries = Object.entries(state.transitions).sort((a, b) =>
        b[1].updatedAt.localeCompare(a[1].updatedAt),
      )
      if (transitionEntries.length > 0) {
        state.transitions = Object.fromEntries(transitionEntries.slice(0, Math.floor(transitionEntries.length / 2)))
      }
      const failurePairs = Object.entries(state.failurePairs).sort((a, b) => b[1].count - a[1].count)
      if (failurePairs.length > 0) {
        state.failurePairs = Object.fromEntries(failurePairs.slice(0, Math.floor(failurePairs.length / 2)))
      }
      const failureTools = Object.entries(state.failureByTool).sort((a, b) => b[1].count - a[1].count)
      if (failureTools.length > 0) {
        state.failureByTool = Object.fromEntries(failureTools.slice(0, Math.floor(failureTools.length / 2)))
      }
      const searchWindowEntries = Object.entries(state.searchWindows).sort((a, b) =>
        b[1].lastSeen.localeCompare(a[1].lastSeen)
      )
      if (searchWindowEntries.length > 0) {
        state.searchWindows = Object.fromEntries(searchWindowEntries.slice(0, Math.floor(searchWindowEntries.length / 2)))
      }
      raw = JSON.stringify(state)
      if (
        keepTools === 0 &&
        keepQueries === 0 &&
        state.zeroQueries.length === 0 &&
        state.recentQueries.length === 0 &&
        state.pending.length === 0 &&
        Object.keys(state.transitions).length === 0 &&
        Object.keys(state.failurePairs).length === 0 &&
        Object.keys(state.failureByTool).length === 0 &&
        Object.keys(state.searchWindows).length === 0
      )
        break
    }
    // Long tool names in the last transition or outstanding hint can exceed
    // the minimum budget even after all rows have been removed.
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
      state.stepSessions = []
      raw = JSON.stringify(state)
    }
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
      // Retain lifetime totals if even the per-kind breakdown cannot fit.
      state.failureByKind = {}
      raw = JSON.stringify(state)
    }
    return raw
  }

  private callerByteLimit(): number {
    return byteLimitFromEnv('AGENT_ENV_USAGE_LEARNING_CALLER_MAX_BYTES', Math.max(1024, this.settings.maxBytes) * 32)
  }

  private serializeCallers(): string | null {
    this.enforceCallerSpaceCap()
    const now = this.now()
    const maxBytes = Math.max(1024, this.settings.maxBytes)
    const spaces: Record<string, CallerSpaceEntry> = {}
    for (const [key, space] of [...this.callerSpaces.entries()].sort((a, b) =>
      a[1].updatedAt.localeCompare(b[1].updatedAt),
    )) {
      space.state.updatedAt = this.iso(now)
      space.state.config = {
        rankingWeight: this.settings.rankingWeight,
        decayHalfLifeMs: this.settings.decayHalfLifeMs,
        ttlMs: this.settings.ttlMs,
        pinLimit: this.settings.pinLimit,
      }
      this.trimState(space.state, maxBytes)
      spaces[key] = { updatedAt: space.updatedAt, state: space.state }
    }
    // The reader limits the entire file, including keys, wrappers and newline.
    // Evict older persisted snapshots without deleting active caller state.
    const snapshot = { version: 1, updatedAt: this.iso(now), spaces }
    const cap = this.callerByteLimit() - 1
    const raw = JSON.stringify(snapshot)
    let bytes = Buffer.byteLength(raw)
    if (bytes <= cap) return raw
    const keys = Object.keys(spaces)
    for (const [index, key] of keys.entries()) {
      bytes -= Buffer.byteLength(JSON.stringify(key)) + 1 + Buffer.byteLength(JSON.stringify(spaces[key]))
      if (index < keys.length - 1) bytes-- // separating comma
      delete spaces[key]
      if (bytes <= cap) return JSON.stringify(snapshot)
    }
    return null
  }

  private pendingWrite: Promise<void> | null = null

  private async writeNow(): Promise<void> {
    if (!this.settings.enabled || (!this.dirty && !this.callerDirty) || this.closed) return
    const writeGlobal = this.dirty
    const writeCallers = this.callerDirty
    this.dirty = false
    this.callerDirty = false
    const run = (async () => {
      try {
        await ensureDir(dirname(this.filePath))
        if (writeGlobal) await writeFileAtomic(this.filePath, `${this.serialize()}\n`)
        if (writeCallers && this.scope === 'caller') {
          await ensureDir(dirname(this.callerFilePath))
          const serialized = this.serializeCallers()
          if (serialized !== null) await writeFileAtomic(this.callerFilePath, `${serialized}\n`)
        }
      } catch {
        // A full disk or a read-only home must not break a tool call.
      }
    })()
    this.pendingWrite = run
    try {
      await run
    } finally {
      if (this.pendingWrite === run) this.pendingWrite = null
    }
  }

  /** Persist pending changes now (atomic write). */
  async flush(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
    if (this.pendingWrite) await this.pendingWrite
    if (this.closed) return
    await this.writeNow()
  }

  /** Flush and stop the debounce timer so a closing app leaves no late write. */
  async close(): Promise<void> {
    await this.flush()
    this.closed = true
  }
}

function callerFileFor(filePath: string): string {
  return filePath.toLowerCase().endsWith('.json')
    ? `${filePath.slice(0, -5)}-callers.json`
    : `${filePath}-callers.json`
}

function sanitizeFailureLabel(value: string): string {
  const clean = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.:-]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return clean.slice(0, 64)
}

function failureDescription(kind: FailureKind): string {
  switch (kind) {
    case 'unknown_tool':
      return 'The agent called a tool name that is not in the catalog or is blocked; when the name is close, the error suggests up to 2 catalog tools.'
    case 'missing_field':
      return 'The agent left out a required argument; the error names the field and its expected type.'
    case 'wrong_type':
      return 'The agent sent a value of the wrong type; the error names the field and the expected type.'
    default:
      return 'The tool arguments failed schema validation; the error lists the fields to fix.'
  }
}

function normalizeOutcome(value: unknown): SearchOutcome {
  return value === 'top1' || value === 'top3' || value === 'later' || value === 'none' ? value : 'none'
}

function andDecayFallback(weight: number): number {
  return weight
}
