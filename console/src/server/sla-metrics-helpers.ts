// R573: SLA metrics chain and export helpers moved out of server-core.ts.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, readdir, realpath, unlink } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { withLock } from '../../agent-env-mcp-server/src/lib/lock.js'
import { ensureDir, readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import {
  SLA_EXPORT_CHAIN_MAX_AGE_MS,
  SLA_EXPORT_CHAIN_MAX_ENTRIES,
  SLA_EXPORT_DIR_MAX_BYTES,
  SLA_EXPORT_FILE_MAX_COUNT,
} from '../../agent-env-mcp-server/src/lib/sla-metrics-export-limits.js'
import type { SlaMetricsFormat } from '../../agent-env-mcp-server/src/lib/sla-metrics-export.js'
import type { SlaDeliveryService } from '../../agent-env-mcp-server/src/lib/sla-delivery.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'

export interface R569Deps {
  stores: UnifiedStores
  slaDelivery: SlaDeliveryService
  slaMetricsExportsDir: string
  slaMetricsChainFile: string
  maxHistoryFileBytes: number
  loadSlaMetricsExport: () => Promise<typeof import('./route-helpers-r566.js')>
}

export interface SlaMetricsChainState {
  entries: Array<Record<string, unknown>>
  trimmedStart: boolean
  firstIndex: number | null
  trimmedAt: string | null
  error: string | null
}

export function createSlaMetricsHelpers(deps: R569Deps) {
  const { stores, slaDelivery, slaMetricsExportsDir, slaMetricsChainFile, maxHistoryFileBytes: MAX_HISTORY_FILE_BYTES, loadSlaMetricsExport } = deps

async function readSlaMetricsChainState(): Promise<SlaMetricsChainState> {
  const empty: SlaMetricsChainState = { entries: [], trimmedStart: false, firstIndex: null, trimmedAt: null, error: null }
  let raw: string | null
  try {
    raw = await readTextFile(slaMetricsChainFile)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return empty
    return { ...empty, error: 'chain_file_unreadable' }
  }
  if (!raw) return empty
  if (raw.length > MAX_HISTORY_FILE_BYTES) return { ...empty, error: 'chain_file_too_large' }
  try {
    const parsed = JSON.parse(raw) as { entries?: unknown; trimmedStart?: unknown; firstIndex?: unknown; trimmedAt?: unknown }
    if (!Array.isArray(parsed.entries)) return { ...empty, error: 'chain_file_invalid' }
    const entries = parsed.entries.filter((row) => Boolean(row) && typeof row === 'object' && !Array.isArray(row)) as Array<Record<string, unknown>>
    const firstEntryIndex = typeof entries[0]?.index === 'number' && Number.isInteger(entries[0].index) ? entries[0].index as number : null
    return {
      entries,
      trimmedStart: parsed.trimmedStart === true || (firstEntryIndex !== null && firstEntryIndex > 1),
      firstIndex: typeof parsed.firstIndex === 'number' && Number.isInteger(parsed.firstIndex) ? parsed.firstIndex : firstEntryIndex,
      trimmedAt: typeof parsed.trimmedAt === 'string' ? parsed.trimmedAt : null,
      error: null,
    }
  } catch {
    return { ...empty, error: 'chain_file_invalid' }
  }
}

async function safeExportUnlink(dir: string, id: string): Promise<{ ok: boolean; blocked?: string }> {
  if (!/^slaexp_[a-f0-9]{16}$/.test(id)) return { ok: false, blocked: 'invalid_id' }
  const rootResolved = resolve(dir)
  const candidate = resolve(rootResolved, `${id}.json`)
  const rel = relative(rootResolved, candidate)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return { ok: false, blocked: 'outside_directory' }
  const rootReal = await realpath(rootResolved).catch(() => rootResolved)
  try {
    const info = await lstat(candidate)
    if (!info.isFile() || info.isSymbolicLink()) return { ok: false, blocked: 'not_regular_file' }
    const realCandidate = await realpath(candidate)
    const realRel = relative(rootReal, realCandidate)
    if (!realRel || realRel.startsWith('..') || isAbsolute(realRel)) return { ok: false, blocked: 'outside_directory' }
    await unlink(candidate)
    return { ok: true }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ok: true }
    return { ok: false, blocked: 'unlink_failed' }
  }
}

async function pruneSlaExportFiles(keptEntries: Array<Record<string, unknown>>, nowMs: number, options: { apply?: boolean; maxAgeMs?: number } = {}): Promise<{
  kept: Array<Record<string, unknown>>
  trimmed: boolean
  droppedIds: string[]
  droppedBytes: number
  droppedFiles: number
  filesToDelete: Array<{ id: string; file: string; sizeBytes: number; mtimeAt: string; ageMs: number }>
  plannedFiles: Array<{ id: string; file: string; sizeBytes: number; mtimeAt: string; ageMs: number }>
  plannedBytes: number
  bytesToDelete: number
  orphanPlan: {
    thresholdMs: number
    thresholdHours: number
    files: Array<Record<string, unknown>>
    filesToDelete: Array<Record<string, unknown>>
    totalBytes: number
    count: number
  }
  blockedFiles: string[]
}> {
  const apply = options.apply !== false
  const maxAgeMs = typeof options.maxAgeMs === 'number' && Number.isFinite(options.maxAgeMs)
    ? Math.max(0, Math.trunc(options.maxAgeMs))
    : stores.config.slaExportOrphanMaxAgeMs
  let files: Array<{ id: string; path: string; size: number; mtimeMs: number }> = []
  try {
    const names = await readdir(slaMetricsExportsDir)
    for (const name of names) {
      const match = /^(slaexp_[a-f0-9]{16})\.json$/.exec(name)
      if (!match) continue
      try {
        const info = await lstat(join(slaMetricsExportsDir, name))
        if (info.isFile() && !info.isSymbolicLink()) {
          files.push({ id: match[1], path: join(slaMetricsExportsDir, name), size: info.size, mtimeMs: info.mtimeMs })
        }
      } catch { /* file vanished */ }
    }
  } catch { /* directory missing */ }
  const referenced = (id: string): boolean => keptEntries.some((entry) => entry.id === id)
  const orphanPlanFiles = files
    .filter((file) => !referenced(file.id))
    .sort((a, b) => a.mtimeMs - b.mtimeMs || a.id.localeCompare(b.id))
    .map((file) => {
      const ageMs = Math.max(0, nowMs - file.mtimeMs)
      const oldEnough = nowMs - file.mtimeMs > maxAgeMs
      return {
        id: file.id,
        file: `${file.id}.json`,
        sizeBytes: file.size,
        mtimeMs: file.mtimeMs,
        mtimeAt: new Date(file.mtimeMs).toISOString(),
        ageMs,
        olderThanOrphanMaxAge: oldEnough,
        willDelete: oldEnough,
      }
    })
  const filesToDelete = orphanPlanFiles
    .filter((file) => file.willDelete)
    .map((file) => ({ id: file.id, file: file.file, sizeBytes: file.sizeBytes, mtimeAt: file.mtimeAt, ageMs: file.ageMs }))
  const bytesToDelete = filesToDelete.reduce((sum, file) => sum + file.sizeBytes, 0)
  const orphanPlan = {
    thresholdMs: maxAgeMs,
    thresholdHours: Math.round((maxAgeMs / 3_600_000) * 100) / 100,
    files: orphanPlanFiles,
    filesToDelete,
    totalBytes: bytesToDelete,
    count: filesToDelete.length,
  }
  let trimmed = false
  const droppedIds: string[] = []
  const failedDeletes = new Set<string>()
  const blockedFiles = new Set<string>()
  const fileById = new Map(files.map((file) => [file.id, file]))
  const removedIds = new Set<string>()
  const isPresent = (file: { id: string; path: string }): boolean => apply ? existsSync(file.path) : !removedIds.has(file.id)
  const dropFile = async (id: string): Promise<boolean> => {
    if (!id) return false
    const file = fileById.get(id)
    if (!apply) {
      if (!file || removedIds.has(id)) return false
      removedIds.add(id)
      droppedIds.push(id)
      trimmed = true
      return true
    }
    const path = file?.path ?? join(slaMetricsExportsDir, `${id}.json`)
    const safePath = resolve(path)
    const rootResolved = resolve(slaMetricsExportsDir)
    const rel = relative(rootResolved, safePath)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      blockedFiles.add(id)
      return false
    }
    const result = await safeExportUnlink(slaMetricsExportsDir, id)
    if (result.ok) {
      droppedIds.push(id)
      trimmed = true
      return true
    }
    if (result.blocked) blockedFiles.add(id)
    return false
  }
  for (const file of files) {
    if (!referenced(file.id) && nowMs - file.mtimeMs > maxAgeMs) {
      if (!(await dropFile(file.id))) failedDeletes.add(file.id)
    }
  }
  let kept = [...keptEntries]
  let remaining = files.filter((file) => isPresent(file))
  const totalBytes = (list: typeof remaining): number => list.reduce((sum, file) => sum + file.size, 0)
  let guard = 0
  while ((remaining.length > SLA_EXPORT_FILE_MAX_COUNT || totalBytes(remaining) > SLA_EXPORT_DIR_MAX_BYTES) && remaining.length > 1 && guard < 1000) {
    guard += 1
    const sorted = [...remaining].sort((a, b) => a.mtimeMs - b.mtimeMs || a.id.localeCompare(b.id))
    const oldestOrphan = sorted.find((file) => !kept.some((entry) => entry.id === file.id) && !failedDeletes.has(file.id))
    if (oldestOrphan) {
      // Avoid spinning on a file the process cannot remove.
      if (!(await dropFile(oldestOrphan.id))) failedDeletes.add(oldestOrphan.id)
    } else if (kept.length > 1) {
      let oldestEntry: Record<string, unknown> = kept[0]
      let oldestEntryIndex = typeof kept[0].index === 'number' ? kept[0].index : Number.MAX_SAFE_INTEGER
      for (const entry of kept.slice(1)) {
        const curIndex = typeof entry.index === 'number' ? entry.index : Number.MAX_SAFE_INTEGER
        if (curIndex < oldestEntryIndex) {
          oldestEntry = entry
          oldestEntryIndex = curIndex
        }
      }
      const dropId = typeof oldestEntry.id === 'string' ? oldestEntry.id : ''
      kept = kept.filter((entry) => entry !== oldestEntry)
      if (dropId && !(await dropFile(dropId))) failedDeletes.add(dropId)
      trimmed = true
    } else {
      const target = sorted.find((file) => isPresent(file) && !failedDeletes.has(file.id))
      if (!target) break
      if (!(await dropFile(target.id))) failedDeletes.add(target.id)
    }
    remaining = files.filter((file) => isPresent(file))
  }
  const droppedBytes = [...new Set(droppedIds)].reduce((sum, id) => sum + (fileById.get(id)?.size ?? 0), 0)
  const plannedFiles = filesToDelete
  return {
    kept,
    trimmed,
    droppedIds,
    droppedBytes,
    droppedFiles: droppedIds.length,
    filesToDelete,
    plannedFiles,
    plannedBytes: bytesToDelete,
    bytesToDelete,
    orphanPlan,
    blockedFiles: [...blockedFiles],
  }
}

async function exportSlaMetricsAudit(format: SlaMetricsFormat): Promise<{
  entry: Record<string, unknown>
  file: Record<string, unknown>
}> {
  const { renderSlaMetricsContent, slaMetricsSigningPayload, buildSlaMetricsExport, trimSlaMetricsChain } = await loadSlaMetricsExport()
  const status = await slaDelivery.queueStatus(20)
  return withLock(join(stores.config.home, '.locks'), 'sla-metrics-audit-chain', async () => {
    await ensureDir(slaMetricsExportsDir)
    const chainState = await readSlaMetricsChainState()
    if (chainState.error) throw new Error(`SLA_EXPORT_CHAIN_${chainState.error.toUpperCase()}`)
    let entries = [...chainState.entries]
    let trimmedStart = chainState.trimmedStart
    let trimmedAt = chainState.trimmedAt
    const last = entries[entries.length - 1]
    const index = typeof last?.index === 'number' && Number.isFinite(last.index) ? Math.max(0, Math.trunc(last.index)) + 1 : 1
    const prevHash = typeof last?.entryHash === 'string' && /^[a-f0-9]{64}$/.test(last.entryHash) ? last.entryHash : '0'.repeat(64)
    const createdAt = new Date().toISOString()
    const id = `slaexp_${createHash('sha256').update(`${createdAt}:${format}:${prevHash}`).digest('hex').slice(0, 16)}`
    const { content } = renderSlaMetricsContent(status, format)
    const contentSha256 = createHash('sha256').update(content, 'utf8').digest('hex')
    const signingPayload = slaMetricsSigningPayload({ id, createdAt, format, contentSha256, prevHash })
    const stamp = await stores.snapshots.signCanonicalPayload(signingPayload)
    const relativePath = `sla-metrics-exports/${id}.json`
    const built = buildSlaMetricsExport({
      status,
      format,
      id,
      index,
      createdAt,
      prevHash,
      stamp: { algorithm: 'Ed25519', ...stamp },
      filePath: relativePath,
    })
    const absolutePath = join(slaMetricsExportsDir, `${id}.json`)
    await writeFileAtomic(absolutePath, `${JSON.stringify(built.file, null, 2)}\n`, { mode: 0o600 })
    entries.push(built.chainEntry as unknown as Record<string, unknown>)
    const nowMs = Date.parse(createdAt)
    const trimmed = trimSlaMetricsChain(
      entries as Array<{ id: string; index: number; createdAt: string } & Record<string, unknown>>,
      nowMs,
      { maxEntries: SLA_EXPORT_CHAIN_MAX_ENTRIES, maxAgeMs: SLA_EXPORT_CHAIN_MAX_AGE_MS },
    )
    entries = trimmed.kept as Array<Record<string, unknown>>
    for (const dropped of trimmed.dropped) {
      if (/^slaexp_[a-f0-9]{16}$/.test(dropped.id)) {
        await safeExportUnlink(slaMetricsExportsDir, dropped.id)
      }
    }
    const dirPrune = await pruneSlaExportFiles(entries, nowMs)
    entries = dirPrune.kept
    const didTrim = trimmed.trimmed || dirPrune.trimmed
    if (didTrim) {
      trimmedStart = true
      trimmedAt = createdAt
    }
    const firstIndex = typeof entries[0]?.index === 'number' && Number.isInteger(entries[0].index) ? entries[0].index as number : null
    if (firstIndex !== null && firstIndex > 1) trimmedStart = true
    const persisted: Record<string, unknown> = {
      version: 1,
      entries,
      trimmedStart,
      firstIndex,
      trimmedAt,
    }
    await writeFileAtomic(slaMetricsChainFile, `${JSON.stringify(persisted)}\n`, { mode: 0o600 })
    return {
      entry: built.chainEntry as unknown as Record<string, unknown>,
      file: built.file as unknown as Record<string, unknown>,
    }
  })
}

  return { readSlaMetricsChainState, safeExportUnlink, pruneSlaExportFiles, exportSlaMetricsAudit }
}
