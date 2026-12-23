// Roadmap P8: one place for the three things the 2026-07-28 tool rules ask
// for that a handler never sees — a legal name, a human title, the icons, and
// the `x-mcp-header` routing hint inside an `inputSchema`.
//
// Nothing here changes what a tool does. The names are checked, not rewritten:
// a temporary `AGENT_ENV_TOOL_ALIASES` map lets a future rename keep the old
// name working through `tools/call` with a warning in the log.

import type { McpServer } from '@modelcontextprotocol/server'

/** `1*128` of `A-Z a-z 0-9 _ - .`, case-sensitive, unique (spec 2026-07-28). */
export const TOOL_NAME_PATTERN = /^[A-Za-z0-9_.-]{1,128}$/
export const TOOL_NAME_MAX_LENGTH = 128

/** One icon as the specification defines it. */
export interface ToolIcon {
  src: string
  mimeType?: string
  sizes?: string[]
  theme?: 'light' | 'dark'
}

export const ICON_SIZES = ['48x48', '96x96'] as const

/**
 * The asset host. The tool listing is read by a client that may speak stdio,
 * so the `src` is always an absolute URL; `PUBLIC_BASE_URL` points it at the
 * deployment that serves `console/public/icons`.
 */
export function iconBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.PUBLIC_BASE_URL?.trim() || env.AGENT_ENV_PUBLIC_BASE_URL?.trim() || 'https://mcp-aio.freebuff.site'
  return raw.replace(/\/+$/, '')
}

/**
 * Twelve glyphs cover the tool groups. One picture per group would be 47 files
 * for a list a person scans in seconds; twelve stay recognisable and under the
 * 60 KB budget.
 */
export const GROUP_ICONS: Record<string, string> = {
  environment: 'system',
  apps: 'system',
  browser: 'system',
  prompts: 'system',
  handovers: 'system',
  gateway: 'system',
  mcp_apps: 'system',
  files: 'code',
  workspace: 'code',
  artifacts: 'code',
  memory: 'data',
  graph: 'data',
  rag: 'data',
  sqlite: 'data',
  git: 'git',
  pr: 'git',
  deploy: 'net',
  sandbox: 'shell',
  processes: 'shell',
  test: 'shell',
  web: 'net',
  http: 'net',
  cloudflare: 'net',
  sources: 'net',
  agents: 'agent',
  feedback: 'agent',
  agent_self: 'agent',
  orchestrator: 'agent',
  collaborations: 'agent',
  tasks: 'plan',
  goals: 'plan',
  workflows: 'plan',
  dojo_scheduler: 'plan',
  automations: 'plan',
  traces: 'observe',
  audit: 'observe',
  product: 'observe',
  evaluation: 'observe',
  trajectory: 'observe',
  outcomes: 'observe',
  reflections: 'observe',
  secrets: 'secure',
  tokens: 'secure',
  governance: 'secure',
  skills: 'craft',
  evolution: 'craft',
  promotion: 'craft',
  optimization_journal: 'craft',
  budget: 'craft',
  routing: 'craft',
  optimization_advice: 'craft',
  instincts: 'craft',
  mcp_bridge: 'connect',
  inference: 'connect',
  discovery: 'connect',
}

/** The two marks a client shows for the server itself, one per theme. */
export function serverIcons(env: NodeJS.ProcessEnv = process.env): ToolIcon[] {
  const base = iconBaseUrl(env)
  const icons: ToolIcon[] = []
  for (const theme of ['light', 'dark'] as const) {
    icons.push({ src: `${base}/icons/server-${theme}-48.png`, mimeType: 'image/png', sizes: ['48x48'], theme })
    icons.push({ src: `${base}/icons/server-${theme}-96.png`, mimeType: 'image/png', sizes: ['96x96'], theme })
    icons.push({ src: `${base}/icons/server-${theme}.svg`, mimeType: 'image/svg+xml', sizes: ['any'], theme })
  }
  return icons
}

/** The icons of one group: PNG at both admitted sizes, plus the vector. */
export function groupIcons(group: string, env: NodeJS.ProcessEnv = process.env): ToolIcon[] {
  const slug = GROUP_ICONS[group] ?? GROUP_ICONS.system!
  const base = iconBaseUrl(env)
  return [
    { src: `${base}/icons/group-${slug}-48.png`, mimeType: 'image/png', sizes: ['48x48'] },
    { src: `${base}/icons/group-${slug}-96.png`, mimeType: 'image/png', sizes: ['96x96'] },
    { src: `${base}/icons/group-${slug}.svg`, mimeType: 'image/svg+xml', sizes: ['any'] },
  ]
}

/** Every icon the server advertises, for the size and 200 checks. */
export function allIconUrls(env: NodeJS.ProcessEnv = process.env): string[] {
  const urls = new Set<string>()
  for (const icon of serverIcons(env)) urls.add(icon.src)
  for (const group of Object.keys(GROUP_ICONS)) for (const icon of groupIcons(group, env)) urls.add(icon.src)
  return [...urls].sort()
}

/**
 * `x-mcp-header` declarations. Only a top-level primitive that a person could
 * also send as a routing header: no credential, no token, no free-form body,
 * no `number` (the spec admits integer, string and boolean only).
 */
export const HEADER_PARAMS: Record<string, Record<string, string>> = {
  tool_search: { group: 'Group' },
  tool_dispatch: { tool: 'Tool' },
  trace_query: { tool: 'Tool' },
  trace_analyze: { tool: 'Tool' },
  artifact_list: { tool: 'Tool' },
  test_rerun_failed: { runId: 'Run-Id' },
  workflow_runs: { workflow_id: 'Workflow-Id' },
  dojo_compare_runs: { runAId: 'Run-A-Id' },
  sandbox_run: { sandboxId: 'Sandbox-Id' },
}

const SENSITIVE = /(password|passwd|secret|token|api[-_]?key|apikey|credential|private[-_]?key|authorization|cookie|session|pii|email|phone)/i
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/

/** Names a `tools/list` reader must never see on a routing header. */
export function headerProblem(param: string, header: string): string | null {
  if (!header || !HEADER_NAME.test(header)) return `header name "${header}" is not an HTTP token`
  if (/[\r\n]/.test(header)) return 'header name carries a line break'
  if (SENSITIVE.test(param)) return `parameter "${param}" looks sensitive`
  return null
}

/**
 * Adds the declarations to a copy of the tool's JSON Schema. A parameter that
 * is missing, not a primitive, or looks sensitive is left alone: the tool keeps
 * working and the reason goes to the log.
 */
export function withHeaderDeclarations(
  tool: string,
  schema: Record<string, unknown>,
  log: (message: string) => void = () => undefined,
): Record<string, unknown> {
  const wanted = HEADER_PARAMS[tool]
  if (!wanted) return schema
  const properties = schema.properties
  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) return schema
  const props = { ...(properties as Record<string, unknown>) }
  const used = new Set<string>()
  for (const [param, header] of Object.entries(wanted)) {
    const problem = headerProblem(param, header)
    if (problem) {
      log(`tool "${tool}" keeps no x-mcp-header on "${param}": ${problem}`)
      continue
    }
    const declared = props[param]
    if (!declared || typeof declared !== 'object' || Array.isArray(declared)) {
      log(`tool "${tool}" keeps no x-mcp-header on "${param}": the parameter is not in the schema`)
      continue
    }
    const node = declared as Record<string, unknown>
    const type = node.type
    if (type !== 'string' && type !== 'integer' && type !== 'boolean') {
      log(`tool "${tool}" keeps no x-mcp-header on "${param}": type ${String(type)} is not admitted`)
      continue
    }
    const key = header.toLowerCase()
    if (used.has(key)) {
      log(`tool "${tool}" keeps no x-mcp-header on "${param}": header "${header}" is already used`)
      continue
    }
    used.add(key)
    props[param] = { ...node, 'x-mcp-header': header }
  }
  return { ...schema, properties: props }
}

/** Every declaration in one schema that the specification would reject. */
export function validateHeaderDeclarations(schema: Record<string, unknown>, tool = 'tool'): string[] {
  const issues: string[] = []
  const properties = schema.properties
  if (!properties || typeof properties !== 'object') return issues
  const seen = new Map<string, string>()
  for (const [param, raw] of Object.entries(properties as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const node = raw as Record<string, unknown>
    const header = node['x-mcp-header']
    if (header === undefined) continue
    if (typeof header !== 'string' || header.length === 0) {
      issues.push(`${tool}.${param}: x-mcp-header is empty or not a string`)
      continue
    }
    if (!HEADER_NAME.test(header) || /[\r\n]/.test(header)) {
      issues.push(`${tool}.${param}: "${header}" is not an HTTP token`)
    }
    if (node.type !== 'string' && node.type !== 'integer' && node.type !== 'boolean') {
      issues.push(`${tool}.${param}: type ${String(node.type)} is not admitted`)
    }
    if (SENSITIVE.test(param)) issues.push(`${tool}.${param}: a sensitive parameter must not carry a header`)
    const key = header.toLowerCase()
    const previous = seen.get(key)
    if (previous) issues.push(`${tool}: header "${header}" is declared twice (${previous}, ${param})`)
    seen.set(key, param)
  }
  return issues
}

const WORDS: Record<string, string> = {
  fs: 'file',
  db: 'database',
  ai: 'AI',
  mcp: 'MCP',
  rag: 'RAG',
  http: 'HTTP',
  web: 'web',
  ui: 'UI',
  id: 'ID',
  ids: 'IDs',
  env: 'environment',
  api: 'API',
  url: 'URL',
  json: 'JSON',
  sql: 'SQL',
  p95: 'p95',
  cron: 'cron',
  git: 'git',
  sqlite: 'SQLite',
  cloudflare: 'Cloudflare',
}

const VERBS = new Set([
  'read', 'write', 'list', 'create', 'update', 'delete', 'remove', 'get', 'set', 'add', 'run', 'search',
  'query', 'exec', 'execute', 'show', 'check', 'sync', 'deploy', 'toggle', 'cancel', 'verify', 'analyze',
  'record', 'report', 'test', 'inspect', 'start', 'stop', 'open', 'close', 'click', 'type', 'navigate',
  'screenshot', 'ingest', 'index', 'heal', 'prune', 'compare', 'promote', 'demote', 'save', 'load', 'export',
  'import', 'diff', 'rollback', 'restore', 'simulate', 'forecast', 'estimate', 'measure', 'count', 'send',
  'ack', 'apply', 'schedule', 'trigger', 'rotate', 'revoke', 'approve', 'reject', 'pause', 'resume', 'grep',
  'fetch', 'invoke', 'dispatch', 'browse', 'render', 'record', 'replay', 'mine', 'suggest', 'plan', 'brief',
])

/**
 * A short label a person reads: `fs_read` becomes `Read file`, `git_status`
 * stays `Git status`. It never replaces a title the tool already has.
 */
export function humanTitle(name: string): string {
  const tokens = name.split(/[_.]+/).filter(Boolean)
  if (tokens.length === 0) return name
  const words = (list: string[]) => list.map((token) => WORDS[token] ?? token).join(' ')
  const verbAt = tokens.findIndex((token) => VERBS.has(token))
  if (verbAt === 0) {
    const verb = tokens[0]![0]!.toUpperCase() + tokens[0]!.slice(1)
    return [verb, words(tokens.slice(1))].filter(Boolean).join(' ')
  }
  if (verbAt > 0) {
    const verb = tokens[verbAt]![0]!.toUpperCase() + tokens[verbAt]!.slice(1)
    const subject = words(tokens.slice(0, verbAt)).toLowerCase()
    const rest = words(tokens.slice(verbAt + 1))
    return [verb, subject, rest].filter(Boolean).join(' ')
  }
  const words_ = words(tokens)
  return words_[0]!.toUpperCase() + words_.slice(1)
}

export interface NameAuditRow {
  name: string
  length: number
  valid: boolean
  duplicate: boolean
  problem: string | null
}

/** The audit the release carries: name, length, and why it would fail. */
export function auditToolNames(names: string[]): { rows: NameAuditRow[]; ok: boolean } {
  const seen = new Set<string>()
  const rows = names.map((name) => {
    const duplicate = seen.has(name)
    seen.add(name)
    let problem: string | null = null
    if (name.length === 0) problem = 'empty'
    else if (name.length > TOOL_NAME_MAX_LENGTH) problem = `longer than ${TOOL_NAME_MAX_LENGTH}`
    else if (!TOOL_NAME_PATTERN.test(name)) problem = 'a character outside A-Z a-z 0-9 _ - .'
    else if (duplicate) problem = 'duplicated in this server'
    return { name, length: name.length, valid: problem === null, duplicate, problem }
  })
  return { rows, ok: rows.every((row) => row.valid) }
}

/**
 * Old name → new name, for a rename that has to keep old clients working.
 * The repository renames nothing today, so the map is empty unless the
 * deployment sets `AGENT_ENV_TOOL_ALIASES="old_name=new_name"`.
 */
export function toolNameAliases(
  env: NodeJS.ProcessEnv = process.env,
  log: (message: string) => void = () => undefined,
): Map<string, string> {
  const aliases = new Map<string, string>()
  const raw = env.AGENT_ENV_TOOL_ALIASES?.trim()
  if (!raw) return aliases
  for (const pair of raw.split(',')) {
    const [from, to] = pair.split('=').map((part) => part?.trim() ?? '')
    if (!from || !to) continue
    if (!TOOL_NAME_PATTERN.test(from) || !TOOL_NAME_PATTERN.test(to)) {
      log(`alias "${pair}" skipped: a tool name must match ${TOOL_NAME_PATTERN.source}`)
      continue
    }
    if (from === to) continue
    aliases.set(from, to)
  }
  return aliases
}

interface LowLevelServer {
  setRequestHandler: (method: string, handler: (...args: unknown[]) => unknown) => void
}

/**
 * `tools/call` with an old name runs the new tool and says so in the log. The
 * rewrite happens on the low-level handler, so the alias never reaches
 * `tools/list` and no second tool is registered.
 */
export function installToolNameAliases(
  server: Pick<McpServer, 'server'>,
  aliases: Map<string, string>,
  log: (message: string) => void = (message) => process.stderr.write(`${message}\n`),
): void {
  if (aliases.size === 0) return
  const low = server.server as unknown as LowLevelServer
  const original = low.setRequestHandler.bind(low) as (...args: unknown[]) => unknown
  low.setRequestHandler = ((method: string, ...rest: unknown[]) => {
    if (method !== 'tools/call') return original(method, ...rest)
    // setRequestHandler accepts both (method, handler) and
    // (method, { params: schema }, handler); the handler is always last.
    const handler = rest[rest.length - 1]
    if (typeof handler !== 'function') return original(method, ...rest)
    const call = handler as (...args: unknown[]) => unknown
    const wrapped = async (...args: unknown[]) => {
      const request = args[0] as { params?: { name?: unknown } } | undefined
      const name = request?.params?.name
      const target = typeof name === 'string' ? aliases.get(name) : undefined
      if (typeof name === 'string' && target && target !== name) {
        log(`[agent-env-mcp] tool alias: "${name}" is the old name of "${target}"; the call runs as "${target}".`)
        const rewritten = { ...request, params: { ...request?.params, name: target } }
        return call(rewritten, ...args.slice(1))
      }
      return call(...args)
    }
    const next = [...rest]
    next[next.length - 1] = wrapped
    return original(method, ...next)
  }) as LowLevelServer['setRequestHandler']
}
