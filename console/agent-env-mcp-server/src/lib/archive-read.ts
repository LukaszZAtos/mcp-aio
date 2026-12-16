/**
 * R11 capability gaps: local archive inspection without extracting to disk
 * and without extra packages. ZIP uses the built-in zlib for deflate; tar is
 * parsed by its 512-byte header blocks; gzip uses node:zlib.
 */
import { gunzipSync, inflateRawSync } from 'node:zlib'

export interface ZipEntry {
  name: string
  size: number
  compressedSize: number
  isDirectory: boolean
  method: number
  localOffset: number
  dataStart: number
}

export interface ArchiveEntry {
  name: string
  size: number
  compressedSize: number | null
  isDirectory: boolean
}

export type ArchiveFormat = 'zip' | 'tar' | 'tar.gz' | 'gz'

export function readZipEntries(buffer: Buffer): ZipEntry[] {
  if (buffer.length < 22 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('Not a ZIP archive (missing local file signature).')
  }
  let eocd = -1
  const min = Math.max(0, buffer.length - 65_557)
  for (let i = buffer.length - 22; i >= min; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Not a ZIP archive (missing end of central directory).')
  const totalEntries = buffer.readUInt16LE(eocd + 10)
  const directoryOffset = buffer.readUInt32LE(eocd + 16)
  if (totalEntries === 0xffff || directoryOffset === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported by archive_read.')
  }
  const entries: ZipEntry[] = []
  let cursor = directoryOffset
  for (let index = 0; index < totalEntries; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Damaged ZIP central directory.')
    }
    const method = buffer.readUInt16LE(cursor + 10)
    const compressedSize = buffer.readUInt32LE(cursor + 20)
    const size = buffer.readUInt32LE(cursor + 24)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    const localOffset = buffer.readUInt32LE(cursor + 42)
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8')
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Damaged ZIP local header for "${name}".`)
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    entries.push({
      name,
      size,
      compressedSize,
      isDirectory: name.endsWith('/') || size === 0 && name.endsWith('\\'),
      method,
      localOffset,
      dataStart,
    })
    cursor += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

export function readZipEntryData(buffer: Buffer, entry: ZipEntry, maxOutputBytes: number): Buffer {
  const raw = buffer.subarray(entry.dataStart, entry.dataStart + entry.compressedSize)
  if (entry.method === 0) return raw.subarray(0, maxOutputBytes)
  if (entry.method === 8) {
    try {
      return inflateRawSync(raw, { maxOutputLength: Math.max(1, maxOutputBytes) })
    } catch (error) {
      if (error instanceof RangeError || (error as NodeJS.ErrnoException)?.code === 'ERR_BUFFER_TOO_LARGE') {
        throw new Error(`Entry "${entry.name}" exceeds the read limit of ${maxOutputBytes} bytes.`)
      }
      throw new Error(`Could not inflate ZIP entry "${entry.name}": ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  throw new Error(`ZIP entry "${entry.name}" uses unsupported compression method ${entry.method}; only stored (0) and deflate (8) are supported.`)
}

export function readTarEntries(buffer: Buffer): { entries: ArchiveEntry[]; data: Map<string, Buffer> } {
  const entries: ArchiveEntry[] = []
  const data = new Map<string, Buffer>()
  let offset = 0
  let longName: string | null = null
  let remaining = buffer
  if (buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b) {
    const unzipped = gunzipSync(buffer, { maxOutputLength: 64 * 1024 * 1024 })
    remaining = Buffer.from(unzipped)
  }
  while (offset + 512 <= remaining.length) {
    const header = remaining.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break
    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '')
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '')
    const sizeText = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim()
    const size = Number.parseInt(sizeText || '0', 8)
    const typeFlag = String.fromCharCode(header[156] || 48)
    const name = longName ?? (prefix ? `${prefix}/${rawName}` : rawName)
    longName = null
    if (!Number.isFinite(size) || size < 0) throw new Error('Damaged tar header size.')
    const dataStart = offset + 512
    if (typeFlag === 'L') {
      longName = remaining.subarray(dataStart, dataStart + size).toString('utf8').replace(/\0+$/, '')
    } else if (typeFlag === '0' || typeFlag === '\0' || typeFlag === '5') {
      const isDirectory = typeFlag === '5' || name.endsWith('/')
      const entry: ArchiveEntry = { name, size, compressedSize: null, isDirectory }
      entries.push(entry)
      if (!isDirectory) data.set(name, remaining.subarray(dataStart, dataStart + size))
    }
    offset = dataStart + Math.ceil(size / 512) * 512
  }
  return { entries, data }
}

export function detectArchiveFormat(path: string, buffer: Buffer): ArchiveFormat {
  const lower = path.toLowerCase()
  if (lower.endsWith('.zip')) return 'zip'
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return 'tar.gz'
  if (lower.endsWith('.tar')) return 'tar'
  if (lower.endsWith('.gz')) return 'gz'
  if (buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50) return 'zip'
  if (buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b) return 'gz'
  throw new Error(`Unsupported archive "${path}". Supported formats: .zip, .tar, .tar.gz, .tgz, .gz.`)
}

export interface ArchiveReadResult {
  format: ArchiveFormat
  path: string
  count: number
  totalUncompressedBytes: number
  entries: ArchiveEntry[]
  truncated: boolean
  entry: { name: string; size: number; isDirectory: boolean } | null
  content: string | null
  encoding: 'utf8' | 'base64' | null
  bytes: number
  warnings: string[]
}

export function readArchive(
  path: string,
  buffer: Buffer,
  options: { entry?: string; maxBytes?: number; maxEntries?: number } = {},
): ArchiveReadResult {
  const format = detectArchiveFormat(path, buffer)
  const maxBytes = Math.max(1, Math.min(options.maxBytes ?? 200_000, 2_000_000))
  const maxEntries = Math.max(1, Math.min(options.maxEntries ?? 500, 5000))
  const warnings: string[] = []
  let entries: ArchiveEntry[]
  let single: Buffer | null = null
  let zipBuffer: Buffer | null = null
  let tarData: Map<string, Buffer> | null = null
  let zipEntries: ZipEntry[] | null = null

  if (format === 'zip') {
    zipBuffer = buffer
    zipEntries = readZipEntries(buffer)
    entries = zipEntries.map((entry) => ({
      name: entry.name,
      size: entry.size,
      compressedSize: entry.compressedSize,
      isDirectory: entry.isDirectory,
    }))
  } else if (format === 'gz') {
    single = Buffer.from(gunzipSync(buffer, { maxOutputLength: maxBytes + 1 }))
    const name = path.split('/').pop()?.replace(/\.gz$/i, '') || 'content'
    entries = [{ name, size: single.length, compressedSize: buffer.length, isDirectory: false }]
  } else {
    const parsed = readTarEntries(buffer)
    entries = parsed.entries
    tarData = parsed.data
  }
  const totalUncompressedBytes = entries.reduce((sum, entry) => sum + entry.size, 0)
  const truncated = entries.length > maxEntries
  const shown = entries.slice(0, maxEntries)

  let selected: { name: string; size: number; isDirectory: boolean } | null = null
  let content: string | null = null
  let encoding: 'utf8' | 'base64' | null = null
  let bytes = 0

  if (options.entry !== undefined) {
    const wanted = options.entry
    const plain = entries.find((entry) => entry.name === wanted || entry.name === `./${wanted}`)
    if (!plain) {
      throw new Error(`Entry "${wanted}" was not found in "${path}". Use archive_read without entry to list entries.`)
    }
    if (plain.isDirectory) throw new Error(`Entry "${wanted}" is a directory, not a file.`)
    selected = { name: plain.name, size: plain.size, isDirectory: false }
    let raw: Buffer
    if (format === 'zip' && zipBuffer && zipEntries) {
      const zipEntry = zipEntries.find((entry) => entry.name === plain.name)
      if (!zipEntry) throw new Error(`Entry "${wanted}" disappeared while reading.`)
      raw = readZipEntryData(zipBuffer, zipEntry, maxBytes + 1)
    } else if (format === 'gz' && single) {
      raw = single.subarray(0, maxBytes + 1)
    } else if (tarData) {
      const found = tarData.get(plain.name) ?? tarData.get(`./${plain.name}`)
      if (!found) throw new Error(`Could not read entry "${wanted}".`)
      raw = found.subarray(0, maxBytes + 1)
    } else {
      throw new Error(`Could not read entry "${wanted}".`)
    }
    if (raw.length > maxBytes) {
      warnings.push(`Entry "${plain.name}" was cut at ${maxBytes} bytes.`)
      raw = raw.subarray(0, maxBytes)
    }
    bytes = raw.length
    const text = raw.toString('utf8')
    const binary = text.includes('\uFFFD') || raw.includes(0)
    if (binary) {
      content = raw.toString('base64')
      encoding = 'base64'
    } else {
      content = text
      encoding = 'utf8'
    }
  }

  return {
    format,
    path,
    count: entries.length,
    totalUncompressedBytes,
    entries: shown,
    truncated,
    entry: selected,
    content,
    encoding,
    bytes,
    warnings,
  }
}
