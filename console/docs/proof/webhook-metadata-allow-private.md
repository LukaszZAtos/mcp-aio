# Webhook metadata guard with allowPrivate — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `31048c10`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

`validateWebhookTarget` in
`console/agent-env-mcp-server/src/store/webhooks.ts` gated both the metadata
hostname check and the per-address private check behind `!privateAllowed`. The
`allowPrivate` switch exists for local test receivers (`127.0.0.1`), but it
also allowed metadata/link-local targets:

```text
$ npx tsx -e "import { validateWebhookTarget } from './agent-env-mcp-server/src/store/webhooks.ts'; ... validateWebhookTarget(u,{allowPrivate:true})"
ALLOWED https://169.254.169.254/latest/meta-data 169.254.169.254
ALLOWED https://[::ffff:a9fe:a9fe]/x ::ffff:a9fe:a9fe
ALLOWED https://[::ffff:a9fe:0101]/x ::ffff:a9fe:101
ALLOWED https://127.0.0.1/x 127.0.0.1
```

Metadata and link-local addresses must never be accepted, regardless of the
local-receiver switch.

## 2. Fix

- `webhooks.ts`: added `METADATA_ONLY_HOSTNAMES` / `METADATA_ONLY_ADDRESSES`
  and `isAlwaysBlockedWebhookAddress` (uses `embeddedIpv4Address` from
  `console/agent-env-mcp-server/src/lib/ssrf.ts` so mapped/compatible/translated IPv6 forms are decoded),
  checking metadata hostnames and link-local/metadata addresses before the
  `privateAllowed` branch. `127.0.0.1` remains allowed only with
  `allowPrivate: true`.
- `console/tests/execution-security.test.ts`: new
  `testWebhookMetadataAlwaysBlocked` asserts `https://169.254.169.254/...`,
  `https://[::ffff:a9fe:a9fe]/x`, `https://[::ffff:a9fe:0101]/x` and
  `https://metadata.google.internal/x` are refused with `allowPrivate: true`,
  while `https://127.0.0.1:8080/hook` is accepted.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/execution-security.test.ts
PASS webhook metadata guard: metadata/link-local refused even with allowPrivate, loopback receiver allowed
ALL EXECUTION SECURITY TESTS PASSED
(exit 0)
$ cd console && npx tsx tests/events-extension.test.ts
events-extension.test.ts: ok
(exit 0)
```

## 4. Limits

`allowPrivate: true` still permits loopback and ordinary private ranges for
local test receivers; only metadata and link-local targets stay blocked. No
thresholds, tool counts, profiles, suites or version changed.
