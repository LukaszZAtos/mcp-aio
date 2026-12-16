import { useMemo, useState } from 'react'

import { CATALOG_GROUPS, CATALOG_TOOLS } from '../catalog-data'
import { Search } from '../components/icons'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { cx } from '../lib/cx'

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')

const distance = (a: string, b: string) => {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    previous = current
  }
  return previous[b.length] ?? 0
}

/*
  A deterministic nearest group for an empty result: direct and fuzzy name
  similarity to the group id, then word overlap with the snapshot tool names
  and descriptions in that group. No hard-coded suggestions.
*/
function nearestGroup(query: string, activeGroup: string) {
  const q = normalize(query).trim()
  const tokens = q.split(/[^a-z0-9]+/).filter(Boolean)
  const candidates = CATALOG_GROUPS.filter((g) => g.id !== activeGroup || CATALOG_GROUPS.length === 1)
  let best = candidates[0] ?? CATALOG_GROUPS[0]!
  let bestScore = -Infinity

  for (const group of candidates) {
    const id = normalize(group.id)
    const words = id.split(/[^a-z0-9]+/).filter(Boolean)
    let score = 0
    if (q && id.includes(q)) score += 100
    if (q && q.includes(id)) score += 80
    for (const token of tokens) {
      if (id.includes(token)) score += 20
      if (token.length >= 3) {
        const closest = words.reduce((min, word) => Math.min(min, distance(token, word)), 99)
        const longest = Math.max(token.length, ...words.map((word) => word.length))
        if (closest <= 2) score += Math.max(0, 12 - closest * 4) * (token.length / Math.max(1, longest))
      }
    }
    let toolScore = 0
    for (const tool of CATALOG_TOOLS) {
      if (!tool.groups.includes(group.id)) continue
      const name = normalize(tool.name)
      const nameWords = name.split(/[^a-z0-9]+/).filter(Boolean)
      const description = normalize(tool.description)
      for (const token of tokens) {
        if (token.length < 2) continue
        if (name.includes(token)) toolScore += 12
        else if (token.length >= 4 && nameWords.some((word) => distance(word, token) <= 1)) toolScore += 6
        if (description.includes(token)) toolScore += 2
      }
    }
    score += toolScore + group.tools * 0.001
    if (score > bestScore || (score === bestScore && group.id < best.id)) {
      best = group
      bestScore = score
    }
  }
  return best
}

export default function CatalogSearchPanel() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('all')
  const [showAll, setShowAll] = useState(false)

  const tokens = useMemo(() => normalize(query).trim().split(/[^a-z0-9]+/).filter(Boolean), [query])
  const filtering = query.trim() !== '' || group !== 'all'

  const matched = useMemo(() => {
    return CATALOG_TOOLS.filter((tool) => {
      if (group !== 'all' && !tool.groups.includes(group)) return false
      if (tokens.length === 0) return true
      const profileText = tool.profiles
        .map((id) => `${id} ${t.profiles[id as keyof typeof t.profiles]?.label ?? ''}`)
        .join(' ')
      const haystack = normalize(`${tool.name} ${tool.description} ${tool.groups.join(' ')} ${profileText}`)
      return tokens.every((token) => haystack.includes(token))
    })
  }, [group, tokens, t.profiles])

  const nearest = useMemo(
    () => (matched.length === 0 ? nearestGroup(query, group) : null),
    [group, matched.length, query],
  )

  if (!lazy) {
    return (
      <p role="status" className="t-mono text-faint">
        {t.catalogSearch.loading}
      </p>
    )
  }
  const c = lazy.catalogSearchPanel
  const activeGroupName = group !== 'all' ? t.catalogue.groups.find((item) => item.id === group)?.name : null
  const activeGroupBody = group !== 'all' ? (lazy.groupBodies as Record<string, string>)[group] : undefined
  const visible = filtering || showAll ? matched : matched.slice(0, 12)
  const chip = (on: boolean) =>
    cx(
      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 t-mono transition-colors',
      on ? 'border-brand/50 bg-brand text-on-brand' : 'border-line-strong bg-raised text-muted hover:text-fg',
    )

  return (
    <div className="grid gap-6" data-catalog-tools={CATALOG_TOOLS.length} data-catalog-groups={CATALOG_GROUPS.length}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="t-mono text-fg" data-catalog-counter>
          {c.counter(CATALOG_TOOLS.length, CATALOG_GROUPS.length)}
        </p>
        <p aria-live="polite" className="t-mono text-faint">
          {filtering ? c.searchSummary(matched.length) : c.results(visible.length, CATALOG_TOOLS.length)}
        </p>
      </div>

      <div className="relative max-w-[520px]">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
        <label htmlFor="catalog-tool-search" className="sr-only">
          {c.searchLabel}
        </label>
        <input
          id="catalog-tool-search"
          type="search"
          value={query}
          autoFocus
          onChange={(event) => {
            setQuery(event.target.value)
            setShowAll(false)
          }}
          placeholder={c.placeholder}
          className="h-10 w-full rounded-control border border-line-strong bg-raised pr-3 pl-9 t-body-sm text-fg transition-colors placeholder:text-faint focus:border-brand/50 focus:ring-2 focus:ring-brand/20 focus:outline-none"
        />
      </div>

      <div>
        <p id="catalog-group-filter-label" className="t-mono text-faint">
          {c.groupFilterLabel}
        </p>
        <div role="group" aria-labelledby="catalog-group-filter-label" className="mt-2 flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setGroup('all')} aria-pressed={group === 'all'} className={chip(group === 'all')}>
            {c.allGroups}
            <span>{CATALOG_TOOLS.length}</span>
          </button>
          {CATALOG_GROUPS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setGroup(group === item.id ? 'all' : item.id)}
              aria-pressed={group === item.id}
              className={chip(group === item.id)}
            >
              {item.id}
              <span>{item.tools}</span>
            </button>
          ))}
        </div>
        {group !== 'all' && activeGroupBody && (
          <p className="mt-3 max-w-[72ch] t-body-sm leading-[1.45] text-muted">
            {activeGroupName && <span className="font-semibold text-fg">{activeGroupName}: </span>}
            {activeGroupBody}
          </p>
        )}
      </div>

      {matched.length === 0 ? (
        <div role="status" className="rounded-card border border-line-strong bg-raised p-5">
          <p className="t-h3 text-fg">{c.emptyTitle}</p>
          <p className="mt-2 max-w-[68ch] t-body-sm text-muted">
            {group !== 'all' ? c.emptyInGroup(group, query.trim()) : c.emptyQuery(query.trim())}
          </p>
          {nearest && (
            <div className="mt-4 border-t border-line pt-4">
              <p className="t-mono uppercase tracking-[0.12em] text-faint">{c.nearestLabel}</p>
              <p className="mt-1 t-body-sm text-fg">{c.nearestNote(nearest.id, nearest.tools)}</p>
              <button
                type="button"
                onClick={() => {
                  setGroup(nearest.id)
                  setQuery('')
                  setShowAll(false)
                }}
                className="mt-3 inline-flex items-center gap-2 rounded-control border border-brand/40 bg-raised px-3 py-2 t-body-sm text-brand-text transition-colors hover:border-brand"
              >
                {c.showNearest(nearest.id)}
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setQuery('')
              setGroup('all')
              setShowAll(false)
            }}
            className="mt-4 t-mono text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
          >
            {c.resetFilters}
          </button>
        </div>
      ) : (
        <>
          <ul className="grid gap-x-10 md:grid-cols-2" aria-label={c.results(matched.length, matched.length)}>
            {visible.map((tool) => (
              <li
                key={tool.name}
                data-tool={tool.name}
                data-groups={tool.groups.join(' ')}
                data-profiles={tool.profiles.join(' ')}
                className="border-t border-line py-3"
              >
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h3 className="font-mono text-[13px] leading-[1.5] break-all text-fg">{tool.name}</h3>
                  <span className="t-mono text-faint">
                    {c.groupLabel}: {tool.groups.join(', ')}
                  </span>
                </div>
                <p className="mt-1 t-body-sm leading-[1.4] text-muted">{tool.description}</p>
                <p className="mt-1.5 t-mono text-brand-text">
                  {c.profilesLabel}:{' '}
                  {tool.profiles
                    .map((id) => t.profiles[id as keyof typeof t.profiles]?.label ?? id)
                    .join(', ')}
                </p>
              </li>
            ))}
          </ul>
          {!filtering && !showAll && matched.length > visible.length && (
            <div>
              <button
                type="button"
                onClick={() => setShowAll(true)}
                className="t-mono text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
              >
                {c.showAll(matched.length)}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
