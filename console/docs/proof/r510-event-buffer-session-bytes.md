# R510: cap stored SSE event bytes per session

## Finding

`LegacyEventBuffer` (R508) capped stored events per session by count only.
Bytes were bounded only globally (`maxEventBytes`, 4 MiB), and `store` ran the
global prune before trimming the storing session's own events. One session
writing large events could therefore push another session's events out through
the global byte cap and break its `Last-Event-ID` resume.

## Fix

- `LegacyMcpLimits` gains `maxEventBytesPerSession` (default 512 KiB).
- `store` rejects a single event larger than
  `min(maxEventBytes, maxEventBytesPerSession)` (the id is still emitted).
- After storing, `pruneSessionEvents` drops the storing session's own oldest
  events until its count and its bytes fit their per-session caps; the global
  `pruneAt` runs after that.
- `LegacyEventBufferStats` and `GET /api/mcp/sessions` expose
  `maxEventBytesPerSession`.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/transport-conformance.test.ts`: PASS; section 10 builds a
  buffer with `maxEventBytes: 4000` and `maxEventBytesPerSession: 1200`,
  stores session B's event, then ten 500-byte events for session A. Session B's
  replay point survives, total bytes stay within the A cap plus B's event, and
  a 2000-byte event is not stored.
- `console/docs/transport-conformance.md` row 14 updated; site hardening copy
  names the byte caps in all 6 languages; `src/build-id.ts` refreshed.
- `node scripts/build-id.mjs --check`, `node scripts/check-facts.mjs`,
  `node scripts/verify-docs.mjs`: PASS.
