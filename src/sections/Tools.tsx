import { useMemo, useState } from 'react'

import { Container } from '../components/Container'
import { Minus, Plus, Search } from '../components/icons-extra'
import { SectionHeading } from '../components/SectionHeading'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import catalog from '../tools-catalog.generated.json'

type ToolEntry = { name: string; summary: string }
type ToolGroup = { id: string; tools: ToolEntry[] }
type ToolsCatalog = { counts: { tools: number; groups: number; entries: number }; groups: ToolGroup[] }

const GROUPS = (catalog as ToolsCatalog).groups

/* Case- and accent-insensitive search, so Polish, German, French, Spanish and
   Ukrainian group names match whether or not the visitor types diacritics. */
const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/*
  Layout: list. Every group from the registry as a ruled row with its count;
  each row opens natively to its tools. Search filters groups by the current
  page language (translated group name and description) and by the English
  tool names and summaries that come from the server manifest.
*/
export function Tools() {
  const { t, lang } = useI18n()
  const lazy = useLazyCopy()
  const [query, setQuery] = useState('')

  const labels = useMemo(
    () => new Map((lazy?.catalogue.groups ?? []).map((group) => [group.id, group.name])),
    [lazy],
  )

  if (!lazy) {
    return <section id="tool-catalog" className="scroll-mt-24 band-panel rhythm-tall" aria-busy="true" />
  }

  const copy = lazy.tools
  const bodies = lazy.groupBodies as Record<string, string | undefined>
  const tokens = normalize(query).split(' ').filter(Boolean)
  const labelFor = (id: string) =>
    labels.get(id) ?? id.replace(/_/g, ' ').replace(/\b[a-z]/g, (letter) => letter.toUpperCase())

  const shown = GROUPS.filter((group) => {
    if (tokens.length === 0) return true
    const groupText = normalize(`${labelFor(group.id)} ${bodies[group.id] ?? ''} ${group.id}`)
    if (tokens.every((token) => groupText.includes(token))) return true
    return group.tools.some((tool) => {
      const toolText = normalize(`${tool.name} ${tool.summary} ${tool.name.replace(/_/g, ' ')}`)
      return tokens.every((token) => toolText.includes(token))
    })
  })
  const shownEntries = new Set(shown.flatMap((group) => group.tools.map((tool) => tool.name))).size
  const searchKey = tokens.join(' ')

  return (
    <section id="tool-catalog" className="scroll-mt-24 band-panel rhythm-tall" aria-labelledby="tool-catalog-title" data-tools-catalog lang={lang}>
      <Container>
        <SectionHeading
          id="tool-catalog-title"
          eyebrow={copy.eyebrow}
          title={
            <>
              {copy.title}
              <span className="sr-only"> — {copy.eyebrow}</span>
            </>
          }
          sub={copy.sub}
        />

        <div className="col-span-12 mt-10 max-w-[640px]">
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
            <label htmlFor="tool-catalog-search" className="sr-only">
              {copy.searchLabel}
            </label>
            <input
              id="tool-catalog-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={copy.searchPlaceholder}
              autoComplete="off"
              spellCheck={false}
              className="h-11 w-full rounded-control border border-line-strong bg-raised pr-3 pl-9 t-body-sm text-fg transition-colors placeholder:text-faint focus:border-brand/50 focus:ring-2 focus:ring-brand/20 focus:outline-none"
            />
          </div>
          <p aria-live="polite" className="mt-3 t-mono text-faint" data-tools-count>
            {copy.groupCount(shown.length)} · {copy.toolCount(shownEntries)}
          </p>
        </div>

        {shown.length === 0 ? (
          <p role="status" className="col-span-12 mt-6 max-w-[70ch] border-t border-line py-8 t-body-sm text-muted">
            {copy.empty(query.trim())}
          </p>
        ) : (
          <ul className="col-span-12 mt-4" data-tools-groups>
            {shown.map((group) => {
              const body = bodies[group.id]
              return (
                <li key={group.id} className="border-t border-line">
                  <details key={`${group.id}-${searchKey}`} className="group" open={tokens.length > 0 ? true : undefined} data-tool-group={group.id}>
                    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-sm py-3 transition-colors hover:text-brand-text focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                      <span aria-hidden className="inline-flex size-5 shrink-0 items-center justify-center rounded border border-line-strong text-brand-text group-open:hidden">
                        <Plus className="size-3.5" />
                      </span>
                      <span aria-hidden className="hidden size-5 shrink-0 items-center justify-center rounded border border-brand/50 bg-brand/10 text-brand-text group-open:inline-flex">
                        <Minus className="size-3.5" />
                      </span>
                      <span className="min-w-0 flex-1 break-words t-body text-fg [overflow-wrap:anywhere]">
                        {labelFor(group.id)}
                      </span>
                      <span className="shrink-0 t-mono tabular-nums text-brand-text">
                        {copy.toolCount(group.tools.length)}
                      </span>
                    </summary>
                    <div className="min-w-0 pb-5">
                      {body && <p className="max-w-[72ch] t-body-sm leading-[1.45] text-muted">{body}</p>}
                      <ul className="mt-3 grid gap-x-8 sm:grid-cols-2">
                        {group.tools.map((tool) => (
                          <li key={`${group.id}-${tool.name}`} className="min-w-0 border-t border-line/70 py-2.5">
                            <span className="block break-words t-mono leading-[1.5] text-brand-text [overflow-wrap:anywhere]">
                              {tool.name}
                            </span>
                            <p className="mt-0.5 break-words t-body-sm leading-[1.4] text-muted [overflow-wrap:anywhere]">
                              {tool.summary}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </details>
                </li>
              )
            })}
          </ul>
        )}

        <p className="col-span-12 mt-8 break-words t-mono leading-[1.5] text-faint">
          {t.ui.source} · console/agent-env-mcp-server/src/tools/env.ts · console/docs/proof-agent-ux/tools-snapshot.json
        </p>
      </Container>
    </section>
  )
}
