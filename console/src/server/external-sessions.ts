/**
 * R608: per-owner limits and idle expiry for the external MCP session table.
 *
 * The global cap (200 rows, oldest row evicted first) stays in the route next
 * to these helpers. This module only decides which rows of ONE owner give way
 * when that owner reaches its own limit, and drops rows that went idle:
 * - a named session row (`mcp_*`, a client-chosen label) lives for the
 *   configured TTL (default 30 min) measured from its last request;
 * - a synthetic `http_*` row (one stateless request) lives 5 min and is not
 *   counted against the per-owner limit.
 * A soft limit removes the owner's oldest row; a hard limit refuses instead
 * (the route answers 429 SESSION_LIMIT) only when AGENT_ENV_OWNER_LIMITS_HARD=1.
 */
export const HTTP_SESSION_TTL_MS = 5 * 60_000

/** The session telemetry row stored in the console map (GET /api/mcp/sessions). */
export interface ExternalMcpSessionSummary {
  sessionId: string
  agent: string
  tokenId: string | null
  /** R608: owner used by the per-owner limit; tokenId, or 'tok_' + bearer hash when the token has no id. */
  ownerKey?: string
  tokenLabel: string
  profileId: string
  clampedByToken: boolean
  toolCount: number
  estimatedSchemaTokens: number
  requestCount: number
  toolCallCount: number
  errorCount: number
  approvalWaitCount: number
  lastMethod: string | null
  lastTool: string | null
  firstSeenAt: string
  lastSeenAt: string
}

export interface ExternalSessionRow {
  sessionId: string
  tokenId?: string | null
  ownerKey?: string | null
  lastSeenAt: string
}

export interface ExternalSessionPruneLimits {
  ttlMs: number
  httpTtlMs?: number
}

export function isHttpSessionRow(sessionId: string): boolean {
  return sessionId.startsWith('http_')
}

/** The owner recorded on the row, or the token id for rows written before R608. */
export function ownerKeyOfSession(row: ExternalSessionRow): string | null {
  if (typeof row.ownerKey === 'string' && row.ownerKey.trim()) return row.ownerKey.trim()
  if (typeof row.tokenId === 'string' && row.tokenId.trim()) return row.tokenId.trim()
  return null
}

/** Drops idle rows; returns how many were removed. */
export function pruneExternalSessions<V extends ExternalSessionRow>(
  sessions: Map<string, V>,
  nowMs: number,
  limits: ExternalSessionPruneLimits,
): number {
  const httpTtlMs = Math.min(limits.httpTtlMs ?? HTTP_SESSION_TTL_MS, limits.ttlMs)
  let removed = 0
  for (const [key, row] of sessions) {
    const lastSeenMs = Date.parse(row.lastSeenAt)
    if (!Number.isFinite(lastSeenMs)) {
      sessions.delete(key)
      removed += 1
      continue
    }
    const ttlMs = isHttpSessionRow(row.sessionId || key) ? httpTtlMs : limits.ttlMs
    if (nowMs - lastSeenMs > ttlMs) {
      sessions.delete(key)
      removed += 1
    }
  }
  return removed
}

export type ExternalSessionReserve =
  | { ok: true; evicted: number }
  | { ok: false; limit: number; retryAfterSec: number }

/**
 * Decides whether a new named session row of `ownerKey` fits. Soft (default)
 * evicts the owner's oldest named row and returns ok; hard returns ok:false
 * with the wait time to the oldest row's expiry. Never touches another owner.
 */
export function reserveExternalSession<V extends ExternalSessionRow>(
  sessions: Map<string, V>,
  input: {
    sessionId: string
    ownerKey: string
    nowMs: number
    ttlMs: number
    perOwner: number
    hard: boolean
  },
): ExternalSessionReserve {
  const limit = Math.max(1, Math.round(input.perOwner))
  if (isHttpSessionRow(input.sessionId)) return { ok: true, evicted: 0 }
  if (sessions.has(input.sessionId)) return { ok: true, evicted: 0 }
  const own: Array<{ key: string; lastSeenMs: number }> = []
  for (const [key, row] of sessions) {
    if (isHttpSessionRow(row.sessionId || key)) continue
    if (ownerKeyOfSession(row) !== input.ownerKey) continue
    const seen = Date.parse(row.lastSeenAt)
    own.push({ key, lastSeenMs: Number.isFinite(seen) ? seen : 0 })
  }
  if (own.length < limit) return { ok: true, evicted: 0 }
  own.sort((a, b) => a.lastSeenMs - b.lastSeenMs || a.key.localeCompare(b.key))
  if (input.hard) {
    const oldest = own[0]!
    const earliestExpiry = oldest.lastSeenMs + input.ttlMs
    return {
      ok: false,
      limit,
      retryAfterSec: Math.max(1, Math.ceil((earliestExpiry - input.nowMs) / 1000)),
    }
  }
  let evicted = 0
  while (own.length >= limit) {
    const item = own.shift()
    if (!item) break
    if (sessions.delete(item.key)) evicted += 1
  }
  return { ok: true, evicted }
}
