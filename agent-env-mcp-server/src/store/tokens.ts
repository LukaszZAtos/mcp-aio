import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { MCP_PROFILE_IDS, sanitizeSessionId, TOOL_GROUPS, type McpProfileId } from '../tools/env.js'

export const SCOPES = [
  'admin',
  'memory:read',
  'memory:write',
  'traces:read',
  'traces:write',
  'skills:read',
  'skills:write',
  'mcp:call',
] as const

export type Scope = (typeof SCOPES)[number]

export type TokenQuotaStatus = 'ok' | 'near_limit' | 'daily_calls_exceeded' | 'monthly_budget_exceeded'

export interface TokenPublicRecord {
  id: string
  label: string
  role: 'admin' | 'agent'
  scopes: Scope[]
  mcpProfile: McpProfileId | null
  mcpAllowedGroups: string[] | null
  defaultSessionId: string | null
  prefix: string
  createdAt: string
  expiresAt: string | null
  lastUsedAt: string | null
  uses: number
  revokedAt: string | null
  expired: boolean
  active: boolean
  maxDailyCalls: number | null
  maxMonthlyCostUsd: number | null
  callsToday: number
  callsTodayDate: string | null
  spentThisMonthUsd: number
  spentMonthKey: string | null
  lastToolCalled: string | null
  lastClientName: string | null
  quotaStatus: TokenQuotaStatus
}

interface StoredTokenRecord {
  id: string
  label: string
  role: 'admin' | 'agent'
  scopes: Scope[]
  mcpProfile?: McpProfileId | null
  mcpAllowedGroups?: string[] | null
  defaultSessionId?: string | null
  prefix: string
  tokenHash: string
  createdAt: string
  expiresAt: string | null
  lastUsedAt: string | null
  uses: number
  revokedAt: string | null
  maxDailyCalls?: number | null
  maxMonthlyCostUsd?: number | null
  callsToday?: number
  callsTodayDate?: string | null
  spentThisMonthUsd?: number
  spentMonthKey?: string | null
  lastToolCalled?: string | null
  lastClientName?: string | null
}

interface TokensFileShape {
  version: 1
  tokens: StoredTokenRecord[]
}

const KNOWN_TOOL_GROUP_SET = new Set(TOOL_GROUPS.map((g) => g.group))
const KNOWN_PROFILE_SET = new Set<string>(MCP_PROFILE_IDS)

function utcDayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10)
}

function utcMonthKey(now = new Date()): string {
  return now.toISOString().slice(0, 7)
}

function secondsUntilNextUtcDay(now = new Date()): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0)
  return Math.max(60, Math.ceil((next - now.getTime()) / 1000))
}

function normalizeQuotaCount(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return null
  return Math.min(1_000_000, Math.floor(num))
}

function normalizeQuotaUsd(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return null
  return Number(Math.min(100_000, num).toFixed(6))
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

export function hasScope(
  caller: { role: 'admin' | 'agent'; scopes: readonly string[] },
  required: Scope,
): boolean {
  if (caller.role === 'admin' || caller.scopes.includes('admin')) {
    return true
  }
  return caller.scopes.includes(required)
}

export class TokenStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  private async load(): Promise<StoredTokenRecord[]> {
    const raw = await readTextFile(this.filePath)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as Partial<TokensFileShape>
      return Array.isArray(parsed.tokens) ? parsed.tokens : []
    } catch {
      return []
    }
  }

  private async persist(tokens: StoredTokenRecord[]): Promise<void> {
    await writeFileAtomic(this.filePath, JSON.stringify({ version: 1, tokens }, null, 2))
  }

  private toPublic(rec: StoredTokenRecord): TokenPublicRecord {
    const now = new Date()
    const today = utcDayKey(now)
    const month = utcMonthKey(now)
    const expired = Boolean(rec.expiresAt && Date.parse(rec.expiresAt) <= Date.now())
    const active = !rec.revokedAt && !expired
    const mcpProfile =
      rec.mcpProfile && KNOWN_PROFILE_SET.has(rec.mcpProfile) ? (rec.mcpProfile as McpProfileId) : null
    const mcpAllowedGroups =
      Array.isArray(rec.mcpAllowedGroups) && rec.mcpAllowedGroups.length > 0
        ? rec.mcpAllowedGroups.filter((g) => KNOWN_TOOL_GROUP_SET.has(g))
        : null
    const defaultSessionId = sanitizeSessionId(rec.defaultSessionId ?? null)
    const maxDailyCalls = normalizeQuotaCount(rec.maxDailyCalls)
    const maxMonthlyCostUsd = normalizeQuotaUsd(rec.maxMonthlyCostUsd)
    const callsToday = rec.callsTodayDate === today ? Math.max(0, Number(rec.callsToday ?? 0)) : 0
    const spentThisMonthUsd =
      rec.spentMonthKey === month ? Number(Math.max(0, Number(rec.spentThisMonthUsd ?? 0)).toFixed(6)) : 0

    let quotaStatus: TokenQuotaStatus = 'ok'
    if (maxMonthlyCostUsd !== null && spentThisMonthUsd >= maxMonthlyCostUsd) {
      quotaStatus = 'monthly_budget_exceeded'
    } else if (maxDailyCalls !== null && callsToday >= maxDailyCalls) {
      quotaStatus = 'daily_calls_exceeded'
    } else if (
      (maxDailyCalls !== null && callsToday >= maxDailyCalls * 0.8) ||
      (maxMonthlyCostUsd !== null && spentThisMonthUsd >= maxMonthlyCostUsd * 0.8)
    ) {
      quotaStatus = 'near_limit'
    }

    return {
      id: rec.id,
      label: rec.label,
      role: rec.role,
      scopes: rec.scopes,
      mcpProfile,
      mcpAllowedGroups: mcpAllowedGroups && mcpAllowedGroups.length > 0 ? mcpAllowedGroups : null,
      defaultSessionId,
      prefix: rec.prefix,
      createdAt: rec.createdAt,
      expiresAt: rec.expiresAt,
      lastUsedAt: rec.lastUsedAt,
      uses: rec.uses,
      revokedAt: rec.revokedAt,
      expired,
      active,
      maxDailyCalls,
      maxMonthlyCostUsd,
      callsToday,
      callsTodayDate: rec.callsTodayDate ?? null,
      spentThisMonthUsd,
      spentMonthKey: rec.spentMonthKey ?? null,
      lastToolCalled: rec.lastToolCalled ?? null,
      lastClientName: rec.lastClientName ?? null,
      quotaStatus,
    }
  }

  async create(input: {
    label: string
    role?: 'admin' | 'agent'
    scopes?: Scope[]
    mcpProfile?: McpProfileId | null
    mcpAllowedGroups?: string[] | null
    defaultSessionId?: string | null
    expiresInDays?: number | null
    maxDailyCalls?: number | null
    maxMonthlyCostUsd?: number | null
  }): Promise<{ record: TokenPublicRecord; token: string }> {
    const role = input.role ?? 'agent'
    const defaultScopes: Scope[] =
      role === 'admin'
        ? [...SCOPES]
        : ['memory:read', 'memory:write', 'traces:read', 'traces:write', 'skills:read', 'mcp:call']
    const scopes = Array.from(new Set(input.scopes && input.scopes.length > 0 ? input.scopes : defaultScopes))
    const mcpProfile =
      input.mcpProfile && KNOWN_PROFILE_SET.has(input.mcpProfile) ? (input.mcpProfile as McpProfileId) : null
    const cleanedGroups = Array.isArray(input.mcpAllowedGroups)
      ? Array.from(new Set(input.mcpAllowedGroups.map((g) => g.trim().toLowerCase()).filter((g) => KNOWN_TOOL_GROUP_SET.has(g))))
      : []
    const mcpAllowedGroups = cleanedGroups.length > 0 ? cleanedGroups : null
    const defaultSessionId = input.defaultSessionId ? sanitizeSessionId(input.defaultSessionId) : null
    if (input.defaultSessionId && !defaultSessionId) {
      throw new Error('Domyślne ID sesji musi mieć 3–64 znaki (litery, cyfry, ._:- bez ..).')
    }

    const rawToken = `aenv_${randomBytes(24).toString('base64url')}`
    const prefix = rawToken.slice(0, 12)
    const now = new Date()
    const expiresAt =
      input.expiresInDays && input.expiresInDays > 0
        ? new Date(now.getTime() + input.expiresInDays * 86_400_000).toISOString()
        : null

    const stored: StoredTokenRecord = {
      id: `tok_${randomBytes(5).toString('hex')}`,
      label: input.label.trim(),
      role,
      scopes,
      mcpProfile,
      mcpAllowedGroups,
      defaultSessionId,
      prefix,
      tokenHash: sha256Hex(rawToken),
      createdAt: now.toISOString(),
      expiresAt,
      lastUsedAt: null,
      uses: 0,
      revokedAt: null,
      maxDailyCalls: normalizeQuotaCount(input.maxDailyCalls),
      maxMonthlyCostUsd: normalizeQuotaUsd(input.maxMonthlyCostUsd),
      callsToday: 0,
      callsTodayDate: utcDayKey(now),
      spentThisMonthUsd: 0,
      spentMonthKey: utcMonthKey(now),
      lastToolCalled: null,
      lastClientName: null,
    }

    await withLock(this.lockDir, 'tokens', async () => {
      const tokens = await this.load()
      tokens.unshift(stored)
      await this.persist(tokens)
    })

    return { record: this.toPublic(stored), token: rawToken }
  }

  async list(): Promise<TokenPublicRecord[]> {
    const tokens = await this.load()
    return tokens.map((t) => this.toPublic(t))
  }

  async verify(rawToken: string): Promise<TokenPublicRecord | null> {
    if (!rawToken.startsWith('aenv_')) return null
    const incomingHash = Buffer.from(sha256Hex(rawToken), 'hex')
    const tokens = await this.load()
    const match = tokens.find((t) => {
      const candidate = Buffer.from(t.tokenHash, 'hex')
      return candidate.length === incomingHash.length && timingSafeEqual(candidate, incomingHash)
    })
    if (!match) return null
    const pub = this.toPublic(match)
    if (!pub.active) return null

    // Best-effort usage tracking
    await withLock(this.lockDir, 'tokens', async () => {
      const current = await this.load()
      const target = current.find((t) => t.id === match.id)
      if (!target) return
      target.lastUsedAt = new Date().toISOString()
      target.uses += 1
      await this.persist(current)
    }).catch(() => {})

    return pub
  }

  async updateQuota(
    id: string,
    input: { maxDailyCalls?: number | null; maxMonthlyCostUsd?: number | null },
  ): Promise<TokenPublicRecord | null> {
    return withLock(this.lockDir, 'tokens', async () => {
      const tokens = await this.load()
      const target = tokens.find((t) => t.id === id)
      if (!target) return null
      if (input.maxDailyCalls !== undefined) {
        target.maxDailyCalls = normalizeQuotaCount(input.maxDailyCalls)
      }
      if (input.maxMonthlyCostUsd !== undefined) {
        target.maxMonthlyCostUsd = normalizeQuotaUsd(input.maxMonthlyCostUsd)
      }
      await this.persist(tokens)
      return this.toPublic(target)
    })
  }

  async checkQuotaAndConsume(
    id: string,
    input?: {
      estimatedCostUsd?: number
      toolName?: string | null
      clientName?: string | null
      dryRun?: boolean
    },
  ): Promise<{
    allowed: boolean
    statusCode: 200 | 429 | 402
    reason?: string
    retryAfterSeconds?: number
    record: TokenPublicRecord | null
  }> {
    return withLock(this.lockDir, 'tokens', async () => {
      const tokens = await this.load()
      const target = tokens.find((t) => t.id === id)
      if (!target) {
        return { allowed: true, statusCode: 200 as const, record: null }
      }
      const now = new Date()
      const today = utcDayKey(now)
      const month = utcMonthKey(now)
      if (target.callsTodayDate !== today) {
        target.callsToday = 0
        target.callsTodayDate = today
      }
      if (target.spentMonthKey !== month) {
        target.spentThisMonthUsd = 0
        target.spentMonthKey = month
      }

      const maxCalls = normalizeQuotaCount(target.maxDailyCalls)
      const maxCost = normalizeQuotaUsd(target.maxMonthlyCostUsd)
      const currentCalls = Math.max(0, Number(target.callsToday ?? 0))
      const currentSpend = Math.max(0, Number(target.spentThisMonthUsd ?? 0))

      if (maxCalls !== null && currentCalls >= maxCalls) {
        return {
          allowed: false,
          statusCode: 429 as const,
          retryAfterSeconds: secondsUntilNextUtcDay(now),
          reason: `Przekroczono dzienny limit wywołań dla tokenu (${currentCalls}/${maxCalls}).`,
          record: this.toPublic(target),
        }
      }
      if (maxCost !== null && currentSpend >= maxCost) {
        return {
          allowed: false,
          statusCode: 402 as const,
          reason: `Przekroczono miesięczny limit kosztu USD dla tokenu ($${currentSpend.toFixed(4)} / $${maxCost.toFixed(2)}).`,
          record: this.toPublic(target),
        }
      }

      if (!input?.dryRun) {
        target.callsToday = currentCalls + 1
        const addCost = Number.isFinite(input?.estimatedCostUsd) && (input?.estimatedCostUsd ?? 0) > 0
          ? Number(input!.estimatedCostUsd)
          : 0
        target.spentThisMonthUsd = Number((currentSpend + addCost).toFixed(6))
        target.lastUsedAt = now.toISOString()
        if (input?.toolName) target.lastToolCalled = input.toolName.slice(0, 80)
        if (input?.clientName) target.lastClientName = input.clientName.slice(0, 80)
        await this.persist(tokens)
      }

      return { allowed: true, statusCode: 200 as const, record: this.toPublic(target) }
    })
  }

  async recordSpend(
    id: string,
    deltaUsd: number,
    meta?: { toolName?: string | null; clientName?: string | null },
  ): Promise<TokenPublicRecord | null> {
    if (!Number.isFinite(deltaUsd) || deltaUsd < 0) return null
    return withLock(this.lockDir, 'tokens', async () => {
      const tokens = await this.load()
      const target = tokens.find((t) => t.id === id)
      if (!target) return null
      const now = new Date()
      const month = utcMonthKey(now)
      if (target.spentMonthKey !== month) {
        target.spentThisMonthUsd = 0
        target.spentMonthKey = month
      }
      target.spentThisMonthUsd = Number((Math.max(0, Number(target.spentThisMonthUsd ?? 0)) + deltaUsd).toFixed(6))
      if (meta?.toolName) target.lastToolCalled = meta.toolName.slice(0, 80)
      if (meta?.clientName) target.lastClientName = meta.clientName.slice(0, 80)
      await this.persist(tokens)
      return this.toPublic(target)
    })
  }

  async revoke(id: string): Promise<TokenPublicRecord | null> {
    return withLock(this.lockDir, 'tokens', async () => {
      const tokens = await this.load()
      const target = tokens.find((t) => t.id === id)
      if (!target) return null
      if (!target.revokedAt) {
        target.revokedAt = new Date().toISOString()
        await this.persist(tokens)
      }
      return this.toPublic(target)
    })
  }
}
