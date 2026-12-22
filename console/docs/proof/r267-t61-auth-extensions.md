# R267 / T61 — auth extension evidence proof (DPoP, WIF, EMA)

Date: 2026-12-19
Base commit: `ba86cee6` (`main` after `git pull --rebase origin main`; R265 research is the latest content commit)
Suite: `@modelcontextprotocol/conformance@0.2.0`, package gitHead `42652fa94e5797dab97380c765564ecb2d4ccbbe`
Console: version 0.1.72, started locally by `console/scripts/auth-extension-evidence.mts` on `127.0.0.1:4331` with a temporary `AGENT_ENV_HOME`, `NODE_ENV=production`, default DCR and auth settings
Helper: `console/scripts/auth-extension-evidence.mts` (new, optional; R264 helper `console/scripts/mcp-conformance-audit.mts` was not touched and does not exist on `main` at this base, `console/p3/` was not touched)

## Commands run

From `console/`:

```sh
./node_modules/.bin/tsx scripts/auth-extension-evidence.mts \
  --scenario dpop --spec-version draft --dpop 0 \
  --output-dir /tmp/r267-auth-dpop-off
./node_modules/.bin/tsx scripts/auth-extension-evidence.mts \
  --scenario dpop --spec-version draft --dpop 1 \
  --output-dir /tmp/r267-auth-dpop-on
npx --yes @modelcontextprotocol/conformance@0.2.0 list --authorization --spec-version draft
npx --yes @modelcontextprotocol/conformance@0.2.0 list --client
npx --yes @modelcontextprotocol/conformance@0.2.0 authorization \
  --url http://127.0.0.1:9 --scenario auth/wif-jwt-bearer
npx --yes @modelcontextprotocol/conformance@0.2.0 authorization \
  --url http://127.0.0.1:9 --scenario auth/enterprise-managed-authorization
```

## Suite inventory (0.2.0)

`list --authorization --spec-version draft` returns exactly:

- `authorization-server-metadata-endpoint [2025-03-26,2025-06-18,2025-11-25,2026-07-28,draft]`
- `authorization-code-grant [2025-03-26,2025-06-18,2025-11-25,2026-07-28,draft]`
- `dpop [draft]`

`list --client` lists the extension scenarios as client scenarios:
`auth/client-credentials-jwt [extension]`, `auth/client-credentials-basic [extension]`,
`auth/enterprise-managed-authorization [extension]`, `auth/dpop [extension]`,
`auth/dpop-nonce [extension]`, `auth/wif-jwt-bearer [extension]`.

`authorization --scenario auth/wif-jwt-bearer` and
`authorization --scenario auth/enterprise-managed-authorization` both fail
scenario validation with exit 1:

```
Validation error:
  scenario: Unknown scenario 'auth/wif-jwt-bearer'

Available authorization server scenarios:
  - authorization-server-metadata-endpoint
  - authorization-code-grant
  - dpop
```

## Results

| Scenario | Configuration | Pass | Fail | Skip | Details |
| --- | --- | ---: | ---: | ---: | --- |
| `dpop` (authorization server, draft) | DPoP off (default) | 0 | 0 | 3 | All three checks SKIPPED: `Authorization server does not advertise dpop_signing_alg_values_supported (not a DPoP authorization server)`; scenario exit 0 |
| `dpop` (authorization server, draft) | `AGENT_ENV_OAUTH_DPOP_ENABLED=1` | 2 | 0 | 1 | `sep-1932-as-metadata-alg-values` SUCCESS, `sep-1932-as-no-none-alg` SUCCESS (`[\"ES256\",\"RS256\",\"PS256\",\"EdDSA\"]`); `sep-1932-as-token-binding` SKIPPED: `Issued access token is opaque (not a JWT); its cnf.jkt binding cannot be verified off the wire` (`tokenType: \"DPoP\"`); scenario exit 0 |
| `auth/dpop` | client scenario | 0 | 0 | 1 | Not applicable: client scenario, console is not an MCP client |
| `auth/dpop-nonce` | client scenario | 0 | 0 | 1 | Not applicable: client scenario; server has no DPoP nonce flow |
| `auth/wif-jwt-bearer` | client scenario | 0 | 0 | 1 | Not applicable: client scenario; WIF not implemented (D19), `Unknown scenario` under `authorization` |
| `auth/enterprise-managed-authorization` | client scenario | 0 | 0 | 1 | Not applicable: client scenario; EMA/ID-JAG covered by checklist row 9 and local suites |

In the enabled run the scenario printed a login-gated authorization URL
(`http://127.0.0.1:4331/authorize?...redirect_uri=http%3A%2F%2F127.0.0.1%3A3000%2Fcallback...`);
the helper completed `/oauth/login` with `decision=approve` and the callback
over HTTP. No browser was used.

Raw artifacts (temporary, not committed):
`/tmp/r267-auth-dpop-off/dpop/authorization-server-dpop-*/checks.json` and
`/tmp/r267-auth-dpop-on/dpop/authorization-server-dpop-*/checks.json`.

## Local test evidence added

`runAuthExtensionSuite` in the existing `console/tests/oauth-discovery.test.ts`
(same file, suite count stays 88), run before `runLifecycleSuite`:

- default environment: no `dpop_signing_alg_values_supported`, no grant profile,
  `grant_types_supported` stays `["authorization_code"]`, WIF jwt-bearer is
  `unsupported_grant_type`;
- `AGENT_ENV_OAUTH_DPOP_ENABLED=1`: metadata lists the four asymmetric
  algorithms and no other grant is enabled; a token request without a proof
  returns `token_type: Bearer`; a malformed `DPoP` header returns
  `400 invalid_dpop_proof` and issues no token;
- `AGENT_ENV_OAUTH_IDJAG_ENABLED=1` with a trusted issuer: metadata has only
  ID-JAG grant types/profile and no `workload`, `wif` or `token-type:jwt`;
  WIF-shaped `subject_token_type`, unknown/missing `subject_token_type`,
  unknown `requested_token_type`, unknown-issuer WIF `jwt-bearer` assertion,
  malformed/missing assertion and unknown `grant_type` all return HTTP 400 with
  `invalid_request`, `invalid_grant` or `unsupported_grant_type`, carry no
  token, and leave the token count unchanged (no silent fallback).

No production bug was found; no server code changed. Default auth, DPoP opt-in
and DCR are unchanged; WIF is not implemented and not advertised (D19); D20
(DPoP default) stays open. Suite count stays 88; no new tool.

## Documents updated

- `console/docs/oauth-conformance.md`: new dated section "Auth extensions
  evidence: DPoP, WIF and EMA (R267 / T61, 2026-12-19)" with every scenario
  pass/fail/skip and reason, OpenID interop citation (CIMD 14/17 gateways vs
  OAuth 16, EMA 11; results 2026-12-08, analysis 2026-12-14) and explicit limits.
- `console/CHANGELOG.md`: R267 entry under `0.1.72`.
- This proof file.

## Gates

- `npx tsx tests/oauth-discovery.test.ts`: exit 0; all suites passed, including
  the new `PASS OAuth auth extensions: DPoP stays opt-in and WIF/unknown
  assertions are rejected without fallback`.
- `npm run lint`: exit 0 (`tsc --noEmit`).
- `npm test`: all 60 commands passed when run in three chunks (0-14, 15-39,
  40-59) plus a standalone rerun of `tsx tests/self-improvement.test.ts`
  (exit 0; the first parallel run hit the local 120 s chunk timeout, not a
  test failure). Final line: `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`.
- `cd agent-env-mcp-server && npm run verify:docs`: exit 0 (29 files, 171
  links, 385 tools in 52 groups, 88 suites).
- `node scripts/check-facts.mjs` from the repo root: exit 0 (`facts match:
  0.1.72 with 385 tools in 52 groups, 88 test suites, 7 client profiles`).
- `npm run security:scan` in `console`: exit 0 (`high=0 medium=84 files=317
  packages=391 surfacePin=match surfaceManifest=match`).
  `console/docs/proof-security/dependency-scan.md` was refreshed and is part
  of the commit; the scan now lists the new helper under
  `child-process-use` and `plain-http-url` (loopback only, reviewed).
