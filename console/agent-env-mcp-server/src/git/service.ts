import { execFile } from 'node:child_process'
import { lstat, open, readFile, readdir } from 'node:fs/promises'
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

export interface RepoConfigRiskFinding {
  key: string
  value: string
  file: string
  line: number | null
  risk: string
}

export interface RepoConfigRiskReport {
  findings: RepoConfigRiskFinding[]
  count: number
  totalFindings: number
  omittedFindings: number
  truncated: boolean
  truncatedReason: string | null
  maxFindings: number
  maxValueChars: number
  reportOnly: true
  writes: false
  executes: false
  fixes: false
  note: string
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
  repoConfigRisk: RepoConfigRiskReport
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

export interface GitWorktreeEntry {
  path: string
  head: string
  branch: string | null
  bare: boolean
  detached: boolean
}

export interface GitStashEntry {
  ref: string
  message: string
}

export interface GitTagEntry {
  name: string
  date: string | null
  subject: string
}

export interface GitHotspotEntry {
  path: string
  touches: number
}

export interface GitContributorEntry {
  name: string
  commits: number
}

export interface GitInsightsReport {
  isRepo: boolean
  worktrees: GitWorktreeEntry[]
  stashCount: number
  stashes: GitStashEntry[]
  tags: GitTagEntry[]
  analyzedCommits: number
  hotspots: GitHotspotEntry[]
  contributors: GitContributorEntry[]
}

export interface GitReleaseNoteEntry {
  hash: string
  date: string
  author: string
  subject: string
  type: string
  breaking: boolean
}

export interface GitReleaseNotesReport {
  isRepo: boolean
  since: string | null
  commitCount: number
  breakingCount: number
  sections: Record<string, GitReleaseNoteEntry[]>
  markdown: string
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

/** R463 / T188: bounds for the read-only repository config risk report. */
export const MAX_REPO_CONFIG_RISK_FINDINGS = 40
export const MAX_REPO_CONFIG_RISK_VALUE_CHARS = 160
export const MAX_REPO_CONFIG_RISK_FILE_BYTES = 512 * 1024
export const MAX_REPO_CONFIG_RISK_KEYS = 2_000

export const REPO_CONFIG_RISK_NOTE =
  'Report only: reads local Git config, .gitmodules, .gitattributes and hook names; it masks token-like values and never changes config or runs reported commands. Includes are reported, not followed.'

interface RepoConfigRiskScan {
  findings: RepoConfigRiskFinding[]
  totalFindings: number
  omittedFindings: number
  cappedValues: number
  scannedKeys: number
  keyCapHit: boolean
  fileCuts: string[]
}

function newRepoConfigRiskScan(): RepoConfigRiskScan {
  return {
    findings: [],
    totalFindings: 0,
    omittedFindings: 0,
    cappedValues: 0,
    scannedKeys: 0,
    keyCapHit: false,
    fileCuts: [],
  }
}

function emptyRepoConfigRiskReport(): RepoConfigRiskReport {
  return {
    findings: [],
    count: 0,
    totalFindings: 0,
    omittedFindings: 0,
    truncated: false,
    truncatedReason: null,
    maxFindings: MAX_REPO_CONFIG_RISK_FINDINGS,
    maxValueChars: MAX_REPO_CONFIG_RISK_VALUE_CHARS,
    reportOnly: true,
    writes: false,
    executes: false,
    fixes: false,
    note: REPO_CONFIG_RISK_NOTE,
  }
}

function stripControlChars(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f]/g, ' ')
}

/**
 * R463: mask token-like values before a config line enters the report. The
 * shared redactor handles URL credentials, headers and known provider tokens;
 * the extra rules catch config-style assignments, common token prefixes, JWTs
 * and long opaque strings. Keys are masked too because a URL subsection can
 * embed credentials.
 */
function maskRepoConfigText(raw: string): string {
  let text = stripControlChars(raw)
  text = redactText(text)
  text = text.replace(
    /\b(password|passwd|pwd|token|secret|api[_-]?key|apikey|credential|auth)\s*([:=])\s*("?)([^"'\s;})\]\[]+)/gi,
    (_match, name: string, sep: string, quote: string) => `${name}${sep}${quote}[REDACTED]`,
  )
  text = text.replace(
    /\b(?:github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|npm_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|sk_live_[A-Za-z0-9]{16,}|rk_live_[A-Za-z0-9]{16,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,})\b/g,
    '[REDACTED:token]',
  )
  text = text.replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED:jwt]')
  // Do not treat a normal path segment as a token: a standalone opaque value
  // must not touch a slash or another word character on either side.
  text = text.replace(
    /(?<![A-Za-z0-9_~+=\/-])([A-Za-z0-9_~+=-]{24,})(?![A-Za-z0-9_~+=\/-])/g,
    (match) => {
      if (!/[A-Za-z]/.test(match) || !/[0-9]/.test(match)) return match
      return '[REDACTED:token]'
    },
  )
  text = text.replace(
    /(?<![A-Za-z0-9_~+=\/-])[A-Za-z0-9_~+=-]{32,}(?![A-Za-z0-9_~+=\/-])/g,
    '[REDACTED:token]',
  )
  return text
}

function capRiskText(masked: string, scan: RepoConfigRiskScan): string {
  if (masked.length <= MAX_REPO_CONFIG_RISK_VALUE_CHARS) return masked
  scan.cappedValues += 1
  return `${masked.slice(0, MAX_REPO_CONFIG_RISK_VALUE_CHARS - 1)}…`
}

function addRepoConfigRiskFinding(
  scan: RepoConfigRiskScan,
  rawKey: string,
  rawValue: string,
  file: string,
  line: number | null,
  risk: string,
): void {
  scan.totalFindings += 1
  if (scan.findings.length >= MAX_REPO_CONFIG_RISK_FINDINGS) {
    scan.omittedFindings += 1
    return
  }
  scan.findings.push({
    // R463 compatibility for the URL-subsection report key; values use the
    // shared R473 shape (https://user:***@host).
    key: capRiskText(maskRepoConfigText(rawKey), scan).replace(/(\/\/)[^/\s@:]+(?::\*\*\*)?@/g, '$1[REDACTED]@'),
    value: capRiskText(maskRepoConfigText(rawValue), scan),
    file,
    line,
    risk,
  })
}

function parseGitConfigValue(raw: string): string {
  let out = ''
  let inQuotes = false
  let escaped = false
  for (const ch of raw) {
    if (escaped) {
      escaped = false
      if (ch === 'n') out += '\n'
      else if (ch === 't') out += '\t'
      else if (ch === 'b') out += '\b'
      else out += ch
      continue
    }
    if (ch === '\\') {
      escaped = true
      continue
    }
    if (ch === '"') {
      inQuotes = !inQuotes
      continue
    }
    if (!inQuotes && (ch === '#' || ch === ';')) break
    out += ch
  }
  return out.trim()
}

function hasConfigContinuation(line: string): boolean {
  let count = 0
  for (let i = line.length - 1; i >= 0 && line[i] === '\\'; i -= 1) count += 1
  return count % 2 === 1
}

function parseGitConfigText(
  text: string,
  onEntry: (key: string, value: string, line: number) => boolean | void,
): void {
  let section = ''
  let subsection: string | null = null
  let pending = ''
  let pendingLine = 0
  const lines = text.split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index] ?? ''
    const line = pending ? `${pending}${rawLine.trimStart()}` : rawLine
    if (!pending) pendingLine = index + 1
    if (hasConfigContinuation(line)) {
      pending = line.slice(0, -1)
      continue
    }
    pending = ''
    const cleaned = line.trim()
    if (!cleaned || cleaned.startsWith('#') || cleaned.startsWith(';')) continue
    if (cleaned.startsWith('[')) {
      const header = /^\[([A-Za-z0-9.-]+)(?:\s+"((?:\\.|[^"\\])*)"\s*)?\]/.exec(cleaned)
      if (!header) continue
      const name = header[1] ?? ''
      if (header[2] !== undefined) {
        section = name.toLowerCase()
        subsection = parseGitConfigValue(header[2])
      } else {
        const dot = name.indexOf('.')
        section = (dot >= 0 ? name.slice(0, dot) : name).toLowerCase()
        subsection = dot >= 0 ? name.slice(dot + 1) : null
      }
      continue
    }
    const entry = /^([A-Za-z][A-Za-z0-9-]*)\s*(?:=\s*(.*))?$/.exec(cleaned)
    if (!entry || !section) continue
    const variable = entry[1] ?? ''
    const value = entry[2] === undefined ? 'true' : parseGitConfigValue(entry[2])
    const key = `${section}${subsection !== null ? `.${subsection}` : ''}.${variable}`
    if (onEntry(key, value, pendingLine) === false) return
  }
}

function classifyRepoConfigKey(
  rawKey: string,
  rawValue: string,
): { risk: string; filterName?: string; diffName?: string } | null {
  const lower = rawKey.toLowerCase()
  const value = rawValue.trim()
  if (lower === 'core.fsmonitor') {
    return { risk: 'core.fsmonitor runs an external monitor command during Git operations.' }
  }
  if (lower === 'core.sshcommand') {
    return { risk: 'core.sshCommand names a command Git runs for SSH remotes.' }
  }
  if (lower === 'core.pager') {
    return { risk: 'core.pager names the pager Git starts for output.' }
  }
  if (lower === 'core.editor') {
    return { risk: 'core.editor names the editor Git starts for commit messages or interactive commands.' }
  }
  if (lower === 'core.hookspath') {
    return { risk: 'core.hooksPath points Git at a hook directory that can run scripts during Git operations.' }
  }
  if (lower === 'core.attributesfile') {
    return { risk: 'core.attributesFile points Git at attributes that can select filters or diff drivers.' }
  }
  if (lower === 'credential.helper' || /^credential\..+\.helper$/.test(lower)) {
    return { risk: 'credential.helper names a credential helper that can run a command or receive credentials.' }
  }
  if (lower === 'gpg.program' || /^gpg\..+\.program$/.test(lower)) {
    return { risk: 'gpg.program names a signing program Git can run.' }
  }
  if (lower === 'diff.external') {
    return { risk: 'diff.external names a command Git runs as an external diff driver.' }
  }
  if (lower === 'safe.directory') {
    return { risk: 'safe.directory trusts a repository path; "*" disables Git ownership checks.' }
  }
  if (lower === 'include.path') {
    return { risk: 'include.path loads another Git config file, which can define command-execution keys.' }
  }
  if (/^includeif\..+\.path$/.test(lower)) {
    return { risk: 'includeIf path loads another Git config file when its condition matches, which can define command-execution keys.' }
  }
  if (/^alias\./.test(lower)) {
    if (value.startsWith('!')) {
      return { risk: 'alias is a shell escape: Git runs its value as a shell command.' }
    }
    return null
  }
  if (/^url\..+\.(insteadof|pushinsteadof)$/.test(lower)) {
    return { risk: 'url rewrite rule can redirect fetches or pushes to another host or helper.' }
  }
  const filterMatch = /^filter\.(.+)\.(clean|smudge|process)$/.exec(lower)
  if (filterMatch) {
    return {
      filterName: filterMatch[1],
      risk: `filter.${filterMatch[1]}.${filterMatch[2]} runs a command when Git filters files.`,
    }
  }
  const diffMatch = /^diff\.(.+)\.(textconv|command)$/.exec(lower)
  if (diffMatch) {
    return {
      diffName: diffMatch[1],
      risk: `diff.${diffMatch[1]}.${diffMatch[2]} runs a command to convert or compare file content.`,
    }
  }
  if (/^merge\..+\.driver$/.test(lower)) {
    return { risk: 'merge driver names a command Git runs for a custom merge.' }
  }
  if (/^mergetool\..+\.cmd$/.test(lower)) {
    return { risk: 'mergetool command names a command Git runs as a merge tool.' }
  }
  if (lower === 'lfs.url') {
    return { risk: 'lfs.url points Git LFS at an unexpected remote or helper.' }
  }
  if (/^lfs\.customtransfer\..+\.(path|args)$/.test(lower)) {
    return { risk: 'lfs custom transfer command names an external helper Git LFS can run.' }
  }
  if (lower === 'lfs.standalonetransferagent') {
    return { risk: 'lfs.standalonetransferagent names an external transfer agent Git LFS can run.' }
  }
  if (/^remote\..+\.(url|pushurl)$/.test(lower) && /ext::/i.test(value)) {
    return { risk: 'remote URL uses the ext:: transport, which runs an external command.' }
  }
  if (/^submodule\..+\.update$/.test(lower) && value.startsWith('!')) {
    return { risk: 'submodule update starts with "!", which runs a shell command for submodule updates.' }
  }
  if (/^submodule\..+\.url$/.test(lower) && /ext::/i.test(value)) {
    return { risk: 'submodule URL uses the ext:: transport, which runs an external command.' }
  }
  if (/^submodule\..+\.url$/.test(lower) && /:\/\/[^/\s@]+@/.test(value)) {
    return { risk: 'submodule URL embeds credentials; the value is masked.' }
  }
  return null
}

function scanGitConfigFile(
  text: string,
  file: string,
  scan: RepoConfigRiskScan,
  riskyFilters: Set<string>,
  riskyDiffs: Set<string>,
): void {
  parseGitConfigText(text, (key, value, line) => {
    if (scan.scannedKeys >= MAX_REPO_CONFIG_RISK_KEYS) {
      scan.keyCapHit = true
      return false
    }
    scan.scannedKeys += 1
    const classified = classifyRepoConfigKey(key, value)
    if (!classified) return
    if (classified.filterName && classified.risk.startsWith('filter.')) riskyFilters.add(classified.filterName)
    if (classified.diffName && classified.risk.startsWith('diff.')) riskyDiffs.add(classified.diffName)
    addRepoConfigRiskFinding(scan, key, value, file, line, classified.risk)
    return
  })
}

async function readBoundedRepoFile(
  workspaceDir: string,
  relPath: string,
  scan: RepoConfigRiskScan,
): Promise<string | null> {
  try {
    const abs = await resolveInsideReal(workspaceDir, relPath)
    const info = await lstat(abs)
    if (!info.isFile() || info.isSymbolicLink()) return null
    const maxBytes = Math.min(info.size, MAX_REPO_CONFIG_RISK_FILE_BYTES)
    if (info.size > MAX_REPO_CONFIG_RISK_FILE_BYTES) {
      scan.fileCuts.push(`${relPath} capped at ${MAX_REPO_CONFIG_RISK_FILE_BYTES} bytes`)
    }
    const handle = await open(abs, 'r')
    try {
      const buffer = Buffer.alloc(maxBytes)
      const { bytesRead } = await handle.read(buffer, 0, maxBytes, 0)
      return buffer.subarray(0, bytesRead).toString('utf8')
    } finally {
      await handle.close()
    }
  } catch {
    return null
  }
}

async function scanRepoConfigRisk(workspaceDir: string): Promise<RepoConfigRiskReport> {
  const scan = newRepoConfigRiskScan()
  const riskyFilters = new Set<string>()
  const riskyDiffs = new Set<string>()

  for (const [relPath, file] of [
    ['.git/config', '.git/config'],
    ['.gitmodules', '.gitmodules'],
  ] as const) {
    const text = await readBoundedRepoFile(workspaceDir, relPath, scan)
    if (text !== null) scanGitConfigFile(text, file, scan, riskyFilters, riskyDiffs)
  }

  if (riskyFilters.size > 0 || riskyDiffs.size > 0) {
    const attributes = await readBoundedRepoFile(workspaceDir, '.gitattributes', scan)
    if (attributes !== null) {
      const lines = attributes.split(/\r?\n/)
      for (let index = 0; index < lines.length; index += 1) {
        const raw = (lines[index] ?? '').trim()
        if (!raw || raw.startsWith('#')) continue
        const tokens = raw.split(/\s+/).slice(1)
        for (const token of tokens) {
          const match = /^(filter|diff)=(.+)$/.exec(token)
          if (!match) continue
          const kind = (match[1] ?? '').toLowerCase()
          const name = (match[2] ?? '').toLowerCase()
          if (kind === 'filter' && riskyFilters.has(name)) {
            addRepoConfigRiskFinding(
              scan,
              `attribute.filter=${match[2]}`,
              raw,
              '.gitattributes',
              index + 1,
              `This attribute line selects the configured filter "${name}".`,
            )
          } else if (kind === 'diff' && riskyDiffs.has(name)) {
            addRepoConfigRiskFinding(
              scan,
              `attribute.diff=${match[2]}`,
              raw,
              '.gitattributes',
              index + 1,
              `This attribute line selects the configured diff driver "${name}".`,
            )
          }
        }
      }
    }
  }

  try {
    const hooksDir = await resolveInsideReal(workspaceDir, '.git/hooks')
    const hooksInfo = await lstat(hooksDir)
    if (hooksInfo.isDirectory()) {
      const entries = await readdir(hooksDir, { withFileTypes: true })
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.isFile() || entry.name.endsWith('.sample')) continue
        const hookPath = join(hooksDir, entry.name)
        const info = await lstat(hookPath)
        if (!info.isFile() || info.isSymbolicLink()) continue
        if (process.platform !== 'win32' && (info.mode & 0o111) === 0) continue
        addRepoConfigRiskFinding(
          scan,
          `hook.${entry.name}`,
          `.git/hooks/${entry.name}`,
          `.git/hooks/${entry.name}`,
          null,
          `Repository hook "${entry.name}" may run during Git operations unless hooks are disabled.`,
        )
      }
    }
  } catch {
    // A repository without a hooks directory has no hook findings.
  }

  const reasons: string[] = [...scan.fileCuts]
  if (scan.keyCapHit) reasons.push(`config scan capped at ${MAX_REPO_CONFIG_RISK_KEYS} entries`)
  if (scan.omittedFindings > 0) {
    reasons.push(`findings capped at ${MAX_REPO_CONFIG_RISK_FINDINGS}; ${scan.omittedFindings} omitted`)
  }
  if (scan.cappedValues > 0) {
    reasons.push(`${scan.cappedValues} keys or values cut at ${MAX_REPO_CONFIG_RISK_VALUE_CHARS} chars`)
  }
  const truncated = reasons.length > 0
  return {
    findings: scan.findings,
    count: scan.findings.length,
    totalFindings: scan.totalFindings,
    omittedFindings: scan.omittedFindings,
    truncated,
    truncatedReason: truncated ? reasons.join('; ') : null,
    maxFindings: MAX_REPO_CONFIG_RISK_FINDINGS,
    maxValueChars: MAX_REPO_CONFIG_RISK_VALUE_CHARS,
    reportOnly: true,
    writes: false,
    executes: false,
    fixes: false,
    note: REPO_CONFIG_RISK_NOTE,
  }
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

  /**
   * R449: read-only unified diff for code_impact. `range` is a validated git
   * revset, never a raw option. Paths stay inside the workspace.
   */
  async rangeDiff(options: { range?: string; staged?: boolean; path?: string } = {}): Promise<string> {
    const args = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--unified=0']
    if (options.staged) args.push('--cached')
    const range = options.range?.trim()
    if (range) {
      if (range.length > 200 || range.startsWith('-') || !/^[A-Za-z0-9_./~^@{}+-]+$/.test(range)) {
        throw new Error(`INVALID_RANGE: git range "${range}" is not a simple revset like HEAD~1..HEAD or main...HEAD.`)
      }
      args.push(range)
    }
    args.push('--')
    const root = await resolveInsideReal(this.config.workspaceDir, '.')
    const target = await resolveInsideReal(this.config.workspaceDir, options.path ?? '.')
    const rel = toPosix(relative(root, target))
    if (rel && rel !== '.') args.push(rel)
    const { stdout } = await this.runGit(args, 30_000)
    return stdout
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
        repoConfigRisk: emptyRepoConfigRiskReport(),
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
      repoConfigRisk: await scanRepoConfigRisk(this.config.workspaceDir),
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

  /**
   * Read-only repository insights: worktrees, stashes, recent tags, file churn
   * hotspots, and top contributors (capped and safe on empty repos).
   */
  async insights(options: { maxCommits?: number } = {}): Promise<GitInsightsReport> {
    if (!(await this.isRepo())) {
      return {
        isRepo: false,
        worktrees: [],
        stashCount: 0,
        stashes: [],
        tags: [],
        analyzedCommits: 0,
        hotspots: [],
        contributors: [],
      }
    }
    const maxCommits = Math.min(Math.max(Math.trunc(options.maxCommits ?? 100), 1), 300)
    const safeGit = async (args: string[]): Promise<string> => {
      try {
        const res = await this.runGit(args)
        return res.stdout
      } catch {
        return ''
      }
    }

    const [wtOut, stashOut, tagOut, authorsOut, filesOut] = await Promise.all([
      safeGit(['worktree', 'list', '--porcelain']),
      safeGit(['stash', 'list', '--format=%gd%x09%gs']),
      safeGit(['tag', '-l', '--sort=-creatordate', '--format=%(refname:short)%09%(creatordate:iso-strict)%09%(contents:subject)']),
      safeGit(['log', '-n', String(maxCommits), '--format=%an']),
      safeGit(['log', '-n', String(maxCommits), '--name-only', '--format=']),
    ])

    const worktrees: GitWorktreeEntry[] = []
    let curWt: GitWorktreeEntry | null = null
    const flushWt = () => {
      if (curWt && worktrees.length < 50) worktrees.push(curWt)
      curWt = null
    }
    for (const rawLine of wtOut.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line) { flushWt(); continue }
      if (line.startsWith('worktree ')) {
        flushWt()
        curWt = { path: line.slice(9).trim(), head: '', branch: null, bare: false, detached: false }
      } else if (curWt && line.startsWith('HEAD ')) {
        curWt.head = line.slice(5).trim().slice(0, 12)
      } else if (curWt && line.startsWith('branch ')) {
        curWt.branch = line.slice(7).trim().replace(/^refs\/heads\//, '')
      } else if (curWt && line === 'bare') {
        curWt.bare = true
      } else if (curWt && line === 'detached') {
        curWt.detached = true
      }
    }
    flushWt()

    const stashLines = stashOut.split(/\r?\n/).filter((l) => l.trim().length > 0)
    const stashCount = stashLines.length
    const stashes: GitStashEntry[] = stashLines.slice(0, 20).map((line) => {
      const [ref = '', ...rest] = line.split('\t')
      return { ref: ref.trim(), message: rest.join('\t').trim().slice(0, 200) }
    })

    const tags: GitTagEntry[] = tagOut
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0)
      .slice(0, 20)
      .map((line) => {
        const [name = '', date = '', ...rest] = line.split('\t')
        return {
          name: name.trim(),
          date: date.trim() || null,
          subject: rest.join('\t').trim().slice(0, 160),
        }
      })

    const authorCounts = new Map<string, number>()
    let analyzedCommits = 0
    for (const line of authorsOut.split(/\r?\n/)) {
      const name = line.trim()
      if (!name) continue
      analyzedCommits += 1
      authorCounts.set(name, (authorCounts.get(name) ?? 0) + 1)
    }
    const contributors: GitContributorEntry[] = [...authorCounts.entries()]
      .map(([name, commits]) => ({ name, commits }))
      .sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name))
      .slice(0, 15)

    const fileCounts = new Map<string, number>()
    for (const line of filesOut.split(/\r?\n/)) {
      const path = line.trim()
      if (!path) continue
      fileCounts.set(path, (fileCounts.get(path) ?? 0) + 1)
    }
    const hotspots: GitHotspotEntry[] = [...fileCounts.entries()]
      .map(([path, touches]) => ({ path, touches }))
      .sort((a, b) => b.touches - a.touches || a.path.localeCompare(b.path))
      .slice(0, 15)

    return { isRepo: true, worktrees, stashCount, stashes, tags, analyzedCommits, hotspots, contributors }
  }

  /**
   * Read-only Conventional Commits release-notes generator. Auto-detects the
   * latest tag when `since` is omitted and validates explicit refs strictly.
   */
  async releaseNotes(options: { since?: string; maxCommits?: number } = {}): Promise<GitReleaseNotesReport> {
    if (!(await this.isRepo())) {
      return { isRepo: false, since: null, commitCount: 0, breakingCount: 0, sections: {}, markdown: '' }
    }
    const maxCommits = Math.min(Math.max(Math.trunc(options.maxCommits ?? 100), 1), 200)
    let since: string | null = null
    if (options.since !== undefined && options.since.trim().length > 0) {
      const candidate = options.since.trim()
      if (candidate.startsWith('-') || !/^[A-Za-z0-9._/^~-]{1,120}$/.test(candidate)) {
        throw new Error(`Invalid git ref "${candidate}".`)
      }
      since = candidate
    } else {
      try {
        const tagRes = await this.runGit(['describe', '--tags', '--abbrev=0'])
        const found = tagRes.stdout.trim()
        if (found) since = found
      } catch {
        since = null
      }
    }

    const args = ['log']
    if (since) args.push(`${since}..HEAD`)
    args.push('-n', String(maxCommits), '--format=%H%x1f%h%x1f%cs%x1f%an%x1f%s%x1e')

    let stdout = ''
    try {
      stdout = (await this.runGit(args)).stdout
    } catch {
      return { isRepo: true, since, commitCount: 0, breakingCount: 0, sections: {}, markdown: '' }
    }

    const sections: Record<string, GitReleaseNoteEntry[]> = {}
    const pushSection = (heading: string, entry: GitReleaseNoteEntry) => {
      if (!sections[heading]) sections[heading] = []
      sections[heading]!.push(entry)
    }

    let commitCount = 0
    let breakingCount = 0
    for (const rawRec of stdout.split('\x1e')) {
      const rec = rawRec.trim()
      if (!rec) continue
      const fields = rec.split('\x1f')
      const hash = (fields[1] ?? '').trim()
      const date = (fields[2] ?? '').trim()
      const author = (fields[3] ?? '').trim()
      const subject = (fields[4] ?? '').trim()
      if (!subject) continue
      commitCount += 1

      const cc = /^([a-z]+)(?:\([^)]*\))?(!)?:\s*(.+)$/i.exec(subject)
      const type = (cc?.[1] ?? 'other').toLowerCase()
      const breaking = Boolean(cc?.[2]) || /BREAKING CHANGE/i.test(subject)
      const entry: GitReleaseNoteEntry = { hash, date, author, subject, type, breaking }

      if (breaking) {
        breakingCount += 1
        pushSection('Breaking Changes', entry)
      }
      if (type === 'feat') pushSection('Features', entry)
      else if (type === 'fix') pushSection('Bug Fixes', entry)
      else if (type === 'perf') pushSection('Performance', entry)
      else if (type === 'security' || type === 'sec') pushSection('Security', entry)
      else if (type === 'docs') pushSection('Documentation', entry)
      else pushSection('Other', entry)
    }

    const order = ['Breaking Changes', 'Features', 'Bug Fixes', 'Performance', 'Security', 'Documentation', 'Other']
    const mdLines: string[] = [since ? `# Release Notes (since ${since})` : '# Release Notes']
    for (const heading of order) {
      const list = sections[heading]
      if (!list || list.length === 0) continue
      mdLines.push('', `## ${heading}`)
      for (const item of list) {
        mdLines.push(`- ${item.subject} (${item.hash}, ${item.date})`)
      }
    }

    return {
      isRepo: true,
      since,
      commitCount,
      breakingCount,
      sections,
      markdown: mdLines.join('\n'),
    }
  }
}
