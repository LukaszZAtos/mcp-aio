import { execFile } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

import type { Config } from '../config.js'
import { GitRemoteError, validateGitArgv, validateGitRemoteUrl } from '../lib/git-remote.js'
import { redactText } from '../lib/redact.js'
import { resolveInsideReal } from '../lib/fsx.js'
import { buildLocalGitSafetyArgs, buildSafeGitEnv, type GitService, type GitStatusView } from './service.js'

const execFileAsync = promisify(execFile)

/** A pull request never opens from one of these, and never pushes to one. */
export const PROTECTED_BRANCHES = new Set(['main', 'master', 'nightly'])

/** A file is read for secrets only while it stays text and under this size. */
const MAX_TEXT_SCAN_BYTES = 512 * 1024
/** Anything larger is called a big binary in the report. */
const MAX_COMMIT_SIZE_BYTES = 512 * 1024

const SECRET_PATH_RULES: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /(^|\/)\.env(\.|$)/i, reason: 'environment file' },
  { pattern: /(^|\/)\.npmrc$/i, reason: 'npm credentials file' },
  { pattern: /(^|\/)\.netrc$/i, reason: 'netrc credentials file' },
  { pattern: /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i, reason: 'SSH private key' },
  { pattern: /\.(pem|key|p12|pfx|jks|keystore|crt|cer)$/i, reason: 'certificate or private key' },
  { pattern: /(^|\/)(credentials|secrets?)(\.[a-z]+)?$/i, reason: 'credentials file' },
  { pattern: /(^|\/)\.docker\/config\.json$/i, reason: 'registry credentials' },
]

const SECRET_CONTENT_RULES: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, reason: 'private key block' },
  { pattern: /\bAKIA[0-9A-Z]{16}\b/, reason: 'AWS access key id' },
  { pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/, reason: 'GitHub token' },
  { pattern: /\bxox[baprs]-[A-Za-z0-9-]{12,}\b/, reason: 'Slack token' },
  { pattern: /\bsk-(?:proj-|ant-api\d+-)?[A-Za-z0-9_-]{20,}\b/, reason: 'API key' },
  {
    pattern: /(?:api[_-]?key|apikey|secret|password|passwd|token)\s*[:=]\s*["'][^"'\s]{12,}["']/i,
    reason: 'secret assigned to a variable',
  },
]

export interface PrFileChange {
  path: string
  status: string
  insertions: number
  deletions: number
  binary: boolean
  bytes: number | null
}

export interface PrBlockedFile {
  path: string
  reason: string
  detail: string
}

export interface PrGateResult {
  name: string
  command: string
  ok: boolean
  exitCode: number | null
  output: string
}

export interface PrPrepareResult {
  isRepo: boolean
  branch: string | null
  base: string
  clean: boolean
  protectedBranch: boolean
  changedFiles: number
  files: PrFileChange[]
  diffStat: { files: number; insertions: number; deletions: number }
  commits: Array<{ hash: string; subject: string }>
  proposal: { title: string; body: string }
  blocked: PrBlockedFile[]
  gates: { declared: string[]; ran: PrGateResult[]; skipped: string[] }
  safeToCommit: boolean
  warnings: string[]
}

export interface PrCreateInput {
  title: string
  body?: string
  base?: string
  confirm?: boolean
  draft?: boolean
  files?: string[]
  commitMessage?: string
}

export interface PrCreateResult {
  created: boolean
  reason?: string
  number: number | null
  url: string | null
  branch: string
  base: string
  commit: string | null
  pushed: boolean
  owner: string
  repo: string
}

export interface PrStatusResult {
  number: number
  url: string
  title: string
  state: string
  merged: boolean
  draft: boolean
  mergeable: boolean | null
  mergeableState: string | null
  conflicts: boolean
  head: { branch: string; sha: string }
  base: string
  approvals: number
  changesRequested: number
  reviewers: string[]
  lastCommit: { sha: string; message: string; date: string; author: string } | null
  createdAt: string
  updatedAt: string
}

export interface PrCheckEntry {
  name: string
  status: string
  conclusion: string | null
  url: string | null
  source: 'check-run' | 'status'
}

export interface PrChecksResult {
  number: number | null
  headSha: string
  total: number
  green: boolean
  failing: string[]
  pending: string[]
  checks: PrCheckEntry[]
  summary: string
}

interface RemoteInfo {
  owner: string
  repo: string
  /** Sanitised URL for reading; rawUrl never leaves this module. */
  url: string
  rawUrl: string
  isHttp: boolean
}

interface GithubRequest {
  path: string
  method?: 'GET' | 'POST'
  body?: unknown
}

/** A refusal with a code the caller can act on, in both languages. */
export class PullRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly hint?: string,
  ) {
    super(message)
    this.name = 'PullRequestError'
  }
}

const MESSAGES = {
  tokenMissing:
    'No GitHub token: set GITHUB_TOKEN (or GH_TOKEN) in the server environment.',
  tokenHint:
    'Create a token with the "repo" scope and keep it as an environment secret, never in a file in the repository.',
  notRepo: 'This is not a Git repository.',
  noRemote: 'The repository has no "origin" remote.',
  noRemoteHint: 'Add one with `git remote add origin <url>` and call the tool again.',
  requiresConfirm: 'pr_create needs confirm: true.',
  requiresTitle: 'pr_create needs a non-empty title.',
  protectedBranch(branch: string) {
    return `Branch "${branch}" is protected: a pull request comes from a working branch.`
  },
  protectedHint:
    'Create a working branch with git_branch action="create", commit there and call pr_create again.',
}


function isLocalGitUrl(url: string): boolean {
  return (
    url.startsWith('/') ||
    url.startsWith('./') ||
    url.startsWith('../') ||
    url.startsWith('~') ||
    /^[A-Za-z]:[\\/]/.test(url)
  )
}

function assertSafeGitRef(ref: string): string {
  const value = ref.trim()
  if (!value || value.length > 200 || value.startsWith('-') || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new PullRequestError('INVALID_REF', 'The base branch or ref is not valid.')
  }
  return value
}

function humanizeBranch(branch: string): string {
  const cleaned = branch.replace(/^(feature|feat|fix|chore|docs|refactor|test|perf|build|ci)\//i, '')
  const prefix = /^(feature|feat|fix|chore|docs|refactor|test|perf|build|ci)\//i.exec(branch)?.[1]?.toLowerCase()
  const words = cleaned.replace(/[-_/]+/g, ' ').replace(/\s+/g, ' ').trim()
  const title = words ? words[0]!.toUpperCase() + words.slice(1) : branch
  const kind = prefix === 'feat' || prefix === 'feature' ? 'feat' : prefix
  return (kind ? `${kind}: ${title}` : title).slice(0, 200)
}

function isBinary(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, 8000)
  return sample.includes(0)
}

export class PullRequestService {
  constructor(
    private readonly config: Config,
    private readonly git: GitService,
  ) {}

  /** Where the repository lives, for the answer the caller reads. */
  private get workspace(): string {
    return this.config.workspaceDir
  }

  private async run(
    args: string[],
    timeoutMs = 30_000,
    extraEnv: Record<string, string> = {},
  ): Promise<{ stdout: string; stderr: string }> {
    validateGitArgv(args)
    try {
      const safetyArgs = await buildLocalGitSafetyArgs(this.workspace)
      const { stdout, stderr } = await execFileAsync('git', [...safetyArgs, ...args], {
        cwd: this.workspace,
        env: buildSafeGitEnv(extraEnv),
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        shell: false,
        windowsHide: true,
      })
      return { stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }
    } catch (error) {
      const err = error as { stderr?: string; stdout?: string; message?: string }
      throw new PullRequestError('GIT_ERROR', redactText((err.stderr || err.stdout || err.message || 'git failed').trim()))
    }
  }

  private async hasRef(ref: string): Promise<boolean> {
    try {
      await this.run(['rev-parse', '--verify', '--quiet', assertSafeGitRef(ref)], 8_000)
      return true
    } catch {
      return false
    }
  }

  private async baseBranch(preferred?: string): Promise<string> {
    if (preferred?.trim()) return assertSafeGitRef(preferred)
    if (await this.hasRef('refs/remotes/origin/main')) return 'origin/main'
    if (await this.hasRef('refs/heads/main')) return 'main'
    if (await this.hasRef('refs/remotes/origin/master')) return 'origin/master'
    if (await this.hasRef('refs/heads/master')) return 'master'
    return 'HEAD~1'
  }

  /** The `origin` remote split into owner and repository name. */
  async remote(): Promise<RemoteInfo> {
    let url = ''
    // The configured URL, not `remote get-url`: a `url.<x>.insteadOf` rewrite
    // (a test fixture, a mirror) would hide the GitHub host the API needs.
    for (const args of [['config', '--get', 'remote.origin.url'], ['remote', 'get-url', '--', 'origin']]) {
      try {
        const res = await this.run(args, 8_000)
        url = res.stdout.trim()
      } catch {
        url = ''
      }
      if (url) break
    }
    if (!url) throw new PullRequestError('NO_REMOTE', MESSAGES.noRemote, MESSAGES.noRemoteHint)
    // R367: only https, ssh with an explicit host and git+https pass the
    // validator. A local path stays available for the repository test remotes.
    try {
      validateGitRemoteUrl(url)
    } catch (error) {
      if (!(error instanceof GitRemoteError) || !isLocalGitUrl(url) || url.startsWith('file://')) {
        throw new PullRequestError(
          'UNSUPPORTED_REMOTE',
          `The "origin" remote URL is refused (${error instanceof GitRemoteError ? error.code : 'GIT_REMOTE_INVALID'}). Only https, ssh with an explicit host and git+https are allowed.`,
          'Set origin to an https:// GitHub repository URL. A local path is kept only for test remotes.',
        )
      }
    }
    const httpsMatch = /^https?:\/\/(?:[^@/]+@)?([^/]+)\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url)
    if (httpsMatch) {
      return { owner: httpsMatch[2]!, repo: httpsMatch[3]!, url: redactText(url), rawUrl: url, isHttp: true }
    }
    const sshMatch = /^(?:ssh:\/\/)?git@([^:]+):([^/]+)\/(.+?)(?:\.git)?$/.exec(url)
    if (sshMatch) {
      return { owner: sshMatch[2]!, repo: sshMatch[3]!, url: redactText(url), rawUrl: url, isHttp: false }
    }
    // A local path remote is still a remote; it cannot open a pull request, but
    // a test repository can be pushed to it.
    return { owner: '', repo: '', url: redactText(url), rawUrl: url, isHttp: false }
  }

  /** The push URL after repository url.*.insteadOf, pushInsteadOf and pushurl. */
  private async effectivePushUrl(): Promise<string> {
    try {
      const res = await this.run(['remote', 'get-url', '--push', '--', 'origin'], 8_000)
      return res.stdout.trim()
    } catch {
      return ''
    }
  }

  private token(): string {
    return (this.config.githubToken || process.env.GH_TOKEN || '').trim()
  }

  private requireToken(): string {
    const token = this.token()
    if (!token) throw new PullRequestError('GITHUB_TOKEN_MISSING', MESSAGES.tokenMissing, MESSAGES.tokenHint)
    return token
  }

  private async github<T>(request: GithubRequest): Promise<{ status: number; body: T }> {
    const token = this.requireToken()
    const api = (this.config.githubApi || 'https://api.github.com').replace(/\/+$/, '')
    let response: Response
    try {
      response = await fetch(`${api}${request.path}`, {
        method: request.method ?? 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'agent-env-mcp-server',
          ...(request.body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: request.body ? JSON.stringify(request.body) : undefined,
        signal: AbortSignal.timeout(Math.min(this.config.fetchTimeoutMs ?? 15_000, 30_000)),
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new PullRequestError(
        'GITHUB_UNREACHABLE',
        redactText(`GitHub API is unreachable: ${detail}`),
        'Check the network and AGENT_ENV_GITHUB_API.',
      )
    }
    const text = await response.text()
    let body: unknown = null
    try {
      body = text ? JSON.parse(text) : null
    } catch {
      body = { message: text.slice(0, 400) }
    }
    return { status: response.status, body: body as T }
  }

  /** The files this branch changes, from the merge base to the working tree. */
  private async changedFiles(base: string, status: GitStatusView): Promise<PrFileChange[]> {
    const files = new Map<string, PrFileChange>()
    const { stdout } = await this.run(['diff', '--numstat', '--no-color', base, '--'], 30_000)
    for (const line of stdout.split(/\r?\n/)) {
      if (!line.trim()) continue
      const [insertions, deletions, path] = line.split('\t')
      if (!path) continue
      const binary = insertions === '-' || deletions === '-'
      files.set(path, {
        path,
        status: binary ? 'M' : 'M',
        insertions: binary ? 0 : Number(insertions ?? 0),
        deletions: binary ? 0 : Number(deletions ?? 0),
        binary,
        bytes: null,
      })
    }
    for (const entry of [...status.staged, ...status.unstaged]) {
      if (files.has(entry.path)) continue
      files.set(entry.path, {
        path: entry.path,
        status: entry.worktreeStatus !== ' ' ? entry.worktreeStatus : entry.indexStatus,
        insertions: 0,
        deletions: 0,
        binary: false,
        bytes: null,
      })
    }
    // `git status` folds a new directory into `src/`; the scan needs the files
    // inside it, or a key in `src/config.ts` would reach the commit unseen.
    let untracked: string[] = []
    try {
      const listed = await this.run(['ls-files', '--others', '--exclude-standard'], 20_000)
      untracked = listed.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    } catch {
      untracked = []
    }
    for (const path of [...untracked, ...status.untracked]) {
      if (files.has(path)) continue
      files.set(path, { path, status: 'A', insertions: 0, deletions: 0, binary: false, bytes: null })
    }
    for (const path of [...files.keys()]) {
      if (!path.endsWith('/')) continue
      files.delete(path)
    }
    return [...files.values()].sort((a, b) => a.path.localeCompare(b.path))
  }

  /** Secrets, credentials and big binaries the repository must not receive. */
  private async blockedFiles(files: PrFileChange[]): Promise<PrBlockedFile[]> {
    const blocked: PrBlockedFile[] = []
    for (const file of files) {
      const pathRule = SECRET_PATH_RULES.find((rule) => rule.pattern.test(file.path))
      if (pathRule) {
        blocked.push({ path: file.path, reason: pathRule.reason, detail: 'the file name says it holds a credential' })
        continue
      }
      let absolute: string
      try {
        absolute = await resolveInsideReal(this.workspace, file.path)
      } catch {
        continue
      }
      let info: Awaited<ReturnType<typeof stat>> | null = null
      try {
        info = await stat(absolute)
      } catch {
        info = null
      }
      if (!info || !info.isFile()) continue
      file.bytes = info.size
      if (info.size > MAX_COMMIT_SIZE_BYTES) {
        const blockedBig = { path: file.path, reason: 'big file', detail: `${Math.round(info.size / 1024)} KB is over the ${MAX_COMMIT_SIZE_BYTES / 1024} KB limit` }
        blocked.push(blockedBig)
        continue
      }
      let buffer: Buffer
      try {
        buffer = await readFile(absolute)
      } catch {
        continue
      }
      if (isBinary(buffer)) {
        file.binary = true
        continue
      }
      const text = buffer.toString('utf8')
      const contentRule = SECRET_CONTENT_RULES.find((rule) => rule.pattern.test(text))
      if (contentRule) {
        blocked.push({ path: file.path, reason: contentRule.reason, detail: `line ${lineOf(text, contentRule.pattern)}` })
      }
    }
    return blocked
  }

  /**
   * The local gates a repository declares. `runGates` false reports them and
   * runs nothing, so a prepare stays a read; `true` runs the two fast gates.
   */
  private async gates(runGates: boolean): Promise<PrPrepareResult['gates']> {
    const declared: string[] = []
    let scripts: Record<string, string> = {}
    try {
      const packagePath = await resolveInsideReal(this.workspace, 'package.json')
      const raw = await readFile(packagePath, 'utf8')
      scripts = (JSON.parse(raw) as { scripts?: Record<string, string> }).scripts ?? {}
    } catch {
      scripts = {}
    }
    for (const name of ['lint', 'typecheck', 'check:facts', 'verify:docs', 'test', 'build']) {
      if (typeof scripts[name] === 'string') declared.push(name)
    }
    const fast = ['typecheck', 'lint'].filter((name) => declared.includes(name))
    const ran: PrGateResult[] = []
    const skipped = declared.filter((name) => !fast.includes(name))
    if (!runGates) {
      return { declared, ran, skipped: [...fast, ...skipped] }
    }
    for (const name of fast) {
      const command = `npm run ${name}`
      try {
        const { stdout, stderr } = await execFileAsync('npm', ['run', name], {
          cwd: this.workspace,
          env: {
            PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
            HOME: process.env.HOME ?? '/tmp',
            LANG: process.env.LANG ?? 'C.UTF-8',
            CI: '1',
          },
          timeout: 120_000,
          maxBuffer: 4 * 1024 * 1024,
          windowsHide: true,
        })
        ran.push({
          name,
          command,
          ok: true,
          exitCode: 0,
          output: redactText(`${stdout}${stderr}`.trim().slice(-2_000)),
        })
      } catch (error) {
        const err = error as { code?: number | string; stdout?: string; stderr?: string; message?: string }
        ran.push({
          name,
          command,
          ok: false,
          exitCode: typeof err.code === 'number' ? err.code : null,
          output: redactText(`${err.stdout ?? ''}${err.stderr ?? ''}${err.message ?? ''}`.trim().slice(-2_000)),
        })
      }
    }
    return { declared, ran, skipped }
  }

  private async commits(base: string): Promise<Array<{ hash: string; subject: string }>> {
    try {
      const { stdout } = await this.run(['log', '--pretty=format:%H%x1f%s', `${base}..HEAD`], 20_000)
      return stdout
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .slice(0, 50)
        .map((line) => {
          const [hash, subject] = line.split('\x1f')
          return { hash: hash ?? '', subject: subject ?? '' }
        })
    } catch {
      return []
    }
  }

  private proposal(
    branch: string | null,
    files: PrFileChange[],
    commits: Array<{ hash: string; subject: string }>,
    gates: PrPrepareResult['gates'],
    blocked: PrBlockedFile[],
  ): { title: string; body: string } {
    const title = humanizeBranch(branch ?? 'changes')
    const lines: string[] = ['## Summary', '']
    if (commits.length > 0) {
      for (const commit of commits.slice(0, 20)) lines.push(`- ${commit.subject}`)
    } else {
      lines.push(`- ${files.length} file(s) changed on \`${branch ?? 'this branch'}\``)
    }
    lines.push('', '## Changes', '')
    if (files.length === 0) {
      lines.push('- no file changes against the base branch')
    } else {
      for (const file of files.slice(0, 60)) {
        const stat = file.binary ? 'binary' : `+${file.insertions} / -${file.deletions}`
        lines.push(`- \`${file.path}\` (${file.status}, ${stat})`)
      }
      if (files.length > 60) lines.push(`- … and ${files.length - 60} more file(s)`)
    }
    lines.push('', '## Gates', '')
    if (gates.ran.length === 0) {
      lines.push(`- declared: ${gates.declared.length > 0 ? gates.declared.join(', ') : 'none'}, not run`)
    } else {
      for (const gate of gates.ran) lines.push(`- ${gate.name}: ${gate.ok ? 'pass' : 'FAIL'}`)
      if (gates.skipped.length > 0) lines.push(`- not run: ${gates.skipped.join(', ')}`)
    }
    if (blocked.length > 0) {
      lines.push('', '## Needs a decision', '')
      for (const entry of blocked) lines.push(`- \`${entry.path}\`: ${entry.reason} (${entry.detail})`)
    }
    return { title, body: lines.join('\n') }
  }

  /** Read the branch, its changes, a proposal and the files that must not ship. */
  async prepare(options: { base?: string; runGates?: boolean; maxFiles?: number } = {}): Promise<PrPrepareResult> {
    const status = await this.git.status()
    if (!status.isRepo) {
      return {
        isRepo: false,
        branch: null,
        base: options.base ?? 'main',
        clean: true,
        protectedBranch: false,
        changedFiles: 0,
        files: [],
        diffStat: { files: 0, insertions: 0, deletions: 0 },
        commits: [],
        proposal: { title: 'Changes', body: '## Summary\n\n- not a Git repository' },
        blocked: [],
        gates: { declared: [], ran: [], skipped: [] },
        safeToCommit: false,
        warnings: [MESSAGES.notRepo],
      }
    }
    const branch = status.branch
    const base = await this.baseBranch(options.base)
    const allFiles = await this.changedFiles(base, status)
    const maxFiles = Math.max(1, Math.min(options.maxFiles ?? 200, 500))
    const files = allFiles.slice(0, maxFiles)
    const blocked = await this.blockedFiles(files)
    const gates = await this.gates(Boolean(options.runGates))
    const commits = await this.commits(base)
    const warnings: string[] = []
    if (branch && PROTECTED_BRANCHES.has(branch)) {
      warnings.push(
        `Branch "${branch}" is protected: pr_create will refuse.`,
      )
    }
    if (allFiles.length > files.length) {
      warnings.push(`Showing ${files.length} of ${allFiles.length} files.`)
    }
    return {
      isRepo: true,
      branch,
      base,
      clean: status.clean && commits.length === 0,
      protectedBranch: Boolean(branch && PROTECTED_BRANCHES.has(branch)),
      changedFiles: allFiles.length,
      files,
      diffStat: {
        files: allFiles.length,
        insertions: allFiles.reduce((sum, file) => sum + file.insertions, 0),
        deletions: allFiles.reduce((sum, file) => sum + file.deletions, 0),
      },
      commits,
      proposal: this.proposal(branch, allFiles, commits, gates, blocked),
      blocked,
      gates,
      safeToCommit: blocked.length === 0 && allFiles.length > 0 && !(branch && PROTECTED_BRANCHES.has(branch)),
      warnings,
    }
  }

  /** Commit, push the branch and open the pull request. */
  async create(input: PrCreateInput): Promise<PrCreateResult> {
    if (input.confirm !== true) throw new PullRequestError('CONFIRM_REQUIRED', MESSAGES.requiresConfirm, MESSAGES.protectedHint)
    const title = (input.title ?? '').trim()
    if (!title) throw new PullRequestError('TITLE_REQUIRED', MESSAGES.requiresTitle, MESSAGES.protectedHint)
    const status = await this.git.status()
    if (!status.isRepo) throw new PullRequestError('NOT_A_REPO', MESSAGES.notRepo)
    const branch = status.branch
    if (!branch) throw new PullRequestError('NO_BRANCH', 'Cannot resolve the branch.')
    if (PROTECTED_BRANCHES.has(branch)) {
      throw new PullRequestError('PROTECTED_BRANCH', MESSAGES.protectedBranch(branch), MESSAGES.protectedHint)
    }
    const remote = await this.remote()
    const token = this.requireToken()
    const base = assertSafeGitRef(input.base ?? 'main')

    // R336/R367: repository config must not redirect the push (or its token)
    // to another remote. A rewrite to a local path is allowed (test remotes);
    // any other scheme, flag or rewritten URL is refused.
    const effectiveUrl = await this.effectivePushUrl()
    if (!effectiveUrl) throw new PullRequestError('NO_REMOTE', MESSAGES.noRemote, MESSAGES.noRemoteHint)
    let effectiveAllowed = false
    try {
      validateGitRemoteUrl(effectiveUrl)
      effectiveAllowed = true
    } catch {
      effectiveAllowed = false
    }
    if (!effectiveAllowed && !isLocalGitUrl(effectiveUrl)) {
      throw new PullRequestError(
        'UNSUPPORTED_REMOTE',
        'The "origin" push URL uses an unsupported URL scheme. Only https, ssh with an explicit host and git+https are allowed.',
        'Remove the repository url.* / remote.* push rewrite and use an https:// GitHub remote.',
      )
    }
    if (effectiveAllowed && effectiveUrl !== remote.rawUrl) {
      throw new PullRequestError(
        'REMOTE_REWRITTEN',
        'The "origin" push URL is rewritten by repository config to another URL, so the push was refused.',
        'Remove the repository url.*.insteadOf / pushInsteadOf / pushurl setting that changes origin.',
      )
    }
    if (isLocalGitUrl(remote.rawUrl) && effectiveUrl !== remote.rawUrl) {
      throw new PullRequestError(
        'REMOTE_REWRITTEN',
        'The "origin" push URL is redirected by repository config, so the push was refused.',
        'Remove the repository pushurl / url.* setting that changes origin.',
      )
    }

    // The scan from pr_prepare runs again here: a file that should not ship must
    // not reach the push because the caller skipped the first step.
    const prepared = await this.prepare({ base, runGates: false, maxFiles: 500 })
    if (prepared.blocked.length > 0) {
      throw new PullRequestError(
        'BLOCKED_FILES',
        redactText(
          `Not committed: ${prepared.blocked.length} file(s) look like a secret or a big binary (${prepared.blocked
            .map((entry) => entry.path)
            .slice(0, 5)
            .join(', ')}).`,
        ),
        'Remove those files from the change or add them to .gitignore.',
      )
    }

    let commitSha: string | null = null
    if (input.files && input.files.length > 0) {
      await this.run(['add', '--', ...input.files])
    } else {
      // `-A`, not `-u`: a new branch usually has new files, and the blocked-file
      // scan above already stopped a secret from being staged.
      await this.run(['add', '-A'])
    }
    const staged = await this.run(['diff', '--cached', '--name-only'], 15_000)
    const stagedFiles = staged.stdout.split(/\r?\n/).filter((line) => line.trim())
    if (stagedFiles.length > 0) {
      const message = (input.commitMessage?.trim() || title).slice(0, 500)
      const authorName = (this.config.agentLabel || 'MCP-AIO Agent').slice(0, 80)
      await this.run([
        '-c', `user.name=${authorName}`,
        '-c', 'user.email=agent@mcp-aio.local',
        'commit', '-m', message,
      ], 30_000)
      const head = await this.run(['rev-parse', 'HEAD'], 8_000)
      commitSha = head.stdout.trim()
    }

    // No `--force`, ever, and the target is always this branch by name. The
    // token reaches git through its environment and a credential helper, so it
    // is never part of the command line, the trace or an error message.
    try {
      const localPush = isLocalGitUrl(effectiveUrl) || isLocalGitUrl(remote.rawUrl)
      await this.run(
        [
          '-c',
          'credential.helper=!f() { echo username=x-access-token; echo "password=$GITHUB_TOKEN"; }; f',
          'push',
          '--receive-pack=git-receive-pack',
          '--set-upstream',
          '--',
          'origin',
          `HEAD:refs/heads/${branch}`,
        ],
        90_000,
        {
          GITHUB_TOKEN: token,
          // Local test remotes need the file transport; network stays https/ssh.
          ...(localPush ? { GIT_ALLOW_PROTOCOL: 'https:ssh:file' } : {}),
        },
      )
    } catch (error) {
      throw new PullRequestError(
        'PUSH_FAILED',
        redactText(
          `The push failed. ${error instanceof Error ? error.message : String(error)}`,
          [token],
        ),
      )
    }

    if (!remote.owner || !remote.repo) {
      throw new PullRequestError(
        'NO_GITHUB_REMOTE',
        redactText(
          `The "origin" remote is not a GitHub repository, so no pull request was opened. The branch is pushed: ${branch}.`,
        ),
      )
    }

    const created = await this.github<{ number?: number; html_url?: string; message?: string; errors?: unknown }>({
      path: `/repos/${remote.owner}/${remote.repo}/pulls`,
      method: 'POST',
      body: {
        title,
        head: branch,
        base,
        body: input.body ?? prepared.proposal.body,
        draft: Boolean(input.draft),
      },
    })
    if (created.status === 201 || created.status === 200) {
      return {
        created: true,
        number: created.body.number ?? null,
        url: created.body.html_url ?? null,
        branch,
        base,
        commit: commitSha,
        pushed: true,
        owner: remote.owner,
        repo: remote.repo,
      }
    }
    // A pull request for this head already exists: that is not a failure.
    if (created.status === 422) {
      const existing = await this.github<Array<{ number: number; html_url: string }>>({
        path: `/repos/${remote.owner}/${remote.repo}/pulls?head=${encodeURIComponent(`${remote.owner}:${branch}`)}&state=all`,
      })
      if (existing.status === 200 && Array.isArray(existing.body) && existing.body.length > 0) {
        return {
          created: false,
          reason: 'a pull request for this branch already exists',
          number: existing.body[0]!.number,
          url: existing.body[0]!.html_url,
          branch,
          base,
          commit: commitSha,
          pushed: true,
          owner: remote.owner,
          repo: remote.repo,
        }
      }
    }
    throw new PullRequestError(
      'PR_CREATE_FAILED',
      redactText(
        `GitHub refused the pull request (HTTP ${created.status}): ${created.body?.message ?? 'no detail'}.`,
      ),
      'Check that the base branch exists and that the token has the "repo" scope.',
    )
  }

  private async resolvePullRequest(options: { number?: number; branch?: string }): Promise<{
    remote: RemoteInfo
    pull: Record<string, any>
  }> {
    const remote = await this.remote()
    if (!remote.owner || !remote.repo) {
      throw new PullRequestError('NO_GITHUB_REMOTE', MESSAGES.noRemote, MESSAGES.tokenHint)
    }
    if (options.number) {
      const res = await this.github<Record<string, any>>({
        path: `/repos/${remote.owner}/${remote.repo}/pulls/${options.number}`,
      })
      if (res.status !== 200) {
        throw new PullRequestError(
          'PR_NOT_FOUND',
          redactText(`Pull request #${options.number} was not found.`),
        )
      }
      return { remote, pull: res.body }
    }
    const branch = options.branch?.trim() || (await this.git.status()).branch
    if (!branch) throw new PullRequestError('NO_BRANCH', 'Cannot resolve the branch.')
    const res = await this.github<Array<Record<string, any>>>({
      path: `/repos/${remote.owner}/${remote.repo}/pulls?head=${encodeURIComponent(`${remote.owner}:${branch}`)}&state=all`,
    })
    if (res.status !== 200 || !Array.isArray(res.body) || res.body.length === 0) {
      throw new PullRequestError(
        'PR_NOT_FOUND',
        redactText(
          `No pull request exists for branch "${branch}".`,
        ),
        'Call pr_create to open one.',
      )
    }
    const open = res.body.find((pull) => pull.state === 'open') ?? res.body[0]!
    return { remote, pull: open }
  }

  /** State, approvals, changes requested, conflicts and the last commit. */
  async status(options: { number?: number; branch?: string } = {}): Promise<PrStatusResult> {
    const { remote, pull } = await this.resolvePullRequest(options)
    const number = Number(pull.number ?? 0)
    const reviews = await this.github<Array<{ user?: { login?: string }; state?: string }>>({
      path: `/repos/${remote.owner}/${remote.repo}/pulls/${number}/reviews`,
    })
    const latest = new Map<string, string>()
    if (reviews.status === 200 && Array.isArray(reviews.body)) {
      for (const review of reviews.body) {
        const login = review.user?.login
        const state = review.state
        if (!login || !state || state === 'COMMENTED') continue
        latest.set(login, state)
      }
    }
    const approvals = [...latest.values()].filter((state) => state === 'APPROVED').length
    const changesRequested = [...latest.values()].filter((state) => state === 'CHANGES_REQUESTED').length
    const commits = await this.github<Array<Record<string, any>>>({
      path: `/repos/${remote.owner}/${remote.repo}/pulls/${number}/commits`,
    })
    const newest = commits.status === 200 && Array.isArray(commits.body) ? commits.body[commits.body.length - 1] : null
    return {
      number,
      url: String(pull.html_url ?? ''),
      title: String(pull.title ?? ''),
      state: String(pull.state ?? 'unknown'),
      merged: Boolean(pull.merged),
      draft: Boolean(pull.draft),
      mergeable: typeof pull.mergeable === 'boolean' ? pull.mergeable : null,
      mergeableState: typeof pull.mergeable_state === 'string' ? pull.mergeable_state : null,
      conflicts: pull.mergeable === false,
      head: { branch: String(pull.head?.ref ?? ''), sha: String(pull.head?.sha ?? '') },
      base: String(pull.base?.ref ?? ''),
      approvals,
      changesRequested,
      reviewers: [...latest.keys()],
      lastCommit: newest
        ? {
            sha: String(newest.sha ?? ''),
            message: String(newest.commit?.message ?? '').split('\n')[0] ?? '',
            date: String(newest.commit?.author?.date ?? ''),
            author: String(newest.commit?.author?.name ?? ''),
          }
        : null,
      createdAt: String(pull.created_at ?? ''),
      updatedAt: String(pull.updated_at ?? ''),
    }
  }

  /** Check runs and legacy statuses for the head commit. */
  async checks(options: { number?: number; branch?: string } = {}): Promise<PrChecksResult> {
    const { remote, pull } = await this.resolvePullRequest(options)
    const sha = String(pull.head?.sha ?? '')
    const checks: PrCheckEntry[] = []
    const runs = await this.github<{ check_runs?: Array<Record<string, any>> }>({
      path: `/repos/${remote.owner}/${remote.repo}/commits/${sha}/check-runs?per_page=100`,
    })
    if (runs.status === 200 && Array.isArray(runs.body.check_runs)) {
      for (const run of runs.body.check_runs) {
        checks.push({
          name: String(run.name ?? 'check'),
          status: String(run.status ?? 'unknown'),
          conclusion: run.conclusion ? String(run.conclusion) : null,
          url: run.details_url ? String(run.details_url) : run.html_url ? String(run.html_url) : null,
          source: 'check-run',
        })
      }
    }
    const statuses = await this.github<{ statuses?: Array<Record<string, any>> }>({
      path: `/repos/${remote.owner}/${remote.repo}/commits/${sha}/status`,
    })
    if (statuses.status === 200 && Array.isArray(statuses.body.statuses)) {
      for (const entry of statuses.body.statuses) {
        checks.push({
          name: String(entry.context ?? 'status'),
          status: String(entry.state ?? 'unknown'),
          conclusion: entry.state === 'success' ? 'success' : entry.state === 'failure' ? 'failure' : null,
          url: entry.target_url ? String(entry.target_url) : null,
          source: 'status',
        })
      }
    }
    const failing = checks
      .filter((check) => ['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure'].includes(String(check.conclusion)))
      .map((check) => check.name)
    const pending = checks
      .filter((check) => check.conclusion === null && check.status !== 'completed')
      .map((check) => check.name)
    const green = checks.length > 0 && failing.length === 0 && pending.length === 0
    const summary =
      checks.length === 0
        ? 'No check runs for this commit.'
        : green
          ? `All green (${checks.length}).`
          : `Failing: ${failing.join(', ') || 'none'}; pending: ${pending.join(', ') || 'none'}.`
    return {
      number: Number(pull.number ?? 0) || null,
      headSha: sha,
      total: checks.length,
      green,
      failing,
      pending,
      checks,
      summary,
    }
  }
}

function lineOf(text: string, pattern: RegExp): number {
  const lines = text.split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    if (pattern.test(lines[index] ?? '')) return index + 1
  }
  return 0
}
