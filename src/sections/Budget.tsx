import { SectionMark } from '../components/Art'
import { StatText } from '../components/CountUp'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Container } from '../components/Container'
import { BUDGET } from '../content'

/** The measured context budget: caps, the group filter and usage_report advice. */
export function Budget() {
  return (
    <section id="budget" className="relative scroll-mt-24 band-page rhythm-mid overflow-hidden" aria-labelledby="budget-title">
      <SectionMark shape="pulse" className="-top-10 right-0 size-[300px]" />
      <Container>
        <SectionHeading as="h2" eyebrow={BUDGET.eyebrow} title={BUDGET.title} sub={BUDGET.sub} />

        <ul className="mt-12 grid gap-6 sm:grid-cols-3">
          {BUDGET.stats.map((s) => (
            <li key={s.label} className="border-l border-brand/25 pl-5">
              <p className="t-h2 text-brand-text">
                <StatText text={s.value} />
              </p>
              <p className="mt-2 t-body-sm text-fg">{s.label}</p>
              <p className="mt-1.5 t-body-sm text-faint">{s.note}</p>
            </li>
          ))}
        </ul>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <Reveal>
            <div className="depth h-full min-w-0 rounded-card bg-raised p-6">
              <h3 className="t-body font-semibold">{BUDGET.filter.title}</h3>
              <p className="mt-2 t-body-sm text-muted">{BUDGET.filter.body}</p>
              <pre className="scrollbar-thin mt-4 overflow-x-auto rounded-[14px] bg-page px-4 py-4 t-mono leading-[1.9] whitespace-pre-wrap break-words text-muted ring-1 ring-inset ring-line">
                {BUDGET.filter.code}
              </pre>
              <p className="mt-3 t-mono text-brand-text">{BUDGET.filter.after}</p>
            </div>
          </Reveal>

          <Reveal delay={120}>
            <div className="depth h-full min-w-0 rounded-card bg-raised p-6">
              <h3 className="t-body font-semibold">{BUDGET.advice.title}</h3>
              <ul className="mt-4 grid gap-3">
                {BUDGET.advice.items.map((a, i) => (
                  <li key={a} className="flex gap-3 t-body-sm text-soft">
                    <span className="mt-0.5 t-mono text-brand-text">0{i + 1}</span>
                    {a}
                  </li>
                ))}
              </ul>
              <p className="mt-5 border-t border-line pt-4 t-body-sm text-faint">
                The advice is computed from the measured window, so it changes as the agent’s habits change. A session with no waste gets one sentence saying so, not invented advice.
              </p>
            </div>
          </Reveal>
        </div>
      </Container>
    </section>
  )
}
