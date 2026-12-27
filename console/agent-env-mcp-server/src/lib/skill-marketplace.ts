import { readdir, readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { slugify } from './fsx.js'
import { PLAYBOOKS, playbookById } from './playbooks.js'
import { playbookSkillMarkdown, playbookSkillName } from './skills-extension.js'
import type { SkillProvenanceStore, SkillPinRecord } from './skill-provenance.js'
import type { SourceStore, SourceRecord } from '../store/sources.js'
import type { SkillStore, SkillVersionRecord } from '../store/skills.js'

export type MarketplaceSourceKind = 'installed' | 'template' | 'local' | 'repo' | 'url'

export interface MarketplaceVersion {
  version: string
  createdAt: string | null
  digest: string | null
  chars: number | null
  notes: string | null
}

export interface MarketplaceSignature {
  signed: boolean
  status: 'verified' | 'drifted' | 'missing' | 'unsigned'
  keyId: string | null
  publisher: string | null
  pinnedVersion: string | null
  currentVersion: string | null
}

export interface MarketplaceScore {
  total: number
  max: 100
  grade: 'A' | 'B' | 'C' | 'D' | 'F'
  breakdown: Record<string, number>
}

export interface MarketplaceEntry {
  id: string
  slug: string
  name: string
  description: string
  version: string
  source: { kind: MarketplaceSourceKind; id: string; label: string; url: string | null }
  sourceUrl: string | null
  installed: boolean
  installable: boolean
  uninstallable: boolean
  signature: MarketplaceSignature
  score: MarketplaceScore
  versions: MarketplaceVersion[]
  files: string[]
  preview: string
  instructionsLength: number
  instructions: string
}

export interface MarketplaceSourceSummary {
  id: string
  kind: 'repo' | 'local' | 'url' | 'mcp'
  label: string
  target: string
  builtin: boolean
  lastSyncAt: string | null
  lastError: string | null
  entryCount: number
}

export interface MarketplaceCatalog {
  ok: true
  entries: MarketplaceEntry[]
  sources: MarketplaceSourceSummary[]
  counts: {
    total: number
    installed: number
    templates: number
    local: number
    repo: number
    url: number
    signed: number
  }
  scoreMax: 100
}

export class MarketplaceError extends Error {
  constructor(
    message: string,
    readonly statusCode: 400 | 404 | 409 = 400,
  ) {
    super(message)
    this.name = 'MarketplaceError'
  }
}

interface LocalCatalogItem {
  slug?: unknown
  name?: unknown
  description?: unknown
  instructions?: unknown
  content?: unknown
  version?: unknown
  versions?: unknown
  sourceUrl?: unknown
  url?: unknown
  files?: unknown
  signature?: unknown
}

interface CatalogEntryLike {
  name: string
  description: string
  url?: string
  instructions?: string
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function localCatalogDir(homeDir: string): string {
  const configured = process.env.AGENT_ENV_SKILL_MARKETPLACE_DIR?.trim()
  return configured ? resolve(configured) : join(homeDir, 'skill-marketplace')
}

function normalizeSignature(raw: unknown, fallbackVersion: string | null): MarketplaceSignature {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { signed: false, status: 'unsigned', keyId: null, publisher: null, pinnedVersion: null, currentVersion: fallbackVersion }
  }
  const record = raw as Record<string, unknown>
  const status = record.status === 'verified' || record.status === 'drifted' || record.status === 'missing'
    ? record.status
    : record.signed === true
      ? 'verified'
      : 'unsigned'
  const signed = status === 'verified' || status === 'drifted'
  return {
    signed,
    status,
    keyId: typeof record.keyId === 'string' ? record.keyId : null,
    publisher: typeof record.publisher === 'string' ? record.publisher : null,
    pinnedVersion: typeof record.pinnedVersion === 'string'
      ? record.pinnedVersion
      : typeof record.version === 'string'
        ? record.version
        : null,
    currentVersion: fallbackVersion,
  }
}

export function scoreMarketplaceEntry(input: {
  name: string
  description: string
  instructions: string
  version: string
  versions: MarketplaceVersion[]
  signature: MarketplaceSignature
  sourceUrl: string | null
  source: MarketplaceSourceKind
  files: string[]
}): MarketplaceScore {
  const breakdown: Record<string, number> = {
    identity: input.name.trim() && input.version.trim() ? 5 : 0,
    description: 0,
    instructions: 0,
    versions: 0,
    signature: 0,
    provenance: 0,
    files: 0,
  }
  const description = input.description.trim()
  if (description.length >= 10) breakdown.description! += 5
  if (description.length >= 40) breakdown.description! += 5
  const instructions = input.instructions.trim()
  if (instructions.length >= 40) breakdown.instructions! += 5
  if (instructions.length >= 200) breakdown.instructions! += 10
  if (instructions.length >= 800) breakdown.instructions! += 10
  if (/^#|\n#{1,6} |\n[-*] |\n\d+\. /.test(instructions)) breakdown.instructions! += 5
  if (input.version.trim()) breakdown.versions! += 5
  if (input.versions.length >= 2) breakdown.versions! += 5
  if (input.versions.length >= 3) breakdown.versions! += 5
  if (input.signature.status === 'verified') breakdown.signature = 20
  else if (input.signature.status === 'drifted') breakdown.signature = 5
  if (input.sourceUrl && input.sourceUrl.trim()) breakdown.provenance! += 5
  if (input.source !== 'template' || input.sourceUrl) breakdown.provenance! += 5
  if (input.files.length >= 1) breakdown.files! += 5
  if (input.files.length >= 2 || instructions.length >= 400) breakdown.files! += 5
  const total = Object.values(breakdown).reduce((sum, value) => sum + value, 0)
  const grade: MarketplaceScore['grade'] = total >= 85 ? 'A' : total >= 70 ? 'B' : total >= 50 ? 'C' : total >= 30 ? 'D' : 'F'
  return { total: Math.min(100, Math.max(0, total)), max: 100, grade, breakdown }
}

function versionFromString(value: unknown, fallback: string): MarketplaceVersion {
  if (typeof value === 'string' && value.trim()) {
    return { version: value.trim(), createdAt: null, digest: null, chars: null, notes: null }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>
    const version = typeof record.version === 'string'
      ? record.version.trim()
      : typeof record.versionId === 'string'
        ? record.versionId.trim()
        : fallback
    return {
      version,
      createdAt: typeof record.createdAt === 'string' ? record.createdAt : null,
      digest: typeof record.digest === 'string' ? record.digest : typeof record.contentHash === 'string' ? record.contentHash : null,
      chars: typeof record.chars === 'number' ? record.chars : null,
      notes: typeof record.notes === 'string' ? record.notes : typeof record.reason === 'string' ? record.reason : null,
    }
  }
  return { version: fallback, createdAt: null, digest: null, chars: null, notes: null }
}

function signatureFromPin(
  pin: SkillPinRecord | undefined,
  driftStatus: 'verified' | 'drifted' | 'missing' | undefined,
  currentVersion: string | null,
): MarketplaceSignature {
  if (!pin) {
    return { signed: false, status: 'unsigned', keyId: null, publisher: null, pinnedVersion: null, currentVersion }
  }
  return {
    signed: true,
    status: driftStatus ?? 'verified',
    keyId: pin.keyId,
    publisher: pin.publisher,
    pinnedVersion: pin.version,
    currentVersion,
  }
}

function buildEntry(input: {
  id: string
  slug: string
  name: string
  description: string
  instructions: string
  version: string
  versions: MarketplaceVersion[]
  source: MarketplaceEntry['source']
  sourceUrl: string | null
  installed: boolean
  installable: boolean
  uninstallable: boolean
  signature: MarketplaceSignature
  files: string[]
}): MarketplaceEntry {
  const previewLimit = 800
  const preview = input.instructions.length > previewLimit
    ? `${input.instructions.slice(0, previewLimit)}\n...`
    : input.instructions
  return {
    ...input,
    preview,
    instructionsLength: input.instructions.length,
    score: scoreMarketplaceEntry({
      name: input.name,
      description: input.description,
      instructions: input.instructions,
      version: input.version,
      versions: input.versions,
      signature: input.signature,
      sourceUrl: input.sourceUrl,
      source: input.source.kind,
      files: input.files,
    }),
  }
}

function parseFrontmatter(markdown: string): { name: string; description: string } {
  if (!markdown.startsWith('---\n')) return { name: '', description: '' }
  const end = markdown.indexOf('\n---', 4)
  if (end < 0) return { name: '', description: '' }
  const header = markdown.slice(4, end)
  const fields: Record<string, string> = {}
  for (const line of header.split('\n')) {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!match) continue
    let value = match[2]!.trim()
    if (value.startsWith('"') && value.endsWith('"')) {
      try {
        value = JSON.parse(value) as string
      } catch {
        value = value.slice(1, -1)
      }
    }
    fields[match[1]!] = value
  }
  return { name: fields.name ?? '', description: fields.description ?? '' }
}

function readLocalItem(raw: unknown, fallbackSlug: string): LocalCatalogItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const item = raw as LocalCatalogItem
  if (typeof item.name !== 'string' || !item.name.trim()) return null
  const slug = typeof item.slug === 'string' && item.slug.trim() ? slugify(item.slug, fallbackSlug) : slugify(item.name, fallbackSlug)
  return { ...item, slug }
}

async function readLocalCatalog(dir: string): Promise<Array<{ item: LocalCatalogItem; files: string[] }>> {
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return []
  }
  names.sort()
  const found: Array<{ item: LocalCatalogItem; files: string[] }> = []
  for (const name of names) {
    if (name.startsWith('.')) continue
    const full = join(dir, name)
    const info = await stat(full).catch(() => null)
    if (!info) continue
    if (info.isDirectory()) {
      const skillFile = join(full, 'SKILL.md')
      const markdown = await readFile(skillFile, 'utf8').catch(() => null)
      if (markdown === null) continue
      const meta = parseFrontmatter(markdown)
      const item: LocalCatalogItem = {
        slug: name,
        name: meta.name || name,
        description: meta.description || '',
        instructions: markdown,
        version: 'v1',
      }
      found.push({ item, files: ['SKILL.md'] })
      continue
    }
    if (!name.endsWith('.json')) continue
    const raw = await readFile(full, 'utf8').catch(() => null)
    if (raw === null) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(raw) as unknown
    } catch {
      continue
    }
    const candidates: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { skills?: unknown }).skills)
        ? ((parsed as { skills: unknown[] }).skills)
        : [parsed]
    for (const candidate of candidates) {
      const item = readLocalItem(candidate, name.replace(/\.json$/, ''))
      if (!item) continue
      const files = item.files && typeof item.files === 'object' && !Array.isArray(item.files)
        ? Object.keys(item.files as Record<string, unknown>).sort()
        : ['SKILL.md']
      found.push({ item, files })
    }
  }
  return found
}

function sourceKindLabel(kind: MarketplaceSourceKind): string {
  switch (kind) {
    case 'installed':
      return 'Installed'
    case 'template':
      return 'Template'
    case 'local':
      return 'Local catalog'
    case 'repo':
      return 'Repository'
    case 'url':
      return 'URL'
  }
}

function mapSourceKind(kind: SourceRecord['kind']): 'repo' | 'url' | null {
  if (kind === 'github' || kind === 'git') return 'repo'
  if (kind === 'url' || kind === 'skills-sh') return 'url'
  return null
}

function versionListForInstalled(versions: SkillVersionRecord[]): MarketplaceVersion[] {
  return versions
    .slice()
    .sort((a, b) => a.version - b.version)
    .map((version) => ({
      version: version.versionId || `v${version.version}`,
      createdAt: version.createdAt,
      digest: version.contentHash,
      chars: version.chars,
      notes: version.reason,
    }))
}

export async function listMarketplace(input: {
  skills: SkillStore
  sources: SourceStore
  provenance: SkillProvenanceStore
  homeDir: string
}): Promise<MarketplaceCatalog> {
  const { skills, sources, provenance, homeDir } = input
  const [installedSkills, pins, drift, sourceRecords] = await Promise.all([
    skills.list(),
    provenance.listPins(),
    provenance.checkInstalledDrift(skills),
    sources.list(),
  ])
  const pinBySlug = new Map(pins.map((pin) => [pin.slug, pin]))
  const driftBySlug = new Map(drift.entries.map((entry) => [entry.slug, entry.status]))
  const installedSlugs = new Set(installedSkills.map((skill) => skill.slug))
  const entries: MarketplaceEntry[] = []

  for (const skill of installedSkills) {
    const [record, versions] = await Promise.all([skills.read(skill.slug), skills.listVersions(skill.slug)])
    const instructions = record?.instructions ?? ''
    const currentVersion = skill.latestVersion ?? (versions.at(-1)?.versionId ?? 'v1')
    const pin = pinBySlug.get(skill.slug)
    const driftStatus = driftBySlug.get(skill.slug)
    entries.push(buildEntry({
      id: `installed:${skill.slug}`,
      slug: skill.slug,
      name: skill.name,
      description: skill.description,
      instructions,
      version: currentVersion,
      versions: versionListForInstalled(versions),
      source: {
        kind: 'installed',
        id: 'installed',
        label: sourceKindLabel('installed'),
        url: skill.sourceUrl ?? null,
      },
      sourceUrl: skill.sourceUrl ?? null,
      installed: true,
      installable: false,
      uninstallable: true,
      signature: signatureFromPin(pin, driftStatus, currentVersion),
      files: skill.files,
    }))
  }

  for (const playbook of PLAYBOOKS) {
    const slug = playbookSkillName(playbook.id)
    const instructions = playbookSkillMarkdown(playbook)
    const installed = installedSlugs.has(slug)
    entries.push(buildEntry({
      id: `template:${playbook.id}`,
      slug,
      name: slug,
      description: oneLine(playbook.goal),
      instructions,
      version: 'v1',
      versions: [{ version: 'v1', createdAt: null, digest: null, chars: instructions.length, notes: `Playbook ${playbook.id}` }],
      source: {
        kind: 'template',
        id: 'templates',
        label: sourceKindLabel('template'),
        url: `agentenv://playbooks/${playbook.id}`,
      },
      sourceUrl: `agentenv://playbooks/${playbook.id}`,
      installed,
      installable: !installed,
      uninstallable: installed,
      signature: normalizeSignature(null, 'v1'),
      files: ['SKILL.md'],
    }))
  }

  const localDir = localCatalogDir(homeDir)
  const localItems = await readLocalCatalog(localDir)
  for (const { item, files } of localItems) {
    const slug = typeof item.slug === 'string' ? slugify(item.slug, 'skill') : slugify(String(item.name), 'skill')
    const instructions = typeof item.instructions === 'string'
      ? item.instructions
      : typeof item.content === 'string'
        ? item.content
        : ''
    const version = typeof item.version === 'string' && item.version.trim() ? item.version.trim() : 'v1'
    const rawVersions = Array.isArray(item.versions) ? item.versions : []
    const versions = rawVersions.length > 0
      ? rawVersions.map((value) => versionFromString(value, version))
      : [versionFromString(version, version)]
    const url = typeof item.sourceUrl === 'string' ? item.sourceUrl : typeof item.url === 'string' ? item.url : null
    const installed = installedSlugs.has(slug)
    entries.push(buildEntry({
      id: `local:${slug}`,
      slug,
      name: String(item.name),
      description: typeof item.description === 'string' ? item.description : '',
      instructions,
      version,
      versions,
      source: { kind: 'local', id: 'local', label: sourceKindLabel('local'), url: localDir },
      sourceUrl: url,
      installed,
      installable: Boolean(instructions.trim()) && !installed,
      uninstallable: installed,
      signature: normalizeSignature(item.signature, version),
      files,
    }))
  }

  for (const source of sourceRecords) {
    const kind = mapSourceKind(source.kind)
    if (!kind) continue
    const cached = await sources.readCatalog(source.id)
    if (!cached) continue
    const usedIds = new Set<string>()
    for (const rawEntry of cached.entries as CatalogEntryLike[]) {
      if (typeof rawEntry?.name !== 'string' || !rawEntry.name.trim()) continue
      const baseSlug = slugify(rawEntry.name, 'skill')
      let slug = baseSlug
      let suffix = 2
      while (usedIds.has(slug)) {
        slug = `${baseSlug}-${suffix}`
        suffix += 1
      }
      usedIds.add(slug)
      const instructions = typeof rawEntry.instructions === 'string' ? rawEntry.instructions : ''
      const version = source.ref?.trim() || 'v1'
      const installed = installedSlugs.has(slug)
      const url = typeof rawEntry.url === 'string' ? rawEntry.url : source.target
      entries.push(buildEntry({
        id: `source:${source.id}:${slug}`,
        slug,
        name: rawEntry.name,
        description: typeof rawEntry.description === 'string' ? rawEntry.description : '',
        instructions,
        version,
        versions: [{ version, createdAt: source.lastSyncAt, digest: null, chars: instructions.length || null, notes: source.label }],
        source: { kind, id: source.id, label: source.label, url },
        sourceUrl: url,
        installed,
        installable: Boolean(instructions.trim()) && !installed,
        uninstallable: installed,
        signature: normalizeSignature((rawEntry as unknown as { signature?: unknown }).signature, version),
        files: instructions ? ['SKILL.md'] : [],
      }))
    }
  }

  entries.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  const sourceSummaries: MarketplaceSourceSummary[] = [
    {
      id: 'local',
      kind: 'local',
      label: 'Local skill catalog',
      target: localDir,
      builtin: true,
      lastSyncAt: null,
      lastError: null,
      entryCount: localItems.length,
    },
    ...sourceRecords
      .filter((source) => mapSourceKind(source.kind) !== null)
      .map((source) => {
        const kind = mapSourceKind(source.kind)!
        return {
          id: source.id,
          kind,
          label: source.label,
          target: source.target,
          builtin: source.builtin,
          lastSyncAt: source.lastSyncAt,
          lastError: source.lastError,
          entryCount: entries.filter((entry) => entry.source.id === source.id && entry.source.kind !== 'installed' && entry.source.kind !== 'template' && entry.source.kind !== 'local').length,
        }
      }),
  ]
  const counts = {
    total: entries.length,
    installed: entries.filter((entry) => entry.installed).length,
    templates: entries.filter((entry) => entry.source.kind === 'template').length,
    local: entries.filter((entry) => entry.source.kind === 'local').length,
    repo: entries.filter((entry) => entry.source.kind === 'repo').length,
    url: entries.filter((entry) => entry.source.kind === 'url').length,
    signed: entries.filter((entry) => entry.signature.signed).length,
  }
  return { ok: true, entries, sources: sourceSummaries, counts, scoreMax: 100 }
}

export function publicMarketplaceEntry(
  entry: MarketplaceEntry,
  includeInstructions = false,
): Omit<MarketplaceEntry, 'instructions'> & { instructions?: string } {
  if (includeInstructions) return { ...entry }
  const { instructions: _instructions, ...rest } = entry
  return rest
}

export async function installMarketplaceEntry(input: {
  id: string
  skills: SkillStore
  sources: SourceStore
  provenance: SkillProvenanceStore
  homeDir: string
  author: string
}): Promise<{ ok: true; created: boolean; alreadyInstalled: boolean; slug: string; version: string | null }> {
  const catalog = await listMarketplace(input)
  const entry = catalog.entries.find((item) => item.id === input.id) ?? catalog.entries.find((item) => item.slug === input.id)
  if (!entry) throw new MarketplaceError('marketplace-entry-not-found', 404)
  if (entry.installed) {
    return { ok: true, created: false, alreadyInstalled: true, slug: entry.slug, version: entry.version }
  }
  if (!entry.installable || !entry.instructions.trim()) {
    throw new MarketplaceError('marketplace-entry-has-no-installable-content', 400)
  }
  const existing = await input.skills.read(entry.slug)
  if (existing) {
    return { ok: true, created: false, alreadyInstalled: true, slug: entry.slug, version: existing.latestVersion ?? entry.version }
  }
  if (entry.source.kind === 'template' && !playbookById(entry.id.slice('template:'.length))) {
    throw new MarketplaceError('marketplace-template-not-found', 404)
  }
  const saved = await input.skills.save({
    name: entry.name,
    slug: entry.slug,
    description: entry.description || entry.name,
    instructions: entry.instructions,
    overwrite: true,
    author: input.author,
    source: `marketplace:${entry.source.kind}:${entry.source.id}`,
    sourceUrl: entry.sourceUrl ?? undefined,
    reason: `Installed from marketplace ${entry.source.kind} source ${entry.source.id}`,
  })
  return {
    ok: true,
    created: saved.created,
    alreadyInstalled: false,
    slug: saved.record.slug,
    version: saved.version?.versionId ?? entry.version,
  }
}

export async function uninstallMarketplaceEntry(input: {
  slug: string
  skills: SkillStore
}): Promise<{ ok: true; slug: string; deleted: boolean }> {
  const slug = input.slug.trim()
  if (!slug) throw new MarketplaceError('invalid-marketplace-slug', 400)
  const deleted = await input.skills.delete(slug)
  if (!deleted) throw new MarketplaceError('marketplace-skill-not-installed', 404)
  return { ok: true, slug, deleted: true }
}

export async function addMarketplaceSource(input: {
  sources: SourceStore
  kind: unknown
  label: unknown
  target: unknown
  path?: unknown
  ref?: unknown
}): Promise<{ ok: true; source: SourceRecord }> {
  const allowed = new Set(['github', 'git', 'url', 'skills-sh'])
  const kind = typeof input.kind === 'string' ? input.kind : ''
  if (!allowed.has(kind)) throw new MarketplaceError('invalid-marketplace-source-kind', 400)
  const label = typeof input.label === 'string' ? input.label.trim() : ''
  const target = typeof input.target === 'string' ? input.target.trim() : ''
  if (!label || !target) throw new MarketplaceError('invalid-marketplace-source-request', 400)
  const source = await input.sources.add({
    kind: kind as 'github' | 'git' | 'url' | 'skills-sh',
    label,
    target,
    path: typeof input.path === 'string' ? input.path : undefined,
    ref: typeof input.ref === 'string' ? input.ref : undefined,
  })
  return { ok: true, source }
}
