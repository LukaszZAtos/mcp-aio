/**
 * R211 release manifest fixture suite (G7, part without decision D3).
 *
 * Proves the designed release-manifest.json format on a dummy directory:
 * generates an Ed25519 key pair in memory, signs the canonical manifest,
 * verifies the good manifest, and rejects a tampered file, a wrong version,
 * a missing file, a bad signature, an unknown key, an unlisted file and a
 * non-canonical manifest. Nothing in auto-update or upgrade is switched on;
 * this suite only runs the format against the canonical JSON helper.
 *
 * Run from console/:
 *   npx tsx tests/release-manifest.test.ts
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  verify as cryptoVerify,
  type KeyObject,
} from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { canonicalJson, sha256Hex } from '../agent-env-mcp-server/src/lib/canonical.js'

interface ReleaseFileEntry {
  path: string
  sha256: string
  size: number
}

interface ReleaseManifest {
  schemaVersion: 1
  product: 'mcp-aio'
  version: string
  tag: string
  commit: string
  createdAt: string
  algorithm: 'Ed25519'
  hashAlgorithm: 'SHA-256'
  keyId: string
  treeDigest: string
  files: ReleaseFileEntry[]
}

interface TrustedKey {
  keyId: string
  publicKey: KeyObject
}

type VerifyCode =
  | 'OK'
  | 'MANIFEST_PARSE'
  | 'MANIFEST_NOT_CANONICAL'
  | 'MANIFEST_SIGNATURE_INVALID'
  | 'MANIFEST_KEY_UNKNOWN'
  | 'MANIFEST_VERSION_MISMATCH'
  | 'MANIFEST_FILE_MISSING'
  | 'MANIFEST_FILE_SIZE_MISMATCH'
  | 'MANIFEST_FILE_DIGEST_MISMATCH'
  | 'MANIFEST_FILE_UNLISTED'
  | 'MANIFEST_TREE_DIGEST_MISMATCH'

function keyIdFor(publicKey: KeyObject): string {
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' })
  return `ed25519:${createHash('sha256').update(spkiDer).digest('hex').slice(0, 24)}`
}

function manifestBytes(manifest: ReleaseManifest): string {
  return canonicalJson(manifest)
}

function signManifest(manifest: ReleaseManifest, privateKey: KeyObject): string {
  return cryptoSign(null, Buffer.from(manifestBytes(manifest), 'utf8'), privateKey).toString('base64url')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function safeRelativePath(path: string): boolean {
  if (!path || path.startsWith('/') || path.includes('\\')) return false
  return !path.split('/').slice(0, -1).some((part) => part === '..' || part === '.' || part === '')
}

function parseManifest(parsed: unknown): ReleaseManifest | null {
  if (!isRecord(parsed)) return null
  if (
    parsed.schemaVersion !== 1 ||
    parsed.product !== 'mcp-aio' ||
    typeof parsed.version !== 'string' ||
    typeof parsed.tag !== 'string' ||
    typeof parsed.commit !== 'string' ||
    typeof parsed.createdAt !== 'string' ||
    parsed.algorithm !== 'Ed25519' ||
    parsed.hashAlgorithm !== 'SHA-256' ||
    typeof parsed.keyId !== 'string' ||
    typeof parsed.treeDigest !== 'string' ||
    !Array.isArray(parsed.files) ||
    parsed.files.length === 0
  ) {
    return null
  }
  const files: ReleaseFileEntry[] = []
  for (const entry of parsed.files) {
    if (
      !isRecord(entry) ||
      typeof entry.path !== 'string' ||
      !safeRelativePath(entry.path) ||
      typeof entry.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(entry.sha256) ||
      typeof entry.size !== 'number' ||
      !Number.isInteger(entry.size) ||
      entry.size < 0
    ) {
      return null
    }
    files.push({ path: entry.path, sha256: entry.sha256, size: entry.size })
  }
  return { ...(parsed as unknown as ReleaseManifest), files }
}

async function listDir(root: string, dir = ''): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...(await listDir(root, rel)))
    else out.push(rel)
  }
  return out
}

async function verifyRelease(
  root: string,
  expectedVersion: string,
  trustedKeys: TrustedKey[],
): Promise<{ code: VerifyCode; reason: string }> {
  let raw: string
  let signature: string
  try {
    raw = await readFile(join(root, 'release-manifest.json'), 'utf8')
    signature = (await readFile(join(root, 'release-manifest.json.sig'), 'utf8')).trim()
  } catch {
    return { code: 'MANIFEST_PARSE', reason: 'manifest or signature file is missing or unreadable' }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { code: 'MANIFEST_PARSE', reason: 'manifest is not valid JSON' }
  }
  const manifest = parseManifest(parsed)
  if (!manifest) return { code: 'MANIFEST_PARSE', reason: 'manifest shape is invalid' }
  if (!raw.startsWith('{') || canonicalJson(parsed) !== raw) {
    return { code: 'MANIFEST_NOT_CANONICAL', reason: 'manifest bytes are not the canonical JSON text' }
  }
  if (sha256Hex(canonicalJson(manifest.files)) !== manifest.treeDigest) {
    return { code: 'MANIFEST_TREE_DIGEST_MISMATCH', reason: 'treeDigest does not match the file list' }
  }
  const key = trustedKeys.find((candidate) => candidate.keyId === manifest.keyId)
  if (!key || key.keyId !== keyIdFor(key.publicKey)) {
    return { code: 'MANIFEST_KEY_UNKNOWN', reason: `keyId ${manifest.keyId} is not trusted` }
  }
  let signatureValid = false
  try {
    signatureValid = cryptoVerify(
      null,
      Buffer.from(raw, 'utf8'),
      key.publicKey,
      Buffer.from(signature, 'base64url'),
    )
  } catch {
    signatureValid = false
  }
  if (!signatureValid) {
    return { code: 'MANIFEST_SIGNATURE_INVALID', reason: 'the Ed25519 signature does not verify' }
  }
  if (manifest.version !== expectedVersion || manifest.tag !== `v${manifest.version}`) {
    return {
      code: 'MANIFEST_VERSION_MISMATCH',
      reason: `manifest version ${manifest.version} does not match expected ${expectedVersion}`,
    }
  }
  const listed = new Set(manifest.files.map((file) => file.path))
  for (const file of manifest.files) {
    let bytes: Buffer
    try {
      bytes = await readFile(join(root, file.path))
    } catch {
      return { code: 'MANIFEST_FILE_MISSING', reason: `${file.path} is missing from the release tree` }
    }
    if (bytes.length !== file.size) {
      return {
        code: 'MANIFEST_FILE_SIZE_MISMATCH',
        reason: `${file.path} is ${bytes.length} bytes, manifest says ${file.size}`,
      }
    }
    if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
      return { code: 'MANIFEST_FILE_DIGEST_MISMATCH', reason: `${file.path} SHA-256 differs from the manifest` }
    }
  }
  for (const path of await listDir(root)) {
    if (path === 'release-manifest.json' || path === 'release-manifest.json.sig') continue
    if (!listed.has(path)) {
      return { code: 'MANIFEST_FILE_UNLISTED', reason: `${path} is not listed in the manifest` }
    }
  }
  return { code: 'OK', reason: 'signature, version and every file digest match the manifest' }
}

async function buildFixture(): Promise<{
  root: string
  manifest: ReleaseManifest
  privateKey: KeyObject
  trusted: TrustedKey[]
}> {
  const root = await mkdtemp(join(tmpdir(), 'mcp-release-manifest-'))
  const contents: Record<string, string> = {
    'package.json': '{"name":"mcp-aio","version":"0.1.72"}\n',
    'console/package.json': '{"name":"mcp-aio-console","version":"0.1.72"}\n',
  }
  const files: ReleaseFileEntry[] = []
  for (const path of Object.keys(contents).sort()) {
    const full = join(root, path)
    await mkdir(dirname(full), { recursive: true })
    const bytes = Buffer.from(contents[path], 'utf8')
    await writeFile(full, bytes)
    files.push({ path, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length })
  }
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const keyId = keyIdFor(createPublicKey(publicPem))
  const manifest: ReleaseManifest = {
    schemaVersion: 1,
    product: 'mcp-aio',
    version: '0.1.72',
    tag: 'v0.1.72',
    commit: '0123456789abcdef0123456789abcdef01234567',
    createdAt: '2026-12-18T12:00:00Z',
    algorithm: 'Ed25519',
    hashAlgorithm: 'SHA-256',
    keyId,
    treeDigest: sha256Hex(canonicalJson(files)),
    files,
  }
  await writeManifest(root, manifest, signManifest(manifest, privateKey))
  return {
    root,
    manifest,
    privateKey,
    trusted: [{ keyId, publicKey }],
  }
}

async function writeManifest(root: string, manifest: ReleaseManifest, signature: string): Promise<void> {
  await writeFile(join(root, 'release-manifest.json'), manifestBytes(manifest), 'utf8')
  await writeFile(join(root, 'release-manifest.json.sig'), signature, 'utf8')
}

async function main(): Promise<void> {
  const dirs: string[] = []
  try {
    // 1. Good manifest verifies, and the signature verifies over canonical bytes.
    const good = await buildFixture()
    dirs.push(good.root)
    const ok = await verifyRelease(good.root, '0.1.72', good.trusted)
    assert.equal(ok.code, 'OK', `good manifest must verify: ${ok.reason}`)
    const raw = await readFile(join(good.root, 'release-manifest.json'), 'utf8')
    assert.equal(raw, canonicalJson(JSON.parse(raw)), 'manifest must be stored as canonical JSON')
    assert.equal(
      canonicalJson(JSON.parse(raw)),
      canonicalJson(good.manifest),
      'canonical round trip must preserve the manifest',
    )

    // 2. Tampered file (SHA-256) is rejected.
    const tampered = await buildFixture()
    dirs.push(tampered.root)
    // Same byte length as the signed file, different content: SHA-256 must catch it.
    await writeFile(join(tampered.root, 'package.json'), '{"name":"mcp-ai0","version":"0.1.72"}\n')
    const tamperedResult = await verifyRelease(tampered.root, '0.1.72', tampered.trusted)
    assert.equal(tamperedResult.code, 'MANIFEST_FILE_DIGEST_MISMATCH')

    // 3. Wrong version is rejected.
    const wrongVersion = await verifyRelease(good.root, '0.1.73', good.trusted)
    assert.equal(wrongVersion.code, 'MANIFEST_VERSION_MISMATCH')

    // 4. Missing file is rejected.
    const missing = await buildFixture()
    dirs.push(missing.root)
    await rm(join(missing.root, 'console/package.json'))
    const missingResult = await verifyRelease(missing.root, '0.1.72', missing.trusted)
    assert.equal(missingResult.code, 'MANIFEST_FILE_MISSING')

    // 5. Bad signature is rejected (signed by another Ed25519 key).
    const badSig = await buildFixture()
    dirs.push(badSig.root)
    const other = generateKeyPairSync('ed25519')
    await writeFile(join(badSig.root, 'release-manifest.json.sig'), signManifest(badSig.manifest, other.privateKey))
    const badSigResult = await verifyRelease(badSig.root, '0.1.72', badSig.trusted)
    assert.equal(badSigResult.code, 'MANIFEST_SIGNATURE_INVALID')

    // 6. Unknown key is rejected (manifest keyId not in the trusted registry).
    const otherPub = other.publicKey
    const unknownKeyResult = await verifyRelease(badSig.root, '0.1.72', [
      { keyId: keyIdFor(otherPub), publicKey: otherPub },
    ])
    // Signature is valid for the other key, so the unknown keyId must be rejected first.
    assert.equal(unknownKeyResult.code, 'MANIFEST_KEY_UNKNOWN')

    // 7. Unlisted file is rejected.
    const unlisted = await buildFixture()
    dirs.push(unlisted.root)
    await writeFile(join(unlisted.root, 'console/extra.ts'), 'process.exit(0)\n')
    const unlistedResult = await verifyRelease(unlisted.root, '0.1.72', unlisted.trusted)
    assert.equal(unlistedResult.code, 'MANIFEST_FILE_UNLISTED')

    // 8. Non-canonical manifest bytes are rejected even with a valid signature.
    const pretty = await buildFixture()
    dirs.push(pretty.root)
    const prettyText = `${JSON.stringify(pretty.manifest, null, 2)}\n`
    await writeFile(join(pretty.root, 'release-manifest.json'), prettyText)
    await writeFile(
      join(pretty.root, 'release-manifest.json.sig'),
      cryptoSign(null, Buffer.from(prettyText, 'utf8'), pretty.privateKey).toString('base64url'),
    )
    const prettyResult = await verifyRelease(pretty.root, '0.1.72', pretty.trusted)
    assert.equal(prettyResult.code, 'MANIFEST_NOT_CANONICAL')

    // 9. Size mismatch is reported before the digest check.
    const size = await buildFixture()
    dirs.push(size.root)
    await writeFile(join(size.root, 'package.json'), '{"name":"mcp-aio","version":"0.1.720"}\n')
    const sizeResult = await verifyRelease(size.root, '0.1.72', size.trusted)
    assert.equal(sizeResult.code, 'MANIFEST_FILE_SIZE_MISMATCH')

    // The fixture paths are relative, safe and sorted in the manifest.
    assert.deepEqual(
      good.manifest.files.map((file) => file.path),
      [...good.manifest.files.map((file) => file.path)].sort(),
    )
    for (const file of good.manifest.files) assert.equal(safeRelativePath(file.path), true)

    // 10. R228/T12: CycloneDX SBOM generation, validation and artifact presence.
    const consoleDir = join(dirname(fileURLToPath(import.meta.url)), '..')
    const agentDir = join(consoleDir, '..', 'agent-env-mcp-server')
    const sbomDir = await mkdtemp(join(tmpdir(), 'mcp-aio-sbom-'))
    dirs.push(sbomDir)
    const sbomPath = join(sbomDir, 'sbom.cdx.json')
    const gen = spawnSync(
      process.execPath,
      [
        join(agentDir, 'scripts', 'sbom.mjs'),
        '--root',
        agentDir,
        '--output',
        sbomPath,
        '--timestamp',
        '2026-12-18T00:00:00Z',
      ],
      { encoding: 'utf8' },
    )
    assert.equal(gen.status, 0, `SBOM generator failed: ${gen.stderr}`)
    const sbom = JSON.parse(await readFile(sbomPath, 'utf8')) as Record<string, any>
    assert.equal(sbom.bomFormat, 'CycloneDX')
    assert.match(String(sbom.specVersion), /^1\.[456]$/)
    assert.equal(sbom.version, 1)
    assert.match(String(sbom.serialNumber), /^urn:uuid:[0-9a-f-]{36}$/)
    const sbomPkg = JSON.parse(await readFile(join(agentDir, 'package.json'), 'utf8')) as { name: string; version: string }
    assert.equal(sbom.metadata.component.name, sbomPkg.name)
    assert.equal(sbom.metadata.component.version, sbomPkg.version)
    assert.ok(Array.isArray(sbom.components) && sbom.components.length > 0, 'SBOM must list components')
    const refs = new Set<string>()
    for (const component of sbom.components) {
      assert.equal(component.type, 'library')
      assert.ok(component.name && component.version && component.purl)
      assert.ok(!refs.has(component['bom-ref']), 'component bom-ref must be unique')
      refs.add(component['bom-ref'])
    }
    const valid = spawnSync(process.execPath, [join(agentDir, 'scripts', 'sbom.mjs'), '--validate', sbomPath], {
      encoding: 'utf8',
    })
    assert.equal(valid.status, 0, `SBOM validator failed: ${valid.stderr}`)
    assert.match(valid.stdout, /valid CycloneDX/)
    const badSbomPath = join(sbomDir, 'bad.cdx.json')
    await writeFile(badSbomPath, '{"bomFormat":"CycloneDX","specVersion":"1.5","components":[]}\n')
    const invalid = spawnSync(process.execPath, [join(agentDir, 'scripts', 'sbom.mjs'), '--validate', badSbomPath], {
      encoding: 'utf8',
    })
    assert.notEqual(invalid.status, 0, 'validator must reject a malformed SBOM')

    // Release manifest + signature presence check: present passes, either missing fails.
    const artifactDir = join(sbomDir, 'release')
    await mkdir(artifactDir)
    await writeFile(join(artifactDir, 'release-manifest.json'), '{}')
    await writeFile(join(artifactDir, 'release-manifest.json.sig'), 'sig')
    const presenceScript = join(agentDir, 'scripts', 'require-release-artifacts.mjs')
    const presenceOk = spawnSync(process.execPath, [presenceScript, artifactDir], { encoding: 'utf8' })
    assert.equal(presenceOk.status, 0, `artifact presence check failed: ${presenceOk.stderr}`)
    await rm(join(artifactDir, 'release-manifest.json.sig'))
    const noSig = spawnSync(process.execPath, [presenceScript, artifactDir], { encoding: 'utf8' })
    assert.notEqual(noSig.status, 0, 'missing signature must fail the presence check')
    assert.match(noSig.stderr, /release-manifest\.json\.sig is missing/)
    await writeFile(join(artifactDir, 'release-manifest.json.sig'), 'sig')
    await rm(join(artifactDir, 'release-manifest.json'))
    const noManifest = spawnSync(process.execPath, [presenceScript, artifactDir], { encoding: 'utf8' })
    assert.notEqual(noManifest.status, 0, 'missing manifest must fail the presence check')
    assert.match(noManifest.stderr, /release-manifest\.json is missing/)

    // R240: the release manifest generator builds and signs artifacts from real files.
    const generatedDir = join(sbomDir, 'release-generated')
    await mkdir(join(generatedDir, 'nested'), { recursive: true })
    await writeFile(join(generatedDir, 'agent-env-mcp-server-0.2.0.tgz'), 'tarball bytes\n')
    await writeFile(join(generatedDir, 'nested', 'notes.txt'), 'nested bytes\n')
    const surfacePath = join(sbomDir, 'surface-pin.json')
    await writeFile(
      surfacePath,
      JSON.stringify({
        schemaVersion: 1,
        algorithm: 'sha256',
        toolDescriptionsDigest: 'a'.repeat(64),
        skillsDigest: 'b'.repeat(64),
        toolCount: 382,
        skillCount: 6,
      }),
    )
    const manifestKeys = generateKeyPairSync('ed25519')
    const manifestPrivatePem = manifestKeys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    const manifestScript = join(agentDir, 'scripts', 'release-manifest.mjs')
    const manifestGen = spawnSync(
      process.execPath,
      [
        manifestScript,
        '--dir',
        generatedDir,
        '--version',
        '0.2.0',
        '--tag',
        'v0.2.0',
        '--commit',
        '0123456789abcdef0123456789abcdef01234567',
        '--created-at',
        '2026-12-19T00:00:00Z',
        '--surface',
        surfacePath,
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, RELEASE_SIGNING_KEY_PEM: manifestPrivatePem },
      },
    )
    assert.equal(manifestGen.status, 0, `manifest generator failed: ${manifestGen.stderr}`)
    assert.match(manifestGen.stdout, /release-manifest: signed 2 files for 0\.2\.0 \(v0\.2\.0\)/)
    assert.ok(!manifestGen.stdout.includes('BEGIN PRIVATE KEY'), 'generator must never print the key')
    const generatedRaw = await readFile(join(generatedDir, 'release-manifest.json'), 'utf8')
    assert.equal(generatedRaw, canonicalJson(JSON.parse(generatedRaw)), 'generated manifest must be canonical')
    const generatedManifest = JSON.parse(generatedRaw) as ReleaseManifest & { surface?: Record<string, any> }
    assert.equal(generatedManifest.version, '0.2.0')
    assert.equal(generatedManifest.tag, 'v0.2.0')
    assert.equal(generatedManifest.createdAt, '2026-12-19T00:00:00Z')
    assert.deepEqual(generatedManifest.files.map((file) => file.path), [
      'agent-env-mcp-server-0.2.0.tgz',
      'nested/notes.txt',
    ])
    assert.equal(generatedManifest.surface?.toolCount, 382)
    assert.equal(generatedManifest.surface?.toolDescriptionsDigest, 'a'.repeat(64))
    assert.equal(
      generatedManifest.keyId,
      keyIdFor(manifestKeys.publicKey),
      'manifest keyId must match the private key public half',
    )
    const generatedSig = await readFile(join(generatedDir, 'release-manifest.json.sig'), 'utf8')
    assert.match(generatedSig, /^[A-Za-z0-9_-]{86}$/, 'signature must be 64 base64url bytes with no newline')
    const generatedResult = await verifyRelease(generatedDir, '0.2.0', [
      { keyId: keyIdFor(manifestKeys.publicKey), publicKey: manifestKeys.publicKey },
    ])
    assert.equal(generatedResult.code, 'OK', `generated manifest must verify: ${generatedResult.reason}`)
    // Missing key fails with an actionable message and writes no manifest.
    const noKeyDir = join(sbomDir, 'release-nokey')
    await mkdir(noKeyDir)
    await writeFile(join(noKeyDir, 'agent-env-mcp-server-0.2.0.tgz'), 'tarball bytes\n')
    const envWithoutKey = { ...process.env }
    delete envWithoutKey.RELEASE_SIGNING_KEY_PEM
    const noKey = spawnSync(
      process.execPath,
      [manifestScript, '--dir', noKeyDir, '--version', '0.2.0', '--tag', 'v0.2.0', '--commit', '0123456789abcdef0123456789abcdef01234567'],
      { encoding: 'utf8', env: envWithoutKey },
    )
    assert.notEqual(noKey.status, 0, 'missing signing key must fail')
    assert.match(noKey.stderr, /RELEASE_SIGNING_KEY_PEM/)
    assert.match(noKey.stderr, /No manifest was written/)
    const noKeyManifestWritten = await readFile(join(noKeyDir, 'release-manifest.json'), 'utf8').then(
      () => true,
      () => false,
    )
    assert.equal(noKeyManifestWritten, false, 'missing key must not leave a manifest behind')

    // R240: publish:registry --dry-run prints commands even before mcp-publisher is installed.
    const registryDryRun = spawnSync(
      process.execPath,
      [join(agentDir, 'scripts', 'publish-registry.mjs'), '--dry-run'],
      {
        cwd: agentDir,
        encoding: 'utf8',
        env: { ...process.env, MCP_PUBLISHER: 'mcp-publisher-r240-missing' },
      },
    )
    assert.equal(registryDryRun.status, 0, `publish:registry --dry-run failed: ${registryDryRun.stderr}`)
    assert.match(registryDryRun.stdout, /mcp-publisher-r240-missing is not installed on PATH/)
    assert.match(registryDryRun.stdout, /validate: mcp-publisher-r240-missing validate /)
    assert.match(registryDryRun.stdout, /publish:  mcp-publisher-r240-missing publish --skip-existing --retry-timeout=4m /)
    assert.match(registryDryRun.stdout, /dry run: no network call, no login, no publish/)

    // Workflows carry SBOM generation, manifest signing, SBOM attestation and the presence check.
    const releaseYml = await readFile(join(consoleDir, '..', '.github', 'workflows', 'release.yml'), 'utf8')
    const distributionYml = await readFile(
      join(consoleDir, '..', '.github', 'workflows', 'distribution.yml'),
      'utf8',
    )
    for (const marker of [
      'node scripts/sbom.mjs --output release/sbom.cdx.json',
      'node scripts/sbom.mjs --validate release/sbom.cdx.json',
      'scripts/release-manifest.mjs',
      'RELEASE_SIGNING_KEY_PEM: ${{ secrets.RELEASE_SIGNING_KEY_PEM }}',
      'actions/attest-sbom@v2',
      'require-release-artifacts.mjs release',
    ]) {
      assert.ok(releaseYml.includes(marker), `release.yml must include ${marker}`)
    }
    assert.ok(
      releaseYml.indexOf('scripts/release-manifest.mjs') < releaseYml.indexOf('require-release-artifacts.mjs release'),
      'release.yml must create and sign the manifest before the presence check',
    )
    for (const marker of [
      'node scripts/sbom.mjs --output sbom.cdx.json',
      'node scripts/sbom.mjs --validate sbom.cdx.json',
      'actions/attest-sbom@v2',
    ]) {
      assert.ok(distributionYml.includes(marker), `distribution.yml must include ${marker}`)
    }

    // R248 regression: clean-install-smoke compares sorted tool names with a sorted expected list.
    const cleanInstallSource = await readFile(join(agentDir, 'scripts', 'clean-install-smoke.mjs'), 'utf8')
    const gatewayMatch = /gatewayTools:\s*\[([^\]]*)\]/.exec(cleanInstallSource)
    assert.ok(gatewayMatch, 'clean-install-smoke declares gatewayTools')
    const gatewayNames = [...gatewayMatch![1]!.matchAll(/'([^']+)'/g)].map((match) => match[1]!)
    assert.deepEqual(gatewayNames, [...gatewayNames].sort(), 'expected gateway tool names must be sorted')
    assert.deepEqual([...gatewayNames].sort(), [
      'code_mode_exec',
      'submit_feedback',
      'tool_describe',
      'tool_dispatch',
      'tool_search',
    ])

    console.log('PASS R211 release manifest fixture')
    console.log('PASS R228 T12 CycloneDX SBOM, validation and release artifact presence check')
    console.log('PASS R240 release manifest generation, registry dry-run and workflow order')

    // R342: registry ledger hash chain, append/verify/report.
    const ledgerRoot = await mkdtemp(join(tmpdir(), 'mcp-aio-registry-ledger-'))
    dirs.push(ledgerRoot)
    const tsxCli = join(consoleDir, 'node_modules', 'tsx', 'dist', 'cli.mjs')
    const ledgerScript = join(consoleDir, 'scripts', 'registry-ledger.mts')
    const ledgerCli = (...args: string[]) =>
      spawnSync(process.execPath, [tsxCli, ledgerScript, ...args], { cwd: consoleDir, encoding: 'utf8' })
    const writeInput = async (name: string, value: unknown) => {
      const file = join(ledgerRoot, name)
      await writeFile(file, `${JSON.stringify(value)}\n`, 'utf8')
      return file
    }
    const evidenceHash = createHash('sha256').update('synthetic R342 evidence\n').digest('hex')
    const entry = (overrides: Record<string, unknown> = {}) => ({
      ts: '2026-12-19T12:00:00.000Z',
      kind: 'probe',
      server: 'io.github.LukaszZAtos/agent-env',
      version: '0.2.0',
      state: 'unverified',
      evidenceHash,
      ...overrides,
    })
    const inputs = [
      await writeInput('input-1.json', entry()),
      await writeInput(
        'input-2.json',
        entry({
          kind: 'verify',
          state: 'verified',
          evidenceHash: createHash('sha256').update('synthetic R342 verify evidence\n').digest('hex'),
        }),
      ),
      await writeInput(
        'input-3.json',
        entry({ kind: 'publish', state: 'verified', server: 'io.github.example/other', version: '1.0.0' }),
      ),
    ]
    const greenLedger = join(ledgerRoot, 'green.jsonl')
    for (const input of inputs) {
      const result = ledgerCli('append', '--input', input, '--ledger', greenLedger)
      assert.equal(result.status, 0, `R342 append failed: ${result.stderr || result.stdout}`)
    }
    const greenText = await readFile(greenLedger, 'utf8')
    assert.equal(greenText.includes('synthetic R342 evidence'), false, 'ledger must store the evidence hash, not evidence content')
    const lines = greenText
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, any>)
    assert.equal(lines.length, 3)
    assert.equal(lines[0]!.prevHash, null, 'first entry prevHash is null')
    for (const line of lines) {
      assert.match(String(line.hash), /^[0-9a-f]{64}$/, 'entry hash is SHA-256 hex')
      assert.deepEqual(Object.keys(line), ['ts', 'kind', 'server', 'version', 'state', 'evidenceHash', 'prevHash', 'hash'])
    }
    assert.equal(lines[0]!.evidenceHash, evidenceHash, 'evidenceHash names the external evidence')
    for (let i = 1; i < lines.length; i++) {
      assert.equal(lines[i]!.prevHash, lines[i - 1]!.hash, 'prevHash chains to the previous entry hash')
    }
    const greenVerify = ledgerCli('verify', '--ledger', greenLedger)
    assert.equal(greenVerify.status, 0, `R342 verify green failed: ${greenVerify.stderr || greenVerify.stdout}`)
    const report = ledgerCli('report', '--ledger', greenLedger)
    assert.equal(report.status, 0, `R342 report failed: ${report.stderr || report.stdout}`)
    const reportJson = JSON.parse(report.stdout) as {
      entries: number
      verified: number
      unverified: number
      byKind: Record<string, number>
      servers: Record<string, { entries: number; last: Record<string, any> }>
      headHash: string
    }
    assert.equal(reportJson.entries, 3)
    assert.equal(reportJson.verified, 2)
    assert.equal(reportJson.unverified, 1)
    assert.deepEqual(reportJson.byKind, { probe: 1, verify: 1, publish: 1 })
    assert.equal(reportJson.servers['io.github.LukaszZAtos/agent-env']!.entries, 2)
    assert.equal(reportJson.servers['io.github.LukaszZAtos/agent-env']!.last.hash, lines[1]!.hash)
    assert.equal(reportJson.servers['io.github.example/other']!.entries, 1)
    assert.equal(reportJson.servers['io.github.example/other']!.last.hash, lines[2]!.hash)
    assert.equal(reportJson.headHash, lines[2]!.hash)
    console.log('PASS R342 registry ledger: append then verify green (report 3 entries, 2 verified, 1 unverified)')

    // Strict input allowlist: raw evidence, tokens and emails cannot enter the ledger.
    const badInput = await writeInput('input-bad.json', {
      ...entry({ ts: '2026-12-19T12:05:00.000Z' }),
      evidence: 'raw evidence',
      token: 'secret-token-value',
      email: 'person@example.com',
    })
    const badAppend = ledgerCli('append', '--input', badInput, '--ledger', greenLedger)
    assert.notEqual(badAppend.status, 0, 'unknown fields must be rejected')
    assert.equal(await readFile(greenLedger, 'utf8'), greenText, 'rejected input must not change the ledger')
    assert.equal(
      `${badAppend.stdout}${badAppend.stderr}`.includes('secret-token-value') ||
        `${badAppend.stdout}${badAppend.stderr}`.includes('person@example.com'),
      false,
      'error output must not echo rejected secret values',
    )
    console.log('PASS R342 registry ledger: evidenceHash-only entry and strict allowlist reject content and secrets')

    // (b) Editing one entry changes its content hash and breaks verify.
    const editedLedger = join(ledgerRoot, 'edited.jsonl')
    const editedLines = lines.map((line) => ({ ...line }))
    editedLines[1]!.state = 'unverified'
    await writeFile(editedLedger, `${editedLines.map((line) => JSON.stringify(line)).join('\n')}\n`, 'utf8')
    const editedVerify = ledgerCli('verify', '--ledger', editedLedger)
    assert.equal(editedVerify.status, 1, `edited ledger must make verify exit 1: ${editedVerify.stdout}`)
    assert.match(`${editedVerify.stdout}${editedVerify.stderr}`, /hash/i, 'verify names the hash failure')
    console.log('PASS R342 registry ledger: editing one entry breaks the chain (verify exit 1)')

    // (c) Deleting a middle entry leaves the next prevHash pointing at a missing hash.
    const deletedLedger = join(ledgerRoot, 'deleted.jsonl')
    await writeFile(
      deletedLedger,
      `${[lines[0], lines[2]].map((line) => JSON.stringify(line)).join('\n')}\n`,
      'utf8',
    )
    const deletedVerify = ledgerCli('verify', '--ledger', deletedLedger)
    assert.equal(deletedVerify.status, 1, `deleted middle entry must make verify exit 1: ${deletedVerify.stdout}`)
    assert.match(`${deletedVerify.stdout}${deletedVerify.stderr}`, /prevHash|chain/i, 'verify names the chain failure')
    console.log('PASS R342 registry ledger: deleting a middle entry breaks the chain (verify exit 1)')

    // (d) Two identical runs produce identical bytes and the same hashes.
    const identicalA = join(ledgerRoot, 'identical-a.jsonl')
    const identicalB = join(ledgerRoot, 'identical-b.jsonl')
    for (const target of [identicalA, identicalB]) {
      for (const input of inputs) {
        const result = ledgerCli('append', '--input', input, '--ledger', target)
        assert.equal(result.status, 0, `R342 identical append failed: ${result.stderr || result.stdout}`)
      }
    }
    const [identicalAText, identicalBText] = await Promise.all([
      readFile(identicalA, 'utf8'),
      readFile(identicalB, 'utf8'),
    ])
    assert.equal(identicalAText, identicalBText, 'two identical runs must write identical ledgers')
    assert.equal(identicalAText, greenText, 'same inputs and timestamps must give the same hashes')
    console.log('PASS R342 registry ledger: two identical runs give the same hash')
  } finally {
    for (const dir of dirs) await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

main().catch((error) => {
  console.error(`FAIL R211 release manifest fixture: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
