/**
 * Find repeated successful tool paths in the trace log.
 *
 * A pattern is a short run of tools that appears again and again, and only with
 * events that ended `ok`: a path that mostly fails is not a procedure worth
 * copying. The evidence is the trace ids themselves, so a reader can open the
 * log and check that the pattern happened, instead of trusting a summary.
 */
import type { TraceEvent } from '../store/traces.js'

export interface MinedPattern {
  /** The tools joined with `>`, which is what a caller passes back. */
  key: string
  tools: string[]
  length: number
  /** How many times the sequence occurs in the log. */
  support: number
  sessions: string[]
  traceIds: string[]
  runIds: string[]
  firstAt: string
  lastAt: string
}

export interface MineOptions {
  minLength?: number
  maxLength?: number
  minSupport?: number
  limit?: number
  /**
   * `session` keeps a path inside one session. `timeline` walks the whole log in
   * time order, which is what the console needs: the REST API gives every tool
   * call its own session id, so a session holds one call and no path could ever
   * repeat inside one.
   */
  groupBy?: 'session' | 'timeline'
}

export interface MineResult {
  patterns: MinedPattern[]
  scannedEvents: number
  scannedSessions: number
  /** Events with a tool that ended in error, kept because they are not evidence. */
  skippedErrors: number
}

interface Bucket {
  tools: string[]
  support: number
  sessions: Set<string>
  traceIds: string[]
  runIds: Set<string>
  firstAt: string
  lastAt: string
}

/**
 * Sliding windows of length `n` over the tool events of one session, sorted by
 * time. Windows are per session: a path cannot jump from one session to
 * another, and mixing them would invent a sequence nobody ran.
 */
export function mineToolSequences(traces: TraceEvent[], options: MineOptions = {}): MineResult {
  const minLength = Math.max(2, options.minLength ?? 3)
  const maxLength = Math.max(minLength, options.maxLength ?? 5)
  const minSupport = Math.max(1, options.minSupport ?? 2)
  const limit = Math.max(1, Math.min(options.limit ?? 20, 200))

  const bySession = new Map<string, TraceEvent[]>()
  let skippedErrors = 0
  let scannedEvents = 0
  for (const trace of traces) {
    if (!trace.tool || trace.kind !== 'tool') continue
    if (trace.status !== 'ok') {
      skippedErrors += 1
      continue
    }
    scannedEvents += 1
    const list = bySession.get(trace.sessionId) ?? []
    list.push(trace)
    bySession.set(trace.sessionId, list)
  }

  const grouped: Array<[string, TraceEvent[]]> =
    options.groupBy === 'timeline'
      ? [['timeline', [...bySession.values()].flat().sort((a, b) => a.ts.localeCompare(b.ts))]]
      : [...bySession.entries()]

  const buckets = new Map<string, Bucket>()
  for (const [groupKey, events] of grouped) {
    const sorted = [...events].sort((a, b) => a.ts.localeCompare(b.ts))
    for (let length = minLength; length <= maxLength; length += 1) {
      for (let start = 0; start + length <= sorted.length; start += 1) {
        const window = sorted.slice(start, start + length)
        const tools = window.map((event) => event.tool as string)
        const key = tools.join('>')
        const bucket = buckets.get(key) ?? {
          tools,
          support: 0,
          sessions: new Set<string>(),
          traceIds: [],
          runIds: new Set<string>(),
          firstAt: window[0].ts,
          lastAt: window[window.length - 1].ts,
        }
        bucket.support += 1
        if (groupKey === 'timeline') {
          for (const event of window) bucket.sessions.add(event.sessionId)
        } else {
          bucket.sessions.add(groupKey)
        }
        for (const event of window) {
          if (!bucket.traceIds.includes(event.id)) bucket.traceIds.push(event.id)
          const runId = event.meta?.runId
          if (typeof runId === 'string') bucket.runIds.add(runId)
        }
        if (window[0].ts < bucket.firstAt) bucket.firstAt = window[0].ts
        const last = window[window.length - 1].ts
        if (last > bucket.lastAt) bucket.lastAt = last
        buckets.set(key, bucket)
      }
    }
  }

  const patterns: MinedPattern[] = [...buckets.entries()]
    .filter(([, bucket]) => bucket.support >= minSupport)
    .map(([key, bucket]) => ({
      key,
      tools: bucket.tools,
      length: bucket.tools.length,
      support: bucket.support,
      sessions: [...bucket.sessions].sort(),
      traceIds: bucket.traceIds.slice(0, 50),
      runIds: [...bucket.runIds].slice(0, 50),
      firstAt: bucket.firstAt,
      lastAt: bucket.lastAt,
    }))
    .sort((a, b) => b.support - a.support || b.length - a.length || a.key.localeCompare(b.key))
    .slice(0, limit)

  return { patterns, scannedEvents, scannedSessions: bySession.size, skippedErrors }
}
