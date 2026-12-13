import { Check, Minus } from 'lucide-react'

import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { AI } from '../content'

/*
  Layout: duo. Two columns that answer each other: the provider matrix on the
  left, the five keyless calls on the right. Both are lists on a rule, no cards.
*/
export function Ai() {
  return (
    <section id="ai" className="scroll-mt-24 band-page rhythm-short" aria-labelledby="ai-title">
      <Container>
        <SectionHeading
          id="ai-title"
          eyebrow="AI, local first"
          title="One call shape, any provider"
          sub="Five providers behind one interface, and five jobs that need no key at all."
        />

        <div className="col-span-12 mt-12 grid gap-x-12 gap-y-10 lg:grid-cols-2">
          <div className="min-w-0">
            <h3 className="t-body font-semibold text-fg">The provider matrix, reported truthfully</h3>
            <table className="mt-4 w-full border-collapse text-left">
              <caption className="sr-only">Chat, streaming and embeddings per provider, as the server reports them.</caption>
              <thead>
                <tr className="t-mono text-faint">
                  {AI.matrix.columns.map((c) => (
                    <th key={c} scope="col" className="pb-2 pr-3 font-normal last:pr-0">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {AI.matrix.rows.map((r) => (
                  <tr key={r.name} className="border-t border-line">
                    <th scope="row" className="py-2 pr-3 text-left font-normal t-mono text-fg">
                      {r.name}
                    </th>
                    {[r.chat, r.stream, r.embed].map((ok, i) => (
                      <td key={i} className="py-2 pr-3 last:pr-0">
                        {ok ? <Check aria-label="yes" className="size-4 text-brand-text" /> : <Minus aria-label="no" className="size-4 text-faint" />}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="mt-5 grid gap-2 border-t border-line pt-4">
              {AI.points.map((p) => (
                <li key={p} className="flex items-start gap-2.5 t-body-sm leading-[1.45] text-muted">
                  <Check aria-hidden className="mt-1 size-3.5 shrink-0 text-proof" />
                  {p}
                </li>
              ))}
            </ul>
          </div>

          <div className="min-w-0">
            <h3 className="t-body font-semibold text-fg">Five calls that cost nothing by default</h3>
            <p className="mt-1 t-body-sm text-muted">Name a provider and a model and the same input goes through the model instead.</p>
            <ul className="mt-4 grid">
              {AI.assist.map((a) => (
                <li key={a.name} className="border-t border-line py-3 first:pt-2">
                  <p className="t-mono text-brand-text">{a.name}</p>
                  <p className="mt-0.5 t-body-sm leading-[1.45] text-soft">{a.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Container>
    </section>
  )
}
