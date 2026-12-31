import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import type { EvalStore } from '../store/evals.js'
import type { OutcomeStatus } from '../store/outcomes.js'
import type { OutcomeStore } from '../store/outcomes.js'
import {
  PromotionStore,
  summarizeWindow,
  WILSON_Z,
  type PromotionCheck,
  type PromotionWindow,
} from '../store/promotions.js'
import { REGRESSION_LIMIT, type GoldenRunStore } from '../store/golden.js'
import type { SkillStore } from '../store/skills.js'
import type { ConfigAuditStore } from '../store/config-audit.js'

export interface PromotionDeps {
  skills: SkillStore
  evals: EvalStore
  outcomes: OutcomeStore
  promotions: PromotionStore
  /** Golden runs, when the instance has them; without them the check is skipped. */
  goldenRuns?: GoldenRunStore
  /** Config audit store, when available. */
  configAudit?: ConfigAuditStore
}

export interface PromotionGateInput {
  skillName: string
  versionId: string
  runIds: string[]
  baselineRunIds?: string[]
  evalRunId?: string
  minRuns?: number
  author?: string
  /**
   * A brand new skill has no version to replace. The run, eval and bound gates
   * still apply; only the "already active" refusal and the baseline comparison
   * are dropped, so the first version can be activated.
   */
  allowFirstActivation?: boolean
  /**
   * A candidate accept retries the same version that is already active, because
   * the skill was written from the candidate on the first attempt. That is the
   * version under test, not a promotion of the current one, so the
   * "already active" refusal is skipped; the run, eval and bound gates stay.
   */
  allowActiveVersion?: boolean
}

export const MIN_RUNS = 5
export const MAX_RUN_IDS = 50

interface ResolvedRun {
  runId: string
  outcome: OutcomeStatus
  project?: string
}

/** Look every cited run up in the ledger. An invented run id resolves to nothing. */
async function resolveRuns(
  outcomes: OutcomeStore,
  runIds: string[],
): Promise<{ found: ResolvedRun[]; missing: string[] }> {
  const found: ResolvedRun[] = []
  const missing: string[] = []
  for (const runId of runIds) {
    const record = await outcomes.findByRunId(runId)
    if (!record) {
      missing.push(runId)
      continue
    }
    found.push({
      runId,
      outcome: record.outcome,
      ...(record.evidence.project ? { project: record.evidence.project } : {}),
    })
  }
  return { found, missing }
}

/** Ledger runs that name this skill and version in their evidence. */
async function scanRunsFor(outcomes: OutcomeStore, slug: string, versionId: string): Promise<string[]> {
  const { records } = await outcomes.query({ limit: 500 })
  return records
    .filter((record) => {
      const evidence = record.evidence as Record<string, unknown>
      return evidence.skillSlug === slug && evidence.skillVersion === versionId && typeof evidence.runId === 'string'
    })
    .map((record) => String((record.evidence as Record<string, unknown>).runId))
}

function windowOf(runs: ResolvedRun[]): PromotionWindow {
  return summarizeWindow(runs.map((run) => run.outcome))
}

function windowText(window: PromotionWindow): string {
  const bound = window.lowerBound === null ? 'no sample' : window.lowerBound.toFixed(4)
  return `${window.wins}/${window.runs} won (lower bound ${bound})`
}

function insufficientRunsReason(window: PromotionWindow, minRuns: number): string {
  const short = Math.max(0, minRuns - window.runs)
  return `insufficient_runs: ${window.runs} run(s) with a known verdict for ${minRuns} needed (${short} more); ${window.unknown} run(s) had no verdict`
}

async function passingEvalFor(
  evals: EvalStore,
  slug: string,
  versionId: string,
): Promise<{ evalRunId: string | null; evalSuiteId: string | null; detail: string }> {
  const results = await evals.listResults({ skillSlug: slug, limit: 500 })
  const matching = results.find(
    (result) =>
      result.passed &&
      (result.skillVersion === versionId || result.skillVersion === null) &&
      // A run recorded before versions existed cannot prove this version alone,
      // so it is accepted only when it is the newest passing record for the skill.
      (result.skillVersion === versionId || result.suiteId === results[0]?.suiteId),
  )
  if (!matching) {
    return {
      evalRunId: null,
      evalSuiteId: null,
      detail: `no passing eval run for ${slug} ${versionId}`,
    }
  }
  return {
    evalRunId: matching.id,
    evalSuiteId: matching.suiteId,
    detail: `eval ${matching.suiteName} passed ${matching.passedAssertions}/${matching.totalAssertions} assertions for ${matching.skillVersion ?? 'an unversioned run'}`,
  }
}

/**
 * A passing eval can also live in the outcome ledger: `outcome_record` with
 * `source: "eval"`, a suite name and a success verdict. That is the same record
 * `outcome_query` shows, so the proof is checkable after a restart and by an
 * outside process.
 */
async function passingEvalInLedger(
  outcomes: OutcomeStore,
  slug: string,
  versionId: string,
): Promise<{ evalRunId: string | null; evalSuiteId: string | null; detail: string }> {
  const { records } = await outcomes.query({ source: 'eval', outcome: 'success', limit: 200 })
  const match = records.find((record) => {
    const evidence = record.evidence as Record<string, unknown>
    return evidence.skillSlug === slug && evidence.skillVersion === versionId
  })
  if (!match) {
    return { evalRunId: null, evalSuiteId: null, detail: `no passing eval in the outcome ledger for ${slug} ${versionId}` }
  }
  const suite = String((match.evidence as Record<string, unknown>).evalSuite ?? 'unnamed suite')
  return {
    evalRunId: String((match.evidence as Record<string, unknown>).runId ?? match.id),
    evalSuiteId: suite,
    detail: `eval ${suite} passed for ${slug} ${versionId} (ledger ${match.id})`,
  }
}

/**
 * The whole gate in one place, so `skill_promote` and `skill_candidate_accept`
 * cannot drift apart: the runs, the eval, the Wilson bound, the stored
 * decision and the activation. Throws only when the skill or the version does
 * not exist; every refusal comes back as a stored decision.
 */
export async function promotionGate(
  deps: PromotionDeps,
  input: PromotionGateInput,
): Promise<{ accepted: boolean; payload: Record<string, unknown> }> {
  const { skills, evals, outcomes, promotions, configAudit } = deps
  const minRuns = Math.max(MIN_RUNS, input.minRuns ?? MIN_RUNS)
  const author = input.author ?? 'skill_promote'

  const skill = await skills.read(input.skillName)
  if (!skill) {
    throw new Error(`No skill named "${input.skillName}". Create it with skill_create first.`)
  }
  const candidate = await skills.getVersion(skill.name, input.versionId)
  if (!candidate) {
    const versions = await skills.listVersions(skill.name)
    throw new Error(
      `Version "${input.versionId}" does not exist for "${skill.name}". Available: ${versions.map((v) => v.versionId).join(', ') || 'none'}.`,
    )
  }

  let previousVersionId = skill.latestVersion ?? null
  if (input.allowActiveVersion && previousVersionId === candidate.versionId) {
    previousVersionId = null
  }
  if (input.allowFirstActivation && previousVersionId === candidate.versionId) {
    const versions = await skills.listVersions(skill.name)
    if (versions.length === 1) previousVersionId = null
  }

  if (previousVersionId === candidate.versionId) {
    const stored = await promotions.append({
      action: 'promote',
      status: 'rejected',
      skill: skill.name,
      slug: skill.slug,
      fromVersionId: previousVersionId,
      toVersionId: candidate.versionId,
      candidate: summarizeWindow([]),
      baseline: summarizeWindow([]),
      minRuns,
      checks: [{ name: 'candidate_is_new', ok: false, detail: `${candidate.versionId} is already active` }],
      reasons: [
        `already_active: ${candidate.versionId} is the version this skill already runs; save a new version and promote that`,
      ],
      evidence: {
        runIds: [],
        baselineRunIds: [],
        missingRunIds: [],
        unknownRunIds: [],
        evalRunId: null,
        evalSuiteId: null,
        evalSource: null,
      },
      ...(input.author ? { author: input.author } : {}),
    })
    return {
      accepted: false,
      payload: {
        ok: false,
        status: 'rejected',
        skill: skill.name,
        candidateVersionId: candidate.versionId,
        previousVersionId,
        reasons: stored.decision.reasons,
        decision: stored.decision,
        stored: stored.stored,
        file: promotions.filePath,
      },
    }
  }

  const candidateRunIds =
    input.runIds.length > 0 ? input.runIds : await scanRunsFor(outcomes, skill.slug, candidate.versionId)
  const candidateRuns = await resolveRuns(outcomes, candidateRunIds)
  const candidateWindow = windowOf(candidateRuns.found)

  const baselineRunIds =
    input.baselineRunIds && input.baselineRunIds.length > 0
      ? input.baselineRunIds
      : previousVersionId
        ? await scanRunsFor(outcomes, skill.slug, previousVersionId)
        : []
  const baselineRuns = await resolveRuns(outcomes, baselineRunIds)
  const baselineWindow = windowOf(baselineRuns.found)

  let evalSource: 'eval_store' | 'outcome_ledger' | null = null
  let evalProof: { evalRunId: string | null; evalSuiteId: string | null; detail: string }
  if (input.evalRunId) {
    const results = await evals.listResults({ skillSlug: skill.slug, limit: 500 })
    const pinned = results.find((result) => result.id === input.evalRunId)
    evalProof = pinned
      ? {
          evalRunId: pinned.passed ? pinned.id : null,
          evalSuiteId: pinned.suiteId,
          detail: pinned.passed
            ? `eval ${pinned.suiteName} passed ${pinned.passedAssertions}/${pinned.totalAssertions} assertions`
            : `eval ${pinned.suiteName} failed ${pinned.totalAssertions - pinned.passedAssertions}/${pinned.totalAssertions} assertions`,
        }
      : { evalRunId: null, evalSuiteId: null, detail: `eval run ${input.evalRunId} does not exist` }
    evalSource = evalProof.evalRunId !== null ? 'eval_store' : null
  } else {
    const fromStore = await passingEvalFor(evals, skill.slug, candidate.versionId)
    evalProof =
      fromStore.evalRunId !== null ? fromStore : await passingEvalInLedger(outcomes, skill.slug, candidate.versionId)
    evalSource =
      fromStore.evalRunId !== null ? 'eval_store' : evalProof.evalRunId !== null ? 'outcome_ledger' : null
  }

  const checks: PromotionCheck[] = []
  const reasons: string[] = []
  const unknownRunIds = candidateRuns.found.filter((run) => run.outcome === 'unknown').map((run) => run.runId)

  if (candidateRuns.missing.length === 0) {
    checks.push({
      name: 'evidence_found',
      ok: true,
      detail: `${candidateRuns.found.length} cited run(s) resolved in the outcome ledger`,
    })
  } else {
    checks.push({
      name: 'evidence_found',
      ok: false,
      detail: `${candidateRuns.missing.length} cited run(s) are not in the ledger`,
    })
    reasons.push(
      `evidence_not_found: ${candidateRuns.missing.join(', ')} ${candidateRuns.missing.length === 1 ? 'is' : 'are'} not in the outcome ledger`,
    )
  }

  if (evalProof.evalRunId) {
    checks.push({ name: 'eval_passed', ok: true, detail: evalProof.detail })
  } else {
    checks.push({ name: 'eval_passed', ok: false, detail: evalProof.detail })
    reasons.push(`no_evaluation: ${evalProof.detail}; record a passing eval run for ${candidate.versionId} first`)
  }

  if (candidateWindow.runs >= minRuns) {
    checks.push({
      name: 'minimum_runs',
      ok: true,
      detail: `${candidateWindow.runs} run(s) with a verdict, ${minRuns} required`,
    })
  } else {
    checks.push({
      name: 'minimum_runs',
      ok: false,
      detail: `${candidateWindow.runs} run(s) with a verdict, ${minRuns} required`,
    })
    reasons.push(insufficientRunsReason(candidateWindow, minRuns))
  }

  const improves =
    candidateWindow.lowerBound !== null &&
    candidateWindow.lowerBound > 0 &&
    (baselineWindow.lowerBound === null || candidateWindow.lowerBound > baselineWindow.lowerBound)
  if (improves) {
    checks.push({
      name: 'wilson_improves',
      ok: true,
      detail: `candidate ${windowText(candidateWindow)} against previous ${windowText(baselineWindow)}`,
    })
  } else {
    checks.push({
      name: 'wilson_improves',
      ok: false,
      detail: `candidate ${windowText(candidateWindow)} against previous ${windowText(baselineWindow)}`,
    })
    reasons.push(
      `low_confidence: ${windowText(candidateWindow)} is not above the version it would replace, ${windowText(baselineWindow)}; z=${WILSON_Z}`,
    )
  }

  // A golden run measures the version on real tasks. When both the candidate and
  // the version it would replace have one, a drop of more than 3 points is a
  // regression and blocks the promotion with that exact reason.
  let goldenDelta: number | null = null
  let goldenCandidatePassRate: number | null = null
  let goldenBaselinePassRate: number | null = null
  if (deps.goldenRuns && previousVersionId) {
    const candidateRun = await deps.goldenRuns.latestFor({ skillSlug: skill.slug, skillVersion: candidate.versionId })
    const baselineRun = await deps.goldenRuns.latestFor({ skillSlug: skill.slug, skillVersion: previousVersionId })
    if (candidateRun && baselineRun) {
      goldenCandidatePassRate = candidateRun.passRate
      goldenBaselinePassRate = baselineRun.passRate
      goldenDelta = candidateRun.passRate - baselineRun.passRate
      const detail = `candidate ${(candidateRun.passRate * 100).toFixed(2)}% against ${(baselineRun.passRate * 100).toFixed(2)}% on ${candidateRun.total} golden task(s), limit ${REGRESSION_LIMIT * 100} points`
      if (goldenDelta < -REGRESSION_LIMIT) {
        checks.push({ name: 'golden_no_regression', ok: false, detail })
        reasons.push(
          `regression: ${Math.abs(goldenDelta * 100).toFixed(2)} points below ${previousVersionId} (${(baselineRun.passRate * 100).toFixed(2)}% to ${(candidateRun.passRate * 100).toFixed(2)}%), more than the ${REGRESSION_LIMIT * 100} point limit`,
        )
      } else {
        checks.push({ name: 'golden_no_regression', ok: true, detail })
      }
    } else {
      checks.push({
        name: 'golden_no_regression',
        ok: true,
        detail: 'no golden run for both versions; the regression check was skipped',
      })
    }
  }

  const accepted = reasons.length === 0
  let activatedVersionId: string | null = null
  if (accepted) {
    const saved = await skills.save({
      name: skill.name,
      description: candidate.description,
      instructions: candidate.instructions,
      overwrite: true,
      author,
      reason: `Promotion ${candidate.versionId}: ${windowText(candidateWindow)}`,
    })
    activatedVersionId = saved.version.versionId
  }

  const stored = await promotions.append({
    action: 'promote',
    status: accepted ? 'accepted' : 'rejected',
    skill: skill.name,
    slug: skill.slug,
    fromVersionId: previousVersionId,
    toVersionId: candidate.versionId,
    activatedVersionId,
    candidate: candidateWindow,
    baseline: baselineWindow,
    minRuns,
    checks,
    reasons,
    evidence: {
      runIds: candidateRunIds,
      baselineRunIds,
      missingRunIds: candidateRuns.missing,
      unknownRunIds,
      evalRunId: evalProof.evalRunId,
      evalSuiteId: evalProof.evalSuiteId,
      evalSource,
    },
    ...(input.author ? { author: input.author } : {}),
  })

  // R594: record config audit entry for skill promotion/demotion
  if (configAudit) {
    try {
      await configAudit.record({
        actor: input.author ?? 'skill_promote',
        actorRole: 'system',
        category: 'other',
        action: accepted ? 'promoted' : 'rejected',
        target: input.versionId ?? 'candidate',
        before: { status: previousVersionId ? 'promoted' : 'candidate' },
        after: { status: accepted ? 'promoted' : 'rejected', skill: skill.name, version: candidate.versionId },
        note: accepted ? `promoted ${skill.name} ${candidate.versionId}` : `rejected ${skill.name} ${candidate.versionId}`,
      })
    } catch {
      // config-audit failure is non-blocking
    }
  }

  return {
    accepted,
    payload: {
      ok: accepted,
      status: accepted ? 'accepted' : 'rejected',
      skill: skill.name,
      candidateVersionId: candidate.versionId,
      previousVersionId,
      activatedVersionId,
      window: candidateWindow,
      baseline: baselineWindow,
      delta:
        candidateWindow.lowerBound !== null && baselineWindow.lowerBound !== null
          ? candidateWindow.lowerBound - baselineWindow.lowerBound
          : null,
      z: WILSON_Z,
      minRuns,
      checks,
      reasons,
      evidence: {
        runIds: candidateRunIds,
        baselineRunIds,
        missingRunIds: candidateRuns.missing,
        unknownRunIds,
        evalRunId: evalProof.evalRunId,
        evalSuiteId: evalProof.evalSuiteId,
        evalSource,
      },
      golden: {
        candidatePassRate: goldenCandidatePassRate,
        baselinePassRate: goldenBaselinePassRate,
        delta: goldenDelta,
        limit: REGRESSION_LIMIT,
      },
      decision: stored.decision,
      stored: stored.stored,
      file: promotions.filePath,
      ...(stored.error ? { storeError: stored.error } : {}),
    },
  }
}

export function registerPromotionTools(server: McpServer, deps: PromotionDeps): void {
  const { skills, evals, outcomes, promotions, configAudit } = deps

  server.registerTool(
    'skill_promote',
    {
      title: 'Promote a skill version only when the runs and an eval say it is better',
      description:
        'Replace the active version of a skill with a candidate, gated by evidence. The candidate needs a passing eval run, at least 5 runs with a known verdict, and a Wilson lower bound (two-sided 95%) above the version it replaces. Each cited run id is looked up in the outcome ledger; an id that does not exist fails the gate. A refusal is stored with its reason (`no_evaluation`, `insufficient_runs`, `low_confidence`, `evidence_not_found`) and returned as an error, so a weak version cannot be promoted because someone wrote that it is better.',
      inputSchema: z.object({
        skillName: z.string().min(1).max(200),
        versionId: z.string().min(1).max(20).describe('The candidate version, e.g. v3'),
        runIds: z
          .array(z.string().min(1).max(80))
          .max(MAX_RUN_IDS)
          .default([])
          .describe('Ledger runs credited to the candidate. Omit to use runs that name it in their evidence'),
        baselineRunIds: z
          .array(z.string().min(1).max(80))
          .max(MAX_RUN_IDS)
          .default([])
          .describe('Runs of the version being replaced. Omit to scan the ledger for that version'),
        evalRunId: z.string().max(80).optional().describe('Pin one eval run instead of taking the newest passing one'),
        minRuns: z.number().int().min(MIN_RUNS).max(50).default(MIN_RUNS),
        author: z.string().max(80).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const { accepted, payload } = await promotionGate(deps, {
          skillName: args.skillName,
          versionId: args.versionId,
          runIds: args.runIds,
          baselineRunIds: args.baselineRunIds,
          ...(args.evalRunId ? { evalRunId: args.evalRunId } : {}),
          minRuns: args.minRuns,
          ...(args.author ? { author: args.author } : {}),
        })
        return accepted ? okJson(payload) : { ...okJson(payload), isError: true }
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_demote',
    {
      title: 'Put a skill back to the version that was there before, in one call',
      description:
        'Restore the active version of a skill: an explicit `toVersionId`, else the version the last accepted promotion replaced, else the previous snapshot. The restored content is written as a new version, the decision is stored as an accepted demotion with the reason, and the reply names the version that is now active.',
      inputSchema: z.object({
        skillName: z.string().min(1).max(200),
        toVersionId: z.string().min(1).max(20).optional(),
        reason: z.string().min(5).max(500).default('Operator demoted the skill version.'),
        author: z.string().max(80).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const skill = await skills.read(args.skillName)
        if (!skill) return fail(`No skill named "${args.skillName}".`)
        const currentVersionId = skill.latestVersion ?? null

        let targetVersionId = args.toVersionId ?? null
        if (!targetVersionId) {
          const history = await promotions.list({ skill: skill.name, action: 'promote', status: 'accepted', limit: 20 })
          targetVersionId = history.decisions[0]?.fromVersionId ?? null
        }
        if (!targetVersionId) {
          const versions = await skills.listVersions(skill.name)
          targetVersionId = versions.find((version) => version.versionId !== currentVersionId)?.versionId ?? null
        }
        if (!targetVersionId) {
          return fail(
            `No version to restore for "${skill.name}": it has ${(await skills.listVersions(skill.name)).length} version(s) and no earlier promotion.`,
          )
        }
        if (targetVersionId === currentVersionId) {
          return fail(`"${skill.name}" is already at ${targetVersionId}; there is nothing to restore.`)
        }

        const restored = await skills.rollback(skill.name, targetVersionId, args.author ?? 'skill_demote')
        const stored = await promotions.append({
          action: 'demote',
          status: 'accepted',
          skill: skill.name,
          slug: skill.slug,
          fromVersionId: currentVersionId,
          toVersionId: targetVersionId,
          activatedVersionId: restored.version.versionId,
          candidate: summarizeWindow([]),
          baseline: summarizeWindow([]),
          minRuns: MIN_RUNS,
          checks: [
            {
              name: 'rollback_applied',
              ok: true,
              detail: `${skill.name} now runs ${targetVersionId} content as ${restored.version.versionId}`,
            },
          ],
          reasons: [],
          evidence: {
            runIds: [],
            baselineRunIds: [],
            missingRunIds: [],
            unknownRunIds: [],
            evalRunId: null,
            evalSuiteId: null,
            evalSource: null,
          },
          note: args.reason,
          ...(args.author ? { author: args.author } : {}),
        })

        return okJson({
          ok: true,
          status: 'accepted',
          skill: skill.name,
          fromVersionId: currentVersionId,
          toVersionId: targetVersionId,
          activeVersionId: restored.version.versionId,
          reason: args.reason,
          decision: stored.decision,
          stored: stored.stored,
          file: promotions.filePath,
          ...(stored.error ? { storeError: stored.error } : {}),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_compare',
    {
      title: 'Compare two skill versions on the runs they have, without promoting',
      description:
        'Read-only view of the same gate `skill_promote` applies: per version the runs with a verdict, the wins, the Wilson lower bound (two-sided 95%), the checks and the reasons a promotion would be refused, plus the decision history for the skill. Nothing is written except what the reply says.',
      inputSchema: z.object({
        skillName: z.string().min(1).max(200),
        candidateVersionId: z.string().min(1).max(20),
        baselineVersionId: z.string().min(1).max(20).optional().describe('Defaults to the active version'),
        runIds: z.array(z.string().min(1).max(80)).max(MAX_RUN_IDS).default([]),
        baselineRunIds: z.array(z.string().min(1).max(80)).max(MAX_RUN_IDS).default([]),
        minRuns: z.number().int().min(MIN_RUNS).max(50).default(MIN_RUNS),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const skill = await skills.read(args.skillName)
        if (!skill) return fail(`No skill named "${args.skillName}".`)
        const candidate = await skills.getVersion(skill.name, args.candidateVersionId)
        if (!candidate) return fail(`Version "${args.candidateVersionId}" does not exist for "${skill.name}".`)
        const baselineVersionId = args.baselineVersionId ?? skill.latestVersion ?? null
        if (baselineVersionId) {
          const baseline = await skills.getVersion(skill.name, baselineVersionId)
          if (!baseline) return fail(`Version "${baselineVersionId}" does not exist for "${skill.name}".`)
        }

        const candidateRunIds =
          args.runIds.length > 0 ? args.runIds : await scanRunsFor(outcomes, skill.slug, candidate.versionId)
        const baselineRunIds =
          args.baselineRunIds.length > 0
            ? args.baselineRunIds
            : baselineVersionId
              ? await scanRunsFor(outcomes, skill.slug, baselineVersionId)
              : []
        const candidateRuns = await resolveRuns(outcomes, candidateRunIds)
        const baselineRuns = await resolveRuns(outcomes, baselineRunIds)
        const candidateWindow = windowOf(candidateRuns.found)
        const baselineWindow = windowOf(baselineRuns.found)
        const evalFromStore = await passingEvalFor(evals, skill.slug, candidate.versionId)
        const evalProof =
          evalFromStore.evalRunId !== null
            ? evalFromStore
            : await passingEvalInLedger(outcomes, skill.slug, candidate.versionId)

        const checks: PromotionCheck[] = [
          {
            name: 'evidence_found',
            ok: candidateRuns.missing.length === 0,
            detail: `${candidateRuns.found.length} resolved, ${candidateRuns.missing.length} missing`,
          },
          { name: 'eval_passed', ok: evalProof.evalRunId !== null, detail: evalProof.detail },
          {
            name: 'minimum_runs',
            ok: candidateWindow.runs >= args.minRuns,
            detail: `${candidateWindow.runs} run(s) with a verdict, ${args.minRuns} required`,
          },
          {
            name: 'wilson_improves',
            ok:
              candidateWindow.lowerBound !== null &&
              candidateWindow.lowerBound > 0 &&
              (baselineWindow.lowerBound === null || candidateWindow.lowerBound > baselineWindow.lowerBound),
            detail: `candidate ${windowText(candidateWindow)} against ${windowText(baselineWindow)}`,
          },
        ]
        const history = await promotions.list({ skill: skill.name, limit: 10 })
        return okJson({
          skill: skill.name,
          slug: skill.slug,
          candidateVersionId: candidate.versionId,
          baselineVersionId,
          candidate: candidateWindow,
          baseline: baselineWindow,
          delta:
            candidateWindow.lowerBound !== null && baselineWindow.lowerBound !== null
              ? candidateWindow.lowerBound - baselineWindow.lowerBound
              : null,
          z: WILSON_Z,
          minRuns: args.minRuns,
          wouldPromote: checks.every((check) => check.ok),
          checks,
          unresolvedRunIds: candidateRuns.missing,
          history: {
            total: history.total,
            accepted: history.byStatus.accepted,
            rejected: history.byStatus.rejected,
            skippedLines: history.skippedLines,
            decisions: history.decisions.map((decision) => ({
              id: decision.id,
              at: decision.at,
              action: decision.action,
              status: decision.status,
              fromVersionId: decision.fromVersionId,
              toVersionId: decision.toVersionId,
              reasons: decision.reasons,
            })),
          },
          file: promotions.filePath,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
