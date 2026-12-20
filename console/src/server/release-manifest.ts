/**
 * R382: shared verifier for `release-manifest.json` and its Ed25519 signature.
 *
 * The format is documented in `console/docs/release-manifest.md` and produced
 * by `agent-env-mcp-server/scripts/release-manifest.mjs`. Auto-update verifies
 * the signed manifest, the commit and the source tree before it runs npm and
 * again before it switches `current`.
 */
import { createHash, createPublicKey, verify as cryptoVerify } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { canonicalJson, sha256Hex } from '../../agent-env-mcp-server/src/lib/canonical.js'

export const RELEASE_MANIFEST_FILE = 'release-manifest.json'
export const RELEASE_SIGNATURE_FILE = 'release-manifest.json.sig'

export type ReleaseManifestVerifyCode =
  | 'OK'
  | 'MANIFEST_PARSE'
  | 'MANIFEST_NOT_CANONICAL'
  | 'MANIFEST_SIGNATURE_INVALID'
  | 'MANIFEST_KEY_UNKNOWN'
  | 'MANIFEST_VERSION_MISMATCH'
  | 'MANIFEST_FILE_MISSING'
  | 'MANIFEST_FILE_SIZE_MISMATCH'
  | 'MANIFEST_FILE_DIGEST_MISMATCH'
  | 'MANIFEST_FILE_UNLISTED'
  | 'MANIFEST_TREE_DIGEST_MISMATCH'

export interface ReleaseManifestFile {
  path: string
  sha256: string
  size: number
}

export interface ReleaseManifest {
  schemaVersion: 1
  product: 'mcp-aio'
  version: string
  tag: string
  commit: string
  createdAt: string
  algorithm: 'Ed25519'
  hashAlgorithm: 'SHA-256'
  keyId: string
  treeDigest: string
  files: ReleaseManifestFile[]
}

export interface TrustedReleaseKey {
  keyId: string
  publicKeyPem: string
  status?: 'active' | 'previous' | 'retired'
  notBefore?: string
  notAfter?: string | null
}

export class ReleaseManifestError extends Error {
  constructor(
    readonly code: ReleaseManifestVerifyCode,
    reason: string,
  ) {
    super(`${code}: ${reason}`)
    this.name = 'ReleaseManifestError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function safeRelativePath(path: string): boolean {
  if (!path || path.startsWith('/') || path.includes('\\')) return false
  return !path.split('/').slice(0, -1).some((part) => part === '..' || part === '.' || part === '')
}

export function releaseKeyIdFor(publicKeyPem: string): string {
  const key = createPublicKey(publicKeyPem)
  const spkiDer = key.export({ type: 'spki', format: 'der' })
  return `ed25519:${createHash('sha256').update(spkiDer).digest('hex').slice(0, 24)}`
}

export function parseReleaseManifest(raw: string): ReleaseManifest {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new ReleaseManifestError('MANIFEST_PARSE', 'manifest is not valid JSON')
  }
  if (!isRecord(parsed)) throw new ReleaseManifestError('MANIFEST_PARSE', 'manifest shape is invalid')
  if (
    parsed.schemaVersion !== 1 ||
    parsed.product !== 'mcp-aio' ||
    typeof parsed.version !== 'string' ||
    !parsed.version.trim() ||
    typeof parsed.tag !== 'string' ||
    typeof parsed.commit !== 'string' ||
    !/^[0-9a-f]{40}$/i.test(parsed.commit) ||
    typeof parsed.createdAt !== 'string' ||
    parsed.algorithm !== 'Ed25519' ||
    parsed.hashAlgorithm !== 'SHA-256' ||
    typeof parsed.keyId !== 'string' ||
    typeof parsed.treeDigest !== 'string' ||
    !/^[0-9a-f]{64}$/.test(parsed.treeDigest) ||
    !Array.isArray(parsed.files) ||
    parsed.files.length === 0
  ) {
    throw new ReleaseManifestError('MANIFEST_PARSE', 'manifest shape is invalid')
  }
  if (parsed.tag !== `v${parsed.version}`) {
    throw new ReleaseManifestError('MANIFEST_VERSION_MISMATCH', `tag ${parsed.tag} must be v${parsed.version}`)
  }
  const files: ReleaseManifestFile[] = []
  for (const entry of parsed.files) {
    if (
      !isRecord(entry) ||
      typeof entry.path !== 'string' ||
      !safeRelativePath(entry.path) ||
      typeof entry.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(entry.sha256) ||
      typeof entry.size !== 'number' ||
      !Number.isInteger(entry.size) ||
      entry.size < 0
    ) {
      throw new ReleaseManifestError('MANIFEST_PARSE', 'manifest file entry is invalid')
    }
    files.push({ path: entry.path, sha256: entry.sha256, size: entry.size })
  }
  return {
    schemaVersion: 1,
    product: 'mcp-aio',
    version: parsed.version,
    tag: parsed.tag,
    commit: parsed.commit,
    createdAt: parsed.createdAt,
    algorithm: 'Ed25519',
    hashAlgorithm: 'SHA-256',
    keyId: parsed.keyId,
    treeDigest: parsed.treeDigest,
    files,
  }
}

export function verifyReleaseManifestSignature(input: {
  raw: string
  signature: string
  trustedKeys: TrustedReleaseKey[]
  expectedCommit?: string
  expectedVersion?: string
  now?: number
}): ReleaseManifest {
  const raw = input.raw
  if (!raw.startsWith('{') || canonicalJson((() => {
    try {
      return JSON.parse(raw) as unknown
    } catch {
      return null
    }
  })()) !== raw) {
    // Invalid JSON is reported as a parse error by parseReleaseManifest below.
    parseReleaseManifest(raw)
    throw new ReleaseManifestError('MANIFEST_NOT_CANONICAL', 'manifest bytes are not the canonical JSON text')
  }
  const manifest = parseReleaseManifest(raw)
  if (sha256Hex(canonicalJson(manifest.files)) !== manifest.treeDigest) {
    throw new ReleaseManifestError('MANIFEST_TREE_DIGEST_MISMATCH', 'treeDigest does not match the file list')
  }
  const keyRecord = input.trustedKeys.find((candidate) => candidate.keyId === manifest.keyId)
  if (!keyRecord) {
    throw new ReleaseManifestError('MANIFEST_KEY_UNKNOWN', `keyId ${manifest.keyId} is not trusted`)
  }
  if (keyRecord.status === 'retired') {
    throw new ReleaseManifestError('MANIFEST_KEY_UNKNOWN', `keyId ${manifest.keyId} is retired`)
  }
  const now = input.now ?? Date.now()
  if (keyRecord.notBefore && now < Date.parse(keyRecord.notBefore)) {
    throw new ReleaseManifestError('MANIFEST_KEY_UNKNOWN', `keyId ${manifest.keyId} is not valid yet`)
  }
  if (keyRecord.notAfter && now > Date.parse(keyRecord.notAfter)) {
    throw new ReleaseManifestError('MANIFEST_KEY_UNKNOWN', `keyId ${manifest.keyId} has expired`)
  }
  let keyIdMatches = false
  try {
    keyIdMatches = releaseKeyIdFor(keyRecord.publicKeyPem) === keyRecord.keyId
  } catch {
    keyIdMatches = false
  }
  if (!keyIdMatches) {
    throw new ReleaseManifestError('MANIFEST_KEY_UNKNOWN', `keyId ${manifest.keyId} does not match its public key`)
  }
  const signature = input.signature.trim()
  if (!/^[A-Za-z0-9_-]+$/.test(signature)) {
    throw new ReleaseManifestError('MANIFEST_SIGNATURE_INVALID', 'signature is not base64url text')
  }
  let signatureValid = false
  try {
    const publicKey = createPublicKey(keyRecord.publicKeyPem)
    signatureValid = cryptoVerify(
      null,
      Buffer.from(raw, 'utf8'),
      publicKey,
      Buffer.from(signature, 'base64url'),
    )
  } catch {
    signatureValid = false
  }
  if (!signatureValid) {
    throw new ReleaseManifestError('MANIFEST_SIGNATURE_INVALID', 'the Ed25519 signature does not verify')
  }
  if (input.expectedCommit && manifest.commit.toLowerCase() !== input.expectedCommit.toLowerCase()) {
    throw new ReleaseManifestError(
      'MANIFEST_VERSION_MISMATCH',
      `manifest commit ${manifest.commit} does not match expected ${input.expectedCommit}`,
    )
  }
  if (input.expectedVersion && manifest.version !== input.expectedVersion) {
    throw new ReleaseManifestError(
      'MANIFEST_VERSION_MISMATCH',
      `manifest version ${manifest.version} does not match expected ${input.expectedVersion}`,
    )
  }
  return manifest
}

async function listFiles(root: string, dir = ''): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...(await listFiles(root, rel)))
    else if (entry.isFile()) out.push(rel)
  }
  return out
}

export async function verifyReleaseTree(
  root: string,
  manifest: ReleaseManifest,
  options: { checkUnlisted?: boolean } = {},
): Promise<void> {
  const listed = new Set(manifest.files.map((file) => file.path))
  for (const file of manifest.files) {
    let bytes: Buffer
    try {
      bytes = await readFile(join(root, ...file.path.split('/')))
    } catch {
      throw new ReleaseManifestError('MANIFEST_FILE_MISSING', `${file.path} is missing from the downloaded tree`)
    }
    if (bytes.length !== file.size) {
      throw new ReleaseManifestError(
        'MANIFEST_FILE_SIZE_MISMATCH',
        `${file.path} is ${bytes.length} bytes, manifest says ${file.size}`,
      )
    }
    if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
      throw new ReleaseManifestError('MANIFEST_FILE_DIGEST_MISMATCH', `${file.path} SHA-256 differs from the manifest`)
    }
  }
  if (options.checkUnlisted === false) return
  for (const rel of await listFiles(root)) {
    if (rel === RELEASE_MANIFEST_FILE || rel === RELEASE_SIGNATURE_FILE) continue
    if (!listed.has(rel)) {
      throw new ReleaseManifestError('MANIFEST_FILE_UNLISTED', `${rel} is not listed in the manifest`)
    }
  }
}

export async function verifyManifestPackageVersions(root: string, manifest: ReleaseManifest): Promise<void> {
  for (const rel of ['package.json', 'console/package.json']) {
    let parsed: unknown
    try {
      parsed = JSON.parse(await readFile(join(root, ...rel.split('/')), 'utf8'))
    } catch {
      throw new ReleaseManifestError('MANIFEST_VERSION_MISMATCH', `${rel} is missing or not valid JSON`)
    }
    const version = isRecord(parsed) ? parsed.version : undefined
    if (version !== manifest.version) {
      throw new ReleaseManifestError(
        'MANIFEST_VERSION_MISMATCH',
        `${rel} version ${String(version)} does not match manifest version ${manifest.version}`,
      )
    }
  }
}

export async function loadTrustedReleaseKeys(path: string): Promise<TrustedReleaseKey[]> {
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new ReleaseManifestError('MANIFEST_KEY_UNKNOWN', `trusted key registry ${path} is not valid JSON`)
  }
  const list = isRecord(parsed) && Array.isArray(parsed.keys) ? parsed.keys : null
  if (!list) throw new ReleaseManifestError('MANIFEST_KEY_UNKNOWN', `trusted key registry ${path} has no keys array`)
  const keys: TrustedReleaseKey[] = []
  for (const entry of list) {
    if (
      !isRecord(entry) ||
      typeof entry.keyId !== 'string' ||
      typeof entry.publicKeyPem !== 'string' ||
      !entry.keyId ||
      !entry.publicKeyPem
    ) {
      throw new ReleaseManifestError('MANIFEST_KEY_UNKNOWN', `trusted key registry ${path} has an invalid entry`)
    }
    const status = entry.status
    if (status !== undefined && status !== 'active' && status !== 'previous' && status !== 'retired') {
      throw new ReleaseManifestError('MANIFEST_KEY_UNKNOWN', `trusted key registry ${path} has an invalid key status`)
    }
    keys.push({
      keyId: entry.keyId,
      publicKeyPem: entry.publicKeyPem,
      ...(status ? { status } : {}),
      ...(typeof entry.notBefore === 'string' ? { notBefore: entry.notBefore } : {}),
      ...(typeof entry.notAfter === 'string' || entry.notAfter === null ? { notAfter: entry.notAfter as string | null } : {}),
    })
  }
  return keys
}
