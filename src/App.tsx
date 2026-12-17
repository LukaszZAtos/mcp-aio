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
  Moon,
  Network,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  Workflow,
  Wrench,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { AuthGate } from './components/AuthGate'
import {
  apiRequest,
  formatRelativeSeconds,
  openRealtimeEventStream,
  setMemoryBearerToken,
  setUnauthorizedHandler,
} from './lib/api'
import type {
  AuthStatusResponse,
  DojoGpuAlertNotificationMode,
  DojoGpuOverloadAlertEvent,
  DojoRealtimeHardwareMonitorReport,
  DojoRunPrefillDraft,
  DojoVramOverloadAlertEvent,
  NavSection,
  OverviewResponse,
  SessionInfo,
} from './types'
import { AccessSecretsView } from './views/AccessSecretsView'
import { AgentCollaborationView } from './views/AgentCollaborationView'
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
import { McpProtocolLabView } from './views/McpProtocolLabView'
import { McpBrowserStudioView } from './views/McpBrowserStudioView'
import { TestingWorkflowsProView } from './views/TestingWorkflowsProView'
import { AgentCommandHubView } from './views/AgentCommandHubView'
import { ResourceNotificationToasts } from './components/ResourceNotificationToasts'
import { AgentStateSyncBar } from './components/AgentStateSyncBar'
import { GlobalMcpSearchBar } from './components/GlobalMcpSearchBar'
import { DojoGpuOverloadRealtimeAlertBanner } from './components/DojoGpuOverloadRealtimeAlertBanner'
import { DojoVramOverloadRealtimeAlertBanner } from './components/DojoVramOverloadRealtimeAlertBanner'
import { unlockGpuAlertAudioContext } from './lib/gpuAlertAudio'

interface NavItem {
  id: NavSection
  label: string
  icon: typeof LayoutDashboard
  primaryActionLabel: string
  primaryActionTarget?: NavSection
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Przegląd', icon: LayoutDashboard, primaryActionLabel: 'Centrum Agentów i Rojów', primaryActionTarget: 'agent-command-hub' },
  { id: 'agent-command-hub', label: 'Centrum Agentów i Rojów', icon: Users, primaryActionLabel: 'MCP Protocol Lab 2026', primaryActionTarget: 'mcp-protocol-lab' },
  { id: 'agent-efficiency', label: 'Audyt i 10 Filarów Efektywności AI', icon: Sparkles, primaryActionLabel: 'Poligon i Runner', primaryActionTarget: 'dojo' },
  { id: 'agent-setup', label: 'Asystent Konfiguracji Agenta', icon: Wrench, primaryActionLabel: 'Poligon i Runner', primaryActionTarget: 'dojo' },
  { id: 'inference', label: 'Dostawcy AI', icon: Cpu, primaryActionLabel: 'Poligon i Runner', primaryActionTarget: 'dojo' },
  { id: 'workflows', label: 'Workflows i RAG', icon: Workflow, primaryActionLabel: 'Dostawcy AI', primaryActionTarget: 'inference' },
  { id: 'prompts', label: 'Prompty i Procesy', icon: FileCode2, primaryActionLabel: 'Katalog MCP', primaryActionTarget: 'mcp-catalog' },
  { id: 'mcp-catalog', label: 'Katalog i Mostek MCP', icon: Blocks, primaryActionLabel: 'MCP Protocol Lab 2026', primaryActionTarget: 'mcp-protocol-lab' },
  { id: 'mcp-fleet', label: 'Flota Serwerów MCP (Fleet)', icon: Globe, primaryActionLabel: 'MCP Protocol Lab 2026', primaryActionTarget: 'mcp-protocol-lab' },
  { id: 'mcp-protocol-lab', label: 'MCP Protocol Lab 2026', icon: Sparkles, primaryActionLabel: 'MCP Browser Studio', primaryActionTarget: 'mcp-browser' },
  { id: 'mcp-browser', label: 'MCP Browser Studio (CDP)', icon: Globe, primaryActionLabel: 'Testy i Workflowy Pro', primaryActionTarget: 'testing-workflows-pro' },
  { id: 'testing-workflows-pro', label: 'Testy Pracy i Workflowy Pro', icon: ShieldCheck, primaryActionLabel: 'MCP Browser Studio', primaryActionTarget: 'mcp-browser' },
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

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)
  const [session, setSession] = useState<SessionInfo | null>(null)

  const [section, setSection] = useState<NavSection>('overview')
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null)
  const [dojoPrefillDraft, setDojoPrefillDraft] = useState<DojoRunPrefillDraft | null>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')

  const [overview, setOverview] = useState<OverviewResponse | null>(null)
  const [overviewLoading, setOverviewLoading] = useState(false)
  const [overviewError, setOverviewError] = useState<string | null>(null)
  const [refreshSignal, setRefreshSignal] = useState(0)

  const [sseConnected, setSseConnected] = useState(false)
  const [lastSyncIso, setLastSyncIso] = useState<string | null>(null)
  const streamCleanupRef = useRef<(() => void) | null>(null)

  const [liveGpuOverloadAlert, setLiveGpuOverloadAlert] =
    useState<DojoGpuOverloadAlertEvent | null>(null)
  const [liveVramOverloadAlert, setLiveVramOverloadAlert] =
    useState<DojoVramOverloadAlertEvent | null>(null)
  const [gpuAlertMode, setGpuAlertMode] =
    useState<DojoGpuAlertNotificationMode>('visual_and_audio')
  const [gpuAudioCooldownMs, setGpuAudioCooldownMs] = useState<number>(8000)

  useEffect(() => {
    const root = document.documentElement
    if (theme === 'dark') {
      root.classList.add('dark')
    } else {
      root.classList.remove('dark')
    }
  }, [theme])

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

  const syncInitialDojoGpuAlertState = useCallback(async () => {
    if (!session) return
    try {
      const hw = await apiRequest<DojoRealtimeHardwareMonitorReport>('/api/dojo/hardware-monitor')
      if (hw.config) {
        setGpuAlertMode(hw.config.alertNotificationMode ?? 'visual_and_audio')
        setGpuAudioCooldownMs(hw.config.audioAlertCooldownMs ?? 8000)
      }
      if (hw.gpuOverloadActive && hw.activeGpuOverloadAlert && !hw.activeGpuOverloadAlert.acknowledged) {
        setLiveGpuOverloadAlert(hw.activeGpuOverloadAlert)
      }
      if (hw.vramOverloadActive && hw.activeVramOverloadAlert && !hw.activeVramOverloadAlert.acknowledged) {
        setLiveVramOverloadAlert(hw.activeVramOverloadAlert)
      }
    } catch {
      // Ignore transient initial hardware fetch errors
    }
  }, [session])

  // Real-time SSE connection with one-time ticket
  useEffect(() => {
    if (!session) return
    let active = true
    void fetchOverview()
    void syncInitialDojoGpuAlertState()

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
            if (msg.type === 'dojo_gpu_overload_alert' && msg.payload) {
              const maybeAlert = msg.payload.alert as DojoGpuOverloadAlertEvent | undefined
              const maybeCfg = msg.payload.config as
                | DojoRealtimeHardwareMonitorReport['config']
                | undefined
              if (maybeCfg?.alertNotificationMode) {
                setGpuAlertMode(maybeCfg.alertNotificationMode)
              }
              if (typeof maybeCfg?.audioAlertCooldownMs === 'number') {
                setGpuAudioCooldownMs(maybeCfg.audioAlertCooldownMs)
              }
              if (maybeAlert && !maybeAlert.acknowledged) {
                setLiveGpuOverloadAlert(maybeAlert)
              }
            } else if (msg.type === 'dojo_gpu_overload_acknowledged') {
              setLiveGpuOverloadAlert(null)
            } else if (msg.type === 'dojo_vram_overload_alert' && msg.payload) {
              const maybeVramAlert = msg.payload.alert as DojoVramOverloadAlertEvent | undefined
              const maybeCfg = msg.payload.config as
                | DojoRealtimeHardwareMonitorReport['config']
                | undefined
              if (maybeCfg?.alertNotificationMode) {
                setGpuAlertMode(maybeCfg.alertNotificationMode)
              }
              if (typeof maybeCfg?.audioAlertCooldownMs === 'number') {
                setGpuAudioCooldownMs(maybeCfg.audioAlertCooldownMs)
              }
              if (maybeVramAlert && !maybeVramAlert.acknowledged) {
                setLiveVramOverloadAlert(maybeVramAlert)
              }
            } else if (msg.type === 'dojo_vram_overload_acknowledged') {
              setLiveVramOverloadAlert(null)
            } else if (
              msg.type === 'coordination_hub_updated' &&
              msg.payload?.action === 'dojo_hardware_monitor_configured'
            ) {
              const cfg = msg.payload.config as
                | DojoRealtimeHardwareMonitorReport['config']
                | undefined
              if (cfg?.alertNotificationMode) {
                setGpuAlertMode(cfg.alertNotificationMode)
              }
              if (typeof cfg?.audioAlertCooldownMs === 'number') {
                setGpuAudioCooldownMs(cfg.audioAlertCooldownMs)
              }
            }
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
  }, [session, fetchOverview, syncInitialDojoGpuAlertState])

  async function handleChangeGpuAlertMode(nextMode: DojoGpuAlertNotificationMode) {
    setGpuAlertMode(nextMode)
    if (nextMode === 'visual_and_audio') {
      void unlockGpuAlertAudioContext()
    }
    try {
      await apiRequest('/api/dojo/hardware-monitor/config', {
        method: 'PATCH',
        body: { alertNotificationMode: nextMode },
      })
    } catch {
      // Keep local preference if session lacks traces:write scope
    }
  }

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
      <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-center space-y-3">
          {authError ? (
            <>
              <p className="text-sm font-semibold text-red-600 dark:text-red-400">Błąd uruchamiania konsoli</p>
              <p className="text-xs text-slate-600 dark:text-slate-400">{authError}</p>
              <button
                type="button"
                onClick={() => void loadAuthStatus()}
                className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-500 cursor-pointer"
              >
                Ponów połączenie
              </button>
            </>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">Łączenie z serwerem MCP-AIO…</p>
          )}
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
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex">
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
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white dark:bg-[#111827] border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-14 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Wrench className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-sm font-bold tracking-tight block truncate">MCP-AIO</span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">
                Workspace &amp; Agent Evolution
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            aria-label="Zamknij menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Główna nawigacja">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = section === item.id
            const showApprovalCount = item.id === 'approvals' && pendingApprovals > 0
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full px-3 py-2 rounded-md text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-600/10 text-blue-700 dark:text-blue-400'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {showApprovalCount && (
                  <span className="font-mono tabular-nums text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                    {pendingApprovals}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        {/* Sidebar Footer: Stream Sync State, Theme Toggle & Logout */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className={`font-medium ${sseConnected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                Strumień: {sseConnected ? 'Połączono' : 'Rozłączono'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Sync: {formatRelativeSeconds(lastSyncIso)}
              </p>
            </div>
            <button
              type="button"
              onClick={triggerGlobalSync}
              title="Synchronizuj dane"
              className="p-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Synchronizuj"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${overviewLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Jasny' : 'Ciemny'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Wyloguj</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* 1-row Top Bar: Breadcrumb + Real-Time Global Search + Contextual Primary Action */}
        <header className="h-14 px-4 sm:px-6 bg-white dark:bg-[#111827] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 sm:gap-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
              aria-label="Otwórz nawigację"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs min-w-0">
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline whitespace-nowrap shrink-0">MCP-AIO</span>
              <span className="text-slate-400 hidden sm:inline shrink-0">/</span>
              <h1 className="text-sm font-semibold truncate max-w-[140px] xl:max-w-[240px]">{currentNav.label}</h1>
            </div>
          </div>

          <GlobalMcpSearchBar
            refreshSignal={refreshSignal}
            onNavigate={handleNavigate}
          />

          <div className="flex items-center gap-3 shrink-0">
            <AgentStateSyncBar
              refreshSignal={refreshSignal}
              onCrossTabMutationReceived={() => {
                setLastSyncIso(new Date().toISOString())
                triggerGlobalSync()
              }}
              onNavigate={(nextSec) => handleNavigate(nextSec)}
            />
            <span className="hidden xl:inline text-xs font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
              {session.label} ({session.role})
            </span>
            {currentNav.primaryActionTarget && (
              <button
                type="button"
                onClick={() => handleNavigate(currentNav.primaryActionTarget!)}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                {currentNav.primaryActionLabel}
              </button>
            )}
          </div>
        </header>

        <DojoGpuOverloadRealtimeAlertBanner
          liveAlert={liveGpuOverloadAlert}
          notificationMode={gpuAlertMode}
          cooldownMs={gpuAudioCooldownMs}
          currentSection={section}
          onChangeMode={(m) => void handleChangeGpuAlertMode(m)}
          onAcknowledged={() => {
            setLiveGpuOverloadAlert(null)
            setRefreshSignal((s) => s + 1)
          }}
          onOpenDojoMonitor={() => handleNavigate('dojo')}
        />

        <DojoVramOverloadRealtimeAlertBanner
          liveAlert={liveVramOverloadAlert}
          notificationMode={gpuAlertMode}
          cooldownMs={gpuAudioCooldownMs}
          currentSection={section}
          onChangeMode={(m) => void handleChangeGpuAlertMode(m)}
          onAcknowledged={() => {
            setLiveVramOverloadAlert(null)
            setRefreshSignal((s) => s + 1)
          }}
          onOpenDojoMonitor={() => handleNavigate('dojo')}
        />

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {section === 'overview' && (
            <OverviewView
              data={overview}
              loading={overviewLoading}
              error={overviewError}
              onRefresh={triggerGlobalSync}
              onNavigate={handleNavigate}
            />
          )}
          {section === 'inference' && (
            <InferenceProvidersView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'workflows' && (
            <WorkflowsRagView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'prompts' && <PromptsProcessesView refreshSignal={refreshSignal} />}
          {section === 'mcp-catalog' && (
            <McpCatalogBridgeView
              refreshSignal={refreshSignal}
              initialEntityId={selectedEntityId}
              onNavigate={handleNavigate}
            />
          )}
          {section === 'mcp-fleet' && (
            <McpFleetOverviewView
              refreshSignal={refreshSignal}
              initialEntityId={selectedEntityId}
              onNavigate={handleNavigate}
            />
          )}
          {section === 'mcp-protocol-lab' && (
            <McpProtocolLabView
              refreshSignal={refreshSignal}
              initialTab={selectedEntityId}
              onNavigate={handleNavigate}
            />
          )}
          {section === 'mcp-browser' && <McpBrowserStudioView refreshSignal={refreshSignal} />}
          {section === 'testing-workflows-pro' && (
            <TestingWorkflowsProView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'agent-command-hub' && (
            <AgentCommandHubView
              refreshSignal={refreshSignal}
              initialEntityId={selectedEntityId}
              onNavigate={handleNavigate}
            />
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
          {section === 'approvals' && (
            <ApprovalsPoliciesView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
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

        {/* System-Level Resource Notification Service Toast Overlay (80% Token & Memory Budget Polling + Direct Task Pause) */}
        <ResourceNotificationToasts
          refreshTick={refreshSignal}
          onNavigate={(nextSec) => handleNavigate(nextSec)}
        />
      </div>
    </div>
  )
}
