import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import {
  buildGroupLookupMap,
  normalizeToolAnnotations,
  runSemanticToolSearch,
  type McpToolAnnotationsMeta,
  type SemanticCatalogToolCandidate,
} from '../lib/semantic-tool-retriever.js'
import { loadCatalog } from '../sources/catalog.js'
import { entryFor, importSkillEntry } from '../sources/import.js'
import { bridgedNativeToolName, type McpBridgeService } from '../store/bridge.js'
import type { SkillStore } from '../store/skills.js'
import type { SourceStore } from '../store/sources.js'
import { getRecommendedFollowUpTools } from './gateway.js'

export interface RegisteredToolCatalogEntry {
  name: string
  title: string
  description: string
  inputSchema?: Record<string, unknown>
  annotations?: Partial<McpToolAnnotationsMeta> | null
}

export async function assembleSemanticSearchCandidates(input: {
  liveCatalog: RegisteredToolCatalogEntry[]
  includeBridged: boolean
  bridge?: McpBridgeService
}): Promise<{ candidates: SemanticCatalogToolCandidate[]; quarantinedServersSkipped: number }> {
  const { liveCatalog, includeBridged, bridge } = input
  const liveByName = new Map(liveCatalog.map((item) => [item.name, item]))
  const groupByTool = buildGroupLookupMap()
  const candidates: SemanticCatalogToolCandidate[] = []

  for (const [toolName, grp] of groupByTool.entries()) {
    if (liveCatalog.length > 0 && !liveByName.has(toolName)) continue
    const meta = liveByName.get(toolName)
    candidates.push({
      name: toolName,
      group: grp,
      source: 'builtin',
      title: meta?.title ?? toolName,
      description: meta?.description ?? '',
      inputSchema: meta?.inputSchema,
      annotations: meta?.annotations ?? normalizeToolAnnotations(toolName, null),
    })
  }

  // Include dynamically promoted Macro-Tools (macro_*) or extra runtime tools registered in liveCatalog
  for (const meta of liveCatalog) {
    if (groupByTool.has(meta.name) || meta.name.startsWith('bridge_')) continue
    const isMacro = meta.name.startsWith('macro_')
    const grp = isMacro ? 'optimization_journal' : 'other'
    candidates.push({
      name: meta.name,
      group: grp,
      source: isMacro ? 'macro' : 'builtin',
      title: meta.title,
      description: meta.description,
      inputSchema: meta.inputSchema,
      annotations: meta.annotations ?? normalizeToolAnnotations(meta.name, null),
    })
  }

  let quarantinedServersSkipped = 0
  if (includeBridged && bridge) {
    const servers = await bridge.list()
    for (const srv of servers) {
      if (!srv.enabled) continue
      if (srv.pinStatus === 'drift_detected') {
        quarantinedServersSkipped += 1
        continue
      }
      for (const bt of srv.tools) {
        const nativeName = bridgedNativeToolName(srv.name, srv.id, bt.name)
        const canCallViaNative =
          Boolean(srv.exposeNativeTools) && (liveCatalog.length === 0 || liveByName.has(nativeName))
        const canCallViaBridgeMeta = liveCatalog.length === 0 || liveByName.has('mcp_bridge_call')
        if (!canCallViaNative && !canCallViaBridgeMeta) continue

        const nativeMounted = canCallViaNative
        const exposedName = nativeMounted ? nativeName : bt.name
        candidates.push({
          name: exposedName,
          group: 'mcp_bridge',
          source: 'bridge',
          title: `${srv.name}: ${bt.name}`,
          description: bt.description || 'External bridged MCP tool',
          inputSchema: bt.inputSchema,
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
          },
          bridgeServer: {
            id: srv.id,
            name: srv.name,
            remoteToolName: bt.name,
            nativeMounted,
          },
        })
      }
    }
  }

  return { candidates, quarantinedServersSkipped }
}

export function registerSourceTools(
  server: McpServer,
  sources: SourceStore,
  skills: SkillStore,
  config: Config,
  context: AgentContext,
  extra?: {
    bridge?: McpBridgeService
    getToolCatalog?: () => RegisteredToolCatalogEntry[]
  },
): void {
  server.registerTool(
    'source_list',
    {
      title: 'List configured skill/MCP sources',
      description: 'List all registered external skill catalogs and MCP registries.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const [items, info] = await Promise.all([sources.list(), sources.catalogInfo()])
        return okJson({
          sources: items.map((s) => ({
            ...s,
            cachedCount: info.get(s.id)?.count ?? null,
          })),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'source_add',
    {
      title: 'Add a skill or registry source',
      description: 'Register a GitHub repository, URL manifest, skills.sh, or MCP registry source.',
      inputSchema: z.object({
        id: z.string().min(1).max(60).optional(),
        kind: z.enum(['github', 'git', 'url', 'skills-sh', 'mcp']),
        label: z.string().min(1).max(120),
        target: z.string().min(1).max(500),
        path: z.string().max(200).optional(),
        ref: z.string().max(80).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const created = await sources.add(args)
        return okJson({ source: created })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'source_remove',
    {
      title: 'Remove a custom source',
      description: 'Remove a non-builtin skill or registry source by ID.',
      inputSchema: z.object({
        id: z.string().min(1).max(80),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const removed = await sources.remove(args.id)
        return okJson({ id: args.id, removed })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_browse',
    {
      title: 'Browse skills from a source',
      description: 'Fetch or search catalog entries from a configured source.',
      inputSchema: z.object({
        sourceId: z.string().min(1).max(80),
        query: z.string().max(200).optional(),
        refresh: z.boolean().optional().default(false),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const source = await sources.get(args.sourceId)
        if (!source) return fail(`Source "${args.sourceId}" not found.`)
        const res = await loadCatalog({
          source,
          store: sources,
          config,
          query: args.query,
          refresh: args.refresh,
        })
        const q = (args.query ?? '').trim().toLowerCase()
        const entries = q
          ? res.catalog.entries.filter(
              (e) => e.name.toLowerCase().includes(q) || e.description.toLowerCase().includes(q),
            )
          : res.catalog.entries
        return okJson({
          sourceId: source.id,
          fromCache: res.fromCache,
          fetchedAt: res.catalog.fetchedAt,
          count: entries.length,
          entries: entries.slice(0, 60),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_import',
    {
      title: 'Import a skill from a catalog source',
      description: 'Download and install a skill entry into local SkillStore.',
      inputSchema: z.object({
        sourceId: z.string().min(1).max(80),
        name: z.string().min(1).max(120),
        overwrite: z.boolean().optional().default(true),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const source = await sources.get(args.sourceId)
        if (!source) return fail(`Source "${args.sourceId}" not found.`)
        const res = await loadCatalog({ source, store: sources, config, refresh: false })
        const entry = entryFor(res.catalog.entries, args.name)
        if (!entry) return fail(`Skill "${args.name}" not found in source "${source.id}".`)
        const imported = await importSkillEntry({
          source,
          entry,
          skills,
          config,
          agent: context.agent,
          overwrite: args.overwrite,
        })
        return okJson({ imported })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'skill_sync',
    {
      title: 'Refresh cached skill catalogs',
      description: 'Synchronize one or all configured skill sources.',
      inputSchema: z.object({
        sourceId: z.string().min(1).max(80).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const list = args.sourceId ? [await sources.get(args.sourceId)].filter(Boolean) : await sources.list()
        const results: Array<{ id: string; ok: boolean; count?: number; error?: string }> = []
        for (const source of list) {
          if (!source) continue
          try {
            const loaded = await loadCatalog({ source, store: sources, config, refresh: true })
            results.push({ id: source.id, ok: true, count: loaded.catalog.entries.length })
          } catch (error) {
            results.push({ id: source.id, ok: false, error: describeError(error) })
          }
        }
        return okJson({ synced: results })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'tool_search',
    {
      title: 'Search available MCP tools via BM25F semantic intent, schema, and annotations',
      description:
        'BM25F + bilingual EN/PL intent semantic tool retriever across built-in MCP tool groups, descriptions, parameter keys, promoted Macro-Tools, and synced external MCP Bridge servers. Supports multi-word natural queries, read-only / non-destructive safety filters, MCP 2026 annotations, ttlMs cache hints, and compact invocation recipes.',
      inputSchema: z.object({
        query: z.string().max(200).default('').describe('Natural-language multi-word intent or keyword matching tool name, group, description, or parameter'),
        group: z.string().max(60).optional().describe('Optional filter by tool group (e.g. memory, mcp_bridge, orchestrator, autopilot)'),
        onlyReadOnly: z.boolean().optional().default(false).describe('When true, return only side-effect-free tools with readOnlyHint=true'),
        excludeDestructive: z.boolean().optional().default(false).describe('When true, exclude tools marked with destructiveHint=true'),
        includeSchema: z.boolean().default(false).describe('Include full JSON inputSchema in results'),
        includeBridged: z.boolean().default(true).describe('Include synced external MCP Bridge tools'),
        limit: z.number().int().min(1).max(100).default(25),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const liveCatalog = extra?.getToolCatalog ? extra.getToolCatalog() : []
      const groupFilter = args.group?.trim().toLowerCase() || null
      const shouldLoadBridged =
        args.includeBridged && (!groupFilter || groupFilter === 'mcp_bridge' || groupFilter === 'bridge')

      const { candidates, quarantinedServersSkipped } = await assembleSemanticSearchCandidates({
        liveCatalog,
        includeBridged: shouldLoadBridged,
        bridge: extra?.bridge,
      })

      const searchOutcome = runSemanticToolSearch(candidates, {
        query: args.query,
        group: groupFilter,
        onlyReadOnly: args.onlyReadOnly,
        excludeDestructive: args.excludeDestructive,
        includeSchema: args.includeSchema,
        limit: args.limit,
      })

      const topMatchTool = searchOutcome.matches[0]?.tool ?? null
      const recommendedFollowUps = topMatchTool ? getRecommendedFollowUpTools(topMatchTool, 3) : []

      return okJson({
        query: args.query,
        total: searchOutcome.total,
        returned: searchOutcome.returned,
        ttlMs: searchOutcome.ttlMs,
        queryTokens: searchOutcome.queryTokens,
        expandedSynonyms: searchOutcome.expandedSynonyms,
        filters: {
          group: groupFilter,
          onlyReadOnly: Boolean(args.onlyReadOnly),
          excludeDestructive: Boolean(args.excludeDestructive),
        },
        quarantinedServersSkipped,
        recommendedFollowUps,
        matches: searchOutcome.matches,
      })
    },
  )
}
