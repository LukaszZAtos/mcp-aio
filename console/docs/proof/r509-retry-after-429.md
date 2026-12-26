# R509: Retry-After on legacy session and in-flight 429 refusals

## Finding

`429 SESSION_LIMIT` (R506) and `429 IN_FLIGHT_LIMIT` (R507) responses from the
legacy `/mcp` transport in `console/server.ts` had no `Retry-After` header,
while the auth throttle and tools/call rate limits already send one. A client
could not tell how long to wait before retrying.

## Fix

- All three legacy 429 refusals (`IN_FLIGHT_LIMIT` per caller or global,
  `SESSION_LIMIT` per caller and full table) set `Retry-After: 1` before
  sending the JSON-RPC error body.
- Section 10 of `console/tests/transport-conformance.test.ts` asserts a
  positive whole-second `retry-after` on the R506 session refusal and on the
  R507 in-flight refusal.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/transport-conformance.test.ts`: PASS
  (`TRANSPORT CONFORMANCE SUITE PASSED`).
- Fixed the R508 English hardening copy to use `\u2019` instead of a raw
  apostrophe, which broke the TypeScript parse; `node scripts/build-id.mjs
  --write` refreshed `src/build-id.ts`.
- `node scripts/build-id.mjs --check`, `node scripts/check-facts.mjs`,
  `node scripts/verify-docs.mjs`: PASS.
