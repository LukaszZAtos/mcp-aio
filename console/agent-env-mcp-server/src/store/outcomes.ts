/**
 * The outcome ledger: one append-only line per finished piece of work.
 *
 * A tool reply says what a tool did. It does not say whether the work succeeded,
 * and it disappears when the call returns. The ledger keeps that verdict, with
 * the evidence behind it, in a JSONL file: a new line per record, no rewriting,
 * so history cannot be lost by a later write and an outside process can read the
 * file with `tail` or `jq`.
 *
 * The file is read on every query, not cached in memory, so a restart, a second
 * process or a hand edit shows up immediately. A damaged or half-written line is
 * skipped and counted, never fatal: a broken line must not hide the rest of the
 * history, and a failed ledger write must not change a tool's result.
 */
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'

import { logSafeError } from '../lib/safe-log.js'
import { redactMessage } from '../lib/redact.js'
import { safeSlice } from '../lib/text-safety.js'
import { appendJsonlLine, journalMaxBytes, type JournalLimit } from '../lib/append-log.js'
import { FileTooLargeError, readTextFileCapped } from '../lib/bounded-read.js'
import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import {
  corruptionSummary,
  quarantineDirFor,
  quarantineText,
  type CorruptSummary,
} from './quarantine.js'

export type OutcomeStatus = 'success' | 'partial' | 'failed' | 'unknown'

export interface OutcomeFailure {
  test: string
  file?: string
  line?: number
  message: string
}

export interface OutcomeEvidence {
  runId?: string
  runner?: string
  project?: string
  cwd?: string
  command?: string
  exitCode?: number | null
  timedOut?: boolean
  durationMs?: number
  structured?: boolean
  summary?: { total: number; passed: number; failed: number; skipped: number } | null
  failures?: OutcomeFailure[]
  rerunOf?: string[]
  url?: string
  note?: string
  [key: string]: unknown
}

export interface OutcomeRecord {
  version: 1
  id: string
  at: string
  /** Where the verdict came from: test, manual, deploy, review, ... */
  source: string
  /** The exact action that produced it: test_run, test_rerun_failed, ... */
  kind: string
  outcome: OutcomeStatus
  evidence: OutcomeEvidence
  previousRunId?: string
  taskId?: string
  sessionId?: string
  agent?: string
}

export interface OutcomeRecordInput {
  source: string
  kind: string
  outcome: OutcomeStatus
  evidence?: OutcomeEvidence
  previousRunId?: string
  taskId?: string
  sessionId?: string
  agent?: string
  at?: string
}

export interface OutcomeFilter {
  source?: string
  kind?: string
  outcome?: OutcomeStatus
  project?: string
  runId?: string
  since?: string
  until?: string
  limit?: number
  order?: 'newest' | 'oldest'
}

export interface OutcomeQueryResult {
  records: OutcomeRecord[]
  /** Records that matched the filter before `limit` was applied. */
  total: number
  /** Lines the reader could not parse, which is how a torn line shows up. */
  skippedLines: number
  file: string
}

export interface OutcomeTrend {
  runs: number
  green: number
  red: number
  unknown: number
  successRate: number | null
  currentStreak: { outcome: OutcomeStatus; count: number } | null
  lastFailure: { id: string; at: string; project?: string; kind: string; firstFailure?: string } | null
  lastSuccess: { id: string; at: string; project?: string; kind: string } | null
  medianDurationMs: number | null
  byProject: Array<{ project: string; runs: number; green: number; red: number; unknown: number }>
  bySource: Array<{ source: string; runs: number; green: number; red: number; unknown: number }>
}

export const OUTCOMES_JOURNAL_LIMIT: JournalLimit = {
  envName: 'AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES',
  defaultBytes: 16 * 1024 * 1024,
}

const MAX_FAILURES = 20
const MAX_MESSAGE = 500
const MAX_EVIDENCE_BYTES = 8_000

function cap(value: string, limit: number): string {
  return value.length > limit ? `${safeSlice(value, 0, limit)}...` : value
}

function trimEvidence(evidence: OutcomeEvidence): OutcomeEvidence {
  const copy: OutcomeEvidence = { ...evidence }
  if (Array.isArray(copy.failures)) {
    copy.failures = copy.failures.slice(0, MAX_FAILURES).map((failure) => ({
      ...failure,
      message: cap(String(failure.message ?? ''), MAX_MESSAGE),
    }))
  }
  if (JSON.stringify(copy).length > MAX_EVIDENCE_BYTES) {
    delete copy.outputTail
    delete copy.output
  }
  return copy
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? Math.round((sorted[middle - 1]! + sorted[middle]!) / 2) : sorted[middle]!
}

export class OutcomeStore {
  private writeQueue: Promise<void> = Promise.resolve()
  readonly maxBytes: number

  constructor(
    readonly filePath: string,
    options?: { maxBytes?: number },
  ) {
    this.maxBytes = journalMaxBytes(OUTCOMES_JOURNAL_LIMIT, options?.maxBytes)
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  /** Damaged ledger lines of this store, already moved out of the way. */
  corruption(): CorruptSummary {
    return corruptionSummary('outcomes')
  }

  /**
   * Runs once at startup: moves damaged lines to quarantine and rewrites the
   * ledger with the readable lines only. The append-only history keeps its
   * order, and a damaged line never hides the rest of it.
   */
  async scanCorruption(): Promise<CorruptSummary> {
    await this.waitForPending()
    let raw: string
    try {
      raw = (await readTextFileCapped(
        this.filePath,
        this.maxBytes,
        'AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES',
      )) ?? ''
    } catch (error) {
      if (error instanceof FileTooLargeError) throw error
      return this.corruption()
    }
    const good: string[] = []
    const bad: string[] = []
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as OutcomeRecord
        if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string' || typeof parsed.at !== 'string') {
          throw new Error('record does not match the schema')
        }
        good.push(trimmed)
      } catch {
        bad.push(trimmed)
      }
    }
    if (bad.length > 0) {
      await quarantineText({
        store: 'outcomes',
        key: `lines:${bad.length}`,
        content: `${bad.join('\n')}\n`,
        quarantineDir: quarantineDirFor(dirname(this.filePath), 'outcomes'),
        extension: 'jsonl',
        sourceFile: this.filePath,
      })
      await writeFileAtomic(this.filePath, good.length > 0 ? `${good.join('\n')}\n` : '')
    }
    return this.corruption()
  }

  /**
   * Append one line. The queue serialises writers inside this process, and the
   * append itself is one `O_APPEND` write, so two processes do not interleave a
   * line. The caller gets the record it will read back.
   */
  append(input: OutcomeRecordInput): OutcomeRecord {
    const record: OutcomeRecord = {
      version: 1,
      id: `out_${randomBytes(8).toString('hex')}`,
      at: input.at ?? new Date().toISOString(),
      source: input.source,
      kind: input.kind,
      outcome: input.outcome,
      evidence: redactMessage(trimEvidence(input.evidence ?? {})),
      ...(input.previousRunId ? { previousRunId: input.previousRunId } : {}),
      ...(input.taskId ? { taskId: input.taskId } : {}),
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      ...(input.agent ? { agent: input.agent } : {}),
    }

    this.writeQueue = this.writeQueue
      .catch(() => undefined)
      .then(async () => {
        await appendJsonlLine(this.filePath, JSON.stringify(record), {
          lockName: 'outcomes',
          envName: OUTCOMES_JOURNAL_LIMIT.envName,
          defaultBytes: OUTCOMES_JOURNAL_LIMIT.defaultBytes,
          maxBytes: this.maxBytes,
        })
      })

    // append() can be fire-and-forget. Keep the original promise for
    // record(), which reports the write failure to its caller.
    void this.writeQueue.catch(error => logSafeError('[outcomes] append failed', error))
    return record
  }

  async waitForPending(): Promise<void> {
    await this.writeQueue.catch(() => undefined)
  }

  /**
   * Append and report whether the line reached the disk. A ledger that cannot
   * write must say so, and the caller must keep its own result: a bookkeeping
   * failure is not a failed test run.
   */
  async record(input: OutcomeRecordInput): Promise<{ record: OutcomeRecord; ok: boolean; error?: string }> {
    const record = this.append(input)
    try {
      await this.writeQueue
      return { record, ok: true }
    } catch (error) {
      return { record, ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  private async parseAll(): Promise<{ records: OutcomeRecord[]; skippedLines: number }> {
    await this.waitForPending()
    let raw = ''
    try {
      raw = (await readTextFileCapped(
        this.filePath,
        this.maxBytes,
        'AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES',
      )) ?? ''
    } catch (error) {
      if (error instanceof FileTooLargeError) throw error
      return { records: [], skippedLines: 0 }
    }
    const records: OutcomeRecord[] = []
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as OutcomeRecord
        if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string' || typeof parsed.at !== 'string') {
          skippedLines += 1
          continue
        }
        records.push({
          ...parsed,
          version: 1,
          evidence: parsed.evidence ?? {},
        })
      } catch {
        skippedLines += 1
      }
    }
    return { records, skippedLines }
  }

  /**
   * Every record, in file order, with the lines that could not be parsed. The
   * product metrics need the whole ledger, not a page of it.
   */
  async all(): Promise<{ records: OutcomeRecord[]; skippedLines: number }> {
    return this.parseAll()
  }

  /** One record by its own id, used when a reflection cites it. */
  async get(id: string): Promise<OutcomeRecord | null> {
    const { records } = await this.parseAll()
    return records.find((record) => record.id === id) ?? null
  }

  /** One record by the test run id it carries, which is the id a caller sees. */
  async findByRunId(runId: string): Promise<OutcomeRecord | null> {
    const { records } = await this.parseAll()
    return records.find((record) => record.evidence.runId === runId) ?? null
  }

  async query(filter: OutcomeFilter = {}): Promise<OutcomeQueryResult> {
    const { records: all, skippedLines } = await this.parseAll()
    const matched = all.filter((record) => {
      if (filter.source && record.source !== filter.source) return false
      if (filter.kind && record.kind !== filter.kind) return false
      if (filter.outcome && record.outcome !== filter.outcome) return false
      if (filter.project && record.evidence.project !== filter.project) return false
      if (filter.runId && record.evidence.runId !== filter.runId) return false
      if (filter.since && record.at < filter.since) return false
      if (filter.until && record.at > filter.until) return false
      return true
    })
    const ordered = filter.order === 'oldest' ? matched : [...matched].reverse()
    const limit = Math.max(1, Math.min(filter.limit ?? 20, 500))
    return {
      records: ordered.slice(0, limit),
      total: matched.length,
      skippedLines,
      file: this.filePath,
    }
  }

  /**
   * The trend over the newest `limit` matching records, plus the last failure
   * and the current streak from the whole matching history. Counts come from
   * stored lines; nothing here is estimated.
   */
  async trend(
    filter: OutcomeFilter = {},
  ): Promise<OutcomeTrend & { file: string; since: string | null; skippedLines: number }> {
    const { records: all, skippedLines } = await this.parseAll()
    const matched = all.filter((record) => {
      if (filter.source && record.source !== filter.source) return false
      if (filter.kind && record.kind !== filter.kind) return false
      if (filter.project && record.evidence.project !== filter.project) return false
      if (filter.since && record.at < filter.since) return false
      if (filter.until && record.at > filter.until) return false
      return true
    })
    const ordered = filter.order === 'oldest' ? matched : [...matched].reverse()
    const limit = Math.max(1, Math.min(filter.limit ?? 50, 500))
    const window = ordered.slice(0, limit)

    const green = window.filter((r) => r.outcome === 'success').length
    const red = window.filter((r) => r.outcome === 'failed').length
    const unknown = window.filter((r) => r.outcome === 'unknown' || r.outcome === 'partial').length

    const failedMatches = matched.filter((r) => r.outcome === 'failed')
    const successMatches = matched.filter((r) => r.outcome === 'success')
    const lastFailureRecord = failedMatches.length > 0 ? failedMatches[failedMatches.length - 1]! : null
    const lastSuccessRecord = successMatches.length > 0 ? successMatches[successMatches.length - 1]! : null

    let streak: { outcome: OutcomeStatus; count: number } | null = null
    for (const record of [...matched].reverse()) {
      if (!streak) {
        streak = { outcome: record.outcome, count: 1 }
        continue
      }
      if (streak.outcome !== record.outcome) break
      streak.count += 1
    }

    const durations = window
      .map((r) => r.evidence.durationMs)
      .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))

    const group = (key: (record: OutcomeRecord) => string): Array<{ name: string; runs: number; green: number; red: number; unknown: number }> => {
      const map = new Map<string, { runs: number; green: number; red: number; unknown: number }>()
      for (const record of window) {
        const name = key(record)
        const entry = map.get(name) ?? { runs: 0, green: 0, red: 0, unknown: 0 }
        entry.runs += 1
        if (record.outcome === 'success') entry.green += 1
        else if (record.outcome === 'failed') entry.red += 1
        else entry.unknown += 1
        map.set(name, entry)
      }
      return [...map.entries()]
        .map(([name, entry]) => ({ name, ...entry }))
        .sort((a, b) => b.runs - a.runs || a.name.localeCompare(b.name))
    }

    return {
      runs: window.length,
      green,
      red,
      unknown,
      successRate: window.length > 0 ? Number((green / window.length).toFixed(4)) : null,
      currentStreak: streak,
      lastFailure: lastFailureRecord
        ? {
            id: lastFailureRecord.id,
            at: lastFailureRecord.at,
            ...(lastFailureRecord.evidence.project ? { project: lastFailureRecord.evidence.project } : {}),
            kind: lastFailureRecord.kind,
            ...(lastFailureRecord.evidence.failures?.[0]?.test
              ? { firstFailure: lastFailureRecord.evidence.failures[0]!.test }
              : {}),
          }
        : null,
      lastSuccess: lastSuccessRecord
        ? {
            id: lastSuccessRecord.id,
            at: lastSuccessRecord.at,
            ...(lastSuccessRecord.evidence.project ? { project: lastSuccessRecord.evidence.project } : {}),
            kind: lastSuccessRecord.kind,
          }
        : null,
      medianDurationMs: median(durations),
      byProject: group((record) => record.evidence.project ?? '(unknown project)').map((entry) => ({
        project: entry.name,
        runs: entry.runs,
        green: entry.green,
        red: entry.red,
        unknown: entry.unknown,
      })),
      bySource: group((record) => record.source).map((entry) => ({
        source: entry.name,
        runs: entry.runs,
        green: entry.green,
        red: entry.red,
        unknown: entry.unknown,
      })),
      file: this.filePath,
      since: filter.since ?? null,
      skippedLines,
    }
  }
}
