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
        taskId: z.string().trim().min(1).max(100).optional(),
        status: z.enum(['started', 'succeeded', 'failed', 'skipped_paused', 'skipped_budget']).optional()
          .describe('Only include executions with this status.'),
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(50).default(25),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const res = await deps.dojoScheduler.listAll(args.projectId, 400)
        const tasks = res.tasks.filter(task => !args.taskId || task.id === args.taskId)
        const history = res.executions.filter(entry =>
          (!args.taskId || entry.taskId === args.taskId) && (!args.status || entry.status === args.status))
        const end = args.offset + args.limit
        return okJson({
          tasksCount: tasks.length,
          tasks,
          recentExecutions: history.slice(args.offset, end),
          totalExecutions: history.length,
          nextOffset: end < history.length ? end : null,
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
        catchUpMissedRuns: z.boolean().default(true)
          .describe('Run once after restart if overdue. Set false to skip runs due before scheduler startup.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (args.projectId) {
          const proj = await deps.orchestrator.getProject(args.projectId)
          if (!proj) {
            return fail(`Orchestrator project "${args.projectId}" does not exist.`)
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
        'Audit multi-agent dialogue traces, shared memory handoffs, and task partitioning. Filter by collaborationId (from Agent Collaboration) or orchestrator projectId.',
      inputSchema: z.object({
        collaborationId: z.string().max(80).optional(),
        projectId: z.string().max(80).optional(),
        speaker: z.string().max(80).optional(),
        kind: z.string().max(40).optional(),
        search: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(300).default(80),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await deps.interactionLogs.query({
          collaborations: deps.collaborations,
          orchestrator: deps.orchestrator,
          collaborationId: args.collaborationId,
          projectId: args.projectId,
          speaker: args.speaker,
          kind: args.kind,
          search: args.search,
          limit: args.limit,
        })
        return okJson({
          summary: result.summary,
          entries: result.entries,
          collaborationsCount: result.collaborations.length,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
