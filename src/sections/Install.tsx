import { SectionMark } from '../components/Art'
import { CopyButton } from '../components/CopyButton'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Container } from '../components/Container'
import { INSTALL, TOOL_REF } from '../content'

/** Three commands to a registered server, plus what the host config looks like. */
export function Install() {
  return (
    <section id="install" className="relative scroll-mt-24 overflow-hidden border-t border-white/6 bg-[linear-gradient(180deg,#08100f,#050b0d)] py-24 sm:py-28" aria-labelledby="install-title">
      <SectionMark shape="file" className="-top-10 right-0 size-[300px]" />
      <Container>
        <SectionHeading as="h2" eyebrow={INSTALL.eyebrow} title={INSTALL.title} sub={INSTALL.sub} />

        <ol className="mt-14 grid gap-3">
          {INSTALL.steps.map((s, i) => (
            <li key={s.title}>
              <Reveal delay={i * 60}>
                <div className="depth grid min-w-0 gap-5 rounded-card bg-surface p-6 md:grid-cols-[1fr_1.1fr] md:items-center">
                  <div>
                    <p className="font-mono text-[12px] tracking-[0.02em] text-faint">Step {String(i + 1).padStart(2, '0')}</p>
                    <h3 className="mt-2 text-[20px] font-medium tracking-[-0.01em]">{s.title}</h3>
                    <p className="mt-2 text-[14.5px] leading-relaxed text-muted">{s.body}</p>
                  </div>
                  <div className="relative min-w-0">
                    <pre className="scrollbar-thin overflow-x-auto rounded-[14px] bg-[#02080a] px-4 pt-11 pb-4 font-mono text-[12.5px] leading-[1.9] whitespace-pre-wrap break-words text-[#a9bab6] ring-1 ring-inset ring-white/8">
                      {s.code.map((line) => (
                        <div key={line}>
                          <span aria-hidden className="select-none text-brand/70">$ </span>
                          {line}
                        </div>
                      ))}
                    </pre>
                    <CopyButton text={s.code.join('\n')} label={`Copy step ${i + 1}`} className="absolute top-2 right-2" />
                  </div>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>

        <div className="mt-4 grid gap-3 lg:grid-cols-[1.2fr_1fr]">
          <Reveal>
            <div className="depth h-full min-w-0 rounded-card bg-surface p-6">
              <h3 className="text-[17px] font-medium">{INSTALL.config.title}</h3>
              <p className="mt-1 text-[14px] text-muted">{INSTALL.config.body}</p>
              <div className="relative mt-4 min-w-0">
                <pre className="scrollbar-thin overflow-x-auto rounded-[14px] bg-[#02080a] px-4 pt-11 pb-4 font-mono text-[12px] leading-[1.8] whitespace-pre-wrap break-words text-[#a9bab6] ring-1 ring-inset ring-white/8">
                  {INSTALL.config.json.map((line) => (
                    <div key={line}>{line}</div>
                  ))}
                </pre>
                <CopyButton text={INSTALL.config.json.join('\n')} label="Copy JSON" className="absolute top-2 right-2" />
              </div>
            </div>
          </Reveal>

          <Reveal delay={80}>
            <div className="depth h-full min-w-0 rounded-card bg-surface p-6">
              <h3 className="text-[17px] font-medium">What you need</h3>
              <dl className="mt-4 grid gap-4">
                {INSTALL.requirements.map((r) => (
                  <div key={r.app}>
                    <dt className="font-mono text-[12px] tracking-[0.04em] text-brand-text">{r.app}</dt>
                    <dd className="mt-1 text-[14px] leading-relaxed text-muted">{r.needs}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-6 text-[13.5px] text-faint">
                Every argument is in the{' '}
                <a href={TOOL_REF} target="_blank" rel="noreferrer" className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
                  tool reference
                </a>
                .
              </p>
            </div>
          </Reveal>
        </div>
      </Container>
    </section>
  )
}
