import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { loadCatalog } from '../sources/catalog.js'
import { entryFor, importSkillEntry } from '../sources/import.js'
import { bridgedNativeToolName, type McpBridgeService } from '../store/bridge.js'
import type { SkillStore } from '../store/skills.js'
import type { SourceStore } from '../store/sources.js'
import { TOOL_GROUPS } from './env.js'

export interface RegisteredToolCatalogEntry {
  name: string
  title: string
  description: string
  inputSchema?: Record<string, unknown>
  /** Roadmap P8: the icon set of this tool's group, absent on the 2025 era. */
  icons?: Array<{ src: string; mimeType?: string; sizes?: string[]; theme?: 'light' | 'dark' }>
  /** Roadmap P8: the group this tool belongs to, the key behind the icon. */
  group?: string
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
      title: 'Search available MCP tools by keyword and schema',
      description:
        'Search built-in MCP tool groups, descriptions, parameter keys, and synced external MCP Bridge servers. Returns compact invocation hints by default to save tokens, or full JSON schemas when includeSchema=true.',
      inputSchema: z.object({
        query: z.string().max(200).default('').describe('Keyword matching tool name, group, description, or parameter'),
        group: z.string().max(60).optional().describe('Optional filter by tool group (e.g. memory, mcp_bridge, orchestrator)'),
        includeSchema: z.boolean().default(false).describe('Include full JSON inputSchema in results'),
        includeBridged: z.boolean().default(true).describe('Include synced external MCP Bridge tools'),
        limit: z.number().int().min(1).max(100).default(25),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const q = args.query.trim().toLowerCase()
      const groupFilter = args.group?.trim().toLowerCase() || null
      const liveCatalog = extra?.getToolCatalog ? extra.getToolCatalog() : []
      const liveByName = new Map(liveCatalog.map((item) => [item.name, item]))

      const groupByTool = new Map<string, string>()
      for (const g of TOOL_GROUPS) {
        for (const t of g.tools) groupByTool.set(t, g.group)
      }

      interface SearchHit {
        tool: string
        group: string
        source: 'builtin' | 'bridge'
        title: string
        description: string
        requiredParams: string[]
        optionalParams: string[]
        callHint: string
        bridgeServer?: { id: string; name: string; remoteToolName: string; nativeMounted: boolean }
        inputSchema?: Record<string, unknown>
        score: number
      }

      const hits: SearchHit[] = []

      const extractParams = (schema?: Record<string, unknown>) => {
        const props =
          schema && typeof schema.properties === 'object' && schema.properties && !Array.isArray(schema.properties)
            ? Object.keys(schema.properties as Record<string, unknown>)
            : []
        const reqSet = new Set(
          Array.isArray(schema?.required) ? schema!.required.filter((x): x is string => typeof x === 'string') : [],
        )
        return {
          requiredParams: props.filter((p) => reqSet.has(p)),
          optionalParams: props.filter((p) => !reqSet.has(p)),
          allParamsText: props.join(' ').toLowerCase(),
        }
      }

      for (const [toolName, grp] of groupByTool.entries()) {
        if (liveCatalog.length > 0 && !liveByName.has(toolName)) continue
        if (groupFilter && grp.toLowerCase() !== groupFilter) continue
        const meta = liveByName.get(toolName)
        const title = meta?.title ?? toolName
        const description = meta?.description ?? ''
        const params = extractParams(meta?.inputSchema)
        const hay = `${toolName} ${grp} ${title} ${description} ${params.allParamsText}`.toLowerCase()
        if (q && !hay.includes(q)) continue

        const score =
          !q
            ? 1
            : toolName.toLowerCase() === q
              ? 100
              : toolName.toLowerCase().includes(q)
                ? 50
                : grp.toLowerCase().includes(q)
                  ? 30
                  : 10

        hits.push({
          tool: toolName,
          group: grp,
          source: 'builtin',
          title,
          description: description.slice(0, 260),
          requiredParams: params.requiredParams,
          optionalParams: params.optionalParams.slice(0, 8),
          callHint: `${toolName}({ ${params.requiredParams.map((p) => `${p}: ...`).join(', ')} })`,
          ...(args.includeSchema && meta?.inputSchema ? { inputSchema: meta.inputSchema } : {}),
          score,
        })
      }

      // Include dynamically promoted Macro-Tools (macro_*) registered in liveCatalog
      for (const meta of liveCatalog) {
        if (groupByTool.has(meta.name) || meta.name.startsWith('bridge_')) continue
        const grp = meta.name.startsWith('macro_') ? 'optimization_journal' : 'other'
        if (groupFilter && grp.toLowerCase() !== groupFilter && groupFilter !== 'macro') continue
        const params = extractParams(meta.inputSchema)
        const hay = `${meta.name} ${grp} ${meta.title} ${meta.description} ${params.allParamsText}`.toLowerCase()
        if (q && !hay.includes(q)) continue

        const score =
          !q
            ? 15
            : meta.name.toLowerCase() === q
              ? 100
              : meta.name.toLowerCase().includes(q)
                ? 60
                : 20

        hits.push({
          tool: meta.name,
          group: grp,
          source: 'builtin',
          title: meta.title,
          description: meta.description.slice(0, 260),
          requiredParams: params.requiredParams,
          optionalParams: params.optionalParams.slice(0, 8),
          callHint: `${meta.name}({ ${params.requiredParams.map((p) => `${p}: ...`).join(', ')} })`,
          ...(args.includeSchema && meta.inputSchema ? { inputSchema: meta.inputSchema } : {}),
          score,
        })
      }

      let quarantinedServersSkipped = 0
      if (args.includeBridged && extra?.bridge && (!groupFilter || groupFilter === 'mcp_bridge' || groupFilter === 'bridge')) {
        const servers = await extra.bridge.list()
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

            const params = extractParams(bt.inputSchema)
            const hay = `${bt.name} ${nativeName} ${srv.name} ${bt.description} ${params.allParamsText}`.toLowerCase()
            if (q && !hay.includes(q)) continue

            const nativeMounted = canCallViaNative
            hits.push({
              tool: nativeMounted ? nativeName : bt.name,
              group: 'mcp_bridge',
              source: 'bridge',
              title: `${srv.name}: ${bt.name}`,
              description: (bt.description || 'External bridged MCP tool').slice(0, 260),
              requiredParams: params.requiredParams,
              optionalParams: params.optionalParams.slice(0, 8),
              callHint: nativeMounted
                ? `${nativeName}({ ${params.requiredParams.map((p) => `${p}: ...`).join(', ')} })`
                : `mcp_bridge_call({ serverId: "${srv.id}", toolName: "${bt.name}", arguments: { ... } })`,
              bridgeServer: {
                id: srv.id,
                name: srv.name,
                remoteToolName: bt.name,
                nativeMounted,
              },
              ...(args.includeSchema && bt.inputSchema ? { inputSchema: bt.inputSchema } : {}),
              score: q && bt.name.toLowerCase().includes(q) ? 45 : 15,
            })
          }
        }
      }

      hits.sort((a, b) => b.score - a.score || a.tool.localeCompare(b.tool))
      const matches = hits.slice(0, args.limit).map(({ score: _score, ...rest }) => rest)
      return okJson({
        query: args.query,
        total: hits.length,
        returned: matches.length,
        quarantinedServersSkipped,
        matches,
      })
    },
  )
}
