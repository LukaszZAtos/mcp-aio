import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import type { HandoverStore } from '../store/handovers.js'
import type { TraceStore } from '../store/traces.js'
import type { TraceContext } from './telemetry.js'

const List = z.array(z.string().min(1).max(500)).max(50)

export function registerHandoverTools(server: McpServer, handovers: HandoverStore, traces: TraceStore, context: TraceContext): void {
  server.registerTool(
    'handover_save',
    {
      title: 'Write the session handover',
      description: `Leave a handover for whoever opens the next session. Write one before you stop: it is the cheapest way to keep a long task alive across context windows.

Args:
  - title (string): one line naming the work, e.g. "MCP server: dashboard and tokens".
  - summary (string): what happened, in a few sentences. Markdown allowed.
  - done (string[]): finished, verifiable items.
  - next (string[]): the next actions, most important first.
  - blockers (string[]): what is stuck and what would unblock it.
  - artifacts (string[]): paths, URLs, branch names, commands.
  - session_id (string): default is this session.
  - mode ("overwrite" | "append"): default "overwrite"; "append" merges lists and adds to the summary.

Returns: JSON {status: "created"|"updated", id, sessionId, title, updatedAt}.
The dashboard shows handovers next to the traces they explain; handover_list reads them back.`,
      inputSchema: z.object({
        title: z.string().min(1).max(200).describe('One line naming the work'),
        summary: z.string().max(20_000).optional(),
        done: List.optional(),
        next: List.optional(),
        blockers: List.optional(),
        artifacts: List.optional(),
        session_id: z.string().min(1).max(120).optional(),
        mode: z.enum(['overwrite', 'append']).default('overwrite'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { created, handover } = await handovers.save({
          sessionId: args.session_id ?? context.sessionId,
          agent: context.agent,
          title: args.title,
          ...(args.summary !== undefined ? { summary: args.summary } : {}),
          ...(args.done ? { done: args.done } : {}),
          ...(args.next ? { next: args.next } : {}),
          ...(args.blockers ? { blockers: args.blockers } : {}),
          ...(args.artifacts ? { artifacts: args.artifacts } : {}),
          mode: args.mode,
        })
        traces.record({
          sessionId: handover.sessionId,
          agent: context.agent,
          kind: 'custom',
          tool: 'handover_save',
          status: 'ok',
          args: `saved "${handover.title}"`,
        })
        return okJson({
          status: created ? 'created' : 'updated',
          id: handover.id,
          sessionId: handover.sessionId,
          title: handover.title,
          updatedAt: handover.updatedAt,
          counts: {
            done: handover.done.length,
            next: handover.next.length,
            blockers: handover.blockers.length,
            artifacts: handover.artifacts.length,
          },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'handover_list',
    {
      title: 'List handovers',
      description: `List session handovers, most recently updated first, without their full text.

Args:
  - limit (number): 1-200, default 20.
  - query (string): optional case-insensitive match on title, summary, agent or session id.

Returns: JSON {count, handovers: [{id, sessionId, agent, title, updatedAt, preview, counts}]}.
Read one with handover_read; start a session by reading the newest.`,
      inputSchema: z.object({
        limit: z.number().int().min(1).max(200).default(20),
        query: z.string().max(200).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const needle = args.query?.trim().toLowerCase() ?? ''
        const all = await handovers.list(200)
        const matched = needle
          ? all.filter((handover) =>
              `${handover.title}\n${handover.summary}\n${handover.agent}\n${handover.sessionId}`.toLowerCase().includes(needle),
            )
          : all
        const page = matched.slice(0, args.limit)
        return okJson({
          count: page.length,
          total: matched.length,
          handovers: page.map((handover) => ({
            id: handover.id,
            sessionId: handover.sessionId,
            agent: handover.agent,
            title: handover.title,
            updatedAt: handover.updatedAt,
            preview: `${handover.summary.replace(/\s+/g, ' ').trim().slice(0, 160)}${
              handover.summary.length > 160 ? '…' : ''
            }`,
            counts: {
              done: handover.done.length,
              next: handover.next.length,
              blockers: handover.blockers.length,
              artifacts: handover.artifacts.length,
            },
          })),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'handover_read',
    {
      title: 'Read one handover',
      description: `Read a handover in full, by id or by session id.

Args:
  - id (string): the handover id or the session id it belongs to.

Returns: JSON {id, sessionId, agent, title, summary, done, next, blockers, artifacts, createdAt, updatedAt}.
A miss lists the ids that do exist.`,
      inputSchema: z.object({
        id: z.string().min(1).max(200).describe('Handover id or session id'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const handover = await handovers.get(args.id)
        if (!handover) {
          const all = await handovers.list(10)
          const hint =
            all.length > 0
              ? `Known handovers: ${all.map((record) => record.id).join(', ')}.`
              : 'No handovers exist yet. Write one with handover_save before the session ends.'
          return fail(`No handover stored under "${args.id}".`, hint)
        }
        return okJson(handover)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
