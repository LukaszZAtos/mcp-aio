import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'

import type { Config } from '../config.js'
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

export interface ResilientCallSpec {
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

const budgetSignalStorage = new AsyncLocalStorage<AbortSignal>()
const resilienceMetaStorage = new AsyncLocalStorage<Record<string, unknown>>()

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

const RETRYABLE_HTTP_STATUS = new Set([408, 425, 429, 500, 502, 503, 504])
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

function parseRetryAfter(headers: unknown): number | null {
  if (!headers || typeof headers !== 'object') return null
  const raw = (headers as Record<string, unknown>)['retry-after'] ?? (headers as Record<string, unknown>)['Retry-After']
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  const text = String(raw).trim()
  if (/^\d+(?:\.\d+)?$/.test(text)) return Math.min(60_000, Math.max(0, Math.round(Number(text) * 1000)))
  const date = Date.parse(text)
  if (Number.isFinite(date)) return Math.min(60_000, Math.max(0, date - Date.now()))
  return null
}

function classifyResult(result: ResilientToolResult): { failed: boolean; retryable: boolean; retryAfterMs: number | null; reason: string } {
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
    return { failed: true, retryable, retryAfterMs: parseRetryAfter(payload?.headers), reason: code ?? 'error' }
  }
  if (payload && payload.ok === false) {
    const status = typeof payload.status === 'number' ? payload.status : null
    if (status !== null && RETRYABLE_HTTP_STATUS.has(status)) {
      return {
        failed: true,
        retryable: true,
        retryAfterMs: status === 429 ? parseRetryAfter(payload.headers) : null,
        reason: `HTTP ${status}`,
      }
    }
  }
  return { failed: false, retryable: false, retryAfterMs: null, reason: '' }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))
}

export function resilienceSettingsFromConfig(config: Config): ResilienceSettings {
  return {
    defaultTimeoutMs: config.toolTimeoutMs,
    timeoutOverrides: { ...config.toolTimeoutOverrides },
    retryMaxAttempts: Math.max(1, config.retryMaxAttempts),
    retryBaseMs: Math.max(1, config.retryBaseMs),
    circuitFailureThreshold: Math.max(1, config.circuitFailureThreshold),
    circuitCooldownMs: Math.max(10, config.circuitCooldownMs),
    idempotencyTtlMs: Math.max(1_000, config.idempotencyTtlMs),
  }
}

export class ResilienceService {
  private readonly breakers = new Map<string, BreakerState>()
  private readonly idempotency = new Map<string, IdempotencyEntry>()

  constructor(private readonly settings: ResilienceSettings) {}

  getSettings(): ResilienceSettings {
    return { ...this.settings, timeoutOverrides: { ...this.settings.timeoutOverrides } }
  }

  timeoutFor(tool: string, group?: string): number {
    const overrides = this.settings.timeoutOverrides
    const raw = overrides[tool] ?? (group ? overrides[group] : undefined) ?? this.settings.defaultTimeoutMs
    return Math.max(50, Math.min(600_000, Math.floor(raw)))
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

  recordCircuitSuccess(dep: string): void {
    const b = this.breaker(dep)
    b.state = 'closed'
    b.consecutiveFailures = 0
    b.openUntil = null
    b.probeInFlight = false
    b.lastError = null
  }

  recordCircuitFailure(dep: string, errorText?: string): { opened: boolean; state: 'closed' | 'open' | 'half-open' } {
    const b = this.breaker(dep)
    if (errorText) b.lastError = errorText.slice(0, 200)
    if (b.state === 'half-open') {
      b.state = 'open'
      b.consecutiveFailures += 1
      b.openUntil = Date.now() + this.settings.circuitCooldownMs
      b.probeInFlight = false
      b.opens += 1
      return { opened: true, state: 'open' }
    }
    b.consecutiveFailures += 1
    if (b.consecutiveFailures >= this.settings.circuitFailureThreshold) {
      b.state = 'open'
      b.openUntil = Date.now() + this.settings.circuitCooldownMs
      b.probeInFlight = false
      b.opens += 1
      return { opened: true, state: 'open' }
    }
    return { opened: false, state: b.state }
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

  private timeoutOutcome(
    spec: ResilientCallSpec,
    budgetMs: number,
    meta: Record<string, unknown>,
    attempts: number,
    retries: number,
    dependency: string | null,
  ): ResilientCallOutcome {
    if (dependency) {
      const opened = this.recordCircuitFailure(dependency, 'timeout')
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
    const meta: Record<string, unknown> = {}
    const budgetMs = spec.timeoutMs ?? this.timeoutFor(spec.tool, spec.group)
    const deadline = Date.now() + budgetMs
    meta.timeoutMs = budgetMs
    const dependency = this.dependencyForTool(spec.tool)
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

    const finishPending = (result: ResilientToolResult, succeeded: boolean): void => {
      if (!idempotencyComposite || !pending || pendingSettled) return
      pendingSettled = true
      if (succeeded) {
        pending.state = 'done'
        pending.result = result
        pending.promise = undefined
      } else {
        this.idempotency.delete(idempotencyComposite)
      }
      resolvePending?.(result)
    }

    const runAttempts = async (): Promise<ResilientCallOutcome> => {
      if (dependency) {
        const decision = this.checkCircuit(dependency)
        meta.circuitState = decision.state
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
        const remaining = deadline - Date.now()
        if (remaining <= 0) {
          finishPending(lastResult ?? { content: [] }, false)
          return this.timeoutOutcome(spec, budgetMs, meta, attempts, retries, dependency)
        }
        const controller = new AbortController()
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
        if (race.kind === 'timeout' || timedOut || Date.now() >= deadline) {
          invokePromise.catch(() => undefined)
          finishPending(lastResult ?? { content: [] }, false)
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
        const cls = classifyResult(result)
        if (!cls.failed) {
          if (dependency) this.recordCircuitSuccess(dependency)
          meta.attempts = attempts
          meta.retries = retries
          finishPending(result, true)
          return { result, meta }
        }
        meta.failure = true
        const canRetry = retryAllowed && attempt < maxAttempts && cls.retryable
        if (!canRetry) break
        const jitter = cls.retryAfterMs === null ? Math.round(this.settings.retryBaseMs * (0.8 + Math.random() * 0.4)) : 0
        const waitMs = cls.retryAfterMs !== null ? cls.retryAfterMs : Math.max(1, this.settings.retryBaseMs * 2 ** (attempt - 1)) + jitter
        if (Date.now() + waitMs + 25 >= deadline) break
        retries += 1
        await sleep(waitMs)
      }

      const finalResult = lastResult ?? failCode('UPSTREAM_UNAVAILABLE', `Tool "${spec.tool}" failed.`, 'Check the upstream service and retry once if safe.')
      meta.attempts = attempts
      meta.retries = retries
      if (dependency) {
        const opened = this.recordCircuitFailure(dependency, resultText(finalResult).slice(0, 180))
        if (opened.opened) meta.circuitOpened = true
        meta.circuitState = opened.state
      }
      finishPending(finalResult, false)
      return { result: finalResult, meta }
    }

    const outcome = await runAttempts()
    if (writeKey) {
      outcome.meta.idempotencyKey = writeKey
      outcome.meta.argsHash = argsHash
    }
    if (pending && resolvePending && outcome.meta.failure) {
      // finishPending already ran for the common paths; this guards an unexpected exit.
      finishPending(outcome.result, false)
    }
    return outcome
  }
}

const services = new Map<string, ResilienceService>()

export function getResilienceService(config: Config): ResilienceService {
  const key = config.home
  let service = services.get(key)
  if (!service) {
    service = new ResilienceService(resilienceSettingsFromConfig(config))
    services.set(key, service)
  }
  return service
}

export function resetResilienceService(home?: string): void {
  if (home) services.delete(home)
  else services.clear()
}
