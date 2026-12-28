#!/usr/bin/env tsx
/**
 * R554/R555: verify HMAC signatures for config audit exports (JSONL, CSV or
 * XLSX) with a direct key or a keyring, and verify a signed export package
 * manifest (single signature plus SHA-256 hashes of all three files and the
 * audit hash chain). Exit codes: 0 valid, 1 invalid/unknown key/expired/hash
 * mismatch, 2 usage or file error.
 *
 * Examples:
 *   tsx scripts/verify-config-audit.mts --file audit.jsonl --signature "hmac-sha256=..." --key "0123456789abcdef"
 *   tsx scripts/verify-config-audit.mts --file audit.xlsx --signature "hmac-sha256=..." \
 *     --keyring '{"k2":"secret2","k1":"secret1"}' --key-id k2 --transition-until 2026-12-31T00:00:00Z
 *   tsx scripts/verify-config-audit.mts --manifest package.json --dir ./exports --keyring-file keyring.json --key-id k2
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { verifyConfigAuditSignature } from '../agent-env-mcp-server/src/lib/config-audit-signing.js'

function usage(message?: string): never {
  if (message) process.stderr.write(`ERROR ${message}\n`)
  process.stderr.write(
    'USAGE tsx scripts/verify-config-audit.mts --file <path> (--signature <sig> | --signature-file <path>) (--key <secret> | --keyring <json> | --keyring-file <path>) [--key-id <id>] [--active-key-id <id>] [--transition-until <iso>]\n' +
      '   or tsx scripts/verify-config-audit.mts --manifest <package.json> [--dir <export-dir>] (--key <secret> | --keyring <json> | --keyring-file <path>) [--key-id <id>] [--active-key-id <id>] [--transition-until <iso>]\n',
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

async function applyKeyOptions(): Promise<void> {
  const keyringRaw = opts.keyring
    ? opts.keyring
    : opts['keyring-file']
      ? await readFile(opts['keyring-file'], 'utf8').catch((error) => usage(`cannot read keyring file: ${String(error)}`))
      : ''
  if (keyringRaw) {
    let keysMap: Record<string, string> = {}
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
    const ids = Object.keys(keysMap)
    const activeKeyId = opts['active-key-id'] ?? ids[0]!
    env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS = JSON.stringify(keysMap)
    env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY_ID = activeKeyId
    if (opts['transition-until']) env.AGENT_ENV_CONFIG_AUDIT_HMAC_TRANSITION_UNTIL = opts['transition-until']
    return
  }
  if (opts.key) {
    if (opts.key.length < 16) usage('--key must be at least 16 characters')
    env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY = opts.key
    env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY_ID = opts['key-id'] ?? opts['active-key-id'] ?? 'default'
    return
  }
  usage('--key or --keyring (or --keyring-file) is required')
}

if (opts.manifest) {
  const manifestPath = opts.manifest
  let rawManifest: string
  try {
    rawManifest = await readFile(manifestPath, 'utf8')
  } catch (error) {
    usage(`cannot read manifest ${manifestPath}: ${error instanceof Error ? error.message : String(error)}`)
  }
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(rawManifest) as Record<string, unknown>
  } catch (error) {
    usage(`manifest is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  const manifest = (
    parsed.manifest && typeof parsed.manifest === 'object' ? parsed.manifest : parsed
  ) as Record<string, unknown>
  const signature =
    typeof parsed.signature === 'string'
      ? parsed.signature
      : opts.signature ?? (opts['signature-file'] ? (await readFile(opts['signature-file'], 'utf8').catch(() => null))?.trim() : undefined)
  if (!signature) usage('manifest has no signature (or pass --signature)')
  await applyKeyOptions()
  const result = verifyConfigAuditSignature({
    body: JSON.stringify(manifest),
    signature,
    keyId: opts['key-id'] ?? null,
  })
  if (!result.valid) {
    process.stdout.write(
      `INVALID manifest=${manifestPath} error=${result.error ?? 'invalid-signature'} keyId=${result.keyId ?? 'unknown'} activeKeyId=${result.activeKeyId ?? 'none'}\n`,
    )
    process.exit(1)
  }
  const chain = manifest.chain as { valid?: unknown; reason?: unknown; brokenAt?: unknown } | undefined
  if (chain && chain.valid === false) {
    process.stdout.write(
      `INVALID manifest=${manifestPath} error=chain-invalid chainReason=${String(chain.reason ?? 'unknown')} brokenAt=${String(chain.brokenAt ?? 'unknown')} keyId=${result.keyId}\n`,
    )
    process.exit(1)
  }
  const files = manifest.files && typeof manifest.files === 'object' ? (manifest.files as Record<string, unknown>) : {}
  let checkedFiles = 0
  if (opts.dir) {
    for (const [format, value] of Object.entries(files)) {
      if (!value || typeof value !== 'object') continue
      const entry = value as { name?: unknown; sha256?: unknown }
      const name = typeof entry.name === 'string' ? entry.name : `config-audit.${format}`
      let body: Buffer
      try {
        body = await readFile(join(opts.dir, name))
      } catch {
        process.stdout.write(
          `INVALID manifest=${manifestPath} error=missing-file file=${name} keyId=${result.keyId}\n`,
        )
        process.exit(1)
      }
      const digest = createHash('sha256').update(body).digest('hex')
      if (typeof entry.sha256 !== 'string' || entry.sha256 !== digest) {
        process.stdout.write(
          `INVALID manifest=${manifestPath} error=file-hash-mismatch file=${name} expected=${String(entry.sha256 ?? 'none')} actual=${digest} keyId=${result.keyId}\n`,
        )
        process.exit(1)
      }
      checkedFiles += 1
    }
  }
  process.stdout.write(
    `VALID manifest=${manifestPath} keyId=${result.keyId} activeKeyId=${result.activeKeyId} files=${checkedFiles} chain=valid\n`,
  )
  process.exit(0)
}

const filePath = opts.file
if (!filePath) usage('--file or --manifest is required')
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

await applyKeyOptions()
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
