import { useId, useState } from 'react'

import { Bars } from '../components/charts/Bars'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { COST_PROFILES, TASK_COSTS, TASK_FACTS } from '../cost-data'
import { formatNumber, useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { cx } from '../lib/cx'

type ProfileId = (typeof COST_PROFILES)[number]['id']

const TONE: Record<ProfileId, 'brand' | 'proof' | 'amber' | 'faint'> = {
  gateway: 'proof',
  minimal: 'amber',
  coding: 'brand',
  orchestrator: 'brand',
  research: 'brand',
  ops: 'brand',
  full: 'faint',
}

/*
  Layout: table-like metrics. One generated data file feeds three blocks:
  the seven-profile tools/list bars, the measured per-task comparison with one
  big ratio, and a small estimate for a chosen call count. The section is
  lazy-loaded and every number comes from src/cost-data.ts; no number is typed
  here. Both charts use Bars, which draws once in the viewport and does not
  move under prefers-reduced-motion.
*/
export function Pricing() {
  const { t, lang } = useI18n()
  const lazy = useLazyCopy()
  const [profileId, setProfileId] = useState<ProfileId>('gateway')
  const [callsText, setCallsText] = useState('1')
  const callsInputId = useId()
  if (!lazy) return <section id="pricing" className="scroll-mt-24 band-page rhythm-mid" aria-busy="true" />
  const g = lazy.pricing
  const num = (value: number, digits = 0) => formatNumber(value, lang, digits)

  const profile = COST_PROFILES.find((row) => row.id === profileId) ?? COST_PROFILES[0]!
  const calls = Math.min(10000, Math.max(1, Number.parseInt(callsText, 10) || 1))
  const estimate = profile.tokens * calls
  const profileLabel = (id: ProfileId) => lazy.profiles[id]?.label ?? id
  const taskMeasured = TASK_COSTS.some((row) => row.id === 'gateway') && TASK_COSTS.some((row) => row.id === 'full')
  const taskRows = TASK_COSTS.map((row) => ({
    id: row.id,
    label: profileLabel(row.id),
    value: row.tokens,
    display: num(row.tokens),
    tone: row.id === 'gateway' ? ('proof' as const) : row.id === 'coding' ? ('brand' as const) : ('faint' as const),
  }))
  const measuredDate = TASK_FACTS.measuredAt
    ? new Date(TASK_FACTS.measuredAt).toLocaleDateString(lang === 'pl' ? 'pl-PL' : lang, {
        day: 'numeric',
        month: lang === 'pl' ? 'long' : 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : ''
  const missingLabels = TASK_FACTS.missing.map((id) => profileLabel(id as ProfileId)).join(', ')
  const sourceLink = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

  return (
    <section id="pricing" className="scroll-mt-24 band-page rhythm-mid" aria-labelledby="pricing-title">
      <Container>
        <SectionHeading id="pricing-title" eyebrow={g.head.eyebrow} title={g.head.title} sub={g.head.sub} />

        <div className="col-span-12 mt-10 grid gap-x-10 gap-y-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <h3 className="t-body font-semibold text-fg">{g.chart.heading}</h3>
              <p className="t-mono text-faint">{num(COST_PROFILES.length)} {g.chart.unit}</p>
            </div>
            <p className="mt-1 max-w-[58ch] t-body-sm text-muted">{g.chart.sub}</p>
            <Bars
              className="mt-4"
              titleId="pricing-profile-chart"
              title={g.chart.chartTitle}
              unit={t.ui.tokensUnit}
              log
              max={Math.max(...COST_PROFILES.map((row) => row.tokens))}
              bars={COST_PROFILES.map((row) => ({
                label: profileLabel(row.id),
                value: row.tokens,
                display: num(row.tokens),
                tone: TONE[row.id],
              }))}
            />
            <p className="mt-2 max-w-[72ch] t-mono leading-[1.45] text-faint">
              <span className="text-brand-text">
                {TASK_FACTS.measured
                  ? `${g.chart.measured} · ${TASK_FACTS.tokenizer} ${TASK_FACTS.tokenizerEncoding}@${TASK_FACTS.tokenizerVersion}`
                  : g.chart.note}
              </span>{' '}
              {TASK_FACTS.measured ? `· ${g.chart.note} ` : ''}
              <a href={g.chart.snapshotHref} target="_blank" rel="noreferrer" className={sourceLink}>
                tools-snapshot.json
              </a>
              {' · '}
              <code className="font-mono text-[12px] text-soft">src/cost-data.ts</code>
            </p>

            <div className="mt-5 max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label={g.chart.tableCaption}>
              <table className="w-full min-w-[280px] border-collapse text-left">
                <caption className="sr-only">{g.chart.tableCaption}</caption>
                <thead>
                  <tr className="border-b border-line-strong">
                    <th scope="col" className="pb-2 pr-2 font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint">{g.chart.columns.profile}</th>
                    <th scope="col" className="pb-2 pr-2 text-right font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint">{g.chart.columns.tools}</th>
                    <th scope="col" className="pb-2 text-right font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint">{g.chart.columns.tokens}</th>
                  </tr>
                </thead>
                <tbody>
                  {COST_PROFILES.map((row) => (
                    <tr key={row.id} className="border-b border-line last:border-b-0">
                      <th scope="row" className="py-2 pr-2 text-left font-normal t-body-sm text-fg">{profileLabel(row.id)}</th>
                      <td className="py-2 pr-2 text-right t-mono tabular-nums text-muted">{num(row.tools)}</td>
                      <td className="py-2 text-right t-mono tabular-nums text-fg">{num(row.tokens)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-5">
            {taskMeasured ? (
              <div className="rounded-card border border-line-strong bg-raised p-5 sm:p-6" aria-labelledby="pricing-task-title">
                <h3 id="pricing-task-title" className="t-body font-semibold text-fg">{g.task.heading}</h3>
                <p className="mt-1 max-w-[52ch] t-body-sm text-muted">{g.task.sub(num(TASK_FACTS.queries))}</p>

                <div className="mt-5 flex flex-wrap items-end gap-x-5 gap-y-2 border-t border-line pt-5">
                  <p className="t-h2 leading-none tabular-nums text-brand-text">
                    {TASK_FACTS.ratio === null ? '—' : `${num(TASK_FACTS.ratio, 2)}×`}
                  </p>
                  <div className="min-w-0">
                    <p className="t-body-sm font-semibold text-fg">{g.task.ratioLabel}</p>
                    <p className="mt-0.5 max-w-[36ch] t-body-sm leading-[1.4] text-muted">{g.task.ratioNote}</p>
                  </div>
                </div>

                <Bars
                  className="mt-4"
                  titleId="pricing-task-chart"
                  title={g.task.chartTitle}
                  unit={t.ui.tokensUnit}
                  max={Math.max(...taskRows.map((row) => row.value))}
                  bars={taskRows}
                />
                <p className="mt-2 t-mono leading-[1.45] text-faint">
                  {g.task.fixture(num(TASK_FACTS.queries))}
                  {measuredDate ? ` · ${measuredDate}` : ''}
                </p>
                {TASK_FACTS.missing.length > 0 && (
                  <p className="mt-2 max-w-[52ch] t-body-sm leading-[1.45] text-faint">{g.task.missing(missingLabels)}</p>
                )}
                <p className="mt-3 t-mono leading-[1.45] break-words text-faint">
                  {g.task.sourcePrefix}{' '}
                  <a href={g.task.sourceHref} target="_blank" rel="noreferrer" className={sourceLink}>
                    console/docs/proof-agent-ux/eval.json
                  </a>
                </p>
              </div>
            ) : (
              <p className="border-t border-line py-5 t-body-sm text-muted">{g.task.none}</p>
            )}

            <div className="mt-6 rounded-card border border-line-strong bg-raised p-5 sm:p-6">
              <h3 className="t-body font-semibold text-fg">{g.calc.heading}</h3>
              <p className="mt-1 max-w-[50ch] t-body-sm text-muted">{g.calc.sub}</p>

              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
                <div>
                  <label htmlFor="pricing-profile" className="block font-mono text-[11px] uppercase tracking-[0.1em] text-faint">
                    {g.calc.profileLabel}
                  </label>
                  <select
                    id="pricing-profile"
                    value={profileId}
                    onChange={(event) => setProfileId(event.target.value as ProfileId)}
                    className="mt-1.5 h-10 w-full rounded-control border border-line-strong bg-page px-3 t-body-sm text-fg focus:border-brand/50 focus:ring-2 focus:ring-brand/20 focus:outline-none"
                  >
                    {COST_PROFILES.map((row) => (
                      <option key={row.id} value={row.id}>
                        {profileLabel(row.id)} · {num(row.tokens)} {g.calc.tokensUnit}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor={callsInputId} className="block font-mono text-[11px] uppercase tracking-[0.1em] text-faint">
                    {g.calc.callsLabel}
                  </label>
                  <input
                    id={callsInputId}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={10000}
                    step={1}
                    value={callsText}
                    onChange={(event) => setCallsText(event.target.value)}
                    onBlur={() => setCallsText(String(calls))}
                    className="mt-1.5 h-10 w-full rounded-control border border-line-strong bg-page px-3 t-body-sm tabular-nums text-fg focus:border-brand/50 focus:ring-2 focus:ring-brand/20 focus:outline-none"
                  />
                  <p className="mt-1.5 t-mono text-[11px] text-faint">{g.calc.callsNote}</p>
                </div>
              </div>

              <div className="mt-5 border-t border-line pt-5" aria-live="polite">
                <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-faint">{g.calc.resultLabel}</p>
                <p className="mt-1 break-words t-h2 tabular-nums text-brand-text">
                  {num(estimate)} <span className="t-body-sm font-normal text-muted">{g.calc.tokensUnit}</span>
                </p>
                <p className="mt-1 t-mono leading-[1.45] text-faint">{g.calc.basis(num(profile.tokens), num(calls))}</p>
              </div>

              <p className={cx('mt-4 max-w-[54ch] border-l border-amber/50 pl-3 t-body-sm leading-[1.45] text-muted')}>
                {g.calc.disclaimer}
              </p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
