# Per-key cost limits with hard cutoff (R550)

Per-token period budgets (`TokenBudgetStore`, `tokens.json -> budget`) now cover
three dimensions on each key:

- **calls** (`limitCalls`, new in R550);
- **tokens** (`limitTokens`);
- **cost in USD** (`limitUsd`, using the configured or shipped model rates).

Any one limit is enough. `warningPct` defaults to **80**. New budgets default
to `mode: "enforce"`: at 100% the key is cut off hard. `mode: "log-only"`
observes without blocking (new in R551), and `mode: "report"` stays available
for legacy observation-only budgets.

## Warning and hard cutoff

`buildTokenBudgetSnapshot` computes `usedCallsPct`, `remainingCalls`,
`limitCalls`, `usedPct = max(tokens%, USD%, calls%)` and `state`:

- `ok` below the warning threshold;
- `warning` at or above `warningPct` (80%);
- `stop` at 100%; `exceededBy` is `tokens`, `usd` or `calls`.

The preflight in `runtime.ts` refuses the call before it runs when the key is
in `enforce` mode and any limit is reached:

- HTTP status 429 with `Retry-After` on `/mcp`;
- tool error code `TOKEN_BUDGET_EXCEEDED` with a clear message naming used and
  limit values for calls, tokens and USD, and saying the tool was not run
  because of the hard cutoff at 100%;
- `_meta.tokenBudget` on the refusal and on normal calls (`state`, `calls`,
  `limitCalls`, `remainingCalls`, `usedCallsPct`, `exceededBy`, `blocked`);
- a structured log line `tools/call token budget: ... exceededBy=... calls=...`
  with the SEP-2243 headers when present;
- a trace error event with the `tokenBudget` meta and `budgetStop: true`.

## State in the console and observability

- Costs view (`console/src/views/CostsView.tsx`) shows a calls box and a calls
  progress bar next to tokens and USD, with the warning/stop state.
- `GET /api/observability/tools` returns `keyCostLimits` (admin callers get the
  full configured rows and a `summary` with `ok`, `warning`, `stopped`,
  `hardCutoff`; non-admin callers get `restricted: true` and empty items).
  Each row carries `state`, `warning`, `hardCutoff`, `budget` and `snapshot`.

## R551 budget editor and scoped limits

- `console/src/components/TokenBudgetEditor.tsx` is a lazy component in the
  Costs view. It edits one key at a time through the existing
  `PUT /api/token-budgets/:tokenId` and `DELETE /api/tokens/:id/budget` routes:
  calls, tokens, USD, period, warning threshold, `enforce`/`log-only` mode and
  per-group or per-model limit rows.
- `groupLimits` maps a tool group name to `{ limitCalls?, limitTokens?,
  limitUsd?, warningPct?, mode? }`; a group row needs at least one limit.
- `modelLimits` maps a model id (from `arguments.model`, `modelId`,
  `targetModel`, `modelName` or `providerModel`, including `options`/`config`/
  `params` nesting) to an override. Blank model fields inherit the tool group
  budget when that group has a limit, otherwise the key budget.
- Server validation returns a readable 400 error, for example
  `Token budget group "memory" must set limitTokens, limitUsd or limitCalls.`
  Every change still goes through `recordConfigAudit` with before/after values.
- Scoped counters are stored beside the key counter as `${tokenId}::group:<name>`
  or `${tokenId}::model:<name>`; `clear` removes the key and its scoped
  counters. Refusals name the scope, for example `Token day budget for group
  "memory" exceeded...`, and carry `scopeType`/`scopeName` in `_meta.tokenBudget`,
  the trace and the structured log line.

## API

- `PUT /api/token-budgets/:tokenId` (or `PUT /api/tokens/:id/budget`) accepts
  `{ period, limitCalls?, limitTokens?, limitUsd?, warningPct?, mode?,
  groupLimits?, modelLimits? }`.
- `DELETE /api/tokens/:id/budget` clears the budget and counters.
- `GET /api/token-budgets` returns the rows and default mode/warning.

Every create, update and delete is written to the configuration audit trail.
Tests: `tests/key-cost-limits.test.ts`, `tests/token-budget.test.ts` and
`tests/r551-budget-editor.test.ts` (editor source, validation, log-only,
group enforcement, model inheritance, config audit). Proof:
`console/docs/proof/r550-audit.md` and `console/docs/proof/r551-audit.md`.
