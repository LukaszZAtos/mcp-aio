# R608: Per-owner limits for external sessions, elevations and the gateway cache

**Functional commits:** `f1623f67f` (feature), `3599fdb8` (hero manifest and build id after the `console/src/types.ts` UI-path touch), `4a8aee872` (newest functional commit: session summary type moved out of `server-core.ts` to keep it below 5000 lines)
**Build ID:** `e4138f61d839f7d8`
**CI status:** NOT fully green on `4a8aee872`. The main `CI` workflow is green (34/34 jobs); the two failures left are the live site answering HTTP 429 to the external build/Lighthouse checks, plus the skipped deploy.

- CI: success for workflow `CI` run 53189270763 on `4a8aee872` (34/34 jobs, including Operator console suites 1/4-4/4, Operator console typecheck and gates, Root site, Root site browser E2E, Node 20/22/24, Official client interoperability); `Distribution` run 53189270704 success (3/3) and `Server startup and memory gate` run 53189270671 success.
- CI not green overall: `Site version` run 53189270824 failed `Page against the repository` (live site `https://mcp-aio.freebuff.site/?site-build-check=1` answered HTTP 429) and `Proof freshness and live build` (this proof did not exist yet at that SHA, and the live build check hits the same HTTP 429); `Lighthouse` run 53189270638 failed `Scores against the budget` (live site HTTP 429 persists after retries). The same live-site HTTP 429 failed these jobs on the previous main `6ca0da9e`.
- Deploy: success not achieved — `Deploy production site` was skipped in run 53189270824 (no `FREEBUFF_SITES_TOKEN`); no deploy success is claimed.

## 1. What landed

Three in-memory tables keep their global caps (200 external sessions, 200 elevations, 500 gateway cache entries) and gain a per-owner cap. An owner is the token id (or `tok_` + bearer hash) for sessions, the agent id when the token belongs to an agent (then token id, then `tok_` + bearer hash) for elevations, and the existing caller identity for the gateway cache.

| Table | Per-owner limit | Soft behaviour (default) | Hard behaviour (`AGENT_ENV_OWNER_LIMITS_HARD=1`) |
| --- | --- | --- | --- |
| External sessions | 10 live named rows per owner (`AGENT_ENV_OWNER_SESSION_LIMIT`) | Evicts that owner's oldest row; other owners untouched | HTTP 429, JSON-RPC `SESSION_LIMIT`, checked before the MCP handler runs |
| Elevations | 5 grants per owner (`AGENT_ENV_OWNER_ELEVATION_LIMIT`) | Evicts that owner's oldest grant; other owners untouched | HTTP 429 `ELEVATION_OWNER_LIMIT` |
| Gateway cache | 100 entries per caller (`AGENT_ENV_OWNER_CACHE_LIMIT`) | Evicts that caller's own least-recently-used entry; global 500 cap unchanged | n/a (always evicts own LRU) |

Session TTL: named rows expire after 30 min idle (`AGENT_ENV_OWNER_SESSION_TTL_MS`, default 1800000, range 60000-86400000); `http_*` rows expire after 5 min. Pruning runs in the `/mcp` pre-handler, in `GET /api/mcp/sessions`, and on the existing 5 s cleanup tick.

- `console/agent-env-mcp-server/src/config.ts`: `ownerLimitConfigFromEnv(env)` with `ownerSessionLimit` 10 (1-200), `ownerSessionTtlMs` 1800000 (60000-86400000), `ownerElevationLimit` 5 (1-200), `ownerCacheLimit` 100 (1-10000), `ownerLimitsHard` false (`1`/`true`/`yes`/`on`).
- `console/agent-env-mcp-server/src/lib/gateway-cache.ts`: policy `maxEntriesPerCaller` (default 100, env `AGENT_ENV_OWNER_CACHE_LIMIT` as fallback), per-caller LRU eviction, `callerEvictions` stat, constructor option `{ maxEntriesPerCaller }`; `runtime.ts` passes `cfg.ownerCacheLimit`. `PUT /api/operator/gateway-cache` accepts `maxEntriesPerCaller` (1-10000).
- `console/src/server/external-sessions.ts` (new): `HTTP_SESSION_TTL_MS` 5 min, `pruneExternalSessions`, `reserveExternalSession`, `ownerKeyOfSession`, `isHttpSessionRow`, and the `ExternalMcpSessionSummary` type (re-exported from `server-core.ts`).
- `console/src/server/scope-elevations.ts`: `reserveScopeElevation` accepts `{ maxPerOwner, hard, ownerOf, grantedAtOf }` and returns `{ ok: false, reason: 'owner' | 'total', limit?, retryAfterSec }`.
- `console/src/server/routes/r569-routes-3407.ts`: `/mcp` pre-handler prune/reserve with 429 `SESSION_LIMIT`; `POST /api/mcp/elevate` per-owner cap with 429 `ELEVATION_OWNER_LIMIT`; `GET /api/mcp/sessions` and `GET /api/mcp/elevations` report `ownerLimits`; session rows carry `ownerKey`.
- `agent-env-mcp-server/docs/configuration.md`: "Per-owner limits (R608)" section with the 5 env vars, defaults and ranges; `console/CHANGELOG.md` entry.

## 2. Tests

| Measure | Before (`6ca0da9e`) | After (`4a8aee872`) |
| --- | --- | --- |
| Test files in `console/tests` | 237 | 239 |
| Commands in `console/scripts/test-plan.mjs` PLAN | 179 | 241 (+62) |
| Shard sizes (1/2/3/4) | 24/26/23/106 (measured plan) | 40/42/38/121 |

- New suites: `console/tests/r608-owner-limits.test.ts` (59 assertions) and `console/tests/r608-owner-limits-http.test.ts` (56 assertions). They cover, per limit: owner at the limit, another owner untouched, soft eviction of the owner's oldest row, hard 429 with `AGENT_ENV_OWNER_LIMITS_HARD=1`, TTL expiry, HTTP routes, `ownerLimits` in the sessions/elevations responses and the gateway cache per-caller cap through the operator API.
- 60 test files that existed but were missing from the plan are now in `console/scripts/test-plan.mjs` (including `gateway-cache.test.ts` and `trace-anomaly.test.ts`).
- Not in the plan: `interop.test.ts`, `proxy-interop.test.ts`, `failure-recovery.test.ts` need nginx/caddy/Python MCP SDK and run in the `Official client interoperability` job via `npm run test:interop`; `live-upstream.test.ts` skips without live-upstream env and runs in the live-upstream workflow.
- Both new suites and `test-plan.test.ts` (8 pass, 0 fail) pass locally; `r571-module-boundaries.test.ts` passes (`server-core 4994 lines`).

## 3. Memory measurement

`node --expose-gc --import tsx scripts/r608-owner-limits-memory.mts <table> <owners>` from `console/`, one run per row:

| Table | Owners | Rows held | Heap |
| --- | --- | --- | --- |
| sessions | 1,000 | 200 | 0.08 MB |
| sessions | 10,000 | 200 | 0.08 MB |
| elevations | 1,000 | 200 | 0.07 MB |
| elevations | 10,000 | 200 | 0.07 MB |
| cache | 1,000 | 500 (458 KiB values) | retained 0.51 MB, heapDelta 0.81 MB |
| cache | 10,000 | 500 (458 KiB values) | retained 0.68 MB, heapDelta -0.27 MB (V8 freed earlier garbage) |

All rows stay under the R607 estimates (sessions <= 0.2 MB, elevations <= 0.22 MB, gateway cache typical ~1.2 MB); the global row caps keep the tables at 200 / 200 / 500 rows regardless of owner count, so 10,000 owners cost the same as 1,000.

## 4. CI on the exact SHA

| Workflow | Run | Result |
| --- | --- | --- |
| CI | 53189270763 | success, 34/34 jobs |
| Distribution | 53189270704 | success, 3/3 jobs |
| Server startup and memory gate | 53189270671 | success, 1/1 job |
| Site version | 53189270824 | failure: `Page against the repository` (live site HTTP 429), `Proof freshness and live build` (no R608 proof at that SHA + live build HTTP 429); `Deploy production site` skipped |
| Lighthouse | 53189270638 | failure: `Scores against the budget` (live site HTTP 429); `Scores against the mobile budget` skipped |

Earlier commits in this round: `f1623f67` (run 53185276773) failed the screenshot gate and Root site because `console/src/types.ts` is a console UI path for `scripts/check-screenshots.mjs`; fixed in `3599fdb8` (run 53186946591) by updating `src/hero.generated.json` to the new console UI commit and regenerating `src/build-id.ts`. `3599fdb8` then failed `Operator console suites (4/4)` on `r571-module-boundaries.test.ts` (`server-core.ts has 5014 lines, expected below 5000`); fixed in `4a8aee872`.

## 5. Local gates

- `agent-env-mcp-server`: `npm run typecheck`, `npm run build`, `npm run test:gate`, `npm run verify:docs`, `npm run smoke`, `npm run verify:hosting -- --docs-only` passed before the functional commit.
- `console`: `npx tsc --noEmit`, `transport-conformance.test.ts`, `execution-security.test.ts`, `gateway-cache.test.ts`, `r608-owner-limits.test.ts`, `r608-owner-limits-http.test.ts`, `test-plan.test.ts`, `site-gallery-data.test.ts`, `site-structured-data.test.ts`, `r571-module-boundaries.test.ts`, `i18n:gate` passed on the final tree.
- Root: `node scripts/build-id.mjs --check`, `node scripts/check-screenshots.mjs --check`, `node console/scripts/check-proof-freshness.mjs` pass locally on the proof commit.

## 6. Not in this round

R609 (Quality panel on existing `quality.table.*` / `toolObs.*` keys) and R610 (per-tool alerts) are not started; no i18n keys were added here.
