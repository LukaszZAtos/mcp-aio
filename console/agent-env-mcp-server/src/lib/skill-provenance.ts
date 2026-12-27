/**
 * Signed skill provenance manifests, trusted Ed25519 publisher keys, and digest pinning (E2 / R29 T14).
 * Pure ASCII English, zero external dependencies (uses Node.js built-in node:crypto Ed25519).
 */
import {
  createHash,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  verify as cryptoVerify,
} from 'node:crypto'
import { join } from 'node:path'

import { assertKnownSchema, STORE_SCHEMA_VERSION } from '../store/schema.js'
import type { SkillRecord, SkillStore } from '../store/skills.js'
import { ensureDir, slugify, writeFileAtomic } from './fsx.js'
import { CorruptStateFileError, readJsonStateFile } from './json-store.js'
import { withLock } from './lock.js'

export interface TrustedSkillKeyRecord {
  keyId: string
  label: string
  publicKeyPem: string
  addedBy: string
  addedAt: string
  revokedAt: string | null
}

export interface SignedSkillManifest {
  format: 'mcp-aio-skill-manifest-v1'
  slug: string
  version: string
  publisher: string
  keyId: string
  signedAt: string
  digestSha256: string
  signatureBase64: string
}

export interface SkillPinRecord {
  slug: string
  version: string
  publisher: string
  keyId: string
  digestSha256: string
  sourceUrl: string | null
  pinnedAt: string
  pinnedBy: string
}

export interface SkillManifestVerificationResult {
  ok: boolean
  code:
    | 'verified'
    | 'missing_signature'
    | 'invalid_manifest'
    | 'untrusted_key'
    | 'revoked_key'
    | 'identity_mismatch'
    | 'digest_mismatch'
    | 'invalid_signature'
  reason: string
  expectedDigestSha256: string
  manifestDigestSha256: string | null
  keyId: string | null
  publisher: string | null
}

export interface SkillDriftEntry {
  slug: string
  pinnedDigestSha256: string
  currentDigestSha256: string | null
  pinnedVersion: string
  currentVersion: string | null
  publisher: string
  keyId: string
  status: 'verified' | 'drifted' | 'missing'
}

export interface SkillDriftReport {
  checked: number
  verifiedCount: number
  driftedCount: number
  missingCount: number
  entries: SkillDriftEntry[]
}

export interface VerifyAndInstallSignedSkillResult {
  ok: boolean
  statusCode: 200 | 201 | 400 | 422
  dryRun: boolean
  verification: SkillManifestVerificationResult
  savedSlug?: string
  savedVersion?: string
  pin?: SkillPinRecord
}

interface SkillProvenanceFileShape {
  schemaVersion: number
  version: 1
  trustedKeys: TrustedSkillKeyRecord[]
  pins: Record<string, SkillPinRecord>
}

const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/
const STRICT_BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i

function isValidIsoTimestamp(value: string): boolean {
  return ISO_TIMESTAMP_RE.test(value) && !Number.isNaN(Date.parse(value))
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim()
}

// SkillStore persists name, description and sourceUrl as single lines (oneLine in store/skills.ts).
// The bundle digest must normalize those fields the same way or a freshly installed
// signed skill with an empty or multi-line description reports drift immediately.
export function normalizeInlineField(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

function normalizeSlug(slugOrName: string): string {
  return slugify(slugOrName.trim(), 'skill').toLowerCase()
}

function deriveKeyId(publicKeyPem: string): string {
  const digest = createHash('sha256').update(normalizeText(publicKeyPem), 'utf8').digest('hex')
  return `skk_${digest.slice(0, 16)}`
}

export function computeSkillBundleDigest(input: {
  slug: string
  name: string
  description?: string | null
  instructions: string
  version?: string | null
  sourceUrl?: string | null
}): string {
  const canonical = JSON.stringify({
    format: 'mcp-aio-skill-bundle-v1',
    slug: normalizeSlug(input.slug || input.name),
    name: normalizeInlineField(input.name),
    description: normalizeInlineField(input.description),
    instructions: normalizeText(input.instructions),
    version: normalizeText(input.version) || 'v1',
    sourceUrl: normalizeInlineField(input.sourceUrl) || null,
  })
  return createHash('sha256').update(canonical, 'utf8').digest('hex')
}

function buildSigningPayload(input: {
  slug: string
  version: string
  publisher: string
  keyId: string
  signedAt: string
  digestSha256: string
}): Buffer {
  const text = [
    'mcp-aio-skill-manifest-v1',
    input.slug,
    input.version,
    input.publisher,
    input.keyId,
    input.signedAt,
    input.digestSha256,
  ].join('\n')
  return Buffer.from(text, 'utf8')
}

export function generateSkillSigningKeyPair(): {
  keyId: string
  publicKeyPem: string
  privateKeyPem: string
} {
  const pair = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  return {
    keyId: deriveKeyId(pair.publicKey),
    publicKeyPem: pair.publicKey,
    privateKeyPem: pair.privateKey,
  }
}

export function signSkillManifest(input: {
  slug: string
  name: string
  description?: string | null
  instructions: string
  version?: string | null
  publisher: string
  sourceUrl?: string | null
  signedAt?: string
  keyId: string
  privateKeyPem: string
}): SignedSkillManifest {
  const slug = normalizeSlug(input.slug || input.name)
  const version = normalizeText(input.version) || 'v1'
  const publisher = input.publisher.trim()
  const keyId = input.keyId.trim()
  const signedAt = input.signedAt?.trim() || new Date().toISOString()
  if (!publisher) throw new Error('Publisher is required to sign a skill manifest.')
  if (!keyId) throw new Error('keyId is required to sign a skill manifest.')
  if (!isValidIsoTimestamp(signedAt)) {
    throw new Error('signedAt must be a valid ISO-8601 timestamp.')
  }
  const digestSha256 = computeSkillBundleDigest({
    slug,
    name: input.name,
    description: input.description,
    instructions: input.instructions,
    version,
    sourceUrl: input.sourceUrl,
  })
  const payload = buildSigningPayload({ slug, version, publisher, keyId, signedAt, digestSha256 })
  const signatureBase64 = cryptoSign(null, payload, input.privateKeyPem).toString('base64')
  return {
    format: 'mcp-aio-skill-manifest-v1',
    slug,
    version,
    publisher,
    keyId,
    signedAt,
    digestSha256,
    signatureBase64,
  }
}

export function verifySkillManifest(input: {
  manifest: Partial<SignedSkillManifest> | null | undefined
  candidate: {
    slug?: string
    name: string
    description?: string | null
    instructions: string
    version?: string | null
    sourceUrl?: string | null
  }
  trustedKeys: readonly TrustedSkillKeyRecord[]
}): SkillManifestVerificationResult {
  const candidateSlug = normalizeSlug(input.candidate.slug || input.candidate.name)
  const expectedDigestSha256 = computeSkillBundleDigest({
    slug: candidateSlug,
    name: input.candidate.name,
    description: input.candidate.description,
    instructions: input.candidate.instructions,
    version: input.candidate.version,
    sourceUrl: input.candidate.sourceUrl,
  })

  const manifest = input.manifest
  if (!manifest || typeof manifest !== 'object') {
    return {
      ok: false,
      code: 'missing_signature',
      reason: 'Signed skill manifest is required.',
      expectedDigestSha256,
      manifestDigestSha256: null,
      keyId: null,
      publisher: null,
    }
  }

  if (typeof manifest.signatureBase64 !== 'string' || !manifest.signatureBase64.trim()) {
    return {
      ok: false,
      code: 'missing_signature',
      reason: 'Skill manifest is missing signatureBase64.',
      expectedDigestSha256,
      manifestDigestSha256: typeof manifest.digestSha256 === 'string' ? manifest.digestSha256 : null,
      keyId: typeof manifest.keyId === 'string' ? manifest.keyId : null,
      publisher: typeof manifest.publisher === 'string' ? manifest.publisher : null,
    }
  }

  if (
    manifest.format !== 'mcp-aio-skill-manifest-v1' ||
    typeof manifest.slug !== 'string' ||
    typeof manifest.version !== 'string' ||
    typeof manifest.publisher !== 'string' ||
    typeof manifest.keyId !== 'string' ||
    typeof manifest.signedAt !== 'string' ||
    typeof manifest.digestSha256 !== 'string' ||
    !manifest.publisher.trim() ||
    !manifest.keyId.trim() ||
    !manifest.signedAt.trim()
  ) {
    return {
      ok: false,
      code: 'invalid_manifest',
      reason: 'Skill manifest is missing required provenance fields or uses an unknown format.',
      expectedDigestSha256,
      manifestDigestSha256: typeof manifest.digestSha256 === 'string' ? manifest.digestSha256 : null,
      keyId: typeof manifest.keyId === 'string' ? manifest.keyId : null,
      publisher: typeof manifest.publisher === 'string' ? manifest.publisher : null,
    }
  }

  if (!isValidIsoTimestamp(manifest.signedAt.trim())) {
    return {
      ok: false,
      code: 'invalid_manifest',
      reason: 'Skill manifest signedAt must be a valid ISO-8601 timestamp.',
      expectedDigestSha256,
      manifestDigestSha256: manifest.digestSha256,
      keyId: manifest.keyId,
      publisher: manifest.publisher,
    }
  }

  const keyRecord = input.trustedKeys.find((k) => k.keyId === manifest.keyId)
  if (!keyRecord) {
    return {
      ok: false,
      code: 'untrusted_key',
      reason: `Signing key "${manifest.keyId}" is not in the trusted publisher keyring.`,
      expectedDigestSha256,
      manifestDigestSha256: manifest.digestSha256,
      keyId: manifest.keyId,
      publisher: manifest.publisher,
    }
  }
  if (keyRecord.revokedAt) {
    return {
      ok: false,
      code: 'revoked_key',
      reason: `Signing key "${manifest.keyId}" was revoked at ${keyRecord.revokedAt}.`,
      expectedDigestSha256,
      manifestDigestSha256: manifest.digestSha256,
      keyId: manifest.keyId,
      publisher: manifest.publisher,
    }
  }

  const manifestSlug = normalizeSlug(manifest.slug)
  if (manifestSlug !== candidateSlug) {
    return {
      ok: false,
      code: 'identity_mismatch',
      reason: `Manifest slug "${manifestSlug}" does not match candidate slug "${candidateSlug}".`,
      expectedDigestSha256,
      manifestDigestSha256: manifest.digestSha256,
      keyId: manifest.keyId,
      publisher: manifest.publisher,
    }
  }

  if (manifest.digestSha256.toLowerCase() !== expectedDigestSha256.toLowerCase()) {
    return {
      ok: false,
      code: 'digest_mismatch',
      reason: 'Candidate skill content digest does not match signed manifest digestSha256.',
      expectedDigestSha256,
      manifestDigestSha256: manifest.digestSha256,
      keyId: manifest.keyId,
      publisher: manifest.publisher,
    }
  }

  try {
    const publicKey = createPublicKey(keyRecord.publicKeyPem)
    const payload = buildSigningPayload({
      slug: manifestSlug,
      version: manifest.version,
      publisher: manifest.publisher,
      keyId: manifest.keyId,
      signedAt: manifest.signedAt,
      digestSha256: manifest.digestSha256,
    })
    const trimmedSig = manifest.signatureBase64.trim()
    if (!STRICT_BASE64_RE.test(trimmedSig) || trimmedSig.length % 4 !== 0) {
      return {
        ok: false,
        code: 'invalid_signature',
        reason: 'Ed25519 signature must be strictly valid base64.',
        expectedDigestSha256,
        manifestDigestSha256: manifest.digestSha256,
        keyId: manifest.keyId,
        publisher: manifest.publisher,
      }
    }
    const sigBuf = Buffer.from(trimmedSig, 'base64')
    if (sigBuf.length !== 64) {
      return {
        ok: false,
        code: 'invalid_signature',
        reason: 'Ed25519 signature must decode to exactly 64 bytes.',
        expectedDigestSha256,
        manifestDigestSha256: manifest.digestSha256,
        keyId: manifest.keyId,
        publisher: manifest.publisher,
      }
    }
    const valid = cryptoVerify(null, payload, publicKey, sigBuf)
    if (!valid) {
      return {
        ok: false,
        code: 'invalid_signature',
        reason: 'Ed25519 signature verification failed.',
        expectedDigestSha256,
        manifestDigestSha256: manifest.digestSha256,
        keyId: manifest.keyId,
        publisher: manifest.publisher,
      }
    }
  } catch {
    return {
      ok: false,
      code: 'invalid_signature',
      reason: 'Ed25519 signature or public key is malformed.',
      expectedDigestSha256,
      manifestDigestSha256: manifest.digestSha256,
      keyId: manifest.keyId,
      publisher: manifest.publisher,
    }
  }

  return {
    ok: true,
    code: 'verified',
    reason: 'Skill provenance manifest signature and bundle digest verified.',
    expectedDigestSha256,
    manifestDigestSha256: manifest.digestSha256,
    keyId: manifest.keyId,
    publisher: manifest.publisher,
  }
}

export class SkillProvenanceStore {
  readonly filePath: string
  private readonly lockDir: string

  constructor(homeDir: string) {
    this.filePath = join(homeDir, 'skill-provenance.json')
    this.lockDir = join(homeDir, '.locks')
  }

  private emptyState(): SkillProvenanceFileShape {
    return {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      trustedKeys: [],
      pins: {},
    }
  }

  private async readState(): Promise<SkillProvenanceFileShape> {
    const read = await readJsonStateFile(this.filePath, { store: 'skill-provenance' })
    if (!read.ok) {
      if (read.corrupt && read.error instanceof CorruptStateFileError) throw read.error
      throw read.error
    }
    if (read.missing || read.value === null) return this.emptyState()
    assertKnownSchema(read.value, this.filePath)
    const parsed = read.value as Partial<SkillProvenanceFileShape>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return this.emptyState()
    }
    return {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      trustedKeys: Array.isArray(parsed.trustedKeys) ? parsed.trustedKeys : [],
      pins: parsed.pins && typeof parsed.pins === 'object' && !Array.isArray(parsed.pins) ? parsed.pins : {},
    }
  }

  private async writeState(state: SkillProvenanceFileShape): Promise<void> {
    await ensureDir(this.lockDir)
    await writeFileAtomic(this.filePath, JSON.stringify(state, null, 2) + '\n')
  }

  async listTrustedKeys(): Promise<TrustedSkillKeyRecord[]> {
    const state = await this.readState()
    return [...state.trustedKeys]
  }

  async addTrustedKey(input: {
    label: string
    publicKeyPem: string
    addedBy: string
  }): Promise<TrustedSkillKeyRecord> {
    const label = input.label.trim()
    const pem = input.publicKeyPem.trim()
    if (!label) throw new Error('Key label is required.')
    if (!pem) throw new Error('publicKeyPem is required.')
    if (/PRIVATE KEY/i.test(pem)) {
      throw new Error('Refusing private key material; register only Ed25519 public keys.')
    }
    const keyObj = createPublicKey(pem)
    if (keyObj.asymmetricKeyType !== 'ed25519') {
      throw new Error('Only Ed25519 public keys are supported for skill provenance.')
    }
    const normalizedPem = keyObj.export({ type: 'spki', format: 'pem' }).toString()
    const keyId = deriveKeyId(normalizedPem)

    return withLock(this.lockDir, 'skill-provenance', async () => {
      const state = await this.readState()
      const existing = state.trustedKeys.find((k) => k.keyId === keyId)
      if (existing) {
        existing.label = label
        existing.revokedAt = null
        await this.writeState(state)
        return existing
      }
      const record: TrustedSkillKeyRecord = {
        keyId,
        label,
        publicKeyPem: normalizedPem,
        addedBy: input.addedBy.trim() || 'operator',
        addedAt: new Date().toISOString(),
        revokedAt: null,
      }
      state.trustedKeys.push(record)
      await this.writeState(state)
      return record
    })
  }

  async revokeTrustedKey(keyId: string): Promise<TrustedSkillKeyRecord | null> {
    return withLock(this.lockDir, 'skill-provenance', async () => {
      const state = await this.readState()
      const record = state.trustedKeys.find((k) => k.keyId === keyId.trim())
      if (!record) return null
      record.revokedAt = new Date().toISOString()
      await this.writeState(state)
      return record
    })
  }

  async listPins(): Promise<SkillPinRecord[]> {
    const state = await this.readState()
    return Object.values(state.pins).sort((a, b) => a.slug.localeCompare(b.slug))
  }

  async pinSkill(input: SkillPinRecord): Promise<SkillPinRecord> {
    const slug = normalizeSlug(input.slug)
    const digestSha256 = input.digestSha256.trim().toLowerCase()
    if (!SHA256_HEX_RE.test(digestSha256)) {
      throw new Error('Pin digestSha256 must be a 64-character SHA-256 hex string.')
    }
    const pin: SkillPinRecord = { ...input, slug, digestSha256 }
    return withLock(this.lockDir, 'skill-provenance', async () => {
      const state = await this.readState()
      Object.defineProperty(state.pins, slug, {
        value: pin,
        enumerable: true,
        configurable: true,
        writable: true,
      })
      await this.writeState(state)
      return pin
    })
  }

  async checkInstalledDrift(skills: Pick<SkillStore, 'read'>): Promise<SkillDriftReport> {
    const pins = await this.listPins()
    const entries: SkillDriftEntry[] = []
    let verifiedCount = 0
    let driftedCount = 0
    let missingCount = 0

    for (const pin of pins) {
      let record: SkillRecord | null = null
      try {
        record = await skills.read(pin.slug, true)
      } catch {
        record = null
      }
      if (!record) {
        missingCount += 1
        entries.push({
          slug: pin.slug,
          pinnedDigestSha256: pin.digestSha256,
          currentDigestSha256: null,
          pinnedVersion: pin.version,
          currentVersion: null,
          publisher: pin.publisher,
          keyId: pin.keyId,
          status: 'missing',
        })
        continue
      }
      const currentDigestSha256 = computeSkillBundleDigest({
        slug: record.slug,
        name: record.name,
        description: record.description,
        instructions: record.instructions,
        version: pin.version,
        sourceUrl: pin.sourceUrl,
      })
      if (currentDigestSha256.toLowerCase() === pin.digestSha256.toLowerCase()) {
        verifiedCount += 1
        entries.push({
          slug: pin.slug,
          pinnedDigestSha256: pin.digestSha256,
          currentDigestSha256,
          pinnedVersion: pin.version,
          currentVersion: record.latestVersion ?? null,
          publisher: pin.publisher,
          keyId: pin.keyId,
          status: 'verified',
        })
      } else {
        driftedCount += 1
        entries.push({
          slug: pin.slug,
          pinnedDigestSha256: pin.digestSha256,
          currentDigestSha256,
          pinnedVersion: pin.version,
          currentVersion: record.latestVersion ?? null,
          publisher: pin.publisher,
          keyId: pin.keyId,
          status: 'drifted',
        })
      }
    }

    return {
      checked: entries.length,
      verifiedCount,
      driftedCount,
      missingCount,
      entries,
    }
  }

  async verifyAndInstallSignedSkill(input: {
    manifest: Partial<SignedSkillManifest> | null | undefined
    candidate: {
      slug?: string
      name: string
      description?: string | null
      instructions: string
      version?: string | null
      sourceUrl?: string | null
    }
    skills: Pick<SkillStore, 'save'>
    author: string
    dryRun?: boolean
  }): Promise<VerifyAndInstallSignedSkillResult> {
    const dryRun = input.dryRun !== false
    const candidateName = input.candidate.name.trim()
    if (!candidateName || !input.candidate.instructions.trim()) {
      return {
        ok: false,
        statusCode: 400,
        dryRun,
        verification: {
          ok: false,
          code: 'invalid_manifest',
          reason: 'Candidate must include non-empty name and instructions.',
          expectedDigestSha256: '',
          manifestDigestSha256: null,
          keyId: null,
          publisher: null,
        },
      }
    }

    const trustedKeys = await this.listTrustedKeys()
    const verification = verifySkillManifest({
      manifest: input.manifest,
      candidate: input.candidate,
      trustedKeys,
    })
    if (!verification.ok) {
      return {
        ok: false,
        statusCode: 422,
        dryRun,
        verification,
      }
    }

    if (dryRun) {
      return {
        ok: true,
        statusCode: 200,
        dryRun: true,
        verification,
      }
    }

    const version = normalizeText(input.candidate.version) || input.manifest!.version || 'v1'
    const slug = normalizeSlug(input.candidate.slug || candidateName)
    const saved = await input.skills.save({
      name: normalizeInlineField(candidateName),
      slug,
      description: normalizeInlineField(input.candidate.description),
      instructions: input.candidate.instructions,
      overwrite: true,
      author: input.author,
      source: `signed:${verification.publisher}`,
      sourceUrl: normalizeInlineField(input.candidate.sourceUrl) || undefined,
      reason: `Verified Ed25519 provenance (${verification.keyId})`,
    })
    const pin = await this.pinSkill({
      slug: saved.record.slug,
      version,
      publisher: verification.publisher!,
      keyId: verification.keyId!,
      digestSha256: verification.expectedDigestSha256,
      sourceUrl: normalizeInlineField(input.candidate.sourceUrl) || null,
      pinnedAt: new Date().toISOString(),
      pinnedBy: input.author,
    })

    return {
      ok: true,
      statusCode: 201,
      dryRun: false,
      verification,
      savedSlug: saved.record.slug,
      savedVersion: saved.record.latestVersion ?? `v${saved.version.version}`,
      pin,
    }
  }
}
