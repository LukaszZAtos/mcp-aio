import { randomBytes } from 'node:crypto'
import { appendFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { withLock } from '../lib/lock.js'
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

function parseEvents(raw: string): TraceEvent[] {
  const events: TraceEvent[] = []
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    try {
      const event = JSON.parse(line) as Partial<TraceEvent> | null
      if (!event || typeof event.id !== 'string' || typeof event.sessionId !== 'string' ||
          typeof event.agent !== 'string' || typeof event.ts !== 'string' || !Number.isFinite(Date.parse(event.ts)) ||
          !['tool', 'custom', 'session-start', 'session-end'].includes(event.kind ?? '') ||
          (event.status !== 'ok' && event.status !== 'error')) continue
      if ([event.durationMs, event.tokens, event.outputChars].some(n => n !== undefined && !Number.isFinite(n))) continue
      if ([event.error, event.tool, event.args].some(value => value !== undefined && typeof value !== 'string')) continue
      events.push(event as TraceEvent)
    } catch {
      // Preserve readable events on either side of a damaged JSONL entry.
    }
  }
  return events
}

export class TraceStore {
  private readonly filePath: string
  private pending: string[] = []
  private knownFile: { ino: number; size: number; mtimeMs: number } | undefined
  private lineCount = 0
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
      ...(input.tokens !== undefined ? { tokens: input.tokens } : {}),
      ...(input.traceId !== undefined ? { traceId: input.traceId } : {}),
      ...(input.meta !== undefined ? { meta: input.meta } : {}),
    }

    // Snapshot mutable metadata before returning the event to the caller.
    try {
      this.pending.push(JSON.stringify(event))
    } catch {
      // Circular references or BigInt in optional metadata must not break the traced action.
      event.meta = { serializationFailed: true }
      this.pending.push(JSON.stringify(event))
    }
    if (this.pending.length === 1) {
      this.writeQueue = this.writeQueue.then(async () => {
        const batch = this.pending
        this.pending = []
        try {
          await this.persist(batch)
        } catch {
          this.knownFile = undefined
          // A telemetry failure must not make a completed tool call look retryable.
          console.error(`Could not save ${batch.length} MCP trace events.`)
        }
      })
    }
    return event
  }

  private async persist(batch: string[]): Promise<void> {
    await withLock(join(this.dir, '.locks'), 'events', async () => {
      const file = await stat(this.filePath).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return undefined
        throw error
      })
      let previous: string | undefined
      let separator = ''
      if (!file || file.ino !== this.knownFile?.ino ||
          file.size !== this.knownFile.size || file.mtimeMs !== this.knownFile.mtimeMs) {
        previous = (await readTextFile(this.filePath)) ?? ''
        this.lineCount = previous.split('\n').filter(Boolean).length
        // An interrupted append must not swallow the next complete event.
        if (previous && !previous.endsWith('\n')) separator = '\n'
      }

      // Amortize compaction, keeping at most 25% headroom on disk.
      if (this.lineCount + batch.length > this.retention * 1.25) {
        const existing = batch.length >= this.retention
          ? []
          : parseEvents(previous ?? await readTextFile(this.filePath) ?? '').map(event => JSON.stringify(event))
        const kept = existing.concat(batch).slice(-this.retention)
        const content = kept.join('\n') + '\n'
        await writeFileAtomic(this.filePath, content)
        this.lineCount = kept.length
      } else {
        const content = separator + batch.join('\n') + '\n'
        await appendFile(this.filePath, content, 'utf8')
        this.lineCount += batch.length
      }
      this.knownFile = await stat(this.filePath)
    })
  }

  async waitForPending(): Promise<void> {
    let pending: Promise<void>
    do {
      pending = this.writeQueue
      await pending
    } while (pending !== this.writeQueue)
  }

  private async loadAll(): Promise<TraceEvent[]> {
    await this.waitForPending()
    const raw = await readTextFile(this.filePath)
    return raw ? parseEvents(raw).slice(-this.retention) : []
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
    const limit = Math.trunc(filter.limit ?? 200)
    if (!Number.isFinite(limit) || limit <= 0) return []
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
    const errors = toolEvents.filter((e) => e.status === 'error').length
    const totalTokens = toolEvents.reduce((sum, e) => sum + (e.tokens ?? 0), 0)
    const errorTokens = toolEvents.filter((e) => e.status === 'error').reduce((sum, e) => sum + (e.tokens ?? 0), 0)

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
        const errs = list.filter((x) => x.status === 'error').length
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
      },
      tools,
      sessions,
      duplicates,
      failures,
      insights,
    }
  }
}
