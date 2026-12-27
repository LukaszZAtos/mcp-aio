#!/usr/bin/env node
/**
 * R534/R535/R536/R537/R538: offline verifier for downloaded SLA metrics exports
 * and an optional audit-chain file. Usage:
 *   npm run verify:sla-export -- <export.json> [...] --chain <chain.json|chain.ndjson> [--json] [--report <report.json>] [--key <pem>]
 *   npm run verify:sla-export -- --dir <directory> [--dir <directory> ...] [--recursive] [--include-nonstandard] --chain <chain.json|chain.ndjson> [--json] [--report <report.json>] [--key <pem>] [--verify-report <report.json> ...]
 *   npm run verify:sla-export -- --verify-report <report.json> [--verify-report <report.json> ...] [--json]
 * Directory mode verifies every slaexp_<16hex>.json file (optionally recursive
 * and/or including non-standard .json exports), writes a signed JSON report
 * artifact next to the exports by default, and never follows symlinks outside
 * the selected directory. A signing key can come from --key or the
 * SLA_EXPORT_REPORT_SIGNING_KEY PEM environment variable; without one a fresh
 * Ed25519 key signs the report and its public half is embedded for checking.
 * R538: --dir can repeat for a batch; --report with several directories writes
 * a signed aggregate report; --verify-report checks one or more signed
 * directory/batch reports. Exit codes: 0 all verified, 1 verification failure,
 * 2 usage or read error.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  signSlaVerificationReport,
  verifySignedSlaVerificationReport,
  verifySlaExportBatchFiles,
  verifySlaExportDirectory,
  type SlaExportBatchResult,
  type SlaExportDirectoryResult,
} from '../agent-env-mcp-server/src/lib/sla-export-verifier.js'

const USAGE = 'Usage: npm run verify:sla-export -- <export.json> [...] --chain <chain.json|chain.ndjson> [--json] [--report <report.json>] [--key <pem>] | --dir <directory> [--dir <directory> ...] [--recursive] [--include-nonstandard] --chain <chain.json|chain.ndjson> [--json] [--report <report.json>] [--key <pem>] [--verify-report <report.json> ...] | --verify-report <report.json> [--verify-report <report.json> ...] [--json]'

function usage(message?: string): never {
  if (message) console.error(`verify:sla-export: ${message}`)
  console.error(USAGE)
  process.exit(2)
}

const args = process.argv.slice(2)
const exportPaths: string[] = []
const directories: string[] = []
const reportVerifyPaths: string[] = []
let chainPath = ''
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
  if (arg === '--chain' || arg === '--dir' || arg === '--report' || arg === '--key' || arg === '--verify-report') {
    const value = args[i + 1]
    if (!value || value.startsWith('--')) usage(`missing value for ${arg}`)
    if (arg === '--chain') chainPath = value
    else if (arg === '--dir') directories.push(value)
    else if (arg === '--report') reportPath = value
    else if (arg === '--key') signingKeyPath = value
    else reportVerifyPaths.push(value)
    i += 1
    continue
  }
  if (arg.startsWith('--')) usage(`unknown argument: ${arg}`)
  exportPaths.push(arg)
}
if (directories.length > 1 && reportPath && reportPath.endsWith('.json') === false) usage('--report must be a .json path')
if (directories.length > 0 && exportPaths.length > 0) usage('cannot combine --dir with export file paths')
if (reportVerifyPaths.length > 0 && exportPaths.length > 0) usage('cannot combine --verify-report with export file paths')
if (directories.length === 0 && exportPaths.length === 0 && reportVerifyPaths.length === 0) usage()
if (reportVerifyPaths.length > 0 && !jsonOutput && reportPath && directories.length === 0) {
  // --report remains an output path for dir/file modes; report verification uses --verify-report.
}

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

type VerifiedReportRow = {
  reportFile: string
  ok: boolean
  reportHash: string | null
  hashValid: boolean
  signatureValid: boolean
  reason: string
  error: string | null
}

function verifyReports(paths: string[]): { ok: boolean; total: number; passed: number; failed: number; usageErrors: number; results: VerifiedReportRow[] } {
  const results: VerifiedReportRow[] = []
  for (const rawPath of paths) {
    const reportFile = resolve(rawPath)
    try {
      const text = readFileSync(reportFile, 'utf8')
      let parsed: unknown
      try {
        parsed = JSON.parse(text)
      } catch {
        results.push({
          reportFile,
          ok: false,
          reportHash: null,
          hashValid: false,
          signatureValid: false,
          reason: 'invalid_json',
          error: 'invalid JSON report',
        })
        continue
      }
      const verified = verifySignedSlaVerificationReport(parsed)
      results.push({
        reportFile,
        ok: verified.ok,
        reportHash: verified.reportHash,
        hashValid: verified.hashValid,
        signatureValid: verified.signatureValid,
        reason: verified.reason,
        error: null,
      })
    } catch (error) {
      results.push({
        reportFile,
        ok: false,
        reportHash: null,
        hashValid: false,
        signatureValid: false,
        reason: 'read_error',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  const usageErrors = results.filter((row) => row.error !== null).length
  const passed = results.filter((row) => row.ok).length
  const failed = results.length - passed - usageErrors
  return { ok: passed === results.length, total: results.length, passed, failed, usageErrors, results }
}

function printReportRows(summary: { total: number; passed: number; failed: number; usageErrors: number; results: VerifiedReportRow[] }): void {
  for (const row of summary.results) {
    if (row.error) console.log(`verify-report: ${row.reportFile} ERROR (${row.error})`)
    else console.log(`verify-report: ${row.reportFile} ${row.ok ? 'OK' : 'FAIL'} (hash=${row.hashValid ? 'ok' : 'bad'} signature=${row.signatureValid ? 'ok' : 'bad'} reason=${row.reason})`)
  }
  console.log(`REPORT SUMMARY: ${summary.passed}/${summary.total} verified, failed=${summary.failed}, usageErrors=${summary.usageErrors}`)
}

function exitCodeFor(ok: boolean, usageErrors: number, artifactError: string | null): number {
  if (artifactError) return 2
  if (usageErrors > 0) return 2
  return ok ? 0 : 1
}

if (directories.length > 0) {
  const multi = directories.length > 1
  const directoryResults: Array<{
    directory: string
    artifactPath: string
    artifactError: string | null
    integrity: Record<string, unknown> | null
    result: SlaExportDirectoryResult
    report: Record<string, unknown>
  }> = []
  for (const dir of directories) {
    const artifactPath = !multi && reportPath ? reportPath : join(dir, 'sla-export-verification-report.json')
    const result = verifySlaExportDirectory(dir, chainPath || null, {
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
    directoryResults.push({ directory: result.directory, artifactPath, artifactError, integrity, result, report })
  }
  const reportsSummary = reportVerifyPaths.length > 0 ? verifyReports(reportVerifyPaths) : null
  const total = directoryResults.reduce((sum, item) => sum + item.result.total, 0)
  const passed = directoryResults.reduce((sum, item) => sum + item.result.passed, 0)
  const failed = directoryResults.reduce((sum, item) => sum + item.result.failed, 0)
  const dirUsageErrors = directoryResults.reduce((sum, item) => sum + item.result.usageErrors, 0)
  const artifactErrors = directoryResults.flatMap((item) => item.artifactError ? [{ directory: item.directory, reportFile: item.artifactPath, error: item.artifactError }] : [])
  const dirsOk = directoryResults.every((item) => item.result.ok && item.artifactError === null)
  const allOk = dirsOk && (reportsSummary?.ok ?? true)

  if (!multi) {
    const only = directoryResults[0]!
    const report = only.report
    const integrity = only.integrity
    const artifactError = only.artifactError
    const signedReport = integrity ? { ...report, integrity } : report
    if (jsonOutput) {
      const base = artifactError ? { ...report, reportFile: null, reportError: artifactError } : signedReport
      console.log(JSON.stringify(reportsSummary ? { ...base, reportVerification: reportsSummary } : base, null, 2))
    } else {
      console.log(`directory: ${only.result.directory} (scanned=${only.result.scannedFiles}, recursive=${only.result.recursive}, includeNonstandard=${only.result.includeNonstandard}, skipped=${only.result.skipped.length})`)
      for (const skippedFile of only.result.skipped) console.log(`skipped: ${skippedFile.file} (${skippedFile.reason})`)
      if (only.result.error) console.log(`directory error: ${only.result.error}`)
      printRows(only.result)
      if (artifactError) console.log(`report: ERROR (${artifactError})`)
      else console.log(`report: ${only.artifactPath}`)
      if (integrity) console.log(`report integrity: sha256=${String(integrity.reportHash)} signature=Ed25519 ok`)
      if (reportsSummary) printReportRows(reportsSummary)
      console.log(allOk ? 'VERIFIED' : dirUsageErrors + (reportsSummary?.usageErrors ?? 0) > 0 || artifactError ? 'USAGE ERROR' : 'VERIFICATION FAILED')
    }
    process.exit(exitCodeFor(allOk, dirUsageErrors + (reportsSummary?.usageErrors ?? 0), artifactError))
  }

  let aggregatePath: string | null = null
  let aggregateError: string | null = null
  let aggregateIntegrity: Record<string, unknown> | null = null
  let aggregateSigned: Record<string, unknown> | null = null
  if (reportPath) {
    aggregatePath = reportPath
    const aggregateReport: Record<string, unknown> = {
      version: 1,
      generatedAt: new Date().toISOString(),
      mode: 'batch',
      ok: allOk,
      reportFile: aggregatePath,
      directories: directoryResults.map((item) => ({
        directory: item.directory,
        ok: item.result.ok && item.artifactError === null,
        reportFile: item.artifactError ? null : item.artifactPath,
        reportError: item.artifactError,
        scannedFiles: item.result.scannedFiles,
        recursive: item.result.recursive,
        includeNonstandard: item.result.includeNonstandard,
        skipped: item.result.skipped,
        total: item.result.total,
        passed: item.result.passed,
        failed: item.result.failed,
        usageErrors: item.result.usageErrors,
        chainFile: item.result.chainFile,
        chainFormat: item.result.chainFormat,
        chain: item.result.chain,
        chainError: item.result.chainError,
        ...(item.result.error ? { error: item.result.error } : {}),
        results: item.result.results,
      })),
      reportFiles: directoryResults.flatMap((item) => item.artifactError ? [] : [item.artifactPath]),
      total,
      passed,
      failed,
      usageErrors: dirUsageErrors,
      artifactErrors,
      ...(reportsSummary ? { reportVerification: reportsSummary } : {}),
    }
    const written = writeReportArtifact(aggregatePath, aggregateReport)
    aggregateError = written.error
    aggregateIntegrity = written.integrity
    if (!aggregateError) aggregateSigned = aggregateIntegrity ? { ...aggregateReport, integrity: aggregateIntegrity } : aggregateReport
  }
  const effectiveArtifactError = aggregateError ?? (artifactErrors.length > 0 ? `directory_report_errors: ${artifactErrors.length}` : null)
  const exitCode = exitCodeFor(allOk && aggregateError === null && artifactErrors.length === 0, dirUsageErrors + (reportsSummary?.usageErrors ?? 0), effectiveArtifactError)
  if (jsonOutput) {
    const aggregateReport = aggregateSigned ? (aggregateError ? { ...aggregateSigned, reportFile: null, reportError: aggregateError } : aggregateSigned) : reportPath ? {
      version: 1,
      generatedAt: new Date().toISOString(),
      mode: 'batch',
      ok: allOk,
      reportFile: aggregateError ? null : aggregatePath,
      ...(aggregateError ? { reportError: aggregateError } : {}),
      total,
      passed,
      failed,
      usageErrors: dirUsageErrors,
      artifactErrors,
      directories: directoryResults.map((item) => ({
        directory: item.directory,
        ok: item.result.ok && item.artifactError === null,
        reportFile: item.artifactError ? null : item.artifactPath,
        reportError: item.artifactError,
        scannedFiles: item.result.scannedFiles,
        total: item.result.total,
        passed: item.result.passed,
        failed: item.result.failed,
        usageErrors: item.result.usageErrors,
        ...(item.result.error ? { error: item.result.error } : {}),
        results: item.result.results,
      })),
      reportFiles: directoryResults.flatMap((item) => item.artifactError ? [] : [item.artifactPath]),
      ...(aggregateIntegrity ? { integrity: aggregateIntegrity } : {}),
      ...(reportsSummary ? { reportVerification: reportsSummary } : {}),
    } : {
      version: 1,
      generatedAt: new Date().toISOString(),
      mode: 'batch',
      ok: allOk,
      total,
      passed,
      failed,
      usageErrors: dirUsageErrors,
      artifactErrors,
      directories: directoryResults.map((item) => ({
        directory: item.directory,
        ok: item.result.ok && item.artifactError === null,
        reportFile: item.artifactError ? null : item.artifactPath,
        reportError: item.artifactError,
        scannedFiles: item.result.scannedFiles,
        total: item.result.total,
        passed: item.result.passed,
        failed: item.result.failed,
        usageErrors: item.result.usageErrors,
        ...(item.result.error ? { error: item.result.error } : {}),
        results: item.result.results,
      })),
      ...(reportsSummary ? { reportVerification: reportsSummary } : {}),
    }
    console.log(JSON.stringify(aggregateReport, null, 2))
  } else {
    for (let i = 0; i < directoryResults.length; i += 1) {
      const item = directoryResults[i]!
      const number = i + 1
      console.log(`[${number}/${directoryResults.length}] directory: ${item.result.directory} (scanned=${item.result.scannedFiles}, recursive=${item.result.recursive}, includeNonstandard=${item.result.includeNonstandard}, skipped=${item.result.skipped.length})`)
      for (const skippedFile of item.result.skipped) console.log(`skipped: ${skippedFile.file} (${skippedFile.reason})`)
      if (item.result.error) console.log(`directory error: ${item.result.error}`)
      printRows(item.result)
      if (item.artifactError) console.log(`report: ERROR (${item.artifactError})`)
      else console.log(`report: ${item.artifactPath}`)
      if (item.integrity) console.log(`report integrity: sha256=${String(item.integrity.reportHash)} signature=Ed25519 ok`)
    }
    if (reportPath) {
      if (aggregateError) console.log(`batch report: ERROR (${aggregateError})`)
      else console.log(`batch report: ${aggregatePath}`)
      if (aggregateIntegrity) console.log(`batch report integrity: sha256=${String(aggregateIntegrity.reportHash)} signature=Ed25519 ok`)
    }
    if (reportsSummary) printReportRows(reportsSummary)
    for (const error of artifactErrors) console.log(`error: ${error.directory} report ${error.reportFile}: ${error.error}`)
    console.log(`BATCH SUMMARY: ${passed}/${total} verified, failed=${failed}, dirs=${directoryResults.length}, usageErrors=${dirUsageErrors + (reportsSummary?.usageErrors ?? 0)}`)
    console.log(exitCode === 0 ? 'VERIFIED' : exitCode === 2 ? 'USAGE ERROR' : 'VERIFICATION FAILED')
  }
  process.exit(exitCode)
}

if (reportVerifyPaths.length > 0) {
  const summary = verifyReports(reportVerifyPaths)
  const usageErrors = summary.usageErrors
  const exitCode = exitCodeFor(summary.ok, usageErrors, null)
  if (jsonOutput) {
    console.log(JSON.stringify({
      version: 1,
      generatedAt: new Date().toISOString(),
      mode: 'verify-report',
      ok: summary.ok,
      total: summary.total,
      passed: summary.passed,
      failed: summary.failed,
      usageErrors: summary.usageErrors,
      results: summary.results,
    }, null, 2))
  } else {
    printReportRows(summary)
    console.log(summary.ok ? 'VERIFIED' : usageErrors > 0 ? 'USAGE ERROR' : 'VERIFICATION FAILED')
  }
  process.exit(exitCode)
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
