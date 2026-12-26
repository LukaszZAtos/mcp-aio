# R514: scope elevations are never evicted by another caller

## Finding

`POST /api/mcp/elevate` in `console/server.ts` capped the write-scope
elevation table at `scopeElevationsMax` (200) but made room by deleting the
oldest key, even when that grant was live and belonged to another caller. A
valid `mcp:call` token could rotate tokens and revoke active elevations.
Re-granting the same token also left its key at the old insertion position,
so the caller's own refreshed grant could be evicted next.

## Fix

- New `reserveScopeElevation` in `console/src/server/scope-elevations.ts`:
  removes expired grants first, replaces and refreshes the caller's own key
  when re-granting, and when every slot holds a live grant returns a refusal
  with the wait time until the earliest expiry.
- `POST /api/mcp/elevate` answers that refusal with HTTP 429, code
  `ELEVATION_LIMIT`, `Retry-After` and `retryAfterSec`, before writing the
  audit log or publishing the event. No live grant of another caller is
  removed.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/transport-conformance.test.ts`: PASS; the R514 block covers
  refusal at the cap, live grants of others kept, same-caller re-grant and
  expiry reclaim with the right `retryAfterSec`.
- Site hardening copy names the elevation cap in all 6 languages;
  `src/build-id.ts` refreshed.
- `node scripts/build-id.mjs --check`, `node scripts/check-facts.mjs`,
  `node scripts/verify-docs.mjs`: see the run log in the push commit.
