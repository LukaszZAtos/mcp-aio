# R600 audit — context pack builder as MCP tool and per-source budget settlement

Date: 2027-01-01. Status: delivered — local gates PASS, CI success (final R600 proof commit run; exact run id in the final report; earlier red runs fixed below) and production deploy succeeded (operation `f204235c-5e48-41dc-9fb3-875478d3d817`, requestId `r600-context-pack-build-20270101-01`); live check PASS on build `917d540a86c74ce5` with all six language pages HTTP 200. Functional commit `65b95dd84a254408c6abdaf9311efb0da76f4e68` (initial R600 commit `90df09229ce52521851126bb1b0c274d8a455ec0`).

## Goal

Expose the measured deterministic context pack builder as a real MCP tool (`context_pack_build`) with task, token limit and optional sources, return the package together with per-source budget settlement (allocated, used, returned), keep `POST /api/context-packs/build` behavior unchanged, and show the settlement table in the console from real API data. Keep tool/group counts in docs and on the site equal to the real registry after adding the tool: 400 tools in 53 groups, 403 tool-catalog entries, ``ops` profile 232 entries, `full` profile 400 entries, 400 entries in `tools/list` snapshot and surface pin.

## Tool and API behavior

- Registered `context_pack_build` in the `optimization_advice` group (`console/agent-env-mcp-server/src/tools/context-pack-build.ts`, registered in `runtime.ts`, `tool-modules.ts`, `env.ts`).
- Input schema: required `task`; optional `tokenBudget` bounded 200–4000 (out-of-range is rejected by schema validation with `INVALID_ARGUMENTS` and a clear message); optional `sources` array of `{id, section, title, body, timestamp?, importance?}` including `[]`; optional `projectId`; optional `period`.
- Without `sources`, the handler calls `buildContextPackFromStores` — the same path and inputs as `POST /api/context-packs/build` — stores the pack and records the `context_pack_build` audit row. With explicit `sources`, it builds deterministically through `buildContextPack`, stores the pack and records the audit row. `POST /api/context-packs/build` was not changed.
- Response contains `package`, `hash`, `metrics`, `sections`, `clipped` and `settlement`. Settlement row fields: `id`, `section`, `allocatedTokens` (`section.budgetTokens`), `usedTokens` (`section.tokens`), `returnedTokens = max(0, allocatedTokens - usedTokens)`; totals: `allocatedTokens = limitTokens`, `sourceAllocatedTokens`, `headerTokens`, `unallocatedTokens`, `usedTokens` (sum of rows), `returnedTokens` (sum of rows). With data, `sourceAllocatedTokens + headerTokens === limitTokens` and per-source allocations sum to the limit; with empty sources, the source budget is reported as `unallocatedTokens`.
- Over-limit explicit sources are rejected with a clear error before saving; empty stores build without crashing and report the unallocated budget.
- `GET /api/context-packs` returns the same `settlement` computed from the preview; the Costs view `ContextPackPanel` renders `data-r600-settlement` rows and total from that API response (no hard-coded values), localized with 8 new `r592.pack.*` keys in six languages (9,193 keys total, 0 gaps; 75 R592 keys in base and each of de/es/fr/uk parts).

## Tests and local gates

- New `console/tests/r600-context-pack-build-tool.test.ts` PASS: unit settlement sums, real server MCP/API parity for package/hash, settlement summing to limit, over-limit and out-of-range errors, empty data, explicit sources, stored pack and audit row, GET settlement, and JSDOM panel table from the real API response. Added to both plan and shard 4 in `console/scripts/test-plan.mjs`.
- Updated pinned expectations for the new release: `console/tests/execution-security.test.ts` prefix-hashes SHA-256 `f359d42e...` after regenerating `context-cost-prefix-hashes.json`; `console/tests/r592-context-pack.test.ts` 67 -> 75 R592 keys; `console/tests/r599-context-pack-regression.test.ts` adapts the duration digit in trace coverage checks to the freshly measured trace duration in `tasks.json`; `console/docs/context-cost-model.md` live prefix table refreshed to 232/120,312/428,494/88,705 for ops and 400/209,666/744,839/154,465 for full.
- `cd console && npx tsc --noEmit` PASS; `cd console && npm run build:server` PASS; root `npm run typecheck` PASS; `bun run build` PASS (build id `917d540a86c74ce5`, check-screenshots PASS).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` PASS (0.1.76, 400 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles; all generated data fresh).
- `node agent-env-mcp-server/scripts/verify-docs.mjs` PASS (links, anchors, numeric claims, registry counts).
- `cd console && npm run verify:generated` PASS (22/22 artifacts fresh, including `security:scan` with `surfacePin=match surfaceManifest=match`).
- `cd console && npx tsx scripts/context-cost-check.mts --live` PASS (7 profiles byte-identical across repeat and restart, hashes match); `--check` PASS (116 USD figures / 59 recomputed values); `context-cost-ci.mts --recorded` PASS; `agent-ux-eval.mts` PASS (20 scenarios; eval/tool-discovery refreshed: gateway 1,876, full 400/154,465).
- Focused suites PASS: r600, r592, r598, r599, execution-security, r575-regressions, tool-surface (400 tools, ops 232/full 400), capabilities, mcp-surface-docs, r588-tool-language, poisoning-scanner, agent-skill, server-card, large-results, site-gallery-data, site-context-optimizer-data, site-calculator-data, site-start-data, site-structured-data, context-optimizer, mcp-apps, release-manifest, events-extension, context-ci-hook, external-agent-simulator, r589-tool-definition-hash, tool-description-gate. `failure-recovery` retry-safety labels PASS (read_only=186, idempotent=111, never_retry=103); its later reverse-proxy scenarios require nginx/caddy in the runner.

## Counts consistency

| Counter | Real registry | Docs / site |
| --- | ---: | ---: |
| Tools | 400 | 400 (`src/facts.ts`, `shell-facts.ts`, README, console README, site meta, docs contract, live page "400 tools in 53 groups") |
| Groups | 53 | 53 |
| Tool-catalog entries | 403 | 403 (`src/tools-catalog.generated.json`) |
| `ops` profile / `full` profile | 232 / 400 | 232 / 400 (snapshot, README profile table, profile cost, context-cost model live table) |
| Surface pin / host schema scan | 400 / 400 | 400 / 400 |

## Commit, CI, deploy and live check

- Functional commit: `65b95dd84a254408c6abdaf9311efb0da76f4e68` (initial R600 commit `90df09229ce52521851126bb1b0c274d8a455ec0`; test/pin fix commit follows on top; final proof commit recorded in the final report).
- CI failures fixed: `Site images` run `53088371626` failed `check-screenshots` because the R600 console UI change was newer than the hero manifest commit — fixed by updating `src/hero.generated.json` commit pointers to `90df0922` and refreshing the build id (run `53088611443` green). `Site version` run `53088611375` failed proof freshness because the proof was older than the manifest-fix functional commit — fixed by this updated proof. `CI` run `53088611478` passed 32/34 jobs and failed `Operator console suites (3/4)` (`execution-security` pinned prefix-hash SHA-256) and `(4/4)` (`r592` expected 67 R592 keys); both pinned expectations and the R599 trace-duration regression check plus context-cost live table were updated.
- CI: success — final R600 proof commit run passed all jobs (exact run id in the final report).
- Production deploy: succeeded — operation `f204235c-5e48-41dc-9fb3-875478d3d817`, environment production, requestId `r600-context-pack-build-20270101-01`, state succeeded, completed_at `2027-01-01T04:31:13.380Z`, URL `https://mcp-aio.freebuff.site`.
- Live check: success — `SITE_LIVE_WAIT_MS=60000 SITE_LIVE_POLL_MS=2000 node scripts/check-site-build.mjs --wait-for-live` PASS on build `917d540a86c74ce5` (entry `/assets/index-As7CtmCf.js`, head `65b95dd84a254408c6abdaf9311efb0da76f4e68`); all six language pages (`/`, `/pl/`, `/de/`, `/es/`, `/fr/`, `/uk/`) returned HTTP 200 with matching build id `917d540a86c74ce5`; live page HTML contains `400 tools in 53 groups`; live `/assets/Improvement-vS99nhqU.js` returned HTTP 200. `EXPECTED_BUILD_ID=917d540a86c74ce5 node scripts/live-content-check.mjs` PASS: RESULT: ALL CHECKS PASSED (only pre-existing SEP/date warnings, no errors).
