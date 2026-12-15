import { Check } from 'lucide-react'

import { Bars } from '../components/charts/Bars'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { AGENT_UX, EVAL_FEATURE, PLAYBOOKS_FEATURE } from '../agent-ux-content'
import { EVAL, PLAYBOOK_FACTS } from '../facts'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/*
  Layout: split. The six playbooks and their progressive disclosure on the
  left, the 20-scenario agent UX evaluation with its chart and floors on the
  right. Both blocks carry their sources, dates and commits.
*/
export function AgentUx() {
  return (
    <section id="agent-ux" className="scroll-mt-24 band-page rhythm-tall" aria-labelledby="agent-ux-title">
      <Container>
        <SectionHeading id="agent-ux-title" eyebrow={AGENT_UX.eyebrow} title={AGENT_UX.title} sub={AGENT_UX.sub} />

        <div className="col-span-12 mt-10 grid gap-x-10 gap-y-12 border-t border-line pt-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">{PLAYBOOKS_FEATURE.title}</h3>
            <p className="mt-1 max-w-[62ch] t-body-sm text-muted">{PLAYBOOKS_FEATURE.sub}</p>

            <ul className="mt-4 grid gap-x-6 gap-y-4 border-t border-line pt-4 sm:grid-cols-2">
              {PLAYBOOKS_FEATURE.stats.map((s) => (
                <li key={s.label} className="min-w-0">
                  <p className="t-h3 text-brand-text">{s.value}</p>
                  <p className="mt-0.5 t-body-sm text-fg">{s.label}</p>
                  <p className="mt-0.5 t-mono leading-[1.4] break-words text-faint">{s.note}</p>
                </li>
              ))}
            </ul>
            <p className="mt-3 max-w-[66ch] t-body-sm leading-[1.45] text-muted">{PLAYBOOKS_FEATURE.disclosure}</p>

            <ul className="mt-5 grid border-t border-line">
              {PLAYBOOKS_FEATURE.items.map((p) => (
                <li key={p.id} className="border-b border-line py-3">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <span className="t-mono text-[12px] text-brand-text">{p.id}</span>
                    <h4 className="t-body-sm font-semibold text-fg">{p.title}</h4>
                    <span className="ml-auto t-mono text-[12px] text-faint">{p.steps} steps</span>
                  </div>
                  <p className="mt-1 t-body-sm leading-[1.4] text-soft">{p.goal}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 t-mono text-[12px] leading-[1.5] text-brand-text">
                    {p.tools.map((tool, i) => (
                      <span key={`${tool}-${i}`} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        {tool}
                        {i < p.tools.length - 1 && (
                          <span aria-hidden className="text-faint">
                            →
                          </span>
                        )}
                      </span>
                    ))}
                  </p>
                  <p className="mt-1 t-body-sm leading-[1.4] text-muted">
                    <span className="t-mono text-[12px] text-proof">Done · </span>
                    {p.done}
                  </p>
                  <p className="mt-0.5 t-body-sm leading-[1.4] text-muted">
                    <span className="t-mono text-[12px] text-warn">Pitfall · </span>
                    {p.pitfall}
                  </p>
                </li>
              ))}
            </ul>

            <p className="mt-3 t-mono leading-[1.5] break-words text-faint">
              source ·{' '}
              <a href={PLAYBOOKS_FEATURE.sourceMd.href} target="_blank" rel="noreferrer" className={LINK}>
                {PLAYBOOKS_FEATURE.sourceMd.label}
              </a>{' '}
              ·{' '}
              <a href={PLAYBOOKS_FEATURE.sourceTs.href} target="_blank" rel="noreferrer" className={LINK}>
                {PLAYBOOKS_FEATURE.sourceTs.label}
              </a>{' '}
              · {PLAYBOOK_FACTS.date} · commit {PLAYBOOK_FACTS.ref}
            </p>
          </div>

          <div className="min-w-0 lg:col-span-5">
            <p className="t-mono text-brand-text">{EVAL_FEATURE.eyebrow}</p>
            <h3 className="mt-1 t-body font-semibold text-fg">{EVAL_FEATURE.title}</h3>
            <p className="mt-1 max-w-[56ch] t-body-sm text-muted">{EVAL_FEATURE.sub}</p>

            <div className="mt-4 flex items-baseline gap-3 border-t border-line pt-4">
              <p className="t-h2 text-brand-text">{EVAL_FEATURE.stat.value}</p>
              <p className="t-body-sm text-fg">{EVAL_FEATURE.stat.label}</p>
            </div>
            <p className="mt-1 t-mono leading-[1.4] text-faint">{EVAL_FEATURE.stat.note}</p>

            <Bars
              className="mt-4"
              titleId="eval-quality-chart"
              title={`Agent UX evaluation across ${EVAL.scenarios} PL/EN scenarios: top-1 accuracy, top-3 accuracy and MRR`}
              max={100}
              bars={EVAL_FEATURE.chart}
            />
            <p className="mt-2 t-mono leading-[1.4] text-faint">
              actual values; floors are in the table below · MRR is on a 0–1 scale and shares the 0–100 axis
            </p>

            <table className="mt-4 w-full border-collapse text-left">
              <caption className="sr-only">
                Agent UX evaluation results and floors across {EVAL.scenarios} PL/EN scenarios, measured on {EVAL.date}.
              </caption>
              <thead>
                <tr className="t-mono text-faint">
                  <th scope="col" className="pb-2 pr-2 font-normal">
                    Measure
                  </th>
                  <th scope="col" className="pb-2 text-right font-normal">
                    Result
                  </th>
                </tr>
              </thead>
              <tbody>
                {EVAL_FEATURE.rows.map((r) => (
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
              {EVAL_FEATURE.bullets.map((b) => (
                <li key={b} className="flex items-start gap-2.5 t-body-sm leading-[1.45] text-muted">
                  <Check aria-hidden className="mt-1 size-3.5 shrink-0 text-proof" />
                  {b}
                </li>
              ))}
            </ul>

            <p className="mt-4 t-mono leading-[1.5] break-words text-faint">
              source ·{' '}
              <a href={EVAL_FEATURE.sourceMd.href} target="_blank" rel="noreferrer" className={LINK}>
                {EVAL_FEATURE.sourceMd.label}
              </a>{' '}
              ·{' '}
              <a href={EVAL_FEATURE.sourceJson.href} target="_blank" rel="noreferrer" className={LINK}>
                {EVAL_FEATURE.sourceJson.label}
              </a>{' '}
              ·{' '}
              <a href={EVAL_FEATURE.sourceConfig.href} target="_blank" rel="noreferrer" className={LINK}>
                {EVAL_FEATURE.sourceConfig.label}
              </a>{' '}
              · CI job agent-ux-eval · {EVAL.date} · commit {EVAL.ref}
            </p>
          </div>
        </div>
      </Container>
    </section>
  )
}
