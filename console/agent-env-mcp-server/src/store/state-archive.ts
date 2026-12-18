import { createHash, randomBytes } from 'node:crypto'
import { chmod, copyFile, mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'

import { byteLimitFromEnv, FileTooLargeError, hashFileStream, readTextFileCapped } from '../lib/bounded-read.js'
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
export const BACKUP_MANIFEST_FILE = 'backup-manifest.json'
export const BACKUP_MANIFEST_FORMAT = 'agent-env-state-backup'
export const BACKUP_MANIFEST_VERSION = 1

/** R195: read/import limits. They are checked before any file is loaded. */
export const STATE_ARCHIVE_MAX_BYTES_DEFAULT = 512 * 1024 * 1024
export const STATE_EXPORT_FILE_MAX_BYTES_DEFAULT = 64 * 1024 * 1024
export const BACKUP_SCHEMA_MAX_BYTES_DEFAULT = 16 * 1024 * 1024

export function stateArchiveMaxBytes(): number {
  return byteLimitFromEnv('AGENT_ENV_STATE_ARCHIVE_MAX_BYTES', STATE_ARCHIVE_MAX_BYTES_DEFAULT)
}

export function stateExportFileMaxBytes(): number {
  return byteLimitFromEnv('AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES', STATE_EXPORT_FILE_MAX_BYTES_DEFAULT)
}
export const DEFAULT_BACKUP_RETENTION = 5

export interface BackupManifestEntry {
  path: string
  size: number
  sha256: string
  schemaVersion: number | null
}

export interface BackupManifest {
  format: typeof BACKUP_MANIFEST_FORMAT
  version: number
  createdAt: string
  source: 'state import' | 'state restore'
  files: BackupManifestEntry[]
  excludedDirs: string[]
  checksum: { algorithm: 'sha256'; value: string }
}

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
  excludedDirs?: string[]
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
  excludedDirs: string[]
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
  excludedDirs: string[]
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
  excludedDirs: string[]
  schemaVersion: number
  prunedBackups: string[]
  migration: { adopted: number; migrated: number; unchanged: number; skipped: number }
}

export interface RestoreStateResult {
  ok: true
  command: 'state restore'
  source: string
  sourceKind: 'archive' | 'backup'
  home: string
  dryRun: boolean
  restored: number
  files: string[]
  removed: string[]
  backup: string | null
  withSecrets: boolean
  checksum: string | null
  excludedDirs: string[]
  schemaVersion: number
  warnings: string[]
  prunedBackups: string[]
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

/**
 * Directories that `state export` (and an import/restore swap) never writes
 * into the archive: copies, caches, binaries and transient build/output trees.
 * `events/` is state and is not in this list. Kept in sync with `SKIP_DIRS`
 * and the dynamic `state-backup-*` / `.import-*` directories that walking skips.
 */
export const EXPORT_EXCLUDED_DIRS: string[] = [...new Set([...SKIP_DIRS, 'state-backup-*', '.import-*'])].sort()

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

/** R183 L4: top-level subscription fields that can hold a webhook signing secret. */
function isWebhookSecretField(key: string): boolean {
  return /secret|digest|password|passwd|token|api[_-]?key|private[_-]?key|^key$/i.test(key)
}

/**
 * R183 L4: `events/webhooks.json` carries `secretDigest`, the raw hex HMAC key
 * that signs webhook deliveries. Without `--with-secrets` the archive keeps the
 * subscription settings (id, ownerId, name, url, arguments, cursor, dates) but
 * removes every secret field, so the digest never leaves the home.
 */
function sanitizeWebhooksContent(content: string): { content: string; removed: number } {
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    let removed = 0
    const cleaned = content.replace(/"((?:[^"\\]|\\.)*)"(\s*:\s*)"((?:[^"\\]|\\.)*)"/g, (match, key: string, separator: string) => {
      if (!isWebhookSecretField(key)) return match
      removed += 1
      return `"${key}"${separator}""`
    })
    return { content: cleaned, removed }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { content, removed: 0 }
  const document = parsed as Record<string, unknown>
  if (!Array.isArray(document.subscriptions)) return { content, removed: 0 }
  let removed = 0
  const subscriptions = document.subscriptions.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    const record = { ...(item as Record<string, unknown>) }
    for (const key of Object.keys(record)) {
      if (isWebhookSecretField(key)) {
        delete record[key]
        removed += 1
      }
    }
    return record
  })
  if (removed === 0) return { content, removed: 0 }
  return { content: `${JSON.stringify({ ...document, subscriptions }, null, 2)}\n`, removed }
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
    if (excluded.has(resolve(full))) continue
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
  const limit = stateArchiveMaxBytes()
  let raw: string | null
  try {
    const info = await stat(file)
    if (info.isDirectory()) {
      throw Object.assign(new Error('EISDIR'), { code: 'EISDIR' })
    }
    if (info.size > limit) {
      throw new StateArchiveError(
        `State archive "${file}" is too large to read (${info.size} bytes > limit ${limit} bytes). Nothing was read. ` +
          'Increase AGENT_ENV_STATE_ARCHIVE_MAX_BYTES or export a smaller state archive.',
      )
    }
    raw = await readTextFileCapped(file, limit, 'AGENT_ENV_STATE_ARCHIVE_MAX_BYTES')
    if (raw === null) {
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    }
  } catch (error) {
    if (error instanceof StateArchiveError) throw error
    if (error instanceof FileTooLargeError) {
      throw new StateArchiveError(
        `State archive "${file}" is too large to read (${error.size} bytes > limit ${error.maxBytes} bytes). Nothing was read. ` +
          'Increase AGENT_ENV_STATE_ARCHIVE_MAX_BYTES or export a smaller state archive.',
      )
    }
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
  let redactedWebhookSecrets = 0
  const fileLimit = stateExportFileMaxBytes()
  const totalLimit = stateArchiveMaxBytes()
  let totalBytes = 0
  for (const rel of files.sort()) {
    const full = join(target, rel)
    let content: string
    try {
      const raw = await readTextFileCapped(full, fileLimit, 'AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES')
      if (raw === null) continue
      content = raw
    } catch (error) {
      if (error instanceof FileTooLargeError) {
        throw new StateArchiveError(
          `File "${rel}" is too large to export (${error.size} bytes > limit ${error.maxBytes} bytes). Nothing was written. ` +
            'Increase AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES or remove or shrink the file.',
        )
      }
      continue
    }
    if (basename(rel) === 'tokens.json') {
      const sanitized = sanitizeTokensContent(content)
      content = sanitized.content
      for (const token of sanitized.tokens) tokenMap.set(`${token.id}:${token.sha256}`, token)
    } else if (!withSecrets && rel === 'events/webhooks.json') {
      const sanitized = sanitizeWebhooksContent(content)
      content = redactRawTokens(sanitized.content)
      redactedWebhookSecrets += sanitized.removed
    } else {
      content = redactRawTokens(content)
    }
    payload.files[rel] = { content, sha256: sha256Hex(content) }
    totalBytes += Buffer.byteLength(content, 'utf8')
    if (totalBytes > totalLimit) {
      throw new StateArchiveError(
        `State export is too large (${totalBytes} bytes > limit ${totalLimit} bytes). Nothing was written. ` +
          'Increase AGENT_ENV_STATE_ARCHIVE_MAX_BYTES or export a smaller state.',
      )
    }
  }
  if (redactedWebhookSecrets > 0) {
    warnings.push(
      `events/webhooks.json: removed ${redactedWebhookSecrets} secret field(s) from the archive; subscriptions keep their settings but have no signing secret until you create a new one with events/subscribe.`,
    )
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
    excludedDirs: [...EXPORT_EXCLUDED_DIRS],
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
    excludedDirs: [...EXPORT_EXCLUDED_DIRS],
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
    excludedDirs: archive.excludedDirs ? [...archive.excludedDirs] : [...EXPORT_EXCLUDED_DIRS],
    schema,
    warnings,
  }
}

async function copyTree(source: string, destination: string, skipNames: Set<string>): Promise<void> {
  await mkdir(destination, { recursive: true, mode: 0o700 })
  const entries = await readdir(source, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (skipNames.has(entry.name) || isBackupName(entry.name) || isQuarantineCopy(entry.name)) continue
    if (entry.name === '.locks' || isImportStaging(entry.name) || entry.name === BACKUP_MANIFEST_FILE) continue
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

function isTempBackupName(name: string): boolean {
  return isBackupName(name) && name.includes('.tmp-')
}

function schemaVersionForBackupContent(rel: string, bytes: Buffer): number | null {
  const content = bytes.toString('utf8')
  try {
    if (rel.endsWith('.json')) {
      return documentSchemaVersion(JSON.parse(content))
    }
    if (rel.endsWith('/SKILL.md') || rel === 'SKILL.md') {
      return skillSchemaVersion(content)
    }
    if (rel.endsWith('.jsonl')) {
      let highest: number | null = null
      for (const line of content.split('\n')) {
        if (!line.trim()) continue
        let record: unknown
        try {
          record = JSON.parse(line)
        } catch {
          continue
        }
        const version = documentSchemaVersion(record)
        if (version === null) continue
        highest = highest === null ? version : Math.max(highest, version)
      }
      return highest
    }
  } catch {
    return null
  }
  return null
}

async function collectBackupFiles(root: string, relativeDir = ''): Promise<string[]> {
  const dir = relativeDir ? join(root, relativeDir) : root
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const out: string[] = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isSymbolicLink()) continue
    const rel = relativeDir ? `${relativeDir}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      out.push(...(await collectBackupFiles(root, rel)))
    } else if (entry.isFile()) {
      if (rel === BACKUP_MANIFEST_FILE) continue
      out.push(toPosix(rel))
    }
  }
  return out
}

function backupManifestChecksum(manifest: Omit<BackupManifest, 'checksum'>): string {
  return sha256Hex(
    canonicalJson({
      format: manifest.format,
      version: manifest.version,
      createdAt: manifest.createdAt,
      source: manifest.source,
      files: manifest.files,
      excludedDirs: manifest.excludedDirs,
    }),
  )
}

async function backupSchemaVersionForFile(full: string, rel: string): Promise<number | null> {
  if (!(rel.endsWith('.json') || rel.endsWith('.jsonl') || rel.endsWith('/SKILL.md') || rel === 'SKILL.md')) {
    return null
  }
  try {
    const maxBytes = byteLimitFromEnv('AGENT_ENV_BACKUP_SCHEMA_MAX_BYTES', BACKUP_SCHEMA_MAX_BYTES_DEFAULT)
    const raw = await readTextFileCapped(full, maxBytes, 'AGENT_ENV_BACKUP_SCHEMA_MAX_BYTES')
    return raw === null ? null : schemaVersionForBackupContent(rel, Buffer.from(raw, 'utf8'))
  } catch {
    // A file over the schema-read limit still gets a streaming checksum;
    // its schemaVersion is null (never guessed from a partial read).
    return null
  }
}

async function buildBackupManifest(dir: string, source: BackupManifest['source']): Promise<BackupManifest> {
  const rels = (await collectBackupFiles(dir)).sort()
  const files: BackupManifestEntry[] = []
  for (const rel of rels) {
    const full = join(dir, rel)
    const hashed = await hashFileStream(full)
    files.push({
      path: rel,
      size: hashed.size,
      sha256: hashed.sha256,
      schemaVersion: await backupSchemaVersionForFile(full, rel),
    })
  }
  const base: Omit<BackupManifest, 'checksum'> = {
    format: BACKUP_MANIFEST_FORMAT,
    version: BACKUP_MANIFEST_VERSION,
    createdAt: new Date().toISOString(),
    source,
    files,
    excludedDirs: [...EXPORT_EXCLUDED_DIRS],
  }
  return { ...base, checksum: { algorithm: 'sha256', value: backupManifestChecksum(base) } }
}

function parseBackupManifest(raw: string): BackupManifest {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" is not valid JSON; nothing was restored.`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" is malformed; nothing was restored.`)
  }
  const manifest = parsed as Partial<BackupManifest>
  if (manifest.format !== BACKUP_MANIFEST_FORMAT || manifest.version !== BACKUP_MANIFEST_VERSION) {
    throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" has an unknown format or version; nothing was restored.`)
  }
  if (typeof manifest.createdAt !== 'string' || (manifest.source !== 'state import' && manifest.source !== 'state restore')) {
    throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" is missing createdAt or source; nothing was restored.`)
  }
  if (!Array.isArray(manifest.excludedDirs) || !manifest.excludedDirs.every((item) => typeof item === 'string')) {
    throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" has malformed excludedDirs; nothing was restored.`)
  }
  if (
    !manifest.checksum ||
    manifest.checksum.algorithm !== 'sha256' ||
    typeof manifest.checksum.value !== 'string' ||
    !/^[0-9a-f]{64}$/.test(manifest.checksum.value)
  ) {
    throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" has no valid sha256 checksum; nothing was restored.`)
  }
  if (!Array.isArray(manifest.files)) {
    throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" has no files list; nothing was restored.`)
  }
  const seen = new Set<string>()
  const files: BackupManifestEntry[] = []
  for (const item of manifest.files) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" has a malformed file entry; nothing was restored.`)
    }
    const entry = item as Partial<BackupManifestEntry>
    if (typeof entry.path !== 'string' || !entry.path || entry.path.startsWith('/') || entry.path.includes('\\') || entry.path.split('/').includes('..')) {
      throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" has an unsafe file path; nothing was restored.`)
    }
    if (entry.path === BACKUP_MANIFEST_FILE || seen.has(entry.path)) {
      throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" lists "${entry.path}" twice or lists itself; nothing was restored.`)
    }
    if (typeof entry.size !== 'number' || !Number.isInteger(entry.size) || entry.size < 0) {
      throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" has a bad size for "${entry.path}"; nothing was restored.`)
    }
    if (typeof entry.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(entry.sha256)) {
      throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" has a bad sha256 for "${entry.path}"; nothing was restored.`)
    }
    if (entry.schemaVersion !== null && (typeof entry.schemaVersion !== 'number' || !Number.isInteger(entry.schemaVersion) || entry.schemaVersion < 0)) {
      throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" has a bad schemaVersion for "${entry.path}"; nothing was restored.`)
    }
    seen.add(entry.path)
    files.push({
      path: entry.path,
      size: entry.size,
      sha256: entry.sha256,
      schemaVersion: entry.schemaVersion as number | null,
    })
  }
  if (files.length === 0) {
    throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" lists no files; nothing was restored.`)
  }
  const normalized: BackupManifest = {
    format: BACKUP_MANIFEST_FORMAT,
    version: BACKUP_MANIFEST_VERSION,
    createdAt: manifest.createdAt,
    source: manifest.source,
    files,
    excludedDirs: [...manifest.excludedDirs],
    checksum: { algorithm: 'sha256', value: manifest.checksum.value },
  }
  const actual = backupManifestChecksum(normalized)
  if (actual !== normalized.checksum.value) {
    throw new StateArchiveError(
      `Backup manifest checksum mismatch: manifest says ${normalized.checksum.value}, content is ${actual}. Nothing was restored.`,
    )
  }
  return normalized
}

async function verifyBackupAgainstManifest(
  dir: string,
  manifest: BackupManifest,
  sourceDir?: string,
): Promise<void> {
  const actualRels = (await collectBackupFiles(dir)).sort()
  const manifestRels = manifest.files.map((entry) => entry.path).sort()
  if (actualRels.length !== manifestRels.length || actualRels.some((rel, index) => rel !== manifestRels[index])) {
    const missing = manifestRels.find((rel) => !actualRels.includes(rel))
    const extra = actualRels.find((rel) => !manifestRels.includes(rel))
    if (missing) {
      throw new StateArchiveError(`Backup manifest lists "${missing}" but the file is missing; nothing was restored.`)
    }
    if (extra) {
      throw new StateArchiveError(`Backup directory contains "${extra}" which is not listed in ${BACKUP_MANIFEST_FILE}; nothing was restored.`)
    }
    throw new StateArchiveError('Backup files do not match the backup manifest; nothing was restored.')
  }
  for (const entry of manifest.files) {
    const full = join(dir, entry.path)
    const hashed = await hashFileStream(full).catch(() => null)
    if (!hashed) {
      throw new StateArchiveError(`Backup manifest lists "${entry.path}" but the file is missing; nothing was restored.`)
    }
    if (hashed.size !== entry.size || hashed.sha256 !== entry.sha256) {
      throw new StateArchiveError(
        `Backup manifest checksum mismatch for "${entry.path}": manifest says ${entry.sha256} (${entry.size} bytes), file is ${hashed.sha256} (${hashed.size} bytes). The backup is corrupt; nothing was restored.`,
      )
    }
    const schemaVersion = await backupSchemaVersionForFile(full, entry.path)
    if (schemaVersion !== entry.schemaVersion) {
      throw new StateArchiveError(
        `Backup manifest schema version mismatch for "${entry.path}": manifest says ${String(entry.schemaVersion)}, file is ${String(schemaVersion)}. Nothing was restored.`,
      )
    }
    if (sourceDir) {
      const sourceHashed = await hashFileStream(join(sourceDir, entry.path)).catch(() => null)
      if (!sourceHashed || sourceHashed.size !== entry.size || sourceHashed.sha256 !== entry.sha256) {
        throw new StateArchiveError(`Backup verification failed for "${entry.path}": the copied file does not match the source; no backup was kept.`)
      }
    }
  }
}

async function loadBackupManifest(dir: string): Promise<BackupManifest | null> {
  const manifestPath = join(dir, BACKUP_MANIFEST_FILE)
  const info = await stat(manifestPath).catch(() => null)
  if (!info) return null
  if (!info.isFile()) {
    throw new StateArchiveError(`Backup manifest "${BACKUP_MANIFEST_FILE}" is not a file; nothing was restored.`)
  }
  let raw: string | null
  try {
    raw = await readTextFileCapped(manifestPath, stateExportFileMaxBytes(), 'AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES')
    if (raw === null) {
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    }
  } catch (error) {
    if (error instanceof FileTooLargeError) {
      throw new StateArchiveError(
        `Backup manifest "${BACKUP_MANIFEST_FILE}" is too large to read (${error.size} bytes > limit ${error.maxBytes} bytes). Nothing was restored.`,
      )
    }
    const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : String(error)
    throw new StateArchiveError(`Cannot read backup manifest "${manifestPath}": ${code}. Nothing was restored.`)
  }
  return parseBackupManifest(raw)
}

async function createBackup(
  target: string,
  skipNames: Set<string>,
  source: BackupManifest['source'],
  onCopied?: (tempPath: string) => void | Promise<void>,
): Promise<string> {
  let name = backupDirName()
  let suffix = 1
  const existingNames = await readdir(target).catch(() => [] as string[])
  while (existingNames.some((entry) => entry === name)) {
    name = `${backupDirName()}-${suffix++}`
  }
  const tempPath = join(target, `${name}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`)
  try {
    await copyTree(target, tempPath, new Set([...skipNames, BACKUP_MANIFEST_FILE]))
    await onCopied?.(tempPath)
    const manifest = await buildBackupManifest(tempPath, source)
    await verifyBackupAgainstManifest(tempPath, manifest)
    await verifyBackupAgainstManifest(tempPath, manifest, target)
    await writePrivate(join(tempPath, BACKUP_MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`, 0o600)
    const finalPath = join(target, name)
    await rename(tempPath, finalPath)
    return finalPath
  } catch (error) {
    await rm(tempPath, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

function normalizeKeepBackups(value: number | undefined): number {
  if (value === undefined) return DEFAULT_BACKUP_RETENTION
  if (!Number.isInteger(value) || value < 1) {
    throw new StateArchiveError('--keep-backups must be a positive integer. Nothing was changed.')
  }
  return value
}

/** Removes older `state-backup-*` folders after a successful import/restore. */
async function pruneOldBackups(target: string, keep: number, protectedPaths: string[]): Promise<string[]> {
  const entries = await readdir(target, { withFileTypes: true }).catch(() => [])
  const names = entries
    .filter((entry) => entry.isDirectory() && isBackupName(entry.name) && !isTempBackupName(entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse()
  const protectedResolved = protectedPaths.map((item) => resolve(item))
  const removed: string[] = []
  for (const name of names.slice(keep)) {
    const full = join(target, name)
    const resolved = resolve(full)
    if (protectedResolved.some((item) => item === resolved || item.startsWith(`${resolved}${sep}`))) continue
    await rm(full, { recursive: true, force: true }).catch(() => {})
    removed.push(full)
  }
  return removed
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

interface ApplyStateFilesInput {
  target: string
  files: Record<string, { content: string; mode: number }>
  withSecrets: boolean
  exact: boolean
  backup: boolean
  source: BackupManifest['source']
  /** Names never copied into the backup (the source archive or backup folder). */
  skipBackupNames: Set<string>
  /** Absolute paths never rewritten or removed by the swap (the source file). */
  skipSwapPaths: Set<string>
  onBeforeSwap?: () => void | Promise<void>
  /** Test hook: runs after copying into the backup temp dir, before manifest verification. */
  onBackupCopied?: (tempPath: string) => void | Promise<void>
}

interface ApplyStateFilesResult {
  written: string[]
  removed: string[]
  backupPath: string | null
  report: StoreMigrationReport
}

/**
 * Replaces the state files in the home with the given set, while the caller
 * holds the `state` lock. Staging, migration and backup happen before the home
 * changes; files move in with atomic renames; a failed rename rolls back.
 * `.locks`, `state-backup-*`, `.import-*`, `.quarantine/` and `*.corrupt-*`
 * copies are never removed or replaced here (R155 quarantine stays in place).
 */
async function applyStateFilesLocked(input: ApplyStateFilesInput): Promise<ApplyStateFilesResult> {
  const { target } = input
  const filePaths = new Set(Object.keys(input.files))
  const nonEmpty = (await stateEntryNames(target)).length > 0
  const staging = importStagingDir(target)
  await mkdir(staging, { recursive: true, mode: 0o700 })
  let backupPath: string | null = null
  let removed: string[] = []
  try {
    // 1. Write every source file into a hidden staging directory inside the
    // home (same filesystem) and run migration on the copy. A failure here
    // leaves every existing file in the home untouched.
    for (const rel of [...filePaths].sort()) {
      const entry = input.files[rel]
      if (!entry) continue
      await writePrivate(join(staging, rel), entry.content, entry.mode)
    }
    let report: StoreMigrationReport
    if (input.exact) {
      // Exact restore is for rollback: bytes on disk must match the source, so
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
    await input.onBeforeSwap?.()

    // 2. Backup the existing home before any file in it changes. The backup is
    // written to state-backup-<time>.tmp-*, verified against the manifest, and
    // only then renamed to state-backup-<time>/; a failure removes the temp dir.
    if (nonEmpty && input.backup) {
      backupPath = await createBackup(target, input.skipBackupNames, input.source, input.onBackupCopied)
    }

    // 3. Swap: remove state files that the source does not contain (secrets
    // stay when the source has none, quarantine copies stay always), then move
    // each staged file into place with an atomic rename.
    const existingState = await walkFiles(target, '', true, input.skipSwapPaths)
    for (const rel of existingState) {
      if (filePaths.has(rel)) continue
      if (!input.withSecrets && isSecretFile(basename(rel))) continue
      await rm(join(target, rel), { force: true })
      removed.push(rel)
    }
    removed.sort()
    const stagedFiles = await walkFiles(staging, '', true, new Set())
    const moved: string[] = []
    const swapped: string[] = []
    try {
      for (const rel of stagedFiles) {
        await mkdir(dirname(join(target, rel)), { recursive: true })
        await rename(join(staging, rel), join(target, rel))
        moved.push(rel)
        swapped.push(rel)
      }
    } catch (error) {
      // Roll back what moved so far, then restore the backup if one exists.
      for (const rel of moved) await rm(join(target, rel), { force: true }).catch(() => {})
      if (backupPath) {
        const backup = backupPath
        for (const rel of swapped) await rm(join(target, rel), { force: true }).catch(() => {})
        await copyTree(backup, target, new Set(['.locks']))
      }
      throw error
    }
    return { written: [...filePaths].sort(), removed, backupPath, report }
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {})
  }
}

export async function importState(
  archiveFile: string,
  home: string,
  options: {
    force?: boolean
    backup?: boolean
    exact?: boolean
    keepBackups?: number
    /** Test hook: runs after staging and migration, before the home is touched. */
    onBeforeSwap?: () => void | Promise<void>
    /** Test hook: runs after copying into the backup temp dir, before manifest verification. */
    onBackupCopied?: (tempPath: string) => void | Promise<void>
  } = {},
): Promise<ImportStateResult> {
  const keepBackups = normalizeKeepBackups(options.keepBackups)
  const file = resolve(archiveFile)
  const { archive } = await readArchiveFile(file)
  verifyArchiveIntegrity(archive)
  checkArchiveSchemaVersions(archive)
  const target = resolve(home)
  const nonEmptyMessage =
    `Target directory "${target}" is not empty. Pass --force to overwrite it; a backup is written to state-backup-<time>/ first. Nothing was changed.`
  if ((await stateEntryNames(target)).length > 0 && options.force !== true) {
    throw new StateArchiveError(nonEmptyMessage)
  }

  let applied: ApplyStateFilesResult | null = null
  let prunedBackups: string[] = []
  const runImport = async (): Promise<void> => {
    if ((await stateEntryNames(target)).length > 0 && options.force !== true) throw new StateArchiveError(nonEmptyMessage)
    const files: Record<string, { content: string; mode: number }> = {}
    for (const [rel, entry] of Object.entries(archive.payload.files)) {
      files[rel] = { content: entry.content, mode: archiveModeFor(rel) }
    }
    const skipBackupNames = new Set<string>()
    const archiveInsideHome = file.startsWith(`${target}${sep}`) ? basename(file) : null
    if (archiveInsideHome) skipBackupNames.add(archiveInsideHome)
    applied = await applyStateFilesLocked({
      target,
      files,
      withSecrets: archive.withSecrets,
      exact: options.exact === true,
      backup: options.backup !== false,
      source: 'state import',
      skipBackupNames,
      skipSwapPaths: new Set([file]),
      onBeforeSwap: options.onBeforeSwap,
      onBackupCopied: options.onBackupCopied,
    })
    prunedBackups = await pruneOldBackups(target, keepBackups, [file, ...(applied.backupPath ? [applied.backupPath] : [])])
  }

  // The state lock covers read-check-swap, so another process cannot write a
  // store while the home is being replaced. staging, backup and swap all live
  // under it.
  await withLock(join(target, '.locks'), 'state', runImport)
  const finalApplied = applied as ApplyStateFilesResult | null
  if (!finalApplied) throw new StateArchiveError('State import finished without a migration report; nothing was reported as imported.')

  return {
    ok: true,
    command: 'state import',
    file,
    home: target,
    imported: finalApplied.written.length,
    files: finalApplied.written,
    backup: finalApplied.backupPath,
    withSecrets: archive.withSecrets,
    checksum: archive.checksum.value,
    excludedDirs: archive.excludedDirs ? [...archive.excludedDirs] : [...EXPORT_EXCLUDED_DIRS],
    schemaVersion: STORE_SCHEMA_VERSION,
    prunedBackups,
    migration: {
      adopted: finalApplied.report.adopted,
      migrated: finalApplied.report.migrated,
      unchanged: finalApplied.report.unchanged,
      skipped: finalApplied.report.skipped,
    },
  }
}

interface RestoreSource {
  abs: string
  kind: 'archive' | 'backup'
  files: Record<string, { content: string; mode: number }>
  withSecrets: boolean
  checksum: string | null
  excludedDirs: string[]
  warnings: string[]
}

function validateRestoreFiles(files: Record<string, { content: string }>): void {
  for (const rel of Object.keys(files).sort()) {
    const content = files[rel]?.content ?? ''
    if (rel.endsWith('.json')) {
      let parsed: unknown
      try {
        parsed = JSON.parse(content)
      } catch {
        throw new StateArchiveError(`Restore source file "${rel}" is not valid JSON; nothing was changed.`)
      }
      try {
        assertKnownSchema(parsed, rel)
      } catch (error) {
        throw new StateArchiveError(`${error instanceof Error ? error.message : String(error)} Nothing was changed.`)
      }
    } else if (rel.endsWith('/SKILL.md') || rel === 'SKILL.md') {
      const version = skillSchemaVersion(content)
      if (version !== null && version > STORE_SCHEMA_VERSION) {
        throw new StateArchiveError(
          `Restore source skill "${rel}" has schema ${version}, newer than this release supports (${STORE_SCHEMA_VERSION}). ` +
            'Upgrade agent-env-mcp-server or restore an older backup. Nothing was changed.',
        )
      }
    } else if (rel.endsWith('.jsonl')) {
      let highest = 0
      for (const line of content.split('\n')) {
        if (!line.trim()) continue
        let record: unknown
        try {
          record = JSON.parse(line)
        } catch {
          continue
        }
        if (!record || typeof record !== 'object' || Array.isArray(record)) continue
        const version = documentSchemaVersion(record)
        if (version !== null) highest = Math.max(highest, version)
      }
      if (highest > STORE_SCHEMA_VERSION) {
        throw new StateArchiveError(
          `Restore source file "${rel}" has a record with schema ${highest}, newer than this release supports (${STORE_SCHEMA_VERSION}). ` +
            'Upgrade agent-env-mcp-server or restore an older backup. Nothing was changed.',
        )
      }
    }
  }
}

async function archiveRestoreSource(abs: string, kind: 'archive' | 'backup'): Promise<RestoreSource> {
  const { archive } = await readArchiveFile(abs)
  verifyArchiveIntegrity(archive)
  checkArchiveSchemaVersions(archive)
  const files: Record<string, { content: string; mode: number }> = {}
  for (const [rel, entry] of Object.entries(archive.payload.files)) {
    files[rel] = { content: entry.content, mode: archiveModeFor(rel) }
  }
  return {
    abs,
    kind,
    files,
    withSecrets: archive.withSecrets,
    checksum: archive.checksum.value,
    excludedDirs: archive.excludedDirs ? [...archive.excludedDirs] : [...EXPORT_EXCLUDED_DIRS],
    warnings: [],
  }
}

async function loadRestoreSource(sourcePath: string): Promise<RestoreSource> {
  const abs = resolve(sourcePath)
  const info = await stat(abs).catch(() => null)
  if (!info) {
    throw new StateArchiveError(
      `Restore source "${abs}" does not exist. Pass an archive file or a state-backup-<time>/ directory. Nothing was changed.`,
    )
  }
  if (info.isFile()) return archiveRestoreSource(abs, 'archive')
  if (!info.isDirectory()) {
    throw new StateArchiveError(`Restore source "${abs}" is neither an archive file nor a backup directory. Nothing was changed.`)
  }
  // A backup from `upgrade` holds a checksummed archive as state.json; prefer
  // it over the raw files in the same folder.
  const archiveInDir = join(abs, 'state.json')
  const archiveInfo = await stat(archiveInDir).catch(() => null)
  if (archiveInfo?.isFile()) {
    try {
      return await archiveRestoreSource(archiveInDir, 'backup')
    } catch (error) {
      if (!(error instanceof StateArchiveError)) throw error
      throw new StateArchiveError(
        `Restore source directory "${abs}" has state.json, but it is not a valid state archive: ${error.message} Nothing was changed.`,
      )
    }
  }
  const manifest = await loadBackupManifest(abs)
  const warnings: string[] = []
  if (manifest) {
    await verifyBackupAgainstManifest(abs, manifest)
  } else {
    warnings.push(
      `WARNING: backup directory "${abs}" has no ${BACKUP_MANIFEST_FILE}; file checksums were not verified. ` +
        'Restore will continue for compatibility with older backups.',
    )
  }
  const rels = (await walkFiles(abs, '', true, new Set())).filter((rel) => rel !== BACKUP_MANIFEST_FILE)
  if (rels.length === 0) {
    throw new StateArchiveError(
      `Restore source directory "${abs}" has no state files (only excluded or quarantine files were found). Nothing was changed.`,
    )
  }
  const files: Record<string, { content: string; mode: number }> = {}
  const fileLimit = stateExportFileMaxBytes()
  const totalLimit = stateArchiveMaxBytes()
  let totalBytes = 0
  for (const rel of rels) {
    const full = join(abs, rel)
    let entry: string | null
    try {
      entry = await readTextFileCapped(full, fileLimit, 'AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES')
    } catch (error) {
      if (error instanceof FileTooLargeError) {
        throw new StateArchiveError(
          `Restore source file "${rel}" is too large to read (${error.size} bytes > limit ${error.maxBytes} bytes). Nothing was changed. ` +
            'Increase AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES or restore from a smaller backup.',
        )
      }
      throw error
    }
    if (entry === null) continue
    totalBytes += Buffer.byteLength(entry, 'utf8')
    if (totalBytes > totalLimit) {
      throw new StateArchiveError(
        `Restore source directory "${abs}" is too large (${totalBytes} bytes > limit ${totalLimit} bytes). Nothing was changed. ` +
          'Increase AGENT_ENV_STATE_ARCHIVE_MAX_BYTES.',
      )
    }
    const fileInfo = await stat(full).catch(() => null)
    const sensitive = isSecretFile(basename(rel)) || rel === 'tokens.json' || rel.startsWith('oauth-')
    const mode = sensitive ? 0o600 : ((fileInfo?.mode ?? 0o644) & 0o777) || 0o644
    files[rel] = { content: entry, mode }
  }
  validateRestoreFiles(files)
  const withSecrets = Object.keys(files).some((rel) => isSecretFile(basename(rel)))
  return { abs, kind: 'backup', files, withSecrets, checksum: null, excludedDirs: [...EXPORT_EXCLUDED_DIRS], warnings }
}

async function plannedRestoreRemoval(
  target: string,
  source: RestoreSource,
): Promise<string[]> {
  const paths = new Set(Object.keys(source.files))
  const existing = await walkFiles(target, '', true, new Set([source.abs]))
  return existing
    .filter((rel) => !paths.has(rel) && (source.withSecrets || !isSecretFile(basename(rel))))
    .sort()
}

/**
 * Restores state from a `state-backup-<time>/` directory (raw copy from
 * `state import --force`, or the checksummed state.json from `upgrade`) or
 * from an export archive file. Uses the same `state` lock, hidden staging,
 * backup and atomic rename swap as `state import`. `.quarantine/` and
 * `*.corrupt-*` files stay in the home untouched. `dryRun` reports the plan
 * and writes nothing.
 */
export async function restoreState(
  sourcePath: string,
  home: string,
  options: {
    dryRun?: boolean
    backup?: boolean
    exact?: boolean
    keepBackups?: number
    /** Test hook: runs after staging and migration, before the home is touched. */
    onBeforeSwap?: () => void | Promise<void>
    /** Test hook: runs after copying into the backup temp dir, before manifest verification. */
    onBackupCopied?: (tempPath: string) => void | Promise<void>
  } = {},
): Promise<RestoreStateResult> {
  const keepBackups = normalizeKeepBackups(options.keepBackups)
  const source = await loadRestoreSource(sourcePath)
  const target = resolve(home)
  const dryRun = options.dryRun === true
  if (dryRun) {
    const removed = await plannedRestoreRemoval(target, source)
    return {
      ok: true,
      command: 'state restore',
      source: source.abs,
      sourceKind: source.kind,
      home: target,
      dryRun: true,
      restored: 0,
      files: Object.keys(source.files).sort(),
      removed,
      backup: null,
      withSecrets: source.withSecrets,
      checksum: source.checksum,
      excludedDirs: source.excludedDirs,
      schemaVersion: STORE_SCHEMA_VERSION,
      warnings: [...source.warnings],
      prunedBackups: [],
      migration: { adopted: 0, migrated: 0, unchanged: 0, skipped: 0 },
    }
  }

  let applied: ApplyStateFilesResult | null = null
  let prunedBackups: string[] = []
  const runRestore = async (): Promise<void> => {
    const skipBackupNames = new Set<string>([basename(source.abs)])
    applied = await applyStateFilesLocked({
      target,
      files: source.files,
      withSecrets: source.withSecrets,
      exact: options.exact === true,
      backup: options.backup !== false,
      source: 'state restore',
      skipBackupNames,
      skipSwapPaths: new Set([source.abs]),
      onBeforeSwap: options.onBeforeSwap,
      onBackupCopied: options.onBackupCopied,
    })
    prunedBackups = await pruneOldBackups(target, keepBackups, [
      source.abs,
      ...(applied.backupPath ? [applied.backupPath] : []),
    ])
  }
  await withLock(join(target, '.locks'), 'state', runRestore)
  const finalApplied = applied as ApplyStateFilesResult | null
  if (!finalApplied) throw new StateArchiveError('State restore finished without a result; nothing was reported as restored.')
  return {
    ok: true,
    command: 'state restore',
    source: source.abs,
    sourceKind: source.kind,
    home: target,
    dryRun: false,
    restored: finalApplied.written.length,
    files: finalApplied.written,
    removed: finalApplied.removed,
    backup: finalApplied.backupPath,
    withSecrets: source.withSecrets,
    checksum: source.checksum,
    excludedDirs: source.excludedDirs,
    schemaVersion: STORE_SCHEMA_VERSION,
    warnings: [...source.warnings],
    prunedBackups,
    migration: {
      adopted: finalApplied.report.adopted,
      migrated: finalApplied.report.migrated,
      unchanged: finalApplied.report.unchanged,
      skipped: finalApplied.report.skipped,
    },
  }
}

function usage(): string {
  return (
    'Usage: agent-env-mcp-server state export <file> [--with-secrets] | state import <file> [--force] [--keep-backups N] | ' +
    'state verify <file> | state restore <backupDir|archiveFile> [--dry-run] [--keep-backups N]'
  )
}

function parseKeepBackupsOption(args: string[]): { rest: string[]; keepBackups?: number; error?: string } {
  const rest: string[] = []
  let keepBackups: number | undefined
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? ''
    let value: string | undefined
    if (arg === '--keep-backups') {
      value = args[index + 1]
      if (value === undefined || value.startsWith('--')) {
        return { rest, error: '--keep-backups requires a positive integer. Nothing was changed.' }
      }
      index += 1
    } else if (arg.startsWith('--keep-backups=')) {
      value = arg.slice('--keep-backups='.length)
    } else {
      rest.push(arg)
      continue
    }
    if (!/^\d+$/.test(value) || Number.parseInt(value, 10) < 1) {
      return { rest, error: '--keep-backups must be a positive integer. Nothing was changed.' }
    }
    keepBackups = Number.parseInt(value, 10)
  }
  return { rest, keepBackups }
}

export async function runStateCommand(args: string[], home: string): Promise<number> {
  const command = args[0]?.trim().toLowerCase() ?? ''
  const parsed = parseKeepBackupsOption(args.slice(1))
  const rest = parsed.rest
  const fileArg = rest.find((arg) => !arg.startsWith('--'))
  const flags = new Set(rest.filter((arg) => arg.startsWith('--')).map((arg) => arg.toLowerCase()))
  const print = (value: unknown): void => {
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
  }
  if (parsed.error) {
    print({ ok: false, command: `state ${command || 'state'}`, error: parsed.error })
    process.stderr.write(`${parsed.error}\n`)
    return 1
  }
  if (!['export', 'import', 'verify', 'restore'].includes(command) || !fileArg) {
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
    if (command === 'restore') {
      const result = await restoreState(fileArg, home, { dryRun: flags.has('--dry-run'), keepBackups: parsed.keepBackups })
      for (const warning of result.warnings) process.stderr.write(`${warning}\n`)
      if (result.dryRun) {
        process.stderr.write(
          `Dry run: would restore ${result.files.length} state file(s) from ${result.source} (${result.sourceKind}) ` +
            `and remove ${result.removed.length} existing state file(s); nothing was changed.\n`,
        )
      } else {
        process.stderr.write(
          `State restored from ${result.source} (${result.sourceKind}): ${result.restored} file(s), ` +
            `${result.removed.length} removed, backup ${result.backup ?? 'not needed'}.\n`,
        )
      }
      print(result)
      return 0
    }
    const result = await importState(fileArg, home, { force: flags.has('--force'), keepBackups: parsed.keepBackups })
    print(result)
    return 0
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    print({ ok: false, command: `state ${command}`, file: resolve(fileArg), error: message })
    process.stderr.write(`${message}\n`)
    return 1
  }
}
