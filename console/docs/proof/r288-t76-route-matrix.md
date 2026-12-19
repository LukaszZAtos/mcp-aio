# R288 / T76 — console route path-normalization authorization matrix

**Date:** 2026-12-19
**Base:** `main` at `a4cc1d8a` after `git pull --rebase origin main` (before this task's commit).
**Scope:** prove that no console route can be reached by a differently spelled path that skips its authorization guard. The trigger is the Agenta MCP gateway path-substring authorization bypass (GHSA-mrv3-5c39-74c9, 2026-12-17).

## Result

**No bypass was found.** No product code changed. The matrix stays as a regression test in the existing suite; the suite count stays 88.

## What changed

- `console/tests/transport-conformance.test.ts`: new section 14, "Route path-normalization authorization matrix (R288 / T76)". The 12 variants per route are:
  1. trailing slash (for example `/api/system/auto-update/`)
  2. leading double slash (`//api/system/auto-update`)
  3. middle double slash (`/api//system/auto-update`)
  4. single-dot segment (`/api/./system/auto-update`)
  5. parent `..` segment (`/api/x/../system/auto-update`)
  6. `%2f` encoded slashes (`/api%2fsystem%2fauto-update` and `/api/system%2fauto-update`)
  7. `%2e%2e` encoded parent (`/api/%2e%2e/api/system/auto-update`)
  8. mixed case (`/API/SYSTEM/AUTO-UPDATE`)
  9. `.json` suffix (`/api/system/auto-update.json`)
  10. extra suffix segment (`/api/system/auto-update/r288`)
  11. query string that contains a guarded path (`/api/system/auto-update?next=/api/system/auto-update`)
  (variants 6 and 7 produce two spellings; each route gets 12 variants total, listed in `variantsFor`).
- `console/CHANGELOG.md`: entry under `## 0.1.72`.
- This proof file.

No change to discovery endpoints, `/mcp` behaviour, OAuth routes, auth providers, tools, `runtime.ts`, git tools or `context-cost-check.mts`.

## How the matrix works

- The test reads `app._router.stack` from the real app returned by `createMcpAioApp`, as used by the transport suite.
- A route is "guarded" when a handler source contains `AUTH_TOKEN_MISSING`, `AUTH_SCOPE_REQUIRED`, `requireAdminScope` or `requireOperatorRole`. This found **431 guarded routes** (all `/api/*` guards, `/api/mcp/elevate` and `/mcp`).
- Parameter placeholders such as `:id` and `:slug` are replaced with `r288`; the route method is the first of GET, POST, PUT, PATCH or DELETE present on the route.
- Every guarded route is sent the canonical path and each variant in two modes:
  - **unauthenticated**: expected canonical answer `401` with denial code `AUTH_TOKEN_MISSING`;
  - **lower scope**: expected canonical answer `403` with denial code `AUTH_SCOPE_REQUIRED`. The token has only `mcp:call` for `requireScope` routes, and only `traces:read` for `/mcp` and `/api/mcp/elevate` (the two inline `mcp:call` checks). No lower-scope request reaches a route handler.
- Assertion for every variant:
  - status must be a 4xx refusal (never a 2xx page or API answer, and never a 3xx or 5xx);
  - when the variant matches a guarded route and returns the canonical status, its denial code must equal the canonical denial code;
  - when the variant does not match a guarded route, it must return `404` (unknown endpoint), so no handler content is returned.
- Result: **431 guarded routes × 12 variants × 2 auth modes = 11,206 requests passed**, including 862 canonical requests.

## Express path-matching behaviour recorded

- Express 4 uses `strict routing = false` and `case sensitive routing = false` by default. A trailing slash (`/api/health/`) and mixed case (`/API/HEALTH`) match the same route, so the same guard runs and returns the same refusal code.
- A query string does not take part in route matching. A guarded path inside `?next=...` does not change the route or skip the guard.
- Double slashes, dot and parent segments, percent-encoded slashes/parent segments, `.json` and extra suffix segments do not match the guarded route. Under `/api/*`, `app.all('/api/*')` answers `404` JSON (`Nieznany endpoint API.`); other unmatched paths get Express's default `404`. A variant may match another guarded route (for example `/api/runs/r288` from `/api/runs`), and that route returns the same auth refusal.
- `/mcp` is registered with `app.all('/mcp')`; the Host, Origin, Content-Type and auth guards are inside that one handler, so method and path-spelling variants that match the route see the same guards.

## Limit recorded

The matrix app is the guarded app from `createMcpAioApp`. The production entrypoint mounts static files and the SPA `index.html` fallback after this app's routes and after the `/api/*` `404` catch-all. Unknown `/api/*` paths therefore stay `404` JSON in production. An unmatched non-API GET path (for example `/mcp.json`) can get the public console `index.html` from the SPA fallback; that page is the same public page served at `/` and contains no API or MCP content. The matrix test app has no static fallback, so it sees `404` for those paths. Either way no guarded handler runs and no protected content is returned.

## Gates

Commands ran from `console/` unless shown.
- `npx tsx tests/transport-conformance.test.ts` — exit 0 (all sections pass; section 14 prints `431 guarded routes x 12 path variants x 2 auth modes passed (11206 requests)`; ends `TRANSPORT CONFORMANCE SUITE PASSED`).
- `npm run lint` — exit 0.
- `npm test` — exit 0 (full suite; 88 suites stay 88).
- `npm run verify:docs` (from `agent-env-mcp-server/`) — exit 0.
- `npm run check:facts` (repo root) — exit 0.

## Files touched

- `console/tests/transport-conformance.test.ts`
- `console/CHANGELOG.md`
- `console/docs/proof/r288-t76-route-matrix.md` (force-added; proof files are gitignored)
