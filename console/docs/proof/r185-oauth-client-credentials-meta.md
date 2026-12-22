# R185 — OAuth Client Credentials: signing-algorithm metadata and extension advertisement (L3 round 20)

Date: 2026-12-18. Base: `main` after R182 (`822ff1f9`) and the round 20
research (`44406dce`); `git pull --rebase origin main` before push brought
R180 (`ef322bdb`), R187 (`7db8dfac`, `01afb049`) and R183 (`ab12e72d`), with
conflicts only in `console/CHANGELOG.md`, the round 20 summary/table and the
regenerated `console/docs/proof-security/dependency-scan.md`, resolved to keep
both changes (L3, L4, L5 and L8 closed). Full console tests, lint, build and
i18n were run after the R180/R187 merge; after the final R183 rebase, lint,
`security:scan`, `verify:docs` and `check:facts` were rerun (R183 touches state
export and stores, not OAuth metadata or the extension advertisement). Scope: round 20 gap L3 (P2). Version stays 0.1.72, 388 tools in 52
groups, 88 suites, no new dependency.

## Problem

With `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1`, authorization-server
metadata advertised `client_credentials` and `private_key_jwt`, but had no
`token_endpoint_auth_signing_alg_values_supported`, although
`verifyClientAssertion` accepts `ES256` and `RS256`. The
`io.modelcontextprotocol/oauth-client-credentials` extension was not advertised
in `server/discover` or the Server Card.

## Changes

- `console/src/server/oauth.ts`: when `clientCredentialsEnabled()` is true,
  `authorizationServerMetadata()` adds
  `token_endpoint_auth_signing_alg_values_supported: ['ES256', 'RS256']` —
  exactly the two algorithms `verifyClientAssertion` accepts. When the flag is
  off, no field is added, so metadata stays byte-identical to before. Token
  issuance, assertion validation and `CLIENT_CREDENTIALS_AUTH_METHODS`
  (`client_secret_basic`, `client_secret_post`, `private_key_jwt`) are
  unchanged.
- `agent-env-mcp-server/src/lib/server-identity.ts` (shared by both packages;
  the console mirror re-exports it): new
  `OAUTH_CLIENT_CREDENTIALS_EXTENSION_ID = 'io.modelcontextprotocol/oauth-client-credentials'`
  and `oauthClientCredentialsEnabled()` with the same truth table as
  `envFlag(AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED, false)`.
  `declaredExtensionsInfo()` adds `{}` for that id only while the grant is on,
  so the Server Card (`console/src/server/server-card.ts`) follows the switch.
- `console/agent-env-mcp-server/src/runtime.ts`: the per-request MCP server
  includes a no-method extension with that id only while
  `oauthClientCredentialsEnabled()` is true. The SDK installs its `{}`
  capability automatically, so `server/discover` advertises
  `capabilities.extensions["io.modelcontextprotocol/oauth-client-credentials"]: {}`
  while enabled and omits it while disabled. The server is built per request,
  so flipping the switch on the same running process changes both discover and
  card without a restart.
- Tests:
  - `console/tests/oauth-discovery.test.ts`: new `rpcDiscover` helper; flag
    off checks that metadata has no signing-alg field and the card has no
    extension; flag on checks the algorithm list, `server/discover` and the
    card advertise the empty extension and match each other; at the end of the
    same suite the flag is turned off again and metadata, discover and card
    lose the field and extension (then restored for the two-replica step).
  - `console/tests/discovery-view.test.ts`: the fixture card carries the
    `{}` extension and the parser keeps it with empty `delivery`/`methods`.
- Docs: `console/docs/operator-runbook.md` section 38 (env table and Client
  Credentials paragraph with Kiro/Inspector examples),
  `console/docs/hosts/kiro.md` (metadata and extension visible to Kiro CLI
  3.10.1+), `console/docs/hosts/inspector.md` (new OAuth Client Credentials
  section for Inspector 2.19.0+), `console/docs/hosts/README.md`,
  `console/README.md`, `README.md`; L3 marked closed in
  `console/docs/research/round20-2026-12.md`; entry in
  `console/CHANGELOG.md` under 0.1.72.

## Verification run locally

| Check | Result |
| --- | --- |
| `cd console && npm run lint` | exit 0 |
| `cd console && npm run build` | exit 0 (`server.mjs=3593.5KiB`, `stdio.mjs=5039.7KiB`) |
| `cd console && npm run i18n:gate` | exit 0 (96 allowlisted texts, 3 allowlisted paths) |
| `cd console && npx tsx tests/oauth-discovery.test.ts` | exit 0 (all OAuth suites incl. client_credentials flag on/off checks) |
| `cd console && npx tsx tests/discovery-view.test.ts` | exit 0 |
| `cd console && npm test` | exit 0, full suite (88 suites as before) |
| `cd console && npm run security:scan` | exit 0; `high=0 medium=74 files=285 packages=391` |
| `cd agent-env-mcp-server && npm test` | exit 0 (build, `test:gate`, `verify:registry`, `verify:docs`, `smoke`) |
| root `npm run check:facts` | exit 0: `0.1.72 with 388 tools in 52 groups, 88 test suites, 7 client profiles` |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0: links, anchors, numbers, registry and unpublished versions OK |

Site code and budget thresholds were not touched, so no site build or
Lighthouse run was needed for this server-metadata change.
