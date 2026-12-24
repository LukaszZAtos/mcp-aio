# Browser hostname DNS resolution SSRF guard — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `603b70d7`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

`assertSafeBrowserUrl` in `console/agent-env-mcp-server/src/browser/engine.ts`
checked only literal hostname/IP syntax. A public-looking name resolving to
loopback passed, e.g.:

```text
$ getent hosts localtest.me
::1 localtest.me
$ npx tsx -e "import { assertSafeBrowserUrl } from './agent-env-mcp-server/src/browser/engine.ts'; console.log(assertSafeBrowserUrl('http://localtest.me/'))"
ALLOWED http://localtest.me/
```

`probeHttp` was already routed through `fetchGuarded` (pinned DNS), but
`renderPage`, `captureScreenshot`, CDP `startSession`/`navigate`, the
`browser_open` / `browser_screenshot` tool paths, and browser/HTTP verification
used the literal-only guard and could launch Chromium at a loopback, private,
link-local or metadata address. The IPv4-compatible IPv6 form (`::7f00:1`)
also bypassed the sync guard before the shared SSRF parser fix.

## 2. Fix

- `console/agent-env-mcp-server/src/browser/engine.ts`: added async `assertSafeBrowserUrlResolved(raw, {
  allowLoopback?, resolveHost? })`. It first runs the existing syntactic
  guard, then resolves non-IP hostnames (default `dns.lookup({ all: true,
  verbatim: true })`; tests inject `resolveHost`) and rejects any address
  where `isLoopbackIp` or `isPrivateOrReservedIp` is true. `allowLoopback`
  permits loopback answers only when explicitly set; `ssrfLocalTestActive()`
  keeps the local test hook.
- Wired the resolved guard into `renderPage`, `captureScreenshot`,
  `console/agent-env-mcp-server/src/browser/cdp.ts` `startSession` and `navigate`, `console/agent-env-mcp-server/src/tools/browser.ts` (`probeHttp`,
  redirect loop, `browser_open`, `browser_screenshot`) and
  `console/agent-env-mcp-server/src/tools/verification.ts` (`runHttpContractVerification`, browser E2E and
  accessibility audits).
- `console/tests/execution-security.test.ts`: new
  `testBrowserUrlResolvedSsrf` uses an injected resolver: `public.example`
  (`93.184.216.34`) is allowed; `localtest.example` (`::1`),
  `compat.example` (`::7f00:1`) and `private.example` (`10.0.0.5`) are
  rejected.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/execution-security.test.ts
PASS browser resolved-URL SSRF guard: public host allowed, loopback/private/IPv4-compatible DNS answers refused
ALL EXECUTION SECURITY TESTS PASSED
(exit 0)
$ cd console && npx tsx tests/browser-probe.test.ts
PASS browser diagnostics: probe, redaction, vitals analysis, network pagination, aria snapshot, tool registration and artifact spill
(exit 0)
$ cd console && npx tsx tests/capability-gaps.test.ts
PASS capability gaps: ... R276 symlink and TOCTOU containment
(exit 0)
```

## 4. Limits

The resolved guard covers the navigation target and verification entry
points; in-page subresource fetches and redirects performed inside Chromium
are still subject to Chromium's own network policy and are not intercepted by
this guard. No thresholds, tool counts, profiles, suites or version changed.
