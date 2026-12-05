import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import { INBOX_MAX_MESSAGES, type InboxMessage, type InboxStore } from '../store/inbox.js'
import type { TraceStore } from '../store/traces.js'
import type { TraceContext } from './telemetry.js'

function shape(message: InboxMessage): Record<string, unknown> {
  return {
    id: message.id,
    from: message.from,
    to: message.to,
    subject: message.subject,
    body: message.body,
    sessionId: message.sessionId,
    createdAt: message.createdAt,
    readAt: message.readAt,
    unread: message.readAt === null,
  }
}

export function registerInboxTools(server: McpServer, inbox: InboxStore, traces: TraceStore, context: TraceContext): void {
  server.registerTool(
    'agent_inbox',
    {
      title: 'Send and read messages between agents',
      description: `A mailbox per agent label: leave another session a short note ("the migration is done, run the tests", "I took task t_ab12") without touching its context window. The label in AGENT_ENV_AGENT_LABEL is the identity, and each label can only read its own mail.

Args:
  - action ("send" | "list" | "read"): what to do.
  - to (string, send): recipient agent label.
  - subject (string, send): one line, 1-200 characters.
  - body (string, send): the message, up to 4000 characters.
  - status ("unread" | "read" | "all", list): default "all"; "unread" is the queue to work through.
  - as (string, list): optional; only your own label is allowed, so a typo cannot read somebody else's inbox.
  - limit (number, list): 1-100, default 20; offset (number): default 0.
  - id (string, read): marks one message read, and returns it.

Returns: send -> {sent: true, message}; list -> {for, status, total, unread, count, messages}; read -> {message, already_read}.
Errors: reading a message addressed to another label is refused as not-yours, an unknown id lists nothing, and a list that names another agent is refused.
The inbox is one file ($AGENT_ENV_HOME/inbox.json) written under the same lock as the task plan, so a message survives a restart and an agent in another process sees it on its next call. The newest ${INBOX_MAX_MESSAGES} messages are kept; the oldest are dropped.`,
      inputSchema: z.object({
        action: z.enum(['send', 'list', 'read']).describe('send, list or read'),
        to: z.string().min(1).max(120).optional().describe('Recipient label (send)'),
        subject: z.string().min(1).max(200).optional().describe('One-line subject (send)'),
        body: z.string().max(4000).optional().describe('Message body (send)'),
        status: z.enum(['unread', 'read', 'all']).default('all').describe('Which messages to list'),
        as: z.string().min(1).max(120).optional().describe('Only your own label may be read'),
        limit: z.number().int().min(1).max(100).default(20),
        offset: z.number().int().min(0).default(0),
        id: z.string().min(1).max(120).optional().describe('Message id (read)'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (args.action === 'send') {
          if (!args.to || !args.subject || args.body === undefined) {
            return fail('Sending needs "to", "subject" and "body".', 'Example: {action: "send", to: "reviewer", subject: "migration done", body: "Tests are green; you can take t_ab12."}')
          }
          const message = await inbox.send({
            from: context.agent,
            to: args.to,
            subject: args.subject,
            body: args.body,
            sessionId: context.sessionId,
          })
          traces.record({
            sessionId: context.sessionId,
            agent: context.agent,
            kind: 'custom',
            tool: 'agent_inbox',
            status: 'ok',
            args: `sent to ${message.to}: ${message.subject}`,
          })
          return okJson({ sent: true, message: shape(message) })
        }

        const whose = args.as?.trim() || context.agent
        if (whose.toLowerCase() !== context.agent.trim().toLowerCase()) {
          return fail(
            `Refusing to read the inbox of "${whose}": this session is "${context.agent}".`,
            'An inbox belongs to its label only. Send that agent a message and let it read its own mail.',
          )
        }

        if (args.action === 'read') {
          if (!args.id) return fail('Reading a message needs "id".', 'agent_inbox with action "list" returns the ids.')
          const result = await inbox.markRead(args.id, { as: context.agent })
          if (!result.message) {
            const reason =
              result.reason === 'not-yours'
                ? `Message "${args.id}" is not addressed to "${context.agent}".`
                : `No message with id "${args.id}".`
            const unread = await inbox.unreadCount(context.agent)
            return fail(reason, `You have ${unread} unread message(s); list them with action "list", status "unread".`)
          }
          return okJson({ message: shape(result.message), already_read: result.message.readAt !== null })
        }

        const listed = await inbox.list({ to: whose, status: args.status, limit: args.limit, offset: args.offset })
        return okJson({
          for: whose,
          status: args.status,
          total: listed.total,
          unread: listed.unread,
          count: listed.messages.length,
          messages: listed.messages.map(shape),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
