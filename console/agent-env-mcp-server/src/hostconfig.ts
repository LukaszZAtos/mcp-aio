export interface HostConfigOptions {
  profile?: string
  groups?: string
  session?: string
  agent?: string
}

export function renderHostConfig(host: string, entryPath: string, options?: HostConfigOptions): string {
  const normalized = (host || 'json').trim().toLowerCase()
  const builtEntry = /\.(?:mjs|cjs|js)$/.test(entryPath)
  const args = builtEntry ? [entryPath] : ['tsx', entryPath]
  if (options?.profile && options.profile !== 'full') {
    args.push('--profile', options.profile)
  }
  if (options?.groups) {
    args.push('--groups', options.groups)
  }
  if (options?.session) {
    args.push('--session', options.session)
  }
  if (options?.agent) {
    args.push('--agent', options.agent)
  }

  const baseServer = {
    command: builtEntry ? 'node' : 'npx',
    args,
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
