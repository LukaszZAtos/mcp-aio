# Inference provider base URL SSRF bypass (bracketed IPv6 / reserved IPv4) — proof

Date: 2026-12-23. Repository: `mcp-aio`, branch `main`. Console version
unchanged (`0.1.75`); this fix does not add tools (397 tools in 53 groups on current main).

## 1. Scope

`validateInferenceBaseUrl` in
`console/agent-env-mcp-server/src/store/inference.ts` guards AI provider base
URLs stored/read by the inference store and used by `console/agent-env-mcp-server/src/ai/router.ts`. With
`allowLoopback = false` it must reject local, private, link-local, metadata and
reserved targets before saving or connecting.

## 2. Reproduction (RED)

Before the fix the function used `const host = parsed.hostname.toLowerCase()`
without stripping IPv6 brackets. `new URL('https://[::1]:4100/v1').hostname`
returns `"[::1]"`, so `isIP(host)` was false and the local helper was skipped;
the DNS lookup for `"[::1]"` failed and the catch block allowed the URL. The
local `isPrivateOrMetadataIp` copy also lacked reserved IPv4 ranges and IPv6
link-local coverage, and the local `isLoopbackIp` did not recognize mapped
IPv6.

Probe (`timeout 30 npx tsx /tmp/probe-inference-url.ts`):

```
ALLOWED https://[::1]:4100/v1 -> https://[::1]:4100/v1
ALLOWED https://[::ffff:127.0.0.1]:4100/v1 -> https://[::ffff:127.0.0.1]:4100/v1
ALLOWED https://[::ffff:7f00:1]:4100/v1 -> https://[::ffff:7f00:1]:4100/v1
ALLOWED https://[fe80::1]/v1 -> https://[fe80::1]/v1
ALLOWED https://198.18.0.1/v1 -> https://198.18.0.1/v1
ALLOWED https://192.0.2.1/v1 -> https://192.0.2.1/v1
ALLOWED https://239.1.1.1/v1 -> https://239.1.1.1/v1
BLOCKED https://127.0.0.1/v1 -> IP address "127.0.0.1" belongs to a private or metadata network and is blocked.
```

## 3. Fix

- `console/agent-env-mcp-server/src/lib/ssrf.ts`: export `isLoopbackIp`
  (already handles bracketed, mapped IPv6 and `127.*`).
- `console/agent-env-mcp-server/src/store/inference.ts`:
  - import `isLoopbackIp, isPrivateOrReservedIp` from `../lib/ssrf.js`;
  - delete the duplicated `isPrivateOrMetadataIp` and local `isLoopbackIp`;
  - normalize host as
    `parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0]!.replace(/\.+$/, '')`;
  - use `isPrivateOrReservedIp` for literal hosts and every DNS `lookup` result,
    keeping the existing `allowLoopback` exception for loopback only;
  - keep existing HTTPS/credential/metadata/local-host checks and error messages.
- `console/tests/execution-security.test.ts`: new `testInferenceBaseUrlSsrf`
  (called from `main`) asserts refusal of `[::1]`, `[::ffff:127.0.0.1]`,
  `[::ffff:7f00:1]`, `[fe80::1]`, `198.18.0.1`, `192.0.2.1`, `239.1.1.1`
  and `127.0.0.1`, accepts public literal `8.8.8.8`, and verifies explicit
  loopback opt-in for `http://localhost:4100/v1` and
  `https://[::1]:4100/v1`.

## 4. Verification (GREEN)

After the fix, the same probe prints:

```
BLOCKED https://[::1]:4100/v1 -> IP address "::1" belongs to a private or metadata network and is blocked.
BLOCKED https://[::ffff:127.0.0.1]:4100/v1 -> IP address "::ffff:7f00:1" belongs to a private or metadata network and is blocked.
BLOCKED https://[::ffff:7f00:1]:4100/v1 -> IP address "::ffff:7f00:1" belongs to a private or metadata network and is blocked.
BLOCKED https://[fe80::1]/v1 -> IP address "fe80::1" belongs to a private or metadata network and is blocked.
BLOCKED https://198.18.0.1/v1 -> IP address "198.18.0.1" belongs to a private or metadata network and is blocked.
BLOCKED https://192.0.2.1/v1 -> IP address "192.0.2.1" belongs to a private or metadata network and is blocked.
BLOCKED https://239.1.1.1/v1 -> IP address "239.1.1.1" belongs to a private or metadata network and is blocked.
BLOCKED https://127.0.0.1/v1 -> IP address "127.0.0.1" belongs to a private or metadata network and is blocked.
```

Commands:

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/execution-security.test.ts
PASS bridge URL SSRF guard: bracket IPv6, mapped IPv6 and reserved IPv4 are blocked
PASS inference base URL SSRF guard: bracket IPv6, mapped IPv6 and reserved IPv4 are blocked
ALL EXECUTION SECURITY TESTS PASSED
(exit 0)
```

## 5. Limits

This closes the same class of bypass as `bridge-url-ssrf-bypass.md` in the
inference provider validator. DNS rebinding between validation and the AI
request remains a transport-level concern outside this validator. No
thresholds, tool counts, profiles, suites or version changed.
