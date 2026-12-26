import { createHash, randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { trimNoticeFor } from '../lib/output-schemas.js'
import { redactText, redactToolResultForTool } from '../lib/redact.js'
import { safeHead, safeTail } from '../lib/text-safety.js'
import { failCode } from '../lib/result.js'
import { ArtifactTooLargeError, type ArtifactSpillStore, type ArtifactStoreStats } from './artifacts.js'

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
  // A peer can change shared work without invalidating this session's cache.
  'task_list',
  'handover_list',
  'agent_stats',
  'agent_activity',
  'swarm_status',
  'swarm_list',
  'tool_search',
  'tool_dispatch',
  'code_mode_exec',
  'goal_verify',
  'goal_resume_brief',
  'artifact_read',
  'artifact_grep',
  // R450: fs_read keeps its own per-session mtime+SHA-256 read-once guard;
  // a short-lived result cache could serve bytes after the file changed.
  'fs_read',
  // These report the state of a tree, a zone or a site at this moment; a cached
  // copy would say "clean" right after a write. Roadmap A5 and A6.
  'pr_prepare',
  'deploy_plan',
  'deploy_status',
  // R449: a diff impact report must reflect the current git tree and index,
  // including commits or edits made outside this MCP session.
  'code_impact',
  // R464: a secret scan must reflect edits and staged changes immediately.
  'secret_scan',
  // R465: code health must reflect edits and changed files immediately.
  'code_health',
  // R472: symbol_trace reads source at call time; avoid stale matches after edits.
  'symbol_trace',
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

/**
 * Drop the indentation of a JSON answer. Only text that is exactly what
 * `JSON.stringify(value, null, 2)` writes is touched, so nothing else about the
 * answer can change (duplicate keys, large numbers and file bodies included).
 */
function compactJsonResult(result: McpToolRawResult): McpToolRawResult {
  const content = result?.content
  const text = content?.length === 1 && content[0].type === 'text' ? content[0].text : undefined
  if (typeof text !== 'string' || !/^[{[]\n/.test(text)) return result
  try {
    const value = JSON.parse(text) as unknown
    if (JSON.stringify(value, null, 2) !== text) return result
    return { ...result, content: [{ ...content![0], text: JSON.stringify(value) }] }
  } catch {
    return result
  }
}

/** The reverse for people: the operator console shows a tool answer as text. */
export function indentCompactJson(text: string): string {
  if (!/^[{[]/.test(text)) return text
  try {
    const value = JSON.parse(text) as unknown
    return JSON.stringify(value) === text ? JSON.stringify(value, null, 2) : text
  } catch {
    return text
  }
}

export class ContextGuardService {
  private readonly configFile: string
  private readonly artifacts: ArtifactSpillStore
  private config: ContextGuardConfig = { ...DEFAULT_CONTEXT_GUARD_CONFIG }
  private corruptError: Error | null = null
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
    const read = await readJsonStateFile(this.configFile, { store: 'context-guard', requireObject: true })
    if (!read.ok) {
      this.corruptError = read.error
      return
    }
    if (!read.missing) {
      this.config = clampConfig(read.value as Partial<ContextGuardConfig>, DEFAULT_CONTEXT_GUARD_CONFIG)
    }
  }

  getConfig(): ContextGuardConfig {
    if (this.corruptError) throw this.corruptError
    return { ...this.config }
  }

  async updateConfig(patch: Partial<ContextGuardConfig>): Promise<ContextGuardConfig> {
    return withLock(this.lockDir, 'context-guard', async () => {
      if (this.corruptError) throw this.corruptError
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
    /** R86: the caller token; artifacts are visible only to their owner. */
    ownerId?: string | null
    /** R86: true when the host declared the MCP resources capability. */
    clientSupportsResources?: boolean
    /** R86: artifact (default) or complete inline result. */
    largeResultMode?: 'artifact' | 'complete'
  }): Promise<{
    result: McpToolRawResult
    spilled: boolean
    artifactId: string | null
  }> {
    if (!this.config.enabled) {
      return {
        result: redactToolResultForTool(input.result, input.tool, input.extraSecrets ?? []),
        spilled: false,
        artifactId: null,
      }
    }

    const state = this.getSessionState(input.sessionId)
    const callKey = `${input.tool}:${hashToolArgs(input.args)}`
    const isError = Boolean(input.result?.isError)
    const textBlocks = (input.result?.content ?? []).filter((c) => c.type === 'text' && typeof c.text === 'string')
    const combinedText = textBlocks.map((c) => c.text!).join('\n')
    const combinedBytes = Buffer.byteLength(combinedText, 'utf8')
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

    // Indentation costs a model about a quarter of a typical answer and carries nothing.
    // The spilled copy below keeps it, because artifacts are read line by line.
    const compacted = compactJsonResult(input.result)
    const inlineBytes = compacted === input.result ? combinedBytes : Buffer.byteLength(compacted.content![0].text!, 'utf8')
    let finalResult: typeof input.result & { structuredContent?: Record<string, unknown> } = compacted
    let spilled = false
    let artifactId: string | null = null

    // R86: a result at or below the inline limit stays complete and unchanged.
    // A result above the limit is stored in full as an artifact (or returned in
    // full in the opt-in complete mode) and always carries resource_link plus
    // exact byte counts. No result is ever cut into a silent preview.
    const configuredLimit =
      typeof input.maxInlineOverrideChars === 'number' && Number.isFinite(input.maxInlineOverrideChars)
        ? Math.min(Math.max(Math.floor(input.maxInlineOverrideChars), 1_000), 200_000)
        : this.config.maxInlineOutputChars
    const effectiveLimit = Math.max(1, configuredLimit)
    const supportsResources = input.clientSupportsResources === true
    const completeMode = input.largeResultMode === 'complete'

    if (
      this.config.spillEnabled &&
      !isError &&
      !SPILL_EXEMPT_TOOLS.has(input.tool) &&
      inlineBytes > effectiveLimit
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

      const headLen = Math.min(this.config.previewHeadChars, Math.max(200, Math.floor(effectiveLimit * 0.25)))
      const tailLen = Math.min(this.config.previewTailChars, Math.max(100, Math.floor(effectiveLimit * 0.15)))
      const headPreview = safeHead(redactedFull, headLen)
      const tailPreview = redactedFull.length > headLen + tailLen ? safeTail(redactedFull, tailLen) : ''
      const previewBytes = Buffer.byteLength(headPreview, 'utf8') + Buffer.byteLength(tailPreview, 'utf8')

      const approximateEnvelope = {
        spilledToArtifact: true,
        complete: false,
        artifactId: 'art_0000000000000000',
        sha256: '',
        tool: input.tool,
        totalChars: redactedFull.length,
        totalBytes: Buffer.byteLength(redactedFull, 'utf8'),
        totalLines: redactedFull.split('\n').length,
        inlineBudgetBytes: effectiveLimit,
        inlineBudgetChars: effectiveLimit,
        returnedBytes: previewBytes,
        omittedBytes: Math.max(0, Buffer.byteLength(redactedFull, 'utf8') - previewBytes),
        savedEstimatedTokens: 0,
        resourceUri: '',
        resourceUriComplete: '',
        resourceLink: { type: 'resource_link', uri: '', mimeType: 'text/plain', size: 0, sha256: '' },
        nextActions: {},
        headPreview,
        tailPreview,
      }
      const approxInlineLen = JSON.stringify(approximateEnvelope).length

      let stored: { artifact: Awaited<ReturnType<ArtifactSpillStore['spill']>>['artifact'] }
      try {
        stored = await this.artifacts.spill({
          tool: input.tool,
          sessionId: input.sessionId,
          agent: input.agent,
          ownerId: input.ownerId ?? null,
          argsPreview,
          content: redactedFull,
          inlineCharsReturned: approxInlineLen,
          previewHeadChars: headLen,
          previewTailChars: tailLen,
        })
      } catch (error) {
        const message =
          error instanceof ArtifactTooLargeError
            ? `RESULT_TOO_LARGE: ${error.message}`
            : `RESULT_ARTIFACT_FAILED: The result could not be stored as an artifact: ${error instanceof Error ? error.message : String(error)}`
        const hint =
          'Ask for a smaller result (smaller limit or line range, a filter, a narrower query or a smaller page) and retry. The server will not cut the result into a silent preview.'
        return {
          result: failCode(error instanceof ArtifactTooLargeError ? 'RESULT_TOO_LARGE' : 'RESULT_ARTIFACT_FAILED', message, hint),
          spilled: false,
          artifactId: null,
        }
      }
      const artifact = stored.artifact

      const legacyResourceUri = `agentenv://artifacts/${artifact.id}`
      const contentResourceUri = `agentenv://artifacts/${artifact.id}/content`
      const resourceLink = {
        type: 'resource_link' as const,
        uri: contentResourceUri,
        name: `${input.tool}-result-${artifact.id}`,
        title: `Complete result of ${input.tool} (${artifact.totalBytes} bytes)`,
        description: `Complete redacted result of ${input.tool}. ${artifact.totalBytes} bytes, ${artifact.totalChars} chars, ${artifact.totalLines} lines. sha256:${artifact.sha256}. Read it with resources/read on this URI, or call artifact_read / GET /api/artifacts/${artifact.id}.`,
        mimeType: 'text/plain',
        size: artifact.totalBytes,
        sha256: artifact.sha256,
        expiresAt: artifact.expiresAt ?? null,
      }
      const omittedBytes = completeMode ? 0 : Math.max(0, artifact.totalBytes - previewBytes)
      const retrieval = {
        method: 'resources/read',
        uri: contentResourceUri,
        mimeType: 'text/plain',
        size: artifact.totalBytes,
        sha256: artifact.sha256,
        artifactRead: `artifact_read({ artifactId: "${artifact.id}", offsetLine: 1, limitLines: 120 })`,
        artifactGrep: `artifact_grep({ artifactId: "${artifact.id}", pattern: "<text to find>" })`,
        http: `GET /api/artifacts/${artifact.id}`,
      }
      const incompleteMessage = `This inline response is incomplete: ${omittedBytes} of ${artifact.totalBytes} bytes are omitted from the preview. The complete result is stored as artifact ${artifact.id}; read it with resources/read on ${contentResourceUri}.`
      const oldClientFallback = supportsResources
        ? null
        : `Your client did not declare the resources capability. The inline preview is incomplete; where the rest is: artifact ${artifact.id} at ${legacyResourceUri}. Read it with artifact_read({ artifactId: "${artifact.id}", offsetLine: 1, limitLines: 120 }) or artifact_grep, or GET /api/artifacts/${artifact.id}.`
      const envelope: Record<string, unknown> = {
        spilledToArtifact: true,
        complete: completeMode,
        incomplete: !completeMode,
        artifactId: artifact.id,
        sha256: artifact.sha256,
        tool: input.tool,
        totalChars: artifact.totalChars,
        totalBytes: artifact.totalBytes,
        totalLines: artifact.totalLines,
        inlineBudgetBytes: effectiveLimit,
        inlineBudgetChars: effectiveLimit,
        returnedBytes: completeMode ? artifact.totalBytes : previewBytes,
        omittedBytes,
        previewBytes,
        savedChars: artifact.savedChars,
        savedEstimatedTokens: artifact.savedEstimatedTokens,
        resourceUri: legacyResourceUri,
        resourceUriComplete: contentResourceUri,
        resourceLink,
        clientSupportsResources: supportsResources,
        retrieval,
        whereIsTheRest: contentResourceUri,
        message: completeMode
          ? `The complete result (${artifact.totalBytes} bytes) is returned inline and also stored as artifact ${artifact.id} (${contentResourceUri}). 0 bytes omitted.`
          : incompleteMessage,
        ...(oldClientFallback ? { oldClientFallback } : {}),
        nextActions: {
          readLines: `artifact_read({ artifactId: "${artifact.id}", offsetLine: 1, limitLines: 120 })`,
          search: `artifact_grep({ artifactId: "${artifact.id}", pattern: "<text to search>" })`,
          resourcesRead: `resources/read({ uri: "${contentResourceUri}" })`,
        },
        headPreview,
        tailPreview,
      }

      if (completeMode && input.result?.structuredContent !== undefined) {
        // A complete structured answer keeps its shape and adds the envelope
        // fields, so a caller can read both the full object and the artifact link.
        let merged: Record<string, unknown> = { ...input.result.structuredContent, ...envelope }
        let textOut: string | null = null
        try {
          const parsed = JSON.parse(combinedText) as unknown
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            merged = { ...(parsed as Record<string, unknown>), ...envelope }
            textOut = JSON.stringify(merged)
          }
        } catch {
          // keep fallback text below
        }
        finalResult = {
          content: [{ type: 'text', text: textOut ?? JSON.stringify(merged) }, resourceLink],
          structuredContent: merged,
        }
      } else if (completeMode) {
        finalResult = {
          content: [
            ...(input.result.content ?? []),
            { type: 'text', text: JSON.stringify(envelope) },
            resourceLink,
          ],
        }
      } else {
        finalResult = {
          // Roadmap P3: a tool with an output schema must not answer with a cut
          // object. The structured side becomes the trim notice, which is the
          // second branch of every structured schema, and names the artifact.
          ...(input.result?.structuredContent !== undefined
            ? {
                structuredContent: trimNoticeFor({
                  tool: input.tool,
                  artifactId: artifact.id,
                  resourceUri: legacyResourceUri,
                  totalChars: artifact.totalChars,
                  inlineBudgetChars: effectiveLimit,
                }),
              }
            : {}),
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                input.result?.structuredContent !== undefined
                  ? { ...envelope, structuredContentTrimmed: true }
                  : envelope,
              ),
            },
            resourceLink,
          ],
        }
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
        detail: `Stored the complete "${input.tool}" result (${artifact.totalBytes.toLocaleString('en-US')} bytes) as artifact ${artifact.id}; ${completeMode ? 'returned complete' : `${omittedBytes.toLocaleString('en-US')} preview bytes omitted`}.`,
      })
    }

    finalResult = redactToolResultForTool(finalResult, input.tool, input.extraSecrets ?? [])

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
