#!/usr/bin/env tsx
/**
 * R554: verify an HMAC signature of a config audit export file (JSONL, CSV or
 * XLSX) with a direct key or a keyring. Exit codes: 0 valid, 1 invalid/unknown
 * key/expired, 2 usage or file error.
 *
 * Examples:
 *   tsx scripts/verify-config-audit.mts --file audit.jsonl --signature "hmac-sha256=..." --key "0123456789abcdef"
 *   tsx scripts/verify-config-audit.mts --file audit.xlsx --signature "hmac-sha256=..." \
 *     --keyring '{"k2":"secret2","k1":"secret1"}' --key-id k2 --transition-until 2026-12-31T00:00:00Z
 */
import { readFile } from 'node:fs/promises'

import { verifyConfigAuditSignature } from '../agent-env-mcp-server/src/lib/config-audit-signing.js'

function usage(message?: string): never {
  if (message) process.stderr.write(`ERROR ${message}\n`)
  process.stderr.write(
    'USAGE tsx scripts/verify-config-audit.mts --file <path> (--signature <sig> | --signature-file <path>) (--key <secret> | --keyring <json> | --keyring-file <path>) [--key-id <id>] [--active-key-id <id>] [--transition-until <iso>]\n',
  )
  process.exit(2)
}

const args = process.argv.slice(2)
const opts: Record<string, string> = {}
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]!
  if (!arg.startsWith('--')) usage(`unexpected argument: ${arg}`)
  const key = arg.slice(2)
  const value = args[i + 1]
  if (value === undefined) usage(`missing value for --${key}`)
  opts[key] = value
  i += 1
}

const filePath = opts.file
if (!filePath) usage('--file is required')
let body: Buffer
try {
  body = await readFile(filePath)
} catch (error) {
  usage(`cannot read file ${filePath}: ${error instanceof Error ? error.message : String(error)}`)
}

let signature = opts.signature
if (!signature && opts['signature-file']) {
  try {
    signature = (await readFile(opts['signature-file'], 'utf8')).trim()
  } catch (error) {
    usage(`cannot read signature file: ${error instanceof Error ? error.message : String(error)}`)
  }
}
if (!signature) usage('--signature or --signature-file is required')

const keyringRaw = opts.keyring
  ? opts.keyring
  : opts['keyring-file']
    ? await readFile(opts['keyring-file'], 'utf8').catch((error) => usage(`cannot read keyring file: ${String(error)}`))
    : ''
let keysMap: Record<string, string> = {}
if (keyringRaw) {
  try {
    const parsed = JSON.parse(keyringRaw) as unknown
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (entry && typeof entry === 'object' && typeof (entry as { id?: unknown }).id === 'string') {
          const secret = (entry as { secret?: unknown }).secret
          if (typeof secret === 'string') keysMap[(entry as { id: string }).id] = secret
        }
      }
    } else if (parsed && typeof parsed === 'object') {
      for (const [id, secret] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof secret === 'string') keysMap[id] = secret
      }
    }
    if (Object.keys(keysMap).length === 0) usage('keyring has no usable keys')
  } catch (error) {
    usage(`keyring is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
}

const env = process.env
for (const name of [
  'AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS',
  'AGENT_ENV_CONFIG_AUDIT_HMAC_OLD_KEYS',
  'AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS_OLD',
  'AGENT_ENV_CONFIG_AUDIT_HMAC_KEY',
  'CONFIG_AUDIT_HMAC_KEY',
  'AGENT_ENV_CONFIG_AUDIT_SIGNING_KEY',
  'AGENT_ENV_CONFIG_AUDIT_HMAC_KEY_ID',
  'AGENT_ENV_CONFIG_AUDIT_HMAC_TRANSITION_UNTIL',
  'AGENT_ENV_CONFIG_AUDIT_HMAC_OLD_KEY_GRACE_UNTIL',
]) {
  delete env[name]
}

if (keyringRaw) {
  const ids = Object.keys(keysMap)
  const activeKeyId = opts['active-key-id'] ?? ids[0]!
  env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS = JSON.stringify(keysMap)
  env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY_ID = activeKeyId
  if (opts['transition-until']) env.AGENT_ENV_CONFIG_AUDIT_HMAC_TRANSITION_UNTIL = opts['transition-until']
} else if (opts.key) {
  if (opts.key.length < 16) usage('--key must be at least 16 characters')
  env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY = opts.key
  env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY_ID = opts['key-id'] ?? opts['active-key-id'] ?? 'default'
} else {
  usage('--key or --keyring (or --keyring-file) is required')
}

const result = verifyConfigAuditSignature({
  body,
  signature,
  keyId: opts['key-id'] ?? null,
})
if (result.valid) {
  process.stdout.write(
    `VALID file=${filePath} keyId=${result.keyId} activeKeyId=${result.activeKeyId} usedOldKey=${result.usedOldKey} acceptedOldKey=${result.acceptedOldKey} transitionUntil=${result.transitionUntil ?? 'none'}\n`,
  )
  process.exit(0)
}
process.stdout.write(
  `INVALID file=${filePath} error=${result.error ?? 'invalid-signature'} keyId=${result.keyId ?? 'unknown'} activeKeyId=${result.activeKeyId ?? 'none'} usedOldKey=${result.usedOldKey} transitionUntil=${result.transitionUntil ?? 'none'}\n`,
)
process.exit(1)
