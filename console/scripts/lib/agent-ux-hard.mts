import { readFile } from 'node:fs/promises'

import { searchToolCatalog, type SearchableTool } from '../../agent-env-mcp-server/src/tools/tool-search.js'
import { buildScaledCatalog } from './agent-ux-scale.mts'

export type HardQueryKind = 'paraphrase' | 'multilingual' | 'sibling' | 'goal' | 'no_tool'

export interface HardQuery {
  id: string
  lang: string
  kind: HardQueryKind
  tags?: string[]
  query: string
  expected: string[]
  alternatives?: string[]
}

export interface HardBaselineLevel {
  multiplier: number
  top1: number
  top3: number
  mrr: number
  noToolCorrect?: number
  noToolTotal?: number
}

export interface HardBaseline {
  label: string
  top1: number
  top3: number
  mrr: number
  noToolCorrect?: number
  noToolTotal?: number
  levels?: HardBaselineLevel[]
}

export interface HardQueryFile {
  version: number
  note?: string
  baseline?: HardBaseline
  origins: Record<string, string>
  queries: HardQuery[]
}

export interface HardMiss {
  id: string
  lang: string
  kind: HardQueryKind
  query: string
  rank: number | null
  predicted: string[]
  expected: string[]
  note?: string
}

export interface HardMetrics {
  total: number
  top1: number
  top3: number
  mrr: number
  noToolTotal: number
  noToolCorrect: number
  avgSearchTokens: number
  maxSearchTokens: number
  misses: HardMiss[]
  byKind: Record<string, { total: number; top1: number; top3: number; mrr: number }>
  byLang: Record<string, { total: number; top1: number; top3: number; mrr: number }>
  byTag: Record<string, { total: number; top1: number; top3: number; mrr: number }>
}

export interface HardLevel {
  multiplier: number
  tools: number
  metrics: HardMetrics
}

export interface HardReport {
  formulas: string
  noToolRule: string
  queries: number
  baseline?: HardBaseline
  origins: Record<string, string>
  queriesList: HardQuery[]
  base: HardMetrics
  levels: HardLevel[]
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

function round(value: number, digits = 4): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function emptyBucket(): { total: number; top1: number; top3: number; mrr: number } {
  return { total: 0, top1: 0, top3: 0, mrr: 0 }
}

function addMetric(
  bucket: { total: number; top1: number; top3: number; mrr: number },
  top1: boolean,
  top3: boolean,
  reciprocalRank: number,
): void {
  bucket.total += 1
  if (top1) bucket.top1 += 1
  if (top3) bucket.top3 += 1
  bucket.mrr += reciprocalRank
}

function finalizeBucket(bucket: { total: number; top1: number; top3: number; mrr: number }): {
  total: number
  top1: number
  top3: number
  mrr: number
} {
  const total = Math.max(bucket.total, 1)
  return {
    total: bucket.total,
    top1: round(bucket.top1 / total),
    top3: round(bucket.top3 / total),
    mrr: round(bucket.mrr / total),
  }
}

export async function loadHardQueries(filePath: string): Promise<HardQueryFile> {
  const raw = JSON.parse(await readFile(filePath, 'utf8')) as HardQueryFile
  if (!raw || !Array.isArray(raw.queries)) throw new Error(`Invalid hard queries file: ${filePath}`)
  return raw
}

/**
 * Evaluate the human-written hard set on a catalog. Tool queries use the same
 * top-1/top-3/MRR rule as the scenarios (expected plus alternatives). A no_tool
 * query is correct when tool_search reports no confident match (`total === 0`,
 * which is the approximate fallback); it counts as a rank-1 hit because the
 * correct answer is "no such tool".
 */
export function evaluateHardQueries(entries: SearchableTool[], queries: HardQuery[]): HardMetrics {
  let top1Count = 0
  let top3Count = 0
  let reciprocalSum = 0
  let noToolTotal = 0
  let noToolCorrect = 0
  let totalSearchTokens = 0
  let maxSearchTokens = 0
  const misses: HardMiss[] = []
  const byKind: Record<string, { total: number; top1: number; top3: number; mrr: number }> = {}
  const byLang: Record<string, { total: number; top1: number; top3: number; mrr: number }> = {}
  const byTag: Record<string, { total: number; top1: number; top3: number; mrr: number }> = {}

  for (const query of queries) {
    const result = searchToolCatalog(entries, {
      query: query.query,
      detail: 'compact',
      limit: 5,
    })
    const ranked = result.matches.map((match) => match.name)
    const acceptable = [...query.expected, ...(query.alternatives ?? [])]
    let rank: number | null = null
    let note: string | undefined
    if (query.expected.length === 0) {
      noToolTotal += 1
      const noMatch = result.total === 0
      if (noMatch) {
        noToolCorrect += 1
        rank = 1
      } else {
        note = 'confident match returned for an out-of-scope request'
      }
    } else {
      const index = ranked.findIndex((name) => acceptable.includes(name))
      rank = index >= 0 ? index + 1 : null
    }
    const isTop1 = rank === 1
    const isTop3 = rank !== null && rank <= 3
    const reciprocal = rank !== null ? 1 / rank : 0
    if (isTop1) top1Count += 1
    if (isTop3) top3Count += 1
    reciprocalSum += reciprocal

    const kindBucket = (byKind[query.kind] ??= emptyBucket())
    addMetric(kindBucket, isTop1, isTop3, reciprocal)
    const langBucket = (byLang[query.lang] ??= emptyBucket())
    addMetric(langBucket, isTop1, isTop3, reciprocal)
    for (const tag of query.tags ?? []) {
      const tagBucket = (byTag[tag] ??= emptyBucket())
      addMetric(tagBucket, isTop1, isTop3, reciprocal)
    }
    if (!isTop1) {
      misses.push({
        id: query.id,
        lang: query.lang,
        kind: query.kind,
        query: query.query,
        rank,
        predicted: ranked.slice(0, 3),
        expected: acceptable,
        ...(note ? { note } : {}),
      })
    }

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
    total: queries.length,
    top1: round(top1Count / total),
    top3: round(top3Count / total),
    mrr: round(reciprocalSum / total),
    noToolTotal,
    noToolCorrect,
    avgSearchTokens: Math.round(totalSearchTokens / total),
    maxSearchTokens,
    misses,
    byKind: Object.fromEntries(Object.entries(byKind).map(([key, value]) => [key, finalizeBucket(value)])),
    byLang: Object.fromEntries(Object.entries(byLang).map(([key, value]) => [key, finalizeBucket(value)])),
    byTag: Object.fromEntries(Object.entries(byTag).map(([key, value]) => [key, finalizeBucket(value)])),
  }
}

export function runHardEvaluation(
  baseCatalog: SearchableTool[],
  hardFile: HardQueryFile,
  multipliers: number[] = [1, 3, 5],
): HardReport {
  const levels: HardLevel[] = multipliers.map((multiplier) => {
    const catalog = multiplier === 1 ? baseCatalog : buildScaledCatalog(baseCatalog, multiplier)
    return {
      multiplier,
      tools: catalog.length,
      metrics: evaluateHardQueries(catalog, hardFile.queries),
    }
  })
  const base = levels.find((level) => level.multiplier === 1)?.metrics ?? evaluateHardQueries(baseCatalog, hardFile.queries)
  return {
    formulas:
      'top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.',
    noToolRule:
      'For a no_tool query the correct answer is that no tool matches: tool_search must return total=0 (the approximate fallback is allowed). It counts as a rank-1 hit; a confident tool hit is a miss.',
    queries: hardFile.queries.length,
    ...(hardFile.baseline ? { baseline: hardFile.baseline } : {}),
    origins: hardFile.origins,
    queriesList: hardFile.queries,
    base,
    levels,
  }
}

function markdownMetricsTable(metrics: HardMetrics): string[] {
  const lines = [
    '| Metric | Value |',
    '| --- | ---: |',
    `| Queries | ${metrics.total} |`,
    `| Top-1 | ${metrics.top1.toFixed(3)} |`,
    `| Top-3 | ${metrics.top3.toFixed(3)} |`,
    `| MRR | ${metrics.mrr.toFixed(3)} |`,
    `| No-tool accuracy | ${metrics.noToolCorrect}/${metrics.noToolTotal} |`,
    `| Avg search tokens | ${metrics.avgSearchTokens} |`,
    `| Max search tokens | ${metrics.maxSearchTokens} |`,
  ]
  return lines
}

export function markdownHardReport(report: HardReport, heading = 'Hard human query set'): string[] {
  const lines = [
    `## ${heading}`,
    '',
    `Queries: ${report.queries}. ${report.formulas}`,
    '',
    `No-tool rule: ${report.noToolRule}`,
    '',
    ...markdownMetricsTable(report.base),
    '',
    ...(report.baseline
      ? [
          `### Before and after ranking fixes`,
          '',
          `Before: ${report.baseline.label}.`,
          '',
          '| Metric | Before | After |',
          '| --- | ---: | ---: |',
          `| Top-1 (x1) | ${report.baseline.top1.toFixed(3)} | ${report.base.top1.toFixed(3)} |`,
          `| Top-3 (x1) | ${report.baseline.top3.toFixed(3)} | ${report.base.top3.toFixed(3)} |`,
          `| MRR (x1) | ${report.baseline.mrr.toFixed(3)} | ${report.base.mrr.toFixed(3)} |`,
          `| No-tool accuracy (x1) | ${report.baseline.noToolCorrect ?? '—'}/${report.baseline.noToolTotal ?? '—'} | ${report.base.noToolCorrect}/${report.base.noToolTotal} |`,
          ...(report.baseline.levels ?? []).flatMap((before) => {
            const after = report.levels.find((level) => level.multiplier === before.multiplier)
            if (!after) return []
            return [
              `| Top-1 (x${before.multiplier}) | ${before.top1.toFixed(3)} | ${after.metrics.top1.toFixed(3)} |`,
              `| Top-3 (x${before.multiplier}) | ${before.top3.toFixed(3)} | ${after.metrics.top3.toFixed(3)} |`,
              `| MRR (x${before.multiplier}) | ${before.mrr.toFixed(3)} | ${after.metrics.mrr.toFixed(3)} |`,
            ]
          }),
          '',
        ]
      : []),
    'Where the queries come from:',
    '',
    '| Kind | Origin |',
    '| --- | --- |',
    ...Object.entries(report.origins).map(([kind, origin]) => `| \`${kind}\` | ${origin} |`),
    '',
    'By kind:',
    '',
    '| Kind | Queries | Top-1 | Top-3 | MRR |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...Object.entries(report.base.byKind).map(
      ([kind, row]) => `| \`${kind}\` | ${row.total} | ${row.top1.toFixed(3)} | ${row.top3.toFixed(3)} | ${row.mrr.toFixed(3)} |`,
    ),
    '',
    'By language:',
    '',
    '| Lang | Queries | Top-1 | Top-3 | MRR |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...Object.entries(report.base.byLang).map(
      ([lang, row]) => `| ${lang} | ${row.total} | ${row.top1.toFixed(3)} | ${row.top3.toFixed(3)} | ${row.mrr.toFixed(3)} |`,
    ),
    '',
    ...(Object.keys(report.base.byTag).length > 0
      ? [
          'By trait (a query can carry both tags):',
          '',
          '| Trait | Queries | Top-1 | Top-3 | MRR |',
          '| --- | ---: | ---: | ---: | ---: |',
          ...Object.entries(report.base.byTag).map(
            ([tag, row]) => `| \`${tag}\` | ${row.total} | ${row.top1.toFixed(3)} | ${row.top3.toFixed(3)} | ${row.mrr.toFixed(3)} |`,
          ),
          '',
        ]
      : []),
    'Misses:',
    '',
    ...(report.base.misses.length === 0
      ? ['- none on the base catalog.']
      : report.base.misses.map(
          (miss) =>
            `- \`${miss.id}\` (${miss.kind}, ${miss.lang}) "${miss.query}" rank ${miss.rank ?? 'none'}; predicted ${miss.predicted.join(', ') || 'none'}; expected ${miss.expected.join(', ') || '(no tool)'}${miss.note ? `; ${miss.note}` : ''}`,
        )),
    '',
    '### Queries in the hard set',
    '',
    'Edit `console/scripts/agent-ux-hard-queries.json` to add a query. The same table is written to `eval.md` and `scale.md`.',
    '',
    '| ID | Kind | Lang | Traits | Query | Expected |',
    '| --- | --- | --- | --- | --- | --- |',
    ...report.queriesList.map(
      (query) =>
        `| \`${query.id}\` | ${query.kind} | ${query.lang} | ${(query.tags ?? []).join(', ') || '—'} | ${query.query.replace(/\|/g, '\\|')} | ${query.expected.length > 0 ? query.expected.map((name) => `\`${name}\``).join(', ') : '(no tool)'} |`,
    ),
    '',
    '### Hard set on scaled catalogs',
    '',
    '| Catalog | Tools | Top-1 | Top-3 | MRR | No-tool | Avg search tokens |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...report.levels.map(
      (level) =>
        `| x${level.multiplier} | ${level.tools} | ${level.metrics.top1.toFixed(3)} | ${level.metrics.top3.toFixed(3)} | ${level.metrics.mrr.toFixed(3)} | ${level.metrics.noToolCorrect}/${level.metrics.noToolTotal} | ${level.metrics.avgSearchTokens} |`,
    ),
    '',
  ]
  return lines
}
