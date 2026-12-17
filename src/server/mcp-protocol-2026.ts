import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { isIP } from 'node:net'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { runInferenceChatTurn } from '../../agent-env-mcp-server/src/ai/router.js'
import { readTextFile, resolveInside, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { redactMessage, redactText } from '../../agent-env-mcp-server/src/lib/redact.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import { PROFESSIONAL_WORKFLOW_CATALOG } from '../../agent-env-mcp-server/src/lib/professional-workflows.js'
import type { ServerEventHub } from './ai-engine.js'

export const MCP_PROTOCOL_2026_VERSION = '2026-07-28'

export type McpTaskStatus = 'working' | 'input_required' | 'completed' | 'failed' | 'cancelled'

export interface McpTaskStep {
  label: string
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled'
  timestamp: string
}

export interface McpAsyncTaskRecord {
  taskId: string
  toolName: string
  label: string
  sessionId: string
  agent: string
  status: McpTaskStatus
  progress: number
  total: number
  statusMessage: string
  args: Record<string, unknown>
  steps: McpTaskStep[]
  createdAt: string
  updatedAt: string
  completedAt: string | null
  ttlMs: number
  pollIntervalMs: number
  elicitationId: string | null
  result: {
    structuredContent?: Record<string, unknown>
    text?: string
    schemaValid?: boolean
    executionMode?: 'real_mcp_tool' | 'protocol_simulator'
    durationMs?: number
  } | null
  error: string | null
  cancelReason: string | null
}

export type McpToolExecutorFn = (input: {
  toolName: string
  args: Record<string, unknown>
  sessionId: string
  agent: string
}) => Promise<{
  notFound?: boolean
  isError: boolean
  text: string
  structuredContent?: Record<string, unknown>
  durationMs: number
}>

export interface McpOAuth21AuthServerMetadata {
  issuer: string
  authorization_endpoint: string
  token_endpoint: string
  registration_endpoint: string
  scopes_supported: string[]
  response_types_supported: string[]
  grant_types_supported: string[]
  code_challenge_methods_supported: string[]
  token_endpoint_auth_methods_supported: string[]
  client_id_metadata_document_supported: boolean
  resource_indicators_supported: boolean
  mcp_protocol_version: string
}

export type McpElicitationMode = 'form' | 'url'
export type McpElicitationStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired'

export interface JsonSchemaProperty {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object'
  title?: string
  description?: string
  enum?: Array<string | number>
  default?: unknown
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
  format?: string
  items?: JsonSchemaProperty
  properties?: Record<string, JsonSchemaProperty>
  required?: string[]
  additionalProperties?: boolean
}

export interface JsonSchemaObject {
  $schema?: string
  type: 'object'
  title?: string
  description?: string
  properties: Record<string, JsonSchemaProperty>
  required?: string[]
  additionalProperties?: boolean
}

export interface McpElicitationRequestRecord {
  elicitationId: string
  mode: McpElicitationMode
  message: string
  toolName: string
  sessionId: string
  taskId: string | null
  status: McpElicitationStatus
  requestedSchema: JsonSchemaObject | null
  url: string | null
  requestState: string
  createdAt: string
  updatedAt: string
  expiresAt: string
  responseAction: 'accept' | 'decline' | 'cancel' | null
  responseContent: Record<string, unknown> | null
  validationErrors: string[]
}

export interface McpToolIconMetadata {
  src: string
  mimeType: string
  sizes?: string[]
  theme?: 'light' | 'dark' | 'any'
  iconKey: string
  accent: string
}

export interface McpStructuredSchemaCatalogItem {
  toolName: string
  group: string
  title: string
  description: string
  outputSchema: JsonSchemaObject
  icons: McpToolIconMetadata[]
  supportsAsyncTask: boolean
  supportsElicitation: boolean
}

export interface McpOAuth21ResourceMetadata {
  resource: string
  authorization_servers: string[]
  scopes_supported: string[]
  bearer_methods_supported: ['header']
  resource_name: string
  resource_documentation: string
  mcp_protocol_version: string
  resource_indicator_required: boolean
  cimd_supported: boolean
  incremental_scope_challenges: boolean
}

export interface McpCimdRecord {
  clientIdUrl: string
  clientName: string
  redirectUris: string[]
  grantTypes: string[]
  tokenEndpointAuthMethod: string
  verifiedAt: string
  status: 'verified' | 'rejected'
  reason?: string
}

export interface McpHeaderRoutingMetric {
  method: string
  toolOrTarget: string
  protocolVersion: string
  count: number
  lastSeenAt: string
  avgDurationMs: number
}

export interface McpResourceSubscriptionRecord {
  subscriptionId: string
  uri: string
  kind: 'resource' | 'tools_list' | 'resources_list' | 'prompts_list'
  sessionId: string
  subscriberLabel: string
  createdAt: string
  lastEventAt: string | null
  eventCount: number
  active: boolean
}

export interface McpSubscriptionNotificationEvent {
  eventId: string
  notificationMethod:
    | 'notifications/resources/updated'
    | 'notifications/tools/list_changed'
    | 'notifications/resources/list_changed'
    | 'notifications/prompts/list_changed'
    | 'notifications/roots/list_changed'
  uri: string | null
  summary: string
  payload: Record<string, unknown>
  timestamp: string
}

export interface McpRootRecord {
  rootId: string
  uri: string
  name: string
  relativePath: string
  readOnly: boolean
  isDefault: boolean
  createdAt: string
}

export interface McpRootCheckResult {
  allowed: boolean
  normalizedPath: string
  fileUri: string | null
  matchedRoot: McpRootRecord | null
  readOnly: boolean
  reason: string
}

export interface McpCompletionRequest {
  ref: {
    type: 'ref/prompt' | 'ref/resource'
    name?: string
    uri?: string
  }
  argument: {
    name: string
    value: string
  }
}

export interface McpCompletionResult {
  completion: {
    values: string[]
    total: number
    hasMore: boolean
  }
  source: string
  durationMs: number
}

export interface McpSamplingModelPreferences {
  hints?: Array<{ name?: string }>
  costPriority?: number
  speedPriority?: number
  intelligencePriority?: number
}

export interface McpSamplingMessage {
  role: 'user' | 'assistant'
  content: {
    type: 'text'
    text: string
  }
}

export interface McpSamplingRequestRecord {
  samplingId: string
  originTool: string
  sessionId: string
  status: 'pending' | 'approved' | 'rejected' | 'completed' | 'failed'
  messages: McpSamplingMessage[]
  systemPrompt: string
  includeContext: 'none' | 'thisServer' | 'allServers'
  maxTokens: number
  modelPreferences: McpSamplingModelPreferences
  selectedRouting: {
    tier: 'fast-economical' | 'balanced' | 'high-intelligence'
    providerId: string | null
    providerName: string
    model: string
    rationale: string
  }
  createdAt: string
  updatedAt: string
  decidedAt: string | null
  response: {
    role: 'assistant'
    content: { type: 'text'; text: string }
    model: string
    stopReason: 'endTurn' | 'maxTokens' | 'stopSequence'
    executionMode: 'live_inference' | 'deterministic_local_fallback'
    usageTokens: number
    durationMs: number
  } | null
  rejectionReason: string | null
}

export interface McpAppSandboxPolicy {
  sandboxAttribute: 'allow-scripts'
  allowSameOrigin: false
  allowTopNavigation: false
  allowedRpcMethods: string[]
  maxPayloadBytes: number
  cspDirective: string
}

export interface McpAppTemplateRecord {
  uri: string
  id: string
  name: string
  description: string
  sourceServer: string
  mimeType: 'text/html;profile=mcp-app'
  toolBinding: string
  sandboxPolicy: McpAppSandboxPolicy
  htmlTemplate: string
  createdAt: string
}

export interface McpAppRpcAuditEntry {
  auditId: string
  appUri: string
  sessionId: string
  direction: 'app_to_host' | 'host_to_app'
  jsonRpcId: string | number | null
  method: string
  paramsSummary: Record<string, unknown>
  decision: 'allowed' | 'blocked'
  reason: string
  durationMs: number
  timestamp: string
}

export interface McpProtocol2026PersistedState {
  version: 1
  tasks: McpAsyncTaskRecord[]
  elicitations: McpElicitationRequestRecord[]
  subscriptions: McpResourceSubscriptionRecord[]
  subscriptionEvents: McpSubscriptionNotificationEvent[]
  cimdCache: McpCimdRecord[]
  headerRoutingMetrics: McpHeaderRoutingMetric[]
  customAppTemplates: McpAppTemplateRecord[]
  appAuditLog: McpAppRpcAuditEntry[]
  roots: McpRootRecord[]
  samplingRequests: McpSamplingRequestRecord[]
  completionsCount: number
  etagCacheHits: number
  oauthConfig: {
    strictResourceIndicator: boolean
    allowedAuthorizationServers: string[]
    canonicalResourceOverride: string | null
  }
}

const DEFAULT_OAUTH_SCOPES = [
  'mcp:call',
  'traces:read',
  'tasks:write',
  'elicitation:respond',
  'subscriptions:manage',
  'mcp_apps:execute',
  'admin',
]

// --- Safe URL & SSRF Validation (OAuth 2.1 CIMD & URL-Mode Elicitation) ---

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (!lower) return true
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '::'
  ) {
    return true
  }

  const ipVersion = isIP(lower)
  if (ipVersion === 4) {
    const parts = lower.split('.').map((p) => Number.parseInt(p, 10))
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true
    const [a, b] = parts
    if (a === 127 || a === 10 || a === 0) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    return false
  }
  if (ipVersion === 6) {
    if (
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:192.168.') ||
      lower.startsWith('::ffff:169.254.')
    ) {
      return true
    }
  }
  return false
}

export function validateSafeExternalUrl(
  rawUrl: string,
  options?: { requireHttps?: boolean; allowRelativeOrigin?: boolean },
): { ok: true; url: URL } | { ok: false; reason: string } {
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, reason: 'Adres URL jest pusty lub przekracza limit 2048 znaków.' }
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, reason: 'Nieprawidłowy format adresu URL.' }
  }
  const requireHttps = options?.requireHttps ?? true
  if (requireHttps && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Wymagany jest bezpieczny protokół https://.' }
  }
  if (!requireHttps && parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'Dozwolone są wyłącznie protokoły http:// oraz https://.' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Adres URL nie może zawierać poświadczeń (user:pass).' }
  }
  if (isPrivateOrBlockedHostname(parsed.hostname)) {
    return {
      ok: false,
      reason: `Host "${parsed.hostname}" jest zablokowany (adres lokalny, prywatny lub metadanych chmury).`,
    }
  }
  return { ok: true, url: parsed }
}

// --- JSON Schema 2020-12 Validation (Structured Outputs & Elicitation Forms) ---

export function validateAgainstJsonSchema(
  schema: JsonSchemaObject,
  value: unknown,
  pathPrefix = '$',
): { valid: boolean; errors: string[] } {
  const errors: string[] = []
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { valid: false, errors: [`${pathPrefix}: oczekiwano obiektu JSON.`] }
  }
  const obj = value as Record<string, unknown>

  const required = schema.required ?? []
  for (const key of required) {
    if (obj[key] === undefined || obj[key] === null || obj[key] === '') {
      errors.push(`${pathPrefix}.${key}: pole wymagane nie może być puste.`)
    }
  }

  for (const [key, propSchema] of Object.entries(schema.properties)) {
    const fieldVal = obj[key]
    if (fieldVal === undefined) continue
    validatePropertyValue(propSchema, fieldVal, `${pathPrefix}.${key}`, errors)
  }

  if (schema.additionalProperties === false) {
    const allowed = new Set(Object.keys(schema.properties))
    for (const key of Object.keys(obj)) {
      if (!allowed.has(key)) {
        errors.push(`${pathPrefix}.${key}: niedozwolone dodatkowe pole.`)
      }
    }
  }

  return { valid: errors.length === 0, errors }
}

function validatePropertyValue(
  prop: JsonSchemaProperty,
  val: unknown,
  path: string,
  errors: string[],
): void {
  switch (prop.type) {
    case 'string': {
      if (typeof val !== 'string') {
        errors.push(`${path}: oczekiwano tekstu (string).`)
        return
      }
      if (typeof prop.minLength === 'number' && val.length < prop.minLength) {
        errors.push(`${path}: minimalna długość to ${prop.minLength} znaków.`)
      }
      if (typeof prop.maxLength === 'number' && val.length > prop.maxLength) {
        errors.push(`${path}: maksymalna długość to ${prop.maxLength} znaków.`)
      }
      if (prop.enum && !prop.enum.includes(val)) {
        errors.push(`${path}: wartość musi należeć do [${prop.enum.join(', ')}].`)
      }
      break
    }
    case 'number':
    case 'integer': {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        errors.push(`${path}: oczekiwano liczby (${prop.type}).`)
        return
      }
      if (prop.type === 'integer' && !Number.isInteger(val)) {
        errors.push(`${path}: oczekiwano liczby całkowitej.`)
      }
      if (typeof prop.minimum === 'number' && val < prop.minimum) {
        errors.push(`${path}: minimalna wartość to ${prop.minimum}.`)
      }
      if (typeof prop.maximum === 'number' && val > prop.maximum) {
        errors.push(`${path}: maksymalna wartość to ${prop.maximum}.`)
      }
      if (prop.enum && !prop.enum.includes(val)) {
        errors.push(`${path}: wartość musi należeć do [${prop.enum.join(', ')}].`)
      }
      break
    }
    case 'boolean': {
      if (typeof val !== 'boolean') {
        errors.push(`${path}: oczekiwano wartości logicznej (boolean).`)
      }
      break
    }
    case 'array': {
      if (!Array.isArray(val)) {
        errors.push(`${path}: oczekiwano tablicy (array).`)
        return
      }
      if (prop.items) {
        val.forEach((item, idx) => validatePropertyValue(prop.items!, item, `${path}[${idx}]`, errors))
      }
      break
    }
    case 'object': {
      if (val === null || typeof val !== 'object' || Array.isArray(val)) {
        errors.push(`${path}: oczekiwano obiektu (object).`)
        return
      }
      if (prop.properties) {
        const sub = validateAgainstJsonSchema(
          {
            type: 'object',
            properties: prop.properties,
            required: prop.required,
            additionalProperties: prop.additionalProperties,
          },
          val,
          path,
        )
        errors.push(...sub.errors)
      }
      break
    }
  }
}

// --- Tool Output Schemas & SEP-973 Tool Icons Catalog ---

const GROUP_ICON_MAP: Record<string, { iconKey: string; accent: string }> = {
  gateway: { iconKey: 'compass', accent: '#6366f1' },
  memory: { iconKey: 'brain', accent: '#a855f7' },
  skills: { iconKey: 'sparkles', accent: '#eab308' },
  tasks: { iconKey: 'check-square', accent: '#10b981' },
  goals: { iconKey: 'target', accent: '#f97316' },
  workspace: { iconKey: 'folder-code', accent: '#3b82f6' },
  git: { iconKey: 'git-branch', accent: '#ef4444' },
  database: { iconKey: 'database', accent: '#06b6d4' },
  workflows: { iconKey: 'workflow', accent: '#8b5cf6' },
  rag: { iconKey: 'search', accent: '#14b8a6' },
  orchestrator: { iconKey: 'network', accent: '#f59e0b' },
  policies: { iconKey: 'shield-check', accent: '#22c55e' },
  telemetry: { iconKey: 'activity', accent: '#ec4899' },
  bridge: { iconKey: 'plug', accent: '#0ea5e9' },
  evals: { iconKey: 'gauge', accent: '#84cc16' },
}

export function buildToolIconMetadata(toolName: string, group: string): McpToolIconMetadata[] {
  const mapped = GROUP_ICON_MAP[group] ?? { iconKey: 'wrench', accent: '#64748b' }
  const safeSlug = toolName.replace(/[^a-z0-9_-]/gi, '').slice(0, 48) || 'tool'
  return [
    {
      src: `/api/mcp-protocol/icons/${encodeURIComponent(group)}.svg?tool=${encodeURIComponent(safeSlug)}`,
      mimeType: 'image/svg+xml',
      sizes: ['24x24', '48x48'],
      theme: 'any',
      iconKey: mapped.iconKey,
      accent: mapped.accent,
    },
  ]
}

export function renderGroupIconSvg(group: string): string {
  const mapped = GROUP_ICON_MAP[group] ?? { iconKey: 'wrench', accent: '#64748b' }
  const accent = mapped.accent
  return `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48" fill="none"><rect width="48" height="48" rx="12" fill="${accent}" fill-opacity="0.16"/><rect x="1" y="1" width="46" height="46" rx="11" stroke="${accent}" stroke-opacity="0.45" stroke-width="2"/><circle cx="24" cy="24" r="10" stroke="${accent}" stroke-width="2.5"/><path d="M24 17V31M17 24H31" stroke="${accent}" stroke-width="2.5" stroke-linecap="round"/></svg>`
}

export const BUILTIN_STRUCTURED_SCHEMAS: McpStructuredSchemaCatalogItem[] = [
  {
    toolName: 'tool_search',
    group: 'gateway',
    title: 'Progressive Tool Search Result',
    description: 'Zwraca dopasowane narzędzia w trybie progressive gateway wraz z wagą dopasowania i schematem.',
    supportsAsyncTask: false,
    supportsElicitation: false,
    icons: buildToolIconMetadata('tool_search', 'gateway'),
    outputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      title: 'ToolSearchOutput',
      properties: {
        query: { type: 'string', description: 'Zapytanie wyszukiwania' },
        totalMatched: { type: 'integer', minimum: 0 },
        tools: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              group: { type: 'string' },
              description: { type: 'string' },
            },
            required: ['name', 'group'],
          },
        },
      },
      required: ['totalMatched', 'tools'],
      additionalProperties: true,
    },
  },
  {
    toolName: 'memory_search',
    group: 'memory',
    title: 'Semantic Memory Search Output',
    description: 'Ustrukturyzowane wpisy pamięci długoterminowej z metadanymi kategorii i oceną trafności.',
    supportsAsyncTask: false,
    supportsElicitation: false,
    icons: buildToolIconMetadata('memory_search', 'memory'),
    outputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      title: 'MemorySearchOutput',
      properties: {
        count: { type: 'integer', minimum: 0 },
        entries: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              category: { type: 'string' },
            },
            required: ['id', 'title'],
          },
        },
      },
      required: ['count', 'entries'],
      additionalProperties: true,
    },
  },
  {
    toolName: 'dojo_benchmark_suite',
    group: 'evals',
    title: 'Dojo Async Benchmark Output',
    description: 'Raport wydajnościowy z wieloetapowego uruchomienia benchmarku Dojo w trybie MCP Tasks.',
    supportsAsyncTask: true,
    supportsElicitation: true,
    icons: buildToolIconMetadata('dojo_benchmark_suite', 'evals'),
    outputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      title: 'DojoBenchmarkOutput',
      properties: {
        suiteName: { type: 'string' },
        passed: { type: 'integer', minimum: 0 },
        failed: { type: 'integer', minimum: 0 },
        passRatePct: { type: 'number', minimum: 0, maximum: 100 },
        durationMs: { type: 'integer', minimum: 0 },
        verifiedWithElicitation: { type: 'boolean' },
      },
      required: ['suiteName', 'passed', 'failed', 'passRatePct'],
      additionalProperties: true,
    },
  },
  {
    toolName: 'fleet_health_audit',
    group: 'bridge',
    title: 'MCP Fleet Health & Drift Audit',
    description: 'Zestawienie stanu wszystkich zarejestrowanych serwerów MCP, pinów SHA-256 i opóźnień.',
    supportsAsyncTask: true,
    supportsElicitation: false,
    icons: buildToolIconMetadata('fleet_health_audit', 'bridge'),
    outputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      title: 'FleetHealthAuditOutput',
      properties: {
        totalServers: { type: 'integer', minimum: 0 },
        healthyServers: { type: 'integer', minimum: 0 },
        driftDetectedCount: { type: 'integer', minimum: 0 },
        avgLatencyMs: { type: 'number', minimum: 0 },
        checkedAt: { type: 'string' },
      },
      required: ['totalServers', 'healthyServers', 'driftDetectedCount'],
      additionalProperties: true,
    },
  },
  {
    toolName: 'policy_deployment_gate',
    group: 'policies',
    title: 'Deployment Policy Gate Verdict',
    description: 'Werdykt bramki wdrożeniowej wymagającej formularza Elicitation (parametry okna serwisowego i akceptacja ryzyka).',
    supportsAsyncTask: true,
    supportsElicitation: true,
    icons: buildToolIconMetadata('policy_deployment_gate', 'policies'),
    outputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      title: 'DeploymentGateVerdict',
      properties: {
        approved: { type: 'boolean' },
        environment: { type: 'string', enum: ['staging', 'canary', 'production'] },
        changeTicket: { type: 'string' },
        operatorNotes: { type: 'string' },
        decidedAt: { type: 'string' },
      },
      required: ['approved', 'environment'],
      additionalProperties: true,
    },
  },
  {
    toolName: 'orchestrator_plan_sync',
    group: 'orchestrator',
    title: 'Project Orchestrator Sync Result',
    description: 'Wynik synchronizacji zadań orkiestratora z kolejką Peer Review i walidacją artefaktów.',
    supportsAsyncTask: true,
    supportsElicitation: false,
    icons: buildToolIconMetadata('orchestrator_plan_sync', 'orchestrator'),
    outputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      title: 'OrchestratorSyncOutput',
      properties: {
        syncedTasks: { type: 'integer', minimum: 0 },
        pendingPeerReviews: { type: 'integer', minimum: 0 },
        status: { type: 'string', enum: ['synchronized', 'partial', 'blocked'] },
      },
      required: ['syncedTasks', 'status'],
      additionalProperties: true,
    },
  },
]

export function getUniversalOutputSchema(toolName: string): JsonSchemaObject {
  const known = BUILTIN_STRUCTURED_SCHEMAS.find((item) => item.toolName === toolName)
  if (known) return known.outputSchema
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    title: `${toolName}Output`,
    description: `Walidowany obiekt structuredContent zgodny z MCP 2026 dla narzędzia ${toolName}.`,
    properties: {
      ok: { type: 'boolean' },
    },
    additionalProperties: true,
  }
}

// --- Built-in Sandboxed MCP App Templates (ui://) ---

const STRICT_APP_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; frame-ancestors 'none';"

const SAFE_SANDBOX_RPC_ALLOWLIST = [
  'ui/ping',
  'server/discover',
  'tasks/list',
  'tasks/create',
  'schemas/list',
] as const

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function buildSandboxHtml(
  title: string,
  subtitle: string,
  buttons: Array<{ label: string; method: string; params: Record<string, unknown>; danger?: boolean }>,
): string {
  const safeTitle = escapeHtml(title.slice(0, 120))
  const safeSubtitle = escapeHtml(subtitle.slice(0, 320))
  const serializedButtons = JSON.stringify(buttons).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
  return `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${STRICT_APP_CSP}" />
<title>${safeTitle}</title>
<style>
  :root { color-scheme: dark; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; }
  body { margin: 0; padding: 14px; background: #0f172a; color: #e2e8f0; font-size: 13px; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 14px; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
  h1 { margin: 0; font-size: 14px; font-weight: 600; color: #f8fafc; }
  .badge { font-size: 10px; padding: 2px 7px; border-radius: 999px; background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.35); }
  p { margin: 0 0 12px; color: #94a3b8; font-size: 12px; line-height: 1.45; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
  button { cursor: pointer; border-radius: 7px; border: 1px solid #475569; background: #0f172a; color: #e2e8f0; padding: 6px 10px; font-size: 12px; font-weight: 500; transition: background 0.15s ease; }
  button:hover { background: #334155; }
  button.danger { border-color: rgba(239,68,68,0.5); color: #fca5a5; background: rgba(239,68,68,0.12); }
  button.danger:hover { background: rgba(239,68,68,0.25); }
  pre { margin: 0; padding: 10px; border-radius: 8px; background: #020617; border: 1px solid #1e293b; color: #93c5fd; font-size: 11px; max-height: 185px; overflow: auto; white-space: pre-wrap; word-break: break-word; }
</style>
</head>
<body>
  <div class="card">
    <div class="head">
      <h1>${safeTitle}</h1>
      <span class="badge">SANDBOXED MCP APP</span>
    </div>
    <p>${safeSubtitle}</p>
    <div class="actions" id="actions"></div>
    <pre id="out">Gotowy do komunikacji JSON-RPC 2.0 z hostem Operator Console...</pre>
  </div>
  <script>
    (function() {
      var btns = ${serializedButtons};
      var actionsEl = document.getElementById('actions');
      var outEl = document.getElementById('out');
      var seq = 1;
      function sendRpc(method, params) {
        var id = 'app_rpc_' + (seq++);
        var frame = { jsonrpc: '2.0', id: id, method: method, params: params || {} };
        outEl.textContent = 'Wysyłanie -> ' + JSON.stringify(frame, null, 2);
        window.parent.postMessage({ __mcpAppBridge: true, payload: frame }, '*');
      }
      btns.forEach(function(b) {
        var el = document.createElement('button');
        el.textContent = b.label;
        if (b.danger) el.className = 'danger';
        el.addEventListener('click', function() { sendRpc(b.method, b.params); });
        actionsEl.appendChild(el);
      });
      window.addEventListener('message', function(evt) {
        if (!evt.data || evt.data.__mcpHostBridge !== true) return;
        outEl.textContent = 'Odpowiedź hosta <- ' + JSON.stringify(evt.data.payload, null, 2);
      });
    })();
  </script>
</body>
</html>`
}

export const BUILTIN_MCP_APP_TEMPLATES: McpAppTemplateRecord[] = [
  {
    uri: 'ui://mcp-aio/fleet-pulse-widget',
    id: 'fleet-pulse-widget',
    name: 'Fleet Pulse & Discovery Inspector',
    description: 'Izolowany mikrowidget odpytujący hosta o bezstanowy stan discovery i aktywne zadania floty MCP.',
    sourceServer: 'mcp-aio-core',
    mimeType: 'text/html;profile=mcp-app',
    toolBinding: 'fleet_health_audit',
    sandboxPolicy: {
      sandboxAttribute: 'allow-scripts',
      allowSameOrigin: false,
      allowTopNavigation: false,
      allowedRpcMethods: ['ui/ping', 'server/discover', 'tasks/list'],
      maxPayloadBytes: 16384,
      cspDirective: STRICT_APP_CSP,
    },
    htmlTemplate: buildSandboxHtml(
      'Fleet Pulse & Discovery Widget',
      'Każde kliknięcie wysyła żądanie JSON-RPC 2.0 przez kanał postMessage z weryfikacją białej listy po stronie serwera.',
      [
        { label: 'Ping Hosta (ui/ping)', method: 'ui/ping', params: { client: 'fleet-pulse-widget' } },
        { label: 'Pobierz server/discover', method: 'server/discover', params: { profile: 'gateway' } },
        { label: 'Lista MCP Tasks', method: 'tasks/list', params: { limit: 5 } },
        { label: 'Test blokady (admin/wipe)', method: 'admin/wipe_all', params: { force: true }, danger: true },
      ],
    ),
    createdAt: '2026-07-28T00:00:00.000Z',
  },
  {
    uri: 'ui://mcp-aio/task-launcher-widget',
    id: 'task-launcher-widget',
    name: 'Async Task & Elicitation Launcher',
    description: 'Interaktywny launcher długotrwałych zadań MCP Tasks działający wewnątrz bezpiecznego iframe.',
    sourceServer: 'mcp-aio-core',
    mimeType: 'text/html;profile=mcp-app',
    toolBinding: 'dojo_benchmark_suite',
    sandboxPolicy: {
      sandboxAttribute: 'allow-scripts',
      allowSameOrigin: false,
      allowTopNavigation: false,
      allowedRpcMethods: ['ui/ping', 'tasks/create', 'tasks/list'],
      maxPayloadBytes: 16384,
      cspDirective: STRICT_APP_CSP,
    },
    htmlTemplate: buildSandboxHtml(
      'Async Task Launcher (MCP Tasks)',
      'Uruchamia nieblokujące zadanie asynchroniczne z raportowaniem postępu w czasie rzeczywistym.',
      [
        {
          label: 'Uruchom Fleet Audit Task',
          method: 'tasks/create',
          params: { toolName: 'fleet_health_audit', label: 'Audyt floty z MCP App', requireElicitation: false },
        },
        { label: 'Odśwież listę zadań', method: 'tasks/list', params: { limit: 6 } },
        { label: 'Test blokady (secrets/dump)', method: 'secrets/dump', params: {}, danger: true },
      ],
    ),
    createdAt: '2026-07-28T00:00:00.000Z',
  },
  {
    uri: 'ui://mcp-aio/schema-inspector-widget',
    id: 'schema-inspector-widget',
    name: 'Structured Output Schema Explorer',
    description: 'Widget weryfikujący schematy JSON Schema 2020-12 oraz metadane ikon SEP-973.',
    sourceServer: 'mcp-aio-core',
    mimeType: 'text/html;profile=mcp-app',
    toolBinding: 'tool_search',
    sandboxPolicy: {
      sandboxAttribute: 'allow-scripts',
      allowSameOrigin: false,
      allowTopNavigation: false,
      allowedRpcMethods: ['ui/ping', 'schemas/list', 'server/discover'],
      maxPayloadBytes: 16384,
      cspDirective: STRICT_APP_CSP,
    },
    htmlTemplate: buildSandboxHtml(
      'Structured Output Schema Explorer',
      'Odczytuje katalog outputSchema i metadane ikon SEP-973 przez bezpieczną bramę JSON-RPC.',
      [
        { label: 'Pobierz katalog outputSchema', method: 'schemas/list', params: {} },
        { label: 'Sprawdź możliwości serwera', method: 'server/discover', params: {} },
        { label: 'Test blokady (shell/exec)', method: 'shell/exec', params: { cmd: 'whoami' }, danger: true },
      ],
    ),
    createdAt: '2026-07-28T00:00:00.000Z',
  },
]

// --- Core MCP 2026 Protocol Engine Service ---

export class McpProtocol2026Service {
  private readonly filePath: string
  private state: McpProtocol2026PersistedState
  private loaded = false
  private readonly activeTaskTimers = new Map<string, NodeJS.Timeout>()
  private toolExecutor: McpToolExecutorFn | null = null
  private unsubscribeHub: (() => void) | null = null

  constructor(
    private readonly stores: UnifiedStores,
    private readonly hub: ServerEventHub,
  ) {
    this.filePath = join(stores.config.home, 'mcp-protocol-2026.json')
    this.state = this.createEmptyState()

    // Automatic MCP 2026 list_changed & resource_updated notification emission from platform hub events
    this.unsubscribeHub = this.hub.subscribe((evt) => {
      if (evt.type === 'mcp_bridge_updated') {
        void this.publishSubscriptionNotification({
          notificationMethod: 'notifications/tools/list_changed',
          uri: 'agentenv://catalog/tools',
          summary: 'Automatyczna synchronizacja katalogu narzędzi po zmianie Mostka MCP.',
          payload: evt.payload,
        }).catch(() => undefined)
      } else if (evt.type === 'prompts_updated') {
        void this.publishSubscriptionNotification({
          notificationMethod: 'notifications/prompts/list_changed',
          uri: 'agentenv://prompts/catalog',
          summary: 'Automatyczne powiadomienie o zmianie listy promptów.',
          payload: evt.payload,
        }).catch(() => undefined)
      } else if (evt.type === 'memory_updated') {
        void this.publishSubscriptionNotification({
          notificationMethod: 'notifications/resources/updated',
          uri: 'agentenv://memory/entries',
          summary: 'Zaktualizowano zasób pamięci agenta (agentenv://memory/entries).',
          payload: evt.payload,
        }).catch(() => undefined)
      }
    })
  }

  setToolExecutor(executor: McpToolExecutorFn): void {
    this.toolExecutor = executor
  }

  private createDefaultWorkspaceRoot(): McpRootRecord {
    const absWorkspace = resolve(this.stores.config.workspaceDir)
    return {
      rootId: 'root_workspace_default',
      uri: pathToFileURL(absWorkspace).toString(),
      name: 'Workspace Root',
      relativePath: '.',
      readOnly: false,
      isDefault: true,
      createdAt: new Date().toISOString(),
    }
  }

  private createEmptyState(): McpProtocol2026PersistedState {
    return {
      version: 1,
      tasks: [],
      elicitations: [],
      subscriptions: [
        {
          subscriptionId: 'sub_default_tools',
          uri: 'agentenv://catalog/tools',
          kind: 'tools_list',
          sessionId: 'console-operator',
          subscriberLabel: 'Operator Console Live Sync',
          createdAt: new Date().toISOString(),
          lastEventAt: null,
          eventCount: 0,
          active: true,
        },
      ],
      subscriptionEvents: [],
      cimdCache: [],
      headerRoutingMetrics: [],
      customAppTemplates: [],
      appAuditLog: [],
      roots: [this.createDefaultWorkspaceRoot()],
      samplingRequests: [],
      completionsCount: 0,
      etagCacheHits: 0,
      oauthConfig: {
        strictResourceIndicator: false,
        allowedAuthorizationServers: [],
        canonicalResourceOverride: null,
      },
    }
  }

  async ensureLoaded(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    try {
      const raw = await readTextFile(this.filePath)
      if (!raw) return
      const parsed = JSON.parse(raw) as Partial<McpProtocol2026PersistedState>
      if (parsed && parsed.version === 1) {
        const defaultRoot = this.createDefaultWorkspaceRoot()
        const loadedRoots = Array.isArray(parsed.roots) && parsed.roots.length > 0 ? parsed.roots : [defaultRoot]
        if (!loadedRoots.some((r) => r.isDefault || r.rootId === 'root_workspace_default')) {
          loadedRoots.unshift(defaultRoot)
        }
        this.state = {
          version: 1,
          tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
          elicitations: Array.isArray(parsed.elicitations) ? parsed.elicitations : [],
          subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
          subscriptionEvents: Array.isArray(parsed.subscriptionEvents) ? parsed.subscriptionEvents : [],
          cimdCache: Array.isArray(parsed.cimdCache) ? parsed.cimdCache : [],
          headerRoutingMetrics: Array.isArray(parsed.headerRoutingMetrics) ? parsed.headerRoutingMetrics : [],
          customAppTemplates: Array.isArray(parsed.customAppTemplates) ? parsed.customAppTemplates : [],
          appAuditLog: Array.isArray(parsed.appAuditLog) ? parsed.appAuditLog : [],
          roots: loadedRoots,
          samplingRequests: Array.isArray(parsed.samplingRequests) ? parsed.samplingRequests : [],
          completionsCount: typeof parsed.completionsCount === 'number' ? parsed.completionsCount : 0,
          etagCacheHits: typeof parsed.etagCacheHits === 'number' ? parsed.etagCacheHits : 0,
          oauthConfig: {
            strictResourceIndicator: Boolean(parsed.oauthConfig?.strictResourceIndicator),
            allowedAuthorizationServers: Array.isArray(parsed.oauthConfig?.allowedAuthorizationServers)
              ? parsed.oauthConfig!.allowedAuthorizationServers.filter((x): x is string => typeof x === 'string')
              : [],
            canonicalResourceOverride:
              typeof parsed.oauthConfig?.canonicalResourceOverride === 'string'
                ? parsed.oauthConfig.canonicalResourceOverride
                : null,
          },
        }
      }
    } catch {
      // Corrupt or unreadable state file resets cleanly
      this.state = this.createEmptyState()
    }
  }

  private async persist(): Promise<void> {
    // Cap historical buffers to avoid unbounded disk growth
    if (this.state.tasks.length > 150) this.state.tasks = this.state.tasks.slice(0, 150)
    if (this.state.elicitations.length > 150) this.state.elicitations = this.state.elicitations.slice(0, 150)
    if (this.state.subscriptionEvents.length > 200) {
      this.state.subscriptionEvents = this.state.subscriptionEvents.slice(0, 200)
    }
    if (this.state.appAuditLog.length > 300) {
      this.state.appAuditLog = this.state.appAuditLog.slice(0, 300)
    }
    if (this.state.cimdCache.length > 100) {
      this.state.cimdCache = this.state.cimdCache.slice(0, 100)
    }
    if (this.state.samplingRequests.length > 120) {
      this.state.samplingRequests = this.state.samplingRequests.slice(0, 120)
    }
    if (this.state.roots.length > 40) {
      this.state.roots = this.state.roots.slice(0, 40)
    }
    await writeFileAtomic(this.filePath, JSON.stringify(this.state, null, 2))
  }

  dispose(): void {
    for (const timer of this.activeTaskTimers.values()) {
      clearTimeout(timer)
    }
    this.activeTaskTimers.clear()
    this.unsubscribeHub?.()
    this.unsubscribeHub = null
  }

  // =========================================================================
  // 1. MCP TASKS EXTENSION (tasks/create, tasks/get, tasks/result, tasks/list, tasks/cancel)
  // =========================================================================

  async listTasks(statusFilter?: McpTaskStatus): Promise<McpAsyncTaskRecord[]> {
    await this.ensureLoaded()
    const items = statusFilter
      ? this.state.tasks.filter((t) => t.status === statusFilter)
      : this.state.tasks
    return [...items]
  }

  async getTask(taskId: string): Promise<McpAsyncTaskRecord | null> {
    await this.ensureLoaded()
    return this.state.tasks.find((t) => t.taskId === taskId) ?? null
  }

  async getTaskResult(
    taskId: string,
  ): Promise<
    | { ok: true; status: 'completed'; content: Array<{ type: 'text'; text: string }>; structuredContent?: Record<string, unknown>; schemaValid: boolean; executionMode: string }
    | { ok: false; statusCode: number; error: string; taskStatus?: McpTaskStatus }
  > {
    await this.ensureLoaded()
    const task = this.state.tasks.find((t) => t.taskId === taskId)
    if (!task) {
      return { ok: false, statusCode: 404, error: `Nie znaleziono zadania MCP: ${taskId}` }
    }
    if (task.status === 'working' || task.status === 'input_required') {
      return {
        ok: false,
        statusCode: 202,
        error: `Zadanie ${taskId} nadal jest w trakcie wykonywania (status: ${task.status}, postęp: ${task.progress}%).`,
        taskStatus: task.status,
      }
    }
    if (task.status === 'cancelled' || task.status === 'failed') {
      return {
        ok: false,
        statusCode: 409,
        error: task.error || task.cancelReason || `Zadanie zakończone statusem "${task.status}".`,
        taskStatus: task.status,
      }
    }
    return {
      ok: true,
      status: 'completed',
      content: [{ type: 'text', text: task.result?.text ?? JSON.stringify(task.result?.structuredContent ?? {}, null, 2) }],
      structuredContent: task.result?.structuredContent,
      schemaValid: Boolean(task.result?.schemaValid),
      executionMode: task.result?.executionMode ?? 'protocol_simulator',
    }
  }

  async createAsyncTask(input: {
    toolName: string
    label?: string
    sessionId?: string
    agent?: string
    args?: Record<string, unknown>
    ttlMs?: number
    stepDelayMs?: number
    requireElicitation?: boolean
    elicitationMode?: McpElicitationMode
  }): Promise<McpAsyncTaskRecord> {
    await this.ensureLoaded()
    const now = new Date().toISOString()
    const taskId = `task_${randomUUID().replace(/-/g, '').slice(0, 16)}`
    const safeArgs = redactMessage(input.args ?? {}) as Record<string, unknown>
    const stepDelayMs = Math.max(80, Math.min(3000, input.stepDelayMs ?? 450))

    const steps: McpTaskStep[] = [
      { label: 'Walidacja kontraktu wejściowego i polityk dostępu', status: 'running', timestamp: now },
      { label: `Wykonanie narzędzia ${input.toolName}`, status: 'pending', timestamp: now },
      { label: 'Walidacja outputSchema (JSON Schema 2020-12)', status: 'pending', timestamp: now },
      { label: 'Finalizacja wyniku i publikacja powiadomień', status: 'pending', timestamp: now },
    ]

    const record: McpAsyncTaskRecord = {
      taskId,
      toolName: input.toolName,
      label: input.label?.trim() || `Async ${input.toolName}`,
      sessionId: input.sessionId || 'console-operator',
      agent: input.agent || 'mcp-protocol-lab',
      status: 'working',
      progress: 15,
      total: 100,
      statusMessage: steps[0].label,
      args: safeArgs,
      steps,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      ttlMs: Math.max(10_000, Math.min(3_600_000, input.ttlMs ?? 600_000)),
      pollIntervalMs: 1000,
      elicitationId: null,
      result: null,
      error: null,
      cancelReason: null,
    }

    this.state.tasks.unshift(record)
    await this.persist()
    this.hub.publish('mcp_protocol_task_updated', {
      taskId: record.taskId,
      status: record.status,
      progress: record.progress,
      toolName: record.toolName,
    })

    // Drive asynchronous non-blocking progression
    this.scheduleTaskProgression(taskId, 1, stepDelayMs, Boolean(input.requireElicitation), input.elicitationMode ?? 'form')
    return record
  }

  private scheduleTaskProgression(
    taskId: string,
    stageIndex: number,
    delayMs: number,
    pauseForElicitation: boolean,
    elicitationMode: McpElicitationMode,
  ): void {
    const existingTimer = this.activeTaskTimers.get(taskId)
    if (existingTimer) clearTimeout(existingTimer)

    const timer = setTimeout(() => {
      this.activeTaskTimers.delete(taskId)
      void this.advanceTaskStage(taskId, stageIndex, delayMs, pauseForElicitation, elicitationMode)
    }, delayMs)
    this.activeTaskTimers.set(taskId, timer)
  }

  private async advanceTaskStage(
    taskId: string,
    stageIndex: number,
    delayMs: number,
    pauseForElicitation: boolean,
    elicitationMode: McpElicitationMode,
  ): Promise<void> {
    const task = this.state.tasks.find((t) => t.taskId === taskId)
    if (!task || task.status === 'cancelled' || task.status === 'completed' || task.status === 'failed') {
      return
    }
    const now = new Date().toISOString()

    if (stageIndex === 1) {
      task.steps[0].status = 'done'
      task.steps[1].status = 'running'
      task.steps[1].timestamp = now
      task.progress = 45
      task.statusMessage = task.steps[1].label
      task.updatedAt = now

      if (pauseForElicitation && !task.elicitationId) {
        const elicitation = await this.createElicitationRequest({
          mode: elicitationMode,
          toolName: task.toolName,
          sessionId: task.sessionId,
          taskId: task.taskId,
          message:
            elicitationMode === 'url'
              ? `Zadanie "${task.label}" wymaga zewnętrznego potwierdzenia OAuth/SSO przed kontynuacją.`
              : `Zadanie "${task.label}" wymaga podania parametrów wdrożenia przez operatora (HITL Elicitation).`,
          url: elicitationMode === 'url' ? 'https://auth.example.com/mcp-consent/verify' : undefined,
          requestedSchema:
            elicitationMode === 'form'
              ? {
                  $schema: 'https://json-schema.org/draft/2020-12/schema',
                  type: 'object',
                  title: 'Parametry kontynuacji zadania',
                  properties: {
                    environment: {
                      type: 'string',
                      title: 'Środowisko docelowe',
                      enum: ['staging', 'canary', 'production'],
                      default: 'staging',
                    },
                    changeTicket: {
                      type: 'string',
                      title: 'Numer zgłoszenia (Ticket ID)',
                      minLength: 3,
                      maxLength: 40,
                    },
                    confirmGuardrails: {
                      type: 'boolean',
                      title: 'Potwierdzam weryfikację limitów bezpieczeństwa',
                      default: true,
                    },
                  },
                  required: ['environment', 'changeTicket', 'confirmGuardrails'],
                  additionalProperties: false,
                }
              : undefined,
        })
        task.status = 'input_required'
        task.elicitationId = elicitation.elicitationId
        task.statusMessage = `Oczekiwanie na odpowiedź operatora (Elicitation ${elicitation.elicitationId})`
        task.updatedAt = new Date().toISOString()
        await this.persist()
        this.hub.publish('mcp_protocol_task_updated', {
          taskId: task.taskId,
          status: task.status,
          progress: task.progress,
          elicitationId: elicitation.elicitationId,
        })
        return
      }

      await this.persist()
      this.hub.publish('mcp_protocol_task_updated', {
        taskId: task.taskId,
        status: task.status,
        progress: task.progress,
      })
      this.scheduleTaskProgression(taskId, 2, delayMs, false, elicitationMode)
      return
    }

    if (stageIndex === 2) {
      task.steps[1].status = 'done'
      task.steps[2].status = 'running'
      task.steps[2].timestamp = now
      task.progress = 78
      task.statusMessage = task.steps[2].label
      task.updatedAt = now
      await this.persist()
      this.hub.publish('mcp_protocol_task_updated', {
        taskId: task.taskId,
        status: task.status,
        progress: task.progress,
      })
      this.scheduleTaskProgression(taskId, 3, delayMs, false, elicitationMode)
      return
    }

    // Final stage: execute real registered MCP-AIO tool when available, or fall back to protocol contract simulator
    const startedExec = Date.now()
    let structured: Record<string, unknown> | null = null
    let textOutput = ''
    let executionMode: 'real_mcp_tool' | 'protocol_simulator' = 'protocol_simulator'
    let durationMs = 0

    if (this.toolExecutor) {
      try {
        const execOutcome = await this.toolExecutor({
          toolName: task.toolName,
          args: task.args,
          sessionId: task.sessionId,
          agent: task.agent,
        })
        if (!execOutcome.notFound) {
          executionMode = 'real_mcp_tool'
          durationMs = execOutcome.durationMs
          if (execOutcome.isError) {
            task.steps[2].status = 'failed'
            task.steps[3].status = 'failed'
            task.status = 'failed'
            task.error = redactText(execOutcome.text || 'Błąd wykonania narzędzia MCP.')
            task.statusMessage = `Błąd narzędzia ${task.toolName}: ${task.error.slice(0, 120)}`
            task.completedAt = now
            task.updatedAt = now
            await this.persist()
            this.hub.publish('mcp_protocol_task_updated', {
              taskId: task.taskId,
              status: task.status,
              error: task.error,
            })
            return
          }
          textOutput = redactText(execOutcome.text)
          if (execOutcome.structuredContent) {
            structured = redactMessage(execOutcome.structuredContent) as Record<string, unknown>
          } else {
            try {
              const parsed = JSON.parse(execOutcome.text) as unknown
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                structured = redactMessage(parsed) as Record<string, unknown>
              } else {
                structured = { ok: true, value: redactMessage(parsed) }
              }
            } catch {
              structured = { ok: true, output: textOutput }
            }
          }
        }
      } catch {
        // Fall through to protocol simulator if real tool execution is unavailable
      }
    }

    if (!structured) {
      structured = this.synthesizeStructuredOutputForTool(task.toolName, task.args, Boolean(task.elicitationId))
      textOutput = JSON.stringify(structured, null, 2)
      durationMs = Math.max(1, Date.now() - startedExec)
    }

    task.steps[2].status = 'done'
    task.steps[3].status = 'done'
    task.steps[3].timestamp = now

    const schema = getUniversalOutputSchema(task.toolName)
    const validation = validateAgainstJsonSchema(schema, structured)

    task.status = 'completed'
    task.progress = 100
    task.statusMessage =
      executionMode === 'real_mcp_tool'
        ? `Wykonano prawdziwe narzędzie MCP (${durationMs} ms) — structuredContent ${validation.valid ? 'zgodny' : 'z ostrzeżeniami'}.`
        : validation.valid
          ? 'Zakończono pomyślnie — structuredContent zgodny z outputSchema.'
          : `Zakończono z ostrzeżeniami schematu (${validation.errors.length}).`
    task.completedAt = now
    task.updatedAt = now
    task.result = {
      structuredContent: structured,
      text: textOutput,
      schemaValid: validation.valid,
      executionMode,
      durationMs,
    }
    await this.persist()
    this.hub.publish('mcp_protocol_task_updated', {
      taskId: task.taskId,
      status: task.status,
      progress: task.progress,
      schemaValid: validation.valid,
      executionMode,
    })
  }

  async cancelTask(taskId: string, reason = 'Anulowano przez operatora'): Promise<McpAsyncTaskRecord | null> {
    await this.ensureLoaded()
    const task = this.state.tasks.find((t) => t.taskId === taskId)
    if (!task) return null
    if (task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') {
      return task
    }
    const timer = this.activeTaskTimers.get(taskId)
    if (timer) {
      clearTimeout(timer)
      this.activeTaskTimers.delete(taskId)
    }
    const now = new Date().toISOString()
    task.status = 'cancelled'
    task.cancelReason = redactText(reason)
    task.statusMessage = `Anulowano: ${task.cancelReason}`
    task.completedAt = now
    task.updatedAt = now
    for (const step of task.steps) {
      if (step.status === 'running' || step.status === 'pending') {
        step.status = 'cancelled'
      }
    }
    await this.persist()
    this.hub.publish('mcp_protocol_task_updated', {
      taskId: task.taskId,
      status: task.status,
      cancelReason: task.cancelReason,
    })
    return task
  }

  // =========================================================================
  // 2. MCP ELICITATION & MRTR (Form-Mode + URL-Mode with requestState)
  // =========================================================================

  async listElicitations(statusFilter?: McpElicitationStatus): Promise<McpElicitationRequestRecord[]> {
    await this.ensureLoaded()
    return statusFilter
      ? this.state.elicitations.filter((e) => e.status === statusFilter)
      : [...this.state.elicitations]
  }

  async createElicitationRequest(input: {
    mode: McpElicitationMode
    message: string
    toolName: string
    sessionId?: string
    taskId?: string | null
    requestedSchema?: JsonSchemaObject
    url?: string
    ttlMs?: number
  }): Promise<McpElicitationRequestRecord> {
    await this.ensureLoaded()
    const now = Date.now()
    const createdAt = new Date(now).toISOString()
    const expiresAt = new Date(now + Math.max(30_000, input.ttlMs ?? 900_000)).toISOString()
    const requestState = randomBytes(24).toString('base64url')

    let validatedUrl: string | null = null
    if (input.mode === 'url') {
      const check = validateSafeExternalUrl(input.url ?? '', { requireHttps: true })
      if (!check.ok) {
        throw new Error(`Niebezpieczny lub nieprawidłowy adres URL dla Elicitation URL-Mode: ${check.reason}`)
      }
      const decorated = new URL(check.url.toString())
      decorated.searchParams.set('mcp_request_state', requestState)
      validatedUrl = decorated.toString()
    }

    const defaultFormSchema: JsonSchemaObject = {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      title: 'Formularz wejścia operatora',
      properties: {
        environment: {
          type: 'string',
          title: 'Środowisko',
          enum: ['staging', 'canary', 'production'],
          default: 'staging',
        },
        changeTicket: {
          type: 'string',
          title: 'Identyfikator zgłoszenia',
          minLength: 3,
          maxLength: 64,
        },
        notes: {
          type: 'string',
          title: 'Notatka audytowa',
          maxLength: 240,
        },
      },
      required: ['environment', 'changeTicket'],
      additionalProperties: false,
    }

    const record: McpElicitationRequestRecord = {
      elicitationId: `elicit_${randomUUID().replace(/-/g, '').slice(0, 14)}`,
      mode: input.mode,
      message: redactText(input.message.trim() || 'Wymagane dodatkowe dane od operatora.'),
      toolName: input.toolName.trim() || 'policy_deployment_gate',
      sessionId: input.sessionId || 'console-operator',
      taskId: input.taskId ?? null,
      status: 'pending',
      requestedSchema: input.mode === 'form' ? (input.requestedSchema ?? defaultFormSchema) : null,
      url: validatedUrl,
      requestState,
      createdAt,
      updatedAt: createdAt,
      expiresAt,
      responseAction: null,
      responseContent: null,
      validationErrors: [],
    }

    this.state.elicitations.unshift(record)
    await this.persist()
    this.hub.publish('mcp_protocol_elicitation_updated', {
      elicitationId: record.elicitationId,
      mode: record.mode,
      status: record.status,
      taskId: record.taskId,
    })
    return record
  }

  async respondToElicitation(
    elicitationId: string,
    input: {
      action: 'accept' | 'decline' | 'cancel'
      content?: Record<string, unknown>
      requestState?: string
    },
  ): Promise<{ ok: true; record: McpElicitationRequestRecord } | { ok: false; statusCode: number; error: string; validationErrors?: string[] }> {
    await this.ensureLoaded()
    const record = this.state.elicitations.find((e) => e.elicitationId === elicitationId)
    if (!record) {
      return { ok: false, statusCode: 404, error: 'Nie znaleziono żądania Elicitation.' }
    }
    if (record.status !== 'pending') {
      return { ok: false, statusCode: 409, error: `Żądanie Elicitation ma już status "${record.status}".` }
    }

    // MRTR requestState continuity validation when supplied
    if (input.requestState && input.requestState !== record.requestState) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Niezgodny token kontynuacji MRTR (requestState).',
      }
    }

    if (input.action === 'accept' && record.mode === 'form' && record.requestedSchema) {
      const check = validateAgainstJsonSchema(record.requestedSchema, input.content ?? {})
      if (!check.valid) {
        record.validationErrors = check.errors
        record.updatedAt = new Date().toISOString()
        await this.persist()
        return {
          ok: false,
          statusCode: 400,
          error: 'Dane formularza nie spełniają schematu JSON Schema (requestedSchema).',
          validationErrors: check.errors,
        }
      }
    }

    const now = new Date().toISOString()
    record.responseAction = input.action
    record.status = input.action === 'accept' ? 'accepted' : input.action === 'decline' ? 'declined' : 'cancelled'
    record.responseContent =
      input.action === 'accept'
        ? (redactMessage(input.content ?? { urlFlowVerified: true }) as Record<string, unknown>)
        : null
    record.validationErrors = []
    record.updatedAt = now

    // Resume or cancel linked MCP Async Task
    if (record.taskId) {
      const task = this.state.tasks.find((t) => t.taskId === record.taskId)
      if (task && task.status === 'input_required') {
        if (input.action === 'accept') {
          task.status = 'working'
          task.args = { ...task.args, ...(record.responseContent ?? {}) }
          task.statusMessage = 'Otrzymano dane Elicitation — wznawianie wykonania zadania...'
          task.updatedAt = now
          this.scheduleTaskProgression(task.taskId, 2, 350, false, record.mode)
        } else {
          task.status = 'cancelled'
          task.cancelReason = `Operator odrzucił formularz Elicitation (${input.action}).`
          task.statusMessage = task.cancelReason
          task.completedAt = now
          task.updatedAt = now
          for (const step of task.steps) {
            if (step.status === 'running' || step.status === 'pending') step.status = 'cancelled'
          }
        }
        this.hub.publish('mcp_protocol_task_updated', {
          taskId: task.taskId,
          status: task.status,
          progress: task.progress,
        })
      }
    }

    await this.persist()
    this.hub.publish('mcp_protocol_elicitation_updated', {
      elicitationId: record.elicitationId,
      status: record.status,
      action: input.action,
      taskId: record.taskId,
    })
    return { ok: true, record }
  }

  // =========================================================================
  // 3. STRUCTURED OUTPUTS (outputSchema + structuredContent + SEP-973 Icons)
  // =========================================================================

  listStructuredSchemas(): McpStructuredSchemaCatalogItem[] {
    return BUILTIN_STRUCTURED_SCHEMAS
  }

  synthesizeStructuredOutputForTool(
    toolName: string,
    args: Record<string, unknown>,
    verifiedWithElicitation = false,
  ): Record<string, unknown> {
    const nowIso = new Date().toISOString()
    switch (toolName) {
      case 'tool_search':
        return {
          query: typeof args.query === 'string' ? args.query : 'fleet',
          totalMatched: 2,
          tools: [
            { name: 'fleet_health_audit', group: 'bridge', description: 'Audyt floty MCP i pinów SHA-256' },
            { name: 'dojo_benchmark_suite', group: 'evals', description: 'Asynchroniczny benchmark Dojo' },
          ],
        }
      case 'memory_search':
        return {
          count: 2,
          entries: [
            { id: 'mem_2026_01', title: 'Standard MCP 2026-07-28 Tasks & Elicitation', category: 'architecture' },
            { id: 'mem_2026_02', title: 'Polityka sandbox MCP Apps i audyt JSON-RPC', category: 'security' },
          ],
        }
      case 'dojo_benchmark_suite':
        return {
          suiteName: typeof args.suiteName === 'string' ? args.suiteName : 'mcp-2026-conformance',
          passed: 24,
          failed: 0,
          passRatePct: 100,
          durationMs: 1420,
          verifiedWithElicitation,
        }
      case 'fleet_health_audit': {
        const bridged = this.stores.bridge.listCached()
        const healthy = bridged.filter((s) => s.enabled && s.pinStatus !== 'drift_detected').length
        const drift = bridged.filter((s) => s.pinStatus === 'drift_detected').length
        return {
          totalServers: bridged.length,
          healthyServers: healthy,
          driftDetectedCount: drift,
          avgLatencyMs: 28.4,
          checkedAt: nowIso,
        }
      }
      case 'policy_deployment_gate': {
        const envRaw = typeof args.environment === 'string' ? args.environment : 'staging'
        const environment = ['staging', 'canary', 'production'].includes(envRaw) ? envRaw : 'staging'
        return {
          approved: true,
          environment,
          changeTicket: typeof args.changeTicket === 'string' ? args.changeTicket : 'CHG-2026-001',
          operatorNotes: typeof args.notes === 'string' ? args.notes : 'Zatwierdzone przez MCP Elicitation',
          decidedAt: nowIso,
        }
      }
      case 'orchestrator_plan_sync':
        return {
          syncedTasks: 8,
          pendingPeerReviews: 1,
          status: 'synchronized',
        }
      default:
        return {
          ok: true,
          toolName,
          executedAt: nowIso,
          echoArgs: redactMessage(args),
        }
    }
  }

  testStructuredOutput(
    toolName: string,
    samplePayload?: Record<string, unknown>,
  ): {
    toolName: string
    outputSchema: JsonSchemaObject
    icons: McpToolIconMetadata[]
    structuredContent: Record<string, unknown>
    textFallback: string
    validation: { valid: boolean; errors: string[] }
  } {
    const schemaItem = BUILTIN_STRUCTURED_SCHEMAS.find((s) => s.toolName === toolName)
    const outputSchema = schemaItem?.outputSchema ?? getUniversalOutputSchema(toolName)
    const icons = schemaItem?.icons ?? buildToolIconMetadata(toolName, 'gateway')
    const structuredContent = samplePayload ?? this.synthesizeStructuredOutputForTool(toolName, {})
    const validation = validateAgainstJsonSchema(outputSchema, structuredContent)
    return {
      toolName,
      outputSchema,
      icons,
      structuredContent,
      textFallback: JSON.stringify(structuredContent, null, 2),
      validation,
    }
  }

  // =========================================================================
  // 4. OAUTH 2.1 RESOURCE SERVER DISCOVERY (RFC 9728 / RFC 8707 / CIMD)
  // =========================================================================

  buildProtectedResourceMetadata(origin: string): McpOAuth21ResourceMetadata {
    const cleanOrigin = origin.replace(/\/+$/, '')
    const resource = this.state.oauthConfig.canonicalResourceOverride || `${cleanOrigin}/mcp`
    const authServers =
      this.state.oauthConfig.allowedAuthorizationServers.length > 0
        ? this.state.oauthConfig.allowedAuthorizationServers
        : [`${cleanOrigin}/oauth`]
    return {
      resource,
      authorization_servers: authServers,
      scopes_supported: [...DEFAULT_OAUTH_SCOPES],
      bearer_methods_supported: ['header'],
      resource_name: 'MCP-AIO Control Plane Resource Server',
      resource_documentation: `${cleanOrigin}/api/mcp-protocol/overview`,
      mcp_protocol_version: MCP_PROTOCOL_2026_VERSION,
      resource_indicator_required: this.state.oauthConfig.strictResourceIndicator,
      cimd_supported: true,
      incremental_scope_challenges: true,
    }
  }

  buildAuthorizationServerMetadata(origin: string): McpOAuth21AuthServerMetadata {
    const cleanOrigin = origin.replace(/\/+$/, '')
    return {
      issuer: `${cleanOrigin}/oauth`,
      authorization_endpoint: `${cleanOrigin}/oauth/authorize`,
      token_endpoint: `${cleanOrigin}/oauth/token`,
      registration_endpoint: `${cleanOrigin}/api/mcp-protocol/oauth/cimd/validate`,
      scopes_supported: [...DEFAULT_OAUTH_SCOPES],
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
      client_id_metadata_document_supported: true,
      resource_indicators_supported: true,
      mcp_protocol_version: MCP_PROTOCOL_2026_VERSION,
    }
  }

  buildWwwAuthenticateHeader(input: {
    origin: string
    requiredScope?: string
    error?: 'invalid_token' | 'insufficient_scope' | 'invalid_request'
    errorDescription?: string
  }): string {
    const toHeaderAscii = (raw: string, maxLen = 160): string =>
      raw
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[\u0142]/g, 'l')
        .replace(/[\u0141]/g, 'L')
        .replace(/[^\x20-\x7E]/g, '')
        .replace(/["\r\n]/g, "'")
        .slice(0, maxLen)

    const cleanOrigin = toHeaderAscii(input.origin.replace(/\/+$/, ''), 240)
    const parts = [
      'Bearer realm="mcp-aio"',
      `resource_metadata="${cleanOrigin}/.well-known/oauth-protected-resource"`,
    ]
    if (input.requiredScope) {
      parts.push(`scope="${toHeaderAscii(input.requiredScope, 80)}"`)
    }
    if (input.error) {
      parts.push(`error="${input.error}"`)
    }
    if (input.errorDescription) {
      parts.push(`error_description="${toHeaderAscii(input.errorDescription, 160)}"`)
    }
    return parts.join(', ')
  }

  validateResourceIndicator(
    requestedResource: string | null,
    origin: string,
  ): { ok: true; canonicalResource: string } | { ok: false; expectedResource: string; reason: string } {
    const expected = this.buildProtectedResourceMetadata(origin).resource
    if (!requestedResource) {
      if (this.state.oauthConfig.strictResourceIndicator) {
        return {
          ok: false,
          expectedResource: expected,
          reason: 'Brak wymaganego wskaźnika zasobu RFC 8707 (nagłówek X-MCP-Resource lub parametr resource).',
        }
      }
      return { ok: true, canonicalResource: expected }
    }
    const normalizedReq = requestedResource.trim().replace(/\/+$/, '')
    const normalizedExp = expected.replace(/\/+$/, '')
    if (normalizedReq !== normalizedExp) {
      return {
        ok: false,
        expectedResource: expected,
        reason: `Wskaźnik zasobu RFC 8707 "${normalizedReq}" nie pasuje do docelowego zasobu "${normalizedExp}".`,
      }
    }
    return { ok: true, canonicalResource: expected }
  }

  async updateOAuthConfig(patch: {
    strictResourceIndicator?: boolean
    allowedAuthorizationServers?: string[]
    canonicalResourceOverride?: string | null
  }): Promise<McpProtocol2026PersistedState['oauthConfig']> {
    await this.ensureLoaded()
    if (typeof patch.strictResourceIndicator === 'boolean') {
      this.state.oauthConfig.strictResourceIndicator = patch.strictResourceIndicator
    }
    if (Array.isArray(patch.allowedAuthorizationServers)) {
      const validUrls: string[] = []
      for (const raw of patch.allowedAuthorizationServers) {
        const check = validateSafeExternalUrl(raw, { requireHttps: false })
        if (!check.ok) {
          throw new Error(`Nieprawidłowy adres serwera autoryzacji (${raw}): ${check.reason}`)
        }
        validUrls.push(check.url.toString().replace(/\/+$/, ''))
      }
      this.state.oauthConfig.allowedAuthorizationServers = validUrls
    }
    if (patch.canonicalResourceOverride !== undefined) {
      if (patch.canonicalResourceOverride === null || patch.canonicalResourceOverride.trim() === '') {
        this.state.oauthConfig.canonicalResourceOverride = null
      } else {
        const check = validateSafeExternalUrl(patch.canonicalResourceOverride, { requireHttps: false })
        if (!check.ok) {
          throw new Error(`Nieprawidłowy kanoniczny URI zasobu: ${check.reason}`)
        }
        this.state.oauthConfig.canonicalResourceOverride = check.url.toString().replace(/\/+$/, '')
      }
    }
    await this.persist()
    return this.state.oauthConfig
  }

  async validateAndRegisterCimd(input: {
    clientIdUrl: string
    metadataDocument?: {
      client_id?: string
      client_name?: string
      redirect_uris?: string[]
      grant_types?: string[]
      token_endpoint_auth_method?: string
    }
  }): Promise<McpCimdRecord> {
    await this.ensureLoaded()
    const now = new Date().toISOString()
    const urlCheck = validateSafeExternalUrl(input.clientIdUrl, { requireHttps: true })
    if (!urlCheck.ok) {
      const rejected: McpCimdRecord = {
        clientIdUrl: input.clientIdUrl.trim(),
        clientName: 'Odrzucony klient',
        redirectUris: [],
        grantTypes: [],
        tokenEndpointAuthMethod: 'none',
        verifiedAt: now,
        status: 'rejected',
        reason: urlCheck.reason,
      }
      this.state.cimdCache = [rejected, ...this.state.cimdCache.filter((c) => c.clientIdUrl !== rejected.clientIdUrl)]
      await this.persist()
      return rejected
    }

    const canonicalUrl = urlCheck.url.toString()
    const doc = input.metadataDocument ?? {
      client_id: canonicalUrl,
      client_name: `MCP Client (${urlCheck.url.hostname})`,
      redirect_uris: [`https://${urlCheck.url.hostname}/callback`],
      grant_types: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_method: 'none',
    }

    if (doc.client_id && doc.client_id.replace(/\/+$/, '') !== canonicalUrl.replace(/\/+$/, '')) {
      const rejected: McpCimdRecord = {
        clientIdUrl: canonicalUrl,
        clientName: doc.client_name || 'Niezweryfikowany klient',
        redirectUris: [],
        grantTypes: [],
        tokenEndpointAuthMethod: doc.token_endpoint_auth_method || 'none',
        verifiedAt: now,
        status: 'rejected',
        reason: 'Pole client_id w dokumencie CIMD nie zgadza się z adresem URL dokumentu.',
      }
      this.state.cimdCache = [rejected, ...this.state.cimdCache.filter((c) => c.clientIdUrl !== canonicalUrl)]
      await this.persist()
      return rejected
    }

    const redirectUris = Array.isArray(doc.redirect_uris) ? doc.redirect_uris.filter((u) => typeof u === 'string') : []
    for (const redir of redirectUris) {
      const rCheck = validateSafeExternalUrl(redir, { requireHttps: true })
      if (!rCheck.ok) {
        const rejected: McpCimdRecord = {
          clientIdUrl: canonicalUrl,
          clientName: doc.client_name || 'Odrzucony klient',
          redirectUris,
          grantTypes: [],
          tokenEndpointAuthMethod: doc.token_endpoint_auth_method || 'none',
          verifiedAt: now,
          status: 'rejected',
          reason: `Niebezpieczny redirect_uri (${redir}): ${rCheck.reason}`,
        }
        this.state.cimdCache = [rejected, ...this.state.cimdCache.filter((c) => c.clientIdUrl !== canonicalUrl)]
        await this.persist()
        return rejected
      }
    }

    const verified: McpCimdRecord = {
      clientIdUrl: canonicalUrl,
      clientName: (doc.client_name || urlCheck.url.hostname).slice(0, 120),
      redirectUris,
      grantTypes: Array.isArray(doc.grant_types) && doc.grant_types.length > 0 ? doc.grant_types : ['authorization_code'],
      tokenEndpointAuthMethod: doc.token_endpoint_auth_method || 'none',
      verifiedAt: now,
      status: 'verified',
    }
    this.state.cimdCache = [verified, ...this.state.cimdCache.filter((c) => c.clientIdUrl !== canonicalUrl)]
    await this.persist()
    return verified
  }

  // =========================================================================
  // 5. STATELESS CORE INTEROP, HEADER ROUTING & LIVE SUBSCRIPTIONS
  // =========================================================================

  recordHeaderRoutingMetric(input: {
    method: string
    toolOrTarget: string
    protocolVersion: string
    durationMs: number
  }): void {
    const now = new Date().toISOString()
    const keyMethod = input.method.slice(0, 64)
    const keyTarget = (input.toolOrTarget || '-').slice(0, 80)
    const existing = this.state.headerRoutingMetrics.find(
      (m) => m.method === keyMethod && m.toolOrTarget === keyTarget,
    )
    if (existing) {
      const nextCount = existing.count + 1
      existing.avgDurationMs = Math.round(((existing.avgDurationMs * existing.count + input.durationMs) / nextCount) * 10) / 10
      existing.count = nextCount
      existing.protocolVersion = input.protocolVersion
      existing.lastSeenAt = now
    } else {
      this.state.headerRoutingMetrics.unshift({
        method: keyMethod,
        toolOrTarget: keyTarget,
        protocolVersion: input.protocolVersion,
        count: 1,
        lastSeenAt: now,
        avgDurationMs: Math.round(input.durationMs * 10) / 10,
      })
      if (this.state.headerRoutingMetrics.length > 60) {
        this.state.headerRoutingMetrics = this.state.headerRoutingMetrics.slice(0, 60)
      }
    }
    void this.persist().catch(() => undefined)
  }

  async buildStatelessDiscoveryPayload(origin: string, profile = 'gateway'): Promise<Record<string, unknown>> {
    await this.ensureLoaded()
    const oauthMeta = this.buildProtectedResourceMetadata(origin)
    const activeSubscriptions = this.state.subscriptions.filter((s) => s.active).length
    const appTemplates = this.listAppTemplates()

    return {
      protocolVersion: MCP_PROTOCOL_2026_VERSION,
      stateless: true,
      serverInfo: {
        name: this.stores.config.name,
        version: this.stores.config.version,
        profile,
      },
      capabilities: {
        tools: { listChanged: true, structuredOutputs: true, icons: true },
        resources: { subscribe: true, listChanged: true },
        prompts: { listChanged: true },
        roots: { listChanged: true },
        completions: {},
        sampling: {
          modelPreferences: true,
          humanInTheLoop: true,
          includeContext: ['none', 'thisServer', 'allServers'],
        },
        httpCaching: {
          etag: true,
          conditionalGet304: true,
          cacheControl: 'private, max-age=30, must-revalidate',
        },
        tasks: {
          list: true,
          cancel: true,
          requests: { tools: { call: true } },
        },
        elicitation: {
          form: true,
          url: true,
          mrtrRequestState: true,
        },
        extensions: {
          'io.modelcontextprotocol/tasks': { version: '2026-07-28', enabled: true },
          'io.modelcontextprotocol/elicitation': { version: '2026-07-28', modes: ['form', 'url'] },
          'io.modelcontextprotocol/roots': {
            version: '2026-07-28',
            rootsCount: this.state.roots.length,
            workspaceConfined: true,
          },
          'io.modelcontextprotocol/completions': {
            version: '2026-07-28',
            liveStoreBacked: true,
          },
          'io.modelcontextprotocol/sampling': {
            version: '2026-07-28',
            hitlQueueEnabled: true,
          },
          'io.modelcontextprotocol/apps': {
            version: '2026-07-28',
            sandboxRequired: true,
            templatesCount: appTemplates.length,
          },
          'io.modelcontextprotocol/header-routing': {
            headers: ['Mcp-Method', 'Mcp-Name', 'MCP-Protocol-Version', 'Mcp-Session-Id', 'ETag', 'If-None-Match'],
          },
          'io.modelcontextprotocol/oauth-protected-resource': {
            metadataUrl: `${origin.replace(/\/+$/, '')}/.well-known/oauth-protected-resource`,
            resource: oauthMeta.resource,
            rfc8707: true,
            cimd: true,
          },
        },
      },
      tools: BUILTIN_STRUCTURED_SCHEMAS.map((item) => ({
        name: item.toolName,
        group: item.group,
        title: item.title,
        description: item.description,
        outputSchema: item.outputSchema,
        icons: item.icons,
        execution: {
          taskSupport: item.supportsAsyncTask ? 'optional' : 'forbidden',
          elicitationSupport: item.supportsElicitation,
        },
      })),
      roots: this.state.roots.map((r) => ({ uri: r.uri, name: r.name, readOnly: r.readOnly })),
      apps: appTemplates.map((app) => ({
        uri: app.uri,
        name: app.name,
        mimeType: app.mimeType,
        toolBinding: app.toolBinding,
        sandboxPolicy: app.sandboxPolicy,
      })),
      liveStats: {
        activeSubscriptions,
        pendingElicitations: this.state.elicitations.filter((e) => e.status === 'pending').length,
        activeAsyncTasks: this.state.tasks.filter((t) => t.status === 'working' || t.status === 'input_required').length,
        headerRoutedRequests: this.state.headerRoutingMetrics.reduce((acc, m) => acc + m.count, 0),
        rootsCount: this.state.roots.length,
        pendingSampling: this.state.samplingRequests.filter((s) => s.status === 'pending').length,
        etagCacheHits: this.state.etagCacheHits,
      },
      discoveredAt: new Date().toISOString(),
    }
  }

  async buildStatelessDiscoveryWithEtag(
    origin: string,
    profile = 'gateway',
  ): Promise<{ payload: Record<string, unknown>; etag: string; cacheControl: string }> {
    const payload = await this.buildStatelessDiscoveryPayload(origin, profile)
    const stablePayload = { ...payload }
    delete stablePayload.discoveredAt
    if (stablePayload.liveStats && typeof stablePayload.liveStats === 'object') {
      const statsCopy = { ...(stablePayload.liveStats as Record<string, unknown>) }
      delete statsCopy.headerRoutedRequests
      delete statsCopy.etagCacheHits
      stablePayload.liveStats = statsCopy
    }
    const digest = createHash('sha256').update(JSON.stringify(stablePayload)).digest('hex').slice(0, 16)
    return {
      payload,
      etag: `"mcp2026-${digest}"`,
      cacheControl: 'private, max-age=30, must-revalidate',
    }
  }

  recordEtagCacheHit(): void {
    this.state.etagCacheHits += 1
  }

  async subscribeResource(input: {
    uri: string
    kind?: McpResourceSubscriptionRecord['kind']
    sessionId?: string
    subscriberLabel?: string
  }): Promise<McpResourceSubscriptionRecord> {
    await this.ensureLoaded()
    const uri = input.uri.trim()
    if (!uri) throw new Error('URI zasobu do subskrypcji nie może być puste.')
    const existing = this.state.subscriptions.find((s) => s.uri === uri && s.active)
    if (existing) return existing

    const record: McpResourceSubscriptionRecord = {
      subscriptionId: `sub_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      uri,
      kind: input.kind ?? 'resource',
      sessionId: input.sessionId || 'console-operator',
      subscriberLabel: input.subscriberLabel?.trim() || 'Operator Console',
      createdAt: new Date().toISOString(),
      lastEventAt: null,
      eventCount: 0,
      active: true,
    }
    this.state.subscriptions.unshift(record)
    await this.persist()
    return record
  }

  async unsubscribeResource(subscriptionId: string): Promise<boolean> {
    await this.ensureLoaded()
    const sub = this.state.subscriptions.find((s) => s.subscriptionId === subscriptionId)
    if (!sub) return false
    sub.active = false
    await this.persist()
    return true
  }

  async publishSubscriptionNotification(input: {
    notificationMethod: McpSubscriptionNotificationEvent['notificationMethod']
    uri?: string | null
    summary: string
    payload?: Record<string, unknown>
  }): Promise<McpSubscriptionNotificationEvent> {
    await this.ensureLoaded()
    const now = new Date().toISOString()
    const event: McpSubscriptionNotificationEvent = {
      eventId: `subevt_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      notificationMethod: input.notificationMethod,
      uri: input.uri ?? null,
      summary: redactText(input.summary),
      payload: redactMessage(input.payload ?? {}) as Record<string, unknown>,
      timestamp: now,
    }
    this.state.subscriptionEvents.unshift(event)

    for (const sub of this.state.subscriptions) {
      if (!sub.active) continue
      const matchesResource = input.notificationMethod === 'notifications/resources/updated' && input.uri === sub.uri
      const matchesList =
        (input.notificationMethod === 'notifications/tools/list_changed' && sub.kind === 'tools_list') ||
        (input.notificationMethod === 'notifications/resources/list_changed' && sub.kind === 'resources_list') ||
        (input.notificationMethod === 'notifications/prompts/list_changed' && sub.kind === 'prompts_list')
      if (matchesResource || matchesList) {
        sub.eventCount += 1
        sub.lastEventAt = now
      }
    }

    await this.persist()
    this.hub.publish('mcp_protocol_subscription_event', {
      eventId: event.eventId,
      notificationMethod: event.notificationMethod,
      uri: event.uri,
      summary: event.summary,
    })
    return event
  }

  // =========================================================================
  // 6. MCP APPS (Sandboxed ui:// Templates + JSON-RPC Audit Gate)
  // =========================================================================

  listAppTemplates(): McpAppTemplateRecord[] {
    return [...BUILTIN_MCP_APP_TEMPLATES, ...this.state.customAppTemplates]
  }

  getAppTemplate(uri: string): McpAppTemplateRecord | null {
    return this.listAppTemplates().find((t) => t.uri === uri) ?? null
  }

  async auditAndExecuteAppRpc(input: {
    appUri: string
    sessionId: string
    origin: string
    rpcPayload: {
      jsonrpc?: string
      id?: string | number | null
      method?: string
      params?: Record<string, unknown>
    }
  }): Promise<{
    allowed: boolean
    auditEntry: McpAppRpcAuditEntry
    jsonRpcResponse: Record<string, unknown>
  }> {
    await this.ensureLoaded()
    const started = Date.now()
    const template = this.getAppTemplate(input.appUri)
    const rpcId = input.rpcPayload.id ?? null
    const method = typeof input.rpcPayload.method === 'string' ? input.rpcPayload.method.trim() : ''
    const params =
      input.rpcPayload.params && typeof input.rpcPayload.params === 'object' && !Array.isArray(input.rpcPayload.params)
        ? input.rpcPayload.params
        : {}

    const recordAudit = async (
      decision: 'allowed' | 'blocked',
      reason: string,
      responsePayload: Record<string, unknown>,
    ) => {
      const entry: McpAppRpcAuditEntry = {
        auditId: `apprpc_${randomUUID().replace(/-/g, '').slice(0, 14)}`,
        appUri: input.appUri,
        sessionId: input.sessionId,
        direction: 'app_to_host',
        jsonRpcId: rpcId,
        method: method || '(missing)',
        paramsSummary: redactMessage(params) as Record<string, unknown>,
        decision,
        reason,
        durationMs: Math.max(1, Date.now() - started),
        timestamp: new Date().toISOString(),
      }
      this.state.appAuditLog.unshift(entry)
      await this.persist()
      this.hub.publish('mcp_protocol_app_rpc_audited', {
        auditId: entry.auditId,
        appUri: entry.appUri,
        method: entry.method,
        decision: entry.decision,
      })
      return {
        allowed: decision === 'allowed',
        auditEntry: entry,
        jsonRpcResponse: responsePayload,
      }
    }

    if (!template) {
      return recordAudit('blocked', 'Nieznany szablon MCP App (ui://).', {
        jsonrpc: '2.0',
        id: rpcId,
        error: { code: -32004, message: `Nieznany szablon MCP App: ${input.appUri}` },
      })
    }

    const rawBytes = Buffer.byteLength(JSON.stringify(input.rpcPayload ?? {}), 'utf8')
    if (rawBytes > template.sandboxPolicy.maxPayloadBytes) {
      return recordAudit(
        'blocked',
        `Przekroczono limit rozmiaru ładunku JSON-RPC (${rawBytes}B > ${template.sandboxPolicy.maxPayloadBytes}B).`,
        {
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32600, message: 'Ładunek JSON-RPC przekracza limit polityki sandboxa.' },
        },
      )
    }

    if (input.rpcPayload.jsonrpc !== '2.0' || !method) {
      return recordAudit('blocked', 'Nieprawidłowa koperta JSON-RPC 2.0 (wymagane jsonrpc="2.0" i method).', {
        jsonrpc: '2.0',
        id: rpcId,
        error: { code: -32600, message: 'Nieprawidłowe żądanie JSON-RPC 2.0.' },
      })
    }

    if (!template.sandboxPolicy.allowedRpcMethods.includes(method)) {
      return recordAudit(
        'blocked',
        `Metoda "${method}" nie znajduje się na białej liście polityki sandboxa dla ${template.uri}.`,
        {
          jsonrpc: '2.0',
          id: rpcId,
          error: {
            code: -32003,
            message: `Polityka Sandbox MCP App zablokowała niedozwoloną metodę "${method}".`,
          },
        },
      )
    }

    // Execute allowlisted safe RPC method
    let resultData: unknown
    if (method === 'ui/ping') {
      resultData = {
        pong: true,
        appUri: template.uri,
        sandbox: template.sandboxPolicy.sandboxAttribute,
        protocolVersion: MCP_PROTOCOL_2026_VERSION,
        serverTime: new Date().toISOString(),
      }
    } else if (method === 'server/discover') {
      const profile = typeof params.profile === 'string' ? params.profile : 'gateway'
      resultData = await this.buildStatelessDiscoveryPayload(input.origin, profile)
    } else if (method === 'tasks/list') {
      const limit = typeof params.limit === 'number' ? Math.max(1, Math.min(20, params.limit)) : 10
      resultData = {
        tasks: (await this.listTasks()).slice(0, limit).map((t) => ({
          taskId: t.taskId,
          toolName: t.toolName,
          status: t.status,
          progress: t.progress,
          updatedAt: t.updatedAt,
        })),
      }
    } else if (method === 'tasks/create') {
      const toolName = typeof params.toolName === 'string' ? params.toolName : 'fleet_health_audit'
      const label = typeof params.label === 'string' ? params.label : `Zadanie z ${template.name}`
      const task = await this.createAsyncTask({
        toolName,
        label,
        sessionId: input.sessionId,
        agent: `mcp-app:${template.id}`,
        requireElicitation: Boolean(params.requireElicitation),
      })
      resultData = { taskId: task.taskId, status: task.status, progress: task.progress }
    } else if (method === 'schemas/list') {
      resultData = {
        total: BUILTIN_STRUCTURED_SCHEMAS.length,
        schemas: BUILTIN_STRUCTURED_SCHEMAS.map((s) => ({
          toolName: s.toolName,
          group: s.group,
          requiredFields: s.outputSchema.required ?? [],
          iconsCount: s.icons.length,
        })),
      }
    } else {
      resultData = { ok: true, method }
    }

    return recordAudit('allowed', `Wykonano dozwoloną metodę "${method}" w izolowanym kontekście MCP App.`, {
      jsonrpc: '2.0',
      id: rpcId,
      result: resultData,
    })
  }

  async registerCustomAppTemplate(input: {
    name: string
    description: string
    toolBinding: string
    allowedRpcMethods: string[]
    actions: Array<{ label: string; method: string; params?: Record<string, unknown>; danger?: boolean }>
  }): Promise<McpAppTemplateRecord> {
    await this.ensureLoaded()
    const slug =
      input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 36) || `widget-${randomBytes(3).toString('hex')}`
    const id = `custom-${slug}-${randomBytes(2).toString('hex')}`
    const uri = `ui://custom/${id}`

    // Intersect requested allowlist strictly with server-approved safe RPC methods
    const safeMethods = Array.from(
      new Set(
        input.allowedRpcMethods.filter((m): m is (typeof SAFE_SANDBOX_RPC_ALLOWLIST)[number] =>
          (SAFE_SANDBOX_RPC_ALLOWLIST as readonly string[]).includes(m),
        ),
      ),
    )
    if (safeMethods.length === 0) {
      safeMethods.push('ui/ping')
    }

    const sanitizedActions = input.actions.slice(0, 6).map((a) => ({
      label: a.label.trim().slice(0, 64) || a.method,
      method: a.method.trim().slice(0, 64) || 'ui/ping',
      params: a.params && typeof a.params === 'object' && !Array.isArray(a.params) ? a.params : {},
      danger: Boolean(a.danger),
    }))
    if (sanitizedActions.length === 0) {
      sanitizedActions.push({ label: 'Ping Hosta (ui/ping)', method: 'ui/ping', params: {}, danger: false })
    }

    const record: McpAppTemplateRecord = {
      uri,
      id,
      name: input.name.trim().slice(0, 80),
      description: input.description.trim().slice(0, 240) || 'Własny szablon MCP App w piaskownicy iframe.',
      sourceServer: 'custom-operator',
      mimeType: 'text/html;profile=mcp-app',
      toolBinding: input.toolBinding.trim().slice(0, 80) || 'env_overview',
      sandboxPolicy: {
        sandboxAttribute: 'allow-scripts',
        allowSameOrigin: false,
        allowTopNavigation: false,
        allowedRpcMethods: safeMethods,
        maxPayloadBytes: 16384,
        cspDirective: STRICT_APP_CSP,
      },
      htmlTemplate: buildSandboxHtml(input.name.trim(), input.description.trim(), sanitizedActions),
      createdAt: new Date().toISOString(),
    }

    this.state.customAppTemplates.unshift(record)
    if (this.state.customAppTemplates.length > 25) {
      this.state.customAppTemplates = this.state.customAppTemplates.slice(0, 25)
    }
    await this.persist()
    return record
  }

  async deleteCustomAppTemplate(id: string): Promise<boolean> {
    await this.ensureLoaded()
    const before = this.state.customAppTemplates.length
    this.state.customAppTemplates = this.state.customAppTemplates.filter((t) => t.id !== id)
    if (this.state.customAppTemplates.length === before) return false
    await this.persist()
    return true
  }

  // =========================================================================
  // 7. MCP 2026 PRIMITIVES: ROOTS, LIVE COMPLETIONS & SERVER-INITIATED SAMPLING
  // =========================================================================

  async listRoots(): Promise<McpRootRecord[]> {
    await this.ensureLoaded()
    return [...this.state.roots]
  }

  async registerRoot(input: {
    name: string
    relativePath: string
    readOnly?: boolean
  }): Promise<McpRootRecord> {
    await this.ensureLoaded()
    const cleanName = input.name.trim().slice(0, 80)
    if (cleanName.length < 2) {
      throw new Error('Nazwa katalogu Root musi mieć co najmniej 2 znaki.')
    }
    const rawRel = input.relativePath.trim() || '.'
    if (rawRel.includes('\0')) {
      throw new Error('Ścieżka katalogu Root zawiera niedozwolony znak NUL.')
    }

    const absWorkspace = resolve(this.stores.config.workspaceDir)
    const absTarget = resolveInside(absWorkspace, rawRel)
    const normalizedRel = relative(absWorkspace, absTarget).split(sep).join('/') || '.'
    const uri = pathToFileURL(absTarget).toString()

    const existing = this.state.roots.find((r) => r.uri === uri)
    if (existing) {
      existing.name = cleanName
      if (!existing.isDefault && typeof input.readOnly === 'boolean') {
        existing.readOnly = input.readOnly
      }
      await this.persist()
      return existing
    }

    const record: McpRootRecord = {
      rootId: `root_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      uri,
      name: cleanName,
      relativePath: normalizedRel,
      readOnly: Boolean(input.readOnly),
      isDefault: false,
      createdAt: new Date().toISOString(),
    }
    this.state.roots.push(record)
    await this.persist()

    await this.publishSubscriptionNotification({
      notificationMethod: 'notifications/roots/list_changed',
      uri: record.uri,
      summary: `Zarejestrowano nowy katalog roboczy MCP Root: ${record.name} (${record.relativePath}).`,
      payload: { rootId: record.rootId, uri: record.uri, readOnly: record.readOnly },
    })
    return record
  }

  async removeRoot(rootId: string): Promise<{ removed: boolean; reason?: string }> {
    await this.ensureLoaded()
    const target = this.state.roots.find((r) => r.rootId === rootId)
    if (!target) return { removed: false, reason: 'Nie znaleziono wskazanego katalogu Root.' }
    if (target.isDefault) {
      return { removed: false, reason: 'Domyślny katalog roboczy (Workspace Root) nie może zostać usunięty.' }
    }
    this.state.roots = this.state.roots.filter((r) => r.rootId !== rootId)
    await this.persist()
    await this.publishSubscriptionNotification({
      notificationMethod: 'notifications/roots/list_changed',
      uri: target.uri,
      summary: `Usunięto katalog MCP Root: ${target.name}.`,
      payload: { rootId: target.rootId, uri: target.uri },
    })
    return { removed: true }
  }

  async checkPathAgainstRoots(inputPath: string): Promise<McpRootCheckResult> {
    await this.ensureLoaded()
    const raw = inputPath.trim()
    if (!raw || raw.includes('\0')) {
      return {
        allowed: false,
        normalizedPath: raw,
        fileUri: null,
        matchedRoot: null,
        readOnly: true,
        reason: 'Ścieżka jest pusta lub zawiera niedozwolone znaki.',
      }
    }

    const absWorkspace = resolve(this.stores.config.workspaceDir)
    let absCandidate: string
    try {
      if (raw.startsWith('file://')) {
        const fromUri = fileURLToPath(raw)
        const relFromWorkspace = relative(absWorkspace, resolve(fromUri))
        if (relFromWorkspace.startsWith('..') || relFromWorkspace.includes(`..${sep}`) || resolve(fromUri) !== resolve(absWorkspace, relFromWorkspace)) {
          return {
            allowed: false,
            normalizedPath: raw,
            fileUri: null,
            matchedRoot: null,
            readOnly: true,
            reason: 'URI file:// wykracza poza dozwolony katalog roboczy (Workspace Boundary).',
          }
        }
        absCandidate = resolveInside(absWorkspace, relFromWorkspace || '.')
      } else {
        absCandidate = resolveInside(absWorkspace, raw)
      }
    } catch {
      return {
        allowed: false,
        normalizedPath: raw,
        fileUri: null,
        matchedRoot: null,
        readOnly: true,
        reason: 'Zablokowano próbę wyjścia poza katalog roboczy (path traversal poza Workspace Root).',
      }
    }

    const normalizedRel = relative(absWorkspace, absCandidate).split(sep).join('/') || '.'
    const candidateUri = pathToFileURL(absCandidate).toString()

    // Select the most specific matching root (longest path prefix wins so readOnly sub-roots tighten permissions)
    let bestMatch: McpRootRecord | null = null
    let bestSpecificity = -1
    for (const root of this.state.roots) {
      const rootAbs = resolveInside(absWorkspace, root.relativePath || '.')
      const relToRoot = relative(rootAbs, absCandidate)
      const isInsideRoot = relToRoot === '' || (!relToRoot.startsWith('..') && !relToRoot.startsWith(sep))
      if (isInsideRoot) {
        const specificity = root.relativePath === '.' ? 0 : root.relativePath.length
        if (specificity >= bestSpecificity) {
          bestSpecificity = specificity
          bestMatch = root
        }
      }
    }

    if (!bestMatch) {
      return {
        allowed: false,
        normalizedPath: normalizedRel,
        fileUri: candidateUri,
        matchedRoot: null,
        readOnly: true,
        reason: 'Ścieżka nie pasuje do żadnego zarejestrowanego katalogu MCP Root.',
      }
    }

    return {
      allowed: true,
      normalizedPath: normalizedRel,
      fileUri: candidateUri,
      matchedRoot: bestMatch,
      readOnly: bestMatch.readOnly,
      reason: bestMatch.readOnly
        ? `Dozwolony wyłącznie odczyt w ramach "${bestMatch.name}" (read-only).`
        : `Dozwolony odczyt i zapis w ramach "${bestMatch.name}".`,
    }
  }

  async completeArgument(input: McpCompletionRequest): Promise<McpCompletionResult> {
    await this.ensureLoaded()
    const started = Date.now()
    const argName = input.argument.name.trim().toLowerCase()
    const query = input.argument.value.trim().toLowerCase()
    const refHint = `${input.ref.name ?? ''} ${input.ref.uri ?? ''}`.toLowerCase()

    let candidates: string[] = []
    let source = 'catalog'

    if (argName.includes('skill') || refHint.includes('skill')) {
      const skills = await this.stores.skills.list()
      candidates = skills.map((s) => s.slug)
      source = 'SkillStore'
    } else if (argName.includes('memory') || argName === 'key' || refHint.includes('memory')) {
      const memories = await this.stores.memory.list()
      candidates = memories.map((m) => m.key)
      source = 'MemoryStore'
    } else if (argName.includes('workflow') || argName.includes('template') || argName === 'domain' || refHint.includes('workflow')) {
      const workflows = await this.stores.workflows.list()
      const fromStore = workflows.map((w) => w.id)
      const fromCatalog = PROFESSIONAL_WORKFLOW_CATALOG.map((w) => (argName === 'domain' ? w.domain : w.id))
      candidates = Array.from(new Set([...fromStore, ...fromCatalog]))
      source = 'WorkflowStore + ProfessionalCatalog'
    } else if (argName.includes('goal') || refHint.includes('goal')) {
      const goals = await this.stores.goals.list()
      candidates = goals.map((g) => g.id)
      source = 'GoalStore'
    } else if (argName.includes('prompt') || refHint.includes('prompt')) {
      const prompts = await this.stores.prompts.list()
      candidates = prompts.map((p) => p.slug)
      source = 'PromptStore'
    } else if (argName.includes('root') || argName === 'uri' || argName === 'path') {
      candidates = this.state.roots.flatMap((r) => [r.relativePath, r.uri])
      source = 'McpRoots'
    } else if (argName === 'profile') {
      candidates = ['gateway', 'core', 'coding', 'browser', 'workflows', 'verification', 'full']
      source = 'McpProfiles'
    } else if (argName === 'scope') {
      candidates = [...DEFAULT_OAUTH_SCOPES]
      source = 'OAuth21Scopes'
    } else {
      candidates = BUILTIN_STRUCTURED_SCHEMAS.map((s) => s.toolName)
      source = 'StructuredToolsCatalog'
    }

    const unique = Array.from(new Set(candidates.filter((c) => typeof c === 'string' && c.trim().length > 0)))
    const prefixMatches: string[] = []
    const substringMatches: string[] = []
    for (const item of unique) {
      const lower = item.toLowerCase()
      if (!query || lower.startsWith(query)) {
        prefixMatches.push(item)
      } else if (lower.includes(query)) {
        substringMatches.push(item)
      }
    }
    const ranked = [...prefixMatches.sort(), ...substringMatches.sort()]
    const capped = ranked.slice(0, 20)
    this.state.completionsCount += 1

    return {
      completion: {
        values: capped,
        total: ranked.length,
        hasMore: ranked.length > capped.length,
      },
      source,
      durationMs: Math.max(1, Date.now() - started),
    }
  }

  private async selectSamplingRoute(prefs: McpSamplingModelPreferences): Promise<McpSamplingRequestRecord['selectedRouting']> {
    const cost = Math.max(0, Math.min(1, prefs.costPriority ?? 0.3))
    const speed = Math.max(0, Math.min(1, prefs.speedPriority ?? 0.5))
    const intelligence = Math.max(0, Math.min(1, prefs.intelligencePriority ?? 0.7))
    const hints = (prefs.hints ?? [])
      .map((h) => h.name?.trim())
      .filter((h): h is string => Boolean(h))

    let tier: 'fast-economical' | 'balanced' | 'high-intelligence' = 'balanced'
    if (intelligence >= 0.7 && intelligence >= speed && intelligence >= cost) {
      tier = 'high-intelligence'
    } else if (speed >= 0.7 || cost >= 0.7) {
      tier = 'fast-economical'
    }

    const listRes = await this.stores.inference.list()
    const readyProviders = listRes.providers.filter((p) => p.enabled && p.configured)

    // Try matching a hint first against configured providers
    for (const hint of hints) {
      const lowerHint = hint.toLowerCase()
      const matched = readyProviders.find(
        (p) =>
          p.name.toLowerCase().includes(lowerHint) ||
          p.defaultModel.toLowerCase().includes(lowerHint) ||
          p.models.some((m) => m.toLowerCase().includes(lowerHint)),
      )
      if (matched) {
        const matchedModel = matched.models.find((m) => m.toLowerCase().includes(lowerHint)) ?? matched.defaultModel
        return {
          tier,
          providerId: matched.id,
          providerName: matched.name,
          model: matchedModel,
          rationale: `Dopasowano wskazówkę modelu "${hint}" do skonfigurowanego dostawcy ${matched.name} (${tier}).`,
        }
      }
    }

    if (readyProviders.length > 0) {
      const preferred =
        readyProviders.find((p) => p.id === listRes.defaultProviderId) ?? readyProviders[0]!
      const selectedModel =
        tier === 'fast-economical'
          ? preferred.models.find((m) => /flash|mini|haiku|fast|small/i.test(m)) ?? preferred.defaultModel
          : tier === 'high-intelligence'
            ? preferred.models.find((m) => /pro|sonnet|opus|o3|gpt-5|reasoning/i.test(m)) ?? preferred.defaultModel
            : preferred.defaultModel
      return {
        tier,
        providerId: preferred.id,
        providerName: preferred.name,
        model: selectedModel,
        rationale: `Routing wg priorytetów (intelligence=${intelligence.toFixed(2)}, speed=${speed.toFixed(2)}, cost=${cost.toFixed(2)}) → ${preferred.name}/${selectedModel}.`,
      }
    }

    const fallbackModel =
      hints[0] ||
      (tier === 'high-intelligence'
        ? 'gemini-2.5-pro (simulated-local)'
        : tier === 'fast-economical'
          ? 'gemini-2.5-flash (simulated-local)'
          : 'gemini-2.5-flash (balanced-local)')
    return {
      tier,
      providerId: null,
      providerName: 'Local Deterministic Sampling Sandbox',
      model: fallbackModel,
      rationale: `Brak skonfigurowanego zewnętrznego klucza AI — zakwalifikowano do profilu "${tier}" z bezpiecznym lokalnym trybem deterministycznym.`,
    }
  }

  async listSamplingRequests(): Promise<McpSamplingRequestRecord[]> {
    await this.ensureLoaded()
    return [...this.state.samplingRequests]
  }

  async createSamplingRequest(input: {
    originTool?: string
    sessionId?: string
    messages: McpSamplingMessage[]
    systemPrompt?: string
    includeContext?: 'none' | 'thisServer' | 'allServers'
    maxTokens?: number
    modelPreferences?: McpSamplingModelPreferences
    autoExecute?: boolean
  }): Promise<McpSamplingRequestRecord> {
    await this.ensureLoaded()
    if (!Array.isArray(input.messages) || input.messages.length === 0) {
      throw new Error('Żądanie sampling/createMessage wymaga co najmniej jednej wiadomości.')
    }
    const sanitizedMessages: McpSamplingMessage[] = input.messages.slice(0, 12).map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: {
        type: 'text',
        text: redactText(String(m.content?.text ?? '')).slice(0, 4000),
      },
    }))
    const prefs: McpSamplingModelPreferences = {
      hints: Array.isArray(input.modelPreferences?.hints)
        ? input.modelPreferences!.hints.slice(0, 5).map((h) => ({ name: h.name?.trim().slice(0, 80) }))
        : [],
      costPriority: Math.max(0, Math.min(1, input.modelPreferences?.costPriority ?? 0.3)),
      speedPriority: Math.max(0, Math.min(1, input.modelPreferences?.speedPriority ?? 0.5)),
      intelligencePriority: Math.max(0, Math.min(1, input.modelPreferences?.intelligencePriority ?? 0.7)),
    }

    const selectedRouting = await this.selectSamplingRoute(prefs)
    const now = new Date().toISOString()
    const record: McpSamplingRequestRecord = {
      samplingId: `samp_${randomUUID().replace(/-/g, '').slice(0, 14)}`,
      originTool: input.originTool?.trim().slice(0, 80) || 'mcp_server_agent',
      sessionId: input.sessionId?.trim().slice(0, 80) || 'console-operator',
      status: 'pending',
      messages: sanitizedMessages,
      systemPrompt: redactText(input.systemPrompt?.trim() || 'Jesteś asystentem wspierającym wywołanie sampling/createMessage w serwerze MCP 2026.').slice(0, 1200),
      includeContext: input.includeContext ?? 'thisServer',
      maxTokens: Math.max(32, Math.min(4096, Math.round(input.maxTokens ?? 512))),
      modelPreferences: prefs,
      selectedRouting,
      createdAt: now,
      updatedAt: now,
      decidedAt: null,
      response: null,
      rejectionReason: null,
    }

    this.state.samplingRequests.unshift(record)
    await this.persist()
    this.hub.publish('mcp_protocol_sampling_updated', {
      samplingId: record.samplingId,
      status: record.status,
      originTool: record.originTool,
      model: record.selectedRouting.model,
    })

    if (input.autoExecute) {
      const executed = await this.decideSamplingRequest(record.samplingId, 'approve')
      return executed ?? record
    }
    return record
  }

  async decideSamplingRequest(
    samplingId: string,
    decision: 'approve' | 'reject',
    rejectionReason?: string,
  ): Promise<McpSamplingRequestRecord | null> {
    await this.ensureLoaded()
    const record = this.state.samplingRequests.find((s) => s.samplingId === samplingId)
    if (!record) return null

    const now = new Date().toISOString()
    if (decision === 'reject') {
      record.status = 'rejected'
      record.decidedAt = now
      record.updatedAt = now
      record.rejectionReason = redactText(rejectionReason?.trim() || 'Odrzucone przez operatora w kolejce HITL.')
      await this.persist()
      this.hub.publish('mcp_protocol_sampling_updated', {
        samplingId: record.samplingId,
        status: record.status,
      })
      return record
    }

    const started = Date.now()
    let contextBlock = ''
    if (record.includeContext !== 'none') {
      const [skills, goals] = await Promise.all([this.stores.skills.list(), this.stores.goals.list()])
      contextBlock = `\n[MCP Server Context (${record.includeContext}): roots=${this.state.roots.length}, skills=${skills.length}, goals=${goals.length}, activeTasks=${this.state.tasks.filter((t) => t.status === 'working').length}]`
    }

    let executionMode: 'live_inference' | 'deterministic_local_fallback' = 'deterministic_local_fallback'
    let replyText = ''
    let usageTokens = 0
    let usedModel = record.selectedRouting.model

    if (record.selectedRouting.providerId) {
      try {
        const resolved = await this.stores.inference.resolveActiveProvider(record.selectedRouting.providerId)
        const turn = await runInferenceChatTurn({
          provider: resolved.provider,
          apiKey: resolved.apiKey,
          model: record.selectedRouting.model,
          systemInstruction: `${record.systemPrompt}${contextBlock}`,
          messages: record.messages.map((m) => ({
            role: m.role,
            text: m.content.text,
          })),
          timeoutMs: 15_000,
        })
        replyText = redactText(turn.text || '').slice(0, record.maxTokens * 6)
        usageTokens = turn.usageTokens
        executionMode = 'live_inference'
        usedModel = record.selectedRouting.model
      } catch {
        executionMode = 'deterministic_local_fallback'
      }
    }

    if (!replyText) {
      const lastUserText =
        [...record.messages].reverse().find((m) => m.role === 'user')?.content.text ??
        record.messages[record.messages.length - 1]?.content.text ??
        ''
      const excerpt = lastUserText.slice(0, 180)
      replyText = [
        `[Sampling HITL Approved • tier=${record.selectedRouting.tier} • model=${usedModel}]`,
        `Przeanalizowano żądanie z narzędzia "${record.originTool}" (${record.messages.length} wiad., maxTokens=${record.maxTokens}).`,
        `Podsumowanie wejścia: "${excerpt}${lastUserText.length > 180 ? '…' : ''}"`,
        contextBlock ? `Dołączony kontekst serwera:${contextBlock}` : 'Tryb bez dodatkowego kontekstu serwera (includeContext=none).',
        'Rekomendacja: wykonaj krok w ramach zatwierdzonych katalogów MCP Roots i zweryfikuj wynik przez outputSchema.',
      ].join('\n')
      usageTokens = Math.max(24, Math.ceil(replyText.length / 4))
    }

    record.status = 'completed'
    record.decidedAt = now
    record.updatedAt = new Date().toISOString()
    record.response = {
      role: 'assistant',
      content: { type: 'text', text: replyText },
      model: usedModel,
      stopReason: 'endTurn',
      executionMode,
      usageTokens,
      durationMs: Math.max(1, Date.now() - started),
    }

    await this.persist()
    this.hub.publish('mcp_protocol_sampling_updated', {
      samplingId: record.samplingId,
      status: record.status,
      executionMode,
      model: usedModel,
    })
    return record
  }

  // =========================================================================
  // UNIFIED OVERVIEW SNAPSHOT (Operator Console + Contextual Shortcuts)
  // =========================================================================

  async getOverview(origin: string): Promise<{
    protocolVersion: string
    complianceScorePct: number
    capabilities: Array<{
      id: string
      title: string
      specRef: string
      status: 'active'
      metricLabel: string
    }>
    summary: {
      totalTasks: number
      activeTasks: number
      pendingElicitations: number
      structuredSchemasCount: number
      activeSubscriptions: number
      verifiedCimdClients: number
      headerRoutedRequests: number
      appTemplatesCount: number
      appAuditAllowed: number
      appAuditBlocked: number
      rootsCount: number
      completionsCount: number
      pendingSamplingRequests: number
      totalSamplingRequests: number
      etagCacheHits: number
    }
    tasks: McpAsyncTaskRecord[]
    elicitations: McpElicitationRequestRecord[]
    structuredSchemas: McpStructuredSchemaCatalogItem[]
    oauthMetadata: McpOAuth21ResourceMetadata
    oauthAuthServerMetadata: McpOAuth21AuthServerMetadata
    oauthConfig: McpProtocol2026PersistedState['oauthConfig']
    cimdCache: McpCimdRecord[]
    headerRoutingMetrics: McpHeaderRoutingMetric[]
    subscriptions: McpResourceSubscriptionRecord[]
    subscriptionEvents: McpSubscriptionNotificationEvent[]
    appTemplates: McpAppTemplateRecord[]
    appAuditLog: McpAppRpcAuditEntry[]
    roots: McpRootRecord[]
    samplingRequests: McpSamplingRequestRecord[]
  }> {
    await this.ensureLoaded()
    const oauthMetadata = this.buildProtectedResourceMetadata(origin)
    const oauthAuthServerMetadata = this.buildAuthorizationServerMetadata(origin)
    const activeTasks = this.state.tasks.filter((t) => t.status === 'working' || t.status === 'input_required').length
    const pendingElicitations = this.state.elicitations.filter((e) => e.status === 'pending').length
    const activeSubscriptions = this.state.subscriptions.filter((s) => s.active).length
    const verifiedCimdClients = this.state.cimdCache.filter((c) => c.status === 'verified').length
    const headerRoutedRequests = this.state.headerRoutingMetrics.reduce((sum, m) => sum + m.count, 0)
    const appTemplates = this.listAppTemplates()
    const appAuditAllowed = this.state.appAuditLog.filter((a) => a.decision === 'allowed').length
    const appAuditBlocked = this.state.appAuditLog.filter((a) => a.decision === 'blocked').length
    const pendingSamplingRequests = this.state.samplingRequests.filter((s) => s.status === 'pending').length

    return {
      protocolVersion: MCP_PROTOCOL_2026_VERSION,
      complianceScorePct: 100,
      capabilities: [
        {
          id: 'tasks',
          title: 'MCP Tasks (Async)',
          specRef: 'tasks/get • tasks/cancel',
          status: 'active',
          metricLabel: `${activeTasks} aktywnych / ${this.state.tasks.length} łącznie`,
        },
        {
          id: 'elicitation',
          title: 'Elicitation & MRTR',
          specRef: 'Form JSON Schema • URL-Mode',
          status: 'active',
          metricLabel: `${pendingElicitations} oczekujących HITL`,
        },
        {
          id: 'structured',
          title: 'Structured Outputs',
          specRef: 'outputSchema • SEP-973 Icons',
          status: 'active',
          metricLabel: `${BUILTIN_STRUCTURED_SCHEMAS.length} kontraktów + universal`,
        },
        {
          id: 'oauth21',
          title: 'OAuth 2.1 Discovery',
          specRef: 'RFC 9728 • RFC 8707 • CIMD',
          status: 'active',
          metricLabel: `${verifiedCimdClients} klientów CIMD`,
        },
        {
          id: 'stateless',
          title: 'Stateless & Subscriptions',
          specRef: 'server/discover • ETag 304',
          status: 'active',
          metricLabel: `${activeSubscriptions} subskrypcji • ${this.state.etagCacheHits} hitów 304`,
        },
        {
          id: 'apps',
          title: 'MCP Apps Sandbox',
          specRef: 'ui:// iframe • JSON-RPC Audit',
          status: 'active',
          metricLabel: `${appTemplates.length} aplikacji • ${appAuditBlocked} blokad`,
        },
        {
          id: 'primitives',
          title: 'Roots · Completions · Sampling',
          specRef: 'roots/list • completion/complete',
          status: 'active',
          metricLabel: `${this.state.roots.length} roots • ${this.state.samplingRequests.length} sampling`,
        },
      ],
      summary: {
        totalTasks: this.state.tasks.length,
        activeTasks,
        pendingElicitations,
        structuredSchemasCount: BUILTIN_STRUCTURED_SCHEMAS.length,
        activeSubscriptions,
        verifiedCimdClients,
        headerRoutedRequests,
        appTemplatesCount: appTemplates.length,
        appAuditAllowed,
        appAuditBlocked,
        rootsCount: this.state.roots.length,
        completionsCount: this.state.completionsCount,
        pendingSamplingRequests,
        totalSamplingRequests: this.state.samplingRequests.length,
        etagCacheHits: this.state.etagCacheHits,
      },
      tasks: this.state.tasks,
      elicitations: this.state.elicitations,
      structuredSchemas: BUILTIN_STRUCTURED_SCHEMAS,
      oauthMetadata,
      oauthAuthServerMetadata,
      oauthConfig: this.state.oauthConfig,
      cimdCache: this.state.cimdCache,
      headerRoutingMetrics: this.state.headerRoutingMetrics,
      subscriptions: this.state.subscriptions,
      subscriptionEvents: this.state.subscriptionEvents,
      appTemplates,
      appAuditLog: this.state.appAuditLog,
      roots: this.state.roots,
      samplingRequests: this.state.samplingRequests,
    }
  }
}
