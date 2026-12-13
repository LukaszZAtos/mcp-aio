import { ArrowRight } from 'lucide-react'

import { ButtonLink } from '../components/Button'
import { Container } from '../components/Container'
import { StatText } from '../components/CountUp'
import { Shot } from '../components/Shot'
import { CONSOLE_SHOTS, HERO, NUMBERS } from '../content'
import { FACTS } from '../facts'
import { cx } from '../lib/cx'

/*
  The opening, on the grid: the promise as a 96 px statement across all twelve
  columns, the sample session beside the argument, the four numbers, and a real
  console capture underneath. One background, no gradient. The capture is
  preloaded from index.html with the same srcset, and it is the largest paint on
  a phone, so nothing may stand between it and the network.
*/
export function Hero() {
  const overview = CONSOLE_SHOTS[0]
  return (
    <section className="band-page rhythm-tall" aria-labelledby="hero-title">
      <Container>
        <p className="t-mono col-span-12 flex flex-wrap items-center gap-x-3 gap-y-2 text-brand-text">
          <span aria-hidden className="h-px w-10 bg-brand" />
          {HERO.eyebrow}
          <span className="rounded-full border border-line-strong px-2 py-0.5 text-fg">v{FACTS.version}</span>
        </p>

        <h1 id="hero-title" className="t-display col-span-12 mt-8 max-w-[15ch] text-fg">
          <span className="block">{HERO.titleOne}</span>
          <span className="block text-brand-text">{HERO.titleTwo}</span>
        </h1>

        <div className="col-span-12 mt-12 grid gap-12 lg:grid-cols-12 lg:gap-6">
          <div className="min-w-0 lg:col-span-5">
            <p className="t-body max-w-[44ch] text-soft">{HERO.sub}</p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <ButtonLink href={HERO.primary.href} size="lg" iconRight={<ArrowRight aria-hidden className="size-4" />}>
                {HERO.primary.label}
              </ButtonLink>
              <ButtonLink href={HERO.secondary.href} variant="dark" size="lg">
                {HERO.secondary.label}
              </ButtonLink>
            </div>

            <ul className="t-mono mt-8 grid gap-2 text-faint">
              {HERO.notes.map((n) => (
                <li key={n} className="flex items-center gap-3">
                  <span aria-hidden className="text-brand">
                    +
                  </span>
                  {n}
                </li>
              ))}
            </ul>
          </div>

          <div className="min-w-0 lg:col-span-7">
            <Terminal />
          </div>
        </div>

        <dl className="col-span-12 mt-16 grid grid-cols-2 gap-x-6 gap-y-10 border-t border-line pt-10 sm:grid-cols-4">
          {NUMBERS.map((n) => (
            <div key={n.label} className="border-l border-line-strong pl-6">
              <dd className="t-h2 text-brand-text">
                <StatText text={n.value} />
              </dd>
              <dt className="mt-2 t-body-sm text-muted">{n.label}</dt>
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
            widths={[640, 960, 1280, 1920]}
            sizes="(min-width: 1280px) 1216px, calc(100vw - 48px)"
            className="col-span-12 mt-16"
            eager
          />
        )}
      </Container>
    </section>
  )
}

function Terminal() {
  return (
    <div className="depth relative min-w-0 overflow-hidden rounded-card bg-page">
      <div className="flex items-center gap-2 border-b border-line px-5 py-3">
        <span aria-hidden className="round size-2.5 rounded-full bg-raised" />
        <span aria-hidden className="round size-2.5 rounded-full bg-raised" />
        <span aria-hidden className="round size-2.5 rounded-full bg-brand" />
        <p className="t-mono ml-3 text-faint">{HERO.terminal.title}</p>
        <span className="t-mono ml-auto text-brand-text">stdio</span>
      </div>
      <pre tabIndex={0} aria-label="A sample MCP session" className="scrollbar-thin overflow-x-auto px-5 py-5 t-mono text-muted">
        {HERO.terminal.lines.map((l, i) => (
          <div key={i} className={cx(l.tone === 'cmd' ? 'text-fg' : l.tone === 'call' ? 'text-brand-text' : 'text-faint')}>
            {l.text}
          </div>
        ))}
      </pre>
    </div>
  )
}
