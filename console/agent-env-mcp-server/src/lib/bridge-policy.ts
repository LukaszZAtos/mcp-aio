import { join } from 'node:path'

import type { BridgedServerRecord } from '../store/bridge.js'
import { assertKnownSchema, STORE_SCHEMA_VERSION } from '../store/schema.js'
import { ensureDir, writeFileAtomic } from './fsx.js'
import { CorruptStateFileError, readJsonStateFile } from './json-store.js'
import { withLock } from './lock.js'

export type BridgeEgressMode = 'reject' | 'strip'

/**
 * Enforcement wrapper for MCP bridge calls (mcp_bridge_call and mounted bridge_*
 * tools). The console REST route already evaluates the policy itself; every
 * other bridge call path must go through this helper so the configured
 * allowlist, egress fields, call budget, circuit breaker and timeout apply.
 */
export async function runWithBridgePolicy<T extends { isError?: boolean }>(
  store: BridgePolicyStore,
  input: { serverId: string; toolName: string; args: Record<string, unknown> },
  run: (sanitizedArgs: Record<string, unknown>) => Promise<T>,
): Promise<T> {
  const decision = await store.evaluateCall(input.serverId, input.toolName, input.args)
  if (!decision.allowed) {
    throw new Error(
      `BRIDGE_POLICY_${decision.code.toUpperCase()}: ${decision.reason ?? decision.code}`,
    )
  }
  const policy = await store.getPolicy(input.serverId)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const result = await Promise.race([
      run(decision.sanitizedArgs),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Bridge call timed out after ${policy.timeoutMs} ms.`)),
          policy.timeoutMs,
        )
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer)
    })
    await store.recordOutcome(
      input.serverId,
      result.isError !== true,
      result.isError === true ? 'bridge tool returned isError' : null,
    )
    return result
  } catch (error) {
    await store.recordOutcome(
      input.serverId,
      false,
      (error instanceof Error ? error.message : 'bridge call failed').slice(0, 200),
    )
    throw error
  }
}
export type BridgeCircuitState = 'closed' | 'open' | 'half_open'

export interface BridgeCircuitBreakerConfig {
  failureThreshold: number
  cooldownMs: number
}

export interface BridgeTrustPolicy {
  serverId: string
  /** Exact names or simple '*' glob patterns. null = allow all (except deniedTools); [] = deny all. */
  allowedTools: string[] | null
  /** Always takes precedence over allowedTools. */
  deniedTools: string[]
  /** Top-level or dot-path argument fields allowed to leave the trust boundary. null = allow all. */
  allowedEgressFields: string[] | null
  /** Behavior when an outgoing argument contains a field outside allowedEgressFields. Default 'reject'. */
  egressMode: BridgeEgressMode
  /** Bounded per-call timeout in ms (1000..120000, default 15000). */
  timeoutMs: number
  /** Optional per-window call limit. null = unlimited. */
  maxCallsPerWindow: number | null
  /** Budget window length in ms (1000..86400000, default 60000). */
  windowMs: number
  circuitBreaker: BridgeCircuitBreakerConfig
  updatedAt: string
}

export type BridgeTrustPolicyPatch = Partial<Omit<BridgeTrustPolicy, 'serverId' | 'updatedAt' | 'circuitBreaker'>> & {
  circuitBreaker?: Partial<BridgeCircuitBreakerConfig>
}

export interface BridgeCircuitSnapshot {
  serverId: string
  state: BridgeCircuitState
  consecutiveFailures: number
  totalFailures: number
  totalSuccesses: number
  lastFailureAt: string | null
  lastSuccessAt: string | null
  lastError: string | null
  openedAt: string | null
  cooldownRemainingMs: number
}

export type BridgeEvalCode =
  | 'ok'
  | 'tool_denied'
  | 'tool_not_in_allowlist'
  | 'egress_field_blocked'
  | 'call_budget_exceeded'
  | 'circuit_open'

export interface BridgeCallEvaluation {
  allowed: boolean
  statusCode: 200 | 403 | 429 | 503
  reason: string | null
  code: BridgeEvalCode
  degraded: boolean
  sanitizedArgs: Record<string, unknown>
  blockedFields: string[]
  circuitState: BridgeCircuitState
  callsInWindow: number
  maxCallsPerWindow: number | null
}

export interface BridgeHealthEntry {
  id: string
  name: string
  enabled: boolean
  status: 'healthy' | 'degraded' | 'open_circuit' | 'disabled'
  circuit: BridgeCircuitSnapshot
  policySummary: {
    hasToolAllowlist: boolean
    deniedToolsCount: number
    hasEgressFilter: boolean
    egressMode: BridgeEgressMode
    maxCallsPerWindow: number | null
    timeoutMs: number
  }
}

export interface BridgeHealthReport {
  summary: {
    total: number
    healthy: number
    degraded: number
    openCircuit: number
    disabled: number
  }
  servers: BridgeHealthEntry[]
}

interface BridgePolicyFile {
  schemaVersion: number
  version: 1
  policies: Record<string, BridgeTrustPolicy>
}

interface BridgeCircuitInternal {
  state: BridgeCircuitState
  consecutiveFailures: number
  totalFailures: number
  totalSuccesses: number
  lastFailureMs: number | null
  lastSuccessMs: number | null
  lastError: string | null
  openedAtMs: number | null
}

const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_WINDOW_MS = 60_000
const DEFAULT_FAILURE_THRESHOLD = 3
const DEFAULT_COOLDOWN_MS = 30_000
const MAX_EGRESS_DEPTH = 8
const MAX_PATTERN_COUNT = 200
const MAX_PATTERN_LEN = 160

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)))
}

function normalizeStringList(list: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of list) {
    const clean = item.trim().slice(0, MAX_PATTERN_LEN)
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
    if (out.length >= MAX_PATTERN_COUNT) break
  }
  return out
}

/**
 * Safe linear wildcard matcher supporting `*` without exposing arbitrary regex (ReDoS-free).
 */
export function matchesToolPattern(toolName: string, pattern: string): boolean {
  if (pattern === '*') return true
  if (!pattern.includes('*')) return toolName === pattern
  const parts = pattern.split('*')
  let cursor = 0
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!
    if (part.length === 0) continue
    if (i === 0) {
      if (!toolName.startsWith(part)) return false
      cursor = part.length
      continue
    }
    if (i === parts.length - 1) {
      if (!toolName.endsWith(part)) return false
      return toolName.length - part.length >= cursor
    }
    const idx = toolName.indexOf(part, cursor)
    if (idx === -1) return false
    cursor = idx + part.length
  }
  return true
}

function normalizeFieldAllowlist(fields: readonly string[]): string[] {
  return normalizeStringList(fields.map((f) => f.trim()).filter(Boolean))
}

function isFieldPathAllowed(path: string, allowSet: Set<string>, allowList: string[]): boolean {
  if (allowSet.has(path)) return true
  // If a parent path is explicitly allowlisted (e.g. "filter"), nested keys under it are allowed.
  for (const allowed of allowList) {
    if (path.startsWith(`${allowed}.`)) return true
  }
  return false
}

function hasAllowedDescendant(path: string, allowList: string[]): boolean {
  const prefix = `${path}.`
  return allowList.some((allowed) => allowed.startsWith(prefix))
}

function walkEgressObject(
  input: Record<string, unknown>,
  allowSet: Set<string>,
  allowList: string[],
  prefix: string,
  depth: number,
  blockedFields: string[],
): Record<string, unknown> {
  if (depth > MAX_EGRESS_DEPTH) {
    if (prefix) blockedFields.push(prefix)
    return {}
  }
  const filtered: Record<string, unknown> = {}
  // defineProperty keeps keys such as "__proto__" as plain own data, never a prototype change.
  const setOwn = (key: string, value: unknown): void => {
    Object.defineProperty(filtered, key, { value, enumerable: true, configurable: true, writable: true })
  }
  for (const [key, value] of Object.entries(input)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (isFieldPathAllowed(path, allowSet, allowList)) {
      setOwn(key, value)
      continue
    }
    if (isPlainObject(value) && hasAllowedDescendant(path, allowList)) {
      const nested = walkEgressObject(value, allowSet, allowList, path, depth + 1, blockedFields)
      if (Object.keys(nested).length > 0) {
        setOwn(key, nested)
      }
      continue
    }
    blockedFields.push(path)
  }
  return filtered
}

export function filterBridgeEgressArgs(
  args: Record<string, unknown>,
  allowedEgressFields: string[] | null,
  mode: BridgeEgressMode,
): { ok: boolean; sanitizedArgs: Record<string, unknown>; blockedFields: string[] } {
  if (allowedEgressFields === null) {
    return { ok: true, sanitizedArgs: args, blockedFields: [] }
  }
  const allowList = normalizeFieldAllowlist(allowedEgressFields)
  const allowSet = new Set(allowList)
  const blockedFields: string[] = []
  const filtered = walkEgressObject(args, allowSet, allowList, '', 0, blockedFields)

  if (mode === 'reject' && blockedFields.length > 0) {
    return { ok: false, sanitizedArgs: {}, blockedFields }
  }
  return { ok: true, sanitizedArgs: filtered, blockedFields }
}

export function defaultBridgeTrustPolicy(serverId: string): BridgeTrustPolicy {
  return {
    serverId,
    allowedTools: null,
    deniedTools: [],
    allowedEgressFields: null,
    egressMode: 'reject',
    timeoutMs: DEFAULT_TIMEOUT_MS,
    maxCallsPerWindow: null,
    windowMs: DEFAULT_WINDOW_MS,
    circuitBreaker: {
      failureThreshold: DEFAULT_FAILURE_THRESHOLD,
      cooldownMs: DEFAULT_COOLDOWN_MS,
    },
    updatedAt: new Date(0).toISOString(),
  }
}

export class BridgePolicyStore {
  private readonly file: string
  private readonly lockDir: string
  private readonly windows = new Map<string, number[]>()
  private readonly circuits = new Map<string, BridgeCircuitInternal>()

  constructor(home: string) {
    this.file = join(home, 'bridge-policies.json')
    this.lockDir = join(home, '.locks')
  }

  private async readMap(): Promise<Record<string, BridgeTrustPolicy>> {
    const read = await readJsonStateFile(this.file, { store: 'bridge-policies' })
    if (!read.ok) {
      if (read.corrupt && read.error instanceof CorruptStateFileError) throw read.error
      throw read.error
    }
    if (read.missing || read.value === null) return {}
    assertKnownSchema(read.value, this.file)
    const raw = read.value as Partial<BridgePolicyFile>
    if (!raw || !isPlainObject(raw.policies)) return {}
    return raw.policies as Record<string, BridgeTrustPolicy>
  }

  private async writeMap(policies: Record<string, BridgeTrustPolicy>): Promise<void> {
    await ensureDir(this.lockDir)
    const payload: BridgePolicyFile = {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      policies,
    }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async getPolicy(serverId: string): Promise<BridgeTrustPolicy> {
    const policies = await this.readMap()
    const saved = policies[serverId]
    if (!saved) return defaultBridgeTrustPolicy(serverId)
    return {
      ...defaultBridgeTrustPolicy(serverId),
      ...saved,
      serverId,
      circuitBreaker: {
        failureThreshold: clampInt(saved.circuitBreaker?.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD, 1, 20),
        cooldownMs: clampInt(saved.circuitBreaker?.cooldownMs ?? DEFAULT_COOLDOWN_MS, 1000, 600_000),
      },
    }
  }

  async listPolicies(): Promise<BridgeTrustPolicy[]> {
    const policies = await this.readMap()
    return Object.values(policies).sort((a, b) => a.serverId.localeCompare(b.serverId))
  }

  async setPolicy(serverId: string, patch: BridgeTrustPolicyPatch): Promise<BridgeTrustPolicy> {
    const cleanId = serverId.trim()
    if (!cleanId) throw new Error('Bridge server id is required.')
    return withLock(this.lockDir, 'bridge-policies', async () => {
      const policies = await this.readMap()
      const current = policies[cleanId]
        ? { ...defaultBridgeTrustPolicy(cleanId), ...policies[cleanId] }
        : defaultBridgeTrustPolicy(cleanId)

      const next: BridgeTrustPolicy = {
        serverId: cleanId,
        allowedTools:
          patch.allowedTools === undefined
            ? current.allowedTools
            : patch.allowedTools === null
              ? null
              : normalizeStringList(patch.allowedTools),
        deniedTools:
          patch.deniedTools === undefined
            ? current.deniedTools
            : normalizeStringList(patch.deniedTools),
        allowedEgressFields:
          patch.allowedEgressFields === undefined
            ? current.allowedEgressFields
            : patch.allowedEgressFields === null
              ? null
              : normalizeFieldAllowlist(patch.allowedEgressFields),
        egressMode: patch.egressMode === 'strip' || patch.egressMode === 'reject'
          ? patch.egressMode
          : current.egressMode,
        timeoutMs:
          patch.timeoutMs === undefined
            ? current.timeoutMs
            : clampInt(patch.timeoutMs, 1000, 120_000),
        maxCallsPerWindow:
          patch.maxCallsPerWindow === undefined
            ? current.maxCallsPerWindow
            : patch.maxCallsPerWindow === null
              ? null
              : clampInt(patch.maxCallsPerWindow, 0, 100_000),
        windowMs:
          patch.windowMs === undefined
            ? current.windowMs
            : clampInt(patch.windowMs, 1000, 86_400_000),
        circuitBreaker: {
          failureThreshold:
            patch.circuitBreaker?.failureThreshold === undefined
              ? current.circuitBreaker.failureThreshold
              : clampInt(patch.circuitBreaker.failureThreshold, 1, 20),
          cooldownMs:
            patch.circuitBreaker?.cooldownMs === undefined
              ? current.circuitBreaker.cooldownMs
              : clampInt(patch.circuitBreaker.cooldownMs, 1000, 600_000),
        },
        updatedAt: new Date().toISOString(),
      }
      policies[cleanId] = next
      await this.writeMap(policies)
      return next
    })
  }

  private getOrCreateCircuit(serverId: string): BridgeCircuitInternal {
    let entry = this.circuits.get(serverId)
    if (!entry) {
      entry = {
        state: 'closed',
        consecutiveFailures: 0,
        totalFailures: 0,
        totalSuccesses: 0,
        lastFailureMs: null,
        lastSuccessMs: null,
        lastError: null,
        openedAtMs: null,
      }
      this.circuits.set(serverId, entry)
    }
    return entry
  }

  private refreshCircuitState(
    entry: BridgeCircuitInternal,
    cooldownMs: number,
    nowMs: number,
  ): { state: BridgeCircuitState; cooldownRemainingMs: number } {
    if (entry.state === 'open' && entry.openedAtMs !== null) {
      const elapsed = nowMs - entry.openedAtMs
      if (elapsed >= cooldownMs) {
        entry.state = 'half_open'
        return { state: 'half_open', cooldownRemainingMs: 0 }
      }
      return { state: 'open', cooldownRemainingMs: Math.max(0, cooldownMs - elapsed) }
    }
    return { state: entry.state, cooldownRemainingMs: 0 }
  }

  private toCircuitSnapshot(
    serverId: string,
    entry: BridgeCircuitInternal,
    cooldownMs: number,
    nowMs: number,
  ): BridgeCircuitSnapshot {
    const { state, cooldownRemainingMs } = this.refreshCircuitState(entry, cooldownMs, nowMs)
    return {
      serverId,
      state,
      consecutiveFailures: entry.consecutiveFailures,
      totalFailures: entry.totalFailures,
      totalSuccesses: entry.totalSuccesses,
      lastFailureAt: entry.lastFailureMs === null ? null : new Date(entry.lastFailureMs).toISOString(),
      lastSuccessAt: entry.lastSuccessMs === null ? null : new Date(entry.lastSuccessMs).toISOString(),
      lastError: entry.lastError,
      openedAt: entry.openedAtMs === null ? null : new Date(entry.openedAtMs).toISOString(),
      cooldownRemainingMs,
    }
  }

  async getCircuitSnapshot(serverId: string, nowMs = Date.now()): Promise<BridgeCircuitSnapshot> {
    const policy = await this.getPolicy(serverId)
    const entry = this.getOrCreateCircuit(serverId)
    return this.toCircuitSnapshot(serverId, entry, policy.circuitBreaker.cooldownMs, nowMs)
  }

  async evaluateCall(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    options?: { dryRun?: boolean; nowMs?: number },
  ): Promise<BridgeCallEvaluation> {
    const nowMs = options?.nowMs ?? Date.now()
    const dryRun = options?.dryRun === true
    const policy = await this.getPolicy(serverId)
    const circuit = this.getOrCreateCircuit(serverId)
    const { state: circuitState, cooldownRemainingMs } = this.refreshCircuitState(
      circuit,
      policy.circuitBreaker.cooldownMs,
      nowMs,
    )

    const cutoff = nowMs - policy.windowMs
    const recent = (this.windows.get(serverId) ?? []).filter((ts) => ts > cutoff)
    this.windows.set(serverId, recent)

    if (circuitState === 'open') {
      return {
        allowed: false,
        statusCode: 503,
        reason: `Bridge circuit breaker is open (cooldown ${Math.ceil(cooldownRemainingMs / 1000)}s remaining). Marked degraded to protect active runs.`,
        code: 'circuit_open',
        degraded: true,
        sanitizedArgs: {},
        blockedFields: [],
        circuitState,
        callsInWindow: recent.length,
        maxCallsPerWindow: policy.maxCallsPerWindow,
      }
    }

    if (policy.deniedTools.some((pattern) => matchesToolPattern(toolName, pattern))) {
      return {
        allowed: false,
        statusCode: 403,
        reason: `Tool "${toolName}" is explicitly denied by bridge trust policy.`,
        code: 'tool_denied',
        degraded: circuitState === 'half_open',
        sanitizedArgs: {},
        blockedFields: [],
        circuitState,
        callsInWindow: recent.length,
        maxCallsPerWindow: policy.maxCallsPerWindow,
      }
    }

    if (policy.allowedTools !== null && !policy.allowedTools.some((pattern) => matchesToolPattern(toolName, pattern))) {
      return {
        allowed: false,
        statusCode: 403,
        reason: `Tool "${toolName}" is not in the bridge allowlist.`,
        code: 'tool_not_in_allowlist',
        degraded: circuitState === 'half_open',
        sanitizedArgs: {},
        blockedFields: [],
        circuitState,
        callsInWindow: recent.length,
        maxCallsPerWindow: policy.maxCallsPerWindow,
      }
    }

    const egress = filterBridgeEgressArgs(args, policy.allowedEgressFields, policy.egressMode)
    if (!egress.ok) {
      return {
        allowed: false,
        statusCode: 403,
        reason: `Outgoing argument field(s) blocked by egress policy: ${egress.blockedFields.join(', ')}.`,
        code: 'egress_field_blocked',
        degraded: circuitState === 'half_open',
        sanitizedArgs: {},
        blockedFields: egress.blockedFields,
        circuitState,
        callsInWindow: recent.length,
        maxCallsPerWindow: policy.maxCallsPerWindow,
      }
    }

    if (policy.maxCallsPerWindow !== null && recent.length >= policy.maxCallsPerWindow) {
      return {
        allowed: false,
        statusCode: 429,
        reason: `Bridge call budget exceeded (${recent.length}/${policy.maxCallsPerWindow} per ${Math.round(policy.windowMs / 1000)}s window).`,
        code: 'call_budget_exceeded',
        degraded: circuitState === 'half_open',
        sanitizedArgs: {},
        blockedFields: egress.blockedFields,
        circuitState,
        callsInWindow: recent.length,
        maxCallsPerWindow: policy.maxCallsPerWindow,
      }
    }

    if (!dryRun) {
      recent.push(nowMs)
      this.windows.set(serverId, recent)
    }

    return {
      allowed: true,
      statusCode: 200,
      reason: null,
      code: 'ok',
      degraded: circuitState === 'half_open',
      sanitizedArgs: egress.sanitizedArgs,
      blockedFields: egress.blockedFields,
      circuitState,
      callsInWindow: recent.length,
      maxCallsPerWindow: policy.maxCallsPerWindow,
    }
  }

  async recordOutcome(
    serverId: string,
    ok: boolean,
    error?: string | null,
    nowMs = Date.now(),
  ): Promise<BridgeCircuitSnapshot> {
    const policy = await this.getPolicy(serverId)
    const entry = this.getOrCreateCircuit(serverId)
    if (ok) {
      entry.state = 'closed'
      entry.consecutiveFailures = 0
      entry.totalSuccesses += 1
      entry.lastSuccessMs = nowMs
      entry.openedAtMs = null
      entry.lastError = null
    } else {
      entry.consecutiveFailures += 1
      entry.totalFailures += 1
      entry.lastFailureMs = nowMs
      entry.lastError = error ? error.slice(0, 200) : 'bridge call failed'
      if (entry.consecutiveFailures >= policy.circuitBreaker.failureThreshold) {
        entry.state = 'open'
        entry.openedAtMs = nowMs
      }
    }
    return this.toCircuitSnapshot(serverId, entry, policy.circuitBreaker.cooldownMs, nowMs)
  }

  resetCircuit(serverId: string): BridgeCircuitSnapshot {
    const entry = this.getOrCreateCircuit(serverId)
    entry.state = 'closed'
    entry.consecutiveFailures = 0
    entry.openedAtMs = null
    entry.lastError = null
    return {
      serverId,
      state: 'closed',
      consecutiveFailures: 0,
      totalFailures: entry.totalFailures,
      totalSuccesses: entry.totalSuccesses,
      lastFailureAt: entry.lastFailureMs === null ? null : new Date(entry.lastFailureMs).toISOString(),
      lastSuccessAt: entry.lastSuccessMs === null ? null : new Date(entry.lastSuccessMs).toISOString(),
      lastError: null,
      openedAt: null,
      cooldownRemainingMs: 0,
    }
  }

  async buildHealthReport(
    servers: BridgedServerRecord[],
    nowMs = Date.now(),
  ): Promise<BridgeHealthReport> {
    const policies = await this.readMap()
    const entries: BridgeHealthEntry[] = []
    let healthy = 0
    let degraded = 0
    let openCircuit = 0
    let disabled = 0

    for (const srv of servers) {
      const saved = policies[srv.id]
      const policy = saved
        ? {
            ...defaultBridgeTrustPolicy(srv.id),
            ...saved,
            circuitBreaker: {
              failureThreshold: clampInt(saved.circuitBreaker?.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD, 1, 20),
              cooldownMs: clampInt(saved.circuitBreaker?.cooldownMs ?? DEFAULT_COOLDOWN_MS, 1000, 600_000),
            },
          }
        : defaultBridgeTrustPolicy(srv.id)
      const entry = this.getOrCreateCircuit(srv.id)
      const circuit = this.toCircuitSnapshot(srv.id, entry, policy.circuitBreaker.cooldownMs, nowMs)

      let status: BridgeHealthEntry['status']
      if (!srv.enabled) {
        status = 'disabled'
        disabled += 1
      } else if (circuit.state === 'open') {
        status = 'open_circuit'
        openCircuit += 1
      } else if (circuit.state === 'half_open' || srv.pinStatus === 'drift_detected' || Boolean(srv.lastError)) {
        status = 'degraded'
        degraded += 1
      } else {
        status = 'healthy'
        healthy += 1
      }

      entries.push({
        id: srv.id,
        name: srv.name,
        enabled: srv.enabled,
        status,
        circuit,
        policySummary: {
          hasToolAllowlist: policy.allowedTools !== null,
          deniedToolsCount: policy.deniedTools.length,
          hasEgressFilter: policy.allowedEgressFields !== null,
          egressMode: policy.egressMode,
          maxCallsPerWindow: policy.maxCallsPerWindow,
          timeoutMs: policy.timeoutMs,
        },
      })
    }

    return {
      summary: {
        total: entries.length,
        healthy,
        degraded,
        openCircuit,
        disabled,
      },
      servers: entries,
    }
  }
}
