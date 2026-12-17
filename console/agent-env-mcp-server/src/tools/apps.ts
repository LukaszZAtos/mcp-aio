import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AppsManager } from '../apps/manager.js'
import { describeError, fail, okJson, withResultLimit } from '../lib/result.js'

export function registerAppTools(server: McpServer, apps: AppsManager): void {
  server.registerTool(
    'app_deploy',
    {
      title: 'Deploy a local Docker container or compose app',
      description: 'Deploy a container image or docker-compose file managed by MCP-AIO.',
      inputSchema: z.object({
        name: z.string().min(1).max(80),
        image: z.string().max(300).optional(),
        composePath: z.string().max(400).optional(),
        port: z.number().int().min(1024).max(65535).optional(),
        containerPort: z.number().int().min(1).max(65535).optional(),
        env: z.record(z.string(), z.string()).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await apps.deploy(args)
        return okJson({ app: record })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'app_list',
    {
      title: 'List deployed Docker apps and engine status',
      description: 'Return Docker engine availability and all registered container/compose apps.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const res = await apps.list()
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'app_logs',
    {
      title: 'Fetch container logs for a deployed app',
      description: 'Read recent stdout/stderr logs from a managed container or compose stack.',
      inputSchema: z.object({
        name: z.string().min(1).max(80),
        tail: z.number().int().min(10).max(2000).optional().default(100),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const raw = await apps.logs(args.name, args.tail)
        return withResultLimit(
          okJson({ name: args.name, logs: raw, truncated: false }),
          24_000,
        )
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'app_control',
    {
      title: 'Start, stop, or restart a deployed app',
      description: 'Control the lifecycle of a deployed Docker container or compose project.',
      inputSchema: z.object({
        name: z.string().min(1).max(80),
        action: z.enum(['start', 'stop', 'restart']),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await apps.control(args.name, args.action)
        return okJson({ app: record })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'app_remove',
    {
      title: 'Remove a deployed app',
      description: 'Stop and remove a managed container/compose deployment and delete its record.',
      inputSchema: z.object({
        name: z.string().min(1).max(80),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const removed = await apps.remove(args.name)
        return okJson({ name: args.name, removed })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
