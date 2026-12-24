import { lookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'

import { combineWithBudgetSignal } from './resilience.js'
import { ssrfLocalTestActive } from './ssrf-test-hook.js'

/**
 * R8c side task: outbound URL guard for web_fetch and http_request.
 *
 * Blocks loopback, private, link-local (including 169.254.169.254 cloud
 * metadata), unique-local, multicast and reserved addresses for both literal
 * IPs and DNS results. Redirects are followed manually and every hop is
 * validated again. The validated IP is pinned to the connection through a
 * custom lookup, so no second DNS query can send the request to another
 * address (DNS rebinding protection).
 */

export type SsrfBlockReason = 'url' | 'scheme' | 'port' | 'host' | 'dns' | 'loopback' | 'private_ip' | 'redirect' | 'blocked'

export class SsrfBlockedError extends Error {
  readonly code = 'SSRF_BLOCKED'
  constructor(message: string, readonly reason: SsrfBlockReason = 'blocked', readonly status?: number) {
    super(`SSRF_BLOCKED: ${message}`)
    this.name = 'SsrfBlockedError'
  }
}

/** D35-A: raw encoded response bytes read from a guarded fetch (5 MiB). */
export const MAX_RESPONSE_BYTES = 5 * 1024 * 1024

export class ResponseTooLargeError extends Error {
  readonly code = 'RESPONSE_TOO_LARGE'
  constructor(limit = MAX_RESPONSE_BYTES) {
    super(limit === MAX_RESPONSE_BYTES
      ? `RESPONSE_TOO_LARGE: response body exceeds the 5 MiB (${MAX_RESPONSE_BYTES} bytes) limit.`
      : `RESPONSE_TOO_LARGE: response body exceeds the ${limit} byte limit.`)
    this.name = 'ResponseTooLargeError'
  }
}

function ipv4ToNumber(ip: string): number | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  let value = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const n = Number(part)
    if (n < 0 || n > 255) return null
    value = value * 256 + n
  }
  return value >>> 0
}

function inIpv4Cidr(ip: number, cidr: string): boolean {
  const [base, bitsText] = cidr.split('/')
  const baseNum = ipv4ToNumber(base ?? '')
  const bits = Number(bitsText)
  if (baseNum === null || !Number.isFinite(bits)) return false
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  return (ip & mask) === (baseNum & mask)
}

const BLOCKED_IPV4_CIDRS = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
  '255.255.255.255/32',
]

function normalizeIpv6(ip: string): string {
  return ip.toLowerCase().split('%')[0] ?? ''
}

function parseIpv6Groups(raw: string): number[] | null {
  const clean = normalizeIpv6(raw)
  if (isIP(clean) !== 6) return null
  let text = clean
  const dotted = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text)
  if (dotted) {
    const nums = dotted[1]!.split('.').map(Number)
    if (nums.length !== 4 || nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null
    text = `${text.slice(0, -dotted[1]!.length)}${((nums[0]! << 8) | nums[1]!).toString(16)}:${((nums[2]! << 8) | nums[3]!).toString(16)}`
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const parse = (part: string): number[] | null => {
    if (!part) return []
    const values: number[] = []
    for (const piece of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(piece)) return null
      values.push(Number.parseInt(piece, 16))
    }
    return values
  }
  const left = parse(halves[0] ?? '')
  const right = halves.length === 2 ? parse(halves[1] ?? '') : []
  if (!left || !right) return null
  if (halves.length === 1) return left.length === 8 ? left : null
  const missing = 8 - left.length - right.length
  if (missing < 1) return null
  return [...left, ...new Array(missing).fill(0), ...right]
}

function embeddedIpv4FromGroups(groups: number[]): string | null {
  const last32 = (): string =>
    `${(groups[6]! >> 8) & 0xff}.${groups[6]! & 0xff}.${(groups[7]! >> 8) & 0xff}.${groups[7]! & 0xff}`
  // IPv4-compatible ::/96 (deprecated; Node URL canonicalizes ::127.0.0.1 to ::7f00:1).
  if (groups.slice(0, 6).every((g) => g === 0)) return last32()
  // IPv4-mapped ::ffff:0:0/96 (::ffff:127.0.0.1, ::ffff:7f00:1).
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) return last32()
  // IPv4-translated ::ffff:0:0:0/96 (::ffff:0:127.0.0.1).
  if (groups.slice(0, 4).every((g) => g === 0) && groups[4] === 0xffff && groups[5] === 0) return last32()
  return null
}

/** Embedded IPv4 address carried by an IPv4-compatible, mapped or translated IPv6 address. */
export function embeddedIpv4Address(raw: string): string | null {
  const clean = raw.trim().replace(/^\[|\]$/g, '')
  if (isIP(clean) !== 6) return null
  const groups = parseIpv6Groups(clean)
  return groups ? embeddedIpv4FromGroups(groups) : null
}

export function isPrivateOrReservedIp(raw: string): boolean {
  const ip = raw.trim().replace(/^\[|\]$/g, '')
  const family = isIP(ip)
  if (family === 4) {
    const n = ipv4ToNumber(ip)
    if (n === null) return true
    return BLOCKED_IPV4_CIDRS.some((cidr) => inIpv4Cidr(n, cidr))
  }
  if (family === 6) {
    const normalized = normalizeIpv6(ip)
    const groups = parseIpv6Groups(normalized)
    if (groups) {
      const embedded = embeddedIpv4FromGroups(groups)
      if (embedded) return isPrivateOrReservedIp(embedded)
    }
    if (normalized === '::' || normalized === '::1') return true
    if (/^0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}$/.test(normalized)) return true
    // fc00::/7 unique local, fe80::/10 link-local, fec0::/10 site-local, ff00::/8 multicast.
    if (/^f[cd][0-9a-f]{0,2}:/.test(normalized)) return true
    if (/^fe[89ab][0-9a-f]?:/.test(normalized)) return true
    if (/^fe[cdf][0-9a-f]?:/.test(normalized)) return true
    if (/^ff[0-9a-f]{2}:/.test(normalized)) return true
    // 2001:db8::/32 documentation, 64:ff9b::/96 NAT64, 100::/64 discard.
    if (/^2001:db8:/.test(normalized)) return true
    if (/^64:ff9b:/.test(normalized)) return true
    if (/^100::/.test(normalized)) return true
    return false
  }
  return true
}

export function isLoopbackIp(raw: string): boolean {
  const ip = raw.trim().replace(/^\[|\]$/g, '')
  const family = isIP(ip)
  if (family === 4) return ip.split('.')[0] === '127'
  if (family === 6) {
    const normalized = normalizeIpv6(ip)
    if (normalized === '::1') return true
    const groups = parseIpv6Groups(normalized)
    if (groups) {
      const embedded = embeddedIpv4FromGroups(groups)
      if (embedded) return isLoopbackIp(embedded)
    }
  }
  return false
}

const METADATA_HOSTNAMES = new Set([
  'metadata',
  'metadata.goog',
  'metadata.google.internal',
  'metadata.azure.com',
  'metadata.tencentyun.com',
  'instance-data',
])

function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase()
  if (normalized === 'localhost' || normalized.endsWith('.localhost')) return true
  return isIP(normalized) !== 0 && isLoopbackIp(normalized)
}

export interface OutboundUrlCheck {
  url: URL
  addresses: string[]
}

export interface SsrfOptions {
  /** Test hook: replace DNS resolution; production uses node:dns/promises lookup. */
  resolveHost?: (host: string) => Promise<Array<{ address: string; family: number }>>
  /** Registry hosted probe contract: HTTPS, port 443, no query/fragment, sanitized transport errors. */
  registryProbe?: boolean
  /** Test hook: replace the pinned HTTP(S) transport; no test reaches the internet. */
  transport?: (
    url: URL,
    pinnedAddress: string,
    init: { method: string; headers?: Record<string, string>; body?: string; signal: AbortSignal; maxBytes?: number; discardBody?: boolean },
  ) => Promise<RawPinnedResponse>
}

export class RegistryTransportError extends Error {
  readonly code = 'REGISTRY_TRANSPORT_ERROR'
  constructor(message: string, readonly reason: 'tls' | 'connection' = 'connection') {
    super(message)
    this.name = 'RegistryTransportError'
  }
}

function registryTransportFailure(error: unknown): RegistryTransportError {
  if (error instanceof ResponseTooLargeError) return new RegistryTransportError('Registry probe response exceeded its size limit.', 'connection')
  const name = error instanceof Error ? error.name : ''
  const text = error instanceof Error ? error.message : ''
  if (/tls|ssl|cert|handshake|self[- ]signed|verify|eproto/i.test(`${name} ${text}`)) {
    return new RegistryTransportError('Registry probe TLS handshake failed; certificate details were omitted.', 'tls')
  }
  return new RegistryTransportError('Registry probe connection failed; transport details were omitted.', 'connection')
}

function checkAddress(address: string, host: string): void {
  if (ssrfLocalTestActive()) return
  if (isLoopbackIp(address)) {
    throw new SsrfBlockedError(`host "${host}" resolves to the loopback address (${address}).`, 'loopback')
  }
  if (isPrivateOrReservedIp(address)) {
    throw new SsrfBlockedError(`host "${host}" resolves to a private, loopback, link-local or reserved address (${address}).`, 'private_ip')
  }
}

export async function validateOutboundUrl(rawUrl: string, opts: SsrfOptions = {}): Promise<OutboundUrlCheck> {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new SsrfBlockedError('the URL is not valid.', 'url')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SsrfBlockedError('only http:// and https:// URLs are allowed.', 'scheme')
  }
  const localTest = ssrfLocalTestActive()
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '')
  if (!host) throw new SsrfBlockedError('the URL has no host.', 'host')
  if (!localTest && isLoopbackHost(host)) {
    throw new SsrfBlockedError(`host "${host}" is a loopback target and is blocked.`, 'loopback')
  }
  if (opts.registryProbe) {
    if (!(localTest && url.hostname === '127.0.0.1')) {
      if (url.protocol !== 'https:') {
        throw new SsrfBlockedError('a registry probe requires an https:// URL.', 'scheme')
      }
      if (url.port && url.port !== '443') {
        throw new SsrfBlockedError('a registry probe requires port 443; custom ports are not allowed by the contract.', 'port')
      }
    }
    if (url.search || url.hash) {
      throw new SsrfBlockedError('a registry probe URL must not contain a query string or fragment.', 'url')
    }
  }
  if (url.username || url.password) {
    throw new SsrfBlockedError('credentials in the URL are not allowed; use headers or {{secret:name}} placeholders.', 'url')
  }
  const literalFamily = isIP(host)
  if (literalFamily !== 0) {
    checkAddress(host, url.hostname)
    return { url, addresses: [host] }
  }
  const lowered = host.toLowerCase()
  if (
    !localTest &&
    (lowered === 'localhost' ||
      lowered.endsWith('.localhost') ||
      lowered.endsWith('.local') ||
      lowered.endsWith('.internal') ||
      METADATA_HOSTNAMES.has(lowered))
  ) {
    throw new SsrfBlockedError(`host "${host}" is a local, internal or metadata-service name.`, 'host')
  }
  let results: Array<{ address: string; family: number }>
  try {
    results = opts.resolveHost
      ? await opts.resolveHost(host)
      : await lookup(host, { all: true, verbatim: true })
  } catch {
    throw new SsrfBlockedError(`host "${host}" could not be resolved.`, 'dns')
  }
  const addresses = results.map((entry) => entry.address)
  if (addresses.length === 0) throw new SsrfBlockedError(`host "${host}" has no addresses.`, 'dns')
  for (const address of addresses) checkAddress(address, host)
  return { url, addresses }
}

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308])
// Only representation/negotiation headers survive a cross-origin redirect.
// An allowlist is deliberate: callers can send API keys under any header name
// (X-API-Key, X-Auth-Token, X-Goog-Api-Key, ...), so a denylist of known
// credential names leaks the rest.
const CROSS_ORIGIN_SAFE_HEADERS = new Set([
  'accept',
  'accept-encoding',
  'accept-language',
  'cache-control',
  'content-type',
  'if-match',
  'if-modified-since',
  'if-none-match',
  'if-range',
  'if-unmodified-since',
  'pragma',
  'range',
  'user-agent',
])

function stripUnsafeRedirectHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!headers) return headers
  const kept: Record<string, string> = {}
  for (const [name, value] of Object.entries(headers)) {
    if (CROSS_ORIGIN_SAFE_HEADERS.has(name.toLowerCase())) kept[name] = value
  }
  return kept
}

export interface GuardedFetchResult {
  response: Response
  finalUrl: string
  headers: Record<string, string>
  body: Buffer
}

export interface RawPinnedResponse {
  status: number
  statusText: string
  headers: Record<string, string>
  body: Buffer
}

/**
 * One HTTP(S) request to a hostname while connecting to the pinned IP that
 * passed SSRF validation. The URL hostname stays in the request (Host header,
 * TLS SNI and certificate check), but node's DNS lookup is replaced by a
 * constant answer, so the connection cannot be re-routed by a second query.
 */
function requestPinned(url: URL, pinnedAddress: string, init: { method: string; headers?: Record<string, string>; body?: string; signal: AbortSignal; maxBytes?: number; discardBody?: boolean }): Promise<RawPinnedResponse> {
  return new Promise((resolve, reject) => {
    const family = isIP(pinnedAddress) === 6 ? 6 : 4
    const lookupPinned = (hostname: string, options: unknown, callback: (...args: unknown[]) => void): void => {
      void hostname
      if (options && typeof options === 'object' && (options as { all?: boolean }).all === true) {
        callback(null, [{ address: pinnedAddress, family }])
        return
      }
      callback(null, pinnedAddress, family)
    }
    const headers: Record<string, string> = { ...(init.headers ?? {}) }
    const requestFn = url.protocol === 'https:' ? httpsRequest : httpRequest
    const req = requestFn(
      {
        protocol: url.protocol,
        hostname: url.hostname.replace(/^\[|\]$/g, ''),
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method: init.method,
        headers,
        lookup: lookupPinned as never,
        signal: init.signal,
      },
      (res) => {
        const responseHeaders: Record<string, string> = {}
        for (const [key, value] of Object.entries(res.headers)) {
          if (Array.isArray(value)) responseHeaders[key.toLowerCase()] = value.join(', ')
          else if (typeof value === 'string') responseHeaders[key.toLowerCase()] = value
        }
        if (init.discardBody) {
          res.resume()
          res.destroy()
          resolve({
            status: res.statusCode ?? 0,
            statusText: res.statusMessage ?? '',
            headers: responseHeaders,
            body: Buffer.alloc(0),
          })
          return
        }
        const chunks: Buffer[] = []
        let total = 0
        let settled = false
        const fail = (error: Error): void => {
          if (settled) return
          settled = true
          reject(error)
        }
        res.on('data', (chunk) => {
          if (settled) return
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
          total += buffer.length
          if (total > (init.maxBytes ?? MAX_RESPONSE_BYTES)) {
            settled = true
            res.destroy()
            req.destroy()
            reject(new ResponseTooLargeError(init.maxBytes))
            return
          }
          chunks.push(buffer)
        })
        res.on('error', (error) => fail(error))
        res.on('end', () => {
          if (settled) return
          settled = true
          resolve({
            status: res.statusCode ?? 0,
            statusText: res.statusMessage ?? '',
            headers: responseHeaders,
            body: Buffer.concat(chunks),
          })
        })
      },
    )
    req.on('error', reject)
    if (init.body !== undefined && init.method !== 'GET' && init.method !== 'HEAD') req.write(init.body)
    req.end()
  })
}

/**
 * Fetch a URL with SSRF checks on every redirect hop and the shared tool time
 * budget on the request. Each hop pins the first validated IP address to the
 * connection. The body is read inside the same guarded request.
 */
export async function fetchGuarded(
  rawUrl: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs: number; maxRedirects?: number; maxBytes?: number; discardBody?: boolean },
  opts: SsrfOptions = {},
): Promise<GuardedFetchResult> {
  const maxRedirects = init.maxRedirects ?? 5
  const maxBytes = init.maxBytes === undefined ? MAX_RESPONSE_BYTES : Math.min(MAX_RESPONSE_BYTES, init.maxBytes)
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError('Invalid response byte limit')
  let currentUrl = rawUrl
  let headers = init.headers
  let method = (init.method ?? 'GET').toUpperCase()
  let body = init.body
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const checked = await validateOutboundUrl(currentUrl, opts)
    const pinnedAddress = checked.addresses[0]!
    const signal = combineWithBudgetSignal(init.timeoutMs)
    signal.throwIfAborted()
    const transport = opts.transport ?? requestPinned
    let raw: RawPinnedResponse
    try {
      raw = await transport(checked.url, pinnedAddress, {
        method,
        headers,
        body: method === 'GET' || method === 'HEAD' ? undefined : body,
        signal,
        maxBytes,
        ...(init.discardBody ? { discardBody: true } : {}),
      })
    } catch (error) {
      if (error instanceof ResponseTooLargeError) throw error
      if (opts.registryProbe) throw registryTransportFailure(error)
      throw error
    }
    if (raw.body.length > maxBytes) throw new ResponseTooLargeError(maxBytes)
    if (maxRedirects === 0 && raw.status >= 300 && raw.status < 400) {
      throw new SsrfBlockedError('redirects are disabled.', 'redirect', raw.status)
    }
    if (REDIRECT_STATUS.has(raw.status)) {
      const location = raw.headers.location
      if (!location) throw new SsrfBlockedError('redirect response has no Location header.', 'redirect', raw.status)
      if (hop === maxRedirects) throw new SsrfBlockedError('too many redirects.', 'redirect', raw.status)
      const next = new URL(location, currentUrl).toString()
      // Never forward credentials to a different origin (host, port or scheme).
      if (new URL(next).origin !== new URL(currentUrl).origin) {
        headers = stripUnsafeRedirectHeaders(headers)
      }
      if (raw.status === 303 || ((raw.status === 301 || raw.status === 302) && method === 'POST')) {
        method = 'GET'
        body = undefined
      }
      currentUrl = next
      continue
    }
    const response = new Response(raw.body.length > 0 ? new Uint8Array(raw.body) : null, {
      status: raw.status,
      statusText: raw.statusText,
      headers: raw.headers,
    })
    return { response, finalUrl: currentUrl, headers: raw.headers, body: raw.body }
  }
  throw new SsrfBlockedError('too many redirects.', 'redirect')
}
