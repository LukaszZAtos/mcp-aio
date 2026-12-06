import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { ArtifactSpillStore } from '../store/artifacts.js'
import type { McpBridgeService } from '../store/bridge.js'
import type { GoalStore } from '../store/goals.js'
import type { McpValueBoosterStore } from '../store/mcp-value-booster.js'
import type { MemoryStore } from '../store/memory.js'
import type { OptimizationJournalStore, SkillOptimizationCategory } from '../store/optimization-journal.js'
import type { OrchestratorStore } from '../store/orchestrator.js'
import type { AgentPatternAnalyzerStore } from '../store/pattern-analyzer.js'
import type { GlobalResourceGovernor } from '../store/resource-governor.js'
import type { RoiTelemetryAndCacheStore } from '../store/roi-engine.js'
import type { RunStore } from '../store/runs.js'
import type { SkillPruningEngine } from '../store/skill-pruning.js'
import type { SkillStore } from '../store/skills.js'
import type { TeamSkillMatrixStore } from '../store/team-skill-matrix.js'
import type { TraceStore } from '../store/traces.js'
import type { WorkflowStore } from '../store/workflows.js'

export function registerOptimizationJournalTools(
  server: McpServer,
  deps: {
    config: Config
    journal: OptimizationJournalStore
    traces: TraceStore
    skills: SkillStore
    memory: MemoryStore
    runs: RunStore
    skillPruning: SkillPruningEngine
    resourceGovernor: GlobalResourceGovernor
    patternAnalyzer: AgentPatternAnalyzerStore
    workflows: WorkflowStore
    roiEngine: RoiTelemetryAndCacheStore
    artifacts: ArtifactSpillStore
    goals: GoalStore
    teamSkillMatrix: TeamSkillMatrixStore
    mcpValueBooster: McpValueBoosterStore
    orchestrator: OrchestratorStore
    bridge: McpBridgeService
    invokeLocalTool: (toolName: string, toolArgs: Record<string, unknown>) => Promise<{ isError: boolean; output: string }>
  },
  context: { sessionId: string; agent: string },
): void {
  server.registerTool(
    'optimization_journal_list',
    {
      title: 'List recorded skill optimizations with before-after impact metrics',
      description: 'Return all AI-suggested skill refactorings and their measured impact on token cost, execution latency, and success rate.',
      inputSchema: z.object({
        skillSlug: z.string().max(100).optional().describe('Optional filter by skill slug'),
        limit: z.number().int().min(1).max(100).optional().default(30),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const records = await deps.journal.list({ skillSlug: args.skillSlug, limit: args.limit })
        return okJson({ optimizations: records })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'optimization_journal_record',
    {
      title: 'Record a skill optimization refactoring with metrics impact',
      description: 'Log an AI-suggested skill optimization comparing latency, cost tokens, and success rate before and after refactoring.',
      inputSchema: z.object({
        skillSlug: z.string().min(1).max(100),
        skillVersionBefore: z.string().max(40).optional().default('v1.0'),
        skillVersionAfter: z.string().max(40).optional().default('v1.1'),
        category: z.enum([
          'verb_reduction',
          'step_reorder',
          'tool_group_prune',
          'memory_preinject',
          'cache_pattern',
        ] as const),
        title: z.string().min(2).max(160),
        description: z.string().min(4).max(2000),
        latencyBeforeMs: z.number().int().min(1).max(300_000),
        latencyAfterMs: z.number().int().min(1).max(300_000),
        costBeforeTokens: z.number().int().min(1).max(1_000_000),
        costAfterTokens: z.number().int().min(1).max(1_000_000),
        successRateBeforePct: z.number().min(0).max(100),
        successRateAfterPct: z.number().min(0).max(100),
        diffMarkdown: z.string().min(1).max(15_000),
        evidenceTraceIds: z.array(z.string().min(1).max(80)).max(20).optional().default([]),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const latencyDeltaPct = Math.round(
          ((args.latencyAfterMs - args.latencyBeforeMs) / args.latencyBeforeMs) * 1000,
        ) / 10
        const costDeltaPct = Math.round(
          ((args.costAfterTokens - args.costBeforeTokens) / args.costBeforeTokens) * 1000,
        ) / 10
        const successRateDeltaPct = Math.round(
          ((args.successRateAfterPct - args.successRateBeforePct) / Math.max(1, args.successRateBeforePct)) * 1000,
        ) / 10

        const record = await deps.journal.record({
          skillSlug: args.skillSlug,
          skillVersionBefore: args.skillVersionBefore,
          skillVersionAfter: args.skillVersionAfter,
          category: args.category as SkillOptimizationCategory,
          title: args.title,
          description: args.description,
          beforeAfterComparison: {
            latencyBeforeMs: args.latencyBeforeMs,
            latencyAfterMs: args.latencyAfterMs,
            latencyDeltaPct,
            costBeforeTokens: args.costBeforeTokens,
            costAfterTokens: args.costAfterTokens,
            costDeltaPct,
            successRateBeforePct: args.successRateBeforePct,
            successRateAfterPct: args.successRateAfterPct,
            successRateDeltaPct,
          },
          diffMarkdown: args.diffMarkdown,
          evidenceTraceIds: args.evidenceTraceIds,
          author: context.agent,
        })
        return okJson({ optimization: record })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_insight_engine_analyze',
    {
      title: 'Run Agent Insight Engine background analysis on execution traces',
      description: 'Analyze Dojo and MCP execution traces to identify prompt verbosity patterns, redundant tool calls, and step reordering opportunities that lower token consumption without harming success rates.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (_args) => {
      try {
        const findings = await deps.journal.analyzeTracesAndGenerateInsights(deps.traces)
        return okJson({
          analyzedAt: new Date().toISOString(),
          totalFindings: findings.length,
          findings,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_prune_analyze',
    {
      title: 'Analyze skills for duplicate tool logic across agent namespaces',
      description: 'Detect duplicate tool logic and procedural overlap across different agent namespaces and suggest consolidating them into shared MCP library skills.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const report = await deps.skillPruning.analyze(deps.skills)
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_prune_consolidate',
    {
      title: 'Consolidate duplicate tool logic into a shared MCP library skill',
      description: 'Create a shared, optimized MCP library skill and optionally prune redundant tool steps from member skills.',
      inputSchema: z.object({
        clusterId: z.string().max(80).optional(),
        targetName: z.string().min(2).max(120),
        targetDescription: z.string().min(4).max(500),
        targetInstructions: z.string().min(10).max(60_000),
        memberSlugs: z.array(z.string().min(1).max(120)).min(1).max(20),
        pruneMemberInstructions: z.boolean().optional().default(true),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const outcome = await deps.skillPruning.consolidate(deps.skills, deps.journal, {
          ...args,
          author: context.agent,
        })
        return okJson(outcome)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'resource_governor_status',
    {
      title: 'Inspect Global Resource Governor and System Load Balancer telemetry',
      description: 'Return real-time Dojo concurrency limit, priority-tier allocation (critical/high/normal/low), pressure level, CPU/memory utilization, and historical success rate metrics.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const status = await deps.resourceGovernor.evaluate(deps.runs, deps.traces)
        return okJson(status)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'pattern_analyzer_scan',
    {
      title: 'Scan historical Dojo execution logs for inefficient tool-calling sequences',
      description: 'Detect recurring multi-step tool sequences in Dojo execution traces and propose optimized macro-tools that eliminate intermediate LLM round-trips.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const report = await deps.patternAnalyzer.analyze(deps.traces, deps.runs)
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'pattern_analyzer_promote_macro',
    {
      title: 'Promote a detected tool-calling pattern into an active MCP Macro-Tool',
      description: 'Register a consolidated macro-tool from a recurring tool sequence to reduce latency and log before/after metrics in the Optimization Journal.',
      inputSchema: z.object({
        patternId: z.string().max(80).optional(),
        macroName: z.string().min(3).max(80),
        title: z.string().min(2).max(160),
        description: z.string().min(4).max(800),
        sequence: z.array(z.string().min(1).max(80)).min(2).max(10),
        steps: z
          .array(
            z.object({
              stepIndex: z.number().int().min(1).max(10),
              toolName: z.string().min(1).max(80),
              argsTemplate: z.record(z.string(), z.unknown()).default({}),
              description: z.string().max(300).default(''),
            }),
          )
          .min(2)
          .max(10),
        latencyBeforeMs: z.number().int().min(50).max(120_000).optional(),
        latencyAfterMs: z.number().int().min(10).max(120_000).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const macro = await deps.patternAnalyzer.promoteMacroTool(
          {
            ...args,
            author: context.agent,
          },
          {
            workflows: deps.workflows,
            optimizationJournal: deps.journal,
          },
        )
        return okJson({ macro })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'macro_tool_execute',
    {
      title: 'Execute a registered MCP Macro-Tool in a single low-latency batch',
      description: 'Run all underlying tool steps of a promoted Macro-Tool back-to-back without intermediate LLM round-trips.',
      inputSchema: z.object({
        macroIdOrName: z.string().min(1).max(100),
        args: z.record(z.string(), z.unknown()).optional().default({}),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const outcome = await deps.patternAnalyzer.executeMacroTool(
          args.macroIdOrName,
          args.args ?? {},
          deps.invokeLocalTool,
        )
        return okJson(outcome)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'roi_cache_lookup',
    {
      title: 'Look up a cached tool result in Cross-Agent Semantic Tool Cache',
      description: 'Check if another agent or earlier turn already executed this tool with identical SHA-256 arguments or matching semantic intent, saving 100% of execution latency and intermediate LLM tokens.',
      inputSchema: z.object({
        toolName: z.string().min(1).max(80),
        args: z.record(z.string(), z.unknown()).optional().default({}),
        intentQuery: z.string().max(300).optional(),
        allowSemanticMatch: z.boolean().optional().default(true),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await deps.roiEngine.lookupCache({
          toolName: args.toolName,
          args: args.args,
          intentQuery: args.intentQuery,
          consumerAgent: context.agent,
          allowSemanticMatch: args.allowSemanticMatch,
        })
        return okJson(result)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'roi_cache_store',
    {
      title: 'Store a high-value tool output in Cross-Agent Semantic Tool Cache',
      description: 'Persist an expensive tool result (grep, file analysis, RAG query, SQL query) with SHA-256 argument fingerprinting so sibling agents can reuse it with zero tokens.',
      inputSchema: z.object({
        toolName: z.string().min(1).max(80),
        args: z.record(z.string(), z.unknown()).optional().default({}),
        output: z.string().min(1).max(16_000),
        estimatedLatencyMs: z.number().int().min(10).max(120_000).optional(),
        ttlSeconds: z.number().int().min(30).max(86_400).optional(),
        tags: z.array(z.string().max(40)).max(8).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const entry = await deps.roiEngine.storeCacheEntry({
          toolName: args.toolName,
          args: args.args ?? {},
          output: args.output,
          producerAgent: context.agent,
          sessionId: context.sessionId,
          estimatedLatencyMs: args.estimatedLatencyMs,
          ttlSeconds: args.ttlSeconds,
          tags: args.tags,
        })
        return okJson({ entry })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'roi_cache_invalidate',
    {
      title: 'Invalidate stale entries in Cross-Agent Semantic Tool Cache',
      description: 'Remove cached tool outputs by entry ID, toolName, or tag after workspace mutations.',
      inputSchema: z.object({
        id: z.string().max(80).optional(),
        toolName: z.string().max(80).optional(),
        tag: z.string().max(40).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const res = await deps.roiEngine.invalidateCache(args)
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'roi_budget_guard',
    {
      title: 'Pre-flight agent task cost estimator and optimization advisor',
      description: 'Evaluate planned tool calls before execution to check USD token budget, discover existing Cross-Agent Cache hits, and recommend 1-turn Macro-Tools or lighter MCP profiles.',
      inputSchema: z.object({
        taskDescription: z.string().min(3).max(1000),
        plannedTools: z.array(z.string().max(80)).max(20).optional(),
        estimatedSteps: z.number().int().min(1).max(30).optional(),
        maxBudgetUsd: z.number().min(0.001).max(50).optional(),
        currentProfile: z.string().max(40).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const evaluation = await deps.roiEngine.evaluateBudgetGuard(args, deps.patternAnalyzer)
        return okJson(evaluation)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'roi_business_case_report',
    {
      title: 'Generate Executive FinOps ROI & Purchase Justification Report',
      description: 'Compile an auditable financial and engineering ROI business case quantifying token savings, developer hours saved, payback period, and net ROI multiplier across MCP-AIO.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const report = await deps.roiEngine.buildBusinessCaseReport({
          traces: deps.traces,
          runs: deps.runs,
          artifacts: deps.artifacts,
          optimizationJournal: deps.journal,
          patternAnalyzer: deps.patternAnalyzer,
          goals: deps.goals,
        })
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_matrix_evaluate',
    {
      title: 'Evaluate Team Skill Matrix and detect agent knowledge gaps',
      description: 'Map which team agents currently possess which skills and identify knowledge gaps based on incoming project requirements.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const report = await deps.teamSkillMatrix.evaluateMatrix({
          skills: deps.skills,
          orchestrator: deps.orchestrator,
          runs: deps.runs,
          goals: deps.goals,
        })
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_matrix_add_requirement',
    {
      title: 'Add an incoming project skill requirement to the Team Skill Matrix',
      description: 'Register a new incoming project requirement with required skill slug, tool groups, and minimum proficiency threshold to evaluate team knowledge gaps.',
      inputSchema: z.object({
        projectTitle: z.string().min(2).max(160),
        requirementTitle: z.string().min(2).max(240),
        priority: z.enum(['critical', 'high', 'normal', 'low']).optional().default('high'),
        requiredSkillSlug: z.string().min(2).max(120),
        requiredSkillName: z.string().min(2).max(160).optional(),
        requiredToolGroups: z.array(z.string().max(40)).max(12).optional(),
        minProficiencyScore: z.number().int().min(50).max(100).optional().default(85),
        targetAgentId: z.string().max(80).nullable().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const requirement = await deps.teamSkillMatrix.addRequirement(args)
        const report = await deps.teamSkillMatrix.evaluateMatrix({
          skills: deps.skills,
          orchestrator: deps.orchestrator,
          runs: deps.runs,
          goals: deps.goals,
        })
        return okJson({ requirement, report })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_matrix_auto_assign_training',
    {
      title: 'Auto-assign and execute a training session for an agent lacking a required skill',
      description: 'Trigger an automated training session for a specific agent and skill, upgrading their proficiency score, expanding their allowed MCP tool groups, and logging the capability lift.',
      inputSchema: z.object({
        agentId: z.string().min(2).max(80),
        skillSlug: z.string().min(2).max(120),
        requirementId: z.string().max(80).nullable().optional(),
        targetProficiencyScore: z.number().int().min(70).max(100).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const outcome = await deps.teamSkillMatrix.autoAssignTraining(
          {
            ...args,
            author: context.agent,
          },
          {
            skills: deps.skills,
            orchestrator: deps.orchestrator,
            optimizationJournal: deps.journal,
          },
        )
        return okJson(outcome)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_booster_report',
    {
      title: 'Inspect all 10 MCP Agent Value Pillars',
      description: 'Return the complete MCP Value Booster telemetry report covering tool docstring smell audits, self-healing error playbooks, atomic workspace transactions, session compaction packets, batch pipelines, injection firewall, blast radius, semantic routing, deadlock watchdog, and live contract drift.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const report = await deps.mcpValueBooster.buildReport()
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_booster_heal_docstring',
    {
      title: 'Auto-heal an MCP tool docstring to remove LLM invocation smells',
      description: 'Synthesize and persist explicit WHEN / PARAMS / RECOVERY operational clauses for an MCP tool to prevent incorrect argument passing and wasted retry loops.',
      inputSchema: z.object({
        toolName: z.string().min(1).max(80),
        group: z.string().max(40).optional(),
        originalDescription: z.string().max(800).optional(),
        whenToUse: z.string().max(400).optional(),
        parameterRules: z.string().max(400).optional(),
        recoveryHint: z.string().max(400).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await deps.mcpValueBooster.healToolDocstring(
          {
            ...args,
            author: context.agent,
          },
          {
            optimizationJournal: deps.journal,
          },
        )
        return okJson({ healed: record })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_booster_diagnose_error',
    {
      title: 'Generate a deterministic self-healing recovery playbook for a failed MCP tool call',
      description: 'Classify a failed tool invocation (APPROVAL_REQUIRED, PATH_OUTSIDE_ROOT, LEASE_DENIED, LOOP_BREAKER_TRIPPED, SQL error, timeout) and return the exact next tool and corrected argument template.',
      inputSchema: z.object({
        toolName: z.string().min(1).max(80),
        errorMessage: z.string().min(2).max(2000),
        failedArgs: z.record(z.string(), z.unknown()).optional().default({}),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const diagnosis = await deps.mcpValueBooster.diagnoseToolError(args)
        return okJson({ diagnosis })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_booster_tx_begin',
    {
      title: 'Begin an atomic workspace file transaction with pre-image SHA-256 snapshots',
      description: 'Snapshot the current contents and SHA-256 hashes of target workspace files before multi-file edits so the agent can atomically roll back if tests or linters fail.',
      inputSchema: z.object({
        label: z.string().min(2).max(160),
        paths: z.array(z.string().min(1).max(240)).min(1).max(25),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const tx = await deps.mcpValueBooster.beginWorkspaceTransaction(
          {
            label: args.label,
            paths: args.paths,
            agent: context.agent,
            sessionId: context.sessionId,
          },
          deps.config.workspaceDir,
        )
        return okJson({ transaction: tx })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_booster_tx_commit',
    {
      title: 'Commit an active workspace file transaction and record post-image SHA-256 hashes',
      description: 'Finalize a workspace transaction after verifying that edits and tests succeeded.',
      inputSchema: z.object({
        transactionId: z.string().min(3).max(80),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const tx = await deps.mcpValueBooster.commitWorkspaceTransaction(
          args.transactionId,
          deps.config.workspaceDir,
        )
        return okJson({ transaction: tx })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_booster_tx_rollback',
    {
      title: 'Atomically roll back all workspace files in a transaction to their pre-transaction state',
      description: 'Restore pre-transaction file contents on disk and delete newly created transaction files if a multi-step agent refactor fails.',
      inputSchema: z.object({
        transactionId: z.string().min(3).max(80),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const outcome = await deps.mcpValueBooster.rollbackWorkspaceTransaction(
          args.transactionId,
          deps.config.workspaceDir,
        )
        return okJson(outcome)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_booster_compact_session',
    {
      title: 'Compact noisy session history into a structured high-signal continuation packet',
      description: 'Distill execution traces, workspace memory facts, unmet goal criteria, and spilled SHA-256 artifact pointers into a <600-token structured briefing to prevent context-window degradation.',
      inputSchema: z.object({
        sessionId: z.string().max(80).optional(),
        focusTopic: z.string().max(160).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const packet = await deps.mcpValueBooster.compactSessionContext(
          {
            sessionId: args.sessionId || context.sessionId,
            focusTopic: args.focusTopic,
          },
          {
            traces: deps.traces,
            memory: deps.memory,
            goals: deps.goals,
            artifacts: deps.artifacts,
          },
        )
        return okJson({ packet })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_booster_scan_injection',
    {
      title: 'Scan untrusted external tool payloads for Indirect Prompt Injection and Lethal-Trifecta exfiltration',
      description: 'Inspect outputs from web_fetch, http_request, rag_search, or external MCP bridge calls for instruction overrides, zero-width steganography, tool-hijack directives, and secret exfiltration beacons, returning a sanitized payload.',
      inputSchema: z.object({
        sourceTool: z.string().min(1).max(80),
        payload: z.string().min(1).max(30_000),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const scan = await deps.mcpValueBooster.scanUntrustedPayloadForInjection(args)
        return okJson({ scan })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_booster_blast_radius',
    {
      title: 'Analyze pre-mutation blast radius, reverse import dependencies, and workstream lease collisions',
      description: 'Evaluate target file paths before refactoring to discover dependent TypeScript/JavaScript modules, active multi-agent workstream lease collisions, impacted shared contracts, and required verification test commands.',
      inputSchema: z.object({
        targetPaths: z.array(z.string().min(1).max(240)).min(1).max(25),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const analysis = await deps.mcpValueBooster.analyzeBlastRadius(args, {
          workspaceDir: deps.config.workspaceDir,
          orchestrator: deps.orchestrator,
        })
        return okJson({ analysis })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_booster_semantic_route',
    {
      title: 'Route a task semantically to the optimal model tier and least-privilege MCP profile',
      description: 'Classify task complexity (fast_flash, balanced_pro, deep_reasoning), select the narrowest MCP profile, and automatically enforce Lethal-Trifecta privilege clamping so secrets and external network egress are never co-mounted.',
      inputSchema: z.object({
        taskPrompt: z.string().min(3).max(2000),
        requestedGroups: z.array(z.string().max(40)).max(20).optional(),
        hasUntrustedInput: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const decision = await deps.mcpValueBooster.routeTaskSemantically(args)
        return okJson({ decision })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_booster_watchdog_scan',
    {
      title: 'Scan multi-agent orchestrator projects for circular wait-for deadlocks and stalled leases',
      description: 'Detect circular workstream dependencies and stalled file leases across active orchestrator projects, and optionally auto-heal cycles by breaking circular edges and posting handoff directives.',
      inputSchema: z.object({
        autoHeal: z.boolean().optional().default(true),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const scan = await deps.mcpValueBooster.scanDeadlockAndStallWatchdog(
          { orchestrator: deps.orchestrator },
          { autoHeal: args.autoHeal },
        )
        return okJson({ scan })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_booster_verify_contracts',
    {
      title: 'Verify live SHA-256 external MCP tool pins, orchestrator contracts, and goal criteria against workspace files',
      description: 'Run a continuous integrity check across external MCP Bridge SHA-256 tool pins, multi-agent shared contracts, and persistent Goal specs to detect silent schema drift or missing artifacts.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const check = await deps.mcpValueBooster.verifyLiveContractsAndDrift({
          workspaceDir: deps.config.workspaceDir,
          orchestrator: deps.orchestrator,
          bridge: deps.bridge,
          goals: deps.goals,
        })
        return okJson({ check })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
