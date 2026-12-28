# SEP-2243 Mcp-Method and Mcp-Name header logging and cross-check (R550, R551)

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

## R551 cross-check against the JSON-RPC body

Before metering or dispatch, `/mcp` compares a present `Mcp-Method` header
with `body.method` and a present `Mcp-Name` header with `params.name` (or
`params.uri` for `resources/read`):

- a mismatch answers HTTP 400 with JSON-RPC `-32020`,
  `data.code: HEADER_MISMATCH`, `data.mismatch.method` and
  `data.mismatch.name` carrying both header and body values, plus a readable
  message naming both values;
- the same two values are written to a warning log line
  `mcp header/body mismatch: Mcp-Method header=... body=... Mcp-Name header=...
  body=...`;
- matching headers proceed normally: metering, rate-limit and token-budget
  traces keep the JSON-RPC body tool name and the same header values in
  `meta.mcpMethodHeader` / `meta.mcpNameHeader`, so both sides agree;
- clients that send no headers (legacy 2025 clients) skip the check and keep
  working, including `initialize` and `tools/list`.

## R552 configurable mismatch mode

Default mode stays the R551 error: HTTP 400 with `-32020`, `HEADER_MISMATCH`
and both values. Set `MCP_HEADER_MISMATCH_MODE=log-only` (alias
`AGENT_ENV_MCP_HEADER_MISMATCH_MODE`; values `log-only`, `log` or `observe`) to
allow the request instead:

- the warning log still carries both original header and body values and adds
  `(log-only: allowed)`, for example
  `mcp header/body mismatch (log-only: allowed): Mcp-Method header=tools/list
  body=tools/call Mcp-Name header=wrong_tool_name body=memory_list`;
- after logging, the request headers used by downstream SDK validation and
  metering are set to the JSON-RPC body values, so the body tool runs and the
  trace/log metering agrees with the body;
- matching headers and headerless legacy clients behave exactly as before.

Tests: `tests/mcp-headers.test.ts` (R550),
`tests/r551-header-crosscheck.test.ts` (mismatch errors and logs with both
values, matching metering, headerless legacy client) and
`tests/r552-header-log-only.test.ts` (default error, log-only passes with
warning carrying both values). Proof: `console/docs/proof/r550-audit.md`,
`console/docs/proof/r551-audit.md` and `console/docs/proof/r552-audit.md`.
