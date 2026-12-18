# Host support matrix

Checked on **2026-12-18** (R206 re-checked the same day).

**Scope:** this matrix covers the 14 MCP hosts listed below. Client frameworks
and SDKs from [PR #3664](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3664)
— Strands Agents, mcp-use and fast-agent — are not hosts on this list and stay
out of scope.

The single source of truth is
`agent-env-mcp-server/src/lib/host-matrix.ts` (mirrored in
`console/agent-env-mcp-server/src/lib/host-matrix.ts`). `doctor --host <id>`,
`setup --host <id>` notes and this page use the same data.

Values: **yes** = supported, **partial** = supported with limits, **no** = not
supported or not offered by the host, **unknown** = the host is not listed in
the official extension client matrix and no verified claim is made.

Extensions: Apps = MCP Apps (`io.modelcontextprotocol/ui`), CC = OAuth Client
Credentials, EMA = Enterprise-Managed Authorization (enterprise auth / ID-JAG),
Skills = Skills over MCP, Tasks = MCP Tasks, Events = MCP Events. The default
protocol era is how the host starts a connection: `legacy`/`auto`/`modern` are
Inspector's `--protocol-era` values; `auto` for other hosts means the host
negotiates 2026-07-28 with a legacy fallback, `legacy` means it starts on
2025-11-25 / 2025-06-18, and `unknown` means the matrix has no era for it.

| Host | Min version | Verified version | Apps | CC | EMA | Skills | Tasks | Events | Default era |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Code (`claude-code`) | 2.1.332 | 2.1.339 | no | no | yes | yes | yes | no | auto |
| Codex (`codex`) | 0.174.0 | 0.174.0 | no | no | partial | no | no | no | auto (stdio); legacy on HTTP |
| Cursor (`cursor`) | 3.33.23 | 3.33.23 | yes | no | no | no | no | no | auto (HTTP); legacy on stdio |
| VS Code GitHub Copilot (`vscode`) | 1.147.0 | 1.149.0 | yes | no | yes | yes | yes | no | legacy (2025-11-25) |
| MCP Inspector (`inspector`) | 2.19.0 | 2.20.0 | yes | no | yes | yes | yes | yes | legacy (use `--protocol-era auto`) |
| Kiro (`kiro`) | Kiro CLI 3.10.1 / IDE 1.7.2 | Kiro CLI 3.10.3 | partial | yes | yes | yes | yes | no | auto |
| Claude Desktop (`claude-desktop`) | unknown | unknown | yes | no | no | no | no | no | unknown |
| Goose (`goose`) | unknown | unknown | yes | no | no | no | no | no | unknown |
| Hermes Agent (`hermes`) | unknown | unknown | no | no | no | no | no | partial (webhook) | unknown |
| Windsurf (`windsurf`) | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown |
| Gemini CLI (`gemini-cli`) | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown |
| Copilot CLI (`copilot-cli`) | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown |
| Zed (`zed`) | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown |
| Continue (`continue`) | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown |

Copilot CLI is not listed in the extension client matrix. Its headless
`client_credentials` support needs Copilot CLI 1.0.124+ (`oauthScopes`;
1.0.125+ keeps the connection on token refresh), as documented in
[doctor.md](doctor.md) and [hosts/copilot-cli.md](hosts/copilot-cli.md).

## Known bugs and limits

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
`host advice` line per recommendation, for example
`AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1` for Kiro, `--protocol-era auto`
and the missing Client Credentials warning for Inspector, and the reconnect
workaround for Kiro #12852. Without `--host` the report is unchanged. `doctor`
never writes host files; `setup` prints the same summary and advice in `notes`
and still writes only with `--apply`.

## Sources

- [MCP extension client matrix](https://modelcontextprotocol.io/extensions/client-matrix)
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
- [Hermes Agent MCP docs](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp)

The checked date is stored in `HOST_MATRIX_CHECKED`; update the module, this
page and the tests together when the matrix or a host release changes.
