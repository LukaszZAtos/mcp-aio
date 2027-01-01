# R583 audit — header-keyed metering, mismatch indicator and export

**Date:** 2026-12-31
**Baseline:** `main` after R582 `d1ea9d3e` (version stays 0.1.76; no publish/tag; workflows unchanged; no new MCP tool or blocking path).

## Delivered

1. **Header-keyed attribution (SEP-2243 `Mcp-Method` / `Mcp-Name`)**:
   - Route keeps original header/body values before log-only mode rewrites headers; `mcpMeteringAttribution` flows through request storage into trace events (`mcpMethod`, `mcpName`, `mcpAttribution`, `mcpHeaderMismatch`, header/body values, `costUsd` and `meta.mcpMetering*`) and structured logs.
   - Sources: `header` (matching headers), `body-fallback` (no headers; body method/tool used), `header-mismatch` (present header disagrees with body; original header value kept, body tool still runs, mismatch flag true).
   - Existing token budgets: `chargeWithAlerts` adds bounded `byMethod` and `byName` buckets (calls, tokens, USD, mismatches; max 100 keys each) to the same counter window. Totals, limits, hard cutoffs and blocking behavior are unchanged; snapshots expose the buckets in `/api/token-budgets`.
2. **Read model and export**:
   - `console/agent-env-mcp-server/src/lib/header-metering.ts`: pure report over existing trace events; rows grouped by key/method/name/source, `byMethod`/`byName`, separate `summary.mismatch` (`traced` + `rejected` without double counting log-only mismatches), bounded groups (500; explicit overflow), filters method/name(/tool)/tokenId/from/to, limit default 1,000 max 5,000.
   - `GET /api/metering/headers` and alias `GET /api/mcp/headers/metering` (`traces:read`, owner-scoped, no-store): JSON and CSV; export version `1` in `X-MCP-AIO-Export-Version`, JSON `exportVersion`, CSV `export_version` column; `X-MCP-AIO-Row-Limit` and `X-MCP-AIO-Rows-Truncated`; CSV quoting/formula guard; invalid format/time/limit returns 400.
3. **Console UI and screenshots**:
   - Costs view adds lazy `HeaderMeteringPanel` (`console/src/components/HeaderMeteringPanel.tsx`) with method and tool-name filter inputs, Filter/Clear, CSV/JSON export buttons, Polish plural summary (`3 wywołania` / `1 rozjazd` / `0 rozjazdów`), separate mismatch badge, export version label and table columns Method, Tool name, Source, Calls, Errors, Tokens, Cost USD, Mismatches.
   - Verified visually in Chromium (login with UI token, Polish language, real server in log-only mismatch mode with 3 seeded calls: matching header `memory_list`, headerless `memory_list`, and mismatching header `memory_get` against body `memory_list`).
   - Screenshot `console/docs/proof/r583-costs-metering-pl.png` shows the panel heading "METERING PO NAGŁÓWKACH MCP", hint, filter inputs, buttons "Filtruj / Wyczyść filtr / Eksport CSV / Eksport JSON", summary "3 wywołania · rozjazdy nagłówek/ciało: 1", badge "1 rozjazd", "Wersja eksportu: v1", and rows: `tools/call | memory_get | header-mismatch | 1 | 0 | 102 | 0,000059 | 1`, `tools/call | memory_list | body-fallback | 1 | 0 | 102 | 0,000059 | 0`, `tools/call | memory_list | header | 1 | 0 | 102 | 0,000059 | 0`.
   - Screenshot `console/docs/proof/r583-costs-metering-filtered-pl.png` shows the name filter `memory_list` applied: summary "2 wywołania · rozjazdy nagłówek/ciało: 0", badge "0 rozjazdów", and only the `body-fallback` and `header` rows for `memory_list` (the mismatch `memory_get` row is filtered out).
   - Screenshot `console/docs/proof/r583-costs-view-pl.png` shows the full Costs view context: token budgets, default key budget panel, top tools table (`memory_list` 3 calls/306 tokens) and the new header-metering section below.
4. **Tests/docs**: `console/tests/r583-header-metering.test.ts` (4 scenarios: matching headers, missing headers, mismatch, export filter/limit/version; adds budget bucket assertions) added to console plan/shard 3 (162 commands). Docs: `console/docs/header-metering.md`, README index, release note, CHANGELOG, queue R584-R586, readiness plan. 29 new keys in six languages (8,993 keys, 0 gaps).

## Local gates (run 2026-12-31)

- Console `tsc --noEmit`: PASS; root `tsc --noEmit`: PASS.
- Full console test plan (`node scripts/test-plan.mjs --shard all`, 162 commands): PASS (489 PASS lines, exit 0). The first attempt failed `tests/self-improvement.test.ts` on one unused catalog key `r583.metering.mismatchLabel`; the mismatch badge now uses it as `aria-label`, the self test re-passed, and the full plan passed on the next run.
- Python tests (`integrations/skill-catalog`, 129 tests): PASS.
- `i18n:gate` and `i18n-build --check`: PASS (8,993 keys, 0 gaps).
- `security:scan`: PASS (high=0, poisoning 3 exempted, blocking 0, surfacePin=match, surfaceManifest=match).
- `verify:generated`: PASS (22/22, after refreshing site build id `48eba709be528d18`).
- `verify:docs`: PASS; `check:facts`: PASS (0.1.76, 400 tools in 53 groups, 88 suites, 20 hosts, 7 profiles).
- `security:audit`: PASS (0 advisories); workflow lint: PASS.
- Console build + `chunk-report --check-budget`: PASS (53/53 routes, overview 130,912 B); root `bun run build`: PASS (budgets and screenshot check verified).

## Commits, push, deploy, live check and CI

- Functional commit `040d43c96700eb0ca4a490f8a506bbc432ac4607` (`feat(R583): add header-keyed metering, mismatch indicator and export`). Short hash `040d43c9`.
- Hero manifest and build-id commit `036bd35cbec377362def23d7d164de2fa0874e09` (`chore(R583): record hero capture manifest and refresh site build id`). Six localized hero captures recaptured from the R583 console (overview pixel-identical); hero manifest points at `040d43c96700`; site build id `46c823b7c291edef`.
- Pushed `main` without force: `d1ea9d3e..036bd35c` (no tags, no publish, workflows unchanged).
- CI runs the full console plan in shards; local full console plan passed (162 commands, exit 0). Initial push CI results are checked below; any documentation/proof-only failure before this proof commit is resolved by this file.
- Freebuff Sites production deploy: request `r583-deploy-20261231-01`, operation `7b7eccf3-8907-4a0a-bdd9-152c79b0a88e`, state **succeeded**, created `2026-12-31T03:57:00.736Z`, completed `2026-12-31T03:57:06.135Z`; sites list reports `published: true`, deployed at `2026-12-31T03:57:06.118Z`, URL `https://mcp-aio.freebuff.site`.
- Live check `SITE_LIVE_WAIT_MS=60000 SITE_LIVE_POLL_MS=2000 node scripts/check-site-build.mjs --wait-for-live`: **PASS** on build `46c823b7c291edef` (asset `/assets/index-YvlBv3io.js`); en/pl/de/es/fr/uk pages same id and localized meta; 6 modulepreload JS links, 30 preload/modulepreload assets HTTP 200; 3 latin-ext fonts and unicode-range rule verified; HTML and hashed asset cache headers verified.
- Screenshots committed with this proof: `console/docs/proof/r583-costs-metering-pl.png`, `console/docs/proof/r583-costs-metering-filtered-pl.png`, `console/docs/proof/r583-costs-view-pl.png`.
- `.github/workflows` unchanged; no publish, no tags; version stays 0.1.76.

## Final CI and Site version record

- CI run `52897824602` on proof commit `4b7e6a1f`: **success** (34/34 jobs, completed 2026-12-31T04:07:21Z).
- Site version run `52897824527` on proof commit `4b7e6a1f`: **success**.
- Distribution run `52897824432` initial container-image job failed on a transient registry error (`blob unknown to registry` in "Tag and push"; npm tarball and composite action passed); failed jobs were rerun. The CI job above is the gate for push/run/tests; Distribution is checked separately.
