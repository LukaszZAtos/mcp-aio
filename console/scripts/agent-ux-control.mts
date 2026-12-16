#!/usr/bin/env tsx
/**
 * Blind control-set gate. Each data file listed in controlSets in
 * scripts/agent-ux-eval-config.json was written before its first ranking run
 * and is frozen after that run. This script measures every set, compares
 * top-1/top-3/MRR with the control thresholds, writes control.md, control.json
 * and control-chart.svg, and exits non-zero if any set misses a threshold.
 *
 * Run from console/:
 *   npx tsx scripts/agent-ux-control.mts
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  controlThresholdRows,
  loadControlQueries,
  markdownControlReport,
  runControlEvaluation,
  type ControlMetrics,
  type ControlThresholds,
  type ControlThresholdRow,
} from './lib/agent-ux-control.mts'
import { loadSnapshotCatalog } from './lib/agent-ux-scale.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof-agent-ux')
const snapshotPath = join(proofDir, 'tools-snapshot.json')
const configPath = join(consoleRoot, 'scripts/agent-ux-eval-config.json')

interface ControlSetDefinition {
  id: string
  label: string
  file: string
}

interface EvaluatedControlSet extends ControlSetDefinition {
  report: ReturnType<typeof runControlEvaluation>
  rows: ControlThresholdRow[]
}

function round(value: number, digits = 4): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function combineMetrics(sets: EvaluatedControlSet[]): ControlMetrics {
  const total = sets.reduce((sum, item) => sum + item.report.metrics.total, 0)
  const safeTotal = Math.max(total, 1)
  const top1 = sets.reduce((sum, item) => sum + item.report.metrics.top1 * item.report.metrics.total, 0)
  const top3 = sets.reduce((sum, item) => sum + item.report.metrics.top3 * item.report.metrics.total, 0)
  const mrr = sets.reduce((sum, item) => sum + item.report.metrics.mrr * item.report.metrics.total, 0)
  const misses = sets.flatMap((item) => item.report.metrics.misses)
  return {
    total,
    top1: round(top1 / safeTotal),
    top3: round(top3 / safeTotal),
    mrr: round(mrr / safeTotal),
    noToolTotal: sets.reduce((sum, item) => sum + item.report.metrics.noToolTotal, 0),
    noToolCorrect: sets.reduce((sum, item) => sum + item.report.metrics.noToolCorrect, 0),
    avgSearchTokens: Math.round(
      sets.reduce((sum, item) => sum + item.report.metrics.avgSearchTokens * item.report.metrics.total, 0) / safeTotal,
    ),
    maxSearchTokens: Math.max(...sets.map((item) => item.report.metrics.maxSearchTokens), 0),
    misses,
    byKind: {},
    byLang: {},
    byTag: {},
    tricky: [],
  }
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function controlChart(
  sets: EvaluatedControlSet[],
  combined: ControlMetrics,
  thresholds: ControlThresholds,
  tools: number,
): string {
  const base = 330
  const top = 100
  const y = (value: number): number => base - value * (base - top)
  const metricDefs = [
    { key: 'top1' as const, label: 'Top-1', threshold: thresholds.controlTop1Min },
    { key: 'top3' as const, label: 'Top-3', threshold: thresholds.controlTop3Min },
    { key: 'mrr' as const, label: 'MRR', threshold: thresholds.controlMrrMin },
  ]
  const groupWidth = 148
  const leftBars = sets.flatMap((item, setIndex) => {
    const metrics = item.report.metrics
    const groupX = 58 + setIndex * groupWidth
    const bars = metricDefs.flatMap((def, metricIndex) => {
      const x = groupX + metricIndex * 42
      const actual = metrics[def.key]
      const actualY = y(actual)
      const thresholdY = y(def.threshold)
      return [
        `<rect class="actual" x="${x}" y="${actualY.toFixed(1)}" width="30" height="${(base - actualY).toFixed(1)}" rx="3"/>`,
        `<line class="mark" x1="${x - 3}" y1="${thresholdY.toFixed(1)}" x2="${x + 33}" y2="${thresholdY.toFixed(1)}"/>`,
        `<text class="v" x="${x - 1}" y="${(actualY - 7).toFixed(1)}">${actual.toFixed(3)}</text>`,
        `<text class="l" x="${x + 15}" y="${base + 18}" text-anchor="middle">${def.label}</text>`,
      ]
    })
    return [
      ...bars,
      `<text class="l" x="${groupX + 60}" y="${base + 36}" text-anchor="middle">${escapeXml(item.id)} (${metrics.total})</text>`,
    ]
  })
  const tableRows = sets.flatMap((item, index) => {
    const metrics = item.report.metrics
    const rowY = 98 + index * 34
    const pass = item.rows.every((row) => row.ok)
    return [
      `<text class="l" x="560" y="${rowY}">${escapeXml(item.id)}</text>`,
      `<text class="l" x="660" y="${rowY}">${metrics.total}</text>`,
      `<text class="l" x="730" y="${rowY}">${metrics.top1.toFixed(3)} / ${metrics.top3.toFixed(3)} / ${metrics.mrr.toFixed(3)}</text>`,
      `<text class="v" x="900" y="${rowY}" fill="${pass ? '#0f766e' : '#b91c1c'}">${pass ? 'PASS' : 'FAIL'}</text>`,
    ]
  })
  const combinedY = 98 + sets.length * 34
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="430" viewBox="0 0 960 430" role="img" aria-labelledby="title desc">',
    '<title id="title">Blind control sets against their frozen thresholds</title>',
    `<desc id="desc">Left: top-1, top-3 and MRR for ${sets.length} blind control sets, with a line at each threshold. Right: table of set sizes and values. Base catalog: ${tools} tools.</desc>`,
    '<rect width="960" height="430" fill="#ffffff"/>',
    '<style>',
    '  .t { font: 600 17px Arial, sans-serif; fill: #14213d; }',
    '  .s { font: 11px Arial, sans-serif; fill: #4a5568; }',
    '  .l { font: 11px Arial, sans-serif; fill: #1f2937; }',
    '  .v { font: 700 11px Arial, sans-serif; fill: #1f2937; }',
    '  .axis { stroke: #cbd5e1; stroke-width: 1; }',
    '  .grid { stroke: #e2e8f0; stroke-width: 1; stroke-dasharray: 3 3; }',
    '  .actual { fill: #0f766e; }',
    '  .mark { stroke: #b45309; stroke-width: 2; stroke-dasharray: 4 2; }',
    '</style>',
    `<text class="t" x="24" y="30">Blind control sets (${combined.total} frozen queries, ${tools} tools)</text>`,
    '<text class="s" x="24" y="50">Queries written before their first run; dashed line = control threshold (0.85 / 0.92 / 0.85)</text>',
    '<line class="axis" x1="42" y1="330" x2="500" y2="330"/>',
    `<line class="axis" x1="42" y1="${top}" x2="500" y2="${top}"/>`,
    '<line class="grid" x1="42" y1="215" x2="500" y2="215"/>',
    '<text class="s" x="8" y="334">0.0</text>',
    '<text class="s" x="8" y="219">0.5</text>',
    '<text class="s" x="8" y="104">1.0</text>',
    ...leftBars,
    '<line class="axis" x1="516" y1="24" x2="516" y2="400"/>',
    '<text class="t" x="540" y="30">Per set</text>',
    '<text class="s" x="540" y="50">Sizes and top-1 / top-3 / MRR</text>',
    '<text class="v" x="560" y="78">Set</text><text class="v" x="660" y="78">N</text><text class="v" x="730" y="78">Top-1 / Top-3 / MRR</text><text class="v" x="900" y="78">Gate</text>',
    ...tableRows,
    `<text class="l" x="560" y="${combinedY + 10}">all</text><text class="l" x="660" y="${combinedY + 10}">${combined.total}</text><text class="l" x="730" y="${combinedY + 10}">${combined.top1.toFixed(3)} / ${combined.top3.toFixed(3)} / ${combined.mrr.toFixed(3)}</text>`,
    `<text class="s" x="24" y="405">No-tool accuracy: ${combined.noToolCorrect}/${combined.noToolTotal}. Source: console/docs/proof-agent-ux/control.json and control-chart.svg.</text>`,
    '</svg>',
    '',
  ].join('\n')
}

async function main(): Promise<void> {
  const baseCatalog = await loadSnapshotCatalog(snapshotPath)
  const config = JSON.parse(await readFile(configPath, 'utf8')) as {
    thresholds: ControlThresholds
    controlSets?: ControlSetDefinition[]
  }
  const thresholds: ControlThresholds = {
    controlTop1Min: config.thresholds.controlTop1Min,
    controlTop3Min: config.thresholds.controlTop3Min,
    controlMrrMin: config.thresholds.controlMrrMin,
  }
  const definitions: ControlSetDefinition[] = config.controlSets ?? [
    {
      id: 'control1',
      label: 'Blind control set 1 (80 queries, written before any ranking run)',
      file: 'scripts/agent-ux-control-queries.json',
    },
  ]
  const sets: EvaluatedControlSet[] = []
  for (const definition of definitions) {
    const file = await loadControlQueries(join(consoleRoot, definition.file))
    const report = runControlEvaluation(baseCatalog, file)
    sets.push({ ...definition, report, rows: controlThresholdRows(report.metrics, thresholds, definition.id) })
  }
  const combined = combineMetrics(sets)
  const allRows = sets.flatMap((item) => item.rows)
  const payload = {
    generatedAt: new Date().toISOString(),
    tools: baseCatalog.length,
    thresholds,
    frozenRule:
      'Each control set is frozen after its first ranking run. Queries are never edited after the first measurement; a new set is added instead.',
    disclosure:
      'Set 1 was written before any ranking run. General fixes were made after seeing set 1, and set 2 was written before those fixes. General fixes were made after seeing set 2, and set 3 was written before those fixes. No query in any set was edited after its first run. All sets must pass the same thresholds.',
    combined: {
      queries: combined.total,
      top1: combined.top1,
      top3: combined.top3,
      mrr: combined.mrr,
      noToolCorrect: combined.noToolCorrect,
      noToolTotal: combined.noToolTotal,
      misses: combined.misses.length,
    },
    sets: sets.map((item) => ({
      id: item.id,
      label: item.label,
      file: item.file,
      thresholdRows: item.rows,
      ...item.report,
    })),
  }
  const md = [
    '# Blind control query report',
    '',
    `Generated: ${payload.generatedAt}`,
    '',
    `Frozen-set rule: ${payload.frozenRule}`,
    '',
    `Disclosure: ${payload.disclosure}`,
    '',
    'Combined summary (all sets, informational; each set must pass the gate on its own):',
    '',
    '| Set | Queries | Top-1 | Top-3 | MRR | No-tool | Gate |',
    '| --- | ---: | ---: | ---: | ---: | ---: | --- |',
    ...sets.map(
      (item) =>
        `| ${item.id} | ${item.report.metrics.total} | ${item.report.metrics.top1.toFixed(3)} | ${item.report.metrics.top3.toFixed(3)} | ${item.report.metrics.mrr.toFixed(3)} | ${item.report.metrics.noToolCorrect}/${item.report.metrics.noToolTotal} | ${item.rows.every((row) => row.ok) ? 'PASS' : 'FAIL'} |`,
    ),
    `| all | ${combined.total} | ${combined.top1.toFixed(3)} | ${combined.top3.toFixed(3)} | ${combined.mrr.toFixed(3)} | ${combined.noToolCorrect}/${combined.noToolTotal} | ${allRows.every((row) => row.ok) ? 'PASS' : 'FAIL'} |`,
    '',
    ...sets.flatMap((item) => [
      ...markdownControlReport(item.report, `${item.label} (${item.report.queries} frozen queries)`, thresholds),
      '',
    ]),
  ]
    .join('\n')
    .replace(/\n+$/, '\n')
  await mkdir(proofDir, { recursive: true })
  await writeFile(join(proofDir, 'control.json'), `${JSON.stringify(payload, null, 2)}\n`)
  await writeFile(join(proofDir, 'control.md'), md)
  await writeFile(join(proofDir, 'control-chart.svg'), controlChart(sets, combined, thresholds, baseCatalog.length))
  for (const item of sets) {
    const metrics = item.report.metrics
    console.log(
      `CONTROL ${item.id}: queries=${metrics.total} top1=${metrics.top1.toFixed(3)} top3=${metrics.top3.toFixed(3)} mrr=${metrics.mrr.toFixed(3)} noTool=${metrics.noToolCorrect}/${metrics.noToolTotal} misses=${metrics.misses.length}`,
    )
    for (const row of item.rows) console.log(`${row.ok ? 'PASS' : 'FAIL'} ${row.metric}: ${row.actual} (need ${row.threshold})`)
  }
  console.log(
    `CONTROL combined: queries=${combined.total} top1=${combined.top1.toFixed(3)} top3=${combined.top3.toFixed(3)} mrr=${combined.mrr.toFixed(3)} noTool=${combined.noToolCorrect}/${combined.noToolTotal}`,
  )
  if (allRows.some((row) => !row.ok)) {
    console.error(
      `CONTROL FAIL: ${allRows
        .filter((row) => !row.ok)
        .map((row) => `${row.metric} (${row.actual}, need ${row.threshold})`)
        .join('; ')}`,
    )
    process.exit(1)
  }
  console.log('PASS blind control gate (all sets)')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
