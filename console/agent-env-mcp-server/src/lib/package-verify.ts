import {
  fetchGuarded,
  RegistryTransportError,
  ResponseTooLargeError,
  SsrfBlockedError,
  type SsrfOptions,
} from './ssrf.js'

export type PackageEcosystem = 'npm' | 'pypi'
export type PackageStatus = 'exists' | 'missing' | 'unverified'
export type PackageVersionStatus = 'match' | 'mismatch' | 'not_requested' | 'unverified' | 'missing'
export type AdvisoryStatus = 'checked' | 'unverified' | 'disabled'

export interface PackageAdvisorySummary {
  id: string
  aliases: string[]
  summary: string
  severity: string | null
  fixedVersions: string[]
  url: string | null
}

export interface PackageVerifyError {
  code: string
  message: string
  action: string
}

export interface PackageVerifyEntry {
  name: string
  ecosystem: PackageEcosystem
  exists: boolean | null
  status: PackageStatus
  latestVersion: string | null
  publishedAt: string | null
  publishAgeSeconds: number | null
  publishAge: string | null
  license: string | null
  repository: string | null
  warnings: string[]
  suggestion: string | null
  suggestions: string[]
  expectedVersion: string | null
  versionMatch: boolean | null
  versionStatus: PackageVersionStatus
  cached: boolean
  advisoryStatus: AdvisoryStatus
  advisories: PackageAdvisorySummary[]
  note: string | null
  error: PackageVerifyError | null
}

export interface PackageVerifyResult {
  ok: boolean
  ecosystem: PackageEcosystem
  count: number
  verified: number
  unverified: number
  packages: PackageVerifyEntry[]
  readOnly: true
  installs: false
  writes: false
  refuses: false
  policyGateDecides: true
  note: string
}

export interface PackageVerifyInput {
  packages: string[]
  ecosystem: PackageEcosystem
  version?: string
}

export interface PackageVerifyOptions {
  timeoutMs: number
  userAgent: string
  now?: () => number
  cache?: PackageVerifyCache
  cacheTtlMs?: number
  errorCacheTtlMs?: number
  maxSuggestionCandidates?: number
  /** Check OSV.dev for known CVE/GHSA advisories (default false at library level; enabled by MCP tool unless AGENT_ENV_PACKAGE_VERIFY_OSV=0). */
  osvEnabled?: boolean
  osvTimeoutMs?: number
  transport?: SsrfOptions['transport']
  resolveHost?: SsrfOptions['resolveHost']
}

export interface PackageVerifyCacheEntry {
  expiresAt: number
  value: LookupBase
}

export type PackageVerifyCache = Map<string, PackageVerifyCacheEntry>

interface LookupBase {
  exists: boolean | null
  status: PackageStatus
  latestVersion: string | null
  publishedAt: string | null
  license: string | null
  repository: string | null
  suggestion: string | null
  suggestions: string[]
  lookupNote: string | null
  advisoryStatus?: AdvisoryStatus
  advisories?: PackageAdvisorySummary[]
  error: PackageVerifyError | null
}

export const PACKAGE_VERIFY_NOTE =
  'Reports only: never installs, writes or refuses a package; the policy gate decides. Unverified means the registry could not be reached: do not install or treat the name as missing.'

export const PACKAGE_REGISTRY_HOSTS: Record<PackageEcosystem, string> = {
  npm: 'registry.npmjs.org',
  pypi: 'pypi.org',
}
export const OSV_API_URL = 'https://api.osv.dev/v1/query'
const MAX_OSV_BYTES = 2 * 1024 * 1024
const MAX_OSV_ADVISORIES = 10

export const PACKAGE_VERIFY_CACHE_TTL_MS = 5 * 60_000
export const PACKAGE_VERIFY_ERROR_CACHE_TTL_MS = 30_000
export const MAX_PACKAGE_NAMES = 10
const MAX_METADATA_BYTES = 5 * 1024 * 1024
const MAX_SUGGESTION_CANDIDATES = 40
const SUGGESTION_BATCH_SIZE = 4
const SUGGESTION_PROBE_TIMEOUT_MS = 2_500
const COMMON_LETTERS = 'etaoinshrdlucmfwypvbgkjqxz'
const SUBSTITUTION_LETTERS = 'aeiouy'

export const defaultPackageVerifyCache: PackageVerifyCache = new Map()
const PACKAGE_VERIFY_CACHE_MAX = 1024

function storePackageVerifyCache(cache: PackageVerifyCache, key: string, entry: PackageVerifyCacheEntry, nowMs: number): void {
  if (!cache.has(key) && cache.size >= PACKAGE_VERIFY_CACHE_MAX) {
    for (const [existingKey, existing] of cache) {
      if (existing.expiresAt <= nowMs) cache.delete(existingKey)
    }
    while (cache.size >= PACKAGE_VERIFY_CACHE_MAX) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) break
      cache.delete(oldest)
    }
  }
  cache.set(key, entry)
}

export function clearPackageVerifyCache(cache: PackageVerifyCache = defaultPackageVerifyCache): void {
  cache.clear()
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function normalizeLicense(value: unknown): string | null {
  const direct = stringValue(value)
  if (direct) {
    if (/^(unknown|none|noassertion)$/i.test(direct)) return null
    return direct.length > 160 ? `${direct.slice(0, 157)}...` : direct
  }
  if (Array.isArray(value)) {
    const parts = value.map((item) => normalizeLicense(item)).filter((item): item is string => item !== null)
    return parts.length > 0 ? parts.join(', ') : null
  }
  const record = asRecord(value)
  if (!record) return null
  const type = stringValue(record.type) ?? stringValue(record.name)
  if (type) return normalizeLicense(type)
  const nested = Array.isArray(record.licenses) ? normalizeLicense(record.licenses) : null
  return nested
}

function normalizeRepository(value: unknown): string | null {
  const direct = stringValue(value)
  if (direct) {
    if (/^(unknown|none|noassertion)$/i.test(direct)) return null
    return direct.length > 300 ? `${direct.slice(0, 297)}...` : direct
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = normalizeRepository(item)
      if (found) return found
    }
    return null
  }
  const record = asRecord(value)
  if (!record) return null
  return normalizeRepository(record.url ?? record.web ?? record.directory ?? record.type)
}

function pypiRepository(info: Record<string, unknown>): string | null {
  const urls = asRecord(info.project_urls)
  if (urls) {
    for (const [key, value] of Object.entries(urls)) {
      if (!/(repo|source|code)/i.test(key)) continue
      const found = normalizeRepository(value)
      if (found) return found
    }
  }
  const home = stringValue(info.home_page)
  if (home && /(?:github\.com|gitlab\.com|bitbucket\.org|codeberg\.org|sr\.ht)/i.test(home)) {
    return normalizeRepository(home)
  }
  return null
}

function normalizePublishedAt(value: unknown): string | null {
  const raw = stringValue(value)
  if (!raw) return null
  return Number.isFinite(Date.parse(raw)) ? raw : null
}

export function isValidPackageName(ecosystem: PackageEcosystem, rawName: string): boolean {
  const name = rawName.trim()
  if (!name || name.length > 214) return false
  if (ecosystem === 'npm') {
    if (name.includes('..')) return false
    return /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/i.test(name)
  }
  return /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/.test(name)
}

function assertFixedRegistryUrl(ecosystem: PackageEcosystem, rawUrl: string): string {
  const url = new URL(rawUrl)
  if (url.protocol !== 'https:' || url.hostname !== PACKAGE_REGISTRY_HOSTS[ecosystem] || url.port !== '') {
    throw new Error(`package_verify registry URL escaped the fixed ${ecosystem} allowlist`)
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(`package_verify registry URL for ${ecosystem} has forbidden components`)
  }
  return url.toString()
}

export function packageMetadataUrl(ecosystem: PackageEcosystem, name: string): string {
  const trimmed = name.trim()
  if (!isValidPackageName(ecosystem, trimmed)) {
    throw new Error(`Invalid ${ecosystem} package name "${trimmed}".`)
  }
  const raw =
    ecosystem === 'npm'
      ? `https://registry.npmjs.org/${encodeURIComponent(trimmed)}`
      : `https://pypi.org/pypi/${encodeURIComponent(trimmed)}/json`
  return assertFixedRegistryUrl(ecosystem, raw)
}

export function parseNpmMetadata(json: unknown): {
  latestVersion: string | null
  publishedAt: string | null
  license: string | null
  repository: string | null
} {
  const root = asRecord(json)
  if (!root) return { latestVersion: null, publishedAt: null, license: null, repository: null }
  const distTags = asRecord(root['dist-tags'])
  const latestVersion = stringValue(distTags?.latest) ?? stringValue(root['dist-tags'])
  const versions = asRecord(root.versions)
  const latestMeta = latestVersion ? asRecord(versions?.[latestVersion]) : null
  const time = asRecord(root.time)
  const publishedAt = normalizePublishedAt(latestVersion ? time?.[latestVersion] : null)
  const license = normalizeLicense(root.license) ?? normalizeLicense(latestMeta?.license)
  const repository = normalizeRepository(root.repository) ?? normalizeRepository(latestMeta?.repository)
  return { latestVersion, publishedAt, license, repository }
}

export function parsePypiMetadata(json: unknown): {
  latestVersion: string | null
  publishedAt: string | null
  license: string | null
  repository: string | null
} {
  const root = asRecord(json)
  const info = asRecord(root?.info)
  if (!info) return { latestVersion: null, publishedAt: null, license: null, repository: null }
  const latestVersion = stringValue(info.version)
  let publishedAt: string | null = null
  const urls = Array.isArray(root?.urls) ? root.urls : []
  for (const item of urls) {
    const record = asRecord(item)
    const candidate = normalizePublishedAt(record?.upload_time_iso_8601 ?? record?.upload_time)
    if (candidate) {
      publishedAt = candidate
      break
    }
  }
  if (!publishedAt && latestVersion) {
    const releases = asRecord(root?.releases)
    const files = Array.isArray(releases?.[latestVersion]) ? (releases?.[latestVersion] as unknown[]) : []
    for (const item of files) {
      const record = asRecord(item)
      const candidate = normalizePublishedAt(record?.upload_time_iso_8601 ?? record?.upload_time)
      if (candidate && (!publishedAt || Date.parse(candidate) > Date.parse(publishedAt))) publishedAt = candidate
    }
  }
  let license = normalizeLicense(info.license)
  if (!license) license = normalizeLicense(info.license_expression)
  if (!license && Array.isArray(info.classifiers)) {
    for (const classifier of info.classifiers) {
      const text = stringValue(classifier)
      if (!text || !text.startsWith('License ::')) continue
      const parts = text.split('::').map((part) => part.trim()).filter(Boolean)
      license = normalizeLicense(parts.at(-1))
      if (license) break
    }
  }
  const repository = pypiRepository(info)
  return { latestVersion, publishedAt, license, repository }
}

export function editDistance(a: string, b: string): number {
  const left = [...a]
  const right = [...b]
  const rows = left.length + 1
  const cols = right.length + 1
  const matrix: number[][] = Array.from({ length: rows }, () => Array<number>(cols).fill(0))
  for (let i = 0; i < rows; i += 1) matrix[i]![0] = i
  for (let j = 0; j < cols; j += 1) matrix[0]![j] = j
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1
      let value = Math.min(
        matrix[i - 1]![j]! + 1,
        matrix[i]![j - 1]! + 1,
        matrix[i - 1]![j - 1]! + cost,
      )
      if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
        value = Math.min(value, matrix[i - 2]![j - 2]! + cost)
      }
      matrix[i]![j] = value
    }
  }
  return matrix[left.length]![right.length]!
}

export function suggestionCandidates(ecosystem: PackageEcosystem, rawName: string): string[] {
  const base = rawName.trim().toLowerCase()
  const out: string[] = []
  const seen = new Set<string>([base])
  const add = (candidate: string): void => {
    if (out.length >= MAX_SUGGESTION_CANDIDATES) return
    const cleaned = candidate.trim()
    if (!cleaned || seen.has(cleaned) || !isValidPackageName(ecosystem, cleaned)) return
    seen.add(cleaned)
    out.push(cleaned)
  }

  for (const variant of [
    base.replace(/[-_.]+/g, '-'),
    base.replace(/[-_.]+/g, '_'),
    base.replace(/[-_.]/g, ''),
  ]) add(variant)
  if (base.endsWith('s')) {
    add(base.slice(0, -1))
    if (base.endsWith('es')) add(base.slice(0, -2))
  } else {
    add(`${base}s`)
    add(`${base}es`)
  }

  for (let i = 0; i < base.length - 1; i += 1) {
    if (base[i] === base[i + 1]) continue
    add(`${base.slice(0, i)}${base[i + 1]}${base[i]}${base.slice(i + 2)}`)
  }
  for (let i = 0; i < base.length; i += 1) add(`${base.slice(0, i)}${base.slice(i + 1)}`)

  const letters = [...new Set(base.replace(/[^a-z0-9]/g, ''))].sort(
    (a, b) => COMMON_LETTERS.indexOf(a) - COMMON_LETTERS.indexOf(b),
  )
  for (const letter of letters) {
    for (let i = 0; i <= base.length; i += 1) add(`${base.slice(0, i)}${letter}${base.slice(i)}`)
  }
  for (const letter of SUBSTITUTION_LETTERS) {
    for (let i = 0; i < base.length; i += 1) {
      add(`${base.slice(0, i)}${letter}${base.slice(i + 1)}`)
    }
  }
  return out
}

export const PACKAGE_PROVENANCE_WARNING =
  'No repository and no licence were published in the registry metadata; the name exists, but the registry gives no publisher provenance. Report only: this does not block an install.'

function provenanceWarnings(status: PackageStatus, repository: string | null, license: string | null): string[] {
  return status === 'exists' && !repository && !license ? [PACKAGE_PROVENANCE_WARNING] : []
}

export function formatPublishAge(seconds: number | null): string | null {
  if (seconds === null) return null
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`
  if (seconds < 365 * 86_400) return `${Math.floor(seconds / 86_400)}d`
  return `${Math.floor(seconds / (365 * 86_400))}y`
}

function ssrfOptions(options: PackageVerifyOptions, registryProbe: boolean): SsrfOptions {
  return {
    ...(registryProbe ? { registryProbe: true } : {}),
    ...(options.transport ? { transport: options.transport } : {}),
    ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
  }
}

function registryError(
  code: string,
  message: string,
  action: string,
): LookupBase {
  return {
    exists: null,
    status: 'unverified',
    latestVersion: null,
    publishedAt: null,
    license: null,
    repository: null,
    suggestion: null,
    suggestions: [],
    lookupNote: null,
    error: { code, message, action },
  }
}

function unreachableError(
  name: string,
  ecosystem: PackageEcosystem,
  reason: 'timeout' | 'blocked' | 'connection' | 'tls' | 'size',
  timeoutMs: number,
  detail?: string,
): LookupBase {
  const host = PACKAGE_REGISTRY_HOSTS[ecosystem]
  const detailText =
    reason === 'timeout'
      ? `request timed out after ${timeoutMs} ms`
      : reason === 'blocked'
        ? `blocked by the SSRF guard${detail ? `: ${detail}` : ''}`
        : reason === 'tls'
          ? 'TLS handshake failed; transport details were omitted'
          : reason === 'size'
            ? 'response exceeded the metadata size limit'
            : 'connection failed; transport details were omitted'
  const code =
    reason === 'timeout'
      ? 'REGISTRY_TIMEOUT'
      : reason === 'blocked'
        ? 'REGISTRY_BLOCKED'
        : 'REGISTRY_UNREACHABLE'
  return registryError(
    code,
    `Registry ${host} could not be reached for "${name}" (${detailText}); the package name is unverified. Check network access and retry before installing.`,
    'Check network access, proxy or DNS/SSRF policy, then retry package_verify. Do not install the package or treat the name as missing until verification succeeds.',
  )
}

function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return error.name === 'AbortError' || error.name === 'TimeoutError' || /aborted|timeout/i.test(error.message)
}

async function probeCandidate(
  ecosystem: PackageEcosystem,
  candidate: string,
  options: PackageVerifyOptions,
): Promise<'exists' | 'missing' | 'unavailable'> {
  try {
    const url = packageMetadataUrl(ecosystem, candidate)
    const timeoutMs = Math.max(250, Math.min(SUGGESTION_PROBE_TIMEOUT_MS, options.timeoutMs))
    const result = await fetchGuarded(
      url,
      {
        method: 'HEAD',
        headers: { accept: 'application/json', 'user-agent': options.userAgent },
        timeoutMs,
        maxRedirects: 0,
        maxBytes: 0,
      },
      ssrfOptions(options, true),
    )
    if (result.response.status === 200) return 'exists'
    if (result.response.status === 404) return 'missing'
    return 'unavailable'
  } catch {
    return 'unavailable'
  }
}

async function findSuggestions(
  ecosystem: PackageEcosystem,
  name: string,
  options: PackageVerifyOptions,
): Promise<{ suggestion: string | null; suggestions: string[]; lookupNote: string | null }> {
  const all = suggestionCandidates(ecosystem, name)
  const limit = Math.max(1, Math.min(MAX_SUGGESTION_CANDIDATES, options.maxSuggestionCandidates ?? MAX_SUGGESTION_CANDIDATES))
  const candidates = all.slice(0, limit)
  const base = name.trim().toLowerCase()
  const found: Array<{ name: string; distance: number; order: number }> = []
  let unavailable = false
  for (let offset = 0; offset < candidates.length; offset += SUGGESTION_BATCH_SIZE) {
    const batch = candidates.slice(offset, offset + SUGGESTION_BATCH_SIZE)
    const results = await Promise.all(
      batch.map(async (candidate, index) => ({
        candidate,
        order: offset + index,
        status: await probeCandidate(ecosystem, candidate, options),
      })),
    )
    for (const result of results) {
      if (result.status === 'exists') {
        found.push({ name: result.candidate, distance: editDistance(base, result.candidate), order: result.order })
      } else if (result.status === 'unavailable') {
        unavailable = true
      }
    }
    if (unavailable) break
    if (found.length > 0) break
  }
  if (found.length === 0) {
    return {
      suggestion: null,
      suggestions: [],
      lookupNote: unavailable
        ? 'Near-match lookup could not reach the registry; the package was not found, but no suggestion is available.'
        : null,
    }
  }
  found.sort((a, b) => a.distance - b.distance || a.order - b.order)
  const suggestions = [...new Set(found.map((entry) => entry.name))].slice(0, 3)
  return { suggestion: suggestions[0] ?? null, suggestions, lookupNote: null }
}

async function lookupPackage(
  name: string,
  ecosystem: PackageEcosystem,
  options: PackageVerifyOptions,
): Promise<LookupBase> {
  if (!isValidPackageName(ecosystem, name)) {
    return registryError(
      'INVALID_PACKAGE_NAME',
      `"${name}" is not a valid ${ecosystem} package name; the name is unverified. Use a plain registry package name, for example "lodash" or "requests".`,
      'Fix the package name and retry package_verify before installing.',
    )
  }
  let url: string
  try {
    url = packageMetadataUrl(ecosystem, name)
  } catch (error) {
    return registryError(
      'INVALID_PACKAGE_NAME',
      error instanceof Error ? error.message : `Invalid ${ecosystem} package name.`,
      'Fix the package name and retry package_verify before installing.',
    )
  }
  try {
    const result = await fetchGuarded(
      url,
      {
        method: 'GET',
        headers: { accept: 'application/json', 'user-agent': options.userAgent },
        timeoutMs: options.timeoutMs,
        maxRedirects: 0,
        maxBytes: MAX_METADATA_BYTES,
      },
      ssrfOptions(options, true),
    )
    const status = result.response.status
    if (status === 404) {
      const suggestion = await findSuggestions(ecosystem, name, options)
      const host = PACKAGE_REGISTRY_HOSTS[ecosystem]
      const lookupNote = suggestion.suggestion
        ? `Not found in ${host}; closest real ${ecosystem} package: ${suggestion.suggestion}.`
        : suggestion.lookupNote ?? `Not found in ${host}; no close match was found.`
      return {
        exists: false,
        status: 'missing',
        latestVersion: null,
        publishedAt: null,
        license: null,
        repository: null,
        suggestion: suggestion.suggestion,
        suggestions: suggestion.suggestions,
        lookupNote,
        error: null,
      }
    }
    if (!result.response.ok) {
      const host = PACKAGE_REGISTRY_HOSTS[ecosystem]
      const code = status === 429 ? 'REGISTRY_RATE_LIMITED' : 'REGISTRY_HTTP_ERROR'
      const reason = status === 429 ? 'rate limited the request' : `returned HTTP ${status}`
      return registryError(
        code,
        `Registry ${host} ${reason} for "${name}"; the package name is unverified. Retry package_verify before installing.`,
        'Wait for the registry to recover or the retry window to pass, then retry package_verify. Do not install the package or treat the name as missing until verification succeeds.',
      )
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(result.body.toString('utf8')) as unknown
    } catch {
      return registryError(
        'REGISTRY_BAD_RESPONSE',
        `Registry ${PACKAGE_REGISTRY_HOSTS[ecosystem]} returned metadata for "${name}" that could not be parsed; the package name is unverified. Retry package_verify before installing.`,
        'Retry package_verify later. Do not install the package or treat the name as missing until verification succeeds.',
      )
    }
    const metadata = ecosystem === 'npm' ? parseNpmMetadata(parsed) : parsePypiMetadata(parsed)
    const notes: string[] = []
    if (!metadata.latestVersion) notes.push('Registry metadata did not include a latest version.')
    if (!metadata.publishedAt) notes.push('Registry metadata did not include the latest publish time.')
    return {
      exists: true,
      status: 'exists',
      latestVersion: metadata.latestVersion,
      publishedAt: metadata.publishedAt,
      license: metadata.license,
      repository: metadata.repository,
      suggestion: null,
      suggestions: [],
      lookupNote: notes.length > 0 ? notes.join(' ') : null,
      error: null,
    }
  } catch (error) {
    if (error instanceof SsrfBlockedError) return unreachableError(name, ecosystem, 'blocked', options.timeoutMs, error.message)
    if (error instanceof ResponseTooLargeError) return unreachableError(name, ecosystem, 'size', options.timeoutMs)
    if (error instanceof RegistryTransportError) {
      return unreachableError(name, ecosystem, error.reason === 'tls' ? 'tls' : 'connection', options.timeoutMs)
    }
    if (isAbortError(error)) return unreachableError(name, ecosystem, 'timeout', options.timeoutMs)
    return unreachableError(name, ecosystem, 'connection', options.timeoutMs)
  }
}

function entryFromLookup(
  name: string,
  ecosystem: PackageEcosystem,
  lookup: LookupBase,
  expectedVersion: string | null,
  cached: boolean,
  nowMs: number,
  advisoryStatus: AdvisoryStatus,
  advisories: PackageAdvisorySummary[],
): PackageVerifyEntry {
  let publishAgeSeconds: number | null = null
  if (lookup.publishedAt) {
    const timestamp = Date.parse(lookup.publishedAt)
    if (Number.isFinite(timestamp)) publishAgeSeconds = Math.max(0, Math.floor((nowMs - timestamp) / 1000))
  }
  let versionMatch: boolean | null = null
  let versionStatus: PackageVersionStatus = 'not_requested'
  let note = lookup.lookupNote
  if (lookup.status === 'unverified') {
    versionStatus = 'unverified'
    note = lookup.error?.message ?? 'The package name is unverified.'
  } else if (lookup.status === 'missing') {
    versionStatus = 'missing'
  } else if (expectedVersion) {
    versionMatch = lookup.latestVersion !== null && lookup.latestVersion === expectedVersion
    versionStatus = versionMatch ? 'match' : 'mismatch'
    note = versionMatch
      ? `Expected version ${expectedVersion} matches the registry latest version.`
      : `Expected version ${expectedVersion} does not match the registry latest version ${lookup.latestVersion ?? 'unknown'}.`
    if (lookup.lookupNote) note = `${note} ${lookup.lookupNote}`
  }
  const warnings = provenanceWarnings(lookup.status, lookup.repository, lookup.license)
  if (advisories.length > 0) {
    const ids = advisories.slice(0, 5).map((item) => item.id).join(', ')
    const extra = advisories.length > 5 ? ` (+${advisories.length - 5} more)` : ''
    warnings.push(`Known security advisories found in OSV (${advisories.length}): ${ids}${extra}.`)
  }
  return {
    name,
    ecosystem,
    exists: lookup.exists,
    status: lookup.status,
    latestVersion: lookup.latestVersion,
    publishedAt: lookup.publishedAt,
    publishAgeSeconds,
    publishAge: formatPublishAge(publishAgeSeconds),
    license: lookup.license,
    repository: lookup.repository,
    warnings,
    suggestion: lookup.suggestion,
    suggestions: lookup.suggestions,
    expectedVersion,
    versionMatch,
    versionStatus,
    cached,
    advisoryStatus,
    advisories,
    note,
    error: lookup.error,
  }
}

function parseOsvAdvisories(json: unknown): PackageAdvisorySummary[] {
  const root = asRecord(json)
  const vulns = Array.isArray(root?.vulns) ? root.vulns : []
  const items: PackageAdvisorySummary[] = []
  for (const raw of vulns) {
    const v = asRecord(raw)
    if (!v) continue
    const id = stringValue(v.id)
    if (!id) continue
    const aliases = Array.isArray(v.aliases)
      ? v.aliases.map((a) => stringValue(a)).filter((a): a is string => a !== null).slice(0, 5)
      : []
    const rawSummary = stringValue(v.summary) ?? stringValue(v.details) ?? ''
    const summary = rawSummary.length > 200 ? `${rawSummary.slice(0, 197)}...` : rawSummary
    const dbSpec = asRecord(v.database_specific)
    let severity = stringValue(dbSpec?.severity)
    if (!severity && Array.isArray(v.severity) && v.severity.length > 0) {
      const first = asRecord(v.severity[0])
      severity = stringValue(first?.score) ?? stringValue(first?.type)
    }
    const fixedSet = new Set<string>()
    if (Array.isArray(v.affected)) {
      for (const affRaw of v.affected) {
        const aff = asRecord(affRaw)
        const ranges = Array.isArray(aff?.ranges) ? aff.ranges : []
        for (const rangeRaw of ranges) {
          const range = asRecord(rangeRaw)
          const events = Array.isArray(range?.events) ? range.events : []
          for (const evRaw of events) {
            const ev = asRecord(evRaw)
            const fixed = stringValue(ev?.fixed)
            if (fixed) fixedSet.add(fixed)
          }
        }
      }
    }
    let url: string | null = `https://osv.dev/vulnerability/${encodeURIComponent(id)}`
    if (Array.isArray(v.references)) {
      for (const refRaw of v.references) {
        const ref = asRecord(refRaw)
        const candidate = stringValue(ref?.url)
        if (candidate && /^https:\/\//i.test(candidate)) {
          url = candidate.slice(0, 300)
          break
        }
      }
    }
    items.push({
      id,
      aliases,
      summary,
      severity,
      fixedVersions: [...fixedSet].slice(0, 5),
      url,
    })
  }
  items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return items.slice(0, MAX_OSV_ADVISORIES)
}

export async function queryOsvAdvisories(
  ecosystem: PackageEcosystem,
  name: string,
  version: string | null,
  options: PackageVerifyOptions,
): Promise<{ advisoryStatus: AdvisoryStatus; advisories: PackageAdvisorySummary[] }> {
  if (!options.osvEnabled) {
    return { advisoryStatus: 'disabled', advisories: [] }
  }
  const osvEcosystem = ecosystem === 'npm' ? 'npm' : 'PyPI'
  const payload: Record<string, unknown> = {
    package: { name: name.trim(), ecosystem: osvEcosystem },
  }
  if (version) payload.version = version
  try {
    const timeoutMs = Math.max(250, Math.min(10_000, options.osvTimeoutMs ?? 3_000))
    const result = await fetchGuarded(
      OSV_API_URL,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          'user-agent': options.userAgent,
        },
        body: JSON.stringify(payload),
        timeoutMs,
        maxRedirects: 0,
        maxBytes: MAX_OSV_BYTES,
      },
      ssrfOptions(options, true),
    )
    if (!result.response.ok) {
      return { advisoryStatus: 'unverified', advisories: [] }
    }
    const parsed = JSON.parse(result.body.toString('utf8')) as unknown
    return { advisoryStatus: 'checked', advisories: parseOsvAdvisories(parsed) }
  } catch {
    return { advisoryStatus: 'unverified', advisories: [] }
  }
}

function cacheKey(ecosystem: PackageEcosystem, name: string, osvKey?: string): string {
  return `${ecosystem}:${name.trim().toLowerCase()}${osvKey ? `:${osvKey}` : ''}`
}

export async function verifyPackages(
  input: PackageVerifyInput,
  options: PackageVerifyOptions,
): Promise<PackageVerifyResult> {
  const now = options.now ?? (() => Date.now())
  const cache = options.cache ?? defaultPackageVerifyCache
  const cacheTtlMs = options.cacheTtlMs ?? PACKAGE_VERIFY_CACHE_TTL_MS
  const errorCacheTtlMs = options.errorCacheTtlMs ?? PACKAGE_VERIFY_ERROR_CACHE_TTL_MS
  const nowMs = now()
  const expectedVersion = stringValue(input.version)
  const seenNames = new Set<string>()
  const names: string[] = []
  for (const raw of input.packages.slice(0, MAX_PACKAGE_NAMES)) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seenNames.has(key)) continue
    seenNames.add(key)
    names.push(trimmed)
  }
  const packages: PackageVerifyEntry[] = []
  for (const name of names) {
    const key = cacheKey(input.ecosystem, name)
    const cachedEntry = cache.get(key)
    let lookup: LookupBase
    let cached = false
    if (cachedEntry && cachedEntry.expiresAt > nowMs) {
      lookup = cachedEntry.value
      cached = true
    } else {
      if (cachedEntry) cache.delete(key)
      lookup = await lookupPackage(name, input.ecosystem, options)
      const ttl = lookup.status === 'unverified' ? errorCacheTtlMs : cacheTtlMs
      if (ttl > 0) storePackageVerifyCache(cache, key, { expiresAt: nowMs + ttl, value: lookup }, nowMs)
    }
    let advisoryStatus: AdvisoryStatus = options.osvEnabled ? 'checked' : 'disabled'
    let advisories: PackageAdvisorySummary[] = []
    if (options.osvEnabled && lookup.exists === true) {
      const targetVersion = expectedVersion ?? lookup.latestVersion
      const osvCacheKey = cacheKey(input.ecosystem, name, `osv:${targetVersion ?? 'latest'}`)
      const cachedOsv = cache.get(osvCacheKey)
      if (cachedOsv && cachedOsv.expiresAt > nowMs && cachedOsv.value.advisoryStatus) {
        advisoryStatus = cachedOsv.value.advisoryStatus
        advisories = cachedOsv.value.advisories ?? []
      } else {
        if (cachedOsv) cache.delete(osvCacheKey)
        const osvResult = await queryOsvAdvisories(input.ecosystem, name, targetVersion, options)
        advisoryStatus = osvResult.advisoryStatus
        advisories = osvResult.advisories
        const osvTtl = advisoryStatus === 'unverified' ? errorCacheTtlMs : cacheTtlMs
        if (osvTtl > 0) {
          storePackageVerifyCache(cache, osvCacheKey, {
            expiresAt: nowMs + osvTtl,
            value: {
              ...lookup,
              advisoryStatus,
              advisories,
            },
          }, nowMs)
        }
      }
    } else if (options.osvEnabled && lookup.exists !== true) {
      advisoryStatus = lookup.status === 'missing' ? 'checked' : 'unverified'
    }
    packages.push(
      entryFromLookup(name, input.ecosystem, lookup, expectedVersion, cached, nowMs, advisoryStatus, advisories),
    )
  }
  const unverified = packages.filter((entry) => entry.status === 'unverified').length
  return {
    ok: unverified === 0,
    ecosystem: input.ecosystem,
    count: packages.length,
    verified: packages.length - unverified,
    unverified,
    packages,
    readOnly: true,
    installs: false,
    writes: false,
    refuses: false,
    policyGateDecides: true,
    note: PACKAGE_VERIFY_NOTE,
  }
}

export type PackageVerifyTransport = NonNullable<SsrfOptions['transport']>
