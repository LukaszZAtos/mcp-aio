# R361 / T113 — SSRF-safe upstream probe and state machine proof

Date: 2026-12-20. Path A step 2, recorded as R361 so it does not clash with
console R352 (the federation brief calls this step R353/T113). Base branch
`main`; rebased on `origin/main` before commit. Version stays **0.1.72**;
**391 tools in 52 groups**, **88 suites**, **7 client profiles** stay
unchanged. No new dependency, MCP tool, OAuth or tenant was added; no publish,
tag or force push. Prefix hashes and token thresholds are unchanged
(`context-cost-check --check` and `--live` pass, `security:scan` reports
`surfacePin=match surfaceManifest=match`).

Main moved while this work was in progress: parallel commits landed R354
(`names.ts`), R357 (`budget.ts`, T117), the first T113 probe implementation
(`fa654c3c`), R355 discovery (`0e54c371`), R356 upstream calls (`7dbdd283`)
and later unrelated R352/R360 skill-console commits on `main`. R361 keeps
those commits, adds the injected probe clock (in the shared `client.ts`
transport), the runtime test hook and the full offline probe test
matrix/proof; nothing from R358 or the parallel commits was reverted.

## What was made

- `console/agent-env-mcp-server/src/federation/probe.ts` runs one MCP
  `streamable-http` probe per call using `withUpstream` in
  `console/agent-env-mcp-server/src/federation/client.ts` and the official
  client transport: `initialize`, `notifications/initialized`, then bounded
  `tools/list` pagination. It accepts an injected `transport`, `resolveHost`,
  `env` and R361 `clock` (`ProbeClock` with `now`, `setTimeout`,
  `clearTimeout`); the `console/agent-env-mcp-server/src/federation/store.ts`
  options and the `console/agent-env-mcp-server/src/runtime.ts` /
  `console/server.ts` `upstreams` test hook pass those through for offline
  tests. Production uses the real clock, transport and process env.
- SSRF uses `registryProbe: true` and `maxRedirects: 0` from
  `console/agent-env-mcp-server/src/lib/ssrf.ts`: HTTPS only, port 443, no
  query, fragment or userinfo, private/loopback/link-local IPv4 and IPv6
  blocked, every DNS answer pinned per request, and no 3xx follow. A 3xx is a
  failed probe transport result before a second request, so the auth header
  only reaches the first origin. Raw responses are capped by
  `MAX_RESPONSE_BYTES` (5 MiB); `tools/list` has an additional 1 MiB body cap
  across pages and a 500-entry cap. The probe timeout defaults to 10 s;
  `AGENT_ENV_UPSTREAM_PROBE_TIMEOUT_MS` overrides it up to 30 s. There are no
  retries; pagination is bounded by the 500-entry and cursor caps.
- `console/agent-env-mcp-server/src/federation/snapshot.ts` normalizes the
  catalog through the R354 name resolver, cleans descriptions/schemas and
  computes a SHA-256 digest over the pinned source description, schema and
  resolved names. A changed digest on the next probe returns `degraded` with
  `driftDetected: true`, saves the observed `pendingDigest` and keeps the old
  `pin`; a matching `approveDigest` restores `ready` and moves `pin` to the new
  digest. A wrong digest keeps the record `degraded`.
- `console/agent-env-mcp-server/src/federation/store.ts` saves `probing`
  before a probe and `ready`/`degraded` after it, with `pin`, `pendingDigest`,
  `failure`, `probeLease` and the ready-only snapshot persisted in
  `$AGENT_ENV_HOME/upstreams.json`. One probe runs at a time per record
  (`probeLease`); a second probe gets `409 PROBE_IN_PROGRESS`; a disabled
  record gets `409 UPSTREAM_DISABLED`. Writes use the shared file lock and
  re-read the latest file, so a concurrent deletion is not resurrected.
  Disable moves to `disabled` and re-enable moves to `probing`.
- `console/server.ts` exposes `POST /upstream/:id/probe` behind the same admin
  scope and Host/Origin CSRF guard as the other upstream routes. The body is
  empty or `{ "approveDigest": "<64 lowercase hex>" }`; a bad body/digest is
  `400 UPSTREAM_INVALID_BODY`. The response is `{ "upstream": ... }` using the
  redacted public record; `GET /upstream` also reports ready catalog totals
  from `console/agent-env-mcp-server/src/federation/budget.ts`. After
  `listen`, `startServer` calls `void stores.upstreams.reprobeEnabled()`, which
  probes enabled records in the background without blocking start and skips
  disabled records.
- Auth values are read from the env only at probe time through the
  `AGENT_ENV_UPSTREAM_AUTH_URLS` URL binding; missing/bound-mismatched values
  return sanitized `auth_not_bound` / `auth_unavailable` without naming or
  echoing a value and without sending a request. The env value is never stored
  in a record, written to disk, logged or returned. An upstream that echoes the
  configured credential in metadata is rejected with `invalid_catalog` and no
  snapshot is stored.
- Updated T113/R353 in `console/docs/continuous-improvement-tasks.json` with
  `alsoR: ["R361"]`; round 34 is 6 of 6 landed (R358, R353/T113 as R361, R354,
  R357, R355, R356 from parallel commits). Refreshed
  `console/docs/proof-security/dependency-scan.md` with `security:scan`.

## Red before the change

Recorded before the first R361 implementation (base `23388097`); main later
received the parallel `fa654c3c` probe commit, so the final tests below run on
the merged tree:

- `cd console && npx tsx tests/resilience.test.ts`: exit 1, HTTP suite:
  `POST /upstream/:id/probe requires a token: 404 !== 401` (route did not
  exist).
- `cd console && npx tsx tests/restart-continuity.test.ts`: exit 1,
  `TypeError: first.probe is not a function` (no probe state machine in the
  store).
- `cd console && npx tsx tests/execution-security.test.ts`: exit 1,
  `ERR_MODULE_NOT_FOUND` for the not-yet-existing probe module import.

## SSRF matrix

Tested offline in `console/tests/execution-security.test.ts` with an injected
resolver and transport (no network). Blocked rows return `degraded` before a
forbidden request; `transport calls` counts injected transport invocations.

| Row | Target | Result | Transport calls |
| --- | --- | --- | ---: |
| http scheme | `http://93.184.216.34/mcp` | `degraded` | 0 |
| non-443 port | `https://93.184.216.34:8443/mcp` | `degraded` | 0 |
| query string | `https://93.184.216.34/mcp?x=1` | `degraded` | 0 |
| fragment | `https://93.184.216.34/mcp#frag` | `degraded` | 0 |
| userinfo | `https://probe-user:probe-pass@93.184.216.34/mcp` | `degraded`; no credential in result | 0 |
| private IPv4 | `https://10.0.0.5/mcp`, `127.0.0.1`, `169.254.169.254` | `degraded` | 0 |
| private IPv6 | `https://[fc00::1]/mcp`, `[fe80::1]`, `[::1]`, `[::ffff:127.0.0.1]` | `degraded` | 0 |
| localhost | `https://localhost/mcp` | `degraded` | 0 |
| DNS private IPv4 | `https://private.example/mcp` → `10.0.0.9` | `degraded` | 0 |
| DNS private IPv6 | `https://private6.example/mcp` → `fd00::9` | `degraded` | 0 |
| DNS rebinding | first answer `93.184.216.34` pinned; next answer `10.0.0.9` | first request sent with pinned public address; next request blocked before transport | 1 |
| redirect | 301, 302, 303, 307, 308 to `https://evil.example/mcp` | `degraded`; no second request; auth header only on first URL | 1 |

The auth header is `Authorization: Bearer <value>` (or configured
`X-API-Key`) and is not forwarded from inbound console headers. Only
allowlisted outgoing headers (`Accept`, `Content-Type`,
`MCP-Protocol-Version`, `Mcp-Session-Id`, `User-Agent`, auth) reach the
guarded transport; `Host`, `Origin` and `Cookie` are absent.

## State machine

Saved in `$AGENT_ENV_HOME/upstreams.json` on every transition. The ready
snapshot is stored only in the internal record (ready branch); the public
record exposes `status`, `pin`, `pendingDigest`, `failure`, `toolCount`,
`catalogTokens` and `driftDetected`. Local tools and the gateway stay usable
in every state (tested with `memory_list` and `tool_search` in probing, ready,
degraded, disabled and while a probe is held in flight).

| State | Meaning | Transition |
| --- | --- | --- |
| `probing` | Created/updated, re-enabled, saved enabled record after restart, or a probe in flight | Good probe with same/approved digest and R357 budget → `ready`; probe error/drift/budget → `degraded`; disable → `disabled` |
| `ready` | Last probe passed SSRF, protocol, caps, digest pin and R357 admission budget | Re-probe same digest → `ready`; changed digest → `degraded` with `driftDetected: true` and `pendingDigest`; error → `degraded`; disable → `disabled` |
| `degraded` | Probe error, bad JSON-RPC, timeout, caps, missing/bound auth, budget or drift quarantine | Same-pin probe or matching `approveDigest` → `ready`; wrong `approveDigest` stays `degraded`; disable → `disabled` |
| `disabled` | Owner set `enabled: false` | `POST /upstream/:id/probe` → `409 UPSTREAM_DISABLED`; restart background probe skips it; re-enable → `probing`; delete → removed |

Probe outcomes and limits:

| Case | Result |
| --- | --- |
| Good fake upstream (`initialize`, notification, `tools/list`) | `200` with `upstream.status = ready`; `pin` is 64-hex SHA-256; public record has `toolCount` 2 and `catalogTokens > 0`; names `docs__search_issues` and `docs__create_note`; auth header on every request; no secret in response, disk or stderr |
| Same catalog again (same pin) | `ready`; same `pin`; snapshot/names unchanged |
| Changed description/schema (drift) | `degraded`; `driftDetected: true`; old `pin` stays; new 64-hex `pendingDigest`; `toolCount` 0; snapshot not kept |
| `approveDigest` does not match observed | `degraded`; `driftDetected: true`; old `pin` stays |
| `approveDigest` matches observed | `ready`; `driftDetected: false`; `pin` becomes new digest |
| Second probe while one is in flight | `409 PROBE_IN_PROGRESS`; first probe completes normally; local tools work meanwhile |
| Disabled record | `409 UPSTREAM_DISABLED` |
| Unknown record | `404 UPSTREAM_NOT_FOUND` |
| No auth / foreign Origin on probe route | `401` / `403` |
| Missing env value / missing URL binding | `200` with `degraded`; `failure` `auth_unavailable` / `auth_not_bound`; no request sent; no value in response or disk |
| Raw response > 5 MiB | `degraded` (`MAX_RESPONSE_BYTES` cap checked at transport) |
| `tools/list` body > 1 MiB | `degraded` (`maxBytes` 1 MiB checked at transport) |
| More than 500 entries in `tools/list` | `degraded` with reason `list_limit` |
| Timeout default 10 s, env max 30 s | `degraded` with reason `probe_timeout`; injected clock checks 10,000 ms default, 60,000 ms clamped to 30,000 ms, invalid value falls back to 10,000 ms, timer cleared; no retry |
| TLS / connection / invalid JSON / JSON-RPC error / bad tools shape / HTTP 503 | `degraded`; raw body, certificate and socket detail omitted; no secret leaked |
| Credential echoed in tool metadata | `degraded` with reason `invalid_catalog`; no secret in result or snapshot |
| Restart with saved pin | `reprobeEnabled()` starts one background probe per enabled record; `start()` and the reprobe promise do not block; record is `probing` while the transport is held; same `pin` and resolved names after completion |
| Restart with changed digest | Background probe saves `degraded`, `driftDetected: true`, old `pin` and new `pendingDigest`; stays degraded until matching `approveDigest` restores `ready` |

## Secrets and limits

- Env value is read only inside the probe at probe time; no secret field
  exists in `UpstreamRecord` or the public record. Tests check the canary in
  responses, GET, disk and captured stderr. Inbound client headers are never
  forwarded; outgoing headers are allowlisted.
- One probe at a time per record (file-lock lease); one initialize, one
  initialized notification and bounded `tools/list` pages; no retries.
  `reprobeEnabled()` probes enabled records in the background after listen and
  skips disabled records. R357 admission budgets (15 entries per server, 30
  total, 4,000/8,000 tokens, 600 tokens per entry) still apply after the
  protocol caps.

## Gates

| Gate | Command | Result |
| --- | --- | --- |
| Console tests | `cd console && npm test` | pass (exit 0; 88 suites; resilience, restart-continuity and execution-security include the R361 tests; full run on merged tree `e78e6ecc`; R361 tests, lint, scan and generated re-run after the final unrelated skill-console commit `34804ed7`) |
| Console lint | `cd console && npm run lint` | pass (exit 0; `tsc --noEmit`) |
| Console build | `cd console && npm run build` | pass (exit 0; client and server build, `server.mjs=2283.6KiB`) |
| Server memory load | `cd console && npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write` | pass on first run (exit 0; `rss100=132.56MB` ≤ 450, growth `3.13%` ≤ 15, `rssAfterGcVsStartPct=14.83%` ≤ 20; limits unchanged) |
| Docs check | `cd agent-env-mcp-server && npm run verify:docs` | pass (exit 0; every link, anchor and number matches the registry) |
| Facts check | `npm run check:facts` | pass (exit 0; 0.1.72 with 391 tools in 52 groups, 88 test suites, 7 client profiles) |
| Security scan | `cd console && npm run security:scan` | pass (exit 0; high=0 medium=104 files=360 packages=394 poisoningTools=382 poisoningSkills=6 surfacePin=match surfaceManifest=match) |
| Generated check | `cd console && npm run verify:generated` | pass (exit 0; 6/6 artifacts fresh after scan) |
| Context cost | `cd console && npx tsx scripts/context-cost-check.mts --check` | pass (exit 0; 116 USD figures match 59 recomputed values within $0.01) |
| Context prefix live | `cd console && npx tsx scripts/context-cost-check.mts --live` | pass (exit 0; 7 profiles byte-identical across repeat and restart, hashes match `console/scripts/context-cost-prefix-hashes.json`) |
| Whitespace | `git diff --check` | clean (exit 0) |

## Not there yet and still risky

- Names (R354), context-cost accounting (R357), gateway discovery (R355) and
  upstream calls with the untrusted response boundary (R356) are now on `main`
  from parallel commits and use the snapshot/budget/client code. None of
  names, discovery or calls is missing after those commits; the static
  `tools/list` stays at 391 tools in 52 groups, while ready upstream entries
  are discovered and dispatched through the guarded gateway. Path B per-user
  OAuth and tenants remain out of scope and blocked on D36.
- A real upstream must support the MCP streamable-http handshake through the
  official client transport (initialize, initialized notification, paginated
  tools/list) and must have its auth env var bound in
  `AGENT_ENV_UPSTREAM_AUTH_URLS`; the old single-URL binding is stricter than
  before. No live public upstream was probed in this work; all tests use an
  injected transport, resolver and clock. TLS, redirect and failure behavior
  are proven with injected errors/responses, not a live TLS peer.
- Redirects return a failed probe (`degraded`, reason `probe_failed`) rather
  than a dedicated redirect code; the security property is that no redirect is
  followed and no auth header leaves the first origin.
- Snapshot descriptions/schemas are untrusted data; sanitization and the
  `[UNTRUSTED_CONTENT]` preview marker are applied by the snapshot code from
  the parallel R354/R357 work. The public probe response does not expose the
  raw snapshot, but the internal record can hold up to the 1 MiB list cap.
- The startup `reprobeEnabled` hook is wired in `startServer` after `listen`
  and is not directly exercised through a real listen in tests; the store
  method is tested for non-blocking behavior, same pin/names and degraded
  drift. Production memory-load smoke starts the server with no upstream
  records.
- The memory-load gate can fluctuate around its 20% GC check on this VM;
  thresholds were not raised and the first passing run is reported above.
