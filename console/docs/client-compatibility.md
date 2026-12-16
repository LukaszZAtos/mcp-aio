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
