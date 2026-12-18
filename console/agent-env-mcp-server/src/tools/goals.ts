import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { cursorField, detailField, limitField, offsetField, pageMeta, paginateItems, readPageWindow, resolveDetail } from '../lib/tool-results.js'
import { MESSAGES } from '../lib/messages.js'
import type { EvalStore } from '../store/evals.js'
import {
  GOAL_CRITERION_KINDS,
  GOAL_PRIORITIES,
  GOAL_STATUSES,
  type GoalStore,
} from '../store/goals.js'
import type { GraphStore } from '../store/graph.js'
import type { MemoryStore } from '../store/memory.js'
import type { SkillStore } from '../store/skills.js'
import type { TaskStore } from '../store/tasks.js'

const criterionInputSchema = z.object({
  title: z.string().min(1).max(240).describe('What must be true for this criterion to pass'),
  kind: z
    .enum(GOAL_CRITERION_KINDS)
    .default('manual')
    .describe('Verification mechanism: file_exists, memory_key, skill_exists, task_done, eval_passed, or manual'),
  target: z
    .string()
    .max(300)
    .optional()
    .nullable()
    .describe('Workspace relative file path, memory key, skill slug, task ID, or eval suite ID'),
  expectedText: z
    .string()
    .max(300)
    .optional()
    .nullable()
    .describe('Optional exact text fragment expected inside the file, memory note, or skill'),
})

export function registerGoalTools(
  server: McpServer,
  deps: {
    goals: GoalStore
    config: Config
    memory: MemoryStore
    skills: SkillStore
    tasks: TaskStore
    evals: EvalStore
    graph?: GraphStore
  },
  context: { sessionId: string; agent: string },
): void {
  const verifyDeps = {
    config: deps.config,
    memory: deps.memory,
    skills: deps.skills,
    tasks: deps.tasks,
    evals: deps.evals,
  }

  server.registerTool(
    'goal_create',
    {
      title: 'Define a verifiable goal with acceptance criteria',
      description:
        'Create a persistent goal with objective, priority, and machine-verifiable acceptance criteria (file_exists, memory_key, skill_exists, task_done, eval_passed, or manual). Optionally generates linked workspace tasks automatically.',
      inputSchema: z.object({
        title: z.string().min(2).max(160),
        objective: z.string().min(4).max(4000),
        priority: z.enum(GOAL_PRIORITIES).optional().default('medium'),
        tags: z.array(z.string().min(1).max(40)).max(20).optional().default([]),
        criteria: z.array(criterionInputSchema).max(30).optional().default([]),
        linkedTaskIds: z.array(z.string().min(1).max(80)).max(50).optional().default([]),
        linkedMemoryKeys: z.array(z.string().min(1).max(200)).max(50).optional().default([]),
        linkedSkillSlugs: z.array(z.string().min(1).max(120)).max(30).optional().default([]),
        createTasksFromCriteria: z
          .boolean()
          .optional()
          .default(false)
          .describe('Automatically create linked tasks in TaskStore for each criterion'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const linkedTaskIds = [...(args.linkedTaskIds ?? [])]
        const createdTasks: Array<{ id: string; title: string }> = []
        if (args.createTasksFromCriteria && args.criteria.length > 0) {
          for (const crit of args.criteria.slice(0, 15)) {
            const task = await deps.tasks.add({
              title: `[Goal: ${args.title.slice(0, 40)}] ${crit.title}`,
              note: crit.target ? `Criterion ${crit.kind}: ${crit.target}` : `Criterion ${crit.kind}`,
              agent: context.agent,
            })
            linkedTaskIds.push(task.id)
            createdTasks.push({ id: task.id, title: task.title })
          }
        }

        const goal = await deps.goals.create({
          title: args.title,
          objective: args.objective,
          priority: args.priority,
          tags: args.tags,
          criteria: args.criteria,
          linkedTaskIds,
          linkedMemoryKeys: args.linkedMemoryKeys,
          linkedSkillSlugs: args.linkedSkillSlugs,
          ownerAgent: context.agent,
        })

        // Cross-link artifacts in GraphStore for unified knowledge discovery
        if (deps.graph) {
          for (const mk of goal.linkedMemoryKeys) {
            await deps.graph
              .addEdge({
                fromKind: 'memory',
                fromId: mk,
                toKind: 'task',
                toId: goal.id,
                relation: 'relates_to',
                note: `Linked to goal: ${goal.title}`,
                author: context.agent,
              })
              .catch(() => undefined)
          }
          for (const sk of goal.linkedSkillSlugs) {
            await deps.graph
              .addEdge({
                fromKind: 'skill',
                fromId: sk,
                toKind: 'task',
                toId: goal.id,
                relation: 'relates_to',
                note: `Supports goal: ${goal.title}`,
                author: context.agent,
              })
              .catch(() => undefined)
          }
        }

        return okJson({ goal, createdTasks })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'goal_list',
    {
      title: 'List defined goals and progress metrics',
      description: 'Return all persistent goals sorted by status and priority, with completion percentage, unmet criteria count, and next recommended action.',
      inputSchema: z.object({
        status: z.enum(GOAL_STATUSES).optional(),
        priority: z.enum(GOAL_PRIORITIES).optional(),
        limit: limitField,
        cursor: cursorField,
        offset: offsetField,
        detail: detailField,
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const pageArgs = readPageWindow(
          { cursor: args.cursor, offset: args.offset, limit: args.limit },
          { defaultLimit: 40, maxLimit: 500 },
        )
        if (pageArgs.error) return pageArgs.error
        const detail = resolveDetail(args.detail)
        const [items, counts] = await Promise.all([
          deps.goals.list({ status: args.status, priority: args.priority, limit: 1_000_000 }),
          deps.goals.counts(),
        ])
        const page = paginateItems(items, pageArgs.window)
        const rows =
          detail === 'full'
            ? page.items.map((g) => ({
                id: g.id,
                title: g.title,
                status: g.status,
                priority: g.priority,
                progressPct: g.progressPct,
                passedCriteria: g.criteria.filter((c) => c.status === 'passed').length,
                totalCriteria: g.criteria.length,
                nextAction: g.nextAction,
                tags: g.tags,
                updatedAt: g.updatedAt,
              }))
            : page.items.map((g) => ({ id: g.id, title: g.title, status: g.status }))
        return okJson({
          counts,
          count: page.returned,
          returned: page.returned,
          detail,
          ...pageMeta(page),
          goals: rows,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'goal_get',
    {
      title: 'Inspect a single goal with criteria and checkpoints',
      description: 'Return the complete GoalRecord including all acceptance criteria, verification evidence, linked artifacts, and decision checkpoints.',
      inputSchema: z.object({
        goalId: z.string().min(1).max(80),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const goal = await deps.goals.get(args.goalId)
        if (!goal) return fail(`Goal "${args.goalId}" not found.`)
        return okJson({ goal })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'goal_verify',
    {
      title: 'Deterministically verify goal acceptance criteria against live state',
      description:
        'Check every automated criterion (file_exists, memory_key, skill_exists, task_done, eval_passed) against the live workspace and stores, update progressPct, auto-promote to achieved when 100% pass, and return exact remaining actions.',
      inputSchema: z.object({
        goalId: z.string().min(1).max(80),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await deps.goals.verify(args.goalId, verifyDeps, context.agent)
        return okJson(result)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'goal_update',
    {
      title: 'Update goal status, criteria, or linked artifacts',
      description:
        'Modify a goal title/objective/status/priority/nextAction, append new verifiable criteria, manually mark a criterion passed/failed with evidence, or attach linked tasks, memory keys, and skills.',
      inputSchema: z.object({
        goalId: z.string().min(1).max(80),
        title: z.string().min(2).max(160).optional(),
        objective: z.string().min(4).max(4000).optional(),
        status: z.enum(GOAL_STATUSES).optional(),
        priority: z.enum(GOAL_PRIORITIES).optional(),
        tags: z.array(z.string().min(1).max(40)).max(20).optional(),
        nextAction: z.string().max(500).nullable().optional(),
        addCriteria: z.array(criterionInputSchema).max(20).optional(),
        updateCriterion: z
          .object({
            criterionId: z.string().min(1).max(80),
            status: z.enum(['pending', 'passed', 'failed']).optional(),
            evidence: z.string().max(600).nullable().optional(),
            title: z.string().min(1).max(240).optional(),
          })
          .optional(),
        linkTaskIds: z.array(z.string().min(1).max(80)).max(30).optional(),
        linkMemoryKeys: z.array(z.string().min(1).max(200)).max(30).optional(),
        linkSkillSlugs: z.array(z.string().min(1).max(120)).max(20).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const updated = await deps.goals.update(args.goalId, {
          title: args.title,
          objective: args.objective,
          status: args.status,
          priority: args.priority,
          tags: args.tags,
          nextAction: args.nextAction,
          addCriteria: args.addCriteria,
          updateCriterion: args.updateCriterion,
          linkTaskIds: args.linkTaskIds,
          linkMemoryKeys: args.linkMemoryKeys,
          linkSkillSlugs: args.linkSkillSlugs,
        })
        if (!updated) return fail(`Goal "${args.goalId}" not found.`)
        return okJson({ goal: updated })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'goal_log_progress',
    {
      title: 'Record a progress checkpoint, decision, or blocker on a goal',
      description:
        'Append a structured checkpoint (progress, decision, or blocker) to a goal so future sessions never lose context or repeat dead ends.',
      inputSchema: z.object({
        goalId: z.string().min(1).max(80),
        kind: z.enum(['progress', 'decision', 'blocker']).optional().default('progress'),
        summary: z.string().min(2).max(2000),
        nextStep: z.string().max(500).optional(),
        status: z.enum(GOAL_STATUSES).optional(),
        linkTaskIds: z.array(z.string().min(1).max(80)).max(20).optional(),
        linkMemoryKeys: z.array(z.string().min(1).max(200)).max(20).optional(),
        linkSkillSlugs: z.array(z.string().min(1).max(120)).max(20).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const updated = await deps.goals.logCheckpoint(args.goalId, {
          kind: args.kind,
          summary: args.summary,
          nextStep: args.nextStep ?? null,
          agent: context.agent,
          sessionId: context.sessionId,
          status: args.status,
          linkTaskIds: args.linkTaskIds,
          linkMemoryKeys: args.linkMemoryKeys,
          linkSkillSlugs: args.linkSkillSlugs,
        })
        if (!updated) return fail(`Goal "${args.goalId}" not found.`)
        return okJson({ goal: updated })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'goal_resume_brief',
    {
      title: 'Build a one-call token-budgeted execution brief for a goal',
      description:
        'Run live verification on a goal and assemble an instant continuity pack containing exact unmet criteria, linked tasks, relevant memories, matching skills, recent decisions, and the single next recommended action.',
      inputSchema: z.object({
        goalId: z.string().min(1).max(80).optional().describe('Target goal ID (defaults to highest-priority active goal)'),
        verifyFirst: z.boolean().optional().default(true).describe('Re-run live criteria verification before building brief'),
        maxChars: z.number().int().min(1000).max(24_000).optional().default(6000),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        let goalId = args.goalId?.trim() || ''
        if (!goalId) {
          const active = await deps.goals.list({ status: 'active', limit: 1 })
          const fallback = active[0] ?? (await deps.goals.list({ limit: 1 }))[0]
          if (!fallback) {
            return okJson({
              ok: true,
              goalId: null,
              goals: [],
              next: MESSAGES.goalResumeEmptyNext,
            })
          }
          goalId = fallback.id
        }
        const brief = await deps.goals.buildResumeBrief(goalId, verifyDeps, {
          verifyFirst: args.verifyFirst,
          maxChars: args.maxChars,
          actor: context.agent,
        })
        return okJson(brief)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'goal_delete',
    {
      title: 'Delete a goal permanently',
      description: 'Remove a goal and its checkpoint history from GoalStore. Protected by the Approval Gate.',
      inputSchema: z.object({
        goalId: z.string().min(1).max(80),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const removed = await deps.goals.remove(args.goalId)
        if (!removed) return fail(`Goal "${args.goalId}" not found.`)
        return okJson({ removed: true, goalId: args.goalId })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
