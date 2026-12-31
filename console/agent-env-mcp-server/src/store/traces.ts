import { randomBytes } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { appendFile, open, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { logSafeError } from '../lib/safe-log.js'
import { redactMessage, redactText } from '../lib/redact.js'
import { withLock } from '../lib/lock.js'
import { SESSION_BUDGET_IDLE_MS, tokenBudgetSnapshot, type TokenBudgetSettings, type TokenBudgetSnapshot } from '../lib/token-budget.js'
import { resolveMcpProfileSelection } from '../tools/env.js'
import { canAccessOwner, type OwnerAccess } from './access.js'
import { currentMeteringAttribution } from '../lib/request-storage.js'

export interface TraceEvent {
  id: string
  ts: string
  sessionId: string
  agent: string
  kind: 'session-start' | 'session-end' | 'tool' | 'custom'
  tool?: string
  status: 'ok' | 'error'
  durationMs?: number
  args?: string
  error?: string
  outputChars?: number
  /** UTF-8 byte size of the text result (R8d OTel span attribute). */
  outputBytes?: number
  tokens?: number
  /** R9/R15: tokens of the tool result alone; measured when tokensMeasured is true. */
  resultTokens?: number
  /** R15: true only when tokens/resultTokens came from the tokenizer, never for ceil(chars/4). */
  tokensMeasured?: boolean
  tokenizer?: string
  tokenizerEncoding?: string
  tokenizerVersion?: string
  /** R15: visible reason when tokensMeasured is false (fallback estimate). */
  tokenEstimateReason?: string
  /** R9: MCP profile the session ran under (full, gateway, coding, stdio, ...). */
  profile?: string
  /** The 32 hex trace id this call ran under (roadmap P7). */
  traceId?: string
  /** R194: token that caused this event; null/missing means operator-only legacy data. */
  tokenId?: string | null
  /** R583: header-keyed metering attribution (Mcp-Method / Mcp-Name with body fallback). */
  mcpMethod?: string
  mcpName?: string | null
  mcpAttribution?: 'header' | 'body-fallback' | 'header-mismatch'
  mcpHeaderMismatch?: boolean
  mcpHeaderMethod?: string | null
  mcpHeaderName?: string | null
  mcpBodyMethod?: string | null
  mcpBodyName?: string | null
  /** R583: estimated call cost in USD from the tokenizer measurement. */
  costUsd?: number
  meta?: Record<string, unknown>
}

export interface TraceReadFilter {
  sessionId?: string
  tool?: string
  status?: 'ok' | 'error'
  traceId?: string
  limit?: number
  /** R194: omitted means operator view (internal callers keep their old scope). */
  access?: OwnerAccess
}

export interface TraceSummary {
  events: number
  sessions: number
  lastAt: string | null
  errors: number
}

export interface SessionTokenUsage {
  sessionId: string
  tokens: number
  resultTokens: number
  calls: number
  lastAt: string | null
}

export interface TokenSavingsReport {
  generatedAt: string
  source: {
    traceFile: string
    eventsAnalyzed: number
    calls: number
    sessions: number
  }
  totals: {
    calls: number
    tokens: number
    resultTokens: number
    sessions: number
    profiles: number
  }
  /** R199: cost per token id; legacy events without tokenId group as `unattributed` (operator only). */
  byToken: Array<{
    key: string
    tokenId: string | null
    unattributed: boolean
    /** Filled by the console /api/costs route from the token store when available. */
    label?: string | null
    calls: number
    tokens: number
    resultTokens: number
    sessions: number
    sharePct: number
  }>
  /** R199: `all` for the operator/admin view (with unattributed), `own` for a token view. */
  byTokenScope: 'all' | 'own'
  topTools: Array<{
    tool: string
    calls: number
    tokens: number
    resultTokens: number
    averageTokens: number
    sharePct: number
  }>
  topProfiles: Array<{
    profile: string
    calls: number
    tasks: number
    tokens: number
    resultTokens: number
    averageTokensPerCall: number
    averageTokensPerTask: number
    sharePct: number
    tools: number
  }>
  gatewaySavings: {
    tasks: number
    calls: number
    fullTokens: number
    fullSchemaTokensPerTask: number
    fullSchemaTokensTotal: number
    gatewaySchemaTokensPerTask: number
    gatewaySchemaTokensTotal: number
    schemaTokensSource: 'measured' | 'estimated'
    schemaTokenizer: string | null
    schemaTokenizerVersion: string | null
    gatewayMetaOverheadPerCall: number | null
    gatewayMetaOverheadTotal: number | null
    dispatchSamples: number
    dispatchMeasured: boolean
    dispatchReason: string | null
    projectedFullTokens: number
    projectedGatewayTokens: number
    estimatedSavingTokens: number
    estimatedSavingPct: number
    estimatedSavingPerTaskTokens: number
    topFullTools: Array<{ tool: string; calls: number; tokens: number }>
  }
  /** R152: tool_search cost versus saved schema tokens; measurement, not ranking. */
  searchOverhead: {
    measurementOnly: true
    note: string
    searchCalls: number
    describeCalls: number
    dispatchCalls: number
    dispatchSuccesses: number
    searchTokens: number
    schemaSavedTokens: number
    overheadRatio: number
    searchTokensPctOfSaved: number
    dispatchSuccessPct: number
  }
  recommendation: {
    id: 'switch_full_to_gateway' | 'trim_top_tool_output'
    title: string
    message: string
    action: string
    estimatedSavingTokens: number
    estimatedSavingPct?: number
    tasks?: number
    calls?: number
    topTools?: Array<{ tool: string; calls: number; tokens: number }>
  } | null
}

export interface TraceAnalysis {
  generatedAt: string
  totals: {
    events: number
    calls: number
    errors: number
    errorRate: number
    averageMs: number
    p50Ms: number
    p95Ms: number
    maxMs: number
    tokens: number
    averageTokens: number
    errorTokens: number
    /** R8c resilience metrics, derived from trace event `meta`. */
    timeouts: number
    retries: number
    circuitOpens: number
    circuitBlocked: number
    idempotentReplays: number
  }
  tools: Array<{
    tool: string
    calls: number
    errors: number
    errorRate: number
    p50Ms: number
    p95Ms: number
    tokens: number
    averageTokens: number
    /** R8c resilience metrics per tool. */
    timeouts: number
    retries: number
    circuitOpens: number
    circuitBlocked: number
    idempotentReplays: number
  }>
  sessions: Array<{
    sessionId: string
    agent: string
    startedAt: string
    endedAt: string | null
    calls: number
    errors: number
    durationMs: number
    active: boolean
    tokens: number
  }>
  duplicates: Array<{
    tool: string
    args: string
    count: number
    tokens: number
    saving: number
  }>
  failures: Array<{
    tool: string
    count: number
    message: string
    lastAt: string
  }>
  insights: string[]
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round(sorted[idx] ?? 0)
}

export interface TraceCacheOptions {
  maxEntries?: number
  maxBytes?: number
  ttlMs?: number
  /** R180: largest trace file prefix read into memory at once; larger files are read from the tail. */
  maxReadBytes?: number
}

interface TraceCache {
  events: TraceEvent[]
  file: BigIntStats
  loadedAt: number
}

function sameSnapshot(a: BigIntStats, b: BigIntStats): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size &&
    a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs
}

const VALID_TRACE_KINDS = new Set(['session-start', 'session-end', 'tool', 'custom'])

function isValidTraceEvent(value: unknown): value is TraceEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const ev = value as Record<string, unknown>
  if (typeof ev.sessionId !== 'string' || ev.sessionId.length === 0) return false
  if (ev.ts !== undefined && (typeof ev.ts !== 'string' || !Number.isFinite(Date.parse(ev.ts)))) return false
  if (ev.status !== 'ok' && ev.status !== 'error') return false
  if (ev.kind !== undefined && (typeof ev.kind !== 'string' || !VALID_TRACE_KINDS.has(ev.kind))) return false
  if (ev.id !== undefined && typeof ev.id !== 'string') return false
  if (ev.agent !== undefined && typeof ev.agent !== 'string') return false
  return true
}

export class TraceStore {
  private readonly filePath: string
  private pendingBatch: TraceEvent[] | null = null
  private writeQueue: Promise<void> = Promise.resolve()
  private readonly cacheOptions: Required<TraceCacheOptions>
  private cache: TraceCache | null = null
  /** R180: one in-flight read at a time, so two callers do not parse the same file twice. */
  private loading: Promise<TraceEvent[]> | null = null

  constructor(
    private readonly dir: string,
    private readonly retention = 4000,
    options: TraceCacheOptions = {},
  ) {
    this.filePath = join(dir, 'events.jsonl')
    this.cacheOptions = {
      maxEntries: Math.max(1, Math.floor(options.maxEntries ?? 5000)),
      maxBytes: Math.max(1, Math.floor(options.maxBytes ?? 8_000_000)),
      ttlMs: Math.max(1_000, Math.floor(options.ttlMs ?? 30_000)),
      maxReadBytes: Math.max(1, Math.floor(options.maxReadBytes ?? 8_000_000)),
    }
  }

  async init(): Promise<void> {
    await ensureDir(this.dir)
  }

  record(input: Omit<TraceEvent, 'id' | 'ts'> & { id?: string; ts?: string }): TraceEvent {
    const attribution = currentMeteringAttribution()
    const attributionMeta = attribution
      ? {
          mcpMeteringMethod: attribution.method,
          mcpMeteringName: attribution.name,
          mcpMeteringSource: attribution.source,
          mcpHeaderMismatch: attribution.mismatch,
          mcpHeaderMethod: attribution.headerMethod,
          mcpHeaderName: attribution.headerName,
          mcpBodyMethod: attribution.bodyMethod,
          mcpBodyName: attribution.bodyName,
        }
      : null
    const mergedMeta =
      attributionMeta || input.meta !== undefined
        ? { ...(attributionMeta ?? {}), ...(input.meta ?? {}) }
        : undefined
    const event: TraceEvent = {
      id: input.id ?? `trc_${randomBytes(5).toString('hex')}`,
      ts: input.ts ?? new Date().toISOString(),
      sessionId: input.sessionId,
      agent: input.agent,
      kind: input.kind,
      status: input.status,
      ...(input.tool !== undefined ? { tool: input.tool } : {}),
      ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
      ...(input.args !== undefined ? { args: redactText(input.args) } : {}),
      ...(input.error !== undefined ? { error: redactText(input.error) } : {}),
      ...(input.outputChars !== undefined ? { outputChars: input.outputChars } : {}),
      ...(input.outputBytes !== undefined ? { outputBytes: input.outputBytes } : {}),
      ...(input.tokens !== undefined ? { tokens: input.tokens } : {}),
      ...(input.resultTokens !== undefined ? { resultTokens: input.resultTokens } : {}),
      ...(input.tokensMeasured !== undefined ? { tokensMeasured: input.tokensMeasured } : {}),
      ...(input.tokenizer !== undefined ? { tokenizer: input.tokenizer } : {}),
      ...(input.tokenizerEncoding !== undefined ? { tokenizerEncoding: input.tokenizerEncoding } : {}),
      ...(input.tokenizerVersion !== undefined ? { tokenizerVersion: input.tokenizerVersion } : {}),
      ...(input.tokenEstimateReason !== undefined ? { tokenEstimateReason: input.tokenEstimateReason } : {}),
      ...(input.profile !== undefined ? { profile: input.profile } : {}),
      ...(input.traceId !== undefined ? { traceId: input.traceId } : {}),
      ...(input.tokenId !== undefined ? { tokenId: input.tokenId } : {}),
      ...(attribution
        ? {
            mcpMethod: input.mcpMethod ?? attribution.method,
            mcpName: input.mcpName !== undefined ? input.mcpName : attribution.name,
            mcpAttribution: input.mcpAttribution ?? attribution.source,
            mcpHeaderMismatch: input.mcpHeaderMismatch ?? attribution.mismatch,
            mcpHeaderMethod: input.mcpHeaderMethod !== undefined ? input.mcpHeaderMethod : attribution.headerMethod,
            mcpHeaderName: input.mcpHeaderName !== undefined ? input.mcpHeaderName : attribution.headerName,
            mcpBodyMethod: input.mcpBodyMethod !== undefined ? input.mcpBodyMethod : attribution.bodyMethod,
            mcpBodyName: input.mcpBodyName !== undefined ? input.mcpBodyName : attribution.bodyName,
          }
        : {}),
      ...(input.costUsd !== undefined ? { costUsd: input.costUsd } : {}),
      ...(mergedMeta !== undefined ? { meta: redactMessage(mergedMeta) } : {}),
    }

    // A read started before this append cannot satisfy a later request.
    this.loading = null
    // Coalesce only events waiting for the same writer. Never delay a lone
    // event or add to a batch once its flush has started.
    if (this.pendingBatch && this.pendingBatch.length < 64) {
      this.pendingBatch.push(event)
      return event
    }
    const batch = [event]
    this.pendingBatch = batch
    this.writeQueue = this.writeQueue
      .catch(() => {})
      .then(async () => {
        if (this.pendingBatch === batch) this.pendingBatch = null
        await ensureDir(this.dir)
        const valid: TraceEvent[] = []
        let failure: unknown
        let line = ''
        for (const entry of batch) {
          try {
            line += JSON.stringify(entry) + '\n'
            valid.push(entry)
          } catch (error) {
            failure ??= error ?? new Error('Trace event could not be serialized')
          }
        }
        if (!valid.length) throw failure
        await withLock(join(this.dir, '.locks'), 'events', async () => {
          const cached = this.cache
          const before = cached ? await stat(this.filePath, { bigint: true }).catch(() => null) : null
          await appendFile(this.filePath, line, 'utf8')
          if (!cached || !before || !sameSnapshot(cached.file, before) || this.cache !== cached) {
            this.cache = null
            return
          }
          // Carry a warm cache forward only when we appended to its exact snapshot.
          const after = await stat(this.filePath, { bigint: true }).catch(() => null)
          if (!after || after.ino !== before.ino || after.dev !== before.dev ||
            after.size !== before.size + BigInt(Buffer.byteLength(line)) ||
            cached.events.length + valid.length > Math.min(this.cacheOptions.maxEntries, this.retention * 1.25) ||
            after.size > Math.min(this.cacheOptions.maxBytes, this.cacheOptions.maxReadBytes)) {
            this.cache = null
            return
          }
          cached.events.push(...valid)
          cached.file = after
          cached.loadedAt = Date.now()
        })
        if (failure) throw failure
      })

    // record() is synchronous. Observe a background failure immediately,
    // keeping the rejected queue intact for callers that require durability.
    void this.writeQueue.catch(error => logSafeError('[traces] append failed', error))
    return event
  }

  async waitForPending(): Promise<void> {
    await this.writeQueue.catch(() => {})
  }

  /** R368: wait for the queued write and propagate a failed append to the caller. */
  async waitForPendingStrict(): Promise<void> {
    await this.writeQueue
  }

  private async loadAll(): Promise<TraceEvent[]> {
    if (this.loading) return (await this.loading).slice()
    const pending = this.loadAllUncached().finally(() => {
      if (this.loading === pending) this.loading = null
    })
    this.loading = pending
    return (await pending).slice()
  }

  /**
   * R180: read the last `bytes` of a file as UTF-8, starting at a line boundary.
   * A trace log that grew past the read budget is never loaded whole, so one
   * request cannot exhaust the heap and kill the process behind the proxy.
   */
  private async readTail(filePath: string, size: number, bytes: number): Promise<string> {
    // Inspect the preceding byte so a complete first row is never discarded.
    const start = Math.max(0, size - bytes - 1)
    const length = size - start
    const handle = await open(filePath, 'r')
    try {
      const buffer = Buffer.allocUnsafe(length)
      let offset = 0
      while (offset < length) {
        const { bytesRead } = await handle.read(buffer, offset, length - offset, start + offset)
        if (bytesRead <= 0) break
        offset += bytesRead
      }
      let text = buffer.subarray(0, offset).toString('utf8')
      if (size > bytes) {
        const firstBreak = text.indexOf('\n')
        text = firstBreak >= 0 ? text.slice(firstBreak + 1) : ''
      }
      return text
    } finally {
      await handle.close().catch(() => undefined)
    }
  }

  private async loadAllUncached(): Promise<TraceEvent[]> {
    await this.waitForPending()
    const info = await stat(this.filePath, { bigint: true }).catch(() => null)
    if (!info) {
      this.cache = null
      return []
    }
    const now = Date.now()
    if (this.cache && sameSnapshot(this.cache.file, info) && now - this.cache.loadedAt <= this.cacheOptions.ttlMs) {
      return this.cache.events.slice()
    }
    const truncated = info.size > this.cacheOptions.maxReadBytes
    const raw = truncated
      ? await this.readTail(this.filePath, Number(info.size), this.cacheOptions.maxReadBytes)
      : await readTextFile(this.filePath)
    if (!raw) {
      this.cache = null
      return []
    }
    const events: TraceEvent[] = []
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const event: unknown = JSON.parse(trimmed)
        // A torn write can leave valid JSON (including {} or partial objects) that is not an event.
        if (isValidTraceEvent(event)) events.push(event)
      } catch {
        // skip malformed line
      }
    }
    if (truncated || events.length > this.retention * 1.25) {
      const kept = events.slice(-this.retention)
      // An append or another reader's compaction may have replaced our
      // snapshot. Defer trimming to the next read if the file changed.
      await withLock(join(this.dir, '.locks'), 'events', async () => {
        const current = await stat(this.filePath, { bigint: true })
        if (!sameSnapshot(current, info)) return
        await writeFileAtomic(this.filePath, `${kept.map((e) => JSON.stringify(e)).join('\n')}\n`)
      }).catch(() => {})
      this.cache = null
      return kept
    }
    if (info.size <= this.cacheOptions.maxBytes && events.length <= this.cacheOptions.maxEntries) {
      this.cache = { events: events.slice(), file: info, loadedAt: now }
    } else {
      this.cache = null
    }
    return events
  }

  async read(filter: TraceReadFilter = {}): Promise<TraceEvent[]> {
    const all = await this.loadAll()
    const filtered = all.filter((e) => {
      if (!canAccessOwner(e.tokenId, filter.access)) return false
      if (filter.sessionId && e.sessionId !== filter.sessionId) return false
      if (filter.tool && e.tool !== filter.tool) return false
      if (filter.status && e.status !== filter.status) return false
      if (filter.traceId && e.traceId !== filter.traceId) return false
      return true
    })
    const limit = filter.limit ?? 200
    return filtered.slice(-limit).reverse()
  }

  /** Derive counts and visible session keys from one retained, owner-scoped snapshot. */
  private async summarize(access?: OwnerAccess) {
    const sessions = new Set<string>()
    const summary: TraceSummary = { events: 0, sessions: 0, errors: 0, lastAt: null }
    for (const event of await this.loadAll()) {
      if (!canAccessOwner(event.tokenId, access)) continue
      sessions.add(event.sessionId)
      summary.events++
      if (event.status === 'error') summary.errors++
      summary.lastAt = event.ts
    }
    summary.sessions = sessions.size
    return { summary, sessions }
  }

  async overview(access: OwnerAccess) {
    const { summary, sessions } = await this.summarize(access)
    return { summary, sessionIds: access.operator ? [] : [...sessions] }
  }

  async summary(access?: OwnerAccess): Promise<TraceSummary> {
    return (await this.summarize(access)).summary
  }

  /**
   * R9: token usage of one session, read from the same trace events the
   * report uses. Dispatched inner calls (`meta.dispatched`) are not charged
   * twice: their outer `tool_dispatch`/`code_mode_exec` call is charged.
   *
   * With `idleResetMs`, usage starts again after a pause that long. A stateless
   * client keeps one session id for the life of its token, so without this its
   * budget would never recover. Refused calls do not count as activity.
   */
  async sessionTokenUsage(sessionId: string, access?: OwnerAccess, idleResetMs?: number): Promise<SessionTokenUsage> {
    const all = await this.loadAll()
    let tokens = 0
    let resultTokens = 0
    let calls = 0
    let lastAt: string | null = null
    for (const e of all) {
      if (!canAccessOwner(e.tokenId, access)) continue
      if (e.kind !== 'tool' || e.sessionId !== sessionId || e.meta?.dispatched === true) continue
      if (idleResetMs && e.meta?.budgetStop === true) continue
      if (idleResetMs && lastAt && Date.parse(e.ts) - Date.parse(lastAt) >= idleResetMs) {
        tokens = 0
        resultTokens = 0
        calls = 0
      }
      tokens += e.tokens ?? 0
      resultTokens += e.resultTokens ?? Math.ceil((e.outputChars ?? 0) / 4)
      calls += 1
      if (!lastAt || e.ts > lastAt) lastAt = e.ts
    }
    if (idleResetMs && lastAt && Date.now() - Date.parse(lastAt) >= idleResetMs) {
      return { sessionId, tokens: 0, resultTokens: 0, calls: 0, lastAt }
    }
    return { sessionId, tokens, resultTokens, calls, lastAt }
  }

  async tokenBudgetStatus(
    sessionId: string,
    settings: TokenBudgetSettings,
    access?: OwnerAccess,
  ): Promise<TokenBudgetSnapshot & { sessionId: string; calls: number }> {
    const usage = await this.sessionTokenUsage(sessionId, access, SESSION_BUDGET_IDLE_MS)
    return { ...tokenBudgetSnapshot(usage.tokens, settings), sessionId, calls: usage.calls }
  }

  /**
   * R9: savings report over the real trace in `AGENT_ENV_HOME`. It names the
   * most expensive tools and profiles, then projects the same full-profile
   * tasks on the 3-tool gateway profile using the profile schema estimate and
   * the dispatch overhead observed in gateway sessions (0 when no gateway
   * sample exists yet). It returns at most one data-backed recommendation.
   */
  async tokenSavingsReport(
    options: { sessionId?: string; limit?: number; access?: OwnerAccess; tokenId?: string } = {},
  ): Promise<TokenSavingsReport> {
    const limit = Math.min(50, Math.max(1, Math.floor(options.limit ?? 10)))
    const operatorView = !options.access || options.access.operator === true
    const tokenFilter = typeof options.tokenId === 'string' && options.tokenId.trim() ? options.tokenId.trim() : null
    const all = (await this.loadAll()).filter((e) => canAccessOwner(e.tokenId, options.access))
    const sessionScoped = all.filter((e) => e.kind === 'tool' && (!options.sessionId || e.sessionId === options.sessionId))
    const scoped = tokenFilter
      ? sessionScoped.filter((e) =>
          tokenFilter === 'unattributed' ? !(typeof e.tokenId === 'string' && e.tokenId.length > 0) : e.tokenId === tokenFilter,
        )
      : sessionScoped
    const visible = scoped.filter((e) => e.meta?.dispatched !== true)
    const nested = scoped.filter((e) => e.meta?.dispatched === true)
    const sumTokens = (list: TraceEvent[]): number => list.reduce((s, e) => s + (e.tokens ?? 0), 0)
    const sumResultTokens = (list: TraceEvent[]): number =>
      list.reduce((s, e) => s + (e.resultTokens ?? Math.ceil((e.outputChars ?? 0) / 4)), 0)
    const totalTokens = sumTokens(visible)
    const totalResultTokens = sumResultTokens(visible)
    const sharePct = (part: number): number => (totalTokens > 0 ? Number(((part / totalTokens) * 100).toFixed(1)) : 0)

    // R199: per-token cost breakdown. A token's view is already filtered to its
    // own events; unattributed legacy events are only in the operator view.
    const tokenMap = new Map<string, TraceEvent[]>()
    for (const e of visible) {
      const key = typeof e.tokenId === 'string' && e.tokenId.length > 0 ? e.tokenId : 'unattributed'
      const list = tokenMap.get(key) ?? []
      list.push(e)
      tokenMap.set(key, list)
    }
    const byToken = Array.from(tokenMap.entries())
      .map(([key, list]) => {
        const tokens = sumTokens(list)
        const unattributed = key === 'unattributed'
        return {
          key,
          tokenId: unattributed ? null : key,
          unattributed,
          calls: list.length,
          tokens,
          resultTokens: sumResultTokens(list),
          sessions: new Set(list.map((e) => e.sessionId)).size,
          sharePct: sharePct(tokens),
        }
      })
      .sort((a, b) => b.tokens - a.tokens || b.calls - a.calls || a.key.localeCompare(b.key))

    const toolMap = new Map<string, TraceEvent[]>()
    for (const e of visible) {
      const name = e.tool ?? 'unknown'
      const list = toolMap.get(name) ?? []
      list.push(e)
      toolMap.set(name, list)
    }
    const allTopTools = Array.from(toolMap.entries())
      .map(([tool, list]) => {
        const tokens = sumTokens(list)
        return {
          tool,
          calls: list.length,
          tokens,
          resultTokens: sumResultTokens(list),
          averageTokens: list.length > 0 ? Math.round(tokens / list.length) : 0,
          sharePct: sharePct(tokens),
        }
      })
      .sort((a, b) => b.tokens - a.tokens)

    const profileMap = new Map<string, TraceEvent[]>()
    for (const e of visible) {
      const profile = e.profile ?? 'unknown'
      const list = profileMap.get(profile) ?? []
      list.push(e)
      profileMap.set(profile, list)
    }
    const topProfiles = Array.from(profileMap.entries())
      .map(([profile, list]) => {
        const tokens = sumTokens(list)
        const sessions = new Set(list.map((e) => e.sessionId))
        const tools = new Set(list.map((e) => e.tool ?? 'unknown'))
        return {
          profile,
          calls: list.length,
          tasks: sessions.size,
          tokens,
          resultTokens: sumResultTokens(list),
          averageTokensPerCall: list.length > 0 ? Math.round(tokens / list.length) : 0,
          averageTokensPerTask: sessions.size > 0 ? Math.round(tokens / sessions.size) : 0,
          sharePct: sharePct(tokens),
          tools: tools.size,
        }
      })
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, limit)

    const fullEvents = visible.filter((e) => e.profile === 'full')
    const fullSessions = new Set(fullEvents.map((e) => e.sessionId))
    const fullTokens = sumTokens(fullEvents)
    const fullSelection = resolveMcpProfileSelection({ profile: 'full' })
    const gatewaySelection = resolveMcpProfileSelection({ profile: 'gateway' })
    const fullSchemaTokensPerTask =
      fullSelection.measuredSchemaTokensPerTurn ?? fullSelection.estimatedSchemaTokensPerTurn
    const gatewaySchemaTokensPerTask =
      gatewaySelection.measuredSchemaTokensPerTurn ?? gatewaySelection.estimatedSchemaTokensPerTurn
    const tasks = fullSessions.size
    const calls = fullEvents.length

    const gatewaySessionIds = new Set(visible.filter((e) => e.profile === 'gateway').map((e) => e.sessionId))
    const gatewayMetaNames = new Set(['tool_search', 'tool_dispatch', 'code_mode_exec'])
    const gatewayMetaTokens = sumTokens(
      visible.filter((e) => gatewaySessionIds.has(e.sessionId) && gatewayMetaNames.has(e.tool ?? '')),
    )
    const gatewayNestedTokens = sumTokens(nested.filter((e) => gatewaySessionIds.has(e.sessionId)))
    const gatewayUnderlyingCalls = nested.filter((e) => gatewaySessionIds.has(e.sessionId)).length
    const dispatchSamples = gatewayUnderlyingCalls
    const dispatchMeasured = dispatchSamples >= 5
    const observedOverhead = dispatchSamples > 0 ? Math.round(Math.max(0, gatewayMetaTokens - gatewayNestedTokens) / dispatchSamples) : 0
    const gatewayMetaOverheadPerCall = dispatchMeasured ? observedOverhead : null
    const dispatchReason = dispatchMeasured
      ? null
      : `dispatch_not_measured: ${dispatchSamples} gateway dispatch sample(s), at least 5 required`

    const fullToolMap = new Map<string, { tool: string; calls: number; tokens: number }>()
    for (const e of fullEvents) {
      const name = e.tool ?? 'unknown'
      const cur = fullToolMap.get(name) ?? { tool: name, calls: 0, tokens: 0 }
      cur.calls += 1
      cur.tokens += e.tokens ?? 0
      fullToolMap.set(name, cur)
    }
    const topFullTools = Array.from(fullToolMap.values())
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 3)

    const fullSchemaTokensTotal = fullSchemaTokensPerTask * tasks
    const gatewaySchemaTokensTotal = gatewaySchemaTokensPerTask * tasks
    const gatewayMetaOverheadTotal = gatewayMetaOverheadPerCall === null ? null : gatewayMetaOverheadPerCall * calls
    const overheadForProjection = gatewayMetaOverheadPerCall ?? 0
    const projectedFullTokens = fullTokens + fullSchemaTokensTotal
    const estimatedSavingTokens = Math.max(0, fullSchemaTokensTotal - gatewaySchemaTokensTotal - overheadForProjection * calls)
    const projectedGatewayTokens = projectedFullTokens - estimatedSavingTokens
    const estimatedSavingPct = projectedFullTokens > 0 ? Number(((estimatedSavingTokens / projectedFullTokens) * 100).toFixed(1)) : 0
    const estimatedSavingPerTaskTokens = tasks > 0 ? Math.round(estimatedSavingTokens / tasks) : 0

    // R152: search overhead from the trace. Counts and tokens only; this is a
    // measurement and never changes ranking, result order or tools/list.
    const fixedSelection = resolveMcpProfileSelection({ profile: 'coding' })
    const fixedSchemaTokensPerTask =
      fixedSelection.measuredSchemaTokensPerTurn ?? fixedSelection.estimatedSchemaTokensPerTurn
    const savedSchemaPerSession = Math.max(0, Math.round(fixedSchemaTokensPerTask - gatewaySchemaTokensPerTask))
    const searchEvents = visible.filter((e) => e.tool === 'tool_search')
    const describeEvents = visible.filter((e) => e.tool === 'tool_describe')
    const dispatchEvents = visible.filter((e) => e.tool === 'tool_dispatch')
    const searchCalls = searchEvents.length
    const describeCalls = describeEvents.length
    const dispatchCalls = dispatchEvents.length
    const dispatchSuccesses = dispatchEvents.filter(
      (e) => e.status !== 'error' && e.meta?.failure !== true,
    ).length
    const searchTokens = sumResultTokens(searchEvents)
    const searchSessions = new Set(searchEvents.map((e) => e.sessionId)).size
    const schemaSavedTokens = savedSchemaPerSession * searchSessions
    const pct = (part: number, total: number): number => (total > 0 ? Math.round((part / total) * 1000) / 10 : 0)
    const searchOverhead: TokenSavingsReport['searchOverhead'] = {
      measurementOnly: true,
      note: 'Measurement only: compares tool_search result tokens with estimated schema tokens saved by the gateway profile over the fixed coding profile. It is not ranking input and does not change result order or tools/list.',
      searchCalls,
      describeCalls,
      dispatchCalls,
      dispatchSuccesses,
      searchTokens,
      schemaSavedTokens,
      overheadRatio: schemaSavedTokens > 0 ? Math.round((searchTokens / schemaSavedTokens) * 1000) / 1000 : 0,
      searchTokensPctOfSaved: pct(searchTokens, schemaSavedTokens),
      dispatchSuccessPct: pct(dispatchSuccesses, dispatchCalls),
    }

    let recommendation: TokenSavingsReport['recommendation'] = null
    if (tasks > 0 && estimatedSavingTokens > 0) {
      recommendation = {
        id: 'switch_full_to_gateway',
        title: 'Switch full-profile tasks to the gateway profile',
        message: `${tasks} task(s) ran with the full profile (${calls} calls, ${fullTokens} result tokens). The full schema costs about ${fullSchemaTokensPerTask} tokens per turn vs ${gatewaySchemaTokensPerTask} for gateway (3 tools: tool_search, tool_dispatch, code_mode_exec). On the same ${tasks} task(s) gateway would save about ${estimatedSavingTokens} tokens (${estimatedSavingPct}% of about ${projectedFullTokens} estimated tokens), ${dispatchMeasured ? `after about ${gatewayMetaOverheadTotal} tokens of dispatch overhead.` : `with dispatch overhead not measured yet (${dispatchSamples} gateway dispatch sample(s), at least 5 required).`}`,
        action: `Use profile=gateway for these tasks; run token_savings_report again to compare.`,
        estimatedSavingTokens,
        estimatedSavingPct,
        tasks,
        calls,
        topTools: topFullTools,
      }
    } else if (allTopTools.length > 0 && allTopTools[0]!.tokens > 0 && allTopTools[0]!.sharePct >= 50) {
      const top = allTopTools[0]!
      recommendation = {
        id: 'trim_top_tool_output',
        title: `Reduce "${top.tool}" output`,
        message: `Tool "${top.tool}" is ${top.sharePct}% of all tokens (${top.tokens} of ${totalTokens} across ${top.calls} calls, average ${top.averageTokens} tokens per call).`,
        action: `Request less data from "${top.tool}" (smaller limit or narrower filter) or use a summary tool first.`,
        estimatedSavingTokens: Math.round(top.tokens * 0.5),
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      source: {
        traceFile: this.filePath,
        eventsAnalyzed: scoped.length,
        calls: visible.length,
        sessions: new Set(visible.map((e) => e.sessionId)).size,
      },
      totals: {
        calls: visible.length,
        tokens: totalTokens,
        resultTokens: totalResultTokens,
        sessions: new Set(visible.map((e) => e.sessionId)).size,
        profiles: profileMap.size,
      },
      byToken,
      byTokenScope: operatorView ? 'all' : 'own',
      topTools: allTopTools.slice(0, limit),
      topProfiles,
      searchOverhead,
      gatewaySavings: {
        tasks,
        calls,
        fullTokens,
        fullSchemaTokensPerTask,
        fullSchemaTokensTotal,
        gatewaySchemaTokensPerTask,
        gatewaySchemaTokensTotal,
        schemaTokensSource:
          fullSelection.schemaTokensSource === 'measured' &&
          gatewaySelection.schemaTokensSource === 'measured'
            ? 'measured'
            : 'estimated',
        schemaTokenizer: fullSelection.schemaTokenizer ?? gatewaySelection.schemaTokenizer,
        schemaTokenizerVersion:
          fullSelection.schemaTokenizerVersion ?? gatewaySelection.schemaTokenizerVersion,
        gatewayMetaOverheadPerCall,
        gatewayMetaOverheadTotal,
        dispatchSamples,
        dispatchMeasured,
        dispatchReason,
        projectedFullTokens,
        projectedGatewayTokens,
        estimatedSavingTokens,
        estimatedSavingPct,
        estimatedSavingPerTaskTokens,
        topFullTools,
      },
      recommendation,
    }
  }

  async analyze(filter: TraceReadFilter = {}, handedOverSessions: Set<string> = new Set()): Promise<TraceAnalysis> {
    const recent = await this.read({ ...filter, limit: filter.limit ?? 1000 })
    return this.analyzeSnapshot(recent, handedOverSessions)
  }

  /** Accept the newest-first result of read(), already scoped to the caller. */
  analyzeSnapshot(recent: readonly TraceEvent[], handedOverSessions: Set<string> = new Set()): TraceAnalysis {
    const events = [...recent].reverse()
    const toolEvents = events.filter((e) => e.kind === 'tool')
    const durations = toolEvents.map((e) => e.durationMs ?? 0)
    const calls = toolEvents.length
    const failureOf = (e: TraceEvent): boolean => e.status === 'error' || e.meta?.failure === true
    const isTimeoutOf = (e: TraceEvent): boolean => e.meta?.timeout === true
    const retriesOf = (e: TraceEvent): number => {
      const n = Number(e.meta?.retries ?? 0)
      return Number.isFinite(n) && n > 0 ? n : 0
    }
    const circuitOpenedOf = (e: TraceEvent): boolean => e.meta?.circuitOpened === true
    const circuitBlockedOf = (e: TraceEvent): boolean => e.meta?.circuitBlocked === true
    const idempotentReplayOf = (e: TraceEvent): boolean => e.meta?.idempotentReplay === true
    const errors = toolEvents.filter(failureOf).length
    const sum = (list: TraceEvent[], fn: (e: TraceEvent) => number): number => list.reduce((acc, e) => acc + fn(e), 0)
    const totalTokens = toolEvents.reduce((sum, e) => sum + (e.tokens ?? 0), 0)
    const errorTokens = toolEvents.filter(failureOf).reduce((s, e) => s + (e.tokens ?? 0), 0)

    const byTool = new Map<string, TraceEvent[]>()
    for (const e of toolEvents) {
      const name = e.tool ?? 'unknown'
      const arr = byTool.get(name) ?? []
      arr.push(e)
      byTool.set(name, arr)
    }

    const tools = Array.from(byTool.entries())
      .map(([tool, list]) => {
        const durs = list.map((x) => x.durationMs ?? 0)
        const errs = list.filter(failureOf).length
        const toks = list.reduce((s, x) => s + (x.tokens ?? 0), 0)
        return {
          tool,
          calls: list.length,
          errors: errs,
          errorRate: list.length > 0 ? Number((errs / list.length).toFixed(3)) : 0,
          p50Ms: percentile(durs, 50),
          p95Ms: percentile(durs, 95),
          tokens: toks,
          averageTokens: list.length > 0 ? Math.round(toks / list.length) : 0,
          timeouts: list.filter(isTimeoutOf).length,
          retries: sum(list, retriesOf),
          circuitOpens: list.filter(circuitOpenedOf).length,
          circuitBlocked: list.filter(circuitBlockedOf).length,
          idempotentReplays: list.filter(idempotentReplayOf).length,
        }
      })
      .sort((a, b) => b.calls - a.calls)

    const bySession = new Map<string, TraceEvent[]>()
    for (const e of events) {
      const arr = bySession.get(e.sessionId) ?? []
      arr.push(e)
      bySession.set(e.sessionId, arr)
    }

    const sessions = Array.from(bySession.entries())
      .map(([sessionId, list]) => {
        const first = list[0]!
        const last = list[list.length - 1]!
        const ended = list.some((x) => x.kind === 'session-end') || handedOverSessions.has(sessionId)
        const sCalls = list.filter((x) => x.kind === 'tool').length
        const sErrors = list.filter((x) => x.status === 'error').length
        const sTokens = list.reduce((s, x) => s + (x.tokens ?? 0), 0)
        const durMs = Math.max(
          list.reduce((s, x) => s + (x.durationMs ?? 0), 0),
          Math.max(0, Date.parse(last.ts) - Date.parse(first.ts)),
        )
        return {
          sessionId,
          agent: first.agent,
          startedAt: first.ts,
          endedAt: ended ? last.ts : null,
          calls: sCalls,
          errors: sErrors,
          durationMs: durMs,
          active: !ended,
          tokens: sTokens,
        }
      })
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))

    const dupMap = new Map<string, { tool: string; args: string; count: number; tokens: number }>()
    for (const e of toolEvents) {
      const key = `${e.tool ?? 'unknown'}::${e.args ?? '{}'}`
      const cur = dupMap.get(key) ?? { tool: e.tool ?? 'unknown', args: e.args ?? '{}', count: 0, tokens: 0 }
      cur.count += 1
      cur.tokens += e.tokens ?? 0
      dupMap.set(key, cur)
    }
    const duplicates = Array.from(dupMap.values())
      .filter((d) => d.count > 1)
      .map((d) => ({
        ...d,
        saving: Math.round((d.tokens / d.count) * (d.count - 1)),
      }))
      .sort((a, b) => b.saving - a.saving)
      .slice(0, 15)

    const failMap = new Map<string, { tool: string; count: number; message: string; lastAt: string }>()
    for (const e of toolEvents.filter((x) => x.status === 'error')) {
      const msg = (e.error ?? 'Unknown error').slice(0, 180)
      const key = `${e.tool ?? 'unknown'}::${msg}`
      const cur = failMap.get(key) ?? { tool: e.tool ?? 'unknown', count: 0, message: msg, lastAt: e.ts }
      cur.count += 1
      if (e.ts > cur.lastAt) cur.lastAt = e.ts
      failMap.set(key, cur)
    }
    const failures = Array.from(failMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 15)

    const insights: string[] = []
    if (errors > 0) {
      insights.push(`${errors} tool error(s) detected (${Math.round((errors / Math.max(1, calls)) * 100)}% error rate).`)
    }
    if (duplicates.length > 0) {
      const topDup = duplicates[0]!
      insights.push(`Repeated call "${topDup.tool}" (${topDup.count}x) could save ~${topDup.saving} tokens if cached.`)
    }
    if (insights.length === 0) {
      insights.push('No recurring errors or duplicate tool loops detected in the analyzed window.')
    }

    return {
      generatedAt: new Date().toISOString(),
      totals: {
        events: events.length,
        calls,
        errors,
        errorRate: calls > 0 ? Number((errors / calls).toFixed(3)) : 0,
        averageMs: calls > 0 ? Math.round(durations.reduce((s, d) => s + d, 0) / calls) : 0,
        p50Ms: percentile(durations, 50),
        p95Ms: percentile(durations, 95),
        maxMs: durations.length > 0 ? Math.max(...durations) : 0,
        tokens: totalTokens,
        averageTokens: calls > 0 ? Math.round(totalTokens / calls) : 0,
        errorTokens,
        timeouts: toolEvents.filter(isTimeoutOf).length,
        retries: sum(toolEvents, retriesOf),
        circuitOpens: toolEvents.filter(circuitOpenedOf).length,
        circuitBlocked: toolEvents.filter(circuitBlockedOf).length,
        idempotentReplays: toolEvents.filter(idempotentReplayOf).length,
      },
      tools,
      sessions,
      duplicates,
      failures,
      insights,
    }
  }
}
