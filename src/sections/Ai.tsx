import { Check, Minus } from 'lucide-react'

import { SectionMark } from '../components/Art'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Container } from '../components/Container'
import { AI } from '../content'

/** Four providers, one call shape, and five jobs that need no key at all. */
export function Ai() {
  return (
    <section id="ai" className="relative scroll-mt-24 overflow-hidden border-t border-white/6 py-24 sm:py-28" aria-labelledby="ai-title">
      <SectionMark shape="spark" className="-top-10 right-0 size-[300px]" />
      <Container>
        <SectionHeading as="h2" eyebrow={AI.eyebrow} title={AI.title} sub={AI.sub} />

        <div className="mt-14 grid gap-4 lg:grid-cols-[1.05fr_1fr]">
          <Reveal>
            <div className="depth h-full min-w-0 rounded-card bg-surface p-6">
              <h3 className="text-[18px] font-medium">The provider matrix, reported truthfully</h3>
              <div className="mt-4 w-full min-w-0 overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13.5px] sm:text-[14px]">
                  <thead>
                    <tr className="text-faint">
                      {AI.matrix.columns.map((c) => (
                        <th key={c} scope="col" className="pb-3 pr-3 font-normal last:pr-0">{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="text-[#c6d2cf]">
                    {AI.matrix.rows.map((r) => (
                      <tr key={r.name} className="border-t border-white/6">
                        <td className="py-2.5 pr-3 font-mono text-[12.5px] text-fg">{r.name}</td>
                        {[r.chat, r.stream, r.embed].map((ok, i) => (
                          <td key={i} className="py-2.5 pr-3 last:pr-0">
                            {ok ? <Check aria-label="yes" className="size-4 text-brand-text" /> : <Minus aria-label="no" className="size-4 text-faint" />}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="mt-5 grid gap-2.5 border-t border-white/6 pt-5">
                {AI.points.map((p) => (
                  <li key={p} className="flex items-start gap-2.5 text-[14px] leading-relaxed text-muted">
                    <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-[#7fa39a]" />
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>

          <Reveal delay={70}>
            <div className="depth h-full min-w-0 rounded-card bg-surface p-6">
              <h3 className="text-[18px] font-medium">Five calls that cost nothing by default</h3>
              <p className="mt-1.5 text-[14px] text-muted">Name a provider and a model and the same input goes through the model instead.</p>
              <ul className="mt-4 grid gap-3.5">
                {AI.assist.map((a) => (
                  <li key={a.name}>
                    <p className="font-mono text-[12.5px] text-brand-text">{a.name}</p>
                    <p className="mt-0.5 text-[14px] leading-relaxed text-[#c6d2cf]">{a.body}</p>
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </div>
      </Container>
    </section>
  )
}
