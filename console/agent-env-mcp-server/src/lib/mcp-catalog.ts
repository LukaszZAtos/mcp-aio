/**
 * Catalogue of well-known MCP servers as data (MCP-SERVER-CATALOG-1, faza 5 planu
 * `docs/ecc-parity-plan.md`).
 *
 * Registering an external MCP server meant remembering a transport, a command, an argument list
 * and which secret goes into which environment variable — and getting it wrong shows up as a
 * bridge that connects and then fails every call. A catalogue turns that into a preset id plus a
 * secret name, and it keeps the shapes in one place where a test can check them.
 *
 * Rules this file follows:
 *   - data only: no secrets, no tokens, no credentials — `requiredSecrets` names what the operator
 *     must already have in the SecretStore, and the install tool refuses to continue without it;
 *   - only transports the bridge actually supports (`stdio`, `streamable-http`, `sse`);
 *   - `stdio` commands stay inside the allowlist the bridge enforces (`node`, `npx`, `uvx`,
 *     `python3`, `tsx`, `bun`, `deno`), so a preset can never smuggle in another binary.
 */

export type CatalogTransport = 'stdio' | 'streamable-http' | 'sse'

export interface CatalogEntry {
  id: string
  name: string
  /** One sentence: what the server gives the agent. */
  description: string
  category: 'files' | 'vcs' | 'web' | 'data' | 'knowledge' | 'communication' | 'browser' | 'platform'
  transport: CatalogTransport
  /** stdio only: binary from the bridge allowlist. */
  command?: string
  /** stdio only: arguments, written out so the operator can read them before installing. */
  args?: string[]
  /** http/sse only. */
  url?: string
  /** Header name for the secret on http/sse transports (bridge default: Authorization). */
  authHeaderName?: string
  /** Environment variable the bridge injects the secret into for stdio transports. */
  envVarName?: string
  /** SecretStore names that must exist before the preset can be installed. */
  requiredSecrets: string[]
  /** Where the operator can read about the server itself. */
  docsUrl: string
}

/** Every stdio binary the bridge accepts; a preset outside this list would fail anyway. */
export const CATALOG_STDIO_COMMANDS = ['node', 'npx', 'uvx', 'python3', 'tsx', 'bun', 'deno'] as const

export const MCP_SERVER_CATALOG: CatalogEntry[] = [
  {
    id: 'filesystem',
    name: 'Filesystem (reference server)',
    description: 'Read and write files under one directory the operator names, with the reference implementation from the MCP project.',
    category: 'files',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem', '/workspace'],
    requiredSecrets: [],
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
  },
  {
    id: 'git',
    name: 'Git (reference server)',
    description: 'Inspect history, diffs and branches of one repository through the reference Git server.',
    category: 'vcs',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-git', '--repository', '/workspace'],
    requiredSecrets: [],
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
  },
  {
    id: 'fetch',
    name: 'Fetch (reference server)',
    description: 'Fetch one URL and convert it to markdown for the model, without a browser.',
    category: 'web',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-fetch'],
    requiredSecrets: [],
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
  },
  {
    id: 'time',
    name: 'Time (reference server)',
    description: 'Timezone conversion and current time, useful when the host clock is not the answer.',
    category: 'platform',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-time'],
    requiredSecrets: [],
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
  },
  {
    id: 'memory',
    name: 'Memory (knowledge graph)',
    description: 'Entity-relation memory over a local file, for facts that should survive the session.',
    category: 'knowledge',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-memory'],
    requiredSecrets: [],
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
  },
  {
    id: 'sequential-thinking',
    name: 'Sequential thinking',
    description: 'Structured step-by-step reasoning scratchpad exposed as a tool, for long problem decomposition.',
    category: 'knowledge',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-sequential-thinking'],
    requiredSecrets: [],
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
  },
  {
    id: 'github',
    name: 'GitHub',
    description: 'Issues, pull requests, reviews and repository metadata through the official GitHub MCP server.',
    category: 'vcs',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    envVarName: 'GITHUB_PERSONAL_ACCESS_TOKEN',
    requiredSecrets: ['github-token'],
    docsUrl: 'https://github.com/github/github-mcp-server',
  },
  {
    id: 'postgres',
    name: 'PostgreSQL',
    description: 'Read-only SQL against one PostgreSQL database, with the connection string kept in the SecretStore.',
    category: 'data',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-postgres'],
    envVarName: 'DATABASE_URL',
    requiredSecrets: ['postgres-url'],
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
  },
  {
    id: 'sqlite',
    name: 'SQLite',
    description: 'Query and inspect one SQLite file, with a read-only mode available for audits.',
    category: 'data',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-sqlite', '--db-path', '/workspace/data.db'],
    requiredSecrets: [],
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
  },
  {
    id: 'playwright',
    name: 'Playwright',
    description: 'Drive a real browser for screenshots, clicks and form filling, when fetch is not enough.',
    category: 'browser',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@playwright/mcp'],
    requiredSecrets: [],
    docsUrl: 'https://github.com/microsoft/playwright-mcp',
  },
  {
    id: 'context7',
    name: 'Context7 (library docs)',
    description: 'Version-pinned documentation snippets for a library, so answers match the version in use.',
    category: 'knowledge',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@upstash/context7-mcp'],
    envVarName: 'CONTEXT7_API_KEY',
    requiredSecrets: ['context7-api-key'],
    docsUrl: 'https://github.com/upstash/context7',
  },
  {
    id: 'slack',
    name: 'Slack',
    description: 'Read channels and post messages through a bot token, keeping the token in the SecretStore.',
    category: 'communication',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-slack'],
    envVarName: 'SLACK_BOT_TOKEN',
    requiredSecrets: ['slack-bot-token'],
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
  },
]

export interface CatalogMatch {
  entry: CatalogEntry
  /** Set when the preset needs a secret the SecretStore does not have. */
  missingSecrets: string[]
  ready: boolean
}

/** Case-insensitive search over id, name, description and category; empty query returns all. */
export function searchCatalog(query: string, availableSecrets: readonly string[]): CatalogMatch[] {
  const needle = query.trim().toLowerCase()
  const have = new Set(availableSecrets)
  return MCP_SERVER_CATALOG.filter((entry) => {
    if (!needle) return true
    return (
      entry.id.includes(needle) ||
      entry.name.toLowerCase().includes(needle) ||
      entry.description.toLowerCase().includes(needle) ||
      entry.category.includes(needle)
    )
  }).map((entry) => {
    const missingSecrets = entry.requiredSecrets.filter((name) => !have.has(name))
    return { entry, missingSecrets, ready: missingSecrets.length === 0 }
  })
}

export function findCatalogEntry(id: string): CatalogEntry | null {
  const clean = id.trim().toLowerCase()
  return MCP_SERVER_CATALOG.find((entry) => entry.id === clean) ?? null
}

/**
 * Turn a preset into `bridge.add` arguments. The secret name is passed by reference — the bridge
 * reads it from the SecretStore at call time, so a rotated token does not need a reinstall.
 */
export function catalogAddInput(
  entry: CatalogEntry,
  options: { secretName?: string; secretMode?: 'header' | 'env' } = {},
): {
  name: string
  transport: CatalogTransport
  url: string | null
  command: string | null
  args: string[]
  secretName: string | null
  authHeaderName: string
  envVarName: string | null
} {
  const needsSecret = entry.requiredSecrets.length > 0
  const secretName = options.secretName ?? (needsSecret ? entry.requiredSecrets[0]! : null)
  const mode = options.secretMode ?? (entry.envVarName ? 'env' : 'header')
  return {
    name: entry.name,
    transport: entry.transport,
    url: entry.url ?? null,
    command: entry.command ?? null,
    args: entry.args ?? [],
    secretName,
    authHeaderName: entry.authHeaderName ?? 'Authorization',
    envVarName: mode === 'env' ? (entry.envVarName ?? null) : null,
  }
}
