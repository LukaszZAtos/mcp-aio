import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { goldenPaths, runGoldenSuite } from '../eval/nightly.js'
import { REGRESSION_LIMIT, type GoldenRun, type GoldenScope } from '../store/golden.js'
import type { SkillStore } from '../store/skills.js'

export interface EvaluationDeps {
  config: Config
  skills: SkillStore
}

export { REGRESSION_LIMIT }

const scopeSchema = z.object({
  skillSlug: z.string().max(200).optional(),
  skillVersion: z.string().max(20).optional(),
  model: z.string().max(120).optional(),
})

function runSummary(run: GoldenRun | null) {
  if (!run) return null
  return {
    id: run.id,
    at: run.at,
    label: run.label,
    scope: run.scope,
    total: run.total,
    passed: run.passed,
    failed: run.failed,
    passRate: run.passRate,
    durationMs: run.durationMs,
    p95Ms: run.p95Ms,
    ledgerOutcomeId: run.ledgerOutcomeId,
    tasks: run.tasks,
  }
}

export function registerEvaluationTools(server: McpServer, deps: EvaluationDeps): void {
  const { config, skills } = deps

  server.registerTool(
    'golden_task_list',
    {
      title: 'List the golden tasks the evaluation runs',
      description:
        'Read the golden task files from `$AGENT_ENV_HOME/golden/tasks` (the 30 starter tasks are copied there once from the package). Each task names a prompt, the command that proves it, the expected exit code, an optional stdout fragment, a timeout and its scope (skill, version, model). A file that cannot be read is listed in `skippedFiles` instead of breaking the list.',
      inputSchema: z.object({
        skillSlug: z.string().max(200).optional(),
        skillVersion: z.string().max(20).optional(),
        model: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { repository } = goldenPaths(config)
        const listed = await repository.list({
          ...(args.skillSlug ? { skillSlug: args.skillSlug } : {}),
          ...(args.skillVersion ? { skillVersion: args.skillVersion } : {}),
          ...(args.model ? { model: args.model } : {}),
        })
        return okJson({ ...listed, count: listed.total })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'golden_task_save',
    {
      title: 'Add or change one golden task',
      description:
        'Write a task file: id, prompt, the command that proves it, the expected exit code (default 0), an optional stdout fragment, a timeout and a scope. The file is what `eval_run` reads, so a task is data, not code. A task with no command or no prompt is refused.',
      inputSchema: z.object({
        id: z.string().min(2).max(120).regex(/^[a-zA-Z0-9._-]+$/, 'Use letters, digits, dots, dashes and underscores'),
        prompt: z.string().min(3).max(500),
        command: z.string().min(2).max(2000),
        cwd: z.string().max(500).optional(),
        expectExitCode: z.number().int().min(-128).max(255).default(0),
        expectStdoutContains: z.string().max(500).optional(),
        timeoutMs: z.number().int().min(1_000).max(180_000).default(60_000),
        scope: scopeSchema.default({}),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { repository } = goldenPaths(config)
        const saved = await repository.save(args)
        return okJson({ ok: true, task: saved.task, file: saved.file })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'eval_run',
    {
      title: 'Run the golden tasks for one scope and record the result',
      description:
        'Execute every task in scope for real: spawn the command, compare the exit code and the stdout fragment, enforce the timeout. Returns per task `passed`, `durationMs` and a detail, plus `total`, `passed`, `failed`, `passRate`, total duration and p95. The run is stored in `$AGENT_ENV_HOME/golden/runs.jsonl` and written to the outcome ledger as `source: "eval"`, which is the proof the C3 gate accepts. A run with any failed task is `failed` in the ledger.',
      inputSchema: z.object({
        label: z.string().min(1).max(60).default('manual'),
        scope: scopeSchema.default({}),
        onlyIds: z.array(z.string().max(120)).max(200).default([]),
        cwd: z.string().max(500).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await runGoldenSuite({
          config,
          skills,
          scope: args.scope,
          label: args.label,
          onlyIds: args.onlyIds,
          ...(args.cwd ? { cwd: args.cwd } : {}),
        })
        return okJson({ ok: true, ...result, file: goldenPaths(config).runs.filePath })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'eval_compare',
    {
      title: 'Show two versions of a skill side by side, and block a regression',
      description:
        'Compare the latest golden runs of a candidate and a baseline scope: pass rates, the difference in percentage points, p95, the tasks that changed verdict, and the recent run history. A candidate that falls by more than 3 percentage points is reported as a regression with the reason `regression`, which is also what blocks a promotion. Read from disk, so it answers after a restart; a torn line is counted in `skippedLines`.',
      inputSchema: z.object({
        skillSlug: z.string().min(1).max(200),
        candidateVersion: z.string().min(1).max(20),
        baselineVersion: z.string().min(1).max(20).optional(),
        model: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(50).default(10),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { runs } = goldenPaths(config)
        const candidate = await runs.latestFor({
          skillSlug: args.skillSlug,
          skillVersion: args.candidateVersion,
          ...(args.model ? { model: args.model } : {}),
        })
        const baselineVersion = args.baselineVersion ?? (await skills.read(args.skillSlug))?.latestVersion ?? null
        const baseline = baselineVersion
          ? await runs.latestFor({
              skillSlug: args.skillSlug,
              skillVersion: baselineVersion,
              ...(args.model ? { model: args.model } : {}),
            })
          : null

        const { schedule } = goldenPaths(config)
        const storedSchedule = await schedule.read()
        const history = await runs.list({ limit: args.limit })
        if (!candidate) {
          return okJson({
            ok: false,
            reason: `no golden run for ${args.skillSlug} ${args.candidateVersion}; call eval_run first`,
            candidate: null,
            baseline: runSummary(baseline),
            regression: null,
            history: { total: history.total, skippedLines: history.skippedLines, runs: history.runs.map(runSummary) },
            schedule: storedSchedule,
            file: runs.filePath,
          })
        }

        const delta = baseline ? candidate.passRate - baseline.passRate : null
        const regression = delta !== null && delta < -REGRESSION_LIMIT
        const candidateTasks = new Map(candidate.tasks.map((task) => [task.id, task]))
        const changed = (baseline?.tasks ?? [])
          .filter((task) => candidateTasks.has(task.id) && candidateTasks.get(task.id)?.passed !== task.passed)
          .map((task) => ({
            id: task.id,
            before: task.passed,
            after: candidateTasks.get(task.id)?.passed ?? false,
          }))

        return okJson({
          ok: !regression,
          skillSlug: args.skillSlug,
          candidateVersion: args.candidateVersion,
          baselineVersion,
          candidate: runSummary(candidate),
          baseline: runSummary(baseline),
          delta,
          deltaPoints: delta === null ? null : Number((delta * 100).toFixed(2)),
          regression: regression
            ? {
                blocked: true,
                reason: `regression: ${(candidate.passRate * 100).toFixed(2)}% is ${Math.abs((delta as number) * 100).toFixed(2)} points below ${(baseline?.passRate ?? 0) * 100 | 0}%, more than the ${REGRESSION_LIMIT * 100} point limit`,
                limit: REGRESSION_LIMIT,
              }
            : null,
          changedTasks: changed,
          history: { total: history.total, skippedLines: history.skippedLines, runs: history.runs.map(runSummary) },
          schedule: storedSchedule,
          file: runs.filePath,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'eval_schedule',
    {
      title: 'Schedule the nightly golden run',
      description:
        'Store a repeatable night run: on or off, the interval in hours, the label and the scope. The server checks the schedule in its background tick and runs the suite when `nextAt` has passed, writing both the golden run and the outcome ledger entry, then moving `nextAt` forward. `runNow` runs the suite once immediately and resets the window. The schedule survives a restart because it is a file in the home.',
      inputSchema: z.object({
        enabled: z.boolean().default(true),
        intervalHours: z.number().min(0.01).max(720).default(24),
        label: z.string().min(1).max(60).default('nightly'),
        scope: scopeSchema.default({}),
        runNow: z.boolean().default(false),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { schedule } = goldenPaths(config)
        let immediate: Awaited<ReturnType<typeof runGoldenSuite>> | null = null
        if (args.runNow) {
          immediate = await runGoldenSuite({ config, skills, scope: args.scope, label: args.label })
        }
        const now = Date.now()
        const next = await schedule.write({
          enabled: args.enabled,
          intervalHours: args.intervalHours,
          label: args.label,
          scope: args.scope,
          nextAt: args.enabled ? new Date(now + args.intervalHours * 3_600_000).toISOString() : null,
          ...(immediate ? { lastRunAt: (immediate.run as GoldenRun).at, lastRunId: (immediate.run as GoldenRun).id } : {}),
        })
        return okJson({ ok: true, schedule: next, file: schedule.filePath, ...(immediate ? { immediate } : {}) })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

export type { GoldenScope }
