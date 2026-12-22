# R251 / T50 — auth parity matrix on every HTTP path

Date: 2026-12-19. Version stays 0.1.72; 392 tools in 52 groups, 88 test
suites, 7 client profiles, 20 hosts. No tool, route, auth default, threshold,
limit, ranking, frozen set or version changed.

## What was done

- `console/tests/transport-conformance.test.ts` — new section 11
  `Auth parity matrix on every HTTP path (R251 / T50)` in the existing suite,
  so the suite count stays 88 and no new test file was added. The section uses
  the same app instance, port and helpers as sections 1–10 and sends raw HTTP
  requests (`rawHttp`) so the literal path and `Host` header reach the server.
  - Four tokens are minted for the matrix: `traces:read` (role `agent`, no
    `mcp:call`), `mcp:call` (role `agent`, no `traces:read`), `traces:read`
    with role `admin` but without the `admin` scope, and the existing full
    admin token. A well-formed `aenv_<64 zeros>` value is the invalid token.
  - **116 matrix rows** cover:
    - `/mcp` modern 2026-07-28 and `/mcp` legacy: no credentials, invalid
      token, wrong scope (`mcp:call` missing), valid `mcp:call` token, valid
      admin token (5 + 5 rows); unauthorised bodies must not contain `"tools"`;
    - `/sse` (GET) and `/messages` (POST): four credential rows each, all
      `404` because the console has no such routes (legacy clients use `/mcp`
      with the 2025-era handshake); no JSON-RPC answer and no handler;
    - REST `/api/overview` and public `/api/health`: 5 + 2 rows;
    - admin `/api/mcp/sessions` (admin scope, including role `admin` without
      the `admin` scope) and `/api/mcp/elevate`: 5 + 5 rows;
    - artifacts `/api/artifacts`, `GET /api/artifacts/:id` and
      `DELETE /api/artifacts/:id`: 5 + 4 + 5 rows; an unknown valid id is
      `404` only for admin (the wrong scope stops at `403` before the route);
    - events `POST /api/events/ticket`, `GET /api/events`,
      `GET /api/events/subscriptions`: 5 + 3 + 5 rows; the events stream
      requires a one-time ticket, not a bearer token;
    - OAuth `GET /.well-known/oauth-protected-resource` (public, 4 rows plus
      one unknown well-known `404`), `POST /oauth/register` (4 invalid-body
      rows `400 invalid_redirect_uri`), `GET /authorize` (4 missing-parameter
      rows `400`, valid PKCE query `200`, valid query with bad bearer `200`
      because the page is public), `POST /token` (4 bogus-code rows
      `400 invalid_grant`, unknown client `400 invalid_grant`, no client
      enumeration);
    - `Host` cases: bad `Host` on `/mcp` is `421 HOST_NOT_ALLOWED` with and
      without a token and never returns tools; bad `Host` on
      `/api/artifacts` (none, wrong scope, admin), `/api/overview`,
      `/api/mcp/sessions` and `/api/events/ticket`; missing `Host` on
      `/api/artifacts` (`401`) and on `/mcp` (`421 HOST_REQUIRED`);
    - path normalisation, sent literally through raw HTTP: `/mcp/` keeps the
      same auth (none `401`, bad `401`, `mcp:call` and admin `200`),
      `/API/artifacts` and `/api/artifacts/` match the artifacts handler with
      the same `401`/`403`/`200` rules, and `//mcp`, `//api/artifacts`,
      `/%6dcp`, `/mcp%2f`, `/api/%61rtifacts`, `/api//artifacts` and the
      literal `/api/events/../artifacts` answer `404` with or without a token.
  - **3 positive protocol rows** in the same section: valid OAuth client
    registration (`201` with a `mcp_...` client id), a fresh one-time events
    ticket opening a `text/event-stream` with a `connected` event, and the
    full OAuth authorization code flow (PKCE, operator login, consent,
    `POST /token` `200` with an `aenv_` token of scope `mcp:call`).
  - The section prints
    `R251 auth parity matrix: 119 rows passed (116 matrix rows + 3 positive
    protocol rows)` and asserts the count equals `rows.length + 3`.
- `console/docs/transport-conformance.md` — new section `Auth parity matrix on
  every HTTP path (R251 / T50)` with the per-path table (no credentials,
  wrong scope, invalid token, valid token, positive/negative evidence), the
  credential and status-code rules, the `Host` cases and the path
  normalisation cases. One new bullet under `Limits that remain open` records
  that `Host` validation applies to `/mcp` only: API routes ignore `Host` but
  still refuse missing or wrong credentials.
- No CHANGELOG entry: no production bug was found and no behaviour changed.

## Bug search result

No production bug found. All protected paths refuse missing credentials
(`401 AUTH_TOKEN_MISSING`), an invalid token (`401 AUTH_TOKEN_INVALID`) and a
wrong scope (`403 AUTH_SCOPE_REQUIRED`) before the handler. Path and `Host`
variants never reached a protected handler without valid credentials. Two
test expectations were corrected to the documented server behaviour:

- an artifact id must match `art_<16 hex>`; a malformed id returns `400`, so
  the "handler reached" row uses `art_0000000000000000` (`404` for admin);
- an unknown OAuth `client_id` at `/token` returns `400 invalid_grant`, not
  `invalid_client` (no client enumeration); the row name says so.

No route was added or removed and no auth default changed.

## Local results

From `console/`:

- `./node_modules/.bin/tsx tests/transport-conformance.test.ts` → exit 0;
  sections 1–10 pass as before, then
  `R251 auth parity matrix: 119 rows passed (116 matrix rows + 3 positive
  protocol rows)`, `PASS 11. Auth parity matrix on every HTTP path (R251 /
  T50)`, `TRANSPORT CONFORMANCE SUITE PASSED`.
- `npm test` → exit 0 (all console suites, including the extended transport
  suite and the new R243 context hook tests; suite count stays 88).
- `npm run lint` (`tsc --noEmit`) → exit 0.
- `cd ../agent-env-mcp-server && npm run verify:docs` → exit 0; every link,
  anchor and numeric claim passes.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` from the repo root → exit 0:
  `facts match: 0.1.72 with 392 tools in 52 groups, 88 test suites, 7 client
  profiles (local checkout)`.

## Files

- Changed: `console/tests/transport-conformance.test.ts`,
  `console/docs/transport-conformance.md`.
- Added (gitignored, staged with `git add -f`):
  `console/docs/proof/r251-t50-auth-parity.md`.
- Not changed: server code, auth defaults, routes, tool registry, site,
  package files, `CHANGELOG.md`, workflows, R243/R248 files.

## CI after push

Commit `3341a4b1` on `main` (after `git pull --rebase origin main` onto
`9f1be7a6`, which includes R252, R253 and R254; the rebase conflicted in
`console/docs/transport-conformance.md` because R253 added its conformance
audit section at the same place; both sections were kept, R253 first and R251
second, and no R253 text was removed). Check runs read about 75 seconds after
push (`/commits/3341a4b1/check-runs`): 6 runs, 5 success (`Composite action`,
`Container image`, `npm tarball`, `Server startup and memory gate`, `Page
against the repository`), 1 in progress (`Scores against the budget`),
0 failures at that read.

After the rebase, before push: `verify:docs` exit 0, `check-facts` exit 0,
and the focused transport suite exit 0 with the same 119 passing rows.
This proof update is a separate documentation-only commit.
