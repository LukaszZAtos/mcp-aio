/**
 * R610: per-tool anomaly alert evaluator.
 *
 * Reads the existing trace-anomaly findings for tool subjects, compares them
 * with the last recorded state per (tool, rule) under a lock, and records
 * `tool.alert` / `tool.alert.resolved` events through the existing event store
 * so the signed webhooks, poll and stream subscriptions deliver them without a
 * new channel. Repeating the same evaluation inside a rule cooldown emits
 * nothing. The state lives in `$AGENT_ENV_HOME/tool-alert-state.json`.
 *
 * Event data stays triage-only: tool name, rule, severity, window minutes and
 * monitored numbers; never prompts, arguments, file paths or tokens.
 */
import { readFile } from 'node:fs/promises'

import { ensureDir, writeFileAtomic } from './fsx.js'
import { withLock } from './lock.js'
import { dirname } from 'node:path'
import type { EventName, EventRecord } from '../store/events.js'
import type { TraceEvent } from '../store/traces.js'
import {
  analyzeTraceAnomalies,
  type TraceAnomalyFinding,
  type TraceAnomalyKind,
  type TraceAnomalySeverity,
} from './trace-anomaly.js'

export const TOOL_ALERT_STATE_VERSION = 1
export const TOOL_ALERT_MAX_ENTRIES = 2000
export const TOOL_ALERT_RETENTION_MS = 7 * 24 * 3600_000
export const TOOL_ALERT_COOLDOWN_MS: Record<string, number> = {
  timeout_surge: 15 * 60_000,
  p99_regression: 30 * 60_000,
  tool_call_spike: 30 * 60_000,
  payload_growth: 60 * 60_000,
  error_rate_surge: 15 * 60_000,
  latency_regression: 30 * 60_000,
}
const DEFAULT_COOLDOWN_MS = 30 * 60_000
const SEVERITY_RANK: Record<TraceAnomalySeverity, number> = { low: 0, medium: 1, high: 2 }
const TOOL_ALERT_RULES = new Set<TraceAnomalyKind>([
  'error_rate_surge',
  'latency_regression',
  'p99_regression',
  'payload_growth',
  'timeout_surge',
  'tool_call_spike',
])

export interface StoredToolAlert {
  tool: string
  rule: string
  lastFiredAt: string
  lastSeverity: TraceAnomalySeverity
  active: boolean
  since: string
}

export interface ToolAlertState {
  version: 1
  entries: Record<string, StoredToolAlert>
  updatedAt: string
}

export interface ToolAlertEventInput {
  name: EventName
  ownerId: null
  data: Record<string, unknown>
}

export interface ToolAlertEvaluation {
  findings: TraceAnomalyFinding[]
  fired: ToolAlertEventInput[]
  resolved: ToolAlertEventInput[]
  emitted: EventRecord[]
  state: ToolAlertState
}

function emptyState(): ToolAlertState {
  return { version: TOOL_ALERT_STATE_VERSION, entries: {}, updatedAt: new Date(0).toISOString() }
}

function isStoredEntry(value: unknown): value is StoredToolAlert {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const row = value as Partial<StoredToolAlert>
  return (
    typeof row.tool === 'string' &&
    typeof row.rule === 'string' &&
    typeof row.lastFiredAt === 'string' &&
    (row.lastSeverity === 'high' || row.lastSeverity === 'medium' || row.lastSeverity === 'low') &&
    typeof row.active === 'boolean' &&
    typeof row.since === 'string'
  )
}

async function readState(filePath: string): Promise<ToolAlertState> {
  let raw: string
  try {
    raw = await readFile(filePath, 'utf8')
  } catch {
    return emptyState()
  }
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyState()
    const root = parsed as Partial<ToolAlertState>
    const entries: Record<string, StoredToolAlert> = {}
    if (root.entries && typeof root.entries === 'object' && !Array.isArray(root.entries)) {
      for (const [key, value] of Object.entries(root.entries)) {
        if (isStoredEntry(value)) entries[key] = { ...value }
      }
    }
    return {
      version: 1,
      entries,
      updatedAt: typeof root.updatedAt === 'string' ? root.updatedAt : new Date(0).toISOString(),
    }
  } catch {
    // A damaged state file starts a fresh comparison; it never blocks metrics.
    return emptyState()
  }
}

function pruneEntries(entries: Record<string, StoredToolAlert>, nowMs: number): Record<string, StoredToolAlert> {
  const kept: StoredToolAlert[] = []
  for (const entry of Object.values(entries)) {
    const lastMs = Date.parse(entry.lastFiredAt)
    if (!Number.isFinite(lastMs)) continue
    if (!entry.active && nowMs - lastMs > TOOL_ALERT_RETENTION_MS) continue
    kept.push(entry)
  }
  kept.sort((a, b) => Date.parse(b.lastFiredAt) - Date.parse(a.lastFiredAt))
  const bounded = kept.slice(0, TOOL_ALERT_MAX_ENTRIES)
  const out: Record<string, StoredToolAlert> = {}
  for (const entry of bounded) out[`${entry.tool}:${entry.rule}`] = entry
  return out
}

function thresholdFor(rule: TraceAnomalyKind, metrics: Record<string, number>): number | null {
  if (rule === 'p99_regression' || rule === 'latency_regression') return 2.5
  if (rule === 'payload_growth') return 2.0
  if (rule === 'timeout_surge') return 0.2
  if (rule === 'tool_call_spike') return 3.0
  if (rule === 'error_rate_surge') return 0.4
  return null
}

function eventDataFor(finding: TraceAnomalyFinding, nowMs: number, windowMinutes: number): Record<string, unknown> {
  const m = finding.metrics
  const base = {
    tool: finding.subject,
    rule: finding.kind,
    severity: finding.severity,
    windowMinutes,
    firedAt: new Date(nowMs).toISOString(),
  }
  if (finding.kind === 'p99_regression') {
    return {
      ...base,
      recent: { p99Ms: m.recentP99Ms ?? 0, samples: m.recentSamples ?? 0 },
      baseline: { p99Ms: m.baselineP99Ms ?? 0, samples: m.baselineSamples ?? 0 },
      ratio: m.ratio ?? null,
      threshold: thresholdFor(finding.kind, m),
    }
  }
  if (finding.kind === 'latency_regression') {
    return {
      ...base,
      recent: { p95Ms: m.recentP95Ms ?? 0, samples: m.recentSamples ?? 0 },
      baseline: { p95Ms: m.baselineP95Ms ?? 0, samples: m.baselineSamples ?? 0 },
      ratio: m.ratio ?? null,
      threshold: thresholdFor(finding.kind, m),
    }
  }
  if (finding.kind === 'payload_growth') {
    return {
      ...base,
      recent: { avgPayloadBytes: m.recentAvgPayloadBytes ?? 0, samples: m.recentSamples ?? 0 },
      baseline: { avgPayloadBytes: m.baselineAvgPayloadBytes ?? 0, samples: m.baselineSamples ?? 0 },
      ratio: m.ratio ?? null,
      threshold: thresholdFor(finding.kind, m),
    }
  }
  if (finding.kind === 'timeout_surge') {
    return {
      ...base,
      recent: { timeouts: m.recentTimeouts ?? 0, calls: m.recentCalls ?? 0 },
      baseline: {},
      ratio: m.timeoutRate ?? null,
      threshold: thresholdFor(finding.kind, m),
    }
  }
  if (finding.kind === 'tool_call_spike') {
    return {
      ...base,
      recent: { calls: m.recentCalls ?? 0 },
      baseline: { calls: m.baselineCalls ?? 0 },
      ratio: m.ratio ?? null,
      threshold: thresholdFor(finding.kind, m),
    }
  }
  return {
    ...base,
    recent: { calls: m.recentCalls ?? 0, errors: m.recentErrors ?? 0, errorRate: m.errorRate ?? 0 },
    baseline: {},
    ratio: m.errorRate ?? null,
    threshold: thresholdFor(finding.kind, m),
  }
}

export async function evaluateToolAlertChanges(input: {
  events: readonly TraceEvent[]
  stateFile: string
  record: (input: ToolAlertEventInput) => Promise<EventRecord>
  nowMs?: number
  recentWindowMs?: number
  baselineWindowMs?: number
}): Promise<ToolAlertEvaluation> {
  const nowMs = input.nowMs ?? Date.now()
  const report = analyzeTraceAnomalies(input.events, {
    nowMs,
    ...(input.recentWindowMs !== undefined ? { recentWindowMs: input.recentWindowMs } : {}),
    ...(input.baselineWindowMs !== undefined ? { baselineWindowMs: input.baselineWindowMs } : {}),
  })
  const windowMinutes = Math.max(1, Math.round((input.recentWindowMs ?? 15 * 60_000) / 60_000))
  const findings = report.findings
    .filter((finding) => finding.subjectType === 'tool' && TOOL_ALERT_RULES.has(finding.kind))
    .sort((a, b) => `${a.subject}:${a.kind}`.localeCompare(`${b.subject}:${b.kind}`))

  await ensureDir(dirname(input.stateFile))
  return withLock(`${dirname(input.stateFile)}/.locks`, 'tool-alert-state', async () => {
    const state = await readState(input.stateFile)
    const fired: ToolAlertEventInput[] = []
    const resolved: ToolAlertEventInput[] = []
    const currentKeys = new Set<string>()
    const nextEntries: Record<string, StoredToolAlert> = { ...state.entries }

    for (const finding of findings) {
      const key = `${finding.subject}:${finding.kind}`
      currentKeys.add(key)
      const before = state.entries[key]
      const cooldown = TOOL_ALERT_COOLDOWN_MS[finding.kind] ?? DEFAULT_COOLDOWN_MS
      const lastMs = before ? Date.parse(before.lastFiredAt) : Number.NaN
      const escalated =
        before !== undefined && SEVERITY_RANK[finding.severity] > SEVERITY_RANK[before.lastSeverity]
      const due =
        before === undefined ||
        !before.active ||
        !Number.isFinite(lastMs) ||
        nowMs - lastMs >= cooldown ||
        escalated
      if (!due) continue
      fired.push({
        name: 'tool.alert',
        ownerId: null,
        data: eventDataFor(finding, nowMs, windowMinutes),
      })
      nextEntries[key] = {
        tool: finding.subject,
        rule: finding.kind,
        lastFiredAt: new Date(nowMs).toISOString(),
        lastSeverity: finding.severity,
        active: true,
        since: before?.active ? before.since : new Date(nowMs).toISOString(),
      }
    }

    for (const [key, before] of Object.entries(state.entries)) {
      if (!before.active || currentKeys.has(key)) continue
      resolved.push({
        name: 'tool.alert.resolved',
        ownerId: null,
        data: {
          tool: before.tool,
          rule: before.rule,
          since: before.since,
          resolvedAt: new Date(nowMs).toISOString(),
        },
      })
      nextEntries[key] = { ...before, active: false }
    }

    const nextState: ToolAlertState = {
      version: 1,
      entries: pruneEntries(nextEntries, nowMs),
      updatedAt: new Date(nowMs).toISOString(),
    }
    await writeFileAtomic(input.stateFile, `${JSON.stringify(nextState, null, 2)}\n`, { mode: 0o600 })
    const emitted: EventRecord[] = []
    for (const event of [...fired, ...resolved]) {
      emitted.push(await input.record(event))
    }
    return { findings, fired, resolved, emitted, state: nextState }
  })
}
