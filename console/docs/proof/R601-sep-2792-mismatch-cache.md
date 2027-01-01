# R601 audit — SEP-2792 fail-closed HeaderMismatch, header/language cache keys and -32020 panel count

Date: 2027-01-01. Status: delivered — local gates PASS, CI success on functional commit `7a709705` (run `53096686572`, 34/34 jobs; all 5 workflows green), production deploy succeeded (operation `c1c76bf0-9164-4a23-b443-078639cd2851`, requestId `r601-sep-2792-20270101-01`, published true) and live check PASS on build id `88759dfea973ba38` with all six pages HTTP 200 and `400 tools in 53 groups`. Functional commits: `5c5e82a4af99010148d7836beb7f95b566325003` (code, tests, docs, six-language site copy), `afe800a27947a3b4dd19d1c014fb97132ef0c87d` (hero manifest and build id `88759dfea973ba38`) and `42a97dca3dce548e2cb112b499fefecc16bb4470` (SEP-2243 name-source table fix and r554 expectation after the first CI run).

## Goal

Finish the SEP-2792 leftovers after R588 on explicit owner request:

1. `400 HeaderMismatch (-32020)` with JSON-RPC code `-32020` and a readable message when `Mcp-Method`/`Mcp-Name` mismatch the request, fail closed, tested for a bad header and a missing header.
2. Gateway cache key includes the language from `acceptLanguage` and the `Mcp-Method`/`Mcp-Name` headers so a shared cache cannot return a wrong-language or wrong-header-identity response; tested over two languages and two different `Mcp-Name` values in one cache.
3. Console panel shows `-32020` rejections beside the R590 header metering, counted from real API data.

No tool count, schema, profile, version or i18n key count changed.

## Behavior delivered

- **Fail-closed headers** (`console/src/server/routes/r569-routes-3407.ts`): modern 2026-07-28 requests reject a present mismatch as before and now also reject a missing required `Mcp-Method` (when the body has a method) or `Mcp-Name` on the SEP-2243/SEP-2663/SEP-3415 standard table (`tools/call`, `prompts/get`, `resources/read`, `tasks/get`/`update`/`cancel`, `events/poll`/`stream`/`subscribe`/`unsubscribe`, matching the SDK `MCP_NAME_HEADER_SOURCE`) with HTTP 400, JSON-RPC `-32020`, `data.code: HEADER_MISMATCH`, `data.mismatch` with both values, `data.missing: { method, name }`, `protocolVersion: "2026-07-28"` and a readable message naming the missing header. Warning logs name the missing header and both values. Matching headers and off-table methods such as `tools/list` or extension `skills/get` without `Mcp-Name` succeed, while a present wrong value is still rejected; legacy 2025 clients without headers keep body-fallback. In log-only mode a missing modern header is logged, counted as `logOnlyAllowed` and synthesized from the body so the call continues.
- **Cache keys** (`console/agent-env-mcp-server/src/lib/gateway-cache.ts`, `runtime.ts`): `GatewayCacheKeyInput`/`computeGatewayCacheKey` add `language`, `acceptLanguage`, `mcpMethod`, `mcpName` to the key payload. The runtime supplies the resolved user language and requested `acceptLanguage` preference plus `Mcp-Method`/`Mcp-Name` (including the original header attribution in log-only mode). One shared `GatewayResponseCache` keeps two languages and two `Mcp-Name` headers as separate entries.
- **Overview and panel** (`console/src/components/HeaderMeteringPanel.tsx`): the fail-closed rejection path records the compatibility snapshot (`mismatch: true`, method/name mismatch flags, `rejected` in error mode); `GET /api/metering/headers/overview` exposes the real count in `policy.rejected` and `summary.mismatch.rejected`. `HeaderMeteringPanel` renders `-32020 · Rejected: N` beside the R590 mismatch/missing badges (`data-header-metering-rejected32020`) and `-32020 Rejected: N` in the policy line (`data-policy-rejected`) from the real API response, reusing the six-language `r590.metering.rejected` label (9,193 keys unchanged).

## Tests and local gates

- New `console/tests/r601-sep-2792-mismatch-cache.test.ts` PASS: cache key isolation plus one shared cache with two languages and two `Mcp-Name` values (unit and real runtime gateway cache through `/api/operator/gateway-cache` and `/api/mcp/headers/config`); real server default-mode 400 `-32020` for bad `Mcp-Method`, bad `Mcp-Name`, missing `Mcp-Method` and missing `Mcp-Name`, warning logs, matching modern calls and legacy headerless compatibility; real overview API shows `policy.rejected: 4`, `summary.mismatch.rejected: 4` and method buckets; JSDOM panel renders the real rejection count. Added to both plan and shard lists in `console/scripts/test-plan.mjs` (176 commands).
- Focused suites PASS: r601, r551-header-crosscheck, r552-header-log-only, r554-headers-metrics-expiry, r590-header-metering-overview, mcp-headers, r583-header-metering, r600-context-pack-build-tool, transport-conformance, gateway-cache, test-plan, skills-extension, host-smoke, events-extension, execution-security.
- First pushed CI run `53094828754` failed shards 2/4, 3/4 and 4/4: off-table `skills/get` was wrongly required to carry `Mcp-Name` (breaking the SDK client) and r554 expected the old headerless-modern behavior. Commit `42a97dca` aligned the name required table with the SDK and updated r554; the focused suites above and `cd console && npm run lint` plus `npm run build:server` pass after the fix. The final CI run executes all 176 console plan commands in four shards.
- `cd console && npm run lint` (`tsc --noEmit`) PASS; root `npm run typecheck` PASS; `cd console && npm run build:server` PASS; `npx tsx scripts/i18n-build.mts --check` PASS (9,193 keys, 0 gaps).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` PASS (0.1.76, 400 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles; generated data fresh).
- `node agent-env-mcp-server/scripts/verify-docs.mjs` PASS after this proof file was added.
- Root `bun run build` PASS (build id `88759dfea973ba38`, check-screenshots PASS); `cd console && npm run verify:generated` PASS (22/22 artifacts fresh); `node agent-env-mcp-server/scripts/verify-docs.mjs` PASS; `node scripts/check-screenshots.mjs --check` PASS with the R601 console UI commit; `MCP_AIO_DIR=. node scripts/check-facts.mjs` PASS (0.1.76, 400 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles). Full `node scripts/test-plan.mjs --shard all` is executed by CI in four shards and all 34 CI jobs passed in run `53096686572`.

## Counts consistency

| Counter | Real registry | Docs / site |
| --- | ---: | ---: |
| Tools | 400 | 400 |
| Groups | 53 | 53 |
| Tool-catalog entries | 403 | 403 |
| `ops` profile / `full` profile | 232 / 400 | 232 / 400 |
| Console i18n keys | 9,193 | 9,193 (reused `r590.metering.rejected`; 0 new keys) |
| Console plan commands | 176 | 176 (new R601 suite in plan and shard 4) |
| Test suites claim | 88 | 88 unchanged |

## Docs and six-language site copy

- Updated `console/CHANGELOG.md` (Unreleased summary + R601 section), `console/docs/user-language.md`, `console/docs/mcp-headers.md`, `console/docs/header-metering.md`, `console/docs/spec-2027-03-30.md` (row 10 and D24), `console/docs/release-notes-0.1.76.md`, `console/docs/README.md`, `console/docs/research/round43-task-queue.md`, `docs/architecture/SPEC-2027-03-30-READINESS.md`, and the six root site copy modules (`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`) with the R601 fail-closed `-32020` and cache-key note.

## Commit, CI, deploy and live check

- Functional commits: `5c5e82a4af99010148d7836beb7f95b566325003` (initial R601 commit), `afe800a27947a3b4dd19d1c014fb97132ef0c87d` (hero manifest UI commit pointers and build id `88759dfea973ba38`) and `42a97dca3dce548e2cb112b499fefecc16bb4470` (standard header name table and r554 fix; newest functional commit covered by this proof).
- CI: success — first run `53094828754` on `7e7caf66` failed shards 2/4, 3/4 and 4/4 as recorded above; after fix commit `42a97dca`, run `53096686572` on `7a709705` passed 34/34 jobs. Workflow runs on `7a709705`: CI `53096686572` success (34/34 jobs), Site version `53096686406` success, Distribution `53096686449` success, Server startup and memory gate `53096686468` success, Lighthouse `53096686567` success. The earlier push `7e7caf66` also ran Site images `53094828774` success alongside its CI run `53094828754` failure. The proof-only commit `b5adebb9` triggered run `53097697018`, where the Server startup and memory gate hit a runner latency spike (`environmentP95Ms=172.7` vs dynamic limit `115`) while the other workflows were green; this proof-only follow-up re-runs all gates, and the final green CI run id is recorded in the final report.
- Production deploy: succeeded — operation id `c1c76bf0-9164-4a23-b443-078639cd2851` (state succeeded, `published: true`), requestId `r601-sep-2792-20270101-01`, environment production, URL `https://mcp-aio.freebuff.site`.
- Live check: PASS — live build id `88759dfea973ba38` matches main `7a709705`, entry asset `/assets/index-CWo4ziAK.js`; `EXPECTED_BUILD_ID=88759dfea973ba38 node scripts/live-content-check.mjs` result `RESULT: ALL CHECKS PASSED` for pl/en/de/es/fr/uk; all six pages (`/`, `/pl/`, `/de/`, `/es/`, `/fr/`, `/uk/`) HTTP 200; live HTML contains `400 tools in 53 groups`; `check-site-build.mjs --wait-for-live` PASS.
