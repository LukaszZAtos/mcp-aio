#!/usr/bin/env tsx
/**
 * R8b follow-up: run the human-written hard query set on the checked catalog.
 * Writes docs/proof-agent-ux/hard.md and hard.json; eval.md and scale.md embed
 * the same generated section.
 *
 * Run from console/:
 *   npx tsx scripts/agent-ux-hard.mts
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadHardQueries, markdownHardReport, runHardEvaluation } from './lib/agent-ux-hard.mts'
import { loadSnapshotCatalog } from './lib/agent-ux-scale.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof-agent-ux')
const snapshotPath = join(proofDir, 'tools-snapshot.json')
const hardQueriesPath = join(consoleRoot, 'scripts/agent-ux-hard-queries.json')

async function main(): Promise<void> {
  const baseCatalog = await loadSnapshotCatalog(snapshotPath)
  const hardFile = await loadHardQueries(hardQueriesPath)
  const report = runHardEvaluation(baseCatalog, hardFile, [1, 3, 5])
  const payload = {
    generatedAt: new Date().toISOString(),
    ...report,
  }
  const md = [
    '# R8b hard human query report',
    '',
    `Generated: ${payload.generatedAt}`,
    '',
    ...markdownHardReport(report, `Hard human query set (R8b follow-up, ${report.queries} queries)`),
  ].join('\n')
  await mkdir(proofDir, { recursive: true })
  await writeFile(join(proofDir, 'hard.json'), `${JSON.stringify(payload, null, 2)}\n`)
  await writeFile(join(proofDir, 'hard.md'), md)
  const base = report.base
  console.log(
    `HARD base: queries=${base.total} top1=${base.top1.toFixed(3)} top3=${base.top3.toFixed(3)} mrr=${base.mrr.toFixed(3)} noTool=${base.noToolCorrect}/${base.noToolTotal} misses=${base.misses.length}`,
  )
  for (const level of report.levels) {
    console.log(
      `HARD x${level.multiplier}(tools=${level.tools}): top1=${level.metrics.top1.toFixed(3)} top3=${level.metrics.top3.toFixed(3)} mrr=${level.metrics.mrr.toFixed(3)} noTool=${level.metrics.noToolCorrect}/${level.metrics.noToolTotal}`,
    )
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
