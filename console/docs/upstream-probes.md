# Checking an external MCP catalog

The console exposes four admin routes. The probe checks the catalog without
calling any of its tools. After a successful probe in this process, use
`tool_search` with `group: "upstream"` or Code Mode `mcp.search`. Pass the
resolved name to `tool_describe` for the sanitized schema and example.
External descriptions are untrusted data. The caller needs write access
and the bridge group. Discovery does not change `tools/list` or enable
execution. Routing calls is tracked separately in T116.

A restart requires a fresh probe. During probing, after a failed check,
or when another process changes the record, discovery hides the old
snapshot. Built-in tools remain available.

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
elsewhere. Missing or mismatched bindings return `auth_not_bound`.
Authorization uses a Bearer prefix. X-API-Key uses the raw value. Omit
`auth` for public endpoints. Credentials never belong in the JSON body.

## When a probe fails

An enabled record starts in `probing`. After the server starts listening it
checks enabled records in the background. The default probe deadline is
10 seconds. Set `AGENT_ENV_UPSTREAM_PROBE_TIMEOUT_MS` to a positive integer
to adjust it up to 30 seconds. Redirects are refused. The catalog limit
is 1 MiB across pages and 500 entries before filtering. Every HTTP response
also has a 5 MiB limit.

The first accepted catalog pins the resolved names, descriptions and schemas.
A changed digest leaves the record in `degraded` with the old pin and a
`pendingDigest`. Independently verify the change with the upstream owner
before posting `{"approveDigest":"<verified SHA-256 hex>"}` to the probe
route. Approval only applies to that exact catalog. A duplicate active
probe, a disabled record or an intervening configuration change returns 409.
A failed probe cannot replace another server's catalog.
