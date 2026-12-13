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
      <div className="flex justify-end px-4 pb-4">
        <button
          type="button"
          onClick={() => setShowConfigPopover(true)}
          className="flex items-center gap-2 rounded-lg border border-line-strong bg-raised/95 px-3 py-2 text-xs text-muted-ink shadow-xl backdrop-blur transition-colors hover:border-line-strong hover:text-ink"
          title="Resource Notification Service — monitoruje budżet tokenów i pamięci (próg 80%)"
        >
          <Bell className="h-3.5 w-3.5 text-ok" />
          <span>Resource Governor · Próg {thresholdPct}%</span>
          {pausedNotifications.length > 0 && (
            <span className="font-mono text-[11px] text-warn tabular-nums">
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
      className="flex max-h-[calc(100vh-6rem)] w-full max-w-md flex-col gap-2.5 overflow-y-auto px-4 pb-4 sm:ml-auto sm:pr-6"
    >
      {/* Top control bar for Resource Notification Service */}
      <div className="flex items-center justify-between rounded-lg border border-line-strong bg-raised/95 px-3.5 py-2 shadow-xl backdrop-blur">
        <div className="flex items-center gap-2 text-xs">
          <Bell
            className={`h-3.5 w-3.5 ${
              activeToasts.some((t) => t.severity === 'critical')
                ? 'text-danger'
                : activeToasts.length > 0
                  ? 'text-warn'
                  : 'text-ok'
            }`}
          />
          <span className="font-semibold text-ink">
            Resource Notification Service
          </span>
          <span className="font-mono text-[11px] text-muted-ink tabular-nums">
            · próg {thresholdPct}% · {activeToasts.length} aktywne
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowConfigPopover((prev) => !prev)}
            className="rounded p-1 text-muted-ink transition-colors hover:bg-raised hover:text-ink"
            title="Ustawienia progu powiadomień (80%) i test symulacji"
          >
            <Sliders className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMinimized((prev) => !prev)}
            className="rounded p-1 text-muted-ink transition-colors hover:bg-raised hover:text-ink"
            title={minimized ? 'Rozwiń powiadomienia toast' : 'Zwiń powiadomienia toast'}
          >
            {minimized ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Config & Simulation Drawer */}
      {showConfigPopover && (
        <div className="rounded-lg border border-line-strong bg-raised/95 p-3.5 text-xs text-ink shadow-2xl backdrop-blur">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-ink">
              Konfiguracja Pollingu Global Resource Governor
            </span>
            <button
              type="button"
              onClick={() => setShowConfigPopover(false)}
              className="rounded p-0.5 text-muted-ink hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mb-2.5 text-[11px] leading-relaxed text-muted-ink">
            Serwis odpytuje Globalny Zarządcę Zasobów co{' '}
            <span className="font-mono text-ink tabular-nums">
              {Math.round(report.config.pollingIntervalMs / 1000)}s
            </span>{' '}
            i generuje powiadomienie toast, gdy agent osiągnie próg budżetu tokenów lub pamięci.
          </p>
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted-ink">Próg alertu budżetu:</span>
            <div className="flex items-center gap-1">
              {[75, 80, 85, 90].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => void handleUpdateThreshold(pct)}
                  className={`rounded px-2 py-1 font-mono text-[11px] tabular-nums transition-colors ${
                    thresholdPct === pct
                      ? 'bg-warn/20 font-semibold text-warn ring-1 ring-warn/40'
                      : 'bg-raised text-muted-ink hover:bg-raised hover:text-ink'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-line-strong/80 pt-2.5">
            <button
              type="button"
              disabled={simulating}
              onClick={() => void handleSimulate80PctSpike()}
              className="flex items-center gap-1.5 rounded bg-raised px-2.5 py-1.5 text-[11px] font-medium text-warn ring-1 ring-warn/30 transition-colors hover:bg-raised disabled:opacity-50"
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
                className="text-[11px] font-medium text-accent hover:text-accent"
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
          className="flex items-start gap-2.5 rounded-lg border border-ok/40 bg-raised/95 p-3 text-xs text-ok shadow-2xl backdrop-blur"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-ok">
              Zadanie wstrzymane w Globalnym Zarządcy Zasobów
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-ink">
              {recentPauseFeedback.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRecentPauseFeedback(null)}
            className="rounded p-0.5 text-muted-ink hover:text-ink"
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
              className={`rounded-lg border bg-raised/95 p-3.5 shadow-2xl backdrop-blur transition-all ${
                isCritical
                  ? 'border-danger/50 ring-1 ring-danger/20'
                  : 'border-warn/40 ring-1 ring-warn/15'
              }`}
            >
              {/* Toast Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle
                    className={`h-4 w-4 shrink-0 ${
                      isCritical ? 'text-danger' : 'text-warn'
                    }`}
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-ink">
                      <span>{notif.agentName}</span>
                      <span className="font-mono text-[11px] font-normal text-muted-ink tabular-nums">
                        · {notif.utilizationPct}% budżetu (próg {notif.thresholdPct}%)
                      </span>
                    </div>
                    <div className="text-[11px] text-muted-ink">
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
                  className="rounded p-1 text-muted-ink transition-colors hover:bg-raised hover:text-ink"
                  title="Ukryj powiadomienie"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Message */}
              <p className="mt-2 text-xs leading-relaxed text-ink">
                {notif.message}
              </p>

              {/* Token & Memory Utilization Progress Bars */}
              <div className="mt-2.5 grid grid-cols-2 gap-2.5 rounded border border-line-strong/90 bg-raised/60 p-2 text-[11px]">
                <div>
                  <div className="flex items-center justify-between text-muted-ink">
                    <span className="flex items-center gap-1">
                      <Cpu className="h-3 w-3 text-warn" />
                      <span>Tokeny</span>
                    </span>
                    <span className="font-mono font-semibold text-ink tabular-nums">
                      {notif.tokenUtilizationPct}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-raised">
                    <div
                      className={`h-full transition-all ${
                        notif.tokenUtilizationPct >= 90
                          ? 'bg-danger'
                          : notif.tokenUtilizationPct >= 80
                            ? 'bg-warn'
                            : 'bg-accent'
                      }`}
                      style={{ width: `${Math.min(100, notif.tokenUtilizationPct)}%` }}
                    />
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-muted-ink tabular-nums">
                    {notif.tokensUsed.toLocaleString()} / {notif.maxTokenBudget.toLocaleString()} tok.
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-muted-ink">
                    <span className="flex items-center gap-1">
                      <HardDrive className="h-3 w-3 text-accent" />
                      <span>Pamięć</span>
                    </span>
                    <span className="font-mono font-semibold text-ink tabular-nums">
                      {notif.memoryUtilizationPct}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-raised">
                    <div
                      className={`h-full transition-all ${
                        notif.memoryUtilizationPct >= 90
                          ? 'bg-danger'
                          : notif.memoryUtilizationPct >= 80
                            ? 'bg-warn'
                            : 'bg-ok'
                      }`}
                      style={{ width: `${Math.min(100, notif.memoryUtilizationPct)}%` }}
                    />
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-muted-ink tabular-nums">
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
                      ? 'bg-danger text-on-accent hover:bg-danger'
                      : 'bg-warn text-ink hover:bg-warn'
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
                    className="flex items-center gap-1 rounded-md border border-line-strong bg-raised px-2.5 py-1.5 text-xs text-ink transition-colors hover:border-line-strong hover:text-ink"
                    title="Przejdź do szczegółów zadania"
                  >
                    <Activity className="h-3.5 w-3.5 text-muted-ink" />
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
