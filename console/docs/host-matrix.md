# Host support matrix

Checked on **2026-12-18** (R206 re-checked the same day; R209 filled the eight
rows that had `unknown` from December 2026 releases, the MCP extension client
matrix and the host docs).

**Scope:** this matrix covers the 14 MCP hosts listed below. Client frameworks
and SDKs from [PR #3664](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3664)
— Strands Agents, mcp-use and fast-agent — are not hosts on this list and stay
out of scope.

The single source of truth is
`agent-env-mcp-server/src/lib/host-matrix.ts` (mirrored in
`console/agent-env-mcp-server/src/lib/host-matrix.ts`). `doctor --host <id>`,
`setup --host <id>` notes and this page use the same data. `console/tests/host-smoke.test.ts`
(R206 + R209) compares both copies byte for byte, checks the keys against
`SETUP_HOSTS`, checks the rows in this table against the code and checks that
every host has a page in `console/docs/hosts/`.

Values: **yes** = supported, **partial** = supported with limits, **no** = not
supported or not offered by the host, **unknown** = no source was found for
that cell; the reason is in the host's protocol note and in the `host advice`
output. `min` is the oldest version with the checked row; `checked` is the
newest verified build. The default protocol era is how the host starts a
connection: `legacy` means it starts on 2025-11-25 / 2025-06-18, `auto` means
the host negotiates 2026-07-28 through `server/discover` with a legacy
fallback, `modern` means it connects with `server/discover` on 2026-07-28
without a legacy handshake (Copilot CLI), and `unknown` means the matrix has no
era for it.

| Host | Min version | Verified version | Apps | CC | EMA | Skills | Tasks | Events | Default era |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Code (`claude-code`) | 2.1.332 | 2.1.339 | no | no | yes | yes | yes | no | auto |
| Codex (`codex`) | 0.174.0 | 0.174.0 | no | no | partial | no | no | no | auto (stdio); legacy on HTTP |
| Cursor (`cursor`) | 3.33.23 | 3.33.23 | yes | no | no | no | no | no | auto (HTTP); legacy on stdio |
| VS Code GitHub Copilot (`vscode`) | 1.147.0 | 1.149.0 | yes | no | yes | yes | yes | no | legacy (2025-11-25) |
| MCP Inspector (`inspector`) | 2.19.0 | 2.20.0 | yes | no | yes | yes | yes | yes | legacy (use `--protocol-era auto`) |
| Kiro (`kiro`) | Kiro CLI 3.10.1 / Kiro IDE 1.7.2 | Kiro CLI 3.10.3 | partial | yes | yes | yes | yes | no | auto |
| Claude Desktop (`claude-desktop`) | 18.35363.2 | 18.35363.2 | yes | no | yes | partial | yes | no | auto (2026-07-28 first; stdio legacy) |
| Goose (`goose`) | 1.62.0 | 1.62.0 | partial | no | no | no | no | no | auto |
| Hermes Agent (`hermes`) | 1.0.0 | 1.0.0 | no | no | no | no | no | partial (webhook) | auto |
| Windsurf (`windsurf`) | 3.16.16 | 3.16.16 | no | unknown | no | no | no | no | auto |
| Gemini CLI (`gemini-cli`) | 0.74.0 | 0.74.1 | no | unknown | unknown | no | unknown | unknown | legacy |
| Copilot CLI (`copilot-cli`) | 1.0.124 | 1.0.128 | no | yes | no | partial | partial | no | modern (2026-07-28) |
| Zed (`zed`) | 1.31.0 | 1.31.0 | no | unknown | no | no | no | no | legacy (2025-11-25) |
| Continue (`continue`) | 2.0.0 | 2.0.0 | partial | unknown | no | no | no | no | legacy (2025-11-25) |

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
- **Windsurf:** Desktop 3.16.16 / Devin CLI 3000.16.16 (2026-12-03) open with
  `server/discover` on 2026-07-28 (Desktop 3.10.67 added 2026-07-28 support).
  Apps (declared in 3000.11.234, removed in 3000.16.16), Tasks, Events, Skills
  and EMA are `no`; Client Credentials is `unknown` (no source: docs show
  dynamic registration / `oauthClientId` only).
- **Gemini CLI:** 0.74.0 (2026-12-15), verified 0.74.1 (2026-12-17). Legacy
  `initialize` handshake (issue #30500 reports a negotiated 2025-11-25
  connection); no `server/discover` probe was found. Apps is `no` (no `ui`
  extension; tools/resources/prompts only); Skills is `no` (local Agent Skills
  and extension bundles only). Client Credentials, EMA, Tasks and Events are
  `unknown` with no source (documented MCP OAuth is `dynamic_discovery` (DCR)
  and `google_credentials`; no `tasks/*`, `events/*` or ID-JAG material).
- **Copilot CLI:** Client Credentials fields need 1.0.124+, verified release
  1.0.128 (2026-12-16; the extension probe was 1.0.123). `server/discover`
  2026-07-28 with no downgrade accepted (1.0.81 added 2026-07-28). Client
  Credentials is `yes`; Skills and Tasks are `partial` (experimental mode only,
  `--experimental` or `/settings experimental on`; each served skill needs
  consent); Apps is `no` (no `ui` extension; an undocumented
  `copilot_cli_mcp_apps` flag exists); Events and EMA are `no`.
- **Zed:** v1.31.0 sends `initialize` on 2025-11-25 (2025-06-18 also accepted);
  Apps, EMA (no ID-JAG), Skills, Tasks and Events are `no`. Client Credentials
  is `unknown`: OAuth uses CIMD with a DCR fallback and no source mentions the
  `client_credentials` grant.
- **Continue:** 2.0.0 (probe `cn` 1.5.47 on 2026-10-30; repository read-only
  and no longer maintained, checked 2026-12-14). `initialize` on 2025-11-25.
  Apps is `partial`: the IDE GUI renders MCP App UI from `_meta.ui.resourceUri`
  but the client declares `capabilities: {}` and never advertises the `ui`
  extension. Client Credentials is `unknown` (DCR only in `MCPOauth.ts`); EMA,
  Skills, Tasks and Events are `no`.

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
- **Windsurf MCP refresh:** the tool list refreshes only with the manual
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

## What `doctor --host` reports

`doctor --host <id> --json` adds `hostMatrix` with `checkedAt`, versions,
`support`, `defaultProtocolEra`, `protocolNote`, `knownBugs`, `sources` and
`recommendations`. The text output adds `host support`, `host protocol` and one
`host advice` line per recommendation: for example
`AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1` for Kiro and Copilot CLI,
`--protocol-era auto` and the missing Client Credentials warning for Inspector,
the reconnect workaround for Kiro #12852 and Claude Desktop #45, the
`--experimental` advice for Copilot CLI Skills/Tasks, and, for hosts not listed
in the official matrix, a note that the row comes from host docs, release
notes and the mcpclients.dev audit plus any cell kept `unknown` with its reason
in `host protocol`. Without `--host` the report is unchanged. `doctor` never
writes host files; `setup` prints the same summary and advice in `notes` and
still writes only with `--apply`.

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
- [Claude Code MCP support](https://mcpclients.dev/clients/claude-code/) and [docs](https://code.claude.com/docs/en/mcp)
- [Codex MCP support](https://mcpclients.dev/clients/codex/) and [MCP docs](https://developers.openai.com/codex/mcp)
- [Cursor MCP support](https://mcpclients.dev/clients/cursor/) and [MCP docs](https://cursor.com/docs/mcp)
- [VS Code MCP support](https://mcpclients.dev/clients/vs-code/)
- [Claude app MCP support](https://mcpclients.dev/clients/claude-app/), [connector authentication](https://claude.com/docs/connectors/building/authentication), [Enterprise Managed Auth](https://claude.com/docs/connectors/building/enterprise-managed-auth), [Desktop changelog](https://claude.com/docs/cowork/changelog), [Skills over MCP changelog](https://claude.com/changelog/mcp-servers-now-deliver-skills) and [claude-ai-mcp#45](https://github.com/anthropics/claude-ai-mcp/issues/45)
- [Goose MCP support](https://mcpclients.dev/clients/goose/), [config files](https://goose-docs.ai/docs/guides/config-files), [1.62.0](https://github.com/aaif-goose/goose/releases/tag/v1.62.0), [1.63.0](https://github.com/aaif-goose/goose/releases/tag/v1.63.0) and [issue #12068](https://github.com/aaif-goose/goose/issues/12068)
- [Hermes Agent MCP support](https://mcpclients.dev/clients/hermes-agent/), [MCP docs](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp), [MCP config reference](https://hermes-agent.nousresearch.com/docs/reference/mcp-config-reference), [v1.0.7](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.7) and [PR #172057](https://github.com/NousResearch/hermes-agent/pull/172057)
- [Windsurf MCP support](https://mcpclients.dev/clients/windsurf/), [Cascade MCP docs](https://docs.devin.ai/windsurf/plugins/cascade/mcp) and [docs.windsurf.com](https://docs.windsurf.com/plugins/cascade/mcp)
- [Gemini CLI MCP docs](https://geminicli.com/docs/tools/mcp-server/), [changelog](https://github.com/google-gemini/gemini-cli/blob/main/docs/changelogs/index.md), [v0.74.0](https://github.com/google-gemini/gemini-cli/releases/tag/v0.74.0), [v0.74.1](https://github.com/google-gemini/gemini-cli/releases/tag/v0.74.1), [#30500](https://github.com/google-gemini/gemini-cli/issues/30500), [#30522](https://github.com/google-gemini/gemini-cli/issues/30522) and [#30745](https://github.com/google-gemini/gemini-cli/issues/30745)
- [Copilot CLI MCP support](https://mcpclients.dev/clients/copilot-cli/), [1.0.128 release](https://github.com/github/copilot-cli/releases/tag/v1.0.128) and [MCP docs](https://docs.github.com/en/copilot/how-tos/provide-context/use-mcp-in-your-github-copilot-environment)
- [Zed MCP support](https://mcpclients.dev/clients/zed/), [Zed MCP docs](https://zed.dev/docs/ai/mcp) and [v1.31.0 context_server](https://github.com/zed-industries/zed/tree/v1.31.0/crates/context_server)
- [Continue MCP support](https://mcpclients.dev/clients/continue/) and [MCPService.ts](https://github.com/continuedev/continue/blob/5522c6f44ca0ac3528b37244818fbfa39b5af470/extensions/cli/src/services/MCPService.ts)

The checked date is stored in `HOST_MATRIX_CHECKED`; update the module, this
page and the tests together when the matrix or a host release changes.
