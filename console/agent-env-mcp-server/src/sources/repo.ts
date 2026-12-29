/**
 * Install skills straight from any public git repository.
 *
 * The repository is fetched with git itself (depth 1, blobs on demand), so one
 * path covers GitHub, GitLab, Bitbucket, Codeberg and self-hosted servers and
 * needs no host API or API quota. Nothing from the repository is executed:
 * hooks, filters and symlinks are off, and the files are only read back.
 */
import { execFile } from 'node:child_process'
import { lstat, mkdtemp, readFile, rm } from 'node:fs/promises'
import { isIP } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'

import type { Config } from '../config.js'
import { buildSafeGitEnv, LOCAL_GIT_SAFETY_ARGS } from '../git/safe-env.js'
import { byteLimitFromEnv } from '../lib/bounded-read.js'
import { resolveInsideReal, slugify } from '../lib/fsx.js'
import { sanitizeGitSecrets, validateGitArgv, validateGitRemoteUrl } from '../lib/git-remote.js'
import { scanPoisoningText, type PoisoningFinding } from '../lib/poisoning-scanner.js'
import { SKILLS_MAX_FILES, SKILLS_MAX_TOTAL_BYTES } from '../lib/skills-extension.js'
import {
  buildGitVaultAuthEnv,
  resolveVaultRepoAuthHeaders,
  scrubSecretsFromText,
  validateRepoUrlNoEmbeddedCredentials,
  type PrivateRepoAuthScheme,
} from '../lib/private-repo-auth.js'
import {
  evaluateRepoSkillCandidates,
  repoSkillSlug,
  type RepoSkillPreviewReport,
} from '../lib/skill-repo-preview.js'
import { describeError } from '../lib/result.js'
import { fetchGuarded, validateOutboundUrl } from '../lib/ssrf.js'
import type { SecretStore } from '../store/secrets.js'
import type { SkillRecord, SkillStore } from '../store/skills.js'

const execFileAsync = promisify(execFile)

const GIT_TIMEOUT_MS = 60_000
/** Total files including SKILL.md (SEP-2640). */
const MAX_FILES = 512
/** Extra files besides SKILL.md; SKILL.md counts within MAX_FILES. */
const MAX_EXTRA_FILES = Math.min(MAX_FILES, SKILLS_MAX_FILES) - 1
/** The env override can lower the import total, never raise it over 16 MiB. */
function repoMaxTotalBytes(): number {
  return Math.min(
    byteLimitFromEnv('AGENT_ENV_SKILL_IMPORT_MAX_TOTAL_BYTES', 16 * 1024 * 1024),
    SKILLS_MAX_TOTAL_BYTES,
  )
}
/** Git is missing on the host; callers may fall back to a plain download. */
export class GitMissingError extends Error {}

const NAME_RE = /^[A-Za-z0-9][\w .:-]{0,119}$/
/** A SKILL.md in the repository root owns only these folders, not the whole project. */
const ROOT_SKILL_DIRS = new Set(['scripts', 'references', 'reference', 'assets', 'templates', 'examples'])

export interface RepoTarget {
  url: string
  ref?: string
  path?: string
  skill?: string
}

export interface RepoSkill {
  name: string
  description: string
  /** Folder inside the repository; "" when SKILL.md is in the root. */
  path: string
}

export interface RepoImportResult {
  repo: string
  commit: string
  installed: Array<{
    name: string
    slug: string
    path: string
    version: string
    files: number
    skippedFiles: Array<{ path: string; reason: string }>
    warnings: PoisoningFinding[]
    /** Local files the repository does not have, e.g. removed upstream. They are kept. */
    extraFiles: string[]
  }>
  /** Already installed with exactly this content; nothing was written. */
  unchanged: Array<{ name: string; slug: string; path: string }>
  skipped: Array<{ name: string; path: string; reason: string }>
}

interface FoundSkill extends RepoSkill {
  body: string
  treeId: string
}

interface TreeFile {
  path: string
  mode: string
  id: string
}

function cleanPath(path: string | undefined): string {
  const parts = (path ?? '').split('/').filter((part) => part && part !== '.')
  if (parts.includes('..')) throw new Error('The repository path must not contain "..".')
  if (parts.at(-1) === 'SKILL.md') parts.pop()
  return parts.join('/')
}

/** Accepts owner/repo, owner/repo@skill, a GitHub/GitLab/skills.sh page or any https git URL. */
export function parseRepoTarget(input: string): RepoTarget {
  const raw = input.trim()
  const short = /^([\w-][\w.-]*)\/([\w-][\w.-]*?)(?:\.git)?(?:@([\w.:-]+))?$/.exec(raw)
  if (short) {
    return { url: `https://github.com/${short[1]}/${short[2]}.git`, ...(short[3] ? { skill: short[3] } : {}) }
  }
  validateGitRemoteUrl(raw)
  let url: URL
  try {
    url = new URL(raw.replace(/^git\+/i, ''))
  } catch {
    throw new Error('Use owner/repo or an https:// repository URL.')
  }
  if (url.protocol !== 'https:') throw new Error('Only public https:// repositories are supported.')
  if (url.username || url.password) throw new Error('Do not put credentials in the repository URL.')
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const host = url.hostname.toLowerCase()

  if (host === 'skills.sh' || host === 'www.skills.sh') {
    if (parts.length < 2) throw new Error('The skills.sh URL must contain owner/repo.')
    return parseRepoTarget(`${parts[0]}/${parts[1]}${parts[2] ? `@${parts[2]}` : ''}`)
  }
  // GitLab uses /-/tree/<ref>/<path>, Codeberg and Gitea /src/branch/<ref>/<path>.
  const marker = parts.findIndex((part, index) => index >= 2 &&
    (part === '-' || ((part === 'tree' || part === 'blob' || part === 'src') && parts.length > index + 1)))
  if (marker < 0) return { url: `${url.origin}/${parts.map(encodeURIComponent).join('/')}` }
  const repoUrl = `${url.origin}/${parts.slice(0, marker).map(encodeURIComponent).join('/')}`
  let rest = parts.slice(marker + (parts[marker] === '-' ? 2 : 1))
  if (parts[marker] === 'src' && /^(branch|tag|commit)$/.test(rest[0] ?? '')) rest = rest.slice(1)
  return {
    url: repoUrl,
    ...(rest[0] ? { ref: rest[0] } : {}),
    ...(rest.length > 1 ? { path: cleanPath(rest.slice(1).join('/')) } : {}),
  }
}

/** One frontmatter value, including quoted and multi-line YAML scalars. */
export function frontmatterValue(header: string, key: string): string {
  const lines = header.split(/\r?\n/)
  const at = lines.findIndex((line) => line.startsWith(`${key}:`))
  if (at < 0) return ''
  const first = lines[at]!.slice(key.length + 1).trim()
  const more: string[] = []
  for (const line of lines.slice(at + 1)) {
    if (line.trim() && !/^\s/.test(line)) break
    more.push(line.trim())
  }
  const text = [/^[>|][+-]?\d?$/.test(first) ? '' : first, ...more].join(' ').replace(/\s+/g, ' ').trim()
  const quoted = /^(["'])([\s\S]*)\1$/.exec(text)
  if (!quoted) return text
  return quoted[1] === '"' ? quoted[2]!.replace(/\\(["\\])/g, '$1') : quoted[2]!.replace(/''/g, "'")
}

function splitSkill(raw: string): { header: string; body: string } {
  const text = raw.replace(/^\uFEFF/, '')
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  return match ? { header: match[1]!, body: text.slice(match[0].length) } : { header: '', body: text }
}

interface ResolvedGitAuth {
  headers: Record<string, string>
  secretValues: string[]
  origin: string
  env: Record<string, string>
}

async function resolveGitVaultAuth(
  request: RepoRequest,
  targetUrl: string,
  secrets?: Pick<SecretStore, 'get'>,
): Promise<ResolvedGitAuth | undefined> {
  const secretName = request.secretName?.trim()
  if (!secretName) return undefined
  if (!secrets) {
    throw new Error('SecretStore is required when secretName is provided.')
  }
  const auth = await resolveVaultRepoAuthHeaders({
    url: targetUrl,
    secretName,
    authScheme: request.authScheme,
    secrets,
  })
  if (!auth.ok) {
    throw new Error(auth.error)
  }
  const entries = Object.entries(auth.headers)
  const first = entries[0]
  if (!first) {
    throw new Error('Failed to build authentication header from SecretStore.')
  }
  const origin = new URL(auth.cleanUrl).origin
  const env = buildGitVaultAuthEnv({
    repoOrigin: origin,
    headerName: first[0],
    headerValue: first[1],
  })
  return {
    headers: auth.headers,
    secretValues: auth.secretValues,
    origin,
    env,
  }
}

/** Follow redirects under the SSRF guard, then pin git to the checked address. */
async function resolveRemote(
  repoUrl: string,
  config: Config,
  auth?: ResolvedGitAuth,
): Promise<{ url: string; pin: string[]; authEnv?: Record<string, string>; secretValues?: readonly string[] }> {
  const base = repoUrl.replace(/\/+$/, '')
  const suffix = '/info/refs?service=git-upload-pack'
  const headers: Record<string, string> = {
    'user-agent': 'git/2.43.0',
    'git-protocol': 'version=2',
    ...(auth ? auth.headers : {}),
  }
  const probe = async (candidate: string) => fetchGuarded(candidate + suffix, {
    headers,
    timeoutMs: config.fetchTimeoutMs,
  })
  try {
    let result = await probe(base)
    // Some hosts answer only on the .git address.
    if (!result.response.ok && !base.endsWith('.git')) result = await probe(`${base}.git`)
    if (!result.response.ok || !result.finalUrl.endsWith(suffix)) {
      throw new Error(`No accessible git repository at ${base} (HTTP ${result.response.status}). Check the address; private repositories require a vault secretName.`)
    }
    const url = result.finalUrl.slice(0, -suffix.length)
    const checked = await validateOutboundUrl(url)
    if (checked.url.protocol !== 'https:') throw new Error('The repository redirects to an address without https.')
    if (auth && checked.url.origin !== auth.origin) {
      throw new Error('Refusing cross-origin redirect for authenticated repository access.')
    }
    const host = checked.url.hostname
    const authFields = auth ? { authEnv: auth.env, secretValues: auth.secretValues } : {}
    if (isIP(host.replace(/^\[|\]$/g, ''))) return { url, pin: [], ...authFields }
    const address = checked.addresses.find((item) => isIP(item) === 4) ?? checked.addresses[0]!
    const pinned = isIP(address) === 6 ? `[${address}]` : address
    return {
      url,
      pin: ['-c', `http.curloptResolve=${host}:${checked.url.port || '443'}:${pinned}`],
      ...authFields,
    }
  } catch (error) {
    if (auth) {
      throw new Error(scrubSecretsFromText(describeError(error), auth.secretValues))
    }
    throw error
  }
}

/** A read-only view of one repository revision. */
export class RepoCheckout {
  private files: TreeFile[] = []
  private trees = new Map<string, string>()
  commit = ''

  private readonly fetched = new Set<string>()

  private constructor(
    private readonly dir: string,
    private readonly pin: string[],
    private readonly partial: boolean,
    private readonly authEnv: Record<string, string> = {},
    private readonly secretValues: readonly string[] = [],
  ) {}

  static async open(
    remote: { url: string; pin: string[]; authEnv?: Record<string, string>; secretValues?: readonly string[] },
    ref?: string,
  ): Promise<RepoCheckout> {
    if (ref !== undefined && (!/^\w[\w./+-]{0,199}$/.test(ref) || ref.includes('..'))) {
      throw new Error('Invalid ref. Use a branch, a tag or a full commit SHA.')
    }
    const checkout = new RepoCheckout(
      await mkdtemp(join(tmpdir(), 'skill-repo-')),
      remote.pin,
      true,
      remote.authEnv ?? {},
      remote.secretValues ?? [],
    )
    try {
      await checkout.git(['init', '-q'])
      await checkout.git(['remote', 'add', 'origin', remote.url])
      await checkout.git(['fetch', '-q', '--depth', '1', '--no-tags', '--filter=blob:none', 'origin', ref ?? 'HEAD'])
      await checkout.index('FETCH_HEAD')
      return checkout
    } catch (error) {
      await checkout.close()
      throw error
    }
  }

  /** Read a repository that is already on disk. close() deletes the folder. */
  static async fromDir(dir: string, rev = 'HEAD'): Promise<RepoCheckout> {
    const checkout = new RepoCheckout(dir, [], false)
    await checkout.index(rev)
    return checkout
  }

  private async index(rev: string): Promise<void> {
    this.commit = (await this.git(['rev-parse', `${rev}^{commit}`])).trim()
    const listing = await this.git(['ls-tree', '-r', '-t', '-z', '--full-tree', this.commit])
    for (const row of listing.split('\0')) {
      const match = /^(\d+) (\w+) ([0-9a-f]+)\t([^\\:\u0000-\u001f]+)$/.exec(row)
      if (!match) continue
      if (match[2] === 'tree') this.trees.set(match[4]!, match[3]!)
      else this.files.push({ path: match[4]!, mode: match[1]!, id: match[3]! })
    }
  }

  async close(): Promise<void> {
    await rm(this.dir, { recursive: true, force: true })
  }

  private async git(args: string[]): Promise<string> {
    const all = [
      ...LOCAL_GIT_SAFETY_ARGS,
      '-c', 'core.symlinks=false', '-c', 'core.autocrlf=false', '-c', 'http.followRedirects=false',
      '-c', 'gc.auto=0', '-c', 'maintenance.auto=false',
      ...this.pin, ...args,
    ]
    validateGitArgv(all)
    try {
      const { stdout } = await execFileAsync('git', all, {
        cwd: this.dir,
        env: buildSafeGitEnv({ HOME: this.dir, ...this.authEnv }),
        timeout: GIT_TIMEOUT_MS,
        killSignal: 'SIGKILL',
        maxBuffer: 32 * 1024 * 1024,
        windowsHide: true,
      })
      return stdout
    } catch (error) {
      const failure = error as NodeJS.ErrnoException & { stderr?: string; killed?: boolean }
      if (failure.code === 'ENOENT') throw new GitMissingError('git is not installed on the MCP server, so it cannot read repositories.')
      if (failure.killed) throw new Error('Reading the repository took too long or returned too much data.')
      const rawErr = sanitizeGitSecrets(failure.stderr?.trim() || 'unknown error').slice(0, 400)
      const safeErr = this.secretValues.length > 0 ? scrubSecretsFromText(rawErr, this.secretValues) : rawErr
      throw new Error(`git ${args[0]} failed: ${safeErr}`)
    }
  }

  private async download(paths: string[]): Promise<void> {
    if (!this.partial) return
    const wanted = new Set(paths)
    const ids = [...new Set(this.files.filter((file) => wanted.has(file.path) && file.mode.startsWith('100')).map((file) => file.id))]
      .filter((id) => !this.fetched.has(id))
    for (let at = 0; at < ids.length; at += 500) {
      const batch = ids.slice(at, at + 500)
      await this.git(['-c', 'fetch.negotiationAlgorithm=noop', 'fetch', '-q', '--depth', '1', '--no-tags',
        '--no-write-fetch-head', '--filter=blob:none', 'origin', ...batch])
      for (const id of batch) this.fetched.add(id)
    }
  }

  /**
   * Write the listed files to disk. Their blobs are requested together first:
   * checkout in a partial clone downloads them one connection at a time.
   */
  private async materialize(paths: string[]): Promise<void> {
    await this.download(paths)
    for (let at = 0; at < paths.length; at += 200) {
      const batch = paths.slice(at, at + 200).map((path) => `:(top,literal)${path}`)
      await this.git(['checkout', '-q', this.commit, '--', ...batch])
    }
  }

  private async read(path: string, maxBytes: number): Promise<Buffer | null> {
    const file = await resolveInsideReal(this.dir, path)
    const info = await lstat(file)
    if (!info.isFile()) throw new Error(`"${path}" is not a regular file.`)
    return info.size > maxBytes ? null : readFile(file)
  }

  /** Every SKILL.md below `prefix`, at any depth. */
  async find(prefix = ''): Promise<FoundSkill[]> {
    const root = cleanPath(prefix)
    const paths = this.files
      .filter((file) => file.mode.startsWith('100') && basename(file.path) === 'SKILL.md')
      .map((file) => file.path)
      .filter((path) => !root || path.startsWith(`${root}/`))
    await this.materialize(paths)
    const limit = byteLimitFromEnv('AGENT_ENV_SKILL_IMPORT_MAX_BYTES', 256 * 1024)
    const found: FoundSkill[] = []
    for (const path of paths) {
      const raw = await this.read(path, limit)
      if (!raw) continue
      const { header, body } = splitSkill(raw.toString('utf8'))
      const dir = path === 'SKILL.md' ? '' : path.slice(0, -'/SKILL.md'.length)
      const declared = frontmatterValue(header, 'name')
      const name = NAME_RE.test(declared) ? declared : basename(dir)
      if (!NAME_RE.test(name) || !body.trim()) continue
      found.push({
        name, path: dir, body, treeId: this.trees.get(dir) ?? dir,
        description: frontmatterValue(header, 'description').slice(0, 1024).trim() || `Skill from ${dir || 'the repository root'}`,
      })
    }
    // Repositories often mirror the same folder for several agents.
    const seen = new Set<string>()
    return found
      .sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path))
      .filter((skill) => {
        const key = `${skill.name}\0${skill.treeId}`
        return seen.has(key) ? false : Boolean(seen.add(key))
      })
  }

  /** Download the files of several skills in one request instead of one per skill. */
  async prefetch(skills: RepoSkill[]): Promise<void> {
    await this.download(skills.flatMap((skill) => {
      const selection = this.select(skill)
      if (selection.overLimit) return []
      return selection.wanted.map((rel) => (skill.path ? `${skill.path}/${rel}` : rel))
    }))
  }

  private select(skill: RepoSkill): {
    wanted: string[]
    skipped: Array<{ path: string; reason: string }>
    overLimit?: string
  } {
    const prefix = skill.path ? `${skill.path}/` : ''
    const nested = this.files
      .filter((file) => file.path.startsWith(prefix) && basename(file.path) === 'SKILL.md' && file.path !== `${prefix}SKILL.md`)
      .map((file) => file.path.slice(0, -'SKILL.md'.length))
    const skipped: Array<{ path: string; reason: string }> = []
    const wanted: string[] = []
    let overLimit: string | undefined
    for (const file of this.files) {
      if (!file.path.startsWith(prefix) || file.path === `${prefix}SKILL.md`) continue
      if (nested.some((dir) => file.path.startsWith(dir))) continue
      const rel = file.path.slice(prefix.length)
      if (!prefix && !ROOT_SKILL_DIRS.has(rel.split('/')[0]!)) continue
      if (!file.mode.startsWith('100')) skipped.push({ path: rel, reason: 'symlink or submodule' })
      else if (rel.split('/').some((part) => part.startsWith('.')) || rel.includes('SKILL.md')) {
        skipped.push({ path: rel, reason: 'hidden or reserved name' })
      } else if (wanted.length >= MAX_EXTRA_FILES) {
        overLimit = `Skill "${skill.name}" has more than ${MAX_FILES} files (limit ${MAX_FILES}, including SKILL.md). Nothing was saved.`
      } else wanted.push(rel)
    }
    return { wanted, skipped, ...(overLimit ? { overLimit } : {}) }
  }

  /** The files that belong to one skill folder, plus what could not be stored. */
  async attachments(skill: RepoSkill): Promise<{
    files: Record<string, Buffer>
    skipped: Array<{ path: string; reason: string }>
  }> {
    const prefix = skill.path ? `${skill.path}/` : ''
    const { wanted, skipped, overLimit } = this.select(skill)
    if (overLimit) throw new Error(overLimit)
    await this.materialize(wanted.map((rel) => prefix + rel))
    const files: Record<string, Buffer> = {}
    const maxTotalBytes = repoMaxTotalBytes()
    let totalBytes = 0
    for (const rel of wanted) {
      const remaining = maxTotalBytes - totalBytes
      const data = await this.read(prefix + rel, remaining)
      if (!data || data.length > remaining) {
        throw new Error(`Skill "${skill.name}" is too large (over the 16 MiB limit). Nothing was saved.`)
      }
      totalBytes += data.length
      files[rel] = data
    }
    return { files, skipped }
  }
}

function matches(skill: RepoSkill, name: string): boolean {
  const wanted = slugify(name)
  return slugify(skill.name) === wanted || slugify(basename(skill.path)) === wanted
}

export interface RepoRequest {
  repo: string
  ref?: string
  path?: string
  secretName?: string | null
  authScheme?: PrivateRepoAuthScheme
  includeInstructions?: boolean
}

async function withCheckout<T>(
  request: RepoRequest,
  config: Config,
  run: (checkout: RepoCheckout, target: RepoTarget, url: string) => Promise<T>,
  secrets?: Pick<SecretStore, 'get'>,
): Promise<T> {
  const target = parseRepoTarget(request.repo)
  if (request.ref) target.ref = request.ref
  if (request.path) target.path = cleanPath(request.path)
  const auth = await resolveGitVaultAuth(request, target.url, secrets)
  try {
    const remote = await resolveRemote(target.url, config, auth)
    const checkout = await RepoCheckout.open(remote, target.ref)
    try {
      return await run(checkout, target, remote.url)
    } finally {
      await checkout.close()
    }
  } catch (error) {
    if (auth) {
      throw new Error(scrubSecretsFromText(describeError(error), auth.secretValues))
    }
    throw error
  }
}

export async function listRepoSkills(request: RepoRequest, config: Config): Promise<{ repo: string; commit: string; skills: RepoSkill[] }> {
  return withCheckout(request, config, async (checkout, target, url) => ({
    repo: url,
    commit: checkout.commit,
    skills: (await checkout.find(target.path))
      .filter((skill) => !target.skill || matches(skill, target.skill))
      .map(({ name, description, path }) => ({ name, description, path })),
  }))
}

export interface InstallOptions {
  skills: SkillStore
  agent?: string
  overwrite?: boolean
  name?: string
  all?: boolean
  /** Source id recorded as provenance; the repository address when absent. */
  source?: string
  onInstalled?: (name: string, slug: string) => Promise<unknown>
}

/** True when the installed skill already has exactly the repository content. */
async function sameContent(existing: SkillRecord, skill: FoundSkill, files: Record<string, Buffer>): Promise<boolean> {
  if (existing.instructions.trim() !== skill.body.trim() || existing.description !== skill.description) return false
  for (const [rel, data] of Object.entries(files)) {
    const local = await resolveInsideReal(existing.dir, rel).then((path) => readFile(path)).catch(() => null)
    if (!local?.equals(data)) return false
  }
  return true
}

export async function installFromCheckout(
  checkout: RepoCheckout,
  target: RepoTarget,
  url: string,
  options: InstallOptions,
): Promise<RepoImportResult> {
  const name = options.name ?? target.skill
  const found = await checkout.find(target.path)
  const exact = name ? found.filter((skill) => slugify(skill.name) === slugify(name)) : found
  const chosen = name && !exact.length ? found.filter((skill) => matches(skill, name)) : exact
  const list = (items: RepoSkill[]) => items.slice(0, 40).map((skill) => `${skill.name} (${skill.path || '.'})`).join(', ')
  if (!found.length) throw new Error(`No SKILL.md found in ${url}${target.path ? ` under "${target.path}"` : ''}.`)
  if (!chosen.length) throw new Error(`Skill "${name}" not found in ${url}. Available: ${list(found)}.`)
  if (!options.all && chosen.length > 1) {
    throw new Error(`${name ? `"${name}" matches` : 'The repository has'} ${chosen.length} skills. Pass ${name ? 'path' : 'name, path or all: true'}. Available: ${list(chosen)}.`)
  }

  const result: RepoImportResult = { repo: url, commit: checkout.commit, installed: [], unchanged: [], skipped: [] }
  if (chosen.length > 1) await checkout.prefetch(chosen)
  const used = new Map<string, string>()
  for (const skill of chosen) {
    const slug = slugify(skill.name, 'skill')
    const skip = (reason: string) => result.skipped.push({ name: skill.name, path: skill.path, reason })
    if (used.has(slug)) {
      skip(`same name as "${used.get(slug) || '.'}"; import it alone with path`)
      continue
    }
    used.set(slug, skill.path)
    try {
      const { files, skipped } = await checkout.attachments(skill)
      const existing = await options.skills.read(slug)
      if (existing && await sameContent(existing, skill, files)) {
        result.unchanged.push({ name: existing.name, slug: existing.slug, path: skill.path })
        continue
      }
      if (existing && !options.overwrite) {
        const origin = existing.sourceUrl?.startsWith(`${url}#`)
          ? 'the repository has a newer version or the local copy was edited'
          : `it came from ${existing.sourceUrl ?? 'this hub'}`
        throw new Error(`already installed with different content (${origin}); pass overwrite: true to replace it`)
      }
      const { findings } = scanPoisoningText({ kind: 'skill', name: skill.name, text: `${skill.description}\n${skill.body}` })
      const saved = await options.skills.save({
        name: skill.name, description: skill.description, instructions: skill.body, files,
        overwrite: options.overwrite ?? false,
        ...(options.agent ? { author: options.agent } : {}),
        source: options.source ?? url,
        sourceUrl: `${url}#${checkout.commit}:${skill.path || '.'}`,
        reason: `Imported from ${url} at ${checkout.commit.slice(0, 12)}`,
      })
      await options.onInstalled?.(saved.record.name, saved.record.slug)
      result.installed.push({
        name: saved.record.name, slug: saved.record.slug, path: skill.path, version: saved.version.versionId,
        files: Object.keys(files).length, skippedFiles: skipped, warnings: findings,
        extraFiles: saved.record.files.filter((file) => file !== 'SKILL.md' && !(file in files)),
      })
    } catch (error) {
      if (!options.all) throw new Error(`Skill "${skill.name}": ${describeError(error)}`)
      skip(describeError(error))
    }
  }
  return result
}

export async function installRepoSkills(request: RepoRequest, config: Config, options: InstallOptions): Promise<RepoImportResult> {
  return withCheckout(request, config, (checkout, target, url) => installFromCheckout(checkout, target, url, options))
}

export async function previewCheckoutSkills(
  checkout: RepoCheckout,
  options: {
    path?: string
    skill?: string
    repoLabel: string
    skills: Pick<SkillStore, 'read'>
    includeInstructions?: boolean
  },
): Promise<{ repo: string; commit: string } & RepoSkillPreviewReport> {
  const found = (await checkout.find(options.path))
    .filter((skill) => !options.skill || matches(skill, options.skill))
  const candidates = found.map((skill) => ({
    name: skill.name,
    path: skill.path,
    description: skill.description,
    instructions: skill.body,
    revision: checkout.commit,
    sourceUrl: options.repoLabel,
  }))
  const uniqueSlugs = [...new Set(candidates.map((c) => repoSkillSlug(c)))]
  const loaded = await Promise.all(
    uniqueSlugs.map((slug) => options.skills.read(slug, true).catch(() => null)),
  )
  const installedSkills = loaded.filter((item): item is SkillRecord => item !== null)
  return {
    repo: options.repoLabel,
    commit: checkout.commit,
    ...evaluateRepoSkillCandidates({
      candidates,
      installedSkills,
      includeInstructions: options.includeInstructions === true,
    }),
  }
}

export async function previewRepoSkills(
  request: RepoRequest,
  config: Config,
  skills: Pick<SkillStore, 'read'>,
  secrets?: Pick<SecretStore, 'get'>,
): Promise<{ repo: string; commit: string } & RepoSkillPreviewReport> {
  const target = parseRepoTarget(request.repo)
  const urlCheck = await validateRepoUrlNoEmbeddedCredentials(target.url)
  if (!urlCheck.ok) {
    throw new Error(urlCheck.error)
  }
  return withCheckout(
    request,
    config,
    (checkout, resolvedTarget, url) =>
      previewCheckoutSkills(checkout, {
        path: resolvedTarget.path,
        skill: resolvedTarget.skill,
        repoLabel: url,
        skills,
        includeInstructions: request.includeInstructions === true,
      }),
    secrets,
  )
}
