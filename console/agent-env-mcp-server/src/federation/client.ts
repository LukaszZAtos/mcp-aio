import { fetchGuarded, RegistryTransportError, ResponseTooLargeError, SsrfBlockedError, type SsrfOptions } from '../lib/ssrf.js'
import { currentBudgetSignal, runWithExecutionSignal } from '../lib/resilience.js'
import type { UpstreamRecord } from './store.js'
import type { Client } from '@modelcontextprotocol/client'

export interface ProbeClock {
  now: () => number
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
}

const defaultClock: ProbeClock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export type ProbeOptions = Pick<SsrfOptions, 'resolveHost' | 'transport'> & {
  timeoutMs?: number
  env?: NodeJS.ProcessEnv
  approveDigest?: string
  /** R361 test hook: injected timer/clock; defaults to the real clock. */
  clock?: ProbeClock
}

const MAX_LIST_BYTES = 1024 * 1024

export type UpstreamFailure = { status: 'degraded'; reason: string }

class InvalidJsonRpcError extends Error {}

function parseJsonRpcMessages(raw: string): unknown[] {
  const trimmed = raw.trim()
  if (!trimmed) throw new InvalidJsonRpcError('Empty JSON-RPC body')
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed) as unknown
    return Array.isArray(parsed) ? parsed : [parsed]
  }
  // Public Streamable HTTP servers commonly answer with text/event-stream
  // even when JSON is accepted. Parse the SSE data events without trusting
  // comments, event names or extra fields.
  const messages: unknown[] = []
  let data: string[] = []
  const flush = (): void => {
    if (!data.length) return
    const payload = data.join('\n').trim()
    data = []
    if (!payload || payload === '[DONE]') return
    messages.push(JSON.parse(payload) as unknown)
  }
  for (const line of trimmed.split(/\r?\n/)) {
    if (line === '') { flush(); continue }
    if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
  }
  flush()
  if (!messages.length) throw new InvalidJsonRpcError('No JSON-RPC data event')
  return messages
}

function validateJsonRpcMessage(raw: string, method: string): void {
  if (method === 'notifications/initialized') return
  let parsedMessages: unknown[]
  try {
    parsedMessages = parseJsonRpcMessages(raw)
  } catch {
    throw new InvalidJsonRpcError('Invalid JSON-RPC JSON')
  }
  const responses = parsedMessages.filter(item => item !== null && typeof item === 'object' && !Array.isArray(item)
    && ('id' in (item as Record<string, unknown>) || 'result' in (item as Record<string, unknown>) || 'error' in (item as Record<string, unknown>)))
  if (!responses.length) throw new InvalidJsonRpcError('Missing JSON-RPC response')
  for (const parsed of responses) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new InvalidJsonRpcError('Invalid JSON-RPC envelope')
    const message = parsed as Record<string, unknown>
    if (message.jsonrpc !== '2.0' || 'error' in message || !message.result || typeof message.result !== 'object') {
      throw new InvalidJsonRpcError('Invalid JSON-RPC response')
    }
    const result = message.result as Record<string, unknown>
    if (method === 'tools/list' && !Array.isArray(result.tools)) throw new InvalidJsonRpcError('Invalid tools/list result')
    if (method === 'initialize' && !result.capabilities && !result.serverInfo) throw new InvalidJsonRpcError('Invalid initialize result')
  }
}

function classifyProbeError(error: unknown, aborted: boolean): string {
  if (aborted) return 'timeout'
  if (error instanceof ResponseTooLargeError) return 'payload_too_large'
  if (error instanceof InvalidJsonRpcError) return 'invalid_jsonrpc'
  if (error instanceof SsrfBlockedError) {
    if (error.reason === 'redirect') return `redirect_rejected:${error.status ?? 302}`
    return `blocked_target:${['scheme', 'port', 'loopback', 'private_ip', 'url', 'host', 'dns'].includes(error.reason) ? error.reason : 'url'}`
  }
  if (error instanceof RegistryTransportError) return error.reason === 'tls' ? 'tls_failed' : 'probe_failed'
  if (error instanceof Error && ((error as Error & { code?: string }).code === 'RESPONSE_TOO_LARGE' || error.name === 'ResponseTooLargeError')) return 'payload_too_large'
  const text = error instanceof Error ? `${error.name} ${error.message}` : ''
  if (/invalid json|json-rpc|jsonrpc|protocol|parse|unexpected token|tools\/list|validate|schema|invalid.*result/i.test(text)) return 'invalid_jsonrpc'
  return 'probe_failed'
}

/** One short-lived SDK connection per operation. No inbound client state. */
export async function withUpstream<T>(
  record: UpstreamRecord, options: ProbeOptions, operation: 'probe' | 'call', timeoutMs: number,
  run: (client: Client, signal: AbortSignal, credential?: string) => Promise<T>,
): Promise<T | UpstreamFailure> {
  const fail = (reason: string): UpstreamFailure => ({ status: 'degraded', reason })
  if (!record.enabled) return fail('disabled')
  const env = options.env ?? process.env
  // An admin may select an upstream, but must never be able to forward
  // arbitrary process secrets. The host binds each credential to one exact URL.
  if (record.auth) {
    let bound = false
    try {
      const urls = JSON.parse(env.AGENT_ENV_UPSTREAM_AUTH_URLS ?? '{}')
      bound = urls?.[record.auth.envVar] === record.url
    } catch {
      bound = false
    }
    if (!bound) return fail('auth_unavailable')
    const rawValue = env[record.auth.envVar]
    if (rawValue === undefined || rawValue === '') return fail(`env_var_missing:${record.auth.envVar}`)
  }
  const credential = record.auth ? env[record.auth.envVar] : undefined
  if (record.auth && (!credential || /[\r\n]/.test(credential))) return fail('auth_unavailable')
  const controller = new AbortController()
  const parent = currentBudgetSignal()
  const signal = parent ? AbortSignal.any([controller.signal, parent]) : controller.signal
  if (signal.aborted) return fail('cancelled')
  const clock = options.clock ?? defaultClock
  const timer = clock.setTimeout(() => controller.abort(), timeoutMs)
  const expired = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('Upstream timed out')), { once: true })
  })
  async function collect() {
    const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
    signal.throwIfAborted()
    const client = new Client({ name: `mcp-aio-${operation}`, version: '1' }, { versionNegotiation: { mode: 'legacy' } })
    let bytes = 0
    const transport = new StreamableHTTPClientTransport(new URL(record.url), {
      fetch: async (target, init) => {
        signal.throwIfAborted()
        const request = new Request(target, init)
        if (request.url !== record.url) throw new Error('Unexpected upstream URL')
        // The client never opens the optional standalone SSE notification stream.
        if (request.method === 'GET') return new Response(null, { status: 405 })
        if (request.method !== 'POST') throw new Error('Invalid upstream method')
        const body = await request.text()
        const headers: Record<string, string> = { 'User-Agent': `mcp-aio-${operation}` }
        for (const key of ['Accept', 'Content-Type', 'MCP-Protocol-Version', 'Mcp-Session-Id']) {
          const value = request.headers.get(key)
          if (value) headers[key] = value
        }
        if (record.auth && credential) headers[record.auth.header] = record.auth.prefix + credential
        signal.throwIfAborted()
        const method = JSON.parse(body).method
        if (!['initialize', 'notifications/initialized', operation === 'probe' ? 'tools/list' : 'tools/call'].includes(method)) {
          throw new Error('Unexpected upstream method')
        }
        const listing = method === 'tools/list'
        const result = await fetchGuarded(record.url, {
          method: 'POST', headers, body, timeoutMs, maxRedirects: 0,
          maxBytes: listing ? MAX_LIST_BYTES - bytes : undefined,
        }, { registryProbe: true, transport: options.transport, resolveHost: options.resolveHost })
        if (!result.response.ok) throw new Error('Upstream refused the request')
        if (method === 'initialize' || listing) validateJsonRpcMessage(result.body.toString('utf8'), method)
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
      return await run(client, signal, credential)
    } finally {
      await client.close().catch(() => undefined)
    }
  }
  try {
    return await Promise.race([runWithExecutionSignal(signal, collect), expired])
  } catch (error) {
    if (parent?.aborted && parent.reason?.message !== 'tool time budget exceeded') return fail('cancelled')
    if (operation === 'call') return fail('call' + (signal.aborted ? '_timeout' : '_failed'))
    return fail(classifyProbeError(error, signal.aborted))
  } finally {
    clock.clearTimeout(timer)
    controller.abort()
  }
}
