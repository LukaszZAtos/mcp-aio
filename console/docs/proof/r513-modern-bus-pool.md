# R513: modern notification buses survive other callers

## Finding

`modernBusFor` in `console/server.ts` stored one shared event bus per caller
token in a `Map` limited to 200 entries and deleted the first inserted key
whenever a new token created a bus. That key could still have open
`subscriptions/listen` streams. A caller rotating bearer tokens could evict
another caller's bus, silently stopping its change notifications, and the
evicted token then got a new bus on its next request, separating its listen
stream from later publishes.

## Fix

- New `ModernBusPool` in `console/src/server/modern-bus-pool.ts` keeps the
  same per-token bus map with a default cap of 200.
- `get()` refreshes LRU order on every hit.
- New entries prune the least recently used bus only when its
  `listenerCount` is 0. A bus with open listeners is never removed; when
  every bus is active the pool grows instead of dropping a listener.
- `console/server.ts` uses the pool for `modernBusFor`, `notifyToolsListChanged`
  and `notifyAlertResourceUpdated`.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/transport-conformance.test.ts`: PASS; the R513 block covers
  LRU touch, idle-only eviction, active bus reuse and protection, growing with
  all buses active, and `clear()`.
- Site hardening copy names the idle-only bus eviction in all 6 languages;
  `src/build-id.ts` refreshed.
- `node scripts/build-id.mjs --check`, `node scripts/check-facts.mjs`,
  `node scripts/verify-docs.mjs`: see the run log in the push commit.
