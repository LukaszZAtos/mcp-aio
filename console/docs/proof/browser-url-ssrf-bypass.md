# Browser URL guard SSRF bypass (mapped IPv6, reserved IPv4, trailing-dot host) — proof

Date: 2026-12-23. Repository: `mcp-aio`, branch `main`. Console version
unchanged (`0.1.75`); this fix adds no tools (397 tools in 53 groups on current
main).

## 1. Scope

`assertSafeBrowserUrl` in `console/agent-env-mcp-server/src/browser/engine.ts`
is called by browser tools (`console/agent-env-mcp-server/src/tools/browser.ts`, `console/agent-env-mcp-server/src/browser/cdp.ts`,
`console/agent-env-mcp-server/src/tools/verification.ts`) before opening, navigating, probing or recording a
browser page. Its `isPrivateOrRestrictedHost` guard must refuse loopback,
private, link-local, metadata and reserved targets unless loopback is
explicitly enabled.

## 2. Reproduction (RED)

The hand-written guard stripped brackets but only recognized textual
`::1`, a few IPv6 prefixes and three IPv4 private ranges. It did not decode
IPv4-mapped IPv6 hex (the common `URL` serialization of
`::ffff:127.0.0.1` / `::ffff:169.254.169.254`), did not cover reserved IPv4
ranges and did not normalize trailing dots (`localhost.`).

Probe (`cd console && timeout 30 npx tsx /tmp/probe-browser-url.ts`):

```
BLOCKED http://[::1]/ -> Browser access to loopback addresses (localhost/127.0.0.1) is blocked.
ALLOWED http://[::ffff:127.0.0.1]/ -> http://[::ffff:7f00:1]/
ALLOWED http://[::ffff:7f00:1]/ -> http://[::ffff:7f00:1]/
ALLOWED http://[::ffff:a9fe:a9fe]/ -> http://[::ffff:a9fe:a9fe]/
BLOCKED http://[fe80::1]/ -> Access to private and local IPv6 addresses is blocked.
ALLOWED http://198.18.0.1/ -> http://198.18.0.1/
ALLOWED http://192.0.2.1/ -> http://192.0.2.1/
ALLOWED http://224.0.0.1/ -> http://224.0.0.1/
ALLOWED http://localhost./ -> http://localhost./
```

`http://[::ffff:a9fe:a9fe]/` is the IPv4-mapped form of `169.254.169.254`
(AWS/GCP metadata); `::ffff:7f00:1` is `127.0.0.1`.

## 3. Fix

- `console/agent-env-mcp-server/src/browser/engine.ts`: import `isLoopbackIp`
  and `isPrivateOrReservedIp` from `../lib/ssrf.js` (and `isIP` from
  `node:net`). Normalize host by trimming, lowercasing, stripping IPv6 brackets
  and zone IDs, and dropping trailing dots. Keep explicit metadata checks, treat
  `localhost`, `*.localhost` and `isLoopbackIp(host)` as loopback (allowed only
  with `allowLoopback`), reject any other `isIP(host) &&
  isPrivateOrReservedIp(host)` with existing range-specific messages where
  present, and keep `.internal` / `.local` rejection.
- `console/tests/execution-security.test.ts`: new `testBrowserUrlSsrf` (called
  from `main`) covers `[::1]`, `[::ffff:127.0.0.1]`, `[::ffff:7f00:1]`,
  `[::ffff:a9fe:a9fe]`, `[fe80::1]`, `198.18.0.1`, `192.0.2.1`, `224.0.0.1`
  and `localhost.`; verifies public `8.8.8.8` is accepted and explicit
  `allowLoopback` still allows `localhost` and `[::1]`.

## 4. Verification (GREEN)

After the fix, the same probe prints:

```
BLOCKED http://[::1]/ -> Browser access to loopback addresses (localhost/127.0.0.1) is blocked.
BLOCKED http://[::ffff:127.0.0.1]/ -> Browser access to loopback addresses (localhost/127.0.0.1) is blocked.
BLOCKED http://[::ffff:7f00:1]/ -> Browser access to loopback addresses (localhost/127.0.0.1) is blocked.
BLOCKED http://[::ffff:a9fe:a9fe]/ -> Access to private and local IPv6 addresses is blocked.
BLOCKED http://[fe80::1]/ -> Access to private and local IPv6 addresses is blocked.
BLOCKED http://198.18.0.1/ -> Access to the private or reserved IPv4 address 198.18.0.1 is blocked.
BLOCKED http://192.0.2.1/ -> Access to the private or reserved IPv4 address 192.0.2.1 is blocked.
BLOCKED http://224.0.0.1/ -> Access to the private or reserved IPv4 address 224.0.0.1 is blocked.
BLOCKED http://localhost./ -> Browser access to loopback addresses (localhost/127.0.0.1) is blocked.
```

Commands:

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/execution-security.test.ts
PASS bridge URL SSRF guard: bracket IPv6, mapped IPv6 and reserved IPv4 are blocked
PASS inference base URL SSRF guard: bracket IPv6, mapped IPv6 and reserved IPv4 are blocked
PASS browser URL SSRF guard: mapped IPv6 metadata/loopback, reserved IPv4 and trailing-dot localhost blocked
ALL EXECUTION SECURITY TESTS PASSED
(exit 0)
```

## 5. Limits

This fixes the literal-address/hostname guard; DNS rebinding (a public hostname
resolving to a private address at fetch time) is a separate transport-level
concern. No thresholds, tool counts, profiles, suites or version changed.
