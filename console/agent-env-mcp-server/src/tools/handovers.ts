import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { outputSchemaFor } from '../lib/output-schemas.js'

import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { HandoverStore } from '../store/handovers.js'
import type { ResumeStore } from '../store/resume.js'
import type { TraceStore } from '../store/traces.js'

export function registerHandoverTools(
  server: McpServer,
  handovers: HandoverStore,
  traces: TraceStore,
  context: AgentContext,
  resume?: ResumeStore,
): void {
  server.registerTool(
    'handover_save',
    {
      title: 'Save a session handover note',
      description: 'Record completed work, next steps, blockers, and artifacts for the next agent session.',
      inputSchema: z.object({
        title: z.string().min(1).max(200),
        summary: z.string().min(1).max(10_000),
        done: z.array(z.string().max(400)).optional().default([]),
        next: z.array(z.string().max(400)).optional().default([]),
        blockers: z.array(z.string().max(400)).optional().default([]),
        artifacts: z.array(z.string().max(400)).optional().default([]),
      }),
      outputSchema: outputSchemaFor('handover_save'),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await handovers.save({
          sessionId: context.sessionId,
          agent: context.agent,
          title: args.title,
          summary: args.summary,
          done: args.done,
          next: args.next,
          blockers: args.blockers,
          artifacts: args.artifacts,
        })
        traces.record({
          sessionId: context.sessionId,
          agent: context.agent,
          kind: 'session-end',
          status: 'ok',
        })
        if (resume) {
          await resume
            .mark({
              at: record.updatedAt,
              sessionId: context.sessionId,
              agent: context.agent,
              action: 'handover_save',
              kind: 'handover',
              id: record.id,
              title: record.title,
            })
            .catch(() => undefined)
        }
        return okJson({ handover: record })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'handover_list',
    {
      title: 'List recent session handovers',
      description: 'List saved handover notes ordered by most recent update.',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(100).optional().default(20),
      }),
      outputSchema: outputSchemaFor('handover_list'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const items = await handovers.list(args.limit)
        return okJson({ count: items.length, handovers: items })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'handover_read',
    {
      title: 'Read a handover by ID or session ID',
      description: 'Retrieve full details of a saved handover note.',
      inputSchema: z.object({
        id: z.string().min(1).max(120),
      }),
      outputSchema: outputSchemaFor('handover_read'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await handovers.read(args.id)
        if (!record) return fail(`Handover "${args.id}" not found.`)
        return okJson({ handover: record })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
