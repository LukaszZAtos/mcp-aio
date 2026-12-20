/**
 * R10: skill promotion registry and gate.
 *
 * A new skill starts as `candidate`. The registry collects skill runs from the
 * trace log, one snapshot per state change in an append-only JSONL file, and
 * evaluates the same thresholds every time:
 *
 * - at least 5 successful runs;
 * - success rate at least 90%;
 * - upper bound of the two-sided 95% Wilson interval at least 80%;
 * - average token cost no higher than the previous way (trace baseline);
 * - candidate younger than 168 hours.
 *
 * A candidate is rejected after 3 consecutive failures or when it gets too
 * old. A promoted skill is demoted when 2 consecutive runs fail or cost more
 * than the baseline. Promotions, rejections and demotions are recorded in the
 * trace as `skill_gate` events, so a demotion stays visible after a restart.
 */
import { open, readFile } from 'node:fs/promises'
import { basename, dirname } from 'node:path'

import type { Config } from '../config.js'
import { ensureDir, slugify } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { evaluateSkillRun, skillMarkerOf, type SkillRunTraceInput } from '../lib/skill-run.js'
import { wilsonUpperBound } from './promotions.js'
import type { SkillStore } from './skills.js'
import { TraceStore, type TraceEvent } from './traces.js'

export type SkillGateStatus = 'candidate' | 'promoted' | 'demoted' | 'rejected'

export interface SkillGateThresholds {
  minSuccessfulRuns: number
  minSuccessRatePct: number
  minConfidenceUpperBoundPct: number
  maxCostRatioPct: number
  candidateMaxAgeHours: number
  maxConsecutiveFailures: number
  demoteAfterBadRuns: number
  baselineCostTokens: number
}

export interface SkillGateRun {
  runId: string
  at: string
  eventId: string | null
  successful: boolean
  reasons: string[]
  calls: number
  costTokens: number
  durationMs: number
  cancelledByUser: boolean
  withinBudget: boolean
  belowCost: boolean
}

export interface SkillGateEntry {
  version: 1
  skillVersion?: string
  skillUpdatedAt?: string
  recoveredAt?: string
  skill: string
  slug: string
  status: SkillGateStatus
  registeredAt: string
  updatedAt: string
  promotedAt: string | null
  demotedAt: string | null
  rejectedAt: string | null
  statusReason: string | null
  baseline: {
    averageCostTokens: number
    source: 'explicit' | 'trace' | 'config_default'
  }
  thresholds: SkillGateThresholds
  runs: {
    total: number
    successful: number
    unsuccessful: number
    totalCostTokens: number
    totalDurationMs: number
    averageCostTokens: number
    averageDurationMs: number
    consecutiveFailures: number
    consecutiveBadRuns: number
    cancelledByUser: number
    outOfBudget: number
  }
  seenRunIds: string[]
  recent: SkillGateRun[]
  lastRun: SkillGateRun | null
}

export interface SkillGateCheck {
  name: string
  ok: boolean
  current: number | string | null
  required: number | string
  detail: string
  missing: string | null
}

export function skillGateThresholdsFromConfig(config: Config): SkillGateThresholds {
  return {
    minSuccessfulRuns: Math.max(1, Math.floor(config.skillMinSuccessfulRuns)),
    minSuccessRatePct: Math.min(100, Math.max(1, config.skillMinSuccessRatePct)),
    minConfidenceUpperBoundPct: Math.min(100, Math.max(1, config.skillMinConfidenceUpperPct)),
    maxCostRatioPct: Math.max(1, config.skillMaxCostRatioPct),
    candidateMaxAgeHours: Math.max(1, config.skillCandidateMaxAgeHours),
    maxConsecutiveFailures: Math.max(1, Math.floor(config.skillMaxConsecutiveFailures)),
    demoteAfterBadRuns: Math.max(1, Math.floor(config.skillDemoteAfterBadRuns)),
    baselineCostTokens: Math.max(1, Math.floor(config.skillBaselineCostTokens)),
  }
}

function pct(value: number): number {
  return Number((value * 100).toFixed(2))
}

function ageHours(registeredAt: string, nowMs: number): number {
  const start = Date.parse(registeredAt)
  if (!Number.isFinite(start)) return 0
  return Math.max(0, Number(((nowMs - start) / 3_600_000).toFixed(2)))
}

function emptyRuns(): SkillGateEntry['runs'] {
  return {
    total: 0,
    successful: 0,
    unsuccessful: 0,
    totalCostTokens: 0,
    totalDurationMs: 0,
    averageCostTokens: 0,
    averageDurationMs: 0,
    consecutiveFailures: 0,
    consecutiveBadRuns: 0,
    cancelledByUser: 0,
    outOfBudget: 0,
  }
}

/** Evaluate every promotion threshold and say what is still missing. */
export function skillGateChecks(entry: SkillGateEntry, nowMs: number): SkillGateCheck[] {
  const t = entry.thresholds
  const runs = entry.runs
  const checks: SkillGateCheck[] = []

  const missingRuns = Math.max(0, t.minSuccessfulRuns - runs.successful)
  checks.push({
    name: 'minimum_successful_runs',
    ok: missingRuns === 0,
    current: runs.successful,
    required: t.minSuccessfulRuns,
    detail: `${runs.successful}/${t.minSuccessfulRuns} successful run(s)${missingRuns > 0 ? `, ${missingRuns} more needed` : ''}`,
    missing: missingRuns > 0 ? `minimum_successful_runs: ${missingRuns} more successful run(s)` : null,
  })

  const rate = runs.total > 0 ? runs.successful / runs.total : null
  const rateOk = rate !== null && pct(rate) >= t.minSuccessRatePct
  checks.push({
    name: 'success_rate',
    ok: rateOk,
    current: rate === null ? null : pct(rate),
    required: t.minSuccessRatePct,
    detail:
      rate === null
        ? `no runs yet, ${t.minSuccessRatePct}% required`
        : `${pct(rate)}% (${runs.successful}/${runs.total}), ${t.minSuccessRatePct}% required`,
    missing: rateOk ? null : `success_rate: needs at least ${t.minSuccessRatePct}%, has ${rate === null ? 'no runs' : `${pct(rate)}%`}`,
  })

  const upper = runs.total > 0 ? wilsonUpperBound(runs.successful, runs.total) : null
  const upperPct = upper === null ? null : pct(upper)
  const upperOk = upperPct !== null && upperPct >= t.minConfidenceUpperBoundPct
  checks.push({
    name: 'confidence_upper_bound',
    ok: upperOk,
    current: upperPct,
    required: t.minConfidenceUpperBoundPct,
    detail:
      upperPct === null
        ? `no sample yet, upper 95% bound must be at least ${t.minConfidenceUpperBoundPct}%`
        : `upper 95% Wilson bound ${upperPct}%, must be at least ${t.minConfidenceUpperBoundPct}%`,
    missing: upperOk ? null : `confidence_upper_bound: needs at least ${t.minConfidenceUpperBoundPct}%`,
  })

  const maxCost = Number(((entry.baseline.averageCostTokens * t.maxCostRatioPct) / 100).toFixed(2))
  const costOk = runs.total > 0 && runs.averageCostTokens <= maxCost
  checks.push({
    name: 'average_cost',
    ok: costOk,
    current: runs.averageCostTokens,
    required: maxCost,
    detail:
      runs.total === 0
        ? `no runs yet, baseline is ${entry.baseline.averageCostTokens} tokens`
        : `average ${runs.averageCostTokens} tokens against baseline ${entry.baseline.averageCostTokens} tokens (limit ${maxCost})`,
    missing: costOk ? null : `average_cost: ${runs.averageCostTokens} tokens is above the ${maxCost} token limit`,
  })

  const age = ageHours(entry.registeredAt, nowMs)
  const ageOk = age <= t.candidateMaxAgeHours
  checks.push({
    name: 'candidate_age',
    ok: ageOk,
    current: age,
    required: t.candidateMaxAgeHours,
    detail: `${age}h old, limit ${t.candidateMaxAgeHours}h`,
    missing: ageOk ? null : `candidate_age: ${age}h exceeds the ${t.candidateMaxAgeHours}h limit`,
  })

  return checks
}

export class SkillGateStore {
  private writeQueue: Promise<void> = Promise.resolve()

  constructor(readonly filePath: string) {}

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  async append(entry: SkillGateEntry): Promise<{ stored: boolean; error?: string }> {
    let error: string | undefined
    this.writeQueue = this.writeQueue.catch(() => undefined).then(async () => {
      await ensureDir(dirname(this.filePath))
      const file = await open(this.filePath, 'a+')
      try {
        // Preserve a torn tail for diagnostics without merging it with the next row.
        const { size } = await file.stat()
        const last = Buffer.alloc(1)
        if (size) await file.read(last, 0, 1, size - 1)
        const separator = size && last[0] !== 10 ? '\n' : ''
        await file.appendFile(`${separator}${JSON.stringify(entry)}\n`, 'utf8')
      } finally {
        await file.close()
      }
    })
    try {
      await this.writeQueue
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    }
    return { stored: !error, ...(error ? { error } : {}) }
  }

  private async parseAll() {
    const damaged = new Set<string>()
    await this.writeQueue.catch(() => undefined)
    let raw = ''
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return { entries: [], skippedLines: 0, damaged }
    }
    const bySkill = new Map<string, SkillGateEntry>()
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as Partial<SkillGateEntry>
        if (typeof parsed.skill !== 'string' || typeof parsed.slug !== 'string' ||
            typeof parsed.registeredAt !== 'string' || !Number.isFinite(Date.parse(parsed.registeredAt)) ||
            (parsed.recoveredAt !== undefined && !Number.isFinite(Date.parse(parsed.recoveredAt))) ||
            !['candidate', 'promoted', 'demoted', 'rejected'].includes(parsed.status ?? '') ||
            !Array.isArray(parsed.seenRunIds) || !Array.isArray(parsed.recent) ||
            !Number.isFinite(parsed.baseline?.averageCostTokens) ||
            !Number.isFinite(parsed.thresholds?.minSuccessfulRuns) ||
            !Number.isFinite(parsed.runs?.total) || !Number.isFinite(parsed.runs?.successful)) {
          // A damaged demotion must not expose the preceding promoted snapshot.
          if (typeof parsed.slug === 'string') {
            bySkill.delete(parsed.slug)
            damaged.add(parsed.slug)
          }
          skippedLines += 1
          continue
        }
        damaged.delete(parsed.slug)
        bySkill.set(parsed.slug, { version: 1, ...parsed } as SkillGateEntry)
      } catch {
        skippedLines += 1
      }
    }
    return { entries: [...bySkill.values()], skippedLines, damaged }
  }

  async get(slugOrName: string): Promise<SkillGateEntry | null> {
    const { entries } = await this.parseAll()
    const wanted = slugOrName.toLowerCase()
    return (
      entries.find((entry) => entry.slug.toLowerCase() === wanted || entry.skill.toLowerCase() === wanted) ?? null
    )
  }

  async list() {
    const { entries, skippedLines, damaged } = await this.parseAll()
    entries.sort((a, b) => a.skill.localeCompare(b.skill))
    return { entries, skippedLines, damaged, file: this.filePath }
  }
}

export interface SkillGateReportItem extends SkillGateEntry {
  ageHours: number
  successRatePct: number | null
  confidenceUpperBoundPct: number | null
  averageCostLimitTokens: number
  checks: SkillGateCheck[]
  missing: string[]
}

export interface SkillGateReport {
  generatedAt: string
  thresholds: SkillGateThresholds
  counts: Record<SkillGateStatus, number> & { total: number }
  candidates: SkillGateReportItem[]
  promoted: SkillGateReportItem[]
  demoted: SkillGateReportItem[]
  rejected: SkillGateReportItem[]
  sync: {
    scannedEvents: number
    ingestedRuns: number
    duplicateRuns: number
    transitions: Array<{ skill: string; action: 'promoted' | 'demoted' | 'rejected'; reasons: string[] }>
  }
  skippedLines: number
  damagedSkillSlugs: string[]
  file: string
  gateTraceTool: 'skill_gate'
}

// Only reclassify legacy failures when the replay contains the entire
// session and every reported tool call succeeded. Never rewrite the ledger.
function collectRunErrors(events: TraceEvent[], ids: Set<string>) {
  const calls = new Map<string, number>()
  for (const { sessionId, kind, status, id, meta } of events) {
    if (!sessionId) continue
    if (kind === 'session-start') {
      calls.set(sessionId, calls.has(sessionId) ? NaN : 0)
    } else if (kind === 'tool' && calls.has(sessionId)) {
      calls.set(sessionId, status === 'ok' && meta?.failure !== true ? calls.get(sessionId)! + 1 : NaN)
    } else if (kind === 'session-end') {
      const count = calls.get(sessionId)
      if (count !== undefined && count === meta?.calls && meta.failedTool === undefined && status === 'error') {
        ids.add(id)
      }
      calls.delete(sessionId)
    }
  }
}

function toReportItem(entry: SkillGateEntry, nowMs: number): SkillGateReportItem {
  const checks = skillGateChecks(entry, nowMs)
  const maxCost = Number(((entry.baseline.averageCostTokens * entry.thresholds.maxCostRatioPct) / 100).toFixed(2))
  return {
    ...entry,
    ageHours: ageHours(entry.registeredAt, nowMs),
    successRatePct: entry.runs.total > 0 ? pct(entry.runs.successful / entry.runs.total) : null,
    confidenceUpperBoundPct:
      entry.runs.total > 0 ? pct(wilsonUpperBound(entry.runs.successful, entry.runs.total) as number) : null,
    averageCostLimitTokens: maxCost,
    checks,
    missing: checks.filter((check) => !check.ok && check.missing).map((check) => check.missing as string),
  }
}

type GateBatch = { entries: SkillGateEntry[]; promoted: string[]; damaged: Set<string> }

function lookup(batch: GateBatch, key: string): SkillGateEntry | undefined {
  const wanted = key.toLowerCase()
  return batch.entries.find(entry => entry.slug.toLowerCase() === wanted)
    ?? batch.entries.find(entry => entry.skill.toLowerCase() === wanted)
}

export class SkillGateService {
  private store: SkillGateStore
  private thresholds: SkillGateThresholds
  private perCallTokens: number
  private now: () => Date
  private promotionHandler: ((input: { name: 'skill.promoted'; ownerId: null; data: { slug: string } }) => Promise<void> | void) | null = null

  constructor(
    filePath: string,
    private readonly traces: TraceStore,
    private readonly skills: SkillStore,
    thresholds: SkillGateThresholds,
    options: { perCallTokens?: number; now?: () => Date } = {},
  ) {
    this.store = new SkillGateStore(filePath)
    this.thresholds = thresholds
    this.perCallTokens = options.perCallTokens ?? 25_000
    this.now = options.now ?? (() => new Date())
  }

  async init(): Promise<void> {
    await this.store.init()
  }

  /** R89: called when the gate promotes a skill, for the Events extension. */
  setEventHandler(handler: (input: { name: 'skill.promoted'; ownerId: null; data: { slug: string } }) => Promise<void> | void): void {
    this.promotionHandler = handler
  }

  get filePath(): string {
    return this.store.filePath
  }

  private async baselineFromTrace(): Promise<SkillGateEntry['baseline']> {
    const events = await this.traces.read({ limit: 5000 })
    const costs: number[] = []
    for (const event of events) {
      if (event.kind !== 'tool' || event.status !== 'ok') continue
      if (skillMarkerOf(event)) continue
      if ((event.tool ?? '').startsWith('skill_gate')) continue
      const cost = event.resultTokens ?? event.tokens ?? 0
      if (cost > 0) costs.push(cost)
    }
    if (costs.length > 0) {
      return {
        averageCostTokens: Math.round(costs.reduce((sum, value) => sum + value, 0) / costs.length),
        source: 'trace',
      }
    }
    return { averageCostTokens: this.thresholds.baselineCostTokens, source: 'config_default' }
  }

  // The write queue protects individual appends only. Serialize the entire
  // read/modify/append cycle across MCP and HTTP, with one snapshot per replay.
  private async withRegistry<T>(run: (batch: GateBatch) => Promise<T>): Promise<T> {
    const promoted: string[] = []
    try {
      return await withLock(dirname(this.filePath), basename(this.filePath), async () => {
        const { entries, damaged } = await this.store.list()
        return run({ entries, damaged, promoted })
      })
    } finally {
      // Event consumers may query the gate themselves. Release the lock first.
      for (const slug of promoted) {
        try {
          await this.promotionHandler?.({ name: 'skill.promoted', ownerId: null, data: { slug } })
        } catch {
          // Event logging never changes a committed transition.
        }
      }
    }
  }

  private async persist(entry: SkillGateEntry): Promise<void> {
    const result = await this.store.append(entry)
    if (!result.stored) throw new Error(result.error)
  }

  async registerCandidate(
    name: string,
    slugInput?: string,
    options: { baselineAverageTokens?: number; at?: string } = {},
  ): Promise<SkillGateEntry> {
    return this.withRegistry(batch => this.registerInBatch(batch, name, slugInput, options))
  }

  private async registerInBatch(
    batch: GateBatch,
    name: string,
    slugInput?: string,
    options: { baselineAverageTokens?: number; at?: string } = {},
  ): Promise<SkillGateEntry> {
    const slug = slugify(slugInput ?? name, 'skill')
    const existing = lookup(batch, slug) ?? lookup(batch, name)
    const record = await this.skills.read(slug, true)
    // An unchanged import keeps its gate. Changed instructions must earn their
    // own promotion, even when the previous candidate had four successful runs.
    if (existing) {
      if (!record?.latestVersion) return existing
      if (existing.skillVersion === record.latestVersion && existing.skillUpdatedAt === record.updatedAt) return existing
      // An older registry did not pin the revision. Preserve its evidence
      // only if the installed revision predates registration.
      if (!existing.skillVersion && Date.parse(record.updatedAt) <= Date.parse(existing.registeredAt)) {
        existing.skillVersion = record.latestVersion
        existing.skillUpdatedAt = record.updatedAt
        await this.persist(existing)
        return existing
      }
    }

    const at = options.at ?? this.now().toISOString()
    const baseline =
      options.baselineAverageTokens !== undefined
        ? { averageCostTokens: Math.max(1, Math.round(options.baselineAverageTokens)), source: 'explicit' as const }
        : await this.baselineFromTrace()
    const entry: SkillGateEntry = {
      version: 1,
      // Repair starts a fresh evidence window even if the skill itself did not change.
      ...(batch.damaged.has(slug) ? { recoveredAt: this.now().toISOString() } : {}),
      ...(record?.latestVersion ? { skillVersion: record.latestVersion, skillUpdatedAt: record.updatedAt } : {}),
      skill: name,
      slug,
      status: 'candidate',
      registeredAt: at,
      updatedAt: at,
      promotedAt: null,
      demotedAt: null,
      rejectedAt: null,
      statusReason: null,
      baseline,
      thresholds: { ...this.thresholds },
      runs: emptyRuns(),
      seenRunIds: existing?.seenRunIds ?? [],
      recent: [],
      lastRun: null,
    }
    await this.persist(entry)
    const index = batch.entries.findIndex(item => item.slug === entry.slug)
    if (index < 0) batch.entries.push(entry)
    else batch.entries[index] = entry
    return entry
  }

  private async recordTransition(
    entry: SkillGateEntry,
    action: 'promoted' | 'demoted' | 'rejected',
    reasons: string[],
    sessionId?: string,
  ): Promise<void> {
    const text = JSON.stringify({
      skill: entry.skill,
      slug: entry.slug,
      action,
      reasons,
      successful: entry.runs.successful,
      unsuccessful: entry.runs.unsuccessful,
      averageCostTokens: entry.runs.averageCostTokens,
    })
    const event: TraceEvent = this.traces.record({
      sessionId: sessionId ?? 'skill-gate',
      agent: 'skill-gate',
      kind: 'tool',
      tool: 'skill_gate',
      status: 'ok',
      durationMs: 0,
      args: JSON.stringify({ skill: entry.skill, action }),
      outputChars: text.length,
      tokens: Math.max(1, Math.ceil(text.length / 4)),
      resultTokens: 0,
      meta: {
        skillGateEvent: true,
        skillGateAction: action,
        skill: entry.skill,
        skillSlug: entry.slug,
        skillName: entry.skill,
        reasons,
        successfulRuns: entry.runs.successful,
        unsuccessfulRuns: entry.runs.unsuccessful,
        averageCostTokens: entry.runs.averageCostTokens,
      },
    })
    await this.traces.waitForPending()
    void event
  }

  private async transition(
    batch: GateBatch,
    entry: SkillGateEntry,
    status: SkillGateStatus,
    action: 'promoted' | 'demoted' | 'rejected',
    statusReason: string | null,
    reasons: string[],
    sessionId?: string,
  ): Promise<void> {
    const nowIso = this.now().toISOString()
    entry.status = status
    entry.statusReason = statusReason
    entry.updatedAt = nowIso
    if (status === 'promoted') entry.promotedAt = nowIso
    if (status === 'demoted') entry.demotedAt = nowIso
    if (status === 'rejected') entry.rejectedAt = nowIso
    await this.persist(entry)
    if (status === 'promoted') batch.promoted.push(entry.slug)
    await this.recordTransition(entry, action, reasons, sessionId)
  }

  /** Apply one trace event that names a skill. Returns null when it is not a skill run or is a duplicate. */
  async observeTraceEvent(rawEvent: TraceEvent | SkillRunTraceInput) {
    if (!skillMarkerOf(rawEvent)) return null
    return this.withRegistry(batch => this.observeInBatch(batch, rawEvent, true))
  }

  private async observeInBatch(batch: GateBatch, rawEvent: TraceEvent | SkillRunTraceInput, checkRevision = false): Promise<{
    entry: SkillGateEntry
    applied: boolean
    duplicate: boolean
    transition: 'promoted' | 'demoted' | 'rejected' | null
  } | null> {
    const event = rawEvent as TraceEvent
    const marker = skillMarkerOf(event)
    if (!marker) return null
    const meta = (event.meta ?? {}) as Record<string, unknown>

    let entry: SkillGateEntry | null = null
    if (marker.slug) entry = lookup(batch, marker.slug) ?? null
    if (!entry && marker.name) entry = lookup(batch, marker.name) ?? null
    if (entry && checkRevision) entry = await this.registerInBatch(batch, entry.skill, entry.slug)
    if (!entry) {
      let skillName = marker.name ?? marker.slug ?? 'skill'
      let slug = marker.slug ?? slugify(skillName, 'skill')
      if (marker.name) {
        const record = await this.skills.read(marker.name)
        if (record) {
          skillName = record.name
          slug = record.slug
        }
      }
      // Reports replay historical events. Only explicit registration can
      // repair an invalidated snapshot, never a trace of an earlier success.
      if (batch.damaged.has(slugify(slug, 'skill'))) return null
      entry = await this.registerInBatch(batch, skillName, slug)
    }

    const runIdRaw = meta.skillRunId ?? meta.runId ?? event.id
    const runId = typeof runIdRaw === 'string' && runIdRaw.trim() ? runIdRaw.trim() : event.id
    if (entry.seenRunIds.includes(runId)) {
      return { entry, applied: false, duplicate: true, transition: null }
    }

    // Reports replay the trace. Ignore old events and late completions of pinned versions.
    const at = typeof meta.skillRunAt === 'string' ? meta.skillRunAt : event.ts
    if (entry.recoveredAt) {
      const cutoff = Date.parse(entry.recoveredAt)
      if (!(Date.parse(event.ts) > cutoff && Date.parse(at) > cutoff)) return null
    }
    if (entry.skillVersion && meta.skillVersion != null && meta.skillVersion !== entry.skillVersion) return null
    if (entry.skillUpdatedAt && !(Date.parse(at) >= Date.parse(entry.skillUpdatedAt))) return null

    const evaluation = evaluateSkillRun(event, { perCallTokens: this.perCallTokens })
    const costLimit = (entry.baseline.averageCostTokens * entry.thresholds.maxCostRatioPct) / 100
    const belowCost = evaluation.costTokens > costLimit
    const run: SkillGateRun = {
      runId,
      at,
      eventId: event.id ?? null,
      successful: evaluation.successful,
      reasons: evaluation.reasons,
      calls: evaluation.calls,
      costTokens: evaluation.costTokens,
      durationMs: evaluation.durationMs,
      cancelledByUser: evaluation.cancelledByUser,
      withinBudget: evaluation.withinBudget,
      belowCost,
    }

    entry.seenRunIds.push(runId)
    if (entry.seenRunIds.length > 5000) entry.seenRunIds = entry.seenRunIds.slice(-5000)
    entry.runs.total += 1
    if (evaluation.successful) entry.runs.successful += 1
    else entry.runs.unsuccessful += 1
    entry.runs.consecutiveFailures = evaluation.successful ? 0 : entry.runs.consecutiveFailures + 1
    const badRun = !evaluation.successful || belowCost
    entry.runs.consecutiveBadRuns = badRun ? entry.runs.consecutiveBadRuns + 1 : 0
    if (evaluation.cancelledByUser) entry.runs.cancelledByUser += 1
    if (!evaluation.withinBudget) entry.runs.outOfBudget += 1
    entry.runs.totalCostTokens += evaluation.costTokens
    entry.runs.totalDurationMs += evaluation.durationMs
    entry.runs.averageCostTokens = Math.round(entry.runs.totalCostTokens / entry.runs.total)
    entry.runs.averageDurationMs = Math.round(entry.runs.totalDurationMs / entry.runs.total)
    entry.lastRun = run
    entry.recent = [...entry.recent, run].slice(-10)
    entry.updatedAt = this.now().toISOString()

    let transition: 'promoted' | 'demoted' | 'rejected' | null = null
    const nowMs = this.now().getTime()

    if (entry.status === 'candidate') {
      if (ageHours(entry.registeredAt, nowMs) > entry.thresholds.candidateMaxAgeHours) {
        transition = 'rejected'
        await this.transition(batch, entry, 'rejected', 'rejected', 'candidate_expired', ['candidate_expired'], event.sessionId)
      } else if (entry.runs.consecutiveFailures >= entry.thresholds.maxConsecutiveFailures) {
        transition = 'rejected'
        await this.transition(
          batch,
          entry,
          'rejected',
          'rejected',
          'consecutive_failures',
          [`consecutive_failures: ${entry.runs.consecutiveFailures} failed run(s) in a row`],
          event.sessionId,
        )
      } else {
        const checks = skillGateChecks(entry, nowMs)
        const missing = checks.filter((check) => !check.ok && check.missing).map((check) => check.missing as string)
        if (missing.length === 0) {
          transition = 'promoted'
          await this.transition(batch, entry, 'promoted', 'promoted', null, [], event.sessionId)
        } else {
          await this.persist(entry)
        }
      }
    } else if (entry.status === 'promoted') {
      if (entry.runs.consecutiveBadRuns >= entry.thresholds.demoteAfterBadRuns) {
        transition = 'demoted'
        await this.transition(
          batch,
          entry,
          'demoted',
          'demoted',
          'metrics_below_threshold',
          [
            `metrics_below_threshold: ${entry.runs.consecutiveBadRuns} consecutive run(s) below threshold (failed or above baseline cost)`,
          ],
          event.sessionId,
        )
      } else {
        await this.persist(entry)
      }
    } else {
      await this.persist(entry)
    }

    return { entry, applied: true, duplicate: false, transition }
  }

  /** Read the trace, ingest new skill runs in time order, and expire old candidates. */
  async syncFromTrace(): Promise<SkillGateReport['sync']> {
    return this.withRegistry(batch => this.syncInBatch(batch))
  }

  private async syncInBatch(batch: GateBatch, runErrors?: Set<string>): Promise<SkillGateReport['sync']> {
    // A skill write and gate registration are separate commits. Reconcile
    // once per tracked skill before replay, never once per historical event.
    for (const entry of batch.entries) {
      await this.registerInBatch(batch, entry.skill, entry.slug)
    }
    const events = (await this.traces.read({ limit: 5000 })).slice().reverse()
    if (runErrors) collectRunErrors(events, runErrors)
    let ingestedRuns = 0
    let duplicateRuns = 0
    const transitions: SkillGateReport['sync']['transitions'] = []
    for (const event of events) {
      const result = await this.observeInBatch(batch, event)
      if (!result) continue
      if (result.duplicate) duplicateRuns += 1
      else if (result.applied) {
        ingestedRuns += 1
        if (result.transition) {
          transitions.push({
            skill: result.entry.skill,
            action: result.transition,
            reasons: result.entry.statusReason ? [result.entry.statusReason] : [],
          })
        }
      }
    }

    const nowMs = this.now().getTime()
    for (const entry of batch.entries) {
      if (entry.status !== 'candidate') continue
      if (ageHours(entry.registeredAt, nowMs) <= entry.thresholds.candidateMaxAgeHours) continue
      await this.transition(
        batch,
        entry,
        'rejected',
        'rejected',
        'candidate_expired',
        ['candidate_expired'],
      )
      transitions.push({ skill: entry.skill, action: 'rejected', reasons: ['candidate_expired'] })
    }
    return { scannedEvents: events.length, ingestedRuns, duplicateRuns, transitions }
  }

  async report(filter: { status?: SkillGateStatus; skill?: string } = {}): Promise<SkillGateReport> {
    const runErrors = new Set<string>()
    const sync = await this.withRegistry(batch => this.syncInBatch(batch, runErrors))
    const { entries, skippedLines, damaged, file } = await this.store.list()
    const damagedSkillSlugs = filter.status ? [] : [...damaged]
      .filter(slug => /^[a-z0-9._-]{1,120}$/.test(slug) && (!filter.skill || slug === slugify(filter.skill, 'skill')))
      .sort()
    const nowMs = this.now().getTime()
    const items = entries
      .filter((entry) => {
        if (filter.status && entry.status !== filter.status) return false
        if (filter.skill) {
          const wanted = filter.skill.toLowerCase()
          if (entry.skill.toLowerCase() !== wanted && entry.slug.toLowerCase() !== wanted) return false
        }
        return true
      })
      .map((entry) => toReportItem({
        ...entry,
        recent: entry.recent.map(run => run.eventId && runErrors.has(run.eventId)
          ? { ...run, reasons: run.reasons.map(reason => reason === 'tool_error' ? 'run_error' : reason) }
          : run),
      }, nowMs))
    const counts: SkillGateReport['counts'] = {
      total: items.length,
      candidate: items.filter((item) => item.status === 'candidate').length,
      promoted: items.filter((item) => item.status === 'promoted').length,
      demoted: items.filter((item) => item.status === 'demoted').length,
      rejected: items.filter((item) => item.status === 'rejected').length,
    }
    return {
      generatedAt: this.now().toISOString(),
      thresholds: { ...this.thresholds },
      counts,
      candidates: items.filter((item) => item.status === 'candidate'),
      promoted: items.filter((item) => item.status === 'promoted'),
      demoted: items.filter((item) => item.status === 'demoted'),
      rejected: items.filter((item) => item.status === 'rejected'),
      sync,
      skippedLines,
      damagedSkillSlugs,
      file,
      gateTraceTool: 'skill_gate',
    }
  }
}
