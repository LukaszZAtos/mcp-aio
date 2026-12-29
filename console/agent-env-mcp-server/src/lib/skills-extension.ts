/**
 * R83: Skills over MCP (SEP-2640, extension `io.modelcontextprotocol/skills`).
 *
 * Two sources are published through the SDK Skills extension:
 * - the repository playbooks in `lib/playbooks.ts`, one static skill each,
 *   under `skill://mcp-aio/playbook-<id>/SKILL.md`;
 * - skills from the local skill store whose R10 gate status is `promoted`,
 *   under `skill://mcp-aio/<slug>/SKILL.md`. Candidates, demoted and rejected
 *   skills are never listed, fetched or read.
 *
 * The extension adds MCP methods (`skills/list`, `skills/get`) and a resource
 * template (`skill://`), not tools: `tools/list`, profiles and their token
 * costs stay unchanged.
 *
 * Every manifest entry carries `sha256:<hex>` and a byte size for every file.
 * Files are served through `resources/read`, checked live against the digest
 * published in the last `skills/list` or `skills/get`; a changed file answers
 * `SKILL_DIGEST_MISMATCH` instead of serving bytes the manifest does not cover.
 * Skill content is data, never code: no hooks, scripts or execution. Any file
 * with a secret pattern or a secret-store value is excluded completely.
 */
import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'

import { ProtocolError } from '@modelcontextprotocol/server'
import { DIRECTORY_MIME_TYPE, SkillsExtension, skillEntry } from '@modelcontextprotocol/server/ext/skills'
import type { DirectoryResource, Skill, SkillReadResult, SkillSource } from '@modelcontextprotocol/server/ext/skills'

import { resolveInsideReal } from './fsx.js'
import { approvedVersion } from './skill-approval.js'
import type { SkillGateService } from '../store/skill-gate.js'
import type { SkillRecord, SkillStore } from '../store/skills.js'
import { redactText } from './redact.js'
import { logSafeError } from './safe-log.js'
import { PLAYBOOKS, playbookMarkdown } from './playbooks.js'
import type { Playbook } from './playbooks.js'
import { REPO_SKILL_NAME, readRepoSkillFiles } from './repo-skill.js'

export const SKILLS_EXTENSION_ID = 'io.modelcontextprotocol/skills'
export const SKILLS_BASE_URI = 'skill://mcp-aio/'
export const SKILLS_CACHE_TTL_MS = 60_000
export const PLAYBOOK_SKILL_PREFIX = 'playbook-'

/** SEP-2640 interoperability limits: 512 resources per skill and 16 MiB total. */
const MAX_SKILL_FILE_BYTES = 16384 * 1024
const MAX_SKILL_TOTAL_BYTES = 16 * 1024 * 1024
const MAX_FILES = 512
export const SKILLS_MAX_FILES = MAX_FILES
export const SKILLS_MAX_TOTAL_BYTES = MAX_SKILL_TOTAL_BYTES
const PAGE_SIZE = 50
/** Version reason written by R527 automatic skill sync; only such source skills publish without a gate promotion. */
export const AUTO_DOWNLOAD_REASON_PREFIX = 'Auto-downloaded by skill sync from '
const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export interface SkillsExtensionDeps {
  skills: SkillStore
  skillGate: SkillGateService
}

type SkillKind = 'playbook' | 'repo-skill' | 'promoted' | 'synced'

interface SkillMeta {
  kind: SkillKind
  name: string
  slug: string
  playbookId?: string
}

/** True when the text matches a secret pattern from the audit redactor. */
export function containsSecret(text: string): boolean {
  return redactText(text) !== text
}

function oneLine(value: string, max: number): string {
  const clean = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return Array.from(clean).slice(0, max).join('')
}

/** Agent Skills name rule: 1-64 lowercase letters, digits and single hyphens. */
export function safeSkillName(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 64)
    .replace(/-+$/g, '')
  return cleaned || 'skill'
}

export function playbookSkillName(id: string): string {
  return `${PLAYBOOK_SKILL_PREFIX}${safeSkillName(id)}`
}

/** Playbook as a valid SKILL.md document: YAML frontmatter plus the full prompt. */
export function playbookSkillMarkdown(playbook: Playbook): string {
  const name = playbookSkillName(playbook.id)
  const description = JSON.stringify(oneLine(playbook.whenToUse || playbook.title, 1024) || playbook.title)
  return `---\nname: ${name}\ndescription: ${description}\n---\n\n${playbookMarkdown(playbook)}`
}

/** Promoted skill as a valid SKILL.md document (name = URI slug, instructions verbatim). */
function promotedSkillMarkdown(name: string, description: string, instructions: string): string {
  const desc = JSON.stringify(oneLine(description, 1024) || `Skill ${name}`)
  return `---\nname: ${name}\ndescription: ${desc}\n---\n\n${instructions}`
}

function sha256(bytes: Uint8Array): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}

function utf8(bytes: Uint8Array): string | undefined {
  if (bytes.includes(0)) return undefined
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}

function mimeFor(relPath: string): string {
  const lower = relPath.toLowerCase()
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'text/markdown'
  if (lower.endsWith('.json')) return 'application/json'
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'application/yaml'
  if (lower.endsWith('.txt')) return 'text/plain'
  return 'application/octet-stream'
}

function safeRelative(relPath: string): string | null {
  if (!relPath || relPath.includes('\\') || relPath.startsWith('/')) return null
  const parts = relPath.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..')) return null
  return parts.join('/')
}

function encodeDirectoryCursor(uri: string): string {
  return Buffer.from(`after:${uri}`, 'utf8').toString('base64url')
}

function decodeDirectoryCursor(cursor: string): string | null {
  try {
    const decoded = Buffer.from(cursor, 'base64url').toString('utf8')
    return decoded.startsWith('after:') ? decoded.slice('after:'.length) : null
  } catch {
    return null
  }
}

/**
 * Direct children of a directory in the published skill namespace. Built only
 * from published manifests, so excluded/secret skills, symlinks and unlisted
 * files never appear. Returns null for an unknown directory or a file URI.
 */
function directoryChildren(entries: Skill[], uri: string): DirectoryResource[] | null {
  if (!uri || uri.endsWith('/')) return null
  const namespaceRoot = SKILLS_BASE_URI.replace(/\/+$/, '')
  const dirs = new Map<string, Map<string, DirectoryResource>>()
  const ensureDir = (dirUri: string): Map<string, DirectoryResource> => {
    let children = dirs.get(dirUri)
    if (!children) {
      children = new Map()
      dirs.set(dirUri, children)
    }
    return children
  }
  const addChild = (parentUri: string, child: DirectoryResource): void => {
    const children = ensureDir(parentUri)
    if (!children.has(child.uri)) children.set(child.uri, child)
  }
  ensureDir(namespaceRoot)
  for (const entry of entries) {
    if (!entry.uri.endsWith('/SKILL.md')) continue
    const root = entry.uri.slice(0, -'/SKILL.md'.length)
    if (!root.startsWith(`${namespaceRoot}/`)) continue
    const rootSegments = root.slice(namespaceRoot.length + 1).split('/')
    let parent = namespaceRoot
    for (const segment of rootSegments) {
      const childUri = `${parent}/${segment}`
      ensureDir(childUri)
      addChild(parent, { uri: childUri, name: segment, mimeType: DIRECTORY_MIME_TYPE })
      parent = childUri
    }
    ensureDir(root)
    const resources = Array.isArray(entry.resources) ? entry.resources : []
    for (const resource of resources) {
      if (!resource.uri.startsWith(`${root}/`)) continue
      const rel = safeRelative(resource.uri.slice(root.length + 1))
      if (!rel) continue
      const segments = rel.split('/')
      let dirUri = root
      for (let i = 0; i < segments.length; i += 1) {
        const segment = segments[i]!
        const childUri = `${dirUri}/${segment}`
        if (i === segments.length - 1) {
          addChild(dirUri, { uri: resource.uri, name: segment, mimeType: mimeFor(rel) })
        } else {
          ensureDir(childUri)
          addChild(dirUri, { uri: childUri, name: segment, mimeType: DIRECTORY_MIME_TYPE })
          dirUri = childUri
        }
      }
    }
  }
  const children = dirs.get(uri)
  if (!children) return null
  return [...children.values()].sort((a, b) => compareDirectoryUri(a.uri, b.uri))
}

function compareDirectoryUri(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

interface BuiltCatalog {
  entries: Skill[]
  meta: Map<string, SkillMeta>
}

/**
 * Builds the published skill set on demand. Only promoted gate entries and the
 * repository playbooks are considered; files come from the skill store folder
 * (validated relative paths, regular files only), never from arbitrary home
 * paths. Returns the entries plus the metadata needed to read files live.
 */
export async function buildPublishedSkills(
  deps: SkillsExtensionDeps,
  options: { includePlaybooks?: boolean; secrets?: string[] } = {},
): Promise<BuiltCatalog> {
  const entries: Skill[] = []
  const meta = new Map<string, SkillMeta>()
  const extraSecrets = options.secrets ?? []

  if (options.includePlaybooks !== false) {
    const repoFiles = readRepoSkillFiles()
    if (
      repoFiles &&
      !meta.has(REPO_SKILL_NAME) &&
      Object.values(repoFiles).every(
        (text) =>
          !containsSecret(text) && !extraSecrets.some((secret) => secret.length >= 6 && text.includes(secret)),
      )
    ) {
      try {
        const entry = await skillEntry(REPO_SKILL_NAME, repoFiles, { baseUri: SKILLS_BASE_URI })
        entries.push(entry)
        meta.set(REPO_SKILL_NAME, { kind: 'repo-skill', name: REPO_SKILL_NAME, slug: REPO_SKILL_NAME })
      } catch (error) {
        logSafeError('[agent-env-mcp] skills extension: repository skill skipped', error, { extraSecrets, includeMessage: true })
      }
    }
    for (const playbook of PLAYBOOKS) {
      const name = playbookSkillName(playbook.id)
      if (meta.has(name)) continue
      const markdown = playbookSkillMarkdown(playbook)
      if (containsSecret(markdown) || extraSecrets.some((secret) => secret.length >= 6 && markdown.includes(secret))) {
        continue
      }
      try {
        const entry = await skillEntry(name, { 'SKILL.md': markdown }, { baseUri: SKILLS_BASE_URI })
        entries.push(entry)
        meta.set(name, { kind: 'playbook', name, slug: name, playbookId: playbook.id })
      } catch (error) {
        logSafeError(`[agent-env-mcp] skills extension: playbook ${playbook.id} skipped`, error, { extraSecrets, includeMessage: true })
      }
    }
  }

  let promoted: Awaited<ReturnType<SkillGateService['report']>>['promoted'] = []
  try {
    const report = await deps.skillGate.report({ status: 'promoted' })
    promoted = report.promoted
  } catch (error) {
    logSafeError('[agent-env-mcp] skills extension: skill gate unreadable', error, { extraSecrets, includeMessage: true })
  }

  const collectStoredFiles = async (
    record: SkillRecord,
    name: string,
  ): Promise<Record<string, Uint8Array | string> | null> => {
    const markdown = promotedSkillMarkdown(name, record.description, record.instructions)
    if (containsSecret(markdown) || extraSecrets.some((secret) => secret.length >= 6 && markdown.includes(secret))) {
      return null
    }
    const files: Record<string, Uint8Array | string> = { 'SKILL.md': markdown }
    let total = Buffer.byteLength(markdown, 'utf8')
    if (total > MAX_SKILL_TOTAL_BYTES) return null
    const extras = record.files.filter((file) => file !== 'SKILL.md').sort()
    if (extras.length + 1 > MAX_FILES) return null
    for (const raw of extras) {
      const rel = safeRelative(raw)
      if (!rel) return null
      let full: string
      try {
        full = await resolveInsideReal(record.dir, rel)
      } catch {
        return null
      }
      let stat
      try {
        stat = await lstat(full)
      } catch {
        return null
      }
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_SKILL_FILE_BYTES) return null
      let bytes: Uint8Array
      try {
        bytes = await readFile(full)
      } catch {
        return null
      }
      total += bytes.byteLength
      if (total > MAX_SKILL_TOTAL_BYTES) return null
      const text = utf8(bytes)
      if (text === undefined || containsSecret(text) || extraSecrets.some((secret) => secret.length >= 6 && text.includes(secret))) {
        return null
      }
      files[rel] = bytes
    }
    return files
  }

  for (const gate of promoted) {
    const record = (await deps.skills.read(gate.slug)) ?? (await deps.skills.read(gate.skill))
    if (!record || !approvedVersion(record, [gate])) continue
    const name = safeSkillName(record.slug || gate.slug || record.name)
    if (!SKILL_NAME_PATTERN.test(name) || name.length > 64 || meta.has(name)) continue
    const files = await collectStoredFiles(record, name)
    if (!files) continue
    try {
      const entry = await skillEntry(name, files, { baseUri: SKILLS_BASE_URI })
      entries.push(entry)
      meta.set(name, { kind: 'promoted', name, slug: record.slug || gate.slug })
    } catch (error) {
      logSafeError(`[agent-env-mcp] skills extension: promoted skill ${name} skipped`, error, { extraSecrets, includeMessage: true })
    }
  }

  // R545: skills downloaded automatically by R527 skill sync are published
  // without waiting for a manual gate promotion. Only records whose latest
  // version carries the sync reason qualify; local edits stop publication
  // until the gate promotes the new version.
  let syncedMetas: Awaited<ReturnType<SkillStore['list']>> = []
  if (typeof deps.skills.list === 'function') {
    try {
      syncedMetas = await deps.skills.list()
    } catch (error) {
      logSafeError('[agent-env-mcp] skills extension: skill store unreadable', error, { extraSecrets, includeMessage: true })
    }
  }
  for (const stored of syncedMetas) {
    if (!stored.source) continue
    const record = await deps.skills.read(stored.slug, true)
    if (!record) continue
    let autoDownloaded = false
    try {
      const versions = await deps.skills.listVersions(record.slug)
      autoDownloaded = Boolean(versions[0]?.reason?.startsWith(AUTO_DOWNLOAD_REASON_PREFIX))
    } catch {
      autoDownloaded = false
    }
    if (!autoDownloaded) continue
    const name = safeSkillName(record.slug || record.name)
    if (!SKILL_NAME_PATTERN.test(name) || name.length > 64 || meta.has(name)) continue
    const files = await collectStoredFiles(record, name)
    if (!files) continue
    try {
      const entry = await skillEntry(name, files, { baseUri: SKILLS_BASE_URI })
      entries.push(entry)
      meta.set(name, { kind: 'synced', name, slug: record.slug })
    } catch (error) {
      logSafeError(`[agent-env-mcp] skills extension: auto-downloaded skill ${name} skipped`, error, { extraSecrets, includeMessage: true })
    }
  }

  entries.sort((a, b) => a.uri.localeCompare(b.uri))
  return { entries, meta }
}

/**
 * Skill source for the SDK Skills extension. `list` and `get` refresh the
 * published set and cache its manifests; `read` re-reads the live file and
 * refuses it when the bytes no longer match the cached manifest digest.
 */
const sharedCatalog = new WeakMap<SkillStore, { catalog: BuiltCatalog | null }>()

export function createSkillsSource(deps: SkillsExtensionDeps, options: { includePlaybooks?: boolean; secrets?: string[] } = {}): SkillSource {
  // The HTTP endpoint builds one McpServer per request from the same stores, so
  // the last published manifest must outlive one request: a changed file is
  // then refused on the next request until skills/list or skills/get refreshes it.
  let state = sharedCatalog.get(deps.skills)
  if (!state) {
    state = { catalog: null }
    sharedCatalog.set(deps.skills, state)
  }

  const refresh = async (): Promise<BuiltCatalog> => {
    state!.catalog = await buildPublishedSkills(deps, options)
    return state!.catalog
  }

  const metaForUri = (current: BuiltCatalog, uri: string): { meta: SkillMeta; rel: string } | null => {
    for (const [name, meta] of current.meta) {
      const root = `${SKILLS_BASE_URI}${name}/`
      if (uri.startsWith(root)) {
        const rel = safeRelative(uri.slice(root.length))
        if (rel) return { meta, rel }
      }
    }
    return null
  }

  const liveBytes = async (meta: SkillMeta, rel: string): Promise<Uint8Array | undefined> => {
    if (meta.kind === 'repo-skill') {
      const text = readRepoSkillFiles()?.[rel]
      return text === undefined ? undefined : new TextEncoder().encode(text)
    }
    if (meta.kind === 'playbook') {
      if (rel !== 'SKILL.md') return undefined
      const playbook = PLAYBOOKS.find((item) => item.id === meta.playbookId)
      if (!playbook) return undefined
      return new TextEncoder().encode(playbookSkillMarkdown(playbook))
    }
    const record = await deps.skills.read(meta.slug, true)
    if (!record) return undefined
    if (meta.kind === 'synced') {
      if (!record.source) return undefined
      try {
        const versions = await deps.skills.listVersions(record.slug)
        if (!versions[0]?.reason?.startsWith(AUTO_DOWNLOAD_REASON_PREFIX)) return undefined
      } catch {
        return undefined
      }
    } else {
      try {
        const report = await deps.skillGate.report({ status: 'promoted' })
        if (!approvedVersion(record, report.promoted)) return undefined
      } catch {
        return undefined
      }
    }
    if (rel === 'SKILL.md') {
      return new TextEncoder().encode(promotedSkillMarkdown(meta.name, record.description, record.instructions))
    }
    if (!record.files.includes(rel)) return undefined
    let full: string
    try {
      full = await resolveInsideReal(record.dir, rel)
    } catch {
      return undefined
    }
    try {
      const stat = await lstat(full)
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_SKILL_FILE_BYTES) return undefined
      return await readFile(full)
    } catch {
      return undefined
    }
  }

  return {
    async list(params) {
      const current = await refresh()
      const rawCursor = params.cursor as string | null | undefined
      const offset = rawCursor === undefined || rawCursor === null || rawCursor === '' ? 0 : Number.parseInt(rawCursor, 10)
      if (!Number.isInteger(offset) || offset < 0 || (rawCursor !== undefined && rawCursor !== null && rawCursor !== '' && String(offset) !== rawCursor)) {
        throw new ProtocolError(-32602, 'Invalid skills/list cursor. Omit cursor to start from the first page.')
      }
      const skills = current.entries.slice(offset, offset + PAGE_SIZE)
      const next = offset + PAGE_SIZE < current.entries.length ? String(offset + PAGE_SIZE) : undefined
      return next === undefined ? { skills } : { skills, nextCursor: next }
    },
    async get(uri) {
      const current = await refresh()
      const entry = current.entries.find((item) => item.uri === uri)
      if (entry) return entry
      const available = current.entries.map((item) => item.uri).slice(0, 20)
      throw new ProtocolError(
        -32602,
        `Unknown skill "${uri}". Call skills/list to see the published skill URIs.`,
        { hint: 'Call skills/list, then pass a URI from its skills array (the SKILL.md URI).', available },
      )
    },
    async read(uri) {
      const current = state.catalog ?? (await refresh())
      const found = metaForUri(current, uri)
      if (!found) return undefined
      const entry = current.entries.find((item) => item.frontmatter.name === found.meta.name)
      if (!entry || !Array.isArray(entry.resources)) return undefined
      const expected = entry.resources.find((resource) => resource.uri === uri)
      if (!expected) return undefined
      const bytes = await liveBytes(found.meta, found.rel)
      if (bytes === undefined) return undefined
      if (sha256(bytes) !== expected.digest) {
        throw new ProtocolError(
          -32603,
          `SKILL_DIGEST_MISMATCH: ${uri} changed since the last skills/list or skills/get. Call skills/get for a fresh manifest, then read it.`,
          { hint: 'Call skills/get with this URI to refresh the manifest and digest.', uri },
        )
      }
      const text = utf8(bytes)
      if (text !== undefined) {
        return { text, mimeType: found.rel === 'SKILL.md' ? 'text/markdown' : mimeFor(found.rel) } satisfies SkillReadResult
      }
      return { bytes, mimeType: mimeFor(found.rel) } satisfies SkillReadResult
    },
    async readDirectory(uri, params) {
      const current = await refresh()
      const children = directoryChildren(current.entries, uri)
      if (!children) return undefined
      let start = 0
      if (params.cursor !== undefined) {
        const after = decodeDirectoryCursor(params.cursor)
        if (after === null) {
          throw new ProtocolError(-32602, 'Invalid resources/directory/read cursor. Omit cursor to start from the first page.')
        }
        const index = children.findIndex((item) => compareDirectoryUri(item.uri, after) > 0)
        start = index === -1 ? children.length : index
      }
      const page = children.slice(start, start + PAGE_SIZE)
      const next =
        page.length > 0 && start + page.length < children.length
          ? encodeDirectoryCursor(page[page.length - 1]!.uri)
          : undefined
      return next === undefined ? { resources: page } : { resources: page, nextCursor: next }
    },
    async listResources() {
      const current = await refresh()
      const listed = new Map<
        string,
        { uri: string; name: string; title?: string; description?: string; mimeType: string }
      >()
      const add = (resource: { uri: string; name: string; title?: string; description?: string; mimeType: string }): void => {
        if (!listed.has(resource.uri)) listed.set(resource.uri, resource)
      }
      for (const entry of current.entries) {
        if (!entry.uri.endsWith('/SKILL.md')) continue
        const root = entry.uri.slice(0, -'/SKILL.md'.length)
        if (!root.startsWith(SKILLS_BASE_URI)) continue
        add({
          uri: root,
          name: root.slice(root.lastIndexOf('/') + 1),
          mimeType: DIRECTORY_MIME_TYPE,
        })
        add({
          uri: entry.uri,
          name: entry.frontmatter.name,
          title: entry.frontmatter.name,
          description: entry.frontmatter.description,
          mimeType: 'text/markdown',
        })
        const resources = Array.isArray(entry.resources) ? entry.resources : []
        for (const resource of resources) {
          if (!resource.uri.startsWith(`${root}/`)) continue
          const rel = safeRelative(resource.uri.slice(root.length + 1))
          if (!rel) continue
          const segments = rel.split('/')
          let dirUri = root
          for (let i = 0; i < segments.length; i += 1) {
            const segment = segments[i]!
            const childUri = `${dirUri}/${segment}`
            if (i === segments.length - 1) {
              if (childUri !== entry.uri) add({ uri: childUri, name: segment, mimeType: mimeFor(rel) })
            } else {
              add({ uri: childUri, name: segment, mimeType: DIRECTORY_MIME_TYPE })
              dirUri = childUri
            }
          }
        }
      }
      return [...listed.values()].sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0))
    },
  }
}

/** Builds the Skills extension for `new McpServer(..., { extensions })`. */
export function createSkillsExtension(
  deps: SkillsExtensionDeps,
  options: { includePlaybooks?: boolean; secrets?: string[] } = {},
): SkillsExtension {
  const source = createSkillsSource(deps, options)
  return new SkillsExtension({
    source,
    cacheHint: { ttlMs: SKILLS_CACHE_TTL_MS, cacheScope: 'private' },
    strict: false,
    onWarning: (warning) => {
      const extraSecrets = options.secrets ?? []
      process.stderr.write(
        `[agent-env-mcp] skills extension: ${redactText(warning.path, extraSecrets)}: ${redactText(warning.message, extraSecrets)}\n`,
      )
    },
  })
}
