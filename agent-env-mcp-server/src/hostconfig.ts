import { config } from './config.js'

export const HOSTS = ['claude-code', 'claude-desktop', 'cursor', 'vscode', 'json'] as const

export type HostName = (typeof HOSTS)[number]

function serverBlock(entryPoint: string): { command: string; args: string[]; env: Record<string, string> } {
  return {
    command: 'node',
    args: [entryPoint],
    env: {
      AGENT_ENV_HOME: config.home,
      AGENT_ENV_WORKSPACE_DIR: config.workspaceDir,
    },
  }
}

/**
 * Every host wants the same server described slightly differently. Printing the
 * exact snippet removes the usual "which key was it" step from setup.
 */
export function renderHostConfig(host: string, entryPoint: string): string {
  const server = serverBlock(entryPoint)
  const mcpServers = JSON.stringify({ mcpServers: { 'agent-env': server } }, null, 2)
  const vscodeConfig = JSON.stringify({ servers: { 'agent-env': server } }, null, 2)
  const claudeCommand = `claude mcp add agent-env -- node "${entryPoint}"`

  const sections: Record<HostName, string> = {
    'claude-code': `# Claude Code

Add it to Claude Code in one command, run from your project:

    ${claudeCommand}

With custom roots:

    claude mcp add agent-env \\
      --env AGENT_ENV_HOME="${config.home}" \\
      --env AGENT_ENV_WORKSPACE_DIR="${config.workspaceDir}" \\
      -- node "${entryPoint}"

Or commit this as .mcp.json in the project root:

${mcpServers}
`,
    'claude-desktop': `# Claude Desktop

Open Settings -> Developer -> Edit Config and merge this into claude_desktop_config.json, then restart the app:

${mcpServers}
`,
    cursor: `# Cursor

Save as .cursor/mcp.json in the project (or ~/.cursor/mcp.json for every project), then reload the window:

${mcpServers}
`,
    vscode: `# VS Code (Copilot agent mode)

Save as .vscode/mcp.json in the project:

${vscodeConfig}
`,
    json: `# Any MCP host

Most hosts read a JSON block with an "mcpServers" map. Adjust the path and the
environment to your machine:

${mcpServers}
`,
  }

  if (host === 'all') {
    return [...HOSTS.map((name) => sections[name])].join('\n---\n\n')
  }
  if (!(HOSTS as readonly string[]).includes(host)) {
    return `Unknown host "${host}". Choose one of: ${HOSTS.join(', ')}, all.\n`
  }
  return sections[host as HostName]
}
