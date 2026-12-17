import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { CollaborationStore } from '../store/collaborations.js'
import type { DojoScheduleStore } from '../store/dojo-scheduler.js'
import type { InteractionLogStore } from '../store/interaction-log.js'
import type { OrchestratorStore } from '../store/orchestrator.js'

export function registerDojoSchedulerAndInteractionTools(
  server: McpServer,
  deps: {
    dojoScheduler: DojoScheduleStore
    interactionLogs: InteractionLogStore
    collaborations: CollaborationStore
    orchestrator: OrchestratorStore
    onTriggerScheduledTask?: (taskId: string, source: 'mcp_tool') => Promise<unknown>
  },
  context: AgentContext,
): void {
  server.registerTool(
    'dojo_schedule_list',
    {
      title: 'List persistent Dojo background scheduled tasks and execution history',
      description:
        'List recurring cron/interval background Dojo tasks registered by agents or operators, optionally filtered by Project Orchestrator projectId.',
      inputSchema: z.object({
        projectId: z.string().max(80).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const res = await deps.dojoScheduler.listAll(args.projectId)
        return okJson({
          tasksCount: res.tasks.length,
          tasks: res.tasks,
          recentExecutions: res.executions.slice(0, 25),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_schedule_create',
    {
      title: 'Register a persistent recurring Dojo background task',
      description:
        'Register a persistent cron-like or interval-based Dojo background task that Project Orchestrator can trigger even when the user is offline.',
      inputSchema: z.object({
        name: z.string().min(2).max(120),
        description: z.string().max(500).optional(),
        cronExpr: z
          .string()
          .max(60)
          .nullable()
          .optional()
          .describe('5-field cron expression e.g. "*/15 * * * *" or "0 * * * *"'),
        intervalMinutes: z.number().int().min(1).max(10_080).default(30),
        prompt: z.string().min(6).max(8000),
        skillSlug: z.string().max(120).nullable().optional(),
        allowedToolGroups: z.array(z.string().max(40)).max(20).optional(),
        maxSteps: z.number().int().min(2).max(30).default(8),
        maxTokenBudget: z.number().int().min(1000).max(150_000).default(24_000),
        projectId: z.string().max(80).nullable().optional(),
        workstreamId: z.string().max(80).nullable().optional(),
        priority: z.enum(['critical', 'high', 'normal', 'low']).default('normal'),
        enabled: z.boolean().default(true),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (args.projectId) {
          const proj = await deps.orchestrator.getProject(args.projectId)
          if (!proj) {
            return fail(`Projekt orkiestratora "${args.projectId}" nie istnieje.`)
          }
        }
        const task = await deps.dojoScheduler.createTask({
          ...args,
          registeredByAgent: context.agent,
        })
        return okJson({
          registered: true,
          task,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_schedule_toggle',
    {
      title: 'Enable or pause a persistent Dojo scheduled task',
      description: 'Enable or pause a registered Dojo background task by taskId.',
      inputSchema: z.object({
        taskId: z.string().min(4).max(80),
        enabled: z.boolean(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const task = await deps.dojoScheduler.updateTask(args.taskId, { enabled: args.enabled })
        return okJson({ task })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_schedule_run_now',
    {
      title: 'Trigger a Dojo scheduled task immediately',
      description:
        'Execute a scheduled Dojo background task right now (if live scheduler hook is attached) or arm nextRunAt immediately for the background loop.',
      inputSchema: z.object({
        taskId: z.string().min(4).max(80),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (deps.onTriggerScheduledTask) {
          const outcome = await deps.onTriggerScheduledTask(args.taskId, 'mcp_tool')
          return okJson({ triggeredImmediately: true, outcome })
        }
        const task = await deps.dojoScheduler.updateTask(args.taskId, {
          enabled: true,
          nextRunAt: new Date().toISOString(),
        })
        return okJson({
          triggeredImmediately: false,
          queuedForNextSchedulerTick: true,
          task,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'dojo_schedule_delete',
    {
      title: 'Delete a persistent Dojo scheduled task',
      description: 'Remove a Dojo scheduled background task by taskId.',
      inputSchema: z.object({
        taskId: z.string().min(4).max(80),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const outcome = await deps.dojoScheduler.deleteTask(args.taskId)
        return okJson(outcome)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'interaction_log_query',
    {
      title: 'Query multi-agent dialogue and task partitioning interaction logs',
      description:
        'Audit multi-agent dialogue traces, shared memory handoffs, and task partitioning with full-text search, status breakdown, multi-tag filtering, AI operator filters (speakerRole, tool, duration/token bounds, evidence flags), and execution time summary (avg, P50, P95, buckets, slowest tools).',
      inputSchema: z.object({
        collaborationId: z.string().max(80).optional(),
        projectId: z.string().max(80).optional(),
        speaker: z.string().max(80).optional(),
        speakerRole: z.enum(['alpha', 'beta', 'operator', 'system', 'orchestrator_agent']).optional(),
        tool: z.string().max(120).optional(),
        kind: z.string().max(120).optional(),
        statuses: z
          .array(z.enum(['completed', 'in_progress', 'pending_approval', 'warning', 'error']))
          .max(5)
          .optional(),
        tags: z.array(z.string().trim().min(1).max(48)).max(20).optional(),
        tagMode: z.enum(['all', 'any']).optional(),
        source: z.enum(['collab_runner', 'orchestrator', 'manual_mcp', 'collab_backfill']).optional(),
        search: z.string().max(300).optional(),
        searchMode: z.enum(['all_terms', 'any_term', 'exact_phrase']).optional(),
        searchScope: z.enum(['all', 'content_args', 'agents_tools', 'artifacts']).optional(),
        savedQueryId: z.string().max(80).optional(),
        includeSavedQueries: z.boolean().optional().default(false),
        minTokens: z.number().int().min(0).max(10_000_000).optional(),
        maxTokens: z.number().int().min(0).max(10_000_000).optional(),
        minDurationMs: z.number().int().min(0).max(3_600_000).optional(),
        maxDurationMs: z.number().int().min(0).max(3_600_000).optional(),
        onlyWithTool: z.boolean().optional(),
        onlyWithSharedMemory: z.boolean().optional(),
        onlyWithPaths: z.boolean().optional(),
        onlyMeasuredDuration: z.boolean().optional(),
        sortBy: z.enum(['newest', 'oldest', 'relevance', 'tokens', 'duration_desc', 'duration_asc']).optional(),
        dateFrom: z.string().max(64).optional(),
        dateTo: z.string().max(64).optional(),
        limit: z.number().int().min(1).max(300).default(80),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        let appliedSavedQuery = null
        if (args.savedQueryId) {
          appliedSavedQuery = await deps.interactionLogs.getSavedQuery(args.savedQueryId)
          if (!appliedSavedQuery) {
            return fail(`Zapisane zapytanie "${args.savedQueryId}" nie istnieje.`)
          }
        }
        const sf = appliedSavedQuery?.filters ?? {}
        const result = await deps.interactionLogs.query({
          collaborations: deps.collaborations,
          orchestrator: deps.orchestrator,
          collaborationId: args.collaborationId ?? sf.collaborationId,
          projectId: args.projectId ?? sf.projectId,
          speaker: args.speaker ?? sf.speaker,
          speakerRole: args.speakerRole ?? (sf.speakerRole || undefined),
          tool: args.tool ?? sf.tool,
          kind: args.kind ?? sf.kind,
          statuses: args.statuses ?? sf.statuses,
          tags: args.tags ?? sf.tags,
          tagMode: args.tagMode ?? sf.tagMode,
          source: args.source ?? (sf.source || undefined),
          search: args.search ?? sf.q,
          searchMode: args.searchMode ?? sf.searchMode,
          searchScope: args.searchScope ?? sf.searchScope,
          minTokens: args.minTokens ?? (typeof sf.minTokens === 'number' ? sf.minTokens : undefined),
          maxTokens: args.maxTokens ?? (typeof sf.maxTokens === 'number' ? sf.maxTokens : undefined),
          minDurationMs:
            args.minDurationMs ?? (typeof sf.minDurationMs === 'number' ? sf.minDurationMs : undefined),
          maxDurationMs:
            args.maxDurationMs ?? (typeof sf.maxDurationMs === 'number' ? sf.maxDurationMs : undefined),
          onlyWithTool: args.onlyWithTool ?? sf.onlyWithTool,
          onlyWithSharedMemory: args.onlyWithSharedMemory ?? sf.onlyWithSharedMemory,
          onlyWithPaths: args.onlyWithPaths ?? sf.onlyWithPaths,
          onlyMeasuredDuration: args.onlyMeasuredDuration ?? sf.onlyMeasuredDuration,
          sortBy: args.sortBy ?? sf.sortBy,
          dateFrom: args.dateFrom,
          dateTo: args.dateTo,
          limit: args.limit,
        })
        const savedQueries = args.includeSavedQueries
          ? await deps.interactionLogs.listSavedQueries()
          : undefined
        return okJson({
          summary: result.summary,
          facets: result.facets,
          queryMeta: result.queryMeta,
          entries: result.entries,
          collaborationsCount: result.collaborations.length,
          ...(appliedSavedQuery
            ? {
                appliedSavedQuery: {
                  id: appliedSavedQuery.id,
                  name: appliedSavedQuery.name,
                  highlightPhrases: appliedSavedQuery.filters.highlightPhrases ?? [],
                },
              }
            : {}),
          ...(savedQueries ? { savedQueries } : {}),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
