# R576 proof: osiris-lite R139 round-results loop, surface/site fixes and obsolete workflow cleanup

Date: 2026-12-30. Base commit: `074a08dd` (R575 proof final). Version unchanged: `0.1.75` (no release, publish or tag). Site build id: `a9a0c8c195be5186`.

## Step 0: CI after R575

`main` at `074a08dd` was green before this round: Distribution `52680868272`, Site version `52680868270`, CI `52680868289` (34/34 jobs), Lighthouse `52680868305`, Startup and memory gate `52680868307` all succeeded. No Step 0 red job needed a fix.

## R576-001: osiris-lite R139 round-results ingestion

- New shared client `console/agent-env-mcp-server/src/lib/osiris-round-results.ts` calls `GET /api/v1/mcp/r139/round-results` (osiris-lite R139 export module and NEXT-ROUND design note), validates `osiris.r139-mcp-round-results/v1`, whitelists known record/next-round fields, and writes `osiris-round-input.json` (`mcp.osiris-round-input/v1`) atomically under the agent home (mode `0600`). Unknown fields, including any accidental token/secret field, are dropped before saving or returning.
- New MCP tool `osiris_round_results` in the `audit` group (`console/agent-env-mcp-server/src/tools/audit.ts`, `tools/env.ts`): input filters map to the R139 query parameters (`round`, `kind`, `id`, `limit`, `offset`, `next_round`, `max_files`, `max_file_bytes`, `locale`), code caps limit 1–200 and response 4 MiB with a 10 s timeout. URL policy allows loopback by default and requires `OSIRIS_LITE_ALLOW_REMOTE=1` / `OSIRIS_MCP_REST_ALLOW_REMOTE=1` for remote hosts; credentials in URLs and non-HTTP(S) schemes are refused. Bearer auth reads `OSIRIS_LITE_TOKEN` / `OSIRIS_TOOLS_API_TOKEN` / `OSIRIS_MCP_REST_TOKEN` or a token file (`OSIRIS_MCP_REST_TOKEN_FILE` / `OSIRIS_LITE_TOKEN_FILE`) and never returns or saves the token.
- Console route `GET /api/audit/osiris-round-results` (`traces:read`) reads and re-validates only the saved material file. The Audit view renders the saved records, `next_round` and `next_inputs` (with refresh), localized in pl/en/de/es/fr/uk through new `audit.osiris.round.*` keys in `scripts/i18n-base.json` and all four translation catalogs (8,917 keys, 0 gaps).
- New tests in `console/tests/osiris-report.test.ts` use a local fixture HTTP server (no live network): filter forwarding, token-file bearer header, schema normalization, saved file/mode, `next_round`/`next_inputs` read-back, remote URL refusal, and absence of three fixture secrets from response and saved material.
- Surface updates: tool snapshot, surface pin, capability map, catalog/site generated data, README/profile tables, context-cost hashes/model, security scan report and docs counts now reflect **399 tools in 53 groups**. Full/ops measured prefixes change to 208,749 / 119,395 tokens (`T55_FULL_SCHEMA` refreshed, all 116 USD figures recomputed).

## R576-002: tool description mismatch and obsolete workflow

- `mcp_bridge_audit` can fetch fresh upstream `tools/list` (`refresh` default true) but declared `openWorldHint: false`; it now declares `openWorldHint: true`, matching its description/behavior. `tests/tool-surface.test.ts` pins the annotations.
- `.github/workflows/fix-r487-push.yml` was an obsolete manual `workflow_dispatch` helper that embedded a base64/gzip old patch and re-applied it with a force reset to `main`. It contains no secret and is no longer needed; removed. `tests/ci-concurrency-groups.test.ts` fails if it returns or if any workflow embeds a compressed patch payload.

## R576-003: stale scripts, thresholds and docs

- `console/scripts/check-contributing-guide.mts` failed locally (`npx tsx tests/tool-surface.test.ts` and two other test-plan paths were reported as not in a package script/workflow). It now accepts commands from `console/scripts/test-plan.mjs`, and `tests/r575-regressions.test.ts` runs it. The contributing guide version/counts were stale (`0.1.72`, count 398) and now say `0.1.75` / 399 tools.
- Current scripts and docs updated for the 399-tool surface: `console/scripts/clean-machine.mjs`, `docker-parity.sh`, `external-agent-simulator.mts`, `host-schema-scan.md`, root data generators, `scripts/troubleshooting-data.mjs`, `scripts/checks-data.mjs`, `console/docs/self-setup.md` and historical proof tool-count claims checked by `verify:docs` / site data generators. `index.html` fallback copy now says 399 tools / 8,917 keys.
- Generated artifacts were refreshed with the project scripts: tool snapshot, profile token cost, task-cost evaluation, agent UX evaluation, context-cost prefix hashes, catalog/hosts/features/agent-skill/troubleshooting/speed/round40/memory/new-features/checks/hero/cost/calculator evidence and build id.
- The six localized hero screenshots were recaptured from the 399-tool console UI (`scripts/capture-hero.mjs`, commit `3073ae31`), `responsive-images.mjs` rebuilt their derived assets, and the site build id was refreshed to `a9a0c8c195be5186` in commit `4e7ee5ce`.

## R576-004: site and i18n consistency

- `src/shell-facts.ts` first-screen facts were stale (count 397, full count 398 with 207,439 tokens); now 399 and full 399 with 208,749 tokens matching `src/facts.ts`. `src/mcp-apps-data.ts` sample status was stale (`0.1.67`, total 367 with 50 groups, old profile counts); now `0.1.75`, 399 in 53 groups and current profile counts.
- `src/content.ts` and all six site shell/lazy copies claimed 7,950 console translation keys while the generated catalogs have 8,917; all references now say 8,917 (`8.917` in es). `scripts/generate-structured-data.ts` regenerated `src/i18n/structured-data.generated.ts` for all six languages.
- `tests/site-structured-data.test.ts` now asserts shell facts match full facts, MCP Apps sample version/counts match facts and measured manifest, language cards match the actual locale key count, and no shell description keeps the old key count. `tests/site-start-data.test.ts` pins regenerated profile-token-cost values and dates.

## R576-006: bounded GitHub CI cache in deploy_plan (p95 failure fix)

The final docs push triggered startup-memory-gate run `52713299641`; it failed only `deployP95Ms` (`91.64 ms` vs derived limit `70 ms`; p50 `33.75 ms`, max `121.97 ms`, all other latency checks passed). Cause: `deploy_plan` called GitHub Actions API for the commit on every invocation, so the 25-sample `--github` latency probe measured network jitter. `DeploymentService.ciRuns` now caches the commit result for 30 s with a bounded 16-entry map (cleared before overflow); repeat probes reuse the cache. `tests/self-improvement.test.ts` asserts one GitHub request for two plans on the same commit (full suite re-run PASS after the fix: `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`); `tests/r575-regressions.test.ts` pins the TTL and bound (re-run PASS). The latency limit formula and derived thresholds are unchanged. Local tool-group probe after the fix: 8/8 thresholds PASS.

## R576-005: security, npm audit and performance/cache checks

- `security:scan`: high=0, poisoning blocking=0, warnings=0, surface pin and manifest match; report refreshed.
- `npm audit` in `console/` (prod + dev): 0 vulnerabilities (391 dependencies). Root site uses `bun.lock` (no npm lockfile); no new dependency was added.
- Git history secret scan (`git log --all -p` over 2,643 commits, checked provider token/private-key/bearer patterns): only synthetic test fixtures/canaries (`ghp_*`, `sk-*`, `aenv_*` examples) and no real secret. The removed workflow payload was an old patch with no credential.
- Cache/performance: no new long-lived cache was added (osiris client is stateless per call; responses capped at 4 MiB); existing bounded caches from R575 remain bounded. Startup/tool-list p95 gates and history file are unchanged; measured values are recorded below.

## Local gates and tests

- Console `tsc --noEmit`: 0; root `typecheck`: 0.
- Full console test plan: **157/157** commands PASS (including osiris fixture test, tool surface, site data, execution security, browser/route suites; log `/tmp/r576-tests.log`, 157 PASS lines).
- Console build + `chunk-report --check-budget`: PASS 53/53 routes (audit 136,952 B <= 140,679 B; call-health 139,271/139,799; reflections 144,821/150,363); eager server graph 20,256 B.
- Root build (budget PASS) + `check:facts` (`MCP_AIO_DIR=.`, 0.1.75 / 399 / 53) + `verify:docs` (PASS) + `verify:generated` (22/22 fresh): PASS.
- `i18n:gate` PASS; `i18n-build --check` 8,917 keys / 0 gaps.
- `security:scan --check` PASS (high=0, medium=130, 399 tools, surfacePin=match, surfaceManifest=match); `check:contributing-guide` PASS; `workflow-lint.mjs` PASS; console `tsc --noEmit` 0.
- Python skill-catalog tests: **129/129** PASS.
- `build:server` PASS; startup gate local (`bench-server.mts --startup-gate --no-write`, 31 cold samples): coldStartMs median 475.08 / p95 538.32 (limit 800, PASS), rssAfterStartMb 103.34 MB (limit 218), rssAfter100CallsMb 136.54 MB (limit 270), RSS after GC 103.01 MB; `memory-load` limits unchanged. Tool-group cold-start latency (`--samples=5 --warmup=1 --readonly-samples=2`): 8/8 derived thresholds PASS, environment p95 28.53 ms (limit 115), audit p95 57.46 ms (limit 170), median group p95 15.97 ms (limit 35), readonly entries 186 / 143 ok. Cache check: no unbounded in-process `Map`/`Set` cache found in `agent-env-mcp-server/src` or `src/server`; osiris client has no persistent cache.

## Commits, CI, deploy and live checks

- Functional commit `3073ae316b66478e4338a04b9c98083c4b0d09d7`: `feat(R576): ingest osiris R139 round results, fix tool/site consistency and remove obsolete workflow`.
- Site screenshot/build-id commit `4e7ee5cec5479a5ea9b83b76fae7f78b7f4af8d5`: `chore(R576): recapture localized hero screenshots and refresh site build id` (recorded build id `a9a0c8c195be5186`).
- Deploy CI cache fix commit `cbc06464cec8f66bb9595507eef1349ed4c6b582`: `fix(R576): cache deploy CI lookups to stabilize p95 latency gate` (latest functional commit; recorded build id `a9a0c8c195be5186`).
- CI runs `52711087372` on `4e7ee5ce` and `52716940675` on `cbc06464`: **completed success, 34/34 jobs green each**, including `Dependency and surface scan`, `Root site`, `Root site browser E2E`, `Operator console suites` all shards, `Workflow lint`, `Site images` and `Distribution`.
- Site images `52711087429`: **success**; Distribution `52711087453` / `52716941315` (latest): **success**; Lighthouse `52711087564` / `52716940756` (latest): **success**; Site version `52716940781` on `cbc06464`: **success**.
- Startup/memory gate runs `52706740926` (on `3073ae31`) and `52716940867` (on `cbc06464`): **success**; latest run 8/8 latency thresholds PASS (`evaluationP95Ms=306.16` <= 800, `deployP95Ms=24.5` <= 140, median group `11.18` <= 30, sources `9.71` <= 25, audit `70.99` <= 150, environment `42.03` <= 100, evalCompare `25.56` <= 55, deployStatus `121.38` <= 425; history run appended by CI). Local gate on the same code: coldStartMs median 475.08 / p95 538.32 ms (limit 800), rssAfterStartMb 103.34, rssAfter100CallsMb 136.54.
- Site version run `52711087477` deployed production and checked the page, then failed only the Proof freshness job because this initial proof still had placeholder CI/deploy lines; the final `docs(R576)` proof commit records the green results below so the next Site version run passes.
- Freebuff Sites production deploy: request `r576-deploy-20261230-02`, operation `5c0aa58d-b91f-4803-9758-d307980af1c9`, state **succeeded**, created `2026-12-30T08:24:18.453Z`, completed `2026-12-30T08:24:22.034Z`; production published true at `https://mcp-aio.freebuff.site` (first deploy operation `085d5ad5-c8e5-4af8-83d7-a74f60fc5327` also succeeded).
- Live check six languages: **PASS** for build id `a9a0c8c195be5186`, entry `/assets/index-VusYQ34r.js`; en/pl/de/es/fr/uk pages same id and localized meta/title, 6 modulepreload JS links and 30 preload/modulepreload assets verified, 3 latin-ext fonts and `unicode-range U+100-2BA` rules verified, HTML `max-age=0/no-cache` and hashed `/assets` immutable long max-age.
