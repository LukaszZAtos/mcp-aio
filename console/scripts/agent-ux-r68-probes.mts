#!/usr/bin/env tsx
/**
 * R68 probes outside control10. Reads the frozen probe file, checks its
 * SHA-256 and measures top-1/top-3/MRR/no-tool with the same rule as the
 * control sets. Probes are informational: they are not in controlSets and do
 * not gate CI.
 *
 * Run from console/:
 *   npx tsx scripts/agent-ux-r68-probes.mts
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
const probesPath = join(consoleRoot, 'scripts/agent-ux-r68-probes.json')

function bucketLine(name: string, bucket: ControlBucket): string {
  return `| ${name} | ${bucket.total} | ${bucket.top1.toFixed(3)} | ${bucket.top3.toFixed(3)} | ${bucket.mrr.toFixed(3)} |`
}

function markdown(metrics: ControlMetrics, sha256: string): string {
  return [
    '# R68 probes outside control10',
    '',
    `Source: scripts/agent-ux-r68-probes.json (SHA-256 ${sha256}). These ${metrics.total} probes are in the same classes as the 30 control10 misses, are not part of control10 and are not listed in controlSets. Informational measurement only.`,
    '',
    `Queries: ${metrics.total} | top-1: ${metrics.top1.toFixed(3)} | top-3: ${metrics.top3.toFixed(3)} | MRR: ${metrics.mrr.toFixed(3)} | no-tool: ${metrics.noToolCorrect}/${metrics.noToolTotal} | misses: ${metrics.misses.length}`,
    '',
    '| Bucket | Queries | Top-1 | Top-3 | MRR |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...Object.entries(metrics.byLang).map(([name, bucket]) => bucketLine(`lang ${name}`, bucket)),
    '',
    '## Misses',
    '',
    ...(metrics.misses.length === 0
      ? ['No misses.']
      : [
          '| ID | Lang | Query | Expected | Rank | Predicted |',
          '| --- | --- | --- | --- | ---: | --- |',
          ...metrics.misses.map(
            (miss) =>
              `| ${miss.id} | ${miss.lang} | ${miss.query.replace(/\|/g, '\\|')} | ${miss.expected.join(', ')} | ${miss.rank ?? '—'} | ${miss.predicted.slice(0, 3).join(', ')} |`,
          ),
        ]),
    '',
  ].join('\n')
}

const expectedSha = (await readFile(`${probesPath}.sha256`, 'utf8')).trim()
await verifyControlFileChecksum(probesPath, expectedSha)
const catalog = await loadSnapshotCatalog(snapshotPath)
const file = await loadControlQueries(probesPath)
const report = runControlEvaluation(catalog, file)
const metrics = report.metrics
const output = {
  version: 1,
  role: 'probe',
  source: 'scripts/agent-ux-r68-probes.json',
  sha256: expectedSha,
  note: file.note,
  metrics,
}
await writeFile(join(proofDir, 'r68-probes.json'), `${JSON.stringify(output, null, 2)}\n`)
await writeFile(join(proofDir, 'r68-probes.md'), markdown(metrics, expectedSha))
console.log(
  `PROBES r68: queries=${metrics.total} top1=${metrics.top1.toFixed(3)} top3=${metrics.top3.toFixed(3)} mrr=${metrics.mrr.toFixed(3)} noTool=${metrics.noToolCorrect}/${metrics.noToolTotal} misses=${metrics.misses.length}`,
)
