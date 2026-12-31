# R582 audit — MCP conformance A-F score and metadata poisoning scan

**Date:** 2026-12-31
**Baseline:** `main` after R581 `d9e24936` (version stays 0.1.76; no publish/tag; workflows unchanged; no new CI job — D15 open).

## Delivered

1. **Deterministic A-F conformance score** from the pinned summary `console/docs/mcp-conformance-summary.json` (suite 0.2.0, SHA-256 `4c126d3c362016696bd933ff32fdb40c3061c93f4576d503282cd69028d8e1b6`, audit 2026-12-19, base commit `c841a1b9`):
   - `console/agent-env-mcp-server/src/lib/conformance-score.ts`: named weights (server 2026-07-28 = 50, server 2025-11-25 = 25, authorization = 15, baseline integrity = 10), grade thresholds (A >= 95, B >= 85, C >= 70, D >= 60, F < 60), baseline penalties (unexpected 25, stale 15), schema/version/count/pin validation, gap list with requirement + code location + action, `notMeasured` for optional extensions.
   - Current pinned result: **A / 99.7** (192/193 -> 49.7; 82/82 -> 25; auth 4/4 -> 15; baseline 100% -> 10). Gaps: expected baseline SEP-2663 `tasks-required-task-error` (code location `console/scripts/mcp-conformance-fixtures.mjs`) + `optional-extensions` not measured (code location `console/docs/mcp-conformance-extensions.md`).
   - `console/scripts/mcp-conformance-score.mts` + `console/docs/mcp-conformance-score.json`; `GET /api/conformance/score` (scope `traces:read`) in `console/src/server/routes/r582-routes.ts`; Quality view `ConformanceScorePanel` (`data-conformance-score`); `build-server.mts` ships the pinned summary into `dist-server/docs`.
2. **Metadata poisoning scan (second gate direction):**
   - `scanToolDefinitionMetadata` in `console/agent-env-mcp-server/src/lib/tool-description-guard.ts`: bounded text (80 fields / 2,000 chars / depth 8) from description, title, annotation strings, schema description/title; hidden chars, prompt injection, obfuscation; annotation contradictions and title/description mismatches; field paths; high for hidden/injection (`suspicious`), medium for contradictions. Baseline 399-tool snapshot: suspicious 0, 10 advisory findings (8 annotation-contradiction, 2 title-description-mismatch).
   - Gate store (`tool-description-gate.ts`): combined findings, `metadataScan` on approved/pending/decision, copied through approve/unapprove/expire/restore; status `metadataScan` aggregate (toolsScanned, toolsWithFindings, findingCount, classes, findings). Existing gate semantics unchanged; findings are advisory, no new block path.
   - `ConfigAuditPanel`: `data-gate-metadata-scan` summary + finding list with field; pending findings show field path.
   - Metering: request-storage `toolGate` -> trace `meta.toolDescriptionGate.metadataScan`, structured log `toolDescriptionGate`, refusal payload `metadataScan`, `/api/observability/tools` `toolDescriptionGate.metadataScan`.
3. **Tests/docs:**
   - `console/tests/r582-conformance-score.test.ts`, `console/tests/r582-metadata-scan.test.ts`, added to `console/scripts/test-plan.mjs` shard 3 (161 commands total).
   - Docs: `mcp-conformance.md`, `mcp-conformance-extensions.md`, `tool-description-gate.md`, `mcp-conformance-score.json`, queue `round43-task-queue.md` (R583-R586), `CHANGELOG.md`, `release-notes-0.1.76.md`, README index, readiness plan; 15 new keys in six languages (8,964 keys, 0 gaps).

## Local gates (run 2026-12-31)

- Console `tsc --noEmit`: PASS.
- Full console test plan (`node scripts/test-plan.mjs --shard all`, 161 commands): PASS (487 PASS lines, exit 0; first two runs exposed stale site build id and `server-core.ts` > 4999 lines, fixed before the final green run).
- Python tests (`integrations/skill-catalog`, 129 tests): PASS.
- `i18n:gate` and `i18n-build --check`: PASS (8,964 keys, 0 gaps).
- `security:scan`: PASS (high=0, poisoning findings 3 exempted, blocking 0).
- `verify:generated`: PASS (22/22).
- `check:facts`: PASS (0.1.76, 399 tools in 53 groups, 88 suites).
- Root `tsc --noEmit`: PASS.

## Commits, push, deploy, live check and CI

- Functional commit `dcd9ede6f6db0e5b847ddd4317ff464f99ee0be1` (`feat(R582): add conformance A-F score and metadata poisoning scan`). Short hash `dcd9ede6f6db`.
- Hero manifest and build-id commit `e05bbca7796f444e8ab51d17d6e7dc01d1ecbae3` (`chore(R582): record hero capture manifest and refresh site build id`). Six localized hero captures recaptured from the R582 console (overview screen pixel-identical); hero manifest points at `dcd9ede6f6db`; site build id refreshed from `acc213c442077b58` to `06d76bd87c92869b`.
- Pushed `main` without force: `d9e24936..e05bbca7` (normal push; no tags, no publish, workflows unchanged).
- CI runs the full console plan in shards; local full console plan passed (161 commands, exit 0). Initial push CI run `52879268871` on `e05bbca7`: Documentation claims and Node 20/22/24 failed only because this R582 proof file was not committed yet; no code/test failure observed in the changed suites (the other 26 completed jobs passed and 4 were still running when inspected). The final proof commit adds this file; the final CI run result is recorded in the follow-up docs commit.
- Site version run `52879268807` on `e05bbca7` failed only on "Proof matches the newest functional commit" for the same missing proof file; follow-up runs after this proof commit are checked at the end.
- Freebuff Sites production deploy: request `r582-deploy-20261231-01`, operation `d4615838-7cab-4e0e-8cdb-d994055da8a8`, state **succeeded**, created `2026-12-31T01:33:31.481Z`, completed `2026-12-31T01:33:35.020Z`; inspect reports `published: true`, URL `https://mcp-aio.freebuff.site`.
- Live check `SITE_LIVE_WAIT_MS=60000 SITE_LIVE_POLL_MS=2000 node scripts/check-site-build.mjs --wait-for-live`: **PASS** on build `06d76bd87c92869b` (asset `/assets/index-31m_Baxf.js`); en/pl/de/es/fr/uk pages same id and localized meta; 6 modulepreload JS links, 30 preload/modulepreload assets HTTP 200; 3 latin-ext fonts and unicode-range rule verified; HTML and hashed asset cache headers verified.
- `.github/workflows` unchanged; D15 (conformance CI job) remains open. No publish, no tags; version stays 0.1.76.

## Final CI and Site version record

- CI run `52880191386` on proof commit `73aabfb4`: **success** (34/34 jobs, completed 2026-12-31T01:45:52Z).
- Site version run `52880191441` on proof commit `73aabfb4`: **success**.
- Final proof commit adds this record; CI and Site version on the final proof commit are checked and reported in the final round answer.
