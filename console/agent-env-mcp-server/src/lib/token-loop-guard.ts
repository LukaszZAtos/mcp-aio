/**
 * Hard per-token loop-stopper and burst circuit guard (G2).
 * Tracks only hashed (tool, args) fingerprints keyed by shortTokenLabel(tokenId),
 * never storing raw tokens or argument payloads.
 * Pure ASCII English, zero external dependencies.
 */
import { createHash } from 'node:crypto'
import { join } from 'node:path'

import { assertKnownSchema, STORE_SCHEMA_VERSION } from '../store/schema.js'
import { ensureDir, writeFileAtomic } from './fsx.js'
import { CorruptStateFileError, readJsonStateFile } from './json-store.js'
import { withLock } from './lock.js'
import { shortTokenLabel } from './operator-alerts.js'

export interface TokenLoopPolicy {
  enabled: boolean
  windowMs: number
  maxIdenticalCallsInWindow: number
  maxConsecutiveErrors: number
  cooldownMs: number
  updatedAt: string
}

export type TokenLoopPolicyPatch = Partial<Omit<TokenLoopPolicy, 'updatedAt'>>
export type TokenLoopTripReason = 'identical_call_loop' | 'consecutive_error_loop'

export interface TokenLoopDecision {
  allowed: boolean
  code: 'ok' | 'identical_call_loop' | 'consecutive_error_loop' | 'loop_cooldown_active'
  reason: string | null
  retryAfterMs: number
  identicalCallsInWindow: number
  maxIdenticalCallsInWindow: number
  consecutiveErrors: number
  maxConsecutiveErrors: number
  trippedUntil: string | null
}

export interface TokenLoopStatusEntry {
  tokenRef: string
  tripped: boolean
  tripReason: TokenLoopTripReason | null
  trippedUntil: string | null
  cooldownRemainingMs: number
  consecutiveErrors: number
  recentCallCount: number
  policy: TokenLoopPolicy
}

interface TokenLoopFileShape {
  schemaVersion: number
  version: 1
  policies: Record<string, TokenLoopPolicy>
}

interface TokenLoopState {
  callTimestampsByFingerprint: Map<string, number[]>
  consecutiveErrors: number
  trippedUntilMs: number | null
  tripReason: TokenLoopTripReason | null
}

const MAX_TRACKED_TOKENS = 2048
const MAX_FINGERPRINTS_PER_TOKEN = 256
const DEFAULT_WINDOW_MS = 60_000
const DEFAULT_MAX_IDENTICAL = 8
const DEFAULT_MAX_ERRORS = 5
const DEFAULT_COOLDOWN_MS = 60_000

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)))
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const obj = value as Record<string, unknown>
  const entries = Object.keys(obj)
    .sort()
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
  return `{${entries.join(',')}}`
}

function callFingerprint(tool: string, args: unknown): string {
  const payload = `${tool}\u0000${canonicalJson(args ?? {})}`
  return createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 24)
}

// TokenStore issues ids shaped `tok_<10 hex>`, while operator-facing refs from
// shortTokenLabel() are `tok_<8 hex>`. Routes and snapshots exchange refs, so a
// ref must be used as-is; hashing it again would address a different, invisible
// bucket and leave the live guard state untouched.
const TOKEN_REF_PATTERN = /^tok_[0-9a-f]{8}$/

export function resolveTokenLoopRef(tokenIdOrRef: string): string {
  return TOKEN_REF_PATTERN.test(tokenIdOrRef) ? tokenIdOrRef : shortTokenLabel(tokenIdOrRef)
}

export function defaultTokenLoopPolicy(): TokenLoopPolicy {
  return {
    enabled: true,
    windowMs: DEFAULT_WINDOW_MS,
    maxIdenticalCallsInWindow: DEFAULT_MAX_IDENTICAL,
    maxConsecutiveErrors: DEFAULT_MAX_ERRORS,
    cooldownMs: DEFAULT_COOLDOWN_MS,
    updatedAt: new Date(0).toISOString(),
  }
}

export class TokenLoopGuard {
  private readonly file: string
  private readonly lockDir: string
  private readonly states = new Map<string, TokenLoopState>()

  constructor(home: string) {
    this.file = join(home, 'token-loop-limits.json')
    this.lockDir = join(home, '.locks')
  }

  private async readPolicies(): Promise<Record<string, TokenLoopPolicy>> {
    const read = await readJsonStateFile(this.file, { store: 'token-loop-limits' })
    if (!read.ok) {
      if (read.corrupt && read.error instanceof CorruptStateFileError) throw read.error
      throw read.error
    }
    if (read.missing || read.value === null) return {}
    assertKnownSchema(read.value, this.file)
    const raw = read.value as Partial<TokenLoopFileShape>
    if (!raw || !raw.policies || typeof raw.policies !== 'object') return {}
    return raw.policies
  }

  private async writePolicies(policies: Record<string, TokenLoopPolicy>): Promise<void> {
    await ensureDir(this.lockDir)
    const payload: TokenLoopFileShape = {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      policies,
    }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  private normalizePolicy(raw?: Partial<TokenLoopPolicy>): TokenLoopPolicy {
    const base = defaultTokenLoopPolicy()
    if (!raw) return base
    return {
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
      windowMs:
        typeof raw.windowMs === 'number' && Number.isFinite(raw.windowMs)
          ? clampInt(raw.windowMs, 1000, 3_600_000)
          : base.windowMs,
      maxIdenticalCallsInWindow:
        typeof raw.maxIdenticalCallsInWindow === 'number' && Number.isFinite(raw.maxIdenticalCallsInWindow)
          ? clampInt(raw.maxIdenticalCallsInWindow, 1, 500)
          : base.maxIdenticalCallsInWindow,
      maxConsecutiveErrors:
        typeof raw.maxConsecutiveErrors === 'number' && Number.isFinite(raw.maxConsecutiveErrors)
          ? clampInt(raw.maxConsecutiveErrors, 1, 200)
          : base.maxConsecutiveErrors,
      cooldownMs:
        typeof raw.cooldownMs === 'number' && Number.isFinite(raw.cooldownMs)
          ? clampInt(raw.cooldownMs, 1000, 3_600_000)
          : base.cooldownMs,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
    }
  }

  async hasConfiguredPolicy(tokenId: string): Promise<boolean> {
    const ref = resolveTokenLoopRef(tokenId)
    const policies = await this.readPolicies()
    return Object.prototype.hasOwnProperty.call(policies, ref)
  }

  async getPolicy(tokenId: string): Promise<TokenLoopPolicy> {
    const ref = resolveTokenLoopRef(tokenId)
    const policies = await this.readPolicies()
    return this.normalizePolicy(policies[ref])
  }

  async setPolicy(tokenId: string, patch: TokenLoopPolicyPatch): Promise<TokenLoopPolicy> {
    const ref = resolveTokenLoopRef(tokenId)
    return withLock(this.lockDir, 'token-loop-limits', async () => {
      const policies = await this.readPolicies()
      const current = this.normalizePolicy(policies[ref])
      const next = this.normalizePolicy({
        ...current,
        ...patch,
        updatedAt: new Date().toISOString(),
      })
      policies[ref] = next
      await this.writePolicies(policies)
      // A disabled guard keeps no running counts, so enabling it later starts
      // from a clean state instead of tripping on calls made while disabled.
      if (!next.enabled) this.states.delete(ref)
      return next
    })
  }

  private getOrCreateState(ref: string): TokenLoopState {
    let state = this.states.get(ref)
    if (!state) {
      if (this.states.size >= MAX_TRACKED_TOKENS) {
        const oldest = this.states.keys().next().value
        if (oldest !== undefined) this.states.delete(oldest)
      }
      state = {
        callTimestampsByFingerprint: new Map(),
        consecutiveErrors: 0,
        trippedUntilMs: null,
        tripReason: null,
      }
      this.states.set(ref, state)
    }
    return state
  }

  private pruneState(state: TokenLoopState, windowMs: number, nowMs: number): number {
    const cutoff = nowMs - windowMs
    let total = 0
    for (const [fp, timestamps] of state.callTimestampsByFingerprint.entries()) {
      const kept = timestamps.filter((ts) => ts > cutoff)
      if (kept.length === 0) {
        state.callTimestampsByFingerprint.delete(fp)
      } else {
        state.callTimestampsByFingerprint.set(fp, kept)
        total += kept.length
      }
    }
    if (state.trippedUntilMs !== null && state.trippedUntilMs <= nowMs) {
      state.trippedUntilMs = null
      state.tripReason = null
      state.consecutiveErrors = 0
    }
    return total
  }

  async checkBeforeCall(input: {
    tokenId: string
    tool: string
    args?: unknown
    nowMs?: number
    dryRun?: boolean
  }): Promise<TokenLoopDecision> {
    const nowMs = input.nowMs ?? Date.now()
    const dryRun = input.dryRun === true
    const ref = resolveTokenLoopRef(input.tokenId)
    const policy = await this.getPolicy(input.tokenId)
    const state = this.getOrCreateState(ref)
    this.pruneState(state, policy.windowMs, nowMs)

    const fp = callFingerprint(input.tool, input.args)
    const identicalCount = state.callTimestampsByFingerprint.get(fp)?.length ?? 0

    if (!policy.enabled) {
      return {
        allowed: true,
        code: 'ok',
        reason: null,
        retryAfterMs: 0,
        identicalCallsInWindow: identicalCount,
        maxIdenticalCallsInWindow: policy.maxIdenticalCallsInWindow,
        consecutiveErrors: state.consecutiveErrors,
        maxConsecutiveErrors: policy.maxConsecutiveErrors,
        trippedUntil: null,
      }
    }

    if (state.trippedUntilMs !== null && state.trippedUntilMs > nowMs) {
      return {
        allowed: false,
        code: 'loop_cooldown_active',
        reason: `Loop guard cooldown active (${state.tripReason ?? 'loop_detected'}). Wait before retrying.`,
        retryAfterMs: state.trippedUntilMs - nowMs,
        identicalCallsInWindow: identicalCount,
        maxIdenticalCallsInWindow: policy.maxIdenticalCallsInWindow,
        consecutiveErrors: state.consecutiveErrors,
        maxConsecutiveErrors: policy.maxConsecutiveErrors,
        trippedUntil: new Date(state.trippedUntilMs).toISOString(),
      }
    }

    if (identicalCount >= policy.maxIdenticalCallsInWindow) {
      const untilMs = nowMs + policy.cooldownMs
      if (!dryRun) {
        state.trippedUntilMs = untilMs
        state.tripReason = 'identical_call_loop'
      }
      return {
        allowed: false,
        code: 'identical_call_loop',
        reason: `Hard loop guard tripped: ${identicalCount} identical calls to "${input.tool}" within ${Math.round(policy.windowMs / 1000)}s.`,
        retryAfterMs: policy.cooldownMs,
        identicalCallsInWindow: identicalCount,
        maxIdenticalCallsInWindow: policy.maxIdenticalCallsInWindow,
        consecutiveErrors: state.consecutiveErrors,
        maxConsecutiveErrors: policy.maxConsecutiveErrors,
        trippedUntil: new Date(untilMs).toISOString(),
      }
    }

    if (state.consecutiveErrors >= policy.maxConsecutiveErrors) {
      const untilMs = nowMs + policy.cooldownMs
      if (!dryRun) {
        state.trippedUntilMs = untilMs
        state.tripReason = 'consecutive_error_loop'
      }
      return {
        allowed: false,
        code: 'consecutive_error_loop',
        reason: `Hard loop guard tripped: ${state.consecutiveErrors} consecutive errors.`,
        retryAfterMs: policy.cooldownMs,
        identicalCallsInWindow: identicalCount,
        maxIdenticalCallsInWindow: policy.maxIdenticalCallsInWindow,
        consecutiveErrors: state.consecutiveErrors,
        maxConsecutiveErrors: policy.maxConsecutiveErrors,
        trippedUntil: new Date(untilMs).toISOString(),
      }
    }

    return {
      allowed: true,
      code: 'ok',
      reason: null,
      retryAfterMs: 0,
      identicalCallsInWindow: identicalCount,
      maxIdenticalCallsInWindow: policy.maxIdenticalCallsInWindow,
      consecutiveErrors: state.consecutiveErrors,
      maxConsecutiveErrors: policy.maxConsecutiveErrors,
      trippedUntil: null,
    }
  }

  async recordCallResult(input: {
    tokenId: string
    tool: string
    args?: unknown
    ok: boolean
    nowMs?: number
  }): Promise<TokenLoopDecision> {
    const nowMs = input.nowMs ?? Date.now()
    const ref = resolveTokenLoopRef(input.tokenId)
    const policy = await this.getPolicy(input.tokenId)
    if (!policy.enabled) {
      return {
        allowed: true,
        code: 'ok',
        reason: null,
        retryAfterMs: 0,
        identicalCallsInWindow: 0,
        maxIdenticalCallsInWindow: policy.maxIdenticalCallsInWindow,
        consecutiveErrors: 0,
        maxConsecutiveErrors: policy.maxConsecutiveErrors,
        trippedUntil: null,
      }
    }
    const state = this.getOrCreateState(ref)
    this.pruneState(state, policy.windowMs, nowMs)

    const fp = callFingerprint(input.tool, input.args)
    let list = state.callTimestampsByFingerprint.get(fp)
    if (!list) {
      if (state.callTimestampsByFingerprint.size >= MAX_FINGERPRINTS_PER_TOKEN) {
        const oldestFp = state.callTimestampsByFingerprint.keys().next().value
        if (oldestFp !== undefined) state.callTimestampsByFingerprint.delete(oldestFp)
      }
      list = []
      state.callTimestampsByFingerprint.set(fp, list)
    }
    list.push(nowMs)

    if (input.ok) {
      state.consecutiveErrors = 0
    } else {
      state.consecutiveErrors += 1
    }

    if (list.length > policy.maxIdenticalCallsInWindow) {
      const untilMs = nowMs + policy.cooldownMs
      state.trippedUntilMs = untilMs
      state.tripReason = 'identical_call_loop'
      return {
        allowed: false,
        code: 'identical_call_loop',
        reason: `Hard loop guard tripped: ${list.length} identical calls to "${input.tool}" within ${Math.round(policy.windowMs / 1000)}s.`,
        retryAfterMs: policy.cooldownMs,
        identicalCallsInWindow: list.length,
        maxIdenticalCallsInWindow: policy.maxIdenticalCallsInWindow,
        consecutiveErrors: state.consecutiveErrors,
        maxConsecutiveErrors: policy.maxConsecutiveErrors,
        trippedUntil: new Date(untilMs).toISOString(),
      }
    }

    if (state.consecutiveErrors >= policy.maxConsecutiveErrors) {
      const untilMs = nowMs + policy.cooldownMs
      state.trippedUntilMs = untilMs
      state.tripReason = 'consecutive_error_loop'
      return {
        allowed: false,
        code: 'consecutive_error_loop',
        reason: `Hard loop guard tripped: ${state.consecutiveErrors} consecutive errors.`,
        retryAfterMs: policy.cooldownMs,
        identicalCallsInWindow: list.length,
        maxIdenticalCallsInWindow: policy.maxIdenticalCallsInWindow,
        consecutiveErrors: state.consecutiveErrors,
        maxConsecutiveErrors: policy.maxConsecutiveErrors,
        trippedUntil: new Date(untilMs).toISOString(),
      }
    }

    return {
      allowed: true,
      code: 'ok',
      reason: null,
      retryAfterMs: 0,
      identicalCallsInWindow: list.length,
      maxIdenticalCallsInWindow: policy.maxIdenticalCallsInWindow,
      consecutiveErrors: state.consecutiveErrors,
      maxConsecutiveErrors: policy.maxConsecutiveErrors,
      trippedUntil: null,
    }
  }

  async getStatus(tokenId: string, nowMs = Date.now()): Promise<TokenLoopStatusEntry> {
    const ref = resolveTokenLoopRef(tokenId)
    const policy = await this.getPolicy(tokenId)
    const state = this.getOrCreateState(ref)
    const recentCallCount = this.pruneState(state, policy.windowMs, nowMs)
    const tripped = state.trippedUntilMs !== null && state.trippedUntilMs > nowMs
    return {
      tokenRef: ref,
      tripped,
      tripReason: tripped ? state.tripReason : null,
      trippedUntil: tripped && state.trippedUntilMs !== null ? new Date(state.trippedUntilMs).toISOString() : null,
      cooldownRemainingMs: tripped && state.trippedUntilMs !== null ? state.trippedUntilMs - nowMs : 0,
      consecutiveErrors: state.consecutiveErrors,
      recentCallCount,
      policy,
    }
  }

  async resetToken(tokenId: string): Promise<TokenLoopStatusEntry> {
    const ref = resolveTokenLoopRef(tokenId)
    const policy = await this.getPolicy(tokenId)
    const state = this.getOrCreateState(ref)
    state.callTimestampsByFingerprint.clear()
    state.consecutiveErrors = 0
    state.trippedUntilMs = null
    state.tripReason = null
    return {
      tokenRef: ref,
      tripped: false,
      tripReason: null,
      trippedUntil: null,
      cooldownRemainingMs: 0,
      consecutiveErrors: 0,
      recentCallCount: 0,
      policy,
    }
  }

  async snapshot(nowMs = Date.now()): Promise<{
    defaultPolicy: TokenLoopPolicy
    trackedTokens: number
    trippedTokens: number
    entries: TokenLoopStatusEntry[]
  }> {
    const policies = await this.readPolicies()
    const refs = new Set<string>([...this.states.keys(), ...Object.keys(policies)])
    const entries: TokenLoopStatusEntry[] = []
    let trippedTokens = 0

    for (const ref of [...refs].sort()) {
      const policy = this.normalizePolicy(policies[ref])
      const state = this.states.get(ref)
      const recentCallCount = state ? this.pruneState(state, policy.windowMs, nowMs) : 0
      const tripped = Boolean(state && state.trippedUntilMs !== null && state.trippedUntilMs > nowMs)
      if (tripped) trippedTokens += 1
      entries.push({
        tokenRef: ref,
        tripped,
        tripReason: tripped && state ? state.tripReason : null,
        trippedUntil:
          tripped && state && state.trippedUntilMs !== null
            ? new Date(state.trippedUntilMs).toISOString()
            : null,
        cooldownRemainingMs:
          tripped && state && state.trippedUntilMs !== null ? state.trippedUntilMs - nowMs : 0,
        consecutiveErrors: state?.consecutiveErrors ?? 0,
        recentCallCount,
        policy,
      })
    }

    return {
      defaultPolicy: defaultTokenLoopPolicy(),
      trackedTokens: entries.length,
      trippedTokens,
      entries,
    }
  }
}
