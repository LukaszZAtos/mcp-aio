# R144 proof — public `/.well-known/mcp-setup.json` recipe

Date: 2026-12-17. Version stays 0.1.72, 388 tools in 52 groups, 88 suites, no
new dependency, no new tool, no site change. No tokens appear below.

## What changed

- `console/agent-env-mcp-server/src/lib/setup-recipe.ts`: one pure
  `buildSetupRecipe({ baseUrl, version })` used by both the HTTP document and
  the MCP resource. It returns `version: 1`, `server` (`name`, `version`,
  `endpoint` = `<base>/mcp?profile=gateway`, `transport`), `headers`, `auth`
  (OAuth 2.1, `resource_metadata`, `protectedResourceMetadata`,
  `authorizationServerMetadata`, `scope`/`defaultScope` = `mcp:call`, `scopes`
  `call`/`write`, `adminByDefault: false`, fallback `bearerHeader`), `profile`
  (`gateway`, `?profile=gateway`, `X-MCP-Profile`), `resources`
  (`agentenv://setup`, `agentenv://manual`) and `next` steps. No tool list,
  secrets or host names.
- `console/agent-env-mcp-server/src/lib/server-identity.ts`: constants
  `MCP_SETUP_PATH`, `MCP_SETUP_MEDIA_TYPE`, `MCP_SETUP_VERSION`,
  `SERVER_SETUP_META_KEY`.
- `console/src/server/server-card.ts`: `buildMcpSetup` and the card
  `_meta["io.github.LukaszZAtos/setup"]` = `{ url, version: 1 }`; no new
  top-level card field.
- `console/server.ts`: `GET /.well-known/mcp-setup.json` before the
  `/.well-known/*` 404 fallback, using `sendDiscoveryDocument` (Accept/406,
  ETag/304, CORS, `Cache-Control: public, max-age=3600`) and added to the
  `OPTIONS` route. The 401 `remediation.url` from R140 now resolves to it.
- `console/agent-env-mcp-server/src/resources.ts`: `agentenv://setup` returns
  the same recipe (base `APP_URL` or `AGENT_ENV_DEPLOY_URL`), is listed in
  `resources/list`, and `console/agent-env-mcp-server/src/lib/untrusted.ts`
  marks it as a trusted repository resource.
- `console/tests/server-card.test.ts`: extended the existing suite with the
  document shape, ETag/304/406/CORS/OPTIONS, determinism, no
  tokens/tool names/host names, no `admin` in the default scope, equality with
  the 401 `remediation.url`, the card `_meta` pointer and `resources/read` of
  `agentenv://setup`.
- Docs: `console/docs/server-card.md`, `console/docs/self-setup.md`,
  `console/docs/operator-runbook.md` section 38 and `console/CHANGELOG.md`
  under 0.1.72.

## Checks observed

| Check | Result |
| --- | --- |
| `cd console && npx tsc --noEmit` (`npm run lint`) | pass |
| `cd console && npx tsx tests/server-card.test.ts` | pass; includes R144 setup recipe, card pointer, 401 URL and `agentenv://setup` |
| `cd console && npx tsx tests/playbooks.test.ts` | pass |
| `cd console && npm run i18n:gate` | pass, OK (103 UI files + server files) |
| `cd agent-env-mcp-server && npm run verify:docs` | pass, 29 files |
| `npm run check:facts` (root) | pass, 388 tools / 52 groups / 88 suites / 0.1.72 |
| `cd console && npm run security:scan` | pass, high=0 medium=73 files=280 packages=391, fresh `docs/proof-security/dependency-scan.md` |
| `npm run build` (root) | pass |
| `cd console && npm run build` | pass |
| CI on the pushed commit | reported in the agent message after push |
