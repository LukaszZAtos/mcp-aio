# R245 / T33 — OAuth 2026-07-28 conformance proof

Date: 2026-12-19
Scope: MCP 2026-07-28 OAuth conformance tests, checklist and runbook notes.
Version stays `0.1.72`; tool/group/suite/profile/host counts and all auth
defaults are unchanged.

## What changed

- `console/tests/oauth-discovery.test.ts`: added `runOAuthConformanceSuite`
  (self-contained server, metadata server, DCR/CIMD and machine clients),
  covering:
  - **RFC 9207 `iss`**: metadata advertises
    `authorization_response_iss_parameter_supported: true`; success redirect
    and error redirects (`invalid_request`, `invalid_scope`, `invalid_target`,
    `unsupported_response_type`, `access_denied`) carry exactly one `iss`
    equal to `issuer` and preserve `state`; unverified `redirect_uri` and
    malformed `state` return `400` HTML with no `Location` and no `iss`;
    incoming `iss` query values are ignored; a registered redirect URI that
    already contains two foreign `iss` values is overwritten to one correct
    `iss` on both error and success redirects; login/consent HTML does not
    contain `iss`. The test-side client validator accepts a valid response and
    rejects wrong (`issuer_mismatch`), missing (`missing_iss`), mixed and
    duplicate (`multiple_iss`, even two identical values) `iss` on success and
    error responses.
  - **RFC 8707 resource/audience**:
    - authorization request: valid and missing (defaults to `<base>/mcp`)
      succeed; foreign and empty `resource` redirect `invalid_target`;
    - authorization_code: valid, missing at `/authorize`, and missing at
      `/token` succeed; foreign and empty at `/token` return
      `400 invalid_target` without consuming the code, then the same code
      redeems with the valid resource;
    - refresh_token: valid and missing succeed; foreign and empty return
      `400 invalid_target` without consuming the family; rotation preserves
      the resource binding;
    - client_credentials: valid and missing succeed; foreign and empty return
      `400 invalid_target`; a client record bound to another resource returns
      `400 invalid_target` even without a request resource;
    - ID-JAG/EMA: missing claim+request, valid claim+request, request-only and
      jwt-bearer form succeed; wrong/missing `aud` and foreign claim return
      `400 invalid_grant`; foreign/empty request resource returns
      `400 invalid_request`; the raw assertion at `/mcp` returns `401`.
  - **CIMD-first / DCR fallback**: discovery advertises
    `client_id_metadata_document_supported: true` and
    `registration_endpoint`; a CIMD metadata URL completes authorize, consent
    and token exchange without being stored in `oauth-clients.json`; a DCR
    client completes authorization with CIMD enabled; missing CIMD metadata
    returns `400 invalid_client` with no redirect; with
    `AGENT_ENV_OAUTH_CIMD_ENABLED=0` metadata advertises CIMD unsupported, the
    CIMD URL returns `400 invalid_client` with no redirect, and DCR still
    registers and authorizes a client.
- `console/docs/oauth-conformance.md`: new checklist table with positive and
  negative evidence for every row and the DCR deprecation position.
- `console/docs/transport-conformance.md`: added the OAuth conformance
  section linking to the new checklist.
- `console/docs/operator-runbook.md`: added the short R245 OAuth conformance
  subsection with the CIMD-first and DCR fallback description.
- `console/CHANGELOG.md`: added the R245 entry under `0.1.72`.

No production source file changed.

## Bug found?

**No production bug found.** All new positive and negative tests passed
against the current implementation on the first run. The only limitation
recorded explicitly is architectural: this repository has no OAuth client
callback that consumes an authorization response, so RFC 9207 client-side
validation is covered by the test-side validator matrix; the server-side
emission and error behavior is tested end to end. CIMD failed lookups fail
closed with `invalid_client` and do not silently create DCR clients, which is
the documented intended behavior.

## Gates

- Focused OAuth test:
  `cd console && ./node_modules/.bin/tsx tests/oauth-discovery.test.ts` —
  exit 0, including
  `PASS OAuth 2026-07-28 conformance: RFC 9207 iss matrix, RFC 8707 audience on all token paths, CIMD-first and DCR fallback`.
- Full console test suite: `cd console && npm test` — exit 0; log contains
  `PASS OAuth 2026-07-28 conformance: RFC 9207 iss matrix, RFC 8707 audience on all token paths, CIMD-first and DCR fallback`.
- Docs verification: `cd agent-env-mcp-server && npm run verify:docs` — exit 0,
  29 files, 171 relative and repository links, 59 with an anchor, 26 numbers
  matched, 88 documented tools for 88 registered, console 391 tools in 52
  groups, 88 suites, version claims unaffected.
- Security scan: `cd console && npm run security:scan` — exit 0,
  `high=0 medium=80 files=315 packages=394 poisoningTools=382 poisoningSkills=6`
  `poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match`.
- Console lint: `cd console && npm run lint` (`tsc --noEmit`) — exit 0.
- Console build: `cd console && npm run build` — exit 0; Vite client build
  completed and `dist-server/` was written.

## Gate results

All gates passed: focused OAuth test exit 0, full console `npm test` exit 0,
`verify:docs` exit 0, `security:scan` exit 0 with high=0 and surface pins
matching, console `lint` exit 0 and console `build` exit 0. No gate was skipped.
