# Cross-origin redirect header allowlist — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `1e7c9c10`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

Commit `2dc9473e` stopped forwarding a fixed denylist of five credential
headers (`authorization`, `proxy-authorization`, `cookie`, `private-token`,
`x-access-token`) across a cross-origin redirect in
`console/agent-env-mcp-server/src/lib/ssrf.ts`. Generic callers of
`fetchGuarded` accept arbitrary caller-supplied headers: `http_request`
(`console/agent-env-mcp-server/src/tools/http.ts`), HTTP contract verification (`console/agent-env-mcp-server/src/tools/verification.ts`),
`probeHttp`, federation upstream auth (which already uses `X-API-Key` as a
supported header name) and private repo fetches. Any credential sent under
another header name, for example `X-Api-Key`, `X-Auth-Token` or
`X-Goog-Api-Key`, was still forwarded to the redirect target:

```text
first hop headers: Authorization, X-Api-Key, X-Auth-Token, Accept, User-Agent, Content-Type
cross-origin redirect -> headers: Accept, User-Agent, Content-Type, X-Api-Key...
```

The denylist is unmaintainable because custom header names are unbounded.

## 2. Fix

`console/agent-env-mcp-server/src/lib/ssrf.ts` replaces the denylist with an
allowlist of representation/negotiation headers for hops whose `URL.origin`
differs from the current origin:

- kept: `accept`, `accept-encoding`, `accept-language`, `cache-control`,
  `content-type`, `if-match`, `if-modified-since`, `if-none-match`,
  `if-range`, `if-unmodified-since`, `pragma`, `range`, `user-agent`;
- dropped: every other caller header, including `authorization`,
  `proxy-authorization`, `cookie`, `private-token`, `x-access-token`,
  `x-api-key`, `x-auth-token` and arbitrary custom names.

Same-origin redirects keep the original headers unchanged. The final URL must
still be `https:` where the caller enforces it (`fetchPrivateRepoSkillText`).

Regression in `console/tests/execution-security.test.ts`
(`testGuardedCrossOriginRedirectHeaders`) uses a mocked pinned transport:
first hop is `https://public.example/start`, responds 302 with
`Location: https://other-origin.example/next`, and the transport records both
hop headers. It asserts the first hop carries `Authorization`, `X-Api-Key` and
`X-Auth-Token`, while the second hop has none of them and still carries
`Accept`, `User-Agent` and `Content-Type`.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/execution-security.test.ts
...
PASS guarded cross-origin redirect headers: allowlisted headers kept, arbitrary credential headers dropped
ALL EXECUTION SECURITY TESTS PASSED
(exit 0)
$ cd console && npx tsx tests/private-repo-auth.test.ts
PASS private-repo-auth tests (URL creds/query/scheme/SSRF block, vault-only Bearer/PRIVATE-TOKEN/Basic, error scrubbing)
(exit 0)
```

## 4. Limits

The allowlist covers standard HTTP negotiation/conditional headers; custom
non-credential headers (for example request IDs) are also dropped on
cross-origin redirects by design. Same-origin redirects are unchanged. No
thresholds, tool counts, profiles, suites or version changed.
