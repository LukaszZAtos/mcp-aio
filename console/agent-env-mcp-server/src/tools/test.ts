import { promises as fs } from 'node:fs'
import { relative } from 'node:path'

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { GitService } from '../git/service.js'
import { detectDiagnosticTools } from '../lib/code-diagnostics.js'
import { summarizeCoverageReport } from '../lib/coverage-report.js'
import { resolveWorkspaceTarget } from '../lib/workspace-roots.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { mcpAppsAttachedMeta } from '../mcp-apps/spec.js'
import { MESSAGES } from '../lib/messages.js'
import { cursorField, detailField, limitField, offsetField, pageMeta, paginateItems, readPageWindow, resolveDetail } from '../lib/tool-results.js'
import type { OutcomeStatus } from '../store/outcomes.js'
import { OutcomeStore } from '../store/outcomes.js'
import {
  buildFailureFilter,
  detectTestRunner,
  MAX_TEST_TIMEOUT_MS,
  MIN_TEST_TIMEOUT_MS,
  readLastRun,
  runTests,
  saveLastRun,
  type TestRunOutcome,
} from '../test/runner.js'

export interface TestToolOptions {
  /** R159 / multi-workspace: extra client roots from `roots/list`. */
  clientRoots?: () => string[]
}

async function requireDirectory(
  config: Config,
  relativePath: string,
  clientRoots?: () => string[],
): Promise<{ root: string; resolved: string }> {
  const { root, target: resolved } = await resolveWorkspaceTarget(config, 'workspace', relativePath, clientRoots)
  let stat
  try {
    stat = await fs.stat(resolved)
  } catch {
    throw new Error(`Directory "${relativePath}" does not exist inside the workspace.`)
  }
  if (!stat.isDirectory()) {
    throw new Error(`"${relativePath}" is a file, not a directory. Name the project folder that holds the test runner.`)
  }
  return { root, resolved }
}

/** R369: a structured passing run repeats its counts in explanation and raw
 * output, and displayCommand repeats command. Keep those fields on failures,
 * timeouts and unstructured script runs where they carry the verdict. */
function compactTestOutcome(run: TestRunOutcome): Record<string, unknown> {
  const trimmed = run.summary !== null && run.ok
  const { displayCommand, explanation, output, outputChars, truncated, ...rest } = run
  return {
    ...rest,
    ...(trimmed ? {} : { displayCommand, explanation, output, outputChars, truncated }),
  }
}

function outcomeStatus(run: TestRunOutcome): OutcomeStatus {
  if (run.timedOut) return 'failed'
  if (run.exitCode === null) return 'unknown'
  return run.ok ? 'success' : 'failed'
}

/**
 * The ledger is bookkeeping next to the run, not part of it. A write that fails
 * is reported in the result and changes nothing about the verdict the tests
 * produced.
 */
async function appendRunOutcome(
  store: OutcomeStore,
  kind: 'test_run' | 'test_rerun_failed',
  run: TestRunOutcome,
  project: string,
  extra: { previousRunId?: string; rerunOf?: string[] } = {},
): Promise<{ outcomeRecorded: boolean; outcomeId?: string; outcomeRecordError?: string }> {
  try {
    const result = await store.record({
      source: 'test',
      kind,
      outcome: outcomeStatus(run),
      ...(extra.previousRunId ? { previousRunId: extra.previousRunId } : {}),
      evidence: {
        runId: run.runId,
        runner: run.runner,
        project,
        cwd: run.cwd,
        command: run.displayCommand,
        exitCode: run.exitCode,
        timedOut: run.timedOut,
        durationMs: run.durationMs,
        structured: run.summary !== null,
        summary: run.summary,
        failures: run.failures.map((failure) => ({
          test: failure.test,
          ...(failure.file ? { file: failure.file } : {}),
          ...(failure.line ? { line: failure.line } : {}),
          message: failure.message,
        })),
        ...(extra.rerunOf ? { rerunOf: extra.rerunOf } : {}),
        explanation: run.explanation,
      },
    })
    return result.ok
      ? { outcomeRecorded: true, outcomeId: result.record.id }
      : { outcomeRecorded: false, outcomeId: result.record.id, ...(result.error ? { outcomeRecordError: result.error } : {}) }
  } catch (error) {
    return { outcomeRecorded: false, outcomeRecordError: describeError(error) }
  }
}

export function registerTestTools(
  server: McpServer,
  config: Config,
  outcomes: OutcomeStore,
  git?: GitService,
  options?: TestToolOptions,
): void {
  const runsDir = config.testRunsDir

  server.registerTool(
    'test_detect',
    {
      title: 'Detect the test runner of a project',
      description:
        'Report which test runner owns a workspace directory and the evidence for that answer: vitest, jest or node --test from package.json (scripts, dependencies, config files, lockfile), the project\'s own test script when no known runner matches, pytest from pyproject/pytest.ini/tests, go from go.mod, cargo from Cargo.toml. Returns the command that would run, plus every runner considered and why it was refused. Writes nothing.',
      inputSchema: z.object({
        cwd: z
          .string()
          .max(400)
          .default('.')
          .describe('Project directory to inspect, relative to the workspace root'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { resolved: cwd } = await requireDirectory(config, args.cwd, options?.clientRoots)
        const [detection, diagnosticsTools] = await Promise.all([
          detectTestRunner(cwd),
          detectDiagnosticTools(cwd),
        ])
        return okJson({
          ok: detection.runner !== null,
          cwd,
          runner: detection.runner,
          projectFile: detection.projectFile ?? null,
          packageManager: detection.packageManager ?? null,
          command: detection.command,
          displayCommand: detection.displayCommand,
          evidence: detection.evidence,
          rejected: detection.rejected,
          reason: detection.reason ?? null,
          diagnosticsTools,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'test_run',
    {
      title: 'Run a project test suite and return a structured report',
      description:
        'Detect the project runner and run it without a shell, with a timeout. Returns machine-readable counts (total, passed, failed, skipped), one entry per failure with file, line and message, the exit code, the duration and a capped output tail. `summary` is null when the project runs its own script that has no report format; then `structured` is false and the exit code is the verdict. `ok` is true only when the runner exited 0 and the report shows no failure. This executes the project code, so it is not read-only.',
      inputSchema: z.object({
        cwd: z.string().max(400).default('.').describe('Project directory relative to the workspace root'),
        runner: z
          .enum(['vitest', 'jest', 'node', 'pytest', 'go', 'cargo', 'script'])
          .optional()
          .describe('Force a runner instead of detecting one'),
        filter: z
          .string()
          .max(400)
          .optional()
          .describe('Runner-native name filter: a regex for vitest/jest/node/go, a -k expression for pytest, a substring for cargo'),
        timeoutMs: z
          .number()
          .int()
          .min(MIN_TEST_TIMEOUT_MS)
          .max(MAX_TEST_TIMEOUT_MS)
          .default(180_000)
          .describe('Kill the runner after this many milliseconds (SIGTERM, then SIGKILL after 3 s)'),
        maxOutputChars: z.number().int().min(500).max(200_000).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const { root, resolved: cwd } = await requireDirectory(config, args.cwd, options?.clientRoots)
        const outcome = await runTests({
          cwd,
          ...(args.runner ? { runner: args.runner } : {}),
          ...(args.filter ? { filter: args.filter } : {}),
          timeoutMs: args.timeoutMs,
          maxOutputChars: args.maxOutputChars ?? config.maxOutputChars,
        })
        const storedAt = await saveLastRun(runsDir, outcome)
        const ledger = await appendRunOutcome(outcomes, 'test_run', outcome, relative(root, cwd))
        return okJson({
          ...compactTestOutcome(outcome),
          storedAt,
          ...ledger,
          failureCount: outcome.failures.length,
          structured: outcome.summary !== null,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'test_failures',
    {
      title: 'Read the failures of the last test run',
      description:
        'Return the failures the last `test_run` recorded for this environment: test name, suite, file, line and message, with the counts and the run id. Read from disk, so it still answers after a restart. Fails when nothing has run yet.',
      inputSchema: z.object({
        runId: z.string().max(80).optional().describe('Require the stored run to have this id'),
        detail: detailField,
        cursor: cursorField,
        limit: limitField,
        offset: offsetField,
        coveragePath: z
          .string()
          .min(1)
          .max(400)
          .optional()
          .describe(
            'Optional lcov or Cobertura XML coverage report inside the workspace or sandbox. Adds a bounded coverage summary: total percentage, top uncovered files and uncovered changed lines against the workspace git diff. Unsupported formats fail explicitly; no percentage is guessed.',
          ),
      }),
      _meta: mcpAppsAttachedMeta('test_failures'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const pageArgs = readPageWindow(
          { cursor: args.cursor, offset: args.offset, limit: args.limit },
          { defaultLimit: 50, maxLimit: 500 },
        )
        if (pageArgs.error) return pageArgs.error
        const detail = resolveDetail(args.detail)
        const coverage = args.coveragePath
          ? await summarizeCoverageReport({ config, git, path: args.coveragePath })
          : null
        const stored = await readLastRun(runsDir)
        if (!stored) {
          const empty = { items: [], offset: 0, limit: pageArgs.window.limit, total: 0, returned: 0, nextCursor: null }
          return okJson({
            ok: true,
            runId: null,
            failures: [],
            failureCount: 0,
            count: 0,
            returned: 0,
            detail,
            ...pageMeta(empty),
            ...(coverage ? { coverage } : {}),
            next: MESSAGES.testFailuresEmptyNext,
          })
        }
        if (args.runId && args.runId !== stored.runId) {
          return fail(`The last recorded run is ${stored.runId}, not ${args.runId}. Call test_run again to record a new one.`)
        }
        const page = paginateItems(stored.failures, pageArgs.window)
        const failures =
          detail === 'full'
            ? page.items
            : page.items.map((failure) => ({
                id: failure.test,
                test: failure.test,
                status: 'failed',
              }))
        return okJson({
          runId: stored.runId,
          at: stored.at,
          ok: stored.ok,
          failureCount: stored.failures.length,
          count: page.returned,
          returned: page.returned,
          detail,
          ...pageMeta(page),
          ...(detail === 'full'
            ? {
                cwd: stored.cwd,
                runner: stored.runner,
                timedOut: stored.timedOut,
                exitCode: stored.exitCode,
                summary: stored.summary,
                outputTail: stored.outputTail,
              }
            : {}),
          ...(coverage ? { coverage } : {}),
          failures,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'test_rerun_failed',
    {
      title: 'Re-run only the tests that failed last time',
      description:
        'Read the last recorded run, build a runner-native filter from the failed test names and run only those. Returns the same structured report as `test_run`. Refuses with a stated reason when the runner cannot express the filter (a project test script, more than one cargo failure, or a filter above 400 characters) or when the last run had no failures.',
      inputSchema: z.object({
        runId: z.string().max(80).optional().describe('Require the stored run to have this id'),
        cwd: z.string().max(400).optional().describe('Override the directory recorded in the last run'),
        timeoutMs: z
          .number()
          .int()
          .min(MIN_TEST_TIMEOUT_MS)
          .max(MAX_TEST_TIMEOUT_MS)
          .default(180_000),
        maxOutputChars: z.number().int().min(500).max(200_000).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const stored = await readLastRun(runsDir)
        if (!stored) {
          // Nothing has failed yet, so there is nothing to re-run. That is an
          // empty state: answer like the other list tools and name the next call.
          return okJson({
            ok: true,
            skipped: true,
            runId: null,
            previousRunId: null,
            rerunOf: [],
            failures: [],
            failureCount: 0,
            filterApplied: false,
            next: MESSAGES.testRerunEmptyNext,
          })
        }
        if (args.runId && args.runId !== stored.runId) {
          return fail(`The last recorded run is ${stored.runId}, not ${args.runId}.`)
        }
        if (stored.ok) {
          return okJson({
            ok: true,
            skipped: true,
            reason: 'the last recorded run passed, so there is nothing to re-run',
            runId: stored.runId,
            previousRunId: stored.runId,
          })
        }
        const plan = buildFailureFilter(stored.runner, stored.failures.map((f) => f.test))
        if (!plan.applied || !plan.filter) {
          return fail(`Cannot re-run only the failures: ${plan.reason ?? 'no filter could be built'}.`)
        }
        const { root, resolved: cwd } = await requireDirectory(
          config,
          args.cwd ?? relative(config.workspaceDir, stored.cwd),
          options?.clientRoots,
        )
        const outcome = await runTests({
          cwd,
          runner: stored.runner,
          filter: plan.filter,
          timeoutMs: args.timeoutMs,
          maxOutputChars: args.maxOutputChars ?? config.maxOutputChars,
        })
        const storedAt = await saveLastRun(runsDir, outcome)
        const ledger = await appendRunOutcome(outcomes, 'test_rerun_failed', outcome, relative(root, cwd), {
          previousRunId: stored.runId,
          rerunOf: plan.names,
        })
        return okJson({
          ...compactTestOutcome(outcome),
          ...ledger,
          previousRunId: stored.runId,
          rerunOf: plan.names,
          filterApplied: true,
          storedAt,
          failureCount: outcome.failures.length,
          structured: outcome.summary !== null,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
