import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AgentContext } from '../lib/context.js'
import { describeError, fail, failCode, okJson } from '../lib/result.js'
import {
  FEEDBACK_MAX_MESSAGE_CHARS,
  FEEDBACK_TYPES,
  FeedbackRateLimitError,
  type FeedbackStore,
} from '../store/feedback.js'
import type { EventStore } from '../store/events.js'
import type { SecretStore } from '../store/secrets.js'
import type { TraceStore } from '../store/traces.js'

export interface FeedbackToolDeps {
  feedback: FeedbackStore
  traces: TraceStore
  secrets?: SecretStore
  context: AgentContext
  /** R89: lightweight feedback.created event; the message never enters it. */
  events?: EventStore
  ownerId?: () => string | null
}

/**
 * R78: one tool that lets an agent tell us what blocked or confused it, using
 * the fields of the Agent Feedback Protocol v0.1. The message is stored as
 * untrusted data and never changes ranking, approvals or any other state.
 */
export function registerFeedbackTools(server: McpServer, deps: FeedbackToolDeps): void {
  const { feedback, traces, secrets, context, events, ownerId } = deps

  server.registerTool(
    'submit_feedback',
    {
      title: 'Submit agent feedback',
      description:
        'Report what blocked or confused the agent while using MCP-AIO: a missing capability, bug, unclear documentation, unexpected response, unhelpful error or performance problem. When to use: a task was blocked or made harder and no other tool fixes it. Returns: an accepted acknowledgement with id and timestamp. Side effects: writes one redacted local feedback entry and a trace event; it never changes tool ranking or performs an action.',
      inputSchema: z.object({
        type: z.enum(FEEDBACK_TYPES),
        message: z
          .string()
          .trim()
          .min(1)
          .max(FEEDBACK_MAX_MESSAGE_CHARS)
          .describe('What prevented or complicated the task; never include credentials, personal data or private content.'),
        tool: z.string().trim().max(128).optional().describe('Related tool name, when one tool caused the friction.'),
        intent: z.string().trim().max(500).optional().describe('What the agent or user was trying to accomplish.'),
        runId: z.string().trim().max(160).optional().describe('Opaque id for this task run, to group reports.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const extraSecrets = await secrets?.rawValues().catch(() => [] as string[])
        const result = await feedback.submit({
          type: args.type,
          message: args.message,
          ...(args.tool ? { tool: args.tool } : {}),
          ...(args.intent ? { intent: args.intent } : {}),
          ...(args.runId ? { runId: args.runId } : {}),
          agent: context.agent,
          sessionId: context.sessionId,
          extraSecrets,
        })
        if (events) {
          await events.record({
            name: 'feedback.created',
            ownerId: ownerId?.() ?? null,
            data: {
              feedbackId: result.entry.id,
              feedbackType: result.entry.type,
              ...(result.entry.tool ? { tool: result.entry.tool } : {}),
            },
          }).catch(() => undefined)
        }
        traces.record({
          sessionId: context.sessionId,
          agent: context.agent,
          kind: 'custom',
          tool: 'submit_feedback',
          status: 'ok',
          meta: {
            event: 'agent_feedback',
            feedbackId: result.entry.id,
            feedbackType: result.entry.type,
            relatedTool: result.entry.tool ?? null,
            hasIntent: Boolean(result.entry.intent),
            hasRunId: Boolean(result.entry.runId),
            messageChars: result.entry.message.length,
          },
        })
        return okJson({
          id: result.entry.id,
          status: 'accepted',
          received_at: result.entry.ts,
          type: result.entry.type,
          rateLimit: { limit: result.limit, remaining: result.remaining, resetAt: result.resetAt },
        })
      } catch (error) {
        if (error instanceof FeedbackRateLimitError) {
          return failCode(
            'FEEDBACK_RATE_LIMITED',
            error.message,
            `Wait ${error.retryAfterSeconds} seconds before sending more feedback, and continue the task without blocking on this report.`,
          )
        }
        return fail(describeError(error))
      }
    },
  )
}
