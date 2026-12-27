/**
 * R520: owner-scoped external observability feedback reports.
 *
 * A report carries a source name and a bounded list of tool calls sent by an
 * outside agent (for example osiris). Reports are stored per owner in one
 * bounded JSON file under AGENT_ENV_HOME. An operator (admin) sees all reports;
 * a token sees only the reports it sent. No report is mixed into another
 * owner's view and nothing is merged into TraceStore metrics.
 */
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { sanitizeStoredLoop, type ObservabilityLoopRecord } from '../lib/osiris-loop.js'
import { canAccessOwner, type OwnerAccess } from './access.js'

export const FEEDBACK_MAX_REPORT_BYTES = 262_144
export const FEEDBACK_MAX_CALLS_PER_REPORT = 500
export const FEEDBACK_MAX_STORED_REPORTS = 500

export interface ObservabilityFeedbackCall {
  tool: string
  time: string
  result: 'ok' | 'error'
  error?: string
  durationMs?: number
  tokens?: number
  /** R529: reported cost in USD for this call (0-1000). */
  costUsd?: number
}

export interface ObservabilityFeedbackReport {
  id: string
  source: string
  receivedAt: string
  ownerTokenId: string | null
  calls: ObservabilityFeedbackCall[]
  /** R547: osiris loop envelope stored beside the report; absent on old reports. */
  loop?: ObservabilityLoopRecord
}

interface FeedbackState {
  version: 1
  reports: ObservabilityFeedbackReport[]
}

function normalizeCall(raw: unknown): ObservabilityFeedbackCall | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const tool = typeof row.tool === 'string' ? row.tool.trim().slice(0, 128) : ''
  const time = typeof row.time === 'string' && Number.isFinite(Date.parse(row.time)) ? new Date(Date.parse(row.time)).toISOString() : ''
  const result = row.result === 'ok' || row.result === 'error' ? row.result : null
  if (!tool || !time || !result) return null
  const call: ObservabilityFeedbackCall = { tool, time, result }
  if (typeof row.error === 'string' && row.error.trim()) call.error = row.error.slice(0, 500)
  if (typeof row.durationMs === 'number' && Number.isFinite(row.durationMs) && row.durationMs >= 0) call.durationMs = row.durationMs
  if (typeof row.tokens === 'number' && Number.isFinite(row.tokens) && row.tokens >= 0) call.tokens = Math.round(row.tokens)
  if (typeof row.costUsd === 'number' && Number.isFinite(row.costUsd) && row.costUsd >= 0 && row.costUsd <= 1000) {
    call.costUsd = Math.round(row.costUsd * 1_000_000) / 1_000_000
  }
  return call
}

function sanitizeReport(raw: unknown): ObservabilityFeedbackReport | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const id = typeof row.id === 'string' && row.id ? row.id : null
  const source = typeof row.source === 'string' ? row.source.trim().slice(0, 64) : ''
  const receivedAt = typeof row.receivedAt === 'string' && Number.isFinite(Date.parse(row.receivedAt)) ? row.receivedAt : null
  const ownerTokenId = typeof row.ownerTokenId === 'string' && row.ownerTokenId ? row.ownerTokenId : null
  if (!id || !source || !receivedAt) return null
  const calls = Array.isArray(row.calls)
    ? row.calls.map(normalizeCall).filter((call): call is ObservabilityFeedbackCall => call !== null)
    : []
  const loop = row.loop === undefined ? null : sanitizeStoredLoop(row.loop)
  return { id, source, receivedAt, ownerTokenId, calls, ...(loop ? { loop } : {}) }
}

export class ObservabilityFeedbackStore {
  constructor(readonly filePath: string) {}

  private get lockDir(): string {
    return `${dirname(this.filePath)}/.locks`
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  private async load(): Promise<FeedbackState> {
    let raw: string
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, reports: [] }
      throw error
    }
    try {
      const parsed = JSON.parse(raw) as { reports?: unknown }
      const reports = Array.isArray(parsed?.reports)
        ? parsed.reports.map(sanitizeReport).filter((report): report is ObservabilityFeedbackReport => report !== null)
        : []
      return { version: 1, reports }
    } catch {
      return { version: 1, reports: [] }
    }
  }

  private async persist(state: FeedbackState): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify(state)}\n`, { mode: 0o600 })
  }

  /** Owner-scoped read: operator sees every source, a token only its own reports. */
  async list(access?: OwnerAccess): Promise<ObservabilityFeedbackReport[]> {
    const state = await this.load()
    return state.reports.filter((report) => canAccessOwner(report.ownerTokenId, access))
  }

  async submit(
    input: { source: string; calls: ObservabilityFeedbackCall[]; loop?: ObservabilityLoopRecord },
    ownerTokenId: string | null,
    nowMs: number = Date.now(),
  ): Promise<ObservabilityFeedbackReport> {
    await this.init()
    return withLock(this.lockDir, 'observability-feedback', async () => {
      const state = await this.load()
      const report: ObservabilityFeedbackReport = {
        id: `ofb_${nowMs.toString(36)}_${randomBytes(4).toString('hex')}`,
        source: input.source,
        receivedAt: new Date(nowMs).toISOString(),
        ownerTokenId,
        calls: input.calls.map((call) => ({ ...call })),
        ...(input.loop
          ? {
              loop: {
                ...input.loop,
                errors: input.loop.errors.map((error) => ({ ...error })),
                paths: input.loop.paths.map((path) => ({ ...path })),
                next_actions: input.loop.next_actions.map((action) => ({ ...action })),
              },
            }
          : {}),
      }
      state.reports.push(report)
      while (state.reports.length > FEEDBACK_MAX_STORED_REPORTS) state.reports.shift()
      await this.persist(state)
      return report
    })
  }
}
