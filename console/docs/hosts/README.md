# Host configurations for MCP-AIO

Every host connects to the same remote MCP endpoint. **OAuth is the default**:
the host gets the `https://your-server.example/mcp?profile=gateway` URL, opens the
browser consent page, and no token is pasted into a command or committed file.
The operator Bearer token remains an explicit fallback, always referenced as an
environment variable, never stored as a value. The recommended and generated
default is `gateway`, which exposes five tools: four meta-tools (`tool_search`,
`tool_describe`, `tool_dispatch`, `code_mode_exec`) plus `submit_feedback`, and
2,533 measured schema tokens; `tool_search`, `tool_dispatch` and
`code_mode_exec` are the working calls. The server selects the profile with the
`?profile=gateway` query parameter (or the `X-MCP-Profile: gateway` header).

- Endpoint: `https://your-server.example/mcp?profile=gateway`
- Auth: OAuth 2.1 first (see below); fallback header `Authorization: Bearer <aenv_token>`
- Fallback token: create it in the console (Agents / Tokens) or with
  `POST /api/tokens`, needs the `mcp:call` scope, and lives in `AENV_TOKEN`,
  never in a committed file.
- Profile lock: a token can be locked to a profile or a group list. The server
  then clamps the requested profile and sends `X-MCP-Token-Policy-Clamped: true`.
- Agent skill: hosts that scan project skill folders load
  `.agents/skills/mcp-aio/SKILL.md` on launch (Claude Code loads
  `.claude/skills/mcp-aio/SKILL.md`). Hosts with the Skills extension get the
  same skill from the server as `skill://mcp-aio/mcp-aio/SKILL.md`. No manual
  copy is needed; see [../agent-skill.md](../agent-skill.md).

## Which profile to connect (R447, measured 2026-12-22)

**Every tool the host lists is paid for before the first question.** The host
loads the whole `tools/list` into the model context before the conversation
starts, whether or not any tool is called. The default `gateway` is best for
hosts with a small context budget or for routed discovery; use this table:

| Profile | Connect it when | Tools | Pages | JSON chars | Est. tokens | Description chars |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `gateway` | Hosts with a small context budget, or routed discovery | 5 | 1 | 9080 | 2270 | 1538 |
| `minimal` | Daily coding work with the smallest useful core set | 22 | 1 | 45836 | 11459 | 5090 |
| `coding` | Daily coding work: files, tests and sandboxes | 40 | 1 | 77194 | 19299 | 10345 |
| `orchestrator` | Multi-step work across tasks and agents | 62 | 1 | 140746 | 35187 | 16482 |
| `research` | Research: search, RAG, web and sources | 181 | 1 | 330190 | 82548 | 53760 |
| `ops` | Operations, hosting and governance | 229 | 1 | 417610 | 104403 | 68231 |
| `full` | Only when a host really needs everything | 397 | 1 | 733947 | 183487 | 114630 |

Measured 2026-12-22 from the real `/mcp` `tools/list`; token estimate is
`ceil(jsonChars / 4)`. Reproduce with
`cd console && npx tsx scripts/profile-token-cost.mts --write` (all profiles)
or one profile with the profile flag
`npx tsx scripts/profile-token-cost.mts --profile gateway` (the full
`npx tsx scripts/agent-ux-bench.mts` run also refreshes the report). Full table
and site JSON: [../profile-token-cost.md](../profile-token-cost.md) and
[../../../src/profile-token-cost.generated.json](../../../src/profile-token-cost.generated.json).

**Downside of `gateway`:** it needs `tool_search` called first, so it costs one
extra round trip per unfamiliar tool.

## Checking an existing host config (R469 / T194)

VS Code and GitHub Copilot moved MCP configs to `.mcp.json` or
`~/.copilot/mcp-config.json` under the `mcpServers` key; the old `.vscode/mcp.json`
`servers` key belongs to the Local harness removed in February 2027. Pass one
or more **workspace-relative** config paths (at most 10) to `env_check` and it
adds a read-only `clientConfigCheck` block without writing files or using the
network:

```json
{ "name": "env_check", "arguments": { "clientConfigPaths": [".vscode/mcp.json", ".mcp.json"] } }
```

It reports, never echoing values:

- `stale_servers_key` when the config still uses `servers` instead of `mcpServers`;
- `unsupported_input_variable` for `${input:...}` variables VS Code does not resolve
  in MCP configs, and `unsupported_env_file` for `envFile` entries;
- `duplicate_server_name` for names repeated (case-insensitive) across or inside
  `mcpServers` / `servers`;
- `likely_plaintext_secret` for token-like values in env/args/headers/URLs, with a
  masked match such as `ghp_AB…[REDACTED]` and the field path only;
- `not_found`, `outside_allowed_roots` (workspace/sandbox confinement, including
  symbolic links), `too_large` over 256 KiB and JSON `parse_error`.

Paths outside the allowed workspace/sandbox roots are refused. Local rules only:
a clean result is not proof that a file has no secrets. This keeps 0 new tools
(391 in 53 groups).

## Opt-in QA mode (R466 / T191, dated 2026-12-22)

The extended verification tools are **opt-in**: set `AGENT_ENV_EXTENDED_VERIFY=1`
(or `AGENT_ENV_EXTENDED_WORKFLOWS=1`) in the server process to add the 11
`verify_*` tools plus three workflow tools and `tool_recommend_plan`. The
default surface stays 400 tools in 53 groups. See
[../qa-mode.md](../qa-mode.md) for the host environment example, the exact tool
list and the limits: some checks run local commands or open Chromium/HTTP, and
`verify_accessibility` is a DOM rule check, not full axe-core.

## GitHub MCP recipe (R459 / T184, dated 2026-12-22)

To connect the official remote GitHub MCP Server as a bridged upstream, use the
dated operator recipe [github-mcp-recipe.md](github-mcp-recipe.md). It covers
narrow toolset selection with `/x/{toolset}` URLs and the `X-MCP-Toolsets`
header (including why `mcp_bridge_add` can send only its single auth header),
when `/readonly` is the right default, putting the OAuth token or PAT in
SecretStore only, untrusted issue and PR text, and `mcp_bridge_audit` followed
by `mcp_bridge_sync` and `mcp_bridge_repin` when a change is expected. This is
operator guidance, not a built-in GitHub connector, and it adds no MCP tools.

## Install matrix

`console/scripts/install-matrix.mjs` tests the same rows from a throwaway
directory with an empty npm cache, and the `Host install matrix` CI job runs it
on every push. The table below is checked against the script's generated table,
so this claim and the test cannot drift.

<!-- install-matrix:start -->
| Target | Local command | Remote URL | Config format |
| --- | --- | --- | --- |
| npx | npx -y mcp-aio@0.1.73 --help | - | npm/npx |
| docker | docker run --rm mcp-aio-console:ci --help | - | docker |
| claude-code | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| codex | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | TOML |
| cursor | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| vscode | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| windsurf | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| gemini-cli | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| copilot-cli | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| goose | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | YAML |
| inspector | npx @modelcontextprotocol/inspector --cli --transport http --server-url https://your-server.example/mcp?profile=gateway --method tools/list | https://your-server.example/mcp?profile=gateway | CLI |
| claude-desktop | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| zed | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| continue | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| hermes | - | https://your-server.example/mcp?profile=gateway | YAML |
| kiro | - | https://your-server.example/mcp?profile=gateway | JSON |
| openclaw | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| opencode | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| antigravity | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | JSON |
| grok-build | node console/dist-server/stdio.mjs --profile gateway | https://your-server.example/mcp?profile=gateway | TOML |
| postman | - | https://your-server.example/mcp?profile=gateway | app/portal |
| microsoft-365-copilot | - | https://your-server.example/mcp?profile=gateway | app/portal |
<!-- install-matrix:end -->

The local command column is `node console/dist-server/stdio.mjs --profile gateway`
for hosts that generate a stdio entry. Hermes, Kiro, Postman and Microsoft 365
Copilot generate remote or portal entries and have no local command in this
matrix. The `npx` row runs `npx -y mcp-aio@0.1.73 --help`; because `mcp-aio@0.1.73`
is not published on npm yet (E404), the script also runs the same clean npx
flow against the packed local server tarball and records both results in the
proof. The `Host install matrix` job builds the console image itself when Docker is available and runs the Docker rows for real: `docker run --rm mcp-aio-console:ci --help`, a real container start, and `/mcp` `tools/list` for all 7 profiles. The check compares the image with the local build: both must report **400 tools in 53 groups**, and all 7 prefix hashes (SHA-256 of the ordered `tools/list` per profile) must match. `console/scripts/docker-parity.sh` is the same check for a machine with Docker; `--dry` prints the local values and the Docker plan without calling Docker. The Docker rows skip only on a runner without a Docker daemon, and the log says so. When Docker is present, a missing image or a different result fails the job.

## Agent setup: one command that detects the host

The CLI installer detects an installed host from its command or an explicit
config path, prefers the OAuth URL, and writes nothing unless `--apply` is
passed. From a checkout (`agent-env-mcp-server/` built with `npm run build`):

```sh
node dist/index.js setup --print --json                 # no host needed: candidates
node dist/index.js setup --host cursor --apply --json   # merge remote OAuth entry
node dist/index.js setup --host codex --dry-run         # default: plan only
node dist/index.js doctor --host cursor                 # entry present? endpoint answers?
```

From the console checkout or Docker image the same CLI is behind
`console/bin/entrypoint.mjs`:

```sh
node console/bin/entrypoint.mjs setup --print --json
docker run --rm -v "$PWD:/work" -w /work mcp-aio-console:ci setup --host cursor --apply --json
```

`npx agent-env-mcp-server ...` works only after the npm release is published
(the package is not on npm yet); until then use `node dist/index.js` from
`agent-env-mcp-server/` or `node console/bin/entrypoint.mjs` from the console.
`setup` supports `--host claude-code|codex|cursor|vscode|windsurf|gemini-cli|copilot-cli|goose|inspector|claude-desktop|zed|continue|hermes|kiro|openclaw|opencode|antigravity|grok-build|postman|microsoft-365-copilot`,
`--scope project|user`, `--profile gateway` (default; other profiles only when
passed explicitly), `--url <https://...>`, `--config <path>`, `--print`,
`--json`, `--dry-run` (default) and `--apply`/`--write`. It recognizes both
`mcp-aio` and the older `agent-env` entry, keeps other servers, makes a 0600
backup before writing, and never writes a token value. Devin Desktop (formerly
Windsurf; host id `windsurf`, aliases `devin`, `devin-desktop`) merges the
documented `~/.config/devin/mcp_config.json` (user) or `.devin/mcp_config.json`
(project); `--config <path>` or `DEVEN_CONFIG` (`WINDSURF_CONFIG` is still
accepted) overrides the path.

R403 write-plan coverage (measured by `console/scripts/clean-machine.mjs`, proof
in [../proof/r403-host-write-plans.md](../proof/r403-host-write-plans.md)): **18 of
20** hosts have a write plan — **12 direct merge** (`codex`, `cursor`,
`windsurf`, `goose`, `inspector`, `claude-desktop`, `zed`, `continue`, `hermes`,
`kiro`, `antigravity`, `grok-build`) and **6 host CLI** (`claude-code`, `vscode`,
`gemini-cli`, `copilot-cli`, `openclaw`, `opencode`). The remaining **2** have no
local MCP config file and state a specific manual reason: `postman` (add an MCP
request by hand in the Postman app) and `microsoft-365-copilot` (add the server
by hand in Copilot Studio). `env_overview.manualSetup` prints one manual line for
each of those two.

New in R149: `setup` and `doctor --host` also cover Claude Desktop
(`claude_desktop_config.json`, `mcpServers`), Zed (`settings.json`,
`context_servers`), Continue (`~/.continue/config.json`, `mcpServers`) and
Hermes Agent (`~/.hermes/config.yaml`, `mcp_servers` YAML). Detection uses the
config path or its directory, and `hermes` also detects the `hermes` command in
`PATH`. Those hosts are user-level; `--config <path>` overrides the path.
Hermes defaults to `auth: oauth` and merges YAML while keeping other servers,
top-level keys and comments (inline mappings or tab indentation are refused
with a clear error rather than overwritten). The token variant is explicit:
`--auth token` (or `--token-env VAR`) writes only the `Bearer ${AENV_TOKEN}`
(or `${VAR}`) reference, never a literal token; `--auth token` is rejected for
other hosts. `setup` never runs interactive `hermes mcp add`; it prints the
command (`hermes mcp add mcp-aio --url ... --auth oauth` and `hermes mcp login
mcp-aio`) in `notes`. Hermes OAuth over SSH works by pasting the redirect URL;
Hermes rejects URL-mode elicitation. See [hermes.md](hermes.md),
[claude-desktop.md](claude-desktop.md), [zed.md](zed.md) and
[continue.md](continue.md).

New in R178: `kiro` (Kiro IDE and CLI; aliases `kiro-cli`, `kiro-ide`) merges
`mcpServers` JSON in `~/.kiro/settings/mcp.json` (user) or
`.kiro/settings/mcp.json` (workspace; workspace wins on the same name) and is
detected from the config path or directory or the `kiro-cli` command in `PATH`.
The remote entry is `{ "url", "headers" }`: OAuth writes only `url`; the token
variant writes `Authorization: "Bearer ${AENV_TOKEN}"` (or the `--token-env`
variable) and the variable must be approved in Kiro's **Mcp Approved Env Vars**.
`--auth client-credentials` is accepted for Kiro CLI 3.10.1+ and the CLI step
(with the client secret entered in `/mcp`, never in `mcp.json`) appears in
`notes`. Kiro hot-reloads `mcp.json` on save. See [kiro.md](kiro.md).

OAuth is the default and unchanged. For a headless machine client, pass
`--auth client-credentials --oauth-client-id <id> --oauth-scopes "mcp:call"`
(or `--headless`; scopes default to `mcp:call`). For `copilot-cli` the installer
writes `oauthGrantType: "client_credentials"`, `oauthPublicClient: false`,
`oauthScopes` and `oauthClientId` and forces a JSON file merge; Copilot CLI
1.0.124+ is required for `oauthScopes` (1.0.125+ for connection refresh).
Enable `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1` and add the client to
`$AGENT_ENV_HOME/oauth-clients.json` (`client_id`, `client_secret_hash` or
`jwks`, scopes). The secret stays in the Copilot CLI keychain (or the server
only stores `client_secret_hash`), never in the host config, an argument or a
log; `setup` rejects `--oauth-client-secret`, `--token`, `--header` and similar
secret arguments. For `codex`, `claude-code` and `gemini-cli` the installer
only prints the login step in `notes` (`codex mcp login
--oauth-client-registration auto|cimd|dcr`, `authServerMetadataUrl` for Claude
Code, `/mcp auth` for Gemini CLI) and writes no secret. See
[copilot-cli.md](copilot-cli.md#headless-oauth-client_credentials-ci-and-machines).

| Host | File | Config format | OAuth / token notes | Generator |
| --- | --- | --- | --- | --- |
| Claude Code | [claude-code.md](claude-code.md) | `.mcp.json` (`mcpServers`), `claude mcp add` | Requires `"type": "http"`; OAuth first, `${AENV_TOKEN}` only in the fallback header. | `config claude-code` |
| Codex | [codex.md](codex.md) | `~/.codex/config.toml` (`[mcp_servers.mcp-aio]`) | Streamable HTTP with OAuth; fallback `bearer_token_env_var = "AENV_TOKEN"`. | `config codex` |
| Cursor | [cursor.md](cursor.md) | `.cursor/mcp.json` (`mcpServers`) | Remote entry uses `url`; OAuth first, `${env:AENV_TOKEN}` only in the fallback header. | `config cursor` |
| VS Code | [vscode.md](vscode.md) | `.vscode/mcp.json` (`servers`) or workspace `.mcp.json` (`mcpServers`) | `type: "http"`; OAuth first, input variable in the fallback header. | `config vscode` |
| Windsurf (Devin Desktop) | [windsurf.md](windsurf.md) | `~/.config/devin/mcp_config.json` or `.devin/mcp_config.json` (`mcpServers`) | Uses `serverUrl`; setup direct merge for user or project scope. | `config windsurf` |
| Gemini CLI | [gemini-cli.md](gemini-cli.md) | `.gemini/settings.json` (`mcpServers`) | `httpUrl` is Streamable HTTP; OAuth first, `${AENV_TOKEN}` fallback. | `config gemini-cli` |
| GitHub Copilot CLI | [copilot-cli.md](copilot-cli.md) | `~/.copilot/mcp-config.json` or `.github/mcp.json` (`mcpServers`) | OAuth first; the entry needs `tools`. Headless `client_credentials` needs Copilot CLI 1.0.124+ and `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1`; secret stays in the Copilot keychain. | `config copilot-cli` (`--auth client-credentials` or `--headless`) |
| Goose | [goose.md](goose.md) | `~/.config/goose/config.yaml` (`extensions`) | Remote extension `type: streamable_http`, OAuth first. | `config goose` |
| MCP Inspector | [inspector.md](inspector.md) | `~/.mcp-inspector/mcp.json` (`mcpServers`, `streamable-http`) | Setup direct merge for user scope; `--config` is read-only. OAuth/DPoP/EMA, no `client_credentials` grant (2.19.0/2.20.0); default protocol era `legacy`. | `config inspector` |
| Claude Desktop | [claude-desktop.md](claude-desktop.md) | `claude_desktop_config.json` (`mcpServers`; Linux `~/.config/Claude/`) | OAuth first or Bearer fallback; `setup`/`doctor` merge JSON. | `config claude-desktop` |
| Zed | [zed.md](zed.md) | Zed `settings.json` (`context_servers`; `~/.config/zed/`) | OAuth first or Bearer fallback; `setup`/`doctor` merge JSON. | `config zed` |
| Continue | [continue.md](continue.md) | `~/.continue/config.json` (`mcpServers`) | OAuth first or Bearer fallback; `setup`/`doctor` merge JSON. | `config continue` |
| Hermes Agent | [hermes.md](hermes.md) | `~/.hermes/config.yaml` (`mcp_servers`) | YAML remote entry with `auth: oauth` (default); explicit token variant uses `headers.Authorization: "Bearer ${AENV_TOKEN}"`; `setup` merges YAML, `--config` for profiles. | `config hermes` (`--auth token` for the explicit token variant) |
| Kiro | [kiro.md](kiro.md) | `~/.kiro/settings/mcp.json` or `.kiro/settings/mcp.json` (`mcpServers`) | Remote entry `{ url, headers }`; OAuth first (browser sign-in), token variant uses `Authorization: "Bearer ${AENV_TOKEN}"` with the variable approved in Kiro; `setup` merges JSON, `--auth client-credentials` for Kiro CLI 3.10.1+ (secret entered in `/mcp`). | `config kiro` |
| OpenClaw | [openclaw.md](openclaw.md) | `~/.openclaw/openclaw.json` or `OPENCLAW_CONFIG_PATH` (JSON5, `mcp.servers`) | Setup host CLI plan (`openclaw mcp add ... --transport streamable-http --auth oauth`); OAuth first, fallback `Bearer ${AENV_TOKEN}`. Legacy 2025-11-25 runtime. | `config openclaw` (prints snippet) |
| OpenCode | [opencode.md](opencode.md) | `~/.config/opencode/opencode.json(c)` or project `opencode.json(c)`, V2 `mcp.servers` | Setup host CLI plan (`opencode mcp add`, `--global` for user); does not rewrite JSONC. Protocol `auto`; OAuth first, fallback `Bearer ${env:AENV_TOKEN}`. | `config opencode` (prints snippet) |
| Google Antigravity | [antigravity.md](antigravity.md) | `~/.gemini/config/mcp_config.json` (`mcpServers`, `serverUrl`) | Protocol `auto`; OAuth first, fallback `Bearer ${AENV_TOKEN}`; MCP Apps renders in the App 2.34.0+. | `config antigravity` |
| Grok Build | [grok-build.md](grok-build.md) | `.grok/config.toml` or `~/.grok/config.toml` (`[mcp_servers.mcp-aio]`) | Legacy 2025-11-25; OAuth uses CIMD on 2.0.9+, fallback `bearer_token_env_var = "AENV_TOKEN"`. | `config grok-build` |
| Postman | [postman.md](postman.md) | No local MCP config file; add an MCP request in the Postman app | Write plan: **none** (portal/app only). `postman mcp` CLI only inspects and stores OAuth sign-ins. Protocol `auto`; OAuth first (CIMD in the app, DCR in the CLI), Bearer fallback. | `config postman` (prints connection) |
| Microsoft 365 Copilot | [microsoft-365-copilot.md](microsoft-365-copilot.md) | No local `mcpServers` file; Copilot Studio portal or agent/plugin manifest | Write plan: **none** (portal only). Add by hand in Copilot Studio (**Tools > Add a tool > New tool > Model Context Protocol**). Streamable HTTP only; OAuth 2.1 or Microsoft Entra ID SSO (not EMA); protocol era unknown, so stateless-era extensions are not promised. | `config microsoft-365-copilot` (prints portal notes) |

Host extension support was checked against the [MCP client matrix](https://modelcontextprotocol.io/extensions/client-matrix), the December 2026 host releases, host docs and the mcpclients.dev audit on 2026-12-18 (R209 filled the eight rows that had `unknown`). Claude Code, Codex and Devin Desktop were rechecked on 2026-12-19 (Claude Code 2.1.353 MCP skills GA and hook/sign-in defaults, Codex 0.179.0 MCP tools restored after a temporary HTTP startup failure, Devin identity-header connection note). Rows were re-read against their own release pages and changelogs on 2026-12-21 (R410 / T133): Goose 1.64.0, VS Code 1.151.1, Copilot CLI 1.0.129, OpenClaw 2026.12.17, OpenCode 2.6.4 (skills yes), Antigravity CLI 1.6.1, Codex lazy stdio start (0.172.0) and Claude Code 2.1.353 app-only tools; unverified claims carry a reason. The full table, protocol eras, unknown cells with reasons and known bugs are in [../host-matrix.md](../host-matrix.md); every host page below has a Host support section with the same row. Includes Kiro Client Credentials for Kiro CLI 3.10.1+ and Copilot CLI Client Credentials 1.0.124+; Inspector has no `client_credentials` grant and defaults to the `legacy` protocol era, see [inspector.md](inspector.md).

### Refresh checklist (older than 45 days)

The host matrix keeps 20 hosts. Each row may carry an optional `checkedAt`
date, a `coversThrough` date (the newest host release date the row claims to
cover), an optional `unverifiedReason` and `unknownReason`; without a row date,
the global date in `HOST_MATRIX_CHECKED` is the fallback.
`console/tests/host-smoke.test.ts` checks the global date and every row date
(ISO format, real date, not in the future), fails with one message when a row
with `coversThrough` is dated older than that claimed coverage date (R410),
rejects an `unknown` cell or era without a reason in `unknownReason` (or
`protocolNote`), and warns when a row is older than **45 days** (set
`HOST_MATRIX_FRESHNESS_STRICT=1` to fail instead). To refresh:

- Read the host's **official changelog**.
- Check the **MCP extension client matrix** and the host's client/extension
  docs.
- Run **one smoke** for a new host or a changed surface.
- Write `checkedAt` on the refreshed row (or the new global date in
  `HOST_MATRIX_CHECKED` when all rows are refreshed), update the matching date
  in [../host-matrix.md](../host-matrix.md) and the host page heading, then run
  the host smoke.

See the full checklist in [../host-matrix.md](../host-matrix.md#refresh-checklist-rows-older-than-45-days).

### Local stdio config generator

`config <host>` prints a ready local `stdio` snippet with `--profile gateway`
and a `_comment` that explains widening to `--profile coding` or
`--profile full`. Add `--oauth` (or `--remote`) for the remote URL + OAuth
variant; add `--token-env AENV_TOKEN` only when the fallback environment
reference is wanted. For `hermes`, `config hermes --oauth` prints `auth: oauth`
by default, and `config hermes --oauth --auth token` (or `--token-env
AENV_TOKEN`) prints the explicit `${AENV_TOKEN}` header variant. For
`copilot-cli`, add `--auth client-credentials
--oauth-client-id <id>` (or `--headless`) and optional `--oauth-scopes "mcp:call"`
to print the headless entry with `oauthGrantType`, `oauthPublicClient: false`,
`oauthScopes` and `oauthClientId`; the default OAuth output stays unchanged.
The generator is documented in
[doctor.md](../doctor.md), together with `doctor` and `setup`. Every JSON
snippet is named `mcp-aio`, runs `node` on the built entry point
`agent-env-mcp-server/dist/index.js`, and sets `AGENT_ENV_HOME` and
`AGENT_ENV_WORKSPACE_DIR` to the resolved paths. `config hermes` prints a YAML
`mcp_servers` entry (`url` + `auth: oauth` by default; token header only with
`--auth token` or `--token-env`). `config kiro` prints the `mcpServers` JSON
entry (`url` only by default; `headers.Authorization` with `--token-env`).
An unknown host prints the list of all twenty available hosts.

Run it from a built checkout with `node dist/index.js config <host> ...`, from
the console with `node console/bin/entrypoint.mjs config <host> ...`, or via
`npx agent-env-mcp-server config <host> ...` after the npm release is published.

| Host | Generator command | Where it goes | Top-level key |
| --- | --- | --- | --- |
| Claude Code | `config claude-code` | `.mcp.json` | `mcpServers` |
| Codex | `config codex` | `~/.codex/config.toml` | `mcp_servers` (TOML) |
| Cursor | `config cursor` | `.cursor/mcp.json` | `mcpServers` |
| VS Code | `config vscode` | `.vscode/mcp.json` | `servers` |
| Devin Desktop (`windsurf`) | `config windsurf` (aliases `devin`, `devin-desktop`) | `~/.config/devin/mcp_config.json` or `.devin/mcp_config.json` | `mcpServers` |
| Gemini CLI | `config gemini-cli` | `.gemini/settings.json` | `mcpServers` |
| GitHub Copilot CLI | `config copilot-cli` | `.github/mcp.json` or `~/.copilot/mcp-config.json` | `mcpServers` |
| Goose | `config goose` | `~/.config/goose/config.yaml` | `extensions` (YAML) |
| MCP Inspector | `config inspector` | `~/.mcp-inspector/mcp.json` (setup; `config` prints CLI command) | `mcpServers` |
| Claude Desktop | `config claude-desktop` | `claude_desktop_config.json` | `mcpServers` |
| Zed | `config zed` | Zed `settings.json` | `context_servers` |
| Continue | `config continue` | `~/.continue/config.json` (`mcpServers`) | `mcpServers` |
| Hermes Agent | `config hermes` (`--oauth --auth token` for token) | `~/.hermes/config.yaml` | `mcp_servers` (YAML, default `auth: oauth`) |
| Kiro | `config kiro` | `~/.kiro/settings/mcp.json` or `.kiro/settings/mcp.json` | `mcpServers` (remote `url`, fallback `headers`) |
| OpenClaw | `config openclaw` | `~/.openclaw/openclaw.json` (setup plans `openclaw mcp add`; `config` prints `mcp.servers` snippet) | `mcp.servers` |
| OpenCode | `config opencode` | `opencode.jsonc` / `opencode.json` (V2 `mcp.servers`) | `mcp.servers` |
| Google Antigravity | `config antigravity` | `~/.gemini/config/mcp_config.json` | `mcpServers` (`serverUrl`) |
| Grok Build | `config grok-build` | `~/.grok/config.toml` or `.grok/config.toml` | `mcp_servers` (TOML) |
| Postman | `config postman` | no config file (app UI / CLI) | — |
| Microsoft 365 Copilot | `config microsoft-365-copilot` | no config file (Copilot Studio portal / manifest) | — |

R227 adds six 2026 hosts (`openclaw`, `opencode`, `antigravity`, `grok-build`,
`postman`, `microsoft-365-copilot`) and renames Windsurf to Devin Desktop in
the docs and labels while keeping the `windsurf` host id. `setup` writes
antigravity (`~/.gemini/config/mcp_config.json`, `mcpServers` with `serverUrl`)
and grok-build (`.grok/config.toml` / `~/.grok/config.toml`, TOML
`[mcp_servers.mcp-aio]`) files. R403 adds direct merge for windsurf and
inspector, and host CLI plans for openclaw (`openclaw mcp add`) and opencode
(`opencode mcp add`); postman and microsoft-365-copilot stay manual with no
local config file and specific one-line instructions in `env_overview`.
Numbers: 18/20 hosts with a write plan, 2 without (proof
[../proof/r403-host-write-plans.md](../proof/r403-host-write-plans.md)). Every host has a page in `console/docs/hosts/` with a
`Host support (<checked date>)` section (Claude Code, Codex and Devin Desktop
show 2026-12-19; all other rows show the global 2026-12-18 date). See
[../host-matrix.md](../host-matrix.md).

### Connection notes outside the matrix (checked 2026-12-19)

These are not matrix host rows; the host count stays 20.

- **Claude Enterprise MCP tunnels (GA 2026-12-16):** connect Claude to MCP
  servers inside a private network without a public endpoint. Our hosted
  endpoint is public, so the steps in [claude.md](claude.md) do not change; use
  a tunnel only for an internal MCP server.
- **Claude platform (2026-12-18):** the MCP connector returns images from MCP
  tools in beta with `mcp-client-2026-11-21`; TLS certificates for the Claude
  API, Claude Console and claude.ai move to P-385 keys (enable TLS 1.3 or
  P-385 if your client or proxy uses TLS 1.2 without P-385; check certificate
  pins); auto mode requires server-side safety checks from 2027-02-16
  (Claude Code 2.1.345+, Claude Desktop 19.9903.1+; gateways must pass
  requests and responses unchanged). See [claude.md](claude.md) for details;
  Claude Desktop stays verified at 18.35363.2 because 19.39161.1 was not probed.
- **Google Workspace Studio (2026-12-17/18):** approval history and saved
  "Always allow" permissions (saved permissions expire after 90 days),
  read/list/search for personal accounts without confirmation prompts, and new
  MCP tools for Google Tasks and Google Chat. Not a matrix host; no host id or
  setup path was checked.
- **Cloudflare MCP server portals (2026-12-18):** Events push delivery through
  `events/list` and `events/stream`, and Skills pass-through since 2026-12-14.
  A portal is a gateway, not a client host.

### Per-row fields

Host entries accept optional `checkedAt` (ISO date) and `unknownReason`. The
global `HOST_MATRIX_CHECKED` date remains the fallback; the freshness test uses
the row date when present. An `unknown` cell or default era needs a concrete
reason in `unknownReason` or the host protocol note.

## Authentication: OAuth 2.1 or an operator Bearer token

Both paths issue the same `TokenStore` records (`aenv_...`), so a token with the
same scopes has the same access. Every `/mcp` call needs `mcp:call`; on the
`gateway` and `minimal` profiles `mcp:write` (or `POST /api/mcp/elevate`) allows
write tools, and `admin` grants every right.

### OAuth variant (automatic browser flow)

Clients that support OAuth discovery connect without pasting a token:

1. The client reads `/.well-known/oauth-protected-resource` (`resource` =
   `https://your-server.example/mcp`, `authorization_servers` = the console origin) and
   `/.well-known/oauth-authorization-server` (real `authorization_endpoint`,
   `token_endpoint`, `registration_endpoint`,
   `client_id_metadata_document_supported: true`,
   `scopes_supported` `mcp:call`, `mcp:write`, `admin`, PKCE `S256` only).
2. The client identifies itself in one of two ways. With **CIMD** it sends an
   HTTPS URL as `client_id`; the console fetches that JSON metadata document
   (HTTPS only, no redirects, private/metadata addresses blocked, timeout and
   5 KiB limit), validates `client_id`, `client_name`, `redirect_uris` (HTTPS
   or HTTP loopback; HTTP loopback accepts any port at the request, RFC 8252,
   same host/path/query, R169), `grant_types`/`response_types` and
   `token_endpoint_auth_method` (`none` or `private_key_jwt` with `jwks` or
   an HTTPS `jwks_uri` fetched with the same SSRF/size/timeout guards; such a
   client authenticates `authorization_code` and `refresh_token` with
   `client_assertion`), and caches it (5 min policy TTL maximum, 100 entries,
   shortened or skipped by `Cache-Control`/`Expires`).
   With **DCR** it registers itself at `POST /oauth/register` (RFC 7591 public
   client, no `client_secret`; redirect URIs must be HTTPS or HTTP loopback and
   are matched exactly (except the port of an HTTP loopback URI, R169);
   optional `application_type` is validated as `native`
   for HTTP loopback redirect URIs or `web` for HTTPS redirect URIs, and older
   clients that omit it stay accepted; registration is capped by
   `AGENT_ENV_OAUTH_MAX_CLIENTS`, default 50, and rate-limited to 10 per 15
   minutes per IP). CIMD stays the default and DCR stays as the fallback when a
   client does not support CIMD. The kill switch
   `AGENT_ENV_OAUTH_CIMD_ENABLED=0` disables CIMD and sets
   `client_id_metadata_document_supported: false`; DCR still works.

   **Enterprise-Managed Authorization / ID-JAG (R115)** is off by default.
   Set `AGENT_ENV_OAUTH_IDJAG_ENABLED=1`, list the trusted IdP issuers in
   `AGENT_ENV_OAUTH_IDJAG_ISSUERS` and point `AGENT_ENV_OAUTH_IDJAG_JWKS_URL`
   at their HTTPS JWKS (or use the per-issuer default
   `<issuer>/.well-known/jwks.json`). The client then posts an ID-JAG to
   `POST /token` with `grant_type=urn:ietf:params:oauth:grant-type:token-exchange`,
   `subject_token`, `subject_token_type=urn:ietf:params:oauth:token-type:id-jag`
   (or the profile's `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer`
   with `assertion`), a registered DCR or CIMD `client_id`, and an optional
   narrower `scope`. Only RS256/ES256 signatures from the trusted issuer's
   JWKS are accepted; `iss`, `aud`, `exp`/`nbf`/`iat`, `jti` and `sub` are
   checked, a replayed `jti` is refused, unknown scopes are rejected, and the
   trace gets `oauth_idjag` events with `iss`, `sub`, a short `jti` hash, mapped
   scopes and result but never the token, signature or secrets. The issued
   `aenv_` token lives in `TokenStore` with TTL capped by the JWT `exp` and the
   server policy, so it appears in the token list and revokes like any token.
   JWKS fetches use the same HTTPS-only, no-redirect, DNS-pinned, private/
   loopback/link-local/metadata-blocked, timeout/size/cache guards as CIMD.
   Discovery advertises `authorization_grant_profiles_supported:
   ["urn:ietf:params:oauth:grant-profile:id-jag"]` and the two ID-JAG grant
   types only while the feature is enabled; disabling it returns
   `unsupported_grant_type` for both grants and removes those metadata fields.

   **DPoP for every OAuth grant (R122, R145)** is off by default
   (`AGENT_ENV_OAUTH_DPOP_ENABLED=0`). When enabled, a token exchange for
   `authorization_code`, `refresh_token`, `client_credentials` or ID-JAG with a
   valid `DPoP` proof header (`typ: dpop+jwt`; ES256/RS256/PS256/EdDSA only;
   `htm`, `htu`, `iat` and single-use `jti` checked) binds the issued token to
   the RFC 7638 `jkt` thumbprint of the proof's public `jwk` and answers with
   `token_type: "DPoP"`. Without a proof the exchange still returns a Bearer
   token unless `AGENT_ENV_OAUTH_DPOP_REQUIRED=1`. A refresh token bound to
   `jkt` keeps that binding on rotation and rejects a missing proof, a
   different key or a replayed `jti` with `invalid_dpop_proof`. A bound
   non-admin token must send a fresh `DPoP` proof with `ath` (base64url
   SHA-256 of the token), `htm` and `htu` on every `/mcp` and console API
   request; missing proof or `ath` returns 401 with `WWW-Authenticate: DPoP`
   and `invalid_dpop_proof`, and a foreign key returns 401 `invalid_token`.
   Ordinary Bearer tokens (DCR, CIMD, admin, ID-JAG without DPoP) are
   unchanged, revocation still works, and the trace records `oauth_dpop` with
   a short `jkt` hash, result and reason without tokens, proofs or secrets.
   Discovery adds `dpop_signing_alg_values_supported` only while enabled.

   **RFC 9207 `iss`:** metadata advertises
   `authorization_response_iss_parameter_supported: true`, and every redirect
   to a verified `redirect_uri` (success, `access_denied` and OAuth errors)
   carries `iss` equal to the issuer base without a trailing slash. An
   unverified `redirect_uri` stays on an error page without `iss`, and the
   value is never put in HTML or logs.

   Machine clients can use `grant_type=client_credentials` (off by default,
   `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=0`). With the flag set to `1`,
   metadata advertises the grant, `client_secret_basic`, `client_secret_post`
   and `private_key_jwt` authentication, and
   `token_endpoint_auth_signing_alg_values_supported: ["ES256", "RS256"]`;
   `server/discover` and the Server Card also advertise
   `io.modelcontextprotocol/oauth-client-credentials: {}` while the grant is on
   (both disappear when it is off). Add a machine entry to
   `oauth-clients.json` with `client_id`, `token_endpoint_auth_method`,
   `client_secret_hash` (SHA-256 hex only) or `jwks`, optional `scopes` (default
   `["mcp:call"]`; `admin` requires an explicit entry), `enabled` and optional
   `resource`; tokens are ordinary `TokenStore` records with TTL and no refresh
   token, revocable through `/oauth/revoke` or the console.

   OAuth variables and defaults (same values as `console/docs/operator-runbook.md`
   section 38 and the product page `#start` card):

   | Variable | Default | Meaning |
   | --- | --- | --- |
   | `AGENT_ENV_OAUTH_MAX_CLIENTS` | `50` | Cap on registered DCR clients in `oauth-clients.json`. |
   | `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED` | `0` | Enable `grant_type=client_credentials` with secret and `private_key_jwt` client auth plus the `ES256`/`RS256` signing-alg list and the `io.modelcontextprotocol/oauth-client-credentials` extension; `0` keeps all of them out of metadata, `server/discover` and the Server Card. |
   | `AGENT_ENV_OAUTH_CIMD_ENABLED` | `1` | Kill switch: `0`/`false`/`off` disables CIMD and sets `client_id_metadata_document_supported: false`; DCR stays. |
   | `AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP` | `0` | Test only: allow a CIMD fetch over `http://` instead of HTTPS. |
   | `AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE` | `0` | Test only: allow loopback and private-network addresses; cloud metadata and redirects stay blocked. |
   | `AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS` | `3000` | Timeout of one metadata fetch in ms. |
   | `AGENT_ENV_OAUTH_CIMD_MAX_BYTES` | `5120` | Maximum metadata document and fetched `jwks_uri` size in bytes. |
   | `AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS` | `300000` | Maximum in-memory CIMD cache TTL in ms; `Cache-Control`/`Expires` can only shorten it. |
   | `AGENT_ENV_OAUTH_CIMD_CACHE_MAX_ENTRIES` | `100` | Maximum CIMD clients kept in the cache (LRU). |
   | `AGENT_ENV_OAUTH_IDJAG_ENABLED` | `0` | Enable ID-JAG token exchange at `/token`; `0` keeps only `authorization_code` and removes the ID-JAG metadata. |
   | `AGENT_ENV_OAUTH_IDJAG_ISSUERS` | empty | Comma/space list of trusted ID-JAG issuers (exact `iss` match). |
   | `AGENT_ENV_OAUTH_IDJAG_AUDIENCE` | resource issuer (`<base>`) | Expected ID-JAG `aud`; empty uses the authorization server issuer. |
   | `AGENT_ENV_OAUTH_IDJAG_JWKS_URL` | empty (`<issuer>/.well-known/jwks.json`) | HTTPS JWKS URL, or comma/space list of `issuer=url` pairs. |
   | `AGENT_ENV_OAUTH_IDJAG_CLOCK_SKEW_SECONDS` | `30` | Clock tolerance for `exp`/`nbf`/`iat` in seconds (`0` disables). |
   | `AGENT_ENV_OAUTH_IDJAG_TOKEN_TTL_SECONDS` | `3600` | Server TTL cap for issued ID-JAG tokens; the JWT `exp` can only shorten it. |
   | `AGENT_ENV_OAUTH_IDJAG_CACHE_TTL_MS` | `300000` | In-memory JWKS cache TTL in ms. |
   | `AGENT_ENV_OAUTH_IDJAG_CACHE_MAX_ENTRIES` | `20` | Maximum JWKS entries kept in the cache (LRU). |
   | `AGENT_ENV_OAUTH_IDJAG_TIMEOUT_MS` | `3000` | Timeout of one JWKS fetch in ms. |
   | `AGENT_ENV_OAUTH_IDJAG_MAX_BYTES` | `65536` | Maximum JWKS document size in bytes. |
   | `AGENT_ENV_OAUTH_IDJAG_ALLOW_HTTP` | `0` | Test only: allow a JWKS fetch over `http://` instead of HTTPS. |
   | `AGENT_ENV_OAUTH_IDJAG_ALLOW_PRIVATE` | `0` | Test only: allow loopback and private-network JWKS fetches; link-local, cloud metadata and redirects stay blocked. |
   | `AGENT_ENV_OAUTH_DPOP_ENABLED` | `0` | Enable RFC 9449 DPoP binding for ID-JAG tokens; `0` ignores the `DPoP` header, issues Bearer and hides DPoP metadata. |
   | `AGENT_ENV_OAUTH_DPOP_REQUIRED` | `0` | When DPoP is enabled, `1` rejects an ID-JAG exchange without a valid proof; `0` still allows Bearer without a proof. |
   | `AGENT_ENV_OAUTH_DPOP_PROOF_MAX_AGE_SECONDS` | `300` | Maximum `iat` age of a DPoP proof in seconds (1–86400). |
   | `AGENT_ENV_OAUTH_DPOP_CLOCK_SKEW_SECONDS` | `30` | Future clock tolerance for `iat` in seconds (0–3600). |
   | `AGENT_ENV_OAUTH_DPOP_JTI_TTL_SECONDS` | `300` | Replay-cache TTL for a proof `jti` in seconds (1–86400). |
   | `AGENT_ENV_OAUTH_DPOP_MAX_JWK_BYTES` | `4096` | Maximum serialized public `jwk` size in the proof header in bytes (128–65536). |
3. The client opens `/authorize` with `response_type=code`, `client_id`, its
   registered `redirect_uri`, `scope`, `state`, `code_challenge` with
   `code_challenge_method=S256`, and optionally `resource=https://your-server.example/mcp`.
4. The browser shows one consent screen for the first connection: client name
   and `client_id`, `redirect_uri`, the requested scopes, the operator passcode
   field and **Approve** / **Deny** buttons. After a correct passcode the same
   `POST` approves or denies the request (no second page); a wrong passcode
   returns 401 and sets no cookie. When the operator session cookie is already
   valid, the page shows only the client, redirect URI, scopes and
   **Approve** / **Deny**. The `admin` scope still needs the explicit
   confirmation checkbox and is never added by the server: the 401 challenge
   asks only for `scope="mcp:call"`, so a host with just the URL requests
   `mcp:call` and never `admin` or `mcp:write`. The decision is a same-origin
   `POST` with the existing CSRF/clickjacking headers, rate limits and no
   automatic approval.
5. The client receives `code` and `state` on its registered redirect URI, then
   posts `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id`
   and `code_verifier` to `/token`. The code lives 60 seconds and works once.
6. The response carries `access_token` (an `aenv_...` token), `token_type:
   Bearer` and the granted `scope`. Use it as `Authorization: Bearer ...` on
   `/mcp`; revoke it in the console token list when needed.

OAuth state is durable in `oauth-state.json` in `AGENT_ENV_HOME`: pending
authorizations, hashed authorization codes, hashed operator sessions and rate
counters are written atomically under a file lock, pruned by TTL (10 min
pending, 60 s code, 15 min sign-in, 5/15 min limits), capped per category and
kept under 1 MB. A restart does not interrupt an in-flight sign-in, and two
replicas that share the same `AGENT_ENV_HOME` see the same consent request and
session; a code can be redeemed only once even when both replicas receive it at
the same moment.

A `401` on `/mcp` (and `/api/mcp/elevate`) returns `WWW-Authenticate: Bearer
resource_metadata="https://your-server.example/.well-known/oauth-protected-resource",
scope="mcp:call"`, so a client finds the metadata on its own and asks only for
`mcp:call`. A `403 insufficient_scope` on a write tool adds the same
`resource_metadata` next to `scope="mcp:write"` and points to
`POST /api/mcp/elevate`. The `authorizationDenial` envelope on a 401 carries
the OAuth hint and `remediation.url`
`https://your-server.example/.well-known/mcp-setup.json`.

### Token variant (fixed `Authorization` header)

1. Create a token in the console (`POST /api/tokens`) with `mcp:call` plus any
   extra scopes the client should have (`mcp:write` for writes on `gateway` or
   `minimal`, `admin` only when really needed). Copy the `aenv_...` value once.
2. In the host configuration add the request header `Authorization: Bearer
   <aenv_token>` (see the table below for each host's syntax), or choose the
   host's API-key/header sign-in option.

This is the fallback for hosts that do not run OAuth, or when the operator does
not want a browser consent step.

## Check the connection

After you save the config, the host should show `mcp-aio` with five tools. From a
shell you can check the same endpoint and profile before you start the host.
For a local install, `npx agent-env-mcp-server doctor [url]` does these checks
in one command (Node, `AGENT_ENV_HOME`, state files, read-only mode, port, token,
`/mcp` reachability and `tools/list` count and time); see
[doctor.md](../doctor.md).

```sh
export AENV_TOKEN='aenv_...'
curl -sS -X POST 'https://your-server.example/mcp?profile=gateway' \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H "Authorization: Bearer $AENV_TOKEN" \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: tools/list' \
  --data '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"host-check","version":"1.0.0"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

Expect five tool names in `result.tools`. The response headers include
`X-MCP-Profile: gateway` and `X-MCP-Tool-Count: 5`.

## Transport conformance

The `/mcp` Streamable HTTP endpoint is checked against MCP 2026-07-28 and the
legacy 2025-11-25 fallback in `console/tests/transport-conformance.test.ts`.
Origin validation and live SSE forwarding hold in both eras. A legacy client
that runs `initialize` gets an in-memory session (`Mcp-Session-Id`) with real
`notifications/cancelled` cancellation, a standalone `GET` SSE stream and
`Last-Event-ID` resumption from a bounded, expiring buffer. Modern 2026-07-28
stays stateless (`GET`/`DELETE` are `405`). Sessions, the request table and
the event buffer are process-local with hard caps; another replica answers
`404`/`400` and the client re-initializes. The requirement table, limits and
what stays open are in [../transport-conformance.md](../transport-conformance.md).

## Client compatibility and proxies

The official TypeScript and Python MCP SDK clients, the built stdio entry and
real nginx/Caddy proxies are checked by `npm run test:interop`. Results, versions
and timings are in [client-compatibility.md](../client-compatibility.md); the
tested proxy configs are [nginx-mcp.conf](../../deploy/proxy/nginx-mcp.conf) and
[Caddyfile](../../deploy/proxy/Caddyfile).

## Sources

The syntax of each host was checked against its documentation on 2026-12-15:

- Claude Code: <https://code.claude.com/docs/en/mcp>
- Cursor: <https://cursor.com/docs/mcp> and <https://cursor.com/help/customization/mcp>
- Codex: <https://developers.openai.com/codex/mcp> and <https://developers.openai.com/codex/config-sample>
- Windsurf: <https://docs.windsurf.com/plugins/cascade/mcp>
- VS Code: <https://code.visualstudio.com/docs/copilot/chat/mcp-servers> and <https://code.visualstudio.com/docs/agents/reference/mcp-configuration>
- Gemini CLI: <https://geminicli.com/docs/reference/configuration>
- Kiro: <https://kiro.dev/docs/mcp/configuration/>, <https://kiro.dev/docs/configuration/> and <https://kiro.dev/docs/cli/mcp> (checked 2026-12-18)
