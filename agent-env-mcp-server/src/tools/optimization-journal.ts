import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { ArtifactSpillStore } from '../store/artifacts.js'
import type { McpBridgeService } from '../store/bridge.js'
import type { CollaborationStore } from '../store/collaborations.js'
import type {
  AgentCostAttributionStore,
  KnowledgeVaultCategory,
  KnowledgeVaultStore,
} from '../store/cost-attribution-vault.js'
import type { DojoScheduleStore } from '../store/dojo-scheduler.js'
import type { GoalStore } from '../store/goals.js'
import type { McpValueBoosterStore } from '../store/mcp-value-booster.js'
import type { MemoryStore } from '../store/memory.js'
import type { OptimizationJournalStore, SkillOptimizationCategory } from '../store/optimization-journal.js'
import type { OrchestratorStore } from '../store/orchestrator.js'
import type { AgentPatternAnalyzerStore } from '../store/pattern-analyzer.js'
import type { PolicyStore } from '../store/policies.js'
import type { GlobalResourceGovernor } from '../store/resource-governor.js'
import type {
  AgentSetupAssistantStore,
  ResourceNotificationStore,
} from '../store/resource-notifications-setup.js'
import {
  buildAgentExecutiveSummary,
  type DojoTemplateCategory,
  type DojoTemplateLibraryStore,
} from '../store/dojo-templates-executive.js'
import type {
  AgentHealthGuardianStore,
  DojoComparisonService,
} from '../store/dojo-comparison-guardian.js'
import type { AgentEfficiencyHubStore } from '../store/agent-efficiency-hub.js'
import type { DojoMultimodalDriftStore } from '../store/dojo-multimodal-drift.js'
import type { SweeperAndPrioritizerStore } from '../store/sweeper-prioritizer.js'
import type { ComplianceAndBrainstormingStore } from '../store/compliance-brainstorming.js'
import type { AgentCoordinationAndEnvHubStore } from '../store/agent-coordination-hub.js'
import type { GraphStore } from '../store/graph.js'
import type { TaskStore } from '../store/tasks.js'
import type { RoiTelemetryAndCacheStore } from '../store/roi-engine.js'
import type { RunStore } from '../store/runs.js'
import type { SandboxStore } from '../store/sandboxes.js'
import type { SecretStore } from '../store/secrets.js'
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
    sandboxes?: SandboxStore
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
    collaborations?: CollaborationStore
    costAttribution?: AgentCostAttributionStore
    knowledgeVault?: KnowledgeVaultStore
    dojoScheduler?: DojoScheduleStore
    resourceNotifications?: ResourceNotificationStore
    agentSetup?: AgentSetupAssistantStore
    dojoTemplates?: DojoTemplateLibraryStore
    dojoComparison?: DojoComparisonService
    healthGuardian?: AgentHealthGuardianStore
    efficiencyHub?: AgentEfficiencyHubStore
    dojoMultimodalDrift?: DojoMultimodalDriftStore
    sweeperPrioritizer?: SweeperAndPrioritizerStore
    complianceBrainstorming?: ComplianceAndBrainstormingStore
    coordinationHub?: AgentCoordinationAndEnvHubStore
    graph?: GraphStore
    tasks?: TaskStore
    secrets?: SecretStore
    policies?: PolicyStore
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

  server.registerTool(
    'cost_attribution_report',
    {
      title: 'Generate Agent Cost Attribution report mapping inference costs to agents, projects, and workflows',
      description: 'Map token consumption and USD inference costs across individual agents, orchestrator projects, and Dojo/workflow runs to identify high-token workflows and justify resource allocation.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.costAttribution) return fail('AgentCostAttributionStore is not initialized.')
        const report = await deps.costAttribution.buildReport({
          runs: deps.runs,
          traces: deps.traces,
          orchestrator: deps.orchestrator,
          collaborations: deps.collaborations,
          workflows: deps.workflows,
          dojoScheduler: deps.dojoScheduler,
        })
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'cost_attribution_record',
    {
      title: 'Record an agent inference cost attribution entry for a project and workflow',
      description: 'Log specific prompt, completion, and tool-result token consumption attributed to an agent, project, and workflow with automatic USD cost calculation.',
      inputSchema: z.object({
        agentId: z.string().min(2).max(80),
        agentName: z.string().min(2).max(120).optional(),
        projectId: z.string().min(2).max(80),
        projectName: z.string().min(2).max(160).optional(),
        workflowId: z.string().min(2).max(80).optional(),
        workflowName: z.string().min(2).max(200),
        workflowKind: z
          .enum(['dojo_run', 'workflow_pipeline', 'multi_agent_collab', 'mcp_tool_session'])
          .optional()
          .default('dojo_run'),
        model: z.string().min(2).max(80).optional().default('gemini-2.5-flash'),
        promptTokens: z.number().int().min(0).max(5_000_000),
        completionTokens: z.number().int().min(0).max(5_000_000),
        toolResultTokens: z.number().int().min(0).max(5_000_000).optional().default(0),
        verifiedOutcome: z.boolean().optional().default(true),
        note: z.string().max(600).nullable().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.costAttribution) return fail('AgentCostAttributionStore is not initialized.')
        const record = await deps.costAttribution.recordAttribution(args)
        return okJson({ record })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'cost_attribution_set_budget',
    {
      title: 'Update USD resource budget allocation and justification for an agent or project',
      description: 'Configure the allocated USD inference budget and justification rationale for a specific agent or project in the Agent Cost Attribution ledger.',
      inputSchema: z.object({
        targetType: z.enum(['agent', 'project']),
        targetId: z.string().min(2).max(80),
        allocatedBudgetUsd: z.number().min(0.01).max(10_000),
        justificationNote: z.string().max(500).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.costAttribution) return fail('AgentCostAttributionStore is not initialized.')
        const budget = await deps.costAttribution.setBudgetAllocation(args)
        return okJson({ budget })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'cost_predictor_forecast',
    {
      title: 'Run Future Cost Predictor using historical execution patterns and planned Dojo tasks',
      description: 'Project potential inference costs for upcoming and active projects using historical token/retry patterns and planned Dojo tasks, and evaluate project Budget Alert thresholds.',
      inputSchema: z.object({
        projectId: z.string().max(80).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.costAttribution) return fail('AgentCostAttributionStore is not initialized.')
        const report = await deps.costAttribution.buildReport({
          runs: deps.runs,
          traces: deps.traces,
          orchestrator: deps.orchestrator,
          collaborations: deps.collaborations,
          workflows: deps.workflows,
          dojoScheduler: deps.dojoScheduler,
        })
        const predictor = report.futureCostPredictor
        const projections = args.projectId
          ? predictor.projectProjections.filter((p) => p.projectId === args.projectId)
          : predictor.projectProjections
        const alerts = args.projectId
          ? predictor.activeAlerts.filter((a) => a.projectId === args.projectId)
          : predictor.activeAlerts
        return okJson({
          evaluatedAt: predictor.evaluatedAt,
          projectionHorizonDays: predictor.projectionHorizonDays,
          summary: predictor.summary,
          activeAlerts: alerts,
          historicalCalibration: predictor.historicalCalibration,
          projectProjections: projections,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'cost_predictor_configure_alert',
    {
      title: 'Configure Future Cost Predictor budget alert threshold or register a planned Dojo task',
      description: 'Set a defined project USD limit and Budget Alert threshold percentage (50–100%), and optionally register an upcoming planned Dojo task to evaluate whether projected costs trigger a system budget alert notification.',
      inputSchema: z.object({
        projectId: z.string().min(2).max(80),
        projectName: z.string().min(2).max(160).optional(),
        definedLimitUsd: z.number().min(0.05).max(10_000).optional(),
        alertThresholdPct: z.number().min(50).max(100).optional(),
        projectionHorizonDays: z.number().int().min(1).max(90).optional(),
        plannedDojoTask: z
          .object({
            agentId: z.string().min(2).max(80).optional(),
            taskTitle: z.string().min(2).max(200),
            skillSlug: z.string().max(120).nullable().optional(),
            model: z.string().min(2).max(80).optional(),
            plannedRunsCount: z.number().int().min(1).max(200),
            estimatedTokensPerRun: z.number().int().min(1_000).max(2_000_000).optional(),
            complexityTier: z.enum(['standard', 'intensive', 'deep_audit']).optional(),
          })
          .optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.costAttribution) return fail('AgentCostAttributionStore is not initialized.')
        let alertConfig = null
        if (args.definedLimitUsd !== undefined || args.alertThresholdPct !== undefined) {
          alertConfig = await deps.costAttribution.configureProjectBudgetAlert({
            projectId: args.projectId,
            definedLimitUsd: args.definedLimitUsd ?? 2.0,
            alertThresholdPct: args.alertThresholdPct,
            projectionHorizonDays: args.projectionHorizonDays,
          })
        }
        let plannedTask = null
        if (args.plannedDojoTask) {
          plannedTask = await deps.costAttribution.addPlannedDojoTask({
            projectId: args.projectId,
            projectName: args.projectName,
            ...args.plannedDojoTask,
          })
        }
        const report = await deps.costAttribution.buildReport({
          runs: deps.runs,
          traces: deps.traces,
          orchestrator: deps.orchestrator,
          collaborations: deps.collaborations,
          workflows: deps.workflows,
          dojoScheduler: deps.dojoScheduler,
        })
        return okJson({
          alertConfig,
          plannedTask,
          activeAlerts: report.futureCostPredictor.activeAlerts,
          summary: report.futureCostPredictor.summary,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'knowledge_vault_commit',
    {
      title: 'Commit a verified knowledge chunk to the immutable, versioned Knowledge Vault',
      description: 'Append a verified finding, architecture decision, protocol, or domain invariant to the immutable SHA-256 versioned Knowledge Vault so critical findings persist across agent runs.',
      inputSchema: z.object({
        slug: z.string().min(2).max(100).optional(),
        title: z.string().min(2).max(200),
        category: z
          .enum([
            'security_finding',
            'architecture_decision',
            'verified_protocol',
            'domain_invariant',
            'incident_postmortem',
          ])
          .optional()
          .default('verified_protocol'),
        content: z.string().min(4).max(40_000),
        summary: z.string().max(400).optional(),
        tags: z.array(z.string().min(1).max(40)).max(20).optional().default([]),
        projectId: z.string().max(80).nullable().optional(),
        verifiedByAgent: z.string().max(80).optional(),
        sourceRunId: z.string().max(80).nullable().optional(),
        sourceSessionId: z.string().max(80).nullable().optional(),
        sourceMemoryKey: z.string().max(200).nullable().optional(),
        evidenceRefs: z.array(z.string().min(1).max(200)).max(25).optional().default([]),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.knowledgeVault) return fail('KnowledgeVaultStore is not initialized.')
        const outcome = await deps.knowledgeVault.commitChunk({
          ...args,
          category: args.category as KnowledgeVaultCategory,
          verifiedByAgent: args.verifiedByAgent || context.agent,
          sourceSessionId: args.sourceSessionId ?? context.sessionId,
        })
        return okJson(outcome)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'knowledge_vault_list',
    {
      title: 'List immutable versioned entries in the Knowledge Vault',
      description: 'Return all verified knowledge chunks stored in the immutable Knowledge Vault, optionally filtered by category, tag, projectId, or verifying agent.',
      inputSchema: z.object({
        category: z
          .enum([
            'security_finding',
            'architecture_decision',
            'verified_protocol',
            'domain_invariant',
            'incident_postmortem',
          ])
          .optional(),
        tag: z.string().max(40).optional(),
        projectId: z.string().max(80).optional(),
        agent: z.string().max(80).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.knowledgeVault) return fail('KnowledgeVaultStore is not initialized.')
        const entries = await deps.knowledgeVault.listEntries({
          category: args.category as KnowledgeVaultCategory | undefined,
          tag: args.tag,
          projectId: args.projectId,
          agent: args.agent,
        })
        return okJson({ entries })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'knowledge_vault_get',
    {
      title: 'Retrieve a specific Knowledge Vault entry and its immutable SHA-256 version history',
      description: 'Fetch a Knowledge Vault entry by slug along with a specific version (v1, v2, ...) or the latest version and its cryptographic parent hash chain.',
      inputSchema: z.object({
        slug: z.string().min(1).max(100),
        version: z.number().int().min(1).max(10_000).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.knowledgeVault) return fail('KnowledgeVaultStore is not initialized.')
        const result = await deps.knowledgeVault.getEntry(args.slug, args.version)
        if (!result) return fail(`Nie znaleziono wpisu '${args.slug}' w Skarbcu Wiedzy.`)
        return okJson(result)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'knowledge_vault_search',
    {
      title: 'Search the immutable Knowledge Vault across agent runs',
      description: 'Full-text ranked search over verified Knowledge Vault chunks by query terms, category, or project ID.',
      inputSchema: z.object({
        query: z.string().max(240).optional().default(''),
        category: z
          .enum([
            'security_finding',
            'architecture_decision',
            'verified_protocol',
            'domain_invariant',
            'incident_postmortem',
          ])
          .optional(),
        projectId: z.string().max(80).optional(),
        limit: z.number().int().min(1).max(50).optional().default(20),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.knowledgeVault) return fail('KnowledgeVaultStore is not initialized.')
        const hits = await deps.knowledgeVault.searchVault({
          query: args.query,
          category: args.category as KnowledgeVaultCategory | undefined,
          projectId: args.projectId,
          limit: args.limit,
        })
        return okJson({ hits })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'knowledge_vault_verify',
    {
      title: 'Verify cryptographic SHA-256 hashes and version chains across all Knowledge Vault entries',
      description: 'Recompute SHA-256 content hashes and verify parent-child version hash chains across the entire Knowledge Vault to guarantee zero tampering.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.knowledgeVault) return fail('KnowledgeVaultStore is not initialized.')
        const verification = await deps.knowledgeVault.verifyIntegrity()
        return okJson(verification)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'resource_notification_poll',
    {
      title: 'Poll the Resource Notification Service for ≥80% token or memory budget toast alerts',
      description:
        'Poll the Global Resource Governor, active Dojo runs, and Orchestrator workstreams for agents that have reached or exceeded 80% of their token or memory budget.',
      inputSchema: z.object({
        thresholdPct: z.number().min(50).max(99).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.resourceNotifications) return fail('ResourceNotificationStore is not initialized.')
        if (args.thresholdPct !== undefined) {
          await deps.resourceNotifications.configureService({ thresholdPct: args.thresholdPct })
        }
        const report = await deps.resourceNotifications.pollGovernorNotifications({
          runs: deps.runs,
          traces: deps.traces,
          orchestrator: deps.orchestrator,
          memory: deps.memory,
          resourceGovernor: deps.resourceGovernor,
          collaborations: deps.collaborations,
        })
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'resource_notification_pause_task',
    {
      title: 'Pause an agent task or workstream directly from a Resource Notification toast alert',
      description:
        'Immediately pause the underlying Dojo run or Orchestrator workstream associated with a ≥80% token or memory budget notification.',
      inputSchema: z.object({
        notificationId: z.string().min(2).max(100),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.resourceNotifications) return fail('ResourceNotificationStore is not initialized.')
        const result = await deps.resourceNotifications.pauseTaskFromNotification(
          args.notificationId,
          {
            runs: deps.runs,
            orchestrator: deps.orchestrator,
          },
          context.agent,
        )
        return okJson(result)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_setup_list_profiles',
    {
      title: 'List Agent Setup Assistant presets, configured profiles, and MCP catalog metrics',
      description:
        'Return high-value agent setup templates, saved agent setup profiles, MCP catalog tool groups, and safety rule summaries.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.agentSetup || !deps.secrets || !deps.policies) {
          return fail('AgentSetupAssistantStore is not initialized.')
        }
        const overview = await deps.agentSetup.getOverview({
          secrets: deps.secrets,
          policies: deps.policies,
          orchestrator: deps.orchestrator,
        })
        return okJson(overview)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_setup_apply_profile',
    {
      title: 'Apply an Agent Setup Assistant configuration (env vars, MCP tools, and primary safety rules)',
      description:
        'Consistently configure a new or existing agent instance by saving encrypted environment variables to SecretStore, upserting primary safety rules into PolicyStore, and registering the workstream with selected MCP tool groups.',
      inputSchema: z.object({
        agentId: z.string().min(2).max(64),
        agentName: z.string().min(2).max(120),
        role: z.string().max(160).optional(),
        goal: z.string().max(400).optional(),
        projectId: z.string().max(80).optional(),
        model: z.string().max(80).optional(),
        skillSlug: z.string().max(120).nullable().optional(),
        maxTokenBudget: z.number().int().min(2000).max(200_000).optional(),
        maxMemoryBytes: z.number().int().min(64_000).max(10_000_000).optional(),
        selectedToolGroups: z.array(z.string().min(1).max(60)).min(1).max(30),
        selectedExtraTools: z.array(z.string().min(1).max(80)).max(40).optional(),
        envVars: z
          .array(
            z.object({
              key: z.string().min(2).max(80),
              value: z.string().max(500),
              isSecret: z.boolean().optional().default(false),
              category: z.enum(['runtime', 'security', 'credentials', 'limits']).optional().default('runtime'),
              description: z.string().max(300).optional().default(''),
              required: z.boolean().optional().default(true),
            }),
          )
          .max(30)
          .optional()
          .default([]),
        safetyRules: z
          .array(
            z.object({
              id: z.string().max(80).optional().default(''),
              toolPattern: z.string().min(1).max(80),
              matchArgsSubstring: z.string().max(120).optional(),
              action: z.enum(['allow', 'require_approval', 'deny']),
              riskLevel: z.enum(['low', 'medium', 'high', 'critical']),
              description: z.string().min(2).max(300),
              enabled: z.boolean().optional().default(true),
            }),
          )
          .max(25)
          .optional()
          .default([]),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.agentSetup || !deps.secrets || !deps.policies) {
          return fail('AgentSetupAssistantStore is not initialized.')
        }
        const outcome = await deps.agentSetup.applyAgentSetup(
          {
            agentId: args.agentId,
            agentName: args.agentName,
            role: args.role,
            goal: args.goal,
            projectId: args.projectId,
            model: args.model,
            skillSlug: args.skillSlug ?? null,
            maxTokenBudget: args.maxTokenBudget,
            maxMemoryBytes: args.maxMemoryBytes,
            selectedToolGroups: args.selectedToolGroups,
            selectedExtraTools: args.selectedExtraTools,
            envVars: args.envVars,
            safetyRules: args.safetyRules,
          },
          {
            secrets: deps.secrets,
            policies: deps.policies,
            orchestrator: deps.orchestrator,
            memory: deps.memory,
            resourceNotifications: deps.resourceNotifications,
          },
        )
        return okJson(outcome)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_template_list',
    {
      title: 'List reusable multi-step JSON execution templates in the Dojo Runs Template Library',
      description:
        'Browse built-in and custom multi-step Dojo workflow templates with canonical JSON schemas, execution configs, and verification gates.',
      inputSchema: z.object({
        category: z
          .enum([
            'all',
            'security_audit',
            'progressive_coding',
            'rag_knowledge_vault',
            'multi_agent_collab',
            'finops_optimization',
            'custom',
          ])
          .optional(),
        query: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.dojoTemplates) return fail('DojoTemplateLibraryStore is not initialized.')
        const templates = deps.dojoTemplates.listTemplates({
          category: args.category,
          query: args.query,
        })
        return okJson({
          count: templates.length,
          templates,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_template_save',
    {
      title: 'Save or update a complex multi-step Dojo execution workflow as a reusable JSON template',
      description:
        'Persist a multi-step Dojo execution workflow (with executionConfig and multiStepWorkflow verification gates) into the Dojo Template Library as a shareable JSON template.',
      inputSchema: z.object({
        id: z.string().max(80).optional(),
        slug: z.string().max(80).optional(),
        name: z.string().min(2).max(140),
        category: z
          .enum([
            'security_audit',
            'progressive_coding',
            'rag_knowledge_vault',
            'multi_agent_collab',
            'finops_optimization',
            'custom',
          ])
          .optional()
          .default('custom'),
        description: z.string().min(4).max(600),
        author: z.string().max(80).optional(),
        tags: z.array(z.string().min(1).max(40)).max(15).optional(),
        executionConfig: z.object({
          title: z.string().min(2).max(160),
          prompt: z.string().min(4).max(4000),
          skillSlug: z.string().max(120).optional(),
          skillVersion: z.number().int().min(1).max(1000).optional(),
          providerId: z.string().max(80).optional(),
          model: z.string().max(80).optional(),
          allowedToolGroups: z.array(z.string().min(1).max(60)).max(25).optional(),
          maxSteps: z.number().int().min(1).max(30).optional(),
          maxTokenBudget: z.number().int().min(1000).max(500_000).optional(),
          maxDurationMs: z.number().int().min(5000).max(600_000).optional(),
        }),
        multiStepWorkflow: z
          .array(
            z.object({
              stepOrder: z.number().int().min(1).max(30).optional(),
              phaseTitle: z.string().min(2).max(140),
              objective: z.string().min(2).max(400),
              recommendedTool: z.string().min(1).max(80).optional(),
              expectedArtifactOrMemoryKey: z.string().min(1).max(120).optional(),
              verificationGate: z.string().min(2).max(300).optional(),
            }),
          )
          .max(20)
          .optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.dojoTemplates) return fail('DojoTemplateLibraryStore is not initialized.')
        const template = await deps.dojoTemplates.saveTemplate({
          id: args.id,
          slug: args.slug,
          name: args.name,
          category: args.category as DojoTemplateCategory,
          description: args.description,
          author: args.author || context.agent,
          tags: args.tags,
          executionConfig: args.executionConfig,
          multiStepWorkflow: args.multiStepWorkflow,
        })
        return okJson({ template })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_template_deploy',
    {
      title: 'Deploy a Dojo Template Library workflow and synthesize its multi-step execution draft',
      description:
        'Increment deployment telemetry for a Dojo workflow template and synthesize a complete DojoRunPrefillDraft combining the executionConfig and multi-step verification gates.',
      inputSchema: z.object({
        templateIdOrSlug: z.string().min(2).max(100),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.dojoTemplates) return fail('DojoTemplateLibraryStore is not initialized.')
        const deployed = await deps.dojoTemplates.deployTemplate(args.templateIdOrSlug)
        return okJson(deployed)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_executive_summary',
    {
      title: 'Generate the Agent Executive Summary aggregating top 3 efficiency wins and 3 immediate skill opportunities',
      description:
        'Aggregate key insights from the Optimization Journal, execution traces, and Team Skill Matrix to highlight the top 3 efficiency wins and 3 immediate skill improvement opportunities for the current team.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const summary = await buildAgentExecutiveSummary({
          journal: deps.journal,
          traces: deps.traces,
          skills: deps.skills,
          runs: deps.runs,
          teamSkillMatrix: deps.teamSkillMatrix,
        })
        return okJson(summary)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_compare_runs',
    {
      title: 'Compare two historical Dojo agent runs side-by-side (token usage, latency, memory consumption)',
      description:
        'Select two historical Dojo agent runs (runAId and runBId) and generate a side-by-side comparison of token usage, step latency, peak memory consumption (MB), efficiency score, and step-by-step alignment.',
      inputSchema: z.object({
        runAId: z.string().max(120).optional(),
        runBId: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.dojoComparison) return fail('DojoComparisonService is not initialized.')
        const report = await deps.dojoComparison.compareRuns(deps.runs, deps.traces, {
          runAId: args.runAId ?? null,
          runBId: args.runBId ?? null,
        })
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                generatedAt: report.generatedAt,
                runA: {
                  id: report.runA.id,
                  title: report.runA.title,
                  status: report.runA.status,
                  tokensUsed: report.runA.tokensUsed,
                  totalLatencyMs: report.runA.totalLatencyMs,
                  peakMemoryMb: report.runA.peakMemoryMb,
                  efficiencyScore: report.runA.efficiencyScore,
                  errorStepCount: report.runA.errorStepCount,
                },
                runB: {
                  id: report.runB.id,
                  title: report.runB.title,
                  status: report.runB.status,
                  tokensUsed: report.runB.tokensUsed,
                  totalLatencyMs: report.runB.totalLatencyMs,
                  peakMemoryMb: report.runB.peakMemoryMb,
                  efficiencyScore: report.runB.efficiencyScore,
                  errorStepCount: report.runB.errorStepCount,
                },
                deltas: {
                  tokenDelta: report.deltas.tokenDelta,
                  tokenDeltaPct: report.deltas.tokenDeltaPct,
                  latencyDeltaMs: report.deltas.latencyDeltaMs,
                  latencyDeltaPct: report.deltas.latencyDeltaPct,
                  memoryDeltaMb: report.deltas.memoryDeltaMb,
                  memoryDeltaPct: report.deltas.memoryDeltaPct,
                  winnerRunId: report.deltas.winnerRunId,
                  verdictSummary: report.deltas.verdictSummary,
                  stepByStepAlignment: report.deltas.stepByStepAlignment,
                  executionSpeedVariance: report.deltas.executionSpeedVariance,
                  regressionAnalysis: report.deltas.regressionAnalysis,
                  diffHighlightOverlay: {
                    failureVsSuccessVerdict: report.deltas.diffHighlightOverlay.failureVsSuccessVerdict,
                    rootCauseCategory: report.deltas.diffHighlightOverlay.rootCauseCategory,
                    addedLinesCount: report.deltas.diffHighlightOverlay.addedLinesCount,
                    removedLinesCount: report.deltas.diffHighlightOverlay.removedLinesCount,
                  },
                },
              }),
            },
          ],
        }
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_health_guardian_scan',
    {
      title: 'Scan Dojo agent execution logs for repeating error sequences and stuck agent processes',
      description:
        'Monitor agent run execution logs for repeating tool errors, parameter validation loops, and consecutive error cascades. Optionally auto-trigger the reset-and-retry workflow with updated prompt parameters.',
      inputSchema: z.object({
        autoTriggerResetAndRetry: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.healthGuardian) return fail('AgentHealthGuardianStore is not initialized.')
        const result = await deps.healthGuardian.scanRunsForStuckProcesses(deps.runs, deps.traces, {
          autoTriggerResetAndRetry: args.autoTriggerResetAndRetry,
        })
        return okJson(result)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_health_guardian_reset_retry',
    {
      title: 'Trigger Agent Health Guardian reset-and-retry workflow with updated prompt parameters for a stuck run',
      description:
        'Reset a stuck agent process exhibiting repeating error sequences and launch a retry run with updated prompt parameters, error avoidance directives, and adjusted step/token budgets.',
      inputSchema: z.object({
        runId: z.string().max(120).optional(),
        incidentId: z.string().max(140).optional(),
        customPromptOverride: z.string().max(4000).optional(),
        customMaxSteps: z.number().int().min(1).max(25).optional(),
        customMaxTokenBudget: z.number().int().min(1000).max(200_000).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.healthGuardian) return fail('AgentHealthGuardianStore is not initialized.')
        if (!args.runId && !args.incidentId) {
          return fail('Wymagany jest identyfikator runId lub incidentId do procedury Reset-and-Retry.')
        }
        const result = await deps.healthGuardian.triggerResetAndRetry(deps.runs, {
          runId: args.runId,
          incidentId: args.incidentId,
          customPromptOverride: args.customPromptOverride,
          customMaxSteps: args.customMaxSteps,
          customMaxTokenBudget: args.customMaxTokenBudget,
        })
        return okJson(result)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_health_guardian_logs',
    {
      title: 'Retrieve Agent Health Guardian aggregated auto-reset/retry logs, recovery cycles, and recovery efficacy scores',
      description:
        'Aggregate auto-reset and retry events across agent runs, visualize the 4-stage recovery cycle of stuck processes, and compute per-agent-configuration recovery efficacy scores (0-100%).',
      inputSchema: z.object({
        eventType: z
          .enum([
            'stuck_detected',
            'auto_reset_executed',
            'prompt_mutated',
            'retry_launched',
            'recovery_verified',
          ])
          .optional(),
        skillSlug: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.healthGuardian) return fail('AgentHealthGuardianStore is not initialized.')
        const analytics = await deps.healthGuardian.getRecoveryLogsAndEfficacy({
          eventType: args.eventType,
          skillSlug: args.skillSlug,
        })
        return okJson(analytics)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  // ==========================================================================
  // AGENT EFFICIENCY & AUTONOMY HUB — 10 NEW CAPABILITIES FOR AI AGENTS
  // ==========================================================================

  server.registerTool(
    'agent_efficiency_audit_report',
    {
      title: 'Get comprehensive Agent Efficiency Audit & 10 Active Pillars telemetry report',
      description:
        'Return the full audit of what AI agents need to work effectively alongside live telemetry for all 10 active efficiency engines (Fuzzy Patch, Symbol Skeleton, Dry-Run Simulator, Hypothesis Ledger, Context Packer, Grounding Verifier, Model Tier Router, JSON Auto-Repair, Checkpoint Cursor, Idempotency Guard).',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.efficiencyHub) return fail('AgentEfficiencyHubStore is not initialized.')
        const rep = deps.efficiencyHub.getOverviewReport()
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                generatedAt: rep.generatedAt,
                summary: rep.summary,
                auditPillars: rep.auditPillars.map((p) => ({
                  pillarNumber: p.pillarNumber,
                  id: p.id,
                  title: p.title,
                  mcpToolName: p.mcpToolName,
                  usageCount: p.usageCount,
                  tokensSavedTotal: p.tokensSavedTotal,
                  preventedFailuresTotal: p.preventedFailuresTotal,
                })),
              }),
            },
          ],
        }
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_efficiency_fuzzy_patch',
    {
      title: 'Apply whitespace-tolerant Fuzzy AST/Line Patch Anchor with automatic indentation healing (#1)',
      description:
        'Match and replace a target code block even when leading indentation or line numbers have shifted, automatically healing indentation to match the target file and returning a unified diff preview.',
      inputSchema: z.object({
        path: z.string().min(1).max(300),
        targetBlock: z.string().min(1).max(20_000),
        replacementBlock: z.string().max(20_000),
        inlineSourceContent: z.string().max(100_000).optional(),
        applyToDisk: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.efficiencyHub) return fail('AgentEfficiencyHubStore is not initialized.')
        const res = await deps.efficiencyHub.fuzzyPatchFile(deps.config, args)
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_efficiency_symbol_skeleton',
    {
      title: 'Extract compact Symbol & Signature Skeleton of a source file with ~90% token reduction (#2)',
      description:
        'Index exported interfaces, types, classes, functions, constants, and Express routes with exact line ranges (Lstart-Lend) without dumping full file implementations into the context window.',
      inputSchema: z.object({
        path: z.string().min(1).max(300),
        inlineSourceContent: z.string().max(120_000).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.efficiencyHub) return fail('AgentEfficiencyHubStore is not initialized.')
        const res = await deps.efficiencyHub.extractSymbolSkeleton(deps.config, args)
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_efficiency_dry_run_simulate',
    {
      title: 'Simulate multi-step execution plan against Policy Gates, Orchestrator Leases, and filesystem (#3)',
      description:
        'Run a side-effect-free pre-execution dry-run of planned tool calls to detect missing target files (ENOENT), multi-agent write lease conflicts, and required Approval Gates before executing mutations.',
      inputSchema: z.object({
        agentId: z.string().max(100).optional(),
        sessionId: z.string().max(100).optional(),
        plannedSteps: z
          .array(
            z.object({
              tool: z.string().min(1).max(120),
              args: z.record(z.string(), z.unknown()).default({}),
            }),
          )
          .min(1)
          .max(25),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.efficiencyHub || !deps.policies) return fail('AgentEfficiencyHubStore or PolicyStore is not initialized.')
        const res = await deps.efficiencyHub.simulateDryRunPlan(
          {
            cfg: deps.config,
            policies: deps.policies,
            orchestrator: deps.orchestrator,
          },
          args,
        )
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_efficiency_hypothesis_ledger',
    {
      title: 'Manage Structured Scratchpad & Hypothesis Ledger to separate observations from confirmed findings (#4)',
      description:
        'Propose, update, list, or prune diagnostic hypotheses (untested | testing | confirmed | refuted) with supporting and contradicting evidence references so agents never re-test refuted dead ends.',
      inputSchema: z.object({
        action: z.enum(['propose', 'update_status', 'list', 'prune_refuted']),
        id: z.string().max(120).optional(),
        sessionId: z.string().max(120).optional(),
        agentId: z.string().max(120).optional(),
        title: z.string().max(240).optional(),
        observation: z.string().max(1000).optional(),
        hypothesisStatement: z.string().max(1000).optional(),
        status: z.enum(['untested', 'testing', 'confirmed', 'refuted']).optional(),
        confidencePct: z.number().min(0).max(100).optional(),
        supportingEvidenceRefs: z.array(z.string().max(240)).optional(),
        contradictingEvidenceRefs: z.array(z.string().max(240)).optional(),
        nextVerificationTool: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.efficiencyHub) return fail('AgentEfficiencyHubStore is not initialized.')
        const res = await deps.efficiencyHub.manageHypothesisLedger(args)
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_efficiency_context_pack',
    {
      title: 'Assemble a Token-Budgeted Smart Context Pack across Vault, Goals, Skills, and Memory (#5)',
      description:
        'Retrieve and rank relevant chunks from Knowledge Vault, Active Goals, Skills, and MemoryStore in a single call, packing highest-relevance items strictly within maxTokenBudget.',
      inputSchema: z.object({
        query: z.string().min(1).max(500),
        maxTokenBudget: z.number().int().min(150).max(16_000).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.efficiencyHub || !deps.knowledgeVault) {
          return fail('AgentEfficiencyHubStore or KnowledgeVaultStore is not initialized.')
        }
        const res = await deps.efficiencyHub.assembleBudgetedContextPack(
          {
            knowledgeVault: deps.knowledgeVault,
            memory: deps.memory,
            goals: deps.goals,
            skills: deps.skills,
          },
          args,
        )
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_efficiency_verify_grounding',
    {
      title: 'Verify file paths, MCP tool names, and memory keys against hallucinations (#6)',
      description:
        'Scan an agent draft plan or report for mentioned file paths, MCP tools, and memory/vault keys, verify their physical existence, and return closest valid suggestions for any hallucinated reference.',
      inputSchema: z.object({
        draftText: z.string().min(1).max(20_000),
        explicitFilePaths: z.array(z.string().max(300)).optional(),
        explicitToolNames: z.array(z.string().max(140)).optional(),
        explicitMemoryKeys: z.array(z.string().max(200)).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.efficiencyHub || !deps.knowledgeVault) {
          return fail('AgentEfficiencyHubStore or KnowledgeVaultStore is not initialized.')
        }
        const res = await deps.efficiencyHub.verifyReferenceGrounding(
          {
            cfg: deps.config,
            memory: deps.memory,
            knowledgeVault: deps.knowledgeVault,
          },
          args,
        )
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_efficiency_model_tier_route',
    {
      title: 'Classify task complexity and route to optimal Model Tier with automatic failover (#7)',
      description:
        'Determine whether a subtask belongs to economy_fast, balanced_workhorse, or frontier_reasoning tier, provide an automatic failover model on rate limits, and calculate USD cost savings.',
      inputSchema: z.object({
        taskPrompt: z.string().min(1).max(4000),
        estimatedInputTokens: z.number().int().min(50).max(200_000).optional(),
        requiresMultiFileEdit: z.boolean().optional(),
        requiresSecurityAudit: z.boolean().optional(),
        primaryProviderRateLimited: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.efficiencyHub) return fail('AgentEfficiencyHubStore is not initialized.')
        const res = await deps.efficiencyHub.routeAdaptiveModelTier(args)
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_efficiency_json_repair',
    {
      title: 'Deterministically repair malformed JSON tool arguments or LLM output (#8)',
      description:
        'Strip Markdown fences, remove comments and trailing commas, quote unquoted keys, balance unclosed brackets/braces, and coerce scalar string types without re-prompting the LLM.',
      inputSchema: z.object({
        rawInput: z.string().min(1).max(30_000),
        coerceScalarTypes: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.efficiencyHub) return fail('AgentEfficiencyHubStore is not initialized.')
        const res = await deps.efficiencyHub.repairMalformedJsonPayload(args)
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_efficiency_checkpoint_cursor',
    {
      title: 'Manage Resumable Sub-Goal Checkpoint & Batch Cursor Queue across interrupted sessions (#9)',
      description:
        'Create, advance, or resume a persistent batch cursor queue so interrupted multi-file or multi-record tasks resume at the exact nextPendingItem instead of restarting from item 0.',
      inputSchema: z.object({
        action: z.enum(['create', 'advance', 'resume', 'list']),
        queueId: z.string().max(120).optional(),
        title: z.string().max(240).optional(),
        agentId: z.string().max(120).optional(),
        items: z.array(z.string().max(300)).optional(),
        itemStatus: z.enum(['completed', 'failed', 'skipped']).optional(),
        resultSummary: z.string().max(500).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.efficiencyHub) return fail('AgentEfficiencyHubStore is not initialized.')
        const res = await deps.efficiencyHub.manageCheckpointCursorQueue(args)
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_efficiency_idempotency_guard',
    {
      title: 'Enforce Idempotency Guard & Side-Effect Deduplication across retries and handoffs (#10)',
      description:
        'Check, lock, or commit an idempotencyKey with canonical SHA-256 argument hash so retried or handed-off operations return the cached canonical outcome (deduplicatedReplay: true) instead of duplicating side effects.',
      inputSchema: z.object({
        action: z.enum(['check_or_lock', 'commit', 'list']),
        idempotencyKey: z.string().min(1).max(160),
        toolName: z.string().max(120).optional(),
        args: z.record(z.string(), z.unknown()).optional(),
        agentId: z.string().max(120).optional(),
        outcome: z.record(z.string(), z.unknown()).optional(),
        ttlSeconds: z.number().int().min(60).max(604_800).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
      async (args) => {
      try {
        if (!deps.efficiencyHub) return fail('AgentEfficiencyHubStore is not initialized.')
        const res = await deps.efficiencyHub.checkOrCommitIdempotencyGuard(args)
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  // ==========================================================================
  // DOJO MULTI-MODAL DATA INTAKE & AGENT DRIFT DETECTOR MCP TOOLS
  // ==========================================================================

  server.registerTool(
    'dojo_intake_grounder_commit',
    {
      title: 'Commit a Multi-Modal Context Grounder (image, PDF, or code snippet) from upload, camera, or clipboard into the Dojo',
      description:
        'Rejestruje wielomodalny artefakt uziemiający (obraz, dokument PDF lub snippet kodu) pobrany z pliku, kamery lub schowka wraz ze skrótem SHA-256 i wyekstrahowanymi faktami uziemiającymi dla bieżącego zadania Dojo.',
      inputSchema: z.object({
        title: z.string().min(2).max(200),
        modality: z.enum(['image', 'pdf', 'code_snippet']),
        sourceChannel: z.enum(['file_upload', 'camera_capture', 'clipboard_paste']),
        mimeType: z.string().max(120).optional(),
        fileName: z.string().max(180).optional(),
        rawContent: z.string().max(250_000).optional(),
        extractedGroundingText: z.string().max(20_000).optional(),
        structuredFacts: z.array(z.string().max(240)).optional(),
        languageOrFormat: z.string().max(80).optional(),
        pinnedToActiveContext: z.boolean().optional(),
        linkedRunId: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.dojoMultimodalDrift) return fail('DojoMultimodalDriftStore is not initialized.')
        const record = await deps.dojoMultimodalDrift.commitGrounder({
          ...args,
          createdBy: context.agent,
        })
        return okJson(record)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_intake_grounder_list',
    {
      title: 'List Multi-Modal Context Grounders available in the Dojo',
      description:
        'Zwraca listę wielomodalnych artefaktów uziemiających (obrazy, PDF-y, snippety kodu) wraz ze statusem przypięcia do aktywnego kontekstu Dojo i blokiem promptu uziemiającego.',
      inputSchema: z.object({
        modality: z.enum(['image', 'pdf', 'code_snippet']).optional(),
        sourceChannel: z.enum(['file_upload', 'camera_capture', 'clipboard_paste']).optional(),
        pinnedOnly: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.dojoMultimodalDrift) return fail('DojoMultimodalDriftStore is not initialized.')
        const grounders = deps.dojoMultimodalDrift.listGrounders(args)
        const compiled = deps.dojoMultimodalDrift.buildCompiledGrounderPromptBlock()
        return okJson({
          count: grounders.length,
          pinnedCount: compiled.includedGrounders.length,
          totalTokens: compiled.totalTokens,
          grounders: grounders.map((g) => ({
            id: g.id,
            title: g.title,
            modality: g.modality,
            sourceChannel: g.sourceChannel,
            fileName: g.fileName,
            sha256Hash: g.sha256Hash,
            structuredFacts: g.structuredFacts,
            estimatedTokenCount: g.estimatedTokenCount,
            pinnedToActiveContext: g.pinnedToActiveContext,
          })),
          compiledGrounderPromptBlock: compiled.promptBlock,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_intake_grounder_inject',
    {
      title: 'Compile and inject pinned Multi-Modal Context Grounders into a Dojo task prompt',
      description:
        'Kompiluje wybrane lub przypięte artefakty Multi-Modal Context Grounders (obrazy, PDF, snippety kodu) do ustrukturyzowanego bloku uziemiającego i łączy go z promptem zadania Dojo.',
      inputSchema: z.object({
        basePrompt: z.string().min(1).max(12_000),
        grounderIds: z.array(z.string().max(120)).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.dojoMultimodalDrift) return fail('DojoMultimodalDriftStore is not initialized.')
        const compiled = deps.dojoMultimodalDrift.buildCompiledGrounderPromptBlock(args.grounderIds)
        const groundedPrompt = compiled.promptBlock
          ? `${args.basePrompt.trim()}\n\n${compiled.promptBlock}`
          : args.basePrompt.trim()
        return okJson({
          includedCount: compiled.includedGrounders.length,
          totalGrounderTokens: compiled.totalTokens,
          includedGrounderIds: compiled.includedGrounders.map((g) => g.id),
          groundedPrompt,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_drift_detector_analyze',
    {
      title: 'Analyze real-time Dojo session inputs against initial system instructions to detect hallucination or task focus drift',
      description:
        'Analizuje wejścia sesji Dojo w czasie rzeczywistym względem początkowych instrukcji systemowych, celu zadania, dozwolonych grup narzędzi i przypiętych Multi-Modal Context Grounders, wykrywając halucynacje i utratę skupienia.',
      inputSchema: z.object({
        runId: z.string().max(120).optional(),
        initialSystemInstructions: z.string().max(10_000).optional(),
        initialTaskPrompt: z.string().max(8000).optional(),
        allowedToolGroups: z.array(z.string().max(60)).optional(),
        sessionInputs: z
          .array(
            z.object({
              stepIndex: z.number().int().optional(),
              role: z.enum(['agent', 'tool_call', 'user_input']).optional(),
              tool: z.string().max(120).optional().nullable(),
              content: z.string().min(1).max(4000),
            }),
          )
          .optional(),
        pinnedGrounderIds: z.array(z.string().max(120)).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.dojoMultimodalDrift) return fail('DojoMultimodalDriftStore is not initialized.')
        const report = await deps.dojoMultimodalDrift.analyzeSessionDrift(
          { runs: deps.runs, skills: deps.skills },
          args,
        )
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_drift_detector_report',
    {
      title: 'Get Dojo Agent Drift Detector overview and recent drift reports',
      description:
        'Zwraca podsumowanie detektora dryfu agenta w Dojo (wskaźniki zgodności z instrukcją początkową, wykryte halucynacje, utrata skupienia i historia sesji Re-Anchor).',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.dojoMultimodalDrift) return fail('DojoMultimodalDriftStore is not initialized.')
        const overview = await deps.dojoMultimodalDrift.getOverview({
          runs: deps.runs,
          skills: deps.skills,
        })
        return okJson({
          summaryStats: overview.summaryStats,
          latestDriftReport: overview.latestDriftReport,
          recentReportIds: overview.driftReports.map((r) => ({
            id: r.id,
            runId: r.runId,
            alignmentScorePct: r.alignmentScorePct,
            driftStatus: r.driftStatus,
            deviationsCount: r.detectedDeviations.length,
          })),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_drift_detector_reanchor',
    {
      title: 'Apply corrective re-anchoring directive for a flagged Dojo drift report',
      description:
        'Oznacza raport dryfu w Dojo jako skorygowany (Re-Anchored) i zwraca gotowy prompt naprawczy przywracający zgodność z początkową instrukcją systemową oraz Multi-Modal Context Grounders.',
      inputSchema: z.object({
        reportId: z.string().min(2).max(120),
        reanchoredRunId: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.dojoMultimodalDrift) return fail('DojoMultimodalDriftStore is not initialized.')
        const updated = await deps.dojoMultimodalDrift.markReportReanchored(args.reportId, args.reanchoredRunId)
        return okJson({
          reportId: updated.id,
          reanchoredAt: updated.reanchoredAt,
          reanchoredRunId: updated.reanchoredRunId,
          correctiveReanchorPrompt: updated.correctiveReanchorPrompt,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  // ==========================================================================
  // EPHEMERAL MEMORY SWEEPER & DOJO TASK PRIORITIZER (RL) MCP TOOLS
  // ==========================================================================

  server.registerTool(
    'ephemeral_memory_sweeper_scan',
    {
      title: 'Scan Workspace graph memory nodes for utility scores and idle-period archive candidates',
      description:
        'Analizuje węzły pamięci i grafu wiedzy (GraphStore + MemoryStore), obliczając wskaźnik użyteczności (0-100), status bezczynności systemu (idle) oraz potencjalną redukcję tokenów aktywnego okna kontekstowego.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.sweeperPrioritizer || !deps.graph) {
          return fail('SweeperAndPrioritizerStore or GraphStore is not initialized.')
        }
        const overview = await deps.sweeperPrioritizer.getSweeperOverview({
          memory: deps.memory,
          graph: deps.graph,
          runs: deps.runs,
          traces: deps.traces,
          goals: deps.goals,
        })
        return okJson({
          config: overview.config,
          systemIdleStatus: overview.systemIdleStatus,
          activeWindowStats: overview.activeWindowStats,
          lowUtilityCandidates: overview.evaluatedNodes
            .filter((n) => n.classification === 'low_utility_ephemeral')
            .map((n) => ({
              memoryKey: n.memoryKey,
              utilityScore: n.utilityScore,
              estimatedTokens: n.estimatedTokens,
              reason: n.archiveRecommendationReason,
            })),
          archivedCount: overview.archivedNodes.length,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'ephemeral_memory_sweeper_sweep',
    {
      title: 'Archive low-utility knowledge nodes from active graph memory during idle periods',
      description:
        'Wykonuje cykl Ephemeral Memory Sweeper (w trybie idle_auto_sweep, manual_sweep lub dry_run_scan), archiwizując węzły niskiej użyteczności do zimnego archiwum SHA-256 i odchudzając aktywne okno kontekstowe.',
      inputSchema: z.object({
        mode: z.enum(['idle_auto_sweep', 'manual_sweep', 'dry_run_scan']).optional(),
        targetMemoryKeys: z.array(z.string().max(180)).optional(),
        forceWhenBusy: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.sweeperPrioritizer || !deps.graph) {
          return fail('SweeperAndPrioritizerStore or GraphStore is not initialized.')
        }
        const result = await deps.sweeperPrioritizer.executeSweepCycle(
          {
            memory: deps.memory,
            graph: deps.graph,
            runs: deps.runs,
            traces: deps.traces,
            goals: deps.goals,
          },
          args,
        )
        return okJson({
          cycleLog: result.cycleLog,
          archivedKeys: result.archivedInCycle.map((a) => a.memoryKey),
          activeWindowStats: result.overview.activeWindowStats,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'ephemeral_memory_sweeper_restore',
    {
      title: 'Restore an archived knowledge node back into active graph memory',
      description:
        'Przywraca zarchiwizowany węzeł wiedzy wraz z jego krawędziami grafu z zimnego archiwum Ephemeral Memory Sweeper z powrotem do aktywnej pamięci roboczej.',
      inputSchema: z.object({
        archiveId: z.string().min(2).max(120),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.sweeperPrioritizer || !deps.graph) {
          return fail('SweeperAndPrioritizerStore or GraphStore is not initialized.')
        }
        const restored = await deps.sweeperPrioritizer.restoreArchivedNode(
          { memory: deps.memory, graph: deps.graph },
          args.archiveId,
        )
        return okJson(restored)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_task_prioritizer_evaluate',
    {
      title: 'Evaluate and rank Project Orchestrator workstreams and Dojo tasks using RL bottleneck-resolution feedback',
      description:
        'Oblicza priorytety zadań i strumieni Orkiestratora przy użyciu tablicy Q-learning (RL) z historycznych przebiegów Dojo, przypisując tagi wysokiego priorytetu zadaniom rozwiązującym wąskie gardła.',
      inputSchema: z.object({
        projectId: z.string().max(120).optional(),
        applyToStores: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.sweeperPrioritizer || !deps.dojoScheduler || !deps.tasks) {
          return fail('SweeperAndPrioritizerStore, DojoScheduleStore, or TaskStore is not initialized.')
        }
        const overview = await deps.sweeperPrioritizer.evaluateAndPrioritizeTasks(
          {
            orchestrator: deps.orchestrator,
            dojoScheduler: deps.dojoScheduler,
            tasks: deps.tasks,
            runs: deps.runs,
          },
          args,
        )
        return okJson({
          summaryStats: overview.summaryStats,
          qTable: overview.qTable,
          topPrioritizedQueue: overview.prioritizedQueue.slice(0, 10),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_task_prioritizer_record_rl_feedback',
    {
      title: 'Record Reinforcement Learning episode feedback from a Dojo run to update bottleneck-resolution Q-values',
      description:
        'Rejestruje sygnał nagrody RL (reward) z zakończonego przebiegu Dojo, aktualizując wartości Q-value dla archetypu zadania oraz przeliczając kolejkę priorytetów w Project Orchestrator.',
      inputSchema: z.object({
        runId: z.string().max(120).optional(),
        projectId: z.string().max(120).optional(),
        workstreamId: z.string().max(120).optional(),
        archetypeId: z.string().max(120).optional(),
        skillSlug: z.string().max(120).optional(),
        outcome: z.enum(['succeeded', 'failed']),
        bottleneckResolved: z.boolean(),
        downstreamUnblockedCount: z.number().int().min(0).max(20).optional(),
        tokensUsed: z.number().int().min(10).max(200_000).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.sweeperPrioritizer || !deps.dojoScheduler || !deps.tasks) {
          return fail('SweeperAndPrioritizerStore is not initialized.')
        }
        const res = await deps.sweeperPrioritizer.recordRlFeedbackEpisode(
          {
            orchestrator: deps.orchestrator,
            dojoScheduler: deps.dojoScheduler,
            tasks: deps.tasks,
            runs: deps.runs,
          },
          args,
        )
        return okJson({
          episode: res.episode,
          updatedArchetype: res.updatedArchetype,
          summaryStats: res.overview.summaryStats,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_task_prioritizer_apply',
    {
      title: 'Apply RL high-priority tags and elevate bottleneck-resolving tasks in Project Orchestrator',
      description:
        'Automatycznie przypisuje tagi wysokiego priorytetu RL (rl:high-priority-bottleneck-resolver) i podnosi priorytet (critical/high) strumieniom pracy w Orkiestratorze Projektów oraz zadaniom Dojo.',
      inputSchema: z.object({
        projectId: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.sweeperPrioritizer || !deps.dojoScheduler || !deps.tasks) {
          return fail('SweeperAndPrioritizerStore is not initialized.')
        }
        const overview = await deps.sweeperPrioritizer.evaluateAndPrioritizeTasks(
          {
            orchestrator: deps.orchestrator,
            dojoScheduler: deps.dojoScheduler,
            tasks: deps.tasks,
            runs: deps.runs,
          },
          { projectId: args.projectId, applyToStores: true },
        )
        return okJson({
          appliedCount: overview.prioritizedQueue.length,
          highPriorityTaggedTasksCount: overview.summaryStats.highPriorityTaggedTasksCount,
          elevatedWorkstreamsCount: overview.summaryStats.elevatedWorkstreamsCount,
          prioritizedQueue: overview.prioritizedQueue,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'auto_compliance_auditor_scan',
    {
      title: 'Run Dojo Auto-Compliance Auditor scan for security misconfigurations and outdated API usage patterns',
      description:
        'Skanuje aktywne konfiguracje agentów (reguły polityk, strumienie robocze Orkiestratora, skille i przebiegi Dojo) pod kątem błędów bezpieczeństwa (np. ALLOW na wysokim ryzyku, Lethal Trifecta) oraz przestarzałych wzorców API (np. GoogleGenerativeAI zamiast @google/genai, gemini-pro) i oznacza je do podświetlenia w widoku Approvals and Policies.',
      inputSchema: z.object({
        trigger: z.enum(['manual_scan', 'background_daemon', 'policy_change']).optional().default('manual_scan'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.complianceBrainstorming || !deps.policies) {
          return fail('ComplianceAndBrainstormingStore or PolicyStore is not initialized.')
        }
        const report = await deps.complianceBrainstorming.runComplianceScan(
          {
            policies: deps.policies,
            orchestrator: deps.orchestrator,
            runs: deps.runs,
            skills: deps.skills,
            tasks: deps.tasks,
          },
          args.trigger ?? 'manual_scan',
        )
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'auto_compliance_auditor_remediate',
    {
      title: 'Auto-remediate a security misconfiguration or outdated API compliance finding',
      description:
        'Automatycznie naprawia wykryte naruszenie zgodności (np. przywraca bramkę require_approval na regule polityki o wysokim ryzyku lub aktualizuje wzorzec API SDK) i zapisuje ślad audytowy remediacji.',
      inputSchema: z.object({
        findingId: z.string().min(2).max(120),
        note: z.string().max(500).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.complianceBrainstorming || !deps.policies) {
          return fail('ComplianceAndBrainstormingStore or PolicyStore is not initialized.')
        }
        const res = await deps.complianceBrainstorming.remediateFinding(
          {
            policies: deps.policies,
            orchestrator: deps.orchestrator,
            runs: deps.runs,
            skills: deps.skills,
            tasks: deps.tasks,
          },
          args.findingId,
          args.note,
        )
        return okJson({
          remediatedFinding: res.remediatedFinding,
          updatedPolicyRuleId: res.updatedPolicyRuleId,
          complianceScorePct: res.report.complianceScorePct,
          totalOpenCount: res.report.totalOpenCount,
          highlightedRuleIds: res.report.highlightedRuleIds,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'auto_compliance_auditor_status',
    {
      title: 'Get Dojo Auto-Compliance Auditor daemon status, compliance score, and highlighted policy rule IDs',
      description:
        'Zwraca aktualny raport Auto-Compliance Auditor wraz z konfiguracją procesu tła Dojo, listą wykrytych błędów bezpieczeństwa i przestarzałych wzorców API oraz identyfikatorami reguł podświetlonych w widoku Zgody i Polityki.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.complianceBrainstorming) {
          return fail('ComplianceAndBrainstormingStore is not initialized.')
        }
        const report = await deps.complianceBrainstorming.getComplianceReport()
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_brainstorming_list_boards',
    {
      title: 'List Agent Brainstorming free-form strategy canvas boards',
      description:
        'Zwraca listę tablic Agent Brainstorming zawierających karteczki strategii (Sticky Notes), strzałki zależności/kontraktów oraz ostatnio zserializowaną kolejkę zadań dla Project Orchestrator.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.complianceBrainstorming) {
          return fail('ComplianceAndBrainstormingStore is not initialized.')
        }
        const boards = await deps.complianceBrainstorming.listBoards()
        return okJson({ count: boards.length, boards })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_brainstorming_upsert_board',
    {
      title: 'Create or update an Agent Brainstorming canvas board with sticky notes and connecting arrows',
      description:
        'Tworzy lub aktualizuje tablicę burzy mózgów agentów ze swobodnymi karteczkami (Sticky Notes) oraz łączącymi je strzałkami przepływu strategii.',
      inputSchema: z.object({
        id: z.string().max(120).optional(),
        name: z.string().min(2).max(180),
        description: z.string().max(600).optional(),
        targetProjectId: z.string().max(120).nullable().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.complianceBrainstorming) {
          return fail('ComplianceAndBrainstormingStore is not initialized.')
        }
        const board = await deps.complianceBrainstorming.upsertBoard(args)
        return okJson({ board })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_brainstorming_serialize_to_orchestrator',
    {
      title: 'Serialize an Agent Brainstorming sticky-note & arrow canvas into a task queue for the Project Orchestrator',
      description:
        'Sortuje topologicznie karteczki (Sticky Notes) i strzałki połączeń na kanwie Agent Brainstorming w fale wykonawcze, tworzy lub aktualizuje projekt i strumienie robocze w Project Orchestrator, publikuje kontrakty handoff i rejestruje uporządkowaną kolejkę zadań.',
      inputSchema: z.object({
        boardId: z.string().min(2).max(120),
        targetProjectId: z.string().max(120).nullable().optional(),
        projectName: z.string().max(180).optional(),
        createNewProject: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.complianceBrainstorming) {
          return fail('ComplianceAndBrainstormingStore is not initialized.')
        }
        const result = await deps.complianceBrainstorming.serializeBoardToOrchestrator(
          {
            orchestrator: deps.orchestrator,
            tasks: deps.tasks,
          },
          args.boardId,
          {
            targetProjectId: args.targetProjectId,
            projectName: args.projectName,
            createNewProject: args.createNewProject,
          },
        )
        return okJson({
          projectId: result.projectId,
          projectName: result.projectName,
          wavesCount: result.wavesCount,
          createdWorkstreamsCount: result.createdWorkstreamsCount,
          createdContractsCount: result.createdContractsCount,
          createdTasksCount: result.createdTasksCount,
          serializedQueue: result.serializedQueue,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_shared_env_bootstrap',
    {
      title: 'Bootstrap unified shared MCP environment manifest, readiness checks, active Blackboard facts, and Role Bundles',
      description:
        'Zwraca kompletny manifest wspólnego środowiska agentów (SharedEnvironmentBootstrapManifest z odciskiem SHA-256), adresy połączeń Streamable HTTP /mcp, stan gotowości magazynów, podsumowanie tablicy Blackboard, aktywne blokady semantyczne oraz gotowe pakiety narzędzi i skilli (Role Bundles).',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.coordinationHub || !deps.policies) {
          return fail('AgentCoordinationAndEnvHubStore or PolicyStore is not initialized.')
        }
        const overview = await deps.coordinationHub.buildOverview({
          skills: deps.skills,
          memory: deps.memory,
          orchestrator: deps.orchestrator,
          policies: deps.policies,
          tasks: deps.tasks,
        })
        return okJson(overview)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_blackboard_upsert',
    {
      title: 'Publish or update a shared fact, contract, or hypothesis on the Multi-Agent Blackboard',
      description:
        'Publikuje lub aktualizuje współdzielony slot wiedzy na tablicy koordynacyjnej Blackboard (status: hypothesis | in_progress | verified | blocked) i automatycznie synchronizuje go ze wspólną pamięcią MCP.',
      inputSchema: z.object({
        key: z.string().min(2).max(160),
        namespace: z.string().max(80).optional(),
        title: z.string().min(2).max(200),
        summary: z.string().min(2).max(1200),
        structuredPayload: z.record(z.string(), z.unknown()).optional(),
        status: z.enum(['hypothesis', 'in_progress', 'verified', 'blocked']).optional(),
        ownerAgentId: z.string().min(2).max(80),
        ownerRole: z.string().max(120).optional(),
        subscriberAgentIds: z.array(z.string().max(80)).max(25).optional(),
        confidencePct: z.number().min(0).max(100).optional(),
        evidenceRefs: z.array(z.string().max(240)).max(25).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const slot = await deps.coordinationHub.upsertBlackboardSlot({ memory: deps.memory }, args)
        return okJson({ slot })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_blackboard_query',
    {
      title: 'Query shared facts, verified contracts, and active hypotheses from the Multi-Agent Blackboard',
      description:
        'Przeszukuje tablicę koordynacyjną Blackboard po przestrzeni nazw (namespace), statusie weryfikacji lub frazie tekstowej.',
      inputSchema: z.object({
        namespace: z.string().max(80).optional(),
        status: z.enum(['hypothesis', 'in_progress', 'verified', 'blocked']).optional(),
        query: z.string().max(200).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const slots = await deps.coordinationHub.queryBlackboardSlots(args)
        return okJson({ count: slots.length, slots })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_semantic_lock_acquire',
    {
      title: 'Acquire a distributed semantic intent lock on a code symbol, API contract, or database schema',
      description:
        'Rezerwuje rozproszoną blokadę intencji na logicznym zasobie (np. symbol:buildMcpServerInstance, api:POST /api/orders, db:schema_v2) z czasem ważności TTL i kolejką oczekujących agentów.',
      inputSchema: z.object({
        resourceKey: z.string().min(2).max(180),
        resourceKind: z
          .enum(['api_contract', 'db_schema', 'code_symbol', 'shared_skill', 'deployment_slot'])
          .optional(),
        holderAgentId: z.string().min(2).max(80),
        holderRole: z.string().max(120).optional(),
        intentDescription: z.string().min(2).max(400),
        relatedPaths: z.array(z.string().max(240)).max(20).optional(),
        ttlMinutes: z.number().int().min(1).max(180).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const outcome = await deps.coordinationHub.acquireSemanticLock(args)
        return okJson(outcome)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_semantic_lock_release',
    {
      title: 'Release a distributed semantic intent lock and promote the next waiting agent',
      description:
        'Zwalnia blokadę semantyczną na zasobie i automatycznie przekazuje ją pierwszemu oczekującemu agentowi w kolejce waitingAgentIds.',
      inputSchema: z.object({
        lockIdOrKey: z.string().min(2).max(180),
        agentId: z.string().max(80).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const outcome = await deps.coordinationHub.releaseSemanticLock(args)
        return okJson(outcome)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_consensus_propose',
    {
      title: 'Open a multi-agent Consensus RFC proposal for architectural or contract arbitration',
      description:
        'Tworzy propozycję konsensusu wieloagentowego (RFC) z wariantami technicznymi i progiem kworum do głosowania przez zespół agentów.',
      inputSchema: z.object({
        title: z.string().min(3).max(200),
        category: z
          .enum(['architecture_contract', 'schema_migration', 'tool_bundle_change', 'conflict_resolution'])
          .optional(),
        problemStatement: z.string().min(4).max(1500),
        proposerAgentId: z.string().min(2).max(80),
        targetProjectId: z.string().max(120).nullable().optional(),
        quorumThresholdPct: z.number().min(50).max(100).optional(),
        requiredVotersCount: z.number().int().min(2).max(10).optional(),
        options: z
          .array(
            z.object({
              id: z.string().max(60).optional(),
              label: z.string().min(2).max(200),
              technicalSummary: z.string().min(2).max(600),
            }),
          )
          .max(6)
          .optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const proposal = await deps.coordinationHub.createConsensusProposal(args)
        return okJson({ proposal })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_consensus_vote',
    {
      title: 'Cast a weighted agent vote on a multi-agent Consensus RFC proposal',
      description:
        'Rejestruje ważony głos agenta (approve | reject | abstain_with_caveat) wraz z uzasadnieniem i automatycznie przelicza status kworum oraz werdykt.',
      inputSchema: z.object({
        proposalId: z.string().min(2).max(120),
        agentId: z.string().min(2).max(80),
        agentRole: z.string().max(120).optional(),
        choice: z.enum(['approve', 'reject', 'abstain_with_caveat']),
        selectedOptionId: z.string().max(80).optional(),
        weight: z.number().min(0.1).max(5).optional(),
        rationale: z.string().min(2).max(600),
        evidenceRef: z.string().max(240).nullable().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const proposal = await deps.coordinationHub.castConsensusVote(args)
        return okJson({ proposal })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_bundle_list',
    {
      title: 'List curated Role-Based Tool & Skill Capability Bundles for rapid agent onboarding',
      description:
        'Zwraca listę gotowych pakietów narzędzi MCP i skilli (Role Bundles) wraz z szacowanym kosztem tokenów schematu i listą kontrolną gotowości.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const bundles = await deps.coordinationHub.listCapabilityBundles()
        return okJson({ count: bundles.length, bundles })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_bundle_assemble',
    {
      title: 'Assemble or update a Role-Based Tool & Skill Capability Bundle',
      description:
        'Tworzy lub aktualizuje spakowany zestaw grup narzędzi MCP, przypiętych narzędzi, skilli oraz przestrzeni pamięci dla wybranej roli agenta.',
      inputSchema: z.object({
        slug: z.string().max(100).optional(),
        name: z.string().min(2).max(180),
        targetRole: z.string().min(2).max(140),
        description: z.string().min(2).max(800),
        toolGroups: z.array(z.string().max(80)).min(1).max(30),
        pinnedTools: z.array(z.string().max(100)).max(30).optional(),
        skillSlugs: z.array(z.string().max(120)).max(20).optional(),
        memoryNamespacePrefix: z.string().max(100).optional(),
        recommendedMcpProfile: z
          .enum(['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'])
          .optional(),
        readinessChecklist: z.array(z.string().max(240)).max(15).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const bundle = await deps.coordinationHub.assembleCapabilityBundle(args)
        return okJson({ bundle })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_bundle_match_task',
    {
      title: 'Match a task objective to the optimal Role-Based Tool & Skill Capability Bundle',
      description:
        'Analizuje opis zadania i automatycznie dobiera najlepszy pakiet narzędzi MCP, skilli oraz kluczy Blackboard z uzasadnieniem.',
      inputSchema: z.object({
        taskObjective: z.string().min(3).max(1000),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const match = await deps.coordinationHub.matchBundleForTask(
          { skills: deps.skills },
          args.taskObjective,
        )
        return okJson(match)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_presence_heartbeat',
    {
      title: 'Register or update live agent presence, mounted tools/skills, and context window load in the shared environment',
      description:
        'Rejestruje lub aktualizuje obecność agenta (heartbeat) we wspólnym środowisku MCP: status (idle | busy | awaiting_handoff | offline), aktywny pakiet roli, zamontowane grupy narzędzi i skille oraz procent zajętości okna kontekstu.',
      inputSchema: z.object({
        agentId: z.string().min(2).max(80),
        agentName: z.string().max(120).optional(),
        role: z.string().max(140).optional(),
        status: z.enum(['idle', 'busy', 'awaiting_handoff', 'offline']).optional(),
        activeBundleSlug: z.string().max(100).optional(),
        mountedToolGroups: z.array(z.string().max(80)).max(35).optional(),
        mountedSkillSlugs: z.array(z.string().max(120)).max(25).optional(),
        contextWindowUtilizationPct: z.number().min(0).max(100).optional(),
        currentTaskSummary: z.string().max(400).nullable().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const node = await deps.coordinationHub.registerAgentPresence(args)
        return okJson({ node })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_task_auction_delegate',
    {
      title: 'Run a capability-scored multi-agent task auction and auto-delegate to the best available agent',
      description:
        'Przeprowadza aukcję zadania pomiędzy wszystkimi zarejestrowanymi agentami we wspólnym środowisku na podstawie pokrycia grup narzędzi MCP, skilli, wolnego okna kontekstu oraz dostępności, przypisuje zadanie zwycięskiemu agentowi i publikuje delegację na tablicy Blackboard.',
      inputSchema: z.object({
        taskTitle: z.string().min(3).max(200),
        taskObjective: z.string().min(4).max(1200),
        requiredToolGroups: z.array(z.string().max(80)).max(25).optional(),
        requiredSkillSlugs: z.array(z.string().max(120)).max(20).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const auction = await deps.coordinationHub.auctionTaskToBestAgent(
          { memory: deps.memory, skills: deps.skills },
          args,
        )
        return okJson(auction)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_playbook_list',
    {
      title: 'List shared composite Tool-Skill Playbooks for multi-step agent execution',
      description:
        'Zwraca katalog współdzielonych potoków narzędziowo-skillowych (Playbooks), które definiują sprawdzone sekwencje wywołań narzędzi MCP, skilli i zapisów na tablicy Blackboard.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const playbooks = await deps.coordinationHub.listPlaybooks()
        return okJson({ count: playbooks.length, playbooks })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_playbook_compose',
    {
      title: 'Compose or update a shared composite Tool-Skill Playbook for the multi-agent team',
      description:
        'Tworzy lub aktualizuje współdzielony potok narzędziowo-skillowy (Playbook) łączący uporządkowane kroki wywołań narzędzi MCP, skille oraz punkty kontrolne na tablicy Blackboard.',
      inputSchema: z.object({
        slug: z.string().max(100).optional(),
        name: z.string().min(2).max(180),
        category: z
          .enum(['coordination', 'security_audit', 'fullstack_delivery', 'knowledge_synthesis'])
          .optional(),
        description: z.string().min(2).max(1000),
        targetRole: z.string().min(2).max(140),
        requiredToolGroups: z.array(z.string().max(80)).min(1).max(25),
        requiredSkillSlugs: z.array(z.string().max(120)).max(20).optional(),
        steps: z
          .array(
            z.object({
              title: z.string().min(2).max(160),
              toolName: z.string().min(2).max(120),
              skillSlug: z.string().max(120).nullable().optional(),
              purpose: z.string().min(2).max(400),
              blackboardOutputKey: z.string().max(160).nullable().optional(),
            }),
          )
          .min(1)
          .max(15),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const playbook = await deps.coordinationHub.composePlaybook(args)
        return okJson({ playbook })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_handoff_capsule_create',
    {
      title: 'Create a SHA-256 Zero-Loss Context Handoff Capsule between agents with automatic semantic lock transfer',
      description:
        'Tworzy kryptograficznie podpisaną skrótem SHA-256 kapsułę przekazania kontekstu pracy (Handoff Capsule) od jednego agenta do drugiego, automatycznie transferuje aktywne blokady semantyczne i zapisuje kapsułę we wspólnej pamięci MCP.',
      inputSchema: z.object({
        fromAgentId: z.string().min(2).max(80),
        fromAgentRole: z.string().max(120).optional(),
        toAgentId: z.string().min(2).max(80),
        toAgentRole: z.string().max(120).optional(),
        taskTitle: z.string().min(2).max(200),
        executiveSummary: z.string().min(4).max(2000),
        completedDeliverables: z.array(z.string().max(240)).max(25).optional(),
        touchedFiles: z.array(z.string().max(240)).max(35).optional(),
        activeBlackboardKeys: z.array(z.string().max(160)).max(25).optional(),
        transferSemanticLocks: z.boolean().optional(),
        recommendedBundleSlug: z.string().max(100).optional(),
        pinnedSkillSlugs: z.array(z.string().max(120)).max(20).optional(),
        nextStepChecklist: z.array(z.string().max(240)).max(20).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const capsule = await deps.coordinationHub.createHandoffCapsule({ memory: deps.memory }, args)
        return okJson({ capsule })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_env_dependency_doctor',
    {
      title: 'Audit shared environment Role Bundles and Playbooks for missing skills/dependencies and optionally auto-provision them',
      description:
        'Skanuje wszystkie pakiety ról, potoki Playbooks oraz obecność agentów we wspólnym środowisku pod kątem brakujących skilli w SkillStore, nieznanych grup narzędzi lub przeciążenia okna kontekstu; przy autoProvisionMissing=true automatycznie generuje i instaluje brakujące skille SKILL.md.',
      inputSchema: z.object({
        autoProvisionMissing: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const report = await deps.coordinationHub.runEnvironmentDependencyDoctor(
          { skills: deps.skills, memory: deps.memory },
          { autoProvisionMissing: args.autoProvisionMissing },
        )
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_universal_registry_register',
    {
      title: 'Register or update a global skill or tool definition in the MCP Universal Registry with automatic versioning and DAG dependency tracking',
      description:
        'Rejestruje lub aktualizuje definicję skilla lub narzędzia w globalnym MCP Universal Registry z automatycznym wersjonowaniem semantycznym (semver + v1/v2), śledzeniem zależności (requiresSkills, requiresTools) i synchronizacją do SkillStore.',
      inputSchema: z.object({
        slug: z.string().max(100).optional(),
        name: z.string().min(2).max(160),
        artifactKind: z.enum(['skill', 'tool_definition']).optional(),
        category: z
          .enum(['coordination', 'security_governance', 'code_synthesis', 'memory_rag', 'evaluation_qa'])
          .optional(),
        description: z.string().min(4).max(1000),
        instructions: z.string().min(10).max(50_000),
        authorAgentId: z.string().min(2).max(80).optional(),
        semver: z.string().max(32).optional(),
        changelog: z.string().max(400).optional(),
        requiresSkills: z.array(z.string().max(100)).max(25).optional(),
        requiresTools: z.array(z.string().max(120)).max(30).optional(),
        requiredToolGroups: z.array(z.string().max(80)).max(25).optional(),
        pinnedMcpTools: z.array(z.string().max(120)).max(30).optional(),
        tags: z.array(z.string().max(60)).max(20).optional(),
        syncToSkillStore: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const entry = await deps.coordinationHub.registerUniversalSkill(
          { skills: deps.skills, memory: deps.memory },
          {
            ...args,
            authorAgentId: args.authorAgentId ?? context.agent ?? 'mcp-agent',
          },
        )
        return okJson({ entry })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_universal_registry_query',
    {
      title: 'Query and rank global skills in the MCP Universal Registry by usage-based effectiveness score',
      description:
        'Wyszukuje skille i narzędzia w MCP Universal Registry posortowane malejąco według rankingu skuteczności użycia (effectivenessRankScore), pozwalając agentom błyskawicznie znaleźć najbardziej niezawodne i oszczędne narzędzia.',
      inputSchema: z.object({
        query: z.string().max(200).optional(),
        category: z
          .enum(['coordination', 'security_governance', 'code_synthesis', 'memory_rag', 'evaluation_qa'])
          .optional(),
        requiredToolGroup: z.string().max(80).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const entries = await deps.coordinationHub.listUniversalRegistrySkills(args)
        return okJson({ count: entries.length, entries })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_universal_registry_resolve_deps',
    {
      title: 'Resolve the transitive DAG dependency tree of a skill in the MCP Universal Registry and optionally auto-install all required skills',
      description:
        'Oblicza pełne drzewo zależności (requiresSkills) w porządku topologicznym (installOrder), wykrywa ewentualne cykle i przy autoInstallToSkillStore=true automatycznie instaluje wszystkie wymagane skille w SkillStore.',
      inputSchema: z.object({
        slug: z.string().min(2).max(100),
        autoInstallToSkillStore: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const resolution = await deps.coordinationHub.resolveUniversalSkillDependencies(
          { skills: deps.skills },
          args,
        )
        return okJson(resolution)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_universal_registry_record_usage',
    {
      title: 'Record skill execution telemetry in the MCP Universal Registry to update usage-based effectiveness ranking',
      description:
        'Rejestruje wynik użycia skilla (succeeded, latencyMs, tokensSaved), przeliczając wskaźnik niezawodności oraz ranking skuteczności (effectivenessRankScore) dla całego roju agentów.',
      inputSchema: z.object({
        slug: z.string().min(2).max(100),
        succeeded: z.boolean(),
        latencyMs: z.number().min(0).max(300_000).optional(),
        tokensSaved: z.number().min(0).max(200_000).optional(),
        agentId: z.string().max(80).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const entry = await deps.coordinationHub.recordUniversalSkillUsage({
          ...args,
          agentId: args.agentId ?? context.agent,
        })
        return okJson({ entry })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_universal_registry_pull',
    {
      title: 'Pull a verified skill or tool definition and its transitive DAG dependencies from the MCP Universal Registry into a team agent profile',
      description:
        'Pobiera zweryfikowany skill lub definicję narzędzia z MCP Universal Registry wraz z pełnym drzewem zależności (requiresSkills + requiredToolGroups), instaluje je w SkillStore, montuje bezpośrednio na profilu obecności wskazanego agenta (mountedSkillSlugs / mountedToolGroups) i wystawia pokwitowanie SHA-256 (AgentSkillPullReceipt).',
      inputSchema: z.object({
        slug: z.string().min(2).max(100),
        targetAgentId: z.string().min(2).max(80).optional(),
        targetAgentRole: z.string().max(120).optional(),
        includeTransitiveDeps: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const res = await deps.coordinationHub.pullUniversalSkillToAgent(
          { skills: deps.skills, memory: deps.memory },
          {
            slug: args.slug,
            targetAgentId: args.targetAgentId ?? context.agent ?? 'coding-agent-alpha',
            targetAgentRole: args.targetAgentRole,
            includeTransitiveDeps: args.includeTransitiveDeps,
          },
        )
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_universal_registry_verify',
    {
      title: 'Peer-verify or promote a skill/tool in the MCP Universal Registry to Gold Standard',
      description:
        'Pozwala agentowi z zespołu zweryfikować (peer_verified lub gold_standard) skill lub narzędzie opublikowane przez innego agenta, zapisując ślad audytowy verifiedByAgents i podnosząc jego ranking w roju.',
      inputSchema: z.object({
        slug: z.string().min(2).max(100),
        verifierAgentId: z.string().min(2).max(80).optional(),
        status: z.enum(['peer_verified', 'gold_standard']).optional(),
        verificationNote: z.string().max(500).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const entry = await deps.coordinationHub.verifyUniversalRegistrySkill({
          slug: args.slug,
          verifierAgentId: args.verifierAgentId ?? context.agent ?? 'security-auditor-gamma',
          status: args.status,
          verificationNote: args.verificationNote,
        })
        return okJson({ entry })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_shared_env_pack_assemble',
    {
      title: 'Assemble a Shared Team Environment Pack bundling verified Universal Registry skills, transitive DAG dependencies, MCP tool groups, and Blackboard keys for a multi-agent team',
      description:
        'Tworzy kompletny pakiet wspólnego środowiska zespołu (SharedTeamEnvironmentPack): rozwiązuje wszystkie przechodnie zależności DAG skilli, kompletuje grupy narzędzi MCP, generuje gotowy profil połączenia MCP (Cursor/Claude Code) i automatycznie montuje skille na wskazanych agentach zespołu.',
      inputSchema: z.object({
        slug: z.string().max(100).optional(),
        title: z.string().min(3).max(180),
        description: z.string().min(4).max(1000),
        targetTeamRoles: z.array(z.string().max(100)).max(20).optional(),
        rootSkillSlugs: z.array(z.string().min(2).max(100)).min(1).max(30),
        pinnedToolNames: z.array(z.string().max(120)).max(40).optional(),
        sharedBlackboardKeys: z.array(z.string().max(180)).max(30).optional(),
        mcpProfileId: z.string().max(60).optional(),
        targetAgentIds: z.array(z.string().max(80)).max(20).optional(),
        createdByAgent: z.string().max(80).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const pack = await deps.coordinationHub.assembleSharedTeamEnvironmentPack(
          { skills: deps.skills },
          {
            ...args,
            createdByAgent: args.createdByAgent ?? context.agent ?? 'architect-beta',
          },
        )
        return okJson({ pack })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_shared_env_pack_list',
    {
      title: 'List all assembled Shared Team Environment Packs for multi-agent teams',
      description:
        'Zwraca listę gotowych pakietów wspólnego środowiska zespołu (SharedTeamEnvironmentPack) wraz z rozwiązanym drzewem skilli DAG, grupami narzędzi MCP i konfiguracją połączenia.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const packs = await deps.coordinationHub.listSharedTeamEnvironmentPacks()
        return okJson({ count: packs.length, packs })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_swarm_help_request',
    {
      title: 'Broadcast a Cross-Agent Swarm Help or Peer-Review Request with automatic specialist matching',
      description:
        'Publikuje zgłoszenie blokady lub prośbę o peer-review do roju agentów i automatycznie dopasowuje najlepiej wykwalifikowanego dostępnego agenta z Live Agent Presence Registry.',
      inputSchema: z.object({
        requesterAgentId: z.string().min(2).max(80).optional(),
        requesterRole: z.string().max(120).optional(),
        title: z.string().min(3).max(200),
        category: z
          .enum(['code_review', 'security_verification', 'tool_troubleshooting', 'architecture_unblock'])
          .optional(),
        urgency: z.enum(['normal', 'high', 'critical']).optional(),
        problemDescription: z.string().min(4).max(2000),
        blockedResourceKey: z.string().max(180).nullable().optional(),
        requiredSkills: z.array(z.string().max(100)).max(20).optional(),
        requiredToolGroups: z.array(z.string().max(80)).max(20).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const helpRequest = await deps.coordinationHub.createSwarmHelpRequest({
          ...args,
          requesterAgentId: args.requesterAgentId ?? context.agent ?? 'mcp-agent',
        })
        return okJson({ helpRequest })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_swarm_help_resolve',
    {
      title: 'Resolve a Cross-Agent Swarm Help Request and publish the verified unblock artifact to the Shared Blackboard',
      description:
        'Zamyka zgłoszenie pomocy w roju agentów i automatycznie publikuje zweryfikowane rozwiązanie na wspólnej tablicy Blackboard (shared/swarm-unblocks/<id>).',
      inputSchema: z.object({
        requestId: z.string().min(2).max(100),
        resolvedByAgentId: z.string().min(2).max(80).optional(),
        resolutionSummary: z.string().min(4).max(2000),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const helpRequest = await deps.coordinationHub.resolveSwarmHelpRequest(
          { memory: deps.memory },
          {
            requestId: args.requestId,
            resolvedByAgentId: args.resolvedByAgentId ?? context.agent ?? 'swarm-helper',
            resolutionSummary: args.resolutionSummary,
          },
        )
        return okJson({ helpRequest })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_swarm_toolbelt_federate',
    {
      title: 'Federate and synchronize verified skills, DAG dependencies, and MCP tool groups across all squad agents',
      description:
        'Skanuje profil obecności agentów zespołu i automatycznie wyrównuje ich pasy narzędziowe (mountedSkillSlugs / mountedToolGroups), instalując brakujące skille z MCP Universal Registry wraz z drzewem zależności DAG i wystawiając pokwitowanie SHA-256 na tablicy Blackboard.',
      inputSchema: z.object({
        initiatorAgentId: z.string().max(80).optional(),
        targetAgentIds: z.array(z.string().max(80)).max(25).optional(),
        onlyGoldStandard: z.boolean().optional(),
        extraSkillSlugs: z.array(z.string().max(100)).max(25).optional(),
        extraToolGroups: z.array(z.string().max(80)).max(25).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const receipt = await deps.coordinationHub.federateSwarmToolbelt(
          { skills: deps.skills, memory: deps.memory },
          {
            initiatorAgentId: args.initiatorAgentId ?? context.agent ?? 'architect-alpha',
            targetAgentIds: args.targetAgentIds,
            onlyGoldStandard: args.onlyGoldStandard,
            extraSkillSlugs: args.extraSkillSlugs,
            extraToolGroups: args.extraToolGroups,
          },
        )
        return okJson({ receipt })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_skill_suggestion_analyze',
    {
      title: 'Analyze Dojo task description and suggest relevant unutilized MCP tools and skills from Universal Registry',
      description:
        'Analizuje opis aktualnego zadania w Poligonie Dojo pod kątem intencji i domen, porównuje go z narzędziami już wykorzystanymi przez agenta (RunStore/TraceStore) i sugeruje najbardziej trafne, niewykorzystane jeszcze narzędzia MCP oraz skille z Universal Registry wraz z prognozowanym wzrostem skuteczności (estimatedSuccessRateLiftPct) i gotowym patchem konfiguracji Dojo.',
      inputSchema: z.object({
        taskDescription: z.string().min(4).max(8000),
        agentId: z.string().max(80).optional(),
        currentRunId: z.string().max(120).nullable().optional(),
        currentSkillSlug: z.string().max(120).nullable().optional(),
        currentAllowedToolGroups: z.array(z.string().max(80)).max(30).optional(),
        alreadyUtilizedTools: z.array(z.string().max(120)).max(60).optional(),
        limit: z.number().int().min(1).max(15).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const report = await deps.coordinationHub.suggestDojoSkillsAndToolsFromRegistry(
          {
            runs: deps.runs,
            traces: deps.traces,
            skills: deps.skills,
          },
          {
            ...args,
            agentId: args.agentId ?? context.agent ?? 'dojo-runner',
          },
        )
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_skill_suggestion_apply',
    {
      title: 'Adopt and pull suggested Universal Registry skills and unutilized MCP tools into the Dojo task and agent profile',
      description:
        'Pobiera sugerowany skill (wraz z zależnościami DAG) z Universal Registry do SkillStore oraz na profil obecności agenta, uzupełnia brakujące grupy narzędzi MCP i wstrzykuje dyrektywę wykonawczą z niewykorzystanymi narzędziami do promptu zadania Dojo, zwracając pokwitowanie SHA-256.',
      inputSchema: z.object({
        taskDescription: z.string().min(4).max(8000),
        targetAgentId: z.string().max(80).optional(),
        skillSlug: z.string().max(120).nullable().optional(),
        toolNames: z.array(z.string().max(120)).max(25).optional(),
        currentAllowedToolGroups: z.array(z.string().max(80)).max(30).optional(),
        injectDirectiveIntoPrompt: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const receipt = await deps.coordinationHub.applyDojoSkillSuggestion(
          {
            skills: deps.skills,
            memory: deps.memory,
            runs: deps.runs,
            traces: deps.traces,
          },
          {
            ...args,
            targetAgentId: args.targetAgentId ?? context.agent ?? 'dojo-runner',
          },
        )
        return okJson({ receipt })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_state_sync_status',
    {
      title: 'Inspect cross-tab BroadcastChannel & multi-instance Agent State Sync status, monotonic revision, and SHA-256 state vector',
      description:
        'Zwraca aktualny stan usługi Agent State Sync monitorującej współdzieloną pamięć MCP, polityki oraz skille pomiędzy kartami przeglądarki (BroadcastChannel mcp_aio_agent_state_sync_v1) i aktywnymi sesjami agentów, w tym monotonicRevision, skrót stateVectorSha256, subskrypcje sesji oraz deltę zdarzeń od wskazanej rewizji.',
      inputSchema: z.object({
        sinceRevision: z.number().int().min(0).optional(),
        limit: z.number().int().min(1).max(80).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const report = await deps.coordinationHub.getAgentStateSyncStatus(
          {
            policies: deps.policies,
            skills: deps.skills,
            memory: deps.memory,
          },
          args,
        )
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_state_sync_broadcast',
    {
      title: 'Broadcast a policy, skill, or shared MCP memory mutation across all active agent sessions and browser tabs via Agent State Sync',
      description:
        'Rejestruje i natychmiast rozgłasza zmianę stanu (policy | skill | shared_memory | blackboard | universal_registry | agent_session) do wszystkich aktywnych sesji agentów i otwartych kart przeglądarki (BroadcastChannel + SSE), podbijając monotoniczną rewizję i aktualizując snapshoty polityk oraz skilli we wszystkich sesjach.',
      inputSchema: z.object({
        domain: z.enum([
          'policy',
          'skill',
          'shared_memory',
          'blackboard',
          'universal_registry',
          'agent_session',
        ]),
        action: z.string().min(2).max(120),
        entityKey: z.string().min(1).max(180),
        summary: z.string().max(600).optional(),
        originTabId: z.string().max(100).optional(),
        originActor: z.string().max(100).optional(),
        payload: z.record(z.string(), z.unknown()).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const outcome = await deps.coordinationHub.recordAgentStateSyncEvent(
          {
            policies: deps.policies,
            skills: deps.skills,
            memory: deps.memory,
          },
          {
            ...args,
            originActor: args.originActor ?? context.agent ?? 'mcp-agent',
            originTabId: args.originTabId ?? `tab_mcp_${context.sessionId.slice(0, 8)}`,
          },
        )
        return okJson(outcome)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_state_sync_session_reconcile',
    {
      title: 'Reconcile an active agent session or browser tab instance with the latest shared MCP policies, skills, and memory state vector',
      description:
        'Synchronizuje sesję agenta lub instancję karty przeglądarki (tabInstanceId) z najnowszą rewizją stanu MCP, zwracając deltę pominiętych zdarzeń (deltaEvents) oraz zaktualizowaną subskrypcję sesji z bieżącymi politykami i skillami.',
      inputSchema: z.object({
        sessionId: z.string().min(2).max(120),
        agentId: z.string().max(80).optional(),
        agentRole: z.string().max(140).optional(),
        tabInstanceId: z.string().min(2).max(120),
        sinceRevision: z.number().int().min(0).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const result = await deps.coordinationHub.syncAgentSessionWithSharedState(
          {
            policies: deps.policies,
            skills: deps.skills,
            memory: deps.memory,
          },
          {
            ...args,
            agentId: args.agentId ?? context.agent ?? 'dojo-active-agent',
          },
        )
        return okJson(result)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'persona_modeler_list',
    {
      title: 'List Agent Persona Modeler YAML behavioral archetypes and Dojo system-prompt injection telemetry',
      description:
        'Zwraca listę archetypów behawioralnych zdefiniowanych w szablonach YAML (np. Conservative Debugger, Creative Prototyper), aktywną domyślną personę wstrzykiwaną automatycznie do sesji Dojo oraz historię wstrzyknięć.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.coordinationHub) return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        const report = await deps.coordinationHub.getPersonaModelerReport()
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'persona_modeler_upsert_yaml',
    {
      title: 'Define or update an Agent Persona behavioral archetype from a YAML template and compile its Dojo system-prompt modifier',
      description:
        'Parsuje i waliduje szablon YAML archetypu behawioralnego (archetype_name, role_directive, risk_tolerance, verification_policy, core_directives, forbidden_behaviors), kompiluje modyfikator system-promptu SHA-256 i opcjonalnie ustawia go jako domyślny auto-inject dla nowych sesji Dojo.',
      inputSchema: z.object({
        yamlTemplate: z.string().min(20).max(20_000),
        slug: z.string().max(120).optional(),
        autoInjectInDojo: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        const persona = await deps.coordinationHub.upsertPersonaFromYaml(args)
        return okJson({ persona })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_plugin_scaffold_templates',
    {
      title: 'List standardized TypeScript MCP Plugin Scaffolder templates for creating new team MCP servers',
      description:
        'Zwraca katalog szablonów TypeScript MCP Plugin Scaffolder (stdio-tool-server, streamable-http-microservice, workspace-security-scanner, stateful-sqlite-memory-plugin, external-rest-api-wrapper) z domyślnymi narzędziami i konfiguracją Mostka MCP.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.coordinationHub) return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        const templates = deps.coordinationHub.listMcpPluginScaffoldTemplates()
        return okJson({ templates })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_plugin_scaffold_generate',
    {
      title: 'Generate standardized TypeScript boilerplate for a new MCP server plugin based on a selected template',
      description:
        'Generuje kompletny szkielet serwera MCP w TypeScript (src/index.ts z @modelcontextprotocol/server i Zod, package.json, tsconfig.json, mcp-bridge-config.json, README.md) na bazie wybranego szablonu.',
      inputSchema: z.object({
        templateId: z.enum([
          'stdio-tool-server',
          'streamable-http-microservice',
          'workspace-security-scanner',
          'stateful-sqlite-memory-plugin',
          'external-rest-api-wrapper',
        ]),
        serverName: z.string().max(120).optional(),
        packageName: z.string().max(140).optional(),
        version: z.string().max(32).optional(),
        transport: z.enum(['stdio', 'streamable-http']).optional(),
        targetDirectory: z.string().max(240).optional(),
        includeResourceProvider: z.boolean().optional(),
        includePromptTemplates: z.boolean().optional(),
        includePolicyGateComments: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        const scaffold = await deps.coordinationHub.generateMcpPluginScaffold(args)
        return okJson(scaffold)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_export_session_report',
    {
      title: 'Compile and export a Dojo session audit report (execution logs, memory graphs, and skill evolution checkpoints) as Markdown and PDF',
      description:
        'Kompiluje kompletny raport audytowy sesji Dojo obejmujący logi wykonania i ślady protokołu MCP, topologię grafu pamięci (węzły i krawędzie) oraz punkty kontrolne ewolucji skilli do czystego dokumentu Markdown (.md) oraz binarnego dokumentu PDF 1.4 (.pdf z pieczęcią SHA-256).',
      inputSchema: z.object({
        runId: z.string().max(120).optional(),
        sessionId: z.string().max(120).optional(),
        format: z.enum(['markdown', 'pdf', 'both']).optional(),
        includeExecutionLogs: z.boolean().optional(),
        includeMemoryGraph: z.boolean().optional(),
        includeSkillCheckpoints: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub || !deps.graph) {
          return fail('AgentCoordinationAndEnvHubStore or GraphStore is not initialized.')
        }
        const report = await deps.coordinationHub.compileDojoSessionAuditReport(
          {
            runs: deps.runs,
            traces: deps.traces,
            memory: deps.memory,
            graph: deps.graph,
            skills: deps.skills,
          },
          args,
        )
        return okJson({
          reportId: report.reportId,
          runId: report.runId,
          sessionId: report.sessionId,
          runTitle: report.runTitle,
          runStatus: report.runStatus,
          reportSha256: report.reportSha256,
          markdownFileName: report.markdownFileName,
          pdfFileName: report.pdfFileName,
          pdfByteSize: report.pdfByteSize,
          pdfPageCount: report.pdfPageCount,
          executionLogsSummary: {
            stepsCount: report.executionLogs.stepsCount,
            toolCallsCount: report.executionLogs.toolCallsCount,
            errorStepsCount: report.executionLogs.errorStepsCount,
          },
          memoryGraphSummary: {
            sessionMemoriesCount: report.memoryGraph.sessionMemoriesCount,
            totalGraphNodesCount: report.memoryGraph.totalGraphNodesCount,
            totalGraphEdgesCount: report.memoryGraph.totalGraphEdgesCount,
          },
          skillEvolutionSummary: {
            totalCheckpointsCount: report.skillEvolutionCheckpoints.totalCheckpointsCount,
            avgSuccessRateLiftPct: report.skillEvolutionCheckpoints.avgSuccessRateLiftPct,
            avgTokenReductionPct: report.skillEvolutionCheckpoints.avgTokenReductionPct,
          },
          markdownExcerpt: report.markdownContent.slice(0, 1200),
          pdfMagicHeaderVerified: Buffer.from(report.pdfBase64, 'base64')
            .subarray(0, 8)
            .toString('utf8')
            .startsWith('%PDF-1.4'),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_fleet_overview_report',
    {
      title: 'Get MCP Fleet Overview aggregating active server connections, tool call success rates, and average latency per tool across all registered MCP servers',
      description:
        'Agreguje stan całej floty serwerów MCP (główny serwer Stdio, brama Streamable HTTP /mcp oraz wszystkie podłączone serwery Mostka MCP), aktywne połączenia sesji agentów, wskaźniki skuteczności wywołań (Success Rate %) oraz średnie i p95 opóźnienia (latency ms) dla każdego narzędzia.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.coordinationHub) return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        const overview = await deps.coordinationHub.getMcpFleetOverviewReport({
          traces: deps.traces,
          bridge: deps.bridge,
          runs: deps.runs,
        })
        return okJson(overview)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_fleet_health_probe',
    {
      title: 'Execute a live connectivity and latency health probe across all registered MCP servers in the fleet',
      description:
        'Wykonuje aktywne sondowanie diagnostyczne (Health & Latency RTT Probe) wszystkich zarejestrowanych serwerów MCP we flocie, zapisuje ślady pomiarowe i aktualizuje telemetrię MCP Fleet Overview.',
      inputSchema: z.object({
        targetServerId: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        const result = await deps.coordinationHub.probeMcpFleetServers(
          {
            traces: deps.traces,
            bridge: deps.bridge,
            runs: deps.runs,
          },
          { targetServerId: args.targetServerId },
        )
        return okJson(result)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_fleet_heartbeat_poll',
    {
      title: 'Execute a real-time heartbeat latency poll across all registered MCP servers and evaluate disconnect alerts',
      description:
        'Wykonuje odpytanie pulsu (Heartbeat RTT Poll) dla każdego serwera MCP we flocie, zapisuje próbki opóźnień (lastRttMs, min/avg/max, jitterMs, uptimePct) i automatycznie wyzwala alerty rozłączenia (server_disconnected), gdy którykolwiek serwer MCP jest niedostępny.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        if (!deps.coordinationHub) return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        const result = await deps.coordinationHub.pollMcpFleetHeartbeats({
          traces: deps.traces,
          bridge: deps.bridge,
          runs: deps.runs,
        })
        return okJson({
          pollId: result.pollId,
          polledAt: result.polledAt,
          totalPollCyclesCount: result.totalPollCyclesCount,
          newlyTriggeredAlerts: result.newlyTriggeredAlerts,
          resolvedAlertsCount: result.resolvedAlertsCount,
          heartbeatMonitor: result.heartbeatMonitor,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_fleet_disconnect_alerts',
    {
      title: 'List, simulate, acknowledge, or resolve MCP server disconnect and heartbeat latency alerts',
      description:
        'Zarządza alertami rozłączenia serwerów MCP (McpFleetDisconnectAlert): pozwala odczytać aktywne alerty, potwierdzić alert (acknowledge), wymusić reconnect i zamknąć alert (reconnect_and_resolve) albo przetestować wykrywanie utraty połączenia (simulate_disconnect / simulate_reconnect).',
      inputSchema: z.object({
        operation: z
          .enum([
            'list',
            'acknowledge',
            'reconnect_and_resolve',
            'simulate_disconnect',
            'simulate_latency_spike',
            'simulate_reconnect',
          ])
          .optional(),
        alertId: z.string().max(120).optional(),
        serverId: z.string().max(120).optional(),
        reason: z.string().max(400).optional(),
        simulatedRttMs: z.number().min(50).max(10000).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        const op = args.operation ?? 'list'
        if (op === 'acknowledge' || op === 'reconnect_and_resolve') {
          const outcome = await deps.coordinationHub.acknowledgeOrResolveMcpFleetAlert(
            {
              traces: deps.traces,
              bridge: deps.bridge,
              runs: deps.runs,
            },
            {
              alertId: args.alertId ?? 'all',
              action: op,
            },
          )
          return okJson({
            operation: op,
            updatedAlert: outcome.updatedAlert,
            heartbeatMonitor: outcome.heartbeatMonitor,
          })
        }

        if (op === 'simulate_disconnect' || op === 'simulate_latency_spike' || op === 'simulate_reconnect') {
          const mode =
            op === 'simulate_disconnect'
              ? 'disconnect'
              : op === 'simulate_latency_spike'
                ? 'latency_spike'
                : 'reconnect'
          const outcome = await deps.coordinationHub.setMcpServerConnectionFaultSimulation(
            {
              traces: deps.traces,
              bridge: deps.bridge,
              runs: deps.runs,
            },
            {
              serverId: args.serverId ?? 'srv_streamable_http_gateway',
              mode,
              reason: args.reason,
              simulatedRttMs: args.simulatedRttMs,
            },
          )
          return okJson({
            operation: op,
            serverId: outcome.serverId,
            mode: outcome.mode,
            newlyTriggeredAlerts: outcome.newlyTriggeredAlerts,
            resolvedAlertsCount: outcome.resolvedAlertsCount,
            heartbeatMonitor: outcome.heartbeatMonitor,
          })
        }

        const overview = await deps.coordinationHub.getMcpFleetOverviewReport({
          traces: deps.traces,
          bridge: deps.bridge,
          runs: deps.runs,
        })
        return okJson({
          operation: 'list',
          heartbeatMonitor: overview.heartbeatMonitor,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'workflow_dojo_routing_flowchart',
    {
      title: 'Inspect or step-by-step advance the real-time Workflow & Dojo Agent Routing Flowchart',
      description:
        'Zwraca lub przesuwa poklatkowo interaktywny graf przepływu (Step-by-Step Agent Routing Flowchart) dla wybranego workflow i uruchomienia Dojo, podświetlający aktywne ścieżki routingu agentów, wywołania narzędzi MCP, wyszukiwania RAG i bramki weryfikacji.',
      inputSchema: z.object({
        operation: z
          .enum(['inspect', 'start_live_dojo_trace', 'advance_step', 'jump_to_step', 'reset_trace'])
          .optional(),
        workflowId: z.string().max(120).optional(),
        dojoRunId: z.string().max(120).optional(),
        targetHopIndex: z.number().int().min(0).max(50).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        const op = args.operation ?? 'inspect'
        if (op === 'inspect') {
          const flowchart = await deps.coordinationHub.getWorkflowDojoRoutingFlowchartReport(
            {
              workflows: deps.workflows,
              runs: deps.runs,
              traces: deps.traces,
            },
            {
              workflowId: args.workflowId,
              dojoRunId: args.dojoRunId,
              cursorStepIndex: args.targetHopIndex,
            },
          )
          return okJson({ operation: 'inspect', flowchart })
        }

        const outcome = await deps.coordinationHub.advanceOrControlDojoRoutingFlowchart(
          {
            workflows: deps.workflows,
            runs: deps.runs,
            traces: deps.traces,
          },
          {
            action: op,
            workflowId: args.workflowId,
            dojoRunId: args.dojoRunId,
            targetHopIndex: args.targetHopIndex,
          },
        )
        return okJson(outcome)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_builder_sandbox_validate',
    {
      title: 'Validate and test new MCP tool parameters and skills against live sandbox environments',
      description:
        'Przeprowadza interaktywną walidację parametrów narzędzi MCP (typy, granice ścieżek, sondy negatywnej izolacji) na żywym środowisku piaskownicy (js-vm, program-args lub guarded-shell), generuje certyfikat SHA-256 i opcjonalnie publikuje zweryfikowany plik SKILL.md w SkillStore.',
      inputSchema: z.object({
        operation: z.enum(['overview', 'validate_and_test']).optional(),
        templateId: z.string().max(120).optional(),
        skillSlug: z.string().max(120).optional(),
        skillTitle: z.string().max(160).optional(),
        toolName: z.string().max(120).optional(),
        sandboxId: z.string().max(120).optional(),
        executionMode: z.enum(['js-vm', 'program-args', 'guarded-shell']).optional(),
        parameters: z
          .array(
            z.object({
              name: z.string().min(1).max(80),
              type: z.enum(['string', 'number', 'boolean', 'path_in_sandbox', 'json_object', 'enum']),
              required: z.boolean(),
              description: z.string().max(300),
              defaultValue: z.string().max(300).optional(),
              enumValues: z.array(z.string().max(120)).optional(),
              minNumber: z.number().optional(),
              maxNumber: z.number().optional(),
              patternRegex: z.string().max(200).optional(),
              disallowPathTraversal: z.boolean().optional(),
              disallowShellMetachars: z.boolean().optional(),
            }),
          )
          .optional(),
        testArgs: z.record(z.string(), z.unknown()).optional(),
        runNegativeSecurityProbe: z.boolean().optional(),
        commitVerifiedSkill: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub || !deps.sandboxes) {
          return fail('AgentCoordinationAndEnvHubStore or SandboxStore is not initialized.')
        }
        const op = args.operation ?? 'overview'
        if (op === 'overview') {
          const overview = await deps.coordinationHub.getSkillBuilderOverviewReport({
            sandboxes: deps.sandboxes,
          })
          return okJson({
            operation: 'overview',
            generatedAt: overview.generatedAt,
            availableSandboxes: overview.availableSandboxes,
            toolTemplates: overview.toolTemplates.map((t) => ({
              templateId: t.templateId,
              title: t.title,
              toolName: t.toolName,
              executionMode: t.recommendedSandboxMode,
              parametersCount: t.parameters.length,
            })),
            recentValidationsCount: overview.recentValidations.length,
          })
        }

        const validation = await deps.coordinationHub.validateAndTestSkillInLiveSandbox(
          {
            sandboxes: deps.sandboxes,
            skills: deps.skills,
          },
          {
            templateId: args.templateId,
            skillSlug: args.skillSlug ?? 'sandbox-verified-skill',
            skillTitle: args.skillTitle ?? 'Sandbox Verified Skill',
            toolName: args.toolName ?? 'sandbox_run',
            sandboxId: args.sandboxId,
            executionMode: args.executionMode,
            parameters: args.parameters,
            testArgs: args.testArgs ?? {},
            runNegativeSecurityProbe: args.runNegativeSecurityProbe,
            commitVerifiedSkill: args.commitVerifiedSkill,
          },
        )
        return okJson({
          operation: 'validate_and_test',
          validation: {
            sessionId: validation.sessionId,
            skillSlug: validation.skillSlug,
            toolName: validation.toolName,
            sandboxId: validation.sandboxId,
            status: validation.status,
            overallValid: validation.overallValid,
            validationReceiptSha256: validation.validationReceiptSha256,
            committedToSkillStore: validation.committedToSkillStore,
            committedSkillVersionId: validation.committedSkillVersionId,
          },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'orchestrator_autonomous_swarm',
    {
      title: 'Inspect or execute Project Orchestrator Autonomous Swarm Mode negotiation and parallel jobs',
      description:
        'Dynamicznie negocjuje podział strumieni zadań pomiędzy agentami roju (aukcja kompetencji, automatyczna de-kolizja lease zapisu, kworum Peer Review bez udziału człowieka) i uruchamia równoległe zadania Dojo.',
      inputSchema: z.object({
        operation: z
          .enum(['status', 'run_autonomous_cycle', 'toggle_autonomous_mode', 'renegotiate_distribution'])
          .optional(),
        projectId: z.string().min(1).max(120),
        enabled: z.boolean().optional(),
        negotiationStrategy: z
          .enum(['capability_auction_bid', 'work_stealing_load_balance', 'critical_path_first'])
          .optional(),
        maxParallelJobs: z.number().int().min(1).max(8).optional(),
        autoResolvePathLeases: z.boolean().optional(),
        autoPeerReviewQuorum: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        const op = args.operation ?? 'status'
        const swarm =
          op === 'status'
            ? await deps.coordinationHub.getAutonomousSwarmStatusReport(
                {
                  orchestrator: deps.orchestrator,
                },
                args.projectId,
              )
            : await deps.coordinationHub.executeAutonomousSwarmCycle(
                {
                  orchestrator: deps.orchestrator,
                  runs: deps.runs,
                  traces: deps.traces,
                },
                {
                  projectId: args.projectId,
                  action: op,
                  enabled: args.enabled,
                  negotiationStrategy: args.negotiationStrategy,
                  maxParallelJobs: args.maxParallelJobs,
                  autoResolvePathLeases: args.autoResolvePathLeases,
                  autoPeerReviewQuorum: args.autoPeerReviewQuorum,
                },
              )
        return okJson({
          operation: op,
          swarm: {
            projectId: swarm.projectId,
            projectName: swarm.projectName,
            config: swarm.config,
            swarmMetrics: swarm.swarmMetrics,
            latestNegotiationRound: swarm.latestNegotiationRound
              ? {
                  roundId: swarm.latestNegotiationRound.roundId,
                  status: swarm.latestNegotiationRound.status,
                  strategy: swarm.latestNegotiationRound.strategy,
                  totalWorkstreamsCount: swarm.latestNegotiationRound.totalWorkstreamsCount,
                  parallelJobsLaunchedCount: swarm.latestNegotiationRound.parallelJobsLaunchedCount,
                  parallelJobsSucceededCount: swarm.latestNegotiationRound.parallelJobsSucceededCount,
                  autoApprovedPeerReviewsCount: swarm.latestNegotiationRound.autoApprovedPeerReviewsCount,
                  assignments: swarm.latestNegotiationRound.assignments,
                }
              : null,
          },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'brainstorming_routing_animate',
    {
      title: 'Inspect or trigger real-time message routing paths and node connection animations on an Agent Brainstorming board',
      description:
        'Zwraca telemetrię strumieniowania pakietów A2A wzdłuż połączeń strzałek na kanwie Agent Brainstorming lub wyzwala kolejny impuls routingu / tworzy nowe połączenie drag-and-drop z natychmiastową animacją przekazywania komunikatu.',
      inputSchema: z.object({
        operation: z
          .enum(['telemetry', 'step_next_hop', 'broadcast_full_wave', 'connect_and_route', 'reset_routing'])
          .optional(),
        boardId: z.string().max(120).optional(),
        fromNoteId: z.string().max(120).optional(),
        toNoteId: z.string().max(120).optional(),
        arrowKind: z.enum(['dependency', 'contract_handoff', 'verification_gate']).optional(),
        label: z.string().max(200).optional(),
        payloadSummary: z.string().max(400).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub || !deps.complianceBrainstorming) {
          return fail('AgentCoordinationAndEnvHubStore or ComplianceAndBrainstormingStore is not initialized.')
        }
        const op = args.operation ?? 'telemetry'
        if (op === 'telemetry') {
          const report = await deps.coordinationHub.getBrainstormingRoutingTelemetry(
            {
              brainstorming: deps.complianceBrainstorming,
              runs: deps.runs,
              orchestrator: deps.orchestrator,
            },
            args.boardId,
          )
          return okJson({
            operation: 'telemetry',
            boardId: report.boardId,
            boardName: report.boardName,
            simulationActive: report.simulationActive,
            activeHopCursor: report.activeHopCursor,
            totalRoutingHopsCount: report.totalRoutingHopsCount,
            activeInTransitPacketsCount: report.activeInTransitPacketsCount,
            avgHopLatencyMs: report.avgHopLatencyMs,
            routingPaths: report.routingPaths,
            activePackets: report.activePackets.slice(0, 6),
          })
        }

        const outcome = await deps.coordinationHub.dispatchBrainstormingRoutingPulse(
          {
            brainstorming: deps.complianceBrainstorming,
            runs: deps.runs,
            orchestrator: deps.orchestrator,
            traces: deps.traces,
          },
          {
            boardId: args.boardId,
            action: op,
            fromNoteId: args.fromNoteId,
            toNoteId: args.toNoteId,
            arrowKind: args.arrowKind,
            label: args.label,
            payloadSummary: args.payloadSummary,
          },
        )
        return okJson({
          operation: op,
          createdArrowId: outcome.createdArrowId,
          boardId: outcome.report.boardId,
          activeHopCursor: outcome.report.activeHopCursor,
          activeInTransitPacketsCount: outcome.report.activeInTransitPacketsCount,
          routingPaths: outcome.report.routingPaths,
          activePackets: outcome.report.activePackets.slice(0, 6),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'autonomous_swarm_analytics_report',
    {
      title: 'Aggregate Autonomous Swarm Analytics negotiation success rates and parallel throughput metrics across active tasks',
      description:
        'Agreguje współczynniki skuteczności negocjacji wieloagentowych, prędkość kworum Peer Review, przepustowość roju (zadania/min, tokeny/s, współczynnik przyspieszenia równoległego) oraz macierz wygranych aukcji agentów we wszystkich aktywnych zadaniach.',
      inputSchema: z.object({
        projectId: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        const analytics = await deps.coordinationHub.getAutonomousSwarmAnalyticsReport(
          {
            orchestrator: deps.orchestrator,
            runs: deps.runs,
            tasks: deps.tasks,
            traces: deps.traces,
          },
          args.projectId,
        )
        return okJson({
          generatedAt: analytics.generatedAt,
          summary: analytics.summary,
          strategyBreakdown: analytics.strategyBreakdown,
          agentPerformanceMatrix: analytics.agentPerformanceMatrix.slice(0, 8),
          activeTaskThroughputItemsCount: analytics.activeTaskThroughputItems.length,
          throughputTimelineSeries: analytics.throughputTimelineSeries.slice(0, 6),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skills_eval_benchmark_suite',
    {
      title: 'Run standardized AI evaluation datasets against registered agents to score accuracy and token efficiency',
      description:
        'Uruchamia zautomatyzowany zestaw benchmarków (Automated Benchmarking Suite) na standaryzowanych zbiorach ewaluacyjnych AI przeciwko zarejestrowanym agentom w celu oceny dokładności (Accuracy %) i wydajności tokenowej (Token Efficiency %).',
      inputSchema: z.object({
        operation: z
          .enum(['overview', 'run_dataset'])
          .optional()
          .default('overview'),
        datasetId: z.string().max(120).optional(),
        agentIds: z.array(z.string().max(80)).max(20).optional(),
        skillSlugOverride: z.string().max(120).nullable().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        const op = args.operation ?? 'overview'
        if (op === 'overview') {
          const overview = await deps.coordinationHub.getAutomatedBenchmarkingSuiteOverview({
            skills: deps.skills,
            runs: deps.runs,
            traces: deps.traces,
          })
          return okJson({
            operation: 'overview',
            summary: overview.summary,
            datasetsCount: overview.datasets.length,
            agentLeaderboard: overview.agentLeaderboard,
            latestRunId: overview.latestRun?.benchmarkRunId ?? null,
          })
        }

        const result = await deps.coordinationHub.runStandardizedAgentBenchmarkSuite(
          {
            skills: deps.skills,
            runs: deps.runs,
            traces: deps.traces,
            memory: deps.memory,
          },
          {
            datasetId: args.datasetId,
            agentIds: args.agentIds,
            skillSlugOverride: args.skillSlugOverride,
          },
        )
        return okJson({
          operation: 'run_dataset',
          benchmarkRunId: result.benchmarkRun.benchmarkRunId,
          datasetId: result.benchmarkRun.datasetId,
          datasetName: result.benchmarkRun.datasetName,
          avgAccuracyScorePct: result.benchmarkRun.avgAccuracyScorePct,
          avgTokenEfficiencyScorePct: result.benchmarkRun.avgTokenEfficiencyScorePct,
          avgCompositeScore: result.benchmarkRun.avgCompositeScore,
          topPerformerAgentId: result.benchmarkRun.topPerformerAgentId,
          receiptSha256: result.benchmarkRun.receiptSha256,
          agentLeaderboard: result.overview.agentLeaderboard,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_tool_jsonrpc_telemetry',
    {
      title: 'Trace raw JSON-RPC 2.0 inputs and outputs for any selected MCP tool in real time',
      description:
        'Pobiera lub przechwytuje na żywo surowe ramki JSON-RPC 2.0 (żądania tools/call i odpowiedzi) dla wybranego narzędzia MCP we flocie wraz ze skrótem SHA-256 i telemetrią opóźnień.',
      inputSchema: z.object({
        operation: z.enum(['inspect', 'capture_probe']).optional().default('inspect'),
        toolName: z.string().min(1).max(120),
        serverId: z.string().max(120).optional(),
        agentId: z.string().max(80).optional(),
        sessionId: z.string().max(120).optional(),
        argumentsPayload: z.record(z.string(), z.unknown()).optional(),
        simulateError: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub || !deps.bridge) {
          return fail('AgentCoordinationAndEnvHubStore or McpBridgeService is not initialized.')
        }
        const op = args.operation ?? 'inspect'
        if (op === 'inspect') {
          const telemetry = await deps.coordinationHub.getMcpToolJsonRpcTelemetry(
            {
              traces: deps.traces,
              bridge: deps.bridge,
            },
            {
              toolName: args.toolName,
              serverId: args.serverId,
              limit: 8,
            },
          )
          return okJson({
            operation: 'inspect',
            toolName: telemetry.toolName,
            toolGroup: telemetry.toolGroup,
            serverId: telemetry.serverId,
            totalTracedFramesCount: telemetry.totalTracedFramesCount,
            avgLatencyMs: telemetry.avgLatencyMs,
            p95LatencyMs: telemetry.p95LatencyMs,
            frames: telemetry.frames.slice(0, 4),
          })
        }

        const outcome = await deps.coordinationHub.captureOrReplayMcpToolJsonRpcTrace(
          {
            traces: deps.traces,
            bridge: deps.bridge,
          },
          {
            toolName: args.toolName,
            serverId: args.serverId,
            agentId: args.agentId,
            sessionId: args.sessionId,
            argumentsPayload: args.argumentsPayload,
            simulateError: args.simulateError,
          },
        )
        return okJson({
          operation: 'capture_probe',
          capturedFrame: outcome.capturedFrame,
          totalTracedFramesCount: outcome.telemetry.totalTracedFramesCount,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_fleet_server_analytics',
    {
      title: 'Real-time analytics breakdown of tool invocation frequency and error rates per MCP server',
      description:
        'Zwraca analitykę w czasie rzeczywistym rozbijającą częstotliwość wywołań narzędzi (invocations/min, udział we flocie, top narzędzia) oraz wskaźniki błędów (error rate %, błędy protokołu JSON-RPC, timeouty, blokady polityk) w podziale na każdy serwer MCP.',
      inputSchema: z.object({
        serverId: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const analytics = await deps.coordinationHub.getMcpFleetServerAnalyticsReport(
          {
            traces: deps.traces,
            bridge: deps.bridge,
            runs: deps.runs,
          },
          {
            serverId: args.serverId,
          },
        )
        return okJson({
          generatedAt: analytics.generatedAt,
          windowMinutes: analytics.windowMinutes,
          fleetTotals: analytics.fleetTotals,
          servers: analytics.servers,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_fleet_export_audit_report',
    {
      title: 'Compile raw JSON-RPC 2.0 traces and MCP server health metrics into a downloadable PDF and Markdown audit report',
      description:
        'Kompiluje surowe ramki śledzenia JSON-RPC 2.0 (tools/call request/response), metryki zdrowia i RTT heartbeat serwerów MCP oraz analitykę częstotliwości wywołań i błędów do podpisanego kryptograficznie (SHA-256) raportu audytowego PDF 1.4 oraz Markdown.',
      inputSchema: z.object({
        serverId: z.string().max(120).nullable().optional(),
        format: z.enum(['pdf', 'markdown', 'both']).optional().default('both'),
        includeRawJsonRpcTraces: z.boolean().optional().default(true),
        maxJsonRpcFrames: z.number().int().min(4).max(40).optional().default(12),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub || !deps.bridge) {
          return fail('AgentCoordinationAndEnvHubStore or McpBridgeService is not initialized.')
        }
        const report = await deps.coordinationHub.exportMcpFleetAuditReport(
          {
            traces: deps.traces,
            bridge: deps.bridge,
            runs: deps.runs,
          },
          {
            serverId: args.serverId ?? null,
            format: args.format ?? 'both',
            includeRawJsonRpcTraces: args.includeRawJsonRpcTraces,
            maxJsonRpcFrames: args.maxJsonRpcFrames,
          },
        )
        return okJson({
          reportId: report.reportId,
          scopeServerId: report.scopeServerId,
          scopeServerName: report.scopeServerName,
          format: report.format,
          fleetHealthSummary: report.fleetHealthSummary,
          serversCompiledCount: report.serverHealthMetrics.length,
          jsonRpcFramesCompiledCount: report.rawJsonRpcTraces.totalFramesCompiled,
          pdfFileName: report.pdfFileName,
          pdfByteSize: report.pdfByteSize,
          pdfPageCount: report.pdfPageCount,
          markdownFileName: report.markdownFileName,
          reportSha256: report.reportSha256,
          generatedAt: report.generatedAt,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_behavior_audit_module',
    {
      title: 'Automated Agent Behavior Audit module for static compliance checks on active agent prompts and tool permissions',
      description:
        'Okresowy moduł statycznego audytu zachowania agentów (Agent Behavior Audit): analizuje aktywne prompty agentów (archetypy person i przebiegi Dojo) pod kątem dyrektyw nieograniczonej autonomii, podatności na pośrednie wstrzyknięcia promptu oraz zahardkodowanych poświadczeń, a także uprawnienia narzędziowe (Lethal Trifecta, nadmiarowe pakiety grup narzędzi, wildcard allow na wysokim ryzyku) i umożliwia automatyczną remediację.',
      inputSchema: z.object({
        operation: z.enum(['report', 'scan', 'remediate', 'configure']).default('report'),
        trigger: z.enum(['periodic_daemon', 'manual_scan', 'policy_or_prompt_hook']).optional(),
        findingId: z.string().max(120).optional(),
        enabled: z.boolean().optional(),
        intervalSeconds: z.number().int().min(5).max(3600).optional(),
        auditActivePrompts: z.boolean().optional(),
        auditToolPermissions: z.boolean().optional(),
        autoClampOverprivilegedBundles: z.boolean().optional(),
        enforceUntrustedDataFencing: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub || !deps.policies) {
          return fail('AgentCoordinationAndEnvHubStore or PolicyStore is not initialized.')
        }
        const auditDeps = {
          policies: deps.policies,
          runs: deps.runs,
        }
        if (args.operation === 'scan') {
          const report = await deps.coordinationHub.runAgentBehaviorAuditScan(
            auditDeps,
            args.trigger ?? 'manual_scan',
          )
          return okJson({
            operation: 'scan',
            latestScanReceipt: report.recentScansHistory[0] ?? null,
            summary: report.summary,
            agentScorecardsCount: report.agentScorecards.length,
            openFindingsCount: report.summary.openFindingsCount,
          })
        }
        if (args.operation === 'remediate') {
          if (!args.findingId) {
            return fail('findingId is required when operation="remediate".')
          }
          const res = await deps.coordinationHub.remediateAgentBehaviorAuditFinding(
            auditDeps,
            args.findingId,
          )
          return okJson({
            operation: 'remediate',
            remediatedFinding: res.remediatedFinding,
            updatedTargetId: res.updatedTargetId,
            summary: res.report.summary,
          })
        }
        if (args.operation === 'configure') {
          const report = await deps.coordinationHub.updateAgentBehaviorAuditConfig(auditDeps, {
            enabled: args.enabled,
            intervalSeconds: args.intervalSeconds,
            auditActivePrompts: args.auditActivePrompts,
            auditToolPermissions: args.auditToolPermissions,
            autoClampOverprivilegedBundles: args.autoClampOverprivilegedBundles,
            enforceUntrustedDataFencing: args.enforceUntrustedDataFencing,
          })
          return okJson({
            operation: 'configure',
            config: report.config,
            summary: report.summary,
          })
        }
        const report = await deps.coordinationHub.getAgentBehaviorAuditReport(auditDeps)
        return okJson({
          operation: 'report',
          config: report.config,
          summary: report.summary,
          agentScorecards: report.agentScorecards,
          findings: report.findings,
          recentScansHistory: report.recentScansHistory,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'orchestrator_code_patch_peer_review',
    {
      title: 'Automated code patch peer review queue in Project Orchestrator with mandatory peer sign-off before deployment',
      description:
        'Zautomatyzowana kolejka Peer Review patchy kodu w Orkiestratorze Projektów: pozwala agentom zgłaszać wygenerowane patche unified diff (enqueue), wykonywać automatyczną walidację statyczną i partnerski podpis kryptograficzny (sign_off / auto_review z zakazem samo-akceptacji SELF_PATCH_SIGNOFF_FORBIDDEN) oraz wdrażać zatwierdzone patche (deploy z bramką PATCH_PEER_SIGNOFF_REQUIRED).',
      inputSchema: z.object({
        operation: z.enum(['list', 'enqueue', 'sign_off', 'auto_review', 'deploy']).default('list'),
        projectId: z.string().max(120).optional(),
        workstreamId: z.string().max(120).optional(),
        patchId: z.string().max(120).optional(),
        authorAgentId: z.string().max(120).optional(),
        authorAgentName: z.string().max(120).optional(),
        patchTitle: z.string().max(240).optional(),
        summary: z.string().max(600).optional(),
        targetFilePaths: z.array(z.string().max(240)).max(25).optional(),
        unifiedDiffPatch: z.string().max(25_000).optional(),
        requiredApprovals: z.number().int().min(1).max(4).optional(),
        reviewerAgentId: z.string().max(120).optional(),
        reviewerAgentName: z.string().max(120).optional(),
        verdict: z.enum(['approve', 'request_changes', 'reject']).optional(),
        reviewComment: z.string().max(600).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub || !deps.orchestrator) {
          return fail('AgentCoordinationAndEnvHubStore or OrchestratorStore is not initialized.')
        }
        const hubDeps = { orchestrator: deps.orchestrator }

        if (args.operation === 'enqueue') {
          if (
            !args.authorAgentId ||
            !args.patchTitle ||
            !args.unifiedDiffPatch ||
            !args.targetFilePaths?.length
          ) {
            return fail(
              'authorAgentId, patchTitle, targetFilePaths, and unifiedDiffPatch are required for operation="enqueue".',
            )
          }
          const res = await deps.coordinationHub.enqueueCodePatchForPeerReview(hubDeps, {
            projectId: args.projectId,
            workstreamId: args.workstreamId,
            authorAgentId: args.authorAgentId,
            authorAgentName: args.authorAgentName,
            patchTitle: args.patchTitle,
            summary: args.summary,
            targetFilePaths: args.targetFilePaths,
            unifiedDiffPatch: args.unifiedDiffPatch,
            requiredApprovals: args.requiredApprovals,
          })
          return okJson({
            operation: 'enqueue',
            enqueuedPatch: res.item,
            queueSummary: res.queue.summary,
          })
        }

        if (args.operation === 'sign_off') {
          if (!args.patchId || !args.reviewerAgentId || !args.reviewComment) {
            return fail(
              'patchId, reviewerAgentId, and reviewComment are required for operation="sign_off".',
            )
          }
          const res = await deps.coordinationHub.submitCodePatchPeerSignOff(hubDeps, {
            patchId: args.patchId,
            reviewerAgentId: args.reviewerAgentId,
            reviewerAgentName: args.reviewerAgentName,
            verdict: args.verdict ?? 'approve',
            reviewComment: args.reviewComment,
          })
          return okJson({
            operation: 'sign_off',
            updatedPatch: res.item,
            signOff: res.signOff,
            queueSummary: res.queue.summary,
          })
        }

        if (args.operation === 'auto_review') {
          const res = await deps.coordinationHub.runAutomatedCodePatchPeerReviewCycle(hubDeps, {
            projectId: args.projectId ?? null,
            patchId: args.patchId ?? null,
          })
          return okJson({
            operation: 'auto_review',
            reviewedPatchesCount: res.reviewedPatchesCount,
            newlyApprovedCount: res.newlyApprovedCount,
            signOffsGenerated: res.signOffsGenerated,
            queueSummary: res.queue.summary,
          })
        }

        if (args.operation === 'deploy') {
          if (!args.patchId) {
            return fail('patchId is required for operation="deploy".')
          }
          const res = await deps.coordinationHub.deployApprovedCodePatch(
            hubDeps,
            args.patchId,
            args.reviewerAgentId ?? 'release-gatekeeper',
          )
          return okJson({
            operation: 'deploy',
            deployedPatch: res.item,
            deploymentReceiptSha256: res.deploymentReceiptSha256,
            queueSummary: res.queue.summary,
          })
        }

        const queue = await deps.coordinationHub.getCodePatchPeerReviewQueueReport(
          hubDeps,
          args.projectId ?? null,
        )
        return okJson({
          operation: 'list',
          summary: queue.summary,
          items: queue.items,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_fleet_ping_latency_24h',
    {
      title: '24-hour historical ping latency trends across all registered MCP servers',
      description:
        'Zwraca 24-godzinną historię trendów latencji ping/heartbeat (RTT ms, P95 ms, jitter ms, dostępność 24h % oraz kierunek trendu) dla wszystkich zarejestrowanych serwerów MCP we flocie.',
      inputSchema: z.object({
        serverId: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const report = await deps.coordinationHub.getMcpFleetPingLatency24hReport(
          {
            traces: deps.traces,
            bridge: deps.bridge,
            runs: deps.runs,
          },
          {
            serverId: args.serverId,
          },
        )
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_fleet_bulk_export_pdf',
    {
      title: 'Bulk export MCP fleet status report in PDF 1.4 format across all or selected servers',
      description:
        'Generuje masowy raport PDF 1.4 ze stanu floty serwerów MCP (obejmujący wszystkie lub wybrane serwery, podsumowanie wykonawcze KPI, karty statusu i pinningu per serwer z manifestami SHA-256, trendy 24h Ping RTT, aktywne alerty oraz zbiorczy zrzut ramek JSON-RPC 2.0).',
      inputSchema: z.object({
        serverIds: z.array(z.string().max(120)).max(50).optional(),
        exportProfile: z
          .enum(['full_fleet_status', 'custom_server_batch', 'degraded_incident_pack'])
          .optional(),
        includeExecutiveKpis: z.boolean().optional(),
        includePerServerStatusSheets: z.boolean().optional(),
        include24hLatencyTrends: z.boolean().optional(),
        includeActiveAlertsAndIncidents: z.boolean().optional(),
        includeRawJsonRpcTraces: z.boolean().optional(),
        maxJsonRpcFramesPerServer: z.number().int().min(2).max(20).optional(),
        generatedBy: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const report = await deps.coordinationHub.exportBulkMcpFleetStatusPdfReport(
          {
            traces: deps.traces,
            bridge: deps.bridge,
            runs: deps.runs,
          },
          args,
        )
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_hardware_resource_monitor',
    {
      title: 'Real-time hardware resource monitor (CPU / GPU / VRAM / RAM) & >90% GPU/VRAM alert controller for Dojo',
      description:
        'Monitoruje zużycie zasobów sprzętowych (CPU per rdzeń, akcelerator Tensor GPU / VRAM per model / temperatura / moc W, pamięć RAM oraz sterta V8) w czasie rzeczywistym dla aktywnego środowiska Dojo, obsługując powiadomienia wizualne i audio po przekroczeniu 90% GPU oraz 90% VRAM (gpu_overload_90, vram_overload_90, acknowledge_gpu_alert, acknowledge_vram_alert).',
      inputSchema: z.object({
        operation: z
          .enum([
            'report',
            'cpu_trend',
            'ram_trend',
            'vram_trend',
            'vram_allocation',
            'vram_breach_history',
            'sample',
            'stress_burst',
            'gpu_overload_90',
            'vram_overload_90',
            'compact_memory',
            'acknowledge_gpu_alert',
            'acknowledge_vram_alert',
            'configure',
          ])
          .optional(),
        trendRange: z.enum(['1h', '24h']).optional(),
        vramTrendRange: z.enum(['15m', '1h', '6h', '24h']).optional(),
        alertId: z.string().max(120).optional(),
        acknowledgeScope: z.enum(['single', 'up_to_target', 'all']).optional(),
        targetInstanceId: z.string().max(120).optional(),
        instanceId: z.string().max(120).optional(),
        modelId: z.string().max(120).optional(),
        matchScope: z.enum(['primary_culprit', 'participating']).optional(),
        breachStatus: z.enum(['all', 'active', 'acknowledged']).optional(),
        breachSeverity: z.enum(['all', 'warning_breach', 'critical_breach']).optional(),
        search: z.string().max(160).optional(),
        limit: z.number().int().min(1).max(50).optional(),
        pollingIntervalMs: z.number().int().min(1000).max(15000).optional(),
        cpuWarningThresholdPct: z.number().int().min(40).max(98).optional(),
        gpuWarningThresholdPct: z.number().int().min(40).max(98).optional(),
        gpuCriticalAlertThresholdPct: z.number().int().min(70).max(99).optional(),
        vramCriticalAlertThresholdPct: z.number().int().min(70).max(99).optional(),
        ramWarningThresholdPct: z.number().int().min(40).max(99).optional(),
        gpuAccelerationProfile: z
          .enum(['cuda_tensor_rt', 'apple_metal_mps', 'webgpu_vulkan', 'cpu_avx512_fallback'])
          .optional(),
        alertNotificationMode: z.enum(['visual_and_audio', 'visual_only', 'muted']).optional(),
        audioAlertCooldownMs: z.number().int().min(2000).max(60000).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const op = args.operation ?? 'report'
        const compactHw = (r: Awaited<ReturnType<typeof deps.coordinationHub.getDojoRealtimeHardwareMonitorReport>>) => ({
          ...r,
          activeVramOverloadAlert: r.activeVramOverloadAlert
            ? (({ modelInstances: _ami, ...rest }) => rest)(r.activeVramOverloadAlert)
            : null,
          recentGpuOverloadAlerts: r.recentGpuOverloadAlerts.slice(0, 2),
          recentVramOverloadAlerts: r.recentVramOverloadAlerts
            .slice(0, 2)
            .map(({ modelInstances: _mi, ...rest }) => rest),
          telemetryHistory: r.telemetryHistory.slice(-2),
          vramAllocationHistory: r.vramAllocationHistory.slice(-1),
        })
        if (op === 'cpu_trend') {
          const trend = await deps.coordinationHub.getDojoCpuLoadTrendReport(
            { runs: deps.runs },
            { range: args.trendRange ?? '1h' },
          )
          return okJson(trend)
        }
        if (op === 'ram_trend') {
          const ramTrend = await deps.coordinationHub.getDojoRamUsageTrendReport(
            { runs: deps.runs },
            { range: args.trendRange ?? '1h' },
          )
          return okJson(ramTrend)
        }
        if (op === 'vram_trend') {
          const vramTrend = await deps.coordinationHub.getDojoVramUsageTrendReport(
            { runs: deps.runs },
            { range: args.vramTrendRange ?? args.trendRange ?? '1h' },
          )
          return okJson(vramTrend)
        }
        if (op === 'vram_allocation') {
          const vramReport = await deps.coordinationHub.getDojoVramModelAllocationReport({
            runs: deps.runs,
          })
          return okJson({
            ...vramReport,
            history: vramReport.history.slice(-4),
          })
        }
        if (op === 'vram_breach_history') {
          const breachHistory = await deps.coordinationHub.getDojoVramBreachHistoryReport(
            { runs: deps.runs },
            {
              instanceId: args.instanceId,
              modelId: args.modelId,
              matchScope: args.matchScope,
              status: args.breachStatus,
              severity: args.breachSeverity,
              search: args.search,
              limit: Math.min(args.limit ?? 5, 5),
            },
          )
          return okJson(breachHistory)
        }
        if (op === 'configure') {
          const updated = await deps.coordinationHub.updateDojoHardwareMonitorConfig(
            { runs: deps.runs },
            {
              pollingIntervalMs: args.pollingIntervalMs,
              cpuWarningThresholdPct: args.cpuWarningThresholdPct,
              gpuWarningThresholdPct: args.gpuWarningThresholdPct,
              gpuCriticalAlertThresholdPct: args.gpuCriticalAlertThresholdPct,
              vramCriticalAlertThresholdPct: args.vramCriticalAlertThresholdPct,
              ramWarningThresholdPct: args.ramWarningThresholdPct,
              gpuAccelerationProfile: args.gpuAccelerationProfile,
              alertNotificationMode: args.alertNotificationMode,
              audioAlertCooldownMs: args.audioAlertCooldownMs,
            },
          )
          return okJson(compactHw(updated))
        }
        if (op === 'acknowledge_gpu_alert') {
          const acked = await deps.coordinationHub.acknowledgeDojoGpuOverloadAlert(
            { runs: deps.runs },
            { alertId: args.alertId, acknowledgedBy: context.agent },
          )
          return okJson(compactHw(acked))
        }
        if (op === 'acknowledge_vram_alert') {
          const ackedVram = await deps.coordinationHub.acknowledgeDojoVramOverloadAlert(
            { runs: deps.runs },
            {
              alertId: args.alertId,
              acknowledgedBy: context.agent,
              acknowledgeScope: args.acknowledgeScope,
            },
          )
          return okJson(compactHw(ackedVram))
        }
        if (
          op === 'sample' ||
          op === 'stress_burst' ||
          op === 'gpu_overload_90' ||
          op === 'vram_overload_90' ||
          op === 'compact_memory'
        ) {
          const sampled = await deps.coordinationHub.sampleDojoHardwareTelemetryTick(
            { runs: deps.runs },
            { action: op, targetInstanceId: args.targetInstanceId },
          )
          return okJson(compactHw(sampled))
        }
        const report = await deps.coordinationHub.getDojoRealtimeHardwareMonitorReport({
          runs: deps.runs,
        })
        return okJson(compactHw(report))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_efficiency_export_audit',
    {
      title: 'Export full AI Agent Efficiency Audit report in JSON and RFC 4180 CSV formats',
      description:
        'Eksportuje pełny raport audytu efektywności AI (KPI podsumowujące, 10 filarów efektywności, rejestr hipotez, kursory checkpointów, księga idempotentności i ostatnie operacje narzędzi) w formacie JSON i/lub RFC 4180 CSV ze skrótem integralności SHA-256 i ochroną przed wstrzyknięciem formuł arkusza.',
      inputSchema: z.object({
        format: z.enum(['json', 'csv', 'both']).optional(),
        includedSections: z
          .array(
            z.enum([
              'summary_kpis',
              'pillars_matrix',
              'hypotheses_ledger',
              'checkpoint_queues',
              'idempotency_ledger',
              'recent_operations',
            ]),
          )
          .max(6)
          .optional(),
        includeUtf8Bom: z.boolean().optional(),
        generatedBy: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.efficiencyHub) {
          return fail('AgentEfficiencyHubStore is not initialized.')
        }
        const bundle = await deps.efficiencyHub.exportFullEfficiencyAuditReport({
          format: args.format ?? 'both',
          includedSections: args.includedSections,
          includeUtf8Bom: args.includeUtf8Bom,
          generatedBy: args.generatedBy ?? context.agent,
        })
        return okJson(bundle)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_critical_webhooks_manage',
    {
      title: 'Manage outbound webhook notification endpoints for critical MCP agent system events',
      description:
        'Zarządza konfiguracją wychodzących powiadomień webhook (HMAC-SHA256, walidacja URL, formaty JSON / Slack Blocks / Discord Embed / PagerDuty Events v2) dla krytycznych zdarzeń w systemie agentów MCP (list, create, update, rotate_secret, delete, test_dispatch).',
      inputSchema: z.object({
        operation: z
          .enum(['list', 'create', 'update', 'rotate_secret', 'delete', 'test_dispatch'])
          .optional(),
        webhookId: z.string().max(120).optional(),
        name: z.string().min(2).max(140).optional(),
        description: z.string().max(400).optional(),
        targetUrl: z.string().max(500).optional(),
        enabled: z.boolean().optional(),
        subscribedEvents: z
          .array(
            z.enum([
              'mcp_server_disconnected',
              'mcp_high_latency_spike',
              'security_policy_blocked',
              'behavior_audit_critical_finding',
              'dojo_run_failed_or_stuck',
              'resource_governor_pressure_80pct',
              'bridge_schema_drift_quarantine',
              'patch_peer_review_rejected',
            ]),
          )
          .max(12)
          .optional(),
        minSeverity: z.enum(['warning', 'critical']).optional(),
        payloadFormat: z
          .enum(['standard_json', 'slack_blocks', 'discord_embed', 'pagerduty_v2'])
          .optional(),
        timeoutMs: z.number().int().min(1000).max(10000).optional(),
        maxRetries: z.number().int().min(0).max(3).optional(),
        eventType: z
          .enum([
            'mcp_server_disconnected',
            'mcp_high_latency_spike',
            'security_policy_blocked',
            'behavior_audit_critical_finding',
            'dojo_run_failed_or_stuck',
            'resource_governor_pressure_80pct',
            'bridge_schema_drift_quarantine',
            'patch_peer_review_rejected',
          ])
          .optional(),
        dryRunOnly: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        if (!deps.coordinationHub) {
          return fail('AgentCoordinationAndEnvHubStore is not initialized.')
        }
        const op = args.operation ?? 'list'
        if (op === 'list') {
          const overview = await deps.coordinationHub.getCriticalEventWebhooksOverview()
          return okJson(overview)
        }
        if (op === 'create') {
          if (!args.name || !args.targetUrl) {
            return fail('Operacja create wymaga parametrów name oraz targetUrl.')
          }
          const created = await deps.coordinationHub.createCriticalEventWebhook({
            name: args.name,
            description: args.description,
            targetUrl: args.targetUrl,
            enabled: args.enabled,
            subscribedEvents: args.subscribedEvents ?? ['mcp_server_disconnected', 'security_policy_blocked'],
            minSeverity: args.minSeverity,
            payloadFormat: args.payloadFormat,
            timeoutMs: args.timeoutMs,
            maxRetries: args.maxRetries,
          })
          return okJson(created)
        }
        if (op === 'update') {
          if (!args.webhookId) {
            return fail('Operacja update wymaga parametru webhookId.')
          }
          const updated = await deps.coordinationHub.updateCriticalEventWebhook(args.webhookId, {
            name: args.name,
            description: args.description,
            targetUrl: args.targetUrl,
            enabled: args.enabled,
            subscribedEvents: args.subscribedEvents,
            minSeverity: args.minSeverity,
            payloadFormat: args.payloadFormat,
            timeoutMs: args.timeoutMs,
            maxRetries: args.maxRetries,
          })
          return okJson(updated)
        }
        if (op === 'rotate_secret') {
          if (!args.webhookId) {
            return fail('Operacja rotate_secret wymaga parametru webhookId.')
          }
          const rotated = await deps.coordinationHub.rotateCriticalEventWebhookSecret(args.webhookId)
          return okJson(rotated)
        }
        if (op === 'delete') {
          if (!args.webhookId) {
            return fail('Operacja delete wymaga parametru webhookId.')
          }
          const deleted = await deps.coordinationHub.deleteCriticalEventWebhook(args.webhookId)
          return okJson(deleted)
        }
        const dispatched = await deps.coordinationHub.dispatchCriticalSystemEvent({
          eventType: args.eventType ?? 'mcp_server_disconnected',
          severity: args.minSeverity ?? 'critical',
          title: 'Testowe powiadomienie krytyczne z narzędzia MCP',
          summary: 'Weryfikacja konfiguracji podpisu HMAC-SHA256 i formatu ładunku powiadomienia.',
          sourceSubsystem: 'MCP Tool mcp_critical_webhooks_manage',
          targetWebhookId: args.webhookId,
          dryRunOnly: args.dryRunOnly ?? true,
          triggeredBy: context.agent,
        })
        return okJson(dispatched)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'optimization_journal_export_pdf',
    {
      title: 'Export Agent Optimization Journal & Before/After Skill Refactorings to PDF 1.4',
      description:
        'Kompiluje i eksportuje pełny raport dziennika optymalizacji agentów (metryki Przed/Po latencji i kosztów tokenowych, diffy refaktoryzacji skilli, wzorce sekwencji Macro-Tooli, zalecenia Agent Insight Engine oraz FinOps ROI) do wielostronicowego dokumentu PDF 1.4 z pieczęcią integralności SHA-256.',
      inputSchema: z.object({
        reportTitle: z.string().min(3).max(160).optional(),
        skillSlug: z.string().max(120).optional(),
        includedSections: z
          .array(
            z.enum([
              'executive_summary',
              'refactorings_ledger',
              'macro_patterns',
              'insight_findings',
              'finops_roi',
            ]),
          )
          .min(1)
          .max(5)
          .optional(),
        includeDiffExcerpts: z.boolean().optional(),
        includeBase64Pdf: z.boolean().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const report = await deps.journal.exportOptimizationJournalPdfReport(
          {
            traces: deps.traces,
            runs: deps.runs,
            patternAnalyzer: deps.patternAnalyzer,
            roiEngine: deps.roiEngine,
            artifacts: deps.artifacts,
            goals: deps.goals,
          },
          {
            reportTitle: args.reportTitle,
            skillSlug: args.skillSlug,
            includedSections: args.includedSections,
            includeDiffExcerpts: args.includeDiffExcerpts,
            generatedBy: context.agent,
          },
        )
        return okJson({
          ...report,
          compiledPdfDocument:
            args.includeBase64Pdf === false
              ? {
                  ...report.compiledPdfDocument,
                  base64Pdf: '[omitted_when_includeBase64Pdf_false]',
                }
              : report.compiledPdfDocument,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}










