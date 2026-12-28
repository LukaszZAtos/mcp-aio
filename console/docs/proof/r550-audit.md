# R550 audit — description approval gate, per-key hard limits, config audit trail and SEP-2243 header metering

Date: 2026-12-27. Version stays **0.1.75** (no `npm publish`, no tags, no force
push). Base: `main` after R549 (`a598f5b7`). Four hard security scopes delivered
with one regression test per point.

## 1. Approval gate for new or changed tool descriptions

Files: `agent-env-mcp-server/src/lib/tool-description-guard.ts`,
`store/tool-description-gate.ts`, `runtime.ts`, `server.ts`,
`src/components/ConfigAuditPanel.tsx`.

- Scanner detects prompt injection (poisoning scanner + untrusted signals),
  hidden zero-width/bidi/Unicode-tag/control characters, homoglyphs
  (mixed-script/confusable words), and obfuscation (base64-encoded injection,
  split-word phrases, escape-heavy descriptions). Pure and deterministic;
  SHA-256 hash per description.
- First full catalogue registration seeds the approved baseline (397 clean
  tools). Later new tools and changed descriptions create pending records,
  `new_tool` / `description_changed` / `suspicious_description` alerts and log
  lines; a clean new tool is allowed with the alert, while a changed or
  suspicious description blocks.
- In `enforce` mode (default) a changed or suspicious pending description blocks every call with
  `TOOL_DESCRIPTION_APPROVAL_REQUIRED` before validation/handler. The pending
  record and the refusal body include the full invocation arguments, session,
  token, agent and time — not just the tool name.
- `log-only` mode (`AGENT_ENV_TOOL_DESCRIPTION_GUARD` or
  `PUT /api/tool-description-gate/config`) records `log_only_would_block` and
  allows the call (AWS AgentCore observe mode).
- Operator approval removes the pending record and allows the tool; rejection
  keeps the block. Both are written to the config audit trail.
- Console lazy panel shows pending descriptions, findings, new/previous
  descriptions, full invocation parameters, alerts and the mode toggle.
- Test result: `PASS tool description gate: scanner+store+server pending=1 approvedCount=397`.
  The test covers scanner classes, store baseline/new-tool/changed/log-only/
  approval, a real server restart with a changed trusted hash, full arguments in
  the refusal and pending record, config audit and mode toggle.

## 2. Per-key cost limits with hard cutoff

Files: `agent-env-mcp-server/src/lib/token-period-budget.ts`, `runtime.ts`,
`server.ts`, `src/views/CostsView.tsx`.

- Budget dimensions: `limitCalls` (new), `limitTokens`, `limitUsd`.
  `normalizeTokenBudgetConfig` accepts any one or more; `warningPct` defaults
  to 80; new budgets default to `mode: "enforce"` (hard cutoff), explicit
  `mode: "report"` stays available.
- Snapshot: `calls`, `limitCalls`, `remainingCalls`, `usedCallsPct`, max
  `usedPct` across calls/tokens/USD, warning at 80%, `state: stop` with
  `exceededBy: calls|tokens|usd` at 100%, `blocked: true` in enforce.
- Refusal: HTTP 429 + `Retry-After`, `TOKEN_BUDGET_EXCEEDED` with a clear
  message naming calls/tokens/USD and `hard cutoff at 100%`, `_meta.tokenBudget`,
  trace error with headers and `budgetStop: true`, and a structured log line
  `tools/call token budget: ... exceededBy=... calls=5/5 ...`.
- State in the console: Costs view shows calls usage/limit and a calls progress
  bar next to tokens and USD, with warning/stop state.
- State in `GET /api/observability/tools`: admin-scoped `keyCostLimits` with
  configured rows (`state`, `warning`, `hardCutoff`, `budget`, `snapshot`) and
  `summary` (`configured`, `ok`, `warning`, `stopped`, `hardCutoff`);
  non-admin callers get `restricted: true` and empty items.
- Test result: `PASS key cost limits: warning=80% calls=5/5 hardCutoff=429 observability=stopped`.
  Existing `tests/token-budget.test.ts` passes with the new default mode
  `enforce` (it already tested warning, hard stop, report mode, USD and
  restart).

## 3. Configuration audit trail

Files: `agent-env-mcp-server/src/store/config-audit.ts`, `server.ts`,
`src/components/ConfigAuditPanel.tsx`.

- Append-only `$AGENT_ENV_HOME/config-audit.jsonl`; each entry has id, time,
  actor, actorRole, category, action, target, before, after, note.
- Instrumented changes: key create/revoke (no plaintext token), policy
  create/update, per-key budget create/update/delete, tool description guard
  mode flag, trusted description approve/reject.
- `GET /api/config-audit` (admin scope) with limit/category/target/actor
  filters; console panel displays the trail next to the description approval
  queue.
- Test result: `PASS config audit: entries=8 categories=key,limit,policy,flag actor=env-admin`.
  Trusted description approval audit is additionally asserted in
  `tests/tool-description-gate.test.ts`.

## 4. SEP-2243 Mcp-Method / Mcp-Name headers in call logs and metering

Files: `server.ts`, `agent-env-mcp-server/src/lib/request-storage.ts`,
`lib/structured-log.ts`, `lib/tracing.ts`, `runtime.ts`.

- `/mcp` captures `Mcp-Method` and `Mcp-Name` into `McpRequestState` and the
  shared request storage beside the JSON-RPC body method/tool.
- Added as `mcpMethodHeader` and `mcpNameHeader` to successful and error tool
  traces, `tools/list` traces, budget/rate-limit/loop-guard/agent-limit refusal
  traces, and every structured log line.
- Rate-limit and token-budget metering records carry both headers beside the
  body tool name; trace `meta.rateLimit` / `meta.tokenBudget` stays intact.
- Test result: `PASS MCP headers: Mcp-Method/Mcp-Name in trace meta, rate-limit metering and structured logs`.

## Regression tests and plan

- `console/tests/tool-description-gate.test.ts`
- `console/tests/key-cost-limits.test.ts`
- `console/tests/config-audit.test.ts`
- `console/tests/mcp-headers.test.ts`

All four suites are in `scripts/test-plan.mjs` shard 4 at the end of the plan
(now 100 commands). `tests/test-plan.test.ts` passes 8/8.

## Round gates

| Gate | Result |
| --- | --- |
| `npx tsc --noEmit` (console) | 0 errors |
| `npx tsx tests/tool-description-gate.test.ts` | PASS pending=1 approvedCount=397 |
| `npx tsx tests/key-cost-limits.test.ts` | PASS warning=80% calls=5/5 hardCutoff=429 observability=stopped |
| `npx tsx tests/config-audit.test.ts` | PASS entries=8 categories=key,limit,policy,flag |
| `npx tsx tests/mcp-headers.test.ts` | PASS trace, rate-limit metering and logs |
| `npx tsx tests/token-budget.test.ts` | PASS with default mode enforce |
| full `npm test` | PASS: 100 commands in 691 s (exit 0), including the four new suites |
| `npm run i18n:gate` (console) | OK: 128 UI files + server files, 109 allowlisted texts, 4 allowlisted paths |
| `npm run security:scan` (console) | high=0, medium=126, 518 files, surfacePin=match, surfaceManifest=match |
| `npm run verify:generated` (console) | PASS: 22/22 artifacts fresh |
| `npm run check:facts` (root) | match: 0.1.75, 397 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles |
| `node agent-env-mcp-server/scripts/verify-docs.mjs` (root) | PASS: every link, anchor and number matches |
| `node scripts/chunk-report.mjs --check-budget` (console) | PASS: 53/53 routes; `call-health` 138 854 B <= 139 799 B; `reflections` 144 829 B <= 150 363 B |
| `node scripts/build-id.mjs --write/--check` (root) | written `23370582c200521c`, then `--check` PASS |
| `npm run check:screenshots` (root) | PASS after capture-hero for the R550 UI commit |
| root `npm run build` | PASS (vite build, postbuild, inline-css, check-images, check-budget) |

Tool surface after R550: still 397 tools in 53 groups; no new runtime
dependency; tool schemas and `tools/list` remain unchanged. New persisted files
in `AGENT_ENV_HOME`: `tool-description-gate.json`, `config-audit.jsonl`.
Console i18n added 34 keys (`r550.guard.*`, `r550.audit.*`,
`costs.tokenBudgets.calls*`) in six languages; root site point added in six
languages.

## CI

Pushed to `main`: `c0bc5d4f` (R550 feature, tests, docs, proof), `ca2fa5d4`
(localized hero screenshots, final build id `23370582c200521c`) and `1c4c762c`
(product checked date from the midnight build). CI run **52199427044** on
`1c4c762c` completed with **32/32 jobs success** (all four console test shards
including the four new test files, typecheck/gates, widths, dependency/surface
scan, container image, root site and context-cost checks). No
`actions/checkout` stall occurred, so no `workflow_dispatch` rerun was needed.
A later docs-only commit `1d63eca5` hit a flaky `Official client
interoperability` timeout after the client timeout (the upstream abort counter
stayed at zero); the gate blocked a rerun, so a fresh commit started a new
attempt.
