# R140 proof — tokenless OAuth entry, narrow scope, one consent screen

Date: 2026-12-17. Version stays 0.1.72, 384 tools in 52 groups, 88 suites, no
new dependency, no new tool, no change to `MCP_SCOPES` or token names. No
tokens appear below.

## What changed

- `console/server.ts`: 401 on `/mcp` and `/api/mcp/elevate` sends
  `WWW-Authenticate: Bearer resource_metadata="<base>/.well-known/oauth-protected-resource", scope="mcp:call"`.
  The 403 `insufficient_scope` challenge for write tools adds
  `resource_metadata="<base>/.well-known/oauth-protected-resource"` next to
  `scope="mcp:write"`. The 401 `authorizationDenial` on `/mcp` (and the
  elevation endpoint) gets the OAuth hint and `remediation.url` =
  `<base>/.well-known/mcp-setup.json`; `MCP_SCOPE_ELEVATION_REQUIRED` keeps
  pointing to `POST /api/mcp/elevate`.
- `console/src/server/oauth.ts`: DCR validates optional `application_type`
  (`native` only for HTTP loopback redirect URIs, `web` only for HTTPS);
  clients that omit it stay accepted. CIMD stays the default, DCR the fallback.
  The first authorization uses one consent screen (`renderLoginPage`): client,
  `redirect_uri`, scopes, passcode field and Approve/Deny. `POST /oauth/login`
  with `decision=approve|deny` verifies the passcode and performs the decision
  in the same request (code redirect or `access_denied`); a wrong passcode is
  401 with no cookie; `admin` still needs `confirm_admin=yes`; decisions are
  same-origin POSTs with the existing CSRF/clickjacking headers, rate limits
  (login + consent buckets) and no automatic approval. The older two-step
  `POST /oauth/login` without `decision` still returns 303 to `/oauth/consent`.
- `console/tests/oauth-discovery.test.ts`: updated 401 expectations; added
  `application_type` invalid/valid/absent cases, challenge scope `mcp:call`,
  one-screen approve/deny/wrong passcode/admin checkbox, POST-only decision
  checks and the 401 after revocation. `console/tests/execution-security.test.ts`
  checks `resource_metadata` on the 403 `insufficient_scope` challenge.
- Host docs (`console/docs/hosts/README.md`, Claude Code, Codex, Cursor,
  VS Code, Gemini CLI, Copilot CLI, Goose), runbook section 38 and
  `console/CHANGELOG.md` under 0.1.72 describe OAuth first with the one screen
  and scope `mcp:call`; the token stays as the fallback for hosts without OAuth.

## Checks observed

| Check | Result |
| --- | --- |
| `cd console && npx tsc --noEmit` (`npm run lint`) | pass |
| `cd console && npx tsx tests/oauth-discovery.test.ts` | pass; all 5 OAuth groups, including the new one-screen/application_type/challenge assertions |
| `cd console && npx tsx tests/execution-security.test.ts` | pass; 403 challenge carries `resource_metadata` |
| `cd console && npm run i18n:gate` | pass, OK (103 UI files + server files) |
| `cd agent-env-mcp-server && npm run verify:docs` | pass, 29 files |
| `npm run check:facts` (root) | pass, 384 tools / 52 groups / 88 suites / 0.1.72 |
| `cd console && npm run security:scan` | pass, high=0 medium=73 files=280 packages=391, fresh `docs/proof-security/dependency-scan.md` |
| `npm run build` (root) | pass |
| `cd console && npm run build` | pass; `server.mjs=3529.7KiB` |
| CI on the pushed commit | reported in the agent message after push |
