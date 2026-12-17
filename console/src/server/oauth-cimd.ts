import { BlockList, isIP } from 'node:net'
import { lookup } from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'

/**
 * OAuth 2.1 Client ID Metadata Document (CIMD) support.
 *
 * A client_id that is an https URL points at a JSON metadata document. The
 * document is fetched over HTTPS only (no redirects, pinned DNS address,
 * private/loopback/link-local/metadata networks refused, timeout and byte
 * limit), validated against the draft-ietf-oauth-client-id-metadata-document
 * rules, and returned in the same public-client shape as a DCR registration.
 */

export interface CimdClient {
  client_id: string
  client_name: string
  redirect_uris: string[]
  grant_types: ['authorization_code']
  response_types: ['code']
  token_endpoint_auth_method: 'none'
  client_id_issued_at: number
}

export class CimdError extends Error {
  constructor(readonly code: 'invalid_client' | 'invalid_request', readonly reason: string) {
    super(reason)
    this.name = 'CimdError'
  }
}

export function envPositiveInt(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export function envFlag(name: string, fallback: boolean): boolean {
  const raw = (process.env[name] ?? '').trim().toLowerCase()
  if (!raw) return fallback
  if (['0', 'false', 'off', 'no'].includes(raw)) return false
  if (['1', 'true', 'on', 'yes'].includes(raw)) return true
  return fallback
}

/** CIMD is on by default; `AGENT_ENV_OAUTH_CIMD_ENABLED=0` is the kill switch. */
export function cimdEnabled(): boolean {
  return envFlag('AGENT_ENV_OAUTH_CIMD_ENABLED', true)
}

function cimdAllowHttp(): boolean {
  return envFlag('AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP', false)
}

function cimdAllowPrivate(): boolean {
  return envFlag('AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE', false)
}

export function cimdCachePolicy(): { ttlMs: number; maxEntries: number } {
  return {
    ttlMs: envPositiveInt('AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS', 5 * 60_000),
    maxEntries: envPositiveInt('AGENT_ENV_OAUTH_CIMD_CACHE_MAX_ENTRIES', 100),
  }
}

const CIMD_DEFAULT_TIMEOUT_MS = 3_000
const CIMD_DEFAULT_MAX_BYTES = 5 * 1024

const blocked = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4], ['255.255.255.255', 32],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv4')
}
for (const [network, prefix] of [
  ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
  ['2001:db8::', 32], ['64:ff9b::', 96],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv6')
}

export function isPrivateCimdAddress(address: string): boolean {
  const clean = address.replace(/^\[|\]$/g, '').split('%')[0] ?? ''
  const family = isIP(clean)
  if (family === 4) return blocked.check(clean, 'ipv4')
  if (family === 6) {
    const lower = clean.toLowerCase()
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower) ?? /^::(\d+\.\d+\.\d+\.\d+)$/.exec(lower)
    if (mapped?.[1]) return blocked.check(mapped[1], 'ipv4')
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower)
    if (mappedHex) {
      const high = Number.parseInt(mappedHex[1]!, 16)
      const low = Number.parseInt(mappedHex[2]!, 16)
      return blocked.check(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`, 'ipv4')
    }
    return blocked.check(lower, 'ipv6')
  }
  return true
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  '169.254.169.254',
  'fd00:ec2::254',
])

const METADATA_HOSTNAMES = new Set(['metadata', 'metadata.google.internal', 'metadata.goog', 'instance-data'])
const METADATA_ADDRESSES = new Set(['169.254.169.254', '169.254.170.2', '100.100.100.200', 'fd00:ec2::254'])

export class PublicFetchError extends Error {
  constructor(readonly reason: string) {
    super(reason)
    this.name = 'PublicFetchError'
  }
}

export interface PublicJsonFetchOptions {
  allowHttp?: boolean
  allowPrivate?: boolean
  timeoutMs?: number
  maxBytes?: number
  userAgent?: string
  requireDocumentPath?: boolean
  allowQuery?: boolean
}

export function looksLikeCimdClientId(raw: string): boolean {
  return /^https?:\/\//i.test(raw.trim())
}

interface PublicTarget {
  url: URL
  address: string
  family: 4 | 6
}

function isMetadataAddress(address: string): boolean {
  const clean = address.replace(/^\[|\]$/g, '').split('%')[0]?.toLowerCase() ?? ''
  if (METADATA_ADDRESSES.has(clean)) return true
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(clean) ?? /^::(\d+\.\d+\.\d+\.\d+)$/.exec(clean)
  return Boolean(mapped?.[1] && METADATA_ADDRESSES.has(mapped[1]))
}

function isLinkLocalAddress(address: string): boolean {
  const clean = address.replace(/^\[|\]$/g, '').split('%')[0]?.toLowerCase() ?? ''
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(clean) ?? /^::(\d+\.\d+\.\d+\.\d+)$/.exec(clean)
  const v4 = mapped?.[1] ?? clean
  if (isIP(v4) === 4) return blocked.check(v4, 'ipv4') && /^169\.254\./.test(v4)
  if (isIP(clean) === 6) return /^fe[89ab][0-9a-f]:/.test(clean)
  return false
}

function hasDotSegment(raw: string): boolean {
  let path: string
  try {
    const url = new URL(raw)
    path = url.pathname
  } catch {
    return false
  }
  return /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(path) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(raw)
}

async function resolvePublicTarget(raw: string, options: PublicJsonFetchOptions = {}): Promise<PublicTarget> {
  const value = raw.trim()
  if (!value || value.length > 2_048) throw new PublicFetchError('invalid URL')
  if (hasDotSegment(value)) throw new PublicFetchError('URL contains a dot segment')
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new PublicFetchError('not a URL')
  }
  if (url.protocol !== 'https:' && !(options.allowHttp && url.protocol === 'http:')) {
    throw new PublicFetchError('URL must use https')
  }
  if (url.username || url.password) throw new PublicFetchError('URL contains credentials')
  if (url.hash) throw new PublicFetchError('URL contains a fragment')
  if (!options.allowQuery && url.search) throw new PublicFetchError('URL contains a query')
  if (options.requireDocumentPath && (!url.pathname || url.pathname === '/')) {
    throw new PublicFetchError('URL needs a document path')
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!host || host.includes('%')) throw new PublicFetchError('URL needs a plain host')
  if (METADATA_HOSTNAMES.has(host) || host === '169.254.169.254' || host === 'fd00:ec2::254') {
    throw new PublicFetchError('host is blocked')
  }
  if (!options.allowPrivate && (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.local'))) {
    throw new PublicFetchError('host is blocked')
  }
  let addresses: Array<{ address: string; family: 4 | 6 }>
  if (isIP(host) === 4) addresses = [{ address: host, family: 4 }]
  else if (isIP(host) === 6) addresses = [{ address: host, family: 6 }]
  else {
    try {
      addresses = (await lookup(host, { all: true, verbatim: true })).map((entry) => ({
        address: entry.address,
        family: entry.family as 4 | 6,
      }))
    } catch {
      throw new PublicFetchError('host did not resolve')
    }
  }
  if (addresses.length === 0) throw new PublicFetchError('host did not resolve')
  for (const entry of addresses) {
    if (isMetadataAddress(entry.address) || isLinkLocalAddress(entry.address)) {
      throw new PublicFetchError('host is blocked')
    }
    if (!options.allowPrivate && isPrivateCimdAddress(entry.address)) {
      throw new PublicFetchError('host is private')
    }
  }
  const chosen = addresses.find((entry) => entry.family === 4) ?? addresses[0]!
  return { url, address: chosen.address, family: chosen.family }
}

function fetchJsonDocument(
  target: PublicTarget,
  options: { timeoutMs?: number; maxBytes?: number; userAgent?: string; label?: string } = {},
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? envPositiveInt('AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS', CIMD_DEFAULT_TIMEOUT_MS)
  const maxBytes = options.maxBytes ?? envPositiveInt('AGENT_ENV_OAUTH_CIMD_MAX_BYTES', CIMD_DEFAULT_MAX_BYTES)
  const host = target.url.hostname.replace(/^\[|\]$/g, '')
  return new Promise((resolve, reject) => {
    let settled = false
    const fail = (reason: string): void => {
      if (settled) return
      settled = true
      reject(new PublicFetchError(reason))
    }
    const mod = target.url.protocol === 'https:' ? https : http
    const request = mod.request(
      {
        protocol: target.url.protocol,
        hostname: host,
        port: target.url.port ? Number(target.url.port) : undefined,
        path: `${target.url.pathname}${target.url.search}`,
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': options.userAgent ?? 'mcp-aio-oauth-cimd/1',
        },
        servername: target.url.protocol === 'https:' ? host : undefined,
        // Pin the connection to the address validated and checked above.
        lookup: ((_hostname: string, _options: unknown, callback: (err: NodeJS.ErrnoException | null, address: string, family: number) => void) => {
          callback(null, target.address, target.family)
        }) as never,
      },
      (response) => {
        const status = response.statusCode ?? 0
        if (status >= 300 && status < 400) {
          response.resume()
          request.destroy()
          fail('redirect refused')
          return
        }
        if (status !== 200) {
          response.resume()
          request.destroy()
          fail('unexpected status')
          return
        }
        const contentType = String(response.headers['content-type'] ?? '')
        if (!/^application\/(?:[a-z0-9!#$&^_.+-]+\+)?json\s*(?:;|$)/i.test(contentType)) {
          response.resume()
          request.destroy()
          fail('non-JSON content type')
          return
        }
        const declared = Number.parseInt(String(response.headers['content-length'] ?? ''), 10)
        if (Number.isFinite(declared) && declared > maxBytes) {
          response.resume()
          request.destroy()
          fail('document too large')
          return
        }
        const chunks: Buffer[] = []
        let bytes = 0
        response.on('data', (chunk: Buffer) => {
          bytes += chunk.length
          if (bytes > maxBytes) {
            response.resume()
            request.destroy()
            fail('document too large')
            return
          }
          chunks.push(chunk)
        })
        response.on('end', () => {
          if (settled) return
          settled = true
          resolve(Buffer.concat(chunks).toString('utf8'))
        })
        response.on('error', () => fail('response error'))
      },
    )
    const timer = setTimeout(() => {
      request.destroy()
      fail('timeout')
    }, timeoutMs)
    const clear = (): void => clearTimeout(timer)
    request.on('error', () => {
      clear()
      fail('network error')
    })
    request.on('close', clear)
    request.end()
  })
}

/** Fetch one JSON document with the shared SSRF guard: no redirects, DNS pinning, byte/time limits. */
export async function fetchPublicJson(raw: string, options: PublicJsonFetchOptions = {}): Promise<string> {
  const target = await resolvePublicTarget(raw, options)
  return fetchJsonDocument(target, {
    timeoutMs: options.timeoutMs,
    maxBytes: options.maxBytes,
    userAgent: options.userAgent,
  })
}

async function resolveCimdTarget(raw: string, options: { allowHttp?: boolean; allowPrivate?: boolean } = {}): Promise<PublicTarget> {
  try {
    return await resolvePublicTarget(raw, {
      allowHttp: options.allowHttp ?? cimdAllowHttp(),
      allowPrivate: options.allowPrivate ?? cimdAllowPrivate(),
      requireDocumentPath: true,
      allowQuery: false,
    })
  } catch (error) {
    throw new CimdError('invalid_client', error instanceof PublicFetchError ? error.reason : 'invalid client_id URL')
  }
}

function fetchCimdDocument(target: PublicTarget, options: { timeoutMs?: number; maxBytes?: number } = {}): Promise<string> {
  return fetchJsonDocument(target, {
    timeoutMs: options.timeoutMs ?? envPositiveInt('AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS', CIMD_DEFAULT_TIMEOUT_MS),
    maxBytes: options.maxBytes ?? envPositiveInt('AGENT_ENV_OAUTH_CIMD_MAX_BYTES', CIMD_DEFAULT_MAX_BYTES),
    userAgent: 'mcp-aio-oauth-cimd/1',
  }).catch((error) => {
    throw new CimdError('invalid_client', error instanceof PublicFetchError ? error.reason : 'fetch failed')
  })
}

function isLoopbackHttpHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return host === 'localhost' || host === '127.0.0.1' || host === '::1'
}

function validCimdRedirectUri(raw: unknown): string | null {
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

export function validateCimdDocument(clientId: string, rawBody: string, now = Date.now()): CimdClient {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
  } catch {
    throw new CimdError('invalid_client', 'metadata is not JSON')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CimdError('invalid_client', 'metadata must be a JSON object')
  }
  const doc = parsed as Record<string, unknown>
  if (typeof doc.client_id !== 'string' || doc.client_id !== clientId) {
    throw new CimdError('invalid_client', 'metadata client_id does not match')
  }
  if (typeof doc.client_name !== 'string' || !doc.client_name.trim() || doc.client_name.length > 200) {
    throw new CimdError('invalid_client', 'metadata client_name is missing')
  }
  if (!Array.isArray(doc.redirect_uris) || doc.redirect_uris.length === 0 || doc.redirect_uris.length > 10) {
    throw new CimdError('invalid_client', 'metadata redirect_uris is missing or invalid')
  }
  const redirectUris: string[] = []
  for (const raw of doc.redirect_uris) {
    const uri = validCimdRedirectUri(raw)
    if (!uri) throw new CimdError('invalid_client', 'metadata redirect_uris contains an unsafe URI')
    redirectUris.push(uri)
  }
  if (doc.grant_types !== undefined) {
    if (!Array.isArray(doc.grant_types) || doc.grant_types.length === 0 || doc.grant_types.some((value) => value !== 'authorization_code')) {
      throw new CimdError('invalid_client', 'metadata grant_types is unsupported')
    }
  }
  if (doc.response_types !== undefined) {
    if (!Array.isArray(doc.response_types) || doc.response_types.length === 0 || doc.response_types.some((value) => value !== 'code')) {
      throw new CimdError('invalid_client', 'metadata response_types is unsupported')
    }
  }
  if (doc.token_endpoint_auth_method !== undefined && doc.token_endpoint_auth_method !== 'none') {
    throw new CimdError('invalid_client', 'metadata token_endpoint_auth_method must be none')
  }
  if (doc.token_endpoint_auth_methods_supported !== undefined) {
    if (
      !Array.isArray(doc.token_endpoint_auth_methods_supported) ||
      doc.token_endpoint_auth_methods_supported.length === 0 ||
      doc.token_endpoint_auth_methods_supported.some((value) => value !== 'none')
    ) {
      throw new CimdError('invalid_client', 'metadata token_endpoint_auth_methods_supported must be none')
    }
  }
  if (typeof doc.client_secret === 'string' && doc.client_secret.length > 0) {
    throw new CimdError('invalid_client', 'metadata must not contain a client_secret')
  }
  const issuedAt = typeof doc.client_id_issued_at === 'number' && Number.isFinite(doc.client_id_issued_at) && doc.client_id_issued_at > 0
    ? Math.floor(doc.client_id_issued_at)
    : Math.floor(now / 1000)
  return {
    client_id: doc.client_id,
    client_name: doc.client_name.trim(),
    redirect_uris: redirectUris,
    grant_types: ['authorization_code'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    client_id_issued_at: issuedAt,
  }
}

export async function fetchCimdClient(
  clientId: string,
  options: { allowHttp?: boolean; allowPrivate?: boolean; timeoutMs?: number; maxBytes?: number; now?: number } = {},
): Promise<CimdClient> {
  const target = await resolveCimdTarget(clientId, options)
  const body = await fetchCimdDocument(target, options)
  return validateCimdDocument(clientId, body, options.now)
}
