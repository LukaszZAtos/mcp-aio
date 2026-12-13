import { Container } from '../components/Container'
import { CopyButton } from '../components/CopyButton'
import { SectionHeading } from '../components/SectionHeading'
import { Shot } from '../components/Shot'
import { CONSOLE, CONSOLE_SHOTS, DOCS } from '../content'

/*
  Layout: gallery. Two real captures side by side, the command that starts the
  console above them, and the thirteen views as one dense index. Captions stay
  under each figure.
*/
export function Console() {
  const shots = CONSOLE_SHOTS.slice(1)
  return (
    <section id="console" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="console-title">
      <Container>
        <SectionHeading
          id="console-title"
          eyebrow="The console"
          title="The best local view of a working agent"
          sub="One command on loopback, thirteen views and a token printed exactly once."
        />

        <div className="col-span-12 mt-10 grid gap-x-6 gap-y-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-5">
            <div className="relative rounded-card bg-page px-4 py-4 ring-1 ring-inset ring-line-strong">
              <div className="flex items-center gap-2">
                <span aria-hidden className="size-2 rounded-full bg-raised" />
                <span aria-hidden className="size-2 rounded-full bg-raised" />
                <span aria-hidden className="size-2 rounded-full bg-brand" />
                <p className="ml-2 t-mono text-faint">operator console</p>
                <span className="ml-auto t-mono text-brand-text">loopback</span>
              </div>
              <pre tabIndex={0} aria-label="The console command and its token line" className="scrollbar-thin mt-3 overflow-x-auto pr-24 t-mono leading-[1.7] text-muted">
                <div className="text-fg">$ {CONSOLE.command}</div>
                <div className="text-faint">admin token · printed once · stored hashed</div>
                <div className="text-faint">http://127.0.0.1:4319</div>
              </pre>
              <CopyButton text={CONSOLE.command} label="Copy command" className="absolute top-3 right-3" />
            </div>

            <p className="mt-4 font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-faint">the thirteen views</p>
            <ul className="mt-2 grid grid-cols-2 gap-x-4">
              {CONSOLE.tabs.map((t) => (
                <li key={t.name} className="border-t border-line py-1 t-body-sm leading-[1.35] text-muted" title={t.body}>
                  {t.name}
                </li>
              ))}
            </ul>

            <p className="mt-4 t-body-sm text-muted">
              <a href={DOCS} target="_blank" rel="noreferrer" className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
                Console documentation
              </a>{' '}
              covers every view, scope and token rule.
            </p>
            <p className="mt-2 t-mono leading-[1.4] break-words text-faint">{CONSOLE.scopes.join(' · ')}</p>
          </div>

          <div className="grid min-w-0 gap-6 sm:grid-cols-2 lg:col-span-7">
            {shots.map((shot) => (
              <Shot
                key={shot.file}
                file={shot.file}
                alt={shot.alt}
                caption={shot.caption}
                w={shot.w}
                h={shot.h}
                widths={[640, 1280]}
                sizes="(min-width: 1024px) 300px, (min-width: 640px) 45vw, calc(100vw - 48px)"
              />
            ))}
          </div>
        </div>
      </Container>
    </section>
  )
}
