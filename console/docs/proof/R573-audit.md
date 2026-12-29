# R573 proof: server-core below 7,000 lines, deterministic latency gate, modulepreload/localized-meta site checks and proof freshness CI job

Date: 2026-12-29. Base commit: `b921f8f3` (R572 proof). Version unchanged: `0.1.75` (no release/publish).

## R573-001: SLA/retention/osiris helper modules below 7,000 lines

`console/server-core.ts` drops from 9,058 to **6,864 lines**. Three new factory
modules take typed `R569Deps` (no loose `any`):

- `console/src/server/sla-metrics-helpers.ts` (316 lines):
  `createSlaMetricsHelpers(deps)` with `readSlaMetricsChainState`,
  `safeExportUnlink`, `pruneSlaExportFiles`, `exportSlaMetricsAudit`; deps
  include typed `stores`, `slaDelivery`, export/chain paths, max history bytes
  and `loadSlaMetricsExport`.
- `console/src/server/retention-helpers.ts` (1,749 lines):
  `createRetentionHelpers(deps)` with retention policy preview, time bounds,
  archive/retention health, stall-alert prune, quiet/maintenance/template
  normalization, schedule validation/config/view, alarm state/fingerprint/
  delivery/audit, schedule sync and prune status/readRetentionStatus;
  `RetentionRuntimeState` shares timer/start/runtime state with core.
- `console/src/server/task-sla-helpers.ts` (267 lines):
  `createTaskSlaHelpers(deps)` with `syncOsirisTasks`,
  `evaluateTaskSlaWatchUnlocked`, `evaluateTaskSlaWatch`; deps typed with
  stores, slaDelivery, surface pin, task OTel, SLA digest/effectiveness/stall
  emit callbacks.

`tests/r571-module-boundaries.test.ts` covers all eight helper modules, typed
`R569Deps` fields, no imports back to `server-core.ts`/`server.ts`, no route
imports, no `@ts-nocheck`, no loose `any`, `server-core.ts` < 7,000 lines and
the 43 dynamic route imports. Full `tests/self-improvement.test.ts` passes
(server helper exclusions updated). Server build metafile: `server.mjs` 3,924 B,
eager **20,256 B** (< 2.2 MB).

## R573-002: deterministic environmentP95Ms gate

`console/scripts/tool-group-latency.mts` adds:

- untimed warmup calls (`--warmup`, default 1; gate uses 2) before timed
  samples for groups and read-only tools;
- `--samples=25` and `--readonly-samples=5` in the gate command;
- `scripts/tool-group-latency-spike.mts` `shouldRetrySingleSpike(samples, limit)`:
  retry is allowed only with at least five samples, a single isolated maximum
  above the limit, all other samples within the limit, and max > max(2*median,
  25 ms). At most one retry (`--spike-retry=1`), logged as
  `TOOL_GROUP_LATENCY_RETRY group=... originalMaxMs=... retryMs=... limitMs=...`;
  a retry only replaces the single spike if smaller. No limit was raised.
- New `tests/r573-latency-stability.test.ts` covers one-spike retry, no retry
  within limit, two spikes, all-slow samples, fewer than 5 samples and the gate
  command flags; plan is 154 commands.

Gate determinism result: **three consecutive gate runs succeeded** on code commit
`5845a692`: push run `52617985549` (`environmentP95Ms=61.82`), workflow_dispatch
run `52619165892` (`environmentP95Ms=67.17`) and workflow_dispatch run
`52620273578` (`environmentP95Ms=52.93`). All three passed 8/8 thresholds with
zero failures and 25 samples/group, warmup=2, spike-retry=1, readonly=5. The
data-derived environment limit in the 10-run window was 305 ms (the window
now includes R572's 201.39 ms observation); no limit constant was hand-edited
and the actual values stayed far below it. Spike retry lines appeared only for
non-gated groups (`workflows`, `gateway`, `optimization_journal`, `mcp_apps`,
`prompts`), never for `environment`.

## R573-003: modulepreload and localized meta checks

`scripts/check-site-build.mjs` `checkLanguagePages` now also:

- requires every `<link rel="modulepreload">` on each of the six language pages
  to have a `.js` href and fetch HTTP 200 with a JavaScript content type
  (`text/javascript` or equivalent) and non-empty body (deduplicated cache);
- reads `<title>` and `<meta name="description">` on every page; English is
  the baseline; for pl/de/es/fr/uk the title/description must differ from
  English, contain no English marker phrase (`the most complete working
  environment for an mcp agent`, `one mcp server with`, `console routes`,
  `translation keys`, `tools in 53 groups`) and be non-ASCII localized.

`tests/r571-site-check.test.ts` mock server now serves localized titles/
descriptions, two modulepreload JS files and the preload font; it proves PASS
and rejects wrong font content-type, missing latin-ext CSS, missing preload,
bad modulepreload content-type and English leftover in PL title.

## R573-004: Proof freshness and live build CI job

`console/scripts/check-proof-freshness.mjs` compares the newest `R*-*.md` proof
in `console/docs/proof/` with the newest functional commit across `console/src`,
`console/server*.ts`, `console/agent-env-mcp-server`, `console/scripts`,
`scripts`, `src`, workflows and Dockerfiles: the proof commit must be at/after
the functional commit (ancestor-aware), mention its short hash, and use its
round prefix when the functional commit subject names `(RNNN)`.

`.github/workflows/site-version.yml` adds job `proof-and-live` (**Proof
freshness and live build**, `needs: deploy`, `if: always()`): full-history
checkout, `node console/scripts/check-proof-freshness.mjs`, then live build
check (`check-site-build.mjs` strict when deploy succeeded, `--allow-stale`
without deploy credential). `workflow-lint.mjs` checks this job.
`tests/r573-proof-freshness.test.ts` builds a temp git repo and proves stale
proof fails and matching `R2` proof passes.

## Gates and tests

- Local: `npx tsc --noEmit` (0), root `typecheck` (0), full `npm test` plan
  **154/154** commands PASS, `i18n:gate` (OK), `security:scan` (high=0,
  surfacePin=match, manifest=match), `check:facts`, `verify:docs`,
  `verify:generated` (22/22 fresh), `context-cost-check --check` (116 USD
  figures), root build, `check:screenshots` (PASS), `build:server`,
  `r571-osiris-browser.mjs` PASS in six languages, workflow lint and checkout
  timeout simulation PASS.
- Budgets: `call-health` 139,270 B <= 139,799 B; `reflections` 144,823 B <=
  150,363 B. Eager graph: `server.mjs` 3,924 B + static imports = **20,256 B**
  (< 2.2 MB). Version stays `0.1.75`; no publish, tag or version bump needed.

## Commits

- `5845a692` feat(R573): SLA/retention/osiris helper modules with typed
  `R569Deps` (server-core 6,864 lines), deterministic latency gate warmup and
  single-spike retry, modulepreload/localized-meta site checks, proof freshness
  job and script, tests, CHANGELOG, docs, site copy in six languages and build
  id refresh.
- `c9b41b2d` docs(R573): record gate three-run stability, CI, proof freshness job, deploy and live checks.

## CI and deploy

- Final code commit `5845a6922728169dc2bf9fdd82cf9da09d962518`.
- CI run `52617985684`: **success, 34/34 jobs green** (includes `Console audit
  integration`, `Workflow lint`, `Real Chromium`, `Console container image`).
- Startup/memory gate: push `52617985549`, dispatch `52619165892`, dispatch
  `52620273578` — all **success** (three consecutive runs).
- Site version `52617985572`: Deploy production site, **Proof freshness and
  live build** and Page against the repository all success; Lighthouse
  `52617985578`, Distribution `52620273549`, Site images `52617985508` success.
- Freebuff Sites production deploy: operating request
  `r573-production-20261229-01`, operation `53858c56-e451-480b-af02-86a04a3434b2`,
  state **succeeded**, created `2026-12-29T21:32:19.151Z`, completed
  `2026-12-29T21:32:24.087Z`, `replaceChat` `cd509e79-23b1-47eb-bbe6-60baf55afb75`.
- Live verification against https://mcp-aio.freebuff.site:
  - `check-site-build.mjs`: PASS, live build id `25127cdc60111527` equals main
    source build id, live entry asset `/assets/index-BKGXwhC8.js`.
  - All six `?lang=en|pl|de|es|fr|uk` pages: HTTP 200, same build id, matching
    `<html lang>`, localized `<title>` and `<meta name="description">` (no
    English leftovers), preload font `/fonts/jost-latin.woff2` 26,576 B
    `font/woff2`, and 6 `modulepreload` JavaScript links HTTP 200
    `content-type: text/javascript`.
  - Latin-ext fonts `jetbrains-mono-latin-ext.woff2` (11,624 B),
    `jost-latin-ext.woff2` (17,104 B), `source-serif-4-latin-ext.woff2`
    (100,872 B): HTTP 200 `font/woff2`; inline CSS has 3 latin-ext references,
    6 `unicode-range`, 3 `@font-face` rules with `U+100-2BA`.
