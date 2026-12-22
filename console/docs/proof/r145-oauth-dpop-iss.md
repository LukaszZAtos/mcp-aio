# R145 — DPoP for every OAuth grant and RFC 9207 `iss`

Date: 2026-12-17. Scope: `console/src/server/oauth.ts`, `console/server.ts`,
the existing `console/tests/oauth-discovery.test.ts` suite and docs. No new
tool (390 tools in 52 groups, 88 suites unchanged), version stays 0.1.72, no
npm publish, tag, force push or nightly change.

## Change

One shared DPoP path in `oauth.ts` now covers every token grant:

- `authorization_code`, `refresh_token`, `client_credentials` and ID-JAG
  validate the `DPoP` proof header (`typ: dpop+jwt`, ES256/RS256/PS256/EdDSA,
  `htm`, `htu` without query/fragment, `iat`, single-use `jti` in the shared
  `oauth-state.json` `dpopReplay` cache) and return `token_type: "DPoP"` with
  `dpopJkt` stored on the `TokenStore` record and on the refresh record.
- Without a proof all grants keep Bearer behavior when
  `AGENT_ENV_OAUTH_DPOP_ENABLED=0` or `AGENT_ENV_OAUTH_DPOP_REQUIRED=0`.
  With `REQUIRED=1`, a missing proof is 400 `invalid_dpop_proof` on every grant.
- A refresh record bound to `jkt` keeps the binding on rotation and rejects a
  missing proof, a different key or a replayed `jti` with
  `invalid_dpop_proof`; the active refresh token is not consumed by those
  rejections. The replay key is `sha256(jkt + "\n" + jti)`, so a `jti` used on
  one replica is rejected on the other.
- A bound non-admin access token on `/mcp` and the console API without a
  `DPoP` header or `ath` gets 401 `WWW-Authenticate: DPoP` with
  `invalid_dpop_proof`; a foreign key keeps `invalid_token`. Token endpoints
  never include `cnf` in the response, and trace/state contain no raw access
  token, refresh token, proof, JWK, secret or client assertion.

RFC 9207:

- `authorizationServerMetadata` includes
  `authorization_response_iss_parameter_supported: true`.
- `redirectWith` sets `iss` equal to the issuer (`stripTrailingSlash(base)`)
  on success (`code`+`state`), `access_denied` and OAuth error redirects
  (`invalid_request`, `invalid_scope`, `invalid_target`,
  `unsupported_response_type`). `decideConsent` now receives `baseUrl` from
  `server.ts` so the value is identical behind a reverse proxy.
- An unknown or mismatched `redirect_uri` still returns the HTML error page
  (400, no `Location`, no `iss`); `iss` is not placed in HTML or logs.

## Local checks

```text
$ cd console && npx tsc --noEmit -p tsconfig.json
tsc: 0

$ cd console && npm run lint
lint: 0

$ cd console && npm run build
build: 0 (vite client bundle + dist-server/server.mjs and stdio.mjs)

$ cd console && npm run i18n:gate
i18n hardcoded gate: OK (103 UI files + server files, 96 allowlisted texts, 2 allowlisted paths)

$ cd console && npm test
exit 0

$ cd console && npx tsx tests/oauth-discovery.test.ts
PASS OAuth CIMD: metadata validation, SSRF/redirect/size/timeout guards, full flow, DCR compatibility, kill switch
PASS OAuth flow: discovery, registration cap, PKCE, consent, token, scope limits, code reuse, revocation, 401 challenge and rate limits
PASS OAuth token lifecycle: access TTL, opt-in refresh rotation/replay, client/resource/scope binding, RFC 7009 revoke, console logout, two replicas
PASS OAuth client_credentials: opt-in flag, basic/post/private_key_jwt, scopes, resource, TTL, revoke, two replicas, no secret leak
PASS OAuth persistence: process restart, two replicas, single-use race, TTL cleanup, state caps and size limit
exit 0

$ cd console && npx tsx tests/site-start-data.test.ts
site start data tests passed: R141 zero-config block with 3 documented command blocks in 6 languages plus 4 host cards, 6 blocks matching docs, Hermes Agent YAML + CLI in 6 languages, OAuth/CIMD docs map + 8 env rows in 6 languages, R114 denials + OOB card and R129 transport/DPoP card in #security with 16 denial codes, 5 transport codes and 6 DPoP env rows in 6 languages, copy and keyboard checks
exit 0
```

The extended `oauth-discovery.test.ts` suite covers DPoP for all three grants
(with client secret and `private_key_jwt`), bad proof/wrong `htu`, missing
`ath`, refresh key-change rejection and rotation, replay `jti` across grants
and two replicas sharing `oauth-state.json`, no raw token/proof in trace or
state, metadata `iss`, success/`access_denied`/error redirects with `iss`, no
`iss` for a bad redirect URI, and proxy issuer consistency with
`X-Forwarded-Proto`/`X-Forwarded-Host`.

Documentation and facts gates:

```text
$ node agent-env-mcp-server/scripts/verify-docs.mjs
exit 0 (29 files, 170 links, 390 tools in 52 groups, 88 suites)

$ MCP_AIO_DIR=. node scripts/check-facts.mjs
facts match: 0.1.72 with 390 tools in 52 groups, 88 test suites, 7 client profiles (local checkout)

$ cd console && npm run security:scan
security:scan high=0 medium=73 files=281 packages=393 report=docs/proof-security/dependency-scan.md
```

After rebasing onto the parallel R144/R146 changes, the refreshed
`console/docs/proof-security/dependency-scan.md` changes only the source line
count (153541 to 153543); findings stay high=0. The focused OAuth and site
start data suites, lint, docs and facts gates were re-run after that rebase.

CI results for the R145 commit are recorded in the repository run.
