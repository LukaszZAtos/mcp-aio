/**
 * SSRF-safe DNS record & TLS certificate inspector (`web_fetch` `dns:` / `tls:`
 * schemes and `GET /api/net/inspect`).
 *
 * - Strictly validates public hostnames and rejects `.local`, `.internal`,
 *   `.localhost`, `.lan`, `.home.arpa` suffixes and raw IP literals.
 * - Filters private/reserved IPs out of DNS results via `isPrivateOrReservedIp`.
 * - Resolves hostnames BEFORE opening any TLS socket and refuses to connect if
 *   any resolved IP is private or reserved (unless `allowLocal` is true), then
 *   pins the connection directly to the verified public IP with SNI.
 */
import {
  lookup as dnsLookup,
  resolve4,
  resolve6,
  resolveCname,
  resolveMx,
  resolveNs,
  resolveTxt,
} from 'node:dns/promises'
import { isIP } from 'node:net'
import tls from 'node:tls'

import { fetchGuarded, isPrivateOrReservedIp, SsrfBlockedError, type SsrfOptions } from './ssrf.js'
import { runWithSsrfLocalTest } from './ssrf-test-hook.js'

export interface DnsRecords {
  a: string[]
  aaaa: string[]
  cname: string[]
  mx: Array<{ exchange: string; priority: number }>
  txt: string[]
  ns: string[]
}

export interface DnsLookupSuccess {
  ok: true
  mode: 'dns_lookup'
  hostname: string
  records: DnsRecords
  filteredPrivateCount: number
}

export interface TlsInspectSuccess {
  ok: true
  mode: 'tls_inspect'
  hostname: string
  port: number
  authorized: boolean
  authorizationError: string | null
  protocol: string | null
  cipher: string | null
  subject: Record<string, string | string[] | undefined>
  issuer: Record<string, string | string[] | undefined>
  validFrom: string | null
  validTo: string | null
  daysRemaining: number | null
  expired: boolean
  subjectAltNames: string[]
  fingerprint256: string | null
}

export interface HttpHeadersInspectSuccess {
  ok: true
  mode: 'http_headers'
  sourceUrl: string
  finalUrl: string
  status: number
  score: number
  grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F'
  present: Record<string, string>
  missing: string[]
  server: string | null
  contentType: string | null
  cacheControl: string | null
}

export interface WellKnownRobotsSummary {
  present: boolean
  sitemaps: string[]
  disallowCount: number
  allowCount: number
  preview: string
}

export interface WellKnownSecurityTxtSummary {
  present: boolean
  contact: string[]
  expires: string | null
  encryption: string | null
  policy: string | null
  canonical: string | null
}

export interface WellKnownOidcSummary {
  present: boolean
  source: 'openid-configuration' | 'oauth-authorization-server' | null
  issuer: string | null
  authorizationEndpoint: string | null
  tokenEndpoint: string | null
  jwksUri: string | null
  scopesSupported: string[]
}

export interface WellKnownInspectSuccess {
  ok: true
  mode: 'well_known'
  origin: string
  robots: WellKnownRobotsSummary
  securityTxt: WellKnownSecurityTxtSummary
  oidc: WellKnownOidcSummary
}

export interface RdapInspectSuccess {
  ok: true
  mode: 'rdap'
  kind: 'domain' | 'ip'
  query: string
  sourceUrl: string
  handle: string | null
  name: string | null
  country: string | null
  status: string[]
  nameservers: string[]
  events: {
    registration: string | null
    expiration: string | null
    lastChanged: string | null
  }
  registrar: string | null
  dnssecSigned: boolean | null
  startAddress: string | null
  endAddress: string | null
}

export interface NetInspectFailure {
  ok: false
  mode: 'dns_lookup' | 'tls_inspect' | 'http_headers' | 'well_known' | 'rdap' | 'unknown'
  error: string
}

export type NetInspectResult =
  | DnsLookupSuccess
  | TlsInspectSuccess
  | HttpHeadersInspectSuccess
  | WellKnownInspectSuccess
  | RdapInspectSuccess
  | NetInspectFailure

export interface DnsResolverAdapter {
  resolve4: (host: string) => Promise<string[]>
  resolve6: (host: string) => Promise<string[]>
  resolveCname: (host: string) => Promise<string[]>
  resolveMx: (host: string) => Promise<Array<{ exchange: string; priority: number }>>
  resolveTxt: (host: string) => Promise<string[][]>
  resolveNs: (host: string) => Promise<string[]>
}

export interface TlsProbeOutput {
  authorized: boolean
  authorizationError: string | null
  protocol: string | null
  cipher: string | null
  subject: Record<string, string | string[] | undefined>
  issuer: Record<string, string | string[] | undefined>
  validFrom: string | null
  validTo: string | null
  subjectAltName: string | null
  fingerprint256: string | null
}

export interface NetInspectOptions {
  timeoutMs?: number
  allowLocal?: boolean
  userAgent?: string
  transport?: SsrfOptions['transport']
  resolveHost?: SsrfOptions['resolveHost']
  dnsResolver?: DnsResolverAdapter
  lookupHost?: (host: string) => Promise<Array<{ address: string; family: number }>>
  tlsConnector?: (params: {
    host: string
    port: number
    servername: string
    timeoutMs: number
  }) => Promise<TlsProbeOutput>
}

const NET_PREFIX_RE = /^(dns|tls|headers|wellknown|rdap):/i
const PUBLIC_HOST_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i
const BLOCKED_SUFFIXES = ['.local', '.internal', '.localhost', '.lan', '.home.arpa']
const MAX_RECORDS = 30
const MAX_SANS = 50

export function isNetInspectTarget(raw: string): boolean {
  return NET_PREFIX_RE.test(raw.trim())
}

export function validatePublicHostname(raw: string): string | null {
  const host = raw.trim().toLowerCase().replace(/\.+$/, '')
  if (!host || !PUBLIC_HOST_RE.test(host)) return null
  if (BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return null
  return host
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out after ${timeoutMs}ms`)), timeoutMs)
    timer.unref?.()
    promise.then(
      (val) => { clearTimeout(timer); resolve(val) },
      (err) => { clearTimeout(timer); reject(err) },
    )
  })
}

const defaultDnsResolver: DnsResolverAdapter = {
  resolve4,
  resolve6,
  resolveCname,
  resolveMx,
  resolveTxt,
  resolveNs,
}

export async function inspectDns(
  rawHost: string,
  options: NetInspectOptions = {},
): Promise<DnsLookupSuccess | NetInspectFailure> {
  const hostname = validatePublicHostname(rawHost)
  if (!hostname) {
    return { ok: false, mode: 'dns_lookup', error: 'Provide a valid public hostname (e.g. example.com).' }
  }
  const resolver = options.dnsResolver ?? defaultDnsResolver
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 5_000, 500), 10_000)

  const [aRes, aaaaRes, cnameRes, mxRes, txtRes, nsRes] = await Promise.allSettled([
    withTimeout(resolver.resolve4(hostname), timeoutMs),
    withTimeout(resolver.resolve6(hostname), timeoutMs),
    withTimeout(resolver.resolveCname(hostname), timeoutMs),
    withTimeout(resolver.resolveMx(hostname), timeoutMs),
    withTimeout(resolver.resolveTxt(hostname), timeoutMs),
    withTimeout(resolver.resolveNs(hostname), timeoutMs),
  ])

  let filteredPrivateCount = 0
  const filterPublic = (ips: string[]): string[] => {
    const out: string[] = []
    for (const ip of ips) {
      if (isPrivateOrReservedIp(ip)) {
        filteredPrivateCount += 1
        continue
      }
      out.push(ip)
      if (out.length >= MAX_RECORDS) break
    }
    return out
  }

  const a = aRes.status === 'fulfilled' ? filterPublic(aRes.value) : []
  const aaaa = aaaaRes.status === 'fulfilled' ? filterPublic(aaaaRes.value) : []
  const cname = cnameRes.status === 'fulfilled' ? cnameRes.value.slice(0, MAX_RECORDS) : []
  const mx = mxRes.status === 'fulfilled'
    ? mxRes.value
      .slice()
      .sort((x, y) => x.priority - y.priority)
      .slice(0, MAX_RECORDS)
    : []
  const txt = txtRes.status === 'fulfilled'
    ? txtRes.value.map((chunks) => chunks.join('').slice(0, 500)).slice(0, MAX_RECORDS)
    : []
  const ns = nsRes.status === 'fulfilled' ? nsRes.value.slice(0, MAX_RECORDS) : []

  return {
    ok: true,
    mode: 'dns_lookup',
    hostname,
    records: { a, aaaa, cname, mx, txt, ns },
    filteredPrivateCount,
  }
}

function defaultTlsConnector(params: {
  host: string
  port: number
  servername: string
  timeoutMs: number
}): Promise<TlsProbeOutput> {
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (err: Error | null, value?: TlsProbeOutput) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { socket.destroy() } catch { /* ignore */ }
      if (err) reject(err)
      else resolve(value!)
    }

    const socket = tls.connect({
      host: params.host,
      port: params.port,
      servername: params.servername,
      rejectUnauthorized: true,
    })

    const timer = setTimeout(() => {
      finish(new Error(`TLS handshake timed out after ${params.timeoutMs}ms.`))
    }, params.timeoutMs)
    timer.unref?.()

    socket.once('error', (err) => {
      const code = (err as NodeJS.ErrnoException).code
      const isVerifyErr = typeof code === 'string' && /CERT|TLS_CERT|ALTNAME|UNABLE_TO_VERIFY|SELF_SIGNED/.test(code)
      if (isVerifyErr) {
        try {
          const cert = socket.getPeerCertificate(false)
          if (cert && (cert.valid_to || cert.subject || cert.fingerprint256)) {
            const cipherInfo = socket.getCipher()
            finish(null, {
              authorized: false,
              authorizationError: code,
              protocol: socket.getProtocol() ?? null,
              cipher: cipherInfo?.name ?? null,
              subject: (cert.subject ?? {}) as Record<string, string | string[] | undefined>,
              issuer: (cert.issuer ?? {}) as Record<string, string | string[] | undefined>,
              validFrom: cert.valid_from ?? null,
              validTo: cert.valid_to ?? null,
              subjectAltName: cert.subjectaltname ?? null,
              fingerprint256: cert.fingerprint256 ?? null,
            })
            return
          }
        } catch {
          // Fall through and report the TLS error cleanly.
        }
      }
      finish(err)
    })
    socket.once('secureConnect', () => {
      try {
        const cert = socket.getPeerCertificate(false)
        const cipherInfo = socket.getCipher()
        const authErr = socket.authorizationError
        finish(null, {
          authorized: Boolean(socket.authorized),
          authorizationError: authErr ? String(authErr) : null,
          protocol: socket.getProtocol() ?? null,
          cipher: cipherInfo?.name ?? null,
          subject: (cert.subject ?? {}) as Record<string, string | string[] | undefined>,
          issuer: (cert.issuer ?? {}) as Record<string, string | string[] | undefined>,
          validFrom: cert.valid_from ?? null,
          validTo: cert.valid_to ?? null,
          subjectAltName: cert.subjectaltname ?? null,
          fingerprint256: cert.fingerprint256 ?? null,
        })
      } catch (err) {
        finish(err instanceof Error ? err : new Error(String(err)))
      }
    })
  })
}

export async function inspectTls(
  rawTarget: string,
  options: NetInspectOptions = {},
): Promise<TlsInspectSuccess | NetInspectFailure> {
  const cleaned = rawTarget.trim()
  const match = /^([^:\s]+)(?::(\d+))?$/.exec(cleaned)
  if (!match) {
    return { ok: false, mode: 'tls_inspect', error: 'Provide a hostname or hostname:port (e.g. example.com:443).' }
  }
  const hostname = validatePublicHostname(match[1]!)
  if (!hostname) {
    return { ok: false, mode: 'tls_inspect', error: 'Provide a valid public hostname (e.g. example.com).' }
  }
  const port = match[2] ? Number.parseInt(match[2], 10) : 443
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, mode: 'tls_inspect', error: 'TLS port must be between 1 and 65535.' }
  }

  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 6_000, 500), 10_000)
  const lookupFn = options.lookupHost ?? ((host: string) => dnsLookup(host, { all: true }))
  let addresses: Array<{ address: string; family: number }>
  try {
    addresses = await withTimeout(lookupFn(hostname), timeoutMs)
  } catch (err) {
    return {
      ok: false,
      mode: 'tls_inspect',
      error: `DNS lookup failed: ${err instanceof Error ? err.message : String(err)}`,
    }
  }
  if (!addresses || addresses.length === 0) {
    return { ok: false, mode: 'tls_inspect', error: `No IP addresses resolved for "${hostname}".` }
  }
  if (!options.allowLocal && addresses.some((a) => isPrivateOrReservedIp(a.address))) {
    return {
      ok: false,
      mode: 'tls_inspect',
      error: 'SSRF blocked: hostname resolves to a private or reserved IP.',
    }
  }

  const pinnedIp = addresses[0]!.address
  const connector = options.tlsConnector ?? defaultTlsConnector
  try {
    const probe = await connector({ host: pinnedIp, port, servername: hostname, timeoutMs })
    const validToMs = probe.validTo ? Date.parse(probe.validTo) : Number.NaN
    const daysRemaining = Number.isFinite(validToMs)
      ? Math.floor((validToMs - Date.now()) / 86_400_000)
      : null
    const expired = Number.isFinite(validToMs) ? validToMs < Date.now() : false
    const subjectAltNames = probe.subjectAltName
      ? probe.subjectAltName
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, MAX_SANS)
      : []
    return {
      ok: true,
      mode: 'tls_inspect',
      hostname,
      port,
      authorized: probe.authorized,
      authorizationError: probe.authorizationError,
      protocol: probe.protocol,
      cipher: probe.cipher,
      subject: probe.subject,
      issuer: probe.issuer,
      validFrom: probe.validFrom,
      validTo: probe.validTo,
      daysRemaining,
      expired,
      subjectAltNames,
      fingerprint256: probe.fingerprint256,
    }
  } catch (err) {
    return {
      ok: false,
      mode: 'tls_inspect',
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

const SECURITY_HEADER_WEIGHTS: Array<[string, number]> = [
  ['strict-transport-security', 20],
  ['content-security-policy', 25],
  ['x-content-type-options', 15],
  ['x-frame-options', 15],
  ['referrer-policy', 10],
  ['permissions-policy', 10],
  ['cross-origin-opener-policy', 5],
]

function gradeScore(score: number): HttpHeadersInspectSuccess['grade'] {
  if (score >= 95) return 'A+'
  if (score >= 85) return 'A'
  if (score >= 70) return 'B'
  if (score >= 50) return 'C'
  if (score >= 30) return 'D'
  return 'F'
}

async function guardedFetchGet(
  url: string,
  maxBytes: number,
  options: NetInspectOptions,
  accept = '*/*',
) {
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 6_000, 500), 10_000)
  const run = () =>
    fetchGuarded(
      url,
      {
        method: 'GET',
        headers: {
          'user-agent': options.userAgent ?? 'mcp-aio/0.1.75 net_inspect',
          accept,
        },
        timeoutMs,
        maxBytes,
      },
      {
        ...(options.transport ? { transport: options.transport } : {}),
        ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
      },
    )
  return options.allowLocal ? await runWithSsrfLocalTest(run) : await run()
}

export async function inspectHttpHeaders(
  rawUrl: string,
  options: NetInspectOptions = {},
): Promise<HttpHeadersInspectSuccess | NetInspectFailure> {
  let url: string
  try {
    const parsed = new URL(rawUrl.trim())
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, mode: 'http_headers', error: 'Provide an http:// or https:// URL.' }
    }
    url = parsed.toString()
  } catch {
    return { ok: false, mode: 'http_headers', error: 'Provide a valid http:// or https:// URL.' }
  }

  try {
    const res = await guardedFetchGet(url, 64 * 1024, options)
    const lowerHeaders: Record<string, string> = {}
    for (const [k, v] of Object.entries(res.headers)) {
      if (typeof v === 'string') lowerHeaders[k.toLowerCase()] = v
    }
    const present: Record<string, string> = {}
    const missing: string[] = []
    let score = 0
    for (const [header, weight] of SECURITY_HEADER_WEIGHTS) {
      const val = lowerHeaders[header]
      if (val && val.trim()) {
        present[header] = val.trim().slice(0, 600)
        score += weight
      } else {
        missing.push(header)
      }
    }
    return {
      ok: true,
      mode: 'http_headers',
      sourceUrl: url,
      finalUrl: res.finalUrl,
      status: res.response.status,
      score,
      grade: gradeScore(score),
      present,
      missing,
      server: lowerHeaders.server ?? null,
      contentType: lowerHeaders['content-type'] ?? null,
      cacheControl: lowerHeaders['cache-control'] ?? null,
    }
  } catch (err) {
    const msg = err instanceof SsrfBlockedError ? `SSRF blocked: ${err.message}` : (err instanceof Error ? err.message : String(err))
    return { ok: false, mode: 'http_headers', error: msg }
  }
}

export async function inspectWellKnown(
  rawTarget: string,
  options: NetInspectOptions = {},
): Promise<WellKnownInspectSuccess | NetInspectFailure> {
  const cleaned = rawTarget.trim()
  let origin: string
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned)
      origin = parsed.origin
    } catch {
      return { ok: false, mode: 'well_known', error: 'Provide a valid public hostname or http(s):// URL.' }
    }
  } else {
    const host = validatePublicHostname(cleaned)
    if (!host) {
      return { ok: false, mode: 'well_known', error: 'Provide a valid public hostname (e.g. example.com) or http(s):// URL.' }
    }
    origin = `https://${host}`
  }

  const safeGet = async (path: string, accept: string) => {
    try {
      const res = await guardedFetchGet(`${origin}${path}`, 256 * 1024, options, accept)
      if (res.response.status < 200 || res.response.status >= 300) return null
      return res.body.toString('utf8')
    } catch {
      return null
    }
  }

  const [robotsText, secText, oidcText] = await Promise.all([
    safeGet('/robots.txt', 'text/plain, */*;q=0.5'),
    safeGet('/.well-known/security.txt', 'text/plain, */*;q=0.5'),
    safeGet('/.well-known/openid-configuration', 'application/json'),
  ])

  const robots: WellKnownRobotsSummary = {
    present: robotsText !== null,
    sitemaps: [],
    disallowCount: 0,
    allowCount: 0,
    preview: robotsText ? robotsText.slice(0, 600) : '',
  }
  if (robotsText) {
    for (const line of robotsText.split(/\r?\n/)) {
      const trimmed = line.trim()
      const sm = /^sitemap:\s*(.+)$/i.exec(trimmed)
      if (sm && robots.sitemaps.length < 20) robots.sitemaps.push(sm[1]!.trim())
      else if (/^disallow:/i.test(trimmed)) robots.disallowCount += 1
      else if (/^allow:/i.test(trimmed)) robots.allowCount += 1
    }
  }

  const securityTxt: WellKnownSecurityTxtSummary = {
    present: secText !== null,
    contact: [],
    expires: null,
    encryption: null,
    policy: null,
    canonical: null,
  }
  if (secText) {
    for (const line of secText.split(/\r?\n/)) {
      const m = /^([A-Za-z-]+):\s*(.+)$/.exec(line.trim())
      if (!m) continue
      const key = m[1]!.toLowerCase()
      const val = m[2]!.trim().slice(0, 300)
      if (key === 'contact' && securityTxt.contact.length < 10) securityTxt.contact.push(val)
      else if (key === 'expires' && !securityTxt.expires) securityTxt.expires = val
      else if (key === 'encryption' && !securityTxt.encryption) securityTxt.encryption = val
      else if (key === 'policy' && !securityTxt.policy) securityTxt.policy = val
      else if (key === 'canonical' && !securityTxt.canonical) securityTxt.canonical = val
    }
  }

  const parseOidc = (raw: string | null, source: WellKnownOidcSummary['source']): WellKnownOidcSummary | null => {
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
      return {
        present: true,
        source,
        issuer: typeof parsed.issuer === 'string' ? parsed.issuer : null,
        authorizationEndpoint: typeof parsed.authorization_endpoint === 'string' ? parsed.authorization_endpoint : null,
        tokenEndpoint: typeof parsed.token_endpoint === 'string' ? parsed.token_endpoint : null,
        jwksUri: typeof parsed.jwks_uri === 'string' ? parsed.jwks_uri : null,
        scopesSupported: Array.isArray(parsed.scopes_supported)
          ? parsed.scopes_supported.filter((s): s is string => typeof s === 'string').slice(0, 25)
          : [],
      }
    } catch {
      return null
    }
  }

  let oidc = parseOidc(oidcText, 'openid-configuration')
  if (!oidc) {
    const oauthText = await safeGet('/.well-known/oauth-authorization-server', 'application/json')
    oidc = parseOidc(oauthText, 'oauth-authorization-server')
  }
  if (!oidc) {
    oidc = {
      present: false,
      source: null,
      issuer: null,
      authorizationEndpoint: null,
      tokenEndpoint: null,
      jwksUri: null,
      scopesSupported: [],
    }
  }

  return { ok: true, mode: 'well_known', origin, robots, securityTxt, oidc }
}

export async function inspectRdap(
  rawQuery: string,
  options: NetInspectOptions = {},
): Promise<RdapInspectSuccess | NetInspectFailure> {
  const cleaned = rawQuery.trim()
  if (!cleaned) {
    return { ok: false, mode: 'rdap', error: 'Provide a public domain name or IP address for rdap:.' }
  }
  const ipFamily = isIP(cleaned)
  let kind: 'domain' | 'ip'
  let query: string
  let url: string
  if (ipFamily === 4 || ipFamily === 6) {
    if (!options.allowLocal && isPrivateOrReservedIp(cleaned)) {
      return { ok: false, mode: 'rdap', error: 'SSRF blocked: private or reserved IP address.' }
    }
    kind = 'ip'
    query = cleaned
    url = `https://rdap.org/ip/${encodeURIComponent(cleaned)}`
  } else {
    const host = validatePublicHostname(cleaned)
    if (!host) {
      return { ok: false, mode: 'rdap', error: 'Provide a valid public domain name or IP address.' }
    }
    kind = 'domain'
    query = host
    url = `https://rdap.org/domain/${encodeURIComponent(host)}`
  }

  try {
    const res = await guardedFetchGet(url, 1 * 1024 * 1024, options, 'application/rdap+json, application/json')
    if (res.response.status < 200 || res.response.status >= 300) {
      return { ok: false, mode: 'rdap', error: `RDAP returned HTTP ${res.response.status} for "${query}".` }
    }
    const data = JSON.parse(res.body.toString('utf8')) as {
      handle?: string
      ldhName?: string
      name?: string
      country?: string
      status?: string[]
      startAddress?: string
      endAddress?: string
      nameservers?: Array<{ ldhName?: string }>
      secureDNS?: { delegationSigned?: boolean }
      events?: Array<{ eventAction?: string; eventDate?: string }>
      entities?: Array<{ roles?: string[]; vcardArray?: unknown[] }>
    }

    const events = {
      registration: null as string | null,
      expiration: null as string | null,
      lastChanged: null as string | null,
    }
    for (const ev of data.events ?? []) {
      const action = (ev.eventAction ?? '').toLowerCase()
      if (action === 'registration' && ev.eventDate) events.registration = ev.eventDate
      else if (action === 'expiration' && ev.eventDate) events.expiration = ev.eventDate
      else if ((action === 'last changed' || action === 'last update of rdap database') && ev.eventDate && !events.lastChanged) {
        events.lastChanged = ev.eventDate
      }
    }

    let registrar: string | null = null
    for (const ent of data.entities ?? []) {
      if (!Array.isArray(ent.roles) || !ent.roles.includes('registrar')) continue
      const vcard = ent.vcardArray
      if (Array.isArray(vcard) && Array.isArray(vcard[1])) {
        for (const prop of vcard[1] as unknown[]) {
          if (Array.isArray(prop) && prop[0] === 'fn' && typeof prop[3] === 'string') {
            registrar = prop[3].trim()
            break
          }
        }
      }
      if (registrar) break
    }

    return {
      ok: true,
      mode: 'rdap',
      kind,
      query,
      sourceUrl: res.finalUrl,
      handle: typeof data.handle === 'string' ? data.handle : null,
      name: typeof data.ldhName === 'string' ? data.ldhName : (typeof data.name === 'string' ? data.name : null),
      country: typeof data.country === 'string' ? data.country : null,
      status: Array.isArray(data.status) ? data.status.filter((s): s is string => typeof s === 'string').slice(0, 15) : [],
      nameservers: (data.nameservers ?? [])
        .map((ns) => (typeof ns.ldhName === 'string' ? ns.ldhName.toLowerCase() : ''))
        .filter(Boolean)
        .slice(0, 20),
      events,
      registrar,
      dnssecSigned: typeof data.secureDNS?.delegationSigned === 'boolean' ? data.secureDNS.delegationSigned : null,
      startAddress: typeof data.startAddress === 'string' ? data.startAddress : null,
      endAddress: typeof data.endAddress === 'string' ? data.endAddress : null,
    }
  } catch (err) {
    const msg = err instanceof SsrfBlockedError ? `SSRF blocked: ${err.message}` : (err instanceof Error ? err.message : String(err))
    return { ok: false, mode: 'rdap', error: msg }
  }
}

export async function inspectNetworkTarget(
  target: string,
  options: NetInspectOptions = {},
): Promise<NetInspectResult> {
  const raw = target.trim()
  const match = NET_PREFIX_RE.exec(raw)
  if (!match) {
    return {
      ok: false,
      mode: 'unknown',
      error: 'Unsupported network inspection target. Use dns:<hostname>, tls:<hostname>[:port], headers:<url>, wellknown:<host|url> or rdap:<domain|ip>.',
    }
  }
  const scheme = match[1]!.toLowerCase()
  const rest = raw.slice(match[0].length)
  if (scheme === 'dns') return inspectDns(rest, options)
  if (scheme === 'tls') return inspectTls(rest, options)
  if (scheme === 'headers') return inspectHttpHeaders(rest, options)
  if (scheme === 'rdap') return inspectRdap(rest, options)
  return inspectWellKnown(rest, options)
}
