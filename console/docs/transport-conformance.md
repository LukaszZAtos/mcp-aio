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
| 5 | 2026-07-28 standard headers `Mcp-Method` / `Mcp-Name` required and must match the body; unknown method is `404` `-32601` | **Pass** | Mismatch or missing header is `400` `-32020`; `ping` on the modern path is `404` `-32601` (removed in 2026-07-28). Test section 2; the SDK 2.6.0 Events rows are covered by the Events test (R341 below). |
| 6 | `Accept`: legacy clients must send `application/json` and `text/event-stream`; request returns `text/event-stream` or `application/json`; POST Content-Type must be `application/json` | **Pass** | Legacy missing or partial `Accept` is `406`; missing/non-JSON `Content-Type` is `415`; legacy answers `text/event-stream`, modern answers `application/json`. Modern path tolerates a missing `Accept` because 2026-07-28 puts that requirement on the client and permits a JSON answer. Test section 3. |
| 7 | SSE responses: `Content-Type: text/event-stream`, `event: message` events with JSON-RPC `data`, final response ends the stream; servers SHOULD send `X-Accel-Buffering: no` | **Pass** | Headers and event format are checked in test section 4. The handler forwards complete SSE lines as they arrive and propagates a client disconnect as an abort signal to the request. |
| 8 | 2026-07-28: GET to the endpoint is `405`; `Last-Event-ID` is ignored and streams are not resumable. 2025-11-25: a server with sessions offers a standalone `GET` SSE stream and replays after `Last-Event-ID` | **Pass** | Modern GET (also with `Last-Event-ID`) is `405`; legacy GET without a live session is `405`; legacy GET with a live session and `Accept: text/event-stream` is `200` SSE. Legacy GET with `Last-Event-ID` replays only the events after it, each exactly once, with the stream's own event ids. Unknown or expired `Last-Event-ID` is `400` `-32000` with a JSON-RPC error, and the session stays usable. A POST carrying `Last-Event-ID` is served normally in both eras. Test sections 4, 5, 9 and 10. |
| 9 | Session IDs: 2025-era servers MAY mint a session at `initialize`, answer `400` without a required header and `404` after termination; 2026-07-28 ignores `Mcp-Session-Id` and does not mint or echo it | **Pass** | Legacy `initialize` mints `Mcp-Session-Id: mcp_<32 hex>`, echoed on later responses for that session. A live session is bound to the caller token and profile; another caller or profile gets `404` `-32001` `SESSION_EXPIRED`, the same answer as an unknown id, so a session id cannot be probed (R505). Each caller token holds at most `maxSessionsPerCaller` live sessions (default 20); over it `initialize` gets `429` with `error.data.code = "SESSION_LIMIT"`, and when the global table is full only the caller's own oldest session is evicted (R506). A server-minted id that was deleted, expired or evicted gets `404` `-32001` so the client re-initializes. Legacy requests without a session (and client-chosen legacy labels such as `client-session-123`) keep the old stateless behaviour for backwards compatibility. Modern requests ignore the header and never mint or echo it. Test sections 5 and 10. |
| 10 | `DELETE` terminates a session; a server without sessions answers `405` | **Pass** | Legacy `DELETE` with a live session removes it, aborts its in-flight requests, drops its buffered events and answers `200`; using the id afterwards is `404`. A client-chosen unknown legacy label and modern `DELETE` stay `405` with a JSON-RPC error. Test section 5. |
| 11 | `notifications/initialized` and notifications accepted by the server MUST get `202 Accepted` with no body | **Pass** | `202` with an empty body. Test section 6. |
| 12 | `ping` (2025-era) returns an empty result; removed in 2026-07-28 | **Pass** | Legacy `ping` returns `200` `{}`; modern `ping` returns `404` `-32601`. Test sections 2 and 6. |
| 13 | `notifications/cancelled` (2025-era): transport accepts the notification with `202`; receiver SHOULD stop the cancelled request and MUST NOT answer it | **Pass** | In a legacy session, in-flight requests are tracked by session and request id (hard cap 1000 entries and 100 per caller, pruned when the response finishes, on cancellation, on session close and after session TTL). Over a cap the POST gets `429` with `error.data.code = "IN_FLIGHT_LIMIT"` and `recovery: "wait"`; a running request of another caller is never evicted or aborted (R507). A matching notification aborts the request's abort controller, is forwarded to the SDK server so the handler signal aborts, closes that request's SSE stream and cleans the table. The slow tool `web_fetch` against a 5 s upstream stops in under 1.5 s and the cancelled request gets no JSON-RPC result. An unknown id gets `202` and changes nothing. Test section 8. |
| 14 | SSE event ids, priming event and replay buffer (2025-era sessions) | **Pass** | Session responses carry server-generated event ids (`mcp_<seq>_<rand>`) and a priming event (`2025-11-25` and newer). The in-memory buffer is bounded (default: 2000 events, 50 per session, 4 MiB, 5 min TTL; settings in `src/server/legacy-mcp.ts`), pruned on every read/write plus a 5 s timer, and cleared per session on `DELETE`, expiry or eviction. A session over its own 50-event or 512 KiB cap drops its own oldest events first, so it cannot evict another session's replay point (R508, R510). A caller token is capped at 1000 events and 2 MiB across all its sessions and trims its own oldest events before the global prune (R511). If a single event exceeds the byte cap it is not stored and a later resume gets the clean `400`. Test sections 9 and 10. |

## SDK 2.6 standard-header addition for Events (R341)

SDK 2.6.0 adds `events/poll`, `events/stream`, `events/subscribe` and
`events/unsubscribe` to the `Mcp-Name` standard-header table (body source:
`params.name`). On the modern 2026-07-28 path, `createMcpHandler` answers
`400 -32020` when `Mcp-Name` is missing while `params.name` is a string, or
when the header does not match `params.name`. `events/list` and
`events/unsubscribe` by `id` (no `params.name`) do not need the header. The
2.6 client sends it automatically; clients up to 2.5.0 do not, so they must
add it or upgrade before they use our custom Events methods. `Mcp-Param-Tool`
and the other `Mcp-Param-*` tool-argument checks are unchanged. Test: the
Events guard in `console/tests/events-extension.test.ts` checks the `400`
`-32020` answers for a missing and a mismatched `Mcp-Name`.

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
## Auth parity matrix on every HTTP path (R251 / T50)

The executable matrix is test section 11 in
`console/tests/transport-conformance.test.ts`. It runs every HTTP path with
four credential rows where they make sense: no credentials, a wrong scope
(a valid token without the required scope), an invalid token (`aenv_` with
an unknown value) and a valid token. The valid token is either a narrow
`mcp:call` token, a `traces:read` token with role `agent`, a `traces:read`
token with role `admin` but no `admin` scope, or the full admin token. There
are **119 passing rows**: 116 matrix rows plus 3 positive protocol rows
(valid OAuth client registration, one-time SSE ticket stream, full OAuth
authorization code flow with PKCE, operator login and consent). The run prints
`R251 auth parity matrix: 119 rows passed (116 matrix rows + 3 positive
protocol rows)`. No production bug was found and no default auth behaviour or
route changed in R251.

| Path (method) | No credentials | Wrong scope | Invalid token | Valid token | Positive / negative evidence |
| --- | --- | --- | --- | --- | --- |
| `/mcp` modern 2026-07-28 (POST) | `401 AUTH_TOKEN_MISSING` | `403 AUTH_SCOPE_REQUIRED` (`mcp:call` needed) | `401 AUTH_TOKEN_INVALID` | `200` with `tools` list | positive: valid `mcp:call` and admin tokens list tools; negative: unauthenticated body has no `tools` |
| `/mcp` legacy (POST) | `401 AUTH_TOKEN_MISSING` | `403 AUTH_SCOPE_REQUIRED` | `401 AUTH_TOKEN_INVALID` | `200` SSE with `tools` list | positive: valid `mcp:call` and admin tokens list tools; negative: unauthenticated body has no `tools` |
| `/sse` (GET) | `404` | `404` | `404` | `404` | not a console route (legacy clients use `/mcp` with the 2025-era handshake); no handler and no JSON-RPC answer with any credential |
| `/messages` (POST) | `404` | `404` | `404` | `404` | not a console route; no handler and no JSON-RPC answer with any credential |
| `/api/overview` (GET) | `401 AUTH_TOKEN_MISSING` | `403 AUTH_SCOPE_REQUIRED` (`traces:read`) | `401 AUTH_TOKEN_INVALID` | `200` | positive: `traces:read` and admin tokens answer; negative: each smaller credential stops at middleware |
| `/api/health` (GET, public) | `200` | `200` | `200` | `200` | public by design; returns `ok: true` and no user data |
| `/api/mcp/sessions` (GET, admin) | `401 AUTH_TOKEN_MISSING` | `403 AUTH_SCOPE_REQUIRED` (`traces:read`; `traces:read` without the `admin` scope is also `403`) | `401 AUTH_TOKEN_INVALID` | `200` | positive: admin token reaches the summary; negative: operator role without the `admin` scope is refused |
| `/api/mcp/elevate` (POST) | `401 AUTH_TOKEN_MISSING` | `403 AUTH_SCOPE_REQUIRED` (`mcp:call`) | `401 AUTH_TOKEN_INVALID` | `200` | positive: `mcp:call` and admin tokens answer; negative: a `traces:read` token is refused |
| `/api/artifacts` (GET) | `401 AUTH_TOKEN_MISSING` | `403 AUTH_SCOPE_REQUIRED` (`traces:read`) | `401 AUTH_TOKEN_INVALID` | `200` | positive: `traces:read` and admin tokens return the list; negative: wrong scope gets `403`, not data |
| `/api/artifacts/:id` (GET) | `401 AUTH_TOKEN_MISSING` | `403 AUTH_SCOPE_REQUIRED` | `401 AUTH_TOKEN_INVALID` | `404` for an unknown valid id | negative: no credential reaches the handler; positive: admin reaches it and gets the missing-id `404` |
| `/api/artifacts/:id` (DELETE) | `401 AUTH_TOKEN_MISSING` | `403 AUTH_SCOPE_REQUIRED` (`admin`; `traces:read` without `admin` is also `403`) | `401 AUTH_TOKEN_INVALID` | `404` for an unknown valid id | negative: wrong scope returns `403` before the route, not `404`; positive: admin reaches the handler |
| `/api/events/ticket` (POST) | `401 AUTH_TOKEN_MISSING` | `403 AUTH_SCOPE_REQUIRED` (`traces:read`) | `401 AUTH_TOKEN_INVALID` | `200` `tkt_...` | positive: `traces:read` and admin tokens get a one-time ticket; negative: no ticket without auth or scope |
| `/api/events` (GET) | `401 SSE_TICKET_EXPIRED` | `401 SSE_TICKET_EXPIRED` (no ticket is issued to that scope) | `401 SSE_TICKET_EXPIRED` | `200` SSE with a fresh one-time ticket | negative: no ticket, bad ticket and admin bearer without a ticket are all `401`; positive: the ticket opens `text/event-stream` with a `connected` event |
| `/api/events/subscriptions` (GET) | `401 AUTH_TOKEN_MISSING` | `403 AUTH_SCOPE_REQUIRED` (`traces:read`) | `401 AUTH_TOKEN_INVALID` | `200` | positive: `traces:read` and admin tokens answer `ok: true`; negative: wrong scope is refused |
| `/.well-known/oauth-protected-resource` (GET, public) | `200` | `200` | `200` | `200` | public OAuth metadata by spec; unknown `/.well-known/*` path is `404 not_found` |
| `/oauth/register` (POST, public DCR) | invalid body: `400 invalid_redirect_uri`; valid body: `201` | invalid body: `400` | invalid body: `400` | invalid body: `400` | public by RFC 7591; positive: a valid registration returns a client id; negative: an insecure redirect is rejected with or without a bearer token |
| `/authorize` (GET, public) | no params: `400`; valid query: `200` sign-in page | no params: `400` | no params: `400` | no params: `400` | public by design; positive: a valid PKCE query renders the operator sign-in; negative: missing or bad parameters are `400` and a bearer token never replaces the consent cookie |
| `/token` (POST) | bogus code: `400 invalid_grant` | bogus code: `400 invalid_grant` | bogus code: `400 invalid_grant` | bogus code: `400 invalid_grant` | positive: the full authorization code flow returns `200` with an `aenv_` token of scope `mcp:call`; negative: bogus code, unknown client (also `400 invalid_grant`, no client enumeration) and a bearer token alone never mint a token |

### Credential rows and status codes

- No credentials means no `Authorization` header. Protected routes answer `401`
  with `denial.code = AUTH_TOKEN_MISSING`; `/mcp` answers a JSON-RPC error
  with `error.data.authorizationDenial.code = AUTH_TOKEN_MISSING`.
- Invalid token is a well-formed `aenv_` value that matches no record; the code
  is `AUTH_TOKEN_INVALID`.
- Wrong scope is a valid token without the scope the route requires (`mcp:call`,
  `traces:read` or `admin`); the code is `AUTH_SCOPE_REQUIRED` and the route
  handler is never reached (the nested artifact `DELETE` returns `403`, not the
  `404` an authenticated handler would return).
- Valid token rows prove the positive path reaches the handler with the right
  scope, and unauthenticated bodies never contain tool lists, artifacts, ticket
  values or token values.
- Public routes (health, OAuth metadata, registration and the authorize page)
  ignore a bearer token by design and never issue a token without a valid
  request. They are listed in the table with the reason.

### `Host` header cases

- `/mcp` checks `Host` before `Origin` and before auth: a foreign `Host` gets
  `421 HOST_NOT_ALLOWED`, a missing or duplicated `Host` gets `421
  HOST_REQUIRED`, both with no tool list in the body (also covered in section
  1b). The same refusal applies with or without a token.
- API routes (`/api/artifacts`, `/api/overview`, `/api/mcp/sessions`,
  `/api/events/ticket`) do not validate `Host`; they rely on bearer auth and
  still refuse a foreign or missing `Host` when credentials are absent or lack
  the scope (`401`/`403`). With a valid admin token the request answers `200`
  with any `Host`; this is recorded as an open limit below, not an auth bypass,
  and the `Host` guard scope was not changed in R251.

### Path normalisation cases

All normalisation rows use the raw HTTP client so the literal path reaches the
server without client-side URL normalisation.

- `/mcp/` (trailing slash) matches the `/mcp` handler and keeps the same auth:
  no credentials `401`, invalid token `401`, `mcp:call` and admin tokens `200`.
- `/api/artifacts/` (trailing slash) and `/API/artifacts` (case-insensitive
  Express route) match the artifacts handler with the same auth: `401` without
  credentials, `403` for a wrong scope, `200` for `traces:read` or admin.
- `//mcp`, `//api/artifacts`, `/%6dcp`, `/mcp%2f`, `/api/%61rtifacts` and the
  literal `/api/events/../artifacts` do not match a route: they answer `404`
  with or without a valid token, and no protected handler runs. Standard HTTP
  clients also collapse `..` before sending, so the server only sees the
  normalised path in that case.
- No tested variant reached a protected handler without credentials or with a
  wrong scope, so no route or auth default was changed.

## SEP-3609 pre-merge request-security checks (R280 / T73)

SEP-3609 (Host validation for DNS rebinding protection) is still an open draft
and is not merged in the 2026-07-28 specification. The draft requires a server
on loopback or a private address to validate `Host`, reject a missing or
untrusted `Host` with a 4xx (`403`, or `401` when it supports authorization),
limit CORS to configured origins unless it is public, and reject a POST whose
`Content-Type` is missing or not `application/json` (parameters ignored) with
`415`.

R280 adds 14 rows to the R269 matrix in test section 13 (reusing the same
`rawHttp` helper and matrix runner; the run prints 81 rows). No production
code changed and no real security bug was found. The rows are aligned with
conformance PR #633 (`http-request-security` check IDs):

- **`sep-3609-untrusted-host-rejected` / `sep-3609-rejection-status` (Pass for
  4xx; status gap recorded).** On the loopback test listener, a JSON POST with
  `Host: evil.example.com` (with no token and with a bogus bearer token),
  `Host: localhost.evil.example.com` or `Host: 127.0.0.1.evil.example.com`
  gets `421 HOST_NOT_ALLOWED` before Origin and auth, with no tool list and no
  header/token reflection. A JSON POST with no `Host` gets `421 HOST_REQUIRED`.
  `421` is a 4xx rejection, so it satisfies `sep-3609-untrusted-host-rejected`
  (any 4xx). PR #633's `sep-3609-rejection-status` accepts only `403` or
  `401`, so our `421` would fail that check at `--spec-version draft`. The
  status code is recorded here and is not changed before SEP-3609 merges.
- **`sep-3609-cors-restricted` (Pass).** An `OPTIONS /mcp` preflight and a
  JSON `POST /mcp` with a valid loopback `Host` and
  `Origin: http://evil.example.com` get `403` with no
  `Access-Control-Allow-Origin` header (neither `*` nor the foreign origin).
  A POST with the loopback origin gets `200` and still no wildcard CORS
  header. `/mcp` never sends `Access-Control-Allow-Origin: *`; the wildcard
  exists only on the public discovery endpoints (`/server-card`, the AI
  Catalog and `/.well-known/mcp-setup.json`), which are not the MCP endpoint.
- **`sep-3609-server-content-type` (Pass; no 415 gap).** A JSON POST with a
  missing `Content-Type`, `text/plain`, `text/plain; x=application/json`,
  `application/x-www-form-urlencoded` or `multipart/form-data` gets `415` with
  `code: UNSUPPORTED_MEDIA_TYPE` and no tool list. `application/json;
  charset=utf-8` gets `200` with the tool list. The existing section 1b and
  section 3 checks are unchanged, and GET, DELETE and empty POST behaviour did
  not change. There is no 415 gap on `/mcp` to record; our answer already
  matches the draft.
- **No default change.** No auth default, Origin rule, Host allowlist, route
  or product code changed. `spec-2027-03-30.md` was not edited in R280 (T72
  owns it); the watchlist link to add there is this section.

### R479: arrival-address `Host` literal and narrow `Origin` (2026-12-23)

SEP-3609 (Draft) says a `Host` is valid when its hostname names the server:
a configured domain, or an IP literal or loopback name for the address the
request arrived on. R124/R303 already refused a missing, duplicated or
foreign `Host` with `421` and a JSON POST with a non-JSON `Content-Type` with
`415`. R479 adds the missing part:

- `req.socket.localAddress` (zone removed, IPv6 normalised, IPv4-mapped
  `::ffff:a.b.c.d` folded to `a.b.c.d`) is added to the allowed `Host` names
  for that request. A loopback or private-network literal is accepted only
  when it equals the address the request arrived on; `Host: evil.example`
  and any other foreign name still get `421 HOST_NOT_ALLOWED`, including a
  rebound `GET` without `Origin`.
- The local browser origin derived from the request `Host` is used only when
  `Host` is loopback (`localhost`, `::1`, `127.*`, or a loopback arrival
  literal).
- `Origin` is validated as one serialized origin: surrounding whitespace, a
  comma-joined list, userinfo, a path, a query or a non-`http:`/`https:`
  scheme are refused with `403 ORIGIN_NOT_ALLOWED` instead of being
  normalised by `new URL()`. A missing `Origin` stays allowed for non-browser
  clients.
- `requestBaseUrl` (discovery links, `WWW-Authenticate`, OAuth metadata) uses
  the same widened host allowlist.

No CORS headers are sent on `/mcp`; the wildcard stays only on the public
discovery endpoints. Test section 1b in `console/tests/transport-conformance.test.ts`
covers the positive arrival literals (`127.0.0.1:<port>`, `localhost:<port>`,
`[::1]:<port>`, `[::ffff:127.0.0.1]:<port>`) and the narrow `Origin` matrix.

## Wire and error parity (R303 / T83)

Test section 15 in `console/tests/transport-conformance.test.ts` runs the same
parity set twice: once against the imported app and once against the built
`dist-server/server.mjs` bundle (the suite runs `scripts/build-server.mts` and
starts it with `tests/interop/harness.ts`). Each run prints
`R303 parity (in-process): 30 header cases and 15 error cases passed` and the
same line for `built`.

Header parity covers three transports: `POST /mcp` (modern 2026-07-28
`tools/list` with a valid bearer token), `GET /api/overview` (a console API
route guarded by `requireScope`, with a valid bearer token) and
`GET /api/events` (the SSE stream, with a valid one-time ticket). Each transport
gets the same ten cases: allowed `Host` and `Origin`; missing `Origin`
(non-browser client, accepted); foreign `Host`; duplicate `Host`; duplicate
`Host` where one value is foreign; comma-joined `Host`; foreign `Origin` with a
valid token; duplicate `Origin` (allowed twice); duplicate `Origin` (allowed
then foreign); comma-joined `Origin`. The shared `guardHostAndOrigin` middleware
returns the same JSON answer as `/mcp` on all three transports: duplicate
`Host` gets the same `421 HOST_REQUIRED` as a missing `Host`, comma-joined
`Host` gets the same `421 HOST_NOT_ALLOWED` as a foreign `Host`, and any bad,
duplicate or comma-joined `Origin` gets the same `403 -32000` as a foreign
`Origin`. A legacy `/mcp` POST with a bad `Origin` and a valid token is also
`403`. On the in-process app the suite also checks that a missing `Host` on
`/api/overview` reaches the guard as `421 HOST_REQUIRED` and matches the
duplicate-`Host` answer; the built server's HTTP parser rejects a missing
HTTP/1.1 `Host` with `400` before the app sees it.

Error parity covers invalid arguments, a missing `Mcp-Param-Tool` header, an
unknown tool name and an unknown profile in both protocol eras. Invalid
arguments name the field and the rule in the message and hint but never repeat
the token-looking or password-looking supplied value. The SDK header/body
mismatch error (`-32020`) is sanitized from `tool="<value>"` to
`tool=[redacted]` in both `error.message` and `error.data.mismatch.body`, while
keeping the field name and `Mcp-Param-Tool header is absent` rule.

R309 / T85 gives every error case one shape on the full in-process app and the
lazy built bundle, on both the modern `/mcp` transport and legacy SSE. Section
15 now prints one `R309 parity <case>: all transports agree` line per case and
checks the console API where it applies:

- Unknown tool name (known method `tools/call`, bad `name` parameter): HTTP
  `200`, JSON-RPC `-32602`, `Tool <name> not found`, no `data`, on both builds
  and both transports. The lazy bundle changed from modern `404 -32601` and
  legacy `200 -32601 Method not found`; the full app was already `200 -32602`.
  `tool_dispatch` with an unknown target keeps the `TOOL_NOT_IN_PROFILE` denial
  shape.
- Unknown profile: HTTP `400`, JSON-RPC `-32602`, `Unknown profile: use gateway
  or another valid profile id.`, with the `authorizationDenial` (`PROFILE_UNKNOWN`)
  and `next_step`; same on both builds and transports.
- Unknown resource: HTTP `200`, JSON-RPC `-32602`, `Resource not found: <uri>`,
  `data.uri`; same on both builds and transports.
- Unknown prompt: HTTP `200`, JSON-RPC `-32602`, `Prompt <name> not found`, no
  `data`; same on both builds and transports.
- Bad method: JSON-RPC `-32601`, `Method not found`, no `data`; modern `/mcp`
  uses HTTP `404` as the 2026-07-28 spec requires, legacy SSE uses HTTP `200`.
- Console API: `/api/tools/invoke`, `/api/mcp/resources/read` and
  `/api/mcp/prompts/get` answer HTTP `404` `{ "error": "<same message>" }` for
  an unknown tool, resource or prompt. Unknown profile and bad method do not
  apply to the console REST API.

No response carries a stack trace or an internal path. Proof:
`console/docs/proof/r309-error-shape-parity.md`.

## Safe unexpected error detail (R441 / T168)

An unexpected exception from a `/mcp` tool handler or from the route catch
returns one fixed JSON-RPC error instead of `describeError(error)` text:
`error.code` is `-32603`, `error.message` is `Internal server error`, and
`error.data.correlationId` is a 16-character lowercase hex id. A tool handler
unexpected throw returns this JSON-RPC error on both the modern and legacy
`/mcp` transports; the route-level catch returns the same shape with HTTP
`500`. A thrown string and a thrown non-Error object get the same generic
answer. No internal path, module name, stack hint or upstream URL from the
original exception appears in the response body.

The same correlation id appears in the server log with the full redacted
error: `[mcp] unexpected handler error correlationId=<id>: ...` for a tool
handler, or `[mcp] unexpected error correlationId=<id>: ...` for the route
catch. A client can quote the id from `error.data.correlationId` and an operator
can find the matching log line.

Intentional errors keep their current codes and messages: validation errors
(`INVALID_ARGUMENTS`), not-found (`-32602`), auth refusals (`-32001` /
`-32003`), rate limits (`429`, `RATE_LIMITED`, `Retry-After`), the `-32020`
header mismatch and SDK `ProtocolError` responses. No tool, `tools/list` output,
version, host, profile or threshold changed. Offline coverage is section 17 of
`console/tests/transport-conformance.test.ts`. Proof:
`console/docs/proof/r441-safe-error-detail.md`.

`server.ts` changes: the existing `/mcp` Host and Origin block is now the
shared `guardHostAndOrigin` used by `/mcp`, `requireScope` and `/api/events`;
non-SSE `/mcp` error bodies pass through `sanitizeErrorEcho` (only for
`-32020` with `data.mismatch`). No route path, auth default, threshold,
`tools/list` shape, git tool, workflow, conformance baseline or
`context-cost-check.mts` changed.

Limits: the guard covers `/mcp`, every `/api` route that uses `requireScope`
and `/api/events`. Public endpoints (`/api/health`, `/.well-known/*`, OAuth
routes, incoming webhooks) keep their existing rules. Duplicate-header tests use
a raw TCP socket because `fetch` cannot send two `Host` or two `Origin` lines.

## Compressed request bodies and response coding (R321 / T92)

Test section 16 in `console/tests/transport-conformance.test.ts` runs the same
compressed-body matrix twice: against the imported app and against the built
`dist-server/server.mjs` bundle. Each case runs on four routes: modern `/mcp`,
`/mcp?profile=gateway`, legacy SSE (`POST /mcp?profile=gateway` with
`MCP-Protocol-Version: 2025-11-25`) and one guarded console API JSON route
(`POST /api/roi/cache/lookup`). The run prints one
`R321 parity <case>: all routes and builds agree` line per case (12 cases; 8
rows per case, 6 rows for the non-JSON Content-Type case).

Request bodies: one bounded streaming parser handles every JSON and form route.
`Content-Encoding: gzip`, `deflate` and `br` decompress through a streaming
zlib transform; no header and `identity` pass through. The size cap applies to
the **decompressed** bytes and is **1 MiB (1,048,576 bytes)** for JSON routes
(unchanged from the old `express.json` limit) and **64 KiB (65,536 bytes)** for
form routes (unchanged from the old `express.urlencoded` limit). The parser
stops the stream when the next chunk would pass the cap, so a small compressed
bomb is refused before its bytes are buffered.

| Case | HTTP | code | message | hint |
| --- | --- | --- | --- | --- |
| `gzip`, `deflate`, `br` request body on a JSON route | normal route answer (`200` `tools/list` on modern and gateway, `200` `text/event-stream` with one JSON-RPC event on legacy SSE, `200` on the console API handler) | none | none | none |
| Unknown encoding (for example `x-foo`, or a list) | `415` | `UNSUPPORTED_CONTENT_ENCODING` | `Unsupported Content-Encoding "<value>". Supported encodings: gzip, deflate, br.` | `Send the request body with Content-Encoding: gzip, deflate or br, or omit the Content-Encoding header.` |
| Corrupt compressed stream | `400` | `INVALID_CONTENT_ENCODING` | `Invalid compressed request body for Content-Encoding: <encoding>.` | `Send a valid gzip, deflate or br stream, or omit the Content-Encoding header.` |
| Decompressed body above the cap | `413` | `REQUEST_BODY_TOO_LARGE` | `Ciało żądania jest za duże (limit 1 MB).` (`64 KB` on form routes) | `Send a request body of at most 1 MB after decompression.` |
| Invalid JSON after decompression | `400` | `INVALID_JSON` | `Nieprawidłowy JSON w żądaniu.` | `Send a valid JSON object or array.` |
| Non-JSON `Content-Type` with a compressed body on `/mcp` | `415` | `UNSUPPORTED_MEDIA_TYPE` | `Content-Type must be application/json.` | none (unchanged) |

### Request door limits (R475)

All request-door limits live in one module,
`console/agent-env-mcp-server/src/lib/request-limits.ts`. Defaults stay as
they were for normal clients; every value has one `AGENT_ENV_HTTP_*` override.
The same values are returned by `GET /api/health` under `limits` (body,
headers, timeouts, ids and the per-path `paths` table), so the console or an
operator can show them without reading the source.

| Limit | Default | Environment override |
| --- | --- | --- |
| JSON, `/mcp`, upload, feedback and other non-form body | 1 MiB (1,048,576 bytes) | `AGENT_ENV_HTTP_MAX_BODY_BYTES` |
| `application/x-www-form-urlencoded` body (any path) | 64 KiB (65,536 bytes) | `AGENT_ENV_HTTP_MAX_FORM_BYTES` |
| `/token`, `/oauth/*`, `/api/auth/*` body | 64 KiB (65,536 bytes) | `AGENT_ENV_HTTP_MAX_OAUTH_BODY_BYTES` |
| `/api/sources/:id/import`, `/api/sandboxes/:id/files`, `/api/uploads*`, `/upload*` body | 1 MiB (1,048,576 bytes) | `AGENT_ENV_HTTP_MAX_UPLOAD_BODY_BYTES` |
| `/api/feedback*` body | 1 MiB (1,048,576 bytes) | `AGENT_ENV_HTTP_MAX_FEEDBACK_BODY_BYTES` |
| JSON-RPC batch on `/mcp` (messages in one array body) | 100 messages | `AGENT_ENV_HTTP_MAX_BATCH_MESSAGES` |
| Request headers, count | 100 | `AGENT_ENV_HTTP_MAX_HEADER_COUNT` |
| Request headers, raw name/value bytes | 16 KiB (16,384 bytes) | `AGENT_ENV_HTTP_MAX_HEADER_BYTES` |
| Whole request deadline | 30 s (30,000 ms) | `AGENT_ENV_HTTP_REQUEST_TIMEOUT_MS` |
| Slow body deadline (also caps slow headers to the smaller value) | 5 s (5,000 ms) | `AGENT_ENV_HTTP_SLOW_BODY_TIMEOUT_MS` |
| Cursor string (`cursor`, `last-event-id`, body `cursor`) | 512 chars | `AGENT_ENV_HTTP_MAX_CURSOR_LENGTH` |
| Session id (`session`, `sessionId`, `Mcp-Session-Id`) | 128 chars | `AGENT_ENV_HTTP_MAX_SESSION_ID_LENGTH` |

Path caps use the minimum of the path cap and the form cap for form bodies.
An empty, invalid or non-positive override falls back to the default.

Door behaviour:

- A declared `Content-Length` above the path cap is refused with `413` JSON
  before any body byte is read. The response carries `code`
  `REQUEST_BODY_TOO_LARGE`, `limitBytes` and `declaredBytes`, sets
  `Connection: close` and stops the incoming stream, so the whole body is
  never buffered. A chunked or compressed body that passes the cap while
  streaming is stopped at the first chunk over the cap with the same `413`
  JSON. Non-JSON/form bodies are drained only up to the cap, then refused with
  `415 UNSUPPORTED_MEDIA_TYPE`.
- Header count over the cap gets `431` JSON `TOO_MANY_HEADERS`; header bytes
  over the cap get `431` JSON `HEADERS_TOO_LARGE` from the HTTP server
  `clientError` answer (no stack, connection closed). The server uses
  `maxHeadersCount = 0` so the count check returns JSON instead of Node's
  parser-level 431.
- A slow body gets `408 SLOW_BODY_TIMEOUT` and a request past the whole
  request deadline gets `408 REQUEST_TIMEOUT`; both are short JSON responses
  with `Connection: close`. Slow headers hit Node's `headersTimeout` (the
  smaller of the request and slow-body timeouts).
- Malformed input gets a short JSON code: broken JSON `400 INVALID_JSON`,
  wrong content type `415 UNSUPPORTED_MEDIA_TYPE`, bad `Origin` `403
  ORIGIN_NOT_ALLOWED`, missing legacy `Accept` `406 NOT_ACCEPTABLE`, oversized
  cursor `400 CURSOR_TOO_LARGE`,   oversized session id `400
  SESSION_ID_TOO_LARGE`, JSON-RPC batch over 100 messages `400
  BATCH_TOO_LARGE` (R504: refused before any message is read or run; the
  answer carries `limitMessages` and `received`), malformed HTTP framing `400
  MALFORMED_HTTP_REQUEST`.
  No stack trace, file path or internal detail is returned. Correct clients
  keep their paths, success codes, OAuth flow, `GET /mcp = 405` and
  `GET /api/health = 200`.
- Test section 18 in `console/tests/transport-conformance.test.ts` sends a real
  10 MiB body, both lying-`Content-Length` directions, 200 headers, an
  oversized header block, slow and request-timeout trickles, broken JSON, bad
  `Origin`, missing `Accept`, wrong content type, oversized cursor/session
  ids, a 101-message batch (refused) and a 100-message batch (accepted),
  oversized OAuth/auth/upload/feedback bodies and a normal correct MCP
  call after all refusals.

`Host` and `Origin` still refuse a compressed request before dispatch: a
foreign `Host` with a valid `gzip` body gets `421 HOST_NOT_ALLOWED` and a
foreign `Origin` gets `403`, on `/mcp`, legacy SSE and the console API. Body
parsing errors (`415` unsupported encoding, `413` over the cap, `400` corrupt
stream) happen before the route-level `Host`/`Origin` guard, as they did with
`express.json`; no handler runs for any rejected body.

Response coding: **the server always leaves dynamic response compression to
the reverse proxy.** Modern `/mcp`, legacy SSE and console API responses never
send `Content-Encoding` (or `Vary: Accept-Encoding`) even when the client sends
`Accept-Encoding: gzip, deflate, br`; the proxy may compress them. This keeps
the legacy SSE path streaming rather than buffered. Static console text assets
keep the existing pre-compressed `gzipAssets` middleware; that middleware is
not a transport route.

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
  deploy URL (`https://your-server.example` by default), `AGENT_ENV_MCP_ALLOWED_ORIGINS`
  and a loopback Host for local development/tests. A browser MCP host on another
  origin must be added to `AGENT_ENV_MCP_ALLOWED_ORIGINS` (comma-separated
  origins). The allowlist is not built from the request `Host` or
  `X-Forwarded-Host`, so a DNS-rebinding request with a matching attacker Host
  and Origin is still rejected.
- **`Host` and `Origin` validation on console API routes (R251, updated by
  R303 / T83).** R251 left API routes without a `Host` check because they rely
  on bearer credentials or a one-time ticket. R303 shares the `/mcp` guard with
  every `/api` route that uses `requireScope`, with `/api/events`, and with
  `/mcp` itself: a missing, duplicate or non-allowlisted `Host` gets
  `421 HOST_REQUIRED` / `421 HOST_NOT_ALLOWED`, and a foreign, duplicate or
  comma-joined `Origin` gets `403`, before auth. Public endpoints
  (`/api/health`, `/.well-known/*`, OAuth routes, incoming webhooks) keep their
  existing rules and do not use this guard. Test sections 11, 13 and 15.
