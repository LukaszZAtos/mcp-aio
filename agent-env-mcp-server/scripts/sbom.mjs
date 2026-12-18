/**
 * R228 / T12: deterministic CycloneDX 1.5 SBOM for the npm package.
 *
 * Reads package.json and package-lock.json, writes a CycloneDX JSON BOM with
 * the package as metadata.component and every installed lockfile package as a
 * library component (name, version, purl, integrity hash, dev scope). No new
 * dependency is required; the output is validated before it is written.
 *
 * Usage from agent-env-mcp-server/:
 *   node scripts/sbom.mjs --output release/sbom.cdx.json
 *   node scripts/sbom.mjs --validate release/sbom.cdx.json
 */
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const SBOM_SPEC_VERSION = '1.5'
const SCRIPT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex')
}

/** Convert an SRI integrity string (for example `sha512-...`) to a CycloneDX hash. */
export function parseIntegrity(integrity) {
  if (typeof integrity !== 'string') return null
  for (const part of integrity.trim().split(/\s+/)) {
    const match = /^(sha256|sha384|sha512|sha1)-([A-Za-z0-9+/=]+)$/.exec(part)
    if (!match) continue
    const alg = `SHA-${match[1].slice(3) === '1' ? '1' : match[1].slice(3)}`
    try {
      const content = Buffer.from(match[2], 'base64').toString('hex')
      if (content.length > 0) return { alg, content }
    } catch {
      // Ignore a malformed hash and try another integrity entry.
    }
  }
  return null
}

export function componentNameFromLockKey(key) {
  const marker = 'node_modules/'
  const index = key.lastIndexOf(marker)
  if (index < 0) return null
  const name = key.slice(index + marker.length)
  return name || null
}

export function npmPurl(name, version) {
  const encoded = name.startsWith('@') ? `%40${name.slice(1)}` : name
  return `pkg:npm/${encoded}@${encodeURIComponent(version).replaceAll('%2E', '.')}`
}

function serialNumberFor(value) {
  const hex = sha256Hex(value).slice(0, 32).split('')
  hex[12] = '4'
  const variant = (parseInt(hex[16], 16) & 0x3) | 0x8
  hex[16] = variant.toString(16)
  const text = hex.join('')
  return `urn:uuid:${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20, 32)}`
}

function isoTime(value) {
  const parsed = value ? new Date(value) : new Date()
  if (Number.isNaN(parsed.getTime())) throw new Error(`invalid timestamp: ${value}`)
  return parsed.toISOString()
}

/** Build a CycloneDX 1.5 BOM object from package.json and package-lock.json data. */
export function buildCycloneDx({ pkg, lock, timestamp }) {
  if (!pkg || typeof pkg !== 'object' || typeof pkg.name !== 'string' || typeof pkg.version !== 'string') {
    throw new Error('package.json must carry name and version')
  }
  const packages = lock && typeof lock === 'object' && lock.packages && typeof lock.packages === 'object'
    ? lock.packages
    : {}
  const rootRef = npmPurl(pkg.name, pkg.version)
  const byRef = new Map()
  for (const [key, meta] of Object.entries(packages)) {
    if (key === '' || !key.includes('node_modules/') || !meta || typeof meta !== 'object') continue
    if (typeof meta.link === 'boolean' && meta.link) continue
    const name = componentNameFromLockKey(key)
    const version = typeof meta.version === 'string' ? meta.version : null
    if (!name || !version) continue
    const ref = npmPurl(name, version)
    if (byRef.has(ref)) continue
    const hash = parseIntegrity(meta.integrity)
    const component = {
      type: 'library',
      'bom-ref': ref,
      name,
      version,
      purl: ref,
      scope: meta.dev === true ? 'optional' : 'required',
    }
    if (hash) component.hashes = [hash]
    if (typeof meta.resolved === 'string' && /^https:\/\/registry\.npmjs\.org\//.test(meta.resolved)) {
      component.externalReferences = [{ type: 'distribution', url: meta.resolved }]
    }
    byRef.set(ref, component)
  }
  const components = [...byRef.values()].sort((a, b) => {
    const byName = a.name.localeCompare(b.name)
    return byName !== 0 ? byName : a.version.localeCompare(b.version)
  })
  const directDependencies = Object.keys(pkg.dependencies ?? {})
    .map((name) => {
      const pkgMeta = packages[`node_modules/${name}`]
      return pkgMeta && typeof pkgMeta.version === 'string' ? npmPurl(name, pkgMeta.version) : null
    })
    .filter((ref) => ref && byRef.has(ref))
    .sort()
  const time = isoTime(timestamp)
  const digest = sha256Hex(`${pkg.name}@${pkg.version}\n${time}\n${components.map((c) => c['bom-ref']).join('\n')}`)
  return {
    bomFormat: 'CycloneDX',
    specVersion: SBOM_SPEC_VERSION,
    serialNumber: serialNumberFor(digest),
    version: 1,
    metadata: {
      timestamp: time,
      tools: [{ vendor: 'mcp-aio', name: 'sbom.mjs', version: '1.0.0' }],
      component: {
        type: 'application',
        'bom-ref': rootRef,
        name: pkg.name,
        version: pkg.version,
        description: typeof pkg.description === 'string' ? pkg.description : undefined,
        purl: rootRef,
        ...(typeof pkg.license === 'string' ? { licenses: [{ license: { id: pkg.license } }] } : {}),
      },
    },
    components,
    dependencies: [{ ref: rootRef, dependsOn: directDependencies }],
  }
}

/** Validate the CycloneDX fields the release gate relies on. */
export function validateCycloneDx(value) {
  const errors = []
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, errors: ['SBOM must be a JSON object'] }
  }
  if (value.bomFormat !== 'CycloneDX') errors.push('bomFormat must be CycloneDX')
  if (typeof value.specVersion !== 'string' || !/^1\.[456]$/.test(value.specVersion)) {
    errors.push('specVersion must be a CycloneDX 1.4-1.6 version')
  }
  if (!Number.isInteger(value.version) || value.version < 1) errors.push('version must be a positive integer')
  if (typeof value.serialNumber !== 'string' || !/^urn:uuid:[0-9a-f-]{36}$/.test(value.serialNumber)) {
    errors.push('serialNumber must be a URN UUID')
  }
  const component = value.metadata && typeof value.metadata === 'object' ? value.metadata.component : null
  if (!component || typeof component !== 'object') {
    errors.push('metadata.component is required')
  } else {
    if (typeof component.name !== 'string' || !component.name.trim()) errors.push('metadata.component.name is required')
    if (typeof component.version !== 'string' || !component.version.trim()) errors.push('metadata.component.version is required')
    if (typeof component['bom-ref'] !== 'string' || !component['bom-ref']) errors.push('metadata.component.bom-ref is required')
  }
  if (!Array.isArray(value.components) || value.components.length === 0) {
    errors.push('components must be a non-empty array')
  } else {
    const refs = new Set()
    value.components.forEach((item, index) => {
      if (!item || typeof item !== 'object') {
        errors.push(`components[${index}] must be an object`)
        return
      }
      if (item.type !== 'library') errors.push(`components[${index}].type must be library`)
      for (const field of ['name', 'version', 'bom-ref', 'purl']) {
        if (typeof item[field] !== 'string' || !item[field]) errors.push(`components[${index}].${field} is required`)
      }
      if (typeof item['bom-ref'] === 'string') {
        if (refs.has(item['bom-ref'])) errors.push(`duplicate bom-ref: ${item['bom-ref']}`)
        refs.add(item['bom-ref'])
      }
    })
  }
  return { ok: errors.length === 0, errors }
}

export async function readPackageInputs(root = SCRIPT_ROOT) {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  let lock = { lockfileVersion: 0, packages: {} }
  try {
    lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'))
  } catch {
    // The validator still requires components; a package without a lockfile fails clearly below.
  }
  return { pkg, lock }
}

function parseArgs(argv) {
  const options = { root: SCRIPT_ROOT, output: 'sbom.cdx.json', timestamp: process.env.SOURCE_DATE_EPOCH ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString() : undefined, validate: null }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--root') options.root = resolve(argv[++i] ?? '')
    else if (arg === '--output' || arg === '-o') options.output = resolve(argv[++i] ?? '')
    else if (arg === '--timestamp') options.timestamp = argv[++i]
    else if (arg === '--validate') options.validate = resolve(argv[++i] ?? '')
    else if (arg === '--help' || arg === '-h') options.help = true
    else throw new Error(`unknown argument: ${arg}`)
  }
  return options
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log('Usage: node scripts/sbom.mjs [--root <dir>] [--output <file>] [--timestamp <iso>] | --validate <file>')
    return
  }
  if (options.validate) {
    let parsed
    try {
      parsed = JSON.parse(await readFile(options.validate, 'utf8'))
    } catch (error) {
      console.error(`sbom: invalid JSON in ${options.validate}: ${error instanceof Error ? error.message : String(error)}`)
      process.exitCode = 1
      return
    }
    const result = validateCycloneDx(parsed)
    if (!result.ok) {
      for (const error of result.errors) console.error(`sbom: ${error}`)
      process.exitCode = 1
      return
    }
    console.log(`sbom: valid CycloneDX ${parsed.specVersion} with ${parsed.components.length} components (${parsed.metadata.component.name}@${parsed.metadata.component.version})`)
    return
  }
  const { pkg, lock } = await readPackageInputs(options.root)
  const sbom = buildCycloneDx({ pkg, lock, timestamp: options.timestamp })
  const result = validateCycloneDx(sbom)
  if (!result.ok) {
    for (const error of result.errors) console.error(`sbom: ${error}`)
    process.exitCode = 1
    return
  }
  const text = `${JSON.stringify(sbom, null, 2)}\n`
  await writeFile(options.output, text, 'utf8')
  console.log(
    `sbom: CycloneDX ${sbom.specVersion} name=${sbom.metadata.component.name} version=${sbom.metadata.component.version} ` +
      `components=${sbom.components.length} sha256=${sha256Hex(text)} output=${options.output}`,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`sbom: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
