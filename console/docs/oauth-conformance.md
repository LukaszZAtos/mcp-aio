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
## Auth extensions evidence: DPoP, WIF and EMA (R267 / T61, 2026-12-19)

Dated evidence for the MCP auth extensions against a locally started console
(version 0.1.72, temporary `AGENT_ENV_HOME`, default DCR and auth settings).
Suite: `@modelcontextprotocol/conformance@0.2.0` (published 2026-12-17, same
package as the R253/R263 audit), package gitHead
`42652fa94e5797dab97380c765564ecb2d4ccbbe`. Repo base: `main` at `ba86cee6`
(after `git pull --rebase origin main`). No product code changed in this run -
the tests found no production bug. DPoP stays opt-in (`AGENT_ENV_OAUTH_DPOP_ENABLED=0`
by default), WIF stays unimplemented (decision D19 option A) and DCR and the
default auth settings are unchanged.

The helper `console/scripts/auth-extension-evidence.mts` starts the console on
`127.0.0.1:4331` (production mode, temporary home), registers one public DCR
client for the conformance callback `http://127.0.0.1:3000/callback`, runs the
pinned `authorization` scenario, and completes the operator login and consent
over HTTP when the scenario prints a login URL. From `console/`:

```sh
./node_modules/.bin/tsx scripts/auth-extension-evidence.mts \
  --scenario dpop --spec-version draft --dpop 0 \
  --output-dir /tmp/r267-auth-dpop-off
./node_modules/.bin/tsx scripts/auth-extension-evidence.mts \
  --scenario dpop --spec-version draft --dpop 1 \
  --output-dir /tmp/r267-auth-dpop-on
npx --yes @modelcontextprotocol/conformance@0.2.0 list --authorization --spec-version draft
npx --yes @modelcontextprotocol/conformance@0.2.0 list --client
```

In 0.2.0 the authorization-server suite has exactly three scenarios
(`authorization-server-metadata-endpoint`, `authorization-code-grant`,
`dpop [draft]`). The WIF and EMA extension scenarios
(`auth/wif-jwt-bearer`, `auth/enterprise-managed-authorization`) plus
`auth/dpop` and `auth/dpop-nonce` are **client** scenarios (`[extension]`);
this console is an authorization server and does not act as an MCP client, so
those client scenarios do not run against it. Passing a client scenario name to
`authorization` fails validation with `Unknown scenario '...'` (exit 1). The
rows below record every DPoP, WIF and EMA scenario of 0.2.0 with its result and
reason; no scenario is counted as a pass when it did not run.

| Scenario (suite 0.2.0) | Role / revision | Configuration | Result | Reason and evidence |
| --- | --- | --- | --- | --- |
| `dpop` | authorization server, `draft` | default (DPoP off) | **Skip** | 0 pass / 0 fail / 3 skip: `sep-1932-as-metadata-alg-values`, `sep-1932-as-no-none-alg` and `sep-1932-as-token-binding` all SKIPPED with `Authorization server does not advertise dpop_signing_alg_values_supported (not a DPoP authorization server)`. Expected: DPoP is opt-in and the default metadata has no `dpop_signing_alg_values_supported`. Scenario exit 0. |
| `dpop` | authorization server, `draft` | `AGENT_ENV_OAUTH_DPOP_ENABLED=1` | **Pass with one skip** | 2 pass / 0 fail / 1 skip: `sep-1932-as-metadata-alg-values` SUCCESS (`dpop_signing_alg_values_supported: ["ES256","RS256","PS256","EdDSA"]`) and `sep-1932-as-no-none-alg` SUCCESS (asymmetric algorithms only). `sep-1932-as-token-binding` SKIPPED with `Issued access token is opaque (not a JWT); its cnf.jkt binding cannot be verified off the wire` (`tokenType: "DPoP"`). Scenario exit 0. |
| `auth/dpop` | MCP client, `[extension]` | n/a | **Skip** | Client scenario, not an authorization-server scenario. The console is not an MCP client. Client-side DPoP opt-in and proof checks are covered by `runDpopSuite` and `runAuthExtensionSuite` in `console/tests/oauth-discovery.test.ts`. |
| `auth/dpop-nonce` | MCP client, `[extension]` | n/a | **Skip** | Client scenario, not applicable to the console. The server does not issue DPoP nonces (`nonce` is not required and no `DPoP-Nonce` flow is implemented). |
| `auth/wif-jwt-bearer` | MCP client, `[extension]` | n/a | **Skip** | Client scenario and Workload Identity Federation (SEP-1933) is **not implemented** (decision D19 option A). `authorization --scenario auth/wif-jwt-bearer` returns `Unknown scenario 'auth/wif-jwt-bearer'` (exit 1). The server does not advertise WIF and rejects WIF-shaped assertions (see the local test evidence below); no support is claimed. |
| `auth/enterprise-managed-authorization` | MCP client, `[extension]` | n/a | **Skip** | Client scenario, not applicable to the console as an authorization server; 0.2.0 has no authorization-server scenario for EMA token exchange. The server's EMA/ID-JAG token exchange is covered by checklist row 9, `runIdjagSuite` and the R267 rejection tests; it stays opt-in (`AGENT_ENV_OAUTH_IDJAG_ENABLED=0` by default). |

Local test evidence added in the existing suite (suite count stays 88) as
`runAuthExtensionSuite` in `console/tests/oauth-discovery.test.ts`:

- **DPoP opt-in (positive and negative, Pass).** With the default environment
  the metadata has no `dpop_signing_alg_values_supported`,
  `grant_types_supported` is still `["authorization_code"]` and no grant
  profile is advertised. With `AGENT_ENV_OAUTH_DPOP_ENABLED=1` the metadata
  advertises the four asymmetric algorithms, other grants stay off, an
  `authorization_code` token request without a proof still gets `token_type:
  Bearer` (optional, not forced), and a malformed `DPoP` proof returns `400
  invalid_dpop_proof` without issuing a token. Existing `runDpopSuite` tests
  keep covering valid proofs, `required=1`, replay, refresh binding and
  resource enforcement.
- **WIF and unknown assertions rejected, no silent fallback (Pass).** With
  ID-JAG enabled (`AGENT_ENV_OAUTH_IDJAG_ENABLED=1`) the metadata advertises
  only the ID-JAG grant types and `authorization_grant_profiles_supported:
  ["urn:ietf:params:oauth:grant-profile:id-jag"]`; no `workload`, `wif` or
  `token-type:jwt` entry appears. Token requests with a WIF-shaped
  `subject_token_type` (`urn:ietf:params:oauth:token-type:jwt`), unknown or
  missing `subject_token_type`, unknown `requested_token_type`, a WIF assertion
  with an unknown issuer on `jwt-bearer`, a malformed assertion, a missing
  assertion and an unknown `grant_type` are rejected with `invalid_request`,
  `invalid_grant` or `unsupported_grant_type` (HTTP 400), carry no token, and
  the token count in `/api/access` does not change. The WIF jwt-bearer grant
  is also `unsupported_grant_type` while ID-JAG is disabled.

OpenID interop context (external, checked 2026-12-19): the OpenID Foundation /
Gartner MCP interop test (results 2026-12-08, analysis 2026-12-14) reports CIMD
passing at 14 of 17 gateways versus 16 for OAuth, and EMA at 11. These are
third-party gateway results, not a test of this server; they do not show DPoP
demand and do not change D19 (WIF not implemented) or D20 (DPoP opt-in).
Sources: <https://openid.net/securing-ai-agents-mcp-interoperability-results-at-gartner/>,
<https://insights.bostonidentity.com/research/openid-2026-12-08-mcp-interop-results-gartner>.

Limits of this evidence:

- The official `dpop` scenario cannot verify `cnf.jkt` off the wire because
  this server issues opaque `aenv_...` access tokens, not JWTs. That check is
  SKIPPED, not passed; the server-side binding is covered by
  `runDpopSuite` (token record `dpopJkt`, `/mcp` and API proof checks,
  refresh and revocation).
- No DPoP nonce (`use_dpop_nonce`, `DPoP-Nonce`) support is implemented or
  claimed.
- WIF is not implemented, not advertised and rejected; no WIF host support is
  claimed. DPoP stays opt-in, EMA/ID-JAG stays opt-in, and default auth and DCR
  are unchanged.
- The 0.2.0 authorization-server suite has no EMA token-exchange or WIF
  scenario; those extension scenarios are client-side and were not run against
  the console.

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
  selection follows the document (see the R277 section below for the plural
  transition rules), and DCR remains the compatibility fallback. The open
  SEP-3149 question about requiring `token_endpoint_auth_methods_supported` is
  unchanged.

## CIMD plural auth-method compatibility (R277 / T69)

Real CIMD clients now publish the plural
`token_endpoint_auth_methods_supported` array before SEP-3149 merges. SEP-3149
(require `token_endpoint_auth_methods_supported` in CIMD) is still an open draft
with `wg-support-needed`; it is not merged, and the current specification
revision is still 2026-07-28. ChatGPT's production document, for example,
publishes `["none", "private_key_jwt"]` with the legacy singular
`token_endpoint_auth_method` as a preference.

`validateCimdDocument` chooses the token endpoint auth method from the supported
set `none` / `private_key_jwt`:

- **Singular preference wins when present.** If `token_endpoint_auth_method`
  is present it must be `none` or `private_key_jwt`, and when the plural array
  is also present the singular value must be in that array (otherwise the
  document fails with `400 invalid_client`, inconsistent). A ChatGPT-shaped
  document with singular `private_key_jwt`, plural
  `["none", "private_key_jwt"]` and `jwks_uri` is accepted as
  `private_key_jwt` and the JWKS is fetched through the existing guard.
- **Plural array without a singular field.** If
  `token_endpoint_auth_methods_supported` is present and
  `token_endpoint_auth_method` is absent, `none` is chosen when the array
  contains `none`; otherwise `private_key_jwt` is chosen when the array
  contains `private_key_jwt` and the document has a public `jwks` or
  `jwks_uri`. A plural-only `["private_key_jwt"]` with inline `jwks` or a
  `jwks_uri` now works instead of being rejected as inconsistent; without keys
  it fails with `metadata private_key_jwt requires jwks or jwks_uri`. A document
  offering both methods and no keys resolves to `none`.
- **Fallback only when neither field is present.** A document with neither
  `token_endpoint_auth_method` nor `token_endpoint_auth_methods_supported` still
  defaults to `none` (the pre-SEP-3149 behaviour; SEP-3149 would make the plural
  array required and deprecate the implicit default, but it is still a draft).
- **Everything else is rejected.** Shared-secret methods (`client_secret_basic`,
  `client_secret_post`), unknown values, non-array values, empty arrays and
  arrays with non-string members fail with `400 invalid_client`.
- **No default authorization change.** DCR stays as the compatibility fallback,
  CIMD stays on by default, the discovery metadata still advertises
  `token_endpoint_auth_methods_supported: ["none"]` (client credentials adds its
  own methods only when that grant is enabled), DPoP stays opt-in, WIF stays not
  implemented and EMA is unchanged. The `software_statement` check still only
  requires that its declared methods include the selected document method.

Coverage is in `runCimdSuite` in `console/tests/oauth-discovery.test.ts`
(88 suites stay 88); proof in
`console/docs/proof/r277-t69-cimd-plural-auth.md`.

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

## Negative PKCE authorization request checks (R422 / T150)

Dated evidence from [conformance PR #641](https://github.com/modelcontextprotocol/conformance/pull/641)
(opened 2026-12-19) against the authorization server in `console/src/server/oauth.ts`.
The PR adds three negative checks to the authorization-code-grant scenario:
a missing `code_challenge` must return an error response with no code, an
unsupported `code_challenge_method` must return `invalid_request`, and the
error response carries `error_description` or `error_uri`. Our server already
rejected those requests through `beginAuthorization`, so this audit changed no
product code and found no defect.

The checks run inside `runOAuthConformanceSuite` in the existing
`console/tests/oauth-discovery.test.ts` suite (88 suites stay 88):

| Check | Request | Observed result |
| --- | --- | --- |
| `authorization-request-pkce-missing-code-challenge-rejected` | no `code_challenge`, `code_challenge_method=S256` | 302 redirect to the registered redirect URI, `error=invalid_request`, no `code`, an `error_description` that names `code_challenge`, preserved `state`, exactly one `iss` equal to the issuer, `Cache-Control: no-store` |
| `authorization-request-pkce-missing-method-rejected` | valid S256 challenge, no `code_challenge_method` | same `invalid_request` redirect with no code |
| `authorization-request-pkce-unsupported-method-invalid-request` | valid S256 challenge, `code_challenge_method=x-conformance-unsupported` | same `invalid_request` redirect with no code |
| `authorization-request-pkce-unsupported-method-error-description` | unsupported method (and `plain`) | `error_description` is present on the redirect and the redirect target matches the registered origin and path |
| short challenge value | valid method, `code_challenge=too-short` | same `invalid_request` redirect with no code |
| positive control | valid S256 challenge | 200 operator sign-in page, not an error redirect |

## Related documents

- [Transport conformance](transport-conformance.md) for the `/mcp` HTTP
  checklist (sessions, headers, SSE, legacy 2025-11-25 behaviour).
- [Operator runbook](operator-runbook.md) section 38 for the OAuth operator
  guide and environment variables.
- `console/docs/proof/r245-t33-oauth-conformance.md` for the round evidence and
  gate results.
