/**
 * R536/R537/R538: dropped observability tasks are archived as gzip JSONL
 * segments before the task store shrinks. An archive-manifest.json records
 * segment counters and SHA-256 hashes; restore verifies the manifest and
 * detects missing or corrupted segments.
 */
import { createHash } from 'node:crypto'
import { readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'

import { ensureDir } from './fsx.js'

export const TASK_ARCHIVE_DIR_NAME = 'observability-tasks-archive'
export const TASK_ARCHIVE_MANIFEST_FILE = 'archive-manifest.json'
export const DEFAULT_TASK_ARCHIVE_MAX_BYTES = 20 * 1024 * 1024
export const DEFAULT_TASK_ARCHIVE_MAX_FILES = 90

export interface TaskArchiveLimits {
  maxBytes: number
  maxFiles: number
}

export interface TaskArchiveFileInfo {
  name: string
  path: string
  date: string
  part: number
  compressed: boolean
  sizeBytes: number
  entries: number
  mtimeMs: number
}

export interface TaskArchiveManifestSegment {
  file: string
  date: string
  part: number
  compression: 'gzip' | 'none'
  entries: number
  bytes: number
  rawBytes: number
  sha256: string
  updatedAt: string
}

export interface TaskArchiveManifest {
  version: 1
  updatedAt: string
  algorithm: 'gzip'
  totals: {
    files: number
    entries: number
    bytes: number
    rawBytes: number
  }
  segments: TaskArchiveManifestSegment[]
}

export interface TaskArchiveIntegrityIssue {
  file: string
  reason: 'missing_segment' | 'corrupted_segment' | 'unlisted_segment' | 'manifest_invalid'
  detail: string
  message: string
}

export class TaskArchiveIntegrityError extends Error {
  readonly code = 'TASK_ARCHIVE_INTEGRITY_ERROR'
  readonly issues: TaskArchiveIntegrityIssue[]
  constructor(issues: TaskArchiveIntegrityIssue[]) {
    super(`Task archive integrity check failed: ${issues.map((issue) => `${issue.file} (${issue.reason}: ${issue.detail})`).join('; ')}`)
    this.name = 'TaskArchiveIntegrityError'
    this.issues = issues
  }
}

export interface TaskArchiveRemovedFile {
  file: string
  bytes: number
  entries: number
  reason: 'max_bytes' | 'max_files' | 'max_bytes+max_files'
}

export interface TaskArchiveRotationEvent {
  at: string
  archiveDir: string
  reason: 'segment' | 'max_bytes' | 'max_files' | 'max_bytes+max_files'
  limits: TaskArchiveLimits
  filesBefore: number
  filesAfter: number
  bytesBefore: number
  bytesAfter: number
  createdFile: string | null
  removedFiles: TaskArchiveRemovedFile[]
}

export interface TaskArchiveAppendResult {
  filesWritten: string[]
  newestFile: string
  events: TaskArchiveRotationEvent[]
  manifest: TaskArchiveManifest | null
  manifestFile: string
}

const ARCHIVE_FILE_PATTERN = /^(\d{4}-\d{2}-\d{2})(?:\.part(\d+))?\.jsonl(\.gz)?$/

export function normalizeTaskArchiveLimits(options: Partial<TaskArchiveLimits> = {}): TaskArchiveLimits {
  const maxBytes = typeof options.maxBytes === 'number' && Number.isFinite(options.maxBytes)
    ? Math.max(1, Math.trunc(options.maxBytes))
    : DEFAULT_TASK_ARCHIVE_MAX_BYTES
  const maxFiles = typeof options.maxFiles === 'number' && Number.isFinite(options.maxFiles)
    ? Math.max(1, Math.trunc(options.maxFiles))
    : DEFAULT_TASK_ARCHIVE_MAX_FILES
  return { maxBytes, maxFiles }
}

export function parseTaskArchiveFileName(name: string): { date: string; part: number; compressed: boolean } | null {
  const match = ARCHIVE_FILE_PATTERN.exec(name)
  if (!match) return null
  const part = match[2] ? Number.parseInt(match[2], 10) : 1
  if (!Number.isSafeInteger(part) || part < 1) return null
  return { date: match[1]!, part, compressed: match[3] === '.gz' }
}

function compareArchiveFiles(a: { name: string; date: string; part: number }, b: { name: string; date: string; part: number }): number {
  if (a.date !== b.date) return a.date.localeCompare(b.date)
  if (a.part !== b.part) return a.part - b.part
  return a.name.localeCompare(b.name)
}

function archiveFileBase(date: string, part: number): string {
  return part <= 1 ? `${date}.jsonl` : `${date}.part${part}.jsonl`
}

function segmentName(date: string, part: number, compressed = true): string {
  const base = archiveFileBase(date, part)
  return compressed ? `${base}.gz` : base
}

function decodeArchiveBytes(name: string, bytes: Buffer): string {
  if (name.endsWith('.gz')) return gunzipSync(bytes).toString('utf8')
  return bytes.toString('utf8')
}

function countLines(raw: string): number {
  return raw.split('\n').filter((line) => line.trim().length > 0).length
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** List archive segments oldest first. Unreadable or malformed names are ignored. */
export async function listTaskArchiveFiles(archiveDir: string): Promise<TaskArchiveFileInfo[]> {
  let names: string[] = []
  try {
    names = await readdir(archiveDir)
  } catch {
    return []
  }
  const files: TaskArchiveFileInfo[] = []
  for (const name of names) {
    const parsed = parseTaskArchiveFileName(name)
    if (!parsed) continue
    const path = join(archiveDir, name)
    try {
      const info = await stat(path)
      if (!info.isFile()) continue
      let entries = 0
      try {
        const bytes = await readFile(path)
        entries = countLines(decodeArchiveBytes(name, bytes))
      } catch {
        // The size still counts toward rotation; an unreadable/corrupted file is dropped first.
      }
      files.push({
        name,
        path,
        date: parsed.date,
        part: parsed.part,
        compressed: parsed.compressed,
        sizeBytes: info.size,
        entries,
        mtimeMs: info.mtimeMs,
      })
    } catch {
      // vanished between readdir and stat
    }
  }
  return files.sort(compareArchiveFiles)
}

function maxPartForDate(files: readonly TaskArchiveFileInfo[], date: string): { part: number; sizeBytes: number; file?: TaskArchiveFileInfo } {
  const today = files.filter((file) => file.date === date)
  if (today.length === 0) return { part: 1, sizeBytes: 0 }
  const newest = today.reduce((best, file) => (compareArchiveFiles(file, best) > 0 ? file : best), today[0]!)
  return { part: newest.part, sizeBytes: newest.sizeBytes, file: newest }
}

function normalizeManifest(raw: unknown): TaskArchiveManifest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  if (record.version !== 1 || !Array.isArray(record.segments)) return null
  const segments: TaskArchiveManifestSegment[] = []
  for (const item of record.segments) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    const segment = item as Record<string, unknown>
    if (
      typeof segment.file !== 'string' ||
      typeof segment.date !== 'string' ||
      typeof segment.part !== 'number' ||
      (segment.compression !== 'gzip' && segment.compression !== 'none') ||
      typeof segment.entries !== 'number' ||
      typeof segment.bytes !== 'number' ||
      typeof segment.rawBytes !== 'number' ||
      typeof segment.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(segment.sha256)
    ) return null
    segments.push({
      file: segment.file,
      date: segment.date,
      part: segment.part,
      compression: segment.compression,
      entries: segment.entries,
      bytes: segment.bytes,
      rawBytes: segment.rawBytes,
      sha256: segment.sha256,
      updatedAt: typeof segment.updatedAt === 'string' ? segment.updatedAt : new Date(0).toISOString(),
    })
  }
  const totalsRaw = record.totals && typeof record.totals === 'object' && !Array.isArray(record.totals)
    ? record.totals as Record<string, unknown>
    : {}
  return {
    version: 1,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : new Date(0).toISOString(),
    algorithm: 'gzip',
    totals: {
      files: typeof totalsRaw.files === 'number' ? totalsRaw.files : segments.length,
      entries: typeof totalsRaw.entries === 'number' ? totalsRaw.entries : segments.reduce((sum, segment) => sum + segment.entries, 0),
      bytes: typeof totalsRaw.bytes === 'number' ? totalsRaw.bytes : segments.reduce((sum, segment) => sum + segment.bytes, 0),
      rawBytes: typeof totalsRaw.rawBytes === 'number' ? totalsRaw.rawBytes : segments.reduce((sum, segment) => sum + segment.rawBytes, 0),
    },
    segments,
  }
}

export async function readTaskArchiveManifest(
  archiveDir: string,
): Promise<{ manifest: TaskArchiveManifest | null; present: boolean; issue: TaskArchiveIntegrityIssue | null }> {
  let raw: string
  try {
    raw = await readFile(join(archiveDir, TASK_ARCHIVE_MANIFEST_FILE), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { manifest: null, present: false, issue: null }
    const detail = error instanceof Error ? error.message : String(error)
    return {
      manifest: null,
      present: true,
      issue: {
        file: TASK_ARCHIVE_MANIFEST_FILE,
        reason: 'manifest_invalid',
        detail: 'unreadable',
        message: `Manifest is unreadable: ${detail}`,
      },
    }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {
      manifest: null,
      present: true,
      issue: {
        file: TASK_ARCHIVE_MANIFEST_FILE,
        reason: 'manifest_invalid',
        detail: 'invalid_json',
        message: 'Manifest is not valid JSON.',
      },
    }
  }
  const manifest = normalizeManifest(parsed)
  if (!manifest) {
    return {
      manifest: null,
      present: true,
      issue: {
        file: TASK_ARCHIVE_MANIFEST_FILE,
        reason: 'manifest_invalid',
        detail: 'invalid_shape',
        message: 'Manifest has an invalid shape.',
      },
    }
  }
  return { manifest, present: true, issue: null }
}

/** Build the current manifest from archive files and persist it atomically. */
export async function writeTaskArchiveManifest(
  archiveDir: string,
  archiveDirLabel: string,
  nowIso: string = new Date().toISOString(),
): Promise<TaskArchiveManifest> {
  await ensureDir(archiveDir)
  const files = await listTaskArchiveFiles(archiveDir)
  const segments: TaskArchiveManifestSegment[] = []
  for (const file of files) {
    let bytes: Buffer
    let rawBytes = 0
    let entries = 0
    let sha = ''
    try {
      bytes = await readFile(file.path)
      sha = sha256(bytes)
      const raw = decodeArchiveBytes(file.name, bytes)
      rawBytes = Buffer.byteLength(raw, 'utf8')
      entries = countLines(raw)
    } catch {
      // Keep a segment entry with zero counters for a corrupted file; verification reports it.
      bytes = await readFile(file.path).catch(() => Buffer.alloc(0))
      sha = sha256(bytes)
    }
    segments.push({
      file: file.name,
      date: file.date,
      part: file.part,
      compression: file.compressed ? 'gzip' : 'none',
      entries,
      bytes: bytes.length,
      rawBytes,
      sha256: sha,
      updatedAt: nowIso,
    })
  }
  const manifest: TaskArchiveManifest = {
    version: 1,
    updatedAt: nowIso,
    algorithm: 'gzip',
    totals: {
      files: segments.length,
      entries: segments.reduce((sum, segment) => sum + segment.entries, 0),
      bytes: segments.reduce((sum, segment) => sum + segment.bytes, 0),
      rawBytes: segments.reduce((sum, segment) => sum + segment.rawBytes, 0),
    },
    segments,
  }
  const manifestPath = join(archiveDir, TASK_ARCHIVE_MANIFEST_FILE)
  const tempPath = join(archiveDir, `.${TASK_ARCHIVE_MANIFEST_FILE}.${process.pid}.${Date.now()}.tmp`)
  await writeFile(tempPath, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await rename(tempPath, manifestPath)
  void archiveDirLabel
  return manifest
}

/**
 * R538: verify manifest hashes/counts and gzip content. Legacy archives without
 * a manifest remain readable; gzip decode errors are still reported.
 */
export async function verifyTaskArchive(archiveDir: string): Promise<{
  ok: boolean
  manifestPresent: boolean
  manifest: TaskArchiveManifest | null
  issues: TaskArchiveIntegrityIssue[]
}> {
  const files = await listTaskArchiveFiles(archiveDir)
  const byName = new Map(files.map((file) => [file.name, file]))
  const read = await readTaskArchiveManifest(archiveDir)
  const issues: TaskArchiveIntegrityIssue[] = []
  if (read.issue) issues.push(read.issue)
  const listed = new Set<string>()
  if (read.manifest) {
    for (const segment of read.manifest.segments) {
      listed.add(segment.file)
      const file = byName.get(segment.file)
      if (!file) {
        issues.push({
          file: segment.file,
          reason: 'missing_segment',
          detail: 'not_found',
          message: `Manifest segment ${segment.file} is missing from the archive directory.`,
        })
        continue
      }
      let bytes: Buffer
      try {
        bytes = await readFile(file.path)
      } catch (error) {
        issues.push({
          file: segment.file,
          reason: 'corrupted_segment',
          detail: `unreadable:${error instanceof Error ? error.message : String(error)}`,
          message: `Segment ${segment.file} could not be read.`,
        })
        continue
      }
      if (sha256(bytes) !== segment.sha256) {
        issues.push({
          file: segment.file,
          reason: 'corrupted_segment',
          detail: 'sha256_mismatch',
          message: `Segment ${segment.file} hash does not match the manifest.`,
        })
        continue
      }
      let raw = ''
      try {
        raw = decodeArchiveBytes(segment.file, bytes)
      } catch (error) {
        issues.push({
          file: segment.file,
          reason: 'corrupted_segment',
          detail: `decompression_failed:${error instanceof Error ? error.message : String(error)}`,
          message: `Segment ${segment.file} gzip data is corrupted.`,
        })
        continue
      }
      const rawBytes = Buffer.byteLength(raw, 'utf8')
      const entries = countLines(raw)
      if (rawBytes !== segment.rawBytes || entries !== segment.entries) {
        issues.push({
          file: segment.file,
          reason: 'corrupted_segment',
          detail: entries !== segment.entries ? 'entry_count_mismatch' : 'raw_bytes_mismatch',
          message: `Segment ${segment.file} counters do not match the manifest.`,
        })
      }
    }
    for (const file of files) {
      if (!listed.has(file.name)) {
        issues.push({
          file: file.name,
          reason: 'unlisted_segment',
          detail: 'not_in_manifest',
          message: `Segment ${file.name} is not listed in the manifest.`,
        })
      }
    }
  } else if (!read.present) {
    for (const file of files) {
      if (!file.compressed) continue
      try {
        const bytes = await readFile(file.path)
        decodeArchiveBytes(file.name, bytes)
      } catch (error) {
        issues.push({
          file: file.name,
          reason: 'corrupted_segment',
          detail: `decompression_failed:${error instanceof Error ? error.message : String(error)}`,
          message: `Segment ${file.name} gzip data is corrupted.`,
        })
      }
    }
  }
  return { ok: issues.length === 0, manifestPresent: read.present, manifest: read.manifest, issues }
}

async function writeGzipSegment(path: string, content: string): Promise<void> {
  const tempPath = `${path}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tempPath, gzipSync(Buffer.from(content, 'utf8')), { mode: 0o600 })
  await rename(tempPath, path)
}

/**
 * Append dropped task objects to today's gzip JSONL archive, split segments so
 * one segment stays under maxBytes (unless a single task line is larger), then
 * drop the oldest files until the file-count and total-byte limits hold. The
 * newest file is never removed. The manifest is rebuilt after each append.
 */
export async function appendTaskArchive(
  archiveDir: string,
  archiveDirLabel: string,
  tasks: readonly unknown[],
  nowMs: number,
  limitsInput: Partial<TaskArchiveLimits> = {},
  nowIso: string = new Date(nowMs).toISOString(),
): Promise<TaskArchiveAppendResult> {
  const limits = normalizeTaskArchiveLimits(limitsInput)
  const date = new Date(nowMs).toISOString().slice(0, 10)
  await ensureDir(archiveDir)
  const beforeFiles = await listTaskArchiveFiles(archiveDir)
  const beforeCount = beforeFiles.length
  const beforeBytes = beforeFiles.reduce((sum, file) => sum + file.sizeBytes, 0)
  const manifestFile = join(archiveDir, TASK_ARCHIVE_MANIFEST_FILE)
  const lines = tasks.map((task) => `${JSON.stringify(task)}\n`)
  const filesWritten: string[] = []
  const events: TaskArchiveRotationEvent[] = []
  if (lines.length === 0) {
    return { filesWritten: [], newestFile: join(archiveDir, segmentName(date, 1)), events: [], manifest: null, manifestFile }
  }
  const starting = maxPartForDate(beforeFiles, date)
  let current = { part: starting.part, sizeBytes: starting.sizeBytes }
  let baseRaw = ''
  let legacyPath = ''
  if (starting.file) {
    const bytes = await readFile(starting.file.path).catch(() => Buffer.alloc(0))
    try {
      baseRaw = decodeArchiveBytes(starting.file.name, bytes)
    } catch {
      baseRaw = ''
    }
    if (!starting.file.compressed) legacyPath = starting.file.path
  }
  let pendingLines = ''
  let pendingBytes = 0
  let currentBytes = Buffer.byteLength(baseRaw, 'utf8')
  let splitOccurred = false
  const startPart = current.part
  const flush = async (): Promise<void> => {
    if (!baseRaw && !pendingLines) return
    const name = segmentName(date, current.part, true)
    const path = join(archiveDir, name)
    await writeGzipSegment(path, baseRaw + pendingLines)
    filesWritten.push(path)
    if (legacyPath) {
      await unlink(legacyPath).catch(() => undefined)
      legacyPath = ''
    }
    baseRaw = ''
    pendingLines = ''
    pendingBytes = 0
  }
  for (const line of lines) {
    const lineBytes = Buffer.byteLength(line, 'utf8')
    if (currentBytes > 0 && currentBytes + lineBytes > limits.maxBytes) {
      await flush()
      current = { part: current.part + 1, sizeBytes: 0 }
      currentBytes = 0
      splitOccurred = true
    }
    if (pendingBytes > 0 && pendingBytes + lineBytes > limits.maxBytes) {
      await flush()
      current = { part: current.part + 1, sizeBytes: 0 }
      currentBytes = 0
      splitOccurred = true
    }
    pendingLines += line
    pendingBytes += lineBytes
    currentBytes += lineBytes
  }
  await flush()
  const segmentFiles = [...new Set(filesWritten)]
  if (splitOccurred || segmentFiles.length > 1 || current.part > startPart) {
    const afterSegmentFiles = await listTaskArchiveFiles(archiveDir)
    events.push({
      at: nowIso,
      archiveDir: archiveDirLabel,
      reason: 'segment',
      limits,
      filesBefore: beforeCount,
      filesAfter: afterSegmentFiles.length,
      bytesBefore: beforeBytes,
      bytesAfter: afterSegmentFiles.reduce((sum, file) => sum + file.sizeBytes, 0),
      createdFile: segmentFiles[segmentFiles.length - 1]!.slice(archiveDir.length + 1),
      removedFiles: [],
    })
  }
  // Enforce total byte and file-count limits, oldest first. Keep the newest file.
  let files = await listTaskArchiveFiles(archiveDir)
  if (files.length > 1) {
    const trimBeforeCount = files.length
    const trimBeforeBytes = files.reduce((sum, file) => sum + file.sizeBytes, 0)
    const removed: TaskArchiveRemovedFile[] = []
    let totalBytes = trimBeforeBytes
    let overBytes = totalBytes > limits.maxBytes
    let overFiles = files.length > limits.maxFiles
    while (files.length > 1 && (overBytes || overFiles)) {
      const oldest = files[0]!
      try {
        await unlink(oldest.path)
      } catch {
        break
      }
      files = files.slice(1)
      totalBytes -= oldest.sizeBytes
      removed.push({
        file: oldest.name,
        bytes: oldest.sizeBytes,
        entries: oldest.entries,
        reason: overBytes && overFiles ? 'max_bytes+max_files' : overBytes ? 'max_bytes' : 'max_files',
      })
      overBytes = totalBytes > limits.maxBytes
      overFiles = files.length > limits.maxFiles
    }
    if (removed.length > 0) {
      const reason = overBytes && overFiles ? 'max_bytes+max_files' : overBytes ? 'max_bytes' : 'max_files'
      events.push({
        at: nowIso,
        archiveDir: archiveDirLabel,
        reason,
        limits,
        filesBefore: trimBeforeCount,
        filesAfter: files.length,
        bytesBefore: trimBeforeBytes,
        bytesAfter: totalBytes,
        createdFile: null,
        removedFiles: removed,
      })
    }
  }
  const manifest = await writeTaskArchiveManifest(archiveDir, archiveDirLabel, nowIso)
  const newest = files[files.length - 1]
  return {
    filesWritten: segmentFiles,
    newestFile: newest?.path ?? segmentFiles[segmentFiles.length - 1]!,
    events,
    manifest,
    manifestFile,
  }
}

export interface TaskArchiveReadFilters {
  fromMs?: number | null
  toMs?: number | null
  ownerTokenId?: string | null
  limit?: number
  offset?: number
}

export interface TaskArchiveEntry {
  task: Record<string, unknown>
  archiveFile: string
  /** Timestamp of the archive file written/updated for this entry, when known. */
  archivedAt: string | null
}

export interface TaskArchiveReadResult {
  entries: TaskArchiveEntry[]
  matched: number
  filesScanned: number
  skippedInvalid: number
  total: number
  manifestPresent: boolean
  integrity: {
    ok: boolean
    manifestPresent: boolean
    issues: TaskArchiveIntegrityIssue[]
  }
  issues: TaskArchiveIntegrityIssue[]
}

function taskTimestampMs(task: Record<string, unknown>): number | null {
  for (const key of ['updatedAt', 'createdAt']) {
    const value = task[key]
    if (typeof value === 'string') {
      const ms = Date.parse(value)
      if (Number.isFinite(ms)) return ms
    }
  }
  return null
}

/** Read archived tasks with optional time-range and owner filters (newest first). */
export async function readTaskArchiveEntries(
  archiveDir: string,
  filters: TaskArchiveReadFilters = {},
): Promise<TaskArchiveReadResult> {
  const integrity = await verifyTaskArchive(archiveDir)
  if (integrity.issues.length > 0) throw new TaskArchiveIntegrityError(integrity.issues)
  const files = await listTaskArchiveFiles(archiveDir)
  const all: TaskArchiveEntry[] = []
  let skippedInvalid = 0
  for (const file of files) {
    let raw = ''
    try {
      raw = decodeArchiveBytes(file.name, await readFile(file.path))
    } catch (error) {
      throw new TaskArchiveIntegrityError([{
        file: file.name,
        reason: 'corrupted_segment',
        detail: `decompression_failed:${error instanceof Error ? error.message : String(error)}`,
        message: `Segment ${file.name} could not be read.`,
      }])
    }
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue
      let parsed: unknown
      try {
        parsed = JSON.parse(line)
      } catch {
        skippedInvalid += 1
        continue
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        skippedInvalid += 1
        continue
      }
      const task = parsed as Record<string, unknown>
      const owner = typeof task.ownerTokenId === 'string' ? task.ownerTokenId : null
      if (filters.ownerTokenId && owner !== filters.ownerTokenId) continue
      const tsMs = taskTimestampMs(task)
      if (filters.fromMs !== undefined && filters.fromMs !== null) {
        if (tsMs === null || tsMs < filters.fromMs) continue
      }
      if (filters.toMs !== undefined && filters.toMs !== null) {
        if (tsMs === null || tsMs > filters.toMs) continue
      }
      all.push({ task, archiveFile: file.name, archivedAt: new Date(file.mtimeMs).toISOString() })
    }
  }
  all.sort((a, b) => {
    const ta = taskTimestampMs(a.task) ?? 0
    const tb = taskTimestampMs(b.task) ?? 0
    if (ta !== tb) return tb - ta
    const ida = typeof a.task.id === 'string' ? a.task.id : ''
    const idb = typeof b.task.id === 'string' ? b.task.id : ''
    return idb.localeCompare(ida)
  })
  const limit = typeof filters.limit === 'number' && Number.isFinite(filters.limit)
    ? Math.max(1, Math.min(500, Math.trunc(filters.limit)))
    : 100
  const offset = typeof filters.offset === 'number' && Number.isFinite(filters.offset)
    ? Math.max(0, Math.trunc(filters.offset))
    : 0
  return {
    entries: all.slice(offset, offset + limit),
    matched: all.length,
    total: all.length,
    filesScanned: files.length,
    skippedInvalid,
    manifestPresent: integrity.manifestPresent,
    integrity: { ok: integrity.ok, manifestPresent: integrity.manifestPresent, issues: integrity.issues },
    issues: integrity.issues,
  }
}
