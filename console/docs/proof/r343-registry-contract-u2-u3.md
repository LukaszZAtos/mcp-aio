# R343: close U2 and U3 from the registry hosted-probe contract

Date: 2026-12-19. Scope: offline only. No network in any test, no live registry
call, no new tool or tool count change (397 tools / 53 groups), no new
dependency, no version bump, no publish, no tag and no threshold or workflow
change. The suite count stays 88; the contract rows remain in
`console/tests/server-card.test.ts` (suite 82).

Sources read: the R340 contract table, the registry v1.8.40 hosted-probe
sources and deploy notes, and our own retry and transport clients:
`console/agent-env-mcp-server/src/lib/resilience.ts` (`ResilienceService`) and
`console/agent-env-mcp-server/src/lib/ssrf.ts` (`validateOutboundUrl`,
`fetchGuarded`). Existing R8c resilience tests already cover retry safety,
DNS pinning and the 5 MiB response cap.

## U2: fake registry response source and retry client

The test builds `FakeRegistryResponseSource` with scripted answers: 429 with
`Retry-After: 2`, 429 with an HTTP-date, 429 without `Retry-After`, 503, 408,
200, and a 4xx matrix (400, 403, 404, 425). The client under test is our
existing `ResilienceService`. The new row injects a clock and a sleep hook so
no test waits in real time; the production defaults stay `Date.now` and
`setTimeout`.

| Point | Test | Result before fix | Result after fix |
| --- | --- | --- | --- |
| `429` with `Retry-After: 2` | `U2 registry rate/stop/retry limits: Retry-After, attempt cap, no non-408/429 4xx retry, 200 stops` | Client parsed seconds but used the real clock and real sleep; the new injected-clock test could not pass (it uses the new runtime hook) | PASS: 2 calls, wait exactly 2,000 ms, 200 returned as success |
| `429` with an HTTP-date `Retry-After` | same U2 row | Client used `Date.now()` instead of the injected clock, so the HTTP-date wait was measured against wall time | PASS: 2 calls, wait exactly 3,000 ms with the injected clock |
| `503` attempt cap | same U2 row | Already capped at `retryMaxAttempts = 3` with backoff | PASS: 3 calls, 2 waits, last 503 returned as failure; no 4th call |
| `408` and `429` without `Retry-After`, then `200` on the third attempt | same U2 row | Already retried 408/429/503 with backoff and stopped on 200 | PASS: 3 calls, 2 positive waits, success returned on 200 with no extra calls or loop |
| No retry for 4xx other than 408/429 | same U2 row | **FAIL**: `HTTP 425 must not be retried (2 !== 1)` because `425` was in `RETRYABLE_HTTP_STATUS` | PASS: 400, 403, 404 and 425 each make 1 call and 0 waits; the retryable set is `408, 429, 500, 502, 503, 504` |
| Registry constants | same U2 row | Recorded and asserted: 2 handshakes/s, 64 per host, 128 per run, 120 s discovery budget, 15 s reserve | PASS, unchanged |

Minimal U2 fix in `resilience.ts`: removed `425` from
`RETRYABLE_HTTP_STATUS`; added optional `ResilienceRuntime` (`now`, `sleep`)
to the constructor for deterministic tests, used for retry deadlines,
`Retry-After` parsing and waits. Defaults are unchanged.

## U3: transport guard and offline tests

All tests inject DNS resolution (`resolveHost`) and/or the HTTP transport
(`transport`), or use a literal public test address with no transport call.
No test can reach the internet.

| Point | Test | Result before fix | Result after fix |
| --- | --- | --- | --- |
| Non-https address rejected | `U3 registry transport guard: https/443, redirect downgrade, DNS failure, TLS error` | **FAIL**: `validateOutboundUrl('http://93.184.216.34/mcp', { registryProbe: true })` returned accepted; observed `U3_BEFORE_HTTP_ACCEPTED http: 93.184.216.34` | PASS: `SsrfBlockedError` with `a registry probe requires an https:// URL.` |
| https on a port other than 443 | same U3 row | Old `validateOutboundUrl` allowed any port | **Rejected**: the registry contract allows only a DNS host on port 443, so explicit custom ports (for example `:8443`) are refused with `requires port 443`; default `https://host/mcp` (effective port 443) is accepted |
| Private DNS answer rejected | same U3 row | Existing R8c check already refused private addresses | PASS with injected resolver returning `10.0.0.5`; public `93.184.216.34` is accepted |
| DNS pinning | same U3 row | Existing `fetchGuarded` pinned the first validated address; no transport hook existed for a fully offline check | PASS: injected transport receives pinned address `93.184.216.34`; no second DNS query |
| Redirect from https to http rejected | same U3 row | Old `fetchGuarded` allowed an http next hop when no registry guard was set | PASS: scripted 302 to `http://...` is rejected before hop 2; transport call count stays 1 |
| Unknown host DNS failure gives a clear error | same U3 row | Already returned `SsrfBlockedError: host "missing.invalid" could not be resolved.` and hid the resolver error | PASS: message names the host and says it could not be resolved; the injected `resolver-secret-detail` text is absent |
| TLS error gives a clear error with no detail leak | same U3 row | Raw transport error propagated to the caller (message/text could include certificate details) | PASS: `RegistryTransportError` code `REGISTRY_TRANSPORT_ERROR`, message `Registry probe TLS handshake failed; certificate details were omitted.`; injected `SUPER_SECRET_CERT_DETAIL`, `private/cert.pem`, `fingerprint` and `DEPTH_ZERO_SELF_SIGNED_CERT` do not appear |

Minimal U3 fix in `ssrf.ts`: added optional `registryProbe` to `SsrfOptions`
(https-only, port 443 or default, no query/fragment), added optional
`transport` injection for offline tests, and wrapped registry probe transport
errors in `RegistryTransportError` with a generic TLS/connection message.
Ordinary `web_fetch` and `http_request` callers do not set `registryProbe`, so
their existing URL, redirect and error behavior is unchanged. No tool names,
schemas, counts or thresholds changed.

## Contract table result

In the R340 proof table, U2 and U3 are now `verified` with the test names
above. U1 stays `unverified` because D30 keeps `/mcp` auth-protected and the
`server.json` remote has a query string, so a credential-less live sweep would
receive 401 and leave it unverified. R340 counts are now **13 verified, 1
unverified** (was 11 verified, 3 unverified).

## Gates

Before-fix focused run:

- `cd console && npx tsx tests/server-card.test.ts` — exit 1 at the new U2
  row: `AssertionError: HTTP 425 must not be retried` (`2 !== 1`).
- Safe direct U3 check before the fix: `U3_BEFORE_HTTP_ACCEPTED http:
  93.184.216.34` (no network; literal public test address).

After-fix runs on 2026-12-19:

- `cd console && npx tsx tests/server-card.test.ts` — exit 0; 13 verified and
  1 unverified (U1) contract rows; all earlier R324/R340 rows unchanged.
- `cd console && npm test` — exit 0 (88 suites).
- `cd console && npm run lint` — exit 0 (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0.
- `npm run check:facts` — exit 0 (0.1.72, 397 tools / 53 groups, 88 suites,
  7 profiles).
- `cd console && npm run verify:generated` — exit 0 (6/6 fresh after the
  security scan refresh).
- `cd console && npm run security:scan` — exit 0 (high=0, medium=96,
  files=338, packages=394).
- After rebasing on the latest upstream `main`, `verify:generated` reported
  the root `src/build-id.ts` stale from upstream site-source changes; refreshed
  with `node scripts/build-id.mjs --write` (`20b02b42cc272705`) and included
  in the commit. No site source or page content was edited.
