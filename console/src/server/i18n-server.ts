// Resolves the language of one server request and looks words up in the console
// catalogs. `metrics.ts` does the same for the product report: Polish stays the
// default, and an English request gets English.
//
// `?lang=en` wins over `Accept-Language`, so a caller can ask for a language
// without changing its headers. No value, or an unknown one, means Polish.

import { de } from '../lib/locales/de'
import { en } from '../lib/locales/en'
import { es } from '../lib/locales/es'
import { fr } from '../lib/locales/fr'
import { pl } from '../lib/locales/pl'
import { uk } from '../lib/locales/uk'

export type ServerLang = 'pl' | 'en' | 'de' | 'es' | 'uk' | 'fr'

const TABLES: Record<ServerLang, Record<string, string>> = {
  pl: pl as unknown as Record<string, string>,
  en: en as unknown as Record<string, string>,
  de: de as unknown as Record<string, string>,
  es: es as unknown as Record<string, string>,
  uk: uk as unknown as Record<string, string>,
  fr: fr as unknown as Record<string, string>,
}

/** `?lang=en`, then `Accept-Language`, then Polish. */
export function resolveServerLang(query?: unknown, header?: string | null): ServerLang {
  const asked = typeof query === 'string' ? query.trim().toLowerCase() : ''
  if (asked === 'en' || asked === 'pl' || asked === 'de' || asked === 'es' || asked === 'uk' || asked === 'fr') return asked
  const accepted = (header ?? '').trim().toLowerCase()
  if (accepted.startsWith('en')) return 'en'
  if (accepted.startsWith('de')) return 'de'
  if (accepted.startsWith('es')) return 'es'
  if (accepted.startsWith('uk')) return 'uk'
  if (accepted.startsWith('fr')) return 'fr'
  return 'pl'
}

/**
 * The words for `key` in `lang`. A key with no entry falls back to the Polish
 * catalog and then to the key itself, so nothing ever renders `undefined`.
 */
export function st(lang: ServerLang, key: string, params?: Record<string, unknown>): string {
  const text = TABLES[lang][key] ?? TABLES.pl[key] ?? key
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole,
  )
}

/** The number as `lang` writes it (`12 345,5` in Polish, `12,345.5` in English). */
export function serverNumber(value: number, lang: ServerLang): string {
  return new Intl.NumberFormat(
    lang === 'en' ? 'en-GB' : lang === 'de' ? 'de-DE' : lang === 'es' ? 'es-ES' : lang === 'uk' ? 'uk-UA' : lang === 'fr' ? 'fr-FR' : 'pl-PL',
  ).format(value)
}
