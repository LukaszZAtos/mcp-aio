import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { outputSchemaFor } from '../lib/output-schemas.js'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import {
  cursorField,
  detailField,
  limitField,
  offsetField,
  pageMeta,
  paginateItems,
  readPageWindow,
  resolveDetail,
} from '../lib/tool-results.js'
import { MEMORY_KINDS, MEMORY_SCOPES, MEMORY_TRUST_LEVELS, type MemoryStore } from '../store/memory.js'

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
        kind: z
          .enum(MEMORY_KINDS)
          .optional()
          .describe('What the note is (decision, lesson, handoff, ...). Default note; an existing note keeps its kind.'),
        scope: z.enum(MEMORY_SCOPES).optional().describe('How far the note travels. Default team.'),
        trust: z
          .enum(MEMORY_TRUST_LEVELS)
          .optional()
          .describe('reviewed = a human or verifier accepted the claim. Trust only ratchets up, never back down.'),
      }),
      outputSchema: outputSchemaFor('memory_set'),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const record = await memory.set(args.key, args.value, args.tags, args.mode, {
          author: context.agent,
          sessionId: context.sessionId,
          kind: args.kind,
          scope: args.scope,
          trust: args.trust,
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
        kind: z.enum(MEMORY_KINDS).optional().describe('Only notes of this kind.'),
        scope: z.enum(MEMORY_SCOPES).optional().describe('Only notes with this scope.'),
        trust: z.enum(MEMORY_TRUST_LEVELS).optional().describe('Only notes with this trust level.'),
        limit: limitField,
        offset: offsetField,
        cursor: cursorField,
        detail: detailField,
      }),
      outputSchema: outputSchemaFor('memory_search'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const pageArgs = readPageWindow(
          { cursor: args.cursor, offset: args.offset, limit: args.limit },
          { defaultLimit: 20, maxLimit: 100 },
        )
        if (pageArgs.error) return pageArgs.error
        const detail = resolveDetail(args.detail)
        const res = await memory.search({
          query: args.query,
          tag: args.tag,
          kind: args.kind,
          scope: args.scope,
          trust: args.trust,
          limit: 1_000_000,
          offset: 0,
        })
        const page = paginateItems(res.hits, pageArgs.window)
        const hits =
          detail === 'full'
            ? page.items
            : page.items.map((hit) => ({ id: hit.key, key: hit.key, title: hit.key, score: hit.score }))
        return okJson({
          hits,
          total: page.total,
          returned: page.returned,
          detail,
          ...pageMeta(page),
          corrupt: memory.corruption(),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'memory_list',
    {
      title: 'List memory notes',
      description: 'List memory notes optionally filtered by key prefix, tag, kind, scope or trust.',
      inputSchema: z.object({
        prefix: z.string().max(200).optional(),
        tag: z.string().max(60).optional(),
        kind: z.enum(MEMORY_KINDS).optional().describe('Only notes of this kind.'),
        scope: z.enum(MEMORY_SCOPES).optional().describe('Only notes with this scope.'),
        trust: z.enum(MEMORY_TRUST_LEVELS).optional().describe('Only notes with this trust level.'),
        detail: detailField,
        cursor: cursorField,
        limit: limitField,
        offset: offsetField,
      }),
      outputSchema: outputSchemaFor('memory_list'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const pageArgs = readPageWindow(
          { cursor: args.cursor, offset: args.offset, limit: args.limit },
          { defaultLimit: 50, maxLimit: 500 },
        )
        if (pageArgs.error) return pageArgs.error
        const detail = resolveDetail(args.detail)
        const items = await memory.list(args)
        const page = paginateItems(items, pageArgs.window)
        const rows =
          detail === 'full'
            ? page.items.map((item) => ({
                id: item.key,
                key: item.key,
                title: item.key,
                tags: item.tags,
                kind: item.kind,
                scope: item.scope,
                trust: item.trust,
                updatedAt: item.updatedAt,
                chars: item.value.length,
              }))
            : page.items.map((item) => ({ id: item.key, key: item.key, title: item.key }))
        return okJson({
          count: page.returned,
          returned: page.returned,
          detail,
          ...pageMeta(page),
          corrupt: memory.corruption(),
          items: rows,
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
