# Host configurations for MCP-AIO

Every host connects to the same remote MCP endpoint with a scoped bearer token.
The recommended profile is `gateway`, which exposes 3 meta-tools:
`tool_search`, `tool_dispatch` and `code_mode_exec`. The server selects the
profile with the `?profile=gateway` query parameter (or the `X-MCP-Profile: gateway`
header).

- Endpoint: `https://mcp.zielu.uk/mcp?profile=gateway`
- Auth header: `Authorization: Bearer <aenv_token>`
- Token: create it in the console (Agents / Tokens) or with
  `POST /api/tokens`. The token needs the `mcp:call` scope. Keep it in the
  `AENV_TOKEN` environment variable, never in a committed file.
- Profile lock: a token can be locked to a profile or a group list. The server
  then clamps the requested profile and sends `X-MCP-Token-Policy-Clamped: true`.

| Host | File | Config format | Notes |
| --- | --- | --- | --- |
| Claude Code | [claude-code.md](claude-code.md) | `.mcp.json` (`mcpServers`), `claude mcp add` | Requires `"type": "http"`; `${AENV_TOKEN}` expansion works in `headers`. |
| Cursor | [cursor.md](cursor.md) | `.cursor/mcp.json` (`mcpServers`) | Remote entry uses `url` and `headers`; `${env:AENV_TOKEN}` interpolation. |
| Codex | [codex.md](codex.md) | `~/.codex/config.toml` (`[mcp_servers.mcp-aio]`) | Streamable HTTP with `bearer_token_env_var = "AENV_TOKEN"`. |
| Windsurf | [windsurf.md](windsurf.md) | `mcp_config.json` (`mcpServers`) | Uses `serverUrl` and `headers`; `${env:AENV_TOKEN}` interpolation. |
| VS Code | [vscode.md](vscode.md) | `.vscode/mcp.json` (`servers`) or workspace `.mcp.json` (`mcpServers`) | `type: "http"`; input variable or `${AENV_TOKEN}`. |
| Gemini CLI | [gemini-cli.md](gemini-cli.md) | `.gemini/settings.json` (`mcpServers`) | `httpUrl` is Streamable HTTP; `url` is SSE. Use alias `mcp-aio` (no underscore). |

## Check the connection

After you save the config, the host should show `mcp-aio` with three tools. From a
shell you can check the same endpoint and profile before you start the host:

```sh
export AENV_TOKEN='aenv_...'
curl -sS -X POST 'https://mcp.zielu.uk/mcp?profile=gateway' \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H "Authorization: Bearer $AENV_TOKEN" \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: tools/list' \
  --data '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"host-check","version":"1.0.0"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

Expect three tool names in `result.tools`. The response headers include
`X-MCP-Profile: gateway` and `X-MCP-Tool-Count: 3`.

## Sources

The syntax of each host was checked against its documentation on 2026-12-15:

- Claude Code: <https://code.claude.com/docs/en/mcp>
- Cursor: <https://cursor.com/docs/mcp> and <https://cursor.com/help/customization/mcp>
- Codex: <https://developers.openai.com/codex/mcp> and <https://developers.openai.com/codex/config-sample>
- Windsurf: <https://docs.windsurf.com/plugins/cascade/mcp>
- VS Code: <https://code.visualstudio.com/docs/copilot/chat/mcp-servers> and <https://code.visualstudio.com/docs/agents/reference/mcp-configuration>
- Gemini CLI: <https://geminicli.com/docs/reference/configuration>
