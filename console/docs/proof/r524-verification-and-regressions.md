# R524 proof — automatic verification, regression summary and verified export

Date: 2026-12-26
Base on `main`: `159bf63bc6dcb0c58f5125500dce80d6a166c558`
Version unchanged: `0.1.75`; 400 tools in 53 groups, 88 suites, 20 hosts,
7 profiles. Existing thresholds, gates, budgets and suite count were not
changed.

## What was added

- `console/agent-env-mcp-server/src/store/observability-tasks.ts`:
  - `TASK_STATUSES` adds `verified`; tasks add `verified`, `verifiedAt`,
    `verifyMeasurementId`, `lastVerification`, `regressedFrom`; old records
    are sanitised with defaults.
  - `TaskVerification`/`TaskVerificationInput`; `history[]` entries gain
    `numbers` and `link` fields.
  - `verifyResolved` (under the existing file lock) moves only a `resolved`
    task to `verified`, stores the verification and appends one history entry
    with actor `system:effect-watch`, action `verified`, timestamp,
    `measurementId`, numbers and measurement link.
  - `reopenResolved` now accepts `resolved` or `verified` and records
    `fromStatus`, `regressedFrom`, `verified: false` and history
    `statusFrom: verified` when a verified task regresses; `dismiss` refuses
    verified tasks like resolved ones; a new resolve after reopen clears the
    current verification while keeping history.
- `console/agent-env-mcp-server/src/lib/task-trend.ts`:
  - Trend adds `errorReductionPct`, `verificationEligible`,
    `verificationWindow` and `verificationLink`.
  - Verification requires `4x` status `IMPROVED`, `2x` status not `WORSE`,
    baseline errors > 0 and `4x.errors * 2 <= baseline.errors`; no regression
    may be detected at the same time.
  - `buildTaskVerification` returns the `4x` measurement id/link, window and
    baseline numbers, reduction percentage and detail sentence.
  - `buildTaskRegression` accepts `verified` tasks.
- `console/agent-env-mcp-server/src/lib/tool-learning.ts`:
  - New recommendation kind `open_regressions`: one alert per open regressed
    task with severity `high` on `WORSE`, reason, numbers and one step pointing
    at the measurement link; `ToolRecommendationsOptions.tasks` optional input;
    summary `byKind` includes the new kind.
  - CSV builder adds `[regression_summary]` and `[verified]` sections, task
    column `verified`, regression column `from_status`, and row types for
    verified tasks and regression summary.
- `console/server.ts`:
  - `evaluateTaskRegressions` now evaluates `resolved` and `verified` tasks:
    any regression reopens first; otherwise a `resolved` task is verified when
    eligible. Lazy evaluation runs on tasks, read model (`/tools`,
    `/recommendations`), `/tasks/:id/trend`, recommendation accept/dismiss and
    export.
  - `taskRegressionSummary` (open, verified/fromVerified, fromResolved,
    verifiedTasks, oldest, worst, generatedAt) is returned by `/tools`,
    `/recommendations`, `/tasks` and `tasks=1` export; `taskVerifiedRows` feeds
    export `verified`.
  - `/recommendations` and export pass tasks into recommendation generation;
    accept/dismiss find `open_regressions` recommendations with owner scope.
  - `GET /api/observability/tasks` adds `verified=1`/`0` filter (400
    `TASK_FILTER_INVALID` on invalid values), `status=verified`, `summary`
    status `verified` and `verifiedTasks`, and `regressionSummary`.
  - Export `tasks=1` adds JSON `verified`, `verifiedCount`, `regressionSummary`
    and per-task `verified`, plus CSV `[regression_summary]`/`[verified]`.
- `console/src/views/CallHealthView.tsx`: task table parses the `verified`
  status and `regressionSummary`; adds an **Open regressions** bar (open count,
  from-verified count, link to `/api/observability/tasks?status=open&regressed=1`)
  and adds the `open_regressions` recommendation kind/filter labels.
- i18n: 8 new keys (`learn.tasks.status.verified`,
  `learn.kind/reason/action.open_regressions`, `learn.regressions.title/open/fromVerified/link`)
  in `console/scripts/i18n-base.json` (PL/EN, PL as `\uXXXX`) and DE/ES/FR/UK
  partials; build now 8229 keys, 0 gaps. The Call health JS budget stays inside
  the unchanged `call-health` limit (139,779 B gzip vs 139,799 B).
- Site: R524 point after R523 in all six `src/i18n/copy/lazy-*.ts`; PL uses
  `\uXXXX` escapes; `src/build-id.ts` regenerated after hero refresh.
- Docs: `console/docs/tool-recommendations.md`, `console/docs/tool-observability.md`,
  `console/docs/README.md`; CHANGELOG Unreleased.
- Tests, existing suites only:
  - `console/tests/trace-anomaly.test.ts`: verification eligibility and
    `100%` reduction, blocked verification on `2x` WORSE and on less-than-half
    reduction, `verifyResolved` status/fields/history actor/numbers/link,
    second verify rejected, verified-to-open reopen on `WORSE` with
    `fromStatus: verified`, reopen rejects re-verify, and
    `[regression_summary]`/`[verified]` CSV.
  - `console/tests/console-views.test.ts`: real server resolved task becomes
    `verified` from `4x` IMPROVED with halved errors, history and measurement
    link, `verified=1` filter/summary, invalid filter 400, `regressionSummary`
    in tasks/tools/recommendations, `open_regressions` recommendation and
    accept, `tasks=1` JSON `verified`/`verifiedCount`/`regressionSummary` and
    CSV sections, later `WORSE` returns verified task to `open`/`REGRESSED`
    with `regressedFrom: verified`, summary count from verified and export
    removal, UI source checks.

## Gate results

| Gate | Result |
| --- | --- |
| `cd console && npx tsc --noEmit` | PASS (0 errors) |
| `cd console && npx tsx tests/trace-anomaly.test.ts` | PASS (R524 block included) |
| `cd console && npx tsx tests/console-views.test.ts` | PASS (`console views tests passed`) |
| `cd console && npx tsx scripts/i18n-build.mts --check` | PASS 8229 keys, de/es/uk/fr 8229/8229, 0 gaps |
| `cd console && npm run build && node scripts/chunk-report.mjs --check-budget` | PASS 53/53 routes; call-health 139,779 B gzip vs limit 139,799 B (baseline 133,142 B + 5%, unchanged) |
| `cd console && npm run i18n:gate` | PASS (122 UI files + server files, 0 hardcoded) |
| `cd console && npm run security:scan` | PASS high=0 medium=123 files=485 packages=391; surfacePin=match; surfaceManifest=match |
| `npm run check:facts` | PASS 400 tools / 53 groups / 20 hosts / 88 suites / 7 profiles / 0.1.75 |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS all links, anchors, numbers and unpublished versions verified |
| `node scripts/build-id.mjs --check` | PASS after `--write` and build-id commit on `main` |
| `git diff --check` | PASS |
| `node scripts/check-screenshots.mjs --check` | PASS — 6 localized hero captures refreshed via temporary hero workflow (`b7ee6389`), shots from `0492efb2`, last console UI change `de61a22e` |
| GitHub Actions `ci.yml` | dispatched on `main` after push; result reported in the final message |
