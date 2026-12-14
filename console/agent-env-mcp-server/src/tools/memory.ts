import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { outputSchemaFor } from '../lib/output-schemas.js'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { MemoryStore } from '../store/memory.js'

export function registerMemoryTools(
  server: McpServer,
  memory: MemoryStore,
  _config: Config,
  context: AgentContext,
): void {
  server.registerTool(
    'memory_set',
    {
      title: 'Save a persistent memory note',
      description: 'Store or append a durable note under a key with optional tags.',
      inputSchema: z.object({
        key: z.string().min(1).max(200).describe('Hierarchical key, e.g. architecture/overview'),
        value: z.string().min(1).max(100_000).describe('Note content'),
        tags: z.array(z.string().min(1).max(40)).max(20).optional().default([]),
        mode: z.enum(['overwrite', 'append']).optional().default('overwrite'),
      }),
      outputSchema: outputSchemaFor('memory_set'),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await memory.set(args.key, args.value, args.tags, args.mode, {
          author: context.agent,
          sessionId: context.sessionId,
        })
        return okJson({ record })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'memory_get',
    {
      title: 'Read a memory note by key',
      description: 'Retrieve the full value and metadata of a memory note.',
      inputSchema: z.object({
        key: z.string().min(1).max(200),
      }),
      outputSchema: outputSchemaFor('memory_get'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await memory.get(args.key)
        if (!record) {
          const corrupt = memory.corruption()
          const moved = corrupt.keys.includes(args.key.replace(/^\/+|\/+$/g, ''))
          return fail(
            moved
              ? `Memory note "${args.key}" is unreadable. It was moved to quarantine: ${corrupt.quarantineDir}. ${corrupt.recover}`
              : `Memory note "${args.key}" not found.`,
          )
        }
        return okJson({ record })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'memory_search',
    {
      title: 'Search memory notes',
      description: 'Search stored memory notes by keywords and optional tag.',
      inputSchema: z.object({
        query: z.string().max(400).default(''),
        tag: z.string().max(60).optional(),
        limit: z.number().int().min(1).max(100).default(20),
        offset: z.number().int().min(0).default(0),
      }),
      outputSchema: outputSchemaFor('memory_search'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const res = await memory.search(args)
        return okJson({ ...res, corrupt: memory.corruption() })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'memory_list',
    {
      title: 'List memory notes',
      description: 'List memory notes optionally filtered by key prefix or tag.',
      inputSchema: z.object({
        prefix: z.string().max(200).optional(),
        tag: z.string().max(60).optional(),
      }),
      outputSchema: outputSchemaFor('memory_list'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const items = await memory.list(args)
        return okJson({
          count: items.length,
          corrupt: memory.corruption(),
          items: items.map((item) => ({
            key: item.key,
            tags: item.tags,
            updatedAt: item.updatedAt,
            chars: item.value.length,
          })),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'memory_delete',
    {
      title: 'Delete a memory note',
      description: 'Permanently delete a memory note by key.',
      inputSchema: z.object({
        key: z.string().min(1).max(200),
      }),
      outputSchema: outputSchemaFor('memory_delete'),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const deleted = await memory.delete(args.key)
        return okJson({ key: args.key, deleted })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
