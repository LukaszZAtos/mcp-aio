/**
 * React bindings for the view state in the URL.
 *
 * `ViewSearchProvider` hands the current `?q=` text to the views, and
 * `useUrlTab` keeps one tab group in `?tab=` without a history entry per click.
 * Both read the live query string at the moment they write, so a write never
 * drops a parameter the other one owns.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { composeViewUrl, parseViewUrl, QUERY_PARAM, TAB_PARAM, withParam, type ViewUrlOptions } from './view-url'

const SearchContext = createContext('')

export function ViewSearchProvider({ query, children }: { query: string; children: ReactNode }) {
  return <SearchContext.Provider value={query}>{children}</SearchContext.Provider>
}

/** The search text the URL carries, ready for a list or a table to filter on. */
export function useViewSearch(): string {
  return useContext(SearchContext)
}

/** Read one parameter from the live URL. */
export function readParam(name: string): string {
  try {
    return new URLSearchParams(window.location.search).get(name) ?? ''
  } catch {
    return ''
  }
}

/**
 * Replace the URL in place. A search that is typed or a tab that is clicked is
 * a state change, not a place to go back to: only a route change pushes.
 */
export function replaceSearch(search: string): void {
  try {
    const url = `${window.location.pathname}${search}${window.location.hash}`
    window.history.replaceState(null, '', url)
  } catch {
    // No history object means the state stays in memory.
  }
}

/**
 * One tab group, stored in `?tab=`. The default tab is the absence of the
 * parameter, the value is validated against the tabs the route offers, and a
 * browser back step re-reads it.
 */
export function useUrlTab(tabs: readonly string[], defaultTab: string): [string, (next: string) => void] {
  const tabKey = tabs.join('|')
  const read = useCallback((): string => {
    const asked = readParam(TAB_PARAM)
    const known = tabKey.split('|')
    return asked && known.includes(asked) && asked !== defaultTab ? asked : defaultTab
  }, [tabKey, defaultTab])
  const [tab, setTabState] = useState<string>(read)

  useEffect(() => {
    const onPop = () => setTabState(read())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [read])

  const setTab = useCallback(
    (next: string) => {
      setTabState(next)
      try {
        replaceSearch(withParam(window.location.search, TAB_PARAM, next === defaultTab ? null : next))
      } catch {
        // A window without history keeps the tab in memory only.
      }
    },
    [defaultTab],
  )

  return [tab, setTab]
}

/**
 * The three parameters as one value. `?view=` and `?q=` move together, so the
 * state written by one never leaves the other behind.
 */
export function useViewUrlState(options: ViewUrlOptions): {
  state: ReturnType<typeof parseViewUrl>
  write: (next: { view?: string; q?: string; tab?: string | null }, mode: 'push' | 'replace') => void
} {
  const views = options.views.join('|')
  const tabs = (options.tabs ?? []).join('|')
  const defaultView = options.defaultView ?? 'overview'
  const defaultTab = options.defaultTab ?? null
  const stable = useMemo<ViewUrlOptions>(
    () => ({ views: views.split('|'), defaultView, tabs: tabs ? tabs.split('|') : [], defaultTab }),
    [views, tabs, defaultView, defaultTab],
  )

  const [state, setState] = useState(() => parseViewUrl(window.location.search, stable))
  const stateRef = useRef(state)
  stateRef.current = state

  useEffect(() => {
    const onPop = () => setState(parseViewUrl(window.location.search, stable))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [stable])

  const write = useCallback(
    (next: { view?: string; q?: string; tab?: string | null }, mode: 'push' | 'replace') => {
      const merged = { ...stateRef.current, ...next }
      setState(merged)
      const search = composeViewUrl(window.location.search, merged, stable)
      try {
        const url = `${window.location.pathname}${search}${window.location.hash}`
        if (mode === 'push') window.history.pushState(null, '', url)
        else window.history.replaceState(null, '', url)
      } catch {
        // No history object: the state stays in memory.
      }
    },
    [stable],
  )

  return { state, write }
}

export { QUERY_PARAM, TAB_PARAM }
