import type { InstallHostId } from '../../install-chooser-data'

export type InstallChooserCopy = {
  eyebrow: string
  title: string
  sub: string
  legend: string
  hostCount: (count: number) => string
  endpointLabel: string
  localStdioLabel: string
  configPathLabel: string
  configBlockLabel: string
  commandBlockLabel: string
  stepsLabel: string
  successLabel: string
  docsLabel: string
  sourceNote: string
  panelAria: (host: string) => string
  copyAria: (host: string, what: string) => string
  blockAria: (host: string, what: string) => string
  success: (host: string, tools: string) => string
  hosts: Record<InstallHostId, { steps: [string, string, string]; note?: string }>
}

export const installChooserEn: InstallChooserCopy = {
  eyebrow: 'Install by agent',
  title: 'I use my own agent. What do I do?',
  sub: 'Pick the agent you already use. Save or run the exact snippet, approve OAuth in the browser on first use, and check that mcp-aio lists five tools. Every config below uses the remote gateway endpoint.',
  legend: 'Which agent do you use?',
  hostCount: (count) => `${count} hosts with a verified config file path.`,
  endpointLabel: 'Endpoint',
  localStdioLabel: 'Local stdio (from a checkout)',
  configPathLabel: 'Config file',
  configBlockLabel: 'Config',
  commandBlockLabel: 'Command',
  stepsLabel: 'Steps',
  successLabel: 'You should see in the app',
  docsLabel: 'Host doc',
  sourceNote: 'Paths, flags and commands come from the host registry and console/docs/hosts. No config stores a token value; the fallback token is an environment reference only.',
  panelAria: (host) => `Install steps for ${host}`,
  copyAria: (host, what) => `Copy ${what} for ${host}`,
  blockAria: (host, what) => `${what} for ${host}`,
  success: (host, tools) => `${host}: mcp-aio connected with five tools: ${tools}`,
  hosts: {
    'claude-desktop': {
      steps: [
        'Save this config in the Claude Desktop file for your OS, then restart Claude Desktop.',
        'On first use, approve the OAuth consent screen in the browser. Keep tokens out of the file.',
        'Open Claude Desktop and check that mcp-aio lists five tools.',
      ],
    },
    'claude-code': {
      steps: [
        'Save this config as .mcp.json in the project root, or run the claude mcp add command below.',
        'Start claude in that folder, approve the project MCP server, then approve OAuth in the browser.',
        'Run /mcp or claude mcp list; mcp-aio should show a checkmark and five tools.',
      ],
      note: 'Claude Code needs "type": "http" for a url entry; an entry without type is read as stdio and skipped.',
    },
    cursor: {
      steps: [
        'Save this config as .cursor/mcp.json in the project, or ~/.cursor/mcp.json for all projects.',
        'Open Customize > MCPs and turn mcp-aio on. Approve OAuth in the browser on first use.',
        'Confirm that mcp-aio is connected and lists five tools.',
      ],
      note: 'Cursor uses url and headers only; there is no type field.',
    },
    vscode: {
      steps: [
        'Run the code --add-mcp command below, or save this config as .vscode/mcp.json.',
        'Trust the workspace if VS Code asks, then start or reload mcp-aio from the MCP view or MCP: List Servers.',
        'Check the tool list: the gateway profile has five tools.',
      ],
      note: 'VS Code docs prefer a workspace .mcp.json with mcpServers on current builds; .vscode/mcp.json is the older Local harness, removed in February 2027. The command writes the current remote entry.',
    },
    windsurf: {
      steps: [
        'Save this config as ~/.config/devin/mcp_config.json, or .devin/mcp_config.json in a project.',
        'Open Settings > Tools > Windsurf Settings > Add Server or Open MCP config file, then press refresh in the MCP panel.',
        'Open the mcp-aio server; it should expose five tools.',
      ],
      note: 'Windsurf is now Devin Desktop. The host id windsurf is kept for existing configs; ~/.codeium/windsurf/mcp_config.json is only an import source. The tool list refreshes only with the manual refresh button.',
    },
    kiro: {
      steps: [
        'Save this config as ~/.kiro/settings/mcp.json (user) or .kiro/settings/mcp.json (workspace), or run the kiro-cli command below.',
        'Open Kiro and keep mcp-aio selected; Kiro handles the browser OAuth flow itself on first connection.',
        'Check the tool list: the gateway profile has five tools. For the fallback token, approve AENV_TOKEN in Kiro settings > Mcp Approved Env Vars.',
      ],
      note: 'The workspace entry wins on the same server name. Kiro CLI v3 3.10.3 ignores notifications/tools/list_changed; reconnect after a catalog change.',
    },
    hermes: {
      steps: [
        'Run the hermes mcp add command below (it asks about auth and tools), or paste the YAML into ~/.hermes/config.yaml.',
        'Finish OAuth with hermes mcp login mcp-aio, or keep auth: oauth in the YAML; Hermes stores its tokens in ~/.hermes/mcp-tokens/.',
        'Run hermes mcp test mcp-aio and hermes mcp list, then start Hermes and call tool_search.',
      ],
      note: 'For the fallback token, put AENV_TOKEN in ~/.hermes/.env; Hermes expands ${AENV_TOKEN}, so never write the token into config.yaml. Use hermes mcp configure mcp-aio or hermes mcp remove mcp-aio to manage the server.',
    },
    codex: {
      steps: [
        'Run the codex mcp add and codex mcp login commands below, or paste this TOML into ~/.codex/config.toml.',
        'Approve the OAuth consent screen in the browser. For the fallback token, export AENV_TOKEN and keep bearer_token_env_var = "AENV_TOKEN".',
        'Start a new Codex session or IDE session; ask Codex to call tool_search; the gateway profile has five tools.',
      ],
      note: 'The TOML can also live at .codex/config.toml in a trusted project. The token stays out of the file.',
    },
    'gemini-cli': {
      steps: [
        'Run the gemini mcp add command below, or save this config as .gemini/settings.json or ~/.gemini/settings.json.',
        'Start gemini in a trusted folder; approve OAuth in the browser or run /mcp auth mcp-aio.',
        'Run /mcp or gemini mcp list and confirm that mcp-aio exposes five tools.',
      ],
      note: 'Use the alias mcp-aio, not mcp_aio. httpUrl is Streamable HTTP; url is the older SSE transport.',
    },
    'copilot-cli': {
      steps: [
        'Run the copilot mcp add command below, or save this config as ~/.copilot/mcp-config.json.',
        'Approve OAuth in the browser on first use, or run /mcp auth mcp-aio. Keep the tools list in the entry.',
        'Open the mcp-aio server in Copilot CLI and check that it lists five tools.',
      ],
      note: 'Project files can also be .github/mcp.json or the workspace .mcp.json. Headless client_credentials needs Copilot CLI 1.0.124+ and a client registered on the server.',
    },
    goose: {
      steps: [
        'Paste this YAML into ~/.config/goose/config.yaml under extensions, or run setup --host goose --apply.',
        'Open Goose and approve the browser OAuth consent screen for the remote extension on first use.',
        'Check that the mcp-aio extension is enabled and lists five tools.',
      ],
      note: 'Goose has no goose mcp add command. The token fallback uses an environment reference only.',
    },
    zed: {
      steps: [
        'Merge this JSON into ~/.config/zed/settings.json under context_servers (Windows: %APPDATA%\\Zed\\settings.json).',
        'Open the Zed agent panel and approve the OAuth consent screen in the browser on first use.',
        'Open the mcp-aio context server and check that it lists five tools.',
      ],
    },
    continue: {
      steps: [
        'Merge this JSON into ~/.continue/config.json under mcpServers, or run setup --host continue --apply.',
        'Approve the OAuth consent screen in the browser on first use.',
        'Reload Continue and check that mcp-aio lists five tools.',
      ],
      note: 'Continue 2.0.0 lists tools only on connect; reload the host after a catalog change. Its repository is read-only since 2026-12-14.',
    },
    opencode: {
      steps: [
        'Merge this JSON into opencode.jsonc (or ~/.config/opencode/opencode.jsonc), or use opencode mcp add with this URL.',
        'Approve OAuth in the browser on first use; OpenCode uses CIMD.',
        'Open OpenCode and check that mcp-aio lists five tools.',
      ],
      note: 'The V2 key is mcp.servers. Merge the JSONC manually or use opencode mcp add; --global writes the user file.',
    },
    antigravity: {
      steps: [
        'Merge this JSON into ~/.gemini/config/mcp_config.json, shared by the Antigravity App, IDE and CLI.',
        'Approve OAuth in the browser on first use; Antigravity uses CIMD.',
        'Open Antigravity and check that mcp-aio lists five tools.',
      ],
      note: 'MCP Apps renders in the App; the CLI runs the same tools as plain text.',
    },
    'grok-build': {
      steps: [
        'Merge this TOML into ~/.grok/config.toml, or .grok/config.toml in a project.',
        'Approve OAuth in the browser on first use; CIMD needs Grok Build 2.0.9 or newer.',
        'Open Grok Build and check that mcp-aio lists five tools.',
      ],
      note: 'Keep the gateway profile. Skills use x.ai/skills/list; MCP Apps, Tasks and Events are not supported.',
    },
  },
}
