/**
 * R125 (L2): in-process token-bucket limiter for `tools/call`.
 *
 * There are two buckets per caller and tool:
 * - `token:<tokenKey>` limits the total number of tool calls from one token;
 * - `tool:<tokenKey>\0<tool>` limits one tool for that token.
 *
 * Buckets are keyed by the token id or a hash of the credential, never by the
 * raw token. Idle entries expire after the TTL and the map has a hard cap, so a
 * stream of random callers cannot grow memory without bound. A refused call
 * consumes neither bucket, and the caller gets the exact wait time.
 */
import { createHash } from 'node:crypto'

export interface ToolRateLimitSettings {
  enabled: boolean
  burst: number
  perMinute: number
  perToolPerMinute: number
  ttlMs: number
  maxBuckets: number
}

export type ToolRateLimitScope = 'token' | 'tool'

export interface ToolRateLimitDecision {
  allowed: boolean
  retryAfterMs: number
  retryAfterSeconds: number
  scope: ToolRateLimitScope | null
}

interface Bucket {
  tokens: number
  capacity: number
  ratePerMinute: number
  lastRefillAt: number
  lastSeenAt: number
}

export const DEFAULT_TOOL_RATE_LIMIT_SETTINGS: ToolRateLimitSettings = {
  // High enough for a legitimate batch of distinct tools (existing suites
  // call every read-only tool in one session), low enough to stop a loop.
  enabled: true,
  burst: 600,
  perMinute: 1_200,
  perToolPerMinute: 300,
  ttlMs: 10 * 60_000,
  maxBuckets: 10_000,
}

function readPositiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]
  if (raw === undefined || String(raw).trim() === '') return fallback
  const parsed = Number.parseInt(String(raw).trim(), 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

/** Read the R125 settings from the environment. Unknown values fall back to defaults. */
export function toolRateLimitSettingsFromEnv(env: NodeJS.ProcessEnv = process.env): ToolRateLimitSettings {
  const rawEnabled = env.AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED
  const enabled =
    rawEnabled === undefined || String(rawEnabled).trim() === ''
      ? DEFAULT_TOOL_RATE_LIMIT_SETTINGS.enabled
      : !['0', 'false', 'off', 'no'].includes(String(rawEnabled).trim().toLowerCase())
  return {
    enabled,
    burst: readPositiveInt(env, 'AGENT_ENV_TOOLS_RATE_LIMIT_BURST', DEFAULT_TOOL_RATE_LIMIT_SETTINGS.burst),
    perMinute: readPositiveInt(env, 'AGENT_ENV_TOOLS_RATE_LIMIT_PER_MINUTE', DEFAULT_TOOL_RATE_LIMIT_SETTINGS.perMinute),
    perToolPerMinute: readPositiveInt(
      env,
      'AGENT_ENV_TOOLS_RATE_LIMIT_PER_TOOL_PER_MINUTE',
      DEFAULT_TOOL_RATE_LIMIT_SETTINGS.perToolPerMinute,
    ),
    ttlMs: DEFAULT_TOOL_RATE_LIMIT_SETTINGS.ttlMs,
    maxBuckets: DEFAULT_TOOL_RATE_LIMIT_SETTINGS.maxBuckets,
  }
}

export class ToolRateLimiter {
  private readonly buckets = new Map<string, Bucket>()

  constructor(private readonly settings: ToolRateLimitSettings) {}

  get config(): ToolRateLimitSettings {
    return this.settings
  }

  size(): number {
    return this.buckets.size
  }

  /** Drop buckets idle for longer than the TTL. Returns the number removed. */
  prune(now = Date.now()): number {
    let removed = 0
    for (const [key, bucket] of this.buckets) {
      if (now - bucket.lastSeenAt > this.settings.ttlMs) {
        this.buckets.delete(key)
        removed += 1
      }
    }
    return removed
  }

  check(tokenKey: string, tool: string, now = Date.now()): ToolRateLimitDecision {
    if (!this.settings.enabled) {
      return { allowed: true, retryAfterMs: 0, retryAfterSeconds: 0, scope: null }
    }
    this.prune(now)

    const globalKey = `token:${tokenKey}`
    const toolKey = `tool:${tokenKey}\u0000${tool}`
    const globalBucket = this.bucket(globalKey, this.settings.burst, this.settings.perMinute, now)
    const toolBucket = this.bucket(toolKey, this.settings.burst, this.settings.perToolPerMinute, now)
    const globalWait = waitMsFor(globalBucket, now)
    const toolWait = waitMsFor(toolBucket, now)
    if (globalWait > 0 || toolWait > 0) {
      const retryAfterMs = Math.max(1, globalWait, toolWait)
      return {
        allowed: false,
        retryAfterMs,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
        scope: globalWait >= toolWait && globalWait > 0 ? 'token' : 'tool',
      }
    }
    globalBucket.tokens -= 1
    globalBucket.lastSeenAt = now
    toolBucket.tokens -= 1
    toolBucket.lastSeenAt = now
    return { allowed: true, retryAfterMs: 0, retryAfterSeconds: 0, scope: null }
  }

  private bucket(key: string, burst: number, perMinute: number, now: number): Bucket {
    const existing = this.buckets.get(key)
    if (existing) {
      this.refill(existing, now)
      existing.lastSeenAt = now
      return existing
    }
    // A bucket cannot be larger than the configured burst nor than its own
    // per-minute allowance, so a low rate is never bypassed by a large burst.
    const capacity = Math.max(1, Math.min(burst, perMinute))
    const bucket: Bucket = {
      tokens: capacity,
      capacity,
      ratePerMinute: perMinute,
      lastRefillAt: now,
      lastSeenAt: now,
    }
    this.buckets.set(key, bucket)
    this.evict(now)
    return bucket
  }

  private refill(bucket: Bucket, now: number): void {
    if (now <= bucket.lastRefillAt) return
    const elapsed = now - bucket.lastRefillAt
    const added = (elapsed * bucket.ratePerMinute) / 60_000
    bucket.tokens = Math.min(bucket.capacity, bucket.tokens + added)
    bucket.lastRefillAt = now
  }

  private evict(now: number): void {
    if (this.buckets.size <= this.settings.maxBuckets) return
    this.prune(now)
    if (this.buckets.size <= this.settings.maxBuckets) return
    const ordered = [...this.buckets.entries()].sort((a, b) => a[1].lastSeenAt - b[1].lastSeenAt)
    for (const [key] of ordered) {
      if (this.buckets.size <= this.settings.maxBuckets) break
      this.buckets.delete(key)
    }
  }
}

function waitMsFor(bucket: Bucket, now: number): number {
  if (bucket.tokens >= 1) return 0
  const missing = 1 - bucket.tokens
  const ratePerMs = bucket.ratePerMinute / 60_000
  if (ratePerMs <= 0) return 60_000
  return Math.max(1, Math.ceil(missing / ratePerMs))
}

let processLimiter: { settingsKey: string; limiter: ToolRateLimiter } | null = null

function processLimiterForEnv(): ToolRateLimiter {
  const settings = toolRateLimitSettingsFromEnv(process.env)
  const settingsKey = JSON.stringify(settings)
  if (!processLimiter || processLimiter.settingsKey !== settingsKey) {
    processLimiter = { settingsKey, limiter: new ToolRateLimiter(settings) }
  }
  return processLimiter.limiter
}

/** Check the process-wide limiter used by the MCP `tools/call` middleware. */
export function checkProcessToolsRateLimit(tokenKey: string, tool: string, now = Date.now()): ToolRateLimitDecision {
  return processLimiterForEnv().check(tokenKey, tool, now)
}

/** Test helper: drop all process-wide buckets. */
export function resetProcessToolRateLimiter(): void {
  processLimiter = null
}

/** A token id or a short hash of an opaque caller key; never the raw token. */
export function toolRateLimitTokenRef(tokenKey: string): string {
  if (/^tok_[a-f0-9]{16,64}$/.test(tokenKey)) return tokenKey
  return `tok_${createHash('sha256').update(tokenKey, 'utf8').digest('hex').slice(0, 16)}`
}
