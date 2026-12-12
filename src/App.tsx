import { useEffect } from 'react'
import type { ReactNode } from 'react'

import { BRAND } from './content'
import { match, scrollToHash, useLocation } from './lib/router'
import { Home } from './pages/Home'
import { NotFound } from './pages/NotFound'
import { Footer } from './sections/Footer'
import { Nav } from './sections/Nav'

/* The site is one product page: `/` plus the 404. Section links use hashes. */
const routes: { path: string; title: string; render: () => ReactNode }[] = [
  { path: '/', title: '', render: () => <Home /> },
]

export function App() {
  const { path, hash } = useLocation()
  const hit = routes.find((r) => match(r.path, path))
  const title = hit ? hit.title : 'Page not found'

  useEffect(() => {
    document.title = title ? `${title} | ${BRAND.name}` : `${BRAND.name}: ${BRAND.tagline}`
  }, [title])

  useEffect(() => {
    const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null
    scrollToHash(hash, !!target)
  }, [path, hash])

  return (
    <>
      <a href="#main" className="sr-only z-50 rounded-lg bg-brand px-4 py-2 text-on-brand focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <Nav />
      <main id="main" tabIndex={-1} className="min-h-[60vh] focus:outline-none">
        {hit ? hit.render() : <NotFound />}
      </main>
      <Footer />
    </>
  )
}
