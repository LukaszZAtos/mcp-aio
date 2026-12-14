import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { outputSchemaFor } from '../lib/output-schemas.js'

import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { TASK_STATUSES, type TaskStore } from '../store/tasks.js'
import type { TraceStore } from '../store/traces.js'

export function registerTaskTools(
  server: McpServer,
  tasks: TaskStore,
  _traces: TraceStore,
  context: AgentContext,
): void {
  server.registerTool(
    'task_add',
    {
      title: 'Add a task to the shared plan',
      description: 'Create a task item tracked across agent sessions.',
      inputSchema: z.object({
        title: z.string().min(1).max(300),
        note: z.string().max(2000).optional(),
        status: z.enum(TASK_STATUSES).optional().default('todo'),
      }),
      outputSchema: outputSchemaFor('task_add'),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const task = await tasks.add({
          title: args.title,
          note: args.note,
          status: args.status,
          agent: context.agent,
        })
        return okJson({ task })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'task_update',
    {
      title: 'Update a task status or note',
      description: 'Update title, status (todo/doing/done/dropped), or note of an existing task.',
      inputSchema: z.object({
        id: z.string().min(1).max(80),
        title: z.string().min(1).max(300).optional(),
        status: z.enum(TASK_STATUSES).optional(),
        note: z.string().max(2000).optional(),
      }),
      outputSchema: outputSchemaFor('task_update'),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const updated = await tasks.update(args.id, {
          title: args.title,
          status: args.status,
          note: args.note,
          agent: context.agent,
        })
        if (!updated) return fail(`Task "${args.id}" not found.`)
        return okJson({ task: updated.task, before: updated.before })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'task_list',
    {
      title: 'List shared tasks',
      description: 'List tasks with optional status filter and summary counts.',
      inputSchema: z.object({
        status: z.enum(TASK_STATUSES).optional(),
        limit: z.number().int().min(1).max(500).default(100),
      }),
      outputSchema: outputSchemaFor('task_list'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const [items, counts] = await Promise.all([tasks.list(args), tasks.counts()])
        return okJson({ counts, tasks: items })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'task_remove',
    {
      title: 'Remove a task',
      description: 'Permanently remove a task by ID.',
      inputSchema: z.object({
        id: z.string().min(1).max(80),
      }),
      outputSchema: outputSchemaFor('task_remove'),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const removed = await tasks.remove(args.id)
        return okJson({ id: args.id, removed })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
