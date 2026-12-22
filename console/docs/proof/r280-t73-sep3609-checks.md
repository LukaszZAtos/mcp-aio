# R280 / T73 — SEP-3609 pre-merge request-security checks

**Date:** 2026-12-19
**Base:** `main` at `dafb69a8` after `git pull --rebase origin main` (R277 / T69 is
the latest content commit; R279 / T68 host-capabilities and R274 / T66 baseline
are on `main`). Files owned by T68, T70, T71 and T72 were not edited:
`console/agent-env-mcp-server/src/lib/fsx.ts` (and callers),
`console/docs/host-capabilities.md`, `console/scripts/mcp-conformance-fixtures.mjs`,
`console/docs/mcp-conformance-extensions.md` and `console/docs/spec-2027-03-30.md`
are untouched.
**Scope:** transport test rows, documentation and proof only. No product code
change, no version bump (0.1.72), no `npm publish`, no tag, no force push, no
gate threshold, ranking, frozen set or eval change, no new MCP tool, no new
host id, no auth default or DCR change. `spec-2027-03-30.md` untouched.

## What I did

Added 14 rows to the existing R269 header-trust matrix in test section 13 of
`console/tests/transport-conformance.test.ts` (reusing `rawHttp`, the matrix
runner and the existing `/mcp` helpers; existing rows unchanged). The matrix
now prints `R269 header trust matrix: 81 rows passed (29 positive, 52 negative;
every header has both)`. Rows are named after conformance PR #633's
`http-request-security` checks:

| PR #633 check | Rows added | Current answer |
| --- | --- | --- |
| `sep-3609-untrusted-host-rejected`, `sep-3609-rejection-status` | JSON POST `/mcp` with `Host: evil.example.com` (no token), `localhost.evil.example.com`, `127.0.0.1.evil.example.com`, and `evil.example.com` with a bogus bearer token; no `Origin` | `421 HOST_NOT_ALLOWED` (4xx), no tool list, no reflection, before Origin and auth |
| missing/invalid `Host` (task item d) | JSON POST `/mcp` with no `Host` header (`omitHost`) | `421 HOST_REQUIRED` |
| `sep-3609-cors-restricted` | `OPTIONS /mcp` preflight and JSON POST `/mcp` with loopback `Host` and `Origin: http://evil.example.com`; plus a loopback-origin POST control | `403` with no `Access-Control-Allow-Origin` header (neither `*` nor the foreign origin); loopback Origin POST `200` with no wildcard header |
| `sep-3609-server-content-type` | JSON POST `/mcp` with missing `Content-Type`, `text/plain`, `text/plain; x=application/json`, `application/x-www-form-urlencoded`, `multipart/form-data`; plus `application/json; charset=utf-8` | `415` `code: UNSUPPORTED_MEDIA_TYPE` and no tool list for the five negatives; `200` with tools for the charset positive |

The matrix `HeaderName` union gained `Content-Type` for the content-type rows;
the final per-header positive/negative assertion includes it. No existing row,
header test or auth test was changed.

Updated `console/docs/transport-conformance.md` with section "SEP-3609
pre-merge request-security checks (R280 / T73)" and added a CHANGELOG entry
under `## 0.1.72 - 2026-12-16`.

## What I found

- **No real security bug found; no product code changed.** `/mcp` already
  validates `Host` before `Origin` and auth (`421`), rejects a foreign `Origin`
  with `403`, rejects missing/non-JSON POST `Content-Type` with `415`, and sends
  no `Access-Control-Allow-Origin` on `/mcp` (wildcard `*` exists only on the
  public discovery endpoints `/server-card`, AI Catalog and
  `/.well-known/mcp-setup.json`).
- **No 415 gap on `/mcp`.** The draft requires `415` for a missing or non-JSON
  `Content-Type`, and our server already returns `415` for valid JSON bodies
  with missing `Content-Type`, `text/plain`, `text/plain; x=application/json`,
  `application/x-www-form-urlencoded` and `multipart/form-data`, and accepts
  `application/json; charset=utf-8` with `200`. This is recorded in the doc.
- **Status-code gap recorded, not changed:** PR #633's
  `sep-3609-rejection-status` accepts only `403` or `401` for an untrusted
  `Host`. Our answer is `421`, which passes the PR's
  `sep-3609-untrusted-host-rejected` (any 4xx) but would fail
  `sep-3609-rejection-status` at `--spec-version draft`. Per the task, I did not
  change the status code before SEP-3609 merges. The upstream Python SDK also
  returns `421` and fails that check in the PR results.
- **SEP-3609 is still open/draft** (scheduled for the 2026-12-16 meeting, not
  merged); conformance PR #633 is draft, and the pinned 0.2.0 suite has no
  `http-request-security` scenario yet, so these rows are the local pre-merge
  equivalent, not a claim that the draft suite passes.

## Gates

| Gate | Command | Result |
| --- | --- | --- |
| Transport suite | `cd console && npx tsx tests/transport-conformance.test.ts` | exit 0; matrix 81 rows passed (29 positive, 52 negative); `TRANSPORT CONFORMANCE SUITE PASSED` |
| Lint / typecheck | `cd console && npm run lint` | exit 0 |
| Full suite | `cd console && npm test` | exit 0 (all suites pass) |
| Docs | `cd agent-env-mcp-server && npm run verify:docs` | exit 0, every link/anchor resolves |
| Facts | `npm run check:facts` | exit 0: 0.1.72 with 387 tools in 52 groups, 88 test suites, 7 client profiles |

## Link wanted in `spec-2027-03-30.md` (T72 owns the file; not edited here)

Add to the SEP-3609 row (or a note beside it): "Pre-merge local rows and the
421 vs 403/401 gap are recorded in
[transport-conformance.md](../transport-conformance.md#sep-3609-pre-merge-request-security-checks-r280--t73)
(R280 / T73)." That anchor points to the new section in
`console/docs/transport-conformance.md`.
