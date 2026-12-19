# Transport conformance: `/mcp` against the MCP specification

Checked against the current MCP specification revision **2026-07-28**
(Streamable HTTP is stateless: POST only, no sessions, no GET stream, no
`Last-Event-ID` resumption, no `ping`) and against the legacy **2025-11-25**
rules. A legacy client that sends `initialize` gets an in-memory session
(`Mcp-Session-Id`) with cancellable requests, a standalone `GET` stream and an
expiring SSE replay buffer. Legacy requests without a session keep the old
stateless fallback.

The executable checklist is `console/tests/transport-conformance.test.ts`
(part of `npm test` in `console/`). Each section of the test matches a section
of the table below. Run it alone from `console/`:

```sh
npx tsx tests/transport-conformance.test.ts
```

## Requirements and status

| # | Requirement (spec) | Status | Evidence / note |
| --- | --- | --- | --- |
| 1 | `Origin` MUST be validated on all incoming connections; a present invalid `Origin` MUST get `403` (2026-07-28 and 2025-11-25) | **Pass** | Was missing: any `Origin` got `200`. Missing `Origin` passes (non-browser clients). Allowed browser origins come from the configured public origin (`APP_URL`), the deploy URL, `AGENT_ENV_MCP_ALLOWED_ORIGINS` and, for local development and tests, a loopback Host; they are never derived from an arbitrary Host or `X-Forwarded-Host` header. Foreign, `null`, malformed and non-http(s) origins get `403` before auth. Test section 1. |
| 2 | `MCP-Protocol-Version` on 2026-07-28 POST: required, must equal the body envelope, unsupported version is `UnsupportedProtocolVersionError` `400` | **Pass** | SDK `createMcpHandler`: missing or mismatching header is `400` `-32020`; unsupported version is `400` `-32022` with `supported: ["2026-07-28"]`. Test section 2. |
| 3 | `MCP-Protocol-Version` on 2025-era requests: valid value accepted, missing header defaults to `2025-03-26`, invalid value `400` | **Pass** | Legacy transport answers `400` for an unknown version; a missing header works. Test section 2. |
| 4 | `initialize` version negotiation: echo a supported version, otherwise answer with the server's latest supported version | **Pass** | All versions in `SUPPORTED_PROTOCOL_VERSIONS` (2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05, 2024-10-07) are echoed; unknown version gets `2025-11-25`. Test section 2. |
| 5 | 2026-07-28 standard headers `Mcp-Method` / `Mcp-Name` required and must match the body; unknown method is `404` `-32601` | **Pass** | Mismatch or missing header is `400` `-32020`; `ping` on the modern path is `404` `-32601` (removed in 2026-07-28). Test section 2. |
| 6 | `Accept`: legacy clients must send `application/json` and `text/event-stream`; request returns `text/event-stream` or `application/json`; POST Content-Type must be `application/json` | **Pass** | Legacy missing or partial `Accept` is `406`; missing/non-JSON `Content-Type` is `415`; legacy answers `text/event-stream`, modern answers `application/json`. Modern path tolerates a missing `Accept` because 2026-07-28 puts that requirement on the client and permits a JSON answer. Test section 3. |
| 7 | SSE responses: `Content-Type: text/event-stream`, `event: message` events with JSON-RPC `data`, final response ends the stream; servers SHOULD send `X-Accel-Buffering: no` | **Pass** | Headers and event format are checked in test section 4. The handler forwards complete SSE lines as they arrive and propagates a client disconnect as an abort signal to the request. |
| 8 | 2026-07-28: GET to the endpoint is `405`; `Last-Event-ID` is ignored and streams are not resumable. 2025-11-25: a server with sessions offers a standalone `GET` SSE stream and replays after `Last-Event-ID` | **Pass** | Modern GET (also with `Last-Event-ID`) is `405`; legacy GET without a live session is `405`; legacy GET with a live session and `Accept: text/event-stream` is `200` SSE. Legacy GET with `Last-Event-ID` replays only the events after it, each exactly once, with the stream's own event ids. Unknown or expired `Last-Event-ID` is `400` `-32000` with a JSON-RPC error, and the session stays usable. A POST carrying `Last-Event-ID` is served normally in both eras. Test sections 4, 5, 9 and 10. |
| 9 | Session IDs: 2025-era servers MAY mint a session at `initialize`, answer `400` without a required header and `404` after termination; 2026-07-28 ignores `Mcp-Session-Id` and does not mint or echo it | **Pass** | Legacy `initialize` mints `Mcp-Session-Id: mcp_<32 hex>`, echoed on later responses for that session. A live session is bound to the caller token and profile; another caller or profile gets `403`. A server-minted id that was deleted, expired or evicted gets `404` `-32001` so the client re-initializes. Legacy requests without a session (and client-chosen legacy labels such as `client-session-123`) keep the old stateless behaviour for backwards compatibility. Modern requests ignore the header and never mint or echo it. Test sections 5 and 10. |
| 10 | `DELETE` terminates a session; a server without sessions answers `405` | **Pass** | Legacy `DELETE` with a live session removes it, aborts its in-flight requests, drops its buffered events and answers `200`; using the id afterwards is `404`. A client-chosen unknown legacy label and modern `DELETE` stay `405` with a JSON-RPC error. Test section 5. |
| 11 | `notifications/initialized` and notifications accepted by the server MUST get `202 Accepted` with no body | **Pass** | `202` with an empty body. Test section 6. |
| 12 | `ping` (2025-era) returns an empty result; removed in 2026-07-28 | **Pass** | Legacy `ping` returns `200` `{}`; modern `ping` returns `404` `-32601`. Test sections 2 and 6. |
| 13 | `notifications/cancelled` (2025-era): transport accepts the notification with `202`; receiver SHOULD stop the cancelled request and MUST NOT answer it | **Pass** | In a legacy session, in-flight requests are tracked by session and request id (hard cap 1000 entries, pruned when the response finishes, on cancellation, on session close and after session TTL). A matching notification aborts the request's abort controller, is forwarded to the SDK server so the handler signal aborts, closes that request's SSE stream and cleans the table. The slow tool `web_fetch` against a 5 s upstream stops in under 1.5 s and the cancelled request gets no JSON-RPC result. An unknown id gets `202` and changes nothing. Test section 8. |
| 14 | SSE event ids, priming event and replay buffer (2025-era sessions) | **Pass** | Session responses carry server-generated event ids (`mcp_<seq>_<rand>`) and a priming event (`2025-11-25` and newer). The in-memory buffer is bounded (default: 2000 events, 4 MiB, 5 min TTL; settings in `src/server/legacy-mcp.ts`), pruned on every read/write plus a 5 s timer, and cleared per session on `DELETE`, expiry or eviction. If a single event exceeds the byte cap it is not stored and a later resume gets the clean `400`. Test sections 9 and 10. |

## 2027-03-30 readiness watchlist

The next MCP revision is **2027-03-30** (soft freeze mid-January 2027).
[spec-2027-03-30.md](spec-2027-03-30.md) maps every open and merged draft in
scope (Tasks in core, conformance-driven SDK tiers, data model/transport
split, type limits, CIMD auth methods, progressive-disclosure groups, Events
title, CIMD draft-03, `_meta` restoration and language preference) to our
state, affected files and tests. Next review: 2027-01-08, before the soft
freeze. This is a watchlist only; no transport behavior changed in R254.

## OAuth 2026-07-28 conformance

The OAuth 2.1 authorization server has its own executable checklist in
[oauth-conformance.md](oauth-conformance.md), run by
`console/tests/oauth-discovery.test.ts`: RFC 9207 `iss` on success and error
responses (including wrong, missing, mixed and duplicate values), RFC 8707
resource/audience on authorization, code, refresh, client_credentials and
ID-JAG paths, and CIMD-first with DCR as the compatibility fallback. DCR is
deprecated by the MCP 2026-07-28 revision but stays available until a separate
removal decision; no auth default changed in R245.

## Official MCP conformance audit (R253 / T52)

A dated one-time run of the official `@modelcontextprotocol/conformance@0.2.0`
suite against a locally started `/mcp` is recorded in
[mcp-conformance.md](mcp-conformance.md), with pass/fail/skip tables for the
`2026-07-28` and `2025-11-25` requirement sets, every skip reason and the
follow-up work for missing official fixtures. No blocking CI gate was added;
D15 is still pending.

## Limits that remain open

- **Process memory, not shared between replicas.** Legacy sessions, the
  cancellation table and the SSE replay buffer live in one process. If a
  `POST`, `GET`/`Last-Event-ID` or `notifications/cancelled` reaches another
  replica, the client gets `404` (unknown session id) or `400` (unknown/expired
  event id) and must initialize a new session and repeat the request. The
  buffer and tables are capped and expire so memory cannot grow without bound:
  default 100 sessions (least recently used evicted), 2000 events / 4 MiB /
  5 min, 1000 in-flight entries, 10 min idle session TTL. The test creates 250
  sessions with a small cap (8 sessions, 40 events, 64 KiB) and checks the
  live counts stay at the caps and no in-flight entries leak.
- **Cancellation and resumption require a legacy session.** A 2025-era
  request without `initialize` / `Mcp-Session-Id` is still served statelessly,
  so there is no session to route a cancellation or `Last-Event-ID` resume to;
  such a client must initialize a session first. This keeps older clients that
  never send a server session id working unchanged.
- **Client-chosen legacy session labels are ignored.** Older clients that sent
  their own `Mcp-Session-Id` (for example `client-session-123`) are not
  rejected; their label is only a sanitized telemetry name and gets the
  stateless fallback. Only server-minted `mcp_<32 hex>` ids are stateful and
  return `404` when missing or expired.
- **2026-07-28 stays stateless.** The modern era ignores `Mcp-Session-Id`,
  answers `405` to GET and DELETE, has no replay buffer and no `ping`, as that
  revision requires.
- **Origin allowlist defaults.** The allowed browser origins are `APP_URL`, the
  deploy URL (`https://mcp.zielu.uk` by default), `AGENT_ENV_MCP_ALLOWED_ORIGINS`
  and a loopback Host for local development/tests. A browser MCP host on another
  origin must be added to `AGENT_ENV_MCP_ALLOWED_ORIGINS` (comma-separated
  origins). The allowlist is not built from the request `Host` or
  `X-Forwarded-Host`, so a DNS-rebinding request with a matching attacker Host
  and Origin is still rejected.
