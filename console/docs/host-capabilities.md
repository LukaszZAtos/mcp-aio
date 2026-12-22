# Host capability addendum (harness features)

Source date: **2026-12-22**.

First checked on **2026-12-19** (R279 / T68); refreshed on **2026-12-20**
(R407 / T135); re-read on **2026-12-21** by R410 / T133 with no capability
change (the host matrix version rows and dated source reads moved). Source
data: the
[mcpclients.dev client board](https://mcpclients.dev/) — 46 clients, feature
pages last updated **2026-12-14** — the
[official MCP extension client matrix](https://modelcontextprotocol.io/extensions/client-matrix),
and the dated host sources listed below (December 2026 releases, docs and
host issues). This page is a dated addendum to [host-matrix.md](host-matrix.md).
It does not change `host-matrix.ts`, the 20-host list, host ids, setup defaults,
the catalogue or any decision. The header `Source date` is checked by
`console/tests/host-smoke.test.ts`: the check fails when this date is older than
the newest dated supporting source already in the repository.

## Why this page exists

`host-matrix.md` answers six extension questions for the 20 hosts: Apps, Client
Credentials, EMA, Skills, Tasks and Events. It does not answer six harness
capabilities that decide how a host handles tools and user input: Elicitation,
Tool search, Code mode, Admin policy, Live tool lists and Sampling. This page
answers those six for the same 20 host ids, with a source and a date for every
cell or an explicit reason for `unknown`.

The 20 hosts and their ids are the same as in `host-matrix.md` and the host
smoke test. The official extension client matrix has no columns for these six
capabilities, so mcpclients.dev is the baseline dated per-client source; the
2026-12-20 refresh adds dated host release notes, docs and issues for the
December changes. mcpclients.dev does not list all 20 hosts and has no Sampling
feature page; those cells are `unknown` with the reason in
[Unknown cells and reasons](#unknown-cells-and-reasons), and the detail table
uses `undocumented` for capabilities no dated source names.

## Values

- **yes** — full support in the dated source.
- **partial** — supported with limits (for example form-only elicitation, an
  experimental opt-in, or a list refresh that needs a restart or a manual
  reload).
- **no** — the client is on the mcpclients.dev board and the dated source lists
  it as not supporting the feature.
- **unknown** — no dated source exists for this host and capability; the reason
  is recorded below. `unknown` is not a claim that the host lacks the feature.

## Capability table (data 2026-12-14, checked 2026-12-19, refreshed 2026-12-20)

| Host | Elicitation | Tool search | Code mode | Admin policy | Live tool lists | Sampling | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Code (`claude-code`) | yes | yes | partial | yes | yes | unknown | mcpclients.dev 2026-12-14; Claude Code 2.1.353 2026-12-18 |
| Codex (`codex`) | yes | yes | partial | yes | partial | unknown | mcpclients.dev 2026-12-14; Codex changelog 2026-12-17 |
| Cursor (`cursor`) | partial | yes | no | yes | partial | unknown | mcpclients.dev 2026-12-14; Cursor 3.31 2026-11-20 |
| VS Code GitHub Copilot (`vscode`) | yes | yes | no | yes | partial | unknown | mcpclients.dev 2026-12-14; VS Code #349603 2026-11-21 |
| MCP Inspector (`inspector`) | partial | unknown | unknown | unknown | partial | unknown | no source; Inspector docs 2026-12-20 |
| Kiro (`kiro`) | yes | yes | no | yes | partial | unknown | mcpclients.dev 2026-12-14 |
| Claude Desktop (`claude-desktop`) | partial | yes | partial | yes | no | unknown | mcpclients.dev 2026-12-14 |
| Goose (`goose`) | partial | yes | yes | partial | partial | unknown | mcpclients.dev 2026-12-14; Goose v1.64.0 2026-12-17 |
| Hermes Agent (`hermes`) | partial | yes | no | no | yes | unknown | mcpclients.dev 2026-12-14 |
| Devin Desktop (`windsurf`) | partial | yes | no | yes | no | unknown | mcpclients.dev 2026-12-14 |
| Gemini CLI (`gemini-cli`) | unknown | unknown | unknown | unknown | unknown | unknown | no source |
| Copilot CLI (`copilot-cli`) | yes | yes | yes | yes | yes | unknown | mcpclients.dev 2026-12-14 |
| Zed (`zed`) | no | no | no | no | yes | unknown | mcpclients.dev 2026-12-14 |
| Continue (`continue`) | no | no | no | no | no | unknown | mcpclients.dev 2026-12-14 |
| OpenClaw (`openclaw`) | partial | yes | yes | partial | yes | unknown | mcpclients.dev 2026-12-14 |
| OpenCode (`opencode`) | yes | yes | yes | yes | yes | unknown | mcpclients.dev 2026-12-14 |
| Google Antigravity (`antigravity`) | yes | yes | no | yes | yes | unknown | mcpclients.dev 2026-12-14 |
| Grok Build (`grok-build`) | yes | yes | yes | yes | no | unknown | mcpclients.dev 2026-12-14 |
| Postman (`postman`) | yes | no | no | partial | partial | unknown | mcpclients.dev 2026-12-14 |
| Microsoft 365 Copilot (`microsoft-365-copilot`) | unknown | unknown | unknown | unknown | unknown | unknown | no source |

Name mapping to the mcpclients.dev board: `vscode` is **VS Code**,
`claude-desktop` is **Claude app**, `hermes` is **Hermes Agent**, `windsurf` is
**Windsurf** (probed through Devin CLI 3000.16.16) and `antigravity` is the
**Antigravity** app row. mcpclients.dev also has a separate **Antigravity CLI**
row: Elicitation yes, Tool search yes, Code mode no, Admin policy yes, Live tool
lists partial. The host row here uses the app, because `host-matrix.md` marks
MCP Apps as App-only for Antigravity.

## What the cells mean (from the dated mcpclients.dev evidence)

- **Elicitation** — the client handles `elicitation/create` in form mode, URL
  mode or both. `partial` means one mode only or a gated/undocumented path:
  Cursor declares form mode only; Goose and Hermes Agent support form mode and
  decline URL mode; Windsurf's probe declares form mode but no doc confirms it
  is handled; OpenClaw declares both modes only when the opt-in MCP Apps host
  is on; Claude Desktop shows forms and links in chat on 2026-07-28
  connections but not in Cowork; Claude Code, Codex, VS Code, Kiro, Copilot
  CLI, OpenCode, Antigravity, Grok Build and Postman declare form and URL mode.
- **Tool search** — the client loads tool definitions on demand instead of
  sending every definition to the model. `no` for Postman (Agent Mode has no
  deferred loading), Zed and Continue; the rest of the tracked hosts support it
  fully (including Claude Desktop, Copilot CLI, Codex, Cursor, Windsurf and
  Hermes Agent).
- **Code mode** — the model writes a script that calls tools. `yes` for Goose,
  Copilot CLI, OpenClaw, OpenCode and Grok Build; `partial` for Claude Code
  (experimental, off by default), Codex (`features.code_mode` under
  development, off by default) and Claude Desktop (experimental opt-in in the
  Code tab); `no` for the other tracked hosts.
- **Admin policy** — an organization admin can allow, block or pre-approve
  servers and the client enforces it. `yes` for Claude Code, Codex, Cursor,
  VS Code, Kiro, Claude Desktop, Devin Desktop, Copilot CLI, OpenCode,
  Antigravity and Grok Build; `partial` for Goose (install allowlist only),
  OpenClaw (policy reports drift but does not block at runtime) and Postman
  (Agent Mode only); `no` for Hermes Agent, Zed and Continue.
- **Live tool lists** — the client re-lists tools after a list-changed notice
  without a restart. `yes` for Claude Code, Hermes Agent, Copilot CLI, Zed,
  OpenClaw, OpenCode and Antigravity; `partial` for VS Code (server side
  refreshes, but the open Configure Tools picker keeps a stale list until it is
  reopened, open issue #349603), Codex (behind the `mcp_tool_list_changed`
  flag; lazy stdio startup uses cached lists), Cursor (2025-11-25 sessions
  only), Kiro (IDE ignore issue closed for CLI 2.14.0, IDE version not
  confirmed), Goose (2025-11-25 fallback only, no `subscriptions/listen` on
  2026-07-28; v1.64.0 does not change that), Inspector (default only flags
  the list indicator; `autoRefreshOnListChanged` is opt-in) and Postman (marks
  lists as updated for a manual reload); `no` for Claude Desktop (stale cached
  list, open issue #45), Devin Desktop, Continue and Grok Build.
- **Sampling** — client-side `sampling/createMessage` support. No dated source
  exists for any host (see below).

## December 2026 host changes (read 2026-12-20)

These dated changes are reflected in the detail table below. The main table
keeps the 20 hosts and 8 columns; its cells change only where a newer dated
source supersedes the 2026-12-14 board.

- **Claude Code 2.1.353 (2026-12-18)**: app-only tools marked
  `_meta.ui.visibility: ["app"]` stay hidden from the model, and the local Mods
  `$.mcp.call` API takes `{ asApp: true }` to call them. The release also fixes
  missed tool-list changes during tool calls. [Claude Code MCP docs](https://code.claude.com/docs/en/mcp)
  (read 2026-12-20) describe form and URL elicitation, resources, prompts and
  interactive `list_changed` refresh. Events are an opt-in public beta from
  v2.1.349 with `CLAUDE_CODE_EXPERIMENTAL_MCP_EVENTS=1` on 2026-07-28 HTTP and
  stdio connections only (not claude.ai connectors); they stay off by default.
- **Inspector security advisory GHSA-6977-jcvm-w66h (published 2026-12-11)**:
  patched in Inspector 2.19.0 / 1.0.9. An app host must reject an app
  `tools/call` when the tool visibility excludes `"app"`; absent visibility
  defaults to `["model", "app"]` and explicit `["model"]` or `[]` is refused.
  [Inspector release 2.19.0](https://github.com/modelcontextprotocol/inspector/releases/tag/2.19.0).
  [Inspector configuration docs](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/configuration)
  (read 2026-12-20) document elicitation capability selection, resources,
  prompts and the opt-in `autoRefreshOnListChanged` setting. The model-side
  hide of `["app"]` tools is `undocumented` in Inspector.
- **Goose v1.64.0 (2026-12-17)**: preserves `CallToolResult._meta` for MCP App
  tool results over ACP (PR #14150), sanitizes Unicode tags in MCP tool
  definitions at discovery (PR #14059) and retries the legacy stdio handshake
  after disconnect (PR #13956). It does not add `subscriptions/listen` for
  2026-07-28: the [mcpclients.dev Goose probe](https://mcpclients.dev/clients/goose/)
  (checked 2026-12-08) still finds live tool lists partial (2025-11-25 fallback
  only), elicitation form-only, MCP Apps Desktop-only and Sampling untracked.
- **VS Code issue #349603 (opened 2026-11-21, still open 2026-12-20)**: the
  open Configure Tools picker keeps a stale tool list after a server sends
  `notifications/tools/list_changed`; closing and reopening it shows the
  current rows. The server side is cleared (the notification and fresh
  `tools/list` work). VS Code therefore stays `partial` for live tool lists.
- **Cursor IDE 3.31 (2026-11-20)**: tool search matches words in tool
  descriptions, not only names; MCP Apps in agent chat can call tools on their
  own server without an approval prompt, while "tools their server hides from
  apps stay off-limits". This is visibility gating at the app-call boundary;
  the field name and model-side hiding stay `undocumented`. Cursor also
  documents Tools, Prompts, Resources, Roots, Elicitation (form only) and Apps,
  with live tool lists partial (2025-11-25 sessions only).
- **Codex changelog (2026-12-17)**: lazy stdio MCP startup with cached tool
  lists, shared MCP connections and retry of transient MCP HTTP startup
  failures on later turns (#67948). Live tool lists stay `partial` behind the
  `mcp_tool_list_changed` flag; Streamable HTTP stays on the 2025-06-18 legacy
  era.

The proposed host-attested app-origin marker in
[ext-apps issue #738](https://github.com/modelcontextprotocol/ext-apps/issues/738)
(`_meta["io.modelcontextprotocol/ui"] = { "initiator": "app" }`) is still open
on 2026-12-20. No host documents it, so every App-origin marker cell below is
`undocumented`; Claude Code's `{ asApp: true }` is a local Mods API option, not
a documented wire marker. `undocumented` means no dated source names the
feature; it is not a claim that the host lacks it.

## Host guidance refresh (T195 / R470, read 2026-12-22)

These dated limits and setup notes supplement the host matrix. They change no
tool, default, host row or setup command; every statement names the host
version and read date.

- **Claude Code 2.1.353 (2026-12-18; MCP and permissions docs read 2026-12-22):**
  - **Tool search is on by default and defers MCP tool definitions.** Only tool
    names and server instructions load at session start;
    `ENABLE_TOOL_SEARCH=false`, a model/gateway that rejects tool search, or
    `_meta["anthropic/alwaysLoad"]` loads tools upfront. Upfront server
    instructions and tool descriptions are cut at 4,096 characters and
    tool-search-loaded descriptions at 16,384 characters
    (`CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH` overrides both, v2.1.280+).
  - **Output persistence and caps:** the default
    `MAX_MCP_OUTPUT_TOKENS` limit is 25,000 tokens; a foreground successful text
    result over 50,000 characters is saved under
    `~/.claude/projects/.../tool-results/` and replaced by a file reference
    (`_meta["anthropic/maxResultSizeChars"]` raises that character threshold up
    to 500,000 without changing the token limit). An HTTP/SSE response body over
    16 MiB after decompression fails; a WebSocket message over 16 MiB closes the
    connection. Error text over about 11,000 characters keeps the first and last
    5,000 characters.
  - **Tasks and skills limits:** MCP tasks need v2.1.304+; a main-conversation
    MCP call running past two minutes moves to a background task (Code Mode
    waits up to ten minutes), managed in `/tasks`. Skills over MCP needs
    v2.1.331+ (claude.ai connectors v2.1.347+), generally available in 2.1.353;
    each server shows up to 100 skills, scanned skills are limited to 16 MiB and
    512 files, and `.zip` archives or system files fail to load. Events stay
    opt-in beta from v2.1.349 with `CLAUDE_CODE_EXPERIMENTAL_MCP_EVENTS=1` on
    2026-07-28 HTTP/stdio.
  - **Permission caveat:** MCP **parameter** rules work only through the
    `--disallowedTools` CLI flag. When loading settings files, Claude Code skips
    any `mcp__` rule that has parentheses (shown in the invalid-settings dialog
    and `claude doctor`). Do not rely on a settings-file parameter rule; use
    `--disallowedTools`, whole-tool rules such as `mcp__<server>__<tool>`, or
    `/permissions` for allow/ask/deny decisions.
- **VS Code 1.147 (2026-11-18; release notes read 2026-12-22):**
  Skills over MCP (SEP-2640) is enabled by default in 1.147; the first connection
  to a server that provides skills asks for consent, and the opt-out is
  `chat.agentHost.mcpSkills.enabled`. The Local harness is deprecated and will
  be removed in February 2027: use `.mcp.json` or
  `~/.copilot/mcp-config.json` with `mcpServers`; `.vscode/mcp.json` with
  `servers` is the legacy Local-harness shape (`env_check` with
  `clientConfigPaths` reports it). The matrix row stays at the 1.151.1 docs read
  2026-12-21 that describe MCP skills as experimental and off by default; check
  the setting in the installed build before assuming either default.
- **Copilot CLI 1.0.125 (2026-12-11; release notes read 2026-12-22):**
  - **Timeouts:** MCP tool calls no longer wait indefinitely for a server to
    start, restart or re-authorize; stalled waits time out and cancellation
    takes effect promptly. Stalled Microsoft Entra MCP sign-in renewals time out
    after 45 seconds instead of blocking later sign-in attempts for that server.
  - **Secret scoping:** MCP servers from repository plugins and project agents
    cannot access the user's stored MCP secrets; user-configured servers keep
    access. Keep `mcp-aio` user-configured when it needs a stored credential, or
    use OAuth or a header reference from the environment
    (`${env:AENV_TOKEN}`).
  - `1.0.125+` also keeps a remote MCP server connected when a subscription OAuth
    access token expires and can be refreshed, and no longer fails Gemini
    sessions with HTTP 400 on complex MCP tool parameter schemas.

Sources (read 2026-12-22): [Claude Code MCP docs](https://code.claude.com/docs/en/mcp),
[Claude Code permissions](https://code.claude.com/docs/en/permissions.md),
[Claude Code 2.1.353](https://github.com/anthropics/claude-code/releases/tag/v2.1.353),
[VS Code 1.147](https://code.visualstudio.com/updates/v1_147),
[Copilot CLI v1.0.125](https://github.com/github/copilot-cli/releases/tag/v1.0.125).

## Inspector download approval advisory (read 2026-12-21)

[GHSA-pm8r-w6jq-59hg](https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-pm8r-w6jq-59hg)
(Low, published 2026-12-18) affects `@modelcontextprotocol/inspector` <= 2.19.0:
a departing MCP App view can execute a pending `ui/download-file` or HTTP(S)
link opening after it starts navigating away while the synchronous
confirmation is open. It is fixed in 2.20.0 (published 2026-12-18) by binding
the confirmation to the requesting view (#3334, #3335). **Inspector 2.20.0 or
newer is the minimum safe version.** This note changes no host count, host id,
matrix row or setup default.

## Skills availability (R425 / T153, read 2026-12-21)

Skills over MCP is the official MCP Skills extension
(`io.modelcontextprotocol/skills`, SEP-2640 Final, merged 2026-09-13). A server
declares the `resources` capability and the extension in `server/discover`;
`skills/list` and `skills/get` enumerate skills, and skill files are read with
`resources/read` (`resources/directory/read` is optional and MCP-AIO does not
use it). Sources read 2026-12-21: the
[Skills extension overview](https://modelcontextprotocol.io/extensions/skills/overview),
[Claude Code 2.1.353](https://github.com/anthropics/claude-code/releases/tag/v2.1.353)
and [Claude Code skills docs](https://code.claude.com/docs/en/skills),
[Claude changelog: Skills from MCP servers are generally available](https://claude.com/changelog/skills-from-mcp-servers-are-generally-available)
(2026-12-18),
[OpenCode skills docs](https://opencode.ai/docs/skills/) and
[OpenCode 2.6.0](https://opencode.ai/changelog/v2.6.0) (2026-12-17), and
[Codex skills docs](https://developers.openai.com/codex/skills).

- **Claude Code 2.1.353 (2026-12-18):** Skills from MCP servers are generally
  available; the matrix minimum is 2.1.332 (the Claude Code docs list 2.1.331
  and 2.1.347+ for claude.ai connectors). Claude Code also loads project
  skills from `.claude/skills/<name>/SKILL.md`, including parent and nested
  directories.
- **OpenCode 2.6.0 (2026-12-17):** connected MCP servers expose skills as
  `<server>:<skill>` by default. OpenCode reads nothing from the server until
  a skill or file is used and checks each file against the listed size and
  digest. OpenCode also loads `.opencode/skills/`, `.agents/skills/` and
  `.claude/skills/` project folders.
- **Codex 0.179.0 (2026-12-17):** Codex loads project skills from
  `.agents/skills/` from the working directory up to the repository root. It
  does not call `skills/list` or read skill files with `resources/read`;
  skills are distributed as local folders or plugins, so Skills over MCP stays
  `no`.
- **VS Code GitHub Copilot 1.151.1:** Skills from MCP servers is experimental
  and off by default (`chat.agentHost.mcpSkills.enabled`, Copilot harness
  only), so Skills over MCP is `partial`.

`undocumented` means no dated source names that cell; it is not a claim that
the host lacks the feature. `partial` means supported with limits (an
experimental opt-in flag, a consent prompt, or only some surfaces). A host
with `no` or `undocumented` in both capability columns has neither path for
the repository skill; a copied skill or plugin or another host is needed.

| Host id | Project skill folders | Skills over MCP (`skills/list`, `resources/read`) | Not supported / limits | Dated source |
| --- | --- | --- | --- | --- |
| `claude-code` | yes | yes | Skills over MCP needs 2.1.332+ (docs list 2.1.331; claude.ai connectors 2.1.347+), generally available in 2.1.353; project `.claude/skills/` | Claude Code 2.1.353 (2026-12-18); Claude Code skills and MCP docs read 2026-12-21 |
| `codex` | yes | no | `.agents/skills` from CWD up to the repository root; no `skills/list` or `resources/read` for skills; 0.179.0 lists local skills across enabled authorities; plugins bundle skills | Codex 0.179.0 (2026-12-17); Codex skills docs read 2026-12-21 |
| `cursor` | yes | no | `.agents/skills/`, `.cursor/skills/`; reads `.claude/skills/` for compatibility; no Skills over MCP | Cursor skills docs read 2026-12-21; mcpclients.dev 2026-12-14 |
| `vscode` | yes | partial | Local project and user skill folders; Skills from MCP servers is experimental and off by default (`chat.agentHost.mcpSkills.enabled`), Copilot harness only | VS Code Agent Skills docs read 2026-12-21; 1.151.1 (2026-12-19) |
| `inspector` | undocumented | yes | Modern or auto era only; `skills/list`, `skills/get`, digest and frontmatter checks; no local project skill folder source | Inspector 2.20.0 (2026-12-18); Inspector docs read 2026-12-21 |
| `kiro` | yes | yes | Workspace `.kiro/skills/` (and `.agents/skills/` in CLI 3.7.1+); MCP skills as `mcp/<server>::<skill>` since CLI 3.7.0 with load approval | Kiro Agent Skills docs read 2026-12-21; Kiro CLI 3.10.3 |
| `claude-desktop` | undocumented | partial | Desktop connectors do not deliver Skills over MCP; skills work in Claude Code 2.1.331+ and Claude web/mobile; no local project folder source for the Desktop app | Claude changelog 2026-12-18; Claude Desktop docs read 2026-12-21 |
| `goose` | yes | no | `.agents/skills/` project and `~/.agents/skills/`; reads `.goose/skills/` and `.claude/skills/` for compatibility; v1.64.0 has no Skills over MCP | Goose skills docs read 2026-12-21; Goose v1.64.0 (2026-12-17) |
| `hermes` | undocumented | no | No dated source for project skill folders or Skills over MCP; host-matrix marks Skills not supported | Hermes Agent 1.0.0; host-matrix read 2026-12-21 |
| `windsurf` | undocumented | no | No dated source for local project skill folders or Skills over MCP; host-matrix marks Skills not supported | Devin Desktop 3.17.16 (2026-12-17); host-matrix read 2026-12-21 |
| `gemini-cli` | yes | no | Local Agent Skills or extension bundles; no `skills/list` or `skill://` in released 0.74.1 (the SEP-2640 prototype is a community fork) | Gemini CLI 0.74.1 (2026-12-17); host-matrix read 2026-12-21 |
| `copilot-cli` | yes | partial | 1.0.129+ loads `.copilot/skills/` in trusted workspaces; Skills over MCP needs `--experimental` and per-skill consent | Copilot CLI 1.0.129 (2026-12-18), read 2026-12-21 |
| `zed` | undocumented | no | No dated source for project skill folders or Skills over MCP; no skills extension in host-matrix | Zed 1.33.0 (2026-12-16); host-matrix read 2026-12-21 |
| `continue` | undocumented | no | Repository read-only since 2026-12-14; no dated source for project skill folders or Skills over MCP | Continue 2.0.0; mcpclients.dev 2026-12-14; host-matrix read 2026-12-21 |
| `openclaw` | undocumented | no | No dated source for project skill folders or Skills over MCP; host-matrix marks Skills not supported | OpenClaw 2026.12.17 (2026-12-21); host-matrix read 2026-12-21 |
| `opencode` | yes | yes | `.opencode/skills/`, `.agents/skills/`, `.claude/skills/`; 2.6.0+ exposes server skills as `<server>:<skill>` by default, reads nothing until use and checks size and digest | OpenCode 2.6.0 (2026-12-17); OpenCode skills docs and changelog read 2026-12-21 |
| `antigravity` | undocumented | no | No dated source for project skill folders or Skills over MCP; host-matrix marks Skills not supported | Antigravity App 2.39.0 / CLI 1.6.1 (2026-12-18); host-matrix read 2026-12-21 |
| `grok-build` | undocumented | no | Skills use the `x.ai/skills/list` protocol, not SEP-2640; no dated source for project skill folders | Grok Build 2.0.13 changelog (2026-12-05); host-matrix read 2026-12-21 |
| `postman` | undocumented | partial | Declares `io.modelcontextprotocol/skills` and calls `skills/list` and `skills/get`; no dated source for local project skill folders | Postman docs read 2026-12-20; host-matrix read 2026-12-21 |
| `microsoft-365-copilot` | undocumented | no | No dated source for project skill folders or Skills over MCP; host-matrix marks Skills not supported | Microsoft Learn read 2026-12-20; host-matrix read 2026-12-21 |

## Per-host detail table (read 2026-12-20)

Each row records the December capabilities with a dated source. `undocumented`
replaces a guess. The main table keeps `unknown` for Sampling (it is the
mcpclients.dev addendum column); the detail table marks Sampling `undocumented`
for all 20 hosts because no dated per-host source tracks `sampling/createMessage`.

| Host id | `_meta.ui.visibility` / `["app"]` | App-origin marker | Structured output | Elicitation | Sampling | Resources | Prompts | Not supported / limits | Dated source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-code` | yes | undocumented | partial | yes | undocumented | yes | yes | No MCP Apps rendering; Events opt-in beta only (v2.1.349+, env flag, 2026-07-28 HTTP/stdio); non-interactive refresh refreshes tools only | Claude Code 2.1.353 (2026-12-18); Claude MCP docs read 2026-12-20 |
| `codex` | undocumented | undocumented | undocumented | yes | undocumented | undocumented | undocumented | Live lists partial (`mcp_tool_list_changed` flag; cached stdio lists); Streamable HTTP stays 2025-06-18 legacy; Apps no | Codex changelog 2026-12-17; mcpclients.dev 2026-12-14 |
| `cursor` | partial | undocumented | undocumented | partial | undocumented | yes | yes | Field name undocumented; form elicitation only; live lists only 2025-11-25 sessions; no Tasks/Events/Skills/CIMD/ID-JAG/code mode | Cursor IDE 3.31 (2026-11-20); mcpclients.dev 2026-12-14 |
| `vscode` | undocumented | undocumented | undocumented | yes | undocumented | yes | yes | Open #349603: Configure Tools picker stale until reopened; Events no; code mode no | VS Code #349603 (2026-11-21); VS Code MCP docs read 2026-12-20; mcpclients.dev 2026-12-14 |
| `inspector` | partial | undocumented | undocumented | partial | undocumented | yes | yes | Advisory 2.19.0/1.0.9 enforces app-call visibility; model-side hide undocumented; list refresh opt-in (`autoRefreshOnListChanged`); `elicitCapability` documented for `mcpdo` only | Inspector advisory GHSA-6977 (2026-12-11); Inspector docs read 2026-12-20 |
| `kiro` | undocumented | undocumented | undocumented | yes | undocumented | undocumented | undocumented | Live lists partial (IDE version not confirmed); code mode no | mcpclients.dev 2026-12-14 |
| `claude-desktop` | undocumented | undocumented | undocumented | partial | undocumented | undocumented | undocumented | Stale cached tool list (#45); Cowork lacks elicitation links; no Events; Apps and Tasks yes | mcpclients.dev 2026-12-14 |
| `goose` | undocumented | undocumented | undocumented | partial | undocumented | undocumented | undocumented | Live lists partial (2025-11-25 fallback only; no `subscriptions/listen` on 2026-07-28); form elicitation only; Apps Desktop-only; no Skills/Tasks/Events | Goose v1.64.0 (2026-12-17); mcpclients.dev 2026-12-14 |
| `hermes` | undocumented | undocumented | undocumented | partial | undocumented | undocumented | undocumented | Form elicitation only (URL declined); code mode no; Admin policy no | mcpclients.dev 2026-12-14 |
| `windsurf` | undocumented | undocumented | undocumented | partial | undocumented | undocumented | undocumented | Live lists no (manual refresh); Apps removed in 3000.16.16; no Events | mcpclients.dev 2026-12-14; Devin Desktop page 2026-12-19 |
| `gemini-cli` | undocumented | undocumented | undocumented | undocumented | undocumented | yes | yes | Tools, resources and prompts only; no Apps/Tasks/Events/Skills; open issues #30500, #30522, #30745 | Gemini CLI 0.74.1 (2026-12-17); host-matrix 2026-12-18 |
| `copilot-cli` | undocumented | undocumented | undocumented | yes | undocumented | undocumented | undocumented | Apps no; Skills and Tasks experimental; no Events | mcpclients.dev 2026-12-14 |
| `zed` | undocumented | undocumented | undocumented | no | undocumented | undocumented | undocumented | Tool search, code mode and Admin policy no; live lists yes | mcpclients.dev 2026-12-14 |
| `continue` | undocumented | undocumented | undocumented | no | undocumented | undocumented | undocumented | Tool search, code mode, Admin policy and live lists no | mcpclients.dev 2026-12-14 |
| `openclaw` | undocumented | undocumented | undocumented | partial | undocumented | undocumented | undocumented | Apps opt-in (`mcp.apps.enabled`); both elicitation modes only with the opt-in Apps host; Admin policy reports drift only | mcpclients.dev 2026-12-14 |
| `opencode` | undocumented | undocumented | undocumented | yes | undocumented | undocumented | undocumented | MCP Apps not rendered by the CLI | mcpclients.dev 2026-12-14 |
| `antigravity` | undocumented | undocumented | undocumented | yes | undocumented | undocumented | undocumented | MCP Apps renders in the App only (2.34.0+), not the CLI; code mode no | mcpclients.dev 2026-12-14 |
| `grok-build` | undocumented | undocumented | undocumented | yes | undocumented | undocumented | undocumented | No app bridge; live lists no; Events/Tasks/Skills no | mcpclients.dev 2026-12-14 |
| `postman` | undocumented | undocumented | yes | yes | undocumented | undocumented | undocumented | Apps partial (Preview renders UI but does not declare `io.modelcontextprotocol/ui`); tool search and code mode no; Tasks/EMA/Client Credentials no | Postman docs read 2026-12-20; mcpclients.dev 2026-12-14 |
| `microsoft-365-copilot` | undocumented | undocumented | undocumented | undocumented | undocumented | undocumented | undocumented | Apps yes (preview) only; no dated source for these capabilities; protocol era unknown | Microsoft Learn read 2026-12-20; host-matrix 2026-12-18 |

## Sampling stays off by default

Sampling was deprecated in the MCP specification on **2026-07-28** (SEP-2577):
it stays functional for at least twelve months, but new implementations should
not adopt it. In MCP-AIO the `ai_complete` sampling fallback stays **off by
default** (`AGENT_ENV_SAMPLING_ENABLED=0`, decisions D7/D22) and the
deprecation changes no behaviour. The server advertises no sampling capability
of its own. The Sampling column is `unknown` for all 20 hosts because neither
mcpclients.dev (11 feature columns, no Sampling page; the feature path returned
404 on 2026-12-19) nor the official extension client matrix tracks per-client
sampling support. This page does not present sampling as a capability to adopt.

## Unknown cells and reasons

- **MCP Inspector (`inspector`)** — Inspector is not one of the 46 clients on
  the mcpclients.dev board (checked 2026-12-14). On 2026-12-20 the Inspector
  configuration docs give Elicitation (`elicitCapability`), Live tool lists
  (`autoRefreshOnListChanged`) and Resources/Prompts, and advisory
  GHSA-6977-jcvm-w66h covers app-call visibility. Tool search, Code mode,
  Admin policy and Sampling stay `unknown` (no dated source).
- **Gemini CLI (`gemini-cli`)** — all five capability cells and Sampling are
  `unknown`: Gemini CLI left the mcpclients.dev board on 2026-11-27 (last row
  C tier, rechecked 2026-11-23 for the older spec era), so there is no current
  dated source for these capabilities. No dated source exists.
- **Microsoft 365 Copilot (`microsoft-365-copilot`)** — all five capability
  cells and Sampling are `unknown`: the client is not on the mcpclients.dev
  board, and its official-matrix row is empty for these capabilities. No dated
  source exists.
- **Sampling (`sampling`)** — `unknown` for every host: no per-client source
  exists in mcpclients.dev or the official extension client matrix.

## Schema compatibility (R436 / T163, read 2026-12-22)

The read-only host-schema scan covers all 382 published input schemas and is
recorded in [host-schema-scan.md](host-schema-scan.md). It changes no
`tools/list` bytes. The main risks on strict hosts are:

- **OpenAI strict function calling and Gemini API:** 26 schemas use
  `propertyNames` on open-ended objects (the report names all 26); all 382
  schemas declare draft-2020-12 `$schema`, which VS Code's default AJV setup
  reports as a missing meta-schema. OpenAI strict mode would return HTTP 400
  for the 26; Gemini documents `propertyNames` as unsupported.
- **Codex CLI:** silently drops `propertyNames` and constraints it does not
  model (26 `propertyNames` tools and 3 `pattern` tools: `golden_task_save`,
  `task_remove`, `task_update`); the largest schema is 4,616 bytes, below its
  5,000-byte compaction budget.
- **Cursor:** `agent_create`, `agent_rotate_token`, `agent_update` and
  `token_create` use an `anyOf` integer/null shape reported to fail argument
  validation.
- **VS Code:** `audit_verify` uses a string/object `anyOf` in the reported
  validation failure shape, in addition to the 382 draft-2020-12 `$schema`
  declarations.
- **claude.ai connectors:** 13 schemas have nested object/array-of-object
  properties matching the reported claude.ai issue that silently strips them.
- **Depth and size:** maximum depth is 9 (`goal_create`, `goal_update`), below
  the documented OpenAI limit of 10 and Gemini limit of 32; the largest schema
  is 4,616 bytes (`continuous_improvement_experiment`). Other hosts' limits
  are `unknown` where no dated source exists.

The report lists the safe rewrite for each group (flatten to plain
`type: object` with simple properties and move constraints to the description
or server-side validation); none is applied in R436.

## Limits

- The evidence behind each cell belongs to mcpclients.dev and is dated
  2026-12-04 to 2026-12-14 per cell; the aggregate date is 2026-12-14. A new
  host release can change a cell before the next refresh. Re-check this page
  with the host matrix refresh checklist in `host-matrix.md` (rows older than 45
  days are due).
- `partial` covers different limits per host (a missing mode, an experimental
  flag, a manual reload). Read the short evidence notes above before advising a
  user; a `yes` does not mean every sub-mode of a feature is supported.
- These are client-side harness capabilities. They do not change what the MCP
  server offers or how `doctor`/`setup` behave, and they do not add host rows.

## Sources (checked 2026-12-19, refreshed 2026-12-22, skills read 2026-12-21)

- [Claude Code 2.1.353](https://github.com/anthropics/claude-code/releases/tag/v2.1.353)
  (2026-12-18) and [Claude Code MCP docs](https://code.claude.com/docs/en/mcp)
  (read 2026-12-20)
- [Inspector advisory GHSA-6977-jcvm-w66h](https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-6977-jcvm-w66h)
  (2026-12-11; patched 2.19.0 / 1.0.9) and
  [Inspector configuration docs](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/configuration)
  (read 2026-12-20)
- [Goose v1.64.0](https://github.com/aaif-goose/goose/releases/tag/v1.64.0)
  (2026-12-17) and [mcpclients.dev Goose probe](https://mcpclients.dev/clients/goose/)
  (checked 2026-12-08)
- [VS Code issue #349603](https://github.com/microsoft/vscode/issues/349603)
  (opened 2026-11-21, open 2026-12-20) and
  [VS Code MCP docs](https://code.visualstudio.com/docs/copilot/customization/mcp-servers)
  (read 2026-12-20)
- [Cursor IDE 3.31 release notes](https://cursor.com/docs/release-notes/ide)
  (2026-11-20)
- [Codex changelog](https://developers.openai.com/codex/changelog) (2026-12-17)
- [ext-apps issue #738](https://github.com/modelcontextprotocol/ext-apps/issues/738)
  (open 2026-12-20)
- [mcpclients.dev scorecard](https://mcpclients.dev/) (46 clients, board last
  updated 2026-12-14)
- [Elicitation](https://mcpclients.dev/features/elicitation/) (17 full / 8
  partial of 46)
- [Tool search](https://mcpclients.dev/features/tool_search/) (27 full / 7
  partial)
- [Code mode](https://mcpclients.dev/features/code_mode/) (8 full / 10 partial)
- [Admin policy](https://mcpclients.dev/features/admin_policy/) (25 full / 9
  partial)
- [Live tool lists](https://mcpclients.dev/features/list_changed/) (16 full /
  10 partial)
- [Official MCP extension client matrix](https://modelcontextprotocol.io/extensions/client-matrix)
- [Sampling deprecation, SEP-2577](https://modelcontextprotocol.io/seps/2577-deprecate-roots-sampling-and-logging)
- `host-matrix.md` and `agent-env-mcp-server/src/lib/host-matrix.ts` for the 20
  host ids
- Skills availability sources read 2026-12-21:
  [Skills extension overview](https://modelcontextprotocol.io/extensions/skills/overview),
  [Claude Code skills](https://code.claude.com/docs/en/skills),
  [Claude Skills GA changelog](https://claude.com/changelog/skills-from-mcp-servers-are-generally-available),
  [OpenCode skills](https://opencode.ai/docs/skills/),
  [OpenCode 2.6.0](https://opencode.ai/changelog/v2.6.0),
  [Codex skills](https://developers.openai.com/codex/skills),
  [VS Code Agent Skills](https://code.visualstudio.com/docs/copilot/customization/agent-skills),
  [Kiro skills](https://kiro.dev/docs/skills),
  [Goose skills](https://block.github.io/goose/docs/guides/context-engineering/using-skills/),
  [Cursor skills](https://cursor.com/docs/context/skills)
