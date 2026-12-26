# R508: cap stored SSE events per session

## Finding

`LegacyEventBuffer` in `console/src/server/legacy-mcp.ts` kept replayable SSE
events for every legacy session in one map, limited only by global caps
(`maxEvents` 2000, `maxEventBytes` 4 MiB, 5 min TTL). Every prune dropped the
oldest event in the whole buffer. A busy session could therefore push out
another session's events, and the other client's `Last-Event-ID` resume
answered `400`.

## Fix

- `LegacyMcpLimits` gains `maxEventsPerSession` (default 50, part of
  `DEFAULT_LEGACY_MCP_LIMITS`).
- `LegacyEventBuffer.store` calls `pruneSessionEvents(sessionId)` after storing
  an event: when a session has more than `maxEventsPerSession` stored events,
  its own oldest events are removed first and their bytes subtracted. The
  global prune stays as the outer bound.
- `LegacyEventBufferStats` and `GET /api/mcp/sessions`
  (`legacyTransport.maxEventsPerSession`) report the new cap.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/transport-conformance.test.ts`: PASS; section 10 opens an
  auxiliary app with `maxEvents: 8` and `maxEventsPerSession: 3`. Session B
  records a ping event id; session A sends 10 pings; session B resumes with
  `Last-Event-ID` and gets 200; the buffer reports `maxEventsPerSession: 3`
  and holds at most 6 events (3 per session).
- `console/docs/transport-conformance.md` row 14 updated.
- Site hardening copy in `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts` names the
  per-session event cap; `src/build-id.ts` refreshed after the copy change.
- `node scripts/build-id.mjs --check`, `node scripts/check-facts.mjs`,
  `node scripts/verify-docs.mjs`: PASS.
