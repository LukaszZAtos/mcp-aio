# R277 / T69 — CIMD plural auth-method compatibility (SEP-3149 transition)

**Date:** 2026-12-19
**Base:** `main` at `d65e6eb0` (after `git pull --rebase origin main`; R273 round 28
research and R274 / T66 expected-failures baseline are on `main`).
**Scope:** additive CIMD compatibility only. No version bump (0.1.72), no
package/lockfile change, no `npm publish`, no tag, no force push, no gate
threshold, ranking, frozen set or eval change, no new MCP tool, no new host id,
no DCR change and no default auth or token endpoint default change.

## What changed

- `console/tests/oauth-discovery.test.ts` (`runCimdSuite`, 88 suites stay 88):
  new routes and assertions for the plural transition:
  - ChatGPT-shaped document: plural `["none", "private_key_jwt"]` plus singular
    `private_key_jwt` plus `jwks_uri` → accepted as `private_key_jwt`, JWKS
    fetched (`plural-chatgpt.json`).
  - Plural-only `["private_key_jwt"]` with `jwks_uri` and with inline `jwks` →
    accepted as `private_key_jwt` (`plural-pkjwt-uri.json`,
    `plural-pkjwt-inline.json`).
  - Plural-only `["none"]` → accepted as `none` (`plural-none.json`).
  - Plural `["none", "private_key_jwt"]` with no keys → chooses `none`.
  - Singular `none` inside `["none", "private_key_jwt"]` → singular wins
    (`singular-none-in-array.json`).
  - Plural-only `["private_key_jwt"]` without keys → rejected with
    `metadata private_key_jwt requires jwks or jwks_uri`.
  - Negative matrix (`badPluralRoutes`): singular `private_key_jwt` not in
    `["none"]`, singular `none` not in `["private_key_jwt"]`, empty array,
    non-array value, array with a non-string member, shared-secret arrays
    (`client_secret_basic`, `client_secret_post`), shared-secret singular value
    and array mixing `none` with `client_secret_basic` → all rejected with
    `invalid_client`.
- `console/src/server/oauth-cimd.ts`: new internal helper
  `selectCimdAuthMethod(authFields, hasKeys, label)` used by
  `validateCimdDocument`:
  1. singular `token_endpoint_auth_method` present → use it (the parser already
     rejects an unsupported value and a value missing from the plural array);
  2. singular absent, plural array present → `none` if offered, otherwise
     `private_key_jwt` when offered and a public `jwks` or `jwks_uri` exists;
  3. neither field present → `none` fallback (pre-SEP-3149 behaviour);
  4. `private_key_jwt` without keys fails with `requires jwks or jwks_uri`;
     values outside the supported set, empty/invalid arrays and inconsistent
     pairs fail in the existing parser.
  `validateCimdSecrets` and `validateCimdJwksFields` now run before selection
  so key presence is known; the `software_statement` check still uses the
  selected document method and is unchanged.
- `console/docs/oauth-conformance.md`: new section "CIMD plural auth-method
  compatibility (R277 / T69)" describing the selection rules, the rejected
  cases, the unchanged defaults and the SEP-3149 draft status (open draft,
  `wg-support-needed`, not merged, current spec still 2026-07-28).
- `console/CHANGELOG.md`: R277 / T69 entry under `## 0.1.72 - 2026-12-16`.

## Test-first evidence (red before the fix)

Ran `npx tsx tests/oauth-discovery.test.ts` after adding the tests and before
editing `oauth-cimd.ts`:

```
CimdError: metadata token_endpoint_auth_methods_supported is inconsistent
    at validateCimdDocument (.../console/src/server/oauth-cimd.ts:656:11)
    at fetchCimdClientWithCacheHeaders (.../console/src/server/oauth-cimd.ts:688:21)
    at async runCimdSuite (.../console/tests/oauth-discovery.test.ts:1756:28)
EXIT=1
```

This is the recorded gap: a plural-only `["private_key_jwt"]` document with a
JWKS was rejected because `validateCimdDocument` defaulted to `none`.

After the first selector draft, the focused suite failed on
`AssertionError: Missing expected rejection: CIMD private_key_jwt must reject
/pkjwt-no-jwks.json` — the singular `private_key_jwt` without keys check had
been dropped. The selector was corrected to check keys for both singular and
plural `private_key_jwt`; the suite then passed.

## Gates

| Gate | Command | Result |
| --- | --- | --- |
| OAuth suite | `cd console && npx tsx tests/oauth-discovery.test.ts` | exit 0, 9 PASS lines (OAuth flow, CIMD, loopback redirect, injection audit, conformance, persistence, DPoP, ID-JAG, client credentials, auth extension) |
| Typecheck / lint | `cd console && npm run lint` (`tsc --noEmit`) | exit 0 |
| Full test suite | `cd console && npm test` | exit 0 (all suites pass) |
| Docs | `cd agent-env-mcp-server && npm run verify:docs` | exit 0, no problems |
| Facts | `npm run check:facts` (repo root) | exit 0: 0.1.72 with 397 tools in 53 groups, 88 test suites, 7 client profiles |

`git status` before commit: only `console/CHANGELOG.md`,
`console/docs/oauth-conformance.md`, `console/docs/proof/r277-t69-cimd-plural-auth.md`,
`console/src/server/oauth-cimd.ts`, `console/tests/oauth-discovery.test.ts`;
no package.json or lockfile change.

## Findings and notes

- SEP-3149 is still a draft (`wg-support-needed`) and is not merged; the
  implicit `none` default is kept only when neither auth field is present, as
  the task requires until it merges.
- The ChatGPT-shaped document works because the singular preference is honored
  first; a document that omits the singular field and offers `none` plus
  `private_key_jwt` resolves to `none`, matching the task rule "choose `none`
  if offered".
- A document that offers `none` and `private_key_jwt` with no keys resolves to
  `none` and returns no JWKS; no error. That matches the rule and the old
  public-client behaviour.
- No change to discovery metadata (`token_endpoint_auth_methods_supported`
  stays `["none"]` unless client credentials is enabled), DCR, DPoP, WIF or
  EMA. No decision needed from Lukasz for this task; D21 (SDK), D19 (WIF) and
  D20 (DPoP) are unchanged.
