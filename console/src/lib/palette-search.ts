/**
 * Search over the whole console: routes, registry tools and recent audit calls.
 *
 * Everything here is synchronous and bounded: no network calls per keystroke,
 * no timers and no state, so typing stays cheap on 43 routes and 375 tools and
 * a keyboard selection maps to one URL in one step.
 */

export interface PaletteRoute {
  id: string
  label: string
  short: string
}

export interface PaletteTool {
  name: string
  group: string
  profiles: string[]
  title?: string
}

export interface PaletteCall {
  id: string
  tool: string
  ts: string
  sessionId?: string
}

export type PaletteSource = 'routes' | 'tools' | 'calls'

export interface PaletteOption {
  key: string
  kind: 'route' | 'tool' | 'call'
  id: string
  label: string
  detail: string
  group?: string
  profiles?: string[]
  ts?: string
  search: string
}

export interface PaletteGroup {
  source: PaletteSource
  total: number
  options: PaletteOption[]
}

export interface PaletteBuild {
  groups: PaletteGroup[]
  options: PaletteOption[]
  suggestions: PaletteOption[]
  totalMatches: number
}

export interface PaletteData {
  routes: PaletteRoute[]
  tools: PaletteTool[]
  calls: PaletteCall[]
}

export const PALETTE_GROUP_LIMIT = 12

/** Lower case, no diacritics and separators as spaces so `task list` finds `task_list`. */
export function foldPaletteText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .trim()
}

export function isPaletteShortcut(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean {
  if (event.altKey) return false
  return (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k'
}

export function routePaletteOption(route: PaletteRoute): PaletteOption {
  return {
    key: `route:${route.id}`,
    kind: 'route',
    id: route.id,
    label: route.label,
    detail: route.short,
    search: `${route.id} ${route.label} ${route.short}`,
  }
}

function toolPaletteOption(tool: PaletteTool): PaletteOption {
  const profiles = tool.profiles ?? []
  return {
    key: `tool:${tool.name}`,
    kind: 'tool',
    id: tool.name,
    label: tool.name,
    detail: tool.group,
    group: tool.group,
    profiles,
    search: `${tool.name} ${tool.title ?? ''} ${tool.group} ${profiles.join(' ')}`,
  }
}

function callPaletteOption(call: PaletteCall): PaletteOption {
  return {
    key: `call:${call.id}`,
    kind: 'call',
    id: call.id,
    label: call.tool,
    detail: call.ts,
    ts: call.ts,
    search: `${call.tool} ${call.ts} ${call.sessionId ?? ''}`,
  }
}

function matchesTokens(tokens: string[], text: string): boolean {
  if (tokens.length === 0) return true
  const haystack = foldPaletteText(text)
  return tokens.every((token) => haystack.includes(token))
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (a.length === 0) return b.length
  if (b.length === 0) return a.length
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost)
    }
    previous = current
  }
  return previous[b.length]!
}

function routeSimilarity(route: PaletteRoute, query: string): number {
  const needle = foldPaletteText(query)
  if (!needle) return 0
  const fields = [route.label, route.short, route.id].map(foldPaletteText)
  let best = 0
  for (const field of fields) {
    if (!field) continue
    if (field === needle) {
      best = Math.max(best, 1)
      continue
    }
    if (field.startsWith(needle)) best = Math.max(best, 0.92)
    else if (field.includes(needle)) best = Math.max(best, 0.82)
    else if (needle.includes(field)) best = Math.max(best, 0.7)
    const distance = levenshtein(needle, field)
    const score = 1 - distance / Math.max(needle.length, field.length, 1)
    best = Math.max(best, score)
  }
  return best
}

/** Two routes closest to a query that matched nothing, in the current language. */
export function nearestPaletteRoutes(routes: PaletteRoute[], query: string, count = 2): PaletteRoute[] {
  return routes
    .map((route, index) => ({ route, index, score: routeSimilarity(route, query) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, count)
    .map((entry) => entry.route)
}

export function buildPaletteResults(
  data: PaletteData,
  query: string,
  limit = PALETTE_GROUP_LIMIT,
): PaletteBuild {
  const tokens = foldPaletteText(query).split(' ').filter(Boolean)

  const routeOptions = data.routes
    .map(routePaletteOption)
    .filter((option) => matchesTokens(tokens, option.search))
  const toolOptions = data.tools
    .map(toolPaletteOption)
    .filter((option) => matchesTokens(tokens, option.search))
  const callOptions = data.calls
    .map(callPaletteOption)
    .filter((option) => matchesTokens(tokens, option.search))

  const allGroups: PaletteGroup[] = [
    { source: 'routes', total: routeOptions.length, options: routeOptions.slice(0, limit) },
    { source: 'tools', total: toolOptions.length, options: toolOptions.slice(0, limit) },
    { source: 'calls', total: callOptions.length, options: callOptions.slice(0, limit) },
  ]
  const groups = allGroups.filter((group) => group.total > 0)
  const options = groups.flatMap((group) => group.options)
  const totalMatches = allGroups.reduce((sum, group) => sum + group.total, 0)
  const trimmed = query.trim()
  const suggestions =
    trimmed && totalMatches === 0
      ? nearestPaletteRoutes(data.routes, trimmed, 2).map(routePaletteOption)
      : []

  return { groups, options, suggestions, totalMatches }
}

/** The route and optional record a keyboard selection opens. */
export function resolvePaletteTarget(option: Pick<PaletteOption, 'kind' | 'id'>): {
  view: string
  entityId?: string
} {
  if (option.kind === 'tool') return { view: 'mcp-catalog', entityId: option.id }
  if (option.kind === 'call') return { view: 'audit', entityId: option.id }
  return { view: option.id }
}
