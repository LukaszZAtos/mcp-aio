# Failure recovery

What an agent sees when the transport breaks, and whether it may retry. The
numbers below come from `console/tests/failure-recovery.test.ts`, which drives
the built server over real HTTP and real nginx and Caddy with every endpoint on
127.0.0.1 (no external network). Local run: 8 scenarios, 22.2 s, all passed.
CI runs the same suite inside the `client-interop` job on Node 22 with a
2-minute step timeout.

## What the client sees

| Failure | What the client sees | Retry? | What to do |
| --- | --- | --- | --- |
| Proxy killed in the middle of an SSE stream (nginx, Caddy) | Stream read fails with `TypeError: terminated` (`SocketError: other side closed`). No tool result arrives; the response is incomplete. The server may finish the call after the break (`completes=1`) even though the client got nothing. | Yes for `safe_read_only` and `safe_idempotent`; only with the same `Idempotency-Key` for `never_retry`. | Read the `Retry safety:` field in the tool description. A fresh proxy can carry the retry on the same server session; for a write reuse the same key and arguments. |
| Server killed during a long call, then restarted | In-flight SSE breaks with `TypeError: terminated` and no result. After restart an old legacy `Mcp-Session-Id` gets HTTP 404 with JSON-RPC `-32001` and `error.data = { code: "SESSION_EXPIRED", retryable: true, recovery: "initialize" }`. Modern 2026-07-28 is stateless and `tools/list` works again without a session. | Yes after session recovery. | For a legacy session send `initialize` again and get a new `Mcp-Session-Id`; do not reuse the old id. Then retry a read-only or idempotent call, or a write with the same `Idempotency-Key`. |
| One-time SSE ticket expired | `GET /api/events?ticket=...` answers HTTP 401 with `code: "SSE_TICKET_EXPIRED"`, `retryable: true`, and a hint. No stream opens. | Yes. | Request a fresh ticket with `POST /api/events/ticket` and reconnect. Tickets are one-time use; the default lifetime is 60 s (`AGENT_ENV_SSE_TICKET_TTL_MS`). |
| Client timeout shorter than the server answer | The client gets its own `TimeoutError` (or abort error); no JSON-RPC response and no tool result. The server cancels the upstream call (`aborts=1`). | Yes for `safe_read_only` and `safe_idempotent`; for `never_retry` only with the same `Idempotency-Key`. | Treat the outcome as unknown for a write. Retry read-only calls normally; for a write reuse the key and the exact same arguments. |
| Slow reader that stops reading the stream | If the reader resumes, it still receives the complete result after the call finished. Other clients are not blocked (`tools/list` answered in 107 ms while the reader was paused). If the reader abandons the stream, it never receives the result and the server may still finish the call (`completes=1`). | Same rules as a proxy break. | Do not assume a paused stream failed. If you close it, treat a write as unknown and retry only with the same `Idempotency-Key`. |
| Connection dropped after the write completed | Client gets `TypeError: fetch failed` (`SocketError: other side closed`) with no response bytes. The server completed the write and persisted the idempotency result before sending its response. | Yes, with the same `Idempotency-Key` and arguments. Never repeat an unkeyed `never_retry` write. | Send the identical call with the same `Idempotency-Key`; the server returns the first result and does not write again (also after a restart). Different arguments on the same key return `IDEMPOTENCY_CONFLICT`. |

## Retry safety in `tools/list`

Every tool description in `tools/list` carries one `Retry safety:` field,
derived from the tool's MCP annotations (`readOnlyHint`, `idempotentHint`):

| Field | Rule | Count (386 tools) | Examples |
| --- | --- | ---: | --- |
| `Retry safety: safe_read_only.` | Reads only; repeating has no state change. | 174 | `memory_get`, `web_fetch`, `fs_read`, `git_log`, `tool_search` |
| `Retry safety: safe_idempotent (same arguments have no extra effect).` | Read/write whose repeated call with the same arguments has no extra effect. | 108 | `memory_set`, `task_add`, `fs_write`, `handover_save` |
| `Retry safety: never_retry (retry only with the same Idempotency-Key).` | May have side effects; never repeat automatically. | 100 | `http_request` (all methods), `sandbox_exec`, `deploy_run`, `git_commit`, `pr_create` |

`http_request` is `never_retry` because its method decides whether it writes;
always use `Idempotency-Key` for a mutating request you may need to retry.

Clients built on `@ai-sdk/mcp` 2.0.120 decide automatic retry from the exact
camelCase fields `annotations.readOnlyHint` and `annotations.idempotentHint`:
a tool is repeatable when either field is `true`, and other tools are retried
only when the connection could not open. Our `Retry safety:` labels and
internal `retrySafetyFor` use the same rule. `console/tests/tool-surface.test.ts`
and `console/tests/failure-recovery.test.ts` pin the four annotation names, that
rule and the matching description text for all 386 tools offline.

R423 fixed repeated `memory_set` append calls in the store so an identical
append returns `duplicate` without changing the note. A few tools keep a known
annotation mismatch because changing `tools/list` annotations would change all
profile prefix hashes without a release version bump: `workflow_dojo_routing_flowchart`
(creates a run / appends a step), `mcp_fleet_health_probe` and
`mcp_fleet_heartbeat_poll` (append telemetry), `ai_provider_test` (writes the
test outcome) and `ai_complete` (new billable completion); `mcp_apps_status`
keeps its documented conditional approval exception. They are listed in
`console/docs/proof/r423-retry-safety.md` for the next release decision.

For a `never_retry` write, send `Idempotency-Key` (or `X-Idempotency-Key`) with
1-200 characters from `A-Z a-z 0-9 . _ : -`. The key is scoped to the caller,
tool and key. The first result is stored in `resilience.json` inside `AGENT_ENV_HOME`
and replayed on retry, including after a server restart. The default retention
is 10 minutes (`AGENT_ENV_IDEMPOTENCY_TTL_MS`). The same key with different
arguments is rejected with `IDEMPOTENCY_CONFLICT`, so a key can never authorize
a different write. Idempotent replay applies to a write that reached a result;
if the write is still in flight when the client breaks, the server may still
finish it (see the table), which is why the retry must reuse the same key.

## Run it yourself

```sh
cd console
npm run build:server
NGINX_BIN=/path/to/nginx CADDY_BIN=/path/to/caddy npm run test:failure-recovery
```

`npm run test:interop` also runs this suite after the official client and proxy
interoperability checks. See [client-compatibility.md](client-compatibility.md)
for the client matrix.
