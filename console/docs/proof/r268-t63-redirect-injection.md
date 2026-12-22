# R268 / T63 — Redirect URI and consent-page injection audit (Sylius lesson)

Date: 2026-12-19. Base: `main` at `ba86cee6` after `git pull --rebase origin main`.
Version stays 0.1.72 with 388 tools in 52 groups, 88 test suites, 7 profiles and
20 hosts. No default authorization setting, endpoint, tool, profile, threshold
or version changed.

## Scope

Negative tests for the Sylius lesson (2026-12-17: stored `javascript:` redirect
URI through open DCR) and for HTML-breaking text on the OAuth login, consent
and error pages. Code changed only after a test found a real bug.

## Bug found by the tests and fixed

`validRedirectUri` in `console/src/server/oauth.ts` (DCR) and
`validCimdRedirectUri` in `console/src/server/oauth-cimd.ts` (CIMD) rejected
only whitespace and `*`. The WHATWG URL parser accepts `\"`, `'`, `\\`, `<`, `>`
and raw control characters (NUL, BEL, DEL), and both functions returned the raw
trimmed string. A client could register or publish a redirect URI with those
characters; the raw value was stored, shown on the consent page (escaped by
`escapeHtml`) and later used to build the redirect.

Fix in both validators (identical rule): reject `[\s*"'\\<>\u0000-\u001f\u007f]`.
No valid RFC 3986 HTTP(S) redirect URI contains these characters. The DCR
`invalid_redirect_uri` description now says `without wildcards, fragments or
unsafe characters`.

## Tests added (`runInjectionAuditSuite` in `console/tests/oauth-discovery.test.ts`)

Redirect URI matrix, run on DCR (`registerClient`) and CIMD (`fetchCimdClient`):

| Case | DCR | CIMD |
| --- | --- | --- |
| `javascript:alert(1)`, `JaVaScRiPt:alert(1)` | 400 `invalid_redirect_uri` | 400 `invalid_client` |
| `data:text/html,<script>alert(1)</script>` | 400 `invalid_redirect_uri` | 400 `invalid_client` |
| `vbscript:msgbox(1)` | 400 `invalid_redirect_uri` | 400 `invalid_client` |
| NUL, BEL, DEL, CR, LF, TAB control characters | 400 `invalid_redirect_uri` | 400 `invalid_client` |
| double quote, single quote, backslash, angle brackets | 400 `invalid_redirect_uri` | 400 `invalid_client` |
| userinfo (`user:pass@`, `user@`) | 400 `invalid_redirect_uri` | 400 `invalid_client` |

CIMD authorize with `redirect_uri=javascript:alert(1)` returns 400
`invalid_client`, no `Location` header and no fetch detail.

Valid redirect URIs are unchanged: DCR accepts `https://client.example/cb`,
`http://127.0.0.1:8080/cb`, `http://localhost/cb?x=1`,
`https://client.example/cb%22x` and `https://[::1]:9000/cb` (201); CIMD accepts
`https://cimd.example/callback` and `http://127.0.0.1:7777/cb?x=1`.

HTML escaping on login, consent and error pages:

- DCR `client_name` `</strong><script>alert('dcr')</script>`: stored, then
  login and consent pages contain only
  `&lt;/strong&gt;&lt;script&gt;alert(&#39;dcr&#39;)&lt;/script&gt;`, no raw
  `<script` or `<img`.
- CIMD `client_name` `"><img src=x onerror="alert(1)"><script>alert(2)</script>`:
  same check on CIMD login and consent pages; escaped
  `&lt;img src=x onerror=&quot;alert(1)&quot;&gt;`, no raw `<script` or `<img`.
- Operator label `<img src=x onerror=alert(1)>` is escaped on the consent page.
- Scope text (`<script>`, attribute break, quote/backslash) redirects with
  `error=invalid_scope` and the fixed `Supported scopes are: mcp:call mcp:write admin.`
  description; the rejected scope is not echoed and the `Location` header is
  percent-encoded.
- Error pages for bad `state`, unregistered `javascript:` `redirect_uri` and
  unknown HTML `client_id` return 400, no `Location`, no raw script tag and no
  reflected value.

## Documents

- `console/docs/oauth-conformance.md`: new section "Redirect URI and consent-page
  injection audit (R268 / T63)" with the matrix, bug and fix, valid URIs and
  escaping evidence. R245 checklist stays at 11 rows.
- `console/CHANGELOG.md`: R268 entry under `0.1.72`.
- This proof.

## Gates (run after the fixes)

- `cd console && ./node_modules/.bin/tsx tests/oauth-discovery.test.ts`: exit 0,
  including `PASS OAuth injection audit: redirect schemes/chars rejected on DCR
  and CIMD, client_name/scope/error HTML escaped`. First run before the fix
  failed at `DCR must reject redirect URI with NUL control character`
  (`201 !== 400`); after the regex fix the test passed.
- `cd console && npm run lint`: exit 0 (`tsc --noEmit`).
- `cd console && npm test`: exit 0 (full 88-suite chain; log line 1098 has the
  new `PASS OAuth injection audit` line).
- `cd agent-env-mcp-server && npm run verify:docs`: exit 0 (all links, anchors
  and numbers match; 382/52/88/7/20, 0.1.72).
- `npm run check:facts`: exit 0 (`facts match: 0.1.72 with 388 tools in 52
  groups, 88 test suites, 7 client profiles`).
- `cd console && npm run security:scan`: exit 0
  (`high=0 medium=82 files=316 packages=391 poisoningTools=382 poisoningSkills=6
  poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
  surfaceManifest=match report=docs/proof-security/dependency-scan.md`); fresh
  `console/docs/proof-security/dependency-scan.md` generated and unchanged.
