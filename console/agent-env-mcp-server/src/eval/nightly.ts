/**
 * One golden run, written twice: a line in the golden run store and a line in
 * the outcome ledger with `source: "eval"`. The ledger line is what the C3 gate
 * reads as its eval proof, so a nightly run keeps that proof fresh without
 * anyone copying a number by hand.
 */
import { shippedAsset } from '../lib/asset-paths.js'

import type { Config } from '../config.js'
import { GoldenRepository, GoldenRunStore, GoldenScheduleStore, type GoldenScope } from '../store/golden.js'
import { OutcomeStore } from '../store/outcomes.js'
import type { SkillStore } from '../store/skills.js'
import { runGoldenTasks } from './runner.js'

export function goldenPaths(config: Config): {
  repository: GoldenRepository
  runs: GoldenRunStore
  schedule: GoldenScheduleStore
} {
  const seedDir = shippedAsset('agent-env-mcp-server/golden/tasks', 'golden/tasks')
  return {
    repository: new GoldenRepository(config.goldenTasksDir, seedDir),
    runs: new GoldenRunStore(config.goldenRunsFile),
    schedule: new GoldenScheduleStore(config.goldenScheduleFile),
  }
}

export async function runGoldenSuite(deps: {
  config: Config
  skills: SkillStore
  scope?: GoldenScope
  label?: string
  onlyIds?: string[]
  cwd?: string
  concurrency?: number
  timeoutMs?: number
}): Promise<{
  run: unknown
  stored: boolean
  ledger: { id: string; outcome: string; ok: boolean; error?: string }
  skippedFiles: string[]
  seeded: number
  slowTasks: Array<{ id: string; durationMs: number; passed: boolean }>
  slowestTasks: Array<{ id: string; durationMs: number; passed: boolean }>
  slowThresholdMs: number
}> {
  const { repository, runs } = goldenPaths(deps.config)
  const outcomes = new OutcomeStore(deps.config.outcomesFile)
  const scope = deps.scope ?? {}
  const label = deps.label ?? 'manual'
  const listed = await repository.list(scope)
  const execution = await runGoldenTasks(listed.tasks, {
    ...(deps.cwd ? { cwd: deps.cwd } : {}),
    ...(deps.onlyIds ? { onlyIds: deps.onlyIds } : {}),
    ...(deps.concurrency !== undefined ? { concurrency: deps.concurrency } : {}),
    ...(deps.timeoutMs !== undefined ? { timeoutMs: deps.timeoutMs } : {}),
  })

  const outcome = execution.total > 0 && execution.passed === execution.total ? 'success' : 'failed'
  const ledgerRecord = outcomes.append({
    source: 'eval',
    kind: 'eval_run',
    outcome,
    evidence: {
      evalSuite: `golden:${label}`,
      skillSlug: scope.skillSlug,
      skillVersion: scope.skillVersion,
      model: scope.model,
      passed: execution.passed,
      total: execution.total,
      passRate: execution.passRate,
      note: `golden ${label}`,
    },
  })
  await outcomes.waitForPending()

  const saved = await runs.append({
    label,
    scope,
    total: execution.total,
    passed: execution.passed,
    failed: execution.failed,
    passRate: execution.passRate,
    durationMs: execution.durationMs,
    p95Ms: execution.p95Ms,
    tasks: execution.results,
    ledgerOutcomeId: ledgerRecord.id,
  })

  // The run points back at its ledger line, so a reader can go from the
  // per-task result to the proof and back.

  return {
    run: saved.run,
    stored: saved.stored,
    ledger: {
      id: ledgerRecord.id,
      outcome,
      ok: true,
    },
    skippedFiles: listed.skippedFiles,
    seeded: listed.seeded,
    slowTasks: execution.slowTasks,
    slowestTasks: execution.slowestTasks,
    slowThresholdMs: execution.slowThresholdMs,
  }
}

/**
 * Called from the server's background tick. A schedule that is due runs the
 * suite and moves its own `nextAt` forward, so a restart does not repeat a run
 * that already happened and a missed window runs once on the next tick.
 */
export async function runDueGoldenEvaluations(deps: {
  config: Config
  skills: SkillStore
}): Promise<{ ran: string | null }> {
  const { schedule } = goldenPaths(deps.config)
  const current = await schedule.read()
  if (!current.enabled) return { ran: null }
  if (current.nextAt && new Date(current.nextAt).getTime() > Date.now()) return { ran: null }

  const result = await runGoldenSuite({
    config: deps.config,
    skills: deps.skills,
    scope: current.scope,
    label: current.label,
  })
  const run = result.run as { id: string; at: string }
  await schedule.write({
    lastRunAt: run.at,
    lastRunId: run.id,
    nextAt: new Date(Date.now() + current.intervalHours * 3_600_000).toISOString(),
  })
  return { ran: run.id }
}
