# Shared bridge policy store — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `9cf9dc1b`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

`BridgePolicyStore` persists policies in `bridge-policies.json`, but keeps
call-budget windows and circuit-breaker state in memory (`windows`, `circuits`
maps). Two instances were constructed for the same home:

- `console/server.ts` created `const bridgePolicyStore = new
  BridgePolicyStore(stores.config.home)` for `/api/mcp-bridge/...`;
- `runtime.ts` created another inside `buildMcpServerInstance` for live MCP
  bridge calls and mounted bridge tools.

Two instances observing the same policy file return divergent in-memory
state: a circuit opened by `POST /api/mcp-bridge/servers/:id/call` or a live
bridge tool did not block the other path, `POST .../circuit/reset` did not
clear the live circuit, `GET /api/mcp-bridge/health` missed runtime failures,
and per-window call budgets were double-counted across paths.

## 2. Fix

- `runtime.ts`: added `bridgePolicyStore: BridgePolicyStore` to
  `UnifiedStores`, constructed once in `createUnifiedStores`, and changed
  `buildMcpServerInstance` to use `stores.bridgePolicyStore`.
- `server.ts`: removed its local constructor and uses
  `stores.bridgePolicyStore` for health, policy, evaluate, reset and call
  routes.
- `console/tests/bridge-policy.test.ts`: section 7 reads both sources and
  asserts the console source has no `new BridgePolicyStore(` while runtime
  has exactly one, guarding the shared wiring.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/bridge-policy.test.ts
PASS bridge-policy tests (wildcards, egress canary reject/strip, allowlist/deny precedence, budget 429, circuit breaker, persistence, health, shared store wiring)
(exit 0)
```

## 4. Limits

Policies were already persisted and readable across instances; the fix makes
the in-memory budget/circuit state consistent for the HTTP API, the MCP server,
and mounted bridge tools in one process. Multiple processes sharing a home
still have independent in-memory circuit state (as with the loop guard). No
thresholds, tool counts, profiles, suites or version changed.
