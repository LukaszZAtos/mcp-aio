# R578 proof: brief history with comparison, Audit SSR history, 0.1.76 release materials and safe root updates

Date: 2026-12-30. Base commit: `2d1ef541` (R577 proof final). Version: **0.1.76** release materials prepared, **not published** (no `npm publish`, no tag). Site build id: `3f8ed03c221bb356`.

## Step 0: clean start

`main` at `2d1ef5417850a853cfdb658bce068dc0635e8205` (`docs(R577): record CI 52741096461, production deploy and six-language live check`) was clean. No node/tsx/chromium/vite/wrangler process was left running; only the platform listener on port 22022 was open. R577 final CI `52744636798` was 34/34 success and Site version `52744636791` success.

## R578-001: next-round brief history, index and comparison

- `console/agent-env-mcp-server/src/lib/osiris-round-results.ts` now saves every `brief` run as:
  - `osiris-round-brief.json` (latest, backwards compatible),
  - `osiris-round-brief-R<round>.json` (versioned file, e.g. `osiris-round-brief-R141.json`),
  - `osiris-round-brief-index.json` (`mcp.osiris-round-brief-index/v1`), newest-first entries with round, after_round, file, generated_at, ready, attention count, item count and comparison.
- Each brief has `comparison` against the previous saved round: `previous_round`, `previous_file`, `added`, `removed`, `changed` (`changed_fields`, `before`, `after`) and `unchanged_count`, keyed by stable/source/file id. First save has `previous_round: null` and lists all items as added; same-round re-save replaces its entry and compares against the previous distinct round.
- Limits and validation stay at R576/R577 levels: 50 items, 4 MiB read/write cap, bounded strings/lists, schema checks for brief and index (`OSIRIS_ROUND_BRIEF_SCHEMA_UNSUPPORTED`, `OSIRIS_ROUND_BRIEF_INDEX_SCHEMA_UNSUPPORTED`), loopback default and remote opt-in only for fetch, no token or secret in responses, briefs, index or logs. History rotates to the newest **20** files (`OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES = 20`); old numbered files are removed and index entries are capped at 20. All files are written atomically with mode `0600`.

## R578-002: Audit history view in six languages with SSR tests

- New route `GET /api/audit/osiris-round-brief-history` (`traces:read`) reads and re-validates the saved index; it returns `{ ok: true, available: false, reason }` when absent/invalid or `{ ok: true, available: true, ...index }`.
- New pure component `console/src/components/OsirisBriefHistory.tsx` (used by `AuditView.tsx`) renders the saved brief list with round summaries and added/removed/changed counts for every entry, plus the latest round comparison details (new items, disappeared items, changed fields, unchanged count) and loading/empty/error states. Data hooks: `data-osiris-brief-history`, `data-osiris-brief-history-row`, `data-osiris-brief-diff-added/removed/changed`, `data-osiris-brief-comparison-added/removed/changed`.
- 16 new keys under `audit.osiris.round.history.*` were added to `console/scripts/i18n-base.json` and the de/es/fr/uk audit parts. All six catalogs (en/pl/de/es/fr/uk) have **8,943 keys** with 0 gaps and correct Polish diacritics (`Historia briefów rund`, `Porównanie z rundą`, `Zmienione`, `Usunięte`, `Pola`). Site language counts/shell/lazy/structured data/index fallback were updated together.
- `console/tests/osiris-report.test.ts` now covers: versioned files and index on R140/R141 fixture flow, added/removed comparison across rounds, changed+unchanged direct comparison, rotation over 25 rounds (newest 20 kept, R1 removed, R6 kept), secret absence in all history files, schema rejection, route/view wiring and **SSR tests** using `renderToStaticMarkup` of `OsirisBriefHistory` in pl/en/de/es/fr/uk (plus empty and error states).

## R578-003: root dependency review and safe updates

`bun outdated` at the start showed updateable and major-skipped packages. Updated safe compatible versions in root `package.json`/`bun.lock`:

| Package | Before | After | Type |
| --- | --- | --- | --- |
| `lucide-react` | 1.72.0 | 1.97.0 | minor |
| `motion` | 14.13.0 | 14.14.0 | minor |
| `@cloudflare/workers-types` | 5.20261112.1 | 5.20261227.1 | patch/date |
| `@types/react` | 19.3.0 | 19.3.4 | patch |
| `@vitejs/plugin-react` | 6.3.0 | 6.4.0 | minor |
| `vite` | 8.3.8 | 8.4.6 | minor |

Left with risk notes in `console/docs/release-notes-0.1.76.md`: `hono` 4.13.28 -> 5.0.7 (major Worker API change; current 4.13.28 has 0 advisories), `motion` 14.14.0 -> 15.0.4 (major animation API), `@cloudflare/vite-plugin` 1.72.4 -> 2.2.3 (major Workers build plugin integration), `typescript` 5.9.3 -> 7.1.2 (major compiler). `bun run security:audit` (`bun audit --json`) remains green: `{}` / 0 advisories. Root `Root site` CI still runs install -> audit -> typecheck -> build.

## R578-004: release materials 0.1.76 (prepared, not published)

- Bumped version to `0.1.76` in root and console `package.json`, `console/package-lock.json`, README version badge, runtime fallback versions (`config.ts`, `net-inspect.ts`, `private-repo-auth.ts`, `mcp-apps/views.ts`, continuous-improvement store/tool), site product/facts/shell/MCP-apps data, and current docs claims. `console/CHANGELOG.md` now has `## 0.1.76 - 2026-12-30` with the R578 entry and the previously unreleased R575-R577 entries; no `## x.y.z` tag or publishing was done.
- Added `console/docs/release-notes-0.1.76.md` with highlights, safe dependency table, larger-jump risk notes and upgrade notes, linked from `console/docs/README.md`.
- Regenerated release history from CHANGELOG (77 releases, latest 0.1.76), site facts/release/catalog data, structured data (8,943 keys), tool snapshot, surface pin, capability map, host schema scan, profile cost, eval/task-cost, context-cost model/hashes and build id. Gallery manifest metadata/alt version and hero manifest version were aligned to 0.1.76; final hero recapture commit updates the capture pixels/manifest commit.

## R578-005: bug hunt fixes and regressions

- **Version-drift test failures fixed**: escaped version patterns and drift expectations in `site-start-data.test.ts` and release-history expectations in `site-context-optimizer-data.test.ts` were updated for 0.1.76; profile-cost timestamp test no longer pins one literal timestamp (checks ISO format and consistency between reports); `execution-security.test.ts` prefix-hash digest updated for the versioned hash file; `host-schema-scan`, surface pin and context-cost constants regenerated for 0.1.76.
- **Context-cost drift fixed**: rerunning `eval:task-cost` changed measured task output tokens slightly; `context-cost-model.md` and recomputed USD figures were updated (116 figures / 59 values), and `context-cost-ci --recorded` passes.
- **Proof version claims for generators**: current version claims in the five proof files read by `speed-data.mjs` and `round40-data.mjs` (r417b, r448, r455, r453, r451) were aligned to 0.1.76 so the site data generators stay green.
- **History/SSR regressions**: added in `osiris-report.test.ts` as described in R578-001/002, including rotation and no-secret checks.
- **Vite 8.4 modulepreload regression fixed**: the safe `vite 8.4.6` update changed Rolldown chunking so the client entry had no static imports and Vite stopped emitting `modulepreload` links; `check-site-build` failed live. Root `vite.config.ts` now pins React/motion/icon packages into a client `vendor` chunk, restoring 6 modulepreload links and keeping budgets green. A first broad `node_modules` split also pulled Hono into a separate Worker chunk and the Sites upload failed with `missing_module`; the group was narrowed to client packages so `dist/retro_terminal/index.js` stays single-file. `tests/r571-site-check.test.ts` and the live check verify the repaired build.

## R578-006: gates and verification

Local results (sequential gates on the final tree):

- `console` `npm run typecheck`: **PASS**; root `npm run typecheck`: **PASS**.
- Full console plan (`npm test` with `NGINX_BIN=/tmp/proxybins/usr/sbin/nginx CADDY_BIN=/tmp/proxybins/usr/bin/caddy`): **157/157 commands PASS** in 1100 s (log `/tmp/r578-test.log`, `console shard passed: 157 command(s)`).
- Python skill-catalog tests (temporary `.venv` symlink): **129/129 OK**.
- `npm run i18n:gate`: **PASS** (138 UI files, 0 hardcoded findings); `i18n-build --check`: **8,943 keys / 0 gaps**.
- `npm run security:scan`: **PASS** (high=0, 400 tools, surfacePin=match, surfaceManifest=match, blocking 0, warnings 0).
- `MCP_AIO_DIR=. bun run check:facts`: **PASS** (0.1.76, 400 tools in 53 groups, 88 suites, 20 hosts, 7 profiles).
- `agent-env-mcp-server` `npm run verify:docs`: **PASS** (29 files, links/claims/registry checks; 400 tools in 53 groups in console/README, root README, ci.yml and index meta).
- `npm run verify:generated`: **PASS 22/22** artifacts fresh after artifact refresh (screenshots/build id updated in screenshot commit).
- `node console/scripts/workflow-lint.mjs`: **PASS** (2 bounded checkout jobs, retry/backoff contract, workflow-lint, console-integration, checkout@v7).
- `npm run build` (client + `build:server`): **PASS**; `chunk-report --check-budget`: **53/53 routes PASS** (overview 130,892 B vs 333,587 B budget); `build:server`: `server.mjs=3.8KiB`, eager graph 20,256 B unchanged. Root `bun run build`: **PASS** (budgets within budget; `check-screenshots` verified), root `bun run security:audit`: **0 advisories**.
- Startup gate local (`bench-server.mts --startup-gate --no-write`, 31 cold samples; rerun after a host-load spike): **PASS** — coldStartMs median 636.24 ms (limit 800; p95 826.93 ms diagnostic), rssAfterStartMb 103.16 MB (limit 218), rssAfter100CallsMb 135.73 MB (limit 270), RSS after GC 103.03 MB (diagnostic).
- Tool-group cold-start latency (`--samples=7 --warmup=2 --readonly-samples=2`, temporary history/output): **8/8 derived thresholds PASS** — evaluation p95 696.48 ms (limit 735), deploy 35.58 (75), median group 27.62 (35), sources 16.84 (30), audit 101.12 (170), environment 33.51 (115), evalCompare 48.27 (105), deployStatus 313.92 (975); readonly tools 186 / 143 ok.
- Memory load (`memory-load.mts --no-write --calls=300 --sessions=50 --step=50`, 5 samples): **PASS** — rssAfter100Mb 135.92 MB (limit 450), growthFinalVs100Pct 8.34% (limit 15), rssAfterGcVsStartPct 3.58% (limit 20, baseline max(start, 120 MB); raw 19.74%).

## Commits, CI, deploy and live checks

- Functional commit `ab80674223c388fe3a09d875f9d361de9ae13503`: `feat(R578): add brief history with comparison, Audit SSR view and 0.1.76 release materials`.
- Site screenshot/build-id commit `30ba3b8eca598c970e53416036de6485f2e5a300`: `chore(R578): recapture hero captures for 0.1.76 and refresh site build id` (intermediate build id `4599a440d44c92c9`).
- Fix commits: `ddab8cfd4867a627c4a88056c91640d0c1086b44` (`fix(R578): restore modulepreload links after Vite 8.4 chunking change`) and final HEAD `de2bfc884ee93ef452f314619c3fc69bbfea78ac` (`fix(R578): keep vendor split in client only so the Worker stays single-file`); final recorded build id `3f8ed03c221bb356`.
- CI run `52771305495` on `de2bfc88`: **completed success, 34/34 jobs green**, including `Root site` (with `bun run security:audit`), `Dependency and surface scan`, all console shards, `Console audit integration`, `Workflow lint` and `Distribution`. Supporting runs on `de2bfc88`: Site images `52771305425` **success**, Distribution `52771305418` **success**, Lighthouse `52771305575` **success**.
- Site version / proof-freshness runs: run `52771305540` on `de2bfc88` started before deploy `03` finished and failed only `Proof freshness and live build` (proof placeholders) and `Page against the repository` (it checked the old live build still missing modulepreload links, completed `14:37:28.3Z` just after deploy `03` at `14:37:28.0Z`). After the docs proof update, run `52773416033` on `45edeff6`: **success** (`Deploy production site`, `Page against the repository` and `Proof freshness and live build` all green).
- Freebuff Sites production deploys:
  - `r578-deploy-20261230-01`, operation `ebf4ad85-dbaf-4941-a370-26496fbd32a4`, state **succeeded** (first build `4599...`); live check failed because Vite 8.4 removed modulepreload links.
  - `r578-deploy-20261230-02`, operation `7ff25add-4022-44b0-8205-2a45345c9788`, state **failed** (`cloudflare_rejected`, Worker `missing_module`) after the broad vendor split; fixed in `de2bfc88`.
  - `r578-deploy-20261230-03`, operation `736f14f8-075d-4af6-9e9c-fc4497d9f6de`, state **succeeded**, created `2026-12-30T14:37:23.052Z`, completed `2026-12-30T14:37:28.020Z`, production published `https://mcp-aio.freebuff.site`.
- Live check six languages on final build `3f8ed03c221bb356`: **PASS**; entry `/assets/index-CjmB3WMR.js`, en/pl/de/es/fr/uk pages same id and localized meta/title, 6 modulepreload JS links and 30 preload/modulepreload assets HTTP 200 with correct content type, 3 latin-ext fonts and `unicode-range U+100-2BA` verified, HTML `max-age=0/no-cache` and hashed `/assets` immutable long max-age verified.
