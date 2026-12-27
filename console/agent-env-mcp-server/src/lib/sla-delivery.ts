/**
 * R529/R530: SLA escalation delivery channels, templates, deduplication, quiet
 * hours, bounded delivery history and a persistent retry queue.
 *
 * Webhook and paging channels are outbound URLs from AGENT_ENV_SLA_ROUTES.
 * Every delivery goes through fetchGuarded (SSRF checks, DNS pinning, no
 * redirects, bounded request/response bodies and a timeout). Templates use
 * `{{name}}` placeholders; unknown keys become empty and all values are
 * redacted and capped. A dedupe key (event + route + task/date + channel)
 * suppresses repeats for 24 hours. Quiet hours suppress webhook deliveries;
 * paging bypasses quiet hours.
 *
 * R530: the SLA watch no longer does one-shot HTTP attempts. It enqueues jobs
 * in a bounded queue (200 active jobs, 50 dead letters), processes a bounded
 * batch per watch, retries network/5xx/429 failures with exponential backoff
 * (1m, 2m, 4m, 8m, 16m; max 5 attempts) and moves exhausted or permanent
 * failures (SSRF block, response too large, non-429 4xx) to dead letters.
 * Operators can preview the queue and retry a job manually. State is written
 * atomically with mode 0600; public views never contain channel URLs or bodies.
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { ensureDir, writeFileAtomic } from './fsx.js'
import { withLock } from './lock.js'
import { redactText } from './redact.js'
import { isSlaQuietHour, type SlaChannel, type SlaRoute } from './sla-routing.js'
import { fetchGuarded, SsrfBlockedError, type SsrfOptions } from './ssrf.js'

export const SLA_DELIVERY_MAX_RECORDS = 200
export const SLA_DELIVERY_DEDUPE_TTL_MS = 24 * 60 * 60_000
export const SLA_DELIVERY_TIMEOUT_MS = 5_000
export const SLA_DELIVERY_MAX_REQUEST_BYTES = 16 * 1024
export const SLA_DELIVERY_MAX_RESPONSE_BYTES = 16 * 1024
export const SLA_TEMPLATE_MAX_CHARS = 4_000
export const SLA_QUEUE_MAX_JOBS = 200
export const SLA_DEAD_LETTER_MAX = 50
export const SLA_DELIVERY_MAX_ATTEMPTS = 5
export const SLA_RETRY_BASE_MS = 60_000
export const SLA_RETRY_MAX_MS = 60 * 60_000
export const SLA_QUEUE_BATCH_LIMIT = 10

export type SlaDeliveryEvent = 'sla_breached' | 'escalated_level2' | 'sla_digest'

export interface SlaTemplateData {
  event: SlaDeliveryEvent
  taskId?: string
  subject?: string
  group?: string
  team?: string
  onCall?: string
  assignee?: string
  level?: number
  target?: string
  secondLevelTarget?: string
  ageMinutes?: number
  targetMinutes?: number
  dueAt?: string
  date?: string
  openRegressions?: number
  breached?: number
  secondLevel?: number
  link?: string
}

export type SlaDeliveryOutcome =
  | 'delivered'
  | 'http_error'
  | 'suppressed_quiet_hours'
  | 'duplicate'
  | 'blocked'
  | 'network_error'
  | 'too_large'
  | 'queue_full'

export interface SlaDeliveryRecord {
  at: string
  event: SlaDeliveryEvent
  routeKey: string
  type: SlaChannel['type']
  urlHash: string
  dedupeKey: string
  outcome: SlaDeliveryOutcome
  httpStatus: number | null
  error: string | null
  taskId: string | null
  date: string | null
}

export type SlaJobStatus = 'queued' | 'dead_letter' | 'delivered'

export interface SlaQueuedJobView {
  id: string
  createdAt: string
  event: SlaDeliveryEvent
  routeKey: string
  type: SlaChannel['type']
  urlHash: string
  dedupeKey: string
  status: SlaJobStatus
  attempts: number
  maxAttempts: number
  nextAttemptAt: string
  lastAttemptAt: string | null
  lastHttpStatus: number | null
  lastOutcome: SlaDeliveryOutcome | null
  lastError: string | null
  taskId: string | null
  date: string | null
}

interface SlaStoredJob extends SlaQueuedJobView {
  url: string
  body: string
  deadLetteredAt?: string
}

export interface SlaQueueStatus {
  generatedAt: string
  counts: { queued: number; deadLetters: number; due: number }
  limits: {
    maxJobs: number
    maxDeadLetters: number
    maxAttempts: number
    batchLimit: number
    retryBaseMs: number
    retryMaxMs: number
  }
  queued: SlaQueuedJobView[]
  deadLetters: SlaQueuedJobView[]
}

interface SlaDeliveryState {
  version: 1
  deliveries: SlaDeliveryRecord[]
  dedupe: Record<string, string>
  queue: SlaStoredJob[]
  deadLetters: SlaStoredJob[]
}

export interface SlaDeliveryServiceOptions {
  timeoutMs?: number
  now?: () => number
  /** Test hook: injected SSRF resolver/transport; production uses real DNS and HTTP(S). */
  ssrf?: SsrfOptions
  maxJobs?: number
  maxDeadLetters?: number
  maxAttempts?: number
  batchLimit?: number
  retryBaseMs?: number
  retryMaxMs?: number
}

function cleanValue(value: unknown): string {
  if (value === undefined || value === null) return ''
  const text = typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''
  return redactText(text).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500)
}

/** Replace `{{name}}` placeholders with redacted, bounded values; unknown keys become empty. */
export function renderSlaTemplate(template: string, data: SlaTemplateData): string {
  const text = template.replace(/\{\{\s*([A-Za-z0-9_.-]{1,40})\s*\}\}/g, (_match, key: string) => {
    if (key === 'event') return data.event
    return cleanValue((data as unknown as Record<string, unknown>)[key])
  })
  return redactText(text).slice(0, SLA_TEMPLATE_MAX_CHARS)
}

export function defaultSlaTemplate(type: SlaChannel['type'], event: SlaDeliveryEvent): string {
  if (event === 'sla_digest') {
    return '[MCP-AIO][SLA digest] {{date}}: {{openRegressions}} open regression(s), {{breached}} breached, {{secondLevel}} at second level.'
  }
  const kind = type === 'paging' ? '[MCP-AIO][PAGE]' : '[MCP-AIO][SLA]'
  if (event === 'escalated_level2') {
    return `${kind} Level 2 escalation for {{taskId}} ({{subject}}) to {{target}} after {{ageMinutes}} min; second-level target {{secondLevelTarget}}. ${'{{link}}'}`
  }
  return `${kind} SLA breached for {{taskId}} ({{subject}}) after {{ageMinutes}} min (target {{targetMinutes}} min); on-call {{onCall}}, team {{team}}, target {{target}}. {{link}}`
}

export function buildSlaDeliveryPayload(
  channel: SlaChannel,
  event: SlaDeliveryEvent,
  routeKey: string,
  data: SlaTemplateData,
  nowMs: number,
): { text: string; body: string } {
  const template = channel.template || defaultSlaTemplate(channel.type, event)
  const rendered = renderSlaTemplate(template, data)
  const text = rendered || defaultSlaTemplate(channel.type, event).slice(0, 200)
  const safeData: Record<string, string | number | null> = {}
  for (const [key, value] of Object.entries(data).slice(0, 24)) {
    if (key === 'event') continue
    if (typeof value === 'number' && Number.isFinite(value)) safeData[key] = Math.round(value * 100) / 100
    else if (typeof value === 'string') safeData[key] = cleanValue(value)
  }
  const payload = {
    version: 1,
    source: 'mcp-aio',
    channel: channel.type,
    event,
    routeKey,
    sentAt: new Date(nowMs).toISOString(),
    title: channel.type === 'paging' ? `MCP-AIO paging: ${event}` : `MCP-AIO SLA: ${event}`,
    text,
    data: safeData,
  }
  return { text, body: JSON.stringify(payload).slice(0, SLA_DELIVERY_MAX_REQUEST_BYTES) }
}

function urlHash(url: string): string {
  return createHash('sha256').update(url, 'utf8').digest('hex').slice(0, 16)
}

export function slaDedupeKey(event: SlaDeliveryEvent, routeKey: string, data: SlaTemplateData, channel: SlaChannel): string {
  const subject = event === 'sla_digest' ? (data.date ?? 'today') : (data.taskId ?? 'unknown')
  const level = event === 'escalated_level2' ? 'level2' : event === 'sla_breached' ? 'level1' : 'digest'
  return `${event}:${level}:${routeKey}:${subject}:${channel.type}:${urlHash(channel.url)}`
}

export function slaRetryDelayMs(attempt: number, baseMs = SLA_RETRY_BASE_MS, maxMs = SLA_RETRY_MAX_MS): number {
  const safeAttempt = Math.max(1, Math.min(20, Math.trunc(attempt)))
  return Math.min(Math.max(1_000, maxMs), Math.max(1_000, baseMs) * 2 ** (safeAttempt - 1))
}

function toView(job: SlaStoredJob): SlaQueuedJobView {
  return {
    id: job.id,
    createdAt: job.createdAt,
    event: job.event,
    routeKey: job.routeKey,
    type: job.type,
    urlHash: job.urlHash,
    dedupeKey: job.dedupeKey,
    status: job.status,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    nextAttemptAt: job.nextAttemptAt,
    lastAttemptAt: job.lastAttemptAt,
    lastHttpStatus: job.lastHttpStatus,
    lastOutcome: job.lastOutcome,
    lastError: job.lastError,
    taskId: job.taskId,
    date: job.date,
  }
}

function parseJob(row: unknown): SlaStoredJob | null {
  if (!row || typeof row !== 'object') return null
  const candidate = row as Partial<SlaStoredJob>
  if (
    typeof candidate.id !== 'string' || typeof candidate.createdAt !== 'string' ||
    typeof candidate.event !== 'string' || typeof candidate.routeKey !== 'string' ||
    (candidate.type !== 'webhook' && candidate.type !== 'paging') ||
    typeof candidate.url !== 'string' || typeof candidate.body !== 'string' ||
    typeof candidate.dedupeKey !== 'string' || typeof candidate.urlHash !== 'string'
  ) return null
      const status: SlaJobStatus = candidate.status === 'dead_letter' ? 'dead_letter' : candidate.status === 'delivered' ? 'delivered' : 'queued'
  const attempts = typeof candidate.attempts === 'number' && Number.isFinite(candidate.attempts)
    ? Math.max(0, Math.trunc(candidate.attempts)) : 0
  const maxAttempts = typeof candidate.maxAttempts === 'number' && Number.isFinite(candidate.maxAttempts)
    ? Math.max(1, Math.min(20, Math.trunc(candidate.maxAttempts))) : SLA_DELIVERY_MAX_ATTEMPTS
  return {
    id: candidate.id.slice(0, 120),
    createdAt: candidate.createdAt,
    event: candidate.event as SlaDeliveryEvent,
    routeKey: candidate.routeKey,
    type: candidate.type,
    urlHash: candidate.urlHash,
    dedupeKey: candidate.dedupeKey,
    status,
    attempts,
    maxAttempts,
    nextAttemptAt: typeof candidate.nextAttemptAt === 'string' ? candidate.nextAttemptAt : candidate.createdAt,
    lastAttemptAt: typeof candidate.lastAttemptAt === 'string' ? candidate.lastAttemptAt : null,
    lastHttpStatus: typeof candidate.lastHttpStatus === 'number' && Number.isFinite(candidate.lastHttpStatus)
      ? candidate.lastHttpStatus : null,
    lastOutcome: typeof candidate.lastOutcome === 'string' ? candidate.lastOutcome as SlaDeliveryOutcome : null,
    lastError: typeof candidate.lastError === 'string' ? candidate.lastError : null,
    taskId: typeof candidate.taskId === 'string' ? candidate.taskId : null,
    date: typeof candidate.date === 'string' ? candidate.date : null,
    url: candidate.url,
    body: candidate.body,
    ...(typeof candidate.deadLetteredAt === 'string' ? { deadLetteredAt: candidate.deadLetteredAt } : {}),
  }
}

export class SlaDeliveryService {
  private readonly timeoutMs: number
  private readonly now: () => number
  private readonly ssrf: SsrfOptions
  private readonly maxJobs: number
  private readonly maxDeadLetters: number
  private readonly maxAttempts: number
  private readonly batchLimit: number
  private readonly retryBaseMs: number
  private readonly retryMaxMs: number

  constructor(readonly filePath: string, options: SlaDeliveryServiceOptions = {}) {
    this.timeoutMs = Math.max(250, Math.min(30_000, options.timeoutMs ?? SLA_DELIVERY_TIMEOUT_MS))
    this.now = options.now ?? (() => Date.now())
    this.ssrf = options.ssrf ?? {}
    this.maxJobs = Math.max(1, Math.min(2_000, Math.trunc(options.maxJobs ?? SLA_QUEUE_MAX_JOBS)))
    this.maxDeadLetters = Math.max(1, Math.min(500, Math.trunc(options.maxDeadLetters ?? SLA_DEAD_LETTER_MAX)))
    this.maxAttempts = Math.max(1, Math.min(20, Math.trunc(options.maxAttempts ?? SLA_DELIVERY_MAX_ATTEMPTS)))
    this.batchLimit = Math.max(1, Math.min(100, Math.trunc(options.batchLimit ?? SLA_QUEUE_BATCH_LIMIT)))
    this.retryBaseMs = Math.max(1_000, Math.min(24 * 60 * 60_000, Math.trunc(options.retryBaseMs ?? SLA_RETRY_BASE_MS)))
    this.retryMaxMs = Math.max(this.retryBaseMs, Math.min(24 * 60 * 60_000, Math.trunc(options.retryMaxMs ?? SLA_RETRY_MAX_MS)))
  }

  private get lockDir(): string {
    return `${dirname(this.filePath)}/.locks`
  }

  private emptyState(): SlaDeliveryState {
    return { version: 1, deliveries: [], dedupe: {}, queue: [], deadLetters: [] }
  }

  private async loadState(): Promise<SlaDeliveryState> {
    let raw: string
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch {
      return this.emptyState()
    }
    try {
      const parsed = JSON.parse(raw) as { deliveries?: unknown; dedupe?: unknown; queue?: unknown; deadLetters?: unknown }
      const deliveries = Array.isArray(parsed.deliveries)
        ? parsed.deliveries.filter((row): row is SlaDeliveryRecord =>
          Boolean(row) && typeof row === 'object' && typeof (row as SlaDeliveryRecord).at === 'string',
        ).slice(-SLA_DELIVERY_MAX_RECORDS)
        : []
      const dedupe: Record<string, string> = {}
      if (parsed.dedupe && typeof parsed.dedupe === 'object' && !Array.isArray(parsed.dedupe)) {
        for (const [key, value] of Object.entries(parsed.dedupe as Record<string, unknown>).slice(0, 500)) {
          if (typeof value === 'string') dedupe[key] = value
        }
      }
      const queue = Array.isArray(parsed.queue)
        ? parsed.queue.map(parseJob).filter((job): job is SlaStoredJob => job !== null && job.status === 'queued').slice(-this.maxJobs)
        : []
      const deadLetters = Array.isArray(parsed.deadLetters)
        ? parsed.deadLetters.map(parseJob).filter((job): job is SlaStoredJob => job !== null).slice(-this.maxDeadLetters)
        : []
      return { version: 1, deliveries, dedupe, queue, deadLetters }
    } catch {
      return this.emptyState()
    }
  }

  private prune(state: SlaDeliveryState, nowMs: number): void {
    state.deliveries = state.deliveries.slice(-SLA_DELIVERY_MAX_RECORDS)
    state.queue = state.queue.slice(-this.maxJobs)
    state.deadLetters = state.deadLetters.slice(-this.maxDeadLetters)
    for (const [key, at] of Object.entries(state.dedupe)) {
      const seen = Date.parse(at)
      if (!Number.isFinite(seen) || nowMs - seen > SLA_DELIVERY_DEDUPE_TTL_MS) delete state.dedupe[key]
    }
  }

  async history(): Promise<SlaDeliveryRecord[]> {
    const state = await this.loadState()
    this.prune(state, this.now())
    return state.deliveries
  }

  async queueStatus(limit = 50): Promise<SlaQueueStatus> {
    const nowMs = this.now()
    const state = await this.loadState()
    this.prune(state, nowMs)
    const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)))
    const queued = [...state.queue]
      .filter((job) => job.status === 'queued')
      .sort((a, b) => Date.parse(a.nextAttemptAt) - Date.parse(b.nextAttemptAt) || a.id.localeCompare(b.id))
    const deadLetters = [...state.deadLetters].reverse()
    return {
      generatedAt: new Date(nowMs).toISOString(),
      counts: {
        queued: queued.length,
        deadLetters: state.deadLetters.length,
        due: queued.filter((job) => Date.parse(job.nextAttemptAt) <= nowMs).length,
      },
      limits: {
        maxJobs: this.maxJobs,
        maxDeadLetters: this.maxDeadLetters,
        maxAttempts: this.maxAttempts,
        batchLimit: this.batchLimit,
        retryBaseMs: this.retryBaseMs,
        retryMaxMs: this.retryMaxMs,
      },
      queued: queued.slice(0, safeLimit).map(toView),
      deadLetters: deadLetters.slice(0, safeLimit).map(toView),
    }
  }

  /**
   * Queue one escalation event for every channel of one route. Duplicates and
   * quiet-hour webhooks are recorded immediately; new jobs wait for
   * processQueue(). Returns the immediate records and the queued job views.
   */
  async enqueue(
    routeKey: string,
    route: SlaRoute,
    event: SlaDeliveryEvent,
    data: SlaTemplateData,
    nowMs: number = this.now(),
  ): Promise<{ records: SlaDeliveryRecord[]; enqueued: SlaQueuedJobView[] }> {
    if (route.channels.length === 0) return { records: [], enqueued: [] }
    await ensureDir(dirname(this.filePath))
    return withLock(this.lockDir, 'sla-delivery', async () => {
      const state = await this.loadState()
      this.prune(state, nowMs)
      const nowIso = new Date(nowMs).toISOString()
      const records: SlaDeliveryRecord[] = []
      const enqueued: SlaQueuedJobView[] = []
      for (const channel of route.channels) {
        const dedupeKey = slaDedupeKey(event, routeKey, data, channel)
        const hash = urlHash(channel.url)
        if (state.dedupe[dedupeKey]) {
          records.push({
            at: nowIso, event, routeKey, type: channel.type, urlHash: hash, dedupeKey,
            outcome: 'duplicate', httpStatus: null, error: null, taskId: data.taskId ?? null, date: data.date ?? null,
          })
          continue
        }
        if (channel.type === 'webhook' && isSlaQuietHour(route.quietHours, nowMs)) {
          state.dedupe[dedupeKey] = nowIso
          records.push({
            at: nowIso, event, routeKey, type: channel.type, urlHash: hash, dedupeKey,
            outcome: 'suppressed_quiet_hours', httpStatus: null, error: null, taskId: data.taskId ?? null, date: data.date ?? null,
          })
          continue
        }
        if (state.queue.filter((job) => job.status === 'queued').length >= this.maxJobs) {
          records.push({
            at: nowIso, event, routeKey, type: channel.type, urlHash: hash, dedupeKey,
            outcome: 'queue_full', httpStatus: null, error: redactText(`queue full (${this.maxJobs} jobs)`).slice(0, 240),
            taskId: data.taskId ?? null, date: data.date ?? null,
          })
          continue
        }
        const { body } = buildSlaDeliveryPayload(channel, event, routeKey, data, nowMs)
        const job: SlaStoredJob = {
          id: `sla_${createHash('sha256').update(`${dedupeKey}:${nowMs}`).digest('hex').slice(0, 16)}`,
          createdAt: nowIso,
          event,
          routeKey,
          type: channel.type,
          urlHash: hash,
          dedupeKey,
          status: 'queued',
          attempts: 0,
          maxAttempts: this.maxAttempts,
          nextAttemptAt: nowIso,
          lastAttemptAt: null,
          lastHttpStatus: null,
          lastOutcome: null,
          lastError: null,
          taskId: data.taskId ?? null,
          date: data.date ?? null,
          url: channel.url,
          body,
        }
        state.dedupe[dedupeKey] = nowIso
        state.queue.push(job)
        enqueued.push(toView(job))
      }
      state.deliveries.push(...records)
      this.prune(state, nowMs)
      await writeFileAtomic(this.filePath, `${JSON.stringify(state)}\n`, { mode: 0o600 })
      return { records, enqueued }
    })
  }

  private async attemptLocked(state: SlaDeliveryState, job: SlaStoredJob, nowMs: number): Promise<SlaDeliveryRecord> {
    const nowIso = new Date(nowMs).toISOString()
    job.attempts += 1
    job.lastAttemptAt = nowIso
    let record: SlaDeliveryRecord
    try {
      const result = await fetchGuarded(job.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'user-agent': 'mcp-aio-sla/1' },
        body: job.body,
        timeoutMs: this.timeoutMs,
        maxRedirects: 0,
        maxBytes: SLA_DELIVERY_MAX_RESPONSE_BYTES,
      }, this.ssrf)
      const status = result.response.status
      const ok = status >= 200 && status < 300
      record = {
        at: nowIso, event: job.event, routeKey: job.routeKey, type: job.type, urlHash: job.urlHash, dedupeKey: job.dedupeKey,
        outcome: ok ? 'delivered' : 'http_error', httpStatus: status,
        error: ok ? null : redactText(`HTTP ${status}`).slice(0, 240),
        taskId: job.taskId, date: job.date,
      }
    } catch (error) {
      const code = error instanceof Error ? (error as Error & { code?: string }).code : undefined
      const outcome: SlaDeliveryOutcome =
        error instanceof SsrfBlockedError || code === 'SSRF_BLOCKED' ? 'blocked'
          : code === 'RESPONSE_TOO_LARGE' ? 'too_large'
            : 'network_error'
      record = {
        at: nowIso, event: job.event, routeKey: job.routeKey, type: job.type, urlHash: job.urlHash, dedupeKey: job.dedupeKey,
        outcome, httpStatus: null,
        error: redactText(error instanceof Error ? error.message : String(error)).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 240),
        taskId: job.taskId, date: job.date,
      }
    }
    job.lastHttpStatus = record.httpStatus
    job.lastOutcome = record.outcome
    job.lastError = record.error
    const retryable = record.outcome === 'network_error' ||
      (record.outcome === 'http_error' && (record.httpStatus === 429 || (record.httpStatus ?? 0) >= 500))
    if (record.outcome === 'delivered') {
      job.status = 'delivered'
      state.queue = state.queue.filter((entry) => entry.id !== job.id)
    } else if (retryable && job.attempts < job.maxAttempts) {
      job.status = 'queued'
      job.nextAttemptAt = new Date(nowMs + slaRetryDelayMs(job.attempts, this.retryBaseMs, this.retryMaxMs)).toISOString()
    } else {
      job.status = 'dead_letter'
      job.deadLetteredAt = nowIso
      state.queue = state.queue.filter((entry) => entry.id !== job.id)
      state.deadLetters = state.deadLetters.filter((entry) => entry.id !== job.id)
      state.deadLetters.push(job)
      state.deadLetters = state.deadLetters.slice(-this.maxDeadLetters)
    }
    state.deliveries.push(record)
    return record
  }

  /**
   * Attempt due queued jobs, bounded by batchLimit (backpressure). Failed
   * retryable jobs stay queued with exponential backoff; permanent failures or
   * exhausted attempts move to the bounded dead-letter list.
   */
  async processQueue(
    nowMs: number = this.now(),
    options: { limit?: number; ids?: readonly string[] } = {},
  ): Promise<SlaDeliveryRecord[]> {
    await ensureDir(dirname(this.filePath))
    return withLock(this.lockDir, 'sla-delivery', async () => {
      const state = await this.loadState()
      this.prune(state, nowMs)
      const limit = Math.max(1, Math.min(this.batchLimit, Math.trunc(options.limit ?? this.batchLimit)))
      const idSet = options.ids ? new Set(options.ids) : null
      const due = state.queue
        .filter((job) => job.status === 'queued' && (!idSet || idSet.has(job.id)))
        .filter((job) => idSet !== null || Date.parse(job.nextAttemptAt) <= nowMs)
        .sort((a, b) => Date.parse(a.nextAttemptAt) - Date.parse(b.nextAttemptAt) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
        .slice(0, limit)
      const records: SlaDeliveryRecord[] = []
      for (const job of due) {
        records.push(await this.attemptLocked(state, job, nowMs))
      }
      this.prune(state, nowMs)
      if (due.length > 0) {
        await writeFileAtomic(this.filePath, `${JSON.stringify(state)}\n`, { mode: 0o600 })
      }
      return records
    })
  }

  /** Manual operator retry: reset one dead-letter (or queued) job and attempt it now. */
  async retry(
    id: string,
    nowMs: number = this.now(),
  ): Promise<{ ok: true; record: SlaDeliveryRecord; job: SlaQueuedJobView; queue: SlaQueueStatus } | { ok: false; code: 'DELIVERY_JOB_NOT_FOUND' | 'DELIVERY_QUEUE_FULL' }> {
    await ensureDir(dirname(this.filePath))
    return withLock(this.lockDir, 'sla-delivery', async () => {
      const state = await this.loadState()
      this.prune(state, nowMs)
      const dead = state.deadLetters.find((job) => job.id === id)
      const queued = state.queue.find((job) => job.id === id)
      const job = dead ?? queued
      if (!job) return { ok: false, code: 'DELIVERY_JOB_NOT_FOUND' }
      if (dead && state.queue.filter((entry) => entry.status === 'queued').length >= this.maxJobs) {
        return { ok: false, code: 'DELIVERY_QUEUE_FULL' }
      }
      if (dead) state.deadLetters = state.deadLetters.filter((entry) => entry.id !== id)
      job.status = 'queued'
      job.attempts = 0
      job.maxAttempts = this.maxAttempts
      job.nextAttemptAt = new Date(nowMs).toISOString()
      delete job.deadLetteredAt
      if (!queued) state.queue.push(job)
      const record = await this.attemptLocked(state, job, nowMs)
      this.prune(state, nowMs)
      await writeFileAtomic(this.filePath, `${JSON.stringify(state)}\n`, { mode: 0o600 })
      return { ok: true, record, job: toView(job), queue: await this.queueStatusUnlocked(state, nowMs) }
    })
  }

  private queueStatusUnlocked(state: SlaDeliveryState, nowMs: number): SlaQueueStatus {
    const queued = [...state.queue]
      .filter((job) => job.status === 'queued')
      .sort((a, b) => Date.parse(a.nextAttemptAt) - Date.parse(b.nextAttemptAt) || a.id.localeCompare(b.id))
    return {
      generatedAt: new Date(nowMs).toISOString(),
      counts: {
        queued: queued.length,
        deadLetters: state.deadLetters.length,
        due: queued.filter((job) => Date.parse(job.nextAttemptAt) <= nowMs).length,
      },
      limits: {
        maxJobs: this.maxJobs,
        maxDeadLetters: this.maxDeadLetters,
        maxAttempts: this.maxAttempts,
        batchLimit: this.batchLimit,
        retryBaseMs: this.retryBaseMs,
        retryMaxMs: this.retryMaxMs,
      },
      queued: queued.slice(0, 50).map(toView),
      deadLetters: [...state.deadLetters].reverse().slice(0, 50).map(toView),
    }
  }

  /**
   * Compatibility helper: enqueue and immediately process the new jobs (still
   * bounded, retried and dead-lettered). The SLA watch uses enqueue() +
   * processQueue() separately so queued jobs do not block the watch.
   */
  async deliver(
    routeKey: string,
    route: SlaRoute,
    event: SlaDeliveryEvent,
    data: SlaTemplateData,
    nowMs: number = this.now(),
  ): Promise<SlaDeliveryRecord[]> {
    if (route.channels.length === 0) return []
    const queued = await this.enqueue(routeKey, route, event, data, nowMs)
    if (queued.enqueued.length === 0) return queued.records
    const processed = await this.processQueue(nowMs, {
      ids: queued.enqueued.map((job) => job.id),
      limit: queued.enqueued.length,
    })
    return [...queued.records, ...processed]
  }
}
