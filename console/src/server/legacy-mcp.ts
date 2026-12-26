import { randomBytes } from 'node:crypto'
import type { EventStore, EventId, JSONRPCMessage, StreamId } from '@modelcontextprotocol/server'

/**
 * In-memory state for the legacy 2025-era Streamable HTTP sessions.
 *
 * Everything here lives in the process memory. It is not shared between
 * replicas: a resume or cancel request that lands on another replica gets the
 * same clean error as an expired buffer.
 */
export interface LegacyMcpLimits {
  /** Idle session lifetime before the session and its stream buffer are dropped. */
  sessionTtlMs: number
  /** Hard cap on live legacy sessions; the oldest one of the same caller is evicted. */
  maxSessions: number
  /** Hard cap on live legacy sessions per caller token (R506); over it gets 429 SESSION_LIMIT. */
  maxSessionsPerCaller: number
  /** Time a stored SSE event can be replayed with Last-Event-ID. */
  eventTtlMs: number
  /** Hard cap on stored SSE events across all legacy sessions. */
  maxEvents: number
  /** Hard cap on stored SSE events per legacy session (R508); oldest event of that session goes first. */
  maxEventsPerSession: number
  /** Hard cap on stored SSE events per caller token (R511); that caller's oldest events go first. */
  maxEventsPerCaller: number
  /** Hard cap on stored SSE event payload bytes across all legacy sessions. */
  maxEventBytes: number
  /** Hard cap on stored SSE event payload bytes per legacy session (R510); oldest event of that session goes first. */
  maxEventBytesPerSession: number
  /** Hard cap on stored SSE event payload bytes per caller token (R511); that caller's oldest events go first. */
  maxEventBytesPerCaller: number
  /** Hard cap on tracked in-flight legacy requests (cancellation table). */
  maxInFlight: number
  /** Hard cap on tracked in-flight legacy requests per caller token (R507); over it gets 429 IN_FLIGHT_LIMIT. */
  maxInFlightPerCaller: number
}

export const DEFAULT_LEGACY_MCP_LIMITS: LegacyMcpLimits = {
  sessionTtlMs: 10 * 60_000,
  maxSessions: 100,
  maxSessionsPerCaller: 20,
  eventTtlMs: 5 * 60_000,
  maxEvents: 2_000,
  maxEventsPerSession: 50,
  maxEventsPerCaller: 1_000,
  maxEventBytes: 4 * 1024 * 1024,
  maxEventBytesPerSession: 512 * 1024,
  maxEventBytesPerCaller: 2 * 1024 * 1024,
  maxInFlight: 1_000,
  maxInFlightPerCaller: 100,
}

interface StoredEvent {
  id: EventId
  seq: number
  sessionId: string
  streamId: StreamId
  message: JSONRPCMessage
  bytes: number
  createdAt: number
}

export interface LegacyEventBufferStats {
  events: number
  eventBytes: number
  maxEvents: number
  maxEventsPerSession: number
  maxEventsPerCaller: number
  maxEventBytes: number
  maxEventBytesPerSession: number
  maxEventBytesPerCaller: number
  eventTtlMs: number
}

/**
 * Bounded, expiring in-memory event store for SSE resumption.
 * Events are kept in insertion order (increasing seq), so pruning always drops
 * the oldest record first; no timer is required for correctness because every
 * read and write prunes first.
 */
export class LegacyEventBuffer {
  private readonly events = new Map<EventId, StoredEvent>()
  private readonly sessionOwners = new Map<string, string>()
  private eventBytes = 0
  private seq = 0

  constructor(private readonly limits: LegacyMcpLimits) {}

  private pruneAt(now: number): void {
    for (const [id, event] of this.events) {
      if (now - event.createdAt <= this.limits.eventTtlMs) break
      this.events.delete(id)
      this.eventBytes -= event.bytes
    }
    while (
      this.events.size > this.limits.maxEvents ||
      this.eventBytes > this.limits.maxEventBytes
    ) {
      const oldest = this.events.keys().next().value
      if (oldest === undefined) break
      const event = this.events.get(oldest)
      this.events.delete(oldest)
      if (event) this.eventBytes -= event.bytes
    }
  }

  prune(now = Date.now()): void {
    this.pruneAt(now)
  }

  store(sessionId: string, streamId: StreamId, message: JSONRPCMessage): EventId {
    const now = Date.now()
    this.pruneAt(now)
    this.seq += 1
    const id = `mcp_${this.seq.toString(36)}_${randomBytes(4).toString('hex')}`
    let serialized = ''
    try {
      serialized = JSON.stringify(message) ?? ''
    } catch {
      serialized = ''
    }
    const bytes = Buffer.byteLength(serialized, 'utf8') + 96
    // A single oversized event is not kept (the id is still emitted so the
    // stream stays well-formed); a resume after it fails with a clean 400.
    if (bytes > Math.min(this.limits.maxEventBytes, this.limits.maxEventBytesPerSession)) return id
    this.events.set(id, { id, seq: this.seq, sessionId, streamId, message, bytes, createdAt: now })
    this.eventBytes += bytes
    // Trim the storing session's own events, then the rest of that caller's
    // events, before the global prune, so a new event can never push out
    // another session's or another caller's replay point through a global cap.
    this.pruneSessionEvents(sessionId)
    const ownerKey = this.sessionOwners.get(sessionId)
    if (ownerKey !== undefined) this.pruneCallerEvents(ownerKey)
    this.pruneAt(now)
    return id
  }

  private pruneCallerEvents(ownerKey: string): void {
    let callerCount = 0
    let callerBytes = 0
    for (const event of this.events.values()) {
      if (this.sessionOwners.get(event.sessionId) !== ownerKey) continue
      callerCount += 1
      callerBytes += event.bytes
    }
    for (const [id, event] of this.events) {
      if (callerCount <= this.limits.maxEventsPerCaller && callerBytes <= this.limits.maxEventBytesPerCaller) break
      if (this.sessionOwners.get(event.sessionId) !== ownerKey) continue
      this.events.delete(id)
      this.eventBytes -= event.bytes
      callerCount -= 1
      callerBytes -= event.bytes
    }
  }

  private pruneSessionEvents(sessionId: string): void {
    let ownCount = 0
    let ownBytes = 0
    for (const event of this.events.values()) {
      if (event.sessionId !== sessionId) continue
      ownCount += 1
      ownBytes += event.bytes
    }
    for (const [id, event] of this.events) {
      if (ownCount <= this.limits.maxEventsPerSession && ownBytes <= this.limits.maxEventBytesPerSession) break
      if (event.sessionId !== sessionId) continue
      this.events.delete(id)
      this.eventBytes -= event.bytes
      ownCount -= 1
      ownBytes -= event.bytes
    }
  }

  hasEvent(sessionId: string, eventId: EventId): boolean {
    this.pruneAt(Date.now())
    const event = this.events.get(eventId)
    return event !== undefined && event.sessionId === sessionId
  }

  getStreamId(sessionId: string, eventId: EventId): StreamId | undefined {
    this.pruneAt(Date.now())
    const event = this.events.get(eventId)
    return event && event.sessionId === sessionId ? event.streamId : undefined
  }

  eventsAfter(sessionId: string, lastEventId: EventId): { streamId: StreamId; events: StoredEvent[] } | null {
    this.pruneAt(Date.now())
    const last = this.events.get(lastEventId)
    if (!last || last.sessionId !== sessionId) return null
    const events: StoredEvent[] = []
    for (const event of this.events.values()) {
      if (event.sessionId === sessionId && event.streamId === last.streamId && event.seq > last.seq) {
        events.push(event)
      }
    }
    return { streamId: last.streamId, events }
  }

  removeSession(sessionId: string): void {
    this.sessionOwners.delete(sessionId)
    for (const [id, event] of this.events) {
      if (event.sessionId === sessionId) {
        this.events.delete(id)
        this.eventBytes -= event.bytes
      }
    }
  }

  clear(): void {
    this.events.clear()
    this.sessionOwners.clear()
    this.eventBytes = 0
  }

  stats(): LegacyEventBufferStats {
    this.pruneAt(Date.now())
    return {
      events: this.events.size,
      eventBytes: this.eventBytes,
      maxEvents: this.limits.maxEvents,
      maxEventsPerSession: this.limits.maxEventsPerSession,
      maxEventsPerCaller: this.limits.maxEventsPerCaller,
      maxEventBytes: this.limits.maxEventBytes,
      maxEventBytesPerSession: this.limits.maxEventBytesPerSession,
      maxEventBytesPerCaller: this.limits.maxEventBytesPerCaller,
      eventTtlMs: this.limits.eventTtlMs,
    }
  }

  /** Per-session EventStore view handed to the SDK HTTP transport. */
  view(sessionId: string, ownerKey?: string): EventStore {
    if (ownerKey !== undefined) this.sessionOwners.set(sessionId, ownerKey)
    return {
      storeEvent: async (streamId, message) => this.store(sessionId, streamId, message),
      getStreamIdForEventId: async (eventId) => this.getStreamId(sessionId, eventId),
      replayEventsAfter: async (lastEventId, { send }) => {
        const replay = this.eventsAfter(sessionId, lastEventId)
        if (!replay) throw new Error('Event buffer expired or unknown Last-Event-ID')
        for (const event of replay.events) {
          await send(event.id, event.message)
        }
        return replay.streamId
      },
    }
  }
}
