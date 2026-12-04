export function renderHostConfig(host: string, entryPath: string): string {
  const normalized = (host || 'json').trim().toLowerCase()
  const baseServer = {
    command: 'npx',
    args: ['tsx', entryPath],
    env: {
      AGENT_ENV_WORKSPACE_DIR: process.cwd(),
    },
  }

  if (normalized === 'claude' || normalized === 'claude-code' || normalized === 'cursor' || normalized === 'json') {
    return JSON.stringify(
      {
        mcpServers: {
          'mcp-aio': baseServer,
        },
      },
      null,
      2,
    )
  }

  if (normalized === 'vscode') {
    return JSON.stringify(
      {
        servers: {
          'mcp-aio': {
            type: 'stdio',
            ...baseServer,
          },
        },
      },
      null,
      2,
    )
  }

  return [
    '# Claude Desktop / Cursor / Windsurf (~/.cursor/mcp.json)',
    JSON.stringify({ mcpServers: { 'mcp-aio': baseServer } }, null, 2),
    '',
    '# VS Code (.vscode/mcp.json)',
    JSON.stringify({ servers: { 'mcp-aio': { type: 'stdio', ...baseServer } } }, null, 2),
  ].join('\n')
}
