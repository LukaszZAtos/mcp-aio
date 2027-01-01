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

## R590 admin overview and Costs panel

R590 adds `GET /api/metering/headers/overview` with `traces:read` and admin
scope (a non-admin token gets 403). It accepts `period=24h|7d|30d|all` or
`from`/`to`, `method`, `name` and `limit`, and returns:

- `report` fields spread at the top level (`summary`, `byMethod`, `byName`,
  `rows`, `paging`) with `summary.missingHeaders`, `byMethod[].missingHeaders`
  and `byName[].missingHeaders` counting `body-fallback` calls separately;
- `methodBreakdown` buckets `tools/call`, `tools/list`, `resources/read` and
  `other` with calls/requests, errors, tokens, cost USD, missing headers,
  mismatches, rejected and the raw methods in `other`;
- `topTools.byCalls` and `topTools.byCost` (up to ten tools by real trace calls
  and cost), plus `period` with the applied key and ISO bounds;
- `policy` with mode (`error`/`log-only`), requests, with-headers, missing
  headers, mismatches, method/name mismatches, log-only allowed, rejected,
  traced mismatches, rates, error count and `auditLink: /?view=audit`;
- `auditExamples`: up to 10 recent trace events with state
  `missing-header` or `mismatch`, method, name, tool, key id and audit link.

## R601 -32020 rejection counter

R601 makes fail-closed missing modern `Mcp-Method`/`Mcp-Name` rejections part
of the real overview counters: the request is recorded before response with
`mismatch: true`, the missing side flagged as a method/name mismatch, and
`rejected` incremented in the compatibility snapshot. The overview API exposes
the total in `policy.rejected` (and `summary.mismatch.rejected`, with
`summary.mismatch.total = traced + rejected`); method buckets carry their
per-method `rejected` counts. `HeaderMeteringPanel` renders a dedicated
`-32020 · Rejected: N` badge beside the R590 mismatch/missing badges
(`data-header-metering-rejected32020`) and repeats `-32020 Rejected: N` in the
policy line (`data-policy-rejected`), taking the value from the real API
response. Existing six-language `r590.metering.rejected` labels are reused
(9,193 keys unchanged). Test: `console/tests/r601-sep-2792-mismatch-cache.test.ts`.

The Costs view renders `HeaderMeteringPanel` (`data-header-metering`). It calls
the admin overview, hides itself completely on 403, and shows a period select
(`data-metering-period`), method/name filters, CSV/JSON export, summary and
separate mismatch/missing-header badges, the compact method breakdown table
(`data-metering-method-breakdown`), top tools by calls and cost
(`data-metering-top-calls`, `data-metering-top-cost`), the policy block
(`data-metering-policy`) with missing-header/mismatch counts, rejected count,
audit examples link (`data-metering-audit-link`) and latest examples, plus a
collapsible detail table. Six-language labels (`r590.metering.*`) use Polish
plural forms; the console has 9,086 keys, 0 gaps.

## Tests and proof

`console/tests/r583-header-metering.test.ts` runs a real server in log-only
mismatch mode and covers: matching headers keyed by header; missing headers
falling back to the body; a header/body mismatch visible in traces, the
mismatch counter, and budget attribution; and JSON/CSV export with method/name
filter, row limit and export version. `console/tests/r590-header-metering-overview.test.ts`
covers metric growth per method and name, missing header not breaking the call,
mismatch counted not as an error, period filter, top tools, policy counts and
audit examples, plus 403 for a non-admin token. Proofs:
`console/docs/proof/R583-audit.md`, `console/docs/proof/R590-header-metering-audit.md`.
