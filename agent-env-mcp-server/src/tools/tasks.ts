import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import { TASK_STATUSES, leaseView, type Task, type TaskStore } from '../store/tasks.js'
import type { TraceStore } from '../store/traces.js'
import type { TraceContext } from './telemetry.js'

const Status = z.enum(TASK_STATUSES)

function shape(task: Task, now = Date.now()): Record<string, unknown> {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    note: task.note,
    agent: task.agent,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    lease: leaseView(task.lease, now),
  }
}

export function registerTaskTools(server: McpServer, tasks: TaskStore, traces: TraceStore, context: TraceContext): void {
  server.registerTool(
    'task_add',
    {
      title: 'Add a task to the shared plan',
      description: `Put one unit of work on the plan every agent can see. Use it the moment a multi-step job starts: the list survives the context window, and another session can pick the work up.

Args:
  - title (string): one actionable line, e.g. "Add the retry to the upload path".
  - note (string): optional detail - the file, the command, the reason.
  - status ("todo" | "doing" | "done" | "dropped"): default "todo".

Returns: JSON {status: "created", task, counts: {total, todo, doing, done, dropped, open}}.
task_list reads the plan back; task_update moves one task; the dashboard has a Tasks tab showing the same list.`,
      inputSchema: z.object({
        title: z.string().min(1).max(300).describe('One actionable line'),
        note: z.string().max(4000).optional(),
        status: Status.default('todo'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const task = await tasks.add({
          title: args.title,
          ...(args.note !== undefined ? { note: args.note } : {}),
          status: args.status,
          agent: context.agent,
        })
        traces.record({
          sessionId: context.sessionId,
          agent: context.agent,
          kind: 'custom',
          tool: 'task_add',
          status: 'ok',
          args: `added "${task.title}"`,
        })
        return okJson({ status: 'created', task: shape(task), counts: await tasks.counts() })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'task_update',
    {
      title: 'Change one task',
      description: `Move a task along the plan or rewrite it: status, title, note.

Args:
  - id (string): the task id from task_add or task_list.
  - status ("todo" | "doing" | "done" | "dropped"): "doing" when you start, "done" only when it is verified.
  - title (string): new one-line title.
  - note (string): replace the note; pass "" to clear it.

Returns: JSON {status: "updated", task, changed: [field...], counts}.
A miss lists the ids that do exist, so you can retry without another search.`,
      inputSchema: z.object({
        id: z.string().min(1).max(120).describe('Task id'),
        status: Status.optional(),
        title: z.string().min(1).max(300).optional(),
        note: z.string().max(4000).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await tasks.update(args.id, {
          ...(args.title !== undefined ? { title: args.title } : {}),
          ...(args.note !== undefined ? { note: args.note } : {}),
          ...(args.status !== undefined ? { status: args.status } : {}),
          agent: context.agent,
        })
        if (!result) {
          const known = await tasks.list({ limit: 20 })
          const hint =
            known.length > 0
              ? `Open tasks: ${known.map((task) => `${task.id} (${task.status})`).join(', ')}.`
              : 'The plan is empty; add one with task_add.'
          return fail(`No task with id "${args.id}".`, hint)
        }
        const changed = (['status', 'title', 'note'] as const).filter((field) => result.task[field] !== result.before[field])
        traces.record({
          sessionId: context.sessionId,
          agent: context.agent,
          kind: 'custom',
          tool: 'task_update',
          status: 'ok',
          args: `${result.task.id} -> ${result.task.status}`,
        })
        return okJson({
          status: 'updated',
          task: shape(result.task),
          changed: changed.length > 0 ? changed : ['agent'],
          counts: await tasks.counts(),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'task_list',
    {
      title: 'Read the shared plan',
      description: `List the plan, oldest first, with a count per status. Start here when you resume somebody else's work.

Args:
  - status ("todo" | "doing" | "done" | "dropped"): only tasks in that state.
  - query (string): case-insensitive match on title and note.
  - agent (string): only tasks last touched by that agent label.
  - limit (number): 1-500, default 100.

Returns: JSON {count, total, counts: {total, todo, doing, done, dropped, open}, tasks: [{id, title, status, note, agent, createdAt, updatedAt, lease: {owner, expiresAt, active, secondsLeft} | null}]}.
"open" is todo plus doing: the number to drive to zero before stopping.`,
      inputSchema: z.object({
        status: Status.optional(),
        query: z.string().max(200).optional(),
        agent: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(500).default(100),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const all = await tasks.list({ limit: 500 })
        const matched = await tasks.list({
          ...(args.status !== undefined ? { status: args.status } : {}),
          ...(args.query ? { query: args.query } : {}),
          ...(args.agent ? { agent: args.agent } : {}),
          limit: args.limit,
        })
        return okJson({
          count: matched.length,
          total: all.length,
          counts: {
            total: all.length,
            todo: all.filter((task) => task.status === 'todo').length,
            doing: all.filter((task) => task.status === 'doing').length,
            done: all.filter((task) => task.status === 'done').length,
            dropped: all.filter((task) => task.status === 'dropped').length,
            open: all.filter((task) => task.status === 'todo' || task.status === 'doing').length,
          },
          tasks: matched.map((task) => shape(task)),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'task_claim',
    {
      title: 'Claim a task for a while',
      description: `Take one task so no other agent works on it at the same time. While your lease runs, every other agent's claim is refused with your label; when it expires the task is free again and the next claim takes it over. Claim again to renew; that is how a long job keeps its place.\n\nArgs:\n  - id (string): the task id from task_add or task_list.\n  - ttl_minutes (number): 0.01-1440, default 30. Short leases are for a test or a quick step; a long job should renew rather than ask for hours.\n\nReturns: JSON {status: "claimed" | "renewed" | "took-over", task, lease: {owner, expiresAt, secondsLeft, active}, previous_owner}.\nErrors: an unknown id lists the ids that exist; a live lease owned by another agent is refused with its holder and expiry, and nothing is written.\nLeases survive a restart because they live in the task plan; expiry is checked when a claim or a list reads the file, so no timer has to run. task_release gives one up early.`,
      inputSchema: z.object({
        id: z.string().min(1).max(120).describe('Task id'),
        ttl_minutes: z.number().min(0.01).max(1440).default(30).describe('How long the lease lasts, in minutes'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await tasks.claim(args.id, {
          owner: context.agent,
          sessionId: context.sessionId,
          ttlMinutes: args.ttl_minutes,
        })
        if (!result.task) {
          const known = await tasks.list({ limit: 20 })
          const hint =
            known.length > 0
              ? `Open tasks: ${known.map((task) => `${task.id} (${task.status})`).join(', ')}.`
              : 'The plan is empty; add one with task_add.'
          return fail(`No task with id "${args.id}".`, hint)
        }
        if (result.heldBy) {
          return fail(
            `"${result.task.title}" is leased by ${result.heldBy.owner} until ${result.heldBy.expiresAt}.`,
            `Nothing was changed. Work on another task, or claim this one again after the lease expires (${leaseView(result.heldBy)?.secondsLeft ?? 0}s left).`,
          )
        }
        const lease = leaseView(result.task.lease)
        traces.record({
          sessionId: context.sessionId,
          agent: context.agent,
          kind: 'custom',
          tool: 'task_claim',
          status: 'ok',
          args: `${result.task.id} ${result.outcome}${result.previousOwner ? ` from ${result.previousOwner}` : ''}`,
        })
        return okJson({
          status: result.outcome,
          id: result.task.id,
          task: shape(result.task),
          lease,
          ...(result.previousOwner ? { previous_owner: result.previousOwner } : {}),
          counts: await tasks.counts(),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'task_release',
    {
      title: 'Give a claimed task back',
      description: `Drop your lease before it expires, so the next agent can pick the task up immediately instead of waiting.\n\nArgs:\n  - id (string): the task id.\n\nReturns: JSON {released: true, id, task, counts}; a task that was "doing" goes back to "todo". Releasing a task nobody holds is a no-op with released: false, so it is safe to repeat.\nErrors: a live lease held by another agent is refused and left alone; once it expires, anyone may release it.`,
      inputSchema: z.object({
        id: z.string().min(1).max(120).describe('Task id'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await tasks.release(args.id, { owner: context.agent })
        if (!result.task) {
          const known = await tasks.list({ limit: 20 })
          const hint = known.length > 0 ? `Known tasks: ${known.map((task) => task.id).join(', ')}.` : 'The plan is empty.'
          return fail(`No task with id "${args.id}".`, hint)
        }
        if (result.heldBy) {
          return fail(
            `"${result.task.title}" is leased by ${result.heldBy.owner} until ${result.heldBy.expiresAt}; not releasing it.`,
            'Only the holder can release a live lease. It can be released by anyone once it expires.',
          )
        }
        traces.record({
          sessionId: context.sessionId,
          agent: context.agent,
          kind: 'custom',
          tool: 'task_release',
          status: 'ok',
          args: `${result.task.id} released=${result.released}`,
        })
        return okJson({ released: result.released, id: result.task.id, task: shape(result.task), counts: await tasks.counts() })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'task_remove',
    {
      title: 'Remove one task',
      description: `Delete a task from the plan. Prefer status "dropped" when the reason is worth keeping; remove for a duplicate or a mistake.

Args:
  - id (string): the task id.

Returns: JSON {removed: true, id, title, counts}.
Errors: an unknown id lists the ids that do exist.`,
      inputSchema: z.object({
        id: z.string().min(1).max(120).describe('Task id'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const removed = await tasks.remove(args.id)
        if (!removed) {
          const known = await tasks.list({ limit: 20 })
          const hint = known.length > 0 ? `Known tasks: ${known.map((task) => task.id).join(', ')}.` : 'The plan is empty.'
          return fail(`No task with id "${args.id}".`, hint)
        }
        traces.record({
          sessionId: context.sessionId,
          agent: context.agent,
          kind: 'custom',
          tool: 'task_remove',
          status: 'ok',
          args: `removed "${removed.title}"`,
        })
        return okJson({ removed: true, id: removed.id, title: removed.title, counts: await tasks.counts() })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
