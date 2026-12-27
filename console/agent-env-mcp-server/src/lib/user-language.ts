/**
 * R548: SEP-2792 per-request user language preference, behind the
 * `MCP_USER_LANGUAGE` flag (off by default).
 *
 * With the flag on, each MCP request may carry
 * `params._meta["io.modelcontextprotocol/acceptLanguage"]` (RFC 4647 /
 * Accept-Language grammar); when the metadata is absent the HTTP
 * `Accept-Language` header is the fallback. The selected language maps to our
 * six languages (en, pl, de, es, fr, uk), defaults to `en`, and an unknown
 * request logs a warning without failing the request.
 *
 * The selected language is request-scoped: it feeds localized human-facing
 * text, the response `_meta["io.modelcontextprotocol/contentLanguage"]` (and
 * HTTP `Content-Language`), and the trace/log record shown in the console.
 * Tool names, methods, schema keys, enum values and error codes never change.
 * With the flag off nothing in this module runs on a request path.
 */
import { pickProductText, type ProductLang } from './product-i18n.js'
import {
  EXACT_CATALOG,
  FILE_NOT_FOUND,
  INVALID_ARGUMENTS_TITLE,
  PHRASE_CATALOG,
  PROJECT_NOT_FOUND,
  READ_ONLY_MESSAGE,
} from './user-language-catalog.js'

export const USER_LANGUAGE_ENV = 'MCP_USER_LANGUAGE'
export const USER_LANGUAGE_META_KEY = 'io.modelcontextprotocol/acceptLanguage'
export const CONTENT_LANGUAGE_META_KEY = 'io.modelcontextprotocol/contentLanguage'
export const USER_LANGUAGES: readonly ProductLang[] = ['en', 'pl', 'de', 'es', 'fr', 'uk']

export type UserLanguageSource = 'meta' | 'accept-language' | 'none'

export interface UserLanguageContext {
  enabled: boolean
  lang: ProductLang
  requested: string | null
  source: UserLanguageSource
}

export interface UserLanguageResolution extends UserLanguageContext {
  warning: string | null
}

function isSupported(raw: string): ProductLang | null {
  const base = raw.split('-')[0] ?? ''
  return (USER_LANGUAGES as readonly string[]).includes(base) ? (base as ProductLang) : null
}

interface ParsedPreference {
  lang: ProductLang
  matched: 'exact' | 'wildcard' | 'none'
}

export function matchAcceptLanguage(raw: string | null | undefined): ParsedPreference {
  const text = (raw ?? '').trim()
  if (!text) return { lang: 'en', matched: 'none' }
  const ranges = text
    .split(',')
    .map((part, index) => {
      const pieces = part.split(';')
      const tag = (pieces[0] ?? '').trim().toLowerCase()
      let q = 1
      for (const piece of pieces.slice(1)) {
        const match = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(piece)
        if (!match) continue
        const parsed = Number(match[1])
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) q = parsed
      }
      return { tag, q, index }
    })
    .filter((range) => range.tag.length > 0 && range.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index)
  let hasWildcard = false
  for (const range of ranges) {
    if (range.tag === '*') {
      hasWildcard = true
      continue
    }
    const lang = isSupported(range.tag)
    if (lang) return { lang, matched: 'exact' }
  }
  if (hasWildcard) return { lang: 'en', matched: 'wildcard' }
  return { lang: 'en', matched: 'none' }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Reads `params._meta["io.modelcontextprotocol/acceptLanguage"]` from one request or a batch. */
export function preferenceFromRequestBody(body: unknown): { present: boolean; value: string | null } {
  const messages = Array.isArray(body) ? body : body && typeof body === 'object' ? [body] : []
  for (const message of messages) {
    if (!isRecord(message)) continue
    const params = isRecord(message.params) ? message.params : null
    const meta = params && isRecord(params._meta) ? params._meta : isRecord(message._meta) ? message._meta : null
    if (!meta || !Object.prototype.hasOwnProperty.call(meta, USER_LANGUAGE_META_KEY)) continue
    const value = meta[USER_LANGUAGE_META_KEY]
    if (typeof value === 'string' && value.trim()) return { present: true, value: value.trim() }
    if (value !== null && value !== undefined) return { present: true, value: typeof value === 'string' ? value : JSON.stringify(value) }
  }
  return { present: false, value: null }
}

function warningText(requested: string): string {
  const safe = requested.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120)
  return `Unknown user language "${safe}"; using "en".`
}

/**
 * Resolves the per-request language for the flag path. When `enabled` is false
 * it returns the inert context and never parses the body or header.
 */
export function resolveRequestUserLanguage(input: {
  enabled: boolean
  body?: unknown
  acceptLanguage?: string | null
}): UserLanguageResolution {
  if (!input.enabled) return { enabled: false, lang: 'en', requested: null, source: 'none', warning: null }
  const fromMeta = preferenceFromRequestBody(input.body)
  const header = typeof input.acceptLanguage === 'string' ? input.acceptLanguage.trim() : ''
  let requested: string | null = null
  let source: UserLanguageSource = 'none'
  if (fromMeta.present && fromMeta.value) {
    requested = fromMeta.value
    source = 'meta'
  } else if (header) {
    requested = header
    source = 'accept-language'
  }
  if (!requested) return { enabled: true, lang: 'en', requested: null, source: 'none', warning: null }
  const parsed = matchAcceptLanguage(requested)
  return {
    enabled: true,
    lang: parsed.lang,
    requested,
    source,
    warning: parsed.matched === 'none' ? warningText(requested) : null,
  }
}

/** Translates shared human-facing tool text; unknown text stays as authored. */
export function localizeUserText(text: string, lang: ProductLang): string {
  if (lang === 'en' || !text) return text
  const exact = EXACT_CATALOG[text]
  if (exact) return pickProductText(exact, lang)
  const invalid = /^Invalid arguments for tool "([^"]+)": ([\s\S]*)$/.exec(text)
  if (invalid) {
    return pickProductText(INVALID_ARGUMENTS_TITLE, lang).replace('{tool}', invalid[1]!).replace('{detail}', invalid[2]!)
  }
  const fileNotFound = /^File "([^"]+)" not found\.$/.exec(text)
  if (fileNotFound) return pickProductText(FILE_NOT_FOUND, lang).replace('{path}', fileNotFound[1]!)
  const project = /^Orchestrator project "([^"]+)" does not exist, so nothing was written\.$/.exec(text)
  if (project) return pickProductText(PROJECT_NOT_FOUND, lang).replace('{id}', project[1]!)
  const readOnly = /^Tool "([^"]+)" is disabled because the server runs in read-only mode \(AGENT_ENV_READONLY=1\)\.$/.exec(text)
  if (readOnly) return pickProductText(READ_ONLY_MESSAGE, lang).replace('{tool}', readOnly[1]!)
  let out = text
  for (const phrase of PHRASE_CATALOG) {
    if (out.includes(phrase.en)) out = out.split(phrase.en).join(pickProductText(phrase.text, lang))
  }
  return out
}

/** Adds `_meta["io.modelcontextprotocol/contentLanguage"]` without touching other keys. */
export function withContentLanguage<T>(result: T, context: UserLanguageContext | null | undefined): T {
  if (!context?.enabled || !result || typeof result !== 'object' || Array.isArray(result)) return result
  const record = result as Record<string, unknown>
  const existing = isRecord(record._meta) ? record._meta : {}
  return { ...record, _meta: { ...existing, [CONTENT_LANGUAGE_META_KEY]: context.lang } } as T
}

export function userLanguageTraceFields(context: UserLanguageContext | null | undefined): Record<string, unknown> {
  if (!context?.enabled) return {}
  return {
    language: context.lang,
    languageSource: context.source,
    ...(context.requested ? { languageRequested: context.requested.slice(0, 200) } : {}),
  }
}
