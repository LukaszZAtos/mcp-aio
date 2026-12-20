import { withUpstream, type ProbeOptions } from './client.js'
import type { UpstreamRecord } from './store.js'
import { redactText } from '../lib/redact.js'
import { sanitizeUntrustedText } from '../lib/untrusted.js'

// Remote metadata, control fields and annotations never enter the local
// protocol. Treat even nested keys and short credentials as untrusted.
function clean(value: unknown, credential?: string, depth = 0, budget = { nodes: 50_000 }): unknown {
  if (--budget.nodes < 0) throw new Error('Result complexity limit')
  if (depth > 32) throw new Error('Result nesting limit')
  if (typeof value === 'string') {
    const scrub = (s: string) => credential ? s.replaceAll(credential, '[REDACTED]') : s
    return scrub(sanitizeUntrustedText(redactText(scrub(value))))
  }
  if (Array.isArray(value)) return value.map(item => clean(item, credential, depth + 1, budget))
  if (!value || typeof value !== 'object') return value
  const output: Record<string, unknown> = Object.create(null)
  for (const [key, item] of Object.entries(value)) {
    const safeKey = clean(key, credential, depth + 1, budget) as string
    if (['_meta', '_untrustedContent', '__proto__', 'constructor', 'prototype'].includes(safeKey)) continue
    output[safeKey] = clean(item, credential, depth + 1, budget)
  }
  return output
}

export function callUpstream(record: UpstreamRecord, name: string, args: Record<string, unknown>,
  options: ProbeOptions, timeoutMs: number, stillReady: () => Promise<boolean>) {
  const limit = Number.isSafeInteger(timeoutMs) && timeoutMs > 0 ? Math.min(timeoutMs, 60_000) : 15_000
  return withUpstream(record, options, 'call', limit, async (client, signal, credential) => {
    if (!await stillReady()) return { status: 'degraded', reason: 'changed' } as const
    signal.throwIfAborted()
    const result = await client.request({ method: 'tools/call', params: { name, arguments: args } }, { signal })
    if (!('content' in result) || !Array.isArray(result.content)) throw new Error('Invalid upstream result')
    const data = clean({ content: result.content, structuredContent: result.structuredContent }, credential)
    if (Buffer.byteLength(JSON.stringify(data, null, 2)) > 5 * 1024 * 1024) throw new Error('Result too large')
    return { status: 'ok', isError: result.isError === true, data } as const
  })
}
