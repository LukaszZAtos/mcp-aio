import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  scrypt,
  sign as cryptoSign,
  verify as cryptoVerify,
} from 'node:crypto'
import { chmod, readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

// R297: scrypt runs on the libuv thread pool so key setup during store init
// does not block the main thread (and the HTTP listener) for ~60 ms.
const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { corruptionSummary, quarantineDirFor, quarantineFile, type CorruptSummary } from './quarantine.js'
import type { GraphStore, KnowledgeEdge } from './graph.js'
import type { MemoryRecord, MemoryStore } from './memory.js'
import type { SkillRecord, SkillStore } from './skills.js'

export type AutoSnapshotMilestone =
  | 'dojo_run_succeeded'
  | 'eval_suite_passed'
  | 'skill_evolved'
  | 'collab_resolved'
  | 'manual_checkpoint'
  | 'pre_restore_safety'

export const ALL_AUTO_MILESTONES: AutoSnapshotMilestone[] = [
  'dojo_run_succeeded',
  'eval_suite_passed',
  'skill_evolved',
  'collab_resolved',
]

export interface SnapshotAutoConfig {
  enabled: boolean
  triggers: AutoSnapshotMilestone[]
  maxRetained: number
  dedupeIdenticalState: boolean
  updatedAt: string
}

export interface SnapshotSkillEntry {
  slug: string
  name: string
  description: string
  instructions: string
  latestVersion: string
  versionCount: number
  author: string | null
  authors: string[]
  source: string | null
  sourceUrl: string | null
  updatedAt: string
  contentHash: string
}

export interface SnapshotStatePayload {
  memories: MemoryRecord[]
  graphEdges: KnowledgeEdge[]
  skills: SnapshotSkillEntry[]
}

export interface SnapshotCounts {
  memories: number
  graphEdges: number
  skills: number
}

export interface SnapshotSignatureEnvelope {
  algorithm: 'Ed25519'
  hashAlgorithm: 'SHA-256'
  keyId: string
  publicKeyFingerprint: string
  publicKeyPem: string
  memoryDigest: string
  graphDigest: string
  skillsDigest: string
  stateRootHash: string
  previousSnapshotId: string | null
  previousStateRootHash: string | null
  signature: string
  signedAt: string
}

export interface WorkspaceSnapshotSummary {
  id: string
  label: string
  milestone: AutoSnapshotMilestone
  runId: string | null
  sessionId: string | null
  evalId: string | null
  skillSlug: string | null
  triggeredBy: string
  counts: SnapshotCounts
  envelope: SnapshotSignatureEnvelope
  createdAt: string
}

export interface WorkspaceSnapshotRecord extends WorkspaceSnapshotSummary {
  payload: SnapshotStatePayload
}

export interface SnapshotVerificationResult {
  snapshotId: string
  valid: boolean
  signatureValid: boolean
  digestsValid: boolean
  chainValid: boolean
  checkedAt: string
  algorithm: 'Ed25519'
  publicKeyFingerprint: string
  computed: {
    memoryDigest: string
    graphDigest: string
    skillsDigest: string
    stateRootHash: string
  }
  recorded: {
    memoryDigest: string
    graphDigest: string
    skillsDigest: string
    stateRootHash: string
  }
  tamperedComponents: Array<'memory' | 'graph' | 'skills' | 'state_root' | 'signature' | 'chain'>
  reason: string
}

export interface SnapshotWorkspaceDiff {
  snapshotId: string
  identicalToLive: boolean
  memories: {
    addedInLive: string[]
    removedInLive: string[]
    modifiedInLive: string[]
  }
  skills: {
    addedInLive: string[]
    removedInLive: string[]
    modifiedInLive: string[]
  }
  graphEdges: {
    addedInLive: number
    removedInLive: number
  }
}

interface EncryptedSigningKeyFile {
  version: 1
  keyId: string
  publicKeyPem: string
  publicKeyFingerprint: string
  saltHex: string
  ivHex: string
  tagHex: string
  encryptedPrivateKeyHex: string
  createdAt: string
}

function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex')
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(',')}]`
  }
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return `{${keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(',')}}`
}

function computeDigests(
  id: string,
  milestone: AutoSnapshotMilestone,
  createdAt: string,
  previousSnapshotId: string | null,
  previousStateRootHash: string | null,
  payload: SnapshotStatePayload,
): {
  memoryDigest: string
  graphDigest: string
  skillsDigest: string
  stateRootHash: string
  signingPayload: string
} {
  const sortedMemories = [...payload.memories].sort((a, b) => a.key.localeCompare(b.key))
  const sortedEdges = [...payload.graphEdges].sort((a, b) => a.id.localeCompare(b.id))
  const sortedSkills = [...payload.skills].sort((a, b) => a.slug.localeCompare(b.slug))

  const memoryDigest = sha256Hex(canonicalJson(sortedMemories))
  const graphDigest = sha256Hex(canonicalJson(sortedEdges))
  const skillsDigest = sha256Hex(canonicalJson(sortedSkills))

  const stateRootHash = sha256Hex(
    canonicalJson({
      memoryDigest,
      graphDigest,
      skillsDigest,
      counts: {
        memories: sortedMemories.length,
        graphEdges: sortedEdges.length,
        skills: sortedSkills.length,
      },
    }),
  )

  const signingPayload = canonicalJson({
    domain: 'mcp-aio.workspace-snapshot.v1',
    id,
    milestone,
    createdAt,
    previousSnapshotId,
    previousStateRootHash,
    memoryDigest,
    graphDigest,
    skillsDigest,
    stateRootHash,
  })

  return {
    memoryDigest,
    graphDigest,
    skillsDigest,
    stateRootHash,
    signingPayload,
  }
}

export class SnapshotStore {
  private readonly itemsDir: string
  private readonly configFile: string
  private readonly keyFile: string
  private readonly masterFile: string
  private readonly lockDir: string
  private initPromise: Promise<void> | null = null

  constructor(
    private readonly dir: string,
    private readonly secretSeed = '',
  ) {
    this.itemsDir = join(dir, 'checkpoints')
    this.configFile = join(dir, 'config.json')
    this.keyFile = join(dir, '.signing-key.json')
    this.masterFile = join(dir, '.signing-master')
    this.lockDir = join(dir, '.locks')
  }

  /** Unreadable checkpoints of this store, already moved out of the way. */
  corruption(): CorruptSummary {
    return corruptionSummary('snapshots')
  }

  /**
   * Reads every checkpoint once so unreadable ones move to quarantine at
   * startup. R349: this does not derive the signing key; init() runs on the
   * first snapshot operation instead.
   */
  async scanCorruption(): Promise<CorruptSummary> {
    const files = await readdir(this.itemsDir, { withFileTypes: true }).catch(() => [])
    for (const entry of files) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const filePath = join(this.itemsDir, entry.name)
      const raw = await readTextFile(filePath)
      if (!raw) continue
      const key = entry.name.replace(/\.json$/i, '')
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        await this.quarantine(filePath, key, 'invalid JSON')
        continue
      }
      const record = parsed as WorkspaceSnapshotRecord
      if (!record || typeof record.id !== 'string' || !record.envelope) {
        await this.quarantine(filePath, key, 'record does not match the schema')
      }
    }
    return this.corruption()
  }

  private async quarantine(filePath: string, key: string, reason: 'invalid JSON' | 'record does not match the schema'): Promise<void> {
    await quarantineFile({
      store: 'snapshots',
      key,
      file: filePath,
      reason,
      quarantineDir: quarantineDirFor(this.itemsDir, 'snapshots'),
    })
  }

  async init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.runInit().catch((error) => {
        this.initPromise = null
        throw error
      })
    }
    return this.initPromise
  }

  private async runInit(): Promise<void> {
    await ensureDir(this.dir)
    await ensureDir(this.itemsDir)
    await this.ensureSigningKeyPair()
    const cfgRaw = await readTextFile(this.configFile)
    if (!cfgRaw) {
      const initialCfg: SnapshotAutoConfig = {
        enabled: true,
        triggers: [...ALL_AUTO_MILESTONES],
        maxRetained: 40,
        dedupeIdenticalState: true,
        updatedAt: new Date().toISOString(),
      }
      await writeFileAtomic(this.configFile, `${JSON.stringify(initialCfg, null, 2)}\n`)
    }
  }

  private async resolveKekSeed(): Promise<string> {
    if (this.secretSeed.trim()) return this.secretSeed.trim()
    const existing = await readTextFile(this.masterFile)
    if (existing && existing.trim().length >= 32) return existing.trim()
    const generated = randomBytes(32).toString('hex')
    await writeFileAtomic(this.masterFile, generated)
    await chmod(this.masterFile, 0o600).catch(() => undefined)
    return generated
  }

  private async ensureSigningKeyPair(): Promise<{
    keyId: string
    publicKeyPem: string
    publicKeyFingerprint: string
    privateKeyPem: string
  }> {
    return withLock(this.lockDir, 'snapshot-signing-key', async () => {
      const kekSeed = await this.resolveKekSeed()
      const raw = await readTextFile(this.keyFile)
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as EncryptedSigningKeyFile
          const aesKey = await scryptAsync(kekSeed, Buffer.from(parsed.saltHex, 'hex'), 32)
          const decipher = createDecipheriv('aes-256-gcm', aesKey, Buffer.from(parsed.ivHex, 'hex'))
          decipher.setAuthTag(Buffer.from(parsed.tagHex, 'hex'))
          const dec = Buffer.concat([
            decipher.update(Buffer.from(parsed.encryptedPrivateKeyHex, 'hex')),
            decipher.final(),
          ]).toString('utf8')
          return {
            keyId: parsed.keyId,
            publicKeyPem: parsed.publicKeyPem,
            publicKeyFingerprint: parsed.publicKeyFingerprint,
            privateKeyPem: dec,
          }
        } catch {
          // Regenerate if master seed rotated
        }
      }

      const { publicKey, privateKey } = generateKeyPairSync('ed25519')
      const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
      const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
      const spkiDer = publicKey.export({ type: 'spki', format: 'der' })
      const fingerprintHex = createHash('sha256').update(spkiDer).digest('hex')
      const publicKeyFingerprint = `ed25519:${fingerprintHex.slice(0, 24)}`
      const keyId = `key_${fingerprintHex.slice(0, 12)}`

      const salt = randomBytes(16)
      const iv = randomBytes(12)
      const aesKey = await scryptAsync(kekSeed, salt, 32)
      const cipher = createCipheriv('aes-256-gcm', aesKey, iv)
      const enc = Buffer.concat([cipher.update(privateKeyPem, 'utf8'), cipher.final()])
      const tag = cipher.getAuthTag()

      const stored: EncryptedSigningKeyFile = {
        version: 1,
        keyId,
        publicKeyPem,
        publicKeyFingerprint,
        saltHex: salt.toString('hex'),
        ivHex: iv.toString('hex'),
        tagHex: tag.toString('hex'),
        encryptedPrivateKeyHex: enc.toString('hex'),
        createdAt: new Date().toISOString(),
      }
      await writeFileAtomic(this.keyFile, `${JSON.stringify(stored, null, 2)}\n`)
      await chmod(this.keyFile, 0o600).catch(() => undefined)

      return {
        keyId,
        publicKeyPem,
        publicKeyFingerprint,
        privateKeyPem,
      }
    })
  }

  async getPublicKeyInfo(): Promise<{
    keyId: string
    publicKeyFingerprint: string
    publicKeyPem: string
  }> {
    await this.init()
    const key = await this.ensureSigningKeyPair()
    return {
      keyId: key.keyId,
      publicKeyFingerprint: key.publicKeyFingerprint,
      publicKeyPem: key.publicKeyPem,
    }
  }

  /**
   * Sign one canonical payload with the checkpoint key. The audit bundle uses
   * the same Ed25519 key as the checkpoints, so whoever can verify a snapshot
   * can verify a bundle with the key the bundle carries.
   */
  async signCanonicalPayload(payload: string): Promise<{
    keyId: string
    publicKeyFingerprint: string
    publicKeyPem: string
    signature: string
    signedAt: string
  }> {
    await this.init()
    const key = await this.ensureSigningKeyPair()
    const sigBuf = cryptoSign(null, Buffer.from(payload, 'utf8'), createPrivateKey(key.privateKeyPem))
    return {
      keyId: key.keyId,
      publicKeyFingerprint: key.publicKeyFingerprint,
      publicKeyPem: key.publicKeyPem,
      signature: sigBuf.toString('base64url'),
      signedAt: new Date().toISOString(),
    }
  }

  async getConfig(): Promise<SnapshotAutoConfig> {
    await this.init()
    const raw = await readTextFile(this.configFile)
    if (!raw) {
      return {
        enabled: true,
        triggers: [...ALL_AUTO_MILESTONES],
        maxRetained: 40,
        dedupeIdenticalState: true,
        updatedAt: new Date().toISOString(),
      }
    }
    try {
      const parsed = JSON.parse(raw) as Partial<SnapshotAutoConfig>
      return {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
        triggers: Array.isArray(parsed.triggers)
          ? (parsed.triggers.filter((t): t is AutoSnapshotMilestone =>
              ALL_AUTO_MILESTONES.includes(t as AutoSnapshotMilestone),
            ) as AutoSnapshotMilestone[])
          : [...ALL_AUTO_MILESTONES],
        maxRetained: typeof parsed.maxRetained === 'number' ? Math.max(5, Math.min(200, parsed.maxRetained)) : 40,
        dedupeIdenticalState: typeof parsed.dedupeIdenticalState === 'boolean' ? parsed.dedupeIdenticalState : true,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      }
    } catch {
      return {
        enabled: true,
        triggers: [...ALL_AUTO_MILESTONES],
        maxRetained: 40,
        dedupeIdenticalState: true,
        updatedAt: new Date().toISOString(),
      }
    }
  }

  async updateConfig(patch: Partial<Omit<SnapshotAutoConfig, 'updatedAt'>>): Promise<SnapshotAutoConfig> {
    return withLock(this.lockDir, 'snapshot-config', async () => {
      const current = await this.getConfig()
      const next: SnapshotAutoConfig = {
        enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
        triggers: Array.isArray(patch.triggers)
          ? patch.triggers.filter((t): t is AutoSnapshotMilestone =>
              ALL_AUTO_MILESTONES.includes(t as AutoSnapshotMilestone),
            )
          : current.triggers,
        maxRetained:
          typeof patch.maxRetained === 'number'
            ? Math.max(5, Math.min(200, Math.round(patch.maxRetained)))
            : current.maxRetained,
        dedupeIdenticalState:
          typeof patch.dedupeIdenticalState === 'boolean' ? patch.dedupeIdenticalState : current.dedupeIdenticalState,
        updatedAt: new Date().toISOString(),
      }
      await writeFileAtomic(this.configFile, `${JSON.stringify(next, null, 2)}\n`)
      return next
    })
  }

  private async captureCurrentPayload(deps: {
    memory: MemoryStore
    graph: GraphStore
    skills: SkillStore
  }): Promise<SnapshotStatePayload> {
    const [memories, graphEdges, skillMetas] = await Promise.all([
      deps.memory.list(),
      deps.graph.listEdges(),
      deps.skills.list(),
    ])
    const fullSkills = await Promise.all(skillMetas.map((s) => deps.skills.read(s.slug, true)))
    if (fullSkills.some(skill => !skill)) throw new Error('incomplete_snapshot_skills')
    const skills: SnapshotSkillEntry[] = fullSkills
      .filter((s): s is SkillRecord => s !== null)
      .map((s) => ({
        slug: s.slug,
        name: s.name,
        description: s.description,
        instructions: s.instructions,
        latestVersion: s.latestVersion ?? 'v1',
        versionCount: s.versionCount ?? 1,
        author: s.author,
        authors: s.authors,
        source: s.source,
        sourceUrl: s.sourceUrl,
        updatedAt: s.updatedAt,
        contentHash: sha256Hex(`${s.description}\n---\n${s.instructions}`).slice(0, 16),
      }))
      .sort((a, b) => a.slug.localeCompare(b.slug))

    return {
      memories: [...memories].sort((a, b) => a.key.localeCompare(b.key)),
      graphEdges: [...graphEdges].sort((a, b) => a.id.localeCompare(b.id)),
      skills,
    }
  }

  private toSummary(record: WorkspaceSnapshotRecord): WorkspaceSnapshotSummary {
    return {
      id: record.id,
      label: record.label,
      milestone: record.milestone,
      runId: record.runId,
      sessionId: record.sessionId,
      evalId: record.evalId,
      skillSlug: record.skillSlug,
      triggeredBy: record.triggeredBy,
      counts: record.counts,
      envelope: record.envelope,
      createdAt: record.createdAt,
    }
  }

  async list(limit = 50): Promise<WorkspaceSnapshotSummary[]> {
    await this.init()
    const files = await readdir(this.itemsDir, { withFileTypes: true }).catch(() => [])
    const items: WorkspaceSnapshotSummary[] = []
    for (const entry of files) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const filePath = join(this.itemsDir, entry.name)
      const raw = await readTextFile(filePath)
      if (!raw) continue
      const key = entry.name.replace(/\.json$/i, '')
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        await this.quarantine(filePath, key, 'invalid JSON')
        continue
      }
      const record = parsed as WorkspaceSnapshotRecord
      if (!record || typeof record.id !== 'string' || !record.envelope) {
        await this.quarantine(filePath, key, 'record does not match the schema')
        continue
      }
      items.push(this.toSummary(record))
    }
    return items
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
      .slice(0, Math.max(1, Math.min(limit, 200)))
  }

  async get(id: string): Promise<WorkspaceSnapshotRecord | null> {
    await this.init()
    const clean = id.trim()
    if (!/^snap_[a-z0-9_]+$/i.test(clean)) return null
    const filePath = join(this.itemsDir, `${clean}.json`)
    const raw = await readTextFile(filePath)
    if (!raw) return null
    let parsed: WorkspaceSnapshotRecord
    try {
      parsed = JSON.parse(raw) as WorkspaceSnapshotRecord
    } catch {
      await this.quarantine(filePath, clean, 'invalid JSON')
      return null
    }
    if (!parsed || typeof parsed.id !== 'string' || !parsed.payload || !parsed.envelope) {
      await this.quarantine(filePath, clean, 'record does not match the schema')
      return null
    }
    return parsed
  }

  async createCheckpoint(
    deps: { memory: MemoryStore; graph: GraphStore; skills: SkillStore },
    input: {
      label: string
      milestone: AutoSnapshotMilestone
      triggeredBy: string
      runId?: string | null
      sessionId?: string | null
      evalId?: string | null
      skillSlug?: string | null
      force?: boolean
    },
  ): Promise<{
    created: boolean
    snapshot: WorkspaceSnapshotSummary
    skippedReason?: string
  }> {
    await this.init()
    return withLock(this.lockDir, 'snapshot-write', async () => {
      const cfg = await this.getConfig()
      const isAutoMilestone = ALL_AUTO_MILESTONES.includes(input.milestone)
      if (isAutoMilestone && !input.force) {
        if (!cfg.enabled) {
          const existing = (await this.list(1))[0]
          if (existing) {
            return {
              created: false,
              snapshot: existing,
              skippedReason: 'Auto-snapshot is disabled in the configuration.',
            }
          }
        }
        if (!cfg.triggers.includes(input.milestone)) {
          const existing = (await this.list(1))[0]
          if (existing) {
            return {
              created: false,
              snapshot: existing,
              skippedReason: `Trigger ${input.milestone} is disabled.`,
            }
          }
        }
      }

      const recent = await this.list(200)
      const latest = recent[0] ?? null
      const payload = await this.captureCurrentPayload(deps)
      const now = new Date().toISOString()
      const id = `snap_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`

      const digests = computeDigests(
        id,
        input.milestone,
        now,
        latest?.id ?? null,
        latest?.envelope.stateRootHash ?? null,
        payload,
      )

      if (
        isAutoMilestone &&
        !input.force &&
        cfg.dedupeIdenticalState &&
        latest &&
        latest.envelope.stateRootHash === digests.stateRootHash
      ) {
        return {
          created: false,
          snapshot: latest,
          skippedReason: 'Memory, graph and skill state is unchanged since the last signed checkpoint.',
        }
      }

      const signingKey = await this.ensureSigningKeyPair()
      const privKeyObj = createPrivateKey(signingKey.privateKeyPem)
      const sigBuf = cryptoSign(null, Buffer.from(digests.signingPayload, 'utf8'), privKeyObj)

      const record: WorkspaceSnapshotRecord = {
        id,
        label: input.label.trim().slice(0, 200) || `Checkpoint ${id}`,
        milestone: input.milestone,
        runId: input.runId ?? null,
        sessionId: input.sessionId ?? null,
        evalId: input.evalId ?? null,
        skillSlug: input.skillSlug ?? null,
        triggeredBy: input.triggeredBy.trim() || 'system',
        counts: {
          memories: payload.memories.length,
          graphEdges: payload.graphEdges.length,
          skills: payload.skills.length,
        },
        envelope: {
          algorithm: 'Ed25519',
          hashAlgorithm: 'SHA-256',
          keyId: signingKey.keyId,
          publicKeyFingerprint: signingKey.publicKeyFingerprint,
          publicKeyPem: signingKey.publicKeyPem,
          memoryDigest: digests.memoryDigest,
          graphDigest: digests.graphDigest,
          skillsDigest: digests.skillsDigest,
          stateRootHash: digests.stateRootHash,
          previousSnapshotId: latest?.id ?? null,
          previousStateRootHash: latest?.envelope.stateRootHash ?? null,
          signature: sigBuf.toString('base64url'),
          signedAt: now,
        },
        payload,
        createdAt: now,
      }

      await writeFileAtomic(join(this.itemsDir, `${id}.json`), `${JSON.stringify(record, null, 2)}\n`)

      // Prune oldest snapshots beyond maxRetained
      const allAfter = await this.list(250)
      if (allAfter.length > cfg.maxRetained) {
        const toPrune = allAfter.slice(cfg.maxRetained)
        for (const old of toPrune) {
          await unlink(join(this.itemsDir, `${old.id}.json`)).catch(() => undefined)
        }
      }

      return { created: true, snapshot: this.toSummary(record) }
    })
  }

  async verifySnapshot(id: string): Promise<SnapshotVerificationResult | null> {
    const record = await this.get(id)
    if (!record) return null

    const recomputed = computeDigests(
      record.id,
      record.milestone,
      record.createdAt,
      record.envelope.previousSnapshotId,
      record.envelope.previousStateRootHash,
      record.payload,
    )

    const tampered: SnapshotVerificationResult['tamperedComponents'] = []
    if (recomputed.memoryDigest !== record.envelope.memoryDigest) tampered.push('memory')
    if (recomputed.graphDigest !== record.envelope.graphDigest) tampered.push('graph')
    if (recomputed.skillsDigest !== record.envelope.skillsDigest) tampered.push('skills')
    if (recomputed.stateRootHash !== record.envelope.stateRootHash) tampered.push('state_root')

    let signatureValid = false
    try {
      const pubKey = createPublicKey(record.envelope.publicKeyPem)
      const sigBytes = Buffer.from(record.envelope.signature, 'base64url')
      signatureValid = cryptoVerify(null, Buffer.from(recomputed.signingPayload, 'utf8'), pubKey, sigBytes)
    } catch {
      signatureValid = false
    }
    if (!signatureValid) tampered.push('signature')

    let chainValid = true
    if (record.envelope.previousSnapshotId) {
      const prev = await this.get(record.envelope.previousSnapshotId)
      if (prev && prev.envelope.stateRootHash !== record.envelope.previousStateRootHash) {
        chainValid = false
        tampered.push('chain')
      }
    }

    const digestsValid =
      recomputed.memoryDigest === record.envelope.memoryDigest &&
      recomputed.graphDigest === record.envelope.graphDigest &&
      recomputed.skillsDigest === record.envelope.skillsDigest &&
      recomputed.stateRootHash === record.envelope.stateRootHash

    const valid = digestsValid && signatureValid && chainValid
    return {
      snapshotId: record.id,
      valid,
      signatureValid,
      digestsValid,
      chainValid,
      checkedAt: new Date().toISOString(),
      algorithm: 'Ed25519',
      publicKeyFingerprint: record.envelope.publicKeyFingerprint,
      computed: {
        memoryDigest: recomputed.memoryDigest,
        graphDigest: recomputed.graphDigest,
        skillsDigest: recomputed.skillsDigest,
        stateRootHash: recomputed.stateRootHash,
      },
      recorded: {
        memoryDigest: record.envelope.memoryDigest,
        graphDigest: record.envelope.graphDigest,
        skillsDigest: record.envelope.skillsDigest,
        stateRootHash: record.envelope.stateRootHash,
      },
      tamperedComponents: tampered,
      reason: valid
        ? 'The Ed25519 cryptographic signature and all SHA-256 digests (memory, knowledge graph, skills) are consistent.'
        : `Integrity violation detected in the components: ${tampered.join(', ')}.`,
    }
  }

  async diffWithWorkspace(
    id: string,
    deps: { memory: MemoryStore; graph: GraphStore; skills: SkillStore },
  ): Promise<SnapshotWorkspaceDiff | null> {
    const record = await this.get(id)
    if (!record) return null
    const live = await this.captureCurrentPayload(deps)

    const snapMemMap = new Map(record.payload.memories.map((m) => [m.key, m.value]))
    const liveMemMap = new Map(live.memories.map((m) => [m.key, m.value]))
    const addedMem: string[] = []
    const removedMem: string[] = []
    const modifiedMem: string[] = []

    for (const [k, v] of liveMemMap) {
      if (!snapMemMap.has(k)) addedMem.push(k)
      else if (snapMemMap.get(k) !== v) modifiedMem.push(k)
    }
    for (const k of snapMemMap.keys()) {
      if (!liveMemMap.has(k)) removedMem.push(k)
    }

    const snapSkillMap = new Map(record.payload.skills.map((s) => [s.slug, s.contentHash]))
    const liveSkillMap = new Map(live.skills.map((s) => [s.slug, s.contentHash]))
    const addedSkills: string[] = []
    const removedSkills: string[] = []
    const modifiedSkills: string[] = []

    for (const [slug, hash] of liveSkillMap) {
      if (!snapSkillMap.has(slug)) addedSkills.push(slug)
      else if (snapSkillMap.get(slug) !== hash) modifiedSkills.push(slug)
    }
    for (const slug of snapSkillMap.keys()) {
      if (!liveSkillMap.has(slug)) removedSkills.push(slug)
    }

    const snapEdgeIds = new Set(record.payload.graphEdges.map((e) => e.id))
    const liveEdgeIds = new Set(live.graphEdges.map((e) => e.id))
    let addedEdges = 0
    let removedEdges = 0
    for (const eid of liveEdgeIds) {
      if (!snapEdgeIds.has(eid)) addedEdges += 1
    }
    for (const eid of snapEdgeIds) {
      if (!liveEdgeIds.has(eid)) removedEdges += 1
    }

    const identicalToLive =
      addedMem.length === 0 &&
      removedMem.length === 0 &&
      modifiedMem.length === 0 &&
      addedSkills.length === 0 &&
      removedSkills.length === 0 &&
      modifiedSkills.length === 0 &&
      addedEdges === 0 &&
      removedEdges === 0

    return {
      snapshotId: record.id,
      identicalToLive,
      memories: {
        addedInLive: addedMem,
        removedInLive: removedMem,
        modifiedInLive: modifiedMem,
      },
      skills: {
        addedInLive: addedSkills,
        removedInLive: removedSkills,
        modifiedInLive: modifiedSkills,
      },
      graphEdges: {
        addedInLive: addedEdges,
        removedInLive: removedEdges,
      },
    }
  }

  async restoreSnapshot(
    id: string,
    deps: { memory: MemoryStore; graph: GraphStore; skills: SkillStore },
    actor = 'operator',
  ): Promise<{
    restoredSnapshot: WorkspaceSnapshotSummary
    safetyBackupSnapshot: WorkspaceSnapshotSummary
    restoredCounts: SnapshotCounts
  }> {
    const verification = await this.verifySnapshot(id)
    if (!verification) {
      throw new Error(`No checkpoint "${id}" found.`)
    }
    if (!verification.valid) {
      throw new Error(
        `Refused to restore checkpoint "${id}": Ed25519 signature verification failed (${verification.reason}).`,
      )
    }
    const record = await this.get(id)
    if (!record) throw new Error(`No checkpoint data "${id}" found.`)

    const targetSlugs = new Set<string>()
    for (const skill of record.payload.skills) {
      await deps.skills.validateSnapshotSlug(skill.slug)
      if (targetSlugs.has(skill.slug)) throw new Error('duplicate_snapshot_skill_slug')
      targetSlugs.add(skill.slug)
    }

    // 1. Create a signed safety backup before mutating live stores
    const backup = await this.createCheckpoint(deps, {
      label: `Backup copy before restoring ${record.id}`,
      milestone: 'pre_restore_safety',
      triggeredBy: actor,
      force: true,
    })

    // 2. Memory and graph are separate restore steps.
    await deps.memory.replaceAll(record.payload.memories)
    await deps.graph.replaceAllEdges(record.payload.graphEdges)

    // 3. Synchronize skills (restore snapshot skills and remove skills created after snapshot)
    const currentSkills = await deps.skills.list()
    for (const snapSkill of record.payload.skills) {
      await deps.skills.save({
        name: snapSkill.name,
        description: snapSkill.description,
        instructions: snapSkill.instructions,
        overwrite: true,
        author: actor,
        source: snapSkill.source ?? undefined,
        sourceUrl: snapSkill.sourceUrl ?? undefined,
        reason: `Restored from signed snapshot ${record.id}`,
      }, snapSkill.slug)
    }
    // Never remove live skills before all target writes have succeeded.
    for (const liveSkill of currentSkills) {
      if (!targetSlugs.has(liveSkill.slug)) await deps.skills.archiveForRestore(liveSkill.slug, backup.snapshot.id)
    }

    return {
      restoredSnapshot: this.toSummary(record),
      safetyBackupSnapshot: backup.snapshot,
      restoredCounts: record.counts,
    }
  }

  async delete(id: string): Promise<boolean> {
    await this.init()
    const clean = id.trim()
    if (!/^snap_[a-z0-9_]+$/i.test(clean)) return false
    return withLock(this.lockDir, 'snapshot-write', async () => {
      try {
        await unlink(join(this.itemsDir, `${clean}.json`))
        return true
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return false
        throw err
      }
    })
  }
}
