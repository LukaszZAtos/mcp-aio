# R156 proof — `agentenv://setup` in the standalone package

Date: 2026-12-18. Console version stays `0.1.72`, the standalone package stays
`0.2.0`; 399 tools in 53 groups, 88 suites, no new dependency, no new tool, no
publish. No tokens appear below.

## What changed

- Moved the shared recipe and identity to the standalone package:
  - `agent-env-mcp-server/src/lib/setup-recipe.ts` is now the canonical
    `buildSetupRecipe({ baseUrl, version })` (R144 shape: `version: 1`, `server`,
    `headers`, `auth` with OAuth 2.1 and scope `mcp:call`, `profile: gateway`,
    `resources: setup/manual`, `next`; no tool list, secrets or host names).
  - `agent-env-mcp-server/src/lib/server-identity.ts` is the canonical identity
    (`SERVER_CARD_NAME`, `MCP_ENDPOINT`, `MCP_PROTOCOL_ERAS`, `MCP_TRANSPORT`,
    `SERVER_RECOMMENDED_PROFILE`, `SERVER_SETUP_META_KEY`, `MCP_SETUP_PATH`,
    `MCP_SETUP_VERSION`, etc.).
  - The console mirror files
    `console/agent-env-mcp-server/src/lib/setup-recipe.ts` and
    `server-identity.ts` now re-export those root modules; there is one
    implementation, so the console Server Card, `GET
    /.well-known/mcp-setup.json` and both `agentenv://setup` resources cannot
    drift.
- `agent-env-mcp-server/src/resources.ts`: registers `agentenv://setup` beside
  `agentenv://manual`; listed in `resources/list`, readable through
  `resources/read` with `application/json`. The base URL comes from `APP_URL`
  or `AGENT_ENV_DEPLOY_URL` (new `config.deployUrl`, default
  `https://your-server.example`), the version from `config.version` (`0.2.0`), and the
  recipe is `JSON.stringify(..., null, 2)` of the shared function.
- Server Card (`console/src/server/server-card.ts`): still carries
  `_meta["io.github.LukaszZAtos/setup"] = { url: "<base>/.well-known/mcp-setup.json", version: 1 }`
  (R144) and now builds it from the shared module; existing
  `console/tests/server-card.test.ts` proves the pointer, document and resource
  agree. No new top-level card field.
- Tests: `agent-env-mcp-server/scripts/smoke.mjs` adds checks that
  `agentenv://setup` is listed, returns the full shared shape with
  `APP_URL=https://smoke.example` and `server.version` equal to the package
  version, is deterministic and carries no token. The smoke count is now 557,
  and the packed tarball is 300 files; the three docs that quote these numbers
  are updated. `console/tests/site-start-data.test.ts` and
  `console/tests/site-gallery-data.test.ts` read the canonical root source
  after the mirror became a re-export; `console/tests/server-card.test.ts`
  still checks the card `_meta` and the console `agentenv://setup` resource.
- Docs: repo `README.md` and `agent-env-mcp-server/README.md` quick start name
  `GET /.well-known/mcp-setup.json` and `agentenv://setup`;
  `agent-env-mcp-server/docs/resources-and-prompts.md` lists the resource,
  `agent-env-mcp-server/docs/configuration.md` documents
  `AGENT_ENV_DEPLOY_URL`, `console/docs/self-setup.md` names the shared source,
  `console/CHANGELOG.md` has R156 under `0.1.72`. The npm publication sentences
  in the package README are unchanged and still true (still not published).
- Security scan refresh: `console/docs/proof-security/dependency-scan.md`
  source lines `154468 -> 154252` (the mirror duplicates moved out of
  `console/`), medium 74, high 0.

## Checks observed

| Check | Result |
| --- | --- |
| `cd agent-env-mcp-server && npm run build` | pass |
| `cd agent-env-mcp-server && npm run test:gate` | pass, 38/38 tests |
| `cd agent-env-mcp-server && npm run verify:registry` | pass, `0.2.0` package and registry entry agree |
| `cd agent-env-mcp-server && npm run verify:docs` | pass, every link, anchor, number and unpublished claim |
| `cd agent-env-mcp-server && npm run smoke` | pass, `557 passed, 0 failed`, including the two new `agentenv://setup` checks |
| `cd agent-env-mcp-server && npm run verify:install` | pass, `all checks passed against the installed tarball` |
| `cd console && npx tsc --noEmit` (`lint`) | pass |
| `cd console && npm run build` | pass (client and server bundles) |
| `cd console && npm run i18n:gate` | pass, `OK (103 UI files + server files)` |
| `cd console && npx tsx tests/server-card.test.ts` | pass, includes R144 card `_meta` and console `agentenv://setup` |
| `cd console && npx tsx tests/site-start-data.test.ts` | pass |
| `cd console && npx tsx tests/site-gallery-data.test.ts` | pass |
| `npm run check:facts` (repo root) | pass, `0.1.72`, 399 tools / 53 groups / 88 suites / 7 client profiles |
| `cd console && npm run security:scan` | pass, `high=0 medium=74 files=281 packages=394`, fresh `dependency-scan.md` |

## CI

- `5aafc52` (R156 feature): `Console container image` failed while compiling the
  console mirror in the image, because the image build context was `console/`
  and the re-export target `agent-env-mcp-server/src/lib/*` was outside it.
- `96d069f` (Docker context fix): `Console container image` then failed on the
  runtime `COPY bin` (the context is the repository root, so the path is
  `console/bin`), and `Root site` / `Every image in the build` failed
  `check-budget: main JS is 100 kB gzip, over 100 kB` by 2 bytes after the
  Docker command text changed; the command now ends in `./` (equivalent, and
  the local budget check passes with 3 bytes margin).
- `49ac254` (final code commit): **24/24 check runs `success`**, including
  `Node 20`, `Node 22`, `Node 24`, `Packed tarball`, `Documentation claims`,
  `Server memory load`, `Console container image`, `Root site`, `Console
  widths`, `Scores against the budget`, `Operator console` and `Agent UX
  evaluation`. The only local gate that was not run end to end is the full
  console `npm test` (it exceeds the 5-minute command window); the affected
  console suites (`server-card`, `site-start-data`, `site-gallery-data`) were
  run directly and CI ran all of them. No threshold, test or dependency was
  changed.
