import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  scryptSync,
  sign as cryptoSign,
  verify as cryptoVerify,
} from 'node:crypto'
import { chmod, readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import type { GraphStore, KnowledgeEdge } from './graph.js'
import type { MemoryRecord, MemoryStore } from './memory.js'
import { RestoreJournal } from './restore-journal.js'
import type { SkillStore } from './skills.js'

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

  async init(): Promise<void> {
    await ensureDir(this.dir)
    await ensureDir(this.itemsDir)
    await this.ensureSigningKeyPair()
    const cfgRaw = await readTextFile(this.configFile)
    if (cfgRaw === null) {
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
          const aesKey = scryptSync(kekSeed, Buffer.from(parsed.saltHex, 'hex'), 32)
          const decipher = createDecipheriv(
            'aes-256-gcm',
            aesKey,
            Buffer.from(parsed.ivHex, 'hex'),
          )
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
      const aesKey = scryptSync(kekSeed, salt, 32)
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

  async getPublicKeyInfo(): Promise<{ keyId: string; publicKeyFingerprint: string; publicKeyPem: string }> {
    const key = await this.ensureSigningKeyPair()
    return {
      keyId: key.keyId,
      publicKeyFingerprint: key.publicKeyFingerprint,
      publicKeyPem: key.publicKeyPem,
    }
  }

  async getConfig(): Promise<SnapshotAutoConfig> {
    await this.init()
    const raw = await readTextFile(this.configFile)
    if (!raw) throw new Error('Brak konfiguracji automatycznych kopii.')
    try {
      const parsed = JSON.parse(raw) as Partial<SnapshotAutoConfig>
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
          (parsed.enabled !== undefined && typeof parsed.enabled !== 'boolean') ||
          (parsed.triggers !== undefined && !Array.isArray(parsed.triggers)) ||
          (parsed.maxRetained !== undefined && !Number.isInteger(parsed.maxRetained))) {
        throw new Error('Invalid snapshot config')
      }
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
      throw new Error('Nieprawidłowa konfiguracja automatycznych kopii.')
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
          typeof patch.dedupeIdenticalState === 'boolean'
            ? patch.dedupeIdenticalState
            : current.dedupeIdenticalState,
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
      deps.memory.listForSnapshot(),
      deps.graph.listEdges(),
      deps.skills.list(),
    ])
    const fullSkills = await Promise.all(skillMetas.map(async ({ slug }) => {
      const skill = await deps.skills.read(slug)
      if (!skill || skill.slug !== slug) throw new Error(`Nie można odczytać umiejętności "${slug}" podczas tworzenia kopii.`)
      return skill
    }))
    const skills: SnapshotSkillEntry[] = fullSkills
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
    const items = await this.listAllSummaries()
    return items.slice(0, Math.max(1, Math.min(limit, 200)))
  }

  private async listAllSummaries(): Promise<WorkspaceSnapshotSummary[]> {
    const files = await readdir(this.itemsDir, { withFileTypes: true })
    const items: WorkspaceSnapshotSummary[] = []
    for (const entry of files) {
      if (!entry.isFile() || !/^snap_[a-z0-9_]+\.json$/i.test(entry.name)) continue
      const raw = await readTextFile(join(this.itemsDir, entry.name))
      if (!raw) continue
      try {
        const parsed = JSON.parse(raw) as WorkspaceSnapshotRecord
        if (parsed && entry.name === `${parsed.id}.json` && typeof parsed.createdAt === 'string' && parsed.envelope) {
          items.push(this.toSummary(parsed))
        }
      } catch {
        // skip malformed file
      }
    }
    return items
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
  }

  async get(id: string): Promise<WorkspaceSnapshotRecord | null> {
    const clean = id.trim()
    if (!/^snap_[a-z0-9_]+$/i.test(clean)) return null
    const raw = await readTextFile(join(this.itemsDir, `${clean}.json`))
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw) as WorkspaceSnapshotRecord
      if (!parsed || parsed.id !== clean || !parsed.payload || !parsed.envelope) return null
      return parsed
    } catch {
      return null
    }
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
  ): Promise<
    | { created: true; snapshot: WorkspaceSnapshotSummary }
    | { created: false; snapshot: WorkspaceSnapshotSummary | null; skippedReason: string }
  > {
    await this.init()
    return withLock(this.lockDir, 'snapshot-write', async () => {
      const cfg = await this.getConfig()
      const isAutoMilestone = ALL_AUTO_MILESTONES.includes(input.milestone)
      if (isAutoMilestone && !input.force && (!cfg.enabled || !cfg.triggers.includes(input.milestone))) {
        return {
          created: false,
          snapshot: (await this.list(1))[0] ?? null,
          skippedReason: cfg.enabled
            ? `Wyzwalacz ${input.milestone} jest wyłączony.`
            : 'Auto-Snapshot jest wyłączony w konfiguracji.',
        }
      }

      const recent = await this.listAllSummaries()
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
          skippedReason: 'Stan pamięci, grafu i skilli nie uległ zmianie od ostatniego podpisanego punktu kontrolnego.',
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

      // The write lock protects the full pre-write inventory. Reserve one slot
      // for this checkpoint even when several timestamps are identical.
      for (const old of recent.slice(cfg.maxRetained - 1)) {
        await unlink(join(this.itemsDir, `${old.id}.json`)).catch(() => {
          console.error('Nie udało się usunąć starej kopii podczas rotacji snapshotów.')
        })
      }

      return { created: true, snapshot: this.toSummary(record) }
    })
  }

  async verifySnapshot(id: string): Promise<SnapshotVerificationResult | null> {
    const record = await this.get(id)
    if (!record) return null

    return this.verifyRecord(record)
  }

  private async verifyRecord(record: WorkspaceSnapshotRecord): Promise<SnapshotVerificationResult> {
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
    const countsValid = record.counts?.memories === record.payload.memories.length &&
      record.counts.graphEdges === record.payload.graphEdges.length &&
      record.counts.skills === record.payload.skills.length
    if (!countsValid || recomputed.stateRootHash !== record.envelope.stateRootHash) tampered.push('state_root')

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
      countsValid &&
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
        ? 'Podpis kryptograficzny Ed25519 oraz wszystkie skróty SHA-256 (pamięć, graf wiedzy, skille) są spójne.'
        : `Wykryto naruszenie integralności w komponentach: ${tampered.join(', ')}.`,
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

  async recoverInterruptedRestore(): Promise<void> {
    await ensureDir(this.dir)
    await withLock(this.lockDir, 'snapshot-restore', async () => {
      const key = this.secretSeed.trim() || (await readTextFile(this.masterFile))?.trim() || ''
      await RestoreJournal.recover(this.dir, key)
    })
  }

  async restoreSnapshot(
    id: string,
    deps: { memory: MemoryStore; graph: GraphStore; skills: SkillStore },
    actor = 'operator',
  ): Promise<{
    restoredSnapshot: WorkspaceSnapshotSummary
    safetyBackupSnapshot: WorkspaceSnapshotSummary
    restoredCounts: SnapshotCounts
    archivedSkillSlugs: string[]
  }> {
    return withLock(this.lockDir, 'snapshot-restore', async () => {
      const key = await this.resolveKekSeed()
      await RestoreJournal.recover(this.dir, key)
      return this.restoreVerified(id, deps, actor, key)
    })
  }

  private async restoreVerified(
    id: string,
    deps: { memory: MemoryStore; graph: GraphStore; skills: SkillStore },
    actor: string,
    key: string,
  ) {
    const record = await this.get(id)
    if (!record) throw new Error(`Nie znaleziono punktu kontrolnego "${id}".`)
    const verification = await this.verifyRecord(record)
    if (!verification.valid) {
      throw new Error(
        `Odmowa przywrócenia punktu kontrolnego "${id}" — weryfikacja podpisu Ed25519 nie powiodła się (${verification.reason}).`,
      )
    }
    // 1. Create a signed safety backup before mutating live stores
    const backup = await this.createCheckpoint(deps, {
      label: `Kopia bezpieczeństwa przed przywróceniem ${record.id}`,
      milestone: 'pre_restore_safety',
      triggeredBy: actor,
      force: true,
    })

    if (!backup.created) throw new Error('Nie utworzono kopii bezpieczeństwa.')
    const archivedSkillSlugs: string[] = []
    const journal = await RestoreJournal.begin(this.dir, backup.snapshot.id, key)
    try {
      await deps.memory.replaceAll(record.payload.memories, journal)
      await deps.graph.replaceAllEdges(record.payload.graphEdges, journal)

      // The signed payload covers instructions, not auxiliary files or prior versions.
      const currentSkills = await deps.skills.list()
      const targetSlugs = new Set(record.payload.skills.map((s) => s.slug))
      for (const liveSkill of currentSkills) {
        if (!targetSlugs.has(liveSkill.slug)) {
          await deps.skills.archiveForRestore(liveSkill.slug, backup.snapshot.id, journal)
          archivedSkillSlugs.push(liveSkill.slug)
        }
      }
      for (const snapSkill of record.payload.skills) {
        await deps.skills.save({
          name: snapSkill.name,
          description: snapSkill.description,
          instructions: snapSkill.instructions,
          overwrite: true,
          author: actor,
          source: snapSkill.source ?? undefined,
          sourceUrl: snapSkill.sourceUrl ?? undefined,
          reason: `Przywrócono z podpisanego snapshotu ${record.id}`,
        }, journal)
      }
      await journal.commit()
    } catch (cause) {
      const failures = await journal.rollback()
      const result = failures
        ? `Nie udało się wycofać wszystkich zmian (liczba błędów: ${failures}).`
        : 'Wycofano zmiany.'
      throw new Error(`Przywracanie nie powiodło się. ${result} Kopia bezpieczeństwa: ${backup.snapshot.id}.`, { cause })
    }

    return {
      restoredSnapshot: this.toSummary(record),
      safetyBackupSnapshot: backup.snapshot,
      restoredCounts: record.counts,
      archivedSkillSlugs,
    }
  }

  async delete(id: string): Promise<boolean> {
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
