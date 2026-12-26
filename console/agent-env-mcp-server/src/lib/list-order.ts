import { ProtocolError, type McpServer } from '@modelcontextprotocol/server'

/**
 * Deterministic lists for the 2026-07-28 revision (roadmap P2).
 *
 * The SDK builds `tools/list`, `prompts/list`, `resources/list` and
 * `resources/templates/list` straight out of its registries, so the order is the
 * order the groups happened to register in and the answer carries no pagination
 * cursor and no cache hint. Three problems follow:
 *
 *   1. Two processes that register the same groups in a different order answer
 *      with different bytes, so a client that diffs the listing sees a change
 *      that is not there.
 *   2. A list of a few hundred tools is sent in one message and cannot be read
 *      page by page.
 *   3. A 2026-07-28 client is told `ttlMs: 0`, so it re-fetches a list that
 *      cannot change until the process restarts.
 *
 * This module wraps the list handlers the SDK installed. The wrapper sorts,
 * pages and leaves the encoding to the SDK, so the modern era still fills
 * `ttlMs` / `cacheScope` at its own seam and the 2025 era is byte-for-byte what
 * it was.
 */

/** A page is one message; 500 tool schemas are already a large one. */
export const LIST_PAGE_SIZE = 500

/**
 * How long a list may be reused, and by whom.
 *
 * Every list here is already narrowed to the caller's tool profile, the groups
 * a token may reach and, for resources, the notes and skills of this workspace.
 * A shared cache that answered another client from it would hand over tool
 * names that profile never exposed, so every list is `private`: only the client
 * that asked may keep it.
 *
 * The lifetimes follow what can change the answer:
 *
 * - `tools/list` — fixed at boot; tools are registered once, so ten minutes is
 *   safe and a client that reconnects inside one session pays for the listing
 *   once.
 * - `prompts/list` — a prompt list is fixed at boot too, but a prompt body
 *   reads the stores when it runs; five minutes keeps the list fresh for a
 *   client that watched a resource notification.
 * - `resources/list` and `resources/templates/list` — memory notes and skills
 *   appear as resources while the process is up, so half a minute limits how
 *   long a client can miss a note that was just written.
 */
export const LIST_CACHE_HINTS = {
  'tools/list': { ttlMs: 600_000, cacheScope: 'private' },
  'prompts/list': { ttlMs: 300_000, cacheScope: 'private' },
  'resources/list': { ttlMs: 30_000, cacheScope: 'private' },
  'resources/templates/list': { ttlMs: 30_000, cacheScope: 'private' },
} as const

/** The methods this module owns, in the order the console documents them. */
export const LIST_METHODS = ['tools/list', 'prompts/list', 'resources/list', 'resources/templates/list'] as const

type ListMethod = (typeof LIST_METHODS)[number]

/** Which field of the result holds the items. */
const RESULT_FIELD: Record<ListMethod, string> = {
  'tools/list': 'tools',
  'prompts/list': 'prompts',
  'resources/list': 'resources',
  'resources/templates/list': 'resourceTemplates',
}

/**
 * A sort key is a name first and an identifier second, so two entries that
 * share a name still have one fixed place: `name` then `uri` (or `uriTemplate`)
 * for resources, `name` then `name` for tools and prompts.
 */
function sortKeyOf(item: unknown): [string, string] {
  const record = (item ?? {}) as Record<string, unknown>
  const name = typeof record.name === 'string' ? record.name : ''
  const id =
    typeof record.uri === 'string'
      ? record.uri
      : typeof record.uriTemplate === 'string'
        ? record.uriTemplate
        : typeof record.id === 'string'
          ? record.id
          : name
  const primary = name || id
  return [primary, name ? id : '']
}

/**
 * Comparison by UTF-16 code unit, never by locale: `localeCompare` answers
 * differently under a different `LANG`, and the same list must sort the same in
 * every process.
 */
function compareKeys(a: [string, string], b: [string, string]): number {
  if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1
  if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1
  return 0
}

/**
 * A cursor names the last item of the page it came with, base64url-encoded so
 * the value stays opaque to a client. It is not an index: inserting or removing
 * an earlier item does not move it, and a client that re-sends it gets the
 * items that sort after that name.
 */
export function encodeCursor(item: unknown): string {
  return Buffer.from(JSON.stringify(sortKeyOf(item)), 'utf8').toString('base64url')
}

/** Accept only the canonical encoding emitted by encodeCursor. */
export function decodeCursor(cursor: string | undefined): [string, string] | null {
  if (!cursor) return null
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown
    if (!Array.isArray(parsed) || parsed.length !== 2) return null
    const [first, second] = parsed
    if (typeof first !== 'string' || typeof second !== 'string') return null
    // Buffer.from tolerates stray characters and silently replaces invalid UTF-8.
    if (Buffer.from(JSON.stringify(parsed), 'utf8').toString('base64url') !== cursor) return null
    return [first, second]
  } catch {
    return null
  }
}

function requireCursor(value: unknown): [string, string] | null {
  if (value === undefined) return null
  const key = typeof value === 'string' && decodeCursor(value)
  if (!key) throw new ProtocolError(-32602, 'Invalid list cursor. Omit cursor to start from the first page.')
  return key
}

export interface ListPage<T> {
  items: T[]
  nextCursor?: string
}

/**
 * Sorts the whole list, then returns the page that follows `cursor`.
 *
 * The sort happens before the cut, so a page boundary never depends on the
 * registration order: page N of two processes that registered the same items in
 * a different order holds the same items in the same order.
 */
export function orderAndPage<T>(items: readonly T[], cursor: string | undefined, pageSize = LIST_PAGE_SIZE): ListPage<T> {
  return pageAfter(items, requireCursor(cursor), pageSize)
}

function pageAfter<T>(items: readonly T[], after: [string, string] | null, pageSize: number): ListPage<T> {
  const sorted = [...items].sort((a, b) => compareKeys(sortKeyOf(a), sortKeyOf(b)))
  let start = 0
  if (after) {
    const found = sorted.findIndex((item) => compareKeys(sortKeyOf(item), after) > 0)
    start = found === -1 ? sorted.length : found
  }
  const end = Math.min(sorted.length, start + pageSize)
  const page = sorted.slice(start, end)
  if (end < sorted.length && page.length > 0) {
    return { items: page, nextCursor: encodeCursor(page[page.length - 1]) }
  }
  return { items: page }
}

/** The shape of the low-level server the SDK keeps its handlers in. */
interface HandlerSeam {
  _requestHandlers?: Map<string, unknown>
  setRequestHandler: (method: string, handler: unknown) => void
}

function handlerSeam(server: McpServer): HandlerSeam {
  const low = (server as unknown as { server?: HandlerSeam }).server
  if (!low || !(low._requestHandlers instanceof Map)) {
    throw new Error('list-order: the SDK no longer keeps its request handlers in _requestHandlers')
  }
  return low
}

/**
 * Makes every list deterministic, paginated and cacheable. Call it after the
 * last registration: the handlers it wraps are the ones the SDK installed.
 */
export function installDeterministicListings(server: McpServer): void {
  const seam = handlerSeam(server)
  for (const method of LIST_METHODS) {
    const previous = seam._requestHandlers?.get(method)
    // A server without that capability installed no handler, and has no list.
    if (typeof previous !== 'function') continue
    const field = RESULT_FIELD[method]
    const handler = async (request: unknown, context: unknown) => {
      const after = requireCursor((request as { params?: { cursor?: unknown } } | undefined)?.params?.cursor)
      const result = (await (previous as (r: unknown, c: unknown) => Promise<unknown>)(request, context)) as
        | Record<string, unknown>
        | undefined
      const items = result && Array.isArray(result[field]) ? (result[field] as unknown[]) : null
      if (!result || !items) return result
      const page = pageAfter(items, after, LIST_PAGE_SIZE)
      const next: Record<string, unknown> = { ...result, [field]: page.items }
      if (page.nextCursor) next.nextCursor = page.nextCursor
      else delete next.nextCursor
      return next
    }
    // `setRequestHandler` is the public seam; it keeps the SDK's own wrapping of
    // the handler (result validation, era-aware encoding) in place.
    seam.setRequestHandler(method, handler)
  }
}
