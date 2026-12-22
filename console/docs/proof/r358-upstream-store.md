# R358 / T112 — Upstream store and admin API proof

Date: 2026-12-20. Path A step 1, recorded as R358 so it does not clash with
console R352 (the federation brief calls this step R352/T112). Base branch
`main`; rebased on `origin/main` `da4e1529` before commit. The full `npm test`
gate ran on base `e46c26b6`; the final rebase to `da4e1529` adds only an
auto-update archive timeout change, and the quick gates plus both federation
test suites were rerun on `da4e1529`. Version stays
**0.1.72**; **392 tools in 52 groups**, **88 suites** and **7 client
profiles** stay unchanged. No new dependency, MCP tool, OAuth, tenant, probe,
name resolver, discovery or call path was added; no publish, tag or force push.
Prefix hashes and token thresholds are unchanged (`context-cost-check --check`
passes and `security:scan` reports `surfacePin=match surfaceManifest=match`).

## What was made

- Added the durable upstream store at
  `console/agent-env-mcp-server/src/federation/store.ts`:
  `UpstreamStore` saves records to `$AGENT_ENV_HOME/upstreams.json` with
  `version: 1`, atomic writes and the shared file lock. A record has `id`
  (`up_` prefix), `name`, `url`, `transport`, `auth` (`header`, `envVar`,
  `prefix` or `null`), `enabled`, `status`, `createdAt` and `updatedAt`.
  `start()` reads the file in the background and does not block server start
  or use the network; the first store operation awaits that read. `list()`,
  `get()`, `upsert()` and `remove()` are available.
- Added validation at
  `console/agent-env-mcp-server/src/federation/validation.ts`: name
  `^[a-z][a-z0-9_-]{1,15}$` with no `__`; URL HTTPS on port 443 with no query,
  fragment or userinfo, checked with `validateOutboundUrl(..., { registryProbe: true })`;
  transport `streamable-http` only (`400 UPSTREAM_TRANSPORT_UNSUPPORTED`);
  auth header `Authorization` or `X-API-Key`; `envVar` matching
  `^[A-Z][A-Z0-9_]{2,63}$`; prefix only `Bearer ` for `Authorization` and
  refused for `X-API-Key`; raw secret fields or token-like values refused with
  `400 SECRET_VALUE_NOT_ACCEPTED`; at most 10 records
  (`400 UPSTREAM_LIMIT_REACHED`).
- Added lifecycle helpers at
  `console/agent-env-mcp-server/src/federation/lifecycle.ts` for `probing`,
  `ready`, `degraded` and `disabled`. Step 1 only creates `probing` (enabled)
  or `disabled` (`enabled: false`); create/update resets an enabled record to
  `probing`, and enabling a disabled record returns to `probing`.
- Wired `upstreams: UpstreamStore` into `UnifiedStores` in
  `console/agent-env-mcp-server/src/runtime.ts` and called `upstreams.start()`
  without awaiting it. With no records the store stays empty and the gateway
  behaves as today.
- Added admin routes in `console/server.ts`: `POST /upstream`,
  `GET /upstream`, `DELETE /upstream/:id`. All three use
  `requireScope('admin')`, which applies the same Host/Origin guard (CSRF) as
  the rest of the console, and `sendRedactedJson`. `POST` creates or updates by
  unique name (201 create, 200 update); `GET` returns records with auth metadata
  only (variable name, header, prefix), never a secret value; `DELETE` removes
  a record or returns 404 `UPSTREAM_NOT_FOUND`. Errors carry a stable `code`.
- Added tests in existing suites only: `console/tests/resilience.test.ts`
  (HTTP admin API) and `console/tests/restart-continuity.test.ts` (store
  restart). Updated T112/R352 in `console/docs/continuous-improvement-tasks.json`
  with `alsoR: ["R358"]` and `status: "landed"` (round 34 landed 1 of 6; tasks
  R353–R357 stay planned). Refreshed the generated security scan report
  `console/docs/proof-security/dependency-scan.md` by running the gate.

## Red before the change

- `npx tsx tests/resilience.test.ts`: exit 1, `GET /upstream requires a token:
  404 !== 401` (no admin route).
- `npx tsx tests/restart-continuity.test.ts`: exit 1, `ERR_MODULE_NOT_FOUND`
  for `console/agent-env-mcp-server/src/federation/store.ts`.

## Tests covered

- Create, update by name, list and delete; `up_` IDs; `createdAt` kept on
  update; `created: true/false`; 201/200/404.
- Validation of every field: name, URL (HTTP, non-443 port, query, fragment,
  userinfo, loopback, private IP, localhost, `.internal`, bad scheme, bad
  string), transport (sse, stdio, websocket, empty, null, missing), auth
  header, env var name, prefix rules, auth object shape, enabled flag, unknown
  fields and non-object body.
- The 10-record limit and updating an existing record at the limit.
- Refused raw secret bodies (top-level and nested secret/token/apiKey/value/
  credential fields, Bearer token prefix, secret-like env var value and auth
  string) with no secret echo.
- No secret in responses, captured stderr logs or the disk file; the env-var
  name is stored and returned, its value is not.
- `probing` on enabled create/update and `disabled` on `enabled: false`;
  enabling returns to `probing`.
- A record after restart in both the HTTP suite and the store suite; restart
  load uses no DNS/network and `start()` does not block.

## Gates

| Gate | Command | Result |
| --- | --- | --- |
| Console tests | `cd console && npm test` | pass (exit 0; 88 suites; resilience and restart-continuity suites pass with the new federation tests; full run on base `e46c26b6`) |
| Console lint | `cd console && npm run lint` | pass (exit 0; `tsc --noEmit`) |
| Console build | `cd console && npm run build` | pass (exit 0; client and server build, `server.mjs=3272.2KiB`) |
| Docs check | `cd agent-env-mcp-server && npm run verify:docs` | pass (exit 0; every link, anchor and number matches the registry; rerun on `da4e1529`) |
| Facts check | `npm run check:facts` | pass (exit 0; 0.1.72 with 392 tools in 52 groups, 88 test suites, 7 client profiles) |
| Generated check | `cd console && npm run verify:generated` | pass (exit 0; 6/6 artifacts fresh after scan) |
| Security scan | `cd console && npm run security:scan` | pass (exit 0; high=0 medium=102 files=351 packages=394 poisoningTools=382 surfacePin=match surfaceManifest=match) |
| Context cost | `cd console && npx tsx scripts/context-cost-check.mts --check` | pass (exit 0; 116 USD figures match 59 recomputed values within $0.01) |
| Context prefix live | `cd console && npx tsx scripts/context-cost-check.mts --live` | pass (exit 0; 7 profiles byte-identical across repeat and restart; gateway `20d5e3e16315a55b`, full `c8cf96e462519cd2` match `console/scripts/context-cost-prefix-hashes.json`) |
| Whitespace | `git diff --check` | clean (exit 0) |

## Not there yet and still risky

- Not in this step: `POST /upstream/:id/probe` (R353), the namespace/collision
  resolver (R354), `tool_search`/`tool_describe` discovery (R355), upstream
  calls and the untrusted response boundary (R356), and context-cost cap
  accounting (R357). No upstream tool appears in `tools/list` or can be called.
- Records stay in `probing` or `disabled`; no probe changes them to `ready` or
  `degraded` yet, and restart does not re-probe.
- URL creation validation resolves DNS through the registry-probe SSRF guard
  (the requested create-time guard); tests use literal public IPs so no test
  reaches the network. A DNS lookup error or a private target returns a generic
  `UPSTREAM_INVALID_URL` without the raw URL.
- The env-var value is never read in step 1, so a missing variable is not
  detected until the probe/call steps. The raw-secret check is based on known
  secret field names and token-like patterns; operators must not hide a secret
  in a URL path or other free-text field.
- The store cache is per process and one owner (path A). Another replica does
  not see a change until it reloads or restarts; probe/state-machine work will
  add the scheduled reload/probe path.
