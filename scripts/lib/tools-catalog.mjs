/*
  One generated, compact tool catalogue for the root site.

  Groups and tool names come from TOOL_GROUPS in the server's own registry
  (the same source scripts/check-facts.mjs counts to 382 tools in 52 groups).
  The one-line summaries are the server's tool titles from the tools/list
  snapshot; a description's first sentence is the fallback. The generated file
  is imported only by the lazy Tools section, so it cannot drift from the
  server registry without the generator and the Site release sync gate noticing.
*/
export const REGISTRY_PATH = 'console/agent-env-mcp-server/src/tools/env.ts'
export const SNAPSHOT_PATH = 'console/docs/proof-agent-ux/tools-snapshot.json'
export const TOOLS_CATALOG_PATH = 'src/tools-catalog.generated.json'

export function parseToolGroups(registry) {
  const start = registry.indexOf('export const TOOL_GROUPS')
  if (start < 0) throw new Error('TOOL_GROUPS not found in the registry')
  const end = registry.indexOf('export const MCP_CLIENT_PROFILES', start)
  const block = registry.slice(start, end < 0 ? undefined : end)
  const groups = [...block.matchAll(/group:\s*'([^']+)',\s*tools:\s*\[([\s\S]*?)\]/g)].map((match) => ({
    group: match[1],
    tools: [...match[2].matchAll(/'([^']+)'/g)].map((name) => name[1]),
  }))
  if (groups.length === 0) throw new Error('TOOL_GROUPS in the registry contains no groups')
  return groups
}

const oneLine = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
const firstSentence = (value) => oneLine(String(value ?? '').split(/\n|(?<=[.!?])\s+/)[0] ?? '')

export function toolsSummaryMap(snapshot) {
  const tools = snapshot?.profiles?.full?.tools
  if (!Array.isArray(tools)) throw new Error(`snapshot has no profiles.full.tools array (${SNAPSHOT_PATH})`)
  const summaries = new Map()
  for (const tool of tools) {
    if (!tool || typeof tool.name !== 'string') continue
    const summary = oneLine(tool.title) || firstSentence(tool.description)
    if (summary) summaries.set(tool.name, summary)
  }
  return summaries
}

export function buildToolsCatalog({ registry, snapshot }) {
  const rawGroups = parseToolGroups(registry)
  const summaries = toolsSummaryMap(snapshot)
  const missing = new Set()
  const groups = rawGroups.map(({ group, tools }) => ({
    id: group,
    tools: tools.map((name) => {
      const summary = summaries.get(name)
      if (!summary) missing.add(name)
      return { name, summary: summary ?? '' }
    }),
  }))
  if (missing.size > 0) {
    throw new Error(`registry tools have no one-line summary in ${SNAPSHOT_PATH}: ${[...missing].join(', ')}`)
  }
  const allNames = groups.flatMap((group) => group.tools.map((tool) => tool.name))
  const counts = {
    tools: new Set(allNames).size,
    groups: groups.length,
    entries: allNames.length,
  }
  return {
    generatedBy: 'scripts/tools-catalog.mjs',
    source: REGISTRY_PATH,
    summarySource: SNAPSHOT_PATH,
    counts,
    groups,
  }
}

export function toolsCatalogSource(catalog) {
  return `${JSON.stringify(catalog, null, 2)}\n`
}
