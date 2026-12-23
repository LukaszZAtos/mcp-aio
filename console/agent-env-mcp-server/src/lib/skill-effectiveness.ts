/**
 * Skill effectiveness aggregator and stateless paired A/B version comparator.
 * Pure ASCII English, zero external dependencies.
 */

export type SkillTrialStatus = 'pass' | 'fail' | 'blocked' | 'incident'
export type SkillConfidence = 'insufficient' | 'low' | 'medium' | 'high'
export type SkillPromotionRecommendation = 'promote' | 'hold' | 'reject'

export interface SkillTrialInput {
  taskId: string
  runId: string
  version: string
  status: SkillTrialStatus
  durationMs?: number
  tokens?: number
  costMicroUsd?: number
}

export interface SkillEffectivenessSummary {
  slug: string
  version: string | null
  sampleSize: number
  passed: number
  failed: number
  blocked: number
  incidents: number
  passRatePct: number
  medianDurationMs: number | null
  p95DurationMs: number | null
  medianTokens: number | null
  totalCostMicroUsd: number
  confidence: SkillConfidence
}

export interface SkillEffectivenessReport {
  windowDays: number
  totalObservedRuns: number
  skills: SkillEffectivenessSummary[]
  note: string
}

export interface SkillVersionMetrics {
  passed: number
  failed: number
  blocked: number
  incidents: number
  passRatePct: number
  passAllTasksPct: number
  medianDurationMs: number | null
  totalCostMicroUsd: number
}

export interface SkillVersionTaskDelta {
  taskId: string
  trialsPerVersion: number
  baselinePassRatePct: number
  candidatePassRatePct: number
  deltaPct: number
  outcome: 'improved' | 'regressed' | 'unchanged'
}

export type SkillVersionCompareResult =
  | {
      ok: true
      baselineVersion: string
      candidateVersion: string
      pairedTasks: number
      trialsPerVersion: number
      baseline: SkillVersionMetrics
      candidate: SkillVersionMetrics
      deltas: {
        passRateDeltaPct: number
        passAllTasksDeltaPct: number
        medianLatencyDeltaMs: number | null
        costDeltaMicroUsd: number
      }
      improvedTasks: string[]
      regressedTasks: string[]
      unchangedTasks: string[]
      perTask: SkillVersionTaskDelta[]
      recommendation: SkillPromotionRecommendation
      reasons: string[]
    }
  | {
      ok: false
      statusCode: 400
      code:
        | 'empty_trials'
        | 'missing_version'
        | 'duplicate_run_id'
        | 'unmatched_tasks'
        | 'unequal_trial_counts'
      error: string
      details?: Record<string, unknown>
    }

function roundPct(num: number, den: number): number {
  if (den <= 0) return 0
  return Math.round((num / den) * 10_000) / 100
}

function roundTwo(value: number): number {
  return Math.round(value * 100) / 100
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return Math.round(sorted[mid]!)
  return Math.round((sorted[mid - 1]! + sorted[mid]!) / 2)
}

function p95(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.max(0, Math.ceil(0.95 * sorted.length) - 1)
  return Math.round(sorted[idx]!)
}

function confidenceFor(sampleSize: number): SkillConfidence {
  if (sampleSize < 5) return 'insufficient'
  if (sampleSize < 15) return 'low'
  if (sampleSize < 50) return 'medium'
  return 'high'
}

function normalizeStatus(raw: string | undefined): SkillTrialStatus {
  const lower = (raw ?? '').toLowerCase()
  if (lower === 'pass' || lower === 'passed' || lower === 'ok' || lower === 'success' || lower === 'succeeded') {
    return 'pass'
  }
  if (lower === 'blocked' || lower === 'skipped' || lower === 'cancelled' || lower === 'canceled') {
    return 'blocked'
  }
  if (lower === 'incident') {
    return 'incident'
  }
  return 'fail'
}

function parseSlugAndVersionFromMeta(meta: Record<string, unknown> | undefined): {
  slug: string | null
  version: string | null
} {
  if (!meta) return { slug: null, version: null }
  const slugCandidate = meta.skillSlug ?? meta.skill ?? meta.slug
  const slug = typeof slugCandidate === 'string' && slugCandidate.trim() ? slugCandidate.trim() : null
  const verCandidate = meta.skillVersion ?? meta.version
  const version = typeof verCandidate === 'string' && verCandidate.trim() ? verCandidate.trim() : null
  return { slug, version }
}

function parseSlugAndVersionFromArgs(argsRaw: string | undefined, toolName: string | undefined): {
  slug: string | null
  version: string | null
} {
  if (!argsRaw || !toolName) return { slug: null, version: null }
  if (!['skill_run', 'skill_read', 'skill_use', 'skill_eval'].includes(toolName)) {
    return { slug: null, version: null }
  }
  try {
    const parsed = JSON.parse(argsRaw) as Record<string, unknown>
    return parseSlugAndVersionFromMeta(parsed)
  } catch {
    return { slug: null, version: null }
  }
}

export interface EffectivenessOutcomeInput {
  sessionId?: string
  tool?: string
  kind?: string
  source?: string
  status?: string
  outcome?: string
  meta?: Record<string, unknown>
  evidence?: Record<string, unknown>
  durationMs?: number
  tokens?: number
  costUsd?: number
  ts?: string
  at?: string
  createdAt?: string
}

export interface EffectivenessTraceInput {
  sessionId?: string
  tool?: string
  status?: string
  durationMs?: number
  tokens?: number
  args?: string
  ts?: string
  meta?: Record<string, unknown>
}

interface Bucket {
  slug: string
  version: string | null
  passed: number
  failed: number
  blocked: number
  incidents: number
  durations: number[]
  tokens: number[]
  costMicroUsd: number
}

/**
 * The outcome ledger has no owner column, so a non-operator request may only
 * count outcomes attached to a session visible to that caller. Operators see
 * the whole ledger, matching the admin analytics routes.
 */
export function filterOutcomesToOwnedSessions<T extends EffectivenessOutcomeInput>(
  outcomes: readonly T[],
  ownedSessionIds: ReadonlySet<string>,
  operator: boolean,
): T[] {
  if (operator) return [...outcomes]
  return outcomes.filter((outcome) => typeof outcome.sessionId === 'string' && ownedSessionIds.has(outcome.sessionId))
}

export function computeSkillEffectiveness(input: {
  days: number
  slugFilter?: string
  nowMs?: number
  outcomes: EffectivenessOutcomeInput[]
  traces: EffectivenessTraceInput[]
}): SkillEffectivenessReport {
  const windowDays = Math.max(1, Math.min(Math.round(input.days || 30), 90))
  const nowMs = input.nowMs ?? Date.now()
  const cutoffMs = nowMs - windowDays * 86_400_000
  const slugFilter = input.slugFilter?.trim().toLowerCase() || null

  const buckets = new Map<string, Bucket>()
  let totalObservedRuns = 0

  const addRecord = (
    slug: string,
    version: string | null,
    status: SkillTrialStatus,
    durationMs: number | undefined,
    tokens: number | undefined,
    costMicroUsd: number,
  ) => {
    if (slugFilter && slug.toLowerCase() !== slugFilter) return
    const key = `${slug}\u0000${version ?? ''}`
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = {
        slug,
        version,
        passed: 0,
        failed: 0,
        blocked: 0,
        incidents: 0,
        durations: [],
        tokens: [],
        costMicroUsd: 0,
      }
      buckets.set(key, bucket)
    }
    totalObservedRuns += 1
    if (status === 'pass') bucket.passed += 1
    else if (status === 'blocked') bucket.blocked += 1
    else if (status === 'incident') bucket.incidents += 1
    else bucket.failed += 1

    if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0) {
      bucket.durations.push(durationMs)
    }
    if (typeof tokens === 'number' && Number.isFinite(tokens) && tokens >= 0) {
      bucket.tokens.push(tokens)
    }
    if (Number.isFinite(costMicroUsd) && costMicroUsd > 0) {
      bucket.costMicroUsd += Math.round(costMicroUsd)
    }
  }

  for (const outcome of input.outcomes) {
    const rawTime = outcome.at ?? outcome.ts ?? outcome.createdAt
    if (rawTime) {
      const ms = Date.parse(rawTime)
      if (Number.isFinite(ms) && ms < cutoffMs) continue
    }
    const fromMeta = parseSlugAndVersionFromMeta(outcome.meta)
    const fromEvidence = parseSlugAndVersionFromMeta(outcome.evidence)
    const slug = fromMeta.slug ?? fromEvidence.slug
    if (!slug) continue
    const version = fromMeta.version ?? fromEvidence.version
    const status = normalizeStatus(outcome.outcome ?? outcome.status)
    const costMicroUsd =
      typeof outcome.costUsd === 'number' && Number.isFinite(outcome.costUsd)
        ? outcome.costUsd * 1_000_000
        : 0
    addRecord(slug, version, status, outcome.durationMs, outcome.tokens, costMicroUsd)
  }

  for (const trace of input.traces) {
    if (trace.ts) {
      const ms = Date.parse(trace.ts)
      if (Number.isFinite(ms) && ms < cutoffMs) continue
    }
    const fromMeta = parseSlugAndVersionFromMeta(trace.meta)
    const fromArgs = parseSlugAndVersionFromArgs(trace.args, trace.tool)
    const slug = fromMeta.slug ?? fromArgs.slug
    if (!slug) continue
    const version = fromMeta.version ?? fromArgs.version
    const status = normalizeStatus(trace.status)
    addRecord(slug, version, status, trace.durationMs, trace.tokens, 0)
  }

  const skills: SkillEffectivenessSummary[] = [...buckets.values()]
    .map((bucket) => {
      const sampleSize = bucket.passed + bucket.failed + bucket.blocked + bucket.incidents
      return {
        slug: bucket.slug,
        version: bucket.version,
        sampleSize,
        passed: bucket.passed,
        failed: bucket.failed,
        blocked: bucket.blocked,
        incidents: bucket.incidents,
        passRatePct: roundPct(bucket.passed, sampleSize),
        medianDurationMs: median(bucket.durations),
        p95DurationMs: p95(bucket.durations),
        medianTokens: median(bucket.tokens),
        totalCostMicroUsd: bucket.costMicroUsd,
        confidence: confidenceFor(sampleSize),
      }
    })
    .sort((a, b) => b.sampleSize - a.sampleSize || a.slug.localeCompare(b.slug))

  return {
    windowDays,
    totalObservedRuns,
    skills,
    note:
      totalObservedRuns === 0
        ? 'No skill-attributed outcomes or traces were recorded in this window. Pass skillSlug/skillVersion metadata on outcomes or use POST /api/skills/compare-versions for stateless paired evaluation.'
        : 'Confidence reflects sample size only (insufficient < 5, low 5-14, medium 15-49, high >= 50).',
  }
}

function summarizeVersionTrials(
  trials: SkillTrialInput[],
  taskIds: string[],
): SkillVersionMetrics {
  let passed = 0
  let failed = 0
  let blocked = 0
  let incidents = 0
  let totalCostMicroUsd = 0
  const durations: number[] = []
  const byTask = new Map<string, SkillTrialInput[]>()

  for (const trial of trials) {
    if (trial.status === 'pass') passed += 1
    else if (trial.status === 'blocked') blocked += 1
    else if (trial.status === 'incident') incidents += 1
    else failed += 1

    if (typeof trial.durationMs === 'number' && Number.isFinite(trial.durationMs) && trial.durationMs >= 0) {
      durations.push(trial.durationMs)
    }
    if (typeof trial.costMicroUsd === 'number' && Number.isFinite(trial.costMicroUsd) && trial.costMicroUsd >= 0) {
      totalCostMicroUsd += Math.round(trial.costMicroUsd)
    }
    const list = byTask.get(trial.taskId) ?? []
    list.push(trial)
    byTask.set(trial.taskId, list)
  }

  let tasksAllPassed = 0
  for (const taskId of taskIds) {
    const taskTrials = byTask.get(taskId) ?? []
    if (taskTrials.length > 0 && taskTrials.every((t) => t.status === 'pass')) {
      tasksAllPassed += 1
    }
  }

  return {
    passed,
    failed,
    blocked,
    incidents,
    passRatePct: roundPct(passed, trials.length),
    passAllTasksPct: roundPct(tasksAllPassed, taskIds.length),
    medianDurationMs: median(durations),
    totalCostMicroUsd,
  }
}

/**
 * Stateless paired A/B comparison of two skill versions on identical tasks.
 * Rejects duplicate run IDs, unmatched task sets, and unequal trial counts per task
 * so pass rates cannot be inflated by cherry-picked or repeated runs.
 */
export function compareSkillVersions(input: {
  baselineVersion: string
  candidateVersion: string
  trials: SkillTrialInput[]
}): SkillVersionCompareResult {
  const baselineVersion = input.baselineVersion.trim()
  const candidateVersion = input.candidateVersion.trim()
  if (!baselineVersion || !candidateVersion || baselineVersion === candidateVersion) {
    return {
      ok: false,
      statusCode: 400,
      code: 'missing_version',
      error: 'Provide two distinct, non-empty versions (baselineVersion and candidateVersion).',
    }
  }
  if (!Array.isArray(input.trials) || input.trials.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      code: 'empty_trials',
      error: 'At least one paired trial per version is required.',
    }
  }

  const seenRunKeys = new Set<string>()
  const baseTrials: SkillTrialInput[] = []
  const candTrials: SkillTrialInput[] = []

  for (const trial of input.trials) {
    const version = trial.version.trim()
    const taskId = trial.taskId.trim()
    const runId = trial.runId.trim()
    if (!version || !taskId || !runId) {
      return {
        ok: false,
        statusCode: 400,
        code: 'missing_version',
        error: 'Each trial must include non-empty version, taskId, and runId.',
      }
    }
    const runKey = `${version}\u0000${taskId}\u0000${runId}`
    if (seenRunKeys.has(runKey)) {
      return {
        ok: false,
        statusCode: 400,
        code: 'duplicate_run_id',
        error: `Duplicate trial runId "${runId}" for version "${version}" and task "${taskId}".`,
        details: { version, taskId, runId },
      }
    }
    seenRunKeys.add(runKey)

    if (version === baselineVersion) {
      baseTrials.push({ ...trial, version, taskId, runId })
    } else if (version === candidateVersion) {
      candTrials.push({ ...trial, version, taskId, runId })
    } else {
      return {
        ok: false,
        statusCode: 400,
        code: 'missing_version',
        error: `Trial "${runId}" references unknown version "${version}" (expected "${baselineVersion}" or "${candidateVersion}").`,
        details: { version, runId },
      }
    }
  }

  const baseByTask = new Map<string, SkillTrialInput[]>()
  const candByTask = new Map<string, SkillTrialInput[]>()
  for (const t of baseTrials) {
    const list = baseByTask.get(t.taskId) ?? []
    list.push(t)
    baseByTask.set(t.taskId, list)
  }
  for (const t of candTrials) {
    const list = candByTask.get(t.taskId) ?? []
    list.push(t)
    candByTask.set(t.taskId, list)
  }

  const allTaskIds = [...new Set([...baseByTask.keys(), ...candByTask.keys()])].sort()
  const onlyInBaseline = allTaskIds.filter((id) => !candByTask.has(id))
  const onlyInCandidate = allTaskIds.filter((id) => !baseByTask.has(id))
  if (onlyInBaseline.length > 0 || onlyInCandidate.length > 0) {
    return {
      ok: false,
      statusCode: 400,
      code: 'unmatched_tasks',
      error: 'Both versions must be evaluated on the exact same set of tasks.',
      details: { onlyInBaseline, onlyInCandidate },
    }
  }

  for (const taskId of allTaskIds) {
    const bc = baseByTask.get(taskId)!.length
    const cc = candByTask.get(taskId)!.length
    if (bc !== cc) {
      return {
        ok: false,
        statusCode: 400,
        code: 'unequal_trial_counts',
        error: `Task "${taskId}" has unequal trial counts (${baselineVersion}: ${bc}, ${candidateVersion}: ${cc}).`,
        details: { taskId, baselineCount: bc, candidateCount: cc },
      }
    }
  }

  const baseline = summarizeVersionTrials(baseTrials, allTaskIds)
  const candidate = summarizeVersionTrials(candTrials, allTaskIds)
  const improvedTasks: string[] = []
  const regressedTasks: string[] = []
  const unchangedTasks: string[] = []
  const perTask: SkillVersionTaskDelta[] = []

  for (const taskId of allTaskIds) {
    const bList = baseByTask.get(taskId)!
    const cList = candByTask.get(taskId)!
    const bRate = roundPct(bList.filter((t) => t.status === 'pass').length, bList.length)
    const cRate = roundPct(cList.filter((t) => t.status === 'pass').length, cList.length)
    const delta = roundTwo(cRate - bRate)
    let outcome: SkillVersionTaskDelta['outcome'] = 'unchanged'
    if (delta > 0) {
      outcome = 'improved'
      improvedTasks.push(taskId)
    } else if (delta < 0) {
      outcome = 'regressed'
      regressedTasks.push(taskId)
    } else {
      unchangedTasks.push(taskId)
    }
    perTask.push({
      taskId,
      trialsPerVersion: bList.length,
      baselinePassRatePct: bRate,
      candidatePassRatePct: cRate,
      deltaPct: delta,
      outcome,
    })
  }

  const passRateDeltaPct = roundTwo(candidate.passRatePct - baseline.passRatePct)
  const passAllTasksDeltaPct = roundTwo(candidate.passAllTasksPct - baseline.passAllTasksPct)
  const medianLatencyDeltaMs =
    baseline.medianDurationMs !== null && candidate.medianDurationMs !== null
      ? candidate.medianDurationMs - baseline.medianDurationMs
      : null
  const costDeltaMicroUsd = candidate.totalCostMicroUsd - baseline.totalCostMicroUsd

  const reasons: string[] = []
  let recommendation: SkillPromotionRecommendation = 'hold'
  if (candidate.incidents > 0) {
    recommendation = 'reject'
    reasons.push(`Candidate recorded ${candidate.incidents} safety/isolation incident(s).`)
  }
  if (regressedTasks.length > 0) {
    recommendation = 'reject'
    reasons.push(`Candidate regressed on ${regressedTasks.length} task(s): ${regressedTasks.join(', ')}.`)
  }
  if (recommendation !== 'reject') {
    if ((passRateDeltaPct > 0 || passAllTasksDeltaPct > 0) && allTaskIds.length >= 3) {
      recommendation = 'promote'
      reasons.push(
        `Candidate improved pass rate by ${passRateDeltaPct >= 0 ? '+' : ''}${passRateDeltaPct} pp across ${allTaskIds.length} paired tasks with zero regressions and zero incidents.`,
      )
    } else if (allTaskIds.length < 3) {
      recommendation = 'hold'
      reasons.push(`Only ${allTaskIds.length} paired task(s) supplied; collect at least 3 paired tasks before promoting.`)
    } else {
      recommendation = 'hold'
      reasons.push('Candidate did not improve pass rate or task consistency over baseline.')
    }
  }

  return {
    ok: true,
    baselineVersion,
    candidateVersion,
    pairedTasks: allTaskIds.length,
    trialsPerVersion: baseTrials.length,
    baseline,
    candidate,
    deltas: {
      passRateDeltaPct,
      passAllTasksDeltaPct,
      medianLatencyDeltaMs,
      costDeltaMicroUsd,
    },
    improvedTasks,
    regressedTasks,
    unchangedTasks,
    perTask,
    recommendation,
    reasons,
  }
}
