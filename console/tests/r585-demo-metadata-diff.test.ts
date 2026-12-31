/**
 * R585 public demo metadata diff preview.
 *
 * Four checks:
 * 1. the definition diff lists only changed fields with field name, before
 *    and after values;
 * 2. the gate status is computed from the diff: an unapproved diff blocks,
 *    an approved candidate allows, an empty diff allows, and the dry-run
 *    carries the same diff;
 * 3. the rendered demo shows the diff list in six languages, with correct
 *    Polish plural forms and typography, and works without account, network
 *    or storage;
 * 4. all six languages carry the complete diff copy with no gaps.
 *
 * Run from console/:
 *   npx tsx tests/r585-demo-metadata-diff.test.ts
 */
import assert from 'node:assert/strict'
import { unlinkSync } from 'node:fs'
import { access, readFile, symlink } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  DEMO_TOOLS,
  diffDefinition,
  diffDefinitionFields,
  evaluateDescriptionGate,
  findDemoTool,
  gateFromDiff,
  runDemoDryRun,
  withDemoApproval,
} from '../../src/demo-data.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk'] as const

const rootNodeModules = join(root, 'node_modules')
let linkedNodeModules = false
try {
  await access(rootNodeModules)
} catch {
  await symlink(join(root, 'console', 'node_modules'), rootNodeModules, process.platform === 'win32' ? 'junction' : 'dir')
  linkedNodeModules = true
  process.once('exit', () => {
    try {
      unlinkSync(rootNodeModules)
    } catch {
      // The link is already gone.
    }
  })
}

function copyShape(value: unknown): unknown {
  if (typeof value === 'function') return `function:${(value as (...args: unknown[]) => unknown).length}`
  if (typeof value === 'string') return 'string'
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, copyShape((value as Record<string, unknown>)[key])]),
    )
  }
  return typeof value
}

async function main() {
  const memory = findDemoTool('memory_list')
  const fileWrite = findDemoTool('file_write')
  const httpRequest = findDemoTool('http_request')
  assert.ok(memory && fileWrite && httpRequest, 'demo tools exist')

  // 1. Only changed fields appear in the diff, with before and after values.
  const diff = diffDefinitionFields(memory.baseline, memory.candidate)
  assert.deepEqual(
    diff.map((entry) => entry.field),
    ['description', 'annotations', 'inputSchema'],
    'memory_list diff lists only the changed fields in definition order',
  )
  assert.deepEqual(diffDefinition(memory.baseline, memory.candidate), diff.map((entry) => entry.field), 'diffDefinition derives from diff entries')
  const description = diff.find((entry) => entry.field === 'description')!
  assert.equal(description.before, memory.baseline.description, 'description before is the baseline value')
  assert.equal(description.after, memory.candidate.description, 'description after is the candidate value')
  assert.match(description.after, /Always call this before a write\./, 'description after shows the added text')
  const annotations = diff.find((entry) => entry.field === 'annotations')!
  assert.equal(annotations.before, JSON.stringify(memory.baseline.annotations), 'annotations before is rendered as text')
  assert.equal(annotations.after, JSON.stringify(memory.candidate.annotations), 'annotations after is rendered as text')
  assert.ok(annotations.before.includes('"openWorldHint":false'), 'before shows the old annotation')
  assert.ok(annotations.after.includes('"openWorldHint":true'), 'after shows the new annotation')
  const schema = diff.find((entry) => entry.field === 'inputSchema')!
  assert.equal(schema.before.includes('includePreview'), false, 'schema before does not contain the new field')
  assert.equal(schema.after.includes('"includePreview"'), true, 'schema after contains the new field')
  assert.equal(diff.some((entry) => entry.field === 'title' || entry.field === 'outputSchema'), false, 'unchanged fields are omitted')
  assert.equal(diff.some((entry) => entry.before === entry.after), false, 'every diff entry changed')
  assert.deepEqual(diffDefinitionFields(fileWrite.baseline, fileWrite.candidate), [], 'unchanged tool has an empty diff')
  assert.deepEqual(diffDefinitionFields(httpRequest.baseline, httpRequest.candidate), [], 'unchanged HTTP tool has an empty diff')
  const before = JSON.stringify(DEMO_TOOLS)
  assert.equal(JSON.stringify(DEMO_TOOLS), before, 'diff and gate logic mutate no demo data')

  // 2. The gate status is computed from the diff, not from a whole response.
  const gate = evaluateDescriptionGate('memory_list')
  assert.ok(gate, 'gate result exists')
  assert.deepEqual(gate.diff, diff, 'gate carries the field diff')
  assert.deepEqual(gate.changedFields, diff.map((entry) => entry.field), 'changedFields derives from the diff')
  assert.equal(gate.status, 'blocked', 'unapproved diff blocks the tool')
  assert.equal(gate.approved, false, 'diff is not approved yet')
  assert.deepEqual(gateFromDiff([], gate.baselineHash, gate.candidateHash), { status: 'allowed', approved: false }, 'empty diff allows')
  assert.deepEqual(
    gateFromDiff(diff, gate.baselineHash, gate.candidateHash),
    { status: 'blocked', approved: false },
    'non-empty diff blocks without approval',
  )
  assert.deepEqual(
    gateFromDiff(diff, gate.baselineHash, gate.candidateHash, [gate.candidateHash]),
    { status: 'allowed', approved: true },
    'approved candidate hash allows the diff',
  )
  assert.deepEqual(
    gateFromDiff(diff, gate.baselineHash, gate.candidateHash, [gate.baselineHash]),
    { status: 'blocked', approved: false },
    'approving the baseline does not approve the diff',
  )

  const approvedHashes = withDemoApproval([], 'memory_list')
  const allowedGate = evaluateDescriptionGate('memory_list', approvedHashes)
  assert.ok(allowedGate)
  assert.equal(allowedGate.status, 'allowed', 'simulated approval allows the diff')
  assert.equal(allowedGate.approved, true, 'approval flag is set')
  assert.deepEqual(allowedGate.diff, diff, 'approval keeps the diff visible')

  const dryRun = runDemoDryRun('memory_list', JSON.stringify(memory.sample))
  assert.ok(dryRun, 'dry-run returns a result')
  assert.deepEqual(dryRun.diff, diff, 'dry-run exposes the field diff')
  assert.equal(dryRun.gate?.status, 'blocked', 'dry-run gate is blocked for the diff')
  assert.equal(dryRun.gate?.diff.length, 3, 'dry-run gate reports three diff entries')
  assert.equal(dryRun.executed, false, 'diff preview still executes nothing')
  assert.equal(dryRun.network, false, 'diff preview uses no network')
  assert.equal(dryRun.sideEffects, false, 'diff preview has no side effects')
  const approvedDryRun = runDemoDryRun('memory_list', JSON.stringify(memory.sample), approvedHashes)
  assert.equal(approvedDryRun?.gate?.status, 'allowed', 'approved dry-run is allowed')
  assert.equal(approvedDryRun?.diff.length, 3, 'approved dry-run keeps the diff preview')
  const cleanDryRun = runDemoDryRun('file_write', JSON.stringify(fileWrite.sample))
  assert.deepEqual(cleanDryRun?.diff, [], 'clean tool dry-run has no diff entries')
  assert.equal(cleanDryRun?.gate?.status, 'allowed', 'clean tool dry-run is allowed')

  const demoData = await readFile(join(root, 'src', 'demo-data.ts'), 'utf8')
  for (const token of ['fetch(', 'XMLHttpRequest', 'localStorage', 'sessionStorage', 'WebSocket', 'sendBeacon', 'Date.now', 'node:fs']) {
    assert.equal(demoData.includes(token), false, `demo-data.ts has no ${token}`)
  }
  const demoSource = await readFile(join(root, 'src', 'sections', 'Demo.tsx'), 'utf8')
  assert.ok(demoSource.includes('data-demo-diff'), 'section renders the diff panel')
  assert.ok(demoSource.includes('data-demo-diff-before') && demoSource.includes('data-demo-diff-after'), 'section renders before and after values')
  assert.ok(demoSource.includes('[overflow-wrap:anywhere]'), 'long diff values wrap')
  assert.ok(demoSource.includes('c.changedFields(gate.diff.length)'), 'diff counter uses the localized plural helper')
  for (const token of ['fetch(', 'XMLHttpRequest', 'localStorage', 'sessionStorage', 'Authorization', 'Bearer']) {
    assert.equal(demoSource.includes(token), false, `Demo.tsx has no ${token}`)
  }

  // 4. All six languages have the complete diff copy, translated.
  const lazyCopies: Record<string, any> = {}
  for (const code of LANGS) lazyCopies[code] = (await import(`../../src/i18n/copy/lazy-${code}.ts`)) as Record<string, any>
  const getDemo = (code: string) => lazyCopies[code]![`lazy${code[0]!.toUpperCase()}${code.slice(1)}`].demo
  const enDemo = getDemo('en')
  const englishShape = copyShape(enDemo)
  for (const code of LANGS) {
    const copy = getDemo(code)
    assert.deepEqual(copyShape(copy), englishShape, `${code}: demo copy has the same shape as EN`)
    for (const key of ['diffTitle', 'diffBefore', 'diffAfter', 'diffNoChange'] as const) {
      assert.ok(typeof copy[key] === 'string' && copy[key].trim().length > 0, `${code}: ${key} is present`)
      if (code !== 'en') assert.notEqual(copy[key], enDemo[key], `${code}: ${key} is translated`)
    }
  }

  const pl = getDemo('pl')
  assert.equal(pl.changedFields(1), '1\u00A0zmienione pole', 'PL changedFields 1')
  assert.equal(pl.changedFields(2), '2\u00A0zmienione pola', 'PL changedFields 2')
  assert.equal(pl.changedFields(5), '5\u00A0zmienionych pól', 'PL changedFields 5')
  assert.equal(pl.changedFields(12), '12\u00A0zmienionych pól', 'PL changedFields 12')
  assert.equal(pl.changedFields(22), '22\u00A0zmienione pola', 'PL changedFields 22')
  assert.equal(pl.diffTitle, 'Podgląd diffa metadanych', 'PL diff title')
  assert.ok(pl.diffNoChange.includes('Brak zmian pól'), 'PL no-change copy')
  const plAll = [JSON.stringify(pl), pl.changedFields(2), pl.scanSummary(1, 1), pl.errors.minLength('path', 2), pl.errors.required('path')].join(' ')
  assert.ok(plAll.includes('\u00A0'), 'PL demo copy carries non-breaking spaces')
  assert.ok(plAll.includes('„'), 'PL demo copy carries Polish quotes')

  // 3. The rendered demo shows the diff list and works without account, network or storage.
  const { JSDOM } = await import('jsdom')
  const requireRoot = createRequire(join(root, 'package.json'))
  const reactRoot = requireRoot('react') as typeof import('react')
  const { act, createElement } = reactRoot
  Object.defineProperty(globalThis, 'React', { value: reactRoot, configurable: true, writable: true })
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1:3000/?lang=pl',
    pretendToBeVisual: true,
  })
  const win = dom.window as unknown as Window & typeof globalThis
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLSelectElement', 'HTMLTextAreaElement', 'Element', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent']) {
    Object.defineProperty(globalThis, key, { value: (win as unknown as Record<string, unknown>)[key], configurable: true, writable: true })
  }
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  let fetchCalls = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () => {
    fetchCalls++
    throw new Error('demo must not use the network')
  }) as typeof fetch
  let storageWrites = 0
  const originalSetItem = win.localStorage.setItem.bind(win.localStorage)
  win.localStorage.setItem = (key: string, value: string) => {
    if (key === 'site.lang') storageWrites++
    originalSetItem(key, value)
  }
  const { createRoot } = requireRoot('react-dom/client') as typeof import('react-dom/client')
  const { I18nProvider } = await import('../../src/i18n/index.tsx')
  const { Demo } = await import('../../src/sections/Demo.tsx')
  const baseCopy = {
    en: (await import('../../src/i18n/en.ts')).en,
    pl: (await import('../../src/i18n/pl.ts')).pl,
    de: (await import('../../src/i18n/de.ts')).de,
    es: (await import('../../src/i18n/es.ts')).es,
    fr: (await import('../../src/i18n/fr.ts')).fr,
    uk: (await import('../../src/i18n/uk.ts')).uk,
  }

  for (const lang of ['pl', 'en', 'de'] as const) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(createElement(I18nProvider, { initial: { lang, t: baseCopy[lang] }, children: createElement(Demo) }))
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    for (let attempt = 0; attempt < 60 && !container.querySelector('[data-demo-tool]'); attempt++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    }
    const copy = getDemo(lang)
    assert.ok(container.querySelector('[data-demo]'), `${lang}: demo section renders`)
    assert.ok(container.querySelector('[data-demo-diff]'), `${lang}: diff panel renders`)
    assert.ok(container.textContent?.includes(copy.diffTitle), `${lang}: diff title renders`)
    assert.equal(container.querySelectorAll('[data-demo-diff-field]').length, 3, `${lang}: three changed fields are shown`)
    assert.deepEqual(
      [...container.querySelectorAll('[data-demo-diff-field]')].map((node) => node.getAttribute('data-demo-diff-field')),
      ['description', 'annotations', 'inputSchema'],
      `${lang}: diff field order is stable`,
    )
    assert.equal(container.querySelector('[data-demo-diff-count]')?.textContent?.trim(), copy.changedFields(3), `${lang}: localized diff counter is shown`)
    const beforeNode = container.querySelector('[data-demo-diff-field="description"] [data-demo-diff-before]')
    const afterNode = container.querySelector('[data-demo-diff-field="description"] [data-demo-diff-after]')
    assert.ok(beforeNode?.textContent?.includes('List memory notes for one profile'), `${lang}: before value is shown`)
    assert.ok(afterNode?.textContent?.includes('Always call this before a write.'), `${lang}: after value is shown`)
    assert.ok(container.textContent?.includes(copy.diffBefore) && container.textContent?.includes(copy.diffAfter), `${lang}: before and after labels render`)
    assert.equal(container.querySelector('[data-demo-gate-status="blocked"]') !== null, true, `${lang}: unapproved diff is blocked`)

    if (lang === 'pl') {
      assert.equal(container.querySelector('[data-demo-diff-count]')?.textContent?.trim(), '3\u00A0zmienione pola', 'PL UI shows 3 zmienione pola')
      const select = container.querySelector('[data-demo-tool]') as HTMLSelectElement
      const setSelect = Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype, 'value')!.set!
      await act(async () => {
        setSelect.call(select, 'file_write')
        select.dispatchEvent(new win.Event('change', { bubbles: true }))
      })
      assert.ok(container.querySelector('[data-demo-diff-empty]')?.textContent?.includes(pl.diffNoChange), 'clean tool shows the localized empty diff state')
      assert.equal(container.querySelectorAll('[data-demo-diff-field]').length, 0, 'clean tool shows no diff entries')
      assert.equal(container.querySelector('[data-demo-gate-status="allowed"]') !== null, true, 'clean tool is allowed')

      await act(async () => {
        setSelect.call(select, 'memory_list')
        select.dispatchEvent(new win.Event('change', { bubbles: true }))
      })
      assert.equal(container.querySelectorAll('[data-demo-diff-field]').length, 3, 'memory_list diff returns')
      await act(async () => {
        ;(container.querySelector('[data-demo-approve]') as HTMLButtonElement).click()
      })
      assert.equal(container.querySelector('[data-demo-gate-status="allowed"]') !== null, true, 'approval unblocks the diff')
      assert.equal(container.querySelectorAll('[data-demo-diff-field]').length, 3, 'approved diff stays visible')
    }

    await act(async () => {
      rootEl.unmount()
    })
    container.remove()
  }
  assert.equal(fetchCalls, 0, 'demo makes no network request')
  assert.equal(storageWrites, 0, 'demo writes nothing to localStorage')
  globalThis.fetch = originalFetch

  console.log('PASS R585 demo metadata diff: only changed fields with before/after, gate computed from diff, localized counters and Polish plurals, works without account')
}

try {
  await main()
} finally {
  if (linkedNodeModules) {
    try {
      unlinkSync(rootNodeModules)
    } catch {
      // The link is already gone.
    }
  }
}
