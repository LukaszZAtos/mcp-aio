# Checking an external MCP catalog

The console exposes four admin routes. The probe checks the catalog without
calling its tools. After a successful probe, use `tool_search` with
`group: "upstream"` or Code Mode `mcp.search`; pass the resolved name to
`tool_describe` for the sanitized schema. External descriptions are
untrusted data. The caller needs write access and the bridge group;
discovery leaves `tools/list` unchanged.

Call the resolved name through `tool_dispatch` or Code Mode `mcp.call`.
Both require policy enforcement and the `mcp_bridge_call` gate, which
defaults to operator approval. Check namespace, original tool name and
arguments; approval includes the verified digest. A new probe or config
change invalidates a pending decision. Upstream annotations cannot grant
access.

Calls use a fresh connection, the configured timeout (maximum 60 s) and a
5 MiB response limit, with a 32-level nesting limit and 50,000-node budget.
The artifact path handles large inline results. Treat returned content and
errors as untrusted. A tool error leaves the server ready; a transport or
protocol failure hides the catalog until another good probe. Check the
remote operation before retrying a timed-out write.

A restart requires a fresh probe. During probing, after a failed check or
when another process changes the record, discovery hides the old snapshot;
built-in tools remain. `GET /upstream` reports an unverified saved catalog
as `probing` with zero available tools and tokens; the pin stays. If another
process replaced the catalog, probe on the host that serves the agent.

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

Earlier builds returned `auth_not_bound`; the current binding is a JSON
object of env-var name to exact normalized URL, for example
`{"DOCS_MCP_TOKEN":"https://docs.example.com/mcp","OTHER_TOKEN":"https://other.example.com/mcp"}`.
A plain URL string, missing key, different host/path or stale trailing slash
returns `auth_unavailable`; `auth_not_bound` is no longer emitted. There is
no fallback to an unbound process variable and no secret field on the
record. Update the binding on every host and re-run the probe. A failed
binding sends no request and puts no secret in the response, disk or logs.

## When a probe fails

An enabled record starts in `probing`; after listening, the server checks
enabled records in the background. Default deadline: 10 s;
`AGENT_ENV_UPSTREAM_PROBE_TIMEOUT_MS` accepts 1–30 s. Redirects are refused.
Catalog limit: 1 MiB across pages and 500 entries before filtering; every
HTTP response has a 5 MiB limit.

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
| `global_tool_limit` | Ready upstream tool count plus this catalog exceeds 30; ready totals stay unchanged. |
| `global_budget_exceeded` | Ready upstream tool tokens plus this catalog exceed 8,000 tokens; ready totals stay unchanged. |
| `context_budget` | The catalog exceeds a per-server budget or schema limit. |

The first accepted catalog pins the resolved names, descriptions and schemas.
A changed digest leaves the record `degraded` with the old pin and a
`pendingDigest`. Verify the change with the upstream owner before posting
`{"approveDigest":"<verified SHA-256 hex>"}` to the probe route; approval
applies only to that catalog. A duplicate active probe, disabled record or
configuration change returns 409. A failed probe cannot replace another
server's catalog.

## No local target in production (R368)

The production federation API has no `allowLocal` switch. `probeUpstream`,
`UpstreamStore`, `validateUpstreamUrl` and `fetchGuarded` do not accept one.
A loopback probe fails before any request with
`{"status":"degraded","reason":"blocked_target:loopback"}`; admin URL
validation refuses it with `UPSTREAM_INVALID_URL`. An unknown `allowLocal`
field does not open the guard.

Local-socket tests use `console/agent-env-mcp-server/src/federation/test-factory.ts`
(`probeUpstreamForTest`, `fetchGuardedForTest`). Only tests import it; it
enters a test-only SSRF context for one call, so production has no loopback
HTTP path through the federation API.

## Audit fallback (R368)

Every federation admin change writes one audit event to the trace store.
If that write fails, the same event (`fallback: true`) is appended to
`$AGENT_ENV_HOME/audit-fallback.jsonl` and the admin response carries
`auditDegraded: true`; `GET /upstream` also returns it for the rest of the
process lifetime. The fallback line keeps actor, time, action, record ID and
digest. Normal writes report `auditDegraded: false`.

## Approving a suspect record (R368)

`POST /upstream/:id/approve` runs a fresh probe when the network is
available and compares the returned digest with the kept snapshot and pin.
A match restores `ready` and call access. A changed digest stays `degraded`
and `suspect`, sets `driftDetected: true` and records `pendingDigest`; it is
not callable. Offline approval uses the kept snapshot, clears `suspect`,
keeps the pin and leaves `degraded` with `unverified: true`, `toolCount: 0`
and no discovery or call access. The next good probe restores it.

## Live public HTTPS upstream test (R368, R379)

The optional `console/tests/live-upstream.test.ts` is outside `npm test`.
Run it with `AGENT_ENV_LIVE_UPSTREAM_TEST=1`; it skips without network and
uses DeepWiki `https://mcp.deepwiki.com/mcp`, with optional
`AGENT_ENV_LIVE_UPSTREAM_URL` and bearer `AGENT_ENV_LIVE_UPSTREAM_TOKEN`
bound to that exact URL. `.github/workflows/live-upstream.yml` runs it nightly.

R387 adds two `workflow_dispatch` inputs to `ci.yml`: `force_live_upstream`
(boolean, default `false`) forces the live step on a manual dispatch, and the
optional `live_upstream_url` string overrides the upstream URL (empty uses the
public DeepWiki URL or `AGENT_ENV_LIVE_UPSTREAM_URL`) so a manual run can prove
the network-miss SKIP path. The step name is `Probe one public upstream once
(pull request or forced dispatch)`.

R379 adds a bounded PR mode in `ci.yml` `security-scan`:
`AGENT_ENV_LIVE_UPSTREAM_PR=1` tries one upstream once with a 5 s timeout,
a hard 20 s step timeout (exit 124 maps to SKIP/0) and a 12 h cache at
console/.cache/live-upstream/probe.json (`actions/cache@v6`). A network miss
logs `SKIP R379 PR live upstream ...` and exits 0; exit 1 is only a contract
break. The nightly workflow keeps the full probe.
