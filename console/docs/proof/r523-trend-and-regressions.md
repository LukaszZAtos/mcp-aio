# R523 proof — post-evidence trend, automatic regression reopen and regression export

Date: 2026-12-26
Base on `main`: `47af1bfab0a3b3a6d0b4e17338726564bb5bb906`
Version unchanged: `0.1.75`; 398 tools in 53 groups, 88 suites, 20 hosts,
7 profiles. Existing thresholds, gates, budgets and suite count were not
changed.

## What was added

- `console/agent-env-mcp-server/src/lib/observability-effect.ts`:
  - `measurePostEvidenceTrend`: baseline `[E - windowMinutes, E]` and three
    consecutive post-evidence windows after evidence date `E`: `1x`
    `(E, E + afterMinutes]`, `2x` `(E + afterMinutes, E + 3*afterMinutes]`,
    `4x` `(E + 3*afterMinutes, E + 7*afterMinutes]`. Each window has calls,
    errors, errorRate, p95Ms, latencySamples, baselineErrorRate, status,
    measurementId and boundaries. `verdict` is the status of the last window
    with calls, else `INSUFFICIENT_DATA`; `verdictSentence` states whether the
    resolved task is `IMPROVED`, `UNCHANGED`, `WORSE` or `INSUFFICIENT_DATA`.
  - `EffectSample.patternError` option for pattern-specific samples.
- `console/agent-env-mcp-server/src/lib/task-trend.ts`:
  - `taskEffectSamples`: trace calls for tool/group tasks, feedback calls for
    `feedback_error_pattern`, trace validation failures for
    `validation_error_group`.
  - `buildTaskTrend`: decorates each window with `patternErrors` and
    `recurrence` (pattern errors in the window >= original task count), adds
    `status`, `originalPatternCount`, `patternRecurrence`,
    `regressionDetected` and `regressionWindow`.
  - `buildTaskRegression`: returns `reason: "REGRESSED"`, measurement id,
    window label/status, calls/errors, original/pattern counts, link
    `/api/observability/tasks/:id/trend?measurement=...` and detail sentence.
- `console/agent-env-mcp-server/src/lib/tool-learning.ts`: exported
  `normalizeFeedbackError` for pattern matching; CSV builder adds optional
  `[regressions]` section and `ToolObservabilityCsvRegressionRow`.
- `console/agent-env-mcp-server/src/store/observability-tasks.ts`:
  - Task model adds `windowMinutes`, `afterMinutes`, `history`, `regressions`,
    `regressed`, `regressionCount`, `regressedAt`, `regressedReason`,
    `reopenedAt`, `reopenReason`, `reopenMeasurementId`, `lastRegression`;
    old records are sanitised with defaults.
  - Accept/dismiss/resolve record history entries with actor, action,
    statusFrom/statusTo, reason, measurementId, detail and timestamp.
  - Resolve accepts optional `recordedAt`/`at` as evidence date; `resolvedAt`
    and `evidence.recordedAt` use it.
  - `reopenResolved` (under the existing file lock) reopens only a `resolved`
    task to `open`, stores `REGRESSED`, increments `regressionCount`, appends
    one `regressions[]` entry and one `history[]` entry with
    `actor: "system:effect-watch"`.
- `console/server.ts`:
  - `listTasksWithTrends` / `evaluateTaskRegressions` run lazy automatic
    reopen on `/api/observability/tasks`, `/api/observability/tools`,
    `/api/observability/recommendations`, `/api/observability/tasks/:id/trend`
    and `tasks=1` export; responses carry `trend` per task and `taskTrends` in
    the read model.
  - `GET /api/observability/tasks` adds `regressed=1`/`0` filter (400
    `TASK_FILTER_INVALID` on invalid values), echoes `filters.regressed`,
    adds `summary.regressed` and per-task `trend`.
  - New `GET /api/observability/tasks/:id/trend?measurement=<id>` returns
    task, trend and selected measurement (404 `TASK_NOT_FOUND`).
  - Accept forwards `windowMinutes`/`afterMinutes` from the recommendation
    effect into the task.
  - Export `tasks=1` adds JSON `regressions`, per-task `trend`, `taskTrends`
    and CSV `[regressions]`.
- `console/src/views/CallHealthView.tsx`: task table adds small **Trend**
  column (verdict badge, `1x`/`2x`/`4x` mini badges, verdict sentence,
  regression badge, measurement link), plus parsing for `trend`, `regressed`,
  `regressionCount`, `lastRegression`.
- i18n: 4 new keys (`learn.tasks.col.trend`, `learn.trend.noData`,
  `learn.trend.regressed`, `learn.trend.verdict`) in
  `console/scripts/i18n-base.json` (PL/EN) and DE/ES/FR/UK partials; build now
  8221 keys, 0 gaps.
- Site: R523 point after R522 in all six `src/i18n/copy/lazy-*.ts`; PL uses
  `\uXXXX` escapes; `src/build-id.ts` regenerated after hero refresh.
- Docs: `console/docs/tool-recommendations.md`, `console/docs/tool-observability.md`;
  CHANGELOG Unreleased.
- Tests, existing suites only:
  - `console/tests/trace-anomaly.test.ts`: `1x`/`2x`/`4x` windows, `IMPROVED`,
    `INSUFFICIENT_DATA`, `WORSE`, verdict sentences, pattern recurrence with
    `UNCHANGED` verdict, regression link/measurement id, `reopenResolved`
    history/regression entries, second reopen rejected, `[regressions]` CSV.
  - `console/tests/console-views.test.ts`: real server trend for resolved
    `INSUFFICIENT_DATA`, feedback-pattern task resolved with `recordedAt` and
    auto reopened to `open`/`REGRESSED`, history/actor/measurement link,
    `/tasks/:id/trend`, `status` + `regressed=1` and `regressed=0` filters,
    400 invalid regressed, `taskTrends` in `/recommendations` and `/tools`,
    `tasks=1` JSON `regressions` and CSV `[regressions]`, UI source checks.

## Gate results

| Gate | Result |
| --- | --- |
| `cd console && npx tsc --noEmit` | PASS (0 errors) |
| `cd console && npx tsx tests/trace-anomaly.test.ts` | PASS (R523 block included) |
| `cd console && npx tsx tests/console-views.test.ts` | PASS (`console views tests passed`) |
| `cd console && npx tsx scripts/i18n-build.mts --check` | PASS 8221 keys, de/es/uk/fr 8221/8221, 0 gaps |
| `cd console && npm run i18n:gate` | PASS (122 UI files + server files, 0 hardcoded) |
| `cd console && npm run security:scan` | PASS high=0 medium=123 files=485 packages=391; surfacePin=match; surfaceManifest=match |
| `npm run check:facts` | PASS 398 tools / 53 groups / 20 hosts / 88 suites / 7 profiles / 0.1.75 |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS all links, anchors, numbers and unpublished versions verified |
| `node scripts/build-id.mjs --check` | PASS after `--write` and build-id commit on `main` |
| `git diff --check` | PASS |
| `node scripts/check-screenshots.mjs --check` | PASS — 6 localized hero captures refreshed via temporary hero workflow (`6590cf28`), shots from `b470b438`, last console UI change `2b004b88` |
| GitHub Actions `ci.yml` | dispatched on `main` after push; result reported in the final message |
