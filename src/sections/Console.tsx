import { Container } from '../components/Container'
import { ConsoleGallery } from '../components/ConsoleGallery'
import { CopyButton } from '../components/CopyButton'
import { RichText } from '../components/RichText'
import { SectionHeading } from '../components/SectionHeading'
import { CONSOLE } from '../content'
import { useLazyCopy } from '../i18n/useLazyCopy'

/*
  Layout: the interactive gallery first, then the command that starts the
  console and 13 highlighted routes of 53. Every capture in the
  gallery comes from the local console through scripts/capture-console-gallery.mjs.
*/
export function Console() {
  const lazy = useLazyCopy()
  if (!lazy) return <section id="console" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const c = lazy.console
  return (
    <section id="console" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="console-title">
      <Container>
        <SectionHeading id="console-title" eyebrow={c.heading.eyebrow} title={c.heading.title} sub={c.heading.sub} />

        <div className="col-span-12 mt-10 min-w-0">
          <ConsoleGallery copy={c.gallery} />
        </div>

        <div className="col-span-12 mt-12 grid gap-x-6 gap-y-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-5">
            <div className="relative rounded-card bg-page px-4 py-4 ring-1 ring-inset ring-line-strong">
              <div className="flex items-center gap-2">
                <span aria-hidden className="size-2 rounded-full bg-raised" />
                <span aria-hidden className="size-2 rounded-full bg-raised" />
                <span aria-hidden className="size-2 rounded-full bg-brand" />
                <p className="ml-2 t-mono text-faint">{c.operatorLabel}</p>
                <span className="ml-auto t-mono text-brand-text">{c.loopback}</span>
              </div>
              <pre tabIndex={0} role="region" aria-label={c.preAria} className="scrollbar-thin mt-3 overflow-x-auto pr-24 t-mono leading-[1.7] text-muted">
                <div className="text-fg">$ {CONSOLE.command}</div>
                <div className="text-faint">{c.adminTokenLine}</div>
                <div className="text-faint">http://127.0.0.1:4319</div>
              </pre>
              <CopyButton text={CONSOLE.command} label={c.copyCommand} className="absolute top-3 right-3" />
            </div>

            <p className="mt-4 t-body-sm text-muted">
              <a href={c.docsLink.href} target="_blank" rel="noreferrer" className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
                {c.docsLink.label}
              </a>{' '}
              {c.docsLink.suffix}
            </p>
            <p className="mt-2 t-mono leading-[1.4] break-words text-faint">{CONSOLE.scopes.join(' · ')}</p>
            <p className="mt-3 max-w-[80ch] t-body-sm leading-[1.5] text-muted">
              <RichText text={c.sdk.body} codeClassName="t-mono text-fg" />{' '}
              <a href={c.sdk.source.href} target="_blank" rel="noreferrer" className="t-mono text-[12px] text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
                {c.sdk.source.label}
              </a>
            </p>
          </div>

          <div className="min-w-0 lg:col-span-7">
            <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-faint">{c.viewsLabel}</p>
            <ul className="mt-2 grid grid-cols-1 gap-x-4 sm:grid-cols-2">
              {c.tabs.map((tab) => (
                <li key={tab.name} className="border-t border-line py-1 t-body-sm leading-[1.35] text-muted" title={tab.body}>
                  {tab.name}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Container>
    </section>
  )
}
