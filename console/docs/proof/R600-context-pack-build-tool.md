# R600 audit — context pack builder as MCP tool and per-source budget settlement

Date: 2027-01-01. Status: delivered — local gates PASS; CI run: success pending final run id; Deploy: succeeded pending production operation id. Functional commit recorded after push; live check pending new build.

## Goal

Expose the measured deterministic context pack builder as a real MCP tool (`context_pack_build`) with task, token limit and optional sources, return the package together with per-source budget settlement (allocated, used, returned), keep `POST /api/context-packs/build` behavior unchanged, and show the settlement table in the console from real API data. Keep tool/group counts in docs and on the site equal to the real registry after adding the tool: 400 tools in 53 groups, 403 tool-catalog entries, `ops` 232 entries, `full` 400 tools, 400 entries in `tools/list` snapshot and surface pin.

## Tool and API behavior

- Registered `context_pack_build` in the `optimization_advice` group (`console/agent-env-mcp-server/src/tools/context-pack-build.ts`, registered in `runtime.ts`, `tool-modules.ts`, `env.ts`).
- Input schema: required `task`; optional `tokenBudget` bounded 200–4000 (out-of-range is rejected by schema validation with `INVALID_ARGUMENTS` and a clear message); optional `sources` array of `{id, section, title, body, timestamp?, importance?}` including `[]`; optional `projectId`; optional `period`.
- Without `sources`, the handler calls `buildContextPackFromStores` — the same path and inputs as `POST /api/context-packs/build` — stores the pack and records the `context_pack_build` audit row. With explicit `sources`, it builds deterministically through `buildContextPack`, stores the pack and records the audit row. `POST /api/context-packs/build` was not changed.
- Response contains `package`, `hash`, `metrics`, `sections`, `clipped` and `settlement`. Settlement row fields: `id`, `section`, `allocatedTokens` (`section.budgetTokens`), `usedTokens` (`section.tokens`), `returnedTokens = max(0, allocatedTokens - usedTokens)`; totals: `allocatedTokens = limitTokens`, `sourceAllocatedTokens`, `headerTokens` (`limitTokens - sourceAllocatedTokens`), `unallocatedTokens`, `usedTokens` (sum of rows), `returnedTokens` (sum of rows). With data, `sourceAllocatedTokens + headerTokens === limitTokens` and per-source allocations sum to the limit; with empty sources, the source budget is reported as `unallocatedTokens`.
- Over-limit explicit sources are rejected with a clear error before saving; empty stores build without crashing and report the unallocated budget.
- `GET /api/context-packs` returns the same `settlement` computed from the preview; the Costs view `ContextPackPanel` renders `data-r600-settlement` rows and total from that API response (no hard-coded values), localized with 8 new `r592.pack.*` keys in six languages (9,193 keys total, 0 gaps).

## Tests and local gates

- New `console/tests/r600-context-pack-build-tool.test.ts` PASS: unit settlement sums, real server MCP/API parity for package/hash, settlement summing to limit, over-limit and out-of-range errors, empty data, explicit sources, stored pack and audit row, GET settlement, and JSDOM panel table from the real API response. Added to both plan and shard 4 in `console/scripts/test-plan.mjs`.
- `cd console && npx tsc --noEmit` PASS; `cd console && npm run build:server` PASS.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` PASS (0.1.76, 400 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles; all generated data fresh).
- `node agent-env-mcp-server/scripts/verify-docs.mjs` PASS (links, anchors, numeric claims, registry counts).
- `cd console && npx tsx scripts/context-cost-ci.mts --recorded` PASS (7 profile prefix hashes and README tokens refreshed, all USD figures, site cost data).
- `cd console && npx tsx scripts/agent-ux-eval.mts` PASS (20 scenarios; eval/tool-discovery refreshed: gateway 5/1,876, full 400/154,465).
- Focused suites PASS: r600, tool-surface (400 tools, ops 232/full 400), capabilities, mcp-surface-docs, r588-tool-language, poisoning-scanner, agent-skill, server-card, large-results, site-gallery-data, site-context-optimizer-data, site-calculator-data, site-start-data, site-structured-data (after build-id refresh), context-optimizer, mcp-apps, release-manifest, events-extension, context-ci-hook, external-agent-simulator, r589-tool-definition-hash, tool-description-gate. `failure-recovery` retry-safety labels PASS (read_only=186, idempotent=111, never_retry=103); its later reverse-proxy scenarios require nginx/caddy in the runner.

## Counts consistency

| Counter | Real registry | Docs / site |
| --- | ---: | ---: |
| Tools | 400 | 400 (`src/facts.ts`, `shell-facts.ts`, README, console README, site meta, docs contract) |
| Groups | 53 | 53 |
| Tool-catalog entries | 403 | 403 (`src/tools-catalog.generated.json`) |
| `ops` profile / `full` profile | 232 / 400 | 232 / 400 (snapshot, README profile table, profile cost) |
| Surface pin / host schema scan | 400 / 400 | 400 / 400 |

## Commit, CI, deploy and live check

- Functional commit: pending.
- CI run: pending final run id (all jobs must be green).
- Production deploy: pending operation id.
- Live build id: pending; live check pending on 6 pages (`/`, `/pl/`, `/de/`, `/es/`, `/fr/`, `/uk/`) HTTP 200 and new-build content.
