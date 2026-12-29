import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { redactText } from '../lib/redact.js'
import type { Config } from '../config.js'
import type { CachedCatalog, SourceRecord, SourceStore } from '../store/sources.js'
import type { SkillStore } from '../store/skills.js'
import { AUTO_DOWNLOAD_REASON_PREFIX } from '../lib/skills-extension.js'
import { diffCatalogEntries, loadCatalog, type CatalogDiff } from './catalog.js'
import { importSkillEntry } from './import.js'

export type SkillSyncTrigger = 'startup' | 'interval' | 'manual'

export interface SkillSyncSourceResult {
  id: string
  label: string
  kind: SourceRecord['kind']
  status: 'ok' | 'skipped' | 'error'
  entries: number
  /** R546: catalog entries downloaded into the skill store by this source. */
  downloaded?: number
  /** R546: entries omitted or rejected during auto-download. */
  rejected?: number
  /** R546: bounded names and reasons of rejected/skipped auto-download entries. */
  rejectedSkills?: Array<{ name: string; reason: string }>
  reason?: 'backoff' | 'limit' | 'refresh_failed' | 'exception'
  error?: string
  backoffUntil?: string
  diff?: CatalogDiff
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
  downloaded?: number
  rejected?: number
  sources: SkillSyncSourceResult[]
  diff: SkillSyncRunDiff
  skippedReason?: 'already_running'
}

export interface SkillSyncRunDiff {
  added: number
  removed: number
  changed: number
}

export interface SkillSyncDiffEvent extends CatalogDiff {
  runId: string
  trigger: SkillSyncTrigger
  sourceId: string
  sourceKind: SourceRecord['kind']
  sourceLabel: string
}

export interface SkillSyncServiceOptions {
  onDiff?: (event: SkillSyncDiffEvent) => Promise<void> | void
  /** R545: when present, new or changed catalog entries are downloaded into the skill store and then published by Skills over MCP. */
  skills?: SkillStore
  /** Set false to keep catalog-only sync while a skill store is supplied. */
  autoDownload?: boolean
  /** R546: allow baseline auto-download for built-in sources; defaults to config.skillSyncAutoDownloadBuiltins (false). */
  autoDownloadBuiltins?: boolean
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

import { SKILL_SYNC_MAX_BACKOFFS, SKILL_SYNC_MAX_RUNS, SKILL_SYNC_MAX_STATE_BYTES } from './sync-constants.js'
export { SKILL_SYNC_MAX_BACKOFFS, SKILL_SYNC_MAX_RUNS, SKILL_SYNC_MAX_STATE_BYTES }
export const SKILL_SYNC_RUNS_MAX_AGE_MS = 30 * 24 * 60 * 60_000
export const SKILL_SYNC_BACKOFF_MAX_AGE_MS = 7 * 24 * 60 * 60_000
const MAX_HISTORY = SKILL_SYNC_MAX_RUNS
const MAX_ERROR_CHARS = 240
const MAX_STATE_BYTES = SKILL_SYNC_MAX_STATE_BYTES
const MAX_STATE_BACKOFFS = SKILL_SYNC_MAX_BACKOFFS
const MAX_SOURCE_RESULTS = 100
const MAX_DIFF_LIST = 50

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  const clean = redactText(message).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_ERROR_CHARS)
  return clean || 'sync failed'
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return redactText(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)
}

function cleanStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .slice(0, MAX_DIFF_LIST)
    .map((item) => cleanText(item, 160))
    .filter(Boolean)
}

function parseDiff(raw: unknown): CatalogDiff | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const row = raw as Record<string, unknown>
  const num = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
  return {
    baseline: row.baseline === true,
    added: num(row.added),
    removed: num(row.removed),
    changed: num(row.changed),
    addedSkills: cleanStringList(row.addedSkills),
    removedSkills: cleanStringList(row.removedSkills),
    changedSkills: cleanStringList(row.changedSkills),
  }
}

function emptyDiff(): SkillSyncRunDiff {
  return { added: 0, removed: 0, changed: 0 }
}

function parseRun(raw: unknown): SkillSyncRun | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const runId = cleanText(row.id, 120)
  if (!runId || typeof row.startedAt !== 'string' || typeof row.finishedAt !== 'string') return null
  const num = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
  const sources: SkillSyncSourceResult[] = []
  if (Array.isArray(row.sources)) {
    for (const item of row.sources.slice(0, MAX_SOURCE_RESULTS)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue
      const src = item as Record<string, unknown>
      const id = cleanText(src.id, 120)
      if (!id) continue
      const status: SkillSyncSourceResult['status'] = src.status === 'ok' || src.status === 'skipped' || src.status === 'error' ? src.status : 'error'
      const kind: SourceRecord['kind'] = src.kind === 'github' || src.kind === 'git' || src.kind === 'url' || src.kind === 'skills-sh' || src.kind === 'mcp' ? src.kind : 'url'
      const reason = src.reason === 'backoff' || src.reason === 'limit' || src.reason === 'refresh_failed' || src.reason === 'exception' ? src.reason : undefined
      const rawError = cleanText(src.error, MAX_ERROR_CHARS)
      const rawBackoff = cleanText(src.backoffUntil, 80)
      const diff = parseDiff(src.diff)
      const rejectedSkills: Array<{ name: string; reason: string }> = []
      if (Array.isArray(src.rejectedSkills)) {
        for (const rawRejected of src.rejectedSkills.slice(0, MAX_DIFF_LIST)) {
          if (!rawRejected || typeof rawRejected !== 'object' || Array.isArray(rawRejected)) continue
          const row = rawRejected as Record<string, unknown>
          const name = cleanText(row.name, 120)
          const reason = cleanText(row.reason, MAX_ERROR_CHARS)
          if (name && reason) rejectedSkills.push({ name, reason })
        }
      }
      sources.push({
        id,
        label: cleanText(src.label, 120) || id,
        kind,
        status,
        entries: num(src.entries),
        downloaded: num(src.downloaded),
        rejected: num(src.rejected),
        ...(rejectedSkills.length > 0 ? { rejectedSkills } : {}),
        ...(reason ? { reason } : {}),
        ...(rawError ? { error: rawError } : {}),
        ...(rawBackoff && Number.isFinite(Date.parse(rawBackoff)) ? { backoffUntil: new Date(Date.parse(rawBackoff)).toISOString() } : {}),
        ...(diff ? { diff } : {}),
      })
    }
  }
  const rawDiff = row.diff && typeof row.diff === 'object' && !Array.isArray(row.diff) ? (row.diff as Record<string, unknown>) : null
  const diff: SkillSyncRunDiff = rawDiff ? { added: num(rawDiff.added), removed: num(rawDiff.removed), changed: num(rawDiff.changed) } : emptyDiff()
  return {
    id: runId,
    trigger: row.trigger === 'startup' || row.trigger === 'interval' || row.trigger === 'manual' ? row.trigger : 'interval',
    startedAt: cleanText(row.startedAt, 80),
    finishedAt: cleanText(row.finishedAt, 80),
    durationMs: num(row.durationMs),
    fetched: num(row.fetched),
    skipped: num(row.skipped),
    errors: num(row.errors),
    entries: num(row.entries),
    downloaded: num(row.downloaded),
    rejected: num(row.rejected),
    sources,
    diff,
    ...(row.skippedReason === 'already_running' ? { skippedReason: 'already_running' as const } : {}),
  }
}


/** R534: age/count retention for persisted sync runs and source backoffs. */
export function pruneSkillSyncRetention(
  runs: readonly SkillSyncRun[],
  backoffs: Record<string, BackoffState>,
  nowMs: number,
): { runs: SkillSyncRun[]; backoffs: Record<string, BackoffState>; changed: boolean } {
  const keptRuns = runs.filter((run) => {
    const startedMs = Date.parse(run.startedAt)
    return Number.isFinite(startedMs) && nowMs - startedMs <= SKILL_SYNC_RUNS_MAX_AGE_MS
  }).slice(0, MAX_HISTORY)
  const keptBackoffs: Record<string, BackoffState> = {}
  for (const [id, backoff] of Object.entries(backoffs).slice(0, MAX_STATE_BACKOFFS)) {
    const untilMs = Date.parse(backoff.until)
    if (!Number.isFinite(untilMs)) continue
    if (untilMs < nowMs - SKILL_SYNC_BACKOFF_MAX_AGE_MS) continue
    keptBackoffs[id] = backoff
  }
  const changed = keptRuns.length !== runs.length || Object.keys(keptBackoffs).length !== Object.keys(backoffs).length
  return { runs: keptRuns, backoffs: keptBackoffs, changed }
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
    for (const [rawId, value] of Object.entries(row.backoffs as Record<string, unknown>).slice(0, MAX_STATE_BACKOFFS)) {
      const id = cleanText(rawId, 120)
      if (!id || !value || typeof value !== 'object' || Array.isArray(value)) continue
      const entry = value as Record<string, unknown>
      const until = typeof entry.until === 'string' ? Date.parse(entry.until) : Number.NaN
      const failures = typeof entry.failures === 'number' && Number.isFinite(entry.failures) ? Math.max(1, Math.round(entry.failures)) : 0
      if (!Number.isFinite(until) || failures === 0) continue
      backoffs[id] = {
        failures: Math.min(1000, failures),
        until: new Date(until).toISOString(),
        lastError: cleanText(entry.lastError, MAX_ERROR_CHARS),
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
    private readonly options: SkillSyncServiceOptions = {},
  ) {
    this.stateFile = join(config.home, 'skill-sync-state.json')
  }

  private async loadState(): Promise<void> {
    if (this.loaded) return
    if (this.loading) return this.loading
    this.loading = (async () => {
      try {
        const info = await stat(this.stateFile)
        if (!info.isFile() || info.size > MAX_STATE_BYTES) throw new Error('state file too large')
        const raw = await readFile(this.stateFile, 'utf8')
        const parsed = parseState(JSON.parse(raw))
        // R536: keep raw loaded state so explicit retention can report and
        // archive/shrink exactly what it removes; saveState still prunes.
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

  /** R536: explicit retention prune with dry-run support; saves only when changed. */
  async pruneRetention(
    nowMs: number = Date.now(),
    options: { dryRun?: boolean } = {},
  ): Promise<{ changed: boolean; droppedRuns: number; droppedBackoffs: number; runs: number; backoffs: number }> {
    // R536: explicit retention reads the persisted file so it matches the
    // retention status view even when the service already loaded an older state.
    let runs: SkillSyncRun[]
    let backoffs: Record<string, BackoffState>
    try {
      const info = await stat(this.stateFile)
      if (!info.isFile() || info.size > MAX_STATE_BYTES) throw new Error('state file unavailable')
      const parsed = parseState(JSON.parse(await readFile(this.stateFile, 'utf8')))
      runs = parsed.runs
      backoffs = parsed.backoffs
    } catch {
      await this.loadState()
      runs = this.runs
      backoffs = this.backoffs
    }
    const retained = pruneSkillSyncRetention(runs, backoffs, nowMs)
    const droppedRuns = Math.max(0, runs.length - retained.runs.length)
    const droppedBackoffs = Math.max(0, Object.keys(backoffs).length - Object.keys(retained.backoffs).length)
    if (retained.changed && options.dryRun !== true) {
      this.runs = retained.runs
      this.backoffs = retained.backoffs
      this.loaded = true
      await this.saveState()
    }
    return {
      changed: retained.changed,
      droppedRuns,
      droppedBackoffs,
      runs: retained.runs.length,
      backoffs: Object.keys(retained.backoffs).length,
    }
  }

  private async saveState(pendingRun?: SkillSyncRun): Promise<void> {
    const baseRuns = pendingRun ? [pendingRun, ...this.runs] : this.runs
    const retained = pruneSkillSyncRetention(baseRuns, this.backoffs, Date.now())
    let runs = retained.runs.slice(0, MAX_HISTORY)
    let backoffs = retained.backoffs
    let payload: PersistedSkillSyncState = { version: 1, runs, backoffs }
    // R534: size retention; shrink oldest runs/backoffs until under the state cap.
    while (Buffer.byteLength(JSON.stringify(payload), 'utf8') > MAX_STATE_BYTES && (runs.length > 0 || Object.keys(backoffs).length > 0)) {
      if (Object.keys(backoffs).length > 0) {
        const entries = Object.entries(backoffs)
        backoffs = Object.fromEntries(entries.slice(0, Math.max(0, entries.length - Math.max(1, Math.ceil(entries.length / 2)))))
      } else {
        runs = runs.slice(0, Math.max(0, runs.length - Math.max(1, Math.ceil(runs.length / 2))))
      }
      payload = { version: 1, runs, backoffs }
    }
    try {
      await mkdir(dirname(this.stateFile), { recursive: true, mode: 0o700 })
      const temp = `${this.stateFile}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`
      await writeFile(temp, `${JSON.stringify(payload, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      await rename(temp, this.stateFile)
    } catch (error) {
      console.warn('[skill-sync] state persist failed', safeError(error))
    } finally {
      this.runs = runs
      this.backoffs = backoffs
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
        downloaded: 0,
        rejected: 0,
        sources: [],
        diff: emptyDiff(),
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
    const runId = `skill-sync-${startedMs}-${Math.random().toString(36).slice(2, 8)}`
    const results: SkillSyncSourceResult[] = []
    const runDiff: SkillSyncRunDiff = emptyDiff()
    let fetched = 0
    let skipped = 0
    let errors = 0
    let entries = 0
    let downloaded = 0
    let rejected = 0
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
        downloaded: 0,
        rejected: 0,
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
          downloaded: 0,
          rejected: 0,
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
          downloaded: 0,
          rejected: 0,
          reason: 'backoff',
          backoffUntil: backoff.until,
        })
        continue
      }
      try {
        let previous: CachedCatalog | null = null
        try {
          previous = await this.store.readCatalog(source.id)
        } catch {
          previous = null
        }
        const result = await loadCatalog({ source, store: this.store, config: this.config, refresh: true })
        if (result.refreshFailed) {
          const rawMessage = (await this.store.get(source.id))?.lastError ?? 'Catalog refresh failed; cached entries retained.'
          const message = redactText(rawMessage).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_ERROR_CHARS) || 'Catalog refresh failed; cached entries retained.'
          const failures = (this.backoffs[source.id]?.failures ?? 0) + 1
          const until = new Date(Date.now() + this.backoffDelayMs(failures)).toISOString()
          this.backoffs[source.id] = { failures, until, lastError: message }
          errors += 1
          results.push({
            id: source.id,
            label: source.label,
            kind: source.kind,
            status: 'error',
            entries: result.catalog.entries.length,
            downloaded: 0,
            rejected: 0,
            reason: 'refresh_failed',
            error: message,
            backoffUntil: until,
          })
        } else {
          delete this.backoffs[source.id]
          fetched += 1
          entries += result.catalog.entries.length
          const diff = diffCatalogEntries(previous?.entries ?? null, result.catalog.entries)
          if (!diff.baseline) {
            runDiff.added += diff.added
            runDiff.removed += diff.removed
            runDiff.changed += diff.changed
          }
          // R545: automatically download new/changed catalog skills into the
          // skill store. Existing local edits are never overwritten: only a
          // record already owned by this source is refreshed. A baseline run
          // seeds the store once; later runs only touch added or changed entries.
          let sourceDownloaded = 0
          let sourceRejected = 0
          const sourceRejectedSkills: Array<{ name: string; reason: string }> = []
          const rejectDownload = (name: string, reason: unknown): void => {
            sourceRejected += 1
            rejected += 1
            if (sourceRejectedSkills.length < MAX_DIFF_LIST) {
              sourceRejectedSkills.push({ name: cleanText(name, 120), reason: safeError(reason) })
            }
          }
          if (this.options.skills && this.options.autoDownload !== false) {
            const autoDownloadBuiltins = this.options.autoDownloadBuiltins ?? this.config.skillSyncAutoDownloadBuiltins === true
            const prior = new Map((previous?.entries ?? []).map((entry) => [
              `${entry.name.trim().toLowerCase()}\u0000${(entry.path ?? '').trim()}`,
              entry,
            ]))
            const candidates = result.catalog.entries.filter((entry) => {
              if (!entry.url && !entry.instructions) return false
              // Built-in directories have large shared catalogs; seeding a
              // fresh home must not download every entry at boot unless the
              // operator explicitly opts in (R546, off by default). Their new
              // or changed entries still download on later non-baseline runs.
              if (diff.baseline && source.builtin && !autoDownloadBuiltins) return false
              if (diff.baseline) return true
              const key = `${entry.name.trim().toLowerCase()}\u0000${(entry.path ?? '').trim()}`
              const old = prior.get(key)
              return !old || old.description !== entry.description || old.url !== entry.url ||
                old.path !== entry.path || old.instructions !== entry.instructions
            })
            for (const entry of candidates) {
              try {
                const existing = await this.options.skills.read(entry.name)
                if (existing) {
                  if (existing.source !== source.id) {
                    rejectDownload(entry.name, 'a local skill with this name exists; not overwritten')
                    continue
                  }
                  const versions = await this.options.skills.listVersions(existing.slug)
                  // listVersions returns newest first.
                  if (!versions[0]?.reason?.startsWith(AUTO_DOWNLOAD_REASON_PREFIX)) {
                    rejectDownload(entry.name, 'local edit is protected (not auto-managed)')
                    continue
                  }
                }
                await importSkillEntry({
                  source,
                  entry,
                  skills: this.options.skills,
                  config: this.config,
                  overwrite: Boolean(existing),
                  reason: `${AUTO_DOWNLOAD_REASON_PREFIX}${source.label}`,
                })
                downloaded += 1
                sourceDownloaded += 1
              } catch (error) {
                rejectDownload(entry.name, error)
                console.warn('[skill-sync] download skipped', source.id, entry.name, safeError(error))
              }
            }
          }
          results.push({
            id: source.id,
            label: source.label,
            kind: source.kind,
            status: 'ok',
            entries: result.catalog.entries.length,
            downloaded: sourceDownloaded,
            rejected: sourceRejected,
            ...(sourceRejectedSkills.length > 0 ? { rejectedSkills: sourceRejectedSkills } : {}),
            diff,
          })
          if (!diff.baseline && diff.added + diff.removed + diff.changed > 0) {
            try {
              await this.options.onDiff?.({
                ...diff,
                runId,
                trigger,
                sourceId: source.id,
                sourceKind: source.kind,
                sourceLabel: source.label,
              })
            } catch (error) {
              console.warn('[skill-sync] diff notification failed', safeError(error))
            }
          }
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
          downloaded: 0,
          rejected: 0,
          reason: 'exception',
          error: message,
          backoffUntil: until,
        })
      }
    }
    const finishedAt = new Date()
    const run: SkillSyncRun = {
      id: runId,
      trigger,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: Math.max(0, finishedAt.getTime() - startedMs),
      fetched,
      skipped,
      errors,
      entries,
      downloaded,
      rejected,
      sources: results,
      diff: runDiff,
    }
    const outcome = results.map((item) => `${item.id}:${item.status}${item.reason ? `:${item.reason}` : ''}${item.status === 'ok' ? `:${item.entries}` : ''}`).join(',')
    console.log(
      `[skill-sync] run=${run.id} trigger=${run.trigger}       fetched=${run.fetched} skipped=${run.skipped} errors=${run.errors} entries=${run.entries} downloaded=${downloaded} rejected=${rejected} diff=+${run.diff.added}/-${run.diff.removed}/~${run.diff.changed} durationMs=${run.durationMs} sources=${outcome || 'none'}`,
    )
    // Publish the finished run and schedule the next tick only after the state
    // write completes, so status() never exposes a run that is not persisted.
    await this.saveState(run)
    return run
  }

  /** Load persisted runs once so status() shows the last run even while auto sync is disabled. */
  async hydrate(): Promise<void> {
    await this.loadState()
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
