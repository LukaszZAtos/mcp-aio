# R531 queue history, osiris stalled alerts and multi-file authz scan — proof

Round R531 on top of R530 (`ca318a0d`). No npm publish, tag, force push,
version bump or threshold/budget change.

## 1. Findings, fixes and regression tests

| # | Finding | Fix | Regression test |
| --- | --- | --- | --- |
| 1 | The SLA queue exposed only current counts and dead letters, with no retry/transition history, no dead-letter age or expiry, and no way to requeue dead letters together. | `sla-delivery.ts`: bounded `history` (100 transitions: enqueued, retry_scheduled, delivered, dead_letter, manual_retry, requeued, expired, queue_full), persisted `metrics` (`enqueued`, `attempts`, `retries`, `delivered`, `deadLettered`, `manualRetries`, `bulkRequeues`, `requeuedJobs`, `expired`, `queueFull`), `deadLetterAging` (oldest age, max age, per-job `deadLetteredAt`/`ageMs`/`expiresAt`), automatic expiry after `deadLetterMaxAgeMs` (default 7 days, counted once), and `bulkRequeue({confirm, ids, limit})`. `POST /api/observability/sla/queue/requeue` is operator-only, requires `confirm: true` (400 `CONFIRMATION_REQUIRED`), validates `ids` (max 50, 400 `INVALID_REQUEUE_IDS`) and `limit` (1–200, 400 `INVALID_REQUEUE_LIMIT`), respects the active queue cap (`skippedFull`) and attempts at most one batch immediately. `GET /api/observability/sla/queue` returns metrics, aging and history. Call health shows metrics, aging, history and a single confirmation step with cancel for bulk requeue. | `trace-anomaly.test.ts` R531: metrics/history, aging and expiry (counted once and persisted), confirmation required, bulk requeue delivers both jobs, active cap returns `requested=2, requeued=1, skippedFull=1`; R530 tests keep passing with injected clocks. `console-views.test.ts` R531: metrics/aging/history fields, 403 for agent token, 400 confirmation/ids/limit, 200 confirmed bulk requeue. Browser E2E `call-health-browser.mjs` checks metrics, aging, history, two-step bulk requeue in six languages. |
| 2 | Accepted `osiris_*` tasks could stay unverified forever; the loop metric had no stall signal and no event. | `osiris-feedback.ts`: `buildOsirisTaskLoop(tasks, {nowMs, stallMs})` marks accepted/resolved tasks without verification older than `AGENT_ENV_OSIRIS_STALL_MS` (default 24 h, clamp 1 s–30 d) as stalled; adds `totals.stalled`, row `ageMinutes`/`stalled`. `server.ts`: SLA watch emits `observability.osiris.task.stalled` once per task/status/UTC day with bounded `osiris-stall-alerts.json` history and returns `osirisStalled` (`detected`, `emitted`, `thresholdMinutes`, `taskIds`); `GET /api/observability/osiris` passes the configured threshold. `events.ts`: event name, argument filter (`taskId`, `status`, `date`) and description. Call health shows `[data-osiris-stalled]` and stalled task rows. | `trace-anomaly.test.ts` R531: stalled accepted/resolved tasks counted, verified excluded, row age and event filter/description. `console-views.test.ts` R531: with `AGENT_ENV_OSIRIS_STALL_MS=1000` the watch detects and emits at least one stalled event, writes it to the event log, a second watch emits 0, and the loop reports stalled tasks. Browser E2E checks the stalled panel renders. |
| 3 | The authz scan read only `server.ts`; mutating routes in other files were invisible, and exemptions had reasons but no per-entry test contract. | `route-authz-scan.ts` adds `file` and accepts `app`/`router` methods with single/double/backtick paths; new `tests/route-source-scan.ts` walks every console `.ts` route source (excluding tests/docs/scripts/locales). It found 18 mutating routes in `src/server/consolidated-routes.ts`; all now carry `requireOperatorRole` through the route deps. Totals: 2 route files, 379 mutating routes, 305 operator-gated, 74 exemptions. New `tests/route-authz-exemption-contract.ts` has one unique named test id per exemption; `route-authz-audit.test.ts` fails on missing, duplicate or orphan contract entries; `console-views.test.ts` probes every exempt route with an agent token and asserts it is not blocked with 403. | `route-authz-audit.test.ts` static PASS; `console-views.test.ts` dynamic gated-route loop (403) plus 74 exemption probes (not 403). |
| 4 | R530 gaps: retry metrics and dead-letter aging were not observable, dead letters never aged out, bulk recovery required one request per job, and stalled accepted tasks had no alert. | Closed by items 1–2; R530 retry behavior stays intact and now increments `manualRetries`/`retries` and history. Docs updated (`mcp-surface.md`, `tool-observability.md`, `tool-recommendations.md`, proof index). | the R530 and R531 test cases above. |
| 5 | Next audit areas: long-job limits/backpressure under bulk requeue and tool-description/runtime consistency. | Bulk requeue shares the 200-job active cap, 50-dead-letter cap and batch limit, and the old dead letters stay in state when skipped (`skippedFull`); expiry removes aged entries under lock so state stays bounded. `tool-descriptions-scan.test.ts` still passes 397 tools with no description/annotation drift. | `trace-anomaly.test.ts` cap test; `tool-descriptions-scan.test.ts` PASS. |

Conscious limits: no `MCP_AIO_TOKEN`, so no live external delivery was attempted;
tests use the mocked SSRF transport. No local Chromium; real-browser E2E runs
in CI. `AGENT_ENV_EVENTS_ENABLED=1` is set only in the console-views test server
to verify the persisted event file; production behavior still depends on the
Events extension flag. Queue/stall state is local to one `$AGENT_ENV_HOME`.
Stalled events are deduplicated per task, status and UTC day (not per hour);
expiry runs on queue operations/reads (lazy, not a separate timer daemon).
Tool-description parity checks wording/annotations, not semantic proof of each
handler.

## 2. Implementation notes

- Queue state stays `version: 1` in `$AGENT_ENV_HOME/sla-deliveries.json`
  (mode 0600), now with optional `metrics` and `history`; older R529/R530 files
  load with zeroed metrics and empty history. Public views still omit URL/body.
- Bulk requeue resets attempts/maxAttempts, clears `deadLetteredAt`, moves
  selected jobs to the queue up to capacity, logs one `requeued` history entry
  per job and increments `bulkRequeues` once per confirmed call.
- `AGENT_ENV_OSIRIS_STALL_MS` is clamped to 1 s–30 days with default 24 h;
  `thresholdMinutes` is rounded up to at least 1 minute in API/event output.
- UI additions stay in lazy `RecommendationEffectiveness.tsx`; new i18n keys:
  11 in `i18n-base.json` + `i18n-{de,es,fr,uk}/part-r531-queue.json`; rebuilt
  with `i18n-build.mts`. Call health route chunk budget is unchanged.
- Site point added to `lazy-{en,pl,de,es,fr,uk}.ts`; Polish uses `\uXXXX`,
  apostrophes only `’`.

## 3. Commands and checks

- `console`: `npx tsc --noEmit`; `npx tsx tests/trace-anomaly.test.ts`;
  `npx tsx tests/route-authz-audit.test.ts`; `npx tsx tests/console-views.test.ts`;
  `npx tsx tests/tool-descriptions-scan.test.ts`;
  `npx tsx tests/mcp-surface-docs.test.ts`; `npx tsx scripts/i18n-build.mts --check`;
  `npm run i18n:gate`; `npm run security:scan`; build +
  `node scripts/chunk-report.mjs --check-budget`.
- Root: `npx tsc --noEmit`; `npm run check:facts`; `npm run build`; `node
  scripts/build-id.mjs --write/--check`; `node scripts/check-screenshots.mjs --check`.
- `agent-env-mcp-server`: `npm run verify:docs`.
- `console/src` changed (`RecommendationEffectiveness.tsx`), so the hero
  screenshot is refreshed by a temporary workflow before the final CI dispatch.
- CI workflow id `441238277`: expected 25/25; final hash/CI result in chat.
