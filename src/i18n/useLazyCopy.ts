import { useEffect, useState } from 'react'

import { useI18n } from './index'
import type { LazyCopy } from './copy/lazy-en'
import { faqPageLd, jsonLdText } from './seo'

const loaders: Record<string, () => Promise<LazyCopy>> = {
  en: () => import('./copy/lazy-en').then((m) => m.lazyEn),
  de: () => import('./copy/lazy-de').then((m) => m.lazyDe),
  es: () => import('./copy/lazy-es').then((m) => m.lazyEs),
  fr: () => import('./copy/lazy-fr').then((m) => m.lazyFr),
  uk: () => import('./copy/lazy-uk').then((m) => m.lazyUk),
  pl: () => import('./copy/lazy-pl').then((m) => m.lazyPl),
}

const cache = new Map<string, Promise<LazyCopy>>()

/*
  Loads one language chunk of copy on demand. Below-the-fold sections share it
  through useLazyCopy; CatalogSearchPanel calls loadLazyCopy directly so its
  group descriptions come from the same shared request.
*/
export function loadLazyCopy(lang: string) {
  let pending = cache.get(lang)
  if (!pending) {
    pending = (loaders[lang] ?? loaders.en!)()
    cache.set(lang, pending)
  }
  return pending
}

/*
  The first section to scroll into view requests the chunk, and every later
  section reuses the promise.
*/
export function useLazyCopy() {
  const { lang } = useI18n()
  const [copy, setCopy] = useState<LazyCopy | null>(null)

  useEffect(() => {
    let alive = true
    setCopy(null)
    loadLazyCopy(lang).then((next) => {
      if (!alive) return
      if (document.documentElement.lang === lang) {
        let el = document.getElementById('jsonld-faq') as HTMLScriptElement | null
        if (!el) {
          el = document.createElement('script')
          el.type = 'application/ld+json'
          el.id = 'jsonld-faq'
          document.head.appendChild(el)
        }
        el.textContent = jsonLdText(faqPageLd(lang, { faq: next.faq }))
      }
      setCopy(next)
    })
    return () => {
      alive = false
    }
  }, [lang])

  return copy
}
