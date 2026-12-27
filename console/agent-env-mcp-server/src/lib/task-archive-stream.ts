/**
 * R542: streaming task archive export/import. The stream is a framed binary
 * file: a magic line, JSON records (header/segment meta/footer) and raw segment
 * chunks. Segment bytes are never held in memory as base64 or as a whole file.
 * The footer carries the manifest, anchor, key rotation history, the package
 * signature and a running hash of every byte before the footer. Verification
 * buffers only one chunk, validates the stream hash, package signature, key
 * chain and trust store, and imports atomically through a staging directory.
 */
import { createHash, createPrivateKey, createPublicKey, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto'
import { mkdir, mkdtemp, open, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'

import { canonicalJson, sha256Hex } from './canonical.js'
import {
  ensureTaskArchiveSigningKey,
  readTaskArchiveAnchorFile,
  readTaskArchiveKeyRing,
  readTaskArchiveManifest,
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
import { validateTaskArchiveKeyChain, type TaskArchiveKeyChainValidation } from './task-archive-package.js'

export const TASK_ARCHIVE_STREAM_VERSION = 1
export const TASK_ARCHIVE_STREAM_KIND = 'mcp-aio.task-archive-stream'
export const TASK_ARCHIVE_STREAM_MAGIC = 'MCP-AIO-TASK-ARCHIVE-STREAM/1\n'
export const TASK_ARCHIVE_STREAM_SIGNING_DOMAIN = 'mcp-aio.task-archive-stream.v1'
export const TASK_ARCHIVE_STREAM_MAX_CHUNK_BYTES = 64 * 1024
export const TASK_ARCHIVE_STREAM_MAX_JSON_BYTES = 16 * 1024 * 1024
export const TASK_ARCHIVE_TRUST_STORE_KIND = 'mcp-aio.task-archive-trust-store'

export interface TaskArchiveStreamSignature {
  algorithm: 'Ed25519'
  keyId: string
  publicKeyFingerprint: string
  publicKeyPem: string
  signature: string
  signedAt: string
}

export interface TaskArchiveStreamSegmentMeta {
  file: string
  bytes: number
  sha256: string
}

export interface TaskArchiveStreamFooter {
  type: 'footer'
  version: 1
  archiveName: string
  createdAt: string
  manifest: TaskArchiveManifest
  manifestHash: string
  anchor: TaskArchiveManifestAnchor | null
  keys: TaskArchiveKeyRecord[]
  /** R542: key rotation history (validity periods) carried offline. */
  rotationHistory: Array<{ keyId: string; publicKeyFingerprint: string; validFrom: string; validUntil: string | null; retiredAt: string | null }>
  segments: TaskArchiveStreamSegmentMeta[]
  streamHash: string
  packageSignature?: TaskArchiveStreamSignature
}

export interface TaskArchiveStreamExportResult {
  ok: true
  format: string
  outPath: string
  archiveName: string
  createdAt: string
  files: number
  bytes: number
  streamBytes: number
  streamHash: string
  manifestHash: string
  keyId: string | null
  signature: TaskArchiveStreamSignature
  segments: TaskArchiveStreamSegmentMeta[]
}

export interface TaskArchiveTrustStore {
  version: 1
  fingerprints: string[]
  keyIds: string[]
  publicKeys: string[]
  source: string | null
}

export interface TaskArchiveTrustStoreCheck {
  present: boolean
  valid: boolean
  trustedCount: number
  matched: boolean
  matchedKeyIds: string[]
  reason: string | null
}

export interface TaskArchiveStreamVerifyResult {
  ok: boolean
  format: string
  archiveName: string | null
  createdAt: string | null
  files: number
  bytes: number
  streamBytes: number
  streamHash: string | null
  expectedStreamHash: string | null
  manifestHash: string | null
  signed: boolean
  keyId: string | null
  keyStatus: string | null
  keyNotice: string | null
  warnings: string[]
  packageSignatureValid: boolean
  packageSignature: { present: boolean; valid: boolean; keyId: string | null; signedAt: string | null; contentHash: string | null; reason: string | null }
  keyChain: { valid: boolean; activeKeyId: string | null; keyCount: number; keys: TaskArchiveKeyChainValidation['keys']; issues: string[] }
  trustStore: TaskArchiveTrustStoreCheck
  segments: Array<{ file: string; declaredBytes: number; actualBytes: number; sha256: string; ok: boolean }>
  imported: { imported: boolean; targetDir: string | null; files: number; bytes: number } | null
  issues: TaskArchiveIntegrityIssue[]
  errorCodes: string[]
}

function issue(code: string, reason: TaskArchiveIntegrityIssue['reason'], detail: string, message: string, file = 'archive-stream.bin'): TaskArchiveIntegrityIssue {
  return { code, reason, detail, message, file }
}

export function taskArchiveStreamSigningPayload(contentHash: string, keyId: string, signedAt: string): string {
  return `${TASK_ARCHIVE_STREAM_SIGNING_DOMAIN}\n${contentHash}\n${keyId}\n${signedAt}`
}

export function taskArchiveStreamFooterHash(footer: Omit<TaskArchiveStreamFooter, 'packageSignature'> & { packageSignature?: unknown }): string {
  const { packageSignature: _packageSignature, ...base } = footer
  return sha256Hex(canonicalJson(base))
}

export function normalizeTaskArchiveTrustStore(input: unknown, source: string | null = null): { ok: true; store: TaskArchiveTrustStore } | { ok: false; error: string } {
  return normalizeTrustStoreInternal(input, source)
}

function normalizeTrustStoreInternal(input: unknown, source: string | null): { ok: true; store: TaskArchiveTrustStore } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'trust_store_not_object' }
  const record = input as Record<string, unknown>
  if (record.kind !== undefined && record.kind !== TASK_ARCHIVE_TRUST_STORE_KIND) return { ok: false, error: 'trust_store_kind_invalid' }
  if (record.version !== undefined && record.version !== 1) return { ok: false, error: 'trust_store_version_invalid' }
  const fingerprints = new Set<string>()
  const keyIds = new Set<string>()
  const publicKeys = new Set<string>()
  const addEntry = (entry: unknown): boolean => {
    if (typeof entry === 'string') {
      const text = entry.trim()
      if (!text) return false
      if (text.includes('BEGIN PUBLIC KEY')) publicKeys.add(text)
      else if (text.startsWith('ed25519:')) fingerprints.add(text)
      else keyIds.add(text)
      return true
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false
    const row = entry as Record<string, unknown>
    let any = false
    if (typeof row.publicKeyFingerprint === 'string' && row.publicKeyFingerprint.trim()) { fingerprints.add(row.publicKeyFingerprint.trim()); any = true }
    if (typeof row.keyId === 'string' && row.keyId.trim()) { keyIds.add(row.keyId.trim()); any = true }
    if (typeof row.publicKeyPem === 'string' && row.publicKeyPem.trim()) { publicKeys.add(row.publicKeyPem.trim()); any = true }
    return any
  }
  for (const field of ['fingerprints', 'keyIds', 'publicKeys', 'keys', 'trustedKeys'] as const) {
    const value = record[field]
    if (value === undefined) continue
    if (!Array.isArray(value)) return { ok: false, error: `trust_store_${field}_not_array` }
    for (const entry of value) {
      if (!addEntry(entry)) return { ok: false, error: `trust_store_${field}_invalid_entry` }
    }
  }
  if (typeof record.publicKeyFingerprint === 'string' && record.publicKeyFingerprint.trim()) fingerprints.add(record.publicKeyFingerprint.trim())
  if (typeof record.activeKeyId === 'string' && record.activeKeyId.trim()) keyIds.add(record.activeKeyId.trim())
  if (fingerprints.size === 0 && keyIds.size === 0 && publicKeys.size === 0) return { ok: false, error: 'trust_store_empty' }
  for (const pem of publicKeys) {
    try { taskArchivePublicKeyIdentity(pem) } catch { return { ok: false, error: 'trust_store_public_key_invalid' } }
  }
  return { ok: true, store: { version: 1, fingerprints: [...fingerprints], keyIds: [...keyIds], publicKeys: [...publicKeys], source } }
}

export async function loadTaskArchiveTrustStore(storePath: string): Promise<{ ok: true; store: TaskArchiveTrustStore } | { ok: false; error: string }> {
  try {
    const parsed = JSON.parse(await readFile(resolve(storePath), 'utf8')) as unknown
    return normalizeTrustStoreInternal(parsed, resolve(storePath))
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return { ok: false, error: code === 'ENOENT' ? 'trust_store_not_found' : 'trust_store_invalid_json' }
  }
}

function trustKeyMatches(store: TaskArchiveTrustStore, key: { keyId?: string | null; publicKeyFingerprint?: string | null; publicKeyPem?: string | null }): boolean {
  if (key.publicKeyFingerprint && store.fingerprints.includes(key.publicKeyFingerprint)) return true
  if (key.keyId && store.keyIds.includes(key.keyId)) return true
  if (key.publicKeyPem && store.publicKeys.includes(key.publicKeyPem)) return true
  return false
}

function writeRecord(handle: Awaited<ReturnType<typeof open>>, type: 'J' | 'D', payload: Buffer): Promise<void> {
  const header = Buffer.allocUnsafe(5)
  header.writeUInt32BE(payload.length, 0)
  header.writeUInt8(type.charCodeAt(0), 4)
  return (async () => {
    await handle.write(header)
    let offset = 0
    while (offset < payload.length) {
      const written = await handle.write(payload, offset, payload.length - offset)
      offset += written.bytesWritten
    }
  })()
}

export async function exportTaskArchiveStream(
  archiveDir: string,
  outPath: string,
  options: TaskArchiveTrustOptions & { nowMs?: number; chunkBytes?: number } = {},
): Promise<TaskArchiveStreamExportResult> {
  const resolvedDir = resolve(archiveDir)
  const resolvedOut = resolve(outPath)
  const verified = await verifyTaskArchive(resolvedDir, options)
  if (!verified.manifestPresent) throw new TaskArchiveIntegrityError([issue('TASK_ARCHIVE_STREAM_NO_MANIFEST', 'manifest_invalid', 'manifest_missing', 'Archive has no manifest to stream.')])
  if (!verified.ok) throw new TaskArchiveIntegrityError(verified.issues)
  const manifestRead = await readTaskArchiveManifest(resolvedDir)
  const manifest = manifestRead.manifest
  if (!manifest) throw new TaskArchiveIntegrityError([issue('TASK_ARCHIVE_STREAM_NO_MANIFEST', 'manifest_invalid', 'manifest_missing', 'Archive has no manifest to stream.')])
  const paths = taskArchiveTrustPaths(resolvedDir, options)
  const anchorRead = await readTaskArchiveAnchorFile(paths.anchorFile)
  const ring = await readTaskArchiveKeyRing(resolvedDir, options)
  const signingKey = await ensureTaskArchiveSigningKey(paths.keyFile)
  const chunkBytes = Math.max(1, Math.min(TASK_ARCHIVE_STREAM_MAX_CHUNK_BYTES, Math.trunc(options.chunkBytes ?? TASK_ARCHIVE_STREAM_MAX_CHUNK_BYTES)))
  const createdAt = new Date(options.nowMs ?? Date.now()).toISOString()
  const manifestHash = taskArchiveManifestHash(manifest)
  const segments: TaskArchiveStreamSegmentMeta[] = []
  const files = manifest.segments.filter((file) => file && typeof file.file === 'string')
  // Validate segment paths before creating anything.
  for (const file of files) {
    if (file.file.includes('/') || file.file.includes('\\') || file.file === '.' || file.file === '..') {
      throw new TaskArchiveIntegrityError([issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'manifest_invalid', 'invalid_segment_path', `Segment path is not a plain file name: ${file.file}`, file.file)])
    }
  }
  await mkdir(dirname(resolvedOut), { recursive: true })
  const tempOut = `${resolvedOut}.tmp-${randomBytes(6).toString('hex')}`
  const handle = await open(tempOut, 'w', 0o600)
  const streamHash = createHash('sha256')
  let streamBytes = 0
  const writeTracked = async (type: 'J' | 'D', payload: Buffer): Promise<void> => {
    const header = Buffer.allocUnsafe(5)
    header.writeUInt32BE(payload.length, 0)
    header.writeUInt8(type.charCodeAt(0), 4)
    streamHash.update(header)
    streamHash.update(payload)
    streamBytes += 5 + payload.length
    await writeRecord(handle, type, payload).catch(async (error) => { throw error })
  }
  try {
    const magic = Buffer.from(TASK_ARCHIVE_STREAM_MAGIC, 'utf8')
    await handle.write(magic)
    streamHash.update(magic)
    streamBytes += magic.length
    const header = Buffer.from(JSON.stringify({ type: 'header', version: TASK_ARCHIVE_STREAM_VERSION, kind: TASK_ARCHIVE_STREAM_KIND, archiveName: basename(resolvedDir), createdAt }), 'utf8')
    await writeTracked('J', header)
    let totalBytes = 0
    for (const file of files) {
      const segmentPath = join(resolvedDir, file.file)
      const segmentHandle = await open(segmentPath, 'r')
      const hash = createHash('sha256')
      let bytes = 0
      try {
        const metaPlaceholder = Buffer.from(JSON.stringify({ type: 'segment', file: file.file, bytes: file.bytes, sha256: file.sha256 }), 'utf8')
        await writeTracked('J', metaPlaceholder)
        while (true) {
          const buffer = Buffer.allocUnsafe(chunkBytes)
          const read = await segmentHandle.read(buffer, 0, chunkBytes, null)
          if (read.bytesRead === 0) break
          const chunk = read.bytesRead === chunkBytes ? buffer : buffer.subarray(0, read.bytesRead)
          hash.update(chunk)
          bytes += read.bytesRead
          await writeTracked('D', chunk)
        }
      } finally {
        await segmentHandle.close()
      }
      const sha256 = hash.digest('hex')
      if (bytes !== file.bytes || sha256 !== file.sha256) {
        throw new TaskArchiveIntegrityError([issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'segment_changed_during_export', `Segment ${file.file} changed during export.`, file.file)])
      }
      segments.push({ file: file.file, bytes, sha256 })
      totalBytes += bytes
    }
    const rotationHistory = ring.keys.map((key) => ({
      keyId: key.keyId,
      publicKeyFingerprint: key.publicKeyFingerprint,
      validFrom: key.validFrom,
      validUntil: key.validUntil,
      retiredAt: key.retiredAt ?? null,
    }))
    const footerBase: TaskArchiveStreamFooter = {
      type: 'footer',
      version: 1,
      archiveName: basename(resolvedDir),
      createdAt,
      manifest,
      manifestHash,
      anchor: anchorRead.anchor,
      keys: ring.keys,
      rotationHistory,
      segments,
      streamHash: streamHash.digest('hex'),
    }
    const contentHash = taskArchiveStreamFooterHash(footerBase)
    const signedAt = createdAt
    const payload = taskArchiveStreamSigningPayload(contentHash, signingKey.keyId, signedAt)
    const signature = cryptoSign(null, Buffer.from(payload, 'utf8'), createPrivateKey(signingKey.privateKeyPem)).toString('base64')
    const packageSignature: TaskArchiveStreamSignature = {
      algorithm: 'Ed25519',
      keyId: signingKey.keyId,
      publicKeyFingerprint: signingKey.publicKeyFingerprint,
      publicKeyPem: signingKey.publicKeyPem,
      signature,
      signedAt,
    }
    const footer: TaskArchiveStreamFooter = { ...footerBase, packageSignature }
    const footerBytes = Buffer.from(JSON.stringify(footer), 'utf8')
    const footerHeader = Buffer.allocUnsafe(5)
    footerHeader.writeUInt32BE(footerBytes.length, 0)
    footerHeader.writeUInt8('J'.charCodeAt(0), 4)
    await handle.write(footerHeader)
    await handle.write(footerBytes)
    streamBytes += 5 + footerBytes.length
    await handle.sync()
    await handle.close()
    await rename(tempOut, resolvedOut)
    return {
      ok: true,
      format: `${TASK_ARCHIVE_STREAM_KIND}.v1`,
      outPath: resolvedOut,
      archiveName: basename(resolvedDir),
      createdAt,
      files: segments.length,
      bytes: totalBytes,
      streamBytes,
      streamHash: footerBase.streamHash,
      manifestHash,
      keyId: manifest.signature?.keyId ?? null,
      signature: packageSignature,
      segments,
    }
  } catch (error) {
    await handle.close().catch(() => undefined)
    await rm(tempOut, { force: true }).catch(() => undefined)
    throw error
  }
}

async function readExact(handle: Awaited<ReturnType<typeof open>>, length: number): Promise<Buffer> {
  if (length < 0 || length > TASK_ARCHIVE_STREAM_MAX_JSON_BYTES) throw Object.assign(new Error('record too large'), { streamCode: 'TASK_ARCHIVE_STREAM_CORRUPTED', detail: 'record_too_large' })
  const buffer = Buffer.allocUnsafe(length)
  let offset = 0
  while (offset < length) {
    const read = await handle.read(buffer, offset, length - offset, null)
    if (read.bytesRead === 0) throw Object.assign(new Error('truncated record'), { streamCode: 'TASK_ARCHIVE_STREAM_TRUNCATED', detail: offset === 0 ? 'missing_record' : 'truncated_record' })
    offset += read.bytesRead
  }
  return buffer
}

async function readRecord(handle: Awaited<ReturnType<typeof open>>, maxBytes: number): Promise<{ type: 'J' | 'D'; payload: Buffer; frame: Buffer }> {
  let header: Buffer
  try {
    header = await readExact(handle, 5)
  } catch (error) {
    const detail = (error as { detail?: string }).detail
    if (detail === 'missing_record') throw Object.assign(new Error('end of stream'), { streamCode: 'TASK_ARCHIVE_STREAM_EOF' })
    throw error
  }
  const length = header.readUInt32BE(0)
  const typeByte = header.readUInt8(4)
  if (typeByte !== 0x4a && typeByte !== 0x44) throw Object.assign(new Error('bad record type'), { streamCode: 'TASK_ARCHIVE_STREAM_CORRUPTED', detail: 'invalid_record_type' })
  if (length > maxBytes) throw Object.assign(new Error('record too large'), { streamCode: 'TASK_ARCHIVE_STREAM_CORRUPTED', detail: 'record_too_large' })
  let payload: Buffer
  try {
    payload = await readExact(handle, length)
  } catch (error) {
    const detail = (error as { detail?: string }).detail
    throw Object.assign(new Error('truncated record payload'), { streamCode: 'TASK_ARCHIVE_STREAM_TRUNCATED', detail: detail === 'missing_record' ? 'truncated_record' : (detail ?? 'truncated_record') })
  }
  const frame = Buffer.concat([header, payload])
  return { type: typeByte === 0x4a ? 'J' : 'D', payload, frame }
}

export async function verifyTaskArchiveStream(
  streamPath: string,
  options: TaskArchiveTrustOptions & {
    nowMs?: number
    importTo?: string | null
    overwrite?: boolean
    trustStore?: TaskArchiveTrustStore | string | null
    expectedKeyFingerprint?: string
    expectedKeyFingerprints?: string[]
  } = {},
): Promise<TaskArchiveStreamVerifyResult> {
  const resolvedStream = resolve(streamPath)
  const issues: TaskArchiveIntegrityIssue[] = []
  const result: TaskArchiveStreamVerifyResult = {
    ok: false,
    format: `${TASK_ARCHIVE_STREAM_KIND}.v1`,
    archiveName: null,
    createdAt: null,
    files: 0,
    bytes: 0,
    streamBytes: 0,
    streamHash: null,
    expectedStreamHash: null,
    manifestHash: null,
    signed: false,
    keyId: null,
    keyStatus: null,
    keyNotice: null,
    warnings: [],
    packageSignatureValid: false,
    packageSignature: { present: false, valid: false, keyId: null, signedAt: null, contentHash: null, reason: null },
    keyChain: { valid: false, activeKeyId: null, keyCount: 0, keys: [], issues: [] },
    trustStore: { present: false, valid: true, trustedCount: 0, matched: false, matchedKeyIds: [], reason: null },
    segments: [],
    imported: null,
    issues,
    errorCodes: [],
  }
  let trustStore: TaskArchiveTrustStore | null = null
  if (options.trustStore) {
    if (typeof options.trustStore === 'string') {
      const loaded = await loadTaskArchiveTrustStore(options.trustStore)
      if (!loaded.ok) {
        result.trustStore = { present: true, valid: false, trustedCount: 0, matched: false, matchedKeyIds: [], reason: loaded.error }
        issues.push(issue('TASK_ARCHIVE_TRUST_STORE_INVALID', 'key_chain_invalid', loaded.error, `Trust store is invalid: ${loaded.error}`))
      } else trustStore = loaded.store
    } else {
      const normalized = normalizeTaskArchiveTrustStore(options.trustStore, options.trustStore.source ?? null)
      if (!normalized.ok) {
        result.trustStore = { present: true, valid: false, trustedCount: 0, matched: false, matchedKeyIds: [], reason: normalized.error }
        issues.push(issue('TASK_ARCHIVE_TRUST_STORE_INVALID', 'key_chain_invalid', normalized.error, `Trust store is invalid: ${normalized.error}`))
      } else trustStore = normalized.store
    }
    if (trustStore) result.trustStore = { present: true, valid: true, trustedCount: trustStore.fingerprints.length + trustStore.keyIds.length + trustStore.publicKeys.length, matched: false, matchedKeyIds: [], reason: null }
  }
  const workRoot = await mkdtemp(join(tmpdir(), 'mcp-aio-stream-'))
  const tempArchive = join(workRoot, 'observability-tasks-archive')
  let handle: Awaited<ReturnType<typeof open>> | null = null
  try {
    await mkdir(tempArchive, { recursive: true })
    handle = await open(resolvedStream, 'r')
    const statResult = await handle.stat()
    result.streamBytes = statResult.size
    const magic = await readExact(handle, Buffer.byteLength(TASK_ARCHIVE_STREAM_MAGIC)).catch((error: unknown) => {
      const streamCode = (error as { streamCode?: string }).streamCode ?? 'TASK_ARCHIVE_STREAM_CORRUPTED'
      issues.push(issue(streamCode, 'corrupted_segment', 'truncated_magic', 'Stream is truncated before the magic header.'))
      return null
    })
    if (!magic) {
      // early exit below
    } else if (!magic.equals(Buffer.from(TASK_ARCHIVE_STREAM_MAGIC, 'utf8'))) {
      issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'invalid_magic', 'Stream magic header is invalid or the file is not an archive stream.'))
    } else {
      const streamHash = createHash('sha256')
      streamHash.update(magic)
      let header: Record<string, unknown> | null = null
      let footer: TaskArchiveStreamFooter | null = null
      let currentSegment: { meta: TaskArchiveStreamSegmentMeta; actualBytes: number; hash: ReturnType<typeof createHash>; ok: boolean } | null = null
      const segmentWriteHandleByFile = new Map<string, Awaited<ReturnType<typeof open>>>()
      const finishSegment = async (): Promise<void> => {
        if (!currentSegment) return
        const actualSha = currentSegment.hash.digest('hex')
        const ok = currentSegment.actualBytes === currentSegment.meta.bytes && actualSha === currentSegment.meta.sha256
        if (!ok) {
          issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'segment_hash_mismatch', `Stream segment ${currentSegment.meta.file} does not match its declared size or SHA-256.`, currentSegment.meta.file))
        }
        result.segments.push({ file: currentSegment.meta.file, declaredBytes: currentSegment.meta.bytes, actualBytes: currentSegment.actualBytes, sha256: actualSha, ok })
        const writeHandle = segmentWriteHandleByFile.get(currentSegment.meta.file)
        if (writeHandle) { await writeHandle.close().catch(() => undefined); segmentWriteHandleByFile.delete(currentSegment.meta.file) }
        currentSegment = null
      }
      try {
        while (true) {
          let record: { type: 'J' | 'D'; payload: Buffer; frame: Buffer }
          try {
            record = await readRecord(handle, TASK_ARCHIVE_STREAM_MAX_JSON_BYTES)
          } catch (error) {
            const streamCode = (error as { streamCode?: string }).streamCode ?? 'TASK_ARCHIVE_STREAM_CORRUPTED'
            const detail = (error as { detail?: string }).detail ?? 'truncated_stream'
            if (streamCode === 'TASK_ARCHIVE_STREAM_EOF') {
              if (footer) break
              issues.push(issue('TASK_ARCHIVE_STREAM_TRUNCATED', 'corrupted_segment', 'missing_footer', 'Stream ended before the footer; the export or import was interrupted.'))
              break
            }
            issues.push(issue(streamCode, 'corrupted_segment', detail, streamCode === 'TASK_ARCHIVE_STREAM_TRUNCATED' ? 'Stream ended before the footer; the export or import was interrupted.' : `Stream record is corrupted: ${detail}.`))
            break
          }
          if (footer) {
            issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'trailing_data', 'Stream has data after the footer.'))
            break
          }
          // Peek JSON type for length tracking: footer bytes are not part of streamHash.
          let isFooter = false
          let parsed: Record<string, unknown> | null = null
          if (record.type === 'J') {
            try {
              parsed = JSON.parse(record.payload.toString('utf8')) as Record<string, unknown>
            } catch {
              issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'invalid_json_record', 'Stream contains an invalid JSON record.'))
              break
            }
            isFooter = parsed.type === 'footer'
          }
          if (!isFooter) streamHash.update(record.frame)
          if (record.type === 'J') {
            const obj = parsed ?? {}
            if (currentSegment) await finishSegment()
            if (!header && !currentSegment && obj.type === 'header') {
              if (obj.version !== 1 || obj.kind !== TASK_ARCHIVE_STREAM_KIND) {
                issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'unsupported_header', 'Stream header version or kind is not supported.'))
                break
              }
              header = obj
              result.archiveName = typeof obj.archiveName === 'string' ? obj.archiveName : null
              result.createdAt = typeof obj.createdAt === 'string' ? obj.createdAt : null
            } else if (!header) {
              issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'missing_header', 'Stream does not start with a header record.'))
              break
            } else if (obj.type === 'segment' && !currentSegment) {
              const file = typeof obj.file === 'string' ? obj.file : ''
              const bytes = typeof obj.bytes === 'number' && Number.isInteger(obj.bytes) && obj.bytes >= 0 ? obj.bytes : -1
              const sha = typeof obj.sha256 === 'string' && /^[a-f0-9]{64}$/.test(obj.sha256) ? obj.sha256 : ''
              if (!file || file.includes('/') || file.includes('\\') || file === '.' || file === '..' || bytes < 0 || !sha ||
                result.segments.some((segment) => segment.file === file)) {
                issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'invalid_segment_meta', 'Stream segment metadata is invalid or duplicated.', file || 'archive-stream.bin'))
                break
              }
              // Write segment into temp archive in chunks; open lazily.
              const writeHandle = await open(join(tempArchive, file), 'w', 0o600)
              segmentWriteHandleByFile.set(file, writeHandle)
              currentSegment = { meta: { file, bytes, sha256: sha }, actualBytes: 0, hash: createHash('sha256'), ok: false }
            } else if (obj.type === 'footer') {
              if (currentSegment) await finishSegment()
              const candidate = obj as unknown as TaskArchiveStreamFooter
              if (!candidate.manifest || typeof candidate.manifest !== 'object' || typeof candidate.manifestHash !== 'string' ||
                !Array.isArray(candidate.keys) || !Array.isArray(candidate.segments) || typeof candidate.streamHash !== 'string') {
                issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'invalid_footer', 'Stream footer is malformed.'))
                break
              }
              footer = candidate
            } else {
              issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'unexpected_record', 'Stream contains an unexpected JSON record.'))
              break
            }
          } else {
            if (!currentSegment) {
              issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'orphan_data_record', 'Stream contains segment data without segment metadata.'))
              break
            }
            if (record.payload.length > TASK_ARCHIVE_STREAM_MAX_CHUNK_BYTES) {
              // Chunk may be larger than default only if a producer requests it; bound at 1 MiB.
              if (record.payload.length > 1024 * 1024) {
                issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'chunk_too_large', 'Stream segment chunk is too large.', currentSegment.meta.file))
                break
              }
            }
            const writeHandle = segmentWriteHandleByFile.get(currentSegment.meta.file)
            if (!writeHandle) {
              issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'missing_segment_writer', 'Cannot write stream segment.', currentSegment.meta.file))
              break
            }
            await writeHandle.write(record.payload)
            currentSegment.hash.update(record.payload)
            currentSegment.actualBytes += record.payload.length
            result.bytes += record.payload.length
          }
        }
        if (currentSegment) await finishSegment()
      } finally {
        for (const writeHandle of segmentWriteHandleByFile.values()) await writeHandle.close().catch(() => undefined)
      }
      result.streamHash = streamHash.digest('hex')
      if (!footer) {
        if (!issues.some((entry) => entry.code === 'TASK_ARCHIVE_STREAM_TRUNCATED' || entry.code === 'TASK_ARCHIVE_STREAM_CORRUPTED')) {
          issues.push(issue('TASK_ARCHIVE_STREAM_TRUNCATED', 'corrupted_segment', 'missing_footer', 'Stream ended before the footer record.'))
        }
      } else {
        result.expectedStreamHash = footer.streamHash
        if (footer.streamHash !== result.streamHash) {
          issues.push(issue('TASK_ARCHIVE_STREAM_HASH_MISMATCH', 'corrupted_segment', 'stream_hash_mismatch', 'Stream bytes before the footer do not match the footer stream hash.'))
        }
        if (result.segments.length !== footer.segments.length || footer.segments.some((meta, index) => {
          const actual = result.segments[index]
          return !actual || actual.file !== meta.file || actual.declaredBytes !== meta.bytes || actual.sha256 !== meta.sha256
        })) {
          issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'segment_list_mismatch', 'Stream segment list does not match the footer segment list.'))
        }
        result.archiveName = footer.archiveName ?? result.archiveName
        result.createdAt = footer.createdAt ?? result.createdAt
        result.files = footer.segments.length
        result.manifestHash = footer.manifestHash
        const manifestSignature = footer.manifest.signature
        result.signed = Boolean(manifestSignature)
        result.keyId = manifestSignature?.keyId ?? null
        const packageSignature = footer.packageSignature
        const footerContentHash = taskArchiveStreamFooterHash(footer)
        if (!packageSignature || typeof packageSignature !== 'object') {
          result.packageSignature = { present: false, valid: false, keyId: null, signedAt: null, contentHash: footerContentHash, reason: 'package_signature_missing' }
          issues.push(issue('TASK_ARCHIVE_PACKAGE_SIGNATURE_MISSING', 'package_signature_missing', 'stream_package_signature_missing', 'Stream footer has no package signature.'))
        } else {
          let reason: string | null = null
          try {
            if (packageSignature.algorithm !== 'Ed25519' || typeof packageSignature.keyId !== 'string' || typeof packageSignature.signedAt !== 'string' ||
              typeof packageSignature.signature !== 'string' || typeof packageSignature.publicKeyPem !== 'string') {
              reason = 'invalid_package_signature_shape'
            } else {
              const identity = taskArchivePublicKeyIdentity(packageSignature.publicKeyPem)
              if (identity.keyId !== packageSignature.keyId || identity.publicKeyFingerprint !== packageSignature.publicKeyFingerprint) reason = 'package_signature_identity_mismatch'
              else if (!cryptoVerify(
                null,
                Buffer.from(taskArchiveStreamSigningPayload(footerContentHash, packageSignature.keyId, packageSignature.signedAt), 'utf8'),
                createPublicKey(packageSignature.publicKeyPem),
                Buffer.from(packageSignature.signature, 'base64'),
              )) reason = 'package_signature_mismatch'
              else if (manifestSignature && manifestSignature.keyId !== packageSignature.keyId) reason = 'package_signature_signer_key_mismatch'
            }
          } catch { reason = 'package_signature_invalid' }
          result.packageSignature = { present: true, valid: reason === null, keyId: packageSignature.keyId ?? null, signedAt: packageSignature.signedAt ?? null, contentHash: footerContentHash, reason }
          result.packageSignatureValid = reason === null
          if (reason !== null) {
            issues.push(issue('TASK_ARCHIVE_PACKAGE_SIGNATURE_INVALID', 'package_signature_invalid', reason, 'Stream package signature is invalid; the stream was changed or replaced.'))
          }
        }
        const chain = validateTaskArchiveKeyChain(footer.keys, {
          manifestSignerKeyId: manifestSignature?.keyId ?? null,
          manifestSignedAt: manifestSignature?.signedAt ?? null,
          packageSignerKeyId: packageSignature?.keyId ?? null,
          packageSignedAt: packageSignature?.signedAt ?? null,
          ...(options.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
        })
        result.keyChain = {
          valid: chain.valid,
          activeKeyId: chain.activeKeyId,
          keyCount: chain.keys.length,
          keys: chain.keys,
          issues: chain.issues.map((entry) => `${entry.code}:${entry.detail}`),
        }
        for (const chainIssue of chain.issues) {
          if (issues.some((existing) => existing.code === chainIssue.code && existing.detail === chainIssue.detail)) continue
          const reason = chainIssue.code === 'TASK_ARCHIVE_PACKAGE_KEY_EXPIRED' ? 'package_key_expired'
            : chainIssue.code === 'TASK_ARCHIVE_MANIFEST_KEY_EXPIRED' ? 'manifest_key_expired' : 'key_chain_invalid'
          issues.push(issue(chainIssue.code, reason, chainIssue.detail, chainIssue.message))
        }
        // Expected signer fingerprint(s) and trust store.
        const expectedFingerprints = [
          ...(options.expectedKeyFingerprint ? [options.expectedKeyFingerprint] : []),
          ...(options.expectedKeyFingerprints ?? []),
        ].filter(Boolean)
        const signerKey = footer.keys.find((key) => key.keyId === manifestSignature?.keyId) ?? null
        if (expectedFingerprints.length > 0) {
          const actualFp = manifestSignature?.publicKeyFingerprint ?? ''
          if (!actualFp || !expectedFingerprints.includes(actualFp)) {
            issues.push(issue('TASK_ARCHIVE_STREAM_KEY_MISMATCH', 'manifest_key_mismatch', 'expected_signer_fingerprint', 'Stream signer key fingerprint does not match the expected fingerprint.', 'archive-stream.bin'))
          }
        }
        if (expectedFingerprints.length > 0 && result.packageSignature.present && packageSignature) {
          if (!expectedFingerprints.includes(packageSignature.publicKeyFingerprint ?? '')) {
            issues.push(issue('TASK_ARCHIVE_STREAM_KEY_MISMATCH', 'package_signature_invalid', 'expected_package_fingerprint', 'Stream package signer fingerprint does not match the expected fingerprint.', 'archive-stream.bin'))
          }
        }
        if (trustStore) {
          const matchedKeyIds = footer.keys.filter((key) => trustKeyMatches(trustStore, key)).map((key) => key.keyId)
          const manifestTrusted = manifestSignature ? trustKeyMatches(trustStore, {
            keyId: manifestSignature.keyId,
            publicKeyFingerprint: manifestSignature.publicKeyFingerprint,
            publicKeyPem: manifestSignature.publicKeyPem,
          }) : false
          const packageTrusted = packageSignature ? trustKeyMatches(trustStore, {
            keyId: packageSignature.keyId,
            publicKeyFingerprint: packageSignature.publicKeyFingerprint,
            publicKeyPem: packageSignature.publicKeyPem,
          }) : false
          const matched = manifestTrusted && packageTrusted
          result.trustStore = { present: true, valid: true, trustedCount: result.trustStore.trustedCount, matched, matchedKeyIds, reason: matched ? null : 'signer_not_trusted' }
          if (!matched) {
            issues.push(issue('TASK_ARCHIVE_TRUST_STORE_MISMATCH', 'manifest_key_mismatch', 'stream_signer_not_in_trust_store', 'Stream signer key is not trusted by the offline trust store.', 'archive-stream.bin'))
          }
        }
        // Verify manifest integrity/signature against the reconstructed archive.
        try {
          const anchorPath = join(workRoot, 'task-archive-manifest-anchor.json')
          const anchor = footer.anchor ?? {
            version: 1 as const,
            algorithm: 'Ed25519' as const,
            keyId: manifestSignature?.keyId ?? '',
            publicKeyFingerprint: manifestSignature?.publicKeyFingerprint ?? '',
            manifestFile: 'archive-manifest.json',
            manifestHash: footer.manifestHash,
            updatedAt: footer.createdAt,
            keys: footer.keys,
          }
          await writeFile(anchorPath, `${JSON.stringify(anchor, null, 2)}\n`, { mode: 0o600 })
          await writeFile(join(tempArchive, 'archive-manifest.json'), `${JSON.stringify(footer.manifest, null, 2)}\n`, { mode: 0o600 })
          const archiveVerify = await verifyTaskArchive(tempArchive, {
            ...(options.expectedPublicKeyPem ? { expectedPublicKeyPem: options.expectedPublicKeyPem } : {}),
            ...(options.expectedPublicKeyPems ? { expectedPublicKeyPems: options.expectedPublicKeyPems } : {}),
            ...(options.allowExpiredKey !== undefined ? { allowExpiredKey: options.allowExpiredKey } : {}),
            ...(options.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
          })
          result.keyStatus = archiveVerify.keyStatus ?? null
          result.keyNotice = archiveVerify.keyNotice ?? null
          result.warnings = archiveVerify.warnings
          for (const archiveIssue of archiveVerify.issues) {
            if (!issues.some((existing) => existing.code === archiveIssue.code && existing.detail === archiveIssue.detail)) issues.push(archiveIssue)
          }
          if (archiveVerify.manifestHash !== footer.manifestHash) {
            issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'manifest_hash_mismatch', 'Stream footer manifest hash does not match the manifest.'))
          }
          if (footer.keys.length > 0 && !footer.keys.some((key) => key.keyId === manifestSignature?.keyId)) {
            issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'manifest_key_mismatch', 'manifest_signer_missing', 'Manifest signer key is missing from the stream key history.'))
          }
          if (signerKey === null && manifestSignature) {
            // already reported by key chain, keep explicit for clarity
          }
        } catch (error) {
          if (error instanceof TaskArchiveIntegrityError) {
            for (const archiveIssue of error.issues) issues.push(archiveIssue)
          } else {
            issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'archive_verify_failed', `Reconstructed archive failed verification: ${error instanceof Error ? error.message : String(error)}`))
          }
        }
        // Import only when everything verified and requested; staging directory is sibling of target.
        if (options.importTo && issues.length === 0) {
          const targetDir = resolve(options.importTo)
          try {
            const exists = await open(targetDir, 'r').then(async (handle) => { await handle.close(); return true }).catch(() => false)
            if (exists && options.overwrite !== true) {
              issues.push(issue('TASK_ARCHIVE_STREAM_TARGET_EXISTS', 'corrupted_segment', 'target_exists', 'Import target already exists; pass overwrite to replace it.', 'archive-stream.bin'))
            } else {
              const stagingParent = dirname(targetDir)
              await mkdir(stagingParent, { recursive: true })
              const staging = join(stagingParent, `.stream-import-${basename(targetDir)}-${randomBytes(6).toString('hex')}`)
              await mkdir(staging, { recursive: true })
              try {
                for (const segment of footer.segments) {
                  await rename(join(tempArchive, segment.file), join(staging, segment.file))
                }
                await writeFile(join(staging, 'archive-manifest.json'), `${JSON.stringify(footer.manifest, null, 2)}\n`, { mode: 0o600 })
                const targetAnchorPath = taskArchiveTrustPaths(targetDir).anchorFile
                const anchor = footer.anchor ?? {
                  version: 1 as const, algorithm: 'Ed25519' as const, keyId: manifestSignature?.keyId ?? '',
                  publicKeyFingerprint: manifestSignature?.publicKeyFingerprint ?? '', manifestFile: 'archive-manifest.json',
                  manifestHash: footer.manifestHash, updatedAt: footer.createdAt, keys: footer.keys,
                }
                await mkdir(dirname(targetAnchorPath), { recursive: true })
                await writeFile(targetAnchorPath, `${JSON.stringify(anchor, null, 2)}\n`, { mode: 0o600 })
                let backup: string | null = null
                if (exists) {
                  backup = `${targetDir}.backup-${randomBytes(4).toString('hex')}`
                  await rename(targetDir, backup)
                }
                try {
                  await rename(staging, targetDir)
                } catch (error) {
                  if (backup) await rename(backup, targetDir).catch(() => undefined)
                  throw error
                }
                if (backup) await rm(backup, { recursive: true, force: true }).catch(() => undefined)
                result.imported = { imported: true, targetDir, files: footer.segments.length, bytes: result.bytes }
              } catch (error) {
                await rm(staging, { recursive: true, force: true }).catch(() => undefined)
                if (error instanceof TaskArchiveIntegrityError) issues.push(...error.issues)
                else issues.push(issue('TASK_ARCHIVE_STREAM_IMPORT_FAILED', 'corrupted_segment', 'import_failed', `Import failed: ${error instanceof Error ? error.message : String(error)}`))
              }
            }
          } catch (error) {
            issues.push(issue('TASK_ARCHIVE_STREAM_IMPORT_FAILED', 'corrupted_segment', 'import_prepare_failed', `Import preparation failed: ${error instanceof Error ? error.message : String(error)}`))
          }
        }
      }
    }
  } catch (error) {
    if (error instanceof TaskArchiveIntegrityError) issues.push(...error.issues)
    else if ((error as { streamCode?: string }).streamCode) {
      const streamCode = (error as { streamCode: string }).streamCode
      issues.push(issue(streamCode, 'corrupted_segment', (error as { detail?: string }).detail ?? 'stream_error', error instanceof Error ? error.message : String(error)))
    } else issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'stream_not_found' : 'stream_read_error', `Cannot read archive stream: ${error instanceof Error ? error.message : String(error)}`))
  } finally {
    if (handle) await handle.close().catch(() => undefined)
    await rm(workRoot, { recursive: true, force: true }).catch(() => undefined)
  }
  result.ok = issues.length === 0
  result.errorCodes = [...new Set(issues.map((entry) => entry.code))]
  return result
}

/** R542: import = verify with importTo; kept as a named alias for callers. */
export async function importTaskArchiveStream(
  streamPath: string,
  targetDir: string,
  options: TaskArchiveTrustOptions & {
    nowMs?: number
    overwrite?: boolean
    trustStore?: TaskArchiveTrustStore | string | null
    expectedKeyFingerprint?: string
    expectedKeyFingerprints?: string[]
  } = {},
): Promise<TaskArchiveStreamVerifyResult> {
  return verifyTaskArchiveStream(streamPath, { ...options, importTo: targetDir })
}

