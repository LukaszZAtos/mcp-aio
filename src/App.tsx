import { lazy, Suspense, useEffect } from 'react'
import type { ReactNode } from 'react'

import { useI18n } from './i18n'
import { canonicalUrl, isHomePath } from './i18n/meta'
import { match, scrollToHash, useLocation } from './lib/router'
import { Home } from './pages/Home'
import { DeferredFooter } from './components/DeferredFooter'
import { Nav } from './sections/Nav'

/* The site is one product page: `/`, `/<lang>/` plus the 404. Section links use
   hashes. The 404 page is not part of the home page, so it loads only when needed. */
const LazyNotFound = lazy(() => import('./pages/NotFound').then((m) => ({ default: m.NotFound })))
const routes: { path: string; render: () => ReactNode }[] = [{ path: '/', render: () => <Home /> }]

export function App() {
  const { path, hash } = useLocation()
  const { t, lang } = useI18n()
  const hit = isHomePath(path) ? routes.find((r) => match(r.path, '/')) : undefined
  const title = hit ? t.meta.title : `${t.meta.notFoundTitle} | ${t.brand.name}`

  useEffect(() => {
    document.title = title
  }, [title])

  /*
    The canonical link and og:url follow the route and the active language:
    English stays at `/`, other variants carry their own `?lang=` address. A
    404 that claims to be `/` is a lie to a crawler, and Lighthouse says so.
  */
  useEffect(() => {
    const url = canonicalUrl(lang, isHomePath(path) ? '/' : path)
    for (const [selector, attr, value] of [
      ['link[rel="canonical"]', 'href', url],
      ['meta[property="og:url"]', 'content', url],
    ] as const) {
      const el = document.querySelector(selector)
      if (el) el.setAttribute(attr, value)
    }
  }, [path, lang])

  useEffect(() => {
    const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null
    scrollToHash(hash, !!target)
  }, [path, hash])

  return (
    <>
      <a href="#main" className="sr-only z-50 rounded-lg bg-brand px-4 py-2 text-on-brand focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        {t.ui.skipToContent}
      </a>
      <Nav />
      <main id="main" tabIndex={-1} className="min-h-[60vh] focus:outline-none">
        {hit ? hit.render() : (
          <Suspense fallback={null}>
            <LazyNotFound />
          </Suspense>
        )}
      </main>
      <DeferredFooter />
    </>
  )
}
