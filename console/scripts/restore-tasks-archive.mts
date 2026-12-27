#!/usr/bin/env node
/**
 * R537: read archived observability tasks with time-range and owner filters and
 * optionally restore them into an active task store.
 *
 *   npm run restore:tasks-archive -- [--dir <archive-dir>] [--from <iso|ms>] [--to <iso|ms>] [--owner <tokenId>] [--limit <n>] [--offset <n>] [--json]
 *   npm run restore:tasks-archive -- --restore <observability-tasks.json> [--dry-run] [--refresh-updated-at] [filters...]
 *
 * Exit codes: 0 success, 2 usage, range or I/O error.
 */
import { resolve } from 'node:path'
import { readTaskArchiveEntries, TaskArchiveIntegrityError } from '../agent-env-mcp-server/src/lib/task-archive.js'
import { ObservabilityTaskStore } from '../agent-env-mcp-server/src/store/observability-tasks.js'

const USAGE = 'Usage: npm run restore:tasks-archive -- [--dir <archive-dir>] [--from <iso|ms>] [--to <iso|ms>] [--owner <tokenId>] [--limit <n>] [--offset <n>] [--json] [--restore <tasks.json>] [--dry-run] [--refresh-updated-at]'

function usage(message?: string): never {
  if (message) console.error(`restore:tasks-archive: ${message}`)
  console.error(USAGE)
  process.exit(2)
}

function parseTime(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (/^\d+$/.test(trimmed)) return Number(trimmed)
  const ms = Date.parse(trimmed)
  return Number.isFinite(ms) ? ms : null
}

const args = process.argv.slice(2)
let archiveDir = ''
let fromRaw = ''
let toRaw = ''
let owner = ''
let limitRaw = ''
let offsetRaw = ''
let restoreTarget = ''
let dryRun = false
let refreshUpdatedAt = false
let jsonOutput = false
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]!
  if (arg === '--help' || arg === '-h') {
    console.log(USAGE)
    process.exit(0)
  }
  if (arg === '--json') { jsonOutput = true; continue }
  if (arg === '--dry-run') { dryRun = true; continue }
  if (arg === '--refresh-updated-at') { refreshUpdatedAt = true; continue }
  if (arg === '--dir' || arg === '--from' || arg === '--to' || arg === '--owner' || arg === '--limit' || arg === '--offset' || arg === '--restore') {
    const value = args[i + 1]
    if (!value || value.startsWith('--')) usage(`missing value for ${arg}`)
    if (arg === '--dir') archiveDir = value
    else if (arg === '--from') fromRaw = value
    else if (arg === '--to') toRaw = value
    else if (arg === '--owner') owner = value
    else if (arg === '--limit') limitRaw = value
    else if (arg === '--offset') offsetRaw = value
    else restoreTarget = value
    i += 1
    continue
  }
  usage(`unknown argument: ${arg}`)
}

const envHome = process.env.AGENT_ENV_HOME?.trim()
const workspaceDir = resolve(process.env.AGENT_ENV_WORKSPACE_DIR?.trim() || process.cwd())
const home = envHome ? resolve(envHome) : resolve(workspaceDir, '.agent-env')
const dir = archiveDir ? resolve(archiveDir) : resolve(home, 'observability-tasks-archive')
const fromMs = fromRaw ? parseTime(fromRaw) : null
const toMs = toRaw ? parseTime(toRaw) : null
if (fromRaw && fromMs === null) usage('invalid --from timestamp')
if (toRaw && toMs === null) usage('invalid --to timestamp')
if (fromMs !== null && toMs !== null && fromMs > toMs) usage('--from must not be after --to')
if (limitRaw && !/^[1-9]\d*$/.test(limitRaw)) usage('--limit must be a positive integer')
if (offsetRaw && !/^\d+$/.test(offsetRaw)) usage('--offset must be a non-negative integer')
const limit = limitRaw ? Number(limitRaw) : 500
const offset = offsetRaw ? Number(offsetRaw) : 0
if (limit < 1 || limit > 500) usage('--limit must be between 1 and 500')

try {
  const result = await readTaskArchiveEntries(dir, {
    fromMs,
    toMs,
    ownerTokenId: owner.trim() || null,
    limit,
    offset,
  })
  let restore: Awaited<ReturnType<ObservabilityTaskStore['restoreArchived']>> | null = null
  let targetFile: string | null = null
  if (restoreTarget) {
    targetFile = resolve(restoreTarget)
    const store = new ObservabilityTaskStore(targetFile)
    restore = await store.restoreArchived(result.entries.map((entry) => entry.task), {
      dryRun,
      refreshUpdatedAt,
    })
  }
  const output = {
    ok: true,
    generatedAt: new Date().toISOString(),
    dir,
    filters: {
      from: fromMs === null ? null : new Date(fromMs).toISOString(),
      to: toMs === null ? null : new Date(toMs).toISOString(),
      owner: owner.trim() || null,
      limit,
      offset,
    },
    matched: result.matched,
    filesScanned: result.filesScanned,
    skippedInvalid: result.skippedInvalid,
    manifestPresent: result.manifestPresent,
    integrity: result.integrity,
    entries: result.entries,
    ...(restore ? { restore: { targetFile, refreshUpdatedAt, ...restore } } : {}),
  }
  if (jsonOutput) {
    console.log(JSON.stringify(output, null, 2))
  } else {
    console.log(`archive: ${dir} (files=${result.filesScanned}, matched=${result.matched}, returned=${result.entries.length}, invalid=${result.skippedInvalid}, manifest=${result.manifestPresent ? 'ok' : 'legacy'})`)
    for (const entry of result.entries) {
      const task = entry.task
      console.log(`task: ${String(task.id ?? '?')} owner=${String(task.ownerTokenId ?? 'unattributed')} status=${String(task.status ?? '?')} updatedAt=${String(task.updatedAt ?? '?')} file=${entry.archiveFile}`)
    }
    if (restore) {
      console.log(`restore: ${restore.dryRun ? 'dry-run' : 'applied'} restored=${restore.restored} existing=${restore.skippedExisting} invalid=${restore.skippedInvalid}${targetFile ? ` target=${targetFile}` : ''}`)
    }
    console.log('OK')
  }
} catch (error) {
  if (error instanceof TaskArchiveIntegrityError) {
    console.error(`restore:tasks-archive: ${error.code}: ${error.message}`)
    if (error.codes.length > 0) console.error(`codes: ${error.codes.join(', ')}`)
    for (const issue of error.issues) {
      console.error(`  - ${issue.code}: ${issue.reason}: ${issue.file}${issue.detail ? ` (${issue.detail})` : ''}`)
    }
    process.exit(2)
  }
  console.error(`restore:tasks-archive: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}
