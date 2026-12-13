import { Logo } from '../components/Logo'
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
    <footer className="bg-[#040809]">
      <div aria-hidden className="h-px bg-[linear-gradient(90deg,transparent,rgb(255_159_46/0.35),transparent)]" />
      <div className="mx-auto grid max-w-[1200px] gap-12 px-4 py-16 sm:px-6 md:grid-cols-[1.2fr_2fr] lg:px-8">
        <div className="max-w-sm">
          <Logo />
          <p className="mt-4 text-[15px] leading-relaxed text-muted">{FOOTER.blurb}</p>
          <a href={REPO} target="_blank" rel="noreferrer" className="mt-5 inline-flex items-center gap-2 rounded-[10px] bg-[#02080a] px-3 py-2 font-mono text-[12.5px] text-[#a9bab6] ring-1 ring-inset ring-white/10 hover:text-white">
            LukaszZAtos/mcp-aio
          </a>
        </div>
        <div className="grid grid-cols-2 gap-8 lg:grid-cols-4">
          {COLUMNS.map((col) => (
            <div key={col.title}>
              <h2 className="text-[14px] font-medium text-fg">{col.title}</h2>
              <ul className="mt-3 grid gap-1">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link href={l.href} className="inline-flex min-h-10 items-center rounded-md text-[15px] text-muted transition-colors hover:text-white sm:min-h-8">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t border-white/6 px-4 py-6 text-[13.5px] text-faint sm:px-6 lg:px-8">
        <p>{FOOTER.legal}</p>
        {/* Both numbers, so a reader sees when the page is behind the product. */}
        <p className="font-mono text-[12.5px] text-[#8a9a97]">
          this page describes version {FACTS.version} · product: {PRODUCT.version}
        </p>
      </div>
    </footer>
  )
}
