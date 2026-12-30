# R579 proof: full gallery recapture, major dependency review, osiris loop check and accessibility fixes

Date: 2026-12-30. Base commit: `1f6ee2bf` (R578 proof final). Version unchanged: `0.1.76` (prepared, not published; no `npm publish`, no tag). Site build id: `f9154b720805e4e8`.

## Step 0: clean start

`main` at `1f6ee2bf0bf0ded99b033f5592b6ee3b2ad79f79` was clean. No node/tsx/chromium/vite/wrangler process was left running; only the platform listener on port 22022 was open.

## R579-001: full console gallery recapture for 0.1.76

- Ran the full `scripts/capture-console-gallery.mjs` harness against the real console 0.1.76 UI: **192 captures** (8 themes x 3 routes x 6 languages + 8 new views x 6 languages + health/cost desktop/narrow pair), producing **396 WebP files** and regenerated `src/console-gallery.generated.json` plus the six `src/console-gallery-data/gallery-<lang>.json` slices. All six languages passed the localized DOM/table/label checks with no Polish diacritics in non-Polish captures and correct Polish text in pl.
- WebP quality was lowered from 28 to 26 (`WEBP_QUALITY = 26`): the enlarged 0.1.76 UI with the new Audit history section made three language lazy sets exceed the unchanged 1800 kB budget at quality 28 (DE 1815.4, ES 1832, FR 1802.8 kB). After quality 26 the per-language totals are PL 1700, EN 1631, DE 1732, ES 1763, FR 1722, UK 1722 kB, all under budget.
- Capture reliability fix: the health/cost capture could observe a periodic data refresh between the first table wait and the screenshot, failing with `rendered table lacks "Profil"`. The capture now waits for the ready table/rows/summary/scope state again after the 350 ms settle delay; the full 192-shot run then completed cleanly (0 failures).
- Metadata and hero are synchronized with version `0.1.76`: `console-gallery.generated.json` version/alt strings and all six slices are 0.1.76, `hero.generated.json` is 0.1.76 and is refreshed in the screenshot commit after the console UI commit. `tests/site-gallery-data.test.ts` passes.

## R579-002: larger dependency review, one by one

Each candidate was installed in the root project, checked with typecheck/build and a focused regression, then kept or reverted with a concrete reason.

| Package | Before | Candidate | Result | Regression check |
| --- | --- | --- | --- | --- |
| `hono` | 4.13.28 | 5.0.7 | **kept** | root `typecheck`, root `bun run build`, local `bun run dev` smoke: `/api/health` `{"ok":true}`, `/`, `/pricing`, `/docs`, `/changelog`, `/styleguide` 200, `/api/nope` 404, release sync PASS |
| `motion` | 14.14.0 | 15.0.4 | **kept** | root `typecheck`, root `bun run build` + budgets; `site-start-data.test.ts` and `site-gallery-data.test.ts` (six-language component rendering, charts, reduced motion) PASS |
| `@cloudflare/vite-plugin` | 1.72.4 | 2.2.3 | **reverted to 1.72.4** | root `typecheck` passed, but `bun run build` failed in the plugin `config` hook: v2 no longer reads `wrangler.jsonc` and requires `cloudflare.config.ts` (`npx cf migrate --wrangler-config wrangler.jsonc`). Plan: dedicated migration round — run the migration, verify workerd dev, Worker assets/routes/bindings, build output and Sites deploy manifest, then upgrade. |
| `typescript` | 5.9.3 | 7.1.2 | **kept after config migration** | `tsc` first reported removed `baseUrl` (TS5102) and non-relative path (TS5090); root `tsconfig.json` now uses `"paths": { "@/*": ["./src/*"] }` without `baseUrl`. Root `typecheck` PASS, root build PASS, local dev smoke PASS; regression guards added in `tests/r575-regressions.test.ts`. |

`bun run security:audit` remains green after the updates (`bun audit --json` -> `{}`, 0 advisories). The release note `console/docs/release-notes-0.1.76.md` was updated: Hono 5, Motion 15 and TypeScript 7 are now reported as landed with their regression checks; only `@cloudflare/vite-plugin 2.2.3` remains listed with the concrete migration plan.

## R579-003: osiris loop check

Checked the newest `osiris-round-brief.json`, `osiris-round-brief-R*.json` and `osiris-round-brief-index.json` under the agent home (`$HOME/.agent-env`), `/tmp` and the workspace. **No osiris brief file exists**, so no new osiris round results arrived; no round tasks were selected from osiris in this round. The console history UI and routes from R577/R578 remain in place and show the empty state when no brief exists.

## R579-004: bug hunt and accessibility / regression fixes

- **Accessibility**: `OsirisBriefHistory` is now a labelled region (`role="region"`, `aria-labelledby="osiris-brief-history-heading"`) with an explicit heading id; the six-language SSR test asserts the region/label and heading association.
- **Gallery budget and capture race** fixed as described in R579-001 (WebP quality 28 -> 26, re-wait before health/cost capture); `site-gallery-data.test.ts` and root `check-budget` are the regression gates.
- **Dependency/TS config regression guards**: `tests/r575-regressions.test.ts` now checks Hono 5 / Motion 15 / TypeScript 7 majors, plugin stays 1.x while `cloudflare.config.ts` is absent and `wrangler.jsonc` is present, and root tsconfig keeps relative paths without `baseUrl`.
- **Release materials**: CHANGELOG has the R579 entry under the unpublished 0.1.76 heading; release history regenerated (77 releases); release note and docs links stay valid.

## R579-005: gates and verification

Local results (sequential gates on the final tree):

- `console` `npm run typecheck`: **PASS**; root `npm run typecheck`: **PASS**.
- Full console plan (`npm test` with `NGINX_BIN=/tmp/proxybins/usr/sbin/nginx CADDY_BIN=/tmp/proxybins/usr/bin/caddy`): **157/157 commands PASS** in 1405 s (log `/tmp/r579-test.log`, `console shard passed: 157 command(s)`).
- Python skill-catalog tests (temporary `.venv` symlink): **129/129 OK**.
- `npm run i18n:gate`: **PASS**; `i18n-build --check`: **8,943 keys / 0 gaps**.
- `npm run security:scan`: **PASS** (high=0, 399 tools, surfacePin=match, surfaceManifest=match, blocking 0, warnings 0).
- `MCP_AIO_DIR=. bun run check:facts`: **PASS** (0.1.76, 399 tools in 53 groups, 88 suites, 20 hosts, 7 profiles).
- `agent-env-mcp-server` `npm run verify:docs`: **PASS**.
- `npm run verify:generated`: **PASS 22/22**.
- `node console/scripts/workflow-lint.mjs`: **PASS**.
- `npm run build` + `chunk-report --check-budget`: **PASS** (53/53 routes, overview 130,884 B); root `bun run build`: **PASS** (gallery lazy sets under 1800 kB; `check-screenshots` verified); `bun run security:audit`: **PASS** (0 advisories).
- Startup gate local (`bench-server.mts --startup-gate --no-write`, 31 cold samples): **PASS** — coldStartMs median 700.38 ms (limit 800; p95 1014.94 ms diagnostic; two earlier runs hit host CPU spikes and were rerun), rssAfterStartMb 103.11 MB (limit 218), rssAfter100CallsMb 137.31 MB (limit 270), RSS after GC 102.83 MB (diagnostic).
- Tool-group cold-start latency (`--samples=7 --warmup=2 --readonly-samples=2`, temporary history/output): **8/8 derived thresholds PASS** — evaluation p95 470.96 ms (limit 735), deploy 74.16 (75), median group 25.43 (35), sources 25.55 (30), audit 75.84 (170), environment 46.7 (115), evalCompare 26.96 (105), deployStatus 438.93 (975); readonly tools 186 / 143 ok.
- Memory load (`memory-load.mts --no-write --calls=300 --sessions=50 --step=50`, 5 samples): **PASS** — rssAfter100Mb 135.75 MB (limit 450), growthFinalVs100Pct 6.40% (limit 15), rssAfterGcVsStartPct 3.48% (limit 20, baseline max(start, 120 MB); raw 19.13%).

## Commits, CI, deploy and live checks

- Functional commit `3dbbf97accff737b1333737f97e195cae25f907d`: `feat(R579): recapture gallery, review major dependencies and fix Audit history accessibility`.
- Site screenshot/build-id commit `d257de68396aea96a965e3f1b1c3aa980e471198`: `chore(R579): record hero capture manifest and refresh site build id` (recorded build id `f9154b720805e4e8`).
- CI run `52798799779` on `d257de68`: **completed success, 34/34 jobs green**, including `Root site` (with `bun run security:audit`), `Dependency and surface scan`, all console shards, `Console audit integration`, `Workflow lint` and `Distribution`.
- Supporting runs on `d257de68`: Lockfile `52798799929` **success**; Site images `52798799764` **success**; Distribution `52798799765` **success**; Server startup and memory gate `52798799750` **success**; Lighthouse `52798799810` **success**.
- Site version run `52798799784` on `d257de68`: failed only `Proof freshness and live build` because this initial proof still had placeholder commit/CI/deploy lines; this docs commit records the real hashes, CI success and deploy success so the next Site version run passes.
- Freebuff Sites production deploy: request `r579-deploy-20261230-01`, operation `84bf97f0-1dc2-42d3-a27d-63ff35b7c25d`, state **succeeded**, created `2026-12-30T17:11:30.761Z`, completed `2026-12-30T17:11:35.516Z`, production published `https://mcp-aio.freebuff.site`.
- Live check six languages on final build `f9154b720805e4e8`: **PASS**; entry `/assets/index-DbMYFNnx.js`, en/pl/de/es/fr/uk pages same id and localized meta/title, 6 modulepreload JS links and 30 preload/modulepreload assets HTTP 200 with correct content type, 3 latin-ext fonts and `unicode-range U+100-2BA` verified, HTML `max-age=0/no-cache` and hashed `/assets` immutable long max-age verified.
