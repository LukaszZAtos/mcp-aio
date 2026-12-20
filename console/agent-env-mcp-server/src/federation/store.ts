/**
 * R358 / T112: durable federation upstream store (path A step 1).
 *
 * Records live in `$AGENT_ENV_HOME/upstreams.json`. `start()` begins reading
 * the file in the background and never blocks server start or opens a network
 * connection; the first store operation awaits that read. Writes are atomic
 * and serialized with the shared file lock. No secret value is stored: auth
 * keeps only the env-var name, header and prefix metadata.
 */
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import type { Config } from '../config.js'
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
}

/** The only shape returned to an admin caller; no secret field exists here. */
export type PublicUpstreamRecord = UpstreamRecord

export interface UpstreamStoreOptions {
  /** Test hook: replaces DNS resolution during create/update URL validation. */
  resolveHost?: SsrfOptions['resolveHost']
  /** Test hook for deterministic timestamps. */
  now?: () => Date
  /** Test hook for deterministic IDs. */
  generateId?: () => string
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
    typeof auth.prefix === 'string'
  )
}

function isStoredUpstream(value: unknown): value is UpstreamRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    /^up_[a-z0-9]+$/.test(record.id) &&
    typeof record.name === 'string' &&
    UPSTREAM_NAME_PATTERN.test(record.name) &&
    !record.name.includes('__') &&
    typeof record.url === 'string' &&
    record.url.startsWith('https://') &&
    record.transport === UPSTREAM_TRANSPORT &&
    (record.auth === null || isAuthMetadata(record.auth)) &&
    typeof record.enabled === 'boolean' &&
    isUpstreamStatus(record.status) &&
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
  }
}

export function publicUpstreamRecord(record: UpstreamRecord): PublicUpstreamRecord {
  return copyRecord(record)
}

export class UpstreamStore {
  private readonly filePath: string
  private readonly lockDir: string
  private records: UpstreamRecord[] = []
  private loadPromise: Promise<void> | null = null
  private loadError: Error | null = null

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
    if (!this.loadPromise) this.loadPromise = this.loadFromDisk()
  }

  private async loadFromDisk(): Promise<void> {
    try {
      const read = await readJsonStateFile(this.filePath, {
        store: 'federation-upstreams',
        validate: isUpstreamFile,
      })
      if (!read.ok) throw read.error
      if (read.missing) {
        this.records = []
        return
      }
      const parsed = read.value as UpstreamFile
      this.records = parsed.upstreams.map((record) => copyRecord(record))
    } catch (error) {
      this.loadError = error instanceof Error ? error : new Error('The upstream store could not be read.')
    }
  }

  private async ensureLoaded(): Promise<void> {
    if (!this.loadPromise) this.start()
    await this.loadPromise
    if (this.loadError) throw this.loadError
  }

  private async save(records: UpstreamRecord[]): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const payload: UpstreamFile = { version: 1, upstreams: records.map(copyRecord) }
    await writeFileAtomic(this.filePath, `${JSON.stringify(payload, null, 2)}\n`)
    this.records = records.map(copyRecord)
  }

  private allocateId(records: UpstreamRecord[]): string {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const id = this.options.generateId?.() ?? `up_${randomBytes(8).toString('hex')}`
      if (/^up_[a-z0-9]+$/.test(id) && !records.some((record) => record.id === id)) return id
    }
    throw new UpstreamError('UPSTREAM_STORE_ERROR', 'Could not allocate a unique upstream ID.', 500)
  }

  async list(): Promise<UpstreamRecord[]> {
    await this.ensureLoaded()
    return this.records.map(copyRecord)
  }

  async get(id: string): Promise<UpstreamRecord | null> {
    await this.ensureLoaded()
    const found = this.records.find((record) => record.id === id)
    return found ? copyRecord(found) : null
  }

  /**
   * Validate and save one record. A new name creates a record; an existing
   * name updates the same ID and createdAt. Enabled records go to `probing`;
   * `enabled: false` goes to `disabled`.
   */
  async upsert(rawInput: unknown): Promise<{ record: UpstreamRecord; created: boolean }> {
    const input = await validateUpstreamInput(rawInput, { resolveHost: this.options.resolveHost })
    return withLock(this.lockDir, 'federation-upstreams', async () => {
      await this.ensureLoaded()
      const records = this.records.map(copyRecord)
      const index = records.findIndex((record) => record.name === input.name)
      const now = (this.options.now ? this.options.now() : new Date()).toISOString()
      if (index >= 0) {
        const existing = records[index]!
        const updated: UpstreamRecord = {
          ...existing,
          url: input.url,
          transport: input.transport,
          auth: input.auth,
          enabled: input.enabled,
          status: upstreamStatusAfterUpdate(input.enabled),
          updatedAt: now,
        }
        records[index] = updated
        await this.save(records)
        return { record: copyRecord(updated), created: false }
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
      return { record: copyRecord(record), created: true }
    })
  }

  async remove(id: string): Promise<{ deleted: true; id: string }> {
    const cleanId = typeof id === 'string' ? id.trim() : ''
    return withLock(this.lockDir, 'federation-upstreams', async () => {
      await this.ensureLoaded()
      if (!this.records.some((record) => record.id === cleanId)) {
        throw new UpstreamError('UPSTREAM_NOT_FOUND', 'No upstream record was found for that ID.', 404)
      }
      const next = this.records.filter((record) => record.id !== cleanId).map(copyRecord)
      await this.save(next)
      return { deleted: true, id: cleanId }
    })
  }
}
