import type { McpServer } from '@modelcontextprotocol/server'
import { dirname, join } from 'node:path'
import { z } from 'zod'

import type { Config } from '../config.js'
import { buildEvalReceipt, signEvalReceipt, verifyEvalReceipt } from '../lib/eval-receipt.js'
import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { goldenPaths, runGoldenSuite } from '../eval/nightly.js'
import { REGRESSION_LIMIT, type GoldenRun, type GoldenScope } from '../store/golden.js'
import type { SkillStore } from '../store/skills.js'
import type { SnapshotStore } from '../store/snapshots.js'

export interface EvaluationDeps {
  config: Config
  skills: SkillStore
  /** Signs receipts with the same Ed25519 key the checkpoints and the audit bundle use. */
  snapshots?: SnapshotStore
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
  const { config, skills, snapshots } = deps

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
    'evaluation_receipt_get',
    {
      title: 'Issue (or verify) a signed receipt for one evaluation run',
      description:
        'Name a golden run and get a receipt anybody can check without this server: the run digest, the per-assertion verdicts, the pass rate and an Ed25519 signature from the checkpoint key. The receipt is written under `golden/receipts/<runId>.json` so it can be attached to a review, and the reply carries the verdict of verifying what was just produced, including whether the stored run still hashes to the same digest. Pass `receipt` instead of `runId` to verify a receipt somebody handed you: it needs no run, no store and no key. With `latest: true` the newest run is used, which is what a nightly check wants.',
      inputSchema: z
        .object({
          runId: z.string().min(6).max(80).optional().describe('Run id from eval_run or eval_compare (gtr_...).'),
          latest: z.boolean().default(false).describe('Use the newest run instead of a run id.'),
          receipt: z
            .record(z.string(), z.unknown())
            .optional()
            .describe('Verify this receipt instead of issuing one: { body, canonical, digest, signature? }.'),
          publicKeyPem: z
            .string()
            .max(4000)
            .optional()
            .describe('Verify against this PEM key instead of the one the receipt carries.'),
        })
        .refine((value) => Boolean(value.runId) || value.latest || value.receipt, {
          message: 'pass runId, latest: true, or receipt to verify',
        }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        // Verification mode: one pasted receipt, no store, no home, no key of ours.
        if (args.receipt) {
          const verdict = verifyEvalReceipt(args.receipt, args.publicKeyPem ? { publicKeyPem: args.publicKeyPem } : {})
          if (verdict.digest === 'malformed') {
            return fail('The receipt is not an evaluation receipt: it needs a body object and a canonical string.')
          }
          if (verdict.digest === 'mismatch') {
            return fail(
              `RECEIPT_DIGEST_MISMATCH — the receipt does not match its own digest (expected ${verdict.expected ?? 'none'}, got ${verdict.actual ?? 'none'}).`,
            )
          }
          return okJson({ verified: verdict, receipt: args.receipt })
        }

        const { runs } = goldenPaths(config)
        let run: GoldenRun | null = null
        if (args.runId) {
          const found = await runs.getById(args.runId)
          run = found.run
          if (!run) return fail(`no golden run with id "${args.runId}" in ${found.file}`)
        } else {
          run = (await runs.list({ limit: 1 })).runs[0] ?? null
          if (!run) return fail('no golden run has been recorded yet; run eval_run first')
        }

        const unsigned = buildEvalReceipt(run)
        const receipt = snapshots ? await signEvalReceipt(unsigned, snapshots).catch(() => unsigned) : unsigned
        const verdict = verifyEvalReceipt(receipt, { run })

        // The receipt is written next to the runs file so a review can quote a path, and a write
        // failure is reported in the reply instead of silently losing the artifact.
        const dir = join(dirname(config.goldenRunsFile), 'receipts')
        const file = join(dir, `${run.id}.json`)
        let stored = true
        let storeError: string | undefined
        try {
          await ensureDir(dir)
          await writeFileAtomic(file, `${JSON.stringify(receipt, null, 2)}\n`)
        } catch (error) {
          stored = false
          storeError = describeError(error)
        }

        return okJson({
          ok: verdict.valid,
          runId: run.id,
          signed: Boolean(receipt.signature),
          file: stored ? file : null,
          ...(storeError ? { storeError } : {}),
          verified: verdict,
          receipt,
        })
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
