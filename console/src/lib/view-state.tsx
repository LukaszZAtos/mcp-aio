/**
 * React bindings for the view state in the URL.
 *
 * `ViewSearchProvider` owns `?q=` for the whole console: the header field and
 * the field of every route write the same value, so there is one search and it
 * survives a route change only when the route keeps it. `useUrlTab` keeps one
 * tab group in `?tab=` without a history entry per click.
 *
 * Both read the live query string at the moment they write, so a write never
 * drops a parameter the other one owns.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { TAB_PARAM, withParam } from './view-url'

type SearchWriter = (text: string, immediate?: boolean) => void

interface SearchContextValue {
  query: string
  setQuery: SearchWriter
}

const SearchContext = createContext<SearchContextValue>({ query: '', setQuery: () => {} })

export function ViewSearchProvider({
  query,
  setQuery,
  children,
}: {
  query: string
  setQuery: SearchWriter
  children: ReactNode
}) {
  const value = useMemo(() => ({ query, setQuery }), [query, setQuery])
  return <SearchContext.Provider value={value}>{children}</SearchContext.Provider>
}

/** The search text the URL carries, ready for a list or a table to filter on. */
export function useViewSearch(): string {
  return useContext(SearchContext).query
}

/**
 * A drop-in for `useState('')` on a list or table search: the value comes from
 * `?q=` and every write reaches the URL after the console's debounce. An
 * existing `onChange={(e) => setText(e.target.value)}` keeps working, and two
 * routes never disagree about what the search is.
 */
export function useViewSearchField(): [string, SearchWriter] {
  const { query, setQuery } = useContext(SearchContext)
  return [query, setQuery]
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
export function useUrlTab<T extends string>(tabs: readonly T[], defaultTab: T): [T, (next: T) => void] {
  const tabKey = tabs.join('|')
  const read = useCallback((): T => {
    const asked = readParam(TAB_PARAM)
    const known = tabKey.split('|')
    return asked && known.includes(asked) ? (asked as T) : defaultTab
  }, [tabKey, defaultTab])
  const [tab, setTabState] = useState<T>(read)

  useEffect(() => {
    const onPop = () => setTabState(read())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [read])

  const setTab = useCallback(
    (next: T) => {
      setTabState(next)
      replaceSearch(withParam(window.location.search, TAB_PARAM, next === defaultTab ? null : next))
    },
    [defaultTab],
  )

  return [tab, setTab]
}
