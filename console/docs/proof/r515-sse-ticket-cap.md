# R515: SSE tickets are capped per caller and never evicted live

## Finding

`POST /api/events/ticket` in `console/server.ts` capped the one-time SSE
ticket table at `sseTicketsMax` (200) but made room by deleting the oldest
key, even when that ticket was live and another caller was about to exchange
it for a stream. A caller with `traces:read` could cancel other callers'
pending stream connections by requesting tickets in a loop.

## Fix

- New `reserveSseTicket` in `console/src/server/sse-tickets.ts`:
  - removes expired tickets first;
  - records the caller token (persistent token id or a hash of the bearer
    token) as `ownerKey` on each ticket;
  - caps each caller at `SSE_TICKETS_PER_CALLER` (10) live tickets and the
    whole table at `sseTicketsMax`;
  - when either cap is full, returns the reason, the limit and the wait time
    until the earliest matching ticket expires.
- `POST /api/events/ticket` answers that refusal with HTTP 429, code
  `SSE_TICKET_LIMIT`, `reason`, `limit`, `Retry-After` and `retryAfterSec`.
  No live ticket of another caller is removed.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/transport-conformance.test.ts`: PASS; the R515 block covers
  the per-caller limit, the total limit, wait time, keeping other callers'
  tickets and freeing a slot after the one-time exchange.
- Site hardening copy names the SSE ticket cap in all 6 languages;
  `src/build-id.ts` refreshed.
- `node scripts/build-id.mjs --check`, `node scripts/check-facts.mjs`,
  `node scripts/verify-docs.mjs`: see the run log in the push commit.
