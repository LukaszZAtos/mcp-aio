# R580 proof: fresh 2027-03-30 research, readiness plan and R581-R585 queue

Date: 2026-12-30. Base commit: `e4df51fa` (R579 final). Version unchanged: `0.1.76` (prepared, not published; no `npm publish`, no tag, no version bump). Site build id: `f9154b720805e4e8` (unchanged by the build-id check; the root build produced new entry asset `/assets/index-B4bB88KQ.js` because release history was regenerated for the R580 changelog entry).

## Step 0: clean start

`main` at `e4df51fafb85a89ede8634a93edc76028b090ab8` was clean. No stray node/tsx/chromium/vite/wrangler process was left running before the round.

## R580-001: fresh source review (2026-12-30)

- Read the released MCP specification (still **2026-07-28**), the 2027-03-30 voting page (between CM review and soft freeze; soft freeze **2027-01-15**, SDK beta **2027-02-13**, hard freeze **2027-02-28**), all six named SEP PRs through the GitHub API, SDK npm metadata and releases, official conformance release, OWASP MCP Top 10 page/repository, and gateway sources (IBM ContextForge 1.1.4, Kong MCP gateway docs, Cloudflare MCP portals Skills/Events changelogs, Docker MCP Gateway docs).
- **Six SEPs:** all six PRs are open and unmerged. SEP-3498 (updated 2026-12-23, accepted P0 targeted), SEP-3371 (2026-12-23, accepted P1 targeted), SEP-2792 (2026-12-24, accepted P1 targeted), SEP-3543 (2026-12-25, accepted, not targeted), SEP-3676 (2026-12-28, in review, not targeted), SEP-2598 (2026-12-28, in review, not targeted). The voting page also lists Final SEP-3392 (Extension Lifecycle P0), SEP-3398 (Release Cycle Updates P0) and SEP-3415 (Events Extension P1).
- **SDK/ecosystem:** TypeScript SDK client/server **2.6.0** latest (2.6.1 not published; T107/R347 stays blocked); Python SDK **v2.4.1** (2026-12-21); reference servers **v2.10.0** (2026-12-25); official conformance still **0.2.0** (2026-12-17), D15 stays open.
- **OWASP MCP Top 10:** Phase 3 Beta Release and Pilot Testing; 2025 list MCP01-MCP10 mapped to existing controls and residual gaps.
- Saved with links, dates and decisions in `console/docs/research/round43-2026-12-30.md`.

## R580-002: readiness plan

- Created `docs/architecture/SPEC-2027-03-30-READINESS.md`: current coverage, conditional response per SEP (no draft implementation), milestone order (2027-01-08 review, 2027-01-15 soft freeze, 2027-02-13 SDK beta, 2027-02-28 hard freeze, 2027-03-30 release), definition of ready and open owner decisions.
- Updated `console/docs/spec-2027-03-30.md` with the 2026-12-30 refresh: targeted SEP list, SEP-3676/SEP-2598 new PR dates, SDK/conformance versions and links to the research and readiness documents; next review remains **2027-01-08**.
- Updated `console/docs/user-language.md` with the 2026-12-30 SEP-2792 status and TS SDK reference PR #2158 (open/draft, aligned to `b2813d3b`).

## R580-003: R581-R585 queue

- Created `console/docs/research/round43-task-queue.md` with five selected tasks, evidence, scope and acceptance tests:
  - **R581** tool definition approval gate v2: metadata digest (description + title + annotations + input/output schemas), flag-gated migration.
  - **R582** default per-key budget policy for new keys with hard cutoff and opt-out.
  - **R583** deterministic conformance A-F scorecard from the pinned R396 summary; no new CI job while D15 is open.
  - **R584** metering/export keyed by `Mcp-Method`/`Mcp-Name` headers with body fallback and mismatch accounting.
  - **R585** public site static demo of dry-run preview and description approval in six languages.
- Priority rationale is recorded: R581/R582/R584 close security/cost gaps, R583 closes evidence, R585 is user-visible; skill marketplace polish is deferred.

## R580-004: SEP-2792 check

- Fresh status: **Accepted**, PR open (updated 2026-12-24), on the 2027-03-30 targeted list (P1); TS SDK server-receiving reference PR #2158 is still open and draft. R548 already implements the opt-in subset behind `MCP_USER_LANGUAGE=on` (default off): six languages en/pl/de/es/fr/uk, metadata canonical + HTTP header fallback, `contentLanguage`, `Content-Language`, `Vary`, request-scoped trace/log fields, localized shared messages; flag off keeps old behavior.
- Re-ran both existing test files on the current tree:
  - `npx tsx tests/user-language.test.ts` -> `ALL USER LANGUAGE TESTS PASSED`
  - `npx tsx tests/user-language-http.test.ts` -> `ALL USER LANGUAGE HTTP TESTS PASSED`
- No new code was needed in R580; Final-only mismatch/cache semantics stay deferred and documented.

## R580-005: self-audit and small fixes

- No open source `TODO`/`FIXME`/`XXX` items in product code (only intentional parser/tool strings for TODO markers); no new gate failures.
- Fixed `verify:docs` cross-root link failures by keeping `docs/architecture/SPEC-2027-03-30-READINESS.md` as a code path in `console/docs/README.md` and the watchlist/research/queue (repository-root plan remains linked from root `README.md`).
- Regenerated `src/release-history.generated.json` for the new R580 CHANGELOG entry (77 releases remain; release-history check fresh); docs index and root README link added; release note updated with R580 summary and owner decisions.
- Existing non-blocking build warnings (Vite `configLoader: native` config import notes and large chunk >500 kB note) remain; the chunk-budget report passes 53/53 routes.

## Local gates (sequential on the final tree)

- `console` `npm run typecheck`: **PASS**; root `npm run typecheck`: **PASS**.
- Full console plan (`npm test` with `NGINX_BIN=/tmp/proxybins/usr/sbin/nginx CADDY_BIN=/tmp/proxybins/usr/bin/caddy`): **157/157 commands PASS** in 1196 s (log `/tmp/r580-test.log`, `console shard passed: 157 command(s)`).
- Python skill-catalog tests (temporary `.venv` symlink): **129/129 OK**.
- `npm run i18n:gate`: **PASS**; `i18n-build --check`: **8,943 keys / 0 gaps**.
- `npm run security:scan`: **PASS** (high=0, 399 tools, surfacePin=match, surfaceManifest=match, blocking 0, poisoningWarnings 0).
- `MCP_AIO_DIR=. npm run check:facts`: **PASS** (0.1.76, 399 tools in 53 groups, 88 suites, 20 hosts, 7 profiles).
- `agent-env-mcp-server` `npm run verify:docs`: **PASS** after link fix (29 files, 171 links, all numbers match).
- `verify:generated`: **PASS 22/22 artifacts fresh**.
- `node console/scripts/workflow-lint.mjs`: **PASS**; `node scripts/release-history.mjs --check`: **PASS** (77 releases, latest 0.1.76).
- `npm run build` + `node scripts/chunk-report.mjs --check-budget`: **PASS** (53/53 route budgets; overview 130,884 B).
- root `bun run build`: **PASS** (check-screenshots verified; gallery lazy sets under 1800 kB); `bun run security:audit`: **PASS** (0 advisories).

## Commits, CI, deploy and live checks

- Functional commit `d731d626ca1e0dafbb2627b8aeb9428d6f285ada`: `docs(R580): add 2027-03-30 research, readiness plan and R581-R585 queue` (includes regenerated `src/release-history.generated.json`).
- CI run `52823177394` on `d731d626`: **completed success, 34/34 jobs green**.
- Supporting runs on `d731d626`: Lighthouse `52823177388` success; Distribution `52823177423` success; Site images `52823177389` success; Server startup and memory gate `52823177374` success.
- Initial Site version run `52823177383` on `d731d626`: failure is limited to `Proof freshness` because this first commit had no R580 proof yet; this proof commit records the real commit hash, CI success and deploy success so the next Site version run passes.
- Freebuff Sites production deploy: request `r580-deploy-20261230-01`, operation `e832eb96-91e4-4095-b522-1873cbbe7895`, state **succeeded**, created `2026-12-30T19:27:36.617Z`, completed `2026-12-30T19:27:42.401Z`; inspect reports `published: true`, URL `https://mcp-aio.freebuff.site`.
- Live check `SITE_LIVE_WAIT_MS=60000 SITE_LIVE_POLL_MS=2000 node scripts/check-site-build.mjs --wait-for-live`: **PASS** on build `f9154b720805e4e8`; live entry `/assets/index-B4bB88KQ.js`; en/pl/de/es/fr/uk pages same id; 6 modulepreload JS links, 30 preload/modulepreload assets HTTP 200 with correct content type; 3 latin-ext fonts and unicode-range rule verified; HTML cache headers and hashed asset cache headers verified.

## Final docs commit

The next commit adds this proof (force-added under `console/docs/proof/` because proofs are gitignored) with the values above; it does not change code, version, dependencies or site sources.
