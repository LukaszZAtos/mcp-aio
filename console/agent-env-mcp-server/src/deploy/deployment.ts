import { execFile } from 'node:child_process'
import { appendFile, mkdir, readFile, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

import type { Config } from '../config.js'
import { buildSafeGitEnv } from '../git/service.js'
import { validateGitArgv } from '../lib/git-remote.js'
import { redactText } from '../lib/redact.js'
import type { GitService } from '../git/service.js'

const execFileAsync = promisify(execFile)

/** A plan is only usable for this long, and only for the commit it was made on. */
export const PLAN_TTL_MS = 10 * 60_000
/** The deploy never runs `npm run build` or `wrangler deploy` forever. */
const BUILD_TIMEOUT_MS = 300_000
const DEPLOY_TIMEOUT_MS = 300_000
const DRY_RUN_TIMEOUT_MS = 120_000

/** The three secrets the deploy needs. Names only; the values never leave the environment. */
export const DEPLOY_SECRETS = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'AGENV_UI_TOKEN'] as const

const MESSAGES = {
  confirm: 'deploy_run needs confirm: true.',
  confirmHint: 'Read the plan first with deploy_plan, then call deploy_run with confirm: true and its planId.',
  planRequired: 'No plan yet: call deploy_plan first.',
  planStale: `The plan is older than ${PLAN_TTL_MS / 60_000} minutes.`,
  planStaleHint: 'Call deploy_plan again so the plan describes the tree you are about to deploy.',
  planCommit: 'The plan was made on a different commit than HEAD.',
  planCommitHint: 'Call deploy_plan again; a deploy needs a plan for this exact commit.',
  dirty: 'The working tree is dirty: a deploy is refused.',
  dirtyHint: 'Commit the change (git_commit or pr_create) or stash it, then call deploy_plan again.',
  token: 'No Cloudflare API token: set CLOUDFLARE_API_TOKEN in the server environment.',
  tokenHint: 'Create a token with the Workers Scripts: Edit permission and keep it as an environment secret, never in a file.',
  account: 'No Cloudflare account id: set CLOUDFLARE_ACCOUNT_ID in the server environment.',
  accountHint: 'Copy the account id from the Cloudflare dashboard into the environment, never into a file.',
  noConfig: 'No wrangler.jsonc found at the repository root.',
  noConfigHint: 'Add wrangler.jsonc with an "assets" block or set AGENT_ENV_WRANGLER_CONFIG to its path.',
  build: 'The console build failed.',
  deploy: 'The deploy failed.',
  noRepo: 'This is not a Git repository.',
}

export type DeployBlockCode =
  | 'DIRTY_TREE'
  | 'VERSION_MISMATCH'
  | 'NO_ASSETS_DIRECTORY'
  | 'MISSING_SECRETS'
  | 'CI_RED'
  | 'DRY_RUN_FAILED'
  | 'NOT_A_REPO'
  | 'NO_WRANGLER_CONFIG'

export interface DeployBlock {
  code: DeployBlockCode
  detail: string
}

export interface DeployPlanResult {
  planId: string
  createdAt: string
  expiresAt: string
  repo: {
    root: string
    isRepo: boolean
    branch: string | null
    commit: string | null
    shortCommit: string | null
    clean: boolean
    dirtyFiles: string[]
    recentCommits: Array<{ hash: string; subject: string }>
  }
  versions: {
    console: string | null
    facts: string | null
    product: string | null
    consistent: boolean
    expected: string | null
  }
  ci: {
    checked: boolean
    green: boolean | null
    runs: Array<{ id: number; name: string; status: string; conclusion: string | null }>
    note: string
  }
  wrangler: {
    path: string | null
    exists: boolean
    main: string | null
    assetsDirectory: string | null
    assetsSource: 'wrangler' | 'deploy.json' | null
  }
  secrets: Record<(typeof DEPLOY_SECRETS)[number], boolean>
  dryRun: { ran: boolean; ok: boolean | null; exitCode: number | null; summary: string }
  blocked: DeployBlock[]
  recommendation: string
}

export interface DeployRunInput {
  confirm?: boolean
  planId?: string
  confirmedBy?: 'local' | 'agent'
}

export interface DeployRunResult {
  deployed: boolean
  deploymentId: string | null
  url: string | null
  commit: string | null
  branch: string | null
  version: string | null
  confirmedBy: 'local' | 'agent'
  durationMs: number
  build: { ok: boolean; durationMs: number; log: string }
  deploy: { ok: boolean; durationMs: number; log: string }
  historyFile: string
}

export interface DeployHistoryEntry {
  at: string
  commit: string | null
  branch: string | null
  version: string | null
  ok: boolean
  deploymentId: string | null
  url: string | null
  confirmedBy: 'local' | 'agent'
  durationMs: number
  note: string
}

export interface DeployStatusResult {
  deployments: DeployHistoryEntry[]
  total: number
  latest: DeployHistoryEntry | null
  live: { url: string; version: string | null; reachable: boolean; note: string }
  repoVersion: string | null
  needsDeploy: boolean
  note: string
}

export class DeployError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly hint?: string,
  ) {
    super(message)
    this.name = 'DeployError'
  }
}

function secretsFromEnvironment(): Record<(typeof DEPLOY_SECRETS)[number], string> {
  return {
    CLOUDFLARE_API_TOKEN: (process.env.CLOUDFLARE_API_TOKEN ?? '').trim(),
    CLOUDFLARE_ACCOUNT_ID: (process.env.CLOUDFLARE_ACCOUNT_ID ?? '').trim(),
    AGENV_UI_TOKEN: (process.env.AGENV_UI_TOKEN ?? '').trim(),
  }
}

/** JSONC -> JSON: the wrangler file is JSON with comments and trailing commas. */
function stripJsonComments(text: string): string {
  let out = ''
  let inString = false
  let inLine = false
  let inBlock = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!
    const next = text[i + 1]
    if (inLine) {
      if (char === '\n') {
        inLine = false
        out += char
      }
      continue
    }
    if (inBlock) {
      if (char === '*' && next === '/') {
        inBlock = false
        i += 1
      }
      continue
    }
    if (inString) {
      out += char
      if (char === '\\') {
        out += next ?? ''
        i += 1
      } else if (char === '"') {
        inString = false
      }
      continue
    }
    if (char === '"') {
      inString = true
      out += char
      continue
    }
    if (char === '/' && next === '/') {
      inLine = true
      i += 1
      continue
    }
    if (char === '/' && next === '*') {
      inBlock = true
      i += 1
      continue
    }
    out += char
  }
  return out.replace(/,(\s*[}\]])/g, '$1')
}

const DEPLOY_CI_CACHE_TTL_MS = 30_000
const DEPLOY_CI_CACHE_MAX = 16

export class DeploymentService {
  /** The last plan, kept in memory so a fresh call to deploy_run matches it. */
  private lastPlan: { plan: DeployPlanResult; commit: string | null; at: number } | null = null
  /** Bounded short-lived GitHub CI result cache keyed by commit. */
  private readonly ciCache = new Map<string, { at: number; value: DeployPlanResult['ci'] }>()

  constructor(
    private readonly config: Config,
    private readonly git: GitService,
  ) {}

  private get workspace(): string {
    return this.config.workspaceDir
  }

  /** The monorepo root: the folder that holds `console/` and `wrangler.jsonc`. */
  private get root(): string {
    return this.config.deployRepoRoot ? resolve(this.config.deployRepoRoot) : this.workspace
  }

  private get historyFile(): string {
    return this.config.deployHistoryFile
  }

  private get deployUrl(): string {
    return this.config.deployUrl.replace(/\/+$/, '')
  }

  /**
   * The folder `npm run build` runs in: the one that produces the assets
   * directory `wrangler.jsonc` uploads. In this repository that is the root
   * (`./dist/client`), not `console/`; a repository whose assets sit under
   * `console/` still builds in `console/`.
   */
  private async buildDir(): Promise<string> {
    const assets = (await this.wranglerInfo()).assetsDirectory
    if (assets) {
      let dir = resolve(this.root, assets)
      for (let depth = 0; depth < 4; depth += 1) {
        try {
          const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as {
            scripts?: Record<string, string>
          }
          if (pkg.scripts?.build) return dir
        } catch {
          // No package here; climb one level.
        }
        const parent = dirname(dir)
        if (parent === dir || parent.length < this.root.length) break
        dir = parent
      }
    }
    const nested = join(this.root, 'console')
    try {
      await stat(join(nested, 'package.json'))
      return nested
    } catch {
      return this.root
    }
  }

  private async runCommand(
    file: string,
    args: string[],
    options: { cwd: string; timeoutMs: number; env?: NodeJS.ProcessEnv },
  ): Promise<{ stdout: string; stderr: string; code: number }> {
    try {
      const { stdout, stderr } = await execFileAsync(file, args, {
        cwd: options.cwd,
        env: {
          PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
          HOME: process.env.HOME ?? '/tmp',
          LANG: process.env.LANG ?? 'C.UTF-8',
          LC_ALL: 'C.UTF-8',
          GIT_TERMINAL_PROMPT: '0',
          ...options.env,
        },
        timeout: options.timeoutMs,
        maxBuffer: 16 * 1024 * 1024,
        shell: false,
        windowsHide: true,
      })
      return { stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), code: 0 }
    } catch (error) {
      const err = error as { stdout?: string; stderr?: string; message?: string; code?: number | string }
      return {
        stdout: String(err.stdout ?? ''),
        stderr: String(err.stderr ?? err.message ?? ''),
        code: typeof err.code === 'number' ? err.code : 1,
      }
    }
  }

  private wranglerCommand(): string[] {
    return this.config.deployWranglerCommand.split(/\s+/).filter(Boolean)
  }

  private async wranglerConfigPath(): Promise<string> {
    return this.config.deployWranglerConfig ? resolve(this.config.deployWranglerConfig) : join(this.root, 'wrangler.jsonc')
  }

  private redactor(): (text: string) => string {
    const values = Object.values(secretsFromEnvironment()).filter((value) => value.length >= 6)
    return (text: string) => redactText(text, values)
  }

  private async gitText(args: string[]): Promise<string> {
    validateGitArgv(args)
    const result = await this.runCommand('git', args, { cwd: this.root, timeoutMs: 20_000, env: buildSafeGitEnv() })
    if (result.code !== 0) return ''
    return redactText(result.stdout.trim())
  }

  private async versions(): Promise<DeployPlanResult['versions']> {
    const readVersion = async (file: string): Promise<string | null> => {
      try {
        const text = await readFile(join(this.root, file), 'utf8')
        const match = /version:\s*['"]([^'"]+)['"]/.exec(text) ?? /"version":\s*"([^"]+)"/.exec(text)
        return match?.[1] ?? null
      } catch {
        return null
      }
    }
    let consoleVersion: string | null = null
    try {
      const pkg = JSON.parse(await readFile(join(await this.buildDir(), 'package.json'), 'utf8')) as { version?: string }
      consoleVersion = pkg.version ?? null
    } catch {
      consoleVersion = null
    }
    const facts = await readVersion('src/facts.ts')
    const product = await readVersion('src/product.ts')
    const present = [consoleVersion, facts, product].filter((value): value is string => Boolean(value))
    const consistent = present.length > 0 && new Set(present).size === 1
    return { console: consoleVersion, facts, product, consistent, expected: consistent ? present[0]! : consoleVersion }
  }

  private async ciRuns(commit: string | null): Promise<DeployPlanResult['ci']> {
    const token = (this.config.githubToken || process.env.GH_TOKEN || '').trim()
    if (!token || !commit) {
      return {
        checked: false,
        green: null,
        runs: [],
        note: token ? 'No commit to look up.' : 'GITHUB_TOKEN is not set, so the CI runs were not checked.',
      }
    }
    const cached = this.ciCache.get(commit)
    if (cached && Date.now() - cached.at < DEPLOY_CI_CACHE_TTL_MS) return cached.value
    const remember = (value: DeployPlanResult['ci']): DeployPlanResult['ci'] => {
      if (this.ciCache.size >= DEPLOY_CI_CACHE_MAX) this.ciCache.clear()
      this.ciCache.set(commit, { at: Date.now(), value })
      return value
    }
    const url = await this.gitText(['config', '--get', 'remote.origin.url'])
    const match = /github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/.exec(url)
    if (!match) {
      return { checked: false, green: null, runs: [], note: 'The origin remote is not a GitHub repository.' }
    }
    const api = (this.config.githubApi || 'https://api.github.com').replace(/\/+$/, '')
    try {
      const response = await fetch(`${api}/repos/${match[1]}/${match[2]}/actions/runs?head_sha=${commit}&per_page=10`, {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'agent-env-mcp-server',
        },
        signal: AbortSignal.timeout(10_000),
      })
      if (response.status !== 200) {
        return remember({ checked: false, green: null, runs: [], note: `The GitHub API answered HTTP ${response.status}.` })
      }
      const body = (await response.json()) as {
        workflow_runs?: Array<{ id: number; name: string; status: string; conclusion: string | null }>
      }
      const runs = (body.workflow_runs ?? []).map((run) => ({
        id: run.id,
        name: run.name,
        status: run.status,
        conclusion: run.conclusion,
      }))
      if (runs.length === 0) {
        return remember({ checked: true, green: null, runs, note: 'No workflow run for this commit yet.' })
      }
      const pending = runs.filter((run) => run.status !== 'completed')
      const red = runs.filter((run) => run.status === 'completed' && run.conclusion !== 'success')
      const green = pending.length === 0 && red.length === 0
      return remember({
        checked: true,
        green,
        runs,
        note: green
          ? `${runs.length} run(s), all green.`
          : pending.length > 0
            ? `${pending.length} run(s) still in progress.`
            : `${red.length} red run(s): ${red.map((run) => run.name).join(', ')}.`,
      })
    } catch {
      return remember({ checked: false, green: null, runs: [], note: 'The GitHub API is unreachable.' })
    }
  }

  private async wranglerInfo(): Promise<DeployPlanResult['wrangler']> {
    const path = await this.wranglerConfigPath()
    let text = ''
    try {
      text = await readFile(path, 'utf8')
    } catch {
      return { path, exists: false, main: null, assetsDirectory: null, assetsSource: null }
    }
    let parsed: Record<string, any> = {}
    try {
      parsed = JSON.parse(stripJsonComments(text)) as Record<string, any>
    } catch {
      parsed = {}
    }
    const assets = parsed.assets as Record<string, unknown> | undefined
    const direct = typeof assets?.directory === 'string' ? (assets.directory as string) : null
    if (direct) {
      return { path, exists: true, main: typeof parsed.main === 'string' ? parsed.main : null, assetsDirectory: direct, assetsSource: 'wrangler' }
    }
    // The Cloudflare Vite plugin writes the asset folder into `deploy.json`, so a
    // config that relies on it is still complete.
    for (const name of ['deploy.json']) {
      try {
        const deploy = JSON.parse(await readFile(join(this.root, name), 'utf8')) as { assetsDirectory?: unknown }
        if (typeof deploy.assetsDirectory === 'string' && deploy.assetsDirectory.trim()) {
          return {
            path,
            exists: true,
            main: typeof parsed.main === 'string' ? parsed.main : null,
            assetsDirectory: deploy.assetsDirectory,
            assetsSource: 'deploy.json',
          }
        }
      } catch {
        // No deploy.json: the wrangler file must carry the folder itself.
      }
    }
    return { path, exists: true, main: typeof parsed.main === 'string' ? parsed.main : null, assetsDirectory: null, assetsSource: null }
  }

  /** `wrangler deploy --dry-run`, with the token in the environment only. */
  private async dryRun(): Promise<DeployPlanResult['dryRun']> {
    const secrets = secretsFromEnvironment()
    const [bin, ...prefix] = this.wranglerCommand()
    if (!bin) return { ran: false, ok: null, exitCode: null, summary: 'No wrangler command is configured.' }
    const configPath = await this.wranglerConfigPath()
    const result = await this.runCommand(bin, [...prefix, 'deploy', '--dry-run', '--config', configPath], {
      cwd: await this.buildDir(),
      timeoutMs: DRY_RUN_TIMEOUT_MS,
      env: {
        CLOUDFLARE_API_TOKEN: secrets.CLOUDFLARE_API_TOKEN,
        CLOUDFLARE_ACCOUNT_ID: secrets.CLOUDFLARE_ACCOUNT_ID,
        CI: '1',
        WRANGLER_SEND_METRICS: 'false',
      },
    })
    const redact = this.redactor()
    const summary = redact((result.stdout || result.stderr).trim().split(/\r?\n/).slice(-4).join('\n')).slice(0, 1200)
    return { ran: true, ok: result.code === 0, exitCode: result.code, summary }
  }

  async plan(): Promise<DeployPlanResult> {
    const blocked: DeployBlock[] = []
    // R565: the read model parts are independent, so run the git, file, CI and
    // wrangler-config lookups together. The expensive `wrangler deploy
    // --dry-run` only runs when no earlier block exists; a plan that is already
    // blocked (dirty tree, missing secrets, no repo) answers from local reads.
    const commitPromise = this.gitText(['rev-parse', 'HEAD'])
    const [status, commitText, log, versions, ci, wrangler] = await Promise.all([
      this.git.status(),
      commitPromise,
      this.gitText(['log', '-3', '--pretty=%h\t%s']),
      this.versions(),
      commitPromise.then((value) => this.ciRuns(value || null)),
      this.wranglerInfo(),
    ])
    const branch = status.branch
    const commit = commitText || null
    const shortCommit = commit ? commit.slice(0, 7) : null
    const dirtyFiles = status.isRepo
      ? [...status.staged.map((entry) => entry.path), ...status.unstaged.map((entry) => entry.path), ...status.untracked]
      : []
    const clean = status.isRepo && status.clean
    if (!status.isRepo) blocked.push({ code: 'NOT_A_REPO', detail: MESSAGES.noRepo })
    else if (!clean) blocked.push({ code: 'DIRTY_TREE', detail: `${dirtyFiles.length} file(s) not committed: ${dirtyFiles.slice(0, 12).join(', ')}` })

    const recentCommits = log
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [hash, subject] = line.split('\t')
        return { hash: hash ?? '', subject: subject ?? '' }
      })

    if (!versions.consistent) {
      blocked.push({
        code: 'VERSION_MISMATCH',
        detail: `console/package.json ${versions.console ?? 'missing'}, src/facts.ts ${versions.facts ?? 'missing'}, src/product.ts ${versions.product ?? 'missing'}`,
      })
    }

    if (ci.checked && ci.green === false) blocked.push({ code: 'CI_RED', detail: ci.note })

    if (!wrangler.exists) blocked.push({ code: 'NO_WRANGLER_CONFIG', detail: MESSAGES.noConfig })
    else if (!wrangler.assetsDirectory) {
      blocked.push({
        code: 'NO_ASSETS_DIRECTORY',
        detail: 'wrangler.jsonc has no assets.directory and deploy.json has no assetsDirectory, so there is no page to upload.',
      })
    }

    const secretValues = secretsFromEnvironment()
    const secrets = {
      CLOUDFLARE_API_TOKEN: Boolean(secretValues.CLOUDFLARE_API_TOKEN),
      CLOUDFLARE_ACCOUNT_ID: Boolean(secretValues.CLOUDFLARE_ACCOUNT_ID),
      AGENV_UI_TOKEN: Boolean(secretValues.AGENV_UI_TOKEN),
    }
    const missing = (Object.keys(secrets) as Array<keyof typeof secrets>).filter((name) => !secrets[name])
    if (missing.length > 0) blocked.push({ code: 'MISSING_SECRETS', detail: `not set: ${missing.join(', ')}` })

    const dryRun: DeployPlanResult['dryRun'] = blocked.length === 0
      ? await this.dryRun()
      : { ran: false, ok: null, exitCode: null, summary: 'Skipped because the plan is already blocked.' }
    if (dryRun.ran && dryRun.ok === false) blocked.push({ code: 'DRY_RUN_FAILED', detail: dryRun.summary.split('\n').slice(-2).join(' ') })

    const now = Date.now()
    const planId = `dpl_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    const result: DeployPlanResult = {
      planId,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + this.config.deployPlanTtlMs).toISOString(),
      repo: {
        root: this.root,
        isRepo: status.isRepo,
        branch,
        commit,
        shortCommit,
        clean,
        dirtyFiles: dirtyFiles.slice(0, 50),
        recentCommits,
      },
      versions,
      ci,
      wrangler,
      secrets,
      dryRun,
      blocked,
      recommendation: '',
    }
    result.recommendation =
      blocked.length === 0
        ? `Ready: call deploy_run with confirm: true and planId "${planId}" within ${Math.round(this.config.deployPlanTtlMs / 60_000)} minutes.`
        : `Not ready: fix ${blocked.map((entry) => entry.code).join(', ')} and call deploy_plan again.`

    this.lastPlan = { plan: result, commit, at: now }
    return result
  }

  private async readHistory(): Promise<DeployHistoryEntry[]> {
    try {
      const text = await readFile(this.historyFile, 'utf8')
      const entries: DeployHistoryEntry[] = []
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue
        try {
          entries.push(JSON.parse(line) as DeployHistoryEntry)
        } catch {
          // A half-written line is skipped, never fatal.
        }
      }
      return entries
    } catch {
      return []
    }
  }

  private async appendHistory(entry: DeployHistoryEntry): Promise<void> {
    await mkdir(dirname(this.historyFile), { recursive: true })
    await appendFile(this.historyFile, `${JSON.stringify(entry)}\n`, 'utf8')
  }

  async run(input: DeployRunInput): Promise<DeployRunResult> {
    const started = Date.now()
    if (input.confirm !== true) {
      throw new DeployError('CONFIRM_REQUIRED', MESSAGES.confirm, MESSAGES.confirmHint)
    }
    const commitNow = (await this.gitText(['rev-parse', 'HEAD'])) || null
    const plan = this.lastPlan
    if (!plan) throw new DeployError('PLAN_REQUIRED', MESSAGES.planRequired, MESSAGES.confirmHint)
    const age = Date.now() - plan.at
    if (age > this.config.deployPlanTtlMs) throw new DeployError('PLAN_STALE', MESSAGES.planStale, MESSAGES.planStaleHint)
    if (input.planId && input.planId !== plan.plan.planId) {
      throw new DeployError('PLAN_COMMIT_MISMATCH', 'The planId does not match the last plan.', MESSAGES.planCommitHint)
    }
    if (!commitNow || commitNow !== plan.commit) {
      throw new DeployError('PLAN_COMMIT_MISMATCH', MESSAGES.planCommit, MESSAGES.planCommitHint)
    }
    const status = await this.git.status()
    if (!status.isRepo) throw new DeployError('NOT_A_REPO', MESSAGES.noRepo)
    if (!status.clean) {
      const files = [...status.staged.map((entry) => entry.path), ...status.unstaged.map((entry) => entry.path), ...status.untracked]
      throw new DeployError('DIRTY_TREE', `${MESSAGES.dirty} ${files.slice(0, 12).join(', ')}`, MESSAGES.dirtyHint)
    }
    const secrets = secretsFromEnvironment()
    if (!secrets.CLOUDFLARE_API_TOKEN) throw new DeployError('CLOUDFLARE_TOKEN_MISSING', MESSAGES.token, MESSAGES.tokenHint)
    if (!secrets.CLOUDFLARE_ACCOUNT_ID) throw new DeployError('CLOUDFLARE_ACCOUNT_MISSING', MESSAGES.account, MESSAGES.accountHint)
    const wrangler = await this.wranglerInfo()
    if (!wrangler.exists) throw new DeployError('NO_WRANGLER_CONFIG', MESSAGES.noConfig, MESSAGES.noConfigHint)
    if (!wrangler.assetsDirectory) {
      throw new DeployError(
        'NO_ASSETS_DIRECTORY',
        'wrangler.jsonc has no assets.directory and deploy.json has no assetsDirectory.',
        'Add "assets": { "directory": "./dist/client" } to wrangler.jsonc.',
      )
    }

    const redact = this.redactor()
    const buildDir = await this.buildDir()
    const buildStart = Date.now()
    const build = await this.runCommand('npm', ['run', 'build'], {
      cwd: buildDir,
      timeoutMs: BUILD_TIMEOUT_MS,
      env: { CI: '1', NODE_ENV: 'production' },
    })
    const buildLog = redact((build.stdout || build.stderr).trim()).split(/\r?\n/).slice(-12).join('\n')
    const buildDuration = Date.now() - buildStart
    const version = (await this.versions()).expected
    if (build.code !== 0) {
      const failed: DeployRunResult = {
        deployed: false,
        deploymentId: null,
        url: null,
        commit: commitNow,
        branch: status.branch,
        version,
        confirmedBy: input.confirmedBy ?? 'agent',
        durationMs: Date.now() - started,
        build: { ok: false, durationMs: buildDuration, log: buildLog },
        deploy: { ok: false, durationMs: 0, log: '' },
        historyFile: this.historyFile,
      }
      await this.appendHistory({
        at: new Date().toISOString(),
        commit: commitNow,
        branch: status.branch,
        version,
        ok: false,
        deploymentId: null,
        url: null,
        confirmedBy: input.confirmedBy ?? 'agent',
        durationMs: failed.durationMs,
        note: `build failed: ${buildLog.split('\n').slice(-1)[0] ?? ''}`.slice(0, 400),
      })
      throw new DeployError('BUILD_FAILED', `${MESSAGES.build}\n${buildLog}`, 'Run "npm run build" in console/ and fix the error, then plan again.')
    }

    const [bin, ...prefix] = this.wranglerCommand()
    const configPath = await this.wranglerConfigPath()
    const deployStart = Date.now()
    const deploy = await this.runCommand(bin ?? 'npx', [...prefix, 'deploy', '--config', configPath], {
      cwd: buildDir,
      timeoutMs: DEPLOY_TIMEOUT_MS,
      env: {
        CLOUDFLARE_API_TOKEN: secrets.CLOUDFLARE_API_TOKEN,
        CLOUDFLARE_ACCOUNT_ID: secrets.CLOUDFLARE_ACCOUNT_ID,
        CI: '1',
        WRANGLER_SEND_METRICS: 'false',
      },
    })
    const deployLog = redact((deploy.stdout || deploy.stderr).trim()).split(/\r?\n/).slice(-15).join('\n')
    const deployDuration = Date.now() - deployStart
    const output = `${deploy.stdout}\n${deploy.stderr}`
    const idMatch = /(?:Deployment ID|deployment_id|Deployment Id)[:\s]+([A-Za-z0-9_-]{6,})/i.exec(output)
    const urlMatch = /(https:\/\/[^\s"']+)/.exec(output)
    const deploymentId = idMatch?.[1] ?? null
    const url = urlMatch?.[1] ?? this.deployUrl
    const ok = deploy.code === 0
    const result: DeployRunResult = {
      deployed: ok,
      deploymentId,
      url: ok ? url : null,
      commit: commitNow,
      branch: status.branch,
      version,
      confirmedBy: input.confirmedBy ?? 'agent',
      durationMs: Date.now() - started,
      build: { ok: true, durationMs: buildDuration, log: buildLog },
      deploy: { ok, durationMs: deployDuration, log: deployLog },
      historyFile: this.historyFile,
    }
    await this.appendHistory({
      at: new Date().toISOString(),
      commit: commitNow,
      branch: status.branch,
      version,
      ok,
      deploymentId,
      url: ok ? url : null,
      confirmedBy: input.confirmedBy ?? 'agent',
      durationMs: result.durationMs,
      note: ok ? 'deployed' : deployLog.split('\n').slice(-1)[0]?.slice(0, 400) ?? 'deploy failed',
    })
    if (!ok) {
      throw new DeployError('DEPLOY_FAILED', `${MESSAGES.deploy}\n${deployLog}`, 'Check the wrangler output above; the tool never force-deploys and never deletes a deployment.')
    }
    return result
  }

  private get liveTimeoutMs(): number {
    return Math.max(50, Math.min(60_000, Math.floor(this.config.deployLiveTimeoutMs || 8_000)))
  }

  private async liveVersion(): Promise<DeployStatusResult['live']> {
    const url = this.deployUrl
    const timeoutMs = this.liveTimeoutMs
    try {
      const response = await fetch(`${url}/api/health`, {
        headers: { Accept: 'application/json', 'User-Agent': 'agent-env-mcp-server' },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (response.status === 200) {
        const body = (await response.json()) as { version?: string }
        if (body.version) return { url, version: body.version, reachable: true, note: 'Version from /api/health.' }
      }
      const page = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
      const html = await page.text()
      const match = /"version"\s*:\s*"([0-9]+\.[0-9]+\.[0-9]+[^"]*)"/.exec(html) ?? /v([0-9]+\.[0-9]+\.[0-9]+)/.exec(html)
      return {
        url,
        version: match?.[1] ?? null,
        reachable: true,
        note: match ? 'Version from the page.' : 'The page is up but does not quote a version.',
      }
    } catch (error) {
      return {
        url,
        version: null,
        reachable: false,
        note: `The site did not answer: ${error instanceof Error ? error.message : String(error)}`.slice(0, 200),
      }
    }
  }

  async status(options: { limit?: number } = {}): Promise<DeployStatusResult> {
    const entries = await this.readHistory()
    const limit = Math.max(1, Math.min(options.limit ?? 10, 100))
    const deployments = [...entries].reverse().slice(0, limit)
    const latest = deployments[0] ?? null
    const live = await this.liveVersion()
    const repoVersion = (await this.versions()).expected
    const compare = (a: string, b: string): number => {
      const parse = (value: string) => value.split('.').map((part) => Number.parseInt(part.replace(/\D.*$/, ''), 10) || 0)
      const left = parse(a)
      const right = parse(b)
      for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
        const diff = (left[i] ?? 0) - (right[i] ?? 0)
        if (diff !== 0) return diff
      }
      return 0
    }
    const needsDeploy =
      Boolean(repoVersion) &&
      (live.version === null || compare(repoVersion!, live.version) > 0 || (latest?.version != null && compare(repoVersion!, latest.version) > 0))
    const note = needsDeploy
      ? live.version
        ? `The live site answers version ${live.version} and the repository is at ${repoVersion}: it needs a deploy.`
        : `The live version is unknown and the repository is at ${repoVersion}: it needs a deploy.`
      : live.version
        ? `The live site already answers ${live.version}.`
        : 'No deploy is due.'
    return { deployments, total: entries.length, latest, live, repoVersion, needsDeploy, note }
  }
}
