# R506: limit legacy sessions per caller

## Finding

`legacySessions` in `console/server.ts` had one global cap (`maxSessions`,
default 100). Each new `initialize` evicted the oldest session in the table,
whatever token owned it. A single caller token could loop `initialize` and
push out live sessions that belong to other tokens, a denial of service on
other callers.

## Fix

- `console/src/server/legacy-mcp.ts`: `LegacyMcpLimits` gains
  `maxSessionsPerCaller` (default 20, part of `DEFAULT_LEGACY_MCP_LIMITS`).
- `console/server.ts`: before a new legacy session is created, the caller's
  live sessions are counted. At the cap the request gets HTTP 429 with JSON-RPC
  `-32000` and `error.data = { code: "SESSION_LIMIT", limitSessionsPerCaller,
  retryable: true, recovery: "close_session" }`. When the global table is full,
  only the caller's own oldest session is evicted; if every slot belongs to
  other callers, the request gets 429 `SESSION_LIMIT` with `recovery: "wait"`.
- `GET /api/mcp/sessions` includes `legacyTransport.maxSessionsPerCaller`.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/transport-conformance.test.ts`: PASS; section 10 opens an
  auxiliary app with `maxSessions: 4` and `maxSessionsPerCaller: 2`. Caller A
  opens 2 sessions and gets 429 `SESSION_LIMIT` on the third. Caller B opens 2
  while A is at its cap and gets 429 on its third. All four live sessions
  answer `ping` 200. The existing 250-session memory test sets the per-caller
  cap to 250 so it keeps proving the global table stops at 8.
- `console/docs/transport-conformance.md` row 9 updated.
- Site hardening copy in `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts` names the
  quota; `src/build-id.ts` refreshed after the copy change.
- `node scripts/build-id.mjs --check`, `node scripts/check-facts.mjs`,
  `node scripts/verify-docs.mjs`: PASS.
