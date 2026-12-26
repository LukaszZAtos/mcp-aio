# R517: open SSE streams are capped per caller and in total

## Finding

`GET /api/events` in `console/server.ts` consumed a valid one-time ticket and
opened an SSE response with no limit on concurrent streams. A caller with
`traces:read` could request tickets in a loop and open connections without
bound, keeping sockets, hub subscribers and heartbeat timers alive.

## Fix

- New `SseStreamLimiter` in `console/src/server/sse-tickets.ts`: at most
  `SSE_STREAMS_PER_CALLER` (10) open streams per caller token and
  `SSE_STREAMS_MAX` (200) in total. Streams are keyed by the ticket's
  `ownerKey` from R515.
- At a cap, `GET /api/events` answers HTTP 429, code `SSE_STREAM_LIMIT`,
  `reason`, `limit` and `Retry-After: 1`; the ticket is not consumed, so the
  client can retry after closing another stream.
- The `close` handler releases the slot; duplicate closes are ignored.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/transport-conformance.test.ts`: PASS; the R517 block covers
  the per-caller limit, the total limit, slot reuse after close and duplicate
  closes.
- `npm run i18n:gate`: OK; message localized in all 6 languages
  (`sse-stream-limit`). `scripts/i18n-build.mts`: 8112 keys, 0 gaps.
- Site hardening copy names the stream cap in all 6 languages;
  `src/build-id.ts` refreshed.
- `node scripts/build-id.mjs --check`, `node scripts/check-facts.mjs`,
  `node scripts/verify-docs.mjs`: see the run log in the push commit.
