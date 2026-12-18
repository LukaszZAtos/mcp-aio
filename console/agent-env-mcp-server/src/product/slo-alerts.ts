/**
 * R223 (G4): SLO alert change detection for operator alerts.
 *
 * Product metrics already expose stable SLO_<METRIC>_<SEVERITY> codes. This
 * module compares the current 7-day SLO alert set with the last recorded one
 * and emits ONE aggregated Events record per change set (new alerts, severity
 * changes or resolved alerts), using the existing signed webhook and resource
 * notification paths. Repeating the same evaluation emits nothing. The state
 * lives in `$AGENT_ENV_HOME/slo-alert-state.json` under a lock, so a restart or
 * two processes do not duplicate the alert.
 *
 * Event data stays triage-only: metric ids, stable codes, numbers and short
 * details. No prompts, arguments, result content, secrets or raw token ids.
 */
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import type { EventName, EventRecord } from '../store/events.js'
import type { ProductAlert, ProductReport, ProductWindowDays } from './metrics.js'

export type SloSeverity = 'warning' | 'critical'

export interface SloAlertChange {
  code: string
  metric: string
  status: 'new' | 'changed' | 'resolved'
  severity: SloSeverity | null
  previousSeverity: SloSeverity | null
  observed: number | null
  target: number | null
  detail: string
}

interface StoredSloAlert {
  code: string
  metric: string
  severity: SloSeverity
  observed: number
  target: number
}

interface StoredSloState {
  version: 1
  alerts: Record<string, StoredSloAlert>
  updatedAt: string
}

export interface SloAlertEvaluation {
  windowDays: ProductWindowDays | null
  changes: SloAlertChange[]
  eventName: EventName | null
  emitted: EventRecord | null
}

function isStoredState(value: unknown): value is StoredSloState {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Boolean((value as Partial<StoredSloState>).alerts) &&
    typeof (value as Partial<StoredSloState>).alerts === 'object'
  )
}

async function readState(filePath: string): Promise<StoredSloState> {
  let raw: string
  try {
    raw = await readFile(filePath, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { version: 1, alerts: {}, updatedAt: new Date(0).toISOString() }
    }
    return { version: 1, alerts: {}, updatedAt: new Date(0).toISOString() }
  }
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!isStoredState(parsed)) return { version: 1, alerts: {}, updatedAt: new Date(0).toISOString() }
    const alerts: Record<string, StoredSloAlert> = {}
    for (const [metric, value] of Object.entries(parsed.alerts)) {
      const row = value as Partial<StoredSloAlert>
      if (!row || typeof row !== 'object') continue
      const severity = row.severity === 'critical' ? 'critical' : row.severity === 'warning' ? 'warning' : null
      if (!severity || typeof row.code !== 'string' || typeof row.metric !== 'string') continue
      alerts[metric] = {
        code: row.code,
        metric: row.metric,
        severity,
        observed: typeof row.observed === 'number' && Number.isFinite(row.observed) ? row.observed : 0,
        target: typeof row.target === 'number' && Number.isFinite(row.target) ? row.target : 0,
      }
    }
    return { version: 1, alerts, updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString() }
  } catch {
    // A damaged state file starts a fresh comparison; it never blocks metrics.
    return { version: 1, alerts: {}, updatedAt: new Date(0).toISOString() }
  }
}

function detailFor(alert: ProductAlert): string {
  return `${alert.code}: observed ${alert.observed}, target ${alert.target}`
}

export function diffSloAlerts(
  previous: Record<string, StoredSloAlert>,
  current: ProductAlert[],
): SloAlertChange[] {
  const currentByMetric = new Map(current.map((alert) => [alert.metric, alert]))
  const changes: SloAlertChange[] = []
  for (const alert of current) {
    const before = previous[alert.metric]
    if (!before) {
      changes.push({
        code: alert.code,
        metric: alert.metric,
        status: 'new',
        severity: alert.severity,
        previousSeverity: null,
        observed: alert.observed,
        target: alert.target,
        detail: detailFor(alert),
      })
    } else if (before.severity !== alert.severity) {
      changes.push({
        code: alert.code,
        metric: alert.metric,
        status: 'changed',
        severity: alert.severity,
        previousSeverity: before.severity,
        observed: alert.observed,
        target: alert.target,
        detail: `${detailFor(alert)} (was ${before.severity})`,
      })
    }
  }
  for (const [metric, before] of Object.entries(previous)) {
    if (currentByMetric.has(metric as ProductAlert['metric'])) continue
    changes.push({
      code: before.code,
      metric: metric as ProductAlert['metric'],
      status: 'resolved',
      severity: null,
      previousSeverity: before.severity,
      observed: before.observed,
      target: before.target,
      detail: `${before.code} resolved (was ${before.severity})`,
    })
  }
  return changes.sort((a, b) => String(a.metric).localeCompare(String(b.metric)))
}

export async function evaluateSloAlertChanges(input: {
  report: ProductReport
  stateFile: string
  events: { record: (input: { name: EventName; ownerId?: string | null; data?: Record<string, unknown> }) => Promise<EventRecord> }
  nowMs?: number
}): Promise<SloAlertEvaluation> {
  const window = input.report.windows.find((item) => item.days === 7) ?? input.report.windows[0] ?? null
  if (!window) return { windowDays: null, changes: [], eventName: null, emitted: null }
  const nowMs = input.nowMs ?? Date.now()
  const lockDir = `${dirname(input.stateFile)}/.locks`
  await ensureDir(dirname(input.stateFile))
  return withLock(lockDir, 'slo-alert-state', async () => {
    const state = await readState(input.stateFile)
    const changes = diffSloAlerts(state.alerts, window.alerts)
    if (changes.length === 0) {
      return { windowDays: window.days, changes, eventName: null, emitted: null }
    }
    const hasActiveCritical = changes.some((change) => change.status !== 'resolved' && change.severity === 'critical')
    const worst: SloSeverity = hasActiveCritical ? 'critical' : 'warning'
    const eventName: EventName = worst === 'critical' ? 'slo.critical' : 'slo.warning'
    const nextAlerts: Record<string, StoredSloAlert> = {}
    for (const alert of window.alerts) {
      nextAlerts[alert.metric] = {
        code: alert.code,
        metric: alert.metric,
        severity: alert.severity,
        observed: alert.observed,
        target: alert.target,
      }
    }
    const nextState: StoredSloState = {
      version: 1,
      alerts: nextAlerts,
      updatedAt: new Date(nowMs).toISOString(),
    }
    await writeFileAtomic(input.stateFile, `${JSON.stringify(nextState, null, 2)}\n`, { mode: 0o600 })
    const data = {
      windowDays: window.days,
      changed: changes.length,
      severity: worst,
      codes: changes.map((change) => change.code),
      metrics: changes.map((change) => change.metric),
      details: changes.slice(0, 10).map((change) => change.detail),
      active: window.alerts.slice(0, 10).map((alert) => `${alert.code}:${alert.severity}:${alert.observed}`),
      detail: changes
        .slice(0, 3)
        .map((change) => `${change.code} ${change.status}`)
        .join(', '),
    }
    const emitted = await input.events.record({ name: eventName, ownerId: null, data })
    return { windowDays: window.days, changes, eventName, emitted }
  })
}
