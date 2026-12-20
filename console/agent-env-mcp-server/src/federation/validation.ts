/**
 * R358 / T112: validation for federation upstream admin input (path A step 1).
 *
 * The store accepts only an env-var reference for auth, never a raw secret.
 * URL validation reuses the existing registry-probe SSRF contract; loading a
 * saved record does not run this validation (so startup stays offline).
 */
import { validateOutboundUrl, type SsrfOptions } from '../lib/ssrf.js'

export const UPSTREAM_LIMIT = 10
export const UPSTREAM_TRANSPORT = 'streamable-http' as const
export const UPSTREAM_NAME_PATTERN = /^[a-z][a-z0-9_-]{1,15}$/
export const UPSTREAM_ENV_VAR_PATTERN = /^[A-Z][A-Z0-9_]{2,63}$/
export const UPSTREAM_AUTH_HEADERS = ['Authorization', 'X-API-Key'] as const
export const UPSTREAM_AUTH_PREFIX = 'Bearer '

export type UpstreamAuthHeader = (typeof UPSTREAM_AUTH_HEADERS)[number]

export type UpstreamErrorCode =
  | 'UPSTREAM_INVALID_BODY'
  | 'UPSTREAM_INVALID_NAME'
  | 'UPSTREAM_INVALID_URL'
  | 'UPSTREAM_TRANSPORT_UNSUPPORTED'
  | 'UPSTREAM_INVALID_AUTH'
  | 'UPSTREAM_AUTH_HEADER_NOT_ALLOWED'
  | 'UPSTREAM_INVALID_ENV_VAR'
  | 'UPSTREAM_AUTH_PREFIX_INVALID'
  | 'UPSTREAM_INVALID_ENABLED'
  | 'SECRET_VALUE_NOT_ACCEPTED'
  | 'UPSTREAM_LIMIT_REACHED'
  | 'UPSTREAM_NOT_FOUND'
  | 'UPSTREAM_STORE_ERROR'
  | 'PROBE_IN_PROGRESS'
  | 'UPSTREAM_DISABLED'
  | 'UPSTREAM_CHANGED'

export class UpstreamError extends Error {
  constructor(
    readonly code: UpstreamErrorCode,
    message: string,
    readonly status: number = 400,
  ) {
    super(message)
    this.name = 'UpstreamError'
  }
}

export interface UpstreamAuth {
  header: UpstreamAuthHeader
  envVar: string
  prefix: string
}

export interface ValidatedUpstreamInput {
  name: string
  url: string
  transport: typeof UPSTREAM_TRANSPORT
  auth: UpstreamAuth | null
  enabled: boolean
}

const SECRET_ERROR_MESSAGE =
  'Raw secret values are not accepted. Send only the name of a server environment variable in auth.envVar.'

const SECRET_FIELD_KEYS = new Set([
  'secret',
  'secretvalue',
  'token',
  'accesstoken',
  'refreshtoken',
  'apikey',
  'password',
  'passwd',
  'rawsecret',
  'credential',
  'credentials',
  'value',
  'plaintext',
  'clientsecret',
  'authorization',
  'xapikey',
  'headervalue',
])

function normalizedKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** A string that looks like a raw credential rather than an env-var reference. */
export function looksLikeRawSecret(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  if (/^(?:Bearer|Basic|Token)\s+\S+/i.test(trimmed)) return true
  if (/^(?:sk|pk|rk|ak)[-_][A-Za-z0-9_-]{6,}/i.test(trimmed)) return true
  if (
    /^(?:gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|xox[baprs]-[A-Za-z0-9-]{10,}|aenv_[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{10,}|AKIA[0-9A-Z]{12,})/i.test(
      trimmed,
    )
  ) {
    return true
  }
  return false
}

function hasRawSecretField(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some((entry) => hasRawSecretField(entry, depth + 1))
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const norm = normalizedKey(key)
    if (SECRET_FIELD_KEYS.has(norm) && entry !== undefined) return true
    if (norm === 'auth' && typeof entry === 'string' && entry.trim().length > 0) return true
    if (norm === 'headers' && entry && typeof entry === 'object') return true
    if (hasRawSecretField(entry, depth + 1)) return true
  }
  return false
}

export function assertNoRawSecret(body: unknown): void {
  if (hasRawSecretField(body)) throw new UpstreamError('SECRET_VALUE_NOT_ACCEPTED', SECRET_ERROR_MESSAGE)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validateUpstreamName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new UpstreamError('UPSTREAM_INVALID_NAME', 'name must match ^[a-z][a-z0-9_-]{1,15}$ and must not contain "__".')
  }
  const name = raw.trim()
  if (!UPSTREAM_NAME_PATTERN.test(name) || name.includes('__')) {
    throw new UpstreamError('UPSTREAM_INVALID_NAME', 'name must match ^[a-z][a-z0-9_-]{1,15}$ and must not contain "__".')
  }
  return name
}

/** Validate a URL with the registry-probe SSRF contract; never uses the network on load. */
export async function validateUpstreamUrl(
  rawUrl: unknown,
  options: { resolveHost?: SsrfOptions['resolveHost']; allowLocal?: boolean } = {},
): Promise<string> {
  const invalid = (): UpstreamError =>
    new UpstreamError(
      'UPSTREAM_INVALID_URL',
      'The upstream URL must be HTTPS on port 443 with no query, fragment or userinfo, and the host must pass the SSRF guard.',
    )
  if (typeof rawUrl !== 'string') throw invalid()
  const raw = rawUrl.trim()
  if (!raw || raw !== rawUrl || raw.length > 2048) throw invalid()
  if (raw.includes('?') || raw.includes('#')) throw invalid()
  if (!raw.startsWith('https://') && !(options.allowLocal && raw.startsWith('http://127.0.0.1:'))) throw invalid()
  const afterScheme = raw.slice(raw.indexOf('://') + 3)
  const authority = afterScheme.split(/[/?#]/, 1)[0] ?? ''
  if (authority.includes('@')) throw invalid()
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw invalid()
  }
  if (parsed.protocol === 'https:') {
    if (parsed.port !== '' && parsed.port !== '443') throw invalid()
  } else if (!(options.allowLocal && parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1')) {
    throw invalid()
  }
  if (parsed.username || parsed.password) throw invalid()
  if (parsed.search || parsed.hash) throw invalid()
  try {
    const checked = await validateOutboundUrl(parsed.toString(), {
      registryProbe: true,
      ...(options.allowLocal ? { allowLocal: true } : {}),
      ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
    })
    return checked.url.toString()
  } catch {
    throw invalid()
  }
}

function validateUpstreamAuth(rawAuth: unknown): UpstreamAuth | null {
  if (rawAuth === undefined || rawAuth === null) return null
  if (!isPlainObject(rawAuth)) {
    throw new UpstreamError('UPSTREAM_INVALID_AUTH', 'auth must be an object with header, envVar and optional prefix.')
  }
  for (const key of Object.keys(rawAuth)) {
    if (key !== 'header' && key !== 'envVar' && key !== 'prefix') {
      throw new UpstreamError('UPSTREAM_INVALID_AUTH', 'auth accepts only header, envVar and prefix.')
    }
  }
  const envVarRaw = rawAuth.envVar
  if (typeof envVarRaw !== 'string' || !UPSTREAM_ENV_VAR_PATTERN.test(envVarRaw)) {
    if (typeof envVarRaw === 'string' && looksLikeRawSecret(envVarRaw)) {
      throw new UpstreamError('SECRET_VALUE_NOT_ACCEPTED', SECRET_ERROR_MESSAGE)
    }
    throw new UpstreamError(
      'UPSTREAM_INVALID_ENV_VAR',
      'auth.envVar must be the name of a server environment variable matching ^[A-Z][A-Z0-9_]{2,63}$.',
    )
  }
  const headerRaw = rawAuth.header === undefined ? 'Authorization' : rawAuth.header
  if (typeof headerRaw === 'string' && looksLikeRawSecret(headerRaw)) {
    throw new UpstreamError('SECRET_VALUE_NOT_ACCEPTED', SECRET_ERROR_MESSAGE)
  }
  if (headerRaw !== 'Authorization' && headerRaw !== 'X-API-Key') {
    throw new UpstreamError('UPSTREAM_AUTH_HEADER_NOT_ALLOWED', 'auth.header must be Authorization or X-API-Key.')
  }
  const header: UpstreamAuthHeader = headerRaw
  const prefixRaw = rawAuth.prefix
  if (typeof prefixRaw === 'string' && looksLikeRawSecret(prefixRaw)) {
    throw new UpstreamError('SECRET_VALUE_NOT_ACCEPTED', SECRET_ERROR_MESSAGE)
  }
  if (header === 'X-API-Key') {
    if (prefixRaw !== undefined) {
      throw new UpstreamError('UPSTREAM_AUTH_PREFIX_INVALID', 'auth.prefix is not accepted with X-API-Key.')
    }
    return { header, envVar: envVarRaw, prefix: '' }
  }
  if (prefixRaw !== undefined && prefixRaw !== UPSTREAM_AUTH_PREFIX) {
    throw new UpstreamError('UPSTREAM_AUTH_PREFIX_INVALID', 'auth.prefix for Authorization must be exactly "Bearer " when provided.')
  }
  return { header, envVar: envVarRaw, prefix: UPSTREAM_AUTH_PREFIX }
}

export async function validateUpstreamInput(
  rawBody: unknown,
  options: { resolveHost?: SsrfOptions['resolveHost']; allowLocal?: boolean } = {},
): Promise<ValidatedUpstreamInput> {
  assertNoRawSecret(rawBody)
  if (!isPlainObject(rawBody)) {
    throw new UpstreamError('UPSTREAM_INVALID_BODY', 'The request body must be a JSON object with name, url and transport.')
  }
  for (const key of Object.keys(rawBody)) {
    if (key !== 'name' && key !== 'url' && key !== 'transport' && key !== 'auth' && key !== 'enabled') {
      throw new UpstreamError('UPSTREAM_INVALID_BODY', 'The request body accepts only name, url, transport, auth and enabled.')
    }
  }
  const name = validateUpstreamName(rawBody.name)
  if (rawBody.transport !== UPSTREAM_TRANSPORT) {
    throw new UpstreamError('UPSTREAM_TRANSPORT_UNSUPPORTED', 'Only the streamable-http transport is supported for federation upstreams in path A.')
  }
  const url = await validateUpstreamUrl(rawBody.url, options)
  const auth = validateUpstreamAuth(rawBody.auth)
  const enabledRaw = rawBody.enabled === undefined ? true : rawBody.enabled
  if (typeof enabledRaw !== 'boolean') {
    throw new UpstreamError('UPSTREAM_INVALID_ENABLED', 'enabled must be a boolean.')
  }
  return { name, url, transport: UPSTREAM_TRANSPORT, auth, enabled: enabledRaw }
}
