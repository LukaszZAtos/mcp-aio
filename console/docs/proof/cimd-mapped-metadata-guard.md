# CIMD mapped IPv6 metadata guard — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `7505d47d`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

`isMetadataAddress` and `isLinkLocalAddress` in
`console/src/server/oauth-cimd.ts` decoded only dotted IPv4 suffixes and
`::ffff:` dotted forms. Hex-mapped IPv6 metadata/link-local addresses slipped
through the mandatory metadata check:

```text
$ npx tsx -e "fetchPublicJson('http://[::ffff:a9fe:a9fe]/', { allowHttp: true, allowPrivate: true, timeoutMs: 150 })..."
ERR http://[::ffff:a9fe:a9fe]/ timeout
ERR http://[::ffff:a9fe:0101]/ timeout
```

The fetch attempted a network connection to the metadata/link-local address
instead of refusing it (`host is blocked`). The public/private guard already
blocks these forms when `allowPrivate` is false, but metadata and link-local
must stay refused even in explicit `allowPrivate` mode.

## 2. Fix

- `console/agent-env-mcp-server/src/lib/ssrf.ts`: exported
  `embeddedIpv4Address(raw)` built on the shared `parseIpv6Groups` /
  `embeddedIpv4FromGroups` helpers (IPv4-compatible, mapped and translated).
- `console/src/server/oauth-cimd.ts`: `isMetadataAddress` and
  `isLinkLocalAddress` now decode embedded IPv4 through that helper and check
  `METADATA_ADDRESSES` / `169.254.0.0/16`; the compressed IPv6 link-local
  regex accepts `fe8::` as well as `fe80::`.
- `console/tests/execution-security.test.ts`: new
  `testCimdMetadataMappedIpv6` asserts `fetchPublicJson` rejects
  `http://[::ffff:a9fe:a9fe]/` and `http://[::ffff:a9fe:0101]/` with
  `host is blocked` even when `allowPrivate: true` and `allowHttp: true`.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx -e "import { fetchPublicJson } from './src/server/oauth-cimd.ts'; ..."
ERR http://[::ffff:a9fe:a9fe]/ host is blocked
ERR http://[::ffff:a9fe:0101]/ host is blocked
$ cd console && npx tsx tests/execution-security.test.ts
PASS CIMD metadata mapped IPv6 guard: metadata/link-local encodings blocked with allowPrivate
ALL EXECUTION SECURITY TESTS PASSED
(exit 0)
$ cd console && npx tsx tests/oauth-discovery.test.ts
PASS OAuth 2026-07-28 conformance: ...
PASS OAuth persistence: ...
(exit 0)
```

## 4. Limits

Private loopback addresses remain allowed when the caller explicitly sets
`allowPrivate: true` (used for local tests); only metadata and link-local
answers are unconditionally refused. No thresholds, tool counts, profiles,
suites or version changed.
