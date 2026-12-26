/**
 * R514: bounded table of short-lived write-scope elevations.
 *
 * A grant is keyed by the caller token hash and expires after its TTL. When
 * the table is full of live grants, a new caller is refused instead of
 * evicting somebody else's elevation; a caller re-granting its own key just
 * replaces and refreshes that entry.
 */
export interface ExpiringGrant {
  expiresAt: number
}

export type ScopeElevationReserve =
  | { ok: true }
  | { ok: false; retryAfterSec: number }

export function reserveScopeElevation<V extends ExpiringGrant>(
  grants: Map<string, V>,
  key: string,
  entry: V,
  maxGrants: number,
  now: number,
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
  const limit = Math.max(1, maxGrants)
  if (grants.size >= limit) {
    let earliest = Number.POSITIVE_INFINITY
    for (const v of grants.values()) if (v.expiresAt < earliest) earliest = v.expiresAt
    const waitMs = Number.isFinite(earliest) ? Math.max(1, earliest - now) : 1000
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil(waitMs / 1000)) }
  }
  grants.set(key, entry)
  return { ok: true }
}
