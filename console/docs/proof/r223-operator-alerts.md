# R223 / T4 (G4) — Operator alerts, token/cost telemetry and forecast

Date: 2026-12-18. Branch: `main`. Version: 0.1.72 (no bump; 387 tools / 52
groups / 88 suites / 7 profiles unchanged).

## What was added

1. **Optional Events alert types** (`budget.warning`, `budget.exceeded`,
   `slo.warning`, `slo.critical`) in `console/agent-env-mcp-server/src/store/events.ts` and
   `console/agent-env-mcp-server/src/lib/events-extension.ts`. Existing signed webhook delivery, SSRF checks,
   redaction, retry policy and rate limits are reused; webhooks stay disabled by
   default and no email/Slack sender is added.
   - One budget warning and one budget exceeded event per threshold per budget
     window. Threshold markers (`alertedWarning`, `alertedExceeded`) live in
     the durable budget counter and reset with the window. A denied call after
     a lowered limit uses `claimAlert` so it also fires once.
   - Budget event data: short derived label `tokenRef` (`tok_<8 hex>`), period,
     mode, threshold, state, used/limit tokens and USD, percentages, calls,
     window start/end, reset time, short `detail` and `forecast`. No raw token
     id, prompt, arguments, result content or secret. Budget events are owned
     by the token.
   - SLO changes are computed in `console/agent-env-mcp-server/src/product/slo-alerts.ts` from the 7-day product
     metrics window, compared with `$AGENT_ENV_HOME/slo-alert-state.json` under
     a lock, aggregated into one `slo.warning` or `slo.critical` event per
     change set (new, severity changed, resolved; worst severity wins) with
     stable `SLO_<METRIC>_<SEVERITY>` codes and numeric values only. Identical
     re-evaluation emits nothing. SLO events are shared (`ownerId: null`).
   - Evaluation runs on `/api/product/metrics`, the `product_metrics` tool and
     a 5-minute background timer (skipped with `disableScheduler`, cleared in
     `stopBackground`).
2. **Clients without Events**: read-only resource `agentenv://alerts`
   (`resources.ts`, subscribable in `console/agent-env-mcp-server/src/lib/resource-subscriptions.ts`) returns
   the last 7 days of budget/SLO alert events and per-token budget snapshots
   with forecast. Only an operator (admin) caller or a stdio session without a
   token can read or subscribe; non-admin tokens are refused. On a new alert
   the server broadcasts `notifications/resources/updated` (URI only) through
   `onAlertResourceUpdated` to modern buses and subscribed legacy sessions.
3. **Forecast**: `console/agent-env-mcp-server/src/lib/token-period-budget.ts` adds `forecast` to every
   `TokenBudgetSnapshot` (basis `current_rate`, burn rates per day, projected
   tokens/USD, `daysToLimit`, `projectedExceeded`, note) using the same pricing
   and window math as the charge. The warning/exceeded message and alert event
   carry the forecast; `/api/token-budgets`, `/api/costs` and the new route
   expose it.
4. **OpenTelemetry**: `console/agent-env-mcp-server/src/lib/otel.ts` adds span attributes `mcp.profile`,
   `token.label`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`,
   `mcp.cost.usd_estimated`; cumulative sums `mcp.tokens.used` and
   `mcp.cost.usd` (attributes `gen_ai.tool.name`, `mcp.profile`,
   `token.label`); and gauge `mcp.budget.state` (attributes `budget.state`,
   `budget.period`, `mcp.profile`, `token.label`, value used percent) emitted
   on budget charge and denial. `mcp.server.operation.duration` stays the first
   metric and no request is added when OTel is disabled. No content or secret
   enters attributes.
5. **Admin-only read**: new `GET /api/operator-alerts` (scope `admin`) returns
   recent alert events + the same token budget rows as `/api/token-budgets`
   with forecast; non-admin gets 403.
6. **Docs**: runbook section 58 in English (`console/docs/operator-runbook.md`),
   `console/CHANGELOG.md` entry under 0.1.72, Events table in
   `console/docs/events.md`, ten-type count in `console/docs/host-smoke.md`.

## Deferred

- Console UI for alerts/forecast (costs card or panel, 6 languages, 8 themes,
  axe/overflow checks) is deferred because R220 was changing
  `console/src/views/`, console i18n and the site at the same time. The read
  path is `GET /api/operator-alerts`, `/api/token-budgets`, `/api/costs` and
  `agentenv://alerts`.
- No real email/Slack notification channel (D8 optional; webhooks and resource
  notifications cover delivery).

## Tests and evidence

- `console/tests/token-budget.test.ts`: existing R210 tests unchanged and
  passing; new R223 section:
  - first budgeted call crosses warning + exceeded -> one `budget.warning` and
    one `budget.exceeded` webhook delivery, HMAC-SHA256 `v1,...` signature
    verified with the one-time `whsec_...` secret, event payload has
    `tokenRef = tok_<8 hex>`, no raw token/id, no arguments/prompt/content/
    secret, forecast present; refused second call adds no delivery (counts stay
    1/1);
  - forecast in `_meta.tokenBudget`, `/api/operator-alerts` and
    `agentenv://alerts`;
  - `/api/operator-alerts` returns 403 for a non-admin token and 200 for admin
    token and admin session; non-admin token cannot read `agentenv://alerts`,
    admin can (no raw token id in resource text);
  - SLO: warning new -> one `slo.warning`; repeat -> none; escalation -> one
    `slo.critical`; resolution -> one `slo.warning`; no free message text;
  - OTel: `mcp.server.operation.duration` stays metrics[0], `mcp.tokens.used`
    and `mcp.cost.usd` sums and `mcp.budget.state` gauge with exact attribute
    sets, span usage/cost attributes, no prompt/secret content.
- `console/tests/events-extension.test.ts` and `console/tests/host-smoke.test.ts`:
  expected event type list and paging count updated from 6 to 10 (cursor loop
  covers every type once).
- `npx tsx tests/token-budget.test.ts` -> exit 0.
- `npx tsx tests/events-extension.test.ts` -> exit 0.
- Full `npm test` in `console/`: see gate log below (all suites listed).
- `npm run lint` -> exit 0; `npm run build` -> exit 0; `npm run i18n:gate` ->
  exit 0 (no UI files changed); `npm run security:scan` -> high=0; `npm run
  check:facts` -> 0.1.72, 387 tools in 52 groups, 88 suites, 7 profiles;
  `npm run verify:docs` (repo root `agent-env-mcp-server/`) -> exit 0.

## Notes

- No new MCP tools, no scoring/ranking changes, no rules keyed by tool ID or
  name, no 429/`Retry-After` change for existing limits.
- Files added: `console/agent-env-mcp-server/src/lib/operator-alerts.ts`,
  `console/agent-env-mcp-server/src/product/slo-alerts.ts`,
  `console/docs/proof/r223-operator-alerts.md`.
