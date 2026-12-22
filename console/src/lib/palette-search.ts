/**
 * Search over the whole console: routes, registry tools, client profiles, tool
 * groups, settings and recent audit calls.
 *
 * Everything here is synchronous and bounded: no network calls per keystroke,
 * no timers and no state, so typing stays cheap on 50 routes and 382 tools and
 * a keyboard selection maps to one URL in one step. Matching is fuzzy on the
 * name and on the description: all query words must hit one field (or a close
 * spelling of a word), and a hit in the name ranks above a hit only in the
 * description. Recently used entries come first in their own group.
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
  description?: string
}

export interface PaletteCall {
  id: string
  tool: string
  ts: string
  sessionId?: string
}

export interface PaletteSetting {
  id: string
  label: string
  detail?: string
  /** Extra words a person may type, in every interface language. */
  keywords?: string
}

export type PaletteSource =
  | 'recent'
  | 'routes'
  | 'tools'
  | 'profiles'
  | 'groups'
  | 'settings'
  | 'calls'

export type PaletteKind = 'route' | 'tool' | 'profile' | 'group' | 'setting' | 'call'

export interface PaletteOption {
  key: string
  kind: PaletteKind
  id: string
  label: string
  detail: string
  /** Number of tools for a profile or a group. */
  count?: number
  group?: string
  profiles?: string[]
  description?: string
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
  settings?: PaletteSetting[]
  /** Option keys in most-recent-first order. */
  recent?: string[]
}

export const PALETTE_GROUP_LIMIT = 12
export const PALETTE_RECENT_LIMIT = 6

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
    description: tool.description ?? tool.title ?? '',
    search: `${tool.name} ${tool.title ?? ''} ${tool.description ?? ''} ${tool.group} ${profiles.join(' ')}`,
  }
}

function profilePaletteOption(profile: string, count: number): PaletteOption {
  return {
    key: `profile:${profile}`,
    kind: 'profile',
    id: profile,
    label: profile,
    detail: '',
    count,
    search: `profile ${profile}`,
  }
}

function groupPaletteOption(group: string, count: number): PaletteOption {
  return {
    key: `group:${group}`,
    kind: 'group',
    id: group,
    label: group,
    detail: '',
    count,
    search: `group ${group}`,
  }
}

function settingPaletteOption(setting: PaletteSetting): PaletteOption {
  return {
    key: `setting:${setting.id}`,
    kind: 'setting',
    id: setting.id,
    label: setting.label,
    detail: setting.detail ?? '',
    search: `${setting.id} ${setting.label} ${setting.detail ?? ''} ${setting.keywords ?? ''}`,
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

function isSubsequence(needle: string, haystack: string): boolean {
  let index = 0
  for (const char of haystack) {
    if (char === needle[index]) index += 1
    if (index === needle.length) return true
  }
  return index === needle.length
}

/** Score one query word inside one folded field: 0 means no match. */
function scoreWord(word: string, field: string): number {
  if (!word || !field) return 0
  if (field === word) return 1
  if (field.startsWith(word)) return 0.96
  const at = field.indexOf(word)
  if (at >= 0) {
    const before = at === 0 ? ' ' : field[at - 1]!
    return /[\s._\-/]/.test(before) ? 0.9 : 0.82
  }
  if (word.length >= 3) {
    // A subsequence must stay inside one word, so `cost` cannot match `coding`
    // and `orchestrator` by picking letters across the field.
    for (const candidate of field.split(' ')) {
      if (candidate.length >= word.length && isSubsequence(word, candidate)) {
        return 0.56 + 0.12 * Math.min(1, word.length / Math.max(candidate.length, 1))
      }
    }
  }
  // Edit distance is the widest net, so it starts at six letters; shorter
  // typos still match when they stay a subsequence (for example `serch`).
  if (word.length >= 6) {
    for (const candidate of field.split(' ')) {
      if (!candidate || Math.abs(candidate.length - word.length) > 2) continue
      const distance = levenshtein(word, candidate)
      const limit = word.length >= 8 ? 2 : 1
      if (distance <= limit) return 0.7 - 0.06 * distance
    }
  }
  return 0
}

interface WeightedField {
  text: string
  weight: number
}

/** All query words must hit at least one field; the best score of each word is averaged. */
function scoreFields(words: string[], fields: WeightedField[]): number {
  if (words.length === 0) return 1
  let total = 0
  for (const word of words) {
    let best = 0
    for (const field of fields) {
      const folded = foldPaletteText(field.text)
      if (!folded) continue
      const score = scoreWord(word, folded)
      if (score > 0) best = Math.max(best, score * field.weight)
    }
    if (best === 0) return 0
    total += best
  }
  return total / words.length
}

function optionFields(option: PaletteOption): WeightedField[] {
  if (option.kind === 'route') {
    return [{ text: option.search, weight: 1 }]
  }
  if (option.kind === 'tool') {
    return [
      { text: `${option.id} ${option.label}`, weight: 1 },
      { text: option.description ?? '', weight: 0.88 },
      { text: `${option.group ?? ''} ${(option.profiles ?? []).join(' ')}`, weight: 0.78 },
    ]
  }
  if (option.kind === 'call') {
    return [{ text: option.search, weight: 0.9 }]
  }
  return [
    { text: `${option.id} ${option.label}`, weight: 1 },
    { text: `${option.detail} ${option.search}`, weight: 0.8 },
  ]
}

function scoreOption(option: PaletteOption, words: string[]): number {
  return scoreFields(words, optionFields(option))
}

function rankOptions(options: PaletteOption[], words: string[], limit: number): { options: PaletteOption[]; total: number } {
  if (words.length === 0) return { options: options.slice(0, limit), total: options.length }
  const scored = options
    .map((option, index) => ({ option, index, score: scoreOption(option, words) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
  return { options: scored.slice(0, limit).map((entry) => entry.option), total: scored.length }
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

function derivedProfiles(tools: PaletteTool[]): PaletteOption[] {
  const counts = new Map<string, number>()
  for (const tool of tools) {
    for (const profile of tool.profiles ?? []) {
      counts.set(profile, (counts.get(profile) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([profile, count]) => profilePaletteOption(profile, count))
}

function derivedGroups(tools: PaletteTool[]): PaletteOption[] {
  const counts = new Map<string, number>()
  for (const tool of tools) {
    if (!tool.group) continue
    counts.set(tool.group, (counts.get(tool.group) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([group, count]) => groupPaletteOption(group, count))
}

export function buildPaletteResults(
  data: PaletteData,
  query: string,
  limit = PALETTE_GROUP_LIMIT,
): PaletteBuild {
  const words = foldPaletteText(query).split(' ').filter(Boolean)
  const blank = words.length === 0

  const routeOptions = data.routes.map(routePaletteOption)
  const toolOptions = data.tools.map(toolPaletteOption)
  const profileOptions = derivedProfiles(data.tools)
  const groupOptions = derivedGroups(data.tools)
  const settingOptions = (data.settings ?? []).map(settingPaletteOption)
  const callOptions = data.calls.map(callPaletteOption)

  const allByKey = new Map<string, PaletteOption>()
  for (const option of [
    ...routeOptions,
    ...toolOptions,
    ...profileOptions,
    ...groupOptions,
    ...settingOptions,
    ...callOptions,
  ]) {
    allByKey.set(option.key, option)
  }

  // Recently used entries come first and are not repeated lower down.
  const recentAll = (data.recent ?? [])
    .map((key) => allByKey.get(key))
    .filter((option): option is PaletteOption => Boolean(option))
  const recentScored = recentAll
    .map((option, index) => ({ option, index, score: blank ? 1 : scoreOption(option, words) }))
    .filter((entry) => entry.score > 0)
    .slice(0, PALETTE_RECENT_LIMIT)
    .map((entry) => entry.option)
  const recentKeys = new Set(recentScored.map((option) => option.key))
  const withoutRecent = (options: PaletteOption[]) => options.filter((option) => !recentKeys.has(option.key))

  const ranked = (source: PaletteSource, options: PaletteOption[], includeOnBlank = true) => {
    if (blank && !includeOnBlank) return null
    const result = rankOptions(withoutRecent(options), words, limit)
    if (result.total === 0) return null
    return { source, total: result.total, options: result.options } satisfies PaletteGroup
  }

  const groups: PaletteGroup[] = []
  if (recentScored.length > 0) {
    groups.push({ source: 'recent', total: recentScored.length, options: recentScored })
  }
  const ordered: Array<PaletteGroup | null> = [
    ranked('routes', routeOptions),
    ranked('tools', toolOptions),
    ranked('profiles', profileOptions, false),
    ranked('groups', groupOptions, false),
    ranked('settings', settingOptions, false),
    ranked('calls', callOptions),
  ]
  for (const group of ordered) {
    if (group) groups.push(group)
  }
  const options = groups.flatMap((group) => group.options)
  const totalMatches = groups.reduce((sum, group) => sum + group.total, 0)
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
  profile?: string
  group?: string
  setting?: string
} {
  if (option.kind === 'tool') return { view: 'mcp-catalog', entityId: option.id }
  if (option.kind === 'profile') return { view: 'mcp-catalog', profile: option.id }
  if (option.kind === 'group') return { view: 'mcp-catalog', group: option.id }
  if (option.kind === 'setting') return { view: 'settings', setting: option.id }
  if (option.kind === 'call') return { view: 'audit', entityId: option.id }
  return { view: option.id }
}
