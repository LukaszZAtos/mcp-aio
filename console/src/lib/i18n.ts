// One place for every word the console shows.
//
// The console ships five catalogs with the same key shape: `locales/pl.ts` is
// the source of truth (Polish is the default), `locales/en.ts`,
// `locales/de.ts`, `locales/es.ts`, `locales/uk.ts` and `locales/fr.ts` must cover every key. Components call `t()` with a catalog key
// and never join sentences by hand; a sentence with a value is one key with a
// `{name}` slot, so each language keeps its own word order.
//
// The language lives next to the theme: `console.lang` in this browser, applied
// to <html> before the first paint by `public/theme-boot.js`, and switched
// without a reload. `document.documentElement.lang` follows it, so screen
// readers and the browser spell checker get the right language too.
//
// `t()` reads the language when it runs, not when a module loads, so a render
// after the switch already returns the new words. The console re-renders the
// whole tree on a switch (App keys <main> by theme and language), so no view
// has to subscribe on its own.

import type { pl as PlCatalog } from './locales/pl'
import { plPartial as plCore } from './locales/pl.core'
import { plSectionLoaders } from './locales/pl.sections'
import { loadPlRest } from './locales/pl.rest-loader'

export type Lang = 'pl' | 'en' | 'de' | 'es' | 'uk' | 'fr'

export type CatalogKey = keyof typeof PlCatalog
export type Catalog = Record<CatalogKey, string>
type PartialCatalog = Partial<Record<CatalogKey, string>>

// The name of a language is a catalog string (`language.pl`), so the switch reads
// the same source as the rest of the interface, in every language.
export const LANGS: ReadonlyArray<{ id: Lang }> = [{ id: 'pl' }, { id: 'en' }, { id: 'de' }, { id: 'es' }, { id: 'uk' }, { id: 'fr' }]

export const DEFAULT_LANG: Lang = 'pl'

const STORAGE_KEY = 'console.lang'

// R391/R407: only the Polish core catalog is in the main entry chunk. The
// other five languages load on demand, and the keys used by each lazy view
// route load with that route in their own Polish chunk, so a route does not
// download words for screens that are not open.
const plCatalog: PartialCatalog = { ...plCore }
const loadedCatalogs = new Map<Lang, PartialCatalog>([['pl', plCatalog]])
const loadingCatalogs = new Map<Lang, Promise<void>>()
const catalogLoaders: Record<Exclude<Lang, 'pl'>, () => Promise<Catalog>> = {
  en: () => import('./locales/en').then((module) => module.en),
  de: () => import('./locales/de').then((module) => module.de),
  es: () => import('./locales/es').then((module) => module.es),
  uk: () => import('./locales/uk').then((module) => module.uk),
  fr: () => import('./locales/fr').then((module) => module.fr),
}

const loadedPlSections = new Set<string>()
const loadingPlSections = new Map<string, Promise<void>>()
let plFullLoaded = false
let plFullLoading: Promise<void> | null = null

function mergePl(part: PartialCatalog): void {
  Object.assign(plCatalog, part)
}

/** Load the Polish keys of one route. Other languages already hold every key. */
export async function loadSectionLang(section: string, lang: Lang = currentLang): Promise<void> {
  if (lang !== 'pl') return
  const loader = plSectionLoaders[section]
  if (!loader || plFullLoaded || loadedPlSections.has(section)) return
  let pending = loadingPlSections.get(section)
  if (!pending) {
    pending = loader()
      .then((part) => {
        mergePl(part)
        loadedPlSections.add(section)
      })
      .finally(() => {
        loadingPlSections.delete(section)
      })
    loadingPlSections.set(section, pending)
  }
  await pending
}

export function isSectionLangLoaded(section: string, lang: Lang = currentLang): boolean {
  if (lang !== 'pl') return true
  if (!plSectionLoaders[section] || plFullLoaded || loadedPlSections.has(section)) return true
  return false
}

async function loadFullPl(): Promise<void> {
  if (plFullLoaded) return
  if (!plFullLoading) {
    plFullLoading = (async () => {
      const loaders = [...new Set(Object.values(plSectionLoaders).filter((loader): loader is NonNullable<typeof loader> => Boolean(loader)))]
      const parts = await Promise.all([loadPlRest(), ...loaders.map((loader) => loader())])
      for (const part of parts) mergePl(part)
      plFullLoaded = true
      for (const section of Object.keys(plSectionLoaders)) loadedPlSections.add(section)
    })().finally(() => {
      plFullLoading = null
    })
  }
  await plFullLoading
}

function loadedCatalog(lang: Lang): Catalog {
  const catalog = loadedCatalogs.get(lang)
  if (!catalog) throw new Error(`Language catalog ${lang} is not loaded; await loadLang('${lang}') first`)
  return catalog as Catalog
}

export async function loadLang(lang: Lang): Promise<void> {
  if (lang === 'pl') {
    await loadFullPl()
    return
  }
  if (loadedCatalogs.has(lang)) return
  let pending = loadingCatalogs.get(lang)
  if (!pending) {
    pending = catalogLoaders[lang]()
      .then((catalog) => {
        loadedCatalogs.set(lang, catalog)
      })
      .finally(() => {
        loadingCatalogs.delete(lang)
      })
    loadingCatalogs.set(lang, pending)
  }
  await pending
}

/** Boot waits only for the words the first screen needs. */
export async function loadBootLang(lang: Lang): Promise<void> {
  if (lang === 'pl') return
  await loadLang(lang)
}

/** Language switch on a route: Polish loads the core plus that route's words. */
export async function loadLangForSection(lang: Lang, section: string): Promise<void> {
  if (lang === 'pl') {
    await loadSectionLang(section, 'pl')
    return
  }
  await loadLang(lang)
}

export const CATALOGS: Record<Lang, Catalog> = {
  get pl() {
    return loadedCatalog('pl')
  },
  get en() {
    return loadedCatalog('en')
  },
  get de() {
    return loadedCatalog('de')
  },
  get es() {
    return loadedCatalog('es')
  },
  get uk() {
    return loadedCatalog('uk')
  },
  get fr() {
    return loadedCatalog('fr')
  },
}

// The client boot in main.tsx loads `readLang()` before it renders App, then
// calls applyLang. Tests and scripts call loadLang before switching. Starting
// at Polish keeps module-level labels safe while App and theme modules load.
let currentLang: Lang = DEFAULT_LANG

function isLang(value: unknown): value is Lang {
  return value === 'pl' || value === 'en' || value === 'de' || value === 'es' || value === 'uk' || value === 'fr'
}

export function readLang(): Lang {
  // `?lang=de` pins the language for one load, so a screenshot script or a
  // shared link shows the language it asked for. The switch still saves later.
  try {
    const asked = new URLSearchParams(window.location.search).get('lang')
    if (isLang(asked)) return asked
  } catch {
    // No window (a unit test) means no query string either.
  }
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return isLang(saved) ? saved : DEFAULT_LANG
  } catch {
    return DEFAULT_LANG
  }
}

export function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(STORAGE_KEY, lang)
  } catch {
    // A private window can refuse storage; the session keeps the language anyway.
  }
}

export function getLang(): Lang {
  return currentLang
}

export function applyLang(lang: Lang): void {
  currentLang = lang
  const root = document.documentElement
  root.lang = lang
  root.dataset.lang = lang
}

/** App calls this while it renders, before any child asks for a word. */
export function setLang(lang: Lang): void {
  currentLang = lang
}

/** `pl-PL`, `en-GB`, `de-DE`, `es-ES` `uk-UA` or `fr-FR`, for `Intl`. */
export function localeId(lang: Lang = currentLang): string {
  if (lang === 'pl') return 'pl-PL'
  if (lang === 'de') return 'de-DE'
  if (lang === 'es') return 'es-ES'
  if (lang === 'uk') return 'uk-UA'
  if (lang === 'fr') return 'fr-FR'
  return 'en-GB'
}

// `unknown` on purpose: extracted calls pass numbers, ids and possibly null
// fields, and a narrow type would fail the typecheck on a real payload.
export type TParams = Record<string, unknown>

function interpolate(template: string, params?: TParams): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole,
  )
}

/**
 * The words for `key`. A missing key is an error: it throws in the selected
 * language instead of falling back to English or Polish, so a gap can never
 * hide behind another language.
 */
export function t(key: CatalogKey, params?: TParams): string {
  const catalog = loadedCatalog(currentLang)
  const text = catalog[key]
  // No silent fallback: a gap in any catalog is a bug, and an English or Polish
  // word under another language would hide it.
  if (text === undefined) throw new Error(`Missing translation for ${key} in ${currentLang}`)
  return interpolate(text, params)
}

/** The same lookup for a key typed as a plain string (data-driven labels). */
export function tr(key: string, params?: TParams): string {
  return t(key as CatalogKey, params)
}

/**
 * The name the views use. `t` and `tr` are common loop and row variables in this
 * code (`for (const t of tasks)`), so extracted calls import `__t` and can never
 * shadow a local name.
 */
export const __t = tr

/**
 * Plural by the rules of the language, not by `n === 1`. Polish needs `one`,
 * `few` and `many`; English and German need `one` and `other`. The caller passes
 * the base key; the catalogs hold `${base}.one`, `.few`, `.many` and `.other`.
 */
export function plural(base: string, count: number, params?: TParams): string {
  const category = new Intl.PluralRules(localeId()).select(count)
  // Polish has one/few/many/other; the build copies `.few`/`.many` from `.other`
  // for the other languages, so this lookup is safe in every catalog.
  const catalog = loadedCatalog(currentLang) as Record<string, string>
  const key = `${base}.${category}`
  const text = catalog[key] ?? catalog[`${base}.other`]
  if (text === undefined) throw new Error(`Missing plural translation for ${key} in ${currentLang}`)
  return interpolate(text, { ...params, count })
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(localeId(), options).format(value)
}

export function formatPercent(value: number, fractionDigits = 0): string {
  return new Intl.NumberFormat(localeId(), {
    style: 'percent',
    maximumFractionDigits: fractionDigits,
  }).format(value)
}

export function formatDate(
  value: string | number | Date,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' },
): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return typeof value === 'string' ? value : '—'
  return new Intl.DateTimeFormat(localeId(), options).format(date)
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return '—'
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  const formatter = new Intl.RelativeTimeFormat(localeId(), { numeric: 'auto' })
  const diffSec = Math.round((Date.now() - ms) / 1000)
  const abs = Math.abs(diffSec)
  if (abs < 60) return formatter.format(-diffSec, 'second')
  if (abs < 3600) return formatter.format(-Math.round(diffSec / 60), 'minute')
  if (abs < 86400) return formatter.format(-Math.round(diffSec / 3600), 'hour')
  return formatter.format(-Math.round(diffSec / 86400), 'day')
}

/** The name of a language, in the language the console is showing. */
export function langLabel(id: Lang): string {
  return t(`language.${id}` as CatalogKey)
}

/** Every key of both catalogs, for the audit and the suite. */
export function catalogKeys(): CatalogKey[] {
  return Object.keys(loadedCatalog('pl')) as CatalogKey[]
}
