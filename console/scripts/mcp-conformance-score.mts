#!/usr/bin/env tsx
/**
 * R582: deterministic A-F conformance score from the pinned saved summary.
 *
 * Usage (from console/):
 *   npx tsx scripts/mcp-conformance-score.mts [--summary PATH] [--out PATH]
 *
 * It never runs the live suite or a CI job; it checks the pinned suite version
 * and summary SHA-256 and prints the scorecard JSON (and optionally writes it).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

import { loadPinnedConformanceScore } from '../agent-env-mcp-server/src/lib/conformance-score.js'

function parseArgs(): { summaryPath?: string; outPath?: string } {
  const args = process.argv.slice(2)
  let summaryPath: string | undefined
  let outPath: string | undefined
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--summary') {
      if (!args[index + 1]) throw new Error('--summary requires a path')
      summaryPath = resolve(args[index + 1]!)
      index += 1
    } else if (args[index] === '--out') {
      if (!args[index + 1]) throw new Error('--out requires a path')
      outPath = resolve(args[index + 1]!)
      index += 1
    } else {
      throw new Error(`Unknown argument: ${args[index]}`)
    }
  }
  return { summaryPath, outPath }
}

try {
  const { summaryPath, outPath } = parseArgs()
  const result = loadPinnedConformanceScore(summaryPath)
  if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true })
    writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8')
    console.error(`[score] wrote ${outPath}`)
  }
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(`[score] ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
