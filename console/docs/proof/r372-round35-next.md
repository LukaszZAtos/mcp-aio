# R372 — next round-35 task (ListState coverage)

**Task number:** **T119** (research row T119 / R366; requested delivery number R372).

**Date:** 2026-12-20
**Repo:** `LukaszZAtos/mcp-aio`, `main`
**Task shipped:** **T119** (research row `T119 / R366`; delivered as R372 per this request) — `ListState` coverage on the remaining panels.
**Why this task:** T119 is the highest-rated round-35 task not shipped yet; T118 was shipped in R367, and T119 closes the visible empty/error state gap (42/51 views used `ListState`).

## 1. R367 CI result (`eed6df1e`)

Queried check-runs for `eed6df1e` through the GitHub API on 2026-12-20. There are 27 check-runs:

- **CI run `50594802683` is green:** Node 20/22/24, Operator console, Console container image, Console widths, Root site, Documentation claims, Context cost claims, Context cost live measurement, Official client interoperability, Packed tarball, Dependent and surface scan, Server start-up and memory gate, Server memory load, Agent UX evaluation, Real Chromium, Real Docker, MCP Registry entry, npm tarball, Scores against the budget, Identity and sweep preflight and other jobs all succeeded.
- **Two unrelated failures, left alone:** `Page against the repository` and `Deploy production site` failed in the Site version run `50594802579`. They belong to the production site workflow, not R367. No R367-related failure occurred.

## 2. What was done

Migrated the five unmigrated panels to the shared `ListState` component:

- `console/src/views/AgentPanelView.tsx` — load/action errors and empty token, budget, OOB approval, active task, stream, event subscription, event delivery and trace error lists use `ListState` with a Refresh action. Errors pass through `safeErrorMessage`.
- `console/src/views/LearningView.tsx` — live read error, transition and failure empty blocks and the overall empty report use `ListState`; the action starts the existing usage-learning read again.
- `console/src/views/McpAppsPreviewView.tsx` — load/action errors and the empty OOB approval list use `ListState` with a Refresh action. Errors pass through `safeErrorMessage`.
- `console/src/views/OverviewView.tsx` — route error and empty tool group, recent run and recent reflection lists use `ListState` with a Refresh action. The loading skeleton stays `RouteStates`.
- `console/src/views/QualityView.tsx` — chart, measurement table and tuning table fall back to `ListState` empty states with a Refresh action. The data is static; no fetch path changed.

The four R352 intentional local-section exceptions stay unchanged:

- `ConsentsView.tsx`
- `DeliveriesView.tsx`
- `DiscoveryView.tsx`
- `FeedbackView.tsx`

Each keeps its local `role="status"` section, `role="alert"` section and retry action.

**Coverage:** **47/51** view files now import and use `ListState`; only the four documented local-section exceptions remain without it.

**Guard/test:** extended the existing `console/tests/console-views.test.ts` suite with a static inventory check (51 views, at least 47 with `ListState`, exact four documented exceptions, each exception keeps status/alert/retry, `ListState` maps error to `alert` with one action and empty to `status` with one action). No new suite file, so the total stays **88**.

**Research entry:** added `console/docs/research/r372-liststate.md`.

**Unchanged:** version `0.1.73`, tool names and count `382/52`, thresholds, prefix hashes, workflow files, gates and all 88 suites. No new UI strings or locale keys; no route, deep-link or data-fetching behavior changed. `console/.venv-interop/` and `console/p3/` were left untouched.

## 3. Gates and test evidence

Final gate results (filled after the full gate run):

- `cd console && npm run lint` — PASS (`tsc --noEmit`, exit 0)
- `cd console && npm run build` — PASS (client Vite build + server bundle, exit 0)
- `cd console && npm run i18n:gate` — PASS (`112 UI files + server files, 101 allowlisted texts, 4 allowlisted paths`)
- `cd console && npm run verify:generated` — PASS (`6/6 artifacts fresh`)
- `cd console && npm run security:scan` — PASS (`high=0 medium=104 files=365 packages=394 ... surfacePin=match surfaceManifest=match`)
- `npm run check:facts` — PASS (`0.1.73`, `382` tools in `52` groups, `88` test suites, `7` profiles)
- `cd agent-env-mcp-server && npm run verify:docs` — PASS after the proof file exists (`29 files`, links/claims/reference/console/meta checks OK)
- Targeted affected suites — PASS: `usage-learning-view.test.ts`, `console-find.test.ts`, `console-views.test.ts`, `tool-search-quality.test.ts`, `overview-recovery.test.ts`, `agent-ux-scenario.test.ts`
- `cd console && npm test` — PASS, exit 0 (`NPMTEST_RC=0`); all 88 suites passed, including the new ListState coverage guard in `console-views.test.ts`. The first run failed on the now-unused locale key `nie-udalo-sie-pobrac-stanu-86ja6t`; the Overview error message keeps that localized title and the rerun passed.
- Memory load gate (`npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json`) — PASS, exit 0; `rssAfter100Mb=133.07MB` (limit 450), `growthFinalVs100Pct=3.55%` (limit 15), `rssAfterGcVsStartPct=15.51%` (limit 20), 5 samples.
- Startup gate (`npx tsx scripts/bench-server.mts --startup-gate --no-write --json` after `npm run build:server`) — PASS, exit 0; `coldStartMs=308.16` (limit 675/3000), `rssAfterStartMb=102.95MB` (limit 218/450), `rssAfter100CallsMb=131.09MB` (limit 270/700), all checks `ok:true`.
- `git diff --check` — PASS

## 4. Proposal / left open

No owner-decision task was encountered, so no owner-decision item was skipped or left as a proposal. The two unrelated Site version failures from `eed6df1e` stay outside this change.

## 5. Final CI after push

Commit **`a589b781`** ("Move remaining console panels to the shared ListState (R372)") was pushed to `main` after rebasing onto `fc540a19`.

CI started automatically (`ci.yml`, run `50598328435`); no manual dispatch was needed. Check-runs for `a589b781` were queried after all 27 completed:

- **25 succeeded.** This includes `Operator console`, `Root site`, `Console widths`, `Console container image`, `Node 20/22/24`, `Server start-up and memory gate`, `Server memory load`, `Real Chromium`, `Real Docker`, `Agent UX evaluation`, `Context cost claims`, `Context cost live measurement`, `Documentation claims`, `Dependency and surface scan`, `Packed tarball`, `npm tarball`, `MCP Registry entry`, `Scores against the budget` and all other CI jobs.
- **2 failed, both unrelated to R372:** `Page against the repository` and `Deploy production site` failed in the Site version run `50598328482`. These are the same two site-workflow failures seen on `eed6df1e`; they were left alone.
- **No R372-related failure.** The proof file is updated in a follow-up docs commit after this CI result.
