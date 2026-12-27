/**
 * R536/R537: dropped observability tasks are archived as JSONL before the task
 * store shrinks. R537 adds size/count rotation (oldest files go first, the
 * newest file is always kept) and filtered reads for restore.
 */
import { appendFile, readFile, readdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir } from './fsx.js'

export const TASK_ARCHIVE_DIR_NAME = 'observability-tasks-archive'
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
  sizeBytes: number
  entries: number
  mtimeMs: number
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
}

const ARCHIVE_FILE_PATTERN = /^(\d{4}-\d{2}-\d{2})(?:\.part(\d+))?\.jsonl$/

export function normalizeTaskArchiveLimits(options: Partial<TaskArchiveLimits> = {}): TaskArchiveLimits {
  const maxBytes = typeof options.maxBytes === 'number' && Number.isFinite(options.maxBytes)
    ? Math.max(1, Math.trunc(options.maxBytes))
    : DEFAULT_TASK_ARCHIVE_MAX_BYTES
  const maxFiles = typeof options.maxFiles === 'number' && Number.isFinite(options.maxFiles)
    ? Math.max(1, Math.trunc(options.maxFiles))
    : DEFAULT_TASK_ARCHIVE_MAX_FILES
  return { maxBytes, maxFiles }
}

export function parseTaskArchiveFileName(name: string): { date: string; part: number } | null {
  const match = ARCHIVE_FILE_PATTERN.exec(name)
  if (!match) return null
  const part = match[2] ? Number.parseInt(match[2], 10) : 1
  if (!Number.isSafeInteger(part) || part < 1) return null
  return { date: match[1]!, part }
}

function compareArchiveFiles(a: { name: string; date: string; part: number }, b: { name: string; date: string; part: number }): number {
  if (a.date !== b.date) return a.date.localeCompare(b.date)
  if (a.part !== b.part) return a.part - b.part
  return a.name.localeCompare(b.name)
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
        const raw = await readFile(path, 'utf8')
        entries = raw.split('\n').filter((line) => line.trim().length > 0).length
      } catch {
        // The size still counts toward rotation; an unreadable file is dropped first.
      }
      files.push({ name, path, date: parsed.date, part: parsed.part, sizeBytes: info.size, entries, mtimeMs: info.mtimeMs })
    } catch {
      // vanished between readdir and stat
    }
  }
  return files.sort(compareArchiveFiles)
}

function segmentName(date: string, part: number): string {
  return part <= 1 ? `${date}.jsonl` : `${date}.part${part}.jsonl`
}

function maxPartForDate(files: readonly TaskArchiveFileInfo[], date: string): { part: number; sizeBytes: number } {
  const today = files.filter((file) => file.date === date)
  if (today.length === 0) return { part: 1, sizeBytes: 0 }
  const newest = today.reduce((best, file) => (compareArchiveFiles(file, best) > 0 ? file : best), today[0]!)
  return { part: newest.part, sizeBytes: newest.sizeBytes }
}

/**
 * Append dropped task objects to today's JSONL archive, split segments so one
 * segment stays under maxBytes (unless a single task line is larger), then drop
 * the oldest files until the file-count and total-byte limits hold. The newest
 * file is never removed, so the latest archive stays recoverable.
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
  const lines = tasks.map((task) => `${JSON.stringify(task)}\n`)
  const filesWritten: string[] = []
  const events: TaskArchiveRotationEvent[] = []
  if (lines.length === 0) {
    return { filesWritten: [], newestFile: join(archiveDir, segmentName(date, 1)), events: [] }
  }
  let current = maxPartForDate(beforeFiles, date)
  let currentSize = current.sizeBytes
  let buffer = ''
  let bufferBytes = 0
  const flush = async (): Promise<void> => {
    if (!buffer) return
    const name = segmentName(date, current.part)
    const path = join(archiveDir, name)
    await appendFile(path, buffer, { encoding: 'utf8', mode: 0o600 })
    filesWritten.push(path)
    buffer = ''
    bufferBytes = 0
  }
  for (const line of lines) {
    const lineBytes = Buffer.byteLength(line, 'utf8')
    if (currentSize > 0 && currentSize + lineBytes > limits.maxBytes) {
      await flush()
      current = { part: current.part + 1, sizeBytes: 0 }
      currentSize = 0
    }
    if (bufferBytes > 0 && bufferBytes + lineBytes > limits.maxBytes) {
      await flush()
      current = { part: current.part + 1, sizeBytes: 0 }
      currentSize = 0
    }
    buffer += line
    bufferBytes += lineBytes
    currentSize += lineBytes
  }
  await flush()
  const segmentFiles = [...new Set(filesWritten)]
  if (segmentFiles.some((path) => !path.endsWith(`${date}.jsonl`))) {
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
  const newest = files[files.length - 1]
  return {
    filesWritten: segmentFiles,
    newestFile: newest?.path ?? segmentFiles[segmentFiles.length - 1]!,
    events,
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
  const files = await listTaskArchiveFiles(archiveDir)
  const all: TaskArchiveEntry[] = []
  let skippedInvalid = 0
  for (const file of files) {
    let raw = ''
    try {
      raw = await readFile(file.path, 'utf8')
    } catch {
      continue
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
  }
}
