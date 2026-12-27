/**
 * R540: portable task archive package (manifest + Ed25519 signature + segments
 * + anchor/key history) with offline verification and import.
 */
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

import { gunzipSync } from 'node:zlib'

import { ensureDir } from './fsx.js'
import {
  readTaskArchiveAnchorFile,
  readTaskArchiveKeyRing,
  taskArchiveManifestHash,
  taskArchivePublicKeyIdentity,
  taskArchiveTrustPaths,
  TaskArchiveIntegrityError,
  verifyTaskArchive,
  type TaskArchiveIntegrityIssue,
  type TaskArchiveKeyRecord,
  type TaskArchiveManifest,
  type TaskArchiveManifestAnchor,
  type TaskArchiveTrustOptions,
} from './task-archive.js'

export const TASK_ARCHIVE_PACKAGE_VERSION = 1
export const TASK_ARCHIVE_PACKAGE_KIND = 'mcp-aio.task-archive-package'

export interface TaskArchivePackageSegment {
  file: string
  encoding: 'base64'
  sha256: string
  bytes: number
  data: string
}

export interface TaskArchivePackage {
  version: 1
  kind: typeof TASK_ARCHIVE_PACKAGE_KIND
  createdAt: string
  archiveName: string
  manifest: TaskArchiveManifest
  manifestHash: string
  anchor: TaskArchiveManifestAnchor | null
  keys: TaskArchiveKeyRecord[]
  segments: TaskArchivePackageSegment[]
}

export interface TaskArchivePackageVerifyOptions {
  expectedPublicKeyPem?: string
  expectedPublicKeyPems?: string[]
  expectedKeyId?: string
  expectedKeyFingerprint?: string
  expectedManifestHash?: string
  nowMs?: number
  allowExpiredKey?: boolean
}

export interface TaskArchivePackageVerifyResult {
  ok: boolean
  version: number | null
  kind: string | null
  createdAt: string | null
  archiveName: string | null
  manifestHash: string | null
  signed: boolean
  keyId: string | null
  keyStatus: 'active' | 'retired' | 'unknown' | null
  keyNotice: string | null
  warnings: string[]
  trustedKeyIds: string[]
  anchorPresent: boolean
  segments: {
    listed: number
    packaged: number
    present: number
    missing: string[]
    unlisted: string[]
    corrupted: string[]
    bytes: number
  }
  issues: TaskArchiveIntegrityIssue[]
  errorCodes: string[]
}

function sha256HexOf(data: Buffer): string {
  return createHashHex(data)
}

function createHashHex(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function fingerprintCandidates(value: string): { fingerprints: string[]; keyIds: string[] } {
  const trimmed = value.trim()
  const fingerprints = [trimmed]
  const keyIds = [trimmed]
  const lower = trimmed.toLowerCase()
  if (lower.startsWith('ed25519:')) fingerprints.push(lower.slice('ed25519:'.length))
  if (lower.startsWith('sha256:')) fingerprints.push(lower.slice('sha256:'.length))
  if (/^[a-f0-9]{64}$/.test(lower)) fingerprints.push(`ed25519:${lower.slice(0, 24)}`)
  if (/^[a-f0-9]{24}$/.test(lower)) fingerprints.push(`ed25519:${lower}`)
  if (/^key_[a-f0-9]{12}$/.test(lower)) keyIds.push(lower)
  if (/^[a-f0-9]{12}$/.test(lower)) keyIds.push(`key_${lower}`)
  return { fingerprints: fingerprints.map((item) => item.toLowerCase()), keyIds: keyIds.map((item) => item.toLowerCase()) }
}

export function taskArchivePackageFingerprintMatches(signature: { keyId: string; publicKeyFingerprint: string; publicKeyPem?: string }, expected: string): boolean {
  const candidates = fingerprintCandidates(expected)
  const fingerprints = new Set(candidates.fingerprints)
  const keyIds = new Set(candidates.keyIds)
  if (fingerprints.has(signature.publicKeyFingerprint.toLowerCase())) return true
  if (keyIds.has(signature.keyId.toLowerCase())) return true
  if (signature.publicKeyPem) {
    try {
      const identity = taskArchivePublicKeyIdentity(signature.publicKeyPem)
      if (fingerprints.has(identity.publicKeyFingerprint.toLowerCase()) || keyIds.has(identity.keyId.toLowerCase())) return true
    } catch { /* invalid key in signature */ }
  }
  return false
}

function decodePackageBuffer(raw: Buffer): unknown {
  let text = raw.toString('utf8')
  if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
    // Lazy import keeps plain JSON packages dependency-free.
    text = gunzipText(raw)
  }
  return JSON.parse(text)
}

function gunzipText(raw: Buffer): string {
  return gunzipSync(raw).toString('utf8')
}

function isPackageShaped(value: unknown): value is TaskArchivePackage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const pkg = value as Partial<TaskArchivePackage>
  return pkg.version === TASK_ARCHIVE_PACKAGE_VERSION && pkg.kind === TASK_ARCHIVE_PACKAGE_KIND && !!pkg.manifest && typeof pkg.manifest === 'object' && Array.isArray(pkg.segments)
}

export async function buildTaskArchivePackage(
  archiveDir: string,
  options: TaskArchiveTrustOptions & { createdAt?: string } = {},
): Promise<TaskArchivePackage> {
  const resolvedDir = resolve(archiveDir)
  const integrity = await verifyTaskArchive(resolvedDir, options)
  if (!integrity.ok || !integrity.manifest) throw new TaskArchiveIntegrityError(integrity.issues)
  if (!integrity.manifest.signature) throw new TaskArchiveIntegrityError([{
    file: 'archive-manifest.json',
    reason: 'manifest_unsigned',
    code: 'TASK_ARCHIVE_MANIFEST_UNSIGNED',
    detail: 'package_requires_signature',
    message: 'Archive package requires a signed manifest.',
  }])
  const manifest = integrity.manifest
  const manifestHash = taskArchiveManifestHash(manifest)
  const segments: TaskArchivePackageSegment[] = []
  for (const segment of manifest.segments) {
    const bytes = await readFile(join(resolvedDir, segment.file))
    segments.push({
      file: segment.file,
      encoding: 'base64',
      sha256: sha256HexOf(bytes),
      bytes: bytes.length,
      data: bytes.toString('base64'),
    })
  }
  const paths = taskArchiveTrustPaths(resolvedDir, options)
  const anchorRead = await readTaskArchiveAnchorFile(paths.anchorFile)
  const ring = await readTaskArchiveKeyRing(resolvedDir, options)
  return {
    version: 1,
    kind: TASK_ARCHIVE_PACKAGE_KIND,
    createdAt: options.createdAt ?? new Date().toISOString(),
    archiveName: basename(resolvedDir),
    manifest,
    manifestHash,
    anchor: anchorRead.anchor,
    keys: ring.keys,
    segments,
  }
}

export function serializeTaskArchivePackage(pkg: TaskArchivePackage): Buffer {
  return Buffer.from(`${JSON.stringify(pkg, null, 2)}\n`, 'utf8')
}

export function parseTaskArchivePackage(raw: Buffer | string): TaskArchivePackage | null {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : decodePackageBuffer(raw)
    return isPackageShaped(parsed) ? parsed : null
  } catch {
    return null
  }
}

export async function verifyTaskArchivePackage(
  input: TaskArchivePackage | Buffer | string,
  options: TaskArchivePackageVerifyOptions = {},
): Promise<TaskArchivePackageVerifyResult> {
  const issues: TaskArchiveIntegrityIssue[] = []
  const addIssue = (issue: TaskArchiveIntegrityIssue): void => { issues.push(issue) }
  const pkg = typeof input === 'string' || Buffer.isBuffer(input) ? parseTaskArchivePackage(input) : isPackageShaped(input) ? input : null
  const empty: TaskArchivePackageVerifyResult = {
    ok: false,
    version: null,
    kind: null,
    createdAt: null,
    archiveName: null,
    manifestHash: null,
    signed: false,
    keyId: null,
    keyStatus: null,
    keyNotice: null,
    warnings: [],
    trustedKeyIds: [],
    anchorPresent: false,
    segments: { listed: 0, packaged: 0, present: 0, missing: [], unlisted: [], corrupted: [], bytes: 0 },
    issues,
    errorCodes: [],
  }
  if (!pkg) {
    addIssue({
      file: 'archive-package.json',
      reason: 'manifest_invalid',
      code: 'TASK_ARCHIVE_MANIFEST_INVALID',
      detail: 'invalid_package_shape',
      message: 'Archive package is not a valid task archive package.',
    })
    return { ...empty, errorCodes: [...new Set(issues.map((issue) => issue.code))] }
  }
  const tempRoot = await mkdtemp(join(tmpdir(), 'mcp-aio-archive-package-'))
  try {
    const archiveDir = join(tempRoot, 'archive')
    await ensureDir(archiveDir)
    const paths = taskArchiveTrustPaths(archiveDir)
    let computedHash: string | null = null
    try {
      computedHash = taskArchiveManifestHash(pkg.manifest)
    } catch {
      addIssue({
        file: 'archive-package.json',
        reason: 'manifest_invalid',
        code: 'TASK_ARCHIVE_MANIFEST_INVALID',
        detail: 'manifest_unhashable',
        message: 'Package manifest cannot be hashed.',
      })
    }
    if (typeof pkg.manifestHash !== 'string' || computedHash !== pkg.manifestHash) {
      addIssue({
        file: 'archive-package.json',
        reason: 'manifest_invalid',
        code: 'TASK_ARCHIVE_MANIFEST_INVALID',
        detail: 'package_manifest_hash_mismatch',
        message: 'Package manifest hash does not match the manifest content.',
      })
    }
    const manifestFiles = Array.isArray(pkg.manifest.segments) ? pkg.manifest.segments.map((segment) => segment.file) : []
    const packagedFiles = new Set<string>()
    const missing: string[] = []
    const unlisted: string[] = []
    const corrupted: string[] = []
    let packagedBytes = 0
    const pkgSegments = Array.isArray(pkg.segments) ? pkg.segments : []
    for (const segment of pkgSegments) {
      if (!segment || typeof segment.file !== 'string' || typeof segment.data !== 'string') {
        corrupted.push(String(segment?.file ?? '?'))
        addIssue({
          file: String(segment?.file ?? 'archive-package.json'),
          reason: 'corrupted_segment',
          code: 'TASK_ARCHIVE_SEGMENT_CORRUPTED',
          detail: 'invalid_package_segment',
          message: 'Package segment entry is malformed.',
        })
        continue
      }
      packagedFiles.add(segment.file)
      if (!manifestFiles.includes(segment.file)) unlisted.push(segment.file)
      let bytes: Buffer
      try {
        bytes = Buffer.from(segment.data, 'base64')
      } catch {
        corrupted.push(segment.file)
        continue
      }
      packagedBytes += bytes.length
      const actualSha = sha256HexOf(bytes)
      if (typeof segment.sha256 === 'string' && segment.sha256 !== actualSha) {
        corrupted.push(segment.file)
        addIssue({
          file: segment.file,
          reason: 'corrupted_segment',
          code: 'TASK_ARCHIVE_SEGMENT_CORRUPTED',
          detail: 'package_segment_sha256_mismatch',
          message: `Segment ${segment.file} hash does not match the package entry.`,
        })
      }
      if (pkg.manifest.segments.some((entry) => entry.file === segment.file && entry.sha256 !== actualSha)) {
        corrupted.push(segment.file)
        addIssue({
          file: segment.file,
          reason: 'corrupted_segment',
          code: 'TASK_ARCHIVE_SEGMENT_CORRUPTED',
          detail: 'package_manifest_segment_sha256_mismatch',
          message: `Segment ${segment.file} hash does not match the manifest.`,
        })
      }
      await writeFile(join(archiveDir, segment.file), bytes, { mode: 0o600 })
    }
    for (const file of manifestFiles) {
      if (!packagedFiles.has(file)) {
        missing.push(file)
        addIssue({
          file,
          reason: 'missing_segment',
          code: 'TASK_ARCHIVE_SEGMENT_MISSING',
          detail: 'not_in_package',
          message: `Manifest segment ${file} is missing from the archive package.`,
        })
      }
    }
    for (const file of unlisted) {
      // Keep the explicit unlisted issue once; also write already done above for directory scan.
      if (!issues.some((issue) => issue.code === 'TASK_ARCHIVE_SEGMENT_UNLISTED' && issue.file === file)) {
        addIssue({
          file,
          reason: 'unlisted_segment',
          code: 'TASK_ARCHIVE_SEGMENT_UNLISTED',
          detail: 'not_in_manifest',
          message: `Package segment ${file} is not listed in the manifest.`,
        })
      }
    }
    await writeFile(join(archiveDir, 'archive-manifest.json'), `${JSON.stringify(pkg.manifest, null, 2)}\n`, { mode: 0o600 })
    if (pkg.anchor && typeof pkg.anchor === 'object' && !Array.isArray(pkg.anchor)) {
      await writeFile(paths.anchorFile, `${JSON.stringify(pkg.anchor, null, 2)}\n`, { mode: 0o600 })
    } else {
      addIssue({
        file: 'archive-package.json',
        reason: 'manifest_anchor_invalid',
        code: 'TASK_ARCHIVE_MANIFEST_ANCHOR_MISSING',
        detail: 'package_anchor_missing',
        message: 'Archive package has no manifest anchor; replacement cannot be ruled out.',
      })
    }
    const verifyOptions: TaskArchiveTrustOptions = {
      anchorFile: paths.anchorFile,
      ...(options.allowExpiredKey ? { allowExpiredKey: true } : {}),
      ...(options.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
    }
    // Expected key/fingerprint is compared below so package report has one clear code.
    if (options.expectedPublicKeyPem) verifyOptions.expectedPublicKeyPem = options.expectedPublicKeyPem
    if (options.expectedPublicKeyPems) verifyOptions.expectedPublicKeyPems = options.expectedPublicKeyPems
    if (options.expectedKeyId) verifyOptions.expectedKeyId = options.expectedKeyId
    const verified = await verifyTaskArchive(archiveDir, verifyOptions)
    for (const issue of verified.issues) {
      if (issue.code === 'TASK_ARCHIVE_SEGMENT_MISSING' || issue.code === 'TASK_ARCHIVE_SEGMENT_UNLISTED') {
        if (issues.some((existing) => existing.code === issue.code && existing.file === issue.file)) continue
      }
      if (issue.detail === 'package_segment_sha256_mismatch' || issue.detail === 'package_manifest_segment_sha256_mismatch') continue
      if (issues.some((existing) => existing.code === issue.code && existing.file === issue.file && existing.detail === issue.detail)) continue
      // Avoid duplicate manifest errors already recorded from the package envelope.
      if ((issue.code === 'TASK_ARCHIVE_MANIFEST_INVALID' || issue.code === 'TASK_ARCHIVE_MANIFEST_SIGNATURE_INVALID') && issues.some((existing) => existing.code === issue.code)) continue
      issues.push(issue)
    }
    const signature = verified.manifest?.signature ?? null
    if (signature) {
      if (options.expectedKeyFingerprint && !taskArchivePackageFingerprintMatches(signature, options.expectedKeyFingerprint)) {
        addIssue({
          file: 'archive-package.json',
          reason: 'manifest_key_mismatch',
          code: 'TASK_ARCHIVE_MANIFEST_KEY_MISMATCH',
          detail: 'expected_key_fingerprint_mismatch',
          message: 'Archive package was signed by a key with a different fingerprint than expected.',
        })
      }
      if (options.expectedManifestHash && options.expectedManifestHash.trim().toLowerCase() !== (verified.manifestHash ?? '').toLowerCase()) {
        addIssue({
          file: 'archive-package.json',
          reason: 'manifest_replaced',
          code: 'TASK_ARCHIVE_MANIFEST_REPLACED',
          detail: 'expected_manifest_hash_mismatch',
          message: 'Archive package manifest hash does not match the expected manifest hash.',
        })
      }
    }
    const warnings = [...verified.warnings]
    return {
      ok: issues.length === 0,
      version: pkg.version,
      kind: pkg.kind,
      createdAt: typeof pkg.createdAt === 'string' ? pkg.createdAt : null,
      archiveName: typeof pkg.archiveName === 'string' ? pkg.archiveName : null,
      manifestHash: verified.manifestHash ?? (typeof pkg.manifestHash === 'string' ? pkg.manifestHash : null),
      signed: verified.signed,
      keyId: verified.keyId,
      keyStatus: verified.keyStatus,
      keyNotice: verified.keyNotice,
      warnings,
      trustedKeyIds: verified.trustedKeyIds,
      anchorPresent: !!pkg.anchor,
      segments: {
        listed: manifestFiles.length,
        packaged: pkgSegments.length,
        present: pkgSegments.length - corrupted.length,
        missing,
        unlisted,
        corrupted: [...new Set(corrupted)],
        bytes: packagedBytes,
      },
      issues,
      errorCodes: [...new Set(issues.map((issue) => issue.code))],
    }
  } finally {
    await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined)
  }
}

export async function importTaskArchivePackage(
  input: TaskArchivePackage | Buffer | string,
  targetDir: string,
  options: TaskArchivePackageVerifyOptions = {},
): Promise<{ dir: string; verification: TaskArchivePackageVerifyResult; manifestHash: string | null; files: string[] }> {
  const pkg = typeof input === 'string' || Buffer.isBuffer(input) ? parseTaskArchivePackage(input) : isPackageShaped(input) ? input : null
  const verification = await verifyTaskArchivePackage(input, options)
  if (!verification.ok || !pkg) throw new TaskArchiveIntegrityError(verification.issues)
  const resolvedDir = resolve(targetDir)
  await ensureDir(resolvedDir)
  const files: string[] = []
  for (const segment of pkg.segments) {
    const bytes = Buffer.from(segment.data, 'base64')
    await writeFile(join(resolvedDir, segment.file), bytes, { mode: 0o600 })
    files.push(segment.file)
  }
  await writeFile(join(resolvedDir, 'archive-manifest.json'), `${JSON.stringify(pkg.manifest, null, 2)}\n`, { mode: 0o600 })
  files.push('archive-manifest.json')
  if (pkg.anchor) {
    const paths = taskArchiveTrustPaths(resolvedDir)
    await ensureDir(dirname(paths.anchorFile))
    await writeFile(paths.anchorFile, `${JSON.stringify(pkg.anchor, null, 2)}\n`, { mode: 0o600 })
  }
  return { dir: resolvedDir, verification, manifestHash: verification.manifestHash, files }
}
