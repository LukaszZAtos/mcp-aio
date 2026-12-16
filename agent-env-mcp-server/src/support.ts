import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { arch, platform, release, type as osType, version as osVersion } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { gzipSync } from 'node:zlib'

import { config } from './config.js'
import { formatDoctorJson, runDoctor } from './doctor.js'
import { packTar, type TarEntry } from './lib/tar.js'
import { inspectAgentHome, readSchemaManifest, STORE_SCHEMA_VERSION } from './store/schema.js'
import { TOOL_GROUPS } from './tools/env.js'

export const SUPPORT_LOG_LINES = 200
const CLIENT_PROFILES = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full']
const SKIP_LOG_DIRS = new Set([
  '.git',
  'node_modules',
  'sandbox',
  'browser',
  'snapshots',
  'artifacts',
  'databases',
  'sources-cache',
  'test-runs',
  'apps',
  '.locks',
  '.quarantine',
])

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function hashed(value: string): string {
  return value.startsWith('sha256:') ? value : `sha256:${sha256(value)}`
}

function isPrivateIpv4(address: string): boolean {
  const parts = address.split('.').map((part) => Number.parseInt(part, 10))
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false
  const [a, b] = parts
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  )
}

function isSensitiveKey(key: string): boolean {
  if (!key) return false
  if (/(file|dir|path|url|name|id|count|ms|timeout|length|retention|groups|version|mode|profile|profiles)$/i.test(key)) {
    return false
  }
  if (
    /^(secretKey|uiToken|githubToken|cloudflareToken|apiKey|api_key|secret|token|password|passwd|accessToken|refreshToken|clientSecret|authorization|cookie|privateKey|openaiApiKey|anthropicApiKey|googleApiKey)$/i.test(
      key,
    )
  ) {
    return true
  }
  return /(^|_)(secret|token|password|passwd|api_?key|access_?key|private_?key|credential|authorization|cookie)(_|$)/i.test(key)
}

const TOKEN_PATTERNS: RegExp[] = [
  /\baenv_[A-Za-z0-9_-]{16,}\b/g,
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
]

function scanString(input: string): string {
  if (!input) return input
  let text = input
  for (const pattern of TOKEN_PATTERNS) {
    text = text.replace(pattern, (match) => hashed(match))
  }
  text = text.replace(/\b(Bearer|Basic)\s+([A-Za-z0-9._~+/-]{12,}=*)/gi, (match, scheme: string, value: string) => {
    if (value.startsWith('sha256:')) return match
    return `${scheme} ${hashed(value)}`
  })
  text = text.replace(
    /(\b(?:api[_-]?key|access[_-]?key|secret(?:[_-]?key)?|token|password|passwd|client[_-]?secret|private[_-]?key)\b\s*[:=]\s*)(?:"([^"]+)"|'([^']+)'|([^\s,;]+))/gi,
    (match, prefix: string, dq?: string, sq?: string, bare?: string) => {
      const value = dq ?? sq ?? bare ?? ''
      if (!value || value.startsWith('sha256:') || value.toLowerCase() === 'bearer' || value.toLowerCase() === 'basic') return match
      if (dq !== undefined) return `${prefix}"${hashed(value)}"`
      if (sq !== undefined) return `${prefix}'${hashed(value)}'`
      return `${prefix}${hashed(value)}`
    },
  )
  text = text.replace(
    /\b(?:10|127)\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|\b192\.168\.\d{1,3}\.\d{1,3}\b|\b172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b|\b169\.254\.\d{1,3}\.\d{1,3}\b/g,
    (match) => (isPrivateIpv4(match) ? hashed(match) : match),
  )
  text = text.replace(
    /(?<![0-9a-f:])(?:::1|0:0:0:0:0:0:0:1|f[cd][0-9a-f]{2}:[0-9a-f:]+|fe80:[0-9a-f:]+)(?![0-9a-f:])/gi,
    (match) => hashed(match),
  )
  return text
}

/** Deep scanner: every string, object key and sensitive field is scanned or hashed. */
export function scanSecrets(value: unknown, key = ''): unknown {
  if (typeof value === 'string') {
    if (isSensitiveKey(key) && value.length > 0) return hashed(value)
    return scanString(value)
  }
  if (Array.isArray(value)) return value.map((item) => scanSecrets(item, key))
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [entryKey, entryValue] of Object.entries(value as Record<string, unknown>)) {
      const safeKey = scanString(entryKey)
      out[safeKey] = scanSecrets(entryValue, entryKey)
    }
    return out
  }
  return value
}

function scanJson(value: unknown): Buffer {
  const scanned = scanSecrets(value)
  const text = scanString(`${JSON.stringify(scanned, null, 2)}\n`)
  return Buffer.from(text, 'utf8')
}

function scanText(value: string): Buffer {
  return Buffer.from(scanString(value), 'utf8')
}

function isLogFile(relativePath: string): boolean {
  return basename(relativePath).toLowerCase().endsWith('.log') || relativePath.startsWith('logs/')
}

async function findLogFiles(home: string, relativeDir = ''): Promise<string[]> {
  const dir = relativeDir ? join(home, relativeDir) : home
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const out: string[] = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = relativeDir ? `${relativeDir}/${entry.name}` : entry.name
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) {
      if (SKIP_LOG_DIRS.has(entry.name) || entry.name.startsWith('state-backup-')) continue
      out.push(...(await findLogFiles(home, rel)))
    } else if (entry.isFile() && isLogFile(rel)) {
      out.push(rel)
    }
  }
  return out
}

async function collectLogs(home: string): Promise<{ text: string; files: string[]; lines: number }> {
  const paths = new Set<string>()
  for (const rel of await findLogFiles(home)) paths.add(resolve(join(home, rel)))
  const explicit = process.env.AGENT_ENV_LOG_FILE?.trim()
  if (explicit) {
    const full = resolve(explicit)
    const info = await stat(full).catch(() => null)
    if (info?.isFile()) paths.add(full)
  }
  const files: Array<{ path: string; mtimeMs: number; relative: string }> = []
  for (const full of paths) {
    const info = await stat(full).catch(() => null)
    if (!info?.isFile()) continue
    const rel = full.startsWith(`${resolve(home)}${sep}`) ? relative(resolve(home), full).split(sep).join('/') : full
    files.push({ path: full, mtimeMs: info.mtimeMs, relative: rel })
  }
  files.sort((a, b) => a.mtimeMs - b.mtimeMs || a.relative.localeCompare(b.relative))
  const allLines: string[] = []
  for (const file of files) {
    const text = await readFile(file.path, 'utf8').catch(() => '')
    for (const line of text.split(/\r?\n/)) {
      if (line.length > 0) allLines.push(line)
    }
  }
  const last = allLines.slice(-SUPPORT_LOG_LINES)
  return { text: last.length > 0 ? `${last.join('\n')}\n` : '', files: files.map((file) => file.relative), lines: last.length }
}

function collectEnv(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of Object.keys(process.env).sort()) {
    if (!/^(AGENT_ENV_|AENV_|OPENAI_|ANTHROPIC_|GOOGLE_|GEMINI_|CLOUDFLARE_|GITHUB_|AWS_|MCP_)/i.test(key)) continue
    const value = process.env[key]
    if (typeof value === 'string') out[key] = value
  }
  return out
}

async function collectStateFiles(home: string): Promise<unknown> {
  let report
  try {
    report = await inspectAgentHome(home)
  } catch (error) {
    return {
      home,
      schemaVersionSupported: STORE_SCHEMA_VERSION,
      files: [],
      error: error instanceof Error ? error.message : String(error),
    }
  }
  const files = []
  for (const entry of report.entries) {
    const info = await stat(join(home, entry.file)).catch(() => null)
    files.push({
      file: entry.file,
      kind: entry.kind,
      sizeBytes: info?.size ?? null,
      schemaVersion: entry.from,
      targetVersion: entry.to,
      action: entry.action,
      ...(entry.reason ? { reason: entry.reason } : {}),
    })
  }
  const manifest = await readSchemaManifest(home)
  return {
    home,
    schemaVersionSupported: STORE_SCHEMA_VERSION,
    fileCount: files.length,
    files,
    migration: manifest
      ? { updatedAt: manifest.updatedAt, schemaVersion: manifest.schemaVersion, migrated: manifest.migrated }
      : null,
  }
}

function collectSystem(logs: { files: string[]; lines: number }): unknown {
  const toolCount = TOOL_GROUPS.reduce((sum, group) => sum + group.tools.length, 0)
  return {
    serverVersion: config.version,
    node: process.version,
    system: {
      platform: platform(),
      release: release(),
      arch: arch(),
      type: osType(),
      osVersion: osVersion(),
    },
    tools: {
      count: toolCount,
      groups: TOOL_GROUPS.length,
      groupNames: TOOL_GROUPS.map((entry) => entry.group),
      selectedGroups: config.toolGroups,
    },
    profiles: CLIENT_PROFILES,
    logs: {
      maxLines: SUPPORT_LOG_LINES,
      lines: logs.lines,
      files: logs.files,
    },
  }
}

async function collectDoctor(): Promise<unknown> {
  try {
    const report = await runDoctor({})
    return JSON.parse(formatDoctorJson(report)) as unknown
  } catch (error) {
    return { ok: false, exitCode: 1, error: error instanceof Error ? error.message : String(error) }
  }
}

function readmeText(generatedAt: string): string {
  return `agent-env-mcp-server support archive
Generated: ${generatedAt}
Created by: npx agent-env-mcp-server support (local command)

What this is:
One local support bundle for a problem report. Extract it with "tar -xzf <file>" and read the files below.

How it was made:
The command collected local information only: version and system details, the doctor --json result, state file metadata, the last ${SUPPORT_LOG_LINES} log lines and the resolved configuration. It made no upload, sent no telemetry and created no ticket number.

Files inside:
- README.txt: this file.
- system.json: server version, Node version, OS, tool and group counts, profiles and log file metadata.
- doctor.json: the result of doctor --json.
- state-files.json: state file names, sizes and schema versions (no file contents).
- logs.txt: the last ${SUPPORT_LOG_LINES} lines from local log files.
- config.json: resolved config and relevant environment overrides, with secrets scanned.

What was redacted:
Every string, name and key passed through a local secret scan before this archive was built. Keys, API keys, tokens, passwords, authorization values and private network addresses (10/8, 172.16/12, 192.168/16, 169.254/16, loopback and private IPv6) are replaced with "sha256:<hex>" digests. State file contents are never included, only names, sizes and schema versions. Raw values are not stored in this archive.
`
}

interface BuiltArchive {
  entries: Array<{ name: string; data: Buffer }>
  archive: Buffer
  generatedAt: string
}

async function buildSupportArchive(): Promise<BuiltArchive> {
  const generatedAt = new Date().toISOString()
  const home = resolve(config.home)
  const logs = await collectLogs(home)
  const system = collectSystem(logs)
  const doctor = await collectDoctor()
  const stateFiles = await collectStateFiles(home)
  const configSnapshot = {
    config: { ...config },
    env: collectEnv(),
  }
  const entries: TarEntry[] = [
    { name: 'README.txt', data: scanText(readmeText(generatedAt)), mode: 0o644 },
    { name: 'system.json', data: scanJson(system), mode: 0o644 },
    { name: 'doctor.json', data: scanJson(doctor), mode: 0o644 },
    { name: 'state-files.json', data: scanJson(stateFiles), mode: 0o644 },
    { name: 'logs.txt', data: scanText(logs.text), mode: 0o600 },
    { name: 'config.json', data: scanJson(configSnapshot), mode: 0o600 },
  ]
  // Defensive second pass: every entry name and payload goes through the scanner again.
  const safeEntries = entries.map((entry) => ({
    name: scanString(entry.name),
    data: Buffer.from(scanString(entry.data.toString('utf8')), 'utf8'),
    mode: entry.mode,
  }))
  const tar = packTar(safeEntries)
  const archive = gzipSync(tar, { level: 9 })
  return { entries: safeEntries.map((entry) => ({ name: entry.name, data: entry.data })), archive, generatedAt }
}

function parseArgs(args: string[]): { out: string | null; yes: boolean; error?: string } {
  let out: string | null = null
  let yes = false
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!
    if (arg === '--yes' || arg === '-y') {
      yes = true
      continue
    }
    if (arg === '--out') {
      const value = args[index + 1]
      if (!value || value.startsWith('--')) return { out: null, yes, error: '--out needs a file path' }
      out = resolve(value)
      index += 1
      continue
    }
    if (arg.startsWith('--out=')) {
      const value = arg.slice('--out='.length)
      if (!value) return { out: null, yes, error: '--out needs a file path' }
      out = resolve(value)
      continue
    }
    return { out: null, yes, error: `Unknown argument "${arg}"` }
  }
  return { out, yes }
}

function writeSummary(entries: Array<{ name: string; data: Buffer }>, archiveBytes: number, out: string | null): void {
  const lines = ['Support archive entries:']
  for (const entry of entries) lines.push(`  ${entry.name}: ${entry.data.length} bytes`)
  lines.push(`Support archive: ${archiveBytes} bytes (tar.gz)`)
  lines.push(out ? `Write to: ${out}` : 'Write to: stdout')
  process.stderr.write(`${lines.join('\n')}\n`)
}

export async function runSupportCommand(args: string[]): Promise<number> {
  const parsed = parseArgs(args)
  if (parsed.error) {
    process.stderr.write(`support: ${parsed.error}\nUsage: npx agent-env-mcp-server support [--out <file>] [--yes]\n`)
    return 1
  }
  try {
    const built = await buildSupportArchive()
    if (!parsed.yes) writeSummary(built.entries, built.archive.length, parsed.out)
    if (parsed.out) {
      await mkdir(dirname(parsed.out), { recursive: true })
      await writeFile(parsed.out, built.archive, { mode: 0o600 })
    } else {
      await new Promise<void>((resolveWrite, rejectWrite) => {
        process.stdout.write(built.archive, (error) => {
          if (error) rejectWrite(error)
          else resolveWrite()
        })
      })
    }
    return 0
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`support failed: ${message}\n`)
    return 1
  }
}
