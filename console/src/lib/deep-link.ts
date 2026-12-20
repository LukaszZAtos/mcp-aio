/**
 * Stable links for a route and a tool.
 *
 * A route already lives in `?view=`. A tool adds `&tool=<name>` (canonical
 * `?view=mcp-catalog&tool=<name>`; the short `?view=tools` alias also opens the
 * catalog). A profile or group filter uses `profile=` or `group=`. All values
 * are cleaned and capped by `cleanSearch`, so a hand-edited link cannot break a
 * view or stuff the URL.
 */
import { cleanSearch, withParam } from './view-url'

export const TOOL_VIEW = 'mcp-catalog'
export const TOOL_PARAM = 'tool'
export const PROFILE_PARAM = 'profile'
export const GROUP_PARAM = 'group'

export interface DeepLinkTarget {
  tool: string | null
  profile: string | null
  group: string | null
}

function readOne(search: string, name: string): string | null {
  try {
    const raw = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get(name)
    const clean = cleanSearch(raw)
    return clean || null
  } catch {
    return null
  }
}

export function readDeepLink(search: string): DeepLinkTarget {
  return {
    tool: readOne(search, TOOL_PARAM),
    profile: readOne(search, PROFILE_PARAM),
    group: readOne(search, GROUP_PARAM),
  }
}

/** The query string for a tool inside the MCP catalog. */
export function toolDeepLink(toolName: string): string {
  const params = new URLSearchParams()
  params.set('view', TOOL_VIEW)
  params.set(TOOL_PARAM, cleanSearch(toolName))
  return `?${params.toString()}`
}

/** The full absolute tool link a copy button writes to the clipboard. */
export function toolDeepLinkUrl(toolName: string, origin: string, pathname: string): string {
  return `${origin}${pathname}${toolDeepLink(toolName)}`
}

/**
 * Write the deep-link parameters onto a query string. A key that is present is
 * set (or removed when its value is null); a key that is absent stays as is, so
 * a route change can clear all three in one call.
 */
export function withDeepLinkParams(
  search: string,
  next: { tool?: string | null; profile?: string | null; group?: string | null },
): string {
  let out = search
  if ('tool' in next) out = withParam(out, TOOL_PARAM, next.tool ?? null)
  if ('profile' in next) out = withParam(out, PROFILE_PARAM, next.profile ?? null)
  if ('group' in next) out = withParam(out, GROUP_PARAM, next.group ?? null)
  return out
}

/** Share only console navigation fields. Search may still be waiting for its URL timer. */
export function routeDeepLinkUrl(location: Pick<Location, 'origin' | 'pathname' | 'search'>, query: string): string {
  const params = new URLSearchParams(location.search)
  let search = ''
  for (const key of ['view', 'tab', 'lang', TOOL_PARAM, PROFILE_PARAM, GROUP_PARAM]) {
    search = withParam(search, key, params.get(key))
  }
  return location.origin + location.pathname + withParam(search, 'q', query)
}
