import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, PathError, readTextFile, removeTree, resolveInside, slugify, toPosix, walk, writeFileAtomic } from '../lib/fsx.js'

export interface SkillMeta {
  name: string
  slug: string
  description: string
  updatedAt: string
  files: string[]
  dir: string
}

export interface SkillRecord extends SkillMeta {
  instructions: string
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
      skills.push({
        name: data.name || slug,
        slug,
        description: data.description || '',
        updatedAt: data.updated || '',
        files: entries.filter((entry) => entry.type === 'file').map((entry) => entry.path),
        dir: join(this.dir, slug),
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
      return {
        name: data.name || slug,
        slug,
        description: data.description || '',
        updatedAt: data.updated || '',
        instructions: body,
        files: entries.filter((entry) => entry.type === 'file').map((entry) => entry.path),
        dir: join(this.dir, slug),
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
  }): Promise<{ created: boolean; record: SkillRecord }> {
    await this.init()
    const existing = await this.read(input.name)
    if (existing && !input.overwrite) {
      throw new Error(`A skill named "${input.name}" already exists. Pass overwrite: true to replace it.`)
    }
    const slug = slugify(input.name, 'skill')
    const dir = join(this.dir, slug)
    const updated = new Date().toISOString()
    const frontmatter = [
      '---',
      `name: ${oneLine(input.name)}`,
      `description: ${oneLine(input.description)}`,
      `updated: ${updated}`,
      '---',
      '',
      input.instructions.trim(),
      '',
    ].join('\n')
    await writeFileAtomic(join(dir, 'SKILL.md'), frontmatter)

    for (const [relPath, content] of Object.entries(input.files ?? {})) {
      if (relPath.includes('SKILL.md')) throw new PathError('Extra skill files cannot overwrite SKILL.md.')
      await writeFileAtomic(resolveInside(dir, relPath), content)
    }

    const record = await this.read(input.name)
    if (!record) throw new Error(`Skill "${input.name}" could not be read back after writing.`)
    return { created: !existing, record }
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
