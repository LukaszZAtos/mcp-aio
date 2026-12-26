# R507: cap in-flight legacy requests per caller without evicting others

## Finding

`trackLegacyInFlight` in `console/server.ts` tracked legacy in-flight requests
in one global map capped at `maxInFlight` (default 1000). When the map was full
it deleted the oldest key, which could be a request that belongs to another
caller. One caller could send large JSON-RPC batches (100 messages each) and
drop other callers' running requests from the cancellation table.

## Fix

- `console/src/server/legacy-mcp.ts`: `LegacyMcpLimits` gains
  `maxInFlightPerCaller` (default 100, part of `DEFAULT_LEGACY_MCP_LIMITS`).
- `console/server.ts`: before tracking the request messages of a legacy POST,
  the server counts the caller's in-flight entries and the global table size.
  If the new messages would pass `maxInFlightPerCaller` or `maxInFlight`, the
  POST gets HTTP 429 with JSON-RPC `-32000` and `error.data = { code:
  "IN_FLIGHT_LIMIT", limitInFlightPerCaller | limitInFlight, retryable: true,
  recovery: "wait" }`. The eviction loop is removed, so a running request of
  another caller is never evicted or aborted. In-flight entries now carry
  `ownerKey`.
- `GET /api/mcp/sessions` includes `legacyTransport.maxInFlightPerCaller`.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/transport-conformance.test.ts`: PASS; section 10 opens an
  auxiliary app with `maxInFlight: 2` and `maxInFlightPerCaller: 2`. Caller A
  and caller B each start a slow `web_fetch`; caller A's next call gets 429
  `IN_FLIGHT_LIMIT` with `limitInFlight: 2`; both running calls finish 200;
  the table is empty afterwards and reports `maxInFlightPerCaller: 2`.
- `console/docs/transport-conformance.md` row 13 updated.
- Site hardening copy in `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts` names the
  in-flight cap; `src/build-id.ts` refreshed after the copy change.
- `node scripts/build-id.mjs --check`, `node scripts/check-facts.mjs`,
  `node scripts/verify-docs.mjs`: PASS.
