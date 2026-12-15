import { randomBytes } from 'node:crypto'
import { appendFile } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'

export interface TraceEvent {
  id: string
  ts: string
  sessionId: string
  agent: string
  kind: 'session-start' | 'session-end' | 'tool' | 'custom'
  tool?: string
  status: 'ok' | 'error'
  durationMs?: number
  args?: string
  error?: string
  outputChars?: number
  /** UTF-8 byte size of the text result (R8d OTel span attribute). */
  outputBytes?: number
  tokens?: number
  /** The 32 hex trace id this call ran under (roadmap P7). */
  traceId?: string
  meta?: Record<string, unknown>
}

export interface TraceReadFilter {
  sessionId?: string
  tool?: string
  status?: 'ok' | 'error'
  traceId?: string
  limit?: number
}

export interface TraceSummary {
  events: number
  sessions: number
  lastAt: string | null
  errors: number
}

export interface TraceAnalysis {
  generatedAt: string
  totals: {
    events: number
    calls: number
    errors: number
    errorRate: number
    averageMs: number
    p50Ms: number
    p95Ms: number
    maxMs: number
    tokens: number
    averageTokens: number
    errorTokens: number
    /** R8c resilience metrics, derived from trace event `meta`. */
    timeouts: number
    retries: number
    circuitOpens: number
    circuitBlocked: number
    idempotentReplays: number
  }
  tools: Array<{
    tool: string
    calls: number
    errors: number
    errorRate: number
    p50Ms: number
    p95Ms: number
    tokens: number
    averageTokens: number
    /** R8c resilience metrics per tool. */
    timeouts: number
    retries: number
    circuitOpens: number
    circuitBlocked: number
    idempotentReplays: number
  }>
  sessions: Array<{
    sessionId: string
    agent: string
    startedAt: string
    endedAt: string | null
    calls: number
    errors: number
    durationMs: number
    active: boolean
    tokens: number
  }>
  duplicates: Array<{
    tool: string
    args: string
    count: number
    tokens: number
    saving: number
  }>
  failures: Array<{
    tool: string
    count: number
    message: string
    lastAt: string
  }>
  insights: string[]
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round(sorted[idx] ?? 0)
}

export class TraceStore {
  private readonly filePath: string
  private writeQueue: Promise<void> = Promise.resolve()

  constructor(
    private readonly dir: string,
    private readonly retention = 4000,
  ) {
    this.filePath = join(dir, 'events.jsonl')
  }

  async init(): Promise<void> {
    await ensureDir(this.dir)
  }

  record(input: Omit<TraceEvent, 'id' | 'ts'> & { id?: string; ts?: string }): TraceEvent {
    const event: TraceEvent = {
      id: input.id ?? `trc_${randomBytes(5).toString('hex')}`,
      ts: input.ts ?? new Date().toISOString(),
      sessionId: input.sessionId,
      agent: input.agent,
      kind: input.kind,
      status: input.status,
      ...(input.tool !== undefined ? { tool: input.tool } : {}),
      ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
      ...(input.args !== undefined ? { args: input.args } : {}),
      ...(input.error !== undefined ? { error: input.error } : {}),
      ...(input.outputChars !== undefined ? { outputChars: input.outputChars } : {}),
      ...(input.outputBytes !== undefined ? { outputBytes: input.outputBytes } : {}),
      ...(input.tokens !== undefined ? { tokens: input.tokens } : {}),
      ...(input.traceId !== undefined ? { traceId: input.traceId } : {}),
      ...(input.meta !== undefined ? { meta: input.meta } : {}),
    }

    this.writeQueue = this.writeQueue
      .catch(() => {})
      .then(async () => {
        await ensureDir(this.dir)
        await appendFile(this.filePath, `${JSON.stringify(event)}\n`, 'utf8')
      })

    return event
  }

  async waitForPending(): Promise<void> {
    await this.writeQueue.catch(() => {})
  }

  private async loadAll(): Promise<TraceEvent[]> {
    await this.waitForPending()
    const raw = await readTextFile(this.filePath)
    if (!raw) return []
    const events: TraceEvent[] = []
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        events.push(JSON.parse(trimmed) as TraceEvent)
      } catch {
        // skip malformed line
      }
    }
    if (events.length > this.retention * 1.25) {
      const kept = events.slice(-this.retention)
      await writeFileAtomic(this.filePath, `${kept.map((e) => JSON.stringify(e)).join('\n')}\n`).catch(() => {})
      return kept
    }
    return events
  }

  async read(filter: TraceReadFilter = {}): Promise<TraceEvent[]> {
    const all = await this.loadAll()
    const filtered = all.filter((e) => {
      if (filter.sessionId && e.sessionId !== filter.sessionId) return false
      if (filter.tool && e.tool !== filter.tool) return false
      if (filter.status && e.status !== filter.status) return false
      if (filter.traceId && e.traceId !== filter.traceId) return false
      return true
    })
    const limit = filter.limit ?? 200
    return filtered.slice(-limit).reverse()
  }

  async summary(): Promise<TraceSummary> {
    const all = await this.loadAll()
    const sessions = new Set(all.map((e) => e.sessionId))
    const errors = all.filter((e) => e.status === 'error').length
    return {
      events: all.length,
      sessions: sessions.size,
      lastAt: all.length > 0 ? all[all.length - 1]!.ts : null,
      errors,
    }
  }

  async analyze(filter: TraceReadFilter = {}, handedOverSessions: Set<string> = new Set()): Promise<TraceAnalysis> {
    const events = (await this.read({ ...filter, limit: filter.limit ?? 1000 })).reverse()
    const toolEvents = events.filter((e) => e.kind === 'tool')
    const durations = toolEvents.map((e) => e.durationMs ?? 0)
    const calls = toolEvents.length
    const failureOf = (e: TraceEvent): boolean => e.status === 'error' || e.meta?.failure === true
    const isTimeoutOf = (e: TraceEvent): boolean => e.meta?.timeout === true
    const retriesOf = (e: TraceEvent): number => {
      const n = Number(e.meta?.retries ?? 0)
      return Number.isFinite(n) && n > 0 ? n : 0
    }
    const circuitOpenedOf = (e: TraceEvent): boolean => e.meta?.circuitOpened === true
    const circuitBlockedOf = (e: TraceEvent): boolean => e.meta?.circuitBlocked === true
    const idempotentReplayOf = (e: TraceEvent): boolean => e.meta?.idempotentReplay === true
    const errors = toolEvents.filter(failureOf).length
    const sum = (list: TraceEvent[], fn: (e: TraceEvent) => number): number => list.reduce((acc, e) => acc + fn(e), 0)
    const totalTokens = toolEvents.reduce((sum, e) => sum + (e.tokens ?? 0), 0)
    const errorTokens = toolEvents.filter(failureOf).reduce((s, e) => s + (e.tokens ?? 0), 0)

    const byTool = new Map<string, TraceEvent[]>()
    for (const e of toolEvents) {
      const name = e.tool ?? 'unknown'
      const arr = byTool.get(name) ?? []
      arr.push(e)
      byTool.set(name, arr)
    }

    const tools = Array.from(byTool.entries())
      .map(([tool, list]) => {
        const durs = list.map((x) => x.durationMs ?? 0)
        const errs = list.filter(failureOf).length
        const toks = list.reduce((s, x) => s + (x.tokens ?? 0), 0)
        return {
          tool,
          calls: list.length,
          errors: errs,
          errorRate: list.length > 0 ? Number((errs / list.length).toFixed(3)) : 0,
          p50Ms: percentile(durs, 50),
          p95Ms: percentile(durs, 95),
          tokens: toks,
          averageTokens: list.length > 0 ? Math.round(toks / list.length) : 0,
          timeouts: list.filter(isTimeoutOf).length,
          retries: sum(list, retriesOf),
          circuitOpens: list.filter(circuitOpenedOf).length,
          circuitBlocked: list.filter(circuitBlockedOf).length,
          idempotentReplays: list.filter(idempotentReplayOf).length,
        }
      })
      .sort((a, b) => b.calls - a.calls)

    const bySession = new Map<string, TraceEvent[]>()
    for (const e of events) {
      const arr = bySession.get(e.sessionId) ?? []
      arr.push(e)
      bySession.set(e.sessionId, arr)
    }

    const sessions = Array.from(bySession.entries())
      .map(([sessionId, list]) => {
        const first = list[0]!
        const last = list[list.length - 1]!
        const ended = list.some((x) => x.kind === 'session-end') || handedOverSessions.has(sessionId)
        const sCalls = list.filter((x) => x.kind === 'tool').length
        const sErrors = list.filter((x) => x.status === 'error').length
        const sTokens = list.reduce((s, x) => s + (x.tokens ?? 0), 0)
        const durMs = Math.max(
          list.reduce((s, x) => s + (x.durationMs ?? 0), 0),
          Math.max(0, Date.parse(last.ts) - Date.parse(first.ts)),
        )
        return {
          sessionId,
          agent: first.agent,
          startedAt: first.ts,
          endedAt: ended ? last.ts : null,
          calls: sCalls,
          errors: sErrors,
          durationMs: durMs,
          active: !ended,
          tokens: sTokens,
        }
      })
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))

    const dupMap = new Map<string, { tool: string; args: string; count: number; tokens: number }>()
    for (const e of toolEvents) {
      const key = `${e.tool ?? 'unknown'}::${e.args ?? '{}'}`
      const cur = dupMap.get(key) ?? { tool: e.tool ?? 'unknown', args: e.args ?? '{}', count: 0, tokens: 0 }
      cur.count += 1
      cur.tokens += e.tokens ?? 0
      dupMap.set(key, cur)
    }
    const duplicates = Array.from(dupMap.values())
      .filter((d) => d.count > 1)
      .map((d) => ({
        ...d,
        saving: Math.round((d.tokens / d.count) * (d.count - 1)),
      }))
      .sort((a, b) => b.saving - a.saving)
      .slice(0, 15)

    const failMap = new Map<string, { tool: string; count: number; message: string; lastAt: string }>()
    for (const e of toolEvents.filter((x) => x.status === 'error')) {
      const msg = (e.error ?? 'Unknown error').slice(0, 180)
      const key = `${e.tool ?? 'unknown'}::${msg}`
      const cur = failMap.get(key) ?? { tool: e.tool ?? 'unknown', count: 0, message: msg, lastAt: e.ts }
      cur.count += 1
      if (e.ts > cur.lastAt) cur.lastAt = e.ts
      failMap.set(key, cur)
    }
    const failures = Array.from(failMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 15)

    const insights: string[] = []
    if (errors > 0) {
      insights.push(`${errors} tool error(s) detected (${Math.round((errors / Math.max(1, calls)) * 100)}% error rate).`)
    }
    if (duplicates.length > 0) {
      const topDup = duplicates[0]!
      insights.push(`Repeated call "${topDup.tool}" (${topDup.count}x) could save ~${topDup.saving} tokens if cached.`)
    }
    if (insights.length === 0) {
      insights.push('No recurring errors or duplicate tool loops detected in the analyzed window.')
    }

    return {
      generatedAt: new Date().toISOString(),
      totals: {
        events: events.length,
        calls,
        errors,
        errorRate: calls > 0 ? Number((errors / calls).toFixed(3)) : 0,
        averageMs: calls > 0 ? Math.round(durations.reduce((s, d) => s + d, 0) / calls) : 0,
        p50Ms: percentile(durations, 50),
        p95Ms: percentile(durations, 95),
        maxMs: durations.length > 0 ? Math.max(...durations) : 0,
        tokens: totalTokens,
        averageTokens: calls > 0 ? Math.round(totalTokens / calls) : 0,
        errorTokens,
        timeouts: toolEvents.filter(isTimeoutOf).length,
        retries: sum(toolEvents, retriesOf),
        circuitOpens: toolEvents.filter(circuitOpenedOf).length,
        circuitBlocked: toolEvents.filter(circuitBlockedOf).length,
        idempotentReplays: toolEvents.filter(idempotentReplayOf).length,
      },
      tools,
      sessions,
      duplicates,
      failures,
      insights,
    }
  }
}
