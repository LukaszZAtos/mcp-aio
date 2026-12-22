# R260 — CIMD draft-03 gaps: jwks/jwks_uri, private keys, secrets and software_statement

Date: 2026-12-19. Version stays 0.1.72; 385 tools, 52 groups, 88 suites,
7 profiles, 20 hosts. No default authorization setting, tool, profile,
threshold or version changed.

## What changed

- `console/src/server/oauth-cimd.ts`:
  - `validateCimdDocument` rejects a metadata document that contains both
    `jwks` and `jwks_uri`, regardless of `token_endpoint_auth_method`, with
    `invalid_client` and the readable message
    `metadata must not contain both jwks and jwks_uri`.
  - `client_secret` and `client_secret_expires_at` are rejected whenever
    present (including empty values); shared-secret auth methods remain
    rejected (only `none` and `private_key_jwt` are allowed).
  - Private JWK material (`d`, `p`, `q`, `dp`, `dq`, `qi`, `oth`, `k`) is now
    rejected instead of silently stripped, for inline JWKS and fetched
    `jwks_uri`; symmetric `oct` keys remain rejected.
  - `software_statement` is validated when present as a property of the CIMD
    document:
    - must be a non-empty compact JWS string with three non-empty base64url
      parts, a JSON object header with a non-empty algorithm other than
      `none`, and a JSON object payload;
    - payload must contain `iss`; `client_id` when present must match the CIMD
      URL by simple string comparison;
    - optional `client_name`, `redirect_uris`, `grant_types` and
      `response_types` receive the same shape and safety checks as the
      document;
    - `token_endpoint_auth_method` and
      `token_endpoint_auth_methods_supported` are restricted to `none` and
      `private_key_jwt`, must be mutually consistent, and must include the
      auth method selected from the document;
    - `client_secret` and `client_secret_expires_at` are rejected;
    - `jwks` and `jwks_uri` cannot both be present; inline keys must be
      public-only and `jwks_uri` must be a non-empty string of at most 2048
      characters (it is not fetched from an unverified statement);
    - a valid statement is not added to the resolved client shape and never
      overrides the document's resolved metadata or auth method.
  - No JWS signature or issuer trust verification was added because no trust
    anchor/allowlist exists in this deployment. This open limit is documented
    in `console/docs/oauth-conformance.md`.
- `console/tests/oauth-discovery.test.ts` (existing `runCimdSuite`, suite count
  stays 88): added positive routes for valid public and `private_key_jwt`
  documents with `software_statement` (including public inline `jwks` and
  shape-checked `jwks_uri`), and negative routes for both `jwks` + `jwks_uri`
  (private_key_jwt and public), `client_secret`, `client_secret_expires_at`,
  private JWK material and every software statement failure class: malformed
  JWT, bad header/base64url, malformed/missing payload JSON, `alg: none`,
  missing `iss`, mismatched `client_id`, bad `client_name`, unsafe
  `redirect_uris`, unsupported `grant_types`/`response_types`, shared-secret
  or inconsistent/conflicting auth methods, secrets, both key forms, private
  JWK and `oct` keys. The existing `pkjwt-secret-jwk` expectation changed from
  stripped-and-accepted to rejected.
- `console/docs/oauth-conformance.md`: kept the R245 checklist at 11 rows (the
  site R249 data suite and six-language copy pin that count) and added the
  "CIMD draft-03 scope and limits (R260)" section covering the new enforced
  rules and tests plus open limits (no signature/issuer trust, no fetch of
  statement `jwks_uri`, document-property-only, optional claim subset, no
  default auth change).
- `console/docs/spec-2027-03-30.md`: updated watchlist row 8 and work item 2 to
  record the closed gaps and the remaining statement trust question.
- `console/CHANGELOG.md`: R260 entry under `0.1.72`.

## Tests and gates

Focused OAuth/CIMD suite (`cd console && ./node_modules/.bin/tsx
tests/oauth-discovery.test.ts`): exit 0, including
`PASS OAuth CIMD: metadata validation, SSRF/redirect/size/timeout guards, full
flow, DCR compatibility, kill switch`.

Other gates:

- `cd console && npm test` — exit 0 (full 88-suite chain, including the site
  OAuth conformance data suite after keeping the R245 checklist at 11 rows).
- `cd console && npm run lint` — exit 0 (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0 (29 files, 171
  links, all numeric claims match the 382/52/88/7/20 facts).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — exit 0 (`facts match: 0.1.72`,
  385 tools in 52 groups, 88 test suites, 7 client profiles).
- `cd console && npm run security:scan` — exit 0 (`high=0 medium=82
  files=316 packages=391`); `console/docs/proof-security/dependency-scan.md`
  did not change, so no report refresh was needed.

## Gate results

All required gates passed on the committed tree; see the gate section above.
One intermediate full `npm test` run failed only because the site R249 OAuth
conformance data suite pins the R245 checklist at 11 rows; the two new R260
rows were moved into the unnumbered scope/limits section, after which the site
suite and the full `npm test` chain passed.
