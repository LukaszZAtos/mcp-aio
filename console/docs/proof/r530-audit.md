# R530 SLA delivery queue, automatic osiris task loop, full authz scan and audit fixes — proof

Round R530 on top of R529 (`882e67e0`). No npm publish, tag, force push,
version bump or threshold/budget change.

## 1. Audit findings, fixes and regression tests

| # | Finding | Fix | Regression test |
| --- | --- | --- | --- |
| 1 | SLA deliveries in the watch were one-shot POSTs: a temporary 5xx, 429 or network error was lost, there was no retry schedule, no dead-letter queue, no manual replay and no bounded work per watch. | `console/agent-env-mcp-server/src/lib/sla-delivery.ts`: persistent queue with 200 active jobs, 50 dead letters, 5 attempts, exponential backoff 1m→16m (max 1h) for `network_error`/429/5xx, immediate dead-letter for SSRF block, too-large and other 4xx, `queue_full` backpressure record, batch limit 10, redacted job views (no URL/body). `deliver()` kept as enqueue+process compatibility helper. `console/server.ts`: watch and digest use `enqueue`, then a bounded `processQueue`; `GET /api/observability/sla/queue?limit` and `POST /api/observability/sla/queue/:id/retry` are operator-only; retry validates IDs and answers 404 `DELIVERY_JOB_NOT_FOUND` / 409 `DELIVERY_QUEUE_FULL`. `SLA_WATCH_BUSY` guard rejects overlapping watch runs with 409. | `trace-anomaly.test.ts` R530: enqueue does not send; 503 backoff timing (1s then 2s, no attempt early), delivered leaves queue, duplicates deduped; exhausted attempts dead-letter; manual retry resets attempts and delivers; SSRF block dead-letters after one attempt; queue cap 2/`queue_full`/batch 1; no URL leak in queue status; missing job. `console-views.test.ts` R530: queue auth/validation/404/403. |
| 2 | `osiris_*` recommendations were only suggestions; the operator had to accept each one manually, and there was no metric for the whole accept→task→evidence→verification loop. | `osiris-feedback.ts`: `buildOsirisTaskLoop` (`mcp-aio-osiris-task-loop-v1`) returns totals (open/accepted/resolved/verified/dismissed/effective/regressed/evidenceBacked/effectiveRatePct/resolutionRatePct), `byKind` and up to 50 redacted rows with evidence, verification measurement and report link. `server.ts`: `syncOsirisTasks` runs in the SLA watch, creates operator tasks via `observabilityTasks.accept` only when no task exists for that recommendation (idempotent across all statuses), and `GET /api/observability/osiris` adds owner-scoped `loop`. Call health shows `[data-osiris-loop]`. | `trace-anomaly.test.ts` R530 checks loop totals/rates, non-osiris exclusion, evidence row and regressed-not-effective. `console-views.test.ts` R530 checks automatic creation, replace/resolve evidence, loop visibility for operator vs agent token, no recreation after re-watch. |
| 3 | Authz was audited route by route in R529; 342 of 361 mutating routes had no operator-role check and a future route could regress silently. | `route-authz-policy.ts`: explicit classification of every mutating route either gated by `requireOperatorRole` (287) or exempt (74: 10 public/auth/webhook, 17 self-service owner-scoped, 47 read-only helpers) with a reason per entry. `server.ts`: 269 missing routes received `requireOperatorRole` mechanically. `route-authz-scan.ts` parses `app.post|patch|put|delete` headers. New `console/tests/route-authz-audit.test.ts` (wired into `npm test`) fails on a new mutating route without role/exemption, a stale exemption, a reason-less entry or an exempt route that also has the role. | Static scan above; `console-views.test.ts` R530 creates an agent token with the `admin` scope (role `agent`), calls every one of 287 gated routes with concrete params and asserts 403. R529 route tests stay green. |
| 4 | R529 gaps: read-only POST helpers were only prose in `mcp-surface.md`, SLA delivery was not retried, body limit check did not cover queue/backpressure, and the osiris loop stopped at recommendations. | Closed by items 1–3: helpers are explicit policy data, SLA is queued with caps, watch has busy guard and bounded batch, osiris loop creates tasks and reports effectiveness; docs updated in `mcp-surface.md`, `tool-observability.md`, `tool-recommendations.md`. | Policy static test, queue unit tests, watch guard/queue endpoints, osiris loop tests; docs parity test `mcp-surface-docs.test.ts`. |
| 5a | Long-job limits/backpressure: no queue caps or batch bound on SLA delivery; an overlapping timer/manual watch could run production and delivery work in parallel. | Queue cap 200 + dead-letter 50 + batch 10 + attempt cap 5 + `queue_full`; `slaWatchRunning` guard returns `SLA_WATCH_BUSY` (409) to a second watch (timer skips because the result is busy). | `trace-anomaly.test.ts` queue cap/batch/backoff cap assertions; `console-views.test.ts` queue limits in API response. |
| 5b | Tool descriptions consistency with behavior: descriptions could drift from runtime MCP annotations used for retry decisions. | No drift found on the current 398 tools. `tool-descriptions-scan.test.ts` now checks every live tool description against `annotations`: side-effect wording must match `readOnlyHint`/`destructiveHint`/`openWorldHint`, and retry-safety label must match `readOnlyHint`/`idempotentHint`. | 397-tool live scan passes (`hiddenChars=0 injection=0 crossToolOrders=0 secrets=0`). |
| 5c | Console pagination/numbering: task list loaded `limit=10` with no offset and no row numbers; `GET /api/observability/tasks` used `Number.parseInt`, accepting `10abc` and `-1` silently. | `server.ts`: strict digits-only `limit`/`offset`, 400 `TASK_PAGING_INVALID`. `CallHealthView.tsx`: `limit=10&offset`, `#` row-number column (`data-task-number`), previous/next controls and `toolObs.paging` (`data-tasks-paging`). | `console-views.test.ts` R530 checks 400 on junk/negative limit/offset and paging fields; `console/tests/call-health-browser.mjs` checks row number and paging controls in six languages. |

Conscious limits: no `MCP_AIO_TOKEN` in the workspace, so live external service
calls were not run; delivery tests use mocked SSRF transport. No local Chromium,
so browser E2E runs in CI `widths`; the retry button is tested with a seeded
dead-letter job pointing to a loopback URL, so every retry returns `blocked`
without network access. Queue/digest/alert state is local to one
`$AGENT_ENV_HOME`; retries only run during the watch interval, bounded digest
processing or manual retry. Tool description parity checks wording/annotation
drift, not semantic proof of each handler.

## 2. Implementation notes

- Queue storage stays in `$AGENT_ENV_HOME/sla-deliveries.json` (mode 0600,
  `version: 1`, `deliveries`, `dedupe`, `queue`, `deadLetters`), so existing
  R529 history files load without migration. Public views omit `url`/`body`.
- `deliver()` enqueues then processes only the new job IDs; R529 tests and
  event-driven callers keep their immediate result while new callers use
  `enqueue` + `processQueue`.
- Digest processing remains inside `maybeEmitSlaDigest` (bounded 10 jobs);
  the final watch batch processes remaining due jobs. Delivery counts in the
  watch response sum both batches.
- `syncOsirisTasks` uses the full operator read model over traces, feedback
  reports and tasks, and skips any `recommendationId` already present in task
  state regardless of status, so a verified or dismissed task is not recreated.
- `SlaDeliveryQueue` UI lives in lazy `RecommendationEffectiveness.tsx` and the
  tasks table with row numbers/paging lives in lazy `CallHealthTasksTable.tsx`
  so the Call health route chunk stays within budget (139407 B <= 139799 B);
  new UI keys: 9 in `i18n-base.json` + `i18n-{de,es,fr,uk}/part-r530-queue.json`,
  rebuilt with `i18n-build.mts`.

## 3. Commands and checks

- `console`: `npx tsc --noEmit`; `npx tsx tests/trace-anomaly.test.ts`;
  `npx tsx tests/route-authz-audit.test.ts`; `npx tsx tests/console-views.test.ts`;
  `npx tsx tests/tool-descriptions-scan.test.ts`;
  `npx tsx tests/mcp-surface-docs.test.ts`; `npx tsx scripts/i18n-build.mts --check`;
  `npm run i18n:gate`; `npm run security:scan`; build +
  `node scripts/chunk-report.mjs --check-budget`.
- Root: `npx tsc --noEmit`; `npm run check:facts`; `npm run build`; `node
  scripts/build-id.mjs --check`; `node scripts/check-screenshots.mjs --check`.
- `agent-env-mcp-server`: `npm run verify:docs`.
- `console/src` changed (`CallHealthView.tsx`, `CallHealthTasksTable.tsx`, `RecommendationEffectiveness.tsx`),
  so the hero screenshot is refreshed by the temporary workflow before the
  final CI dispatch; proof and workflow removal are committed with `[skip ci]`
  where applicable.
- CI workflow id `441238277`: expected 25/25; final hash/CI result reported in
  the chat message.
