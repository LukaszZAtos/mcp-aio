/**
 * Root site token-cost calculator suite: every profile number in
 * src/calculator-data.ts must match the repository evidence
 * (console/docs/proof-agent-ux/tasks.json, tools-snapshot.json, eval.json and
 * console/docs/tool-discovery.md), the arithmetic must clamp edge values, and
 * the section must render in all six languages with working profile and call
 * controls.
 *
 * Run from console/:
 *   npx tsx tests/site-calculator-data.test.ts
 */
import assert from 'node:assert/strict'
import { access, readFile, symlink } from 'node:fs/promises'
import { unlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  CALCULATOR_EVIDENCE,
  CALCULATOR_FULL,
  CALCULATOR_LIMITS,
  CALCULATOR_PROFILES,
  clampCalls,
  parseCalls,
  savingsPercent,
  sessionTokens,
} from '../../src/calculator-data.ts'
import { FACTS } from '../../src/facts.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

// CI installs dependencies only under console/, while this suite renders the
// root site modules. Link console/node_modules at the repository root when a
// root install is not present so React resolves for the root site imports.
const rootNodeModules = join(root, 'node_modules')
try {
  await access(rootNodeModules)
} catch {
  await symlink(join(root, 'console', 'node_modules'), rootNodeModules, process.platform === 'win32' ? 'junction' : 'dir')
  process.once('exit', () => {
    try {
      unlinkSync(rootNodeModules)
    } catch {
      // The link is already gone; nothing to clean up.
    }
  })
}

const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk'] as const
const EYEBROWS: Record<string, string> = {
  en: 'Token calculator',
  pl: 'Kalkulator tokenów',
  de: 'Token-Rechner',
  es: 'Calculadora de tokens',
  fr: 'Calculateur de tokens',
  uk: 'Калькулятор токенів',
}

async function main(): Promise<void> {
  // Evidence: measured per-profile schema tokens and tool counts.
  const tasks = JSON.parse(await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'tasks.json'), 'utf8'))
  const schema = tasks.schema as Record<string, { tools: number; tokens: number; tokensMeasured: boolean }>
  assert.equal(Object.keys(schema).length, 7, 'seven profiles in tasks.json')
  assert.equal(CALCULATOR_PROFILES.length, 7, 'calculator has seven profiles')
  assert.deepEqual(
    CALCULATOR_PROFILES.map((row) => row.id),
    ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'],
  )
  for (const row of CALCULATOR_PROFILES) {
    const measured = schema[row.id]
    assert.ok(measured, `tasks.json has schema measurement for ${row.id}`)
    assert.equal(row.tools, measured.tools, `${row.id}: tool count matches tasks.json`)
    assert.equal(row.tokens, measured.tokens, `${row.id}: token count matches tasks.json`)
    assert.equal(measured.tokensMeasured, true, `${row.id}: tokens are measured, not estimated`)
  }
  assert.equal(CALCULATOR_EVIDENCE.measuredAt, tasks.generatedAt.slice(0, 10), 'measurement date matches tasks.json')

  const snapshot = JSON.parse(await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'tools-snapshot.json'), 'utf8'))
  for (const row of CALCULATOR_PROFILES) {
    assert.equal(snapshot.profiles[row.id].count, row.tools, `${row.id}: tools-snapshot count matches`)
  }
  assert.equal(CALCULATOR_FULL.id, 'full')
  assert.equal(CALCULATOR_FULL.tools, 388)

  // Facts and hard-query reference evidence.
  assert.equal(FACTS.tools, 388)
  assert.equal(FACTS.groups, 52)
  assert.equal(FACTS.profiles, 7)
  assert.deepEqual(CALCULATOR_EVIDENCE.facts, { tools: 388, groups: 52, profiles: 7 })
  const evalJson = JSON.parse(await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'eval.json'), 'utf8'))
  assert.equal(evalJson.discovery.queries, 48)
  assert.equal(evalJson.discovery.gateway.schemaTokens, 1876)
  assert.equal(evalJson.discovery.full.schemaTokens, 136519)
  assert.equal(evalJson.discovery.gateway.avgScenarioTokens, 2270)
  assert.equal(evalJson.discovery.full.avgScenarioTokens, 136531)
  assert.equal(CALCULATOR_EVIDENCE.hardQueries.queries, 48)
  assert.deepEqual(CALCULATOR_EVIDENCE.hardQueries.schemaOnly, { gateway: 1876, full: 136519 })
  assert.deepEqual(CALCULATOR_EVIDENCE.hardQueries.averageTask, { gateway: 2270, full: 136531 })
  assert.equal(CALCULATOR_EVIDENCE.hardQueries.generatedAt, evalJson.generatedAt.slice(0, 10))
  assert.equal(CALCULATOR_EVIDENCE.schemaRange.gateway, schema.gateway.tokens)
  assert.equal(CALCULATOR_EVIDENCE.schemaRange.full, schema.full.tokens)

  const discovery = await readFile(join(root, 'console', 'docs', 'tool-discovery.md'), 'utf8')
  for (const marker of ['| 5 | 388 |', '1,876', '136,519', '2,270', '136,531']) {
    assert.ok(discovery.includes(marker), `tool-discovery.md has ${marker}`)
  }
  const evidenceSource = await readFile(join(root, 'src', 'calculator-evidence.generated.ts'), 'utf8')
  assert.ok(evidenceSource.includes('Generated by scripts/check-facts.mjs'), 'site evidence is generated, not hand-typed')
  assert.ok(evidenceSource.includes('1876') && evidenceSource.includes('136519'), 'generated evidence matches the refreshed discovery numbers')

  // Arithmetic, percentages and edge values.
  assert.equal(CALCULATOR_LIMITS.min, 1)
  assert.equal(CALCULATOR_LIMITS.max, 10000)
  assert.equal(clampCalls(0), 1)
  assert.equal(clampCalls(-50), 1)
  assert.equal(clampCalls(1), 1)
  assert.equal(clampCalls(10.9), 10)
  assert.equal(clampCalls(10000), 10000)
  assert.equal(clampCalls(99999), 10000)
  assert.equal(clampCalls(Number.POSITIVE_INFINITY), 10000)
  assert.equal(clampCalls(Number.NaN), 1)
  assert.equal(parseCalls(''), 1)
  assert.equal(parseCalls('abc'), 1)
  assert.equal(parseCalls('0'), 1)
  assert.equal(parseCalls('250'), 250)
  assert.equal(parseCalls('10001'), 10000)
  assert.equal(sessionTokens('gateway', 10), 25540)
  assert.equal(sessionTokens('gateway', 0), 2554)
  assert.equal(sessionTokens('minimal', 25), 11655 * 25)
  assert.equal(sessionTokens('coding', 250), 20785 * 250)
  assert.equal(sessionTokens('full', 10), 1915080)
  assert.equal(sessionTokens('full', 99999), 191508 * 10000)
  assert.equal(sessionTokens('unknown', 10), 25540)
  const gatewaySavings = savingsPercent('gateway')
  assert.ok(Math.abs(gatewaySavings - ((191508 - 2554) / 191508) * 100) < 1e-9, 'gateway saving formula')
  assert.ok(gatewaySavings > 98.6 && gatewaySavings < 98.8, 'gateway saving is about 98.7%')
  assert.equal(savingsPercent('full'), 0)
  assert.ok(savingsPercent('coding') > 88 && savingsPercent('coding') < 90, 'coding saving is about 88.9%')
  for (const row of CALCULATOR_PROFILES) {
    assert.ok(savingsPercent(row.id) >= 0 && savingsPercent(row.id) <= 100, `${row.id}: saving stays in 0-100%`)
  }

  // Source contract: lazy section, aria-live result, keyboard controls, motion preference.
  const section = await readFile(join(root, 'src', 'sections', 'Calculator.tsx'), 'utf8')
  for (const marker of [
    'id="kalkulator"',
    'type="radio"',
    'type="range"',
    'aria-label={g.callsAria}',
    'aria-live="polite"',
    'aria-atomic="true"',
    'data-calc-profile=',
    'data-calc-calls-input',
    'data-calc-result',
    'data-calc-bars',
    'IntersectionObserver',
    'motion-reduce:transition-none',
    'transition-[width]',
    'aria-labelledby="kalkulator-title"',
  ]) {
    assert.ok(section.includes(marker), `Calculator.tsx has ${marker}`)
  }
  assert.ok(!/from ['"](?!\.\.?\/|react['"])/.test(section), 'Calculator.tsx uses no external chart or animation dependency')
  const home = await readFile(join(root, 'src', 'pages', 'Home.tsx'), 'utf8')
  assert.ok(home.includes("deferred('kalkulator'"), 'Home loads Calculator lazily')
  assert.ok(home.includes("import('../sections/Calculator')"), 'Home imports Calculator on demand')
  assert.ok(!home.includes("import { Calculator }"), 'Calculator is not a static import')
  const layouts = await readFile(join(root, 'src', 'sections', 'layouts.ts'), 'utf8')
  assert.ok(layouts.includes("s('kalkulator', 'Calculator'"), 'layouts has the calculator section')

  for (const lang of LANGS) {
    const copy = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${lang}.ts`), 'utf8')
    assert.ok(copy.includes('calculator: {'), `${lang}: lazy copy has the calculator block`)
    assert.ok(copy.includes(`eyebrow: '${EYEBROWS[lang]}'`), `${lang}: localized eyebrow`)
    for (const marker of [
      'profilesLabel:',
      'profileMeta:',
      'callsHeading:',
      'callsAria:',
      'sliderAria:',
      'sessionLabel:',
      'savingsLabel:',
      'comparisonHeading:',
      'barAria:',
      'liveResult:',
      'sourceNote:',
      'console/docs/proof-agent-ux/tasks.json',
      'console/docs/tool-discovery.md',
      'console/docs/proof-agent-ux/eval.json',
    ]) {
      assert.ok(copy.includes(marker), `${lang}: calculator copy has ${marker}`)
    }
  }
  const lazyEn = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-en.ts'), 'utf8')
  assert.ok(lazyEn.includes("calculator: (typeof lazyEn)['calculator']"), 'LazyCopy type has calculator')

  // Real render in all six languages with profile and call changes.
  const { JSDOM } = await import('jsdom')
  const requireRoot = createRequire(join(root, 'package.json'))
  const reactRoot = requireRoot('react') as typeof import('react')
  const { act, createElement } = reactRoot
  Object.defineProperty(globalThis, 'React', { value: reactRoot, configurable: true, writable: true })
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1:3000/?lang=en',
    pretendToBeVisual: true,
  })
  const win = dom.window as unknown as Window & typeof globalThis
  for (const key of [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'HTMLInputElement',
    'Element',
    'Node',
    'Event',
    'MouseEvent',
    'KeyboardEvent',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ]) {
    Object.defineProperty(globalThis, key, { value: (win as unknown as Record<string, unknown>)[key], configurable: true, writable: true })
  }
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = requireRoot('react-dom/client') as typeof import('react-dom/client')
  const { I18nProvider, formatNumber } = await import('../../src/i18n/index.tsx')
  const { Calculator } = await import('../../src/sections/Calculator.tsx')
  const baseCopy = {
    en: (await import('../../src/i18n/en.ts')).en,
    pl: (await import('../../src/i18n/pl.ts')).pl,
    de: (await import('../../src/i18n/de.ts')).de,
    es: (await import('../../src/i18n/es.ts')).es,
    fr: (await import('../../src/i18n/fr.ts')).fr,
    uk: (await import('../../src/i18n/uk.ts')).uk,
  }
  const setInput = async (input: HTMLInputElement, value: string, event: 'input' | 'change' = 'input') => {
    const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')?.set
    await act(async () => {
      setter?.call(input, value)
      input.dispatchEvent(new win.Event(event, { bubbles: true }))
    })
  }
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(createElement(I18nProvider, { initial: { lang, t: baseCopy[lang] }, children: createElement(Calculator) }))
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    assert.ok(container.querySelector('#kalkulator'), `${lang}: calculator section renders`)
    assert.ok(container.textContent?.includes(EYEBROWS[lang]), `${lang}: localized eyebrow renders`)
    const radios = Array.from(container.querySelectorAll('input[type="radio"]')) as HTMLInputElement[]
    assert.equal(radios.length, 7, `${lang}: seven profile radios`)
    assert.equal(radios.find((radio) => radio.checked)?.value, 'gateway', `${lang}: gateway is selected first`)
    const numberInput = container.querySelector('[data-calc-calls-input]') as HTMLInputElement
    assert.equal(numberInput.getAttribute('type'), 'number', `${lang}: calls has a number field`)
    assert.ok((numberInput.getAttribute('aria-label') ?? '').length > 0, `${lang}: number field has aria-label`)
    const range = container.querySelector('input[type="range"]') as HTMLInputElement
    assert.ok(range, `${lang}: calls has a slider`)
    assert.ok((range.getAttribute('aria-label') ?? '').length > 0, `${lang}: slider has aria-label`)
    assert.equal(range.value, '10', `${lang}: slider starts at 10 calls`)
    const result = container.querySelector('[data-calc-result]') as HTMLElement
    assert.equal(result.getAttribute('aria-live'), 'polite', `${lang}: result is polite aria-live`)
    const tokenNode = container.querySelector('[data-calc-session-tokens]') as HTMLElement
    assert.equal(tokenNode.getAttribute('data-calc-session-tokens'), '25540', `${lang}: gateway 10 calls = 25,540 tokens`)
    assert.ok(container.textContent?.includes(formatNumber(25540, lang)), `${lang}: formatted session tokens render`)
    const savingNode = container.querySelector('[data-calc-savings]') as HTMLElement
    assert.ok(Number(savingNode.getAttribute('data-calc-savings')) > 98.6, `${lang}: saving vs full shows about 98.7%`)
    assert.ok(container.querySelector('[data-calc-source]')?.textContent?.includes('console/docs/proof-agent-ux/tasks.json'), `${lang}: source file renders`)
    assert.ok(container.querySelector('[data-calc-source]')?.textContent?.includes('console/docs/tool-discovery.md'), `${lang}: hard-query source renders`)
    assert.ok(container.querySelector('[data-calc-source]')?.textContent?.includes('388'), `${lang}: catalogue total renders`)
    const profileFill = container.querySelector('[data-calc-fill="profile"]') as HTMLElement
    const fullFill = container.querySelector('[data-calc-fill="full"]') as HTMLElement
    assert.ok(profileFill.style.width.endsWith('%') && parseFloat(profileFill.style.width) > 1, `${lang}: profile bar has a visible width`)
    assert.equal(fullFill.style.width, '100%', `${lang}: full bar fills the scale`)
    assert.ok(profileFill.className.includes('motion-reduce:transition-none'), `${lang}: bar respects reduced motion`)

    // Profile change: coding at 10 calls.
    const coding = radios.find((radio) => radio.value === 'coding')!
    await act(async () => {
      coding.click()
    })
    assert.equal(coding.checked, true, `${lang}: coding radio becomes checked`)
    assert.equal(tokenNode.getAttribute('data-calc-session-tokens'), '207850', `${lang}: coding 10 calls = 207,850 tokens`)
    assert.ok(Number((container.querySelector('[data-calc-savings]') as HTMLElement).getAttribute('data-calc-savings')) > 88, `${lang}: coding saving near 88.9%`)

    // Number field change: 250 calls on coding.
    await setInput(numberInput, '250')
    assert.equal(tokenNode.getAttribute('data-calc-session-tokens'), String(20785 * 250), `${lang}: number field updates the result`)
    assert.equal(range.value, '250', `${lang}: slider follows the number field`)
    assert.ok(container.textContent?.includes(formatNumber(20785 * 250, lang)), `${lang}: locale-formatted call total`)

    // Extreme high value clamps to 10,000 and normalizes on blur.
    await setInput(numberInput, '99999')
    assert.equal(tokenNode.getAttribute('data-calc-session-tokens'), String(20785 * 10000), `${lang}: high value clamps to 10,000 calls`)
    await act(async () => { numberInput.focus() })
    await act(async () => {
      numberInput.blur()
    })
    assert.equal(numberInput.value, '10000', `${lang}: number field normalizes on blur`)

    // Slider change updates the number field and the live total.
    await setInput(range, '5')
    assert.equal(numberInput.value, '5', `${lang}: slider updates the number field`)
    assert.equal(tokenNode.getAttribute('data-calc-session-tokens'), String(20785 * 5), `${lang}: slider updates the result`)

    // Keyboard focus reaches the number field and the radio.
    await act(async () => { numberInput.focus() })
    assert.equal(win.document.activeElement, numberInput, `${lang}: number field takes focus`)
    await act(async () => { coding.focus() })
    assert.equal(win.document.activeElement, coding, `${lang}: profile radio takes focus`)
    await act(async () => { rootEl.unmount() })
    container.remove()
  }
  console.log('site calculator data tests passed: 7 profiles match evidence, arithmetic and edge values, 6 languages rendered with profile/call changes')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
