import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { SkillStore } from '../store/skills.js'

export function registerSkillTools(server: McpServer, store: SkillStore, config: Config, context: AgentContext): void {
  server.registerTool(
    'skill_create',
    {
      title: 'Create or update a skill',
      description: `Save a reusable skill: a named procedure the agent can read and follow later.

Skills live in a shared library: every agent pointed at this skills directory sees them, so a routine one agent works out is available to the next. Each SKILL.md records the agent label that last wrote it and every agent that has contributed, and concurrent writes are serialised with a lock. Write the instructions as if for a colleague who has none of your context: when to use the skill, the ordered steps, the commands, the pitfalls and how to check the result.

Args:
  - name (string): short title, e.g. "release-checklist". Stored slugged (lowercase, hyphens).
  - description (string): one sentence on when to use it. This is what skill_list shows.
  - instructions (string): the skill body, markdown.
  - files (object): optional extra files, path -> content, e.g. {"templates/pr.md": "..."}.
  - overwrite (boolean): default true. Set false to refuse replacing an existing skill.

Returns: JSON {"created": boolean, "skill": {name, slug, description, updatedAt, author, authors, files}}.
Errors: "already exists" when overwrite is false; a path error when a file path tries to leave the skill folder.`,
      inputSchema: z.object({
        name: z.string().min(1).max(80).describe('Short title, e.g. "release-checklist"'),
        description: z.string().min(1).max(500).describe('One sentence: when to use this skill'),
        instructions: z.string().min(1).max(200_000).describe('The procedure, in markdown'),
        files: z.record(z.string().min(1).max(200), z.string().max(200_000)).optional().describe('Extra files: path -> content'),
        overwrite: z.boolean().default(true).describe('Replace an existing skill of the same name'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { created, record } = await store.save({
          name: args.name,
          description: args.description,
          instructions: args.instructions,
          files: args.files,
          overwrite: args.overwrite,
          author: context.agent,
        })
        return okJson({
          status: created ? 'created' : 'updated',
          skill: {
            name: record.name,
            slug: record.slug,
            description: record.description,
            updatedAt: record.updatedAt,
            author: record.author,
            authors: record.authors,
            source: record.source,
            sourceUrl: record.sourceUrl,
            instructionsChars: record.instructions.length,
            files: record.files,
          },
        })
      } catch (error) {
        const message = describeError(error)
        const hint = message.includes('already exists') ? 'Pass overwrite: true, or pick another name.' : undefined
        return fail(message, hint)
      }
    },
  )

  server.registerTool(
    'skill_list',
    {
      title: 'List skills',
      description: `List every saved skill with its description, so you can decide which procedure applies before starting a task.

Args: none.

Returns: JSON {"count": number, "skills": [{name, slug, description, updatedAt, author, authors, files}]}.
Read one with skill_read.`,
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const skills = await store.list()
        return okJson({ count: skills.length, directory: config.skillsDir, skills })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_read',
    {
      title: 'Read a skill',
      description: `Read one skill in full: its description, the instructions and the list of extra files.

Args:
  - name (string): the skill name or slug. Matching is lenient about case and punctuation.

Returns: JSON {"name", "slug", "description", "updatedAt", "author", "authors", "instructions", "files": string[]}.
Follow the instructions when they apply; if they are stale, update them with skill_create.`,
      inputSchema: z.object({
        name: z.string().min(1).max(120),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await store.read(args.name)
        if (!record) {
          const skills = await store.list()
          const hint =
            skills.length > 0
              ? `Available skills: ${skills.map((skill) => skill.name).join(', ')}.`
              : 'No skills exist yet - create one with skill_create.'
          return fail(`No skill named "${args.name}".`, hint)
        }
        return okJson({
          name: record.name,
          slug: record.slug,
          description: record.description,
          updatedAt: record.updatedAt,
          author: record.author,
          authors: record.authors,
          source: record.source,
          sourceUrl: record.sourceUrl,
          instructions: record.instructions,
          files: record.files,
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
      description: `Delete a skill and all of its files permanently.

Args:
  - name (string): the skill name or slug.

Returns: JSON {"deleted": true, "name": string}.
Errors: returns an error when the skill does not exist.`,
      inputSchema: z.object({
        name: z.string().min(1).max(120),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const deleted = await store.delete(args.name)
        if (!deleted) return fail(`No skill named "${args.name}".`, 'Run skill_list to see what exists.')
        return okJson({ deleted: true, name: args.name })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
