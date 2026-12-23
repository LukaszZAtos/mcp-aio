import { createHash } from 'node:crypto'

export interface CanonicalVersionParts {
  provider: string
  repository: string
  path: string
  revision: string
}

export interface SkillFrontmatterMeta {
  license: string | null
  requiredTools: string[]
  language: string | null
  publisher: string | null
  version: string | null
}

export type CatalogProvider = 'hub' | 'registry' | 'local'

export interface UnifiedCatalogInput {
  name: string
  slug?: string
  description?: string
  provider: CatalogProvider
  sourceId: string
  publisher?: string | null
  repository?: string | null
  path?: string | null
  revision?: string | null
  license?: string | null
  requiredTools?: string[]
  language?: string | null
  refreshedAt?: string | null
  url?: string
  markdown?: string
}

export interface UnifiedCatalogItem {
  name: string
  slug: string
  description: string
  provider: CatalogProvider
  sourceId: string
  publisher: string
  repository: string
  path: string
  revision: string
  versionKey: string
  license: string
  missingLicense: boolean
  requiredTools: string[]
  language: string
  refreshedAt: string
  url?: string
  mirrors?: Array<{ provider: CatalogProvider; sourceId: string; url?: string }>
}

export interface NameCollision {
  name: string
  publishers: string[]
  versionKeys: string[]
  paths: string[]
}

export interface UnifiedCatalogResult {
  query: string
  total: number
  coverage: 'complete' | 'partial'
  items: UnifiedCatalogItem[]
  nameCollisions: NameCollision[]
  unavailable: Array<{ provider: string; sourceId?: string; reason: string }>
  filtersApplied: Record<string, string>
}

export interface SkillDiffPreview {
  changed: boolean
  addedLines: number
  removedLines: number
  unchangedLines: number
  hunks: Array<{ type: 'add' | 'remove' | 'context'; line: string }>
  truncated: boolean
  metadataDelta: {
    licenseBefore: string | null
    licenseAfter: string | null
    publisherBefore: string | null
    publisherAfter: string | null
    publisherChanged: boolean
    toolsAdded: string[]
    toolsRemoved: string[]
    contentSha256Before: string
    contentSha256After: string
  }
}

const MAX_DIFF_HUNKS = 200
const MAX_FRONTMATTER_BYTES = 16_384

export function buildCanonicalVersionKey(parts: CanonicalVersionParts): string {
  const provider = (parts.provider || 'local').trim().toLowerCase()
  const repository = (parts.repository || 'default').trim().toLowerCase()
  const path = (parts.path || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/|\/)+/, '')
    .replace(/\/+/g, '/') || 'SKILL.md'
  const revision = (parts.revision || '').trim() || 'unpinned'
  return `${provider}:${repository}:${path}@${revision}`
}

function unquote(value: string): string {
  const trimmed = value.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

function parseInlineList(value: string): string[] {
  const trimmed = value.trim()
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return []
  return trimmed
    .slice(1, -1)
    .split(',')
    .map((item) => unquote(item))
    .filter(Boolean)
}

/**
 * Lightweight, safe YAML frontmatter metadata parser (no eval, bounded size).
 */
export function parseSkillFrontmatterMeta(markdown: string): SkillFrontmatterMeta {
  const empty: SkillFrontmatterMeta = {
    license: null,
    requiredTools: [],
    language: null,
    publisher: null,
    version: null,
  }
  if (!markdown || !markdown.startsWith('---')) return empty
  const match = markdown.slice(0, MAX_FRONTMATTER_BYTES).match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!match) return empty
  const lines = match[1]!.split(/\r?\n/)

  let license: string | null = null
  let language: string | null = null
  let publisher: string | null = null
  let version: string | null = null
  const requiredTools: string[] = []
  let activeList: 'tools' | null = null

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    if (activeList === 'tools' && trimmed.startsWith('-')) {
      const item = unquote(trimmed.slice(1))
      if (item && !requiredTools.includes(item)) requiredTools.push(item)
      continue
    }

    const colon = rawLine.indexOf(':')
    if (colon <= 0) {
      activeList = null
      continue
    }
    const key = rawLine.slice(0, colon).trim().toLowerCase()
    const rawVal = rawLine.slice(colon + 1).trim()
    activeList = null

    if (key === 'license' && rawVal) {
      license = unquote(rawVal) || null
    } else if ((key === 'language' || key === 'lang') && rawVal) {
      language = unquote(rawVal) || null
    } else if ((key === 'publisher' || key === 'author') && rawVal) {
      publisher = unquote(rawVal) || null
    } else if (key === 'version' && rawVal) {
      version = unquote(rawVal) || null
    } else if (key === 'required_tools' || key === 'requiredtools' || key === 'tools') {
      if (!rawVal) {
        activeList = 'tools'
      } else if (rawVal.startsWith('[')) {
        for (const item of parseInlineList(rawVal)) {
          if (!requiredTools.includes(item)) requiredTools.push(item)
        }
      } else {
        for (const item of rawVal.split(',').map(unquote).filter(Boolean)) {
          if (!requiredTools.includes(item)) requiredTools.push(item)
        }
      }
    }
  }

  return { license, requiredTools, language, publisher, version }
}

function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'skill'
}

function normalizeInput(input: UnifiedCatalogInput): UnifiedCatalogItem {
  const fm = input.markdown ? parseSkillFrontmatterMeta(input.markdown) : null
  const publisher = (input.publisher || fm?.publisher || 'unknown').trim() || 'unknown'
  const repository = (input.repository || input.sourceId || input.provider).trim() || input.provider
  const path = (input.path || slugifyName(input.name)).trim()
  const revision = (input.revision || fm?.version || 'unpinned').trim() || 'unpinned'
  const rawLicense = (input.license ?? fm?.license ?? '').trim()
  const missingLicense = !rawLicense || rawLicense.toLowerCase() === 'unknown'
  const license = missingLicense ? 'unknown' : rawLicense
  const requiredTools = Array.from(
    new Set([...(input.requiredTools ?? []), ...(fm?.requiredTools ?? [])].map((t) => t.trim()).filter(Boolean)),
  )
  const language = (input.language || fm?.language || 'unknown').trim() || 'unknown'
  const versionKey = buildCanonicalVersionKey({
    provider: input.provider,
    repository,
    path,
    revision,
  })
  return {
    name: input.name.trim(),
    slug: (input.slug || slugifyName(input.name)).trim(),
    description: (input.description ?? '').trim().slice(0, 512),
    provider: input.provider,
    sourceId: input.sourceId,
    publisher,
    repository,
    path,
    revision,
    versionKey,
    license,
    missingLicense,
    requiredTools,
    language,
    refreshedAt: input.refreshedAt || new Date().toISOString(),
    ...(input.url ? { url: input.url } : {}),
  }
}

export async function searchUnifiedCatalog(opts: {
  query?: string
  license?: string
  language?: string
  publisher?: string
  requiredTool?: string
  provider?: CatalogProvider
  limit?: number
  hubSkills?: () => Promise<UnifiedCatalogInput[]>
  registrySources?: () => Promise<UnifiedCatalogInput[]>
  localSkills?: () => Promise<UnifiedCatalogInput[]>
}): Promise<UnifiedCatalogResult> {
  const query = (opts.query ?? '').trim()
  const limit = Math.max(1, Math.min(opts.limit ?? 50, 200))
  const filtersApplied: Record<string, string> = {}
  if (query) filtersApplied.query = query
  if (opts.license?.trim()) filtersApplied.license = opts.license.trim()
  if (opts.language?.trim()) filtersApplied.language = opts.language.trim()
  if (opts.publisher?.trim()) filtersApplied.publisher = opts.publisher.trim()
  if (opts.requiredTool?.trim()) filtersApplied.requiredTool = opts.requiredTool.trim()
  if (opts.provider) filtersApplied.provider = opts.provider

  const tasks: Array<{ provider: CatalogProvider; run: () => Promise<UnifiedCatalogInput[]> }> = []
  if ((!opts.provider || opts.provider === 'hub') && opts.hubSkills) {
    tasks.push({ provider: 'hub', run: opts.hubSkills })
  }
  if ((!opts.provider || opts.provider === 'registry') && opts.registrySources) {
    tasks.push({ provider: 'registry', run: opts.registrySources })
  }
  if ((!opts.provider || opts.provider === 'local') && opts.localSkills) {
    tasks.push({ provider: 'local', run: opts.localSkills })
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.run()))
  const unavailable: Array<{ provider: string; sourceId?: string; reason: string }> = []
  const byVersionKey = new Map<string, UnifiedCatalogItem>()

  for (let i = 0; i < settled.length; i++) {
    const provider = tasks[i]!.provider
    const res = settled[i]!
    if (res.status === 'rejected') {
      const msg = res.reason instanceof Error ? res.reason.message : 'Provider unavailable'
      unavailable.push({ provider, reason: msg.slice(0, 160) })
      continue
    }
    for (const raw of res.value) {
      if (!raw || typeof raw.name !== 'string' || !raw.name.trim()) continue
      const item = normalizeInput(raw)
      const existing = byVersionKey.get(item.versionKey)
      if (!existing) {
        byVersionKey.set(item.versionKey, item)
      } else {
        existing.mirrors = existing.mirrors ?? []
        existing.mirrors.push({
          provider: item.provider,
          sourceId: item.sourceId,
          ...(item.url ? { url: item.url } : {}),
        })
      }
    }
  }

  const qLower = query.toLowerCase()
  const licLower = opts.license?.trim().toLowerCase() ?? ''
  const langLower = opts.language?.trim().toLowerCase() ?? ''
  const pubLower = opts.publisher?.trim().toLowerCase() ?? ''
  const toolLower = opts.requiredTool?.trim().toLowerCase() ?? ''

  const filtered = [...byVersionKey.values()].filter((item) => {
    if (qLower) {
      const hay = `${item.name} ${item.slug} ${item.description} ${item.publisher} ${item.repository} ${item.path}`.toLowerCase()
      if (!hay.includes(qLower)) return false
    }
    if (licLower) {
      if (licLower === 'unknown') {
        if (!item.missingLicense) return false
      } else if (item.license.toLowerCase() !== licLower) {
        return false
      }
    }
    if (langLower && item.language.toLowerCase() !== langLower) return false
    if (pubLower && !item.publisher.toLowerCase().includes(pubLower)) return false
    if (toolLower && !item.requiredTools.some((t) => t.toLowerCase() === toolLower)) return false
    return true
  })

  // Detect name collisions across distinct versionKeys or publishers.
  const byName = new Map<string, UnifiedCatalogItem[]>()
  for (const item of filtered) {
    const key = item.name.toLowerCase()
    const bucket = byName.get(key)
    if (bucket) bucket.push(item)
    else byName.set(key, [item])
  }

  const nameCollisions: NameCollision[] = []
  for (const items of byName.values()) {
    const publishers = Array.from(new Set(items.map((i) => i.publisher)))
    const versionKeys = Array.from(new Set(items.map((i) => i.versionKey)))
    if (versionKeys.length > 1 || publishers.length > 1) {
      nameCollisions.push({
        name: items[0]!.name,
        publishers,
        versionKeys,
        paths: Array.from(new Set(items.map((i) => i.path))),
      })
    }
  }

  // Deterministic ordering: hub -> local -> registry, then name, then versionKey.
  const providerRank: Record<CatalogProvider, number> = { hub: 0, local: 1, registry: 2 }
  filtered.sort((a, b) => {
    const pr = providerRank[a.provider] - providerRank[b.provider]
    if (pr !== 0) return pr
    const nm = a.name.toLowerCase().localeCompare(b.name.toLowerCase())
    if (nm !== 0) return nm
    return a.versionKey.localeCompare(b.versionKey)
  })

  return {
    query,
    total: filtered.length,
    coverage: unavailable.length > 0 ? 'partial' : 'complete',
    items: filtered.slice(0, limit),
    nameCollisions,
    unavailable,
    filtersApplied,
  }
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export function previewSkillUpdateDiff(
  currentMarkdown: string,
  candidateMarkdown: string,
): SkillDiffPreview {
  const beforeLines = currentMarkdown.split(/\r?\n/)
  const afterLines = candidateMarkdown.split(/\r?\n/)
  const beforeMeta = parseSkillFrontmatterMeta(currentMarkdown)
  const afterMeta = parseSkillFrontmatterMeta(candidateMarkdown)

  const hunks: Array<{ type: 'add' | 'remove' | 'context'; line: string }> = []
  let addedLines = 0
  let removedLines = 0
  let unchangedLines = 0
  let i = 0
  let j = 0

  // Bounded linear-memory line diff with small lookahead window.
  while (i < beforeLines.length || j < afterLines.length) {
    const b = beforeLines[i]
    const a = afterLines[j]
    if (i < beforeLines.length && j < afterLines.length && b === a) {
      unchangedLines++
      if (hunks.length < MAX_DIFF_HUNKS) hunks.push({ type: 'context', line: b! })
      i++
      j++
      continue
    }
    let foundInAfter = -1
    let foundInBefore = -1
    for (let k = 1; k <= 8; k++) {
      if (foundInAfter === -1 && i < beforeLines.length && j + k < afterLines.length && beforeLines[i] === afterLines[j + k]) {
        foundInAfter = k
      }
      if (foundInBefore === -1 && j < afterLines.length && i + k < beforeLines.length && beforeLines[i + k] === afterLines[j]) {
        foundInBefore = k
      }
    }
    if (foundInAfter !== -1 && (foundInBefore === -1 || foundInAfter <= foundInBefore)) {
      for (let k = 0; k < foundInAfter; k++) {
        addedLines++
        if (hunks.length < MAX_DIFF_HUNKS) hunks.push({ type: 'add', line: afterLines[j + k]! })
      }
      j += foundInAfter
    } else if (foundInBefore !== -1) {
      for (let k = 0; k < foundInBefore; k++) {
        removedLines++
        if (hunks.length < MAX_DIFF_HUNKS) hunks.push({ type: 'remove', line: beforeLines[i + k]! })
      }
      i += foundInBefore
    } else {
      if (i < beforeLines.length) {
        removedLines++
        if (hunks.length < MAX_DIFF_HUNKS) hunks.push({ type: 'remove', line: beforeLines[i]! })
        i++
      }
      if (j < afterLines.length) {
        addedLines++
        if (hunks.length < MAX_DIFF_HUNKS) hunks.push({ type: 'add', line: afterLines[j]! })
        j++
      }
    }
  }

  const beforeTools = new Set(beforeMeta.requiredTools)
  const afterTools = new Set(afterMeta.requiredTools)
  const toolsAdded = afterMeta.requiredTools.filter((t) => !beforeTools.has(t))
  const toolsRemoved = beforeMeta.requiredTools.filter((t) => !afterTools.has(t))

  const contentSha256Before = sha256Hex(currentMarkdown)
  const contentSha256After = sha256Hex(candidateMarkdown)

  return {
    changed: contentSha256Before !== contentSha256After,
    addedLines,
    removedLines,
    unchangedLines,
    hunks,
    truncated: addedLines + removedLines + unchangedLines > MAX_DIFF_HUNKS,
    metadataDelta: {
      licenseBefore: beforeMeta.license,
      licenseAfter: afterMeta.license,
      publisherBefore: beforeMeta.publisher,
      publisherAfter: afterMeta.publisher,
      publisherChanged: (beforeMeta.publisher ?? null) !== (afterMeta.publisher ?? null),
      toolsAdded,
      toolsRemoved,
      contentSha256Before,
      contentSha256After,
    },
  }
}
