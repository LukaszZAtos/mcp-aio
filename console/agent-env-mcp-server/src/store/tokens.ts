import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { CorruptStateFileError, readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { assertKnownSchema, STORE_SCHEMA_VERSION } from './schema.js'
import { MCP_PROFILE_IDS, sanitizeSessionId, TOOL_GROUPS, type McpProfileId } from '../tools/env.js'
import {
  builtinDefaultTokenBudget,
  normalizeTokenBudgetConfig,
  readTokenBudgetConfig,
  type TokenBudgetConfig,
} from '../lib/token-period-budget.js'

/**
 * Scopes that apply to the MCP endpoint and its discovery metadata.
 * The list is defined once here and spread into SCOPES below, so token
 * validation, enforcement and /.well-known metadata read the same registry.
 */
export const MCP_SCOPES = ['mcp:call', 'mcp:write', 'admin'] as const

export const SCOPES = [
  'memory:read',
  'memory:write',
  'traces:read',
  'traces:write',
  'skills:read',
  'skills:write',
  'agents:read',
  'agents:write',
  'agents:command',
  ...MCP_SCOPES,
] as const

export type Scope = (typeof SCOPES)[number]

export interface TokenPublicRecord {
  id: string
  label: string
  role: 'admin' | 'agent'
  scopes: Scope[]
  mcpProfile: McpProfileId | null
  mcpAllowedGroups: string[] | null
  defaultSessionId: string | null
  /** The registry agent this token belongs to, when the console made it. */
  agentId: string | null
  prefix: string
  createdAt: string
  expiresAt: string | null
  lastUsedAt: string | null
  uses: number
  revokedAt: string | null
  /** R122: DPoP key thumbprint (jkt) binding for ID-JAG tokens; null for ordinary Bearer tokens. */
  dpopJkt: string | null
  expired: boolean
  active: boolean
}

interface StoredTokenRecord {
  id: string
  label: string
  role: 'admin' | 'agent'
  scopes: Scope[]
  mcpProfile?: McpProfileId | null
  mcpAllowedGroups?: string[] | null
  defaultSessionId?: string | null
  agentId?: string | null
  prefix: string
  tokenHash: string
  createdAt: string
  expiresAt: string | null
  lastUsedAt: string | null
  uses: number
  revokedAt: string | null
  dpopJkt?: string | null
  /** R210: optional per-token period budget; never included in TokenPublicRecord. */
  budget?: TokenBudgetConfig | null
}

interface TokensFileShape {
  schemaVersion: number
  version: 1
  tokens: StoredTokenRecord[]
}

/**
 * The published package CLI writes the same file with `hash` instead of
 * `tokenHash`, so a record from either writer is read into one shape here.
 */
type TokenRecordOnDisk = StoredTokenRecord & { hash?: unknown }

const KNOWN_TOOL_GROUP_SET = new Set(TOOL_GROUPS.map((g) => g.group))
const KNOWN_PROFILE_SET = new Set<string>(MCP_PROFILE_IDS)

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

export function hasScope(caller: { role: 'admin' | 'agent'; scopes: readonly string[] }, required: Scope): boolean {
  // A role alone does not widen a token: a token minted as admin with an
  // explicit narrow scope list stays narrow, and only the 'admin' scope gives
  // every right. Admin tokens without a list get all SCOPES at create time.
  if (caller.scopes.includes('admin')) {
    return true
  }
  return caller.scopes.includes(required)
}

export type DefaultBudgetPolicySource = 'builtin' | 'configured' | 'disabled'

export interface DefaultBudgetPolicyInfo {
  policy: TokenBudgetConfig | null
  source: DefaultBudgetPolicySource
  enabled: boolean
  builtin: TokenBudgetConfig
}

export class TokenStore {
  private readonly lockDir: string
  private readonly policyPath: string

  constructor(private readonly filePath: string) {
    this.lockDir = join(dirname(filePath), '.locks')
    this.policyPath = join(dirname(filePath), 'token-budget-policy.json')
  }

  /** R581: default budget policy for new keys; absent file means the built-in policy. */
  async getDefaultBudgetPolicy(): Promise<DefaultBudgetPolicyInfo> {
    const raw = await readFile(this.policyPath, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (raw === null) {
      const policy = builtinDefaultTokenBudget()
      return { policy, source: 'builtin', enabled: true, builtin: builtinDefaultTokenBudget() }
    }
    try {
      const parsed = JSON.parse(raw) as { policy?: unknown }
      if (parsed && typeof parsed === 'object' && parsed.policy === null) {
        return { policy: null, source: 'disabled', enabled: false, builtin: builtinDefaultTokenBudget() }
      }
      const policy = parsed && typeof parsed === 'object' ? readTokenBudgetConfig(parsed.policy) : null
      if (policy) return { policy, source: 'configured', enabled: true, builtin: builtinDefaultTokenBudget() }
    } catch {
      // A corrupt policy file falls back to the built-in safety cap.
    }
    const fallback = builtinDefaultTokenBudget()
    return { policy: fallback, source: 'builtin', enabled: true, builtin: builtinDefaultTokenBudget() }
  }

  async setDefaultBudgetPolicy(
    raw: unknown,
  ): Promise<{ ok: true; policy: TokenBudgetConfig | null; source: 'configured' | 'disabled' } | { ok: false; error: string }> {
    const parsed = normalizeTokenBudgetConfig(raw)
    if (!parsed.ok) return { ok: false, error: parsed.error }
    return withLock(this.lockDir, 'tokens', async () => {
      await ensureDir(dirname(this.policyPath))
      await writeFileAtomic(
        this.policyPath,
        `${JSON.stringify(
          { version: 1, policy: parsed.value, updatedAt: new Date().toISOString() },
          null,
          2,
        )}\n`,
        { mode: 0o600 },
      )
      return { ok: true as const, policy: parsed.value, source: parsed.value === null ? 'disabled' as const : 'configured' as const }
    })
  }

  async resetDefaultBudgetPolicy(): Promise<DefaultBudgetPolicyInfo> {
    return withLock(this.lockDir, 'tokens', async () => {
      await rm(this.policyPath, { force: true })
      return { policy: builtinDefaultTokenBudget(), source: 'builtin' as const, enabled: true, builtin: builtinDefaultTokenBudget() }
    })
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    // Detect and quarantine a corrupt file at startup, but keep the server
    // reachable so the operator can repair it; every read/write below still
    // refuses to treat the file as empty.
    await this.load().catch((error) => {
      if (!(error instanceof CorruptStateFileError)) throw error
    })
  }

  private async load(): Promise<StoredTokenRecord[]> {
    const read = await readJsonStateFile(this.filePath, { store: 'tokens', requireObject: true })
    if (!read.ok) throw read.error
    if (read.missing) return []
    const parsed = read.value as Partial<TokensFileShape>
    assertKnownSchema(parsed, join('store', 'tokens.json'))
    const tokens = Array.isArray(parsed.tokens) ? (parsed.tokens as TokenRecordOnDisk[]) : []
    return tokens
      .filter((record) => Boolean(record) && typeof record.id === 'string')
      .map((record) => {
        const hash =
          typeof record.tokenHash === 'string' ? record.tokenHash : typeof record.hash === 'string' ? record.hash : ''
        return { ...record, tokenHash: hash }
      })
  }

  private async persist(tokens: StoredTokenRecord[]): Promise<void> {
    // Both keys are written so the package CLI finds its own field and does not
    // drop tokens this store created.
    const records = tokens.map((token) => ({
      ...token,
      hash: token.tokenHash,
    }))
    // Token hashes and metadata only the owner needs: keep them owner-only.
    await writeFileAtomic(
      this.filePath,
      JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, tokens: records }, null, 2),
      { mode: 0o600 },
    )
  }

  private toPublic(rec: StoredTokenRecord): TokenPublicRecord {
    const expired = Boolean(rec.expiresAt && Date.parse(rec.expiresAt) <= Date.now())
    const active = !rec.revokedAt && !expired
    const mcpProfile = rec.mcpProfile && KNOWN_PROFILE_SET.has(rec.mcpProfile) ? (rec.mcpProfile as McpProfileId) : null
    const mcpAllowedGroups =
      Array.isArray(rec.mcpAllowedGroups) && rec.mcpAllowedGroups.length > 0
        ? rec.mcpAllowedGroups.filter((g) => KNOWN_TOOL_GROUP_SET.has(g))
        : null
    const defaultSessionId = sanitizeSessionId(rec.defaultSessionId ?? null)
    return {
      id: rec.id,
      label: rec.label,
      role: rec.role,
      scopes: rec.scopes,
      mcpProfile,
      mcpAllowedGroups: mcpAllowedGroups && mcpAllowedGroups.length > 0 ? mcpAllowedGroups : null,
      defaultSessionId,
      agentId: typeof rec.agentId === 'string' ? rec.agentId : null,
      prefix: rec.prefix,
      createdAt: rec.createdAt,
      expiresAt: rec.expiresAt,
      lastUsedAt: rec.lastUsedAt,
      uses: rec.uses,
      revokedAt: rec.revokedAt,
      dpopJkt: typeof rec.dpopJkt === 'string' && rec.dpopJkt.length > 0 ? rec.dpopJkt : null,
      expired,
      active,
    }
  }

  async create(input: {
    label: string
    role?: 'admin' | 'agent'
    scopes?: Scope[]
    mcpProfile?: McpProfileId | null
    mcpAllowedGroups?: string[] | null
    defaultSessionId?: string | null
    agentId?: string | null
    expiresInDays?: number | null
    expiresAt?: string | null
    dpopJkt?: string | null
    budget?: unknown
    /** R581: false opts a new key out of the default budget policy (same as budget: null). */
    useDefaultBudget?: boolean
  }): Promise<{ record: TokenPublicRecord; token: string; budget: TokenBudgetConfig | null }> {
    let explicitBudget: TokenBudgetConfig | null = null
    if (input.budget !== undefined) {
      const parsedBudget = normalizeTokenBudgetConfig(input.budget)
      if (!parsedBudget.ok) throw new Error(parsedBudget.error)
      explicitBudget = parsedBudget.value
    }
    const role = input.role ?? 'agent'
    const defaultScopes: Scope[] =
      role === 'admin'
        ? [...SCOPES]
        : [
            'memory:read',
            'memory:write',
            'traces:read',
            'traces:write',
            'skills:read',
            'agents:read',
            'agents:command',
            'mcp:call',
          ]
    const scopes = Array.from(new Set(input.scopes && input.scopes.length > 0 ? input.scopes : defaultScopes))
    const mcpProfile =
      input.mcpProfile && KNOWN_PROFILE_SET.has(input.mcpProfile) ? (input.mcpProfile as McpProfileId) : null
    const cleanedGroups = Array.isArray(input.mcpAllowedGroups)
      ? Array.from(
          new Set(input.mcpAllowedGroups.map((g) => g.trim().toLowerCase()).filter((g) => KNOWN_TOOL_GROUP_SET.has(g))),
        )
      : []
    const mcpAllowedGroups = cleanedGroups.length > 0 ? cleanedGroups : null
    const defaultSessionId = input.defaultSessionId ? sanitizeSessionId(input.defaultSessionId) : null
    if (input.defaultSessionId && !defaultSessionId) {
      throw new Error('The default session id must be 3-64 characters (letters, digits, ._:- without ..).')
    }

    const rawToken = `aenv_${randomBytes(24).toString('base64url')}`
    const prefix = rawToken.slice(0, 12)
    const now = new Date()
    const explicitExpiry = input.expiresAt ? Date.parse(input.expiresAt) : NaN
    const expiresAt = Number.isFinite(explicitExpiry)
      ? new Date(explicitExpiry).toISOString()
      : input.expiresInDays && input.expiresInDays > 0
        ? new Date(now.getTime() + input.expiresInDays * 86_400_000).toISOString()
        : null

    let budget: TokenBudgetConfig | null = explicitBudget
    if (input.budget === undefined) {
      if (input.useDefaultBudget === false) {
        budget = null
      } else {
        budget = (await this.getDefaultBudgetPolicy()).policy
      }
    }

    const stored: StoredTokenRecord = {
      id: `tok_${randomBytes(5).toString('hex')}`,
      label: input.label.trim(),
      role,
      scopes,
      mcpProfile,
      mcpAllowedGroups,
      defaultSessionId,
      agentId: input.agentId ?? null,
      dpopJkt: typeof input.dpopJkt === 'string' && input.dpopJkt.length > 0 ? input.dpopJkt : null,
      ...(budget ? { budget } : {}),
      prefix,
      tokenHash: sha256Hex(rawToken),
      createdAt: now.toISOString(),
      expiresAt,
      lastUsedAt: null,
      uses: 0,
      revokedAt: null,
    }

    await withLock(this.lockDir, 'tokens', async () => {
      const tokens = await this.load()
      tokens.unshift(stored)
      await this.persist(tokens)
    })

    return { record: this.toPublic(stored), token: rawToken, budget }
  }

  async list(): Promise<TokenPublicRecord[]> {
    const tokens = await this.load()
    return tokens.map((t) => this.toPublic(t))
  }

  /** R210: admin-only reader for public token records with their budgets. */
  async listWithBudgets(): Promise<Array<{ record: TokenPublicRecord; budget: TokenBudgetConfig | null }>> {
    const tokens = await this.load()
    return tokens.map((record) => ({
      record: this.toPublic(record),
      budget: readTokenBudgetConfig(record.budget),
    }))
  }

  /** R210: budget of one token; null when not configured or malformed. */
  async getBudget(id: string): Promise<TokenBudgetConfig | null> {
    const tokens = await this.load()
    const target = tokens.find((token) => token.id === id)
    return target ? readTokenBudgetConfig(target.budget) : null
  }

  /**
   * R210: set or clear (null / { enabled: false }) a token's budget. Returns
   * null when the token does not exist, otherwise `{ ok: true, budget }` or
   * `{ ok: false, error }` for an invalid definition.
   */
  async setBudget(
    id: string,
    raw: unknown,
  ): Promise<{ ok: true; budget: TokenBudgetConfig | null } | { ok: false; error: string } | null> {
    const parsed = normalizeTokenBudgetConfig(raw)
    if (!parsed.ok) return { ok: false, error: parsed.error }
    return withLock(this.lockDir, 'tokens', async () => {
      const tokens = await this.load()
      const target = tokens.find((token) => token.id === id)
      if (!target) return null
      if (parsed.value === null) delete target.budget
      else target.budget = parsed.value
      await this.persist(tokens)
      return { ok: true as const, budget: parsed.value }
    })
  }

  /** R210: a verified token still knowingly holds its budget for the runtime gate. */
  async getBudgetForToken(id: string): Promise<TokenBudgetConfig | null> {
    return this.getBudget(id)
  }

  async verify(rawToken: string): Promise<TokenPublicRecord | null> {
    if (!rawToken.startsWith('aenv_')) return null
    const incomingHash = Buffer.from(sha256Hex(rawToken), 'hex')
    let tokens: StoredTokenRecord[]
    try {
      tokens = await this.load()
    } catch (error) {
      // A corrupt token file has its copy in quarantine and is never overwritten;
      // no token can be verified until the operator fixes or restores it.
      if (error instanceof CorruptStateFileError) return null
      throw error
    }
    const match = tokens.find((t) => {
      if (typeof t.tokenHash !== 'string' || t.tokenHash.length === 0) return false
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
