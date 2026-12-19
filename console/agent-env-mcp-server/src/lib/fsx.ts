import { randomBytes } from 'node:crypto'
import { access, chmod, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export class PathError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PathError'
  }
}

export interface WalkEntry {
  path: string
  size: number
  type: 'file' | 'directory'
}

export interface WalkOptions {
  depth?: number
  limit?: number
  includeHidden?: boolean
  ignore?: string[]
}

const DEFAULT_IGNORE = new Set(['node_modules', '.git', 'dist', '.locks'])

export function toPosix(filePath: string): string {
  return filePath.split(sep).join('/').replace(/\\/g, '/')
}

export function slugify(input: string, fallback = 'item'): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
  return cleaned || fallback
}

export async function ensureDir(dirPath: string): Promise<void> {
  await mkdir(dirPath, { recursive: true })
}

export async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath)
    return true
  } catch {
    return false
  }
}

export async function readTextFile(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT' || code === 'EISDIR') return null
    throw error
  }
}

export async function writeFileAtomic(
  filePath: string,
  content: string | Buffer,
  options?: { mode?: number },
): Promise<void> {
  const dir = dirname(filePath)
  await ensureDir(dir)
  const tmpPath = join(dir, `.tmp-${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}`)
  try {
    if (options?.mode !== undefined) {
      await writeFile(tmpPath, content, { encoding: typeof content === 'string' ? 'utf8' : undefined, mode: options.mode })
    } else {
      await writeFile(tmpPath, content, typeof content === 'string' ? 'utf8' : undefined)
    }
    await rename(tmpPath, filePath)
    if (options?.mode !== undefined) {
      // rename keeps the temp mode, but an existing file keeps its old one on
      // some platforms; set it again so a token file is never more open.
      await chmod(filePath, options.mode).catch(() => {})
    }
  } catch (error) {
    await unlink(tmpPath).catch(() => {})
    throw error
  }
}

export async function removeTree(targetPath: string): Promise<void> {
  await rm(targetPath, { recursive: true, force: true })
}

export function resolveInside(rootDir: string, targetPath = '.'): string {
  const normalizedRoot = resolve(rootDir)
  const raw = (targetPath ?? '.').trim() || '.'
  if (raw.includes('\0')) {
    throw new PathError('Path contains an invalid null byte.')
  }
  const candidate = isAbsolute(raw) ? resolve(raw) : resolve(normalizedRoot, raw)
  const rel = relative(normalizedRoot, candidate)
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new PathError(`Path "${targetPath}" escapes allowed root "${normalizedRoot}".`)
  }
  return candidate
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
async function assertNoSymlinkComponents(lexicalRoot: string, targetPath: string, candidate: string): Promise<void> {
  const rel = relative(lexicalRoot, candidate)
  if (!rel) return
  let current = lexicalRoot
  for (const part of rel.split(sep)) {
    if (!part || part === '.') continue
    current = join(current, part)
    let info
    try {
      info = await lstat(current)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code === 'ENOENT' || code === 'ENOTDIR') return
      throw error
    }
    if (info.isSymbolicLink()) {
      throw new PathError(`Path "${targetPath}" uses a symbolic link, which is not allowed inside "${lexicalRoot}".`)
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
  rootDir: string,
  targetPath = '.',
  options: ResolveInsideRealOptions = {},
): Promise<string> {
  const lexicalRoot = resolve(rootDir)
  const candidate = resolveInside(rootDir, targetPath)
  const realRoot = await realRootPath(lexicalRoot)
  const check = async (): Promise<string> => {
    await assertNoSymlinkComponents(lexicalRoot, targetPath, candidate)
    const resolved = join(realRoot, relative(lexicalRoot, candidate))
    const rel = relative(realRoot, resolved)
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new PathError(`Path "${targetPath}" escapes allowed root "${lexicalRoot}".`)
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

export async function walk(rootDir: string, options: WalkOptions = {}): Promise<WalkEntry[]> {
  const maxDepth = options.depth ?? 6
  const limit = options.limit ?? 500
  const includeHidden = options.includeHidden ?? false
  const ignore = new Set([...DEFAULT_IGNORE, ...(options.ignore ?? [])])
  const results: WalkEntry[] = []

  const rootResolved = resolve(rootDir)
  if (!(await pathExists(rootResolved))) return results

  async function visit(currentDir: string, currentDepth: number): Promise<void> {
    if (results.length >= limit) return
    let entries
    try {
      entries = await readdir(currentDir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (results.length >= limit) return
      if (!includeHidden && entry.name.startsWith('.')) continue
      if (ignore.has(entry.name)) continue

      const fullPath = join(currentDir, entry.name)
      const relPath = toPosix(relative(rootResolved, fullPath))

      if (entry.isDirectory()) {
        results.push({ path: relPath, size: 0, type: 'directory' })
        if (currentDepth < maxDepth) {
          await visit(fullPath, currentDepth + 1)
        }
      } else if (entry.isFile()) {
        const info = await stat(fullPath).catch(() => null)
        results.push({ path: relPath, size: info?.size ?? 0, type: 'file' })
      }
    }
  }

  await visit(rootResolved, 1)
  return results
}
