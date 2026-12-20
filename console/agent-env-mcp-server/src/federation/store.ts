/**
 * R358 / T112: durable federation upstream store (path A step 1).
 *
 * Records live in `$AGENT_ENV_HOME/upstreams.json`. `start()` begins reading
 * the file in the background and never blocks server start or opens a network
 * connection; the first store operation awaits that read. Every operation
 * re-reads the persisted file, so another process sees a write without a
 * restart; writes are atomic and serialized with the shared file lock. No
 * secret value is stored: auth keeps only the env-var name, header and prefix
 * metadata.
 */
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { dirname, join } from 'node:path'

import { readyUsage, UPSTREAM_BUDGET } from './budget.js'
import type { ProbeOptions } from './probe.js'
import type { prepareUpstreamSnapshot } from './snapshot.js'
import type { Config } from '../config.js'
import { sha256Hex } from '../lib/canonical.js'
import type { DescribedTool } from '../lib/tool-discovery.js'
import type { DiscoveryNeutralizationFinding } from '../lib/discovery-neutralize.js'
import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import type { SsrfOptions } from '../lib/ssrf.js'
import {
  initialUpstreamStatus,
  isUpstreamStatus,
  upstreamStatusAfterUpdate,
  type UpstreamStatus,
} from './lifecycle.js'
import {
  UPSTREAM_ENV_VAR_PATTERN,
  UPSTREAM_LIMIT,
  UPSTREAM_NAME_PATTERN,
  UPSTREAM_TRANSPORT,
  UpstreamError,
  validateUpstreamInput,
  type UpstreamAuth,
} from './validation.js'

export type UpstreamTransport = typeof UPSTREAM_TRANSPORT

export interface UpstreamRecord {
  id: string
  name: string
  url: string
  transport: UpstreamTransport
  auth: UpstreamAuth | null
  enabled: boolean
  status: UpstreamStatus
  createdAt: string
  updatedAt: string
  pin?: string
  pendingDigest?: string
  failure?: string
  /** R365: raised as suspect / quarantined; hidden and not callable until approved. */
  suspect?: boolean
  /** R368: approved offline from the kept snapshot; degraded and not callable until a good probe. */
  unverified?: boolean
  probeLease?: { nonce: string; until: number }
  snapshot?: Extract<Awaited<ReturnType<typeof prepareUpstreamSnapshot>>, { status: 'ready' }>
}

/** The only shape returned to an admin caller; no secret field exists here. */
export type PublicUpstreamRecord = Omit<UpstreamRecord, 'snapshot' | 'probeLease'> & {
  toolCount: number
  catalogTokens: number
  driftDetected: boolean
  /** R403 operator view: removed hidden characters shown as escapes, never raw. */
  neutralization?: DiscoveryNeutralizationFinding[]
}

export interface UpstreamStoreOptions {
  /** Test hook: replaces DNS resolution during create/update URL validation. */
  resolveHost?: SsrfOptions['resolveHost']
  /** Test hook for deterministic timestamps. */
  now?: () => Date
  /** Test hook for deterministic IDs. */
  generateId?: () => string
  probe?: Pick<ProbeOptions, 'transport' | 'env' | 'timeoutMs' | 'clock'>
}

interface UpstreamFile {
  version: 1
  upstreams: UpstreamRecord[]
}

function isAuthMetadata(value: unknown): value is UpstreamAuth {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const auth = value as Record<string, unknown>
  return (
    (auth.header === 'Authorization' || auth.header === 'X-API-Key') &&
    typeof auth.envVar === 'string' &&
    UPSTREAM_ENV_VAR_PATTERN.test(auth.envVar) &&
    auth.prefix === (auth.header === 'Authorization' ? 'Bearer ' : '')
  )
}

function isStoredFailure(value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (/^[a-z0-9_:-]{1,128}$/.test(value)) return true
  const prefix = 'env_var_missing:'
  return value.startsWith(prefix) && UPSTREAM_ENV_VAR_PATTERN.test(value.slice(prefix.length))
}

function isStoredUpstream(value: unknown): value is UpstreamRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Partial<UpstreamRecord>
  const snapshot = record.snapshot
  const suspect = record.suspect === true
  if (snapshot !== undefined) {
    if (!record.pin || snapshot.digest !== record.pin ||
        !Array.isArray(snapshot.tools) || snapshot.toolCount !== snapshot.tools.length ||
        snapshot.toolCount > UPSTREAM_BUDGET.serverTools ||
        snapshot.tools.some(tool => !tool || !Number.isSafeInteger(tool.promptTokens) ||
          tool.promptTokens < 1 || tool.promptTokens > UPSTREAM_BUDGET.toolTokens ||
          typeof tool.payload !== 'string' || typeof tool.resolvedName !== 'string' ||
          typeof tool.originalName !== 'string') ||
        snapshot.catalogTokens !== snapshot.tools.reduce((sum, tool) => sum + tool.promptTokens, 0) ||
        snapshot.catalogTokens > UPSTREAM_BUDGET.serverTokens) return false
  }
  if (record.status === 'ready') {
    if (suspect || record.unverified === true || !record.enabled || snapshot === undefined) return false
  } else if (snapshot !== undefined && !suspect && record.unverified !== true) return false
  if (suspect && record.status === 'ready') return false
  return (
    typeof record.id === 'string' &&
    /^up_[a-z0-9]+$/.test(record.id) &&
    typeof record.name === 'string' &&
    UPSTREAM_NAME_PATTERN.test(record.name) &&
    !record.name.includes('__') &&
    typeof record.url === 'string' &&
    (record.url.startsWith('https://') || /^http:\/\/127\.0\.0\.1(?::\d{1,5})?\//.test(record.url)) &&
    record.transport === UPSTREAM_TRANSPORT &&
    (record.auth === null || isAuthMetadata(record.auth)) &&
    typeof record.enabled === 'boolean' &&
    isUpstreamStatus(record.status) &&
    (record.pin === undefined || (typeof record.pin === 'string' && /^[a-f0-9]{64}$/.test(record.pin))) &&
    (record.pendingDigest === undefined || (typeof record.pendingDigest === 'string' && /^[a-f0-9]{64}$/.test(record.pendingDigest))) &&
    (record.failure === undefined || isStoredFailure(record.failure)) &&
    (record.suspect === undefined || typeof record.suspect === 'boolean') &&
    (record.unverified === undefined || typeof record.unverified === 'boolean') &&
    (record.probeLease === undefined || (!!record.probeLease && Number.isSafeInteger(record.probeLease.until) &&
      typeof record.probeLease.nonce === 'string' && /^[a-f0-9]{32}$/.test(record.probeLease.nonce))) &&
    typeof record.createdAt === 'string' &&
    typeof record.updatedAt === 'string'
  )
}

function isUpstreamFile(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const file = value as Partial<UpstreamFile>
  return file.version === 1 && Array.isArray(file.upstreams) && file.upstreams.every(isStoredUpstream)
}

function copyRecord(record: UpstreamRecord): UpstreamRecord {
  return {
    id: record.id,
    name: record.name,
    url: record.url,
    transport: UPSTREAM_TRANSPORT,
    auth: record.auth
      ? { header: record.auth.header, envVar: record.auth.envVar, prefix: record.auth.prefix }
      : null,
    enabled: record.enabled,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(record.pin && { pin: record.pin }),
    ...(record.pendingDigest && { pendingDigest: record.pendingDigest }),
    ...(record.failure && { failure: record.failure }),
    ...(record.suspect !== undefined && { suspect: record.suspect }),
    ...(record.unverified !== undefined && { unverified: record.unverified }),
    ...(record.probeLease && { probeLease: record.probeLease }),
    ...(record.snapshot && { snapshot: record.snapshot }),
  }
}

export function publicUpstreamRecord(record: UpstreamRecord): PublicUpstreamRecord {
  const { snapshot, probeLease: _lease, ...metadata } = copyRecord(record)
  const verifiedReady = record.status === 'ready' && !record.suspect && record.unverified !== true
  const neutralization = verifiedReady ? record.snapshot?.neutralization : undefined
  return {
    ...metadata,
    toolCount: verifiedReady ? snapshot?.toolCount ?? 0 : 0,
    catalogTokens: verifiedReady ? snapshot?.catalogTokens ?? 0 : 0,
    driftDetected: Boolean(record.pendingDigest),
    ...(neutralization && neutralization.length > 0 ? { neutralization } : {}),
  }
}

// Keep the namespace visible in the approval form. The full digest binds
// the decision to one exact URL, auth configuration and verified snapshot.
function approvalAddress(namespace: string, revision: string): string {
  return 'upstream:' + namespace + ':' + Buffer.from(revision, 'hex').toString('base64url')
}

/** R368: a probe failure that means the network is unavailable, not a bad catalog. */
function isOfflineProbeReason(reason: string): boolean {
  return reason === 'timeout' || reason === 'probe_failed' || reason === 'tls_failed'
    || reason === 'blocked_target:dns'
}

export interface UpstreamTarget {
  serverId: string
  namespace: string
  resolvedName: string
  originalName: string
}

export class UpstreamStore {
  // Disk snapshots are shared with other processes. Serve only versions this
  // process verified, and recheck for revocation on every discovery request.
  private readonly verified = new Map<string, string>()

  private verifiedRevision(record: UpstreamRecord): string | undefined {
    if (!record.enabled || record.status !== 'ready' || record.suspect || record.unverified === true || !record.snapshot) return
    const revision = this.verified.get(record.id)
    return revision && revision === sha256Hex(JSON.stringify(record)) ? revision : undefined
  }

  /** Match local discovery without mutating the shared pin or its budget reservation. */
  async publicCatalog(): Promise<PublicUpstreamRecord[]> {
    return (await this.latest()).map(record => {
      const item = publicUpstreamRecord(record)
      if (item.status === 'ready' && !this.verifiedRevision(record)) {
        item.status = 'probing'
        item.toolCount = 0
        item.catalogTokens = 0
      }
      return item
    })
  }

  private async verifiedRecords() {
    if (!this.verified.size) return []
    try {
      return (await this.latest()).flatMap(record => {
        const revision = this.verifiedRevision(record)
        return revision && record.snapshot ? [{ record, revision, tools: record.snapshot.tools }] : []
      })
    } catch {
      return [] // Invalid state must not break discovery of built-in tools.
    }
  }

  async discoveryTools(): Promise<DescribedTool[]> {
    return (await this.verifiedRecords()).flatMap(({ tools }) => tools.map(tool => JSON.parse(tool.payload)))
  }

  async resolveTarget(resolvedName: string): Promise<UpstreamTarget | undefined> {
    for (const { record, revision, tools } of await this.verifiedRecords()) {
      const match = tools.find(tool => tool.resolvedName === resolvedName)
      if (match) return {
        serverId: approvalAddress(record.name, revision), namespace: record.name, resolvedName,
        originalName: (match as { remoteName?: string }).remoteName ?? match.originalName,
      }
    }
  }

  async call(target: UpstreamTarget, args: Record<string, unknown>, timeoutMs: number) {
    const entry = (await this.verifiedRecords()).find(({ record, revision, tools }) =>
      target.serverId === approvalAddress(record.name, revision) && record.name === target.namespace &&
      tools.some(tool => tool.resolvedName === target.resolvedName &&
        ((tool as { remoteName?: string }).remoteName ?? tool.originalName) === target.originalName))
    if (!entry) throw new Error('Upstream unavailable or changed.')
    const { callUpstream } = await import('./call.js')
    const result = await callUpstream(entry.record, target.originalName, args,
      { ...this.options.probe, resolveHost: this.options.resolveHost }, timeoutMs,
      async () => (await this.resolveTarget(target.resolvedName))?.serverId === target.serverId)
    if (result.status === 'ok') return result
    if (result.reason !== 'cancelled') {
      // A late failure cannot quarantine a replacement or a newer successful probe.
      await withLock(this.lockDir, 'federation-upstreams', async () => {
        const records = await this.latest()
        const current = records.find(item => item.id === entry.record.id)
        if (!current || sha256Hex(JSON.stringify(current)) !== entry.revision) return
        this.verified.delete(current.id)
        current.status = 'degraded'
        current.failure = result.reason
        delete current.snapshot
        current.updatedAt = (this.options.now?.() ?? new Date()).toISOString()
        await this.save(records)
      })
    }
    throw new Error('Upstream request failed: ' + result.reason)
  }

  private readonly filePath: string
  private readonly lockDir: string
  private loadPromise: Promise<void> | null = null

  constructor(
    config: Pick<Config, 'home'>,
    private readonly options: UpstreamStoreOptions = {},
  ) {
    this.filePath = join(config.home, 'upstreams.json')
    this.lockDir = join(dirname(this.filePath), '.locks')
  }

  /**
   * Begin loading saved records without blocking server start. This only reads
   * the local JSON file: no DNS lookup, no HTTP request and no probe.
   */
  start(): void {
    if (!this.loadPromise) {
      this.loadPromise = this.readRecords().then(() => undefined)
      // Startup stays non-blocking. Surface any failure on the first operation.
      void this.loadPromise.catch(() => undefined)
    }
  }

  private async readRecords(): Promise<UpstreamRecord[]> {
    const read = await readJsonStateFile(this.filePath, {
      store: 'federation-upstreams',
      validate: isUpstreamFile,
    })
    if (!read.ok) throw read.error
    return read.missing ? [] : (read.value as UpstreamFile).upstreams.map(copyRecord)
  }

  private async latest(): Promise<UpstreamRecord[]> {
    const startup = this.loadPromise
    if (startup) {
      try {
        await startup
      } finally {
        if (this.loadPromise === startup) this.loadPromise = null
      }
    }
    // Other processes can change the file between operations. Writers call
    // this inside the lock. Readers see one whole atomic file replacement.
    return this.readRecords()
  }

  private async save(records: UpstreamRecord[]): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const payload: UpstreamFile = { version: 1, upstreams: records.map(copyRecord) }
    await writeFileAtomic(this.filePath, `${JSON.stringify(payload, null, 2)}\n`)
  }

  private allocateId(records: UpstreamRecord[]): string {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const id = this.options.generateId?.() ?? `up_${randomBytes(8).toString('hex')}`
      if (/^up_[a-z0-9]+$/.test(id) && !records.some((record) => record.id === id)) return id
    }
    throw new UpstreamError('UPSTREAM_STORE_ERROR', 'Could not allocate a unique upstream ID.', 500)
  }

  async list(): Promise<UpstreamRecord[]> {
    return this.latest()
  }

  async get(id: string): Promise<UpstreamRecord | null> {
    const found = (await this.latest()).find((record) => record.id === id)
    return found ? copyRecord(found) : null
  }

  /**
   * Validate and save one record. A new name creates a record; an existing
   * name updates the same ID and createdAt. Enabled records go to `probing`;
   * `enabled: false` goes to `disabled`.
   */
  async upsert(rawInput: unknown): Promise<{ record: UpstreamRecord; created: boolean; action: 'add' | 'edit' | 'enable' | 'disable' }> {
    const input = await validateUpstreamInput(rawInput, {
      resolveHost: this.options.resolveHost,
    })
    return withLock(this.lockDir, 'federation-upstreams', async () => {
      const records = await this.latest()
      const index = records.findIndex((record) => record.name === input.name)
      const now = (this.options.now ? this.options.now() : new Date()).toISOString()
      if (index >= 0) {
        const existing = records[index]!
        const action = existing.enabled === input.enabled ? 'edit' : input.enabled ? 'enable' : 'disable'
        const updated: UpstreamRecord = {
          ...existing,
          url: input.url,
          transport: input.transport,
          auth: input.auth,
          enabled: input.enabled,
          status: upstreamStatusAfterUpdate(input.enabled),
          updatedAt: now,
        }
        delete updated.snapshot
        delete updated.probeLease
        delete updated.pendingDigest
        delete updated.failure
        delete updated.suspect
        delete updated.unverified
        records[index] = updated
        await this.save(records)
        this.verified.delete(updated.id)
        return { record: copyRecord(updated), created: false, action }
      }
      if (records.length >= UPSTREAM_LIMIT) {
        throw new UpstreamError('UPSTREAM_LIMIT_REACHED', `At most ${UPSTREAM_LIMIT} upstream records are allowed.`)
      }
      const record: UpstreamRecord = {
        id: this.allocateId(records),
        name: input.name,
        url: input.url,
        transport: input.transport,
        auth: input.auth,
        enabled: input.enabled,
        status: initialUpstreamStatus(input.enabled),
        createdAt: now,
        updatedAt: now,
      }
      records.push(record)
      await this.save(records)
      return { record: copyRecord(record), created: true, action: 'add' }
    })
  }

  /** Revalidate after listen. No cached ready state is trusted across boots. */
  async reprobeEnabled(): Promise<void> {
    const records = await this.latest()
    await Promise.allSettled(records.filter(record => record.enabled).map(async record => {
      // A killed worker can leave an in-flight marker. Give a live worker
      // time to commit, then recover only if that exact marker still exists.
      if (record.probeLease) {
        const wait = Math.max(0, Math.min(35_000, record.probeLease.until - Date.now()))
        if (wait) await delay(wait, undefined, { ref: false })
        const latest = await this.get(record.id)
        if (latest?.probeLease?.nonce !== record.probeLease.nonce) return
      }
      await this.probe(record.id)
    }))
  }

  async probe(id: string, approveDigest?: string): Promise<PublicUpstreamRecord> {
    if (approveDigest !== undefined && !/^[a-f0-9]{64}$/.test(approveDigest)) {
      throw new UpstreamError('UPSTREAM_INVALID_BODY', 'Expected a SHA-256 digest.')
    }
    const nonce = randomBytes(16).toString('hex')
    const record = await withLock(this.lockDir, 'federation-upstreams', async () => {
      const records = await this.latest()
      const current = records.find(item => item.id === id)
      if (!current) throw new UpstreamError('UPSTREAM_NOT_FOUND', 'No upstream record was found for that ID.', 404)
      if (!current.enabled) throw new UpstreamError('UPSTREAM_DISABLED', 'Upstream disabled.', 409)
      if (current.probeLease && current.probeLease.until > Date.now()) {
        throw new UpstreamError('PROBE_IN_PROGRESS', 'Probe in progress.', 409)
      }
      current.probeLease = { nonce, until: Date.now() + 35_000 }
      current.status = 'probing'
      delete current.snapshot
      delete current.failure
      delete current.pendingDigest
      await this.save(records)
      this.verified.delete(id)
      return current
    })

    // Never hold the file lock during DNS, HTTP or tokenization. Recheck global
    // limits at commit so simultaneous probes cannot both claim the same space.
    const result = await import('./probe.js')
      .then(({ probeUpstream }) => probeUpstream(record, [], {
        ...this.options.probe, resolveHost: this.options.resolveHost, approveDigest,
      }))
      .catch(() => ({ status: 'degraded', reason: 'probe_failed' } as const))
    return withLock(this.lockDir, 'federation-upstreams', async () => {
      const records = await this.latest()
      const current = records.find(item => item.id === id)
      if (!current || current.probeLease?.nonce !== nonce) {
        throw new UpstreamError('UPSTREAM_CHANGED', 'Upstream changed during probe.', 409)
      }
      delete current.probeLease
      current.status = 'degraded'
      if (current.suspect) {
        current.failure = 'suspect'
      } else if (result.status === 'ready') {
        const usage = readyUsage(records.map(publicUpstreamRecord))
        if (usage.toolCount + result.toolCount > UPSTREAM_BUDGET.globalTools) current.failure = 'global_tool_limit'
        else if (usage.catalogTokens + result.catalogTokens > UPSTREAM_BUDGET.globalTokens) current.failure = 'global_budget_exceeded'
        else {
          current.status = 'ready'
          current.pin = result.digest
          current.snapshot = result
          current.unverified = false
        }
      } else {
        current.failure = result.reason === 'global_tool_limit' || result.reason === 'global_budget_exceeded'
          || result.reason === 'server_budget_exceeded' || result.reason === 'tool_too_large'
          ? 'context_budget'
          : result.reason
        if ('digest' in result && typeof result.digest === 'string') current.pendingDigest = result.digest
      }
      current.updatedAt = (this.options.now?.() ?? new Date()).toISOString()
      await this.save(records)
      if (current.status === 'ready') {
        const ids = new Set(records.map(item => item.id))
        for (const key of this.verified.keys()) if (!ids.has(key)) this.verified.delete(key)
        this.verified.set(id, sha256Hex(JSON.stringify(copyRecord(current))))
      }
      return publicUpstreamRecord(current)
    })
  }

  /** R365: pin the verified digest explicitly. */
  async pin(id: string): Promise<PublicUpstreamRecord> {
    return withLock(this.lockDir, 'federation-upstreams', async () => {
      const records = await this.latest()
      const current = records.find(item => item.id === id)
      if (!current) throw new UpstreamError('UPSTREAM_NOT_FOUND', 'No upstream record was found for that ID.', 404)
      const digest = current.snapshot?.digest ?? current.pin
      if (!digest) throw new UpstreamError('UPSTREAM_INVALID_BODY', 'No verified snapshot digest to pin.')
      current.pin = digest
      current.updatedAt = (this.options.now?.() ?? new Date()).toISOString()
      await this.save(records)
      if (current.status === 'ready' && !current.suspect && current.unverified !== true && current.snapshot) {
        this.verified.set(current.id, sha256Hex(JSON.stringify(copyRecord(current))))
      }
      return publicUpstreamRecord(current)
    })
  }

  /** R365: quarantine a record. It stays pinned but is hidden and not callable until approved. */
  async markSuspect(id: string): Promise<PublicUpstreamRecord> {
    return withLock(this.lockDir, 'federation-upstreams', async () => {
      const records = await this.latest()
      const current = records.find(item => item.id === id)
      if (!current) throw new UpstreamError('UPSTREAM_NOT_FOUND', 'No upstream record was found for that ID.', 404)
      current.suspect = true
      current.status = 'degraded'
      current.failure = 'suspect'
      current.unverified = false
      delete current.probeLease
      current.updatedAt = (this.options.now?.() ?? new Date()).toISOString()
      await this.save(records)
      this.verified.delete(current.id)
      return publicUpstreamRecord(current)
    })
  }

  async quarantine(id: string): Promise<PublicUpstreamRecord> {
    return this.markSuspect(id)
  }

  /**
   * R365/R368: approve a suspect record. Run a fresh probe and compare the
   * digest. A matching catalog restores ready. Without network, keep the
   * snapshot and pin, clear suspect, and stay degraded with `unverified: true`
   * and not callable until the next good probe. A changed catalog stays suspect.
   */
  async approveSuspect(id: string): Promise<PublicUpstreamRecord> {
    const existing = await this.get(id)
    if (!existing) throw new UpstreamError('UPSTREAM_NOT_FOUND', 'No upstream record was found for that ID.', 404)
    if (!existing.suspect) return publicUpstreamRecord(existing)
    if (!existing.enabled) {
      return withLock(this.lockDir, 'federation-upstreams', async () => {
        const records = await this.latest()
        const current = records.find(item => item.id === id)
        if (!current) throw new UpstreamError('UPSTREAM_NOT_FOUND', 'No upstream record was found for that ID.', 404)
        if (!current.suspect) return publicUpstreamRecord(current)
        current.suspect = false
        delete current.failure
        current.unverified = false
        delete current.snapshot
        current.status = 'disabled'
        current.updatedAt = (this.options.now?.() ?? new Date()).toISOString()
        await this.save(records)
        this.verified.delete(current.id)
        return publicUpstreamRecord(current)
      })
    }
    const probeOptions: ProbeOptions = {
      ...this.options.probe,
      ...(this.options.resolveHost ? { resolveHost: this.options.resolveHost } : {}),
    }
    const result = await import('./probe.js')
      .then(({ probeUpstream }) => probeUpstream(existing, [], probeOptions))
      .catch(() => ({ status: 'degraded', reason: 'probe_failed' } as const))
    return withLock(this.lockDir, 'federation-upstreams', async () => {
      const records = await this.latest()
      const current = records.find(item => item.id === id)
      if (!current) throw new UpstreamError('UPSTREAM_NOT_FOUND', 'No upstream record was found for that ID.', 404)
      if (!current.suspect) return publicUpstreamRecord(current)
      const keptDigest = current.snapshot?.digest ?? current.pin
      delete current.failure
      delete current.pendingDigest
      current.updatedAt = (this.options.now?.() ?? new Date()).toISOString()
      if (result.status === 'ready' && (!keptDigest || result.digest === keptDigest)) {
        current.suspect = false
        current.unverified = false
        current.status = 'ready'
        current.pin = result.digest
        current.snapshot = result
      } else if (result.status === 'ready' || result.reason === 'digest_drift'
        || ('digest' in result && typeof result.digest === 'string' && !!keptDigest && result.digest !== keptDigest)) {
        current.status = 'degraded'
        current.failure = 'digest_drift'
        current.suspect = true
        current.unverified = false
        if ('digest' in result && typeof result.digest === 'string') current.pendingDigest = result.digest
      } else if (result.status === 'degraded' && isOfflineProbeReason(result.reason)) {
        current.suspect = false
        current.status = 'degraded'
        current.failure = result.reason
        current.unverified = true
      } else {
        current.status = 'degraded'
        current.failure = result.status === 'degraded' ? result.reason : 'probe_failed'
        current.suspect = true
        current.unverified = false
        if ('digest' in result && typeof result.digest === 'string') current.pendingDigest = result.digest
      }
      await this.save(records)
      if (current.status === 'ready') {
        this.verified.set(current.id, sha256Hex(JSON.stringify(copyRecord(current))))
      } else {
        this.verified.delete(current.id)
      }
      return publicUpstreamRecord(current)
    })
  }

  async approve(id: string): Promise<PublicUpstreamRecord> {
    return this.approveSuspect(id)
  }

  async remove(id: string): Promise<{ deleted: true; id: string }> {
    const cleanId = typeof id === 'string' ? id.trim() : ''
    return withLock(this.lockDir, 'federation-upstreams', async () => {
      const records = await this.latest()
      if (!records.some((record) => record.id === cleanId)) {
        throw new UpstreamError('UPSTREAM_NOT_FOUND', 'No upstream record was found for that ID.', 404)
      }
      const next = records.filter((record) => record.id !== cleanId).map(copyRecord)
      await this.save(next)
      this.verified.delete(id)
      return { deleted: true, id: cleanId }
    })
  }
}
