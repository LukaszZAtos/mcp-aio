#!/usr/bin/env node
/**
 * R534/R535: offline verifier for downloaded SLA metrics exports and an
 * optional audit-chain file. Usage:
 *   npm run verify:sla-export -- <export.json> [<export2.json> ...] --chain <chain.json|chain.ndjson> [--json]
 * Exit codes: 0 all verified, 1 verification failure, 2 usage or read error.
 */
import { verifySlaExportBatchFiles } from '../agent-env-mcp-server/src/lib/sla-export-verifier.js'

function usage(): never {
  console.error('Usage: npm run verify:sla-export -- <export.json> [<export2.json> ...] --chain <chain.json|chain.ndjson> [--json]')
  process.exit(2)
}

const args = process.argv.slice(2)
const exportPaths: string[] = []
let chainPath = ''
let jsonOutput = false
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]!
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
  exportPaths.push(arg)
}
if (exportPaths.length === 0) usage()

const result = verifySlaExportBatchFiles(exportPaths, chainPath || null)
if (jsonOutput) {
  console.log(JSON.stringify(result, null, 2))
} else {
  for (const row of result.results) {
    console.log(`export: ${row.id ?? '<unreadable>'} file=${row.exportFile} index=${row.index ?? '?'} format=${row.format ?? '?'}`)
    if (!row.file) {
      console.log(`file: FAIL (${row.errors.join('; ')})`)
      continue
    }
    console.log(`file signature: ${row.file.ok ? 'OK' : 'FAIL'} (content=${row.file.contentValid ? 'ok' : 'bad'} signature=${row.file.signatureValid ? 'ok' : 'bad'} chainEntry=${row.file.chainEntryValid ? 'ok' : 'bad'} reason=${row.file.reason})`)
    if (row.chain) {
      console.log(`chain: ${row.chain.ok ? 'OK' : 'FAIL'} entries=${row.chain.checked} firstIndex=${row.chain.firstIndex ?? 'null'} trimmedStart=${row.chain.trimmedStart} reason=${row.chain.reason}${row.chain.brokenAt !== null ? ` brokenAt=${row.chain.brokenAt}` : ''}`)
      console.log(`chain match: ${row.matchedEntry ? 'OK' : 'FAIL'}`)
    }
    if (row.errors.length > 0) console.log(`errors: ${row.errors.join('; ')}`)
  }
  if (!result.chainFile) console.log('chain: SKIPPED (no --chain file given)')
  else if (result.chainError) console.log(`chain: READ ERROR (${result.chainError})`)
  console.log(`SUMMARY: ${result.passed}/${result.total} verified, failed=${result.failed}, usageErrors=${result.usageErrors}`)
  console.log(result.ok ? 'VERIFIED' : result.usageErrors > 0 ? 'USAGE ERROR' : 'VERIFICATION FAILED')
}
process.exit(result.ok ? 0 : result.usageErrors > 0 ? 2 : 1)
