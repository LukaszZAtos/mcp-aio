import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { loadCatalog } from '../sources/catalog.js'
import { entryFor, importSkillEntry } from '../sources/import.js'
import type { SkillStore } from '../store/skills.js'
import type { SourceStore } from '../store/sources.js'
import { TOOL_GROUPS } from './env.js'

export function registerSourceTools(
  server: McpServer,
  sources: SourceStore,
  skills: SkillStore,
  config: Config,
  context: AgentContext,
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
      title: 'Search available MCP tools by keyword',
      description: 'Search built-in MCP tool groups and tool names to discover capabilities.',
      inputSchema: z.object({
        query: z.string().max(200).default(''),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const q = args.query.trim().toLowerCase()
      const matches = TOOL_GROUPS.flatMap((g) =>
        g.tools
          .filter((t) => !q || t.toLowerCase().includes(q) || g.group.toLowerCase().includes(q))
          .map((tool) => ({ group: g.group, tool })),
      )
      return okJson({ query: args.query, total: matches.length, matches })
    },
  )
}
