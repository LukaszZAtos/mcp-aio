# R526 observability loop, queue and SLA — proof

Round R526 on top of R525 (`dc4f2347`). All tests are in existing suites; no
new test files were added.

## 1. Complete 4x window before automatic `verified`

- `console/agent-env-mcp-server/src/lib/task-trend.ts`: `verifiedWindowComplete`
  is `nowMs >= 4x window.endAt`; `verificationEligible` requires it.
- Test: `console/tests/trace-anomaly.test.ts` R526 block (verification blocked
  until the complete 4x window ends, then succeeds).
- Test: `console/tests/console-views.test.ts` R526 block (server-side resolved
  task stays `resolved` until the window completes).

## 2. OTel events for tasks, effects and regressions

- `console/agent-env-mcp-server/src/lib/otel.ts`: `otelLogsUrl`,
  `buildOtelObservabilityEventPayload`, `emitOtelObservabilityEvent` (OTLP logs
  endpoint `/v1/logs`, resource attributes, `observability.task`,
  `observability.effect`, `observability.regression` record names).
- `console/server.ts`: emits on accept, resolve, verify, queue action and
  automatic regression/reopen.
- Test: `console/tests/trace-anomaly.test.ts` checks the OTLP log payload;
  `console/tests/console-views.test.ts` checks event emission on the real
  server path.

## 3. Regression trigger taxonomy and tool surface correlation

- `task-trend.ts`: `REGRESSION_TRIGGERS` = `error_rate`, `pattern_recurrence`,
  `p95_latency`; per-window `triggers`; regression `trigger`/`triggers`.
- `console/agent-env-mcp-server/src/store/observability-tasks.ts`: task `acceptedSurfacePin`, regression
  `surfacePin`, `surfaceChangedSinceAccept`, history `surfaceDigest` and
  `surfaceChanged`; queue fields.
- `console/agent-env-mcp-server/src/lib/tool-learning.ts`: CSV trigger columns (`trigger`, `triggers`,
  `surface_digest`, `surface_changed`), summary `triggerCounts` and `queue`.
- `console/server.ts`: task filter `trigger`, surface pin snapshot on accept,
  reopen correlation, JSON/CSV export fields.
- Tests: `trace-anomaly.test.ts` (trigger taxonomy, per-trigger counts, store
  surface correlation and CSV) and `console-views.test.ts` (trigger filter,
  queue summary, surface pin/correlation, export/CSV).

## 4. Event/webhook routing for regressions

- `console/agent-env-mcp-server/src/lib/events-extension.ts`: `observability.regression.opened` schema with
  `taskId`/`trigger` arguments and payload fields (`taskId`,
  `recommendationId`, `trigger`, `triggers`, `surfaceDigest`,
  `surfaceChangedSinceAccept`, `errorRate`, `baselineErrorRate`, `link`).
- `console/agent-env-mcp-server/src/store/events.ts`: event name, `taskId`/`trigger` filters, description.
- `console/server.ts`: records `observability.regression.opened` on automatic
  reopen; existing webhook poller/signing/retries/delivery log/replay handle it.
- `console/docs/events.md`: subscription recipe and payload.
- Test: `console/tests/events-extension.test.ts` (event list includes the new
  type, filters and payload schema); `console/tests/host-smoke.test.ts`
  (events/list event names and count 15); `trace-anomaly.test.ts` (event record).
- `console/docs/events.md`, `console/docs/tool-observability.md`,
  `console/docs/tool-recommendations.md`, `console/CHANGELOG.md` updated.

## 5. Investigation report bundle

- `GET /api/observability/tasks/:id/report?format=json|md` in `console/server.ts`:
  task, measurements/windows, history, proof links and SHA-256 export hashes.
- `task-trend.ts`: `renderTaskInvestigationMarkdown`; markdown and JSON share
  the same data.
- Test: `console/tests/console-views.test.ts` R526 block checks JSON and
  Markdown shape, proof links and 64-hex export hashes, plus 401/403/404 and
  format errors.

## 6. Queue controls and SLA aging

- `console/agent-env-mcp-server/src/store/observability-tasks.ts`: `TaskQueueInput`, `queueUpdate`, assignee,
  acknowledged/acknowledgedAt, snoozedUntil; `taskQueueSla` in `task-trend.ts`
  (`ok`, `at_risk`, `breached`, `snoozed`, 60-minute target).
- `POST /api/observability/tasks/:id/queue` in `console/server.ts`; task list
  returns `queue` and per-task `sla`; exports include queue fields.
- `console/src/views/CallHealthView.tsx` + lazy
  `console/src/components/CallHealthQueueActions.tsx`: assign/acknowledge/snooze,
  SLA text, report and regression links. Budget kept with lazy component
  (call-health chunk under 139,799 B).
- Tests: `trace-anomaly.test.ts` (SLA states and store queue) and
  `console-views.test.ts` (queue API, summary, SLA and export).

## Site: Hermes Agent install section in six languages

- `src/sections/Install.tsx`: step-by-step Hermes Agent block using the
  localized `install.chooser.hosts.hermes` copy, host config/command, and the
  active language's own `console-overview-<lang>.png` screenshot via `Shot`
  with `key`/language-specific src and srcset.
- `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`: R526 point in `security.hardening`
  and chart labels in `speed`; PL uses `\uXXXX` escapes for new text.
- Test: `console/tests/site-start-data.test.ts` renders `Install` and `Speed`
  in all six languages in jsdom: three Hermes steps per language, localized text,
  `data-hermes-lang`, own screenshot file/srcset and no other language's file,
  plus six distinct step sets and screenshots.

## Site: three real-data charts

- `src/round526-data.ts`: p50/p95 from R364 CI run on commit `34804ed7`
  (`5.1/8.8`, `36.1/51.0`, `166.1/200.5` ms, matching
  `console/docs/proof/r364-round34-kpi.md`) and recommendation effect from the
  R524 verification scenario (baseline 4/6 = 66.7 %, 4x window 0/2 = 0 %).
- `src/components/charts/Round526Charts.tsx`: colorful bars from palette tokens
  (`--color-brand`, `--color-amber`, `--color-proof`, `--color-warn`, etc.),
  animated with `useDraw` gated transforms (reduced motion stays still), top 10
  `GROUP_COUNTS`, latency rows and effect rows.
- Rendered in the lazy `Speed` section (`src/sections/Speed.tsx`) so main JS
  and EN page budgets stay unchanged.
- Test: `console/tests/site-start-data.test.ts` checks source tokens, data
  values against R364 proof, and rendering all six languages (3 charts, 10
  groups, 3 latency rows, 2 effect rows, localized note).

## Gate results (before CI)

- `console`: `tsc --noEmit` pass; `trace-anomaly.test.ts`,
  `console-views.test.ts`, `events-extension.test.ts`,
  `site-start-data.test.ts` pass.
- `console`: `npm run i18n:gate` OK (123 UI files); `i18n-build --check`
  8235 keys, de/es/uk/fr 8235/8235, 0 gaps; `security:scan` high=0, surfacePin
  match, surfaceManifest match.
- `console`: `npm run build` + `chunk-report --check-budget` pass (53/53).
- Root: `tsc --noEmit` pass; `check:facts` pass (0.1.75, 399 tools in 53
  groups); site build + budget pass (main JS 78.4 kB of 100 kB, EN page
  94.6 kB of 120 kB; all locale/image/gallery budgets within limit).
- `agent-env-mcp-server`: `npm run verify:docs` pass.
- Hero screenshots: temporary capture workflow run `52007642867` succeeded on
  main: `capture-hero.mjs`, `check-screenshots --check` and
  `build-id --write` + `--check` passed; hero manifest recorded console UI
  commit `35db8eb95416ada2cd33841c44f2e496c3380cc6`, capture commit
  `2ae8e1b32fd5bfefe6718e5eabf427184eec14cf`. Temporary workflow removed after.
- CI: `ci.yml` dispatched after push (result recorded in report).
