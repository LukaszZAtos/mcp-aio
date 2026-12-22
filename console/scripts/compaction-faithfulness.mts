#!/usr/bin/env tsx
/**
 * R453 / T178: compaction faithfulness harness.
 *
 * Runs the frozen blind set in scripts/compaction-faithfulness-tasks.json after
 * verifying its .sha256 sidecar. The deterministic half checks that every
 * compacted or trimmed result keeps the facts the question needs. The model
 * half asks the configured OpenAI-compatible chat model the same question from
 * the full result and from the compacted result and reports both pass rates
 * with 95% Wilson intervals.
 *
 * Without a key (EVAL_MODEL_API_KEY or OPENAI_API_KEY) the harness says plainly
 * that the model half was NOT RUN and still writes the complete deterministic
 * half. It never invents a model score. A provider failure does the same.
 *
 * Reports: docs/proof-agent-ux/compaction-faithfulness.json / .md (or
 * --output / --md paths). First run published unchanged.
 *
 * Run from console/:
 *   npx tsx scripts/compaction-faithfulness.mts
 *   EVAL_MODEL_API_KEY=... npx tsx scripts/compaction-faithfulness.mts
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  callOpenAiCompactionCompletion,
  compactionModelApiKey,
  formatCompactionMarkdown,
  pendingCompactionKeyMessage,
  resolveCompactionModelSettings,
  runCompactionFaithfulness,
  validateCompactionReport,
  verifyCompactionSetChecksum,
  type CompactionComplete,
} from './lib/compaction-faithfulness.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

function argument(name: string): string | null {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] ?? null : null
}

async function main(): Promise<void> {
  const setPath = join(consoleRoot, 'scripts', 'compaction-faithfulness-tasks.json')
  const outputPath = argument('--output') ?? join(consoleRoot, 'docs', 'proof-agent-ux', 'compaction-faithfulness.json')
  const mdPath = argument('--md') ?? join(consoleRoot, 'docs', 'proof-agent-ux', 'compaction-faithfulness.md')
  const { set, sha256 } = await verifyCompactionSetChecksum(setPath)
  const settings = resolveCompactionModelSettings(set)
  const apiKey = compactionModelApiKey(settings)
  const complete: CompactionComplete | undefined = settings.apiKeyPresent
    ? (request) => callOpenAiCompactionCompletion({ settings, apiKey, request })
    : undefined
  const report = await runCompactionFaithfulness({
    set,
    setSha256: sha256,
    setFile: 'console/scripts/compaction-faithfulness-tasks.json',
    settings,
    complete,
    measuredAt: new Date().toISOString(),
  })
  const problems = validateCompactionReport(report, set, sha256)
  if (problems.length > 0) throw new Error(`result validation failed: ${problems.join('; ')}`)
  await mkdir(dirname(outputPath), { recursive: true })
  await mkdir(dirname(mdPath), { recursive: true })
  await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  await writeFile(mdPath, formatCompactionMarkdown(report), 'utf8')
  console.log(
    `compaction-faithfulness: set=${set.id} tasks=${set.tasks.length} sha256=${sha256} deterministic=${report.deterministic.passed}/${report.deterministic.total} passed`,
  )
  if (report.modelHalf.status === 'not_run') {
    console.log(pendingCompactionKeyMessage(settings))
    if (report.modelHalf.reason && !report.modelHalf.reason.includes('pending key')) {
      console.log(`compaction-faithfulness: model half not run: ${report.modelHalf.reason}`)
    }
  } else if (report.modelHalf.summary) {
    const summary = report.modelHalf.summary
    console.log(
      `compaction-faithfulness: model half ran${report.modelHalf.fixture ? ' (fake fixture, not a real model measurement)' : ''} full=${summary.full.correct}/${summary.full.total} (${summary.full.rate ?? 'n/a'}, Wilson 95% ${summary.full.wilson95.lower}-${summary.full.wilson95.upper}) compacted=${summary.compacted.correct}/${summary.compacted.total} (${summary.compacted.rate ?? 'n/a'}, Wilson 95% ${summary.compacted.wilson95.lower}-${summary.compacted.wilson95.upper})`,
    )
    for (const row of report.modelHalf.results) {
      if (row.fullCorrect && !row.compactedCorrect) {
        console.log(`LOST ${row.id}: compacted answer missed ${row.compactedMissingFacts.join(', ') || 'required facts'}`)
      }
    }
  }
  console.log(`report=${outputPath} md=${mdPath}`)
  if (report.deterministic.failed > 0) process.exitCode = 1
}

await main()
