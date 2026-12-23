import { Check, Minus } from '../components/icons-extra'

import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'

/*
  Layout: duo. Two columns that answer each other: the provider matrix on the
  left, the five keyless calls on the right. Both are lists on a rule, no cards.
*/
export function Ai() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="ai" className="scroll-mt-24 band-page rhythm-short" aria-busy="true" />
  const a = lazy.ai
  return (
    <section id="ai" className="scroll-mt-24 band-page rhythm-short" aria-labelledby="ai-title">
      <Container>
        <SectionHeading id="ai-title" eyebrow={a.heading.eyebrow} title={a.heading.title} sub={a.heading.sub} />

        <div className="col-span-12 mt-12 grid gap-x-12 gap-y-10 lg:grid-cols-2">
          <div className="min-w-0">
            <h3 className="t-body font-semibold text-fg">{a.matrix.heading}</h3>
            <table className="mt-4 w-full table-fixed border-collapse text-left">
              <caption className="sr-only">{a.matrix.caption}</caption>
              <thead>
                <tr className="font-mono text-[13px] leading-[1.5] tracking-[0.01em] text-faint sm:text-[15px]">
                  {a.matrix.columns.map((c, i) => (
                    <th
                      key={c}
                      scope="col"
                      className={`${i === 0 ? 'w-[28%] sm:w-[32%]' : i === 1 ? 'w-[14%]' : i === 2 ? 'w-[31%] sm:w-[28%]' : 'w-[27%] sm:w-[26%]'} pb-2 pr-2 font-normal break-words last:pr-0 sm:pr-3`}
                    >
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {a.matrix.rows.map((r) => (
                  <tr key={r.name} className="border-t border-line">
                    <th scope="row" className="py-2 pr-2 text-left font-normal font-mono text-[13px] leading-[1.5] tracking-[0.01em] break-words text-fg sm:pr-3 sm:text-[15px]">
                      {r.name}
                    </th>
                    {[r.chat, r.stream, r.embed].map((ok, i) => (
                      <td key={i} className="py-2 pr-2 break-words last:pr-0 sm:pr-3">
                        {ok ? <Check aria-label={t.ui.yes} className="size-4 text-brand-text" /> : <Minus aria-label={t.ui.no} className="size-4 text-faint" />}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="mt-5 grid gap-2 border-t border-line pt-4">
              {a.points.map((p) => (
                <li key={p} className="flex items-start gap-2.5 t-body-sm leading-[1.45] text-muted">
                  <Check aria-hidden className="mt-1 size-3.5 shrink-0 text-proof" />
                  {p}
                </li>
              ))}
            </ul>
          </div>

          <div className="min-w-0">
            <h3 className="t-body font-semibold text-fg">{a.assist.heading}</h3>
            <p className="mt-1 t-body-sm text-muted">{a.assist.intro}</p>
            <ul className="mt-4 grid">
              {a.assist.items.map((item) => (
                <li key={item.name} className="border-t border-line py-3 first:pt-2">
                  <p className="t-mono text-brand-text">{item.name}</p>
                  <p className="mt-0.5 t-body-sm leading-[1.45] text-soft">{item.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Container>
    </section>
  )
}
