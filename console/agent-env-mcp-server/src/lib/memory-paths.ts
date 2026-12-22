import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { resolveInsideReal } from './fsx.js'
import { existsSync } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** Fingerprint stored beside a memory note so a moved path is not guessed. */
export interface StoredPathRef {
  path: string
  size: number
  sha256: string
}

export interface ExtractedPathRef {
  /** Exact source text, including backticks when the path was backticked. */
  token: string
  path: string
  suffix: string
  backticked: boolean
}

export interface MemoryPathHintInfo {
  storedPath: string
  status: 'moved' | 'gone'
  currentPath: string | null
  message: string
}

export interface MemoryPathAnalysis {
  stale: boolean
  staleHint: string | null
  hints: MemoryPathHintInfo[]
}

const BACKTICK_RE = /`([^`\n]+)`/g
const BARE_PATH_RE = /(?:\.{0,2}\/)?(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]*[A-Za-z]\.[A-Za-z0-9]{1,12}(?::\d+(?:-\d+)?|#L\d+(?:-L?\d+)?)?/g
const SKIP_DIRS = new Set(['.git', 'node_modules', '.agent-env', 'dist', 'dist-server', '.next', 'coverage'])
const MAX_SCAN_FILES = 20_000
const MAX_SCAN_DEPTH = 12

function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex')
}

function normalizeWorkspacePath(rawPath: string, workspaceDir: string): string | null {
  if (!rawPath || rawPath.includes('\0')) return null
  const workspace = resolve(workspaceDir)
  const candidate = rawPath.replace(/\\/g, '/')
  const abs = resolve(workspace, candidate)
  const rel = relative(workspace, abs).replace(/\\/g, '/')
  if (!rel || rel === '.' || rel.startsWith('..') || isAbsolute(rel)) return null
  return rel
}

function parseCandidate(content: string): { pathPart: string; suffix: string } | null {
  const trimmed = content.trim()
  if (!trimmed || trimmed.length > 400) return null
  if (/\s/.test(trimmed) || trimmed.includes('://') || trimmed.includes('\0')) return null
  if (/[*?<>|"`]/.test(trimmed) || trimmed.startsWith('-')) return null
  let pathPart = trimmed
  let suffix = ''
  const suffixMatch = /^(.*?)(#L\d+(?:-L?\d+)?|:\d+(?:-\d+)?)$/.exec(pathPart)
  if (suffixMatch) {
    pathPart = suffixMatch[1] ?? ''
    suffix = suffixMatch[2] ?? ''
  }
  if (!pathPart) return null
  const hasSlash = pathPart.includes('/')
  const hasExtension = /\.[A-Za-z][A-Za-z0-9]{0,11}$/.test(pathPart)
  if (!hasSlash && !hasExtension) return null
  return { pathPart, suffix }
}

function scanTokens(value: string): Array<{ token: string; content: string; backticked: boolean }> {
  const tokens: Array<{ token: string; content: string; backticked: boolean }> = []
  BACKTICK_RE.lastIndex = 0
  for (const match of value.matchAll(BACKTICK_RE)) {
    tokens.push({ token: match[0], content: match[1] ?? '', backticked: true })
  }
  // Mask code spans so the bare-path pass cannot see a path inside backticks.
  const masked = value.replace(/`[^`\n]*`/g, (span) => ' '.repeat(span.length))
  BARE_PATH_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = BARE_PATH_RE.exec(masked)) !== null) {
    const start = match.index
    const before = start > 0 ? masked[start - 1] ?? '' : ''
    if (before && /[A-Za-z0-9_.\/@:-]/.test(before)) continue
    const token = value.slice(start, start + match[0].length)
    tokens.push({ token, content: token, backticked: false })
  }
  tokens.sort((a, b) => value.indexOf(a.token) - value.indexOf(b.token))
  return tokens
}

/** Extract workspace path references from a note value. No filesystem access. */
export function extractWorkspacePathRefs(value: string, workspaceDir: string | undefined): ExtractedPathRef[] {
  if (!workspaceDir) return []
  const result: ExtractedPathRef[] = []
  const seen = new Set<string>()
  for (const token of scanTokens(value)) {
    const parsed = parseCandidate(token.content)
    if (!parsed) continue
    const path = normalizeWorkspacePath(parsed.pathPart, workspaceDir)
    if (!path) continue
    const key = `${token.token}\0${path}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ token: token.token, path, suffix: parsed.suffix, backticked: token.backticked })
  }
  return result
}

async function pathExists(workspaceDir: string, relPath: string): Promise<boolean> {
  try {
    const abs = await resolveInsideReal(workspaceDir, relPath)
    const info = await stat(abs)
    return info.isFile() || info.isDirectory()
  } catch {
    return false
  }
}

async function fingerprintForPath(workspaceDir: string, relPath: string): Promise<StoredPathRef | null> {
  try {
    const abs = await resolveInsideReal(workspaceDir, relPath)
    const info = await stat(abs)
    if (!info.isFile()) return null
    const data = await readFile(abs)
    return { path: relPath, size: info.size, sha256: sha256(data) }
  } catch {
    return null
  }
}

/** Fingerprint every existing file cited by a note value. */
export async function pathRefsForValue(value: string, workspaceDir: string | undefined): Promise<StoredPathRef[]> {
  if (!workspaceDir) return []
  const refs: StoredPathRef[] = []
  const seen = new Set<string>()
  for (const ref of extractWorkspacePathRefs(value, workspaceDir)) {
    if (seen.has(ref.path)) continue
    seen.add(ref.path)
    const fingerprint = await fingerprintForPath(workspaceDir, ref.path)
    if (fingerprint) refs.push(fingerprint)
  }
  return refs
}

/** Keep old fingerprints only for paths still in the value and add fresh ones. */
export async function mergePathRefs(
  previous: StoredPathRef[] | undefined,
  value: string,
  workspaceDir: string | undefined,
): Promise<StoredPathRef[]> {
  if (!workspaceDir) return [...(previous ?? [])]
  const paths = new Set(extractWorkspacePathRefs(value, workspaceDir).map((ref) => ref.path))
  const merged = new Map<string, StoredPathRef>()
  for (const ref of previous ?? []) {
    if (paths.has(ref.path)) merged.set(ref.path, ref)
  }
  if (workspaceDir) {
    for (const path of paths) {
      const fingerprint = await fingerprintForPath(workspaceDir, path)
      if (fingerprint) merged.set(path, fingerprint)
    }
  }
  return Array.from(merged.values()).sort((a, b) => a.path.localeCompare(b.path))
}

/** Compare two values with their workspace path tokens replaced by one placeholder. */
export function pathTemplate(value: string, workspaceDir: string | undefined): string {
  if (!workspaceDir) return value
  const refs = extractWorkspacePathRefs(value, workspaceDir)
  let result = value
  const tokens = Array.from(new Set(refs.map((ref) => ref.token))).sort((a, b) => b.length - a.length)
  for (const token of tokens) result = result.split(token).join('<path>')
  return result
}

/** Replace stored path tokens with current paths, preserving backticks and :line suffix. */
export function replaceStoredPaths(
  value: string,
  workspaceDir: string | undefined,
  replacements: Map<string, string>,
): string {
  if (!workspaceDir || replacements.size === 0) return value
  let result = value
  for (const ref of extractWorkspacePathRefs(value, workspaceDir)) {
    const target = replacements.get(ref.path)
    if (!target) continue
    const replacement = ref.backticked ? `\`${target}${ref.suffix}\`` : `${target}${ref.suffix}`
    result = result.split(ref.token).join(replacement)
  }
  return result
}

function pathDistance(from: string, to: string): number {
  const a = from.split('/')
  const b = to.split('/')
  let common = 0
  while (common < a.length && common < b.length && a[common] === b[common]) common += 1
  return (a.length - common) + (b.length - common)
}

async function findSameNameCandidate(
  workspaceDir: string,
  storedPath: string,
  fingerprint: StoredPathRef,
): Promise<string | null> {
  const targetName = basename(storedPath)
  const queue: Array<{ dir: string; rel: string; depth: number }> = [{ dir: workspaceDir, rel: '', depth: 0 }]
  const candidates: string[] = []
  let scanned = 0
  while (queue.length > 0 && scanned < MAX_SCAN_FILES) {
    const current = queue.shift()!
    let entries
    try {
      entries = await readdir(current.dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const rel = current.rel ? `${current.rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || current.depth >= MAX_SCAN_DEPTH) continue
        queue.push({ dir: join(current.dir, entry.name), rel, depth: current.depth + 1 })
      } else if (entry.isFile()) {
        scanned += 1
        if (entry.name === targetName && rel !== storedPath) candidates.push(rel)
      }
    }
  }
  const matches: string[] = []
  for (const candidate of candidates) {
    const info = await fingerprintForPath(workspaceDir, candidate)
    if (info && info.size === fingerprint.size && info.sha256 === fingerprint.sha256) {
      matches.push(candidate)
    }
  }
  if (matches.length === 0) return null
  matches.sort((a, b) => pathDistance(a, storedPath) - pathDistance(b, storedPath) || a.localeCompare(b))
  if (matches.length > 1 && pathDistance(matches[0]!, storedPath) === pathDistance(matches[1]!, storedPath)) {
    return null
  }
  return matches[0] ?? null
}

async function gitRenameStep(workspaceDir: string, storedPath: string): Promise<string | null> {
  if (!existsSync(join(workspaceDir, '.git'))) return null
  const parse = (stdout: string): string | null => {
    for (const line of stdout.split(/\r?\n/)) {
      const parts = line.trim().split('\t')
      if (parts.length < 3 || !/^R\d+$/.test(parts[0] ?? '')) continue
      const oldPath = (parts[1] ?? '').replace(/\\/g, '/')
      const newPath = (parts[2] ?? '').replace(/\\/g, '/')
      if (oldPath === storedPath) return newPath
    }
    return null
  }
  try {
    // Working-tree/staged renames first (git mv before commit), then recent history.
    const pending = await execFileAsync(
      'git',
      ['-C', workspaceDir, '-c', 'core.quotepath=false', 'diff', '-M', '--name-status', 'HEAD'],
      { timeout: 3_000, maxBuffer: 4 * 1024 * 1024 },
    )
    const pendingMove = parse(pending.stdout)
    if (pendingMove) return pendingMove
  } catch {
    // Git is unavailable or the workspace has no HEAD yet.
  }
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', workspaceDir, '-c', 'core.quotepath=false', 'log', '-M', '--diff-filter=R', '--name-status', '--format=', '--all', '--max-count=200'],
      { timeout: 3_000, maxBuffer: 4 * 1024 * 1024 },
    )
    return parse(stdout)
  } catch {
    // Not a git workspace, no history for the path, or git is unavailable.
  }
  return null
}

async function findGitRename(workspaceDir: string, storedPath: string): Promise<string | null> {
  let current = storedPath
  const visited = new Set<string>([current])
  for (let hop = 0; hop < 5; hop += 1) {
    const next = await gitRenameStep(workspaceDir, current)
    if (!next) break
    const normalized = normalizeWorkspacePath(next, workspaceDir)
    if (!normalized || visited.has(normalized)) break
    visited.add(normalized)
    if (await pathExists(workspaceDir, normalized)) return normalized
    current = normalized
  }
  return null
}

/**
 * Read-only check for a note value: existing paths stay quiet; a missing path
 * gets one plain sentence naming an obvious current path or saying it is gone.
 */
export async function analyzeMemoryPaths(
  value: string,
  workspaceDir: string | undefined,
  storedRefs: StoredPathRef[] = [],
): Promise<MemoryPathAnalysis> {
  if (!workspaceDir) return { stale: false, staleHint: null, hints: [] }
  const refs = extractWorkspacePathRefs(value, workspaceDir)
  if (refs.length === 0) return { stale: false, staleHint: null, hints: [] }
  const hints: MemoryPathHintInfo[] = []
  const checked = new Map<string, MemoryPathHintInfo>()
  for (const ref of refs) {
    if (checked.has(ref.path)) continue
    if (await pathExists(workspaceDir, ref.path)) continue
    const fingerprint = storedRefs.find((entry) => entry.path === ref.path)
    let currentPath: string | null = null
    const gitMoved = await findGitRename(workspaceDir, ref.path)
    if (gitMoved) {
      currentPath = gitMoved
    } else if (fingerprint) {
      currentPath = await findSameNameCandidate(workspaceDir, ref.path, fingerprint)
    }
    const hint: MemoryPathHintInfo = currentPath
      ? {
          storedPath: ref.path,
          status: 'moved',
          currentPath,
          message: `The stored path "${ref.path}" moved to "${currentPath}".`,
        }
      : {
          storedPath: ref.path,
          status: 'gone',
          currentPath: null,
          message: `The stored path "${ref.path}" is gone and no current path matched it.`,
        }
    checked.set(ref.path, hint)
    hints.push(hint)
  }
  return {
    stale: hints.length > 0,
    staleHint: hints.length > 0 ? hints.map((hint) => hint.message).join(' ') : null,
    hints,
  }
}
