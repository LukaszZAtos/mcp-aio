/**
 * R212 Agent panel data helpers and host configuration snippets.
 *
 * Every parser reads an existing console route and keeps only safe display
 * fields. Raw tokens, secrets, digests and request details never enter the view
 * model. Host templates match the guides in `console/docs/hosts/` and contain
 * no token value: OAuth is the default and the fallback uses an environment
 * variable reference only.
 */

export type AgentBudgetPeriod = 'day' | 'week' | 'month'
export type AgentBudgetMode = 'report' | 'enforce'
export type AgentBudgetState = 'ok' | 'warning' | 'stop'

export interface AgentToken {
  id: string
  label: string
  role: string
  scopes: string[]
  mcpProfile: string | null
  mcpAllowedGroups: string[]
  defaultSessionId: string | null
  prefix: string
  createdAt: string | null
  expiresAt: string | null
  lastUsedAt: string | null
  uses: number
  revokedAt: string | null
  expired: boolean
  active: boolean
}

export interface AgentAccess {
  tokens: AgentToken[]
  scopes: string[]
  profiles: Array<{ id: string; name: string }>
  mcpHttpBaseUrl: string
}

export interface AgentBudgetConfig {
  period: AgentBudgetPeriod
  limitTokens: number | null
  limitUsd: number | null
  warningPct: number | null
  mode: AgentBudgetMode
}

export interface AgentBudgetSnapshot {
  period: AgentBudgetPeriod
  mode: AgentBudgetMode
  state: AgentBudgetState
  warningPct: number | null
  usedTokens: number | null
  limitTokens: number | null
  remainingTokens: number | null
  usedTokensPct: number | null
  usedUsd: number | null
  limitUsd: number | null
  remainingUsd: number | null
  usedUsdPct: number | null
  usedPct: number | null
  calls: number | null
  windowStart: string | null
  windowEnd: string | null
  resetsAt: string | null
  exceeded: boolean | null
  exceededBy: 'tokens' | 'usd' | null
  blocked: boolean | null
}

export interface AgentBudgetForecast {
  basis: 'linear_window'
  elapsedPct: number | null
  projectedTokens: number | null
  projectedUsd: number | null
  projectedTokensPct: number | null
  projectedUsdPct: number | null
  projectedPct: number | null
  willExceed: boolean | null
  willExceedBy: 'tokens' | 'usd' | null
  state: AgentBudgetState | null
}

export interface AgentBudgetRow {
  tokenId: string
  label: string | null
  role: string | null
  active: boolean | null
  configured: boolean
  budget: AgentBudgetConfig | null
  snapshot: AgentBudgetSnapshot | null
  forecast: AgentBudgetForecast | null
}

export interface AgentBudgets {
  defaultMode: AgentBudgetMode | null
  defaultWarningPct: number | null
  items: AgentBudgetRow[]
}

export interface AgentCostRow {
  key: string
  tokenId: string | null
  label: string | null
  unattributed: boolean
  calls: number | null
  tokens: number | null
  resultTokens: number | null
  sessions: number | null
  sharePct: number | null
}

export type AgentApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired' | 'consumed'

export interface AgentApproval {
  id: string
  tool: string
  action: string | null
  status: AgentApprovalStatus
  tokenId: string | null
  createdAt: string | null
  expiresAt: string | null
}

export interface AgentApprovals {
  enabled: boolean
  items: AgentApproval[]
}

export interface AgentMcpSession {
  sessionId: string
  agent: string
  tokenId: string | null
  tokenLabel: string
  profileId: string
  clampedByToken: boolean
  requestCount: number
  toolCallCount: number
  errorCount: number
  approvalWaitCount: number
  lastMethod: string | null
  lastTool: string | null
  firstSeenAt: string | null
  lastSeenAt: string | null
}

export interface AgentTask {
  taskId: string
  tool: string
  status: string
  createdAt: string | null
  lastUpdatedAt: string | null
  finishedAt: string | null
  progress: number | null
  profile: string | null
}

export interface AgentTraceError {
  id: string
  ts: string | null
  tool: string | null
  code: string
  message: string
  tokenId: string | null
  sessionId: string | null
}

export interface AgentEventSubscription {
  id: string
  name: string
  status: 'active' | 'expired'
  expiresAt: string | null
}

export interface AgentEventDelivery {
  id: string
  eventName: string
  outcome: string
  timestamp: string | null
  httpStatus: number | null
}

export interface AgentEvents {
  enabled: boolean
  subscriptions: AgentEventSubscription[]
  deliveries: AgentEventDelivery[]
  summary: { attempts: number; delivered: number; failed: number }
}

export interface HostConfigSpec {
  id: string
  name: string
  docPath: string
  configPath: string
  build: (endpoint: string) => string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function intOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : []
}

function periodOrNull(value: unknown): AgentBudgetPeriod | null {
  return value === 'day' || value === 'week' || value === 'month' ? value : null
}

function modeOrNull(value: unknown): AgentBudgetMode | null {
  return value === 'report' || value === 'enforce' ? value : null
}

function stateOrNull(value: unknown): AgentBudgetState | null {
  return value === 'ok' || value === 'warning' || value === 'stop' ? value : null
}

function approvalStatus(value: unknown): AgentApprovalStatus | null {
  return value === 'pending' || value === 'approved' || value === 'rejected' || value === 'expired' || value === 'consumed'
    ? value
    : null
}

function safeText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

export function parseAgentAccess(raw: unknown): AgentAccess {
  const root = isRecord(raw) ? raw : {}
  const tokens: AgentToken[] = []
  if (Array.isArray(root.tokens)) {
    for (const candidate of root.tokens) {
      if (!isRecord(candidate)) continue
      const id = strOrNull(candidate.id)
      const label = strOrNull(candidate.label)
      if (!id || !label) continue
      tokens.push({
        id,
        label,
        role: strOrNull(candidate.role) ?? 'agent',
        scopes: stringList(candidate.scopes),
        mcpProfile: strOrNull(candidate.mcpProfile),
        mcpAllowedGroups: stringList(candidate.mcpAllowedGroups),
        defaultSessionId: strOrNull(candidate.defaultSessionId),
        prefix: strOrNull(candidate.prefix) ?? '',
        createdAt: strOrNull(candidate.createdAt),
        expiresAt: strOrNull(candidate.expiresAt),
        lastUsedAt: strOrNull(candidate.lastUsedAt),
        uses: intOrZero(candidate.uses),
        revokedAt: strOrNull(candidate.revokedAt),
        expired: candidate.expired === true,
        active: candidate.active !== false && !candidate.revokedAt && candidate.expired !== true,
      })
    }
  }
  const profiles: Array<{ id: string; name: string }> = []
  if (Array.isArray(root.mcpProfiles)) {
    for (const candidate of root.mcpProfiles) {
      if (!isRecord(candidate)) continue
      const id = strOrNull(candidate.id)
      const name = strOrNull(candidate.name)
      if (id && name) profiles.push({ id, name })
    }
  }
  return {
    tokens,
    scopes: stringList(root.scopes),
    profiles,
    mcpHttpBaseUrl: strOrNull(root.mcpHttpBaseUrl) ?? '',
  }
}

function parseBudgetConfig(value: unknown): AgentBudgetConfig | null {
  if (!isRecord(value)) return null
  const period = periodOrNull(value.period)
  if (!period) return null
  return {
    period,
    limitTokens: numOrNull(value.limitTokens),
    limitUsd: numOrNull(value.limitUsd),
    warningPct: numOrNull(value.warningPct),
    mode: modeOrNull(value.mode) ?? 'report',
  }
}

function parseBudgetSnapshot(value: unknown): AgentBudgetSnapshot | null {
  if (!isRecord(value)) return null
  const period = periodOrNull(value.period)
  const state = stateOrNull(value.state)
  if (!period || !state) return null
  return {
    period,
    mode: modeOrNull(value.mode) ?? 'report',
    state,
    warningPct: numOrNull(value.warningPct),
    usedTokens: numOrNull(value.usedTokens),
    limitTokens: numOrNull(value.limitTokens),
    remainingTokens: numOrNull(value.remainingTokens),
    usedTokensPct: numOrNull(value.usedTokensPct),
    usedUsd: numOrNull(value.usedUsd),
    limitUsd: numOrNull(value.limitUsd),
    remainingUsd: numOrNull(value.remainingUsd),
    usedUsdPct: numOrNull(value.usedUsdPct),
    usedPct: numOrNull(value.usedPct),
    calls: numOrNull(value.calls),
    windowStart: strOrNull(value.windowStart),
    windowEnd: strOrNull(value.windowEnd),
    resetsAt: strOrNull(value.resetsAt),
    exceeded: typeof value.exceeded === 'boolean' ? value.exceeded : null,
    exceededBy: value.exceededBy === 'tokens' || value.exceededBy === 'usd' ? value.exceededBy : null,
    blocked: typeof value.blocked === 'boolean' ? value.blocked : null,
  }
}

function parseBudgetForecast(value: unknown): AgentBudgetForecast | null {
  if (!isRecord(value)) return null
  return {
    basis: 'linear_window',
    elapsedPct: numOrNull(value.elapsedPct),
    projectedTokens: numOrNull(value.projectedTokens),
    projectedUsd: numOrNull(value.projectedUsd),
    projectedTokensPct: numOrNull(value.projectedTokensPct),
    projectedUsdPct: numOrNull(value.projectedUsdPct),
    projectedPct: numOrNull(value.projectedPct),
    willExceed: typeof value.willExceed === 'boolean' ? value.willExceed : null,
    willExceedBy: value.willExceedBy === 'tokens' || value.willExceedBy === 'usd' ? value.willExceedBy : null,
    state: stateOrNull(value.state),
  }
}

export function parseAgentBudgets(raw: unknown): AgentBudgets {
  const root = isRecord(raw) ? raw : {}
  const items: AgentBudgetRow[] = []
  if (Array.isArray(root.items)) {
    for (const candidate of root.items) {
      if (!isRecord(candidate)) continue
      const tokenId = strOrNull(candidate.tokenId)
      if (!tokenId) continue
      const budget = parseBudgetConfig(candidate.budget)
      items.push({
        tokenId,
        label: strOrNull(candidate.label),
        role: strOrNull(candidate.role),
        active: typeof candidate.active === 'boolean' ? candidate.active : null,
        configured: candidate.configured === true || budget !== null,
        budget,
        snapshot: parseBudgetSnapshot(candidate.snapshot),
        forecast: parseBudgetForecast(candidate.forecast),
      })
    }
  }
  return {
    defaultMode: modeOrNull(root.defaultMode),
    defaultWarningPct: numOrNull(root.defaultWarningPct),
    items,
  }
}

export function parseCostRows(raw: unknown): AgentCostRow[] {
  const root = isRecord(raw) ? raw : {}
  const report = isRecord(root.report) ? root.report : null
  if (!report || !Array.isArray(report.byToken)) return []
  const rows: AgentCostRow[] = []
  for (const candidate of report.byToken) {
    if (!isRecord(candidate)) continue
    const tokenId = strOrNull(candidate.tokenId)
    const key = strOrNull(candidate.key) ?? tokenId ?? 'unattributed'
    rows.push({
      key,
      tokenId,
      label: strOrNull(candidate.label),
      unattributed: candidate.unattributed === true || key === 'unattributed',
      calls: numOrNull(candidate.calls),
      tokens: numOrNull(candidate.tokens),
      resultTokens: numOrNull(candidate.resultTokens),
      sessions: numOrNull(candidate.sessions),
      sharePct: numOrNull(candidate.sharePct),
    })
  }
  return rows
}

export function parseApprovals(raw: unknown): AgentApprovals {
  const root = isRecord(raw) ? raw : {}
  const items: AgentApproval[] = []
  if (Array.isArray(root.approvals)) {
    for (const candidate of root.approvals) {
      if (!isRecord(candidate)) continue
      const id = strOrNull(candidate.id)
      const tool = strOrNull(candidate.tool)
      const status = approvalStatus(candidate.status)
      if (!id || !tool || !status) continue
      items.push({
        id,
        tool,
        action: strOrNull(candidate.action),
        status,
        tokenId: strOrNull(candidate.tokenId),
        createdAt: strOrNull(candidate.createdAt),
        expiresAt: strOrNull(candidate.expiresAt),
      })
    }
  }
  return { enabled: root.enabled !== false, items }
}

export function parseMcpSessions(raw: unknown): AgentMcpSession[] {
  const root = isRecord(raw) ? raw : {}
  if (!Array.isArray(root.sessions)) return []
  const out: AgentMcpSession[] = []
  for (const candidate of root.sessions) {
    if (!isRecord(candidate)) continue
    const sessionId = strOrNull(candidate.sessionId)
    if (!sessionId) continue
    out.push({
      sessionId,
      agent: strOrNull(candidate.agent) ?? '',
      tokenId: strOrNull(candidate.tokenId),
      tokenLabel: strOrNull(candidate.tokenLabel) ?? '',
      profileId: strOrNull(candidate.profileId) ?? '',
      clampedByToken: candidate.clampedByToken === true,
      requestCount: intOrZero(candidate.requestCount),
      toolCallCount: intOrZero(candidate.toolCallCount),
      errorCount: intOrZero(candidate.errorCount),
      approvalWaitCount: intOrZero(candidate.approvalWaitCount),
      lastMethod: strOrNull(candidate.lastMethod),
      lastTool: strOrNull(candidate.lastTool),
      firstSeenAt: strOrNull(candidate.firstSeenAt),
      lastSeenAt: strOrNull(candidate.lastSeenAt),
    })
  }
  return out
}

export function parseActiveTasks(raw: unknown): AgentTask[] {
  const root = isRecord(raw) ? raw : {}
  if (!Array.isArray(root.taskJobs)) return []
  const out: AgentTask[] = []
  for (const candidate of root.taskJobs) {
    if (!isRecord(candidate)) continue
    const taskId = strOrNull(candidate.taskId)
    const tool = strOrNull(candidate.tool)
    const status = strOrNull(candidate.status)
    if (!taskId || !tool || !status) continue
    if (status !== 'working' && status !== 'input_required') continue
    out.push({
      taskId,
      tool,
      status,
      createdAt: strOrNull(candidate.createdAt),
      lastUpdatedAt: strOrNull(candidate.lastUpdatedAt),
      finishedAt: strOrNull(candidate.finishedAt),
      progress: numOrNull(candidate.progress),
      profile: strOrNull(candidate.profile),
    })
  }
  return out
}

function errorCodeFrom(raw: Record<string, unknown>, message: string): string {
  const meta = isRecord(raw.meta) ? raw.meta : null
  for (const value of [raw.code, raw.errorCode, meta?.code, meta?.errorCode]) {
    if (typeof value === 'string' && /^[A-Z][A-Z0-9_]{2,}$/.test(value.trim())) return value.trim()
  }
  const prefix = /^\s*([A-Z][A-Z0-9_]{2,})\b/.exec(message)
  if (prefix) return prefix[1]!
  const anywhere = /\b([A-Z][A-Z0-9_]{3,})\b/.exec(message)
  return anywhere ? anywhere[1]! : 'TRACE_ERROR'
}

export function parseTraceErrors(raw: unknown): AgentTraceError[] {
  const root = isRecord(raw) ? raw : {}
  if (!Array.isArray(root.events)) return []
  const out: AgentTraceError[] = []
  for (const candidate of root.events) {
    if (!isRecord(candidate)) continue
    if (candidate.status !== 'error') continue
    const id = strOrNull(candidate.id)
    if (!id) continue
    const message = safeText(candidate.error ?? candidate.message ?? '', 320)
    out.push({
      id,
      ts: strOrNull(candidate.ts),
      tool: strOrNull(candidate.tool),
      code: errorCodeFrom(candidate, message),
      message: message || '—',
      tokenId: strOrNull(candidate.tokenId),
      sessionId: strOrNull(candidate.sessionId),
    })
  }
  return out
}

export function parseEvents(rawSubscriptions: unknown, rawDeliveries: unknown): AgentEvents {
  const subsRoot = isRecord(rawSubscriptions) ? rawSubscriptions : {}
  const delRoot = isRecord(rawDeliveries) ? rawDeliveries : {}
  const subscriptions: AgentEventSubscription[] = []
  if (Array.isArray(subsRoot.subscriptions)) {
    for (const candidate of subsRoot.subscriptions) {
      if (!isRecord(candidate)) continue
      const id = strOrNull(candidate.id)
      const name = strOrNull(candidate.name)
      if (!id || !name) continue
      subscriptions.push({
        id,
        name,
        status: candidate.status === 'expired' ? 'expired' : 'active',
        expiresAt: strOrNull(candidate.expiresAt),
      })
    }
  }
  const deliveries: AgentEventDelivery[] = []
  if (Array.isArray(delRoot.deliveries)) {
    for (const candidate of delRoot.deliveries) {
      if (!isRecord(candidate)) continue
      const id = strOrNull(candidate.id)
      if (!id) continue
      deliveries.push({
        id,
        eventName: strOrNull(candidate.eventName) ?? '',
        outcome: strOrNull(candidate.outcome) ?? '',
        timestamp: strOrNull(candidate.timestamp),
        httpStatus: numOrNull(candidate.httpStatus),
      })
    }
  }
  const summaryRaw = isRecord(delRoot.summary) ? delRoot.summary : {}
  return {
    enabled: subsRoot.enabled !== false && delRoot.enabled !== false,
    subscriptions,
    deliveries,
    summary: {
      attempts: intOrZero(summaryRaw.attempts),
      delivered: intOrZero(summaryRaw.delivered),
      failed: intOrZero(summaryRaw.failed),
    },
  }
}

export function buildMcpEndpoint(baseUrl: string, profile: string): string {
  const base = (baseUrl || '').trim().replace(/\/+$/, '')
  const url = base || '/mcp'
  const safeProfile = /^[a-z][a-z0-9-]*$/.test(profile) ? profile : 'gateway'
  const separator = url.includes('?') ? '&' : '?'
  return `${url}${separator}profile=${encodeURIComponent(safeProfile)}`
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

export const HOST_CONFIGS: HostConfigSpec[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    docPath: 'console/docs/hosts/claude-code.md',
    configPath: '.mcp.json',
    build: (endpoint) =>
      json({
        mcpServers: {
          'mcp-aio': {
            type: 'http',
            url: endpoint,
          },
        },
      }),
  },
  {
    id: 'codex',
    name: 'Codex',
    docPath: 'console/docs/hosts/codex.md',
    configPath: '~/.codex/config.toml',
    build: (endpoint) => `[mcp_servers.mcp-aio]\nurl = ${JSON.stringify(endpoint)}\n`,
  },
  {
    id: 'cursor',
    name: 'Cursor',
    docPath: 'console/docs/hosts/cursor.md',
    configPath: '.cursor/mcp.json',
    build: (endpoint) => json({ mcpServers: { 'mcp-aio': { url: endpoint } } }),
  },
  {
    id: 'vscode',
    name: 'VS Code',
    docPath: 'console/docs/hosts/vscode.md',
    configPath: '.vscode/mcp.json',
    build: (endpoint) => json({ servers: { 'mcp-aio': { type: 'http', url: endpoint } } }),
  },
  {
    id: 'windsurf',
    name: 'Devin Desktop',
    docPath: 'console/docs/hosts/windsurf.md',
    configPath: '~/.config/devin/mcp_config.json or .devin/mcp_config.json',
    build: (endpoint) => json({ mcpServers: { 'mcp-aio': { serverUrl: endpoint } } }),
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    docPath: 'console/docs/hosts/gemini-cli.md',
    configPath: '.gemini/settings.json',
    build: (endpoint) => json({ mcpServers: { 'mcp-aio': { httpUrl: endpoint } } }),
  },
  {
    id: 'copilot-cli',
    name: 'GitHub Copilot CLI',
    docPath: 'console/docs/hosts/copilot-cli.md',
    configPath: '~/.copilot/mcp-config.json',
    build: (endpoint) =>
      json({
        mcpServers: {
          'mcp-aio': {
            type: 'http',
            url: endpoint,
            tools: ['*'],
          },
        },
      }),
  },
  {
    id: 'goose',
    name: 'Goose',
    docPath: 'console/docs/hosts/goose.md',
    configPath: '~/.config/goose/config.yaml',
    build: (endpoint) =>
      `extensions:\n  mcp-aio:\n    type: streamable_http\n    uri: ${JSON.stringify(endpoint)}\n    enabled: true\n    timeout: 300\n`,
  },
  {
    id: 'inspector',
    name: 'MCP Inspector',
    docPath: 'console/docs/hosts/inspector.md',
    configPath: 'CLI (no persistent config)',
    build: (endpoint) =>
      `npx @modelcontextprotocol/inspector --cli --transport http \\\n  --server-url ${JSON.stringify(endpoint)} --method tools/list\n`,
  },
  {
    id: 'claude-desktop',
    name: 'Claude Desktop',
    docPath: 'console/docs/hosts/claude-desktop.md',
    configPath: 'claude_desktop_config.json',
    build: (endpoint) =>
      json({
        mcpServers: {
          'mcp-aio': {
            type: 'http',
            url: endpoint,
          },
        },
      }),
  },
  {
    id: 'zed',
    name: 'Zed',
    docPath: 'console/docs/hosts/zed.md',
    configPath: '~/.config/zed/settings.json',
    build: (endpoint) => json({ context_servers: { 'mcp-aio': { url: endpoint } } }),
  },
  {
    id: 'continue',
    name: 'Continue',
    docPath: 'console/docs/hosts/continue.md',
    configPath: '~/.continue/config.json',
    build: (endpoint) =>
      json({
        mcpServers: {
          'mcp-aio': {
            type: 'http',
            url: endpoint,
          },
        },
      }),
  },
  {
    id: 'hermes',
    name: 'Hermes Agent',
    docPath: 'console/docs/hosts/hermes.md',
    configPath: '~/.hermes/config.yaml',
    build: (endpoint) =>
      `mcp_servers:\n  mcp-aio:\n    url: ${JSON.stringify(endpoint)}\n    auth: oauth\n`,
  },
  {
    id: 'kiro',
    name: 'Kiro',
    docPath: 'console/docs/hosts/kiro.md',
    configPath: '~/.kiro/settings/mcp.json',
    build: (endpoint) => json({ mcpServers: { 'mcp-aio': { url: endpoint } } }),
  },
  {
    id: 'openclaw',
    name: 'OpenClaw',
    docPath: 'console/docs/hosts/openclaw.md',
    configPath: 'mcp.servers (no verified config file path; merge in the host app)',
    build: (endpoint) => json({ mcp: { servers: { 'mcp-aio': { url: endpoint } } } }),
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    docPath: 'console/docs/hosts/opencode.md',
    configPath: 'opencode.jsonc',
    build: (endpoint) => json({ mcp: { servers: { 'mcp-aio': { type: 'remote', url: endpoint } } } }),
  },
  {
    id: 'antigravity',
    name: 'Google Antigravity',
    docPath: 'console/docs/hosts/antigravity.md',
    configPath: '~/.gemini/config/mcp_config.json (shared App/IDE/CLI)',
    build: (endpoint) => json({ mcpServers: { 'mcp-aio': { serverUrl: endpoint } } }),
  },
  {
    id: 'grok-build',
    name: 'Grok Build',
    docPath: 'console/docs/hosts/grok-build.md',
    configPath: '~/.grok/config.toml or .grok/config.toml',
    build: (endpoint) => `[mcp_servers.mcp-aio]\nurl = ${JSON.stringify(endpoint)}\n`,
  },
  {
    id: 'postman',
    name: 'Postman',
    docPath: 'console/docs/hosts/postman.md',
    configPath: 'Postman app UI / Postman CLI (no config file)',
    build: (endpoint) => `Postman has no MCP config file. Add a remote MCP server in the app or CLI.\nURL: ${endpoint}\n`,
  },
  {
    id: 'microsoft-365-copilot',
    name: 'Microsoft 365 Copilot',
    docPath: 'console/docs/hosts/microsoft-365-copilot.md',
    configPath: 'Copilot Studio portal or agent/plugin manifest',
    build: (endpoint) => `Microsoft 365 Copilot has no mcpServers file. Configure the server in the Copilot Studio portal or an agent manifest.\nURL: ${endpoint}\n`,
  },
]

export function hostConfigById(id: string): HostConfigSpec | null {
  return HOST_CONFIGS.find((host) => host.id === id) ?? null
}
