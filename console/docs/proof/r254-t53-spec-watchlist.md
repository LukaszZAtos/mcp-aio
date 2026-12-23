# R254 / T53 — MCP 2027-03-30 readiness watchlist proof

Date: 2026-12-19. Current released specification: 2026-07-28. Next revision:
2027-03-30; soft freeze: 2027-01-15; next watchlist review: 2027-01-08.

## What changed

- Added `console/docs/spec-2027-03-30.md`: dated watchlist mapping the open and
  merged MCP draft changes in scope to our state, affected files and existing
  tests or the reason for no impact. Rows cover SEP-3570 Tasks in core,
  SEP-3405 conformance-driven SDK tiers, SEP-3498 data model/transport split,
  SEP-2778 type limits, SEP-3149 CIMD auth methods, progressive-disclosure
  `groups/list`/`groups/get`, Events optional title, CIMD draft-03, `_meta`
  restoration and SEP-2792 language preference. Includes source URLs with
  access date 2026-12-19, the timeline (soft freeze, SDK beta, hard freeze,
  release, next review) and an ordered list of work before 2027-03-30.
- Added links to the watchlist from `console/docs/transport-conformance.md`
  and `console/docs/discovery.md`.
- No code, tool, threshold, ranking, gate, frozen set, host, version or
  CHANGELOG change. No files from R243/R248/R251/R252/R253 touched.
- Sources checked on 2026-12-19: the release page, roadmap, release-cycle blog,
  mcpspecyet status snapshot (2026-12-18), GitHub SEP pull requests, voting
  pages, IETF draft-03 and the Events extension PR.

## Status summary recorded in the watchlist

- Draft state on 2026-12-19: only CIMD draft-03 and `_meta` restoration are
  merged into the 2027-03-30 draft; the release page shows no targeted
  proposals. SEP-3498 passed its acceptance poll on 2026-12-11 but is still
  open/draft and unmerged.
- Events title: implemented in all event types; existing Events test covers
  `events/list` shape and paging.
- CIMD draft-03: mostly implemented; watchlist records the two remaining
  draft-03 details (both `jwks` and `jwks_uri` present in one document, and
  `software_statement` restrictions).
- SEP-3149: array `token_endpoint_auth_methods_supported` is validated when
  present but still optional; no change before merge.
- SEP-3498: highest-priority item to re-check before soft freeze because its
  poll passed; run transport conformance after any merge.
- SEP-3405: process-only; official conformance audit gap remains T52/D15.
- SEP-2778, SEP-2792: partial or no wire support; decide only if they land.
- Groups `groups/list`/`groups/get`: WG draft without SEP number or Core
  Maintainer adoption; track only.
- SEP-3570: Tasks in core targets September 2027, so no work before the March
  release.

## Gates

- `cd agent-env-mcp-server && npm run verify:docs` — exit 0; 29 files, all
  relative and repository links resolve, all anchors exist and every number
  matches the registry.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — exit 0; `facts match: 0.1.72
  with 397 tools in 53 groups, 88 test suites, 7 client profiles (local
  checkout)`.
- GitHub CI on the pushed commit — see result below.

## Gate results

Both local gates passed: `verify:docs` exit 0 and `check-facts` exit 0 with
unchanged counts (397 tools, 53 groups, 88 suites, 7 profiles, version 0.1.72).
No runtime or test code changed; no test suite or build was needed for this
documentation-only task. CI check on the pushed commit is recorded below.

## CI

Checked on the pushed R254 commit `cc8dec9b` at 2026-12-19T03:25Z: 23
check runs reported. 17 succeeded (including Node 20/22/24, Documentation
claims, Real Docker, Real Chromium, Operator console, Console widths, MCP
Registry entry, Packed tarball and Agent UX). One failed: **Dependency and
surface scan**, because `security:scan` regenerated
`console/docs/proof-security/dependency-scan.md` with a higher source line
count after earlier R252/R253 source additions, and the committed generated
report was stale. Five runs were **cancelled** (Scores against the budget,
Page against the repository, npm tarball, Container image, Composite action)
by higher-priority concurrent pushes to `main`; these are workflow concurrency
cancellations, not test failures.

A follow-up docs commit refreshes `console/docs/proof-security/dependency-scan.md`
(high=0, medium=82, files=316, surface pins match) and records the R254
watchlist in `console/CHANGELOG.md`; no product source, tool, threshold or
version changed.
