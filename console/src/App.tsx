import {
  Activity,
  Blocks,
  BookMarked,
  CalendarClock,
  Clock,
  Coins,
  Compass,
  Cpu,
  Database,
  FileCode2,
  Flame,
  FolderGit2,
  FolderLock,
  Gauge,
  GitBranch,
  GitMerge,
  Globe,
  GraduationCap,
  Grid,
  HeartPulse,
  History,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Network,
  Palette,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
  Workflow,
  Wrench,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { SettingsModal } from './components/SettingsModal'
import { applyTheme, readTheme, saveTheme, type ThemeId, themeName } from './lib/theme'

import { AuthGate } from './components/AuthGate'
import {
  apiRequest,
  formatRelativeSeconds,
  openRealtimeEventStream,
  setMemoryBearerToken,
  setUnauthorizedHandler,
} from './lib/api'
import type { AuthStatusResponse, DojoRunPrefillDraft, NavSection, OverviewResponse, SessionInfo } from './types'
import { AccessSecretsView } from './views/AccessSecretsView'
import { AgentCollaborationView } from './views/AgentCollaborationView'
import { AgentControlCenterView } from './views/AgentControlCenterView'
import { AgentHealthView } from './views/AgentHealthView'
import { AgentInteractionLogView } from './views/AgentInteractionLogView'
import { AgentTimelineDebuggerView } from './views/AgentTimelineDebuggerView'
import { ApprovalsPoliciesView } from './views/ApprovalsPoliciesView'
import { AutomationsBrowserView } from './views/AutomationsBrowserView'
import { BatchRunnerView } from './views/BatchRunnerView'
import { CloudflarePagesView } from './views/CloudflarePagesView'
import { DojoRunsView } from './views/DojoRunsView'
import { DojoSchedulerView } from './views/DojoSchedulerView'
import { GitControlView } from './views/GitControlView'
import { GraphMemoryView } from './views/GraphMemoryView'
import { InferenceProvidersView } from './views/InferenceProvidersView'
import { McpCatalogBridgeView } from './views/McpCatalogBridgeView'
import { MemoryFusionView } from './views/MemoryFusionView'
import { OverviewView } from './views/OverviewView'
import { PerformanceHeatmapView } from './views/PerformanceHeatmapView'
import { ProductMetricsView } from './views/ProductMetricsView'
import { ProjectOrchestratorView } from './views/ProjectOrchestratorView'
import { PromptsProcessesView } from './views/PromptsProcessesView'
import { ReflectionsTracesView } from './views/ReflectionsTracesView'
import { SecureSandboxesView } from './views/SecureSandboxesView'
import { SkillsEvalsView } from './views/SkillsEvalsView'
import { SqliteDatabaseView } from './views/SqliteDatabaseView'
import { TrainingSessionsView } from './views/TrainingSessionsView'
import { WorkflowsRagView } from './views/WorkflowsRagView'
import { WorkspaceTasksView } from './views/WorkspaceTasksView'
import { OptimizationJournalView } from './views/OptimizationJournalView'
import { TeamSkillMatrixView } from './views/TeamSkillMatrixView'
import { AgentCostAttributionView, KnowledgeVaultView } from './views/CostAttributionVaultView'
import { AgentSetupAssistantView } from './views/AgentSetupAssistantView'
import { AgentEfficiencyHubView } from './views/AgentEfficiencyHubView'
import { AgentBrainstormingView } from './views/AgentBrainstormingView'
import { AgentCoordinationHubView } from './views/AgentCoordinationHubView'
import { McpFleetOverviewView } from './views/McpFleetOverviewView'
import { ResourceNotificationToasts } from './components/ResourceNotificationToasts'
import { AgentStateSyncBar } from './components/AgentStateSyncBar'

interface NavItem {
  id: NavSection
  label: string
  icon: typeof LayoutDashboard
  primaryActionLabel: string
  primaryActionTarget?: NavSection
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Przegląd', icon: LayoutDashboard, primaryActionLabel: 'Audyt 10 Filarów Efektywności', primaryActionTarget: 'agent-efficiency' },
  { id: 'product', label: 'Metryki produktu', icon: Gauge, primaryActionLabel: 'Audyt 10 Filarów Efektywności', primaryActionTarget: 'agent-efficiency' },
  { id: 'agent-efficiency', label: 'Audyt i 10 Filarów Efektywności AI', icon: Sparkles, primaryActionLabel: 'Poligon i Runner', primaryActionTarget: 'dojo' },
  { id: 'agent-setup', label: 'Asystent Konfiguracji Agenta', icon: Wrench, primaryActionLabel: 'Poligon i Runner', primaryActionTarget: 'dojo' },
  { id: 'agents', label: 'Agent Control Center', icon: Users, primaryActionLabel: 'Koordynacja i Wspólne Środowisko', primaryActionTarget: 'coordination-hub' },
  { id: 'inference', label: 'Dostawcy AI', icon: Cpu, primaryActionLabel: 'Poligon i Runner', primaryActionTarget: 'dojo' },
  { id: 'workflows', label: 'Workflows i RAG', icon: Workflow, primaryActionLabel: 'Dostawcy AI', primaryActionTarget: 'inference' },
  { id: 'prompts', label: 'Prompty i Procesy', icon: FileCode2, primaryActionLabel: 'Katalog MCP', primaryActionTarget: 'mcp-catalog' },
  { id: 'mcp-catalog', label: 'Katalog i Mostek MCP', icon: Blocks, primaryActionLabel: 'Flota Serwerów MCP (Fleet)', primaryActionTarget: 'mcp-fleet' },
  { id: 'mcp-fleet', label: 'Flota Serwerów MCP (Fleet)', icon: Globe, primaryActionLabel: 'Katalog i Mostek MCP', primaryActionTarget: 'mcp-catalog' },
  { id: 'dojo', label: 'Poligon i Runner', icon: Play, primaryActionLabel: 'Timeline Debugger', primaryActionTarget: 'timeline' },
  { id: 'brainstorming', label: 'Burza Mózgów Agentów (Canvas)', icon: Network, primaryActionLabel: 'Koordynacja i Wspólne Środowisko', primaryActionTarget: 'coordination-hub' },
  { id: 'coordination-hub', label: 'Koordynacja i Wspólne Środowisko', icon: Users, primaryActionLabel: 'Orkiestrator Projektów', primaryActionTarget: 'orchestrator' },
  { id: 'orchestrator', label: 'Orkiestrator Projektów', icon: Compass, primaryActionLabel: 'Harmonogram Dojo', primaryActionTarget: 'dojo-scheduler' },
  { id: 'collaboration', label: 'Współpraca Agentów', icon: Users, primaryActionLabel: 'Log Interakcji', primaryActionTarget: 'interaction-log' },
  { id: 'interaction-log', label: 'Log Interakcji Agentów', icon: MessageSquareText, primaryActionLabel: 'Współpraca Agentów', primaryActionTarget: 'collaboration' },
  { id: 'dojo-scheduler', label: 'Harmonogram Dojo', icon: CalendarClock, primaryActionLabel: 'Orkiestrator Projektów', primaryActionTarget: 'orchestrator' },
  { id: 'timeline', label: 'Timeline Debugger', icon: History, primaryActionLabel: 'Poligon i Runner', primaryActionTarget: 'dojo' },
  { id: 'batches', label: 'Batch Runner', icon: Layers, primaryActionLabel: 'Poligon i Runner', primaryActionTarget: 'dojo' },
  { id: 'approvals', label: 'Bramka Zgód', icon: ShieldCheck, primaryActionLabel: 'Poligon AI', primaryActionTarget: 'dojo' },
  { id: 'sandboxes', label: 'Bezpieczne Sandboxy', icon: FolderLock, primaryActionLabel: 'Bramka Zgód', primaryActionTarget: 'approvals' },
  { id: 'git', label: 'Git i Repozytorium', icon: GitBranch, primaryActionLabel: 'Przestrzeń robocza', primaryActionTarget: 'workspace' },
  { id: 'database', label: 'Baza SQLite', icon: Database, primaryActionLabel: 'Katalog MCP', primaryActionTarget: 'mcp-catalog' },
  { id: 'automations', label: 'Automatyzacje i CDP', icon: Clock, primaryActionLabel: 'Poligon AI', primaryActionTarget: 'dojo' },
  { id: 'skills', label: 'Skille i Ewaluacje', icon: Sparkles, primaryActionLabel: 'Team Skill Matrix', primaryActionTarget: 'skill-matrix' },
  { id: 'skill-matrix', label: 'Team Skill Matrix', icon: Grid, primaryActionLabel: 'Sesje Treningowe', primaryActionTarget: 'training' },
  { id: 'training', label: 'Sesje Treningowe', icon: GraduationCap, primaryActionLabel: 'Poligon i Runner', primaryActionTarget: 'dojo' },
  { id: 'heatmap', label: 'Mapa Ciepła (D3)', icon: Flame, primaryActionLabel: 'Poligon i Runner', primaryActionTarget: 'dojo' },
  { id: 'health', label: 'Health Dashboard', icon: HeartPulse, primaryActionLabel: 'Mapa Ciepła (D3)', primaryActionTarget: 'heatmap' },
  { id: 'reflections', label: 'Refleksja i Ślady', icon: Activity, primaryActionLabel: 'Skille i Ewaluacje', primaryActionTarget: 'skills' },
  { id: 'graph', label: 'Graf Pamięci', icon: Network, primaryActionLabel: 'Memory Fusion (D3)', primaryActionTarget: 'memory-fusion' },
  { id: 'memory-fusion', label: 'Memory Fusion (D3)', icon: GitMerge, primaryActionLabel: 'Refleksja i Ślady', primaryActionTarget: 'reflections' },
  { id: 'workspace', label: 'Przestrzeń i Zadania', icon: FolderGit2, primaryActionLabel: 'Git i Repozytorium', primaryActionTarget: 'git' },
  { id: 'cloudflare', label: 'Cloudflare Pages', icon: Globe, primaryActionLabel: 'Bramka Zgód', primaryActionTarget: 'approvals' },
  { id: 'access', label: 'Dostęp i Sekrety', icon: KeyRound, primaryActionLabel: 'Dziennik Optymalizacji', primaryActionTarget: 'optimization-journal' },
  { id: 'optimization-journal', label: 'Dziennik Optymalizacji', icon: Sparkles, primaryActionLabel: 'Atrybucja Kosztów AI', primaryActionTarget: 'cost-attribution' },
  { id: 'cost-attribution', label: 'Atrybucja Kosztów AI', icon: Coins, primaryActionLabel: 'Skarbiec Wiedzy (Vault)', primaryActionTarget: 'knowledge-vault' },
  { id: 'knowledge-vault', label: 'Skarbiec Wiedzy (Vault)', icon: BookMarked, primaryActionLabel: 'Asystent Konfiguracji Agenta', primaryActionTarget: 'agent-setup' },
]

const PHOSPHORS = ['orange', 'amber', 'green'] as const

type Phosphor = (typeof PHOSPHORS)[number]

function readPhosphor(): Phosphor {
  try {
    const saved = JSON.parse(localStorage.getItem('phosphor.color') || '"orange"')
    return PHOSPHORS.includes(saved) ? (saved as Phosphor) : 'orange'
  } catch {
    return 'orange'
  }
}

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)
  const [session, setSession] = useState<SessionInfo | null>(null)

  const [section, setSection] = useState<NavSection>('overview')
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null)
  const [dojoPrefillDraft, setDojoPrefillDraft] = useState<DojoRunPrefillDraft | null>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [phosphor, setPhosphor] = useState<Phosphor>(() => readPhosphor())
  const [theme, setTheme] = useState<ThemeId>(() => readTheme())
  const [settingsOpen, setSettingsOpen] = useState(false)

  const [overview, setOverview] = useState<OverviewResponse | null>(null)
  const [overviewLoading, setOverviewLoading] = useState(false)
  const [overviewError, setOverviewError] = useState<string | null>(null)
  const [refreshSignal, setRefreshSignal] = useState(0)

  const [sseConnected, setSseConnected] = useState(false)
  const [lastSyncIso, setLastSyncIso] = useState<string | null>(null)
  // In-flow slot for the cross-tab sync banner: it pushes the view down instead
  // of floating over the metric cards.
  const [syncBannerSlot, setSyncBannerSlot] = useState<HTMLDivElement | null>(null)
  const streamCleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    document.documentElement.dataset.phosphor = phosphor
    try {
      localStorage.setItem('phosphor.color', JSON.stringify(phosphor))
    } catch {
      // A private window can refuse storage; the session keeps the phosphor anyway.
    }
  }, [phosphor])

  useEffect(() => {
    applyTheme(theme)
    saveTheme(theme)
  }, [theme])

  function cyclePhosphor() {
    setPhosphor((current) => PHOSPHORS[(PHOSPHORS.indexOf(current) + 1) % PHOSPHORS.length]!)
  }

  // `c` swaps the phosphor, the way the `main` site does.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      if (e.key.toLowerCase() === 'c') {
        setPhosphor((current) => PHOSPHORS[(PHOSPHORS.indexOf(current) + 1) % PHOSPHORS.length]!)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const loadAuthStatus = useCallback(async () => {
    try {
      const res = await apiRequest<AuthStatusResponse>('/api/auth/status', { skipAuth: true })
      setAuthStatus(res)
      setAuthError(null)
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Brak połączenia z serwerem MCP-AIO.')
    }
  }, [])

  useEffect(() => {
    void loadAuthStatus()
    setUnauthorizedHandler(() => {
      setMemoryBearerToken(null)
      setSession(null)
      setSseConnected(false)
      void loadAuthStatus()
    })
    return () => setUnauthorizedHandler(null)
  }, [loadAuthStatus])

  const fetchOverview = useCallback(async () => {
    if (!session) return
    setOverviewLoading(true)
    try {
      const res = await apiRequest<OverviewResponse>('/api/overview')
      setOverview(res)
      setOverviewError(null)
      setLastSyncIso(new Date().toISOString())
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Błąd pobierania podsumowania środowiska.')
    } finally {
      setOverviewLoading(false)
    }
  }, [session])

  // Real-time SSE connection with one-time ticket
  useEffect(() => {
    if (!session) return
    let active = true
    void fetchOverview()

    const connect = async () => {
      try {
        const closeFn = await openRealtimeEventStream({
          onOpen: () => {
            if (!active) return
            setSseConnected(true)
            setLastSyncIso(new Date().toISOString())
          },
          onEvent: (msg) => {
            if (!active) return
            setLastSyncIso(msg.ts || new Date().toISOString())
            if (msg.type !== 'heartbeat' && msg.type !== 'connected') {
              setRefreshSignal((s) => s + 1)
              void fetchOverview()
            }
          },
          onDisconnect: () => {
            if (!active) return
            setSseConnected(false)
          },
        })
        if (!active) {
          closeFn()
        } else {
          streamCleanupRef.current = closeFn
        }
      } catch {
        if (active) setSseConnected(false)
      }
    }

    void connect()
    return () => {
      active = false
      streamCleanupRef.current?.()
      streamCleanupRef.current = null
    }
  }, [session, fetchOverview])

  function handleAuthenticated(nextSession: SessionInfo) {
    setMemoryBearerToken(nextSession.sessionToken)
    setSession(nextSession)
    setSection('overview')
  }

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' })
    } catch {
      // Clear local memory state regardless
    }
    streamCleanupRef.current?.()
    setMemoryBearerToken(null)
    setSession(null)
    setOverview(null)
    setSseConnected(false)
    await loadAuthStatus()
  }

  function handleNavigate(nextSection: NavSection, entityId?: string, draft?: DojoRunPrefillDraft) {
    setSection(nextSection)
    setSelectedEntityId(entityId ?? null)
    if (draft) {
      setDojoPrefillDraft(draft)
    } else if (nextSection !== 'dojo') {
      setDojoPrefillDraft(null)
    }
    setMobileMenuOpen(false)
  }

  function triggerGlobalSync() {
    setRefreshSignal((s) => s + 1)
    void fetchOverview()
  }

  if (!authStatus) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-void p-6 text-ph">
        <div className="tube phosphor w-full max-w-md">
          <div className="tube-content flex flex-col gap-3 p-6">
            <div className="flex items-end gap-2 text-body">
              <span>MCP-AIO</span>
              <span className="leader" aria-hidden="true" />
              <span className="text-ph-dim">BOOT</span>
            </div>
            {authError ? (
              <>
                <p className="text-lead text-red-400">Błąd uruchamiania konsoli</p>
                <p className="text-body text-ph-dim">{authError}</p>
                <button
                  type="button"
                  onClick={() => void loadAuthStatus()}
                  className="min-h-10 cursor-pointer border-2 border-ph px-3 text-body uppercase text-ph hover:bg-ph hover:text-ph-ink hover:[text-shadow:none]"
                >
                  Ponów połączenie
                </button>
              </>
            ) : (
              <p className="text-lead text-ph-dim">
                Łączenie z serwerem MCP-AIO
                <span className="cursor-block ml-1" aria-hidden="true" />
              </p>
            )}
          </div>
          <div className="tube-layer tube-scanlines" aria-hidden="true" />
          <div className="tube-layer tube-vignette" aria-hidden="true" />
        </div>
      </div>
    )
  }

  if (!session) {
    return <AuthGate status={authStatus} onAuthenticated={handleAuthenticated} />
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === section) ?? NAV_ITEMS[0]!
  const pendingApprovals = overview?.counts.pendingApprovals ?? 0

  return (
    <div className="relative flex min-h-screen bg-void text-ph">
      <div className="screen-lines" aria-hidden="true" />
      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar Navigation (256px) */}
      <aside
                  className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r-2 border-ph-faint bg-glass transition-transform lg:sticky lg:inset-y-auto lg:top-0 lg:h-screen lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b-2 border-ph-faint px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center bg-ph text-ph-ink [text-shadow:none]">
              <Wrench className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <span className="phosphor block truncate text-lead uppercase tracking-wide">MCP-AIO</span>
              <span className="block truncate text-micro text-ph-dim">Workspace &amp; Agent Evolution</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="cursor-pointer p-1 text-ph-dim hover:text-ph lg:hidden"
            aria-label="Zamknij menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3" aria-label="Główna nawigacja">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = section === item.id
            const showApprovalCount = item.id === 'approvals' && pendingApprovals > 0
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-left text-body transition-colors ${
                  active
                    ? 'bg-ph text-ph-ink [text-shadow:none]'
                    : 'text-ph-dim hover:bg-ph/15 hover:text-ph'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {showApprovalCount && (
                  <span className="font-mono tabular-nums text-body text-ph-ink">
                    {pendingApprovals}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        {/* Sidebar Footer: Stream Sync State, Theme Toggle & Logout */}
        <div className="space-y-3 border-t-2 border-ph-faint p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className={`text-body ${sseConnected ? 'text-emerald-400' : 'text-amber-400'}`}>
                Strumień: {sseConnected ? 'Połączono' : 'Rozłączono'}
              </p>
              <p className="font-mono text-micro tabular-nums text-ph-dim">
                Sync: {formatRelativeSeconds(lastSyncIso)}
              </p>
            </div>
            <button
              type="button"
              onClick={triggerGlobalSync}
              title="Synchronizuj dane"
              className="cursor-pointer border-2 border-ph-faint p-1.5 hover:bg-ph/15 hover:text-ph"
              aria-label="Synchronizuj"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${overviewLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Ustawienia konsoli"
            aria-haspopup="dialog"
            className="flex w-full cursor-pointer items-center justify-between gap-2 border-2 border-ph px-2 py-1.5 uppercase text-ph hover:bg-ph hover:text-ph-ink hover:[text-shadow:none]"
          >
            <span className="inline-flex items-center gap-1.5">
              <Palette className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Motyw: {themeName(theme)}</span>
            </span>
            <span aria-hidden="true">›</span>
          </button>

          <div className="flex items-center justify-between gap-2 border-t border-ph-faint pt-2">
            <button
              type="button"
              onClick={cyclePhosphor}
              title="Zmień fosfor (C)"
              className="inline-flex cursor-pointer items-center gap-1.5 border-2 border-ph-faint px-2 py-1.5 uppercase text-ph-dim hover:border-ph hover:text-ph"
            >
              <span aria-hidden="true">◉</span>
              <span>Fosfor: {phosphor}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex cursor-pointer items-center gap-1.5 border-2 border-ph-faint px-2 py-1.5 text-ph-dim hover:border-ph hover:text-ph"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Wyloguj</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* 1-row Top Bar: Breadcrumb + 1 Contextual Primary Action */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b-2 border-ph-faint bg-glass-2/70 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="cursor-pointer border-2 border-ph-faint p-1.5 text-ph hover:bg-ph/15 lg:hidden"
              aria-label="Otwórz nawigację"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-body">
              <span className="hidden text-ph-dim sm:inline">MCP-AIO</span>
              <span className="hidden text-ph-faint sm:inline" aria-hidden="true">/</span>
              <h1 className="truncate text-lead uppercase tracking-wide">{currentNav.label}</h1>
              <span className="leader hidden sm:block" aria-hidden="true" />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <AgentStateSyncBar
              refreshSignal={refreshSignal}
              onCrossTabMutationReceived={() => {
                setLastSyncIso(new Date().toISOString())
                triggerGlobalSync()
              }}
              onNavigate={(nextSec) => handleNavigate(nextSec)}
              bannerSlot={syncBannerSlot}
            />
            <span className="hidden font-mono text-micro text-ph-dim md:inline">
              {session.label} ({session.role})
            </span>
            {currentNav.primaryActionTarget && (
              <button
                type="button"
                onClick={() => handleNavigate(currentNav.primaryActionTarget!)}
                className="hidden min-h-8 shrink-0 cursor-pointer whitespace-nowrap bg-ph px-3 text-body uppercase text-ph-ink [text-shadow:none] hover:brightness-110 lg:inline-flex lg:items-center"
              >
                {currentNav.primaryActionLabel}
              </button>
            )}
          </div>
        </header>

        {/* The sync banner renders here, in the page flow, so it can never cover
            a card, a table or an alert. */}
        <div ref={setSyncBannerSlot} />

        <main id="main" key={theme} className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
          {section === 'overview' && (
            <OverviewView
              data={overview}
              loading={overviewLoading}
              error={overviewError}
              onRefresh={triggerGlobalSync}
              onNavigate={handleNavigate}
            />
          )}
          {section === 'product' && <ProductMetricsView refreshSignal={refreshSignal} />}
          {section === 'inference' && (
            <InferenceProvidersView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'workflows' && (
            <WorkflowsRagView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'prompts' && <PromptsProcessesView refreshSignal={refreshSignal} />}
          {section === 'mcp-catalog' && (
            <McpCatalogBridgeView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'mcp-fleet' && (
            <McpFleetOverviewView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'dojo' && (
            <DojoRunsView
              initialRunId={selectedEntityId}
              initialDraft={dojoPrefillDraft}
              onClearDraft={() => setDojoPrefillDraft(null)}
              refreshSignal={refreshSignal}
              onNavigate={handleNavigate}
            />
          )}
          {section === 'orchestrator' && (
            <ProjectOrchestratorView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'collaboration' && (
            <AgentCollaborationView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'interaction-log' && (
            <AgentInteractionLogView
              initialCollaborationId={selectedEntityId}
              refreshSignal={refreshSignal}
              onNavigate={handleNavigate}
            />
          )}
          {section === 'dojo-scheduler' && (
            <DojoSchedulerView
              initialProjectId={selectedEntityId}
              refreshSignal={refreshSignal}
              onNavigate={handleNavigate}
            />
          )}
          {section === 'timeline' && (
            <AgentTimelineDebuggerView
              initialSessionId={selectedEntityId}
              refreshSignal={refreshSignal}
              onNavigate={handleNavigate}
            />
          )}
          {section === 'batches' && (
            <BatchRunnerView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'approvals' && <ApprovalsPoliciesView refreshSignal={refreshSignal} />}
          {section === 'sandboxes' && <SecureSandboxesView refreshSignal={refreshSignal} />}
          {section === 'git' && <GitControlView refreshSignal={refreshSignal} />}
          {section === 'database' && <SqliteDatabaseView refreshSignal={refreshSignal} />}
          {section === 'automations' && <AutomationsBrowserView refreshSignal={refreshSignal} />}
          {section === 'skills' && (
            <SkillsEvalsView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'skill-matrix' && (
            <TeamSkillMatrixView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'training' && (
            <TrainingSessionsView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'health' && (
            <AgentHealthView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'heatmap' && (
            <PerformanceHeatmapView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'reflections' && (
            <ReflectionsTracesView
              initialReportId={selectedEntityId}
              refreshSignal={refreshSignal}
              onNavigate={handleNavigate}
            />
          )}
          {section === 'graph' && (
            <GraphMemoryView
              initialSessionId={selectedEntityId}
              refreshSignal={refreshSignal}
              onNavigate={handleNavigate}
            />
          )}
          {section === 'memory-fusion' && (
            <MemoryFusionView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'workspace' && (
            <WorkspaceTasksView
              initialSnapshotId={selectedEntityId}
              refreshSignal={refreshSignal}
              onNavigate={handleNavigate}
            />
          )}
          {section === 'cloudflare' && (
            <CloudflarePagesView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'access' && <AccessSecretsView refreshSignal={refreshSignal} onNavigate={handleNavigate} />}
          {section === 'optimization-journal' && (
            <OptimizationJournalView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'cost-attribution' && (
            <AgentCostAttributionView refreshKey={refreshSignal} />
          )}
          {section === 'knowledge-vault' && (
            <KnowledgeVaultView refreshKey={refreshSignal} />
          )}
          {section === 'agent-setup' && (
            <AgentSetupAssistantView
              refreshTick={refreshSignal}
              onLaunchDojoWithDraft={(draft) => handleNavigate('dojo', undefined, draft)}
            />
          )}
          {section === 'agents' && (
            <AgentControlCenterView
              refreshSignal={refreshSignal}
              initialAgentId={selectedEntityId}
              onNavigate={(nextSec, entityId) => handleNavigate(nextSec, entityId)}
            />
          )}
          {section === 'agent-efficiency' && (
            <AgentEfficiencyHubView
              refreshSignal={refreshSignal}
              onNavigate={(nextSec, entId) => handleNavigate(nextSec, entId ?? undefined)}
            />
          )}
          {section === 'brainstorming' && (
            <AgentBrainstormingView
              refreshSignal={refreshSignal}
              onNavigate={(nextSec) => handleNavigate(nextSec)}
            />
          )}
          {section === 'coordination-hub' && (
            <AgentCoordinationHubView
              refreshSignal={refreshSignal}
              onNavigate={(nextSec, entId, draft) => handleNavigate(nextSec, entId, draft)}
            />
          )}
        </main>

        <SettingsModal
          open={settingsOpen}
          theme={theme}
          onSelect={setTheme}
          onClose={() => setSettingsOpen(false)}
        />

        {/* System-Level Resource Notification Service Toast Overlay (80% Token & Memory Budget Polling + Direct Task Pause) */}
        <ResourceNotificationToasts
          refreshTick={refreshSignal}
          onNavigate={(nextSec) => handleNavigate(nextSec)}
        />
      </div>
    </div>
  )
}
