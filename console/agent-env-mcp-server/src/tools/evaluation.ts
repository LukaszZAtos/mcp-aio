import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { completeWithConfiguredProvider } from '../ai/complete.js'
import type { Config } from '../config.js'
import {
  buildJudgePrompt,
  EVAL_JUDGE_KIND,
  EVAL_JUDGE_SOURCE,
  findDeterministicEvidence,
  JUDGE_DRAFT_MAX_CHARS,
  JUDGE_MIN_OUTPUT_TOKENS,
  JUDGE_RUBRIC_MAX_CHARS,
  JUDGE_SCORE_SCALE,
  JUDGE_TOKEN_BUDGET_DEFAULT,
  JUDGE_TOKEN_BUDGET_MAX,
  JUDGE_TOKEN_BUDGET_MIN,
  parseJudgeResponse,
  sha256Text,
} from '../eval/judge.js'
import { goldenPaths, runGoldenSuite } from '../eval/nightly.js'
import { redactText } from '../lib/redact.js'
import { describeError, fail, failCode, okJson } from '../lib/result.js'
import { REGRESSION_LIMIT, type GoldenRun, type GoldenScope } from '../store/golden.js'
import type { InferenceProviderStore } from '../store/inference.js'
import type { OutcomeStore } from '../store/outcomes.js'
import type { SkillStore } from '../store/skills.js'

export interface EvaluationDeps {
  config: Config
  skills: SkillStore
  inference: InferenceProviderStore
  outcomes: OutcomeStore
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
  const { config, skills, inference, outcomes } = deps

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
        concurrency: z.number().int().min(1).max(64).optional(),
        timeoutMs: z.number().int().min(100).max(600000).optional().describe('Optional per-task timeout in ms (100-600000); when omitted each golden task keeps its own timeoutMs'),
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
          ...(args.concurrency !== undefined ? { concurrency: args.concurrency } : {}),
          ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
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

  server.registerTool(
    'eval_judge',
    {
      title: 'Grade a draft against a rubric with an advisory model judge',
      description:
        'Grade a draft output against a caller rubric with a configured inference provider and store an advisory judge receipt (judge model, prompt hash, rubric, score, reasons, quoted evidence, usage tokens) in the outcome ledger as source "eval_judge". Use eval_run for deterministic checks, which always win over this advisory score; use eval_judge only for rubric feedback when a provider is configured. Returns the receipt, outcome id and deterministic evidence for the same output; spends provider tokens and writes an outcome, and is off with a clear error when no provider is configured.',
      inputSchema: z.object({
        rubric: z
          .string()
          .min(1)
          .describe(`Rubric text that defines the grading criteria; at most ${JUDGE_RUBRIC_MAX_CHARS.toLocaleString('en-US')} characters`),
        draft: z
          .string()
          .min(1)
          .describe(`Draft output to grade; at most ${JUDGE_DRAFT_MAX_CHARS.toLocaleString('en-US')} characters`),
        tokenBudget: z
          .number()
          .int()
          .min(JUDGE_TOKEN_BUDGET_MIN)
          .max(JUDGE_TOKEN_BUDGET_MAX)
          .default(JUDGE_TOKEN_BUDGET_DEFAULT)
          .describe(
            `Maximum tokens for the judge call, prompt estimate plus output cap (${JUDGE_TOKEN_BUDGET_MIN}-${JUDGE_TOKEN_BUDGET_MAX.toLocaleString('en-US')}, default ${JUDGE_TOKEN_BUDGET_DEFAULT.toLocaleString('en-US')})`,
          ),
        providerId: z.string().max(80).optional().describe('Optional provider ID from ai_provider_list; defaults to the active default provider'),
        model: z.string().max(160).optional().describe('Optional judge model override; defaults to the provider default model'),
        taskId: z.string().max(120).optional().describe('Optional task id used to find deterministic outcome evidence for the same output'),
        runId: z.string().max(80).optional().describe('Optional run id used to find deterministic outcome evidence for the same output'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        if (!args.rubric.trim()) {
          return failCode('EVAL_JUDGE_RUBRIC_EMPTY', 'The rubric is empty. Give the grading criteria, then retry.')
        }
        if (args.rubric.length > JUDGE_RUBRIC_MAX_CHARS) {
          return failCode(
            'EVAL_JUDGE_RUBRIC_TOO_LONG',
            `The rubric is ${args.rubric.length} characters; the limit is ${JUDGE_RUBRIC_MAX_CHARS} characters. Shorten the rubric and retry.`,
            `Send at most ${JUDGE_RUBRIC_MAX_CHARS} characters for rubric.`,
          )
        }
        if (!args.draft.trim()) {
          return failCode('EVAL_JUDGE_DRAFT_EMPTY', 'The draft is empty. Give the draft output to grade, then retry.')
        }
        if (args.draft.length > JUDGE_DRAFT_MAX_CHARS) {
          return failCode(
            'EVAL_JUDGE_DRAFT_TOO_LONG',
            `The draft is ${args.draft.length} characters; the limit is ${JUDGE_DRAFT_MAX_CHARS} characters. Shorten the draft and retry.`,
            `Send at most ${JUDGE_DRAFT_MAX_CHARS} characters for draft.`,
          )
        }

        const prompt = buildJudgePrompt({
          rubric: args.rubric,
          draft: args.draft,
          tokenBudget: args.tokenBudget,
        })
        if (prompt.estimatedPromptTokens + JUDGE_MIN_OUTPUT_TOKENS > args.tokenBudget) {
          return failCode(
            'EVAL_JUDGE_BUDGET_EXCEEDED',
            `The judge prompt needs about ${prompt.estimatedPromptTokens} tokens plus at least ${JUDGE_MIN_OUTPUT_TOKENS} output tokens, but tokenBudget is ${args.tokenBudget}. Shorten the rubric or draft, or raise tokenBudget up to ${JUDGE_TOKEN_BUDGET_MAX}.`,
            'Reduce the rubric or draft, or raise tokenBudget (256-8192). No provider tokens were spent.',
          )
        }

        const providerState = await inference.list()
        if (!providerState.anyConfigured) {
          return failCode(
            'EVAL_JUDGE_NO_PROVIDER',
            'eval_judge is off because no inference provider is configured with a usable API key. No score was produced. Configure a provider first: open ai_provider_list, save its key in Settings > Secrets (or with secret_set) or set the provider environment variable (GEMINI_API_KEY for the built-in Gemini provider, for example OPENAI_API_KEY for OpenAI), then retry eval_judge.',
            'Use ai_provider_list to see providers and credentialSource; add or edit a provider in the operator console or REST API, then save the API key in Settings > Secrets or the server environment. eval_judge does not accept an API key argument.',
          )
        }

        let completion: Awaited<ReturnType<typeof completeWithConfiguredProvider>>
        try {
          completion = await completeWithConfiguredProvider({
            inference,
            config,
            prompt: prompt.user,
            system: prompt.system,
            providerId: args.providerId,
            model: args.model,
            maxOutputTokens: prompt.maxOutputTokens,
            jsonMode: true,
          })
        } catch (error) {
          const message = describeError(error)
          if (/no .*api[_ ]?key|no gemini_api_key|not found|disabled/i.test(message)) {
            return failCode(
              'EVAL_JUDGE_NO_PROVIDER',
              `eval_judge is off because the configured provider is not usable: ${message} No score was produced. Configure the provider key in Settings > Secrets (or the server secret store) or pick a configured provider from ai_provider_list, then retry.`,
              'Check ai_provider_list for configured providers and credentialSource; save the API key in Settings > Secrets or the provider environment variable, then retry.',
            )
          }
          return failCode(
            'EVAL_JUDGE_PROVIDER_ERROR',
            `The judge provider call failed: ${message} No score was recorded.`,
            'Check the provider endpoint, model and key with ai_provider_test, then retry once; do not loop.',
          )
        }

        const parsed = parseJudgeResponse(completion.text)
        if (!parsed.ok) {
          return failCode(
            'EVAL_JUDGE_RESPONSE_INVALID',
            `The judge model did not return a valid rubric verdict: ${parsed.reason}. No score was recorded.`,
            'Retry once with a model that follows JSON instructions, or lower the token budget pressure; never use an invented score.',
          )
        }

        const draftHash = sha256Text(args.draft)
        const safeRubric = redactText(args.rubric)
        const safeReasons = parsed.verdict.reasons.map((item) => redactText(item))
        const safeEvidence = parsed.verdict.evidence.map((item) => redactText(item))
        const judgeModel = redactText(completion.model)
        const providerName = redactText(completion.providerName)
        const at = new Date().toISOString()
        const deterministicEvidence = findDeterministicEvidence((await outcomes.all()).records, {
          draftHash,
          ...(args.taskId ? { taskId: args.taskId } : {}),
          ...(args.runId ? { runId: args.runId } : {}),
        })
        const usage = {
          promptTokens: completion.promptTokens ?? null,
          completionTokens: completion.completionTokens ?? null,
          totalTokens: completion.usageTokens,
        }
        const receipt = {
          source: EVAL_JUDGE_SOURCE,
          advisory: true,
          judgeModel,
          model: judgeModel,
          providerId: completion.providerId,
          providerName,
          promptHash: prompt.promptHash,
          promptHashAlgorithm: 'sha256',
          rubric: safeRubric,
          rubricChars: args.rubric.length,
          rubricHash: sha256Text(args.rubric),
          draftHash,
          draftChars: args.draft.length,
          score: parsed.verdict.score,
          scoreScale: JUDGE_SCORE_SCALE,
          reasons: safeReasons,
          evidence: safeEvidence,
          usage,
          tokenBudget: args.tokenBudget,
          estimatedPromptTokens: prompt.estimatedPromptTokens,
          maxOutputTokens: prompt.maxOutputTokens,
          withinTokenBudget: completion.usageTokens <= args.tokenBudget,
          durationMs: completion.durationMs,
          at,
        }
        const stored = await outcomes.record({
          source: EVAL_JUDGE_SOURCE,
          kind: EVAL_JUDGE_KIND,
          outcome: 'unknown',
          ...(args.taskId ? { taskId: args.taskId } : {}),
          evidence: {
            evalType: 'model_graded',
            advisory: true,
            deterministicWins: true,
            judgeModel,
            model: judgeModel,
            providerId: completion.providerId,
            providerName,
            promptHash: prompt.promptHash,
            promptHashAlgorithm: 'sha256',
            rubric: safeRubric,
            rubricChars: receipt.rubricChars,
            rubricHash: receipt.rubricHash,
            draftHash,
            draftChars: receipt.draftChars,
            score: receipt.score,
            scoreScale: JUDGE_SCORE_SCALE,
            reasons: safeReasons,
            quotedEvidence: safeEvidence,
            evidence: safeEvidence,
            usage,
            tokenBudget: args.tokenBudget,
            estimatedPromptTokens: prompt.estimatedPromptTokens,
            maxOutputTokens: prompt.maxOutputTokens,
            withinTokenBudget: receipt.withinTokenBudget,
            durationMs: completion.durationMs,
            deterministicEvidence,
            note: 'Advisory model-graded score; deterministic checks win. Not a deterministic eval.',
          },
        })

        return okJson({
          ok: true,
          source: EVAL_JUDGE_SOURCE,
          advisory: true,
          deterministicWins: true,
          statement: deterministicEvidence.statement,
          outcomeId: stored.record.id,
          stored: stored.ok,
          ...(stored.error ? { outcomeError: stored.error } : {}),
          receipt,
          judgeModel,
          model: judgeModel,
          providerId: completion.providerId,
          providerName,
          promptHash: prompt.promptHash,
          promptHashAlgorithm: 'sha256',
          rubric: safeRubric,
          rubricChars: receipt.rubricChars,
          rubricHash: receipt.rubricHash,
          draftHash,
          draftChars: receipt.draftChars,
          score: receipt.score,
          scoreScale: JUDGE_SCORE_SCALE,
          reasons: safeReasons,
          evidence: safeEvidence,
          usage,
          tokenBudget: args.tokenBudget,
          estimatedPromptTokens: prompt.estimatedPromptTokens,
          maxOutputTokens: prompt.maxOutputTokens,
          withinTokenBudget: receipt.withinTokenBudget,
          durationMs: completion.durationMs,
          deterministicEvidence,
          file: outcomes.filePath,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

export type { GoldenScope }
