#!/usr/bin/env node
/**
 * R534: offline verifier for a downloaded SLA metrics export and optional
 * audit-chain file. Usage:
 *   npm run verify:sla-export -- <export.json> --chain <chain.json|chain.ndjson> [--json]
 */
import { readFileSync } from 'node:fs'
import { parseSlaChainFile, verifySlaExportArtifact } from '../agent-env-mcp-server/src/lib/sla-export-verifier.js'

function usage(): never {
  console.error('Usage: npm run verify:sla-export -- <export.json> --chain <chain.json|chain.ndjson> [--json]')
  process.exit(2)
}

const args = process.argv.slice(2)
let exportPath = ''
let chainPath = ''
let jsonOutput = false
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]
  if (arg === '--help' || arg === '-h') usage()
  if (arg === '--json') {
    jsonOutput = true
    continue
  }
  if (arg === '--chain') {
    const value = args[i + 1]
    if (!value || value.startsWith('--')) usage()
    chainPath = value
    i += 1
    continue
  }
  if (arg.startsWith('--')) usage()
  if (exportPath) usage()
  exportPath = arg
}
if (!exportPath) usage()

let exportRaw: unknown
try {
  exportRaw = JSON.parse(readFileSync(exportPath, 'utf8'))
} catch (error) {
  console.error(`Cannot read export file: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}

let chainEntries: unknown[] | null = null
let chainFormat: string | null = null
if (chainPath) {
  try {
    const parsed = parseSlaChainFile(readFileSync(chainPath, 'utf8'))
    chainEntries = parsed.entries
    chainFormat = parsed.format
  } catch (error) {
    console.error(`Cannot read chain file: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(2)
  }
}

const result = verifySlaExportArtifact(exportRaw, chainEntries)
if (jsonOutput) {
  console.log(JSON.stringify({ ...result, exportFile: exportPath, chainFile: chainPath || null, chainFormat }, null, 2))
} else {
  const record = exportRaw && typeof exportRaw === 'object' && !Array.isArray(exportRaw) ? exportRaw as Record<string, unknown> : {}
  console.log(`export: ${typeof record.id === 'string' ? record.id : '<unknown>'} index=${typeof record.index === 'number' ? record.index : '?'} format=${typeof record.format === 'string' ? record.format : '?'}`)
  console.log(`file signature: ${result.file.ok ? 'OK' : 'FAIL'} (content=${result.file.contentValid ? 'ok' : 'bad'} signature=${result.file.signatureValid ? 'ok' : 'bad'} chainEntry=${result.file.chainEntryValid ? 'ok' : 'bad'} reason=${result.file.reason})`)
  if (result.chain) {
    console.log(`chain: ${result.chain.ok ? 'OK' : 'FAIL'} entries=${result.chain.checked} firstIndex=${result.chain.firstIndex ?? 'null'} trimmedStart=${result.chain.trimmedStart} reason=${result.chain.reason}${result.chain.brokenAt !== null ? ` brokenAt=${result.chain.brokenAt}` : ''}`)
    console.log(`chain match: ${result.matchedEntry ? 'OK' : 'FAIL'}`)
  } else {
    console.log('chain: SKIPPED (no --chain file given)')
  }
  if (result.errors.length > 0) console.log(`errors: ${result.errors.join('; ')}`)
  console.log(result.ok ? 'VERIFIED' : 'VERIFICATION FAILED')
}
process.exit(result.ok ? 0 : 1)
