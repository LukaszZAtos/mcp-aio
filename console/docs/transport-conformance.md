# Transport conformance: `/mcp` against the MCP specification

Checked against the current MCP specification revision **2026-07-28**
(Streamable HTTP is stateless: POST only, no sessions, no GET stream, no
`Last-Event-ID` resumption, no `ping`) and against the legacy **2025-11-25**
rules that the stateless fallback still serves for clients using `initialize`.

The executable checklist is `console/tests/transport-conformance.test.ts`
(part of `npm test` in `console/`). Each section of the test matches a section
of the table below. Run it alone from `console/`:

```sh
npx tsx tests/transport-conformance.test.ts
```

## Requirements and status

| # | Requirement (spec) | Status | Evidence / note |
| --- | --- | --- | --- |
| 1 | `Origin` MUST be validated on all incoming connections; a present invalid `Origin` MUST get `403` (2026-07-28 and 2025-11-25) | **Pass (fixed here)** | Was missing: any `Origin` got `200`. Now missing `Origin` passes (non-browser clients). Allowed browser origins come from the configured public origin (`APP_URL`), the deploy URL, `AGENT_ENV_MCP_ALLOWED_ORIGINS` and, for local development and tests, a loopback Host; they are never derived from an arbitrary Host or `X-Forwarded-Host` header. Foreign, `null`, malformed and non-http(s) origins get `403` before auth. Test section 1. |
| 2 | `MCP-Protocol-Version` on 2026-07-28 POST: required, must equal the body envelope, unsupported version is `UnsupportedProtocolVersionError` `400` | **Pass** | SDK `createMcpHandler`: missing or mismatching header is `400` `-32020`; unsupported version is `400` `-32022` with `supported: ["2026-07-28"]`. Test section 2. |
| 3 | `MCP-Protocol-Version` on 2025-era requests: valid value accepted, missing header defaults to `2025-03-26`, invalid value `400` | **Pass** | Legacy transport answers `400` for an unknown version; a missing header works. Test section 2. |
| 4 | `initialize` version negotiation: echo a supported version, otherwise answer with the server's latest supported version | **Pass** | All versions in `SUPPORTED_PROTOCOL_VERSIONS` (2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05, 2024-10-07) are echoed; unknown version gets `2025-11-25`. Test section 2. |
| 5 | 2026-07-28 standard headers `Mcp-Method` / `Mcp-Name` required and must match the body; unknown method is `404` `-32601` | **Pass** | Mismatch or missing header is `400` `-32020`; `ping` on the modern path is `404` `-32601` (removed in 2026-07-28). Test section 2. |
| 6 | `Accept`: legacy clients must send `application/json` and `text/event-stream`; request returns `text/event-stream` or `application/json`; POST Content-Type must be `application/json` | **Pass** | Legacy missing or partial `Accept` is `406`; missing/non-JSON `Content-Type` is `415`; legacy answers `text/event-stream`, modern answers `application/json`. Modern path tolerates a missing `Accept` because 2026-07-28 puts that requirement on the client and permits a JSON answer. Test section 3. |
| 7 | SSE responses: `Content-Type: text/event-stream`, `event: message` events with JSON-RPC `data`, final response ends the stream; servers SHOULD send `X-Accel-Buffering: no` | **Pass (streaming fixed here)** | Headers and event format are checked in test section 4. The handler used to read the whole body before sending; it now forwards complete SSE lines as they arrive and propagates a client disconnect as an abort signal to the request. |
| 8 | 2026-07-28: GET to the endpoint is `405`; `Last-Event-ID` is ignored and streams are not resumable | **Pass** | GET (also with `Last-Event-ID`) is `405`; a POST carrying `Last-Event-ID` is served normally. Test section 4. |
| 9 | Session IDs: a stateless server does not mint one (2025: MAY); 2026-07-28 ignores `Mcp-Session-Id` and does not echo it; if a server uses sessions it answers `400` without the header and `404` after termination | **Pass by stateless design** | No session ID is minted or echoed in `Mcp-Session-Id` in either era. A client-supplied `Mcp-Session-Id` is ignored for protocol state; it is only a sanitized telemetry label (`X-MCP-Session-Id`, with `X-MCP-Session-Warning` when sanitized). Test section 5. |
| 10 | `DELETE` terminates a session, or the server may answer `405` if it does not allow clients to terminate sessions | **Pass (405 by design)** | DELETE is `405` with a JSON-RPC error in both eras; there is no server session to delete. Test section 5. |
| 11 | `notifications/initialized` and notifications accepted by the server MUST get `202 Accepted` with no body | **Pass** | `202` with an empty body. Test section 6. |
| 12 | `ping` (2025-era) returns an empty result; removed in 2026-07-28 | **Pass** | Legacy `ping` returns `200` `{}`; modern `ping` returns `404` `-32601`. Test sections 2 and 6. |
| 13 | `notifications/cancelled` (2025-era): transport accepts the notification with `202`; receiver SHOULD stop the cancelled request and MUST NOT answer it | **Partial, accepted limitation** | The notification is accepted with `202` and no body. It cannot cancel an already in-flight exchange because every request runs its own stateless server instance and there is no shared session or request registry. Cancellation works for the modern era by closing the SSE response stream, which now aborts the request signal. Test sections 4 and 6. |

## Deliberate omissions in the transport

- **Sessions and `Mcp-Session-Id` state.** The endpoint is stateless in both
  eras; 2026-07-28 removed protocol-level sessions and its backwards
  compatibility rules say to ignore `Mcp-Session-Id`. Adding stateful sessions
  would reintroduce shared state the rest of the console does not use.
- **Standalone GET stream and SSE resumability (`Last-Event-ID`).** 2026-07-28
  removed the GET stream and stream resumability; the legacy fallback answers
  `405` for GET so it is compliant with the 2025-11-25 rule that allows `405`
  when no standalone stream is offered. There is no durable event store, so
  SSE events carry no `id` and no priming event is sent.
- **Cancellation notification correlation.** See row 13: per-request stateless
  serving has no shared in-flight request table. Closing the response stream is
  the 2026-07-28 cancellation signal and is propagated as an abort signal.
- **Origin allowlist defaults.** The allowed browser origins are `APP_URL`, the
  deploy URL (`https://mcp.zielu.uk` by default), `AGENT_ENV_MCP_ALLOWED_ORIGINS`
  and a loopback Host for local development/tests. A browser MCP host on another
  origin must be added to `AGENT_ENV_MCP_ALLOWED_ORIGINS` (comma-separated
  origins). The allowlist is not built from the request `Host` or
  `X-Forwarded-Host`, so a DNS-rebinding request with a matching attacker Host
  and Origin is still rejected.
