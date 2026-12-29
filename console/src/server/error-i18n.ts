// Translates server error strings into the request language. The server code
// keeps its Polish source strings; this table maps each one to its catalog key
// and fills `{0}` slots captured from template messages.
import { readFileSync } from 'node:fs'
import { st, type ServerLang } from './i18n-server.js'

const exact = new Map<string, string>()
const templated: Array<{ key: string; re: RegExp }> = []
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const ERROR_SOURCES = JSON.parse(readFileSync(new URL('./error-sources.json', import.meta.url), 'utf8')) as Array<[string, string]>

for (const [source, key] of ERROR_SOURCES) {
  if (source.includes('{0}')) {
    const re = new RegExp(`^${source.split('{0}').map(escape).join('([\\s\\S]*?)')}$`)
    templated.push({ key, re })
  } else {
    exact.set(source, key)
  }
}

export function localizeServerText(text: string, lang: ServerLang): string {
  const key = exact.get(text)
  if (key) return st(lang, key)
  for (const { key: k, re } of templated) {
    const match = re.exec(text)
    if (match) return st(lang, k, { 0: match[1] ?? '' })
  }
  return text
}

function walk(value: unknown, lang: ServerLang, keyName?: string): unknown {
  if (typeof value === 'string') {
    return keyName === 'error' || keyName === 'message' || keyName === 'errorExcerpt' ? localizeServerText(value, lang) : value
  }
  if (Array.isArray(value)) return value.map((item) => walk(item, lang, keyName))
  if (!value || typeof value !== 'object') return value
  const record = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(record)) out[key] = walk(item, lang, key)
  return out
}

export function localizeServerErrorPayload(payload: unknown, lang: ServerLang): unknown {
  return walk(payload, lang)
}
