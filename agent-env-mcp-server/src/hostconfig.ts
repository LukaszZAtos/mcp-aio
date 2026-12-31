import { resolve } from 'node:path'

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
  'zed',
  'continue',
  'hermes',
  'kiro',
  'openclaw',
  'opencode',
  'antigravity',
  'grok-build',
  'postman',
  'microsoft-365-copilot',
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
  auth?: 'oauth' | 'client-credentials' | 'token'
  oauthClientId?: string
  oauthScopes?: string[]
  tokenEnv?: string
  url?: string
}

const DEFAULT_REMOTE_URL = 'https://your-server.example/mcp'
const NOTE =
  'Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.'

function envFor(entryPath: string, options?: HostConfigOptions): { args: string[]; env: Record<string, string>; url: string } {
  const profile = options?.profile?.trim() || 'gateway'
  const args = [entryPath, '--profile', profile]
  if (options?.groups) args.push('--groups', options.groups)
  if (options?.session) args.push('--session', options.session)
  if (options?.agent) args.push('--agent', options.agent)
  const env = {
    AGENT_ENV_HOME: resolve(process.env.AGENT_ENV_HOME?.trim() || '.agent-env'),
    AGENT_ENV_WORKSPACE_DIR: resolve(process.cwd()),
  }
  const raw = options?.url?.trim() || DEFAULT_REMOTE_URL
  let url = raw
  try {
    const parsed = new URL(raw)
    parsed.searchParams.set('profile', profile)
    url = parsed.toString()
  } catch {
    // Keep the explicit value; doctor/setup validate URLs separately.
  }
  return { args, env, url }
}

function tokenHeader(host: string, tokenEnv?: string): string | undefined {
  if (!tokenEnv) return undefined
  if (host === 'vscode') return 'Bearer ${input:aenv-token}'
  if (host === 'cursor' || host === 'windsurf' || host === 'copilot-cli' || host === 'opencode') return `Bearer \${env:${tokenEnv}}`
  if (host === 'gemini-cli') return `Bearer $${tokenEnv}`
  return `Bearer \${${tokenEnv}}`
}

function jsonRemote(host: string, url: string, tokenEnv?: string, options?: HostConfigOptions): string {
  const key = host === 'vscode' ? 'servers' : host === 'zed' ? 'context_servers' : 'mcpServers'
  const header = tokenHeader(host, tokenEnv)
  const headers = header ? { headers: { Authorization: header } } : {}
  const clientCredentials = host === 'copilot-cli' && options?.auth === 'client-credentials'
  const note = clientCredentials
    ? `${NOTE} Headless client_credentials: requires Copilot CLI 1.0.124+ (oauthScopes; 1.0.125+ keeps the connection on token refresh). The client secret stays in the Copilot CLI keychain, never in this file. Set AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1 on the server and add the client to oauth-clients.json.`
    : NOTE
  let entry: Record<string, unknown>
  if (host === 'vscode') entry = { type: 'http', url, ...headers }
  else if (host === 'cursor') entry = { url, ...headers }
  else if (host === 'zed') entry = { url, ...headers }
  else if (host === 'windsurf') entry = { serverUrl: url, ...headers }
  else if (host === 'antigravity') entry = { serverUrl: url, ...headers }
  else if (host === 'gemini-cli') entry = { httpUrl: url, ...headers }
  else if (host === 'kiro') entry = { url, ...headers, ...(options?.oauthClientId ? { oauth: { clientId: options.oauthClientId } } : {}) }
  else if (host === 'copilot-cli') {
    entry = { type: 'http', url, tools: ['*'], ...headers }
    if (clientCredentials) {
      entry = {
        ...entry,
        oauthGrantType: 'client_credentials',
        oauthPublicClient: false,
        oauthScopes: options?.oauthScopes?.length ? options.oauthScopes : ['mcp:call'],
        ...(options?.oauthClientId ? { oauthClientId: options.oauthClientId } : {}),
      }
    }
  }
  else entry = { type: 'http', url, ...headers }
  const extra = host === 'vscode' && tokenEnv
    ? { inputs: [{ type: 'promptString', id: 'aenv-token', description: 'MCP-AIO token', password: true }] }
    : {}
  return JSON.stringify({ _comment: note, ...extra, [key]: { 'mcp-aio': entry } }, null, 2)
}

export function renderHostConfig(host: string, entryPath: string, options?: HostConfigOptions): string {
  const normalized = (host || 'json').trim().toLowerCase()
  const alias = normalized === 'claude' ? 'claude-code' : normalized === 'codex-cli' ? 'codex' : normalized === 'devin' || normalized === 'devin-desktop' ? 'windsurf' : normalized
  const remote = Boolean(options?.remote || options?.oauth)
  if (alias === 'all') {
    return HOSTS.map((name) => `# ${name}\n\n${renderHostConfig(name, entryPath, options)}`).join('\n---\n\n')
  }
  if (!(HOSTS as readonly string[]).includes(alias)) {
    return `Unknown host "${host}". Choose one of: ${HOSTS.join(', ')}, all.\n`
  }
  const { args, env, url } = envFor(entryPath, options)
  if (alias === 'claude-code' && !remote) {
    const snippet = JSON.stringify(
      { _comment: NOTE, mcpServers: { 'mcp-aio': { command: 'node', args, env } } },
      null,
      2,
    )
    const claudeCommand = `claude mcp add mcp-aio -- node "${entryPath}"`
    const remoteCommand = `claude mcp add --transport http mcp-aio "${url}" --scope project`
    return `# Claude Code

Remote (OAuth, recommended; no token in the command):

    ${remoteCommand}

Local stdio (alternative):

    ${claudeCommand}

With custom roots:

    claude mcp add mcp-aio \\
      --env AGENT_ENV_HOME="${env.AGENT_ENV_HOME}" \\
      --env AGENT_ENV_WORKSPACE_DIR="${env.AGENT_ENV_WORKSPACE_DIR}" \\
      -- node "${entryPath}"

Or commit this as .mcp.json in the project root:

${snippet}`
  }
  const hostName = alias === 'json' ? 'cursor' : alias
  if (remote) {
    if (hostName === 'inspector') {
      return `# ${NOTE}\nnpx @modelcontextprotocol/inspector --cli --transport http --server-url ${url} --method tools/list\n`
    }
    if (hostName === 'codex' || hostName === 'grok-build') {
      return `# ${NOTE}\n[mcp_servers.mcp-aio]\nurl = ${JSON.stringify(url)}\n${options?.tokenEnv ? `bearer_token_env_var = ${JSON.stringify(options.tokenEnv)}\n` : ''}`
    }
    if (hostName === 'openclaw' || hostName === 'opencode') {
      const header = options?.tokenEnv ? tokenHeader(hostName, options.tokenEnv) : undefined
      const entry = { ...(hostName === 'opencode' ? { type: 'remote' } : {}), url, ...(header ? { headers: { Authorization: header } } : {}) }
      return `${JSON.stringify({ _comment: `${NOTE} ${hostName} has no verified mcpServers file; merge this mcp.servers snippet in the host app.`, mcp: { servers: { 'mcp-aio': entry } } }, null, 2)}\n`
    }
    if (hostName === 'postman') {
      return `# ${NOTE}\nPostman has no MCP config file. Add a remote MCP server in the Postman app (MCP request) or the Postman CLI.\nURL: ${url}\n`
    }
    if (hostName === 'microsoft-365-copilot') {
      return `# ${NOTE}\nMicrosoft 365 Copilot has no mcpServers file. Configure the server in the Copilot Studio portal or an agent/plugin manifest (Microsoft 365 Agents Toolkit 6.12.0+).\nURL: ${url}\n`
    }
    if (hostName === 'goose') {
      return `# ${NOTE}\nextensions:\n  mcp-aio:\n    type: streamable_http\n    uri: "${url}"\n    enabled: true\n    timeout: 300\n`
    }
    if (hostName === 'hermes') {
      const tokenVar = options?.tokenEnv?.trim() || (options?.auth === 'token' ? 'AENV_TOKEN' : undefined)
      const auth = tokenVar
        ? `    headers:\n      Authorization: "Bearer \${${tokenVar}}"\n`
        : '    auth: oauth\n'
      return `# ${NOTE}\nmcp_servers:\n  mcp-aio:\n    url: "${url}"\n${auth}`
    }
    return jsonRemote(hostName, url, options?.tokenEnv, options)
  }
  if (hostName === 'hermes') {
    const tokenVar = options?.tokenEnv?.trim() || (options?.auth === 'token' ? 'AENV_TOKEN' : undefined)
    const auth = tokenVar
      ? `    headers:\n      Authorization: "Bearer \${${tokenVar}}"\n`
      : '    auth: oauth\n'
    return `# ${NOTE}\nmcp_servers:\n  mcp-aio:\n    url: "${url}"\n${auth}`
  }
  if (hostName === 'vscode') {
    return JSON.stringify(
      { _comment: NOTE, servers: { 'mcp-aio': { type: 'stdio', command: 'node', args, env } } },
      null,
      2,
    )
  }
  if (hostName === 'zed') {
    return JSON.stringify(
      { _comment: NOTE, context_servers: { 'mcp-aio': { command: { path: 'node', args, env } } } },
      null,
      2,
    )
  }
  if (hostName === 'codex') {
    return `# ${NOTE}\n[mcp_servers.mcp-aio]\ncommand = "node"\nargs = [${args.map((value) => JSON.stringify(value)).join(', ')}]\nenv = { AGENT_ENV_HOME = ${JSON.stringify(env.AGENT_ENV_HOME)}, AGENT_ENV_WORKSPACE_DIR = ${JSON.stringify(env.AGENT_ENV_WORKSPACE_DIR)} }\n`
  }
  if (hostName === 'goose') {
    return `# ${NOTE}\nextensions:\n  mcp-aio:\n    type: stdio\n    cmd: node\n    args: [${args.map((value) => JSON.stringify(value)).join(', ')}]\n    envs:\n      AGENT_ENV_HOME: "${env.AGENT_ENV_HOME}"\n      AGENT_ENV_WORKSPACE_DIR: "${env.AGENT_ENV_WORKSPACE_DIR}"\n    enabled: true\n    timeout: 300\n`
  }
  if (hostName === 'inspector') {
    return `# ${NOTE}\nnpx @modelcontextprotocol/inspector --cli --transport http --server-url ${url} --method tools/list\n`
  }
  return JSON.stringify(
    { _comment: NOTE, mcpServers: { 'mcp-aio': { command: 'node', args, env } } },
    null,
    2,
  )
}
