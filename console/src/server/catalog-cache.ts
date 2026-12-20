import type { Client } from '@modelcontextprotocol/client'

type Definitions = Awaited<ReturnType<Client['listTools']>>['tools']

/** One short-lived entry per console instance. Never cache the enriched HTTP response. */
export function createCatalogCache(ttlMs = 10_000, now = () => performance.now()) {
  let entry: { key: string; expires: number; tools: Definitions } | undefined
  const cancelled = new Error('catalog_owner_cancelled')
  let pending: { key: string; invalidated: boolean; result: Promise<Definitions> } | undefined
  async function get(key: string | null, load: () => Promise<Definitions>, signal?: AbortSignal): Promise<Definitions> {
    signal?.throwIfAborted()
    if (entry && entry.key === key && now() < entry.expires) return entry.tools
    if (pending && key === pending.key) {
      const shared = pending
      try {
        return await shared.result
      } catch (error) {
        // A request owns its in-memory transports. If it timed out or failed
        // elsewhere, let remaining callers elect a new owner with fresh resources.
        if (error !== cancelled) throw error
        signal?.throwIfAborted()
        return shared.invalidated ? load() : get(key, load, signal)
      }
    }
    entry = undefined
    if (pending) pending.invalidated = true
    pending = undefined
    if (key === null) return load()

    let abort!: () => void
    const interrupted = new Promise<never>((_, reject) => {
      abort = () => reject(cancelled)
    })
    signal?.addEventListener('abort', abort, { once: true })
    const current = { key, invalidated: false, result: Promise.race([interrupted, Promise.resolve().then(() => {
      signal?.throwIfAborted()
      return load()
    })]) }
    pending = current
    try {
      const tools = await current.result
      if (pending === current) entry = { key, expires: now() + ttlMs, tools }
      return tools
    } finally {
      signal?.removeEventListener('abort', abort)
      if (pending === current) pending = undefined
    }
  }
  return get
}
