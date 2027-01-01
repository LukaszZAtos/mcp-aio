/**
 * R602 visual check fixes:
 * 1. `/pl/`, `/de/`, `/es/`, `/fr/`, `/uk/` are real home URLs, not 404 shells.
 * 2. The releases section folds a huge release instead of making a 250 000 px column.
 * 3. RichText renders **bold** instead of showing raw Markdown markers.
 * 4. The security hardening list stays inside its column.
 * 5. Header metering stacks its breakdown instead of crushing the table at 1024px.
 * 6. Per-key budget rejections and the per-call budget reason are localized in Polish,
 *    and Polish labels keep their diacritics.
 *
 * Run from console/:
 *   npx tsx tests/r602-visual-check.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { isHomePath, langFromPath, languageUrl } from '../../src/i18n/meta.ts'
import { detectLang } from '../../src/i18n/index.tsx'
import { handleAssetRequest } from '../../src/worker/app.ts'
import { RichText } from '../../src/components/RichText.tsx'
import { splitReleaseChanges, totalChangesChars } from '../../src/sections/release-fold.ts'
import { loadLang, setLang, tr } from '../src/lib/i18n'
import { localizeMeasurementReason } from '../src/lib/cost-reasons'
import { KeyBudgetUsagePanel } from '../src/components/KeyBudgetUsagePanel'

;(globalThis as { React?: typeof React }).React = React

const root = join(process.cwd(), '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const readConsole = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

// ---- 1. Language paths route to the localized home ----
assert.equal(langFromPath('/pl/'), 'pl')
assert.equal(langFromPath('/de'), 'de')
assert.equal(langFromPath('/ES/'), 'es')
assert.equal(langFromPath('/fr/'), 'fr')
assert.equal(langFromPath('/uk/'), 'uk')
assert.equal(langFromPath('/en/'), 'en')
assert.equal(langFromPath('/pl/foo/'), null)
assert.equal(isHomePath('/pl/'), true)
assert.equal(isHomePath('/'), true)
assert.equal(isHomePath('/pl/foo/'), false)
assert.equal(languageUrl('https://mcp-aio.freebuff.site/pl/#faq', 'de'), '/de/#faq')
assert.equal(languageUrl('https://mcp-aio.freebuff.site/pl/', 'en'), '/')
assert.equal(languageUrl('https://mcp-aio.freebuff.site/', 'pl'), '/?lang=pl')
assert.equal(languageUrl('https://mcp-aio.freebuff.site/?lang=pl#faq', 'fr'), '/?lang=fr#faq')
assert.equal(languageUrl('https://mcp-aio.freebuff.site/?lang=pl', 'en'), '/')

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    location: { search: '', pathname: '/pl/' },
    localStorage: { getItem: () => 'de' },
  },
})
assert.equal(detectLang(), 'pl', 'path language wins over a saved language')
assert.equal(detectLang(), 'pl')
;(globalThis.window as any).location = { search: '?lang=fr', pathname: '/pl/' }
assert.equal(detectLang(), 'fr', 'explicit query wins over path')
;(globalThis.window as any).location = { search: '', pathname: '/en/' }
assert.equal(detectLang(), 'en', '/en/ wins over saved de')
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { language: 'pl-PL', languages: ['pl-PL'] },
})
;(globalThis.window as any).location = { search: '', pathname: '/' }
assert.equal(detectLang(), 'en', '/ is English even with saved de and a Polish browser')
;(globalThis.window as any).location = { search: '?lang=pl', pathname: '/' }
assert.equal(detectLang(), 'pl', '?lang=pl on / still selects Polish')
if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)

const appSource = read('src/App.tsx')
assert.match(appSource, /isHomePath\(path\)/)
const navSource = read('src/sections/Nav.tsx')
assert.match(navSource, /langFromPath\(path\)/)
const i18nSource = read('src/i18n/index.tsx')
assert.match(i18nSource, /languageUrl\(window\.location\.href, lang\)/)

const indexHtml = `<!doctype html><html lang="en"><head><title>MCP-AIO</title><link rel="canonical" href="https://mcp-aio.freebuff.site/" /><meta name="description" content="" /><meta property="og:locale" content="" /><meta property="og:url" content="" /><meta property="og:title" content="" /><meta property="og:description" content="" /><meta property="og:image:alt" content="" /><meta name="twitter:title" content="" /><meta name="twitter:description" content="" /><meta name="twitter:image:alt" content="" /></head><body><div id="root"></div></body></html>`
const mockEnv = {
  ASSETS: {
    fetch: async () => new Response(indexHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }),
  },
}
const plResponse = await handleAssetRequest(new Request('https://mcp-aio.freebuff.site/pl/'), mockEnv)
const plHtml = await plResponse.text()
assert.equal(plResponse.status, 200)
assert.equal(plResponse.headers.get('content-language'), 'pl')
assert.match(plHtml, /<html lang="pl">/)
assert.match(plHtml, /<link rel="canonical" href="https:\/\/mcp-aio\.freebuff\.site\/\?lang=pl"/)
const deResponse = await handleAssetRequest(new Request('https://mcp-aio.freebuff.site/de/'), mockEnv)
assert.match(await deResponse.text(), /<html lang="de">/)
const enResponse = await handleAssetRequest(new Request('https://mcp-aio.freebuff.site/'), mockEnv)
assert.match(await enResponse.text(), /<html lang="en">/)
console.log('PASS R602 language paths: helpers, detectLang, worker SSR /pl/ and /de/')

// ---- 2. Releases fold ----
type Change = { heading: string; blocks: Array<{ kind: string; text?: string; items?: string[] }> }
type Release = { version: string; changes: Change[] }
const releaseData = JSON.parse(read('src/release-history.generated.json')) as { releases: Release[] }
const v176 = releaseData.releases.find((item) => item.version === '0.1.76')!
const v175 = releaseData.releases.find((item) => item.version === '0.1.75')!
assert.ok(v176.changes.length > 100)
const huge = splitReleaseChanges(v176.changes)
assert.ok(huge.inline.length >= 1 && huge.inline.length <= 3, `huge release shows ${huge.inline.length} changes inline`)
assert.ok(huge.folded.length > 100, 'most of v0.1.76 is folded')
assert.equal(huge.inline.length + huge.folded.length, v176.changes.length, 'every change is kept')
assert.ok(totalChangesChars(huge.inline) <= 12000)
const small = splitReleaseChanges(v175.changes)
assert.equal(small.inline.length, v175.changes.length, 'ordinary release stays whole')
assert.equal(small.folded.length, 0)
const releasesSource = read('src/sections/Releases.tsx')
assert.match(releasesSource, /splitReleaseChanges\(item\.changes\)/)
assert.match(releasesSource, /data-release-more/)
assert.match(releasesSource, /<details/)
for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
  const copy = read(`src/i18n/copy/lazy-${code}.ts`)
  assert.match(copy, /moreChanges:/, `${code} lazy copy has the folded-changes label`)
}
console.log('PASS R602 releases: huge release folded, ordinary release whole, six labels')

// ---- 3. RichText bold ----
const rich = renderToStaticMarkup(createElement(RichText, { text: '**R583-001 attribution** and `memory_get`' }))
assert.match(rich, /<strong[^>]*>R583-001 attribution<\/strong>/)
assert.match(rich, /<code[^>]*>memory_get<\/code>/)
assert.ok(!rich.includes('**'), 'bold markers are consumed')
const richSource = read('src/components/RichText.tsx')
assert.match(richSource, /\\\*\\\*\[\^\*\]\+\\\*\\\*/)
console.log('PASS R602 RichText: **bold** renders as strong, backticks still render as code')

// ---- 4. Security hardening list stays in its column ----
const controlSource = read('src/sections/Control.tsx')
assert.match(controlSource, /<ul className="mt-2 grid grid-cols-1 gap-2">/)
assert.match(controlSource, /security\.hardening[\s\S]{0,300}\[overflow-wrap:anywhere\]/s)
assert.ok(!controlSource.includes('<ul className="mt-2 grid gap-2">'))
console.log('PASS R602 security hardening list: one column, wraps inside the column')

// ---- 5. Header metering stacks at 1024px ----
const headerPanel = readConsole('src/components/HeaderMeteringPanel.tsx')
assert.match(headerPanel, /<div className="grid min-w-0 gap-3" data-metering-breakdown>/)
assert.ok(!headerPanel.includes('lg:grid-cols-2'), 'method/tool tables are not squeezed into two columns')
assert.match(headerPanel, /data-header-metering-rejected32020/)
console.log('PASS R602 header metering: breakdown is stacked, bad table columns cannot clip')

// ---- 6. Polish console text ----
await loadLang('pl')
setLang('pl')

const rawReason = 'call refused by per-token period budget before execution; no payload was measured'
const polishReason = localizeMeasurementReason(rawReason)
assert.notEqual(polishReason, rawReason)
assert.match(polishReason, /okresowy budżet tokenów/)
assert.equal(localizeMeasurementReason('unknown server reason'), 'unknown server reason')
assert.equal(
  tr('costs.budget.sessionMeta', { session: 'r602-stop-3', calls: '1', tokens: '0' }),
  'Sesja: r602-stop-3 · wywołania: 1 · tokeny wyniku: 0',
)
assert.ok(!tr('costs.budget.sessionMeta', { session: 's', calls: '1', tokens: '0' }).includes('1 wywołań'))
for (const [key, part] of [
  ['costs.tokenBudgets.callsLabel', 'Wywołania'],
  ['costs.tokenBudgets.remainingCalls', 'Pozostało'],
  ['costs.tokenBudgets.usedCalls', 'wywołań'],
  ['r551.budget.clear', 'Usuń budżet'],
  ['r551.budget.cleared', 'Usunięto budżet'],
  ['r551.budget.save', 'Zapisz budżet'],
  ['r551.budget.scopesHint', 'budżetu'],
  ['r551.budget.hint', 'wywołań'],
  ['r551.budget.title', 'Budżet per klucz'],
  ['r553.budget.sparkline', 'użycia'],
  ['r555.budget.statusInsufficient', 'mało próbek'],
  ['r556.budget.trendTitle', 'zakresów'],
  ['r551.budget.periodDay', 'dzień'],
  ['r551.budget.modeEnforce', 'egzekwowany'],
  ['r551.budget.modeLogOnly', 'tylko log'],
  ['r551.budget.modeReport', 'tylko raport'],
  ['r551.budget.errorNumber', 'muszą być'],
  ['r551.budget.errorScopeName', 'Każdy zakres musi mieć nazwę'],
  ['r552.budget.addTool', 'Dodaj limit narzędzia'],
  ['r559.budget.presetAll', 'Cały czas'],
  ['r562.budget.presetEmpty', 'Brak zapisanych presetów'],
  ['r592.pack.sectionLine', 'uwzględniono: {included}/{candidates} · obcięto: {clipped}'],
  ['r592.pack.tokensSuffix', 'tokeny'],
]) {
  assert.ok(tr(key).includes(part), `Polish key ${key} has diacritics (${part})`)
}

const rejectionHtml = renderToStaticMarkup(
  createElement(KeyBudgetUsagePanel, {
    rows: [
      {
        tokenId: 'r602-stop',
        label: 'Klucz zatrzymany',
        configured: true,
        budget: { period: 'day', limitCalls: 2, limitTokens: 5000, limitUsd: 5, warningPct: 80, mode: 'enforce' },
        snapshot: {
          period: 'day',
          mode: 'enforce',
          state: 'stop',
          warningPct: 80,
          calls: 2,
          limitCalls: 2,
          remainingCalls: 0,
          usedCallsPct: 100,
          resetsAt: '2027-01-02T00:00:00.000Z',
        },
      },
    ],
    rejections: [
      {
        id: 'r602-rejection',
        at: '2027-01-01T10:00:00.000Z',
        actor: 'admin',
        action: 'token-budget.rejected',
        target: 'r602-stop',
        after: {
          tool: 'memory_get',
          limit: 'calls',
          limitValue: '2 / 2 calls',
          resetsAt: '2027-01-02T00:00:00.000Z',
          policy: { period: 'day', mode: 'enforce', limitCalls: 2, limitTokens: 5000, limitUsd: 5, warningPct: 80 },
        },
      },
    ],
  }),
)
assert.match(rejectionHtml, /wywołania \(2 \/ 2\)/, 'limit dimension and unit are Polish, English unit removed')
assert.match(rejectionHtml, /okres dzień/)
assert.match(rejectionHtml, /tryb egzekwowany/)
assert.ok(!rejectionHtml.includes('calls (2 / 2 calls)'), 'raw English limitValue is gone')
assert.ok(!rejectionHtml.includes('okres day'))
assert.ok(!rejectionHtml.includes('tryb enforce'))
console.log('PASS R602 console Polish: measurement reason, session meta, diacritics, localized rejection')
const packSource = readConsole('src/components/ContextPackPanel.tsx')
assert.match(packSource, /__t\('r592\.pack\.tokensSuffix'\)\}: \{formatNumber\(section\.tokens\)\}/, 'token count is a label, correct for every Polish plural')
console.log('PASS R602 all visual-check regression tests')
