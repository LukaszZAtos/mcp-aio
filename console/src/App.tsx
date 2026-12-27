import {
  Activity,
  Blocks,
  BookMarked,
  Bot,
  CalendarClock,
  Check,
  Clock,
  Coins,
  Compass,
  Copy,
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
  ListChecks,
  LogOut,
  Languages,
  Menu,
  MessageSquareText,
  Network,
  Palette,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  Webhook,
  Workflow,
  Wrench,
  X,
} from 'lucide-react'
import { ViewBoundary } from './components/ViewBoundary'
import { Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import { SettingsModal } from './components/SettingsModal'
import {
  applyLang,
  getLang,
  isSectionLangLoaded,
  langLabel,
  loadLangForSection,
  loadSectionLang,
  saveLang,
  setLang,
  t,
  type CatalogKey,
  type Lang,
} from './lib/i18n'
import { applyTheme, readTheme, saveTheme, type ThemeId, themeName } from './lib/theme'
import { ViewSearchProvider } from './lib/view-state'
import { composeViewUrl, parseViewUrl } from './lib/view-url'
import { readDeepLink, routeDeepLinkUrl, withDeepLinkParams } from './lib/deep-link'
import { resolvePaletteTarget, type PaletteCall, type PaletteOption, type PaletteSetting, type PaletteTool } from './lib/palette-search'
import { usePaletteShortcut } from './lib/use-palette-shortcut'
import { installTableKeyboard } from './lib/table-keyboard'

import { AuthGate } from './components/AuthGate'
import {
  apiRequest,
  copyTextSafe,
  formatRelativeSeconds,
  openRealtimeEventStream,
  setMemoryBearerToken,
  setUnauthorizedHandler,
} from './lib/api'
import type { AuthStatusResponse, DojoRunPrefillDraft, NavSection, OverviewResponse, SessionInfo } from './types'

















import { OverviewView } from './views/OverviewView'

// Every view except the first screen loads on its own chunk, so the initial
// download stays small. The console opens on the overview, so only that view
// and the shell ship in the first bundle.
const AccessSecretsView = lazy(() =>
  import('./views/AccessSecretsView').then((m) => ({ default: m.AccessSecretsView })),
)
const AgentPanelView = lazy(() =>
  import('./views/AgentPanelView').then((m) => ({ default: m.AgentPanelView })),
)
const McpAppsPreviewView = lazy(() =>
  import('./views/McpAppsPreviewView').then((m) => ({ default: m.McpAppsPreviewView })),
)
const AgentCollaborationView = lazy(() =>
  import('./views/AgentCollaborationView').then((m) => ({ default: m.AgentCollaborationView })),
)
const AgentControlCenterView = lazy(() =>
  import('./views/AgentControlCenterView').then((m) => ({ default: m.AgentControlCenterView })),
)
const AgentHealthView = lazy(() =>
  import('./views/AgentHealthView').then((m) => ({ default: m.AgentHealthView })),
)
const AgentInteractionLogView = lazy(() =>
  import('./views/AgentInteractionLogView').then((m) => ({ default: m.AgentInteractionLogView })),
)
const AgentTimelineDebuggerView = lazy(() =>
  import('./views/AgentTimelineDebuggerView').then((m) => ({ default: m.AgentTimelineDebuggerView })),
)
const ApprovalsPoliciesView = lazy(() =>
  import('./views/ApprovalsPoliciesView').then((m) => ({ default: m.ApprovalsPoliciesView })),
)
const AutomationsBrowserView = lazy(() =>
  import('./views/AutomationsBrowserView').then((m) => ({ default: m.AutomationsBrowserView })),
)
const BatchRunnerView = lazy(() =>
  import('./views/BatchRunnerView').then((m) => ({ default: m.BatchRunnerView })),
)
const CloudflarePagesView = lazy(() =>
  import('./views/CloudflarePagesView').then((m) => ({ default: m.CloudflarePagesView })),
)
const DojoRunsView = lazy(() =>
  import('./views/DojoRunsView').then((m) => ({ default: m.DojoRunsView })),
)
const DojoSchedulerView = lazy(() =>
  import('./views/DojoSchedulerView').then((m) => ({ default: m.DojoSchedulerView })),
)
const GitControlView = lazy(() =>
  import('./views/GitControlView').then((m) => ({ default: m.GitControlView })),
)
const GraphMemoryView = lazy(() =>
  import('./views/GraphMemoryView').then((m) => ({ default: m.GraphMemoryView })),
)
const InferenceProvidersView = lazy(() =>
  import('./views/InferenceProvidersView').then((m) => ({ default: m.InferenceProvidersView })),
)
const McpCatalogBridgeView = lazy(() =>
  import('./views/McpCatalogBridgeView').then((m) => ({ default: m.McpCatalogBridgeView })),
)
const MemoryFusionView = lazy(() =>
  import('./views/MemoryFusionView').then((m) => ({ default: m.MemoryFusionView })),
)
const PerformanceHeatmapView = lazy(() =>
  import('./views/PerformanceHeatmapView').then((m) => ({ default: m.PerformanceHeatmapView })),
)
const ProductMetricsView = lazy(() =>
  import('./views/ProductMetricsView').then((m) => ({ default: m.ProductMetricsView })),
)
const ProjectOrchestratorView = lazy(() =>
  import('./views/ProjectOrchestratorView').then((m) => ({ default: m.ProjectOrchestratorView })),
)
const PromptsProcessesView = lazy(() =>
  import('./views/PromptsProcessesView').then((m) => ({ default: m.PromptsProcessesView })),
)
const ReflectionsTracesView = lazy(() =>
  import('./views/ReflectionsTracesView').then((m) => ({ default: m.ReflectionsTracesView })),
)
const SecureSandboxesView = lazy(() =>
  import('./views/SecureSandboxesView').then((m) => ({ default: m.SecureSandboxesView })),
)
const SkillsEvalsView = lazy(() =>
  import('./views/SkillsEvalsView').then((m) => ({ default: m.SkillsEvalsView })),
)
const SqliteDatabaseView = lazy(() =>
  import('./views/SqliteDatabaseView').then((m) => ({ default: m.SqliteDatabaseView })),
)
const TrainingSessionsView = lazy(() =>
  import('./views/TrainingSessionsView').then((m) => ({ default: m.TrainingSessionsView })),
)
const WorkflowsRagView = lazy(() =>
  import('./views/WorkflowsRagView').then((m) => ({ default: m.WorkflowsRagView })),
)
const WorkspaceTasksView = lazy(() =>
  import('./views/WorkspaceTasksView').then((m) => ({ default: m.WorkspaceTasksView })),
)
const OptimizationJournalView = lazy(() =>
  import('./views/OptimizationJournalView').then((m) => ({ default: m.OptimizationJournalView })),
)
const TeamSkillMatrixView = lazy(() =>
  import('./views/TeamSkillMatrixView').then((m) => ({ default: m.TeamSkillMatrixView })),
)
const AgentCostAttributionView = lazy(() =>
  import('./views/CostAttributionVaultView').then((m) => ({ default: m.AgentCostAttributionView })),
)
const KnowledgeVaultView = lazy(() =>
  import('./views/CostAttributionVaultView').then((m) => ({ default: m.KnowledgeVaultView })),
)
const AgentSetupAssistantView = lazy(() =>
  import('./views/AgentSetupAssistantView').then((m) => ({ default: m.AgentSetupAssistantView })),
)
const AgentEfficiencyHubView = lazy(() =>
  import('./views/AgentEfficiencyHubView').then((m) => ({ default: m.AgentEfficiencyHubView })),
)
const AgentBrainstormingView = lazy(() =>
  import('./views/AgentBrainstormingView').then((m) => ({ default: m.AgentBrainstormingView })),
)
const AgentCoordinationHubView = lazy(() =>
  import('./views/AgentCoordinationHubView').then((m) => ({ default: m.AgentCoordinationHubView })),
)
const AgentEvalView = lazy(() =>
  import('./views/AgentEvalView').then((m) => ({ default: m.AgentEvalView })),
)
const QualityView = lazy(() =>
  import('./views/QualityView').then((m) => ({ default: m.QualityView })),
)
const LearningView = lazy(() =>
  import('./views/LearningView').then((m) => ({ default: m.LearningView })),
)
const SearchProbeView = lazy(() =>
  import('./views/SearchProbeView').then((m) => ({ default: m.SearchProbeView })),
)
const FeedbackView = lazy(() =>
  import('./views/FeedbackView').then((m) => ({ default: m.FeedbackView })),
)
const ConsentsView = lazy(() =>
  import('./views/ConsentsView').then((m) => ({ default: m.ConsentsView })),
)
const DiscoveryView = lazy(() =>
  import('./views/DiscoveryView').then((m) => ({ default: m.DiscoveryView })),
)
const DeliveriesView = lazy(() =>
  import('./views/DeliveriesView').then((m) => ({ default: m.DeliveriesView })),
)
const CallHealthView = lazy(() =>
  import('./views/CallHealthView').then((m) => ({ default: m.CallHealthView })),
)
const CostsView = lazy(() =>
  import('./views/CostsView').then((m) => ({ default: m.CostsView })),
)
const RepoHealthCostView = lazy(() =>
  import('./views/RepoHealthCostView').then((m) => ({ default: m.RepoHealthCostView })),
)
const SkillsGateView = lazy(() =>
  import('./views/SkillsGateView').then((m) => ({ default: m.SkillsGateView })),
)
const AuditView = lazy(() =>
  import('./views/AuditView').then((m) => ({ default: m.AuditView })),
)
const McpFleetOverviewView = lazy(() =>
  import('./views/McpFleetOverviewView').then((m) => ({ default: m.McpFleetOverviewView })),
)



















import { ResourceNotificationToasts } from './components/ResourceNotificationToasts'
import { AgentStateSyncBar } from './components/AgentStateSyncBar'
import { CommandPalette } from './components/CommandPalette'

interface NavItem {
  id: NavSection
  labelKey: CatalogKey
  icon: typeof LayoutDashboard
  actionKey: CatalogKey
  primaryActionTarget?: NavSection
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', labelKey: 'nav.overview', icon: LayoutDashboard, actionKey: 'nav.action.efficiency-audit', primaryActionTarget: 'agent-efficiency' },
  { id: 'product', labelKey: 'nav.product', icon: Gauge, actionKey: 'nav.action.efficiency-audit', primaryActionTarget: 'agent-efficiency' },
  { id: 'agent-efficiency', labelKey: 'nav.agent-efficiency', icon: Sparkles, actionKey: 'nav.dojo', primaryActionTarget: 'dojo' },
  { id: 'agent-setup', labelKey: 'nav.agent-setup', icon: Wrench, actionKey: 'nav.dojo', primaryActionTarget: 'dojo' },
  { id: 'agents', labelKey: 'nav.agents', icon: Users, actionKey: 'nav.coordination-hub', primaryActionTarget: 'coordination-hub' },
  { id: 'inference', labelKey: 'nav.inference', icon: Cpu, actionKey: 'nav.dojo', primaryActionTarget: 'dojo' },
  { id: 'workflows', labelKey: 'nav.workflows', icon: Workflow, actionKey: 'nav.inference', primaryActionTarget: 'inference' },
  { id: 'prompts', labelKey: 'nav.prompts', icon: FileCode2, actionKey: 'nav.action.mcp-catalog', primaryActionTarget: 'mcp-catalog' },
  { id: 'mcp-catalog', labelKey: 'nav.mcp-catalog', icon: Blocks, actionKey: 'nav.mcp-fleet', primaryActionTarget: 'mcp-fleet' },
  { id: 'mcp-fleet', labelKey: 'nav.mcp-fleet', icon: Globe, actionKey: 'nav.mcp-catalog', primaryActionTarget: 'mcp-catalog' },
  { id: 'dojo', labelKey: 'nav.dojo', icon: Play, actionKey: 'nav.timeline', primaryActionTarget: 'timeline' },
  { id: 'brainstorming', labelKey: 'nav.brainstorming', icon: Network, actionKey: 'nav.coordination-hub', primaryActionTarget: 'coordination-hub' },
  { id: 'coordination-hub', labelKey: 'nav.coordination-hub', icon: Users, actionKey: 'nav.orchestrator', primaryActionTarget: 'orchestrator' },
  { id: 'orchestrator', labelKey: 'nav.orchestrator', icon: Compass, actionKey: 'nav.dojo-scheduler', primaryActionTarget: 'dojo-scheduler' },
  { id: 'collaboration', labelKey: 'nav.collaboration', icon: Users, actionKey: 'nav.action.interaction-log', primaryActionTarget: 'interaction-log' },
  { id: 'interaction-log', labelKey: 'nav.interaction-log', icon: MessageSquareText, actionKey: 'nav.collaboration', primaryActionTarget: 'collaboration' },
  { id: 'dojo-scheduler', labelKey: 'nav.dojo-scheduler', icon: CalendarClock, actionKey: 'nav.orchestrator', primaryActionTarget: 'orchestrator' },
  { id: 'timeline', labelKey: 'nav.timeline', icon: History, actionKey: 'nav.dojo', primaryActionTarget: 'dojo' },
  { id: 'batches', labelKey: 'nav.batches', icon: Layers, actionKey: 'nav.dojo', primaryActionTarget: 'dojo' },
  { id: 'approvals', labelKey: 'nav.approvals', icon: ShieldCheck, actionKey: 'nav.action.dojo-ai', primaryActionTarget: 'dojo' },
  { id: 'sandboxes', labelKey: 'nav.sandboxes', icon: FolderLock, actionKey: 'nav.approvals', primaryActionTarget: 'approvals' },
  { id: 'git', labelKey: 'nav.git', icon: GitBranch, actionKey: 'nav.action.workspace', primaryActionTarget: 'workspace' },
  { id: 'database', labelKey: 'nav.database', icon: Database, actionKey: 'nav.action.mcp-catalog', primaryActionTarget: 'mcp-catalog' },
  { id: 'automations', labelKey: 'nav.automations', icon: Clock, actionKey: 'nav.action.dojo-ai', primaryActionTarget: 'dojo' },
  { id: 'skills-evals', labelKey: 'nav.skills-evals', icon: Sparkles, actionKey: 'nav.skill-matrix', primaryActionTarget: 'skill-matrix' },
  { id: 'skill-matrix', labelKey: 'nav.skill-matrix', icon: Grid, actionKey: 'nav.training', primaryActionTarget: 'training' },
  { id: 'training', labelKey: 'nav.training', icon: GraduationCap, actionKey: 'nav.dojo', primaryActionTarget: 'dojo' },
  { id: 'agent-ux-eval', labelKey: 'nav.agent-ux-eval', icon: ShieldCheck, actionKey: 'nav.action.efficiency-audit' },
  { id: 'quality', labelKey: 'nav.quality', icon: Search, actionKey: 'nav.action.efficiency-audit' },
  { id: 'learning', labelKey: 'nav.learning', icon: GraduationCap, actionKey: 'nav.action.efficiency-audit' },
  { id: 'search', labelKey: 'nav.search', icon: Search, actionKey: 'nav.action.efficiency-audit' },
  { id: 'feedback', labelKey: 'nav.feedback', icon: MessageSquareText, actionKey: 'nav.action.efficiency-audit' },
  { id: 'consents', labelKey: 'nav.consents', icon: ShieldAlert, actionKey: 'nav.action.efficiency-audit' },
  { id: 'discovery', labelKey: 'nav.discovery', icon: BookMarked, actionKey: 'nav.action.efficiency-audit' },
  { id: 'deliveries', labelKey: 'nav.deliveries', icon: Webhook, actionKey: 'nav.action.efficiency-audit' },
  { id: 'call-health', labelKey: 'nav.call-health', icon: HeartPulse, actionKey: 'nav.action.efficiency-audit' },
  { id: 'costs', labelKey: 'nav.costs', icon: Coins, actionKey: 'nav.action.efficiency-audit' },
  { id: 'health-cost', labelKey: 'nav.health-cost', icon: Activity, actionKey: 'nav.action.efficiency-audit' },
  { id: 'skills', labelKey: 'nav.skills', icon: ListChecks, actionKey: 'nav.action.efficiency-audit' },
  { id: 'audit', labelKey: 'nav.audit', icon: History, actionKey: 'nav.action.efficiency-audit' },
  { id: 'heatmap', labelKey: 'nav.heatmap', icon: Flame, actionKey: 'nav.dojo', primaryActionTarget: 'dojo' },
  { id: 'health', labelKey: 'nav.health', icon: HeartPulse, actionKey: 'nav.heatmap', primaryActionTarget: 'heatmap' },
  { id: 'reflections', labelKey: 'nav.reflections', icon: Activity, actionKey: 'nav.skills', primaryActionTarget: 'skills' },
  { id: 'graph', labelKey: 'nav.graph', icon: Network, actionKey: 'nav.memory-fusion', primaryActionTarget: 'memory-fusion' },
  { id: 'memory-fusion', labelKey: 'nav.memory-fusion', icon: GitMerge, actionKey: 'nav.reflections', primaryActionTarget: 'reflections' },
  { id: 'workspace', labelKey: 'nav.workspace', icon: FolderGit2, actionKey: 'nav.git', primaryActionTarget: 'git' },
  { id: 'cloudflare', labelKey: 'nav.cloudflare', icon: Globe, actionKey: 'nav.approvals', primaryActionTarget: 'approvals' },
  { id: 'access', labelKey: 'nav.access', icon: KeyRound, actionKey: 'nav.optimization-journal', primaryActionTarget: 'optimization-journal' },
  { id: 'agent-panel', labelKey: 'nav.agent-panel', icon: Bot, actionKey: 'nav.action.efficiency-audit' },
  { id: 'mcp-apps', labelKey: 'nav.mcp-apps', icon: Blocks, actionKey: 'nav.action.efficiency-audit', primaryActionTarget: 'agent-panel' },
  { id: 'optimization-journal', labelKey: 'nav.optimization-journal', icon: Sparkles, actionKey: 'nav.cost-attribution', primaryActionTarget: 'cost-attribution' },
  { id: 'cost-attribution', labelKey: 'nav.cost-attribution', icon: Coins, actionKey: 'nav.knowledge-vault', primaryActionTarget: 'knowledge-vault' },
  { id: 'knowledge-vault', labelKey: 'nav.knowledge-vault', icon: BookMarked, actionKey: 'nav.agent-setup', primaryActionTarget: 'agent-setup' },
]

const NAV_IDS = NAV_ITEMS.map((item) => item.id)
const URL_OPTIONS = { views: NAV_IDS } as const

/**
 * The route, the search and the open tab come from the URL, so a link opens the
 * same screen and a reload keeps the state. `parseViewUrl` drops a value it does
 * not know, which is what keeps a hand-edited link from breaking a view.
 */
function readViewState() {
  try {
    return parseViewUrl(window.location.search, URL_OPTIONS)
  } catch {
    return { view: 'overview', q: '', tab: null }
  }
}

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

// R407: a non-default route waits for its own Polish catalog chunk before it
// renders, in parallel with the lazy view import. The default overview route
// keeps its words in the core catalog, so it renders on the first paint.
function RouteLangGate({ route, lang, children }: { route: NavSection; lang: Lang; children: ReactNode }) {
  const [ready, setReady] = useState(() => isSectionLangLoaded(route, lang))

  useEffect(() => {
    if (isSectionLangLoaded(route, lang)) {
      setReady(true)
      return
    }
    let alive = true
    setReady(false)
    loadSectionLang(route, lang)
      .then(() => {
        if (alive) setReady(true)
      })
      .catch(() => {
        if (alive) setReady(true)
      })
    return () => {
      alive = false
    }
  }, [route, lang])

  if (!ready) {
    return (
      <p className="p-4 text-ph-dim" role="status">
        {t('app.connecting')}
      </p>
    )
  }
  return <>{children}</>
}

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)
  const [session, setSession] = useState<SessionInfo | null>(null)

  // `?view=dojo` opens that section on load. The width proof walks the whole
  // navigation this way; without it every run would start on Overview.
  const [section, setSection] = useState<NavSection>(() => readViewState().view as NavSection)
  // `?q=` is the one search box for every list and table; it debounces into the
  // URL so typing does not write a history entry per key.
  const [query, setQuery] = useState<string>(() => readViewState().q)
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The deep link names the open tool and the catalog filters, so a pasted
  // `?view=mcp-catalog&tool=<name>` opens the same screen after login too.
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(() => readDeepLink(window.location.search).tool)
  const [deepProfile, setDeepProfile] = useState<string | null>(() => readDeepLink(window.location.search).profile)
  const [deepGroup, setDeepGroup] = useState<string | null>(() => readDeepLink(window.location.search).group)
  const [linkCopied, setLinkCopied] = useState(false)
  const [dojoPrefillDraft, setDojoPrefillDraft] = useState<DojoRunPrefillDraft | null>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [phosphor, setPhosphor] = useState<Phosphor>(() => readPhosphor())
  const [theme, setTheme] = useState<ThemeId>(() => readTheme())
  const [lang, setLangState] = useState<Lang>(() => getLang())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [paletteKeys, setPaletteKeys] = useState(false)
  const [paletteTools, setPaletteTools] = useState<PaletteTool[]>([])
  const [paletteCalls, setPaletteCalls] = useState<PaletteCall[]>([])
  const [paletteToolsLoading, setPaletteToolsLoading] = useState(false)
  const [paletteCallsLoading, setPaletteCallsLoading] = useState(false)
  const [paletteToolsError, setPaletteToolsError] = useState(false)
  const [paletteCallsError, setPaletteCallsError] = useState(false)
  const [paletteRecent, setPaletteRecent] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('console.palette.recent') || '[]') as unknown
      return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string').slice(0, 12) : []
    } catch {
      return []
    }
  })
  const paletteSourcesLoadedRef = useRef(false)

  function rememberPaletteOption(option: PaletteOption) {
    setPaletteRecent((current) => {
      const next = [option.key, ...current.filter((key) => key !== option.key)].slice(0, 12)
      try {
        localStorage.setItem('console.palette.recent', JSON.stringify(next))
      } catch {
        // A private window keeps the order in memory for this session.
      }
      return next
    })
  }

  usePaletteShortcut(() => {
    setPaletteKeys(false)
    setPaletteOpen((open) => !open)
  })
  // `g` waits for the next key, the way a vim user expects.
  const goPendingRef = useRef(false)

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

  useEffect(() => installTableKeyboard(), [])

  useEffect(() => {
    applyLang(lang)
    document.title = t('app.title')
    const description = document.querySelector('meta[name="description"]')
    if (description) description.setAttribute('content', t('app.description'))
  }, [lang])

  /**
   * One writer for the three parameters. It reads the live query string first,
   * because the open tab is written by the mounted view, not by this component.
   * A route change pushes, so Back returns to the previous route and search.
   */
  function writeUrl(
    next: {
      view?: string
      q?: string
      tab?: string | null
      tool?: string | null
      profile?: string | null
      group?: string | null
    },
    mode: 'push' | 'replace',
  ) {
    const base = window.location.search
    const current = readViewState()
    // A search or a route change that does not name the tab keeps the open one,
    // because the mounted view owns that value, not this component.
    const liveTab = new URLSearchParams(base.startsWith('?') ? base.slice(1) : base).get('tab')
    const merged = {
      view: next.view ?? current.view,
      q: next.q ?? current.q,
      tab: next.tab === undefined ? liveTab : next.tab,
    }
    let search = composeViewUrl(base, merged, URL_OPTIONS)
    const namesDeep = 'tool' in next || 'profile' in next || 'group' in next
    if (namesDeep) {
      search = withDeepLinkParams(search, {
        tool: next.tool ?? null,
        profile: next.profile ?? null,
        group: next.group ?? null,
      })
    } else if (next.view !== undefined) {
      // A plain route change must not carry the old tool or filter to the new screen.
      search = withDeepLinkParams(search, { tool: null, profile: null, group: null })
    }
    try {
      const url = `${window.location.pathname}${search}${window.location.hash}`
      if (mode === 'push') window.history.pushState(null, '', url)
      else window.history.replaceState(null, '', url)
    } catch {
      // No history object means the state stays in memory.
    }
  }

  function cancelSearchWrite() {
    if (searchTimerRef.current !== null) clearTimeout(searchTimerRef.current)
    searchTimerRef.current = null
  }

  function changeSearch(text: string, immediate = false) {
    setQuery(text)
    cancelSearchWrite()
    if (immediate) {
      writeUrl({ q: text }, 'replace')
      return
    }
    searchTimerRef.current = setTimeout(() => {
      searchTimerRef.current = null
      writeUrl({ q: text }, 'replace')
    }, 250)
  }

  // Back and Forward bring the previous route and its search back.
  useEffect(() => {
    const onPop = () => {
      cancelSearchWrite()
      const next = readViewState()
      const deep = readDeepLink(window.location.search)
      setSection(next.view as NavSection)
      setQuery(next.q)
      setSelectedEntityId(deep.tool)
      setDeepProfile(deep.profile)
      setDeepGroup(deep.group)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // Escape clears the search from whichever search field has focus, so every
  // route behaves the same and no view has to wire the key itself.
  const clearSearchRef = useRef(changeSearch)
  clearSearchRef.current = changeSearch
  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const focused = document.activeElement
      if (!(focused instanceof HTMLInputElement)) return
      const isSearch =
        focused.type === 'search' || (focused.value.length > 0 && focused.value === readViewState().q)
      if (!isSearch) return
      event.preventDefault()
      clearSearchRef.current('', true)
      focused.blur()
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [])

  useEffect(() => () => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
  }, [])

  function cyclePhosphor() {
    setPhosphor((current) => PHOSPHORS[(PHOSPHORS.indexOf(current) + 1) % PHOSPHORS.length]!)
  }

  // `c` swaps the phosphor, the way the `main` site does. Cmd/Ctrl+K opens the
  // palette, `?` lists the shortcuts and `g` + a letter jumps to a route.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const typing = target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '?') {
        e.preventDefault()
        setPaletteKeys(true)
        setPaletteOpen(true)
        return
      }
      if (goPendingRef.current) {
        goPendingRef.current = false
        const letter = e.key.toLowerCase()
        const hit = NAV_ITEMS.find((item) => item.id.startsWith(letter))
        if (hit) {
          e.preventDefault()
          handleNavigate(hit.id)
        } else if (letter === 'm') {
          e.preventDefault()
          handleNavigate('product')
        }
        return
      }
      if (e.key.toLowerCase() === 'g') {
        goPendingRef.current = true
        return
      }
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
      setAuthError(err instanceof Error ? err.message : t('app.noConnection'))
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
      setOverviewError(err instanceof Error ? err.message : t('app.overviewError'))
    } finally {
      setOverviewLoading(false)
    }
  }, [session])

  const loadPaletteSources = useCallback(async () => {
    if (!session || paletteSourcesLoadedRef.current) return
    paletteSourcesLoadedRef.current = true
    setPaletteToolsLoading(true)
    setPaletteCallsLoading(true)
    const toolsRequest = apiRequest<unknown>('/api/tools/catalog')
      .then((raw) => {
        const list = Array.isArray((raw as { tools?: unknown })?.tools)
          ? ((raw as { tools: unknown[] }).tools ?? [])
          : []
        const mapped: PaletteTool[] = []
        for (const entry of list) {
          if (!entry || typeof entry !== 'object') continue
          const item = entry as { name?: unknown; title?: unknown; group?: unknown; profiles?: unknown; description?: unknown }
          if (typeof item.name !== 'string' || !item.name) continue
          mapped.push({
            name: item.name,
            title: typeof item.title === 'string' ? item.title : undefined,
            group: typeof item.group === 'string' && item.group ? item.group : 'system',
            profiles: Array.isArray(item.profiles)
              ? item.profiles.filter((value): value is string => typeof value === 'string')
              : [],
            description: typeof item.description === 'string' ? item.description : undefined,
          })
        }
        setPaletteTools(mapped)
        setPaletteToolsError(false)
      })
      .catch(() => {
        paletteSourcesLoadedRef.current = false
        setPaletteToolsError(true)
      })
      .finally(() => setPaletteToolsLoading(false))
    const callsRequest = apiRequest<unknown>('/api/audit?range=day&limit=10')
      .then((raw) => {
        const list = Array.isArray((raw as { items?: unknown })?.items)
          ? ((raw as { items: unknown[] }).items ?? [])
          : []
        const mapped: PaletteCall[] = []
        for (const entry of list) {
          if (!entry || typeof entry !== 'object') continue
          const item = entry as { id?: unknown; tool?: unknown; ts?: unknown; sessionId?: unknown }
          if (typeof item.id !== 'string' || !item.id || typeof item.tool !== 'string') continue
          mapped.push({
            id: item.id,
            tool: item.tool,
            ts: typeof item.ts === 'string' ? item.ts : '',
            sessionId: typeof item.sessionId === 'string' ? item.sessionId : undefined,
          })
        }
        setPaletteCalls(mapped)
        setPaletteCallsError(false)
      })
      .catch(() => {
        paletteSourcesLoadedRef.current = false
        setPaletteCallsError(true)
      })
      .finally(() => setPaletteCallsLoading(false))
    await Promise.all([toolsRequest, callsRequest])
  }, [session])

  useEffect(() => {
    if (!session) {
      paletteSourcesLoadedRef.current = false
      return
    }
    void loadPaletteSources()
  }, [session, loadPaletteSources])

  useEffect(() => {
    if (paletteOpen && session) void loadPaletteSources()
  }, [paletteOpen, session, loadPaletteSources])

  // Real-time SSE connection with one-time ticket
  useEffect(() => {
    if (!session) return
    void fetchOverview()
    const close = openRealtimeEventStream({
      onOpen: (reconnected) => {
        if (reconnected) {
          setRefreshSignal(s => s + 1)
          void fetchOverview()
        }
        setSseConnected(true)
        setLastSyncIso(new Date().toISOString())
      },
      onEvent: (msg) => {
        setLastSyncIso(msg.ts || new Date().toISOString())
        if (msg.type !== 'heartbeat' && msg.type !== 'connected') {
          setRefreshSignal((s) => s + 1)
          void fetchOverview()
        }
      },
      onDisconnect: () => setSseConnected(false),
    })
    streamCleanupRef.current = close
    return () => {
      close()
      streamCleanupRef.current = null
    }
  }, [session, fetchOverview])

  function handleAuthenticated(nextSession: SessionInfo) {
    setMemoryBearerToken(nextSession.sessionToken)
    setSession(nextSession)
    // A login keeps the deep link: a link to `?view=dojo` still opens Dojo,
    // and `?view=mcp-catalog&tool=<name>` still opens that tool.
    const asked = readViewState()
    const deep = readDeepLink(window.location.search)
    setSection(asked.view as NavSection)
    setQuery(asked.q)
    setSelectedEntityId(deep.tool)
    setDeepProfile(deep.profile)
    setDeepGroup(deep.group)
  }

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' })
    } catch {
      // Clear local memory state regardless
    }
    streamCleanupRef.current?.()
    cancelSearchWrite()
    setMemoryBearerToken(null)
    setSession(null)
    setOverview(null)
    setSseConnected(false)
    await loadAuthStatus()
  }

  function handleNavigate(
    nextSection: NavSection,
    entityId?: string,
    draft?: DojoRunPrefillDraft,
    deep?: { tool?: string | null; profile?: string | null; group?: string | null },
  ) {
    cancelSearchWrite()
    // The route lives in the URL, so a link opens the same screen. A new route
    // starts without the old search, tab, tool or filter.
    const nextTool = deep && 'tool' in deep ? deep.tool ?? null : nextSection === 'mcp-catalog' ? entityId ?? null : null
    const nextProfile = deep?.profile ?? null
    const nextGroup = deep?.group ?? null
    writeUrl(
      { view: nextSection, q: '', tab: null, tool: nextTool, profile: nextProfile, group: nextGroup },
      'push',
    )
    setQuery('')
    setSection(nextSection)
    setSelectedEntityId(nextTool ?? entityId ?? null)
    setDeepProfile(nextProfile)
    setDeepGroup(nextGroup)
    if (draft) {
      setDojoPrefillDraft(draft)
    } else if (nextSection !== 'dojo') {
      setDojoPrefillDraft(null)
    }
    setMobileMenuOpen(false)
  }

  const langRequestRef = useRef(0)

  // The language switches in place: every `t()` reads the current language on
  // render and `<main>` is keyed by it, while the session stays in memory. A
  // pinned `?lang=` in the URL follows the choice so the next load agrees.
  // R391: load the chosen catalog chunk first; a slow network keeps the current
  // language until the words are ready, and a newer click wins over an older one.
  async function selectLang(next: Lang) {
    if (next === lang) return
    const request = ++langRequestRef.current
    try {
      await loadLangForSection(next, section)
    } catch {
      return
    }
    if (request !== langRequestRef.current) return
    saveLang(next)
    setLang(next)
    setLangState(next)
    try {
      const url = new URL(window.location.href)
      if (url.searchParams.has('lang')) {
        url.searchParams.set('lang', next)
        window.history.replaceState(null, '', url)
      }
    } catch {
      // Without a URL (jsdom or a locked-down window) the saved choice still applies.
    }
    if (session) {
      // Let the new render commit the language before refreshing server-localized overview data.
      window.setTimeout(() => void fetchOverview(), 0)
    }
  }

  function triggerGlobalSync() {
    setRefreshSignal((s) => s + 1)
    void fetchOverview()
  }

  // Every `t()` below reads this, and <main> is keyed by it, so a switch
  // re-renders the whole console without a reload.
  setLang(lang)

  if (!authStatus) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-void p-6 text-ph">
        <div className="tube phosphor w-full max-w-md">
          <div className="tube-content flex flex-col gap-3 p-6">
            <div className="flex items-end gap-2 text-body">
              <span>MCP-AIO</span>
              <span className="leader" aria-hidden="true" />
              <span className="text-ph-dim">{t('app.bootStatus')}</span>
            </div>
            {authError ? (
              <>
                <p className="text-lead text-danger">{t('app.bootError')}</p>
                <p className="text-body text-ph-dim">{authError}</p>
                <button
                  type="button"
                  onClick={() => void loadAuthStatus()}
                  className="min-h-10 cursor-pointer border-2 border-ph px-3 text-body uppercase text-ph hover:bg-ph hover:text-ph-ink hover:[text-shadow:none]"
                >
                  {t('app.retry')}
                </button>
              </>
            ) : (
              <p className="text-lead text-ph-dim">{t('app.connecting')}</p>
            )}
          </div>
          <div className="tube-layer tube-scanlines" aria-hidden="true" />
          <div className="tube-layer tube-vignette" aria-hidden="true" />
        </div>
      </div>
    )
  }

  if (!session) {
    return (
      <AuthGate
        status={authStatus}
        lang={lang}
        onSelectLang={selectLang}
        onAuthenticated={handleAuthenticated}
      />
    )
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === section) ?? NAV_ITEMS[0]!
  const pendingApprovals = overview?.counts.pendingApprovals ?? 0

  return (
    <div className="relative flex min-h-screen bg-void text-ph">
      <a href="#main" className="skip-link">
        {t('app.skipToMain')}
      </a>
      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-bg/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar Navigation (256px) */}
      <aside
        aria-label={t('app.navLabel')}
        className={`fixed inset-y-0 left-0 z-50 flex w-[232px] shrink-0 flex-col border-r-2 border-ph-faint bg-glass transition-transform lg:sticky lg:inset-y-auto lg:top-0 lg:h-screen lg:translate-x-0 ${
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
              <span className="block truncate text-micro text-ph-dim">{t('app.tagline')}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-ph-dim hover:text-ph lg:hidden"
            aria-label={t('app.menuClose')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* A 232px rail with 30px rows. Each label is the short route name and
            never clipped: the full name is the tooltip and the route title. */}
        <nav className="flex-1 space-y-0 overflow-y-auto px-2 py-2" aria-label={t('app.navLabel')}>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = section === item.id
            const showApprovalCount = item.id === 'approvals' && pendingApprovals > 0
            const full = t(item.labelKey)
            return (
              <button
                key={item.id}
                type="button"
                data-nav-id={item.id}
                title={full}
                aria-current={active ? 'page' : undefined}
                onClick={() => handleNavigate(item.id)}
                className={`flex h-[30px] w-full cursor-pointer items-center justify-between gap-2 px-2 text-left text-label font-medium transition-colors ${
                  active
                    ? 'bg-ph text-ph-ink [text-shadow:none]'
                    : 'text-ph-dim hover:bg-ph/15 hover:text-ph'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 whitespace-nowrap">{t(`navShort.${item.id}` as CatalogKey)}</span>
                </span>
                {showApprovalCount && (
                  <span className="font-mono tabular-nums text-xs text-ph-ink">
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
              <p className={`text-body ${sseConnected ? 'text-ok' : 'text-warn'}`}>
                {t('app.stream', { state: sseConnected ? t('app.streamOn') : t('app.streamOff') })}
              </p>
              <p className="font-mono text-micro tabular-nums text-ph-dim">
                {t('app.lastSync', { value: formatRelativeSeconds(lastSyncIso) })}
              </p>
            </div>
            <button
              type="button"
              onClick={triggerGlobalSync}
              title={t('app.syncTitle')}
              className="cursor-pointer border-2 border-ph-faint p-1.5 hover:bg-ph/15 hover:text-ph"
              aria-label={t('app.sync')}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${overviewLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title={t('app.settingsTitle')}
            aria-haspopup="dialog"
            className="flex w-full cursor-pointer items-center justify-between gap-2 border-2 border-ph px-2 py-1.5 uppercase text-ph hover:bg-ph hover:text-ph-ink hover:[text-shadow:none]"
          >
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Palette className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{t('app.themeButton', { theme: themeName(theme) })}</span>
            </span>
            <span aria-hidden="true">›</span>
          </button>

          {/* Language is one click away, next to the theme. */}
          <button
            type="button"
            data-language-switch
            onClick={() => setSettingsOpen(true)}
            title={t('settings.languageSwitch')}
            className="flex w-full cursor-pointer items-center justify-between gap-2 border-2 border-ph-faint px-2 py-1.5 uppercase text-ph-dim hover:border-ph hover:text-ph"
          >
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Languages className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {t('settings.languageHeading')}: {langLabel(lang)}
              </span>
            </span>
            <span aria-hidden="true">›</span>
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ph-faint pt-2">
            <button
              type="button"
              onClick={cyclePhosphor}
              title={t('app.phosphorTitle')}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-2 border-ph-faint px-2 py-1.5 uppercase text-ph-dim hover:border-ph hover:text-ph"
            >
              <span aria-hidden="true">◉</span>
              <span className="min-w-0">{t('app.phosphorButton', { colour: phosphor })}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-2 border-ph-faint px-2 py-1.5 text-ph-dim hover:border-ph hover:text-ph"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{t('app.logout')}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* 1-row Top Bar: Breadcrumb + 1 Contextual Primary Action */}
        <header className="route-header flex h-14 shrink-0 items-center justify-between gap-4 border-b-2 border-ph-faint bg-glass-2/70 px-4 sm:px-6">
          <span className="route-scanlines" aria-hidden="true" />
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="cursor-pointer border-2 border-ph-faint p-1.5 text-ph hover:bg-ph/15 lg:hidden"
              aria-label={t('app.menuOpen')}
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-body">
              <span className="hidden shrink-0 text-ph-dim xl:inline">MCP-AIO</span>
              <span className="hidden shrink-0 text-ph-faint xl:inline" aria-hidden="true">/</span>
              <h1
                title={t(currentNav.labelKey)}
                className="min-w-0 truncate whitespace-nowrap text-h2 uppercase tracking-wide sm:text-h1"
              >
                {t(`navShort.${currentNav.id}` as CatalogKey)}
              </h1>
              <span className="leader hidden sm:block" aria-hidden="true" />
              {/* One search for the lists and tables of the current route. Esc
                  clears it, and a cleared box leaves no `q=` in the URL. */}
              <div className="relative hidden shrink-0 items-center xl:flex">
                <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-ph-dim" aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => changeSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      changeSearch('', true)
                    }
                  }}
                  placeholder={t('search.lists.placeholder')}
                  aria-label={t('search.lists.label')}
                  className="h-8 w-32 border-2 border-ph-faint bg-bg pl-7 pr-2 text-body text-ph placeholder:text-ph-dim focus:border-ph xl:w-44"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => changeSearch('', true)}
                    aria-label={t('search.lists.clear')}
                    className="absolute right-1 cursor-pointer p-1 text-ph-dim hover:text-ph"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={() => {
                void copyTextSafe(routeDeepLinkUrl(window.location, query)).then((ok) => {
                  if (!ok) return
                  setLinkCopied(true)
                  window.setTimeout(() => setLinkCopied(false), 2000)
                })
              }}
              aria-label={t('r352.copyLink')}
              title={t('r352.copyLink')}
              data-copy-link="route"
              className="inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center gap-1.5 border-2 border-ph-faint px-2 text-micro uppercase text-ph-dim hover:border-ph hover:text-ph focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
            >
              {linkCopied ? <Check className="h-3.5 w-3.5 text-ok" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              <span className="hidden 2xl:inline">{linkCopied ? t('r352.copiedLink') : t('r352.copyLink')}</span>
            </button>
            <AgentStateSyncBar
              refreshSignal={refreshSignal}
              onCrossTabMutationReceived={() => {
                setLastSyncIso(new Date().toISOString())
                triggerGlobalSync()
              }}
              onNavigate={(nextSec) => handleNavigate(nextSec)}
              bannerSlot={syncBannerSlot}
            />
            <span className="hidden font-mono text-micro text-ph-dim 2xl:inline">
              {session.label} ({session.role})
            </span>
            {currentNav.primaryActionTarget && (
              <button
                type="button"
                onClick={() => handleNavigate(currentNav.primaryActionTarget!)}
                className="hidden min-h-8 shrink-0 cursor-pointer whitespace-nowrap bg-ph px-3 text-body uppercase text-ph-ink [text-shadow:none] hover:brightness-110 xl:inline-flex xl:items-center"
              >
                {t(currentNav.actionKey)}
              </button>
            )}
          </div>
        </header>

        {/* The sync banner renders here, in the page flow, so it can never cover
            a card, a table or an alert. */}
        <div ref={setSyncBannerSlot} />

        <main id="main" tabIndex={-1} key={`${theme}:${lang}`} className="mx-auto w-full max-w-[1440px] flex-1 px-3 pb-3 pt-2 focus:outline-none sm:px-4 sm:pb-4 sm:pt-3">
          <ViewSearchProvider query={query} setQuery={changeSearch}>
          <ViewBoundary key={section} message={t('app.viewFailed')} reload={t('app.reloadPage')}>
          <RouteLangGate route={section} lang={lang}>
          <Suspense
            fallback={
              <p className="p-4 text-ph-dim" role="status">
                {t('app.connecting')}
              </p>
            }
          >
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
            <McpCatalogBridgeView
              refreshSignal={refreshSignal}
              onNavigate={handleNavigate}
              initialToolName={selectedEntityId}
              initialProfile={deepProfile}
              initialGroup={deepGroup}
            />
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
          {section === 'skills-evals' && (
            <SkillsEvalsView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'skill-matrix' && (
            <TeamSkillMatrixView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'training' && (
            <TrainingSessionsView refreshSignal={refreshSignal} onNavigate={handleNavigate} />
          )}
          {section === 'agent-ux-eval' && <AgentEvalView refreshSignal={refreshSignal} />}
          {section === 'quality' && <QualityView />}
          {section === 'learning' && <LearningView refreshSignal={refreshSignal} />}
          {section === 'search' && <SearchProbeView />}
          {section === 'feedback' && <FeedbackView refreshSignal={refreshSignal} />}
          {section === 'consents' && <ConsentsView refreshSignal={refreshSignal} />}
          {section === 'discovery' && <DiscoveryView refreshSignal={refreshSignal} />}
          {section === 'deliveries' && <DeliveriesView refreshSignal={refreshSignal} />}
          {section === 'call-health' && <CallHealthView refreshSignal={refreshSignal} />}
          {section === 'costs' && <CostsView refreshSignal={refreshSignal} />}
          {section === 'health-cost' && <RepoHealthCostView refreshSignal={refreshSignal} />}
          {section === 'skills' && <SkillsGateView refreshSignal={refreshSignal} />}
          {section === 'audit' && (
            <AuditView refreshSignal={refreshSignal} initialEntryId={selectedEntityId} />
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
          {section === 'agent-panel' && (
            <AgentPanelView
              refreshSignal={refreshSignal}
              isAdmin={session?.role === 'admin' || Boolean(session?.scopes.includes('admin'))}
              onNavigate={handleNavigate}
            />
          )}
          {section === 'mcp-apps' && (
            <McpAppsPreviewView
              refreshSignal={refreshSignal}
              isAdmin={session?.role === 'admin' || Boolean(session?.scopes.includes('admin'))}
              onNavigate={handleNavigate}
            />
          )}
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
          </Suspense>
          </RouteLangGate>
          </ViewBoundary>
          </ViewSearchProvider>
        </main>

        <CommandPalette
          open={paletteOpen}
          showKeys={paletteKeys}
          routes={NAV_ITEMS.map((item) => ({
            id: item.id,
            label: t(item.labelKey),
            short: t(`navShort.${item.id}` as CatalogKey),
          }))}
          tools={paletteTools}
          calls={paletteCalls}
          settings={[
            { id: 'settings', label: t('app.settingsTitle'), detail: t('settings.title'), keywords: 'settings preferences open' },
            { id: 'theme', label: t('settings.themeHeading'), detail: t('settings.themeHelp'), keywords: 'settings theme colour color dark light palette contrast' },
            { id: 'language', label: t('settings.languageHeading'), detail: t('settings.languageHelp'), keywords: 'settings language locale polish english german spanish ukrainian french' },
            { id: 'shortcuts', label: t('palette.keysTitle'), detail: t('palette.keyHelp'), keywords: 'settings keyboard keys shortcuts help' },
            { id: 'phosphor', label: t('app.phosphorTitle'), detail: t('app.phosphorButton', { colour: phosphor }), keywords: 'settings phosphor colour color screen' },
          ] satisfies PaletteSetting[]}
          recent={paletteRecent}
          toolsLoading={paletteToolsLoading}
          callsLoading={paletteCallsLoading}
          toolsError={paletteToolsError}
          callsError={paletteCallsError}
          onSelect={(option: PaletteOption) => {
            setPaletteOpen(false)
            rememberPaletteOption(option)
            const target = resolvePaletteTarget(option)
            if (target.setting) {
              if (target.setting === 'phosphor') {
                cyclePhosphor()
              } else if (target.setting === 'shortcuts') {
                setPaletteKeys(true)
                setPaletteOpen(true)
              } else {
                setSettingsOpen(true)
              }
              return
            }
            if (target.profile || target.group) {
              handleNavigate('mcp-catalog', undefined, undefined, {
                profile: target.profile ?? null,
                group: target.group ?? null,
                tool: null,
              })
              return
            }
            handleNavigate(
              target.view as NavSection,
              target.entityId,
              undefined,
              target.view === 'mcp-catalog'
                ? { tool: target.entityId ?? null, profile: null, group: null }
                : undefined,
            )
          }}
          onClose={() => setPaletteOpen(false)}
        />

        <SettingsModal
          open={settingsOpen}
          theme={theme}
          lang={lang}
          onSelect={setTheme}
          onSelectLang={selectLang}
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
