import { isVisibleResourceAlert } from '../../agent-env-mcp-server/src/lib/notification-visibility'
import React, { useCallback, useEffect, useRef, useState } from 'react'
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
import { formatNumber, plural, t } from '../lib/i18n'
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
  const [report, setLastReport] = useState<ResourceNotificationPollReport | null>(null)
  // This widget lives outside the view boundary. Keep the last usable report
  // if an incomplete response arrives during an update.
  const setReport = useCallback((next: ResourceNotificationPollReport) => {
    const interval = next?.config?.pollingIntervalMs
    if (!Number.isFinite(interval) || interval <= 0 || interval > 2_147_483_647) return
    if (!Array.isArray(next.notifications) || next.notifications.some(item => !item || typeof item.status !== 'string' || typeof item.fingerprint !== 'string')) return
    const evaluated = Date.parse(next.evaluatedAt)
    if (!Number.isFinite(evaluated)) return
    setLastReport(prev => prev && Date.parse(prev.evaluatedAt) > evaluated ? prev : next)
  }, [])
  const [pausingIds, setPausingIds] = useState<Record<string, boolean>>({})
  const [dismissingIds, setDismissingIds] = useState<Record<string, boolean>>({})
  const [recentPauseFeedback, setRecentPauseFeedback] = useState<{
    id: string
    message: string
    failed?: boolean
  } | null>(null)
  // The alert cards are tall, so they start collapsed and never cover the console
  // until the operator opens them.
  const [minimized, setMinimized] = useState(true)
  const [showConfigPopover, setShowConfigPopover] = useState(false)
  const [simulating, setSimulating] = useState(false)

  const activePoll = useRef<AbortController | null>(null)
  const refreshPending = useRef(false)
  const pollNotifications = useCallback(async (fromEvent = false) => {
    if (activePoll.current) {
      // Remember events during a read, but skip redundant timer ticks.
      if (fromEvent) refreshPending.current = true
      return
    }
    const controller = new AbortController()
    activePoll.current = controller
    try {
      do {
        refreshPending.current = false
        const timeout = window.setTimeout(() => controller.abort(), 30_000)
        try {
          const data = await apiFetch<ResourceNotificationPollReport>('/api/resource-notifications/poll', {
            signal: controller.signal,
          })
          if (!controller.signal.aborted) setReport(data)
        } catch {
          // Keep the last valid report until the next successful poll.
        } finally {
          window.clearTimeout(timeout)
        }
      } while (!controller.signal.aborted && refreshPending.current)
    } finally {
      if (activePoll.current === controller) activePoll.current = null
    }
  }, [setReport])

  useEffect(() => () => {
    activePoll.current?.abort()
    activePoll.current = null
  }, [])

  useEffect(() => {
    void pollNotifications(true)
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
        failed: true,
        message: err instanceof Error ? err.message : t('toasts.pauseFailed'),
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
          role: 'Autonomous MCP regression and fuzzing tester',
          taskTitle: t('toasts.simulationTask'),
          taskKind: 'dojo_run',
          projectId: 'proj_mcp_core_v2',
          projectName: t('toasts.simulationProject'),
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
  const activeToasts = report.notifications.filter(n => isVisibleResourceAlert(n, report.config))
  const pausedNotifications = report.notifications.filter((n) => n.status === 'paused')

  if (activeToasts.length === 0 && !recentPauseFeedback && !showConfigPopover) {
    return (
      <div className="flex justify-end px-4 pb-4">
        <button
          type="button"
          onClick={() => setShowConfigPopover(true)}
          className="flex items-center gap-2 rounded-lg border border-line-strong bg-raised/95 px-3 py-2 text-xs text-muted-ink shadow-xl backdrop-blur transition-colors hover:border-line-strong hover:text-ink"
          title={t('toasts.bellTitle')}
        >
          <Bell className="h-3.5 w-3.5 text-ok" />
          <span>{t('toasts.bellLabel', { percent: thresholdPct })}</span>
          {pausedNotifications.length > 0 && (
            <span className="font-mono text-xs text-warn tabular-nums">
              {plural('toasts.paused', pausedNotifications.length)}
            </span>
          )}
        </button>
      </div>
    )
  }

  return (
    <aside
      aria-label={t('toasts.asideLabel')}
      className="flex max-h-[calc(100vh-6rem)] w-full max-w-md flex-col gap-2.5 overflow-y-auto px-4 pb-4 sm:ml-auto sm:pr-6"
    >
      {/* Top control bar for Resource Notification Service */}
      <div className="flex items-center justify-between rounded-lg border border-line-strong bg-raised/95 px-3.5 py-2 shadow-xl backdrop-blur">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
          <Bell
            className={`h-3.5 w-3.5 shrink-0 ${
              activeToasts.some((t) => t.severity === 'critical')
                ? 'text-danger'
                : activeToasts.length > 0
                  ? 'text-warn'
                  : 'text-ok'
            }`}
          />
          <span className="shrink-0 whitespace-nowrap font-semibold text-ink">
            Resource Notification Service
          </span>
          <span className="font-mono text-xs text-muted-ink tabular-nums">
            {t('toasts.thresholdActive', { percent: thresholdPct, count: activeToasts.length })}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowConfigPopover((prev) => !prev)}
            className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-ink transition-colors hover:bg-raised hover:text-ink"
            title={t('toasts.configTitle')}
          >
            <Sliders className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMinimized((prev) => !prev)}
            className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-ink transition-colors hover:bg-raised hover:text-ink"
            title={minimized ? t('toasts.expand') : t('toasts.collapse')}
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
              {t('toasts.configHeading')}
            </span>
            <button
              type="button"
              onClick={() => setShowConfigPopover(false)}
              className="rounded p-0.5 text-muted-ink hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mb-2.5 text-xs leading-relaxed text-muted-ink">
            {t('toasts.pollingHelp', { seconds: Math.round(report.config.pollingIntervalMs / 1000) })}
          </p>
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-xs text-muted-ink">{t('toasts.thresholdLabel')}</span>
            <div className="flex items-center gap-1">
              {[75, 80, 85, 90].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => void handleUpdateThreshold(pct)}
                  className={`rounded px-2 py-1 font-mono text-xs tabular-nums transition-colors ${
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
              className="flex items-center gap-1.5 rounded bg-raised px-2.5 py-1.5 text-xs font-medium text-warn ring-1 ring-warn/30 transition-colors hover:bg-raised disabled:grayscale disabled:cursor-not-allowed"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{simulating ? t('toasts.simulating') : t('toasts.simulate')}</span>
            </button>
            {onNavigate && (
              <button
                type="button"
                onClick={() => {
                  setShowConfigPopover(false)
                  onNavigate('orchestrator')
                }}
                className="text-xs font-medium text-accent hover:text-accent"
              >
                {t('toasts.openGovernor')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Confirmation banner when a task was just paused directly from the toast */}
      {recentPauseFeedback && (
        <div
          role={recentPauseFeedback.failed ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-lg border bg-raised/95 p-3 text-xs shadow-2xl backdrop-blur ${recentPauseFeedback.failed ? 'border-danger text-danger' : 'border-ok/40 text-ok'}`}
        >
          {recentPauseFeedback.failed ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
          <div className="min-w-0 flex-1">
            <div className="font-semibold">
              {recentPauseFeedback.failed ? t('toasts.pauseFailed') : t('toasts.pausedHeading')}
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-ink">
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
          const simulated = notif.fingerprint.startsWith('custom:')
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
                      <span className="font-mono text-xs font-normal text-muted-ink tabular-nums">
                        {t('toasts.budgetOf', { percent: notif.utilizationPct, threshold: notif.thresholdPct })}
                      </span>
                    </div>
                    <div className="text-xs text-muted-ink">
                      {notif.projectName} ·{' '}
                      {notif.resourceType === 'memory_budget'
                        ? t('toasts.resourceMemory')
                        : notif.resourceType === 'token_budget'
                          ? t('toasts.resourceTokens')
                          : t('toasts.resourceBoth')}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isDismissing}
                  onClick={() => void handleDismiss(notif.id)}
                  className="rounded p-1 text-muted-ink transition-colors hover:bg-raised hover:text-ink"
                  title={t('toasts.hide')}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Message */}
              <p className="mt-2 text-xs leading-relaxed text-ink">
                {simulated && <strong>{t('learning.sim.badge')} · </strong>}
                {notif.message}
              </p>

              {/* Token & Memory Utilization Progress Bars */}
              <div className="mt-2.5 grid grid-cols-2 gap-2.5 rounded border border-line-strong/90 bg-raised/60 p-2 text-xs">
                <div>
                  <div className="flex items-center justify-between text-muted-ink">
                    <span className="flex items-center gap-1">
                      <Cpu className="h-3 w-3 text-warn" />
                      <span>{t('toasts.tokens')}</span>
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
                  <div className="mt-0.5 font-mono text-micro text-muted-ink tabular-nums">
                    {t('toasts.tokensShort', {
                      used: formatNumber(notif.tokensUsed),
                      total: formatNumber(notif.maxTokenBudget),
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-muted-ink">
                    <span className="flex items-center gap-1">
                      <HardDrive className="h-3 w-3 text-accent" />
                      <span>{t('toasts.memory')}</span>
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
                  <div className="mt-0.5 font-mono text-micro text-muted-ink tabular-nums">
                    {Math.round(notif.memoryBytesUsed / 1024)} KB / {Math.round(notif.maxMemoryBytes / 1024)} KB
                  </div>
                </div>
              </div>

              {/* Action Row: Shortcut Button to Pause Task Directly from Notification */}
              <div className="mt-3 flex items-center justify-between gap-2">
                {!simulated && (<button
                  type="button"
                  disabled={isPausing}
                  onClick={() => void handlePauseTask(notif)}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors disabled:grayscale disabled:cursor-not-allowed ${
                    isCritical
                      ? 'bg-danger text-on-accent hover:bg-danger'
                      : 'bg-warn text-ink hover:bg-warn'
                  }`}
                >
                  <PauseCircle className="h-3.5 w-3.5" />
                  <span>
                    {isPausing ? t('toasts.pausing') : t('toasts.pauseTask')}
                  </span>
                </button>)}

                {!simulated && onNavigate && (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(notif.taskKind === 'dojo_run' ? 'dojo' : 'orchestrator')
                    }
                    className="flex items-center gap-1 rounded-md border border-line-strong bg-raised px-2.5 py-1.5 text-xs text-ink transition-colors hover:border-line-strong hover:text-ink"
                    title={t('toasts.inspectTitle')}
                  >
                    <Activity className="h-3.5 w-3.5 text-muted-ink" />
                    <span>{t('toasts.inspect')}</span>
                  </button>
                )}
              </div>
            </div>
          )
        })}
    </aside>
  )
}
