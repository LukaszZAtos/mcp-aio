import { randomBytes } from 'node:crypto'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { SESSION_BUDGET_IDLE_MS, perCallBudgetSnapshot, tokenBudgetFromConfig, tokenBudgetSnapshot, type TokenBudgetSnapshot } from '../lib/token-budget.js'
import type { FeedbackStore } from '../store/feedback.js'
import type { HandoverStore } from '../store/handovers.js'
import type { SkillGateService } from '../store/skill-gate.js'
import type { OwnerAccess } from '../store/access.js'
import type { TraceStore } from '../store/traces.js'
import type { UsageLearningStore } from '../store/usage-learning.js'

export type TraceContext = AgentContext & { ownerId?: string | null; artifactOperator?: boolean }

/** R199: same owner rule as the REST routes; stdio/unidentified callers keep the operator view. */
function traceAccessFor(context: TraceContext): OwnerAccess | undefined {
  if (context.artifactOperator === true) return { ownerId: context.ownerId ?? null, operator: true }
  if (context.ownerId) return { ownerId: context.ownerId, operator: false }
  return undefined
}

export function newSessionId(): string {
  return `ses_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`
}

export interface LastCallBudget extends TokenBudgetSnapshot {
  tool: string
  ts: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  resultTokens: number
  measured: boolean
  source: 'measured' | 'estimated'
  tokenizer: string | null
  tokenizerEncoding: string | null
  tokenizerVersion: string | null
  /** Visible reason when source is estimated; null when measured. */
  measurementReason: string | null
}

export interface UsageBudget extends TokenBudgetSnapshot {
  sessionId: string
  perCallTokens: number
  sessionCalls: number
  sessionResultTokens: number
  lastCall: LastCallBudget | null
}

/**
 * One definition of the session token budget shared by `usage_report` and the
 * console `/api/costs` endpoint. `lastCall` carries the split into input and
 * output tokens, the tool, the time and whether the numbers were measured or
 * estimated; the console never reads a trace event to guess them.
 */
export async function buildUsageBudget(
  traces: TraceStore,
  config: Config | undefined,
  sessionId: string,
  access?: OwnerAccess,
): Promise<UsageBudget> {
  const [usage, current, events] = await Promise.all([
    traces.sessionTokenUsage(sessionId, access),
    // The same window the hard stop uses.
    traces.sessionTokenUsage(sessionId, access, SESSION_BUDGET_IDLE_MS),
    traces.read({ sessionId, limit: 2000, access }),
  ])
  const budget = config ? tokenBudgetFromConfig(config) : tokenBudgetFromConfig({})
  const lastEvent = events.find((event) => event.kind === 'tool' && event.meta?.dispatched !== true)
  let lastCall: LastCallBudget | null = null
  if (lastEvent) {
    const outputTokens = typeof lastEvent.resultTokens === 'number' && Number.isFinite(lastEvent.resultTokens)
      ? Math.max(0, lastEvent.resultTokens)
      : Math.max(0, Math.ceil((lastEvent.outputChars ?? 0) / 4))
    const totalTokens = typeof lastEvent.tokens === 'number' && Number.isFinite(lastEvent.tokens)
      ? Math.max(0, lastEvent.tokens)
      : outputTokens
    const inputTokens = Math.max(0, totalTokens - outputTokens)
    const measured =
      lastEvent.tokensMeasured === true || lastEvent.meta?.tokensMeasured === true
    const tokenizer =
      lastEvent.tokenizer ??
      (typeof lastEvent.meta?.tokenizer === 'string' ? (lastEvent.meta.tokenizer as string) : null)
    const tokenizerEncoding =
      lastEvent.tokenizerEncoding ??
      (typeof lastEvent.meta?.tokenizerEncoding === 'string' ? (lastEvent.meta.tokenizerEncoding as string) : null)
    const tokenizerVersion =
      lastEvent.tokenizerVersion ??
      (typeof lastEvent.meta?.tokenizerVersion === 'string' ? (lastEvent.meta.tokenizerVersion as string) : null)
    const measurementReason = measured
      ? null
      : lastEvent.tokenEstimateReason ??
        (typeof lastEvent.meta?.tokenEstimateReason === 'string'
          ? (lastEvent.meta.tokenEstimateReason as string)
          : 'trace event has no tokenizer measurement; used ceil(chars/4) estimate')
    lastCall = {
      ...perCallBudgetSnapshot(outputTokens, budget),
      tool: lastEvent.tool ?? 'unknown',
      ts: lastEvent.ts,
      inputTokens,
      outputTokens,
      totalTokens,
      resultTokens: outputTokens,
      measured,
      source: measured ? 'measured' : 'estimated',
      tokenizer,
      tokenizerEncoding,
      tokenizerVersion,
      measurementReason,
    }
  }
  return {
    sessionId,
    ...tokenBudgetSnapshot(current.tokens, budget),
    perCallTokens: budget.perCallTokens,
    sessionCalls: usage.calls,
    sessionResultTokens: usage.resultTokens,
    lastCall,
  }
}

export function registerTraceTools(
  server: McpServer,
  traces: TraceStore,
  context: TraceContext,
  handovers?: HandoverStore,
  config?: Config,
  skillGate?: SkillGateService,
  usageLearning?: UsageLearningStore,
  catalogTools?: () => string[],
  feedback?: FeedbackStore,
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
        skillName: z.string().max(200).optional().describe('R10: attribute this event to a skill run'),
        skillSlug: z.string().max(200).optional().describe('R10: skill slug for the run (defaults to skillName)'),
        runId: z.string().max(120).optional().describe('R10: unique run id; the same run id is never counted twice'),
        calls: z.number().int().min(0).max(1000).optional().describe('R10: tool calls made in this skill run'),
        cancelledByUser: z.boolean().optional().describe('R10: true when the user cancelled or rolled back the run'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const runId = args.runId ?? `run_${randomBytes(6).toString('hex')}`
        const hasSkill = Boolean(args.skillName || args.skillSlug)
        const meta: Record<string, unknown> | undefined = hasSkill
          ? {
              skillSlug: args.skillSlug ?? args.skillName,
              skillName: args.skillName ?? args.skillSlug,
              skillRunId: runId,
              calls: args.calls ?? 1,
              cancelledByUser: args.cancelledByUser ?? false,
            }
          : undefined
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
          ...(args.tokens !== undefined ? { resultTokens: args.tokens } : {}),
          ...(meta ? { meta } : {}),
        })
        await traces.waitForPending()
        if (skillGate && hasSkill) {
          await skillGate.observeTraceEvent(event)
        }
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
      description:
        'Return aggregate tool call counts, token totals, and error rates, plus tokenBudget for the session. tokenBudget.lastCall names the last non-dispatched tool call with inputTokens, outputTokens, totalTokens, ts, tool, measured/source (measured or estimated), tokenizer/tokenizerEncoding/tokenizerVersion, and measurementReason when estimated (ceil(chars/4) fallback) so callers never guess from output size.',
      inputSchema: z.object({
        sessionId: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const budgetSessionId = args.sessionId ?? context.sessionId
        const [summary, analysis, tokenBudget] = await Promise.all([
          traces.summary(),
          traces.analyze({ sessionId: args.sessionId, limit: 1000 }),
          buildUsageBudget(traces, config, budgetSessionId),
        ])
        return okJson({
          summary,
          totals: analysis.totals,
          topTools: analysis.tools.slice(0, 10),
          insights: analysis.insights,
          tokenBudget,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'usage_learning_report',
    {
      title: 'Show where tokens are wasted and what the server learned',
      description:
        'Read-only report from local usage learning in AGENT_ENV_HOME: the most expensive tools by result tokens, tool_search queries with zero hits, tools never called, per-tool calls/errors/average result tokens/last use, search outcomes, top tool transitions with hint follow stats, estimated steps saved, failed calls (unknown tool, validation, missing field, wrong type) by tool and kind with top pairs and one English example, ranking weight and pinned tools, and searchOverhead: anonymous per-session/window tool_search/tool_describe/tool_dispatch counts, search result tokens, estimated saved schema tokens, ratios and percentages. searchOverhead is a measurement, not ranking input and not a tool rule. No data leaves this machine; AGENT_ENV_USAGE_LEARNING=0 turns learning off.',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(50).optional().default(10),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!usageLearning) {
          return fail('Usage learning is not available in this server instance.')
        }
        const report = usageLearning.report({
          limit: args.limit,
          catalogTools: catalogTools ? catalogTools() : undefined,
        })
        return okJson({
          ...report,
          feedback: feedback ? await feedback.summary() : null,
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
        'Read the real trace and show where tokens go: the most expensive tools and profiles (average tokens per task), the projected saving of running the same full-profile tasks on the 3-tool gateway profile, and one data-backed recommendation. gatewaySavings names gatewayMetaOverheadPerCall and gatewayMetaOverheadTotal only when dispatchMeasured is true (dispatchSamples at least 5); otherwise both are null and dispatchReason says why, while a measured zero means a real zero. searchOverhead reports tool_search/tool_describe/tool_dispatch counts, search result tokens, estimated saved schema tokens, ratios and percentages from the trace; it is a measurement, not ranking input. byToken (R199) breaks cost down per token id with byTokenScope: an ordinary token sees only its own usage (scope own); an operator/admin sees every token plus unattributed legacy events without tokenId (scope all) and may filter with tokenId (a token id or "unattributed").',
      inputSchema: z.object({
        sessionId: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(50).optional().default(10),
        tokenId: z
          .string()
          .max(120)
          .optional()
          .describe('Operator/admin filter: one token id, or "unattributed" for legacy events without tokenId. An ordinary token always sees only its own usage.'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const report = await traces.tokenSavingsReport({
          sessionId: args.sessionId,
          limit: args.limit,
          tokenId: args.tokenId,
          access: traceAccessFor(context),
        })
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
