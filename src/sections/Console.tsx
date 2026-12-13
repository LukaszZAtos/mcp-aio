import { CopyButton } from '../components/CopyButton'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Shot } from '../components/Shot'
import { Container } from '../components/Container'
import { CONSOLE, CONSOLE_SHOTS, DOCS } from '../content'

/** The operator console: real captures, every tab and the token model. */
export function Console() {
  return (
    <section id="console" className="scroll-mt-24 band-page rhythm-tall" aria-labelledby="console-title">
      <Container>
        <div className="grid gap-12 lg:grid-cols-2 lg:items-center lg:gap-6">
          <div className="min-w-0">
            <SectionHeading as="h2" align="left" eyebrow={CONSOLE.eyebrow} title={CONSOLE.title} sub={CONSOLE.sub} />
            <div className="mt-8 flex flex-wrap gap-1.5">
              {CONSOLE.scopes.map((s) => (
                <span key={s} className="rounded-[8px] bg-page px-2 py-1 t-mono text-muted ring-1 ring-inset ring-line">{s}</span>
              ))}
            </div>
            <p className="mt-6 t-body-sm text-muted">
              <a href={DOCS} target="_blank" rel="noreferrer" className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
                Console documentation
              </a>{' '}
              covers every view, scope and token rule.
            </p>
          </div>

          <Reveal>
            <div className="depth min-w-0 overflow-hidden rounded-card bg-page shadow-float">
              <div className="flex items-center gap-2 border-b border-line px-5 py-3">
                <span aria-hidden className="round size-2.5 rounded-full bg-raised" />
                <span aria-hidden className="round size-2.5 rounded-full bg-raised" />
                <span aria-hidden className="round size-2.5 rounded-full bg-brand" />
                <p className="ml-3 t-mono text-faint">operator console</p>
                <span className="ml-auto t-mono text-brand-text">loopback</span>
              </div>
              <div className="px-5 py-5">
                <div className="relative">
                  <CopyButton text={CONSOLE.command} label="Copy command" className="absolute top-0 right-0" />
                  <pre tabIndex={0} aria-label="The console command and its token line" className="overflow-x-auto pr-24 t-mono leading-[1.8] text-muted">
                    <div className="text-fg">$ {CONSOLE.command}</div>
                    <div className="text-faint">admin token · printed once · stored hashed</div>
                    <div className="text-faint">http://127.0.0.1:4319</div>
                  </pre>
                </div>
                <ul className="mt-6 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {CONSOLE.tabs.slice(0, 9).map((t) => (
                    <li key={t.name} className="truncate rounded-[8px] bg-raised px-2 py-1.5 t-mono text-muted">
                      {t.name}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Reveal>
        </div>

        <div className="mt-16 grid gap-6 sm:grid-cols-2">
          {CONSOLE_SHOTS.slice(1).map((shot) => (
            <Shot key={shot.file} file={shot.file} alt={shot.alt} caption={shot.caption} w={shot.w} h={shot.h} />
          ))}
        </div>

        <div className="mt-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {CONSOLE.tabs.map((t, i) => (
            <Reveal key={t.name} delay={Math.min(i, 3) * 120}>
              <div className="depth lift h-full rounded-card-sm bg-raised p-6">
                <h3 className="t-body font-semibold">{t.name}</h3>
                <p className="mt-1.5 t-body-sm text-muted">{t.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  )
}
