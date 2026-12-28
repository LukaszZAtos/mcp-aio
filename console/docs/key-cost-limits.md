# Per-key cost limits with hard cutoff (R550)

Per-token period budgets (`TokenBudgetStore`, `tokens.json -> budget`) now cover
three dimensions on each key:

- **calls** (`limitCalls`, new in R550);
- **tokens** (`limitTokens`);
- **cost in USD** (`limitUsd`, using the configured or shipped model rates).

Any one limit is enough. `warningPct` defaults to **80**. New budgets default
to `mode: "enforce"`: at 100% the key is cut off hard. `mode: "report"` stays
available for observation-only budgets and is still accepted explicitly.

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

## API

- `PUT /api/token-budgets/:tokenId` (or `PUT /api/tokens/:id/budget`) accepts
  `{ period, limitCalls?, limitTokens?, limitUsd?, warningPct?, mode? }`.
- `DELETE /api/tokens/:id/budget` clears the budget and counters.
- `GET /api/token-budgets` returns the rows and default mode/warning.

Every create, update and delete is written to the configuration audit trail.
Tests: `tests/key-cost-limits.test.ts` and `tests/token-budget.test.ts`. Proof:
`console/docs/proof/r550-audit.md`.
