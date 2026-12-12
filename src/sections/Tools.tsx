import { Search } from 'lucide-react'
import { useState } from 'react'

import { GroupGlyph } from '../components/Art'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Container } from '../components/Container'
import { FACTS } from '../facts'
import { PROFILES, TOOL_GROUPS, TOOL_REF, groupKey } from '../content'
import { CLIENT_PROFILES } from '../profile-data'
import { cx } from '../lib/cx'

const META = new Map(PROFILES.map((p) => [p.id, p]))

/*
  Every group in the registry, with its tool count, plus two filters that work
  together: free text over the name and the description, and a client profile
  taken from the server's own MCP_CLIENT_PROFILES. Choosing a profile shows the
  groups it exposes, so the list on the page matches the list the model gets.
*/
export function Tools() {
  const [query, setQuery] = useState('')
  const [profile, setProfile] = useState('all')
  const q = query.trim().toLowerCase()
  const chosen = CLIENT_PROFILES.find((p) => p.id === profile)
  const meta = chosen ? META.get(chosen.id) : undefined
  const allowed = chosen ? new Set(chosen.groups) : null

  const shown = TOOL_GROUPS.filter((g) => {
    if (allowed && !allowed.has(groupKey(g.name))) return false
    if (!q) return true
    return g.name.toLowerCase().includes(q) || g.body.toLowerCase().includes(q)
  })
  const toolTotal = shown.reduce((sum, g) => sum + g.tools, 0)
  const filtering = q !== '' || profile !== 'all'

  const chip = (on: boolean) =>
    cx(
      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] transition-colors',
      on
        ? 'border-brand/50 bg-brand text-on-brand'
        : 'border-white/10 bg-surface text-muted hover:border-white/20 hover:text-fg',
    )

  return (
    <section id="tools" className="scroll-mt-24 border-t border-white/6 bg-[linear-gradient(180deg,#08100f,#050b0d)] py-24 sm:py-28" aria-labelledby="tools-title">
      <Container wide>
        <SectionHeading as="h2" eyebrow="The catalogue" title={`${FACTS.tools} tools. ${FACTS.groups} groups. No gaps left.`} sub="Everything an agent does around a project, in one server: from a note in March to a signed audit bundle, from a leased task to a screenshot of the page it just published." />

        <div className="mt-12 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-[360px]">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
            <label htmlFor="tool-search" className="sr-only">
              Search the tool groups
            </label>
            <input
              id="tool-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${FACTS.groups} groups`}
              className="h-11 w-full rounded-control border border-white/10 bg-surface pr-3 pl-9 text-[14.5px] text-fg transition-colors placeholder:text-faint hover:border-white/16 focus:border-brand/50 focus:ring-2 focus:ring-brand/20 focus:outline-none"
            />
          </div>
          <p aria-live="polite" className="font-mono text-[12.5px] text-faint">
            {shown.length} of {FACTS.groups} groups · {toolTotal} tools
            {chosen && chosen.extras.length > 0 ? ` + ${chosen.extras.length} meta-tool` : ''}
            {meta ? ` · ${meta.label.toLowerCase()} profile` : ''}
          </p>
        </div>

        <div role="group" aria-label="Filter by client profile" className="mt-3 flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => setProfile('all')} aria-pressed={profile === 'all'} className={chip(profile === 'all')}>
            All groups
          </button>
          {CLIENT_PROFILES.map((p) => {
            const m = META.get(p.id)
            const on = profile === p.id
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setProfile(on ? 'all' : p.id)}
                aria-pressed={on}
                title={m?.blurb}
                className={chip(on)}
              >
                {m?.label ?? p.id}
                <span className="font-mono text-[11px] opacity-70">{p.id === 'full' ? FACTS.groups : p.groups.length}</span>
              </button>
            )
          })}
        </div>

        {meta && (
          <p className="mt-2.5 text-[13.5px] leading-relaxed text-faint">
            {meta.blurb}{' '}
            {chosen && chosen.extras.length > 0 && <>It adds {chosen.extras.join(', ')} on top of these groups. </>}
            <span className="text-muted">{chosen?.access === 'read' ? 'Read-only access.' : 'Write access.'}</span>
          </p>
        )}

        {shown.length === 0 ? (
          <p className="mt-6 rounded-card bg-surface p-8 text-center text-[14.5px] text-muted">
            {q ? <>No group matches “{query.trim()}”.</> : 'No group matches this filter.'} Try memory, git, hosting or audit.
          </p>
        ) : (
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((g, i) => {
              const key = groupKey(g.name)
              return (
                <Reveal key={g.name} delay={Math.min(i, 8) * 35}>
                  <article className="depth lift relative flex h-full flex-col overflow-hidden rounded-card-sm bg-surface p-5 hover:bg-surface-2">
                    <span aria-hidden className="pointer-events-none absolute -right-1 -bottom-1 text-brand/10 [&_svg]:size-16">
                      <GroupGlyph group={key} />
                    </span>
                    <div className="relative flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <GroupGlyph group={key} className="shrink-0 text-brand-text" />
                        <h3 className="truncate text-[16.5px] font-medium tracking-[-0.01em] text-fg">{g.name}</h3>
                      </div>
                      <span className="shrink-0 rounded-[6px] bg-white/6 px-1.5 py-0.5 font-mono text-[11px] text-[#a9bab6]">{g.tools}</span>
                    </div>
                    <p className="relative mt-2 text-[14px] leading-relaxed text-muted">{g.body}</p>
                  </article>
                </Reveal>
              )
            })}
          </div>
        )}

        <p className="mt-10 text-center text-[14.5px] text-muted">
          <a href={TOOL_REF} target="_blank" rel="noreferrer" className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
            The catalogue reference
          </a>{' '}
          describes every tool, argument and result. The numbers on this page are checked against the registry on every run.
          {filtering && (
            <>
              {' '}
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  setProfile('all')
                }}
                className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
              >
                Show all
              </button>
            </>
          )}
        </p>
      </Container>
    </section>
  )
}
