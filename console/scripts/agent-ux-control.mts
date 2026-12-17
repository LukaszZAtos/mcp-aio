#!/usr/bin/env tsx
/**
 * Blind control-set gate. Each data file listed in controlSets in
 * scripts/agent-ux-eval-config.json was written before its first ranking run
 * and is frozen after that run. Tuning sets gate CI; measurement-only sets are
 * reported but never used for tuning and never block CI. A passing set with any
 * metric margin below 0.03 is marked "na granicy" and reported as a warning,
 * not a failure. The script writes control.md, control.json and
 * control-chart.svg, and exits non-zero only when a tuning set misses a
 * threshold.
 *
 * Run from console/:
 *   npx tsx scripts/agent-ux-control.mts
 */
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  CONTROL_NEAR_BOUNDARY_MARGIN,
  controlThresholdRows,
  loadControlQueries,
  markdownControlReport,
  runControlEvaluation,
  verifyControlFileChecksum,
  type ControlMetrics,
  type ControlSetRole,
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
  role?: ControlSetRole
  sha256?: string
}

interface EvaluatedControlSet extends Required<Pick<ControlSetDefinition, 'id' | 'label' | 'file' | 'role'>> {
  sha256?: string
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

function setStatus(item: EvaluatedControlSet): string {
  const failed = item.rows.some((row) => !row.ok)
  const near = item.rows.some((row) => row.nearBoundary)
  if (item.role === 'measurement') {
    if (near) return 'POMIAR — na granicy'
    if (failed) return 'POMIAR — poniżej progu'
    return 'POMIAR'
  }
  if (failed) return 'FAIL'
  if (near) return 'PASS — na granicy'
  return 'PASS'
}

function setShortStatus(item: EvaluatedControlSet): string {
  const failed = item.rows.some((row) => !row.ok)
  const near = item.rows.some((row) => row.nearBoundary)
  if (item.role === 'measurement') return failed ? 'MEAS BELOW' : near ? 'MEAS WARN' : 'MEAS'
  if (failed) return 'FAIL'
  if (near) return 'WARN'
  return 'PASS'
}

function setWarnings(item: EvaluatedControlSet): string[] {
  return item.rows
    .filter((row) => row.nearBoundary)
    .map(
      (row) =>
        `WARN na granicy ${item.id} (${item.label}): ${row.metric} = ${row.actual}, margin +${row.margin.toFixed(3)} < ${CONTROL_NEAR_BOUNDARY_MARGIN.toFixed(2)} (threshold ${row.threshold})`,
    )
}

function measurementBelowLines(item: EvaluatedControlSet): string[] {
  if (item.role !== 'measurement') return []
  return item.rows
    .filter((row) => !row.ok)
    .map(
      (row) =>
        `POMIAR ${item.id}: ${row.metric} = ${row.actual}, margin ${row.margin.toFixed(3)} (threshold ${row.threshold}; measurement-only, does not block CI)`,
    )
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function controlChart(sets: EvaluatedControlSet[], combined: ControlMetrics, thresholds: ControlThresholds, tools: number): string {
  const width = 1080
  const height = 450
  const base = 345
  const top = 100
  const y = (value: number): number => base - value * (base - top)
  const metricDefs = [
    { key: 'top1' as const, label: 'Top-1', threshold: thresholds.controlTop1Min },
    { key: 'top3' as const, label: 'Top-3', threshold: thresholds.controlTop3Min },
    { key: 'mrr' as const, label: 'MRR', threshold: thresholds.controlMrrMin },
  ]
  const groupStart = 46
  const groupWidth = 122
  const barOffset = 34
  const barWidth = 26
  const leftBars = sets.flatMap((item, setIndex) => {
    const metrics = item.report.metrics
    const groupX = groupStart + setIndex * groupWidth
    const bars = metricDefs.flatMap((def, metricIndex) => {
      const x = groupX + metricIndex * barOffset
      const actual = metrics[def.key]
      const actualY = y(actual)
      const thresholdY = y(def.threshold)
      return [
        `<rect class="actual" x="${x}" y="${actualY.toFixed(1)}" width="${barWidth}" height="${(base - actualY).toFixed(1)}" rx="3"/>`,
        `<line class="mark" x1="${x - 3}" y1="${thresholdY.toFixed(1)}" x2="${x + barWidth + 3}" y2="${thresholdY.toFixed(1)}"/>`,
        `<text class="v" x="${x - 2}" y="${(actualY - 7).toFixed(1)}">${actual.toFixed(3)}</text>`,
        `<text class="l" x="${x + barWidth / 2}" y="${base + 18}" text-anchor="middle">${def.label}</text>`,
      ]
    })
    return [
      ...bars,
      `<text class="l" x="${groupX + 55}" y="${base + 36}" text-anchor="middle">${escapeXml(item.id)} (${metrics.total})</text>`,
    ]
  })
  const tableRows = sets.flatMap((item, index) => {
    const metrics = item.report.metrics
    const rowY = 108 + index * 30
    const short = setShortStatus(item)
    const color = short === 'FAIL' || short === 'MEAS BELOW' ? '#b91c1c' : short === 'WARN' || short === 'MEAS WARN' ? '#b45309' : '#0f766e'
    return [
      `<text class="l" x="575" y="${rowY}">${escapeXml(item.id)}</text>`,
      `<text class="l" x="650" y="${rowY}">${metrics.total}</text>`,
      `<text class="l" x="700" y="${rowY}">${metrics.top1.toFixed(3)} / ${metrics.top3.toFixed(3)} / ${metrics.mrr.toFixed(3)}</text>`,
      `<text class="v" x="955" y="${rowY}" fill="${color}">${short}</text>`,
    ]
  })
  const combinedY = 108 + sets.length * 30
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">`,
    '<title id="title">Blind control sets against their frozen thresholds</title>',
    `<desc id="desc">Left: top-1, top-3 and MRR for ${sets.length} control sets, with a line at each threshold. Right: table of set sizes, values and status; WARN means a passing set with margin below 0.03 (na granicy). Base catalog: ${tools} tools.</desc>`,
    '<rect width="1080" height="450" fill="#ffffff"/>',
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
    `<text class="t" x="24" y="30">Control sets (${combined.total} frozen queries, ${tools} tools)</text>`,
    '<text class="s" x="24" y="50">Dashed line = threshold (0.85 / 0.92 / 0.85); PASS = margin >= 0.03; WARN = na granicy (margin < 0.03); MEAS = measurement-only</text>',
    '<line class="axis" x1="40" y1="345" x2="530" y2="345"/>',
    `<line class="axis" x1="40" y1="${top}" x2="530" y2="${top}"/>`,
    '<line class="grid" x1="40" y1="222" x2="530" y2="222"/>',
    '<text class="s" x="8" y="349">0.0</text>',
    '<text class="s" x="8" y="226">0.5</text>',
    '<text class="s" x="8" y="104">1.0</text>',
    ...leftBars,
    '<line class="axis" x1="546" y1="24" x2="546" y2="415"/>',
    '<text class="t" x="565" y="30">Per set</text>',
    '<text class="s" x="565" y="50">Role, size, top-1 / top-3 / MRR and status</text>',
    '<text class="v" x="575" y="84">Set</text><text class="v" x="650" y="84">N</text><text class="v" x="700" y="84">Top-1 / Top-3 / MRR</text><text class="v" x="955" y="84">Status</text>',
    ...tableRows,
    `<text class="l" x="575" y="${combinedY + 10}">all</text><text class="l" x="650" y="${combinedY + 10}">${combined.total}</text><text class="l" x="700" y="${combinedY + 10}">${combined.top1.toFixed(3)} / ${combined.top3.toFixed(3)} / ${combined.mrr.toFixed(3)}</text>`,
    `<text class="s" x="24" y="425">No-tool: ${combined.noToolCorrect}/${combined.noToolTotal}. Measurement-only sets are reported but never block CI. Source: console/docs/proof-agent-ux/control.json.</text>`,
    '</svg>',
    '',
  ].join('\n')
}

function formatMargin(row: ControlThresholdRow): string {
  return `${row.actual} (${row.margin >= 0 ? '+' : ''}${row.margin.toFixed(3)})`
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
      role: 'tuning',
    },
  ]
  const sets: EvaluatedControlSet[] = []
  for (const definition of definitions) {
    const absoluteFile = join(consoleRoot, definition.file)
    await verifyControlFileChecksum(absoluteFile, definition.sha256)
    const file = await loadControlQueries(absoluteFile)
    const report = runControlEvaluation(baseCatalog, file)
    sets.push({
      id: definition.id,
      label: definition.label,
      file: definition.file,
      role: definition.role ?? 'tuning',
      ...(definition.sha256 ? { sha256: definition.sha256 } : {}),
      report,
      rows: controlThresholdRows(report.metrics, thresholds, definition.id),
    })
  }
  const combined = combineMetrics(sets)
  const allWarnings = sets.flatMap((item) => setWarnings(item))
  const measurementLines = sets.flatMap((item) => measurementBelowLines(item))
  const tuningFailures = sets
    .filter((item) => item.role === 'tuning')
    .flatMap((item) => item.rows.filter((row) => !row.ok).map((row) => ({ item, row })))
  const payload = {
    generatedAt: new Date().toISOString(),
    tools: baseCatalog.length,
    thresholds,
    nearBoundaryMargin: CONTROL_NEAR_BOUNDARY_MARGIN,
    frozenRule:
      'Each control set is frozen after its first ranking run. Queries are never edited after the first measurement; a new set is added instead. Sets with a recorded sha256 are verified against it.',
    roleRule:
      'Tuning sets gate CI. Measurement sets were written before their first run, are never used for tuning and never block CI. A set that passes with any metric margin below 0.03 is marked "na granicy" and appears as a warning, not a failure.',
    disclosure:
      'Set 1 was written before any ranking run. General fixes were made after seeing set 1, and set 2 was written before those fixes. General fixes were made after seeing set 2, and set 3 was written before those fixes. Set 4 was written after all tuning for sets 1-3, frozen with SHA-256 before its first run, and is never used for tuning. No query in any set was edited after its first run. control11 was frozen before its first run in R77; in R80 its six first-run error classes were fixed with general ranking changes and control11 was rerun unchanged as an after-fix measurement (the first-run result stays recorded in docs/agent-ux.md, control11.* and the quality table). control12 was frozen before its first run in R84; its 30 first-run error classes were fixed with general changes in a separate after-fix round and control12 was rerun unchanged as an after-fix measurement (the first-run result stays recorded in docs/agent-ux.md, control12.* and the quality table).',
    combined: {
      queries: combined.total,
      top1: combined.top1,
      top3: combined.top3,
      mrr: combined.mrr,
      noToolCorrect: combined.noToolCorrect,
      noToolTotal: combined.noToolTotal,
      misses: combined.misses.length,
    },
    warnings: allWarnings,
    measurementBelowThreshold: measurementLines,
    sets: sets.map((item) => ({
      id: item.id,
      label: item.label,
      file: item.file,
      role: item.role,
      ...(item.sha256 ? { sha256: item.sha256 } : {}),
      status: setStatus(item),
      warnings: setWarnings(item),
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
    `Roles and warnings: ${payload.roleRule}`,
    '',
    `Disclosure: ${payload.disclosure}`,
    '',
    '## Summary (margins are actual minus threshold)',
    '',
    '| Set | Role | Queries | Top-1 (margin) | Top-3 (margin) | MRR (margin) | No-tool | Status |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |',
    ...sets.map((item) => {
      const r = item.rows
      return `| ${item.id} | ${item.role} | ${item.report.metrics.total} | ${formatMargin(r[0]!)} | ${formatMargin(r[1]!)} | ${formatMargin(r[2]!)} | ${item.report.metrics.noToolCorrect}/${item.report.metrics.noToolTotal} | ${setStatus(item)} |`
    }),
    `| all | — | ${combined.total} | ${combined.top1.toFixed(3)} | ${combined.top3.toFixed(3)} | ${combined.mrr.toFixed(3)} | ${combined.noToolCorrect}/${combined.noToolTotal} | informational |`,
    '',
    ...(allWarnings.length > 0 ? ['## Warnings', '', ...allWarnings.map((line) => `- ${line}`), ''] : ['## Warnings', '', '- none (all passing sets have margin >= 0.03).', '']),
    ...(measurementLines.length > 0 ? ['## Measurement-only below threshold', '', ...measurementLines.map((line) => `- ${line}`), ''] : []),
    ...sets.flatMap((item) => [
      ...markdownControlReport(
        item.report,
        `${item.label} (${item.report.queries} frozen queries)`,
        thresholds,
        item.id,
        item.role,
        item.file,
      ),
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
      `CONTROL ${item.id} [${item.role}]: queries=${metrics.total} top1=${metrics.top1.toFixed(3)} top3=${metrics.top3.toFixed(3)} mrr=${metrics.mrr.toFixed(3)} noTool=${metrics.noToolCorrect}/${metrics.noToolTotal} misses=${metrics.misses.length} status=${setStatus(item)}`,
    )
    for (const row of item.rows) {
      const result = item.role === 'measurement' ? (row.ok ? 'MEAS-PASS' : 'MEAS-BELOW') : row.ok ? 'PASS' : 'FAIL'
      console.log(
        `${result} ${row.metric}: ${row.actual} (need ${row.threshold}, margin ${row.margin >= 0 ? '+' : ''}${row.margin.toFixed(3)}${row.nearBoundary ? ', na granicy' : ''})`,
      )
    }
  }
  console.log(
    `CONTROL combined: queries=${combined.total} top1=${combined.top1.toFixed(3)} top3=${combined.top3.toFixed(3)} mrr=${combined.mrr.toFixed(3)} noTool=${combined.noToolCorrect}/${combined.noToolTotal}`,
  )
  for (const line of allWarnings) console.warn(line)
  for (const line of measurementLines) console.log(line)
  const stepSummary = process.env.GITHUB_STEP_SUMMARY
  if (stepSummary) {
    const lines = [
      '## Blind control sets',
      '',
      '| Set | Role | N | Top-1 (margin) | Top-3 (margin) | MRR (margin) | Status |',
      '| --- | --- | ---: | ---: | ---: | ---: | --- |',
      ...sets.map((item) => {
        const r = item.rows
        return `| ${item.id} | ${item.role} | ${item.report.metrics.total} | ${formatMargin(r[0]!)} | ${formatMargin(r[1]!)} | ${formatMargin(r[2]!)} | ${setStatus(item)} |`
      }),
      '',
      ...(allWarnings.length > 0 ? ['### Warnings', '', ...allWarnings.map((line) => `- ${line}`), ''] : []),
      ...(measurementLines.length > 0 ? ['### Measurement-only below threshold', '', ...measurementLines.map((line) => `- ${line}`), ''] : []),
    ]
    await appendFile(stepSummary, `${lines.join('\n')}\n`)
  }
  if (tuningFailures.length > 0) {
    console.error(
      `CONTROL FAIL: ${tuningFailures
        .map(({ row }) => `${row.metric} (${row.actual}, need ${row.threshold})`)
        .join('; ')}`,
    )
    process.exit(1)
  }
  console.log(
    allWarnings.length > 0
      ? `PASS blind control gate (tuning sets); WARN na granicy: ${allWarnings.length} (measurement-only sets do not block)`
      : 'PASS blind control gate (tuning sets; all passing sets have margin >= 0.03)',
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
