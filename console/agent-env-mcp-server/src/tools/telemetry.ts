import { randomBytes } from 'node:crypto'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { tokenBudgetFromConfig, tokenBudgetSnapshot } from '../lib/token-budget.js'
import type { HandoverStore } from '../store/handovers.js'
import type { TraceStore } from '../store/traces.js'

export type TraceContext = AgentContext

export function newSessionId(): string {
  return `ses_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`
}

export function registerTraceTools(
  server: McpServer,
  traces: TraceStore,
  context: TraceContext,
  handovers?: HandoverStore,
  config?: Config,
): void {
  server.registerTool(
    'trace_record',
    {
      title: 'Record a custom trace event',
      description: 'Log an off-tool milestone, error, or custom observation into the session trace log.',
      inputSchema: z.object({
        tool: z.string().min(1).max(120).optional().default('custom_note'),
        status: z.enum(['ok', 'error']).optional().default('ok'),
        durationMs: z.number().int().min(0).optional(),
        args: z.string().max(1200).optional(),
        error: z.string().max(600).optional(),
        tokens: z.number().int().min(0).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const event = traces.record({
          sessionId: context.sessionId,
          agent: context.agent,
          kind: 'custom',
          tool: args.tool,
          status: args.status,
          durationMs: args.durationMs,
          args: args.args,
          error: args.error,
          tokens: args.tokens,
        })
        await traces.waitForPending()
        return okJson({ event })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'trace_query',
    {
      title: 'Query recorded trace events',
      description: 'Read recent trace events filtered by sessionId, tool, or status.',
      inputSchema: z.object({
        sessionId: z.string().max(120).optional(),
        tool: z.string().max(120).optional(),
        status: z.enum(['ok', 'error']).optional(),
        limit: z.number().int().min(1).max(500).optional().default(50),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const events = await traces.read(args)
        return okJson({ count: events.length, events })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'trace_analyze',
    {
      title: 'Analyze trace latency, errors, and duplicate loops',
      description: 'Compute p50/p95 latency, error clusters, token usage, and repeated tool calls.',
      inputSchema: z.object({
        sessionId: z.string().max(120).optional(),
        tool: z.string().max(120).optional(),
        limit: z.number().int().min(10).max(2000).optional().default(500),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const handoverList = handovers ? await handovers.list(500) : []
        const analysis = await traces.analyze(
          { sessionId: args.sessionId, tool: args.tool, limit: args.limit },
          new Set(handoverList.map((h) => h.sessionId)),
        )
        return okJson(analysis)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'usage_report',
    {
      title: 'Summarize token and tool usage',
      description: 'Return aggregate tool call counts, token totals, and error rates.',
      inputSchema: z.object({
        sessionId: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const budgetSessionId = args.sessionId ?? context.sessionId
        const [summary, analysis, usage] = await Promise.all([
          traces.summary(),
          traces.analyze({ sessionId: args.sessionId, limit: 1000 }),
          traces.sessionTokenUsage(budgetSessionId),
        ])
        const budget = config ? tokenBudgetFromConfig(config) : tokenBudgetFromConfig({})
        const snapshot = tokenBudgetSnapshot(usage.tokens, budget)
        return okJson({
          summary,
          totals: analysis.totals,
          topTools: analysis.tools.slice(0, 10),
          insights: analysis.insights,
          tokenBudget: {
            sessionId: budgetSessionId,
            ...snapshot,
            perCallTokens: budget.perCallTokens,
            sessionCalls: usage.calls,
            sessionResultTokens: usage.resultTokens,
          },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'token_savings_report',
    {
      title: 'Report token cost and savings',
      description:
        'Read the real trace and show where tokens go: the most expensive tools and profiles (average tokens per task), the projected saving of running the same full-profile tasks on the 3-tool gateway profile, and one data-backed recommendation.',
      inputSchema: z.object({
        sessionId: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(50).optional().default(10),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const report = await traces.tokenSavingsReport({ sessionId: args.sessionId, limit: args.limit })
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
