/**
 * R139: one-command, host-aware installer for the remote MCP-AIO server.
 *
 * `setup` detects an installed host, plans the documented change (CLI command
 * or config-file merge), and only writes with --apply/--write. OAuth is the
 * default: no token value is read, written or put in a command argument.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { access, chmod, lstat, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { hostMatrixSetupNotes } from './lib/host-matrix.js'

export const ENTRY_NAME = 'mcp-aio'
export const LEGACY_ENTRY_NAME = 'agent-env'
export const DEFAULT_SETUP_URL = 'https://your-server.example/mcp'
export const DEFAULT_SETUP_PROFILE = 'gateway'
export const SETUP_PROFILES = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'] as const

export const SETUP_HOSTS = [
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

export type SetupHost = (typeof SETUP_HOSTS)[number]
export type SetupScope = 'project' | 'user'
export type HostWritePlanKind = 'direct merge' | 'host CLI' | 'none'
export interface HostWritePlanMeta {
  kind: HostWritePlanKind
  /** Specific reason for a host with no writable plan. */
  reason?: string
  /** One-line manual action for env_overview and setup output. */
  manual?: string
}

/** R403: one write plan entry per matrix host; the 20-host count stays unchanged. */
export const HOST_WRITE_PLANS: Record<SetupHost, HostWritePlanMeta> = {
  'claude-code': { kind: 'host CLI' },
  codex: { kind: 'direct merge' },
  cursor: { kind: 'direct merge' },
  vscode: { kind: 'host CLI' },
  windsurf: { kind: 'direct merge' },
  'gemini-cli': { kind: 'host CLI' },
  'copilot-cli': { kind: 'host CLI' },
  goose: { kind: 'direct merge' },
  inspector: { kind: 'direct merge' },
  'claude-desktop': { kind: 'direct merge' },
  zed: { kind: 'direct merge' },
  continue: { kind: 'direct merge' },
  hermes: { kind: 'direct merge' },
  kiro: { kind: 'direct merge' },
  openclaw: { kind: 'host CLI' },
  opencode: { kind: 'host CLI' },
  antigravity: { kind: 'direct merge' },
  'grok-build': { kind: 'direct merge' },
  postman: {
    kind: 'none',
    reason:
      'portal/app only, no local MCP config file: add the server by hand as an MCP request in the Postman app at https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/create/ (the Postman CLI only inspects a server and stores OAuth sign-ins; it does not edit project files)',
    manual:
      'Postman: add the server by hand as an MCP request in the app — https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/create/',
  },
  'microsoft-365-copilot': {
    kind: 'none',
    reason:
      'portal only, no local MCP config file: add the server by hand in Copilot Studio (Tools > Add a tool > New tool > Model Context Protocol) at https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent or in the Microsoft 365 agent manifest',
    manual:
      'Microsoft 365 Copilot: add the server by hand in Copilot Studio (Tools > Add a tool > Model Context Protocol) — https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent',
  },
}

export function manualSetupByHost(): Record<string, string> {
  const result: Record<string, string> = {}
  for (const host of SETUP_HOSTS) {
    const plan = HOST_WRITE_PLANS[host]
    if (plan.kind === 'none' && plan.manual) result[host] = plan.manual
  }
  return result
}

export type SetupAuth = 'oauth' | 'client-credentials' | 'token'
export type SetupFormat = 'json' | 'toml' | 'yaml' | 'cli' | 'print'

export class SetupError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'SetupError'
    this.code = code
  }
}

export interface SetupOptions {
  host?: SetupHost
  scope: SetupScope
  apply: boolean
  print: boolean
  json: boolean
  url: string
  profile: string
  configPath?: string
  tokenEnv?: string
  auth: SetupAuth
  oauthClientId?: string
  oauthScopes: string[]
  cwd: string
  env: NodeJS.ProcessEnv
}

export interface SetupCandidate {
  host: SetupHost
  command: string | null
  snippet: string
  why: string
}

export interface HostConfigInspection {
  host: SetupHost
  path: string | null
  exists: boolean
  found: boolean
  entryName: string | null
  url: string | null
  auth: string | null
  note: string | null
}

export interface SetupPlan {
  host: SetupHost | null
  detectedHost: SetupHost | null
  method: SetupFormat
  scope: SetupScope
  mode: 'dry-run' | 'apply'
  url: string | null
  profile: string
  path: string | null
  command: string | null
  argv: string[] | null
  snippet: string
  action: 'plan' | 'unchanged' | 'print' | 'error'
  wrote: boolean
  backup: string | null
  notes: string[]
  candidates?: SetupCandidate[]
  error?: string
}

const COMMAND_FOR_HOST: Partial<Record<SetupHost, string>> = {
  'claude-code': 'claude',
  codex: 'codex',
  vscode: 'code',
  'gemini-cli': 'gemini',
  'copilot-cli': 'copilot',
  goose: 'goose',
  hermes: 'hermes',
  kiro: 'kiro-cli',
  openclaw: 'openclaw',
  opencode: 'opencode',
}

const HOST_ALIASES: Record<string, SetupHost> = {
  claude: 'claude-code',
  'claude-code': 'claude-code',
  codex: 'codex',
  cursor: 'cursor',
  vscode: 'vscode',
  code: 'vscode',
  windsurf: 'windsurf',
  gemini: 'gemini-cli',
  'gemini-cli': 'gemini-cli',
  copilot: 'copilot-cli',
  'copilot-cli': 'copilot-cli',
  goose: 'goose',
  inspector: 'inspector',
  'mcp-inspector': 'inspector',
  'claude-desktop': 'claude-desktop',
  claude_desktop: 'claude-desktop',
  zed: 'zed',
  continue: 'continue',
  hermes: 'hermes',
  'hermes-agent': 'hermes',
  kiro: 'kiro',
  'kiro-cli': 'kiro',
  'kiro-ide': 'kiro',
  devin: 'windsurf',
  'devin-desktop': 'windsurf',
  openclaw: 'openclaw',
  opencode: 'opencode',
  antigravity: 'antigravity',
  'google-antigravity': 'antigravity',
  'grok-build': 'grok-build',
  grok: 'grok-build',
  'grok-cli': 'grok-build',
  postman: 'postman',
  'microsoft-365-copilot': 'microsoft-365-copilot',
  'm365-copilot': 'microsoft-365-copilot',
  'copilot-studio': 'microsoft-365-copilot',
  m365: 'microsoft-365-copilot',
}

function homeDir(env: NodeJS.ProcessEnv): string {
  return env.HOME?.trim() || env.USERPROFILE?.trim() || homedir()
}

export function normalizeSetupHost(value: string): SetupHost | null {
  return HOST_ALIASES[value.trim().toLowerCase()] ?? null
}

export function isSetupHost(value: string): value is SetupHost {
  return normalizeSetupHost(value) !== null
}

export function commandExists(command: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!command) return false
  try {
    if (command.includes('/') || command.includes('\\')) return existsSync(command)
    const pathValue = env.PATH ?? env.Path ?? ''
    const pathDelimiter = process.platform === 'win32' ? ';' : ':'
    const extensions = process.platform === 'win32' ? (env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM').split(';') : ['']
    for (const dir of pathValue.split(pathDelimiter)) {
      if (!dir) continue
      for (const ext of extensions) {
        if (existsSync(join(dir, command + ext))) return true
      }
    }
  } catch {
    return false
  }
  return false
}

function candidatePaths(host: SetupHost, scope: SetupScope, cwd: string, env: NodeJS.ProcessEnv): string[] {
  const home = homeDir(env)
  const copilotHome = env.COPILOT_HOME?.trim() || join(home, '.copilot')
  const codexHome = env.CODEX_HOME?.trim() || join(home, '.codex')
  const apd = env.APPDATA?.trim()
  const project = join(cwd)
  switch (host) {
    case 'claude-code':
      return scope === 'project' ? [join(project, '.mcp.json')] : [join(home, '.claude.json')]
    case 'codex':
      return scope === 'project' ? [join(project, '.codex', 'config.toml')] : [join(codexHome, 'config.toml')]
    case 'cursor':
      return scope === 'project' ? [join(project, '.cursor', 'mcp.json')] : [join(home, '.cursor', 'mcp.json')]
    case 'vscode':
      return scope === 'project'
        ? [join(project, '.vscode', 'mcp.json'), join(project, '.mcp.json')]
        : [join(home, '.config', 'Code', 'User', 'mcp.json')]
    case 'gemini-cli':
      return scope === 'project'
        ? [join(project, '.gemini', 'settings.json')]
        : [join(home, '.gemini', 'settings.json')]
    case 'copilot-cli':
      return scope === 'project'
        ? [join(project, '.github', 'mcp.json'), join(project, '.mcp.json')]
        : [join(copilotHome, 'mcp-config.json')]
    case 'goose': {
      const userPaths = process.platform === 'win32' && apd
        ? [join(apd, 'Block', 'goose', 'config', 'config.yaml')]
        : [join(env.XDG_CONFIG_HOME?.trim() || join(home, '.config'), 'goose', 'config.yaml')]
      return scope === 'project' ? [join(project, '.goose', 'config.yaml')] : userPaths
    }
    case 'claude-desktop': {
      if (process.platform === 'win32' && apd) return [join(apd, 'Claude', 'claude_desktop_config.json')]
      if (process.platform === 'darwin') return [join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')]
      return [join(env.XDG_CONFIG_HOME?.trim() || join(home, '.config'), 'Claude', 'claude_desktop_config.json')]
    }
    case 'zed': {
      if (process.platform === 'win32' && apd) return [join(apd, 'Zed', 'settings.json')]
      return [join(env.XDG_CONFIG_HOME?.trim() || join(home, '.config'), 'zed', 'settings.json')]
    }
    case 'continue':
      return [join(home, '.continue', 'config.json')]
    case 'hermes':
      return [join(home, '.hermes', 'config.yaml')]
    case 'kiro':
      return scope === 'project'
        ? [join(project, '.kiro', 'settings', 'mcp.json')]
        : [join(home, '.kiro', 'settings', 'mcp.json')]
    case 'windsurf': {
      // Devin Desktop (formerly Windsurf): documented Cortex config path;
      // DEVEN_CONFIG wins over WINDSURF_CONFIG when either is set.
      const override = env.DEVEN_CONFIG?.trim() || env.WINDSURF_CONFIG?.trim()
      if (override) return [override]
      if (scope === 'user' && process.platform === 'win32' && apd) return [join(apd, 'devin', 'mcp_config.json')]
      const userConfig = join(env.XDG_CONFIG_HOME?.trim() || join(home, '.config'), 'devin', 'mcp_config.json')
      return scope === 'project'
        ? [join(project, '.devin', 'mcp_config.json'), join(project, '.devin', 'mcp_config.local.json')]
        : [userConfig]
    }
    case 'antigravity':
      return env.ANTIGRAVITY_CONFIG?.trim()
        ? [env.ANTIGRAVITY_CONFIG.trim()]
        : [join(home, '.gemini', 'config', 'mcp_config.json')]
    case 'grok-build': {
      const grokHome = env.GROK_HOME?.trim() || join(home, '.grok')
      return scope === 'project' ? [join(project, '.grok', 'config.toml')] : [join(grokHome, 'config.toml')]
    }
    case 'openclaw':
      return [
        env.OPENCLAW_CONFIG_PATH?.trim() || join(env.OPENCLAW_HOME?.trim() || home, '.openclaw', 'openclaw.json'),
      ]
    case 'opencode': {
      const configHome = env.XDG_CONFIG_HOME?.trim() || join(home, '.config')
      return scope === 'project'
        ? [
            join(project, 'opencode.json'),
            join(project, 'opencode.jsonc'),
            join(project, '.opencode', 'opencode.json'),
            join(project, '.opencode', 'opencode.jsonc'),
          ]
        : [join(configHome, 'opencode', 'opencode.json'), join(configHome, 'opencode', 'opencode.jsonc')]
    }
    case 'postman':
    case 'microsoft-365-copilot':
      return []
    case 'inspector':
      return env.MCP_CATALOG_PATH?.trim()
        ? [env.MCP_CATALOG_PATH.trim()]
        : scope === 'user'
          ? [join(home, '.mcp-inspector', 'mcp.json')]
          : []
  }
}

/** The path setup writes when it merges a file. */
export function setupTargetPath(
  host: SetupHost,
  scope: SetupScope,
  cwd: string,
  env: NodeJS.ProcessEnv,
  explicitPath?: string,
): string | null {
  if (explicitPath) return resolve(cwd, explicitPath)
  const candidates = candidatePaths(host, scope, cwd, env)
  return candidates[0] ?? null
}

function formatForHost(host: SetupHost): SetupFormat {
  if (host === 'postman' || host === 'microsoft-365-copilot') return 'print'
  if (host === 'codex' || host === 'grok-build') return 'toml'
  if (host === 'goose' || host === 'hermes') return 'yaml'
  if (host === 'cursor' || host === 'windsurf' || host === 'inspector' || host === 'claude-desktop' || host === 'zed' || host === 'continue' || host === 'kiro' || host === 'antigravity') return 'json'
  return 'cli'
}

function validateProfile(profile: string): string {
  const normalized = profile.trim().toLowerCase()
  if (!(SETUP_PROFILES as readonly string[]).includes(normalized)) {
    throw new SetupError('INVALID_PROFILE', `Unknown profile "${profile}". Valid profiles: ${SETUP_PROFILES.join(', ')}.`)
  }
  return normalized
}

/** Builds a public https URL with ?profile=<id>; rejects unsafe schemes/hosts. */
export function buildSetupUrl(rawUrl: string, profile: string): string {
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    throw new SetupError('INVALID_URL', `Invalid URL "${rawUrl}". Use an https:// URL with a public hostname.`)
  }
  if (parsed.protocol !== 'https:') {
    throw new SetupError('INVALID_URL', `URL scheme must be https:// (got ${parsed.protocol}).`)
  }
  if (parsed.username || parsed.password) {
    throw new SetupError('INVALID_URL', 'URL must not contain credentials.')
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new SetupError('INVALID_URL', 'URL host must be a public hostname, not localhost or a local name.')
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    throw new SetupError('INVALID_URL', 'URL host must be a public hostname, not an IP address.')
  }
  if (!host.includes('.')) {
    throw new SetupError('INVALID_URL', 'URL host must contain a dot (for example your-server.example).')
  }
  parsed.searchParams.set('profile', profile)
  return parsed.toString()
}

export function parseSetupArgs(args: string[], cwd = process.cwd(), env: NodeJS.ProcessEnv = process.env): SetupOptions {
  const value = (flag: string): string | undefined => {
    for (let index = 0; index < args.length; index += 1) {
      const item = args[index]!
      if (item === flag && args[index + 1] && !args[index + 1]!.startsWith('--')) return args[index + 1]
      if (item.startsWith(`${flag}=`)) return item.slice(flag.length + 1)
    }
    return undefined
  }
  const hostRaw = value('--host')
  let host: SetupHost | undefined
  if (hostRaw !== undefined) {
    const normalized = normalizeSetupHost(hostRaw)
    if (!normalized) {
      throw new SetupError('UNKNOWN_HOST', `Unknown host "${hostRaw}". Valid hosts: ${SETUP_HOSTS.join(', ')}.`)
    }
    host = normalized
  }
  const scopeRaw = (value('--scope') ?? 'project').trim().toLowerCase()
  if (scopeRaw !== 'project' && scopeRaw !== 'user') {
    throw new SetupError('INVALID_SCOPE', `Invalid scope "${scopeRaw}". Use --scope project or --scope user.`)
  }
  const explicitApply = args.includes('--apply') || args.includes('--write')
  const explicitDryRun = args.includes('--dry-run')
  const profile = validateProfile(value('--profile') ?? DEFAULT_SETUP_PROFILE)
  const rawUrl = value('--url') ?? DEFAULT_SETUP_URL
  const url = buildSetupUrl(rawUrl, profile)
  const secretFlag = args.find((item) =>
    /^--(?:token|header|oauth-client-secret|client-secret|secret|password|api-key|authorization)(?:=|$)/.test(item) ||
    /(?:aenv_[0-9a-f]{8}_[0-9a-f]{32}|Bearer\s+\S+|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i.test(item),
  )
  if (secretFlag !== undefined) {
    throw new SetupError(
      'TOKEN_NOT_ACCEPTED',
      'Passing a token or client secret is not supported; setup never writes or prints secrets. Keep the client secret in the host keychain (for example the Copilot CLI keychain) or only the server-side client_secret_hash in oauth-clients.json. Use --oauth-client-id <id> for the non-secret public client id and --token-env <VAR> only for an environment reference.',
    )
  }
  const tokenEnvRaw = value('--token-env')
  if (tokenEnvRaw !== undefined && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(tokenEnvRaw)) {
    throw new SetupError('INVALID_TOKEN_ENV', '--token-env must be an environment variable name, not a token value.')
  }
  const authRaw = (value('--auth') ?? (args.includes('--headless') ? 'client-credentials' : 'oauth')).trim().toLowerCase()
  if (authRaw !== 'oauth' && authRaw !== 'client-credentials' && authRaw !== 'token') {
    throw new SetupError('INVALID_AUTH', `Invalid auth "${authRaw}". Use --auth oauth, --auth token (hermes only) or --auth client-credentials.`)
  }
  if (authRaw === 'token' && host !== undefined && host !== 'hermes') {
    throw new SetupError('INVALID_AUTH', '--auth token is only supported for --host hermes; use --token-env <VAR> for other hosts to write an environment reference.')
  }
  const auth = authRaw as SetupAuth
  const oauthClientIdRaw = value('--oauth-client-id')
  let oauthClientId: string | undefined
  if (oauthClientIdRaw !== undefined) {
    if (oauthClientIdRaw.trim() === '' || /[\s\x00-\x1f\x7f]/.test(oauthClientIdRaw) || oauthClientIdRaw.trim().length > 256) {
      throw new SetupError('INVALID_OAUTH_CLIENT_ID', '--oauth-client-id must be the public client id (1-256 characters, no whitespace or control characters); it is not a secret.')
    }
    oauthClientId = oauthClientIdRaw.trim()
  }
  const scopesRaw = value('--oauth-scopes')
  const oauthScopes = [...new Set((scopesRaw === undefined ? 'mcp:call' : scopesRaw).trim().split(/\s+/).filter(Boolean))]
  if (scopesRaw !== undefined && (oauthScopes.length === 0 || oauthScopes.some((scope) => !/^[A-Za-z0-9:._/-]+$/.test(scope)))) {
    throw new SetupError('INVALID_OAUTH_SCOPES', '--oauth-scopes must be a space-separated list of scope names (default: mcp:call).')
  }
  if (host === 'copilot-cli' && auth === 'client-credentials' && !oauthClientId) {
    throw new SetupError('OAUTH_CLIENT_ID_REQUIRED', '--auth client-credentials with --host copilot-cli requires --oauth-client-id <id> (the public client id from oauth-clients.json; it is not a secret).')
  }
  const configRaw = value('--config') ?? value('--path')
  const tokenEnv = tokenEnvRaw ?? (auth === 'token' && host === 'hermes' ? 'AENV_TOKEN' : undefined)
  return {
    ...(host ? { host } : {}),
    scope: scopeRaw,
    apply: explicitApply && !explicitDryRun && !args.includes('--print'),
    print: args.includes('--print'),
    json: args.includes('--json'),
    url,
    profile,
    auth,
    ...(oauthClientId ? { oauthClientId } : {}),
    oauthScopes,
    ...(configRaw ? { configPath: configRaw } : {}),
    ...(tokenEnv ? { tokenEnv } : {}),
    cwd,
    env,
  }
}

function quoteCli(value: string): string {
  return /^[A-Za-z0-9_./:=?&%+-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`
}

function argvToString(argv: string[]): string {
  return argv.map(quoteCli).join(' ')
}

function tokenReference(host: SetupHost, envName: string): string {
  if (host === 'vscode') return `Bearer \${input:aenv-token}`
  if (host === 'cursor' || host === 'windsurf' || host === 'opencode') return `Bearer \${env:${envName}}`
  if (host === 'gemini-cli') return `Bearer $${envName}`
  return `Bearer \${${envName}}`
}

function jsonEntryForHost(host: SetupHost, url: string, options: SetupOptions): Record<string, unknown> {
  const headers = options.tokenEnv ? { Authorization: tokenReference(host, options.tokenEnv) } : undefined
  if (host === 'vscode') return { type: 'http', url, ...(headers ? { headers } : {}) }
  if (host === 'windsurf') return { serverUrl: url, ...(headers ? { headers } : {}) }
  if (host === 'inspector') return { type: 'streamable-http', url, ...(headers ? { headers } : {}) }
  if (host === 'antigravity') return { serverUrl: url, ...(headers ? { headers } : {}) }
  if (host === 'gemini-cli') return { httpUrl: url, ...(headers ? { headers } : {}) }
  if (host === 'zed') return { url, ...(headers ? { headers } : {}) }
  if (host === 'kiro') {
    return {
      url,
      ...(headers ? { headers } : {}),
      ...(options.oauthClientId ? { oauth: { clientId: options.oauthClientId } } : {}),
    }
  }
  if (host === 'copilot-cli') {
    const entry: Record<string, unknown> = { type: 'http', url, tools: ['*'], ...(headers ? { headers } : {}) }
    if (options.auth === 'client-credentials') {
      return {
        ...entry,
        oauthGrantType: 'client_credentials',
        oauthPublicClient: false,
        oauthScopes: options.oauthScopes,
        ...(options.oauthClientId ? { oauthClientId: options.oauthClientId } : {}),
      }
    }
    return entry
  }
  return { type: 'http', url, ...(headers ? { headers } : {}) }
}

function containerInfo(host: SetupHost): { key: string; nested?: string } {
  if (host === 'vscode') return { key: 'servers' }
  if (host === 'zed') return { key: 'context_servers' }
  if (host === 'cursor' || host === 'windsurf') return { key: 'mcpServers' }
  if (host === 'claude-code') return { key: 'mcpServers' }
  if (host === 'claude-desktop' || host === 'continue' || host === 'kiro' || host === 'antigravity') return { key: 'mcpServers' }
  if (host === 'gemini-cli') return { key: 'mcpServers' }
  if (host === 'copilot-cli') return { key: 'mcpServers' }
  if (host === 'goose') return { key: 'extensions' }
  if (host === 'hermes') return { key: 'mcp_servers' }
  return { key: 'mcpServers' }
}

function cliArgv(host: SetupHost, url: string, options: SetupOptions): string[] {
  if (host === 'claude-code') return ['claude', 'mcp', 'add', '--transport', 'http', ENTRY_NAME, url, '--scope', options.scope]
  if (host === 'codex') return ['codex', 'mcp', 'add', ENTRY_NAME, '--url', url]
  if (host === 'gemini-cli') return ['gemini', 'mcp', 'add', '--transport', 'http', '--scope', options.scope, ENTRY_NAME, url]
  if (host === 'copilot-cli') return options.auth === 'client-credentials' ? [] : ['copilot', 'mcp', 'add', '--transport', 'http', ENTRY_NAME, url]
  if (host === 'vscode') {
    const entry = jsonEntryForHost('vscode', url, options)
    return ['code', '--add-mcp', JSON.stringify({ name: ENTRY_NAME, ...entry })]
  }
  if (host === 'openclaw') {
    return ['openclaw', 'mcp', 'add', ENTRY_NAME, '--url', url, '--transport', 'streamable-http', '--auth', 'oauth']
  }
  if (host === 'opencode') {
    const argv = ['opencode', 'mcp', 'add', ENTRY_NAME, ...(options.scope === 'user' ? ['--global'] : []), '--url', url]
    if (options.tokenEnv) argv.push('--header', `Authorization=Bearer {env:${options.tokenEnv}}`)
    return argv
  }
  return []
}

function hermesUsesToken(options: SetupOptions): boolean {
  return options.auth === 'token' || Boolean(options.tokenEnv)
}

function hermesEntryLines(url: string, options: SetupOptions): string[] {
  const lines = [`  ${ENTRY_NAME}:`, `    url: "${url}"`]
  if (hermesUsesToken(options)) {
    const envName = options.tokenEnv?.trim() || 'AENV_TOKEN'
    lines.push('    headers:', `      Authorization: "Bearer \${${envName}}"`)
  } else {
    lines.push('    auth: oauth')
  }
  return lines
}

function hermesSnippet(url: string, options: SetupOptions): string {
  return `mcp_servers:\n${hermesEntryLines(url, options).join('\n')}\n`
}

function snippetForHost(host: SetupHost, url: string, options: SetupOptions): string {
  if (host === 'hermes') return hermesSnippet(url, options)
  if (host === 'codex' || host === 'grok-build') {
    return `[mcp_servers.${ENTRY_NAME}]\nurl = "${url}"\n${options.tokenEnv ? `bearer_token_env_var = "${options.tokenEnv}"\n` : ''}`
  }
  if (host === 'openclaw' || host === 'opencode') {
    const header = options.tokenEnv ? tokenReference(host, options.tokenEnv) : null
    const entry: Record<string, unknown> = {
      ...(host === 'opencode' ? { type: 'remote' } : { transport: 'streamable-http' }),
      url,
      ...(header ? { headers: { Authorization: header } } : {}),
    }
    return `${JSON.stringify({ mcp: { servers: { [ENTRY_NAME]: entry } } }, null, 2)}\n`
  }
  if (host === 'postman') {
    return `${HOST_WRITE_PLANS.postman.reason}\nURL: ${url}\nFallback auth: OAuth (CIMD in the app, DCR in the CLI) or a Bearer header.\n`
  }
  if (host === 'microsoft-365-copilot') {
    return `${HOST_WRITE_PLANS['microsoft-365-copilot'].reason}\nURL: ${url}\nStreamable HTTP only; auth: OAuth 2.1 or Microsoft Entra ID SSO.\n`
  }
  if (host === 'goose') {
    return `extensions:\n  ${ENTRY_NAME}:\n    type: streamable_http\n    uri: "${url}"\n    enabled: true\n    timeout: 300\n`
  }
  const info = containerInfo(host)
  const entry = jsonEntryForHost(host, url, options)
  if (host === 'vscode' && options.tokenEnv) {
    return `${JSON.stringify(
      {
        inputs: [{ type: 'promptString', id: 'aenv-token', description: 'MCP-AIO token', password: true }],
        [info.key]: { [ENTRY_NAME]: entry },
      },
      null,
      2,
    )}\n`
  }
  return `${JSON.stringify({ [info.key]: { [ENTRY_NAME]: entry } }, null, 2)}\n`
}

export function candidatesForSetup(options: SetupOptions): SetupCandidate[] {
  return SETUP_HOSTS.map((host) => {
    const argv = cliArgv(host, options.url, options)
    return {
      host,
      command: argv.length ? argvToString(argv) : null,
      snippet: snippetForHost(host, options.url, options),
      why: argv.length
        ? `documented CLI command (${COMMAND_FOR_HOST[host]})`
        : 'merge the snippet into the host configuration file',
    }
  })
}

function jsonServerBlocks(parsed: unknown): Array<Record<string, any>> {
  if (!parsed || typeof parsed !== 'object') return []
  const record = parsed as Record<string, any>
  const blocks: Array<Record<string, any>> = []
  for (const container of ['mcpServers', 'servers', 'extensions', 'context_servers']) {
    const block = record[container]
    if (block && typeof block === 'object' && !Array.isArray(block)) blocks.push(block)
  }
  // OpenClaw and OpenCode keep servers under mcp.servers.
  const nested = record.mcp && typeof record.mcp === 'object' ? record.mcp.servers : undefined
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) blocks.push(nested)
  return blocks
}

function jsonContainsEntry(parsed: unknown): { found: boolean; legacy: boolean } {
  for (const block of jsonServerBlocks(parsed)) {
    const names = Object.keys(block)
    if (names.includes(ENTRY_NAME)) return { found: true, legacy: false }
    if (names.includes(LEGACY_ENTRY_NAME)) return { found: true, legacy: true }
  }
  return { found: false, legacy: false }
}

function inspectJsonText(text: string): { found: boolean; legacy: boolean; url: string | null; headers: boolean } | null {
  try {
    const parsed = JSON.parse(text) as Record<string, any>
    const status = jsonContainsEntry(parsed)
    if (!status.found) return { found: false, legacy: false, url: null, headers: false }
    for (const block of jsonServerBlocks(parsed)) {
      const entry = block[ENTRY_NAME] ?? block[LEGACY_ENTRY_NAME]
      if (entry && typeof entry === 'object') {
        const url = entry.url ?? entry.serverUrl ?? entry.httpUrl ?? entry.uri
        return {
          found: true,
          legacy: status.legacy,
          url: typeof url === 'string' ? url : null,
          headers: Boolean(entry.headers && typeof entry.headers === 'object' && Object.keys(entry.headers).length > 0),
        }
      }
    }
    return { found: true, legacy: status.legacy, url: null, headers: false }
  } catch {
    return null
  }
}

function mergeJson(existingText: string | null, host: SetupHost, url: string, options: SetupOptions): { content: string; changed: boolean } {
  let parsed: Record<string, any> = {}
  if (existingText !== null && existingText.trim()) {
    try {
      const value: unknown = JSON.parse(existingText)
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('root must be an object')
      parsed = value as Record<string, any>
    } catch (error) {
      throw new SetupError('INVALID_CONFIG', `Existing config is not a JSON object: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const info = containerInfo(host)
  const block = parsed[info.key] && typeof parsed[info.key] === 'object' && !Array.isArray(parsed[info.key])
    ? { ...(parsed[info.key] as Record<string, any>) }
    : {}
  const next = JSON.parse(JSON.stringify(parsed)) as Record<string, any>
  next[info.key] = block
  const hadLegacy = Object.prototype.hasOwnProperty.call(block, LEGACY_ENTRY_NAME)
  if (hadLegacy) delete block[LEGACY_ENTRY_NAME]
  const desired = jsonEntryForHost(host, url, options)
  const previous = block[ENTRY_NAME]
  block[ENTRY_NAME] = desired
  // Keep the keys stable in a familiar order, with the other servers untouched.
  next[info.key] = block
  const content = `${JSON.stringify(next, null, 2)}\n`
  return { content, changed: content !== existingText || Boolean(hadLegacy) && previous === undefined }
}

function tomlBlock(url: string, options: SetupOptions): string {
  const lines = [`[mcp_servers.${ENTRY_NAME}]`, `url = "${url}"`]
  if (options.tokenEnv) lines.push(`bearer_token_env_var = "${options.tokenEnv}"`)
  return `${lines.join('\n')}\n`
}

function mergeToml(existingText: string | null, url: string, options: SetupOptions): { content: string; changed: boolean } {
  const block = tomlBlock(url, options)
  if (existingText === null || !existingText.trim()) return { content: block, changed: true }
  const lines = existingText.split(/\r?\n/)
  const headerPattern = /^\s*\[mcp_servers\.(mcp-aio|agent-env)\]\s*(?:#.*)?$/
  const starts: number[] = []
  for (let index = 0; index < lines.length; index += 1) {
    if (headerPattern.test(lines[index]!)) starts.push(index)
  }
  if (starts.length === 0) {
    const prefix = existingText.endsWith('\n') ? existingText : `${existingText}\n`
    return { content: `${prefix}${existingText.trim() ? '\n' : ''}${block}`, changed: true }
  }
  const replacements: Array<{ start: number; end: number }> = []
  for (const start of starts) {
    let end = start + 1
    while (end < lines.length && !/^\s*\[[^\]]+\]\s*(?:#.*)?$/.test(lines[end]!)) end += 1
    while (end > start + 1 && lines[end - 1]!.trim() === '') end -= 1
    replacements.push({ start, end })
  }
  // Replace the last entry, drop other (legacy duplicate) entries.
  const out = lines.slice()
  for (let index = replacements.length - 1; index >= 0; index -= 1) {
    const span = replacements[index]!
    const replacement = index === replacements.length - 1 ? block.replace(/\n$/, '').split('\n') : []
    out.splice(span.start, span.end - span.start, ...replacement)
  }
  let content = out.join('\n')
  if (!content.endsWith('\n')) content += '\n'
  return { content, changed: content !== existingText }
}

function yamlBlock(url: string): string {
  return `  ${ENTRY_NAME}:\n    type: streamable_http\n    uri: "${url}"\n    enabled: true\n    timeout: 300\n`
}

function mergeGooseYaml(existingText: string | null, url: string): { content: string; changed: boolean } {
  const block = yamlBlock(url)
  if (existingText === null || !existingText.trim()) return { content: `extensions:\n${block}`, changed: true }
  const lines = existingText.split(/\r?\n/)
  const extensionsIndex = lines.findIndex((line) => /^extensions:\s*(?:#.*)?$/.test(line))
  const entryPattern = new RegExp(`^  (${ENTRY_NAME}|${LEGACY_ENTRY_NAME}):\\s*(?:#.*)?$`)
  if (extensionsIndex < 0) {
    const prefix = existingText.endsWith('\n') ? existingText : `${existingText}\n`
    return { content: `${prefix}${existingText.trim() ? '\n' : ''}extensions:\n${block}`, changed: true }
  }
  let end = extensionsIndex + 1
  while (end < lines.length && (lines[end]!.trim() === '' || /^\s{2,}/.test(lines[end]!))) end += 1
  while (end > extensionsIndex + 1 && lines[end - 1]!.trim() === '') end -= 1
  const section = lines.slice(extensionsIndex + 1, end)
  const entryStarts: number[] = []
  for (let index = 0; index < section.length; index += 1) {
    if (entryPattern.test(section[index]!)) entryStarts.push(index)
  }
  if (entryStarts.length === 0) {
    const out = [...lines.slice(0, extensionsIndex + 1), ...block.replace(/\n$/, '').split('\n'), ...lines.slice(extensionsIndex + 1)]
    return { content: `${out.join('\n')}\n`, changed: true }
  }
  const outSection = section.slice()
  for (let index = entryStarts.length - 1; index >= 0; index -= 1) {
    const start = entryStarts[index]!
    let finish = start + 1
    while (finish < outSection.length && (outSection[finish]!.trim() === '' || /^\s{4,}/.test(outSection[finish]!))) finish += 1
    while (finish > start + 1 && outSection[finish - 1]!.trim() === '') finish -= 1
    const replacement = index === entryStarts.length - 1 ? block.replace(/\n$/, '').split('\n') : []
    outSection.splice(start, finish - start, ...replacement)
  }
  const out = [...lines.slice(0, extensionsIndex + 1), ...outSection, ...lines.slice(end)]
  return { content: `${out.join('\n')}\n`, changed: true }
}

function inspectYamlGoose(text: string): { found: boolean; legacy: boolean; url: string | null } {
  const found = new RegExp(`^\\s{2}(${ENTRY_NAME}|${LEGACY_ENTRY_NAME}):\\s*$`, 'm').exec(text)
  if (!found) return { found: false, legacy: false, url: null }
  const url = /^\s{4}uri:\s*["']?([^"'\s]+)["']?\s*$/m.exec(text)?.[1] ?? null
  return { found: true, legacy: found[1] === LEGACY_ENTRY_NAME, url }
}

function mergeHermesYaml(existingText: string | null, url: string, options: SetupOptions): { content: string; changed: boolean } {
  const entry = hermesEntryLines(url, options)
  if (existingText === null || !existingText.trim()) {
    return { content: `mcp_servers:\n${entry.join('\n')}\n`, changed: true }
  }
  const lines = existingText.split(/\r?\n/)
  const inlineTop = lines.find((line) => /^mcp_servers\s*:/.test(line) && !/^mcp_servers:\s*(?:#.*)?$/.test(line))
  if (inlineTop !== undefined) {
    throw new SetupError('INVALID_CONFIG', 'Existing Hermes config has mcp_servers as an inline value; edit it manually or pass --config with a block-style mcp_servers mapping.')
  }
  const topIndex = lines.findIndex((line) => /^mcp_servers:\s*(?:#.*)?$/.test(line))
  if (topIndex < 0) {
    const prefix = existingText.endsWith('\n') ? existingText : `${existingText}\n`
    return { content: `${prefix}${existingText.trim() ? '\n' : ''}mcp_servers:\n${entry.join('\n')}\n`, changed: true }
  }
  let sectionEnd = topIndex + 1
  while (sectionEnd < lines.length) {
    const line = lines[sectionEnd]!
    if (line.trim() !== '' && !/^\s*#/.test(line) && !/^\s/.test(line)) break
    sectionEnd += 1
  }
  for (let index = topIndex + 1; index < sectionEnd; index += 1) {
    const line = lines[index]!
    if (/^\t/.test(line) || /^ \t/.test(line)) {
      throw new SetupError('INVALID_CONFIG', 'Existing Hermes config uses a tab indent in mcp_servers; refusing to merge. Fix the YAML or edit it manually.')
    }
    if (/^ {2}(?:mcp-aio|agent-env):\s*\{/.test(line)) {
      throw new SetupError('INVALID_CONFIG', 'Existing Hermes mcp-aio/agent-env entry is an inline mapping; refusing to overwrite. Edit it manually or use --config with a block-style entry.')
    }
  }
  const entryPattern = new RegExp(`^ {2}(${ENTRY_NAME}|${LEGACY_ENTRY_NAME}):\\s*(?:#.*)?$`)
  const starts: number[] = []
  for (let index = topIndex + 1; index < sectionEnd; index += 1) {
    if (entryPattern.test(lines[index]!)) starts.push(index)
  }
  const out = lines.slice()
  if (starts.length === 0) {
    out.splice(topIndex + 1, 0, ...entry)
    return { content: `${out.join('\n').replace(/\n*$/, '\n')}`, changed: true }
  }
  const replacements: Array<{ start: number; end: number }> = []
  for (const start of starts) {
    let end = start + 1
    while (end < sectionEnd && (lines[end]!.trim() === '' || /^ {4,}/.test(lines[end]!))) end += 1
    while (end > start + 1 && lines[end - 1]!.trim() === '') end -= 1
    replacements.push({ start, end })
  }
  for (let index = replacements.length - 1; index >= 0; index -= 1) {
    const span = replacements[index]!
    const replacement = index === replacements.length - 1 ? entry : []
    out.splice(span.start, span.end - span.start, ...replacement)
  }
  const content = `${out.join('\n').replace(/\n*$/, '\n')}`
  return { content, changed: content !== `${existingText.replace(/\n*$/, '\n')}` }
}

function inspectYamlHermes(text: string): { found: boolean; legacy: boolean; url: string | null; auth: string | null; headers: boolean } {
  const lines = text.split(/\r?\n/)
  const topIndex = lines.findIndex((line) => /^mcp_servers:\s*(?:#.*)?$/.test(line))
  if (topIndex < 0) return { found: false, legacy: false, url: null, auth: null, headers: false }
  let sectionEnd = topIndex + 1
  while (sectionEnd < lines.length) {
    const line = lines[sectionEnd]!
    if (line.trim() !== '' && !/^\s*#/.test(line) && !/^\s/.test(line)) break
    sectionEnd += 1
  }
  const entryPattern = new RegExp(`^ {2}(${ENTRY_NAME}|${LEGACY_ENTRY_NAME}):\\s*(?:#.*)?$`)
  let start = -1
  let legacy = false
  for (let index = topIndex + 1; index < sectionEnd; index += 1) {
    const match = entryPattern.exec(lines[index]!)
    if (match) {
      start = index
      legacy = match[1] === LEGACY_ENTRY_NAME
    }
  }
  if (start < 0) return { found: false, legacy: false, url: null, auth: null, headers: false }
  let end = start + 1
  while (end < sectionEnd && (lines[end]!.trim() === '' || /^ {4,}/.test(lines[end]!))) end += 1
  const block = lines.slice(start + 1, end).join('\n')
  const url = /^ {4}url:\s*["']?([^"'\s]+)["']?\s*$/m.exec(block)?.[1] ?? null
  const auth = /^ {4}auth:\s*["']?([^"'\s#]+)["']?/m.exec(block)?.[1] ?? null
  const headers = /^ {4}headers:\s*(?:#.*)?$/m.test(block) && /Authorization:/i.test(block)
  return { found: true, legacy, url, auth, headers }
}

function tokenEnvAllowed(options: SetupOptions): void {
  if (options.tokenEnv) {
    // Only a reference is written; the variable value is never read.
  }
}

function authNotesForHost(host: SetupHost, options: SetupOptions): string[] {
  const notes: string[] = []
  if (host === 'hermes') {
    notes.push(`Hermes CLI alternative (interactive, not run by setup): hermes mcp add ${ENTRY_NAME} --url ${quoteCli(options.url)} --auth oauth and then hermes mcp login ${ENTRY_NAME}. OAuth over SSH works by pasting the redirect URL when Hermes asks. Hermes rejects URL-mode elicitation, so paid or out-of-band URLs are shown as text; keep the token (if used) in ~/.hermes/.env, never in config.yaml.`)
    if (options.auth === 'token' || options.tokenEnv) {
      notes.push(`Token variant writes only the \${${options.tokenEnv ?? 'AENV_TOKEN'}} reference to config.yaml; put the token value in ~/.hermes/.env or the active profile .env, never in an argument or a log.`)
    }
  }
  if (host === 'kiro') {
    notes.push(`Kiro CLI alternative (interactive, not run by setup): kiro-cli mcp add --name ${ENTRY_NAME} --url ${quoteCli(options.url)} --scope global (or --scope workspace), then check the server with /mcp in Kiro CLI. Kiro IDE and CLI handle browser OAuth on first connect; ~/.kiro/settings/mcp.json is the user config and .kiro/settings/mcp.json is the workspace config (workspace wins on the same name).`)
    if (options.tokenEnv) {
      notes.push(`Token variant writes only the \${${options.tokenEnv}} reference to mcp.json; export the value in the shell that starts Kiro and approve the variable in Kiro settings under Mcp Approved Env Vars, never put the token in the file.`)
    }
  }
  if (host === 'windsurf') {
    notes.push('Devin Desktop (formerly Windsurf) config: ~/.config/devin/mcp_config.json ($XDG_CONFIG_HOME/devin/mcp_config.json), .devin/mcp_config.json, or .devin/mcp_config.local.json (mcpServers); the legacy ~/.codeium/windsurf/mcp_config.json is an editor discovery import source. Pass --config <path> to override; DEVEN_CONFIG wins over WINDSURF_CONFIG.')
  }
  if (host === 'inspector') {
    notes.push('MCP Inspector catalog: ~/.mcp-inspector/mcp.json (or MCP_CATALOG_PATH), key mcpServers with type "streamable-http" and url; setup merges this writable catalog. --config <path> stays read-only in Inspector.')
  }
  if (host === 'openclaw') {
    notes.push('OpenClaw config: ~/.openclaw/openclaw.json (or OPENCLAW_CONFIG_PATH; JSON5) with mcp.servers.<name>; setup plans the documented CLI command openclaw mcp add mcp-aio --url ... --transport streamable-http --auth oauth, then openclaw mcp login mcp-aio. MCP Apps needs mcp.apps.enabled in the Control UI; the embedded runtime is legacy 2025-11-25.')
  }
  if (host === 'opencode') {
    notes.push('OpenCode config: ~/.config/opencode/opencode.json(c) (global) or opencode.json(c) / .opencode/opencode.json(c) (project), V2 key mcp.servers; setup plans the documented CLI command opencode mcp add mcp-aio --url ... (--global for user scope). Setup does not rewrite JSONC files; use the CLI or merge the snippet.')
  }
  if (host === 'antigravity') {
    notes.push('Google Antigravity config: mcp_config.json shared at ~/.gemini/config/mcp_config.json (serverUrl). Pass --config <path> or set ANTIGRAVITY_CONFIG to override. MCP Apps renders in the App; the CLI runs the same tools as plain text.')
  }
  if (host === 'grok-build') {
    notes.push('Grok Build config: TOML .grok/config.toml (project) or ~/.grok/config.toml / $GROK_HOME/config.toml (user), section [mcp_servers.mcp-aio]. CIMD needs Grok Build 2.0.9+; the protocol era is legacy 2025-11-25.')
  }
  if (host === 'postman') {
    notes.push(HOST_WRITE_PLANS.postman.reason ?? 'Postman has no local MCP config file.')
  }
  if (host === 'microsoft-365-copilot') {
    notes.push(HOST_WRITE_PLANS['microsoft-365-copilot'].reason ?? 'Microsoft 365 Copilot has no local MCP config file.')
  }
  if (options.auth !== 'client-credentials') return notes
  const secretNote = 'The client secret stays in the host keychain/credential store, never in this file, an argument or a log.'
  if (host === 'codex') {
    notes.push(`Headless OAuth: run \`codex mcp login --oauth-client-registration auto|cimd|dcr\` (choose auto, cimd or dcr). ${secretNote}`)
  } else if (host === 'claude-code') {
    notes.push(`Headless OAuth: set authServerMetadataUrl = "https://your-server.example/.well-known/oauth-authorization-server" in the Claude Code MCP entry. ${secretNote}`)
  } else if (host === 'gemini-cli') {
    notes.push(`Headless OAuth: run /mcp auth mcp-aio inside Gemini CLI. ${secretNote}`)
  } else if (host === 'copilot-cli') {
    notes.push(`Copilot CLI client_credentials: requires Copilot CLI 1.0.124+ (oauthScopes; 1.0.125+ keeps the connection on token refresh). ${secretNote} Enable AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1 on the server and add the client to oauth-clients.json (client_id, scopes ["mcp:call"], client_secret_hash or jwks).`)
  } else if (host === 'kiro') {
    notes.push(`Kiro CLI client_credentials: requires Kiro CLI 3.10.1+ (local V3 session). Run kiro-cli mcp add --name ${ENTRY_NAME} --url ${quoteCli(options.url)} --oauth-mode client-credentials --oauth-client-id <id> --oauth-issuer <issuer>, then enter the client secret in /mcp; Kiro stores the secret itself and never writes it to mcp.json. ${secretNote} Enable AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1 on the server and add the client to oauth-clients.json (client_id, scopes ["mcp:call"], client_secret_hash or jwks).`)
  } else {
    notes.push(`Headless client_credentials is written automatically for copilot-cli only; configure ${host}'s own OAuth login with the public client id. ${secretNote}`)
  }
  return notes
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

async function backupAndWrite(path: string, content: string, env: NodeJS.ProcessEnv): Promise<{ backup: string | null; wrote: boolean }> {
  const existed = await pathExists(path)
  let backup: string | null = null
  // Keep the atomic replace in the same directory.
  const dir = dirname(path)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  if (existed) {
    try {
      const info = await lstat(path)
      if (info.isSymbolicLink()) throw new SetupError('SYMLINK_CONFIG', `Refusing to replace symlink ${path}.`)
    } catch (error) {
      if (error instanceof SetupError) throw error
    }
    const original = await readFile(path)
    backup = `${path}.bak`
    await writeFile(backup, original, { mode: 0o600 })
    await chmod(backup, 0o600)
  }
  const temp = `${path}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  await writeFile(temp, content, { mode: 0o600 })
  await chmod(temp, 0o600)
  await rename(temp, path)
  await chmod(path, 0o600)
  void env
  return { backup, wrote: true }
}

function detectHosts(options: SetupOptions): { host: SetupHost | null; candidates: SetupCandidate[]; why: string[] } {
  const why: string[] = []
  const found = new Set<SetupHost>()
  // 1. Installed commands.
  for (const [host, command] of Object.entries(COMMAND_FOR_HOST) as Array<[SetupHost, string]>) {
    if (commandExists(command, options.env)) {
      found.add(host)
      why.push(`${host}: command "${command}" found in PATH`)
    }
  }
  // 2. Explicit config files in the project or user home.
  for (const host of SETUP_HOSTS) {
    for (const scope of ['project', 'user'] as const) {
      for (const path of candidatePaths(host, scope, options.cwd, options.env)) {
        const dirDetected = (host === 'claude-desktop' || host === 'zed' || host === 'continue' || host === 'hermes' || host === 'kiro') && existsSync(dirname(path))
        if (existsSync(path) || dirDetected) {
          found.add(host)
          why.push(`${host}: ${existsSync(path) ? 'config' : 'config directory'} ${path} exists`)
          break
        }
      }
      if (found.has(host)) break
    }
  }
  const order = [...SETUP_HOSTS].filter((host) => found.has(host))
  const detected = order[0] ?? null
  return { host: detected, candidates: candidatesForSetup(options), why }
}

async function inspectCliConfig(host: SetupHost, options: SetupOptions): Promise<HostConfigInspection> {
  const path = setupTargetPath(host, options.scope, options.cwd, options.env, options.configPath)
  if (!path) return { host, path: null, exists: false, found: false, entryName: null, url: null, auth: null, note: 'no known config path' }
  return inspectFileForHost(host, path)
}

export async function inspectFileForHost(host: SetupHost, path: string): Promise<HostConfigInspection> {
  let exists = false
  let text = ''
  try {
    text = await readFile(path, 'utf8')
    exists = true
  } catch {
    return { host, path, exists: false, found: false, entryName: null, url: null, auth: null, note: 'config file does not exist yet' }
  }
  if (host === 'codex' || path.endsWith('.toml')) {
    const section = new RegExp(`^\\s*\\[mcp_servers\\.(${ENTRY_NAME}|${LEGACY_ENTRY_NAME})\\]`, 'm').exec(text)
    if (!section) return { host, path, exists, found: false, entryName: null, url: null, auth: null, note: 'no mcp-aio table' }
    const block = text.slice(section.index)
    const url = /^\s*url\s*=\s*["']([^"']+)["']/m.exec(block)?.[1] ?? null
    const tokenEnv = /^\s*bearer_token_env_var\s*=\s*["']([^"']+)["']/m.exec(block)?.[1] ?? null
    return {
      host,
      path,
      exists,
      found: true,
      entryName: section[1] ?? ENTRY_NAME,
      url,
      auth: tokenEnv ? `environment variable ${tokenEnv} (value hidden)` : 'OAuth, no authorization header',
      note: null,
    }
  }
  if (host === 'hermes') {
    const info = inspectYamlHermes(text)
    if (!info.found) return { host, path, exists, found: false, entryName: null, url: null, auth: null, note: 'no mcp-aio server in mcp_servers' }
    const auth = info.headers
      ? (info.auth ? `auth: ${info.auth}; authorization header reference present (value hidden)` : 'authorization header reference present (value hidden)')
      : info.auth === 'oauth'
        ? 'OAuth (auth: oauth), no authorization header'
        : 'OAuth, no authorization header'
    return {
      host,
      path,
      exists,
      found: true,
      entryName: info.legacy ? LEGACY_ENTRY_NAME : ENTRY_NAME,
      url: info.url,
      auth,
      note: null,
    }
  }
  if (host === 'goose' || path.endsWith('.yaml') || path.endsWith('.yml')) {
    const info = inspectYamlGoose(text)
    if (!info.found) return { host, path, exists, found: false, entryName: null, url: null, auth: null, note: 'no mcp-aio extension' }
    return {
      host,
      path,
      exists,
      found: true,
      entryName: info.legacy ? LEGACY_ENTRY_NAME : ENTRY_NAME,
      url: info.url,
      auth: 'config-defined OAuth/headers (values not shown)',
      note: null,
    }
  }
  const parsed = inspectJsonText(text)
  if (parsed === null) {
    return { host, path, exists, found: false, entryName: null, url: null, auth: null, note: 'config is not valid JSON' }
  }
  if (!parsed.found) return { host, path, exists, found: false, entryName: null, url: null, auth: null, note: 'no mcp-aio entry' }
  return {
    host,
    path,
    exists,
    found: true,
    entryName: parsed.legacy ? LEGACY_ENTRY_NAME : ENTRY_NAME,
    url: parsed.url,
    auth: parsed.headers ? 'authorization header reference present (value hidden)' : 'OAuth, no authorization header',
    note: null,
  }
}

export function doctorHostCandidates(host: SetupHost, cwd: string, env: NodeJS.ProcessEnv = process.env, explicitPath?: string): string[] {
  if (explicitPath) return [resolve(cwd, explicitPath)]
  const paths = new Set<string>()
  for (const scope of ['project', 'user'] as const) {
    const path = setupTargetPath(host, scope, cwd, env)
    if (path) paths.add(path)
  }
  return [...paths]
}

export function hostConfigCandidates(host: SetupHost, cwd: string, env?: NodeJS.ProcessEnv): Array<{ scope: SetupScope; path: string }> {
  const envValue = env ?? process.env
  const list: Array<{ scope: SetupScope; path: string }> = []
  for (const scope of ['project', 'user'] as const) {
    for (const path of candidatePaths(host, scope, cwd, envValue)) list.push({ scope, path })
  }
  return list
}

export async function inspectHostConfig(host: SetupHost, cwd = process.cwd(), env = process.env, explicitPath?: string): Promise<HostConfigInspection[]> {
  const paths = explicitPath ? [resolve(cwd, explicitPath)] : doctorHostCandidates(host, cwd, env)
  if (paths.length === 0) {
    return [{
      host,
      path: null,
      exists: false,
      found: false,
      entryName: null,
      url: null,
      auth: null,
      note: HOST_WRITE_PLANS[host].reason ?? 'no documented config path; pass --config <path>',
    }]
  }
  const results: HostConfigInspection[] = []
  for (const path of paths) results.push(await inspectFileForHost(host, path))
  return results
}

export async function runSetup(args: string[], context: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): Promise<{ exitCode: number; plan: SetupPlan }> {
  const cwd = resolve(context.cwd ?? process.cwd())
  const env = context.env ?? process.env
  let options: SetupOptions
  try {
    options = parseSetupArgs(args, cwd, env)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      exitCode: args.includes('--json') ? 1 : 1,
      plan: {
        host: null,
        detectedHost: null,
        method: 'print',
        scope: 'project',
        mode: 'dry-run',
        url: null,
        profile: DEFAULT_SETUP_PROFILE,
        path: null,
        command: null,
        argv: null,
        snippet: '',
        action: 'error',
        wrote: false,
        backup: null,
        notes: [],
        error: message,
      },
    }
  }
  tokenEnvAllowed(options)
  try {
    let host = options.host
    let detectedHost: SetupHost | null = null
    let detectionWhy: string[] = []
    if (!host) {
      const detection = detectHosts(options)
      host = detection.host ?? undefined
      detectedHost = detection.host
      detectionWhy = detection.why
    }
    if (host && options.auth === 'token' && host !== 'hermes') {
      throw new SetupError('INVALID_AUTH', '--auth token is only supported for --host hermes; use --token-env <VAR> for other hosts to write an environment reference.')
    }
    if (host === 'hermes' && options.auth === 'token' && !options.tokenEnv) options.tokenEnv = 'AENV_TOKEN'
    if (!host) {
      const candidates = candidatesForSetup(options)
      const plan: SetupPlan = {
        host: null,
        detectedHost: null,
        method: 'print',
        scope: options.scope,
        mode: options.apply ? 'apply' : 'dry-run',
        url: options.url,
        profile: options.profile,
        path: null,
        command: null,
        argv: null,
        snippet: '',
        action: options.apply ? 'error' : 'print',
        wrote: false,
        backup: null,
        notes: ['No host was detected. Showing candidates; pass --host <id> to choose one.'],
        candidates,
        ...(options.apply ? { error: 'No host detected; nothing was written.' } : {}),
      }
      return { exitCode: options.apply ? 1 : 0, plan }
    }
    const method = host === 'copilot-cli' && options.auth === 'client-credentials' ? 'json' : formatForHost(host)
    const notes: string[] = [...detectionWhy, ...hostMatrixSetupNotes(host), ...authNotesForHost(host, options)]
    let argv: string[] | null = null
    let command: string | null = null
    let targetPath: string | null = null
    let snippet = snippetForHost(host, options.url, options)

    const legacyInspection = await inspectCliConfig(host, options)
    const alreadyCurrent =
      options.auth !== 'client-credentials' &&
      options.auth !== 'token' &&
      !options.tokenEnv &&
      host !== 'hermes' &&
      legacyInspection.found &&
      legacyInspection.entryName === ENTRY_NAME &&
      legacyInspection.url === options.url
    if (alreadyCurrent) {
      const reason = `mcp-aio is already configured in ${legacyInspection.path}`
      const plan: SetupPlan = {
        host,
        detectedHost,
        method,
        scope: options.scope,
        mode: options.apply ? 'apply' : 'dry-run',
        url: options.url,
        profile: options.profile,
        path: legacyInspection.path,
        command: null,
        argv: null,
        snippet,
        action: 'unchanged',
        wrote: false,
        backup: null,
        notes: [...notes, reason],
      }
      return { exitCode: 0, plan }
    }

    if (method === 'cli') {
      argv = cliArgv(host, options.url, options)
      command = argvToString(argv)
      const commandName = COMMAND_FOR_HOST[host] ?? argv[0]!
      const exists = commandExists(commandName, env)
      if (!exists) {
        if (options.apply) {
          return {
            exitCode: 1,
            plan: {
              host,
              detectedHost,
              method,
              scope: options.scope,
              mode: 'apply',
              url: options.url,
              profile: options.profile,
              path: legacyInspection.path,
              command,
              argv,
              snippet,
              action: 'error',
              wrote: false,
              backup: null,
              notes: [...notes, `command "${commandName}" was not found in PATH; nothing was written`],
              error: `Command "${commandName}" not found. Install ${host} or use the snippet/command above manually.`,
            },
          }
        }
        return {
          exitCode: 0,
          plan: {
            host,
            detectedHost,
            method,
            scope: options.scope,
            mode: 'dry-run',
            url: options.url,
            profile: options.profile,
            path: legacyInspection.path,
            command,
            argv,
            snippet,
            action: 'plan',
            wrote: false,
            backup: null,
            notes: [...notes, `command "${commandName}" was not found in PATH; this is the command to run once ${host} is installed`],
          },
        }
      }
      if (legacyInspection.found) {
        return {
          exitCode: 0,
          plan: {
            host,
            detectedHost,
            method,
            scope: options.scope,
            mode: options.apply ? 'apply' : 'dry-run',
            url: options.url,
            profile: options.profile,
            path: legacyInspection.path,
            command: null,
            argv: null,
            snippet,
            action: 'unchanged',
            wrote: false,
            backup: null,
            notes: [...notes, `an existing ${legacyInspection.entryName ?? ENTRY_NAME} entry is already present in ${legacyInspection.path}; leaving it untouched to avoid a duplicate`],
          },
        }
      }
      if (!options.apply) {
        return {
          exitCode: 0,
          plan: {
            host,
            detectedHost,
            method,
            scope: options.scope,
            mode: 'dry-run',
            url: options.url,
            profile: options.profile,
            path: legacyInspection.path,
            command,
            argv,
            snippet,
            action: 'plan',
            wrote: false,
            backup: null,
            notes: [...notes, 'dry-run: no command was executed and no file was changed'],
          },
        }
      }
      const run = spawnSync(argv[0]!, argv.slice(1), { cwd, env, encoding: 'utf8', timeout: 30_000 })
      const ok = run.status === 0
      const output = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim().split(/\r?\n/).filter(Boolean).slice(-5).join('\n')
      return {
        exitCode: ok ? 0 : 1,
        plan: {
          host,
          detectedHost,
          method,
          scope: options.scope,
          mode: 'apply',
          url: options.url,
          profile: options.profile,
          path: legacyInspection.path,
          command,
          argv,
          snippet,
          action: ok ? 'plan' : 'error',
          wrote: ok,
          backup: null,
          notes: [...notes, ...(output ? [`command output: ${output}`] : [])],
          ...(ok ? {} : { error: `Command failed with exit code ${run.status ?? 'unknown'}.` }),
        },
      }
    }

    targetPath = setupTargetPath(host, options.scope, cwd, env, options.configPath)
    if (!targetPath) {
      const message = HOST_WRITE_PLANS[host].reason ?? `No documented writable config path for ${host}; pass --config <path>.`
      return {
        exitCode: options.apply ? 1 : 0,
        plan: {
          host,
          detectedHost,
          method,
          scope: options.scope,
          mode: options.apply ? 'apply' : 'dry-run',
          url: options.url,
          profile: options.profile,
          path: null,
          command: null,
          argv: null,
          snippet,
          action: options.apply ? 'error' : 'print',
          wrote: false,
          backup: null,
          notes: [...notes, message],
          ...(options.apply ? { error: message } : {}),
        },
      }
    }
    let existingText: string | null = null
    let exists = false
    try {
      existingText = await readFile(targetPath, 'utf8')
      exists = true
    } catch {
      existingText = null
    }
    let merged: { content: string; changed: boolean }
    if (method === 'json') merged = mergeJson(existingText, host, options.url, options)
    else if (method === 'toml') merged = mergeToml(existingText, options.url, options)
    else if (host === 'hermes') merged = mergeHermesYaml(existingText, options.url, options)
    else merged = mergeGooseYaml(existingText, options.url)
    const changed = !exists || merged.changed || merged.content !== existingText
    if (!changed) {
      return {
        exitCode: 0,
        plan: {
          host,
          detectedHost,
          method,
          scope: options.scope,
          mode: options.apply ? 'apply' : 'dry-run',
          url: options.url,
          profile: options.profile,
          path: targetPath,
          command: null,
          argv: null,
          snippet,
          action: 'unchanged',
          wrote: false,
          backup: null,
          notes: [...notes, `${ENTRY_NAME} is already present and current in ${targetPath}`],
        },
      }
    }
    if (!options.apply) {
      return {
        exitCode: 0,
        plan: {
          host,
          detectedHost,
          method,
          scope: options.scope,
          mode: 'dry-run',
          url: options.url,
          profile: options.profile,
          path: targetPath,
          command: null,
          argv: null,
          snippet: merged.content,
          action: 'plan',
          wrote: false,
          backup: null,
          notes: [...notes, `dry-run: would write ${targetPath}`],
        },
      }
    }
    const write = await backupAndWrite(targetPath, merged.content, env)
    return {
      exitCode: 0,
      plan: {
        host,
        detectedHost,
        method,
        scope: options.scope,
        mode: 'apply',
        url: options.url,
        profile: options.profile,
        path: targetPath,
        command: null,
        argv: null,
        snippet: merged.content,
        action: 'plan',
        wrote: write.wrote,
        backup: write.backup,
        notes: [...notes, write.backup ? `backup saved to ${write.backup} (mode 0600)` : `created ${targetPath} (mode 0600)`],
      },
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      exitCode: 1,
      plan: {
        host: options.host ?? null,
        detectedHost: null,
        method: options.host ? formatForHost(options.host) : 'print',
        scope: options.scope,
        mode: options.apply ? 'apply' : 'dry-run',
        url: options.url,
        profile: options.profile,
        path: null,
        command: null,
        argv: null,
        snippet: '',
        action: 'error',
        wrote: false,
        backup: null,
        notes: [],
        error: message,
      },
    }
  }
}

export function formatSetupReport(plan: SetupPlan): string {
  const lines: string[] = []
  if (plan.action === 'error') {
    lines.push(`error: ${plan.error ?? 'setup failed'}`)
    if (plan.command) lines.push(`command: ${plan.command}`)
    if (plan.snippet) lines.push(plan.snippet.trimEnd())
    for (const note of plan.notes) lines.push(`note: ${note}`)
    return `${lines.join('\n')}\n`
  }
  if (!plan.host) {
    lines.push('No host detected. Candidates:')
    for (const candidate of plan.candidates ?? []) {
      lines.push(`  ${candidate.host}: ${candidate.command ?? 'merge snippet'}`)
    }
    lines.push('Pass --host <id> to choose one. Nothing was written.')
    return `${lines.join('\n')}\n`
  }
  lines.push(`host: ${plan.host}${plan.detectedHost ? ' (detected)' : ''}`)
  lines.push(`mode: ${plan.mode}${plan.action === 'unchanged' ? ' (already configured)' : ''}`)
  if (plan.url) lines.push(`url: ${plan.url}`)
  if (plan.path) lines.push(`config: ${plan.path}`)
  if (plan.command) lines.push(`command: ${plan.command}`)
  if (plan.snippet && !plan.command) lines.push(plan.snippet.trimEnd())
  if (plan.backup) lines.push(`backup: ${plan.backup}`)
  for (const note of plan.notes) lines.push(`note: ${note}`)
  return `${lines.join('\n')}\n`
}

export function formatSetupJson(plan: SetupPlan): string {
  return `${JSON.stringify({ ok: plan.action !== 'error', ...plan }, null, 2)}\n`
}

export async function runSetupCommand(args: string[]): Promise<number> {
  const result = await runSetup(args)
  const json = args.includes('--json')
  process.stdout.write(json ? formatSetupJson(result.plan) : formatSetupReport(result.plan))
  return result.exitCode
}
