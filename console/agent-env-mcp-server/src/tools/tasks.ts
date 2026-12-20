import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { outputSchemaFor } from '../lib/output-schemas.js'
import { mcpAppsAttachedMeta } from '../mcp-apps/spec.js'

import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { cursorField, detailField, limitField, offsetField, pageMeta, paginateItems, readPageWindow, resolveDetail } from '../lib/tool-results.js'
import type { ResumeStore } from '../store/resume.js'
import { TASK_STATUSES, type TaskStore } from '../store/tasks.js'
import type { TraceStore } from '../store/traces.js'

export function registerTaskTools(
  server: McpServer,
  tasks: TaskStore,
  _traces: TraceStore,
  context: AgentContext,
  resume?: ResumeStore,
): void {
  server.registerTool(
    'task_add',
    {
      title: 'Add a task to the shared plan',
      description: 'Create a task item tracked across agent sessions.',
      inputSchema: z.object({
        title: z.string().trim().min(1).max(300),
        note: z.string().max(2000).optional(),
        status: z.enum(TASK_STATUSES).optional().default('todo'),
      }),
      outputSchema: outputSchemaFor('task_add'),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const task = await tasks.add({
          title: args.title,
          note: args.note,
          status: args.status,
          agent: context.agent,
          sessionId: context.sessionId,
        })
        if (resume) {
          await resume
            .mark({
              at: task.updatedAt,
              sessionId: context.sessionId,
              agent: context.agent,
              action: 'task_add',
              kind: 'task',
              id: task.id,
              title: task.title,
              status: task.status,
            })
            .catch(() => undefined)
        }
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
        expectedUpdatedAt: z.string().datetime().optional().describe('Pass updatedAt from task_list to reject stale edits. On TASK_CONFLICT, reread the task.'),
        title: z.string().trim().min(1).max(300).optional(),
        status: z.enum(TASK_STATUSES).optional(),
        note: z.string().max(2000).optional(),
      }),
      outputSchema: outputSchemaFor('task_update'),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const updated = await tasks.update(args.id, {
          expectedUpdatedAt: args.expectedUpdatedAt,
          title: args.title,
          status: args.status,
          note: args.note,
          agent: context.agent,
          sessionId: context.sessionId,
        })
        if (!updated) return fail(`Task "${args.id}" not found.`)
        if (resume) {
          await resume
            .mark({
              at: updated.task.updatedAt,
              sessionId: context.sessionId,
              agent: context.agent,
              action: 'task_update',
              kind: 'task',
              id: updated.task.id,
              title: updated.task.title,
              status: updated.task.status,
            })
            .catch(() => undefined)
        }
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
        limit: limitField,
        cursor: cursorField,
        offset: offsetField,
        detail: detailField,
      }),
      outputSchema: outputSchemaFor('task_list'),
      _meta: mcpAppsAttachedMeta('task_list'),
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
        const [items, counts] = await Promise.all([tasks.list({ status: args.status, limit: 1_000_000 }), tasks.counts()])
        const page = paginateItems(items, pageArgs.window)
        const rows =
          detail === 'full'
            ? page.items
            : page.items.map((task) => ({ id: task.id, title: task.title, status: task.status }))
        return okJson({
          counts,
          count: page.returned,
          returned: page.returned,
          detail,
          ...pageMeta(page),
          tasks: rows,
        })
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
        expectedUpdatedAt: z.string().datetime().optional().describe('Pass updatedAt from task_list (detail: full) to reject stale deletes. On TASK_CONFLICT, reread the task.'),
      }),
      outputSchema: outputSchemaFor('task_remove'),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const removed = await tasks.remove(args.id, args.expectedUpdatedAt)
        return okJson({ id: args.id, removed })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
