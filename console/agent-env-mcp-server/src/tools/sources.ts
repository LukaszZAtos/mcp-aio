import { isCheckedSearch } from '../lib/search-learning.js'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { neutralizeDiscoveryValue } from '../lib/discovery-neutralize.js'
import { cursorField, offsetField, readPageWindow } from '../lib/tool-results.js'
import { catalogSchedule, loadCatalog } from '../sources/catalog.js'
import { entryFor, importSkillEntry } from '../sources/import.js'
import { bridgedNativeToolName, type McpBridgeService } from '../store/bridge.js'
import type { SkillGateService } from '../store/skill-gate.js'
import type { SkillStore } from '../store/skills.js'
import type { SourceStore } from '../store/sources.js'
import type { UsageLearningStore } from '../store/usage-learning.js'
import { TOOL_GROUPS } from './env.js'
import { upstreamSearchEntry, searchToolCatalog, usageQueryClass, type SearchableTool } from './tool-search.js'

export interface RegisteredToolCatalogEntry {
  name: string
  title: string
  description: string
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  /** Roadmap P8: the icon set of this tool's group, absent on the 2025 era. */
  icons?: Array<{ src: string; mimeType?: string; sizes?: string[]; theme?: 'light' | 'dark' }>
  /** Roadmap P8: the group this tool belongs to, the key behind the icon. */
  group?: string
  /** R338: optional real condition for tool_search hits. */
  whenToUse?: string
}

export function registerSourceTools(
  server: McpServer,
  sources: SourceStore,
  skills: SkillStore,
  config: Config,
  context: AgentContext,
  extra?: {
    skillGate?: SkillGateService
    bridge?: McpBridgeService
    getUpstreamTools?: () => Promise<import('../lib/tool-discovery.js').DescribedTool[]>
    getToolCatalog?: () => RegisteredToolCatalogEntry[]
    /** R54: local usage counters, ranking bonus and gateway auto-pinning. */
    usage?: UsageLearningStore
    autoPin?: boolean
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
            cachedAt: info.get(s.id)?.fetchedAt ?? null,
            schedule: catalogSchedule(s),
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
        const entries = q && source.kind !== 'skills-sh'
          ? res.catalog.entries.filter(
              (e) => e.name.toLowerCase().includes(q) || e.description.toLowerCase().includes(q),
            )
          : res.catalog.entries
        return okJson({
          sourceId: source.id,
          fromCache: res.fromCache,
          refreshFailed: res.refreshFailed,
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
        path: z.string().max(512).optional(),
        query: z.string().max(200).optional(),
        overwrite: z.boolean().optional().default(false),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const source = await sources.get(args.sourceId)
        if (!source) return fail(`Source "${args.sourceId}" not found.`)
        const res = await loadCatalog({ source, store: sources, config, query: args.query, refresh: false })
        const entry = entryFor(res.catalog.entries, args.name, args.path)
        if (!entry) return fail(`Skill "${args.name}" not found in source "${source.id}".`)
        const imported = await importSkillEntry({
          source,
          entry,
          skills,
          config,
          agent: context.agent,
          overwrite: args.overwrite,
        })
        await extra?.skillGate?.registerCandidate(imported.name, imported.slug)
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
        if (args.sourceId && !list[0]) return fail('Source not found.')
        const results: Array<{ id: string; ok: boolean; count?: number; error?: string }> = []
        for (const source of list) {
          if (!source) continue
          try {
            const loaded = await loadCatalog({ source, store: sources, config, refresh: true })
            results.push({ id: source.id, ok: !loaded.refreshFailed, count: loaded.catalog.entries.length,
              ...(loaded.refreshFailed ? { error: 'Refresh failed. Showing cached catalog.' } : {}),
            })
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
      title: 'Find tools by natural-language query',
      description:
        'Find up to 8 tools that match a natural-language task in any console language. Every hit has only name, a one-sentence description and one sentence on when to use it; no input schemas are returned. Call tool_describe with the chosen names to get their full input schema and an example call, then tool_dispatch (or code_mode_exec) to run them. An empty result states what is missing and names the nearest capability category.',
      inputSchema: z.object({
        query: z.string().min(1).max(500).describe('Natural-language task or keywords, e.g. "save a memory note" or "run tests in the sandbox"'),
        limit: z.number().int().min(1).max(8).default(8).describe('Maximum hits, 1-8'),
        group: z.string().max(60).optional().describe('Optional tool group filter'),
      }),
      outputSchema: z.object({
        query: z.string(),
        count: z.number().int(),
        matches: z.array(
          z.object({
            name: z.string(),
            description: z.string(),
            whenToUse: z.string().optional(),
          }),
        ),
        missing: z.string().nullable(),
        nearestCategory: z
          .object({
            id: z.string(),
            category: z.string(),
            tools: z.array(z.string()),
          })
          .nullable(),
        dropped: z.number().int().optional(),
        _untrustedContent: z.record(z.string(), z.unknown()).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const liveCatalog = extra?.getToolCatalog ? extra.getToolCatalog() : []
      const liveByName = new Map(liveCatalog.map((item) => [item.name, item]))
      const groupByTool = new Map<string, string>()
      for (const g of TOOL_GROUPS) {
        for (const t of g.tools) groupByTool.set(t, g.group)
      }

      const rawGroup = args.group?.trim().toLowerCase() || null
      const groupFilter = rawGroup === 'bridge' ? 'mcp_bridge' : rawGroup
      const knownGroups = new Set(TOOL_GROUPS.map((group) => group.group))
      knownGroups.add('mcp_bridge')
      knownGroups.add('macro')
      knownGroups.add('upstream')
      if (groupFilter && !knownGroups.has(groupFilter)) {
        return fail(
          `Unknown tool group "${groupFilter}".`,
          `Use one of: ${[...knownGroups].sort().join(', ')}. Omit group to search all groups.`,
        )
      }

      const entries: SearchableTool[] = []
      for (const [toolName, grp] of groupByTool.entries()) {
        if (liveCatalog.length > 0 && !liveByName.has(toolName)) continue
        const meta = liveByName.get(toolName)
        entries.push({
          name: toolName,
          title: meta?.title ?? toolName,
          description: meta?.description ?? '',
          group: grp,
          source: 'builtin',
          inputSchema: meta?.inputSchema,
          outputSchema: meta?.outputSchema,
          ...(meta?.whenToUse ? { whenToUse: meta.whenToUse } : {}),
        })
      }

      for (const meta of liveCatalog) {
        if (groupByTool.has(meta.name) || meta.name.startsWith('bridge_')) continue
        const grp = meta.name.startsWith('macro_') ? 'optimization_journal' : 'other'
        if (groupFilter && grp.toLowerCase() !== groupFilter && groupFilter !== 'macro') continue
        entries.push({
          name: meta.name,
          title: meta.title,
          description: meta.description,
          group: grp,
          source: 'builtin',
          inputSchema: meta.inputSchema,
          outputSchema: meta.outputSchema,
          ...(meta.whenToUse ? { whenToUse: meta.whenToUse } : {}),
        })
      }

      if (extra?.bridge && (!groupFilter || groupFilter === 'mcp_bridge')) {
        const servers = await extra.bridge.list()
        for (const srv of servers) {
          if (!srv.enabled) continue
          if (srv.pinStatus === 'drift_detected') continue
          for (const bt of srv.tools) {
            const nativeName = bridgedNativeToolName(srv.name, srv.id, bt.name)
            const canCallViaNative =
              Boolean(srv.exposeNativeTools) && (liveCatalog.length === 0 || liveByName.has(nativeName))
            const canCallViaBridgeMeta = liveCatalog.length === 0 || liveByName.has('mcp_bridge_call')
            if (!canCallViaNative && !canCallViaBridgeMeta) continue
            entries.push({
              name: canCallViaNative ? nativeName : bt.name,
              title: `${srv.name}: ${bt.name}`,
              description: bt.description || 'External bridged MCP tool',
              group: 'mcp_bridge',
              source: 'bridge',
              inputSchema: bt.inputSchema,
              bridgeServer: {
                id: srv.id,
                name: srv.name,
                remoteToolName: bt.name,
                nativeMounted: canCallViaNative,
              },
            })
          }
        }
      }

      if (!groupFilter || groupFilter === 'upstream') {
        entries.push(...(await extra?.getUpstreamTools?.() ?? []).map(upstreamSearchEntry))
      }
      const usage = extra?.usage
      const ranking = usage?.rankingProvider({ pin: extra?.autoPin === true })
      const result = neutralizeDiscoveryValue(searchToolCatalog(entries, {
        query: args.query,
        group: groupFilter,
        limit: args.limit,
        usage: ranking,
      }), 'tool_search')
      if (isCheckedSearch(args.query)) {
        usage?.recordSearch({
          sessionId: context.sessionId,
          query: args.query,
          classKey: usageQueryClass(args.query),
          matches: result.matches.map((match) => match.name),
        })
      } else {
        usage?.interruptSearch(context.sessionId)
      }
      return okJson(result)
    },
  )
}
