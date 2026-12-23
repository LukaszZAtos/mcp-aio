import { Container } from '../components/Container'
import { LanguageSwitch } from '../components/LanguageSwitch'
import { Logo } from '../components/Logo'
import { REPO } from '../content'
import { FACTS } from '../facts'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { Link } from '../lib/router'
import { PRODUCT } from '../product'

/* The footer links follow the page: eighteen sections, four columns. */
export function Footer() {
  const lazy = useLazyCopy()
  if (!lazy) return <footer className="band-page border-t border-line" aria-busy="true" />
  const f = lazy.footer
  return (
    <footer className="band-page border-t border-line">
      <Container className="gap-y-12 py-16">
        <div className="col-span-12 max-w-[42ch] md:col-span-4">
          <Logo />
          <p className="mt-4 t-body-sm text-muted">{f.blurb}</p>
          <a
            href={REPO}
            target="_blank"
            rel="noreferrer"
            className="mt-6 inline-flex items-center gap-2 rounded-control bg-raised px-3 py-2 t-mono text-muted ring-1 ring-inset ring-line-strong hover:text-fg"
          >
            LukaszZAtos/mcp-aio
          </a>
        </div>
        <div className="col-span-12 grid grid-cols-2 gap-8 md:col-span-8 md:grid-cols-4">
          {f.columns.map((col) => (
            <div key={col.title}>
              <h2 className="t-body-sm font-semibold text-fg">{col.title}</h2>
              <ul className="mt-4 grid gap-1">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link href={l.href} className="inline-flex min-h-10 items-center rounded-md t-body-sm text-muted transition-colors hover:text-fg sm:min-h-8">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="col-span-12 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-line pt-6 t-body-sm text-faint">
          <p>{f.legal}</p>
          {/* Both numbers, so a reader sees when the page is behind the product. */}
          <div className="flex flex-wrap items-center gap-3">
            <p className="t-mono text-muted">{f.versionLine(FACTS.version, PRODUCT.version)}</p>
            <LanguageSwitch />
          </div>
        </div>
      </Container>
    </footer>
  )
}
