/**
 * Headless screen check for a migrated route.
 *
 * The preview host and the loopback URL are closed to automated browsers here, so
 * this script renders the real route component in a DOM (jsdom), with the language
 * set to English, and writes the text the user would read to
 * `docs/proof-i18n/`. It also opens one dialog and dumps that.
 *
 *   npx tsx scripts/i18n-render.mts                 # every route listed below
 *   npx tsx scripts/i18n-render.mts DojoRunsView    # one route
 *
 * Limits: jsdom has no layout engine, so widths are set on the window and the
 * rendered tree is measured for text, not pixels. Overflow must still be checked
 * in a real browser.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

const WIDTHS = [1440, 375] as const

const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1:3000/',
  pretendToBeVisual: true,
})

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
  // `navigator` and `localStorage` exist as getters on the Node global object.
  Object.defineProperty(globalThis, key as string, { value, configurable: true, writable: true })
}
;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

class NoopObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): [] {
    return []
  }
}
;(globalThis as Record<string, unknown>).ResizeObserver = NoopObserver
;(globalThis as Record<string, unknown>).IntersectionObserver = NoopObserver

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

// The views talk to the console API with a relative path. This process proxies
// those calls to the running console, so the route renders real server data — the
// point of the run is that the server text and the view text are both English.
const BASE = process.env.I18N_RENDER_BASE ?? 'http://127.0.0.1:3001'
const realFetch = globalThis.fetch
let bearer = ''
try {
  const login = await realFetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential: process.env.I18N_RENDER_TOKEN ?? 'b6-live-token' }),
  })
  const payload = (await login.json()) as { sessionToken?: string }
  bearer = payload.sessionToken ?? ''
} catch {
  bearer = ''
}

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  if (url.startsWith('http')) return realFetch(input as RequestInfo, init)
  const headers = new Headers(init?.headers ?? {})
  if (bearer) headers.set('Authorization', `Bearer ${bearer}`)
  headers.set('X-MCP-Tab-Id', 'i18n-render')
  return realFetch(`${BASE}${url}`, { ...init, headers })
}) as typeof fetch

const { loadLang, saveLang, applyLang } = await import('../src/lib/i18n')
await loadLang('en')
saveLang('en')
applyLang('en')

const noop = (): void => {}

// Diacritics alone miss Polish words written without them ("W toku"), so the
// check also looks for the Polish words that appear in this console.
// Diacritics alone miss Polish words written without them ("W toku"), so the
// check also looks for Polish words that appear in this console.
// Diacritics alone miss Polish words written without them ("W toku"), so the
// check also looks for Polish words that appear in this console.
const POLISH_WORDS =
  /\b(serwer|serwera|poziomie|szablony|startowe|konsensus|rundy|cala|cała|flota|tylko|wybrana|odswiez|misji|misja|brak|wyliczono|kierunek|zadania|sukcesem|paragonem|wymaga|linii|bazowej|toku|anulowane|zawieszonych|kolejce|wolny|odczyt|przebieg|procesu|narzedzi|pamiec|poziom|metryka|ruszt|kolejka|uruchom|zatwierdz|odrzuc|wybierz|pokaz|wyswietl|zapisano|zaktualizowano|utworzono|dodano|usunieto|obliczanie|przeliczanie|pomiar|przepustowosc|skutecznosc|zadan|agenta|agentow|sciezki|sciezka|planu|etapow|nazwa|opisu|statusu|progu|limitu|budzetu)\b/i

const polish = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]|\b(brak|wyliczono|kierunek|sukcesem|paragonem|wymaga|linii|bazowej|toku|anulowane|zawieszonych|kolejce|wolny|odczyt)\b/i

async function renderOne(name: string, element: React.ReactElement, width: number): Promise<string> {
  win.innerWidth = width
  win.innerHeight = width === 375 ? 812 : 950
  const host = win.document.getElementById('root') as HTMLElement
  host.innerHTML = ''
  const root = createRoot(host)
  await act(async () => {
    root.render(element)
    await Promise.resolve()
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 600))
  })
  const text = (host.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
  const dialogs = host.querySelectorAll('[role="dialog"], dialog')
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  const summary = [
    `route: ${name}`,
    `language: ${win.document.documentElement.lang || 'en'}`,
    `viewport: ${width}px`,
    `nodes: ${host.querySelectorAll('*').length}`,
    `dialogs open: ${dialogs.length}`,
    `polish letters: ${(text.match(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g) ?? []).length}`,
    `polish lines: ${lines.filter((line) => polish.test(line)).length}`,
    `polish words: ${(text.match(POLISH_WORDS) ?? []).length}`,
  ].join('\n')
  await act(async () => {
    root.unmount()
  })
  return `${summary}\n\n--- rendered text ---\n${lines.join('\n')}\n`
}

const only = process.argv[2]
const outDir = 'docs/proof-i18n'
mkdirSync(outDir, { recursive: true })

const modules: Record<string, string> = {
  DojoRunsView: '../src/views/DojoRunsView',
  AgentCoordinationHubView: '../src/views/AgentCoordinationHubView',
  ProductMetricsView: '../src/views/ProductMetricsView',
  ProjectOrchestratorView: '../src/views/ProjectOrchestratorView',
  CostAttributionVaultView: '../src/views/CostAttributionVaultView',
  BatchRunnerView: '../src/views/BatchRunnerView',
  McpFleetOverviewView: '../src/views/McpFleetOverviewView',
  ApprovalsPoliciesView: '../src/views/ApprovalsPoliciesView',
  McpValueBoosterPanel: '../src/components/McpValueBoosterPanel',
  McpCatalogBridgeView: '../src/views/McpCatalogBridgeView',
  WorkspaceTasksView: '../src/views/WorkspaceTasksView',
  D3FactSkillGraph: '../src/components/D3FactSkillGraph',
  EphemeralMemorySweeperPanel: '../src/components/EphemeralMemorySweeperPanel',
  AgentProfiler: '../src/components/AgentProfiler',
  DojoMultimodalAndDriftPanel: '../src/components/DojoMultimodalAndDriftPanel',
}

const loaded: Record<string, Record<string, unknown>> = {}
for (const [key, spec] of Object.entries(modules)) {
  loaded[key] = (await import(spec)) as Record<string, unknown>
}

const cases: Array<{ name: string; module: string; component: string; props: Record<string, unknown>; modalButton?: string }> = [
  { name: 'dojo-runs', module: 'DojoRunsView', component: 'DojoRunsView', props: { initialRunId: null, refreshSignal: 0, onNavigate: noop } },
  { name: 'coordination-hub', module: 'AgentCoordinationHubView', component: 'AgentCoordinationHubView', props: { refreshSignal: 0, onNavigate: noop } },
  { name: 'product-metrics', module: 'ProductMetricsView', component: 'ProductMetricsView', props: { refreshSignal: 0 } },
  { name: 'project-orchestrator', module: 'ProjectOrchestratorView', component: 'ProjectOrchestratorView', props: { refreshSignal: 0, onNavigate: noop } },
  { name: 'cost-attribution', module: 'CostAttributionVaultView', component: 'AgentCostAttributionView', props: { refreshSignal: 0 } },
  { name: 'knowledge-vault', module: 'CostAttributionVaultView', component: 'KnowledgeVaultView', props: { refreshSignal: 0 } },
  { name: 'batch-runner', module: 'BatchRunnerView', component: 'BatchRunnerView', props: { refreshSignal: 0, onNavigate: noop } },
  { name: 'mcp-fleet', module: 'McpFleetOverviewView', component: 'McpFleetOverviewView', props: { refreshSignal: 0, onNavigate: noop } },
  { name: 'fleet-modal', module: 'McpFleetOverviewView', component: 'McpFleetOverviewView', props: { refreshSignal: 0, onNavigate: noop }, modalButton: 'Export the audit report' },
  { name: 'approvals', module: 'ApprovalsPoliciesView', component: 'ApprovalsPoliciesView', props: { refreshSignal: 0 } },
  { name: 'value-booster', module: 'McpValueBoosterPanel', component: 'McpValueBoosterPanel', props: { refreshSignal: 0 } },
  { name: 'catalog-bridge', module: 'McpCatalogBridgeView', component: 'McpCatalogBridgeView', props: { refreshSignal: 0, onNavigate: noop }, modalButton: 'Attach an external MCP server' },
  { name: 'workspace-tasks', module: 'WorkspaceTasksView', component: 'WorkspaceTasksView', props: { refreshSignal: 0, onNavigate: noop } },
  { name: 'd3-graph', module: 'D3FactSkillGraph', component: 'D3FactSkillGraph', props: { nodes: [], edges: [], mode: 'facts-skills', selectedRef: null, onSelectRef: noop, matchedRefSet: new Set(), matchedClusterRefSet: new Set(), matchedEdgeIdSet: new Set(), searchActive: false, kindColors: { skill: 'c1', memory: 'c2', trace: 'c3', reflection: 'c4', task: 'c5', goal: 'c6' } } },
  { name: 'sweeper', module: 'EphemeralMemorySweeperPanel', component: 'EphemeralMemorySweeperPanel', props: {} },
  { name: 'profiler', module: 'AgentProfiler', component: 'AgentProfiler', props: { initialRunId: null, refreshSignal: 0, onSelectRun: noop, onNavigate: noop } },
  { name: 'dojo-drift', module: 'DojoMultimodalAndDriftPanel', component: 'DojoMultimodalAndDriftPanel', props: { runs: [], selectedRunId: null, currentDraftPrompt: '', currentChosenSkill: '', currentAllowedGroups: [], refreshSignal: 0, onInjectGroundedPrompt: noop, onApplyReanchorToDojo: noop } },
]

for (const item of cases) {
  if (only && !item.name.includes(only) && !item.module.includes(only)) continue
  const component = loaded[item.module]?.[item.component] as React.ComponentType<Record<string, unknown>>
  if (!component) {
    process.stdout.write(`missing component ${item.module}.${item.component}\n`)
    continue
  }
  if (item.modalButton) {
    win.innerWidth = 1440
    const host = win.document.getElementById('root') as HTMLElement
    host.innerHTML = ''
    const root = createRoot(host)
    await act(async () => {
      root.render(createElement(component, item.props))
      await new Promise((resolve) => setTimeout(resolve, 600))
    })
    const button = [...host.querySelectorAll('button')].find((node) =>
      (node.textContent ?? '').toLowerCase().includes(item.modalButton!.toLowerCase()),
    )
    if (button) {
      await act(async () => {
        button.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
        await new Promise((resolve) => setTimeout(resolve, 500))
      })
    }
    const dialogs = host.querySelectorAll('[role="dialog"], dialog, [aria-modal="true"]')
    const dialogText = [...dialogs].map((node) => (node.textContent ?? '').trim()).join('\n---\n')
    const report = [
      `route: ${item.name}`,
      `modal opened by: ${item.modalButton}`,
      `button found: ${button ? 'yes' : 'no'}`,
      `dialogs open: ${dialogs.length}`,
      `polish letters: ${(dialogText.match(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g) ?? []).length}`,
      `polish words: ${(dialogText.match(POLISH_WORDS) ?? []).length}`,
      '',
      '--- modal text ---',
      dialogText,
      '',
    ].join('\n')
    writeFileSync(`${outDir}/render-${item.name}-modal-en-1440.txt`, report)
    process.stdout.write(`modal ${item.name}: button=${button ? 'yes' : 'no'} dialogs=${dialogs.length}\n`)
    await act(async () => {
      root.unmount()
    })
  }

  for (const width of WIDTHS) {
    const report = await renderOne(item.name, createElement(component, item.props), width)
    const file = `${outDir}/render-${item.name}-en-${width}.txt`
    writeFileSync(file, report)
    process.stdout.write(`${file}  ${report.split('\n').slice(0, 7).join(' | ')}\n`)
  }
}

