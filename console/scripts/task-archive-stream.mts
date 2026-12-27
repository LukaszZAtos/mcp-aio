#!/usr/bin/env tsx
/**
 * R542: streaming task archive export/import/verify.
 *   task-archive-stream --dir <archiveDir> --out <stream> [--json]
 *   task-archive-stream --verify <stream> [--trust-store <file>] [--expect-key-fingerprint <fp>] [--json]
 *   task-archive-stream --import <stream> --out <archiveDir> [--trust-store <file>] [--overwrite] [--json]
 */
import { resolve } from 'node:path'

import {
  exportTaskArchiveStream,
  importTaskArchiveStream,
  verifyTaskArchiveStream,
  type TaskArchiveStreamVerifyResult,
} from '../agent-env-mcp-server/src/lib/task-archive-stream.js'
import { TaskArchiveIntegrityError } from '../agent-env-mcp-server/src/lib/task-archive.js'

const args = process.argv.slice(2)
let dir = ''
let out = ''
let verifyPath = ''
let importPath = ''
let trustStore = ''
let expectedKeyFingerprint = ''
let jsonOutput = false
let overwrite = false
function usage(): void {
  console.log('usage: task-archive-stream --dir <archiveDir> --out <stream> [--json]')
  console.log('       task-archive-stream --verify <stream> [--trust-store <file>] [--expect-key-fingerprint <fp>] [--json]')
  console.log('       task-archive-stream --import <stream> --out <archiveDir> [--trust-store <file>] [--expect-key-fingerprint <fp>] [--overwrite] [--json]')
}
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]!
  const next = (): string => {
    const value = args[i + 1]
    if (!value || value.startsWith('--')) { console.error(`task-archive-stream: missing value for ${arg}`); process.exit(2) }
    i += 1
    return value
  }
  if (arg === '--help' || arg === '-h') { usage(); process.exit(0) }
  if (arg === '--json') { jsonOutput = true; continue }
  if (arg === '--overwrite') { overwrite = true; continue }
  if (arg === '--dir' || arg === '--archive-dir') { dir = next(); continue }
  if (arg === '--out' || arg === '--output') { out = next(); continue }
  if (arg === '--verify') { verifyPath = next(); continue }
  if (arg === '--import') { importPath = next(); continue }
  if (arg === '--trust-store') { trustStore = next(); continue }
  if (arg === '--expect-key-fingerprint') { expectedKeyFingerprint = next(); continue }
  console.error(`task-archive-stream: unknown argument: ${arg}`)
  process.exit(2)
}
function printVerification(result: TaskArchiveStreamVerifyResult & { stream?: string; mode?: string }): void {
  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2))
  } else {
    console.log(`stream: ${result.stream ?? ''} mode=${result.mode ?? 'verify'} archive=${result.archiveName ?? 'none'} manifest=${result.manifestHash ?? 'none'}`)
    console.log(`streamHash: ${result.streamHash ?? 'none'} expected=${result.expectedStreamHash ?? 'none'} bytes=${result.streamBytes} files=${result.files} bytes=${result.bytes}`)
    console.log(`packageSignature: valid=${result.packageSignatureValid} key=${result.packageSignature.keyId ?? 'none'}${result.packageSignature.reason ? ` reason=${result.packageSignature.reason}` : ''}`)
    console.log(`keyChain: valid=${result.keyChain.valid} keys=${result.keyChain.keyCount} active=${result.keyChain.activeKeyId ?? 'none'} issues=${result.keyChain.issues.join('; ') || 'none'}`)
    console.log(`trustStore: present=${result.trustStore.present} valid=${result.trustStore.valid} matched=${result.trustStore.matched} count=${result.trustStore.trustedCount}${result.trustStore.reason ? ` reason=${result.trustStore.reason}` : ''}`)
    if (result.imported) console.log(`imported: dir=${result.imported.targetDir} files=${result.imported.files} bytes=${result.imported.bytes}`)
    for (const issue of result.issues) console.log(`  - ${issue.code}: ${issue.reason}: ${issue.file}${issue.detail ? ` (${issue.detail})` : ''}`)
    if (result.errorCodes.length > 0) console.log(`codes: ${result.errorCodes.join(', ')}`)
    console.log(result.ok ? 'OK' : 'FAILED')
  }
}
try {
  if (verifyPath || importPath) {
    const mode = importPath ? 'import' : 'verify'
    const path = importPath || verifyPath
    const options = {
      ...(trustStore ? { trustStore: resolve(trustStore) } : {}),
      ...(expectedKeyFingerprint ? { expectedKeyFingerprint } : {}),
      ...(overwrite ? { overwrite: true } : {}),
    }
    const result = importPath && out
      ? await importTaskArchiveStream(path, resolve(out), options)
      : await verifyTaskArchiveStream(path, options)
    printVerification({ ...result, stream: resolve(path), mode })
    process.exit(result.ok ? 0 : 1)
  }
  if (!dir || !out) { usage(); process.exit(2) }
  const result = await exportTaskArchiveStream(resolve(dir), resolve(out))
  if (jsonOutput) console.log(JSON.stringify(result, null, 2))
  else {
    console.log(`exported: ${result.outPath} archive=${result.archiveName} files=${result.files} bytes=${result.bytes} streamBytes=${result.streamBytes}`)
    console.log(`manifest=${result.manifestHash} streamHash=${result.streamHash} key=${result.keyId ?? 'none'}`)
    console.log('OK')
  }
} catch (error) {
  if (error instanceof TaskArchiveIntegrityError) {
    if (jsonOutput) console.log(JSON.stringify({ ok: false, code: error.code, codes: error.codes, issues: error.issues }, null, 2))
    else {
      console.error(`task-archive-stream: ${error.code}: ${error.message}`)
      if (error.codes.length > 0) console.error(`codes: ${error.codes.join(', ')}`)
      for (const issue of error.issues) console.error(`  - ${issue.code}: ${issue.reason}: ${issue.file}${issue.detail ? ` (${issue.detail})` : ''}`)
    }
    process.exit(1)
  }
  const code = (error as NodeJS.ErrnoException).code
  console.error(`task-archive-stream: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(code === 'ENOENT' || code === 'EACCES' || code === 'EISDIR' ? 2 : 1)
}
