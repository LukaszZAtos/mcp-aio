/**
 * Quarantine for unreadable store records.
 *
 * A per-record store reads many files. One half-written or hand-edited file
 * must not disappear without a trace: the first read moves it to
 * `<home>/.quarantine/<store>/` and records it here, so every tool reply can
 * say how many records exist but cannot be read, which keys they had, and
 * where the files are. A healthy record is never touched and never moves.
 */
import { readdir, rename, stat } from 'node:fs/promises'
import { writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'

import { ensureDir } from '../lib/fsx.js'

export type CorruptReason = 'invalid JSON' | 'record does not match the schema' | 'unsupported record version' | 'file does not match the store shape'

export interface CorruptEntry {
  store: string
  key: string
  /** Original path of the record, before the move. */
  file: string
  reason: CorruptReason
  /** Absolute path of the quarantined copy. */
  quarantineFile: string
  quarantineDir: string
  at: string
}

export interface CorruptSummary {
  count: number
  keys: string[]
  firstSeenAt: string | null
  quarantineDir: string | null
  /** How to get the data back, in one sentence. */
  recover: string
  byStore: Record<string, number>
}

class CorruptionRegistry {
  private readonly entries: CorruptEntry[] = []

  add(entry: CorruptEntry): void {
    if (this.entries.some((existing) => existing.quarantineFile === entry.quarantineFile)) return
    this.entries.push(entry)
  }

  list(store?: string): CorruptEntry[] {
    return store ? this.entries.filter((entry) => entry.store === store) : [...this.entries]
  }

  reset(): void {
    this.entries.length = 0
  }
}

export const corruptionRegistry = new CorruptionRegistry()

/** Quarantine lives next to the store tree, never inside it: a scan of the store skips it. */
export function quarantineDirFor(storeDir: string, store: string): string {
  return join(dirname(resolve(storeDir)), '.quarantine', store)
}

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-')
}

async function uniquePath(dir: string, base: string): Promise<string> {
  const clean = base.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80) || 'record'
  const stamp = timestamp()
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const candidate = join(dir, `${clean}.${stamp}${attempt === 0 ? '' : `-${attempt}`}.json`)
    try {
      await stat(candidate)
    } catch {
      return candidate
    }
  }
  return join(dir, `${clean}.${stamp}-${process.pid}.json`)
}

/**
 * Moves one unreadable file into quarantine and records it. The original path
 * is free after this call, so the next write starts on a clean file instead of
 * overwriting data that a human may still recover.
 */
export async function quarantineFile(input: {
  store: string
  key: string
  file: string
  reason: CorruptReason
  quarantineDir: string
}): Promise<CorruptEntry | null> {
  await ensureDir(input.quarantineDir)
  const target = await uniquePath(input.quarantineDir, basename(input.file).replace(/\.(json|jsonl)$/i, ''))
  try {
    await rename(input.file, target)
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null
    throw error
  }
  const entry: CorruptEntry = {
    store: input.store,
    key: input.key,
    file: input.file,
    reason: input.reason,
    quarantineFile: target,
    quarantineDir: input.quarantineDir,
    at: new Date().toISOString(),
  }
  corruptionRegistry.add(entry)
  return entry
}

/**
 * Quarantines records that live inside one shared file (a JSONL ledger): the
 * damaged lines are written to a new file and the caller rewrites the source
 * with the readable lines only.
 */
export async function quarantineText(input: {
  store: string
  key: string
  content: string
  quarantineDir: string
  extension?: 'json' | 'jsonl'
  sourceFile: string
}): Promise<CorruptEntry> {
  await ensureDir(input.quarantineDir)
  const target = await uniquePath(input.quarantineDir, `${input.store}.bad`)
  const file = `${target}.${input.extension ?? 'json'}`
  await writeFile(file, input.content, 'utf8')
  const entry: CorruptEntry = {
    store: input.store,
    key: input.key,
    file: input.sourceFile,
    reason: 'invalid JSON',
    quarantineFile: file,
    quarantineDir: input.quarantineDir,
    at: new Date().toISOString(),
  }
  corruptionRegistry.add(entry)
  return entry
}

/** Reads the keys of the quarantined files of one store. */
export async function listQuarantinedFiles(quarantineDir: string): Promise<string[]> {
  const names = await readdir(quarantineDir).catch(() => [] as string[])
  return names.filter((name) => name.endsWith('.json') || name.endsWith('.jsonl')).sort()
}

export function corruptionSummary(store?: string): CorruptSummary {
  const entries = corruptionRegistry.list(store)
  const keys = Array.from(new Set(entries.map((entry) => entry.key))).sort()
  const firstSeenAt = entries.length > 0 ? entries.map((entry) => entry.at).sort()[0]! : null
  const quarantineDir = entries.length > 0 ? entries[0]!.quarantineDir : null
  const byStore: Record<string, number> = {}
  for (const entry of entries) byStore[entry.store] = (byStore[entry.store] ?? 0) + 1
  const recover =
    entries.length === 0
      ? 'No unreadable record found. Nothing to recover.'
      : `Open ${quarantineDir}, fix the JSON, then move the file back to its original path (${entries[0]!.file}). ` +
        'A memory note can also be written again with memory_set.'
  return { count: entries.length, keys, firstSeenAt, quarantineDir, recover, byStore }
}

/** One line for the startup log: how many records moved, and which keys. */
export function describeQuarantineForLog(store?: string): string {
  const summary = corruptionSummary(store)
  if (summary.count === 0) return 'record quarantine: no unreadable record found'
  const keys = summary.keys.slice(0, 20).join(', ')
  const more = summary.keys.length > 20 ? `, +${summary.keys.length - 20} more` : ''
  return `record quarantine: ${summary.count} unreadable record(s) moved to ${summary.quarantineDir} (${keys}${more})`
}

/** Decodes the base64url file name that a memory note uses, so the key stays readable. */
export function memoryKeyFromFileName(name: string): string {
  const base = name.replace(/\.json$/i, '')
  try {
    const decoded = Buffer.from(base, 'base64url').toString('utf8')
    return decoded.trim() || base
  } catch {
    return base
  }
}
