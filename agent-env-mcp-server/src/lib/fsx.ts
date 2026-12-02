import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'

export class PathError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PathError'
  }
}

export function toPosix(path: string): string {
  return path.split(sep).join('/')
}

/**
 * Resolves `relPath` against `root` and refuses anything that leaves it.
 * Absolute inputs are rejected so an agent cannot reach the rest of the machine.
 */
export function resolveInside(root: string, relPath: string): string {
  const cleaned = relPath.trim() === '' ? '.' : relPath.trim()
  if (isAbsolute(cleaned)) {
    throw new PathError(`"${relPath}" is an absolute path. Use a path relative to ${root}.`)
  }
  const target = resolve(root, cleaned)
  const rel = relative(root, target)
  if (rel === '') return target
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new PathError(`"${relPath}" escapes ${root}. Every path must stay inside the root.`)
  }
  return target
}

export function shortHash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 8)
}

export function slugify(value: string, fallback = 'item'): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80)
  return slug || `${fallback}-${shortHash(value)}`
}

export async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
}

export async function readTextFile(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/** Write to a sibling temp file first so a crash never leaves half a record. */
export async function writeFileAtomic(file: string, data: string): Promise<void> {
  await ensureDir(dirname(file))
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmp, data, 'utf8')
  await rename(tmp, file)
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

export async function removeTree(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true })
}

export interface WalkEntry {
  /** Path relative to the walk root, always POSIX separators. */
  path: string
  size: number
  type: 'file' | 'directory'
}

export interface WalkOptions {
  limit?: number
  /** How many levels below the root to list. 1 = direct children. */
  depth?: number
}

/** Breadth-first walk that never follows symlinks, so it cannot leave the root. */
export async function walk(root: string, options: WalkOptions = {}): Promise<WalkEntry[]> {
  const limit = options.limit ?? 500
  const maxDepth = options.depth ?? 10
  const entries: WalkEntry[] = []
  let frontier: string[] = [root]

  for (let depth = 0; depth < maxDepth && frontier.length > 0; depth += 1) {
    const next: string[] = []
    for (const dir of frontier) {
      let dirents
      try {
        dirents = await readdir(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const dirent of dirents) {
        if (dirent.isSymbolicLink()) continue
        const full = resolve(dir, dirent.name)
        if (dirent.isDirectory()) {
          entries.push({ path: toPosix(relative(root, full)), size: 0, type: 'directory' })
          next.push(full)
        } else if (dirent.isFile()) {
          let size = 0
          try {
            size = (await stat(full)).size
          } catch {
            size = 0
          }
          entries.push({ path: toPosix(relative(root, full)), size, type: 'file' })
        }
        if (entries.length >= limit) return entries
      }
    }
    frontier = next
  }
  return entries
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
