import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { withLock } from '../../agent-env-mcp-server/src/lib/lock.js'
import { MCP_SCOPES, type Scope } from '../../agent-env-mcp-server/src/store/tokens.js'

/**
 * OAuth 2.1 authorization server for the MCP endpoint.
 *
 * Public clients register with RFC 7591 (capped and rate limited), authorize
 * with the authorization code grant and mandatory PKCE S256, approve scopes on
 * an operator consent page, and exchange a short-lived single-use code at
 * /token. Access tokens are ordinary TokenStore records (aenv_...), so the
 * same scope checks, revocation and console token list apply.
 */

export interface OAuthClient {
  client_id: string
  client_name: string
  redirect_uris: string[]
  grant_types: ['authorization_code']
  response_types: ['code']
  token_endpoint_auth_method: 'none'
  client_id_issued_at: number
}

interface ClientsFile {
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

interface RateBucket {
  count: number
  resetAt: number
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

export interface OAuthServiceOptions {
  home: string
  maxClients: number
  verifyOperatorCredential: (credential: string) => Promise<{ label: string; role: string } | null>
  verifySession: (token: string) => Promise<{ label: string; role: string } | null>
  mintSession: () => string
  issueToken: (input: { label: string; scopes: Scope[] }) => Promise<{ token: string; record: { expiresAt: string | null } }>
  now?: () => number
}

const PENDING_TTL_MS = 10 * 60_000
const CODE_TTL_MS = 60_000
const PKCE_PATTERN = /^[A-Za-z0-9_-]{43,128}$/
const STATE_PATTERN = /^[A-Za-z0-9._~-]{1,512}$/
const RATE_WINDOWS = {
  authorize: { limit: 60, windowMs: 5 * 60_000 },
  login: { limit: 20, windowMs: 5 * 60_000 },
  consent: { limit: 60, windowMs: 5 * 60_000 },
  token: { limit: 60, windowMs: 5 * 60_000 },
  register: { limit: 10, windowMs: 15 * 60_000 },
} as const

function nowMs(options: { now?: () => number }): number {
  return options.now ? options.now() : Date.now()
}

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
  if (!value || value.length > 500 || /[\s*]/.test(value)) return null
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

export class OAuthService {
  private readonly clientsFile: string
  private readonly lockDir: string
  private readonly pending = new Map<string, PendingAuthorization>()
  private readonly codes = new Map<string, AuthorizationCode>()
  private readonly buckets = new Map<string, RateBucket>()

  constructor(private readonly options: OAuthServiceOptions) {
    this.clientsFile = join(options.home, 'oauth-clients.json')
    this.lockDir = join(dirname(this.clientsFile), '.locks')
  }

  private now(): number {
    return nowMs(this.options)
  }

  private allow(kind: keyof typeof RATE_WINDOWS, key: string): { allowed: boolean; retryAfterSec: number } {
    const config = RATE_WINDOWS[kind]
    const now = this.now()
    const bucketKey = `${kind}:${key}`
    const current = this.buckets.get(bucketKey)
    if (!current || current.resetAt <= now) {
      this.buckets.set(bucketKey, { count: 1, resetAt: now + config.windowMs })
      if (this.buckets.size > 2_000) {
        for (const [k, v] of this.buckets.entries()) {
          if (v.resetAt <= now) this.buckets.delete(k)
        }
      }
      return { allowed: true, retryAfterSec: 0 }
    }
    current.count += 1
    if (current.count > config.limit) {
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) }
    }
    return { allowed: true, retryAfterSec: 0 }
  }

  private rateLimited(retryAfterSec: number): OAuthResult {
    return {
      status: 429,
      headers: { 'Retry-After': String(retryAfterSec), 'Cache-Control': 'no-store' },
      json: { error: 'rate_limited', error_description: 'Too many OAuth requests. Wait and try again.' },
    }
  }

  private pruneMemory(): void {
    const now = this.now()
    for (const [id, pending] of this.pending.entries()) {
      if (pending.expiresAt <= now) this.pending.delete(id)
    }
    for (const [code, value] of this.codes.entries()) {
      if (value.expiresAt <= now) this.codes.delete(code)
    }
  }

  authorizationServerMetadata(baseUrl: string): Record<string, unknown> {
    const base = stripTrailingSlash(baseUrl)
    return {
      issuer: base,
      authorization_endpoint: `${base}/authorize`,
      token_endpoint: `${base}/token`,
      registration_endpoint: `${base}/oauth/register`,
      scopes_supported: [...MCP_SCOPES],
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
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

  private async loadClients(): Promise<OAuthClient[]> {
    const raw = await readTextFile(this.clientsFile)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as Partial<ClientsFile>
      if (!parsed || !Array.isArray(parsed.clients)) return []
      const clients: OAuthClient[] = []
      for (const item of parsed.clients) {
        if (!item || typeof item !== 'object') continue
        const record = item as unknown as Record<string, unknown>
        if (typeof record.client_id !== 'string' || typeof record.client_name !== 'string') continue
        if (!Array.isArray(record.redirect_uris) || record.redirect_uris.some((uri) => typeof uri !== 'string')) continue
        clients.push({
          client_id: record.client_id,
          client_name: record.client_name,
          redirect_uris: record.redirect_uris as string[],
          grant_types: ['authorization_code'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
          client_id_issued_at: typeof record.client_id_issued_at === 'number' ? record.client_id_issued_at : 0,
        })
      }
      return clients
    } catch {
      return []
    }
  }

  private async saveClients(clients: OAuthClient[]): Promise<void> {
    await ensureDir(dirname(this.clientsFile))
    await writeFileAtomic(this.clientsFile, `${JSON.stringify({ version: 1, clients }, null, 2)}\n`)
  }

  private async findClient(clientId: string): Promise<OAuthClient | null> {
    if (!clientId) return null
    const clients = await this.loadClients()
    return clients.find((client) => client.client_id === clientId) ?? null
  }

  async registerClient(input: unknown, clientKey: string): Promise<OAuthResult> {
    const rate = this.allow('register', clientKey)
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
            error_description: 'Each redirect URI must be an HTTPS URL or an HTTP loopback URL, without wildcards or fragments.',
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
    if (
      body.token_endpoint_auth_method !== undefined &&
      body.token_endpoint_auth_method !== 'none'
    ) {
      return {
        status: 400,
        json: { error: 'invalid_client_metadata', error_description: 'Only public clients with token_endpoint_auth_method none are supported.' },
      }
    }
    const clientName =
      typeof body.client_name === 'string' && body.client_name.trim()
        ? body.client_name.trim().slice(0, 80)
        : 'MCP client'

    await ensureDir(dirname(this.clientsFile))
    return withLock<OAuthResult>(this.lockDir, 'oauth-clients', async (): Promise<OAuthResult> => {
      const clients = await this.loadClients()
      if (clients.length >= this.options.maxClients) {
        return {
          status: 429,
          headers: { 'Retry-After': '3600' },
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
      }
      clients.push(client)
      await this.saveClients(clients)
      return { status: 201, headers: { 'Cache-Control': 'no-store' }, json: client }
    })
  }

  private redirectWith(redirectUri: string, params: Record<string, string>): OAuthResult {
    const target = new URL(redirectUri)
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
    const body = `<h1>Operator sign-in for MCP-AIO</h1>
${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
<p>The client <strong>${escapeHtml(client.client_name)}</strong> asks for access to <code>${escapeHtml(pending.resource)}</code>.</p>
<div class="meta">
<div><strong>Client ID:</strong> ${escapeHtml(client.client_id)}</div>
<div><strong>Redirect URI:</strong> ${escapeHtml(pending.redirectUri)}</div>
<div><strong>Requested scopes:</strong></div>
<ul>${scopes}</ul>
</div>
<form method="post" action="/oauth/login">
<input type="hidden" name="request_id" value="${escapeHtml(pending.id)}">
<label for="passcode">Operator passcode (or an admin token)</label>
<input id="passcode" name="passcode" type="password" autocomplete="current-password" required>
<div><button type="submit" value="login">Sign in</button></div>
</form>`
    return htmlPage('MCP-AIO OAuth sign-in', body)
  }

  private renderConsentPage(pending: PendingAuthorization, client: OAuthClient, session: OAuthSession, error?: string): string {
    const scopes = pending.scopes.map((scope) => `<li><code>${escapeHtml(scope)}</code> — ${escapeHtml(scopeDescription(scope))}</li>`).join('')
    const adminWarning = pending.scopes.includes('admin')
      ? `<div class="warn"><strong>Administrator scope requested.</strong> The client asks for <code>admin</code>, which grants full access to every scope and tool. Approve only if you trust this client.</div>
<label><input type="checkbox" name="confirm_admin" value="yes" required> I understand that <code>admin</code> grants full access.</label>`
      : ''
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
    const rate = this.allow('authorize', input.clientKey)
    if (!rate.allowed) return this.rateLimited(rate.retryAfterSec)
    this.pruneMemory()
    const base = stripTrailingSlash(input.baseUrl)
    const get = (name: string): string | null => {
      const value = input.query[name]
      if (typeof value === 'string') return value
      if (Array.isArray(value) && typeof value[0] === 'string') return value[0]
      return null
    }
    const clientId = get('client_id') ?? ''
    const redirectUri = get('redirect_uri') ?? ''
    const client = await this.findClient(clientId)
    if (!client || !redirectUri || !client.redirect_uris.includes(redirectUri)) {
      return this.errorPage(
        'Invalid OAuth request',
        'The client_id is unknown or the redirect_uri does not exactly match a URI registered for that client.',
        400,
      )
    }
    const state = get('state')
    if (!state || !STATE_PATTERN.test(state)) {
      return this.errorPage('Invalid OAuth request', 'The state parameter is required and must be 1-512 safe characters.', 400)
    }
    const responseType = get('response_type')
    if (responseType !== 'code') {
      return this.redirectWith(redirectUri, { error: 'unsupported_response_type', error_description: 'Only response_type code is supported.', state })
    }
    const codeChallenge = get('code_challenge') ?? ''
    const codeChallengeMethod = get('code_challenge_method') ?? ''
    if (codeChallengeMethod !== 'S256' || !PKCE_PATTERN.test(codeChallenge)) {
      return this.redirectWith(redirectUri, {
        error: 'invalid_request',
        error_description: 'PKCE with code_challenge_method S256 and a valid code_challenge is required.',
        state,
      })
    }
    const scopeRaw = get('scope')
    const requestedScopes = (scopeRaw ?? 'mcp:call').split(/\s+/).filter(Boolean)
    if (requestedScopes.length === 0 || requestedScopes.some((scope) => !isMcpScope(scope))) {
      return this.redirectWith(redirectUri, {
        error: 'invalid_scope',
        error_description: `Supported scopes are: ${SCOPE_LIST.join(' ')}.`,
        state,
      })
    }
    const scopes = this.orderedScopes(requestedScopes)
    const resourceRaw = get('resource')
    if (resourceRaw !== null && resourceRaw !== `${base}/mcp`) {
      return this.redirectWith(redirectUri, {
        error: 'invalid_target',
        error_description: `The resource must be ${base}/mcp.`,
        state,
      })
    }
    const resource = `${base}/mcp`
    const pending: PendingAuthorization = {
      id: `req_${randomBytes(18).toString('base64url')}`,
      clientId: client.client_id,
      redirectUri,
      scopes,
      state,
      resource,
      codeChallenge,
      codeChallengeMethod: 'S256',
      expiresAt: this.now() + PENDING_TTL_MS,
      sessionHash: input.session ? sha256(input.session.token) : null,
    }
    this.pending.set(pending.id, pending)
    if (input.session && pending.sessionHash === sha256(input.session.token)) {
      return {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
        html: this.renderConsentPage(pending, client, input.session),
      }
    }
    pending.sessionHash = null
    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      html: this.renderLoginPage(pending, client),
    }
  }

  async login(input: { body: Record<string, unknown>; clientKey: string; baseUrl?: string }): Promise<OAuthResult> {
    const rate = this.allow('login', input.clientKey)
    if (!rate.allowed) return this.rateLimited(rate.retryAfterSec)
    this.pruneMemory()
    const requestId = typeof input.body.request_id === 'string' ? input.body.request_id : ''
    const pending = this.pending.get(requestId)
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
    const sessionToken = this.options.mintSession()
    const session: OAuthSession = { label: operator.label || 'operator', token: sessionToken }
    pending.sessionHash = sha256(sessionToken)
    const secure = input.baseUrl?.startsWith('https://') ? '; Secure' : ''
    return {
      status: 303,
      headers: {
        'Cache-Control': 'no-store',
        'Set-Cookie': `mcp_aio_oauth_session=${sessionToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=900${secure}`,
      },
      location: `/oauth/consent?id=${encodeURIComponent(pending.id)}`,
    }
  }

  async consentPage(input: { requestId: string; session: OAuthSession | null; clientKey: string }): Promise<OAuthResult> {
    const rate = this.allow('consent', input.clientKey)
    if (!rate.allowed) return this.rateLimited(rate.retryAfterSec)
    this.pruneMemory()
    const pending = this.pending.get(input.requestId)
    if (!pending) return this.errorPage('OAuth request expired', 'Start the connection again from the client.', 410)
    if (!input.session || !pending.sessionHash || !safeEqual(sha256(input.session.token), pending.sessionHash)) {
      return this.errorPage('Operator sign-in required', 'Sign in from the OAuth authorization page to continue.', 401)
    }
    const client = await this.findClient(pending.clientId)
    if (!client) return this.errorPage('Unknown client', 'The registered client no longer exists.', 400)
    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      html: this.renderConsentPage(pending, client, input.session),
    }
  }

  async decideConsent(input: { body: Record<string, unknown>; session: OAuthSession | null; clientKey: string }): Promise<OAuthResult> {
    const rate = this.allow('consent', input.clientKey)
    if (!rate.allowed) return this.rateLimited(rate.retryAfterSec)
    this.pruneMemory()
    const requestId = typeof input.body.request_id === 'string' ? input.body.request_id : ''
    const pending = this.pending.get(requestId)
    if (!pending) return this.errorPage('OAuth request expired', 'Start the connection again from the client.', 400)
    if (!input.session || !pending.sessionHash || !safeEqual(sha256(input.session.token), pending.sessionHash)) {
      return this.errorPage('Operator sign-in required', 'Sign in from the OAuth authorization page to continue.', 401)
    }
    const decision = input.body.decision
    const client = await this.findClient(pending.clientId)
    if (!client) return this.errorPage('Unknown client', 'The registered client no longer exists.', 400)
    if (decision === 'deny') {
      this.pending.delete(requestId)
      return this.redirectWith(pending.redirectUri, { error: 'access_denied', error_description: 'The operator denied this request.', state: pending.state })
    }
    if (decision !== 'approve') {
      return this.errorPage('Invalid decision', 'Choose approve or deny.', 400)
    }
    if (pending.scopes.includes('admin') && input.body.confirm_admin !== 'yes') {
      return {
        status: 400,
        headers: { 'Cache-Control': 'no-store' },
        html: this.renderConsentPage(pending, client, input.session, 'The admin scope needs the explicit confirmation checkbox.'),
      }
    }
    const code = `code_${randomBytes(24).toString('base64url')}`
    this.codes.set(code, {
      clientId: pending.clientId,
      redirectUri: pending.redirectUri,
      scopes: pending.scopes,
      resource: pending.resource,
      codeChallenge: pending.codeChallenge,
      expiresAt: this.now() + CODE_TTL_MS,
      operator: input.session.label,
    })
    this.pending.delete(requestId)
    return this.redirectWith(pending.redirectUri, { code, state: pending.state })
  }

  async exchangeToken(input: { body: Record<string, unknown>; clientKey: string }): Promise<OAuthResult> {
    const rate = this.allow('token', input.clientKey)
    if (!rate.allowed) return this.rateLimited(rate.retryAfterSec)
    this.pruneMemory()
    const noStore = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }
    const invalid = (error: string, description: string, status = 400): OAuthResult => ({
      status,
      headers: noStore,
      json: { error, error_description: description },
    })
    const grantType = typeof input.body.grant_type === 'string' ? input.body.grant_type : ''
    if (grantType !== 'authorization_code') {
      return invalid('unsupported_grant_type', 'Only grant_type authorization_code is supported.')
    }
    const codeText = typeof input.body.code === 'string' ? input.body.code : ''
    const clientId = typeof input.body.client_id === 'string' ? input.body.client_id : ''
    const redirectUri = typeof input.body.redirect_uri === 'string' ? input.body.redirect_uri : ''
    const verifier = typeof input.body.code_verifier === 'string' ? input.body.code_verifier : ''
    const code = this.codes.get(codeText)
    if (!code || code.expiresAt <= this.now()) {
      if (codeText) this.codes.delete(codeText)
      return invalid('invalid_grant', 'The authorization code is invalid, expired or already used.')
    }
    const client = await this.findClient(clientId)
    if (!client || code.clientId !== clientId || !client.redirect_uris.includes(redirectUri) || code.redirectUri !== redirectUri) {
      // A code is bound to its client and exact redirect URI; do not reveal which check failed.
      return invalid('invalid_grant', 'The authorization code is invalid, expired or already used.')
    }
    if (input.body.resource !== undefined && input.body.resource !== code.resource) {
      return invalid('invalid_target', `The resource must be ${code.resource}.`)
    }
    // Consume the code before verifying PKCE so a wrong verifier cannot be retried on the same code.
    this.codes.delete(codeText)
    if (!PKCE_PATTERN.test(verifier) || !safeEqual(base64UrlSha256(verifier), code.codeChallenge)) {
      return invalid('invalid_grant', 'PKCE verification failed.')
    }
    const label = `oauth:${client.client_name}`.slice(0, 80)
    const issued = await this.options.issueToken({ label, scopes: code.scopes })
    const expiresIn = issued.record.expiresAt
      ? Math.max(0, Math.floor((Date.parse(issued.record.expiresAt) - this.now()) / 1000))
      : undefined
    return {
      status: 200,
      headers: noStore,
      json: {
        access_token: issued.token,
        token_type: 'Bearer',
        scope: code.scopes.join(' '),
        ...(expiresIn !== undefined ? { expires_in: expiresIn } : {}),
      },
    }
  }
}

export function hashPkceVerifier(verifier: string): string {
  return base64UrlSha256(verifier)
}
