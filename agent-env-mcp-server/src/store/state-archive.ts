import { createHash, randomBytes } from 'node:crypto'
import { chmod, copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'

import { withLock } from '../lib/lock.js'
import {
  assertKnownSchema,
  documentSchemaVersion,
  migrateAgentHome,
  SchemaTooNewError,
  skillSchemaVersion,
  STORE_SCHEMA_VERSION,
  type StoreMigrationReport,
} from './schema.js'

export const STATE_ARCHIVE_FORMAT = 'agent-env-state'
export const STATE_ARCHIVE_VERSION = 1

export class StateArchiveError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StateArchiveError'
  }
}

export interface StateArchiveFile {
  content: string
  sha256: string
}

export interface StateArchive {
  format: typeof STATE_ARCHIVE_FORMAT
  version: number
  schemaVersion: number
  exportedAt: string
  withSecrets: boolean
  warning?: string
  excluded?: string[]
  checksum: { algorithm: 'sha256'; value: string }
  tokens?: Array<{ id: string; label: string; prefix: string; sha256: string }>
  payload: { files: Record<string, StateArchiveFile> }
}

export interface ExportStateResult {
  ok: true
  command: 'state export'
  file: string
  format: typeof STATE_ARCHIVE_FORMAT
  version: number
  schemaVersion: number
  exportedAt: string
  checksum: string
  files: number
  fileList: string[]
  tokens: Array<{ id: string; label: string; prefix: string; sha256: string }>
  withSecrets: boolean
  excluded: string[]
  warnings: string[]
}

export interface ArchiveSchemaFile {
  file: string
  kind: 'json' | 'skill' | 'text'
  schemaVersion: number | null
  action: 'current' | 'migrate' | 'refuse'
}

export interface VerifyStateResult {
  ok: true
  command: 'state verify'
  file: string
  format: typeof STATE_ARCHIVE_FORMAT
  version: number
  schemaVersion: number
  checksum: string
  files: number
  fileList: string[]
  tokens: Array<{ id: string; label: string; prefix: string; sha256: string }>
  withSecrets: boolean
  schema: {
    supported: number
    highest: number | null
    files: ArchiveSchemaFile[]
    pendingMigrations: string[]
  }
  warnings: string[]
}

export interface ImportStateResult {
  ok: true
  command: 'state import'
  file: string
  home: string
  imported: number
  files: string[]
  backup: string | null
  withSecrets: boolean
  checksum: string
  schemaVersion: number
  migration: { adopted: number; migrated: number; unchanged: number; skipped: number }
}

const SKIP_DIRS = new Set([
  '.git',
  '.locks',
  '.quarantine',
  'node_modules',
  'sandbox',
  'browser',
  'snapshots',
  'artifacts',
  'databases',
  'sources-cache',
  'test-runs',
  'apps',
])

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function toPosix(value: string): string {
  return value.split(sep).join('/')
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`
}

function isSecretFile(name: string): boolean {
  return name === 'secrets.json' || name === 'secrets.json.key' || name.endsWith('.secret-key')
}

function isBackupName(name: string): boolean {
  return name.startsWith('state-backup-')
}

const IMPORT_STAGING_PREFIX = '.import-'

function isImportStaging(name: string): boolean {
  return name.startsWith(IMPORT_STAGING_PREFIX)
}

function isQuarantineCopy(name: string): boolean {
  return name.includes('.corrupt-')
}

function redactRawTokens(text: string): string {
  // A raw token is aenv_ plus a long secret. Short prefixes stay readable.
  return text.replace(/aenv_[A-Za-z0-9_-]{24,}/g, (match) => `sha256:${sha256Hex(match)}`)
}

function sanitizeTokensContent(content: string): {
  content: string
  tokens: Array<{ id: string; label: string; prefix: string; sha256: string }>
} {
  const tokens: Array<{ id: string; label: string; prefix: string; sha256: string }> = []
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    return { content: redactRawTokens(content), tokens }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { content: redactRawTokens(content), tokens }
  }
  const document = parsed as Record<string, unknown>
  if (!Array.isArray(document.tokens)) {
    return { content: redactRawTokens(content), tokens }
  }
  const cleanedTokens = document.tokens.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    const record = { ...(item as Record<string, unknown>) }
    let raw: string | null = null
    for (const key of Object.keys(record)) {
      if (/^(token|rawToken|raw_token|secret|raw|plaintext|value)$/i.test(key)) {
        const value = record[key]
        if (typeof value === 'string' && value.startsWith('aenv_')) raw = value
        delete record[key]
      }
    }
    let tokenHash =
      typeof record.tokenHash === 'string'
        ? record.tokenHash
        : typeof record.hash === 'string'
          ? record.hash
          : ''
    if (!tokenHash && raw) {
      tokenHash = sha256Hex(raw)
      record.tokenHash = tokenHash
      record.hash = tokenHash
    }
    tokens.push({
      id: typeof record.id === 'string' ? record.id : '',
      label: typeof record.label === 'string' ? record.label : '',
      prefix: typeof record.prefix === 'string' ? record.prefix : '',
      sha256: tokenHash,
    })
    return record
  })
  const next = { ...document, tokens: cleanedTokens }
  return {
    content: redactRawTokens(`${JSON.stringify(next, null, 2)}\n`),
    tokens: tokens.sort((a, b) => a.id.localeCompare(b.id)),
  }
}

async function walkFiles(home: string, relativeDir = '', includeSecrets: boolean, excluded: Set<string>): Promise<string[]> {
  const dir = relativeDir ? join(home, relativeDir) : home
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const out: string[] = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = relativeDir ? `${relativeDir}/${entry.name}` : entry.name
    const full = join(home, rel)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || isBackupName(entry.name) || isImportStaging(entry.name)) continue
      out.push(...(await walkFiles(home, rel, includeSecrets, excluded)))
      continue
    }
    if (!entry.isFile()) continue
    if (isQuarantineCopy(entry.name)) continue
    if (excluded.has(resolve(full))) continue
    if (!includeSecrets && isSecretFile(entry.name)) continue
    out.push(toPosix(rel))
  }
  return out
}

async function writePrivate(file: string, content: string, mode = 0o600): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(temp, content, { encoding: 'utf8', mode })
  await rename(temp, file)
  await chmod(file, mode)
}

function parseArchive(raw: string): StateArchive {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new StateArchiveError('State archive is not valid JSON; export it again or restore the original file.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new StateArchiveError('State archive must be a JSON object.')
  }
  const archive = parsed as Partial<StateArchive>
  if (archive.format !== STATE_ARCHIVE_FORMAT) {
    throw new StateArchiveError(`Unknown state archive format "${String(archive.format)}". Expected "${STATE_ARCHIVE_FORMAT}".`)
  }
  const version = archive.version
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new StateArchiveError('State archive has no valid version.')
  }
  if (version > STATE_ARCHIVE_VERSION) {
    throw new StateArchiveError(
      `State archive version ${version} is newer than this release supports (${STATE_ARCHIVE_VERSION}). ` +
        'Upgrade agent-env-mcp-server to a release that reads it, or import an archive from an older release. Nothing was changed.',
    )
  }
  const schemaVersion = archive.schemaVersion
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion) || schemaVersion < 1) {
    throw new StateArchiveError('State archive has no valid schema version.')
  }
  if (schemaVersion > STORE_SCHEMA_VERSION) {
    throw new StateArchiveError(
      `State archive schema ${schemaVersion} is newer than this release supports (${STORE_SCHEMA_VERSION}). ` +
        'Upgrade agent-env-mcp-server to a release that supports it, or restore a backup. Nothing was changed.',
    )
  }
  if (!archive.payload || typeof archive.payload !== 'object' || !archive.payload.files || typeof archive.payload.files !== 'object') {
    throw new StateArchiveError('State archive has no payload.files object.')
  }
  if (
    !archive.checksum ||
    archive.checksum.algorithm !== 'sha256' ||
    typeof archive.checksum.value !== 'string' ||
    !/^[0-9a-f]{64}$/.test(archive.checksum.value)
  ) {
    throw new StateArchiveError('State archive has no valid sha256 checksum.')
  }
  return archive as StateArchive
}

function verifyArchiveIntegrity(archive: StateArchive): void {
  const files = archive.payload.files
  for (const [path, entry] of Object.entries(files)) {
    if (!entry || typeof entry !== 'object' || typeof entry.content !== 'string' || typeof entry.sha256 !== 'string') {
      throw new StateArchiveError(`State archive entry "${path}" is malformed.`)
    }
    if (!path || path.startsWith('/') || path.includes('\\') || path.split('/').includes('..')) {
      throw new StateArchiveError(`State archive entry "${path}" has an unsafe path; nothing was written.`)
    }
    const actual = sha256Hex(entry.content)
    if (actual !== entry.sha256) {
      throw new StateArchiveError(
        `File checksum mismatch for "${path}": archive says ${entry.sha256}, content is ${actual}. The archive is corrupt; nothing was written.`,
      )
    }
  }
  const actual = sha256Hex(canonicalJson(archive.payload))
  if (actual !== archive.checksum.value) {
    throw new StateArchiveError(
      `Checksum mismatch: archive says ${archive.checksum.value}, payload is ${actual}. The archive is corrupt or was changed; nothing was written.`,
    )
  }
}

function checkArchiveSchemaVersions(archive: StateArchive): {
  schema: VerifyStateResult['schema']
  tokens: Array<{ id: string; label: string; prefix: string; sha256: string }>
} {
  const files: ArchiveSchemaFile[] = []
  const pendingMigrations: string[] = []
  const tokens: Array<{ id: string; label: string; prefix: string; sha256: string }> = []
  let highest: number | null = null
  for (const [path, entry] of Object.entries(archive.payload.files).sort(([a], [b]) => a.localeCompare(b))) {
    let kind: ArchiveSchemaFile['kind'] = 'text'
    let version: number | null = null
    if (path.endsWith('.json')) {
      kind = 'json'
      let parsed: unknown
      try {
        parsed = JSON.parse(entry.content)
      } catch {
        throw new StateArchiveError(`State archive file "${path}" is not valid JSON; nothing was written.`)
      }
      try {
        version = documentSchemaVersion(parsed)
        assertKnownSchema(parsed, path)
      } catch (error) {
        throw new StateArchiveError(
          `${error instanceof Error ? error.message : String(error)} Upgrade agent-env-mcp-server or restore an older archive. Nothing was written.`,
        )
      }
      if (path === 'tokens.json') {
        const parsedTokens = (parsed as { tokens?: unknown }).tokens
        if (Array.isArray(parsedTokens)) {
          for (const item of parsedTokens) {
            if (!item || typeof item !== 'object') continue
            const record = item as Record<string, unknown>
            const hash =
              typeof record.tokenHash === 'string'
                ? record.tokenHash
                : typeof record.hash === 'string'
                  ? record.hash
                  : ''
            tokens.push({
              id: typeof record.id === 'string' ? record.id : '',
              label: typeof record.label === 'string' ? record.label : '',
              prefix: typeof record.prefix === 'string' ? record.prefix : '',
              sha256: hash,
            })
          }
        }
      }
    } else if (path.endsWith('/SKILL.md') || path === 'SKILL.md') {
      kind = 'skill'
      version = skillSchemaVersion(entry.content)
      if (version !== null && version > STORE_SCHEMA_VERSION) {
        throw new StateArchiveError(
          `State archive skill "${path}" has schema ${version}, newer than this release supports (${STORE_SCHEMA_VERSION}). ` +
            'Upgrade agent-env-mcp-server or restore an older archive. Nothing was written.',
        )
      }
    }
    if (version !== null) {
      highest = highest === null ? version : Math.max(highest, version)
    }
    const current = version === STORE_SCHEMA_VERSION
    const action: ArchiveSchemaFile['action'] =
      kind === 'text' ? 'current' : version !== null && version > STORE_SCHEMA_VERSION ? 'refuse' : current ? 'current' : 'migrate'
    if (action === 'migrate') pendingMigrations.push(path)
    files.push({ file: path, kind, schemaVersion: version, action })
  }
  tokens.sort((a, b) => a.id.localeCompare(b.id))
  return {
    schema: { supported: STORE_SCHEMA_VERSION, highest, files, pendingMigrations },
    tokens,
  }
}

async function readArchiveFile(file: string): Promise<{ raw: string; archive: StateArchive }> {
  let raw: string
  try {
    raw = await readFile(file, 'utf8')
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : String(error)
    throw new StateArchiveError(`Cannot read state archive "${file}": ${code}.`)
  }
  const archive = parseArchive(raw)
  return { raw, archive }
}

export async function exportState(
  home: string,
  outputFile: string,
  options: { withSecrets?: boolean } = {},
): Promise<ExportStateResult> {
  const target = resolve(home)
  const output = resolve(outputFile)
  const withSecrets = options.withSecrets === true
  const outputInfo = await stat(output).catch(() => null)
  const excludedAbsolute = new Set<string>()
  if (outputInfo) excludedAbsolute.add(output)
  const warnings: string[] = []
  if (withSecrets) {
    warnings.push(
      'WARNING: --with-secrets includes the encrypted secrets store and its key file; keep this archive private.',
    )
  }
  const files = await walkFiles(target, '', withSecrets, excludedAbsolute)
  const payload: { files: Record<string, StateArchiveFile> } = { files: {} }
  const allExcluded: string[] = []
  const tokenMap = new Map<string, { id: string; label: string; prefix: string; sha256: string }>()
  for (const rel of files.sort()) {
    const full = join(target, rel)
    let content: string
    try {
      content = await readFile(full, 'utf8')
    } catch {
      continue
    }
    if (basename(rel) === 'tokens.json') {
      const sanitized = sanitizeTokensContent(content)
      content = sanitized.content
      for (const token of sanitized.tokens) tokenMap.set(`${token.id}:${token.sha256}`, token)
    } else {
      content = redactRawTokens(content)
    }
    payload.files[rel] = { content, sha256: sha256Hex(content) }
  }
  const excludedEntries = (await readdir(target, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isFile() && !withSecrets && isSecretFile(entry.name))
    .map((entry) => entry.name)
    .sort()
  allExcluded.push(...excludedEntries)
  const tokens = [...tokenMap.values()].sort((a, b) => a.id.localeCompare(b.id))
  const checksum = sha256Hex(canonicalJson(payload))
  const archive: StateArchive = {
    format: STATE_ARCHIVE_FORMAT,
    version: STATE_ARCHIVE_VERSION,
    schemaVersion: STORE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    withSecrets,
    ...(withSecrets ? { warning: warnings[0] } : {}),
    ...(allExcluded.length > 0 ? { excluded: allExcluded } : {}),
    checksum: { algorithm: 'sha256', value: checksum },
    ...(tokens.length > 0 ? { tokens } : {}),
    payload,
  }
  const fileList = Object.keys(payload.files).sort()
  await writePrivate(output, `${JSON.stringify(archive, null, 2)}\n`)
  return {
    ok: true,
    command: 'state export',
    file: output,
    format: STATE_ARCHIVE_FORMAT,
    version: STATE_ARCHIVE_VERSION,
    schemaVersion: STORE_SCHEMA_VERSION,
    exportedAt: archive.exportedAt,
    checksum,
    files: fileList.length,
    fileList,
    tokens,
    withSecrets,
    excluded: allExcluded,
    warnings,
  }
}

export async function verifyState(archiveFile: string): Promise<VerifyStateResult> {
  const file = resolve(archiveFile)
  const { archive } = await readArchiveFile(file)
  verifyArchiveIntegrity(archive)
  const { schema, tokens } = checkArchiveSchemaVersions(archive)
  const warnings: string[] = []
  if (archive.withSecrets) {
    warnings.push('This archive was exported with --with-secrets; it contains the encrypted secrets store and its key file.')
  }
  if (schema.pendingMigrations.length > 0) {
    warnings.push(
      `${schema.pendingMigrations.length} file(s) use an older schema and will be migrated at startup or on import.`,
    )
  }
  return {
    ok: true,
    command: 'state verify',
    file,
    format: STATE_ARCHIVE_FORMAT,
    version: archive.version,
    schemaVersion: archive.schemaVersion,
    checksum: archive.checksum.value,
    files: Object.keys(archive.payload.files).length,
    fileList: Object.keys(archive.payload.files).sort(),
    tokens,
    withSecrets: archive.withSecrets,
    schema,
    warnings,
  }
}

async function copyTree(source: string, destination: string, skipNames: Set<string>): Promise<void> {
  await mkdir(destination, { recursive: true, mode: 0o700 })
  const entries = await readdir(source, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (skipNames.has(entry.name) || isBackupName(entry.name) || isQuarantineCopy(entry.name)) continue
    if (entry.name === '.locks' || isImportStaging(entry.name)) continue
    const from = join(source, entry.name)
    const to = join(destination, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) {
      await copyTree(from, to, skipNames)
    } else if (entry.isFile()) {
      await mkdir(dirname(to), { recursive: true })
      await copyFile(from, to)
    }
  }
}

function backupDirName(): string {
  return `state-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`
}

function archiveModeFor(rel: string): number {
  return isSecretFile(basename(rel)) || rel === 'tokens.json' || rel.startsWith('oauth-') ? 0o600 : 0o644
}

function importStagingDir(target: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  return join(target, `${IMPORT_STAGING_PREFIX}${stamp}-${process.pid}-${randomBytes(4).toString('hex')}`)
}

async function stateEntryNames(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  return entries.map((entry) => entry.name).filter((name) => name !== '.locks' && !isImportStaging(name))
}

export async function importState(
  archiveFile: string,
  home: string,
  options: {
    force?: boolean
    backup?: boolean
    exact?: boolean
    /** Test hook: runs after staging and migration, before the home is touched. */
    onBeforeSwap?: () => void | Promise<void>
  } = {},
): Promise<ImportStateResult> {
  const file = resolve(archiveFile)
  const { archive } = await readArchiveFile(file)
  verifyArchiveIntegrity(archive)
  checkArchiveSchemaVersions(archive)
  const target = resolve(home)
  const archivePaths = new Set(Object.keys(archive.payload.files))
  const nonEmptyMessage =
    `Target directory "${target}" is not empty. Pass --force to overwrite it; a backup is written to state-backup-<time>/ first. Nothing was changed.`
  if ((await stateEntryNames(target)).length > 0 && options.force !== true) {
    throw new StateArchiveError(nonEmptyMessage)
  }

  let backupPath: string | null = null
  let written: string[] = []
  let report: StoreMigrationReport | null = null

  const runImport = async (): Promise<void> => {
    const currentEntries = await stateEntryNames(target)
    const nonEmpty = currentEntries.length > 0
    if (nonEmpty && options.force !== true) throw new StateArchiveError(nonEmptyMessage)

    // 1. Write every archive file into a hidden staging directory inside the
    // home (same filesystem) and run migration on the copy. A failure here
    // leaves every existing file in the home untouched.
    const staging = importStagingDir(target)
    await mkdir(staging, { recursive: true, mode: 0o700 })
    try {
      for (const rel of [...archivePaths].sort()) {
        const entry = archive.payload.files[rel]
        if (!entry) continue
        await writePrivate(join(staging, rel), entry.content, archiveModeFor(rel))
      }
      if (options.exact === true) {
        // Exact restore is for rollback: bytes on disk must match the archive, so
        // no migration pass rewrites a file after it is written.
        report = { home: target, dryRun: false, schemaVersion: STORE_SCHEMA_VERSION, entries: [], migrated: 0, adopted: 0, unchanged: 0, skipped: 0, refused: 0 }
      } else {
        try {
          const stagedReport = await migrateAgentHome(staging)
          report = { ...stagedReport, home: target }
        } catch (error) {
          if (error instanceof SchemaTooNewError) throw new StateArchiveError(error.message)
          throw error
        }
      }
      await options.onBeforeSwap?.()

      // 2. Backup the existing home before any file in it changes.
      if (nonEmpty && options.backup !== false) {
        let name = backupDirName()
        let suffix = 1
        const existingNames = await readdir(target).catch(() => [] as string[])
        while (existingNames.some((entry) => entry === name)) {
          name = `${backupDirName()}-${suffix++}`
        }
        backupPath = join(target, name)
        const skip = new Set<string>()
        const archiveInsideHome = resolve(file).startsWith(`${target}${sep}`) ? basename(file) : null
        if (archiveInsideHome) skip.add(archiveInsideHome)
        await copyTree(target, backupPath, skip)
      }

      // 3. Swap: remove state files that the archive does not contain (secrets
      // stay when the archive has none, quarantine copies stay always), then
      // move each staged file into place with an atomic rename.
      const existingState = await walkFiles(target, '', true, new Set([file]))
      for (const rel of existingState) {
        if (archivePaths.has(rel)) continue
        if (!archive.withSecrets && isSecretFile(basename(rel))) continue
        await rm(join(target, rel), { force: true })
      }
      const stagedFiles = await walkFiles(staging, '', true, new Set())
      const moved: string[] = []
      try {
        for (const rel of stagedFiles) {
          await mkdir(dirname(join(target, rel)), { recursive: true })
          await rename(join(staging, rel), join(target, rel))
          moved.push(rel)
        }
      } catch (error) {
        // Roll back what moved so far, then restore the backup if one exists.
        for (const rel of moved) await rm(join(target, rel), { force: true }).catch(() => {})
        if (backupPath) {
          const backup = backupPath
          for (const rel of archivePaths) await rm(join(target, rel), { force: true }).catch(() => {})
          await copyTree(backup, target, new Set(['.locks']))
        }
        throw error
      }
      written = [...archivePaths].sort()
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => {})
    }
  }

  // The state lock covers read-check-swap, so another process cannot write a
  // store while the home is being replaced. staging, backup and swap all live
  // under it.
  await withLock(join(target, '.locks'), 'state', runImport)
  const finalReport = report as StoreMigrationReport | null
  if (!finalReport) throw new StateArchiveError('State import finished without a migration report; nothing was reported as imported.')

  return {
    ok: true,
    command: 'state import',
    file,
    home: target,
    imported: written.length,
    files: written,
    backup: backupPath,
    withSecrets: archive.withSecrets,
    checksum: archive.checksum.value,
    schemaVersion: STORE_SCHEMA_VERSION,
    migration: {
      adopted: finalReport.adopted,
      migrated: finalReport.migrated,
      unchanged: finalReport.unchanged,
      skipped: finalReport.skipped,
    },
  }
}

function usage(): string {
  return 'Usage: agent-env-mcp-server state export <file> [--with-secrets] | state import <file> [--force] | state verify <file>'
}

export async function runStateCommand(args: string[], home: string): Promise<number> {
  const command = args[0]?.trim().toLowerCase() ?? ''
  const rest = args.slice(1)
  const fileArg = rest.find((arg) => !arg.startsWith('--'))
  const flags = new Set(rest.filter((arg) => arg.startsWith('--')).map((arg) => arg.toLowerCase()))
  const print = (value: unknown): void => {
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
  }
  if (!['export', 'import', 'verify'].includes(command) || !fileArg) {
    print({ ok: false, command: command || 'state', error: usage() })
    process.stderr.write(`${usage()}\n`)
    return 1
  }
  try {
    if (command === 'export') {
      const result = await exportState(home, fileArg, { withSecrets: flags.has('--with-secrets') })
      for (const warning of result.warnings) process.stderr.write(`${warning}\n`)
      print(result)
      return 0
    }
    if (command === 'verify') {
      const result = await verifyState(fileArg)
      print(result)
      return 0
    }
    const result = await importState(fileArg, home, { force: flags.has('--force') })
    print(result)
    return 0
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    print({ ok: false, command: `state ${command}`, file: resolve(fileArg), error: message })
    process.stderr.write(`${message}\n`)
    return 1
  }
}
