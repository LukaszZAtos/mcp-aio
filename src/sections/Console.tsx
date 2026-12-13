import { CopyButton } from '../components/CopyButton'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Shot } from '../components/Shot'
import { Container } from '../components/Container'
import { CONSOLE, CONSOLE_SHOTS, DOCS } from '../content'

/** The operator console: real captures, every tab and the token model. */
export function Console() {
  return (
    <section id="console" className="scroll-mt-24 border-t border-white/6 bg-[linear-gradient(180deg,#08100f,#050b0d)] py-24 sm:py-28" aria-labelledby="console-title">
      <Container wide>
        <div className="grid gap-12 lg:grid-cols-[1fr_1fr] lg:items-center lg:gap-16">
          <div>
            <SectionHeading as="h2" align="left" eyebrow={CONSOLE.eyebrow} title={CONSOLE.title} sub={CONSOLE.sub} />
            <div className="mt-8 flex flex-wrap gap-1.5">
              {CONSOLE.scopes.map((s) => (
                <span key={s} className="rounded-[8px] bg-white/5 px-2 py-1 font-mono text-[11.5px] text-[#a9bab6] ring-1 ring-inset ring-white/8">{s}</span>
              ))}
            </div>
            <p className="mt-6 text-[14.5px] text-muted">
              <a href={DOCS} target="_blank" rel="noreferrer" className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
                Console documentation
              </a>{' '}
              covers every view, scope and token rule.
            </p>
          </div>

          <Reveal>
            <div className="depth overflow-hidden rounded-[22px] bg-[#02080a] shadow-float">
              <div className="flex items-center gap-2 border-b border-white/7 px-4 py-3">
                <span aria-hidden className="round size-2.5 rounded-full bg-[#2b3b3d]" />
                <span aria-hidden className="round size-2.5 rounded-full bg-[#2b3b3d]" />
                <span aria-hidden className="round size-2.5 rounded-full bg-brand/60" />
                <p className="ml-2 font-mono text-[12px] tracking-[0.04em] text-faint">operator console</p>
                <span className="ml-auto font-mono text-[11.5px] text-brand-text">loopback</span>
              </div>
              <div className="px-4 py-4">
                <div className="relative">
                  <CopyButton text={CONSOLE.command} label="Copy command" className="absolute top-0 right-0" />
                  <pre tabIndex={0} aria-label="The console command and its token line" className="overflow-x-auto pr-24 font-mono text-[12.5px] leading-[1.8] text-[#9fb1ad]">
                    <div className="text-fg">$ {CONSOLE.command}</div>
                    <div className="text-[#869995]">admin token · printed once · stored hashed</div>
                    <div className="text-[#869995]">http://127.0.0.1:4319</div>
                  </pre>
                </div>
                <ul className="mt-4 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {CONSOLE.tabs.slice(0, 9).map((t) => (
                    <li key={t.name} className="truncate rounded-[8px] bg-white/5 px-2 py-1.5 font-mono text-[11.5px] text-[#a9bab6]">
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

        <div className="mt-16 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CONSOLE.tabs.map((t, i) => (
            <Reveal key={t.name} delay={Math.min(i, 6) * 40}>
              <div className="depth lift h-full rounded-card-sm bg-surface p-5">
                <h3 className="text-[16px] font-medium">{t.name}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{t.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  )
}
