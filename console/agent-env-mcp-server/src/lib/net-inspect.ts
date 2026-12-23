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
import tls from 'node:tls'

import { isPrivateOrReservedIp } from './ssrf.js'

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

export interface NetInspectFailure {
  ok: false
  mode: 'dns_lookup' | 'tls_inspect' | 'unknown'
  error: string
}

export type NetInspectResult = DnsLookupSuccess | TlsInspectSuccess | NetInspectFailure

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
  dnsResolver?: DnsResolverAdapter
  lookupHost?: (host: string) => Promise<Array<{ address: string; family: number }>>
  tlsConnector?: (params: {
    host: string
    port: number
    servername: string
    timeoutMs: number
  }) => Promise<TlsProbeOutput>
}

const NET_PREFIX_RE = /^(dns|tls):/i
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
      error: 'Unsupported network inspection target. Use dns:<hostname> or tls:<hostname>[:port].',
    }
  }
  const scheme = match[1]!.toLowerCase()
  const rest = raw.slice(match[0].length)
  return scheme === 'dns' ? inspectDns(rest, options) : inspectTls(rest, options)
}
