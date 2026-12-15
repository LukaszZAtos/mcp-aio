import { readFile } from 'node:fs/promises'

import { TOOL_GROUPS } from '../../agent-env-mcp-server/src/tools/env.js'
import { searchToolCatalog, type SearchableTool } from '../../agent-env-mcp-server/src/tools/tool-search.js'

export interface ScaleQuery {
  id: string
  query: string
  expected: string[]
  alternatives?: string[]
}

export interface ScaleLevel {
  multiplier: number
  tools: number
  catalogTokens: number
  top1: number
  top3: number
  mrr: number
  avgSearchTokens: number
  maxSearchTokens: number
  totalSearchTokens: number
  misses: Array<{ id: string; query: string; rank: number | null; predicted: string[]; expected: string[] }>
}

export interface ScaleReport {
  formulas: string
  synthetic: string
  queries: number
  multipliers: number[]
  levels: ScaleLevel[]
}

interface SnapshotTool {
  name: string
  title?: string | null
  description?: string | null
  inputSchema?: Record<string, unknown> | null
  outputSchema?: Record<string, unknown> | null
}

interface SnapshotFile {
  profiles?: Record<string, { tools?: SnapshotTool[] }>
}

const ACTION_TOKENS = ['list', 'get', 'set', 'search', 'delete', 'status', 'run']

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

function round(value: number, digits = 4): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

/** Build the shared base catalog from the checked tools/list snapshot. */
export async function loadSnapshotCatalog(snapshotPath: string): Promise<SearchableTool[]> {
  const raw = JSON.parse(await readFile(snapshotPath, 'utf8')) as SnapshotFile
  const tools = raw.profiles?.full?.tools ?? []
  const groupByTool = new Map<string, string>()
  for (const group of TOOL_GROUPS) {
    for (const tool of group.tools) if (!groupByTool.has(tool)) groupByTool.set(tool, group.group)
  }
  return tools.map((tool) => ({
    name: tool.name,
    title: tool.title ?? tool.name,
    description: tool.description ?? '',
    group: groupByTool.get(tool.name) ?? 'other',
    source: 'builtin' as const,
    inputSchema: tool.inputSchema ?? undefined,
    outputSchema: tool.outputSchema ?? undefined,
  }))
}

function siblingName(name: string, copy: number): string {
  const parts = name.split('_')
  const original = parts[parts.length - 1] ?? ''
  const originalIndex = ACTION_TOKENS.indexOf(original)
  if (originalIndex >= 0) {
    let nextIndex = (originalIndex + copy) % ACTION_TOKENS.length
    if (nextIndex === originalIndex) nextIndex = (nextIndex + 1) % ACTION_TOKENS.length
    parts[parts.length - 1] = ACTION_TOKENS[nextIndex]!
  } else {
    parts.push(ACTION_TOKENS[(copy - 1) % ACTION_TOKENS.length]!)
  }
  return `${parts.join('_')}_v${copy + 1}`
}

/**
 * Artificially scale the catalog to `multiplier` times its size. Each extra
 * tool is a near-duplicate sibling in the same group with the same title and
 * description, but with a rotated action verb in the name (`*_list` vs `*_get`).
 * This is a stress test for ranking dilution, not a claim about real tools.
 */
export function buildScaledCatalog(base: SearchableTool[], multiplier: number): SearchableTool[] {
  const out: SearchableTool[] = [...base]
  const extra = Math.max(0, Math.floor(multiplier) - 1)
  for (let copy = 1; copy <= extra; copy += 1) {
    for (const entry of base) {
      out.push({
        ...entry,
        name: siblingName(entry.name, copy),
        bridgeServer: undefined,
      })
    }
  }
  return out
}

function catalogTokenFootprint(entries: SearchableTool[]): number {
  return entries.reduce((sum, entry) => {
    const definition = {
      name: entry.name,
      title: entry.title,
      description: entry.description,
      inputSchema: entry.inputSchema,
      outputSchema: entry.outputSchema,
    }
    return sum + estimateTokens(JSON.stringify(definition))
  }, 0)
}

function evaluateEntries(
  entries: SearchableTool[],
  queries: ScaleQuery[],
  multiplier: number,
): ScaleLevel {
  let top1 = 0
  let top3 = 0
  let mrr = 0
  let totalSearchTokens = 0
  let maxSearchTokens = 0
  const misses: ScaleLevel['misses'] = []
  for (const query of queries) {
    const result = searchToolCatalog(entries, {
      query: query.query,
      detail: 'compact',
      limit: 5,
    })
    const ranked = result.matches.map((match) => match.name)
    const acceptable = [...query.expected, ...(query.alternatives ?? [])]
    const index = ranked.findIndex((name) => acceptable.includes(name))
    const rank = index >= 0 ? index + 1 : null
    if (rank === 1) top1 += 1
    if (rank !== null && rank <= 3) top3 += 1
    if (rank !== null) mrr += 1 / rank
    if (rank !== 1) {
      misses.push({ id: query.id, query: query.query, rank, predicted: ranked.slice(0, 3), expected: acceptable })
    }
    // Measure the payload a client receives for a default-style compact call.
    const payload = {
      query: result.query,
      group: result.group,
      detail: result.detail,
      total: result.total,
      returned: result.returned,
      limit: result.limit,
      nextCursor: result.nextCursor,
      pagination: result.pagination,
      approximate: result.approximate,
      quarantinedServersSkipped: 0,
      ...(result.hint ? { hint: result.hint } : {}),
      matches: result.matches,
    }
    const tokens = estimateTokens(JSON.stringify(payload))
    totalSearchTokens += tokens
    if (tokens > maxSearchTokens) maxSearchTokens = tokens
  }
  const total = Math.max(queries.length, 1)
  return {
    multiplier,
    tools: entries.length,
    catalogTokens: catalogTokenFootprint(entries),
    top1: round(top1 / total),
    top3: round(top3 / total),
    mrr: round(mrr / total),
    avgSearchTokens: Math.round(totalSearchTokens / total),
    maxSearchTokens,
    totalSearchTokens,
    misses,
  }
}

export function runScaleEvaluation(
  baseCatalog: SearchableTool[],
  queries: ScaleQuery[],
  multipliers: number[] = [1, 3, 5],
): ScaleReport {
  return {
    formulas: 'Tokens = ceil(JSON characters / 4). top-1, top-3 and MRR use the same expected/alternatives rules as the evaluation scenarios.',
    synthetic:
      'Each extra catalog copy is a near-duplicate sibling in the same group with the same title and description and a rotated action verb in the name. Search uses detail="compact" and limit=5.',
    queries: queries.length,
    multipliers,
    levels: multipliers.map((multiplier) =>
      evaluateEntries(buildScaledCatalog(baseCatalog, multiplier), queries, multiplier),
    ),
  }
}

export function markdownScaleReport(report: ScaleReport): string {
  const lines = [
    '## Catalog scale (synthetic stress test)',
    '',
    `Queries: ${report.queries}. ${report.formulas}`,
    '',
    `Synthetic catalog: ${report.synthetic}`,
    '',
    '| Catalog | Tools | Catalog est. tokens | Top-1 | Top-3 | MRR | Avg search tokens | Max search tokens |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...report.levels.map(
      (level) =>
        `| x${level.multiplier} | ${level.tools} | ${level.catalogTokens.toLocaleString('en-US')} | ${level.top1.toFixed(3)} | ${level.top3.toFixed(3)} | ${level.mrr.toFixed(3)} | ${level.avgSearchTokens} | ${level.maxSearchTokens} |`,
    ),
    '',
    'Misses per level:',
    '',
    ...report.levels.flatMap((level) =>
      level.misses.length === 0
        ? [`- x${level.multiplier}: none`]
        : [
            `- x${level.multiplier}: ${level.misses
              .map((miss) => `\`${miss.id}\` rank ${miss.rank ?? 'none'} predicted ${miss.predicted.join(', ') || 'none'}`)
              .join('; ')}`,
          ],
    ),
    '',
  ]
  return lines.join('\n')
}
