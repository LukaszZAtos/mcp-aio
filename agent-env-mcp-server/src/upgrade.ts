import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { config } from './config.js'
import { exportState, importState } from './store/state-archive.js'

const PACKAGE_NAME = 'agent-env-mcp-server'
const DEFAULT_REGISTRY = 'https://registry.npmjs.org'
const DEFAULT_CHANGELOG_URL = 'https://raw.githubusercontent.com/LukaszZAtos/mcp-aio/main/agent-env-mcp-server/CHANGELOG.md'
const REGISTRY_TIMEOUT_MS = 15_000
const COMMAND_TIMEOUT_MS = 300_000

class UpgradeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UpgradeError'
  }
}

interface ParsedVersion {
  major: number
  minor: number
  patch: number
  prerelease: string[]
}

interface LatestRelease {
  version: string
  date: string
}

interface ChangelogEntry {
  version: string
  date: string
  section: string
  text: string
}

interface CommandResult {
  code: number
  stdout: string
  stderr: string
  error?: string
}

interface DoctorResult {
  ok: boolean
  failure: string
}

function parseVersion(raw: string): ParsedVersion | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(raw.trim())
  if (!match) return null
  return {
    major: Number.parseInt(match[1]!, 10),
    minor: Number.parseInt(match[2]!, 10),
    patch: Number.parseInt(match[3]!, 10),
    prerelease: match[4] ? match[4].split('.') : [],
  }
}

function compareVersions(a: string, b: string): number {
  const left = parseVersion(a)
  const right = parseVersion(b)
  if (!left || !right) return 0
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (left[key] !== right[key]) return left[key] < right[key] ? -1 : 1
  }
  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0
  if (left.prerelease.length === 0) return 1
  if (right.prerelease.length === 0) return -1
  const length = Math.max(left.prerelease.length, right.prerelease.length)
  for (let index = 0; index < length; index += 1) {
    const one = left.prerelease[index]
    const two = right.prerelease[index]
    if (one === undefined) return -1
    if (two === undefined) return 1
    if (one === two) continue
    const numericOne = /^\d+$/.test(one)
    const numericTwo = /^\d+$/.test(two)
    if (numericOne && numericTwo) return Number.parseInt(one, 10) < Number.parseInt(two, 10) ? -1 : 1
    if (numericOne !== numericTwo) return numericOne ? -1 : 1
    return one < two ? -1 : 1
  }
  return 0
}

function formatDate(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return ''
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim())
  return match ? match[1]! : value.trim()
}

function stamp(): string {
  return new Date().toISOString().slice(11, 23)
}

function logStep(message: string): void {
  process.stderr.write(`[${stamp()}] ${message.replace(/\s+/g, ' ').trim()}\n`)
}

function finishSentence(text: string): void {
  const clean = text.replace(/\s+/g, ' ').trim()
  process.stdout.write(`${clean}${clean.endsWith('.') ? '' : '.'}\n`)
}

function oneLine(value: string, fallback = ''): string {
  const line = value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .find((item) => item.length > 0)
  return line ? line.replace(/\s+/g, ' ').slice(0, 240) : fallback
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function registryUrl(): string {
  const base = (process.env.AGENT_ENV_UPGRADE_REGISTRY?.trim() || DEFAULT_REGISTRY).replace(/\/+$/, '')
  const suffix = `/${PACKAGE_NAME}`
  return base.endsWith(suffix) ? base : `${base}${suffix}`
}

function changelogUrl(): string {
  return process.env.AGENT_ENV_UPGRADE_CHANGELOG_URL?.trim() || DEFAULT_CHANGELOG_URL
}

function npmCommand(): string {
  return process.env.AGENT_ENV_UPGRADE_NPM?.trim() || (process.platform === 'win32' ? 'npm.cmd' : 'npm')
}

function runCommand(command: string, args: string[], timeoutMs: number): Promise<CommandResult> {
  return new Promise((resolveResult) => {
    let child
    try {
      child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env, windowsHide: true })
    } catch (error) {
      resolveResult({ code: 127, stdout: '', stderr: '', error: errorMessage(error) })
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (result: CommandResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveResult(result)
    }
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      finish({ code: 124, stdout, stderr, error: `timed out after ${Math.round(timeoutMs / 1000)} s` })
    }, timeoutMs)
    timer.unref?.()
    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout += chunk.toString()
    })
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr += chunk.toString()
    })
    child.on('error', (error) => {
      finish({ code: 127, stdout, stderr, error: errorMessage(error) })
    })
    child.on('close', (code, signal) => {
      finish({
        code: code ?? 1,
        stdout,
        stderr,
        ...(signal ? { error: `terminated by ${signal}` } : {}),
      })
    })
  })
}

function fetchFailureReason(error: unknown): string {
  if (error && typeof error === 'object') {
    const record = error as { name?: string; message?: string; cause?: { code?: string; message?: string } }
    if (record.cause && typeof record.cause === 'object') {
      if (typeof record.cause.code === 'string' && record.cause.code) return record.cause.code
      if (typeof record.cause.message === 'string' && record.cause.message) return record.cause.message
    }
    if (record.name === 'TimeoutError' || record.name === 'AbortError') return 'timed out'
    if (typeof record.message === 'string' && record.message) return record.message
  }
  return 'network error'
}

async function fetchJson(url: string): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': `${PACKAGE_NAME}/${config.version}` },
      signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
    })
  } catch (error) {
    throw new UpgradeError(`cannot reach the registry at ${url} (${fetchFailureReason(error)}); no changes made`)
  }
  if (!response.ok) {
    throw new UpgradeError(`registry answered HTTP ${response.status} at ${url}; no latest version available; no changes made`)
  }
  const text = await response.text().catch(() => '')
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new UpgradeError('registry response is not valid JSON; no latest version available; no changes made')
  }
}

async function fetchLatest(log: (message: string) => void): Promise<LatestRelease> {
  const url = registryUrl()
  log(`registry: ${url}`)
  const parsed = await fetchJson(url)
  if (!isRecord(parsed) || !isRecord(parsed['dist-tags'])) {
    throw new UpgradeError('registry has no latest version for agent-env-mcp-server; no changes made')
  }
  const latestRaw = parsed['dist-tags']?.latest
  if (typeof latestRaw !== 'string' || !latestRaw.trim()) {
    throw new UpgradeError('registry has no latest version for agent-env-mcp-server; no changes made')
  }
  const version = latestRaw.trim()
  if (!parseVersion(version)) {
    throw new UpgradeError(`registry reports an invalid latest version "${version}"; no changes made`)
  }
  const time = isRecord(parsed.time) ? parsed.time : {}
  const date = formatDate(time[version])
  return { version, date }
}

async function fetchChangelog(log: (message: string) => void): Promise<{ text: string | null; error: string }> {
  const url = changelogUrl()
  log(`changelog: ${url}`)
  let response: Response
  try {
    response = await fetch(url, {
      headers: { 'user-agent': `${PACKAGE_NAME}/${config.version}` },
      signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
    })
  } catch (error) {
    return { text: null, error: fetchFailureReason(error) }
  }
  if (!response.ok) return { text: null, error: `HTTP ${response.status}` }
  const text = await response.text().catch(() => '')
  return text.trim() ? { text, error: '' } : { text: null, error: 'empty response' }
}

function parseChangelog(markdown: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = []
  let version: string | null = null
  let date = ''
  let section = ''
  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim()
    const heading = /^##\s+\[?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\]?(?:\s+-\s+(\d{4}-\d{2}-\d{2}))?/.exec(trimmed)
    if (heading) {
      version = heading[1] ?? null
      date = heading[2] ?? ''
      section = ''
      continue
    }
    if (/^##\s+/.test(trimmed)) {
      version = null
      continue
    }
    if (!version) continue
    const subheading = /^###\s+(.+)$/.exec(trimmed)
    if (subheading) {
      section = subheading[1]!.trim()
      continue
    }
    const bullet = /^[-*]\s+(.+)$/.exec(trimmed)
    if (!bullet) continue
    const raw = bullet[1]!
      .replace(/`/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\*\*/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!raw) continue
    entries.push({ version, date, section, text: raw.length > 200 ? `${raw.slice(0, 197)}...` : raw })
  }
  return entries
}

function classifyEntry(entry: ChangelogEntry): string[] {
  const tags: string[] = []
  const section = entry.section.toLowerCase()
  const text = entry.text.toLowerCase()
  const behavior =
    /^(changed|removed|deprecated|security)$/.test(section) ||
    /\b(breaking|no longer|now defaults?|default (?:is|changed|now)|changed|removed|renamed|refuses?|rejects?|instead)\b/.test(text)
  const action =
    /\b(requires?|must\b|run `|run the|migrat(?:e|ion)|re-?authenticate|after (?:upgrading|updating)|set the|configure|restart)\b/.test(
      text,
    )
  if (behavior) tags.push('behavior change')
  if (action) tags.push('post-update step')
  return tags
}

function formatCheckReport(
  installed: string,
  latest: LatestRelease,
  changelog: string | null,
  changelogError: string,
  entries: ChangelogEntry[],
): string[] {
  const date = latest.date || entries.find((entry) => entry.version === latest.version)?.date || 'date unknown'
  const lines = [`Latest: ${latest.version} (${date})`, `Installed: ${installed}`]
  if (changelog === null) {
    lines.push(`CHANGELOG unavailable: ${changelogError || 'no response'}`)
    return lines
  }
  const between = entries.filter(
    (entry) => compareVersions(entry.version, installed) > 0 && compareVersions(entry.version, latest.version) <= 0,
  )
  if (between.length === 0) {
    lines.push(`No CHANGELOG entries between ${installed} and ${latest.version}.`)
    return lines
  }
  lines.push(`Changes from ${installed} to ${latest.version}:`)
  let currentVersion = ''
  for (const entry of between.sort((a, b) => compareVersions(b.version, a.version))) {
    if (entry.version !== currentVersion) {
      currentVersion = entry.version
      const entryDate = entry.date || formatDate(latest.date) || 'date unknown'
      lines.push(`## ${entry.version} - ${entryDate}`)
    }
    const tags = classifyEntry(entry)
    const prefix = tags.length > 0 ? `${tags.map((tag) => `[${tag}]`).join(' ')} ` : ''
    lines.push(`- ${prefix}${entry.text}`)
  }
  return lines
}

async function nextBackupDir(home: string): Promise<string> {
  const base = `state-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`
  let candidate = join(home, base)
  let suffix = 1
  while (await stat(candidate).catch(() => null)) {
    candidate = join(home, `${base}-${suffix++}`)
  }
  return candidate
}

async function installPackage(version: string): Promise<void> {
  const npm = npmCommand()
  const spec = `${PACKAGE_NAME}@${version}`
  const args = ['install', '-g', spec]
  logStep(`install: ${npm} ${args.join(' ')}`)
  const result = await runCommand(npm, args, COMMAND_TIMEOUT_MS)
  if (result.code !== 0) {
    const reason = result.error || oneLine(result.stderr) || oneLine(result.stdout) || `exit code ${result.code}`
    throw new UpgradeError(`installing ${spec} failed (${reason})`)
  }
  logStep(`installed ${spec}`)
}

function doctorFailureFromOutput(stdout: string, stderr: string, code: number): { ok: boolean; failure: string } {
  let parsed: unknown = null
  try {
    parsed = JSON.parse(stdout) as unknown
  } catch {
    parsed = null
  }
  if (isRecord(parsed)) {
    const checks = Array.isArray(parsed.checks) ? parsed.checks : Array.isArray(parsed.lines) ? parsed.lines : []
    const failed = checks
      .filter((item): item is Record<string, unknown> => isRecord(item) && item.status === 'fail')
      .map((item) => `${typeof item.label === 'string' ? item.label : 'check'}: ${typeof item.detail === 'string' ? item.detail : 'failed'}`)
    const ok = code === 0 && parsed.ok !== false && parsed.exitCode !== 1 && failed.length === 0
    return { ok, failure: failed.join('; ') || oneLine(stderr) || oneLine(stdout) || `doctor exited ${code}` }
  }
  const ok = code === 0
  return { ok, failure: oneLine(stderr) || oneLine(stdout) || `doctor exited ${code}` }
}

async function runDoctorAfterInstall(version: string): Promise<DoctorResult> {
  const override = process.env.AGENT_ENV_UPGRADE_DOCTOR?.trim()
  let command: string
  let args: string[]
  if (override) {
    command = resolve(override)
    args = ['doctor', '--json']
    logStep(`doctor: ${command} doctor --json`)
  } else {
    const npm = npmCommand()
    const rootResult = await runCommand(npm, ['root', '-g'], 30_000)
    const globalRoot = rootResult.code === 0 ? rootResult.stdout.trim() : ''
    const entry = globalRoot ? join(globalRoot, PACKAGE_NAME, 'dist', 'index.js') : ''
    if (entry && existsSync(entry)) {
      command = process.execPath
      args = [entry, 'doctor', '--json']
      logStep(`doctor: ${entry} doctor --json (${version})`)
    } else {
      command = process.platform === 'win32' ? 'agent-env-mcp.cmd' : 'agent-env-mcp'
      args = ['doctor', '--json']
      logStep(`doctor: ${command} doctor --json (${version})`)
    }
  }
  const result = await runCommand(command, args, COMMAND_TIMEOUT_MS)
  const failure = doctorFailureFromOutput(result.stdout, result.stderr, result.code)
  if (!failure.ok && result.error && !failure.failure) failure.failure = result.error
  return failure
}

async function runUpgrade(check: boolean, dryRun: boolean): Promise<number> {
  const installed = config.version
  let latest: LatestRelease
  try {
    latest = await fetchLatest(logStep)
  } catch (error) {
    if (error instanceof UpgradeError) {
      logStep(`registry check failed: ${error.message}`)
      finishSentence(`No change: ${error.message}`)
      return 1
    }
    throw error
  }
  const order = compareVersions(latest.version, installed)
  const date = latest.date || 'date unknown'
  logStep(`target: latest ${latest.version} (${date}), installed ${installed}`)

  if (order === 0) {
    const sentence = `Up to date: installed ${installed} is the latest version; no changes made.`
    if (check) process.stdout.write(`Latest: ${latest.version} (${date})\nInstalled: ${installed}\n`)
    finishSentence(sentence)
    return 0
  }
  if (order < 0) {
    const sentence = `No change: latest registry version ${latest.version} (${date}) is older than installed ${installed}; no changes made.`
    if (check) process.stdout.write(`Latest: ${latest.version} (${date})\nInstalled: ${installed}\n`)
    finishSentence(sentence)
    return 1
  }

  if (check) {
    const changelog = await fetchChangelog(logStep)
    if (changelog.text === null) logStep(`changelog unavailable: ${changelog.error}`)
    const entries = changelog.text === null ? [] : parseChangelog(changelog.text)
    const lines = formatCheckReport(installed, latest, changelog.text, changelog.error, entries)
    process.stdout.write(`${lines.join('\n')}\n`)
    finishSentence(`Update available: ${installed} -> ${latest.version}; run "npx agent-env-mcp-server upgrade" to install it.`)
    return 0
  }

  const backupDir = await nextBackupDir(config.home)
  const archivePath = join(backupDir, 'state.json')

  if (dryRun) {
    logStep('dry run: no files, packages or state will be changed')
    logStep(`step 1/5: registry reports ${latest.version} (${date}); installed ${installed}`)
    logStep(`step 2/5: export state archive to ${archivePath} with the existing state export`)
    logStep(`step 3/5: install ${PACKAGE_NAME}@${latest.version} with ${npmCommand()} install -g`)
    logStep(`step 4/5: run doctor --json from the installed version ${latest.version}`)
    logStep(`step 5/5: if doctor fails, install ${PACKAGE_NAME}@${installed} and restore state from the archive; exit 2`)
    finishSentence(
      `Dry run: would upgrade ${installed} -> ${latest.version}, export state to ${archivePath}, install the new version, run doctor and roll back on failure; no changes made.`,
    )
    return 0
  }

  logStep(`backup state: export to ${archivePath}`)
  try {
    const exported = await exportState(config.home, archivePath)
    logStep(`backup created: ${exported.files} file(s), checksum ${exported.checksum.slice(0, 12)}`)
  } catch (error) {
    logStep(`backup failed: ${errorMessage(error)}`)
    finishSentence(`No change: state backup failed (${errorMessage(error)}); no new version was installed.`)
    return 1
  }

  try {
    await installPackage(latest.version)
  } catch (error) {
    logStep(`install failed: ${errorMessage(error)}`)
    finishSentence(`Upgrade failed: ${errorMessage(error)}; state backup kept at ${archivePath}; no new version was installed.`)
    return 1
  }

  logStep(`doctor: running for version ${latest.version}`)
  const doctor = await runDoctorAfterInstall(latest.version)
  if (doctor.ok) {
    logStep('doctor passed')
    finishSentence(
      `Upgrade complete: ${installed} -> ${latest.version}; doctor passed; state backup is at ${archivePath}.`,
    )
    return 0
  }

  logStep(`doctor failed: ${doctor.failure}`)
  logStep(`rollback: install previous version ${installed}`)
  try {
    await installPackage(installed)
  } catch (error) {
    logStep(`rollback install failed: ${errorMessage(error)}`)
    try {
      await importState(archivePath, config.home, { force: true, backup: false, exact: true })
      logStep('rollback: state restored from archive')
    } catch (restoreError) {
      logStep(`rollback: state restore failed: ${errorMessage(restoreError)}`)
    }
    finishSentence(
      `Rollback incomplete: previous version ${installed} could not be installed (${errorMessage(error)}); backup is at ${archivePath}; doctor failure was: ${doctor.failure}.`,
    )
    return 1
  }
  logStep(`rollback: restore state byte-for-byte from ${archivePath}`)
  try {
    await importState(archivePath, config.home, { force: true, backup: false, exact: true })
  } catch (error) {
    logStep(`rollback state restore failed: ${errorMessage(error)}`)
    finishSentence(
      `Rollback incomplete: version ${installed} is installed but state restore failed (${errorMessage(error)}); backup is at ${archivePath}; doctor failure was: ${doctor.failure}.`,
    )
    return 1
  }
  logStep('rollback complete')
  finishSentence(
    `Upgrade failed and rolled back to ${installed}: doctor failed (${doctor.failure}); state restored byte-for-byte from ${archivePath}.`,
  )
  return 2
}

export async function runUpgradeCommand(args: string[]): Promise<number> {
  try {
    return await runUpgrade(args.includes('--check'), args.includes('--dry-run'))
  } catch (error) {
    const message = errorMessage(error)
    logStep(`upgrade error: ${message}`)
    finishSentence(`Upgrade failed: ${message}.`)
    return 1
  }
}

