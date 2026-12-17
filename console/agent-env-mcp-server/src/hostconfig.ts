import { renderConfigSnippet } from './config-snippets.js'

export const HOSTS = [
  'claude-code',
  'codex',
  'cursor',
  'vscode',
  'windsurf',
  'gemini-cli',
  'copilot-cli',
  'goose',
  'inspector',
  'claude-desktop',
  'json',
] as const

export type HostName = (typeof HOSTS)[number]

export interface HostConfigOptions {
  profile?: string
  groups?: string
  session?: string
  agent?: string
  remote?: boolean
  oauth?: boolean
  tokenEnv?: string
  url?: string
}

const DEFAULT_REMOTE_URL = 'https://mcp.zielu.uk/mcp?profile=gateway'

export function renderHostConfig(host: string, entryPath: string, options?: HostConfigOptions): string {
  const normalized = (host || 'json').trim().toLowerCase()
  const alias = normalized === 'claude' ? 'claude-code' : normalized === 'codex-cli' ? 'codex' : normalized
  const remote = Boolean(options?.remote || options?.oauth)
  const profile = options?.profile?.trim() || 'gateway'
  if (alias === 'all') {
    return HOSTS.map((name) => `# ${name}\n\n${renderHostConfig(name, entryPath, options)}`).join('\n---\n\n')
  }
  if (!(HOSTS as readonly string[]).includes(alias)) {
    return `Unknown host "${host}". Choose one of: ${HOSTS.join(', ')}, all.\n`
  }
  if (alias === 'claude-code' && !remote) {
    const snippet = renderConfigSnippet('claude-code', entryPath, { profile, ...(options?.tokenEnv ? { tokenEnv: options.tokenEnv } : {}) })
    const mcpServers = snippet ?? ''
    const claudeCommand = `claude mcp add mcp-aio -- node "${entryPath}"`
    const remoteCommand = `claude mcp add --transport http mcp-aio "${options?.url ?? DEFAULT_REMOTE_URL}" --scope project`
    return `# Claude Code

Remote (OAuth, recommended; no token in the command):

    ${remoteCommand}

Local stdio (alternative):

    ${claudeCommand}

With custom roots:

    claude mcp add mcp-aio \\
      --env AGENT_ENV_HOME="${process.env.AGENT_ENV_HOME ?? ''}" \\
      --env AGENT_ENV_WORKSPACE_DIR="${process.cwd()}" \\
      -- node "${entryPath}"

Or commit this as .mcp.json in the project root:

${mcpServers}`
  }
  const configHost = alias === 'json' ? 'cursor' : alias
  const snippet = renderConfigSnippet(configHost, entryPath, {
    remote,
    profile,
    ...(options?.tokenEnv ? { tokenEnv: options.tokenEnv } : {}),
    ...(options?.url ? { url: options.url } : {}),
  })
  if (snippet) return snippet
  return `Unknown host "${host}". Choose one of: ${HOSTS.join(', ')}, all.\n`
}
