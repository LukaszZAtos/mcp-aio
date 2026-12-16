/**
 * Writes the console data module for the usage-learning route from the R54
 * proof report. The test `tests/usage-learning-view.test.ts` fails when the
 * module drifts from `docs/proof-agent-ux/usage-learning.json`.
 *
 * Run from console/:
 *   npx tsx scripts/generate-usage-learning.mts
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { buildUsageLearningReport, renderUsageLearningModule } from './lib/usage-learning-report.mts'

const consoleRoot = process.cwd()
const data = buildUsageLearningReport(consoleRoot)
const target = join(consoleRoot, 'src', 'lib', 'usage-learning-report.ts')
writeFileSync(target, renderUsageLearningModule(data), 'utf8')
process.stdout.write(`Wrote ${target} with ${data.chunks.length} chunks and ${data.controlSets.length} control sets\n`)
