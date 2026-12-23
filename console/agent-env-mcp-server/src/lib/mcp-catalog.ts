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

export interface McpPresetArgumentSpec {
  /** Name used in the install request `argValues` object. */
  name: string
  /** Optional flag placed before the value (for example "--db-path"); without it the value is positional. */
  flag?: string
  description: string
}

export interface McpServerPreset {
  id: string
  name: string
  category: McpPresetCategory
  description: string
  transport: BridgeTransportKind
  command?: string
  args?: string[]
  /** Values a caller must supply at install time, or the installed server cannot start. */
  requiredArguments?: McpPresetArgumentSpec[]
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
    transport: 'sse',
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
    requiredArguments: [
      { name: 'dbPath', flag: '--db-path', description: 'Path to the SQLite database file.' },
    ],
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
    requiredArguments: [
      { name: 'directory', description: 'Directory the server may read and edit.' },
    ],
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
      missingArguments?: string[]
    }

export type McpPresetAvailability = 'connected' | 'disabled' | 'missing' | 'unknown'

export interface McpConnectedServerRef {
  id?: string
  name: string
  enabled?: boolean
  url?: string | null
  command?: string | null
}

export interface McpPresetRecommendation {
  presetId: string
  name: string
  category: McpPresetCategory
  transport: BridgeTransportKind
  score: number
  matchedTerms: string[]
  availability: McpPresetAvailability
  matchedServerName: string | null
  requiredSecrets: string[]
  missingSecrets: string[]
  installReady: boolean
  docsUrl: string
}

export interface McpCatalogRecommendResult {
  task: string
  inventorySource: 'caller_supplied' | 'bridge_store' | 'not_provided'
  totalCandidates: number
  recommendations: McpPresetRecommendation[]
  missingRecommended: string[]
  hint: string | null
}

// i18n-data: Polish stopwords and preset synonyms are input-matching data, never agent text.
const RECOMMEND_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'have', 'want', 'need', 'use', 'using',
  'can', 'will', 'our', 'your', 'about', 'after', 'before', 'make', 'run', 'check', 'get', 'set',
  'nie', 'dla', 'oraz', 'czy', 'jak', 'jest', 'bez', 'pod', 'nad', 'przez', 'przy', 'lub', 'ale',
  'aby', 'zeby', 'chce', 'potrzebuje', 'uzyj', 'sprawdz', 'zrob', 'uruchom', 'pokaz', 'dodaj',
])

const PRESET_SYNONYMS: Record<string, readonly string[]> = {
  github: ['pr', 'pull', 'pulls', 'issue', 'issues', 'repo', 'repository', 'repozytorium', 'actions', 'workflow', 'commit', 'branch', 'github', 'ci'],
  gitlab: ['mr', 'merge', 'pipeline', 'gitlab', 'repo', 'ci'],
  linear: ['linear', 'ticket', 'cycle', 'roadmap', 'sprint', 'zadanie', 'issue', 'issues'],
  jira: ['jira', 'atlassian', 'confluence', 'ticket', 'sprint', 'backlog', 'board'],
  slack: ['slack', 'chat', 'channel', 'kanal', 'message', 'wiadomosc', 'notify', 'powiadom', 'powiadomienie'],
  notion: ['notion', 'wiki', 'page', 'strona', 'notes', 'notatki', 'knowledge', 'wiedza', 'docs'],
  postgres: ['postgres', 'postgresql', 'psql', 'pg', 'sql', 'baza', 'database', 'query', 'zapytanie', 'tabela', 'table', 'schema', 'schemat'],
  sqlite: ['sqlite', 'sql', 'baza', 'database', 'local', 'lokalna', 'query', 'tabela'],
  redis: ['redis', 'cache', 'kv', 'queue', 'stream', 'ttl', 'session'],
  supabase: ['supabase', 'postgres', 'baas', 'auth', 'storage', 'edge', 'baza', 'database', 'sql'],
  cloudflare: ['cloudflare', 'deploy', 'wdroz', 'dns', 'worker', 'workers', 'pages', 'r2', 'd1', 'kv', 'edge', 'cloud', 'chmura'],
  sentry: ['sentry', 'error', 'errors', 'blad', 'bledy', 'crash', 'exception', 'stack', 'trace', 'alert', 'release'],
  grafana: ['grafana', 'metric', 'metrics', 'metryki', 'prometheus', 'loki', 'log', 'logs', 'logi', 'dashboard', 'alert', 'incident'],
  context7: ['context7', 'docs', 'doc', 'dokumentacj', 'dokumentacja', 'api', 'sdk', 'library', 'bibliotek', 'biblioteka', 'framework', 'reference'],
  'brave-search': ['brave', 'search', 'szukaj', 'wyszukaj', 'web', 'internet', 'google'],
  'exa-search': ['exa', 'search', 'szukaj', 'wyszukaj', 'semantic', 'semantyczne', 'research', 'web'],
  playwright: ['playwright', 'browser', 'przegladark', 'przegladarka', 'e2e', 'screenshot', 'zrzut', 'dom', 'ui', 'click', 'kliknij', 'automation'],
  filesystem: ['filesystem', 'files', 'file', 'plik', 'pliki', 'folder', 'directory', 'katalog', 'local', 'fs'],
}
// i18n-data-end

function foldDiacritics(input: string): string {
  return input
    .toLowerCase()
    .replace(/\u0105/g, 'a')
    .replace(/\u0107/g, 'c')
    .replace(/\u0119/g, 'e')
    .replace(/\u0142/g, 'l')
    .replace(/\u0144/g, 'n')
    .replace(/\u00f3/g, 'o')
    .replace(/\u015b/g, 's')
    .replace(/[\u017a\u017c]/g, 'z')
}

function tokenizeTask(task: string): string[] {
  const folded = foldDiacritics(task)
  const raw = folded.match(/[a-z0-9_-]{2,}/g) ?? []
  const seen = new Set<string>()
  const tokens: string[] = []
  for (const tok of raw) {
    if (RECOMMEND_STOPWORDS.has(tok)) continue
    if (!seen.has(tok)) {
      seen.add(tok)
      tokens.push(tok)
    }
  }
  return tokens
}

function normalizeServerList(
  connectedServers: Array<string | McpConnectedServerRef>,
): McpConnectedServerRef[] {
  return connectedServers
    .map((entry): McpConnectedServerRef | null => {
      if (typeof entry === 'string') {
        const clean = entry.trim()
        return clean ? { name: clean, enabled: true } : null
      }
      const clean = entry.name?.trim()
      if (!clean) return null
      return {
        ...(entry.id ? { id: entry.id } : {}),
        name: clean,
        enabled: entry.enabled !== false,
        url: entry.url ?? null,
        command: entry.command ?? null,
      }
    })
    .filter((item): item is McpConnectedServerRef => item !== null)
}

function matchConnectedServer(
  preset: McpServerPreset,
  servers: McpConnectedServerRef[],
): McpConnectedServerRef | null {
  const presetId = preset.id.toLowerCase()
  const presetName = preset.name.toLowerCase()
  const presetUrlHost = (() => {
    if (!preset.url) return null
    try {
      return new URL(preset.url).hostname.toLowerCase()
    } catch {
      return null
    }
  })()
  const pkgHint = (preset.args ?? []).find((a) => a.includes('mcp') || a.includes('server-'))?.toLowerCase() ?? null

  for (const srv of servers) {
    const srvId = (srv.id ?? '').toLowerCase()
    const srvName = srv.name.toLowerCase()
    const srvTokens = new Set(srvName.match(/[a-z0-9-]+/g) ?? [])
    if (
      srvId === presetId ||
      srvName === presetId ||
      srvName === presetName ||
      srvTokens.has(presetId) ||
      srvName.includes(presetId)
    ) {
      return srv
    }
    if (presetUrlHost && srv.url) {
      try {
        if (new URL(srv.url).hostname.toLowerCase() === presetUrlHost) return srv
      } catch {
        // Ignore malformed caller-supplied URLs.
      }
    }
    if (pkgHint && srv.command && srv.command.toLowerCase().includes(pkgHint)) {
      return srv
    }
  }
  return null
}

/**
 * Deterministic zero-LLM recommender mapping a task description to curated MCP server presets.
 * When `connectedServers` is omitted, availability is explicitly reported as `unknown`.
 */
export async function recommendMcpPresetsForTask(input: {
  task: string
  connectedServers?: Array<string | McpConnectedServerRef>
  inventorySource?: 'caller_supplied' | 'bridge_store' | 'not_provided'
  secrets?: Pick<SecretStore, 'availability'>
  limit?: number
}): Promise<McpCatalogRecommendResult> {
  const task = input.task.trim()
  const limit = Math.max(1, Math.min(input.limit ?? 5, 20))
  const tokens = tokenizeTask(task)
  const foldedTask = foldDiacritics(task)

  const hasInventory = input.connectedServers !== undefined
  const inventorySource: McpCatalogRecommendResult['inventorySource'] =
    input.inventorySource ?? (hasInventory ? 'caller_supplied' : 'not_provided')
  const normalizedServers = hasInventory ? normalizeServerList(input.connectedServers ?? []) : []

  const scored: Array<{ preset: McpServerPreset; score: number; matchedTerms: string[] }> = []
  for (const preset of MCP_SERVER_PRESETS) {
    let score = 0
    const matched = new Set<string>()
    const idLower = preset.id.toLowerCase()
    const nameLower = foldDiacritics(preset.name)
    const tagSet = new Set(preset.tags.map((t) => foldDiacritics(t)))
    const descTokens = new Set(tokenizeTask(preset.description))
    const synonyms = PRESET_SYNONYMS[preset.id] ?? []

    if (foldedTask.includes(idLower) || tokens.includes(idLower)) {
      score += 10
      matched.add(preset.id)
    } else if (foldedTask.includes(nameLower)) {
      score += 9
      matched.add(preset.name.toLowerCase())
    }

    for (const tok of tokens) {
      if (tagSet.has(tok)) {
        score += 4
        matched.add(tok)
      }
      if (synonyms.some((syn) => syn === tok || (syn.length >= 5 && tok.startsWith(syn)))) {
        score += 5
        matched.add(tok)
      } else if (descTokens.has(tok)) {
        score += 2
        matched.add(tok)
      }
    }

    if (score > 0) {
      scored.push({
        preset,
        score,
        matchedTerms: [...matched].slice(0, 8),
      })
    }
  }

  scored.sort((a, b) => b.score - a.score || a.preset.id.localeCompare(b.preset.id))
  const selected = scored.slice(0, limit)

  const recommendations: McpPresetRecommendation[] = []
  for (const entry of selected) {
    let availability: McpPresetAvailability = 'unknown'
    let matchedServerName: string | null = null
    if (hasInventory) {
      const hit = matchConnectedServer(entry.preset, normalizedServers)
      if (hit) {
        matchedServerName = hit.name
        availability = hit.enabled === false ? 'disabled' : 'connected'
      } else {
        availability = 'missing'
      }
    }

    let missingSecrets: string[] = []
    let installReady = entry.preset.requiredSecrets.every((s) => !s.required)
    if (input.secrets) {
      const secretStatus = await inspectPresetSecrets(entry.preset, input.secrets)
      missingSecrets = secretStatus.missingSecrets
      installReady = secretStatus.ready
    }

    recommendations.push({
      presetId: entry.preset.id,
      name: entry.preset.name,
      category: entry.preset.category,
      transport: entry.preset.transport,
      score: entry.score,
      matchedTerms: entry.matchedTerms,
      availability,
      matchedServerName,
      requiredSecrets: entry.preset.requiredSecrets.filter((s) => s.required).map((s) => s.secretName),
      missingSecrets,
      installReady,
      docsUrl: entry.preset.docsUrl,
    })
  }

  const missingRecommended = recommendations
    .filter((r) => r.availability === 'missing' || r.availability === 'disabled')
    .map((r) => r.presetId)

  const hint =
    recommendations.length === 0
      ? 'No curated MCP server preset matched this task. Try naming a service or domain (e.g. github, postgres, playwright, sentry, context7, cloudflare).'
      : !hasInventory
        ? 'Connected-server inventory was not provided; availability is marked unknown. Supply connectedServers or query with an admin token.'
        : null

  return {
    task,
    inventorySource,
    totalCandidates: scored.length,
    recommendations,
    missingRecommended,
    hint,
  }
}

export async function prepareOrInstallPreset(opts: {
  presetId: string
  name?: string
  urlOverride?: string
  secretOverrides?: Record<string, string>
  argValues?: Record<string, string>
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

  // Required arguments: a stdio preset such as SQLite or Filesystem cannot start without them.
  const requiredArgs = preset.requiredArguments ?? []
  const argValues = opts.argValues ?? {}
  const missingArguments: string[] = []
  const resolvedArgValues = new Map<string, string>()
  for (const spec of requiredArgs) {
    const raw = argValues[spec.name]
    const value = typeof raw === 'string' ? raw.trim() : ''
    if (!value) {
      missingArguments.push(spec.name)
      continue
    }
    if (value.length > 500 || /[\u0000-\u001f\u007f]/.test(value)) {
      return {
        ok: false,
        statusCode: 400,
        error: `Invalid value for preset argument "${spec.name}".`,
        missingArguments: missingArguments.length > 0 ? missingArguments : [spec.name],
      }
    }
    resolvedArgValues.set(spec.name, value)
  }
  if (missingArguments.length > 0) {
    const details = requiredArgs
      .filter((spec) => missingArguments.includes(spec.name))
      .map((spec) => `${spec.name}${spec.flag ? ` ${spec.flag}` : ''} (${spec.description})`)
      .join(', ')
    return {
      ok: false,
      statusCode: 400,
      error: `Missing required preset argument(s): ${details}. Pass them in argValues when installing.`,
      missingArguments,
    }
  }
  const extraArgs: string[] = []
  for (const spec of requiredArgs) {
    const value = resolvedArgValues.get(spec.name)!
    if (spec.flag) extraArgs.push(spec.flag)
    extraArgs.push(value)
  }

  const primarySpec = preset.requiredSecrets[0]
  const primaryResolved = secretStatus.required[0]
  const bridgeInput: Parameters<McpBridgeService['add']>[0] = {
    name: (opts.name?.trim() || preset.name).slice(0, 80),
    transport: preset.transport,
    url: preset.transport === 'stdio' ? null : (opts.urlOverride?.trim() || preset.url || null),
    command: preset.transport === 'stdio' ? (preset.command ?? null) : null,
    args: preset.transport === 'stdio' ? [...(preset.args ?? []), ...extraArgs] : [],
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
