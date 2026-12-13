import { Container } from '../components/Container'
import { CopyButton } from '../components/CopyButton'
import { SectionHeading } from '../components/SectionHeading'
import { DISTRIBUTION, INSTALL, TOOL_REF } from '../content'

/*
  Layout: split. The three ways to get the package on the left as one ruled
  list, the three steps to a registered server on the right, with the config
  and the requirements under them. Distribution and quickstart are one path.
*/
export function Install() {
  return (
    <section id="install" className="scroll-mt-24 band-panel rhythm-tall" aria-labelledby="install-title">
      <span id="distribution" className="sr-only" />
      <Container>
        <SectionHeading
          id="install-title"
          eyebrow="Quickstart"
          title="From clone to a registered server"
          sub="Node, a shell and an MCP host are enough; keys, Docker and a browser are optional."
        />

        <div className="col-span-12 mt-12 grid gap-x-12 gap-y-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-5">
            <h3 className="t-body font-semibold text-fg">{DISTRIBUTION.title}</h3>
            <p className="mt-1 t-body-sm text-muted">An npm tarball, a container image and a composite action, each proved in CI.</p>
            <ul className="mt-4 grid">
              {DISTRIBUTION.tracks.map((t) => (
                <li key={t.name} className="border-t border-line py-3.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="t-body-sm font-semibold text-fg">{t.name}</p>
                    <span className="t-mono text-faint">CI</span>
                  </div>
                  <div className="relative mt-1.5 min-w-0">
                    <pre
                      tabIndex={0}
                      aria-label={`${t.name} command`}
                      className="scrollbar-thin overflow-x-auto rounded-[10px] bg-page px-3 py-2 pr-20 t-mono whitespace-pre-wrap break-words text-amber ring-1 ring-inset ring-line"
                    >
                      {t.command}
                    </pre>
                    <CopyButton text={t.command} label="Copy" className="absolute top-1.5 right-1.5" />
                  </div>
                  <p className="mt-2 t-body-sm leading-[1.4] text-muted">{t.points[0]}</p>
                </li>
              ))}
            </ul>
            <p className="mt-3 t-body-sm leading-[1.4] text-faint">{DISTRIBUTION.note}</p>
            <p className="mt-2 t-mono text-faint">
              source ·{' '}
              <a href={DISTRIBUTION.source.href} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-brand-text">
                {DISTRIBUTION.source.label}
              </a>
            </p>
          </div>

          <div className="min-w-0 lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">Three steps, in order</h3>
            <ol className="mt-4 grid">
              {INSTALL.steps.map((s, i) => (
                <li key={s.title} className="grid gap-x-6 gap-y-2 border-t border-line py-4 md:grid-cols-2">
                  <div>
                    <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-faint">step {String(i + 1).padStart(2, '0')}</p>
                    <p className="mt-1.5 t-body font-semibold text-fg">{s.title}</p>
                    <p className="mt-1 t-body-sm leading-[1.45] text-muted">{s.body}</p>
                  </div>
                  <div className="relative min-w-0">
                    <pre className="scrollbar-thin overflow-x-auto rounded-[10px] bg-page px-3 pt-9 pb-3 t-mono leading-[1.7] whitespace-pre-wrap break-words text-muted ring-1 ring-inset ring-line">
                      {s.code.map((line) => (
                        <div key={line}>
                          <span aria-hidden className="select-none text-brand/70">$ </span>
                          {line}
                        </div>
                      ))}
                    </pre>
                    <CopyButton text={s.code.join('\n')} label={`Copy step ${i + 1}`} className="absolute top-1.5 right-1.5" />
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-6 grid gap-6 sm:grid-cols-2">
              <div className="relative min-w-0">
                <p className="t-body-sm font-semibold text-fg">{INSTALL.config.title}</p>
                <pre className="scrollbar-thin mt-2 overflow-x-auto rounded-[10px] bg-page px-3 pt-9 pb-3 t-mono leading-[1.7] whitespace-pre-wrap break-words text-muted ring-1 ring-inset ring-line">
                  {INSTALL.config.json.map((line) => (
                    <div key={line}>{line}</div>
                  ))}
                </pre>
                <CopyButton text={INSTALL.config.json.join('\n')} label="Copy JSON" className="absolute top-9 right-1.5" />
              </div>
              <div>
                <p className="t-body-sm font-semibold text-fg">What you need</p>
                <dl className="mt-2 grid">
                  {INSTALL.requirements.map((r) => (
                    <div key={r.app} className="border-t border-line py-2">
                      <dt className="t-mono text-brand-text">{r.app}</dt>
                      <dd className="mt-0.5 t-body-sm leading-[1.4] text-muted">{r.needs}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 t-body-sm leading-[1.4] text-faint">
                  Every argument is in the{' '}
                  <a href={TOOL_REF} target="_blank" rel="noreferrer" className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
                    tool reference
                  </a>
                  .
                </p>
              </div>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
