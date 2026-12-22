/**
 * R436 / T163: generate or check console/docs/host-schema-scan.md from the
 * real 386-tool surface. Read-only over schemas: this script changes no tools,
 * descriptions, schemas, snapshot or prefix hashes.
 *
 *   cd console
 *   npx tsx scripts/host-schema-scan.mts --write
 *   npx tsx scripts/host-schema-scan.mts --check
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { collectRepoSurface } from './lib/surface-corpus.mts'
import { renderHostSchemaReport, scanHostSchemas } from './lib/host-schema-scan.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const reportPath = join(consoleRoot, 'docs/host-schema-scan.md')
const writeMode = process.argv.includes('--write')
const checkMode = process.argv.includes('--check') || !writeMode

const { tools } = await collectRepoSurface({ wireSchemas: true })
const scan = scanHostSchemas(tools)
const report = renderHostSchemaReport(scan)
const s = scan.summary
const line =
  `host-schema:scan tools=${s.tools} bytesMax=${s.maxBytes} depthMax=${s.maxDepth} ` +
  `propertyNames=${s.propertyNamesTools}/${s.propertyNamesOccurrences} ` +
  `anyOf=${s.anyOfTools}/${s.anyOfOccurrences} oneOf=${s.oneOfOccurrences} allOf=${s.allOfOccurrences} ` +
  `ref=${s.refOccurrences} openObjects=${s.openObjectTools}/${s.openObjectNodes} ` +
  `patterns=${s.patternTools}/${s.patternOccurrences} maxPatternLength=${s.patternMaxLength} ` +
  `maxPatternComplexity=${s.patternMaxComplexity} digest=${s.metricsDigest.slice(0, 12)}`

if (writeMode) {
  await writeFile(reportPath, report, 'utf8')
  console.log(`${line} wrote=${reportPath}`)
} else if (checkMode) {
  let existing = ''
  try {
    existing = await readFile(reportPath, 'utf8')
  } catch {
    console.error(`FAIL host schema report missing: ${reportPath}`)
    console.error('Run: npx tsx scripts/host-schema-scan.mts --write')
    process.exit(1)
  }
  if (existing !== report) {
    console.error(`FAIL host schema report differs from a fresh scan: ${reportPath}`)
    console.error('Run: npx tsx scripts/host-schema-scan.mts --write')
    process.exit(1)
  }
  console.log(`${line} report=fresh`)
}
