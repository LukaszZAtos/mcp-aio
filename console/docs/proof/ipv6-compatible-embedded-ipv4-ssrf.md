# IPv4-compatible / translated IPv6 SSRF guard bypass — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `603b70d7`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

`isPrivateOrReservedIp` only recognized dotted IPv4 tails and `::ffff:`
hex/ dotted forms. Node's `URL` canonicalizes IPv4-compatible IPv6 to hex
groups, so the following were classified as public and passed
`validateOutboundUrl`:

```text
$ npx tsx -e "import { validateOutboundUrl, isPrivateOrReservedIp, isLoopbackIp } ..."
::7f00:1 false false
::ffff:0:7f00:1 false false
::ffff:0:127.0.0.1 true true
::127.0.0.1 true true
ALLOWED http://[::7f00:1]/
ALLOWED http://[::ffff:0:7f00:1]/
ALLOWED http://[::127.0.0.1]/
```

`http://[::127.0.0.1]/` becomes `http://[::7f00:1]/` in `URL.hostname`, so
even the dotted form bypassed after canonicalization. The same local
`isPrivateAddress` (webhooks) and `isPrivateCimdAddress` (OAuth CIMD) helpers
had the same gap.

## 2. Fix

- `console/agent-env-mcp-server/src/lib/ssrf.ts`: added `parseIpv6Groups`
  (handles `::` compression and dotted tails) and `embeddedIpv4FromGroups`
  covering IPv4-compatible `::/96`, IPv4-mapped `::ffff:0:0/96` and
  IPv4-translated `::ffff:0:0:0/96`; `isPrivateOrReservedIp` and
  `isLoopbackIp` recurse on the embedded IPv4 address.
- `console/agent-env-mcp-server/src/store/webhooks.ts`: `isPrivateAddress`
  delegates to `isPrivateOrReservedIp`.
- `console/src/server/oauth-cimd.ts`: `isPrivateCimdAddress` delegates to
  `isPrivateOrReservedIp` (keeps `isMetadataAddress` /
  `isLinkLocalAddress` behavior; BlockList still used by the latter).
- `console/tests/execution-security.test.ts`: new
  `testIpv6EmbeddedIpv4Ssrf` asserts `validateOutboundUrl` rejects
  `http://[::7f00:1]/`, `http://[::ffff:0:7f00:1]/`,
  `http://[::127.0.0.1]/`, `http://[::ffff:0:127.0.0.1]/` and
  `http://[::ffff:0:a9fe:a9fe]/`, while `isPrivateOrReservedIp('::8.8.8.8')`
  remains false.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx -e "import { validateOutboundUrl ... } ..."
::7f00:1 true true
::ffff:0:7f00:1 true true
::ffff:0:127.0.0.1 true true
::127.0.0.1 true true
::1 true true
::ffff:7f00:1 true true
::8.8.8.8 false false
BLOCKED http://[::7f00:1]/ SSRF_BLOCKED: host "::7f00:1" is a loopback target and is blocked.
BLOCKED http://[::ffff:0:7f00:1]/ ...
BLOCKED http://[::127.0.0.1]/ ...
ALLOWED http://[::8.8.8.8]/
$ cd console && npx tsx tests/execution-security.test.ts
PASS IPv6-compatible/translated embedded IPv4 SSRF guard: loopback and metadata encodings blocked
ALL EXECUTION SECURITY TESTS PASSED
(exit 0)
$ cd console && npx tsx tests/events-extension.test.ts
events-extension.test.ts: ok
(exit 0)
$ cd console && npx tsx tests/oauth-discovery.test.ts
PASS OAuth 2026-07-28 conformance: ...
PASS OAuth persistence: ...
(exit 0)
```

## 4. Limits

IPv6 parser handles standard textual forms (including zone stripping and
dotted IPv4 tails); malformed inputs fall through to the existing conservative
non-IP handling. Public IPv4-compatible `::8.8.8.8` stays allowed as it maps
to a public IPv4 address. No thresholds, tool counts, profiles, suites or
version changed.
