import { Check } from '../components/icons-extra'

import { FeatureGlyph } from '../components/Art'
import { StatText } from '../components/CountUp'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { useLazyCopy } from '../i18n/useLazyCopy'

const KINDS = ['time', 'money', 'resources', 'risk'] as const

/*
  Layout: split. The four costs of a working agent on the left as a ledger of
  ruled rows, the budget tools that measure them on the right. Savings and
  budget were two sections with the same subject; here they are one.
*/
export function Cost() {
  const lazy = useLazyCopy()
  if (!lazy) return <section id="savings" className="scroll-mt-24 band-panel rhythm-short" aria-busy="true" />
  const t = lazy
  return (
    <section id="savings" className="scroll-mt-24 band-panel rhythm-short" aria-labelledby="savings-title">
      <Container>
        <SectionHeading
          id="savings-title"
          eyebrow={t.cost.heading.eyebrow}
          title={t.cost.heading.title}
          sub={t.cost.heading.sub}
        />

        <div className="col-span-12 mt-12 grid gap-x-6 gap-y-12 lg:grid-cols-12">
          <ol className="lg:col-span-7">
            {t.cost.cards.map((c, i) => (
              <li key={c.kicker} className="border-t border-line py-5 first:border-t-0 first:pt-0">
                <div className="flex items-center gap-2.5">
                  <FeatureGlyph kind={KINDS[i] ?? 'time'} className="text-brand-text" />
                  <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-brand-text">{c.kicker}</p>
                </div>
                <h3 className="mt-3 t-h3 text-fg">{c.title}</h3>
                <p className="mt-1.5 t-body-sm text-muted">{c.body}</p>
                <ul className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                  {c.points.map((p) => (
                    <li key={p} className="flex items-start gap-2 t-body-sm leading-[1.4] text-soft">
                      <Check aria-hidden className="mt-1 size-3.5 shrink-0 text-proof" />
                      {p}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>

          <div className="min-w-0 lg:col-span-5">
            <ul className="grid grid-cols-1 gap-5 border-t border-line pt-6 sm:grid-cols-3 sm:gap-4">
              {t.cost.stats.map((s) => (
                <li key={s.label} className="min-w-0">
                  <p className="t-h2 break-words text-brand-text">
                    <StatText text={s.value} />
                  </p>
                  <p className="mt-1.5 t-body-sm break-words text-fg">{s.label}</p>
                  <p className="mt-1 t-body-sm leading-[1.4] break-words text-faint">{s.note}</p>
                </li>
              ))}
            </ul>

            <div className="mt-8 border-t border-line pt-6">
              <h3 className="t-body font-semibold text-fg">{t.cost.filter.title}</h3>
              <p className="mt-1.5 t-body-sm text-muted">{t.cost.filter.body}</p>
              <pre className="scrollbar-thin mt-3 overflow-x-auto rounded-[12px] bg-page px-3.5 py-3 t-mono whitespace-pre-wrap break-words text-muted ring-1 ring-inset ring-line">
                {t.cost.filter.code}
              </pre>
              <p className="mt-2.5 t-mono text-brand-text">{t.cost.filter.after}</p>
            </div>

            <div className="mt-8 border-t border-line pt-6">
              <h3 className="t-body font-semibold text-fg">{t.cost.advice.title}</h3>
              <ul className="mt-3 grid gap-2">
                {t.cost.advice.items.map((a, i) => (
                  <li key={a} className="flex gap-2.5 t-body-sm leading-[1.4] text-soft">
                    <span aria-hidden className="t-mono text-brand-text">
                      0{i + 1}
                    </span>
                    {a}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
