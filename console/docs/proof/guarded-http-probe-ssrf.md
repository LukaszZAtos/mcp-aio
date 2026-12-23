# SSRF-guarded, DNS-pinned HTTP probe and HTTP contract verification — proof

Date: 2026-12-23. Repository: `mcp-aio`, branch `main`. Console version
unchanged (`0.1.75`); this fix adds no tools (397 tools in 53 groups on current
main).

## 1. Problem

`probeHttp` in `console/agent-env-mcp-server/src/tools/browser.ts` and
`runHttpContractVerification` in
`console/agent-env-mcp-server/src/tools/verification.ts` called
`assertSafeBrowserUrl` (a literal-host/lexical guard) and then used plain
`fetch()`. A hostname that looked public but resolved to loopback or a private
address was accepted, and redirects were checked only lexically on the next
loop; there was no DNS pinning or response size bound.

Example: `localtest.me` resolves in this environment to loopback, but
`assertSafeBrowserUrl('http://localtest.me/')` returns the URL (it is not a
literal private IP, `.local`, `.internal` or `localhost`). Before the fix the
plain `fetch()` would connect to the loopback address.

## 2. Fix

- `console/agent-env-mcp-server/src/lib/ssrf.ts`: add optional
  `discardBody?: boolean` to `fetchGuarded` and `requestPinned`. When set,
  `requestPinned` reads only the response status and headers, discards the
  stream and returns an empty body, so a status-only probe never buffers a
  page. Existing callers are unchanged.
- `console/agent-env-mcp-server/src/tools/browser.ts`: production
  `probeHttp()` (when `globalThis.fetch` is the platform fetch) now calls
  `fetchGuarded(target, { method: 'GET', headers, timeoutMs: 10_000,
  maxRedirects: 5, discardBody: true })`, returning the guarded final URL,
  status and content type. The existing stubable fetch loop remains for tests
  that replace `globalThis.fetch`.
- `console/agent-env-mcp-server/src/tools/verification.ts`: production
  `runHttpContractVerification()` uses `fetchGuarded` with the requested
  method/headers/body, `timeoutMs` capped at 20 s and `maxRedirects: 5`, so
  every redirect hop is validated and pinned; test fetch stubs still work.
- `console/agent-env-mcp-server/src/browser/engine.ts`: honor the existing
  test-only `ssrfLocalTestActive()` context in `isPrivateOrRestrictedHost` so
  local integration tests can reach loopback; production never enters this
  context (see `console/agent-env-mcp-server/src/lib/ssrf-test-hook.ts`).
- `console/tests/browser-probe.test.ts`: after the stubbed fetch block, starts
  a local HTTP server with `/redirect -> /ok` and calls `probeHttp` and
  `runHttpContractVerification` inside `runWithSsrfLocalTest`; asserts status
  200, final URL `/ok`, content type and contract body text.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/browser-probe.test.ts
PASS browser diagnostics: probe, redaction, vitals analysis, network pagination, aria snapshot, tool registration and artifact spill
(exit 0)
$ cd console && npx tsx tests/execution-security.test.ts
...
ALL EXECUTION SECURITY TESTS PASSED
(exit 0)
```

Production-path rejection of a hostname resolving to loopback (no test context):

```text
$ cd console && npx tsx -e "import { probeHttp } from './agent-env-mcp-server/src/tools/browser.ts'; (async()=>{ console.log(JSON.stringify(await probeHttp('http://localtest.me:9/'), null, 2)); })()"
{
  "status": null,
  "contentType": null,
  "finalUrl": null,
  "error": "SSRF_BLOCKED: host \"localtest.me\" resolves to the loopback address (127.0.0.1)."
}
```

## 4. Limits

The probe still rejects literal private targets in `assertSafeBrowserUrl`
before reaching the transport; the transport now additionally rejects private
DNS answers, revalidates every redirect and pins the validated address. No
thresholds, tool counts, profiles, suites or version changed.
