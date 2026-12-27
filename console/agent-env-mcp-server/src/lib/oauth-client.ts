/**
 * Outbound OAuth 2.1 client for bridged MCP servers (MCP-OAUTH-CLIENT-1, the last open item of
 * phase 5 in `docs/ecc-parity-plan.md`).
 *
 * Every remote MCP server that protects itself with OAuth used to be out of reach: the bridge could
 * carry a static header secret, and that was it. The catalogue said so honestly ("the flow is
 * separate"), but "separate" meant "missing", so a server that only speaks OAuth could not be added
 * at all without hand-copying a short-lived token.
 *
 * This module is the protocol part only, with no store and no tool: discovery (RFC 9728 protected
 * resource metadata, then RFC 8414 authorization server metadata), PKCE (RFC 7636, S256 only),
 * the authorization URL, the code exchange and the refresh. Two rules shape it:
 *   - every outbound request goes through `fetchGuarded`, so a malicious `authorization_server`
 *     entry in discovered metadata cannot redirect the exchange at a private address;
 *   - nothing here invents crypto: verifier and challenge come from `node:crypto`, and the
 *     challenge is the base64url SHA-256 of the verifier, which a test checks against a vector
 *     computed independently.
 */

import { createHash, randomBytes } from 'node:crypto'

import { fetchGuarded } from './ssrf.js'
import type { SsrfOptions } from './ssrf.js'

export type { SsrfOptions }

export interface ProtectedResourceMetadata {
  resource: string
  authorization_servers: string[]
  scopes_supported?: string[]
  bearer_methods_supported?: string[]
}

export interface AuthorizationServerMetadata {
  issuer: string
  authorization_endpoint: string
  token_endpoint: string
  registration_endpoint?: string
  scopes_supported?: string[]
  code_challenge_methods_supported?: string[]
  grant_types_supported?: string[]
}

export interface OAuthTokens {
  accessToken: string
  tokenType: string
  /** Seconds, when the server says so; null when the token does not expire. */
  expiresIn: number | null
  refreshToken: string | null
  scope: string | null
}

export interface OAuthDiscovery {
  resource: string
  authorizationServer: string
  metadata: AuthorizationServerMetadata
  scopesSupported: string[]
}

export class OAuthClientError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'OAUTH_DISCOVERY_FAILED'
      | 'OAUTH_METADATA_INVALID'
      | 'OAUTH_PKCE_UNSUPPORTED'
      | 'OAUTH_TOKEN_REQUEST_FAILED'
      | 'OAUTH_TOKEN_RESPONSE_INVALID',
  ) {
    super(message)
    this.name = 'OAuthClientError'
  }
}

const DISCOVERY_TIMEOUT_MS = 8_000

/**
 * RFC 8414 puts the well-known segment before the path (`/.well-known/x/path`), while plenty of
 * deployed servers only serve it at the origin (`/.well-known/x`). Both are tried, path form first,
 * because a wrong guess here is the difference between "this server speaks OAuth" and a dead end.
 */
function wellKnownCandidates(base: string, suffix: string): string[] {
  const url = new URL(base)
  const path = url.pathname.replace(/\/+$/, '')
  const candidates = [`${url.origin}/.well-known/${suffix}${path}`]
  if (path) candidates.push(`${url.origin}/.well-known/${suffix}`)
  return candidates
}

async function fetchFirstJson<T>(candidates: string[], opts: SsrfOptions): Promise<T | null> {
  for (const candidate of candidates) {
    const found = await fetchJson<T>(candidate, opts)
    if (found) return found
  }
  return null
}

async function fetchJson<T>(url: string, opts: SsrfOptions, init?: { method?: string; body?: string; headers?: Record<string, string> }): Promise<T | null> {
  let result
  try {
    result = await fetchGuarded(
    url,
    {
      method: init?.method ?? 'GET',
      headers: { accept: 'application/json', ...(init?.headers ?? {}) },
      ...(init?.body ? { body: init.body } : {}),
      timeoutMs: DISCOVERY_TIMEOUT_MS,
    },
      opts,
    )
  } catch (error) {
    // An unreachable host or a blocked address reads as "no metadata here"; discovery then reports
    // one clear failure for the server instead of leaking a transport error from the middle.
    if (error instanceof OAuthClientError) throw error
    return null
  }
  if (result.response.status < 200 || result.response.status >= 300) return null
  try {
    return JSON.parse(result.body.toString('utf8')) as T
  } catch {
    return null
  }
}

/**
 * Discovery in the order the MCP authorization spec asks for: the resource publishes where its
 * authorization servers live, then the server publishes its endpoints. A server without the
 * resource document is still usable if it is itself the authorization server, so that fallback is
 * tried before giving up.
 */
export async function discoverOAuth(serverUrl: string, opts: SsrfOptions = {}): Promise<OAuthDiscovery> {
  let resource = serverUrl
  let authorizationServers: string[] = []
  let resourceScopes: string[] = []

  const protectedResource =
    (await fetchFirstJson<ProtectedResourceMetadata>(wellKnownCandidates(serverUrl, 'oauth-protected-resource'), opts)) ??
    (await fetchFirstJson<ProtectedResourceMetadata>(wellKnownCandidates(serverUrl, 'oauth-protected-resource/mcp'), opts))

  if (protectedResource) {
    if (typeof protectedResource.resource === 'string' && protectedResource.resource) resource = protectedResource.resource
    if (Array.isArray(protectedResource.authorization_servers)) {
      authorizationServers = protectedResource.authorization_servers.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
    }
    if (Array.isArray(protectedResource.scopes_supported)) {
      resourceScopes = protectedResource.scopes_supported.filter((entry): entry is string => typeof entry === 'string')
    }
  }

  // Without a resource document, the server is its own authorization server: try its origin first
  // (the usual issuer identifier), then the URL itself, then the OpenID form for good measure.
  const origin = new URL(serverUrl).origin
  const candidates = authorizationServers.length > 0 ? authorizationServers : [...new Set([origin, serverUrl])]
  const problems: string[] = []
  for (const issuer of candidates) {
    const metadata =
      (await fetchFirstJson<AuthorizationServerMetadata>(wellKnownCandidates(issuer, 'oauth-authorization-server'), opts)) ??
      (await fetchJson<AuthorizationServerMetadata>(`${issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`, opts))
    if (!metadata) {
      problems.push(`${issuer}: no authorization server metadata`)
      continue
    }
    if (typeof metadata.authorization_endpoint !== 'string' || typeof metadata.token_endpoint !== 'string') {
      throw new OAuthClientError(
        `authorization server ${issuer} published metadata without authorization_endpoint or token_endpoint`,
        'OAUTH_METADATA_INVALID',
      )
    }
    const methods = Array.isArray(metadata.code_challenge_methods_supported) ? metadata.code_challenge_methods_supported : []
    if (methods.length > 0 && !methods.includes('S256')) {
      // PKCE without S256 is the downgrade the spec forbids; refuse instead of sending `plain`.
      throw new OAuthClientError(
        `authorization server ${issuer} does not offer S256 PKCE (offered: ${methods.join(', ')})`,
        'OAUTH_PKCE_UNSUPPORTED',
      )
    }
    return {
      resource,
      authorizationServer: issuer,
      metadata,
      scopesSupported: resourceScopes.length > 0 ? resourceScopes : (metadata.scopes_supported ?? []),
    }
  }

  throw new OAuthClientError(
    `could not discover OAuth endpoints for ${serverUrl} (${problems.join('; ') || 'no metadata documents'})`,
    'OAUTH_DISCOVERY_FAILED',
  )
}

export interface PkcePair {
  verifier: string
  challenge: string
  method: 'S256'
}

/** RFC 7636 S256. The verifier is 32 random bytes base64url-encoded, the challenge is its SHA-256. */
export function createPkcePair(): PkcePair {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier, 'utf8').digest('base64url')
  return { verifier, challenge, method: 'S256' }
}

export function buildAuthorizationUrl(input: {
  metadata: AuthorizationServerMetadata
  clientId: string
  redirectUri: string
  state: string
  pkce: PkcePair
  scopes?: string[]
  resource?: string
}): string {
  const url = new URL(input.metadata.authorization_endpoint)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', input.clientId)
  url.searchParams.set('redirect_uri', input.redirectUri)
  url.searchParams.set('state', input.state)
  url.searchParams.set('code_challenge', input.pkce.challenge)
  url.searchParams.set('code_challenge_method', input.pkce.method)
  if (input.scopes && input.scopes.length > 0) url.searchParams.set('scope', input.scopes.join(' '))
  // RFC 8707: tells the authorization server which resource the token is for, so a token minted
  // here cannot be replayed against another server that trusts the same authorization server.
  if (input.resource) url.searchParams.set('resource', input.resource)
  return url.toString()
}

async function postTokenRequest(
  tokenEndpoint: string,
  form: Record<string, string>,
  opts: SsrfOptions,
): Promise<OAuthTokens> {
  const body = new URLSearchParams(form).toString()
  const result = await fetchGuarded(
    tokenEndpoint,
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body,
      timeoutMs: DISCOVERY_TIMEOUT_MS,
    },
    opts,
  )
  const text = result.body.toString('utf8')
  if (result.response.status < 200 || result.response.status >= 300) {
    // The error body can name the reason (`invalid_grant`), which is what makes a failed exchange
    // debuggable without logging the code or the verifier.
    let detail = text.slice(0, 300)
    try {
      const parsed = JSON.parse(text) as { error?: string; error_description?: string }
      if (parsed.error) detail = `${parsed.error}${parsed.error_description ? `: ${parsed.error_description}` : ''}`
    } catch {
      // keep the raw prefix
    }
    throw new OAuthClientError(`token endpoint answered ${result.response.status}: ${detail}`, 'OAUTH_TOKEN_REQUEST_FAILED')
  }
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new OAuthClientError('token endpoint did not return JSON', 'OAUTH_TOKEN_RESPONSE_INVALID')
  }
  const accessToken = typeof parsed.access_token === 'string' ? parsed.access_token : ''
  if (!accessToken) throw new OAuthClientError('token response has no access_token', 'OAUTH_TOKEN_RESPONSE_INVALID')
  const expiresInRaw = parsed.expires_in
  const expiresIn =
    typeof expiresInRaw === 'number' && Number.isFinite(expiresInRaw)
      ? Math.max(0, Math.trunc(expiresInRaw))
      : typeof expiresInRaw === 'string' && /^\d+$/.test(expiresInRaw)
        ? Number(expiresInRaw)
        : null
  return {
    accessToken,
    tokenType: typeof parsed.token_type === 'string' && parsed.token_type ? parsed.token_type : 'Bearer',
    expiresIn,
    refreshToken: typeof parsed.refresh_token === 'string' && parsed.refresh_token ? parsed.refresh_token : null,
    scope: typeof parsed.scope === 'string' && parsed.scope ? parsed.scope : null,
  }
}

export async function exchangeAuthorizationCode(
  input: {
    tokenEndpoint: string
    code: string
    codeVerifier: string
    clientId: string
    redirectUri: string
    clientSecret?: string
    resource?: string
  },
  opts: SsrfOptions = {},
): Promise<OAuthTokens> {
  const form: Record<string, string> = {
    grant_type: 'authorization_code',
    code: input.code,
    code_verifier: input.codeVerifier,
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
  }
  if (input.clientSecret) form.client_secret = input.clientSecret
  if (input.resource) form.resource = input.resource
  return postTokenRequest(input.tokenEndpoint, form, opts)
}

export async function refreshAccessToken(
  input: { tokenEndpoint: string; refreshToken: string; clientId: string; clientSecret?: string; scopes?: string[]; resource?: string },
  opts: SsrfOptions = {},
): Promise<OAuthTokens> {
  const form: Record<string, string> = {
    grant_type: 'refresh_token',
    refresh_token: input.refreshToken,
    client_id: input.clientId,
  }
  if (input.clientSecret) form.client_secret = input.clientSecret
  if (input.scopes && input.scopes.length > 0) form.scope = input.scopes.join(' ')
  if (input.resource) form.resource = input.resource
  return postTokenRequest(input.tokenEndpoint, form, opts)
}

/** Seconds until the token expires, or null when the server did not say. */
export function tokenExpiry(expiresIn: number | null, now: number = Date.now()): string | null {
  if (expiresIn === null) return null
  return new Date(now + expiresIn * 1_000).toISOString()
}
