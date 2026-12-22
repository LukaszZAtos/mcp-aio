# Host support matrix

Checked on **2026-12-18** (R227 filled the seven `unknown` cells from December
2026 host releases, the MCP extension client matrix and the host docs, and
added six 2026 hosts: OpenClaw, OpenCode, Google Antigravity, Grok Build,
Postman and Microsoft 365 Copilot. Devin Desktop is the new name of Windsurf;
host id `windsurf` stays for existing configs and the aliases `devin` and
`devin-desktop` are accepted). Each row may carry its own `checkedAt` date;
the Claude Code, Codex and Devin Desktop rows were rechecked on **2026-12-19**
(R256, R266). Rows were re-read against their own release pages or changelogs
on **2026-12-21** (R410 / T133): Claude Code, Codex, Goose, Claude Desktop,
Copilot CLI, OpenCode, VS Code, Inspector, OpenClaw, Hermes Agent, Google
Antigravity, Gemini CLI and Zed now carry `checkedAt: '2026-12-21'`; Devin
Desktop stays on 2026-12-19. Without a row date, the global
`HOST_MATRIX_CHECKED` date is the fallback. A refreshed row also carries
`coversThrough` (the newest host release date it claims to cover) and, where a
claim could not be verified, `unverifiedReason`.

**Scope:** this matrix covers the 20 MCP hosts listed below. Client frameworks
and SDKs from [PR #3664](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3664)
— Strands Agents, mcp-use and fast-agent — are not hosts on this list and stay
out of scope. A dated addendum for six harness capabilities (Elicitation, Tool
search, Code mode, Admin policy, Live tool lists, Sampling) is in
[host-capabilities.md](host-capabilities.md) (R279 / T68, data 2026-12-14,
checked 2026-12-19); it changes no host id, count or setup default.

The single source of truth is
`agent-env-mcp-server/src/lib/host-matrix.ts` (mirrored in
`console/agent-env-mcp-server/src/lib/host-matrix.ts`). `doctor --host <id>`,
`setup --host <id>` notes and this page use the same data. `console/tests/host-smoke.test.ts`
(R206 + R209 + R227) compares both copies byte for byte, checks the keys against
`SETUP_HOSTS`, checks the rows in this table against the code and checks that
every host has a page in `console/docs/hosts/` with a `Host support` section.

Values: **yes** = supported, **partial** = supported with limits, **no** = not
supported or not offered by the host, **unknown** = no source was found for
that cell; the reason is in the row's `unknownReason` (or its protocol note)
and in the `host advice` output. R227 closes every `unknown` cell: where no source exists the cell is
marked **no** with the reason and the check date stated in the protocol note.
`min` is the oldest version with the checked row; `checked` is the newest
verified build. The default protocol era is how the host starts a connection:
`legacy` means it starts on 2025-11-25 / 2025-06-18, `auto` means the host
negotiates 2026-07-28 through `server/discover` with a legacy fallback,
`modern` means it connects with `server/discover` on 2026-07-28 without a
legacy handshake (Copilot CLI), and `unknown` means the matrix has no era for
it (Microsoft 365 Copilot: no source).

| Host | Min version | Verified version | Apps | CC | EMA | Skills | Tasks | Events | Default era |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Code (`claude-code`) | 2.1.332 | 2.1.353 | no | no | yes | yes | yes | partial (beta) | auto |
| Codex (`codex`) | 0.174.0 | 0.179.0 | no | no | partial | no | no | no | auto (stdio); legacy on HTTP |
| Cursor (`cursor`) | 3.33.23 | 3.33.23 | yes | no | no | no | no | no | auto (HTTP); legacy on stdio |
| VS Code GitHub Copilot (`vscode`) | 1.147.0 | 1.151.1 | yes | no | yes | partial | yes | no | legacy (2025-11-25) |
| MCP Inspector (`inspector`) | 2.19.0 | 2.20.0 | yes | no | yes | yes | yes | yes | legacy (use `--protocol-era auto`) |
| Kiro (`kiro`) | Kiro CLI 3.10.1 / Kiro IDE 1.7.2 | Kiro CLI 3.10.3 | partial | yes | yes | yes | yes | no | auto |
| Claude Desktop (`claude-desktop`) | 18.35363.2 | 18.35363.2 | yes | no | yes | partial | yes | no | auto (2026-07-28 first; stdio legacy) |
| Goose (`goose`) | 1.62.0 | 1.64.0 | partial | no | no | no | no | no | auto |
| Hermes Agent (`hermes`) | 1.0.0 | 1.0.0 | no | no | no | no | no | partial (webhook) | auto |
| Devin Desktop (`windsurf`) | 3.16.16 | 3.17.16 | no | no | no | no | no | no | auto |
| Gemini CLI (`gemini-cli`) | 0.74.0 | 0.74.1 | no | no | no | no | no | no | legacy |
| Copilot CLI (`copilot-cli`) | 1.0.124 | 1.0.129 | no | yes | no | partial | partial | no | modern (2026-07-28) |
| Zed (`zed`) | 1.31.0 | 1.33.0 | no | no | no | no | no | no | legacy (2025-11-25) |
| Continue (`continue`) | 2.0.0 | 2.0.0 | partial | no | no | no | no | no | legacy (2025-11-25) |
| OpenClaw (`openclaw`) | 2026.12.5 | 2026.12.17 | yes | no | no | no | no | partial (webhook) | legacy (native Codex bridge auto) |
| OpenCode (`opencode`) | 2.4.0 | 2.6.4 | no | no | no | yes | no | yes | auto |
| Google Antigravity (`antigravity`) | App 2.34.0 / CLI 1.5.26 | App 2.39.0 / CLI 1.6.1 | partial | no | no | no | no | no | auto |
| Grok Build (`grok-build`) | 2.0.9 | 2.0.15 | no | no | no | no | no | no | legacy (2025-11-25) |
| Postman (`postman`) | 12.39.0 | 12.40.2 | partial | no | no | partial | no | yes | auto |
| Microsoft 365 Copilot (`microsoft-365-copilot`) | 2026-12-09 | 2026-12-09 | yes | no | no | no | no | no | unknown |

## Skills availability (R425 / T153, read 2026-12-21)

Per-host answers for project skill folders and Skills over MCP (`skills/list`,
`resources/read`) are in
[host-capabilities.md](host-capabilities.md#skills-availability-r425--t153-read-2026-12-21),
with one dated source per host. The extension is SEP-2640 (`io.modelcontextprotocol/skills`,
Final); Claude Code 2.1.353 (2026-12-18) made Skills from MCP servers generally
available, OpenCode 2.6.0 (2026-12-17) exposes server skills by default, and
Codex 0.179.0 (2026-12-17) loads local project skills from `.agents/skills`
but does not call `skills/list`. VS Code GitHub Copilot moved from Skills
`yes` to `partial`: the VS Code Agent Skills docs (read 2026-12-21) state that
Skills from MCP servers is experimental and off by default
(`chat.agentHost.mcpSkills.enabled`, Copilot harness only). Host count, host
ids and setup defaults stay unchanged.

## Host guidance refresh (T195 / R470, read 2026-12-22)

Dated limits and caveats that do not change the table rows above:

- **Claude Code 2.1.353 (2026-12-18):** tool search is on by default and defers
  MCP tool definitions (only tool names and server instructions load at start;
  upfront descriptions cap at 4,096 characters, deferred descriptions at 16,384);
  the default MCP output cap is 25,000 tokens and a successful text result over
  50,000 characters is persisted to `~/.claude/projects/.../tool-results/` and
  replaced by a file reference; HTTP/SSE responses over 16 MiB fail; MCP tasks
  need v2.1.304+ (a main-conversation call past two minutes moves to `/tasks`);
  MCP skills need v2.1.331+ and are generally available in 2.1.353 (up to 100
  skills per server, scanned skill limits 16 MiB / 512 files); events remain
  opt-in beta v2.1.349+. MCP parameter rules work only via `--disallowedTools`;
  settings files skip any `mcp__` rule with parentheses (shown in the
  invalid-settings dialog and `claude doctor`). Read 2026-12-22 from the Claude
  Code MCP and permissions docs.
- **VS Code 1.147 (2026-11-18):** Skills over MCP is enabled by default (first
  connection asks for consent; opt-out `chat.agentHost.mcpSkills.enabled`), and
  the Local harness is deprecated and removed in February 2027. Use the workspace
  `.mcp.json` or `~/.copilot/mcp-config.json` with `mcpServers`; `.vscode/mcp.json`
  with `servers` is legacy. The 1.151.1 row above keeps the 2026-12-21 docs
  wording (experimental, off by default) until the installed build is checked.
- **Copilot CLI 1.0.125 (2026-12-11):** stalled MCP calls no longer wait
  indefinitely (timeouts and prompt cancellation); Entra MCP sign-in renewal
  stalls time out after 45 seconds; MCP servers from repository plugins or
  project agents cannot read the user's stored MCP secrets while user-configured
  servers keep access; 1.0.125+ keeps remote MCP connections on OAuth token
  refresh. Read 2026-12-22 from the v1.0.125 release notes.

## Dated source reads (R410 / T133, read 2026-12-21)

Each row was checked against its own release page or changelog on 2026-12-21.
The coverage date `coversThrough` is checked by the offline staleness check in
`console/tests/host-smoke.test.ts`: a row whose effective `checkedAt` is older
than `coversThrough` fails with one clear message (`R410: <name> (<host>) is
dated <date> but claims to cover host releases through <date>; re-read the row
sources or lower coversThrough`). A claim that could not be verified is marked
unverified with the reason; it is not guessed.

| Host id | Verified version | Source URL read | Release / changelog date | Read | Status |
| --- | --- | --- | --- | --- | --- |
| `claude-code` | 2.1.353 | https://github.com/anthropics/claude-code/releases/tag/v2.1.353 | 2026-12-18 | read 2026-12-21 | verified; `mcp_tool` disconnect default, `/mcp` sign-in confirmation and app-only tools notes added |
| `codex` | 0.179.0 | https://github.com/openai/codex/releases/tag/rust-v0.179.0 and https://github.com/openai/codex/releases/tag/rust-v0.172.0 | 2026-12-17 / 2026-11-24 | read 2026-12-21 | verified; lazy stdio note added (0.172.0, #62366) |
| `cursor` | 3.33.23 | https://mcpclients.dev/clients/cursor/ | checked 2026-12-08 | read 2026-12-21 | unverified: cursor release notes did not confirm 3.33.23 on 2026-12-21; retained prior mcpclients.dev source |
| `vscode` | 1.151.1 | https://code.visualstudio.com/updates/v1_151 | 1.151.0 on 2026-12-15; patch 1.151.1 on 2026-12-19 | read 2026-12-21 | verified; Skills over MCP partial (experimental opt-in, Agent Skills docs read 2026-12-21) |
| `inspector` | 2.20.0 | https://github.com/modelcontextprotocol/inspector/releases/tag/2.20.0 | 2026-12-18 | read 2026-12-21 | verified; no newer release listed |
| `kiro` | Kiro CLI 3.10.3 | https://kiro.dev/docs/cli/mcp | not a release page | read 2026-12-21 | unverified: no public release page reachable; kept 3.10.3 from 2026-12-18 |
| `claude-desktop` | 18.35363.2 | https://claude.com/docs/cowork/changelog | 19.39161.4 on 2026-12-18 | read 2026-12-21 | unverified at 19.39161.4 (not probed); verified build stays 18.35363.2 |
| `goose` | 1.64.0 | https://github.com/aaif-goose/goose/releases/tag/v1.64.0 | 2026-12-17 | read 2026-12-21 | verified |
| `hermes` | 1.0.0 | https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.8 | release 2026-12-19, published 2026-12-20 | read 2026-12-21 | unverified at v1.0.8 (not probed; release page lists no MCP changes); verified MCP build stays 1.0.0 |
| `windsurf` | 3.17.16 | https://docs.devin.ai/release-notes/overview | 2026-12-17 | read 2026-12-21 | verified row retained; no newer Desktop release shown |
| `gemini-cli` | 0.74.1 | https://github.com/google-gemini/gemini-cli/releases/tag/v0.74.1 | 2026-12-17 | read 2026-12-21 | verified stable; 0.75.0-preview.1 and nightlies not verified |
| `copilot-cli` | 1.0.129 | https://github.com/github/copilot-cli/releases/tag/v1.0.129 | 2026-12-18 | read 2026-12-21 | verified; 1.0.130-0 and 1.0.130-1 prereleases not verified |
| `zed` | 1.33.0 | https://github.com/zed-industries/zed/releases/tag/v1.33.0 | 2026-12-16 | read 2026-12-21 | verified; 1.34.0-pre not verified |
| `continue` | 2.0.0 | https://mcpclients.dev/clients/continue/ | 2026-12-14 | read 2026-12-21 | unverified: final 2.0.0, repository read-only; no newer release page |
| `openclaw` | 2026.12.17 | https://github.com/openclaw/openclaw/releases/tag/v2026.12.17 | 2026-12-21 | read 2026-12-21 | verified; 2026.12.16 MCP notes added |
| `opencode` | 2.6.4 | https://opencode.ai/changelog | 2026-12-18 (2.6.4) / 2026-12-17 (2.6.0) | read 2026-12-21 | verified; skills yes |
| `antigravity` | App 2.39.0 / CLI 1.6.1 | https://github.com/google-antigravity/antigravity-cli/releases/tag/1.6.1 | 2026-12-18 | read 2026-12-21 | verified |
| `grok-build` | 2.0.15 | https://x.ai/build/changelog | updated 2026-12-09; lists 2.0.13 (2026-12-05) | read 2026-12-21 | unverified: 2.0.15 not shown on its changelog; kept previous value as unverified |
| `postman` | 12.40.2 | https://mcpclients.dev/clients/postman/ | 2026-12-09 | read 2026-12-21 | unverified: no public versioned release page read; retained prior 12.40.2 claim |
| `microsoft-365-copilot` | 2026-12-09 | https://learn.microsoft.com/en-us/microsoft-365-copilot/extensibility/plugin-mcp-apps | 2026-12-09 | read 2026-12-21 | unverified: date-based docs claim, no product version; retained |

## Rows refreshed in R410 (2026-12-21)

- **Goose 1.62.0 -> 1.64.0** (min 1.62.0 stays). v1.64.0 (2026-12-17)
  retries the legacy stdio handshake after disconnect (#13956), preserves
  `CallToolResult._meta` for MCP App tool results over ACP (#14150) and
  sanitizes Unicode tags in MCP tool definitions at discovery (#14059). No
  discovery change; 2026-07-28 connections still do not open
  `subscriptions/listen`, so the live-tool-list workaround stays.
- **Codex 0.179.0** (checked 2026-12-19 -> 2026-12-21). The lazy stdio start
  note was missing and is added: it arrived in **0.172.0** (2026-11-24,
  #62366), not in 0.179.0. Optional stdio MCP servers with a cached tool list
  start on their first tool call, not with the thread; `mcp_lazy_stdio_startup`
  is stable and on by default (`false` under `[features]` restores thread
  start). 0.179.0 adds the earlier HTTP startup retry fix and other MCP
  fixes; Streamable HTTP stays on 2025-06-18 legacy. 0.180.0 builds are alpha
  only and not verified.
- **Claude Code 2.1.353** (checked 2026-12-19 -> 2026-12-21; release published
  2026-12-18, source read 2026-12-21). 2.1.353 changes two MCP defaults:
  `mcp_tool` hooks disconnect by default — when the server connection or
  session is lost they block the guarded action in some cases; set
  `"onFailure": "continue"` on the hook as the opt-out to let the action go
  ahead. MCP sign-in from a link now asks for confirmation after the browser
  step with No selected by default; sessions that cannot ask are sent to
  `/mcp`. The app-only tools note is recorded too: tools marked
  `_meta.ui.visibility: ["app"]` stay hidden from the model, and the local
  Mods API `$.mcp.call` takes `{ asApp: true }` to call them (the release note
  documents a local API option, not a wire marker). 2.1.353 also fixes missed
  MCP tool list changes during a tool call and HTTP MCP calls that failed when
  only the notification stream dropped. Source:
  https://github.com/anthropics/claude-code/releases/tag/v2.1.353 (read
  2026-12-21).
- **VS Code 1.149.0 -> 1.151.1** (2026-12-19 patch). The 1.151.0 release notes
  (2026-12-15) add Agent Host features and an off-by-default programmatic
  tool calling preview; they list no MCP protocol change, so the default era
  stays legacy 2025-11-25. Source: https://code.visualstudio.com/updates/v1_151
  (read 2026-12-21).
- **Copilot CLI 1.0.128 -> 1.0.129** (2026-12-18). 1.0.129 loads project
  skills from `.copilot/skills/` and MCP servers from
  `.copilot/mcp-config.json` in trusted workspaces, supports custom OAuth
  callback paths via `auth.redirectPath`, makes tool search recognize loaded
  MCP tools and report servers still starting, and recovers from an
  interrupted managed MCP policy refresh without restart. 1.0.130-0/-1 are
  prereleases and not verified. Source:
  https://github.com/github/copilot-cli/releases/tag/v1.0.129 (read
  2026-12-21).
- **OpenClaw 2026.12.15 -> 2026.12.17** (published 2026-12-21). The 2026.12.17
  changelog lists no MCP entries; 2026.12.16 (2026-12-19) lets you review
  complete MCP App messages and file paths before approval, stops a replacement
  page from using an MCP App connection after navigation, and fixes paused or
  removed MCP automation webhooks after a Gateway restart. Legacy embedded
  runtime stays; capabilities are unchanged. Sources:
  https://github.com/openclaw/openclaw/releases/tag/v2026.12.17 and
  https://github.com/openclaw/openclaw/releases/tag/v2026.12.16 (read
  2026-12-21).
- **OpenCode 2.5.1 -> 2.6.4**, Skills partial -> **yes**. 2.6.0 (2026-12-17)
  exposes skills from connected MCP servers as `<server>:<skill>` without a
  flag. 2.6.4 (2026-12-18) accepts Microsoft Entra multi-tenant `{tenantid}`
  issuer templates during MCP OAuth discovery and keeps recent workspace MCP
  connections for a 10 s grace window. MCP Apps stays no (experimental desktop
  plugin not ported to Rune). Source: https://opencode.ai/changelog (read
  2026-12-21).
- **Google Antigravity CLI 1.5.29 -> 1.6.1** (2026-12-18; App stays 2.39.0).
  CLI 1.6.1 adds Agent Plugins 1.1, validates local plugin and MCP OAuth URLs
  before opening a browser, and adds HTTP/2 keepalive plus bounded Streamable
  HTTP session teardown; no capability change. Source:
  https://github.com/google-antigravity/antigravity-cli/releases/tag/1.6.1
  (read 2026-12-21).
- **Claude Desktop** (checked 2026-12-21; verified stays 18.35363.2). Latest
  release 19.39161.4 (2026-12-18) bundles Claude Code 2.1.353 and was not
  probed; the row is marked unverified at that build with the reason. Source:
  https://claude.com/docs/cowork/changelog (read 2026-12-21).
- **Hermes Agent** (checked 2026-12-21; verified MCP build stays 1.0.0). Latest
  release v1.0.8 (release 2026-12-19, published 2026-12-20) was not probed and
  its release page lists no MCP entries; marked unverified at v1.0.8. Source:
  https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.8 (read
  2026-12-21).
- **MCP Inspector** (checked 2026-12-21; 2.20.0 stays). 2.20.0 was published
  2026-12-18 and no newer release was listed on 2026-12-21.
- **Gemini CLI** (checked 2026-12-21; 0.74.1 stays). 0.75.0-preview.1 and
  nightly builds after 2026-12-18 are prereleases and not verified.
- **Zed** (checked 2026-12-21; 1.33.0 stays). 1.34.0-pre is a prerelease and not
  verified.
- **Grok Build** (unverified claim): the changelog https://x.ai/build/changelog
  (read 2026-12-21) is updated 2026-12-09 and lists 2.0.13 (2026-12-05), not
  the claimed 2.0.15; the row keeps 2.0.15 as unverified with that reason.

## Rows filled in R227 (2026-12-18)

- **Devin Desktop (`windsurf`):** verified 3.17.16 (2026-12-09; local MCP
  sign-in and registry enforcement). Client Credentials is closed as **no**
  with the reason: the binary has no `client_id_metadata` handling and the
  docs show dynamic registration or a pre-registered `oauthClientId` only; no
  source for the `client_credentials` grant. Renamed from Windsurf
  (2026-06-02); host id stays `windsurf`, aliases `devin`, `devin-desktop`.
- **Gemini CLI:** 0.74.1 (2026-12-17). Client Credentials **no** (OAuth docs
  describe `dynamic_discovery` (DCR) and `google_credentials` only), EMA
  **no** (no ID-JAG or enterprise-managed authorization in the docs or
  changelog through 0.74.1), Tasks **no** and Events **no** (no `tasks/*` or
  `events/*` support in the MCP docs, changelog or client trackers). No source
  exists for these cells, so they are closed as not supported with this reason
  instead of staying `unknown`.
- **Zed:** verified 1.33.0 (2026-12-16, MCP timeout notification fix).
  Client Credentials **no**: OAuth uses CIMD
  (`https://zed.dev/oauth/client-metadata.json`) with a DCR fallback and no
  source mentions the `client_credentials` grant.
- **Continue:** 2.0.0 final release (repository read-only since 2026-12-14).
  Client Credentials **no**: `MCPOauth` registers with DCR only and no source
  mentions the `client_credentials` grant.

## Rows added in R227 (2026-12-18)

- **OpenClaw:** 2026.12.15 (2026-12-18). MCP Apps **yes** in the Control UI
  behind `mcp.apps.enabled` (2026.7.2-beta.1). Events **partial (webhook)**:
  opt-in `mcp-events` plugin with the OpenAI webhook profile only
  (2026.10.10-beta.1). The embedded runtime uses the legacy 2025-11-25 era;
  only the native Codex harness bridge tries 2026-07-28. Config namespace
  `mcp.servers.*`; no verified config file path, so `setup` prints the
  snippet. Tasks, Skills, EMA and CC have no source and are marked **no**.
- **OpenCode:** 2.5.1 (2026-12-09). Protocol **auto** (`server/discover`
  2026-07-28 first, then `initialize` 2025-11-25). Events **yes** since 2.4.0
  (2026-11-23). Skills **partial** (`skills/list` behind `mcp_skills` through
  2.4.6; a PR removes the flag, 2.5.x default not verified). MCP Apps **no**
  (the CLI declares no `ui` extension; 2.5.1 only hides `ui://` from the model
  resource list). Config is JSONC `opencode.jsonc` / `opencode.json`, V2 key
  `mcp.servers`; `setup` prints the snippet and does not rewrite JSONC.
- **Google Antigravity:** App 2.39.0 (2026-12-08) and CLI 1.5.29 (2026-12-11).
  MCP Apps **partial**: App 2.34.0+ (2026-11-20) declares the `ui` extension;
  the CLI renders plain text. Auth uses CIMD
  (`https://antigravity.google/oauth/client-metadata.json`) or manual
  `oauth.clientId`. Config `mcp_config.json` shared at
  `~/.gemini/config/mcp_config.json` (`serverUrl`). EMA, Tasks, Events, Skills
  and CC have no source and are marked **no**.
- **Grok Build:** 2.0.15 (checked 2026-12-08). Legacy era (2025-11-25). CIMD
  arrived in 2.0.9 (2026-12-03), so 2.0.9 is the minimum. No app bridge even
  though the `ui` extension is declared. Skills use the `x.ai/skills/list`
  protocol, not SEP-2640. Config TOML `.grok/config.toml` or
  `~/.grok/config.toml` (`$GROK_HOME/config.toml`). Tasks, Events, EMA and CC
  have no source and are marked **no**.
- **Postman:** 12.40.2 (2026-12-09). Protocol **auto** (2026-07-28 first).
  Events **yes** since 12.39.0 (2026-11-30), push/poll/webhook on 2026-07-28;
  Postman CLI 1.95.0 adds the same. MCP Apps **partial** (renders server UI in
  Preview since 11.79.5 but does not declare the `ui` extension). Skills
  **partial** (declares `io.modelcontextprotocol/skills`, calls `skills/list`
  and `skills/get`). Auth uses CIMD in the app (CLI uses DCR). No config file;
  `setup` prints the URL and instructions. Tasks, EMA and CC have no source
  and are marked **no**.
- **Microsoft 365 Copilot:** 2026-12-09 (MCP Apps in Copilot Studio preview;
  declarative agent plugins since 2026-11-16). MCP Apps **yes** (preview).
  Streamable transport only. Auth is OAuth 2.1 or Microsoft Entra ID SSO (not
  the EMA extension). Protocol era is **unknown**: no source states 2025-11-25
  versus 2026-07-28 / `server/discover`. Tasks, Skills, Events, CC and EMA
  have no source (the official matrix row is empty) and are marked **no**. No
  `mcpServers` file; configure in the Copilot Studio portal or an
  agent/plugin manifest (Microsoft 365 Agents Toolkit 6.12.0+).

## Rows filled in R209 (2026-12-18)

- **Claude Desktop:** verified 18.35363.2 (2026-12-04; 19.39161.1 is latest on
  2026-12-17 but was not probed). Remote connectors try `server/discover` on
  2026-07-28 and fall back to 2025-11-25; local stdio starts on 2025-11-25.
  MCP Apps, Tasks and EMA (ID-JAG) are supported; Client Credentials is not
  (no machine-to-machine grant for connectors). Skills is `partial`: Skills over
  MCP is in public beta in Claude, but Claude Desktop connectors do not deliver
  skills (the Desktop Code tab with Claude Code 2.1.331+ does). Events is `no`.
- **Goose:** verified 1.62.0; 1.63.0 (2026-12-10) changes no MCP discovery.
  `server/discover` 2026-07-28 first with a 2025-11-25 fallback. MCP Apps is
  `partial` (Goose Desktop only; the CLI declares no `ui` extension). Skills
  (issue #12068), Tasks, Events, EMA (no ID-JAG) and Client Credentials are
  `no`.
- **Hermes Agent:** verified 1.0.0 (mcpclients.dev); v1.0.7 is the latest
  release (2026-12-17) and was not probed for MCP changes. The 1.0.0 code
  tries `server/discover` on 2026-07-28 first with a 2025-11-25 fallback (the
  config reference still says the legacy handshake comes first). Events is
  `partial (webhook)` (draft sketch, opt-in, no poll/push); Apps is `no` (open
  PR #172057), Skills, Tasks and EMA are `no`.
- **Windsurf (now Devin Desktop):** Desktop 3.16.16 / Devin CLI 3000.16.16
  (2026-12-03) open with `server/discover` on 2026-07-28 (Desktop 3.10.67 added
  2026-07-28 support). Apps (declared in 3000.11.234, removed in 3000.16.16),
  Tasks, Events, Skills and EMA are `no`; Client Credentials is closed in R227.
- **Gemini CLI:** 0.74.0 (2026-12-15), verified 0.74.1 (2026-12-17). Legacy
  `initialize` handshake (issue #30500 reports a negotiated 2025-11-25
  connection); no `server/discover` probe was found. Apps is `no` (no `ui`
  extension; tools/resources/prompts only); Skills is `no` (local Agent Skills
  and extension bundles only). Client Credentials, EMA, Tasks and Events are
  closed in R227 with reasons.
- **Copilot CLI:** Client Credentials fields need 1.0.124+, verified release
  1.0.128 (2026-12-16; the extension probe was 1.0.123). `server/discover`
  2026-07-28 with no downgrade accepted (1.0.81 added 2026-07-28). Client
  Credentials is `yes`; Skills and Tasks are `partial` (experimental mode only,
  `--experimental` or `/settings experimental on`; each served skill needs
  consent); Apps is `no` (no `ui` extension; an undocumented
  `copilot_cli_mcp_apps` flag exists); Events and EMA are `no`.
- **Zed:** v1.31.0 sends `initialize` on 2025-11-25 (2025-06-18 also accepted);
  Apps, EMA (no ID-JAG), Skills, Tasks and Events are `no`. Client Credentials
  is closed in R227.
- **Continue:** 2.0.0 (probe `cn` 1.5.47 on 2026-10-30; repository read-only
  and no longer maintained, checked 2026-12-14). `initialize` on 2025-11-25.
  Apps is `partial`: the IDE GUI renders MCP App UI from `_meta.ui.resourceUri`
  but the client declares `capabilities: {}` and never advertises the `ui`
  extension. Client Credentials is closed in R227; EMA, Skills, Tasks and
  Events are `no`.

## Per-row dates and notes (R256/R266, 2026-12-19)

Each matrix entry may carry optional `checkedAt` (ISO `YYYY-MM-DD`),
`coversThrough`, `unverifiedReason` and `unknownReason`. A row uses its own
`checkedAt` when present; otherwise the global `HOST_MATRIX_CHECKED`
(2026-12-18) is the fallback. R410 (2026-12-21) sets `checkedAt: '2026-12-21'`
on the refreshed rows and adds `coversThrough` to them (the newest host
release date each row claims to cover); Devin Desktop keeps `checkedAt:
'2026-12-19'`; every other unchanged row still uses the global date. The
offline staleness check in `console/tests/host-smoke.test.ts` fails when a row
with `coversThrough` is dated older than that claimed coverage date. Claude
Desktop, Hermes Agent and Grok Build also record `unverifiedReason` when a
latest release was not probed or a claimed version was not shown on its
changelog. Microsoft 365 Copilot stores its unknown protocol era reason in
`unknownReason`; an `unknown` cell or default era still needs a concrete
reason in `unknownReason` or `protocolNote`. Host count stays 20 and no setup
default changes.

- **Claude Code 2.1.353 (2026-12-18):** Skills from MCP servers are now
  generally available (public beta since 2.1.332 on 2026-11-24). Two default
  changes touch MCP connections: `mcp_tool` hooks now block the action they
  guard in some cases when their server connection or session is lost (set
  `"onFailure": "continue"` on the hook to let the action go ahead), and MCP
  sign-in from a link now asks for confirmation with No selected (sessions
  that cannot ask are sent to `/mcp`). The `x-api-key` change for requests
  that use `ANTHROPIC_AUTH_TOKEN` with a custom `ANTHROPIC_BASE_URL` (only
  `ANTHROPIC_API_KEY`, `apiKeyHelper` or a custom header sets it) is proxy model
  authentication, not the MCP `Authorization` header; our MCP connection still
  uses OAuth or `Authorization: Bearer`. The release also reconnects HTTP MCP
  servers after an `Invalid session ID` error and fixes duplicate MCP tool
  calls after an HTTP credential rejection.
- **Claude Code 2.1.352 (2026-12-17):** deny and ask rules on one parameter of
  an MCP tool in settings files (for example
  `mcp__github__create_pull_request(repo:acme*)`) and a `pluginRedirects`
  managed setting. These are host policy settings; server settings stay
  unchanged.
- **Claude Code 2.1.349 (2026-12-16):** opt-in beta MCP event subscriptions
  for Pro, Max and Ultra in interactive terminal sessions. Events is
  `partial (beta)`; it stays off unless the user opts in.
- **Codex 0.179.0 (published 2026-12-17):** restores MCP tools on later turns
  after a temporary HTTP startup failure (#67948), adds server-name completion
  for `/mcp login` (#67641), and honors loopback IPs and explicit ports in MCP
  OAuth callbacks (#68346). The protocol era is unchanged (stdio auto, HTTP
  legacy 2025-06-18).
- **Devin identity headers (connection note, 2026-12-17):** the Devin cloud
  agent (separate from Devin Desktop 3.17.16) lets organization and enterprise
  admins opt in to **Send Devin identity headers** on HTTP and SSE MCP server
  installations. It sends `X-Devin-Session-Id`, `X-Devin-Bot-Id` and
  `X-Devin-Automation-Id` on outgoing MCP requests for gateway logging and
  attribution and is off by default. These headers are client-supplied
  metadata for logging, not authentication; keep OAuth or a Bearer token.

## Connection notes outside the matrix (checked 2026-12-19)

These products are not host rows (host count stays 20); they are recorded as
connection notes only.

- **Claude Enterprise MCP tunnels (GA 2026-12-16):** Enterprise admins can
  connect Claude to MCP servers inside a private network without a public
  endpoint. Our hosted endpoint is public, so the connector and OAuth steps in
  [hosts/claude.md](hosts/claude.md) do not change; use a tunnel only for an
  internal MCP server.
- **Claude platform (2026-12-18):** the MCP connector can return images from
  MCP tools in beta on the Messages API with the `mcp-client-2026-11-21` beta
  header; Claude receives the image a remote tool returns and the response
  includes it in the `mcp_tool_result` block ([MCP connector docs](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector)).
  TLS certificates for the Claude API, Claude Console and claude.ai move to
  P-384 keys; most clients need no changes, but a client or proxy on TLS 1.2
  without P-384 should enable TLS 1.3 (recommended) or P-384 now and check
  certificate pins; the Claude API will require TLS 1.3 in the future. Auto
  mode will require server-side safety checks from **2027-02-16** and
  client-side checks stop working: update to Claude Code 2.1.345+ and Claude
  Desktop 19.9903.1+, and make any LLM gateway pass requests and responses
  unchanged and route them to a Claude model
  ([auto mode changelog](https://claude.com/changelog/auto-mode-changes-february-16)).
  These are Claude platform and app notes; our MCP endpoint, OAuth flow and
  setup defaults do not change. Claude Desktop stays verified at 18.35363.2
  because 19.39161.1 (listed 2026-12-17) was not probed.
- **Google Workspace Studio (2026-12-17/18):** approval history and saved
  "Always allow" permissions management, with saved permissions expiring after
  90 days; read/list/search for personal accounts without confirmation
  prompts; new MCP tools for Google Tasks and Google Chat. Not a matrix host
  (no host id or setup path was checked in this round).
- **Cloudflare MCP server portals (2026-12-18):** Events push delivery through
  `events/list` and `events/stream`, plus Skills pass-through since 2026-12-14.
  A portal is a gateway in front of MCP servers, not a client host, so it has
  no matrix row.

## Known bugs and limits

- **Claude Desktop Skills over MCP:** connectors do not deliver Skills over MCP;
  the Desktop Code tab (Claude Code 2.1.331+) and Claude on the web/mobile do.
  Do not promise Skills for the `mcpServers` entry.
- **Claude Desktop live tool lists (#45):** the app keeps a stale cached tool
  list after `notifications/tools/list_changed`; 18.19841.1 refuses a call to a
  tool the server did not list at connect. Reconnect or restart after a change.
- **Goose live tool lists:** on a 2026-07-28 connection Goose never opens
  `subscriptions/listen`; only the 2025-11-25 fallback re-lists after
  `notifications/tools/list_changed`. Start a new session after a change.
- **Hermes URL-mode elicitation:** declined as unsupported (form mode works);
  use the text/URL fallback for out-of-band steps.
- **Hermes Events:** experimental draft sketch, webhook delivery only (no
  poll/push), opt-in per server with `events: true` and a public HTTPS webhook
  listener.
- **Devin Desktop MCP refresh:** the tool list refreshes only with the manual
  refresh button; the docs and changelog do not describe
  `notifications/tools/list_changed`.
- **Gemini CLI #30500:** `McpComplianceTransport` does not forward
  `setProtocolVersion`, so Streamable HTTP requests after `initialize` omit
  `MCP-Protocol-Version` (a stateless multi-era server can answer `-32022`).
  Keep a sessionful legacy connection and check `tools/list` after `/mcp`.
- **Gemini CLI #30522:** `initialize.instructions` are dropped in interactive
  mode and after a mid-session MCP refresh; put guidance in tool descriptions
  or prompts.
- **Gemini CLI #30745:** the MCP OAuth authorization request ignores the scope
  from the 401 challenge and asks for the authorization server
  `scopes_supported`; check the requested scopes on the consent screen.
- **Continue:** repository read-only and unmaintained since 2026-12-14; tools
  are listed only on connect (no `list_changed` handler). The IDE renders MCP
  App UI without declaring the `ui` extension.
- **Kiro CLI 3.10.3 (#12852):** the v3 engine ignores
  `notifications/tools/list_changed` and does not re-query `tools/list` until
  the ACP process restarts (regression of #6553). After a catalog or bridge
  change, reconnect MCP (`/mcp`) or restart the Kiro CLI session; hot reload of
  `mcp.json` still works. See
  [Kiro issue #12852](https://github.com/kirodotdev/Kiro/issues/12852).
- **MCP Inspector 2.19.0 and 2.20.0:** no OAuth Client Credentials grant; the
  client matrix column is blank and the release notes add no
  `client_credentials` support (PR #3655). Use Inspector OAuth with DPoP
  (`--dpop`) or EMA/`private_key_jwt`, or a Bearer token. Do not enable
  `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1` for Inspector alone.
- **MCP Inspector protocol era:** the default is `legacy` (plain `initialize`,
  no probing). Pass `--protocol-era auto` to probe `server/discover` with a
  legacy fallback, or `--protocol-era modern` to pin 2026-07-28. Tasks, Events
  and Skills appear only on the modern connection.
- **VS Code 1.149.0:** starts at 2025-11-25 (legacy era) and has no Client
  Credentials, EMA or Events in the matrix.
- **OpenClaw apps flag and legacy runtime:** MCP Apps renders in the Control UI
  only with `mcp.apps.enabled`; the embedded runtime is legacy 2025-11-25, so
  Tasks, Skills and Events poll/stream on 2026-07-28 are not available. Events
  use the opt-in `mcp-events` plugin with the OpenAI webhook profile only.
- **Grok Build CIMD minimum:** MCP sign-in with client metadata documents
  arrived in 2.0.9 (2026-12-03); older builds need DCR or a Bearer token.
- **Microsoft 365 Copilot:** MCP Apps is in Copilot Studio preview, Streamable
  transport only; protocol era, Tasks, Skills, Events, CC and EMA have no
  source yet.

## What `doctor --host` reports

`doctor --host <id> --json` adds `hostMatrix` with `checkedAt`, versions,
`support`, `defaultProtocolEra`, `protocolNote`, `coversThrough`,
`unverifiedReason` (when present), `knownBugs`, `sources` and
`recommendations`. The text output adds `host support`, `host protocol` and one
`host advice` line per recommendation, including app-only tool advice for
Claude Code, lazy stdio advice for Codex, the Goose 1.64.0 notes, the
Copilot CLI 1.0.129 project config, OpenCode 2.6 MCP skills and an unverified
claim line when a row carries `unverifiedReason`: for example
`AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1` for Kiro and Copilot CLI,
`--protocol-era auto` and the missing Client Credentials warning for Inspector,
the reconnect workaround for Kiro #12852 and Claude Desktop #45, the
`--experimental` advice for Copilot CLI Skills/Tasks, the `mcp.apps.enabled`
flag for OpenClaw, the App-only Apps support for Antigravity, and, for hosts
not listed in the official matrix, a note that the row comes from host docs,
release notes and the mcpclients.dev audit plus any cell without a source
marked not supported with its reason in `host protocol`. Without `--host` the
report is unchanged. `doctor` never writes host files; `setup` prints the same
summary and advice in `notes` and still writes only with `--apply`.

## Refresh checklist (rows older than 45 days)

The matrix freshness check in `console/tests/host-smoke.test.ts` validates the
global date in `HOST_MATRIX_CHECKED` and each row's optional `checkedAt` (ISO
`YYYY-MM-DD`, real calendar date, not in the future). A row uses its own
`checkedAt` when present and falls back to `HOST_MATRIX_CHECKED` otherwise. It
also fails on an `unknown` cell or default era without a concrete reason in
`unknownReason` (or `protocolNote`), or a host count other than 20. R410 adds
one offline staleness check with no network: when a row carries
`coversThrough`, the effective `checkedAt` must not be older than it, or the
test fails with `R410: <name> (<host>) is dated <date> but claims to cover host
releases through <date>; re-read the row sources or lower coversThrough`. Rows
older than **45 days** print a refresh warning that names the host and its
effective checked date; set `HOST_MATRIX_FRESHNESS_STRICT=1` to make an old row
fail the test.

When you refresh a row:

1. Read the host's **official changelog** and release notes for a newer verified
   build and changed capabilities.
2. Check the **MCP extension client matrix** and the host's client/extension
   documentation, then update `minVersion`, `verifiedVersion`, support cells,
   protocol era, `protocolNote` and `sources`.
3. Run **one smoke** against the host or its released config/CLI when a new host
   or a changed surface is added; record the result in the proof.
4. Set `checkedAt` on the refreshed row when other rows keep the old date
   (optional; without it the global `HOST_MATRIX_CHECKED` is the fallback),
   set `coversThrough` to the newest host release date the row covers, add
   `unverifiedReason` instead of guessing when a claim cannot be verified,
   update the "Checked on" date in this page, the dated source table and the
   `Host support (<date>)` heading in `console/docs/hosts/<host>.md`, then run
   `npx tsx tests/host-smoke.test.ts` from `console/`.

A row older than 45 days is due for refresh. Do not leave an `unknown` cell
without an explicit reason: an allowed entry has the reason in `unknownReason`
(or `protocolNote`), for example "Protocol era is unknown: no source states
..." (today only Microsoft 365 Copilot's protocol era).

## Sources

- [MCP extension client matrix](https://modelcontextprotocol.io/extensions/client-matrix)
- [MCP Apps overview (client support)](https://modelcontextprotocol.io/extensions/apps/overview)
- [PR #3642 — Kiro row (Kiro CLI 3.10.1 / IDE 1.7.2)](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3642)
- [PR #3655 — Inspector Client Credentials is not supported yet](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3655)
- [PR #3656 — Inspector docs up to 2.19.0](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3656)
- [PR #3664 — Strands Agents, mcp-use, fast-agent (frameworks/SDKs, out of scope)](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3664)
- [Inspector 2.19.0](https://github.com/modelcontextprotocol/inspector/releases/tag/2.19.0) and [2.20.0](https://github.com/modelcontextprotocol/inspector/releases/tag/2.20.0)
- [Inspector protocol eras](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/protocol-eras)
- [Kiro issue #12852](https://github.com/kirodotdev/Kiro/issues/12852)
- [Claude Code MCP support](https://mcpclients.dev/clients/claude-code/), [docs](https://code.claude.com/docs/en/mcp), [v2.1.349](https://github.com/anthropics/claude-code/releases/tag/v2.1.349), [v2.1.352](https://github.com/anthropics/claude-code/releases/tag/v2.1.352) and [v2.1.353](https://github.com/anthropics/claude-code/releases/tag/v2.1.353)
- [Codex MCP support](https://mcpclients.dev/clients/codex/), [MCP docs](https://developers.openai.com/codex/mcp), [0.174.0](https://github.com/openai/codex/releases/tag/rust-v0.174.0), [0.178.0](https://github.com/openai/codex/releases/tag/rust-v0.178.0) and [0.179.0](https://github.com/openai/codex/releases/tag/rust-v0.179.0)
- [Cursor MCP support](https://mcpclients.dev/clients/cursor/) and [MCP docs](https://cursor.com/docs/mcp)
- [VS Code MCP support](https://mcpclients.dev/clients/vs-code/)
- [Claude app MCP support](https://mcpclients.dev/clients/claude-app/), [connector authentication](https://claude.com/docs/connectors/building/authentication), [Enterprise Managed Auth](https://claude.com/docs/connectors/building/enterprise-managed-auth), [Desktop changelog](https://claude.com/docs/cowork/changelog), [Skills over MCP changelog](https://claude.com/changelog/mcp-servers-now-deliver-skills) and [claude-ai-mcp#45](https://github.com/anthropics/claude-ai-mcp/issues/45)
- [Goose MCP support](https://mcpclients.dev/clients/goose/), [config files](https://goose-docs.ai/docs/guides/config-files), [1.62.0](https://github.com/aaif-goose/goose/releases/tag/v1.62.0), [1.63.0](https://github.com/aaif-goose/goose/releases/tag/v1.63.0) and [issue #12068](https://github.com/aaif-goose/goose/issues/12068)
- [Hermes Agent MCP support](https://mcpclients.dev/clients/hermes-agent/), [MCP docs](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp), [MCP config reference](https://hermes-agent.nousresearch.com/docs/reference/mcp-config-reference), [v1.0.7](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.7) and [PR #172057](https://github.com/NousResearch/hermes-agent/pull/172057)
- [Devin Desktop / Windsurf MCP support](https://mcpclients.dev/clients/windsurf/), [Devin Desktop changelog](https://docs.devin.ai/desktop/changelog), [Devin release notes](https://docs.devin.ai/release-notes/overview), [Devin config file](https://docs.devin.ai/cli/reference/configuration/config-file), [Cascade MCP docs](https://docs.devin.ai/windsurf/plugins/cascade/mcp) and [docs.windsurf.com](https://docs.windsurf.com/plugins/cascade/mcp)
- [Claude Platform release notes (2026-12-18)](https://platform.claude.com/docs/en/release-notes/overview), [MCP connector images](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector) and [auto mode changes on 2027-02-16](https://claude.com/changelog/auto-mode-changes-february-16)
- [Gemini CLI MCP docs](https://geminicli.com/docs/tools/mcp-server/), [configuration](https://geminicli.com/docs/reference/configuration.md), [0.74.0](https://github.com/google-gemini/gemini-cli/releases/tag/v0.74.0), [0.74.1](https://github.com/google-gemini/gemini-cli/releases/tag/v0.74.1), [changelog](https://github.com/google-gemini/gemini-cli/blob/main/docs/changelogs/index.md), [#30500](https://github.com/google-gemini/gemini-cli/issues/30500), [#30522](https://github.com/google-gemini/gemini-cli/issues/30522) and [#30745](https://github.com/google-gemini/gemini-cli/issues/30745)
- [Copilot CLI MCP support](https://mcpclients.dev/clients/copilot-cli/), [v1.0.128](https://github.com/github/copilot-cli/releases/tag/v1.0.128), [Copilot MCP docs](https://docs.github.com/en/copilot/how-tos/provide-context/use-mcp-in-your-github-copilot-environment) and [Copilot CLI MCP config](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers)
- [Zed MCP support](https://mcpclients.dev/clients/zed/), [Zed MCP docs](https://zed.dev/docs/ai/mcp) and [v1.33.0](https://github.com/zed-industries/zed/releases/tag/v1.33.0)
- [Continue MCP support](https://mcpclients.dev/clients/continue/), [Continue MCP docs](https://docs.continue.dev/customize/deep-dives/mcp) and [MCPService.ts](https://github.com/continuedev/continue/blob/5522c6f44ca0ac3528b37244818fbfa39b5af470/extensions/cli/src/services/MCPService.ts)
- [OpenClaw MCP support](https://mcpclients.dev/clients/openclaw/), [CLI MCP docs](https://docs.openclaw.ai/cli/mcp), [MCP Apps](https://docs.openclaw.ai/cli/mcp/apps), [MCP Events](https://docs.openclaw.ai/automation/mcp-events) and [v2026.12.15](https://github.com/openclaw/openclaw/releases/tag/v2026.12.15)
- [OpenCode MCP support](https://mcpclients.dev/clients/opencode/), [changelog](https://opencode.ai/changelog), [MCP servers](https://opencode.ai/v2/docs/mcp-servers) and [config](https://opencode.ai/docs/config)
- [Google Antigravity MCP support](https://mcpclients.dev/clients/antigravity/), [MCP docs](https://antigravity.google/docs/mcp) and [CLI 1.5.29](https://github.com/google-antigravity/antigravity-cli/releases/tag/1.5.29)
- [Grok Build MCP support](https://mcpclients.dev/clients/grok-build/), [Grok Build changelog](https://x.ai/build/changelog) and [config paths](https://add-mcp.com/docs/agents)
- [Postman MCP support](https://mcpclients.dev/clients/postman/), [Events and CLI testing](https://blog.postman.com/whats-new-in-postman-mcp-events-and-cli-testing/), [MCP settings](https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/manage/) and [Events interact](https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/interact/)
- [Microsoft 365 Copilot MCP Apps](https://learn.microsoft.com/en-us/microsoft-365-copilot/extensibility/plugin-mcp-apps), [Copilot Studio MCP Apps](https://learn.microsoft.com/en-us/microsoft-copilot-studio/agents-experience/mcp-apps), [Copilot Studio MCP server](https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent) and [Copilot Studio update](https://www.microsoft.com/en-us/copilot/blog/copilot-studio/new-and-improved-mcp-apps-msagent-cli-and-other-powerful-agent-capabilities-in-microsoft-copilot-studio/)

- R410 sources (all read 2026-12-21): [Claude Code 2.1.353](https://github.com/anthropics/claude-code/releases/tag/v2.1.353), [Codex changelog](https://developers.openai.com/codex/changelog), [Codex 0.172.0](https://github.com/openai/codex/releases/tag/rust-v0.172.0), [Codex 0.179.0](https://github.com/openai/codex/releases/tag/rust-v0.179.0), [Goose v1.64.0](https://github.com/aaif-goose/goose/releases/tag/v1.64.0), [VS Code 1.151](https://code.visualstudio.com/updates/v1_151), [Copilot CLI v1.0.129](https://github.com/github/copilot-cli/releases/tag/v1.0.129), [OpenClaw v2026.12.17](https://github.com/openclaw/openclaw/releases/tag/v2026.12.17), [OpenClaw v2026.12.16](https://github.com/openclaw/openclaw/releases/tag/v2026.12.16), [OpenCode changelog](https://opencode.ai/changelog), [Antigravity CLI 1.6.1](https://github.com/google-antigravity/antigravity-cli/releases/tag/1.6.1), [Claude Desktop changelog](https://claude.com/docs/cowork/changelog), [Hermes Agent v1.0.8](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.8), [Gemini CLI v0.74.1](https://github.com/google-gemini/gemini-cli/releases/tag/v0.74.1), [Zed v1.33.0](https://github.com/zed-industries/zed/releases/tag/v1.33.0), [Inspector 2.20.0](https://github.com/modelcontextprotocol/inspector/releases/tag/2.20.0), [Grok Build changelog](https://x.ai/build/changelog).
- T195 sources (read 2026-12-22): [Claude Code MCP docs](https://code.claude.com/docs/en/mcp), [Claude Code permissions](https://code.claude.com/docs/en/permissions.md), [Claude Code 2.1.353](https://github.com/anthropics/claude-code/releases/tag/v2.1.353), [VS Code 1.147](https://code.visualstudio.com/updates/v1_147), [Copilot CLI v1.0.125](https://github.com/github/copilot-cli/releases/tag/v1.0.125).

The global checked date is stored in `HOST_MATRIX_CHECKED`; a row can override
it with `checkedAt`, and a refreshed row records `coversThrough` and optional
`unverifiedReason`. Update the module, this page, the host page and the tests
together when the matrix or a host release changes.
