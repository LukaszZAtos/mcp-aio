#!/usr/bin/env tsx
/**
 * R106 collision probes outside control1-control12. Reads the frozen probe file,
 * checks its SHA-256 and measures top-1/top-3/MRR/no-tool with the same rule as
 * the control sets. The first run is saved as the blind baseline; later runs
 * keep that baseline and record the after-fix measurement. Probes are
 * informational: they are not in controlSets and do not gate CI.
 *
 * Run from console/:
 *   npx tsx scripts/agent-ux-r106-probes.mts
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  loadControlQueries,
  runControlEvaluation,
  verifyControlFileChecksum,
  type ControlBucket,
  type ControlMetrics,
} from './lib/agent-ux-control.mts'
import { loadSnapshotCatalog } from './lib/agent-ux-scale.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof-agent-ux')
const snapshotPath = join(proofDir, 'tools-snapshot.json')
const probesPath = join(consoleRoot, 'scripts/agent-ux-r106-probes.json')
const proofJsonPath = join(proofDir, 'r106-probes.json')
const proofMdPath = join(proofDir, 'r106-probes.md')

function bucketLine(name: string, bucket: ControlBucket): string {
  return `| ${name} | ${bucket.total} | ${bucket.top1.toFixed(3)} | ${bucket.top3.toFixed(3)} | ${bucket.mrr.toFixed(3)} |`
}

function metricsBlock(metrics: ControlMetrics): string[] {
  return [
    `Queries: ${metrics.total} | top-1: ${metrics.top1.toFixed(3)} | top-3: ${metrics.top3.toFixed(3)} | MRR: ${metrics.mrr.toFixed(3)} | no-tool: ${metrics.noToolCorrect}/${metrics.noToolTotal} | misses: ${metrics.misses.length}`,
    '',
    '| Bucket | Queries | Top-1 | Top-3 | MRR |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...Object.entries(metrics.byLang).map(([name, bucket]) => bucketLine(`lang ${name}`, bucket)),
    '',
  ]
}

function missesBlock(metrics: ControlMetrics): string[] {
  return [
    '| ID | Lang | Query | Expected | Rank | Predicted |',
    '| --- | --- | --- | --- | ---: | --- |',
    ...(metrics.misses.length === 0
      ? ['| — | — | no misses | — | — | — |']
      : metrics.misses.map(
          (miss) =>
            `| ${miss.id} | ${miss.lang} | ${miss.query.replace(/\|/g, '\\|')} | ${miss.expected.join(', ')} | ${miss.rank ?? '—'} | ${miss.predicted.slice(0, 3).join(', ')} |`,
        )),
    '',
  ]
}

function markdown(metrics: ControlMetrics, firstRun: ControlMetrics | null, sha256: string): string {
  const lines = [
    '# R106 collision probes outside control1-control12',
    '',
    `Source: scripts/agent-ux-r106-probes.json (SHA-256 ${sha256}). These ${metrics.total} probes cover collisions between fresh non-tool surfaces (feedback reports/statistics, events/subscriptions/webhooks and server discovery/card/catalog) and catalog tools. They are not part of control1-control12 and are not listed in controlSets. Informational measurement only.`,
    '',
  ]
  if (firstRun) {
    lines.push(
      '## First probe run (blind baseline)',
      '',
      ...metricsBlock(firstRun),
      `Status: informational probe run; top-1 ${firstRun.top1.toFixed(3)} (${Math.round(firstRun.top1 * firstRun.total)}/${firstRun.total}), ${firstRun.misses.length} misses. No tuning before this run.`,
      '',
      '### First-run misses',
      '',
      ...missesBlock(firstRun),
    )
  }
  lines.push(
    '## After-fix probe rerun',
    '',
    ...metricsBlock(metrics),
    `Status: informational probe rerun; top-1 ${metrics.top1.toFixed(3)} (${Math.round(metrics.top1 * metrics.total)}/${metrics.total}), top-3 ${metrics.top3.toFixed(3)}, MRR ${metrics.mrr.toFixed(3)}, ${metrics.misses.length} misses.`,
    '',
    '### After-fix misses',
    '',
    ...missesBlock(metrics),
  )
  return lines.join('\n')
}

const expectedSha = (await readFile(`${probesPath}.sha256`, 'utf8')).trim()
await verifyControlFileChecksum(probesPath, expectedSha)
const catalog = await loadSnapshotCatalog(snapshotPath)
const file = await loadControlQueries(probesPath)
const report = runControlEvaluation(catalog, file)
const metrics = report.metrics
let firstRun: ControlMetrics | null = null
try {
  const previous = JSON.parse(await readFile(proofJsonPath, 'utf8')) as {
    firstRun?: ControlMetrics | null
    metrics?: ControlMetrics
  }
  firstRun = previous.firstRun ?? previous.metrics ?? null
} catch {
  // First run: no previous report yet.
}
if (!firstRun) firstRun = metrics
const output = {
  version: 1,
  role: 'probe',
  source: 'scripts/agent-ux-r106-probes.json',
  sha256: expectedSha,
  note: file.note,
  firstRun,
  metrics,
}
await writeFile(proofJsonPath, `${JSON.stringify(output, null, 2)}\n`)
await writeFile(proofMdPath, markdown(metrics, firstRun, expectedSha))
console.log(
  `PROBES r106: queries=${metrics.total} top1=${metrics.top1.toFixed(3)} top3=${metrics.top3.toFixed(3)} mrr=${metrics.mrr.toFixed(3)} noTool=${metrics.noToolCorrect}/${metrics.noToolTotal} misses=${metrics.misses.length}`,
)
