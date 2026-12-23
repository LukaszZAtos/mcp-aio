import { Container } from '../components/Container'
import { CopyButton } from '../components/CopyButton'
import { InstallChooser } from '../components/InstallChooser'
import { SectionHeading } from '../components/SectionHeading'
import { DISTRIBUTION_COMMANDS, INSTALL_CONFIG_JSON, INSTALL_STEPS_CODE, TOOL_REF } from '../content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'

/*
  Layout: split. The three ways to get the package on the left as one ruled
  list, the three steps to a registered server on the right, with the config
  and the requirements under them. Distribution and quickstart are one path.
*/
export function Install() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="install" className="scroll-mt-24 band-panel rhythm-tall" aria-busy="true" />
  const inst = lazy.install
  return (
    <section id="install" className="scroll-mt-24 band-panel rhythm-tall" aria-labelledby="install-title">
      <span id="distribution" className="sr-only" />
      <Container>
        <SectionHeading id="install-title" eyebrow={inst.heading.eyebrow} title={inst.heading.title} sub={inst.heading.sub} />

        <InstallChooser />

        <div className="col-span-12 mt-12 grid gap-x-12 gap-y-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-5">
            <h3 className="t-body font-semibold text-fg">{inst.distributionTitle}</h3>
            <p className="mt-1 t-body-sm text-muted">{inst.distributionIntro}</p>
            <ul className="mt-4 grid min-w-0">
              {inst.tracks.map((track) => {
                const command = DISTRIBUTION_COMMANDS[track.id as keyof typeof DISTRIBUTION_COMMANDS]
                return (
                  <li key={track.id} className="min-w-0 border-t border-line py-3.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="t-body-sm font-semibold text-fg">{track.name}</p>
                      <span className="t-mono text-faint">CI</span>
                    </div>
                    <div className="relative mt-1.5 min-w-0">
                      <pre
                        tabIndex={0}
                        role="region"
                        aria-label={inst.commandAria(track.name)}
                        className="scrollbar-thin overflow-x-auto rounded-[10px] bg-page px-3 py-2 pr-20 t-mono whitespace-pre-wrap break-words text-amber ring-1 ring-inset ring-line"
                      >
                        {command}
                      </pre>
                      <CopyButton text={command} label={t.ui.copy} className="absolute top-1.5 right-1.5" />
                    </div>
                    <p className="mt-2 t-body-sm leading-[1.4] text-muted">{track.points[0]}</p>
                  </li>
                )
              })}
            </ul>
            <p className="mt-3 t-body-sm leading-[1.4] text-faint">{inst.distributionNote}</p>
            <p className="mt-2 t-mono text-faint">
              {t.ui.source} ·{' '}
              <a href={inst.source.href} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-brand-text">
                {inst.source.label}
              </a>
            </p>
          </div>

          <div className="min-w-0 lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">{inst.stepsHeading}</h3>
            <ol className="mt-4 grid min-w-0">
              {inst.steps.map((step, i) => {
                const code = INSTALL_STEPS_CODE[i] ?? []
                return (
                  <li key={step.title} className="grid min-w-0 gap-x-6 gap-y-2 border-t border-line py-4 md:grid-cols-2">
                    <div>
                      <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-faint">{inst.stepLabel(i + 1)}</p>
                      <p className="mt-1.5 t-body font-semibold text-fg">{step.title}</p>
                      <p className="mt-1 t-body-sm leading-[1.45] text-muted">{step.body}</p>
                    </div>
                    <div className="relative min-w-0">
                      <pre className="scrollbar-thin overflow-x-auto rounded-[10px] bg-page px-3 pt-9 pb-3 t-mono leading-[1.7] whitespace-pre-wrap break-words text-muted ring-1 ring-inset ring-line">
                        {code.map((line) => (
                          <div key={line}>
                            <span aria-hidden className="select-none text-brand/70">$ </span>
                            {line}
                          </div>
                        ))}
                      </pre>
                      <CopyButton text={code.join('\n')} label={inst.copyStep(i + 1)} className="absolute top-1.5 right-1.5" />
                    </div>
                  </li>
                )
              })}
            </ol>
          </div>
        </div>

        <div className="col-span-12 mt-10 grid gap-6 border-t border-line pt-8 sm:grid-cols-2">
          <div className="relative min-w-0">
            <p className="t-body-sm font-semibold text-fg">{inst.config.title}</p>
            <pre className="scrollbar-thin mt-2 overflow-x-auto rounded-[10px] bg-page px-3 pt-9 pb-3 t-mono leading-[1.7] whitespace-pre-wrap break-words text-muted ring-1 ring-inset ring-line">
              {INSTALL_CONFIG_JSON.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </pre>
            <CopyButton text={INSTALL_CONFIG_JSON.join('\n')} label={inst.copyJson} className="absolute top-9 right-1.5" />
          </div>
          <div>
            <p className="t-body-sm font-semibold text-fg">{inst.requirementsHeading}</p>
            <dl className="mt-2 grid">
              {inst.requirements.map((r) => (
                <div key={r.app} className="border-t border-line py-2">
                  <dt className="t-mono text-brand-text">{r.app}</dt>
                  <dd className="mt-0.5 t-body-sm leading-[1.4] text-muted">{r.needs}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 t-body-sm leading-[1.4] text-faint">
              {inst.reference.prefix}{' '}
              <a href={TOOL_REF} target="_blank" rel="noreferrer" className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
                {inst.reference.linkLabel}
              </a>
              {inst.reference.suffix}
            </p>
          </div>
        </div>
      </Container>
    </section>
  )
}
