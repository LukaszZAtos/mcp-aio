/**
 * R542: streaming task archive export/import. The stream is a framed binary
 * file: a magic line, JSON records (header/segment meta/footer) and raw segment
 * chunks. Segment bytes are never held in memory as base64 or as a whole file.
 * The footer carries the manifest, anchor, key rotation history, the package
 * signature and a running hash of every byte before the footer. Verification
 * buffers only one chunk, validates the stream hash, package signature, key
 * chain and trust store, and imports atomically through a staging directory.
 */
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto'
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
  encrypted?: boolean
  encryptionKeyId?: string | null
  envelope?: boolean
  envelopeRecipients?: string[]
  rotationPolicy?: TaskArchiveTrustRotationPolicy | null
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

export interface TaskArchiveEncryptionKey {
  id: string
  key: string
  validFrom?: string
  validUntil?: string | null
  retiredAt?: string | null
  status?: 'active' | 'previous' | 'retired'
}
export interface TaskArchiveTrustRotationPolicy {
  maxAgeDays?: number
  rotateAfterDays?: number
  graceDays?: number
  requireRotation?: boolean
  autoRotate?: boolean
  rotatedAt?: string | null
  nextRotationAt?: string | null
}
export interface TaskArchiveEnvelopeRecipient {
  id: string
  algorithm: 'AES-256-GCM'
  encryptedKey: string
  keyFingerprint?: string
}
export interface TaskArchiveTrustStore {
  version: 1
  fingerprints: string[]
  keyIds: string[]
  publicKeys: string[]
  source: string | null
  encryptionKeyId?: string | null
  encryptionKeys?: TaskArchiveEncryptionKey[]
  recipients?: TaskArchiveEncryptionKey[]
  rotationHistory?: Array<{ at: string; previousKeyId: string | null; activeKeyId: string; trigger: string; nextRotationAt: string | null }>
  rotationPolicy?: TaskArchiveTrustRotationPolicy | null
}

export interface TaskArchiveTrustStoreCheck {
  present: boolean
  valid: boolean
  trustedCount: number
  matched: boolean
  matchedKeyIds: string[]
  reason: string | null
  encryptionKeyId?: string | null
  encryptionKeyFound?: boolean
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
  encrypted?: boolean
  encryptionKeyId?: string | null
  envelope?: boolean
  envelopeRecipients?: string[]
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

export function normalizeTaskArchiveEncryptionKeyMaterial(raw: string): string | null {
  const text = raw.trim()
  if (/^[a-fA-F0-9]{64}$/.test(text)) return Buffer.from(text, 'hex').toString('base64')
  if (/^[A-Za-z0-9+/=_-]{42,44}$/.test(text)) {
    try {
      const buffer = Buffer.from(text.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
      if (buffer.length === 32) return buffer.toString('base64')
    } catch { /* invalid */ }
  }
  return null
}

function parseRotationPolicy(raw: unknown): { ok: true; policy: TaskArchiveTrustRotationPolicy | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, policy: null }
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'trust_store_rotation_policy_invalid' }
  const value = raw as Record<string, unknown>
  const policy: TaskArchiveTrustRotationPolicy = {}
  for (const field of ['maxAgeDays', 'rotateAfterDays', 'graceDays'] as const) {
    const v = value[field]
    if (v === undefined) continue
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 36500) return { ok: false, error: 'trust_store_rotation_policy_invalid' }
    policy[field] = v
  }
  if (value.requireRotation !== undefined) {
    if (typeof value.requireRotation !== 'boolean') return { ok: false, error: 'trust_store_rotation_policy_invalid' }
    policy.requireRotation = value.requireRotation
  }
  if (value.autoRotate !== undefined) {
    if (typeof value.autoRotate !== 'boolean') return { ok: false, error: 'trust_store_rotation_policy_invalid' }
    policy.autoRotate = value.autoRotate
  }
  for (const field of ['rotatedAt', 'nextRotationAt'] as const) {
    const v = value[field]
    if (v === undefined || v === null) continue
    if (typeof v !== 'string' || !Number.isFinite(Date.parse(v))) return { ok: false, error: 'trust_store_rotation_policy_invalid' }
    policy[field] = v
  }
  const maxAge = policy.maxAgeDays ?? policy.rotateAfterDays
  if (policy.requireRotation === true && !(maxAge && maxAge > 0)) return { ok: false, error: 'trust_store_rotation_policy_invalid' }
  return { ok: true, policy }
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
  // R543: AES-256-GCM encryption keys and rotation metadata.
  const encryptionKeys: TaskArchiveEncryptionKey[] = []
  const seenKeyIds = new Set<string>()
  const addEncryptionKey = (entry: unknown, fallbackId: string | null, status?: TaskArchiveEncryptionKey['status']): boolean => {
    let idRaw: string | null = fallbackId
    let keyRaw: unknown = entry
    let validFrom: string | undefined
    let validUntil: string | null | undefined
    let retiredAt: string | null | undefined
    let entryStatus = status
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const row = entry as Record<string, unknown>
      idRaw = typeof row.id === 'string' && row.id.trim() ? row.id.trim() : typeof row.keyId === 'string' && row.keyId.trim() ? row.keyId.trim() : fallbackId
      keyRaw = row.key ?? row.material ?? row.encryptionKey
      if (typeof row.validFrom === 'string') { if (!Number.isFinite(Date.parse(row.validFrom))) return false; validFrom = row.validFrom }
      if (row.validUntil === null) validUntil = null
      else if (typeof row.validUntil === 'string') { if (!Number.isFinite(Date.parse(row.validUntil))) return false; validUntil = row.validUntil }
      if (row.retiredAt === null) retiredAt = null
      else if (typeof row.retiredAt === 'string') { if (!Number.isFinite(Date.parse(row.retiredAt))) return false; retiredAt = row.retiredAt }
      if (row.status === 'active' || row.status === 'previous' || row.status === 'retired') entryStatus = row.status
    }
    if (typeof keyRaw !== 'string') return false
    const normalizedKey = normalizeTaskArchiveEncryptionKeyMaterial(keyRaw)
    if (!normalizedKey) return false
    if (!idRaw || !/^[A-Za-z0-9_.:-]{1,80}$/.test(idRaw) || seenKeyIds.has(idRaw)) return false
    seenKeyIds.add(idRaw)
    encryptionKeys.push({ id: idRaw, key: normalizedKey, ...(validFrom ? { validFrom } : {}), ...(validUntil !== undefined ? { validUntil } : {}), ...(retiredAt !== undefined ? { retiredAt } : {}), ...(entryStatus ? { status: entryStatus } : {}) })
    return true
  }
  const rawKeyId = typeof record.encryptionKeyId === 'string' && record.encryptionKeyId.trim() ? record.encryptionKeyId.trim()
    : typeof record.activeEncryptionKeyId === 'string' && record.activeEncryptionKeyId.trim() ? record.activeEncryptionKeyId.trim() : null
  if (rawKeyId && !/^[A-Za-z0-9_.:-]{1,80}$/.test(rawKeyId)) return { ok: false, error: 'trust_store_encryption_key_invalid' }
  for (const field of ['encryptionKey', 'previousEncryptionKeys', 'encryptionKeys'] as const) {
    const value = record[field]
    if (value === undefined) continue
    const isSingle = field === 'encryptionKey' && !Array.isArray(value)
    const list = isSingle ? [value] : value
    if (!Array.isArray(list)) return { ok: false, error: 'trust_store_encryption_key_invalid' }
    for (const entry of list) {
      const fallbackId = field === 'encryptionKey' ? (rawKeyId ?? 'trust-store-key') : typeof entry === 'string' || (entry && typeof entry === 'object' && !(entry as Record<string, unknown>).id && !(entry as Record<string, unknown>).keyId) ? null : null
      if (!addEncryptionKey(entry, fallbackId, field === 'previousEncryptionKeys' ? 'previous' : field === 'encryptionKey' ? 'active' : undefined)) return { ok: false, error: 'trust_store_encryption_key_invalid' }
    }
  }
  // R544: envelope recipients (each recipient key can unwrap the stream data key).
  const recipientIds = new Set<string>()
  for (const field of ['recipients', 'recipientKeys', 'envelopeRecipients'] as const) {
    const value = record[field]
    if (value === undefined) continue
    if (!Array.isArray(value)) return { ok: false, error: 'trust_store_recipients_invalid' }
    for (const entry of value) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const row = entry as Record<string, unknown>
        const rid = typeof row.id === 'string' && row.id.trim() ? row.id.trim() : typeof row.keyId === 'string' && row.keyId.trim() ? row.keyId.trim() : null
        const existing = rid ? encryptionKeys.find((key) => key.id === rid) : undefined
        if (existing) {
          const rawKey = row.key ?? row.material ?? row.encryptionKey
          const normalizedKey = typeof rawKey === 'string' ? normalizeTaskArchiveEncryptionKeyMaterial(rawKey) : null
          if (normalizedKey && existing.key === normalizedKey) { recipientIds.add(rid!); continue }
        }
      }
      const beforeCount = encryptionKeys.length
      if (!addEncryptionKey(entry, null, 'active')) return { ok: false, error: 'trust_store_recipients_invalid' }
      if (encryptionKeys.length > beforeCount) recipientIds.add(encryptionKeys[encryptionKeys.length - 1]!.id)
    }
  }
  const policyParsed = parseRotationPolicy(record.rotationPolicy ?? record.keyRotationPolicy)
  if (!policyParsed.ok) return { ok: false, error: policyParsed.error }
  const rotationPolicy = policyParsed.policy
  const resolvedActiveKeyId = rawKeyId ?? encryptionKeys.find((key) => key.status === 'active' && (!key.retiredAt || key.status === 'active'))?.id ?? encryptionKeys.find((key) => key.status === 'active')?.id ?? null
  if (resolvedActiveKeyId && !encryptionKeys.some((key) => key.id === resolvedActiveKeyId)) return { ok: false, error: 'trust_store_encryption_key_not_found' }
  if (fingerprints.size === 0 && keyIds.size === 0 && publicKeys.size === 0 && encryptionKeys.length === 0) return { ok: false, error: 'trust_store_empty' }
  for (const pem of publicKeys) {
    try { taskArchivePublicKeyIdentity(pem) } catch { return { ok: false, error: 'trust_store_public_key_invalid' } }
  }
  const rawRecipients = Array.isArray(record.recipients) || Array.isArray(record.recipientKeys) || Array.isArray(record.envelopeRecipients)
  const recipients = rawRecipients ? encryptionKeys.filter((key) => recipientIds.has(key.id) && key.status !== 'previous' && key.status !== 'retired').map((key) => ({ ...key })) : undefined
  const rotationHistory = Array.isArray(record.rotationHistory)
    ? record.rotationHistory.filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry)).slice(-50).map((entry) => ({
      at: typeof entry.at === 'string' ? entry.at : '', previousKeyId: typeof entry.previousKeyId === 'string' ? entry.previousKeyId : null,
      activeKeyId: typeof entry.activeKeyId === 'string' ? entry.activeKeyId : '', trigger: typeof entry.trigger === 'string' ? entry.trigger : 'manual',
      nextRotationAt: typeof entry.nextRotationAt === 'string' ? entry.nextRotationAt : null,
    })).filter((entry) => entry.at && entry.activeKeyId)
    : undefined
  return { ok: true, store: { version: 1, fingerprints: [...fingerprints], keyIds: [...keyIds], publicKeys: [...publicKeys], source, ...(resolvedActiveKeyId ? { encryptionKeyId: resolvedActiveKeyId } : {}), ...(encryptionKeys.length > 0 ? { encryptionKeys } : {}), ...(recipients && recipients.length > 0 ? { recipients } : {}), ...(rotationHistory && rotationHistory.length > 0 ? { rotationHistory } : {}), ...(rotationPolicy ? { rotationPolicy } : {}) } }
}

export function resolveTaskArchiveTrustStoreEncryptionKey(store: TaskArchiveTrustStore, options: { keyId?: string | null; nowMs?: number; purpose?: 'encrypt' | 'decrypt' } = {}): { ok: true; keyId: string; key: Buffer } | { ok: false; code: string; reason: string } {
  const keys = store.encryptionKeys ?? []
  const nowMs = options.nowMs ?? Date.now()
  if (keys.length === 0) return { ok: false, code: 'TASK_ARCHIVE_TRUST_STORE_ENCRYPTION_KEY_MISSING', reason: 'encryption_key_missing' }
  const keyId = options.keyId ?? store.encryptionKeyId ?? null
  const key = keyId ? keys.find((entry) => entry.id === keyId) : keys.find((entry) => entry.status !== 'previous' && entry.status !== 'retired') ?? keys[0]
  if (!key) return { ok: false, code: 'TASK_ARCHIVE_TRUST_STORE_ENCRYPTION_KEY_UNKNOWN', reason: 'encryption_key_not_found' }
  if (options.purpose === 'encrypt') {
    if (key.status === 'retired' || key.status === 'previous' || key.retiredAt) return { ok: false, code: 'TASK_ARCHIVE_TRUST_STORE_KEY_RETIRED', reason: 'encryption_key_retired' }
    if (key.validUntil && nowMs > Date.parse(key.validUntil)) return { ok: false, code: 'TASK_ARCHIVE_TRUST_STORE_KEY_EXPIRED', reason: 'encryption_key_expired' }
    if (key.validFrom && nowMs < Date.parse(key.validFrom)) return { ok: false, code: 'TASK_ARCHIVE_TRUST_STORE_KEY_NOT_YET_VALID', reason: 'encryption_key_not_yet_valid' }
  } else {
    const graceDays = store.rotationPolicy?.graceDays ?? 7
    const graceMs = graceDays * 86_400_000
    if (key.validFrom && nowMs < Date.parse(key.validFrom)) return { ok: false, code: 'TASK_ARCHIVE_TRUST_STORE_KEY_NOT_YET_VALID', reason: 'encryption_key_not_yet_valid' }
    const end = key.validUntil ? Date.parse(key.validUntil) : (key.retiredAt ? Date.parse(key.retiredAt) : null)
    if (end !== null && nowMs > end + graceMs) return { ok: false, code: 'TASK_ARCHIVE_TRUST_STORE_KEY_EXPIRED', reason: 'encryption_key_expired' }
  }
  return { ok: true, keyId: key.id, key: Buffer.from(key.key, 'base64') }
}

export function checkTaskArchiveTrustStoreRotation(store: TaskArchiveTrustStore, nowMs: number = Date.now()): { ok: boolean; due: boolean; code: string | null; activeKeyId: string | null; ageDays: number | null; nextRotationAt: string | null; reason: string | null } {
  const policy = store.rotationPolicy ?? null
  const keyId = store.encryptionKeyId ?? store.encryptionKeys?.[0]?.id ?? null
  const key = store.encryptionKeys?.find((entry) => entry.id === keyId) ?? null
  const rotatedAt = policy?.rotatedAt ?? key?.validFrom ?? null
  const ageMs = rotatedAt && Number.isFinite(Date.parse(rotatedAt)) ? Math.max(0, nowMs - Date.parse(rotatedAt)) : null
  const ageDays = ageMs === null ? null : Math.round((ageMs / 86_400_000) * 100) / 100
  const maxAgeDays = policy?.maxAgeDays ?? policy?.rotateAfterDays ?? null
  const nextMs = rotatedAt && maxAgeDays ? Date.parse(rotatedAt) + maxAgeDays * 86_400_000 : policy?.nextRotationAt ? Date.parse(policy.nextRotationAt) : Number.NaN
  const nextRotationAt = Number.isFinite(nextMs) ? new Date(nextMs).toISOString() : null
  const due = maxAgeDays !== null && ageDays !== null && ageDays >= maxAgeDays
  const error = policy?.requireRotation === true && due
  return { ok: !error, due, code: error ? 'TASK_ARCHIVE_TRUST_STORE_ROTATION_REQUIRED' : null, activeKeyId: keyId, ageDays, nextRotationAt, reason: error ? 'rotation_required' : due ? 'rotation_due' : null }
}

export function rotateTaskArchiveTrustStoreKey(input: unknown, options: { nowMs?: number; newKeyId?: string; newKey?: string; trigger?: string } = {}): { ok: true; store: TaskArchiveTrustStore; rotatedAt: string; previousKeyId: string | null; activeKeyId: string; nextRotationAt: string | null } | { ok: false; error: string } {
  const normalized = normalizeTrustStoreInternal(input, (input as { source?: string } | null)?.source ?? null)
  if (!normalized.ok) return normalized
  const store = normalized.store
  const nowMs = options.nowMs ?? Date.now()
  const activeId = store.encryptionKeyId ?? store.encryptionKeys?.[0]?.id
  if (!activeId) return { ok: false, error: 'trust_store_encryption_key_missing' }
  const rotatedAt = new Date(nowMs).toISOString()
  const newKeyId = options.newKeyId?.trim() || `key-${rotatedAt.slice(0, 10)}-${Math.random().toString(36).slice(2, 8)}`
  if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(newKeyId) || (store.encryptionKeys ?? []).some((key) => key.id === newKeyId)) return { ok: false, error: 'trust_store_encryption_key_invalid' }
  const materialRaw = options.newKey ?? randomBytes(32).toString('base64')
  const material = normalizeTaskArchiveEncryptionKeyMaterial(materialRaw)
  if (!material) return { ok: false, error: 'trust_store_encryption_key_invalid' }
  const keys = (store.encryptionKeys ?? []).map((key) => key.id === activeId ? { ...key, status: 'previous' as const, retiredAt: rotatedAt, validUntil: key.validUntil ?? rotatedAt } : key)
  keys.push({ id: newKeyId, key: material, status: 'active', validFrom: rotatedAt, validUntil: null, retiredAt: null })
  const policy = store.rotationPolicy ?? null
  const maxAgeDays = policy?.maxAgeDays ?? policy?.rotateAfterDays ?? null
  const nextRotationAt = maxAgeDays ? new Date(nowMs + maxAgeDays * 86_400_000).toISOString() : null
  const rotationPolicy: TaskArchiveTrustRotationPolicy | null = policy || nextRotationAt ? { ...(policy ?? {}), rotatedAt, ...(nextRotationAt ? { nextRotationAt } : {}) } : null
  const { source: _source, ...persistBase } = store as TaskArchiveTrustStore & Record<string, unknown>
  const rotationHistory = [...(store.rotationHistory ?? []), { at: rotatedAt, previousKeyId: activeId, activeKeyId: newKeyId, trigger: options.trigger ?? 'manual', nextRotationAt }].slice(-50)
  const recipients = store.recipients && store.recipients.length > 0 ? keys.filter((key) => key.status !== 'previous' && key.status !== 'retired') : undefined
  const out: TaskArchiveTrustStore = { ...persistBase, version: 1, fingerprints: store.fingerprints, keyIds: store.keyIds, publicKeys: store.publicKeys, source: store.source, encryptionKeyId: newKeyId, encryptionKeys: keys, ...(recipients && recipients.length > 0 ? { recipients } : {}), rotationHistory, ...(rotationPolicy ? { rotationPolicy } : {}) }
  return { ok: true, store: out, rotatedAt, previousKeyId: activeId, activeKeyId: newKeyId, nextRotationAt }
}

// R544: envelope encryption helpers (data key wrapped for each recipient) and scheduled rotation.
export function wrapTaskArchiveEnvelopeDataKey(dataKey: Buffer, recipientKey: Buffer, recipientId: string): TaskArchiveEnvelopeRecipient {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', recipientKey, iv)
  cipher.setAAD(Buffer.from(`${TASK_ARCHIVE_STREAM_KIND}:envelope:v1`))
  const ciphertext = Buffer.concat([cipher.update(dataKey), cipher.final()])
  const tag = cipher.getAuthTag()
  return { id: recipientId, algorithm: 'AES-256-GCM', encryptedKey: Buffer.concat([iv, tag, ciphertext]).toString('base64'), keyFingerprint: createHash('sha256').update(recipientKey).digest('hex').slice(0, 16) }
}

export function unwrapTaskArchiveEnvelopeDataKey(encryptedKey: string, recipientKey: Buffer): Buffer | null {
  try {
    const raw = Buffer.from(encryptedKey, 'base64')
    if (raw.length !== 12 + 16 + 32) return null
    const decipher = createDecipheriv('aes-256-gcm', recipientKey, raw.subarray(0, 12))
    decipher.setAAD(Buffer.from(`${TASK_ARCHIVE_STREAM_KIND}:envelope:v1`))
    decipher.setAuthTag(raw.subarray(12, 28))
    const dataKey = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()])
    return dataKey.length === 32 ? dataKey : null
  } catch { return null }
}

export function resolveTaskArchiveEnvelopeKey(header: Record<string, unknown>, trustStore: TaskArchiveTrustStore | null, options: { keyId?: string | null; externalKey?: Buffer | null } = {}): { ok: true; keyId: string; recipientId: string; key: Buffer } | { ok: false; code: string; reason: string } {
  const envelope = header.envelope && typeof header.envelope === 'object' && !Array.isArray(header.envelope) ? header.envelope as Record<string, unknown> : null
  if (!envelope || envelope.cipher !== 'AES-256-GCM' || !Array.isArray(envelope.recipients)) return { ok: false, code: 'TASK_ARCHIVE_STREAM_CORRUPTED', reason: 'invalid_envelope_header' }
  const recipients = envelope.recipients.filter((entry): entry is TaskArchiveEnvelopeRecipient => Boolean(entry) && typeof entry === 'object' && typeof (entry as Record<string, unknown>).id === 'string' && typeof (entry as Record<string, unknown>).encryptedKey === 'string')
  if (recipients.length === 0) return { ok: false, code: 'TASK_ARCHIVE_STREAM_CORRUPTED', reason: 'invalid_envelope_header' }
  const stored = [...(trustStore?.recipients ?? []), ...(trustStore?.encryptionKeys ?? [])]
  const seen = new Set<string>()
  const candidates: Array<{ id: string; key: Buffer }> = []
  for (const entry of stored) {
    if (seen.has(entry.id)) continue
    seen.add(entry.id)
    candidates.push({ id: entry.id, key: Buffer.from(entry.key, 'base64') })
  }
  const requested = options.keyId?.trim() || null
  if (options.externalKey) candidates.unshift({ id: requested ?? 'inline', key: options.externalKey })
  const ordered = requested ? [...candidates.filter((entry) => entry.id === requested), ...candidates.filter((entry) => entry.id !== requested)] : candidates
  if (ordered.length === 0) return { ok: false, code: 'TASK_ARCHIVE_TRUST_STORE_ENCRYPTION_KEY_MISSING', reason: 'encryption_key_missing' }
  for (const candidate of ordered) {
    for (const recipient of recipients) {
      const dataKey = unwrapTaskArchiveEnvelopeDataKey(recipient.encryptedKey, candidate.key)
      if (dataKey) return { ok: true, keyId: requested ?? 'envelope', recipientId: candidate.id, key: dataKey }
    }
  }
  return { ok: false, code: 'TASK_ARCHIVE_ENVELOPE_RECIPIENT_UNAUTHORIZED', reason: 'envelope_recipient_unauthorized' }
}

export async function autoRotateTaskArchiveTrustStoreKey(input: unknown, options: { nowMs?: number; force?: boolean; newKeyId?: string; newKey?: string } = {}): Promise<{ ok: true; rotated: boolean; store: TaskArchiveTrustStore; rotatedAt: string | null; previousKeyId: string | null; activeKeyId: string | null; nextRotationAt: string | null; check: ReturnType<typeof checkTaskArchiveTrustStoreRotation>; audit: { event: string; trigger: string; previousKeyId: string | null; activeKeyId: string | null; rotatedAt: string | null; nextRotationAt: string | null } | null } | { ok: false; error: string }> {
  const normalized = normalizeTrustStoreInternal(input, (input as { source?: string } | null)?.source ?? null)
  if (!normalized.ok) return normalized
  const store = normalized.store
  const nowMs = options.nowMs ?? Date.now()
  const check = checkTaskArchiveTrustStoreRotation(store, nowMs)
  const policy = store.rotationPolicy ?? null
  const autoEnabled = policy?.autoRotate !== false
  const hasSchedule = Boolean(policy?.maxAgeDays ?? policy?.rotateAfterDays ?? policy?.nextRotationAt)
  const due = check.due || (policy?.nextRotationAt ? Date.parse(policy.nextRotationAt) <= nowMs : false)
  if (!options.force && !(autoEnabled && hasSchedule && due)) {
    return { ok: true, rotated: false, store, rotatedAt: policy?.rotatedAt ?? null, previousKeyId: null, activeKeyId: check.activeKeyId, nextRotationAt: check.nextRotationAt, check, audit: null }
  }
  if (!options.force && !autoEnabled) {
    return { ok: true, rotated: false, store, rotatedAt: policy?.rotatedAt ?? null, previousKeyId: null, activeKeyId: check.activeKeyId, nextRotationAt: check.nextRotationAt, check, audit: null }
  }
  const rotated = rotateTaskArchiveTrustStoreKey(store, { nowMs, ...(options.newKeyId ? { newKeyId: options.newKeyId } : {}), ...(options.newKey ? { newKey: options.newKey } : {}), trigger: 'schedule' })
  if (!rotated.ok) return rotated
  const audit = { event: 'observability.task-archive.trust-store.auto_rotated', trigger: options.force ? 'manual' : 'schedule', previousKeyId: rotated.previousKeyId, activeKeyId: rotated.activeKeyId, rotatedAt: rotated.rotatedAt, nextRotationAt: rotated.nextRotationAt }
  return { ok: true, rotated: true, store: rotated.store, rotatedAt: rotated.rotatedAt, previousKeyId: rotated.previousKeyId, activeKeyId: rotated.activeKeyId, nextRotationAt: rotated.nextRotationAt, check, audit }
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
  options: TaskArchiveTrustOptions & {
    nowMs?: number
    chunkBytes?: number
    encrypt?: boolean
    envelope?: boolean
    encryptionKeyId?: string
    encryptionKey?: string
    trustStore?: TaskArchiveTrustStore | string | null
  } = {},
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
  let encryption: { keyId: string; key: Buffer } | null = null
  let loadedTrustStore: TaskArchiveTrustStore | null = null
  if (options.trustStore) {
    if (typeof options.trustStore === 'string') {
      const loaded = await loadTaskArchiveTrustStore(options.trustStore)
      if (!loaded.ok) throw new TaskArchiveIntegrityError([issue('TASK_ARCHIVE_TRUST_STORE_INVALID', 'key_chain_invalid', loaded.error, `Trust store is invalid: ${loaded.error}`)])
      loadedTrustStore = loaded.store
    } else {
      const normalized = normalizeTaskArchiveTrustStore(options.trustStore, options.trustStore.source ?? null)
      if (!normalized.ok) throw new TaskArchiveIntegrityError([issue('TASK_ARCHIVE_TRUST_STORE_INVALID', 'key_chain_invalid', normalized.error, `Trust store is invalid: ${normalized.error}`)])
      loadedTrustStore = normalized.store
    }
  }
  const envelopeKeys = loadedTrustStore?.recipients && loadedTrustStore.recipients.length > 0 ? loadedTrustStore.recipients : null
  const wantEnvelope = options.envelope === true || (options.envelope !== false && envelopeKeys !== null)
  const wantEncrypt = wantEnvelope || options.encrypt === true || (options.encrypt !== false && options.trustStore !== undefined && options.trustStore !== null && Boolean(loadedTrustStore?.encryptionKeys?.length))
  let envelopeHeader: { cipher: 'AES-256-GCM'; keyId: 'envelope'; recipients: TaskArchiveEnvelopeRecipient[] } | null = null
  let envelopeRecipientIds: string[] | undefined
  if (wantEnvelope) {
    if (!envelopeKeys || envelopeKeys.length === 0) throw new TaskArchiveIntegrityError([issue('TASK_ARCHIVE_ENVELOPE_RECIPIENTS_MISSING', 'key_chain_invalid', 'envelope_recipients_missing', 'Envelope encryption requires at least one recipient key in the trust store.')])
    const dataKey = randomBytes(32)
    const recipients = envelopeKeys.filter((key) => key.status !== 'previous' && key.status !== 'retired' && !key.retiredAt).map((key) => wrapTaskArchiveEnvelopeDataKey(dataKey, Buffer.from(key.key, 'base64'), key.id))
    if (recipients.length === 0) throw new TaskArchiveIntegrityError([issue('TASK_ARCHIVE_ENVELOPE_RECIPIENTS_MISSING', 'key_chain_invalid', 'envelope_recipients_missing', 'Envelope encryption requires at least one active recipient key in the trust store.')])
    envelopeHeader = { cipher: 'AES-256-GCM', keyId: 'envelope', recipients }
    envelopeRecipientIds = recipients.map((entry) => entry.id)
    encryption = { keyId: 'envelope', key: dataKey }
  } else if (wantEncrypt) {
    let resolved: ReturnType<typeof resolveTaskArchiveTrustStoreEncryptionKey> | null = null
    if (options.encryptionKey) {
      const material = normalizeTaskArchiveEncryptionKeyMaterial(options.encryptionKey)
      if (!material) throw new TaskArchiveIntegrityError([issue('TASK_ARCHIVE_TRUST_STORE_ENCRYPTION_KEY_INVALID', 'key_chain_invalid', 'encryption_key_invalid', 'Encryption key is not a 32-byte AES key (base64 or hex).')])
      resolved = { ok: true, keyId: options.encryptionKeyId ?? 'inline-encryption-key', key: Buffer.from(material, 'base64') }
    } else if (loadedTrustStore) {
      resolved = resolveTaskArchiveTrustStoreEncryptionKey(loadedTrustStore, { keyId: options.encryptionKeyId ?? null, nowMs: options.nowMs ?? Date.now(), purpose: 'encrypt' })
      if (resolved.ok) {
        const rotation = checkTaskArchiveTrustStoreRotation(loadedTrustStore, options.nowMs ?? Date.now())
        if (loadedTrustStore.rotationPolicy?.requireRotation === true && rotation.due) {
          throw new TaskArchiveIntegrityError([issue('TASK_ARCHIVE_TRUST_STORE_ROTATION_REQUIRED', 'key_chain_invalid', 'rotation_required', 'Trust store encryption key rotation is required by policy; rotate the key before export.')])
        }
      }
    }
    if (!resolved || !resolved.ok) {
      const code = resolved ? resolved.code : 'TASK_ARCHIVE_TRUST_STORE_ENCRYPTION_KEY_MISSING'
      const reason = resolved && !resolved.ok ? resolved.reason : 'encryption_key_missing'
      throw new TaskArchiveIntegrityError([issue(code, 'key_chain_invalid', reason, 'Encrypted export requires an AES-256-GCM key from the trust store.')])
    }
    encryption = { keyId: resolved.keyId, key: resolved.key }
  }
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
    const header = Buffer.from(JSON.stringify({
      type: 'header', version: TASK_ARCHIVE_STREAM_VERSION, kind: TASK_ARCHIVE_STREAM_KIND, archiveName: basename(resolvedDir), createdAt,
      ...(encryption ? { encrypted: true, cipher: 'AES-256-GCM', encryptionKeyId: encryption.keyId, rotationPolicy: loadedTrustStore?.rotationPolicy ?? null, ...(envelopeHeader ? { envelope: envelopeHeader } : {}) } : {}),
    }), 'utf8')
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
          if (encryption) {
            const iv = randomBytes(12)
            const cipher = createCipheriv('aes-256-gcm', encryption.key, iv)
            cipher.setAAD(Buffer.from(`${TASK_ARCHIVE_STREAM_KIND}:data:v1`))
            const ciphertext = Buffer.concat([cipher.update(chunk), cipher.final()])
            await writeTracked('D', Buffer.concat([iv, cipher.getAuthTag(), ciphertext]))
          } else {
            await writeTracked('D', chunk)
          }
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
      encrypted: encryption !== null,
      ...(envelopeRecipientIds ? { envelope: true, envelopeRecipients: envelopeRecipientIds } : {}),
      encryptionKeyId: encryption?.keyId ?? null,
      rotationPolicy: loadedTrustStore?.rotationPolicy ?? null,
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
    encrypted: false,
    encryptionKeyId: null,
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
      let streamEncryption: { keyId: string; key: Buffer } | null = null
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
              if (obj.encrypted === true || obj.cipher !== undefined) {
                result.encrypted = true
                const keyId = typeof obj.encryptionKeyId === 'string' ? obj.encryptionKeyId : null
                result.encryptionKeyId = keyId
                if (obj.cipher !== 'AES-256-GCM' || !keyId) {
                  issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'invalid_encryption_header', 'Stream encryption header is invalid or unsupported.'))
                  break
                }
                if (!trustStore) {
                  issues.push(issue('TASK_ARCHIVE_TRUST_STORE_ENCRYPTION_KEY_MISSING', 'key_chain_invalid', 'encryption_key_missing', 'Encrypted stream requires a trust store with an AES-256-GCM encryption key.'))
                  break
                }
                if (obj.envelope && typeof obj.envelope === 'object' && !Array.isArray(obj.envelope)) {
                  const resolvedEnvelope = resolveTaskArchiveEnvelopeKey(obj, trustStore, { keyId })
                  if (!resolvedEnvelope.ok) {
                    issues.push(issue(resolvedEnvelope.code, 'key_chain_invalid', resolvedEnvelope.reason, 'Trust store recipient key cannot unwrap the envelope data key.'))
                    break
                  }
                  const rotation = checkTaskArchiveTrustStoreRotation(trustStore, options.nowMs ?? Date.now())
                  if (trustStore.rotationPolicy?.requireRotation === true && rotation.due) {
                    issues.push(issue('TASK_ARCHIVE_TRUST_STORE_ROTATION_REQUIRED', 'key_chain_invalid', 'rotation_required', 'Trust store encryption key rotation is required by policy.'))
                    break
                  }
                  result.envelope = true
                  result.envelopeRecipients = (obj.envelope as { recipients?: Array<{ id?: string }> }).recipients?.map((entry) => String(entry.id ?? '')) ?? []
                  streamEncryption = { keyId: resolvedEnvelope.keyId, key: resolvedEnvelope.key }
                } else {
                  const resolved = resolveTaskArchiveTrustStoreEncryptionKey(trustStore, { keyId, nowMs: options.nowMs ?? Date.now(), purpose: 'decrypt' })
                  if (!resolved.ok) {
                    issues.push(issue(resolved.code, 'key_chain_invalid', resolved.reason, 'Trust store encryption key cannot decrypt this stream.'))
                    break
                  }
                  const rotation = checkTaskArchiveTrustStoreRotation(trustStore, options.nowMs ?? Date.now())
                  if (trustStore.rotationPolicy?.requireRotation === true && rotation.due) {
                    issues.push(issue('TASK_ARCHIVE_TRUST_STORE_ROTATION_REQUIRED', 'key_chain_invalid', 'rotation_required', 'Trust store encryption key rotation is required by policy.'))
                    break
                  }
                  streamEncryption = { keyId: resolved.keyId, key: resolved.key }
                }
              }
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
            let chunk = record.payload
            if (streamEncryption) {
              if (chunk.length < 28) {
                issues.push(issue('TASK_ARCHIVE_STREAM_DECRYPT_FAILED', 'corrupted_segment', 'encrypted_chunk_truncated', 'Encrypted stream chunk is truncated or the encryption key is wrong.', currentSegment.meta.file))
                break
              }
              try {
                const iv = chunk.subarray(0, 12)
                const tag = chunk.subarray(12, 28)
                const decipher = createDecipheriv('aes-256-gcm', streamEncryption.key, iv)
                decipher.setAAD(Buffer.from(`${TASK_ARCHIVE_STREAM_KIND}:data:v1`))
                decipher.setAuthTag(tag)
                chunk = Buffer.concat([decipher.update(chunk.subarray(28)), decipher.final()])
              } catch {
                issues.push(issue('TASK_ARCHIVE_STREAM_DECRYPT_FAILED', 'corrupted_segment', 'decrypt_failed', 'Encrypted stream chunk failed AES-256-GCM authentication; the key is wrong or data changed.', currentSegment.meta.file))
                break
              }
            }
            await writeHandle.write(chunk)
            currentSegment.hash.update(chunk)
            currentSegment.actualBytes += chunk.length
            result.bytes += chunk.length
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
          result.trustStore = { present: true, valid: true, trustedCount: result.trustStore.trustedCount, matched, matchedKeyIds, reason: matched ? null : 'signer_not_trusted', ...(result.encryptionKeyId ? { encryptionKeyId: result.encryptionKeyId, encryptionKeyFound: Boolean(streamEncryption) } : {}) }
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


// R543: resumable import + encrypted stream verification.
interface ResumableSha256State { h: number[]; buffer: number[]; total: number }
const RESUME_SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]
function resumableSha256Init(): ResumableSha256State {
  return { h: [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], buffer: [], total: 0 }
}
function resumableSha256Block(state: ResumableSha256State, block: number[] | Uint8Array): void {
  const w = new Uint32Array(64)
  for (let i = 0; i < 16; i += 1) w[i] = ((block[i * 4]! << 24) | (block[i * 4 + 1]! << 16) | (block[i * 4 + 2]! << 8) | block[i * 4 + 3]!) >>> 0
  for (let i = 16; i < 64; i += 1) {
    const s0 = ((w[i - 15]! >>> 7) | (w[i - 15]! << 25)) ^ ((w[i - 15]! >>> 18) | (w[i - 15]! << 14)) ^ (w[i - 15]! >>> 3)
    const s1 = ((w[i - 2]! >>> 17) | (w[i - 2]! << 15)) ^ ((w[i - 2]! >>> 19) | (w[i - 2]! << 13)) ^ (w[i - 2]! >>> 10)
    w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0
  }
  let a = state.h[0]!, b = state.h[1]!, c = state.h[2]!, d = state.h[3]!, e = state.h[4]!, f = state.h[5]!, g = state.h[6]!, h = state.h[7]!
  for (let i = 0; i < 64; i += 1) {
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
    const ch = (e & f) ^ (~e & g)
    const temp1 = (h + S1 + ch + RESUME_SHA256_K[i]! + w[i]!) >>> 0
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
    const maj = (a & b) ^ (a & c) ^ (b & c)
    const temp2 = (S0 + maj) >>> 0
    h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0
  }
  state.h[0] = (state.h[0]! + a) >>> 0; state.h[1] = (state.h[1]! + b) >>> 0; state.h[2] = (state.h[2]! + c) >>> 0; state.h[3] = (state.h[3]! + d) >>> 0
  state.h[4] = (state.h[4]! + e) >>> 0; state.h[5] = (state.h[5]! + f) >>> 0; state.h[6] = (state.h[6]! + g) >>> 0; state.h[7] = (state.h[7]! + h) >>> 0
}
function resumableSha256Update(state: ResumableSha256State, data: Uint8Array): ResumableSha256State {
  state.total += data.length
  for (let i = 0; i < data.length; i += 1) state.buffer.push(data[i]!)
  while (state.buffer.length >= 64) {
    resumableSha256Block(state, state.buffer.splice(0, 64))
  }
  return state
}
function resumableSha256Digest(state: ResumableSha256State): string {
  const clone: ResumableSha256State = { h: [...state.h], buffer: [...state.buffer], total: state.total }
  const total = clone.total
  const padded = [...clone.buffer, 0x80]
  while (padded.length % 64 !== 56) padded.push(0)
  const high = Math.floor(total / 0x20000000) >>> 0
  const low = (total << 3) >>> 0
  padded.push((high >>> 24) & 0xff, (high >>> 16) & 0xff, (high >>> 8) & 0xff, high & 0xff, (low >>> 24) & 0xff, (low >>> 16) & 0xff, (low >>> 8) & 0xff, low & 0xff)
  for (let i = 0; i < padded.length; i += 64) resumableSha256Block(clone, padded.slice(i, i + 64))
  return clone.h.map((value) => (value >>> 0).toString(16).padStart(8, '0')).join('')
}

export interface TaskArchiveStreamImportOptions extends TaskArchiveTrustOptions {
  nowMs?: number
  overwrite?: boolean
  trustStore?: TaskArchiveTrustStore | string | null
  expectedKeyFingerprint?: string
  expectedKeyFingerprints?: string[]
  resume?: boolean
  checkpointFile?: string
  simulateInterruptAfterBytes?: number
}
export interface TaskArchiveStreamImportResult extends TaskArchiveStreamVerifyResult {
  resumed: boolean
  resumedFromOffset: number
  nextOffset: number
  bytesReadFromStream: number
  interrupted?: boolean
  checkpointFile?: string | null
  progress?: { offset: number; bytesRead: number; streamBytes: number; percent: number; segmentsCompleted: number; segmentsTotal: number }
}

interface ResumeCheckpoint {
  version: 1
  streamPath: string
  targetDir: string
  offset: number
  header: Record<string, unknown>
  encryptionKeyId: string | null
  hashState: ResumableSha256State
  currentSegment: { meta: TaskArchiveStreamSegmentMeta; actualBytes: number } | null
  completed: TaskArchiveStreamSegmentMeta[]
  resultSegments?: Array<{ file: string; declaredBytes: number; actualBytes: number; sha256: string; ok: boolean }>
  bytes: number
}

async function readFrameAt(handle: Awaited<ReturnType<typeof open>>, position: number, maxBytes: number): Promise<{ type: 'J' | 'D'; payload: Buffer; frame: Buffer; next: number } | null> {
  const header = Buffer.allocUnsafe(5)
  const headRead = await handle.read(header, 0, 5, position)
  if (headRead.bytesRead === 0) return null
  if (headRead.bytesRead < 5) throw Object.assign(new Error('truncated record header'), { streamCode: 'TASK_ARCHIVE_STREAM_TRUNCATED', detail: 'truncated_record' })
  const length = header.readUInt32BE(0)
  const typeByte = header.readUInt8(4)
  if (typeByte !== 0x4a && typeByte !== 0x44) throw Object.assign(new Error('bad record type'), { streamCode: 'TASK_ARCHIVE_STREAM_CORRUPTED', detail: 'invalid_record_type' })
  if (length > maxBytes) throw Object.assign(new Error('record too large'), { streamCode: 'TASK_ARCHIVE_STREAM_CORRUPTED', detail: 'record_too_large' })
  const payload = Buffer.allocUnsafe(length)
  let got = 0
  while (got < length) {
    const read = await handle.read(payload, got, length - got, position + 5 + got)
    if (read.bytesRead === 0) throw Object.assign(new Error('truncated record'), { streamCode: 'TASK_ARCHIVE_STREAM_TRUNCATED', detail: 'truncated_record' })
    got += read.bytesRead
  }
  return { type: typeByte === 0x4a ? 'J' : 'D', payload, frame: Buffer.concat([header, payload]), next: position + 5 + length }
}

export async function importTaskArchiveStreamResumable(
  streamPath: string,
  targetDir: string,
  options: TaskArchiveStreamImportOptions = {},
): Promise<TaskArchiveStreamImportResult> {
  const resolvedStream = resolve(streamPath)
  const resolvedTarget = resolve(targetDir)
  const nowMs = options.nowMs ?? Date.now()
  const issues: TaskArchiveIntegrityIssue[] = []
  const result: TaskArchiveStreamImportResult = {
    ok: false, format: `${TASK_ARCHIVE_STREAM_KIND}.v1`, archiveName: null, createdAt: null, files: 0, bytes: 0,
    streamBytes: 0, streamHash: null, expectedStreamHash: null, manifestHash: null, signed: false, keyId: null,
    keyStatus: null, keyNotice: null, warnings: [], packageSignatureValid: false,
    packageSignature: { present: false, valid: false, keyId: null, signedAt: null, contentHash: null, reason: null },
    keyChain: { valid: false, activeKeyId: null, keyCount: 0, keys: [], issues: [] },
    trustStore: { present: false, valid: true, trustedCount: 0, matched: false, matchedKeyIds: [], reason: null },
    segments: [], imported: null, encrypted: false, encryptionKeyId: null, issues, errorCodes: [],
    resumed: false, resumedFromOffset: 0, nextOffset: 0, bytesReadFromStream: 0, checkpointFile: null,
  }
  let trustStore: TaskArchiveTrustStore | null = null
  if (options.trustStore) {
    let loaded: { ok: true; store: TaskArchiveTrustStore } | { ok: false; error: string }
    if (typeof options.trustStore === 'string') loaded = await loadTaskArchiveTrustStore(options.trustStore)
    else {
      const normalized = normalizeTaskArchiveTrustStore(options.trustStore, options.trustStore.source ?? null)
      loaded = normalized.ok ? normalized : { ok: false, error: normalized.error }
    }
    if (!loaded.ok) {
      result.trustStore = { present: true, valid: false, trustedCount: 0, matched: false, matchedKeyIds: [], reason: loaded.error }
      issues.push(issue('TASK_ARCHIVE_TRUST_STORE_INVALID', 'key_chain_invalid', loaded.error, `Trust store is invalid: ${loaded.error}`))
    } else {
      trustStore = loaded.store
      result.trustStore = { present: true, valid: true, trustedCount: trustStore.fingerprints.length + trustStore.keyIds.length + trustStore.publicKeys.length + (trustStore.encryptionKeys?.length ?? 0), matched: false, matchedKeyIds: [], reason: null }
    }
  }
  const rootName = `.stream-import-resume-${basename(resolvedTarget)}-${sha256Hex(`${resolvedStream}\0${resolvedTarget}`).slice(0, 12)}`
  const resumeRoot = join(dirname(resolvedTarget), rootName)
  const checkpointPath = options.checkpointFile ? resolve(options.checkpointFile) : join(resumeRoot, 'checkpoint.json')
  const stageArchive = join(resumeRoot, 'observability-tasks-archive')
  result.checkpointFile = checkpointPath
  let checkpoint: ResumeCheckpoint | null = null
  if (options.resume === true) {
    try { checkpoint = JSON.parse(await readFile(checkpointPath, 'utf8')) as ResumeCheckpoint } catch { checkpoint = null }
    if (checkpoint && (checkpoint.version !== 1 || checkpoint.streamPath !== resolvedStream || checkpoint.targetDir !== resolvedTarget || !Array.isArray(checkpoint.completed) || !checkpoint.hashState || !checkpoint.header)) checkpoint = null
  }
  let handle: Awaited<ReturnType<typeof open>> | null = null
  let stageHandle: Awaited<ReturnType<typeof open>> | null = null
  let socketCleanup = true
  try {
    if (checkpoint) {
      result.resumed = true
      result.resumedFromOffset = checkpoint.offset
      result.bytes = checkpoint.bytes
      if (Array.isArray(checkpoint.resultSegments)) result.segments = checkpoint.resultSegments.map((entry) => ({ ...entry }))
      result.archiveName = typeof checkpoint.header.archiveName === 'string' ? checkpoint.header.archiveName : null
      result.createdAt = typeof checkpoint.header.createdAt === 'string' ? checkpoint.header.createdAt : null
    } else {
      await rm(resumeRoot, { recursive: true, force: true }).catch(() => undefined)
      await mkdir(stageArchive, { recursive: true })
    }
    handle = await open(resolvedStream, 'r')
    const stat = await handle.stat()
    result.streamBytes = stat.size
    const hashState: ResumableSha256State = checkpoint ? { h: [...checkpoint.hashState.h], buffer: [...checkpoint.hashState.buffer], total: checkpoint.hashState.total } : resumableSha256Init()
    let offset = checkpoint?.offset ?? 0
    let header: Record<string, unknown> = checkpoint?.header ?? {}
    let encryptionKeyId: string | null = checkpoint?.encryptionKeyId ?? null
    let encryption: { keyId: string; key: Buffer } | null = null
    const completed: TaskArchiveStreamSegmentMeta[] = checkpoint ? checkpoint.completed.map((meta) => ({ ...meta })) : []
    let currentSegment: { meta: TaskArchiveStreamSegmentMeta; actualBytes: number; hashState: ResumableSha256State } | null = null
    let footer: TaskArchiveStreamFooter | null = null
    if (!checkpoint) {
      const magicBuffer = Buffer.from(TASK_ARCHIVE_STREAM_MAGIC, 'utf8')
      const magic = Buffer.allocUnsafe(magicBuffer.length)
      const magicRead = await handle.read(magic, 0, magic.length, 0)
      if (magicRead.bytesRead !== magic.length || !magic.equals(magicBuffer)) {
        issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'invalid_magic', 'Stream magic header is invalid or the file is not an archive stream.'))
        socketCleanup = false
      } else {
        resumableSha256Update(hashState, magic)
        const headerFrame = await readFrameAt(handle, magic.length, TASK_ARCHIVE_STREAM_MAX_JSON_BYTES)
        if (!headerFrame || headerFrame.type !== 'J') {
          issues.push(issue('TASK_ARCHIVE_STREAM_TRUNCATED', 'corrupted_segment', 'missing_header', 'Stream does not start with a header record.'))
          socketCleanup = false
        } else {
          const parsedHeader = JSON.parse(headerFrame.payload.toString('utf8')) as Record<string, unknown>
          if (parsedHeader.type !== 'header' || parsedHeader.version !== 1 || parsedHeader.kind !== TASK_ARCHIVE_STREAM_KIND) {
            issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'unsupported_header', 'Stream header version or kind is not supported.'))
            socketCleanup = false
          } else {
            header = parsedHeader
            resumableSha256Update(hashState, headerFrame.frame)
            offset = headerFrame.next
            result.archiveName = typeof header.archiveName === 'string' ? header.archiveName : null
            result.createdAt = typeof header.createdAt === 'string' ? header.createdAt : null
          }
        }
      }
    }
    if (issues.length === 0) {
      if (header.encrypted === true || header.cipher !== undefined) {
        result.encrypted = true
        encryptionKeyId = typeof header.encryptionKeyId === 'string' ? header.encryptionKeyId : null
        result.encryptionKeyId = encryptionKeyId
        if (header.cipher !== 'AES-256-GCM' || !encryptionKeyId) {
          issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'invalid_encryption_header', 'Stream encryption header is invalid or unsupported.'))
        } else if (!trustStore) {
          issues.push(issue('TASK_ARCHIVE_TRUST_STORE_ENCRYPTION_KEY_MISSING', 'key_chain_invalid', 'encryption_key_missing', 'Encrypted stream requires a trust store with an AES-256-GCM encryption key.'))
        } else if (header.envelope && typeof header.envelope === 'object' && !Array.isArray(header.envelope)) {
          const resolvedEnvelope = resolveTaskArchiveEnvelopeKey(header, trustStore, { keyId: encryptionKeyId })
          if (!resolvedEnvelope.ok) {
            issues.push(issue(resolvedEnvelope.code, 'key_chain_invalid', resolvedEnvelope.reason, 'Trust store recipient key cannot unwrap the envelope data key.'))
          } else {
            const rotation = checkTaskArchiveTrustStoreRotation(trustStore, nowMs)
            if (trustStore.rotationPolicy?.requireRotation === true && rotation.due) {
              issues.push(issue('TASK_ARCHIVE_TRUST_STORE_ROTATION_REQUIRED', 'key_chain_invalid', 'rotation_required', 'Trust store encryption key rotation is required by policy.'))
            } else {
              encryption = { keyId: resolvedEnvelope.keyId, key: resolvedEnvelope.key }
              result.envelope = true
              result.envelopeRecipients = (header.envelope as { recipients?: Array<{ id?: string }> }).recipients?.map((entry) => String(entry.id ?? '')) ?? []
            }
          }
        } else {
          const resolvedKey = resolveTaskArchiveTrustStoreEncryptionKey(trustStore, { keyId: encryptionKeyId, nowMs, purpose: 'decrypt' })
          if (!resolvedKey.ok) {
            issues.push(issue(resolvedKey.code, 'key_chain_invalid', resolvedKey.reason, 'Trust store encryption key cannot decrypt this stream.'))
          } else {
            const rotation = checkTaskArchiveTrustStoreRotation(trustStore, nowMs)
            if (trustStore.rotationPolicy?.requireRotation === true && rotation.due) {
              issues.push(issue('TASK_ARCHIVE_TRUST_STORE_ROTATION_REQUIRED', 'key_chain_invalid', 'rotation_required', 'Trust store encryption key rotation is required by policy.'))
            } else encryption = { keyId: resolvedKey.keyId, key: resolvedKey.key }
          }
        }
      }
    }
    if (issues.length === 0) {
      if (checkpoint?.currentSegment) {
        const meta = checkpoint.currentSegment.meta
        const stageFile = join(stageArchive, meta.file)
        const segHash = resumableSha256Init()
        try {
          const staged = await readFile(stageFile)
          resumableSha256Update(segHash, staged)
          currentSegment = { meta: { ...meta }, actualBytes: staged.length, hashState: segHash }
          stageHandle = await open(stageFile, 'a', 0o600)
        } catch {
          issues.push(issue('TASK_ARCHIVE_STREAM_IMPORT_FAILED', 'corrupted_segment', 'resume_stage_missing', `Resume staging file is missing: ${meta.file}`, meta.file))
        }
      }
      let bytesReadFromStream = 0
      const persistCheckpoint = async (): Promise<void> => {
        const payload: ResumeCheckpoint = {
          version: 1, streamPath: resolvedStream, targetDir: resolvedTarget, offset, header, encryptionKeyId,
          hashState: { h: [...hashState.h], buffer: [...hashState.buffer], total: hashState.total },
          currentSegment: currentSegment ? { meta: currentSegment.meta, actualBytes: currentSegment.actualBytes } : null,
          completed: completed.map((meta) => ({ ...meta })), resultSegments: result.segments.map((entry) => ({ ...entry })), bytes: result.bytes,
        }
        await mkdir(dirname(checkpointPath), { recursive: true })
        const temp = `${checkpointPath}.tmp-${randomBytes(4).toString('hex')}`
        await writeFile(temp, `${JSON.stringify(payload)}\n`, { mode: 0o600 })
        await rename(temp, checkpointPath)
        result.progress = { offset, bytesRead: bytesReadFromStream, streamBytes: stat.size, percent: stat.size > 0 ? Math.round(Math.min(1, offset / stat.size) * 10000) / 100 : 0, segmentsCompleted: completed.length, segmentsTotal: 0 }
      }
      const finishSegment = async (): Promise<void> => {
        if (!currentSegment) return
        if (stageHandle) { await stageHandle.close().catch(() => undefined); stageHandle = null }
        const actualSha = resumableSha256Digest(currentSegment.hashState)
        const ok = currentSegment.actualBytes === currentSegment.meta.bytes && actualSha === currentSegment.meta.sha256
        if (!ok) issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'segment_hash_mismatch', `Stream segment ${currentSegment.meta.file} does not match its declared size or SHA-256.`, currentSegment.meta.file))
        result.segments.push({ file: currentSegment.meta.file, declaredBytes: currentSegment.meta.bytes, actualBytes: currentSegment.actualBytes, sha256: actualSha, ok })
        completed.push({ ...currentSegment.meta, bytes: currentSegment.actualBytes, sha256: actualSha })
        currentSegment = null
      }
      while (issues.length === 0) {
        let frame: Awaited<ReturnType<typeof readFrameAt>>
        try { frame = await readFrameAt(handle, offset, TASK_ARCHIVE_STREAM_MAX_JSON_BYTES) }
        catch (error) {
          const streamCode = (error as { streamCode?: string }).streamCode ?? 'TASK_ARCHIVE_STREAM_CORRUPTED'
          issues.push(issue(streamCode, 'corrupted_segment', (error as { detail?: string }).detail ?? 'truncated_stream', 'Stream ended before the footer; the import was interrupted or the stream is corrupted.'))
          break
        }
        if (!frame) {
          issues.push(issue('TASK_ARCHIVE_STREAM_TRUNCATED', 'corrupted_segment', 'missing_footer', 'Stream ended before the footer; the export or import was interrupted.'))
          break
        }
        if (frame.next > stat.size) {
          issues.push(issue('TASK_ARCHIVE_STREAM_TRUNCATED', 'corrupted_segment', 'truncated_record', 'Stream record is truncated at the end of the file.'))
          break
        }
        if (frame.type === 'J') {
          let obj: Record<string, unknown>
          try { obj = JSON.parse(frame.payload.toString('utf8')) as Record<string, unknown> } catch {
            issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'invalid_json_record', 'Stream contains an invalid JSON record.'))
            break
          }
          if (obj.type === 'footer') {
            await finishSegment()
            if (issues.length > 0) break
            const candidate = obj as unknown as TaskArchiveStreamFooter
            if (!candidate.manifest || typeof candidate.manifest !== 'object' || typeof candidate.manifestHash !== 'string' || !Array.isArray(candidate.keys) || !Array.isArray(candidate.segments) || typeof candidate.streamHash !== 'string') {
              issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'invalid_footer', 'Stream footer is malformed.'))
              break
            }
            footer = candidate
            offset = frame.next
            break
          }
          if (obj.type !== 'segment') {
            issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'unexpected_record', 'Stream contains an unexpected JSON record.'))
            break
          }
          await finishSegment()
          if (issues.length > 0) break
          const file = typeof obj.file === 'string' ? obj.file : ''
          const bytes = typeof obj.bytes === 'number' && Number.isInteger(obj.bytes) && obj.bytes >= 0 ? obj.bytes : -1
          const sha = typeof obj.sha256 === 'string' && /^[a-f0-9]{64}$/.test(obj.sha256) ? obj.sha256 : ''
          if (!file || file.includes('/') || file.includes('\\') || file === '.' || file === '..' || bytes < 0 || !sha || completed.some((meta) => meta.file === file)) {
            issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'invalid_segment_meta', 'Stream segment metadata is invalid or duplicated.', file || 'archive-stream.bin'))
            break
          }
          await mkdir(stageArchive, { recursive: true })
          stageHandle = await open(join(stageArchive, file), 'w', 0o600)
          currentSegment = { meta: { file, bytes, sha256: sha }, actualBytes: 0, hashState: resumableSha256Init() }
          resumableSha256Update(hashState, frame.frame)
          offset = frame.next
          bytesReadFromStream += frame.frame.length
          await persistCheckpoint()
          if (options.simulateInterruptAfterBytes !== undefined && bytesReadFromStream >= options.simulateInterruptAfterBytes) {
            result.interrupted = true; result.nextOffset = offset; result.bytesReadFromStream = bytesReadFromStream
            result.resumedFromOffset = checkpoint?.offset ?? 0
            issues.push(issue('TASK_ARCHIVE_STREAM_INTERRUPTED', 'corrupted_segment', 'simulated_interrupt', 'Import was interrupted and a checkpoint was saved for resume.'))
            socketCleanup = false
            break
          }
          continue
        }
        if (!currentSegment || !stageHandle) {
          issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'orphan_data_record', 'Stream contains segment data without segment metadata.'))
          break
        }
        if (frame.payload.length > 1024 * 1024 + 28) {
          issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'chunk_too_large', 'Stream segment chunk is too large.', currentSegment.meta.file))
          break
        }
        let chunk = frame.payload
        if (encryption) {
          if (chunk.length < 28) {
            issues.push(issue('TASK_ARCHIVE_STREAM_DECRYPT_FAILED', 'corrupted_segment', 'encrypted_chunk_truncated', 'Encrypted stream chunk is truncated or the encryption key is wrong.', currentSegment.meta.file))
            break
          }
          try {
            const decipher = createDecipheriv('aes-256-gcm', encryption.key, chunk.subarray(0, 12))
            decipher.setAAD(Buffer.from(`${TASK_ARCHIVE_STREAM_KIND}:data:v1`))
            decipher.setAuthTag(chunk.subarray(12, 28))
            chunk = Buffer.concat([decipher.update(chunk.subarray(28)), decipher.final()])
          } catch {
            issues.push(issue('TASK_ARCHIVE_STREAM_DECRYPT_FAILED', 'corrupted_segment', 'decrypt_failed', 'Encrypted stream chunk failed AES-256-GCM authentication; the key is wrong or data changed.', currentSegment.meta.file))
            break
          }
        }
        await stageHandle.write(chunk)
        resumableSha256Update(currentSegment.hashState, chunk)
        currentSegment.actualBytes += chunk.length
        result.bytes += chunk.length
        resumableSha256Update(hashState, frame.frame)
        offset = frame.next
        bytesReadFromStream += frame.frame.length
        await persistCheckpoint()
        if (options.simulateInterruptAfterBytes !== undefined && bytesReadFromStream >= options.simulateInterruptAfterBytes) {
          result.interrupted = true; result.nextOffset = offset; result.bytesReadFromStream = bytesReadFromStream
          result.resumedFromOffset = checkpoint?.offset ?? 0
          issues.push(issue('TASK_ARCHIVE_STREAM_INTERRUPTED', 'corrupted_segment', 'simulated_interrupt', 'Import was interrupted and a checkpoint was saved for resume.'))
          socketCleanup = false
          break
        }
      }
      result.bytesReadFromStream = bytesReadFromStream
      if (issues.length === 0 && footer) {
        result.nextOffset = offset
        await finishSegment()
        result.streamHash = resumableSha256Digest(hashState)
        result.expectedStreamHash = footer.streamHash
        if (footer.streamHash !== result.streamHash) issues.push(issue('TASK_ARCHIVE_STREAM_HASH_MISMATCH', 'corrupted_segment', 'stream_hash_mismatch', 'Stream bytes before the footer do not match the footer stream hash.'))
        if (result.segments.length !== footer.segments.length || footer.segments.some((meta, index) => {
          const actual = result.segments[index]
          return !actual || actual.file !== meta.file || actual.declaredBytes !== meta.bytes || actual.sha256 !== meta.sha256
        })) issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'segment_list_mismatch', 'Stream segment list does not match the footer segment list.'))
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
            if (packageSignature.algorithm !== 'Ed25519' || typeof packageSignature.keyId !== 'string' || typeof packageSignature.signedAt !== 'string' || typeof packageSignature.signature !== 'string' || typeof packageSignature.publicKeyPem !== 'string') reason = 'invalid_package_signature_shape'
            else {
              const identity = taskArchivePublicKeyIdentity(packageSignature.publicKeyPem)
              if (identity.keyId !== packageSignature.keyId || identity.publicKeyFingerprint !== packageSignature.publicKeyFingerprint) reason = 'package_signature_identity_mismatch'
              else if (!cryptoVerify(null, Buffer.from(taskArchiveStreamSigningPayload(footerContentHash, packageSignature.keyId, packageSignature.signedAt), 'utf8'), createPublicKey(packageSignature.publicKeyPem), Buffer.from(packageSignature.signature, 'base64'))) reason = 'package_signature_mismatch'
              else if (manifestSignature && manifestSignature.keyId !== packageSignature.keyId) reason = 'package_signature_signer_key_mismatch'
            }
          } catch { reason = 'package_signature_invalid' }
          result.packageSignature = { present: true, valid: reason === null, keyId: packageSignature.keyId ?? null, signedAt: packageSignature.signedAt ?? null, contentHash: footerContentHash, reason }
          result.packageSignatureValid = reason === null
          if (reason !== null) issues.push(issue('TASK_ARCHIVE_PACKAGE_SIGNATURE_INVALID', 'package_signature_invalid', reason, 'Stream package signature is invalid; the stream was changed or replaced.'))
        }
        const chain = validateTaskArchiveKeyChain(footer.keys, {
          manifestSignerKeyId: manifestSignature?.keyId ?? null, manifestSignedAt: manifestSignature?.signedAt ?? null,
          packageSignerKeyId: packageSignature?.keyId ?? null, packageSignedAt: packageSignature?.signedAt ?? null, nowMs,
        })
        result.keyChain = { valid: chain.valid, activeKeyId: chain.activeKeyId, keyCount: chain.keys.length, keys: chain.keys, issues: chain.issues.map((entry) => `${entry.code}:${entry.detail}`) }
        for (const chainIssue of chain.issues) {
          if (issues.some((existing) => existing.code === chainIssue.code && existing.detail === chainIssue.detail)) continue
          const reason = chainIssue.code === 'TASK_ARCHIVE_PACKAGE_KEY_EXPIRED' ? 'package_key_expired' : chainIssue.code === 'TASK_ARCHIVE_MANIFEST_KEY_EXPIRED' ? 'manifest_key_expired' : 'key_chain_invalid'
          issues.push(issue(chainIssue.code, reason, chainIssue.detail, chainIssue.message))
        }
        const expectedFingerprints = [...(options.expectedKeyFingerprint ? [options.expectedKeyFingerprint] : []), ...(options.expectedKeyFingerprints ?? [])].filter(Boolean)
        if (expectedFingerprints.length > 0 && (!manifestSignature?.publicKeyFingerprint || !expectedFingerprints.includes(manifestSignature.publicKeyFingerprint))) issues.push(issue('TASK_ARCHIVE_STREAM_KEY_MISMATCH', 'manifest_key_mismatch', 'expected_signer_fingerprint', 'Stream signer key fingerprint does not match the expected fingerprint.'))
        if (expectedFingerprints.length > 0 && packageSignature && !expectedFingerprints.includes(packageSignature.publicKeyFingerprint ?? '')) issues.push(issue('TASK_ARCHIVE_STREAM_KEY_MISMATCH', 'package_signature_invalid', 'expected_package_fingerprint', 'Stream package signer fingerprint does not match the expected fingerprint.'))
        if (trustStore) {
          const matchedKeyIds = footer.keys.filter((key) => trustKeyMatches(trustStore!, key)).map((key) => key.keyId)
          const manifestTrusted = manifestSignature ? trustKeyMatches(trustStore, { keyId: manifestSignature.keyId, publicKeyFingerprint: manifestSignature.publicKeyFingerprint, publicKeyPem: manifestSignature.publicKeyPem }) : false
          const packageTrusted = packageSignature ? trustKeyMatches(trustStore, { keyId: packageSignature.keyId, publicKeyFingerprint: packageSignature.publicKeyFingerprint, publicKeyPem: packageSignature.publicKeyPem }) : false
          const matched = manifestTrusted && packageTrusted
          result.trustStore = { present: true, valid: true, trustedCount: result.trustStore.trustedCount, matched, matchedKeyIds, reason: matched ? null : 'signer_not_trusted', ...(result.encryptionKeyId ? { encryptionKeyId: result.encryptionKeyId, encryptionKeyFound: Boolean(encryption) } : {}) }
          if (!matched) issues.push(issue('TASK_ARCHIVE_TRUST_STORE_MISMATCH', 'manifest_key_mismatch', 'stream_signer_not_in_trust_store', 'Stream signer key is not trusted by the offline trust store.'))
        }
        try {
          await writeFile(join(stageArchive, 'archive-manifest.json'), `${JSON.stringify(footer.manifest, null, 2)}\n`, { mode: 0o600 })
          const anchor = footer.anchor ?? {
            version: 1 as const, algorithm: 'Ed25519' as const, keyId: manifestSignature?.keyId ?? '', publicKeyFingerprint: manifestSignature?.publicKeyFingerprint ?? '',
            manifestFile: 'archive-manifest.json', manifestHash: footer.manifestHash, updatedAt: footer.createdAt, keys: footer.keys,
          }
          const anchorPath = join(resumeRoot, 'task-archive-manifest-anchor.json')
          await writeFile(anchorPath, `${JSON.stringify(anchor, null, 2)}\n`, { mode: 0o600 })
          const archiveVerify = await verifyTaskArchive(stageArchive, {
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
          if (archiveVerify.manifestHash !== footer.manifestHash) issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'manifest_hash_mismatch', 'Stream footer manifest hash does not match the manifest.'))
        } catch (error) {
          if (error instanceof TaskArchiveIntegrityError) issues.push(...error.issues)
          else issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', 'archive_verify_failed', `Reconstructed archive failed verification: ${error instanceof Error ? error.message : String(error)}`))
        }
        if (issues.length === 0) {
          try {
            const exists = await open(resolvedTarget, 'r').then(async (h) => { await h.close(); return true }).catch(() => false)
            if (exists && options.overwrite !== true) {
              issues.push(issue('TASK_ARCHIVE_STREAM_TARGET_EXISTS', 'corrupted_segment', 'target_exists', 'Import target already exists; pass overwrite to replace it.', 'archive-stream.bin'))
            } else {
              let backup: string | null = null
              if (exists) { backup = `${resolvedTarget}.backup-${randomBytes(4).toString('hex')}`; await rename(resolvedTarget, backup) }
              try { await rename(stageArchive, resolvedTarget) }
              catch (error) { if (backup) await rename(backup, resolvedTarget).catch(() => undefined); throw error }
              if (backup) await rm(backup, { recursive: true, force: true }).catch(() => undefined)
              result.imported = { imported: true, targetDir: resolvedTarget, files: footer.segments.length, bytes: result.bytes }
            }
          } catch (error) {
            issues.push(issue('TASK_ARCHIVE_STREAM_IMPORT_FAILED', 'corrupted_segment', 'import_failed', `Import failed: ${error instanceof Error ? error.message : String(error)}`))
          }
        }
      }
    }
  } catch (error) {
    if (error instanceof TaskArchiveIntegrityError) issues.push(...error.issues)
    else if ((error as { streamCode?: string }).streamCode) issues.push(issue((error as { streamCode: string }).streamCode, 'corrupted_segment', (error as { detail?: string }).detail ?? 'stream_error', error instanceof Error ? error.message : String(error)))
    else issues.push(issue('TASK_ARCHIVE_STREAM_CORRUPTED', 'corrupted_segment', (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'stream_not_found' : 'stream_read_error', `Cannot read archive stream: ${error instanceof Error ? error.message : String(error)}`))
  } finally {
    if (stageHandle) await stageHandle.close().catch(() => undefined)
    if (handle) await handle.close().catch(() => undefined)
    if (socketCleanup) await rm(resumeRoot, { recursive: true, force: true }).catch(() => undefined)
  }
  result.ok = issues.length === 0 && result.imported?.imported === true
  result.errorCodes = [...new Set(issues.map((entry) => entry.code))]
  const progressOffset = result.nextOffset || (result.interrupted ? result.resumedFromOffset : result.streamBytes)
  result.progress = { offset: progressOffset, bytesRead: result.bytesReadFromStream, streamBytes: result.streamBytes, percent: result.streamBytes > 0 ? Math.round(Math.min(1, progressOffset / result.streamBytes) * 10000) / 100 : 0, segmentsCompleted: result.segments.length, segmentsTotal: result.files || result.segments.length }
  return result
}
