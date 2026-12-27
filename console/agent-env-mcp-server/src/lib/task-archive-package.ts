/**
 * R540: portable task archive package (manifest + Ed25519 signature + segments
 * + anchor/key history) with offline verification and import.
 */
import { createHash, createPrivateKey, createPublicKey, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

import { gunzipSync } from 'node:zlib'

import { canonicalJson, sha256Hex } from './canonical.js'
import { ensureDir } from './fsx.js'
import {
  readTaskArchiveAnchorFile,
  readTaskArchiveKeyRing,
  ensureTaskArchiveSigningKey,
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
export const TASK_ARCHIVE_PACKAGE_SIGNING_DOMAIN = 'mcp-aio.task-archive-package.v1'

export interface TaskArchivePackageSignature {
  algorithm: 'Ed25519'
  keyId: string
  publicKeyFingerprint: string
  publicKeyPem: string
  signature: string
  signedAt: string
}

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
  /** R541: second-level Ed25519 signature over the package envelope. */
  packageSignature?: TaskArchivePackageSignature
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
  packageSigned: boolean
  packageSignatureValid: boolean
  packageSignature: {
    present: boolean
    valid: boolean
    keyId: string | null
    publicKeyFingerprint: string | null
    signedAt: string | null
    contentHash: string | null
    reason: string | null
  }
  keyChain: {
    valid: boolean
    activeKeyId: string | null
    keyCount: number
    keys: Array<{ keyId: string; publicKeyFingerprint: string; validFrom: string; validUntil: string | null; status: 'active' | 'retired' | 'expired' }>
    issues: string[]
  }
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

export function taskArchivePackageContentHash(pkg: Pick<TaskArchivePackage, 'version' | 'kind' | 'createdAt' | 'archiveName' | 'manifest' | 'manifestHash' | 'anchor' | 'keys' | 'segments'> & { packageSignature?: unknown }): string {
  const { packageSignature: _packageSignature, ...base } = pkg
  return sha256Hex(canonicalJson(base))
}

export function taskArchivePackageSigningPayload(contentHash: string, keyId: string, signedAt: string): string {
  return `${TASK_ARCHIVE_PACKAGE_SIGNING_DOMAIN}\n${contentHash}\n${keyId}\n${signedAt}`
}

export interface TaskArchiveKeyChainValidation {
  valid: boolean
  activeKeyId: string | null
  keys: Array<{ keyId: string; publicKeyFingerprint: string; validFrom: string; validUntil: string | null; status: 'active' | 'retired' | 'expired' }>
  issues: Array<{ code: string; detail: string; message: string }>
}

/** R541: verify the offline key rotation chain and validity periods in a package. */
export function validateTaskArchiveKeyChain(
  rawKeys: unknown,
  context: { manifestSignerKeyId?: string | null; manifestSignedAt?: string | null; packageSignerKeyId?: string | null; packageSignedAt?: string | null; nowMs?: number } = {},
): TaskArchiveKeyChainValidation {
  const issues: Array<{ code: string; detail: string; message: string }> = []
  const add = (code: string, detail: string, message: string): void => { issues.push({ code, detail, message }) }
  const records: TaskArchiveKeyRecord[] = []
  const seen = new Set<string>()
  if (Array.isArray(rawKeys)) {
    for (const item of rawKeys) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'invalid_key_record', 'Key chain entry is not an object.')
        continue
      }
      const record = item as Partial<TaskArchiveKeyRecord>
      if (record.algorithm !== 'Ed25519' || typeof record.keyId !== 'string' || typeof record.publicKeyFingerprint !== 'string' ||
        typeof record.publicKeyPem !== 'string' || typeof record.validFrom !== 'string' ||
        !Number.isFinite(Date.parse(record.validFrom)) || (record.validUntil !== null && (typeof record.validUntil !== 'string' || !Number.isFinite(Date.parse(record.validUntil))))) {
        add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'invalid_key_record', `Key chain entry ${String(record.keyId ?? '?')} has an invalid shape or validity period.`)
        continue
      }
      try {
        const identity = taskArchivePublicKeyIdentity(record.publicKeyPem)
        if (identity.keyId !== record.keyId || identity.publicKeyFingerprint !== record.publicKeyFingerprint) {
          add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'identity_mismatch', `Key chain entry ${record.keyId} identity does not match its public key.`)
          continue
        }
      } catch {
        add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'invalid_public_key', `Key chain entry ${record.keyId} public key is invalid.`)
        continue
      }
      if (record.validUntil !== null && Date.parse(record.validUntil) < Date.parse(record.validFrom)) {
        add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'validity_inverted', `Key ${record.keyId} ends before it starts.`)
      }
      if (seen.has(record.keyId)) {
        add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'duplicate_key', `Key ${record.keyId} appears more than once in the chain.`)
        continue
      }
      seen.add(record.keyId)
      records.push({
        algorithm: 'Ed25519',
        keyId: record.keyId,
        publicKeyFingerprint: record.publicKeyFingerprint,
        publicKeyPem: record.publicKeyPem,
        validFrom: record.validFrom,
        validUntil: record.validUntil as string | null,
        ...(typeof record.retiredAt === 'string' ? { retiredAt: record.retiredAt } : {}),
      })
    }
  }
  const sorted = [...records].sort((a, b) => Date.parse(a.validFrom) - Date.parse(b.validFrom) || (a.validUntil === null ? 1 : 0) - (b.validUntil === null ? 1 : 0) || a.keyId.localeCompare(b.keyId))
  const activeKeys = sorted.filter((key) => key.validUntil === null)
  if (sorted.length === 0) {
    add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'empty_key_history', 'Package has no key history to verify offline.')
  } else if (activeKeys.length === 0) {
    add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'no_active_key', 'Key history has no active key with an open validity period.')
  } else if (activeKeys.length > 1) {
    add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'multiple_active_keys', 'Key history has more than one active key.')
  }
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const previous = sorted[i]!
    const next = sorted[i + 1]!
    if (previous.validUntil === null) {
      add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'active_key_not_last', `Active key ${previous.keyId} is followed by ${next.keyId}.`)
      continue
    }
    const previousEnd = Date.parse(previous.validUntil)
    const nextStart = Date.parse(next.validFrom)
    if (previousEnd > nextStart) {
      add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'overlap', `Key ${previous.keyId} validity overlaps key ${next.keyId}.`)
    } else if (previousEnd < nextStart) {
      add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'gap', `Key history has a gap between ${previous.keyId} and ${next.keyId}.`)
    }
  }
  if (context.manifestSignerKeyId) {
    const record = sorted.find((key) => key.keyId === context.manifestSignerKeyId)
    if (!record) {
      add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'manifest_signer_missing', `Manifest signer key ${context.manifestSignerKeyId} is not present in the key chain.`)
    } else if (record.validUntil !== null && context.manifestSignedAt && Number.isFinite(Date.parse(context.manifestSignedAt)) &&
      Date.parse(context.manifestSignedAt) > Date.parse(record.validUntil)) {
      add('TASK_ARCHIVE_MANIFEST_KEY_EXPIRED', 'signed_after_key_validity', `Manifest was signed after key ${record.keyId} stopped being valid.`)
    }
  }
  if (context.packageSignerKeyId) {
    const record = sorted.find((key) => key.keyId === context.packageSignerKeyId)
    if (!record) {
      add('TASK_ARCHIVE_KEY_CHAIN_INVALID', 'package_signer_missing', `Package signer key ${context.packageSignerKeyId} is not present in the key chain.`)
    } else if (record.validUntil !== null && context.packageSignedAt && Number.isFinite(Date.parse(context.packageSignedAt)) &&
      Date.parse(context.packageSignedAt) > Date.parse(record.validUntil)) {
      add('TASK_ARCHIVE_PACKAGE_KEY_EXPIRED', 'package_signed_after_key_validity', `Package was signed after key ${record.keyId} stopped being valid.`)
    }
  }
  const nowMs = typeof context.nowMs === 'number' && Number.isFinite(context.nowMs) ? context.nowMs : null
  const keys = sorted.map((key) => ({
    keyId: key.keyId,
    publicKeyFingerprint: key.publicKeyFingerprint,
    validFrom: key.validFrom,
    validUntil: key.validUntil,
    status: key.validUntil === null ? 'active' as const : nowMs !== null && Date.parse(key.validUntil) < nowMs ? 'expired' as const : 'retired' as const,
  }))
  return {
    valid: issues.length === 0,
    activeKeyId: activeKeys.length === 1 ? activeKeys[0]!.keyId : null,
    keys,
    issues,
  }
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
  const createdAt = options.createdAt ?? new Date().toISOString()
  const base: TaskArchivePackage = {
    version: 1,
    kind: TASK_ARCHIVE_PACKAGE_KIND,
    createdAt,
    archiveName: basename(resolvedDir),
    manifest,
    manifestHash,
    anchor: anchorRead.anchor,
    keys: ring.keys,
    segments,
  }
  const signingKey = await ensureTaskArchiveSigningKey(paths.keyFile)
  const contentHash = taskArchivePackageContentHash(base)
  const payload = taskArchivePackageSigningPayload(contentHash, signingKey.keyId, createdAt)
  const signature = cryptoSign(null, Buffer.from(payload, 'utf8'), createPrivateKey(signingKey.privateKeyPem)).toString('base64')
  return {
    ...base,
    packageSignature: {
      algorithm: 'Ed25519',
      keyId: signingKey.keyId,
      publicKeyFingerprint: signingKey.publicKeyFingerprint,
      publicKeyPem: signingKey.publicKeyPem,
      signature,
      signedAt: createdAt,
    },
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
    packageSigned: false,
    packageSignatureValid: false,
    packageSignature: { present: false, valid: false, keyId: null, publicKeyFingerprint: null, signedAt: null, contentHash: null, reason: null },
    keyChain: { valid: false, activeKeyId: null, keyCount: 0, keys: [], issues: [] },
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
    // R541: second-level package signature and offline key rotation chain checks.
    let packageSigned = false
    let packageSignatureValid = false
    let packageSignatureInfo: TaskArchivePackageVerifyResult['packageSignature'] = {
      present: false, valid: false, keyId: null, publicKeyFingerprint: null, signedAt: null, contentHash: null, reason: null,
    }
    const manifestSignature = verified.manifest?.signature ?? null
    let packageSignerKeyId: string | null = null
    let packageSignedAt: string | null = null
    const pkgSignature = pkg.packageSignature
    if (!pkgSignature || typeof pkgSignature !== 'object' || Array.isArray(pkgSignature)) {
      addIssue({
        file: 'archive-package.json',
        reason: 'package_signature_missing',
        code: 'TASK_ARCHIVE_PACKAGE_SIGNATURE_MISSING',
        detail: 'package_signature_missing',
        message: 'Archive package has no second-level Ed25519 signature.',
      })
    } else {
      packageSigned = true
      packageSignerKeyId = typeof pkgSignature.keyId === 'string' ? pkgSignature.keyId : null
      packageSignedAt = typeof pkgSignature.signedAt === 'string' ? pkgSignature.signedAt : null
      try {
        const contentHash = taskArchivePackageContentHash(pkg)
        packageSignatureInfo = {
          present: true, valid: false,
          keyId: packageSignerKeyId,
          publicKeyFingerprint: typeof pkgSignature.publicKeyFingerprint === 'string' ? pkgSignature.publicKeyFingerprint : null,
          signedAt: packageSignedAt,
          contentHash,
          reason: null,
        }
        if (pkgSignature.algorithm !== 'Ed25519' || !packageSignerKeyId || !packageSignedAt ||
          typeof pkgSignature.signature !== 'string' || typeof pkgSignature.publicKeyPem !== 'string') {
          packageSignatureInfo.reason = 'invalid_package_signature_shape'
        } else {
          const identity = taskArchivePublicKeyIdentity(pkgSignature.publicKeyPem)
          if (identity.keyId !== pkgSignature.keyId || identity.publicKeyFingerprint !== pkgSignature.publicKeyFingerprint) {
            packageSignatureInfo.reason = 'package_signature_identity_mismatch'
          } else if (!cryptoVerify(
            null,
            Buffer.from(taskArchivePackageSigningPayload(contentHash, pkgSignature.keyId, pkgSignature.signedAt), 'utf8'),
            createPublicKey(pkgSignature.publicKeyPem),
            Buffer.from(pkgSignature.signature, 'base64'),
          )) {
            packageSignatureInfo.reason = 'package_signature_mismatch'
          } else if (manifestSignature && manifestSignature.keyId !== pkgSignature.keyId) {
            packageSignatureInfo.reason = 'package_signature_signer_key_mismatch'
          } else {
            packageSignatureValid = true
          }
        }
      } catch {
        packageSignatureInfo.reason = 'package_signature_invalid'
      }
      if (!packageSignatureValid) {
        addIssue({
          file: 'archive-package.json',
          reason: 'package_signature_invalid',
          code: 'TASK_ARCHIVE_PACKAGE_SIGNATURE_INVALID',
          detail: packageSignatureInfo.reason ?? 'package_signature_invalid',
          message: 'Archive package second-level Ed25519 signature is invalid; the package was changed or replaced.',
        })
      }
    }
    const chainKeys = Array.isArray(pkg.keys) ? pkg.keys : []
    const keyChain = validateTaskArchiveKeyChain(chainKeys, {
      manifestSignerKeyId: manifestSignature?.keyId ?? null,
      manifestSignedAt: manifestSignature?.signedAt ?? null,
      packageSignerKeyId,
      packageSignedAt,
      ...(options.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
    })
    for (const chainIssue of keyChain.issues) {
      const reason = chainIssue.code === 'TASK_ARCHIVE_PACKAGE_KEY_EXPIRED' ? 'package_key_expired'
        : chainIssue.code === 'TASK_ARCHIVE_MANIFEST_KEY_EXPIRED' ? 'manifest_key_expired' : 'key_chain_invalid'
      if (issues.some((existing) => existing.code === chainIssue.code && existing.detail === chainIssue.detail)) continue
      addIssue({
        file: 'archive-package.json',
        reason,
        code: chainIssue.code,
        detail: chainIssue.detail,
        message: chainIssue.message,
      })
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
      packageSigned,
      packageSignatureValid,
      packageSignature: packageSignatureInfo,
      keyChain: {
        valid: keyChain.valid,
        activeKeyId: keyChain.activeKeyId,
        keyCount: keyChain.keys.length,
        keys: keyChain.keys,
        issues: keyChain.issues.map((issue) => `${issue.code}:${issue.detail}`),
      },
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
