/**
 * R65 search probe server helper.
 *
 * Runs the server's own `searchToolCatalog` function (the same scorer that
 * `tool_search` calls) with `explain: true`. It does not pass a usage provider
 * and never reads or writes the usage-learning store: the probe cannot change
 * the ranking or pollute learning data.
 */
import { searchToolCatalog, type SearchableTool } from '../../agent-env-mcp-server/src/tools/tool-search.js'
import type { ProbeLang, ToolSearchProbeResponse } from '../lib/tool-search-probe.js'

export interface ProbeToolLike {
  name: string
  title?: string | null
  description?: string | null
  inputSchema?: Record<string, unknown> | null
  outputSchema?: Record<string, unknown> | null
}

export const PROBE_LIMIT = 8

export function buildProbeCatalog(
  tools: ProbeToolLike[],
  groupByTool: Map<string, string>,
): SearchableTool[] {
  return tools.map((tool) => ({
    name: tool.name,
    title: tool.title ?? tool.name,
    description: tool.description ?? '',
    group: groupByTool.get(tool.name) ?? 'other',
    source: tool.name.startsWith('bridge_') ? ('bridge' as const) : ('builtin' as const),
    inputSchema: tool.inputSchema ?? undefined,
    outputSchema: tool.outputSchema ?? undefined,
  }))
}

export function probeToolSearch(
  catalog: SearchableTool[],
  query: string,
  lang: ProbeLang = 'en',
): ToolSearchProbeResponse {
  const cleanQuery = query.trim()
  let cutoff: ToolSearchProbeResponse['cutoff']
  const result = searchToolCatalog(catalog, {
    query: cleanQuery, limit: PROBE_LIMIT, explain: true,
    onCutoff({ threshold, candidates }) {
      const removed = candidates.filter(item => !item.kept).map(({ name, score }) => ({ name, score }))
      if (removed.length) cutoff = { threshold, removed }
    },
  })
  const groupByTool = new Map(catalog.map((entry) => [entry.name, entry.group]))
  return {
    query: cleanQuery,
    lang,
    count: result.count,
    ...(cutoff ? { cutoff } : {}),
    rejected: result.count === 0,
    matches: result.matches.map((match) => ({
      name: match.name,
      group: groupByTool.get(match.name) ?? 'other',
      score: match.explanation?.score ?? 0,
      explanation: match.explanation ?? null,
    })),
    nearestTools: result.nearestCategory?.tools ?? [],
  }
}
