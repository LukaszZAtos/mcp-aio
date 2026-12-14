import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { outputSchemaFor } from '../lib/output-schemas.js'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { SkillStore } from '../store/skills.js'

export function registerSkillTools(
  server: McpServer,
  skills: SkillStore,
  _config: Config,
  context: AgentContext,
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
      }),
      outputSchema: outputSchemaFor('skill_create'),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await skills.save({
          name: args.name,
          description: args.description,
          instructions: args.instructions,
          overwrite: args.overwrite,
          reason: args.reason,
          files: args.files,
          author: context.agent,
        })
        return okJson({ skill: record })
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
}
