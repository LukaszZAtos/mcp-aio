# Bridge trust policy enforcement on MCP bridge calls (23 December 2026)

The bridge trust policy (`BridgePolicyStore`) sets, per bridged MCP server:

- `allowedTools` / `deniedTools` (glob patterns, denied wins),
- `allowedEgressFields` with `egressMode` `reject` or `strip`,
- `maxCallsPerWindow` and `windowMs`,
- `timeoutMs`,
- `circuitBreaker` thresholds and cooldown.

Before this fix the policy was evaluated only by the console REST route
`POST /api/mcp-bridge/servers/:id/call`. The MCP tool `mcp_bridge_call` and
dynamically mounted `bridge_*` tools called the bridge service directly, so a
policy set by an operator did not apply to agent tool calls.

Now every MCP bridge call path goes through `runWithBridgePolicy`:

1. `evaluateCall` checks the allowlist, denied tools, egress fields, call
   budget and circuit state before any network or process work.
2. Only the sanitized arguments are passed to the upstream server.
3. The call is bounded by the policy `timeoutMs`.
4. Success or failure is recorded with `recordOutcome`, so the circuit breaker
   opens after repeated failures.

Denied calls return an error with code `BRIDGE_POLICY_<CODE>` (for example
`BRIDGE_POLICY_TOOL_NOT_IN_ALLOWLIST`, `BRIDGE_POLICY_EGRESS_FIELD_BLOCKED`,
`BRIDGE_POLICY_CIRCUIT_OPEN`) and never reach the bridged server.

The console REST route keeps its own richer handling (traces, context guard,
redaction) and does not call the helper, so its call budget is not counted
twice.

Proof: `console/docs/proof/r484-bridge-policy-mcp.md`.
