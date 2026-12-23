# Async route rejection forwarding — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, based on `2f35a006`
(the bug-hunt proof commit). Version stays `0.1.75`; tools stay 392 in 53
groups, 88 suites stay 88, no profile, dependency or tool-surface change.

## 1. Task

Follow-up candidate from `console/docs/proof/bug-hunt-2026-12-22.md` §3:
Express 4 route handlers that are `async` and throw can leave a request without
a response because Express does not observe the returned promise. `/api/traces`
was the named example.

## 2. Bug proved before the fix

`GET /api/traces` calls `await Promise.all([stores.traces.read(...), ...])`
and other awaits with no local `try/catch`. In `console/tests/token-budget.test.ts`,
`stores.traces.read` was replaced with an async function that throws
`Error('r455 simulated store failure')` after claiming the operator session.
The call used `AbortSignal.timeout(2000)`:

```text
DOMException [TimeoutError]: The operation was aborted due to timeout
    at async runAsyncRouteErrorTests (/tmp/mcp-aio-next/console/tests/token-budget.test.ts:1237:19)
```

No HTTP response was sent within the two-second window and the rejected route
promise was surfaced as an unhandled rejection (the process handler in
`startServer` only logs it). This matches the candidate in the bug-hunt proof.

## 3. Fix

- New `console/src/server/async-route-errors.ts` exports
  `installAsyncRouteErrorForwarding(app: Express): void`.
- It wraps the callbacks passed to `app.get`, `app.post`, `app.put`,
  `app.patch`, `app.delete`, `app.all` and `app.use` (including callback arrays).
  The wrapper:
  - returns four-argument error middleware unchanged (Express detects error
    handlers by arity four);
  - preserves handler arity and `toString()` so the route-table introspection
    in `transport-conformance.test.ts` still sees the original guard source;
  - catches synchronous throws and forwards them to `next(error)`;
  - if a handler returns a thenable, calls `Promise.resolve(result).catch(next)`
    without awaiting it, so successful async handlers behave as before.
- `console/server.ts` calls `installAsyncRouteErrorForwarding(app)` immediately
  after `const app = express()`, before any middleware or route registration.
  The existing JSON error middleware then returns safe 500 responses instead of
  letting requests hang; existing local `try/catch` handlers remain unchanged.
- Regression test `runAsyncRouteErrorTests` in existing
  `console/tests/token-budget.test.ts` starts the app with a temporary home,
  claims the session, stubs `stores.traces.read`, asserts status 500, body
  `{"error":"Wewnętrzny błąd serwera."}`, and zero `unhandledRejection` events
  during a short grace period. It then restores the store and stops the app.
  Runs on the existing suite list; no new suite file.

## 4. Verification

On the fixed tree:

- `cd console && npx tsc --noEmit` — exit 0.
- `npx tsx tests/token-budget.test.ts` — PASS, including the new
  `runAsyncRouteErrorTests`; the timeout seen on the pre-fix run is gone.
- `npx tsx tests/transport-conformance.test.ts` — TRANSPORT CONFORMANCE SUITE
  PASSED (route-table matrix still finds all guarded routes, >=400).
- `npx tsx tests/oauth-discovery.test.ts`, `discovery.test.ts`,
  `server-card.test.ts`, `events-extension.test.ts`, `large-results.test.ts`,
  `skills-extension.test.ts`, `host-smoke.test.ts`, `agent-ux-results.test.ts`,
  `tool-surface.test.ts`, `execution-security.test.ts` — all PASS.
- `cd console && npm run lint` — exit 0.
- `node scripts/build-id.mjs --write` — refreshed `src/build-id.ts` because the
  new server module is a build source.
- `cd console && npx tsx scripts/verify-generated.mts` — 18/18 fresh.
- Full `npm test` — exit 0; all suites passed (including the new `runAsyncRouteErrorTests`).

## 5. Limits

- The wrapper forwards errors from all routes registered through the Express
  app methods above; routes added through an imported Express `Router` (not
  used by `server.ts`) would still need the same wrapper at registration or an
  Express 5 upgrade. No dependency or Express major-version change was made.
- The response body for unexpected errors remains the existing generic
  `Wewnętrzny błąd serwera.` (no internal message or stack); intentional codes
  from routes with local error handling are unchanged.
