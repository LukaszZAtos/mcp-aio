import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { chmod } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'

export interface SecretMeta {
  name: string
  description: string
  length: number
  author: string
  createdAt: string
  updatedAt: string
}

interface EncryptedSecretEntry extends SecretMeta {
  iv: string
  tag: string
  ciphertext: string
}

interface SecretsFileShape {
  version: 1
  secrets: Record<string, EncryptedSecretEntry>
}

function isSecretsFile(value: unknown): boolean {
  const secrets = (value as Partial<SecretsFileShape>).secrets
  return Boolean(secrets) && typeof secrets === 'object' && !Array.isArray(secrets)
}

export class SecretStore {
  private readonly lockDir: string
  private readonly keyFilePath: string
  private cachedKey: Buffer | null = null

  constructor(
    private readonly filePath: string,
    private readonly configuredKey = '',
  ) {
    this.lockDir = join(dirname(filePath), '.locks')
    this.keyFilePath = join(dirname(filePath), '.secret-key')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await this.getMasterKey()
    await readJsonStateFile(this.filePath, { store: 'secrets', requireObject: true, validate: isSecretsFile })
  }

  private async getMasterKey(): Promise<Buffer> {
    if (this.cachedKey) return this.cachedKey
    if (this.configuredKey.trim()) {
      this.cachedKey = createHash('sha256').update(this.configuredKey.trim(), 'utf8').digest()
      return this.cachedKey
    }
    // Two processes starting on a fresh home can both reach this point. Lock
    // the key file creation and re-read inside the lock so every process
    // encrypts with the key that actually stays on disk.
    return withLock(this.lockDir, 'secret-key', async () => {
      if (this.cachedKey) return this.cachedKey
      const existing = await readTextFile(this.keyFilePath)
      if (existing && existing.trim().length >= 32) {
        this.cachedKey = createHash('sha256').update(existing.trim(), 'utf8').digest()
        return this.cachedKey
      }
      const generated = randomBytes(32).toString('hex')
      await writeFileAtomic(this.keyFilePath, generated, { mode: 0o600 })
      await chmod(this.keyFilePath, 0o600).catch(() => {})
      this.cachedKey = createHash('sha256').update(generated, 'utf8').digest()
      return this.cachedKey
    })
  }

  private normalizeName(name: string): string {
    const cleaned = name.trim().toLowerCase()
    if (!/^[a-z0-9][a-z0-9._-]{0,79}$/.test(cleaned)) {
      throw new Error(`Invalid secret name "${name}". Use lowercase letters, digits, '.', '_', or '-'.`)
    }
    return cleaned
  }

  private async load(): Promise<SecretsFileShape> {
    const read = await readJsonStateFile(this.filePath, { store: 'secrets', requireObject: true, validate: isSecretsFile })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, secrets: {} }
    const parsed = read.value as Partial<SecretsFileShape>
    return {
      version: 1,
      secrets: parsed.secrets && typeof parsed.secrets === 'object' ? parsed.secrets : {},
    }
  }

  private async persist(data: SecretsFileShape): Promise<void> {
    await writeFileAtomic(this.filePath, JSON.stringify(data, null, 2), { mode: 0o600 })
    await chmod(this.filePath, 0o600).catch(() => {})
  }

  private encrypt(plaintext: string, key: Buffer): { iv: string; tag: string; ciphertext: string } {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()
    return {
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: enc.toString('base64'),
    }
  }

  private decrypt(entry: EncryptedSecretEntry, key: Buffer): string {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(entry.iv, 'base64'))
    decipher.setAuthTag(Buffer.from(entry.tag, 'base64'))
    const dec = Buffer.concat([
      decipher.update(Buffer.from(entry.ciphertext, 'base64')),
      decipher.final(),
    ])
    return dec.toString('utf8')
  }

  private toMeta(entry: EncryptedSecretEntry): SecretMeta {
    return {
      name: entry.name,
      description: entry.description,
      length: entry.length,
      author: entry.author,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    }
  }

  async set(input: {
    name: string
    value: string
    description?: string
    overwrite?: boolean
    agent?: string
  }): Promise<{ status: 'created' | 'updated'; secret: SecretMeta }> {
    const name = this.normalizeName(input.name)
    if (!input.value) {
      throw new Error('Secret value cannot be empty.')
    }
    const key = await this.getMasterKey()

    return withLock(this.lockDir, 'secrets', async () => {
      const data = await this.load()
      const existing = data.secrets[name]
      if (existing && input.overwrite === false) {
        throw new Error(`Secret "${name}" already exists and overwrite is false.`)
      }
      const now = new Date().toISOString()
      const encrypted = this.encrypt(input.value, key)
      const entry: EncryptedSecretEntry = {
        name,
        description: (input.description ?? existing?.description ?? '').trim(),
        length: input.value.length,
        author: input.agent ?? existing?.author ?? 'operator',
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        ...encrypted,
      }
      data.secrets[name] = entry
      await this.persist(data)
      return {
        status: existing ? 'updated' : 'created',
        secret: this.toMeta(entry),
      }
    })
  }

  async get(name: string): Promise<string | null> {
    const normalized = name.trim().toLowerCase()
    if (!normalized) return null
    const data = await this.load()
    return this.readEntry(data, normalized)
  }

  private async readEntry(data: SecretsFileShape, normalized: string): Promise<string | null> {
    const entry = data.secrets[normalized]
    if (!entry) return null
    const key = await this.getMasterKey()
    try {
      return this.decrypt(entry, key)
    } catch {
      return null
    }
  }

  // Check only referenced entries. No plaintext or key material leaves this method.
  async availability(names: string[]): Promise<{ configured: Set<string>; names: string[] }> {
    const data = await this.load()
    const configured = new Set<string>()
    for (const name of new Set(names.map(n => n.trim().toLowerCase()).filter(Boolean))) {
      if ((await this.readEntry(data, name))?.trim()) configured.add(name)
    }
    return {
      configured,
      names: Object.values(data.secrets).map(entry => entry.name).sort((a, b) => a.localeCompare(b)),
    }
  }

  async list(): Promise<SecretMeta[]> {
    const data = await this.load()
    return Object.values(data.secrets)
      .map((entry) => this.toMeta(entry))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  async names(): Promise<string[]> {
    const data = await this.load()
    return Object.keys(data.secrets).sort()
  }

  async rawValues(): Promise<string[]> {
    const data = await this.load()
    const key = await this.getMasterKey()
    const values: string[] = []
    for (const entry of Object.values(data.secrets)) {
      try {
        const plain = this.decrypt(entry, key)
        if (plain.length >= 6) values.push(plain)
      } catch {
        // ignore unreadable entries
      }
    }
    return values
  }

  async resolvePlaceholders(input: string): Promise<{ resolved: string; usedSecrets: string[] }> {
    const usedSecrets: string[] = []
    const regex = /\{\{secret:([a-z0-9][a-z0-9._-]{0,79})\}\}/gi
    const matches = Array.from(input.matchAll(regex))
    if (matches.length === 0) return { resolved: input, usedSecrets }

    let out = input
    for (const match of matches) {
      const token = match[0]
      const name = (match[1] ?? '').toLowerCase()
      const value = await this.get(name)
      if (value === null) {
        throw new Error(`Referenced secret "${name}" was not found in SecretStore.`)
      }
      usedSecrets.push(value)
      out = out.split(token).join(value)
    }
    return { resolved: out, usedSecrets }
  }

  async remove(name: string): Promise<boolean> {
    const normalized = name.trim().toLowerCase()
    return withLock(this.lockDir, 'secrets', async () => {
      const data = await this.load()
      if (!(normalized in data.secrets)) return false
      delete data.secrets[normalized]
      await this.persist(data)
      return true
    })
  }
}
