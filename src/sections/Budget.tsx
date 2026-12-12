import { SectionMark } from '../components/Art'
import { StatText } from '../components/CountUp'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Container } from '../components/Container'
import { BUDGET } from '../content'

/** The measured context budget: caps, the group filter and usage_report advice. */
export function Budget() {
  return (
    <section id="budget" className="relative scroll-mt-24 overflow-hidden border-t border-white/6 bg-[linear-gradient(180deg,#08100f,#050b0d)] py-24 sm:py-28" aria-labelledby="budget-title">
      <SectionMark shape="pulse" className="-top-10 right-0 size-[300px]" />
      <Container>
        <SectionHeading as="h2" eyebrow={BUDGET.eyebrow} title={BUDGET.title} sub={BUDGET.sub} />

        <ul className="mt-12 grid gap-4 sm:grid-cols-3">
          {BUDGET.stats.map((s) => (
            <li key={s.label} className="border-l border-brand/25 pl-5">
              <p className="text-phosphor text-[34px] leading-none font-normal tracking-[-0.03em]">
                <StatText text={s.value} />
              </p>
              <p className="mt-2 text-[15px] text-fg">{s.label}</p>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-faint">{s.note}</p>
            </li>
          ))}
        </ul>

        <div className="mt-8 grid gap-4 lg:grid-cols-2">
          <Reveal>
            <div className="depth h-full min-w-0 rounded-card bg-surface p-6">
              <h3 className="text-[18px] font-medium">{BUDGET.filter.title}</h3>
              <p className="mt-2 text-[14.5px] leading-relaxed text-muted">{BUDGET.filter.body}</p>
              <pre className="scrollbar-thin mt-4 overflow-x-auto rounded-[14px] bg-[#02080a] px-4 py-4 font-mono text-[12px] leading-[1.9] whitespace-pre-wrap break-words text-[#a9bab6] ring-1 ring-inset ring-white/8">
                {BUDGET.filter.code}
              </pre>
              <p className="mt-3 font-mono text-[12.5px] text-brand-text">{BUDGET.filter.after}</p>
            </div>
          </Reveal>

          <Reveal delay={70}>
            <div className="depth h-full min-w-0 rounded-card bg-surface p-6">
              <h3 className="text-[18px] font-medium">{BUDGET.advice.title}</h3>
              <ul className="mt-4 grid gap-3">
                {BUDGET.advice.items.map((a, i) => (
                  <li key={a} className="flex gap-3 text-[14.5px] leading-relaxed text-[#c6d2cf]">
                    <span className="mt-0.5 font-mono text-[12px] text-brand-text">0{i + 1}</span>
                    {a}
                  </li>
                ))}
              </ul>
              <p className="mt-5 border-t border-white/6 pt-4 text-[13.5px] text-faint">
                The advice is computed from the measured window, so it changes as the agent’s habits change. A session with no waste gets one sentence saying so, not invented advice.
              </p>
            </div>
          </Reveal>
        </div>
      </Container>
    </section>
  )
}
