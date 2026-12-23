import { createHash, timingSafeEqual } from 'node:crypto'

import type { SkillRecord } from '../store/skills.js'
import { scanSecretText } from './secret-scan.js'
import { buildCanonicalVersionKey, parseSkillFrontmatterMeta } from './unified-catalog.js'

export const OFFLINE_BUNDLE_SCHEMA_VERSION = 1
export const OFFLINE_BUNDLE_MAX_FILES = 20
export const OFFLINE_BUNDLE_MAX_TOTAL_BYTES = 512 * 1024
export const OFFLINE_BUNDLE_MAX_INSTRUCTIONS_BYTES = 200 * 1024

const SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,119}$/i
const SHA256_RE = /^[a-f0-9]{64}$/i

export interface OfflineSkillBundle {
  schemaVersion: 1
  exportedAt: string
  slug: string
  name: string
  description: string
  versionId: string
  author: string | null
  source: string | null
  canonicalVersionKey: string
  license: string
  requiredTools: string[]
  instructions: string
  files: Record<string, string>
  filesSha256: Record<string, string>
  instructionsSha256: string
  bundleSha256: string
}

export interface OfflineBundleVerification {
  ok: boolean
  errors: string[]
  warnings: string[]
  secretFindingsCount: number
  computedBundleSha256: string | null
  bundle: OfflineSkillBundle | null
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (!SHA256_RE.test(a) || !SHA256_RE.test(b)) return false
  const bufA = Buffer.from(a.toLowerCase(), 'utf8')
  const bufB = Buffer.from(b.toLowerCase(), 'utf8')
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
}

function isSafeRelativeBundlePath(rawPath: string): boolean {
  if (!rawPath || rawPath.length > 260) return false
  if (rawPath.includes('\0') || rawPath.includes('\\')) return false
  if (rawPath.startsWith('/')) return false
  const parts = rawPath.split('/')
  if (parts.some((p) => !p || p === '.' || p === '..')) return false
  return true
}

function computeBundleDigest(payload: {
  schemaVersion: 1
  slug: string
  name: string
  description: string
  versionId: string
  author: string | null
  source: string | null
  canonicalVersionKey: string
  instructions: string
  files: Record<string, string>
}): string {
  const sortedFiles: Record<string, string> = {}
  for (const key of Object.keys(payload.files).sort()) {
    sortedFiles[key] = payload.files[key]!
  }
  const canonical = JSON.stringify({
    schemaVersion: payload.schemaVersion,
    slug: payload.slug,
    name: payload.name,
    description: payload.description,
    versionId: payload.versionId,
    author: payload.author,
    source: payload.source,
    canonicalVersionKey: payload.canonicalVersionKey,
    instructions: payload.instructions,
    files: sortedFiles,
  })
  return sha256Hex(canonical)
}

export async function buildOfflineSkillBundle(
  skill: SkillRecord,
  readSupportFile?: (relPath: string) => Promise<string | null>,
): Promise<OfflineSkillBundle> {
  const files: Record<string, string> = {}
  const filesSha256: Record<string, string> = {}
  let totalBytes = Buffer.byteLength(skill.instructions, 'utf8')

  if (readSupportFile && Array.isArray(skill.files)) {
    const candidates = [...skill.files]
      .filter((rel) => rel && rel !== 'SKILL.md' && isSafeRelativeBundlePath(rel))
      .sort()
      .slice(0, OFFLINE_BUNDLE_MAX_FILES)
    for (const rel of candidates) {
      const content = await readSupportFile(rel).catch(() => null)
      if (typeof content !== 'string') continue
      const bytes = Buffer.byteLength(content, 'utf8')
      if (totalBytes + bytes > OFFLINE_BUNDLE_MAX_TOTAL_BYTES) break
      totalBytes += bytes
      files[rel] = content
      filesSha256[rel] = sha256Hex(content)
    }
  }

  const fm = parseSkillFrontmatterMeta(skill.instructions)
  const license = fm.license ?? 'unknown'
  const versionId = skill.latestVersion ?? 'v1'
  const canonicalVersionKey = buildCanonicalVersionKey({
    provider: 'hub',
    repository: skill.source ?? 'hub',
    path: skill.slug,
    revision: versionId,
  })
  const instructionsSha256 = sha256Hex(skill.instructions)
  const bundleSha256 = computeBundleDigest({
    schemaVersion: OFFLINE_BUNDLE_SCHEMA_VERSION,
    slug: skill.slug,
    name: skill.name,
    description: skill.description,
    versionId,
    author: skill.author ?? null,
    source: skill.source ?? null,
    canonicalVersionKey,
    instructions: skill.instructions,
    files,
  })

  return {
    schemaVersion: OFFLINE_BUNDLE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    slug: skill.slug,
    name: skill.name,
    description: skill.description,
    versionId,
    author: skill.author ?? null,
    source: skill.source ?? null,
    canonicalVersionKey,
    license,
    requiredTools: fm.requiredTools,
    instructions: skill.instructions,
    files,
    filesSha256,
    instructionsSha256,
    bundleSha256,
  }
}

export function verifyOfflineSkillBundle(raw: unknown): OfflineBundleVerification {
  const errors: string[] = []
  const warnings: string[] = []
  let secretFindingsCount = 0

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      errors: ['Bundle must be a JSON object.'],
      warnings,
      secretFindingsCount: 0,
      computedBundleSha256: null,
      bundle: null,
    }
  }

  const obj = raw as Record<string, unknown>
  if (obj.schemaVersion !== OFFLINE_BUNDLE_SCHEMA_VERSION) {
    errors.push(`Unsupported schemaVersion: expected ${OFFLINE_BUNDLE_SCHEMA_VERSION}.`)
  }
  const slug = typeof obj.slug === 'string' ? obj.slug.trim() : ''
  if (!SLUG_RE.test(slug)) {
    errors.push('Invalid or missing slug.')
  }
  const name = typeof obj.name === 'string' ? obj.name.trim() : ''
  if (!name || name.length > 160) {
    errors.push('Invalid or missing name.')
  }
  const description = typeof obj.description === 'string' ? obj.description : ''
  const versionId = typeof obj.versionId === 'string' && obj.versionId.trim() ? obj.versionId.trim() : ''
  if (!versionId || versionId.length > 40) {
    errors.push('Invalid or missing versionId.')
  }
  const author = obj.author === null || obj.author === undefined
    ? null
    : typeof obj.author === 'string'
      ? obj.author
      : null
  const source = obj.source === null || obj.source === undefined
    ? null
    : typeof obj.source === 'string'
      ? obj.source
      : null
  const canonicalVersionKey = typeof obj.canonicalVersionKey === 'string' ? obj.canonicalVersionKey.trim() : ''
  if (!canonicalVersionKey) {
    errors.push('Missing canonicalVersionKey.')
  }

  const instructions = typeof obj.instructions === 'string' ? obj.instructions : ''
  const instrBytes = Buffer.byteLength(instructions, 'utf8')
  if (!instructions.trim()) {
    errors.push('Instructions cannot be empty.')
  } else if (instrBytes > OFFLINE_BUNDLE_MAX_INSTRUCTIONS_BYTES) {
    errors.push(`Instructions exceed ${OFFLINE_BUNDLE_MAX_INSTRUCTIONS_BYTES} bytes.`)
  }

  const rawFiles = obj.files
  const files: Record<string, string> = {}
  const rawFilesSha = obj.filesSha256 && typeof obj.filesSha256 === 'object' && !Array.isArray(obj.filesSha256)
    ? (obj.filesSha256 as Record<string, unknown>)
    : {}
  let totalBytes = instrBytes

  if (rawFiles !== undefined && (typeof rawFiles !== 'object' || rawFiles === null || Array.isArray(rawFiles))) {
    errors.push('files must be an object mapping relative paths to UTF-8 text.')
  } else if (rawFiles && typeof rawFiles === 'object') {
    const entries = Object.entries(rawFiles as Record<string, unknown>)
    if (entries.length > OFFLINE_BUNDLE_MAX_FILES) {
      errors.push(`Too many supporting files (max ${OFFLINE_BUNDLE_MAX_FILES}).`)
    }
    for (const [relPath, content] of entries) {
      if (!isSafeRelativeBundlePath(relPath)) {
        errors.push(`Unsafe supporting file path: ${relPath}`)
        continue
      }
      if (typeof content !== 'string') {
        errors.push(`Supporting file is not UTF-8 text: ${relPath}`)
        continue
      }
      totalBytes += Buffer.byteLength(content, 'utf8')
      if (totalBytes > OFFLINE_BUNDLE_MAX_TOTAL_BYTES) {
        errors.push(`Total bundle size exceeds ${OFFLINE_BUNDLE_MAX_TOTAL_BYTES} bytes.`)
        break
      }
      files[relPath] = content
      const declaredFileSha = typeof rawFilesSha[relPath] === 'string' ? (rawFilesSha[relPath] as string) : ''
      const actualFileSha = sha256Hex(content)
      if (!constantTimeHexEqual(declaredFileSha, actualFileSha)) {
        errors.push(`file digest mismatch: ${relPath}`)
      }
    }
  }

  const declaredInstrSha = typeof obj.instructionsSha256 === 'string' ? obj.instructionsSha256 : ''
  const actualInstrSha = sha256Hex(instructions)
  if (!constantTimeHexEqual(declaredInstrSha, actualInstrSha)) {
    errors.push('instructionsSha256 mismatch.')
  }

  const computedBundleSha256 =
    slug && name && versionId && canonicalVersionKey
      ? computeBundleDigest({
          schemaVersion: OFFLINE_BUNDLE_SCHEMA_VERSION,
          slug,
          name,
          description,
          versionId,
          author,
          source,
          canonicalVersionKey,
          instructions,
          files,
        })
      : null

  const declaredBundleSha = typeof obj.bundleSha256 === 'string' ? obj.bundleSha256 : ''
  if (!computedBundleSha256 || !constantTimeHexEqual(declaredBundleSha, computedBundleSha256)) {
    errors.push('bundleSha256 mismatch.')
  }

  // Secret scan defense-in-depth on instructions and every supporting file.
  if (instructions) {
    secretFindingsCount += scanSecretText(instructions, 20).findings.length
  }
  for (const content of Object.values(files)) {
    if (content) {
      secretFindingsCount += scanSecretText(content, 20).findings.length
    }
  }
  if (secretFindingsCount > 0) {
    errors.push('bundle contains potential secret material')
  }

  const license = typeof obj.license === 'string' && obj.license.trim() ? obj.license.trim() : 'unknown'
  if (license.toLowerCase() === 'unknown') {
    warnings.push('Skill bundle has no declared license (unknown).')
  }

  const requiredTools = Array.isArray(obj.requiredTools)
    ? obj.requiredTools.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : []

  const bundle: OfflineSkillBundle | null =
    errors.length === 0 && computedBundleSha256
      ? {
          schemaVersion: OFFLINE_BUNDLE_SCHEMA_VERSION,
          exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
          slug,
          name,
          description,
          versionId,
          author,
          source,
          canonicalVersionKey,
          license,
          requiredTools,
          instructions,
          files,
          filesSha256: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, sha256Hex(v)])),
          instructionsSha256: actualInstrSha,
          bundleSha256: computedBundleSha256,
        }
      : null

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    secretFindingsCount,
    computedBundleSha256,
    bundle,
  }
}
