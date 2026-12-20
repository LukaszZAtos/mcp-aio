import { execFile } from 'node:child_process'
import { lstat, readFile, readdir } from 'node:fs/promises'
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
 * R292 / T75b: read every workspace `.gitattributes` that can apply (root,
 * nested directories and `.git/info/attributes`) and collect each filter name.
 * Only regular directories inside the workspace are visited; symlinks are not
 * followed. The scan is bounded so a huge workspace cannot stall a local tool.
 */
export async function collectWorkspaceFilterNames(workspaceDir: string): Promise<string[]> {
  const names = new Set<string>()
  const root = resolve(workspaceDir)
  const stack = [root]
  let visited = 0
  const MAX_DIRS = 10_000
  while (stack.length > 0 && visited < MAX_DIRS) {
    const dir = stack.pop()!
    visited += 1
    await readAttributesFile(join(dir, '.gitattributes'), names)
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === '.git') continue
      stack.push(join(dir, entry.name))
    }
  }
  await readAttributesFile(join(root, '.git', 'info', 'attributes'), names)
  return [...names].sort()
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
