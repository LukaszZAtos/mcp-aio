import { readdir, stat } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'

import { readTextFile, writeFileAtomic } from '../lib/fsx.js'

/**
 * The version of every on-disk store format. One number for the whole home:
 * a store document carries it as `schemaVersion`, or as its own `version` field
 * when the store already writes one. A home that stores a higher number was
 * written by a newer release and is refused, never rewritten.
 */
export const STORE_SCHEMA_VERSION = 1

export class SchemaTooNewError extends Error {
  readonly details: Array<{ file: string; found: number; supported: number; kind: string }>

  constructor(details: Array<{ file: string; found: number; supported: number; kind: string }>) {
    const first = details[0]!
    super(
      `Store schema ${first.found} in ${first.file} is newer than this release supports (${STORE_SCHEMA_VERSION}). ` +
        `Upgrade agent-env-mcp-server to a release that supports schema ${first.found}, or restore a backup from before the upgrade. ` +
        `Refusing to open the home: a newer release must read it. No file was changed. ` +
        details.map((detail) => `${detail.file} (v${detail.found})`).join(', '),
    )
    this.name = 'SchemaTooNewError'
    this.details = details
  }
}

export type StoreMigrationAction = 'none' | 'migrate' | 'adopt' | 'refuse' | 'skip'

export interface StoreMigrationEntry {
  /** Path relative to the home. */
  file: string
  kind: 'json' | 'jsonl' | 'skill'
  from: number | null
  to: number
  action: StoreMigrationAction
  records?: number
  skippedLines?: number
  unversioned?: number
  reason?: string
}

export interface StoreMigrationReport {
  home: string
  dryRun: boolean
  schemaVersion: number
  entries: StoreMigrationEntry[]
  migrated: number
  adopted: number
  unchanged: number
  skipped: number
  refused: number
}

export interface StoreMigrationOptions {
  dryRun?: boolean
  /** Test hook: runs before a write and may throw to simulate a crash. */
  onBeforeWrite?: (file: string) => void | Promise<void>
}

/** Directories that hold copies, binaries or user files, never store state. */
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
  'traces',
  'outcomes',
  'routing',
  'optimization',
  'golden',
  'promotions',
  'trajectories',
  'reflections',
  'budgets',
  'apps',
  'dojo',
  'packages',
])

/** Files that are not store state even at the top level of the home. */
const SKIP_FILES = new Set(['.schema.json'])

function storedVersion(document: Record<string, unknown>): number | null {
  if (typeof document.schemaVersion === 'number' && Number.isFinite(document.schemaVersion)) {
    return document.schemaVersion
  }
  if (typeof document.version === 'number' && Number.isFinite(document.version)) {
    return document.version
  }
  return null
}

/** The schema version a JSON document carries, or null when it is unversioned. */
export function documentSchemaVersion(document: unknown): number | null {
  if (!document || typeof document !== 'object' || Array.isArray(document)) return null
  return storedVersion(document as Record<string, unknown>)
}

/**
 * Store readers call this before trusting a document. A newer schema is a hard
 * error with a recovery instruction; it is never silently ignored or overwritten.
 */
export function assertKnownSchema(document: unknown, file: string): number | null {
  const found = documentSchemaVersion(document)
  if (found !== null && found > STORE_SCHEMA_VERSION) {
    throw new SchemaTooNewError([{ file, found, supported: STORE_SCHEMA_VERSION, kind: 'json' }])
  }
  return found
}

export interface SchemaManifest {
  schemaVersion: number
  updatedAt: string
  migrated: string[]
}

export async function readSchemaManifest(home: string): Promise<SchemaManifest | null> {
  const raw = await readTextFile(join(resolve(home), '.schema.json'))
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<SchemaManifest>
    if (
      typeof parsed.schemaVersion === 'number' &&
      Number.isFinite(parsed.schemaVersion) &&
      typeof parsed.updatedAt === 'string' &&
      Array.isArray(parsed.migrated)
    ) {
      return {
        schemaVersion: parsed.schemaVersion,
        updatedAt: parsed.updatedAt,
        migrated: parsed.migrated.filter((item): item is string => typeof item === 'string'),
      }
    }
  } catch {
    // A corrupt manifest is treated like no manifest.
  }
  return null
}

const skillVersionLine = /^schema_version:[ \t]*(\d+)[ \t]*$/

function skillVersions(body: string) {
  const lines = body.split(/\r?\n/)
  const versions = lines.flatMap(line => {
    const value = skillVersionLine.exec(line)
    return value ? [Number(value[1])] : []
  })
  const from = versions.length ? versions.reduce((max, value) => Math.max(max, value)) : null
  return { lines, from, count: versions.length }
}

/** Reads the schema_version of a SKILL.md frontmatter, or null when absent/unreadable. */
export function skillSchemaVersion(raw: string): number | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)
  if (!match) return null
  return skillVersions(match[1] ?? '').from
}

export function assertSkillSchemaNotNewer(raw: string, file: string): number | null {
  const found = skillSchemaVersion(raw)
  if (found !== null && found > STORE_SCHEMA_VERSION) {
    throw new SchemaTooNewError([{ file, found, supported: STORE_SCHEMA_VERSION, kind: 'skill' }])
  }
  return found
}

async function listRootJsonFiles(home: string): Promise<string[]> {
  const entries = await readdir(home, { withFileTypes: true }).catch(() => [])
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json') && !SKIP_FILES.has(entry.name))
    .map((entry) => join(home, entry.name))
    .sort()
}

async function listFilesWithSuffix(dir: string, suffix: string, depth = 1): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const out: string[] = []
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || depth <= 1) continue
      out.push(...(await listFilesWithSuffix(full, suffix, depth - 1)))
      continue
    }
    if (entry.isFile() && entry.name.endsWith(suffix)) out.push(full)
  }
  return out.sort()
}

async function listSkillFiles(home: string): Promise<string[]> {
  const skillsDir = join(home, 'skills')
  const entries = await readdir(skillsDir, { withFileTypes: true }).catch(() => [])
  const out: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const file = join(skillsDir, entry.name, 'SKILL.md')
    out.push(file)
  }
  return out.sort()
}

interface JsonPlan {
  entry: StoreMigrationEntry
  next?: Record<string, unknown>
}

interface PlanContext {
  /** When the last successful migration finished; files written after it are current. */
  manifestMs: number | null
}

async function writtenAfterManifest(filePath: string, context: PlanContext): Promise<boolean> {
  if (context.manifestMs === null) return false
  const info = await stat(filePath).catch(() => null)
  return Boolean(info && info.mtimeMs > context.manifestMs)
}

/** Plans one JSON document: adopt a legacy document, accept a current one, refuse a newer one. */
async function planJsonDocument(home: string, filePath: string, raw: string, context: PlanContext): Promise<JsonPlan> {
  const file = relative(home, filePath) || filePath
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {
      entry: { file, kind: 'json', from: null, to: STORE_SCHEMA_VERSION, action: 'skip', reason: 'not valid JSON; left untouched' },
    }
  }
  if (Array.isArray(parsed) || parsed === null || typeof parsed !== 'object') {
    return {
      entry: {
        file,
        kind: 'json',
        from: null,
        to: STORE_SCHEMA_VERSION,
        action: 'skip',
        reason: 'document is not a JSON object; left untouched',
      },
    }
  }
  const document = parsed as Record<string, unknown>
  const from = storedVersion(document)
  if (from === null) {
    if (await writtenAfterManifest(filePath, context)) {
      // Written after this home was migrated, so it already follows the current
      // format even though its writer did not stamp a version.
      return {
        entry: {
          file,
          kind: 'json',
          from: null,
          to: STORE_SCHEMA_VERSION,
          action: 'none',
          reason: 'written after the last migration',
        },
      }
    }
    // A document from a release before store versions: keep every field and
    // record the version next to it.
    return {
      entry: { file, kind: 'json', from: null, to: STORE_SCHEMA_VERSION, action: 'adopt' },
      next: { schemaVersion: STORE_SCHEMA_VERSION, ...document },
    }
  }
  if (from > STORE_SCHEMA_VERSION) {
    return {
      entry: { file, kind: 'json', from, to: STORE_SCHEMA_VERSION, action: 'refuse', reason: 'written by a newer release' },
    }
  }
  if (from < STORE_SCHEMA_VERSION) {
    return {
      entry: { file, kind: 'json', from, to: STORE_SCHEMA_VERSION, action: 'migrate', reason: 'older schema' },
      next: {
        ...document,
        ...(typeof document.version === 'number' ? { version: STORE_SCHEMA_VERSION } : {}),
        schemaVersion: STORE_SCHEMA_VERSION,
      },
    }
  }
  return { entry: { file, kind: 'json', from, to: STORE_SCHEMA_VERSION, action: 'none' } }
}

interface JsonlPlan {
  entry: StoreMigrationEntry
}

/**
 * JSONL stores are append-only, so the migration reads and checks them but never
 * rewrites a line. A record from a newer release refuses the home; a damaged
 * line is counted and left for the reader, which already skips it.
 */
function planJsonlDocument(home: string, filePath: string, raw: string): JsonlPlan {
  const file = relative(home, filePath) || filePath
  const lines = raw.split('\n').filter((line) => line.trim().length > 0)
  let skippedLines = 0
  let unversioned = 0
  let highest = 0
  for (const line of lines) {
    let record: unknown
    try {
      record = JSON.parse(line)
    } catch {
      skippedLines += 1
      continue
    }
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      unversioned += 1
      continue
    }
    const from = storedVersion(record as Record<string, unknown>)
    if (from === null) {
      unversioned += 1
      continue
    }
    highest = Math.max(highest, from)
  }
  const base = { file, kind: 'jsonl' as const, from: highest > 0 ? highest : null, to: STORE_SCHEMA_VERSION, records: lines.length, skippedLines, unversioned }
  if (highest > STORE_SCHEMA_VERSION) {
    return { entry: { ...base, action: 'refuse', reason: 'a record was written by a newer release' } }
  }
  return { entry: { ...base, action: 'none' } }
}

interface SkillPlan {
  entry: StoreMigrationEntry
  next?: string
}

/** A skill keeps its schema version in the SKILL.md frontmatter. */
async function planSkillDocument(home: string, filePath: string, raw: string, context: PlanContext): Promise<SkillPlan> {
  const file = relative(home, filePath) || filePath
  const match = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n[\s\S]*)?$/.exec(raw)
  if (!match) {
    return {
      entry: { file, kind: 'skill', from: null, to: STORE_SCHEMA_VERSION, action: 'skip', reason: 'no frontmatter; left untouched' },
    }
  }
  const body = match[1] ?? ''
  const rest = match[2] ?? ''
  // Older migrations could emit the key twice. Check every occurrence
  // before repairing duplicates so a newer schema cannot be hidden.
  const newline = raw.startsWith('---\r\n') ? '\r\n' : '\n'
  const { lines, from, count } = skillVersions(body)
  if (from !== null) {
    if (from > STORE_SCHEMA_VERSION) {
      return {
        entry: { file, kind: 'skill', from, to: STORE_SCHEMA_VERSION, action: 'refuse', reason: 'written by a newer release' },
      }
    }
    if (from < STORE_SCHEMA_VERSION || count > 1) {
      let replaced = false
      const updated = lines.flatMap(line => {
        if (!skillVersionLine.test(line)) return [line]
        if (replaced) return []
        replaced = true
        return [`schema_version: ${STORE_SCHEMA_VERSION}`]
      })
      return {
        entry: { file, kind: 'skill', from, to: STORE_SCHEMA_VERSION, action: 'migrate', reason: count > 1 ? 'duplicate schema version' : 'older schema' },
        next: ['---', ...updated, '---'].join(newline) + rest,
      }
    }
    return { entry: { file, kind: 'skill', from, to: STORE_SCHEMA_VERSION, action: 'none' } }
  }
  if (await writtenAfterManifest(filePath, context)) {
    return {
      entry: {
        file,
        kind: 'skill',
        from: null,
        to: STORE_SCHEMA_VERSION,
        action: 'none',
        reason: 'written after the last migration',
      },
    }
  }
  return {
    entry: { file, kind: 'skill', from: null, to: STORE_SCHEMA_VERSION, action: 'adopt' },
    next: `---\nschema_version: ${STORE_SCHEMA_VERSION}\n${body}\n---${rest}`,
  }
}

/**
 * Reads every store in the home and returns what a migration would do. Nothing
 * is written here, so `--migrate --dry-run` and the real run agree by design.
 */
async function planAgentHome(home: string, dryRun: boolean): Promise<{ report: StoreMigrationReport; writes: Array<{ file: string; next: string }> }> {
  const entries: StoreMigrationEntry[] = []
  const writes: Array<{ file: string; next: string }> = []
  const manifest = await readTextFile(join(home, '.schema.json'))
  let manifestMs: number | null = null
  if (manifest) {
    try {
      const parsed = JSON.parse(manifest) as { updatedAt?: unknown }
      if (typeof parsed.updatedAt === 'string') {
        const parsedMs = Date.parse(parsed.updatedAt)
        if (Number.isFinite(parsedMs)) manifestMs = parsedMs
      }
    } catch {
      manifestMs = null
    }
  }
  const context: PlanContext = { manifestMs }

  const jsonFiles = [...(await listRootJsonFiles(home))]
  for (const dir of ['memory', 'handovers', 'golden', 'events']) {
    jsonFiles.push(...(await listFilesWithSuffix(join(home, dir), '.json', 2)))
  }
  for (const filePath of jsonFiles.sort()) {
    const raw = await readTextFile(filePath)
    if (raw === null) continue
    const plan = await planJsonDocument(home, filePath, raw, context)
    entries.push(plan.entry)
    if (plan.next) writes.push({ file: filePath, next: `${JSON.stringify(plan.next, null, 2)}\n` })
  }

  const jsonlFiles: string[] = []
  for (const dir of ['traces', 'outcomes', 'routing', 'optimization', 'golden', 'promotions', 'trajectories', 'reflections', 'events']) {
    jsonlFiles.push(...(await listFilesWithSuffix(join(home, dir), '.jsonl', 2)))
  }
  for (const filePath of jsonlFiles.sort()) {
    const raw = await readTextFile(filePath)
    if (raw === null) continue
    entries.push(planJsonlDocument(home, filePath, raw).entry)
  }

  // Bound simultaneous reads and retain deterministic migration order.
  const skills = await listSkillFiles(home)
  const batchSize = 4
  for (let i = 0; i < skills.length; i += batchSize) {
    const batch = await Promise.all(skills.slice(i, i + batchSize).map(async filePath => {
      const raw = await readTextFile(filePath)
      return raw === null ? null : { filePath, plan: await planSkillDocument(home, filePath, raw, context) }
    }))
    for (const item of batch) {
      if (!item) continue
      entries.push(item.plan.entry)
      if (item.plan.next) writes.push({ file: item.filePath, next: item.plan.next })
    }
  }

  const refused = entries.filter((entry) => entry.action === 'refuse')
  const report: StoreMigrationReport = {
    home,
    dryRun,
    schemaVersion: STORE_SCHEMA_VERSION,
    entries,
    migrated: entries.filter((entry) => entry.action === 'migrate').length,
    adopted: entries.filter((entry) => entry.action === 'adopt').length,
    unchanged: entries.filter((entry) => entry.action === 'none').length,
    skipped: entries.filter((entry) => entry.action === 'skip').length,
    refused: refused.length,
  }
  return { report, writes }
}

/** Read-only view of every store: versions, actions and pending migrations. Never writes. */
export async function inspectAgentHome(home: string): Promise<StoreMigrationReport> {
  const target = resolve(home)
  const { report } = await planAgentHome(target, true)
  return report
}

/**
 * Opens a home for a new release.
 *
 * - A store without a version gets `schemaVersion: 1` and keeps every field.
 * - A store with an older version is moved forward in one atomic write per file.
 * - A store or JSONL record from a newer release refuses the whole home before
 *   a single byte is written, so the old state is still readable by the release
 *   that wrote it.
 * - Running it again writes nothing.
 */
export async function migrateAgentHome(home: string, options: StoreMigrationOptions = {}): Promise<StoreMigrationReport> {
  const target = resolve(home)
  const dryRun = options.dryRun === true
  const { report, writes } = await planAgentHome(target, dryRun)

  if (report.refused > 0) {
    const details = report.entries
      .filter((entry) => entry.action === 'refuse')
      .map((entry) => ({ file: entry.file, found: entry.from ?? -1, supported: STORE_SCHEMA_VERSION, kind: entry.kind }))
    throw new SchemaTooNewError(details)
  }
  if (dryRun) return report

  for (const write of writes) {
    await options.onBeforeWrite?.(write.file)
    await writeFileAtomic(write.file, write.next)
  }

  if (writes.length > 0) {
    const manifest = {
      schemaVersion: STORE_SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
      migrated: writes.map((write) => relative(target, write.file)),
    }
    await writeFileAtomic(join(target, '.schema.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  }

  return report
}

/** Short human summary for the CLI and the startup log. */
export function describeMigrationReport(report: StoreMigrationReport): string {
  const prefix = report.dryRun ? 'Store migration (dry run)' : 'Store migration'
  if (report.entries.length === 0) return `${prefix}: no stores found in ${report.home}`
  return (
    `${prefix}: schema v${report.schemaVersion}, ${report.entries.length} store file(s) — ` +
    `${report.adopted} adopted, ${report.migrated} migrated, ${report.unchanged} already current, ${report.skipped} skipped`
  )
}
