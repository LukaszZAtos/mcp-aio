import { Lock, ShieldCheck } from 'lucide-react'

import { SectionMark } from '../components/Art'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Container } from '../components/Container'
import { SECURITY } from '../content'

/** Six guarantees, the command guard and the hardening list. */
export function Security() {
  return (
    <section id="security" className="relative scroll-mt-24 band-panel rhythm-short overflow-hidden" aria-labelledby="security-title">
      <SectionMark shape="shield" className="-top-12 right-0 size-[320px]" />
      <Container>
        <SectionHeading as="h2" eyebrow={SECURITY.eyebrow} title={SECURITY.title} sub={SECURITY.sub} />

        <div className="mt-16 grid gap-6 sm:grid-cols-2">
          {SECURITY.items.map((item, i) => (
            <Reveal key={item.title} delay={Math.min(i, 3) * 120}>
              <div className="depth lift flex h-full gap-6 rounded-card-sm bg-raised p-6">
                <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-[10px] bg-brand/10 text-brand-text ring-1 ring-inset ring-brand/20">
                  {i % 2 === 0 ? <Lock aria-hidden className="size-4" /> : <ShieldCheck aria-hidden className="size-4" />}
                </span>
                <div>
                  <h3 className="t-body font-semibold">{item.title}</h3>
                  <p className="mt-1.5 t-body-sm text-muted">{item.body}</p>
                </div>
              </div>
            </Reveal>
          ))}
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1.15fr]">
          <Reveal>
            <div className="depth h-full rounded-card bg-raised p-6">
              <h3 className="t-body font-semibold">{SECURITY.guard.title}</h3>
              <ul className="mt-4 grid grid-cols-1 gap-1.5 t-mono text-soft sm:grid-cols-2">
                {SECURITY.guard.items.map((g) => (
                  <li key={g} className="rounded-[8px] bg-page px-2.5 py-1.5 ring-1 ring-inset ring-line">{g}</li>
                ))}
              </ul>
              <p className="mt-4 t-body-sm text-faint">{SECURITY.guard.note}</p>
            </div>
          </Reveal>

          <Reveal delay={120}>
            <div className="depth h-full rounded-card bg-raised p-6">
              <h3 className="t-body font-semibold">Hardened, with a test for each fix</h3>
              <ul className="mt-4 grid gap-3">
                {SECURITY.hardening.map((h) => (
                  <li key={h} className="t-body-sm text-soft">{h}</li>
                ))}
              </ul>
            </div>
          </Reveal>
        </div>
      </Container>
    </section>
  )
}
