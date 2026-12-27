/**
 * R536/R537/R538: dropped observability tasks are archived as gzip JSONL
 * segments before the task store shrinks. An archive-manifest.json records
 * segment counters and SHA-256 hashes; restore verifies the manifest and
 * detects missing or corrupted segments.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto'
import { readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'

import { canonicalJson, sha256Hex } from './canonical.js'
import { ensureDir } from './fsx.js'

export const TASK_ARCHIVE_DIR_NAME = 'observability-tasks-archive'
export const TASK_ARCHIVE_MANIFEST_FILE = 'archive-manifest.json'
export const TASK_ARCHIVE_SIGNING_KEY_FILE = 'task-archive-signing.key'
export const TASK_ARCHIVE_MANIFEST_ANCHOR_FILE = 'task-archive-manifest-anchor.json'
export const TASK_ARCHIVE_MANIFEST_SIGNING_DOMAIN = 'mcp-aio.task-archive-manifest.v1'
export const DEFAULT_TASK_ARCHIVE_MAX_BYTES = 20 * 1024 * 1024
export const DEFAULT_TASK_ARCHIVE_MAX_FILES = 90

export interface TaskArchiveLimits {
  maxBytes: number
  maxFiles: number
}

export interface TaskArchiveFileInfo {
  name: string
  path: string
  date: string
  part: number
  compressed: boolean
  sizeBytes: number
  entries: number
  mtimeMs: number
}

export interface TaskArchiveManifestSegment {
  file: string
  date: string
  part: number
  compression: 'gzip' | 'none'
  entries: number
  bytes: number
  rawBytes: number
  sha256: string
  updatedAt: string
}

export interface TaskArchiveManifestSignature {
  algorithm: 'Ed25519'
  keyId: string
  publicKeyFingerprint: string
  publicKeyPem: string
  signature: string
  signedAt: string
}

export interface TaskArchiveManifest {
  version: 1
  updatedAt: string
  algorithm: 'gzip'
  totals: {
    files: number
    entries: number
    bytes: number
    rawBytes: number
  }
  segments: TaskArchiveManifestSegment[]
  signature?: TaskArchiveManifestSignature
}

export interface TaskArchiveManifestAnchor {
  version: 1
  algorithm: 'Ed25519'
  keyId: string
  publicKeyFingerprint: string
  manifestFile: string
  manifestHash: string
  updatedAt: string
}

export interface TaskArchiveTrustOptions {
  /** Ed25519 private/public key file; default is next to the archive directory (not inside it). */
  signingKeyFile?: string
  /** Anchor file pinning the last signed manifest hash; default is next to the archive directory. */
  anchorFile?: string
  /** Expected public key PEM; a manifest signed by another key is rejected. */
  expectedPublicKeyPem?: string
  /** Expected key id; a manifest signed by another key is rejected. */
  expectedKeyId?: string
  /** Offline copies without the trusted key/anchor may opt into the embedded public key. */
  allowEmbeddedKey?: boolean
}

export interface TaskArchiveIntegrityIssue {
  file: string
  reason: 'missing_segment' | 'corrupted_segment' | 'unlisted_segment' | 'manifest_invalid' | 'manifest_unsigned' | 'manifest_signature_invalid' | 'manifest_key_mismatch' | 'manifest_key_missing' | 'manifest_replaced' | 'manifest_anchor_invalid'
  code: string
  detail: string
  message: string
}

export class TaskArchiveIntegrityError extends Error {
  readonly code = 'TASK_ARCHIVE_INTEGRITY_ERROR'
  readonly issues: TaskArchiveIntegrityIssue[]
  readonly codes: string[]
  constructor(issues: TaskArchiveIntegrityIssue[]) {
    super(`Task archive integrity check failed: ${issues.map((issue) => `${issue.file} (${issue.reason}: ${issue.detail})`).join('; ')}`)
    this.name = 'TaskArchiveIntegrityError'
    this.issues = issues
    this.codes = [...new Set(issues.map((issue) => issue.code))]
  }
}

export interface TaskArchiveRemovedFile {
  file: string
  bytes: number
  entries: number
  reason: 'max_bytes' | 'max_files' | 'max_bytes+max_files'
}

export interface TaskArchiveRotationEvent {
  at: string
  archiveDir: string
  reason: 'segment' | 'max_bytes' | 'max_files' | 'max_bytes+max_files'
  limits: TaskArchiveLimits
  filesBefore: number
  filesAfter: number
  bytesBefore: number
  bytesAfter: number
  createdFile: string | null
  removedFiles: TaskArchiveRemovedFile[]
}

export interface TaskArchiveAppendResult {
  filesWritten: string[]
  newestFile: string
  events: TaskArchiveRotationEvent[]
  manifest: TaskArchiveManifest | null
  manifestFile: string
}

const ARCHIVE_FILE_PATTERN = /^(\d{4}-\d{2}-\d{2})(?:\.part(\d+))?\.jsonl(\.gz)?$/

export function normalizeTaskArchiveLimits(options: Partial<TaskArchiveLimits> = {}): TaskArchiveLimits {
  const maxBytes = typeof options.maxBytes === 'number' && Number.isFinite(options.maxBytes)
    ? Math.max(1, Math.trunc(options.maxBytes))
    : DEFAULT_TASK_ARCHIVE_MAX_BYTES
  const maxFiles = typeof options.maxFiles === 'number' && Number.isFinite(options.maxFiles)
    ? Math.max(1, Math.trunc(options.maxFiles))
    : DEFAULT_TASK_ARCHIVE_MAX_FILES
  return { maxBytes, maxFiles }
}

export function parseTaskArchiveFileName(name: string): { date: string; part: number; compressed: boolean } | null {
  const match = ARCHIVE_FILE_PATTERN.exec(name)
  if (!match) return null
  const part = match[2] ? Number.parseInt(match[2], 10) : 1
  if (!Number.isSafeInteger(part) || part < 1) return null
  return { date: match[1]!, part, compressed: match[3] === '.gz' }
}

function compareArchiveFiles(a: { name: string; date: string; part: number }, b: { name: string; date: string; part: number }): number {
  if (a.date !== b.date) return a.date.localeCompare(b.date)
  if (a.part !== b.part) return a.part - b.part
  return a.name.localeCompare(b.name)
}

function archiveFileBase(date: string, part: number): string {
  return part <= 1 ? `${date}.jsonl` : `${date}.part${part}.jsonl`
}

function segmentName(date: string, part: number, compressed = true): string {
  const base = archiveFileBase(date, part)
  return compressed ? `${base}.gz` : base
}

function decodeArchiveBytes(name: string, bytes: Buffer): string {
  if (name.endsWith('.gz')) return gunzipSync(bytes).toString('utf8')
  return bytes.toString('utf8')
}

function countLines(raw: string): number {
  return raw.split('\n').filter((line) => line.trim().length > 0).length
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** List archive segments oldest first. Unreadable or malformed names are ignored. */
export async function listTaskArchiveFiles(archiveDir: string): Promise<TaskArchiveFileInfo[]> {
  let names: string[] = []
  try {
    names = await readdir(archiveDir)
  } catch {
    return []
  }
  const files: TaskArchiveFileInfo[] = []
  for (const name of names) {
    const parsed = parseTaskArchiveFileName(name)
    if (!parsed) continue
    const path = join(archiveDir, name)
    try {
      const info = await stat(path)
      if (!info.isFile()) continue
      let entries = 0
      try {
        const bytes = await readFile(path)
        entries = countLines(decodeArchiveBytes(name, bytes))
      } catch {
        // The size still counts toward rotation; an unreadable/corrupted file is dropped first.
      }
      files.push({
        name,
        path,
        date: parsed.date,
        part: parsed.part,
        compressed: parsed.compressed,
        sizeBytes: info.size,
        entries,
        mtimeMs: info.mtimeMs,
      })
    } catch {
      // vanished between readdir and stat
    }
  }
  return files.sort(compareArchiveFiles)
}

function maxPartForDate(files: readonly TaskArchiveFileInfo[], date: string): { part: number; sizeBytes: number; file?: TaskArchiveFileInfo } {
  const today = files.filter((file) => file.date === date)
  if (today.length === 0) return { part: 1, sizeBytes: 0 }
  const newest = today.reduce((best, file) => (compareArchiveFiles(file, best) > 0 ? file : best), today[0]!)
  return { part: newest.part, sizeBytes: newest.sizeBytes, file: newest }
}

function normalizeManifest(raw: unknown): TaskArchiveManifest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  if (record.version !== 1 || !Array.isArray(record.segments)) return null
  const segments: TaskArchiveManifestSegment[] = []
  for (const item of record.segments) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    const segment = item as Record<string, unknown>
    if (
      typeof segment.file !== 'string' ||
      typeof segment.date !== 'string' ||
      typeof segment.part !== 'number' ||
      (segment.compression !== 'gzip' && segment.compression !== 'none') ||
      typeof segment.entries !== 'number' ||
      typeof segment.bytes !== 'number' ||
      typeof segment.rawBytes !== 'number' ||
      typeof segment.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(segment.sha256)
    ) return null
    segments.push({
      file: segment.file,
      date: segment.date,
      part: segment.part,
      compression: segment.compression,
      entries: segment.entries,
      bytes: segment.bytes,
      rawBytes: segment.rawBytes,
      sha256: segment.sha256,
      updatedAt: typeof segment.updatedAt === 'string' ? segment.updatedAt : new Date(0).toISOString(),
    })
  }
  const totalsRaw = record.totals && typeof record.totals === 'object' && !Array.isArray(record.totals)
    ? record.totals as Record<string, unknown>
    : {}
  let signature: TaskArchiveManifestSignature | undefined
  if (record.signature !== undefined) {
    const rawSignature = record.signature
    if (!rawSignature || typeof rawSignature !== 'object' || Array.isArray(rawSignature)) return null
    const sig = rawSignature as Record<string, unknown>
    if (
      sig.algorithm !== 'Ed25519' ||
      typeof sig.keyId !== 'string' || sig.keyId.length < 1 ||
      typeof sig.publicKeyFingerprint !== 'string' || sig.publicKeyFingerprint.length < 1 ||
      typeof sig.publicKeyPem !== 'string' || !sig.publicKeyPem.includes('BEGIN PUBLIC KEY') ||
      typeof sig.signature !== 'string' || sig.signature.length < 1 ||
      typeof sig.signedAt !== 'string'
    ) return null
    signature = {
      algorithm: 'Ed25519',
      keyId: sig.keyId,
      publicKeyFingerprint: sig.publicKeyFingerprint,
      publicKeyPem: sig.publicKeyPem,
      signature: sig.signature,
      signedAt: sig.signedAt,
    }
  }
  return {
    version: 1,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : new Date(0).toISOString(),
    algorithm: 'gzip',
    totals: {
      files: typeof totalsRaw.files === 'number' ? totalsRaw.files : segments.length,
      entries: typeof totalsRaw.entries === 'number' ? totalsRaw.entries : segments.reduce((sum, segment) => sum + segment.entries, 0),
      bytes: typeof totalsRaw.bytes === 'number' ? totalsRaw.bytes : segments.reduce((sum, segment) => sum + segment.bytes, 0),
      rawBytes: typeof totalsRaw.rawBytes === 'number' ? totalsRaw.rawBytes : segments.reduce((sum, segment) => sum + segment.rawBytes, 0),
    },
    segments,
    ...(signature ? { signature } : {}),
  }
}

export interface TaskArchiveSigningKey {
  version: 1
  algorithm: 'Ed25519'
  keyId: string
  publicKeyFingerprint: string
  publicKeyPem: string
  privateKeyPem: string
  createdAt: string
}

export function taskArchiveTrustPaths(archiveDir: string, options: TaskArchiveTrustOptions = {}): { keyFile: string; anchorFile: string } {
  const resolvedArchiveDir = resolve(archiveDir)
  const parent = dirname(resolvedArchiveDir)
  const archiveBase = basename(resolvedArchiveDir)
  const anchorName = archiveBase === TASK_ARCHIVE_DIR_NAME ? TASK_ARCHIVE_MANIFEST_ANCHOR_FILE : `${archiveBase}.manifest-anchor.json`
  return {
    keyFile: options.signingKeyFile ? resolve(options.signingKeyFile) : join(parent, TASK_ARCHIVE_SIGNING_KEY_FILE),
    anchorFile: options.anchorFile ? resolve(options.anchorFile) : join(parent, anchorName),
  }
}

export function taskArchivePublicKeyIdentity(publicKeyPem: string): { keyId: string; publicKeyFingerprint: string } {
  const spkiDer = createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' })
  const fingerprintHex = createHash('sha256').update(spkiDer).digest('hex')
  return { publicKeyFingerprint: `ed25519:${fingerprintHex.slice(0, 24)}`, keyId: `key_${fingerprintHex.slice(0, 12)}` }
}

function manifestSigningPayload(manifestHash: string): string {
  return `${TASK_ARCHIVE_MANIFEST_SIGNING_DOMAIN}\n${manifestHash}`
}

export function taskArchiveManifestHash(manifest: TaskArchiveManifest): string {
  const { signature: _signature, ...base } = manifest
  return sha256Hex(canonicalJson(base))
}

export async function ensureTaskArchiveSigningKey(keyFile: string): Promise<TaskArchiveSigningKey> {
  try {
    const parsed = JSON.parse(await readFile(keyFile, 'utf8')) as Partial<TaskArchiveSigningKey>
    if (
      parsed.version === 1 && parsed.algorithm === 'Ed25519' &&
      typeof parsed.privateKeyPem === 'string' && typeof parsed.publicKeyPem === 'string'
    ) {
      const identity = taskArchivePublicKeyIdentity(parsed.publicKeyPem)
      if (parsed.keyId !== identity.keyId || parsed.publicKeyFingerprint !== identity.publicKeyFingerprint) {
        throw new Error('TASK_ARCHIVE_SIGNING_KEY_INVALID: key identity does not match public key')
      }
      return parsed as TaskArchiveSigningKey
    }
    throw new Error('TASK_ARCHIVE_SIGNING_KEY_INVALID: invalid key shape')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      if (error instanceof Error && error.message.startsWith('TASK_ARCHIVE_SIGNING_KEY_INVALID')) throw error
      throw new Error(`TASK_ARCHIVE_SIGNING_KEY_INVALID: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const pair = generateKeyPairSync('ed25519')
  const publicKeyPem = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const privateKeyPem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const identity = taskArchivePublicKeyIdentity(publicKeyPem)
  const key: TaskArchiveSigningKey = {
    version: 1,
    algorithm: 'Ed25519',
    keyId: identity.keyId,
    publicKeyFingerprint: identity.publicKeyFingerprint,
    publicKeyPem,
    privateKeyPem,
    createdAt: new Date().toISOString(),
  }
  await ensureDir(dirname(keyFile))
  const tempPath = `${keyFile}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tempPath, `${JSON.stringify(key, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await rename(tempPath, keyFile)
  return key
}

async function readTaskArchiveAnchor(anchorFile: string): Promise<{ anchor: TaskArchiveManifestAnchor | null; present: boolean; invalid: boolean }> {
  let raw: string
  try {
    raw = await readFile(anchorFile, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { anchor: null, present: false, invalid: false }
    return { anchor: null, present: true, invalid: true }
  }
  try {
    const parsed = JSON.parse(raw) as Partial<TaskArchiveManifestAnchor>
    if (
      parsed.version !== 1 || parsed.algorithm !== 'Ed25519' ||
      typeof parsed.keyId !== 'string' || typeof parsed.publicKeyFingerprint !== 'string' ||
      typeof parsed.manifestHash !== 'string' || !/^[a-f0-9]{64}$/.test(parsed.manifestHash)
    ) return { anchor: null, present: true, invalid: true }
    return {
      anchor: {
        version: 1,
        algorithm: 'Ed25519',
        keyId: parsed.keyId,
        publicKeyFingerprint: parsed.publicKeyFingerprint,
        manifestFile: typeof parsed.manifestFile === 'string' ? parsed.manifestFile : TASK_ARCHIVE_MANIFEST_FILE,
        manifestHash: parsed.manifestHash,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
      },
      present: true,
      invalid: false,
    }
  } catch {
    return { anchor: null, present: true, invalid: true }
  }
}

async function writeTextAtomic(path: string, content: string): Promise<void> {
  await ensureDir(dirname(path))
  const tempPath = `${path}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tempPath, content, { encoding: 'utf8', mode: 0o600 })
  await rename(tempPath, path)
}

export async function readTaskArchiveManifest(
  archiveDir: string,
): Promise<{ manifest: TaskArchiveManifest | null; present: boolean; issue: TaskArchiveIntegrityIssue | null }> {
  let raw: string
  try {
    raw = await readFile(join(archiveDir, TASK_ARCHIVE_MANIFEST_FILE), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { manifest: null, present: false, issue: null }
    const detail = error instanceof Error ? error.message : String(error)
    return {
      manifest: null,
      present: true,
      issue: {
        file: TASK_ARCHIVE_MANIFEST_FILE,
        reason: 'manifest_invalid',
        code: 'TASK_ARCHIVE_MANIFEST_INVALID',
        detail: 'unreadable',
        message: `Manifest is unreadable: ${detail}`,
      },
    }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {
      manifest: null,
      present: true,
      issue: {
        file: TASK_ARCHIVE_MANIFEST_FILE,
        reason: 'manifest_invalid',
        code: 'TASK_ARCHIVE_MANIFEST_INVALID',
        detail: 'invalid_json',
        message: 'Manifest is not valid JSON.',
      },
    }
  }
  const manifest = normalizeManifest(parsed)
  if (!manifest) {
    return {
      manifest: null,
      present: true,
      issue: {
        file: TASK_ARCHIVE_MANIFEST_FILE,
        reason: 'manifest_invalid',
        code: 'TASK_ARCHIVE_MANIFEST_INVALID',
        detail: 'invalid_shape',
        message: 'Manifest has an invalid shape.',
      },
    }
  }
  return { manifest, present: true, issue: null }
}

async function readTaskArchiveSigningKeyFile(keyFile: string): Promise<{ key: TaskArchiveSigningKey | null; present: boolean; invalid: boolean }> {
  let raw: string
  try {
    raw = await readFile(keyFile, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { key: null, present: false, invalid: false }
    return { key: null, present: true, invalid: true }
  }
  try {
    const parsed = JSON.parse(raw) as Partial<TaskArchiveSigningKey>
    if (
      parsed.version !== 1 || parsed.algorithm !== 'Ed25519' ||
      typeof parsed.privateKeyPem !== 'string' || typeof parsed.publicKeyPem !== 'string'
    ) return { key: null, present: true, invalid: true }
    const identity = taskArchivePublicKeyIdentity(parsed.publicKeyPem)
    if (parsed.keyId !== identity.keyId || parsed.publicKeyFingerprint !== identity.publicKeyFingerprint) {
      return { key: null, present: true, invalid: true }
    }
    return { key: parsed as TaskArchiveSigningKey, present: true, invalid: false }
  } catch {
    return { key: null, present: true, invalid: true }
  }
}

/** Build the current manifest from archive files, sign it with Ed25519 and persist it with its anchor. */
export async function writeTaskArchiveManifest(
  archiveDir: string,
  archiveDirLabel: string,
  nowIso: string = new Date().toISOString(),
  options: TaskArchiveTrustOptions = {},
): Promise<TaskArchiveManifest> {
  await ensureDir(archiveDir)
  const files = await listTaskArchiveFiles(archiveDir)
  const segments: TaskArchiveManifestSegment[] = []
  for (const file of files) {
    let bytes: Buffer
    let rawBytes = 0
    let entries = 0
    let sha = ''
    try {
      bytes = await readFile(file.path)
      sha = sha256(bytes)
      const raw = decodeArchiveBytes(file.name, bytes)
      rawBytes = Buffer.byteLength(raw, 'utf8')
      entries = countLines(raw)
    } catch {
      bytes = await readFile(file.path).catch(() => Buffer.alloc(0))
      sha = sha256(bytes)
    }
    segments.push({
      file: file.name,
      date: file.date,
      part: file.part,
      compression: file.compressed ? 'gzip' : 'none',
      entries,
      bytes: bytes.length,
      rawBytes,
      sha256: sha,
      updatedAt: nowIso,
    })
  }
  const baseManifest: TaskArchiveManifest = {
    version: 1,
    updatedAt: nowIso,
    algorithm: 'gzip',
    totals: {
      files: segments.length,
      entries: segments.reduce((sum, segment) => sum + segment.entries, 0),
      bytes: segments.reduce((sum, segment) => sum + segment.bytes, 0),
      rawBytes: segments.reduce((sum, segment) => sum + segment.rawBytes, 0),
    },
    segments,
  }
  const paths = taskArchiveTrustPaths(archiveDir, options)
  const key = await ensureTaskArchiveSigningKey(paths.keyFile)
  const manifestHash = taskArchiveManifestHash(baseManifest)
  const signature = cryptoSign(
    null,
    Buffer.from(manifestSigningPayload(manifestHash), 'utf8'),
    createPrivateKey(key.privateKeyPem),
  ).toString('base64')
  const manifest: TaskArchiveManifest = {
    ...baseManifest,
    signature: {
      algorithm: 'Ed25519',
      keyId: key.keyId,
      publicKeyFingerprint: key.publicKeyFingerprint,
      publicKeyPem: key.publicKeyPem,
      signature,
      signedAt: nowIso,
    },
  }
  await writeTextAtomic(join(archiveDir, TASK_ARCHIVE_MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`)
  const anchor: TaskArchiveManifestAnchor = {
    version: 1,
    algorithm: 'Ed25519',
    keyId: key.keyId,
    publicKeyFingerprint: key.publicKeyFingerprint,
    manifestFile: TASK_ARCHIVE_MANIFEST_FILE,
    manifestHash,
    updatedAt: nowIso,
  }
  await writeTextAtomic(paths.anchorFile, `${JSON.stringify(anchor, null, 2)}\n`)
  void archiveDirLabel
  return manifest
}

/**
 * R538/R539: verify manifest hashes/counts, gzip content, Ed25519 signature,
 * trusted key and the manifest anchor. Replacing the manifest together with
 * its segments fails signature, key or anchor checks; legacy archives without
 * a manifest remain readable.
 */
export async function verifyTaskArchive(archiveDir: string, options: TaskArchiveTrustOptions = {}): Promise<{
  ok: boolean
  manifestPresent: boolean
  manifest: TaskArchiveManifest | null
  manifestHash: string | null
  signed: boolean
  keyId: string | null
  issues: TaskArchiveIntegrityIssue[]
}> {
  const files = await listTaskArchiveFiles(archiveDir)
  const byName = new Map(files.map((file) => [file.name, file]))
  const read = await readTaskArchiveManifest(archiveDir)
  const issues: TaskArchiveIntegrityIssue[] = []
  const addIssue = (
    reason: TaskArchiveIntegrityIssue['reason'],
    code: string,
    detail: string,
    message: string,
    file: string = TASK_ARCHIVE_MANIFEST_FILE,
  ): void => {
    issues.push({ file, reason, code, detail, message })
  }
  if (read.issue) issues.push(read.issue)
  const listed = new Set<string>()
  let manifestHash: string | null = null
  let signed = false
  let keyId: string | null = null
  if (read.manifest) {
    const manifest = read.manifest
    manifestHash = taskArchiveManifestHash(manifest)
    const signature = manifest.signature
    if (!signature) {
      addIssue('manifest_unsigned', 'TASK_ARCHIVE_MANIFEST_UNSIGNED', 'missing_signature', 'Archive manifest has no Ed25519 signature.')
    } else {
      signed = true
      keyId = signature.keyId
      let embeddedSignatureValid = false
      let embeddedIdentityValid = false
      try {
        embeddedSignatureValid = cryptoVerify(
          null,
          Buffer.from(manifestSigningPayload(manifestHash), 'utf8'),
          createPublicKey(signature.publicKeyPem),
          Buffer.from(signature.signature, 'base64'),
        )
        const identity = taskArchivePublicKeyIdentity(signature.publicKeyPem)
        embeddedIdentityValid = identity.keyId === signature.keyId && identity.publicKeyFingerprint === signature.publicKeyFingerprint
      } catch {
        embeddedSignatureValid = false
        embeddedIdentityValid = false
      }
      if (!embeddedSignatureValid) {
        addIssue('manifest_signature_invalid', 'TASK_ARCHIVE_MANIFEST_SIGNATURE_INVALID', 'signature_mismatch', 'Archive manifest Ed25519 signature is invalid.')
      } else if (!embeddedIdentityValid) {
        addIssue('manifest_signature_invalid', 'TASK_ARCHIVE_MANIFEST_SIGNATURE_INVALID', 'key_identity_mismatch', 'Archive manifest signature key identity does not match its public key.')
      }
      if (options.expectedPublicKeyPem) {
        try {
          const expected = taskArchivePublicKeyIdentity(options.expectedPublicKeyPem)
          const actual = taskArchivePublicKeyIdentity(signature.publicKeyPem)
          if (expected.keyId !== actual.keyId || expected.publicKeyFingerprint !== actual.publicKeyFingerprint) {
            addIssue('manifest_key_mismatch', 'TASK_ARCHIVE_MANIFEST_KEY_MISMATCH', 'expected_public_key_mismatch', 'Archive manifest was signed by a different public key than expected.')
          }
        } catch {
          addIssue('manifest_key_mismatch', 'TASK_ARCHIVE_MANIFEST_KEY_MISMATCH', 'expected_public_key_invalid', 'Expected archive public key is not a valid Ed25519 public key.')
        }
      }
      if (options.expectedKeyId && options.expectedKeyId !== signature.keyId) {
        addIssue('manifest_key_mismatch', 'TASK_ARCHIVE_MANIFEST_KEY_MISMATCH', 'expected_key_id_mismatch', 'Archive manifest key id does not match the expected key id.')
      }
      const paths = taskArchiveTrustPaths(archiveDir, options)
      const trustedKey = await readTaskArchiveSigningKeyFile(paths.keyFile)
      if (trustedKey.present && trustedKey.invalid) {
        addIssue('manifest_key_mismatch', 'TASK_ARCHIVE_MANIFEST_KEY_MISMATCH', 'trusted_key_invalid', 'Trusted archive signing key file is invalid.')
      } else if (trustedKey.key) {
        if (trustedKey.key.keyId !== signature.keyId || trustedKey.key.publicKeyFingerprint !== signature.publicKeyFingerprint) {
          addIssue('manifest_key_mismatch', 'TASK_ARCHIVE_MANIFEST_KEY_MISMATCH', 'trusted_key_mismatch', 'Archive manifest was not signed by the trusted archive key.')
        }
      }
      const anchorRead = await readTaskArchiveAnchor(paths.anchorFile)
      if (anchorRead.invalid) {
        addIssue('manifest_anchor_invalid', 'TASK_ARCHIVE_MANIFEST_ANCHOR_INVALID', 'invalid_anchor', 'Archive manifest anchor file is invalid.')
      } else if (anchorRead.anchor) {
        const anchor = anchorRead.anchor
        if (
          anchor.manifestHash !== manifestHash ||
          anchor.keyId !== signature.keyId ||
          anchor.publicKeyFingerprint !== signature.publicKeyFingerprint
        ) {
          addIssue('manifest_replaced', 'TASK_ARCHIVE_MANIFEST_REPLACED', 'anchor_mismatch', 'Archive manifest or segments were replaced: manifest hash does not match the trusted anchor.')
        }
      } else if (trustedKey.key) {
        addIssue('manifest_replaced', 'TASK_ARCHIVE_MANIFEST_REPLACED', 'anchor_missing', 'Archive manifest anchor is missing while the trusted key exists.')
      } else if (!options.expectedPublicKeyPem && !options.expectedKeyId && options.allowEmbeddedKey !== true) {
        addIssue('manifest_key_missing', 'TASK_ARCHIVE_MANIFEST_KEY_MISSING', 'missing_key_and_anchor', 'Trusted archive signing key and manifest anchor are missing; pass the expected key or allow the embedded key.')
      }
    }
    for (const segment of manifest.segments) {
      listed.add(segment.file)
      const file = byName.get(segment.file)
      if (!file) {
        addIssue(
          'missing_segment', 'TASK_ARCHIVE_SEGMENT_MISSING', 'not_found',
          `Manifest segment ${segment.file} is missing from the archive directory.`,
          segment.file,
        )
        continue
      }
      let bytes: Buffer
      try {
        bytes = await readFile(file.path)
      } catch (error) {
        addIssue(
          'corrupted_segment', 'TASK_ARCHIVE_SEGMENT_CORRUPTED',
          `unreadable:${error instanceof Error ? error.message : String(error)}`,
          `Segment ${segment.file} could not be read.`,
          segment.file,
        )
        continue
      }
      if (sha256(bytes) !== segment.sha256) {
        addIssue(
          'corrupted_segment', 'TASK_ARCHIVE_SEGMENT_CORRUPTED', 'sha256_mismatch',
          `Segment ${segment.file} hash does not match the manifest.`,
          segment.file,
        )
        continue
      }
      let raw = ''
      try {
        raw = decodeArchiveBytes(segment.file, bytes)
      } catch (error) {
        addIssue(
          'corrupted_segment', 'TASK_ARCHIVE_SEGMENT_CORRUPTED',
          `decompression_failed:${error instanceof Error ? error.message : String(error)}`,
          `Segment ${segment.file} gzip data is corrupted.`,
          segment.file,
        )
        continue
      }
      const rawBytes = Buffer.byteLength(raw, 'utf8')
      const entries = countLines(raw)
      if (rawBytes !== segment.rawBytes || entries !== segment.entries) {
        addIssue(
          'corrupted_segment', 'TASK_ARCHIVE_SEGMENT_CORRUPTED',
          entries !== segment.entries ? 'entry_count_mismatch' : 'raw_bytes_mismatch',
          `Segment ${segment.file} counters do not match the manifest.`,
          segment.file,
        )
      }
    }
    for (const file of files) {
      if (!listed.has(file.name)) {
        addIssue(
          'unlisted_segment', 'TASK_ARCHIVE_SEGMENT_UNLISTED', 'not_in_manifest',
          `Segment ${file.name} is not listed in the manifest.`,
          file.name,
        )
      }
    }
  } else if (!read.present) {
    for (const file of files) {
      if (!file.compressed) continue
      try {
        const bytes = await readFile(file.path)
        decodeArchiveBytes(file.name, bytes)
      } catch (error) {
        addIssue(
          'corrupted_segment', 'TASK_ARCHIVE_SEGMENT_CORRUPTED',
          `decompression_failed:${error instanceof Error ? error.message : String(error)}`,
          `Segment ${file.name} gzip data is corrupted.`,
          file.name,
        )
      }
    }
  }
  return { ok: issues.length === 0, manifestPresent: read.present, manifest: read.manifest, manifestHash, signed, keyId, issues }
}

async function writeGzipSegment(path: string, content: string): Promise<void> {
  const tempPath = `${path}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tempPath, gzipSync(Buffer.from(content, 'utf8')), { mode: 0o600 })
  await rename(tempPath, path)
}

/**
 * Append dropped task objects to today's gzip JSONL archive, split segments so
 * one segment stays under maxBytes (unless a single task line is larger), then
 * drop the oldest files until the file-count and total-byte limits hold. The
 * newest file is never removed. The manifest is rebuilt after each append.
 */
export async function appendTaskArchive(
  archiveDir: string,
  archiveDirLabel: string,
  tasks: readonly unknown[],
  nowMs: number,
  limitsInput: Partial<TaskArchiveLimits> = {},
  nowIso: string = new Date(nowMs).toISOString(),
  trustOptions: TaskArchiveTrustOptions = {},
): Promise<TaskArchiveAppendResult> {
  const limits = normalizeTaskArchiveLimits(limitsInput)
  const date = new Date(nowMs).toISOString().slice(0, 10)
  await ensureDir(archiveDir)
  const existingIntegrity = await verifyTaskArchive(archiveDir, trustOptions)
  if (existingIntegrity.manifestPresent && !existingIntegrity.ok) {
    throw new TaskArchiveIntegrityError(existingIntegrity.issues)
  }
  const beforeFiles = await listTaskArchiveFiles(archiveDir)
  const beforeCount = beforeFiles.length
  const beforeBytes = beforeFiles.reduce((sum, file) => sum + file.sizeBytes, 0)
  const manifestFile = join(archiveDir, TASK_ARCHIVE_MANIFEST_FILE)
  const lines = tasks.map((task) => `${JSON.stringify(task)}\n`)
  const filesWritten: string[] = []
  const events: TaskArchiveRotationEvent[] = []
  if (lines.length === 0) {
    return { filesWritten: [], newestFile: join(archiveDir, segmentName(date, 1)), events: [], manifest: null, manifestFile }
  }
  const starting = maxPartForDate(beforeFiles, date)
  let current = { part: starting.part, sizeBytes: starting.sizeBytes }
  let baseRaw = ''
  let legacyPath = ''
  if (starting.file) {
    const bytes = await readFile(starting.file.path).catch(() => Buffer.alloc(0))
    try {
      baseRaw = decodeArchiveBytes(starting.file.name, bytes)
    } catch {
      baseRaw = ''
    }
    if (!starting.file.compressed) legacyPath = starting.file.path
  }
  let pendingLines = ''
  let pendingBytes = 0
  let currentBytes = Buffer.byteLength(baseRaw, 'utf8')
  let splitOccurred = false
  const startPart = current.part
  const flush = async (): Promise<void> => {
    if (!baseRaw && !pendingLines) return
    const name = segmentName(date, current.part, true)
    const path = join(archiveDir, name)
    await writeGzipSegment(path, baseRaw + pendingLines)
    filesWritten.push(path)
    if (legacyPath) {
      await unlink(legacyPath).catch(() => undefined)
      legacyPath = ''
    }
    baseRaw = ''
    pendingLines = ''
    pendingBytes = 0
  }
  for (const line of lines) {
    const lineBytes = Buffer.byteLength(line, 'utf8')
    if (currentBytes > 0 && currentBytes + lineBytes > limits.maxBytes) {
      await flush()
      current = { part: current.part + 1, sizeBytes: 0 }
      currentBytes = 0
      splitOccurred = true
    }
    if (pendingBytes > 0 && pendingBytes + lineBytes > limits.maxBytes) {
      await flush()
      current = { part: current.part + 1, sizeBytes: 0 }
      currentBytes = 0
      splitOccurred = true
    }
    pendingLines += line
    pendingBytes += lineBytes
    currentBytes += lineBytes
  }
  await flush()
  const segmentFiles = [...new Set(filesWritten)]
  if (splitOccurred || segmentFiles.length > 1 || current.part > startPart) {
    const afterSegmentFiles = await listTaskArchiveFiles(archiveDir)
    events.push({
      at: nowIso,
      archiveDir: archiveDirLabel,
      reason: 'segment',
      limits,
      filesBefore: beforeCount,
      filesAfter: afterSegmentFiles.length,
      bytesBefore: beforeBytes,
      bytesAfter: afterSegmentFiles.reduce((sum, file) => sum + file.sizeBytes, 0),
      createdFile: segmentFiles[segmentFiles.length - 1]!.slice(archiveDir.length + 1),
      removedFiles: [],
    })
  }
  // Enforce total byte and file-count limits, oldest first. Keep the newest file.
  let files = await listTaskArchiveFiles(archiveDir)
  if (files.length > 1) {
    const trimBeforeCount = files.length
    const trimBeforeBytes = files.reduce((sum, file) => sum + file.sizeBytes, 0)
    const removed: TaskArchiveRemovedFile[] = []
    let totalBytes = trimBeforeBytes
    let overBytes = totalBytes > limits.maxBytes
    let overFiles = files.length > limits.maxFiles
    while (files.length > 1 && (overBytes || overFiles)) {
      const oldest = files[0]!
      try {
        await unlink(oldest.path)
      } catch {
        break
      }
      files = files.slice(1)
      totalBytes -= oldest.sizeBytes
      removed.push({
        file: oldest.name,
        bytes: oldest.sizeBytes,
        entries: oldest.entries,
        reason: overBytes && overFiles ? 'max_bytes+max_files' : overBytes ? 'max_bytes' : 'max_files',
      })
      overBytes = totalBytes > limits.maxBytes
      overFiles = files.length > limits.maxFiles
    }
    if (removed.length > 0) {
      const reason = overBytes && overFiles ? 'max_bytes+max_files' : overBytes ? 'max_bytes' : 'max_files'
      events.push({
        at: nowIso,
        archiveDir: archiveDirLabel,
        reason,
        limits,
        filesBefore: trimBeforeCount,
        filesAfter: files.length,
        bytesBefore: trimBeforeBytes,
        bytesAfter: totalBytes,
        createdFile: null,
        removedFiles: removed,
      })
    }
  }
  const manifest = await writeTaskArchiveManifest(archiveDir, archiveDirLabel, nowIso, trustOptions)
  const newest = files[files.length - 1]
  return {
    filesWritten: segmentFiles,
    newestFile: newest?.path ?? segmentFiles[segmentFiles.length - 1]!,
    events,
    manifest,
    manifestFile,
  }
}

export interface TaskArchiveReadFilters {
  fromMs?: number | null
  toMs?: number | null
  ownerTokenId?: string | null
  limit?: number
  offset?: number
}

export interface TaskArchiveEntry {
  task: Record<string, unknown>
  archiveFile: string
  /** Timestamp of the archive file written/updated for this entry, when known. */
  archivedAt: string | null
}

export interface TaskArchiveReadResult {
  entries: TaskArchiveEntry[]
  matched: number
  filesScanned: number
  skippedInvalid: number
  total: number
  manifestPresent: boolean
  integrity: {
    ok: boolean
    manifestPresent: boolean
    manifestHash: string | null
    signed: boolean
    keyId: string | null
    errorCodes: string[]
    issues: TaskArchiveIntegrityIssue[]
  }
  issues: TaskArchiveIntegrityIssue[]
}

function taskTimestampMs(task: Record<string, unknown>): number | null {
  for (const key of ['updatedAt', 'createdAt']) {
    const value = task[key]
    if (typeof value === 'string') {
      const ms = Date.parse(value)
      if (Number.isFinite(ms)) return ms
    }
  }
  return null
}

/** Read archived tasks with optional time-range and owner filters (newest first). */
export async function readTaskArchiveEntries(
  archiveDir: string,
  filters: TaskArchiveReadFilters = {},
  trustOptions: TaskArchiveTrustOptions = {},
): Promise<TaskArchiveReadResult> {
  const integrity = await verifyTaskArchive(archiveDir, trustOptions)
  if (integrity.issues.length > 0) throw new TaskArchiveIntegrityError(integrity.issues)
  const files = await listTaskArchiveFiles(archiveDir)
  const all: TaskArchiveEntry[] = []
  let skippedInvalid = 0
  for (const file of files) {
    let raw = ''
    try {
      raw = decodeArchiveBytes(file.name, await readFile(file.path))
    } catch (error) {
      throw new TaskArchiveIntegrityError([{
        file: file.name,
        reason: 'corrupted_segment',
        code: 'TASK_ARCHIVE_SEGMENT_CORRUPTED',
        detail: `decompression_failed:${error instanceof Error ? error.message : String(error)}`,
        message: `Segment ${file.name} could not be read.`,
      }])
    }
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue
      let parsed: unknown
      try {
        parsed = JSON.parse(line)
      } catch {
        skippedInvalid += 1
        continue
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        skippedInvalid += 1
        continue
      }
      const task = parsed as Record<string, unknown>
      const owner = typeof task.ownerTokenId === 'string' ? task.ownerTokenId : null
      if (filters.ownerTokenId && owner !== filters.ownerTokenId) continue
      const tsMs = taskTimestampMs(task)
      if (filters.fromMs !== undefined && filters.fromMs !== null) {
        if (tsMs === null || tsMs < filters.fromMs) continue
      }
      if (filters.toMs !== undefined && filters.toMs !== null) {
        if (tsMs === null || tsMs > filters.toMs) continue
      }
      all.push({ task, archiveFile: file.name, archivedAt: new Date(file.mtimeMs).toISOString() })
    }
  }
  all.sort((a, b) => {
    const ta = taskTimestampMs(a.task) ?? 0
    const tb = taskTimestampMs(b.task) ?? 0
    if (ta !== tb) return tb - ta
    const ida = typeof a.task.id === 'string' ? a.task.id : ''
    const idb = typeof b.task.id === 'string' ? b.task.id : ''
    return idb.localeCompare(ida)
  })
  const limit = typeof filters.limit === 'number' && Number.isFinite(filters.limit)
    ? Math.max(1, Math.min(500, Math.trunc(filters.limit)))
    : 100
  const offset = typeof filters.offset === 'number' && Number.isFinite(filters.offset)
    ? Math.max(0, Math.trunc(filters.offset))
    : 0
  return {
    entries: all.slice(offset, offset + limit),
    matched: all.length,
    total: all.length,
    filesScanned: files.length,
    skippedInvalid,
    manifestPresent: integrity.manifestPresent,
    integrity: {
      ok: integrity.ok,
      manifestPresent: integrity.manifestPresent,
      manifestHash: integrity.manifestHash,
      signed: integrity.signed,
      keyId: integrity.keyId,
      errorCodes: [...new Set(integrity.issues.map((issue) => issue.code))],
      issues: integrity.issues,
    },
    issues: integrity.issues,
  }
}
