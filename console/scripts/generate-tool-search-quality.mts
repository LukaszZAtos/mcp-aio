/**
 * Writes the console data module for the tool-search quality route from the
 * repository reports. The report numbers stay the source of truth; the test
 * `tests/tool-search-quality.test.ts` fails when the module drifts.
 *
 * Run from console/:
 *   npx tsx scripts/generate-tool-search-quality.mts
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { buildToolSearchQuality, renderQualityModule } from './lib/tool-search-quality.mts'

const consoleRoot = process.cwd()
const data = buildToolSearchQuality(consoleRoot)
const target = join(consoleRoot, 'src', 'lib', 'tool-search-quality.ts')
writeFileSync(target, renderQualityModule(data), 'utf8')
process.stdout.write(`Wrote ${target} with ${data.sets.length} control sets\n`)
