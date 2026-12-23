# MCP bridge URL SSRF guard bypass (IPv6 brackets and reserved IPv4) — proof

Date: 2026-12-23. Repository: `mcp-aio`, branch `main`, based on `bb36eeff`.
Console version unchanged (`0.1.75`); tool surface extended by the instincts group (397 tools in 53
groups).

## 1. Scope

`McpBridgeService.add()` and `withConnectedClient()` call the exported
`validateBridgeUrl(url, allowLoopback)` in
`console/agent-env-mcp-server/src/store/bridge.ts` before persisting or
connecting to an external MCP server. The default (`allowLoopback = false`)
must refuse local/private/metadata addresses, matching the console SSRF guard
used by `web_fetch`.

## 2. Reproduction (RED)

Before the fix, `validateBridgeUrl` did:

```ts
const host = parsed.hostname.toLowerCase()
if (host === 'metadata.google.internal' || host === '169.254.169.254') { ... }
const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '::1'
...
if (isIP(host) && isPrivateOrMetadataIp(host)) { ... }
```

`new URL('http://[::1]:4100/mcp').hostname` returns `"[::1]"` (brackets kept),
so `isLocalHost` was false and `net.isIP('[::1]')` was `0`; the local check and
the literal-IP check were both skipped. The local `isPrivateOrMetadataIp`
helper also lacked reserved IPv4 ranges and had an incomplete IPv6 check.

Observed with a direct probe (`timeout 30 npx tsx /tmp/probe-bridge-url.ts`):

```
ALLOWED http://[::1]:4100/mcp -> http://[::1]:4100/mcp
BLOCKED http://127.0.0.1:4100/mcp -> Connections to local addresses (localhost/127.0.0.1) are blocked by default for security.
BLOCKED http://localhost:4100/mcp -> Connections to local addresses (localhost/127.0.0.1) are blocked by default for security.
ALLOWED http://[::ffff:127.0.0.1]:4100/mcp -> http://[::ffff:7f00:1]:4100/mcp
ALLOWED http://198.18.0.1/mcp -> http://198.18.0.1/mcp
ALLOWED http://[fe80::1]/mcp -> http://[fe80::1]/mcp
ALLOWED http://[::ffff:7f00:1]:4100/mcp -> http://[::ffff:7f00:1]:4100/mcp
```

## 3. Fix

- `console/agent-env-mcp-server/src/store/bridge.ts`: import
  `isPrivateOrReservedIp` from `../lib/ssrf.js`; remove the incomplete local
  `isPrivateOrMetadataIp` helper. In `validateBridgeUrl`:
  - `const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0]!.replace(/\.+$/, '')`
    strips IPv6 brackets, zone IDs and trailing dots before checks;
  - the explicit loopback branch still allows `localhost`, `127.0.0.1` and
    `[::1]` only when `allowLoopback` is true;
  - literal IP addresses and DNS `lookup(host, { all: true })` results are
    checked with the shared `isPrivateOrReservedIp` guard (covers loopback,
    private, link-local, CGNAT, documentation, multicast and reserved ranges,
    IPv4-mapped IPv6 and NAT64).
- `console/tests/execution-security.test.ts`: new `testBridgeUrlSsrf` (called
  from `main`) asserts refusal of `[::1]`, `[::ffff:127.0.0.1]`,
  `[::ffff:7f00:1]`, `[fe80::1]`, `198.18.0.1`, `192.0.2.1` and
  `239.1.1.1`, and verifies explicit `allowLoopback` still accepts
  `http://localhost:4100/mcp` and `http://[::1]:4100/mcp`.

## 4. Verification (GREEN)

After the fix, the same probe prints:

```
BLOCKED http://[::1]:4100/mcp -> Connections to local addresses (localhost/127.0.0.1) are blocked by default for security.
BLOCKED http://127.0.0.1:4100/mcp -> Connections to local addresses (localhost/127.0.0.1) are blocked by default for security.
BLOCKED http://localhost:4100/mcp -> Connections to local addresses (localhost/127.0.0.1) are blocked by default for security.
BLOCKED http://[::ffff:127.0.0.1]:4100/mcp -> Connecting to a private address (::ffff:7f00:1) is blocked.
BLOCKED http://198.18.0.1/mcp -> Connecting to a private address (198.18.0.1) is blocked.
BLOCKED http://[fe80::1]/mcp -> Connecting to a private address (fe80::1) is blocked.
BLOCKED http://[::ffff:7f00:1]:4100/mcp -> Connecting to a private address (::ffff:7f00:1) is blocked.
```

Commands:

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/execution-security.test.ts
PASS bridge URL SSRF guard: bracket IPv6, mapped IPv6 and reserved IPv4 are blocked
ALL EXECUTION SECURITY TESTS PASSED
(exit 0)
```

The explicit loopback opt-in returns the normalized URLs
`http://[::1]:4100/mcp` and `http://localhost:4100/mcp`.

## 5. Limits

This closes the bracketed/reserved IP bypass in the URL validation step.
DNS rebinding between validation and the SDK transport connection remains a
separate transport-level concern; the validation call is already repeated in
`withConnectedClient()` before each connection. No thresholds, tool counts,
profiles, suites or version changed.
