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
      '   or tsx scripts/verify-config-audit.mts --manifest <package.json> [--dir <export-dir>] (--key <secret> | --keyring <json> | --keyring-file <path>) [--key-id <id>] [--active-key-id <id>] [--transition-until <iso>]\n' +
      '   or tsx scripts/verify-config-audit.mts --file <audit.jsonl> --chain\n' +
      '   or tsx scripts/verify-config-audit.mts --file <audit.jsonl> --anchor <anchor.json> (--key <secret> | --keyring <json> | --keyring-file <path>) [--key-id <id>]\n' +
      '   or tsx scripts/verify-config-audit.mts --file <audit.jsonl> --anchors <anchors.json> (--key <secret> | --keyring <json> | --keyring-file <path>) [--key-id <id>]\n' +
      '   or tsx scripts/verify-config-audit.mts --file <audit.jsonl> --anchor-manifest <manifest.json> (--key <secret> | --keyring <json> | --keyring-file <path>) [--key-id <id>]\n',
  )
  process.exit(2)
}

const args = process.argv.slice(2)
const opts: Record<string, string> = {}
const booleanFlags = new Set(['chain'])
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]!
  if (!arg.startsWith('--')) usage(`unexpected argument: ${arg}`)
  const key = arg.slice(2)
  if (booleanFlags.has(key)) {
    opts[key] = 'true'
    continue
  }
  const value = args[i + 1]
  if (value === undefined) usage(`missing value for --${key}`)
  opts[key] = value
  i += 1
}

function verifyJsonlChainText(raw: string): {
  valid: boolean
  count: number
  head: string | null
  reason: string | null
  index: number | null
  brokenAt: string | null
  expectedPrev: string | null
  actualPrev: string | null
} {
  const lines = raw.split('\n').map((line) => line.trim()).filter(Boolean)
  let expectedPrev: string | null = null
  let head: string | null = null
  const fail = (reason: string, index: number, brokenAt: string | null, actualPrev: string | null) => ({
    valid: false,
    count: lines.length,
    head,
    reason,
    index,
    brokenAt,
    expectedPrev,
    actualPrev,
  })
  for (let index = 0; index < lines.length; index += 1) {
    let entry: Record<string, unknown>
    try {
      entry = JSON.parse(lines[index]!) as Record<string, unknown>
    } catch {
      return fail('corrupt-entry', index, null, null)
    }
    if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string') return fail('corrupt-entry', index, null, null)
    if (typeof entry.hash !== 'string' || !entry.hash) return fail('missing-hash', index, entry.id, null)
    const prevHash = typeof entry.prevHash === 'string' ? entry.prevHash : null
    if (prevHash !== expectedPrev) return fail('broken-link', index, entry.id, prevHash)
    const payload: string = JSON.stringify({
      id: entry.id,
      at: entry.at,
      actor: entry.actor,
      actorRole: entry.actorRole ?? null,
      category: entry.category,
      action: entry.action,
      target: entry.target,
      before: entry.before ?? null,
      after: entry.after ?? null,
      note: entry.note ?? null,
      prevHash,
    })
    const computed: string = createHash('sha256').update(payload).digest('hex')
    if (computed !== entry.hash) return fail('invalid-hash', index, entry.id, prevHash)
    expectedPrev = entry.hash
    head = entry.hash
  }
  return { valid: true, count: lines.length, head, reason: null, index: null, brokenAt: null, expectedPrev: null, actualPrev: null }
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

function anchorCanonicalHash(anchor: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(anchor)).digest('hex')
}

function verifyAnchorListAgainstJsonl(
  anchors: Array<{ anchor: Record<string, unknown>; signature?: string; keyId?: string | null }>,
  rawData: string,
): { ok: boolean; error: string | null; index: number | null; chainCount: number; lastHead: string | null } {
  const chainResult = verifyJsonlChainText(rawData)
  if (!chainResult.valid) return { ok: false, error: 'anchor-chain-invalid', index: chainResult.index, chainCount: chainResult.count, lastHead: chainResult.head }
  const entries = rawData
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>)
  for (let index = 0; index < anchors.length; index += 1) {
    const entry = anchors[index]!
    const anchor = entry.anchor
    if (typeof anchor.count !== 'number' || (typeof anchor.head !== 'string' && anchor.head !== null)) {
      return { ok: false, error: 'anchor-invalid', index, chainCount: chainResult.count, lastHead: chainResult.head }
    }
    const expectedPrev = index === 0 ? null : anchorCanonicalHash(anchors[index - 1]!.anchor)
    const actualPrev = typeof anchor.prevAnchorHash === 'string' ? anchor.prevAnchorHash : null
    if (actualPrev !== expectedPrev) {
      return { ok: false, error: 'anchor-chain-link', index, chainCount: chainResult.count, lastHead: chainResult.head }
    }
    if (anchor.count > entries.length || anchor.count < 0) {
      return { ok: false, error: 'anchor-count-mismatch', index, chainCount: chainResult.count, lastHead: chainResult.head }
    }
    const prefixHead = anchor.count === 0 ? null : (typeof entries[anchor.count - 1]?.hash === 'string' ? entries[anchor.count - 1]!.hash : null)
    if (prefixHead !== anchor.head) {
      return { ok: false, error: 'anchor-head-mismatch', index, chainCount: chainResult.count, lastHead: chainResult.head }
    }
  }
  const last = anchors[anchors.length - 1]?.anchor
  return {
    ok: true,
    error: null,
    index: null,
    chainCount: chainResult.count,
    lastHead: typeof last?.head === 'string' ? last.head : null,
  }
}

if (opts.anchors) {
  const anchorsPath = opts.anchors
  const dataPath = opts.file
  if (!dataPath) usage('--anchors requires --file <audit.jsonl>')
  let rawAnchors: string
  try {
    rawAnchors = await readFile(anchorsPath, 'utf8')
  } catch (error) {
    usage(`cannot read anchors ${anchorsPath}: ${error instanceof Error ? error.message : String(error)}`)
  }
  let rawData: string
  try {
    rawData = await readFile(dataPath, 'utf8')
  } catch (error) {
    usage(`cannot read file ${dataPath}: ${error instanceof Error ? error.message : String(error)}`)
  }
  let parsedAnchors: unknown
  try {
    parsedAnchors = JSON.parse(rawAnchors)
  } catch (error) {
    usage(`anchors file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  const list = (Array.isArray(parsedAnchors)
    ? parsedAnchors
    : parsedAnchors && typeof parsedAnchors === 'object' && Array.isArray((parsedAnchors as { anchors?: unknown }).anchors)
      ? (parsedAnchors as { anchors: unknown[] }).anchors
      : []) as Array<{ anchor?: Record<string, unknown>; signature?: string; keyId?: string | null }>
  if (list.length === 0 || list.some((entry) => !entry || typeof entry !== 'object' || !entry.anchor)) {
    process.stdout.write(`INVALID anchors=${anchorsPath} error=anchor-invalid\n`)
    process.exit(1)
  }
  const anchors = list.map((entry) => ({ anchor: entry.anchor as Record<string, unknown>, signature: entry.signature, keyId: entry.keyId ?? null }))
  await applyKeyOptions()
  for (let index = 0; index < anchors.length; index += 1) {
    const entry = anchors[index]!
    const sigResult = verifyConfigAuditSignature({
      body: JSON.stringify(entry.anchor),
      signature: entry.signature ?? '',
      keyId: opts['key-id'] ?? entry.keyId ?? null,
    })
    if (!sigResult.valid) {
      process.stdout.write(
        `INVALID anchors=${anchorsPath} error=anchor-signature-invalid index=${index} signatureError=${sigResult.error ?? 'invalid-signature'} keyId=${sigResult.keyId ?? 'unknown'}\n`,
      )
      process.exit(1)
    }
  }
  const check = verifyAnchorListAgainstJsonl(anchors, rawData)
  if (!check.ok) {
    process.stdout.write(
      `INVALID anchors=${anchorsPath} error=${check.error ?? 'anchor-invalid'} index=${check.index ?? 'unknown'} chainCount=${check.chainCount}\n`,
    )
    process.exit(1)
  }
  process.stdout.write(
    `VALID anchors=${anchorsPath} file=${dataPath} count=${anchors.length} lastAnchorCount=${String(anchors[anchors.length - 1]?.anchor.count ?? 'none')} lastHead=${check.lastHead ?? 'none'} chainCount=${check.chainCount}\n`,
  )
  process.exit(0)
}

if (opts['anchor-manifest']) {
  const manifestPath = opts['anchor-manifest']
  const dataPath = opts.file
  if (!dataPath) usage('--anchor-manifest requires --file <audit.jsonl>')
  let rawManifest: string
  try {
    rawManifest = await readFile(manifestPath, 'utf8')
  } catch (error) {
    usage(`cannot read anchor manifest ${manifestPath}: ${error instanceof Error ? error.message : String(error)}`)
  }
  let rawData: string
  try {
    rawData = await readFile(dataPath, 'utf8')
  } catch (error) {
    usage(`cannot read file ${dataPath}: ${error instanceof Error ? error.message : String(error)}`)
  }
  let parsedManifest: { manifest?: Record<string, unknown>; signature?: string; keyId?: string | null } | null = null
  try {
    parsedManifest = JSON.parse(rawManifest) as { manifest?: Record<string, unknown>; signature?: string; keyId?: string | null }
  } catch (error) {
    usage(`anchor manifest is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  const manifest = parsedManifest?.manifest
  if (!manifest || !Array.isArray(manifest.anchors)) {
    process.stdout.write(`INVALID anchor-manifest=${manifestPath} error=manifest-invalid\n`)
    process.exit(1)
  }
  await applyKeyOptions()
  const sigResult = verifyConfigAuditSignature({
    body: JSON.stringify(manifest),
    signature: parsedManifest?.signature ?? '',
    keyId: opts['key-id'] ?? parsedManifest?.keyId ?? null,
  })
  if (!sigResult.valid) {
    process.stdout.write(
      `INVALID anchor-manifest=${manifestPath} error=${sigResult.error ?? 'invalid-signature'} keyId=${sigResult.keyId ?? 'unknown'}\n`,
    )
    process.exit(1)
  }
  const anchors = (manifest.anchors as Array<{ anchor?: Record<string, unknown>; signature?: string; keyId?: string | null }>).map((entry) => ({
    anchor: entry.anchor as Record<string, unknown>,
    signature: entry.signature,
    keyId: entry.keyId ?? null,
  }))
  const digest = createHash('sha256').update(JSON.stringify(manifest.anchors)).digest('hex')
  if (typeof manifest.anchorsDigest !== 'string' || manifest.anchorsDigest !== digest) {
    process.stdout.write(`INVALID anchor-manifest=${manifestPath} error=manifest-digest-mismatch\n`)
    process.exit(1)
  }
  const check = verifyAnchorListAgainstJsonl(anchors, rawData)
  if (!check.ok) {
    const manifestError =
      check.error === 'anchor-chain-invalid'
        ? 'manifest-chain-invalid'
        : check.error === 'anchor-chain-link'
          ? 'manifest-anchor-link-mismatch'
          : check.error === 'anchor-head-mismatch' || check.error === 'anchor-count-mismatch'
            ? 'manifest-anchor-head-mismatch'
            : check.error ?? 'manifest-invalid'
    process.stdout.write(
      `INVALID anchor-manifest=${manifestPath} error=${manifestError} index=${check.index ?? 'unknown'} chainCount=${check.chainCount} keyId=${sigResult.keyId}\n`,
    )
    process.exit(1)
  }
  process.stdout.write(
    `VALID anchor-manifest=${manifestPath} file=${dataPath} anchors=${anchors.length} chainCount=${check.chainCount} lastHead=${check.lastHead ?? 'none'} keyId=${sigResult.keyId}\n`,
  )
  process.exit(0)
}

if (opts.chain) {
  const chainFile = opts.file
  if (!chainFile) usage('--chain requires --file <path>')
  let rawChain: string
  try {
    rawChain = await readFile(chainFile, 'utf8')
  } catch (error) {
    usage(`cannot read file ${chainFile}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const chainResult = verifyJsonlChainText(rawChain)
  if (chainResult.valid) {
    process.stdout.write(`VALID chain file=${chainFile} count=${chainResult.count} head=${chainResult.head ?? 'none'}\n`)
    process.exit(0)
  }
  process.stdout.write(
    `INVALID chain file=${chainFile} error=${chainResult.reason ?? 'invalid-chain'} index=${chainResult.index ?? 'unknown'} brokenAt=${chainResult.brokenAt ?? 'unknown'} expectedPrev=${chainResult.expectedPrev ?? 'none'} actualPrev=${chainResult.actualPrev ?? 'none'}\n`,
  )
  process.exit(1)
}

if (opts.anchor) {
  const anchorPath = opts.anchor
  const dataPath = opts.file
  if (!dataPath) usage('--anchor requires --file <audit.jsonl>')
  let rawAnchor: string
  try {
    rawAnchor = await readFile(anchorPath, 'utf8')
  } catch (error) {
    usage(`cannot read anchor ${anchorPath}: ${error instanceof Error ? error.message : String(error)}`)
  }
  let rawData: string
  try {
    rawData = await readFile(dataPath, 'utf8')
  } catch (error) {
    usage(`cannot read file ${dataPath}: ${error instanceof Error ? error.message : String(error)}`)
  }
  let parsedAnchor: { anchor?: Record<string, unknown>; signature?: string; keyId?: string | null } | null = null
  try {
    parsedAnchor = JSON.parse(rawAnchor) as { anchor?: Record<string, unknown>; signature?: string; keyId?: string | null }
  } catch (error) {
    usage(`anchor is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  const anchor = parsedAnchor?.anchor
  if (!anchor || typeof anchor.count !== 'number' || (typeof anchor.head !== 'string' && anchor.head !== null)) {
    process.stdout.write(`INVALID anchor=${anchorPath} error=anchor-invalid\n`)
    process.exit(1)
  }
  await applyKeyOptions()
  const sigResult = verifyConfigAuditSignature({
    body: JSON.stringify(anchor),
    signature: parsedAnchor?.signature ?? '',
    keyId: opts['key-id'] ?? parsedAnchor?.keyId ?? null,
  })
  if (!sigResult.valid) {
    process.stdout.write(
      `INVALID anchor=${anchorPath} error=${sigResult.error ?? 'invalid-signature'} keyId=${sigResult.keyId ?? 'unknown'}\n`,
    )
    process.exit(1)
  }
  const chainResult = verifyJsonlChainText(rawData)
  if (!chainResult.valid) {
    process.stdout.write(
      `INVALID anchor=${anchorPath} error=anchor-chain-invalid chainError=${chainResult.reason ?? 'invalid-chain'} index=${chainResult.index ?? 'unknown'}\n`,
    )
    process.exit(1)
  }
  if (chainResult.count < anchor.count) {
    process.stdout.write(
      `INVALID anchor=${anchorPath} error=anchor-count-mismatch expected=${anchor.count} actual=${chainResult.count}\n`,
    )
    process.exit(1)
  }
  const lines = rawData.split('\n').map((line) => line.trim()).filter(Boolean)
  const prefixEntry = anchor.count === 0 ? null : (JSON.parse(lines[anchor.count - 1]!) as { hash?: string })
  const prefixHead = anchor.count === 0 ? null : prefixEntry?.hash ?? null
  if (prefixHead !== anchor.head) {
    process.stdout.write(
      `INVALID anchor=${anchorPath} error=anchor-head-mismatch expected=${String(anchor.head ?? 'none')} actual=${prefixHead ?? 'none'}\n`,
    )
    process.exit(1)
  }
  process.stdout.write(
    `VALID anchor=${anchorPath} file=${dataPath} count=${anchor.count} head=${String(anchor.head ?? 'none')} keyId=${sigResult.keyId} currentCount=${chainResult.count}\n`,
  )
  process.exit(0)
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
