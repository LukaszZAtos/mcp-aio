import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'

import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { Search } from '../components/icons-extra'
import { useLazyCopy } from '../i18n/useLazyCopy'

/*
  Layout: table. This shell is tiny and static; the tool snapshot, every group
  description and the results UI live in CatalogSearchPanel, a separate chunk
  requested only after the reader clicks the button or opens a ?tool= link.
*/
const LazyPanel = lazy(() => import('./CatalogSearchPanel'))

function hasToolParam() {
  return (new URLSearchParams(window.location.search).get('tool') ?? '').trim() !== ''
}

export function CatalogSearch() {
  const lazy = useLazyCopy()
  const [open, setOpen] = useState(hasToolParam)
  const openButton = useRef<HTMLButtonElement>(null)

  const closePanel = useCallback(() => {
    const url = new URL(window.location.href)
    url.searchParams.delete('tool')
    const next = `${url.pathname}${url.search}${url.hash}`
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (next !== current) window.history.replaceState(window.history.state, '', next)
    setOpen(false)
    window.requestAnimationFrame(() => openButton.current?.focus())
  }, [])

  useEffect(() => {
    const onPop = () => {
      if (hasToolParam()) setOpen(true)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  if (!lazy) return <section id="catalog-search" className="scroll-mt-24 band-page rhythm-mid" aria-busy="true" />
  const c = lazy.catalogSearch

  return (
    <section id="catalog-search" className="scroll-mt-24 band-page rhythm-mid" aria-labelledby="catalog-search-title">
      <Container>
        <SectionHeading id="catalog-search-title" eyebrow={c.eyebrow} title={c.title} sub={c.sub} />

        {!open ? (
          <div className="col-span-12 mt-8">
            <button
              ref={openButton}
              type="button"
              onClick={() => setOpen(true)}
              aria-expanded={false}
              aria-controls="catalog-search-panel"
              className="group flex w-full max-w-[640px] items-center gap-3 rounded-control border border-line-strong bg-raised px-4 py-3 text-left transition-colors hover:border-brand/50 focus:border-brand/50 focus:ring-2 focus:ring-brand/20 focus:outline-none"
            >
              <Search aria-hidden className="size-4 shrink-0 text-faint transition-colors group-hover:text-brand-text" />
              <span className="min-w-0 flex-1 t-body-sm text-fg">{c.open}</span>
              <span className="shrink-0 t-mono text-faint" aria-hidden>
                +
              </span>
            </button>
            <p className="mt-2 max-w-[60ch] t-mono text-faint">{c.openHint}</p>
          </div>
        ) : (
          <div id="catalog-search-panel" className="col-span-12 mt-8">
            <Suspense
              fallback={
                <p role="status" className="t-mono text-faint">
                  {c.loading}
                </p>
              }
            >
              <LazyPanel onClose={closePanel} />
            </Suspense>
          </div>
        )}
      </Container>
    </section>
  )
}
