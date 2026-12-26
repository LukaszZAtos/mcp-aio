# R519: tool behaviour audit, per-tool alerts and console panel

## What was added

- **Research:** `console/docs/research/round-r519-mcp-gateway-observability.md`.
  Sources from 2026: Vercel Observability MCP (2026-12-16, 2026-12-02),
  Flowlines MCP monitoring (2026-10-22), Azure API Management, Google Cloud MCP
  monitoring, WSO2 MCP monitoring (2026-08-24), Kong AI Gateway OTel metrics,
  Last9 OTel MCP monitoring (2026-10-19), Databricks MCP tool metrics
  (2026-10-28). It lists what operators watch (errors per tool, P50/P95/P99,
  response size/tokens, trend, low-noise anomalies, ownership) and why the
  reused thresholds fit a low-volume local console: error-rate surge >= 40%
  with >= 5 errors; P95 regression >= 2.5x baseline P95 with >= 5 samples on
  both sides and recent P95 >= 500 ms; 60 min window vs previous 60 min.
- **Read model:** `console/agent-env-mcp-server/src/lib/tool-observability.ts`
  (`buildToolObservability`, format `mcp-aio-tool-observability-v1`). Reads
  existing `TraceStore` events through the access-filtered trace store (limit
  5000); no new store, cache or background job. Per tool: calls, errors, error
  rate, p50/p95/p99 ms, average/max payload bytes (`outputBytes`, then
  `outputChars`, then `resultTokens * 4`), last call, trend against the previous
  window and per-tool alerts. Supports `name` (substring, case-insensitive),
  `group`, `sort`, `order`, `limit` (1–100, default 25), `offset` and
  `windowMinutes` (1–1440, default 60), with `paging`, `facets.groups`,
  `summary` and `window`.
- **Endpoint:** `GET /api/observability/tools` in `console/server.ts`, guarded
  by `requireScope('traces:read')` and the same `ownerAccessFor(req)` ownership
  as `/api/traces`. No token -> 401 `AUTH_TOKEN_MISSING`; wrong scope -> 403
  `AUTH_SCOPE_REQUIRED`; operator (`admin`) sees all calls including
  unattributed rows; a plain token sees only its own `tokenId` rows.
- **Alert:** existing `analyzeTraceAnomalies` tool findings (`subjectType:
  'tool'`, `error_rate_surge`, `latency_regression`) are exposed both as a
  top-level `alerts` list in the read-model response and on each `tools[].alerts`
  row for the console badge. No new notification channel, no changes to
  `trace-anomaly` thresholds.
- **Panel:** `console/src/views/CallHealthView.tsx` adds the tool behaviour
  audit in the existing Call health view: anomaly alert list, name/group/sort
  filters, compact table (calls, errors, error %, p50/p95/p99, avg/max payload,
  last call, trend, alert badge) and paging. Retro terminal classes, no new
  dependency. 37 new `toolObs.*` strings in `console/scripts/i18n-base.json`
  plus partials in `i18n-de/es/fr/uk`; catalogs rebuilt.
- **Tests (existing suites only):**
  - `console/tests/trace-anomaly.test.ts`: pure read model — default sort,
    percentiles, payload chars fallback, trend, paging, name/group filters, sort
    by errors, per-tool alert (`fs_read`: 5/6 errors -> high `error_rate_surge`)
    and top-level alert list.
  - `console/tests/console-views.test.ts`: real console server — operator sees
    all tools, token A sees only its failing `fs_read` (calls 6, errors 5,
    errorRate 0.833, p50 300, p95/p99 600, avg/max payload 2000, previous calls
    1, delta 500%, one alert), token B sees only its `memory_list` and no alert,
    paging (`limit=1&offset=1`), name+group filter, group filter, 401 without
    token, 403 with `mcp:call` token.
- **Docs/site:** `console/docs/tool-observability.md`, links in
  `console/docs/README.md`, `console/CHANGELOG.md` under Unreleased, one
  hardening point in all 6 `src/i18n/copy/lazy-*.ts` languages (PL uses
  `\uXXXX`, apostrophes `’`), `src/build-id.ts` refreshed with
  `node scripts/build-id.mjs --write`.

## Gate results

| Gate | Result |
| --- | --- |
| `cd console && npx tsc --noEmit` | PASS |
| `cd console && npx tsx tests/trace-anomaly.test.ts` | PASS |
| `cd console && npx tsx tests/console-views.test.ts` | PASS |
| `cd console && npx tsx scripts/i18n-build.mts --check` | PASS (8149 keys, 0 gaps) |
| `cd console && npm run i18n:gate` | PASS (122 UI files + server files, 109 allowlisted) |
| `cd console && npm run security:scan` | PASS high=0, medium=123, poisoningBlocking=0, surfacePin=match |
| `npm run check:facts` (root) | PASS 0.1.75, 397 tools / 53 groups / 20 hosts / 88 suites / 7 profiles |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS 29 files, 171 links |
| `node scripts/build-id.mjs --check` | PASS (`61c8a8cbf51b67fc`) |
| `git diff --check` | PASS |
| `cd console && npm test` | Partial: every suite up to `site-accuracy-data` passed (including `console-views`, `state`, `audit`, `lazy-tools`, `usage-learning`, site data suites), then the run stopped with `ERR_MODULE_NOT_FOUND: Cannot find package 'react' imported from src/i18n/index.tsx`. Cause: the root workspace has no `node_modules` and no root lockfile in this VM; `react` is a site dependency, not a console dependency. Same known environment failure as earlier rounds; full log `/tmp/r519-npm-test.log` (not committed). |

### `npm test` note

No test assertion failed before the missing root `react` package. The two
changed suites were also run directly and passed (`trace-anomaly.test.ts`,
`console-views.test.ts`).

## Constraints kept

- No tool added or changed; `tools/list` bytes, descriptions, surface snapshot
  and profile prefixes untouched. `security:scan` reports `surfacePin=match`
  and `surfaceManifest=match`.
- No threshold, lighthouse, budget, gate or suite count changed (88 suites).
- No new test file; regressions appended to two existing suites.
- No version bump, tag, publish or force push.
