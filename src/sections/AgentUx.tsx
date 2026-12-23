import { Check } from '../components/icons-extra'

import { Bars } from '../components/charts/Bars'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { EVAL, PLAYBOOK_FACTS } from '../facts'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/*
  Layout: split. The six playbooks and their progressive disclosure on the
  left, the 20-scenario agent UX evaluation with its chart and floors on the
  right. Both blocks carry their sources, dates and commits.
*/
export function AgentUx() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="agent-ux" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true" />
  const a = lazy.agentUx
  const pb = a.playbooks
  const ev = a.eval
  return (
    <section id="agent-ux" className="scroll-mt-24 band-page rhythm-tall" aria-labelledby="agent-ux-title">
      <Container>
        <SectionHeading id="agent-ux-title" eyebrow={a.eyebrow} title={a.title} sub={a.sub} />

        <div className="col-span-12 mt-10 grid gap-x-10 gap-y-12 border-t border-line pt-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">{pb.title}</h3>
            <p className="mt-1 max-w-[62ch] t-body-sm text-muted">{pb.sub}</p>

            <ul className="mt-4 grid gap-x-6 gap-y-4 border-t border-line pt-4 sm:grid-cols-2">
              {pb.stats.map((s) => (
                <li key={s.label} className="min-w-0">
                  <p className="t-h3 text-brand-text">{s.value}</p>
                  <p className="mt-0.5 t-body-sm text-fg">{s.label}</p>
                  <p className="mt-0.5 t-mono leading-[1.4] break-words text-faint">{s.note}</p>
                </li>
              ))}
            </ul>
            <p className="mt-3 max-w-[66ch] t-body-sm leading-[1.45] text-muted">{pb.disclosure}</p>

            <ul className="mt-5 grid border-t border-line">
              {pb.items.map((item) => (
                <li key={item.id} className="border-b border-line py-3">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <span className="t-mono text-[12px] text-brand-text">{item.id}</span>
                    <h4 className="t-body-sm font-semibold text-fg">{item.title}</h4>
                    <span className="ml-auto t-mono text-[12px] text-faint">{pb.stepsLabel(item.steps)}</span>
                  </div>
                  <p className="mt-1 t-body-sm leading-[1.4] text-soft">{item.goal}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 t-mono text-[12px] leading-[1.5] text-brand-text">
                    {item.tools.map((tool, i) => (
                      <span key={`${tool}-${i}`} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        {tool}
                        {i < item.tools.length - 1 && (
                          <span aria-hidden className="text-faint">
                            →
                          </span>
                        )}
                      </span>
                    ))}
                  </p>
                  <p className="mt-1 t-body-sm leading-[1.4] text-muted">
                    <span className="t-mono text-[12px] text-proof">{pb.doneLabel} </span>
                    {item.done}
                  </p>
                  <p className="mt-0.5 t-body-sm leading-[1.4] text-muted">
                    <span className="t-mono text-[12px] text-warn">{pb.pitfallLabel} </span>
                    {item.pitfall}
                  </p>
                </li>
              ))}
            </ul>

            <p className="mt-3 t-mono leading-[1.5] break-words text-faint">
              {t.ui.source} ·{' '}
              <a href={pb.sourceMd.href} target="_blank" rel="noreferrer" className={LINK}>
                {pb.sourceMd.label}
              </a>{' '}
              ·{' '}
              <a href={pb.sourceTs.href} target="_blank" rel="noreferrer" className={LINK}>
                {pb.sourceTs.label}
              </a>{' '}
              · {pb.date} · commit {PLAYBOOK_FACTS.ref}
            </p>
          </div>

          <div className="min-w-0 lg:col-span-5">
            <p className="t-mono text-brand-text">{ev.eyebrow}</p>
            <h3 className="mt-1 t-body font-semibold text-fg">{ev.title}</h3>
            <p className="mt-1 max-w-[56ch] t-body-sm text-muted">{ev.sub}</p>

            <div className="mt-4 flex items-baseline gap-3 border-t border-line pt-4">
              <p className="t-h2 text-brand-text">{ev.statValue}</p>
              <p className="t-body-sm text-fg">{ev.statLabel}</p>
            </div>
            <p className="mt-1 t-mono leading-[1.4] text-faint">{ev.statNote}</p>

            <Bars className="mt-4" titleId="eval-quality-chart" title={ev.chartTitle} max={100} bars={ev.chart} />
            <p className="mt-2 t-mono leading-[1.4] text-faint">{ev.chartNote}</p>

            <table className="mt-4 w-full border-collapse text-left">
              <caption className="sr-only">{ev.tableCaption}</caption>
              <thead>
                <tr className="t-mono text-faint">
                  <th scope="col" className="pb-2 pr-2 font-normal">{ev.columns.measure}</th>
                  <th scope="col" className="pb-2 text-right font-normal">{ev.columns.result}</th>
                </tr>
              </thead>
              <tbody>
                {ev.rows.map((r) => (
                  <tr key={r.label} className="border-t border-line">
                    <th scope="row" className="py-2 pr-2 text-left font-normal">
                      <span className="block t-body-sm text-muted">{r.label}</span>
                      <span className="mt-0.5 block t-mono text-[11px] leading-[1.35] text-faint">{r.note}</span>
                    </th>
                    <td className="py-2 text-right align-top t-mono tabular-nums text-fg">{r.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="mt-4 grid gap-2 border-t border-line pt-3">
              {ev.bullets.map((b) => (
                <li key={b} className="flex items-start gap-2.5 t-body-sm leading-[1.45] text-muted">
                  <Check aria-hidden className="mt-1 size-3.5 shrink-0 text-proof" />
                  {b}
                </li>
              ))}
            </ul>

            <p className="mt-4 t-mono leading-[1.5] break-words text-faint">
              {t.ui.source} ·{' '}
              <a href={ev.sourceMd.href} target="_blank" rel="noreferrer" className={LINK}>
                {ev.sourceMd.label}
              </a>{' '}
              ·{' '}
              <a href={ev.sourceJson.href} target="_blank" rel="noreferrer" className={LINK}>
                {ev.sourceJson.label}
              </a>{' '}
              ·{' '}
              <a href={ev.sourceConfig.href} target="_blank" rel="noreferrer" className={LINK}>
                {ev.sourceConfig.label}
              </a>{' '}
              · {ev.ciJob} · {ev.date} · commit {EVAL.ref}
            </p>
          </div>
        </div>
      </Container>
    </section>
  )
}
