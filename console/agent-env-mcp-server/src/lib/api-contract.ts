import { createHash } from 'node:crypto'
import { isAbsolute, relative, resolve } from 'node:path'

import { inspectAgentHome, STORE_SCHEMA_VERSION } from '../store/schema.js'
import { MCP_PROFILE_IDS, TOOL_GROUPS } from '../tools/env.js'

export interface ToolDeprecationEntry {
  tool: string
  status: 'deprecated' | 'retired'
  sinceVersion: string
  removeAfterVersion: string | null
  replacement: string | null
  reason: string
}

export interface StoreContractDescriptor {
  id: string
  filename: string
  format: 'json' | 'jsonl' | 'markdown'
  schemaVersion: number
  description: string
}

export interface ContractToolEntry {
  name: string
  group: string
  deprecated: boolean
  deprecation: ToolDeprecationEntry | null
  requiredParams: string[]
  inputSchemaDigest: string
  inputSchema?: Record<string, unknown>
}

export interface StoreHomeAuditEntry {
  file: string
  kind: string
  from: number | null
  to: number
  action: string
}

export interface StoreHomeAudit {
  checked: boolean
  totalFiles: number
  current: number
  adopted: number
  migrated: number
  skipped: number
  refused: number
  files: StoreHomeAuditEntry[]
}

export interface ApiContractDocument {
  $schema: 'https://json-schema.org/draft/2020-12/schema'
  $id: string
  title: string
  type: 'object'
  contractSchemaVersion: 1
  serverName: string
  serverVersion: string
  storeSchemaVersion: number
  generatedAt: string
  deprecationPolicy: {
    minMinorVersions: 1
    warnOnCall: true
    changelogRequired: true
    semverRules: string
  }
  surface: {
    toolCount: number
    groupCount: number
    profileIds: string[]
    surfaceDigest: string
    tools: ContractToolEntry[]
  }
  deprecations: ToolDeprecationEntry[]
  stores: {
    schemaVersion: number
    declared: StoreContractDescriptor[]
    homeAudit: StoreHomeAudit | null
  }
  $defs: Record<string, unknown>
}

export type ContractViolationCode =
  | 'tool_removed_without_deprecation'
  | 'required_param_added'
  | 'store_schema_downgrade'
  | 'tool_deprecated'
  | 'tool_retired_after_deprecation'

export interface ContractCompatibilityViolation {
  severity: 'breaking' | 'warning'
  code: ContractViolationCode
  target: string
  message: string
}

export interface ContractDiffReport {
  compatible: boolean
  breakingCount: number
  warningCount: number
  addedTools: string[]
  removedTools: string[]
  violations: ContractCompatibilityViolation[]
  baselineSurfaceDigest: string
  currentSurfaceDigest: string
}

export const DECLARED_DEPRECATIONS: readonly ToolDeprecationEntry[] = [
  {
    tool: 'mcp_booster_blast_radius',
    status: 'retired',
    sinceVersion: '0.1.75',
    removeAfterVersion: '0.1.75',
    replacement: 'code_impact',
    reason: 'Consolidated into code_impact in Round 41 (R465).',
  },
] as const

export const DECLARED_STORES: readonly StoreContractDescriptor[] = [
  {
    id: 'tokens',
    filename: 'tokens.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Hashed Bearer tokens, scopes, profiles, and optional per-token period budgets.',
  },
  {
    id: 'agents',
    filename: 'agents.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Registered agent identities and lifecycle state.',
  },
  {
    id: 'policies',
    filename: 'policies.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Tool policy rules and risk classifications.',
  },
  {
    id: 'hooks',
    filename: 'hooks.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Declarative pre/post tool-call middleware rules.',
  },
  {
    id: 'mcp-bridge',
    filename: 'mcp-bridge.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Configured upstream MCP bridge servers and pinned schema digests.',
  },
  {
    id: 'bridge-policies',
    filename: 'bridge-policies.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Per-bridge tool allowlists, egress field filters, call budgets, and circuit breaker settings.',
  },
  {
    id: 'resumable-runs',
    filename: 'resumable-runs.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Checkpointable multi-domain run state and cost budgets.',
  },
  {
    id: 'eval-receipts',
    filename: 'eval-receipts.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Ed25519-signed evaluation verification receipts.',
  },
  {
    id: 'instincts',
    filename: 'instincts.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Opt-in project-scoped learned instincts and promotion metadata.',
  },
  {
    id: 'token-loop-limits',
    filename: 'token-loop-limits.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Per-token hard loop-stopper and burst circuit policies.',
  },
  {
    id: 'skill-provenance',
    filename: 'skill-provenance.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Trusted Ed25519 publisher keys and pinned skill bundle digests.',
  },
  {
    id: 'team-memory-governance',
    filename: 'team-memory-governance.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Team memory namespace access rules and change-review proposals.',
  },
  {
    id: 'fleet-coordinator',
    filename: 'fleet-coordinator.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Multi-machine fleet heartbeats, file leases, and work-stealing task queue.',
  },
  {
    id: 'model-benchmarks',
    filename: 'model-benchmarks.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Reproducible monthly model benchmark runs and Wilson-ranked cost/quality leaderboard.',
  },
  {
    id: 'output-guardrails',
    filename: 'output-guardrails.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Runtime output guardrail policy for indirect prompt-injection and DLP inspection on outbound bridge/tool outputs.',
  },
  {
    id: 'gateway-cache-policy',
    filename: 'gateway-cache-policy.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Identity-isolated read-only gateway response cache policy and per-tool TTL overrides.',
  },
  {
    id: 'host-cli-ops',
    filename: 'host-cli-ops.jsonl',
    format: 'jsonl',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Append-only ledger of approved host CLI inspection and update operations.',
  },
  {
    id: 'traces',
    filename: 'traces/*.jsonl',
    format: 'jsonl',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Tool-call execution traces and timing/token telemetry.',
  },
  {
    id: 'outcomes',
    filename: 'outcomes/*.jsonl',
    format: 'jsonl',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Verified outcome records tied to tool and test executions.',
  },
  {
    id: 'memory',
    filename: 'memory/*.json',
    format: 'json',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Persistent agent memory records.',
  },
  {
    id: 'skills',
    filename: 'skills/*/SKILL.md',
    format: 'markdown',
    schemaVersion: STORE_SCHEMA_VERSION,
    description: 'Versioned SKILL.md procedure files with frontmatter schema versions.',
  },
] as const

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(canonicalize)
  const obj = value as Record<string, unknown>
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(obj).sort()) {
    sorted[key] = canonicalize(obj[key])
  }
  return sorted
}

function sha256Hex(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex')
}

function extractRequiredParams(inputSchema?: Record<string, unknown>): string[] {
  if (!inputSchema || typeof inputSchema !== 'object') return []
  const req = inputSchema.required
  if (!Array.isArray(req)) return []
  return [...new Set(req.filter((item): item is string => typeof item === 'string' && item.length > 0))].sort()
}

function sanitizeAuditPath(home: string, filePath: string): string {
  const absHome = resolve(home)
  const rel = isAbsolute(filePath) ? relative(absHome, filePath) : filePath
  return rel.replace(/\\/g, '/').replace(/^(\.\.\/)+/, '')
}

function buildToolGroupLookup(): Map<string, string> {
  const lookup = new Map<string, string>()
  for (const group of TOOL_GROUPS) {
    for (const toolName of group.tools) {
      if (!lookup.has(toolName)) lookup.set(toolName, group.group)
    }
  }
  return lookup
}

const CONTRACT_DEFS: Record<string, unknown> = {
  ToolContract: {
    type: 'object',
    required: ['name', 'group', 'deprecated', 'requiredParams', 'inputSchemaDigest'],
    properties: {
      name: { type: 'string', minLength: 1 },
      group: { type: 'string', minLength: 1 },
      deprecated: { type: 'boolean' },
      deprecation: { anyOf: [{ $ref: '#/$defs/DeprecationEntry' }, { type: 'null' }] },
      requiredParams: { type: 'array', items: { type: 'string' } },
      inputSchemaDigest: { type: 'string', pattern: '^[a-f0-9]{64}$' },
      inputSchema: { type: 'object' },
    },
    additionalProperties: false,
  },
  DeprecationEntry: {
    type: 'object',
    required: ['tool', 'status', 'sinceVersion', 'removeAfterVersion', 'replacement', 'reason'],
    properties: {
      tool: { type: 'string', minLength: 1 },
      status: { enum: ['deprecated', 'retired'] },
      sinceVersion: { type: 'string', minLength: 1 },
      removeAfterVersion: { type: ['string', 'null'] },
      replacement: { type: ['string', 'null'] },
      reason: { type: 'string', minLength: 1 },
    },
    additionalProperties: false,
  },
  StoreEntry: {
    type: 'object',
    required: ['id', 'filename', 'format', 'schemaVersion', 'description'],
    properties: {
      id: { type: 'string', minLength: 1 },
      filename: { type: 'string', minLength: 1 },
      format: { enum: ['json', 'jsonl', 'markdown'] },
      schemaVersion: { type: 'integer', minimum: 1 },
      description: { type: 'string', minLength: 1 },
    },
    additionalProperties: false,
  },
}

export async function buildApiContractDocument(input: {
  serverName: string
  serverVersion: string
  tools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
  home?: string
  includeToolSchemas?: boolean
  includeStoreAudit?: boolean
  extraDeprecations?: ToolDeprecationEntry[]
}): Promise<ApiContractDocument> {
  const groupLookup = buildToolGroupLookup()
  const deprecations = [...DECLARED_DEPRECATIONS, ...(input.extraDeprecations ?? [])]
  const deprecationByTool = new Map<string, ToolDeprecationEntry>()
  for (const entry of deprecations) {
    deprecationByTool.set(entry.tool, entry)
  }

  const tools: ContractToolEntry[] = input.tools
    .map((tool) => {
      const deprecation = deprecationByTool.get(tool.name) ?? null
      const requiredParams = extractRequiredParams(tool.inputSchema)
      const inputSchemaDigest = sha256Hex(tool.inputSchema ?? {})
      const entry: ContractToolEntry = {
        name: tool.name,
        group: groupLookup.get(tool.name) ?? 'system',
        deprecated: deprecation !== null && deprecation.status === 'deprecated',
        deprecation,
        requiredParams,
        inputSchemaDigest,
        ...(input.includeToolSchemas && tool.inputSchema ? { inputSchema: canonicalize(tool.inputSchema) as Record<string, unknown> } : {}),
      }
      return entry
    })
    .sort((a, b) => a.name.localeCompare(b.name))

  const groupSet = new Set(tools.map((t) => t.group))
  const surfaceDigest = sha256Hex(
    tools.map((t) => [t.name, t.requiredParams, t.inputSchemaDigest]),
  )

  let homeAudit: StoreHomeAudit | null = null
  if (input.includeStoreAudit && input.home) {
    const report = await inspectAgentHome(input.home)
    homeAudit = {
      checked: true,
      totalFiles: report.entries.length,
      current: report.unchanged,
      adopted: report.adopted,
      migrated: report.migrated,
      skipped: report.skipped,
      refused: report.refused,
      files: report.entries.map((entry) => ({
        file: sanitizeAuditPath(input.home!, entry.file),
        kind: entry.kind,
        from: entry.from ?? null,
        to: entry.to,
        action: entry.action,
      })),
    }
  }

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: `https://your-server.example/schemas/api-contract/v1/${encodeURIComponent(input.serverVersion)}.json`,
    title: `${input.serverName} Frozen API & Store Schema Contract`,
    type: 'object',
    contractSchemaVersion: 1,
    serverName: input.serverName,
    serverVersion: input.serverVersion,
    storeSchemaVersion: STORE_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    deprecationPolicy: {
      minMinorVersions: 1,
      warnOnCall: true,
      changelogRequired: true,
      semverRules:
        'Removing a tool or adding a new required parameter without first marking the tool deprecated for at least one minor version is a breaking change.',
    },
    surface: {
      toolCount: tools.length,
      groupCount: groupSet.size,
      profileIds: [...MCP_PROFILE_IDS],
      surfaceDigest,
      tools,
    },
    deprecations,
    stores: {
      schemaVersion: STORE_SCHEMA_VERSION,
      declared: [...DECLARED_STORES],
      homeAudit,
    },
    $defs: CONTRACT_DEFS,
  }
}

export interface ContractDiffInput {
  storeSchemaVersion: number
  surface: {
    surfaceDigest: string
    tools: Array<{
      name: string
      group?: string
      deprecated?: boolean
      requiredParams?: string[]
      inputSchemaDigest?: string
    }>
  }
  deprecations?: Array<{ tool: string; status: 'deprecated' | 'retired' }>
}

export function diffApiContracts(
  baseline: ContractDiffInput,
  current: ContractDiffInput,
): ContractDiffReport {
  const violations: ContractCompatibilityViolation[] = []

  if (current.storeSchemaVersion < baseline.storeSchemaVersion) {
    violations.push({
      severity: 'breaking',
      code: 'store_schema_downgrade',
      target: 'stores.schemaVersion',
      message: `Store schema version downgraded from v${baseline.storeSchemaVersion} to v${current.storeSchemaVersion}.`,
    })
  }

  const baseTools = new Map(baseline.surface.tools.map((t) => [t.name, t]))
  const currTools = new Map(current.surface.tools.map((t) => [t.name, t]))
  const baseDeprecatedNames = new Set(
    (baseline.deprecations ?? [])
      .filter((d) => d.status === 'deprecated')
      .map((d) => d.tool),
  )

  const addedTools: string[] = []
  const removedTools: string[] = []

  for (const [name, currTool] of currTools.entries()) {
    const baseTool = baseTools.get(name)
    if (!baseTool) {
      addedTools.push(name)
      continue
    }
    const baseReq = new Set(baseTool.requiredParams ?? [])
    for (const param of currTool.requiredParams ?? []) {
      if (!baseReq.has(param)) {
        violations.push({
          severity: 'breaking',
          code: 'required_param_added',
          target: `${name}.${param}`,
          message: `Tool "${name}" added new required parameter "${param}".`,
        })
      }
    }
    if (!baseTool.deprecated && currTool.deprecated) {
      violations.push({
        severity: 'warning',
        code: 'tool_deprecated',
        target: name,
        message: `Tool "${name}" is now marked deprecated.`,
      })
    }
  }

  for (const [name, baseTool] of baseTools.entries()) {
    if (currTools.has(name)) continue
    removedTools.push(name)
    const wasDeprecated = Boolean(baseTool.deprecated) || baseDeprecatedNames.has(name)
    if (wasDeprecated) {
      violations.push({
        severity: 'warning',
        code: 'tool_retired_after_deprecation',
        target: name,
        message: `Previously deprecated tool "${name}" was retired.`,
      })
    } else {
      violations.push({
        severity: 'breaking',
        code: 'tool_removed_without_deprecation',
        target: name,
        message: `Tool "${name}" was removed without prior deprecation.`,
      })
    }
  }

  addedTools.sort()
  removedTools.sort()
  const breakingCount = violations.filter((v) => v.severity === 'breaking').length
  const warningCount = violations.filter((v) => v.severity === 'warning').length

  return {
    compatible: breakingCount === 0,
    breakingCount,
    warningCount,
    addedTools,
    removedTools,
    violations,
    baselineSurfaceDigest: baseline.surface.surfaceDigest,
    currentSurfaceDigest: current.surface.surfaceDigest,
  }
}
