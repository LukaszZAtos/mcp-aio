import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { outputSchemaFor } from '../lib/output-schemas.js'
import { mcpAppsAttachedMeta } from '../mcp-apps/spec.js'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import {
  analyzeMemoryPaths,
  pathTemplate,
  replaceStoredPaths,
  type MemoryPathAnalysis,
} from '../lib/memory-paths.js'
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
import type { MemoryRecord, MemoryStore } from '../store/memory.js'

function publicRecord(record: MemoryRecord): Omit<MemoryRecord, 'pathRefs'> {
  const { pathRefs: _internalPathRefs, ...rest } = record
  return rest
}

function staleFields(analysis: MemoryPathAnalysis): { stale: boolean; staleHint: string | null } {
  return { stale: analysis.stale, staleHint: analysis.staleHint }
}

const FRESH_ANALYSIS: MemoryPathAnalysis = { stale: false, staleHint: null, hints: [] }

export function registerMemoryTools(
  server: McpServer,
  memory: MemoryStore,
  config: Config,
  context: AgentContext,
): void {
  const workspaceDir = config?.workspaceDir?.trim() || undefined
  server.registerTool(
    'memory_set',
    {
      title: 'Save a persistent memory note',
      description:
        'Store or append a durable note under a key with optional tags. A near-identical fact is deduplicated against the existing note and returns action "duplicate" with the existing id and updated updatedAt. A contradicting fact is stored as a new note and the older note is marked supersededBy it.',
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
        let value = args.value
        if (workspaceDir) {
          const existing = await memory.get(args.key)
          if (existing && !existing.supersededBy && pathTemplate(existing.value, workspaceDir) === pathTemplate(value, workspaceDir)) {
            const analysis = await analyzeMemoryPaths(existing.value, workspaceDir, existing.pathRefs)
            const moved = analysis.hints.filter((hint) => hint.status === 'moved' && hint.currentPath)
            if (moved.length > 0) {
              value = replaceStoredPaths(value, workspaceDir, new Map(moved.map((hint) => [hint.storedPath, hint.currentPath!])))
            }
          }
        }
        const result = await memory.save(args.key, value, args.tags, args.mode, {
          author: context.agent,
          sessionId: context.sessionId,
          workspaceDir,
        })
        return okJson({
          id: result.record.key,
          record: publicRecord(result.record),
          action: result.action,
          duplicate: result.duplicate,
          duplicateOf: result.duplicateOf,
          superseded: result.superseded,
          message: result.message,
        })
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
        const analysis = await analyzeMemoryPaths(record.value, workspaceDir, record.pathRefs)
        return okJson({ record: publicRecord(record), ...staleFields(analysis) })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'memory_search',
    {
      title: 'Search memory notes',
      description:
        'Search stored memory notes by keywords and optional tag. Superseded notes are hidden by default; set includeSuperseded to true to read them too.',
      inputSchema: z.object({
        query: z.string().max(400).default(''),
        tag: z.string().max(60).optional(),
        includeSuperseded: z
          .boolean()
          .optional()
          .default(false)
          .describe('Include notes marked supersededBy a newer fact; off by default.'),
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
          includeSuperseded: args.includeSuperseded,
          limit: 1_000_000,
          offset: 0,
        })
        const page = paginateItems(res.hits, pageArgs.window)
        const analyses = workspaceDir
          ? await Promise.all(
              page.items.map(async (hit) => {
                const record = await memory.get(hit.key)
                return record
                  ? analyzeMemoryPaths(record.value, workspaceDir, record.pathRefs)
                  : FRESH_ANALYSIS
              }),
            )
          : page.items.map(() => FRESH_ANALYSIS)
        const hits =
          detail === 'full'
            ? page.items.map((hit, index) => ({ ...hit, ...staleFields(analyses[index] ?? FRESH_ANALYSIS) }))
            : page.items.map((hit, index) => ({
                id: hit.key,
                key: hit.key,
                title: hit.key,
                score: hit.score,
                supersededBy: hit.supersededBy,
                ...staleFields(analyses[index] ?? FRESH_ANALYSIS),
              }))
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
      description: 'List memory notes optionally filtered by key prefix or tag.',
      inputSchema: z.object({
        prefix: z.string().max(200).optional(),
        tag: z.string().max(60).optional(),
        detail: detailField,
        cursor: cursorField,
        limit: limitField,
        offset: offsetField,
      }),
      outputSchema: outputSchemaFor('memory_list'),
      _meta: mcpAppsAttachedMeta('memory_list'),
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
                updatedAt: item.updatedAt,
                chars: item.value.length,
                supersededBy: item.supersededBy,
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
