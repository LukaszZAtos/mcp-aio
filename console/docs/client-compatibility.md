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
| Python SDK `mcp` 2.3.0 (Python 3.12) | HTTP | 2026-07-28 | pass | 2026-12-16 |
| Python SDK `mcp` 2.3.0 (Python 3.12) | HTTP | 2025-11-25 | pass | 2026-12-16 |
| Python SDK `mcp` 2.3.0 (Python 3.12) | stdio (`dist-server/stdio.mjs`) | 2025-11-25 | pass | 2026-12-16 |
| nginx 1.24.0 | HTTP proxy: SSE, session, headers | 2025-11-25 | pass | 2026-12-16 |
| nginx 1.24.0 | HTTP proxy: Origin and version headers | 2026-07-28 | pass | 2026-12-16 |
| Caddy 2.10.2 | HTTP proxy: SSE, session, headers | 2025-11-25 | pass | 2026-12-16 |
| Caddy 2.10.2 | HTTP proxy: Origin and version headers | 2026-07-28 | pass | 2026-12-16 |

## What the run measured

Local run on Node 24.22.1 and Python 3.12.3 (CI runs the same job on Node 22
with the runner's Python 3.12):

- TypeScript client: HTTP 2026-07-28 1.35 s, HTTP 2025-11-25 1.27 s, stdio 1.18 s.
- Python client: HTTP 2026-07-28 0.82 s, HTTP 2025-11-25 2.34 s, stdio 1.14 s.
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
- Proxies: first SSE chunk arrived after 8 ms through nginx and 6 ms through
  Caddy; the slow stream finished after 1633 ms and 1614 ms. The SSE headers
  (`Content-Type`, `Cache-Control: no-cache, no-transform`,
  `X-Accel-Buffering: no`) arrived intact. An allowed `Origin` passed, a foreign
  `Origin` reached the server's 403 check, and `MCP-Protocol-Version`,
  `Mcp-Method` and `Mcp-Session-Id` passed unchanged (a mismatched version
  still got the server's 400 `-32020`).

No client or proxy failed.

## Run it yourself

```sh
cd console
npm run build:server
PYTHON_BIN=/path/to/venv/bin/python \
NGINX_BIN=/path/to/nginx CADDY_BIN=/path/to/caddy \
npm run test:interop
```

The Python SDK needs Python 3.10+; the test used Python 3.12, which is the
available runner version. Proxy configs: [nginx-mcp.conf](../deploy/proxy/nginx-mcp.conf)
and [Caddyfile](../deploy/proxy/Caddyfile). Client tests:
`tests/interop.test.ts` and `tests/proxy-interop.test.ts`.
