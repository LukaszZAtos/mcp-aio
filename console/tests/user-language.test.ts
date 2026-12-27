/**
 * R548 SEP-2792 per-request user language preference (flag MCP_USER_LANGUAGE).
 *
 * Covers Accept-Language matching for the six languages, metadata/header
 * precedence, default en, unknown language warning, the flag-off no-op,
 * localized human-facing errors/hints, contentLanguage metadata and trace meta.
 *
 * Run from console/:
 *   npx tsx tests/user-language.test.ts
 */
import assert from 'node:assert/strict'

import { runWithUserLanguage, activeUserLanguage, currentRequestLang, runWithRequestLang } from '../agent-env-mcp-server/src/lib/request-lang.js'
import { failCode, okJson } from '../agent-env-mcp-server/src/lib/result.js'
import {
  CONTENT_LANGUAGE_META_KEY,
  localizeUserText,
  matchAcceptLanguage,
  preferenceFromRequestBody,
  resolveRequestUserLanguage,
  userLanguageTraceFields,
  withContentLanguage,
  type UserLanguageContext,
} from '../agent-env-mcp-server/src/lib/user-language.js'


// 1. Accept-Language matching: weighted ranges, subtags, q=0, wildcard, unknown.
assert.equal(matchAcceptLanguage('pl-PL,pl;q=0.9,en;q=0.8').lang, 'pl')
assert.equal(matchAcceptLanguage('pl-PL,pl;q=0.9,en;q=0.8').matched, 'exact')
assert.equal(matchAcceptLanguage('de-AT').lang, 'de')
assert.equal(matchAcceptLanguage('uk-UA,en;q=0.5').lang, 'uk')
assert.equal(matchAcceptLanguage('fr-CA').lang, 'fr')
assert.equal(matchAcceptLanguage('es-MX;q=0.8, de;q=0.0, en;q=0.2').lang, 'es')
assert.equal(matchAcceptLanguage('de;q=0, en;q=0.5').lang, 'en')
assert.equal(matchAcceptLanguage('de;q=0, en;q=0.5').matched, 'exact')
assert.equal(matchAcceptLanguage('*').lang, 'en')
assert.equal(matchAcceptLanguage('*').matched, 'wildcard')
assert.equal(matchAcceptLanguage('pt-BR').lang, 'en')
assert.equal(matchAcceptLanguage('pt-BR').matched, 'none')
assert.equal(matchAcceptLanguage('').lang, 'en')
assert.equal(matchAcceptLanguage('').matched, 'none')
assert.equal(matchAcceptLanguage('ZZ, pl;q=0.4').lang, 'pl')
assert.equal(matchAcceptLanguage('EN-us').lang, 'en')

// 2. Metadata is canonical, Accept-Language is the fallback, default is en.
const metaBody = (language: unknown): Record<string, unknown> => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: 'capability_lookup', arguments: { query: 'pdf' }, _meta: { 'io.modelcontextprotocol/acceptLanguage': language } },
})
assert.deepEqual(preferenceFromRequestBody(metaBody('pl')), { present: true, value: 'pl' })
assert.deepEqual(preferenceFromRequestBody([{ jsonrpc: '2.0', id: 1, method: 'ping' }, metaBody('de')]), { present: true, value: 'de' })
assert.deepEqual(preferenceFromRequestBody({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }), { present: false, value: null })

// Flag off: metadata and header are ignored; inert context and no warning.
const off = resolveRequestUserLanguage({ enabled: false, body: metaBody('pl'), acceptLanguage: 'pl-PL' })
assert.deepEqual(off, { enabled: false, lang: 'en', requested: null, source: 'none', warning: null })

// Flag on: metadata wins over header, header is the fallback, default en.
const byMeta = resolveRequestUserLanguage({ enabled: true, body: metaBody('pl'), acceptLanguage: 'de-DE' })
assert.equal(byMeta.enabled, true)
assert.equal(byMeta.lang, 'pl')
assert.equal(byMeta.source, 'meta')
assert.equal(byMeta.warning, null)
const byHeader = resolveRequestUserLanguage({ enabled: true, body: { jsonrpc: '2.0', id: 1, method: 'ping' }, acceptLanguage: 'uk-UA,en;q=0.5' })
assert.equal(byHeader.lang, 'uk')
assert.equal(byHeader.source, 'accept-language')
const defaulted = resolveRequestUserLanguage({ enabled: true, body: { jsonrpc: '2.0', id: 1, method: 'ping' } })
assert.deepEqual(defaulted, { enabled: true, lang: 'en', requested: null, source: 'none', warning: null })

// Unknown language: default en plus warning, no exception.
const unknown = resolveRequestUserLanguage({ enabled: true, body: metaBody('pt-BR'), acceptLanguage: 'pl' })
assert.equal(unknown.lang, 'en')
assert.equal(unknown.warning, 'Unknown user language "pt-BR"; using "en".')
const unknownHeader = resolveRequestUserLanguage({ enabled: true, body: {}, acceptLanguage: 'zz-ZZ' })
assert.equal(unknownHeader.lang, 'en')
assert.ok(unknownHeader.warning?.includes('Unknown user language'))
assert.equal(unknownHeader.source, 'accept-language')

// 3. Localized human-facing text in the catalog.
assert.match(localizeUserText('Invalid arguments for tool "fs_read": path: Required', 'pl'), /^Nieprawidłowe argumenty narzędzia „fs_read”: path: Required$/)
assert.match(localizeUserText('Invalid arguments for tool "fs_read": path: Required', 'de'), /^Ungültige Argumente für Werkzeug „fs_read”: path: Required$/)
assert.match(localizeUserText('Invalid arguments for tool "fs_read": path: Required', 'uk'), /^Неприпустимі аргументи для інструменту «fs_read»: path: Required$/)
assert.equal(
  localizeUserText('Check the path: list the directory with fs_list and check the scope (workspace or sandbox), then retry with an existing path.', 'pl'),
  'Sprawdź ścieżkę: wylistuj katalog przez fs_list i sprawdź zakres (workspace lub sandbox), potem ponów z istniejącą ścieżką.',
)
assert.equal(localizeUserText('File "missing.txt" not found.', 'uk'), 'Файл «missing.txt» не знайдено.')
assert.equal(localizeUserText('Some tool-specific text.', 'de'), 'Some tool-specific text.')
assert.equal(localizeUserText('File "x" not found.', 'en'), 'File "x" not found.')

// Invalid-arguments hint fragments translate in all five non-English languages.
const hint = 'Fix these fields: path. Required and missing: path. Check the field type and the allowed values in the message above. Every field is described in the tool schema (tools/list).'
for (const lang of ['pl', 'de', 'es', 'fr', 'uk'] as const) {
  const localized = localizeUserText(hint, lang)
  assert.notEqual(localized, hint, `${lang} translates the invalid-arguments hint`)
  assert.ok(!localized.includes('Fix these fields:'), `${lang} translates the hint prefix`)
}

// 4. Error envelope localization only when the flag context is active.
const contextPl: UserLanguageContext = { enabled: true, lang: 'pl', requested: 'pl', source: 'meta' }
const inPl = runWithUserLanguage(contextPl, () =>
  runWithRequestLang('pl', () => failCode('INVALID_ARGUMENTS', 'Invalid arguments for tool "fs_read": path: Required', hint)),
)
const inPlBody = JSON.parse(inPl.content[0]!.text) as { ok: boolean; code: string; message: string; hint: string }
assert.equal(inPlBody.code, 'INVALID_ARGUMENTS')
assert.equal(inPlBody.message, 'Nieprawidłowe argumenty narzędzia „fs_read”: path: Required')
assert.equal(inPlBody.hint, 'Popraw te pola: path. Wymagane i brakujące: path. Sprawdź typ pola i dozwolone wartości w komunikacie powyżej. Każde pole jest opisane w schemacie narzędzia (tools/list).')
const inDe = runWithUserLanguage({ enabled: true, lang: 'de', requested: 'de', source: 'accept-language' }, () =>
  failCode('INVALID_ARGUMENTS', 'Invalid arguments for tool "fs_read": path: Required', hint),
)
assert.equal((JSON.parse(inDe.content[0]!.text) as { message: string }).message, 'Ungültige Argumente für Werkzeug „fs_read”: path: Required')
const inUk = runWithUserLanguage({ enabled: true, lang: 'uk', requested: 'uk', source: 'meta' }, () =>
  failCode('INVALID_ARGUMENTS', 'Invalid arguments for tool "fs_read": path: Required', hint),
)
assert.equal((JSON.parse(inUk.content[0]!.text) as { hint: string }).hint.startsWith('Виправте ці поля: path.'), true)

// Flag off: the request language context is absent, error stays exactly English.
const offResult = runWithUserLanguage(undefined, () =>
  runWithRequestLang('pl', () => failCode('INVALID_ARGUMENTS', 'Invalid arguments for tool "fs_read": path: Required', hint)),
)
const offBody = JSON.parse(offResult.content[0]!.text) as { message: string; hint: string }
assert.equal(offBody.message, 'Invalid arguments for tool "fs_read": path: Required')
assert.equal(offBody.hint, hint)
assert.equal(activeUserLanguage(), null)
assert.equal(runWithRequestLang('pl', () => currentRequestLang()), 'pl')

// 5. contentLanguage metadata and trace fields.
const original = { content: [{ type: 'text', text: '{}' }], _meta: { existing: true } }
const withMeta = withContentLanguage(original, contextPl)
assert.equal((withMeta._meta as Record<string, unknown>)[CONTENT_LANGUAGE_META_KEY], 'pl')
assert.equal(withMeta._meta.existing, true)
assert.equal((original._meta as Record<string, unknown>)[CONTENT_LANGUAGE_META_KEY], undefined, 'input object is not mutated')
assert.equal(withContentLanguage(original, undefined), original, 'flag off returns the same object')
assert.equal(withContentLanguage(original, { enabled: false, lang: 'en', requested: null, source: 'none' }), original)
assert.deepEqual(userLanguageTraceFields(contextPl), { language: 'pl', languageSource: 'meta', languageRequested: 'pl' })
assert.deepEqual(userLanguageTraceFields(undefined), {})
assert.deepEqual(userLanguageTraceFields({ enabled: false, lang: 'en', requested: null, source: 'none' }), {})
const okWithMeta = withContentLanguage(okJson({ ok: true }), contextPl)
assert.equal(okWithMeta._meta?.[CONTENT_LANGUAGE_META_KEY], 'pl')

console.log('ALL USER LANGUAGE TESTS PASSED')
