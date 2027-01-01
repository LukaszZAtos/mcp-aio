# R610: Per-tool alert rules delivered through the existing events

**Functional commits:** `e5b29f15` (rules, events, evaluator, tests), `029dcaa2` (newest functional commit: events doc paragraph and host smoke event list)
**Build ID:** `836c66c50c8baf8b` (unchanged; no console UI path changed)
**CI status:** NOT fully green on `029dcaa2`. The main `CI` workflow is green (34/34 jobs); the failures left are the live site answering HTTP 429 to the external build/Lighthouse checks, plus the skipped deploy.

- CI: success for workflow `CI` run 53204421974 on `029dcaa2` (34/34 jobs, including Operator console suites 1/4-4/4, Operator console typecheck and gates, Node 20/22/24, Official client interoperability, Console chunk budget); `Distribution` run 53204421945 success and `Server startup and memory gate` run 53204422042 success.
- CI not green overall: `Site version` run 53204422046 failed `Page against the repository` (live site `https://mcp-aio.freebuff.site/?site-build-check=1` answered HTTP 429) and `Proof freshness and live build` (this proof did not exist yet at that SHA, and the live build check hits the same HTTP 429); `Lighthouse` run 53204421938 failed `Scores against the budget` (live site HTTP 429 persists after retries). The same live-site HTTP 429 failed these jobs on `6ca0da9e`, `4a8aee87` and `18b5284cc`.
- Deploy: success not achieved — `Deploy production site` was skipped in run 53204422046 (no `FREEBUFF_SITES_TOKEN`); no deploy success is claimed.

## 1. Alert rules (`console/agent-env-mcp-server/src/lib/trace-anomaly.ts`)

Four new `subjectType: 'tool'` kinds join the existing `error_rate_surge` and `latency_regression`; the existing windows (recent 15 min, baseline 105 min), `tokenId` and `tool` filters stay unchanged.

| Rule (`kind`) | Trigger | Constants | Severity |
| --- | --- | --- | --- |
| `p99_regression` | recent P99 >= 2.5x baseline P99, recent P99 >= 1000 ms, >= 20 samples in both windows | `P99_REGRESSION_RATIO=2.5`, `P99_REGRESSION_MIN_MS=1000`, `P99_REGRESSION_MIN_SAMPLES=20` | high at ratio >= 5, else medium |
| `payload_growth` | recent average payload >= 2x baseline, recent average >= 16,384 B, >= 10 samples in both windows, baseline average > 0 | `PAYLOAD_GROWTH_RATIO=2.0`, `PAYLOAD_GROWTH_MIN_BYTES=16384`, `PAYLOAD_GROWTH_MIN_SAMPLES=10` | high at ratio >= 4, else medium |
| `timeout_surge` | >= 3 timeout failures, timeout rate >= 0.2 of recent calls, >= 5 recent calls | `TIMEOUT_MIN_FAILURES=3`, `TIMEOUT_RATE=0.2`, `TIMEOUT_MIN_CALLS=5` | high at 10 failures or rate >= 0.5, else medium |
| `tool_call_spike` | recent calls >= 3x baseline rate and >= 30 calls; zero baseline needs >= 60 calls | `TOOL_CALL_SPIKE_RATIO=3.0`, `TOOL_CALL_SPIKE_MIN_CALLS=30`, `TOOL_CALL_SPIKE_NEW_MIN_CALLS=60` | high at ratio >= 6 or >= 120 calls, else medium |

- Payload bytes use `outputBytes`, then `outputChars`, then `resultTokens * 4` (same order as `tool-observability.ts`); timeout text matches `/timeout|timed out|ETIMEDOUT|deadline exceeded/i` on `error` or a string `meta.failure`.
- Finding ids: `p99:<tool>`, `payload:<tool>`, `timeout:<tool>`, `toolspike:<tool>`. Metrics: `recentP99Ms/baselineP99Ms/ratio/recentSamples/baselineSamples`, `recentAvgPayloadBytes/baselineAvgPayloadBytes/ratio/recentSamples/baselineSamples`, `recentTimeouts/recentCalls/timeoutRate`, `recentCalls/baselineCalls/recentRatePerMin/baselineRatePerMin/ratio`.
- `buildToolObservability` and `GET /api/observability/tools` already filter `subjectType === 'tool'`, so the Quality and Call health panels show the new alerts with no route or UI change.

## 2. Events and delivery

- `console/agent-env-mcp-server/src/store/events.ts`: `tool.alert` and `tool.alert.resolved` in `EVENT_NAMES`; `eventArgumentsFilter` compares `tool`, `rule` and `severity` with `event.data.*`; `describeEvent` returns `Tool <tool> <rule> (<severity>) in the last <window> min.` and `Tool <tool> <rule> resolved.`.
- `console/agent-env-mcp-server/src/lib/events-extension.ts`: both types in the `events/list` catalog with `inputSchema` (`tool`, `rule`, `severity` enum) and `payloadSchema` (`tool.alert`: `tool`, `rule`, `severity`, `windowMinutes`, `recent`, `baseline`, `ratio`, `threshold`, `firedAt`; `tool.alert.resolved`: `tool`, `rule`, `since`, `resolvedAt`), `delivery` `['poll','stream','webhook']` when webhooks are enabled else `['poll','stream']`. The catalog now lists 23 types.
- Events are recorded with `ownerId: null` (shared system events) through the existing event store, so signed webhooks (5 attempts: 5 s/30 s/2 m/5 m, 16 KiB body), `events/poll` and `events/stream` deliver them with no new channel. No prompts, arguments, file paths or tokens enter the data.

## 3. Evaluator (`console/agent-env-mcp-server/src/lib/tool-alert-evaluator.ts`)

- `evaluateToolAlertChanges({ events, stateFile, record, nowMs, recentWindowMs?, baselineWindowMs? })` runs `analyzeTraceAnomalies`, keeps tool-scoped findings of the six rules, and compares them with state under `withLock(<home>/.locks, 'tool-alert-state')`.
- State file `$AGENT_ENV_HOME/tool-alert-state.json` (`version: 1`, `entries` keyed `tool:rule` with `lastFiredAt`, `lastSeverity`, `active`, `since`). Cooldowns: `timeout_surge` and `error_rate_surge` 15 min, `p99_regression`, `tool_call_spike` and `latency_regression` 30 min, `payload_growth` 60 min. A severity escalation fires immediately; a new/resolved incident fires immediately; an active rule that stops firing emits one `tool.alert.resolved` and becomes inactive.
- State is bounded: at most 2,000 entries (newest `lastFiredAt` kept), inactive entries older than 7 days pruned; a damaged file starts fresh.
- Wired into `collectProductReportWithAlerts` in `console/src/server/config-audit-helpers.ts` (the existing 300 s timer path): it reads `stores.traces.read({ limit: 5000 })`, calls the lazy evaluator, records through `stores.events.record`, notifies the alert resource listener when events were emitted, and catches all errors so metrics are never blocked. A manual read of `/api/observability/tools` stays read-only.

## 4. Tests

| Measure | Before R610 (`78a44a90`) | After (`029dcaa2`) |
| --- | --- | --- |
| Test files in `console/tests` | 240 | 241 |
| Commands in `console/scripts/test-plan.mjs` PLAN | 242 | 243 (+1) |
| Shard 4 commands | 122 | 123 |

- New suite `console/tests/r610-tool-alerts.test.ts` (112 assertions): each new rule fires at its threshold and stays quiet one step below (P99 1000 vs 999 ms and 600 ms, 20 vs fewer samples, payload 16,384 vs 16,383 B and zero baseline, timeouts 3/10, 3/15, 3/16, 2/10, 4/4 and non-timeout errors, call spike 30 vs 29 and zero baseline 60 vs 59), severity levels, finding ids and metrics, `tokenId` and `tool` filters; `EVENT_NAMES`, catalog source schemas, `eventArgumentsFilter` and `describeEvent`; evaluator first fire, cooldown silence, independent tools, resolution once, severity escalation, re-fire after cooldown, 7-day prune, 2,000-entry cap and damaged state recovery; the timer hook source.
- `console/tests/events-extension.test.ts` and `console/tests/host-smoke.test.ts` now expect 23 `events/list` types including `tool.alert` and `tool.alert.resolved` (no assertion removed or weakened).
- `console/scripts/test-plan.mjs` gets `tsx tests/r610-tool-alerts.test.ts` in `PLAN` and shard 4 (`test-plan.test.ts`: 8 pass, 0 fail).

## 5. CI on the exact SHA

| Workflow | Run | Result |
| --- | --- | --- |
| CI | 53204421974 | success, 34/34 jobs |
| Distribution | 53204421945 | success |
| Server startup and memory gate | 53204422042 | success |
| Site version | 53204422046 | failure: `Page against the repository` (live site HTTP 429), `Proof freshness and live build` (no R610 proof at that SHA + live build HTTP 429); `Deploy production site` skipped |
| Lighthouse | 53204421938 | failure: `Scores against the budget` (live site HTTP 429); `Scores against the mobile budget` skipped |

Earlier commit `e5b29f15` failed `Operator console suites (1/4)` (`features-data --check`: events.md table had 14 rows instead of 12), `Operator console suites (2/4)` (`host-smoke.test.ts` expected 21 event types) and `Root site` / `Root site browser E2E` (same `features-data` gate in `bun run build`); fixed in `029dcaa2`.

## 6. Local gates

- `console`: `npx tsc --noEmit`, `r610-tool-alerts.test.ts`, `trace-anomaly.test.ts`, `events-extension.test.ts`, `console-views.test.ts`, `self-improvement.test.ts` (`ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`), `site-start-data.test.ts`, `scripts/i18n-build.mts --check`, `npm run i18n:gate`.
- Root: `node scripts/features-data.mjs --check`, `node scripts/check-screenshots.mjs --check` (hero manifest unchanged; R610 touches no console UI path), `node console/scripts/check-proof-freshness.mjs` pass locally on the proof commit.
- `agent-env-mcp-server`: `npm run verify:docs` and `npm run verify:hosting -- --docs-only` pass.

## 7. Not in this round

No new webhook transport, no ack/snooze UI and no new i18n key. Per-tool alert rules use the existing `trace-anomaly` engine and event store.
