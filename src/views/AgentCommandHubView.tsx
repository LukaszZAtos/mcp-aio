import {
  Activity,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Copy,
  Download,
  KeyRound,
  Megaphone,
  Network,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import {
  AgentEditorPanel,
  type AgentEditorSubmitPayload,
} from '../components/agent-hub/AgentEditorPanel'
import {
  AgentTokenRevealPanel,
  type MintedAgentTokenPayload,
} from '../components/agent-hub/AgentTokenRevealPanel'
import { SwarmTopologyDiagram } from '../components/agent-hub/SwarmTopologyDiagram'
import { apiRequest, openRealtimeEventStream } from '../lib/api'
import type {
  AgentHubAgentView,
  AgentHubOverviewResponse,
  AgentHubSwarmView,
  AgentHubTokenItem,
  ExternalPresenceStatus,
  NavSection,
  SwarmTopology,
} from '../types'

interface AgentCommandHubViewProps {
  refreshSignal: number
  initialEntityId?: string | null
  onNavigate?: (section: NavSection, entityId?: string) => void
}

type HubTab = 'roster' | 'swarms' | 'activity' | 'costs'
type RosterStatusFilter = 'all' | 'online' | 'active' | 'paused'
type ActivityKindFilter = 'all' | 'command' | 'mcp_tool' | 'swarm_turn'
type CostSortField = 'cost' | 'tokens' | 'commands' | 'success' | 'latency'

const QUICK_COMMAND_PRESETS = [
  {
    label: 'Audyt bezpieczeństwa',
    command: 'Przeprowadź audyt higieny repozytorium, wykryj potencjalne sekrety i wskaż priorytety napraw.',
  },
  {
    label: 'Plan minimalnych narzędzi',
    command: 'Dobierz minimalny profil MCP i optymalny zestaw narzędzi do weryfikacji regresji API.',
  },
  {
    label: 'Przegląd stanu środowiska',
    command: 'Zweryfikuj stan środowiska, otwarte cele i zasugeruj kolejny krok operacyjny.',
  },
]

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function statusLabel(status: AgentHubAgentView['status']): string {
  switch (status) {
    case 'running':
      return 'Pracuje'
    case 'swarm':
      return 'W roju'
    case 'paused':
      return 'Wstrzymany'
    case 'error':
      return 'Błąd'
    default:
      return 'Gotowy'
  }
}

function statusTextClass(status: AgentHubAgentView['status']): string {
  switch (status) {
    case 'running':
      return 'text-sky-600 dark:text-sky-400'
    case 'swarm':
      return 'text-indigo-600 dark:text-indigo-400'
    case 'paused':
      return 'text-amber-600 dark:text-amber-400'
    case 'error':
      return 'text-rose-600 dark:text-rose-400'
    default:
      return 'text-emerald-600 dark:text-emerald-400'
  }
}

function presenceLabel(status: ExternalPresenceStatus | undefined): string {
  switch (status) {
    case 'busy':
      return 'Zajęty na żywo'
    case 'online':
      return 'Online'
    case 'idle':
      return 'Bezczynny'
    default:
      return 'Offline'
  }
}

function presenceTextClass(status: ExternalPresenceStatus | undefined): string {
  switch (status) {
    case 'busy':
      return 'text-sky-600 dark:text-sky-400'
    case 'online':
      return 'text-emerald-600 dark:text-emerald-400'
    case 'idle':
      return 'text-amber-600 dark:text-amber-400'
    default:
      return 'text-zinc-400'
  }
}

function topologyLabel(topology: SwarmTopology): string {
  switch (topology) {
    case 'supervisor-workers':
      return 'Nadzorca → Specjaliści'
    case 'roundtable-consensus':
      return 'Okrągły stół (Konsensus)'
    case 'pipeline-handoff':
      return 'Potok (Handoff)'
    case 'parallel-specialists':
      return 'Równolegli Specjaliści'
  }
}

function activityKindLabel(kind: string): string {
  switch (kind) {
    case 'command':
      return 'Polecenie'
    case 'mcp_tool':
      return 'Narzędzie MCP'
    case 'swarm_turn':
      return 'Tura roju'
    case 'token_event':
      return 'Token'
    case 'heartbeat':
      return 'Heartbeat'
    default:
      return kind
  }
}

function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

interface LiveStreamEntry {
  id: string
  eventKind: string
  summary: string
  progressPct: number | null
  timestamp: string
}

export function AgentCommandHubView({
  refreshSignal,
  initialEntityId,
  onNavigate,
}: AgentCommandHubViewProps) {
  const [activeTab, setActiveTab] = useState<HubTab>('roster')
  const [data, setData] = useState<AgentHubOverviewResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [banner, setBanner] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  const [editorMode, setEditorMode] = useState<'closed' | 'create' | 'edit'>('closed')
  const [showBroadcastBox, setShowBroadcastBox] = useState(false)

  // Roster Search & Filters + Broadcast Selection
  const [rosterSearch, setRosterSearch] = useState('')
  const [rosterStatusFilter, setRosterStatusFilter] = useState<RosterStatusFilter>('all')
  const [rosterProfileFilter, setRosterProfileFilter] = useState<string>('all')
  const [broadcastSelectedIds, setBroadcastSelectedIds] = useState<string[]>([])
  const [broadcastText, setBroadcastText] = useState('')
  const [broadcastMode, setBroadcastMode] = useState<'auto' | 'mcp_pipeline' | 'ai_run'>('auto')

  // Issue Token Form + Inline Quota Edit + One-Time Token Reveal
  const [tokenLabel, setTokenLabel] = useState('')
  const [tokenProfile, setTokenProfile] = useState('')
  const [tokenTtlDays, setTokenTtlDays] = useState(90)
  const [tokenMaxDailyCalls, setTokenMaxDailyCalls] = useState<string>('')
  const [tokenMaxMonthlyUsd, setTokenMaxMonthlyUsd] = useState<string>('')
  const [mintedToken, setMintedToken] = useState<MintedAgentTokenPayload | null>(null)
  const [editingQuotaTokenId, setEditingQuotaTokenId] = useState<string | null>(null)
  const [editQuotaDaily, setEditQuotaDaily] = useState<string>('')
  const [editQuotaUsd, setEditQuotaUsd] = useState<string>('')

  // Direct Command Dispatch & History Inspection
  const [commandText, setCommandText] = useState('')
  const [commandMode, setCommandMode] = useState<'auto' | 'mcp_pipeline' | 'ai_run'>('auto')
  const [expandedCommandIds, setExpandedCommandIds] = useState<Record<string, boolean>>({})
  const [copiedCommandId, setCopiedCommandId] = useState<string | null>(null)

  // Swarm Creator, Editor & Mission State
  const [swarmName, setSwarmName] = useState('')
  const [swarmObjective, setSwarmObjective] = useState('')
  const [swarmTopology, setSwarmTopology] = useState<SwarmTopology>('supervisor-workers')
  const [swarmMembers, setSwarmMembers] = useState<string[]>([])
  const [swarmBudget, setSwarmBudget] = useState(25)
  const [swarmMissionDrafts, setSwarmMissionDrafts] = useState<Record<string, string>>({})
  const [swarmMissionCapDrafts, setSwarmMissionCapDrafts] = useState<Record<string, string>>({})
  const [swarmDirectiveDrafts, setSwarmDirectiveDrafts] = useState<Record<string, string>>({})
  const [editingSwarmId, setEditingSwarmId] = useState<string | null>(null)
  const [editSwarmTopology, setEditSwarmTopology] = useState<SwarmTopology>('supervisor-workers')
  const [editSwarmBudget, setEditSwarmBudget] = useState<number>(25)
  const [editSwarmMembers, setEditSwarmMembers] = useState<string[]>([])

  // Live SSE Stream State
  const [sseConnected, setSseConnected] = useState(false)
  const [liveProgressPct, setLiveProgressPct] = useState<number | null>(null)
  const [liveStreamEntries, setLiveStreamEntries] = useState<LiveStreamEntry[]>([])

  // Live Activity Filter
  const [activityAgentFilter, setActivityAgentFilter] = useState<string>('all')
  const [activityKindFilter, setActivityKindFilter] = useState<ActivityKindFilter>('all')
  const [activitySearch, setActivitySearch] = useState<string>('')

  // Costs Tab State
  const [budgetDrafts, setBudgetDrafts] = useState<Record<string, number>>({})
  const [costSortBy, setCostSortBy] = useState<CostSortField>('cost')

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const res = await apiRequest<AgentHubOverviewResponse>('/api/agent-hub/overview')
      setData(res)
      setError(null)
      setSelectedAgentId((prev) => {
        if (prev && res.agents.some((a) => a.id === prev)) return prev
        return res.agents[0]?.id ?? null
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się załadować Centrum Agentów.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadOverview(data !== null)
  }, [loadOverview, refreshSignal])

  useEffect(() => {
    if (!initialEntityId) return
    if (initialEntityId.startsWith('swarm:')) {
      setActiveTab('swarms')
      return
    }
    const targetAgentId = initialEntityId.startsWith('agent:')
      ? initialEntityId.slice('agent:'.length)
      : initialEntityId
    if (targetAgentId) {
      setActiveTab('roster')
      setRosterStatusFilter('all')
      setRosterProfileFilter('all')
      setRosterSearch('')
      setSelectedAgentId(targetAgentId)
    }
  }, [initialEntityId])

  // Real-time SSE subscription for live command/swarm/broadcast progress & external agent heartbeats
  useEffect(() => {
    let active = true
    let cleanup: (() => void) | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null

    const describeStreamPayload = (p: Record<string, unknown>): string => {
      const kind = String(p.eventKind ?? '')
      const agent = String(p.agentName ?? '')
      const swarm = String(p.swarmName ?? '')
      if (kind === 'command_started') return `${agent}: rozpoczęto polecenie „${String(p.command ?? '').slice(0, 70)}”`
      if (kind === 'command_step') return `${agent}: ${String(p.stepLabel ?? '')}`
      if (kind === 'command_completed') return `${agent}: ukończono (${String(p.durationMs ?? 0)} ms, $${Number(p.costUsd ?? 0).toFixed(5)})`
      if (kind === 'broadcast_started') return `Polecenie grupowe dla ${String(p.targetCount ?? 0)} agentów: „${String(p.command ?? '').slice(0, 60)}”`
      if (kind === 'broadcast_completed') return `Zakończono polecenie grupowe (${String(p.okCount ?? 0)}/${String(p.targetCount ?? 0)} OK, $${Number(p.totalCostUsd ?? 0).toFixed(5)})`
      if (kind === 'swarm_started') return `Rój „${swarm}” (${String(p.executionMode ?? 'parallel')}): start rundy #${String(p.round ?? 1)}`
      if (kind === 'swarm_member_started') return `${agent} dołączył do fali ${String(p.executionMode ?? 'parallel')} (${String(p.mcpProfile ?? '')})`
      if (kind === 'swarm_member_tool_executed') return `${agent} wykonał MCP ${String(p.tool ?? '')} (${p.ok ? 'OK' : 'BŁĄD'}, ${String(p.durationMs ?? 0)} ms)`
      if (kind === 'swarm_member_completed') return `${agent} zakończył turę ($${Number(p.turnCost ?? 0).toFixed(5)})`
      if (kind === 'swarm_circuit_breaker_tripped') return `Bezpiecznik USD zatrzymał rój „${swarm}”: ${String(p.reason ?? '')}`
      if (kind === 'swarm_completed') return `Rój „${swarm}” zakończył rundę #${String(p.round ?? 1)} (${String(p.totalToolsExecuted ?? 0)} wywołań MCP)`
      if (kind === 'external_heartbeat') return `Heartbeat MCP · ${agent} (${String(p.presenceStatus ?? 'online')}) · ${String(p.toolName ?? 'ping')}`
      return kind || 'Zdarzenie strumienia'
    }

    const connect = async () => {
      try {
        cleanup = await openRealtimeEventStream({
          onOpen: () => {
            if (active) setSseConnected(true)
          },
          onEvent: (msg) => {
            if (!active) return
            if (msg.type === 'agent_hub_stream' && msg.payload) {
              const p = msg.payload
              const pct = typeof p.progressPct === 'number' ? p.progressPct : null
              if (pct !== null) {
                setLiveProgressPct(pct >= 100 ? null : pct)
              }
              const entry: LiveStreamEntry = {
                id: `${msg.ts}_${Math.random().toString(36).slice(2, 7)}`,
                eventKind: String(p.eventKind ?? 'stream'),
                summary: describeStreamPayload(p),
                progressPct: pct,
                timestamp: msg.ts,
              }
              setLiveStreamEntries((prev) => [entry, ...prev].slice(0, 14))
            } else if (msg.type === 'agent_hub_updated') {
              void loadOverview(true)
            }
          },
          onDisconnect: () => {
            if (!active) return
            setSseConnected(false)
            reconnectTimer = setTimeout(() => {
              if (active) void connect()
            }, 4_000)
          },
        })
      } catch {
        if (active) setSseConnected(false)
      }
    }

    void connect()
    return () => {
      active = false
      if (reconnectTimer) clearTimeout(reconnectTimer)
      cleanup?.()
    }
  }, [loadOverview])

  const filteredAgents = useMemo(() => {
    if (!data) return []
    const needle = rosterSearch.trim().toLowerCase()
    return data.agents.filter((a) => {
      if (rosterProfileFilter !== 'all' && a.mcpProfile !== rosterProfileFilter) return false
      if (rosterStatusFilter === 'online' && a.presence.status !== 'online' && a.presence.status !== 'busy') {
        return false
      }
      if (rosterStatusFilter === 'active' && a.status === 'paused') return false
      if (rosterStatusFilter === 'paused' && a.status !== 'paused') return false
      if (!needle) return true
      return (
        a.name.toLowerCase().includes(needle) ||
        a.role.toLowerCase().includes(needle) ||
        a.specialization.toLowerCase().includes(needle) ||
        a.tags.some((t) => t.toLowerCase().includes(needle))
      )
    })
  }, [data, rosterSearch, rosterStatusFilter, rosterProfileFilter])

  const selectedAgent = useMemo(() => {
    if (!data) return null
    return data.agents.find((a) => a.id === selectedAgentId) ?? filteredAgents[0] ?? data.agents[0] ?? null
  }, [data, selectedAgentId, filteredAgents])

  const filteredActivity = useMemo(() => {
    if (!data) return []
    const needle = activitySearch.trim().toLowerCase()
    return data.liveActivityFeed.filter((item) => {
      if (activityAgentFilter !== 'all' && item.agentId !== activityAgentFilter) return false
      if (activityKindFilter !== 'all' && item.kind !== activityKindFilter) return false
      if (!needle) return true
      return (
        item.agentName.toLowerCase().includes(needle) ||
        item.title.toLowerCase().includes(needle) ||
        item.detail.toLowerCase().includes(needle)
      )
    })
  }, [data, activityAgentFilter, activityKindFilter, activitySearch])

  const sortedCostAgents = useMemo(() => {
    if (!data) return []
    return [...data.agents].sort((a, b) => {
      switch (costSortBy) {
        case 'tokens':
          return b.stats.totalTokensUsed - a.stats.totalTokensUsed
        case 'commands':
          return b.stats.totalCommands - a.stats.totalCommands
        case 'success':
          return b.stats.successRatePct - a.stats.successRatePct
        case 'latency':
          return b.stats.avgLatencyMs - a.stats.avgLatencyMs
        default:
          return b.stats.totalCostUsd - a.stats.totalCostUsd
      }
    })
  }, [data, costSortBy])

  const maxAgentCost = useMemo(() => {
    if (!data || data.agents.length === 0) return 0
    return Math.max(...data.agents.map((a) => a.stats.totalCostUsd), 0.000001)
  }, [data])

  async function handleSaveAgentEditor(payload: AgentEditorSubmitPayload) {
    if (editorMode === 'create') {
      setBusyAction('save-agent')
      setBanner(null)
      try {
        const res = await apiRequest<{ agent: { id: string; name: string } }>('/api/agent-hub/agents', {
          method: 'POST',
          body: payload,
        })
        setEditorMode('closed')
        setSelectedAgentId(res.agent.id)
        setBanner({ tone: 'ok', text: `Dodano nowego agenta „${res.agent.name}”.` })
        await loadOverview(true)
      } catch (err) {
        setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd tworzenia agenta.' })
      } finally {
        setBusyAction(null)
      }
    } else if (editorMode === 'edit' && selectedAgent) {
      setBusyAction('save-agent')
      setBanner(null)
      try {
        const res = await apiRequest<{ agent: { id: string; name: string } }>(
          `/api/agent-hub/agents/${encodeURIComponent(selectedAgent.id)}`,
          {
            method: 'PATCH',
            body: payload,
          },
        )
        setEditorMode('closed')
        setBanner({ tone: 'ok', text: `Zapisano konfigurację agenta „${res.agent.name}”.` })
        await loadOverview(true)
      } catch (err) {
        setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd zapisu konfiguracji agenta.' })
      } finally {
        setBusyAction(null)
      }
    }
  }

  async function handleCloneAgent(agent: AgentHubAgentView) {
    setBusyAction(`clone-${agent.id}`)
    setBanner(null)
    try {
      const res = await apiRequest<{ agent: { id: string; name: string } }>(
        `/api/agent-hub/agents/${encodeURIComponent(agent.id)}/clone`,
        { method: 'POST' },
      )
      setSelectedAgentId(res.agent.id)
      setBanner({
        tone: 'ok',
        text: `Sklonowano agenta jako „${res.agent.name}” z czystą sesją (bez kopiowania kluczy).`,
      })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd klonowania agenta.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleTogglePause(agent: AgentHubAgentView) {
    setBusyAction(`pause-${agent.id}`)
    setBanner(null)
    try {
      const nextStatus = agent.status === 'paused' ? 'idle' : 'paused'
      await apiRequest(`/api/agent-hub/agents/${encodeURIComponent(agent.id)}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      })
      setBanner({
        tone: 'ok',
        text: nextStatus === 'paused' ? `Wstrzymano agenta „${agent.name}”.` : `Wznowiono agenta „${agent.name}”.`,
      })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd zmiany statusu agenta.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleDeleteAgent(agent: AgentHubAgentView) {
    setBusyAction(`del-${agent.id}`)
    setBanner(null)
    try {
      await apiRequest(`/api/agent-hub/agents/${encodeURIComponent(agent.id)}`, { method: 'DELETE' })
      setEditorMode('closed')
      setBanner({ tone: 'ok', text: `Usunięto agenta „${agent.name}” i unieważniono jego tokeny.` })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd usuwania agenta.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleIssueToken(agent: AgentHubAgentView) {
    setBusyAction(`token-${agent.id}`)
    setBanner(null)
    try {
      const parsedDaily = tokenMaxDailyCalls.trim() ? Number.parseInt(tokenMaxDailyCalls.trim(), 10) : null
      const parsedUsd = tokenMaxMonthlyUsd.trim() ? Number.parseFloat(tokenMaxMonthlyUsd.trim()) : null
      const res = await apiRequest<{
        record: { prefix: string }
        token: string
        mcpEndpointUrl: string
      }>(`/api/agent-hub/agents/${encodeURIComponent(agent.id)}/tokens`, {
        method: 'POST',
        body: {
          label: tokenLabel.trim() || `${agent.name} MCP Key`,
          mcpProfile: tokenProfile || agent.mcpProfile,
          expiresInDays: tokenTtlDays,
          maxDailyCalls: parsedDaily && Number.isFinite(parsedDaily) && parsedDaily > 0 ? parsedDaily : null,
          maxMonthlyCostUsd: parsedUsd && Number.isFinite(parsedUsd) && parsedUsd > 0 ? parsedUsd : null,
        },
      })
      setMintedToken({
        agentName: agent.name,
        agentSlug: agent.slug,
        token: res.token,
        prefix: res.record.prefix,
        mcpEndpointUrl: res.mcpEndpointUrl,
      })
      setTokenLabel('')
      setTokenMaxDailyCalls('')
      setTokenMaxMonthlyUsd('')
      setBanner({
        tone: 'ok',
        text: `Wygenerowano token MCP (${res.record.prefix}…) dla agenta „${agent.name}”. Skopiuj go lub gotową konfigurację klienta powyżej.`,
      })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd tworzenia tokenu dla agenta.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleRotateToken(agent: AgentHubAgentView, tok: AgentHubTokenItem) {
    setBusyAction(`rotate-${tok.id}`)
    setBanner(null)
    try {
      const res = await apiRequest<{
        record: { prefix: string }
        token: string
        mcpEndpointUrl: string
      }>(
        `/api/agent-hub/agents/${encodeURIComponent(agent.id)}/tokens/${encodeURIComponent(tok.id)}/rotate`,
        { method: 'POST' },
      )
      setMintedToken({
        agentName: agent.name,
        agentSlug: agent.slug,
        token: res.token,
        prefix: res.record.prefix,
        mcpEndpointUrl: res.mcpEndpointUrl,
        rotated: true,
      })
      setBanner({
        tone: 'ok',
        text: `Zrotowano token „${tok.label}” — stary klucz został unieważniony, a nowy zachował wszystkie limity.`,
      })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd rotacji tokenu.' })
    } finally {
      setBusyAction(null)
    }
  }

  function startEditTokenQuota(tok: AgentHubTokenItem) {
    setEditingQuotaTokenId(tok.id)
    setEditQuotaDaily(tok.maxDailyCalls !== null ? String(tok.maxDailyCalls) : '')
    setEditQuotaUsd(tok.maxMonthlyCostUsd !== null ? String(tok.maxMonthlyCostUsd) : '')
  }

  async function handleSaveTokenQuota(agentId: string, tokenId: string) {
    setBusyAction(`quota-${tokenId}`)
    setBanner(null)
    try {
      const parsedDaily = editQuotaDaily.trim() ? Number.parseInt(editQuotaDaily.trim(), 10) : null
      const parsedUsd = editQuotaUsd.trim() ? Number.parseFloat(editQuotaUsd.trim()) : null
      await apiRequest(
        `/api/agent-hub/agents/${encodeURIComponent(agentId)}/tokens/${encodeURIComponent(tokenId)}/quota`,
        {
          method: 'PATCH',
          body: {
            maxDailyCalls: parsedDaily && Number.isFinite(parsedDaily) && parsedDaily > 0 ? parsedDaily : null,
            maxMonthlyCostUsd: parsedUsd && Number.isFinite(parsedUsd) && parsedUsd > 0 ? parsedUsd : null,
          },
        },
      )
      setEditingQuotaTokenId(null)
      setBanner({ tone: 'ok', text: 'Zaktualizowano twarde limity tokenu MCP.' })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd zapisu limitów tokenu.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleRevokeToken(agentId: string, tokenId: string) {
    setBusyAction(`revoke-${tokenId}`)
    try {
      await apiRequest(
        `/api/agent-hub/agents/${encodeURIComponent(agentId)}/tokens/${encodeURIComponent(tokenId)}`,
        { method: 'DELETE' },
      )
      setBanner({ tone: 'ok', text: 'Unieważniono token agenta.' })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd unieważniania tokenu.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleDispatchCommand(agent: AgentHubAgentView) {
    if (commandText.trim().length < 3) {
      setBanner({ tone: 'error', text: 'Wpisz treść polecenia dla agenta (min. 3 znaki).' })
      return
    }
    setBusyAction(`cmd-${agent.id}`)
    setBanner(null)
    try {
      await apiRequest(`/api/agent-hub/agents/${encodeURIComponent(agent.id)}/command`, {
        method: 'POST',
        body: { command: commandText.trim(), mode: commandMode },
      })
      setCommandText('')
      setBanner({ tone: 'ok', text: `Agent „${agent.name}” wykonał polecenie i zaktualizował telemetrię kosztów.` })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd wykonania polecenia.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleBroadcastDispatch() {
    if (broadcastText.trim().length < 3) {
      setBanner({ tone: 'error', text: 'Wpisz treść polecenia grupowego (min. 3 znaki).' })
      return
    }
    setBusyAction('broadcast')
    setBanner(null)
    try {
      const res = await apiRequest<{
        dispatchedCount: number
        skippedPausedCount: number
        totalCostUsd: number
      }>('/api/agent-hub/broadcast', {
        method: 'POST',
        body: {
          agentIds: broadcastSelectedIds.length > 0 ? broadcastSelectedIds : undefined,
          command: broadcastText.trim(),
          mode: broadcastMode,
        },
      })
      setBroadcastText('')
      setShowBroadcastBox(false)
      setBanner({
        tone: 'ok',
        text: `Polecenie grupowe wykonane równolegle przez ${res.dispatchedCount} agentów (łączny koszt: $${res.totalCostUsd.toFixed(5)}${res.skippedPausedCount > 0 ? `, pominięto ${res.skippedPausedCount} wstrzymanych` : ''}).`,
      })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd wysłania polecenia grupowego.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleCreateSwarm() {
    if (swarmMembers.length < 2) {
      setBanner({ tone: 'error', text: 'Wybierz co najmniej 2 agentów, aby utworzyć rój.' })
      return
    }
    setBusyAction('create-swarm')
    setBanner(null)
    try {
      await apiRequest('/api/agent-hub/swarms', {
        method: 'POST',
        body: {
          name: swarmName.trim(),
          objective: swarmObjective.trim(),
          topology: swarmTopology,
          memberAgentIds: swarmMembers,
          coordinatorAgentId: swarmMembers[0],
          sharedBudgetUsd: swarmBudget,
        },
      })
      setSwarmName('')
      setSwarmObjective('')
      setSwarmMembers([])
      setBanner({ tone: 'ok', text: 'Utworzono nowy rój współpracujących agentów.' })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd tworzenia roju.' })
    } finally {
      setBusyAction(null)
    }
  }

  function startEditSwarm(swarm: AgentHubSwarmView) {
    setEditingSwarmId(swarm.swarmId)
    setEditSwarmTopology(swarm.topology)
    setEditSwarmBudget(swarm.sharedBudgetUsd)
    setEditSwarmMembers([...swarm.memberAgentIds])
  }

  async function handleSaveSwarmEdit(swarmId: string) {
    if (editSwarmMembers.length < 2) {
      setBanner({ tone: 'error', text: 'Rój wymaga co najmniej 2 agentów.' })
      return
    }
    setBusyAction(`edit-swarm-${swarmId}`)
    setBanner(null)
    try {
      await apiRequest(`/api/agent-hub/swarms/${encodeURIComponent(swarmId)}`, {
        method: 'PATCH',
        body: {
          topology: editSwarmTopology,
          sharedBudgetUsd: editSwarmBudget,
          memberAgentIds: editSwarmMembers,
          coordinatorAgentId: editSwarmMembers[0],
        },
      })
      setEditingSwarmId(null)
      setBanner({ tone: 'ok', text: 'Zaktualizowano skład, topologię i budżet roju.' })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd aktualizacji roju.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleResetSwarmBreaker(swarm: AgentHubSwarmView) {
    setBusyAction(`reset-breaker-${swarm.swarmId}`)
    setBanner(null)
    try {
      const bumpedBudget = Math.max(swarm.sharedBudgetUsd, Math.ceil(swarm.totalCostUsd + 15))
      await apiRequest(`/api/agent-hub/swarms/${encodeURIComponent(swarm.swarmId)}`, {
        method: 'PATCH',
        body: {
          sharedBudgetUsd: bumpedBudget,
          resetCircuitBreaker: true,
        },
      })
      setBanner({
        tone: 'ok',
        text: `Odblokowano bezpiecznik roju „${swarm.name}” (budżet: $${bumpedBudget}).`,
      })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd resetu bezpiecznika.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleLaunchSwarm(swarmId: string) {
    const prompt = (swarmMissionDrafts[swarmId] ?? '').trim()
    if (prompt.length < 4) {
      setBanner({ tone: 'error', text: 'Wpisz cel misji roju (min. 4 znaki).' })
      return
    }
    const rawCap = (swarmMissionCapDrafts[swarmId] ?? '').trim()
    const parsedCap = rawCap ? Number.parseFloat(rawCap) : null
    setBusyAction(`launch-${swarmId}`)
    setBanner(null)
    try {
      const res = await apiRequest<{ swarm: { circuitBreakerTripped?: boolean; circuitBreakerReason?: string | null } }>(
        `/api/agent-hub/swarms/${encodeURIComponent(swarmId)}/launch`,
        {
          method: 'POST',
          body: {
            missionPrompt: prompt,
            maxMissionBudgetUsd: parsedCap && Number.isFinite(parsedCap) && parsedCap > 0 ? parsedCap : null,
          },
        },
      )
      setSwarmMissionDrafts((prev) => ({ ...prev, [swarmId]: '' }))
      setSwarmMissionCapDrafts((prev) => ({ ...prev, [swarmId]: '' }))
      if (res.swarm.circuitBreakerTripped) {
        setBanner({
          tone: 'error',
          text: res.swarm.circuitBreakerReason || 'Bezpiecznik budżetowy USD zatrzymał misję roju.',
        })
      } else {
        setBanner({
          tone: 'ok',
          text: 'Rój wykonał izolowane wywołania MCP i zapisał syntezę na tablicy.',
        })
      }
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd uruchomienia misji roju.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleSendSwarmDirective(swarmId: string) {
    const directive = (swarmDirectiveDrafts[swarmId] ?? '').trim()
    if (directive.length < 2) return
    setBusyAction(`dir-${swarmId}`)
    try {
      await apiRequest(`/api/agent-hub/swarms/${encodeURIComponent(swarmId)}/directive`, {
        method: 'POST',
        body: { directive },
      })
      setSwarmDirectiveDrafts((prev) => ({ ...prev, [swarmId]: '' }))
      setBanner({ tone: 'ok', text: 'Wysłano dyrektywę operatora do roju.' })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd wysłania dyrektywy.' })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleDeleteSwarm(swarmId: string) {
    setBusyAction(`del-swarm-${swarmId}`)
    try {
      await apiRequest(`/api/agent-hub/swarms/${encodeURIComponent(swarmId)}`, { method: 'DELETE' })
      setBanner({ tone: 'ok', text: 'Usunięto rój agentów.' })
      await loadOverview(true)
    } finally {
      setBusyAction(null)
    }
  }

  function handleExportSwarmMarkdown(swarm: AgentHubSwarmView) {
    const lines = [
      `# Raport Misji Roju: ${swarm.name}`,
      '',
      `- Topologia: ${topologyLabel(swarm.topology)}`,
      `- Cel: ${swarm.objective}`,
      `- Liczba uruchomień: ${swarm.totalRuns}`,
      `- Koszt łączny: $${swarm.totalCostUsd.toFixed(6)} / $${swarm.sharedBudgetUsd}`,
      swarm.blackboardSummary ? `- Ostatnia synteza: ${swarm.blackboardSummary}` : '',
      '',
      '## Przebieg tur',
      ...swarm.turns.map(
        (t) =>
          `### [Runda #${t.round}] ${t.agentName} (${t.actionKind}) — $${t.costUsd.toFixed(5)}\n${t.content}${
            t.executedTools?.length
              ? `\n> Narzędzia MCP: ${t.executedTools.map((et) => `${et.tool} (${et.ok ? 'OK' : 'ERR'}, ${et.durationMs}ms)`).join(', ')}`
              : ''
          }\n`,
      ),
    ].filter((l) => l !== '')
    triggerFileDownload(`swarm-${swarm.swarmId}.md`, lines.join('\n'), 'text/markdown;charset=utf-8')
  }

  async function handleSaveBudget(agent: AgentHubAgentView) {
    const nextBudget = budgetDrafts[agent.id]
    if (!nextBudget || nextBudget < 1) return
    setBusyAction(`budget-${agent.id}`)
    try {
      await apiRequest(`/api/agent-hub/agents/${encodeURIComponent(agent.id)}`, {
        method: 'PATCH',
        body: { monthlyBudgetUsd: nextBudget },
      })
      setBanner({ tone: 'ok', text: `Zaktualizowano miesięczny budżet agenta „${agent.name}” na $${nextBudget}.` })
      await loadOverview(true)
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Błąd aktualizacji budżetu.' })
    } finally {
      setBusyAction(null)
    }
  }

  function handleExportCostsCsv() {
    if (!data) return
    const header = [
      'Agent',
      'Slug',
      'Rola',
      'Model',
      'Profil MCP',
      'Polecenia',
      'Wywołania MCP',
      'Skuteczność (%)',
      'Śr. Latencja (ms)',
      'Zużyte tokeny',
      'Koszt (USD)',
      'Budżet mies. (USD)',
      'Zużycie budżetu (%)',
    ]
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
    const rows = sortedCostAgents.map((a) => [
      esc(a.name),
      esc(a.slug),
      esc(a.role),
      esc(a.model),
      esc(a.mcpProfile),
      a.stats.totalCommands,
      a.stats.totalToolCalls,
      a.stats.successRatePct,
      a.stats.avgLatencyMs,
      a.stats.totalTokensUsed,
      a.stats.totalCostUsd.toFixed(6),
      a.monthlyBudgetUsd,
      a.stats.budgetUsedPct,
    ])
    const csv = [header.map(esc).join(','), ...rows.map((r) => r.join(','))].join('\n')
    triggerFileDownload(
      `flota-agentow-koszty-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv;charset=utf-8',
    )
  }

  async function copyCommandOutput(commandId: string, output: string) {
    try {
      await navigator.clipboard.writeText(output)
      setCopiedCommandId(commandId)
      setTimeout(() => setCopiedCommandId((prev) => (prev === commandId ? null : prev)), 2000)
    } catch {
      setBanner({ tone: 'error', text: 'Nie udało się skopiować wyniku polecenia.' })
    }
  }

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-20 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 animate-pulse"
            />
          ))}
        </div>
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-700 dark:text-rose-300">
        {error}
      </div>
    )
  }

  const tabs: Array<{ id: HubTab; label: string; icon: typeof Bot }> = [
    { id: 'roster', label: 'Flota, Tokeny i Polecenia', icon: Bot },
    { id: 'swarms', label: 'Roje i Współpraca', icon: Network },
    { id: 'activity', label: 'Podgląd Na Żywo', icon: Activity },
    { id: 'costs', label: 'Statystyki i Koszty', icon: Coins },
  ]

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 p-5">
        <div className="space-y-1">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Flota MCP · Zarządzanie agentami, kluczami i rojami
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Centrum Zarządzania Agentami i Rojami
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-3xl">
            Konfiguruj profile least-privilege i instrukcje agentów, rotuj klucze MCP z twardymi limitami, wysyłaj polecenia pojedyncze i grupowe oraz nadzoruj równoległe roje.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab('roster')
              setEditorMode((prev) => (prev === 'create' ? 'closed' : 'create'))
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Nowy Agent
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('roster')
              setShowBroadcastBox((v) => !v)
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Megaphone className="h-3.5 w-3.5" />
            Polecenie grupowe
          </button>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('cost-attribution')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0"
            >
              Atrybucja Kosztów
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadOverview(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Odśwież
          </button>
        </div>
      </div>

      {/* Fleet KPI Strip */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4">
            <div className="text-xs text-zinc-500">Agenci aktywni / online</div>
            <div className="mt-1 text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {data.summary.activeAgents}
              <span className="text-xs font-normal text-zinc-500">
                {' '}
                / {data.summary.totalAgents} · {data.summary.onlineAgentsCount ?? 0} online
              </span>
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4">
            <div className="text-xs text-zinc-500">Aktywne klucze MCP</div>
            <div className="mt-1 text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {data.summary.totalActiveTokens}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4">
            <div className="text-xs text-zinc-500">Polecenia i roje</div>
            <div className="mt-1 text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {data.summary.totalCommandsExecuted}
              <span className="text-xs font-normal text-zinc-500"> · {data.summary.totalSwarms} roje</span>
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4">
            <div className="text-xs text-zinc-500">Zużyte tokeny AI</div>
            <div className="mt-1 text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {data.summary.totalTokensConsumed.toLocaleString('pl-PL')}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4">
            <div className="text-xs text-zinc-500">Koszt floty / budżet</div>
            <div className="mt-1 text-2xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
              ${data.summary.totalFleetCostUsd.toFixed(4)}
              <span className="text-xs font-normal text-zinc-500"> / ${data.summary.totalMonthlyBudgetUsd}</span>
            </div>
          </div>
        </div>
      )}

      {/* Live SSE Execution Stream Strip */}
      {(liveProgressPct !== null || liveStreamEntries.length > 0) && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-medium text-zinc-800 dark:text-zinc-200">
              <span
                className={`h-2 w-2 rounded-full ${sseConnected ? 'bg-emerald-500' : 'bg-zinc-400'}`}
                aria-hidden="true"
              />
              <span>Strumień wykonania na żywo ({sseConnected ? 'SSE połączony' : 'ponowne łączenie'})</span>
              {liveProgressPct !== null && (
                <span className="font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                  · {liveProgressPct}%
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setLiveStreamEntries([])}
              className="text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 whitespace-nowrap shrink-0"
            >
              Wyczyść dziennik
            </button>
          </div>
          {liveProgressPct !== null && (
            <progress
              value={Math.min(100, Math.max(4, liveProgressPct))}
              max={100}
              className="h-1.5 w-full overflow-hidden rounded-full accent-indigo-500"
            />
          )}
          <div className="space-y-1 max-h-28 overflow-y-auto text-[11px] font-mono text-zinc-600 dark:text-zinc-300">
            {liveStreamEntries.slice(0, 6).map((entry) => (
              <div key={entry.id} className="flex items-center justify-between gap-3">
                <span className="truncate">{entry.summary}</span>
                <span className="shrink-0 text-zinc-400 tabular-nums">{formatTime(entry.timestamp)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Banner */}
      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
            banner.tone === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="opacity-75 hover:opacity-100 whitespace-nowrap shrink-0"
          >
            Zamknij
          </button>
        </div>
      )}

      {/* One-Time Minted / Rotated Token Reveal with IDE Snippets */}
      {mintedToken && (
        <AgentTokenRevealPanel
          mintedToken={mintedToken}
          onDismiss={() => setMintedToken(null)}
          onCopyError={(msg) => setBanner({ tone: 'error', text: msg })}
        />
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-2.5">
        {tabs.map((tab) => {
          const Icon = tab.icon
          const active = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-indigo-600 text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* TAB 1: ROSTER, EDITOR, TOKENS & COMMANDS */}
      {activeTab === 'roster' && data && (
        <div className="space-y-4">
          {/* Create / Edit Agent Studio */}
          {editorMode !== 'closed' && (
            <AgentEditorPanel
              mode={editorMode}
              initialAgent={editorMode === 'edit' ? selectedAgent : null}
              availableProfiles={data.availableProfiles}
              availableGroups={data.availableGroups}
              availableProviders={data.availableProviders}
              busy={busyAction === 'save-agent'}
              onSubmit={handleSaveAgentEditor}
              onCancel={() => setEditorMode('closed')}
            />
          )}

          {/* Broadcast Command Panel */}
          {showBroadcastBox && (
            <div className="rounded-xl border border-indigo-500/35 bg-white dark:bg-zinc-900/85 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  <Megaphone className="h-4 w-4 text-indigo-500" />
                  <span>Polecenie grupowe (Broadcast równoległy)</span>
                </div>
                <span className="text-xs text-zinc-500 tabular-nums">
                  {broadcastSelectedIds.length > 0
                    ? `Wybrani odbiorcy: ${broadcastSelectedIds.length} agentów`
                    : `Domyślnie: wszyscy aktywni agenci (${data.summary.activeAgents})`}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {data.agents.map((a) => {
                  const checked = broadcastSelectedIds.includes(a.id)
                  const disabled = a.status === 'paused'
                  return (
                    <button
                      key={a.id}
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        setBroadcastSelectedIds((prev) =>
                          prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id],
                        )
                      }
                      className={`rounded-md border px-2.5 py-1 text-xs transition-colors whitespace-nowrap shrink-0 ${
                        checked
                          ? 'border-indigo-500 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-medium'
                          : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300'
                      } disabled:opacity-40`}
                    >
                      {a.name}
                      {disabled ? ' (wstrzymany)' : ''}
                    </button>
                  )
                })}
                {broadcastSelectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setBroadcastSelectedIds([])}
                    className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 px-2"
                  >
                    Wyczyść wybór
                  </button>
                )}
              </div>

              <div className="flex flex-wrap sm:flex-nowrap gap-2">
                <input
                  type="text"
                  value={broadcastText}
                  onChange={(e) => setBroadcastText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleBroadcastDispatch()
                  }}
                  placeholder="Wpisz wspólne polecenie dla wybranych lub wszystkich aktywnych agentów..."
                  className="flex-1 min-w-0 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                />
                <select
                  value={broadcastMode}
                  onChange={(e) => setBroadcastMode(e.target.value as 'auto' | 'mcp_pipeline' | 'ai_run')}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-2 text-xs font-mono text-zinc-800 dark:text-zinc-200"
                >
                  <option value="auto">Auto</option>
                  <option value="mcp_pipeline">Planer MCP</option>
                  <option value="ai_run">AI Inference</option>
                </select>
                <button
                  type="button"
                  disabled={busyAction === 'broadcast'}
                  onClick={() => void handleBroadcastDispatch()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                  {busyAction === 'broadcast' ? 'Wysyłanie...' : 'Wyślij grupowo'}
                </button>
              </div>
            </div>
          )}

          {/* Main 12-Col Split: Roster (5) + Inspector (7) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Searchable & Filterable Agent Roster */}
            <div className="lg:col-span-5 space-y-3">
              {/* Filter Bar */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-3 space-y-2.5">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={rosterSearch}
                    onChange={(e) => setRosterSearch(e.target.value)}
                    placeholder="Szukaj agenta po nazwie, roli lub tagu..."
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 pl-8 pr-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 rounded-lg bg-zinc-100 dark:bg-zinc-950 p-0.5">
                    {(
                      [
                        ['all', 'Wszyscy'],
                        ['online', 'Online'],
                        ['active', 'Aktywni'],
                        ['paused', 'Wstrzymani'],
                      ] as Array<[RosterStatusFilter, string]>
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setRosterStatusFilter(key)}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          rosterStatusFilter === key
                            ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                            : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <select
                    value={rosterProfileFilter}
                    onChange={(e) => setRosterProfileFilter(e.target.value)}
                    className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2 py-1 text-[11px] font-mono text-zinc-700 dark:text-zinc-200"
                  >
                    <option value="all">Wszystkie profile</option>
                    {data.availableProfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Agent Roster Cards */}
              {filteredAgents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 p-6 text-center space-y-2">
                  <div className="text-xs text-zinc-500">
                    Żaden agent nie pasuje do wybranych filtrów.
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setRosterSearch('')
                      setRosterStatusFilter('all')
                      setRosterProfileFilter('all')
                    }}
                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Resetuj filtry
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredAgents.map((agent) => {
                    const isSelected = selectedAgent?.id === agent.id
                    return (
                      <div
                        key={agent.id}
                        onClick={() => {
                          setSelectedAgentId(agent.id)
                          if (editorMode === 'edit') setEditorMode('closed')
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            setSelectedAgentId(agent.id)
                          }
                        }}
                        className={`rounded-xl border p-4 cursor-pointer transition-colors space-y-2.5 ${
                          isSelected
                            ? 'border-indigo-500 bg-indigo-500/5 dark:bg-indigo-500/10'
                            : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 hover:border-zinc-300 dark:hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              {agent.name}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                              {agent.role}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <span className={`block text-[11px] font-medium ${statusTextClass(agent.status)}`}>
                              {statusLabel(agent.status)}
                            </span>
                            <span className={`block text-[10px] ${presenceTextClass(agent.presence?.status)}`}>
                              {presenceLabel(agent.presence?.status)}
                            </span>
                          </div>
                        </div>

                        <div className="text-xs text-zinc-600 dark:text-zinc-300 truncate">
                          {agent.currentAction}
                        </div>

                        {agent.tags.length > 0 && (
                          <div className="text-[11px] text-zinc-500 truncate">
                            {agent.tags.join(' · ')}
                          </div>
                        )}

                        <div className="grid grid-cols-4 gap-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800 text-[11px] tabular-nums">
                          <div>
                            <span className="block text-zinc-500">Profil</span>
                            <span className="font-mono text-zinc-800 dark:text-zinc-200">{agent.mcpProfile}</span>
                          </div>
                          <div>
                            <span className="block text-zinc-500">Klucze</span>
                            <span className="font-mono text-zinc-800 dark:text-zinc-200">
                              {agent.stats.activeTokensCount} akt.
                            </span>
                          </div>
                          <div>
                            <span className="block text-zinc-500">Skuteczność</span>
                            <span className="font-mono text-emerald-600 dark:text-emerald-400">
                              {agent.stats.successRatePct}%
                            </span>
                          </div>
                          <div>
                            <span className="block text-zinc-500">Koszt</span>
                            <span className="font-mono text-zinc-800 dark:text-zinc-200">
                              ${agent.stats.totalCostUsd.toFixed(4)}
                            </span>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Right: Selected Agent Inspector (Flat Single-Elevation with Hairline Dividers) */}
            {selectedAgent && (
              <div className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 divide-y divide-zinc-200 dark:divide-zinc-800">
                {/* Section 1: Agent Identity, Actions & System Context */}
                <div className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                          {selectedAgent.name}
                        </h2>
                        <span className={`text-xs font-medium ${statusTextClass(selectedAgent.status)}`}>
                          {statusLabel(selectedAgent.status)}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400">
                        {selectedAgent.specialization}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-zinc-500">
                        <span>model: {selectedAgent.model}</span>
                        <span aria-hidden="true">·</span>
                        <span>profil: {selectedAgent.mcpProfile}</span>
                        <span aria-hidden="true">·</span>
                        <span>sesja: {selectedAgent.sessionId}</span>
                        <span aria-hidden="true">·</span>
                        <span>grupy: {selectedAgent.allowedGroups.length}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditorMode((m) => (m === 'edit' ? 'closed' : 'edit'))}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        Edytuj
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === `clone-${selectedAgent.id}`}
                        onClick={() => void handleCloneAgent(selectedAgent)}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Duplikuj
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === `pause-${selectedAgent.id}`}
                        onClick={() => void handleTogglePause(selectedAgent)}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
                      >
                        {selectedAgent.status === 'paused' ? (
                          <>
                            <Play className="h-3.5 w-3.5" /> Wznów
                          </>
                        ) : (
                          <>
                            <Pause className="h-3.5 w-3.5" /> Wstrzymaj
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === `del-${selectedAgent.id}`}
                        onClick={() => void handleDeleteAgent(selectedAgent)}
                        className="rounded-lg border border-rose-500/30 p-1.5 text-rose-500 hover:bg-rose-500/10"
                        title="Usuń agenta"
                        aria-label="Usuń agenta"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Compact Agent Operational Metrics Row */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs tabular-nums">
                    <div>
                      <div className="text-[11px] text-zinc-500">Budżet mies.</div>
                      <div className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                        ${selectedAgent.stats.totalCostUsd.toFixed(4)} / ${selectedAgent.monthlyBudgetUsd}
                        <span className="text-zinc-500"> ({selectedAgent.stats.budgetUsedPct}%)</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Polecenia / MCP</div>
                      <div className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                        {selectedAgent.stats.totalCommands} / {selectedAgent.stats.totalToolCalls}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Śr. latencja</div>
                      <div className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                        {selectedAgent.stats.avgLatencyMs} ms
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Obecność zewnętrzna</div>
                      <div className={`font-medium ${presenceTextClass(selectedAgent.presence.status)}`}>
                        {presenceLabel(selectedAgent.presence.status)}
                        {selectedAgent.presence.clientName ? ` · ${selectedAgent.presence.clientName}` : ''}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 2: Direct Command Dispatch + Presets */}
                <div className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      <Terminal className="h-3.5 w-3.5 text-indigo-500" />
                      Wydaj polecenie bezpośrednio agentowi
                    </div>
                    <select
                      value={commandMode}
                      onChange={(e) => setCommandMode(e.target.value as 'auto' | 'mcp_pipeline' | 'ai_run')}
                      className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2 py-1 text-[11px] font-mono text-zinc-800 dark:text-zinc-200"
                    >
                      <option value="auto">Tryb: Auto (AI / MCP)</option>
                      <option value="mcp_pipeline">Tryb: Planer MCP</option>
                      <option value="ai_run">Tryb: AI Inference</option>
                    </select>
                  </div>

                  {/* Quick Presets */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-zinc-500">Szybkie zadania:</span>
                    {QUICK_COMMAND_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setCommandText(preset.command)}
                        className="rounded-md border border-zinc-200 dark:border-zinc-800 px-2 py-0.5 text-[11px] text-zinc-600 dark:text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors whitespace-nowrap shrink-0"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={commandText}
                      onChange={(e) => setCommandText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleDispatchCommand(selectedAgent)
                      }}
                      placeholder={`Wpisz zadanie dla ${selectedAgent.name}...`}
                      className="flex-1 min-w-0 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                    />
                    <button
                      type="button"
                      disabled={busyAction === `cmd-${selectedAgent.id}` || selectedAgent.status === 'paused'}
                      onClick={() => void handleDispatchCommand(selectedAgent)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {busyAction === `cmd-${selectedAgent.id}` ? 'Wykonywanie...' : 'Wyślij'}
                    </button>
                  </div>
                </div>

                {/* Section 3: Scoped MCP Tokens + Inline Quota Edit + One-Click Rotation */}
                <div className="p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      <KeyRound className="h-3.5 w-3.5 text-amber-500" />
                      Tokeny dostępu MCP ({selectedAgent.stats.activeTokensCount} aktywnych)
                    </div>
                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                      {selectedAgent.stats.totalTokenUses} użyć łącznie
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                    <input
                      type="text"
                      value={tokenLabel}
                      onChange={(e) => setTokenLabel(e.target.value)}
                      placeholder={`Etykieta (np. ${selectedAgent.slug}-ci)`}
                      className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                    />
                    <select
                      value={tokenProfile || selectedAgent.mcpProfile}
                      onChange={(e) => setTokenProfile(e.target.value)}
                      className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                    >
                      {data.availableProfiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          profil: {p.id}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={1000000}
                      value={tokenMaxDailyCalls}
                      onChange={(e) => setTokenMaxDailyCalls(e.target.value)}
                      placeholder="Limit wyw./dzień"
                      title="Twardy dzienny limit wywołań MCP (429 po przekroczeniu)"
                      className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100 tabular-nums"
                    />
                    <input
                      type="number"
                      min={0.01}
                      step={0.5}
                      max={100000}
                      value={tokenMaxMonthlyUsd}
                      onChange={(e) => setTokenMaxMonthlyUsd(e.target.value)}
                      placeholder="Limit USD/mies."
                      title="Twardy miesięczny limit kosztu USD (402 po przekroczeniu)"
                      className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100 tabular-nums"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        min={1}
                        max={3650}
                        value={tokenTtlDays}
                        onChange={(e) => setTokenTtlDays(Number(e.target.value) || 90)}
                        className="w-16 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100 tabular-nums"
                        title="Ważność (dni)"
                      />
                      <button
                        type="button"
                        disabled={busyAction === `token-${selectedAgent.id}`}
                        onClick={() => void handleIssueToken(selectedAgent)}
                        className="flex-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
                      >
                        Utwórz
                      </button>
                    </div>
                  </div>

                  {selectedAgent.tokens.length > 0 && (
                    <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800 border-t border-zinc-200/70 dark:border-zinc-800 max-h-56 overflow-y-auto">
                      {selectedAgent.tokens.map((tok) => {
                        const isEditingQuota = editingQuotaTokenId === tok.id
                        return (
                          <div key={tok.id} className="py-2.5 space-y-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-x-2">
                                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                    {tok.label}
                                  </span>
                                  <span className="font-mono text-[11px] text-zinc-500">{tok.prefix}…</span>
                                  <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
                                    {tok.mcpProfile ?? 'full'}
                                  </span>
                                </div>
                                <div className="font-mono text-[11px] text-zinc-500 tabular-nums">
                                  Dziś: {tok.callsToday}
                                  {tok.maxDailyCalls ? ` / ${tok.maxDailyCalls}` : ' (bez limitu)'}
                                  {' · '}
                                  Mies.: ${Number(tok.spentThisMonthUsd ?? 0).toFixed(4)}
                                  {tok.maxMonthlyCostUsd ? ` / $${tok.maxMonthlyCostUsd}` : ' (bez limitu)'}
                                  {tok.quotaStatus !== 'ok' && (
                                    <span className="ml-2 text-rose-600 dark:text-rose-400 font-semibold">
                                      ·{' '}
                                      {tok.quotaStatus === 'daily_calls_exceeded'
                                        ? 'Przekroczono limit dzienny (429)'
                                        : tok.quotaStatus === 'monthly_budget_exceeded'
                                          ? 'Przekroczono limit USD (402)'
                                          : 'Blisko limitu'}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0 tabular-nums text-[11px]">
                                <span className="text-zinc-500">{tok.uses} użyć</span>
                                {tok.active ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        isEditingQuota ? setEditingQuotaTokenId(null) : startEditTokenQuota(tok)
                                      }
                                      className="text-zinc-600 dark:text-zinc-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline whitespace-nowrap"
                                    >
                                      Limity
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyAction === `rotate-${tok.id}`}
                                      onClick={() => void handleRotateToken(selectedAgent, tok)}
                                      className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                                      title="Zrotuj token (unieważni stary i wyda nowy z tymi samymi limitami)"
                                    >
                                      <RotateCw className="h-3 w-3" />
                                      Rotuj
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyAction === `revoke-${tok.id}`}
                                      onClick={() => void handleRevokeToken(selectedAgent.id, tok.id)}
                                      className="text-rose-600 dark:text-rose-400 hover:underline whitespace-nowrap"
                                    >
                                      Unieważnij
                                    </button>
                                  </>
                                ) : (
                                  <span className="text-zinc-400">Unieważniony</span>
                                )}
                              </div>
                            </div>

                            {isEditingQuota && (
                              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-zinc-50 dark:bg-zinc-950/70 p-2">
                                <input
                                  type="number"
                                  min={1}
                                  max={1000000}
                                  value={editQuotaDaily}
                                  onChange={(e) => setEditQuotaDaily(e.target.value)}
                                  placeholder="Dzienny limit (puste = brak)"
                                  className="w-40 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1 text-[11px] font-mono tabular-nums"
                                />
                                <input
                                  type="number"
                                  min={0.01}
                                  step={0.5}
                                  max={100000}
                                  value={editQuotaUsd}
                                  onChange={(e) => setEditQuotaUsd(e.target.value)}
                                  placeholder="Limit USD/mies. (puste = brak)"
                                  className="w-44 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1 text-[11px] font-mono tabular-nums"
                                />
                                <button
                                  type="button"
                                  disabled={busyAction === `quota-${tok.id}`}
                                  onClick={() => void handleSaveTokenQuota(selectedAgent.id, tok.id)}
                                  className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-500 whitespace-nowrap"
                                >
                                  Zapisz limity
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingQuotaTokenId(null)}
                                  className="text-[11px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                                >
                                  Anuluj
                                </button>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* Section 4: Recent Commands Output & Step Timeline */}
                <div className="p-5 space-y-3">
                  <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Historia poleceń i wyników ({selectedAgent.recentCommands.length})
                  </div>
                  {selectedAgent.recentCommands.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 p-5 text-center text-xs text-zinc-500">
                      Brak wykonanych poleceń dla tego agenta. Wyślij pierwsze polecenie powyżej lub użyj szybkiego szablonu.
                    </div>
                  ) : (
                    <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                      {selectedAgent.recentCommands.map((cmd) => {
                        const stepsOpen = Boolean(expandedCommandIds[cmd.commandId])
                        return (
                          <div
                            key={cmd.commandId}
                            className="border-t border-zinc-200/70 dark:border-zinc-800 pt-3 first:border-t-0 first:pt-0 space-y-2 text-xs"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-semibold text-zinc-900 dark:text-zinc-100">{cmd.command}</span>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                                  {cmd.durationMs} ms · ${cmd.costUsd.toFixed(5)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void copyCommandOutput(cmd.commandId, cmd.output)}
                                  className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                                  title="Kopiuj wynik"
                                  aria-label="Kopiuj wynik polecenia"
                                >
                                  {copiedCommandId === cmd.commandId ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span className="font-mono text-indigo-600 dark:text-indigo-400">
                                profil: {cmd.recommendedProfile} · narzędzia: {cmd.recommendedTools.join(', ')}
                              </span>
                              {cmd.steps.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedCommandIds((prev) => ({
                                      ...prev,
                                      [cmd.commandId]: !prev[cmd.commandId],
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap"
                                >
                                  {stepsOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                                  Kroki wykonania ({cmd.steps.length})
                                </button>
                              )}
                            </div>

                            {stepsOpen && cmd.steps.length > 0 && (
                              <ol className="space-y-1 rounded-lg bg-zinc-50 dark:bg-zinc-950/70 p-2.5 text-[11px] border border-zinc-200/70 dark:border-zinc-800">
                                {cmd.steps.map((step, idx) => (
                                  <li key={`${cmd.commandId}-step-${idx}`} className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <span className="font-medium text-zinc-800 dark:text-zinc-200">
                                        {idx + 1}. {step.label}
                                      </span>
                                      <div className="text-zinc-500 truncate">{step.detail}</div>
                                    </div>
                                    <span className="font-mono text-[10px] text-zinc-400 shrink-0 tabular-nums">
                                      {formatTime(step.timestamp)}
                                    </span>
                                  </li>
                                ))}
                              </ol>
                            )}

                            <pre className="whitespace-pre-wrap rounded-lg bg-zinc-950 p-3 text-[11px] font-mono text-emerald-200">
                              {cmd.output}
                            </pre>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SWARMS & COLLABORATION */}
      {activeTab === 'swarms' && data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Swarm Builder */}
          <div className="lg:col-span-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-5 space-y-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <Network className="h-4 w-4 text-indigo-500" />
              Połącz agentów w rój współpracy
            </div>
            <input
              type="text"
              value={swarmName}
              onChange={(e) => setSwarmName(e.target.value)}
              placeholder="Nazwa roju (np. Rój Audytu Bezpieczeństwa)"
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
            />
            <textarea
              rows={2}
              value={swarmObjective}
              onChange={(e) => setSwarmObjective(e.target.value)}
              placeholder="Wspólny cel operacyjny roju..."
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={swarmTopology}
                onChange={(e) => setSwarmTopology(e.target.value as SwarmTopology)}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-2 text-xs text-zinc-900 dark:text-zinc-100"
              >
                <option value="supervisor-workers">Nadzorca → Specjaliści</option>
                <option value="roundtable-consensus">Okrągły stół</option>
                <option value="pipeline-handoff">Potok (Handoff)</option>
                <option value="parallel-specialists">Równolegli Specjaliści</option>
              </select>
              <input
                type="number"
                min={1}
                max={20000}
                value={swarmBudget}
                onChange={(e) => setSwarmBudget(Number(e.target.value) || 25)}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100 tabular-nums"
                title="Wspólny budżet USD"
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Członkowie roju (min. 2 — pierwszy jest liderem):
              </div>
              <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg max-h-48 overflow-y-auto">
                {data.agents.map((a) => {
                  const checked = swarmMembers.includes(a.id)
                  return (
                    <label
                      key={a.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-950/60"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSwarmMembers((prev) =>
                              e.target.checked ? [...prev, a.id] : prev.filter((id) => id !== a.id),
                            )
                          }
                        />
                        <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">{a.name}</span>
                      </span>
                      <span className="font-mono text-[11px] text-zinc-500">{a.mcpProfile}</span>
                    </label>
                  )
                })}
              </div>
            </div>

            <button
              type="button"
              disabled={busyAction === 'create-swarm' || swarmMembers.length < 2}
              onClick={() => void handleCreateSwarm()}
              className="w-full rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {busyAction === 'create-swarm' ? 'Tworzenie roju...' : 'Utwórz Rój Agentów'}
            </button>
          </div>

          {/* Swarms List with Topology Diagram, Inline Editor & Mission Blackboard */}
          <div className="lg:col-span-8 space-y-4">
            {data.swarms.map((swarm) => {
              const memberNames = swarm.memberAgentIds.map(
                (id) => data.agents.find((a) => a.id === id)?.name ?? id,
              )
              const isEditing = editingSwarmId === swarm.swarmId
              return (
                <div
                  key={swarm.swarmId}
                  className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{swarm.name}</h3>
                        <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
                          {topologyLabel(swarm.topology)}
                          {swarm.lastExecutionMode
                            ? ` · ${swarm.lastExecutionMode === 'parallel' ? 'równoległy MCP' : 'sekwencyjny MCP'}`
                            : ''}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400">{swarm.objective}</p>
                      <div className="text-[11px] text-zinc-500">
                        Skład: {memberNames.join(' · ')} · Budżet: ${swarm.sharedBudgetUsd} · Uruchomienia: {swarm.totalRuns}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 tabular-nums text-xs">
                      <span className="font-mono font-medium text-emerald-600 dark:text-emerald-400">
                        ${swarm.totalCostUsd.toFixed(5)}
                      </span>
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingSwarmId(null) : startEditSwarm(swarm))}
                        className="rounded-lg border border-zinc-200 dark:border-zinc-700 p-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        title="Edytuj skład i budżet roju"
                        aria-label="Edytuj rój"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {swarm.turns.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleExportSwarmMarkdown(swarm)}
                          className="rounded-lg border border-zinc-200 dark:border-zinc-700 p-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          title="Eksportuj raport misji (.md)"
                          aria-label="Eksportuj raport roju"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteSwarm(swarm.swarmId)}
                        className="rounded-lg border border-rose-500/30 p-1.5 text-rose-500 hover:bg-rose-500/10"
                        title="Usuń rój"
                        aria-label="Usuń rój"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Visual SVG Topology Diagram */}
                  <SwarmTopologyDiagram swarm={swarm} agents={data.agents} />

                  {/* Inline Swarm Editor */}
                  {isEditing && (
                    <div className="rounded-lg border border-indigo-500/30 bg-zinc-50 dark:bg-zinc-950/70 p-3.5 space-y-3">
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Edycja topologii, składu i budżetu roju
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          value={editSwarmTopology}
                          onChange={(e) => setEditSwarmTopology(e.target.value as SwarmTopology)}
                          className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs"
                        >
                          <option value="supervisor-workers">Nadzorca → Specjaliści</option>
                          <option value="roundtable-consensus">Okrągły stół (Konsensus)</option>
                          <option value="pipeline-handoff">Potok (Handoff)</option>
                          <option value="parallel-specialists">Równolegli Specjaliści</option>
                        </select>
                        <input
                          type="number"
                          min={1}
                          max={20000}
                          value={editSwarmBudget}
                          onChange={(e) => setEditSwarmBudget(Number(e.target.value) || 25)}
                          className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs font-mono tabular-nums"
                          title="Wspólny budżet USD"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {data.agents.map((a) => {
                          const selected = editSwarmMembers.includes(a.id)
                          return (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() =>
                                setEditSwarmMembers((prev) =>
                                  prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id],
                                )
                              }
                              className={`rounded-md border px-2 py-1 text-xs whitespace-nowrap ${
                                selected
                                  ? 'border-indigo-500 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-medium'
                                  : 'border-zinc-200 dark:border-zinc-800 text-zinc-500'
                              }`}
                            >
                              {a.name}
                            </button>
                          )
                        })}
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingSwarmId(null)}
                          className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs text-zinc-600 dark:text-zinc-300"
                        >
                          Anuluj
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === `edit-swarm-${swarm.swarmId}`}
                          onClick={() => void handleSaveSwarmEdit(swarm.swarmId)}
                          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                        >
                          Zapisz zmiany
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Circuit Breaker Alert + One-Click Reset */}
                  {swarm.circuitBreakerTripped && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200">
                      <span>
                        Bezpiecznik budżetowy aktywny: {swarm.circuitBreakerReason || 'Przekroczono limit USD misji.'}
                      </span>
                      <button
                        type="button"
                        disabled={busyAction === `reset-breaker-${swarm.swarmId}`}
                        onClick={() => void handleResetSwarmBreaker(swarm)}
                        className="rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500 whitespace-nowrap shrink-0"
                      >
                        Odblokuj bezpiecznik
                      </button>
                    </div>
                  )}

                  {/* Launch Swarm Mission + Hard USD Circuit Breaker Cap */}
                  <div className="flex flex-wrap sm:flex-nowrap gap-2">
                    <input
                      type="text"
                      value={swarmMissionDrafts[swarm.swarmId] ?? ''}
                      onChange={(e) =>
                        setSwarmMissionDrafts((prev) => ({ ...prev, [swarm.swarmId]: e.target.value }))
                      }
                      placeholder="Opisz misję do wykonania przez rój..."
                      className="flex-1 min-w-0 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                    />
                    <input
                      type="number"
                      min={0.0001}
                      step={0.01}
                      max={10000}
                      value={swarmMissionCapDrafts[swarm.swarmId] ?? ''}
                      onChange={(e) =>
                        setSwarmMissionCapDrafts((prev) => ({ ...prev, [swarm.swarmId]: e.target.value }))
                      }
                      placeholder="Limit $ misji"
                      title="Twardy bezpiecznik budżetowy USD dla tej misji (opcjonalnie)"
                      className="w-28 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100 tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={busyAction === `launch-${swarm.swarmId}`}
                      onClick={() => void handleLaunchSwarm(swarm.swarmId)}
                      className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
                    >
                      {busyAction === `launch-${swarm.swarmId}` ? 'Praca roju...' : 'Uruchom misję'}
                    </button>
                  </div>

                  {/* Operator Directive */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={swarmDirectiveDrafts[swarm.swarmId] ?? ''}
                      onChange={(e) =>
                        setSwarmDirectiveDrafts((prev) => ({ ...prev, [swarm.swarmId]: e.target.value }))
                      }
                      placeholder="Wstrzyknij dyrektywę operatora na tablicę roju..."
                      className="flex-1 min-w-0 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                    />
                    <button
                      type="button"
                      disabled={busyAction === `dir-${swarm.swarmId}`}
                      onClick={() => void handleSendSwarmDirective(swarm.swarmId)}
                      className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
                    >
                      Dyrektywa
                    </button>
                  </div>

                  {/* Swarm Turns Transcript */}
                  {swarm.turns.length > 0 && (
                    <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800 max-h-72 overflow-y-auto pt-2 border-t border-zinc-200 dark:border-zinc-800">
                      {swarm.turns.slice(-12).map((turn) => (
                        <div
                          key={turn.turnId}
                          className={`py-2.5 text-xs space-y-1 ${
                            turn.actionKind === 'circuit_breaker' ? 'text-rose-700 dark:text-rose-300' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {turn.agentName}{' '}
                              <span className="font-mono font-normal text-indigo-600 dark:text-indigo-400">
                                {turn.actionKind} · runda #{turn.round}
                                {turn.executionMode ? ` · ${turn.executionMode}` : ''}
                              </span>
                            </span>
                            <span className="font-mono text-[11px] text-zinc-500 tabular-nums shrink-0">
                              {turn.tokensUsed} tok · ${turn.costUsd.toFixed(5)}
                            </span>
                          </div>
                          <div className="text-zinc-700 dark:text-zinc-300">{turn.content}</div>
                          {turn.executedTools && turn.executedTools.length > 0 && (
                            <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                              Narzędzia MCP:{' '}
                              {turn.executedTools
                                .map((t) => `${t.tool} (${t.ok ? 'OK' : 'ERR'}, ${t.durationMs} ms, profil ${t.scopedProfile})`)
                                .join(' · ')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* TAB 3: LIVE ACTIVITY & EXTERNAL PRESENCE MONITOR */}
      {activeTab === 'activity' && data && (
        <div className="space-y-4">
          {/* External Presence & Heartbeat Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {data.agents.map((a) => (
              <div
                key={a.id}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {a.name}
                  </span>
                  <span className={`text-[11px] font-medium shrink-0 ${presenceTextClass(a.presence.status)}`}>
                    {presenceLabel(a.presence.status)}
                  </span>
                </div>
                <div className="text-xs text-zinc-600 dark:text-zinc-300 truncate">{a.currentAction}</div>
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-zinc-200/70 dark:border-zinc-800 font-mono text-[10px] text-zinc-500 tabular-nums">
                  <span className="truncate">
                    {a.presence.lastToolCalled ? `MCP: ${a.presence.lastToolCalled}` : `profil: ${a.mcpProfile}`}
                  </span>
                  <span className="shrink-0">{formatTime(a.presence.lastHeartbeatAt ?? a.lastActiveAt)}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Filterable Activity Feed */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Strumień aktywności floty ({filteredActivity.length})
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={activitySearch}
                    onChange={(e) => setActivitySearch(e.target.value)}
                    placeholder="Filtruj zdarzenia..."
                    className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 pl-8 pr-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <select
                  value={activityKindFilter}
                  onChange={(e) => setActivityKindFilter(e.target.value as ActivityKindFilter)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                >
                  <option value="all">Wszystkie typy</option>
                  <option value="command">Polecenia</option>
                  <option value="mcp_tool">Narzędzia MCP</option>
                  <option value="swarm_turn">Tury rojów</option>
                </select>
                <select
                  value={activityAgentFilter}
                  onChange={(e) => setActivityAgentFilter(e.target.value)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                >
                  <option value="all">Wszyscy agenci</option>
                  {data.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredActivity.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 p-6 text-center text-xs text-zinc-500">
                Brak zdarzeń spełniających kryteria filtra. Wydaj polecenie agentowi lub uruchom misję roju.
              </div>
            ) : (
              <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800 max-h-[480px] overflow-y-auto">
                {filteredActivity.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">{item.agentName}</span>
                        <span className="text-[11px] text-indigo-600 dark:text-indigo-400">
                          {activityKindLabel(item.kind)}
                        </span>
                        <span
                          className={`text-[11px] ${
                            item.status === 'error'
                              ? 'text-rose-600 dark:text-rose-400'
                              : item.status === 'running'
                                ? 'text-sky-600 dark:text-sky-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {item.status === 'error' ? 'Błąd' : item.status === 'running' ? 'W trakcie' : 'OK'}
                        </span>
                      </div>
                      <div className="text-zinc-800 dark:text-zinc-200 truncate">{item.title}</div>
                      <div className="text-[11px] text-zinc-500 truncate">{item.detail}</div>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-[11px] text-zinc-500 tabular-nums shrink-0">
                      {item.durationMs !== null && <span>{item.durationMs} ms</span>}
                      {item.costUsd !== null && <span>${item.costUsd.toFixed(5)}</span>}
                      <span>{formatTime(item.timestamp)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: PER-AGENT ANALYTICS, VISUAL COST BREAKDOWN & CSV EXPORT */}
      {activeTab === 'costs' && data && (
        <div className="space-y-4">
          {/* Visual Per-Agent Cost Share Strip */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Udział kosztów i wykorzystanie budżetów miesięcznych
              </div>
              <span className="font-mono text-xs text-zinc-500 tabular-nums">
                Łączny budżet floty: ${data.summary.totalMonthlyBudgetUsd} · zużycie {data.summary.fleetBudgetUsedPct}%
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {sortedCostAgents.map((a) => {
                const relativeShare = Math.min(100, Math.round((a.stats.totalCostUsd / maxAgentCost) * 100))
                return (
                  <div key={`bar-${a.id}`} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                      <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                        {a.name}{' '}
                        <span className="font-mono text-[11px] text-zinc-500">({a.model})</span>
                      </span>
                      <span className="font-mono text-zinc-700 dark:text-zinc-300 shrink-0">
                        ${a.stats.totalCostUsd.toFixed(5)} · {a.stats.budgetUsedPct}% z ${a.monthlyBudgetUsd}
                      </span>
                    </div>
                    <progress
                      value={Math.max(relativeShare, a.stats.totalCostUsd > 0 ? 3 : 0)}
                      max={100}
                      className={`h-2 w-full overflow-hidden rounded-full ${
                        a.stats.budgetUsedPct >= 85
                          ? 'accent-rose-500'
                          : a.stats.budgetUsedPct >= 60
                            ? 'accent-amber-500'
                            : 'accent-indigo-500'
                      }`}
                    />
                  </div>
                )
              })}
            </div>
          </div>

          {/* Sortable High-Density Cost Table */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-5 overflow-x-auto space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
                Statystyki wydajności i kontrola kosztów agentów
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={costSortBy}
                  onChange={(e) => setCostSortBy(e.target.value as CostSortField)}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200"
                >
                  <option value="cost">Sortuj: Koszt USD</option>
                  <option value="tokens">Sortuj: Tokeny</option>
                  <option value="commands">Sortuj: Polecenia</option>
                  <option value="success">Sortuj: Skuteczność</option>
                  <option value="latency">Sortuj: Śr. latencja</option>
                </select>
                <button
                  type="button"
                  onClick={handleExportCostsCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  Eksportuj CSV
                </button>
              </div>
            </div>

            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                  <th className="py-2 pr-3 font-medium">Agent</th>
                  <th className="py-2 px-2 font-medium">Model / Profil</th>
                  <th className="py-2 px-2 font-medium text-right">Polecenia</th>
                  <th className="py-2 px-2 font-medium text-right">Wywołania MCP</th>
                  <th className="py-2 px-2 font-medium text-right">Skuteczność</th>
                  <th className="py-2 px-2 font-medium text-right">Śr. latencja</th>
                  <th className="py-2 px-2 font-medium text-right">Tokeny</th>
                  <th className="py-2 px-2 font-medium text-right">Koszt / pol.</th>
                  <th className="py-2 px-2 font-medium text-right">Koszt USD</th>
                  <th className="py-2 pl-2 font-medium text-right">Budżet mies. ($)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/60 dark:divide-zinc-800/70 tabular-nums">
                {sortedCostAgents.map((a) => {
                  const costPerCmd =
                    a.stats.totalCommands > 0 ? a.stats.totalCostUsd / a.stats.totalCommands : 0
                  return (
                    <tr key={a.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-950/40">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">{a.name}</div>
                        <div className="text-[11px] text-zinc-500">{a.role}</div>
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[11px]">
                        <div>{a.model}</div>
                        <div className="text-zinc-500">{a.mcpProfile}</div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono">{a.stats.totalCommands}</td>
                      <td className="py-2.5 px-2 text-right font-mono">{a.stats.totalToolCalls}</td>
                      <td className="py-2.5 px-2 text-right font-mono text-emerald-600 dark:text-emerald-400">
                        {a.stats.successRatePct}%
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono">{a.stats.avgLatencyMs} ms</td>
                      <td className="py-2.5 px-2 text-right font-mono">
                        {a.stats.totalTokensUsed.toLocaleString('pl-PL')}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-zinc-500">
                        ${costPerCmd.toFixed(5)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                        ${a.stats.totalCostUsd.toFixed(5)}
                      </td>
                      <td className="py-2.5 pl-2 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={10000}
                            value={budgetDrafts[a.id] ?? a.monthlyBudgetUsd}
                            onChange={(e) =>
                              setBudgetDrafts((prev) => ({ ...prev, [a.id]: Number(e.target.value) || 1 }))
                            }
                            className="w-16 rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-1.5 py-1 text-right font-mono text-xs"
                          />
                          <button
                            type="button"
                            disabled={busyAction === `budget-${a.id}`}
                            onClick={() => void handleSaveBudget(a)}
                            className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-500 whitespace-nowrap"
                          >
                            Zapisz
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
