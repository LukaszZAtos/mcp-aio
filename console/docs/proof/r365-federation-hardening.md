# R365 — Federation hardening proof (real socket, errors, context cost, audit, metadata)

Date: 2026-12-20. Base branch `main`; started from `e122d0c6` after
`git pull --rebase origin main` and rebased on `origin/main` again before the
commit. `main` moved while this work was in progress (R362 and related
commits, latest `a9839190` before the commit); those commits are kept. Version stays **0.1.72**; **391 tools in 52 groups**, **88 suites**,
**7 client profiles** stay unchanged. No new dependency, MCP tool, OAuth or
tenant was added; no publish, tag or force push. The R358 store, R361
probe/state machine, R354 names, R355 discovery and R356 calls on `main` are
kept. Prefix hashes and limits are unchanged: 10 records, 15 entries per server,
30 entries in total, 600 tokens per entry, 4,000 per server, 8,000 global and 10,000
discovery/worst-case.

## What was made

- `console/agent-env-mcp-server/src/lib/ssrf.ts`: `SsrfBlockedError` carries a
  sanitized reason (`scheme`, `port`, `private_ip`, `url`, `host`, `dns`,
  `redirect`) and an optional HTTP status; redirect errors keep the 3xx code;
  `RegistryTransportError` carries `tls` or `connection`; a local-socket test
  switch (`allowLocal`) allows `http://127.0.0.1:<port>` only when set
  explicitly by tests, while production still requires HTTPS, port 443,
  public addresses and no redirects.
- `console/agent-env-mcp-server/src/federation/client.ts`: probe-specific
  error classification and protocol validation (JSON, JSON-RPC 2.0 envelope,
  `initialize`/`tools/list` result shape); auth binding and env-var checks now
  distinguish `auth_unavailable` (binding missing/mismatch/invalid) from
  `env_var_missing:<ENV_VAR>` (variable name only, never its value); calls
  keep their existing `call_failed`/`call_timeout` reasons.
- `console/agent-env-mcp-server/src/federation/snapshot.ts`: remote name,
  description and schema use local rules: `MAX_DESCRIPTION_CHARS = 350`
  (over-length is rejected, never silently cut), secret patterns in metadata
  are rejected as `invalid_catalog` instead of stored, prompt-injection text,
  hidden characters and fake system tags go through
  `sanitizeUntrustedText`, schema depth/size and key checks stay, and every
  catalog budget rejection maps to `degraded` with reason `context_budget`.
- `console/agent-env-mcp-server/src/federation/budget.ts`:
  `FEDERATION_CONTEXT_LIMITS` (`gateway: 600`, `tool_search: 4,000`,
  `full: 8,000`, `worstCase: 10,000`) and
  `measureFederationContextCost({ records, toolTokens, searchResponse })`,
  which measures each profile with the existing tokenizer and returns
  `{ tokens, limit, within }` for each profile plus the ready tool/upstream
  counts. `UPSTREAM_BUDGET` and all existing limits are unchanged.
- `console/agent-env-mcp-server/src/federation/store.ts` and
  `validation.ts`: `allowLocal` test plumbing for upsert/probe; `suspect`
  record flag; `markSuspect`/`quarantine`, `approveSuspect`/`approve`, `pin`;
  `suspect` records keep the pin/snapshot on disk but are `degraded`, removed
  from the verified map, hidden from discovery and refused by `resolveTarget`
  and `call` until approved; `upsert` returns `action` (`add`, `edit`,
  `enable`, `disable`); over-limit probe failures use `context_budget`.
- `console/server.ts`: one audit event per admin change using the existing
  `TraceStore` (`events.jsonl`, readable by `/api/audit`), with `actor`, `ts`
  / `meta.at`, `meta.recordId` and `meta.digest` (64-hex when known, `null`
  otherwise); routes `POST /upstream/:id/suspect`, `/quarantine`, `/approve`
  and `/pin`, and probe distinguishes `probe` from `approveDigest`; audit
  actions are `add`, `edit`, `enable`, `disable`, `probe`, `approveDigest`,
  `pin`, `suspect`, `quarantine`, `approve`, `delete`; every event is
  `kind: "tool"`, `tool: "federation_upstream_<action>"`,
  `meta: { audit: true, group: "federation", action, actor, at, recordId,
  digest }`.
- Tests added in existing suites (suite count stays 88):
  `testR365ProbeRealSocketAndErrors` in
  `console/tests/execution-security.test.ts`,
  `testR365FederationAuditAndQuarantine` in
  `console/tests/resilience.test.ts`, and `testFederationContextProfiles` in
  `console/tests/token-budget.test.ts`. Existing R361 assertions were updated
  to the new sanitized reasons (`timeout`, `auth_unavailable`,
  `env_var_missing:<VAR>`, `context_budget`).

## Red before the change

Recorded with the new R365 tests on the unchanged base `e122d0c6` (exit 1
each):

| Test command (from `console/`) | Failure before implementation |
| --- | --- |
| `npx tsx tests/execution-security.test.ts` | `AssertionError: {"status":"degraded","reason":"probe_failed"}` for the good local-socket probe (`degraded !== ready` at `testR365ProbeRealSocketAndErrors`) |
| `npx tsx tests/resilience.test.ts` | `AssertionError: undefined !== 'add'` (no `action` in `POST /upstream`, no audit/quarantine API at `testR365FederationAuditAndQuarantine`) |
| `npx tsx tests/token-budget.test.ts` | `SyntaxError: ... does not provide an export named 'FEDERATION_CONTEXT_LIMITS'` |

## Real HTTP on a local socket

Inside `console/tests/execution-security.test.ts`, `createServer` from
`node:http` listens on `127.0.0.1` port `0` (ephemeral) and serves the
`streamable-http` MCP handshake (`initialize`, `notifications/initialized`,
`tools/list`). No external network is used. The probe runs through the real
`fetchGuarded`/request path with `{ allowLocal: true }`; no resolver or
transport is injected.

| Socket scenario | Result |
| --- | --- |
| Good probe | `ready`; resolved name `local__lookup`; at least 3 real HTTP requests observed by the local server; description stays one sentence; no internal `snapshot` in the public result |
| Timeout (`timeoutMs: 150`, server holds the response) | `degraded`, reason `timeout`; returns in under 3 s |
| Bad JSON-RPC (error object with a canary/path in its message) | `degraded`, reason `invalid_jsonrpc`; neither canary nor `/private/path` in the result |
| Dropped connection (`req.socket.destroy()`) | `degraded`; sanitized (no canary/path) |
| Hostile metadata over the same socket | `ready`; zero-width characters and fake `<system>` tags removed, prompt-injection phrase neutralised, `[UNTRUSTED_CONTENT]` marker / `Untrusted external data` preview present |
| Secret-looking description over the socket | `degraded`, reason `invalid_catalog` |
| Over-long description (400 chars) over the socket | `degraded`, reason `invalid_catalog` (no truncation) |
| Oversized schema token budget over the socket | `degraded`, reason `context_budget` (no payload) |

## Specific sanitized probe errors

All rows are asserted in `testR365ProbeRealSocketAndErrors`; no result carries
the secret canary, a file path or response headers.

| Reason | Trigger tested | Sanitization checked |
| --- | --- | --- |
| `redirect_rejected:301`, `:302`, `:303`, `:307`, `:308` | Injected guarded response with each 3xx and a `Location` | No redirect followed, no auth header on a second origin, no location detail |
| `tls_failed` | Injected transport throws a TLS error containing secret/path | Reason only; no certificate detail, secret or path |
| `timeout` | Real local-socket hold at 150 ms; injected hanging transport with injected clock | Reason only; timer cleared; no retry |
| `payload_too_large` | Response body over 5 MiB for `initialize`, over 1 MiB for `tools/list` | Reason only; no body |
| `invalid_jsonrpc` | Real socket JSON-RPC error; injected malformed JSON, JSON-RPC error, non-array `result.tools` | Reason only; error message, secret and path omitted |
| `blocked_target:scheme` | `http://93.184.216.34/mcp` without `allowLocal` | No request; reason includes `scheme` |
| `blocked_target:port` | `https://93.184.216.34:8443/mcp` | No request; reason includes `port` |
| `blocked_target:private_ip` | `https://10.0.0.5/mcp` | No request; reason includes `private_ip` |
| `auth_unavailable` | Auth configured, URL binding missing or bound to another URL | No request; no env var value; reason only |
| `env_var_missing:UPSTREAM_R365_PROBE_TOKEN` | Binding present, env variable absent | No request; variable name only, value never echoed |
| `probe_failed` (sanitized) | Dropped local socket; HTTP 503 with body secret/path | Reason only; body, secret and path omitted |

The classifier also maps `url`, `host` and `dns` SSRF reasons to
`blocked_target:<reason>`; redirect responses without `Location` and redirect
loops are sanitized. Upstream calls keep `call_failed` / `call_timeout`.

## Context cost (10 records × 15 entries)

`testFederationContextProfiles` builds 10 persisted records, each returning
15 entries (`10 × 15`), probes all 10 through the store, and measures the ready
catalog plus an 8-hit `tool_search` response. The first two records are
`ready` (30 entries, 1,860 catalog tokens); the next eight are `degraded` with
failure `context_budget` and hold no snapshot or tools. `tools/list` and
`tool_search` only see verified `ready` snapshots, so they respect the same
caps and never receive a truncated description: an over-budget catalog or
oversized schema returns `context_budget` with no payload, an over-350-char
description returns `invalid_catalog`, and a secret pattern returns
`invalid_catalog`.

Final measured numbers (deterministic IDs, actual run output):

| Profile | Limit (tokens) | Measured tokens | Within limit |
| --- | ---: | ---: | --- |
| `gateway` | 600 | 49 | yes |
| `tool_search` | 4,000 | 261 | yes |
| `full` | 8,000 | 1,860 | yes |
| `worstCase` | 10,000 | 2,170 | yes |

`worstCase` is the sum of the three components above (49 + 261 + 1,860 =
2,170). Ready upstreams: 2; ready entries: 30; degraded over budget: 8. Fixed
admission limits remain 15 entries and 4,000 tokens per server, 30 entries and
8,000 tokens total, 600 tokens per entry, 10,000 discovery/worst-case.

## Audit and quarantine

`testR365FederationAuditAndQuarantine` drives the real console routes with an
admin session and reads `events.jsonl`. Exactly one federation audit event is
written per action:

| Action | Trigger in test | Events | Recorded digest |
| --- | --- | ---: | --- |
| `add` | `POST /upstream` new name | 1 | `null` (no pin yet) |
| `edit` | `POST /upstream` same name, enabled unchanged | 1 | `null` (no pin yet) |
| `disable` | `POST /upstream` with `enabled: false` | 1 | `null` |
| `enable` | `POST /upstream` with `enabled: true` | 1 | `null` |
| `probe` | `POST /upstream/:id/probe` (initial + drift) | 2 | 64-hex pin (first) / pending digest |
| `pin` | `POST /upstream/:id/pin` | 1 | 64-hex pin retained |
| `suspect` | `POST /upstream/:id/suspect` | 1 | 64-hex pin retained |
| `approve` | `POST /upstream/:id/approve` | 1 | 64-hex pin retained |
| `approveDigest` | `POST /upstream/:id/probe` with `approveDigest` | 1 | new 64-hex pin |
| `delete` | `DELETE /upstream/:id` | 1 | 64-hex pin of removed record |

Every event is checked for a non-empty actor (`event.agent ===
meta.actor`), parseable time (`meta.at === event.ts`), `meta.recordId` equal
to the record ID, `meta.group === "federation"`, `meta.audit === true` and
`tool === "federation_upstream_<action>"`. The `POST /upstream/:id/quarantine`
alias records action `quarantine` with the same fields.

Quarantine behavior tested: after a `ready` probe, `pin` keeps the 64-hex pin;
`suspect` returns `suspect: true`, `status: "degraded"`, keeps `pin`, hides
the tools from `discoveryTools()`, makes `resolveTarget()` return `undefined`
and refuses calls with a previously issued target. `approve` clears `suspect`,
restores `ready`, keeps the same pin, and `call` succeeds. A drifted probe
stays degraded until `approveDigest` matches; deletion removes the record.

## Gates

| Gate | Command | Result |
| --- | --- | --- |
| Console tests | `cd console && npm test` | pass (exit 0; full run on the prior rebased tree `6955feb0`; R365 tests in execution-security, resilience and token-budget; targeted execution-security, resilience and token-budget reruns after the final rebase on `a9839190` also exit 0) |
| Console lint | `cd console && npm run lint` | pass (exit 0; `tsc --noEmit`) |
| Console build | `cd console && npm run build` | pass (exit 0; client and server build, `server.mjs=2267.2KiB`) |
| Server memory load | `cd console && npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write` | pass on first run (exit 0; `rss100=133.11MB` ≤ 450, growth `3.34%` ≤ 15, `rssAfterGcVsStartPct=15.24%` ≤ 20; limits unchanged) |
| Official client interoperability | `cd console && PYTHON_BIN=.venv-interop/bin/python NGINX_BIN=/tmp/nginx-root/usr/sbin/nginx CADDY_BIN=/tmp/caddy npm run test:interop` | pass (exit 0; TypeScript SDK 2.6.0 and Python SDK 2.3.0, HTTP 2026-07-28 / 2025-11-25 / stdio — all 6 client scenarios passed; nginx 1.24.0 and Caddy 2.10.2 proxy checks passed; injected-failure recovery 8/8 in 16.6 s). The VM had no Python SDK or proxy binaries; `.venv-interop` (`mcp==2.3.0`), extracted Ubuntu nginx and downloaded Caddy were installed only for the gate and are not committed |
| Docs check | `cd agent-env-mcp-server && npm run verify:docs` | pass (exit 0; 29 files, 171 links, 27 claims, 88 documented tools) |
| Facts check | `npm run check:facts` (from repository root) | pass (exit 0; 0.1.72 with 391 tools in 52 groups, 88 test suites, 7 client profiles) |
| Security scan | `cd console && npm run security:scan` | pass (exit 0; high=0 medium=105 files=361 packages=394 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match). The one new medium is `plain-http-url` at `federation/validation.ts:151` for the `allowLocal` `127.0.0.1` test-only path; no high finding |
| Generated check | `cd console && npm run verify:generated` | pass (exit 0; 6/6 artifacts fresh after scan) |
| Context cost | `cd console && npx tsx scripts/context-cost-check.mts --check` | pass (exit 0; 116 USD figures in the model match 59 recomputed values within $0.01) |
| Context prefix live | `cd console && npx tsx scripts/context-cost-check.mts --live` | pass (exit 0; 7 profiles byte-identical across repeat and restart, hashes match `console/scripts/context-cost-prefix-hashes.json`) |
| Whitespace | `git diff --check` | clean (exit 0) |

## No longer risky / still risky

No longer risky:

- Probe behavior is proven over a real local `streamable-http` socket
  (handshake, good probe, timeout, bad JSON-RPC, dropped connection) instead
  of only injected transport responses.
- Probe failures have specific, sanitized reasons instead of one
  `probe_failed` bucket, including redirects with the 3xx code, TLS, timeout,
  payload size, invalid JSON-RPC, SSRF target reasons and missing auth/env
  binding without leaking a value, path or headers.
- Context cost has a measured per-profile counter with fixed limits; over the
  limit a record is `degraded`/`context_budget` with no partial snapshot, and
  descriptions/schemas are rejected rather than silently truncated; 10 × 15
  entries is tested.
- Every federation admin change writes one audit event with actor, time,
  record ID and digest; pin, suspect/quarantine and approve are audited and a
  suspect record is hidden and not callable until approved.
- Remote metadata uses the local length, secret and prompt-injection rules and
  is tested against a hostile local socket.

Still risky:

- No live public HTTPS upstream or live TLS peer was probed; TLS and redirect
  failures are proven with injected transport errors/responses, and the real
  socket is HTTP on `127.0.0.1`. A production upstream still depends on the
  host's real DNS, TLS stack and MCP server handshake.
- `allowLocal` is a test-only switch. Production validation still requires
  HTTPS/443/public addresses; if a future caller passes `allowLocal` in
  production options, loopback HTTP becomes reachable. It is only wired from
  test hooks (`UpstreamStoreOptions.probe.allowLocal` / validation options).
- Audit writes use the local `TraceStore` file; a disk write failure is
  swallowed so the admin response still reflects the completed change, and
  audit durability therefore depends on the local disk. `/api/audit` is
  operator-only as before.
- A suspect record keeps its old snapshot/pin on disk for approval, and
  `approve` restores the verified snapshot without a fresh network probe; if
  a remote change happened while quarantined, drift is only noticed on the
  next probe. A process restart still re-probes enabled records (including a
  suspect record, which stays suspect and hidden).
- The memory-load GC number stays close to its unchanged 20% threshold on this
  VM; the first passing run is reported above. Path B OAuth/tenants remain out
  of scope.
