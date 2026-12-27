#!/usr/bin/env tsx
/**
 * R540: build, verify offline and import a portable task archive package.
 *
 * Usage:
 *   tsx scripts/task-archive-package.mts --dir <archiveDir> --out <package.json> [--json]
 *   tsx scripts/task-archive-package.mts --verify <package.json> [--expect-key-fingerprint <fp>] [--expect-public-key <pem>] [--expect-manifest-hash <hex>] [--json]
 *   tsx scripts/task-archive-package.mts --import <package.json> --out <archiveDir> [--json]
 */
import { readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

import {
  buildTaskArchivePackage,
  importTaskArchivePackage,
  parseTaskArchivePackage,
  serializeTaskArchivePackage,
  verifyTaskArchivePackage,
  type TaskArchivePackageVerifyOptions,
} from '../agent-env-mcp-server/src/lib/task-archive-package.js'
import { TaskArchiveIntegrityError } from '../agent-env-mcp-server/src/lib/task-archive.js'

const argv = process.argv.slice(2)
const valueFlags = new Set([
  '--dir', '--archive-dir', '--out', '--package', '--verify', '--check', '--import', '--extract',
  '--expect-public-key', '--expected-public-key', '--public-key', '--expect-key-fingerprint',
  '--expected-key-fingerprint', '--fingerprint', '--expect-manifest-hash', '--expected-manifest-hash',
])
let jsonOutput = false
const values: Record<string, string> = {}
const positionals: string[] = []
for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i]
  if (arg === '--json') { jsonOutput = true; continue }
  if (arg === '--help' || arg === '-h') { values.help = '1'; continue }
  if (arg === '--export' || arg === '--build') continue
  if (arg.startsWith('--') && arg.includes('=')) {
    const [name, ...rest] = arg.split('=')
    values[name] = rest.join('=')
    continue
  }
  if (valueFlags.has(arg)) {
    const next = argv[i + 1]
    if (arg === '--verify' || arg === '--check' || arg === '--import' || arg === '--extract') {
      if (next && !next.startsWith('--')) { values[arg] = next; i += 1 } else { values[arg] = '' }
    } else {
      if (!next || next.startsWith('--')) usage(`${arg} requires a value`)
      values[arg] = next
      i += 1
    }
    continue
  }
  if (arg.startsWith('--')) usage(`unknown option: ${arg}`)
  positionals.push(arg)
}
function usage(message?: string): never {
  if (message) console.error(`task-archive-package: ${message}`)
  console.error('usage: task-archive-package --dir <archiveDir> --out <package.json> | --verify <package.json> | --import <package.json> --out <archiveDir>')
  console.error('options: --expect-public-key <pem> --expect-key-fingerprint <fp> --expect-manifest-hash <hex> --json')
  process.exit(2)
}
if (values.help) {
  console.log('usage: task-archive-package --dir <archiveDir> --out <package.json> [--json]')
  console.log('       task-archive-package --verify <package.json> [--expect-key-fingerprint <fp>] [--expect-public-key <pem>] [--expect-manifest-hash <hex>] [--json]')
  console.log('       task-archive-package --import <package.json> --out <archiveDir> [--json]')
  process.exit(0)
}
const dir = values['--dir'] ?? values['--archive-dir'] ?? (positionals[0] && !values['--verify'] && !values['--check'] && !values['--import'] && !values['--extract'] ? positionals[0] : undefined)
const out = values['--out']
const verifyArg = values['--verify'] ?? values['--check']
const importArg = values['--import'] ?? values['--extract']
const packageArg = verifyArg ?? importArg ?? values['--package'] ?? values['--dir'] ?? values['--archive-dir'] ?? (values['--verify'] !== undefined || values['--check'] !== undefined || values['--import'] !== undefined || values['--extract'] !== undefined ? positionals[0] : undefined)
const verifyOptions: TaskArchivePackageVerifyOptions = {
  ...(values['--expect-public-key'] ? { expectedPublicKeyPem: values['--expect-public-key'] } : {}),
  ...(values['--expected-public-key'] ? { expectedPublicKeyPem: values['--expected-public-key'] } : {}),
  ...(values['--public-key'] ? { expectedPublicKeyPem: values['--public-key'] } : {}),
  ...(values['--expect-key-fingerprint'] ? { expectedKeyFingerprint: values['--expect-key-fingerprint'] } : {}),
  ...(values['--expected-key-fingerprint'] ? { expectedKeyFingerprint: values['--expected-key-fingerprint'] } : {}),
  ...(values['--fingerprint'] ? { expectedKeyFingerprint: values['--fingerprint'] } : {}),
  ...(values['--expect-manifest-hash'] ? { expectedManifestHash: values['--expect-manifest-hash'] } : {}),
  ...(values['--expected-manifest-hash'] ? { expectedManifestHash: values['--expected-manifest-hash'] } : {}),
}
function printVerification(result: Awaited<ReturnType<typeof verifyTaskArchivePackage>> & { package?: string; mode: string }): void {
  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2))
    return
  }
  console.log(`package: ${result.package ?? ''} mode=${result.mode} manifest=${result.manifestHash ?? 'none'} signed=${result.signed} key=${result.keyId ?? 'none'} keyStatus=${result.keyStatus ?? 'none'}`)
  console.log(`packageSignature: present=${result.packageSignature?.present ?? false} valid=${result.packageSignatureValid} key=${result.packageSignature?.keyId ?? 'none'}${result.packageSignature?.reason ? ` reason=${result.packageSignature.reason}` : ''}`)
  console.log(`keyChain: valid=${result.keyChain?.valid ?? false} keys=${result.keyChain?.keyCount ?? 0} active=${result.keyChain?.activeKeyId ?? 'none'} issues=${(result.keyChain?.issues ?? []).join('; ') || 'none'}`)
  if (result.keyNotice) console.log(`warning: ${result.keyNotice}`)
  for (const warning of result.warnings) if (warning !== result.keyNotice) console.log(`warning: ${warning}`)
  console.log(`segments: listed=${result.segments.listed} packaged=${result.segments.packaged} present=${result.segments.present} missing=${result.segments.missing.length} corrupted=${result.segments.corrupted.length} unlisted=${result.segments.unlisted.length} bytes=${result.segments.bytes}`)
  for (const issue of result.issues) console.log(`  - ${issue.code}: ${issue.reason}: ${issue.file}${issue.detail ? ` (${issue.detail})` : ''}`)
  if (result.errorCodes.length > 0) console.log(`codes: ${result.errorCodes.join(', ')}`)
  console.log(result.ok ? 'OK' : 'FAILED')
}

try {
  if (importArg !== undefined || values['--extract'] !== undefined) {
    if (!packageArg) usage('--import requires a package path')
    if (!out) usage('--import requires --out <archiveDir>')
    const raw = await readFile(resolve(packageArg))
    const result = await importTaskArchivePackage(raw, out, verifyOptions)
    const output = {
      ok: true,
      mode: 'import',
      package: resolve(packageArg),
      dir: result.dir,
      files: result.files,
      manifestHash: result.manifestHash,
      verification: result.verification,
    }
    if (jsonOutput) console.log(JSON.stringify(output, null, 2))
    else {
      console.log(`import: package=${output.package} dir=${output.dir} files=${result.files.length} manifest=${result.manifestHash ?? 'none'}`)
      if (result.verification.keyNotice) console.log(`warning: ${result.verification.keyNotice}`)
      console.log('OK')
    }
  } else if (verifyArg !== undefined || values['--check'] !== undefined) {
    if (!packageArg) usage('--verify requires a package path')
    const raw = await readFile(resolve(packageArg))
    const result = await verifyTaskArchivePackage(raw, verifyOptions)
    printVerification({ ...result, package: resolve(packageArg), mode: 'verify' })
    if (!result.ok) process.exit(1)
  } else {
    if (!dir) usage('--dir <archiveDir> is required')
    if (!out) usage('--out <package.json> is required')
    try {
      await stat(resolve(dir))
    } catch {
      usage(`archive directory does not exist: ${dir}`)
    }
    const pkg = await buildTaskArchivePackage(dir)
    const serialized = serializeTaskArchivePackage(pkg)
    const outPath = resolve(out)
    const { mkdir } = await import('node:fs/promises')
    await mkdir(dirname(outPath), { recursive: true })
    const { gzipSync } = await import('node:zlib')
    await writeFile(outPath, outPath.endsWith('.gz') ? gzipSync(serialized) : serialized, { mode: 0o600 })
    const verification = await verifyTaskArchivePackage(parseTaskArchivePackage(await readFile(outPath))!)
    const output = {
      ok: verification.ok,
      mode: 'build',
      package: outPath,
      dir: resolve(dir),
      manifestHash: pkg.manifestHash,
      segments: pkg.segments.length,
      bytes: (await stat(outPath)).size,
      verification,
    }
    if (jsonOutput) console.log(JSON.stringify(output, null, 2))
    else {
      console.log(`package: ${outPath} segments=${pkg.segments.length} bytes=${output.bytes} manifest=${pkg.manifestHash}`)
      console.log('OK')
    }
    if (!verification.ok) process.exit(1)
  }
} catch (error) {
  if (error instanceof TaskArchiveIntegrityError) {
    if (jsonOutput) {
      console.log(JSON.stringify({ ok: false, mode: 'error', code: error.code, codes: error.codes, issues: error.issues }, null, 2))
    } else {
      console.error(`task-archive-package: ${error.code}: ${error.message}`)
      if (error.codes.length > 0) console.error(`codes: ${error.codes.join(', ')}`)
      for (const issue of error.issues) console.error(`  - ${issue.code}: ${issue.reason}: ${issue.file}${issue.detail ? ` (${issue.detail})` : ''}`)
    }
    process.exit(1)
  }
  const code = (error as NodeJS.ErrnoException).code
  console.error(`task-archive-package: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(code === 'ENOENT' || code === 'EACCES' || code === 'EISDIR' ? 2 : 1)
}
