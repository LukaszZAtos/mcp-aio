import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { chmod, readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { MIN_SECRET_LENGTH, setRedactionSecrets, setStderrRefresh } from '../lib/redact.js'

/**
 * Secrets at rest. Values are AES-256-GCM ciphertext; the key comes from
 * AGENT_ENV_SECRET_KEY or from a generated key file that lives next to the
 * store but outside it (`secrets.json.key`, mode 0600). A copy of secrets.json
 * alone therefore reveals nothing, which is the whole point: backups, a shared
 * home and a careless `cat` are the realistic leak paths.
 */

const KEY_FILE_SUFFIX = '.key'
const KEY_LENGTH = 32
const IV_LENGTH = 12
const AAD = Buffer.from('agent-env/secrets/v1')
const NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/

export interface SecretMeta {
  name: string
  description: string
  length: number
  author: string
  createdAt: string
  updatedAt: string
}

export interface SecretRecord extends SecretMeta {
  iv: string
  tag: string
  ciphertext: string
}

interface SecretFile {
  version: 1
  algorithm: 'aes-256-gcm'
  keySource: 'env' | 'file'
  secrets: SecretRecord[]
}

export interface SetSecretInput {
  name: string
  value: string
  description?: string
  agent: string
  overwrite?: boolean
}

export class SecretNameError extends Error {}

export class SecretValueError extends Error {}

export function validateSecretName(name: string): string {
  const trimmed = name.trim().toLowerCase()
  if (!NAME_PATTERN.test(trimmed)) {
    throw new SecretNameError(
      `"${name}" is not a secret name. Use lowercase letters, digits, dot, dash or underscore, starting with a letter or digit, up to 64 characters (e.g. "github-token").`,
    )
  }
  return trimmed
}

/** One parser for the async and the synchronous reader, so they cannot disagree. */
function parseRecords(raw: string): SecretRecord[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    const records = Array.isArray((parsed as Partial<SecretFile>)?.secrets) ? (parsed as SecretFile).secrets : []
    return records
      .filter((record): record is SecretRecord => typeof record?.name === 'string' && typeof record?.ciphertext === 'string')
      .map((record) => ({
        ...record,
        description: typeof record.description === 'string' ? record.description : '',
        length: typeof record.length === 'number' ? record.length : 0,
        author: typeof record.author === 'string' ? record.author : 'unknown',
        createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date(0).toISOString(),
        updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : new Date(0).toISOString(),
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  } catch {
    return []
  }
}

function meta(record: SecretRecord): SecretMeta {
  return {
    name: record.name,
    description: record.description,
    length: record.length,
    author: record.author,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

export class SecretStore {
  private readonly keyFile: string
  private key: Buffer | null = null
  private signature: string | null = null

  constructor(
    private readonly file: string,
    private readonly keyMaterial: string,
  ) {
    this.keyFile = `${file}${KEY_FILE_SUFFIX}`
  }

  get path(): string {
    return this.file
  }

  get keyPath(): string {
    return this.keyFile
  }

  /** The directory is private: a secret store readable by others is not one. */
  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
    await chmod(dirname(this.file), 0o700).catch(() => undefined)
    await this.loadKey()
    await this.refreshRedaction()
    // stderr is a synchronous sink: it gets the synchronous refresh, installed
    // once here because this is where the key that decrypts the store lives.
    setStderrRefresh(() => this.refreshRedactionSyncIfChanged())
  }

  get keySource(): 'env' | 'file' {
    return this.keyMaterial ? 'env' : 'file'
  }

  private derive(raw: string): Buffer {
    return scryptSync(raw, 'agent-env/secrets/v1', KEY_LENGTH) as Buffer
  }

  private async loadKey(): Promise<Buffer> {
    if (this.key) return this.key
    if (this.keyMaterial) {
      this.key = this.derive(this.keyMaterial)
      return this.key
    }
    const existing = await readTextFile(this.keyFile)
    if (existing && existing.trim()) {
      this.key = this.derive(existing.trim())
      return this.key
    }
    await ensureDir(dirname(this.keyFile))
    const generated = randomBytes(32).toString('hex')
    await writeFileAtomic(this.keyFile, `${generated}\n`)
    await chmod(this.keyFile, 0o600).catch(() => undefined)
    this.key = this.derive(generated)
    return this.key
  }

  private encrypt(value: string): { iv: string; tag: string; ciphertext: string } {
    const key = this.key
    if (!key) throw new Error('The secret store has no key; call init() first.')
    const iv = randomBytes(IV_LENGTH)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(AAD)
    const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
    return {
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    }
  }

  private decrypt(record: SecretRecord): string {
    const key = this.key
    if (!key) throw new Error('The secret store has no key; call init() first.')
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(record.iv, 'base64'))
    decipher.setAAD(AAD)
    decipher.setAuthTag(Buffer.from(record.tag, 'base64'))
    const plain = Buffer.concat([decipher.update(Buffer.from(record.ciphertext, 'base64')), decipher.final()])
    return plain.toString('utf8')
  }

  private async read(): Promise<SecretRecord[]> {
    const raw = await readTextFile(this.file)
    if (raw === null) return []
    return parseRecords(raw)
  }

  private async write(records: SecretRecord[]): Promise<void> {
    const payload: SecretFile = { version: 1, algorithm: 'aes-256-gcm', keySource: this.keySource, secrets: records }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
    await chmod(this.file, 0o600).catch(() => undefined)
    await chmod(dirname(this.file), 0o700).catch(() => undefined)
  }

  /** A cheap fingerprint of the store, so a reader can tell it changed. */
  private async fileSignature(): Promise<string | null> {
    try {
      const info = await stat(this.file)
      return `${info.mtimeMs}:${info.size}`
    } catch {
      return null
    }
  }

  /**
   * Another process may have written the store since this one started: a key
   * added by an agent, a key removed from the console. Every surface that
   * filters text calls this first, so the registry is never older than the
   * last request or tool call — a value stored elsewhere cannot leak here.
   */
  async refreshRedactionIfChanged(): Promise<void> {
    if ((await this.fileSignature()) === this.signature) return
    await this.refreshRedaction()
  }

  /** The same check for a synchronous sink (stderr), which cannot await. */
  refreshRedactionSyncIfChanged(): void {
    if (!this.key) return
    let signature: string | null
    try {
      const info = statSync(this.file)
      signature = `${info.mtimeMs}:${info.size}`
    } catch {
      signature = null
    }
    if (signature === this.signature) return
    let raw: string | null = null
    try {
      raw = readFileSync(this.file, 'utf8')
    } catch {
      raw = null
    }
    const entries: { name: string; value: string }[] = []
    for (const record of raw ? parseRecords(raw) : []) {
      try {
        entries.push({ name: record.name, value: this.decrypt(record) })
      } catch {
        // Encrypted with a different key: unreadable here, and unreadable to
        // anyone without that key.
      }
    }
    setRedactionSecrets(entries)
    this.signature = signature
  }

  /** Feeds the in-process redaction filter: names and values, never written anywhere. */
  async refreshRedaction(): Promise<void> {
    this.signature = await this.fileSignature()
    const records = await this.read()
    const entries: { name: string; value: string }[] = []
    for (const record of records) {
      try {
        entries.push({ name: record.name, value: this.decrypt(record) })
      } catch {
        // A record encrypted with a different key cannot be read here; it also
        // cannot leak, so skip it instead of failing every tool call.
      }
    }
    setRedactionSecrets(entries)
  }

  async count(): Promise<number> {
    return (await this.read()).length
  }

  async names(): Promise<string[]> {
    return (await this.read()).map((record) => record.name)
  }

  async list(): Promise<SecretMeta[]> {
    return (await this.read()).map(meta)
  }

  /**
   * A value stored before the minimum length existed is still returned and
   * still redacted: the filter registers every stored value regardless of its
   * length, so an old short secret can be used without leaking, and the next
   * write of that name has to meet the current minimum.
   */
  async get(name: string): Promise<string | null> {
    const wanted = name.trim().toLowerCase()
    const record = (await this.read()).find((item) => item.name === wanted)
    if (!record) return null
    return this.decrypt(record)
  }

  async set(input: SetSecretInput): Promise<{ status: 'created' | 'updated'; secret: SecretMeta; previousDescription: string | null }> {
    const name = validateSecretName(input.name)
    const value = input.value
    if (value.length < MIN_SECRET_LENGTH) {
      throw new SecretValueError(
        `A secret value must be at least ${MIN_SECRET_LENGTH} characters; "${name}" would be ${value.length}. Shorter values cannot be redacted reliably, so the store refuses them.`,
      )
    }
    if (value.length > 20_000) throw new SecretValueError('A secret value is limited to 20000 characters.')
    await ensureDir(dirname(this.file))
    await this.loadKey()
    return withLock(join(dirname(this.file), '.locks'), 'secrets', async () => {
      const records = await this.read()
      const index = records.findIndex((record) => record.name === name)
      const existing = index >= 0 ? records[index]! : null
      if (existing && !input.overwrite) {
        return Promise.reject(
          new Error(
            `A secret named "${name}" already exists (${existing.length} chars, updated ${existing.updatedAt}). Pass overwrite: true to replace it.`,
          ),
        )
      }
      const now = new Date().toISOString()
      const record: SecretRecord = {
        name,
        description: input.description?.trim() || existing?.description || '',
        length: value.length,
        author: input.agent,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        ...this.encrypt(value),
      }
      if (index >= 0) records[index] = record
      else records.push(record)
      await this.write(records.sort((a, b) => a.name.localeCompare(b.name)))
      await this.refreshRedaction()
      return {
        status: existing ? 'updated' : 'created',
        secret: meta(record),
        previousDescription: existing?.description ?? null,
      }
    })
  }

  async remove(name: string): Promise<SecretMeta | null> {
    const wanted = name.trim().toLowerCase()
    await ensureDir(dirname(this.file))
    return withLock(join(dirname(this.file), '.locks'), 'secrets', async () => {
      const records = await this.read()
      const index = records.findIndex((record) => record.name === wanted)
      if (index < 0) return null
      const [removed] = records.splice(index, 1)
      await this.write(records)
      await this.refreshRedaction()
      return removed ? meta(removed) : null
    })
  }

  /** Mode of the store file, for `secret_list` and the tests. */
  async mode(): Promise<string> {
    try {
      const info = await stat(this.file)
      return (info.mode & 0o777).toString(8).padStart(3, '0')
    } catch {
      return 'missing'
    }
  }

  /** True when a value looks like it is still plaintext on disk (never expected). */
  async fileContains(needle: string): Promise<boolean> {
    try {
      const raw = await readFile(this.file, 'utf8')
      return raw.includes(needle)
    } catch {
      return false
    }
  }

  /** A stable, non-reversible fingerprint, useful to confirm two copies match. */
  fingerprint(name: string): string {
    const hash = createHash('sha256').update(name).digest('hex')
    return hash.slice(0, 12)
  }
}
