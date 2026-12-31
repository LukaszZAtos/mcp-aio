import { join, isAbsolute, resolve } from 'node:path'

function envPath(name: string, fallback: string): string {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  return isAbsolute(raw) ? resolve(raw) : resolve(process.cwd(), raw)
}

function envInt(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

function envFlag(name: string): boolean {
  return /^(1|true|yes|on)$/i.test(process.env[name]?.trim() ?? '')
}

const defaultShell = process.platform === 'win32' ? 'powershell.exe' : 'bash'

const home = envPath('AGENT_ENV_HOME', join(process.cwd(), '.agent-env'))

const defaultShellLabel = process.env.AGENT_ENV_AGENT_LABEL?.trim() || 'local'

/**
 * Every root is absolute and created on boot. Nothing outside these four
 * directories is reachable through the tools.
 */
export const config = {
  name: 'agent-env',
  version: '0.2.0',
  home,
  /** Persistent key/value notes that survive restarts. */
  memoryDir: envPath('AGENT_ENV_MEMORY_DIR', join(home, 'memory')),
  /** One folder per skill, each with a SKILL.md. */
  skillsDir: envPath('AGENT_ENV_SKILLS_DIR', join(home, 'skills')),
  /** Scratch space; the default cwd for sandbox_exec. */
  sandboxDir: envPath('AGENT_ENV_SANDBOX_DIR', join(home, 'sandbox')),
  /** Append-only JSONL trace log written by every session. */
  tracesDir: envPath('AGENT_ENV_TRACES_DIR', join(home, 'traces')),
  /** One JSON handover per session. */
  handoversDir: envPath('AGENT_ENV_HANDOVERS_DIR', join(home, 'handovers')),
  /** One shared task plan, read and written by every agent. */
  tasksFile: envPath('AGENT_ENV_TASKS_FILE', join(home, 'tasks.json')),
  /** Messages between agent labels; only the recipient can read its own. */
  inboxFile: envPath('AGENT_ENV_INBOX_FILE', join(home, 'inbox.json')),
  /** Encrypted secrets; the key file lives beside it, never inside it. */
  secretsFile: envPath('AGENT_ENV_SECRETS_FILE', join(home, 'secrets.json')),
  /** Key material for the secret store; empty means the generated key file. */
  secretKey: process.env.AGENT_ENV_SECRET_KEY?.trim() || '',
  /** Token metadata; secrets are stored only as SHA-256 hashes. */
  tokensFile: envPath('AGENT_ENV_TOKENS_FILE', join(home, 'tokens.json')),
  /** How many trace events are kept in the log. */
  traceRetention: envInt('AGENT_ENV_TRACE_RETENTION', 5000, 100, 100000),
  /** A human label for this machine or agent, written into every trace. */
  agentLabel: defaultShellLabel,
  /** Public base URL used by the setup recipe (`APP_URL` overrides it at read time). */
  deployUrl: (process.env.AGENT_ENV_DEPLOY_URL?.trim() || 'https://your-server.example').replace(/\/+$/, ''),
  /** Dashboard bind address. Loopback by default: it is a local console. */
  uiHost: process.env.AGENT_ENV_UI_HOST?.trim() || '127.0.0.1',
  uiPort: envInt('AGENT_ENV_UI_PORT', 4319, 0, 65_535),
  /** Optional fixed admin token for the dashboard, for CI or containers. */
  uiToken: process.env.AGENT_ENV_UI_TOKEN?.trim() || '',
  /** Docker CLI used to host apps. A command line is allowed: "sudo docker", "podman". */
  dockerBin: process.env.AGENT_ENV_DOCKER?.trim() || 'docker',
  /** Registry of apps this server hosts, and their env files. */
  appsFile: envPath('AGENT_ENV_APPS_FILE', join(home, 'apps.json')),
  appsDir: envPath('AGENT_ENV_APPS_DIR', join(home, 'apps')),
  /** A build or pull may take much longer than a shell command. */
  dockerTimeoutMs: envInt('AGENT_ENV_DOCKER_TIMEOUT_MS', 120_000, 5_000, 900_000),
  /** Cloudflare Pages: the registry of projects deployed from here. */
  pagesFile: envPath('AGENT_ENV_PAGES_FILE', join(home, 'pages.json')),
  /** Cloudflare API base, token and account id for pages_*; neither value is written here. */
  cloudflareApi: (process.env.AGENT_ENV_CLOUDFLARE_API?.trim() || 'https://api.cloudflare.com/client/v4').replace(/\/+$/, ''),
  cloudflareToken: process.env.AGENT_ENV_CLOUDFLARE_TOKEN?.trim() || '',
  cloudflareAccountId: process.env.AGENT_ENV_CLOUDFLARE_ACCOUNT_ID?.trim() || '',
  /** One Cloudflare API call, including an asset upload. */
  pagesTimeoutMs: envInt('AGENT_ENV_PAGES_TIMEOUT_MS', 120_000, 5_000, 600_000),
  /** How many files one pages_deploy will read; Cloudflare accepts 20000. */
  pagesMaxFiles: envInt('AGENT_ENV_PAGES_MAX_FILES', 2_000, 1, 20_000),
  /** Hostname written into the URL of an app published on 0.0.0.0. */
  publicHost: process.env.AGENT_ENV_PUBLIC_HOST?.trim() || 'localhost',
  /** Browser CLI for browser_open/browser_screenshot; empty means auto-detect. */
  browserBin: process.env.AGENT_ENV_BROWSER?.trim() || '',
  /** Screenshots written when a tool call does not name a path. */
  browserDir: envPath('AGENT_ENV_BROWSER_DIR', join(home, 'browser')),
  /** How long a page may take to render and a screenshot to be written. */
  browserTimeoutMs: envInt('AGENT_ENV_BROWSER_TIMEOUT_MS', 30_000, 5_000, 120_000),
  /** Where the source registry and the cached remote catalogs live. */
  sourcesFile: envPath('AGENT_ENV_SOURCES_FILE', join(home, 'sources.json')),
  sourcesCacheDir: envPath('AGENT_ENV_SOURCES_CACHE_DIR', join(home, 'sources')),
  /** GitHub API and raw bases, so a mirror or an enterprise proxy works. */
  githubApi: (process.env.AGENT_ENV_GITHUB_API?.trim() || 'https://api.github.com').replace(/\/+$/, ''),
  githubRaw: (process.env.AGENT_ENV_GITHUB_RAW?.trim() || 'https://raw.githubusercontent.com').replace(/\/+$/, ''),
  /** Optional: raises the GitHub API limit from 60 to 5000 requests an hour. */
  githubToken: process.env.AGENT_ENV_GITHUB_TOKEN?.trim() || '',
  skillsShApi: (process.env.AGENT_ENV_SKILLS_SH_API?.trim() || 'https://skills.sh/api').replace(/\/+$/, ''),
  mcpRegistry: (process.env.AGENT_ENV_MCP_REGISTRY?.trim() || 'https://registry.modelcontextprotocol.io').replace(/\/+$/, ''),
  /** Timeout for one outbound catalog request. git clones get three times this. */
  fetchTimeoutMs: envInt('AGENT_ENV_FETCH_TIMEOUT_MS', 30_000, 2_000, 120_000),
  /** How much of one fetched page web_fetch reads from the socket. */
  webMaxBytes: envInt('AGENT_ENV_WEB_MAX_BYTES', 2_000_000, 10_000, 20_000_000),
  /** AI inference: provider bases, the API version Anthropic expects, timeouts and defaults. */
  openaiBaseUrl: (process.env.AGENT_ENV_OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, ''),
  anthropicBaseUrl: (process.env.AGENT_ENV_ANTHROPIC_BASE_URL?.trim() || 'https://api.anthropic.com/v1').replace(/\/+$/, ''),
  googleBaseUrl: (process.env.AGENT_ENV_GOOGLE_BASE_URL?.trim() || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, ''),
  ollamaBaseUrl: (process.env.AGENT_ENV_OLLAMA_BASE_URL?.trim() || 'http://127.0.0.1:11434').replace(/\/+$/, ''),
  anthropicVersion: process.env.AGENT_ENV_ANTHROPIC_VERSION?.trim() || '2023-06-01',
  aiTimeoutMs: envInt('AGENT_ENV_AI_TIMEOUT_MS', 120_000, 5_000, 600_000),
  aiMaxTokens: envInt('AGENT_ENV_AI_MAX_TOKENS', 2_048, 1, 100_000),
  /** Provider used when a call does not name one; empty means it must be named. */
  aiDefaultProvider: process.env.AGENT_ENV_AI_PROVIDER?.trim() || '',
  /** Embeddings models are never guessed: per provider, with one global fallback. */
  aiEmbeddingsModel: process.env.AGENT_ENV_AI_EMBEDDINGS_MODEL?.trim() || '',
  openaiEmbeddingsModel: process.env.AGENT_ENV_OPENAI_EMBEDDINGS_MODEL?.trim() || '',
  googleEmbeddingsModel: process.env.AGENT_ENV_GOOGLE_EMBEDDINGS_MODEL?.trim() || '',
  ollamaEmbeddingsModel: process.env.AGENT_ENV_OLLAMA_EMBEDDINGS_MODEL?.trim() || '',
  compatibleEmbeddingsModel: process.env.AGENT_ENV_OPENAI_COMPATIBLE_EMBEDDINGS_MODEL?.trim() || '',
  /** How many skills one source may list, and how many extra files one skill may bring. */
  sourceMaxSkills: envInt('AGENT_ENV_SOURCE_MAX_SKILLS', 200, 1, 2_000),
  sourceMaxFiles: envInt('AGENT_ENV_SOURCE_MAX_FILES', 20, 0, 200),
  /** Tools that must be present for env_check/--check to report ok. See AGENT_ENV_REQUIRED_TOOLS. */
  requiredTools: (process.env.AGENT_ENV_REQUIRED_TOOLS?.trim() || 'node')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean),
  /**
   * Groups exposed over MCP; empty means every group. Every tool definition is
   * context the model pays for on each turn, so a session that only needs
   * memory, files and git can say so. See AGENT_ENV_TOOL_GROUPS.
   */
  toolGroups: (process.env.AGENT_ENV_TOOL_GROUPS?.trim() || '')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name !== '' && name !== 'all'),
  /** The project the agent works on; default is the server's working directory. */
  workspaceDir: envPath('AGENT_ENV_WORKSPACE_DIR', process.cwd()),
  shell: process.env.AGENT_ENV_SHELL?.trim() || defaultShell,
  commandTimeoutMs: envInt('AGENT_ENV_COMMAND_TIMEOUT_MS', 30_000, 1_000, 300_000),
  maxTimeoutMs: 300_000,
  maxOutputChars: envInt('AGENT_ENV_MAX_OUTPUT_CHARS', 20_000, 2_000, 200_000),
  /** How many long-running processes proc_start may keep alive at once. */
  maxProcesses: envInt('AGENT_ENV_MAX_PROCESSES', 8, 1, 64),
  /** Characters of stdout+stderr kept per process; older output is dropped. */
  processLogChars: envInt('AGENT_ENV_PROCESS_LOG_CHARS', 200_000, 10_000, 5_000_000),
  allowUnsafeCommands: envFlag('AGENT_ENV_ALLOW_UNSAFE_COMMANDS'),
} as const

export type Config = typeof config
