/**
 * Width and language proof for the operator console, measured in real Chromium.
 *
 * The jsdom render check (`i18n-render.mts`) reads text and cannot see layout, and
 * this machine has no Chromium libraries, so the numbers that matter live in CI.
 * This script boots the built console on a free port with an `AGENT_ENV_HOME`
 * outside the repository, signs in with the UI token, walks every navigation
 * section at 375, 768, 1024 and 1440 pixels in all six languages, and records:
 *
 *   - `document.documentElement.scrollWidth - window.innerWidth` per section,
 *   - the widest element that crosses the right edge, with a CSS path,
 *   - a screenshot per section, language and width,
 *   - the Polish letters and Polish-only words still visible in English,
 *   - layout defects the eye sees and the old overflow check missed: visible
 *     controls that overlap, localized headings/labels/buttons clipped with an
 *     ellipsis while the English text fits and there is no `title`, and
 *     sidebar/header controls that change height or wrap lines compared with
 *     English.
 *
 *   npx tsx scripts/i18n-widths.mts
 *   npx tsx scripts/i18n-widths.mts --widths=375,1440 --langs=en --routes=dojo,graph
 *
 * It writes `docs/proof-i18n/widths.md`, `docs/proof-i18n/shots/*.png` and
 * `docs/proof-i18n/widths-observed.json`. It exits non-zero when any section
 * overflows by one pixel or more, or when a single Polish letter or Polish word
 * is visible on a section in English. There is no budget and no exception: the
 * run is green only at zero.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, type Browser } from 'playwright-core'

interface Route {
  /** The `NavSection` id the sidebar button carries. */
  id: string
  /** The view that owns the section, repo-relative to `console/`. */
  file: string
}

// The navigation, in the order the sidebar shows it. `App.tsx` renders
// `NAV_ITEMS` and this list has to name the same sections; the run checks the
// sidebar count against it.
const ROUTES: Route[] = [
  { id: 'overview', file: 'src/views/OverviewView.tsx' },
  { id: 'product', file: 'src/views/ProductMetricsView.tsx' },
  { id: 'agent-efficiency', file: 'src/views/AgentEfficiencyHubView.tsx' },
  { id: 'agent-setup', file: 'src/views/AgentSetupAssistantView.tsx' },
  { id: 'agents', file: 'src/views/AgentControlCenterView.tsx' },
  { id: 'inference', file: 'src/views/InferenceProvidersView.tsx' },
  { id: 'workflows', file: 'src/views/WorkflowsRagView.tsx' },
  { id: 'prompts', file: 'src/views/PromptsProcessesView.tsx' },
  { id: 'mcp-catalog', file: 'src/views/McpCatalogBridgeView.tsx' },
  { id: 'mcp-fleet', file: 'src/views/McpFleetOverviewView.tsx' },
  { id: 'dojo', file: 'src/views/DojoRunsView.tsx' },
  { id: 'brainstorming', file: 'src/views/AgentBrainstormingView.tsx' },
  { id: 'coordination-hub', file: 'src/views/AgentCoordinationHubView.tsx' },
  { id: 'orchestrator', file: 'src/views/ProjectOrchestratorView.tsx' },
  { id: 'collaboration', file: 'src/views/AgentCollaborationView.tsx' },
  { id: 'interaction-log', file: 'src/views/AgentInteractionLogView.tsx' },
  { id: 'dojo-scheduler', file: 'src/views/DojoSchedulerView.tsx' },
  { id: 'timeline', file: 'src/views/AgentTimelineDebuggerView.tsx' },
  { id: 'batches', file: 'src/views/BatchRunnerView.tsx' },
  { id: 'approvals', file: 'src/views/ApprovalsPoliciesView.tsx' },
  { id: 'sandboxes', file: 'src/views/SecureSandboxesView.tsx' },
  { id: 'git', file: 'src/views/GitControlView.tsx' },
  { id: 'database', file: 'src/views/SqliteDatabaseView.tsx' },
  { id: 'automations', file: 'src/views/AutomationsBrowserView.tsx' },
  { id: 'skills-evals', file: 'src/views/SkillsEvalsView.tsx' },
  { id: 'skill-matrix', file: 'src/views/TeamSkillMatrixView.tsx' },
  { id: 'training', file: 'src/views/TrainingSessionsView.tsx' },
  { id: 'agent-ux-eval', file: 'src/views/AgentEvalView.tsx' },
  { id: 'quality', file: 'src/views/QualityView.tsx' },
  { id: 'learning', file: 'src/views/LearningView.tsx' },
  { id: 'search', file: 'src/views/SearchProbeView.tsx' },
  { id: 'feedback', file: 'src/views/FeedbackView.tsx' },
  { id: 'consents', file: 'src/views/ConsentsView.tsx' },
  { id: 'discovery', file: 'src/views/DiscoveryView.tsx' },
  { id: 'deliveries', file: 'src/views/DeliveriesView.tsx' },
  { id: 'call-health', file: 'src/views/CallHealthView.tsx' },
  { id: 'costs', file: 'src/views/CostsView.tsx' },
  { id: 'skills', file: 'src/views/SkillsGateView.tsx' },
  { id: 'audit', file: 'src/views/AuditView.tsx' },
  { id: 'heatmap', file: 'src/views/PerformanceHeatmapView.tsx' },
  { id: 'health', file: 'src/views/AgentHealthView.tsx' },
  { id: 'reflections', file: 'src/views/ReflectionsTracesView.tsx' },
  { id: 'graph', file: 'src/views/GraphMemoryView.tsx' },
  { id: 'memory-fusion', file: 'src/views/MemoryFusionView.tsx' },
  { id: 'workspace', file: 'src/views/WorkspaceTasksView.tsx' },
  { id: 'cloudflare', file: 'src/views/CloudflarePagesView.tsx' },
  { id: 'access', file: 'src/views/AccessSecretsView.tsx' },
  { id: 'optimization-journal', file: 'src/views/OptimizationJournalView.tsx' },
  { id: 'cost-attribution', file: 'src/views/CostAttributionVaultView.tsx' },
  { id: 'knowledge-vault', file: 'src/views/CostAttributionVaultView.tsx' },
]

const ALL_WIDTHS = [375, 768, 1024, 1440] as const
const ALL_LANGS = ['en', 'pl', 'de', 'es', 'uk', 'fr'] as const

const LETTERS = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g

/**
 * Polish words a screenshot can show without a single diacritic. The letter
 * count cannot see these, so the run looks for whole words instead.
 */
const POLISH_WORDS = new RegExp(
  '\\b(' +
    [
      'abym', 'aby', 'agenta', 'agentow', 'agentami', 'aktualnie', 'aktywny', 'aktywne',
      'analiza', 'analizy', 'analizuj', 'anulowano', 'anulowane', 'archiwum', 'automatycznie',
      'bedzie', 'bede', 'bezpieczenstwo', 'blad', 'bledy', 'brak', 'brana', 'bylo',
      'cala', 'caly', 'celu', 'celow', 'chce', 'chyba', 'ciezar', 'cos', 'czas', 'czasie',
      'czasow', 'czyli', 'dane', 'danych', 'dawaj', 'decyzja', 'decyzje', 'dla', 'dlaczego',
      'dluzej', 'dnia', 'dobre', 'dobrze', 'dodaj', 'dodano', 'dokument', 'dokumenty',
      'dostep', 'dostepne', 'druga', 'drugi', 'drzewo', 'dzialanie', 'dzialania', 'dzis',
      'elegancko', 'etapow', 'flota', 'floty', 'gotowe', 'gotowy', 'historia', 'historie',
      'idealnie', 'informacja', 'informacje', 'innych', 'jesli', 'jest', 'juz', 'kazdy',
      'kierunek', 'kilka', 'kolejce', 'kolejka', 'konsensus', 'kontekst', 'kontekstu',
      'krawedz', 'krawedzi', 'krok', 'kroki', 'ktore', 'ktorego', 'ktory', 'ktorych', 'ktos',
      'limitu', 'linii', 'lista', 'listy', 'mam', 'mapa', 'mapy', 'masz', 'metryka',
      'metryki', 'mial', 'miejsce', 'miesiac', 'misji', 'misja', 'modelu', 'mozna', 'mozliwe',
      'musi', 'musza', 'najlepszy', 'napisane', 'narzedzi', 'narzedzia', 'nastepnie',
      'nazwa', 'nazwy', 'nic', 'nie', 'niej', 'nowa', 'nowe', 'nowy', 'obu', 'ocena',
      'odczyt', 'odczytu', 'odepnij', 'odrzuc', 'odswiez', 'oferty', 'okno', 'opcja', 'opcje',
      'opis', 'opisu', 'ostania', 'ostatni', 'ostatnie', 'panelu', 'pamiec', 'pamieci',
      'paragonem', 'pewne', 'planu', 'planow', 'pliku', 'plikow', 'pobierz', 'podejscie',
      'podglad', 'podsumowanie', 'pokaz', 'pokazuje', 'pole', 'pola', 'polaczenie',
      'pomiar', 'pomocy', 'ponownie', 'popraw', 'potem', 'potrzebne', 'powod', 'powrot',
      'poziom', 'poziomie', 'poziomy', 'praca', 'prace', 'pracuje', 'prawda', 'prawidlowo',
      'proba', 'proby', 'proces', 'procesu', 'procesy', 'przebieg', 'przebiegi',
      'przeciagaj', 'przed', 'przekonany', 'przeliczanie', 'przepustowosc', 'przeszlo',
      'przez', 'przy', 'przypnij', 'przywrocono', 'punkt', 'punkty', 'razem', 'recznie',
      'rekomendacja', 'robota', 'rok', 'roku', 'rozne', 'roznica', 'rozwiazanie',
      'ruch', 'ruszt', 'rytm', 'sa', 'sama', 'serwer', 'serwera', 'serwery', 'sesji',
      'skad', 'skalowanie', 'sklad', 'skutecznosc', 'sledzenie', 'spadek', 'sposob',
      'sprawdz', 'sprezyst', 'srednia', 'stan', 'stanu', 'stary', 'strona', 'strojenie',
      'sukces', 'sukcesem', 'suma', 'swoje', 'szybciej', 'szablony', 'szczegoly', 'szukaj',
      'sciaga', 'sciezka', 'sciezki', 'tablica', 'tabela', 'tabele', 'tak', 'takze',
      'tam', 'tego', 'tej', 'teraz', 'toku', 'trasa', 'trasy', 'trwale',
      'trzeba', 'trzy', 'tryb', 'twoje', 'tylko', 'tytul', 'uczyc', 'udalo', 'ukryj',
      'ulepszenie', 'uruchom', 'ustaw', 'ustawienia', 'uwolnij', 'uwaga', 'warto',
      'wartosc', 'wartosci', 'wezel', 'wezla', 'wezly', 'widac', 'widok', 'wiec',
      'wiecej', 'wlasnie', 'wlacz', 'wolny', 'wpis', 'wpisy', 'wraca', 'wskaznik',
      'wszystkie', 'wszystkich', 'wybierz', 'wybrana', 'wybrane', 'wykonaj', 'wykonane',
      'wylacz', 'wymaga', 'wymagane', 'wynik', 'wyniki', 'wyniku', 'wyslij', 'wyswietl',
      'wyliczono', 'zadan', 'zadania', 'zadanie', 'zadaniami', 'zagrozenie', 'zaktualizowano',
      'zamknij', 'zapisz', 'zapisano', 'zawartosc', 'zawieszonych', 'zbadaj', 'zdarzenie',
      'zdarzenia', 'zeby', 'zeby', 'zgodnie', 'zielony', 'zestaw', 'zestawy', 'zostal',
      'zostanie', 'zostaly', 'zrobione', 'zwiazane', 'zwiekszenie', 'zwrot',
    ].join('|') +
    ')\\b',
  'gi',
)

const WIDTHS = pickNumbers('--widths=', ALL_WIDTHS)
const LANGS = pickStrings('--langs=', ALL_LANGS)
const ONLY_ROUTES = pickStrings('--routes=', [])

const consoleRoot = resolve(import.meta.dirname, '..')

/**
 * Every Polish word the catalog holds, minus the ones English also uses. The
 * list is generated from the Polish values, so a new Polish string brings its
 * words with it and the gate cannot fall behind the interface.
 */
const CATALOG_POLISH_WORDS = new RegExp(
  '\\b(' +
    (
      JSON.parse(readFileSync(join(consoleRoot, 'scripts/i18n-pl-words.json'), 'utf8')) as {
        words: string[]
      }
    ).words
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|') +
    ')\\b',
  'gi',
)
const proofDir = join(consoleRoot, 'docs/proof-i18n')
const shotsDir = join(proofDir, 'shots')
const tablePath = join(proofDir, 'widths.md')
const observedPath = join(proofDir, 'widths-observed.json')
const stringsDir = join(proofDir, 'english-text')

interface Measurement {
  route: string
  width: number
  lang: string
  overflow: number
  culprit: string
  polishLetters: number
  polishWords: number
  polishSample: string
  shot: string
  layoutIssues: string[]
}

interface QaControl {
  path: string
  text: string
  h: number
  lines: number
  clipX: boolean
  clipY: boolean
  chrome: boolean
}

interface QaLabel {
  path: string
  text: string
  clipped: boolean
  hasTitle: boolean
}

interface QaView {
  controls: QaControl[]
  labels: QaLabel[]
  overlaps: Array<{ a: string; b: string }>
}

const QA_SOURCE = `(() => {
  const visible = (el) => {
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
    const r = el.getBoundingClientRect()
    // Off-screen elements (the closed mobile drawer sits at a negative x) are
    // not on screen; a 1px border sliver does not count.
    if (r.width <= 0 || r.height <= 0 || r.right <= 1 || r.left < -1 || r.left >= window.innerWidth) return false
    // Below the desktop breakpoint the navigation lives in a closed drawer.
    if (window.innerWidth < 1024 && el.closest('aside')) return false
    return true
  }
  // The rectangle a person actually sees: the element box cut by every
  // ancestor that scrolls or clips. A nav button scrolled behind the sidebar
  // footer is clipped by the nav, so it does not count as an overlap.
  const shownRect = (el) => {
    const r = el.getBoundingClientRect()
    let left = r.left, top = r.top, right = r.right, bottom = r.bottom
    let n = el.parentElement
    while (n && n !== document.documentElement) {
      const s = getComputedStyle(n)
      const nr = n.getBoundingClientRect()
      const cx = s.overflowX !== 'visible'
      const cy = s.overflowY !== 'visible'
      if (cx) { left = Math.max(left, nr.left); right = Math.min(right, nr.right) }
      if (cy) { top = Math.max(top, nr.top); bottom = Math.min(bottom, nr.bottom) }
      n = n.parentElement
    }
    return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
  }
  const pathOf = (el) => {
    const parts = []
    let n = el
    while (n && n !== document.body && parts.length < 8) {
      const p = n.parentElement
      if (!p) break
      parts.unshift(Array.prototype.indexOf.call(p.children, n))
      n = p
    }
    return parts.join('.')
  }
  const textOf = (el) => (el.innerText || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim()
  const textLines = (el) => {
    const range = document.createRange()
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let lines = 0, lastTop = -999
    while (walker.nextNode()) {
      const node = walker.currentNode
      if (!node.textContent || !node.textContent.trim()) continue
      range.selectNodeContents(node)
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width < 1 || rect.height < 1) continue
        if (Math.abs(rect.top - lastTop) > 4) { lines += 1; lastTop = rect.top }
      }
    }
    return lines
  }
  const controls = []
  const controlEls = Array.from(document.body.querySelectorAll('button,a,input,select,textarea,[role="button"],[role="tab"],[role="radio"]'))
    .filter((el) => !el.closest('svg') && visible(el))
    .filter((el) => shownRect(el).width > 0 && shownRect(el).height > 0)
  for (const el of controlEls) {
    const s = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    const tag = el.tagName.toLowerCase()
    const isInput = tag === 'input' || tag === 'textarea' || tag === 'select'
    controls.push({
      path: pathOf(el),
      text: isInput ? (el.getAttribute('aria-label') || el.getAttribute('placeholder') || '') : textOf(el).slice(0, 70),
      h: Math.round(r.height),
      lines: isInput ? 1 : textLines(el),
      clipX: el.scrollWidth - el.clientWidth > 1 && (s.overflowX === 'hidden' || s.overflowX === 'clip'),
      clipY: el.scrollHeight - el.clientHeight > 1 && (s.overflowY === 'hidden' || s.overflowY === 'clip'),
      chrome: Boolean(el.closest('aside, header')),
    })
  }
  const overlaps = []
  const rects = controlEls.map((el) => shownRect(el))
  for (let i = 0; i < controlEls.length; i++) {
    const a = controlEls[i], ra = rects[i]
    for (let j = i + 1; j < controlEls.length; j++) {
      const b = controlEls[j], rb = rects[j]
      if (a.contains(b) || b.contains(a)) continue
      const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left)
      const iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top)
      if (ix > 3 && iy > 3) overlaps.push({ a: pathOf(a) + ' [' + textOf(a).slice(0, 40) + ']', b: pathOf(b) + ' [' + textOf(b).slice(0, 40) + ']' })
    }
  }
  const labels = []
  for (const el of Array.from(document.body.querySelectorAll('h1,h2,h3,h4,label,th,td,p,span,button,a,strong,div,li,summary'))) {
    if (el.closest('svg,script,style,noscript,template,[data-i18n-skip]')) continue
    if (!visible(el)) continue
    const s = getComputedStyle(el)
    const text = textOf(el)
    if (!text) continue
    const clipped = s.textOverflow === 'ellipsis' && (s.overflowX === 'hidden' || s.overflowX === 'clip') && el.scrollWidth - el.clientWidth > 1
    let hasTitle = false
    let n = el
    for (let hops = 0; n && hops < 4; hops += 1) {
      if (n.hasAttribute && n.hasAttribute('title')) { hasTitle = true; break }
      n = n.parentElement
    }
    labels.push({ path: pathOf(el), text: text.slice(0, 80), clipped, hasTitle })
  }
  return { controls, labels, overlaps }
})()`

function pickStrings(flag: string, fallback: readonly string[]): string[] {
  const arg = process.argv.find((value) => value.startsWith(flag))
  if (!arg) return [...fallback]
  const list = arg.slice(flag.length).split(',').map((value) => value.trim()).filter(Boolean)
  return list.length > 0 ? list : [...fallback]
}

function pickNumbers(flag: string, fallback: readonly number[]): number[] {
  return pickStrings(flag, fallback.map(String)).map((value) => Number.parseInt(value, 10))
}

/** The Chromium the Playwright cache holds. */
function findChromium(): string {
  const named = process.env.I18N_WIDTHS_BROWSER ?? process.env.AGENT_ENV_BROWSER
  if (named && existsSync(named)) return named
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache/ms-playwright')
  if (existsSync(cache)) {
    const builds = readdirSync(cache).sort().reverse()
    // The headless shell is what Playwright itself drives headless, so it comes
    // first; the full browser is the fallback for a machine that has only that.
    const candidates: string[] = []
    for (const build of builds.filter((name) => name.startsWith('chromium_headless_shell-'))) {
      candidates.push(join(cache, build, 'chrome-linux/headless_shell'))
    }
    for (const build of builds.filter((name) => name.startsWith('chromium-'))) {
      candidates.push(join(cache, build, 'chrome-linux/chrome'))
    }
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate
    }
  }
  throw new Error(
    `No Chromium found. Set I18N_WIDTHS_BROWSER, or install it with\n` +
      `  npx playwright@1.56.1 install --with-deps chromium\n` +
      `Looked in ${cache}.`,
  )
}

function freePort(): Promise<number> {
  return new Promise((accept, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => accept(port))
    })
  })
}

async function waitForServer(base: string, deadlineMs: number): Promise<void> {
  const stop = Date.now() + deadlineMs
  let last = 'no answer'
  while (Date.now() < stop) {
    try {
      const answer = await fetch(`${base}/api/auth/status`)
      if (answer.ok) return
      last = `HTTP ${answer.status}`
    } catch (error) {
      last = error instanceof Error ? error.message : String(error)
    }
    await new Promise((done) => setTimeout(done, 500))
  }
  throw new Error(`The console did not answer on ${base} within ${deadlineMs} ms (${last}).`)
}

function buildConsole(): void {
  const built = spawnSync('npm', ['run', 'build'], {
    cwd: consoleRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (built.status !== 0) throw new Error('npm run build failed, so there is no bundle to measure.')
}

function stopServer(server: ChildProcess | null): void {
  if (server && !server.killed) {
    server.kill('SIGTERM')
    setTimeout(() => {
      if (!server.killed) server.kill('SIGKILL')
    }, 2000).unref()
  }
}

/**
 * The measurement runs inside the page, so it travels as source text: a
 * TypeScript function would be compiled with helpers the page does not define.
 * It answers how far the document scrolls past the viewport and names the widest
 * element that crosses the right edge without a scroll container clipping it.
 */
const MEASURE_SOURCE = `(() => {
  const viewport = window.innerWidth
  const documentElement = document.documentElement
  const overflow = Math.round(Math.max(documentElement.scrollWidth, document.body.scrollWidth) - viewport)
  const clips = (element) => {
    let node = element.parentElement
    while (node) {
      const overflowX = window.getComputedStyle(node).overflowX
      if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'hidden') return true
      node = node.parentElement
    }
    return false
  }
  const describe = (element) => {
    const parts = []
    let node = element
    while (node && node !== document.body && parts.length < 4) {
      const tag = node.tagName.toLowerCase()
      const id = node.id ? '#' + node.id : ''
      const classes = Array.from(node.classList).slice(0, 2).map((name) => '.' + name).join('')
      parts.unshift(tag + id + classes)
      node = node.parentElement
    }
    return parts.join(' > ')
  }
  let culprit = ''
  let widest = 0
  for (const element of Array.from(document.body.querySelectorAll('*'))) {
    const rect = element.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) continue
    const past = rect.right - viewport
    if (past <= 0.5 || past <= widest) continue
    if (clips(element)) continue
    widest = past
    culprit = describe(element) + ' (+' + Math.round(past) + 'px, width ' + Math.round(rect.width) + 'px)'
  }
  return { overflow, culprit }
})()`

/**
 * The English check reads what a person can read: the painted text plus the
 * labels a screen reader or a tooltip would speak. An `aria-label` in Polish is
 * Polish in the interface even when no pixel of it is text.
 */
const STRINGS_SOURCE = `(() => {
  const visible = (element) => {
    const rect = element.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return false
    const style = window.getComputedStyle(element)
    return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0'
  }
  const out = []
  // Text the server sends (a tool title, a tool description) is data, not
  // interface copy: it stays English in every language by contract, so a word
  // it shares with Polish must not read as a leak. Such a subtree is marked
  // with data-i18n-skip and left out of both the text and the attributes.
  const skipped = (element) => Boolean(element && element.closest('[data-i18n-skip]'))
  for (const element of Array.from(document.body.querySelectorAll('[aria-label],[title],[placeholder],[alt]'))) {
    if (!visible(element) || skipped(element)) continue
    for (const name of ['aria-label', 'title', 'placeholder', 'alt']) {
      const value = element.getAttribute(name)
      if (value && value.trim()) out.push(name + ': ' + value)
    }
  }
  const parts = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    const parent = node.parentElement
    if (!parent || skipped(parent) || !visible(parent)) continue
    // innerText never reads a script or a style body; the walker must skip them too.
    if (parent.closest('script,style,noscript,template')) continue
    // A select renders only the chosen option, so the rest of its text is not
    // on screen either.
    if (parent.closest('option,optgroup,datalist')) continue
    // A textarea paints its value, never the text node inside it.
    if (parent.closest('textarea')) continue
    if (node.textContent && node.textContent.trim()) parts.push(node.textContent.trim())
  }
  return { text: parts.join('\\n'), attributes: out.join('\\n') }
})()`

interface PageMeasurement {
  overflow: number
  culprit: string
}

async function signIn(page: import('playwright-core').Page, base: string, lang: string, token: string) {
  await page.goto(`${base}/?lang=${lang}&view=overview`, { waitUntil: 'domcontentloaded' })
  const passcode = page.locator('#auth-credential')
  const navigation = page.locator('[data-nav-id]')
  const pageText = async (): Promise<string> =>
    (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').trim().slice(0, 600)
  // The form is React: `domcontentloaded` fires before it exists, so wait for
  // the form or the navigation, whichever this page shows. Never reload here:
  // a retry would hide the first failed sign-in instead of reporting it.
  try {
    await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'visible', timeout: 20_000 })
  } catch (error) {
    throw new Error(`Sign-in in ${lang} showed neither the form nor the console: ${await pageText()}`, { cause: error })
  }
  if ((await passcode.count()) > 0) {
    await passcode.fill(token)
    const confirm = page.locator('#auth-confirm')
    if ((await confirm.count()) > 0) await confirm.fill(token)
    // Enter submits the form in place. A click makes Playwright wait for a
    // navigation the single-page app never starts.
    await passcode.press('Enter')
  }
  try {
    await navigation.first().waitFor({ state: 'visible', timeout: 20_000 })
  } catch (error) {
    throw new Error(`Sign-in in ${lang} did not reach the console: ${await pageText()}`, { cause: error })
  }
}

/** The first Polish words on a page, so a failure names what to translate. */
function polishSample(text: string): string {
  const seen: string[] = []
  for (const match of text.matchAll(new RegExp(CATALOG_POLISH_WORDS.source, 'gi'))) {
    const word = match[0]
    if (seen.includes(word)) continue
    seen.push(word)
    if (seen.length === 6) break
  }
  return seen.join(', ')
}

function renderTable(rows: Measurement[], notes: string[]): string {
  const lines: string[] = []
  lines.push('# Console widths, measured in Chromium', '')
  lines.push(
    'Every navigation section of the operator console, at four widths and in six',
    'languages, rendered in real Chromium. The run boots the built console on a free',
    'port with an `AGENT_ENV_HOME` outside the repository and signs in with the UI',
    'token. It repeats with:',
    '',
    '```',
    'npx tsx scripts/i18n-widths.mts',
    '```',
    '',
    '`overflow` is `document.documentElement.scrollWidth - window.innerWidth`, rounded.',
    '`culprit` is the widest element that crosses the right edge and',
    'that no scroll container clips.',
    '',
  )
  lines.push(...notes, '')
  lines.push(`| Route | Width | Language | Overflow px | Culprit |`, '| --- | ---: | --- | ---: | --- |')
  for (const row of rows) {
    lines.push(
      `| \`${row.route}\` | ${row.width} | ${row.lang} | ${row.overflow} | ${row.culprit || '—'} |`,
    )
  }
  lines.push('')
  lines.push('## Polish text still visible in English', '')
  const byRoute = new Map<string, { letters: number; words: number }>()
  for (const row of rows) {
    if (row.lang !== 'en') continue
    const seen = byRoute.get(row.route) ?? { letters: 0, words: 0 }
    byRoute.set(row.route, {
      letters: Math.max(seen.letters, row.polishLetters),
      words: Math.max(seen.words, row.polishWords),
    })
  }
  const dirty = [...byRoute.entries()].filter(([, counts]) => counts.letters > 0 || counts.words > 0)
  if (dirty.length === 0) {
    lines.push('None. Every route reads English end to end.', '')
  } else {
    lines.push('| Route | Polish letters | Polish words |', '| --- | ---: | ---: |')
    for (const [route, counts] of dirty.sort()) {
      lines.push(`| \`${route}\` | ${counts.letters} | ${counts.words} |`)
    }
    lines.push('')
  }
  const layoutRows = rows.filter((row) => row.layoutIssues.length > 0)
  lines.push('## Layout QA', '')
  lines.push(
    'Each view is also checked against English for three defects: two visible',
    'controls overlapping, a localized label or heading cut with an ellipsis where',
    'the English text fits (and no `title` tooltip exists), and a sidebar or header',
    'control that grows in height because the translation wraps to more lines.',
    'Overlap uses the rectangle cut by clipping ancestors, so a nav item scrolled',
    'behind the sidebar footer does not count.',
    '',
  )
  if (layoutRows.length === 0) {
    lines.push('None. No overlap, no language-specific ellipsis clip, no chrome height growth.', '')
  } else {
    lines.push('| Route | Width | Language | Finding |', '| --- | ---: | --- | --- |')
    for (const row of layoutRows) {
      for (const issue of row.layoutIssues) lines.push(`| \`${row.route}\` | ${row.width} | ${row.lang} | ${issue.replace(/\|/g, '\\|')} |`)
    }
    lines.push('')
  }
  lines.push('Screenshots: `docs/proof-i18n/shots/<route>-<lang>-<width>.png`.', '')
  return lines.join('\n')
}

async function main(): Promise<void> {
  mkdirSync(shotsDir, { recursive: true })
  mkdirSync(stringsDir, { recursive: true })
  if (!existsSync(join(consoleRoot, 'dist/index.html'))) buildConsole()

  const token = `widths-${Math.random().toString(36).slice(2, 10)}`
  const home = join(
    tmpdir(),
    `console-widths-${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
  )
  mkdirSync(home, { recursive: true })
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`

  let server: ChildProcess | null = null
  let browser: Browser | null = null
  const rows: Measurement[] = []
  const notes: string[] = []
  // English is the layout baseline for the other five languages. Each entry
  // holds the controls and ellipsis candidates of one route and width.
  const baseline = new Map<string, QaView>()

  try {
    const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
    server = spawn(join(consoleRoot, 'node_modules/.bin', tsx), ['server.ts'], {
      cwd: consoleRoot,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        AGENT_ENV_HOME: home,
        AGENT_ENV_UI_TOKEN: token,
        AGENT_ENV_DEMO: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const log: string[] = []
    server.stdout?.on('data', (chunk) => log.push(String(chunk)))
    server.stderr?.on('data', (chunk) => log.push(String(chunk)))

    try {
      await waitForServer(base, 60_000)
    } catch (error) {
      throw new Error(`${(error as Error).message}\nServer output:\n${log.join('').slice(-4000)}`)
    }

    const executablePath = findChromium()
    // A container without user namespaces needs `--no-sandbox`; CI lifts the
    // AppArmor restriction instead, so that flag stays out of the default run.
    const extraArgs = (process.env.I18N_WIDTHS_ARGS ?? '').split(' ').filter(Boolean)
    browser = await chromium.launch({ executablePath, args: extraArgs })
    const version = browser.version()
    notes.push(
      `Run of ${new Date().toISOString()}: ${ROUTES.length} routes x ${WIDTHS.join('/')} px x ${LANGS.join('/')}` +
        ` in Chromium ${version}.`,
    )

    const measuredRoutes = ONLY_ROUTES.length > 0 ? ROUTES.filter((route) => ONLY_ROUTES.includes(route.id)) : ROUTES

    for (const lang of LANGS) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 950 }, deviceScaleFactor: 1 })
      const page = await context.newPage()
      await signIn(page, base, lang, token)

      const navCount = await page.locator('[data-nav-id]').count()
      if (navCount !== ROUTES.length) {
        notes.push(
          `WARNING: the sidebar shows ${navCount} sections but this script lists ${ROUTES.length}.` +
            ' The extra or missing section is not measured.',
        )
      }

      for (const route of measuredRoutes) {
        // The section is picked while the sidebar is open: a narrow viewport
        // folds it into a drawer, so the viewport shrinks after the click. The
        // click itself is a plain DOM click, because the desktop sidebar and the
        // drawer hold a copy of every button and only one copy is painted.
        await page.setViewportSize({ width: 1440, height: 950 })
        const button = page.locator(`[data-nav-id="${route.id}"]`).first()
        await button.evaluate((element) => (element as HTMLElement).click())
        // No `networkidle` wait: the console keeps a server-sent event stream
        // open for the whole session, so the network is never idle.
        await page.waitForTimeout(400)

        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 950 })
          await page.waitForTimeout(180)

          const measured = (await page.evaluate(MEASURE_SOURCE)) as PageMeasurement
          const qa = (await page.evaluate(QA_SOURCE)) as QaView
          const layoutIssues: string[] = []
          const key = `${route.id}:${width}`
          if (lang === 'en') baseline.set(key, qa)
          else {
            const en = baseline.get(key)
            if (en) {
              const enControl = new Map(en.controls.map((c) => [c.path, c]))
              const enLabel = new Map(en.labels.map((l) => [l.path, l]))
              for (const c of qa.controls) {
                const e = enControl.get(c.path)
                if (!e || !c.chrome || !e.chrome) continue
                if (c.lines > e.lines && c.h - e.h >= 8) {
                  layoutIssues.push(`control grows ${e.h}->${c.h}px (${e.lines}->${c.lines} lines): ${c.text}`)
                }
              }
              for (const l of qa.labels) {
                const e = enLabel.get(l.path)
                if (!e || !l.clipped || l.hasTitle || e.clipped) continue
                // Data that is the same string in every language (tool names,
                // ids) is not a translation defect.
                if (e.text === l.text) continue
                layoutIssues.push(`text clipped with ellipsis (EN fits): ${l.text}`)
              }
            }
            for (const o of qa.overlaps) {
              const seen = en ? en.overlaps.some((eo) =>
                (eo.a === o.a && eo.b === o.b) || (eo.a === o.b && eo.b === o.a),
              ) : false
              if (!seen) layoutIssues.push(`controls overlap: ${o.a} || ${o.b}`)
            }
          }
          if (lang === 'en' && qa.overlaps.length > 0) {
            for (const o of qa.overlaps) layoutIssues.push(`controls overlap: ${o.a} || ${o.b}`)
          }
          const strings = (await page.evaluate(STRINGS_SOURCE)) as { text: string; attributes: string }
          const readable = `${strings.text}\n${strings.attributes}`
          if (lang === 'en') writeFileSync(join(stringsDir, `${route.id}-${width}.txt`), readable)
          const shot = join(shotsDir, `${route.id}-${lang}-${width}.png`)
          await page.screenshot({ path: shot, animations: 'disabled' })

          rows.push({
            route: route.id,
            width,
            lang,
            overflow: measured.overflow,
            culprit: measured.culprit,
            polishLetters: (readable.match(LETTERS) ?? []).length,
            polishWords:
              (readable.match(POLISH_WORDS) ?? []).length + (readable.match(CATALOG_POLISH_WORDS) ?? []).length,
            polishSample: polishSample(readable),
            shot: `shots/${route.id}-${lang}-${width}.png`,
            layoutIssues,
          })
          const row = rows[rows.length - 1]!
          process.stdout.write(
            `${lang} ${String(width).padStart(4)} ${route.id.padEnd(20)} overflow ${String(row.overflow).padStart(4)}px` +
              `  pl-letters ${String(row.polishLetters).padStart(4)}  pl-words ${String(row.polishWords).padStart(3)}\n`,
          )
        }
      }
      await context.close()
    }
  } finally {
    await browser?.close().catch(() => {})
    stopServer(server)
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }

  const overflow = rows.filter((row) => row.overflow > 0)
  const layoutRows = rows.filter((row) => row.layoutIssues.length > 0)
  const layoutTotal = layoutRows.reduce((sum, row) => sum + row.layoutIssues.length, 0)
  const englishRows = rows.filter((row) => row.lang === 'en')
  const polishLettersInEnglish = englishRows.reduce((sum, row) => sum + row.polishLetters, 0)
  const polishWordsInEnglish = englishRows.reduce((sum, row) => sum + row.polishWords, 0)
  const cleanRoutes = [...new Set(englishRows.filter((row) => row.polishLetters === 0 && row.polishWords === 0).map((row) => row.route))]
  const dirtyRoutes = [...new Set(englishRows.filter((row) => row.polishLetters > 0 || row.polishWords > 0).map((row) => row.route))]

  notes.push(
    '',
    `Overflow: **${overflow.length}** of ${rows.length} measurements read over 0 px.`,
    `Polish in English: **${polishWordsInEnglish}** Polish words and **${polishLettersInEnglish}** letters on ${dirtyRoutes.length} routes` +
      ` (${cleanRoutes.length} routes read clean).`,
    `Layout QA: **${layoutTotal}** findings on ${layoutRows.length} of ${rows.length} views` +
      ` (${rows.length * 3} checks: overlap, clipped label, chrome height).`,
  )

  writeFileSync(tablePath, renderTable(rows, notes))
  writeFileSync(
    observedPath,
    `${JSON.stringify({ measuredAt: new Date().toISOString(), rows: rows.length, overflow: overflow.length, polishLettersInEnglish, polishWordsInEnglish, cleanRoutes, dirtyRoutes, layoutFindings: layoutTotal, layoutRows: layoutRows.length, layout: layoutRows.map((row) => ({ lang: row.lang, route: row.route, width: row.width, issues: row.layoutIssues })) }, null, 2)}\n`,
  )
  process.stdout.write(`\nWrote ${tablePath} and ${rows.length} screenshots under ${shotsDir}\n`)

  // The gate. Overflow is always a failure: the user sees a sideways scroll bar.
  const problems: string[] = []
  if (overflow.length > 0) {
    for (const row of overflow) {
      problems.push(`overflow ${row.overflow}px at ${row.route} ${row.width}px ${row.lang}: ${row.culprit}`)
    }
  }

  if (layoutRows.length > 0) {
    for (const row of layoutRows) {
      for (const issue of row.layoutIssues) problems.push(`layout QA at ${row.route} ${row.width}px ${row.lang}: ${issue}`)
    }
  }

  // A Polish word in the English interface is a failure on every route, with no
  // allowance for a route that already read Polish: the bar is zero, not "no
  // worse than yesterday".
  for (const row of englishRows) {
    if (row.polishLetters === 0 && row.polishWords === 0) continue
    problems.push(
      `Polish in English at ${row.route} ${row.width}px: ${row.polishWords} words, ${row.polishLetters} letters${row.polishSample ? ` — ${row.polishSample}` : ''}`,
    )
  }

  if (problems.length > 0) {
    process.stderr.write(`\nWidth proof failed:\n- ${problems.join('\n- ')}\n`)
    process.exitCode = 1
  } else {
    process.stdout.write('\nWidth proof passed: no overflow, no new Polish in English, no layout QA findings.\n')
  }
}

await main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exitCode = 1
})
