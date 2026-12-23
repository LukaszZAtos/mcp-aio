import type { McpBridgeService, BridgeTransportKind, BridgedServerRecord } from '../store/bridge.js'
import type { SecretStore } from '../store/secrets.js'

export type McpPresetCategory =
  | 'dev'
  | 'db'
  | 'cloud'
  | 'docs'
  | 'comms'
  | 'search'
  | 'browser'
  | 'observability'

export interface McpPresetSecretSpec {
  secretName: string
  envVarName?: string
  authHeaderName?: string
  authPrefix?: string
  description: string
  required: boolean
}

export interface McpServerPreset {
  id: string
  name: string
  category: McpPresetCategory
  description: string
  transport: BridgeTransportKind
  command?: string
  args?: string[]
  url?: string
  tags: string[]
  requiredSecrets: McpPresetSecretSpec[]
  docsUrl: string
}

const SECRET_KEY_RE = /^[A-Za-z0-9._-]{1,80}$/

/**
 * Curated data-only catalog of well-known MCP server presets.
 * Zero hardcoded credentials: every secret reference is a SecretStore placeholder name.
 */
export const MCP_SERVER_PRESETS: readonly McpServerPreset[] = [
  {
    id: 'github',
    name: 'GitHub',
    category: 'dev',
    description: 'Repositories, pull requests, issues, code search and Actions workflows.',
    transport: 'streamable-http',
    url: 'https://api.githubcopilot.com/mcp/',
    tags: ['git', 'vcs', 'pr', 'issues', 'ci'],
    requiredSecrets: [
      {
        secretName: 'GITHUB_TOKEN',
        authHeaderName: 'Authorization',
        authPrefix: 'Bearer ',
        description: 'GitHub Personal Access Token (fine-grained or classic).',
        required: true,
      },
    ],
    docsUrl: 'https://github.com/github/github-mcp-server',
  },
  {
    id: 'gitlab',
    name: 'GitLab',
    category: 'dev',
    description: 'GitLab projects, merge requests, pipelines and issue tracking.',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-gitlab'],
    tags: ['git', 'vcs', 'mr', 'ci'],
    requiredSecrets: [
      {
        secretName: 'GITLAB_TOKEN',
        envVarName: 'GITLAB_PERSONAL_ACCESS_TOKEN',
        description: 'GitLab Personal Access Token with api/read_api scope.',
        required: true,
      },
    ],
    docsUrl: 'https://docs.gitlab.com/',
  },
  {
    id: 'linear',
    name: 'Linear',
    category: 'dev',
    description: 'Linear issues, cycles, projects, teams and comments.',
    transport: 'streamable-http',
    url: 'https://mcp.linear.app/mcp',
    tags: ['issues', 'planning', 'roadmap', 'agile'],
    requiredSecrets: [
      {
        secretName: 'LINEAR_API_KEY',
        authHeaderName: 'Authorization',
        authPrefix: 'Bearer ',
        description: 'Linear API key.',
        required: true,
      },
    ],
    docsUrl: 'https://linear.app/docs/mcp',
  },
  {
    id: 'jira',
    name: 'Jira (Atlassian)',
    category: 'dev',
    description: 'Jira issues, sprints, boards and Confluence pages via Atlassian MCP.',
    transport: 'streamable-http',
    url: 'https://mcp.atlassian.com/v1/sse',
    tags: ['issues', 'atlassian', 'tickets', 'confluence'],
    requiredSecrets: [
      {
        secretName: 'ATLASSIAN_API_TOKEN',
        authHeaderName: 'Authorization',
        authPrefix: 'Bearer ',
        description: 'Atlassian OAuth/API token.',
        required: true,
      },
    ],
    docsUrl: 'https://github.com/atlassian/atlassian-mcp-server',
  },
  {
    id: 'slack',
    name: 'Slack',
    category: 'comms',
    description: 'Channels, messages, thread replies and user lookups.',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-slack'],
    tags: ['chat', 'messaging', 'notifications', 'team'],
    requiredSecrets: [
      {
        secretName: 'SLACK_BOT_TOKEN',
        envVarName: 'SLACK_BOT_TOKEN',
        description: 'Slack bot token (xoxb-...).',
        required: true,
      },
    ],
    docsUrl: 'https://api.slack.com/',
  },
  {
    id: 'notion',
    name: 'Notion',
    category: 'docs',
    description: 'Search, read and update Notion pages and databases.',
    transport: 'streamable-http',
    url: 'https://mcp.notion.com/mcp',
    tags: ['wiki', 'notes', 'knowledge', 'docs'],
    requiredSecrets: [
      {
        secretName: 'NOTION_API_KEY',
        authHeaderName: 'Authorization',
        authPrefix: 'Bearer ',
        description: 'Notion integration token.',
        required: true,
      },
    ],
    docsUrl: 'https://developers.notion.com/',
  },
  {
    id: 'postgres',
    name: 'PostgreSQL',
    category: 'db',
    description: 'Read-only schema inspection and SQL queries against PostgreSQL.',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-postgres'],
    tags: ['sql', 'database', 'postgres', 'schema'],
    requiredSecrets: [
      {
        secretName: 'POSTGRES_URL',
        envVarName: 'POSTGRES_URL',
        description: 'PostgreSQL connection string (prefer read-only role).',
        required: true,
      },
    ],
    docsUrl: 'https://modelcontextprotocol.io/',
  },
  {
    id: 'sqlite',
    name: 'SQLite',
    category: 'db',
    description: 'Local SQLite database inspection and querying.',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-sqlite'],
    tags: ['sql', 'database', 'sqlite', 'local'],
    requiredSecrets: [],
    docsUrl: 'https://modelcontextprotocol.io/',
  },
  {
    id: 'redis',
    name: 'Redis',
    category: 'db',
    description: 'Key inspection, hashes, lists and streams in Redis.',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-redis'],
    tags: ['cache', 'kv', 'redis', 'database'],
    requiredSecrets: [
      {
        secretName: 'REDIS_URL',
        envVarName: 'REDIS_URL',
        description: 'Redis connection URL.',
        required: true,
      },
    ],
    docsUrl: 'https://redis.io/docs/',
  },
  {
    id: 'supabase',
    name: 'Supabase',
    category: 'db',
    description: 'Supabase project management, Postgres schema, logs and edge functions.',
    transport: 'streamable-http',
    url: 'https://mcp.supabase.com/mcp',
    tags: ['postgres', 'baas', 'supabase', 'database'],
    requiredSecrets: [
      {
        secretName: 'SUPABASE_ACCESS_TOKEN',
        authHeaderName: 'Authorization',
        authPrefix: 'Bearer ',
        description: 'Supabase personal access token.',
        required: true,
      },
    ],
    docsUrl: 'https://supabase.com/docs/guides/getting-started/mcp',
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    category: 'cloud',
    description: 'Workers, KV, D1, R2, DNS and zone configuration.',
    transport: 'streamable-http',
    url: 'https://bindings.mcp.cloudflare.com/mcp',
    tags: ['cloud', 'workers', 'dns', 'edge'],
    requiredSecrets: [
      {
        secretName: 'CLOUDFLARE_API_TOKEN',
        authHeaderName: 'Authorization',
        authPrefix: 'Bearer ',
        description: 'Scoped Cloudflare API token.',
        required: true,
      },
    ],
    docsUrl: 'https://developers.cloudflare.com/agents/mcp/',
  },
  {
    id: 'sentry',
    name: 'Sentry',
    category: 'observability',
    description: 'Error tracking, stack traces, release health and issue triage.',
    transport: 'streamable-http',
    url: 'https://mcp.sentry.dev/mcp',
    tags: ['errors', 'monitoring', 'alerts', 'observability'],
    requiredSecrets: [
      {
        secretName: 'SENTRY_AUTH_TOKEN',
        authHeaderName: 'Authorization',
        authPrefix: 'Bearer ',
        description: 'Sentry auth token with project:read and event:read.',
        required: true,
      },
    ],
    docsUrl: 'https://docs.sentry.io/',
  },
  {
    id: 'grafana',
    name: 'Grafana',
    category: 'observability',
    description: 'Dashboards, Prometheus/Loki queries, alerts and incidents.',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-grafana'],
    tags: ['metrics', 'logs', 'prometheus', 'loki', 'observability'],
    requiredSecrets: [
      {
        secretName: 'GRAFANA_API_KEY',
        envVarName: 'GRAFANA_API_KEY',
        description: 'Grafana service account token.',
        required: true,
      },
    ],
    docsUrl: 'https://github.com/grafana/mcp-grafana',
  },
  {
    id: 'context7',
    name: 'Context7',
    category: 'docs',
    description: 'Up-to-date versioned library and framework documentation.',
    transport: 'streamable-http',
    url: 'https://mcp.context7.com/mcp',
    tags: ['docs', 'libraries', 'api-reference'],
    requiredSecrets: [],
    docsUrl: 'https://context7.com/',
  },
  {
    id: 'brave-search',
    name: 'Brave Search',
    category: 'search',
    description: 'Web and local search via the Brave Search API.',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-brave-search'],
    tags: ['web', 'search', 'brave'],
    requiredSecrets: [
      {
        secretName: 'BRAVE_API_KEY',
        envVarName: 'BRAVE_API_KEY',
        description: 'Brave Search API subscription key.',
        required: true,
      },
    ],
    docsUrl: 'https://brave.com/search/api/',
  },
  {
    id: 'exa-search',
    name: 'Exa Search',
    category: 'search',
    description: 'Semantic web search and page content retrieval.',
    transport: 'streamable-http',
    url: 'https://mcp.exa.ai/mcp',
    tags: ['web', 'search', 'semantic'],
    requiredSecrets: [
      {
        secretName: 'EXA_API_KEY',
        authHeaderName: 'Authorization',
        authPrefix: 'Bearer ',
        description: 'Exa API key.',
        required: true,
      },
    ],
    docsUrl: 'https://docs.exa.ai/',
  },
  {
    id: 'playwright',
    name: 'Playwright',
    category: 'browser',
    description: 'Headless browser navigation, DOM snapshots and UI automation.',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@playwright/mcp@latest'],
    tags: ['browser', 'e2e', 'automation', 'ui'],
    requiredSecrets: [],
    docsUrl: 'https://github.com/microsoft/playwright-mcp',
  },
  {
    id: 'filesystem',
    name: 'Filesystem',
    category: 'dev',
    description: 'Scoped local file reading and editing.',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem'],
    tags: ['files', 'local', 'fs'],
    requiredSecrets: [],
    docsUrl: 'https://modelcontextprotocol.io/',
  },
]

export const MCP_CATALOG_CATEGORIES: readonly McpPresetCategory[] = [
  'dev',
  'db',
  'cloud',
  'docs',
  'comms',
  'search',
  'browser',
  'observability',
] as const

export function getMcpPreset(presetId: string): McpServerPreset | null {
  const clean = presetId.trim().toLowerCase()
  return MCP_SERVER_PRESETS.find((p) => p.id === clean) ?? null
}

export function searchMcpCatalog(opts?: {
  query?: string
  category?: string
  transport?: string
  limit?: number
}): { total: number; categories: readonly McpPresetCategory[]; items: McpServerPreset[] } {
  const q = (opts?.query ?? '').trim().toLowerCase()
  const cat = (opts?.category ?? '').trim().toLowerCase()
  const tr = (opts?.transport ?? '').trim().toLowerCase()
  const limit = Math.max(1, Math.min(opts?.limit ?? 50, 100))

  const matched = MCP_SERVER_PRESETS.filter((preset) => {
    if (cat && preset.category !== cat) return false
    if (tr && preset.transport !== tr) return false
    if (q) {
      const hay = `${preset.id} ${preset.name} ${preset.description} ${preset.category} ${preset.tags.join(' ')}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  return {
    total: matched.length,
    categories: MCP_CATALOG_CATEGORIES,
    items: matched.slice(0, limit),
  }
}

export interface PresetSecretStatus {
  ready: boolean
  required: Array<{
    secretName: string
    envVarName?: string
    authHeaderName?: string
    description: string
    required: boolean
    configured: boolean
  }>
  missingSecrets: string[]
}

export async function inspectPresetSecrets(
  preset: McpServerPreset,
  secrets: Pick<SecretStore, 'availability'>,
  secretOverrides?: Record<string, string>,
): Promise<PresetSecretStatus> {
  const mapped = preset.requiredSecrets.map((spec) => {
    const override = secretOverrides?.[spec.secretName]?.trim()
    const resolvedName = override && SECRET_KEY_RE.test(override) ? override : spec.secretName
    return { spec, resolvedName }
  })
  const names = mapped.map((m) => m.resolvedName)
  const avail = names.length > 0 ? await secrets.availability(names) : { configured: new Set<string>(), names: [] }
  const required = mapped.map(({ spec, resolvedName }) => ({
    secretName: resolvedName,
    ...(spec.envVarName ? { envVarName: spec.envVarName } : {}),
    ...(spec.authHeaderName ? { authHeaderName: spec.authHeaderName } : {}),
    description: spec.description,
    required: spec.required,
    configured: avail.configured.has(resolvedName.toLowerCase()),
  }))
  const missingSecrets = required.filter((r) => r.required && !r.configured).map((r) => r.secretName)
  return {
    ready: missingSecrets.length === 0,
    required,
    missingSecrets,
  }
}

export type PrepareOrInstallResult =
  | {
      ok: true
      dryRun: true
      preset: McpServerPreset
      secretStatus: PresetSecretStatus
      bridgeInput: Parameters<McpBridgeService['add']>[0]
    }
  | {
      ok: true
      dryRun: false
      preset: McpServerPreset
      secretStatus: PresetSecretStatus
      server: BridgedServerRecord
    }
  | {
      ok: false
      statusCode: 400 | 404
      error: string
      missingSecrets?: string[]
    }

export async function prepareOrInstallPreset(opts: {
  presetId: string
  name?: string
  urlOverride?: string
  secretOverrides?: Record<string, string>
  dryRun?: boolean
  enabled?: boolean
  secrets: Pick<SecretStore, 'availability'>
  bridge: Pick<McpBridgeService, 'add'>
}): Promise<PrepareOrInstallResult> {
  const preset = getMcpPreset(opts.presetId)
  if (!preset) {
    return {
      ok: false,
      statusCode: 404,
      error: `Unknown MCP catalog preset "${opts.presetId}".`,
    }
  }

  // Validate any secretOverrides key names before checking SecretStore.
  if (opts.secretOverrides) {
    for (const [origKey, newName] of Object.entries(opts.secretOverrides)) {
      if (!SECRET_KEY_RE.test(newName.trim())) {
        return {
          ok: false,
          statusCode: 400,
          error: `Invalid secret name override for "${origKey}".`,
        }
      }
    }
  }

  const secretStatus = await inspectPresetSecrets(preset, opts.secrets, opts.secretOverrides)
  if (!secretStatus.ready) {
    return {
      ok: false,
      statusCode: 400,
      error: `Missing required secret(s) in SecretStore: ${secretStatus.missingSecrets.join(', ')}. Add them via /api/secrets before installing.`,
      missingSecrets: secretStatus.missingSecrets,
    }
  }

  const primarySpec = preset.requiredSecrets[0]
  const primaryResolved = secretStatus.required[0]
  const bridgeInput: Parameters<McpBridgeService['add']>[0] = {
    name: (opts.name?.trim() || preset.name).slice(0, 80),
    transport: preset.transport,
    url: preset.transport === 'stdio' ? null : (opts.urlOverride?.trim() || preset.url || null),
    command: preset.transport === 'stdio' ? (preset.command ?? null) : null,
    args: preset.transport === 'stdio' ? [...(preset.args ?? [])] : [],
    secretName: primaryResolved?.secretName ?? null,
    ...(primarySpec?.authHeaderName ? { authHeaderName: primarySpec.authHeaderName } : {}),
    ...(primarySpec?.authPrefix ? { authPrefix: primarySpec.authPrefix } : {}),
    ...(primarySpec?.envVarName ? { envVarName: primarySpec.envVarName } : {}),
    enabled: opts.enabled ?? false,
  }

  if (opts.dryRun !== false) {
    return {
      ok: true,
      dryRun: true,
      preset,
      secretStatus,
      bridgeInput,
    }
  }

  try {
    const server = await opts.bridge.add(bridgeInput)
    return {
      ok: true,
      dryRun: false,
      preset,
      secretStatus,
      server,
    }
  } catch (error) {
    return {
      ok: false,
      statusCode: 400,
      error: error instanceof Error ? error.message : 'Failed to install MCP preset.',
    }
  }
}
