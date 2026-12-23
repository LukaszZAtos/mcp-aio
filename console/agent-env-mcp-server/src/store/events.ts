/**
 * R89: durable event log for the Events extension (SEP-3415,
 * `io.modelcontextprotocol/events`).
 *
 * One bounded JSON file under `$AGENT_ENV_HOME/events/` holds a monotonic
 * sequence and the recent events. Events are lightweight triage records: a
 * name, a timestamp, the owning token id, a short data object and a one-line
 * description. Free text is redacted and shortened before it reaches the
 * file. The buffer has a TTL and an entry cap, and writes are atomic under a
 * lock, so a crash never leaves half a record.
 */
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { redactText } from '../lib/redact.js'

export const EVENT_NAMES = [
  'feedback.created',
  'task.finished',
  'artifact.created',
  'artifact.deleted',
  'file.changed',
  'skill.promoted',
  // R223 (G4): optional operator alert types. They fire only for tokens with
  // a per-token budget or when an SLO alert changes severity.
  'budget.warning',
  'budget.exceeded',
  'slo.warning',
  'slo.critical',
  // R402: out-of-band approval lifecycle for human-in-the-loop agents.
  'approval.requested',
  'approval.decided',
  // Round 43: memory note changes, scoped by key namespace profile.
  'memory.changed',
] as const

export type EventName = (typeof EVENT_NAMES)[number]

export const DEFAULT_EVENTS_TTL_MS = 24 * 3600_000
export const DEFAULT_EVENTS_MAX_ENTRIES = 500
export const DEFAULT_EVENTS_MAX_BYTES = 512 * 1024

export interface EventRecord {
  id: string
  seq: number
  name: EventName
  ts: string
  /** Token that owns the event; null marks a shared system event. */
  ownerId: string | null
  data: Record<string, unknown>
  description: string
}

export interface EventStoreOptions {
  ttlMs?: number
  maxEntries?: number
  maxBytes?: number
  now?: () => number
}

export interface EventAccess {
  ownerId?: string | null
  operator?: boolean
}

export interface EventRecordInput {
  name: EventName
  ownerId?: string | null
  data?: Record<string, unknown>
  ts?: string
}

export interface EventListQuery {
  access: EventAccess
  /** Match one event name (the type filter). */
  name?: EventName
  /** Keep events at or after this ISO timestamp (a `since` filter). */
  since?: string
  /** Opaque client cursor; null means "start from now" unless `since` is set. */
  cursor?: string | null
  limit?: number
  /** Optional filter on the event data, applied per name. */
  filter?: (event: EventRecord) => boolean
}

export interface EventListPage {
  events: EventRecord[]
  cursor: string
  hasMore: boolean
  truncated: boolean
  total: number
}

export interface WatchSnapshot {
  exists: boolean
  sizeBytes: number
  sha256Prefix: string
}

interface EventLogFile {
  version: 1
  nextSeq: number
  events: EventRecord[]
}

interface WatchFile {
  version: 1
  watches: Record<string, WatchSnapshot>
}

function isEventLogFile(value: unknown): value is EventLogFile {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray((value as Partial<EventLogFile>).events)
}

function isWatchFile(value: unknown): value is WatchFile {
  const watches = (value as Partial<WatchFile> | null)?.watches
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Boolean(watches) && typeof watches === 'object' && !Array.isArray(watches)
}

function envInt(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export function encodeEventCursor(seq: number): string {
  return Buffer.from(JSON.stringify({ v: 1, seq }), 'utf8').toString('base64url')
}

export function decodeEventCursor(raw: string): number | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Record<string, unknown>
    if (parsed.v === 1 && typeof parsed.seq === 'number' && Number.isInteger(parsed.seq) && parsed.seq >= 0) {
      return parsed.seq
    }
  } catch {
    // A malformed cursor is rejected by the caller.
  }
  return null
}

function shorten(value: string, max = 160): string {
  const clean = redactText(value).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return Array.from(clean).slice(0, max).join('')
}

/** Redact and bound event data. Events never carry free-form payloads. */
export function sanitizeEventData(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return shorten(value, 200)
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value
  if (depth >= 2) return undefined
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => sanitizeEventData(item, depth + 1)).filter((item) => item !== undefined)
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(0, 20)) {
      if (key === 'message' || key === 'intent' || key === 'content' || key === 'text' || key === 'secret' || key === 'token') continue
      const clean = sanitizeEventData(entry, depth + 1)
      if (clean !== undefined) out[key] = clean
    }
    return out
  }
  return undefined
}

/** Shared `arguments` filter for poll, stream and webhook subscriptions. */
export function eventArgumentsFilter(name: EventName, args: Record<string, unknown>): (event: EventRecord) => boolean {
  const str = (key: string): string | undefined => {
    const value = args[key]
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
  }
  const tool = str('tool')
  if (name === 'feedback.created') {
    const type = str('type')
    return (event) => (!type || event.data.feedbackType === type) && (!tool || event.data.tool === tool)
  }
  if (name === 'task.finished' || name === 'approval.requested' || name === 'approval.decided') {
    const status = str('status')
    return (event) => (!tool || event.data.tool === tool) && (!status || event.data.status === status)
  }
  if (name === 'artifact.created' || name === 'artifact.deleted') {
    return (event) => !tool || event.data.tool === tool
  }
  if (name === 'memory.changed') {
    const profile = str('profile')
    const key = str('key')
    const action = str('action')
    return (event) =>
      (!profile || event.data.profile === profile) &&
      (!key || event.data.key === key) &&
      (!action || event.data.action === action)
  }
  if (name === 'budget.warning' || name === 'budget.exceeded') {
    const tokenRef = str('tokenRef')
    const period = str('period')
    return (event) =>
      (!tokenRef || event.data.tokenRef === tokenRef) && (!period || event.data.period === period)
  }
  if (name === 'slo.warning' || name === 'slo.critical') {
    const metric = str('metric')
    const code = str('code')
    const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [])
    return (event) =>
      (!metric || list(event.data.metrics).includes(metric)) &&
      (!code || list(event.data.codes).includes(code))
  }
  return () => true
}

export function describeEvent(name: EventName, data: Record<string, unknown>): string {
  const text = (key: string): string => (typeof data[key] === 'string' ? shorten(data[key] as string, 80) : '')
  switch (name) {
    case 'feedback.created':
      return `New feedback report${text('feedbackId') ? ` ${text('feedbackId')}` : ''} of type ${text('feedbackType') || 'other'}${text('tool') ? ` about ${text('tool')}` : ''}.`
    case 'task.finished':
      return `Task${text('taskId') ? ` ${text('taskId')}` : ''}${text('tool') ? ` (${text('tool')})` : ''} finished with status ${text('status') || 'unknown'}.`
    case 'artifact.created':
      return `Artifact${text('artifactId') ? ` ${text('artifactId')}` : ''}${text('tool') ? ` from ${text('tool')}` : ''} was stored.`
    case 'artifact.deleted':
      return `Artifact${text('artifactId') ? ` ${text('artifactId')}` : ''} was deleted.`
    case 'file.changed':
      return `Watched file${text('path') ? ` ${text('path')}` : ''} was ${text('change') || 'changed'}.`
    case 'skill.promoted':
      return `Skill${text('slug') ? ` ${text('slug')}` : ''} was promoted.`
    case 'budget.warning':
      return `Token budget warning for ${text('tokenRef') || 'a token'} (${text('period') || 'day'}): ${text('state') || 'warning'} at ${typeof data.usedPct === 'number' ? data.usedPct : 0}%${text('detail') ? `; ${text('detail')}` : ''}.`
    case 'budget.exceeded':
      return `Token budget exceeded for ${text('tokenRef') || 'a token'} (${text('period') || 'day'})${text('detail') ? `: ${text('detail')}` : '.'}`
    case 'slo.warning':
    case 'slo.critical':
      return `SLO alert change (${name === 'slo.critical' ? 'critical' : 'warning'}): ${typeof data.changed === 'number' ? data.changed : 0} change(s)${text('detail') ? `; ${text('detail')}` : ''}.`
    case 'approval.requested':
      return `Out-of-band approval${text('approvalId') ? ` ${text('approvalId')}` : ''}${text('tool') ? ` for ${text('tool')}` : ''} is pending.`
    case 'approval.decided':
      return `Out-of-band approval${text('approvalId') ? ` ${text('approvalId')}` : ''}${text('tool') ? ` for ${text('tool')}` : ''} was ${text('status') || 'decided'}.`
    case 'memory.changed':
      return `Memory note${text('key') ? ` ${text('key')}` : ''} in profile ${text('profile') || 'root'} was ${text('action') || 'changed'}.`
    default:
      return 'Event.'
  }
}

export class EventStore {
  readonly dir: string
  readonly filePath: string
  readonly watchPath: string
  readonly lockDir: string
  readonly ttlMs: number
  readonly maxEntries: number
  readonly maxBytes: number
  readonly now: () => number
  /** R92: open events/stream subscriptions per owner and in total. */
  private readonly activeStreams = new Map<string, number>()
  private activeStreamTotal = 0
  /** R97: change listeners for notifications/events/list_changed, per token id. */
  private readonly listChangedListeners = new Set<(ownerId: string, change: { reason: string; subscriptionId: string; name: string }) => void>()

  constructor(dir: string, options: EventStoreOptions = {}) {
    this.dir = dir
    this.filePath = join(dir, 'events.json')
    this.watchPath = join(dir, 'watches.json')
    this.lockDir = join(dir, '.locks')
    this.ttlMs = Math.max(1, options.ttlMs ?? envInt('AGENT_ENV_EVENTS_TTL_MS', DEFAULT_EVENTS_TTL_MS))
    this.maxEntries = Math.max(1, options.maxEntries ?? envInt('AGENT_ENV_EVENTS_MAX_ENTRIES', DEFAULT_EVENTS_MAX_ENTRIES))
    this.maxBytes = Math.max(1_024, options.maxBytes ?? envInt('AGENT_ENV_EVENTS_MAX_BYTES', DEFAULT_EVENTS_MAX_BYTES))
    this.now = options.now ?? (() => Date.now())
  }

  async init(): Promise<void> {
    await ensureDir(this.dir)
    await readJsonStateFile(this.filePath, { store: 'events', validate: isEventLogFile })
    await readJsonStateFile(this.watchPath, { store: 'events-watches', validate: isWatchFile })
  }

  /** Reserves one stream slot for a token; returns the reason when full. */
  tryAcquireStream(ownerKey: string, maxPerToken: number, maxTotal: number): { ok: true } | { ok: false; reason: 'token' | 'total'; limit: number } {
    const current = this.activeStreams.get(ownerKey) ?? 0
    if (current >= maxPerToken) return { ok: false, reason: 'token', limit: maxPerToken }
    if (this.activeStreamTotal >= maxTotal) return { ok: false, reason: 'total', limit: maxTotal }
    this.activeStreams.set(ownerKey, current + 1)
    this.activeStreamTotal += 1
    return { ok: true }
  }

  releaseStream(ownerKey: string): void {
    const current = this.activeStreams.get(ownerKey) ?? 0
    if (current <= 1) this.activeStreams.delete(ownerKey)
    else this.activeStreams.set(ownerKey, current - 1)
    this.activeStreamTotal = Math.max(0, this.activeStreamTotal - 1)
  }

  activeStreamCount(): number {
    return this.activeStreamTotal
  }

  /** Subscribes to webhook subscription changes; returns an unsubscribe function. */
  onListChanged(listener: (ownerId: string, change: { reason: string; subscriptionId: string; name: string }) => void): () => void {
    this.listChangedListeners.add(listener)
    return () => {
      this.listChangedListeners.delete(listener)
    }
  }

  emitListChanged(ownerId: string, change: { reason: string; subscriptionId: string; name: string }): void {
    for (const listener of [...this.listChangedListeners]) {
      try {
        listener(ownerId, change)
      } catch {
        // A closed stream must not break another listener.
      }
    }
  }

  private async readLog(): Promise<EventLogFile> {
    const read = await readJsonStateFile(this.filePath, { store: 'events', validate: isEventLogFile })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, nextSeq: 1, events: [] }
    const parsed = read.value as EventLogFile
    const events = parsed.events.filter((event): event is EventRecord => {
      if (!event || typeof event !== 'object') return false
      const item = event as Partial<EventRecord>
      return typeof item.id === 'string' && typeof item.seq === 'number' &&
        typeof item.name === 'string' && typeof item.ts === 'string' &&
        typeof item.description === 'string' &&
        (item.ownerId === null || typeof item.ownerId === 'string') &&
        Boolean(item.data) && typeof item.data === 'object'
    })
    const nextFromEvents = events.reduce((max, event) => Math.max(max, event.seq + 1), 1)
    const nextSeq = typeof parsed.nextSeq === 'number' && Number.isFinite(parsed.nextSeq)
      ? Math.max(parsed.nextSeq, nextFromEvents)
      : nextFromEvents
    return { version: 1, nextSeq, events: events.sort((a, b) => a.seq - b.seq) }
  }

  private prune(log: EventLogFile, now: number): EventLogFile {
    let events = log.events.filter((event) => {
      const ts = Date.parse(event.ts)
      return Number.isFinite(ts) && ts >= now - this.ttlMs
    })
    const bytesOf = (list: EventRecord[]): number => Buffer.byteLength(JSON.stringify(list), 'utf8')
    while (events.length > this.maxEntries || (events.length > 1 && bytesOf(events) > this.maxBytes)) {
      events = events.slice(1)
    }
    return { ...log, events }
  }

  async record(input: EventRecordInput): Promise<EventRecord> {
    await this.init()
    const ts = input.ts ?? new Date(this.now()).toISOString()
    const data = (sanitizeEventData(input.data ?? {}) as Record<string, unknown>) ?? {}
    const record: EventRecord = {
      id: '',
      seq: 0,
      name: input.name,
      ts,
      ownerId: input.ownerId ?? null,
      data,
      description: shorten(describeEvent(input.name, data), 240),
    }
    return withLock(this.lockDir, 'events', async () => {
      const log = this.prune(await this.readLog(), Date.parse(ts) || this.now())
      record.seq = log.nextSeq
      record.id = `evt_${record.seq.toString(36)}_${randomBytes(4).toString('hex')}`
      const next = this.prune({ ...log, nextSeq: log.nextSeq + 1, events: [...log.events, record] }, this.now())
      await writeFileAtomic(this.filePath, `${JSON.stringify(next)}\n`)
      return record
    })
  }

  private visible(event: EventRecord, access: EventAccess): boolean {
    if (access.operator) return true
    if (event.ownerId === null) return true
    return Boolean(access.ownerId) && event.ownerId === access.ownerId
  }

  /** Current sequence position, used for `cursor: null` ("start from now"). */
  async latestCursor(): Promise<string> {
    return withLock(this.lockDir, 'events', async () => {
      const log = this.prune(await this.readLog(), this.now())
      return encodeEventCursor(log.nextSeq - 1)
    })
  }

  async list(query: EventListQuery): Promise<EventListPage> {
    const now = this.now()
    const limit = Math.min(Math.max(query.limit ?? 20, 1), 100)
    const sinceMs = query.since ? Date.parse(query.since) : null
    const explicitSince = sinceMs !== null && Number.isFinite(sinceMs)
    const cursorSeq = query.cursor ? decodeEventCursor(query.cursor) : null
    return withLock(this.lockDir, 'events', async () => {
      const log = this.prune(await this.readLog(), now)
      const latestSeq = log.nextSeq - 1
      const oldestSeq = log.events.length > 0 ? log.events[0]!.seq : latestSeq + 1
      // cursor null means "start from now"; an explicit `since` replays the
      // retained window from that time instead.
      const fromSeq = query.cursor === null || query.cursor === undefined
        ? explicitSince ? 0 : latestSeq
        : cursorSeq ?? latestSeq
      const skipped = log.events.length > 0 && fromSeq < oldestSeq - 1 && !explicitSince
      const matching = log.events.filter((event) => {
        if (event.seq <= fromSeq) return false
        if (!this.visible(event, query.access)) return false
        if (query.name && event.name !== query.name) return false
        if (explicitSince && Date.parse(event.ts) < (sinceMs as number)) return false
        if (query.filter && !query.filter(event)) return false
        return true
      })
      const page = matching.slice(0, limit)
      const hasMore = matching.length > limit
      const lastSeq = page.length > 0 ? page[page.length - 1]!.seq : latestSeq
      const cursorSeqOut = hasMore ? lastSeq : Math.max(lastSeq, fromSeq)
      return {
        events: page,
        cursor: encodeEventCursor(cursorSeqOut),
        hasMore,
        truncated: skipped,
        total: matching.length,
      }
    })
  }

  private async readWatches(): Promise<WatchFile> {
    const read = await readJsonStateFile(this.watchPath, { store: 'events-watches', validate: isWatchFile })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, watches: {} }
    const parsed = read.value as WatchFile
    return { version: 1, watches: parsed.watches }
  }

  async getWatch(key: string): Promise<WatchSnapshot | null> {
    return withLock(this.lockDir, 'events', async () => {
      const watch = (await this.readWatches()).watches[key]
      return watch && typeof watch === 'object' ? watch : null
    })
  }

  async setWatch(key: string, snapshot: WatchSnapshot, replaceKeyPrefix?: string): Promise<void> {
    await this.init()
    await withLock(this.lockDir, 'events', async () => {
      const file = await this.readWatches()
      if (replaceKeyPrefix) {
        for (const existing of Object.keys(file.watches)) {
          if (existing.startsWith(replaceKeyPrefix)) delete file.watches[existing]
        }
      }
      file.watches[key] = snapshot
      const keys = Object.keys(file.watches)
      if (keys.length > 500) for (const old of keys.slice(0, keys.length - 500)) delete file.watches[old]
      await writeFileAtomic(this.watchPath, `${JSON.stringify(file)}\n`)
    })
  }
}
