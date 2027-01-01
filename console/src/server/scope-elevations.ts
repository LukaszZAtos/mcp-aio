/**
 * R514: bounded table of short-lived write-scope elevations.
 *
 * A grant is keyed by the caller token hash and expires after its TTL. When
 * the table is full of live grants, a new caller is refused instead of
 * evicting somebody else's elevation; a caller re-granting its own key just
 * replaces and refreshes that entry.
 *
 * R608: beside the global cap there is an optional per-owner limit. The owner
 * is `tokenId ?? 'tok_' + bearerHash`; a soft limit (default) removes the
 * owner's oldest live grant, a hard limit refuses with reason 'owner' (the
 * route answers 429 ELEVATION_OWNER_LIMIT) only when AGENT_ENV_OWNER_LIMITS_HARD=1.
 * Another owner's live grants are never evicted.
 */
export interface ExpiringGrant {
  expiresAt: number
  grantedAt?: string
}

export interface ScopeElevationOwnerOptions<V extends ExpiringGrant> {
  maxPerOwner?: number
  hard?: boolean
  ownerOf?: (grant: V, key: string) => string
  grantedAtOf?: (grant: V) => number
}

export type ScopeElevationReserve =
  | { ok: true; evicted?: number }
  | { ok: false; retryAfterSec: number; reason?: 'owner' | 'total'; limit?: number }

export function reserveScopeElevation<V extends ExpiringGrant>(
  grants: Map<string, V>,
  key: string,
  entry: V,
  maxGrants: number,
  now: number,
  options?: ScopeElevationOwnerOptions<V>,
): ScopeElevationReserve {
  for (const [k, v] of grants.entries()) {
    if (v.expiresAt <= now) grants.delete(k)
  }
  const existing = grants.get(key)
  if (existing) {
    grants.delete(key)
    grants.set(key, entry)
    return { ok: true }
  }
  if (options?.maxPerOwner !== undefined && options.ownerOf) {
    const owner = options.ownerOf(entry, key)
    const own: Array<{ key: string; grant: V; grantedAt: number }> = []
    for (const [k, v] of grants.entries()) {
      if (options.ownerOf(v, k) !== owner) continue
      own.push({ key: k, grant: v, grantedAt: options.grantedAtOf ? options.grantedAtOf(v) : v.expiresAt })
    }
    const perOwnerLimit = Math.max(1, Math.round(options.maxPerOwner))
    if (own.length >= perOwnerLimit) {
      if (options.hard) {
        let earliest = Number.POSITIVE_INFINITY
        for (const item of own) if (item.grant.expiresAt < earliest) earliest = item.grant.expiresAt
        const waitMs = Number.isFinite(earliest) ? Math.max(1, earliest - now) : 1000
        return {
          ok: false,
          reason: 'owner',
          limit: perOwnerLimit,
          retryAfterSec: Math.max(1, Math.ceil(waitMs / 1000)),
        }
      }
      own.sort((a, b) => a.grantedAt - b.grantedAt || a.key.localeCompare(b.key))
      let evicted = 0
      while (own.length >= perOwnerLimit) {
        const item = own.shift()
        if (!item) break
        if (grants.delete(item.key)) evicted += 1
      }
      if (evicted > 0) {
        // owner rows removed; continue to the global cap check below
      }
    }
  }
  const limit = Math.max(1, maxGrants)
  if (grants.size >= limit) {
    let earliest = Number.POSITIVE_INFINITY
    for (const v of grants.values()) if (v.expiresAt < earliest) earliest = v.expiresAt
    const waitMs = Number.isFinite(earliest) ? Math.max(1, earliest - now) : 1000
    return { ok: false, reason: 'total', retryAfterSec: Math.max(1, Math.ceil(waitMs / 1000)) }
  }
  grants.set(key, entry)
  return { ok: true }
}
