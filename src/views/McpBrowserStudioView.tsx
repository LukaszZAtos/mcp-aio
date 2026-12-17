import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Code2,
  Copy,
  Crosshair,
  FileText,
  GitCompare,
  Globe,
  Layers,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Tablet,
  Terminal,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { apiRequest } from '../lib/api'

type ViewportPreset = 'desktop' | 'wide' | 'tablet' | 'mobile' | 'custom'
type InspectorTab = 'refs' | 'extract' | 'network' | 'console' | 'macro' | 'visual'
type ExtractMode = 'markdown' | 'links' | 'tables' | 'forms' | 'metadata' | 'headings' | 'a11y_tree'

interface ElementRect {
  x: number
  y: number
  width: number
  height: number
}

interface InteractiveElement {
  ref: string
  tag: string
  role: string
  type: string | null
  text: string
  ariaLabel: string | null
  placeholder: string | null
  value: string | null
  checked: boolean | null
  disabled: boolean
  name: string | null
  id: string | null
  href: string | null
  selector: string
  rect: ElementRect
}

interface BrowserSessionSummary {
  id: string
  url: string
  title: string
  width: number
  height: number
  preset: ViewportPreset
  mobile: boolean
  historyLength: number
  consoleCount: number
  errorCount: number
  networkCount: number
  failedNetworkCount: number
  createdAt: string
  lastActivityAt: string
}

interface BrowserSnapshot {
  sessionId: string
  url: string
  title: string
  text: string
  markdown: string
  truncated: boolean
  width: number
  height: number
  preset: ViewportPreset
  scrollY: number
  scrollHeight: number
  canGoBack: boolean
  canGoForward: boolean
  consoleCount: number
  errorCount: number
  networkCount: number
  failedNetworkCount: number
  screenshotDataUrl?: string | null
  interactiveElements: InteractiveElement[]
}

interface BrowserSessionsApiResponse {
  browserAvailable: boolean
  browserCommand: string
  browserVersion: string | null
  isHeadlessShell?: boolean
  browserHint: string | null
  toolsCount?: number
  capabilities?: string[]
  sessions: BrowserSessionSummary[]
}

interface ConsoleEntry {
  id: string
  level: 'log' | 'info' | 'warn' | 'error' | 'debug'
  text: string
  source: string
  timestamp: string
}

interface NetworkEntry {
  requestId: string
  method: string
  url: string
  resourceType: string
  status: number | null
  statusText: string | null
  mimeType: string | null
  encodedBytes: number
  durationMs: number | null
  failed: boolean
  errorText: string | null
  startedAt: string
}

interface CookieEntry {
  name: string
  value: string
  domain: string
  path: string
  httpOnly: boolean
  secure: boolean
  sameSite: string | null
  expires: number
}

interface DevToolsSnapshot {
  sessionId: string
  url: string
  consoleLogs: ConsoleEntry[]
  networkLogs: NetworkEntry[]
  cookies: CookieEntry[]
  historyUrls: string[]
}

interface MacroStepResult {
  index: number
  action: string
  ok: boolean
  durationMs: number
  url: string
  summary: string
  extracted?: unknown
  error?: string
}

interface MacroRunResponse {
  macroResult: {
    sessionId: string
    ok: boolean
    totalDurationMs: number
    steps: MacroStepResult[]
  }
  snapshot: BrowserSnapshot
}

interface VisualBaselineSummary {
  name: string
  slug: string
  url: string
  title: string
  width: number
  height: number
  preset: ViewportPreset
  bytes: number
  elementCount: number
  savedAt: string
}

interface VisualDiffReport {
  baselineName: string
  baselineUrl: string
  currentUrl: string
  passed: boolean
  diffPercent: number
  thresholdPercent: number
  diffPixels: number
  totalPixels: number
  dimensionsChanged: boolean
  baselineDimensions: { width: number; height: number }
  currentDimensions: { width: number; height: number }
  layoutDrift: {
    addedElements: string[]
    removedElements: string[]
    shiftedElements: Array<{ selector: string; dx: number; dy: number; dw: number; dh: number }>
  }
  diffImagePath: string
  diffDataUrl?: string
  baselineDataUrl?: string
  currentDataUrl?: string
}

const QUICK_BOOKMARKS = [
  { label: 'example.com', url: 'https://example.com' },
  { label: 'Hacker News', url: 'https://news.ycombinator.com' },
  { label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Model_Context_Protocol' },
  { label: 'HTTPBin Form', url: 'https://httpbin.org/forms/post' },
]

const MACRO_TEMPLATES: Array<{ name: string; steps: unknown[] }> = [
  {
    name: 'Audyt strony + Markdown',
    steps: [
      { action: 'scroll', direction: 'down', amountPx: 500 },
      { action: 'extract', mode: 'metadata' },
      { action: 'extract', mode: 'markdown' },
    ],
  },
  {
    name: 'Przegląd Mobile + Desktop',
    steps: [
      { action: 'viewport', preset: 'mobile' },
      { action: 'extract', mode: 'headings' },
      { action: 'viewport', preset: 'desktop' },
    ],
  },
  {
    name: 'Ekstrakcja Linków i Formularzy',
    steps: [
      { action: 'extract', mode: 'links' },
      { action: 'extract', mode: 'forms' },
    ],
  },
]

interface Props {
  refreshSignal: number
}

export function McpBrowserStudioView({ refreshSignal }: Props) {
  const [state, setState] = useState<BrowserSessionsApiResponse | null>(null)
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [snapshot, setSnapshot] = useState<BrowserSnapshot | null>(null)
  const [devtools, setDevtools] = useState<DevToolsSnapshot | null>(null)

  const [urlInput, setUrlInput] = useState('https://example.com')
  const [launchPreset, setLaunchPreset] = useState<ViewportPreset>('desktop')
  const [showRefsOverlay, setShowRefsOverlay] = useState(true)
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('refs')

  const [refFilter, setRefFilter] = useState('')
  const [selectedRef, setSelectedRef] = useState('')
  const [typeValue, setTypeValue] = useState('')
  const [submitOnType, setSubmitOnType] = useState(false)

  const [extractMode, setExtractMode] = useState<ExtractMode>('markdown')
  const [extractOutput, setExtractOutput] = useState<string>('')
  const [copiedExtract, setCopiedExtract] = useState(false)

  const [networkFilter, setNetworkFilter] = useState('')
  const [failedNetworkOnly, setFailedNetworkOnly] = useState(false)
  const [consoleFilter, setConsoleFilter] = useState<'all' | 'error' | 'warn' | 'log'>('all')

  const [macroJson, setMacroJson] = useState(() => JSON.stringify(MACRO_TEMPLATES[0]!.steps, null, 2))
  const [macroRun, setMacroRun] = useState<MacroRunResponse['macroResult'] | null>(null)

  const [baselines, setBaselines] = useState<VisualBaselineSummary[]>([])
  const [baselineName, setBaselineName] = useState('homepage-desktop')
  const [maxDiffPercent, setMaxDiffPercent] = useState(1.0)
  const [visualDiffReport, setVisualDiffReport] = useState<VisualDiffReport | null>(null)
  const [diffPreviewMode, setDiffPreviewMode] = useState<'diff' | 'compare'>('diff')

  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const viewportImgRef = useRef<HTMLImageElement | null>(null)

  const loadBaselines = useCallback(async () => {
    try {
      const res = await apiRequest<{ baselines: VisualBaselineSummary[] }>('/api/browser/baselines')
      setBaselines(res.baselines)
    } catch {
      // ignore transient errors
    }
  }, [])

  const loadSessions = useCallback(async () => {
    try {
      const res = await apiRequest<BrowserSessionsApiResponse>('/api/browser/sessions')
      setState(res)
      if (res.sessions.length > 0 && !activeSessionId) {
        setActiveSessionId(res.sessions[0]!.id)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać statusu przeglądarki MCP.')
    }
  }, [activeSessionId])

  const loadDevTools = useCallback(async (sessionId: string) => {
    try {
      const res = await apiRequest<DevToolsSnapshot>(
        `/api/browser/sessions/${encodeURIComponent(sessionId)}/devtools?limit=120`,
      )
      setDevtools(res)
    } catch {
      // ignore transient errors
    }
  }, [])

  useEffect(() => {
    void loadSessions()
    void loadBaselines()
  }, [loadSessions, loadBaselines, refreshSignal])

  const syncSnapshot = useCallback(
    async (snap: BrowserSnapshot) => {
      setSnapshot(snap)
      setActiveSessionId(snap.sessionId)
      setUrlInput(snap.url)
      await Promise.all([loadSessions(), loadDevTools(snap.sessionId)])
    },
    [loadDevTools, loadSessions],
  )

  const handleStartSession = async (targetUrl?: string) => {
    const url = (targetUrl ?? urlInput).trim()
    if (!url) return
    setBusy('start')
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{ snapshot: BrowserSnapshot }>('/api/browser/sessions', {
        method: 'POST',
        body: { url, preset: launchPreset, includeScreenshot: true },
      })
      await syncSnapshot(res.snapshot)
      setNotice(`Uruchomiono sesję ${res.snapshot.sessionId} (${res.snapshot.width}×${res.snapshot.height}).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić sesji przeglądarki.')
    } finally {
      setBusy(null)
    }
  }

  const runAction = async (
    actionName: string,
    payload: Record<string, unknown>,
    sessionIdOverride?: string,
  ): Promise<BrowserSnapshot | null> => {
    const sid = sessionIdOverride ?? activeSessionId
    if (!sid) return null
    setBusy(actionName)
    setError(null)
    try {
      const res = await apiRequest<{ snapshot: BrowserSnapshot }>(
        `/api/browser/sessions/${encodeURIComponent(sid)}/action`,
        {
          method: 'POST',
          body: { includeScreenshot: true, ...payload },
        },
      )
      await syncSnapshot(res.snapshot)
      return res.snapshot
    } catch (err) {
      setError(err instanceof Error ? err.message : `Błąd akcji ${actionName}.`)
      return null
    } finally {
      setBusy(null)
    }
  }

  const handleSelectSession = async (sid: string) => {
    setActiveSessionId(sid)
    await runAction('inspect', { action: 'inspect' }, sid)
  }

  const handleCloseSession = async (sid: string) => {
    setBusy(`close-${sid}`)
    setError(null)
    try {
      await apiRequest(`/api/browser/sessions/${encodeURIComponent(sid)}`, { method: 'DELETE' })
      if (activeSessionId === sid) {
        setActiveSessionId(null)
        setSnapshot(null)
        setDevtools(null)
      }
      await loadSessions()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zamknąć sesji.')
    } finally {
      setBusy(null)
    }
  }

  const handleNavigateSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeSessionId) {
      await handleStartSession()
      return
    }
    await runAction('navigate', { action: 'navigate', url: urlInput.trim() })
  }

  const handleViewportClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!activeSessionId || !snapshot || busy) return
    const img = viewportImgRef.current
    if (!img) return
    const bounds = img.getBoundingClientRect()
    if (bounds.width <= 0 || bounds.height <= 0) return
    const relX = (e.clientX - bounds.left) / bounds.width
    const relY = (e.clientY - bounds.top) / bounds.height
    const x = Math.round(relX * snapshot.width)
    const y = Math.round(relY * snapshot.height)
    await runAction('click', { action: 'click', x, y })
  }

  const handleCapturePng = async () => {
    if (!activeSessionId) return
    setBusy('screenshot')
    setError(null)
    try {
      const res = await apiRequest<{ screenshot: { path: string; bytes: number; dataUrl?: string } }>(
        `/api/browser/sessions/${encodeURIComponent(activeSessionId)}/action`,
        {
          method: 'POST',
          body: { action: 'screenshot', fullPage: false },
        },
      )
      setNotice(`Zapisano zrzut PNG (${Math.round(res.screenshot.bytes / 1024)} KB) w ${res.screenshot.path}.`)
      if (res.screenshot.dataUrl) {
        const a = document.createElement('a')
        a.href = res.screenshot.dataUrl
        a.download = `mcp-browser-${activeSessionId}.png`
        document.body.appendChild(a)
        a.click()
        a.remove()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd zapisu zrzutu ekranu PNG.')
    } finally {
      setBusy(null)
    }
  }

  const handleExtract = async (mode: ExtractMode) => {
    if (!activeSessionId) return
    setExtractMode(mode)
    setBusy(`extract-${mode}`)
    setError(null)
    try {
      const res = await apiRequest<{ extracted: { mode: string; data: unknown } }>(
        `/api/browser/sessions/${encodeURIComponent(activeSessionId)}/action`,
        {
          method: 'POST',
          body: { action: 'extract', mode },
        },
      )
      const data = res.extracted.data
      setExtractOutput(typeof data === 'string' ? data : JSON.stringify(data, null, 2))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd ekstrakcji danych ze strony.')
    } finally {
      setBusy(null)
    }
  }

  const handleClearCookies = async () => {
    if (!activeSessionId) return
    setBusy('clear-cookies')
    setError(null)
    try {
      await apiRequest(`/api/browser/sessions/${encodeURIComponent(activeSessionId)}/action`, {
        method: 'POST',
        body: { action: 'clear_cookies' },
      })
      await loadDevTools(activeSessionId)
      setNotice('Wyczyszczono wszystkie pliki cookies dla aktywnej sesji.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wyczyścić cookies.')
    } finally {
      setBusy(null)
    }
  }

  const handleRunMacro = async () => {
    if (!activeSessionId) return
    let parsedSteps: unknown[]
    try {
      const raw = JSON.parse(macroJson)
      if (!Array.isArray(raw) || raw.length === 0) throw new Error('Lista kroków musi być niepustą tablicą JSON.')
      parsedSteps = raw
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nieprawidłowy JSON makra.')
      return
    }
    setBusy('macro')
    setError(null)
    try {
      const res = await apiRequest<MacroRunResponse>(
        `/api/browser/sessions/${encodeURIComponent(activeSessionId)}/action`,
        {
          method: 'POST',
          body: { action: 'macro', steps: parsedSteps, includeScreenshot: true },
        },
      )
      setMacroRun(res.macroResult)
      await syncSnapshot(res.snapshot)
      setNotice(
        `Makro zakończone (${res.macroResult.steps.length} kroków w ${res.macroResult.totalDurationMs} ms).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wykonania makra.')
    } finally {
      setBusy(null)
    }
  }

  const handleSaveBaseline = async () => {
    if (!activeSessionId || !baselineName.trim()) return
    setBusy('save-baseline')
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{ baseline: VisualBaselineSummary }>(
        `/api/browser/sessions/${encodeURIComponent(activeSessionId)}/visual-baseline`,
        {
          method: 'POST',
          body: { name: baselineName.trim() },
        },
      )
      await loadBaselines()
      setNotice(
        `Zapisano punkt odniesienia "${res.baseline.name}" (${res.baseline.width}×${res.baseline.height}, ${res.baseline.elementCount} elementów).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać baseline.')
    } finally {
      setBusy(null)
    }
  }

  const handleRunVisualDiff = async (name: string) => {
    if (!activeSessionId) return
    setBusy(`diff-${name}`)
    setError(null)
    try {
      const res = await apiRequest<{ report: VisualDiffReport }>(
        `/api/browser/sessions/${encodeURIComponent(activeSessionId)}/visual-diff`,
        {
          method: 'POST',
          body: { name, maxDiffPercent, pixelTolerance: 14, includeImages: true },
        },
      )
      setVisualDiffReport(res.report)
      setNotice(
        `Visual Diff "${res.report.baselineName}": ${res.report.passed ? 'PASS' : 'FAIL'} (${res.report.diffPercent.toFixed(2)}% różnic pikseli).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd porównania wizualnego.')
    } finally {
      setBusy(null)
    }
  }

  const handleDeleteBaseline = async (name: string) => {
    setBusy(`del-baseline-${name}`)
    setError(null)
    try {
      await apiRequest(`/api/browser/baselines/${encodeURIComponent(name)}`, { method: 'DELETE' })
      if (visualDiffReport?.baselineName === name) setVisualDiffReport(null)
      await loadBaselines()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć baseline.')
    } finally {
      setBusy(null)
    }
  }

  const filteredElements = useMemo(() => {
    const list = snapshot?.interactiveElements ?? []
    const q = refFilter.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (el) =>
        el.ref.toLowerCase().includes(q) ||
        el.role.toLowerCase().includes(q) ||
        el.text.toLowerCase().includes(q) ||
        el.selector.toLowerCase().includes(q) ||
        (el.href ?? '').toLowerCase().includes(q),
    )
  }, [snapshot, refFilter])

  const filteredNetwork = useMemo(() => {
    let list = devtools?.networkLogs ?? []
    if (failedNetworkOnly) {
      list = list.filter((n) => n.failed || (n.status !== null && n.status >= 400))
    }
    const q = networkFilter.trim().toLowerCase()
    if (q) {
      list = list.filter(
        (n) =>
          n.url.toLowerCase().includes(q) ||
          n.method.toLowerCase().includes(q) ||
          n.resourceType.toLowerCase().includes(q),
      )
    }
    return list
  }, [devtools, failedNetworkOnly, networkFilter])

  const filteredConsole = useMemo(() => {
    const list = devtools?.consoleLogs ?? []
    if (consoleFilter === 'all') return list
    return list.filter((c) => c.level === consoleFilter)
  }, [devtools, consoleFilter])

  const visibleOverlayElements = useMemo(() => {
    if (!snapshot) return []
    return snapshot.interactiveElements.filter(
      (el) =>
        el.rect.width >= 6 &&
        el.rect.height >= 6 &&
        el.rect.x + el.rect.width > 0 &&
        el.rect.y + el.rect.height > 0 &&
        el.rect.x < snapshot.width &&
        el.rect.y < snapshot.height,
    )
  }, [snapshot])

  return (
    <div className="space-y-5">
      {/* Studio Header & Engine Metadata */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            MCP Browser Studio
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Silnik:{' '}
            <span className={state?.browserAvailable ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-amber-600 dark:text-amber-400 font-medium'}>
              {state?.browserAvailable
                ? state.browserVersion ?? state.browserCommand
                : 'Brak binarium Chromium'}
            </span>
            {' · '}
            <span className="font-mono tabular-nums">{state?.toolsCount ?? 21} narzędzi MCP</span>
            {' · '}
            <span>Set-of-Marks @ref · Visual Diff PNG · DevTools Network/Console · Ochrona adresów prywatnych</span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Profil viewportu nowej sesji"
            value={launchPreset}
            onChange={(e) => setLaunchPreset(e.target.value as ViewportPreset)}
            className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
          >
            <option value="desktop">Desktop 1280×800</option>
            <option value="wide">Wide 1440×900</option>
            <option value="tablet">Tablet 820×1024</option>
            <option value="mobile">Mobile 390×844</option>
          </select>
          <button
            type="button"
            disabled={busy !== null || !state?.browserAvailable}
            onClick={() => void handleStartSession()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Nowa sesja
          </button>
        </div>
      </div>

      {/* Status / Error Notifications */}
      {error && (
        <div role="alert" className="px-4 py-2.5 rounded-md border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-red-600 dark:text-red-400 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {notice && (
        <div className="px-4 py-2 rounded-md border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-700 dark:text-emerald-400 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Browser Session Tabs & Navigation Chrome */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        {/* Session Tab Strip */}
        <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] flex items-center gap-1.5 overflow-x-auto">
          {(state?.sessions ?? []).length === 0 ? (
            <span className="text-xs text-slate-500 dark:text-slate-400 px-2 py-1">
              Brak aktywnych kart — wpisz URL poniżej lub kliknij szybką zakładkę, aby uruchomić prawdziwą sesję Chromium CDP.
            </span>
          ) : (
            state!.sessions.map((s) => {
              const active = s.id === activeSessionId
              return (
                <div
                  key={s.id}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs border transition-colors shrink-0 ${
                    active
                      ? 'bg-white dark:bg-[#111827] border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-medium'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleSelectSession(s.id)}
                    className="inline-flex items-center gap-1.5 max-w-[200px] truncate cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                    <span className="truncate">{s.title || s.url}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Zamknij sesję ${s.id}`}
                    onClick={() => void handleCloseSession(s.id)}
                    className="text-slate-400 hover:text-red-500 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )
            })
          )}
        </div>

        {/* Navigation Address Bar + Device Controls */}
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              title="Wstecz"
              disabled={!activeSessionId || !snapshot?.canGoBack || busy !== null}
              onClick={() => void runAction('back', { action: 'back' })}
              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Dalej"
              disabled={!activeSessionId || !snapshot?.canGoForward || busy !== null}
              onClick={() => void runAction('forward', { action: 'forward' })}
              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Odśwież stronę"
              disabled={!activeSessionId || busy !== null}
              onClick={() => void runAction('reload', { action: 'reload' })}
              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <form onSubmit={(e) => void handleNavigateSubmit(e)} className="flex-1 min-w-[260px] flex gap-1.5">
            <input
              type="url"
              required
              aria-label="Adres URL strony"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://example.com"
              className="flex-1 px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={busy !== null || !state?.browserAvailable}
              className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {activeSessionId ? 'Przejdź' : 'Otwórz'}
            </button>
          </form>

          {/* Responsive Viewport Presets */}
          <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            {(
              [
                ['desktop', Monitor, 'Desktop'],
                ['tablet', Tablet, 'Tablet'],
                ['mobile', Smartphone, 'Mobile'],
              ] as const
            ).map(([preset, Icon, label]) => (
              <button
                key={preset}
                type="button"
                title={label}
                disabled={!activeSessionId || busy !== null}
                onClick={() => void runAction('viewport', { action: 'viewport', preset })}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded transition-colors cursor-pointer disabled:opacity-40 ${
                  snapshot?.preset === preset
                    ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 font-medium shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={!activeSessionId}
            onClick={() => setShowRefsOverlay((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border whitespace-nowrap cursor-pointer disabled:opacity-40 ${
              showRefsOverlay
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            Set-of-Marks
          </button>

          <button
            type="button"
            disabled={!activeSessionId || busy !== null}
            onClick={() => void handleCapturePng()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer disabled:opacity-40"
          >
            <Camera className="w-3.5 h-3.5" />
            PNG
          </button>
        </div>

        {/* Quick Bookmarks */}
        <div className="px-3 py-1.5 bg-slate-50/70 dark:bg-[#0B0F17]/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Szybkie strony:</span>
          {QUICK_BOOKMARKS.map((bm) => (
            <button
              key={bm.url}
              type="button"
              disabled={busy !== null || !state?.browserAvailable}
              onClick={() => {
                setUrlInput(bm.url)
                if (activeSessionId) {
                  void runAction('navigate', { action: 'navigate', url: bm.url })
                } else {
                  void handleStartSession(bm.url)
                }
              }}
              className="text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-40 cursor-pointer"
            >
              {bm.label}
            </button>
          ))}
        </div>

        {/* Main Split Studio: Live Interactive Viewport + Pro DevTools */}
        <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Left Pane: Live Chromium Viewport + Set-of-Marks SVG Overlay */}
          <div className="xl:col-span-7 flex flex-col bg-slate-100/60 dark:bg-[#080C14]">
            {!snapshot ? (
              <div className="p-10 min-h-[460px] flex flex-col items-center justify-center text-center space-y-4">
                <Globe className="w-10 h-10 text-slate-400 dark:text-slate-600" />
                <div className="max-w-md space-y-1.5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Gotowa przeglądarka Chromium CDP dla agentów MCP
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Uruchom sesję, aby oglądać żywy podgląd strony z nakładką Set-of-Marks (@e1, @e2…), klikać bezpośrednio po obrazie, przechwytywać ruch sieciowy i konsolę JS oraz uruchamiać wielokrokowe makra automatyzacji.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy !== null || !state?.browserAvailable}
                  onClick={() => void handleStartSession('https://example.com')}
                  className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  Otwórz https://example.com w Chromium
                </button>
              </div>
            ) : (
              <>
                <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <div className="truncate font-medium text-slate-800 dark:text-slate-200">
                    {snapshot.title || snapshot.url}
                  </div>
                  <div className="font-mono tabular-nums shrink-0">
                    {snapshot.width}×{snapshot.height} · scroll {snapshot.scrollY}/{snapshot.scrollHeight}px ·{' '}
                    {snapshot.interactiveElements.length} @refs · {snapshot.networkCount} req
                    {snapshot.errorCount > 0 ? ` · ${snapshot.errorCount} err` : ''}
                  </div>
                </div>

                {/* Clickable Live Screenshot Canvas with Set-of-Marks SVG */}
                <div className="p-3 flex-1 flex items-start justify-center overflow-auto max-h-[560px]">
                  <div
                    onClick={(e) => void handleViewportClick(e)}
                    className="relative inline-block border border-slate-300 dark:border-slate-700 rounded bg-white shadow-sm overflow-hidden cursor-crosshair max-w-full"
                    title="Kliknij w dowolny punkt obrazu, aby wysłać kliknięcie myszą CDP"
                  >
                    {snapshot.screenshotDataUrl ? (
                      <img
                        ref={viewportImgRef}
                        src={snapshot.screenshotDataUrl}
                        alt={`Podgląd strony ${snapshot.title || snapshot.url}`}
                        referrerPolicy="no-referrer"
                        className="block max-w-full h-auto select-none"
                      />
                    ) : (
                      <div className="p-8 text-xs text-slate-500">
                        Brak klatki podglądu — kliknij Odśwież, aby pobrać zrzut viewportu.
                      </div>
                    )}

                    {showRefsOverlay && snapshot.screenshotDataUrl && visibleOverlayElements.length > 0 && (
                      <svg
                        viewBox={`0 0 ${snapshot.width} ${snapshot.height}`}
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        aria-hidden="true"
                      >
                        {visibleOverlayElements.map((el) => {
                          const isSelected = selectedRef === el.ref
                          return (
                            <g
                              key={el.ref}
                              className="pointer-events-auto cursor-pointer"
                              onClick={(ev) => {
                                ev.stopPropagation()
                                setSelectedRef(el.ref)
                                void runAction('click', { action: 'click', ref: el.ref })
                              }}
                            >
                              <rect
                                x={el.rect.x}
                                y={el.rect.y}
                                width={el.rect.width}
                                height={el.rect.height}
                                fill={isSelected ? 'rgba(37,99,235,0.22)' : 'rgba(14,165,233,0.08)'}
                                stroke={isSelected ? '#2563EB' : '#0284C7'}
                                strokeWidth={isSelected ? 2.5 : 1.5}
                                rx={3}
                              />
                              <rect
                                x={Math.max(0, el.rect.x)}
                                y={Math.max(0, el.rect.y - 16)}
                                width={Math.max(28, el.ref.length * 7.5 + 8)}
                                height={16}
                                fill={isSelected ? '#1D4ED8' : '#0F172A'}
                                rx={2}
                              />
                              <text
                                x={Math.max(0, el.rect.x) + 4}
                                y={Math.max(0, el.rect.y - 16) + 11.5}
                                fill="#F8FAFC"
                                fontSize="10"
                                fontFamily="monospace"
                                fontWeight="600"
                              >
                                {el.ref}
                              </text>
                            </g>
                          )
                        })}
                      </svg>
                    )}
                  </div>
                </div>

                {/* Quick Scroll & Keyboard Strip */}
                <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-slate-500 dark:text-slate-400 mr-1">Przewijanie:</span>
                    {(
                      [
                        ['top', 'Góra'],
                        ['up', 'W górę'],
                        ['down', 'W dół'],
                        ['bottom', 'Dół'],
                      ] as const
                    ).map(([dir, lbl]) => (
                      <button
                        key={dir}
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void runAction('scroll', { action: 'scroll', direction: dir })}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-slate-500 dark:text-slate-400 mr-1">Klawisze:</span>
                    {(['Enter', 'Tab', 'Escape', 'PageDown'] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void runAction('press_key', { action: 'press_key', key: k })}
                        className="px-2 py-1 font-mono rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Right Pane: Pro Agent DevTools Inspector */}
          <div className="xl:col-span-5 flex flex-col min-h-[540px]">
            {/* Segmented Tab Control */}
            <div className="p-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] flex flex-wrap gap-1">
              {(
                [
                  ['refs', `Elementy (${snapshot?.interactiveElements.length ?? 0})`, Crosshair],
                  ['extract', 'Ekstrakcja', FileText],
                  ['network', `Sieć (${devtools?.networkLogs.length ?? 0})`, Layers],
                  ['console', `Konsola (${devtools?.consoleLogs.length ?? 0})`, Terminal],
                  ['macro', 'Makra', Code2],
                  ['visual', `Visual Diff (${baselines.length})`, GitCompare],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setInspectorTab(id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    inspectorTab === id
                      ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 font-medium border border-slate-200 dark:border-slate-700'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {/* Tab 1: Accessibility Refs & Action Bar */}
            {inspectorTab === 'refs' && (
              <div className="p-3 space-y-3 flex-1 flex flex-col">
                <div className="space-y-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={selectedRef}
                      onChange={(e) => setSelectedRef(e.target.value)}
                      placeholder="Ref (@e1) lub selektor CSS"
                      className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                    <input
                      type="text"
                      value={typeValue}
                      onChange={(e) => setTypeValue(e.target.value)}
                      placeholder="Tekst do wpisania / wartość opcji"
                      className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!activeSessionId || !selectedRef.trim() || busy !== null}
                      onClick={() => void runAction('click', { action: 'click', target: selectedRef.trim() })}
                      className="px-2.5 py-1 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 cursor-pointer"
                    >
                      Kliknij
                    </button>
                    <button
                      type="button"
                      disabled={!activeSessionId || !selectedRef.trim() || busy !== null}
                      onClick={() =>
                        void runAction('type', {
                          action: 'type',
                          target: selectedRef.trim(),
                          text: typeValue,
                          submit: submitOnType,
                        })
                      }
                      className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      Wpisz
                    </button>
                    <button
                      type="button"
                      disabled={!activeSessionId || !selectedRef.trim() || busy !== null}
                      onClick={() =>
                        void runAction('select', {
                          action: 'select',
                          target: selectedRef.trim(),
                          value: typeValue || undefined,
                        })
                      }
                      className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      Select / Toggle
                    </button>
                    <button
                      type="button"
                      disabled={!activeSessionId || !selectedRef.trim() || busy !== null}
                      onClick={() => void runAction('hover', { action: 'hover', target: selectedRef.trim() })}
                      className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      Hover
                    </button>
                    <label className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={submitOnType}
                        onChange={(e) => setSubmitOnType(e.target.checked)}
                      />
                      Wyślij formularz
                    </label>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={refFilter}
                    onChange={(e) => setRefFilter(e.target.value)}
                    placeholder="Filtruj po @ref, roli, tekście lub selektorze..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800"
                  />
                </div>

                <div className="flex-1 max-h-[370px] overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                  {filteredElements.length === 0 ? (
                    <p className="p-4 text-xs text-slate-500 dark:text-slate-400">
                      {snapshot ? 'Brak pasujących interaktywnych elementów.' : 'Uruchom sesję, aby wczytać drzewo @ref.'}
                    </p>
                  ) : (
                    filteredElements.map((el) => (
                      <div
                        key={el.ref}
                        onClick={() => setSelectedRef(el.ref)}
                        className={`px-3 py-2 text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          selectedRef === el.ref
                            ? 'bg-blue-50/70 dark:bg-blue-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">{el.ref}</span>
                            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{el.role}</span>
                            <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                              {el.text || el.placeholder || el.name || el.tag}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {el.selector}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={(ev) => {
                            ev.stopPropagation()
                            setSelectedRef(el.ref)
                            void runAction('click', { action: 'click', ref: el.ref })
                          }}
                          className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                        >
                          Kliknij
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Tab 2: Structured Extractor */}
            {inspectorTab === 'extract' && (
              <div className="p-3 space-y-3 flex-1 flex flex-col">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['markdown', 'Markdown'],
                      ['links', 'Linki'],
                      ['forms', 'Formularze'],
                      ['tables', 'Tabele'],
                      ['metadata', 'Metadane'],
                      ['headings', 'Nagłówki'],
                      ['a11y_tree', 'Drzewo A11y'],
                    ] as const
                  ).map(([mode, lbl]) => (
                    <button
                      key={mode}
                      type="button"
                      disabled={!activeSessionId || busy !== null}
                      onClick={() => void handleExtract(mode)}
                      className={`px-2.5 py-1 text-xs rounded border cursor-pointer disabled:opacity-40 ${
                        extractMode === mode
                          ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                  {extractOutput && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(extractOutput)
                        setCopiedExtract(true)
                        setTimeout(() => setCopiedExtract(false), 1500)
                      }}
                      className="ml-auto inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                    >
                      {copiedExtract ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                      Kopiuj
                    </button>
                  )}
                </div>
                <pre className="flex-1 max-h-[430px] overflow-auto p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                  {extractOutput || snapshot?.markdown || 'Wybierz tryb ekstrakcji powyżej, aby pobrać ustrukturyzowane dane ze strony.'}
                </pre>
              </div>
            )}

            {/* Tab 3: Network Waterfall */}
            {inspectorTab === 'network' && (
              <div className="p-3 space-y-2.5 flex-1 flex flex-col">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={networkFilter}
                    onChange={(e) => setNetworkFilter(e.target.value)}
                    placeholder="Filtruj URL / typ (XHR, Fetch, Document)..."
                    className="flex-1 px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800"
                  />
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap cursor-pointer">
                    <input
                      type="checkbox"
                      checked={failedNetworkOnly}
                      onChange={(e) => setFailedNetworkOnly(e.target.checked)}
                    />
                    Tylko błędy
                  </label>
                </div>

                <div className="flex-1 max-h-[430px] overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-md">
                  {filteredNetwork.length === 0 ? (
                    <p className="p-4 text-xs text-slate-500 dark:text-slate-400">Brak przechwyconych żądań sieciowych.</p>
                  ) : (
                    <table className="w-full text-[11px]">
                      <thead className="bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="py-1.5 px-2 text-left font-medium">Status</th>
                          <th className="py-1.5 px-2 text-left font-medium">URL</th>
                          <th className="py-1.5 px-2 text-right font-medium">Czas</th>
                          <th className="py-1.5 px-2 text-right font-medium">Rozmiar</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {filteredNetwork.map((req) => {
                          const isErr = req.failed || (req.status !== null && req.status >= 400)
                          return (
                            <tr key={req.requestId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                              <td className={`py-1.5 px-2 font-mono tabular-nums whitespace-nowrap ${isErr ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                {req.failed ? 'ERR' : req.status ?? '…'}
                              </td>
                              <td className="py-1.5 px-2 max-w-[200px] truncate font-mono text-slate-700 dark:text-slate-300" title={req.url}>
                                {req.method} {req.url}
                              </td>
                              <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {req.durationMs !== null ? `${req.durationMs} ms` : '—'}
                              </td>
                              <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {req.encodedBytes > 0 ? `${(req.encodedBytes / 1024).toFixed(1)} KB` : '—'}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}

            {/* Tab 4: Console Logs & Session Cookies */}
            {inspectorTab === 'console' && (
              <div className="p-3 space-y-3 flex-1 flex flex-col">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {(['all', 'error', 'warn', 'log'] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setConsoleFilter(lvl)}
                        className={`px-2 py-1 text-[11px] rounded border cursor-pointer ${
                          consoleFilter === lvl
                            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={!activeSessionId || busy !== null}
                    onClick={() => void handleClearCookies()}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
                  >
                    <Trash2 className="w-3 h-3" />
                    Wyczyść cookies ({devtools?.cookies.length ?? 0})
                  </button>
                </div>

                <div className="max-h-[240px] overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredConsole.length === 0 ? (
                    <p className="p-3 text-xs text-slate-500 dark:text-slate-400">Brak wpisów w konsoli przeglądarki.</p>
                  ) : (
                    filteredConsole.map((entry) => (
                      <div key={entry.id} className="px-3 py-1.5 text-[11px] font-mono space-y-0.5">
                        <div className="flex items-center justify-between text-slate-400">
                          <span
                            className={
                              entry.level === 'error'
                                ? 'text-red-600 dark:text-red-400 font-semibold'
                                : entry.level === 'warn'
                                  ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                  : 'text-slate-500'
                            }
                          >
                            {entry.level.toUpperCase()} · {entry.source}
                          </span>
                          <span className="tabular-nums">{entry.timestamp.slice(11, 19)}</span>
                        </div>
                        <p className="text-slate-800 dark:text-slate-200 break-words">{entry.text}</p>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Cookies sesji ({devtools?.cookies.length ?? 0})
                  </p>
                  <div className="max-h-[140px] overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800">
                    {(devtools?.cookies ?? []).length === 0 ? (
                      <p className="p-3 text-xs text-slate-500 dark:text-slate-400">Brak zapisanych plików cookies.</p>
                    ) : (
                      devtools!.cookies.map((c, idx) => (
                        <div key={`${c.domain}-${c.name}-${idx}`} className="px-3 py-1.5 text-[11px] font-mono flex items-center justify-between gap-2">
                          <span className="truncate font-semibold text-slate-800 dark:text-slate-200">{c.name}</span>
                          <span className="text-slate-500 dark:text-slate-400 truncate">
                            {c.domain} · {c.httpOnly ? 'HttpOnly' : 'JS'}{c.secure ? ' · Secure' : ''}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Tab 5: Atomic Multi-Step Macro Runner */}
            {inspectorTab === 'macro' && (
              <div className="p-3 space-y-3 flex-1 flex flex-col">
                <div className="flex flex-wrap items-center gap-1.5">
                  {MACRO_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.name}
                      type="button"
                      onClick={() => setMacroJson(JSON.stringify(tpl.steps, null, 2))}
                      className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {tpl.name}
                    </button>
                  ))}
                </div>

                <textarea
                  aria-label="Kroki makra JSON"
                  value={macroJson}
                  onChange={(e) => setMacroJson(e.target.value)}
                  rows={8}
                  className="w-full p-2.5 text-[11px] font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                />

                <button
                  type="button"
                  disabled={!activeSessionId || busy !== null}
                  onClick={() => void handleRunMacro()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Uruchom makro (browser_macro_run)
                </button>

                {macroRun && (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800 max-h-[180px] overflow-y-auto">
                    {macroRun.steps.map((st) => (
                      <div key={st.index} className="px-3 py-1.5 text-[11px] flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className={st.ok ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-red-600 dark:text-red-400 font-semibold'}>
                            #{st.index} {st.action}
                          </span>
                          <p className="text-slate-600 dark:text-slate-400 truncate">{st.error || st.summary}</p>
                        </div>
                        <span className="font-mono tabular-nums text-slate-400 shrink-0">{st.durationMs} ms</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Tab 6: Visual Regression Baselines & Pixel/DOM Diff */}
            {inspectorTab === 'visual' && (
              <div className="p-3 space-y-3 flex-1 flex flex-col">
                <div className="space-y-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Zapisz aktualny zrzut PNG i geometrię DOM jako wzorzec, a następnie porównuj zmiany pikseli i przesunięcia układu (browser_visual_baseline / browser_visual_diff).
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <input
                      type="text"
                      aria-label="Nazwa punktu odniesienia Visual Diff"
                      value={baselineName}
                      onChange={(e) => setBaselineName(e.target.value)}
                      placeholder="np. homepage-desktop"
                      className="flex-1 min-w-[140px] px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 px-2 py-1 rounded border border-slate-200 dark:border-slate-800">
                      Próg %
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={0.5}
                        value={maxDiffPercent}
                        onChange={(e) => setMaxDiffPercent(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                        className="w-12 bg-transparent font-mono tabular-nums text-slate-900 dark:text-slate-100 text-right focus:outline-none"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!activeSessionId || !baselineName.trim() || busy !== null}
                      onClick={() => void handleSaveBaseline()}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      Zapisz baseline
                    </button>
                  </div>
                </div>

                {/* Saved Baselines List */}
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Zapisane wzorce ({baselines.length})
                  </p>
                  <div className="max-h-[140px] overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800">
                    {baselines.length === 0 ? (
                      <p className="p-3 text-xs text-slate-500 dark:text-slate-400">
                        Brak zapisanych punktów odniesienia. Otwórz stronę i kliknij „Zapisz baseline”.
                      </p>
                    ) : (
                      baselines.map((b) => (
                        <div key={b.slug} className="px-3 py-2 text-[11px] flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate">{b.name}</p>
                            <p className="text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                              {b.width}×{b.height} · {b.elementCount} el. · {b.url}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={!activeSessionId || busy !== null}
                              onClick={() => void handleRunVisualDiff(b.name)}
                              className="px-2 py-1 text-[11px] font-medium rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-40 cursor-pointer"
                            >
                              Porównaj
                            </button>
                            <button
                              type="button"
                              aria-label={`Usuń baseline ${b.name}`}
                              disabled={busy !== null}
                              onClick={() => void handleDeleteBaseline(b.name)}
                              className="p-1 text-slate-400 hover:text-red-500 cursor-pointer disabled:opacity-40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Diff Result Viewer */}
                {visualDiffReport && (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 space-y-2.5 bg-slate-50/70 dark:bg-[#0B0F17]">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-semibold font-mono ${
                          visualDiffReport.passed
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {visualDiffReport.passed ? 'PASS' : 'FAIL'} · {visualDiffReport.diffPercent.toFixed(2)}% różnic
                        {' '}(próg {visualDiffReport.thresholdPercent}%)
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500">
                        {visualDiffReport.diffPixels.toLocaleString()} / {visualDiffReport.totalPixels.toLocaleString()} px
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                      Dryf DOM: +{visualDiffReport.layoutDrift.addedElements.length} dodanych · -
                      {visualDiffReport.layoutDrift.removedElements.length} usuniętych ·{' '}
                      {visualDiffReport.layoutDrift.shiftedElements.length} przesuniętych (&gt;4px)
                    </div>

                    {visualDiffReport.layoutDrift.shiftedElements.length > 0 && (
                      <div className="max-h-20 overflow-y-auto text-[10px] font-mono text-amber-700 dark:text-amber-300 space-y-0.5">
                        {visualDiffReport.layoutDrift.shiftedElements.slice(0, 5).map((sh, idx) => (
                          <p key={idx} className="truncate">
                            {sh.selector}: dx={sh.dx}px dy={sh.dy}px dw={sh.dw}px dh={sh.dh}px
                          </p>
                        ))}
                      </div>
                    )}

                    {visualDiffReport.diffDataUrl && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setDiffPreviewMode('diff')}
                            className={`px-2 py-0.5 rounded border cursor-pointer ${
                              diffPreviewMode === 'diff'
                                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium'
                                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Mapa różnic PNG
                          </button>
                          <button
                            type="button"
                            onClick={() => setDiffPreviewMode('compare')}
                            className={`px-2 py-0.5 rounded border cursor-pointer ${
                              diffPreviewMode === 'compare'
                                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium'
                                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Wzorzec vs Aktualny
                          </button>
                        </div>

                        {diffPreviewMode === 'diff' ? (
                          <img
                            src={visualDiffReport.diffDataUrl}
                            alt={`Mapa różnic wizualnych dla ${visualDiffReport.baselineName}`}
                            referrerPolicy="no-referrer"
                            className="w-full max-h-48 object-contain rounded border border-slate-200 dark:border-slate-800 bg-white"
                          />
                        ) : (
                          <div className="grid grid-cols-2 gap-2">
                            {visualDiffReport.baselineDataUrl && (
                              <img
                                src={visualDiffReport.baselineDataUrl}
                                alt="Baseline PNG"
                                referrerPolicy="no-referrer"
                                className="w-full max-h-40 object-contain rounded border border-slate-200 dark:border-slate-800 bg-white"
                              />
                            )}
                            {visualDiffReport.currentDataUrl && (
                              <img
                                src={visualDiffReport.currentDataUrl}
                                alt="Aktualny PNG"
                                referrerPolicy="no-referrer"
                                className="w-full max-h-40 object-contain rounded border border-slate-200 dark:border-slate-800 bg-white"
                              />
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
