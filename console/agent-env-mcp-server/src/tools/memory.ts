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
import {
  analyzeMemoryConsolidation,
  canChooseKeepKey,
  MEMORY_CONSOLIDATE_DEFAULT_STALE_DAYS,
} from '../lib/memory-consolidate.js'
import { memoryProfileForKey, type MemoryRecord, type MemoryStore } from '../store/memory.js'
import {
  filterVisibleMemoryRecords,
  resolveRuleForKey,
  type TeamMemoryGovernanceStore,
  type TeamMemoryRole,
} from '../lib/team-memory-policy.js'

function publicRecord(record: MemoryRecord): Omit<MemoryRecord, 'pathRefs'> {
  const { pathRefs: _internalPathRefs, ...rest } = record
  return rest
}

function staleFields(analysis: MemoryPathAnalysis): { stale: boolean; staleHint: string | null } {
  return { stale: analysis.stale, staleHint: analysis.staleHint }
}

const FRESH_ANALYSIS: MemoryPathAnalysis = { stale: false, staleHint: null, hints: [] }

export interface MemoryChangedEvent {
  profile: string
  key: string
  action: 'created' | 'updated' | 'deleted' | 'consolidated'
  supersededCount?: number
}

export function registerMemoryTools(
  server: McpServer,
  memory: MemoryStore,
  config: Config,
  context: AgentContext,
  options: {
    onMemoryChanged?: (event: MemoryChangedEvent) => Promise<void> | void
    governance?: Pick<TeamMemoryGovernanceStore, 'getRules'>
    teamMemoryRole?: TeamMemoryRole | null
  } = {},
): void {
  const workspaceDir = config?.workspaceDir?.trim() || undefined
  const teamMemoryRole = options.teamMemoryRole ?? null
  const governance = options.governance
  const canReadKey = async (key: string): Promise<boolean> => {
    if (!teamMemoryRole || !governance) return true
    const rules = await governance.getRules()
    return resolveRuleForKey(key, rules).readableRoles.includes(teamMemoryRole)
  }
  const filterVisible = async <T extends { key: string }>(records: readonly T[]): Promise<T[]> => {
    if (!teamMemoryRole || !governance) return [...records]
    const rules = await governance.getRules()
    return filterVisibleMemoryRecords(records, teamMemoryRole, rules)
  }
  server.registerTool(
    'memory_set',
    {
      title: 'Save a persistent memory note',
      description:
        'Store or append a durable note under a key with optional tags. A word-identical fact is deduplicated against the existing note and returns action "duplicate" with the existing id and updated updatedAt. A contradicting fact is stored as a new note and the older note is marked supersededBy it.',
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
        if (!result.duplicate && result.action !== 'duplicate') {
          await options.onMemoryChanged?.({
            profile: memoryProfileForKey(result.record.key),
            key: result.record.key,
            action: result.action === 'created' ? 'created' : 'updated',
          })
        }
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
        if (!(await canReadKey(args.key))) {
          return fail(`Memory key "${args.key}" is not readable for role "${teamMemoryRole}".`)
        }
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
        const visibleHits = await filterVisible(res.hits)
        const page = paginateItems(visibleHits, pageArgs.window)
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
        const items = await filterVisible(await memory.list(args))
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
        if (deleted) {
          await options.onMemoryChanged?.({
            profile: memoryProfileForKey(args.key),
            key: args.key,
            action: 'deleted',
          })
        }
        return okJson({ key: args.key, deleted })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'memory_consolidate',
    {
      title: 'Report and consolidate duplicate memory notes',
      description:
        'Read-only by default (mode report): counts near-duplicate groups, active contradictions, stale notes and superseded chains without writing. mode preview shows an explicit-key plan; mode apply requires keys, a dry-run preview and dryRun:false, merges tags and marks only those duplicate keys supersededBy the kept key (files stay on disk).',
      inputSchema: z.object({
        mode: z
          .enum(['report', 'preview', 'apply'])
          .optional()
          .default('report')
          .describe('report is read-only; preview and apply work on explicit keys; apply needs dryRun:false.'),
        keys: z
          .array(z.string().min(1).max(200))
          .min(2)
          .max(50)
          .optional()
          .describe('Explicit near-duplicate memory keys to preview or consolidate; required for preview/apply.'),
        keepKey: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe('Optional key to keep instead of the newest member of the explicit group.'),
        dryRun: z
          .boolean()
          .optional()
          .default(true)
          .describe('Read-only preview; apply requires false together with explicit keys.'),
        staleDays: z
          .number()
          .int()
          .min(1)
          .max(3650)
          .optional()
          .default(MEMORY_CONSOLIDATE_DEFAULT_STALE_DAYS)
          .describe('Age in days after which an active note is reported as stale.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .default(20)
          .describe('Maximum near-duplicate groups returned.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const records = await memory.list()
        const analysis = analyzeMemoryConsolidation(records, {
          staleDays: args.staleDays,
          limit: 50,
        })
        const groups = analysis.nearDuplicateGroups.slice(0, args.limit)
        const base = {
          generatedAt: analysis.generatedAt,
          staleDays: analysis.staleDays,
          counts: analysis.counts,
          nearDuplicateGroups: groups,
          contradictions: analysis.contradictions,
          supersededChains: analysis.supersededChains,
          staleNotes: analysis.staleNotes,
          truncated: {
            ...analysis.truncated,
            nearDuplicateGroups: analysis.truncated.nearDuplicateGroups || analysis.nearDuplicateGroups.length > args.limit,
          },
          limits: { ...analysis.limits, groups: args.limit },
        }
        if (args.mode === 'report') {
          return okJson({ mode: 'report', readOnly: true, writes: false, applied: false, ...base })
        }
        const keys = args.keys ?? []
        if (keys.length < 2) {
          return fail('mode preview/apply requires explicit keys: at least two near-duplicate memory keys.')
        }
        const group = analysis.nearDuplicateGroups.find((candidate) => {
          const members = new Set([candidate.keepKey, ...candidate.duplicateKeys])
          return keys.every((key) => members.has(key))
        })
        if (!group) {
          return fail(
            'The explicit keys do not form one near-duplicate group in the current report. Run mode "report" to list groups; no note was changed.',
          )
        }
        const keepKey = args.keepKey ?? group.keepKey
        if (!keys.includes(keepKey) || !canChooseKeepKey(records, keepKey)) {
          return fail(`keepKey "${keepKey}" must be one active key in the explicit keys list; no note was changed.`)
        }
        const duplicateKeys = keys.filter((key) => key !== keepKey)
        const memberByKey = new Map(group.members.map((member) => [member.key, member]))
        const keepRecord = records.find((record) => record.key === keepKey)
        const preview = {
          keepKey,
          duplicateKeys,
          members: keys.map((key) => memberByKey.get(key)).filter(Boolean),
          mergedTags: Array.from(
            new Set([
              ...(keepRecord?.tags ?? []),
              ...keys.flatMap((key) => records.find((record) => record.key === key)?.tags ?? []),
            ]),
          ),
        }
        if (args.mode === 'preview' || args.dryRun !== false) {
          return okJson({
            mode: args.mode === 'apply' ? 'apply' : 'preview',
            readOnly: true,
            writes: false,
            applied: false,
            dryRun: true,
            ...base,
            preview,
            message:
              args.mode === 'apply'
                ? 'dryRun=true: preview only, nothing was written. Repeat with dryRun:false to mark the listed duplicate keys supersededBy the kept key.'
                : 'Preview only: nothing was written. Use mode apply with the same keys and dryRun:false to apply.',
          })
        }
        const result = await memory.consolidateDuplicates(keepKey, duplicateKeys, {
          author: context.agent,
        })
        await options.onMemoryChanged?.({
          profile: memoryProfileForKey(keepKey),
          key: keepKey,
          action: 'consolidated',
          supersededCount: result.superseded.length,
        })
        const after = analyzeMemoryConsolidation(await memory.list(), {
          staleDays: args.staleDays,
          limit: 50,
        })
        return okJson({
          mode: 'apply',
          readOnly: false,
          writes: true,
          applied: true,
          dryRun: false,
          generatedAt: after.generatedAt,
          keepKey,
          duplicateKeys,
          target: publicRecord(result.target),
          superseded: result.superseded,
          mergedTags: result.target.tags,
          counts: after.counts,
          message: `Kept "${keepKey}", merged tags and marked ${result.superseded.length} duplicate key(s) supersededBy "${keepKey}"; no file was deleted.`,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
