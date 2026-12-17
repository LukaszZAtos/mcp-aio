import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { AgentAutopilotService, AutopilotToolInvoker } from '../store/agent-autopilot.js'
import {
  BatchStepFallbackSchema,
  BatchStepRetrySchema,
  BatchWhenConditionSchema,
} from './gateway.js'
import type { RegisteredToolCatalogEntry } from './sources.js'

const PipelineStepSchema = z.object({
  id: z.string().min(1).max(48).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  tool: z.string().min(1).max(120).describe('Target MCP tool name'),
  args: z
    .record(z.string(), z.unknown())
    .optional()
    .default({})
    .describe('Tool arguments; supports "$steps.<stepId>.<dotPath>" and "{{$steps.<stepId>.<dotPath>}}"'),
  dependsOn: z
    .array(z.string().min(1).max(48).regex(/^[a-zA-Z0-9_-]+$/))
    .max(8)
    .optional()
    .describe('Optional explicit prior step IDs forming a topological DAG with parallel fan-out/fan-in waves and cycle detection'),
  when: BatchWhenConditionSchema.optional().describe('Optional conditional guard against prior $steps output'),
  pick: z
    .array(z.string().min(1).max(80))
    .max(20)
    .optional()
    .describe('Optional dot-path projection of step output fields to reduce returned tokens'),
  retry: BatchStepRetrySchema.optional().describe('Optional bounded retry policy for transient non-policy errors (1..3 attempts)'),
  onError: z
    .enum(['fail', 'skip', 'fallback'])
    .optional()
    .default('fail')
    .describe('Error recovery policy: fail, skip, or fallback'),
  fallback: BatchStepFallbackSchema.optional().describe('Fallback tool invoked when primary step fails and onError="fallback"'),
  timeoutMs: z
    .number()
    .int()
    .min(100)
    .max(30_000)
    .optional()
    .describe('Optional per-step timeout guard in milliseconds (100..30000)'),
  assert: BatchWhenConditionSchema.optional().describe(
    'Optional declarative post-step assertion evaluated against $output.<path>, $steps.<id>.<path>, or $scratchpad.<key>',
  ),
  saveAs: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._:/-]+$/)
    .optional()
    .describe('Optional session scratchpad key to save full redacted step output at 0 LLM tokens for Code Mode reuse'),
})

const RecipeParameterSchema = z.object({
  name: z.string().min(1).max(48).regex(/^[a-zA-Z0-9_-]+$/),
  description: z.string().min(1).max(200),
  required: z.boolean().optional().default(false),
  defaultValue: z.string().max(300).optional(),
})

export function registerAutopilotTools(
  server: McpServer,
  deps: {
    autopilot: AgentAutopilotService
    getToolCatalog: () => RegisteredToolCatalogEntry[]
    invokeGuardedTool: AutopilotToolInvoker
  },
  context: AgentContext,
): void {
  server.registerTool(
    'mcp_autopilot_brief',
    {
      title: 'Synthesize a 1-call token-budgeted mission brief for any AI agent task',
      description:
        'Replaces 6-8 cold-start orientation calls with a single <600-token mission packet. Combines BM25F + bilingual EN/PL semantic tool recommendations, matching SKILL.md directives, professional workflows, grounded facts from Memory/KnowledgeVault/Blackboard, active Goals, Orchestrator write-path lease checks, Approval Gate pre-flight warnings, and ready-to-run batch/Code Mode templates. [WHEN]: Call once at the start of a new task or subtask. [PARAMS]: Pass task (natural language objective) and optional candidatePaths / maxContextTokens. [RECOVERY]: If a candidate path reports a lease conflict, request handoff via orchestrator_handoff.',
      inputSchema: z.object({
        task: z.string().min(3).max(2_000).describe('Clear description of the agent task or engineering objective'),
        candidatePaths: z
          .array(z.string().min(1).max(260))
          .max(10)
          .optional()
          .describe('Optional workspace relative file paths the agent plans to modify'),
        maxTools: z.number().int().min(2).max(12).optional().default(6),
        maxContextTokens: z.number().int().min(250).max(2_400).optional().default(600),
        onlyReadOnly: z.boolean().optional().default(false),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const brief = await deps.autopilot.buildMissionBrief(
          {
            task: args.task,
            agentId: context.agent,
            sessionId: context.sessionId,
            candidatePaths: args.candidatePaths,
            maxTools: args.maxTools,
            maxContextTokens: args.maxContextTokens,
            onlyReadOnly: args.onlyReadOnly,
          },
          deps.getToolCatalog(),
        )
        return okJson(brief)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_autopilot_pipeline_run',
    {
      title: 'Execute a declarative multi-tool DAG pipeline with conditional when, pick projection, dryRun pre-flight, and SHA-256 rollback',
      description:
        'Runs 1..12 MCP tools in a single turn with parallel read-only wave execution, "$steps.<id>.<dotPath>" piping, conditional "when" guards, "pick" output projection, optional "dryRun" pre-flight validation (policy/lease/wave check with zero side effects), and optional atomicWorkspacePaths SHA-256 snapshot protection that rolls back mutated files on failure. [WHEN]: Use to preview or chain read -> mutate -> verify flows without multi-turn overhead. [PARAMS]: Provide steps[], optional dryRun=true for pre-flight, and atomicWorkspacePaths[] for transactional rollback. [RECOVERY]: Inspect steps[].errorText, preflight warnings, and transaction.status ("rolled_back").',
      inputSchema: z.object({
        label: z.string().min(1).max(120).optional().default('autopilot-pipeline'),
        steps: z.array(PipelineStepSchema).min(1).max(12),
        parallelReadOnly: z.boolean().optional().default(true),
        stopOnError: z.boolean().optional().default(true),
        dryRun: z
          .boolean()
          .optional()
          .default(false)
          .describe('Preview wave plan, Policy Gate actions, and Orchestrator write leases without executing side effects'),
        atomicWorkspacePaths: z
          .array(z.string().min(1).max(260))
          .max(20)
          .optional()
          .describe('Workspace relative paths to snapshot before execution and auto-rollback if any step fails'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const report = await deps.autopilot.runTransactionalPipeline(
          {
            label: args.label,
            steps: args.steps,
            parallelReadOnly: args.parallelReadOnly,
            stopOnError: args.stopOnError,
            dryRun: args.dryRun,
            atomicWorkspacePaths: args.atomicWorkspacePaths,
            agentId: context.agent,
            sessionId: context.sessionId,
          },
          deps.getToolCatalog(),
          deps.invokeGuardedTool,
        )
        if (!report.ok && !args.dryRun && args.stopOnError !== false) {
          return {
            isError: true,
            content: [{ type: 'text' as const, text: JSON.stringify(report, null, 2) }],
            structuredContent: report as unknown as Record<string, unknown>,
          }
        }
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_autopilot_verify_and_seal',
    {
      title: 'Verify changed files, leases, security hygiene, and Goal criteria, then seal findings with SHA-256',
      description:
        '1-call post-task closer for AI agents. Verifies that changedPaths exist on disk and respect Orchestrator write leases, runs static security hygiene checks, evaluates linked Goal criteria, and—only when verification passes—persists the summary to Working Memory and/or the immutable SHA-256 Knowledge Vault. [WHEN]: Call before finishing a task to produce an auditable verification receipt. [PARAMS]: Provide summary, optional changedPaths[], goalId, memoryKey, and vaultSlug. [RECOVERY]: If verdict is VERIFICATION_FAILED, fix missing files or high-severity security findings before sealing.',
      inputSchema: z.object({
        summary: z.string().min(5).max(4_000).describe('Concise, factual summary of completed work and evidence'),
        changedPaths: z.array(z.string().min(1).max(260)).max(25).optional(),
        goalId: z.string().min(1).max(80).optional(),
        memoryKey: z.string().min(1).max(160).optional(),
        vaultSlug: z.string().min(2).max(120).regex(/^[a-z0-9-]+$/).optional(),
        vaultTitle: z.string().min(3).max(180).optional(),
        vaultCategory: z.enum(['architecture', 'security', 'runbook', 'contract', 'optimization']).optional(),
        tags: z.array(z.string().min(1).max(48)).max(12).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const report = await deps.autopilot.verifyAndSealWork({
          ...args,
          agentId: context.agent,
          sessionId: context.sessionId,
        })
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_all_in_one_readiness',
    {
      title: 'Run empirical All-in-One MCP Readiness & Multi-Word Discovery Recall@5 Benchmark',
      description:
        'Evaluates live MCP-AIO ergonomics for AI agents across 6 measurable pillars: (1) 12-query bilingual EN/PL Multi-Word Discovery Recall@5 & MRR benchmark (BM25F+Intent vs legacy substring), (2) Progressive Gateway token savings & Cursor <=40 compliance, (3) MCP 2026 annotations & structuredContent coverage, (4) Code Mode parallel fan-out & 0-token scratchpad telemetry, (5) 1-call Autopilot & transactional rollback readiness, and (6) Operational docstring clarity. Optionally auto-heals top unhealed tool docstrings.',
      inputSchema: z.object({
        autoHealTopTools: z
          .number()
          .int()
          .min(0)
          .max(15)
          .optional()
          .default(0)
          .describe('When >0, automatically enrich up to N unhealed tool docstrings with [WHEN]/[PARAMS]/[RECOVERY] clauses'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const report = await deps.autopilot.evaluateAllInOneReadiness(deps.getToolCatalog(), {
          autoHealTopTools: args.autoHealTopTools,
        })
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_autopilot_recipe_save',
    {
      title: 'Save or update a reusable parameterized Autopilot DAG recipe',
      description:
        'Persists a reusable multi-tool DAG pipeline recipe with {{inputs.<param>}} placeholders, conditional when guards, pick output projection, and retry/fallback recovery into .agent-env/autopilot-recipes.json so future agent turns can execute complex workflows in 1 call. [WHEN]: Use when a validated DAG pipeline will be reused across sessions. [PARAMS]: Provide slug, title, description, steps[], and optional parameters[]. [RECOVERY]: Built-in recipes are read-only; pick a distinct custom slug.',
      inputSchema: z.object({
        slug: z.string().min(2).max(80).regex(/^[a-z0-9][a-z0-9-]{1,79}$/),
        title: z.string().min(3).max(120),
        description: z.string().min(5).max(400),
        category: z.enum(['recon', 'security', 'verification', 'memory', 'custom']).optional().default('custom'),
        parallelReadOnly: z.boolean().optional().default(true),
        stopOnError: z.boolean().optional().default(true),
        parameters: z.array(RecipeParameterSchema).max(12).optional().default([]),
        steps: z.array(PipelineStepSchema).min(1).max(12),
        atomicWorkspacePaths: z.array(z.string().min(1).max(260)).max(20).optional(),
        tags: z.array(z.string().min(1).max(32)).max(10).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const saved = await deps.autopilot.saveRecipe(args)
        return okJson({ ok: true, recipe: saved })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_autopilot_recipe_run',
    {
      title: 'Execute or dry-run a built-in or custom parameterized Autopilot DAG recipe',
      description:
        'Hydrates {{inputs.<param>}} placeholders on a saved Autopilot DAG recipe and executes it (or runs dryRun=true pre-flight) through the full Policy Gate, Orchestrator lease check, retry/fallback recovery, and optional SHA-256 rollback engine. [WHEN]: Use to invoke repeatable multi-tool playbooks in 1 turn. [PARAMS]: Provide slug, optional inputs object, and optional dryRun=true. [RECOVERY]: Read agentenv://autopilot/recipes resource to inspect available recipe slugs and required parameters.',
      inputSchema: z.object({
        slug: z.string().min(2).max(80),
        inputs: z.record(z.string(), z.unknown()).optional().default({}),
        dryRun: z.boolean().optional().default(false),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const outcome = await deps.autopilot.runRecipe(
          args.slug,
          args.inputs ?? {},
          {
            dryRun: args.dryRun,
            agentId: context.agent,
            sessionId: context.sessionId,
          },
          deps.getToolCatalog(),
          deps.invokeGuardedTool,
        )
        if (!outcome.report.ok && !args.dryRun) {
          return {
            isError: true,
            content: [{ type: 'text' as const, text: JSON.stringify(outcome, null, 2) }],
            structuredContent: outcome as unknown as Record<string, unknown>,
          }
        }
        return okJson(outcome)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
