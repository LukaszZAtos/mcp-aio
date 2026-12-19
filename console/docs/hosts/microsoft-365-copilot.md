# Microsoft 365 Copilot

Microsoft 365 Copilot and Copilot Studio support MCP servers as agent/plugin
connectors. MCP Apps is in preview in Copilot Studio (2026-12-09; declarative
agent plugins since 2026-11-16). Transport is Streamable HTTP only. There is no
`mcpServers` file: configure the server in the Copilot Studio portal or in an
agent/plugin manifest (Microsoft 365 Agents Toolkit 6.12.0+).

## Connection

- URL: `https://mcp.zielu.uk/mcp?profile=gateway`
- Auth: OAuth 2.1 or Microsoft Entra ID SSO. This is not the MCP
  Enterprise-Managed Authorization extension (EMA), and Client Credentials has
  no source.
- Profile: keep `gateway`; the protocol era is unknown (no source states
  2025-11-25 versus 2026-07-28), so the stateless-era extensions are not
  promised.

## Steps

1. Open Copilot Studio (or the Microsoft 365 agent manifest) and add a remote
   MCP server with the URL above.
2. Configure OAuth 2.1 or Entra ID SSO in the portal; never paste a token into
   a manifest.
3. Run `node agent-env-mcp-server/dist/index.js setup --host
   microsoft-365-copilot` for the portal notes and `doctor --host
   microsoft-365-copilot --json` for the matrix row with all caveats.

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config microsoft-365-copilot --oauth
```

Microsoft 365 Copilot has no `mcpServers` file. `config microsoft-365-copilot` prints the remote URL with the `gateway` profile and the portal/agent manifest notes; no token value is printed. Without `--oauth`, `config microsoft-365-copilot` prints the local `node` command line in the generic `mcpServers` shape as a reference only.

## Host support (2026-12-18)

- Versions: min 2026-12-09, verified 2026-12-09 (Copilot Studio MCP Apps
  preview).
- Extensions: Apps yes (preview); Client Credentials no; EMA no; Skills no;
  Tasks no; Events no. All cells without a source are marked not supported.
- Default protocol era: unknown (no source; the reason is stored in `unknownReason` in the matrix).
- Sources: [M365 Copilot MCP Apps](https://learn.microsoft.com/en-us/microsoft-365-copilot/extensibility/plugin-mcp-apps),
  [Copilot Studio MCP Apps](https://learn.microsoft.com/en-us/microsoft-copilot-studio/agents-experience/mcp-apps),
  [Copilot Studio MCP server](https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent),
  [Copilot Studio update](https://www.microsoft.com/en-us/copilot/blog/copilot-studio/new-and-improved-mcp-apps-msagent-cli-and-other-powerful-agent-capabilities-in-microsoft-copilot-studio/).
