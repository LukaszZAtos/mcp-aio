import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

import { combineWithBudgetSignal } from './resilience.js'

/**
 * R8c side task: outbound URL guard for web_fetch and http_request.
 *
 * Blocks loopback, private, link-local (including 169.254.169.254 cloud
 * metadata), unique-local, multicast and reserved addresses for both literal
 * IPs and DNS results. Redirects are followed manually and every hop is
 * validated again, which limits simple DNS rebinding; full IP pinning of the
 * connection is still open.
 */

export class SsrfBlockedError extends Error {
  readonly code = 'SSRF_BLOCKED'
  constructor(message: string) {
    super(`SSRF_BLOCKED: ${message}`)
    this.name = 'SsrfBlockedError'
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
    // IPv4-mapped/embedded IPv6 addresses (::ffff:127.0.0.1, ::ffff:7f00:1).
    const v4 = normalized.match(/(\d{1,3}(?:\.\d{1,3}){3})$/)
    if (v4) return isPrivateOrReservedIp(v4[1]!)
    if (normalized.startsWith('::ffff:')) {
      const hex = normalized.slice('::ffff:'.length)
      const parts = hex.split(':')
      if (parts.length === 2 && parts.every((p) => /^[0-9a-f]{1,4}$/.test(p))) {
        const high = Number.parseInt(parts[0]!, 16)
        const low = Number.parseInt(parts[1]!, 16)
        const ipv4 = `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`
        return isPrivateOrReservedIp(ipv4)
      }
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

export interface OutboundUrlCheck {
  url: URL
  addresses: string[]
}

export interface SsrfOptions {
  /** Test-only switch: allow loopback/private targets (local fake servers). */
  allowLocal?: boolean
}

function checkAddress(address: string, host: string, opts: SsrfOptions): void {
  if (opts.allowLocal) return
  if (isPrivateOrReservedIp(address)) {
    throw new SsrfBlockedError(`host "${host}" resolves to a private, loopback, link-local or reserved address (${address}).`)
  }
}

export async function validateOutboundUrl(rawUrl: string, opts: SsrfOptions = {}): Promise<OutboundUrlCheck> {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new SsrfBlockedError('the URL is not valid.')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SsrfBlockedError('only http:// and https:// URLs are allowed.')
  }
  if (url.username || url.password) {
    throw new SsrfBlockedError('credentials in the URL are not allowed; use headers or {{secret:name}} placeholders.')
  }
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (!host) throw new SsrfBlockedError('the URL has no host.')
  const literalFamily = isIP(host)
  if (literalFamily !== 0) {
    checkAddress(host, url.hostname, opts)
    return { url, addresses: [host] }
  }
  const lowered = host.toLowerCase()
  if (!opts.allowLocal && (lowered === 'localhost' || lowered.endsWith('.localhost') || lowered.endsWith('.local') || lowered.endsWith('.internal'))) {
    throw new SsrfBlockedError(`host "${host}" is a local or internal name.`)
  }
  let results: Array<{ address: string; family: number }>
  try {
    results = await lookup(host, { all: true, verbatim: true })
  } catch {
    throw new SsrfBlockedError(`host "${host}" could not be resolved.`)
  }
  const addresses = results.map((entry) => entry.address)
  if (addresses.length === 0) throw new SsrfBlockedError(`host "${host}" has no addresses.`)
  for (const address of addresses) checkAddress(address, host, opts)
  return { url, addresses }
}

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308])

export interface GuardedFetchResult {
  response: Response
  finalUrl: string
  headers: Record<string, string>
  body: Buffer
}

/**
 * Fetch a URL with SSRF checks on every redirect hop and the shared tool time
 * budget on the request. The body is read inside the same guarded request.
 */
export async function fetchGuarded(
  rawUrl: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs: number; maxRedirects?: number },
  opts: SsrfOptions = {},
): Promise<GuardedFetchResult> {
  const maxRedirects = init.maxRedirects ?? 5
  let currentUrl = rawUrl
  let method = (init.method ?? 'GET').toUpperCase()
  let body = init.body
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    await validateOutboundUrl(currentUrl, opts)
    const signal = combineWithBudgetSignal(init.timeoutMs)
    const response = await fetch(currentUrl, {
      method,
      headers: init.headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : body,
      redirect: 'manual',
      signal,
    })
    if (REDIRECT_STATUS.has(response.status)) {
      const location = response.headers.get('location')
      if (!location) throw new SsrfBlockedError('redirect response has no Location header.')
      if (hop === maxRedirects) throw new SsrfBlockedError('too many redirects.')
      const next = new URL(location, currentUrl).toString()
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
        method = 'GET'
        body = undefined
      }
      currentUrl = next
      continue
    }
    const headers: Record<string, string> = {}
    response.headers.forEach((value, key) => {
      headers[key] = value
    })
    const buf = Buffer.from(await response.arrayBuffer())
    return { response, finalUrl: currentUrl, headers, body: buf }
  }
  throw new SsrfBlockedError('too many redirects.')
}
