import { lstat, readdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

import { ensureDir, PathError, readTextFile, removeTree, resolveInsideReal, slugify, toPosix, walk, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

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
}

export interface SkillRecord extends SkillMeta {
  instructions: string
}

/** Frontmatter as a flat key/value map, plus the body. Shared with the importers. */
export function splitFrontmatter(raw: string): { data: Record<string, string>; body: string } {
  return parseFrontmatter(raw)
}

function parseFrontmatter(raw: string): { data: Record<string, string>; body: string } {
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

/**
 * A skill is a folder with a SKILL.md (YAML frontmatter + instructions) and
 * optional extra files. The frontmatter format matches the common skill layout.
 */
export class SkillStore {
  constructor(private readonly dir: string) {}

  async init(): Promise<void> {
    await ensureDir(this.dir)
  }

  async list(): Promise<SkillMeta[]> {
    await this.init()
    let names: string[]
    try {
      names = (await readdir(this.dir, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
    } catch {
      return []
    }
    const skills: SkillMeta[] = []
    for (const slug of names) {
      const raw = await readTextFile(join(this.dir, slug, 'SKILL.md'))
      if (raw === null) continue
      const { data } = parseFrontmatter(raw)
      const entries = await walk(join(this.dir, slug), { limit: 200, depth: 4 })
      const author = data.author ? oneLine(data.author) : null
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
      })
    }
    return skills.sort((a, b) => a.name.localeCompare(b.name))
  }

  async read(name: string): Promise<SkillRecord | null> {
    const slug = slugify(name, 'skill')
    const candidates = [join(this.dir, slug, 'SKILL.md'), join(this.dir, name, 'SKILL.md')]
    for (const candidate of candidates) {
      const raw = await readTextFile(candidate)
      if (raw === null) continue
      const { data, body } = parseFrontmatter(raw)
      const entries = await walk(join(this.dir, slug), { limit: 200, depth: 4 })
      const author = data.author ? oneLine(data.author) : null
      return {
        name: data.name || slug,
        slug,
        description: data.description || '',
        updatedAt: data.updated || '',
        instructions: body,
        files: entries.filter((entry) => entry.type === 'file').map((entry) => entry.path),
        dir: join(this.dir, slug),
        author,
        authors: authorsFrom(data.authors, author),
        source: data.source ? oneLine(data.source) : null,
        sourceUrl: data.source_url ? oneLine(data.source_url) : null,
      }
    }
    return null
  }

  async save(input: {
    name: string
    description: string
    instructions: string
    files?: Record<string, string>
    overwrite: boolean
    author?: string
    /** Provenance of an imported skill; kept when an existing skill has one. */
    source?: string | undefined
    sourceUrl?: string | undefined
  }): Promise<{ created: boolean; record: SkillRecord }> {
    await this.init()
    const slug = slugify(input.name, 'skill')
    const author = input.author?.trim() || null
    return withLock(join(this.dir, '.locks'), `skill-${slug}`, async () => {
      const existing = await this.read(input.name)
      if (existing && !input.overwrite) {
        throw new Error(`A skill named "${input.name}" already exists. Pass overwrite: true to replace it.`)
      }
      // Validate the entire attachment batch before changing the live skill or its history.
      const dir = resolve(this.dir, slug)
      const attachments = new Map<string, string>()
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
      const updated = new Date().toISOString()
      const authors = authorsFrom(existing?.authors.join(', '), author ?? existing?.author ?? null)
      const source = input.source?.trim() || existing?.source || ''
      const sourceUrl = input.sourceUrl?.trim() || existing?.sourceUrl || ''
      const frontmatter = [
        '---',
        `name: ${oneLine(input.name)}`,
        `description: ${oneLine(input.description)}`,
        `updated: ${updated}`,
        ...(author || existing?.author ? [`author: ${oneLine(author ?? existing?.author ?? '')}`] : []),
        ...(authors.length > 0 ? [`authors: ${authors.map(oneLine).join(', ')}`] : []),
        ...(source ? [`source: ${oneLine(source)}`] : []),
        ...(sourceUrl ? [`source_url: ${oneLine(sourceUrl)}`] : []),
        '---',
        '',
        input.instructions.trim(),
        '',
      ].join('\n')
      await writeFileAtomic(join(dir, 'SKILL.md'), frontmatter)

      for (const [path, content] of attachments) await writeFileAtomic(path, content)

      const record = await this.read(input.name)
      if (!record) throw new Error(`Skill "${input.name}" could not be read back after writing.`)
      return { created: !existing, record }
    })
  }

  async delete(name: string): Promise<boolean> {
    const record = await this.read(name)
    if (!record) return false
    await removeTree(record.dir)
    return true
  }

  /** Relative file paths inside a skill folder, for resources. */
  async fileList(name: string): Promise<string[]> {
    const record = await this.read(name)
    return record ? record.files.filter((file) => toPosix(file) !== 'SKILL.md') : []
  }
}
