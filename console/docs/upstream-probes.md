# Checking an external MCP catalog

The console exposes four admin routes. The probe checks the catalog without
calling any of its tools. After a successful probe in this process, use
`tool_search` with `group: "upstream"` or Code Mode `mcp.search`. Pass the
resolved name to `tool_describe` for the sanitized schema and example.
External descriptions are untrusted data. The caller needs write access
and the bridge group. Discovery leaves `tools/list` unchanged.

Call the resolved name through `tool_dispatch` or Code Mode `mcp.call`.
Both routes require policy enforcement and use the `mcp_bridge_call`
gate. Its default policy requires operator approval. Check the namespace,
original tool name and arguments before approving. The approval includes
the verified record digest. A new probe or configuration change can
invalidate a pending decision. Upstream annotations cannot grant access.

Calls use a fresh connection, the configured tool timeout (maximum 60 s)
and a 5 MiB response limit. The result also has a 32-level nesting limit
and a 50,000-node processing budget. The normal artifact path handles
large inline results. Treat returned content as untrusted data, including
tool errors. A tool error leaves the server ready. A transport or protocol
failure hides the catalog until another successful probe. Check the
remote operation before retrying a timed-out write.

A restart requires a fresh probe. During probing, after a failed check,
or when another process changes the record, discovery hides the old
snapshot. Built-in tools remain available. On this host, `GET /upstream`
reports an unverified saved catalog as `probing` with zero available tools
and tokens. The saved pin stays intact. If a separate process replaced
the catalog, run a new probe on the host that serves the agent.

1. Register a server with `POST /upstream`. Use a unique lowercase namespace
   and a public HTTPS endpoint on port 443. The endpoint must support MCP
   initialization and paginated `tools/list` over Streamable HTTP.
2. Run `POST /upstream/:id/probe` with an empty JSON object.
3. Check `GET /upstream` for the status, pin, tool count and catalog tokens.
   Only ready records contribute to the [budgets](context-cost-model.md#federation-catalog-budgets-t117).
4. Disable a server by posting its configuration again with `enabled: false`.
   Use `DELETE /upstream/:id` to remove it and its pin.

Example registration with optional authentication

```json
{
  "name": "docs",
  "url": "https://docs.example.com/mcp",
  "transport": "streamable-http",
  "auth": { "header": "Authorization", "envVar": "DOCS_MCP_TOKEN" }
}
```

For authenticated probes, set the credential on the host. Bind the variable
to the exact normalized URL using the server environment setting
`AGENT_ENV_UPSTREAM_AUTH_URLS={"DOCS_MCP_TOKEN":"https://docs.example.com/mcp"}`.
This prevents an admin changing a URL from forwarding a host credential
elsewhere. Missing, malformed or mismatched bindings return `auth_unavailable`. A
bound variable with no value returns `env_var_missing:<VAR>`; no request is
sent. Authorization uses a Bearer prefix. X-API-Key uses the raw value.
Omit `auth` for public endpoints. Credentials never belong in the JSON body.

### Migrating from the single-URL binding

Earlier federation builds used a single-URL binding and returned
`auth_not_bound` when the binding failed. The current format is a JSON object
whose keys are env-var names and whose values are the exact normalized record
URLs:

```json
{
  "DOCS_MCP_TOKEN": "https://docs.example.com/mcp",
  "OTHER_TOKEN": "https://other.example.com/mcp"
}
```

A plain URL string, a missing key, a different host, a different path or a
stale trailing slash is refused with `auth_unavailable` (the old
`auth_not_bound` name is no longer emitted). There is no fallback to an
unbound process variable and no secret field on the record. Update
`AGENT_ENV_UPSTREAM_AUTH_URLS` on every host that runs probes or calls, and
keep each credential in its own env var. Re-run the probe after the change;
a failed binding sends no request and leaves `failure: "auth_unavailable"`
with no secret in the response, disk record or logs.

## When a probe fails

An enabled record starts in `probing`. After the server starts listening it
checks enabled records in the background. The default probe deadline is
10 seconds. Set `AGENT_ENV_UPSTREAM_PROBE_TIMEOUT_MS` to a positive integer
to adjust it up to 30 seconds. Redirects are refused. The catalog limit
is 1 MiB across pages and 500 entries before filtering. Every HTTP response
also has a 5 MiB limit.

### Probe failure codes

The record keeps a stable sanitized `failure` code. Raw response bodies,
certificate details, paths and credentials never enter the code.

| Code | Cause |
| --- | --- |
| `redirect_rejected:<status>` | A redirect is refused with no follow-up request; auth stays on the first origin. |
| `timeout` | The probe deadline expired. |
| `payload_too_large` | An HTTP body exceeded 5 MiB or a `tools/list` body exceeded 1 MiB. |
| `list_limit` | More than 500 entries or an invalid or looped cursor before filtering. |
| `tls_failed` | TLS handshake or certificate failure. |
| `invalid_jsonrpc` | Invalid JSON, JSON-RPC envelope, JSON-RPC error response or bad `tools/list` shape. |
| `probe_failed` | Other transport failure or a non-2xx HTTP response. |
| `blocked_target:<reason>` | The SSRF guard refused the scheme, port, host, loopback, private or DNS target before a request. |
| `auth_unavailable` | Missing, malformed or host-mismatched `AGENT_ENV_UPSTREAM_AUTH_URLS` binding, or an unusable credential value. |
| `env_var_missing:<VAR>` | A bound auth variable has no value; no request is sent; the variable name is shown, not its value. |
| `disabled` | The record is disabled. |
| `tools_unavailable` | The upstream has no tools capability. |
| `invalid_catalog` | The catalog is invalid or echoes a configured credential. |
| `context_budget` | The catalog exceeds a federation budget or schema limit. |

The first accepted catalog pins the resolved names, descriptions and schemas.
A changed digest leaves the record in `degraded` with the old pin and a
`pendingDigest`. Independently verify the change with the upstream owner
before posting `{"approveDigest":"<verified SHA-256 hex>"}` to the probe
route. Approval only applies to that exact catalog. A duplicate active
probe, a disabled record or an intervening configuration change returns 409.
A failed probe cannot replace another server's catalog.

## No local target in production (R368)

The production federation API has no `allowLocal` switch. `probeUpstream`,
`UpstreamStore`, `validateUpstreamUrl` and `fetchGuarded` do not accept one.
A production probe of a loopback URL fails before any network request with
`{"status":"degraded","reason":"blocked_target:loopback"}`, and admin URL
validation refuses the same URL with `UPSTREAM_INVALID_URL`. Passing an
unknown `allowLocal` field in JavaScript does not open the guard.

The real local-socket tests use the separate test factory
`console/agent-env-mcp-server/src/federation/test-factory.ts`
(`probeUpstreamForTest`, `fetchGuardedForTest`). Only tests import it; the
server entry point and admin routes do not. It enters a test-only SSRF
context for one call, so production has no path to loopback HTTP through
the federation API.

## Audit fallback (R368)

Every federation admin change writes one audit event to the existing trace
store. If that write fails, the change is not silent: the same event (with
`fallback: true`) is appended to
`$AGENT_ENV_HOME/audit-fallback.jsonl`, and the admin response carries
`auditDegraded: true`. `GET /upstream` also returns `auditDegraded: true`
for the rest of the process lifetime. The fallback line keeps the actor,
time, action, record ID and digest fields. Normal writes report
`auditDegraded: false`.

## Approving a suspect record (R368)

`POST /upstream/:id/approve` runs a fresh probe when the network is
available and compares the returned digest with the kept snapshot and pin.
A matching digest restores `ready` and makes the record callable again.
A changed digest stays `degraded` and `suspect`, sets `driftDetected: true`
and records `pendingDigest`; it is not callable. Without network, approval
uses the kept snapshot, clears `suspect`, keeps the pin, and leaves the
record `degraded` with `unverified: true`, `toolCount: 0` and no discovery
or call access. The next good probe clears `unverified` and restores the
record.

## Live public HTTPS upstream test (R368, R379)

The optional test `console/tests/live-upstream.test.ts` is not part of the
88-suite `npm test` command. It runs only with
`AGENT_ENV_LIVE_UPSTREAM_TEST=1` and skips when the network is unavailable.
The public MCP server used is DeepWiki, `https://mcp.deepwiki.com/mcp`.
Override the URL with `AGENT_ENV_LIVE_UPSTREAM_URL` and optional bearer auth
with `AGENT_ENV_LIVE_UPSTREAM_TOKEN` bound to that exact URL. The test prints
the handshake result, `tools/list` entries, federation context cost and
probe time. The separate nightly workflow `.github/workflows/live-upstream.yml`
runs it on a schedule and by manual dispatch.

R387 adds two `workflow_dispatch` inputs to `ci.yml`: `force_live_upstream`
(boolean, default `false`) forces the live step on a manual dispatch, and the
optional `live_upstream_url` string overrides the upstream URL (empty uses the
public DeepWiki URL or `AGENT_ENV_LIVE_UPSTREAM_URL`) so a manual run can prove
the network-miss SKIP path. The step name is `Probe one public upstream once
(pull request or forced dispatch)`.

R379 adds a bounded pull-request mode in the `security-scan` job of `ci.yml`.
With `AGENT_ENV_LIVE_UPSTREAM_PR=1` the test tries one public upstream once,
with a 5 s probe timeout, a hard 20 s step timeout (`timeout 20s`, exit 124
maps to SKIP/exit 0) and a cached successful probe at
console/.cache/live-upstream/probe.json (12 h TTL, saved with
`actions/cache@v6`). A fresh cached probe skips the network. A network miss or
timeout logs `SKIP R379 PR live upstream ...` with the reason and exits 0, so
it never fails the build. It exits 1 only on a contract break: a wrong tool
shape from `tools/list` (missing name, malformed payload, non-object
`inputSchema`, count mismatch, duplicate name) or a wrong error shape from an
unknown `tools/call` (must be a JSON-RPC error with integer code and non-empty
message, or an MCP `isError: true` result with a text message). The nightly
workflow keeps the full DeepWiki probe.
