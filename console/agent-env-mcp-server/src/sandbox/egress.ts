/**
 * The egress allowlist, in front of the sandbox.
 *
 * A closed policy means no network at all: the container gets `--network none`
 * and the directory run gets a proxy address nothing listens on, so a network
 * client fails instead of reaching out. An allowlist means one HTTP/HTTPS proxy
 * that answers only for the named hosts and refuses the rest with 403, and the
 * refusal is reported, not swallowed: a run that tried a host outside the list
 * is not a success.
 *
 * The proxy also requires a per-run token, so a process inside the sandbox
 * cannot use the allowlist by finding the port: it needs the credential that
 * only this run was told.
 */
import { createServer, type Server, request as httpRequest } from 'node:http'
import { connect as netConnect, type Socket } from 'node:net'
import { randomBytes } from 'node:crypto'

export interface EgressPolicy {
  mode: 'closed' | 'allowlist'
  hosts: string[]
}

export interface EgressDenial {
  host: string
  at: string
}

export function hostAllowed(host: string, hosts: string[]): boolean {
  const clean = host.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/:\d+$/, '')
  if (!clean) return false
  for (const entry of hosts) {
    const allowed = entry.trim().toLowerCase()
    if (!allowed) continue
    if (allowed === clean) return true
    if (allowed.startsWith('*.')) {
      const suffix = allowed.slice(1)
      if (clean.endsWith(suffix) && clean.length > suffix.length) return true
      continue
    }
    if (allowed.startsWith('.') && clean.endsWith(allowed)) return true
  }
  return false
}

export function describeEgress(policy: EgressPolicy): string {
  return policy.mode === 'closed' ? 'closed (no network)' : `allowlist: ${policy.hosts.join(', ')}`
}

export class EgressProxy {
  private constructor(
    private readonly server: Server,
    readonly port: number,
    readonly token: string,
    private readonly hosts: string[],
    private readonly denials: EgressDenial[],
  ) {}

  /** A proxy that answers only for `hosts`; every other host is recorded and refused. */
  static async start(input: { hosts: string[]; host?: string }): Promise<EgressProxy> {
    const token = randomBytes(9).toString('hex')
    const denials: EgressDenial[] = []
    const hosts = input.hosts.map((host) => host.trim().toLowerCase()).filter(Boolean)

    const allowedRequest = (header: string | undefined): boolean => {
      if (!header) return false
      const basic = /^Basic\s+(.+)$/i.exec(header)
      if (!basic) return false
      try {
        const decoded = Buffer.from(basic[1]!, 'base64').toString('utf8')
        const [, pass] = decoded.split(':')
        return Boolean(pass) && pass === token
      } catch {
        return false
      }
    }

    const server = createServer((req, res) => {
      if (!allowedRequest(req.headers['proxy-authorization'] as string | undefined)) {
        res.writeHead(407, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'EGRESS_PROXY_AUTH_REQUIRED' }))
        return
      }
      let target: URL
      try {
        target = new URL(req.url ?? '')
      } catch {
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'EGRESS_BAD_REQUEST' }))
        return
      }
      if (!hostAllowed(target.hostname, hosts)) {
        record(target.hostname)
        res.writeHead(403, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'EGRESS_DENIED', host: target.hostname }))
        return
      }
      const headers = { ...req.headers, host: target.host }
      delete headers['proxy-authorization']
      const upstream = httpRequest(
        {
          host: target.hostname,
          port: target.port || 80,
          path: `${target.pathname}${target.search}`,
          method: req.method,
          headers,
        },
        (upstreamRes) => {
          res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers)
          upstreamRes.pipe(res)
        },
      )
      upstream.on('error', () => {
        res.writeHead(502, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'EGRESS_UPSTREAM_ERROR' }))
      })
      req.pipe(upstream)
    })

    // HTTPS goes through CONNECT; the tunnel opens only for an allowed host.
    server.on('connect', (req, socket: Socket, head: Buffer) => {
      if (!allowedRequest(req.headers['proxy-authorization'] as string | undefined)) {
        socket.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n')
        return
      }
      const [rawHost, rawPort] = (req.url ?? '').split(':')
      const host = (rawHost ?? '').toLowerCase()
      const port = Number(rawPort) || 443
      if (!host || !hostAllowed(host, hosts)) {
        record(host || '(unknown)')
        socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
        return
      }
      const upstream = netConnect(port, host, () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        upstream.write(head)
        upstream.pipe(socket)
        socket.pipe(upstream)
      })
      upstream.on('error', () => {
        socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
      })
    })

    function record(host: string): void {
      denials.push({ host, at: new Date().toISOString() })
    }

    await new Promise<void>((resolveListen, rejectListen) => {
      server.once('error', rejectListen)
      server.listen(0, input.host ?? '127.0.0.1', () => resolveListen())
    })
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    return new EgressProxy(server, port, token, hosts, denials)
  }

  /** The proxy URL, with the credential this run alone was told. */
  url(hostForSandbox = '127.0.0.1'): string {
    return `http://sandbox:${this.token}@${hostForSandbox}:${this.port}`
  }

  denied(): EgressDenial[] {
    return [...this.denials]
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolveClose) => this.server.close(() => resolveClose()))
  }
}
