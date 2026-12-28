# SEP-2243 Mcp-Method and Mcp-Name header logging (R550)

The modern Streamable HTTP transport sends `Mcp-Method` and `Mcp-Name` headers
alongside the JSON-RPC request body. R550 captures both headers at the `/mcp`
boundary without removing or changing the body fields:

- `server.ts` stores them on `McpRequestState` (`mcpMethodHeader`,
  `mcpNameHeader`).
- `runWithMcpRequestState` puts them into `requestStorage.headers`
  (`request-storage.ts`), available to the runtime and libraries.
- `currentMcpHeaderFields()` adds `mcpMethodHeader` and `mcpNameHeader` to:
  - every tool call trace `meta` (including session-budget, token-budget,
    rate-limit, loop-guard and agent-limit refusal traces);
  - `tools/list` trace `meta`;
  - every structured log line (`structured-log.ts`), beside the existing
    `method`/`tool` body fields, for example
    `"mcpMethodHeader":"tools/call","mcpNameHeader":"memory_list"`.

Metering limits keep the JSON-RPC body tool name as before and carry both
headers in the same rate-limit/token-budget trace and log record, so an
operator can compare the header values with the body method and tool name.
The `/api/traces` endpoint returns the fields in `event.meta`.

Test: `tests/mcp-headers.test.ts` (successful call trace, rate-limit refusal
trace with `meta.rateLimit`, structured log lines). Proof:
`console/docs/proof/r550-audit.md`.
