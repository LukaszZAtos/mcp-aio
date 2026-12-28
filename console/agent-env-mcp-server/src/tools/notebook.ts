import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AgentEfficiencyHubStore } from '../store/agent-efficiency-hub.js'
import { NOTEBOOK_STATES, type PlanningNotebookStore } from '../store/planning-notebook.js'
import type { TaskStore } from '../store/tasks.js'
import { describeError, fail, okJson } from '../lib/result.js'

const noteSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  text: z.string(),
  state: z.enum(NOTEBOOK_STATES),
  hypothesisId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

const notebookOutputSchema = z.object({
  action: z.enum(['add', 'update', 'list']),
  note: noteSchema.nullable(),
  notes: z.array(noteSchema),
  count: z.number(),
})

export function registerPlanningNotebookTool(
  server: McpServer,
  notebook: PlanningNotebookStore,
  tasks: TaskStore,
  efficiencyHub: AgentEfficiencyHubStore,
): void {
  server.registerTool(
    'planning_notebook',
    {
      title: 'Keep short planning notes linked to a task and hypothesis',
      description:
        'Add, update or list short working notes that carry a task id, a state (open, doing, blocked, done) and an optional hypothesis id. Use task_add for the shared task list and agent_efficiency_hypothesis_ledger for full hypothesis records.',
      inputSchema: z.object({
        action: z.enum(['add', 'update', 'list']),
        id: z.string().max(80).optional(),
        taskId: z.string().max(80).optional(),
        text: z.string().max(500).optional(),
        state: z.enum(NOTEBOOK_STATES).optional(),
        hypothesisId: z.string().max(120).nullable().optional(),
        limit: z.number().int().min(1).max(200).optional().default(50),
      }),
      outputSchema: notebookOutputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (args.action === 'add') {
          if (!args.taskId) return fail('taskId is required when adding a planning note. Use task_list to find a task id.')
          if (!args.text) return fail('text is required when adding a planning note.')
          const allTasks = await tasks.list({ limit: 100_000 })
          if (!allTasks.some((task) => task.id === args.taskId)) {
            return fail(`Task "${args.taskId}" not found. Use task_list to find an existing task id.`)
          }
          if (args.hypothesisId) {
            if (!(await efficiencyHub.getHypothesis(args.hypothesisId))) {
              return fail(
                `Hypothesis "${args.hypothesisId}" not found. Use agent_efficiency_hypothesis_ledger action=list to find a hypothesis id.`,
              )
            }
          }
          const note = await notebook.add({
            taskId: args.taskId,
            text: args.text,
            state: args.state,
            hypothesisId: args.hypothesisId ?? null,
          })
          return okJson({ action: 'add', note, notes: [note], count: 1 })
        }
        if (args.action === 'update') {
          if (!args.id) return fail('id is required when updating a planning note. Use planning_notebook action=list to find a note id.')
          if (args.hypothesisId) {
            if (!(await efficiencyHub.getHypothesis(args.hypothesisId))) {
              return fail(
                `Hypothesis "${args.hypothesisId}" not found. Use agent_efficiency_hypothesis_ledger action=list to find a hypothesis id.`,
              )
            }
          }
          const note = await notebook.update(args.id, {
            text: args.text,
            state: args.state,
            hypothesisId: args.hypothesisId,
          })
          if (!note) return fail(`Planning note "${args.id}" not found. Use planning_notebook action=list to list notes.`)
          return okJson({ action: 'update', note, notes: [note], count: 1 })
        }
        const notes = await notebook.list({
          taskId: args.taskId,
          state: args.state,
          hypothesisId: args.hypothesisId ?? undefined,
          limit: args.limit,
        })
        return okJson({ action: 'list', note: null, notes, count: notes.length })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
