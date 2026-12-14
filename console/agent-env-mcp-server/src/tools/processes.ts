import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { outputSchemaFor } from '../lib/output-schemas.js'

import { describeError, fail, okJson } from '../lib/result.js'
import type { ProcessManager } from '../runtime/processes.js'

export function registerProcessTools(server: McpServer, processes: ProcessManager): void {
  server.registerTool(
    'process_list',
    {
      title: 'List managed background processes',
      description: 'Return all background processes started in this session (dev servers, watchers, workers) with PID, status, and log line counts.',
      inputSchema: z.object({}),
      outputSchema: outputSchemaFor('process_list'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const list = processes.list()
        return okJson({ count: list.length, processes: list })
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'process_start',
    {
      title: 'Start a managed background process',
      description:
        'Start a long-running command (e.g. dev server, watcher, test server) in sandbox or workspace without blocking. Inspect output later via process_logs and stop with process_stop.',
      inputSchema: z.object({
        name: z.string().max(80).optional().describe('Human-friendly process label'),
        command: z.string().min(1).max(4000).describe('Shell command to start'),
        workdir: z.enum(['sandbox', 'workspace']).default('sandbox').describe('Root directory scope'),
        cwd: z.string().max(300).default('.').describe('Relative working folder'),
        env: z.record(z.string().max(80), z.string().max(2000)).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const summary = await processes.start({
          name: args.name,
          command: args.command,
          workdir: args.workdir,
          cwd: args.cwd,
          env: args.env,
        })
        return okJson(summary)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'process_logs',
    {
      title: 'Read recent stdout/stderr logs of a background process',
      description: 'Tail the ring-buffer log lines of a managed background process.',
      inputSchema: z.object({
        id: z.string().min(1).max(40).describe('Process ID returned by process_start'),
        tail: z.number().int().min(1).max(500).default(100).describe('Number of recent lines to return'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = processes.logs(args.id, args.tail)
        return okJson(result)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'process_stop',
    {
      title: 'Stop a running background process',
      description: 'Send SIGTERM (then SIGKILL fallback) to cleanly terminate a managed background process.',
      inputSchema: z.object({
        id: z.string().min(1).max(40).describe('Process ID to stop'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const summary = await processes.stop(args.id)
        return okJson(summary)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )
}
