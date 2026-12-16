import { useEffect, useState } from 'react'

import { useI18n } from './index'
import type { LazyCopy } from './copy/lazy-en'

const loaders: Record<string, () => Promise<LazyCopy>> = {
  en: () => import('./copy/lazy-en').then((m) => m.lazyEn),
  de: () => import('./copy/lazy-de').then((m) => m.lazyDe),
  es: () => import('./copy/lazy-es').then((m) => m.lazyEs),
  fr: () => import('./copy/lazy-fr').then((m) => m.lazyFr),
  uk: () => import('./copy/lazy-uk').then((m) => m.lazyUk),
}

const cache = new Map<string, Promise<LazyCopy>>()

export function loadLazyCopy(lang: string) {
  let pending = cache.get(lang)
  if (!pending) {
    pending = (loaders[lang] ?? loaders.en!)()
    cache.set(lang, pending)
  }
  return pending
}

/*
  Below-the-fold sections share one language chunk of copy. The first section
  to scroll into view requests it, and every later section reuses the promise.
*/
export function useLazyCopy() {
  const { lang } = useI18n()
  const [copy, setCopy] = useState<LazyCopy | null>(null)

  useEffect(() => {
    let alive = true
    setCopy(null)
    loadLazyCopy(lang).then((next) => {
      if (alive) setCopy(next)
    })
    return () => {
      alive = false
    }
  }, [lang])

  return copy
}
