#!/usr/bin/env node
/**
 * R534/R535/R536/R537: offline verifier for downloaded SLA metrics exports and
 * an optional audit-chain file. Usage:
 *   npm run verify:sla-export -- <export.json> [...] --chain <chain.json|chain.ndjson> [--json] [--report <report.json>] [--key <pem>]
 *   npm run verify:sla-export -- --dir <directory> [--recursive] [--include-nonstandard] --chain <chain.json|chain.ndjson> [--json] [--report <report.json>] [--key <pem>]
 * Directory mode verifies every slaexp_<16hex>.json file (optionally recursive
 * and/or including non-standard .json exports), writes a signed JSON report
 * artifact next to the exports by default, and never follows symlinks outside
 * the selected directory. A signing key can come from --key or the
 * SLA_EXPORT_REPORT_SIGNING_KEY PEM environment variable; without one a fresh
 * Ed25519 key signs the report and its public half is embedded for checking.
 * Exit codes: 0 all verified, 1 verification failure, 2 usage or read error.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  signSlaVerificationReport,
  verifySlaExportBatchFiles,
  verifySlaExportDirectory,
  type SlaExportBatchResult,
} from '../agent-env-mcp-server/src/lib/sla-export-verifier.js'

const USAGE = 'Usage: npm run verify:sla-export -- <export.json> [...] --chain <chain.json|chain.ndjson> [--json] [--report <report.json>] [--key <pem>] | --dir <directory> [--recursive] [--include-nonstandard] --chain <chain.json|chain.ndjson> [--json] [--report <report.json>] [--key <pem>]'

function usage(): never {
  console.error(USAGE)
  process.exit(2)
}

const args = process.argv.slice(2)
const exportPaths: string[] = []
let chainPath = ''
let directory = ''
let reportPath = ''
let signingKeyPath = ''
let recursive = false
let includeNonstandard = false
let jsonOutput = false
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]!
  if (arg === '--help' || arg === '-h') usage()
  if (arg === '--json') {
    jsonOutput = true
    continue
  }
  if (arg === '--recursive') {
    recursive = true
    continue
  }
  if (arg === '--include-nonstandard') {
    includeNonstandard = true
    continue
  }
  if (arg === '--chain' || arg === '--dir' || arg === '--report' || arg === '--key') {
    const value = args[i + 1]
    if (!value || value.startsWith('--')) usage()
    if (arg === '--chain') chainPath = value
    else if (arg === '--dir') directory = value
    else if (arg === '--report') reportPath = value
    else signingKeyPath = value
    i += 1
    continue
  }
  if (arg.startsWith('--')) usage()
  exportPaths.push(arg)
}
if (directory && exportPaths.length > 0) usage()
if (!directory && exportPaths.length === 0) usage()

function reportSigningKey(): string | undefined {
  if (signingKeyPath) {
    try {
      return readFileSync(signingKeyPath, 'utf8')
    } catch (error) {
      throw new Error(`signing key unreadable: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const fromEnv = process.env.SLA_EXPORT_REPORT_SIGNING_KEY?.trim()
  if (fromEnv) return fromEnv.replace(/\\n/g, '\n')
  return undefined
}

function writeReportArtifact(
  path: string,
  report: Record<string, unknown>,
): { error: string | null; integrity: Record<string, unknown> | null } {
  try {
    const signed = signSlaVerificationReport(report, { privateKeyPem: reportSigningKey() })
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `${JSON.stringify(signed, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    return { error: null, integrity: signed.integrity as unknown as Record<string, unknown> }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error), integrity: null }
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
    if (row.exportFileSha256) console.log(`file sha256: ${row.exportFileSha256}`)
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
  const artifactPath = reportPath || join(directory, 'sla-export-verification-report.json')
  const result = verifySlaExportDirectory(directory, chainPath || null, {
    recursive,
    includeNonstandard,
    excludePaths: [resolve(artifactPath)],
  })
  const report = {
    version: 1,
    generatedAt: new Date().toISOString(),
    mode: 'dir',
    ok: result.ok,
    directory: result.directory,
    reportFile: artifactPath,
    scannedFiles: result.scannedFiles,
    recursive: result.recursive,
    includeNonstandard: result.includeNonstandard,
    skipped: result.skipped,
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
  let artifactError: string | null = null
  let integrity: Record<string, unknown> | null = null
  if (reportPath || result.error !== 'directory_unreadable' && result.error !== 'directory_not_directory') {
    const written = writeReportArtifact(artifactPath, report)
    artifactError = written.error
    integrity = written.integrity
  } else {
    artifactError = 'report_not_written_directory_unreadable'
  }
  const signedReport = integrity ? { ...report, integrity } : report
  if (jsonOutput) {
    console.log(JSON.stringify(artifactError ? { ...report, reportFile: null, reportError: artifactError } : signedReport, null, 2))
  } else {
    console.log(`directory: ${result.directory} (scanned=${result.scannedFiles}, recursive=${result.recursive}, includeNonstandard=${result.includeNonstandard}, skipped=${result.skipped.length})`)
    for (const skippedFile of result.skipped) console.log(`skipped: ${skippedFile.file} (${skippedFile.reason})`)
    if (result.error) console.log(`directory error: ${result.error}`)
    printRows(result)
    if (artifactError) console.log(`report: ERROR (${artifactError})`)
    else console.log(`report: ${artifactPath}`)
    if (integrity) console.log(`report integrity: sha256=${String(integrity.reportHash)} signature=Ed25519 ok`)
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
  ...(reportPath ? { reportFile: reportPath } : {}),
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
let integrity: Record<string, unknown> | null = null
if (reportPath) {
  const written = writeReportArtifact(reportPath, report)
  reportError = written.error
  if (!reportError) {
    reportFile = reportPath
    integrity = written.integrity
  }
}
const signedReport = integrity ? { ...report, integrity } : report
if (jsonOutput) {
  console.log(JSON.stringify(reportError ? { ...report, reportFile: null, reportError } : signedReport, null, 2))
} else {
  printRows(result)
  if (reportError) console.log(`report: ERROR (${reportError})`)
  else if (reportFile) console.log(`report: ${reportFile}`)
  if (integrity) console.log(`report integrity: sha256=${String(integrity.reportHash)} signature=Ed25519 ok`)
  console.log(result.ok ? 'VERIFIED' : result.usageErrors > 0 ? 'USAGE ERROR' : 'VERIFICATION FAILED')
}
process.exit(reportError ? 2 : result.ok ? 0 : result.usageErrors > 0 ? 2 : 1)
