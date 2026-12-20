import { execFile } from 'node:child_process'
import { lstat, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { promisify } from 'node:util'

import type { Config } from '../config.js'
import { resolveInsideReal, toPosix } from '../lib/fsx.js'
import { validateGitArgv } from '../lib/git-remote.js'
import { redactText } from '../lib/redact.js'
import { capText } from '../lib/result.js'

const execFileAsync = promisify(execFile)

const BRANCH_NAME_RE = /^[a-zA-Z0-9._/-]{1,80}$/

export interface GitFileStatus {
  path: string
  indexStatus: string
  worktreeStatus: string
}

export interface GitStatusView {
  isRepo: boolean
  branch: string | null
  upstream: string | null
  ahead: number
  behind: number
  clean: boolean
  staged: GitFileStatus[]
  unstaged: GitFileStatus[]
  untracked: string[]
}

export interface GitCommitEntry {
  hash: string
  shortHash: string
  authorName: string
  authorEmail: string
  date: string
  subject: string
}

export interface GitBranchEntry {
  name: string
  current: boolean
  commit: string
  subject: string
}

function validateBranchName(raw: string): string {
  const name = raw.trim()
  if (
    !name ||
    !BRANCH_NAME_RE.test(name) ||
    name.startsWith('-') ||
    name.startsWith('/') ||
    name.endsWith('/') ||
    name.endsWith('.lock') ||
    name.includes('..') ||
    name.includes('@{') ||
    name.includes('//')
  ) {
    throw new Error(`Invalid Git branch name: "${raw}".`)
  }
  return name
}

const GIT_CONFIG_EMPTY = process.platform === 'win32' ? 'NUL' : '/dev/null'
const GIT_ASKPASS_EMPTY = process.platform === 'win32' ? 'NUL' : '/bin/true'

/**
 * R287 / T75: fixed environment for every local git call. User and system git
 * config are ignored, so a machine-wide filter, alias or credential helper
 * cannot change what a local tool does. The repository config is still read
 * (git has no switch to ignore it); the execution keys from it are overridden
 * by LOCAL_GIT_SAFETY_ARGS.
 */
export function buildSafeGitEnv(extraEnv: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: process.env.HOME ?? '/tmp',
    LANG: process.env.LANG ?? 'C.UTF-8',
    GIT_TERMINAL_PROMPT: '0',
    // R367: an empty askpass program, never a prompt; only https and ssh.
    GIT_ASKPASS: GIT_ASKPASS_EMPTY,
    GIT_ALLOW_PROTOCOL: 'https:ssh',
    LC_ALL: 'C.UTF-8',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: GIT_CONFIG_EMPTY,
    GIT_ATTR_NOSYSTEM: '1',
    ...extraEnv,
  }
}

/** Global git flags that disable repo-config command execution keys. */
export const LOCAL_GIT_SAFETY_ARGS: readonly string[] = [
  '-c',
  'core.fsmonitor=false',
  '-c',
  `core.hooksPath=${GIT_CONFIG_EMPTY}`,
  '-c',
  'core.pager=cat',
  '-c',
  `core.attributesFile=${GIT_CONFIG_EMPTY}`,
  // R329: a repository cannot ask git to run its gpg.program through signing.
  '-c',
  'commit.gpgsign=false',
  '-c',
  'tag.gpgsign=false',
  // R336: no repository ssh command, credential helper or non-http/file protocol.
  '-c',
  'core.sshCommand=false',
  '-c',
  'credential.helper=',
  '-c',
  'protocol.allow=never',
  '-c',
  'protocol.ext.allow=never',
  '-c',
  'protocol.http.allow=never',
  '-c',
  'protocol.https.allow=always',
  '-c',
  'protocol.file.allow=always',
  '-c',
  'remote.origin.uploadpack=git-upload-pack',
  '-c',
  'remote.origin.receivepack=git-receive-pack',
]

function collectFilterNamesFromText(text: string, names: Set<string>): void {
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    for (const token of line.split(/\s+/)) {
      if (!token.startsWith('filter=')) continue
      let name = token.slice('filter='.length)
      if ((name.startsWith('"') && name.endsWith('"')) || (name.startsWith("'") && name.endsWith("'"))) {
        name = name.slice(1, -1)
      }
      name = name.trim()
      if (name && !/[\0\r\n]/.test(name)) names.add(name)
    }
  }
}

async function readAttributesFile(filePath: string, names: Set<string>): Promise<void> {
  try {
    const info = await lstat(filePath)
    if (!info.isFile() || info.isSymbolicLink()) return
    collectFilterNamesFromText(await readFile(filePath, 'utf8'), names)
  } catch {
    // Missing or unreadable attributes files do not apply.
  }
}

/**
 * R379: an upper bound on tracked paths read by the attribute scan. The scan
 * uses `git ls-files`, so it visits one entry per path and never walks
 * directories. The cap only protects a huge repository from unbounded memory
 * and time; when it is hit, the scan result carries `capHit: true`.
 */
export const MAX_TRACKED_ATTRIBUTE_PATHS = 1_000_000

const LFS_POINTER_HEADER = /^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\n/
const DEFAULT_LFS_OBJECT_MAX_BYTES = 2 * 1024 * 1024

export interface WorkspaceAttributeScanResult {
  source: 'git-ls-files'
  filterNames: string[]
  trackedPaths: number
  scannedAttributeFiles: number
  capHit: boolean
  cap: number
}

export interface LfsPointer {
  oid: string | null
  size: number | null
}

/** Parse the first lines of a Git LFS pointer file. Returns null for normal files. */
export function parseLfsPointer(text: string): LfsPointer | null {
  if (!LFS_POINTER_HEADER.test(text)) return null
  const oidMatch = /^oid sha256:([a-f0-9]{64})\r?$/m.exec(text)
  const sizeMatch = /^size (\d+)\r?$/m.exec(text)
  return {
    oid: oidMatch?.[1] ?? null,
    size: sizeMatch ? Number.parseInt(sizeMatch[1]!, 10) : null,
  }
}

/**
 * R387: locate the local Git LFS object store directories. A normal SHA-1
 * checkout keeps LFS objects under `.git/lfs/objects`, not in the Git object
 * database. The common and per-worktree git dirs are checked, plus the direct
 * `.git` path as a fallback when git rev-parse is unavailable.
 */
async function localLfsObjectDirs(workspaceDir: string): Promise<string[]> {
  const root = resolve(workspaceDir)
  const objectsDirs = new Set<string>([join(root, '.git', 'lfs', 'objects')])
  try {
    const { stdout } = await execFileAsync(
      'git',
      [...LOCAL_GIT_SAFETY_ARGS, 'rev-parse', '--git-common-dir', '--git-dir'],
      {
        cwd: root,
        env: { ...buildSafeGitEnv(), GIT_NO_LAZY_FETCH: '1' },
        timeout: 3_000,
        encoding: 'utf8',
        shell: false,
      },
    )
    for (const line of String(stdout ?? '').split('\n').map((value) => value.trim()).filter(Boolean)) {
      objectsDirs.add(join(resolve(root, line), 'lfs', 'objects'))
    }
  } catch {
    // Not a Git repository or git rev-parse unavailable: the direct path stays.
  }
  return [...objectsDirs]
}

/**
 * R387: read one local LFS object from `<objects dir>/aa/bb/<oid>` or the
 * legacy flat `<objects dir>/<oid>` layout. No network and no symlink read.
 */
async function readLocalLfsStoreObject(
  workspaceDir: string,
  oid: string,
  maxBytes: number,
): Promise<{ ok: true; text: string; bytes: number } | { ok: false; reason: string }> {
  for (const objectsDir of await localLfsObjectDirs(workspaceDir)) {
    for (const candidate of [
      join(objectsDir, oid.slice(0, 2), oid.slice(2, 4), oid),
      join(objectsDir, oid),
    ]) {
      try {
        const info = await lstat(candidate)
        if (info.isSymbolicLink() || !info.isFile()) continue
        if (info.size > maxBytes) {
          return { ok: false, reason: `lfs_object_too_large: ${info.size} bytes exceeds ${maxBytes}` }
        }
        const buffer = await readFile(candidate)
        if (buffer.length > maxBytes) {
          return { ok: false, reason: `lfs_object_too_large: ${buffer.length} bytes exceeds ${maxBytes}` }
        }
        return { ok: true, text: buffer.toString('utf8'), bytes: buffer.length }
      } catch {
        // Try the next layout or directory.
      }
    }
  }
  return { ok: false, reason: 'lfs_object_missing_local' }
}

/**
 * R379 / R387: resolve an LFS object locally only. Order: `git cat-file blob`
 * first (Git object store), then the local `.git/lfs/objects` store (modern
 * `aa/bb/<oid>` and legacy flat `<oid>`). No network fetch is attempted
 * (`GIT_NO_LAZY_FETCH=1`). A missing/invalid object returns a skipped reason
 * so callers report it instead of treating the pointer as clean.
 */
export async function resolveLfsObjectText(
  workspaceDir: string,
  pointer: LfsPointer,
  options?: { maxBytes?: number },
): Promise<{ ok: true; text: string; bytes: number } | { ok: false; reason: string }> {
  if (!pointer.oid) return { ok: false, reason: 'invalid_lfs_pointer: missing or malformed oid' }
  const maxBytes = options?.maxBytes ?? DEFAULT_LFS_OBJECT_MAX_BYTES
  if (pointer.size !== null && pointer.size > maxBytes) {
    return { ok: false, reason: `lfs_object_too_large: ${pointer.size} bytes exceeds ${maxBytes}` }
  }
  try {
    const { stdout } = await execFileAsync(
      'git',
      [...LOCAL_GIT_SAFETY_ARGS, 'cat-file', 'blob', pointer.oid],
      {
        cwd: resolve(workspaceDir),
        env: { ...buildSafeGitEnv(), GIT_NO_LAZY_FETCH: '1' },
        timeout: 5_000,
        maxBuffer: maxBytes,
        encoding: 'buffer',
        shell: false,
      },
    )
    const buffer = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout as unknown as string, 'utf8')
    if (buffer.length > maxBytes) {
      return { ok: false, reason: `lfs_object_too_large: ${buffer.length} bytes exceeds ${maxBytes}` }
    }
    return { ok: true, text: buffer.toString('utf8'), bytes: buffer.length }
  } catch (error) {
    if (error instanceof Error && /maxBuffer|ERR_CHILD_PROCESS_STDIO_MAXBUFFER/i.test(error.message)) {
      return { ok: false, reason: `lfs_object_too_large: exceeds ${maxBytes}` }
    }
  }
  const local = await readLocalLfsStoreObject(workspaceDir, pointer.oid, maxBytes)
  if (local.ok) return local
  return {
    ok: false,
    reason: local.reason === 'lfs_object_missing_local'
      ? 'lfs_object_missing_local: git cat-file failed and no local object in .git/lfs/objects'
      : local.reason,
  }
}

/**
 * R292 / T75b, R379: read every tracked `.gitattributes` (plus the root file
 * and `.git/info/attributes`) and collect each filter name. R379 replaces the
 * 10,000-directory walk with `git ls-files -z`, so a rule deeper in the tree is
 * found and untracked directory trees are not walked. Symlinks are not read.
 */
export async function scanWorkspaceAttributes(
  workspaceDir: string,
  options?: { maxTrackedPaths?: number },
): Promise<WorkspaceAttributeScanResult> {
  const names = new Set<string>()
  const root = resolve(workspaceDir)
  const cap = options?.maxTrackedPaths ?? MAX_TRACKED_ATTRIBUTE_PATHS
  const scanned = new Set<string>()
  const readOnce = async (rel: string): Promise<void> => {
    const key = toPosix(rel)
    if (scanned.has(key)) return
    scanned.add(key)
    await readAttributesFile(join(root, rel), names)
  }
  await readOnce('.gitattributes')
  let trackedPaths = 0
  let capHit = false
  try {
    const { stdout } = await execFileAsync('git', [...LOCAL_GIT_SAFETY_ARGS, 'ls-files', '-z'], {
      cwd: root,
      env: { ...buildSafeGitEnv(), GIT_NO_LAZY_FETCH: '1' },
      timeout: 8_000,
      maxBuffer: 16 * 1024 * 1024,
      shell: false,
      encoding: 'utf8',
    })
    const paths = String(stdout ?? '').split('\0').filter(Boolean)
    for (const rel of paths) {
      if (trackedPaths >= cap) {
        capHit = true
        break
      }
      trackedPaths += 1
      if (rel === '.gitattributes' || rel.endsWith('/.gitattributes')) await readOnce(rel)
    }
  } catch {
    // Not a Git repository: the root file and .git/info/attributes still apply.
  }
  await readOnce('.git/info/attributes')
  return {
    source: 'git-ls-files',
    filterNames: [...names].sort(),
    trackedPaths,
    scannedAttributeFiles: [...scanned].filter((rel) => rel.endsWith('.gitattributes')).length,
    capHit,
    cap,
  }
}

/** Filter names from the tracked-path attribute scan. */
export async function collectWorkspaceFilterNames(workspaceDir: string): Promise<string[]> {
  return (await scanWorkspaceAttributes(workspaceDir)).filterNames
}

/** Base safety flags plus a neutral `cat` filter for every repo filter name. */
export async function buildLocalGitSafetyArgs(workspaceDir: string): Promise<string[]> {
  const filterNames = await collectWorkspaceFilterNames(workspaceDir)
  const args = [...LOCAL_GIT_SAFETY_ARGS]
  for (const name of filterNames) {
    args.push('-c', `filter.${name}.clean=cat`, '-c', `filter.${name}.smudge=cat`, '-c', `filter.${name}.process=`)
  }
  return args
}

export class GitService {
  constructor(private readonly config: Config) {}

  private async runGit(args: string[], timeoutMs = 20_000): Promise<{ stdout: string; stderr: string }> {
    validateGitArgv(args)
    try {
      const safetyArgs = await buildLocalGitSafetyArgs(this.config.workspaceDir)
      const { stdout, stderr } = await execFileAsync('git', [...safetyArgs, ...args], {
        cwd: this.config.workspaceDir,
        env: buildSafeGitEnv(),
        timeout: timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        shell: false,
        windowsHide: true,
      })
      return { stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }
    } catch (error) {
      const err = error as {
        stderr?: string
        stdout?: string
        message?: string
        code?: string | number
      }
      const detail = redactText((err.stderr || err.stdout || err.message || 'Unknown git command error').trim())
      throw new Error(`Git: ${detail}`)
    }
  }

  async isRepo(): Promise<boolean> {
    try {
      const { stdout } = await this.runGit(['rev-parse', '--is-inside-work-tree'], 5_000)
      return stdout.trim() === 'true'
    } catch {
      return false
    }
  }

  async initRepo(defaultBranch = 'main'): Promise<{ initialized: boolean; branch: string }> {
    const branch = validateBranchName(defaultBranch)
    if (await this.isRepo()) {
      const st = await this.status()
      return { initialized: false, branch: st.branch ?? branch }
    }
    await this.runGit(['init', '-b', branch])
    return { initialized: true, branch }
  }

  async status(): Promise<GitStatusView> {
    if (!(await this.isRepo())) {
      return {
        isRepo: false,
        branch: null,
        upstream: null,
        ahead: 0,
        behind: 0,
        clean: true,
        staged: [],
        unstaged: [],
        untracked: [],
      }
    }

    const { stdout } = await this.runGit(['status', '--porcelain=v1', '--branch'])
    const lines = stdout.split(/\r?\n/).filter((l) => l.length > 0)

    let branch: string | null = null
    let upstream: string | null = null
    let ahead = 0
    let behind = 0

    const staged: GitFileStatus[] = []
    const unstaged: GitFileStatus[] = []
    const untracked: string[] = []

    for (const line of lines) {
      if (line.startsWith('## ')) {
        const header = line.slice(3).trim()
        if (header.startsWith('No commits yet on ')) {
          branch = header.slice('No commits yet on '.length).trim()
        } else {
          const [branchPart, rest] = header.split('...')
          branch = branchPart?.trim() || null
          if (rest) {
            const bracketIdx = rest.indexOf(' [')
            upstream = (bracketIdx >= 0 ? rest.slice(0, bracketIdx) : rest).trim() || null
            const aheadMatch = /ahead (\d+)/.exec(rest)
            const behindMatch = /behind (\d+)/.exec(rest)
            if (aheadMatch) ahead = Number.parseInt(aheadMatch[1]!, 10)
            if (behindMatch) behind = Number.parseInt(behindMatch[1]!, 10)
          }
        }
        continue
      }

      const x = line[0] ?? ' '
      const y = line[1] ?? ' '
      const filePath = line.slice(3).trim()
      if (!filePath) continue

      if (x === '?' && y === '?') {
        untracked.push(filePath)
        continue
      }
      if (x !== ' ') {
        staged.push({ path: filePath, indexStatus: x, worktreeStatus: y })
      }
      if (y !== ' ') {
        unstaged.push({ path: filePath, indexStatus: x, worktreeStatus: y })
      }
    }

    return {
      isRepo: true,
      branch,
      upstream,
      ahead,
      behind,
      clean: staged.length === 0 && unstaged.length === 0 && untracked.length === 0,
      staged,
      unstaged,
      untracked,
    }
  }

  async diff(options?: { path?: string; staged?: boolean; maxChars?: number; fullDiff?: boolean }): Promise<{
    isRepo: boolean
    staged: boolean
    path: string | null
    diff: string
    truncated: boolean
    originalChars: number
  }> {
    if (!(await this.isRepo())) {
      return {
        isRepo: false,
        staged: Boolean(options?.staged),
        path: options?.path ?? null,
        diff: '',
        truncated: false,
        originalChars: 0,
      }
    }

    const args = ['diff', '--no-ext-diff', '--no-textconv', '--no-color']
    if (options?.staged) args.push('--cached')

    let relPath: string | null = null
    if (options?.path?.trim()) {
      const abs = await resolveInsideReal(this.config.workspaceDir, options.path.trim())
      relPath = toPosix(relative(this.config.workspaceDir, abs))
      if (relPath) args.push('--', relPath)
    }

    const { stdout } = await this.runGit(args)
    if (options?.fullDiff) {
      // R86: tools get the complete diff; the runtime spills it as an artifact
      // when it exceeds the tool's inline byte limit.
      return {
        isRepo: true,
        staged: Boolean(options?.staged),
        path: relPath,
        diff: stdout,
        truncated: false,
        originalChars: stdout.length,
      }
    }
    const cap = capText(stdout, Math.min(options?.maxChars ?? 16_000, this.config.maxOutputChars))
    return {
      isRepo: true,
      staged: Boolean(options?.staged),
      path: relPath,
      diff: cap.text,
      truncated: cap.truncated,
      originalChars: cap.originalChars,
    }
  }

  async log(limit = 20): Promise<{ isRepo: boolean; commits: GitCommitEntry[] }> {
    if (!(await this.isRepo())) {
      return { isRepo: false, commits: [] }
    }
    const capped = Math.max(1, Math.min(limit, 100))
    try {
      const { stdout } = await this.runGit([
        'log',
        `-n`,
        String(capped),
        '--pretty=format:%H%x1f%h%x1f%an%x1f%ae%x1f%aI%x1f%s',
      ])
      const commits: GitCommitEntry[] = stdout
        .split(/\r?\n/)
        .filter((line) => line.trim().length > 0)
        .map((line) => {
          const [hash, shortHash, authorName, authorEmail, date, subject] = line.split('\x1f')
          return {
            hash: hash ?? '',
            shortHash: shortHash ?? '',
            authorName: authorName ?? '',
            authorEmail: authorEmail ?? '',
            date: date ?? '',
            subject: subject ?? '',
          }
        })
      return { isRepo: true, commits }
    } catch (error) {
      const msg = error instanceof Error ? error.message : ''
      if (msg.includes('does not have any commits yet')) {
        return { isRepo: true, commits: [] }
      }
      throw error
    }
  }

  async listBranches(): Promise<{
    isRepo: boolean
    current: string | null
    branches: GitBranchEntry[]
  }> {
    if (!(await this.isRepo())) {
      return { isRepo: false, current: null, branches: [] }
    }
    const { stdout } = await this.runGit([
      'branch',
      '--format=%(HEAD)%09%(refname:short)%09%(objectname:short)%09%(contents:subject)',
    ])
    let current: string | null = null
    const branches: GitBranchEntry[] = stdout
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0)
      .map((line) => {
        const [head, name, commit, subject] = line.split('\t')
        const isCurrent = head?.trim() === '*'
        if (isCurrent) current = name ?? null
        return {
          name: name ?? '',
          current: isCurrent,
          commit: commit ?? '',
          subject: subject ?? '',
        }
      })
    return { isRepo: true, current, branches }
  }

  async branchMutation(input: {
    action: 'create' | 'checkout' | 'delete'
    name: string
    from?: string
    force?: boolean
  }): Promise<{ action: string; branch: string; output: string }> {
    if (!(await this.isRepo())) {
      throw new Error(
        'The working directory is not a Git repository. Initialize a repository before working with branches.',
      )
    }
    const branch = validateBranchName(input.name)
    if (input.action === 'create') {
      const args = ['switch', '-c', branch]
      if (input.from?.trim()) {
        args.push(validateBranchName(input.from))
      }
      const res = await this.runGit(args)
      return {
        action: 'create',
        branch,
        output: (res.stdout || res.stderr).trim(),
      }
    }
    if (input.action === 'checkout') {
      const res = await this.runGit(['switch', '--', branch])
      return {
        action: 'checkout',
        branch,
        output: (res.stdout || res.stderr).trim(),
      }
    }
    const flag = input.force ? '-D' : '-d'
    const res = await this.runGit(['branch', flag, '--', branch])
    return {
      action: 'delete',
      branch,
      output: (res.stdout || res.stderr).trim(),
    }
  }

  async commit(input: {
    message: string
    files?: string[]
    stageAll?: boolean
    authorName?: string
    authorEmail?: string
  }): Promise<{
    hash: string
    shortHash: string
    branch: string | null
    message: string
    output: string
  }> {
    if (!(await this.isRepo())) {
      throw new Error('The working directory is not a Git repository.')
    }
    const message = input.message.trim()
    if (!message || message.length > 500) {
      throw new Error('The commit message must be 1 to 500 characters.')
    }

    if (Array.isArray(input.files) && input.files.length > 0) {
      const safeRelPaths: string[] = []
      for (const p of input.files) {
        const abs = await resolveInsideReal(this.config.workspaceDir, p.trim())
        const rel = toPosix(relative(this.config.workspaceDir, abs))
        if (!rel || rel === '..' || rel.startsWith('../')) throw new Error(`Invalid file path to approve: "${p}".`)
        safeRelPaths.push(rel)
      }
      await this.runGit(['add', '--', ...safeRelPaths])
    } else if (input.stageAll) {
      await this.runGit(['add', '-A'])
    }

    const authorName = (input.authorName?.trim() || 'MCP-AIO Agent').slice(0, 80)
    const authorEmail = (input.authorEmail?.trim() || 'agent@mcp-aio.local').slice(0, 120)
    const res = await this.runGit([
      '-c',
      `user.name=${authorName}`,
      '-c',
      `user.email=${authorEmail}`,
      'commit',
      '-m',
      message,
    ])
    const shaRes = await this.runGit(['rev-parse', 'HEAD'])
    const hash = shaRes.stdout.trim()
    const st = await this.status()
    return {
      hash,
      shortHash: hash.slice(0, 8),
      branch: st.branch,
      message,
      output: (res.stdout || res.stderr).trim(),
    }
  }
}
