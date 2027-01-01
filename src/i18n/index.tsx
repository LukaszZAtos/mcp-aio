import { createContext, useContext, useRef, useState, type ReactNode } from 'react'

import { HERO_AVIF_WIDTHS, HERO_BASE } from '../shell-content'
import { shellEn, type ShellCopy } from './shell/en'
import { canonicalUrl, isHomePath, jsonLdText, langFromPath, languageUrl, type StructuredDataId } from './meta'

export type Lang = 'en' | 'de' | 'es' | 'fr' | 'uk' | 'pl'

type State = { lang: Lang; t: ShellCopy }
type ContextValue = State & { setLang: (lang: Lang) => void }

const STORAGE_KEY = 'site.lang'
const I18nContext = createContext<ContextValue | null>(null)

const isLang = (value: string | null): value is Lang =>
  value === 'en' || value === 'de' || value === 'es' || value === 'fr' || value === 'uk' || value === 'pl'

/*
  Query wins, then the path (`/pl/` or `/` for English), then a saved choice,
  then the browser language on routes outside the language home pages. `/` is
  always the English page, even when the browser or a saved choice prefers
  another language, so each of the six addresses has one stable language.
*/
export function detectLang(): Lang {
  const query = new URLSearchParams(window.location.search).get('lang')?.toLowerCase() ?? null
  if (isLang(query)) return query
  const pathname = window.location.pathname
  if (pathname === '/' || pathname === '') return 'en'
  const fromPath = langFromPath(pathname)
  if (fromPath) return fromPath

  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (isLang(saved)) return saved
  } catch {
    /* Storage can be blocked; detection still works. */
  }

  const nav = navigator.languages?.length ? navigator.languages : [navigator.language]
  for (const language of nav) {
    const tag = language.toLowerCase()
    if (tag.startsWith('de')) return 'de'
    if (tag.startsWith('es')) return 'es'
    if (tag.startsWith('fr')) return 'fr'
    if (tag.startsWith('uk')) return 'uk'
    if (tag.startsWith('pl')) return 'pl'
    if (tag.startsWith('en')) return 'en'
  }
  return 'en'
}

/* Formats a number for the active language. Spanish always groups thousands. */
export function formatNumber(value: number, lang: Lang, digits = 0): string {
  if (lang === 'es') {
    const fixed = Math.abs(value).toFixed(digits)
    const [whole, fraction] = fixed.split('.')
    const grouped = (whole ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
    const body = fraction ? `${grouped},${fraction}` : grouped
    return value < 0 ? `-${body}` : body
  }
  const locale = `${lang}-${lang === 'uk' ? 'UA' : lang.toUpperCase()}`
  return value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: true })
}

async function load(lang: Lang): Promise<ShellCopy> {
  if (lang === 'de') return (await import('./shell/de')).shellDe
  if (lang === 'es') return (await import('./shell/es')).shellEs
  if (lang === 'fr') return (await import('./shell/fr')).shellFr
  if (lang === 'uk') return (await import('./shell/uk')).shellUk
  if (lang === 'pl') return (await import('./shell/pl')).shellPl
  return shellEn
}

function save(lang: Lang) {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang)
  } catch {
    /* A blocked storage must not stop the switch. */
  }
}

function syncUrl(lang: Lang) {
  const next = languageUrl(window.location.href, lang)
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
  if (next !== current) window.history.replaceState(window.history.state, '', next)
}

function setAttr(selector: string, attr: string, value: string) {
  document.querySelector(selector)?.setAttribute(attr, value)
}

function setJsonLd(id: StructuredDataId, value: unknown) {
  let el = document.getElementById(id) as HTMLScriptElement | null
  if (!el) {
    el = document.createElement('script')
    el.type = 'application/ld+json'
    el.id = id
    document.head.appendChild(el)
  }
  el.textContent = jsonLdText(value)
}

export function applyMeta(lang: Lang, t: ShellCopy) {
  document.documentElement.lang = lang
  document.title = t.meta.title
  setAttr(
    '#hero-preload',
    'imagesrcset',
    HERO_AVIF_WIDTHS.map((width) => `/images/resp/${HERO_BASE}${lang}-${width}.avif ${width}w`).join(', '),
  )
  setAttr('meta[name="description"]', 'content', t.meta.description)
  setAttr('meta[property="og:locale"]', 'content', t.meta.locale)
  setAttr('meta[property="og:title"]', 'content', t.meta.title)
  setAttr('meta[property="og:description"]', 'content', t.meta.description)
  setAttr('meta[property="og:image:alt"]', 'content', t.meta.imageAlt)
  setAttr('meta[name="twitter:title"]', 'content', t.meta.title)
  setAttr('meta[name="twitter:description"]', 'content', t.meta.description)
  setAttr('meta[name="twitter:image:alt"]', 'content', t.meta.imageAlt)
  const canonical = canonicalUrl(lang, isHomePath(window.location.pathname) ? '/' : window.location.pathname || '/')
  setAttr('link[rel="canonical"]', 'href', canonical)
  setAttr('meta[property="og:url"]', 'content', canonical)
}

/* Resolve the first language before React renders, so no translation flashes English. */
export async function bootstrap(): Promise<State> {
  const detected = detectLang()
  let lang = detected
  let t: ShellCopy = shellEn
  if (detected !== 'en') {
    try {
      t = await load(detected)
    } catch {
      lang = 'en'
    }
  }
  applyMeta(lang, t)
  return { lang, t }
}

export function I18nProvider({ initial, children }: { initial: State; children: ReactNode }) {
  const [state, setState] = useState(initial)
  const latest = useRef(initial.lang)

  const setLang = (lang: Lang) => {
    if (lang === latest.current) return
    latest.current = lang
    void load(lang)
      .then((t) => {
        if (latest.current !== lang) return
        save(lang)
        syncUrl(lang)
        applyMeta(lang, t)
        setState({ lang, t })
        void import('./seo').then(({ structuredDataEntries }) => {
          if (latest.current !== lang) return
          for (const entry of structuredDataEntries(lang, t, isHomePath(window.location.pathname) ? '/' : window.location.pathname || '/')) {
            setJsonLd(entry.id, entry.data)
          }
        }).catch(() => {})
      })
      .catch(() => {
        latest.current = state.lang
      })
  }

  return <I18nContext.Provider value={{ ...state, setLang }}>{children}</I18nContext.Provider>
}

export function useI18n(): ContextValue {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n must be used inside I18nProvider')
  return value
}
