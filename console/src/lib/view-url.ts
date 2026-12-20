/**
 * The URL carries the view state: the route, the search text and the open tab.
 *
 *   ?view=coordination-hub&q=lock&tab=blackboard_locks
 *
 * The three parameters live together and each one disappears from the URL when
 * it carries no information: the default route, an empty search and the default
 * tab are the absence of the parameter. Everything else keeps its place, so a
 * `(lang=en)` or any other parameter survives a route change.
 *
 * The module is pure on purpose: `parseViewUrl` and `composeViewUrl` take a
 * query string and give one back, so the tests can cover Polish letters, spaces
 * and symbols without a browser.
 */

export const DEFAULT_VIEW = 'overview'
export const VIEW_PARAM = 'view'
export const QUERY_PARAM = 'q'
export const TAB_PARAM = 'tab'

/** Short aliases that open an existing route, so a pasted link still works. */
export const VIEW_ALIASES: Record<string, string> = { tools: 'mcp-catalog' }

/** The longest search the console keeps in the URL. */
export const MAX_QUERY_LENGTH = 120

export interface ViewUrlOptions {
  /** The routes the console knows, in navigation order. */
  views: readonly string[]
  defaultView?: string
  /** The tabs of the current route; an unknown tab is dropped. */
  tabs?: readonly string[]
  defaultTab?: string | null
}

export interface ViewUrlState {
  view: string
  q: string
  tab: string | null
}

/**
 * A search is one line of text: control characters go, the edges are trimmed
 * and the length is capped. An empty result means "no search".
 */
export function cleanSearch(text: string | null | undefined): string {
  return (text ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_QUERY_LENGTH)
}

/** True when the text holds the search as a word fragment, ignoring case. */
export function matchesSearch(text: string | null | undefined, search: string): boolean {
  const needle = cleanSearch(search).toLocaleLowerCase()
  if (!needle) return true
  return (text ?? '').toLocaleLowerCase().includes(needle)
}

/** Read the three parameters. Unknown values fall back to the defaults. */
export function parseViewUrl(search: string, options: ViewUrlOptions): ViewUrlState {
  const defaultView = options.defaultView ?? DEFAULT_VIEW
  const params = toParams(search)
  const rawView = params.get(VIEW_PARAM)
  const askedView = rawView ? (VIEW_ALIASES[rawView] ?? rawView) : rawView
  const view = askedView && options.views.includes(askedView) ? askedView : defaultView
  const q = cleanSearch(params.get(QUERY_PARAM))
  const tabs = options.tabs ?? []
  const defaultTab = options.defaultTab ?? null
  const askedTab = params.get(TAB_PARAM)
  const tab = askedTab && tabs.includes(askedTab) && askedTab !== defaultTab ? askedTab : null
  return { view, q, tab }
}

/**
 * Write the three parameters onto an existing query string. A parameter that
 * carries no information is removed, so the URL never keeps a stale `q=` or
 * `tab=` around. A parameter the console does not own (like `lang`) is kept.
 */
export function composeViewUrl(search: string, state: ViewUrlState, options: ViewUrlOptions): string {
  const params = toParams(search)
  const defaultView = options.defaultView ?? DEFAULT_VIEW
  const defaultTab = options.defaultTab ?? null

  params.delete(VIEW_PARAM)
  params.delete(QUERY_PARAM)
  params.delete(TAB_PARAM)

  if (state.view !== defaultView) params.set(VIEW_PARAM, state.view)
  const q = cleanSearch(state.q)
  if (q) params.set(QUERY_PARAM, q)
  if (state.tab && state.tab !== defaultTab) params.set(TAB_PARAM, state.tab)

  const text = params.toString()
  return text ? `?${text}` : ''
}

/**
 * Set or remove one parameter and keep every other parameter in place. The
 * search field and the tab use this, so neither one can drop the route or the
 * other's value.
 */
export function withParam(search: string, name: string, value: string | null): string {
  const params = toParams(search)
  const clean = value === null ? '' : cleanSearch(value)
  if (clean) params.set(name, clean)
  else params.delete(name)
  const text = params.toString()
  return text ? `?${text}` : ''
}

/** The path plus the written query string, ready for `history.pushState`. */
export function viewUrl(pathname: string, search: string, state: ViewUrlState, options: ViewUrlOptions): string {
  return `${pathname}${composeViewUrl(search, state, options)}`
}

/**
 * `URLSearchParams` keeps `+` for a space, so the text the user typed comes
 * back unchanged. A leading `?` is optional, which lets a caller pass
 * `window.location.search` unchanged.
 */
function toParams(search: string): URLSearchParams {
  return new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
}
