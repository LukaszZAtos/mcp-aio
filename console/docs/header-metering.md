# Header-keyed metering and export (R583)

R583 adds a SEP-2243 `Mcp-Method` / `Mcp-Name` dimension to the existing tool
metering. It reuses trace events and the existing token-budget counters; there
is no new store, dependency, MCP tool or blocking path.

## Attribution on every call

For each request the HTTP route resolves the method and tool name:

| Situation | Effective method / name | Source |
| --- | --- | --- |
| `Mcp-Method` / `Mcp-Name` present and matching the JSON-RPC body | header values | `header` |
| Headers absent (legacy/headerless clients) | JSON-RPC body method and tool/resource name | `body-fallback` |
| A present header disagrees with the body (log-only mode allows it) | original header values, while the body still executes | `header-mismatch` |

The original header/body values are kept before log-only mode rewrites the
request headers for downstream validation. Trace events carry top-level
`mcpMethod`, `mcpName`, `mcpAttribution`, `mcpHeaderMismatch`, `mcpHeaderMethod`,
`mcpHeaderName`, `mcpBodyMethod`, `mcpBodyName` and `costUsd`, plus the same
values under `meta.mcpMetering*` names used by structured logs. A header/body
mismatch stays a separate counter: `summary.mismatch.traced` counts dispatched
mismatch calls once, `summary.mismatch.rejected` adds mismatches rejected with
HTTP 400 before dispatch, and `total` sums them without counting a log-only
mismatch twice.

Token budgets charge the same counters as before (calls, tokens, USD, limits
and hard cutoffs are unchanged), and additionally record bounded `byMethod` and
`byName` buckets on the existing token-budget counter. These buckets are
visible in `/api/token-budgets` snapshots and persisted with the existing
window state; a mismatch increments the bucket's `mismatches` count.

## Read model and export

`buildHeaderMeteringReport` in
`console/agent-env-mcp-server/src/lib/header-metering.ts` builds the read model
from existing trace events over the visible access scope (operator sees all;
a normal token sees only its own events):

- Grouped rows: key id, method, name, source, calls, errors, tokens, result
  tokens, estimated USD cost, mismatch count, duration sum, p50/p95 and last
  call; sorted by calls, tokens and key names.
- Aggregates `byMethod` and `byName`, plus bounded cardinality
  (`HEADER_METERING_MAX_GROUPS = 500`; overflow is explicit in
  `summary.overflow`).
- Filters: `method`, `name` (alias `tool`), `tokenId`/`keyId` (operator only),
  `from`/`to` timestamps and `limit` (default 1,000; maximum 5,000 rows).
- CSV and JSON export with an export version header
  `X-MCP-AIO-Export-Version: 1`; JSON also carries `exportVersion: 1` and CSV
  repeats `export_version=1` in every row. CSV cells are quoted and guarded
  against spreadsheet formula prefixes (`= + - @ tab CR`).

Endpoints (scope `traces:read`, no-store):

- `GET /api/metering/headers?format=json|csv&method=&name=&tokenId=&from=&to=&limit=`
- alias `GET /api/mcp/headers/metering` with the same parameters.

Response headers include `X-MCP-AIO-Export-Version`, `X-MCP-AIO-Row-Limit` and
`X-MCP-AIO-Rows-Truncated`. Invalid format, time bounds or limit return HTTP
400; CSV downloads use `mcp-metering-headers-<date>.csv`.

## Console UI

The Costs view (metering) renders `HeaderMeteringPanel` (`data-header-metering`):
method and name filter inputs (`data-metering-filter-method`,
`data-metering-filter-name`) with Filter/Clear buttons, CSV and JSON export
buttons, a Polish pluralized summary (`r583.metering.summary.*`), a separate
mismatch indicator (`data-header-metering-mismatches` with
`r583.metering.mismatches.*`), the export version label, and the table columns
Method, Tool name, Source, Calls, Errors, Tokens, Cost USD, Mismatches
(`data-header-metering-table`). Labels are translated in all six console
languages (8,993 keys, 0 gaps).

## Tests and proof

`console/tests/r583-header-metering.test.ts` runs a real server in log-only
mismatch mode and covers: matching headers keyed by header; missing headers
falling back to the body; a header/body mismatch visible in traces, the
mismatch counter, and budget attribution; and JSON/CSV export with method/name
filter, row limit and export version. Proof: `console/docs/proof/R583-audit.md`.
