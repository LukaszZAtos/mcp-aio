import { createHash, randomBytes } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { dirname, join } from 'node:path'
import type { Client } from '@modelcontextprotocol/client'
import type { SSEClientTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import type { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

import { z } from 'zod'

import type { Config } from '../config.js'
import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { CorruptStateFileError, readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { redactMessage, redactText } from '../lib/redact.js'
import { computeToolDescriptionsDigest } from '../lib/surface-pin.js'
import {
  neutralizeDiscoveryName,
  neutralizeDiscoveryText,
  neutralizeDiscoveryValue,
  type DiscoveryNeutralizationFinding,
} from '../lib/discovery-neutralize.js'
import type { SecretStore } from './secrets.js'

export type BridgeTransportKind = 'streamable-http' | 'sse' | 'stdio'
export type BridgePinStatus = 'unpinned' | 'pinned' | 'drift_detected'

export interface BridgeToolDriftEvent {
  toolName: string
  kind: 'added' | 'removed' | 'modified'
  oldHash: string | null
  newHash: string | null
  oldDescription?: string | null
  newDescription?: string | null
  detectedAt: string
}

export interface BridgedToolMeta {
  name: string
  /** R403 internal call routing name when neutralization changed the raw name. */
  remoteName?: string
  description: string
  inputSchema?: Record<string, unknown>
  schemaHash?: string
}

/** R456: read-only audit probe keeps the raw description for hidden-character scanning. */
export interface BridgeAuditProbeTool {
  rawName: string
  rawDescription: string
  normalized: BridgedToolMeta
  neutralization: DiscoveryNeutralizationFinding[]
}

export interface BridgeAuditProbeResult {
  tools: BridgeAuditProbeTool[]
  instructions: string | null
}

export interface BridgedServerRecord {
  id: string
  name: string
  transport: BridgeTransportKind
  url: string | null
  command: string | null
  args: string[]
  secretName: string | null
  authHeaderName: string
  authPrefix: string
  envVarName: string | null
  enabled: boolean
  exposeNativeTools?: boolean
  tools: BridgedToolMeta[]
  pinStatus: BridgePinStatus
  pinnedFingerprint: string | null
  pinnedAt: string | null
  pinnedToolHashes: Record<string, string>
  /** R219: SHA-256 of the current bridged tool descriptions. */
  descriptionDigest?: string | null
  /** R219: SHA-256 of the descriptions at the last pin; a difference is a warning. */
  pinnedDescriptionDigest?: string | null
  driftEvents: BridgeToolDriftEvent[]
  /** R403 operator view: neutralized fields with removed characters as escapes. */
  discoveryNeutralization?: DiscoveryNeutralizationFinding[]
  lastSyncAt: string | null
  lastError: string | null
  createdAt: string
  updatedAt: string
}

interface BridgeFile {
  version: 1
  servers: BridgedServerRecord[]
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
}

export function computeToolSchemaHash(tool: {
  name: string
  description: string
  inputSchema?: Record<string, unknown>
}): string {
  return createHash('sha256')
    .update(
      canonicalJson({
        name: tool.name,
        description: tool.description ?? '',
        inputSchema: tool.inputSchema ?? null,
      }),
    )
    .digest('hex')
}

export function computeServerToolsFingerprint(toolHashes: Record<string, string>): string {
  return createHash('sha256').update(canonicalJson(toolHashes)).digest('hex')
}

/** R456: one normalization path for sync and audit probes. */
function normalizeIncomingTool(
  rawName: string,
  rawDescription: string,
  rawSchema: Record<string, unknown> | undefined,
  index: number,
  findings: DiscoveryNeutralizationFinding[],
): BridgedToolMeta {
  const nameResult = neutralizeDiscoveryName(rawName, `tools[${index}].name`)
  if (nameResult.finding) findings.push(nameResult.finding)
  const descriptionResult = neutralizeDiscoveryText(
    redactText(rawDescription),
    `tools[${index}].description`,
  )
  if (descriptionResult.finding) findings.push(descriptionResult.finding)
  const cleanSchema = rawSchema
    ? neutralizeDiscoveryValue(rawSchema, `tools[${index}].inputSchema`, findings)
    : undefined
  const meta: BridgedToolMeta = {
    name: nameResult.text,
    ...(nameResult.text !== rawName ? { remoteName: rawName } : {}),
    description: descriptionResult.text,
    inputSchema: cleanSchema,
  }
  meta.schemaHash = computeToolSchemaHash(meta)
  return meta
}

function sanitizeToolSegment(raw: string, fallback: string, maxLen: number): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return (clean || fallback).slice(0, maxLen)
}

export function bridgedNativeToolName(serverName: string, serverId: string, remoteToolName: string): string {
  const srvSlug = sanitizeToolSegment(serverName, sanitizeToolSegment(serverId, 'ext', 12), 16)
  const toolSlug = sanitizeToolSegment(remoteToolName, 'tool', 38)
  return `bridge_${srvSlug}_${toolSlug}`.slice(0, 64)
}

function jsonPropToZod(prop: unknown): z.ZodTypeAny {
  if (!prop || typeof prop !== 'object') return z.unknown()
  const schema = prop as Record<string, unknown>
  const desc =
    typeof schema.description === 'string' && schema.description.trim() ? schema.description.trim().slice(0, 240) : null
  let inner: z.ZodTypeAny
  if (Array.isArray(schema.enum) && schema.enum.length > 0 && schema.enum.every((v) => typeof v === 'string')) {
    const vals = schema.enum as [string, ...string[]]
    inner = z.enum(vals)
  } else {
    switch (schema.type) {
      case 'string':
        inner = z.string()
        break
      case 'integer':
        inner = z.number().int()
        break
      case 'number':
        inner = z.number()
        break
      case 'boolean':
        inner = z.boolean()
        break
      case 'array':
        inner = z.array(schema.items ? jsonPropToZod(schema.items) : z.unknown())
        break
      case 'object':
        inner = z.record(z.string(), z.unknown())
        break
      default:
        inner = z.unknown()
        break
    }
  }
  return desc ? inner.describe(desc) : inner
}

export function buildBridgedToolZodSchema(
  inputSchema?: Record<string, unknown>,
): z.ZodObject<Record<string, z.ZodTypeAny>> {
  const props =
    inputSchema &&
    typeof inputSchema.properties === 'object' &&
    inputSchema.properties &&
    !Array.isArray(inputSchema.properties)
      ? (inputSchema.properties as Record<string, unknown>)
      : {}
  const required = new Set(
    Array.isArray(inputSchema?.required) ? inputSchema!.required.filter((x): x is string => typeof x === 'string') : [],
  )
  const shape: Record<string, z.ZodTypeAny> = {}
  for (const [key, propDef] of Object.entries(props).slice(0, 32)) {
    const field = jsonPropToZod(propDef)
    shape[key] = required.has(key) ? field : field.optional()
  }
  return z.object(shape).passthrough()
}

const ALLOWED_STDIO_BINARIES = new Set(['node', 'npx', 'uvx', 'python', 'python3', 'tsx', 'bun', 'deno'])

function isPrivateOrMetadataIp(ip: string): boolean {
  const lower = ip.toLowerCase()
  if (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fe80:') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd')
  ) {
    return true
  }
  const v4 = lower.startsWith('::ffff:') ? lower.slice(7) : lower
  const parts = v4.split('.').map((p) => Number.parseInt(p, 10))
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
    return false
  }
  const [a, b] = parts as [number, number, number, number]
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}

export async function validateBridgeUrl(raw: string, allowLoopback = false): Promise<string> {
  let parsed: URL
  try {
    parsed = new URL(raw.trim())
  } catch {
    throw new Error(`Invalid MCP server URL: "${raw}".`)
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`The MCP Bridge accepts only http:// or https:// addresses (got ${parsed.protocol}).`)
  }
  const host = parsed.hostname.toLowerCase()
  if (host === 'metadata.google.internal' || host === '169.254.169.254') {
    throw new Error('Access to cloud metadata addresses is blocked.')
  }
  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '::1'
  if (isLocalHost) {
    if (!allowLoopback) {
      throw new Error('Connections to local addresses (localhost/127.0.0.1) are blocked by default for security.')
    }
    return parsed.toString()
  }
  if (isIP(host) && isPrivateOrMetadataIp(host)) {
    throw new Error(`Connecting to a private IP address (${host}) is blocked.`)
  }
  try {
    const resolved = await lookup(host, { all: true })
    for (const addr of resolved) {
      if (isPrivateOrMetadataIp(addr.address)) {
        throw new Error(`Host "${host}" resolves to a private or reserved network address.`)
      }
    }
  } catch (err) {
    if (err instanceof Error && (err.message.includes('private address') || err.message.includes('wskazuje na prywatny'))) throw err
    // Allow DNS lookup errors to surface during actual connection if offline/mocked
  }
  return parsed.toString()
}

function validateStdioCommand(command: string): string {
  const clean = command.trim()
  if (!clean || /[\s;&|`$<>]/.test(clean)) {
    throw new Error(`The stdio command "${command}" must be a single program name with no shell operators.`)
  }
  const base = clean.split('/').pop() ?? clean
  if (!ALLOWED_STDIO_BINARIES.has(base)) {
    throw new Error(
      `Stdio program "${base}" is not allowed. Allowed MCP bridge binaries: ${[...ALLOWED_STDIO_BINARIES].join(', ')}.`,
    )
  }
  return clean
}

function isBridgeFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray((value as Partial<BridgeFile>).servers)
}

export class McpBridgeService {
  private readonly filePath: string
  private readonly allowLoopback: boolean
  private cachedServers: BridgedServerRecord[] = []

  constructor(
    private readonly config: Config,
    private readonly secrets: SecretStore,
    options?: { allowLoopback?: boolean },
  ) {
    this.filePath = config.mcpBridgeFile
    this.allowLoopback = options?.allowLoopback ?? process.env.AGENT_ENV_ALLOW_LOCAL_BRIDGE === '1'
  }

  private get lockDir(): string {
    return join(dirname(this.filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    this.cachedServers = await this.load().catch((error) => {
      if (!(error instanceof CorruptStateFileError)) throw error
      return []
    })
  }

  private normalizeRecord(raw: BridgedServerRecord): BridgedServerRecord {
    const tools = Array.isArray(raw.tools)
      ? raw.tools.map((t) => ({
          ...t,
          schemaHash: t.schemaHash || computeToolSchemaHash(t),
        }))
      : []
    const pinnedToolHashes =
      raw.pinnedToolHashes && typeof raw.pinnedToolHashes === 'object' && !Array.isArray(raw.pinnedToolHashes)
        ? raw.pinnedToolHashes
        : {}
    const pinnedFingerprint = raw.pinnedFingerprint ?? null
    const pinStatus: BridgePinStatus =
      raw.pinStatus === 'pinned' || raw.pinStatus === 'drift_detected' || raw.pinStatus === 'unpinned'
        ? raw.pinStatus
        : pinnedFingerprint
          ? 'pinned'
          : 'unpinned'
    const descriptionDigest =
      typeof raw.descriptionDigest === 'string'
        ? raw.descriptionDigest
        : computeToolDescriptionsDigest(tools.map((tool) => ({ name: tool.name, description: tool.description })))
    const pinnedDescriptionDigest =
      typeof raw.pinnedDescriptionDigest === 'string'
        ? raw.pinnedDescriptionDigest
        : pinnedFingerprint
          ? descriptionDigest
          : null
    return {
      ...raw,
      exposeNativeTools: Boolean(raw.exposeNativeTools),
      args: Array.isArray(raw.args) ? raw.args : [],
      tools,
      pinStatus,
      pinnedFingerprint,
      pinnedAt: raw.pinnedAt ?? null,
      pinnedToolHashes,
      descriptionDigest,
      pinnedDescriptionDigest,
      driftEvents: Array.isArray(raw.driftEvents) ? raw.driftEvents : [],
    }
  }

  private async load(): Promise<BridgedServerRecord[]> {
    const read = await readJsonStateFile(this.filePath, { store: 'bridge', validate: isBridgeFile })
    if (!read.ok) throw read.error
    if (read.missing) {
      this.cachedServers = []
      return []
    }
    const parsed = read.value as BridgeFile
    const list = parsed.servers.map((s) => this.normalizeRecord(s))
    this.cachedServers = list
    return list
  }

  private async save(servers: BridgedServerRecord[]): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const normalized = servers.map((s) => this.normalizeRecord(s))
    const payload: BridgeFile = { version: 1, servers: normalized }
    await writeFileAtomic(this.filePath, `${JSON.stringify(payload, null, 2)}\n`)
    this.cachedServers = normalized
  }

  listCached(): BridgedServerRecord[] {
    return this.cachedServers
  }

  async list(): Promise<BridgedServerRecord[]> {
    return this.load()
  }

  async get(id: string): Promise<BridgedServerRecord | null> {
    const servers = await this.load()
    return servers.find((s) => s.id === id) ?? null
  }

  async add(input: {
    name: string
    transport: BridgeTransportKind
    url?: string | null
    command?: string | null
    args?: string[]
    secretName?: string | null
    authHeaderName?: string
    authPrefix?: string
    envVarName?: string | null
    enabled?: boolean
    exposeNativeTools?: boolean
  }): Promise<BridgedServerRecord> {
    const name = input.name.trim()
    if (!name || name.length > 80) {
      throw new Error('The MCP server name must be 1 to 80 characters.')
    }

    let validatedUrl: string | null = null
    let validatedCommand: string | null = null
    const args = Array.isArray(input.args) ? input.args.map((a) => String(a)).slice(0, 40) : []

    if (input.transport === 'stdio') {
      if (!input.command?.trim()) {
        throw new Error('The stdio transport requires a start command (for example npx, node, uvx).')
      }
      validatedCommand = validateStdioCommand(input.command)
    } else {
      if (!input.url?.trim()) {
        throw new Error(`The ${input.transport} transport requires a URL.`)
      }
      validatedUrl = await validateBridgeUrl(input.url, this.allowLoopback)
    }

    const secretName = input.secretName?.trim() || null
    const envVarName = input.envVarName?.trim() || null
    if (envVarName && !/^[A-Z_][A-Z0-9_]{1,63}$/.test(envVarName)) {
      throw new Error('The secret environment variable name must use uppercase letters, digits and underscores.')
    }

    return withLock(this.lockDir, 'mcp-bridge', async () => {
      const servers = await this.load()
      if (servers.length >= 30) {
        throw new Error('Reached the limit of 30 registered external MCP servers.')
      }
      const now = new Date().toISOString()
      const record: BridgedServerRecord = {
        id: `mcp_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        name,
        transport: input.transport,
        url: validatedUrl,
        command: validatedCommand,
        args,
        secretName,
        authHeaderName: input.authHeaderName?.trim() || 'Authorization',
        authPrefix: input.authPrefix ?? 'Bearer ',
        envVarName,
        enabled: input.enabled ?? true,
        exposeNativeTools: input.exposeNativeTools ?? false,
        tools: [],
        pinStatus: 'unpinned',
        pinnedFingerprint: null,
        pinnedAt: null,
        pinnedToolHashes: {},
        descriptionDigest: computeToolDescriptionsDigest([]),
        pinnedDescriptionDigest: null,
        driftEvents: [],
        lastSyncAt: null,
        lastError: null,
        createdAt: now,
        updatedAt: now,
      }
      servers.push(record)
      await this.save(servers)
      return record
    })
  }

  async updateOptions(
    id: string,
    patch: { enabled?: boolean; exposeNativeTools?: boolean },
  ): Promise<BridgedServerRecord> {
    return withLock(this.lockDir, 'mcp-bridge', async () => {
      const servers = await this.load()
      const target = servers.find((s) => s.id === id)
      if (!target) throw new Error(`No external MCP server "${id}" found.`)
      if (patch.enabled !== undefined) target.enabled = patch.enabled
      if (patch.exposeNativeTools !== undefined) target.exposeNativeTools = patch.exposeNativeTools
      target.updatedAt = new Date().toISOString()
      await this.save(servers)
      return target
    })
  }

  async toggle(id: string, enabled: boolean): Promise<BridgedServerRecord> {
    return this.updateOptions(id, { enabled })
  }

  async remove(id: string): Promise<{ removed: boolean; id: string }> {
    return withLock(this.lockDir, 'mcp-bridge', async () => {
      const servers = await this.load()
      const next = servers.filter((s) => s.id !== id)
      if (next.length === servers.length) {
        throw new Error(`No external MCP server "${id}" found.`)
      }
      await this.save(next)
      return { removed: true, id }
    })
  }

  private async withConnectedClient<T>(
    record: BridgedServerRecord,
    fn: (client: Client) => Promise<T>,
    options?: { timeoutMs?: number },
  ): Promise<T> {
    let secretValue: string | null = null
    if (record.secretName) {
      secretValue = await this.secrets.get(record.secretName)
      if (!secretValue) {
        throw new Error(
          `Secret "${record.secretName}" configured for server "${record.name}" does not exist in the vault.`,
        )
      }
    }

    const {
      Client,
      SSEClientTransport: SseClientTransport,
      StreamableHTTPClientTransport: HttpStreamableClientTransport,
    } = await import('@modelcontextprotocol/client')
    const { StdioClientTransport } = await import('@modelcontextprotocol/client/stdio')
    const client = new Client({
      name: 'mcp-aio-bridge',
      version: this.config.version,
    })
    const timeoutMs = options?.timeoutMs && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.min(Math.max(Math.floor(options.timeoutMs), 100), 30_000)
      : 0
    const controller = new AbortController()
    let transport: StreamableHTTPClientTransport | SSEClientTransport | StdioClientTransport

    if (record.transport === 'stdio') {
      if (!record.command) throw new Error('No stdio command.')
      const env: Record<string, string> = {
        PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
        HOME: this.config.sandboxDir,
        LANG: process.env.LANG ?? 'C.UTF-8',
      }
      if (secretValue && record.envVarName) {
        env[record.envVarName] = secretValue
      }
      transport = new StdioClientTransport({
        command: record.command,
        args: record.args,
        env,
        cwd: this.config.sandboxDir,
        stderr: 'pipe',
      })
    } else {
      if (!record.url) throw new Error('No MCP server URL.')
      const validated = await validateBridgeUrl(record.url, this.allowLoopback)
      const headers: Record<string, string> = {}
      if (secretValue) {
        const prefix = record.authPrefix.trim()
        headers[record.authHeaderName || 'Authorization'] = prefix ? `${prefix} ${secretValue}` : secretValue
      }
      const requestInit: RequestInit = { headers, ...(timeoutMs > 0 ? { signal: controller.signal } : {}) }
      transport =
        record.transport === 'sse'
          ? new SseClientTransport(new URL(validated), { requestInit })
          : new HttpStreamableClientTransport(new URL(validated), {
              requestInit,
            })
    }

    let timer: ReturnType<typeof setTimeout> | undefined
    const work = (async () => {
      await client.connect(transport)
      return await fn(client)
    })()
    // A timeout can leave the transport work to reject after the race settled.
    work.catch(() => undefined)
    try {
      if (timeoutMs <= 0) return await work
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort()
          reject(new Error(`audit fetch timed out after ${timeoutMs} ms`))
        }, timeoutMs)
      })
      return await Promise.race([work, timeoutPromise])
    } finally {
      if (timer) clearTimeout(timer)
      await client.close().catch(() => undefined)
      await transport.close().catch(() => undefined)
    }
  }

  async sync(id: string): Promise<BridgedServerRecord> {
    const existing = await this.get(id)
    if (!existing) throw new Error(`No external MCP server "${id}" found.`)

    let tools: BridgedToolMeta[] = []
    let syncError: string | null = null
    const findings: DiscoveryNeutralizationFinding[] = []

    try {
      tools = await this.withConnectedClient(existing, async (client) => {
        const listed = await client.listTools()
        return (listed.tools ?? []).map((t, index) =>
          normalizeIncomingTool(
            t.name,
            t.description ?? '',
            (t.inputSchema as Record<string, unknown> | undefined) ?? undefined,
            index,
            findings,
          ),
        )
      })
    } catch (error) {
      const rawError = redactText(error instanceof Error ? error.message : String(error))
      const cleanError = neutralizeDiscoveryText(rawError, 'syncError')
      if (cleanError.finding) findings.push(cleanError.finding)
      syncError = cleanError.text
    }

    const updated = await withLock(this.lockDir, 'mcp-bridge', async () => {
      const servers = await this.load()
      const target = servers.find((s) => s.id === id)
      if (!target) throw new Error(`No external MCP server "${id}" found.`)
      const now = new Date().toISOString()

      if (findings.length > 0) target.discoveryNeutralization = findings
      else delete target.discoveryNeutralization

      if (!syncError) {
        const prevToolsByName = new Map(target.tools.map((t) => [t.name, t]))
        const nextHashes: Record<string, string> = {}
        for (const t of tools) {
          nextHashes[t.name] = t.schemaHash ?? computeToolSchemaHash(t)
        }
        const nextFingerprint = computeServerToolsFingerprint(nextHashes)
        const nextDescriptionDigest = computeToolDescriptionsDigest(
          tools.map((tool) => ({ name: tool.name, description: tool.description })),
        )

        if (!target.pinnedFingerprint) {
          // First clean sync: establish cryptographic baseline pin automatically
          target.pinnedToolHashes = nextHashes
          target.pinnedFingerprint = nextFingerprint
          target.pinnedAt = now
          target.pinStatus = 'pinned'
          target.descriptionDigest = nextDescriptionDigest
          target.pinnedDescriptionDigest = nextDescriptionDigest
          target.driftEvents = []
        } else if (target.pinnedFingerprint === nextFingerprint) {
          target.pinStatus = 'pinned'
          target.descriptionDigest = nextDescriptionDigest
          target.driftEvents = []
        } else {
          target.descriptionDigest = nextDescriptionDigest
          // Schema or description changed vs pinned hashes -> quarantine against rug-pull / tool poisoning
          const driftEvents: BridgeToolDriftEvent[] = []
          for (const t of tools) {
            const newHash = nextHashes[t.name]!
            const oldHash = target.pinnedToolHashes[t.name]
            if (!oldHash) {
              driftEvents.push({
                toolName: t.name,
                kind: 'added',
                oldHash: null,
                newHash,
                oldDescription: null,
                newDescription: t.description.slice(0, 300),
                detectedAt: now,
              })
            } else if (oldHash !== newHash) {
              driftEvents.push({
                toolName: t.name,
                kind: 'modified',
                oldHash,
                newHash,
                oldDescription: prevToolsByName.get(t.name)?.description.slice(0, 300) ?? null,
                newDescription: t.description.slice(0, 300),
                detectedAt: now,
              })
            }
          }
          for (const [oldName, oldHash] of Object.entries(target.pinnedToolHashes)) {
            if (!(oldName in nextHashes)) {
              driftEvents.push({
                toolName: oldName,
                kind: 'removed',
                oldHash,
                newHash: null,
                oldDescription: prevToolsByName.get(oldName)?.description.slice(0, 300) ?? null,
                newDescription: null,
                detectedAt: now,
              })
            }
          }
          target.pinStatus = 'drift_detected'
          target.driftEvents = driftEvents
        }

        target.tools = tools
      }

      target.lastSyncAt = now
      target.lastError = syncError
      target.updatedAt = now
      await this.save(servers)
      return target
    })

    if (syncError) {
      throw new Error(`MCP server "${existing.name}" sync error: ${syncError}`)
    }
    return updated
  }

  /** R456: read-only fresh catalog + instructions probe for the bridge audit. */
  async probeForAudit(
    record: BridgedServerRecord,
    options: { timeoutMs?: number } = {},
  ): Promise<BridgeAuditProbeResult> {
    if (!record.enabled) throw new Error(`External MCP server "${record.name}" is disabled.`)
    return this.withConnectedClient(record, async (client) => {
      const listed = await client.listTools()
      const tools: BridgeAuditProbeTool[] = (listed.tools ?? []).map((t, index) => {
        const localFindings: DiscoveryNeutralizationFinding[] = []
        const rawDescription = redactText(t.description ?? '')
        const normalized = normalizeIncomingTool(
          t.name,
          t.description ?? '',
          (t.inputSchema as Record<string, unknown> | undefined) ?? undefined,
          index,
          localFindings,
        )
        return { rawName: t.name, rawDescription, normalized, neutralization: localFindings }
      })
      const rawInstructions = client.getInstructions()
      const instructions = typeof rawInstructions === 'string' && rawInstructions.trim()
        ? redactText(rawInstructions)
        : null
      return { tools, instructions }
    }, { timeoutMs: options.timeoutMs })
  }

  async repin(id: string): Promise<BridgedServerRecord> {
    return withLock(this.lockDir, 'mcp-bridge', async () => {
      const servers = await this.load()
      const target = servers.find((s) => s.id === id)
      if (!target) throw new Error(`No external MCP server "${id}" found.`)
      const now = new Date().toISOString()
      const nextHashes: Record<string, string> = {}
      for (const t of target.tools) {
        const hash = computeToolSchemaHash(t)
        t.schemaHash = hash
        nextHashes[t.name] = hash
      }
      target.pinnedToolHashes = nextHashes
      target.pinnedFingerprint = computeServerToolsFingerprint(nextHashes)
      target.descriptionDigest = computeToolDescriptionsDigest(
        target.tools.map((tool) => ({ name: tool.name, description: tool.description })),
      )
      target.pinnedDescriptionDigest = target.descriptionDigest
      target.pinnedAt = now
      target.pinStatus = 'pinned'
      target.driftEvents = []
      target.updatedAt = now
      await this.save(servers)
      return target
    })
  }

  async callTool(
    id: string,
    toolName: string,
    args: Record<string, unknown> = {},
  ): Promise<{
    serverId: string
    serverName: string
    toolName: string
    isError: boolean
    content: unknown
    text: string
  }> {
    const existing = await this.get(id)
    if (!existing) throw new Error(`No external MCP server "${id}" found.`)
    if (!existing.enabled) {
      throw new Error(`External MCP server "${existing.name}" is disabled.`)
    }
    if (existing.pinStatus === 'drift_detected') {
      const summary = existing.driftEvents
        .slice(0, 5)
        .map((d) => `${d.toolName} (${d.kind})`)
        .join(', ')
      throw new Error(
        `TOOL_POISONING_QUARANTINE: MCP server "${existing.name}" is quarantined because of an unauthorized tool definition change (${summary || 'SHA-256 hash change'}). The operator must review the changes and approve the new hashes (re-pin).`,
      )
    }

    const targetTool = existing.tools.find((tool) => tool.name === toolName)
    const remoteName = targetTool?.remoteName ?? toolName
    const rawResult = await this.withConnectedClient(existing, async (client) => {
      return client.callTool({ name: remoteName, arguments: args })
    })

    const safeResult = redactMessage(rawResult) as {
      isError?: boolean
      content?: Array<{ type?: string; text?: string }>
    }
    const textParts = Array.isArray(safeResult.content)
      ? safeResult.content
          .map((item) =>
            item && item.type === 'text' && typeof item.text === 'string' ? item.text : JSON.stringify(item),
          )
          .join('\n')
      : JSON.stringify(safeResult)

    return {
      serverId: existing.id,
      serverName: existing.name,
      toolName: targetTool?.name ?? toolName,
      isError: Boolean(safeResult.isError),
      content: safeResult.content ?? safeResult,
      text: redactText(textParts).slice(0, this.config.maxOutputChars),
    }
  }
}

/** Strip internal call-routing names before a bridge record reaches a model tool. */
export function bridgeServersForModel(servers: BridgedServerRecord[]) {
  return servers.map((server) => ({
    ...server,
    discoveryNeutralization: undefined,
    tools: server.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
      ...(tool.schemaHash ? { schemaHash: tool.schemaHash } : {}),
    })),
  }))
}

/** Operator view: keep the escaped neutralization report, never the raw remote name. */
export function bridgeServersForOperator(servers: BridgedServerRecord[]) {
  return servers.map((server) => ({
    ...server,
    tools: server.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
      ...(tool.schemaHash ? { schemaHash: tool.schemaHash } : {}),
    })),
  }))
}
