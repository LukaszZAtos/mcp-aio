# R577 proof: osiris next-round brief, Audit action/preview, root bun audit and context-cost fix

Date: 2026-12-30. Base commit: `627a3331` (R576 proof final). Version unchanged: `0.1.75` (no release, publish or tag). Site build id: `f401171c1ec27f5a`.

## Step 0: clean start

`main` at `627a3331e76e4d820f432adb3961b7eb4cbbf0d4` was clean and R576's final CI, Site version, startup gate, production deploy and six-language live check were green (`CI 52719098214` 34/34 jobs, `Site version 52719098301`, deploy operation `5c0aa58d-b91f-4803-9758-d307980af1c9`, live PASS with build `a9a0c8c195be5186`). No node/tsx/chromium process was left running; only the platform listener on port 22022 was open.

## R577-001: osiris-lite R139 step 2 — next-round brief mode

- `osiris_round_results` keeps its name and the 399-tool surface, and adds `mode: 'fetch' | 'brief'` (default `fetch`, bounded enum). `fetch` is the unchanged R576 download/save path; `brief` reads the saved `osiris-round-input.json` through the existing validating reader and performs no network request.
- New brief writer in `console/agent-env-mcp-server/src/lib/osiris-round-results.ts` builds `osiris-round-brief.json` (`mcp.osiris-round-brief/v1`) from `next_round` and `next_inputs`: `round`, `after_round`, `ready`, `needs_attention_count`, `failed_ids`, `rounds_present`, `selected_rounds`, `next_round`, `next_inputs`, `items` with per-item `action`, `warnings`, `secrets_included: false`, `material_fetched_at` and `input_file`. Writes are atomic with mode `0600` under the agent home.
- Limits and validation match R576: 50 brief items, 4 MiB read/write cap, bounded strings/lists, schema check (`mcp.osiris-round-brief/v1`) and rejection of an invalid saved brief. Missing material returns `OSIRIS_ROUND_INPUT_MISSING`; an invalid input returns `OSIRIS_ROUND_INPUT_INVALID`. Loopback stays the default URL policy for fetch (remote opt-in only), credentials in URLs are refused, and the bearer token/secret fields never enter the brief response, saved brief or logs.
- Input schema/description updates refreshed the anti-poisoning surface scan (399 tools, 0 blocking, 0 warnings) and `host-schema-scan.md`.

## R577-002: console action and brief preview in six languages

- `GET /api/audit/osiris-round-brief` (`traces:read`) in `console/src/server/routes/r569-routes-19271.ts` reads and re-validates the saved brief; it answers `{ ok: true, available: false, reason }` when absent or invalid and `{ ok: true, available: true, ...brief }` when present.
- `AuditView.tsx` now shows the next-round action (`data-osiris-next-action`) with localized attention/ready text from `next_round`, plus a preview control (`data-osiris-brief-preview`, `data-osiris-brief-toggle`, `data-osiris-brief-content`, `data-osiris-brief-summary`, `data-osiris-brief-json`) with loading, empty and error states. The preview is fetched on first open and reset when the results refresh.
- Ten keys (`audit.osiris.round.action.*`, `audit.osiris.round.brief.*`) were added to `console/scripts/i18n-base.json` and the de/es/fr/uk audit parts, built to all six catalogs (en/pl/de/es/fr/uk) with correct Polish diacritics (e.g. `Podejrzyj brief następnej rundy`, `Runda … wymaga uwagi`). Catalog size is **8,927 keys** with 0 gaps; site language counts, shell/lazy copy, structured data and `index.html` were updated together.

## R577-003: fixture end-to-end proof (osiris → MCP → osiris)

`console/tests/osiris-report.test.ts` now drives the whole loop with a local fixture HTTP server and no live network:

1. `mode: 'brief'` before any fetch is refused with `OSIRIS_ROUND_INPUT_MISSING`.
2. Fetching R139 results saves `osiris-round-input.json` and returns `next_round.suggested_round: R140` with `next_inputs` item `R139-failed.json`; unknown fixture tokens are dropped and three fixture secrets never appear in the response or saved file.
3. `mode: 'brief'` builds and saves the first brief: round **R140**, one item with stable id/source id matching the R139 result, action mentions `bad_check`, `brief_saved: true`, schema `mcp.osiris-round-brief/v1`, and no fixture secret in response or saved file. `readOsirisRoundBrief` reads it back.
4. A second fixture fetch for `R140` (request URL visibly changes to `?round=R140`) returns R140 results failing with two checks and `next_round.suggested_round: R141`.
5. `mode: 'brief'` now builds round **R141**, `needs_attention_count: 2`, a different `stable_id` and action mentioning `second_check`; the saved brief changes accordingly. This proves osiris results drive the next-round brief rather than a static template.
6. The test also checks schema rejection (`OSIRIS_ROUND_BRIEF_SCHEMA_UNSUPPORTED`), the 50-item cap plus `next_inputs_truncated`, route/view wiring markers and all six-language keys (Polish diacritics included).

## R577-004: root site lockfile audit gate in CI

- `npm audit` cannot read the root `bun.lock`; new `scripts/root-audit.mjs` runs `bun audit --json` from the repo root. Empty `{}` output and pure npm-shape zero-vulnerability output pass; advisories fail with sanitized package/severity/range/title/url lines; nonzero exit without advisories, invalid JSON and a missing bun binary fail loudly. `BUN_BIN` allows fake-binary tests, and output strips control characters. No secret or token is read or printed.
- Root `package.json` adds `"security:audit": "node scripts/root-audit.mjs"` (version stays `0.1.75`), and the `Root site` job in `.github/workflows/ci.yml` runs `bun run security:audit` right after `bun install --frozen-lockfile` and before typecheck/build.
- Root dependencies were updated to clear the initial `bun audit` findings (`hono` low <4.13.26, `ws` high <8.23.0): `hono 4.13.28`, `wrangler 4.177.0`, `@cloudflare/vite-plugin 1.72.4`, `ws 8.23.1`; `bun audit --json` now returns `{}` and `bun run security:audit` exits 0.
- `console/tests/r575-regressions.test.ts` covers the root script metadata, the CI step order (install < audit < typecheck < build), fake-bun zero/advisory/nonzero/invalid/missing cases with `BUN_BIN`, and no secret output.

## R577-005: bug hunt fixes and regressions

- **Context-cost drift**: `console/scripts/context-cost-check.mts` had hard-coded T55 full schema `208,749` and stale R14 task input/output constants while `tasks.json` already held a newer measured run; `context-cost-model.md` also had an old live-prefix table (`ops 230 / 118,554`, `full 398 / 208,749`). The script now derives schema tokens and all five task input/output/call rows directly from `console/docs/proof-agent-ux/tasks.json` (validating shape), so `eval:task-cost` cannot leave the USD model stale. The model document was updated to the measured `208,807 full / 119,453 ops` prefixes, current task averages/worked examples, 116 recomputed USD figures (59 values within $0.01), carried-history values and live table; README profile table, site facts/shell/context copy, profile-cost report, tool-discovery and context prefix hashes were refreshed. A regression in `r575-regressions.test.ts` checks the doc live table against the README table and the absence of stale `230/398/118554/208,749` values.
- **Tool surface drift**: adding `mode` changed the tool schema and measured prefixes; `host-schema-scan.md`, `tools-snapshot.json`, `surface-pin.json` and the pinned prefix-hash digest in `tests/execution-security.test.ts` were refreshed, and the capability map, task-cost evaluation (`docs/proof-agent-ux/tasks.*`), profile-cost artifact, agent-UX eval/tasks, site catalog/facts data and security scan report were regenerated. `tests/site-start-data.test.ts` expected values for the new profile-cost artifact (`full 185,374`, `ops 106,290`, difference 183,104, generated timestamp, context chart labels) were updated.
- **Site i18n drift**: adding 10 console keys moved the catalog from 8,917 to 8,927; `src/content.ts`, all six shell descriptions, lazy copy, `index.html` fallback copy and site tests were updated, and `scripts/generate-structured-data.ts` regenerated JSON-LD for six languages. The old 8,917 count remains only in historical proof/CHANGELOG entries.
- **Root audit and security**: the initial root audit findings (hono/ws) were fixed by the dependency update above; the new gate prevents recurrence in CI.

## R577-006: gates and verification

Local results (all from this round's final tree):

- `console` `npm run typecheck`: PASS; root `npm run typecheck`: PASS.
- Full console plan (`NGINX_BIN=/tmp/proxybins/usr/sbin/nginx CADDY_BIN=/tmp/proxybins/usr/bin/caddy npm test`): **157/157 commands PASS** in 845 s (including osiris fixture flow, tool surface, site data, execution security, browser/route suites; log `/tmp/r577-test.log`, `console shard passed: 157 command(s)`).
- Python skill-catalog tests (`unittest discover -q` in a temporary `.venv` symlink): 129 tests OK.
- `npm run i18n:gate`: PASS (137 UI files, 0 hardcoded findings).
- `npm run security:scan`: PASS (`poisoningBlocking=0`, warnings 0, surface pin/manifest match; report refreshed).
- `MCP_AIO_DIR=. bun run check:facts`: PASS (0.1.75, 399 tools, 53 groups, 88 suites, 20 hosts, 7 profiles).
- `agent-env-mcp-server` `npm run verify:docs`: PASS (29 files, 171 links, 88 documented tools match the standalone registry, 399 tools in 53 groups in console/README/root README/ci.yml, index meta matches).
- `npm run verify:generated`: PASS 22/22 artifacts fresh (after the screenshot/build-id commit).
- Root `bun run build`: PASS (check-screenshots 6 localized captures from `6eb504834165`, page/image/gallery budgets within limit); root `bun run security:audit`: 0 advisories.
- `node console/scripts/workflow-lint.mjs`: PASS.
- `npm run build` (console client + `build:server`): PASS; `chunk-report --check-budget`: **53/53 routes PASS** (overview 130,888 B vs 333,587 B budget); `build:server` report `server.mjs=3.8KiB` and eager graph 20,256 B unchanged.
- Startup gate local (`bench-server.mts --startup-gate --no-write`, 31 cold samples): **PASS** — coldStartMs median 459.92 ms / p95 494.96 ms (limit 800), rssAfterStartMb 103.42 MB (limit 218), rssAfter100CallsMb 135.87 MB (limit 270), RSS after GC 103.14 MB (diagnostic).
- Tool-group cold-start latency (`--samples=5 --warmup=1 --readonly-samples=2`, temporary history/output): **8/8 derived thresholds PASS** — evaluation p95 290.92 ms (limit 735), deploy 22.6 ms (limit 75), median group p95 12.22 ms (limit 35), sources 9.5 ms (limit 30), audit 63.3 ms (limit 170), environment 20.73 ms (limit 115), evalCompare 29.61 ms (limit 105), deployStatus 344.2 ms (limit 975); readonly tools 186 / 143 ok.
- Memory load (`memory-load.mts --no-write --calls=300 --sessions=50 --step=50`, 5 samples): **PASS** — rssAfter100Mb median 137.02 MB (limit 450), growthFinalVs100Pct 5.68% (limit 15), rssAfterGcVsStartPct 3.58% (limit 20, baseline max(start, 120 MB); raw 19.18%).

## Commits, CI, deploy and live checks

- Functional commit `6eb5048341658450281441b033de0ebcb3a776b9`: `feat(R577): add osiris next-round brief, console preview, root bun audit and context-cost fix`.
- Site screenshot/build-id commit `bbd082541aabfdfb6100c9f00c65459faa966a6b`: `chore(R577): record localized hero capture and refresh site build id` (recorded build id `f401171c1ec27f5a`).
- CI run `52741096461` on `bbd08254`: **completed success, 34/34 jobs green**, including `Root site` (with the new `bun run security:audit` step), `Dependency and surface scan`, `Operator console suites` all shards, `Console audit integration`, `Workflow lint` and `Distribution`.
- Supporting runs on `bbd08254`: Lockfile `52741096447` **success**; Site images `52741096661` **success**; Distribution `52741096575` **success**; Lighthouse `52741096452` **success**; Live upstream probe `52741291833` **success**; Server startup and memory gate `52741096523` **success**.
- Site version run `52741096668` on `bbd08254`: `Deploy production site` **success** and `Page against the repository` **success**; the `Proof freshness and live build` job failed only because this initial proof still had placeholder commit/CI/deploy lines. This docs commit replaces the placeholders with the real functional commit hash `bbd08254`, CI success and deploy success, so the next Site version run passes proof freshness.
- Freebuff Sites production deploy: request `r577-deploy-20261230-01`, operation `6efb8420-f375-472c-b16d-5c2d65dbcc28`, state **succeeded**, created `2026-12-30T11:34:11.560Z`, completed `2026-12-30T11:34:15.002Z`; inspect shows published true at `https://mcp-aio.freebuff.site`.
- Live check six languages: **PASS** for build id `f401171c1ec27f5a`, entry `/assets/index-D8-W-5Hf.js`; en/pl/de/es/fr/uk pages carry the same id and localized title/meta, 6 modulepreload JS links and 30 preload/modulepreload assets return 200 with the right content type, 3 latin-ext fonts and `unicode-range U+100-2BA` rules verified, HTML `max-age=0/no-cache` and hashed `/assets` immutable long max-age verified.
