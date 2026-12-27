# External agent simulator (R549)

`console/scripts/external-agent-simulator.mts` drives one complete external
client path against the real server for six hosts:

- `claude-code`
- `claude-desktop`
- `cursor`
- `vscode`
- `mcp-inspector`
- `opencode`

Every host is simulated with its own client identity
(`mcp-aio-simulator/<host>`) and its own operator token, so events and sessions
stay isolated just like six separate agents.

## Path per host

1. **list** — modern `tools/list` (`2026-07-28`) with MCP Apps and events
   capabilities. It checks the 397-tool catalogue and `_meta.ui.resourceUri`
   (`mcp_apps_status` points at `ui://mcp-aio/server-status`).
2. **call / MCP Apps** — `tools/call` for `mcp_apps_status` returns
   `structuredContent`, then `resources/read` reads the `ui://` resource and
   checks the MCP Apps MIME type (`text/html;profile=mcp-app`), HTML5 doctype
   and view byte length.
3. **elicitation** — `memory_set` seeds a note, `memory_delete` answers
   `resultType: "input_required"` with an `approve` input request and a signed
   `requestState`; the retry with the same arguments, `requestState` and
   `inputResponses.approve` (`action: "accept"`, `content: { approve: true }`)
   completes and deletes the note; `memory_get` confirms it is gone.
4. **OAuth** — discovery (`/.well-known/oauth-protected-resource` and
   `/.well-known/oauth-authorization-server`), RFC 7591 registration, PKCE S256
   authorization request, operator passcode login, consent approval, token
   exchange with the bound resource, then `tools/list` and a read-only
   `env_overview` call with the `mcp:call` token.
5. **events** — opens `events/stream` for `feedback.created` (SSE), waits for
   `notifications/events/active`, creates a webhook subscription with
   `events/subscribe`, triggers `submit_feedback`, waits for
   `notifications/events/event` carrying that feedback id, and removes the
   subscription with `events/unsubscribe`.

## Determinism and isolation

The simulator starts the server as a child process on a free loopback port
with a temporary `AGENT_ENV_HOME` and workspace, an in-test passcode, a local
webhook receiver on `127.0.0.1`, and only loopback HTTP. It enables the events
and webhook test switches and never contacts an external host.

The report contains no timestamps, tokens, client ids, authorization codes,
PKCE verifiers, subscription ids or feedback ids. It is written to
`console/docs/proof/r549-external-agent-simulation.json`:

```json
{
  "format": "mcp-aio-external-agent-simulation-v1",
  "protocolVersion": "2026-07-28",
  "hosts": [{ "host": "claude-code", "steps": { "...": "booleans/counts" }, "ok": true }],
  "summary": { "hosts": 6, "okHosts": 6, "allOk": true, "steps": ["list", "call", "mcpApps", "elicitation", "oauth", "events"] }
}
```

## Running it

From `console/`:

```sh
npx tsx scripts/external-agent-simulator.mts
npx tsx tests/external-agent-simulator.test.ts
```

The script writes the report. The test runs the simulator again and requires
`assert.deepEqual(actual, expected)` against the committed report.

`tests/external-agent-simulator.test.ts` is its own planned suite command in
shard 4 of `scripts/test-plan.mjs`. It adds no external dependency and no
network access outside loopback. Proof is in `console/docs/proof/r549-audit.md`.
