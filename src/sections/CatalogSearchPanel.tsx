import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'

import { CATALOG_GROUPS, CATALOG_TOOLS, type CatalogGroup, type CatalogTool } from '../catalog-data'
import { CopyButton } from '../components/CopyButton'
import { Search } from '../components/icons-extra'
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

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'can', 'do', 'for', 'from', 'get', 'has', 'have',
  'help', 'how', 'in', 'into', 'is', 'it', 'its', 'list', 'me', 'my', 'need', 'needs', 'no', 'not', 'of',
  'on', 'or', 'other', 'our', 'out', 'run', 'search', 'server', 'set', 'show', 'that', 'the', 'their',
  'this', 'to', 'tool', 'tools', 'use', 'using', 'want', 'we', 'what', 'when', 'where', 'which', 'who',
  'why', 'with', 'you', 'your', 'mcp', 'group', 'find',
])

const searchTokens = (value: string) =>
  normalize(value).trim().split(/[^a-z0-9]+/).filter((token) => token.length >= 3 && !STOP_WORDS.has(token))

const TOOLS_BY_GROUP = new Map<string, CatalogTool[]>()
for (const tool of CATALOG_TOOLS) {
  for (const id of tool.groups) {
    const list = TOOLS_BY_GROUP.get(id) ?? []
    list.push(tool)
    TOOLS_BY_GROUP.set(id, list)
  }
}

/*
  A deterministic nearest group for an empty result. A group is proposed only
  when the query has a real match in its name or in a tool name/description.
  The score is independent of group size, so a large group cannot win just by
  containing more text; without a match the panel offers popular groups as a
  separate, clearly labelled choice instead.
*/
const NEAREST_MIN_SCORE = 12

function nearestGroup(query: string, activeGroup: string): CatalogGroup | null {
  const tokens = [...new Set(searchTokens(query))]
  if (tokens.length === 0) return null
  const phrase = tokens.join(' ')
  const candidates = CATALOG_GROUPS.filter((item) => item.id !== activeGroup || CATALOG_GROUPS.length === 1)
  let best: CatalogGroup | null = null
  let bestScore = 0

  for (const item of candidates) {
    const id = normalize(item.id)
    const words = id.split(/[^a-z0-9]+/).filter(Boolean)
    let score = 0
    if (id === phrase) score += 100
    else if (id.includes(phrase) || phrase.includes(id)) score += 55
    for (const token of tokens) {
      if (words.includes(token)) score += 24
      else if (id.includes(token)) score += 16
      else if (token.length >= 4) {
        const closest = words.reduce((min, word) => Math.min(min, distance(token, word)), 99)
        if (closest <= 2) score += Math.max(0, 18 - closest * 4)
      }
    }
    const tools = TOOLS_BY_GROUP.get(item.id) ?? []
    for (const token of tokens) {
      let nameHit = 0
      let descHit = 0
      for (const tool of tools) {
        const name = normalize(tool.name)
        const nameWords = name.split(/[^a-z0-9]+/).filter(Boolean)
        if (name.includes(token)) nameHit = Math.max(nameHit, 14)
        else if (token.length >= 4 && nameWords.some((word) => distance(word, token) <= 1)) nameHit = Math.max(nameHit, 10)
        if (descHit < 4 && normalize(tool.description).includes(token)) descHit = 4
      }
      score += nameHit + descHit
    }
    if (score > bestScore || (score === bestScore && best && item.id < best.id)) {
      best = item
      bestScore = score
    }
  }
  return bestScore >= NEAREST_MIN_SCORE ? best : null
}

function oneSentence(description: string) {
  const match = description.match(/^.*?[.!?](?:\s|$)/)
  return (match?.[0] ?? description).trim()
}

function configSnippet(tool: CatalogTool) {
  return JSON.stringify(
    {
      mcpServers: {
        [`mcp-aio-${tool.name}`]: {
          command: 'node',
          args: ['/home/you/agent-env/node_modules/agent-env-mcp-server/dist/index.js'],
          env: {
            AGENT_ENV_HOME: '/home/you/agent-env',
            AGENT_ENV_WORKSPACE_DIR: '/home/you/your-project',
            AGENT_ENV_TOOL_GROUPS: tool.groups.join(','),
          },
        },
      },
    },
    null,
    2,
  )
}

function readToolParam() {
  return (new URLSearchParams(window.location.search).get('tool') ?? '').trim() || null
}

function writeToolParam(name: string | null, mode: 'push' | 'replace') {
  const url = new URL(window.location.href)
  if (name) url.searchParams.set('tool', name)
  else url.searchParams.delete('tool')
  const next = `${url.pathname}${url.search}${url.hash}`
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
  if (next === current) return
  if (mode === 'push') window.history.pushState(window.history.state, '', next)
  else window.history.replaceState(window.history.state, '', next)
}

function toolHref(name: string) {
  const params = new URLSearchParams(window.location.search)
  params.set('tool', name)
  return `${window.location.pathname}?${params.toString()}${window.location.hash}`
}

export default function CatalogSearchPanel({ onClose }: { onClose?: () => void }) {
  const lazy = useLazyCopy()
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('all')
  const [showAll, setShowAll] = useState(false)
  const [selectedName, setSelectedName] = useState<string | null>(readToolParam)
  const detailHeading = useRef<HTMLHeadingElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)

  const tokens = useMemo(() => normalize(query).trim().split(/[^a-z0-9]+/).filter(Boolean), [query])
  const filtering = query.trim() !== '' || group !== 'all'

  const profileLabels = lazy?.profiles
  const queryMatched = useMemo(() => {
    if (tokens.length === 0) return CATALOG_TOOLS
    return CATALOG_TOOLS.filter((tool) => {
      const profileText = tool.profiles
        .map((id) => `${id} ${profileLabels?.[id as keyof typeof profileLabels]?.label ?? ''}`)
        .join(' ')
      const haystack = normalize(`${tool.name} ${tool.description} ${tool.groups.join(' ')} ${profileText}`)
      return tokens.every((token) => haystack.includes(token))
    })
  }, [tokens, profileLabels])

  const groupCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const tool of queryMatched) {
      for (const id of tool.groups) counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    return counts
  }, [queryMatched])

  const matched = useMemo(
    () => (group === 'all' ? queryMatched : queryMatched.filter((tool) => tool.groups.includes(group))),
    [group, queryMatched],
  )
  const orderedGroups = useMemo(
    () =>
      [...CATALOG_GROUPS].sort((a, b) => {
        const ac = groupCounts.get(a.id) ?? 0
        const bc = groupCounts.get(b.id) ?? 0
        return bc - ac || b.tools - a.tools || a.id.localeCompare(b.id)
      }),
    [groupCounts],
  )
  const nearest = useMemo(
    () => (matched.length === 0 ? nearestGroup(query, group) : null),
    [group, matched.length, query],
  )
  const popular = useMemo(
    () =>
      [...CATALOG_GROUPS]
        .filter((item) => item.id !== group)
        .sort((a, b) => b.tools - a.tools || a.id.localeCompare(b.id))
        .slice(0, 2),
    [group],
  )
  const selectedTool = selectedName ? CATALOG_TOOLS.find((tool) => tool.name === selectedName) : undefined

  useEffect(() => {
    const onPop = () => setSelectedName(readToolParam())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    if (!lazy || !selectedTool) return
    const frame = window.requestAnimationFrame(() => detailHeading.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [lazy, selectedName, selectedTool])

  const clearSelection = () => {
    if (!selectedName) return
    setSelectedName(null)
    writeToolParam(null, 'replace')
  }

  const closeTool = (restoreFocus: boolean) => {
    const previous = selectedName
    setSelectedName(null)
    writeToolParam(null, 'replace')
    if (!restoreFocus || !previous) return
    window.requestAnimationFrame(() => {
      const target = document.getElementById(`catalog-result-${previous}`)
      if (target instanceof HTMLElement) target.focus()
      else searchInput.current?.focus()
    })
  }

  const openTool = (name: string) => {
    setSelectedName(name)
    writeToolParam(name, 'push')
  }

  const showGroup = (id: string) => {
    setGroup(id)
    setQuery('')
    setShowAll(false)
    clearSelection()
  }

  const onRootKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return
    if (selectedName) {
      event.preventDefault()
      closeTool(true)
      return
    }
    if (onClose) {
      event.preventDefault()
      onClose()
    }
  }

  const onListKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return
    const links = [...event.currentTarget.querySelectorAll<HTMLAnchorElement>('a[data-tool-link]')]
    if (links.length === 0) return
    event.preventDefault()
    const index = links.indexOf(document.activeElement as HTMLAnchorElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? links.length - 1
          : event.key === 'ArrowDown'
            ? index < 0
              ? 0
              : Math.min(links.length - 1, index + 1)
            : index < 0
              ? 0
              : Math.max(0, index - 1)
    const target = links[next]
    target?.focus()
    target?.scrollIntoView({ block: 'nearest' })
  }

  if (!lazy) {
    return (
      <p role="status" className="t-mono text-faint">
        {'\u2026'}
      </p>
    )
  }

  const c = lazy.catalogSearchPanel
  const profiles = lazy.profiles
  const activeGroupName = group !== 'all' ? lazy.catalogue.groups.find((item) => item.id === group)?.name : null
  const activeGroupBody = group !== 'all' ? (lazy.groupBodies as Record<string, string>)[group] : undefined
  const visible = filtering || showAll ? matched : matched.slice(0, 12)
  const activeTokens = query.trim()
  const chip = (on: boolean) =>
    cx(
      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 t-mono transition-colors focus:ring-2 focus:ring-brand/20 focus:outline-none',
      on ? 'border-brand/50 bg-brand text-on-brand' : 'border-line-strong bg-raised text-muted hover:text-fg',
    )

  return (
    <div className="grid gap-5" data-catalog-tools={CATALOG_TOOLS.length} data-catalog-groups={CATALOG_GROUPS.length} onKeyDown={onRootKeyDown}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <p className="t-mono text-fg" data-catalog-counter>
            {c.counter(CATALOG_TOOLS.length, CATALOG_GROUPS.length)}
          </p>
          <p aria-live="polite" className="t-mono text-faint">
            {selectedTool
              ? c.detailsLabel
              : filtering
                ? c.searchSummary(matched.length)
                : c.results(visible.length, CATALOG_TOOLS.length)}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-control border border-line-strong px-2.5 py-1 t-mono text-faint transition-colors hover:border-brand/50 hover:text-fg focus:border-brand/50 focus:ring-2 focus:ring-brand/20 focus:outline-none"
          >
            {c.closePanel}
          </button>
        )}
      </div>

      <div className="relative max-w-[560px]">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
        <label htmlFor="catalog-tool-search" className="sr-only">
          {c.searchLabel}
        </label>
        <input
          ref={searchInput}
          id="catalog-tool-search"
          type="search"
          value={query}
          autoFocus={!selectedName}
          aria-describedby="catalog-search-keyboard-hint"
          onChange={(event) => {
            setQuery(event.target.value)
            setShowAll(false)
            clearSelection()
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && visible.length > 0) {
              event.preventDefault()
              document.querySelector<HTMLAnchorElement>('#catalog-search-results a[data-tool-link]')?.focus()
            }
          }}
          placeholder={c.placeholder}
          className="h-10 w-full rounded-control border border-line-strong bg-raised pr-3 pl-9 t-body-sm text-fg transition-colors placeholder:text-faint focus:border-brand/50 focus:ring-2 focus:ring-brand/20 focus:outline-none"
        />
      </div>
      <p id="catalog-search-keyboard-hint" className="t-mono leading-[1.5] text-faint">
        {c.keyboardHint}
      </p>

      <div>
        <p id="catalog-group-filter-label" className="t-mono text-faint">
          {c.groupFilterLabel}
        </p>
        <div
          role="group"
          aria-labelledby="catalog-group-filter-label"
          className="scrollbar-thin mt-2 flex max-h-[11.5rem] flex-wrap gap-1.5 overflow-y-auto pr-1 lg:max-h-none lg:overflow-visible"
        >
          <button
            type="button"
            onClick={() => {
              setGroup('all')
              clearSelection()
            }}
            aria-pressed={group === 'all'}
            className={chip(group === 'all')}
          >
            {c.allGroups}
            <span className={cx('tabular-nums', group === 'all' ? 'text-on-brand/80' : 'text-faint')}>{queryMatched.length}</span>
          </button>
          {orderedGroups.map((item) => {
            const count = groupCounts.get(item.id) ?? 0
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setGroup(group === item.id ? 'all' : item.id)
                  clearSelection()
                }}
                aria-pressed={group === item.id}
                className={chip(group === item.id)}
              >
                {item.id}
                <span className={cx('tabular-nums', group === item.id ? 'text-on-brand/80' : 'text-faint')}>{count}</span>
              </button>
            )
          })}
        </div>
        {group !== 'all' && activeGroupBody && (
          <p className="mt-3 max-w-[72ch] t-body-sm leading-[1.45] text-muted">
            {activeGroupName && <span className="font-semibold text-fg">{activeGroupName}: </span>}
            {activeGroupBody}
          </p>
        )}
      </div>

      {selectedTool ? (
        <article aria-labelledby="catalog-tool-title" className="rounded-card border border-line-strong bg-raised p-5">
          <button
            type="button"
            onClick={() => closeTool(true)}
            className="t-mono text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
          >
            ← {c.backToResults}
          </button>
          <p className="mt-4 t-mono uppercase tracking-[0.12em] text-faint">{c.detailsLabel}</p>
          <h3
            id="catalog-tool-title"
            ref={detailHeading}
            tabIndex={-1}
            className="mt-1 font-mono text-lg leading-[1.35] break-all text-fg focus:outline-none"
          >
            {selectedTool.name}
          </h3>
          <p className="mt-2 max-w-[72ch] t-body-sm leading-[1.5] text-muted">{oneSentence(selectedTool.description)}</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <p className="t-mono text-faint">{c.groupLabel}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {selectedTool.groups.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => showGroup(id)}
                    className="rounded-full border border-line-strong bg-page px-2 py-0.5 t-mono text-fg transition-colors hover:border-brand/50 focus:border-brand/50 focus:ring-2 focus:ring-brand/20 focus:outline-none"
                  >
                    {id}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="t-mono text-faint">{c.profilesLabel}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {selectedTool.profiles.map((id) => (
                  <span key={id} className="rounded-full border border-brand/30 bg-brand/10 px-2 py-0.5 t-mono text-brand-text">
                    {profiles[id as keyof typeof profiles]?.label ?? id}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="mt-5 border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="t-mono text-fg">{c.configTitle}</h4>
              <CopyButton text={configSnippet(selectedTool)} label={c.copyConfig} className="px-2.5 py-1" />
            </div>
            <p className="mt-1 max-w-[72ch] t-mono leading-[1.5] text-faint">
              {c.configNote(selectedTool.groups.join(', '))}
            </p>
            <pre className="scrollbar-thin mt-3 overflow-x-auto rounded-[10px] bg-page px-3 py-3 t-mono leading-[1.6] whitespace-pre-wrap break-words text-soft ring-1 ring-inset ring-line">
              <code>{configSnippet(selectedTool)}</code>
            </pre>
          </div>
        </article>
      ) : selectedName ? (
        <div role="status" className="rounded-card border border-line-strong bg-raised p-5">
          <p className="t-h3 text-fg">{c.toolMissingTitle}</p>
          <p className="mt-2 max-w-[68ch] t-body-sm text-muted">{c.toolMissing(selectedName)}</p>
          <button
            type="button"
            onClick={() => {
              setQuery('')
              setGroup('all')
              setShowAll(false)
              closeTool(false)
            }}
            className="mt-4 t-mono text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
          >
            {c.resetFilters}
          </button>
        </div>
      ) : matched.length === 0 ? (
        <div role="status" className="rounded-card border border-line-strong bg-raised p-5">
          <p className="t-h3 text-fg">{c.emptyTitle}</p>
          <p className="mt-2 max-w-[68ch] t-body-sm text-muted">
            {group !== 'all' ? c.emptyInGroup(group, activeTokens) : c.emptyQuery(activeTokens)}
          </p>
          {nearest ? (
            <div className="mt-4 border-t border-line pt-4">
              <p className="t-mono uppercase tracking-[0.12em] text-faint">{c.nearestLabel}</p>
              <p className="mt-1 t-body-sm text-fg">{c.nearestNote(nearest.id, nearest.tools)}</p>
              <button
                type="button"
                onClick={() => showGroup(nearest.id)}
                className="mt-3 inline-flex items-center gap-2 rounded-control border border-brand/40 bg-raised px-3 py-2 t-body-sm text-brand-text transition-colors hover:border-brand focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
              >
                {c.showNearest(nearest.id)}
              </button>
            </div>
          ) : (
            <div className="mt-4 border-t border-line pt-4">
              <p className="t-body-sm text-fg">{c.noNearest(activeTokens)}</p>
              <p className="mt-4 t-mono uppercase tracking-[0.12em] text-faint">{c.popularLabel}</p>
              <div role="group" aria-label={c.popularLabel} className="mt-2 flex flex-wrap gap-2">
                {popular.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => showGroup(item.id)}
                    className="inline-flex items-center gap-2 rounded-control border border-brand/40 bg-raised px-3 py-2 t-body-sm text-brand-text transition-colors hover:border-brand focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
                  >
                    <span className="font-mono">{item.id}</span>
                    <span className="t-mono tabular-nums text-faint">{item.tools}</span>
                  </button>
                ))}
              </div>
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
          <ul
            id="catalog-search-results"
            className="grid gap-x-10 md:grid-cols-2"
            aria-label={c.results(matched.length, matched.length)}
            onKeyDown={onListKeyDown}
          >
            {visible.map((tool) => (
              <li
                key={tool.name}
                data-tool={tool.name}
                data-groups={tool.groups.join(' ')}
                data-profiles={tool.profiles.join(' ')}
                className="border-t border-line"
              >
                <a
                  id={`catalog-result-${tool.name}`}
                  data-tool-link
                  href={toolHref(tool.name)}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                    event.preventDefault()
                    openTool(tool.name)
                  }}
                  className="group -mx-2 flex h-full flex-col rounded-control px-2 py-3 transition-colors hover:bg-raised focus:bg-raised focus:ring-2 focus:ring-brand/30 focus:outline-none"
                >
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h3 className="font-mono text-[13px] leading-[1.5] break-all text-fg">{tool.name}</h3>
                    <span className="t-mono text-faint">
                      {c.groupLabel}: {tool.groups.join(', ')}
                    </span>
                    <span aria-hidden className="ml-auto shrink-0 t-mono text-brand-text">
                      {c.detailsLink} →
                    </span>
                  </div>
                  <p className="mt-1 t-body-sm leading-[1.4] text-muted">{tool.description}</p>
                  <p className="mt-1.5 t-mono text-brand-text">
                    {c.profilesLabel}:{' '}
                    {tool.profiles
                      .map((id) => profiles[id as keyof typeof profiles]?.label ?? id)
                      .join(', ')}
                  </p>
                </a>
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
