# R527 automatic skill sync, SLA escalation and effectiveness — proof

Round R527 on top of R526 (`96910fb8`). All new tests are in existing suites
(`console/tests/external-catalog.test.ts`, `console/tests/trace-anomaly.test.ts`,
`console/tests/console-views.test.ts`, `console/tests/events-extension.test.ts`,
`console/tests/host-smoke.test.ts`), plus one real-browser E2E script for the
root site.

## 1. Automatic skill sync

- `console/agent-env-mcp-server/src/sources/sync.ts`: `SkillSyncService` runs
  one startup pass (`trigger=startup`) and then repeats on the configured
  interval (`trigger=interval`). One process-wide promise lock rejects a second
  run with `skippedReason: already_running`. Each pass filters out the manual
  `mcp` registry, tries at most `skillSyncMaxSources` skill sources (the rest
  are recorded as skipped with reason `limit`), logs one
  `[skill-sync] ... fetched= skipped= errors= entries= ...` line, persists up
  to 20 runs and per-source backoff state in
  `$AGENT_ENV_HOME/skill-sync-state.json`, and exposes `skillSync` status via
  `GET /api/sources`.
- `console/agent-env-mcp-server/src/config.ts`: `AGENT_ENV_SKILL_SYNC` defaults
  to enabled; `0`/`false`/`no`/`off` disables it. Defaults:
  `AGENT_ENV_SKILL_SYNC_INTERVAL_MS=21600000` (6 h),
  `AGENT_ENV_SKILL_SYNC_MAX_SOURCES=12`,
  `AGENT_ENV_SKILL_SYNC_BACKOFF_MS=900000` (15 min, doubled per failure and
  capped at the interval). `AGENT_ENV_SLA_WATCH_INTERVAL_MS` defaults to 60000.
- `console/agent-env-mcp-server/src/sources/catalog.ts`: `skillSyncEnabled`
  parser; `catalogSchedule` marks enabled skill sources (builtin and custom) as
  `scheduled`, disabled builtin as `disabled`, disabled custom as `custom`, and
  MCP registry as `registry`.
- `console/server.ts`: `SkillSyncService` created with the source store, started
  by `startBackgroundTasks` after listen, stopped in `stopBackground`.
- `console/src/views/WorkspaceTasksView.tsx` and `console/src/types.ts`: the
  Sources tab reads `skillSync` and shows disabled/running/last summary
  (fetched/skipped/errors/entries) and next run time.
- Tests: `console/tests/external-catalog.test.ts` R527 block covers startup
  run, interval run, overlap lock, per-run limit, fetched/skipped/errors log
  line, persisted state, backoff skip without network call and recovery after
  the backoff window; also `skillSyncEnabled` and `catalogSchedule` enabled /
  disabled behavior. `console/tests/console-views.test.ts` checks
  `GET /api/sources` `skillSync` when disabled.
- Docs: `agent-env-mcp-server/docs/sources.md`,
  `agent-env-mcp-server/docs/configuration.md`, `console/CHANGELOG.md`,
  `console/docs/tool-observability.md`.

## 2. SLA and ownership escalation

- `console/agent-env-mcp-server/src/store/observability-tasks.ts`: task fields
  `team`, `onCall`, `slaBreachedAt`, `lastReminderAt`; `TaskQueueInput` accepts
  `team`/`onCall`; `queueUpdate` records `team_assigned`/`oncall_assigned` and
  resets the reminder marker on snooze. `reopenResolved` starts a new SLA cycle
  (clears acknowledgement, snooze, breach and reminder state; keeps team and
  on-call). `evaluateSla` records one `reminded` history entry per expired
  snooze and one `sla_breached` entry per regression cycle.
- `console/agent-env-mcp-server/src/lib/task-trend.ts`: `TaskSla` adds `team`
  and `onCall`.
- `console/server.ts`: SLA watch runs on startup and on
  `AGENT_ENV_SLA_WATCH_INTERVAL_MS`. A breach records
  `observability.sla.breached` (task id, subject, trigger, due time, age,
  target, assignee, team, on-call, report link) once and emits an OTel task
  transition; reminders emit an OTel transition. Queue endpoint parses
  `team`/`onCall`; queue summary adds `teamAssigned`, `onCallAssigned`,
  `escalated`. `POST /api/observability/sla/evaluate` triggers the same watch
  on demand.
- `console/agent-env-mcp-server/src/store/events.ts` and
  `console/agent-env-mcp-server/src/lib/events-extension.ts`:
  `observability.sla.breached` schema, `taskId`/`trigger` filter and description;
  event count is 16. `console/docs/events.md` adds the SLA webhook recipe.
- `console/src/components/CallHealthQueueActions.tsx`: team/on-call buttons and
  current owner labels, all in six languages.
- Tests: `console/tests/trace-anomaly.test.ts` R527 block checks assignment,
  regression-cycle reset, snooze reminder dedupe, breach escalation dedupe,
  event filter/description; `console/tests/console-views.test.ts` checks queue
  API `team`/`onCall`, invalid type 400, SLA evaluate route and queue counters;
  `console/tests/events-extension.test.ts` and `console/tests/host-smoke.test.ts`
  expect all 16 event types.

## 3. Recommendation effectiveness over time

- `console/agent-env-mcp-server/src/lib/task-trend.ts`:
  `buildRecommendationEffectivenessTimeline(tasks, { nowMs, days })` produces
  daily UTC buckets and totals from real stored tasks: recommendations, open,
  resolved, verified, regressed, dismissed, effective (`verified && !regressed`),
  resolution/verification/regression/effective rates, mean resolution and
  verification minutes.
- `console/server.ts`: `GET /api/observability/recommendations/effectiveness?days=30`
  (scoped by owner, evaluates regressions first), and
  `recommendationEffectiveness` in JSON export with `tasks=1`.
- `console/src/components/RecommendationEffectiveness.tsx`: compact table of
  the last 14 days with totals and mean times; rendered once from the lazy
  `console/src/components/CallHealthQueueActions.tsx` chunk so the call-health
  route budget stays unchanged.
- Tests: `console/tests/trace-anomaly.test.ts` R527 block checks buckets,
  out-of-window exclusion, rate/mean calculations and empty input;
  `console/tests/console-views.test.ts` checks the endpoint, export field and
  lazy UI source.
- Docs: `console/docs/tool-observability.md`,
  `console/docs/tool-recommendations.md`, `console/CHANGELOG.md`.

## 4. Real-browser E2E for Hermes section and charts

- `console/tests/site-hermes-charts-browser.mjs`: real Chromium walks
  `/?lang=<lang>` in `en, pl, de, es, fr, uk`; checks `<html lang>`, Hermes
  `data-hermes-install` block with localized `data-hermes-lang`, localized
  `data-hermes-shot=console-overview-<lang>.png`, three steps, config/command
  code, note and a loaded localized screenshot; checks all three
  `data-r526-chart` cards, 10 tool groups, 3 latency rows with exact measured
  values, effect rows `66.7%` and `0.0%`, localized `role="img"` labels, source
  note, drawn bars and no page errors.
- `.github/workflows/ci.yml`: new `site-browser` job (ubuntu-24.04, Chromium
  1.56.1 cached like the browser/widths jobs) installs the root site and
  console test dependency, builds the site, serves `bun run dev` on port 8788
  and runs the E2E script.
- Site point in `src/i18n/copy/lazy-en.ts`, `src/i18n/copy/lazy-pl.ts`
  (`\uXXXX` escapes for new Polish text), `src/i18n/copy/lazy-de.ts`,
  `src/i18n/copy/lazy-es.ts`, `src/i18n/copy/lazy-fr.ts`,
  `src/i18n/copy/lazy-uk.ts`.

## Gate results

- `console`: `tsc --noEmit` pass; `external-catalog.test.ts`,
  `trace-anomaly.test.ts`, `console-views.test.ts`, `events-extension.test.ts`,
  `host-smoke.test.ts` pass.
- `console`: `i18n:gate`, `i18n-build --check`, `security:scan`,
  `npm run build` + `chunk-report --check-budget` 53/53 pass.
- Root: `tsc --noEmit`, `check:facts`, `build-id --write/--check`,
  `build`, `check-screenshots --check` (after hero refresh commit) pass.
- `agent-env-mcp-server`: `npm run verify:docs` pass.
- CI: `ci.yml` dispatched on `main`; final status recorded in the round report.
- Limitation: no `MCP_AIO_TOKEN` in the environment; real upstream calls that
  require it answer 401. The sync service behavior is covered with mocked fetch
  and real local stores; the limitation is not a code defect.
