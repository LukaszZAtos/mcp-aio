import { createPublicKey, verify as verifySignature, type JsonWebKey as CryptoJsonWebKey } from 'node:crypto'

import { MCP_SCOPES, SCOPES, type Scope } from '../../agent-env-mcp-server/src/store/tokens.js'
import { envFlag, envPositiveInt, fetchPublicJson } from './oauth-cimd.js'

/**
 * OAuth 2.1 Enterprise-Managed Authorization: Identity Assertion JWT
 * Authorization Grant (ID-JAG) token exchange for the MCP endpoint.
 *
 * Off by default. Only configured trusted issuers are accepted, keys come from
 * an HTTPS JWKS endpoint fetched with the same SSRF rules as CIMD, JWTs use
 * asymmetric algorithms only (RS256/ES256), and the issued token is narrowed
 * to both the ID-JAG scope mapping and the requested scope.
 */

export const IDJAG_GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:token-exchange'
export const IDJAG_GRANT_TYPE_JWT_BEARER = 'urn:ietf:params:oauth:grant-type:jwt-bearer'
export const IDJAG_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:id-jag'
export const IDJAG_ACCESS_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:access_token'
export const IDJAG_GRANT_PROFILE = 'urn:ietf:params:oauth:grant-profile:id-jag'

const ALLOWED_ALGORITHMS = new Set(['RS256', 'ES256'])
const MAX_TOKEN_LENGTH = 16 * 1024
const CONSOLE_SCOPES = SCOPES.filter((scope) => !(MCP_SCOPES as readonly string[]).includes(scope)) as Scope[]

export interface IdjagAuditInfo {
  iss?: string
  sub?: string
  jti?: string
  scopes?: Scope[]
}

export class IdjagError extends Error {
  constructor(readonly reason: string, readonly info: IdjagAuditInfo = {}) {
    super(reason)
    this.name = 'IdjagError'
  }
}

export interface IdjagValidationResult {
  iss: string
  sub: string
  jti: string
  exp: number
  iat: number
  scopes: Scope[]
  clientId?: string
  resource?: string
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

function envNonNegativeInt(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

export function idjagEnabled(): boolean {
  return envFlag('AGENT_ENV_OAUTH_IDJAG_ENABLED', false)
}

export function idjagIssuers(): string[] {
  const raw = process.env.AGENT_ENV_OAUTH_IDJAG_ISSUERS ?? ''
  const issuers: string[] = []
  for (const item of raw.split(/[\s,]+/)) {
    const issuer = item.trim()
    if (issuer && !issuers.includes(issuer)) issuers.push(issuer)
  }
  return issuers
}

export function idjagAudience(baseUrl: string): string {
  const configured = (process.env.AGENT_ENV_OAUTH_IDJAG_AUDIENCE ?? '').trim()
  if (configured) return configured
  return baseUrl ? stripTrailingSlash(baseUrl) : ''
}

export function idjagClockSkewSeconds(): number {
  return envNonNegativeInt('AGENT_ENV_OAUTH_IDJAG_CLOCK_SKEW_SECONDS', 30)
}

export function idjagTokenTtlSeconds(): number {
  return envPositiveInt('AGENT_ENV_OAUTH_IDJAG_TOKEN_TTL_SECONDS', 3_600)
}

export function idjagCachePolicy(): { ttlMs: number; maxEntries: number } {
  return {
    ttlMs: envPositiveInt('AGENT_ENV_OAUTH_IDJAG_CACHE_TTL_MS', 5 * 60_000),
    maxEntries: envPositiveInt('AGENT_ENV_OAUTH_IDJAG_CACHE_MAX_ENTRIES', 20),
  }
}

export function idjagHttpOptions() {
  return {
    allowHttp: envFlag('AGENT_ENV_OAUTH_IDJAG_ALLOW_HTTP', false),
    allowPrivate: envFlag('AGENT_ENV_OAUTH_IDJAG_ALLOW_PRIVATE', false),
    timeoutMs: envPositiveInt('AGENT_ENV_OAUTH_IDJAG_TIMEOUT_MS', 3_000),
    maxBytes: envPositiveInt('AGENT_ENV_OAUTH_IDJAG_MAX_BYTES', 65_536),
    userAgent: 'mcp-aio-oauth-idjag/1',
    requireDocumentPath: false,
    allowQuery: true,
  }
}

/**
 * JWKS location for an issuer. AGENT_ENV_OAUTH_IDJAG_JWKS_URL is either one
 * URL used for all trusted issuers or a comma/space list of issuer=url pairs.
 * Without it the issuer's /.well-known/jwks.json is used.
 */
export function idjagJwksUrl(issuer: string): string | null {
  const raw = (process.env.AGENT_ENV_OAUTH_IDJAG_JWKS_URL ?? '').trim()
  if (!raw) return `${stripTrailingSlash(issuer)}/.well-known/jwks.json`
  let single: string | null = null
  for (const entry of raw.split(/[\s,]+/).filter(Boolean)) {
    const match = /^(.+?)=(https?:\/\/.+)$/.exec(entry)
    if (match) {
      if (match[1] === issuer) return match[2]!
      continue
    }
    if (/^https?:\/\//i.test(entry)) single = entry
  }
  return single
}

function mapScope(raw: string): Scope[] | null {
  if (!raw) return null
  if (raw === 'admin') return null
  if (raw === 'console:*') return [...CONSOLE_SCOPES]
  if (raw.startsWith('console:')) {
    const inner = raw.slice('console:'.length)
    return (CONSOLE_SCOPES as readonly string[]).includes(inner) ? [inner as Scope] : null
  }
  return (SCOPES as readonly string[]).includes(raw) ? [raw as Scope] : null
}

function extractScopeNames(claims: Record<string, unknown>): string[] {
  const source = claims.scope !== undefined ? claims.scope : claims.scp
  if (typeof source === 'string') return source.split(/\s+/).filter(Boolean)
  if (Array.isArray(source) && source.every((item) => typeof item === 'string')) {
    return source.flatMap((item) => (item as string).split(/\s+/).filter(Boolean))
  }
  return []
}

function mapClaimScopes(claims: Record<string, unknown>, info: IdjagAuditInfo): Scope[] {
  const names = extractScopeNames(claims)
  if (names.length === 0) throw new IdjagError('missing_scope', info)
  const mapped: Scope[] = []
  for (const name of names) {
    const scopes = mapScope(name)
    if (!scopes) throw new IdjagError('unknown_scope', info)
    for (const scope of scopes) {
      if (!mapped.includes(scope)) mapped.push(scope)
    }
  }
  if (mapped.length === 0) throw new IdjagError('missing_scope', info)
  return mapped
}

function decodeBase64Url(part: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) throw new IdjagError('malformed')
  return Buffer.from(part, 'base64url')
}

function decodeJsonObject(part: string): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(decodeBase64Url(part).toString('utf8')) as unknown
  } catch {
    throw new IdjagError('malformed')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new IdjagError('malformed')
  return parsed as Record<string, unknown>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function auditString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value.slice(0, 256) : undefined
}

export class IdjagVerifier {
  private readonly jwksCache = new Map<string, { keys: Record<string, unknown>[]; expiresAt: number }>()

  constructor(private readonly now: () => number) {}

  private async loadJwks(url: string): Promise<Record<string, unknown>[]> {
    const now = this.now()
    const policy = idjagCachePolicy()
    const cached = this.jwksCache.get(url)
    if (cached && cached.expiresAt > now) {
      this.jwksCache.delete(url)
      this.jwksCache.set(url, cached)
      return cached.keys
    }
    if (cached) this.jwksCache.delete(url)
    let body: string
    try {
      body = await fetchPublicJson(url, idjagHttpOptions())
    } catch {
      throw new IdjagError('jwks_unavailable')
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(body) as unknown
    } catch {
      throw new IdjagError('jwks_invalid')
    }
    if (!isRecord(parsed) || !Array.isArray(parsed.keys)) throw new IdjagError('jwks_invalid')
    const keys = parsed.keys.filter(isRecord)
    for (const [key, entry] of this.jwksCache) {
      if (entry.expiresAt <= now) this.jwksCache.delete(key)
    }
    while (this.jwksCache.size >= policy.maxEntries) {
      const oldest = this.jwksCache.keys().next().value as string | undefined
      if (oldest === undefined) break
      this.jwksCache.delete(oldest)
    }
    this.jwksCache.set(url, { keys, expiresAt: now + policy.ttlMs })
    return keys
  }

  private async verifySignature(
    alg: string,
    kid: string,
    signingInput: string,
    signature: Buffer,
    jwksUrl: string,
  ): Promise<boolean> {
    const keys = await this.loadJwks(jwksUrl)
    const candidates = keys.filter((key) => {
      if (key.kid !== kid) return false
      if (key.use !== undefined && key.use !== 'sig') return false
      if (key.alg !== undefined && key.alg !== alg) return false
      if (alg === 'RS256') return key.kty === 'RSA'
      return key.kty === 'EC' && key.crv === 'P-256'
    })
    if (candidates.length === 0) return false
    if (alg === 'ES256' && signature.length !== 64) return false
    const data = Buffer.from(signingInput, 'utf8')
    for (const jwk of candidates) {
      try {
        const publicKey = createPublicKey({ key: jwk as unknown as CryptoJsonWebKey, format: 'jwk' })
        const ok =
          alg === 'RS256'
            ? verifySignature('RSA-SHA256', data, publicKey, signature)
            : verifySignature('sha256', data, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature)
        if (ok) return true
      } catch {
        // Try the next key with the same kid; an invalid key must not abort the check.
      }
    }
    return false
  }

  async validate(token: string, options: { audience: string }): Promise<IdjagValidationResult> {
    if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
      throw new IdjagError('malformed')
    }
    const parts = token.split('.')
    if (parts.length !== 3) throw new IdjagError('malformed')
    const [headerPart, payloadPart, signaturePart] = parts as [string, string, string]
    const header = decodeJsonObject(headerPart)
    const payload = decodeJsonObject(payloadPart)
    const info: IdjagAuditInfo = {
      iss: auditString(payload.iss),
      sub: auditString(payload.sub),
      jti: typeof payload.jti === 'string' ? payload.jti : undefined,
    }
    const fail = (reason: string): never => {
      throw new IdjagError(reason, info)
    }

    const alg = typeof header.alg === 'string' ? header.alg : ''
    if (!ALLOWED_ALGORITHMS.has(alg)) fail('unsupported_alg')
    const kid = typeof header.kid === 'string' ? header.kid : ''
    if (!kid || kid.length > 256) fail('missing_kid')

    if (typeof payload.iss !== 'string' || !payload.iss || !idjagIssuers().includes(payload.iss)) {
      fail('untrusted_issuer')
    }
    const iss = payload.iss as string

    const audience = options.audience
    if (!audience) fail('audience_not_configured')
    const audValues =
      typeof payload.aud === 'string'
        ? [payload.aud]
        : Array.isArray(payload.aud) && payload.aud.every((item) => typeof item === 'string')
          ? (payload.aud as string[])
          : []
    if (!audValues.includes(audience)) fail('bad_audience')

    const nowSec = Math.floor(this.now() / 1000)
    const skew = idjagClockSkewSeconds()
    const exp = typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp : NaN
    const iat = typeof payload.iat === 'number' && Number.isFinite(payload.iat) ? payload.iat : NaN
    if (!Number.isFinite(exp) || !Number.isFinite(iat)) fail('invalid_claims')
    if (nowSec - skew >= exp) fail('expired')
    if (payload.nbf !== undefined) {
      if (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf)) fail('invalid_claims')
      if ((payload.nbf as number) - skew > nowSec) fail('not_yet_valid')
    }
    if (iat - skew > nowSec) fail('not_yet_valid')
    if (exp <= iat) fail('invalid_claims')

    if (typeof payload.jti !== 'string' || !payload.jti || payload.jti.length > 512) fail('invalid_claims')
    if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 512) fail('invalid_claims')
    if (payload.resource !== undefined && typeof payload.resource !== 'string') fail('invalid_claims')
    if (payload.client_id !== undefined && typeof payload.client_id !== 'string') fail('invalid_claims')

    const scopes = mapClaimScopes(payload, info)
    info.scopes = scopes

    const jwksUrl = idjagJwksUrl(iss)
    if (!jwksUrl) fail('jwks_not_configured')
    let signature: Buffer
    try {
      signature = decodeBase64Url(signaturePart)
    } catch (error) {
      throw new IdjagError(error instanceof IdjagError ? error.reason : 'malformed', info)
    }
    let verified = false
    try {
      verified = await this.verifySignature(alg, kid, `${headerPart}.${payloadPart}`, signature, jwksUrl!)
    } catch (error) {
      throw new IdjagError(error instanceof IdjagError ? error.reason : 'jwks_unavailable', info)
    }
    if (!verified) fail('invalid_signature')

    return {
      iss,
      sub: payload.sub as string,
      jti: payload.jti as string,
      exp,
      iat,
      scopes,
      ...(typeof payload.client_id === 'string' ? { clientId: payload.client_id } : {}),
      ...(typeof payload.resource === 'string' ? { resource: payload.resource } : {}),
    }
  }
}

export function narrowIdjagScopes(mapped: Scope[], requested: Scope[] | null): Scope[] | null {
  const uniqueMapped = Array.from(new Set(mapped))
  if (uniqueMapped.length === 0) return null
  if (requested === null) return uniqueMapped
  const uniqueRequested = Array.from(new Set(requested))
  if (uniqueRequested.length === 0) return null
  if (uniqueRequested.some((scope) => !uniqueMapped.includes(scope))) return null
  return uniqueRequested
}

export function parseRequestedIdjagScopes(raw: unknown): Scope[] | null | 'invalid' {
  if (raw === undefined || raw === null) return null
  if (typeof raw !== 'string') return 'invalid'
  const trimmed = raw.trim()
  if (!trimmed) return null
  const scopes: Scope[] = []
  for (const name of trimmed.split(/\s+/)) {
    if (name === 'admin') return 'invalid'
    let mapped: Scope[] | null = null
    if ((SCOPES as readonly string[]).includes(name) && name !== 'admin') mapped = [name as Scope]
    else if (name.startsWith('console:')) {
      const inner = name.slice('console:'.length)
      if ((CONSOLE_SCOPES as readonly string[]).includes(inner)) mapped = [inner as Scope]
    }
    if (!mapped) return 'invalid'
    for (const scope of mapped) if (!scopes.includes(scope)) scopes.push(scope)
  }
  return scopes
}
