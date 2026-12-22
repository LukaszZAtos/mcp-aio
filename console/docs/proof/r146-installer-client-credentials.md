# R146 — headless OAuth (`client_credentials`) in `setup` and host cards

Date: 2026-12-17 (UTC). Round 15, gap L2 (`console/docs/research/round15-2026-12.md`
section L2). Version stays `0.1.72`, tools 378 in 52 groups, suites 88; no
`npm publish`, tag, force push, registry/`server.json`, nightly, MCP Apps or
site change.

## What changed

- `agent-env-mcp-server/src/setup-installer.ts` and its console mirror:
  - New `SetupOptions` fields `auth: 'oauth' | 'client-credentials'` (default
    `oauth`), `oauthClientId?`, `oauthScopes` (default `['mcp:call']`).
    `SetupPlan` has no new fields, so default output is unchanged.
  - For `copilot-cli` + `client-credentials`, the JSON entry adds
    `oauthGrantType: "client_credentials"`, `oauthPublicClient: false`,
    `oauthScopes` and `oauthClientId`; the plan forces `method: 'json'` (also
    when `copilot` is in `PATH`) and skips `alreadyCurrent` for
    client-credentials so an old browser-OAuth entry is upgraded by merge.
  - Rejects `--oauth-client-secret`, `--token`, `--header`, `--secret`,
    `--password`, `--api-key`, `--authorization`, `--client-secret` and inline
    secret values (`aenv_...`, `Bearer ...`, PEM) with a clear error that
    points to the host keychain and `client_secret_hash`; the value is not
    echoed. `--token-env` stays the only token reference.
  - `notes` for `codex` (`codex mcp login --oauth-client-registration
    auto|cimd|dcr`), `claude-code` (`authServerMetadataUrl`) and `gemini-cli`
    (`/mcp auth`); no secret is written for those hosts.
  - Missing `oauthClientId` for Copilot `client-credentials` is an error
    (`--oauth-client-id`).
- `agent-env-mcp-server/src/config-snippets.ts` and `hostconfig.ts` (root and
  console mirror): `auth`, `oauthClientId`, `oauthScopes`; `--headless` is
  accepted by the CLI as an alias of `--auth client-credentials`; Copilot
  snippet includes the same four grant fields and a comment warning that the
  secret stays in the Copilot CLI keychain. Default `--oauth` output stays
  `{type: 'http', url, tools: ['*']}`.
- CLI `config` (`src/index.ts` root and console mirror): help lists the new
  flags; secret flags are rejected before rendering.
- Docs: `console/docs/hosts/copilot-cli.md` (headless section, example JSON,
  `oauth-clients.json`, Copilot CLI 1.0.124+ for `oauthScopes` / 1.0.125+ for
  refresh, keychain rule, other hosts), `console/docs/hosts/README.md`,
  `console/docs/doctor.md`, `console/README.md` env row 392
  (`AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1`, `oauth-clients.json`,
  `client_secret_hash`/`jwks`, `mcp:call`, minimum Copilot version).
- `console/CHANGELOG.md`: R146 entry under `## 0.1.72 - 2026-12-16`.
- Tests only in existing files: `agent-env-mcp-server/scripts/doctor-config.test.mjs`
  (2 new tests, extended `config` test) and `verify-install.mjs` (3 new checks);
  no new suite.

## Contract mapping (L2)

- Copilot CLI headless plan/snippet:
  `{type:"http",url,tools:["*"],oauthGrantType:"client_credentials",oauthPublicClient:false,oauthScopes:["mcp:call"],oauthClientId:"ci-copilot"}`.
- Default OAuth without `--auth`: identical to before (asserted with
  `deepEqual` on a fresh project; no grant fields anywhere in output).
- Secret never in file/argument/log: `--oauth-client-secret super-secret-value`
  and `--token aenv_secret_value` exit 1 and the values are absent from stdout
  and stderr; applied file has no `client_secret`, token or `Authorization`,
  mode `0600`, backup `mcp.json.bak` mode `0600` with the previous content,
  other `mcpServers` entries untouched, second `--apply` returns `unchanged`.
- Other hosts: `codex`, `claude-code`, `gemini-cli` dry-run prints the matching
  login note and no secret.
- Server side (R136, already present): `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1`
  and `$AGENT_ENV_HOME/oauth-clients.json` with `client_id`,
  `client_secret_hash` (or `jwks`), `scopes`, `resource`, `enabled`.

## Verification run locally

All after rebasing on `origin/main` at `688cc35` (R144):

| Check | Result |
| --- | --- |
| `cd agent-env-mcp-server && npm run build` | exit 0 |
| `cd agent-env-mcp-server && node --test scripts/doctor-config.test.mjs` | 12 passed, 0 failed (includes 2 new R146 tests; 19.9 s) |
| `cd agent-env-mcp-server && npm test` (`build`, `test:gate`, `verify:registry`, `verify:docs`, `smoke`) | exit 0; `555 passed, 0 failed` |
| `cd agent-env-mcp-server && npm run verify:install` | exit 0; `all checks passed against the installed tarball` (3 new R146 checks) |
| `cd console && npm run lint` (`tsc --noEmit`) | exit 0 |
| `cd console && npm run typecheck` (`tsc --noEmit`) | exit 0 |
| `cd console && npm run build` | exit 0 (`dist-server/` wrote server/stdio bundles) |
| root `npm run check:facts` | exit 0: `facts match: 0.1.72 with 385 tools in 52 groups, 88 test suites, 7 client profiles (github main)` |
| `cd console && npm run security:scan` (after the last rebase) | exit 0; `high=0 medium=73 files=281 packages=391 report=docs/proof-security/dependency-scan.md`; fresh report committed (source lines 153421 -> 153541) |
| `cd console && npm test` | Not completed inside the 5-minute command window on this VM; reached `PASS OAuth ...` and the tail showed passing security/OAuth suites, then the command was stopped by the sandbox timeout. CI runs the full console suite. |

Additional note: `console/p3/note.txt` was already an untracked workspace file
before R146; it is not staged or included.

## CI

Commit `24db39f` (R146, base `688cc35` R144): all 23 of 23 check runs on
GitHub Actions finished `success` (no failures, no skipped, no red memory/start
budget gate; the `Console widths` job finished last). The commit was then
rebased on `e82a458` (R145, concurrent push) and this proof section was
committed on top; the follow-up CI run covers R146 together with R145.
