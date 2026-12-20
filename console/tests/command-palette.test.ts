/**
 * Console search (command palette) test.
 *
 * Covers the pure search helpers, then mounts the real CommandPalette and the
 * Cmd/Ctrl+K hook in jsdom: the shortcut opens the dialog, typing filters routes
 * and real registry tools, grouped results name their source, arrow keys and
 * Enter land on the right route address/tool/call, and a miss names the query
 * and offers the two nearest routes.
 *
 * Run from console/:
 *   npx tsx tests/command-palette.test.ts
 */
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { act, createElement, useState } from 'react'

import {
  buildPaletteResults,
  isPaletteShortcut,
  nearestPaletteRoutes,
  resolvePaletteTarget,
  type PaletteCall,
  type PaletteOption,
  type PaletteRoute,
  type PaletteTool,
} from '../src/lib/palette-search'

const ROUTES: PaletteRoute[] = [
  { id: 'overview', label: 'Overview', short: 'Home' },
  { id: 'costs', label: 'Costs', short: 'Spend' },
  { id: 'audit', label: 'Audit log', short: 'Log' },
  { id: 'mcp-catalog', label: 'MCP catalog', short: 'Tools' },
]
const TOOLS: PaletteTool[] = [
  { name: 'task_list', group: 'tasks', profiles: ['coding', 'orchestrator'], title: 'List tasks' },
  { name: 'cost_report', group: 'costs', profiles: ['ops', 'full'], title: 'Cost report' },
  { name: 'audit_export', group: 'audit', profiles: ['ops', 'full'], title: 'Export audit' },
]
const CALLS: PaletteCall[] = [
  { id: 'call-1', tool: 'task_list', ts: '2026-12-16T10:00:00.000Z' },
  { id: 'call-2', tool: 'cost_report', ts: '2026-12-16T09:00:00.000Z' },
]

// --- pure helpers -----------------------------------------------------------
assert.equal(isPaletteShortcut({ key: 'k', ctrlKey: true, metaKey: false, altKey: false }), true)
assert.equal(isPaletteShortcut({ key: 'K', ctrlKey: false, metaKey: true, altKey: false }), true)
assert.equal(isPaletteShortcut({ key: 'k', ctrlKey: true, metaKey: false, altKey: true }), false)
assert.equal(isPaletteShortcut({ key: 'k', ctrlKey: false, metaKey: false, altKey: false }), false)

const all = buildPaletteResults({ routes: ROUTES, tools: TOOLS, calls: CALLS }, '', 12)
assert.deepEqual(
  all.groups.map((group) => group.source),
  ['routes', 'tools', 'calls'],
)
assert.equal(all.totalMatches, ROUTES.length + TOOLS.length + CALLS.length)
const toolEntry = all.options.find((option) => option.kind === 'tool' && option.id === 'task_list')
assert.ok(toolEntry)
assert.equal(toolEntry.group, 'tasks')
assert.deepEqual(toolEntry.profiles, ['coding', 'orchestrator'])
const callEntry = all.options.find((option) => option.kind === 'call' && option.id === 'call-1')
assert.ok(callEntry)
assert.equal(callEntry.label, 'task_list')

const routeHit = buildPaletteResults({ routes: ROUTES, tools: TOOLS, calls: CALLS }, 'audyt')
assert.equal(routeHit.totalMatches, 0)
assert.equal(routeHit.suggestions.length, 2)
assert.ok(routeHit.suggestions.every((option) => option.kind === 'route'))
assert.equal(nearestPaletteRoutes(ROUTES, 'audyt', 2).length, 2)

const toolHit = buildPaletteResults({ routes: ROUTES, tools: TOOLS, calls: CALLS }, 'cost report')
assert.ok(toolHit.options.some((option) => option.kind === 'tool' && option.id === 'cost_report'))
const mixedHit = buildPaletteResults({ routes: ROUTES, tools: TOOLS, calls: CALLS }, 'cost')
assert.ok(mixedHit.options.some((option) => option.kind === 'route' && option.id === 'costs'))
assert.ok(mixedHit.options.some((option) => option.kind === 'tool' && option.id === 'cost_report'))

assert.deepEqual(resolvePaletteTarget({ kind: 'route', id: 'costs' }), { view: 'costs' })
assert.deepEqual(resolvePaletteTarget({ kind: 'tool', id: 'task_list' }), {
  view: 'mcp-catalog',
  entityId: 'task_list',
})
assert.deepEqual(resolvePaletteTarget({ kind: 'call', id: 'call-2' }), {
  view: 'audit',
  entityId: 'call-2',
})

// --- DOM: real component and shortcut hook ----------------------------------
const dom = new JSDOM(
  '<!doctype html><html lang="en"><body><button id="outside">outside</button><div id="root"></div></body></html>',
  { url: 'http://127.0.0.1:3000/?view=overview', pretendToBeVisual: true },
)
const win = dom.window as unknown as Window & typeof globalThis
const copy: Array<keyof typeof win> = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLTextAreaElement',
  'Element',
  'Node',
  'Event',
  'MouseEvent',
  'KeyboardEvent',
  'CustomEvent',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'MutationObserver',
]
for (const key of copy) {
  const value = (win as unknown as Record<string, unknown>)[key as string]
  Object.defineProperty(globalThis, key as string, { value, configurable: true, writable: true })
}
;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
win.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addListener: () => {},
  removeListener: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof win.matchMedia

const { createRoot } = await import('react-dom/client')
const { applyLang, loadLang, saveLang } = await import('../src/lib/i18n')
await loadLang('en')
saveLang('en')
applyLang('en')
const { CommandPalette } = await import('../src/components/CommandPalette')
const { usePaletteShortcut } = await import('../src/lib/use-palette-shortcut')

const selections: Array<{ option: PaletteOption; view: string; entityId?: string }> = []

function Harness() {
  const [open, setOpen] = useState(false)
  usePaletteShortcut(() => setOpen((current) => !current))
  return createElement(CommandPalette, {
    open,
    showKeys: false,
    routes: ROUTES,
    tools: TOOLS,
    calls: CALLS,
    onSelect: (option: PaletteOption) => {
      const target = resolvePaletteTarget(option)
      window.history.pushState(null, '', `?view=${encodeURIComponent(target.view)}`)
      selections.push({ option, view: target.view, entityId: target.entityId })
      setOpen(false)
    },
    onClose: () => setOpen(false),
  })
}

const host = win.document.getElementById('root') as HTMLElement
const root = createRoot(host)
await act(async () => {
  root.render(createElement(Harness))
})
const outside = win.document.getElementById('outside') as HTMLButtonElement

async function settle(ms = 15): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

function press(target: EventTarget, init: KeyboardEventInit): void {
  target.dispatchEvent(new win.KeyboardEvent('keydown', { bubbles: true, ...init }))
}

function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new win.Event('input', { bubbles: true }))
}

function dialog(): HTMLElement | null {
  return win.document.querySelector('[role="dialog"]')
}

function searchInput(): HTMLInputElement {
  return win.document.querySelector('[role="combobox"]') as HTMLInputElement
}

function optionButtons(): HTMLButtonElement[] {
  return Array.from(win.document.querySelectorAll<HTMLButtonElement>('[role="option"]'))
}

async function openWith(init: KeyboardEventInit): Promise<void> {
  await act(async () => {
    press(window, init)
  })
  await settle()
}

// 1. Ctrl+K opens the dialog, focuses the input and shows all three sources.
outside.focus()
await openWith({ key: 'k', ctrlKey: true })
assert.ok(dialog(), 'Ctrl+K must open the dialog')
assert.equal(dialog()?.getAttribute('aria-modal'), 'true')
assert.equal(dialog()?.getAttribute('aria-labelledby'), 'palette-dialog-title')
assert.equal(win.document.getElementById('palette-dialog-title')?.textContent?.trim(), 'Console search')
assert.equal(win.document.activeElement, searchInput(), 'focus must move into the search field')
const text = dialog()?.textContent ?? ''
assert.ok(text.includes('Routes'))
assert.ok(text.includes('Tools in the registry'))
assert.ok(text.includes('Recent calls'))
assert.ok(text.includes('task_list'))
assert.ok(text.includes('coding, orchestrator'), 'tool results show group and profile')
assert.ok(text.includes('cost_report'))

// 2. Filtering by routes and tools; Escape closes and restores focus.
await act(async () => {
  typeInto(searchInput(), 'cost')
})
await settle()
let visibleText = dialog()?.textContent ?? ''
assert.ok(visibleText.includes('Costs'), 'route match in current language')
assert.ok(visibleText.includes('cost_report'), 'tool match from the registry')
assert.ok(visibleText.includes('Tools in the registry'))
assert.equal(optionButtons().some((button) => button.textContent?.includes('task_list')), false)
assert.ok(searchInput().getAttribute('aria-activedescendant')?.startsWith('palette-option-'))
await act(async () => {
  press(searchInput(), { key: 'Escape' })
})
await settle()
assert.equal(dialog(), null, 'Escape must close the dialog')
assert.equal(win.document.activeElement, outside, 'focus returns to the previous element')

// 3. Cmd+K also opens; Enter on the first route goes to that route address.
await openWith({ key: 'k', metaKey: true })
await act(async () => {
  typeInto(searchInput(), 'audit')
})
await settle()
assert.ok(dialog()?.textContent?.includes('Audit log'))
assert.ok(dialog()?.textContent?.includes('audit_export'))
const beforeRoute = selections.length
await act(async () => {
  press(searchInput(), { key: 'Enter' })
})
await settle()
assert.equal(selections.length, beforeRoute + 1)
assert.equal(selections.at(-1)?.option.kind, 'route')
assert.equal(selections.at(-1)?.option.id, 'audit')
assert.equal(win.location.search, '?view=audit')
assert.equal(dialog(), null)

// 4. Selecting a tool opens its details route with the tool id.
await openWith({ key: 'k', ctrlKey: true })
await act(async () => {
  typeInto(searchInput(), 'cost_report')
})
await settle()
await act(async () => {
  press(searchInput(), { key: 'Enter' })
})
await settle()
assert.equal(selections.at(-1)?.option.kind, 'tool')
assert.equal(selections.at(-1)?.option.id, 'cost_report')
assert.equal(selections.at(-1)?.entityId, 'cost_report')
assert.equal(win.location.search, '?view=mcp-catalog')

// 5. Arrow keys pick a recent call and Enter opens that audit entry.
await openWith({ key: 'k', ctrlKey: true })
await act(async () => {
  typeInto(searchInput(), 'cost_report')
})
await settle()
const beforeCall = selections.length
const callIndex = optionButtons().findIndex((button) => button.id === 'palette-option-call:call-2')
assert.ok(callIndex >= 0, 'recent call appears in results')
await act(async () => {
  press(searchInput(), { key: 'ArrowDown' })
})
await settle()
assert.equal(
  searchInput().getAttribute('aria-activedescendant'),
  'palette-option-call:call-2',
  'ArrowDown moves the active option to the call',
)
await act(async () => {
  press(searchInput(), { key: 'Enter' })
})
await settle()
assert.equal(selections.length, beforeCall + 1)
assert.equal(selections.at(-1)?.option.kind, 'call')
assert.equal(selections.at(-1)?.entityId, 'call-2')
assert.equal(win.location.search, '?view=audit')

// 6. No hits states it and suggests the two nearest routes; Enter opens one.
await openWith({ key: 'k', ctrlKey: true })
await act(async () => {
  typeInto(searchInput(), 'zzzz')
})
await settle()
visibleText = dialog()?.textContent ?? ''
assert.ok(visibleText.includes('Nothing found for "zzzz".'), 'the miss is named explicitly')
assert.ok(visibleText.includes('Nearest routes:'))
assert.equal(optionButtons().length, 2, 'two nearest routes are offered')
const expectedNearest = nearestPaletteRoutes(ROUTES, 'zzzz', 2)[0]!
assert.ok(optionButtons()[0]?.textContent?.includes(expectedNearest.label))
await act(async () => {
  press(searchInput(), { key: 'Enter' })
})
await settle()
assert.equal(selections.at(-1)?.option.kind, 'route')
assert.equal(selections.at(-1)?.option.id, expectedNearest.id)
assert.equal(win.location.search, `?view=${expectedNearest.id}`)

await act(async () => {
  root.unmount()
})
console.log('command-palette: shortcut, grouping, filtering, keyboard routing and no-hit suggestions OK')
