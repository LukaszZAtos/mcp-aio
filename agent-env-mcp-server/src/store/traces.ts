import { randomBytes } from 'node:crypto'
import { appendFile, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { redactText } from '../lib/redact.js'
import { loadSqlite } from './storage-index.js'
import { TraceIndex } from './trace-index.js'

/** Trace metadata is a flat object of strings and numbers; strings are filtered. */
function redactMeta(meta: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(meta)) {
    out[key] = typeof value === 'string' ? redactText(value) : value
  }
  return out
}

export type TraceKind = 'session-start' | 'session-end' | 'tool' | 'custom'
export type TraceStatus = 'ok' | 'error'

export interface TraceEvent {
  id: string
  ts: string
  sessionId: string
  agent: string
  kind: TraceKind
  tool?: string
  status: TraceStatus
  durationMs?: number
  args?: string
  error?: string
  /** Characters of text the tool returned; measured by the tracing wrapper. */
  outputChars?: number
  /** Estimated output tokens (characters / 4); see lib/tokens.ts. */
  tokens?: number
  meta?: Record<string, unknown>
}

export interface TraceInput {
  sessionId: string
  agent: string
  kind: TraceKind
  tool?: string
  status?: TraceStatus
  durationMs?: number
  args?: string
  error?: string
  outputChars?: number
  tokens?: number
  meta?: Record<string, unknown>
}

export interface TraceFilter {
  sessionId?: string
  tool?: string
  status?: TraceStatus
  kind?: TraceKind
  since?: string
  limit?: number
}

export interface ToolStat {
  tool: string
  calls: number
  errors: number
  errorRate: number
  p50Ms: number
  p95Ms: number
  maxMs: number
  lastAt: string
  /** Estimated output tokens this tool produced in the window. */
  tokens: number
  outputChars: number
  averageTokens: number
}

export interface SessionStat {
  sessionId: string
  agent: string
  startedAt: string
  endedAt: string | null
  calls: number
  errors: number
  durationMs: number
  active: boolean
  tokens: number
}

export interface TraceAnalysis {
  generatedAt: string
  window: { events: number; from: string | null; to: string | null; retention: number }
  totals: {
    events: number
    calls: number
    errors: number
    errorRate: number
    averageMs: number
    p50Ms: number
    p95Ms: number
    maxMs: number
    /** Estimated output tokens for the window. */
    tokens: number
    averageTokens: number
    errorTokens: number
  }
  tools: ToolStat[]
  sessions: SessionStat[]
  slowest: { tool: string; durationMs: number; ts: string; sessionId: string }[]
  expensive: { tool: string; tokens: number; chars: number; ts: string; sessionId: string }[]
  duplicates: { tool: string; args: string; count: number; tokens: number; saving: number }[]
  failures: { tool: string; count: number; message: string; lastAt: string }[]
  timeline: { date: string; calls: number; errors: number }[]
  handovers: { sessions: number; covered: number; missing: string[] }
  insights: string[]
}

const ACTIVE_WINDOW_MS = 5 * 60 * 1000

function eventId(): string {
  return `tr_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`
}

function percentile(values: number[], fraction: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1))
  return sorted[index] ?? 0
}

function round(value: number): number {
  return Math.round(value * 10) / 10
}

function isTraceEvent(value: unknown): value is TraceEvent {
  if (typeof value !== 'object' || value === null) return false
  const event = value as Partial<TraceEvent>
  return typeof event.id === 'string' && typeof event.ts === 'string' && typeof event.sessionId === 'string'
}

/**
 * Append-only JSONL: one line per event. Appends are serialised through a queue
 * so two tools finishing at the same moment cannot interleave a line, and a
 * write failure never breaks the tool call that produced the trace.
 */
export class TraceStore {
  private queue: Promise<void> = Promise.resolve()
  private writeFailures = 0
  private index: TraceIndex | null = null
  private indexChecked = false
  private indexDirty = false

  constructor(private readonly dir: string, private readonly retention = 5000) {}

  private get file(): string {
    return join(this.dir, 'events.jsonl')
  }

  async init(): Promise<void> {
    await ensureDir(this.dir)
  }

  private disableIndex(): void {
    this.index?.close()
    this.index = null
  }

  /** Lazily opens the derived index; failures leave the JSONL path working. */
  private async ensureIndex(): Promise<TraceIndex | null> {
    if (this.indexChecked) return this.index
    this.indexChecked = true
    const driver = await loadSqlite()
    if (!driver) return null
    const open = async (): Promise<TraceIndex> => {
      await ensureDir(join(this.dir, '.index'))
      return new TraceIndex(this.dir, driver.DatabaseSync)
    }
    try {
      this.index = await open()
      return this.index
    } catch {
      try {
        await rm(join(this.dir, '.index'), { recursive: true, force: true })
        this.index = await open()
        return this.index
      } catch {
        this.index = null
        return null
      }
    }
  }

  /** Builds the event and schedules the append. Never throws at the caller. */
  record(input: TraceInput): TraceEvent {
    const event: TraceEvent = {
      id: eventId(),
      ts: new Date().toISOString(),
      sessionId: input.sessionId,
      agent: input.agent,
      kind: input.kind,
      status: input.status ?? 'ok',
      ...(input.tool ? { tool: input.tool } : {}),
      ...(input.durationMs !== undefined ? { durationMs: Math.max(0, Math.round(input.durationMs)) } : {}),
      ...(input.outputChars !== undefined ? { outputChars: Math.max(0, Math.round(input.outputChars)) } : {}),
      ...(input.tokens !== undefined ? { tokens: Math.max(0, Math.round(input.tokens)) } : {}),
      ...(input.args ? { args: redactText(input.args).slice(0, 600) } : {}),
      ...(input.error ? { error: redactText(input.error).slice(0, 600) } : {}),
      ...(input.meta ? { meta: redactMeta(input.meta) } : {}),
    }
    this.queue = this.queue
      .then(async () => {
        try {
          await appendFile(this.file, `${JSON.stringify(event)}\n`, 'utf8')
        } catch {
          this.writeFailures += 1
          return
        }
        // The derived index catches up once, when the caller waits or reads.
        this.indexDirty = true
      })
    return event
  }

  /** Waits until every scheduled append has hit the disk and the index caught up. */
  async waitForPending(): Promise<void> {
    await this.queue
    if (!this.indexDirty) return
    this.indexDirty = false
    if (this.index) {
      try {
        await this.index.sync(this.file)
      } catch {
        this.disableIndex()
      }
    }
  }

  get failedWrites(): number {
    return this.writeFailures
  }

  private async loadAll(): Promise<TraceEvent[]> {
    const raw = await readTextFile(this.file)
    if (!raw) return []
    const events: TraceEvent[] = []
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed: unknown = JSON.parse(trimmed)
        if (isTraceEvent(parsed)) events.push(parsed)
      } catch {
        // A truncated trailing line (killed mid-write) is skipped, not fatal.
      }
    }
    return events
  }

  async read(filter: TraceFilter = {}): Promise<TraceEvent[]> {
    await this.waitForPending()
    const index = await this.ensureIndex()
    if (index) {
      try {
        await index.sync(this.file)
        if (index.count() > this.retention) {
          await this.compact()
          await index.sync(this.file)
        }
        return index.read(filter, this.retention)
      } catch {
        this.disableIndex()
      }
    }
    const all = await this.loadAll()
    if (all.length > this.retention) await this.compact()
    const since = filter.since ? Date.parse(filter.since) : Number.NaN
    const matched = all.filter((event) => {
      if (filter.sessionId && event.sessionId !== filter.sessionId) return false
      if (filter.tool && event.tool !== filter.tool) return false
      if (filter.status && event.status !== filter.status) return false
      if (filter.kind && event.kind !== filter.kind) return false
      if (Number.isFinite(since) && Date.parse(event.ts) < since) return false
      return true
    })
    const limit = Math.max(1, Math.min(filter.limit ?? 100, this.retention))
    return matched.slice(Math.max(0, matched.length - limit))
  }

  async summary(): Promise<{ events: number; sessions: number; lastAt: string | null; errors: number }> {
    await this.waitForPending()
    const index = await this.ensureIndex()
    if (index) {
      try {
        await index.sync(this.file)
        if (index.count() > this.retention) {
          await this.compact()
          await index.sync(this.file)
        }
        return index.summary()
      } catch {
        this.disableIndex()
      }
    }
    const all = await this.read({ limit: this.retention })
    const sessions = new Set(all.map((event) => event.sessionId))
    return {
      events: all.length,
      sessions: sessions.size,
      errors: all.filter((event) => event.status === 'error').length,
      lastAt: all.length > 0 ? all[all.length - 1]!.ts : null,
    }
  }

  /** Keeps the newest `retention` events. Called only from read()/summary(). */
  private async compact(): Promise<void> {
    this.queue = this.queue.then(async () => {
      const all = await this.loadAll()
      if (all.length <= this.retention) return
      const kept = all.slice(all.length - this.retention)
      await writeFileAtomic(this.file, `${kept.map((event) => JSON.stringify(event)).join('\n')}\n`)
      if (this.index) {
        try {
          await this.index.rebuild(this.file)
        } catch {
          this.disableIndex()
        }
      }
    })
    await this.queue
  }

  /**
   * Aggregates calls, error rates, latency percentiles, session lifetimes and a
   * per-day timeline, then turns the numbers into sentences an operator can act on.
   */
  async analyze(filter: TraceFilter = {}, handoverSessions: Set<string> = new Set()): Promise<TraceAnalysis> {
    const events = await this.read({ ...filter, limit: filter.limit ?? this.retention })
    // A tool call and a step recorded by the agent both count as a call; session
    // markers only describe the window.
    const calls = events.filter((event) => event.kind === 'tool' || event.kind === 'custom')
    const durations = calls.flatMap((event) => (typeof event.durationMs === 'number' && event.durationMs >= 0 ? [event.durationMs] : []))
    const errors = calls.filter((event) => event.status === 'error')
    const tokensOf = (event: TraceEvent): number => (typeof event.tokens === 'number' && event.tokens > 0 ? event.tokens : 0)
    const totalTokens = calls.reduce((sum, event) => sum + tokensOf(event), 0)
    const errorTokens = errors.reduce((sum, event) => sum + tokensOf(event), 0)

    const byTool = new Map<string, TraceEvent[]>()
    for (const event of calls) {
      const tool = event.tool ?? 'unknown'
      const list = byTool.get(tool) ?? []
      list.push(event)
      byTool.set(tool, list)
    }
    const tools: ToolStat[] = [...byTool.entries()]
      .map(([tool, list]) => {
        const toolErrors = list.filter((event) => event.status === 'error').length
        const toolDurations = list.flatMap((event) => (typeof event.durationMs === 'number' && event.durationMs >= 0 ? [event.durationMs] : []))
        const toolTokens = list.reduce((sum, event) => sum + tokensOf(event), 0)
        return {
          tool,
          calls: list.length,
          errors: toolErrors,
          errorRate: list.length === 0 ? 0 : toolErrors / list.length,
          p50Ms: round(percentile(toolDurations, 0.5)),
          p95Ms: round(percentile(toolDurations, 0.95)),
          maxMs: toolDurations.length === 0 ? 0 : Math.max(...toolDurations),
          lastAt: list[list.length - 1]!.ts,
          tokens: toolTokens,
          outputChars: list.reduce((sum, event) => sum + (event.outputChars ?? 0), 0),
          averageTokens: list.length === 0 ? 0 : Math.round(toolTokens / list.length),
        }
      })
      .sort((a, b) => b.calls - a.calls || a.tool.localeCompare(b.tool))

    const bySession = new Map<string, TraceEvent[]>()
    for (const event of events) {
      const list = bySession.get(event.sessionId) ?? []
      list.push(event)
      bySession.set(event.sessionId, list)
    }
    const now = Date.now()
    const sessions: SessionStat[] = [...bySession.entries()]
      .map(([sessionId, list]) => {
        const sorted = [...list].sort((a, b) => a.ts.localeCompare(b.ts))
        const startedAt = sorted[0]!.ts
        const endEvent = sorted.filter((event) => event.kind === 'session-end').at(-1)
        const endedAt = endEvent?.ts ?? null
        const lastAt = sorted[sorted.length - 1]!.ts
        const sessionCalls = sorted.filter((event) => event.kind === 'tool' || event.kind === 'custom')
        return {
          sessionId,
          agent: sorted[0]!.agent,
          startedAt,
          endedAt,
          calls: sessionCalls.length,
          errors: sessionCalls.filter((event) => event.status === 'error').length,
          durationMs: Date.parse(endedAt ?? lastAt) - Date.parse(startedAt),
          active: endedAt === null && now - Date.parse(lastAt) < ACTIVE_WINDOW_MS,
          tokens: sessionCalls.reduce((sum, event) => sum + tokensOf(event), 0),
        }
      })
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))

    const failureMap = new Map<string, { tool: string; count: number; message: string; lastAt: string }>()
    for (const event of errors) {
      const tool = event.tool ?? 'unknown'
      const message = event.error ?? 'reported isError without a message'
      const key = `${tool}\u0000${message}`
      const entry = failureMap.get(key)
      if (entry) {
        entry.count += 1
        if (event.ts > entry.lastAt) entry.lastAt = event.ts
      } else {
        failureMap.set(key, { tool, count: 1, message, lastAt: event.ts })
      }
    }
    const failures = [...failureMap.values()].sort((a, b) => b.count - a.count)

    const timelineMap = new Map<string, { date: string; calls: number; errors: number }>()
    for (const event of calls) {
      const date = event.ts.slice(0, 10)
      const entry = timelineMap.get(date) ?? { date, calls: 0, errors: 0 }
      entry.calls += 1
      if (event.status === 'error') entry.errors += 1
      timelineMap.set(date, entry)
    }
    const timeline = [...timelineMap.values()].sort((a, b) => a.date.localeCompare(b.date))

    const slowest = calls
      .filter((event) => typeof event.durationMs === 'number')
      .sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0))
      .slice(0, 5)
      .map((event) => ({ tool: event.tool ?? 'unknown', durationMs: event.durationMs ?? 0, ts: event.ts, sessionId: event.sessionId }))

    const expensive = calls
      .filter((event) => tokensOf(event) > 0)
      .sort((a, b) => tokensOf(b) - tokensOf(a))
      .slice(0, 5)
      .map((event) => ({
        tool: event.tool ?? 'unknown',
        tokens: tokensOf(event),
        chars: event.outputChars ?? 0,
        ts: event.ts,
        sessionId: event.sessionId,
      }))

    const duplicateMap = new Map<string, { tool: string; args: string; count: number; tokens: number }>()
    for (const event of calls) {
      const tool = event.tool ?? 'unknown'
      const args = event.args ?? ''
      const key = `${tool}\u0000${args}`
      const entry = duplicateMap.get(key) ?? { tool, args, count: 0, tokens: 0 }
      entry.count += 1
      entry.tokens += tokensOf(event)
      duplicateMap.set(key, entry)
    }
    const duplicates = [...duplicateMap.values()]
      .filter((entry) => entry.count > 1)
      .map((entry) => ({ ...entry, saving: Math.round((entry.tokens * (entry.count - 1)) / entry.count) }))
      .sort((a, b) => b.saving - a.saving)
      .slice(0, 5)

    const sessionids = sessions.map((session) => session.sessionId)
    const covered = sessionids.filter((sessionId) => handoverSessions.has(sessionId))
    const missing = sessionids.filter((sessionId) => !handoverSessions.has(sessionId))

    const errorRate = calls.length === 0 ? 0 : errors.length / calls.length
    const totalMs = durations.reduce((sum, value) => sum + value, 0)

    const insights: string[] = []
    if (calls.length === 0) {
      insights.push('No tool calls recorded yet. Start the MCP server and work, or POST an event to /api/traces.')
    } else {
      insights.push(
        `${calls.length} recorded call${calls.length === 1 ? '' : 's'} across ${sessions.length} session${sessions.length === 1 ? '' : 's'}; ${errors.length} failed (${(errorRate * 100).toFixed(1)}%).`,
      )
      insights.push(
        `~${totalTokens} estimated output tokens (avg ${Math.round(totalTokens / calls.length)} per call).`,
      )
      const tokenHeavy = [...tools].filter((tool) => tool.tokens > 0).sort((a, b) => b.tokens - a.tokens)[0]
      if (tokenHeavy && totalTokens > 0) {
        insights.push(
          `${tokenHeavy.tool} accounts for ${Math.round((tokenHeavy.tokens / totalTokens) * 100)}% of them: ${tokenHeavy.tokens} tokens over ${tokenHeavy.calls} calls.`,
        )
      }
      if (duplicates.length > 0) {
        const repeated = duplicates.reduce((sum, entry) => sum + entry.count, 0)
        const saving = duplicates.reduce((sum, entry) => sum + entry.saving, 0)
        insights.push(`${repeated} calls repeated identical arguments; reusing the first answer would have saved ~${saving} tokens.`)
      }
      if (errorTokens > 0) {
        insights.push(`~${errorTokens} tokens went to failed calls.`)
      }
      const busiest = tools[0]
      if (busiest && busiest.calls > 1) {
        insights.push(`${busiest.tool} is the busiest tool: ${busiest.calls} calls, p95 ${Math.round(busiest.p95Ms)} ms.`)
      }
      const slowestTool = [...tools].filter((tool) => tool.calls >= 2).sort((a, b) => b.p95Ms - a.p95Ms)[0]
      if (slowestTool && slowestTool.p95Ms > 0) {
        insights.push(`${slowestTool.tool} is the slowest by p95: ${Math.round(slowestTool.p95Ms)} ms over ${slowestTool.calls} calls.`)
      }
      const hotspot = failures[0]
      if (hotspot) {
        insights.push(`Most failures come from ${hotspot.tool} (${hotspot.count}): ${hotspot.message.slice(0, 160)}`)
      } else {
        insights.push('No failed tool calls in this window.')
      }
      const active = sessions.filter((session) => session.active).length
      if (active > 0) insights.push(`${active} session${active === 1 ? ' is' : 's are'} active right now.`)
      if (missing.length > 0) {
        insights.push(`${missing.length} of ${sessions.length} sessions have no handover yet — open Handovers and write one before the context is gone.`)
      } else {
        insights.push('Every recorded session has a handover.')
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      window: {
        events: events.length,
        from: events.length > 0 ? events[0]!.ts : null,
        to: events.length > 0 ? events[events.length - 1]!.ts : null,
        retention: this.retention,
      },
      totals: {
        events: events.length,
        calls: calls.length,
        errors: errors.length,
        errorRate,
        averageMs: round(calls.length === 0 ? 0 : totalMs / calls.length),
        p50Ms: round(percentile(durations, 0.5)),
        p95Ms: round(percentile(durations, 0.95)),
        maxMs: durations.length === 0 ? 0 : Math.max(...durations),
        tokens: totalTokens,
        averageTokens: calls.length === 0 ? 0 : Math.round(totalTokens / calls.length),
        errorTokens,
      },
      tools,
      sessions,
      slowest,
      expensive,
      duplicates,
      failures,
      timeline,
      handovers: { sessions: sessions.length, covered: covered.length, missing },
      insights,
    }
  }
}

/** Reads a whole trace file without the store (used by tooling that only has a path). */
export async function readTraceFile(file: string): Promise<TraceEvent[]> {
  try {
    const raw = await readFile(file, 'utf8')
    return raw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .flatMap((line) => {
        try {
          const parsed: unknown = JSON.parse(line)
          return isTraceEvent(parsed) ? [parsed] : []
        } catch {
          return []
        }
      })
  } catch {
    return []
  }
}
