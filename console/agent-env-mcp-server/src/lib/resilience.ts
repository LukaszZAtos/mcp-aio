import { requestStorage } from './request-storage.js'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'

import type { Config } from '../config.js'
import { ensureDir, readTextFile, writeFileAtomic } from './fsx.js'
import { withLock } from './lock.js'
import { assertKnownSchema, STORE_SCHEMA_VERSION } from '../store/schema.js'
import { describeError, failCode, type ToolTextResult } from './result.js'

/**
 * R8c: one execution policy for every tool call.
 *
 * - time budget per call (default 15 s, overridable per tool or group);
 * - circuit breaker per external dependency (web, http, mail, browser,
 *   deploy, bridge): closed -> open after repeated failures -> half-open probe
 *   after the cooldown -> closed on success;
 * - retries only for read-only or idempotent tools, with exponential backoff
 *   and a cap; write tools are never retried automatically;
 * - write idempotency: an optional `Idempotency-Key` header (or an explicit
 *   key option) deduplicates a write per caller, tool and key, returns the
 *   first result on replay, and answers IDEMPOTENCY_CONFLICT when the same key
 *   is used with different arguments.
 */

export interface ResilienceSettings {
  defaultTimeoutMs: number
  timeoutOverrides: Record<string, number>
  retryMaxAttempts: number
  retryBaseMs: number
  circuitFailureThreshold: number
  circuitCooldownMs: number
  idempotencyTtlMs: number
}

export interface ResilientToolResult {
  isError?: boolean
  content?: Array<{ type: string; text?: string; [k: string]: unknown }>
  structuredContent?: Record<string, unknown>
}

export interface CircuitDecision {
  allowed: boolean
  state: 'closed' | 'open' | 'half-open'
  retryAfterMs?: number
  probe?: boolean
}

export interface CircuitSnapshot {
  dependency: string
  state: 'closed' | 'open' | 'half-open'
  consecutiveFailures: number
  opens: number
  openUntil: number | null
  lastError: string | null
}

interface BreakerState {
  state: 'closed' | 'open' | 'half-open'
  consecutiveFailures: number
  opens: number
  openUntil: number | null
  probeInFlight: boolean
  lastError: string | null
}

interface IdempotencyEntry {
  argsHash: string
  state: 'pending' | 'done'
  promise?: Promise<ResilientToolResult>
  result?: ResilientToolResult
  createdAt: number
}

interface PersistedBreaker {
  state: 'closed' | 'open' | 'half-open'
  consecutiveFailures: number
  opens: number
  openUntil: number | null
  lastError: string | null
}

interface PersistedIdempotencyEntry {
  argsHash: string
  result: ResilientToolResult
  createdAt: number
}

interface PersistedResilienceState {
  schemaVersion: number
  version: 1
  updatedAt: string
  breakers: Record<string, PersistedBreaker>
  idempotency: Record<string, PersistedIdempotencyEntry>
}

/** Max idempotency records kept in AGENT_ENV_HOME/resilience.json. */
const MAX_PERSISTED_IDEMPOTENCY_ENTRIES = 500
/** Max serialized size of resilience.json; oldest records are dropped first. */
const MAX_PERSISTED_STATE_BYTES = 1_000_000
/** Hard retention ceiling for expired idempotency records (24 h). */
const HARD_IDEMPOTENCY_RETENTION_MS = 24 * 60 * 60 * 1000

export interface ResilientCallSpec {
  /** Populated by the gateway from the verified record, never from tool input. */
  upstreamNamespace?: string
  /** Abort signal from the client (legacy notifications/cancelled or stream close). */
  cancelSignal?: AbortSignal
  tool: string
  group?: string
  readOnlyHint: boolean
  idempotentHint: boolean
  idempotencyKey?: string | null
  callerId?: string | null
  args: unknown
  timeoutMs?: number
}

export interface ResilientCallOutcome {
  result: ResilientToolResult
  meta: Record<string, unknown>
}

const budgetSignalStorage = requestStorage.signal
const resilienceMetaStorage = requestStorage.meta

export function runWithExecutionSignal<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
  return budgetSignalStorage.run(signal, fn)
}

export function currentBudgetSignal(): AbortSignal | undefined {
  return budgetSignalStorage.getStore()
}

export function combineWithBudgetSignal(timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(Math.max(1, timeoutMs))
  const budget = currentBudgetSignal()
  if (!budget) return timeout
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([budget, timeout])
  return budget.aborted ? budget : timeout
}

export function runWithResilienceMeta<T>(meta: Record<string, unknown>, fn: () => Promise<T>): Promise<T> {
  return resilienceMetaStorage.run(meta, fn)
}

export function resilienceMetaSlot(): Record<string, unknown> | undefined {
  return resilienceMetaStorage.getStore()
}

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(canonicalize)
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    sorted[key] = canonicalize((value as Record<string, unknown>)[key])
  }
  return sorted
}

export function hashToolArguments(args: unknown): string {
  try {
    return createHash('sha256').update(JSON.stringify(canonicalize(args ?? {})), 'utf8').digest('hex').slice(0, 32)
  } catch {
    return 'unhashable'
  }
}

function parsedText(result: ResilientToolResult): Record<string, unknown> | null {
  const text = (result.content ?? [])
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text!)
    .join('\n')
  if (!text) return null
  try {
    const parsed = JSON.parse(text) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function resultText(result: ResilientToolResult): string {
  return (result.content ?? [])
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text!)
    .join('\n')
}

const RETRYABLE_HTTP_STATUS = new Set([408, 429, 500, 502, 503, 504])
const NON_RETRYABLE_CODES = new Set([
  'INVALID_ARGUMENTS',
  'APPROVAL_REQUIRED',
  'IRREVERSIBLE_CONSENT_REQUIRED',
  'READ_ONLY_MODE',
  'MCP_SCOPE_ELEVATION_REQUIRED',
  'IDEMPOTENCY_CONFLICT',
  'SSRF_BLOCKED',
  'NO_ACTIVE_PROJECT',
  'PROJECT_NOT_FOUND',
  'CIRCUIT_OPEN',
  'TIMEOUT',
])

function parseRetryAfter(headers: unknown, now: number = Date.now()): number | null {
  if (!headers || typeof headers !== 'object') return null
  const raw = (headers as Record<string, unknown>)['retry-after'] ?? (headers as Record<string, unknown>)['Retry-After']
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  const text = String(raw).trim()
  if (/^\d+(?:\.\d+)?$/.test(text)) return Math.min(60_000, Math.max(0, Math.round(Number(text) * 1000)))
  const date = Date.parse(text)
  if (Number.isFinite(date)) return Math.min(60_000, Math.max(0, date - now))
  return null
}

function classifyResult(result: ResilientToolResult, now: number = Date.now()): { failed: boolean; retryable: boolean; retryAfterMs: number | null; reason: string } {
  const payload = parsedText(result)
  if (result.isError) {
    const code = typeof payload?.code === 'string' ? payload.code : null
    const message = typeof payload?.message === 'string' ? payload.message : resultText(result)
    if (code && NON_RETRYABLE_CODES.has(code)) {
      return { failed: true, retryable: false, retryAfterMs: null, reason: code }
    }
    const retryable =
      !/not found|does not exist|invalid|forbidden|denied|approval|consent|policy/i.test(message) &&
      /timeout|timed out|abort|fetch failed|econn|enotfound|eai_again|socket|network|unavailable|upstream|rate limit|too many|429|500|502|503|504/i.test(
        message,
      )
    return { failed: true, retryable, retryAfterMs: parseRetryAfter(payload?.headers, now), reason: code ?? 'error' }
  }
  if (payload && payload.ok === false) {
    const status = typeof payload.status === 'number' ? payload.status : null
    if (status !== null && RETRYABLE_HTTP_STATUS.has(status)) {
      return {
        failed: true,
        retryable: true,
        retryAfterMs: status === 429 ? parseRetryAfter(payload.headers, now) : null,
        reason: `HTTP ${status}`,
      }
    }
  }
  return { failed: false, retryable: false, retryAfterMs: null, reason: '' }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))
}

/** Reading a whole repository takes longer than the common budget; operator overrides win. */
const REPOSITORY_TOOL_TIMEOUTS: Record<string, number> = { skill_browse: 60_000, skill_import: 180_000 }

export function resilienceSettingsFromConfig(config: Config): ResilienceSettings {
  return {
    defaultTimeoutMs: config.toolTimeoutMs,
    timeoutOverrides: {
      ...(config.toolTimeoutOverrides.sources === undefined ? REPOSITORY_TOOL_TIMEOUTS : {}),
      ...config.toolTimeoutOverrides,
    },
    retryMaxAttempts: Math.max(1, config.retryMaxAttempts),
    retryBaseMs: Math.max(1, config.retryBaseMs),
    circuitFailureThreshold: Math.max(1, config.circuitFailureThreshold),
    circuitCooldownMs: Math.max(10, config.circuitCooldownMs),
    idempotencyTtlMs: Math.max(1_000, config.idempotencyTtlMs),
  }
}

export interface ResilienceRuntime {
  /** Test hook: replace the wall clock used for retry deadlines and Retry-After dates. */
  now?: () => number
  /** Test hook: replace the real retry sleep. Production uses setTimeout. */
  sleep?: (ms: number) => Promise<void>
}

export class ResilienceService {
  private readonly breakers = new Map<string, BreakerState>()
  private readonly idempotency = new Map<string, IdempotencyEntry>()
  private readonly stateFile: string
  private readonly lockDir: string
  private readonly now: () => number
  private readonly wait: (ms: number) => Promise<void>
  private loaded = false
  private loadPromise: Promise<void> | null = null

  constructor(
    private readonly settings: ResilienceSettings,
    stateFile?: string,
    runtime: ResilienceRuntime = {},
  ) {
    this.stateFile = stateFile ?? join('/tmp', 'agent-env-resilience-memory.json')
    this.lockDir = join(dirname(this.stateFile), '.locks')
    this.now = runtime.now ?? (() => Date.now())
    this.wait = runtime.sleep ?? sleep
  }

  getStateFile(): string {
    return this.stateFile
  }

  private entryExpired(entry: { createdAt: number }, now: number): boolean {
    const ttl = Math.min(this.settings.idempotencyTtlMs, HARD_IDEMPOTENCY_RETENTION_MS)
    return now - entry.createdAt > ttl
  }

  private validBreaker(raw: unknown): PersistedBreaker | null {
    if (!raw || typeof raw !== 'object') return null
    const obj = raw as Record<string, unknown>
    const state = obj.state === 'open' || obj.state === 'half-open' || obj.state === 'closed' ? obj.state : null
    if (!state) return null
    return {
      state,
      consecutiveFailures: typeof obj.consecutiveFailures === 'number' && Number.isFinite(obj.consecutiveFailures) ? Math.max(0, obj.consecutiveFailures) : 0,
      opens: typeof obj.opens === 'number' && Number.isFinite(obj.opens) ? Math.max(0, obj.opens) : 0,
      openUntil: typeof obj.openUntil === 'number' && Number.isFinite(obj.openUntil) ? obj.openUntil : null,
      lastError: typeof obj.lastError === 'string' ? obj.lastError.slice(0, 200) : null,
    }
  }

  private validIdempotencyEntry(raw: unknown): PersistedIdempotencyEntry | null {
    if (!raw || typeof raw !== 'object') return null
    const obj = raw as Record<string, unknown>
    if (typeof obj.argsHash !== 'string' || typeof obj.createdAt !== 'number' || !Number.isFinite(obj.createdAt)) return null
    const result = obj.result
    if (!result || typeof result !== 'object' || Array.isArray(result)) return null
    const content = (result as { content?: unknown }).content
    if (!Array.isArray(content)) return null
    return { argsHash: obj.argsHash, result: result as ResilientToolResult, createdAt: obj.createdAt }
  }

  private async readPersisted(): Promise<PersistedResilienceState> {
    const empty: PersistedResilienceState = {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      updatedAt: new Date().toISOString(),
      breakers: {},
      idempotency: {},
    }
    const raw = await readTextFile(this.stateFile)
    if (!raw) return empty
    if (raw.length > MAX_PERSISTED_STATE_BYTES * 2) return empty
    let parsed: Record<string, unknown>
    try {
      const value = JSON.parse(raw) as unknown
      if (!value || typeof value !== 'object' || Array.isArray(value)) return empty
      parsed = value as Record<string, unknown>
    } catch {
      return empty
    }
    assertKnownSchema(parsed, join('store', 'resilience.json'))
    const breakers: Record<string, PersistedBreaker> = {}
    if (parsed.breakers && typeof parsed.breakers === 'object' && !Array.isArray(parsed.breakers)) {
      for (const [dep, value] of Object.entries(parsed.breakers as Record<string, unknown>)) {
        const valid = this.validBreaker(value)
        if (valid) breakers[dep] = valid
      }
    }
    const idempotency: Record<string, PersistedIdempotencyEntry> = {}
    if (parsed.idempotency && typeof parsed.idempotency === 'object' && !Array.isArray(parsed.idempotency)) {
      for (const [key, value] of Object.entries(parsed.idempotency as Record<string, unknown>)) {
        const valid = this.validIdempotencyEntry(value)
        if (valid) idempotency[key] = valid
      }
    }
    return {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      breakers,
      idempotency,
    }
  }

  private mergePersisted(state: PersistedResilienceState): boolean {
    const now = Date.now()
    let pruned = false
    for (const [dep, persisted] of Object.entries(state.breakers)) {
      const local = this.breakers.get(dep)
      // Keep a live in-process half-open probe guard; everything else comes from disk.
      if (local && local.state === 'half-open' && local.probeInFlight) continue
      this.breakers.set(dep, {
        state: persisted.state,
        consecutiveFailures: persisted.consecutiveFailures,
        opens: persisted.opens,
        openUntil: persisted.openUntil,
        probeInFlight: false,
        lastError: persisted.lastError,
      })
    }
    for (const [key, persisted] of Object.entries(state.idempotency)) {
      if (this.entryExpired(persisted, now)) {
        pruned = true
        const local = this.idempotency.get(key)
        if (!local) continue
        if (local.state === 'done') this.idempotency.delete(key)
        continue
      }
      const local = this.idempotency.get(key)
      if (local && local.state === 'pending') continue
      if (local && local.state === 'done' && local.createdAt >= persisted.createdAt) continue
      this.idempotency.set(key, {
        argsHash: persisted.argsHash,
        state: 'done',
        result: persisted.result,
        createdAt: persisted.createdAt,
      })
    }
    for (const [key, local] of this.idempotency.entries()) {
      if (local.state === 'done' && this.entryExpired(local, now)) {
        this.idempotency.delete(key)
        pruned = true
      }
    }
    return pruned
  }

  /** Public refresh for status endpoints and second replicas: reload shared state from disk. */
  async refreshState(): Promise<void> {
    const state = await this.readPersisted()
    this.mergePersisted(state)
    this.loaded = true
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return
    if (!this.loadPromise) {
      this.loadPromise = this.refreshState().finally(() => {
        this.loadPromise = null
      })
    }
    await this.loadPromise
  }

  private serializeState(now: number): string {
    const breakers: Record<string, PersistedBreaker> = {}
    for (const [dep, b] of this.breakers.entries()) {
      breakers[dep] = {
        state: b.state,
        consecutiveFailures: b.consecutiveFailures,
        opens: b.opens,
        openUntil: b.openUntil,
        lastError: b.lastError,
      }
    }
    const allEntries = [...this.idempotency.entries()]
      .filter(([, entry]) => entry.state === 'done' && entry.result && !this.entryExpired(entry, now))
      .sort((a, b) => b[1].createdAt - a[1].createdAt)
      .slice(0, MAX_PERSISTED_IDEMPOTENCY_ENTRIES)
    const idempotency: Record<string, PersistedIdempotencyEntry> = {}
    for (const [key, entry] of allEntries) {
      idempotency[key] = { argsHash: entry.argsHash, result: entry.result!, createdAt: entry.createdAt }
    }
    let payload: PersistedResilienceState = { schemaVersion: STORE_SCHEMA_VERSION, version: 1, updatedAt: new Date(now).toISOString(), breakers, idempotency }
    let text = JSON.stringify(payload)
    const keysByAge = Object.keys(idempotency).sort((a, b) => idempotency[b]!.createdAt - idempotency[a]!.createdAt)
    while (Buffer.byteLength(text, 'utf8') > MAX_PERSISTED_STATE_BYTES && keysByAge.length > 0) {
      const oldest = keysByAge.pop()
      if (oldest) delete idempotency[oldest]
      payload = { ...payload, idempotency }
      text = JSON.stringify(payload)
    }
    return text
  }

  /** Atomic write with a file lock, same pattern as resume.json from R8a. */
  private async persistState(): Promise<void> {
    await ensureDir(dirname(this.stateFile))
    await withLock(this.lockDir, 'resilience', async () => {
      const text = this.serializeState(Date.now())
      await writeFileAtomic(this.stateFile, `${text}\n`)
    })
  }

  /** Reload shared state, mutate it, write it back, then mirror the latest state locally. */
  private async mutatePersisted(mutator: (state: PersistedResilienceState) => void): Promise<void> {
    await ensureDir(dirname(this.stateFile))
    await withLock(this.lockDir, 'resilience', async () => {
      const state = await this.readPersisted()
      mutator(state)
      const now = Date.now()
      for (const [key, entry] of Object.entries(state.idempotency)) {
        if (this.entryExpired(entry, now)) delete state.idempotency[key]
      }
      for (const [dep, b] of this.breakers.entries()) {
        state.breakers[dep] = {
          state: b.state,
          consecutiveFailures: b.consecutiveFailures,
          opens: b.opens,
          openUntil: b.openUntil,
          lastError: b.lastError,
        }
      }
      for (const [key, entry] of this.idempotency.entries()) {
        if (entry.state === 'done' && entry.result && !this.entryExpired(entry, now)) {
          state.idempotency[key] = { argsHash: entry.argsHash, result: entry.result, createdAt: entry.createdAt }
        }
      }
      await writeFileAtomic(this.stateFile, `${this.serializeState(now)}\n`)
    })
  }

  getSettings(): ResilienceSettings {
    return { ...this.settings, timeoutOverrides: { ...this.settings.timeoutOverrides } }
  }

  timeoutFor(tool: string, group?: string): number {
    const overrides = this.settings.timeoutOverrides
    const raw = overrides[tool] ?? (group ? overrides[group] : undefined) ?? this.settings.defaultTimeoutMs
    return Math.max(50, Math.min(600_000, Math.floor(raw)))
  }

  /** Budget of a tool_dispatch call: never shorter than the per-tool budget of its target. */
  dispatchTimeout(args: unknown): number {
    const own = this.timeoutFor('tool_dispatch', 'gateway')
    const target = (args as { tool?: unknown } | null | undefined)?.tool
    return typeof target === 'string' && Object.hasOwn(this.settings.timeoutOverrides, target)
      ? Math.max(own, this.timeoutFor(target))
      : own
  }

  dependencyForTool(tool: string): string | null {
    if (tool === 'web_fetch' || tool.startsWith('web_')) return 'web'
    if (tool === 'http_request' || tool.startsWith('http_')) return 'http'
    if (tool.startsWith('browser_')) return 'browser'
    if (tool.startsWith('deploy_')) return 'deploy'
    if (tool.startsWith('pr_')) return 'deploy'
    if (tool === 'mcp_bridge_call' || tool.startsWith('bridge_')) return 'bridge'
    if (/^(mail|email|imap|gmail)_/.test(tool)) return 'mail'
    return null
  }

  private breaker(dep: string): BreakerState {
    let state = this.breakers.get(dep)
    if (!state) {
      state = { state: 'closed', consecutiveFailures: 0, opens: 0, openUntil: null, probeInFlight: false, lastError: null }
      this.breakers.set(dep, state)
    }
    return state
  }

  checkCircuit(dep: string): CircuitDecision {
    const b = this.breaker(dep)
    const now = Date.now()
    if (b.state === 'closed') return { allowed: true, state: 'closed' }
    if (b.state === 'open') {
      if (b.openUntil !== null && now >= b.openUntil) {
        b.state = 'half-open'
        b.probeInFlight = true
        return { allowed: true, state: 'half-open', probe: true }
      }
      return { allowed: false, state: 'open', retryAfterMs: Math.max(0, (b.openUntil ?? now) - now) }
    }
    if (b.probeInFlight) {
      return { allowed: false, state: 'half-open', retryAfterMs: Math.max(100, this.settings.circuitCooldownMs) }
    }
    b.probeInFlight = true
    return { allowed: true, state: 'half-open', probe: true }
  }

  async recordCircuitSuccess(dep: string): Promise<void> {
    const b = this.breaker(dep)
    b.state = 'closed'
    b.consecutiveFailures = 0
    b.openUntil = null
    b.probeInFlight = false
    b.lastError = null
    await this.mutatePersisted(() => undefined)
  }

  async recordCircuitFailure(dep: string, errorText?: string): Promise<{ opened: boolean; state: 'closed' | 'open' | 'half-open' }> {
    const b = this.breaker(dep)
    if (errorText) b.lastError = errorText.slice(0, 200)
    let result: { opened: boolean; state: 'closed' | 'open' | 'half-open' }
    if (b.state === 'half-open') {
      b.state = 'open'
      b.consecutiveFailures += 1
      b.openUntil = Date.now() + this.settings.circuitCooldownMs
      b.probeInFlight = false
      b.opens += 1
      result = { opened: true, state: 'open' }
    } else {
      b.consecutiveFailures += 1
      if (b.consecutiveFailures >= this.settings.circuitFailureThreshold) {
        b.state = 'open'
        b.openUntil = Date.now() + this.settings.circuitCooldownMs
        b.probeInFlight = false
        b.opens += 1
        result = { opened: true, state: 'open' }
      } else {
        result = { opened: false, state: b.state }
      }
    }
    await this.mutatePersisted(() => undefined)
    return result
  }

  circuitSnapshot(): CircuitSnapshot[] {
    return [...this.breakers.entries()]
      .map(([dependency, b]) => ({
        dependency,
        state: b.state,
        consecutiveFailures: b.consecutiveFailures,
        opens: b.opens,
        openUntil: b.openUntil,
        lastError: b.lastError,
      }))
      .sort((a, b) => a.dependency.localeCompare(b.dependency))
  }

  private pruneIdempotency(now: number): void {
    const ttl = this.settings.idempotencyTtlMs
    for (const [key, entry] of this.idempotency.entries()) {
      if (entry.state === 'done' && now - entry.createdAt > ttl) this.idempotency.delete(key)
    }
  }

  idempotencySize(): number {
    return this.idempotency.size
  }

  private async timeoutOutcome(
    spec: ResilientCallSpec,
    budgetMs: number,
    meta: Record<string, unknown>,
    attempts: number,
    retries: number,
    dependency: string | null,
  ): Promise<ResilientCallOutcome> {
    if (dependency) {
      const opened = await this.recordCircuitFailure(dependency, 'timeout')
      if (opened.opened) meta.circuitOpened = true
    }
    meta.timeout = true
    meta.failure = true
    meta.attempts = attempts
    meta.retries = retries
    return {
      result: failCode(
        'TIMEOUT',
        `Tool "${spec.tool}" exceeded its ${budgetMs} ms time budget and was stopped.`,
        'Raise AGENT_ENV_TOOL_TIMEOUT_MS or set a per-tool/group override in AGENT_ENV_TOOL_TIMEOUT_OVERRIDES, narrow the input, or call tool_search for a faster tool. Do not repeat the same call in a loop.',
      ),
      meta,
    }
  }

  async execute(spec: ResilientCallSpec, invoke: (signal: AbortSignal) => Promise<ResilientToolResult>): Promise<ResilientCallOutcome> {
    await this.ensureLoaded()
    await this.refreshState()
    const meta: Record<string, unknown> = {}
    const budgetMs = spec.timeoutMs ?? this.timeoutFor(spec.tool, spec.group)
    const deadline = this.now() + budgetMs
    meta.timeoutMs = budgetMs
    const dependency = spec.tool === 'mcp_bridge_call' && spec.upstreamNamespace
      ? 'upstream:' + spec.upstreamNamespace : this.dependencyForTool(spec.tool)
    if (dependency) meta.dependency = dependency

    const writeKey = !spec.readOnlyHint && typeof spec.idempotencyKey === 'string' ? spec.idempotencyKey.trim().slice(0, 200) : ''
    let idempotencyComposite: string | null = null
    let argsHash: string | null = null
    let pending: IdempotencyEntry | null = null
    let resolvePending: ((result: ResilientToolResult) => void) | null = null
    let pendingSettled = false

    if (writeKey) {
      const now = Date.now()
      this.pruneIdempotency(now)
      argsHash = hashToolArguments(spec.args)
      idempotencyComposite = `${spec.callerId ?? 'anonymous'}:${spec.tool}:${writeKey}`
      const existing = this.idempotency.get(idempotencyComposite)
      if (existing) {
        if (existing.argsHash !== argsHash) {
          meta.idempotencyKey = writeKey
          meta.argsHash = argsHash
          meta.idempotencyConflict = true
          return {
            result: failCode(
              'IDEMPOTENCY_CONFLICT',
              `Idempotency-Key "${writeKey}" was already used for tool "${spec.tool}" with different arguments.`,
              'Use a new Idempotency-Key for a different action, or repeat the original arguments to receive the original result.',
            ),
            meta,
          }
        }
        if (existing.state === 'done' && existing.result) {
          meta.idempotencyKey = writeKey
          meta.argsHash = argsHash
          meta.idempotentReplay = true
          return { result: existing.result, meta }
        }
        if (existing.state === 'pending' && existing.promise) {
          const shared = await existing.promise
          meta.idempotencyKey = writeKey
          meta.argsHash = argsHash
          meta.idempotentReplay = true
          return { result: shared, meta }
        }
      }
      const promise = new Promise<ResilientToolResult>((resolve) => {
        resolvePending = resolve
      })
      pending = { argsHash, state: 'pending', promise, createdAt: now }
      this.idempotency.set(idempotencyComposite, pending)
    }

    const finishPending = async (result: ResilientToolResult, succeeded: boolean): Promise<void> => {
      if (!idempotencyComposite || !pending || pendingSettled) return
      pendingSettled = true
      if (succeeded) {
        pending.state = 'done'
        pending.result = result
        pending.promise = undefined
        await this.mutatePersisted(() => undefined)
      } else {
        this.idempotency.delete(idempotencyComposite)
      }
      resolvePending?.(result)
    }

    const runAttempts = async (): Promise<ResilientCallOutcome> => {
      if (dependency) {
        const decision = this.checkCircuit(dependency)
        meta.circuitState = decision.state
        if (decision.allowed && decision.probe) {
          await this.mutatePersisted(() => undefined)
        }
        if (!decision.allowed) {
          meta.circuitBlocked = true
          const waitSec = Math.max(1, Math.ceil((decision.retryAfterMs ?? 0) / 1000))
          return {
            result: failCode(
              'CIRCUIT_OPEN',
              `The circuit breaker for dependency "${dependency}" is open after repeated failures.`,
              `Wait about ${waitSec}s and try once more; the breaker will probe half-open automatically. Use another dependency or tool in the meantime and do not loop.`,
            ),
            meta,
          }
        }
      }

      const retryAllowed = spec.readOnlyHint || spec.idempotentHint
      const maxAttempts = retryAllowed ? Math.max(1, this.settings.retryMaxAttempts) : 1
      let attempts = 0
      let retries = 0
      let lastResult: ResilientToolResult | null = null

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        attempts = attempt
        if (spec.cancelSignal?.aborted) {
          await finishPending(lastResult ?? { content: [] }, false)
          return {
            result: failCode('CANCELLED', 'The tool call was cancelled by the client.', 'Stop working on the cancelled request.'),
            meta,
          }
        }
        const remaining = deadline - this.now()
        if (remaining <= 0) {
          await finishPending(lastResult ?? { content: [] }, false)
          return this.timeoutOutcome(spec, budgetMs, meta, attempts, retries, dependency)
        }
        const controller = new AbortController()
        let cancelListener: (() => void) | null = null
        if (spec.cancelSignal) {
          if (spec.cancelSignal.aborted) {
            controller.abort(spec.cancelSignal.reason)
          } else {
            cancelListener = () => controller.abort(spec.cancelSignal!.reason)
            spec.cancelSignal.addEventListener('abort', cancelListener, { once: true })
          }
        }
        let timedOut = false
        let timer: ReturnType<typeof setTimeout> | null = null
        const timeoutPromise = new Promise<{ kind: 'timeout' }>((resolve) => {
          timer = setTimeout(() => {
            timedOut = true
            try {
              controller.abort(new Error('tool time budget exceeded'))
            } catch {
              // ignore abort errors
            }
            resolve({ kind: 'timeout' })
          }, remaining)
        })
        const invokePromise = Promise.resolve()
          .then(() => invoke(controller.signal))
          .then(
            (result) => ({ kind: 'result' as const, result }),
            (error) => ({ kind: 'error' as const, error }),
          )
        const race = await Promise.race([invokePromise, timeoutPromise])
        if (timer) clearTimeout(timer)
        if (cancelListener) spec.cancelSignal?.removeEventListener('abort', cancelListener)
        if (spec.cancelSignal?.aborted) {
          invokePromise.catch(() => undefined)
          await finishPending(lastResult ?? { content: [] }, false)
          return {
            result: failCode('CANCELLED', 'The tool call was cancelled by the client.', 'Stop working on the cancelled request.'),
            meta,
          }
        }
        if (race.kind === 'timeout' || timedOut || this.now() >= deadline) {
          invokePromise.catch(() => undefined)
          await finishPending(lastResult ?? { content: [] }, false)
          return this.timeoutOutcome(spec, budgetMs, meta, attempts, retries, dependency)
        }

        let result: ResilientToolResult
        if (race.kind === 'error') {
          result = failCode(
            'UPSTREAM_UNAVAILABLE',
            `Tool "${spec.tool}" failed: ${describeError(race.error)}`,
            'Check the upstream service or input, then retry once if it is safe. Do not repeat the same failing call in a loop.',
          )
        } else {
          result = race.result
        }
        lastResult = result
        const cls = classifyResult(result, this.now())
        if (!cls.failed) {
          if (dependency) await this.recordCircuitSuccess(dependency)
          meta.attempts = attempts
          meta.retries = retries
          await finishPending(result, true)
          return { result, meta }
        }
        meta.failure = true
        const canRetry = retryAllowed && attempt < maxAttempts && cls.retryable
        if (!canRetry) break
        const jitter = cls.retryAfterMs === null ? Math.round(this.settings.retryBaseMs * (0.8 + Math.random() * 0.4)) : 0
        const waitMs = cls.retryAfterMs !== null ? cls.retryAfterMs : Math.max(1, this.settings.retryBaseMs * 2 ** (attempt - 1)) + jitter
        if (this.now() + waitMs + 25 >= deadline) break
        retries += 1
        await this.wait(waitMs)
      }

      const finalResult = lastResult ?? failCode('UPSTREAM_UNAVAILABLE', `Tool "${spec.tool}" failed.`, 'Check the upstream service and retry once if safe.')
      meta.attempts = attempts
      meta.retries = retries
      if (dependency) {
        const opened = await this.recordCircuitFailure(dependency, resultText(finalResult).slice(0, 180))
        if (opened.opened) meta.circuitOpened = true
        meta.circuitState = opened.state
      }
      await finishPending(finalResult, false)
      return { result: finalResult, meta }
    }

    const outcome = await runAttempts()
    if (writeKey) {
      outcome.meta.idempotencyKey = writeKey
      outcome.meta.argsHash = argsHash
    }
    if (pending && resolvePending && outcome.meta.failure) {
      // finishPending already ran for the common paths; this guards an unexpected exit.
      await finishPending(outcome.result, false)
    }
    return outcome
  }
}

const services = new Map<string, ResilienceService>()

export function getResilienceService(config: Config): ResilienceService {
  const key = config.home
  let service = services.get(key)
  if (!service) {
    service = new ResilienceService(resilienceSettingsFromConfig(config), join(config.home, 'resilience.json'))
    services.set(key, service)
  }
  return service
}

export function resetResilienceService(home?: string): void {
  if (home) services.delete(home)
  else services.clear()
}
