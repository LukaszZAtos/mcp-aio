import { Logo } from '../components/Logo'
import { Container } from '../components/Container'
import { FOOTER, REPO } from '../content'
import { FACTS } from '../facts'
import { Link } from '../lib/router'
import { PRODUCT } from '../product'
import { WHATS_NEW_LINK } from '../whats-new'

/* The header and the footer both point at the release notes. */
const COLUMNS = FOOTER.columns.map((col) =>
  col.title === 'Product' ? { ...col, links: [...col.links, WHATS_NEW_LINK] } : col,
)

export function Footer() {
  return (
    <footer className="band-page border-t border-line">
      <Container className="gap-y-12 py-16">
        <div className="col-span-12 max-w-[42ch] md:col-span-4">
          <Logo />
          <p className="mt-4 t-body-sm text-muted">{FOOTER.blurb}</p>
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
          {COLUMNS.map((col) => (
            <div key={col.title}>
              <h3 className="t-body-sm font-semibold text-fg">{col.title}</h3>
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
        <div className="col-span-12 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t border-line pt-6 t-body-sm text-faint">
          <p>{FOOTER.legal}</p>
          {/* Both numbers, so a reader sees when the page is behind the product. */}
          <p className="t-mono text-muted">
            this page describes version {FACTS.version} · product: {PRODUCT.version}
          </p>
        </div>
      </Container>
    </footer>
  )
}
