import type { Client } from '@modelcontextprotocol/client'

type Definitions = Awaited<ReturnType<Client['listTools']>>['tools']

/** One short-lived entry per console instance. Never cache the enriched HTTP response. */
export function createCatalogCache(ttlMs = 10_000, now = () => performance.now()) {
  let entry: { key: string; expires: number; tools: Definitions } | undefined
  let generation = 0
  return async (key: string | null, load: () => Promise<Definitions>): Promise<Definitions> => {
    if (entry && entry.key === key && now() < entry.expires) return entry.tools
    // Dynamic registrations bypass and invalidate the last static snapshot.
    entry = undefined
    const id = ++generation
    const tools = await load()
    if (key !== null && generation === id) entry = { key, expires: now() + ttlMs, tools }
    return tools
  }
}
