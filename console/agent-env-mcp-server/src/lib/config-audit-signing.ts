/**
 * R553: HMAC keyring and rotation support for config audit exports.
 *
 * Active key signs exports. Old keys remain accepted for verification until the
 * transition deadline. Secrets stay in environment variables and are never
 * returned by metadata endpoints.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

export interface ConfigAuditKey {
  id: string
  secret: string
}

export interface ConfigAuditKeyring {
  active: ConfigAuditKey | null
  keys: ConfigAuditKey[]
  transitionUntil: string | null
  transitionActive: boolean
}

/** R554: keyring persisted by the console rotation panel (secrets in a 0600 file). */
export interface PersistedAuditKeyring {
  activeKeyId: string | null
  keys: ConfigAuditKey[]
  transitionUntil: string | null
}

export interface AuditSignatureResult {
  signature: string
  algorithm: 'HMAC-SHA256' | 'none'
  keyId: string
}

export interface AuditVerifyResult {
  ok: boolean
  valid: boolean
  keyId: string | null
  activeKeyId: string | null
  usedOldKey: boolean
  acceptedOldKey: boolean
  transitionUntil: string | null
  error: string | null
}

function parseKeyMap(raw: string | undefined, envName: string): ConfigAuditKey[] {
  const value = raw?.trim()
  if (!value) return []
  const rawEntries: Array<[string, string]> = []
  if (value.startsWith('{')) {
    try {
      const parsed = JSON.parse(value) as Record<string, unknown>
      for (const [id, secret] of Object.entries(parsed)) {
        if (typeof secret === 'string' && id.trim() && secret.trim()) rawEntries.push([id.trim(), secret])
      }
    } catch {
      throw new Error(`${envName} must be valid JSON mapping keyId to secret`)
    }
  } else {
    for (const part of value.split(/[;,]/)) {
      const trimmed = part.trim()
      if (!trimmed) continue
      const eq = trimmed.indexOf('=')
      if (eq <= 0) throw new Error(`${envName} entries must be keyId=secret`)
      const id = trimmed.slice(0, eq).trim()
      const secret = trimmed.slice(eq + 1).trim()
      if (id && secret) rawEntries.push([id, secret])
    }
  }
  return rawEntries.map(([id, secret]) => ({ id, secret }))
}

function keyIdLooksValid(id: string): boolean {
  return /^[A-Za-z0-9._-]{1,64}$/.test(id)
}

export function envHasConfigAuditKeyring(): boolean {
  const env = process.env
  return Boolean(
    env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS?.trim() ||
      env.AGENT_ENV_CONFIG_AUDIT_HMAC_OLD_KEYS?.trim() ||
      env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS_OLD?.trim() ||
      env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY?.trim() ||
      env.CONFIG_AUDIT_HMAC_KEY?.trim() ||
      env.AGENT_ENV_CONFIG_AUDIT_SIGNING_KEY?.trim(),
  )
}

export function transitionDeadline(raw?: string): string | null {
  const value = raw?.trim()
  if (!value) return null
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return null
  return new Date(parsed).toISOString()
}

export function resolveConfigAuditKeyring(nowMs = Date.now(), persisted?: PersistedAuditKeyring | null): ConfigAuditKeyring {
  const env = process.env
  const jsonKeys = parseKeyMap(env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS, 'AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS')
  const oldKeys = parseKeyMap(
    env.AGENT_ENV_CONFIG_AUDIT_HMAC_OLD_KEYS ?? env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS_OLD,
    'AGENT_ENV_CONFIG_AUDIT_HMAC_OLD_KEYS',
  )
  const legacySecret = env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY?.trim() || env.CONFIG_AUDIT_HMAC_KEY?.trim() || env.AGENT_ENV_CONFIG_AUDIT_SIGNING_KEY?.trim() || ''
  const explicitId = env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY_ID?.trim() || ''
  const keys: ConfigAuditKey[] = []
  const seen = new Set<string>()
  for (const key of [...jsonKeys, ...oldKeys]) {
    if (!keyIdLooksValid(key.id)) continue
    if (seen.has(key.id)) continue
    seen.add(key.id)
    keys.push(key)
  }
  let active: ConfigAuditKey | null = null
  let persistedTransition: string | null = null
  const envHasKeys = keys.length > 0 || Boolean(legacySecret)
  if (keys.length > 0) {
    active = (explicitId ? keys.find((key) => key.id === explicitId) : keys[0]) ?? keys[0] ?? null
  } else if (legacySecret) {
    const id = keyIdLooksValid(explicitId) ? explicitId : 'default'
    active = { id, secret: legacySecret }
    keys.push(active)
  } else if (persisted && Array.isArray(persisted.keys) && persisted.keys.length > 0) {
    for (const candidate of persisted.keys) {
      if (!candidate || typeof candidate.id !== 'string' || typeof candidate.secret !== 'string') continue
      if (!keyIdLooksValid(candidate.id) || !candidate.secret || seen.has(candidate.id)) continue
      seen.add(candidate.id)
      keys.push({ id: candidate.id, secret: candidate.secret })
    }
    if (keys.length > 0) {
      active = (persisted.activeKeyId ? keys.find((key) => key.id === persisted.activeKeyId) : keys[0]) ?? keys[0] ?? null
      persistedTransition = transitionDeadline(persisted.transitionUntil ?? undefined)
    }
  }
  if (legacySecret && active && legacySecret !== active.secret) {
    const legacyId = explicitId && explicitId !== active.id ? explicitId : 'legacy'
    if (keyIdLooksValid(legacyId) && !seen.has(legacyId)) {
      keys.push({ id: legacyId, secret: legacySecret })
    }
  }
  if (active && !seen.has(active.id)) keys.unshift(active)
  const untilRaw =
    env.AGENT_ENV_CONFIG_AUDIT_HMAC_TRANSITION_UNTIL ??
    env.AGENT_ENV_CONFIG_AUDIT_HMAC_OLD_KEY_GRACE_UNTIL
  const transitionUntil = envHasKeys ? transitionDeadline(untilRaw) : persistedTransition
  const transitionActive = transitionUntil === null ? true : nowMs <= Date.parse(transitionUntil)
  return { active, keys, transitionUntil, transitionActive }
}

function normalizeSignature(value: string): string {
  const trimmed = value.trim()
  if (trimmed.startsWith('hmac-sha256=')) return trimmed.slice('hmac-sha256='.length).trim()
  return trimmed
}

export function signConfigAuditBody(
  body: Buffer | string,
  nowMs = Date.now(),
  persisted?: PersistedAuditKeyring | null,
): AuditSignatureResult {
  const keyring = resolveConfigAuditKeyring(nowMs, persisted)
  if (!keyring.active) {
    return { signature: 'unsigned', algorithm: 'none', keyId: 'none' }
  }
  const digest = createHmac('sha256', keyring.active.secret).update(body).digest('hex')
  return { signature: `hmac-sha256=${digest}`, algorithm: 'HMAC-SHA256', keyId: keyring.active.id }
}

export function verifyConfigAuditSignature(input: {
  body: Buffer | string
  signature: string
  keyId?: string | null
  nowMs?: number
  persisted?: PersistedAuditKeyring | null
}): AuditVerifyResult {
  const nowMs = input.nowMs ?? Date.now()
  const keyring = resolveConfigAuditKeyring(nowMs, input.persisted)
  const activeKeyId = keyring.active?.id ?? null
  const fail = (
    error: string,
    keyId: string | null = input.keyId?.trim() || null,
    usedOldKey = false,
    acceptedOldKey = false,
  ): AuditVerifyResult => ({
    ok: false,
    valid: false,
    keyId,
    activeKeyId,
    usedOldKey,
    acceptedOldKey,
    transitionUntil: keyring.transitionUntil,
    error,
  })
  const provided = input.signature?.trim() ?? ''
  if (!provided || provided === 'unsigned') return fail('missing-signature')
  const requestedKeyId = input.keyId?.trim() || null
  let key: ConfigAuditKey | undefined
  if (requestedKeyId) {
    if (!keyIdLooksValid(requestedKeyId)) return fail('unknown-key-id', requestedKeyId)
    key = keyring.keys.find((candidate) => candidate.id === requestedKeyId)
    if (!key) return fail('unknown-key-id', requestedKeyId)
  } else {
    key = keyring.active ?? undefined
    if (!key) return fail('missing-signing-key', null)
  }
  const isActive = keyring.active?.id === key.id
  if (!isActive && !keyring.transitionActive) {
    return fail('old-key-expired', key.id, true, false)
  }
  const expected = createHmac('sha256', key.secret).update(input.body).digest()
  const normalized = normalizeSignature(provided)
  if (!/^[a-f0-9]{64}$/i.test(normalized)) return fail('invalid-signature', key.id, !isActive, false)
  const actual = Buffer.from(normalized, 'hex')
  const valid = actual.length === expected.length && timingSafeEqual(actual, expected)
  if (!valid) return fail('invalid-signature', key.id, !isActive, false)
  return {
    ok: true,
    valid: true,
    keyId: key.id,
    activeKeyId,
    usedOldKey: !isActive,
    acceptedOldKey: !isActive,
    transitionUntil: keyring.transitionUntil,
    error: null,
  }
}

export function configAuditSigningMetadata(nowMs = Date.now(), persisted?: PersistedAuditKeyring | null): {
  activeKeyId: string | null
  keyIds: string[]
  transitionUntil: string | null
  transitionActive: boolean
  source: 'env' | 'store' | 'none'
} {
  const keyring = resolveConfigAuditKeyring(nowMs, persisted)
  return {
    activeKeyId: keyring.active?.id ?? null,
    keyIds: keyring.keys.map((key) => key.id),
    transitionUntil: keyring.transitionUntil,
    transitionActive: keyring.transitionActive,
    source: envHasConfigAuditKeyring() ? 'env' : keyring.keys.length > 0 ? 'store' : 'none',
  }
}
