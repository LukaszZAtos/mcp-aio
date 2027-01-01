/**
 * Identity-isolated read-only gateway response cache with write-through
 * domain invalidation and LRU eviction.
 * Pure ASCII English, zero external dependencies.
 */
import { createHash } from 'node:crypto'
import { join } from 'node:path'

import { assertKnownSchema, STORE_SCHEMA_VERSION } from '../store/schema.js'
import { ensureDir, writeFileAtomic } from './fsx.js'
import { CorruptStateFileError, readJsonStateFile } from './json-store.js'
import { withLock } from './lock.js'

export interface GatewayCachePolicy {
  enabled: boolean
  defaultTtlMs: number
  maxEntries: number
  /** R608: per-caller entry cap; the global maxEntries cap stays unchanged. */
  maxEntriesPerCaller: number
  maxEntryBytes: number
  toolTtlOverrides: Record<string, number>
  updatedAt: string
}

export type GatewayCachePolicyPatch = Partial<Omit<GatewayCachePolicy, 'updatedAt'>>

export interface GatewayCacheKeyInput {
  callerIdentity: string
  profile: string
  scopes: readonly string[]
  toolName: string
  args: unknown
  /** R601: resolved user language from acceptLanguage (falls back to language). */
  language?: string | null
  /** R601: requested acceptLanguage preference value, keeping language variants isolated. */
  acceptLanguage?: string | null
  /** R601: SEP-2243 Mcp-Method request header value. */
  mcpMethod?: string | null
  /** R601: SEP-2243 Mcp-Name request header value. */
  mcpName?: string | null
}

export interface GatewayCacheStats {
  hits: number
  misses: number
  hitRate: number
  invalidations: number
  evictions: number
  /** R608: entries removed by the per-caller LRU cap. */
  callerEvictions: number
  skippedOversize: number
  skippedVolatile: number
  activeEntries: number
  bytesUsed: number
  topHitTools: Array<{ tool: string; hits: number }>
}

interface GatewayCacheEntry {
  key: string
  toolName: string
  domain: string
  callerIdentity: string
  value: unknown
  bytes: number
  expiresAtMs: number
  lastAccessMs: number
}

interface GatewayCacheFileShape {
  schemaVersion: number
  version: 1
  policy: GatewayCachePolicy
}

const DEFAULT_TTL_MS = 30_000
const DEFAULT_MAX_ENTRIES = 500
const DEFAULT_MAX_ENTRIES_PER_CALLER = 100
const DEFAULT_MAX_ENTRY_BYTES = 131_072
const MAX_TTL_MS = 3_600_000
const POLICY_CACHE_TTL_MS = 2_000
const WILDCARD_MUTATION_TOOLS = new Set(['code_mode_exec'])

const VOLATILE_TOOL_EXACT = new Set([
  'time_convert',
  'env_check',
  'agent_inbox',
  'web_search',
  'web_fetch',
])

const VOLATILE_TOOL_PREFIXES = [
  'trace_',
  'bridge_',
  'mcp_bridge_',
  'http_',
  'browser_',
  'process_',
]

const CROSS_DOMAIN_INVALIDATIONS: Readonly<Record<string, readonly string[]>> = {
  fs_write: ['fs', 'symbol', 'code', 'repo', 'git'],
  fs_edit: ['fs', 'symbol', 'code', 'repo', 'git'],
  fs_delete: ['fs', 'symbol', 'code', 'repo', 'git'],
}

const DOMAIN_PREFIX_INVALIDATIONS: Readonly<Record<string, readonly string[]>> = {
  git: ['git', 'fs', 'symbol', 'code', 'repo'],
  memory: ['memory', 'knowledge', 'graph'],
  skill: ['skill'],
  task: ['task'],
  graph: ['graph', 'knowledge'],
  rag: ['rag', 'knowledge'],
  goal: ['goal'],
  handover: ['handover'],
  artifact: ['artifact'],
  sqlite: ['sqlite'],
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)))
}

export function defaultGatewayCachePolicy(
  nowIso = new Date().toISOString(),
  ownerLimitOverride?: number,
): GatewayCachePolicy {
  const envEnabled =
    process.env.AGENT_ENV_GATEWAY_CACHE_ENABLED === '1' ||
    process.env.AGENT_ENV_GATEWAY_CACHE_ENABLED === 'true'
  const rawOwnerLimit = process.env.AGENT_ENV_OWNER_CACHE_LIMIT?.trim()
  const parsedOwnerLimit = rawOwnerLimit ? Number.parseInt(rawOwnerLimit, 10) : NaN
  const maxEntriesPerCaller =
    typeof ownerLimitOverride === 'number' && Number.isFinite(ownerLimitOverride)
      ? clampInt(ownerLimitOverride, 1, 10_000)
      : Number.isFinite(parsedOwnerLimit)
        ? clampInt(parsedOwnerLimit, 1, 10_000)
        : DEFAULT_MAX_ENTRIES_PER_CALLER
  return {
    enabled: envEnabled,
    defaultTtlMs: DEFAULT_TTL_MS,
    maxEntries: DEFAULT_MAX_ENTRIES,
    maxEntriesPerCaller,
    maxEntryBytes: DEFAULT_MAX_ENTRY_BYTES,
    toolTtlOverrides: {},
    updatedAt: nowIso,
  }
}

export function canonicalizeValue(value: unknown): unknown {
  if (value === null || value === undefined) return value
  if (typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map((item) => canonicalizeValue(item))
  const record = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(record).sort()) {
    const entry = record[key]
    if (entry !== undefined) {
      out[key] = canonicalizeValue(entry)
    }
  }
  return out
}

export function computeGatewayCacheKey(input: GatewayCacheKeyInput): string {
  const normalizedScopes = [...new Set(input.scopes.map((s) => s.trim()).filter(Boolean))].sort()
  const language = (input.language ?? input.acceptLanguage ?? 'en').trim().toLowerCase() || 'en'
  const acceptLanguage = (input.acceptLanguage ?? input.language ?? '').trim().toLowerCase()
  const mcpMethod = (input.mcpMethod ?? '').trim()
  const mcpName = (input.mcpName ?? '').trim()
  const payload = JSON.stringify([
    input.callerIdentity || 'anonymous',
    input.profile || 'default',
    normalizedScopes,
    input.toolName,
    canonicalizeValue(input.args ?? {}),
    language,
    acceptLanguage,
    mcpMethod,
    mcpName,
  ])
  return createHash('sha256').update(payload, 'utf8').digest('hex')
}

export function cacheDomainForTool(toolName: string): string {
  const clean = toolName.trim().toLowerCase()
  const idx = clean.indexOf('_')
  return idx > 0 ? clean.slice(0, idx) : clean
}

export function invalidationDomainsForTool(toolName: string): string[] {
  const clean = toolName.trim().toLowerCase()
  const exact = CROSS_DOMAIN_INVALIDATIONS[clean]
  if (exact) return [...exact]
  const domain = cacheDomainForTool(clean)
  const mapped = DOMAIN_PREFIX_INVALIDATIONS[domain]
  if (mapped) return [...mapped]
  return domain ? [domain] : []
}

export function resolveMutationTargetTool(toolName: string, args: unknown): string {
  const clean = toolName.trim()
  if (clean === 'tool_dispatch' && args && typeof args === 'object' && !Array.isArray(args)) {
    const dispatched = (args as { tool?: unknown }).tool
    if (typeof dispatched === 'string' && dispatched.trim()) {
      return dispatched.trim()
    }
  }
  return clean
}

function isVolatileByDefault(toolName: string): boolean {
  const clean = toolName.trim().toLowerCase()
  if (VOLATILE_TOOL_EXACT.has(clean)) return true
  return VOLATILE_TOOL_PREFIXES.some((prefix) => clean.startsWith(prefix))
}

function safeClone<T>(value: T): T {
  try {
    return structuredClone(value)
  } catch {
    return JSON.parse(JSON.stringify(value)) as T
  }
}

export class GatewayResponseCache {
  readonly filePath: string
  private readonly lockDir: string
  private readonly entries = new Map<string, GatewayCacheEntry>()
  private readonly hitsByTool = new Map<string, number>()
  private policyCache: GatewayCachePolicy | null = null
  private policyLoadedAtMs = 0
  private hits = 0
  private misses = 0
  private invalidations = 0
  private evictions = 0
  private callerEvictions = 0
  private skippedOversize = 0
  private skippedVolatile = 0

  /** R608: config value used as the default per-caller cap when the policy file has none. */
  private readonly defaultMaxEntriesPerCaller: number | undefined

  constructor(homeDir: string, options?: { maxEntriesPerCaller?: number }) {
    this.filePath = join(homeDir, 'gateway-cache-policy.json')
    this.lockDir = join(homeDir, '.locks')
    this.defaultMaxEntriesPerCaller = options?.maxEntriesPerCaller
  }

  private normalizePolicy(raw: Partial<GatewayCachePolicy> | null | undefined): GatewayCachePolicy {
    const base = defaultGatewayCachePolicy(undefined, this.defaultMaxEntriesPerCaller)
    if (!raw || typeof raw !== 'object') return base
    const overrides: Record<string, number> = {}
    if (raw.toolTtlOverrides && typeof raw.toolTtlOverrides === 'object' && !Array.isArray(raw.toolTtlOverrides)) {
      for (const [key, val] of Object.entries(raw.toolTtlOverrides)) {
        const cleanKey = key.trim()
        if (!cleanKey || typeof val !== 'number' || !Number.isFinite(val)) continue
        overrides[cleanKey] = clampInt(val, 0, MAX_TTL_MS)
      }
    }
    return {
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
      defaultTtlMs:
        typeof raw.defaultTtlMs === 'number' && Number.isFinite(raw.defaultTtlMs)
          ? clampInt(raw.defaultTtlMs, 1000, MAX_TTL_MS)
          : base.defaultTtlMs,
      maxEntries:
        typeof raw.maxEntries === 'number' && Number.isFinite(raw.maxEntries)
          ? clampInt(raw.maxEntries, 10, 10_000)
          : base.maxEntries,
      maxEntriesPerCaller:
        typeof raw.maxEntriesPerCaller === 'number' && Number.isFinite(raw.maxEntriesPerCaller)
          ? clampInt(raw.maxEntriesPerCaller, 1, 10_000)
          : base.maxEntriesPerCaller,
      maxEntryBytes:
        typeof raw.maxEntryBytes === 'number' && Number.isFinite(raw.maxEntryBytes)
          ? clampInt(raw.maxEntryBytes, 1024, 2_097_152)
          : base.maxEntryBytes,
      toolTtlOverrides: overrides,
      updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : base.updatedAt,
    }
  }

  private async readState(): Promise<GatewayCacheFileShape> {
    const read = await readJsonStateFile(this.filePath, { store: 'gateway-cache-policy' })
    if (!read.ok) {
      if (read.corrupt && read.error instanceof CorruptStateFileError) throw read.error
      throw read.error
    }
    if (read.missing || read.value === null) {
      return {
        schemaVersion: STORE_SCHEMA_VERSION,
        version: 1,
        policy: defaultGatewayCachePolicy(undefined, this.defaultMaxEntriesPerCaller),
      }
    }
    assertKnownSchema(read.value, this.filePath)
    const parsed = read.value as Partial<GatewayCacheFileShape>
    return {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      policy: this.normalizePolicy(parsed?.policy),
    }
  }

  private async writePolicy(policy: GatewayCachePolicy): Promise<void> {
    await ensureDir(this.lockDir)
    const doc: GatewayCacheFileShape = {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      policy,
    }
    await writeFileAtomic(this.filePath, JSON.stringify(doc, null, 2) + '\n')
  }

  private resolveToolTtlMs(policy: GatewayCachePolicy, toolName: string): number | null {
    const clean = toolName.trim()
    if (Object.prototype.hasOwnProperty.call(policy.toolTtlOverrides, clean)) {
      const override = policy.toolTtlOverrides[clean]!
      return override > 0 ? override : null
    }
    if (isVolatileByDefault(clean)) return null
    return policy.defaultTtlMs
  }

  private pruneExpired(nowMs: number): void {
    for (const [key, entry] of this.entries.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        this.entries.delete(key)
      }
    }
  }

  private evictToCapacity(maxEntries: number): void {
    while (this.entries.size > maxEntries) {
      let oldestKey: string | null = null
      let oldestAccess = Number.POSITIVE_INFINITY
      for (const [key, entry] of this.entries.entries()) {
        if (entry.lastAccessMs < oldestAccess) {
          oldestAccess = entry.lastAccessMs
          oldestKey = key
        }
      }
      if (!oldestKey) break
      this.entries.delete(oldestKey)
      this.evictions += 1
    }
  }

  invalidatePolicyCache(): void {
    this.policyCache = null
    this.policyLoadedAtMs = 0
  }

  async getPolicy(nowMs = Date.now()): Promise<GatewayCachePolicy> {
    if (this.policyCache && nowMs - this.policyLoadedAtMs <= POLICY_CACHE_TTL_MS) {
      return this.policyCache
    }
    const state = await this.readState()
    this.policyCache = state.policy
    this.policyLoadedAtMs = nowMs
    return state.policy
  }

  async updatePolicy(patch: GatewayCachePolicyPatch): Promise<GatewayCachePolicy> {
    return withLock(this.lockDir, 'gateway-cache-policy', async () => {
      const current = (await this.readState()).policy
      const nextOverrides =
        patch.toolTtlOverrides !== undefined ? patch.toolTtlOverrides : current.toolTtlOverrides
      const next = this.normalizePolicy({
        ...current,
        ...patch,
        toolTtlOverrides: nextOverrides,
        updatedAt: new Date().toISOString(),
      })
      await this.writePolicy(next)
      this.policyCache = next
      this.policyLoadedAtMs = Date.now()
      if (!next.enabled) {
        this.entries.clear()
      } else {
        this.evictToCapacity(next.maxEntries)
      }
      return next
    })
  }

  async get<T>(
    input: GatewayCacheKeyInput,
    nowMs = Date.now(),
  ): Promise<
    | { hit: true; value: T; ttlRemainingMs: number }
    | { hit: false; reason: 'disabled' | 'volatile' | 'miss' | 'expired' }
  > {
    const policy = await this.getPolicy()
    if (!policy.enabled) return { hit: false, reason: 'disabled' }
    if (this.resolveToolTtlMs(policy, input.toolName) === null) {
      this.skippedVolatile += 1
      return { hit: false, reason: 'volatile' }
    }
    const key = computeGatewayCacheKey(input)
    const entry = this.entries.get(key)
    if (!entry) {
      this.misses += 1
      return { hit: false, reason: 'miss' }
    }
    if (entry.expiresAtMs <= nowMs) {
      this.entries.delete(key)
      this.misses += 1
      return { hit: false, reason: 'expired' }
    }
    entry.lastAccessMs = nowMs
    this.hits += 1
    this.hitsByTool.set(input.toolName, (this.hitsByTool.get(input.toolName) ?? 0) + 1)
    return {
      hit: true,
      value: safeClone(entry.value as T),
      ttlRemainingMs: Math.max(0, entry.expiresAtMs - nowMs),
    }
  }

  async set<T>(
    input: GatewayCacheKeyInput,
    value: T,
    nowMs = Date.now(),
  ): Promise<{ stored: boolean; reason?: 'disabled' | 'volatile' | 'oversize' }> {
    const policy = await this.getPolicy()
    if (!policy.enabled) return { stored: false, reason: 'disabled' }
    const ttlMs = this.resolveToolTtlMs(policy, input.toolName)
    if (ttlMs === null) return { stored: false, reason: 'volatile' }

    let bytes = 0
    try {
      bytes = Buffer.byteLength(JSON.stringify(value), 'utf8')
    } catch {
      this.skippedOversize += 1
      return { stored: false, reason: 'oversize' }
    }
    if (bytes > policy.maxEntryBytes) {
      this.skippedOversize += 1
      return { stored: false, reason: 'oversize' }
    }

    this.pruneExpired(nowMs)
    const key = computeGatewayCacheKey(input)
    this.entries.set(key, {
      key,
      toolName: input.toolName,
      domain: cacheDomainForTool(input.toolName),
      callerIdentity: input.callerIdentity || 'anonymous',
      value: safeClone(value),
      bytes,
      expiresAtMs: nowMs + ttlMs,
      lastAccessMs: nowMs,
    })
    this.evictToCapacity(policy.maxEntries)
    this.evictCallerToCapacity(input.callerIdentity || 'anonymous', policy.maxEntriesPerCaller)
    return { stored: true }
  }

  /**
   * R608: drops the least recently used entries of ONE caller above
   * maxEntriesPerCaller. Another caller's entries are never touched here.
   */
  private evictCallerToCapacity(callerIdentity: string, maxPerCaller: number): void {
    const limit = Math.max(1, maxPerCaller)
    const own: Array<{ key: string; lastAccessMs: number }> = []
    for (const [key, entry] of this.entries.entries()) {
      if (entry.callerIdentity === callerIdentity) own.push({ key, lastAccessMs: entry.lastAccessMs })
    }
    if (own.length <= limit) return
    own.sort((a, b) => a.lastAccessMs - b.lastAccessMs || a.key.localeCompare(b.key))
    for (const item of own.slice(0, own.length - limit)) {
      if (this.entries.delete(item.key)) {
        this.evictions += 1
        this.callerEvictions += 1
      }
    }
  }

  invalidateForMutation(toolName: string): number {
    if (this.entries.size === 0) return 0
    const clean = toolName.trim().toLowerCase()
    if (WILDCARD_MUTATION_TOOLS.has(clean)) {
      const removed = this.entries.size
      this.entries.clear()
      if (removed > 0) this.invalidations += removed
      return removed
    }
    const domains = new Set(invalidationDomainsForTool(toolName))
    if (domains.size === 0) return 0
    let removed = 0
    for (const [key, entry] of this.entries.entries()) {
      if (domains.has(entry.domain)) {
        this.entries.delete(key)
        removed += 1
      }
    }
    if (removed > 0) this.invalidations += removed
    return removed
  }

  purge(filter?: { domain?: string | null; callerIdentity?: string | null }): number {
    const domainFilter = filter?.domain?.trim().toLowerCase() || null
    const callerFilter = filter?.callerIdentity?.trim() || null
    if (!domainFilter && !callerFilter) {
      const removed = this.entries.size
      this.entries.clear()
      if (removed > 0) this.invalidations += removed
      return removed
    }
    let removed = 0
    for (const [key, entry] of this.entries.entries()) {
      if (domainFilter && entry.domain !== domainFilter) continue
      if (callerFilter && entry.callerIdentity !== callerFilter) continue
      this.entries.delete(key)
      removed += 1
    }
    if (removed > 0) this.invalidations += removed
    return removed
  }

  async snapshot(nowMs = Date.now()): Promise<{
    policy: GatewayCachePolicy
    stats: GatewayCacheStats
  }> {
    const policy = await this.getPolicy()
    this.pruneExpired(nowMs)
    let bytesUsed = 0
    for (const entry of this.entries.values()) {
      bytesUsed += entry.bytes
    }
    const totalLookups = this.hits + this.misses
    const hitRate = totalLookups > 0 ? Math.round((this.hits / totalLookups) * 10000) / 10000 : 0
    const topHitTools = [...this.hitsByTool.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10)
      .map(([tool, hits]) => ({ tool, hits }))
    return {
      policy,
      stats: {
        hits: this.hits,
        misses: this.misses,
        hitRate,
        invalidations: this.invalidations,
        evictions: this.evictions,
        callerEvictions: this.callerEvictions,
        skippedOversize: this.skippedOversize,
        skippedVolatile: this.skippedVolatile,
        activeEntries: this.entries.size,
        bytesUsed,
        topHitTools,
      },
    }
  }
}
