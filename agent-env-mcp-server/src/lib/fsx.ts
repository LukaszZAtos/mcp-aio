import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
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

export interface ResolveInsideRealOptions {
  /** Test hook that runs after the first containment check and before the confirming check. */
  afterCheck?: (resolved: string, realRoot: string) => void | Promise<void>
}

async function realRootPath(lexicalRoot: string): Promise<string> {
  try {
    return await realpath(lexicalRoot)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') return lexicalRoot
    throw error
  }
}

/** Refuse any symbolic link component below the root (R276 / T70). */
async function assertNoSymlinkComponents(lexicalRoot: string, relPath: string, candidate: string): Promise<void> {
  const rel = relative(lexicalRoot, candidate)
  if (!rel) return
  let current = lexicalRoot
  for (const part of rel.split(sep)) {
    if (!part || part === '.') continue
    current = resolve(current, part)
    let info
    try {
      info = await lstat(current)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code === 'ENOENT' || code === 'ENOTDIR') return
      throw error
    }
    if (info.isSymbolicLink()) {
      throw new PathError(`Path "${relPath}" uses a symbolic link, which is not allowed inside "${lexicalRoot}".`)
    }
  }
}

/**
 * Async containment check with a real-path root and no symbolic links below it.
 * The returned path is under the canonical root, so later file operations do not
 * follow a workspace symlink to the outside. A local multi-user swap between the
 * last check and the open call is still possible on platforms without openat;
 * see the operator runbook (R276 / T70).
 */
export async function resolveInsideReal(
  root: string,
  relPath: string,
  options: ResolveInsideRealOptions = {},
): Promise<string> {
  const lexicalRoot = resolve(root)
  const candidate = resolveInside(root, relPath)
  const realRoot = await realRootPath(lexicalRoot)
  const check = async (): Promise<string> => {
    await assertNoSymlinkComponents(lexicalRoot, relPath, candidate)
    const resolved = resolve(realRoot, relative(lexicalRoot, candidate))
    const rel = relative(realRoot, resolved)
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new PathError(`Path "${relPath}" escapes allowed root "${lexicalRoot}".`)
    }
    return resolved
  }
  let resolved = await check()
  if (options.afterCheck) {
    await options.afterCheck(resolved, realRoot)
    resolved = await check()
  }
  return resolved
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
