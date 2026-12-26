# R511: cap stored SSE events per caller token

## Finding

`LegacyEventBuffer` capped stored events per session (R508) and per session
bytes (R510), and by global count and bytes. A caller token could still open
up to `maxSessionsPerCaller` sessions, fill the shared global buffer with
valid events, and force the global prune to drop another caller's events.
Its `Last-Event-ID` resume then failed with `400`.

## Fix

- `LegacyMcpLimits` adds `maxEventsPerCaller` (default 1000) and
  `maxEventBytesPerCaller` (default 2 MiB).
- `LegacyEventBuffer.view(sessionId, ownerKey)` records which caller token owns
  a session; `removeSession` and `clear` forget the owner.
- After storing an event, `store` trims the session's own events (R508/R510),
  then the rest of that caller's events across its sessions, then runs the
  global prune.
- `LegacyEventBufferStats` and `GET /api/mcp/sessions` expose both caller caps.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/transport-conformance.test.ts`: PASS; section 10 builds a
  buffer with `maxEventsPerCaller: 2`, stores caller B's event, then caller A
  stores events in two separate sessions. Caller B's replay point survives and
  the buffer holds at most caller A's 2 events plus caller B's one.
- `console/docs/transport-conformance.md` row 14 updated; site hardening copy
  names the caller caps in all 6 languages; `src/build-id.ts` refreshed.
- `node scripts/build-id.mjs --check`, `node scripts/check-facts.mjs`,
  `node scripts/verify-docs.mjs`: PASS.
