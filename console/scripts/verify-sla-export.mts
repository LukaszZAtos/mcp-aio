#!/usr/bin/env node
/**
 * R534/R535/R536: offline verifier for downloaded SLA metrics exports and an
 * optional audit-chain file. Usage:
 *   npm run verify:sla-export -- <export.json> [<export2.json> ...] --chain <chain.json|chain.ndjson> [--json] [--report <report.json>]
 *   npm run verify:sla-export -- --dir <directory> --chain <chain.json|chain.ndjson> [--json] [--report <report.json>]
 * Directory mode verifies every slaexp_<16hex>.json file in one pass and writes
 * a JSON report artifact (default: <directory>/sla-export-verification-report.json).
 * Exit codes: 0 all verified, 1 verification failure, 2 usage or read error.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { verifySlaExportBatchFiles, verifySlaExportDirectory, type SlaExportBatchResult } from '../agent-env-mcp-server/src/lib/sla-export-verifier.js'

const USAGE = 'Usage: npm run verify:sla-export -- <export.json> [...] --chain <chain.json|chain.ndjson> [--json] [--report <report.json>] | --dir <directory> --chain <chain.json|chain.ndjson> [--json] [--report <report.json>]'

function usage(): never {
  console.error(USAGE)
  process.exit(2)
}

const args = process.argv.slice(2)
const exportPaths: string[] = []
let chainPath = ''
let directory = ''
let reportPath = ''
let jsonOutput = false
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]!
  if (arg === '--help' || arg === '-h') usage()
  if (arg === '--json') {
    jsonOutput = true
    continue
  }
  if (arg === '--chain' || arg === '--dir' || arg === '--report') {
    const value = args[i + 1]
    if (!value || value.startsWith('--')) usage()
    if (arg === '--chain') chainPath = value
    else if (arg === '--dir') directory = value
    else reportPath = value
    i += 1
    continue
  }
  if (arg.startsWith('--')) usage()
  exportPaths.push(arg)
}
if (directory && exportPaths.length > 0) usage()
if (!directory && exportPaths.length === 0) usage()

function writeReportArtifact(path: string, report: Record<string, unknown>): string | null {
  try {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

function printRows(result: SlaExportBatchResult): void {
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
}

if (directory) {
  const result = verifySlaExportDirectory(directory, chainPath || null)
  const report = {
    version: 1,
    generatedAt: new Date().toISOString(),
    mode: 'dir',
    ok: result.ok,
    directory: result.directory,
    scannedFiles: result.scannedFiles,
    total: result.total,
    passed: result.passed,
    failed: result.failed,
    usageErrors: result.usageErrors,
    chainFile: result.chainFile,
    chainFormat: result.chainFormat,
    chain: result.chain,
    chainError: result.chainError,
    ...(result.error ? { error: result.error } : {}),
    results: result.results,
  }
  const artifactPath = reportPath || join(directory, 'sla-export-verification-report.json')
  let artifactError: string | null = null
  if (reportPath || result.error !== 'directory_unreadable' && result.error !== 'directory_not_directory') {
    artifactError = writeReportArtifact(artifactPath, report)
  } else {
    artifactError = 'report_not_written_directory_unreadable'
  }
  if (jsonOutput) {
    console.log(JSON.stringify({ ...report, reportFile: artifactError ? null : artifactPath, ...(artifactError ? { reportError: artifactError } : {}) }, null, 2))
  } else {
    console.log(`directory: ${result.directory} (scanned=${result.scannedFiles})`)
    if (result.error) console.log(`directory error: ${result.error}`)
    printRows(result)
    if (artifactError) console.log(`report: ERROR (${artifactError})`)
    else console.log(`report: ${artifactPath}`)
    console.log(result.ok ? 'VERIFIED' : result.usageErrors > 0 ? 'USAGE ERROR' : 'VERIFICATION FAILED')
  }
  process.exit(artifactError ? 2 : result.ok ? 0 : result.usageErrors > 0 ? 2 : 1)
}

const result = verifySlaExportBatchFiles(exportPaths, chainPath || null)
const report = {
  version: 1,
  generatedAt: new Date().toISOString(),
  mode: 'files',
  ok: result.ok,
  total: result.total,
  passed: result.passed,
  failed: result.failed,
  usageErrors: result.usageErrors,
  chainFile: result.chainFile,
  chainFormat: result.chainFormat,
  chain: result.chain,
  chainError: result.chainError,
  results: result.results,
}
let reportFile: string | null = null
let reportError: string | null = null
if (reportPath) {
  try {
    mkdirSync(dirname(reportPath), { recursive: true })
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    reportFile = reportPath
  } catch (error) {
    reportError = error instanceof Error ? error.message : String(error)
  }
}
if (jsonOutput) {
  console.log(JSON.stringify(reportFile ? { ...report, reportFile } : reportError ? { ...report, reportError } : report, null, 2))
} else {
  printRows(result)
  if (reportError) console.log(`report: ERROR (${reportError})`)
  else if (reportFile) console.log(`report: ${reportFile}`)
  console.log(result.ok ? 'VERIFIED' : result.usageErrors > 0 ? 'USAGE ERROR' : 'VERIFICATION FAILED')
}
process.exit(reportError ? 2 : result.ok ? 0 : result.usageErrors > 0 ? 2 : 1)
