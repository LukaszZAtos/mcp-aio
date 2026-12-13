import { ArrowRight } from 'lucide-react'

import { ButtonLink } from '../components/Button'
import { Container } from '../components/Container'
import { StatText } from '../components/CountUp'
import { Shot } from '../components/Shot'
import { CONSOLE_SHOTS, HERO, NUMBERS } from '../content'
import { FACTS } from '../facts'
import { cx } from '../lib/cx'

/*
  The opening: the promise on the left, a live-looking MCP session on the
  right, the four numbers below, and a real console capture underneath.
*/
export function Hero() {
  const overview = CONSOLE_SHOTS[0]
  return (
    <section className="relative isolate overflow-hidden" aria-labelledby="hero-title">
      <div aria-hidden className="absolute inset-0 -z-20 bg-[radial-gradient(ellipse_75%_60%_at_30%_0%,#2b1a0a_0%,#14100c_42%,#050b0d_78%)]" />
      <div aria-hidden className="aurora absolute inset-0 -z-20" />
      <div aria-hidden className="grid-lines absolute inset-0 -z-10" />
      <div aria-hidden className="floor-grid absolute inset-x-0 bottom-0 -z-10 h-[380px]" />
      <div aria-hidden className="scanline absolute inset-0 -z-10" />
      <div aria-hidden className="noise absolute inset-0 -z-10" />

      <Container wide className="pb-16 pt-14 sm:pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
          <div>
            <p className="inline-flex items-center gap-2.5 rounded-full border border-brand/25 bg-brand/8 px-3 py-1.5 font-mono text-[12.5px] tracking-[0.02em] text-brand-text">
              <span aria-hidden className="round size-1.5 animate-twinkle rounded-full bg-brand" />
              {HERO.eyebrow}
              <span className="rounded-full bg-brand/15 px-1.5 py-0.5 font-mono text-[11px] leading-none text-brand-text">v{FACTS.version}</span>
            </p>
            <h1 id="hero-title" className="mt-6 animate-rise text-balance text-[42px] leading-[1.02] font-normal tracking-[-0.035em] sm:text-[58px] lg:text-[62px]">
              <span className="text-fg block">{HERO.titleOne}</span>
              <span className="text-phosphor mt-1 block">{HERO.titleTwo}</span>
            </h1>
            <p className="mt-6 max-w-[520px] animate-rise text-[17px] leading-[1.6] text-[#a7b6b3] [animation-delay:120ms] sm:text-[18px]">{HERO.sub}</p>

            <div className="mt-8 flex animate-rise flex-wrap items-center gap-3 [animation-delay:200ms]">
              <ButtonLink href={HERO.primary.href} size="lg" iconRight={<ArrowRight aria-hidden className="size-4" />}>
                {HERO.primary.label}
              </ButtonLink>
              <ButtonLink href={HERO.secondary.href} variant="dark" size="lg">
                {HERO.secondary.label}
              </ButtonLink>
            </div>

            <ul className="mt-6 flex animate-rise flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[12.5px] text-faint [animation-delay:260ms]">
              {HERO.notes.map((n) => (
                <li key={n} className="inline-flex items-center gap-2">
                  <span aria-hidden className="text-brand-text">+</span>
                  {n}
                </li>
              ))}
            </ul>
          </div>

          <Terminal />
        </div>

        <dl className="mt-16 grid grid-cols-2 gap-x-6 gap-y-8 border-t border-white/6 pt-10 sm:grid-cols-4">
          {NUMBERS.map((n) => (
            <div key={n.label} className="border-l border-brand/25 pl-5">
              <dd className="text-phosphor text-[34px] leading-none font-normal tracking-[-0.03em] sm:text-[42px]">
                <StatText text={n.value} />
              </dd>
              <dt className="mt-2 text-[14.5px] text-muted">{n.label}</dt>
            </div>
          ))}
        </dl>

        {overview && (
          <Shot
            file={overview.file}
            alt="Console overview in the phosphor theme: 360 registered MCP tools in 47 groups, 6 session traces with 0 errors, and the agent executive summary above the efficiency audit."
            caption="The console from the repository, in the phosphor theme: 360 catalogue entries in 47 groups, 6 traces with 0 errors and the agent executive summary. Three tools sit in two groups, so the fleet has 357 distinct tools."
            w={overview.w}
            h={overview.h}
            eager
            className="mt-14"
          />
        )}
      </Container>
    </section>
  )
}

function Terminal() {
  return (
    <div className="depth relative min-w-0 animate-rise overflow-hidden rounded-[22px] bg-[#02080a] shadow-float [animation-delay:140ms]">
      <div className="flex items-center gap-2 border-b border-white/7 px-4 py-3">
        <span aria-hidden className="round size-2.5 rounded-full bg-[#2b3b3d]" />
        <span aria-hidden className="round size-2.5 rounded-full bg-[#2b3b3d]" />
        <span aria-hidden className="round size-2.5 rounded-full bg-brand/60" />
        <p className="ml-2 font-mono text-[12px] tracking-[0.04em] text-faint">{HERO.terminal.title}</p>
        <span className="ml-auto font-mono text-[11.5px] text-brand-text">stdio</span>
      </div>
      <pre tabIndex={0} aria-label="A sample MCP session" className="scrollbar-thin overflow-x-auto px-4 py-4 font-mono text-[12.5px] leading-[1.75] text-[#9fb1ad]">
        {HERO.terminal.lines.map((l, i) => (
          <div
            key={i}
            className={cx('animate-line', l.tone === 'cmd' ? 'text-fg' : l.tone === 'call' ? 'text-brand-text' : 'text-[#869995]')}
            style={{ animationDelay: `${120 + i * 55}ms` }}
          >
            {l.text}
          </div>
        ))}
        <div className="animate-line text-brand-text" style={{ animationDelay: `${120 + HERO.terminal.lines.length * 55}ms` }}>
          <span aria-hidden className="animate-caret">▌</span>
        </div>
      </pre>
    </div>
  )
}
