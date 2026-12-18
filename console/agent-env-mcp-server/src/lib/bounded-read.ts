/**
 * R195: bounded file reads and streaming hashes.
 *
 * Every caller checks the file size (`stat`) before reading, so a huge or
 * sparse file fails with a controlled error and a hint instead of loading
 * the whole file into memory. `hashFileStream` keeps backups and state
 * verification on a streaming path for any file size.
 */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'

export class FileTooLargeError extends Error {
  readonly file: string
  readonly size: number
  readonly maxBytes: number

  constructor(file: string, size: number, maxBytes: number, hintEnv?: string) {
    super(
      `File "${basename(file)}" is too large to read (${size} bytes, limit ${maxBytes} bytes). Nothing was read. ` +
        (hintEnv
          ? `Increase ${hintEnv} or trim the file.`
          : 'Trim the file or raise the configured limit.'),
    )
    this.name = 'FileTooLargeError'
    this.file = file
    this.size = size
    this.maxBytes = maxBytes
  }
}

/** Reads a positive integer byte limit from an env var, with a fallback. */
export function byteLimitFromEnv(name: string, fallback: number, min = 1): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10)
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback
}

/**
 * Reads a UTF-8 text file only when its size is at or below `maxBytes`.
 * Returns `null` for a missing path or a non-file (same as `readTextFile`).
 * A file over the limit throws `FileTooLargeError` before `readFile` runs.
 */
export async function readTextFileCapped(
  filePath: string,
  maxBytes: number,
  hintEnv?: string,
): Promise<string | null> {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw new RangeError(`Invalid read limit: ${String(maxBytes)} bytes.`)
  }
  let info
  try {
    info = await stat(filePath)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT' || code === 'EISDIR' || code === 'ENOTDIR') return null
    throw error
  }
  if (!info.isFile()) return null
  if (info.size > maxBytes) {
    throw new FileTooLargeError(filePath, info.size, maxBytes, hintEnv)
  }
  const raw = await readFile(filePath, 'utf8')
  const actualBytes = Buffer.byteLength(raw, 'utf8')
  if (actualBytes > maxBytes) {
    throw new FileTooLargeError(filePath, actualBytes, maxBytes, hintEnv)
  }
  return raw
}

/**
 * Reads a file as a Buffer only when its size is at or below `maxBytes`.
 * Returns `null` for a missing path or a non-file (same as `readTextFileCapped`).
 */
export async function readBufferCapped(
  filePath: string,
  maxBytes: number,
  hintEnv?: string,
): Promise<Buffer | null> {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw new RangeError(`Invalid read limit: ${String(maxBytes)} bytes.`)
  }
  let info
  try {
    info = await stat(filePath)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT' || code === 'EISDIR' || code === 'ENOTDIR') return null
    throw error
  }
  if (!info.isFile()) return null
  if (info.size > maxBytes) {
    throw new FileTooLargeError(filePath, info.size, maxBytes, hintEnv)
  }
  const buf = await readFile(filePath)
  if (buf.byteLength > maxBytes) {
    throw new FileTooLargeError(filePath, buf.byteLength, maxBytes, hintEnv)
  }
  return buf
}

/** Streams a file through SHA-256 without loading it into memory. */
export async function hashFileStream(filePath: string): Promise<{ size: number; sha256: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const hash = createHash('sha256')
    let size = 0
    const stream = createReadStream(filePath)
    stream.on('data', (chunk: string | Buffer) => {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      size += buffer.length
      hash.update(buffer)
    })
    stream.on('error', rejectPromise)
    stream.on('end', () => resolvePromise({ size, sha256: hash.digest('hex') }))
  })
}
