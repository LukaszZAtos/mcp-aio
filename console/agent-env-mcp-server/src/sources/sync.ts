import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Config } from '../config.js'
import type { SourceRecord, SourceStore } from '../store/sources.js'
import { loadCatalog } from './catalog.js'

export type SkillSyncTrigger = 'startup' | 'interval' | 'manual'

export interface SkillSyncSourceResult {
  id: string
  label: string
  kind: SourceRecord['kind']
  status: 'ok' | 'skipped' | 'error'
  entries: number
  reason?: 'backoff' | 'limit' | 'refresh_failed' | 'exception'
  error?: string
  backoffUntil?: string
}

export interface SkillSyncRun {
  id: string
  trigger: SkillSyncTrigger
  startedAt: string
  finishedAt: string
  durationMs: number
  fetched: number
  skipped: number
  errors: number
  entries: number
  sources: SkillSyncSourceResult[]
  skippedReason?: 'already_running'
}

interface BackoffState {
  failures: number
  until: string
  lastError: string
}

interface PersistedSkillSyncState {
  version: 1
  runs: SkillSyncRun[]
  backoffs: Record<string, BackoffState>
}

export interface SkillSyncStatus {
  enabled: boolean
  intervalMs: number
  maxSources: number
  backoffMs: number
  running: boolean
  nextRunAt: string | null
  lastRun: SkillSyncRun | null
  runs: SkillSyncRun[]
  backoffCount: number
}

const MAX_HISTORY = 20
const MAX_ERROR_CHARS = 240

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_ERROR_CHARS) || 'sync failed'
}

function parseRun(raw: unknown): SkillSyncRun | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  if (typeof row.id !== 'string' || typeof row.startedAt !== 'string' || typeof row.finishedAt !== 'string') return null
  const sources = Array.isArray(row.sources)
    ? row.sources.filter((item): item is SkillSyncSourceResult => Boolean(item && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string'))
    : []
  return {
    id: row.id,
    trigger: row.trigger === 'startup' || row.trigger === 'interval' || row.trigger === 'manual' ? row.trigger : 'interval',
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    durationMs: typeof row.durationMs === 'number' && Number.isFinite(row.durationMs) ? Math.max(0, Math.round(row.durationMs)) : 0,
    fetched: typeof row.fetched === 'number' && Number.isFinite(row.fetched) ? Math.max(0, Math.round(row.fetched)) : 0,
    skipped: typeof row.skipped === 'number' && Number.isFinite(row.skipped) ? Math.max(0, Math.round(row.skipped)) : 0,
    errors: typeof row.errors === 'number' && Number.isFinite(row.errors) ? Math.max(0, Math.round(row.errors)) : 0,
    entries: typeof row.entries === 'number' && Number.isFinite(row.entries) ? Math.max(0, Math.round(row.entries)) : 0,
    sources,
  }
}

function parseState(raw: unknown): PersistedSkillSyncState {
  const empty: PersistedSkillSyncState = { version: 1, runs: [], backoffs: {} }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty
  const row = raw as Record<string, unknown>
  const runs = Array.isArray(row.runs)
    ? row.runs.map(parseRun).filter((run): run is SkillSyncRun => run !== null).slice(0, MAX_HISTORY)
    : []
  const backoffs: Record<string, BackoffState> = {}
  if (row.backoffs && typeof row.backoffs === 'object' && !Array.isArray(row.backoffs)) {
    for (const [id, value] of Object.entries(row.backoffs as Record<string, unknown>)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue
      const entry = value as Record<string, unknown>
      const until = typeof entry.until === 'string' ? Date.parse(entry.until) : Number.NaN
      const failures = typeof entry.failures === 'number' && Number.isFinite(entry.failures) ? Math.max(1, Math.round(entry.failures)) : 0
      if (!Number.isFinite(until) || failures === 0) continue
      backoffs[id] = {
        failures,
        until: new Date(until).toISOString(),
        lastError: typeof entry.lastError === 'string' ? entry.lastError.slice(0, MAX_ERROR_CHARS) : '',
      }
    }
  }
  return { version: 1, runs, backoffs }
}

/**
 * R527: automatic skill catalog sync.
 * Runs on server start and then on the configured interval. One process-wide
 * lock prevents overlapping runs, per-source backoff skips failing sources and
 * every run is logged and persisted for the Sources panel.
 */
export class SkillSyncService {
  private readonly stateFile: string
  private loaded = false
  private loading: Promise<void> | null = null
  private runs: SkillSyncRun[] = []
  private backoffs: Record<string, BackoffState> = {}
  private running: Promise<SkillSyncRun> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private nextRunAt: string | null = null
  private started = false

  constructor(
    private readonly store: SourceStore,
    private readonly config: Config,
  ) {
    this.stateFile = join(config.home, 'skill-sync-state.json')
  }

  private async loadState(): Promise<void> {
    if (this.loaded) return
    if (this.loading) return this.loading
    this.loading = (async () => {
      try {
        const raw = await readFile(this.stateFile, 'utf8')
        const parsed = parseState(JSON.parse(raw))
        this.runs = parsed.runs
        this.backoffs = parsed.backoffs
      } catch {
        this.runs = []
        this.backoffs = {}
      } finally {
        this.loaded = true
        this.loading = null
      }
    })()
    return this.loading
  }

  private async saveState(): Promise<void> {
    const payload: PersistedSkillSyncState = {
      version: 1,
      runs: this.runs.slice(0, MAX_HISTORY),
      backoffs: this.backoffs,
    }
    try {
      await mkdir(dirname(this.stateFile), { recursive: true })
      const temp = `${this.stateFile}.${process.pid}.tmp`
      await writeFile(temp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
      await rename(temp, this.stateFile)
    } catch (error) {
      console.warn('[skill-sync] state persist failed', safeError(error))
    }
  }

  private backoffDelayMs(failures: number): number {
    const base = Math.max(10, this.config.skillSyncBackoffMs)
    const cap = Math.max(base, this.config.skillSyncIntervalMs)
    const exponent = Math.max(0, Math.min(10, failures - 1))
    return Math.min(cap, base * 2 ** exponent)
  }

  /** Sync every configured skill source once. Never overlaps with an active run. */
  async runOnce(trigger: SkillSyncTrigger = 'manual'): Promise<SkillSyncRun> {
    const startedAt = new Date()
    if (this.running) {
      return {
        id: `skill-sync-${startedAt.getTime()}-skipped`,
        trigger,
        startedAt: startedAt.toISOString(),
        finishedAt: startedAt.toISOString(),
        durationMs: 0,
        fetched: 0,
        skipped: 0,
        errors: 0,
        entries: 0,
        sources: [],
        skippedReason: 'already_running',
      }
    }
    const execution = this.execute(trigger, startedAt)
    this.running = execution
    try {
      return await execution
    } finally {
      this.running = null
    }
  }

  private async execute(trigger: SkillSyncTrigger, startedAt: Date): Promise<SkillSyncRun> {
    await this.loadState()
    const startedMs = startedAt.getTime()
    const results: SkillSyncSourceResult[] = []
    let fetched = 0
    let skipped = 0
    let errors = 0
    let entries = 0
    let sources: SourceRecord[]
    try {
      sources = await this.store.list()
    } catch (error) {
      sources = []
      errors += 1
      results.push({
        id: 'sources',
        label: 'Configured sources',
        kind: 'url',
        status: 'error',
        entries: 0,
        reason: 'exception',
        error: safeError(error),
      })
    }
    const skillSources = sources.filter((source) => source.kind !== 'mcp')
    const maxSources = Math.max(1, this.config.skillSyncMaxSources)
    for (const [index, source] of skillSources.entries()) {
      if (index >= maxSources) {
        skipped += 1
        results.push({
          id: source.id,
          label: source.label,
          kind: source.kind,
          status: 'skipped',
          entries: 0,
          reason: 'limit',
        })
        continue
      }
      const nowMs = Date.now()
      const backoff = this.backoffs[source.id]
      if (backoff && Date.parse(backoff.until) > nowMs) {
        skipped += 1
        results.push({
          id: source.id,
          label: source.label,
          kind: source.kind,
          status: 'skipped',
          entries: 0,
          reason: 'backoff',
          backoffUntil: backoff.until,
        })
        continue
      }
      try {
        const result = await loadCatalog({ source, store: this.store, config: this.config, refresh: true })
        if (result.refreshFailed) {
          const message = (await this.store.get(source.id))?.lastError ?? 'Catalog refresh failed; cached entries retained.'
          const failures = (this.backoffs[source.id]?.failures ?? 0) + 1
          const until = new Date(Date.now() + this.backoffDelayMs(failures)).toISOString()
          this.backoffs[source.id] = { failures, until, lastError: message.slice(0, MAX_ERROR_CHARS) }
          errors += 1
          results.push({
            id: source.id,
            label: source.label,
            kind: source.kind,
            status: 'error',
            entries: result.catalog.entries.length,
            reason: 'refresh_failed',
            error: message.slice(0, MAX_ERROR_CHARS),
            backoffUntil: until,
          })
        } else {
          delete this.backoffs[source.id]
          fetched += 1
          entries += result.catalog.entries.length
          results.push({
            id: source.id,
            label: source.label,
            kind: source.kind,
            status: 'ok',
            entries: result.catalog.entries.length,
          })
        }
      } catch (error) {
        const message = safeError(error)
        const failures = (this.backoffs[source.id]?.failures ?? 0) + 1
        const until = new Date(Date.now() + this.backoffDelayMs(failures)).toISOString()
        this.backoffs[source.id] = { failures, until, lastError: message }
        errors += 1
        results.push({
          id: source.id,
          label: source.label,
          kind: source.kind,
          status: 'error',
          entries: 0,
          reason: 'exception',
          error: message,
          backoffUntil: until,
        })
      }
    }
    const finishedAt = new Date()
    const run: SkillSyncRun = {
      id: `skill-sync-${startedMs}-${Math.random().toString(36).slice(2, 8)}`,
      trigger,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: Math.max(0, finishedAt.getTime() - startedMs),
      fetched,
      skipped,
      errors,
      entries,
      sources: results,
    }
    this.runs.unshift(run)
    this.runs = this.runs.slice(0, MAX_HISTORY)
    const outcome = results.map((item) => `${item.id}:${item.status}${item.reason ? `:${item.reason}` : ''}${item.status === 'ok' ? `:${item.entries}` : ''}`).join(',')
    console.log(
      `[skill-sync] run=${run.id} trigger=${run.trigger} fetched=${run.fetched} skipped=${run.skipped} errors=${run.errors} entries=${run.entries} durationMs=${run.durationMs} sources=${outcome || 'none'}`,
    )
    await this.saveState()
    return run
  }

  /** Start the startup run and schedule the interval timer. */
  start(): void {
    if (!this.config.skillSyncEnabled || this.started) return
    this.started = true
    void this.runOnce('startup').finally(() => this.scheduleNext())
  }

  stop(): void {
    this.started = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.nextRunAt = null
  }

  private scheduleNext(): void {
    if (!this.started || !this.config.skillSyncEnabled) return
    if (this.timer) clearTimeout(this.timer)
    const interval = Math.max(10, this.config.skillSyncIntervalMs)
    this.nextRunAt = new Date(Date.now() + interval).toISOString()
    this.timer = setTimeout(() => {
      this.timer = null
      this.nextRunAt = null
      void this.runOnce('interval').finally(() => this.scheduleNext())
    }, interval)
    this.timer.unref?.()
  }

  status(): SkillSyncStatus {
    return {
      enabled: this.config.skillSyncEnabled,
      intervalMs: this.config.skillSyncIntervalMs,
      maxSources: this.config.skillSyncMaxSources,
      backoffMs: this.config.skillSyncBackoffMs,
      running: this.running !== null,
      nextRunAt: this.nextRunAt,
      lastRun: this.runs[0] ?? null,
      runs: this.runs.slice(0, 10),
      backoffCount: Object.keys(this.backoffs).length,
    }
  }
}
