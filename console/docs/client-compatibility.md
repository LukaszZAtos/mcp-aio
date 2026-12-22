# Client compatibility

Checked on 2026-12-16 against the built artifacts (`npm run build:server`) with
the official MCP SDK clients. Each HTTP client runs the same scenario on the full
profile: connect/initialize, `tools/list`, two `tools/call` (`memory_set` then
`memory_get`), `resources/read` (`agentenv://manual`), cancel a slow `web_fetch`,
drop a live stream and reconnect.

| Client | Mode | Protocol version | Result | Date |
| --- | --- | --- | --- | --- |
| TypeScript SDK `@modelcontextprotocol/client` 2.5.0 (Node 22 and 24) | HTTP | 2026-07-28 | pass | 2026-12-16 |
| TypeScript SDK `@modelcontextprotocol/client` 2.5.0 (Node 22 and 24) | HTTP | 2025-11-25 | pass | 2026-12-16 |
| TypeScript SDK `@modelcontextprotocol/client` 2.5.0 (Node 22 and 24) | stdio (`dist-server/stdio.mjs`) | 2025-11-25 | pass | 2026-12-16 |
| Python SDK `mcp` 2.3.0 (Python 3.12 local, 3.14.4 CI) | HTTP | 2026-07-28 | pass | 2026-12-16 |
| Python SDK `mcp` 2.3.0 (Python 3.12 local, 3.14.4 CI) | HTTP | 2025-11-25 | pass | 2026-12-16 |
| Python SDK `mcp` 2.3.0 (Python 3.12 local, 3.14.4 CI) | stdio (`dist-server/stdio.mjs`) | 2025-11-25 | pass | 2026-12-16 |
| nginx 1.24.0 local / 1.28.3 CI | HTTP proxy: SSE, session, headers | 2025-11-25 | pass | 2026-12-16 |
| nginx 1.24.0 local / 1.28.3 CI | HTTP proxy: Origin and version headers | 2026-07-28 | pass | 2026-12-16 |
| Caddy 2.10.2 | HTTP proxy: SSE, session, headers | 2025-11-25 | pass | 2026-12-16 |
| Caddy 2.10.2 | HTTP proxy: Origin and version headers | 2026-07-28 | pass | 2026-12-16 |

## Events and the `Mcp-Name` header (read 2026-12-21)

The client run above covers core methods, not `events/*`. For Events over
Streamable HTTP on protocol 2026-07-28, **client SDK 2.6.0 or newer is the
minimum client version**: `@modelcontextprotocol/client` 2.6.0 (released
2026-12-17) sends `Mcp-Name` equal to `params.name` on `events/poll`,
`events/stream`, `events/subscribe` and `events/unsubscribe`, as SEP-3415
requires for routing and rate-limiting by event type. Clients built on SDK
2.5.0 or older do not send it. Our SDK 2.6.0 handler requires the header on
2026-07-28 whether or not the server serves Events, so older clients get
HTTP `400 Bad Request` with `-32020` (`HeaderMismatch`) for a missing or
mismatched header. A server should keep that refusal and validate the
header against the body; the fix for an older client is a client upgrade.
MCP Inspector 2.20.0 (PR #3352, merged 2026-12-20) and the reference
servers (PR #6009, merged 2026-12-20) rely on the SDK 2.6.0 transport and
pin the refusal on all four methods.

Sources (read 2026-12-21):

- [SEP-3415 Events extension](https://modelcontextprotocol.io/seps/3415-events-extension)
- [MCP specification 2026-07-28, Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)
- [TypeScript SDK 2.6.0 release](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.6.0) and [client CHANGELOG](https://github.com/modelcontextprotocol/typescript-sdk/blob/v2.6.0/packages/client/CHANGELOG.md)
- [Inspector PR #3352](https://github.com/modelcontextprotocol/inspector/pull/3352)
- [Reference servers PR #6009](https://github.com/modelcontextprotocol/servers/pull/6009)

Known host limit: Kiro CLI v3 3.10.3 ignores `notifications/tools/list_changed`
([Kiro issue #12852](https://github.com/kirodotdev/Kiro/issues/12852),
2026-12-15). After a catalog or bridge change, reconnect MCP (`/mcp`) or restart
the session; hot reload of `mcp.json` still works.

## What the run measured

Local run on Node 24.22.1 and Python 3.12.3 with nginx 1.24.0. CI runs the
same job on Node 22.23.5 with the runner's available Python 3.14.4 and nginx
1.28.3; all six client scenarios and both proxies passed there too.

- TypeScript client (local / CI): HTTP 2026-07-28 1.35 / 1.17 s, HTTP
  2025-11-25 1.27 / 1.13 s, stdio 1.18 / 0.99 s.
- Python client (local / CI): HTTP 2026-07-28 0.82 / 0.54 s, HTTP 2025-11-25
  2.34 / 2.11 s, stdio 1.14 / 0.93 s.
- Cancel: the slow `web_fetch` upstream was aborted after 22-38 ms in both
  protocol versions with both SDKs (the SDK call returned in 0-3 ms after the
  cancel/abort signal). Legacy uses `notifications/cancelled`; on 2026-07-28 the
  official SDK aborts the HTTP request, which the server treats as cancellation.
- Stream drop and reconnect: legacy drops a slow tool call's SSE POST stream
  mid-call; 2026-07-28 tool calls without progress are JSON, so the live stream
  there is `subscriptions/listen`, which the test drops and reopens on a fresh
  client. Reconnect succeeded in all four HTTP cases.
- stdio: both SDKs launch `dist-server/stdio.mjs`, complete initialize,
  `tools/list`, two `tools/call` and `resources/read`, and parse every response
  with no parse errors.
- Proxies: first SSE chunk arrived after 8 ms through nginx (1.28.3 CI) and
  6 ms through Caddy; the slow stream finished after 1630 ms and 1613 ms. The SSE headers
  (`Content-Type`, `Cache-Control: no-cache, no-transform`,
  `X-Accel-Buffering: no`) arrived intact. An allowed `Origin` passed, a foreign
  `Origin` reached the server's 403 check, and `MCP-Protocol-Version`,
  `Mcp-Method` and `Mcp-Session-Id` passed unchanged (a mismatched version
  still got the server's 400 `-32020`).

No client or proxy failed.

## Failure injection

The same suite also checks the bad path with real nginx and Caddy: a proxy
killed in the middle of an SSE stream, the server killed and restarted during
a call (old legacy session gets `SESSION_EXPIRED` with `recovery: initialize`),
an expired SSE ticket (`SSE_TICKET_EXPIRED`), a client timeout, a paused
stream reader, and a dropped response after a write completed. The write
replay with the same `Idempotency-Key` returned the first result and did not
create a second resource. Every tool in `tools/list` now carries a
`Retry safety:` field (`safe_read_only`, `safe_idempotent`, `never_retry`).
The full client-visible table is in [failure-recovery.md](failure-recovery.md).

## Client-side MCP features (R159, L7)

The server now uses the client side of the 2025/2026 protocol where it helps,
without changing `tools/list` (384 tools in 52 groups) or adding a dependency.

- **Client roots (`roots/list`)** - on a 2025-era session the server asks once
  after `initialize` and refreshes on `notifications/roots/list_changed`. Only
  absolute `file://` directories that exist are kept (maximum 20, de-duplicated);
  other entries are ignored. Client roots are an **additional** allowlist next
  to `AGENT_ENV_WORKSPACE_DIR`, never a replacement: workspace tools try the
  configured workspace first and then the client roots, while `sandbox` stays
  sandbox-only. A client without the `roots` capability, a failed `roots/list`
  or an empty list falls back to the configured workspace. The cache is per
  MCP session and is removed when the legacy session closes. The 2026-07-28 era
  has no server-to-client `roots/list`; there the configured workspace is used.
- **Resource subscriptions (`resources/subscribe` / `resources/unsubscribe`)** -
  the server advertises `resources.subscribe: true` and `resources.listChanged: true`.
  Legacy sessions keep a per-session set of subscribed URIs and receive
  `notifications/resources/updated` after a successful write tool only for
  those URIs. Modern sessions use the SDK `subscriptions/listen` stream on a
  shared in-memory event bus keyed by caller token; a tool call in one POST
  notifies a listener opened by another GET with the same token, and no other
  token or session. The notification carries only the URI, never resource
  content. Stable resources (`agentenv://setup`, `agentenv://manual`,
  `agentenv://playbooks*`, `agentenv://profiles`, `ui://*`) are rejected with
  `-32602`; subscribe to changing resources such as `agentenv://tasks`,
  `agentenv://memory/<key>`, `agentenv://skills/<slug>`, goals, handovers,
  prompts, workflows, RAG collections, orchestrator projects, governance
  policies, resume and artifacts. Since R164 a successful write that adds,
  renames or removes a dynamic resource (`memory_set` for a new key,
  `memory_delete`, `skill_create`/`skill_delete`, `task_add`/`task_remove`,
  `goal_create`/`goal_delete`, `handover_save`, `prompt_save`/`prompt_delete`,
  `workflow_save`/`workflow_delete`) also sends
  `notifications/resources/list_changed`: on 2026-07-28 it is published on the
  same per-token bus and delivered only to a `subscriptions/listen` stream
  whose filter asks for `resourcesListChanged: true` (with the same
  `subscriptionId`), and on the legacy era the connected session receives it
  through `sendResourceListChanged()`. A content-only update sends
  `resources/updated` without `list_changed`; another token receives nothing,
  and the list `ttlMs` is unchanged.
- **Tool list changes (R170/R175)** - a successful macro save/delete or bridge
  change (`mcp_bridge_sync`, `mcp_bridge_toggle`, `mcp_bridge_remove`,
  `mcp_bridge_repin`, `mcp_bridge_add` with `exposeNativeTools: true`, and
  successful REST bridge add/patch/sync/repin/delete) sends
  `notifications/tools/list_changed`. Because macros and bridge tools are
  shared by every token with the matching profile, the notification is
  broadcast to every connected 2026-07-28 bus and every active legacy session;
  on 2026-07-28 it is delivered only to `subscriptions/listen` streams with
  `toolsListChanged: true` (same `subscriptionId`, no tool details), and legacy
  sessions receive `sendToolListChanged()`. A normal `memory_set`, a read or a
  rejected REST bridge request triggers nothing. The server advertises `prompts: {}`
  without `listChanged` (R176), so a `subscriptions/listen` filter with
  `promptsListChanged: true` is not acknowledged; the native prompt list is
  fixed to five built-in prompts and no `notifications/prompts/list_changed` is
  sent; saved Prompt Studio templates
  are available through `prompt_list`/`prompt_get` and the native `template`
  prompt (`slug`, `variables_json`), not through `prompts/list`. The server
  does not advertise `completions` in `server/discover` or `initialize`.
- **Sampling (`sampling/createMessage`)** - off by default; set
  `AGENT_ENV_SAMPLING_ENABLED=1` to allow `ai_complete` to fall back to the
  client model when no AI provider is configured. The client shows its own
  consent prompt. The request carries no `tools`, so it cannot loop back into
  server tools; prompt and system text are redacted first (`sk-...`, tokens,
  bearer values and other secret patterns become `[REDACTED]`), output is
  redacted too, and size/time are capped (24k prompt, 4k system, 1024 max
  tokens, 30 s timeout, one request). A client without the `sampling`
  capability, a declined request, a timeout or the disabled flag keeps the
  existing provider error. On 2026-07-28 the server returns an `input_required`
  result with an embedded `sampling/createMessage` and reads the retry's
  `inputResponses`; on the 2025 era it calls the push API. Sampling is a client
  capability, so the server advertises no sampling capability of its own.
  Sampling is deprecated in the MCP specification since 2026-07-28 (SEP-2577);
  it stays functional for at least twelve months, but new implementations
  should not adopt it. Here the fallback stays off by default
  (`AGENT_ENV_SAMPLING_ENABLED=0`, D7/D22) and the deprecation changes no
  behaviour.

## Run it yourself

```sh
cd console
npm run build:server
PYTHON_BIN=/path/to/venv/bin/python \
NGINX_BIN=/path/to/nginx CADDY_BIN=/path/to/caddy \
npm run test:interop
```

The Python SDK needs Python >=3.10. Local runs used Python 3.12.3; the CI job
uses the runner's `python3`, which is 3.14.4 (the available version, not a
missing 3.12). Proxy configs: [nginx-mcp.conf](../deploy/proxy/nginx-mcp.conf)
and [Caddyfile](../deploy/proxy/Caddyfile). Client tests:
`tests/interop.test.ts` and `tests/proxy-interop.test.ts`.
