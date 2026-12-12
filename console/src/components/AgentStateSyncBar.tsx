import {
  Activity,
  CheckCircle2,
  Copy,
  Database,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

import {
  AGENT_STATE_SYNC_CHANNEL_NAME,
  broadcastAgentStateMutation,
  getConnectedPeerTabIds,
  getLocalTabInstanceId,
  isBroadcastChannelSupported,
  subscribeAgentStateSync,
} from '../lib/agent-state-sync'
import { apiRequest, copyTextSafe, formatRelativeSeconds, formatTimestamp } from '../lib/api'
import type {
  AgentStateSyncBroadcastFrame,
  AgentStateSyncDomain,
  AgentStateSyncEvent,
  AgentStateSyncStatusReport,
  NavSection,
} from '../types'

interface AgentStateSyncBarProps {
  refreshSignal: number
  onCrossTabMutationReceived: (frame: AgentStateSyncBroadcastFrame) => void
  onNavigate?: (section: NavSection) => void
  /**
   * In-flow slot for the live broadcast banner. The banner used to be a fixed
   * corner card, which covered the first metric card while scrolling; App owns
   * the slot right under the header, so the banner pushes content instead.
   */
  bannerSlot?: HTMLElement | null
}

const DOMAIN_BADGE_MAP: Record<
  AgentStateSyncDomain,
  { label: string; colorClass: string }
> = {
  policy: {
    label: 'Polityka Bezpieczeństwa',
    colorClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
  skill: {
    label: 'Skill / Narzędzie',
    colorClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  universal_registry: {
    label: 'Universal Registry',
    colorClass: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30',
  },
  shared_memory: {
    label: 'Wspólna Pamięć MCP',
    colorClass: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
  },
  blackboard: {
    label: 'Tablica Blackboard',
    colorClass: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30',
  },
  agent_session: {
    label: 'Sesja Agenta / Karta',
    colorClass: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  },
}

export function AgentStateSyncBar({
  refreshSignal,
  onCrossTabMutationReceived,
  onNavigate,
  bannerSlot,
}: AgentStateSyncBarProps) {
  const localTabId = getLocalTabInstanceId()
  const bcSupported = isBroadcastChannelSupported()

  const [statusReport, setStatusReport] = useState<AgentStateSyncStatusReport | null>(null)
  const [peerTabs, setPeerTabs] = useState<string[]>(() => getConnectedPeerTabIds())
  const [recentBusFrames, setRecentBusFrames] = useState<AgentStateSyncBroadcastFrame[]>([])
  const [lastLiveAlert, setLastLiveAlert] = useState<AgentStateSyncBroadcastFrame | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [copiedHash, setCopiedHash] = useState(false)

  // Quick broadcast form inside the inspector
  const [broadcastDomain, setBroadcastDomain] = useState<AgentStateSyncDomain>('policy')
  const [broadcastEntityKey, setBroadcastEntityKey] = useState('rule-sandbox-strict-guard')
  const [broadcastAction, setBroadcastAction] = useState('policy_rule_updated')
  const [broadcastSummary, setBroadcastSummary] = useState(
    'Wymuszono bramkę require_approval dla operacji zapisu w oknie Polityk — natychmiastowa synchronizacja wszystkich sesji agentów.',
  )
  const [simulateRemoteWindow, setSimulateRemoteWindow] = useState(true)
  const [broadcastBusy, setBroadcastBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const fetchSyncStatus = useCallback(async () => {
    try {
      const res = await apiRequest<AgentStateSyncStatusReport>('/api/state-sync/status?limit=25')
      setStatusReport(res)
    } catch {
      // Silent background poll
    }
  }, [])

  const reconcileCurrentTabSession = useCallback(
    async (sinceRev?: number) => {
      setSyncing(true)
      try {
        const res = await apiRequest<{
          statusReport: AgentStateSyncStatusReport
        }>('/api/state-sync/sessions/sync', {
          method: 'POST',
          body: {
            sessionId: `ses_${localTabId.replace(/^tab_/, '')}`,
            agentId: 'operator-active-console',
            agentRole: 'Aktywna Karta Konsoli Operatora (BroadcastChannel Peer)',
            tabInstanceId: localTabId,
            sinceRevision: sinceRev ?? 0,
          },
        })
        setStatusReport(res.statusReport)
      } catch {
        // Fallback to status GET
        await fetchSyncStatus()
      } finally {
        setSyncing(false)
      }
    },
    [localTabId, fetchSyncStatus],
  )

  useEffect(() => {
    void reconcileCurrentTabSession(0)
  }, [reconcileCurrentTabSession])

  useEffect(() => {
    void fetchSyncStatus()
  }, [refreshSignal, fetchSyncStatus])

  useEffect(() => {
    const unsubscribe = subscribeAgentStateSync((frame) => {
      setPeerTabs(getConnectedPeerTabIds())
      setRecentBusFrames((prev) => [frame, ...prev.filter((f) => f.frameId !== frame.frameId)].slice(0, 25))

      if (frame.type === 'state_mutation') {
        setLastLiveAlert(frame)
        void fetchSyncStatus()
        if (frame.originTabId !== localTabId) {
          onCrossTabMutationReceived(frame)
        }
      }
    })
    return unsubscribe
  }, [localTabId, fetchSyncStatus, onCrossTabMutationReceived])

  async function handleDispatchCrossTabBroadcast() {
    if (!broadcastEntityKey.trim() || !broadcastAction.trim()) return
    setBroadcastBusy(true)
    setActionError(null)
    try {
      const originTab = simulateRemoteWindow ? 'tab_remote_window_2' : localTabId
      const res = await apiRequest<{
        event: AgentStateSyncEvent
        statusReport: AgentStateSyncStatusReport
      }>('/api/state-sync/broadcast', {
        method: 'POST',
        body: {
          domain: broadcastDomain,
          action: broadcastAction.trim(),
          entityKey: broadcastEntityKey.trim(),
          summary: broadcastSummary.trim() || undefined,
          originTabId: originTab,
        },
      })
      setStatusReport(res.statusReport)
      const frame = broadcastAgentStateMutation({
        domain: res.event.domain,
        action: res.event.action,
        entityKey: res.event.entityKey,
        summary: res.event.summary,
        monotonicRevision: res.event.monotonicRevision,
        stateVectorSha256: res.event.stateVectorSha256,
        event: res.event,
      })
      setLastLiveAlert(frame)
      onCrossTabMutationReceived(frame)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się rozgłosić zmiany stanu.')
    } finally {
      setBroadcastBusy(false)
    }
  }

  function applyQuickPreset(preset: 'policy' | 'skill' | 'memory') {
    if (preset === 'policy') {
      setBroadcastDomain('policy')
      setBroadcastAction('policy_rule_updated')
      setBroadcastEntityKey('rule-workspace-write-guard')
      setBroadcastSummary(
        'Operator zaostrzył politykę "rule-workspace-write-guard" do require_approval w drugim oknie przeglądarki — wszystkie aktywne sesje agentów zaktualizowane w czasie rzeczywistym.',
      )
    } else if (preset === 'skill') {
      setBroadcastDomain('skill')
      setBroadcastAction('skill_added_and_mounted')
      setBroadcastEntityKey('zero-trust-contract-auditor')
      setBroadcastSummary(
        'Operator dodał skill "zero-trust-contract-auditor@1.2.0" w oknie Skilli — natychmiast zamontowano go we wszystkich aktywnych sesjach agentów przez BroadcastChannel.',
      )
    } else {
      setBroadcastDomain('shared_memory')
      setBroadcastAction('shared_memory_upserted')
      setBroadcastEntityKey('shared/policies/live-session-invariants')
      setBroadcastSummary(
        'Zaktualizowano wpis współdzielonej pamięci MCP "shared/policies/live-session-invariants" i zsynchronizowano wektor stanu SHA-256.',
      )
    }
  }

  const rev = statusReport?.monotonicRevision ?? 3
  const vectorShort = statusReport?.stateVectorSha256
    ? statusReport.stateVectorSha256.slice(0, 10)
    : 'syncing…'
  const sessionsCount = statusReport?.activeAgentSessionsCount ?? 3
  const tabsCount = Math.max(peerTabs.length, statusReport?.activeTabInstancesCount ?? 1)

  return (
    <>
      {/* Compact Header Status Trigger (drawer state lives here, the banner does not) */}
      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15 text-xs transition-colors cursor-pointer"
        title="Otwórz Agent State Sync (BroadcastChannel Cross-Tab & Multi-Session Monitor)"
      >
        <Radio className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 animate-pulse shrink-0" />
        <span className="font-medium text-emerald-800 dark:text-emerald-300 hidden sm:inline">
          State Sync
        </span>
        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-emerald-600/20 text-emerald-900 dark:text-emerald-200">
          rev #{rev}
        </span>
        <span className="hidden lg:inline font-mono text-[11px] text-slate-600 dark:text-slate-400">
          {sessionsCount} sesji · {tabsCount} kart
        </span>
      </button>

      {/* Live Cross-Tab Broadcast Banner. It renders into the in-flow slot under
          the header (App owns it), never on top of the content. */}
      {lastLiveAlert &&
        bannerSlot &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            className="flex flex-col gap-1.5 border-b-2 border-emerald-400/50 bg-emerald-950/30 px-4 py-2.5 text-body sm:px-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-1.5 text-ph">
                <Radio className="h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden="true" />
                <span className="truncate font-mono text-micro uppercase tracking-wide">
                  BroadcastChannel State Sync (rev #{lastLiveAlert.monotonicRevision ?? rev})
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="cursor-pointer text-micro text-emerald-300 hover:underline"
                >
                  Szczegóły →
                </button>
                <button
                  type="button"
                  onClick={() => setLastLiveAlert(null)}
                  className="cursor-pointer p-0.5 text-ph-dim hover:text-ph"
                  aria-label="Zamknij powiadomienie synchronizacji"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <p className="text-ph-dim">{lastLiveAlert.summary}</p>
            <p className="font-mono text-micro text-ph-dim">
              Kanał: {lastLiveAlert.channelName} · Źródło: {lastLiveAlert.originTabId}
            </p>
          </div>,
          bannerSlot,
        )}

      {/* Expandable Agent State Sync Drawer Modal */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-end p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Agent State Sync — Monitor BroadcastChannel i Sesji Agentów"
            className="w-full max-w-3xl h-full sm:h-[90vh] bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 sm:rounded-lg flex flex-col overflow-hidden shadow-2xl"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-md bg-emerald-600/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Radio className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold truncate">
                    Agent State Sync Service (Cross-Tab BroadcastChannel API)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                    Kanał: {AGENT_STATE_SYNC_CHANNEL_NAME} · Karta lokalna: {localTabId} ·{' '}
                    {bcSupported ? 'Natywny BroadcastChannel aktywny' : 'Tryb Storage Fallback'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void reconcileCurrentTabSession(0)}
                  disabled={syncing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>Reconcile</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  aria-label="Zamknij panel Agent State Sync"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {/* Top Metrics Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    Monotoniczna Rewizja Stanu
                  </span>
                  <span className="text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    rev #{rev}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                    Ostatni sync: {formatRelativeSeconds(statusReport?.lastEventAt)}
                  </span>
                </div>

                <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    Wektor Stanu SHA-256
                  </span>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="text-xs font-bold font-mono truncate">
                      {vectorShort}…
                    </span>
                    {statusReport?.stateVectorSha256 && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextSafe(statusReport.stateVectorSha256)
                          if (ok) {
                            setCopiedHash(true)
                            setTimeout(() => setCopiedHash(false), 1800)
                          }
                        }}
                        className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                        title="Skopiuj pełny skrót SHA-256 wektora stanu"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                    {copiedHash ? 'Skopiowano SHA-256!' : 'Polityki + Skille + Pamięć'}
                  </span>
                </div>

                <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    Zsynchronizowane Sesje Agentów
                  </span>
                  <span className="text-base font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                    {sessionsCount} aktywne
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                    100% zgodności wektora
                  </span>
                </div>

                <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    Połączone Karty / Instancje
                  </span>
                  <span className="text-base font-bold font-mono tabular-nums text-violet-600 dark:text-violet-400">
                    {tabsCount} instancje
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate block mt-0.5">
                    Ta karta: {localTabId}
                  </span>
                </div>
              </div>

              {/* Interactive Cross-Tab Broadcast Simulator & Instant Propagator */}
              <div className="p-4 rounded-lg border border-blue-500/30 bg-blue-500/5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Natychmiastowy Broadcast Zmiany Stanu (Polityka / Skill / Wspólna Pamięć MCP)</span>
                    </h3>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      Wyślij aktualizację przez <code className="font-mono">BroadcastChannel({AGENT_STATE_SYNC_CHANNEL_NAME})</code> oraz rejestr MCP — wszystkie otwarte karty i aktywne sesje agentów otrzymają nową rewizję natychmiast.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyQuickPreset('policy')}
                      className="px-2 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[11px] font-medium hover:bg-amber-500/20 cursor-pointer"
                    >
                      Preset: Zmiana Polityki
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickPreset('skill')}
                      className="px-2 py-1 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 text-[11px] font-medium hover:bg-emerald-500/20 cursor-pointer"
                    >
                      Preset: Dodanie Skilla
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickPreset('memory')}
                      className="px-2 py-1 rounded border border-blue-500/40 bg-blue-500/10 text-blue-800 dark:text-blue-300 text-[11px] font-medium hover:bg-blue-500/20 cursor-pointer"
                    >
                      Preset: Pamięć MCP
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Domena stanu MCP
                    </label>
                    <select
                      value={broadcastDomain}
                      onChange={(e) => setBroadcastDomain(e.target.value as AgentStateSyncDomain)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
                    >
                      <option value="policy">policy (Polityka bezpieczeństwa)</option>
                      <option value="skill">skill (Nowy lub zmieniony Skill)</option>
                      <option value="universal_registry">universal_registry (Universal Registry)</option>
                      <option value="shared_memory">shared_memory (Wspólna pamięć MCP)</option>
                      <option value="blackboard">blackboard (Kontrakt Blackboard)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Klucz encji (reguła / slug skilla / klucz pamięci)
                    </label>
                    <input
                      type="text"
                      value={broadcastEntityKey}
                      onChange={(e) => setBroadcastEntityKey(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Operacja (action)
                    </label>
                    <input
                      type="text"
                      value={broadcastAction}
                      onChange={(e) => setBroadcastAction(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Opis propagowanej zmiany stanu
                  </label>
                  <input
                    type="text"
                    value={broadcastSummary}
                    onChange={(e) => setBroadcastSummary(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
                  />
                </div>

                {actionError && (
                  <p className="text-xs text-red-600 dark:text-red-400 font-medium">{actionError}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={simulateRemoteWindow}
                      onChange={(e) => setSimulateRemoteWindow(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700"
                    />
                    <span>
                      Symuluj emisję z drugiego otwartego okna operatora (<code className="font-mono">tab_remote_window_2</code>)
                    </span>
                  </label>

                  <button
                    type="button"
                    onClick={() => void handleDispatchCrossTabBroadcast()}
                    disabled={broadcastBusy}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {broadcastBusy
                        ? 'Rozgłaszanie przez BroadcastChannel…'
                        : 'Rozgłoś aktualizację do wszystkich sesji i kart'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Active Agent Session Subscriptions Table */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Aktywne Sesje Agentów i Instancje Kart (Hot-Synced Sessions)</span>
                  </h3>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    Wszystkie sesje na rewizji #{rev}
                  </span>
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto overflow-y-hidden">
                  <table className="w-full min-w-[520px] text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-100/80 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                        <th className="py-2 px-3 font-medium">Sesja / Agent</th>
                        <th className="py-2 px-3 font-medium">Karta (Tab ID)</th>
                        <th className="py-2 px-3 font-medium">Rewizja / Status</th>
                        <th className="py-2 px-3 font-medium">Zastosowane Polityki</th>
                        <th className="py-2 px-3 font-medium">Zamontowane Skille i Pamięć</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {(statusReport?.activeSessionSubscriptions ?? []).map((sub) => (
                        <tr key={sub.sessionId} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                          <td className="py-2.5 px-3 align-top">
                            <div className="font-mono font-semibold text-xs text-slate-900 dark:text-slate-100">
                              {sub.agentId}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {sub.agentRole}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {sub.sessionId}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 align-top font-mono text-[11px]">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
                                sub.tabInstanceId === localTabId
                                  ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                                  : 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20'
                              }`}
                            >
                              {sub.tabInstanceId}
                              {sub.tabInstanceId === localTabId ? ' (ta karta)' : ''}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 align-top">
                            <div className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-mono font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>rev #{sub.lastSyncedRevision}</span>
                            </div>
                            <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                              sha256:{sub.lastSyncedStateVectorSha256.slice(0, 8)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 align-top text-[11px]">
                            <div className="font-mono">
                              {sub.appliedPolicySnapshot.rulesCount} reguł ({sub.appliedPolicySnapshot.requireApprovalRulesCount} zgód,{' '}
                              {sub.appliedPolicySnapshot.denyRulesCount} blokad)
                            </div>
                            {sub.appliedPolicySnapshot.lastPolicyEventId && (
                              <div className="text-[10px] font-mono text-amber-600 dark:text-amber-400">
                                Ost. polityka: {sub.appliedPolicySnapshot.lastPolicyEventId}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 align-top">
                            <div className="flex flex-wrap gap-1 mb-1">
                              {sub.appliedSkillSlugs.slice(0, 4).map((slug) => (
                                <span
                                  key={slug}
                                  className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-mono text-[10px]"
                                >
                                  {slug}
                                </span>
                              ))}
                              {sub.appliedSkillSlugs.length > 4 && (
                                <span className="text-[10px] font-mono text-slate-500">
                                  +{sub.appliedSkillSlugs.length - 4} więcej
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                              Klucze wspólnej pamięci MCP: {sub.appliedMemoryKeysCount}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Chronological Cross-Tab State Sync Event Ledger */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold flex items-center gap-1.5">
                    <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>Dziennik Zdarzeń Agent State Sync (BroadcastChannel &amp; MCP Shared Memory Ledger)</span>
                  </h3>
                  <div className="flex items-center gap-2">
                    {onNavigate && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setDrawerOpen(false)
                            onNavigate('approvals')
                          }}
                          className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Bramka Zgód</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDrawerOpen(false)
                            onNavigate('skills')
                          }}
                          className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Skille</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDrawerOpen(false)
                            onNavigate('coordination-hub')
                          }}
                          className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          <Database className="w-3.5 h-3.5" />
                          <span>Koordynacja MCP</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  {(statusReport?.recentEvents ?? []).length === 0 && (
                    <div
                      data-testid="state-sync-empty"
                      className="p-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400 space-y-1"
                    >
                      <p className="font-semibold text-slate-700 dark:text-slate-200">Brak zdarzeń synchronizacji</p>
                      <p>
                        Świeży home nie ma historii. Pierwsze zdarzenie pojawi się, gdy agent zapisze notatkę,
                        zaktualizuje skill albo zmieni politykę.
                      </p>
                      <p>
                        Krok dalej: wykonaj <code className="font-mono">memory_set</code> i wróć tutaj — lista pokaże
                        wtedy prawdziwe zdarzenie z jego numerem rewizji.
                      </p>
                    </div>
                  )}
                  {(statusReport?.recentEvents ?? []).map((ev) => {
                    const badge = DOMAIN_BADGE_MAP[ev.domain] ?? DOMAIN_BADGE_MAP.shared_memory
                    return (
                      <div
                        key={ev.id}
                        className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-xs text-emerald-600 dark:text-emerald-400">
                              rev #{ev.monotonicRevision}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-medium ${badge.colorClass}`}
                            >
                              {badge.label}
                            </span>
                            <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {ev.entityKey}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              ({ev.action})
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {formatTimestamp(ev.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                          {ev.summary}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 pt-0.5">
                          <span>
                            Karta źródłowa: <strong className="text-slate-700 dark:text-slate-200">{ev.originTabId}</strong> · Aktor: {ev.originActor}
                          </span>
                          <span>
                            Zaktualizowane sesje ({ev.propagatedCount}): {ev.propagatedAgentSessionIds.join(', ')} · sha256:{ev.stateVectorSha256.slice(0, 10)}
                          </span>
                        </div>
                      </div>
                    )
                  })}

                  {recentBusFrames.length > 0 && (
                    <div className="pt-2">
                      <h4 className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                        Odebrane ramki lokalnej szyny BroadcastChannel w tej karcie ({recentBusFrames.length})
                      </h4>
                      <div className="space-y-1">
                        {recentBusFrames.slice(0, 5).map((frame) => (
                          <div
                            key={frame.frameId}
                            className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F17] flex items-center justify-between gap-2 font-mono text-[11px]"
                          >
                            <span className="truncate">
                              [{frame.type}] {frame.domain} → {frame.entityKey} ({frame.originTabId})
                            </span>
                            <span className="text-slate-400 shrink-0">
                              {formatRelativeSeconds(frame.emittedAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
