import { Search } from 'lucide-react'
import { useState } from 'react'

import { Bars } from '../components/charts/Bars'
import { Container } from '../components/Container'
import { OneServer } from '../components/diagrams/OneServer'
import { SectionHeading } from '../components/SectionHeading'
import { GROUP_COUNTS } from '../chart-data'
import { PROFILES, TOOL_GROUPS, TOOL_REF, groupKey } from '../content'
import { FACTS, MEASURED } from '../facts'
import { CLIENT_PROFILES } from '../profile-data'
import { cx } from '../lib/cx'

const META = new Map(PROFILES.map((p) => [p.id, p]))
const HEAD = {
  eyebrow: 'The catalogue',
  title: `${FACTS.tools} tools in ${FACTS.groups} groups`,
  sub: 'Every group, every count, and what a client profile pays for before the task.',
  note: `The registry lists 360 entries because three tools sit in two groups; ${FACTS.tools} is the number of distinct tools.`,
}

const COMPARE_HEAD = {
  title: 'The same server at three sizes',
  sub: 'A profile picks the groups a session pays for before it reads the task.',
  note: `Measured on ${MEASURED.ref}, ${MEASURED.date}, at 4 characters per token, the estimate the trace log uses. All ${FACTS.profiles} profiles ship with the server; a profile filters the catalogue, it does not start a second server. Gateway, coding and full can write; minimal and research open read-only.`,
}

/* Every group, bucketed by how many tools it holds. The counts are the ones in
   src/chart-data.ts, so the shape of the catalogue is the registry's shape. */
const BINS = [
  { label: '1–2 tools', min: 1, max: 2 },
  { label: '3–5 tools', min: 3, max: 5 },
  { label: '6–10 tools', min: 6, max: 10 },
  { label: '11–20 tools', min: 11, max: 20 },
  { label: '21+ tools', min: 21, max: Number.POSITIVE_INFINITY },
].map((b) => ({ ...b, groups: GROUP_COUNTS.filter((g) => g.tools >= b.min && g.tools <= b.max).length }))

const { full, coding, gateway } = MEASURED.manifest
const gatewayGroups = CLIENT_PROFILES.find((p) => p.id === 'gateway')?.groups.length ?? 1

const SIZE_ROWS = [
  { id: 'full', label: 'Full catalogue', color: 'var(--color-faint)', tools: full.tools, groups: FACTS.groups, tokens: full.tokens },
  { id: 'coding', label: 'Coding profile', color: 'var(--color-brand)', tools: coding.tools, groups: coding.groups, tokens: coding.tokens },
  { id: 'gateway', label: 'Gateway profile', color: 'var(--color-proof)', tools: gateway.tools, groups: gatewayGroups, tokens: gateway.tokens },
].map((r) => ({ ...r, saved: Math.round((1 - r.tokens / full.tokens) * 100) }))

/*
  Layout: table. Charts, tools and the profile comparison were three sections
  that all described the same catalogue. One table carries the groups, their
  count and its description, and the three profile sizes sit under it.
*/
export function Catalogue() {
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
      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 t-mono transition-colors',
      on ? 'border-brand/50 bg-brand text-on-brand' : 'border-line-strong bg-raised text-muted hover:text-fg',
    )

  return (
    <section id="tools" className="scroll-mt-24 band-page rhythm-tall" aria-labelledby="tools-title">
      {/* Old anchors that still arrive from outside the page. */}
      <span id="charts" className="sr-only" />
      <span id="compare" className="sr-only" />
      <Container>
        <SectionHeading id="tools-title" eyebrow={HEAD.eyebrow} title={HEAD.title} sub={HEAD.sub} />

        <OneServer className="col-span-12 mt-10 max-w-[860px]" />

        <div className="col-span-12 mt-10 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-[320px]">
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
              className="h-10 w-full rounded-control border border-line-strong bg-raised pr-3 pl-9 t-body-sm text-fg transition-colors placeholder:text-faint focus:border-brand/50 focus:ring-2 focus:ring-brand/20 focus:outline-none"
            />
          </div>
          <div role="group" aria-label="Filter by client profile" className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setProfile('all')} aria-pressed={profile === 'all'} className={chip(profile === 'all')}>
              All
            </button>
            {CLIENT_PROFILES.map((p) => {
              const on = profile === p.id
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setProfile(on ? 'all' : p.id)}
                  aria-pressed={on}
                  title={META.get(p.id)?.blurb}
                  className={chip(on)}
                >
                  {META.get(p.id)?.label ?? p.id}
                  <span>{p.id === 'full' ? FACTS.groups : p.groups.length}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="col-span-12 mt-4 flex flex-wrap items-baseline justify-between gap-2">
          <p aria-live="polite" className="t-mono text-faint">
            {shown.length} of {FACTS.groups} groups · {toolTotal} tools
            {meta ? ` · ${meta.label.toLowerCase()} profile, ${chosen?.access === 'read' ? 'read-only' : 'write'}` : ''}
          </p>
          {filtering && (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                setProfile('all')
              }}
              className="t-mono text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
            >
              Show all {FACTS.groups}
            </button>
          )}
        </div>

        {shown.length === 0 ? (
          <p className="col-span-12 mt-4 border-t border-line py-8 t-body-sm text-muted">
            No group matches “{query.trim()}”. Try memory, git, hosting or audit.
          </p>
        ) : (
          <ul className={cx('col-span-12 mt-2 grid gap-x-10', filtering ? 'grid-cols-1' : 'md:grid-cols-2')}>
            {shown.map((g) => (
              <li key={g.name} className="border-t border-line py-2.5">
                <div className="flex items-baseline gap-2.5">
                  <span className="t-body text-fg">{g.name}</span>
                  <span className="ml-auto shrink-0 t-mono tabular-nums text-fg">{g.tools}</span>
                </div>
                <p className={cx('mt-0.5 t-body-sm leading-[1.4] text-muted', !filtering && 'line-clamp-1 lg:line-clamp-2')}>{g.body}</p>
              </li>
            ))}
          </ul>
        )}

        <div className="col-span-12 mt-12 grid gap-x-6 gap-y-10 border-t border-line pt-10 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">{COMPARE_HEAD.title}</h3>
            <p className="mt-1 max-w-[52ch] t-body-sm text-muted">{COMPARE_HEAD.sub}</p>
            <Bars
              className="mt-4"
              titleId="manifest-chart"
              title="Schema weight per profile, in tokens"
              unit="tokens"
              log
              max={full.tokens}
              bars={SIZE_ROWS.map((r) => ({ label: r.label.replace(' catalogue', '').replace(' profile', ''), value: r.tokens, display: r.tokens.toLocaleString('en-US'), tone: r.id === 'full' ? 'faint' : r.id === 'coding' ? 'brand' : 'proof' }))}
            />
            <p className="mt-2 t-mono text-faint">bars on a log scale · one turn of tools/list, 4 characters per token</p>
            <table className="mt-4 w-full border-collapse text-left">
              <caption className="sr-only">Tools, groups and schema tokens per turn for three client profiles, measured at {MEASURED.ref}.</caption>
              <thead>
                <tr className="t-mono text-faint">
                  <th scope="col" className="pb-2 pr-2 font-normal">Profile</th>
                  <th scope="col" className="pb-2 pr-2 text-right font-normal">Tools</th>
                  <th scope="col" className="hidden pb-2 pr-2 text-right font-normal sm:table-cell">Groups</th>
                  <th scope="col" className="pb-2 pr-2 font-normal">Tokens</th>
                  <th scope="col" className="pb-2 text-right font-normal">Saved</th>
                </tr>
              </thead>
              <tbody>
                {SIZE_ROWS.map((r) => (
                  <tr key={r.id} className="border-t border-line">
                    <th scope="row" className="py-2.5 pr-2 align-middle font-normal">
                      <span className="flex items-center gap-2 t-body-sm text-fg">
                        <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: r.color }} />
                        {r.label}
                      </span>
                    </th>
                    <td className="py-2.5 pr-2 text-right align-middle t-mono tabular-nums text-fg">{r.tools}</td>
                    <td className="hidden py-2.5 pr-2 text-right align-middle t-mono tabular-nums text-fg sm:table-cell">{r.groups}</td>
                    <td className="py-2.5 pr-2 align-middle t-mono tabular-nums text-fg">{r.tokens.toLocaleString('en-US')}</td>
                    <td className="py-2.5 text-right align-middle t-mono tabular-nums text-brand-text">{r.saved === 0 ? '—' : `−${r.saved}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 t-mono leading-[1.5] text-faint">{COMPARE_HEAD.note}</p>
          </div>

          <div className="lg:col-span-5">
            <h3 className="t-body font-semibold text-fg">How the 47 groups are shaped</h3>
            <Bars
              className="mt-3"
              titleId="group-shape"
              title="Groups by how many tools they hold"
              unit="groups"
              max={Math.max(...BINS.map((b) => b.groups))}
              bars={BINS.map((b) => ({ label: b.label, value: b.groups, display: String(b.groups), tone: 'brand' as const }))}
            />
            <table className="mt-3 w-full border-collapse text-left">
              <caption className="sr-only">Groups by number of tools, from src/chart-data.ts</caption>
              <thead>
                <tr className="t-mono text-faint">
                  <th scope="col" className="pb-1.5 pr-2 font-normal">
                    Tools per group
                  </th>
                  <th scope="col" className="pb-1.5 text-right font-normal">
                    Groups
                  </th>
                </tr>
              </thead>
              <tbody>
                {BINS.map((b) => (
                  <tr key={b.label} className="border-t border-line">
                    <th scope="row" className="py-1.5 pr-2 text-left font-normal t-body-sm text-muted">
                      {b.label}
                    </th>
                    <td className="py-1.5 text-right t-mono tabular-nums text-fg">{b.groups}</td>
                  </tr>
                ))}
                <tr className="border-t border-line">
                  <th scope="row" className="py-1.5 pr-2 text-left font-normal t-body-sm text-fg">
                    All groups
                  </th>
                  <td className="py-1.5 text-right t-mono tabular-nums text-brand-text">{FACTS.groups}</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-2 t-mono leading-[1.4] text-faint">source · src/chart-data.ts ← agent-env-mcp-server/src/tools/env.ts · registry at 0.1.43</p>

            <h3 className="mt-8 t-body font-semibold text-fg">Two limits that hold</h3>
            <ul className="mt-4 grid gap-4">
              <li className="border-l border-brand/30 pl-4">
                <p className="t-h3 text-brand-text">{Math.round(MEASURED.resultCap.chars / 1000)}k</p>
                <p className="mt-1 t-body-sm text-fg">characters per result</p>
                <p className="mt-1 t-body-sm leading-[1.4] text-muted">
                  About {MEASURED.resultCap.tokens.toLocaleString('en-US')} tokens,{' '}
                  {Math.round((MEASURED.resultCap.tokens / MEASURED.window) * 100)}% of a 200k window. Head and tail are kept.
                </p>
              </li>
              <li className="border-l border-brand/30 pl-4">
                <p className="t-h3 text-brand-text">
                  {coding.groups} / {FACTS.groups}
                </p>
                <p className="mt-1 t-body-sm text-fg">groups in the coding profile</p>
                <p className="mt-1 t-body-sm leading-[1.4] text-muted">
                  Every tool a coding session reaches for, and nothing it cannot call.
                </p>
              </li>
            </ul>
            <p className="mt-6 t-mono leading-[1.5] break-words text-faint">
              source · agent-env-mcp-server/src/tools/env.ts · src/config.ts · tools/list over stdio at {MEASURED.ref} · CI
            </p>
            <p className="mt-3 t-body-sm text-muted">
              <a href={TOOL_REF} target="_blank" rel="noreferrer" className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
                The catalogue reference
              </a>{' '}
              describes every tool, argument and result.
            </p>
            <p className="mt-2 t-body-sm leading-[1.4] text-faint">{HEAD.note}</p>
          </div>
        </div>
      </Container>
    </section>
  )
}
