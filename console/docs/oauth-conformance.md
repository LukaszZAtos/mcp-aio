# OAuth conformance checklist: MCP 2026-07-28 era (R245 / T33)

Executable evidence for the OAuth 2.1 authorization server in
`console/src/server/oauth.ts` against the MCP **2026-07-28** guidance: RFC 9207
`iss` on authorization responses, RFC 8707 resource indicators on every token
path, CIMD-first client registration and RFC 7591 DCR as the compatibility
fallback.

The executable checklist is `console/tests/oauth-discovery.test.ts` (part of
`npm test` in `console/`). The R245 section `runOAuthConformanceSuite` runs
last, after the existing flow, CIMD, ID-JAG, DPoP, lifecycle and
client_credentials suites. Run it alone from `console/`:

```sh
./node_modules/.bin/tsx tests/oauth-discovery.test.ts
```

No default authorization behaviour changed in this round: CIMD and DCR stay on,
refresh/client_credentials/ID-JAG stay opt-in, DPoP stays opt-in, no endpoint or
tool was added, and no version or threshold changed. The tests found **no
production bug** in the server; only tests and documentation changed.

## Checklist

Every row has at least one positive and one negative test. "RFC 9207 validator"
in the table is the test-side client check in
`runOAuthConformanceSuite`: it parses the authorization response URL and
requires exactly one `iss` equal to the issuer from metadata. This repository
has no OAuth client callback that consumes an authorization response, so
client-side validation is proven by that matrix rather than by a production
client; clients must apply the same rule when the AS advertises
`authorization_response_iss_parameter_supported`.

| # | Requirement | Status | Positive test | Negative test | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 | RFC 9207 metadata: AS advertises `authorization_response_iss_parameter_supported: true`; `issuer` equals the public base (including behind a trusted reverse proxy) | **Pass** | `issMeta.issuer === base` and `authorization_response_iss_parameter_supported === true` in the conformance suite; proxied metadata in the R145 section | Proxied and plain issuer must match; a wrong expected issuer fails validation (`issuer_mismatch`); `iss` is absent from login/consent HTML and error pages | `runOAuthConformanceSuite`; R145 section in `oauth-discovery.test.ts` |
| 2 | RFC 9207 success response: verified redirect carries `code`, `state` and exactly one `iss` equal to the issuer (no trailing slash) | **Pass** | Approval redirect has one `iss === base`; validator returns `ok` | Validator rejects a synthetic success response with wrong, missing, duplicate or mixed `iss`; incoming `iss` query values are ignored and not reflected | `runOAuthConformanceSuite` |
| 3 | RFC 9207 error responses: verified redirects for `invalid_request`, `invalid_scope`, `invalid_target`, `unsupported_response_type` and operator `access_denied` carry exactly one `iss` and preserve `state` | **Pass** | All five error redirects have one `iss === base`, their error code and `state`; validator accepts them | Validator rejects an error response with a different issuer; unverified `redirect_uri` and malformed `state` return a `400` HTML page with no `Location` header and no `iss`; validator rejects missing/duplicate/mixed `iss` on synthetic error responses | `runOAuthConformanceSuite`; R145 section |
| 4 | RFC 9207 mix-up hardening: client-supplied or pre-existing `iss` must not override or duplicate the server value | **Pass** | Redirect URI registered with two foreign `iss` values is overwritten to one `iss === base` on error and success redirects; request with appended foreign `iss` still emits one `iss` | Duplicate datacenter values are rejected by the validator (`multiple_iss`), including two identical matching values | `runOAuthConformanceSuite` |
| 5 | RFC 8707 authorization request: valid resource accepted; foreign or empty resource rejected; missing resource defaults to `<base>/mcp` | **Pass** | Valid `resource=<base>/mcp` and omitted `resource` both issue a code; code exchange succeeds with the defaulted resource | Foreign and empty `resource` redirect with `error=invalid_target` | `runOAuthConformanceSuite`; R228/T13 cases in `oauth-discovery.test.ts` |
| 6 | RFC 8707 authorization_code exchange: valid resource accepted; foreign/empty rejected as `invalid_target` without consuming the code; missing resource uses the code-bound resource | **Pass** | Exchange with valid resource, with no resource after authorization with a resource, and with a resource after authorization without one all return `200` and an access token | Foreign and empty `resource` return `400 invalid_target`; the same code still redeems with the correct resource afterwards | `runOAuthConformanceSuite`; R228/T13 cases |
| 7 | RFC 8707 refresh_token: valid resource accepted; foreign/empty rejected as `invalid_target`; missing resource uses the bound resource; rotation keeps the binding | **Pass** | Valid resource and missing resource both rotate and return a new refresh token; rotated token keeps working with the valid resource | Foreign and empty `resource` return `400 invalid_target` without consuming the refresh family; rotation cannot change the resource | `runOAuthConformanceSuite`; lifecycle suite |
| 8 | RFC 8707 client_credentials: valid or missing resource accepted for `<base>/mcp`; foreign/empty rejected; a client record bound to another resource rejected | **Pass** | Valid and missing `resource` return `200` with an `aenv_` token; existing private_key_jwt `aud`/`iss` checks stay covered | Foreign and empty `resource` return `400 invalid_target`; a client record with `resource=https://other.example/mcp` returns `400 invalid_target` even without a request resource | `runOAuthConformanceSuite`; client_credentials suite (audience/assertion tests) |
| 9 | RFC 8707 ID-JAG/EMA: assertion `aud` must equal the configured audience; optional claim and request `resource` must equal `<base>/mcp`; missing claim/request defaults; assertion never works as a bearer token | **Pass** | Token-exchange with missing resource, valid claim+request, request-only resource and jwt-bearer form all return `200` | Wrong/missing `aud` and foreign resource claim return `400 invalid_grant`; foreign or empty request resource returns `400 invalid_request`; unwrapped ID-JAG token at `/mcp` returns `401` | `runOAuthConformanceSuite`; ID-JAG suite |
| 10 | CIMD-first: metadata advertises `client_id_metadata_document_supported: true`; a metadata-document URL completes the authorization code flow without DCR storage; invalid/missing metadata fails closed | **Pass** | CIMD client metadata URL completes authorize, consent and token exchange; the client is not written to `oauth-clients.json` | Missing metadata returns `400 invalid_client`, no redirect, `Cache-Control: no-store`; kill switch off returns `400 invalid_client` and metadata advertises `false`; loopback/metadata validation cases in the CIMD suite | `runOAuthConformanceSuite`; CIMD suite (validation, SSRF, cache, redirect) |
| 11 | DCR compatibility fallback: RFC 7591 `registration_endpoint` stays advertised with CIMD on and off, and DCR clients complete the code flow; MCP 2026-07-28 deprecates DCR in favour of CIMD | **Pass** | DCR registration returns `201` and its client completes authorization with CIMD enabled and again while CIMD is disabled | Registration rejects bad redirect URIs, unsupported grant/response/auth methods and over-limit clients in the main flow; a failed CIMD lookup does not silently become a DCR client (the client must use DCR and its issued `client_id`) | `runOAuthConformanceSuite`; main flow registration tests |
## CIMD draft-03 scope and limits (R260)

R260 closes the two draft-03 implementation gaps recorded in the 2027-03-30
watchlist: a document with both `jwks` and `jwks_uri` is now rejected, and the
same credential, key-material and shape restrictions are enforced on a
`software_statement` carried as a property of the CIMD document. The R245
checklist above keeps its 11 rows; the new coverage is recorded here and in
the existing CIMD suite in `console/tests/oauth-discovery.test.ts` (the suite
count stays 88).

- **Document key forms and secrets (Pass).** Metadata with both `jwks` and
  `jwks_uri` fails with `400 invalid_client` and a readable `metadata must not
  contain both jwks and jwks_uri` error, for both `private_key_jwt` and
  default-`none` documents. `client_secret`, `client_secret_expires_at`,
  `client_secret_basic`/`client_secret_post`, `oct` keys and private JWK
  material (`d`) are rejected. Positive cases: public `private_key_jwt`
  metadata with inline `jwks` and metadata with `jwks_uri` both work.
- **`software_statement` structure and claims (Pass).** A document property
  `software_statement` must be a signed compact JWS (three non-empty base64url
  parts, JSON object header with a non-`none` algorithm, JSON object payload),
  must contain `iss`, and if it contains `client_id` it must match the CIMD
  URL. Present optional `client_name`, `redirect_uris`, `grant_types` and
  `response_types` fields receive the same shape and safety checks as the
  document. Valid signed statements pass on a public (`none`) document and on
  a `private_key_jwt` document; a statement may carry public inline `jwks` or
  shape-checked `jwks_uri`, and array-only
  `token_endpoint_auth_methods_supported` works. `software_statement` is absent
  from the returned client shape.
- **`software_statement` restrictions (Pass).** Shared-secret or inconsistent
  auth methods, auth methods that conflict with the document method,
  `client_secret`, `client_secret_expires_at`, both `jwks` and `jwks_uri`,
  private JWK material and `oct` keys are rejected with `400 invalid_client`
  and a message naming `software_statement`. Malformed JWT, bad header/base64url,
  malformed payload JSON, `alg: none`, missing `iss`, mismatched `client_id`
  and bad optional fields are covered by the same negative matrix.
- **Error messages** name the rejected field (for example `metadata must not
  contain both jwks and jwks_uri` or `metadata software_statement ...`).
  Private JWK material is now rejected instead of silently stripped, and
  presence of `client_secret` or `client_secret_expires_at` is rejected even
  when the value is empty.

What remains deliberately limited and is **not** claimed as full draft-03
assurance:

- **No software statement signature or issuer trust verification.** No trust
  anchor, issuer allowlist or JWS verification key is configured for
  `software_statement`, so the parser validates compact JWS structure, a
  non-`none` algorithm, payload shape and claim restrictions, but does not
  prove who signed it. A statement is therefore untrusted input and never
  overrides the resolved document metadata or the token endpoint auth method;
  it is not returned in the client shape and is not used for authentication.
- **`jwks_uri` inside a software statement is shape-checked only.** It must be
  a non-empty string of at most 2048 characters and cannot coexist with `jwks`,
  but the server does not fetch it because the statement is unverified; only
  the document's own `jwks_uri` is fetched through the existing SSRF guard. This
  avoids adding a second network fetch from untrusted claims.
- **`software_statement` is read from the CIMD document property only.** The
  authorization request parameter with the same name is not consumed. If the
  statement carries an optional metadata field (for example `client_name`,
  `redirect_uris`, `grant_types` or `response_types`), the same shape checks as
  the document apply; fields that are absent from the statement are not
  required to be repeated because RFC 7591 software statements may carry a
  subset of client metadata. The statement must contain `iss` and, when it
  contains `client_id`, it must match the CIMD URL by simple string comparison.
- **No default authorization change.** CIMD and DCR remain enabled, auth method
  selection follows the document (or defaults to `none` when neither auth
  property is present), and DCR remains the compatibility fallback. The open
  SEP-3149 question about requiring `token_endpoint_auth_methods_supported` is
  unchanged.

## Redirect URI and consent-page injection audit (R268 / T63)

R268 adds negative tests for the Sylius lesson (2026-12-17: stored
`javascript:` redirect URI through open DCR) and for HTML-breaking client names
and scope text on the OAuth pages. The audit runs in the new
`runInjectionAuditSuite` in `console/tests/oauth-discovery.test.ts` (the suite
count stays 88). The tests found one real bug, now fixed in both redirect URI
validators; no auth default, endpoint or tool changed.

- **Redirect URI scheme and character matrix (Pass after fix).** On both the
  DCR path (`POST /oauth/register`, `validRedirectUri`) and the CIMD path
  (`fetchCimdClient`, `validCimdRedirectUri`), these values are rejected with
  `400 invalid_redirect_uri` (DCR) or `400 invalid_client` (CIMD): `javascript:alert(1)`,
  `JaVaScRiPt:alert(1)`, `data:text/html,<script>alert(1)</script>`,
  `vbscript:msgbox(1)`, NUL/BEL/DEL/CR/LF/TAB control characters, double quote,
  single quote, backslash, angle brackets, and userinfo (`https://user:pass@...`,
  `https://user@...`). CIMD rejections never redirect and expose no fetch detail.
- **Bug found and fixed.** `validRedirectUri` and `validCimdRedirectUri` only
  rejected whitespace and `*`. The WHATWG URL parser accepted the rest and the
  raw value (with control characters, `"`, `\'`, `\\`, `<`, `>`) was stored and
  later shown on the consent page or used to build a redirect. Both validators
  now reject `[\s*"'\\<>\u0000-\u001f\u007f]`, which no valid RFC 3986 HTTP(S)
  redirect URI contains. The DCR error text now mentions unsafe characters.
- **Valid redirect URIs unchanged (Pass).** `https://client.example/cb`,
  `http://127.0.0.1:8080/cb`, `http://localhost/cb?x=1`,
  `https://client.example/cb%22x` and `https://[::1]:9000/cb` still register,
  parse and complete the flow; CIMD accepts HTTPS and HTTP loopback URIs with
  ports and queries. No default authorization behaviour changed.
- **DCR and CIMD `client_name` HTML escaping (Pass).** A DCR client named
  `</strong><script>alert('dcr')</script>` and a CIMD client named
  `"><img src=x onerror="alert(1)"><script>alert(2)</script>` are stored or
  fetched, then rendered on the login and consent pages only as escaped text
  (`&lt;...&gt;`, `&#39;`, `&quot;`). Neither page contains a raw `<script` or
  `<img` tag, so no stored value runs as script. The operator label shown as
  `Signed in as` is escaped the same way.
- **Scope text and error pages (Pass).** Scope names are allowlisted
  (`mcp:call`, `mcp:write`, `admin`). A request with `scope` holding `<script>`, quote/attribute text or backslashes redirects with `error=invalid_scope`
  and a fixed `Supported scopes are: ...` description that does not echo the
  rejected scope; the `Location` header is percent-encoded. Error pages for a
  bad `state`, unregistered `javascript:` `redirect_uri` or unknown HTML
  `client_id` return `400`, no `Location`, and never reflect the supplied value
  raw. No page contains a raw script tag.

## DCR deprecation position

The MCP 2026-07-28 revision deprecates Dynamic Client Registration (RFC 7591)
in favour of Client ID Metadata Documents (CIMD, the `client_id` URL flow).
This server keeps both:

- **CIMD is the first choice.** Discovery advertises
  `client_id_metadata_document_supported: true` while CIMD is enabled (the
  default), and a `https://` client metadata document is resolved directly from
  its URL.
- **DCR remains a compatibility fallback.** `registration_endpoint` stays
  advertised and `POST /oauth/register` keeps its validation, cap and rate limit
  so hosts that only register dynamically keep working, including while CIMD is
  switched off with `AGENT_ENV_OAUTH_CIMD_ENABLED=0`.
- **No automatic fallback from a failed CIMD lookup.** If the metadata document
  is missing or invalid, the request fails with `invalid_client` and is never
  redirected and never converted into a DCR client. A host that cannot use CIMD
  must use the DCR endpoint itself and then use the issued `mcp_...` client ID.
- **No removal in this round.** DCR removal or a default auth change needs a
  separate decision; no defaults changed here.

## Related documents

- [Transport conformance](transport-conformance.md) for the `/mcp` HTTP
  checklist (sessions, headers, SSE, legacy 2025-11-25 behaviour).
- [Operator runbook](operator-runbook.md) section 38 for the OAuth operator
  guide and environment variables.
- `console/docs/proof/r245-t33-oauth-conformance.md` for the round evidence and
  gate results.
