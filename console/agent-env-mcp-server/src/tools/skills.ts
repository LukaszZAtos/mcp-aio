import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { outputSchemaFor } from '../lib/output-schemas.js'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { resolveSkills } from '../lib/skill-resolve.js'
import type { SkillStore } from '../store/skills.js'
import type { SkillGateService, SkillGateStatus } from '../store/skill-gate.js'

export function registerSkillTools(
  server: McpServer,
  skills: SkillStore,
  _config: Config,
  context: AgentContext,
  skillGate?: SkillGateService,
): void {
  server.registerTool(
    'skill_create',
    {
      title: 'Create or update a versioned skill',
      description: 'Save a reusable SKILL.md procedure with automatic v1/v2 snapshot versioning.',
      inputSchema: z.object({
        name: z.string().min(1).max(120),
        description: z.string().min(1).max(500),
        instructions: z.string().min(1).max(120_000),
        overwrite: z.boolean().optional().default(true),
        reason: z.string().max(300).optional(),
        files: z.record(z.string(), z.string()).optional(),
        triggers: z
          .array(z.string().min(2).max(80))
          .max(20)
          .optional()
          .describe('Task phrases that should resolve to this skill; replaces the stored list when provided.'),
      }),
      outputSchema: outputSchemaFor('skill_create'),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const saved = await skills.save({
          name: args.name,
          description: args.description,
          instructions: args.instructions,
          overwrite: args.overwrite,
          reason: args.reason,
          files: args.files,
          author: context.agent,
          triggers: args.triggers,
        })
        // R10: a brand-new skill starts as a candidate; an update keeps its gate status.
        if (skillGate && saved.created) {
          await skillGate.registerCandidate(saved.record.name, saved.record.slug)
        }
        return okJson({ skill: saved })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_list',
    {
      title: 'List available skills',
      description: 'List all saved skills with version counts and descriptions.',
      inputSchema: z.object({}),
      outputSchema: outputSchemaFor('skill_list'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const items = await skills.list()
        return okJson({ count: items.length, skills: items })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_read',
    {
      title: 'Read a skill',
      description: 'Read the full SKILL.md instructions and metadata of a skill.',
      inputSchema: z.object({
        name: z.string().min(1).max(120),
      }),
      outputSchema: outputSchemaFor('skill_read'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await skills.read(args.name)
        if (!record) return fail(`Skill "${args.name}" not found.`)
        return okJson({ skill: record })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_resolve',
    {
      title: 'Resolve which skills a task needs, deterministically',
      description:
        'Match a task against skill trigger phrases and names without a model, returning scored skills with the reasons for each hit and an empty list when nothing matches.',
      inputSchema: z.object({
        task: z.string().min(3).max(2000).describe('The task text, as written by the operator or the plan.'),
        limit: z.number().int().min(1).max(20).optional().default(5),
        minScore: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe('Minimum score to report a skill; the default requires at least one trigger hit.'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const registry = await skills.list()
        const resolved = resolveSkills(registry, args.task, { limit: args.limit, minScore: args.minScore })
        return okJson({
          task: args.task,
          skillsConsidered: registry.length,
          withTriggers: registry.filter((skill) => skill.triggers.length > 0).length,
          ...resolved,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_delete',
    {
      title: 'Delete a skill',
      description: 'Delete a skill and its stored version snapshots.',
      inputSchema: z.object({
        name: z.string().min(1).max(120),
      }),
      outputSchema: outputSchemaFor('skill_delete'),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const deleted = await skills.delete(args.name)
        return okJson({ name: args.name, deleted })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  if (skillGate) {
    server.registerTool(
      'skill_gate_report',
      {
        title: 'Read candidate and promoted skills with their gate numbers',
        description:
          'Read every skill in the R10 promotion registry: status (candidate, promoted, demoted or rejected), successful and failed runs, success rate, upper 95% Wilson bound, average cost against the baseline, age, and the checks still missing before promotion. New skill runs are ingested from the trace first, so a run recorded once is counted once. Promotion or demotion transitions are written to the trace as `skill_gate` events.',
        inputSchema: z.object({
          status: z.enum(['candidate', 'promoted', 'demoted', 'rejected']).optional(),
          skill: z.string().max(200).optional(),
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (args) => {
        try {
          const report = await skillGate.report({
            ...(args.status ? { status: args.status as SkillGateStatus } : {}),
            ...(args.skill ? { skill: args.skill } : {}),
          })
          return okJson(report)
        } catch (error) {
          return fail(describeError(error))
        }
      },
    )
  }
}
