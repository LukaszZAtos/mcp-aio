import { isCheckedSearch } from '../lib/search-learning.js'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { neutralizeDiscoveryValue } from '../lib/discovery-neutralize.js'
import { cursorField, offsetField, readPageWindow } from '../lib/tool-results.js'
import { catalogSchedule, diffCatalogEntries, isRepoSource, loadCatalog, searchAllSources } from '../sources/catalog.js'
import { importFromSource } from '../sources/import.js'
import { installRepoSkills, listRepoSkills } from '../sources/repo.js'
import { bridgedNativeToolName, type McpBridgeService } from '../store/bridge.js'
import type { SkillGateService } from '../store/skill-gate.js'
import type { SkillStore } from '../store/skills.js'
import type { CachedCatalog, SourceStore } from '../store/sources.js'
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
      title: 'Browse skills from a source or repository',
      description: 'List skills in a source.',
      inputSchema: z.object({
        sourceId: z.string().min(1).max(80).optional().describe('Configured source; omit when repo is set'),
        repo: z.string().min(3).max(500).optional().describe('owner/repo, a GitHub, GitLab or skills.sh page, or any public https repository URL'),
        ref: z.string().max(200).optional().describe('Branch, tag or full commit SHA'),
        path: z.string().max(512).optional().describe('Folder inside the repository'),
        query: z.string().max(200).optional(),
        refresh: z.boolean().optional().default(false),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        if (args.sourceId && args.repo) return fail('Pass either sourceId or repo.')
        if (!args.sourceId && !args.repo) {
          if (!args.query?.trim()) return fail('Pass query to search every source, or sourceId or repo to list one.')
          const { hits, failed } = await searchAllSources(sources, config, args.query)
          return okJson({ query: args.query, count: hits.length, entries: hits.slice(0, 60), failed })
        }
        const q = (args.query ?? '').trim().toLowerCase()
        const matching = <T extends { name: string; description: string }>(items: T[]) => q
          ? items.filter((e) => e.name.toLowerCase().includes(q) || e.description.toLowerCase().includes(q))
          : items
        const source = args.sourceId ? await sources.get(args.sourceId) : null
        if (args.sourceId && !source) return fail(`Source "${args.sourceId}" not found.`)
        if (!source || (source.kind === 'git' && isRepoSource(source))) {
          const listing = await listRepoSkills({
            repo: args.repo ?? source!.target,
            ref: args.ref ?? source?.ref,
            path: args.path ?? source?.path,
          }, config)
          const entries = matching(listing.skills)
          return okJson({
            ...(source ? { sourceId: source.id } : {}),
            repo: listing.repo, commit: listing.commit, count: entries.length,
            entries: entries.slice(0, 200).map((e) => ({ ...e, description: e.description.slice(0, 240) })),
          })
        }
        const res = await loadCatalog({
          source,
          store: sources,
          config,
          query: args.query,
          refresh: args.refresh,
        })
        const entries = source.kind !== 'skills-sh' ? matching(res.catalog.entries) : res.catalog.entries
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
      title: 'Import skills from a source or repository',
      description: 'Install skills from a source.',
      inputSchema: z.object({
        sourceId: z.string().min(1).max(80).optional().describe('Configured source; omit when repo is set'),
        repo: z.string().min(3).max(500).optional().describe('owner/repo, owner/repo@skill, a GitHub, GitLab or skills.sh page, or any public https repository URL'),
        ref: z.string().max(200).optional().describe('Branch, tag or full commit SHA'),
        name: z.string().min(1).max(120).optional().describe('Skill name; optional when repo or path holds one skill'),
        path: z.string().max(512).optional().describe('Folder inside the repository, or the catalog path'),
        all: z.boolean().optional().default(false).describe('Install every skill found in repo'),
        query: z.string().max(200).optional(),
        overwrite: z.boolean().optional().default(false),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        if (args.sourceId && args.repo) return fail('Pass either sourceId or repo.')
        if (!args.sourceId && !args.repo) {
          if (!args.name) return fail('Pass repo, or sourceId and name.')
          // A name alone never picks a publisher; the caller chooses one.
          const { hits } = await searchAllSources(sources, config, args.name)
          if (!hits.length) return fail(`Skill "${args.name}" not found in any configured source.`)
          return okJson({
            installed: false,
            needsChoice: true,
            message: `Nothing was installed. Several publishers may offer "${args.name}"; choose one and call skill_import again with its arguments.`,
            choices: hits.slice(0, 8).map((hit) => hit.install),
          })
        }
        const onInstalled = async (name: string, slug: string) => extra?.skillGate?.registerCandidate(name, slug)
        const common = { skills, agent: context.agent, overwrite: args.overwrite, onInstalled }
        if (args.repo) {
          if (args.all && args.name) return fail('Pass either name or all: true.')
          return okJson(await installRepoSkills(
            { repo: args.repo, ref: args.ref, path: args.path },
            config,
            { ...common, name: args.name, all: args.all },
          ))
        }
        const source = await sources.get(args.sourceId!)
        if (!source) return fail(`Source "${args.sourceId}" not found.`)
        if (args.all) {
          if (!isRepoSource(source)) return fail('all: true needs a repository. Pass repo instead of sourceId.')
          return okJson(await installRepoSkills(
            { repo: source.target, ref: args.ref ?? source.ref, path: args.path ?? source.path },
            config,
            { ...common, all: true, source: source.id },
          ))
        }
        if (!args.name) return fail('Pass the name of the skill to import.')
        return okJson(await importFromSource({
          ...common, source, sources, config, name: args.name, path: args.path, query: args.query, ref: args.ref,
        }))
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
        const results: Array<{ id: string; ok: boolean; count?: number; error?: string; diff?: ReturnType<typeof diffCatalogEntries> }> = []
        for (const source of list) {
          if (!source) continue
          try {
            let previous: CachedCatalog | null = null
            try {
              previous = await sources.readCatalog(source.id)
            } catch {
              previous = null
            }
            const loaded = await loadCatalog({ source, store: sources, config, refresh: true })
            const diff = diffCatalogEntries(previous?.entries ?? null, loaded.catalog.entries)
            results.push({ id: source.id, ok: !loaded.refreshFailed, count: loaded.catalog.entries.length, diff,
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
