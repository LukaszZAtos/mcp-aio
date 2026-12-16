#!/usr/bin/env tsx
/**
 * R8b catalog scale test: the same evaluation queries as R4 plus the 60-query
 * R1 benchmark on a catalog artificially enlarged x3 and x5. Reports ranking
 * quality (top-1, top-3, MRR) and token cost before/after size growth.
 *
 * Run from console/:
 *   npx tsx scripts/agent-ux-scale.mts
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  loadHardQueries,
  markdownHardReport,
  runHardEvaluation,
} from './lib/agent-ux-hard.mts'
import {
  loadSnapshotCatalog,
  markdownScaleReport,
  runScaleEvaluation,
  type ScaleQuery,
} from './lib/agent-ux-scale.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof-agent-ux')
const snapshotPath = join(proofDir, 'tools-snapshot.json')
const evalConfigPath = join(consoleRoot, 'scripts/agent-ux-eval-config.json')
const benchQueriesPath = join(consoleRoot, 'scripts/agent-ux-bench-queries.json')
const hardQueriesPath = join(consoleRoot, 'scripts/agent-ux-hard-queries.json')

interface EvalConfig {
  scenarios: Array<{
    id: string
    task: string
    searchQuery?: string
    expected: string[]
    alternatives?: string[]
  }>
}

async function main(): Promise<void> {
  const baseCatalog = await loadSnapshotCatalog(snapshotPath)
  const evalConfig = JSON.parse(await readFile(evalConfigPath, 'utf8')) as EvalConfig
  const bench = JSON.parse(await readFile(benchQueriesPath, 'utf8')) as {
    queries: Array<{ id: string; query: string; expected: string[] }>
  }
  const scenarios: ScaleQuery[] = evalConfig.scenarios.map((scenario) => ({
    id: scenario.id,
    query: scenario.searchQuery ?? scenario.task,
    expected: scenario.expected,
    alternatives: scenario.alternatives,
  }))
  const benchQueries: ScaleQuery[] = bench.queries.map((query) => ({
    id: query.id,
    query: query.query,
    expected: query.expected,
  }))

  const scenarioReport = runScaleEvaluation(baseCatalog, scenarios, [1, 3, 5])
  const benchReport = runScaleEvaluation(baseCatalog, benchQueries, [1, 3, 5])
  const hardFile = await loadHardQueries(hardQueriesPath)
  const hardReport = runHardEvaluation(baseCatalog, hardFile, [1, 3, 5])
  const report = {
    generatedAt: new Date().toISOString(),
    scenarios: scenarioReport,
    benchmark: benchReport,
    hard: hardReport,
  }

  const md = [
    '# R8b catalog scale report',
    '',
    `Generated: ${report.generatedAt}`,
    '',
    'Same ranking function (`searchToolCatalog`) and the same query sets as `eval.md` (20 scenarios) and `agent-ux-bench-queries.json` (60 queries), run on x1, x3 and x5 synthetic catalogs.',
    '',
    '## Evaluation scenarios (20)',
    '',
    markdownScaleReport(scenarioReport),
    '## Gateway benchmark queries (60)',
    '',
    markdownScaleReport(benchReport),
    ...markdownHardReport(hardReport, `Hard human query set (${hardReport.queries} queries)`),
  ].join('\n')

  await mkdir(proofDir, { recursive: true })
  await writeFile(join(proofDir, 'scale.json'), `${JSON.stringify(report, null, 2)}\n`)
  await writeFile(join(proofDir, 'scale.md'), md)
  for (const [name, scale] of [
    ['scenarios', scenarioReport],
    ['benchmark', benchReport],
  ] as const) {
    console.log(
      `SCALE ${name}: ` +
        scale.levels
          .map(
            (level) =>
              `x${level.multiplier}(tools=${level.tools},top1=${level.top1.toFixed(3)},top3=${level.top3.toFixed(3)},mrr=${level.mrr.toFixed(3)},avgTok=${level.avgSearchTokens},maxTok=${level.maxSearchTokens})`,
          )
          .join(' '),
    )
  }
  console.log(
    `SCALE hard: ` +
      hardReport.levels
        .map(
          (level) =>
            `x${level.multiplier}(tools=${level.tools},top1=${level.metrics.top1.toFixed(3)},top3=${level.metrics.top3.toFixed(3)},mrr=${level.metrics.mrr.toFixed(3)},noTool=${level.metrics.noToolCorrect}/${level.metrics.noToolTotal})`,
        )
        .join(' '),
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
