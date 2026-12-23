# R484 — Bridge trust policy enforced on MCP bridge calls (proof)

Date: 2026-12-23. Repository: `mcp-aio`, branch `main`. Version stays
`0.1.75`; 397 tools in 53 groups, 88 suites, 20 hosts, 7 profiles unchanged.
No new tool, group, dependency, threshold or publish.

## 1. Defect

`BridgePolicyStore` (`console/agent-env-mcp-server/src/lib/bridge-policy.ts`)
stores per-server trust policy: tool allowlist and denied tools, allowed
egress argument fields, call budget, circuit breaker and timeout. Only
`POST /api/mcp-bridge/servers/:id/call` in `console/server.ts` called
`evaluateCall`, `getPolicy(...).timeoutMs` and `recordOutcome`.

`mcp_bridge_call` in `console/agent-env-mcp-server/src/tools/bridge.ts` called
`bridge.callTool(...)` directly, and the dynamically mounted `bridge_*` tools
in `console/agent-env-mcp-server/src/runtime.ts` did the same. An operator who
set `allowedTools: ["read_*"]` or `egressMode: "reject"` on a bridge server
still allowed an agent to call denied tools or send blocked fields.

## 2. Fix

- `console/agent-env-mcp-server/src/lib/bridge-policy.ts`: new exported
  `runWithBridgePolicy(store, input, run)` wrapper. It evaluates the policy,
  passes only `decision.sanitizedArgs` to `run`, enforces the policy
  `timeoutMs`, and records the outcome so the circuit breaker opens on repeated
  failures. A denied call throws `BRIDGE_POLICY_<CODE>: <reason>` and never
  calls `run`.
- `console/agent-env-mcp-server/src/tools/bridge.ts`: `BridgeToolOptions`
  gains optional `guardCall`; `mcp_bridge_call` wraps `bridge.callTool` with it
  for bridged server ids. The `upstream:` path and the existing console REST
  route stay unchanged.
- `console/agent-env-mcp-server/src/runtime.ts`: creates one
  `BridgePolicyStore(stores.config.home)` and uses `runWithBridgePolicy` for
  both `mcp_bridge_call` and every dynamically mounted `bridge_*` tool.
- `console/tests/bridge-policy.test.ts`: new section 6 proves a denied tool
  never reaches the bridge, blocked fields are stripped before the call, a
  failure is recorded, and the circuit opens after repeated failures.

## 3. Verification

```
$ cd console && npx tsx tests/bridge-policy.test.ts
PASS bridge-policy tests (wildcards, egress canary reject/strip, allowlist/deny precedence, budget 429, circuit breaker, persistence, health)
$ cd console && npx tsc --noEmit -p tsconfig.json
(exit 0)
```

## 4. Limits

The console REST route keeps its own policy evaluation and trace/redaction
handling, so it is unchanged. Upstream federation calls (`upstream:*` ids)
have their own SSRF and probe guards and are not bridge servers. Policy
storage format, defaults and REST API are unchanged.
