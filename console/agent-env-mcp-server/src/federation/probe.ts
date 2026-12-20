import { fetchGuarded, type SsrfOptions } from '../lib/ssrf.js'
import { runWithExecutionSignal } from '../lib/resilience.js'
import type { UpstreamRecord } from './store.js'
import { prepareUpstreamSnapshot } from './snapshot.js'
import type { CatalogUsage } from './budget.js'

export type ProbeOptions = Pick<SsrfOptions, 'resolveHost' | 'transport'> & {
  timeoutMs?: number
  env?: NodeJS.ProcessEnv
  approveDigest?: string
}

const MAX_LIST_BYTES = 1024 * 1024

/** The SDK receives only the guarded transport, with no inherited caller headers. */
export async function probeUpstream(record: UpstreamRecord, usage: readonly CatalogUsage[], options: ProbeOptions = {}) {
  const fail = (reason: string) => ({ status: 'degraded', reason } as const)
  if (!record.enabled) return fail('disabled')
  const env = options.env ?? process.env
  const configured = Number(options.timeoutMs ?? env.AGENT_ENV_UPSTREAM_PROBE_TIMEOUT_MS)
  const timeoutMs = Number.isSafeInteger(configured) && configured > 0 ? Math.min(configured, 30_000) : 10_000
  // An admin may select an upstream, but must never be able to forward
  // arbitrary process secrets. The host binds each credential to one exact URL.
  if (record.auth) {
    try {
      const urls = JSON.parse(env.AGENT_ENV_UPSTREAM_AUTH_URLS ?? '{}')
      if (urls?.[record.auth.envVar] !== record.url) return fail('auth_not_bound')
    } catch {
      return fail('auth_not_bound')
    }
  }
  const credential = record.auth ? env[record.auth.envVar] : undefined
  if (record.auth && (!credential || /[\r\n]/.test(credential))) return fail('auth_unavailable')
  const controller = new AbortController()
  const { signal } = controller
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const expired = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('Probe timed out')), { once: true })
  })
  async function collect() {
    const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
    signal.throwIfAborted()
    const client = new Client({ name: 'mcp-aio-probe', version: '1' }, { versionNegotiation: { mode: 'legacy' } })
    let bytes = 0
    const transport = new StreamableHTTPClientTransport(new URL(record.url), {
      fetch: async (target, init) => {
        signal.throwIfAborted()
        const request = new Request(target, init)
        if (request.url !== record.url) throw new Error('Unexpected upstream URL')
        // A probe never opens the optional standalone SSE notification stream.
        if (request.method === 'GET') return new Response(null, { status: 405 })
        if (request.method !== 'POST') throw new Error('Invalid probe method')
        const body = await request.text()
        const headers: Record<string, string> = { 'User-Agent': 'mcp-aio-probe' }
        for (const key of ['Accept', 'Content-Type', 'MCP-Protocol-Version', 'Mcp-Session-Id']) {
          const value = request.headers.get(key)
          if (value) headers[key] = value
        }
        if (record.auth && credential) headers[record.auth.header] = record.auth.prefix + credential
        signal.throwIfAborted()
        const listing = JSON.parse(body).method === 'tools/list'
        const result = await fetchGuarded(record.url, {
          method: 'POST', headers, body, timeoutMs, maxRedirects: 0,
          maxBytes: listing ? MAX_LIST_BYTES - bytes : undefined,
        }, { registryProbe: true, transport: options.transport, resolveHost: options.resolveHost })
        if (!result.response.ok) throw new Error('Upstream refused the probe')
        if (listing) {
          bytes += result.body.length
          if (bytes > MAX_LIST_BYTES) throw new Error('Upstream list exceeded its budget')
        }
        return result.response
      },
    })
    try {
      await client.connect(transport, { signal })
      if (!client.getServerCapabilities()?.tools) return fail('tools_unavailable')
      const tools = []
      const cursors = new Set<string>()
      let cursor: string | undefined
      do {
        signal.throwIfAborted()
        // listTools() auto-paginates and may return a partial catalog on a
        // repeated page. Read exactly one validated page before advancing.
        const page = await client.request({ method: 'tools/list', params: cursor === undefined ? {} : { cursor } }, { signal })
        tools.push(...page.tools)
        cursor = page.nextCursor
        if (tools.length > 500 || (cursor !== undefined && (!cursor || cursors.has(cursor) || cursors.size >= 499))) return fail('list_limit')
        if (cursor) cursors.add(cursor)
      } while (cursor)
      return await prepareUpstreamSnapshot({
        name: record.name, id: record.id, pin: record.pin, approveDigest: options.approveDigest, tools, secrets: credential ? [credential] : [],
      }, usage)
    } finally {
      await client.close().catch(() => undefined)
    }
  }
  try {
    return await Promise.race([runWithExecutionSignal(signal, collect), expired])
  } catch {
    return fail(signal.aborted ? 'probe_timeout' : 'probe_failed')
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}
