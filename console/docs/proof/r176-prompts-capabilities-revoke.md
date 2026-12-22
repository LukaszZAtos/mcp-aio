# R176 — fixed prompt capabilities, protocol proof and `/oauth/revoke` (L5 + L6, round 19)

## L5 — no false `prompts.listChanged`; fresh protocol proof

The prompt list is fixed to five built-in prompts
(`console/agent-env-mcp-server/src/runtime.ts`, `registerPrompts`), and no
`notifications/prompts/list_changed` is ever sent. The SDK registered
`prompts.listChanged: true` when the prompts were registered, and
`subscriptions/listen` acknowledged `promptsListChanged: true` because the SDK
honors a filter flag only when that capability is advertised.

`console/agent-env-mcp-server/src/runtime.ts` now removes `listChanged` from
the advertised `prompts` capability on both eras (`server/discover` and the
legacy `initialize` share `getCapabilities()`), next to the R170 removal of
`completions`. The empty `prompts: {}` object stays on purpose: MCP clients
(including the SDK `Client.listPrompts()`) skip `prompts/list` when the
`prompts` capability is absent entirely, and the fixed native prompts
(`briefing`, `template`, etc.) must stay readable. With no `listChanged`:

- `subscriptions/listen({ toolsListChanged: true, promptsListChanged: true })`
  returns `honoredFilter.toolsListChanged: true` and no
  `promptsListChanged` key;
- prompt saves still send no `notifications/prompts/list_changed`;
- the native prompt list and its names are unchanged.

`console/tests/capability-gaps.test.ts` (R170 suite) checks the ack, the
`server/discover` and `initialize` capabilities (`prompts` present without
`listChanged`, no `completions`), the fixed prompt list and the absence of the
notification.

### Protocol proof refresh

`console/scripts/protocol-proof.mts` was run against the live app and rewrote
`console/docs/proof-protocol/discover.json`, `meta.json` and `README.md`:

- `capabilities.prompts` is `{}` (no `listChanged`), `completions` is absent;
- both eras list the same 388 tools and 52 groups, and profile `full` exposes 381 entries;
- the README table and the `server/discover` sample come from real HTTP
  responses (11 rows, `same set=true`);
- the existing `Kolejność list i cache (0.1.51)` section of the README was
  kept after regeneration.

`console/docs/client-compatibility.md` and `console/docs/operator-runbook.md`
now state that `prompts: {}` is advertised without `listChanged`, so
`promptsListChanged` is not acknowledged and no prompt list notification is
sent.

## L6 — authenticated client and owner-bound access token on `/oauth/revoke`

`console/server.ts` passes `authorizationHeader` and `baseUrl` to
`oauthService.revokeTokenRequest` next to `body` and `clientKey`.

`console/src/server/oauth.ts` `revokeTokenRequest`:

1. **Rate limit first**: `this.allow('revoke', input.clientKey)` with
   `RATE_WINDOWS.revoke = { limit: 60, windowMs: 5 * 60_000 }`; an exhausted
   bucket returns 429 with `Retry-After` and `error: rate_limited`.
2. **Client authentication**: for confidential clients
   (`token_endpoint_auth_method` other than `none`) the request goes through
   the existing `authenticateClientCredentials` (the same method used by
   `/token` for `client_secret_basic`, `client_secret_post`, `private_key_jwt`,
   including the existing `private_key_jwt` replay cache). A missing or wrong
   secret, a missing assertion, or an assertion for another client returns
   401 `invalid_client`. Public clients (`none`) keep using only `client_id`.
   Unknown clients and unknown tokens still return 200 without leaking.
3. **Access token ownership**: `OAuthState` gets `accessTokenOwners`
   (`Record<accessTokenId, { clientId, expiresAt }>`), added to
   `emptyState`, `readState` normalization, `sanitizeState` expiry, the
   `MAX_ACCESS_TOKEN_OWNERS = 2000` cap and the serialized-size drop list.
   Every OAuth issuance records the owner: authorization code exchange,
   refresh rotation (`console/src/server/oauth.ts` `exchangeToken` /
   `exchangeRefreshToken`) and client credentials (`exchangeClientCredentials`).
   Revocation of an access token works only when a linked refresh family
   belongs to the caller (the existing `record.clientId` check) or when
   `state.accessTokenOwners[id].clientId === clientId` and the record has not
   expired. A token without an owner record (for example an old token) is
   treated as foreign: 200 without effect. Console revocation
   (`revokeByAccessTokenId`, `DELETE /api/tokens/:id`) removes the owner
   record and revokes the linked families as before.

Tests in `console/tests/oauth-discovery.test.ts` (R176 block in the client
credentials suite):

- `client_secret_post`/`client_secret_basic` without or with the wrong secret
  -> 401 `invalid_client`; `private_key_jwt` without assertion and with an
  assertion signed by another client -> 401 `invalid_client`;
- client A (`svc_post`) revoking client B's token -> 200, token B still works
  on `/mcp`; client A revoking its own token -> 200 then 401 on `/mcp`;
  `client_secret_basic` and `private_key_jwt` revoking their own token work;
- 70 attempts after the bucket fills give 429 `rate_limited` with
  `Retry-After`;
- existing lifecycle, refresh-family, console revocation, logout and
  client-credentials tests (with secrets/basic where needed) still pass.

`console/docs/operator-runbook.md` (RFC 7009 and list-change sections) and
`console/docs/client-compatibility.md` were updated. DPoP/CIMD handling and
the `private_key_jwt` replay cache are unchanged.

## Local gates (2026-12-18)

| Gate | Result |
| --- | --- |
| `npm run lint` (console) | exit 0 |
| `npm run build` (console) | exit 0 (`server.mjs=3592.4KiB`, `stdio.mjs=5034.8KiB`) |
| `npm run i18n:gate` (console) | exit 0 (`OK (103 UI files + server files, 96 allowlisted texts, 3 allowlisted paths)`) |
| `npm test` (console, full, 88 suites) | exit 0 (`PASS R103 host smoke`, all suites passed) |
| `npm run security:scan` (console) | exit 0 (`high=0 medium=74 files=285 packages=391`) |
| `npm test` (repo root `agent-env-mcp-server/`) | exit 0 (38 tests, 0 fail) |
| `npm run check:facts` (repo root) | exit 0 (`0.1.72 with 388 tools in 52 groups, 88 test suites, 7 client profiles`) |
| `npm run verify:docs` (repo root `agent-env-mcp-server/`) | exit 0 |
| `npx tsx tests/capability-gaps.test.ts` | exit 0 (`PASS capability gaps` (includes the R170 and R176 checks)) |
| `npx tsx tests/oauth-discovery.test.ts` | exit 0 (all OAuth suites PASS, including the R176 block) |
| `npx tsx tests/interop.test.ts` | TypeScript SDK scenarios PASS (`typescript-sdk@2.5.0` http 2026-07-28/2025-11-25 and stdio). The Python SDK scenarios cannot run in this sandbox: `python3` has no `mcp`/`httpx2` module (`ModuleNotFoundError: No module named 'httpx2'`). Not touched by R176. |
| `npx tsx scripts/protocol-proof.mts` | exit 0 (`protocol proof written: 11 rows, 388 tools, same set=true`) |

Note: the first `agent-env-mcp-server` `npm test` run overlapped the full
console suite and its timing assertions saw 3001 ms against a 3000 ms limit;
a clean rerun alone passed 38/38. Version stays 0.1.72, 388 tools in 52
groups, 88 suites, no new dependency.
