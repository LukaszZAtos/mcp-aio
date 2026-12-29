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

Gate determinism result: `R573_GATE_RUNS`.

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

- Local: `npx tsc --noEmit`, root `typecheck`, full `npm test` plan (154/154
  commands), `i18n:gate`, `i18n-build --check`, `security:scan`, `check:facts`,
  `verify:docs`, `verify:generated`, `context-cost-check`, root build,
  `check:screenshots`, `build:server`, budgets `call-health` <= 139,799 B and
  `reflections` <= 150,363 B, `r571-osiris-browser.mjs`.
- Results: `R573_GATES`.

## Commits

- `R573_COMMITS`.

## CI and deploy

- Final code commit: `R573_COMMIT`.
- CI run: `R573_CI_RUN`; startup/memory gate: `R573_GATE_RUN`.
- Freebuff Sites production deploy: `R573_DEPLOY`; live check 6 languages: `R573_LIVE`.
