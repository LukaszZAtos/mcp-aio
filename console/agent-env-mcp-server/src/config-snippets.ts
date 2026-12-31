import { resolve } from 'node:path'

import { config } from './config.js'

export const CONFIG_HOSTS = [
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
] as const

export type ConfigHost = (typeof CONFIG_HOSTS)[number]

export const SERVER_NAME = 'mcp-aio'
export const DEFAULT_REMOTE_URL = 'https://your-server.example/mcp'
export const CONFIG_PROFILES = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'] as const

export interface ConfigSnippetOptions {
  /** Remote streamable HTTP entry (URL + OAuth by default). */
  remote?: boolean
  /** Alias for remote; kept so `--oauth` is explicit in docs. */
  oauth?: boolean
  profile?: string
  /** Environment variable name used only as a reference in the token variant. */
  tokenEnv?: string
  /** OAuth flow: browser OAuth (default), headless client_credentials, or Hermes token reference. */
  auth?: 'oauth' | 'client-credentials' | 'token'
  /** Public OAuth client id for the Copilot CLI client_credentials entry (not a secret). */
  oauthClientId?: string
  /** Scopes for the Copilot CLI client_credentials entry (default: mcp:call). */
  oauthScopes?: string[]
  url?: string
}

export function isConfigHost(value: string): value is ConfigHost {
  return (CONFIG_HOSTS as readonly string[]).includes(value)
}

function profileOf(options?: ConfigSnippetOptions): string {
  const profile = (options?.profile ?? 'gateway').trim().toLowerCase()
  return (CONFIG_PROFILES as readonly string[]).includes(profile) ? profile : 'gateway'
}

function remoteUrl(options?: ConfigSnippetOptions, profile = 'gateway'): string {
  const raw = options?.url?.trim() || DEFAULT_REMOTE_URL
  const url = new URL(raw)
  url.searchParams.set('profile', profile)
  return url.toString()
}

function profileNote(profile: string): string {
  return `Default profile: ${profile}. To widen explicitly: change --profile ${profile} to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.`
}

function quoteToml(value: string): string {
  return JSON.stringify(value)
}

export function renderConfigSnippet(host: string, entryPath: string, options?: ConfigSnippetOptions): string | null {
  const raw = host.trim().toLowerCase()
  const normalized = raw === 'devin' || raw === 'devin-desktop' ? 'windsurf' : raw
  if (!isConfigHost(normalized)) return null
  const entry = resolve(entryPath)
  const env = {
    AGENT_ENV_HOME: resolve(config.home),
    AGENT_ENV_WORKSPACE_DIR: resolve(config.workspaceDir),
  }
  const profile = profileOf(options)
  const url = remoteUrl(options, profile)
  const remote = Boolean(options?.remote || options?.oauth)
  const tokenVar = options?.tokenEnv?.trim()
  const clientCredentials = options?.auth === 'client-credentials' && normalized === 'copilot-cli'
  const note = clientCredentials
    ? `${profileNote(profile)} Headless client_credentials: requires Copilot CLI 1.0.124+ (oauthScopes; 1.0.125+ keeps the connection on token refresh). The client secret stays in the Copilot CLI keychain, never in this file. Set AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1 on the server and add the client to oauth-clients.json.`
    : profileNote(profile)
  const args = [entry, '--profile', profile]
  const authHeader = tokenVar ? `Bearer \${env:${tokenVar}}` : undefined

  if (normalized === 'inspector') {
    return `# ${note}\nnpx @modelcontextprotocol/inspector --cli --transport http --server-url ${url} --method tools/list\n`
  }

  if (normalized === 'hermes') {
    const hermesTokenVar = tokenVar || (options?.auth === 'token' ? 'AENV_TOKEN' : undefined)
    const authLines = hermesTokenVar
      ? `    headers:\n      Authorization: "Bearer \${${hermesTokenVar}}"\n`
      : '    auth: oauth\n'
    return `# ${note}\nmcp_servers:\n  ${SERVER_NAME}:\n    url: "${url}"\n${authLines}`
  }

  if (normalized === 'kiro') {
    const kiroHeader = tokenVar ? `Bearer \${${tokenVar}}` : undefined
    const entry = {
      url,
      ...(kiroHeader ? { headers: { Authorization: kiroHeader } } : {}),
      ...(options?.oauthClientId ? { oauth: { clientId: options.oauthClientId } } : {}),
    }
    return `${JSON.stringify({ _comment: note, mcpServers: { [SERVER_NAME]: entry } }, null, 2)}\n`
  }

  if (normalized === 'grok-build') {
    if (remote) {
      return `# ${note}\n[mcp_servers.${SERVER_NAME}]\nurl = ${quoteToml(url)}\n${tokenVar ? `bearer_token_env_var = ${quoteToml(tokenVar)}\n` : ''}`
    }
    return `# ${note}\n[mcp_servers.${SERVER_NAME}]\ncommand = "node"\nargs = [${args.map(quoteToml).join(', ')}]\nenv = { AGENT_ENV_HOME = ${quoteToml(env.AGENT_ENV_HOME)}, AGENT_ENV_WORKSPACE_DIR = ${quoteToml(env.AGENT_ENV_WORKSPACE_DIR)} }\n`
  }

  if ((normalized === 'openclaw' || normalized === 'opencode') && remote) {
    const header = tokenVar ? (normalized === 'opencode' ? `Bearer \${env:${tokenVar}}` : `Bearer \${${tokenVar}}`) : undefined
    const entry = {
      ...(normalized === 'opencode' ? { type: 'remote' } : {}),
      url,
      ...(header ? { headers: { Authorization: header } } : {}),
    }
    return `${JSON.stringify({ _comment: `${note} Merge this mcp.servers snippet into the host config.`, mcp: { servers: { [SERVER_NAME]: entry } } }, null, 2)}\n`
  }

  if (normalized === 'postman') {
    return `# ${note}\nPostman has no MCP config file. Add a remote MCP server in the Postman app (MCP request) or the Postman CLI.\nURL: ${url}\n`
  }

  if (normalized === 'microsoft-365-copilot') {
    return `# ${note}\nMicrosoft 365 Copilot has no mcpServers file. Configure the server in the Copilot Studio portal or an agent/plugin manifest (Microsoft 365 Agents Toolkit 6.12.0+).\nURL: ${url}\n`
  }

  if (normalized === 'antigravity' && remote) {
    return `${JSON.stringify(
      { _comment: `${note} Google Antigravity uses mcp_config.json shared at ~/.gemini/config/mcp_config.json.`, mcpServers: { [SERVER_NAME]: { serverUrl: url, ...(tokenVar ? { headers: { Authorization: `Bearer \${${tokenVar}}` } } : {}) } } },
      null,
      2,
    )}\n`
  }

  if (normalized === 'codex') {
    if (remote) {
      return `# ${note}\n[mcp_servers.${SERVER_NAME}]\nurl = ${quoteToml(url)}\n${tokenVar ? `bearer_token_env_var = ${quoteToml(tokenVar)}\n` : ''}`
    }
    return `# ${note}\n[mcp_servers.${SERVER_NAME}]\ncommand = "node"\nargs = [${args.map(quoteToml).join(', ')}]\nenv = { AGENT_ENV_HOME = ${quoteToml(env.AGENT_ENV_HOME)}, AGENT_ENV_WORKSPACE_DIR = ${quoteToml(env.AGENT_ENV_WORKSPACE_DIR)} }\n`
  }

  if (normalized === 'goose') {
    if (remote) {
      return `# ${note}\nextensions:\n  ${SERVER_NAME}:\n    type: streamable_http\n    uri: "${url}"\n    enabled: true\n    timeout: 300\n${tokenVar ? `    envs:\n      ${tokenVar}: "\${${tokenVar}}"\n` : ''}`
    }
    return `# ${note}\nextensions:\n  ${SERVER_NAME}:\n    type: stdio\n    cmd: node\n    args: [${args.map((value) => JSON.stringify(value)).join(', ')}]\n    envs:\n      AGENT_ENV_HOME: "${env.AGENT_ENV_HOME}"\n      AGENT_ENV_WORKSPACE_DIR: "${env.AGENT_ENV_WORKSPACE_DIR}"\n    enabled: true\n    timeout: 300\n`
  }

  if (normalized === 'zed') {
    if (remote) {
      const headers = tokenVar ? { headers: { Authorization: authHeader } } : {}
      return `${JSON.stringify({ _comment: note, context_servers: { [SERVER_NAME]: { url, ...headers } } }, null, 2)}\n`
    }
    return `${JSON.stringify(
      {
        _comment: note,
        context_servers: {
          [SERVER_NAME]: { command: { path: 'node', args, env } },
        },
      },
      null,
      2,
    )}\n`
  }

  if (normalized === 'vscode') {
    if (remote) {
      const headers = tokenVar ? { Authorization: `Bearer \${input:aenv-token}` } : undefined
      const inputs = tokenVar
        ? { inputs: [{ type: 'promptString', id: 'aenv-token', description: 'MCP-AIO token', password: true }] }
        : {}
      return `${JSON.stringify({ _comment: note, ...inputs, servers: { [SERVER_NAME]: { type: 'http', url, ...(headers ? { headers } : {}) } } }, null, 2)}\n`
    }
    return `${JSON.stringify(
      {
        _comment: note,
        servers: { [SERVER_NAME]: { type: 'stdio', command: 'node', args, env } },
      },
      null,
      2,
    )}\n`
  }

  if (normalized === 'windsurf' && remote) {
    return `${JSON.stringify(
      {
        _comment: `${note} Devin Desktop (formerly Windsurf) config: ~/.config/devin/mcp_config.json or .devin/mcp_config.json; pass the path explicitly when it differs.`,
        mcpServers: { [SERVER_NAME]: { serverUrl: url, ...(authHeader ? { headers: { Authorization: authHeader } } : {}) } },
      },
      null,
      2,
    )}\n`
  }

  if (normalized === 'gemini-cli' && remote) {
    return `${JSON.stringify(
      { _comment: note, mcpServers: { [SERVER_NAME]: { httpUrl: url, ...(authHeader ? { headers: { Authorization: authHeader } } : {}) } } },
      null,
      2,
    )}\n`
  }

  if (normalized === 'copilot-cli' && remote) {
    const entry = {
      type: 'http',
      url,
      tools: ['*'],
      ...(authHeader ? { headers: { Authorization: authHeader } } : {}),
      ...(clientCredentials
        ? {
            oauthGrantType: 'client_credentials',
            oauthPublicClient: false,
            oauthScopes: options?.oauthScopes?.length ? options.oauthScopes : ['mcp:call'],
            ...(options?.oauthClientId ? { oauthClientId: options.oauthClientId } : {}),
          }
        : {}),
    }
    return `${JSON.stringify({ _comment: note, mcpServers: { [SERVER_NAME]: entry } }, null, 2)}\n`
  }

  if (normalized === 'cursor' && remote) {
    // Cursor remote entries use url and headers only; there is no type field.
    const headers = authHeader ? { headers: { Authorization: authHeader } } : {}
    return `${JSON.stringify({ _comment: note, mcpServers: { [SERVER_NAME]: { url, ...headers } } }, null, 2)}\n`
  }

  if (remote) {
    return `${JSON.stringify(
      { _comment: note, mcpServers: { [SERVER_NAME]: { type: 'http', url, ...(authHeader ? { headers: { Authorization: authHeader } } : {}) } } },
      null,
      2,
    )}\n`
  }

  return `${JSON.stringify(
    {
      _comment: note,
      mcpServers: {
        [SERVER_NAME]: { command: 'node', args, env },
      },
    },
    null,
    2,
  )}\n`
}

export function hostListText(): string {
  return `Available hosts: ${CONFIG_HOSTS.join(', ')}`
}
