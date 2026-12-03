import { randomBytes } from 'node:crypto'

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import type { HandoverStore } from '../store/handovers.js'
import type { TraceAnalysis, TraceStore } from '../store/traces.js'

export interface TraceContext {
  sessionId: string
  agent: string
}

function note(event: unknown): string {
  const text = typeof event === 'string' ? event : JSON.stringify(event)
  return text.length > 500 ? `${text.slice(0, 500)}…` : text
}

/**
 * Turns the measured window into next-call advice. Each rule is derived from
 * this agent's own record, which is what makes the report improve as it is used:
 * repeated calls, a tool that dominates the output, failures paid for in tokens.
 */
function tokenAdvice(analysis: TraceAnalysis): string[] {
  const { totals } = analysis
  if (totals.calls === 0) return ['No calls recorded in this window yet. Do some work, then ask again.']
  const advice: string[] = []
  const byTool = new Map(analysis.tools.map((tool) => [tool.tool, tool]))

  const repeated = analysis.duplicates.reduce((sum, entry) => sum + entry.count, 0)
  const saving = analysis.duplicates.reduce((sum, entry) => sum + entry.saving, 0)
  if (repeated > 0) {
    advice.push(
      `${repeated} calls repeated identical arguments; keep the first answer (memory_set is free to read back) and reuse it instead of calling again — about ${saving} tokens saved.`,
    )
  }

  const rules: { tool: string; threshold: number; text: (average: number) => string }[] = [
    {
      tool: 'fs_read',
      threshold: 1200,
      text: (average) => `fs_read averages ~${average} tokens per call: find the section with fs_grep, then fs_read with offset/limit instead of the whole file.`,
    },
    {
      tool: 'fs_grep',
      threshold: 800,
      text: (average) => `fs_grep averages ~${average} tokens: narrow it with a path or glob and a lower max_results.`,
    },
    {
      tool: 'trace_query',
      threshold: 1200,
      text: (average) => `trace_query averages ~${average} tokens: lower limit, or use trace_analyze for aggregates instead of reading events.`,
    },
    {
      tool: 'trace_analyze',
      threshold: 1500,
      text: (average) => `trace_analyze averages ~${average} tokens: restrict it with session_id or a smaller limit.`,
    },
    {
      tool: 'memory_search',
      threshold: 700,
      text: (average) => `memory_search averages ~${average} tokens: use a narrower query, tags or a lower limit.`,
    },
    {
      tool: 'memory_list',
      threshold: 700,
      text: (average) => `memory_list averages ~${average} tokens: filter by tag or author, or lower limit.`,
    },
    {
      tool: 'skill_browse',
      threshold: 1200,
      text: (average) => `skill_browse averages ~${average} tokens: pass a query and a lower limit, and browse one source instead of all of them.`,
    },
    {
      tool: 'tool_search',
      threshold: 1000,
      text: (average) => `tool_search averages ~${average} tokens: narrow the query and lower limit; the config snippet is the expensive part.`,
    },
    {
      tool: 'browser_open',
      threshold: 1500,
      text: (average) => `browser_open averages ~${average} tokens because it returns the whole page text: read the source with fs_grep when you need one value.`,
    },
  ]
  for (const rule of rules) {
    const stat = byTool.get(rule.tool)
    if (stat && stat.averageTokens > rule.threshold) advice.push(rule.text(stat.averageTokens))
  }

  if (totals.errorTokens > 0) {
    advice.push(`~${totals.errorTokens} tokens went to failed calls: check the arguments before a call that reads a lot, and reuse the error hints.`)
  }

  const heaviest = [...analysis.tools].filter((tool) => tool.tokens > 0).sort((a, b) => b.tokens - a.tokens)[0]
  if (heaviest && totals.tokens > 0 && heaviest.tokens / totals.tokens > 0.5 && heaviest.calls > 1) {
    advice.push(
      `${heaviest.tool} produced ${Math.round((heaviest.tokens / totals.tokens) * 100)}% of the output (${heaviest.tokens} tokens): make it the first thing you shrink.`,
    )
  }

  if (advice.length === 0) {
    advice.push('Output is lean: no repeated calls, no single tool dominating, nothing wasted on failures. Keep reads narrow and hand over before the context grows.')
  }
  return advice.slice(0, 7)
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

  server.registerTool(
    'usage_report',
    {
      title: 'Review and reduce token usage',
      description: `Measure what a session spent on tool output and get concrete ways to spend less.\n\nEvery tool result is measured: characters returned and an estimated token count (characters / 4). This call aggregates that record, compares the session with the others, finds repeated identical calls and the tools that produce the most text, and turns them into advice for the next calls.\n\nArgs:\n  - session_id (string): session to inspect. Default: this session.\n  - budget_tokens (number): optional ceiling for this session's estimated output tokens, 1-2000000.\n\nReturns: JSON {scope, estimate, usage: {calls, tokens, chars, averageTokensPerCall}, budget: {limit, used, remaining, usedPct, status} | null, trend, byTool, heaviest, duplicates, advice: string[]}.\n\nRun it at the start of a long task, after a burst of large reads, or before a handover. The advice is computed from the measured history, so it reflects how this environment is actually used, not a fixed checklist.`,
      inputSchema: z.object({
        session_id: z.string().min(1).max(120).optional().describe('Session to inspect; default is this one'),
        budget_tokens: z.number().int().min(1).max(2_000_000).optional().describe('Optional ceiling for estimated output tokens'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const sessionId = args.session_id ?? context.sessionId
        const allHandovers = await handovers.list(500)
        const coverage = new Set(allHandovers.map((handover) => handover.sessionId))
        const scoped = await traces.analyze({ sessionId, limit: 2000 }, coverage)
        const overall = await traces.analyze({ limit: 2000 }, coverage)
        const advice = tokenAdvice(scoped)
        const used = scoped.totals.tokens

        let budget: { limit: number; used: number; remaining: number; usedPct: number; status: 'ok' | 'watch' | 'over' } | null = null
        if (args.budget_tokens !== undefined) {
          const limit = args.budget_tokens
          const remaining = Math.max(0, limit - used)
          const usedPct = Math.round((used / limit) * 1000) / 10
          const status: 'ok' | 'watch' | 'over' = used > limit ? 'over' : usedPct >= 80 ? 'watch' : 'ok'
          budget = { limit, used, remaining, usedPct, status }
          if (status === 'over') {
            advice.unshift(
              `Over budget by ~${used - limit} tokens: stop broad reads, write the handover now, and continue in a fresh session from that handover.`,
            )
          } else if (status === 'watch') {
            advice.unshift(`${usedPct}% of the token budget is spent; keep the remaining calls narrow.`)
          }
        }

        const others = overall.sessions.filter((session) => session.sessionId !== sessionId && session.tokens > 0)
        const trend = (() => {
          if (others.length === 0) return null
          const values = others.map((session) => session.tokens).sort((a, b) => a - b)
          const median = values[Math.floor(values.length / 2)] ?? 0
          if (median <= 0) return null
          return { otherSessions: others.length, medianTokens: median, ratio: Math.round((used / median) * 10) / 10 }
        })()

        return okJson({
          scope: { sessionId, agent: context.agent, windowEvents: scoped.window.events },
          estimate: 'Estimated tokens = returned characters / 4. Expect the real count to be 10-25% higher; use it to compare calls, not for billing.',
          usage: {
            calls: scoped.totals.calls,
            tokens: used,
            chars: scoped.tools.reduce((sum, tool) => sum + tool.outputChars, 0),
            averageTokensPerCall: scoped.totals.averageTokens,
          },
          budget,
          trend,
          // Ranked by tokens, because this report exists to show what costs
          // context: a tool with few calls but a huge output must not fall off
          // the list behind twenty cheap ones.
          byTool: [...scoped.tools].sort((a, b) => b.tokens - a.tokens || b.calls - a.calls).slice(0, 10).map((tool) => ({
            tool: tool.tool,
            calls: tool.calls,
            tokens: tool.tokens,
            averageTokens: tool.averageTokens,
            sharePct: used === 0 ? 0 : Math.round((tool.tokens / used) * 1000) / 10,
          })),
          heaviest: scoped.expensive,
          duplicates: scoped.duplicates,
          advice: advice.slice(0, 8),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

export function newSessionId(): string {
  return `s_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
}
