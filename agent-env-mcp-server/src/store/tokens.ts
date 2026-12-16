import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { dirname } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { assertKnownSchema, documentSchemaVersion, STORE_SCHEMA_VERSION } from './schema.js'

export const SCOPES = ['traces:read', 'traces:write', 'handovers:read', 'handovers:write', 'memory:read', 'apps:read', 'apps:write', 'dns:read', 'dns:write', 'admin'] as const

export type Scope = (typeof SCOPES)[number]

export const DEFAULT_AGENT_SCOPES: Scope[] = [
  'traces:read',
  'traces:write',
  'handovers:read',
  'handovers:write',
  'memory:read',
  'apps:read',
  'apps:write',
  'dns:read',
  'dns:write',
]

export interface TokenRecord {
  id: string
  label: string
  role: 'admin' | 'agent'
  scopes: Scope[]
  /** First characters of the secret, safe to show in a list. */
  prefix: string
  /** SHA-256 of the whole token. The secret itself is never stored. */
  hash: string
  createdAt: string
  expiresAt: string | null
  lastUsedAt: string | null
  uses: number
  revokedAt: string | null
}

export interface TokenPublic {
  id: string
  label: string
  role: 'admin' | 'agent'
  scopes: Scope[]
  prefix: string
  createdAt: string
  expiresAt: string | null
  lastUsedAt: string | null
  uses: number
  revokedAt: string | null
  expired: boolean
  active: boolean
}

interface TokenFile {
  schemaVersion: number
  version: 1
  tokens: TokenRecord[]
}

/**
 * The console writes the same file with `tokenHash` instead of `hash`, so both
 * field names are accepted when reading and both are written back.
 */
type TokenRecordOnDisk = TokenRecord & { tokenHash?: unknown }

const TOKEN_PATTERN = /^aenv_([0-9a-f]{8})_[0-9a-f]{32}$/

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

function publicView(record: TokenRecord): TokenPublic {
  const expired = record.expiresAt !== null && Date.parse(record.expiresAt) <= Date.now()
  return {
    id: record.id,
    label: record.label,
    role: record.role,
    scopes: record.scopes,
    prefix: record.prefix,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    lastUsedAt: record.lastUsedAt,
    uses: record.uses,
    revokedAt: record.revokedAt,
    expired,
    active: record.revokedAt === null && !expired,
  }
}

export function hasScope(record: Pick<TokenRecord, 'role' | 'scopes'>, scope: Scope): boolean {
  return record.role === 'admin' || record.scopes.includes('admin') || record.scopes.includes(scope)
}

/**
 * Tokens for agents and for the dashboard. The plaintext exists once, in the
 * return value of create(); everything on disk is a SHA-256 hash plus metadata.
 */
export class TokenStore {
  constructor(private readonly file: string) {}

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
  }

  private async load(): Promise<TokenRecord[]> {
    const raw = await readTextFile(this.file)
    if (!raw) return []
    let parsed: Partial<TokenFile>
    try {
      parsed = JSON.parse(raw) as Partial<TokenFile>
    } catch {
      return []
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.tokens)) return []
    if (documentSchemaVersion(parsed) !== null) assertKnownSchema(parsed, this.file)
    const tokens = parsed.tokens as TokenRecordOnDisk[]
    return tokens
      .filter((token) => Boolean(token) && typeof token.id === 'string')
      .map((token) => ({
        ...token,
        hash: typeof token.hash === 'string' ? token.hash : typeof token.tokenHash === 'string' ? token.tokenHash : '',
      }))
      .filter((token) => token.hash.length > 0)
  }

  private async save(tokens: TokenRecord[]): Promise<void> {
    await this.init()
    // `tokenHash` is the console's field; writing both keeps its tokens readable.
    const records = tokens.map((token) => ({ ...token, tokenHash: token.hash }))
    const payload: TokenFile = { schemaVersion: STORE_SCHEMA_VERSION, version: 1, tokens: records }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async create(input: {
    label: string
    role?: 'admin' | 'agent'
    scopes?: Scope[]
    expiresInDays?: number | null
  }): Promise<{ record: TokenRecord; token: string }> {
    const label = input.label.trim()
    if (!label) throw new Error('A token needs a label so it can be identified later.')
    const role = input.role ?? 'agent'
    const scopes = role === 'admin' ? (['admin'] as Scope[]) : (input.scopes ?? DEFAULT_AGENT_SCOPES)
    const unknown = scopes.filter((scope) => !(SCOPES as readonly string[]).includes(scope))
    if (unknown.length > 0) throw new Error(`Unknown scope(s): ${unknown.join(', ')}. Valid: ${SCOPES.join(', ')}.`)
    if (role === 'agent' && scopes.length === 0) throw new Error('An agent token needs at least one scope.')

    const id = randomBytes(4).toString('hex')
    const secret = randomBytes(16).toString('hex')
    const token = `aenv_${id}_${secret}`
    const expiresInDays = input.expiresInDays ?? null
    const now = new Date()
    const record: TokenRecord = {
      id,
      label,
      role,
      scopes,
      prefix: `aenv_${id}`,
      hash: hashToken(token),
      createdAt: now.toISOString(),
      expiresAt: expiresInDays && expiresInDays > 0 ? new Date(now.getTime() + expiresInDays * 86_400_000).toISOString() : null,
      lastUsedAt: null,
      uses: 0,
      revokedAt: null,
    }
    const tokens = await this.load()
    tokens.push(record)
    await this.save(tokens)
    return { record, token }
  }

  async list(): Promise<TokenPublic[]> {
    const tokens = await this.load()
    return tokens.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(publicView)
  }

  async revoke(id: string): Promise<TokenPublic | null> {
    const tokens = await this.load()
    const record = tokens.find((token) => token.id === id || token.prefix === id)
    if (!record) return null
    if (record.revokedAt === null) {
      record.revokedAt = new Date().toISOString()
      await this.save(tokens)
    }
    return publicView(record)
  }

  async hasActiveAdmin(): Promise<boolean> {
    const tokens = await this.load()
    return tokens.some((token) => token.role === 'admin' && publicView(token).active)
  }

  /**
   * Resolves a presented token to its record, bumping the usage counters.
   * Returns null for unknown, revoked or expired tokens.
   */
  async verify(token: string): Promise<TokenRecord | null> {
    const trimmed = token.trim()
    const match = TOKEN_PATTERN.exec(trimmed)
    const tokens = await this.load()
    const incomingHash = hashToken(trimmed)
    // The console mints `aenv_<secret>` without the id segment, so a token that
    // does not match this store's pattern is still compared by its hash.
    let record = match ? tokens.find((candidate) => candidate.id === match[1]) : undefined
    if (record && !sameSecret(incomingHash, record.hash)) record = undefined
    if (!record) record = tokens.find((candidate) => sameSecret(incomingHash, candidate.hash))
    if (!record) return null
    if (record.revokedAt !== null) return null
    if (record.expiresAt !== null && Date.parse(record.expiresAt) <= Date.now()) return null
    record.uses += 1
    record.lastUsedAt = new Date().toISOString()
    await this.save(tokens)
    return record
  }

  /** Generates the first admin token when the store has none. */
  async ensureAdmin(label = 'dashboard bootstrap'): Promise<{ record: TokenRecord; token: string } | null> {
    if (await this.hasActiveAdmin()) return null
    return this.create({ label, role: 'admin' })
  }
}
