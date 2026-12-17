import { Container } from '../components/Container'
import { CopyButton } from '../components/CopyButton'
import { SectionHeading } from '../components/SectionHeading'
import { REPO } from '../content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { START_HOSTS } from '../start-data'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/*
  Layout: split. Three short steps lead to the copyable host configs from
  console/docs/hosts/*.md. Every block scrolls inside its frame with
  overflow-x: auto, is reachable by keyboard, and names its region.
*/
export function Start() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="start" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const s = lazy.start

  return (
    <section id="start" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="start-title">
      <Container>
        <SectionHeading id="start-title" eyebrow={s.heading.eyebrow} title={s.heading.title} sub={s.heading.sub} />

        <div className="col-span-12 mt-10 border-t border-line pt-8" data-start-steps>
          <h3 className="t-body font-semibold text-fg">{s.stepsTitle}</h3>
          <ol className="mt-4 grid min-w-0 gap-4 md:grid-cols-3">
            {s.steps.map((step, i) => (
              <li key={step.title} className="min-w-0 rounded-card border border-line bg-panel p-5" data-start-step>
                <p className="t-mono text-[12px] leading-[1.4] tracking-[0.14em] uppercase text-brand-text">
                  {String(i + 1).padStart(2, '0')}
                </p>
                <h4 className="mt-2 break-words t-body font-semibold leading-[1.35] text-fg">{step.title}</h4>
                <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>

        <div className="col-span-12 mt-10 border-t border-line pt-8" data-start-hosts>
          <h3 className="t-body font-semibold text-fg">{s.hostsTitle}</h3>
          <p className="mt-1.5 max-w-[80ch] t-body-sm leading-[1.45] text-muted">{s.hostsNote}</p>
          <div className="mt-5 grid min-w-0 gap-4 lg:grid-cols-3">
            {START_HOSTS.map((host) => (
              <article key={host.id} className="min-w-0 rounded-card border border-line-strong bg-panel p-4" data-start-host={host.id}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h4 className="break-words t-body font-semibold text-fg">{host.label}</h4>
                  <div className="flex min-w-0 flex-wrap gap-x-2 gap-y-1">
                    {[...new Set(host.blocks.map((block) => block.doc))].map((doc) => (
                      <a key={doc} href={`${REPO}/blob/main/console/docs/hosts/${doc}`} target="_blank" rel="noreferrer" className={`${LINK} break-all t-mono text-[12px]`}>
                        console/docs/hosts/{doc}
                      </a>
                    ))}
                  </div>
                </div>
                <div className="mt-3 grid min-w-0 gap-4">
                  {host.blocks.map((block) => (
                    <div key={block.id} className="min-w-0" data-start-block={block.id}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="break-all t-mono text-[12px] leading-[1.45] text-faint">{block.file}</p>
                        <CopyButton text={block.code} ariaLabel={s.copyAria(host.label, block.file)} />
                      </div>
                      <pre
                        tabIndex={0}
                        role="region"
                        aria-label={s.blockAria(host.label, block.file)}
                        className="scrollbar-thin mt-2 overflow-x-auto rounded-[10px] bg-page px-3 py-3 t-mono text-[13px] leading-[1.7] whitespace-pre-wrap break-words text-soft ring-1 ring-inset ring-line"
                      >
                        {block.code}
                      </pre>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
          <p className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[12px] leading-[1.5] text-faint">
            <span>{t.ui.source}</span>
            <span aria-hidden>·</span>
            <a href={`${REPO}/blob/main/console/docs/hosts/README.md`} target="_blank" rel="noreferrer" className={`${LINK} break-all`}>
              console/docs/hosts/README.md
            </a>
            <span aria-hidden>·</span>
            <span>{s.readmeLabel}</span>
          </p>
        </div>
      </Container>
    </section>
  )
}
