import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import { computeNextRunIso, validateCronExpression, type AutomationStore } from '../store/automations.js'

export function registerAutomationTools(
  server: McpServer,
  automations: AutomationStore,
  context: { sessionId: string; agent: string },
): void {
  server.registerTool(
    'cron_list',
    {
      title: 'List scheduled cron jobs and recent automation executions',
      description:
        'Return all scheduled cron jobs (intervals/expressions, next run, status) and recent automation execution history.',
      inputSchema: z.object({
        jobId: z.string().trim().min(1).optional().describe('Only this cron job and its execution history.'),
        status: z.enum(['ok', 'error']).optional().describe('Filter execution history by outcome.'),
        offset: z.number().int().min(0).default(0).describe('Offset in newest-first execution history.'),
        limit: z.number().int().min(1).max(50).default(20).describe('Maximum execution records per page.'),
        previewCron: z.string().trim().min(1).max(200).optional()
          .describe('Preview the next five runs of a five-field cron expression in server time without saving it.'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ previewCron, jobId, status, offset, limit }) => {
      try {
        if (previewCron) {
          const cronExpr = validateCronExpression(previewCron)
          const runs: string[] = []
          let cursor = Date.now()
          for (let i = 0; i < 5; i++) {
            const next = computeNextRunIso({ cronExpr, intervalMinutes: 60, enabled: true }, cursor)
            if (!next) break
            runs.push(next)
            cursor = Date.parse(next)
          }
          return okJson({ cronExpr, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, runs })
        }
        const all = await automations.listAll()
        const history = all.executions.filter(entry =>
          (!jobId || (entry.sourceType === 'cron' && entry.sourceId === jobId)) &&
          (!status || entry.status === status))
        return okJson({
          cronJobs: all.cronJobs.filter(job => !jobId || job.id === jobId),
          recentExecutions: history.slice(offset, offset + limit),
          totalExecutions: history.length,
          nextOffset: offset + limit < history.length ? offset + limit : null,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'cron_create',
    {
      title: 'Create a scheduled cron automation job',
      description:
        'Schedule a recurring agent run or MCP tool call using an interval (minutes) or 5-field cron expression. Protected by the Approval Gate.',
      inputSchema: z.object({
        name: z.string().min(1).max(100).describe('Descriptive job name'),
        intervalMinutes: z
          .number()
          .int()
          .min(1)
          .max(10_080)
          .default(60)
          .describe('Run interval in minutes (used if cronExpr is omitted)'),
        cronExpr: z.string().max(60).optional().describe('Optional 5-field cron expression (e.g. "*/30 * * * *")'),
        actionType: z.enum(['agent_run', 'mcp_tool']).default('mcp_tool'),
        prompt: z.string().max(4000).optional().describe('Prompt to run (when actionType="agent_run")'),
        toolName: z.string().max(120).optional().describe('MCP tool name to call (when actionType="mcp_tool")'),
        toolArgs: z.record(z.string(), z.unknown()).default({}).describe('Tool arguments (when actionType="mcp_tool")'),
        allowedToolGroups: z.array(z.string()).optional().describe('Allowed tool groups for agent_run'),
        enabled: z.boolean().default(true),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const job = await automations.createCronJob({
          ...args,
          author: context.agent,
        })
        return okJson({ job })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'cron_toggle',
    {
      title: 'Enable or pause a scheduled cron job',
      description: 'Pause or resume a scheduled cron job. Protected by the Approval Gate.',
      inputSchema: z.object({
        id: z.string().min(1).max(80).describe('Cron job ID'),
        enabled: z.boolean().describe('Set true to enable or false to pause'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        return okJson({
          job: await automations.toggleCronJob(args.id, args.enabled),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'cron_delete',
    {
      title: 'Delete a scheduled cron job',
      description: 'Remove a scheduled cron job permanently. Protected by the Approval Gate.',
      inputSchema: z.object({
        id: z.string().min(1).max(80).describe('Cron job ID to remove'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        return okJson(await automations.deleteCronJob(args.id))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'webhook_list',
    {
      title: 'List incoming webhook triggers',
      description:
        'Return all configured incoming webhooks (slug, action type, trigger count, last status — never plaintext secrets).',
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      try {
        const webhooks = (await automations.listWebhooks()).map(({ secretHash: _omit, ...pub }) => pub)
        return okJson({ webhooks })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'webhook_create',
    {
      title: 'Create an incoming webhook trigger',
      description:
        'Register an incoming POST /api/hooks/:slug webhook trigger authenticated by a generated bearer secret. Protected by the Approval Gate.',
      inputSchema: z.object({
        name: z.string().min(1).max(100).describe('Human-friendly webhook name'),
        slug: z.string().min(2).max(49).describe('URL slug (lowercase letters, digits, hyphens, underscores)'),
        actionType: z.enum(['agent_run', 'mcp_tool']).default('agent_run'),
        promptTemplate: z.string().max(4000).optional().describe('Prompt template using {{payload}} placeholder'),
        toolName: z.string().max(120).optional().describe('MCP tool name (when actionType="mcp_tool")'),
        toolArgs: z.record(z.string(), z.unknown()).default({}).describe('Tool arguments (when actionType="mcp_tool")'),
        allowedToolGroups: z.array(z.string()).optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const created = await automations.createWebhook({
          ...args,
          author: context.agent,
        })
        const { secretHash: _omit, ...publicWebhook } = created.webhook
        return okJson({
          webhook: publicWebhook,
          endpointPath: `/api/hooks/${created.webhook.slug}`,
          oneTimeSecret: created.secret,
          note: 'Save the one-time token: it will not be shown again. Send it in the X-Webhook-Token or Authorization: Bearer header.',
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'webhook_delete',
    {
      title: 'Delete an incoming webhook trigger',
      description: 'Remove an incoming webhook trigger by ID or slug. Protected by the Approval Gate.',
      inputSchema: z.object({
        id: z.string().min(1).max(80).describe('Webhook ID or slug to delete'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        return okJson(await automations.deleteWebhook(args.id))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
