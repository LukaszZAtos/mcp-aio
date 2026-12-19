import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify as verifySignature, type JsonWebKey as CryptoJsonWebKey } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { withLock } from '../../agent-env-mcp-server/src/lib/lock.js'
import { assertKnownSchema, STORE_SCHEMA_VERSION } from '../../agent-env-mcp-server/src/store/schema.js'
import { MCP_SCOPES, type Scope } from '../../agent-env-mcp-server/src/store/tokens.js'
import { cimdCachePolicy, cimdEnabled, cimdResponseCacheTtlMs, envFlag, envPositiveInt, fetchCimdClientWithCacheHeaders, looksLikeCimdClientId } from './oauth-cimd.js'
import {
  DPOP_SIGNING_ALGORITHMS,
  DpopError,
  dpopEnabled,
  dpopJtiTtlSeconds,
  dpopRequired,
  validateDpopProof,
} from './oauth-dpop.js'
import {
  IDJAG_ACCESS_TOKEN_TYPE,
  IDJAG_GRANT_PROFILE,
  IDJAG_GRANT_TYPE,
  IDJAG_GRANT_TYPE_JWT_BEARER,
  IDJAG_TOKEN_TYPE,
  IdjagError,
  IdjagVerifier,
  idjagAudience,
  idjagClockSkewSeconds,
  idjagEnabled,
  idjagTokenTtlSeconds,
  narrowIdjagScopes,
  parseRequestedIdjagScopes,
  type IdjagAuditInfo,
} from './oauth-idjag.js'

/**
 * OAuth 2.1 authorization server for the MCP endpoint.
 *
 * Public clients register with RFC 7591 (capped and rate limited), authorize
 * with the authorization code grant and mandatory PKCE S256, approve scopes on
 * an operator consent page, and exchange a short-lived single-use code at
 * /token. Access tokens are ordinary TokenStore records (aenv_...), so the
 * same scope checks, revocation and console token list apply.
 *
 * Pending authorizations, authorization codes (stored hashed), operator
 * sessions (stored hashed) and rate-limit counters live in
 * AGENT_ENV_HOME/oauth-state.json. Every change runs under one file lock,
 * is written atomically, is pruned by TTL, capped per category and kept under
 * a byte limit, so a restart keeps an in-flight login and two replicas on the
 * same directory see the same state and cannot redeem one code twice.
 */

export type OAuthClientAuthMethod = 'none' | 'client_secret_basic' | 'client_secret_post' | 'private_key_jwt'

export interface OAuthClient {
  client_id: string
  client_name: string
  redirect_uris: string[]
  grant_types: string[]
  response_types: string[]
  token_endpoint_auth_method: OAuthClientAuthMethod
  client_id_issued_at: number
  /** R140: optional RFC 7591 application_type; absent for older clients. */
  application_type?: 'native' | 'web'
  /** R136 machine client metadata; only the SHA-256 hash of a secret is stored. */
  client_secret_hash?: string
  scopes?: Scope[]
  enabled?: boolean
  resource?: string
  jwks?: { keys: Record<string, unknown>[] }
}

interface ClientsFile {
  schemaVersion: number
  version: 1
  clients: OAuthClient[]
}

interface PendingAuthorization {
  id: string
  clientId: string
  redirectUri: string
  scopes: Scope[]
  state: string
  resource: string
  codeChallenge: string
  codeChallengeMethod: 'S256'
  expiresAt: number
  sessionHash: string | null
  /** R145: issuer (public base) that created this request, for RFC 9207 iss. */
  issuer?: string
}

interface AuthorizationCode {
  clientId: string
  redirectUri: string
  scopes: Scope[]
  resource: string
  codeChallenge: string
  expiresAt: number
  operator: string
}

interface PersistedSession {
  label: string
  role: string
  expiresAt: number
}

interface RateBucket {
  count: number
  resetAt: number
}

/** R176 (L6): OAuth client that got an access token, keyed by its TokenStore id. */
interface AccessTokenOwner {
  clientId: string
  expiresAt: number
}

/** R131: refresh token metadata; the record key is sha256(raw refresh token). */
interface RefreshTokenRecord {
  familyId: string
  clientId: string
  resource: string
  scopes: Scope[]
  operator: string
  accessTokenId: string | null
  createdAt: number
  expiresAt: number
  usedAt: number | null
  revokedAt: number | null
  /** R145: optional DPoP key thumbprint (jkt) binding, inherited across rotation. */
  dpopJkt?: string | null
}

interface TokenDpop {
  jkt: string
  jti: string
}

interface OAuthState {
  schemaVersion: number
  version: 1
  updatedAt: string
  pending: Record<string, PendingAuthorization>
  codes: Record<string, AuthorizationCode>
  sessions: Record<string, PersistedSession>
  rateBuckets: Record<string, RateBucket>
  idjagReplay: Record<string, number>
  dpopReplay: Record<string, number>
  refreshTokens: Record<string, RefreshTokenRecord>
  accessTokenOwners: Record<string, AccessTokenOwner>
  clientAssertionReplay: Record<string, number>
}

export interface OAuthResult {
  status: number
  headers?: Record<string, string>
  json?: unknown
  html?: string
  location?: string
}

export interface OAuthSession {
  label: string
  token: string
}

export interface IdjagAuditEvent {
  result: 'ok' | 'rejected'
  reason?: string
  iss?: string
  sub?: string
  jti?: string
  scopes?: Scope[]
  clientId?: string
}

export interface DpopAuditEvent {
  result: 'ok' | 'rejected'
  reason?: string
  /** Short (16 hex chars) SHA-256 hash of the key thumbprint; never the raw jkt. */
  jkt?: string
}

export interface ClientCredentialsAuditEvent {
  result: 'ok' | 'rejected'
  reason?: string
  /** Short (16 hex chars) SHA-256 hash of client_id; never the raw client_id or secret. */
  clientIdHash?: string
  method?: string
  scopes?: Scope[]
}

export interface OAuthServiceOptions {
  home: string
  maxClients: number
  verifyOperatorCredential: (credential: string) => Promise<{ label: string; role: string } | null>
  issueToken: (input: { label: string; scopes: Scope[]; expiresAt?: string; dpopJkt?: string }) => Promise<{ token: string; record: { id?: string; expiresAt: string | null } }>
  /** R131: revoke a TokenStore record when a refresh family is revoked or a token is revoked. */
  revokeToken?: (tokenId: string) => Promise<void> | void
  /** R131: look up an access token by its raw value for RFC 7009 revocation. */
  verifyAccessToken?: (rawToken: string) => Promise<{ id: string } | null>
  audit?: (event: IdjagAuditEvent) => Promise<void> | void
  auditDpop?: (event: DpopAuditEvent) => Promise<void> | void
  /** R136: client_credentials audit; only a 16-char client id hash, never secrets or tokens. */
  auditClientCredentials?: (event: ClientCredentialsAuditEvent) => Promise<void> | void
  now?: () => number
}

const PENDING_TTL_MS = 10 * 60_000
const CODE_TTL_MS = 60_000
const SESSION_TTL_MS = 15 * 60_000
/** Per-category caps; oldest entries are dropped when a cap is reached. */
const MAX_PENDING = 200
const MAX_CODES = 500
const MAX_SESSIONS = 200
const MAX_RATE_BUCKETS = 2_000
const MAX_IDJAG_REPLAY = 2_000
const MAX_DPOP_REPLAY = 2_000
const MAX_REFRESH_TOKENS = 2_000
const MAX_ACCESS_TOKEN_OWNERS = 2_000
const MAX_CLIENT_ASSERTION_REPLAY = 2_000
/** Max serialized size of oauth-state.json; oldest entries are dropped first. */
const MAX_STATE_BYTES = 1_000_000
const PKCE_PATTERN = /^[A-Za-z0-9_-]{43,128}$/
const STATE_PATTERN = /^[A-Za-z0-9._~-]{1,512}$/
const RATE_WINDOWS = {
  authorize: { limit: 60, windowMs: 5 * 60_000 },
  login: { limit: 20, windowMs: 5 * 60_000 },
  consent: { limit: 60, windowMs: 5 * 60_000 },
  token: { limit: 60, windowMs: 5 * 60_000 },
  revoke: { limit: 60, windowMs: 5 * 60_000 },
  register: { limit: 10, windowMs: 15 * 60_000 },
} as const

function nowMs(options: { now?: () => number }): number {
  return options.now ? options.now() : Date.now()
}

/** R131: authorization_code access token TTL; operator tokens stay unchanged. */
export function accessTokenTtlSeconds(): number {
  return envPositiveInt('AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS', 3_600)
}

/** R131: refresh grant is opt-in so existing OAuth clients keep their old metadata. */
export function refreshEnabled(): boolean {
  return envFlag('AGENT_ENV_OAUTH_REFRESH_ENABLED', false)
}

export function refreshTokenTtlSeconds(): number {
  return envPositiveInt('AGENT_ENV_OAUTH_REFRESH_TOKEN_TTL_SECONDS', 30 * 24 * 3_600)
}

/** R136: machine-to-machine client_credentials grant is opt-in. */
export function clientCredentialsEnabled(): boolean {
  return envFlag('AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED', false)
}

const CLIENT_ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const MAX_CLIENT_ASSERTION_LENGTH = 16 * 1024
const CLIENT_CREDENTIALS_AUTH_METHODS: OAuthClientAuthMethod[] = [
  'client_secret_basic',
  'client_secret_post',
  'private_key_jwt',
]

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function base64UrlSha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('base64url')
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8')
  const right = Buffer.from(b, 'utf8')
  return left.length === right.length && timingSafeEqual(left, right)
}

export function escapeHtml(value: unknown): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

function isLoopbackHttpHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return host === 'localhost' || host === '127.0.0.1' || host === '::1'
}

/** Registered redirect URIs are absolute, without fragments or wildcards. */
export function validRedirectUri(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  // R268: reject whitespace, wildcards, controls, quotes, backslashes and angle brackets;
  // RFC 3986 URIs never contain them and raw control characters can corrupt headers.
  if (!value || value.length > 500 || /[\s*"'\\<>\u0000-\u001f\u007f]/.test(value)) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.username || url.password || url.hash) return null
  if (url.protocol === 'https:') return value
  if (url.protocol === 'http:' && isLoopbackHttpHost(url.hostname)) return value
  return null
}

/**
 * R169 (RFC 8252 section 7.3): registered and requested redirect URIs must match
 * exactly, except that an http loopback URI (localhost, 127.0.0.1, [::1]) may
 * use any port. Protocol, loopback host, path and query must still match, and
 * https or non-loopback URIs never get the port exception.
 */
export function redirectUriMatches(registered: string, requested: string, client: OAuthClient): boolean {
  if (!registered || !requested) return false
  if (registered === requested) return true
  if (client.application_type === 'web') return false
  let reg: URL
  let req: URL
  try {
    reg = new URL(registered)
    req = new URL(requested)
  } catch {
    return false
  }
  if (reg.protocol !== 'http:' || req.protocol !== 'http:') return false
  if (reg.username || reg.password || reg.hash || req.username || req.password || req.hash) return false
  if (!isLoopbackHttpHost(reg.hostname) || !isLoopbackHttpHost(req.hostname)) return false
  const regHost = reg.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  const reqHost = req.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (regHost !== reqHost) return false
  return reg.pathname === req.pathname && reg.search === req.search
}

function adminScopeWarning(scopes: Scope[]): string {
  return scopes.includes('admin')
    ? `<div class="warn"><strong>Administrator scope requested.</strong> The client asks for <code>admin</code>, which grants full access to every scope and tool. Approve only if you trust this client.</div>
<label><input type="checkbox" name="confirm_admin" value="yes" required> I understand that <code>admin</code> grants full access.</label>`
    : ''
}

function scopeDescription(scope: string): string {
  switch (scope) {
    case 'mcp:call':
      return 'Use the MCP endpoint /mcp (read access on the gateway and minimal profiles).'
    case 'mcp:write':
      return 'Run write tools on the gateway and minimal profiles without a separate elevation step.'
    case 'admin':
      return 'Full administrator access, including every console scope and tool.'
    default:
      return 'Unknown scope.'
  }
}

const SCOPE_LIST = [...MCP_SCOPES] as readonly string[]

function isMcpScope(scope: string): scope is Scope {
  return SCOPE_LIST.includes(scope)
}

function htmlPage(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
body{font-family:system-ui,sans-serif;background:midnightblue;color:whitesmoke;margin:0;padding:2rem}
main{max-width:36rem;margin:0 auto;background:darkslateblue;border:1px solid slategray;border-radius:12px;padding:1.5rem}
h1{font-size:1.35rem;margin:0 0 1rem}
label{display:block;margin:.75rem 0 .25rem;font-weight:600}
input[type=password]{width:100%;box-sizing:border-box;padding:.6rem;border-radius:8px;border:1px solid slategray;background:midnightblue;color:whitesmoke}
button{padding:.65rem 1rem;border-radius:8px;border:0;font-weight:700;cursor:pointer;margin-right:.5rem;margin-top:1rem}
button[value=approve]{background:forestgreen;color:white}
button[value=deny]{background:firebrick;color:white}
.meta{background:midnightblue;border-radius:8px;padding:.75rem;margin:1rem 0;font-size:.9rem;word-break:break-all}
ul{padding-left:1.25rem}
.warn{background:saddlebrown;border:1px solid orange;border-radius:8px;padding:.75rem;margin:1rem 0}
.error{background:maroon;border:1px solid tomato;border-radius:8px;padding:.75rem;margin:1rem 0}
a{color:lightskyblue}
</style>
</head>
<body><main>${body}</main></body>
</html>`
}

function emptyState(now: number): OAuthState {
  return {
    schemaVersion: STORE_SCHEMA_VERSION,
    version: 1,
    updatedAt: new Date(now).toISOString(),
    pending: {},
    codes: {},
    sessions: {},
    rateBuckets: {},
    idjagReplay: {},
    dpopReplay: {},
    refreshTokens: {},
    accessTokenOwners: {},
    clientAssertionReplay: {},
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizeScopes(value: unknown): Scope[] | null {
  if (!Array.isArray(value)) return null
  const scopes: Scope[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !isMcpScope(item)) return null
    if (!scopes.includes(item)) scopes.push(item)
  }
  return scopes
}

function normalizePending(raw: unknown): PendingAuthorization | null {
  if (!isRecord(raw)) return null
  const scopes = normalizeScopes(raw.scopes)
  if (
    typeof raw.id !== 'string' ||
    typeof raw.clientId !== 'string' ||
    typeof raw.redirectUri !== 'string' ||
    typeof raw.state !== 'string' ||
    typeof raw.resource !== 'string' ||
    typeof raw.codeChallenge !== 'string' ||
    typeof raw.expiresAt !== 'number' ||
    !Number.isFinite(raw.expiresAt) ||
    scopes === null
  ) {
    return null
  }
  return {
    id: raw.id,
    clientId: raw.clientId,
    redirectUri: raw.redirectUri,
    scopes,
    state: raw.state,
    resource: raw.resource,
    codeChallenge: raw.codeChallenge,
    codeChallengeMethod: 'S256',
    expiresAt: raw.expiresAt,
    sessionHash: typeof raw.sessionHash === 'string' ? raw.sessionHash : null,
    ...(typeof raw.issuer === 'string' && raw.issuer ? { issuer: raw.issuer } : {}),
  }
}

function normalizeCode(raw: unknown): AuthorizationCode | null {
  if (!isRecord(raw)) return null
  const scopes = normalizeScopes(raw.scopes)
  if (
    typeof raw.clientId !== 'string' ||
    typeof raw.redirectUri !== 'string' ||
    typeof raw.resource !== 'string' ||
    typeof raw.codeChallenge !== 'string' ||
    typeof raw.expiresAt !== 'number' ||
    !Number.isFinite(raw.expiresAt) ||
    typeof raw.operator !== 'string' ||
    scopes === null
  ) {
    return null
  }
  return {
    clientId: raw.clientId,
    redirectUri: raw.redirectUri,
    scopes,
    resource: raw.resource,
    codeChallenge: raw.codeChallenge,
    expiresAt: raw.expiresAt,
    operator: raw.operator,
  }
}

function normalizeAccessTokenOwner(raw: unknown): AccessTokenOwner | null {
  if (!isRecord(raw)) return null
  if (typeof raw.clientId !== 'string' || !raw.clientId) return null
  if (typeof raw.expiresAt !== 'number' || !Number.isFinite(raw.expiresAt)) return null
  return { clientId: raw.clientId, expiresAt: raw.expiresAt }
}

function normalizeRefreshToken(raw: unknown): RefreshTokenRecord | null {
  if (!isRecord(raw)) return null
  const scopes = normalizeScopes(raw.scopes)
  if (
    typeof raw.familyId !== 'string' ||
    typeof raw.clientId !== 'string' ||
    typeof raw.resource !== 'string' ||
    typeof raw.operator !== 'string' ||
    typeof raw.expiresAt !== 'number' ||
    !Number.isFinite(raw.expiresAt) ||
    scopes === null
  ) {
    return null
  }
  return {
    familyId: raw.familyId,
    clientId: raw.clientId,
    resource: raw.resource,
    scopes,
    operator: raw.operator,
    accessTokenId: typeof raw.accessTokenId === 'string' && raw.accessTokenId ? raw.accessTokenId : null,
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : raw.expiresAt,
    expiresAt: raw.expiresAt,
    usedAt: typeof raw.usedAt === 'number' && Number.isFinite(raw.usedAt) ? raw.usedAt : null,
    revokedAt: typeof raw.revokedAt === 'number' && Number.isFinite(raw.revokedAt) ? raw.revokedAt : null,
    ...(typeof raw.dpopJkt === 'string' && raw.dpopJkt.length > 0 ? { dpopJkt: raw.dpopJkt } : {}),
  }
}

function normalizeSession(raw: unknown): PersistedSession | null {
  if (!isRecord(raw)) return null
  if (typeof raw.label !== 'string' || typeof raw.role !== 'string') return null
  if (typeof raw.expiresAt !== 'number' || !Number.isFinite(raw.expiresAt)) return null
  return { label: raw.label, role: raw.role, expiresAt: raw.expiresAt }
}

function normalizeBucket(raw: unknown): RateBucket | null {
  if (!isRecord(raw)) return null
  if (typeof raw.count !== 'number' || typeof raw.resetAt !== 'number') return null
  if (!Number.isFinite(raw.count) || !Number.isFinite(raw.resetAt)) return null
  return { count: Math.max(0, Math.floor(raw.count)), resetAt: raw.resetAt }
}

function trimRecord<T>(record: Record<string, T>, max: number, expiresAt: (value: T) => number): void {
  const entries = Object.entries(record)
  if (entries.length <= max) return
  entries.sort((a, b) => expiresAt(b[1]) - expiresAt(a[1]))
  for (const [key] of entries.slice(max)) delete record[key]
}

function decodeJwtJson(part: string): Record<string, unknown> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) return null
  try {
    const parsed = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as unknown
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function decodeJwtBytes(part: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) return null
  try {
    return Buffer.from(part, 'base64url')
  } catch {
    return null
  }
}

function decodeFormPart(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '))
  } catch {
    return value
  }
}

function normalizeJwks(raw: unknown): { keys: Record<string, unknown>[] } | null {
  const list = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.keys) ? raw.keys : null
  if (!list) return null
  const keys: Record<string, unknown>[] = []
  for (const item of list) {
    if (!isRecord(item) || (item.kty !== 'RSA' && item.kty !== 'EC')) continue
    const copy: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(item)) {
      if (['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'k'].includes(key)) continue
      copy[key] = value
    }
    keys.push(copy)
  }
  return keys.length > 0 ? { keys } : null
}

function normalizeClientRecord(record: Record<string, unknown>): OAuthClient | null {
  if (typeof record.client_id !== 'string' || !record.client_id.trim()) return null
  const clientId = record.client_id
  const rawMethod = record.token_endpoint_auth_method
  const secretHashRaw = record.client_secret_hash
  const secretHash =
    typeof secretHashRaw === 'string' && /^[a-fA-F0-9]{64}$/.test(secretHashRaw) ? secretHashRaw.toLowerCase() : null
  if (secretHashRaw !== undefined && !secretHash) return null
  const jwks = record.jwks === undefined ? null : normalizeJwks(record.jwks)
  if (record.jwks !== undefined && !jwks) return null

  let method: OAuthClientAuthMethod
  if (rawMethod === undefined) {
    method = secretHash ? 'client_secret_basic' : jwks ? 'private_key_jwt' : 'none'
  } else if (
    rawMethod === 'none' ||
    rawMethod === 'client_secret_basic' ||
    rawMethod === 'client_secret_post' ||
    rawMethod === 'private_key_jwt'
  ) {
    method = rawMethod
  } else {
    return null
  }

  const issuedAt =
    typeof record.client_id_issued_at === 'number' && Number.isFinite(record.client_id_issued_at)
      ? record.client_id_issued_at
      : 0
  const clientName =
    typeof record.client_name === 'string' && record.client_name.trim() ? record.client_name.trim().slice(0, 80) : null

  if (method === 'none') {
    if (!clientName || !Array.isArray(record.redirect_uris) || record.redirect_uris.some((uri) => typeof uri !== 'string')) {
      return null
    }
    return {
      client_id: clientId,
      client_name: clientName,
      redirect_uris: record.redirect_uris as string[],
      grant_types: ['authorization_code'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      client_id_issued_at: issuedAt,
    }
  }

  if ((method === 'client_secret_basic' || method === 'client_secret_post') && !secretHash) return null
  if (method === 'private_key_jwt' && !jwks) return null
  let scopes: Scope[]
  if (record.scopes === undefined) {
    scopes = ['mcp:call']
  } else {
    const normalized = normalizeScopes(record.scopes)
    if (!normalized || normalized.length === 0) return null
    scopes = normalized
  }
  let enabled = true
  if (record.enabled !== undefined) {
    if (typeof record.enabled !== 'boolean') return null
    enabled = record.enabled
  }
  let resource: string | undefined
  if (record.resource !== undefined) {
    if (typeof record.resource !== 'string' || !record.resource.trim()) return null
    resource = record.resource.trim().slice(0, 500)
  }
  return {
    client_id: clientId,
    client_name: clientName ?? clientId,
    redirect_uris: [],
    grant_types: ['client_credentials'],
    response_types: [],
    token_endpoint_auth_method: method,
    client_id_issued_at: issuedAt,
    ...(secretHash ? { client_secret_hash: secretHash } : {}),
    scopes,
    enabled,
    ...(resource ? { resource } : {}),
    ...(jwks && method === 'private_key_jwt' ? { jwks } : {}),
  }
}

export class OAuthService {
  private readonly clientsFile: string
  private readonly stateFile: string
  private readonly lockDir: string
  private readonly cimdCache = new Map<string, { client: OAuthClient; expiresAt: number }>()
  private readonly idjagVerifier: IdjagVerifier

  constructor(private readonly options: OAuthServiceOptions) {
    this.clientsFile = join(options.home, 'oauth-clients.json')
    this.stateFile = join(options.home, 'oauth-state.json')
    this.lockDir = join(dirname(this.clientsFile), '.locks')
    this.idjagVerifier = new IdjagVerifier(() => this.now())
  }

  private now(): number {
    return nowMs(this.options)
  }

  private sanitizeState(state: OAuthState, now: number): void {
    for (const [id, pending] of Object.entries(state.pending)) {
      if (!pending || pending.expiresAt <= now) delete state.pending[id]
    }
    for (const [hash, code] of Object.entries(state.codes)) {
      if (!code || code.expiresAt <= now) delete state.codes[hash]
    }
    for (const [hash, session] of Object.entries(state.sessions)) {
      if (!session || session.expiresAt <= now) delete state.sessions[hash]
    }
    for (const [key, bucket] of Object.entries(state.rateBuckets)) {
      if (!bucket || bucket.resetAt <= now) delete state.rateBuckets[key]
    }
    for (const [key, expiresAt] of Object.entries(state.idjagReplay)) {
      if (!Number.isFinite(expiresAt) || expiresAt <= now) delete state.idjagReplay[key]
    }
    for (const [key, expiresAt] of Object.entries(state.dpopReplay)) {
      if (!Number.isFinite(expiresAt) || expiresAt <= now) delete state.dpopReplay[key]
    }
    for (const [key, refresh] of Object.entries(state.refreshTokens)) {
      if (!refresh || refresh.expiresAt <= now) delete state.refreshTokens[key]
    }
    for (const [key, owner] of Object.entries(state.accessTokenOwners)) {
      if (!owner || owner.expiresAt <= now) delete state.accessTokenOwners[key]
    }
    for (const [key, expiresAt] of Object.entries(state.clientAssertionReplay)) {
      if (!Number.isFinite(expiresAt) || expiresAt <= now) delete state.clientAssertionReplay[key]
    }
    trimRecord(state.pending, MAX_PENDING, (value) => value.expiresAt)
    trimRecord(state.codes, MAX_CODES, (value) => value.expiresAt)
    trimRecord(state.sessions, MAX_SESSIONS, (value) => value.expiresAt)
    trimRecord(state.rateBuckets, MAX_RATE_BUCKETS, (value) => value.resetAt)
    trimRecord(state.idjagReplay, MAX_IDJAG_REPLAY, (value) => value)
    trimRecord(state.dpopReplay, MAX_DPOP_REPLAY, (value) => value)
    trimRecord(state.refreshTokens, MAX_REFRESH_TOKENS, (value) => value.expiresAt)
    trimRecord(state.accessTokenOwners, MAX_ACCESS_TOKEN_OWNERS, (value) => value.expiresAt)
    trimRecord(state.clientAssertionReplay, MAX_CLIENT_ASSERTION_REPLAY, (value) => value)
  }

  private async readState(): Promise<OAuthState> {
    const raw = await readTextFile(this.stateFile)
    const now = this.now()
    const state = emptyState(now)
    if (raw) {
      let parsed: unknown = null
      try {
        parsed = JSON.parse(raw) as unknown
      } catch {
        parsed = null
      }
      if (isRecord(parsed)) {
        assertKnownSchema(parsed, join('store', 'oauth-state.json'))
        if (isRecord(parsed.pending)) {
          for (const [id, item] of Object.entries(parsed.pending)) {
            const pending = normalizePending(item)
            if (pending && pending.id === id) state.pending[id] = pending
          }
        }
        if (isRecord(parsed.codes)) {
          for (const [hash, item] of Object.entries(parsed.codes)) {
            const code = normalizeCode(item)
            if (code) state.codes[hash] = code
          }
        }
        if (isRecord(parsed.sessions)) {
          for (const [hash, item] of Object.entries(parsed.sessions)) {
            const session = normalizeSession(item)
            if (session) state.sessions[hash] = session
          }
        }
        if (isRecord(parsed.rateBuckets)) {
          for (const [key, item] of Object.entries(parsed.rateBuckets)) {
            const bucket = normalizeBucket(item)
            if (bucket) state.rateBuckets[key] = bucket
          }
        }
        if (isRecord(parsed.idjagReplay)) {
          for (const [key, item] of Object.entries(parsed.idjagReplay)) {
            if (typeof item === 'number' && Number.isFinite(item)) state.idjagReplay[key] = item
          }
        }
        if (isRecord(parsed.dpopReplay)) {
          for (const [key, item] of Object.entries(parsed.dpopReplay)) {
            if (typeof item === 'number' && Number.isFinite(item)) state.dpopReplay[key] = item
          }
        }
        if (isRecord(parsed.refreshTokens)) {
          for (const [hash, item] of Object.entries(parsed.refreshTokens)) {
            if (!/^[a-f0-9]{64}$/.test(hash)) continue
            const refresh = normalizeRefreshToken(item)
            if (refresh) state.refreshTokens[hash] = refresh
          }
        }
        if (isRecord(parsed.accessTokenOwners)) {
          for (const [key, item] of Object.entries(parsed.accessTokenOwners)) {
            const owner = normalizeAccessTokenOwner(item)
            if (owner) state.accessTokenOwners[key] = owner
          }
        }
        if (isRecord(parsed.clientAssertionReplay)) {
          for (const [key, item] of Object.entries(parsed.clientAssertionReplay)) {
            if (typeof item === 'number' && Number.isFinite(item)) state.clientAssertionReplay[key] = item
          }
        }
      }
    }
    this.sanitizeState(state, now)
    return state
  }

  private serializeState(state: OAuthState, now: number): string {
    state.schemaVersion = STORE_SCHEMA_VERSION
    state.version = 1
    state.updatedAt = new Date(now).toISOString()
    let text = JSON.stringify(state)
    if (Buffer.byteLength(text, 'utf8') <= MAX_STATE_BYTES) return text
    type Drop = { category: 'pending' | 'codes' | 'sessions' | 'rateBuckets' | 'idjagReplay' | 'dpopReplay' | 'refreshTokens' | 'accessTokenOwners' | 'clientAssertionReplay'; key: string; age: number }
    const candidates: Drop[] = []
    for (const [key, value] of Object.entries(state.pending)) candidates.push({ category: 'pending', key, age: value.expiresAt })
    for (const [key, value] of Object.entries(state.codes)) candidates.push({ category: 'codes', key, age: value.expiresAt })
    for (const [key, value] of Object.entries(state.sessions)) candidates.push({ category: 'sessions', key, age: value.expiresAt })
    for (const [key, value] of Object.entries(state.rateBuckets)) candidates.push({ category: 'rateBuckets', key, age: value.resetAt })
    for (const [key, value] of Object.entries(state.idjagReplay)) candidates.push({ category: 'idjagReplay', key, age: value })
    for (const [key, value] of Object.entries(state.dpopReplay)) candidates.push({ category: 'dpopReplay', key, age: value })
    for (const [key, value] of Object.entries(state.refreshTokens)) candidates.push({ category: 'refreshTokens', key, age: value.expiresAt })
    for (const [key, value] of Object.entries(state.accessTokenOwners)) candidates.push({ category: 'accessTokenOwners', key, age: value.expiresAt })
    for (const [key, value] of Object.entries(state.clientAssertionReplay)) candidates.push({ category: 'clientAssertionReplay', key, age: value })
    candidates.sort((a, b) => a.age - b.age)
    let index = 0
    while (Buffer.byteLength(text, 'utf8') > MAX_STATE_BYTES && index < candidates.length) {
      const chunk = Math.max(1, Math.ceil((candidates.length - index) / 5))
      for (const drop of candidates.slice(index, index + chunk)) delete state[drop.category][drop.key]
      index += chunk
      text = JSON.stringify(state)
    }
    return text
  }

  private async writeState(state: OAuthState, now: number): Promise<void> {
    await ensureDir(dirname(this.stateFile))
    const text = this.serializeState(state, now)
    await writeFileAtomic(this.stateFile, `${text}\n`, { mode: 0o600 })
  }

  /** Read, mutate and atomically write the shared OAuth state under one file lock. */
  private async withState<T>(fn: (state: OAuthState, now: number) => Promise<T> | T): Promise<T> {
    return withLock(this.lockDir, 'oauth-state', async () => {
      const now = this.now()
      const state = await this.readState()
      const result = await fn(state, now)
      this.sanitizeState(state, now)
      await this.writeState(state, now)
      return result
    })
  }

  private async allow(kind: keyof typeof RATE_WINDOWS, key: string): Promise<{ allowed: boolean; retryAfterSec: number }> {
    const config = RATE_WINDOWS[kind]
    const windowMs = config.windowMs
    const limit = config.limit
    return this.withState((state, now) => {
      const bucketKey = `${kind}:${key}`
      const current = state.rateBuckets[bucketKey]
      if (!current || current.resetAt <= now) {
        state.rateBuckets[bucketKey] = { count: 1, resetAt: now + windowMs }
        return { allowed: true, retryAfterSec: 0 }
      }
      current.count += 1
      if (current.count > limit) {
        return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) }
      }
      return { allowed: true, retryAfterSec: 0 }
    })
  }

  private rateLimited(retryAfterSec: number): OAuthResult {
    return {
      status: 429,
      headers: { 'Retry-After': String(retryAfterSec), 'Cache-Control': 'no-store' },
      json: { error: 'rate_limited', error_description: 'Too many OAuth requests. Wait and try again.' },
    }
  }

  private async auditDpopEvent(result: 'ok' | 'rejected', reason: string, jkt?: string): Promise<void> {
    try {
      await this.options.auditDpop?.({
        result,
        reason,
        ...(jkt ? { jkt: sha256(jkt).slice(0, 16) } : {}),
      })
    } catch {
      // Auditing must never change the response.
    }
  }

  /**
   * R145: shared DPoP check for every token grant. With DPoP disabled the
   * header is ignored (old Bearer behavior). With it enabled, a proof binds
   * the issued token to its key; a missing proof is allowed unless REQUIRED=1
   * or the grant is already bound (force). Only safe reasons are returned.
   */
  private async checkTokenDpop(
    input: { baseUrl?: string; dpopHeader?: string | null },
    force = false,
  ): Promise<{ ok: true; dpop: TokenDpop | null; description?: undefined } | { ok: false; reason: string; description: string }> {
    const enabled = dpopEnabled()
    if (!enabled && !force) return { ok: true, dpop: null }
    const proof = typeof input.dpopHeader === 'string' ? input.dpopHeader.trim() : ''
    if (!proof) {
      if (force || dpopRequired()) {
        await this.auditDpopEvent('rejected', 'missing_proof')
        return { ok: false, reason: 'missing_proof', description: 'A DPoP proof is required for this token request.' }
      }
      return { ok: true, dpop: null }
    }
    try {
      const base = stripTrailingSlash(input.baseUrl ?? '')
      const validated = validateDpopProof(proof, {
        method: 'POST',
        url: `${base}/token`,
        nowMs: this.now(),
      })
      return { ok: true, dpop: { jkt: validated.jkt, jti: validated.jti } }
    } catch (error) {
      const reason = error instanceof DpopError ? error.reason : 'invalid_proof'
      const jkt = error instanceof DpopError ? error.jkt : undefined
      await this.auditDpopEvent('rejected', reason, jkt)
      return {
        ok: false,
        reason,
        description: 'The DPoP proof is invalid, expired or already used.',
      }
    }
  }

  private dpopReplayKey(dpop: TokenDpop): string {
    return sha256(`${dpop.jkt}\n${dpop.jti}`)
  }

  private claimDpopReplayInState(state: OAuthState, dpop: TokenDpop, now: number): boolean {
    const key = this.dpopReplayKey(dpop)
    const existing = state.dpopReplay[key]
    if (existing !== undefined && existing > now) return false
    state.dpopReplay[key] = Math.max(now, this.now() + dpopJtiTtlSeconds() * 1000)
    return true
  }

  /**
   * Enforce DPoP on a resource request for a token bound to `input.jkt`.
   * The proof `jti` is consumed once and kept in the shared replay cache for
   * the configured TTL. Errors carry only a safe code and machine reason.
   */
  async verifyDpopForResource(input: {
    proof: string | null
    method: string
    url: string
    accessToken: string
    jkt: string
  }): Promise<{ ok: true; jkt: string } | { ok: false; error: 'invalid_token' | 'invalid_dpop_proof'; reason: string }> {
    const auditDpop = async (result: 'ok' | 'rejected', reason: string, jkt?: string): Promise<void> => {
      try {
        await this.options.auditDpop?.({
          result,
          reason,
          ...(jkt ? { jkt: sha256(jkt).slice(0, 16) } : {}),
        })
      } catch {
        // Auditing must never change the response.
      }
    }
    const proof = typeof input.proof === 'string' ? input.proof.trim() : ''
    if (!proof) {
      await auditDpop('rejected', 'missing_proof', input.jkt)
      return { ok: false, error: 'invalid_dpop_proof', reason: 'missing_proof' }
    }
    let validated: { jkt: string; jti: string; iat: number }
    try {
      validated = validateDpopProof(proof, {
        method: input.method,
        url: input.url,
        accessToken: input.accessToken,
        nowMs: this.now(),
      })
    } catch (error) {
      const reason = error instanceof DpopError ? error.reason : 'invalid_proof'
      const jkt = error instanceof DpopError ? error.jkt : undefined
      await auditDpop('rejected', reason, jkt ?? input.jkt)
      return { ok: false, error: 'invalid_dpop_proof', reason }
    }
    if (validated.jkt !== input.jkt) {
      await auditDpop('rejected', 'jkt_mismatch', validated.jkt)
      return { ok: false, error: 'invalid_token', reason: 'jkt_mismatch' }
    }
    const replayKey = sha256(`${validated.jkt}\n${validated.jti}`)
    const replayUntil = this.now() + dpopJtiTtlSeconds() * 1000
    const accepted = await this.withState((state, stateNow) => {
      const existing = state.dpopReplay[replayKey]
      if (existing !== undefined && existing > stateNow) return false
      state.dpopReplay[replayKey] = Math.max(stateNow, replayUntil)
      return true
    })
    if (!accepted) {
      await auditDpop('rejected', 'replay', validated.jkt)
      return { ok: false, error: 'invalid_dpop_proof', reason: 'replay' }
    }
    await auditDpop('ok', 'verified', validated.jkt)
    return { ok: true, jkt: validated.jkt }
  }

  authorizationServerMetadata(baseUrl: string): Record<string, unknown> {
    const base = stripTrailingSlash(baseUrl)
    const idjag = idjagEnabled()
    return {
      issuer: base,
      authorization_endpoint: `${base}/authorize`,
      token_endpoint: `${base}/token`,
      revocation_endpoint: `${base}/oauth/revoke`,
      registration_endpoint: `${base}/oauth/register`,
      client_id_metadata_document_supported: cimdEnabled(),
      scopes_supported: [...MCP_SCOPES],
      response_types_supported: ['code'],
      grant_types_supported: [
        'authorization_code',
        ...(clientCredentialsEnabled() ? ['client_credentials'] : []),
        ...(refreshEnabled() ? ['refresh_token'] : []),
        ...(idjag ? [IDJAG_GRANT_TYPE, IDJAG_GRANT_TYPE_JWT_BEARER] : []),
      ],
      ...(idjag ? { authorization_grant_profiles_supported: [IDJAG_GRANT_PROFILE] } : {}),
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: clientCredentialsEnabled()
        ? ['none', ...CLIENT_CREDENTIALS_AUTH_METHODS]
        : ['none'],
      // R185: private_key_jwt needs the allowed assertion signing algorithms;
      // exactly the two algorithms verifyClientAssertion accepts.
      ...(clientCredentialsEnabled()
        ? { token_endpoint_auth_signing_alg_values_supported: ['ES256', 'RS256'] }
        : {}),
      ...(dpopEnabled() ? { dpop_signing_alg_values_supported: [...DPOP_SIGNING_ALGORITHMS] } : {}),
      authorization_response_iss_parameter_supported: true,
      oauth_supported: true,
    }
  }

  protectedResourceMetadata(baseUrl: string): Record<string, unknown> {
    const base = stripTrailingSlash(baseUrl)
    return {
      resource: `${base}/mcp`,
      resource_name: 'agent-env',
      authorization_servers: [base],
      bearer_methods_supported: ['header'],
      scopes_supported: [...MCP_SCOPES],
      oauth_supported: true,
      authentication: 'oauth2-authorization-code-pkce-or-operator-issued-bearer',
      token_source:
        'Use the OAuth authorization code flow with PKCE S256 on this host, or create a scoped operator token in the console (POST /api/tokens) and send Authorization: Bearer <token>.',
    }
  }

  /** Resolve the persisted operator session cookie token for the OAuth pages. */
  async sessionFromToken(token: string): Promise<OAuthSession | null> {
    const trimmed = token.trim()
    if (!trimmed) return null
    const state = await this.readState()
    const record = state.sessions[sha256(trimmed)]
    if (!record || record.expiresAt <= this.now()) return null
    return { label: record.label, token: trimmed }
  }

  private async loadClients(): Promise<OAuthClient[]> {
    const raw = await readTextFile(this.clientsFile)
    if (!raw) return []
    let parsed: Partial<ClientsFile>
    try {
      parsed = JSON.parse(raw) as Partial<ClientsFile>
    } catch {
      return []
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.clients)) return []
    assertKnownSchema(parsed, join('store', 'oauth-clients.json'))
    const clients: OAuthClient[] = []
    for (const item of parsed.clients) {
      if (!item || typeof item !== 'object') continue
      const client = normalizeClientRecord(item as unknown as Record<string, unknown>)
      if (client) clients.push(client)
    }
    return clients
  }

  private async saveClients(clients: OAuthClient[]): Promise<void> {
    await ensureDir(dirname(this.clientsFile))
    await writeFileAtomic(
      this.clientsFile,
      `${JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, clients }, null, 2)}\n`,
      { mode: 0o600 },
    )
  }

  private async findClient(clientId: string): Promise<OAuthClient | null> {
    if (!clientId) return null
    const clients = await this.loadClients()
    const registered = clients.find((client) => client.client_id === clientId)
    if (registered) return registered
    if (!looksLikeCimdClientId(clientId) || !cimdEnabled()) return null
    const now = this.now()
    const cached = this.cimdCache.get(clientId)
    if (cached && cached.expiresAt > now) {
      // Refresh insertion order so the entry cap behaves as an LRU.
      this.cimdCache.delete(clientId)
      this.cimdCache.set(clientId, cached)
      return cached.client
    }
    if (cached) this.cimdCache.delete(clientId)
    try {
      const fetched = await fetchCimdClientWithCacheHeaders(clientId, { now })
      const cimd = fetched.client
      const client: OAuthClient = {
        client_id: cimd.client_id,
        client_name: cimd.client_name,
        redirect_uris: cimd.redirect_uris,
        grant_types: ['authorization_code'],
        response_types: ['code'],
        token_endpoint_auth_method: cimd.token_endpoint_auth_method,
        client_id_issued_at: cimd.client_id_issued_at,
        ...(cimd.token_endpoint_auth_method === 'private_key_jwt' && cimd.jwks ? { jwks: cimd.jwks } : {}),
      }
      const { ttlMs, maxEntries } = cimdCachePolicy()
      // R166: HTTP cache headers only shorten the operator TTL; no-store/no-cache
      // and a past Expires mean the document is used once and not cached.
      const effectiveTtlMs = cimdResponseCacheTtlMs(
        ttlMs,
        { cacheControl: fetched.cacheControl, expires: fetched.expires },
        now,
      )
      if (effectiveTtlMs <= 0) {
        this.cimdCache.delete(clientId)
        return client
      }
      for (const [key, entry] of this.cimdCache) {
        if (entry.expiresAt <= now) this.cimdCache.delete(key)
      }
      while (this.cimdCache.size >= maxEntries) {
        const oldest = this.cimdCache.keys().next().value as string | undefined
        if (oldest === undefined) break
        this.cimdCache.delete(oldest)
      }
      this.cimdCache.set(clientId, { client, expiresAt: now + effectiveTtlMs })
      return client
    } catch {
      return null
    }
  }

  private cimdRequestError(error: 'invalid_client' | 'invalid_request'): OAuthResult {
    return {
      status: 400,
      headers: { 'Cache-Control': 'no-store' },
      json: {
        error,
        error_description:
          error === 'invalid_client'
            ? 'The client_id is unknown or its metadata is not valid.'
            : 'The authorization request is invalid.',
      },
    }
  }

  async registerClient(input: unknown, clientKey: string): Promise<OAuthResult> {
    const rate = await this.allow('register', clientKey)
    if (!rate.allowed) return this.rateLimited(rate.retryAfterSec)
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { status: 400, json: { error: 'invalid_client_metadata', error_description: 'The body must be a JSON object.' } }
    }
    const body = input as Record<string, unknown>
    const rawUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : []
    if (rawUris.length === 0 || rawUris.length > 5) {
      return {
        status: 400,
        json: { error: 'invalid_redirect_uri', error_description: 'Provide 1 to 5 redirect URIs.' },
      }
    }
    const redirectUris: string[] = []
    for (const raw of rawUris) {
      const normalized = validRedirectUri(raw)
      if (!normalized) {
        return {
          status: 400,
          json: {
            error: 'invalid_redirect_uri',
            error_description: 'Each redirect URI must be an HTTPS URL or an HTTP loopback URL, without wildcards, fragments or unsafe characters.',
          },
        }
      }
      if (!redirectUris.includes(normalized)) redirectUris.push(normalized)
    }
    const grantTypes = body.grant_types === undefined ? ['authorization_code'] : body.grant_types
    if (!Array.isArray(grantTypes) || grantTypes.length !== 1 || grantTypes[0] !== 'authorization_code') {
      return {
        status: 400,
        json: { error: 'invalid_client_metadata', error_description: 'Only grant_type authorization_code is supported.' },
      }
    }
    const responseTypes = body.response_types === undefined ? ['code'] : body.response_types
    if (!Array.isArray(responseTypes) || responseTypes.length !== 1 || responseTypes[0] !== 'code') {
      return { status: 400, json: { error: 'invalid_client_metadata', error_description: 'Only response_type code is supported.' } }
    }
    if (body.token_endpoint_auth_method !== undefined && body.token_endpoint_auth_method !== 'none') {
      return {
        status: 400,
        json: { error: 'invalid_client_metadata', error_description: 'Only public clients with token_endpoint_auth_method none are supported.' },
      }
    }
    let applicationType: 'native' | 'web' | undefined
    if (body.application_type !== undefined) {
      if (body.application_type !== 'native' && body.application_type !== 'web') {
        return {
          status: 400,
          json: { error: 'invalid_client_metadata', error_description: 'application_type must be native or web.' },
        }
      }
      applicationType = body.application_type
      const allLoopback = redirectUris.every((uri) => {
        const parsed = new URL(uri)
        return parsed.protocol === 'http:' && isLoopbackHttpHost(parsed.hostname)
      })
      const allHttps = redirectUris.every((uri) => new URL(uri).protocol === 'https:')
      if (applicationType === 'native' && !allLoopback) {
        return {
          status: 400,
          json: {
            error: 'invalid_redirect_uri',
            error_description: 'application_type native requires HTTP loopback redirect URIs.',
          },
        }
      }
      if (applicationType === 'web' && !allHttps) {
        return {
          status: 400,
          json: {
            error: 'invalid_redirect_uri',
            error_description: 'application_type web requires HTTPS redirect URIs.',
          },
        }
      }
    }
    const clientName =
      typeof body.client_name === 'string' && body.client_name.trim() ? body.client_name.trim().slice(0, 80) : 'MCP client'

    await ensureDir(dirname(this.clientsFile))
    return withLock<OAuthResult>(this.lockDir, 'oauth-clients', async (): Promise<OAuthResult> => {
      const clients = await this.loadClients()
      if (clients.length >= this.options.maxClients) {
        return {
          status: 429,
          headers: { 'Cache-Control': 'no-store', 'Retry-After': '3600' },
          json: {
            error: 'too_many_clients',
            error_description: `The client limit (${this.options.maxClients}) is reached. Ask the operator to revoke unused clients or raise the limit.`,
          },
        }
      }
      const client: OAuthClient = {
        client_id: `mcp_${randomBytes(12).toString('base64url')}`,
        client_name: clientName,
        redirect_uris: redirectUris,
        grant_types: ['authorization_code'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        client_id_issued_at: Math.floor(this.now() / 1000),
        ...(applicationType ? { application_type: applicationType } : {}),
      }
      clients.push(client)
      await this.saveClients(clients)
      return { status: 201, headers: { 'Cache-Control': 'no-store' }, json: client }
    })
  }

  private redirectWith(redirectUri: string, params: Record<string, string>, baseUrl?: string): OAuthResult {
    const target = new URL(redirectUri)
    const issuer = stripTrailingSlash(baseUrl ?? '')
    if (issuer) target.searchParams.set('iss', issuer)
    for (const [key, value] of Object.entries(params)) {
      if (value) target.searchParams.set(key, value)
    }
    return { status: 302, headers: { 'Cache-Control': 'no-store' }, location: target.toString() }
  }

  private errorPage(title: string, message: string, status = 400): OAuthResult {
    return {
      status,
      headers: { 'Cache-Control': 'no-store' },
      html: htmlPage(title, `<h1>${escapeHtml(title)}</h1><div class="error">${escapeHtml(message)}</div>`),
    }
  }

  private orderedScopes(rawScopes: string[]): Scope[] {
    const unique = Array.from(new Set(rawScopes))
    return MCP_SCOPES.filter((scope) => unique.includes(scope)) as Scope[]
  }

  private renderLoginPage(pending: PendingAuthorization, client: OAuthClient, error?: string): string {
    const scopes = pending.scopes.map((scope) => `<li><code>${escapeHtml(scope)}</code> — ${escapeHtml(scopeDescription(scope))}</li>`).join('')
    const adminWarning = adminScopeWarning(pending.scopes)
    const body = `<h1>Operator sign-in for MCP-AIO</h1>
${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
<p>The client <strong>${escapeHtml(client.client_name)}</strong> asks for access to <code>${escapeHtml(pending.resource)}</code>.</p>
<div class="meta">
<div><strong>Client:</strong> ${escapeHtml(client.client_name)} (<code>${escapeHtml(client.client_id)}</code>)</div>
<div><strong>Redirect URI:</strong> ${escapeHtml(pending.redirectUri)}</div>
<div><strong>Requested scopes:</strong></div>
<ul>${scopes}</ul>
</div>
${adminWarning}
<form method="post" action="/oauth/login">
<input type="hidden" name="request_id" value="${escapeHtml(pending.id)}">
<label for="passcode">Operator passcode (or an admin token)</label>
<input id="passcode" name="passcode" type="password" autocomplete="current-password" required>
<p>Sign in and approve or deny this request in one step.</p>
<div>
<button type="submit" name="decision" value="approve">Approve</button>
<button type="submit" name="decision" value="deny">Deny</button>
</div>
</form>`
    return htmlPage('MCP-AIO OAuth sign-in', body)
  }

  private renderConsentPage(pending: PendingAuthorization, client: OAuthClient, session: OAuthSession, error?: string): string {
    const scopes = pending.scopes.map((scope) => `<li><code>${escapeHtml(scope)}</code> — ${escapeHtml(scopeDescription(scope))}</li>`).join('')
    const adminWarning = adminScopeWarning(pending.scopes)
    const body = `<h1>Authorize ${escapeHtml(client.client_name)}</h1>
${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
<p>Signed in as <strong>${escapeHtml(session.label)}</strong> (operator).</p>
<p>The client asks for access to <code>${escapeHtml(pending.resource)}</code>.</p>
<div class="meta">
<div><strong>Client:</strong> ${escapeHtml(client.client_name)} (<code>${escapeHtml(client.client_id)}</code>)</div>
<div><strong>Redirect URI:</strong> ${escapeHtml(pending.redirectUri)}</div>
<div><strong>Requested scopes:</strong></div>
<ul>${scopes}</ul>
</div>
${adminWarning}
<form method="post" action="/oauth/consent">
<input type="hidden" name="request_id" value="${escapeHtml(pending.id)}">
<button type="submit" name="decision" value="approve">Approve</button>
<button type="submit" name="decision" value="deny">Deny</button>
</form>`
    return htmlPage('MCP-AIO OAuth consent', body)
  }

  async beginAuthorization(input: {
    query: Record<string, unknown>
    baseUrl: string
    clientKey: string
    session: OAuthSession | null
  }): Promise<OAuthResult> {
    const rate = await this.allow('authorize', input.clientKey)
    if (!rate.allowed) return this.rateLimited(rate.retryAfterSec)
    const base = stripTrailingSlash(input.baseUrl)
    const get = (name: string): string | null => {
      const value = input.query[name]
      if (typeof value === 'string') return value
      if (Array.isArray(value) && typeof value[0] === 'string') return value[0]
      return null
    }
    const clientId = get('client_id') ?? ''
    const redirectUri = get('redirect_uri') ?? ''
    const isCimd = looksLikeCimdClientId(clientId)
    const client = await this.findClient(clientId)
    if (!client || !redirectUri || !client.redirect_uris.some((registered) => redirectUriMatches(registered, redirectUri, client))) {
      if (isCimd) return this.cimdRequestError(!client ? 'invalid_client' : 'invalid_request')
      return this.errorPage(
        'Invalid OAuth request',
        'The client_id is unknown or the redirect_uri does not match a URI registered for that client.',
        400,
      )
    }
    const state = get('state')
    if (!state || !STATE_PATTERN.test(state)) {
      return this.errorPage('Invalid OAuth request', 'The state parameter is required and must be 1-512 safe characters.', 400)
    }
    const responseType = get('response_type')
    if (responseType !== 'code') {
      return this.redirectWith(redirectUri, { error: 'unsupported_response_type', error_description: 'Only response_type code is supported.', state }, base)
    }
    const codeChallenge = get('code_challenge') ?? ''
    const codeChallengeMethod = get('code_challenge_method') ?? ''
    if (codeChallengeMethod !== 'S256' || !PKCE_PATTERN.test(codeChallenge)) {
      return this.redirectWith(redirectUri, {
        error: 'invalid_request',
        error_description: 'PKCE with code_challenge_method S256 and a valid code_challenge is required.',
        state,
      }, base)
    }
    const scopeRaw = get('scope')
    const requestedScopes = (scopeRaw ?? 'mcp:call').split(/\s+/).filter(Boolean)
    if (requestedScopes.length === 0 || requestedScopes.some((scope) => !isMcpScope(scope))) {
      return this.redirectWith(redirectUri, {
        error: 'invalid_scope',
        error_description: `Supported scopes are: ${SCOPE_LIST.join(' ')}.`,
        state,
      }, base)
    }
    const scopes = this.orderedScopes(requestedScopes)
    const resourceRaw = get('resource')
    if (resourceRaw !== null && resourceRaw !== `${base}/mcp`) {
      return this.redirectWith(redirectUri, {
        error: 'invalid_target',
        error_description: `The resource must be ${base}/mcp.`,
        state,
      }, base)
    }
    const resource = `${base}/mcp`
    let signedIn = false
    const pending = await this.withState((current, now) => {
      const sessionHash = input.session ? sha256(input.session.token) : null
      const sessionRecord = sessionHash ? current.sessions[sessionHash] : undefined
      const sessionValid = Boolean(sessionHash && sessionRecord && sessionRecord.expiresAt > now)
      let id = `req_${randomBytes(18).toString('base64url')}`
      while (current.pending[id]) id = `req_${randomBytes(18).toString('base64url')}`
      const created: PendingAuthorization = {
        id,
        clientId: client.client_id,
        redirectUri,
        scopes,
        state,
        resource,
        codeChallenge,
        codeChallengeMethod: 'S256',
        expiresAt: now + PENDING_TTL_MS,
        sessionHash: sessionValid ? sessionHash : null,
        issuer: base,
      }
      current.pending[created.id] = created
      signedIn = sessionValid
      return created
    })
    if (input.session && signedIn) {
      return {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
        html: this.renderConsentPage(pending, client, input.session),
      }
    }
    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      html: this.renderLoginPage(pending, client),
    }
  }

  private withCookie(result: OAuthResult, cookie: string): OAuthResult {
    return { ...result, headers: { ...(result.headers ?? {}), 'Set-Cookie': cookie } }
  }

  async login(input: { body: Record<string, unknown>; clientKey: string; baseUrl?: string }): Promise<OAuthResult> {
    const rate = await this.allow('login', input.clientKey)
    if (!rate.allowed) return this.rateLimited(rate.retryAfterSec)
    const decision = typeof input.body.decision === 'string' ? input.body.decision : ''
    if (decision) {
      const consentRate = await this.allow('consent', input.clientKey)
      if (!consentRate.allowed) return this.rateLimited(consentRate.retryAfterSec)
    }
    const requestId = typeof input.body.request_id === 'string' ? input.body.request_id : ''
    const snapshot = await this.readState()
    const pending = snapshot.pending[requestId]
    if (!pending) {
      return this.errorPage('OAuth request expired', 'Start the connection again from the client.', 400)
    }
    const client = await this.findClient(pending.clientId)
    if (!client) return this.errorPage('Unknown client', 'The registered client no longer exists.', 400)
    const credential = typeof input.body.passcode === 'string' ? input.body.passcode : ''
    const operator = credential.trim() ? await this.options.verifyOperatorCredential(credential) : null
    if (!operator) {
      return {
        status: 401,
        headers: { 'Cache-Control': 'no-store' },
        html: this.renderLoginPage(pending, client, 'Incorrect operator passcode or admin token.'),
      }
    }
    const sessionToken = `sess_${randomBytes(24).toString('hex')}`
    const sessionHash = sha256(sessionToken)
    const label = operator.label || 'operator'
    const stored = await this.withState((state, now) => {
      const current = state.pending[requestId]
      if (!current || current.expiresAt <= now) return false
      current.sessionHash = sessionHash
      state.sessions[sessionHash] = { label, role: operator.role || 'admin', expiresAt: now + SESSION_TTL_MS }
      return true
    })
    if (!stored) {
      return this.errorPage('OAuth request expired', 'Start the connection again from the client.', 400)
    }
    const secure = input.baseUrl?.startsWith('https://') ? '; Secure' : ''
    const cookie = `mcp_aio_oauth_session=${sessionToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=900${secure}`
    if (!decision) {
      return {
        status: 303,
        headers: { 'Cache-Control': 'no-store', 'Set-Cookie': cookie },
        location: `/oauth/consent?id=${encodeURIComponent(requestId)}`,
      }
    }
    if (decision !== 'approve' && decision !== 'deny') {
      return this.errorPage('Invalid decision', 'Choose approve or deny.', 400)
    }
    if (decision === 'deny') {
      await this.withState((state) => {
        const current = state.pending[requestId]
        if (current && current.sessionHash && safeEqual(sessionHash, current.sessionHash)) delete state.pending[requestId]
      })
      return this.withCookie(
        this.redirectWith(pending.redirectUri, {
          error: 'access_denied',
          error_description: 'The operator denied this request.',
          state: pending.state,
        }, pending.issuer ?? stripTrailingSlash(input.baseUrl ?? '')),
        cookie,
      )
    }
    if (pending.scopes.includes('admin') && input.body.confirm_admin !== 'yes') {
      return {
        status: 400,
        headers: { 'Cache-Control': 'no-store', 'Set-Cookie': cookie },
        html: this.renderConsentPage(
          pending,
          client,
          { label, token: sessionToken },
          'The admin scope needs the explicit confirmation checkbox.',
        ),
      }
    }
    const code = `code_${randomBytes(24).toString('base64url')}`
    const codeHash = sha256(code)
    const issuedCode = await this.withState((state, now) => {
      const current = state.pending[requestId]
      if (!current || !current.sessionHash || !safeEqual(sessionHash, current.sessionHash)) return false
      state.codes[codeHash] = {
        clientId: current.clientId,
        redirectUri: current.redirectUri,
        scopes: current.scopes,
        resource: current.resource,
        codeChallenge: current.codeChallenge,
        expiresAt: now + CODE_TTL_MS,
        operator: label,
      }
      delete state.pending[requestId]
      return true
    })
    if (!issuedCode) {
      return this.errorPage('OAuth request expired', 'Start the connection again from the client.', 400)
    }
    return this.withCookie(
      this.redirectWith(
        pending.redirectUri,
        { code, state: pending.state },
        pending.issuer ?? stripTrailingSlash(input.baseUrl ?? ''),
      ),
      cookie,
    )
  }

  async consentPage(input: { requestId: string; session: OAuthSession | null; clientKey: string }): Promise<OAuthResult> {
    const rate = await this.allow('consent', input.clientKey)
    if (!rate.allowed) return this.rateLimited(rate.retryAfterSec)
    const state = await this.readState()
    const pending = state.pending[input.requestId]
    if (!pending) return this.errorPage('OAuth request expired', 'Start the connection again from the client.', 410)
    const sessionHash = input.session ? sha256(input.session.token) : ''
    const sessionRecord = sessionHash ? state.sessions[sessionHash] : undefined
    if (!input.session || !pending.sessionHash || !safeEqual(sessionHash, pending.sessionHash) || !sessionRecord) {
      return this.errorPage('Operator sign-in required', 'Sign in from the OAuth authorization page to continue.', 401)
    }
    const client = await this.findClient(pending.clientId)
    if (!client) return this.errorPage('Unknown client', 'The registered client no longer exists.', 400)
    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      html: this.renderConsentPage(pending, client, { label: sessionRecord.label, token: input.session.token }),
    }
  }

  async decideConsent(input: { body: Record<string, unknown>; session: OAuthSession | null; clientKey: string; baseUrl?: string }): Promise<OAuthResult> {
    const rate = await this.allow('consent', input.clientKey)
    if (!rate.allowed) return this.rateLimited(rate.retryAfterSec)
    const requestId = typeof input.body.request_id === 'string' ? input.body.request_id : ''
    const snapshot = await this.readState()
    const pending = snapshot.pending[requestId]
    if (!pending) return this.errorPage('OAuth request expired', 'Start the connection again from the client.', 400)
    const sessionHash = input.session ? sha256(input.session.token) : ''
    const sessionRecord = sessionHash ? snapshot.sessions[sessionHash] : undefined
    if (!input.session || !pending.sessionHash || !safeEqual(sessionHash, pending.sessionHash) || !sessionRecord) {
      return this.errorPage('Operator sign-in required', 'Sign in from the OAuth authorization page to continue.', 401)
    }
    const decision = input.body.decision
    const client = await this.findClient(pending.clientId)
    if (!client) return this.errorPage('Unknown client', 'The registered client no longer exists.', 400)
    if (decision === 'deny') {
      await this.withState((state) => {
        const current = state.pending[requestId]
        if (current && current.sessionHash && safeEqual(sessionHash, current.sessionHash)) delete state.pending[requestId]
      })
      return this.redirectWith(
        pending.redirectUri,
        { error: 'access_denied', error_description: 'The operator denied this request.', state: pending.state },
        pending.issuer ?? stripTrailingSlash(input.baseUrl ?? ''),
      )
    }
    if (decision !== 'approve') {
      return this.errorPage('Invalid decision', 'Choose approve or deny.', 400)
    }
    if (pending.scopes.includes('admin') && input.body.confirm_admin !== 'yes') {
      return {
        status: 400,
        headers: { 'Cache-Control': 'no-store' },
        html: this.renderConsentPage(pending, client, { label: sessionRecord.label, token: input.session.token }, 'The admin scope needs the explicit confirmation checkbox.'),
      }
    }
    const code = `code_${randomBytes(24).toString('base64url')}`
    const codeHash = sha256(code)
    const issuedCode = await this.withState((state, now) => {
      const current = state.pending[requestId]
      if (!current || !current.sessionHash || !safeEqual(sessionHash, current.sessionHash)) return false
      state.codes[codeHash] = {
        clientId: current.clientId,
        redirectUri: current.redirectUri,
        scopes: current.scopes,
        resource: current.resource,
        codeChallenge: current.codeChallenge,
        expiresAt: now + CODE_TTL_MS,
        operator: sessionRecord.label,
      }
      delete state.pending[requestId]
      return true
    })
    if (!issuedCode) {
      return this.errorPage('OAuth request expired', 'Start the connection again from the client.', 400)
    }
    return this.redirectWith(
      pending.redirectUri,
      { code, state: pending.state },
      pending.issuer ?? stripTrailingSlash(input.baseUrl ?? ''),
    )
  }

  async exchangeToken(input: {
    body: Record<string, unknown>
    clientKey: string
    baseUrl?: string
    dpopHeader?: string | null
    authorizationHeader?: string | null
  }): Promise<OAuthResult> {
    const rate = await this.allow('token', input.clientKey)
    if (!rate.allowed) return this.rateLimited(rate.retryAfterSec)
    const noStore = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }
    const invalid = (error: string, description: string, status = 400): OAuthResult => ({
      status,
      headers: noStore,
      json: { error, error_description: description },
    })
    const grantType = typeof input.body.grant_type === 'string' ? input.body.grant_type : ''
    if (grantType === IDJAG_GRANT_TYPE || grantType === IDJAG_GRANT_TYPE_JWT_BEARER) {
      if (!idjagEnabled()) {
        return invalid('unsupported_grant_type', 'Only grant_type authorization_code is supported.')
      }
      return this.exchangeIdjagToken(input, grantType, invalid, noStore)
    }
    if (grantType === 'client_credentials') {
      if (!clientCredentialsEnabled()) {
        return invalid('unsupported_grant_type', 'Only grant_type authorization_code is supported.')
      }
      return this.exchangeClientCredentials(input, invalid, noStore)
    }
    if (grantType === 'refresh_token') {
      if (!refreshEnabled()) {
        return invalid('unsupported_grant_type', 'Only grant_type authorization_code is supported.')
      }
      return this.exchangeRefreshToken(input, invalid, noStore)
    }
    if (grantType !== 'authorization_code') {
      return invalid('unsupported_grant_type', 'Only grant_type authorization_code is supported.')
    }
    const codeText = typeof input.body.code === 'string' ? input.body.code : ''
    const clientId = typeof input.body.client_id === 'string' ? input.body.client_id : ''
    const redirectUri = typeof input.body.redirect_uri === 'string' ? input.body.redirect_uri : ''
    const verifier = typeof input.body.code_verifier === 'string' ? input.body.code_verifier : ''
    const client = await this.findClient(clientId)
    if (!client) {
      if (looksLikeCimdClientId(clientId)) {
        return invalid('invalid_client', 'The client_id is unknown or its metadata is not valid.')
      }
      return invalid('invalid_grant', 'The authorization code is invalid, expired or already used.')
    }
    if (client.token_endpoint_auth_method === 'private_key_jwt') {
      const issuer = stripTrailingSlash(input.baseUrl ?? '')
      if (!issuer) return invalid('invalid_request', 'The token request is invalid.')
      const auth = await this.authenticateClientCredentials(input, issuer)
      if (!auth.ok || auth.client.client_id !== clientId) {
        return invalid('invalid_client', 'The client authentication failed.', 401)
      }
    } else if (client.token_endpoint_auth_method !== 'none') {
      return invalid('invalid_grant', 'The authorization code is invalid, expired or already used.')
    }
    const dpopCheck = await this.checkTokenDpop(input)
    if (!dpopCheck.ok) return invalid('invalid_dpop_proof', dpopCheck.description)
    const dpop = dpopCheck.dpop
    const codeHash = codeText ? sha256(codeText) : ''
    const consumed = await this.withState((state, now):
      | { ok: false; error: string; description: string }
      | { ok: true; code: AuthorizationCode } => {
      const code = codeHash ? state.codes[codeHash] : undefined
      if (!code || code.expiresAt <= now) {
        if (codeHash) delete state.codes[codeHash]
        return { ok: false, error: 'invalid_grant', description: 'The authorization code is invalid, expired or already used.' }
      }
      if (
        code.clientId !== clientId ||
        !client.redirect_uris.some((registered) => redirectUriMatches(registered, redirectUri, client)) ||
        code.redirectUri !== redirectUri
      ) {
        // A code is bound to its client and exact redirect URI; do not reveal which check failed.
        return { ok: false, error: 'invalid_grant', description: 'The authorization code is invalid, expired or already used.' }
      }
      if (input.body.resource !== undefined && input.body.resource !== code.resource) {
        return { ok: false, error: 'invalid_target', description: `The resource must be ${code.resource}.` }
      }
      if (dpop && !this.claimDpopReplayInState(state, dpop, now)) {
        return {
          ok: false,
          error: 'invalid_dpop_proof',
          description: 'The DPoP proof is invalid, expired or already used.',
        }
      }
      // Consume the code under the shared lock before verifying PKCE: a wrong
      // verifier cannot retry it, and two replicas cannot both redeem it.
      delete state.codes[codeHash]
      return { ok: true, code }
    })
    if (!consumed.ok) {
      if (dpop && consumed.error === 'invalid_dpop_proof') {
        await this.auditDpopEvent('rejected', 'replay', dpop.jkt)
      }
      return invalid(consumed.error, consumed.description)
    }
    if (!PKCE_PATTERN.test(verifier) || !safeEqual(base64UrlSha256(verifier), consumed.code.codeChallenge)) {
      return invalid('invalid_grant', 'PKCE verification failed.')
    }
    const label = `oauth:${client.client_name}`.slice(0, 80)
    const accessTtlMs = accessTokenTtlSeconds() * 1000
    let issued: { token: string; record: { id?: string; expiresAt: string | null } }
    try {
      issued = await this.options.issueToken({
        label,
        scopes: consumed.code.scopes,
        expiresAt: new Date(this.now() + accessTtlMs).toISOString(),
        ...(dpop ? { dpopJkt: dpop.jkt } : {}),
      })
    } catch (error) {
      if (dpop) await this.auditDpopEvent('rejected', 'issuance_failed', dpop.jkt)
      throw error
    }
    if (dpop) await this.auditDpopEvent('ok', 'issued', dpop.jkt)
    const codeAccessId = issued.record.id
    if (codeAccessId) {
      const ownerExpiresAt = this.now() + accessTtlMs
      await this.withState((state) => {
        state.accessTokenOwners[codeAccessId] = { clientId: client.client_id, expiresAt: ownerExpiresAt }
      })
    }
    let refreshToken: string | null = null
    if (refreshEnabled()) {
      const rawRefresh = `rt_${randomBytes(32).toString('base64url')}`
      const refreshHash = sha256(rawRefresh)
      const refreshTtlMs = refreshTokenTtlSeconds() * 1000
      await this.withState((state, now) => {
        state.refreshTokens[refreshHash] = {
          familyId: `fam_${randomBytes(12).toString('hex')}`,
          clientId: consumed.code.clientId,
          resource: consumed.code.resource,
          scopes: consumed.code.scopes,
          operator: consumed.code.operator,
          accessTokenId: issued.record.id ?? null,
          createdAt: now,
          expiresAt: now + refreshTtlMs,
          usedAt: null,
          revokedAt: null,
          ...(dpop ? { dpopJkt: dpop.jkt } : {}),
        }
      })
      refreshToken = rawRefresh
    }
    const expiresIn = issued.record.expiresAt
      ? Math.max(0, Math.floor((Date.parse(issued.record.expiresAt) - this.now()) / 1000))
      : Math.round(accessTtlMs / 1000)
    return {
      status: 200,
      headers: noStore,
      json: {
        access_token: issued.token,
        token_type: dpop ? 'DPoP' : 'Bearer',
        scope: consumed.code.scopes.join(' '),
        expires_in: expiresIn,
        ...(refreshToken ? { refresh_token: refreshToken } : {}),
      },
    }
  }

  private verifyClientAssertion(
    assertion: string,
    client: OAuthClient,
    expectedIssuer: string,
  ): { ok: true; jti: string; exp: number } | { ok: false; reason: string } {
    if (!assertion || assertion.length > MAX_CLIENT_ASSERTION_LENGTH) return { ok: false, reason: 'malformed' }
    const parts = assertion.split('.')
    if (parts.length !== 3) return { ok: false, reason: 'malformed' }
    const [headerPart, payloadPart, signaturePart] = parts as [string, string, string]
    const header = decodeJwtJson(headerPart)
    const payload = decodeJwtJson(payloadPart)
    if (!header || !payload) return { ok: false, reason: 'malformed' }
    const alg = typeof header.alg === 'string' ? header.alg : ''
    if (alg !== 'ES256' && alg !== 'RS256') return { ok: false, reason: 'unsupported_alg' }
    if (header.kid !== undefined && (typeof header.kid !== 'string' || header.kid.length > 256)) {
      return { ok: false, reason: 'malformed' }
    }
    const headerKid = typeof header.kid === 'string' ? header.kid : ''
    if (payload.iss !== client.client_id || payload.sub !== client.client_id) return { ok: false, reason: 'invalid_claims' }
    const jti = typeof payload.jti === 'string' ? payload.jti : ''
    if (!jti || jti.length > 512) return { ok: false, reason: 'invalid_claims' }
    const exp = typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp : NaN
    if (!Number.isFinite(exp)) return { ok: false, reason: 'invalid_claims' }
    const nowSec = Math.floor(this.now() / 1000)
    if (nowSec >= exp) return { ok: false, reason: 'expired' }
    if (payload.nbf !== undefined) {
      if (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf) || payload.nbf > nowSec + 60) {
        return { ok: false, reason: 'not_yet_valid' }
      }
    }
    if (payload.iat !== undefined) {
      if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) || payload.iat > nowSec + 60) {
        return { ok: false, reason: 'not_yet_valid' }
      }
    }
    const audValues =
      typeof payload.aud === 'string'
        ? [payload.aud]
        : Array.isArray(payload.aud) && payload.aud.every((item) => typeof item === 'string')
          ? (payload.aud as string[])
          : []
    if (!expectedIssuer || !audValues.includes(expectedIssuer)) return { ok: false, reason: 'invalid_audience' }
    const signature = decodeJwtBytes(signaturePart)
    if (!signature) return { ok: false, reason: 'malformed' }
    if (alg === 'ES256' && signature.length !== 64) return { ok: false, reason: 'invalid_signature' }
    const keys = client.jwks?.keys ?? []
    const candidates = keys.filter((key) => {
      if (key.kty !== 'RSA' && key.kty !== 'EC') return false
      if (key.use !== undefined && key.use !== 'sig') return false
      if (key.alg !== undefined && key.alg !== alg) return false
      if (headerKid && key.kid !== headerKid) return false
      if (alg === 'RS256') return key.kty === 'RSA'
      return key.kty === 'EC' && key.crv === 'P-256'
    })
    if (candidates.length === 0) return { ok: false, reason: 'invalid_signature' }
    const data = Buffer.from(`${headerPart}.${payloadPart}`, 'utf8')
    let verified = false
    for (const key of candidates) {
      try {
        const publicKey = createPublicKey({ key: key as unknown as CryptoJsonWebKey, format: 'jwk' })
        const ok =
          alg === 'RS256'
            ? verifySignature('RSA-SHA256', data, publicKey, signature)
            : verifySignature('sha256', data, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature)
        if (ok) {
          verified = true
          break
        }
      } catch {
        // Try the next matching key; an invalid JWK must not abort the check.
      }
    }
    if (!verified) return { ok: false, reason: 'invalid_signature' }
    return { ok: true, jti, exp }
  }

  private async authenticateClientCredentials(
    input: { body: Record<string, unknown>; authorizationHeader?: string | null },
    issuer: string,
  ): Promise<
    | { ok: true; client: OAuthClient; method: OAuthClientAuthMethod; jti?: string; exp?: number }
    | { ok: false; reason: string; clientIdForAudit?: string; method?: OAuthClientAuthMethod }
  > {
    const body = input.body
    const authHeader = typeof input.authorizationHeader === 'string' ? input.authorizationHeader.trim() : ''
    const bodyClientSecret = typeof body.client_secret === 'string' ? body.client_secret : ''
    let method: OAuthClientAuthMethod | null = null
    let clientId = ''
    let presentedSecret = ''
    let assertion = ''
    if (authHeader) {
      const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(authHeader)
      if (!match) return { ok: false, reason: 'unsupported_auth_method' }
      if (bodyClientSecret) return { ok: false, reason: 'multiple_auth_methods' }
      let decoded = ''
      try {
        decoded = Buffer.from(match[1]!, 'base64').toString('utf8')
      } catch {
        return { ok: false, reason: 'malformed_basic' }
      }
      const sep = decoded.indexOf(':')
      if (sep <= 0) return { ok: false, reason: 'malformed_basic' }
      clientId = decodeFormPart(decoded.slice(0, sep))
      presentedSecret = decodeFormPart(decoded.slice(sep + 1))
      if (!clientId || !presentedSecret) {
        return { ok: false, reason: 'malformed_basic', clientIdForAudit: clientId || undefined, method: 'client_secret_basic' }
      }
      if (typeof body.client_id === 'string' && body.client_id && body.client_id !== clientId) {
        return { ok: false, reason: 'client_id_mismatch', clientIdForAudit: clientId, method: 'client_secret_basic' }
      }
      method = 'client_secret_basic'
    } else if (bodyClientSecret) {
      clientId = typeof body.client_id === 'string' ? body.client_id : ''
      if (!clientId) return { ok: false, reason: 'missing_client_id', method: 'client_secret_post' }
      presentedSecret = bodyClientSecret
      method = 'client_secret_post'
    } else if (body.client_assertion !== undefined || body.client_assertion_type !== undefined) {
      const rawAssertion = typeof body.client_assertion === 'string' ? body.client_assertion : ''
      if (body.client_assertion_type !== CLIENT_ASSERTION_TYPE || !rawAssertion) {
        return { ok: false, reason: 'invalid_assertion_type', method: 'private_key_jwt' }
      }
      assertion = rawAssertion
      const payload = decodeJwtJson(assertion.split('.')[1] ?? '')
      const bodyClientId = typeof body.client_id === 'string' ? body.client_id : ''
      const sub = payload && typeof payload.sub === 'string' ? payload.sub : ''
      clientId = bodyClientId || sub
      if (!clientId) return { ok: false, reason: 'missing_client_id', method: 'private_key_jwt' }
      if (bodyClientId && sub && bodyClientId !== sub) {
        return { ok: false, reason: 'client_id_mismatch', clientIdForAudit: bodyClientId, method: 'private_key_jwt' }
      }
      method = 'private_key_jwt'
    } else {
      return { ok: false, reason: 'missing_client_auth' }
    }
    const client = await this.findClient(clientId)
    if (!client || client.token_endpoint_auth_method === 'none') {
      return { ok: false, reason: 'invalid_client', clientIdForAudit: clientId, method }
    }
    if (client.enabled === false) {
      return { ok: false, reason: 'client_disabled', clientIdForAudit: clientId, method }
    }
    if (method === 'private_key_jwt') {
      if (client.token_endpoint_auth_method !== 'private_key_jwt' || !client.jwks) {
        return { ok: false, reason: 'auth_method_mismatch', clientIdForAudit: clientId, method }
      }
      const verified = this.verifyClientAssertion(assertion, client, issuer)
      if (!verified.ok) return { ok: false, reason: verified.reason, clientIdForAudit: clientId, method }
      const now = this.now()
      const replayKey = sha256(`${client.client_id}\n${verified.jti}`)
      const replayUntil = Math.max(now + 1_000, Math.min(verified.exp * 1000 + 60_000, now + 24 * 3600_000))
      const accepted = await this.withState((state, stateNow) => {
        const existing = state.clientAssertionReplay[replayKey]
        if (existing !== undefined && existing > stateNow) return false
        state.clientAssertionReplay[replayKey] = Math.max(stateNow, replayUntil)
        return true
      })
      if (!accepted) return { ok: false, reason: 'replay', clientIdForAudit: clientId, method }
      return { ok: true, client, method, jti: verified.jti, exp: verified.exp }
    }
    if (!client.client_secret_hash) return { ok: false, reason: 'auth_method_mismatch', clientIdForAudit: clientId, method }
    if (!safeEqual(sha256(presentedSecret), client.client_secret_hash)) {
      return { ok: false, reason: 'invalid_secret', clientIdForAudit: clientId, method }
    }
    return { ok: true, client, method }
  }

  private async exchangeClientCredentials(
    input: { body: Record<string, unknown>; baseUrl?: string; authorizationHeader?: string | null; dpopHeader?: string | null },
    invalid: (error: string, description: string, status?: number) => OAuthResult,
    noStore: Record<string, string>,
  ): Promise<OAuthResult> {
    const audit = async (
      result: 'ok' | 'rejected',
      reason: string,
      clientId: string | undefined,
      method: string | undefined,
      scopes?: Scope[],
    ): Promise<void> => {
      try {
        await this.options.auditClientCredentials?.({
          result,
          reason,
          ...(clientId ? { clientIdHash: sha256(clientId).slice(0, 16) } : {}),
          ...(method ? { method } : {}),
          ...(scopes ? { scopes } : {}),
        })
      } catch {
        // Auditing must never change the OAuth response.
      }
    }
    const issuer = stripTrailingSlash(input.baseUrl ?? '')
    if (!issuer) {
      await audit('rejected', 'issuer_missing', undefined, undefined)
      return invalid('invalid_request', 'The token request is invalid.')
    }
    const auth = await this.authenticateClientCredentials(input, issuer)
    if (!auth.ok) {
      await audit('rejected', auth.reason, auth.clientIdForAudit, auth.method)
      return {
        status: 401,
        headers: noStore,
        json: { error: 'invalid_client', error_description: 'The client authentication failed.' },
      }
    }
    const { client, method } = auth
    const expectedResource = `${issuer}/mcp`
    const fail = async (error: string, reason: string, description: string, scopes?: Scope[]): Promise<OAuthResult> => {
      await audit('rejected', reason, client.client_id, method, scopes ?? client.scopes)
      return invalid(error, description)
    }
    if (client.resource !== undefined && client.resource !== expectedResource) {
      return fail('invalid_target', 'resource_mismatch', `The resource must be ${expectedResource}.`)
    }
    if (input.body.resource !== undefined) {
      if (typeof input.body.resource !== 'string' || input.body.resource.trim() !== expectedResource) {
        return fail('invalid_target', 'resource_mismatch', `The resource must be ${expectedResource}.`)
      }
    }
    const allowed = client.scopes && client.scopes.length > 0 ? client.scopes : (['mcp:call'] as Scope[])
    let granted = this.orderedScopes(allowed)
    if (input.body.scope !== undefined) {
      if (typeof input.body.scope !== 'string' || !input.body.scope.trim()) {
        return fail('invalid_scope', 'invalid_scope', 'The requested scope is not allowed for this client.')
      }
      const requested = input.body.scope.trim().split(/\s+/).filter(Boolean)
      if (requested.length === 0 || requested.some((scope) => !isMcpScope(scope) || !allowed.includes(scope as Scope))) {
        return fail('invalid_scope', 'invalid_scope', 'The requested scope is not allowed for this client.')
      }
      granted = this.orderedScopes(requested)
    }
    const dpopCheck = await this.checkTokenDpop(input)
    if (!dpopCheck.ok) {
      return fail('invalid_dpop_proof', dpopCheck.reason, dpopCheck.description, granted)
    }
    const dpop = dpopCheck.dpop
    if (dpop) {
      const accepted = await this.withState((state, stateNow) => this.claimDpopReplayInState(state, dpop, stateNow))
      if (!accepted) {
        await this.auditDpopEvent('rejected', 'replay', dpop.jkt)
        return fail('invalid_dpop_proof', 'dpop_replay', 'The DPoP proof is invalid, expired or already used.', granted)
      }
    }
    const now = this.now()
    const ttlMs = accessTokenTtlSeconds() * 1000
    let issued: { token: string; record: { id?: string; expiresAt: string | null } }
    try {
      issued = await this.options.issueToken({
        label: `client_credentials:${client.client_id}`.slice(0, 80),
        scopes: granted,
        expiresAt: new Date(now + ttlMs).toISOString(),
        ...(dpop ? { dpopJkt: dpop.jkt } : {}),
      })
    } catch {
      if (dpop) await this.auditDpopEvent('rejected', 'issuance_failed', dpop.jkt)
      await audit('rejected', 'issuance_failed', client.client_id, method, granted)
      return invalid('server_error', 'The token could not be issued.', 500)
    }
    if (dpop) await this.auditDpopEvent('ok', 'issued', dpop.jkt)
    const ccAccessId = issued.record.id
    if (ccAccessId) {
      const ownerExpiresAt = now + ttlMs
      await this.withState((state) => {
        state.accessTokenOwners[ccAccessId] = { clientId: client.client_id, expiresAt: ownerExpiresAt }
      })
    }
    const expiresIn = issued.record.expiresAt
      ? Math.max(0, Math.floor((Date.parse(issued.record.expiresAt) - this.now()) / 1000))
      : Math.round(ttlMs / 1000)
    await audit('ok', 'issued', client.client_id, method, granted)
    return {
      status: 200,
      headers: noStore,
      json: {
        access_token: issued.token,
        token_type: dpop ? 'DPoP' : 'Bearer',
        scope: granted.join(' '),
        expires_in: expiresIn,
      },
    }
  }

  private async exchangeRefreshToken(
    input: { body: Record<string, unknown>; baseUrl?: string; authorizationHeader?: string | null; dpopHeader?: string | null },
    invalid: (error: string, description: string, status?: number) => OAuthResult,
    noStore: Record<string, string>,
  ): Promise<OAuthResult> {
    const refreshText = typeof input.body.refresh_token === 'string' ? input.body.refresh_token : ''
    const clientId = typeof input.body.client_id === 'string' ? input.body.client_id : ''
    if (!refreshText || !clientId) {
      return invalid('invalid_request', 'The request must include refresh_token and client_id.')
    }
    const client = await this.findClient(clientId)
    if (!client) {
      return invalid('invalid_grant', 'The refresh token is invalid, expired or revoked.')
    }
    if (client.token_endpoint_auth_method === 'private_key_jwt') {
      const issuer = stripTrailingSlash(input.baseUrl ?? '')
      if (!issuer) return invalid('invalid_request', 'The token request is invalid.')
      const auth = await this.authenticateClientCredentials({ body: input.body, authorizationHeader: input.authorizationHeader }, issuer)
      if (!auth.ok || auth.client.client_id !== clientId) {
        return invalid('invalid_client', 'The client authentication failed.', 401)
      }
    }
    // R228/T13 (RFC 8707): when the resource parameter is present it must be a
    // non-empty string; it is compared with the refresh record's bound resource
    // below. Missing parameters keep using the recorded resource.
    let resourceRaw: string | null = null
    if (input.body.resource !== undefined) {
      if (typeof input.body.resource !== 'string' || input.body.resource.trim() === '') {
        return invalid('invalid_target', 'The resource parameter is invalid.')
      }
      resourceRaw = input.body.resource.trim()
    }
    const scopeRaw = typeof input.body.scope === 'string' && input.body.scope.trim() !== ''
      ? input.body.scope.trim()
      : null
    const refreshHash = sha256(refreshText)
    const preState = await this.readState()
    const dpopCheck = await this.checkTokenDpop(input, Boolean(preState.refreshTokens[refreshHash]?.dpopJkt))
    if (!dpopCheck.ok) return invalid('invalid_dpop_proof', dpopCheck.description)
    const dpop = dpopCheck.dpop
    const newRefresh = `rt_${randomBytes(32).toString('base64url')}`
    const newHash = sha256(newRefresh)
    const accessTtlMs = accessTokenTtlSeconds() * 1000
    const refreshTtlMs = refreshTokenTtlSeconds() * 1000
    type RefreshOutcome =
      | { ok: false; error: string; description: string; revokeIds?: string[]; dpopReason?: string }
      | { ok: true; issued: { token: string; record: { id?: string; expiresAt: string | null } }; scopes: Scope[] }
    const outcome = await this.withState(async (state, now): Promise<RefreshOutcome> => {
      const record = state.refreshTokens[refreshHash]
      if (!record || record.expiresAt <= now || record.revokedAt) {
        return { ok: false, error: 'invalid_grant', description: 'The refresh token is invalid, expired or revoked.' }
      }
      if (record.usedAt !== null) {
        const revokeIds = this.revokeFamilyInState(state, record.familyId, now)
        return {
          ok: false,
          error: 'invalid_grant',
          description: 'The refresh token is invalid, expired or revoked.',
          revokeIds,
        }
      }
      if (record.clientId !== clientId) {
        return { ok: false, error: 'invalid_grant', description: 'The refresh token is invalid, expired or revoked.' }
      }
      if (resourceRaw !== null && resourceRaw !== record.resource) {
        return { ok: false, error: 'invalid_target', description: `The resource must be ${record.resource}.` }
      }
      let granted = record.scopes
      if (scopeRaw !== null) {
        const requested = scopeRaw.split(/\s+/).filter(Boolean)
        if (requested.length === 0 || requested.some((scope) => !isMcpScope(scope) || !record.scopes.includes(scope))) {
          return {
            ok: false,
            error: 'invalid_scope',
            description: 'The requested scope is not allowed for this refresh token.',
          }
        }
        granted = this.orderedScopes(requested)
      }
      if (record.dpopJkt) {
        if (!dpop) {
          return {
            ok: false,
            error: 'invalid_dpop_proof',
            description: 'A DPoP proof is required for this token request.',
            dpopReason: 'missing_proof',
          }
        }
        if (dpop.jkt !== record.dpopJkt) {
          return {
            ok: false,
            error: 'invalid_dpop_proof',
            description: 'The DPoP proof is invalid, expired or already used.',
            dpopReason: 'jkt_mismatch',
          }
        }
      }
      if (dpop && !this.claimDpopReplayInState(state, dpop, now)) {
        return {
          ok: false,
          error: 'invalid_dpop_proof',
          description: 'The DPoP proof is invalid, expired or already used.',
          dpopReason: 'replay',
        }
      }
      const boundJkt = record.dpopJkt ?? dpop?.jkt ?? null
      const nextRecord: RefreshTokenRecord = {
        ...record,
        accessTokenId: null,
        createdAt: now,
        expiresAt: now + refreshTtlMs,
        usedAt: null,
        revokedAt: null,
        ...(boundJkt ? { dpopJkt: boundJkt } : {}),
      }
      record.usedAt = now
      state.refreshTokens[newHash] = nextRecord
      let issued: { token: string; record: { id?: string; expiresAt: string | null } }
      try {
        issued = await this.options.issueToken({
          label: `oauth:${client.client_name}`.slice(0, 80),
          scopes: granted,
          expiresAt: new Date(now + accessTtlMs).toISOString(),
          ...(dpop ? { dpopJkt: dpop.jkt } : {}),
        })
      } catch (error) {
        delete state.refreshTokens[newHash]
        record.usedAt = null
        if (dpop) await this.auditDpopEvent('rejected', 'issuance_failed', dpop.jkt)
        throw error
      }
      nextRecord.accessTokenId = issued.record.id ?? null
      if (issued.record.id) {
        state.accessTokenOwners[issued.record.id] = { clientId: record.clientId, expiresAt: now + accessTtlMs }
      }
      return { ok: true, issued, scopes: granted }
    })
    if (!outcome.ok) {
      if (outcome.dpopReason) {
        await this.auditDpopEvent('rejected', outcome.dpopReason, dpop?.jkt)
      }
      if (outcome.revokeIds?.length) await this.revokeTokenIds(outcome.revokeIds)
      return invalid(outcome.error, outcome.description)
    }
    if (dpop) await this.auditDpopEvent('ok', 'issued', dpop.jkt)
    const expiresIn = outcome.issued.record.expiresAt
      ? Math.max(0, Math.floor((Date.parse(outcome.issued.record.expiresAt) - this.now()) / 1000))
      : Math.round(accessTtlMs / 1000)
    return {
      status: 200,
      headers: noStore,
      json: {
        access_token: outcome.issued.token,
        token_type: dpop ? 'DPoP' : 'Bearer',
        refresh_token: newRefresh,
        scope: outcome.scopes.join(' '),
        expires_in: expiresIn,
      },
    }
  }

  private revokeFamilyInState(state: OAuthState, familyId: string, now: number): string[] {
    const ids = new Set<string>()
    for (const record of Object.values(state.refreshTokens)) {
      if (record.familyId !== familyId) continue
      if (!record.revokedAt) record.revokedAt = now
      if (record.accessTokenId) ids.add(record.accessTokenId)
    }
    return [...ids]
  }

  private async revokeTokenIds(ids: string[]): Promise<void> {
    if (!this.options.revokeToken) return
    for (const id of new Set(ids)) {
      try {
        await this.options.revokeToken(id)
      } catch {
        // Revocation stays best effort; the record is already unusable.
      }
    }
  }

  /** Revoke every refresh family linked to an access token (console revoke or logout). */
  async revokeByAccessTokenId(accessTokenId: string): Promise<void> {
    if (!accessTokenId) return
    const now = this.now()
    const revokeIds = await this.withState((state) => {
      const families = new Set<string>()
      for (const record of Object.values(state.refreshTokens)) {
        if (record.accessTokenId === accessTokenId) families.add(record.familyId)
      }
      const ids: string[] = []
      for (const familyId of families) ids.push(...this.revokeFamilyInState(state, familyId, now))
      delete state.accessTokenOwners[accessTokenId]
      return ids
    })
    await this.revokeTokenIds(revokeIds)
  }

  /**
   * RFC 7009 revocation: unknown tokens always return 200 and no token leaks in errors.
   * R176 (L6): confidential clients authenticate like at /token; the public `none`
   * method still uses only `client_id`. An access token is revoked only for the
   * client that owns it (refresh family binding or the issuance owner record).
   */
  async revokeTokenRequest(input: {
    body: Record<string, unknown>
    clientKey: string
    authorizationHeader?: string | null
    baseUrl?: string
  }): Promise<OAuthResult> {
    const rate = await this.allow('revoke', input.clientKey)
    if (!rate.allowed) return this.rateLimited(rate.retryAfterSec)
    const noStore = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }
    const token = typeof input.body.token === 'string' ? input.body.token : ''
    const clientId = typeof input.body.client_id === 'string' ? input.body.client_id : ''
    if (!token || !clientId) {
      return {
        status: 400,
        headers: noStore,
        json: { error: 'invalid_request', error_description: 'The request must include client_id and token.' },
      }
    }
    const client = await this.findClient(clientId)
    if (!client) return { status: 200, headers: noStore, json: {} }
    if (client.token_endpoint_auth_method !== 'none') {
      const issuer = stripTrailingSlash(input.baseUrl ?? '')
      if (client.token_endpoint_auth_method === 'private_key_jwt' && !issuer) {
        return {
          status: 401,
          headers: noStore,
          json: { error: 'invalid_client', error_description: 'The client authentication failed.' },
        }
      }
      const auth = await this.authenticateClientCredentials(
        { body: input.body, authorizationHeader: input.authorizationHeader },
        issuer,
      )
      if (!auth.ok || auth.client.client_id !== clientId) {
        return {
          status: 401,
          headers: noStore,
          json: { error: 'invalid_client', error_description: 'The client authentication failed.' },
        }
      }
    }
    const refreshHash = sha256(token)
    type RevokeOutcome = { handled: boolean; revokeIds: string[] }
    const outcome = await this.withState((state, now): RevokeOutcome => {
      const record = state.refreshTokens[refreshHash]
      if (!record) return { handled: false, revokeIds: [] }
      if (record.clientId !== clientId) return { handled: true, revokeIds: [] }
      const ids = this.revokeFamilyInState(state, record.familyId, now)
      for (const id of ids) delete state.accessTokenOwners[id]
      return { handled: true, revokeIds: ids }
    })
    if (outcome.handled) {
      if (outcome.revokeIds.length) await this.revokeTokenIds(outcome.revokeIds)
      return { status: 200, headers: noStore, json: {} }
    }
    const access = await this.options.verifyAccessToken?.(token).catch(() => null)
    if (access?.id) {
      const now = this.now()
      const accessOutcome = await this.withState((state): { allowed: boolean; revokeIds: string[] } => {
        const linked = Object.values(state.refreshTokens).filter((record) => record.accessTokenId === access.id)
        if (linked.length > 0) {
          if (linked.some((record) => record.clientId !== clientId)) {
            return { allowed: false, revokeIds: [] }
          }
          const families = new Set(linked.map((record) => record.familyId))
          const ids: string[] = []
          for (const familyId of families) ids.push(...this.revokeFamilyInState(state, familyId, now))
          delete state.accessTokenOwners[access.id]
          for (const id of ids) delete state.accessTokenOwners[id]
          return { allowed: true, revokeIds: ids }
        }
        const owner = state.accessTokenOwners[access.id]
        if (!owner || owner.expiresAt <= now || owner.clientId !== clientId) {
          return { allowed: false, revokeIds: [] }
        }
        delete state.accessTokenOwners[access.id]
        return { allowed: true, revokeIds: [] }
      })
      if (accessOutcome.allowed) {
        if (accessOutcome.revokeIds.length) await this.revokeTokenIds(accessOutcome.revokeIds)
        await this.revokeTokenIds([access.id])
      }
    }
    return { status: 200, headers: noStore, json: {} }
  }

  private async exchangeIdjagToken(
    input: { body: Record<string, unknown>; baseUrl?: string; dpopHeader?: string | null },
    grantType: string,
    invalid: (error: string, description: string, status?: number) => OAuthResult,
    noStore: Record<string, string>,
  ): Promise<OAuthResult> {
    const body = input.body
    const info: IdjagAuditInfo = {}
    let mappedScopes: Scope[] = []
    let clientIdForAudit: string | undefined
    const audit = async (event: IdjagAuditEvent): Promise<void> => {
      try {
        const { jti, ...rest } = event
        await this.options.audit?.({
          ...rest,
          ...(event.iss ? { iss: event.iss.slice(0, 256) } : {}),
          ...(event.sub ? { sub: event.sub.slice(0, 256) } : {}),
          ...(jti ? { jti: sha256(jti).slice(0, 16) } : {}),
          ...(event.scopes ? { scopes: [...event.scopes] } : {}),
        })
      } catch {
        // Auditing must never change the OAuth response.
      }
    }
    const reject = async (
      error: 'invalid_grant' | 'invalid_request' | 'invalid_client',
      reason: string,
      description: string,
    ): Promise<OAuthResult> => {
      await audit({ result: 'rejected', reason, ...info, scopes: info.scopes ?? mappedScopes, ...(clientIdForAudit ? { clientId: clientIdForAudit } : {}) })
      return invalid(error, description)
    }
    const dpopCheck = await this.checkTokenDpop(input)
    if (!dpopCheck.ok) return invalid('invalid_dpop_proof', dpopCheck.description)
    const dpop = dpopCheck.dpop

    const isTokenExchange = grantType === IDJAG_GRANT_TYPE
    if (isTokenExchange) {
      if (body.subject_token_type !== IDJAG_TOKEN_TYPE) {
        return reject('invalid_request', 'invalid_request', 'The token exchange request is invalid.')
      }
      if (body.requested_token_type !== undefined && body.requested_token_type !== IDJAG_ACCESS_TOKEN_TYPE) {
        return reject('invalid_request', 'invalid_request', 'The token exchange request is invalid.')
      }
    }
    const rawToken = isTokenExchange
      ? typeof body.subject_token === 'string'
        ? body.subject_token
        : ''
      : typeof body.assertion === 'string'
        ? body.assertion
        : ''
    if (!rawToken) return reject('invalid_request', 'invalid_request', 'The token exchange request is invalid.')

    const clientId = typeof body.client_id === 'string' ? body.client_id : ''
    const client = clientId ? await this.findClient(clientId) : null
    if (!client) {
      return reject('invalid_client', 'invalid_client', 'The client_id is unknown or its metadata is not valid.')
    }
    clientIdForAudit = clientId

    const base = stripTrailingSlash(input.baseUrl ?? '')
    const expectedAudience = idjagAudience(base)
    if (!expectedAudience) return reject('invalid_grant', 'audience_not_configured', 'The ID-JAG assertion is invalid, expired or not trusted.')
    const expectedResource = base ? `${base}/mcp` : ''
    if (body.resource !== undefined) {
      if (typeof body.resource !== 'string' || (expectedResource && body.resource !== expectedResource)) {
        return reject('invalid_request', 'invalid_request', 'The token exchange request is invalid.')
      }
    }
    const requestedScopes = parseRequestedIdjagScopes(body.scope)
    if (requestedScopes === 'invalid') {
      return reject('invalid_request', 'invalid_request', 'The token exchange request is invalid.')
    }

    let validated
    try {
      validated = await this.idjagVerifier.validate(rawToken, { audience: expectedAudience })
    } catch (error) {
      if (error instanceof IdjagError && error.info) Object.assign(info, error.info)
      return reject('invalid_grant', error instanceof IdjagError ? error.reason : 'invalid_assertion', 'The ID-JAG assertion is invalid, expired or not trusted.')
    }
    Object.assign(info, {
      iss: validated.iss,
      sub: validated.sub,
      jti: validated.jti,
      scopes: validated.scopes,
    })
    mappedScopes = validated.scopes
    if (validated.clientId !== undefined && validated.clientId !== clientId) {
      return reject('invalid_grant', 'client_mismatch', 'The ID-JAG assertion is invalid, expired or not trusted.')
    }
    if (validated.resource !== undefined && validated.resource !== expectedResource) {
      return reject('invalid_grant', 'resource_mismatch', 'The ID-JAG assertion is invalid, expired or not trusted.')
    }

    const granted = narrowIdjagScopes(validated.scopes, requestedScopes)
    if (!granted) {
      return reject('invalid_grant', 'scope_not_granted', 'The requested scope is not allowed by the ID-JAG assertion.')
    }

    const now = this.now()
    const expiresAtMs = Math.min(validated.exp * 1000, now + idjagTokenTtlSeconds() * 1000)
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= now) {
      return reject('invalid_grant', 'expired', 'The ID-JAG assertion is invalid, expired or not trusted.')
    }
    const replayKey = sha256(`${validated.iss}\n${validated.jti}`)
    const replayUntil = validated.exp * 1000 + idjagClockSkewSeconds() * 1000 + 1_000
    const dpopReplayKey = dpop ? sha256(`${dpop.jkt}\n${dpop.jti}`) : ''
    const dpopReplayUntil = this.now() + dpopJtiTtlSeconds() * 1000
    const acceptance = await this.withState((state, stateNow) => {
      const existing = state.idjagReplay[replayKey]
      if (existing !== undefined && existing > stateNow) return 'idjag_replay' as const
      if (dpop) {
        const existingDpop = state.dpopReplay[dpopReplayKey]
        if (existingDpop !== undefined && existingDpop > stateNow) return 'dpop_replay' as const
      }
      state.idjagReplay[replayKey] = Math.max(stateNow, replayUntil)
      if (dpop) state.dpopReplay[dpopReplayKey] = Math.max(stateNow, dpopReplayUntil)
      return 'ok' as const
    })
    if (acceptance === 'dpop_replay') {
      await this.auditDpopEvent('rejected', 'replay', dpop?.jkt)
      return invalid('invalid_dpop_proof', 'The DPoP proof is invalid, expired or already used.')
    }
    if (acceptance !== 'ok') {
      return reject('invalid_grant', 'replay', 'The ID-JAG assertion has already been used.')
    }

    let issued: { token: string; record: { expiresAt: string | null } }
    try {
      issued = await this.options.issueToken({
        label: `idjag:${client.client_name}`.slice(0, 80),
        scopes: granted,
        expiresAt: new Date(expiresAtMs).toISOString(),
        ...(dpop ? { dpopJkt: dpop.jkt } : {}),
      })
    } catch (error) {
      if (dpop) await this.auditDpopEvent('rejected', 'issuance_failed', dpop.jkt)
      await audit({ result: 'rejected', reason: 'issuance_failed', ...info, scopes: granted, ...(clientIdForAudit ? { clientId: clientIdForAudit } : {}) })
      throw error
    }
    const expiresIn = issued.record.expiresAt
      ? Math.max(0, Math.floor((Date.parse(issued.record.expiresAt) - this.now()) / 1000))
      : undefined
    if (dpop) await this.auditDpopEvent('ok', 'issued', dpop.jkt)
    await audit({ result: 'ok', ...info, scopes: granted, ...(clientIdForAudit ? { clientId: clientIdForAudit } : {}) })
    return {
      status: 200,
      headers: noStore,
      json: {
        ...(isTokenExchange ? { issued_token_type: IDJAG_ACCESS_TOKEN_TYPE } : {}),
        access_token: issued.token,
        token_type: dpop ? 'DPoP' : 'Bearer',
        scope: granted.join(' '),
        ...(expiresIn !== undefined ? { expires_in: expiresIn } : {}),
      },
    }
  }
}

export function hashPkceVerifier(verifier: string): string {
  return base64UrlSha256(verifier)
}
