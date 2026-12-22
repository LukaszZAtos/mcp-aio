# R340 / T97: registry hosted-probe offline contract (v1.8.37-v1.8.40)

Date: 2026-12-19. Scope: offline contract tests in the existing sweep test file
and one smallest handler fix found by the new contract row. No live registry
call, no new tool or tool count change (390 tools / 52 groups), no new
dependency, no version bump, no threshold or workflow change. The suite count
stays 88; the table lives in `console/tests/server-card.test.ts` (suite 82)
next to the R324 / T93 sweep cases.

Sources read: the stored round 32 research and readiness text
(`console/docs/research/round32-2026-12.md`,
`console/docs/discovery-readiness.md`, the v1.8.37-v1.8.40 changelog entries)
and the pinned registry source for the probe contract: v1.8.40
hosted_probe.go, mcp_probe.go and mcp_probe_internal_test.go
(<https://github.com/modelcontextprotocol/registry/tree/v1.8.40/internal/validators>),
v1.8.38 hosted.go
(<https://github.com/modelcontextprotocol/registry/tree/v1.8.38/internal/malware>),
and the v1.8.37-v1.8.40 deploy notes. The hosted
probe appears in v1.8.38 and its probe code is unchanged through v1.8.40;
v1.8.39 and v1.8.40 add sweep approval and `websiteUrl` rules around it
(already covered by R324 / T93).

## Contract as understood

- **Probe request:** `POST` with `Accept: application/json, text/event-stream`
  and `Content-Type: application/json`. It sends no `Authorization`, cookie or
  listing headers. After `initialize`, each request carries
  `MCP-Protocol-Version` set to the negotiated protocol and
  `Mcp-Session-Id` when the server returned one.
- **Handshake:** `initialize` (`id: 1`, protocol `2025-11-25`, capabilities
  `{}`, clientInfo `{name: "mcp-registry", version: "1"}`), then
  `notifications/initialized` (no `id`), then `tools/list` (`id: 2`, params
  `{}`). The probe never calls a tool.
- **Expected answers:** `initialize` and `tools/list` answer HTTP 200 with
  JSON or SSE and a matching JSON-RPC result (no error). `initialize` must
  negotiate one of `2025-11-25`, `2025-06-18` or `2025-03-26`, return
  non-empty `serverInfo.name` and `serverInfo.version`, and advertise
  `capabilities.tools`. An optional `Mcp-Session-Id` is one visible-ASCII
  token of 1-2048 characters. `notifications/initialized` answers HTTP 202
  with an empty body (the registry reads at most one byte). `tools/list`
  returns a non-empty `tools` array, each with a non-empty `name` and
  `inputSchema.type === "object"`.
- **Media type:** response media type must be exactly `application/json` or
  `text/event-stream`; other types fail. Request content type must be
  `application/json`.
- **Size limits:** per-RPC body at most 1 MiB (`maxProbeBody = 1 << 20`);
  response headers at most 32 KiB (`MaxResponseHeaderBytes = 32 << 10`).
- **Time and retry limits:** 6 s total per probe across the handshake; no
  retries inside the probe; one probe per endpoint per run. Registry sweep
  scheduling limits: 2 handshakes/s, 64 per host, 128 per run, a 2-minute
  discovery budget with 15 s reserved for reporting; 429/5xx stops that host.
- **Eligibility:** first four remotes only; HTTPS DNS host on port 443; no
  query string, fragment, percent escape, template, credentials or redirects;
  public IP pinning, TLS 1.2+, no compression or proxy. URL eligibility is
  already covered by R324 / T93 `remote entry without the required setup
  refused`; an auth challenge (401) leaves the endpoint `unverified` (D30).

## Contract table (one table row per point)

The table-driven test has 14 rows. Each row constructs the registry request
and runs it against the loopback `/mcp` handler; the limit rows also use a
loopback fault server or an invalid reply fixture. Handshake rows add a local
test bearer token only because D30 keeps the handler auth-protected; U1 sends
the exact credential-less request.

| Row | Contract point | Our handler / test answer | Negative path | Status |
| --- | --- | --- | --- | --- |
| V1 | Registry `initialize` request shape and headers | `POST /mcp` with `id: 1`, `2025-11-25`, `mcp-registry` 1, capabilities `{}`, Accept and JSON content type is accepted; answer is HTTP 200 and negotiates `2025-11-25` | - | verified |
| V2 | Registry sends `Content-Type: application/json` | Handler accepts the registry request; wrong request content type gets `415` and names the JSON requirement | Wrong request content type refused | verified |
| V3 | Response media type is JSON or SSE | Handler answers `text/event-stream` SSE; a JSON reply fixture is also accepted by the contract checker | Loopback fault route answers `text/html`; checker refuses `wrong content type` | verified |
| V4 | Response headers at most 32 KiB | Handler response headers measure below 32 KiB | Header fixture above 32 KiB is refused | verified |
| V5 | Each RPC answer at most 1 MiB | Initialize, notification and `tools/list` bodies all stay below 1,048,576 bytes (`tools/list` measured 651,719 bytes) | Loopback fault route returns a 1 MiB + 1 byte answer; checker refuses it | verified |
| V6 | Initialize result contract and optional session header | HTTP 200, id 1, no error, accepted protocol, non-empty serverInfo name/version, `capabilities.tools` object, valid `mcp-session-id` | Unsupported protocol, empty serverInfo name, missing tools capability and invalid session header are refused | verified |
| V7 | Session reuse and `MCP-Protocol-Version` after initialize | Negotiated version and session are sent on the notification and `tools/list`; valid session + header is accepted; invalid protocol gets 400 | Sessionful `tools/list` without `MCP-Protocol-Version`: was 200 before fix, now 400 | verified |
| V8 | `notifications/initialized` expects 202 and empty body | Handler answers 202 with a zero-byte body | Status 200 or a non-empty body is refused | verified |
| V9 | `tools/list` non-empty and object input schemas | Handler returns the full 390-tool catalogue; every name is non-empty and every `inputSchema.type` is `object` | Empty tools array and `type: array` schema are refused | verified |
| V10 | Probe never calls a tool | Recorded request methods are exactly `initialize`, `notifications/initialized`, `tools/list`; no `tools/call` | - | verified |
| V11 | 6 s probe timeout and no retries; slow answer fails | Full handshake completes below 6,000 ms with exactly three requests | Loopback fault route waits 6.5 s; request aborts at 6 s and checker refuses the slow answer | verified |
| U1 | Public credential-less hosted probe | Credential-less `initialize` against `/mcp` answers 401 with a Bearer challenge; the endpoint stays unverified under D30; `server.json` remote is query-string ineligible | - | **unverified**: no live registry call; D30 keeps `/mcp` auth-protected, so a real sweep receives 401 and leaves it unverified |
| U2 | Registry rate, stop and retry limits | Verified by `U2 registry rate/stop/retry limits: Retry-After, attempt cap, no non-408/429 4xx retry, 200 stops` (R343): the fake registry response source covers 429 with `Retry-After`, 503, 408, 429 without `Retry-After` and 200 on the third attempt; the injected clock/sleep proves `Retry-After` waits 2,000 ms and an HTTP-date waits 3,000 ms with no real waiting; the attempt cap is 3; 400/403/404/425 each make 1 call with 0 waits; 200 stops after a retry. Contract constants stay 2 handshakes/s, 64 per host, 128 per run, 2-minute discovery budget with 15 s reserve. | HTTP 425 retry was red before fix (`2 !== 1`); now 1 call | verified |
| U3 | Registry transport (DNS pinning, TLS >=1.2, public port 443) | Verified by `U3 registry transport guard: https/443, redirect downgrade, DNS failure, TLS error` (R343): non-https rejected; custom port rejected (the contract allows only a DNS host on port 443; explicit custom ports are not allowed); private DNS answer rejected; pinned public address reaches the injected transport; https-to-http redirect rejected before the second transport call; unknown host gives a clear `could not be resolved` error with no resolver detail; TLS failure gives `REGISTRY_TRANSPORT_ERROR` with no cert/secret detail. | Old `validateOutboundUrl` accepted `http://` (`U3_BEFORE_HTTP_ACCEPTED http: 93.184.216.34`); raw TLS error detail leaked before the wrapper | verified |

Counts: **13 verified contract points, 1 unverified contract point**. Every
unverified point is named above (U1) with its reason and does not pretend to
pass. No other contract point is unverified. R343 closes U2 and U3; see
`console/docs/proof/r343-registry-contract-u2-u3.md`.

## Handler fix found by the new row

The new V7 row failed before the fix:

```
AssertionError: sessionful tools/list without MCP-Protocol-Version must be 400 (got 200)
```

Our legacy handler treated a session request without `MCP-Protocol-Version`
as a stateless legacy request, fell back to the default `2025-03-26` protocol
and returned the full `tools/list` SSE (651,692 bytes). Per the Streamable
HTTP handshake, a post-initialize session request must carry the negotiated
`MCP-Protocol-Version` header. The smallest fix is in `console/server.ts`:
after the presented legacy session is resolved, a sessionful request without
that header now answers HTTP 400 with JSON-RPC error `-32000`
`Bad Request: MCP-Protocol-Version header is required on a session request.`
The stateless legacy path without a server-issued session keeps its existing
2025-03-26 default (existing transport-conformance checks stay green), and an
invalid protocol version was already 400. No tool, schema, tool count (382 /
52), dependency, threshold or workflow changed. All 14 table rows pass after
the fix (11 verified, 3 unverified).

## Gates

All run on 2026-12-19 from the repository checkout after the fix:

- `cd console && npx tsx tests/server-card.test.ts` — before fix failed at V7
  (`got 200` expected `400`); after fix exit 0 with 11 verified and 3
  unverified contract rows plus R82, R138, R293, R318 and R324 checks.
- `cd console && npm test` — exit 0, full suite passed (88 suites).
- `cd console && npm run lint` — exit 0 (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0 (29 files,
  links, numerics, suite catalogue, task-loop labels and proof headings).
- `npm run check:facts` — exit 0 (facts match 0.1.72, 390 tools / 52 groups,
  88 suites, 7 client profiles).
- `cd console && npm run verify:generated` — exit 0 (all 6 generated
  artifacts fresh). The dependency-scan report was refreshed after the
  `console/server.ts` fix and R341 rebase with `npm run security:scan`
  (high=0, medium=96, files=335, packages=393, poisoningTools=382,
  poisoningSkills=6, no count change).
