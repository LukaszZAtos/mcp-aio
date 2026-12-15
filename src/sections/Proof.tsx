import { Check, TriangleAlert } from 'lucide-react'

import { Container } from '../components/Container'
import { SuiteMatrix } from '../components/charts/Bars'
import { StatText } from '../components/CountUp'
import { SectionHeading } from '../components/SectionHeading'
import { FACTS } from '../facts'
import { VERIFY } from '../content'

/*
  Layout: metrics. Three counted numbers across the top, one dot per suite under
  them with the same numbers in a table, then the claims the suite proves and
  the limits the page states, in two dense columns.
*/
export function Proof() {
  return (
    <section id="proof" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="proof-title">
      <Container>
        <SectionHeading
          id="proof-title"
          eyebrow="Proof"
          title="Verified, not just compiled"
          sub={`${VERIFY.checks[0]?.value} suites, real Docker, real Chromium, and the limits written down.`}
        />

        <ul className="col-span-12 mt-10 grid gap-6 border-t border-line pt-6 sm:grid-cols-3">
          {VERIFY.checks.map((c) => (
            <li key={c.label}>
              <p className="t-h2 text-brand-text">
                <StatText text={c.value} />
              </p>
              <p className="mt-1.5 t-body-sm text-fg">{c.label}</p>
              <p className="mt-1 t-body-sm leading-[1.4] text-faint">{c.note}</p>
            </li>
          ))}
        </ul>

        <div className="col-span-12 mt-10 grid gap-x-10 gap-y-6 border-t border-line pt-6 lg:grid-cols-12">
          <figure className="min-w-0 lg:col-span-7">
            <SuiteMatrix count={FACTS.suites} titleId="suite-matrix" />
            <figcaption className="mt-2 t-mono text-faint">one dot per suite · {FACTS.suites} dots · source · console/tests/self-improvement.test.ts · 15 Dec 2026</figcaption>
          </figure>
          <div className="min-w-0 lg:col-span-5">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">The counts this page states, and the file each comes from</caption>
              <thead>
                <tr className="t-mono text-faint">
                  <th scope="col" className="pb-1.5 pr-2 font-normal">
                    Count
                  </th>
                  <th scope="col" className="pb-1.5 pr-2 text-right font-normal">
                    Value
                  </th>
                  <th scope="col" className="pb-1.5 font-normal">
                    Source
                  </th>
                </tr>
              </thead>
              <tbody>
                {[
                  { label: 'test suites', value: String(FACTS.suites), src: 'console suite count' },
                  { label: 'tools', value: String(FACTS.tools), src: 'tools/env.ts' },
                  { label: 'groups', value: String(FACTS.groups), src: 'tools/env.ts' },
                  { label: 'client profiles', value: String(FACTS.profiles), src: 'src/profile-data.ts' },
                ].map((r) => (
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
            <p className="mt-2 t-mono leading-[1.4] text-faint">source · src/facts.ts · checked against {FACTS.version} on every push</p>
          </div>
        </div>

        <div className="col-span-12 mt-10 grid gap-x-12 gap-y-8 lg:grid-cols-2">
          <div>
            <h3 className="t-body font-semibold text-fg">Things the suite actually proves</h3>
            <ul className="mt-3 grid border-t border-line">
              {VERIFY.proven.map((p) => (
                <li key={p} className="flex items-start gap-2.5 border-b border-line py-2.5 t-body-sm leading-[1.45] text-soft">
                  <Check aria-hidden className="mt-1 size-3.5 shrink-0 text-proof" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="flex items-center gap-2 t-body font-semibold text-fg">
              <TriangleAlert aria-hidden className="size-4 text-warn" />
              {VERIFY.limits.title}
            </h3>
            <ul className="mt-3 grid border-t border-line">
              {VERIFY.limits.items.map((l) => (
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
