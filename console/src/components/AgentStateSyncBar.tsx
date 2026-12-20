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
import { useCallback, useEffect, useRef, useState } from 'react'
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
import { plural, t, type CatalogKey } from '../lib/i18n'
import { useModalFocus } from '../lib/modal-focus'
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
  { labelKey: CatalogKey; colorClass: string }
> = {
  policy: {
    labelKey: 'sync.domain.policy',
    colorClass: 'bg-warn/15 text-warn border-warn/30',
  },
  skill: {
    labelKey: 'sync.domain.skill',
    colorClass: 'bg-ok/15 text-ok border-ok/30',
  },
  universal_registry: {
    labelKey: 'sync.domain.universal_registry',
    colorClass: 'bg-accent/15 text-accent border-accent/30',
  },
  shared_memory: {
    labelKey: 'sync.domain.shared_memory',
    colorClass: 'bg-accent/15 text-accent border-accent/30',
  },
  blackboard: {
    labelKey: 'sync.domain.blackboard',
    colorClass: 'bg-accent/15 text-accent border-accent/30',
  },
  agent_session: {
    labelKey: 'sync.domain.agent_session',
    colorClass: 'bg-raised/15 text-ink border-line/30',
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
  const dialogRef = useRef<HTMLDivElement>(null)
  useModalFocus(drawerOpen, () => setDrawerOpen(false), dialogRef)
  const [syncing, setSyncing] = useState(false)
  const [copiedHash, setCopiedHash] = useState(false)

  // Quick broadcast form inside the inspector
  const [broadcastDomain, setBroadcastDomain] = useState<AgentStateSyncDomain>('policy')
  const [broadcastEntityKey, setBroadcastEntityKey] = useState('rule-sandbox-strict-guard')
  const [broadcastAction, setBroadcastAction] = useState('policy_rule_updated')
  const [broadcastSummary, setBroadcastSummary] = useState(() => t('sync.summary.policy'))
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
            agentRole: t('sync.activeTabRole'),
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
      setActionError(err instanceof Error ? err.message : t('sync.broadcastFailed'))
    } finally {
      setBroadcastBusy(false)
    }
  }

  function applyQuickPreset(preset: 'policy' | 'skill' | 'memory') {
    if (preset === 'policy') {
      setBroadcastDomain('policy')
      setBroadcastAction('policy_rule_updated')
      setBroadcastEntityKey('rule-workspace-write-guard')
      setBroadcastSummary(t('sync.summary.policy'))
    } else if (preset === 'skill') {
      setBroadcastDomain('skill')
      setBroadcastAction('skill_added_and_mounted')
      setBroadcastEntityKey('zero-trust-contract-auditor')
      setBroadcastSummary(t('sync.summary.skill'))
    } else {
      setBroadcastDomain('shared_memory')
      setBroadcastAction('shared_memory_upserted')
      setBroadcastEntityKey('shared/policies/live-session-invariants')
      setBroadcastSummary(t('sync.summary.memory'))
    }
  }

  const rev = statusReport?.monotonicRevision ?? 3
  const vectorShort = statusReport?.stateVectorSha256
    ? statusReport.stateVectorSha256.slice(0, 10)
    : t('sync.syncing')
  const sessionsCount = statusReport?.activeAgentSessionsCount ?? 3
  const tabsCount = Math.max(peerTabs.length, statusReport?.activeTabInstancesCount ?? 1)

  return (
    <>
      {/* Compact Header Status Trigger (drawer state lives here, the banner does not) */}
      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-ok/30 bg-ok/10 hover:bg-ok/15 text-xs transition-colors cursor-pointer"
        title={t('sync.title')}
      >
        <Radio className="w-3.5 h-3.5 text-ok animate-pulse shrink-0" />
        {/* Up to 1536px the trigger stays one compact chip (icon + rev #), so
            the route title and the contextual action keep their room in every
            language; the drawer shows the sessions and tabs on click. */}
        <span className="font-medium text-ok hidden 2xl:inline">
          {t('sync.stateSync')}
        </span>
        <span className="hidden sm:inline font-mono text-xs px-1.5 py-0.5 rounded bg-ok/20 text-ink">
          rev #{rev}
        </span>
        <span className="hidden 2xl:inline font-mono text-xs text-ink">
          {t('sync.sessionsTabs', { sessions: sessionsCount, tabs: tabsCount })}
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
            className="flex flex-col gap-1.5 border-b-2 border-ok/50 bg-ok/30 px-4 py-2.5 text-body sm:px-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-1.5 text-ph">
                <Radio className="h-3.5 w-3.5 shrink-0 text-ok" aria-hidden="true" />
                <span className="truncate font-mono text-micro uppercase tracking-wide">
                  {t('r130.broadcastSync', { rev: lastLiveAlert.monotonicRevision ?? rev })}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="cursor-pointer text-micro text-ok hover:underline"
                >
                  {t('sync.details')}
                </button>
                <button
                  type="button"
                  onClick={() => setLastLiveAlert(null)}
                  className="cursor-pointer p-0.5 text-ph-dim hover:text-ph"
                  aria-label={t('sync.closeBanner')}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <p className="text-ph-dim">{lastLiveAlert.summary}</p>
            <p className="font-mono text-micro text-ph-dim">
              {t('sync.channelOrigin', { channel: lastLiveAlert.channelName, origin: lastLiveAlert.originTabId })}
            </p>
          </div>,
          bannerSlot,
        )}

      {/* Expandable Agent State Sync Drawer Modal */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 bg-bg/60 flex items-center justify-end p-0 sm:p-4">
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={t('sync.dialogLabel')}
            className="w-full max-w-3xl h-full sm:h-[90vh] bg-surface border border-line sm:rounded-lg flex flex-col overflow-hidden shadow-2xl"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-md bg-ok/15 border border-ok/30 text-ink flex items-center justify-center shrink-0">
                  <Radio className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold truncate">
                    Agent State Sync Service (Cross-Tab BroadcastChannel API)
                  </h2>
                  <p className="text-xs text-muted-ink font-mono truncate">
                    {t('sync.channelOrigin', { channel: AGENT_STATE_SYNC_CHANNEL_NAME, origin: localTabId })} ·{' '}
                    {bcSupported ? t('sync.nativeChannel') : t('sync.storageFallback')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void reconcileCurrentTabSession(0)}
                  disabled={syncing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-line text-xs font-medium hover:bg-raised cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{t('sync.reconcile')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="p-1.5 rounded border border-line text-muted-ink hover:text-ink cursor-pointer"
                  aria-label={t('sync.closeDrawer')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {/* Top Metrics Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-md border border-line bg-raised/70">
                  <span className="text-xs text-muted-ink block">
                    {t('sync.revision')}
                  </span>
                  <span className="text-base font-bold font-mono tabular-nums text-ok">
                    rev #{rev}
                  </span>
                  <span className="text-xs text-muted-ink block mt-0.5">
                    {t('sync.lastSync', { value: formatRelativeSeconds(statusReport?.lastEventAt) })}
                  </span>
                </div>

                <div className="p-3 rounded-md border border-line bg-raised/70">
                  <span className="text-xs text-muted-ink block">
                    {t('sync.vector')}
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
                        className="p-1 rounded hover:bg-raised cursor-pointer"
                        title={t('sync.copyVector')}
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <span className="text-xs text-muted-ink block mt-0.5">
                    {copiedHash ? t('sync.copied') : t('sync.vectorParts')}
                  </span>
                </div>

                <div className="p-3 rounded-md border border-line bg-raised/70">
                  <span className="text-xs text-muted-ink block">
                    {t('sync.sessions')}
                  </span>
                  <span className="text-base font-bold font-mono tabular-nums text-accent">
                    {plural('sync.active', sessionsCount)}
                  </span>
                  <span className="text-xs text-muted-ink block mt-0.5">
                    {t('sync.vectorMatch')}
                  </span>
                </div>

                <div className="p-3 rounded-md border border-line bg-raised/70">
                  <span className="text-xs text-muted-ink block">
                    {t('sync.tabs')}
                  </span>
                  <span className="text-base font-bold font-mono tabular-nums text-accent">
                    {plural('sync.tab', tabsCount)}
                  </span>
                  <span className="text-xs text-muted-ink font-mono truncate block mt-0.5">
                    {t('sync.thisTab', { tab: localTabId })}
                  </span>
                </div>
              </div>

              {/* Interactive Cross-Tab Broadcast Simulator & Instant Propagator */}
              <div className="p-4 rounded-lg border border-accent/30 bg-accent/5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-ink flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5 text-accent" />
                      <span>{t('sync.broadcastHeading')}</span>
                    </h3>
                    <p className="text-xs text-ink mt-0.5">
                      {t('sync.broadcastHelp', { channel: AGENT_STATE_SYNC_CHANNEL_NAME })}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyQuickPreset('policy')}
                      className="px-2 py-1 rounded border border-warn/40 bg-warn/10 text-ink text-xs font-medium hover:bg-warn/20 cursor-pointer"
                    >
                      {t('sync.presetPolicy')}
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickPreset('skill')}
                      className="px-2 py-1 rounded border border-ok/40 bg-ok/10 text-ink text-xs font-medium hover:bg-ok/20 cursor-pointer"
                    >
                      {t('sync.presetSkill')}
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickPreset('memory')}
                      className="px-2 py-1 rounded border border-accent/40 bg-accent/10 text-ink text-xs font-medium hover:bg-accent/20 cursor-pointer"
                    >
                      {t('sync.presetMemory')}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-ink mb-1">
                      {t('sync.domainLabel')}
                    </label>
                    <select
                      value={broadcastDomain}
                      onChange={(e) => setBroadcastDomain(e.target.value as AgentStateSyncDomain)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface text-xs"
                    >
                      <option value="policy">{t('sync.domainPolicy')}</option>
                      <option value="skill">{t('sync.domainSkill')}</option>
                      <option value="universal_registry">{t('sync.domainRegistry')}</option>
                      <option value="shared_memory">{t('sync.domainMemory')}</option>
                      <option value="blackboard">{t('sync.domainBlackboard')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink mb-1">
                      {t('sync.entityKeyLabel')}
                    </label>
                    <input
                      type="text"
                      value={broadcastEntityKey}
                      onChange={(e) => setBroadcastEntityKey(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink mb-1">
                      {t('sync.actionLabel')}
                    </label>
                    <input
                      type="text"
                      value={broadcastAction}
                      onChange={(e) => setBroadcastAction(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-line bg-surface text-xs font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    {t('sync.summaryLabel')}
                  </label>
                  <input
                    type="text"
                    value={broadcastSummary}
                    onChange={(e) => setBroadcastSummary(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-line bg-surface text-xs"
                  />
                </div>

                {actionError && (
                  <p className="text-xs text-danger font-medium">{actionError}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={simulateRemoteWindow}
                      onChange={(e) => setSimulateRemoteWindow(e.target.checked)}
                      className="rounded border-line"
                    />
                    <span>
                      {t('sync.simulateRemote')}
                    </span>
                  </label>

                  <button
                    type="button"
                    onClick={() => void handleDispatchCrossTabBroadcast()}
                    disabled={broadcastBusy}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-accent hover:bg-accent text-on-accent text-xs font-medium cursor-pointer disabled:grayscale disabled:cursor-not-allowed"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {broadcastBusy ? t('sync.broadcasting') : t('sync.broadcastSubmit')}
                    </span>
                  </button>
                </div>
              </div>

              {/* Active Agent Session Subscriptions Table */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-ok" />
                    <span>{t('sync.sessionsHeading')}</span>
                  </h3>
                  <span className="text-xs text-muted-ink font-mono">
                    {t('sync.allAtRevision', { revision: rev })}
                  </span>
                </div>

                <div className="border border-line rounded-lg overflow-x-auto overflow-y-hidden">
                  <table className="w-full min-w-[520px] text-left border-collapse">
                    <thead>
                      <tr className="bg-raised/80 border-b border-line text-xs text-muted-ink">
                        <th className="py-2 px-3 font-medium">{t('sync.colSession')}</th>
                        <th className="py-2 px-3 font-medium">{t('sync.colTab')}</th>
                        <th className="py-2 px-3 font-medium">{t('sync.colRevision')}</th>
                        <th className="py-2 px-3 font-medium">{t('sync.colPolicies')}</th>
                        <th className="py-2 px-3 font-medium">{t('sync.colSkills')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {(statusReport?.activeSessionSubscriptions ?? []).map((sub) => (
                        <tr key={sub.sessionId} className="hover:bg-raised/70">
                          <td className="py-2.5 px-3 align-top">
                            <div className="font-mono font-semibold text-xs text-ink">
                              {sub.agentId}
                            </div>
                            <div className="text-xs text-muted-ink">
                              {sub.agentRole}
                            </div>
                            <div className="text-micro font-mono text-muted-ink">
                              {sub.sessionId}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 align-top font-mono text-xs">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
                                sub.tabInstanceId === localTabId
                                  ? 'bg-accent/15 text-accent border-accent/30'
                                  : 'bg-raised/10 text-ink border-line/20'
                              }`}
                            >
                              {sub.tabInstanceId}
                              {sub.tabInstanceId === localTabId ? t('sync.thisTabBadge') : ''}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 align-top">
                            <div className="inline-flex items-center gap-1 text-ok font-mono font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>rev #{sub.lastSyncedRevision}</span>
                            </div>
                            <div className="text-micro font-mono text-muted-ink mt-0.5">
                              sha256:{sub.lastSyncedStateVectorSha256.slice(0, 8)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 align-top text-xs">
                            <div className="font-mono">
                              {t('sync.rules', {
                                rules: sub.appliedPolicySnapshot.rulesCount,
                                approvals: sub.appliedPolicySnapshot.requireApprovalRulesCount,
                                denies: sub.appliedPolicySnapshot.denyRulesCount,
                              })}
                            </div>
                            {sub.appliedPolicySnapshot.lastPolicyEventId && (
                              <div className="text-micro font-mono text-warn">
                                {t('sync.lastPolicy', { id: sub.appliedPolicySnapshot.lastPolicyEventId })}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 align-top">
                            <div className="flex flex-wrap gap-1 mb-1">
                              {sub.appliedSkillSlugs.slice(0, 4).map((slug) => (
                                <span
                                  key={slug}
                                  className="px-1.5 py-0.5 rounded bg-ok/10 border border-ok/25 text-ink font-mono text-micro"
                                >
                                  {slug}
                                </span>
                              ))}
                              {sub.appliedSkillSlugs.length > 4 && (
                                <span className="text-micro font-mono text-muted-ink">
                                  {t('sync.moreSkills', { count: sub.appliedSkillSlugs.length - 4 })}
                                </span>
                              )}
                            </div>
                            <div className="text-micro font-mono text-muted-ink">
                              {t('sync.memoryKeys', { count: sub.appliedMemoryKeysCount })}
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
                    <Activity className="w-4 h-4 text-accent" />
                    <span>{t('sync.ledgerHeading')}</span>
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
                          className="inline-flex items-center gap-1 text-xs text-warn hover:underline cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{t('sync.goApprovals')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDrawerOpen(false)
                            onNavigate('skills')
                          }}
                          className="inline-flex items-center gap-1 text-xs text-ok hover:underline cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{t('sync.goSkills')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDrawerOpen(false)
                            onNavigate('coordination-hub')
                          }}
                          className="inline-flex items-center gap-1 text-xs text-accent hover:underline cursor-pointer"
                        >
                          <Database className="w-3.5 h-3.5" />
                          <span>{t('sync.goCoordination')}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  {(statusReport?.recentEvents ?? []).length === 0 && (
                    <div
                      data-testid="state-sync-empty"
                      className="p-3 rounded-lg border border-dashed border-line text-xs text-ink space-y-1"
                    >
                      <p className="font-semibold text-ink">{t('sync.emptyTitle')}</p>
                      <p>{t('sync.emptyHelp1')}</p>
                      <p>{t('sync.emptyHelp2')}</p>
                    </div>
                  )}
                  {(statusReport?.recentEvents ?? []).map((ev) => {
                    const badge = DOMAIN_BADGE_MAP[ev.domain] ?? DOMAIN_BADGE_MAP.shared_memory
                    return (
                      <div
                        key={ev.id}
                        className="p-3 rounded-lg border border-line bg-raised/50 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-xs text-ok">
                              rev #{ev.monotonicRevision}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border text-xs font-medium ${badge.colorClass}`}
                            >
                              {t(badge.labelKey)}
                            </span>
                            <span className="font-mono text-xs font-semibold text-ink">
                              {ev.entityKey}
                            </span>
                            <span className="font-mono text-xs text-muted-ink">
                              ({ev.action})
                            </span>
                          </div>
                          <span className="text-xs font-mono text-muted-ink">
                            {formatTimestamp(ev.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-ink leading-relaxed">
                          {ev.summary}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-ink pt-0.5">
                          <span>
                            {t('sync.frameOrigin', { tab: ev.originTabId, actor: ev.originActor })}
                          </span>
                          <span>
                            {t('sync.updatedSessions', {
                              count: ev.propagatedCount,
                              sessions: ev.propagatedAgentSessionIds.join(', '),
                              hash: ev.stateVectorSha256.slice(0, 10),
                            })}
                          </span>
                        </div>
                      </div>
                    )
                  })}

                  {recentBusFrames.length > 0 && (
                    <div className="pt-2">
                      <h4 className="text-xs font-semibold text-muted-ink mb-1.5">
                        {t('sync.receivedFrames', { count: recentBusFrames.length })}
                      </h4>
                      <div className="space-y-1">
                        {recentBusFrames.slice(0, 5).map((frame) => (
                          <div
                            key={frame.frameId}
                            className="px-2.5 py-1.5 rounded border border-line bg-surface flex items-center justify-between gap-2 font-mono text-xs"
                          >
                            <span className="truncate">
                              [{frame.type}] {frame.domain} → {frame.entityKey} ({frame.originTabId})
                            </span>
                            <span className="text-muted-ink shrink-0">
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
