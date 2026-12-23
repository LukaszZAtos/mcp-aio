import { Check, TriangleAlert } from '../components/icons-extra'

import { Container } from '../components/Container'
import { SuiteMatrix } from '../components/charts/Bars'
import { StatText } from '../components/CountUp'
import { SectionHeading } from '../components/SectionHeading'
import { FACTS } from '../facts'
import { useLazyCopy } from '../i18n/useLazyCopy'

/*
  Layout: metrics. Three counted numbers across the top, one dot per suite under
  them with the same numbers in a table, then the claims the suite proves and
  the limits the page states, in two dense columns.
*/
export function Proof() {
  const lazy = useLazyCopy()
  if (!lazy) return <section id="proof" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const p = lazy.proof
  return (
    <section id="proof" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="proof-title">
      <Container>
        <SectionHeading id="proof-title" eyebrow={p.heading.eyebrow} title={p.heading.title} sub={p.heading.sub} />

        <ul className="col-span-12 mt-10 grid gap-6 border-t border-line pt-6 sm:grid-cols-3">
          {p.checks.map((c) => (
            <li key={c.label}>
              <p className="t-h2 text-brand-text">
                <StatText text={c.value} />
              </p>
              <p className="mt-1.5 t-body-sm text-fg">{c.label}</p>
              <p className="mt-1 t-body-sm leading-[1.4] text-faint">{c.note}</p>
            </li>
          ))}
        </ul>

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-6 border-t border-line pt-6 lg:grid-cols-12">
          <figure className="min-w-0 lg:col-span-7">
            <SuiteMatrix
              count={FACTS.suites}
              titleId="suite-matrix"
              title={p.matrixTitle(FACTS.suites)}
              desc={p.matrixDesc(FACTS.suites)}
            />
            <figcaption className="mt-2 t-mono text-faint">{p.matrixCaption}</figcaption>
          </figure>
          <div className="min-w-0 lg:col-span-5">
            <div className="min-w-0 w-full overflow-x-auto" tabIndex={0} role="region" aria-label={p.tableCaption}>
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">{p.tableCaption}</caption>
              <thead>
                <tr className="t-mono text-faint">
                  <th scope="col" className="pb-1.5 pr-2 font-normal">
                    {p.tableHeaders.count}
                  </th>
                  <th scope="col" className="pb-1.5 pr-2 text-right font-normal">
                    {p.tableHeaders.value}
                  </th>
                  <th scope="col" className="pb-1.5 font-normal">
                    {p.tableHeaders.source}
                  </th>
                </tr>
              </thead>
              <tbody>
                {p.tableRows.map((r) => (
                  <tr key={r.label} className="border-t border-line">
                    <th scope="row" className="py-1.5 pr-2 text-left font-normal t-body-sm text-fg">
                      {r.label}
                    </th>
                    <td className="py-1.5 pr-2 text-right t-mono tabular-nums text-brand-text">{r.value}</td>
                    <td className="py-1.5 t-mono text-faint">{r.src}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <p className="mt-2 t-mono leading-[1.4] text-faint">{p.sourceNote}</p>
          </div>
        </div>

        <div className="col-span-12 mt-10 grid gap-x-12 gap-y-8 lg:grid-cols-2">
          <div>
            <h3 className="t-body font-semibold text-fg">{p.provenHeading}</h3>
            <ul className="mt-3 grid border-t border-line">
              {p.proven.map((item) => (
                <li key={item} className="flex items-start gap-2.5 border-b border-line py-2.5 t-body-sm leading-[1.45] text-soft">
                  <Check aria-hidden className="mt-1 size-3.5 shrink-0 text-proof" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="flex items-center gap-2 t-body font-semibold text-fg">
              <TriangleAlert aria-hidden className="size-4 text-warn" />
              {p.limits.title}
            </h3>
            <ul className="mt-3 grid border-t border-line">
              {p.limits.items.map((l) => (
                <li key={l} className="border-b border-line py-2.5 t-body-sm leading-[1.45] text-muted">
                  {l}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Container>
    </section>
  )
}
