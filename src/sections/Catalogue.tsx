import { Search } from '../components/icons-extra'
import { useState } from 'react'

import { Bars } from '../components/charts/Bars'
import { GroupBars } from '../components/charts/GroupBars'
import { Container } from '../components/Container'
import { OneServer } from '../components/diagrams/OneServer'
import { SectionHeading } from '../components/SectionHeading'
import { GROUP_COUNTS } from '../chart-data'
import { TOOL_REF } from '../content'
import { FACTS, MEASURED, RESULTS } from '../facts'
import { formatNumber, useI18n } from '../i18n'
import { CLIENT_PROFILES } from '../profile-data'
import { cx } from '../lib/cx'
import { useLazyCopy } from '../i18n/useLazyCopy'

const PROFILE_ORDER = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'] as const
type ProfileId = (typeof PROFILE_ORDER)[number]

const PROFILE_TONE: Record<ProfileId, 'brand' | 'proof' | 'amber' | 'faint'> = {
  gateway: 'proof',
  minimal: 'amber',
  coding: 'brand',
  orchestrator: 'brand',
  research: 'brand',
  ops: 'brand',
  full: 'faint',
}

const PROFILE_COLOR: Record<ProfileId, string> = {
  gateway: 'var(--color-proof)',
  minimal: 'var(--color-amber)',
  coding: 'var(--color-brand)',
  orchestrator: 'var(--color-brand)',
  research: 'var(--color-brand)',
  ops: 'var(--color-brand)',
  full: 'var(--color-faint)',
}

const { full } = MEASURED.manifest
const coding = MEASURED.manifest.coding
const gatewayGroups = CLIENT_PROFILES.find((p) => p.id === 'gateway')?.groups.length ?? 1
const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/*
  Layout: table. One section carries the searchable group list, the seven
  profile sizes, the R2 tool-selection measurements, and every group as a bar.
*/
export function Catalogue() {
  const { t, lang } = useI18n()
  const lazy = useLazyCopy()
  const [query, setQuery] = useState('')
  const [profile, setProfile] = useState('all')
  if (!lazy) {
    return (
      <section id="tools" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true">
        <span id="charts" className="sr-only" />
        <span id="compare" className="sr-only" />
      </section>
    )
  }
  const c = lazy.catalogue
  const profiles = lazy.profiles
  const q = query.trim().toLowerCase()
  const chosen = CLIENT_PROFILES.find((p) => p.id === profile)
  const meta = chosen ? profiles[chosen.id as ProfileId] : undefined
  const allowed = chosen ? new Set(chosen.groups) : null
  const num = (value: number) => formatNumber(value, lang)
  const date = t.ui.date

  const countById = new Map(GROUP_COUNTS.map((g) => [g.group, g.tools]))
  const groups = c.groups.map((g) => ({ ...g, tools: countById.get(g.id) ?? 0 }))
  const nameById = new Map(c.groups.map((g) => [g.id, g.name]))
  const localizedBars = GROUP_COUNTS.map((g) => ({ group: nameById.get(g.group) ?? g.group, tools: g.tools }))

  const sizeRows = PROFILE_ORDER.map((id) => {
    const m = MEASURED.manifest[id]
    const p = CLIENT_PROFILES.find((item) => item.id === id)
    return {
      id,
      label: profiles[id].label,
      color: PROFILE_COLOR[id],
      tools: m.tools,
      groups: id === 'full' ? FACTS.groups : id === 'gateway' ? gatewayGroups : (p?.groups.length ?? 0),
      tokens: m.tokens,
      saved: Math.round((1 - m.tokens / full.tokens) * 100),
      tone: PROFILE_TONE[id],
    }
  })

  const shown = groups.filter((g) => {
    if (allowed && !allowed.has(g.id)) return false
    if (!q) return true
    return g.name.toLowerCase().includes(q)
  })
  const toolTotal = shown.reduce((sum, g) => sum + g.tools, 0)
  const filtering = q !== '' || profile !== 'all'

  const chip = (on: boolean) =>
    cx(
      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 t-mono transition-colors',
      on ? 'border-brand/50 bg-brand text-on-brand' : 'border-line-strong bg-raised text-muted hover:text-fg',
    )

  const res = c.results

  return (
    <section id="tools" className="scroll-mt-24 band-page rhythm-tall" aria-labelledby="tools-title">
      {/* Old anchors that still arrive from outside the page. */}
      <span id="charts" className="sr-only" />
      <span id="compare" className="sr-only" />
      <Container>
        <SectionHeading id="tools-title" eyebrow={c.head.eyebrow} title={c.head.title} sub={c.head.sub} />

        <OneServer className="col-span-12 mt-10 max-w-[860px]" />

        <div className="col-span-12 mt-10 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-[320px]">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
            <label htmlFor="tool-search" className="sr-only">
              {c.searchLabel}
            </label>
            <input
              id="tool-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={c.searchPlaceholder}
              className="h-10 w-full rounded-control border border-line-strong bg-raised pr-3 pl-9 t-body-sm text-fg transition-colors placeholder:text-faint focus:border-brand/50 focus:ring-2 focus:ring-brand/20 focus:outline-none"
            />
          </div>
          <div role="group" aria-label={c.profileFilterAria} className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setProfile('all')} aria-pressed={profile === 'all'} className={chip(profile === 'all')}>
              {c.all}
            </button>
            {CLIENT_PROFILES.map((p) => {
              const on = profile === p.id
              const item = profiles[p.id as ProfileId]
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setProfile(on ? 'all' : p.id)}
                  aria-pressed={on}
                  title={item?.blurb}
                  className={chip(on)}
                >
                  {item?.label ?? p.id}
                  <span>{p.id === 'full' ? FACTS.groups : p.groups.length}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="col-span-12 mt-4 flex flex-wrap items-baseline justify-between gap-2">
          <p aria-live="polite" className="t-mono text-faint">
            {c.summary(shown.length, FACTS.groups, toolTotal, meta ? { label: meta.label, access: chosen?.access ?? 'write' } : undefined)}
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
              {c.showAll(FACTS.groups)}
            </button>
          )}
        </div>

        {shown.length === 0 ? (
          <p className="col-span-12 mt-4 border-t border-line py-8 t-body-sm text-muted">{c.noMatch(query.trim())}</p>
        ) : (
          <ul className={cx('col-span-12 mt-2 grid gap-x-10', filtering ? 'grid-cols-1' : 'md:grid-cols-2')}>
            {shown.map((g) => (
              <li key={g.id} className="border-t border-line py-2.5">
                <div className="flex items-baseline gap-2.5">
                  <span className="t-body text-fg">{g.name}</span>
                  <span className="ml-auto shrink-0 t-mono tabular-nums text-fg">{g.tools}</span>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="col-span-12 mt-12 grid gap-x-6 gap-y-10 border-t border-line pt-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">{c.compare.title}</h3>
            <p className="mt-1 max-w-[52ch] t-body-sm text-muted">{c.compare.sub}</p>
            <Bars
              className="mt-4"
              titleId="manifest-chart"
              title={c.compare.chartTitle}
              unit={t.ui.tokensUnit}
              log
              max={full.tokens}
              bars={sizeRows.map((r) => ({ label: r.id, value: r.tokens, display: num(r.tokens), tone: r.tone }))}
            />
            <p className="mt-2 t-mono leading-[1.4] text-faint">
              {c.compare.logNote}{' '}
              <a href={c.compare.source.href} target="_blank" rel="noreferrer" className={LINK}>
                {c.compare.source.label}
              </a>{' '}
              · {date}
            </p>
            <div className="mt-4 min-w-0 w-full overflow-x-auto" tabIndex={0} role="region" aria-label={c.compare.tableCaption}>
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">{c.compare.tableCaption}</caption>
              <thead>
                <tr className="t-mono text-faint">
                  <th scope="col" className="pb-2 pr-2 font-normal">{c.compare.columns.profile}</th>
                  <th scope="col" className="hidden pb-2 pr-2 text-right font-normal sm:table-cell">{c.compare.columns.tools}</th>
                  <th scope="col" className="hidden pb-2 pr-2 text-right font-normal sm:table-cell">{c.compare.columns.groups}</th>
                  <th scope="col" className="pb-2 pr-2 font-normal">{c.compare.columns.tokens}</th>
                  <th scope="col" className="pb-2 text-right font-normal">{c.compare.columns.saved}</th>
                </tr>
              </thead>
              <tbody>
                {sizeRows.map((r) => (
                  <tr key={r.id} className="border-t border-line">
                    <th scope="row" className="py-2.5 pr-2 align-middle font-normal">
                      <span className="flex items-center gap-2 t-body-sm text-fg">
                        <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: r.color }} />
                        {r.label}
                      </span>
                    </th>
                    <td className="hidden py-2.5 pr-2 text-right align-middle t-mono tabular-nums text-fg sm:table-cell">{r.tools}</td>
                    <td className="hidden py-2.5 pr-2 text-right align-middle t-mono tabular-nums text-fg sm:table-cell">{r.groups}</td>
                    <td className="py-2.5 pr-2 align-middle t-mono tabular-nums text-fg">{num(r.tokens)}</td>
                    <td className="py-2.5 text-right align-middle t-mono tabular-nums text-brand-text">
                      {r.saved === 0 ? '—' : lang === 'en' ? `−${r.saved}%` : `−${formatNumber(r.saved, lang)}${lang === 'fr' || lang === 'uk' || lang === 'pl' ? '\u00A0%' : ' %'}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <p className="mt-3 t-mono leading-[1.5] text-faint">{c.compare.note}</p>
          </div>

          <div className="min-w-0 lg:col-span-5">
            <h3 className="t-body font-semibold text-fg">{c.selection.heading}</h3>
            <p className="mt-1 max-w-[52ch] t-body-sm text-muted">{c.selection.intro}</p>
            <Bars className="mt-4" titleId="selection-chart" title={c.selection.chartTitle} max={100} bars={c.selection.bars} />
            <p className="mt-2 t-mono leading-[1.4] text-faint">
              {c.selection.note}{' '}
              <a href={c.selection.source.href} target="_blank" rel="noreferrer" className={LINK}>
                {c.selection.source.label}
              </a>{' '}
              · {date}
            </p>
            <table className="mt-4 w-full border-collapse text-left">
              <caption className="sr-only">{c.selection.tableCaption}</caption>
              <thead>
                <tr className="t-mono text-faint">
                  <th scope="col" className="pb-2 pr-2 font-normal">{c.selection.columns.measure}</th>
                  <th scope="col" className="pb-2 text-right font-normal">{c.selection.columns.result}</th>
                </tr>
              </thead>
              <tbody>
                {c.selection.rows.map((r) => (
                  <tr key={r.label} className="border-t border-line">
                    <th scope="row" className="py-2 pr-2 text-left font-normal t-body-sm text-muted">{r.label}</th>
                    <td className="py-2 text-right t-mono tabular-nums text-fg">{r.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h3 className="mt-8 t-body font-semibold text-fg">{c.limits.heading}</h3>
            <ul className="mt-4 grid gap-4">
              <li className="border-l border-brand/30 pl-4">
                <p className="t-h3 text-brand-text">{Math.round(MEASURED.resultCap.chars / 1000)}k</p>
                <p className="mt-1 t-body-sm text-fg">{c.limits.charsLabel}</p>
                <p className="mt-1 t-body-sm leading-[1.4] text-muted">{c.limits.charsNote}</p>
              </li>
              <li className="border-l border-brand/30 pl-4">
                <p className="t-h3 text-brand-text">
                  {coding.groups} / {FACTS.groups}
                </p>
                <p className="mt-1 t-body-sm text-fg">{c.limits.groupsLabel}</p>
                <p className="mt-1 t-body-sm leading-[1.4] text-muted">{c.limits.groupsNote}</p>
              </li>
            </ul>
            <p className="mt-6 t-mono leading-[1.5] break-words text-faint">
              {t.ui.source} · console/agent-env-mcp-server/src/tools/env.ts · src/config.ts · console/docs/proof-agent-ux/gateway.md · {date}
            </p>
            <p className="mt-3 t-body-sm text-muted">
              <a href={TOOL_REF} target="_blank" rel="noreferrer" className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
                {c.reference.linkLabel}
              </a>{' '}
              {c.reference.suffix}
            </p>
            <p className="mt-2 t-body-sm leading-[1.4] text-faint">{c.head.note}</p>
          </div>
        </div>

        <div className="col-span-12 mt-12 grid gap-x-10 gap-y-8 border-t border-line pt-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">{res.title}</h3>
            <p className="mt-1 max-w-[56ch] t-body-sm text-muted">{res.sub}</p>
            <ul className="mt-4 grid border-t border-line">
              {res.points.map((p) => (
                <li key={p.title} className="border-b border-line py-2.5">
                  <p className="t-body-sm font-semibold text-fg">{p.title}</p>
                  <p className="mt-0.5 t-body-sm leading-[1.4] text-muted">{p.body}</p>
                </li>
              ))}
            </ul>
            <p className="mt-3 t-mono leading-[1.5] break-words text-faint">
              {res.source.label}{' '}
              {res.source.links.map((link, i) => (
                <span key={link.href}>
                  {i > 0 && ' · '}
                  <a href={link.href} target="_blank" rel="noreferrer" className={LINK}>
                    {link.label}
                  </a>
                </span>
              ))}{' '}
              · {date}
            </p>
          </div>
          <div className="min-w-0 lg:col-span-5">
            <p className="t-mono text-brand-text">{res.eyebrow}</p>
            <div className="mt-2 flex items-baseline gap-3">
              <p className="t-h2 text-brand-text">{res.statValue}</p>
              <p className="t-body-sm text-fg">{res.statLabel}</p>
            </div>
            <p className="mt-1 t-mono text-faint">{res.statNote}</p>
            <Bars
              className="mt-4"
              titleId="results-tokens-chart"
              title={res.chartTitle}
              unit={t.ui.tokensUnit}
              max={RESULTS.fullTokens}
              bars={res.bars}
            />
            <p className="mt-2 t-mono leading-[1.4] text-faint">{res.chartNote}</p>
            <table className="mt-4 w-full border-collapse text-left">
              <caption className="sr-only">{res.tableCaption}</caption>
              <tbody>
                {res.rows.map((r) => (
                  <tr key={r.label} className="border-t border-line">
                    <th scope="row" className="py-2 pr-2 text-left font-normal t-body-sm text-muted">
                      {r.label}
                    </th>
                    <td className="py-2 text-right t-mono tabular-nums text-fg">{r.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="col-span-12 mt-12 border-t border-line pt-10">
          <div className="grid gap-x-10 gap-y-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-4">
              <h3 className="t-body font-semibold text-fg">{c.groupBars.heading}</h3>
              <p className="mt-1 max-w-[46ch] t-body-sm text-muted">{c.groupBars.intro}</p>
            </div>
            <div className="min-w-0 lg:col-span-8">
              <GroupBars groups={localizedBars} title={c.groupBars.chartTitle} />
              <p className="mt-3 t-mono leading-[1.4] text-faint">
                {t.ui.source} · src/chart-data.ts (generated from console/agent-env-mcp-server/src/tools/env.ts) · {date}
              </p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
