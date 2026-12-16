import { createHash, randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { trimNoticeFor } from '../lib/output-schemas.js'
import { redactText } from '../lib/redact.js'
import type { ArtifactSpillStore, ArtifactStoreStats } from './artifacts.js'

export interface ContextGuardConfig {
  enabled: boolean
  spillEnabled: boolean
  maxInlineOutputChars: number
  previewHeadChars: number
  previewTailChars: number
  loopBreakerEnabled: boolean
  loopBreakerThreshold: number
  readCacheEnabled: boolean
  readCacheTtlMs: number
}

/** R12: process limits for the in-memory guard maps; configured by AGENT_ENV_*. */
export interface ContextGuardLimits {
  maxSessions: number
  maxFailuresPerSession: number
  maxCacheEntriesPerSession: number
  maxCacheBytesPerSession: number
  maxCacheBytesTotal: number
  recentEvents: number
  sessionTtlMs: number
}

export const DEFAULT_CONTEXT_GUARD_LIMITS: ContextGuardLimits = {
  maxSessions: 150,
  maxFailuresPerSession: 100,
  maxCacheEntriesPerSession: 50,
  maxCacheBytesPerSession: 1_000_000,
  maxCacheBytesTotal: 8_000_000,
  recentEvents: 60,
  sessionTtlMs: 24 * 3600_000,
}

export type ContextGuardEventKind = 'spill' | 'loop_break' | 'cache_hit' | 'duplicate_read_warning'

export interface ContextGuardEvent {
  id: string
  kind: ContextGuardEventKind
  sessionId: string
  agent: string
  tool: string
  detail: string
  artifactId?: string | null
  savedChars?: number
  savedEstimatedTokens?: number
  createdAt: string
}

export interface ContextGuardTelemetry {
  spillsTriggered: number
  savedCharsTotal: number
  savedTokensTotal: number
  loopBreaksTriggered: number
  readCacheHits: number
  duplicateReadWarnings: number
  activeSessions: number
  readCacheEntries: number
  readCacheBytes: number
}

export interface ContextGuardStatus {
  config: ContextGuardConfig
  telemetry: ContextGuardTelemetry
  artifactStats: ArtifactStoreStats
  recentEvents: ContextGuardEvent[]
}

export interface McpToolRawResult {
  isError?: boolean
  content?: Array<{ type: string; text?: string; [k: string]: unknown }>
  /** The object form of the answer (2026-07-28); the text block mirrors it. */
  structuredContent?: Record<string, unknown>
}

interface FailureStreak {
  count: number
  lastError: string
  updatedAt: number
}

interface ReadCacheEntry {
  result: McpToolRawResult
  expiresAt: number
  hitCount: number
  createdAt: number
  bytes: number
}

interface SessionGuardState {
  failures: Map<string, FailureStreak>
  readCache: Map<string, ReadCacheEntry>
  cacheBytes: number
  lastActivityAt: number
}

export const DEFAULT_CONTEXT_GUARD_CONFIG: ContextGuardConfig = {
  enabled: true,
  spillEnabled: true,
  maxInlineOutputChars: 24_000,
  previewHeadChars: 1_600,
  previewTailChars: 800,
  loopBreakerEnabled: true,
  loopBreakerThreshold: 3,
  readCacheEnabled: true,
  readCacheTtlMs: 30_000,
}

const SPILL_EXEMPT_TOOLS = new Set(['artifact_list', 'artifact_read', 'artifact_grep', 'artifact_delete'])

const CACHE_EXEMPT_TOOLS = new Set([
  'tool_search',
  'tool_dispatch',
  'code_mode_exec',
  'goal_verify',
  'goal_resume_brief',
  'artifact_read',
  'artifact_grep',
  // These report the state of a tree, a zone or a site at this moment; a cached
  // copy would say "clean" right after a write. Roadmap A5 and A6.
  'pr_prepare',
  'deploy_plan',
  'deploy_status',
])

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(canonicalizeValue)
  const obj = value as Record<string, unknown>
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(obj).sort()) {
    sorted[key] = canonicalizeValue(obj[key])
  }
  return sorted
}

export function hashToolArgs(args: unknown): string {
  try {
    const canonical = JSON.stringify(canonicalizeValue(args ?? {}))
    return createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16)
  } catch {
    return 'unhashable'
  }
}

function clampConfig(input: Partial<ContextGuardConfig>, base: ContextGuardConfig): ContextGuardConfig {
  const maxInline =
    typeof input.maxInlineOutputChars === 'number' && Number.isFinite(input.maxInlineOutputChars)
      ? Math.min(Math.max(Math.floor(input.maxInlineOutputChars), 1_000), 200_000)
      : base.maxInlineOutputChars
  const head =
    typeof input.previewHeadChars === 'number' && Number.isFinite(input.previewHeadChars)
      ? Math.min(Math.max(Math.floor(input.previewHeadChars), 200), 4_000)
      : base.previewHeadChars
  const tail =
    typeof input.previewTailChars === 'number' && Number.isFinite(input.previewTailChars)
      ? Math.min(Math.max(Math.floor(input.previewTailChars), 100), 2_000)
      : base.previewTailChars
  const threshold =
    typeof input.loopBreakerThreshold === 'number' && Number.isFinite(input.loopBreakerThreshold)
      ? Math.min(Math.max(Math.floor(input.loopBreakerThreshold), 2), 10)
      : base.loopBreakerThreshold
  const ttl =
    typeof input.readCacheTtlMs === 'number' && Number.isFinite(input.readCacheTtlMs)
      ? Math.min(Math.max(Math.floor(input.readCacheTtlMs), 1_000), 300_000)
      : base.readCacheTtlMs

  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : base.enabled,
    spillEnabled: typeof input.spillEnabled === 'boolean' ? input.spillEnabled : base.spillEnabled,
    maxInlineOutputChars: maxInline,
    previewHeadChars: head,
    previewTailChars: tail,
    loopBreakerEnabled:
      typeof input.loopBreakerEnabled === 'boolean' ? input.loopBreakerEnabled : base.loopBreakerEnabled,
    loopBreakerThreshold: threshold,
    readCacheEnabled: typeof input.readCacheEnabled === 'boolean' ? input.readCacheEnabled : base.readCacheEnabled,
    readCacheTtlMs: ttl,
  }
}

export class ContextGuardService {
  private readonly configFile: string
  private readonly artifacts: ArtifactSpillStore
  private config: ContextGuardConfig = { ...DEFAULT_CONTEXT_GUARD_CONFIG }
  private readonly sessions = new Map<string, SessionGuardState>()
  private readonly recentEvents: ContextGuardEvent[] = []
  private readonly limits: ContextGuardLimits
  private readCacheBytesTotal = 0
  private spillsTriggered = 0
  private savedCharsTotal = 0
  private savedTokensTotal = 0
  private loopBreaksTriggered = 0
  private readCacheHits = 0
  private duplicateReadWarnings = 0

  constructor(configFile: string, artifacts: ArtifactSpillStore, limits?: Partial<ContextGuardLimits>) {
    this.configFile = configFile
    this.artifacts = artifacts
    this.limits = { ...DEFAULT_CONTEXT_GUARD_LIMITS, ...(limits ?? {}) }
  }

  private get lockDir(): string {
    return join(dirname(this.configFile), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.configFile))
    await ensureDir(this.lockDir)
    const raw = await readTextFile(this.configFile)
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<ContextGuardConfig>
        this.config = clampConfig(parsed, DEFAULT_CONTEXT_GUARD_CONFIG)
      } catch {
        this.config = { ...DEFAULT_CONTEXT_GUARD_CONFIG }
      }
    }
  }

  getConfig(): ContextGuardConfig {
    return { ...this.config }
  }

  async updateConfig(patch: Partial<ContextGuardConfig>): Promise<ContextGuardConfig> {
    return withLock(this.lockDir, 'context-guard', async () => {
      this.config = clampConfig(patch, this.config)
      await writeFileAtomic(this.configFile, `${JSON.stringify(this.config, null, 2)}\n`)
      return { ...this.config }
    })
  }

  private deleteSession(sessionId: string): void {
    const state = this.sessions.get(sessionId)
    if (!state) return
    this.readCacheBytesTotal = Math.max(0, this.readCacheBytesTotal - state.cacheBytes)
    this.sessions.delete(sessionId)
  }

  resetSession(sessionId?: string): void {
    if (sessionId) {
      this.deleteSession(sessionId)
    } else {
      this.sessions.clear()
      this.readCacheBytesTotal = 0
      this.recentEvents.length = 0
      this.spillsTriggered = 0
      this.savedCharsTotal = 0
      this.savedTokensTotal = 0
      this.loopBreaksTriggered = 0
      this.readCacheHits = 0
      this.duplicateReadWarnings = 0
    }
  }

  private pruneExpiredSessions(now: number): void {
    const ttl = Math.max(1_000, Math.floor(this.limits.sessionTtlMs))
    for (const [sessionId, state] of [...this.sessions.entries()]) {
      if (now - state.lastActivityAt > ttl) this.deleteSession(sessionId)
    }
  }

  private getSessionState(sessionId: string): SessionGuardState {
    const now = Date.now()
    this.pruneExpiredSessions(now)
    let state = this.sessions.get(sessionId)
    if (!state) {
      const maxSessions = Math.max(1, Math.floor(this.limits.maxSessions))
      while (this.sessions.size >= maxSessions) {
        // Evict the session with the oldest activity (LRU by last use).
        let oldestKey: string | null = null
        let oldestTs = Infinity
        for (const [k, s] of this.sessions.entries()) {
          if (s.lastActivityAt < oldestTs) {
            oldestTs = s.lastActivityAt
            oldestKey = k
          }
        }
        if (!oldestKey) break
        this.deleteSession(oldestKey)
      }
      state = {
        failures: new Map(),
        readCache: new Map(),
        cacheBytes: 0,
        lastActivityAt: now,
      }
      this.sessions.set(sessionId, state)
    }
    state.lastActivityAt = now
    return state
  }

  private dropCacheEntry(state: SessionGuardState, key: string): void {
    const entry = state.readCache.get(key)
    if (!entry) return
    state.readCache.delete(key)
    state.cacheBytes = Math.max(0, state.cacheBytes - entry.bytes)
    this.readCacheBytesTotal = Math.max(0, this.readCacheBytesTotal - entry.bytes)
  }

  private clearReadCache(state: SessionGuardState): void {
    this.readCacheBytesTotal = Math.max(0, this.readCacheBytesTotal - state.cacheBytes)
    state.readCache.clear()
    state.cacheBytes = 0
  }

  private pruneExpiredReadCache(state: SessionGuardState, now: number): void {
    for (const [key, entry] of [...state.readCache.entries()]) {
      if (now >= entry.expiresAt) this.dropCacheEntry(state, key)
    }
  }

  private estimateReadCacheBytes(result: McpToolRawResult): number {
    try {
      return Buffer.byteLength(JSON.stringify(result), 'utf8')
    } catch {
      return Math.max(1, (result.content ?? []).reduce((sum, block) => sum + String(block.text ?? '').length, 0))
    }
  }

  private storeReadCacheEntry(state: SessionGuardState, callKey: string, entry: ReadCacheEntry): void {
    const now = Date.now()
    this.pruneExpiredReadCache(state, now)
    if (state.readCache.has(callKey)) this.dropCacheEntry(state, callKey)
    const maxEntries = Math.max(1, Math.floor(this.limits.maxCacheEntriesPerSession))
    const maxSessionBytes = Math.max(1, Math.floor(this.limits.maxCacheBytesPerSession))
    const maxTotalBytes = Math.max(1, Math.floor(this.limits.maxCacheBytesTotal))
    if (entry.bytes > maxSessionBytes || entry.bytes > maxTotalBytes) return
    while (
      state.readCache.size >= maxEntries ||
      state.cacheBytes + entry.bytes > maxSessionBytes ||
      this.readCacheBytesTotal + entry.bytes > maxTotalBytes
    ) {
      const oldestKey = state.readCache.keys().next().value
      if (!oldestKey) break
      this.dropCacheEntry(state, oldestKey)
    }
    if (
      state.readCache.size >= maxEntries ||
      state.cacheBytes + entry.bytes > maxSessionBytes ||
      this.readCacheBytesTotal + entry.bytes > maxTotalBytes
    ) {
      return
    }
    state.readCache.set(callKey, entry)
    state.cacheBytes += entry.bytes
    this.readCacheBytesTotal += entry.bytes
  }

  private pushEvent(ev: Omit<ContextGuardEvent, 'id' | 'createdAt'>): void {
    this.recentEvents.unshift({
      ...ev,
      id: `grd_${randomBytes(4).toString('hex')}`,
      createdAt: new Date().toISOString(),
    })
    const maxEvents = Math.max(1, Math.floor(this.limits.recentEvents))
    if (this.recentEvents.length > maxEvents) {
      this.recentEvents.length = maxEvents
    }
  }

  async getStatus(): Promise<ContextGuardStatus> {
    const artifactStats = await this.artifacts.stats()
    return {
      config: { ...this.config },
      telemetry: {
        spillsTriggered: this.spillsTriggered,
        savedCharsTotal: this.savedCharsTotal,
        savedTokensTotal: this.savedTokensTotal,
        loopBreaksTriggered: this.loopBreaksTriggered,
        readCacheHits: this.readCacheHits,
        duplicateReadWarnings: this.duplicateReadWarnings,
        activeSessions: this.sessions.size,
        readCacheEntries: [...this.sessions.values()].reduce((sum, state) => sum + state.readCache.size, 0),
        readCacheBytes: this.readCacheBytesTotal,
      },
      artifactStats,
      recentEvents: [...this.recentEvents],
    }
  }

  checkBeforeToolCall(input: {
    sessionId: string
    agent: string
    tool: string
    args: unknown
    readOnlyHint: boolean
  }):
    | { action: 'proceed' }
    | { action: 'block_loop'; message: string; hint: string }
    | { action: 'cache_hit'; result: McpToolRawResult; hitCount: number } {
    if (!this.config.enabled) return { action: 'proceed' }
    const state = this.getSessionState(input.sessionId)
    const callKey = `${input.tool}:${hashToolArgs(input.args)}`

    // 1. Consecutive identical error circuit breaker
    if (this.config.loopBreakerEnabled) {
      const streak = state.failures.get(callKey)
      if (streak && streak.count >= this.config.loopBreakerThreshold) {
        this.loopBreaksTriggered += 1
        const detail = `Blocked the retry loop for "${input.tool}" after ${streak.count} consecutive identical errors.`
        this.pushEvent({
          kind: 'loop_break',
          sessionId: input.sessionId,
          agent: input.agent,
          tool: input.tool,
          detail,
        })
        return {
          action: 'block_loop',
          message: `LOOP_BREAKER_TRIPPED: tool "${input.tool}" failed ${streak.count} times in a row with identical arguments. Last error: ${streak.lastError.slice(0, 240)}`,
          hint: 'Change the arguments or strategy: use memory_search or tool_search, or log the blocker with goal_log_progress(kind="blocker") instead of repeating an identical failed call.',
        }
      }
    }

    // 2. Read-only idempotent response cache within the same session
    if (this.config.readCacheEnabled && input.readOnlyHint && !CACHE_EXEMPT_TOOLS.has(input.tool)) {
      const cached = state.readCache.get(callKey)
      if (cached && Date.now() < cached.expiresAt) {
        // Touch on hit so eviction removes the least recently used entry.
        state.readCache.delete(callKey)
        state.readCache.set(callKey, cached)
        cached.hitCount += 1
        this.readCacheHits += 1
        const isRepeatedWarn = cached.hitCount >= 2
        if (isRepeatedWarn) {
          this.duplicateReadWarnings += 1
          this.pushEvent({
            kind: 'duplicate_read_warning',
            sessionId: input.sessionId,
            agent: input.agent,
            tool: input.tool,
            detail: `Repeated identical read "${input.tool}" (${cached.hitCount + 1}x in the session with no intermediate write): served from cache.`,
          })
        } else {
          this.pushEvent({
            kind: 'cache_hit',
            sessionId: input.sessionId,
            agent: input.agent,
            tool: input.tool,
            detail: `Served the identical read "${input.tool}" from the session cache.`,
          })
        }

        // Deep-enough clone of text content blocks, appending a concise coaching notice on 3rd+ duplicate read
        const clonedContent = (cached.result.content ?? []).map((block) => ({
          ...block,
        }))
        if (isRepeatedWarn) {
          clonedContent.push({
            type: 'text',
            text: `[ContextGuard] This identical read "${input.tool}" already ran ${cached.hitCount + 1} times with no state change; the result comes from the session cache. Move to the next step instead of repeating the same query.`,
          })
        }
        return {
          action: 'cache_hit',
          // Roadmap P3: a structured answer keeps its object when it comes from
          // the cache; without it a tool that declares an output schema would
          // fail the protocol's own check on every cache hit.
          result: {
            isError: false,
            content: clonedContent,
            ...(cached.result.structuredContent !== undefined
              ? { structuredContent: cached.result.structuredContent }
              : {}),
          },
          hitCount: cached.hitCount,
        }
      }
      if (cached) {
        this.dropCacheEntry(state, callKey)
      }
    }

    return { action: 'proceed' }
  }

  async processAfterToolCall(input: {
    sessionId: string
    agent: string
    tool: string
    args: unknown
    readOnlyHint: boolean
    result: McpToolRawResult
    extraSecrets?: string[]
    maxInlineOverrideChars?: number | null
  }): Promise<{
    result: McpToolRawResult
    spilled: boolean
    artifactId: string | null
  }> {
    if (!this.config.enabled) {
      return { result: input.result, spilled: false, artifactId: null }
    }

    const state = this.getSessionState(input.sessionId)
    const callKey = `${input.tool}:${hashToolArgs(input.args)}`
    const isError = Boolean(input.result?.isError)
    const textBlocks = (input.result?.content ?? []).filter((c) => c.type === 'text' && typeof c.text === 'string')
    const combinedText = textBlocks.map((c) => c.text!).join('\n')
    const isApprovalGate = isError && combinedText.includes('APPROVAL_REQUIRED:')

    // Any successful mutating tool invalidates session read cache immediately (never serve stale reads!)
    if (!input.readOnlyHint && !isError) {
      this.clearReadCache(state)
    }

    // Update Loop Breaker failure streaks, bounded to the newest entries per session.
    if (isError && !isApprovalGate) {
      const prev = state.failures.get(callKey)
      if (!prev && state.failures.size >= Math.max(1, Math.floor(this.limits.maxFailuresPerSession))) {
        let oldestKey: string | null = null
        let oldestTs = Infinity
        for (const [key, streak] of state.failures.entries()) {
          if (streak.updatedAt < oldestTs) {
            oldestTs = streak.updatedAt
            oldestKey = key
          }
        }
        if (oldestKey) state.failures.delete(oldestKey)
      }
      state.failures.set(callKey, {
        count: (prev?.count ?? 0) + 1,
        lastError: redactText(combinedText.slice(0, 300), input.extraSecrets ?? []),
        updatedAt: Date.now(),
      })
    } else if (!isError) {
      state.failures.delete(callKey)
    }

    let finalResult: typeof input.result & { structuredContent?: Record<string, unknown> } = input.result
    let spilled = false
    let artifactId: string | null = null

    // Auto Spill-to-Artifact when inline output exceeds budget
    const effectiveLimit =
      typeof input.maxInlineOverrideChars === 'number' && Number.isFinite(input.maxInlineOverrideChars)
        ? Math.min(Math.max(Math.floor(input.maxInlineOverrideChars), 1_000), 200_000)
        : this.config.maxInlineOutputChars

    if (
      this.config.spillEnabled &&
      !isError &&
      !SPILL_EXEMPT_TOOLS.has(input.tool) &&
      combinedText.length > effectiveLimit
    ) {
      let spillCandidate = combinedText
      try {
        const parsed = JSON.parse(combinedText) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const obj = parsed as Record<string, unknown>
          const bodyKey = ['content', 'stdout', 'output', 'diff', 'text', 'body', 'value'].find(
            (k) =>
              typeof obj[k] === 'string' &&
              (obj[k] as string).length > combinedText.length * 0.45 &&
              (obj[k] as string).includes('\n'),
          )
          if (bodyKey) {
            const meta: Record<string, unknown> = {}
            for (const [k, v] of Object.entries(obj)) {
              if (k !== bodyKey) meta[k] = v
            }
            spillCandidate = `# metadata: ${JSON.stringify(meta)}\n# field: ${bodyKey}\n${obj[bodyKey] as string}`
          }
        }
      } catch {
        // Not JSON; spill raw text as-is
      }
      const redactedFull = redactText(spillCandidate, input.extraSecrets ?? [])
      let argsPreview = '{}'
      try {
        argsPreview = redactText(JSON.stringify(input.args ?? {}), input.extraSecrets ?? []).slice(0, 300)
      } catch {
        argsPreview = '{}'
      }

      const headLen = Math.min(this.config.previewHeadChars, Math.floor(effectiveLimit * 0.5))
      const tailLen = Math.min(this.config.previewTailChars, Math.floor(effectiveLimit * 0.25))
      const headPreview = redactedFull.slice(0, headLen)
      const tailPreview = redactedFull.length > headLen + tailLen ? redactedFull.slice(-tailLen) : ''

      // First compute spill with approximate inline envelope length, then build exact envelope
      const draftEnvelope = {
        spilledToArtifact: true,
        artifactId: 'art_0000000000000000',
        sha256: '',
        tool: input.tool,
        totalChars: redactedFull.length,
        totalLines: redactedFull.split('\n').length,
        inlineBudgetChars: effectiveLimit,
        savedEstimatedTokens: 0,
        resourceUri: '',
        nextActions: {
          readLines: `artifact_read({ artifactId: "...", offsetLine: 1, limitLines: 120 })`,
          search: `artifact_grep({ artifactId: "...", pattern: "..." })`,
        },
        headPreview,
        tailPreview,
      }
      const approxInlineLen = JSON.stringify(draftEnvelope).length

      const { artifact } = await this.artifacts.spill({
        tool: input.tool,
        sessionId: input.sessionId,
        agent: input.agent,
        argsPreview,
        content: redactedFull,
        inlineCharsReturned: approxInlineLen,
        previewHeadChars: headLen,
        previewTailChars: tailLen,
      })

      const envelope = {
        spilledToArtifact: true,
        artifactId: artifact.id,
        sha256: artifact.sha256,
        tool: input.tool,
        totalChars: artifact.totalChars,
        totalLines: artifact.totalLines,
        inlineBudgetChars: effectiveLimit,
        savedChars: artifact.savedChars,
        savedEstimatedTokens: artifact.savedEstimatedTokens,
        resourceUri: `agentenv://artifacts/${artifact.id}`,
        nextActions: {
          readLines: `artifact_read({ artifactId: "${artifact.id}", offsetLine: 1, limitLines: 120 })`,
          search: `artifact_grep({ artifactId: "${artifact.id}", pattern: "<szukany tekst>" })`,
        },
        headPreview,
        tailPreview,
      }

      finalResult = {
        isError: false,
        content: [{ type: 'text', text: JSON.stringify(envelope, null, 2) }],
      }
      // Roadmap P3: a tool with an output schema must not answer with a cut
      // object. The structured side becomes the trim notice, which is the second
      // branch of every structured schema, and it names the artifact holding the
      // full answer.
      if (input.result?.structuredContent !== undefined) {
        finalResult.structuredContent = trimNoticeFor({
          tool: input.tool,
          artifactId: artifact.id,
          resourceUri: `agentenv://artifacts/${artifact.id}`,
          totalChars: artifact.totalChars,
          inlineBudgetChars: effectiveLimit,
        })
        finalResult.content = [
          {
            type: 'text',
            text: JSON.stringify({ ...envelope, structuredContentTrimmed: true }, null, 2),
          },
        ]
      }
      spilled = true
      artifactId = artifact.id
      this.spillsTriggered += 1
      this.savedCharsTotal += artifact.savedChars
      this.savedTokensTotal += artifact.savedEstimatedTokens

      this.pushEvent({
        kind: 'spill',
        sessionId: input.sessionId,
        agent: input.agent,
        tool: input.tool,
        artifactId: artifact.id,
        savedChars: artifact.savedChars,
        savedEstimatedTokens: artifact.savedEstimatedTokens,
        detail: `Spilled the "${input.tool}" result (${artifact.totalChars.toLocaleString('en-US')} chars) to artifact ${artifact.id}, saving about ${artifact.savedEstimatedTokens} tokens.`,
      })
    }

    // Store successful read-only results in a bounded, short-lived session cache.
    if (this.config.readCacheEnabled && input.readOnlyHint && !isError && !CACHE_EXEMPT_TOOLS.has(input.tool)) {
      const cachedResult: McpToolRawResult = {
        isError: false,
        content: (finalResult.content ?? []).map((b) => ({ ...b })),
        // Roadmap P3: keep the structured side too, so a cache hit answers
        // with the same object the first read returned.
        ...(finalResult.structuredContent !== undefined
          ? { structuredContent: finalResult.structuredContent }
          : {}),
      }
      const now = Date.now()
      this.storeReadCacheEntry(state, callKey, {
        result: cachedResult,
        expiresAt: now + this.config.readCacheTtlMs,
        hitCount: 0,
        createdAt: now,
        bytes: this.estimateReadCacheBytes(cachedResult),
      })
    }

    return { result: finalResult, spilled, artifactId }
  }
}
