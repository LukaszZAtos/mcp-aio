import { SectionMark } from '../components/Art'
import { CopyButton } from '../components/CopyButton'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Container } from '../components/Container'
import { INSTALL, TOOL_REF } from '../content'

/** Three commands to a registered server, plus what the host config looks like. */
export function Install() {
  return (
    <section id="install" className="relative scroll-mt-24 band-panel rhythm-tall overflow-hidden" aria-labelledby="install-title">
      <SectionMark shape="file" className="-top-10 right-0 size-[300px]" />
      <Container>
        <SectionHeading as="h2" eyebrow={INSTALL.eyebrow} title={INSTALL.title} sub={INSTALL.sub} />

        <ol className="mt-16 grid gap-6">
          {INSTALL.steps.map((s, i) => (
            <li key={s.title}>
              <Reveal delay={Math.min(i, 3) * 120}>
                <div className="depth grid min-w-0 gap-6 rounded-card bg-raised p-6 md:grid-cols-[1fr_1.1fr] md:items-center md:gap-12">
                  <div>
                    <p className="t-mono text-faint">Step {String(i + 1).padStart(2, '0')}</p>
                    <h3 className="mt-2 t-h3">{s.title}</h3>
                    <p className="mt-2 t-body-sm text-muted">{s.body}</p>
                  </div>
                  <div className="relative min-w-0">
                    <pre className="scrollbar-thin overflow-x-auto rounded-[14px] bg-page px-4 pt-12 pb-4 t-mono leading-[1.9] whitespace-pre-wrap break-words text-muted ring-1 ring-inset ring-line">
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

        <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <Reveal>
            <div className="depth h-full min-w-0 rounded-card bg-raised p-6">
              <h3 className="t-body font-semibold">{INSTALL.config.title}</h3>
              <p className="mt-1 t-body-sm text-muted">{INSTALL.config.body}</p>
              <div className="relative mt-4 min-w-0">
                <pre className="scrollbar-thin overflow-x-auto rounded-[14px] bg-page px-4 pt-12 pb-4 t-mono leading-[1.8] whitespace-pre-wrap break-words text-muted ring-1 ring-inset ring-line">
                  {INSTALL.config.json.map((line) => (
                    <div key={line}>{line}</div>
                  ))}
                </pre>
                <CopyButton text={INSTALL.config.json.join('\n')} label="Copy JSON" className="absolute top-2 right-2" />
              </div>
            </div>
          </Reveal>

          <Reveal delay={120}>
            <div className="depth h-full min-w-0 rounded-card bg-raised p-6">
              <h3 className="t-body font-semibold">What you need</h3>
              <dl className="mt-4 grid gap-6">
                {INSTALL.requirements.map((r) => (
                  <div key={r.app}>
                    <dt className="t-mono text-brand-text">{r.app}</dt>
                    <dd className="mt-1 t-body-sm text-muted">{r.needs}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-6 border-t border-line pt-4 t-body-sm text-faint">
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
