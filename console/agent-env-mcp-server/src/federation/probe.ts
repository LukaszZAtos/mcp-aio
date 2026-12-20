import { withUpstream, type ProbeOptions } from './client.js'
import type { UpstreamRecord } from './store.js'
import { prepareUpstreamSnapshot } from './snapshot.js'
import type { CatalogUsage } from './budget.js'

export type { ProbeClock, ProbeOptions } from './client.js'

export async function probeUpstream(record: UpstreamRecord, usage: readonly CatalogUsage[], options: ProbeOptions = {}) {
  const env = options.env ?? process.env
  const configured = Number(options.timeoutMs ?? env.AGENT_ENV_UPSTREAM_PROBE_TIMEOUT_MS)
  const timeoutMs = Number.isSafeInteger(configured) && configured > 0 ? Math.min(configured, 30_000) : 10_000
  return withUpstream(record, options, 'probe', timeoutMs, async (client, signal, credential) => {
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
      if (tools.length > 500 || (cursor !== undefined && (!cursor || cursors.has(cursor) || cursors.size >= 499))) return { status: 'degraded', reason: 'list_limit' } as const
      if (cursor) cursors.add(cursor)
    } while (cursor)
    return await prepareUpstreamSnapshot({
      name: record.name, id: record.id, pin: record.pin, approveDigest: options.approveDigest, tools, secrets: credential ? [credential] : [],
    }, usage)
  })
}
