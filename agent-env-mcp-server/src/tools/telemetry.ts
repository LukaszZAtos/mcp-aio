import { randomBytes } from 'node:crypto'

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import type { HandoverStore } from '../store/handovers.js'
import type { TraceStore } from '../store/traces.js'

export interface TraceContext {
  sessionId: string
  agent: string
}

function note(event: unknown): string {
  const text = typeof event === 'string' ? event : JSON.stringify(event)
  return text.length > 500 ? `${text.slice(0, 500)}…` : text
}

export function registerTraceTools(server: McpServer, traces: TraceStore, context: TraceContext, handovers: HandoverStore): void {
  server.registerTool(
    'trace_record',
    {
      title: 'Record a trace event',
      description: `Record your own step in the session trace: a command you ran outside the sandbox, a decision, a checkpoint, a timing you measured.

Every tool call is already traced automatically; use this for work that happens elsewhere (editing in an IDE, a web request, a deploy) or to annotate the timeline.

Args:
  - name (string): what you did, e.g. "deploy/preview" or "read:docs/architecture.md".
  - status ("ok" | "error"): default "ok".
  - duration_ms (number): optional, how long it took.
  - note (string): optional free text (a summary, an error message, a URL).
  - session_id (string): default is this session.

Returns: JSON {recorded: true, id, sessionId, ts}.
Read them back with trace_query, or analyse the whole window with trace_analyze.`,
      inputSchema: z.object({
        name: z.string().min(1).max(120).describe('Short name of the step'),
        status: z.enum(['ok', 'error']).default('ok'),
        duration_ms: z.number().int().min(0).max(3_600_000).optional(),
        note: z.string().max(2000).optional(),
        session_id: z.string().min(1).max(120).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const event = traces.record({
          sessionId: args.session_id ?? context.sessionId,
          agent: context.agent,
          kind: 'custom',
          tool: args.name,
          status: args.status,
          ...(args.duration_ms !== undefined ? { durationMs: args.duration_ms } : {}),
          ...(args.note ? { args: note(args.note) } : {}),
        })
        return okJson({ recorded: true, id: event.id, sessionId: event.sessionId, ts: event.ts, status: event.status })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'trace_query',
    {
      title: 'Read recent traces',
      description: `Read recorded events, oldest first within the returned window.

Args:
  - session_id (string): only this session. Default: every session.
  - tool (string): only this tool or step name.
  - status ("ok" | "error"): only successes or only failures.
  - kind ("session-start" | "session-end" | "tool" | "custom"): only this kind.
  - limit (number): 1-500, default 50 (the newest matches).

Returns: JSON {count, returned, events: [{id, ts, sessionId, agent, kind, tool, status, durationMs, args, error}]}.
Use trace_analyze for aggregates instead of reading hundreds of events.`,
      inputSchema: z.object({
        session_id: z.string().min(1).max(120).optional(),
        tool: z.string().min(1).max(120).optional(),
        status: z.enum(['ok', 'error']).optional(),
        kind: z.enum(['session-start', 'session-end', 'tool', 'custom']).optional(),
        limit: z.number().int().min(1).max(500).default(50),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const events = await traces.read({
          ...(args.session_id ? { sessionId: args.session_id } : {}),
          ...(args.tool ? { tool: args.tool } : {}),
          ...(args.status ? { status: args.status } : {}),
          ...(args.kind ? { kind: args.kind } : {}),
          limit: args.limit,
        })
        return okJson({ count: events.length, returned: events.length, events })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'trace_analyze',
    {
      title: 'Analyse the trace window',
      description: `Aggregate the recorded traces and turn them into findings.

Args:
  - session_id (string): restrict to one session.
  - limit (number): how many recent events to aggregate, 1-5000, default 2000.

Returns: JSON with totals (calls, errors, error rate, average/p50/p95/max duration), per-tool statistics, per-session lifetimes, the slowest calls, grouped failure messages, a per-day timeline, handover coverage and an "insights" array of plain sentences.

Run it when a session feels slow, before reporting on progress, or when deciding which procedure deserves a skill.`,
      inputSchema: z.object({
        session_id: z.string().min(1).max(120).optional(),
        limit: z.number().int().min(1).max(5000).default(2000),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const all = await handovers.list(500)
        const coverage = new Set(all.map((handover) => handover.sessionId))
        const analysis = await traces.analyze({ ...(args.session_id ? { sessionId: args.session_id } : {}), limit: args.limit }, coverage)
        return okJson(analysis)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

export function newSessionId(): string {
  return `s_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
}
