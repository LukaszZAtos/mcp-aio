import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

import { searchToolCatalog, type SearchableTool } from '../../agent-env-mcp-server/src/tools/tool-search.js'

/** A passing set with any metric margin below this value is reported as "na granicy" (warning, not a failure). */
export const CONTROL_NEAR_BOUNDARY_MARGIN = 0.03
export type ControlSetRole = 'tuning' | 'measurement'

export interface ControlQuery {
  id: string
  lang: string
  kind: string
  tags?: string[]
  query: string
  expected: string[]
  alternatives?: string[]
}

export interface ControlQueryFile {
  version: number
  note?: string
  origins?: Record<string, string>
  queries: ControlQuery[]
}

export interface ControlMiss {
  id: string
  lang: string
  kind: string
  query: string
  rank: number | null
  predicted: string[]
  expected: string[]
  note?: string
}

export interface ControlBucket {
  total: number
  top1: number
  top3: number
  mrr: number
}

export interface ControlTrickyPick {
  id: string
  lang: string
  kind: string
  tags: string[]
  query: string
  expected: string[]
  alternatives: string[]
  picked: string[]
  rank: number | null
}

export interface ControlMetrics {
  total: number
  top1: number
  top3: number
  mrr: number
  noToolTotal: number
  noToolCorrect: number
  avgSearchTokens: number
  maxSearchTokens: number
  misses: ControlMiss[]
  byKind: Record<string, ControlBucket>
  byLang: Record<string, ControlBucket>
  byTag: Record<string, ControlBucket>
  tricky: ControlTrickyPick[]
}

export interface ControlReport {
  note: string
  frozenRule: string
  formulas: string
  noToolRule: string
  queries: number
  origins: Record<string, string>
  queriesList: ControlQuery[]
  metrics: ControlMetrics
}

export interface ControlThresholds {
  controlTop1Min: number
  controlTop3Min: number
  controlMrrMin: number
}

export interface ControlThresholdRow {
  metric: string
  threshold: string
  actual: string
  actualValue: number
  thresholdValue: number
  margin: number
  ok: boolean
  nearBoundary: boolean
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

function round(value: number, digits = 4): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function emptyBucket(): ControlBucket {
  return { total: 0, top1: 0, top3: 0, mrr: 0 }
}

function addMetric(bucket: ControlBucket, top1: boolean, top3: boolean, reciprocalRank: number): void {
  bucket.total += 1
  if (top1) bucket.top1 += 1
  if (top3) bucket.top3 += 1
  bucket.mrr += reciprocalRank
}

function finalizeBucket(bucket: ControlBucket): ControlBucket {
  const total = Math.max(bucket.total, 1)
  return {
    total: bucket.total,
    top1: round(bucket.top1 / total),
    top3: round(bucket.top3 / total),
    mrr: round(bucket.mrr / total),
  }
}

export async function loadControlQueries(filePath: string): Promise<ControlQueryFile> {
  const raw = JSON.parse(await readFile(filePath, 'utf8')) as ControlQueryFile
  if (!raw || !Array.isArray(raw.queries)) throw new Error(`Invalid control queries file: ${filePath}`)
  const ids = new Set<string>()
  for (const query of raw.queries) {
    if (!query.id || ids.has(query.id)) throw new Error(`Invalid or duplicate control query id: ${query.id}`)
    ids.add(query.id)
    if (!Array.isArray(query.expected)) throw new Error(`Expected must be an array in control query ${query.id}`)
    if (!Array.isArray(query.tags ?? [])) throw new Error(`Tags must be an array in control query ${query.id}`)
  }
  return raw
}

/**
 * Evaluate the frozen blind control set. Tool queries use the expected or
 * alternative rule; a no_tool query is correct only when tool_search returns
 * count=0 (no confident match) and counts as a rank-1 hit.
 */
export function evaluateControlQueries(entries: SearchableTool[], queries: ControlQuery[]): ControlMetrics {
  let top1Count = 0
  let top3Count = 0
  let reciprocalSum = 0
  let noToolTotal = 0
  let noToolCorrect = 0
  let totalSearchTokens = 0
  let maxSearchTokens = 0
  const misses: ControlMiss[] = []
  const tricky: ControlTrickyPick[] = []
  const byKind: Record<string, ControlBucket> = {}
  const byLang: Record<string, ControlBucket> = {}
  const byTag: Record<string, ControlBucket> = {}

  for (const query of queries) {
    const result = searchToolCatalog(entries, { query: query.query, limit: 5 })
    const ranked = result.matches.map((match) => match.name)
    const acceptable = [...query.expected, ...(query.alternatives ?? [])]
    let rank: number | null = null
    let note: string | undefined

    if (query.expected.length === 0) {
      noToolTotal += 1
      if (result.count === 0) {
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

    addMetric((byKind[query.kind] ??= emptyBucket()), isTop1, isTop3, reciprocal)
    addMetric((byLang[query.lang] ??= emptyBucket()), isTop1, isTop3, reciprocal)
    for (const tag of query.tags ?? []) {
      addMetric((byTag[tag] ??= emptyBucket()), isTop1, isTop3, reciprocal)
    }

    if ((query.tags ?? []).includes('tricky')) {
      tricky.push({
        id: query.id,
        lang: query.lang,
        kind: query.kind,
        tags: query.tags ?? [],
        query: query.query,
        expected: query.expected,
        alternatives: query.alternatives ?? [],
        picked: ranked.slice(0, 3),
        rank,
      })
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

    const tokens = estimateTokens(JSON.stringify(result))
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
    tricky,
  }
}

export function runControlEvaluation(entries: SearchableTool[], file: ControlQueryFile): ControlReport {
  return {
    note: file.note ?? 'Blind control set frozen after the first measurement.',
    frozenRule:
      'The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.',
    formulas:
      'top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.',
    noToolRule:
      'For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.',
    queries: file.queries.length,
    origins: file.origins ?? {},
    queriesList: file.queries,
    metrics: evaluateControlQueries(entries, file.queries),
  }
}

export function controlThresholdRows(
  metrics: ControlMetrics,
  thresholds: ControlThresholds,
  setId?: string,
): ControlThresholdRow[] {
  const prefix = setId ? `control ${setId}` : 'control set'
  const row = (label: string, actualValue: number, thresholdValue: number): ControlThresholdRow => {
    const margin = round(actualValue - thresholdValue, 4)
    const ok = margin >= 0
    return {
      metric: `${prefix} ${label} (${metrics.total} blind queries)`,
      threshold: `>= ${thresholdValue}`,
      actual: actualValue.toFixed(3),
      actualValue,
      thresholdValue,
      margin,
      ok,
      nearBoundary: ok && margin < CONTROL_NEAR_BOUNDARY_MARGIN,
    }
  }
  return [
    row('top-1', metrics.top1, thresholds.controlTop1Min),
    row('top-3', metrics.top3, thresholds.controlTop3Min),
    row('MRR', metrics.mrr, thresholds.controlMrrMin),
  ]
}

export async function verifyControlFileChecksum(filePath: string, expectedSha256?: string): Promise<string> {
  const bytes = await readFile(filePath)
  const actual = createHash('sha256').update(bytes).digest('hex')
  if (!expectedSha256) return actual
  const expected = expectedSha256.trim().toLowerCase()
  if (actual !== expected) {
    throw new Error(`Control query checksum mismatch for ${filePath}: expected ${expected}, got ${actual}`)
  }
  return actual
}

function bucketTable(title: string, buckets: Record<string, ControlBucket>): string[] {
  return [
    title,
    '',
    '| Bucket | Queries | Top-1 | Top-3 | MRR |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...Object.entries(buckets).map(
      ([key, row]) => `| \`${key}\` | ${row.total} | ${row.top1.toFixed(3)} | ${row.top3.toFixed(3)} | ${row.mrr.toFixed(3)} |`,
    ),
    '',
  ]
}

function rowResult(row: ControlThresholdRow, role: ControlSetRole): string {
  if (role === 'measurement') {
    if (!row.ok) return 'PONIŻEJ PROGU (pomiar)'
    return row.nearBoundary ? 'PASS — na granicy (pomiar)' : 'PASS (pomiar)'
  }
  if (!row.ok) return 'FAIL'
  return row.nearBoundary ? 'PASS — na granicy' : 'PASS'
}

export function markdownControlReport(
  report: ControlReport,
  heading = 'Blind control query set',
  thresholds?: ControlThresholds,
  setId?: string,
  role: ControlSetRole = 'tuning',
  dataFile = 'scripts/agent-ux-control-queries.json',
): string[] {
  const metrics = report.metrics
  const rows = thresholds ? controlThresholdRows(metrics, thresholds, setId) : []
  const nearRows = rows.filter((row) => row.nearBoundary)
  const lines = [
    `## ${heading}`,
    '',
    `Role: **${role}**${role === 'measurement' ? ' (measurement-only: never used for tuning, never blocks CI)' : ' (regression gate set)'}.`,
    '',
    `Queries: ${report.queries}. ${report.formulas}`,
    '',
    `No-tool rule: ${report.noToolRule}`,
    '',
    `Frozen-set rule: ${report.frozenRule}`,
    '',
    `Note: ${report.note}`,
    '',
    ...(rows.length > 0
      ? [
          'Control gate:',
          '',
          '| Metric | Threshold | Actual | Margin | Result |',
          '| --- | ---: | ---: | ---: | --- |',
          ...rows.map(
            (row) =>
              `| ${row.metric} | ${row.threshold} | ${row.actual} | ${row.margin >= 0 ? '+' : ''}${row.margin.toFixed(3)} | ${rowResult(row, role)} |`,
          ),
          '',
          ...(nearRows.length > 0
            ? [
                `Na granicy (zapas < ${CONTROL_NEAR_BOUNDARY_MARGIN}): ${nearRows
                  .map((row) => `${row.metric} — zapas +${row.margin.toFixed(3)} (wynik ${row.actual}, próg ${row.threshold})`)
                  .join('; ')}.`,
                '',
              ]
            : []),
        ]
      : []),
    '| Metric | Value |',
    '| --- | ---: |',
    `| Queries | ${metrics.total} |`,
    `| Top-1 | ${metrics.top1.toFixed(3)} |`,
    `| Top-3 | ${metrics.top3.toFixed(3)} |`,
    `| MRR | ${metrics.mrr.toFixed(3)} |`,
    `| No-tool accuracy | ${metrics.noToolCorrect}/${metrics.noToolTotal} |`,
    `| Avg search tokens | ${metrics.avgSearchTokens} |`,
    `| Max search tokens | ${metrics.maxSearchTokens} |`,
    '',
    ...bucketTable('By kind:', metrics.byKind),
    ...bucketTable('By language:', metrics.byLang),
    ...bucketTable('By trait (a query can carry several tags):', metrics.byTag),
    'Tricky queries (rank uses the expected or alternative list; picked shows the top 3):',
    '',
    '| ID | Query | Picked (top 3) | Acceptable | Rank |',
    '| --- | --- | --- | --- | ---: |',
    ...metrics.tricky.map(
      (row) =>
        `| \`${row.id}\` | ${row.query.replace(/\|/g, '\\|')} | ${row.picked.map((name) => `\`${name}\``).join(', ') || '—'} | ${[...row.expected, ...row.alternatives].map((name) => `\`${name}\``).join(', ')} | ${row.rank ?? '—'} |`,
    ),
    '',
    'Misses:',
    '',
    ...(metrics.misses.length === 0
      ? ['- none on the base catalog.']
      : metrics.misses.map(
          (miss) =>
            `- \`${miss.id}\` (${miss.kind}, ${miss.lang}) "${miss.query}" rank ${miss.rank ?? 'none'}; predicted ${miss.predicted.join(', ') || 'none'}; expected ${miss.expected.join(', ') || '(no tool)'}${miss.note ? `; ${miss.note}` : ''}`,
        )),
    '',
    ...(Object.keys(report.origins).length > 0
      ? [
          'Where the queries come from:',
          '',
          '| Kind | Origin |',
          '| --- | --- |',
          ...Object.entries(report.origins).map(([kind, origin]) => `| \`${kind}\` | ${origin} |`),
          '',
        ]
      : []),
    '### Queries in the blind control set',
    '',
    `The data file is \`console/${dataFile}\`. The queries are frozen after the first run; add a new set to test new wording.`,
    '',
    '| ID | Kind | Lang | Traits | Query | Expected |',
    '| --- | --- | --- | --- | --- | --- |',
    ...report.queriesList.map(
      (query) =>
        `| \`${query.id}\` | ${query.kind} | ${query.lang} | ${(query.tags ?? []).join(', ') || '—'} | ${query.query.replace(/\|/g, '\\|')} | ${query.expected.length > 0 ? query.expected.map((name) => `\`${name}\``).join(', ') : '(no tool)'} |`,
    ),
    '',
  ]
  return lines
}
