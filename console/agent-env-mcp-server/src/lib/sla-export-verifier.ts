/**
 * R534: offline verification of a signed SLA metrics export against the audit
 * chain file (JSON or NDJSON from the operator chain endpoint).
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto'
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { canonicalJson, sha256Hex } from './canonical.js'
import { verifySlaMetricsChain, verifySlaMetricsExport } from './sla-metrics-export.js'

export interface ParsedSlaChainFile {
  entries: unknown[]
  format: 'json' | 'ndjson'
  trimmedStart?: boolean
  firstIndex?: number | null
}

export function parseSlaChainFile(raw: string): ParsedSlaChainFile {
  const trimmed = raw.trim()
  if (!trimmed) throw new Error('EMPTY_CHAIN_FILE')
  if (trimmed.startsWith('[')) {
    const entries = JSON.parse(trimmed) as unknown
    if (!Array.isArray(entries)) throw new Error('INVALID_CHAIN_FILE')
    return { entries, format: 'json' }
  }
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { entries?: unknown; trimmedStart?: unknown; firstIndex?: unknown }
      if (!Array.isArray(parsed.entries)) throw new Error('INVALID_CHAIN_FILE')
      return {
        entries: parsed.entries,
        format: 'json',
        trimmedStart: parsed.trimmedStart === true,
        firstIndex: typeof parsed.firstIndex === 'number' ? parsed.firstIndex : null,
      }
    } catch (error) {
      if ((error as Error).message === 'INVALID_CHAIN_FILE') throw error
      // fall through to NDJSON parsing
    }
  }
  const lines = trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const entries: unknown[] = []
  let meta: { trimmedStart?: unknown; firstIndex?: unknown } | null = null
  for (const line of lines) {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      throw new Error('INVALID_CHAIN_FILE')
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && (parsed as { kind?: unknown }).kind === 'meta') {
      meta = parsed as { trimmedStart?: unknown; firstIndex?: unknown }
      continue
    }
    entries.push(parsed)
  }
  return {
    entries,
    format: 'ndjson',
    trimmedStart: meta?.trimmedStart === true,
    firstIndex: typeof meta?.firstIndex === 'number' ? meta.firstIndex : null,
  }
}

export function verifySlaExportArtifact(
  fileRaw: unknown,
  chainEntries: readonly unknown[] | null = null,
): {
  ok: boolean
  file: ReturnType<typeof verifySlaMetricsExport>
  chain: ReturnType<typeof verifySlaMetricsChain> | null
  matchedEntry: boolean
  errors: string[]
} {
  const errors: string[] = []
  const file = verifySlaMetricsExport(fileRaw)
  if (!file.ok) errors.push(`export_file:${file.reason}`)
  let chain: ReturnType<typeof verifySlaMetricsChain> | null = null
  let matchedEntry = false
  if (chainEntries !== null) {
    chain = verifySlaMetricsChain(chainEntries)
    if (!chain.ok) errors.push(`chain:${chain.reason}${chain.brokenAt !== null ? `@${chain.brokenAt}` : ''}`)
    if (file.ok) {
      const record = fileRaw as Record<string, unknown>
      const id = typeof record.id === 'string' ? record.id : ''
      const signature = record.signature && typeof record.signature === 'object' && !Array.isArray(record.signature)
        ? record.signature as Record<string, unknown>
        : null
      const entry = chainEntries.find((row) => Boolean(row) && typeof row === 'object' && !Array.isArray(row) && (row as { id?: unknown }).id === id) as Record<string, unknown> | undefined
      if (!entry) {
        errors.push('chain_entry_missing')
      } else {
        const fileChain = record.chain && typeof record.chain === 'object' && !Array.isArray(record.chain)
          ? record.chain as Record<string, unknown>
          : {}
        const checks: Array<[string, unknown, unknown]> = [
          ['index', entry.index, record.index],
          ['prevHash', entry.prevHash, fileChain.prevHash],
          ['entryHash', entry.entryHash, fileChain.entryHash],
          ['contentSha256', entry.contentSha256, record.contentSha256],
          ['format', entry.format, record.format],
          ['createdAt', entry.createdAt, record.createdAt],
        ]
        if (typeof entry.signature === 'string' && signature && typeof signature.signature === 'string') {
          checks.push(['signature', entry.signature, signature.signature])
        }
        if (typeof entry.signedAt === 'string' && signature && typeof signature.signedAt === 'string') {
          checks.push(['signedAt', entry.signedAt, signature.signedAt])
        }
        if (typeof entry.keyId === 'string' && signature && typeof signature.keyId === 'string') {
          checks.push(['keyId', entry.keyId, signature.keyId])
        }
        const mismatches = checks.filter(([, left, right]) => left !== right).map(([name]) => name)
        if (mismatches.length > 0) errors.push(`chain_entry_mismatch:${mismatches.join(',')}`)
        else matchedEntry = true
      }
    }
  }
  return { ok: errors.length === 0, file, chain, matchedEntry, errors }
}

export interface SlaExportBatchRow {
  exportFile: string
  /** R537: SHA-256 of the export file bytes as read from disk. */
  exportFileSha256: string | null
  ok: boolean
  id: string | null
  index: number | null
  format: string | null
  file: ReturnType<typeof verifySlaMetricsExport> | null
  chain: ReturnType<typeof verifySlaMetricsChain> | null
  matchedEntry: boolean
  errors: string[]
  error?: string
}

export interface SlaExportBatchResult {
  ok: boolean
  total: number
  passed: number
  failed: number
  usageErrors: number
  chainFile: string | null
  chainFormat: string | null
  chain: ReturnType<typeof verifySlaMetricsChain> | null
  chainError: string | null
  results: SlaExportBatchRow[]
}

/** R535: verify several exported files against one chain in a single pass. */
export function verifySlaExportBatchFiles(
  exportPaths: readonly string[],
  chainPath: string | null = null,
): SlaExportBatchResult {
  const base = {
    chainFile: chainPath || null,
    chainFormat: null as string | null,
    chain: null as ReturnType<typeof verifySlaMetricsChain> | null,
    chainError: null as string | null,
    results: [] as SlaExportBatchRow[],
  }
  let chainEntries: unknown[] | null = null
  if (chainPath) {
    try {
      const parsed = parseSlaChainFile(readFileSync(chainPath, 'utf8'))
      chainEntries = parsed.entries
      base.chainFormat = parsed.format
      base.chain = verifySlaMetricsChain(parsed.entries)
    } catch (error) {
      base.chainError = error instanceof Error ? error.message : String(error)
      return { ok: false, total: exportPaths.length, passed: 0, failed: 0, usageErrors: exportPaths.length, ...base, results: [] }
    }
  }
  const results: SlaExportBatchRow[] = []
  let passed = 0
  let failed = 0
  let usageErrors = 0
  for (const exportFile of exportPaths) {
    let raw: unknown
    let rawText = ''
    try {
      rawText = readFileSync(exportFile, 'utf8')
      raw = JSON.parse(rawText)
    } catch (error) {
      usageErrors += 1
      results.push({
        exportFile, exportFileSha256: null, ok: false, id: null, index: null, format: null, file: null, chain: base.chain, matchedEntry: false,
        errors: [`read_error:${error instanceof Error ? error.message : String(error)}`], error: 'read_error',
      })
      continue
    }
    const verified = verifySlaExportArtifact(raw, chainEntries)
    const record = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
    const row: SlaExportBatchRow = {
      exportFile,
      exportFileSha256: createHash('sha256').update(rawText, 'utf8').digest('hex'),
      ok: verified.ok,
      id: typeof record.id === 'string' ? record.id : null,
      index: typeof record.index === 'number' ? record.index : null,
      format: typeof record.format === 'string' ? record.format : null,
      file: verified.file,
      chain: verified.chain ?? base.chain,
      matchedEntry: verified.matchedEntry,
      errors: verified.errors,
    }
    if (verified.ok) passed += 1
    else failed += 1
    results.push(row)
  }
  return {
    ok: usageErrors === 0 && failed === 0 && passed > 0,
    total: exportPaths.length,
    passed,
    failed,
    usageErrors,
    ...base,
    results,
  }
}

export interface SlaExportDirectoryOptions {
  /** R537: walk subdirectories (symlinks pointing outside the root are skipped). */
  recursive?: boolean
  /** R537: include JSON files whose names do not match slaexp_<16hex>.json. */
  includeNonstandard?: boolean
  /** R537: absolute paths to ignore (for example the report file being written). */
  excludePaths?: readonly string[]
}

export interface SlaExportSkippedFile {
  file: string
  reason: string
}

export interface SlaExportDirectoryResult extends SlaExportBatchResult {
  mode: 'dir'
  directory: string
  scannedFiles: number
  recursive: boolean
  includeNonstandard: boolean
  skipped: SlaExportSkippedFile[]
  error?: string
}

const STANDARD_EXPORT_FILE = /^slaexp_[a-f0-9]{16}\.json$/
const VERIFICATION_ARTIFACT_FILE = /^sla-export-verification-report(?:\.sig)?\.json$/

/** R537: verify every SLA export in one directory (optionally recursive) against the chain. */
export function verifySlaExportDirectory(
  directory: string,
  chainPath: string | null = null,
  options: SlaExportDirectoryOptions = {},
): SlaExportDirectoryResult {
  const recursive = options.recursive === true
  const includeNonstandard = options.includeNonstandard === true
  const base = {
    mode: 'dir' as const,
    directory,
    scannedFiles: 0,
    recursive,
    includeNonstandard,
    skipped: [] as SlaExportSkippedFile[],
    chainFile: chainPath || null,
    chainFormat: null as string | null,
    chain: null as ReturnType<typeof verifySlaMetricsChain> | null,
    chainError: null as string | null,
    results: [] as SlaExportBatchRow[],
  }
  let rootReal: string
  try {
    rootReal = realpathSync(directory)
    if (!statSync(rootReal).isDirectory()) {
      return { ok: false, total: 0, passed: 0, failed: 0, usageErrors: 1, ...base, error: 'directory_not_directory' }
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { ok: false, total: 0, passed: 0, failed: 0, usageErrors: 1, ...base, error: `directory_unreadable:${reason}` }
  }
  const excluded = new Set((options.excludePaths ?? []).map((path) => resolve(path)))
  const names: string[] = []
  const skipped: SlaExportSkippedFile[] = []
  const insideRoot = (real: string): boolean => real === rootReal || real.startsWith(`${rootReal}${sep}`)
  const consider = (relativeName: string, fullPath: string): void => {
    if (excluded.has(resolve(fullPath))) return
    const baseName = relativeName.slice(relativeName.lastIndexOf('/') + 1)
    if (VERIFICATION_ARTIFACT_FILE.test(baseName)) return
    const standard = STANDARD_EXPORT_FILE.test(baseName)
    if (!standard && !includeNonstandard) return
    if (!baseName.endsWith('.json')) return
    names.push(relativeName)
  }
  const walk = (dir: string, relPrefix: string): void => {
    let entries: Array<{ name: string; isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean }>
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    } catch (error) {
      skipped.push({ file: relPrefix || '.', reason: `directory_unreadable:${error instanceof Error ? error.message : String(error)}` })
      return
    }
    for (const entry of entries) {
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name
      const full = join(dir, entry.name)
      if (entry.isSymbolicLink()) {
        let real: string
        let info: ReturnType<typeof statSync>
        try {
          real = realpathSync(full)
          if (!insideRoot(real)) {
            skipped.push({ file: rel, reason: 'symlink_outside_directory' })
            continue
          }
          info = statSync(real)
        } catch {
          skipped.push({ file: rel, reason: 'symlink_unresolvable' })
          continue
        }
        if (info.isDirectory()) {
          // Do not follow directory symlinks; they can create cycles or duplicate files.
          skipped.push({ file: rel, reason: 'symlink_directory_not_followed' })
          continue
        }
        if (info.isFile()) consider(rel, full)
        continue
      }
      if (entry.isDirectory()) {
        if (recursive) walk(full, rel)
        continue
      }
      if (entry.isFile()) consider(rel, full)
    }
  }
  walk(directory, '')
  if (names.length === 0) {
    return { ok: false, total: 0, passed: 0, failed: 0, usageErrors: 1, ...base, skipped, error: 'directory_empty' }
  }
  const batch = verifySlaExportBatchFiles(names.map((name) => join(directory, name)), chainPath)
  return { ...batch, mode: 'dir', directory, scannedFiles: names.length, recursive, includeNonstandard, skipped }
}

export const SLA_VERIFICATION_REPORT_SIGNING_DOMAIN = 'mcp-aio.sla-verification-report.v1'

export interface SlaVerificationReportSignature {
  algorithm: 'Ed25519'
  keyId: string
  publicKeyFingerprint: string
  publicKeyPem: string
  signature: string
  signedAt: string
}

export interface SlaVerificationReportIntegrity {
  algorithm: 'sha256'
  reportHash: string
  signature: SlaVerificationReportSignature
}

function reportSigningPayload(reportHash: string): string {
  return `${SLA_VERIFICATION_REPORT_SIGNING_DOMAIN}\n${reportHash}`
}

function reportKeyIdentity(publicKeyPem: string): { publicKeyFingerprint: string; keyId: string; fullFingerprint: string } {
  const spkiDer = createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' })
  const fingerprintHex = createHash('sha256').update(spkiDer).digest('hex')
  return {
    publicKeyFingerprint: `ed25519:${fingerprintHex.slice(0, 24)}`,
    keyId: `key_${fingerprintHex.slice(0, 12)}`,
    fullFingerprint: `sha256:${fingerprintHex}`,
  }
}

export function slaVerificationReportKeyIdentity(publicKeyPem: string): { publicKeyFingerprint: string; keyId: string; fullFingerprint: string } {
  return reportKeyIdentity(publicKeyPem)
}

export function slaVerificationFingerprintMatches(expectedFingerprint: string, publicKeyPem: string): boolean {
  let identity: { publicKeyFingerprint: string; keyId: string; fullFingerprint: string }
  try {
    identity = reportKeyIdentity(publicKeyPem)
  } catch {
    return false
  }
  const normalized = expectedFingerprint.trim().toLowerCase().replace(/^ed25519:/, '')
  const fullHex = identity.fullFingerprint.replace(/^sha256:/, '')
  return (
    normalized === identity.publicKeyFingerprint ||
    normalized === identity.fullFingerprint ||
    normalized === fullHex ||
    normalized === identity.keyId ||
    normalized === `sha256:${fullHex}` ||
    normalized === fullHex.slice(0, 24)
  )
}

/** R537: attach a SHA-256 hash of the report and an Ed25519 signature over that hash. */
export function signSlaVerificationReport<T extends Record<string, unknown>>(
  report: T,
  options: { privateKeyPem?: string; signedAt?: string } = {},
): T & { integrity: SlaVerificationReportIntegrity } {
  const { integrity: _ignored, ...baseReport } = report as Record<string, unknown>
  const reportHash = sha256Hex(canonicalJson(baseReport))
  let privateKeyPem = options.privateKeyPem
  if (!privateKeyPem) {
    const pair = generateKeyPairSync('ed25519')
    privateKeyPem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  }
  const privateKey = createPrivateKey(privateKeyPem)
  const publicKeyPem = createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString()
  const identity = reportKeyIdentity(publicKeyPem)
  const signature = cryptoSign(null, Buffer.from(reportSigningPayload(reportHash), 'utf8'), privateKey).toString('base64')
  return {
    ...(baseReport as T),
    integrity: {
      algorithm: 'sha256',
      reportHash,
      signature: {
        algorithm: 'Ed25519',
        publicKeyFingerprint: identity.publicKeyFingerprint,
        keyId: identity.keyId,
        publicKeyPem,
        signature,
        signedAt: options.signedAt ?? new Date().toISOString(),
      },
    },
  }
}

/** R537: verify the report hash and the Ed25519 signature embedded in a verification report. */
export function verifySignedSlaVerificationReport(
  report: unknown,
  options: { expectedPublicKeyPem?: string; expectedKeyFingerprint?: string } = {},
): {
  ok: boolean
  reportHash: string | null
  hashValid: boolean
  signatureValid: boolean
  expectedKeyValid: boolean
  publicKeyFingerprint: string | null
  reason: string
} {
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    return { ok: false, reportHash: null, hashValid: false, signatureValid: false, expectedKeyValid: false, publicKeyFingerprint: null, reason: 'invalid_report' }
  }
  const record = report as Record<string, unknown>
  const integrity = record.integrity && typeof record.integrity === 'object' && !Array.isArray(record.integrity)
    ? record.integrity as Partial<SlaVerificationReportIntegrity>
    : null
  if (!integrity || typeof integrity.reportHash !== 'string' || !/^[a-f0-9]{64}$/.test(integrity.reportHash)) {
    return { ok: false, reportHash: null, hashValid: false, signatureValid: false, expectedKeyValid: false, publicKeyFingerprint: null, reason: 'missing_integrity' }
  }
  const { integrity: _ignored, ...baseReport } = record
  const computed = sha256Hex(canonicalJson(baseReport))
  const hashValid = computed === integrity.reportHash
  let signatureValid = false
  try {
    const sig = integrity.signature
    if (sig && typeof sig.signature === 'string' && typeof sig.publicKeyPem === 'string') {
      signatureValid = cryptoVerify(
        null,
        Buffer.from(reportSigningPayload(integrity.reportHash), 'utf8'),
        createPublicKey(sig.publicKeyPem),
        Buffer.from(sig.signature, 'base64'),
      )
    }
  } catch {
    signatureValid = false
  }
  let publicKeyFingerprint: string | null = null
  let expectedKeyValid = true
  const sig = integrity.signature
  if (sig && typeof sig.publicKeyPem === 'string') {
    try {
      publicKeyFingerprint = reportKeyIdentity(sig.publicKeyPem).publicKeyFingerprint
      if (options.expectedPublicKeyPem) {
        const expected = reportKeyIdentity(options.expectedPublicKeyPem)
        const actual = reportKeyIdentity(sig.publicKeyPem)
        if (expected.publicKeyFingerprint !== actual.publicKeyFingerprint || expected.keyId !== actual.keyId) expectedKeyValid = false
      }
      if (options.expectedKeyFingerprint && !slaVerificationFingerprintMatches(options.expectedKeyFingerprint, sig.publicKeyPem)) {
        expectedKeyValid = false
      }
    } catch {
      expectedKeyValid = false
    }
  }
  const ok = hashValid && signatureValid && expectedKeyValid
  return {
    ok,
    reportHash: integrity.reportHash,
    hashValid,
    signatureValid,
    expectedKeyValid,
    publicKeyFingerprint,
    reason: ok ? 'ok' : !hashValid ? 'report_hash_mismatch' : !signatureValid ? 'signature_invalid' : 'expected_key_mismatch',
  }
}
