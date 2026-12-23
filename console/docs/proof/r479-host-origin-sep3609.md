# R479 — SEP-3609 Host and Origin hardening (proof)

Date: 2026-12-23. Repository `mcp-aio`, branch `main`, console version
`0.1.75`. No tool, group, profile, threshold, budget or version changed:
392 tools in 52 groups, 88 suites, 20 hosts and 7 profiles stay the same.

## 1. Research pass (read 2026-12-23)

| Source | What it says | Decision |
| --- | --- | --- |
| [SEP-3609 Host validation for DNS rebinding protection](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3609) (Draft, PR open, head `abe56d6f`) | Servers reachable on a loopback or private-network address MUST validate `Host`; a `Host` is valid when its hostname names the server: a configured domain, or an **IP literal or loopback name for the address the request arrived on**. Missing or invalid `Host` gets a 4xx (optionally a JSON-RPC error with no `id`). POST with non-JSON `Content-Type` MUST get a 4xx. `Origin` is only required when the server allows cross-origin requests without a non-ambient credential; such servers MUST reject untrusted `Origin`. | `/mcp` already validated `Host` (R124) and JSON `Content-Type` (415, R124/R280), and the shared guard covers the console API and SSE (R303). The gap was: an IP literal of the arrival address (for example `192.168.1.10:3000` on a LAN, or `[::ffff:127.0.0.1]`) was refused, and `Origin` was parsed with `new URL()` so comma-joined, whitespace-padded, pathed or credentialed values could still match. Both are fixed. |
| Repository state before the round (`console/server.ts` `guardHostAndOrigin`, `allowedMcpHostsFor`, `allowedMcpOriginsFor`, `/mcp` handler, `requireScope`) | `Host` allowlist: `localhost`, `127.0.0.1`, `::1`, public URL, `APP_URL`, deploy URL, `AGENT_ENV_MCP_ALLOWED_ORIGINS`, `AGENT_ENV_HTTP_ALLOWED_HOSTS`. No arrival-address literal. `Origin` list had no equal treatment of IPv4-mapped loopback and rebuilt the request host origin from any `127.*`/`localhost` prefix. | Keep every existing refusal (`421 HOST_REQUIRED`/`421 HOST_NOT_ALLOWED`, `403 ORIGIN_NOT_ALLOWED`, `415 UNSUPPORTED_MEDIA_TYPE`), add only the missing pieces. |

## 2. What changed

- `console/server.ts`:
  - `normalizeAddressLiteral` and `localAddressLiteralsFor(req)` read
    `req.socket.localAddress` (zone removed, IPv6 normalised, IPv4-mapped
    `::ffff:a.b.c.d` folded to `a.b.c.d`) and add that literal to the allowed
    `Host` names for the request. A private-network or other non-loopback
    literal is allowed only when it equals the address the request arrived on,
    so a rebound page still cannot name it; a port is still required to be
    present in `Host` parsing rules and never widens the set.
  - `allowedMcpOriginsFor(req)` only derives the local browser origin when
    `Host` is loopback (`localhost`, `::1`, `127.*`, or the arrival address
    when it is loopback), using the request protocol and the raw `Host` that
    passed the guard.
  - `requestOriginOf` checks `Origin` narrowly as one serialized origin:
    no surrounding whitespace, no comma, `http:` or `https:` only, no
    userinfo, path, query or fragment; a comma-joined, padded, pathed or
    credentialed value gets `403 ORIGIN_NOT_ALLOWED`.
  - `guardHostAndOrigin` accepts a `Host` equal to the arrival literal (exact
    or IPv4-mapped form) and uses the narrow `Origin` check. `requestBaseUrl`
    uses the same widened host allowlist, so discovery and `WWW-Authenticate`
    links on a LAN address stay correct.
- `console/tests/transport-conformance.test.ts` (existing suite, section 1b):
  adds positive rows for `127.0.0.1:<port>`, `localhost:<port>`, `[::1]:<port>`
  and `[::ffff:127.0.0.1]:<port>`, and narrow-`Origin` rows: loopback and
  configured `https://allowed.example` accepted; other port, other scheme,
  pathed, query, comma-joined, credentialed origins refused with
  `403 ORIGIN_NOT_ALLOWED`.
- `console/docs/transport-conformance.md`: SEP-3609 section updated with the
  R479 arrival-literal rule and the narrow `Origin` rule.
- `console/docs/operator-runbook.md`: `Host`/`Content-Type` section updated.
- `console/CHANGELOG.md`: R479 entry.

## 3. Checks

- `cd console && npm run lint` (`tsc --noEmit`) -> exit 0.
- `cd console && npx tsx tests/transport-conformance.test.ts` -> exit 0,
  `TRANSPORT CONFORMANCE SUITE PASSED` (includes the new R479 rows).
- `cd console && npm run security:scan` -> report refreshed; `high=0`.
- `cd console && npm run verify:docs` (console) / repository docs checks ->
  result recorded in the round summary.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` -> facts match 0.1.75, 392
  tools, 52 groups, 88 suites.
- `cd console && npm run verify:generated` -> 21/21 artifacts fresh.
- `cd console && npm test` -> see the round summary for the full run.

## 4. Limits

- Loopback/private literal validation compares the literal name only; it does
  not bind the listening socket address (Node accepts any `Host` on any bound
  address). The allowlist is still the list of names the server is configured
  to serve plus the arrival literal.
- SEP-3609 is still a Draft; status codes (`421`/`403`/`415`) follow the
  repository's existing contract and are not frozen to the draft.
- A non-loopback arrival literal is allowed for the same host only; a LAN
  attacker who can reach the port and guess the address still needs a token
  and a valid `Origin` or no browser CORS, as before.
