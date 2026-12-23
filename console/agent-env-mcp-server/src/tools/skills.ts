import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { readFile } from 'node:fs/promises'

import { outputSchemaFor } from '../lib/output-schemas.js'
import { mcpAppsAttachedMeta } from '../mcp-apps/spec.js'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { resolveInsideReal } from '../lib/fsx.js'
import { PLAYBOOKS, playbookMarkdown } from '../lib/playbooks.js'
import { containsSecret, playbookSkillName, SKILLS_BASE_URI } from '../lib/skills-extension.js'
import type { SkillRecord, SkillStore } from '../store/skills.js'
import type { SkillGateService, SkillGateStatus } from '../store/skill-gate.js'

// Resolve only published identifiers. A URI is never a filesystem path.
function builtinSkill(identifier: string): SkillRecord | null {
  for (const playbook of PLAYBOOKS) {
    const name = playbookSkillName(playbook.id)
    const dir = `${SKILLS_BASE_URI}${name}`
    const sourceUrl = `${dir}/SKILL.md`
    if (identifier !== name && identifier !== sourceUrl) continue
    const instructions = playbookMarkdown(playbook)
    if (containsSecret(instructions)) return null
    return {
      name, slug: name, description: playbook.whenToUse, instructions,
      files: ['SKILL.md'], dir, updatedAt: '', author: null, authors: [],
      source: 'builtin', sourceUrl,
    }
  }
  return null
}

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
        })
        if (skillGate) {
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
      _meta: mcpAppsAttachedMeta('skill_list'),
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
        file: z.string().min(1).max(500).optional().describe('Extra file to read, from the files list'),
      }),
      outputSchema: outputSchemaFor('skill_read'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        // Saved names keep their meaning. The exact URI selects the bundled copy.
        const saved = args.name.startsWith('skill://') ? null : await skills.read(args.name)
        const record = saved ?? builtinSkill(args.name)
        if (!record) return fail(`Skill "${args.name}" not found.`)
        if (args.file) {
          // A bundled skill has no folder on disk.
          if (!saved) return fail(`File "${args.file}" not found in skill "${args.name}".`)
          const data = await readFile(await resolveInsideReal(record.dir, args.file)).catch(() => null)
          const text = data?.toString('utf8')
          // Binary files come back as a data URL, so no byte is lost.
          const content = data && (Buffer.from(text!, 'utf8').equals(data) && !data.includes(0)
            ? text! : `data:application/octet-stream;base64,${data.toString('base64')}`)
          if (content === null) return fail(`File "${args.file}" not found in skill "${args.name}".`)
          return okJson({ skill: { ...record, instructions: '' }, file: { path: args.file, content } })
        }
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
