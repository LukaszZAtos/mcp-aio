import { createHash } from 'node:crypto'
import { lstat, mkdir, readdir, rename } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

import {
  ensureDir,
  PathError,
  readTextFile,
  removeTree,
  resolveInsideReal,
  slugify,
  toPosix,
  walk,
  writeFileAtomic,
} from '../lib/fsx.js'
import { createReflectionTarget } from './reflection-write.js'
import { withLock } from '../lib/lock.js'
import { assertSkillSchemaNotNewer, STORE_SCHEMA_VERSION } from './schema.js'

/** SEP-2640 interoperability limits, mirrored from lib/skills-extension.ts. */
const SKILL_LIMIT_MAX_FILES = 512
const SKILL_LIMIT_MAX_TOTAL_BYTES = 16 * 1024 * 1024

export interface SkillMeta {
  name: string
  slug: string
  description: string
  updatedAt: string
  files: string[]
  dir: string
  /** Agent label of the latest write; null for skills written before attribution existed. */
  author: string | null
  /** Every agent label that has written this skill, oldest first. */
  authors: string[]
  /** Provenance of an imported skill, e.g. github:owner/repo/skills/pdf@main; null when written here. */
  source: string | null
  /** Link back to the folder or file the import came from. */
  sourceUrl: string | null
  /** Latest immutable snapshot number (1-based). */
  versionCount?: number
  /** Latest version identifier, e.g. "v3". */
  latestVersion?: string
}

export interface SkillRecord extends SkillMeta {
  instructions: string
}

export interface SkillVersionRecord {
  version: number
  versionId: string
  name: string
  slug: string
  description: string
  instructions: string
  author: string | null
  reason: string | null
  reflectionId: string | null
  contentHash: string
  chars: number
  createdAt: string
}

export interface SkillDiffLine {
  type: 'context' | 'add' | 'remove'
  lineNumberOld: number | null
  lineNumberNew: number | null
  text: string
}

export interface SkillDiffResult {
  slug: string
  fromVersion: string
  toVersion: string
  addedLines: number
  removedLines: number
  descriptionChanged: boolean
  fromDescription: string
  toDescription: string
  lines: SkillDiffLine[]
}

/** Frontmatter as a flat key/value map, plus the body. Shared with the importers. */
export function splitFrontmatter(raw: string): {
  data: Record<string, string>
  body: string
} {
  return parseFrontmatter(raw)
}

function parseFrontmatter(raw: string): {
  data: Record<string, string>
  body: string
} {
  if (!raw.startsWith('---\n') && !raw.startsWith('---\r\n')) return { data: {}, body: raw }
  const end = raw.indexOf('\n---', 3)
  if (end === -1) return { data: {}, body: raw }
  const header = raw.slice(3, end)
  const body = raw.slice(end + 4).replace(/^\r?\n/, '')
  const data: Record<string, string> = {}
  for (const line of header.split(/\r?\n/)) {
    const at = line.indexOf(':')
    if (at <= 0) continue
    data[line.slice(0, at).trim()] = line.slice(at + 1).trim()
  }
  return { data, body }
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function authorsFrom(value: string | undefined, fallback: string | null): string[] {
  const seen = new Set<string>()
  for (const item of (value ?? '').split(',')) {
    const clean = item.trim()
    if (clean) seen.add(clean)
  }
  if (fallback) seen.add(fallback)
  return [...seen]
}

function hashSkillContent(description: string, instructions: string): string {
  return createHash('sha256').update(`${description}\n---\n${instructions}`).digest('hex').slice(0, 16)
}

function computeLineDiff(oldText: string, newText: string): { added: number; removed: number; lines: SkillDiffLine[] } {
  const a = oldText.split('\n')
  const b = newText.split('\n')
  const n = a.length
  const m = b.length
  // Bounded Myers/LCS matrix for readable skill diffs (cap at 800 lines for O(N*M) safety)
  if (n * m > 640_000) {
    const lines: SkillDiffLine[] = [
      ...a.slice(0, 200).map((text, idx) => ({
        type: 'remove' as const,
        lineNumberOld: idx + 1,
        lineNumberNew: null,
        text,
      })),
      ...b.slice(0, 200).map((text, idx) => ({
        type: 'add' as const,
        lineNumberOld: null,
        lineNumberNew: idx + 1,
        text,
      })),
    ]
    return { added: b.length, removed: a.length, lines }
  }
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
    }
  }
  const lines: SkillDiffLine[] = []
  let i = 0
  let j = 0
  let added = 0
  let removed = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      lines.push({
        type: 'context',
        lineNumberOld: i + 1,
        lineNumberNew: j + 1,
        text: a[i]!,
      })
      i += 1
      j += 1
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      lines.push({
        type: 'remove',
        lineNumberOld: i + 1,
        lineNumberNew: null,
        text: a[i]!,
      })
      removed += 1
      i += 1
    } else {
      lines.push({
        type: 'add',
        lineNumberOld: null,
        lineNumberNew: j + 1,
        text: b[j]!,
      })
      added += 1
      j += 1
    }
  }
  while (i < n) {
    lines.push({
      type: 'remove',
      lineNumberOld: i + 1,
      lineNumberNew: null,
      text: a[i]!,
    })
    removed += 1
    i += 1
  }
  while (j < m) {
    lines.push({
      type: 'add',
      lineNumberOld: null,
      lineNumberNew: j + 1,
      text: b[j]!,
    })
    added += 1
    j += 1
  }
  return { added, removed, lines }
}

/**
 * A skill is a folder with a SKILL.md (YAML frontmatter + instructions) and
 * optional extra files. Immutable version snapshots live in .versions/<slug>/
 * so workspace file listings inside each skill folder stay clean.
 */
export class SkillStore {
  private readonly dir: string

  constructor(dir: string) {
    this.dir = dir
  }

  async init(): Promise<void> {
    await ensureDir(this.dir)
  }

  private versionsDirFor(slug: string): string {
    return join(this.dir, '.versions', slug)
  }

  private async loadVersionFiles(slug: string): Promise<SkillVersionRecord[]> {
    const vDir = this.versionsDirFor(slug)
    let names: string[]
    try {
      names = await readdir(vDir)
    } catch {
      return []
    }
    const items: SkillVersionRecord[] = []
    for (const file of names) {
      if (!file.endsWith('.json')) continue
      const raw = await readTextFile(join(vDir, file))
      if (!raw) continue
      try {
        const parsed = JSON.parse(raw) as Partial<SkillVersionRecord>
        if (
          typeof parsed.version === 'number' &&
          typeof parsed.versionId === 'string' &&
          typeof parsed.instructions === 'string'
        ) {
          items.push({
            version: parsed.version,
            versionId: parsed.versionId,
            name: parsed.name ?? slug,
            slug: parsed.slug ?? slug,
            description: parsed.description ?? '',
            instructions: parsed.instructions,
            author: parsed.author ?? null,
            reason: parsed.reason ?? null,
            reflectionId: parsed.reflectionId ?? null,
            contentHash: parsed.contentHash ?? hashSkillContent(parsed.description ?? '', parsed.instructions),
            chars: parsed.chars ?? parsed.instructions.length,
            createdAt: parsed.createdAt ?? new Date(0).toISOString(),
          })
        }
      } catch {
        // Ignore malformed snapshot file
      }
    }
    return items.sort((a, b) => a.version - b.version)
  }

  private async ensureBaselineSnapshot(record: SkillRecord, persist = true): Promise<SkillVersionRecord[]> {
    const existing = await this.loadVersionFiles(record.slug)
    if (existing.length > 0) return existing
    const vDir = this.versionsDirFor(record.slug)
    const snap: SkillVersionRecord = {
      version: 1,
      versionId: 'v1',
      name: record.name,
      slug: record.slug,
      description: record.description,
      instructions: record.instructions,
      author: record.author,
      reason: record.source ? `Imported from source ${record.source}` : 'Initial version',
      reflectionId: null,
      contentHash: hashSkillContent(record.description, record.instructions),
      chars: record.instructions.length,
      createdAt: record.updatedAt || new Date().toISOString(),
    }
    if (!persist) return [snap]
    await ensureDir(vDir)
    await writeFileAtomic(join(vDir, 'v0001.json'), `${JSON.stringify(snap, null, 2)}\n`)
    return [snap]
  }

  private async *headers() {
    await this.init()
    let names: string[]
    try {
      names = (await readdir(this.dir, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
        .map((entry) => entry.name)
    } catch {
      return
    }
    for (const slug of names) {
      const raw = await readTextFile(join(this.dir, slug, 'SKILL.md'))
      if (raw === null) continue
      assertSkillSchemaNotNewer(raw, join('skills', slug, 'SKILL.md'))
      const { data } = parseFrontmatter(raw)
      yield { slug, data }
    }
  }

  /** Dashboard summaries need no file tree or historical instructions. */
  async overview(): Promise<Pick<SkillMeta, 'slug' | 'name' | 'description'>[]> {
    const rows = []
    for await (const { slug, data } of this.headers()) {
      rows.push({ slug, name: data.name || slug, description: data.description || '' })
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name))
  }

  async list(): Promise<SkillMeta[]> {
    const skills: SkillMeta[] = []
    for await (const { slug, data } of this.headers()) {
      const entries = await walk(join(this.dir, slug), {
        limit: 2048,
        depth: 8,
      })
      const author = data.author ? oneLine(data.author) : null
      const versions = await this.loadVersionFiles(slug)
      const latest = versions.at(-1)
      skills.push({
        name: data.name || slug,
        slug,
        description: data.description || '',
        updatedAt: data.updated || '',
        files: entries.filter((entry) => entry.type === 'file').map((entry) => entry.path),
        dir: join(this.dir, slug),
        author,
        authors: authorsFrom(data.authors, author),
        source: data.source ? oneLine(data.source) : null,
        sourceUrl: data.source_url ? oneLine(data.source_url) : null,
        versionCount: Math.max(1, versions.length),
        latestVersion: latest?.versionId ?? 'v1',
      })
    }
    return skills.sort((a, b) => a.name.localeCompare(b.name))
  }

  async validateSnapshotSlug(slug: string): Promise<void> {
    if (!slug || slug.startsWith('.') || /[\\/\0]/.test(slug)) throw new PathError('invalid_snapshot_skill_slug')
    const entry = await lstat(join(this.dir, slug)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
      return null
    })
    if (entry && !entry.isDirectory()) throw new PathError('invalid_snapshot_skill_directory')
  }

  async read(name: string, exactOnly = false): Promise<SkillRecord | null> {
    const slug = slugify(name, 'skill')
    const exact = name && !name.startsWith('.') && !/[\\/\0]/.test(name)
    const candidates = [...new Set(exact ? (exactOnly ? [name] : [name, slug]) : [slug])]
      .filter(dirSlug => !dirSlug.startsWith('.'))
      .map(dirSlug => ({ dirSlug, file: join(this.dir, dirSlug, 'SKILL.md') }))
    for (const candidate of candidates) {
      const raw = await readTextFile(candidate.file)
      if (raw === null) continue
      assertSkillSchemaNotNewer(raw, join('skills', candidate.dirSlug, 'SKILL.md'))
      const { data, body } = parseFrontmatter(raw)
      const entries = await walk(join(this.dir, candidate.dirSlug), {
        limit: 2048,
        depth: 8,
      })
      const author = data.author ? oneLine(data.author) : null
      const versions = await this.loadVersionFiles(candidate.dirSlug)
      const latest = versions.at(-1)
      return {
        name: data.name || candidate.dirSlug,
        slug: candidate.dirSlug,
        description: data.description || '',
        updatedAt: data.updated || '',
        instructions: body,
        files: entries.filter((entry) => entry.type === 'file').map((entry) => entry.path),
        dir: join(this.dir, candidate.dirSlug),
        author,
        authors: authorsFrom(data.authors, author),
        source: data.source ? oneLine(data.source) : null,
        sourceUrl: data.source_url ? oneLine(data.source_url) : null,
        versionCount: Math.max(1, versions.length),
        latestVersion: latest?.versionId ?? 'v1',
      }
    }
    return null
  }

  async save(input: {
    name: string
    /** Optional normalized slug for repository imports; must equal slugify(slug). */
    slug?: string
    description: string
    instructions: string
    files?: Record<string, string | Buffer>
    overwrite: boolean
    catalogImport?: boolean
    /** Last published content expected by a registry sync, checked under the skill lock. */
    registryBase?: { description: string; instructions: string; semver: string; authorAgentId: string } | null
    author?: string
    /** Provenance of an imported skill; kept when an existing skill has one. */
    source?: string | undefined
    sourceUrl?: string | undefined
    /** Optional reason / audit note stored with the immutable version snapshot. */
    reason?: string | undefined
    /** Optional reflection report id that motivated this skill update. */
    reflectionId?: string | undefined
    reflectionWriteId?: string
    recovery?: { targetId: string; versionId: string; contentHash: string; after?: string } | undefined
    prepareWrite?: (write: { targetId: string; before: string; after: string; versionId: string; contentHash: string }) => Promise<void>
  }, snapshotSlug?: string): Promise<{
    created: boolean
    record: SkillRecord
    version: SkillVersionRecord
  }> {
    await this.init()
    if (snapshotSlug !== undefined) await this.validateSnapshotSlug(snapshotSlug)
    const explicitSlug = input.slug?.trim().toLowerCase()
    if (explicitSlug !== undefined &&
        (!/^[a-z0-9][a-z0-9._-]*$/.test(explicitSlug) || slugify(explicitSlug, 'skill') !== explicitSlug)) {
      throw new PathError('invalid_skill_slug')
    }
    const slug = snapshotSlug ?? explicitSlug ?? slugify(input.name, 'skill')
    const attachmentEntries = Object.entries(input.files ?? {})
    const fileCount = 1 + attachmentEntries.length
    if (fileCount > SKILL_LIMIT_MAX_FILES) {
      throw new Error(`Skill "${input.name}" has ${fileCount} files, over the ${SKILL_LIMIT_MAX_FILES}-file limit. Nothing was saved.`)
    }
    let totalBytes = Buffer.byteLength(input.instructions, 'utf8')
    for (const [, content] of attachmentEntries) {
      totalBytes += typeof content === 'string' ? Buffer.byteLength(content, 'utf8') : content.byteLength
    }
    if (totalBytes > SKILL_LIMIT_MAX_TOTAL_BYTES) {
      throw new Error(`Skill "${input.name}" is too large (${totalBytes} bytes, over the 16 MiB limit). Nothing was saved.`)
    }
    const author = input.author?.trim() || null
    return withLock(join(this.dir, '.locks'), `skill-${slug}`, async () => {
      const existing = await this.read(slug, true)
      if (input.recovery && existing && input.recovery.targetId === slug) {
        const recovery = input.recovery
        const version = (await this.loadVersionFiles(slug)).find(v =>
          v.versionId === recovery.versionId && v.contentHash === recovery.contentHash)
        if (version) return { created: false, record: existing, version }
      }
      if (existing && input.registryBase !== undefined) {
        const base = input.registryBase
        const version = (await this.loadVersionFiles(slug)).at(-1)
        const synced = version?.reason?.startsWith('Synced from MCP Universal Registry (')
        const dependency = version?.reason?.startsWith('Auto-installed transitive dependency for ')
        const managed = version && (synced || dependency) && !existing.source && !existing.sourceUrl &&
          existing.name === input.name &&
          version.contentHash === hashSkillContent(existing.description, existing.instructions.trim())
        // A retry can arrive after the skill was written but before registry persistence.
        if (managed && synced && existing.author === author && existing.description === oneLine(input.description) &&
            existing.instructions.trim() === input.instructions.trim()) {
          return { created: false, record: existing, version }
        }
        if (!managed || !base || existing.author !== base.authorAgentId ||
            existing.instructions.trim() !== base.instructions.trim() ||
            existing.description !== oneLine(dependency ? base.description : `[Universal Registry ${base.semver}] ${base.description}`)) {
          throw new Error(`Registry sync conflict: local skill "${slug}" differs from the last published revision.`)
        }
      }
      // Compare under the write lock so simultaneous retries preserve the approval timestamp.
      if (existing && input.catalogImport && !input.files && !snapshotSlug &&
          existing.source === input.source && existing.sourceUrl === input.sourceUrl &&
          existing.name === oneLine(input.name) && existing.description === oneLine(input.description) &&
          existing.instructions.trim() === input.instructions.trim()) {
        const version = (await this.loadVersionFiles(slug)).at(-1)
        if (version && version.contentHash === hashSkillContent(existing.description, input.instructions.trim())) {
          return { created: false, record: existing, version }
        }
      }
      if (existing && !input.overwrite) {
        throw new Error(`A skill named "${input.name}" already exists. Pass overwrite: true to replace it.`)
      }
      // Validate the entire attachment batch before changing the live skill or its history.
      const dir = resolve(this.dir, slug)
      const attachments = new Map<string, string | Buffer>()
      const folders = new Set<string>([dir])
      for (const [relPath, content] of Object.entries(input.files ?? {})) {
        const path = await resolveInsideReal(dir, relPath)
        if (relPath.includes('SKILL.md')) throw new PathError('Extra skill files cannot overwrite SKILL.md.')
        if (folders.has(path) || attachments.has(path)) throw new PathError('Conflicting skill file paths.')
        for (let parent = dirname(path); parent !== dir; parent = dirname(parent)) {
          if (attachments.has(parent)) throw new PathError('Conflicting skill file paths.')
          folders.add(parent)
        }
        attachments.set(path, content)
      }
      for (const path of [...folders, ...attachments.keys()]) {
        const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error
          return null
        })
        if (info && !(folders.has(path) ? info.isDirectory() : info.isFile())) {
          throw new PathError('Skill file path conflicts with an existing entry.')
        }
      }
      const skillPath = join(dir, 'SKILL.md')
      const digest = (raw: string | null) => createHash('sha256').update(JSON.stringify(raw)).digest('hex')
      const before = input.prepareWrite ? digest(await readTextFile(skillPath)) : undefined
      // Only a byte-identical file from this interrupted save may skip the
      // baseline and resume at the missing immutable snapshot.
      const resumeSnapshot = existing && before && before === input.recovery?.after
      const priorVersions = existing && !resumeSnapshot
        ? await this.ensureBaselineSnapshot(existing)
        : await this.loadVersionFiles(slug)
      const updated = resumeSnapshot ? existing.updatedAt : new Date().toISOString()
      const cleanInstructions = input.instructions.trim()
      const cleanDescription = oneLine(input.description)
      const authors = authorsFrom(existing?.authors.join(', '), author ?? existing?.author ?? null)
      const source = input.source?.trim() || (snapshotSlug ? '' : existing?.source) || ''
      const sourceUrl = input.sourceUrl?.trim() || (snapshotSlug ? '' : existing?.sourceUrl) || ''
      const frontmatter = [
        '---',
        `schema_version: ${STORE_SCHEMA_VERSION}`,
        `name: ${oneLine(input.name)}`,
        `description: ${cleanDescription}`,
        `updated: ${updated}`,
        ...(author || existing?.author ? [`author: ${oneLine(author ?? existing?.author ?? '')}`] : []),
        ...(authors.length > 0 ? [`authors: ${authors.map(oneLine).join(', ')}`] : []),
        ...(source ? [`source: ${oneLine(source)}`] : []),
        ...(sourceUrl ? [`source_url: ${oneLine(sourceUrl)}`] : []),
        '---',
        '',
        cleanInstructions,
        '',
      ].join('\n')
      const nextHash = hashSkillContent(cleanDescription, cleanInstructions)
      const lastSnap = priorVersions.at(-1)
      const nextVersion = lastSnap?.contentHash === nextHash ? lastSnap.versionId : `v${(lastSnap?.version ?? 0) + 1}`
      const prepare = async () => {
        if (before && input.prepareWrite) {
          await input.prepareWrite({ targetId: slug, before, after: digest(frontmatter), versionId: nextVersion, contentHash: nextHash })
        }
      }
      if (!existing && input.reflectionWriteId) {
        await createReflectionTarget(skillPath, frontmatter, input.reflectionWriteId, !!input.recovery, prepare)
      } else {
        await prepare()
        if (!resumeSnapshot) await writeFileAtomic(skillPath, frontmatter)
      }

      for (const [path, content] of attachments) await writeFileAtomic(path, content)

      let activeSnap: SkillVersionRecord
      if (lastSnap && lastSnap.contentHash === nextHash) {
        activeSnap = lastSnap
      } else {
        const nextNum = (lastSnap?.version ?? 0) + 1
        const versionId = `v${nextNum}`
        activeSnap = {
          version: nextNum,
          versionId,
          name: oneLine(input.name),
          slug,
          description: cleanDescription,
          instructions: cleanInstructions,
          author,
          reason: input.reason?.trim() || (!existing ? 'Skill creation' : 'Instruction update'),
          reflectionId: input.reflectionId?.trim() || null,
          contentHash: nextHash,
          chars: cleanInstructions.length,
          createdAt: updated,
        }
        const vDir = this.versionsDirFor(slug)
        await ensureDir(vDir)
        const fileName = `v${String(nextNum).padStart(4, '0')}.json`
        await writeFileAtomic(join(vDir, fileName), `${JSON.stringify(activeSnap, null, 2)}\n`)
      }

      const record = await this.read(slug, true)
      if (!record) throw new Error(`Skill "${input.name}" could not be read back after writing.`)
      return { created: !existing, record, version: activeSnap }
    })
  }

  async listVersions(name: string): Promise<SkillVersionRecord[]> {
    const record = await this.read(name)
    if (!record) return []
    const versions = await this.ensureBaselineSnapshot(record)
    return [...versions].sort((a, b) => b.version - a.version)
  }

  async getVersion(name: string, versionId: string, options: { readOnly?: boolean } = {}): Promise<SkillVersionRecord | null> {
    const match = /^v?([0-9]+)$/i.exec(versionId.trim())
    if (!match) return null
    const version = Number(match[1])
    if (!Number.isSafeInteger(version) || version < 1) return null
    const record = await this.read(name)
    if (!record) return null
    const versions = await this.ensureBaselineSnapshot(record, !options.readOnly)
    return versions.find(snapshot => snapshot.version === version) ?? null
  }

  async diffVersions(name: string, fromVersionId: string, toVersionId: string): Promise<SkillDiffResult | null> {
    const fromSnap = await this.getVersion(name, fromVersionId)
    const toSnap = await this.getVersion(name, toVersionId)
    if (!fromSnap || !toSnap) return null
    const diff = computeLineDiff(fromSnap.instructions, toSnap.instructions)
    return {
      slug: fromSnap.slug,
      fromVersion: fromSnap.versionId,
      toVersion: toSnap.versionId,
      addedLines: diff.added,
      removedLines: diff.removed,
      descriptionChanged: fromSnap.description !== toSnap.description,
      fromDescription: fromSnap.description,
      toDescription: toSnap.description,
      lines: diff.lines,
    }
  }

  async rollback(
    name: string,
    targetVersionId: string,
    author?: string,
  ): Promise<{ record: SkillRecord; version: SkillVersionRecord }> {
    const current = await this.read(name)
    if (!current) throw new Error(`No skill named "${name}".`)
    const target = await this.getVersion(name, targetVersionId)
    if (!target) throw new Error(`Version "${targetVersionId}" does not exist for skill "${name}".`)
    const saved = await this.save({
      name: current.name,
      description: target.description,
      instructions: target.instructions,
      overwrite: true,
      author: author ?? 'operator-rollback',
      reason: `Restore version ${target.versionId}`,
    })
    return { record: saved.record, version: saved.version }
  }

  // Checkpoints contain the active instructions only. Keep the displaced
  // directory and immutable versions outside discovery for manual recovery.
  async archiveForRestore(slug: string, backupId: string): Promise<void> {
    if (!/^snap_[a-z0-9_]+$/i.test(backupId)) throw new Error('invalid_snapshot_backup_id')
    await this.validateSnapshotSlug(slug)
    await withLock(join(this.dir, '.locks'), `skill-${slugify(slug, 'skill')}`, async () => {
      const archive = await resolveInsideReal(this.dir, join('.restore-archive', backupId, slug))
      await mkdir(archive, { recursive: true, mode: 0o700 })
      await rename(join(this.dir, slug), join(archive, 'files'))
      try {
        await rename(this.versionsDirFor(slug), join(archive, 'versions'))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
        await rename(join(archive, 'files'), join(this.dir, slug))
        throw error
      }
    })
  }

  async delete(name: string): Promise<boolean> {
    const record = await this.read(name)
    if (!record) return false
    return withLock(join(this.dir, '.locks'), `skill-${slugify(record.slug, 'skill')}`, async () => {
      if (!await this.read(record.slug, true)) return false
      await removeTree(record.dir)
      await removeTree(this.versionsDirFor(record.slug))
      return true
    })
  }

  /** Relative file paths inside a skill folder, for resources. */
  async fileList(name: string): Promise<string[]> {
    const record = await this.read(name)
    return record ? record.files.filter((file) => toPosix(file) !== 'SKILL.md') : []
  }
}
