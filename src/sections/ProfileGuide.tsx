import { useState } from 'react'

import { Container } from '../components/Container'
import { RichText } from '../components/RichText'
import { SectionHeading } from '../components/SectionHeading'
import { MEASURED } from '../facts'
import { formatNumber, useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { cx } from '../lib/cx'
import { CLIENT_PROFILES } from '../profile-data'

type ProfileId = keyof typeof MEASURED.manifest
type GoalId = 'chat' | 'code' | 'research' | 'ops' | 'full'

const GOALS: ReadonlyArray<{ id: GoalId; profile: ProfileId }> = [
  { id: 'chat', profile: 'gateway' },
  { id: 'code', profile: 'coding' },
  { id: 'research', profile: 'research' },
  { id: 'ops', profile: 'ops' },
  { id: 'full', profile: 'full' },
]

/*
  Layout: table. A lightweight goal switcher names a recommended profile and
  its measured tools/list size; the table lists all seven profiles cheapest
  first. No numbers are stored here: rows come from facts and profile data.
*/
export function ProfileGuide() {
  const { t, lang } = useI18n()
  const lazy = useLazyCopy()
  const [goalId, setGoalId] = useState<GoalId>('chat')
  if (!lazy) return <section id="profiles" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const g = lazy.profileGuide
  const goal = GOALS.find((item) => item.id === goalId) ?? GOALS[0]!
  const num = (value: number) => formatNumber(value, lang)

  const rows = CLIENT_PROFILES.map((profile) => {
    const id = profile.id as ProfileId
    const measured = MEASURED.manifest[id]
    return {
      id,
      label: t.profiles[id].label,
      tools: measured.tools,
      tokens: measured.tokens,
      access: profile.access,
      use: g.use[id],
      isDefault: id === 'gateway',
    }
  }).sort((a, b) => a.tokens - b.tokens)
  const rec = rows.find((row) => row.id === goal.profile) ?? rows[0]!

  return (
    <section id="profiles" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="profiles-title">
      <Container>
        <SectionHeading id="profiles-title" eyebrow={g.head.eyebrow} title={g.head.title} sub={g.head.sub} />

        <div className="col-span-12 mt-10 min-w-0">
          <div className="grid gap-x-10 gap-y-8 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-5">
              <h3 className="text-[18px] leading-[1.25] font-semibold text-fg">{g.startHeading}</h3>
              <p className="mt-2 max-w-[42ch] t-body-sm leading-[1.5] text-muted">{g.startSub}</p>

              <div role="group" aria-label={g.goalGroupAria} className="mt-4 flex flex-wrap gap-2">
                {GOALS.map((item) => {
                  const active = item.id === goal.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setGoalId(item.id)}
                      className={cx(
                        'min-h-10 rounded-full border px-3.5 py-2 text-left font-mono text-[12px] leading-[1.3] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                        active
                          ? 'border-brand bg-brand text-on-brand'
                          : 'border-line-strong bg-raised text-muted hover:border-brand/50 hover:text-fg',
                      )}
                    >
                      {g.goals[item.id]}
                    </button>
                  )
                })}
              </div>

              <p className="mt-4 max-w-[42ch] t-body-sm leading-[1.5] text-faint">
                <RichText text={g.filterNote} codeClassName="font-mono text-[12px] text-soft" />
              </p>
            </div>

            <div className="min-w-0 lg:col-span-7">
              <div className="rounded-card border border-line-strong bg-raised p-5 sm:p-6" aria-live="polite">
                <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-brand-text">{g.recommendedLabel}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                  <h3 className="text-[24px] leading-[1.2] font-semibold tracking-[-0.01em] text-fg">{rec.label}</h3>
                  <span className="rounded-full border border-line-strong px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                    {rec.access === 'read' ? g.accessRead : g.accessWrite}
                  </span>
                  {rec.isDefault && (
                    <span className="rounded-full border border-brand/40 bg-brand/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-brand-text">
                      {g.defaultBadge}
                    </span>
                  )}
                </div>
                <p className="mt-2 max-w-[54ch] t-body-sm leading-[1.5] text-muted">{rec.use}</p>

                <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-line pt-5">
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-[0.1em] text-faint">{g.toolsLabel}</dt>
                    <dd className="mt-1 t-h2 tabular-nums text-fg">{rec.tools}</dd>
                    <dd className="mt-1 t-body-sm text-muted">
                      {g.toolsIn} <code className="font-mono text-[12px] text-soft">tools/list</code>
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-[0.1em] text-faint">{g.tokenLabel}</dt>
                    <dd className="mt-1 t-h2 tabular-nums text-fg">{num(rec.tokens)}</dd>
                    <dd className="mt-1 t-body-sm text-muted">
                      {g.tokenNote} <code className="font-mono text-[12px] text-soft">tools/list</code>
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>

          <div className="mt-10 border-t border-line pt-8">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
              <h3 className="text-[18px] leading-[1.25] font-semibold text-fg">{g.allHeading}</h3>
              <p className="font-mono text-[11px] text-faint">
                {g.measuredPrefix} {g.measuredText}
              </p>
            </div>

            <div className="mt-4 border-t border-line-strong sm:hidden">
              {rows.map((row) => (
                <div key={row.id} className="border-b border-line py-4 last:border-b-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                    <h4 className="font-mono text-[14px] font-medium text-fg">{row.label}</h4>
                    {row.isDefault && (
                      <span className="rounded-full border border-brand/40 bg-brand/10 px-2 py-0.5 font-mono text-[10px] leading-[1.35] text-brand-text">
                        {g.defaultBadge}
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-faint">
                      {row.access === 'read' ? g.accessRead : g.accessWrite}
                    </span>
                  </div>
                  <p className="mt-2 t-body-sm leading-[1.45] text-muted">{row.use}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[12px] text-fg">
                    <span>
                      <span className="text-faint">{g.mobileToolsLabel.toLowerCase()}</span> {row.tools}
                    </span>
                    <span>
                      <span className="text-faint">tools/list</span> {num(row.tokens)} {g.mobileTokensLabel.toLowerCase()}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 hidden max-w-full overflow-x-auto sm:block">
              <table className="w-full min-w-[540px] border-collapse text-left">
                <caption className="sr-only">{g.tableCaption}</caption>
                <thead>
                  <tr className="border-b border-line-strong">
                    <th scope="col" className="pb-2.5 pr-3 font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint sm:pr-4">
                      {g.columns.profile}
                    </th>
                    <th scope="col" className="pb-2.5 pr-3 text-right font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint sm:pr-4">
                      {g.columns.tools}
                    </th>
                    <th scope="col" className="pb-2.5 pr-3 text-right font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint sm:pr-4">
                      {g.columns.tokens}
                    </th>
                    <th scope="col" className="pb-2.5 font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint">
                      {g.columns.use}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-b border-line align-top last:border-b-0">
                      <th scope="row" className="py-3.5 pr-3 text-left font-normal sm:pr-4">
                        <span className="block font-mono text-[12px] font-medium text-fg sm:text-[13px]">{row.label}</span>
                        {row.isDefault && (
                          <span className="mt-1 block w-fit rounded-full border border-brand/40 bg-brand/10 px-2 py-0.5 font-mono text-[10px] leading-[1.35] text-brand-text">
                            {g.defaultBadge}
                          </span>
                        )}
                        <span className="mt-1 block font-mono text-[10px] text-faint">
                          {row.access === 'read' ? g.accessRead : g.accessWrite}
                        </span>
                      </th>
                      <td className="py-3.5 pr-3 text-right align-top font-mono text-[12px] whitespace-nowrap tabular-nums text-fg sm:pr-4 sm:text-[13px]">
                        {row.tools}
                      </td>
                      <td className="py-3.5 pr-3 text-right align-top font-mono text-[12px] whitespace-nowrap tabular-nums text-fg sm:pr-4 sm:text-[13px]">
                        {num(row.tokens)}
                      </td>
                      <td className="py-3.5 align-top">
                        <p className="max-w-[52ch] t-body-sm leading-[1.45] text-muted [overflow-wrap:anywhere]">{row.use}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-4 max-w-[80ch] t-body-sm leading-[1.5] text-faint">
              {g.source.prefix}{' '}
              {g.source.links.map((link, i) => (
                <span key={link.href}>
                  {i > 0 && ', '}
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
                  >
                    {link.label}
                  </a>
                </span>
              ))}{' '}
              {g.source.and} <code className="font-mono text-[12px] text-soft">{g.source.code}</code>
              {g.source.suffix}
            </p>
          </div>
        </div>
      </Container>
    </section>
  )
}
