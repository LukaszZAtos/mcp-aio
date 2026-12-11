import React, { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  HardDrive,
  PauseCircle,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react'
import { apiRequest as apiFetch } from '../lib/api'
import type {
  NavSection,
  ResourceGovernorNotification,
  ResourceNotificationPollReport,
} from '../types'

interface ResourceNotificationToastsProps {
  refreshTick: number
  onNavigate?: (section: NavSection) => void
}

export const ResourceNotificationToasts: React.FC<ResourceNotificationToastsProps> = ({
  refreshTick,
  onNavigate,
}) => {
  const [report, setReport] = useState<ResourceNotificationPollReport | null>(null)
  const [pausingIds, setPausingIds] = useState<Record<string, boolean>>({})
  const [dismissingIds, setDismissingIds] = useState<Record<string, boolean>>({})
  const [recentPauseFeedback, setRecentPauseFeedback] = useState<{
    id: string
    message: string
  } | null>(null)
  // The alert cards are tall, so they start collapsed and never cover the console
  // until the operator opens them.
  const [minimized, setMinimized] = useState(true)
  const [showConfigPopover, setShowConfigPopover] = useState(false)
  const [simulating, setSimulating] = useState(false)

  const pollNotifications = useCallback(async () => {
    try {
      const data = await apiFetch<ResourceNotificationPollReport>('/api/resource-notifications/poll')
      setReport(data)
    } catch {
      // Non-intrusive background polling
    }
  }, [])

  useEffect(() => {
    void pollNotifications()
  }, [pollNotifications, refreshTick])

  useEffect(() => {
    const intervalMs = report?.config.pollingIntervalMs ?? 6000
    const timer = window.setInterval(() => {
      void pollNotifications()
    }, Math.max(3000, intervalMs))
    return () => window.clearInterval(timer)
  }, [pollNotifications, report?.config.pollingIntervalMs])

  const handlePauseTask = async (notif: ResourceGovernorNotification) => {
    setPausingIds((prev) => ({ ...prev, [notif.id]: true }))
    try {
      const res = await apiFetch<{
        paused: boolean
        notification: ResourceGovernorNotification
        confirmationMessage: string
        report: ResourceNotificationPollReport
      }>(`/api/resource-notifications/${encodeURIComponent(notif.id)}/pause-task`, {
        method: 'POST',
      })
      setReport(res.report)
      setRecentPauseFeedback({
        id: notif.id,
        message: res.confirmationMessage,
      })
      window.setTimeout(() => {
        setRecentPauseFeedback((curr) => (curr?.id === notif.id ? null : curr))
      }, 6500)
    } catch (err) {
      setRecentPauseFeedback({
        id: notif.id,
        message: err instanceof Error ? err.message : 'Nie udało się wstrzymać zadania.',
      })
    } finally {
      setPausingIds((prev) => ({ ...prev, [notif.id]: false }))
    }
  }

  const handleDismiss = async (notifId: string) => {
    setDismissingIds((prev) => ({ ...prev, [notifId]: true }))
    try {
      const res = await apiFetch<{
        dismissed: boolean
        report: ResourceNotificationPollReport
      }>(`/api/resource-notifications/${encodeURIComponent(notifId)}/dismiss`, {
        method: 'POST',
      })
      setReport(res.report)
    } catch {
      // ignore
    } finally {
      setDismissingIds((prev) => ({ ...prev, [notifId]: false }))
    }
  }

  const handleUpdateThreshold = async (thresholdPct: number) => {
    try {
      const res = await apiFetch<{
        report: ResourceNotificationPollReport
      }>('/api/resource-notifications/config', {
        method: 'PATCH',
        body: JSON.stringify({ thresholdPct }),
      })
      setReport(res.report)
    } catch {
      // ignore
    }
  }

  const handleSimulate80PctSpike = async () => {
    setSimulating(true)
    try {
      const res = await apiFetch<{
        report: ResourceNotificationPollReport
      }>('/api/resource-notifications/simulate', {
        method: 'POST',
        body: JSON.stringify({
          agentId: 'agent-dojo-deep-fuzzer',
          agentName: 'Dojo Deep Security Fuzzer',
          role: 'Autonomiczny Tester Regresji i Fuzzingu MCP',
          taskTitle: 'Wielokrokowy test penetracyjny piaskownicy i walidacji schematów JSON-RPC',
          taskKind: 'dojo_run',
          projectId: 'proj_mcp_core_v2',
          projectName: 'Rozwój Rdzenia MCP & Autonomiczne Dojo',
          resourceType: 'token_budget',
          tokensUsed: 54_400,
          maxTokenBudget: 64_000,
          memoryBytesUsed: 430_080,
          maxMemoryBytes: 512_000,
        }),
      })
      setReport(res.report)
      setMinimized(false)
    } catch {
      // ignore
    } finally {
      setSimulating(false)
    }
  }

  if (!report) return null

  const thresholdPct = report.config.thresholdPct || 80
  const activeToasts = report.notifications.filter(
    (n) => n.status === 'active' && n.utilizationPct >= thresholdPct,
  )
  const pausedNotifications = report.notifications.filter((n) => n.status === 'paused')

  if (activeToasts.length === 0 && !recentPauseFeedback && !showConfigPopover) {
    return (
      <div className="fixed bottom-4 right-4 z-40">
        <button
          type="button"
          onClick={() => setShowConfigPopover(true)}
          className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/95 px-3 py-2 text-xs text-zinc-400 shadow-xl backdrop-blur transition-colors hover:border-zinc-700 hover:text-zinc-200"
          title="Resource Notification Service — monitoruje budżet tokenów i pamięci (próg 80%)"
        >
          <Bell className="h-3.5 w-3.5 text-emerald-400" />
          <span>Resource Governor · Próg {thresholdPct}%</span>
          {pausedNotifications.length > 0 && (
            <span className="font-mono text-[11px] text-amber-300 tabular-nums">
              · {pausedNotifications.length} wstrzym.
            </span>
          )}
        </button>
      </div>
    )
  }

  return (
    <aside
      aria-label="Powiadomienia systemowe Zarządcy Zasobów (Resource Notification Service)"
      className="fixed bottom-4 right-4 z-50 flex max-h-[calc(100vh-6rem)] w-full max-w-md flex-col gap-2.5 overflow-y-auto px-3 sm:px-0"
    >
      {/* Top control bar for Resource Notification Service */}
      <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/95 px-3.5 py-2 shadow-xl backdrop-blur">
        <div className="flex items-center gap-2 text-xs">
          <Bell
            className={`h-3.5 w-3.5 ${
              activeToasts.some((t) => t.severity === 'critical')
                ? 'text-rose-400'
                : activeToasts.length > 0
                  ? 'text-amber-400'
                  : 'text-emerald-400'
            }`}
          />
          <span className="font-semibold text-zinc-100">
            Resource Notification Service
          </span>
          <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
            · próg {thresholdPct}% · {activeToasts.length} aktywne
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowConfigPopover((prev) => !prev)}
            className="rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-200"
            title="Ustawienia progu powiadomień (80%) i test symulacji"
          >
            <Sliders className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMinimized((prev) => !prev)}
            className="rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-200"
            title={minimized ? 'Rozwiń powiadomienia toast' : 'Zwiń powiadomienia toast'}
          >
            {minimized ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Config & Simulation Drawer */}
      {showConfigPopover && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-950/95 p-3.5 text-xs text-zinc-300 shadow-2xl backdrop-blur">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-zinc-100">
              Konfiguracja Pollingu Global Resource Governor
            </span>
            <button
              type="button"
              onClick={() => setShowConfigPopover(false)}
              className="rounded p-0.5 text-zinc-500 hover:text-zinc-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mb-2.5 text-[11px] leading-relaxed text-zinc-400">
            Serwis odpytuje Globalny Zarządcę Zasobów co{' '}
            <span className="font-mono text-zinc-200 tabular-nums">
              {Math.round(report.config.pollingIntervalMs / 1000)}s
            </span>{' '}
            i generuje powiadomienie toast, gdy agent osiągnie próg budżetu tokenów lub pamięci.
          </p>
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-400">Próg alertu budżetu:</span>
            <div className="flex items-center gap-1">
              {[75, 80, 85, 90].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => void handleUpdateThreshold(pct)}
                  className={`rounded px-2 py-1 font-mono text-[11px] tabular-nums transition-colors ${
                    thresholdPct === pct
                      ? 'bg-amber-500/20 font-semibold text-amber-300 ring-1 ring-amber-500/40'
                      : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5">
            <button
              type="button"
              disabled={simulating}
              onClick={() => void handleSimulate80PctSpike()}
              className="flex items-center gap-1.5 rounded bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 ring-1 ring-amber-500/30 transition-colors hover:bg-zinc-800 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{simulating ? 'Generowanie...' : 'Symuluj skok ≥85% budżetu'}</span>
            </button>
            {onNavigate && (
              <button
                type="button"
                onClick={() => {
                  setShowConfigPopover(false)
                  onNavigate('orchestrator')
                }}
                className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
              >
                Otwórz Zarządcę Zasobów →
              </button>
            )}
          </div>
        </div>
      )}

      {/* Confirmation banner when a task was just paused directly from the toast */}
      {recentPauseFeedback && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-emerald-500/40 bg-zinc-950/95 p-3 text-xs text-emerald-200 shadow-2xl backdrop-blur"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-emerald-300">
              Zadanie wstrzymane w Globalnym Zarządcy Zasobów
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-300">
              {recentPauseFeedback.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRecentPauseFeedback(null)}
            className="rounded p-0.5 text-zinc-400 hover:text-zinc-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Active System-Level Toast Cards */}
      {!minimized &&
        activeToasts.slice(0, 3).map((notif) => {
          const isCritical = notif.severity === 'critical'
          const isPausing = Boolean(pausingIds[notif.id])
          const isDismissing = Boolean(dismissingIds[notif.id])

          return (
            <div
              key={notif.id}
              role="alert"
              className={`rounded-lg border bg-zinc-950/95 p-3.5 shadow-2xl backdrop-blur transition-all ${
                isCritical
                  ? 'border-rose-500/50 ring-1 ring-rose-500/20'
                  : 'border-amber-500/40 ring-1 ring-amber-500/15'
              }`}
            >
              {/* Toast Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle
                    className={`h-4 w-4 shrink-0 ${
                      isCritical ? 'text-rose-400' : 'text-amber-400'
                    }`}
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-zinc-100">
                      <span>{notif.agentName}</span>
                      <span className="font-mono text-[11px] font-normal text-zinc-400 tabular-nums">
                        · {notif.utilizationPct}% budżetu (próg {notif.thresholdPct}%)
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {notif.projectName} ·{' '}
                      {notif.resourceType === 'memory_budget'
                        ? 'Budżet pamięci RAM/Context'
                        : notif.resourceType === 'token_budget'
                          ? 'Budżet tokenów wnioskowania'
                          : 'Budżet tokenów i pamięci'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isDismissing}
                  onClick={() => void handleDismiss(notif.id)}
                  className="rounded p-1 text-zinc-500 transition-colors hover:bg-zinc-900 hover:text-zinc-300"
                  title="Ukryj powiadomienie"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Message */}
              <p className="mt-2 text-xs leading-relaxed text-zinc-200">
                {notif.message}
              </p>

              {/* Token & Memory Utilization Progress Bars */}
              <div className="mt-2.5 grid grid-cols-2 gap-2.5 rounded border border-zinc-800/90 bg-zinc-900/60 p-2 text-[11px]">
                <div>
                  <div className="flex items-center justify-between text-zinc-400">
                    <span className="flex items-center gap-1">
                      <Cpu className="h-3 w-3 text-amber-400" />
                      <span>Tokeny</span>
                    </span>
                    <span className="font-mono font-semibold text-zinc-200 tabular-nums">
                      {notif.tokenUtilizationPct}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className={`h-full transition-all ${
                        notif.tokenUtilizationPct >= 90
                          ? 'bg-rose-500'
                          : notif.tokenUtilizationPct >= 80
                            ? 'bg-amber-400'
                            : 'bg-sky-400'
                      }`}
                      style={{ width: `${Math.min(100, notif.tokenUtilizationPct)}%` }}
                    />
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-zinc-500 tabular-nums">
                    {notif.tokensUsed.toLocaleString()} / {notif.maxTokenBudget.toLocaleString()} tok.
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-zinc-400">
                    <span className="flex items-center gap-1">
                      <HardDrive className="h-3 w-3 text-sky-400" />
                      <span>Pamięć</span>
                    </span>
                    <span className="font-mono font-semibold text-zinc-200 tabular-nums">
                      {notif.memoryUtilizationPct}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className={`h-full transition-all ${
                        notif.memoryUtilizationPct >= 90
                          ? 'bg-rose-500'
                          : notif.memoryUtilizationPct >= 80
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                      }`}
                      style={{ width: `${Math.min(100, notif.memoryUtilizationPct)}%` }}
                    />
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-zinc-500 tabular-nums">
                    {Math.round(notif.memoryBytesUsed / 1024)} KB / {Math.round(notif.maxMemoryBytes / 1024)} KB
                  </div>
                </div>
              </div>

              {/* Action Row: Shortcut Button to Pause Task Directly from Notification */}
              <div className="mt-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={isPausing}
                  onClick={() => void handlePauseTask(notif)}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                    isCritical
                      ? 'bg-rose-600 text-white hover:bg-rose-500'
                      : 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
                  }`}
                >
                  <PauseCircle className="h-3.5 w-3.5" />
                  <span>
                    {isPausing ? 'Wstrzymywanie zadania...' : 'Wstrzymaj zadanie (Pause Task)'}
                  </span>
                </button>

                {onNavigate && (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(notif.taskKind === 'dojo_run' ? 'dojo' : 'orchestrator')
                    }
                    className="flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100"
                    title="Przejdź do szczegółów zadania"
                  >
                    <Activity className="h-3.5 w-3.5 text-zinc-400" />
                    <span>Inspekcja</span>
                  </button>
                )}
              </div>
            </div>
          )
        })}
    </aside>
  )
}
