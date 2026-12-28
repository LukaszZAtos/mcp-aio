/**
 * R554: persisted HMAC keyring for console-driven config audit key rotation.
 *
 * Environment variables still win when present (deployment policy). Without
 * environment keys, this 0600 file stores the active key id, key history and
 * the transition deadline during which old keys remain accepted for verify.
 */
import { randomBytes } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import type { ConfigAuditKey, PersistedAuditKeyring } from '../lib/config-audit-signing.js'
import { writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

interface StoredKeyringState {
  version: 1
  activeKeyId: string | null
  keys: ConfigAuditKey[]
  transitionUntil: string | null
  updatedAt: string
  updatedBy: string
}

function validKeyId(id: string): boolean {
  return /^[A-Za-z0-9._-]{1,64}$/.test(id)
}

export class ConfigAuditKeyringStore {
  private readonly lockDir: string
  private state: StoredKeyringState = {
    version: 1,
    activeKeyId: null,
    keys: [],
    transitionUntil: null,
    updatedAt: new Date(0).toISOString(),
    updatedBy: 'default',
  }

  constructor(private readonly filePath: string) {
    this.lockDir = `${dirname(filePath)}/.locks`
  }

  async init(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
    const raw = await readFile(this.filePath, 'utf8').catch(() => null)
    if (!raw) return
    try {
      const parsed = JSON.parse(raw) as Partial<StoredKeyringState>
      if (!parsed || typeof parsed !== 'object') return
      const keys: ConfigAuditKey[] = []
      if (Array.isArray(parsed.keys)) {
        for (const candidate of parsed.keys) {
          if (!candidate || typeof candidate.id !== 'string' || typeof candidate.secret !== 'string') continue
          if (!validKeyId(candidate.id) || !candidate.secret) continue
          if (keys.some((key) => key.id === candidate.id)) continue
          keys.push({ id: candidate.id, secret: candidate.secret })
        }
      }
      const activeKeyId = typeof parsed.activeKeyId === 'string' && keys.some((key) => key.id === parsed.activeKeyId)
        ? parsed.activeKeyId
        : keys[0]?.id ?? null
      const rawUntil = typeof parsed.transitionUntil === 'string' ? parsed.transitionUntil : null
      const transitionUntil = rawUntil && Number.isFinite(Date.parse(rawUntil)) ? new Date(rawUntil).toISOString() : null
      this.state = {
        version: 1,
        activeKeyId,
        keys,
        transitionUntil,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
        updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : 'stored',
      }
    } catch {
      // A corrupt keyring file starts without stored keys; env keys still work.
    }
  }

  snapshot(): PersistedAuditKeyring {
    return {
      activeKeyId: this.state.activeKeyId,
      keys: this.state.keys.map((key) => ({ ...key })),
      transitionUntil: this.state.transitionUntil,
    }
  }

  getState(): { activeKeyId: string | null; keyIds: string[]; transitionUntil: string | null; updatedAt: string; updatedBy: string } {
    return {
      activeKeyId: this.state.activeKeyId,
      keyIds: this.state.keys.map((key) => key.id),
      transitionUntil: this.state.transitionUntil,
      updatedAt: this.state.updatedAt,
      updatedBy: this.state.updatedBy,
    }
  }

  async rotate(input: {
    newKeyId: string
    newSecret?: string
    transitionUntil?: string | null
  }, actor: string): Promise<{
    activeKeyId: string
    keyIds: string[]
    transitionUntil: string | null
    generatedSecret: string | null
    previousActiveKeyId: string | null
    previousTransitionUntil: string | null
  }> {
    const newKeyId = input.newKeyId.trim()
    if (!validKeyId(newKeyId)) throw new Error('newKeyId must match [A-Za-z0-9._-]{1,64}.')
    let newSecret = input.newSecret?.trim()
    let generatedSecret: string | null = null
    if (newSecret !== undefined && newSecret !== '') {
      if (newSecret.length < 16 || newSecret.length > 512) {
        throw new Error('newSecret must be between 16 and 512 characters.')
      }
    } else {
      newSecret = randomBytes(24).toString('hex')
      generatedSecret = newSecret
    }
    let transitionUntil: string | null = null
    if (input.transitionUntil !== undefined && input.transitionUntil !== null && input.transitionUntil !== '') {
      const parsed = Date.parse(input.transitionUntil)
      if (!Number.isFinite(parsed) || parsed <= Date.now()) {
        throw new Error('transitionUntil must be a valid future ISO timestamp.')
      }
      transitionUntil = new Date(parsed).toISOString()
    }
    return await withLock(this.lockDir, 'config-audit-keyring', async () => {
      if (this.state.keys.some((key) => key.id === newKeyId)) {
        throw new Error(`newKeyId "${newKeyId}" already exists in the keyring.`)
      }
      const previousActiveKeyId = this.state.activeKeyId
      const previousTransitionUntil = this.state.transitionUntil
      const keys = [...this.state.keys, { id: newKeyId, secret: newSecret! }]
      const activeKeyId = newKeyId
      this.state = {
        version: 1,
        activeKeyId,
        keys,
        transitionUntil,
        updatedAt: new Date().toISOString(),
        updatedBy: actor || 'operator',
      }
      await writeFileAtomic(this.filePath, `${JSON.stringify(this.state, null, 2)}\n`, { mode: 0o600 })
      return {
        activeKeyId,
        keyIds: keys.map((key) => key.id),
        transitionUntil,
        generatedSecret,
        previousActiveKeyId,
        previousTransitionUntil,
      }
    })
  }
}
