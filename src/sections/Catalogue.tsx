import { Search } from 'lucide-react'
import { useState } from 'react'

import { Bars } from '../components/charts/Bars'
import { GroupBars } from '../components/charts/GroupBars'
import { Container } from '../components/Container'
import { OneServer } from '../components/diagrams/OneServer'
import { SectionHeading } from '../components/SectionHeading'
import { GROUP_COUNTS } from '../chart-data'
import { PROFILES, REPO, RESULTS_FEATURE, TOOL_GROUPS, TOOL_REF, groupKey } from '../content'
import { FACTS, MEASURED, RESULTS } from '../facts'
import { CLIENT_PROFILES } from '../profile-data'
import { cx } from '../lib/cx'

const META = new Map(PROFILES.map((p) => [p.id, p]))
const HEAD = {
  eyebrow: 'The catalogue',
  title: `${FACTS.tools} tools in ${FACTS.groups} groups`,
  sub: 'Every group, every count, every client profile, and what each one pays for before the task.',
  note: `The registry lists 367 entries because three tools sit in two groups; ${FACTS.tools} is the number of distinct tools.`,
}

const COMPARE_HEAD = {
  title: 'The same server at seven sizes',
  sub: 'Each client profile decides how much of the catalogue a session pays for before it reads the task.',
  note: `Measured from a live tools/list on ${MEASURED.ref}, ${MEASURED.date}, at 4 characters per token, the estimate the trace log uses. All ${FACTS.profiles} profiles ship with the server; a profile filters the catalogue, it does not start a second server. Gateway, coding, orchestrator, ops and full can write; minimal and research open read-only.`,
}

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

const SIZE_ROWS = PROFILE_ORDER.map((id) => {
  const m = MEASURED.manifest[id]
  const profile = CLIENT_PROFILES.find((p) => p.id === id)
  return {
    id,
    label: META.get(id)?.label ?? id,
    color: PROFILE_COLOR[id],
    tools: m.tools,
    groups: id === 'full' ? FACTS.groups : id === 'gateway' ? gatewayGroups : (profile?.groups.length ?? 0),
    tokens: m.tokens,
    saved: Math.round((1 - m.tokens / full.tokens) * 100),
    tone: PROFILE_TONE[id],
  }
})

const SELECTION_BARS = [
  { label: 'top-1', value: MEASURED.selection.top1, display: `${MEASURED.selection.top1.toFixed(1)}%`, tone: 'brand' as const },
  { label: 'top-3', value: MEASURED.selection.top3, display: `${MEASURED.selection.top3.toFixed(1)}%`, tone: 'proof' as const },
  { label: 'MRR', value: MEASURED.selection.mrr * 100, display: MEASURED.selection.mrr.toFixed(3), tone: 'amber' as const },
]

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/*
  Layout: table. One section carries the searchable group list, the seven
  profile sizes, the R2 tool-selection measurements, and every group as a bar.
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
            {shown.length} of {FACTS.groups} groups · {toolTotal} group entries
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
              title="tools/list weight per profile, in estimated tokens"
              unit="tokens"
              log
              max={full.tokens}
              bars={SIZE_ROWS.map((r) => ({ label: r.id, value: r.tokens, display: r.tokens.toLocaleString('en-US'), tone: r.tone }))}
            />
            <p className="mt-2 t-mono leading-[1.4] text-faint">
              log scale · one tools/list response · source ·{' '}
              <a
                href={`${REPO}/blob/main/console/docs/proof-agent-ux/gateway.md`}
                target="_blank"
                rel="noreferrer"
                className={LINK}
              >
                console/docs/proof-agent-ux/gateway.md
              </a>{' '}
              · {MEASURED.date}
            </p>
            <table className="mt-4 w-full border-collapse text-left">
              <caption className="sr-only">
                Tools, groups and tools/list estimated tokens per turn for all seven client profiles, measured on {MEASURED.date}.
              </caption>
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
            <h3 className="t-body font-semibold text-fg">Choosing the right tool</h3>
            <p className="mt-1 max-w-[52ch] t-body-sm text-muted">
              tool_search on {MEASURED.selection.queries} realistic commands (30 Polish, 30 English), measured in the gateway profile.
            </p>
            <Bars
              className="mt-4"
              titleId="selection-chart"
              title={`Tool selection quality across ${MEASURED.selection.queries} queries`}
              max={100}
              bars={SELECTION_BARS}
            />
            <p className="mt-2 t-mono leading-[1.4] text-faint">
              MRR is the mean reciprocal rank on a 0–1 scale; its bar shares the 0–100 axis. source ·{' '}
              <a
                href={`${REPO}/blob/main/console/docs/proof-agent-ux/surface.md`}
                target="_blank"
                rel="noreferrer"
                className={LINK}
              >
                console/docs/proof-agent-ux/surface.md
              </a>{' '}
              · {MEASURED.date}
            </p>
            <table className="mt-4 w-full border-collapse text-left">
              <caption className="sr-only">
                tool_search accuracy on {MEASURED.selection.queries} queries, R2 report, measured on {MEASURED.date}.
              </caption>
              <thead>
                <tr className="t-mono text-faint">
                  <th scope="col" className="pb-2 pr-2 font-normal">Measure</th>
                  <th scope="col" className="pb-2 text-right font-normal">Result</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { label: 'top-1 accuracy', value: `${MEASURED.selection.top1.toFixed(1)}% (${MEASURED.selection.hitsTop1} of ${MEASURED.selection.queries})` },
                  { label: 'top-3 accuracy', value: `${MEASURED.selection.top3.toFixed(1)}% (${MEASURED.selection.hitsTop3} of ${MEASURED.selection.queries})` },
                  { label: 'MRR', value: `${MEASURED.selection.mrr.toFixed(3)} (${MEASURED.selection.rawMrr.toFixed(4)} raw)` },
                  { label: 'zero-result queries', value: String(MEASURED.selection.zeroResult) },
                ].map((r) => (
                  <tr key={r.label} className="border-t border-line">
                    <th scope="row" className="py-2 pr-2 text-left font-normal t-body-sm text-muted">{r.label}</th>
                    <td className="py-2 text-right t-mono tabular-nums text-fg">{r.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>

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
              source · console/agent-env-mcp-server/src/tools/env.ts · src/config.ts · console/docs/proof-agent-ux/gateway.md · {MEASURED.date}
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

        <div className="col-span-12 mt-12 grid gap-x-10 gap-y-8 border-t border-line pt-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">{RESULTS_FEATURE.title}</h3>
            <p className="mt-1 max-w-[56ch] t-body-sm text-muted">{RESULTS_FEATURE.sub}</p>
            <ul className="mt-4 grid border-t border-line">
              {RESULTS_FEATURE.points.map((p) => (
                <li key={p.title} className="border-b border-line py-2.5">
                  <p className="t-body-sm font-semibold text-fg">{p.title}</p>
                  <p className="mt-0.5 t-body-sm leading-[1.4] text-muted">{p.body}</p>
                </li>
              ))}
            </ul>
            <p className="mt-3 t-mono leading-[1.5] break-words text-faint">
              source ·{' '}
              <a href={RESULTS_FEATURE.sourceMd.href} target="_blank" rel="noreferrer" className={LINK}>
                {RESULTS_FEATURE.sourceMd.label}
              </a>{' '}
              ·{' '}
              <a href={RESULTS_FEATURE.sourceJson.href} target="_blank" rel="noreferrer" className={LINK}>
                {RESULTS_FEATURE.sourceJson.label}
              </a>{' '}
              ·{' '}
              <a href={RESULTS_FEATURE.sourceRunbook.href} target="_blank" rel="noreferrer" className={LINK}>
                {RESULTS_FEATURE.sourceRunbook.label}
              </a>{' '}
              · {RESULTS.date}
            </p>
          </div>
          <div className="min-w-0 lg:col-span-5">
            <p className="t-mono text-brand-text">{RESULTS_FEATURE.eyebrow}</p>
            <div className="mt-2 flex items-baseline gap-3">
              <p className="t-h2 text-brand-text">{RESULTS_FEATURE.stat.value}</p>
              <p className="t-body-sm text-fg">{RESULTS_FEATURE.stat.label}</p>
            </div>
            <p className="mt-1 t-mono text-faint">{RESULTS_FEATURE.stat.note}</p>
            <Bars
              className="mt-4"
              titleId="results-tokens-chart"
              title={`Result tokens across ${RESULTS.tools} read/list tools: full payload vs compact default`}
              unit="tokens"
              max={RESULTS.fullTokens}
              bars={[
                { label: 'Full', value: RESULTS.fullTokens, display: RESULTS.fullTokens.toLocaleString('en-US'), tone: 'faint' },
                { label: 'Compact', value: RESULTS.compactTokens, display: RESULTS.compactTokens.toLocaleString('en-US'), tone: 'proof' },
              ]}
            />
            <p className="mt-2 t-mono leading-[1.4] text-faint">
              estimated tokens, ceil(chars / 4) · source · console/docs/proof-agent-ux/results.md · results.json · {RESULTS.date}
            </p>
            <table className="mt-4 w-full border-collapse text-left">
              <caption className="sr-only">
                Result tokens for the {RESULTS.tools} measured read/list tools, full payload vs compact default, measured on {RESULTS.date}.
              </caption>
              <tbody>
                {[
                  { label: 'Read/list tools measured', value: String(RESULTS.tools) },
                  { label: 'Full payload tokens', value: RESULTS.fullTokens.toLocaleString('en-US') },
                  { label: 'Compact default tokens', value: RESULTS.compactTokens.toLocaleString('en-US') },
                  { label: 'Tokens saved', value: `${RESULTS.reductionPct.toFixed(1)}% (${RESULTS.savedTokens.toLocaleString('en-US')})` },
                ].map((r) => (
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
              <h3 className="t-body font-semibold text-fg">Tools per group</h3>
              <p className="mt-1 max-w-[46ch] t-body-sm text-muted">
                All {FACTS.groups} groups in the registry, largest first. Three tools sit in two groups, so the bars add to 367 entries for{' '}
                {FACTS.tools} distinct tools.
              </p>
            </div>
            <div className="min-w-0 lg:col-span-8">
              <GroupBars groups={GROUP_COUNTS} title={`Number of tools in each of the ${FACTS.groups} groups`} />
              <p className="mt-3 t-mono leading-[1.4] text-faint">
                source · src/chart-data.ts (generated from console/agent-env-mcp-server/src/tools/env.ts) · {MEASURED.date}
              </p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
