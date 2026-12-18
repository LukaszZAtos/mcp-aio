/**
 * Shared reader for whole-file JSON stores (tokens.json, agents.json, ...).
 *
 * A missing file keeps the old behaviour: the caller starts with an empty
 * store. A file that exists but cannot be parsed is never read as empty and
 * never overwritten: the first failed read copies it next to the original as
 * `<name>.corrupt-<timestamp>` (mode 0600), records it in the shared
 * quarantine registry and throws a readable error. The copy holds no data
 * that was not already in the file, and the error/log name the file but never
 * print its content.
 */
import { chmod, copyFile, stat } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'

import { corruptionRegistry, type CorruptReason } from '../store/quarantine.js'
import { readTextFile } from './fsx.js'

export class CorruptStateFileError extends Error {
  readonly store: string
  readonly file: string
  readonly quarantineFile: string

  constructor(store: string, file: string, quarantineFile: string, reason: CorruptReason) {
    super(
      `State file "${basename(file)}" is corrupt (${reason}). A copy was kept at "${quarantineFile}". ` +
        'Nothing was overwritten. Fix the JSON and move it back, or restore the file with "state import".',
    )
    this.name = 'CorruptStateFileError'
    this.store = store
    this.file = file
    this.quarantineFile = quarantineFile
  }
}

/** R171: read getters throw the stored corrupt-file error instead of serving cached defaults. */
export function assertStateReadable(corruptError: Error | null): void {
  if (corruptError) throw corruptError
}

interface QuarantineMemo {
  mtimeMs: number
  size: number
  quarantineFile: string
}

const memo = new Map<string, QuarantineMemo>()

function quarantineTimestamp(now = Date.now()): string {
  return new Date(now).toISOString().replace(/[:.]/g, '-')
}

async function uniqueQuarantinePath(file: string): Promise<string> {
  const base = `${file}.corrupt-${quarantineTimestamp()}`
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${attempt}`
    try {
      await stat(candidate)
    } catch {
      return candidate
    }
  }
  return `${base}-${process.pid}`
}

async function quarantineCorruptFile(
  file: string,
  store: string,
  reason: CorruptReason,
): Promise<{ quarantineFile: string; error: CorruptStateFileError }> {
  const abs = resolve(file)
  const info = await stat(abs).catch(() => null)
  const previous = memo.get(abs)
  if (previous && info && previous.mtimeMs === info.mtimeMs && previous.size === info.size) {
    return {
      quarantineFile: previous.quarantineFile,
      error: new CorruptStateFileError(store, abs, previous.quarantineFile, reason),
    }
  }
  const target = await uniqueQuarantinePath(abs)
  await copyFile(abs, target)
  await chmod(target, 0o600)
  memo.set(abs, {
    mtimeMs: info?.mtimeMs ?? 0,
    size: info?.size ?? 0,
    quarantineFile: target,
  })
  corruptionRegistry.add({
    store,
    key: basename(abs),
    file: abs,
    reason,
    quarantineFile: target,
    quarantineDir: dirname(abs),
    at: new Date().toISOString(),
  })
  process.stderr.write(
    `[agent-env-mcp] corrupt state file quarantined: store=${store} file=${basename(abs)} copy=${basename(target)}\n`,
  )
  return { quarantineFile: target, error: new CorruptStateFileError(store, abs, target, reason) }
}

export type JsonStateValidator = (value: unknown) => boolean

export interface JsonStateOptions {
  store: string
  requireObject?: boolean
  /** Rejects a parsed value that does not have the store shape (wrong root type or fields). */
  validate?: JsonStateValidator
}

export type JsonStateRead =
  | { ok: true; missing: boolean; value: unknown }
  | { ok: false; corrupt: true; error: CorruptStateFileError; quarantineFile: string }

export async function readJsonStateFile(file: string, options: JsonStateOptions): Promise<JsonStateRead> {
  const raw = await readTextFile(file)
  if (raw === null) return { ok: true, missing: true, value: null }
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    const { quarantineFile, error } = await quarantineCorruptFile(file, options.store, 'invalid JSON')
    return { ok: false, corrupt: true, error, quarantineFile }
  }
  if (options.requireObject && (value === null || typeof value !== 'object' || Array.isArray(value))) {
    const { quarantineFile, error } = await quarantineCorruptFile(file, options.store, 'file does not match the store shape')
    return { ok: false, corrupt: true, error, quarantineFile }
  }
  if (options.validate && !options.validate(value)) {
    const { quarantineFile, error } = await quarantineCorruptFile(file, options.store, 'file does not match the store shape')
    return { ok: false, corrupt: true, error, quarantineFile }
  }
  return { ok: true, missing: false, value }
}
