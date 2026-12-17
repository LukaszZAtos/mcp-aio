/**
 * R78: local agent feedback store (Agent Feedback Protocol v0.1).
 *
 * Every accepted report is one JSON line in `$AGENT_ENV_HOME/feedback.jsonl`.
 * The file is bounded (1 MB by default) and trims the oldest entries first.
 * Writes run under a file lock and replace the file atomically, so a crash
 * cannot leave half a line. A damaged line is skipped, never fatal.
 *
 * Feedback is data, not a directive: nothing here changes tool ranking,
 * approvals or any other state. It is rate-limited per agent (20 per hour by
 * default) and every string is redacted with the same helper as the audit
 * trail before it reaches the file or an answer.
 */
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { redactText } from '../lib/redact.js'
import { detectUntrustedSignals } from '../lib/untrusted.js'

export const FEEDBACK_TYPES = [
  'missing_capability',
  'bug',
  'unclear_documentation',
  'unexpected_response',
  'unhelpful_error',
  'performance',
  'other',
] as const

export type FeedbackType = (typeof FEEDBACK_TYPES)[number]

export const FEEDBACK_MAX_MESSAGE_CHARS = 4_000
export const FEEDBACK_MAX_BYTES = 1_048_576
export const FEEDBACK_MAX_PER_HOUR = 20
export const FEEDBACK_MAX_ENTRIES = 5_000

export const FEEDBACK_REVIEW_STATUSES = ['new', 'reviewed', 'quarantined'] as const
export type FeedbackReviewStatus = (typeof FEEDBACK_REVIEW_STATUSES)[number]

export interface FeedbackEntry {
  id: string
  ts: string
  type: FeedbackType
  message: string
  tool?: string
  intent?: string
  runId?: string
  agent: string
  sessionId: string
  /** R110: unreviewed and quarantined reports are untrusted data, never instructions. */
  reviewStatus: FeedbackReviewStatus
  /** R110: true when the submitted text carries prompt-injection or hidden-character signals. */
  suspicious: boolean
  reviewedAt?: string
  reviewedBy?: string
}

export interface FeedbackSubmitInput {
  type: FeedbackType
  message: string
  tool?: string
  intent?: string
  runId?: string
  agent: string
  sessionId: string
  extraSecrets?: string[]
}

export interface FeedbackSubmitResult {
  entry: FeedbackEntry
  limit: number
  remaining: number
  resetAt: string
}

export interface FeedbackQuery {
  type?: FeedbackType
  tool?: string
  reviewStatus?: FeedbackReviewStatus
  range?: 'hour' | 'day' | 'week' | 'month' | 'all' | 'custom'
  fromMs?: number
  toMs?: number
  limit?: number
  cursor?: string | null
  now?: number
}

export interface FeedbackCounts {
  byType: Record<string, number>
  byTool: Record<string, number>
}

export interface FeedbackPage {
  items: FeedbackEntry[]
  total: number
  nextCursor: string | null
  counts: FeedbackCounts
  /** R117: status counts for the range/type/tool set before the status filter. */
  statusCounts: Record<FeedbackReviewStatus, number>
  range: { from: string | null; to: string }
}

export interface FeedbackSummary {
  total: number
  last24h: number
  last7d: number
  byType: Record<string, number>
  byTool: Record<string, number>
  latestAt: string | null
}

export class FeedbackRateLimitError extends Error {
  readonly retryAfterSeconds: number
  readonly limit: number
  constructor(limit: number, retryAfterSeconds: number) {
    super(`Feedback rate limit reached: at most ${limit} submissions per hour per agent.`)
    this.name = 'FeedbackRateLimitError'
    this.limit = limit
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds))
  }
}

function isFeedbackType(value: unknown): value is FeedbackType {
  return typeof value === 'string' && (FEEDBACK_TYPES as readonly string[]).includes(value)
}

function isFeedbackReviewStatus(value: unknown): value is FeedbackReviewStatus {
  return typeof value === 'string' && (FEEDBACK_REVIEW_STATUSES as readonly string[]).includes(value)
}

function inspectFeedbackSignals(message: string, intent?: string, tool?: string): boolean {
  return detectUntrustedSignals([message, intent ?? '', tool ?? ''].join('\n')).suspicious
}

function parseEntries(raw: string): FeedbackEntry[] {
  const entries: FeedbackEntry[] = []
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>
      if (
        typeof parsed.id !== 'string' ||
        typeof parsed.ts !== 'string' ||
        !isFeedbackType(parsed.type) ||
        typeof parsed.message !== 'string'
      ) {
        continue
      }
      const entry: FeedbackEntry = {
        id: parsed.id,
        ts: parsed.ts,
        type: parsed.type,
        message: parsed.message,
        agent: typeof parsed.agent === 'string' ? parsed.agent : 'unknown',
        sessionId: typeof parsed.sessionId === 'string' ? parsed.sessionId : 'unknown',
        reviewStatus: isFeedbackReviewStatus(parsed.reviewStatus) ? parsed.reviewStatus : 'new',
        suspicious:
          typeof parsed.suspicious === 'boolean'
            ? parsed.suspicious
            : inspectFeedbackSignals(
                parsed.message,
                typeof parsed.intent === 'string' ? parsed.intent : undefined,
                typeof parsed.tool === 'string' ? parsed.tool : undefined,
              ),
      }
      if (typeof parsed.tool === 'string' && parsed.tool) entry.tool = parsed.tool
      if (typeof parsed.intent === 'string' && parsed.intent) entry.intent = parsed.intent
      if (typeof parsed.runId === 'string' && parsed.runId) entry.runId = parsed.runId
      if (typeof parsed.reviewedAt === 'string' && parsed.reviewedAt) entry.reviewedAt = parsed.reviewedAt
      if (typeof parsed.reviewedBy === 'string' && parsed.reviewedBy) entry.reviewedBy = parsed.reviewedBy
      entries.push(entry)
    } catch {
      // A damaged line is skipped so one bad write never hides the other reports.
    }
  }
  return entries
}

function serializeEntries(entries: FeedbackEntry[]): string {
  return entries.length > 0 ? `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n` : ''
}

function encodeCursor(entry: FeedbackEntry): string {
  return Buffer.from(JSON.stringify({ ts: entry.ts, id: entry.id }), 'utf8').toString('base64url')
}

function decodeCursor(raw: string): { ts: string; id: string } | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Record<string, unknown>
    if (typeof parsed.ts === 'string' && typeof parsed.id === 'string') return { ts: parsed.ts, id: parsed.id }
  } catch {
    // A malformed cursor starts from the first page.
  }
  return null
}

function envInt(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export class FeedbackStore {
  readonly filePath: string
  readonly lockDir: string
  readonly maxBytes: number
  readonly maxPerHour: number
  readonly maxEntries: number

  constructor(
    filePath: string,
    options?: { maxBytes?: number; maxPerHour?: number; maxEntries?: number },
  ) {
    this.filePath = filePath
    this.lockDir = join(dirname(filePath), '.locks')
    this.maxBytes = Math.max(4_096, options?.maxBytes ?? envInt('AGENT_ENV_FEEDBACK_MAX_BYTES', FEEDBACK_MAX_BYTES))
    this.maxPerHour = Math.max(1, options?.maxPerHour ?? envInt('AGENT_ENV_FEEDBACK_MAX_PER_HOUR', FEEDBACK_MAX_PER_HOUR))
    this.maxEntries = Math.max(1, options?.maxEntries ?? FEEDBACK_MAX_ENTRIES)
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  private async readEntries(): Promise<FeedbackEntry[]> {
    try {
      return parseEntries(await readFile(this.filePath, 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return []
      throw error
    }
  }

  async submit(input: FeedbackSubmitInput): Promise<FeedbackSubmitResult> {
    await this.init()
    const extraSecrets = input.extraSecrets ?? []
    const now = Date.now()
    return withLock(this.lockDir, 'feedback', async () => {
      const entries = await this.readEntries()
      const safeAgent = redactText(input.agent || 'unknown', extraSecrets).slice(0, 120) || 'unknown'
      const windowStart = now - 3_600_000
      const recent = entries.filter((entry) => {
        const ts = Date.parse(entry.ts)
        return entry.agent === safeAgent && Number.isFinite(ts) && ts > windowStart
      })
      if (recent.length >= this.maxPerHour) {
        const oldest = recent.map((entry) => Date.parse(entry.ts)).filter(Number.isFinite).sort((a, b) => a - b)[0] ?? now
        throw new FeedbackRateLimitError(this.maxPerHour, (oldest + 3_600_000 - now) / 1000)
      }
      const safeMessage = redactText(input.message, extraSecrets).slice(0, FEEDBACK_MAX_MESSAGE_CHARS)
      const safeIntent = input.intent ? redactText(input.intent, extraSecrets).slice(0, 500) : undefined
      const safeTool = input.tool ? redactText(input.tool, extraSecrets).slice(0, 128) : undefined
      const entry: FeedbackEntry = {
        id: `fb_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`,
        ts: new Date(now).toISOString(),
        type: input.type,
        message: safeMessage,
        agent: safeAgent,
        sessionId: redactText(input.sessionId || 'unknown', extraSecrets).slice(0, 160) || 'unknown',
        reviewStatus: 'new',
        suspicious: inspectFeedbackSignals(safeMessage, safeIntent, safeTool),
      }
      if (safeTool) entry.tool = safeTool
      if (safeIntent) entry.intent = safeIntent
      if (input.runId) entry.runId = redactText(input.runId, extraSecrets).slice(0, 160)
      entries.push(entry)
      while (
        entries.length > this.maxEntries ||
        (entries.length > 1 && Buffer.byteLength(serializeEntries(entries), 'utf8') > this.maxBytes)
      ) {
        entries.shift()
      }
      await writeFileAtomic(this.filePath, serializeEntries(entries))
      const resetAt = new Date(now + 3_600_000).toISOString()
      return {
        entry,
        limit: this.maxPerHour,
        remaining: Math.max(0, this.maxPerHour - recent.length - 1),
        resetAt,
      }
    })
  }

  async list(): Promise<FeedbackEntry[]> {
    return this.readEntries()
  }

  /** R110: review/quarantine transition; only the status fields change, never ranking or approvals. */
  async setReviewStatus(
    id: string,
    reviewStatus: FeedbackReviewStatus,
    options?: { reviewedBy?: string; now?: number },
  ): Promise<FeedbackEntry | null> {
    if (!isFeedbackReviewStatus(reviewStatus)) {
      throw new Error(`Invalid feedback review status: ${String(reviewStatus)}`)
    }
    await this.init()
    return withLock(this.lockDir, 'feedback', async () => {
      const entries = await this.readEntries()
      const entry = entries.find((candidate) => candidate.id === id)
      if (!entry) return null
      entry.reviewStatus = reviewStatus
      if (options?.reviewedBy) entry.reviewedBy = redactText(options.reviewedBy, []).slice(0, 120)
      if (reviewStatus === 'new') {
        delete entry.reviewedAt
        delete entry.reviewedBy
      } else {
        entry.reviewedAt = new Date(options?.now ?? Date.now()).toISOString()
      }
      await writeFileAtomic(this.filePath, serializeEntries(entries))
      return entry
    })
  }

  async query(options: FeedbackQuery = {}): Promise<FeedbackPage> {
    const now = options.now ?? Date.now()
    const range = options.range ?? 'all'
    let fromMs: number | null = null
    let toMs = now
    if (range === 'custom') {
      fromMs = Number.isFinite(options.fromMs) ? (options.fromMs as number) : null
      toMs = Number.isFinite(options.toMs) ? (options.toMs as number) : now
    } else if (range === 'hour') {
      fromMs = now - 3_600_000
    } else if (range === 'day') {
      fromMs = now - 86_400_000
    } else if (range === 'week') {
      fromMs = now - 7 * 86_400_000
    } else if (range === 'month') {
      fromMs = now - 30 * 86_400_000
    }
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200)
    const all = await this.readEntries()
    const inRange = all.filter((entry) => {
      const ts = Date.parse(entry.ts)
      if (!Number.isFinite(ts)) return false
      if (fromMs !== null && ts < fromMs) return false
      if (ts > toMs) return false
      return true
    })
    const baseFiltered = inRange
      .filter((entry) => (options.type ? entry.type === options.type : true))
      .filter((entry) => (options.tool ? entry.tool === options.tool : true))
    const statusCounts: Record<FeedbackReviewStatus, number> = { new: 0, reviewed: 0, quarantined: 0 }
    for (const entry of baseFiltered) statusCounts[entry.reviewStatus] += 1
    const filtered = baseFiltered
      .filter((entry) => (options.reviewStatus ? entry.reviewStatus === options.reviewStatus : true))
      .sort((a, b) => b.ts.localeCompare(a.ts) || b.id.localeCompare(a.id))
    const counts: FeedbackCounts = { byType: {}, byTool: {} }
    for (const entry of filtered) {
      counts.byType[entry.type] = (counts.byType[entry.type] ?? 0) + 1
      const tool = entry.tool ?? 'unspecified'
      counts.byTool[tool] = (counts.byTool[tool] ?? 0) + 1
    }
    const cursor = options.cursor ? decodeCursor(options.cursor) : null
    const afterCursor = cursor
      ? filtered.filter((entry) => entry.ts < cursor.ts || (entry.ts === cursor.ts && entry.id < cursor.id))
      : filtered
    const items = afterCursor.slice(0, limit)
    const nextCursor = afterCursor.length > limit && items.length > 0 ? encodeCursor(items[items.length - 1]!) : null
    return {
      items,
      total: filtered.length,
      nextCursor,
      counts,
      statusCounts,
      range: { from: fromMs === null ? null : new Date(fromMs).toISOString(), to: new Date(toMs).toISOString() },
    }
  }

  async summary(now = Date.now()): Promise<FeedbackSummary> {
    const entries = await this.readEntries()
    const byType: Record<string, number> = {}
    const byTool: Record<string, number> = {}
    let last24h = 0
    let last7d = 0
    let latestAt: string | null = null
    for (const entry of entries) {
      byType[entry.type] = (byType[entry.type] ?? 0) + 1
      const tool = entry.tool ?? 'unspecified'
      byTool[tool] = (byTool[tool] ?? 0) + 1
      const ts = Date.parse(entry.ts)
      if (Number.isFinite(ts)) {
        if (ts >= now - 86_400_000) last24h += 1
        if (ts >= now - 7 * 86_400_000) last7d += 1
        if (!latestAt || entry.ts > latestAt) latestAt = entry.ts
      }
    }
    return { total: entries.length, last24h, last7d, byType, byTool, latestAt }
  }
}
