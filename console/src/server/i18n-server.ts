// Resolves the language of one server request and looks words up in the console
// catalogs. `metrics.ts` does the same for the product report: Polish stays the
// default, and an English request gets English.
//
// `?lang=en` wins over `Accept-Language`, so a caller can ask for a language
// without changing its headers. No value, or an unknown one, means Polish.

import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

export type ServerLang = 'pl' | 'en' | 'de' | 'es' | 'uk' | 'fr'

type LocaleTable = Record<string, string>

// Catalogues are loaded on first use for exactly the requested language. In the
// production bundle they are gzip files next to server.mjs; source runs through
// tsx read the TypeScript modules directly.
const TABLES = new Map<ServerLang, LocaleTable>()

function loadTable(lang: ServerLang): LocaleTable {
  const cached = TABLES.get(lang)
  if (cached) return cached
  let loaded: LocaleTable | undefined
  const packed = join(dirname(fileURLToPath(import.meta.url)), 'locales', `${lang}.json.gz`)
  if (existsSync(packed)) {
    loaded = JSON.parse(gunzipSync(readFileSync(packed)).toString('utf8')) as LocaleTable
  } else {
    const require = createRequire(import.meta.url)
    const module = require(`../lib/locales/${lang}.ts`) as Record<string, LocaleTable>
    loaded = module[lang]
  }
  if (!loaded) throw new Error(`locale catalogue not found: ${lang}`)
  TABLES.set(lang, loaded)
  return loaded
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

/** Same as `resolveServerLang`, but an MCP request without a language gets English. */
export function resolveMcpLang(query?: unknown, header?: string | null): ServerLang {
  const asked = typeof query === 'string' ? query.trim().toLowerCase() : ''
  if (asked === 'en' || asked === 'pl' || asked === 'de' || asked === 'es' || asked === 'uk' || asked === 'fr') return asked
  const accepted = (header ?? '').trim().toLowerCase()
  if (accepted.startsWith('en')) return 'en'
  if (accepted.startsWith('pl')) return 'pl'
  if (accepted.startsWith('de')) return 'de'
  if (accepted.startsWith('es')) return 'es'
  if (accepted.startsWith('uk')) return 'uk'
  if (accepted.startsWith('fr')) return 'fr'
  return 'en'
}

/**
 * The words for `key` in `lang`. A key with no entry is an error: the server
 * never falls back to Polish or English for another language.
 */
export function st(lang: ServerLang, key: string, params?: Record<string, unknown>): string {
  const table = loadTable(lang)
  const text = table[key]
  if (text === undefined) throw new Error(`Missing translation for ${key} in ${lang}`)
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
