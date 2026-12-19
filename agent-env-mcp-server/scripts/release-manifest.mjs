#!/usr/bin/env node
/**
 * Build and sign release-manifest.json for the files in a release directory.
 *
 * The format matches console/docs/release-manifest.md: canonical JSON with a
 * SHA-256/size entry for every file, treeDigest over the sorted file list, and
 * a detached Ed25519 signature (base64url, no padding) in
 * release-manifest.json.sig. The private key is read from an environment
 * variable (RELEASE_SIGNING_KEY_PEM by default, PKCS8 PEM Ed25519) and is never
 * written to disk or printed.
 *
 * Usage:
 *   RELEASE_SIGNING_KEY_PEM="$(cat key.pem)" node scripts/release-manifest.mjs \
 *     --dir release --version 0.2.0 --tag v0.2.0 --commit <40-char-sha> \
 *     [--surface ../console/surface-pin.json] [--created-at 2026-12-19T00:00:00Z]
 *
 * This script only produces the release artifacts. It does not verify them
 * during auto-update or upgrade and does not change those paths (decision D3).
 */
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'

const MANIFEST_NAME = 'release-manifest.json'
const SIGNATURE_NAME = 'release-manifest.json.sig'

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null'
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  }
  return `{${Object.keys(value)
    .sort()
    .filter((key) => value[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
    .join(',')}}`
}

function sha256Hex(input) {
  return createHash('sha256').update(input, 'utf8').digest('hex')
}

function usage() {
  console.log(
    'usage: node scripts/release-manifest.mjs --dir <release-dir> --version <version> --tag <vX.Y.Z> --commit <sha> [--surface <surface-pin.json>] [--created-at <iso>] [--key-env <ENV>]',
  )
}

function fail(message) {
  console.error(`release-manifest: ${message}`)
  process.exit(1)
}

const args = process.argv.slice(2)
const options = {
  dir: 'release',
  version: '',
  tag: '',
  commit: '',
  surface: '',
  'created-at': '',
  'key-env': 'RELEASE_SIGNING_KEY_PEM',
}

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index]
  if (arg === '--help' || arg === '-h') {
    usage()
    process.exit(0)
  }
  if (!arg.startsWith('--')) fail(`unexpected argument ${JSON.stringify(arg)}`)
  const name = arg.slice(2)
  if (!(name in options)) fail(`unknown option ${arg}`)
  const value = args[index + 1]
  if (value === undefined || value.startsWith('--')) fail(`option ${arg} needs a value`)
  options[name] = value
  index += 1
}

if (!options.version) fail('--version is required')
if (!options.tag) fail('--tag is required')
if (options.tag !== `v${options.version}`) fail(`--tag ${options.tag} must be v${options.version}`)
if (!/^[0-9a-f]{40}$/i.test(options.commit)) fail('--commit must be a full 40-character commit SHA')

const createdAt = options['created-at'] || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(createdAt) || Number.isNaN(Date.parse(createdAt))) {
  fail('--created-at must be an RFC 3339 UTC timestamp such as 2026-12-19T00:00:00Z')
}

const keyEnv = options['key-env']
const keyPem = process.env[keyEnv]
if (!keyPem || !keyPem.trim()) {
  fail(
    `missing signing key in ${keyEnv}; add an Ed25519 PKCS8 PEM private key as the GitHub Actions secret ${keyEnv} (see console/docs/release-manifest.md). No manifest was written.`,
  )
}

let privateKey
try {
  privateKey = createPrivateKey({ key: keyPem, format: 'pem' })
} catch {
  fail(`${keyEnv} is not a readable PEM private key`)
}
if (privateKey.asymmetricKeyType !== 'ed25519') {
  fail(`${keyEnv} must be an Ed25519 private key (PKCS8 PEM)`)
}
const publicKey = createPublicKey(privateKey)
const keyId = `ed25519:${createHash('sha256')
  .update(publicKey.export({ type: 'spki', format: 'der' }))
  .digest('hex')
  .slice(0, 24)}`

const releaseDir = resolve(process.cwd(), options.dir)
let dirInfo
try {
  dirInfo = await stat(releaseDir)
} catch {
  fail(`release directory ${releaseDir} does not exist`)
}
if (!dirInfo.isDirectory()) fail(`${releaseDir} is not a directory`)

async function listFiles(dir = '') {
  const out = []
  for (const entry of await readdir(join(releaseDir, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name
    if (entry.isSymbolicLink()) fail(`symlink ${rel} is not allowed in the release directory`)
    if (entry.isDirectory()) out.push(...(await listFiles(rel)))
    else if (entry.isFile()) out.push(rel)
    else fail(`unsupported entry ${rel} in the release directory`)
  }
  return out
}

let files
try {
  files = []
  for (const rel of (await listFiles()).sort()) {
    if (rel === MANIFEST_NAME || rel === SIGNATURE_NAME) continue
    const bytes = await readFile(join(releaseDir, ...rel.split('/')))
    files.push({
      path: rel,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      size: bytes.length,
    })
  }
} catch (error) {
  fail(`cannot read release files: ${error.message}`)
}
if (files.length === 0) fail(`release directory ${releaseDir} has no files to list`)

let surface
if (options.surface) {
  const surfacePath = resolve(process.cwd(), options.surface)
  let parsed
  try {
    parsed = JSON.parse(await readFile(surfacePath, 'utf8'))
  } catch {
    fail(`surface pin ${surfacePath} is not valid JSON`)
  }
  if (
    !parsed ||
    typeof parsed.toolDescriptionsDigest !== 'string' ||
    typeof parsed.skillsDigest !== 'string' ||
    !Number.isInteger(parsed.toolCount) ||
    !Number.isInteger(parsed.skillCount)
  ) {
    fail(`surface pin ${surfacePath} lacks toolDescriptionsDigest, skillsDigest, toolCount or skillCount`)
  }
  surface = {
    toolDescriptionsDigest: parsed.toolDescriptionsDigest,
    skillsDigest: parsed.skillsDigest,
    toolCount: parsed.toolCount,
    skillCount: parsed.skillCount,
  }
}

const manifest = {
  schemaVersion: 1,
  product: 'mcp-aio',
  version: options.version,
  tag: options.tag,
  commit: options.commit,
  createdAt,
  algorithm: 'Ed25519',
  hashAlgorithm: 'SHA-256',
  keyId,
  treeDigest: sha256Hex(canonicalJson(files)),
  files,
  ...(surface ? { surface } : {}),
}
const manifestText = canonicalJson(manifest)
const signature = sign(null, Buffer.from(manifestText, 'utf8'), privateKey).toString('base64url')
if (!verify(null, Buffer.from(manifestText, 'utf8'), publicKey, Buffer.from(signature, 'base64url'))) {
  fail('generated signature does not verify with the matching public key')
}

await writeFile(join(releaseDir, MANIFEST_NAME), manifestText, 'utf8')
await writeFile(join(releaseDir, SIGNATURE_NAME), signature, 'utf8')
console.log(
  `release-manifest: signed ${files.length} files for ${options.version} (${options.tag}) key=${keyId} treeDigest=${manifest.treeDigest} signatureBytes=${Buffer.from(signature, 'base64url').length}`,
)
console.log(`release-manifest: wrote ${join(options.dir, MANIFEST_NAME)} and ${join(options.dir, SIGNATURE_NAME)}`)
