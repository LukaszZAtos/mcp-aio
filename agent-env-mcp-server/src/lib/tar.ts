/**
 * A small ustar writer and reader, enough for one archive of regular files.
 *
 * The package has no dependencies on purpose, and an export is the one place a
 * tarball is worth it: `tar -xzf` on the user's machine has to open what
 * `memory_export` wrote. GNU tar reads this output (the smoke suite proves it),
 * and the reader here accepts what this writer produces, with the header
 * checksum verified so a truncated or edited archive fails loudly.
 */

export interface TarEntry {
  name: string
  data: Buffer
  mode?: number
}

const BLOCK = 512

function writeOctal(header: Buffer, offset: number, length: number, value: number): void {
  header.write(value.toString(8).padStart(length - 1, '0') + '\0', offset, length, 'ascii')
}

function readString(header: Buffer, offset: number, length: number): string {
  const slice = header.subarray(offset, offset + length)
  const end = slice.indexOf(0)
  return slice.subarray(0, end === -1 ? length : end).toString('utf8')
}

function readOctal(header: Buffer, offset: number, length: number): number {
  const text = readString(header, offset, length).trim()
  if (text === '') return 0
  const value = Number.parseInt(text, 8)
  if (!Number.isFinite(value) || value < 0) throw new Error(`tar: unreadable size field "${text}"`)
  return value
}

/** A name longer than 100 bytes goes in the ustar prefix field, split at a slash. */
function splitName(name: string): { name: string; prefix: string } {
  if (Buffer.byteLength(name, 'utf8') <= 100) return { name, prefix: '' }
  const parts = name.split('/')
  for (let index = parts.length - 1; index > 0; index -= 1) {
    const prefix = parts.slice(0, index).join('/')
    const rest = parts.slice(index).join('/')
    if (Buffer.byteLength(rest, 'utf8') <= 100 && Buffer.byteLength(prefix, 'utf8') <= 155) {
      return { name: rest, prefix }
    }
  }
  throw new Error(`tar: the path "${name}" is too long for a ustar header`)
}

export function packTar(entries: TarEntry[]): Buffer {
  const blocks: Buffer[] = []
  for (const entry of entries) {
    const data = entry.data
    const header = Buffer.alloc(BLOCK, 0)
    const { name, prefix } = splitName(entry.name)
    header.write(name, 0, 100, 'utf8')
    writeOctal(header, 100, 8, entry.mode ?? 0o644)
    writeOctal(header, 108, 8, 0) // uid
    writeOctal(header, 116, 8, 0) // gid
    writeOctal(header, 124, 12, data.length)
    writeOctal(header, 136, 12, 0) // mtime: an export is reproducible
    header.write('        ', 148, 'ascii') // checksum computed over spaces
    header.write('0', 156, 'ascii') // regular file
    header.write('ustar\0', 257, 'ascii')
    header.write('00', 263, 'ascii')
    if (prefix) header.write(prefix, 345, 155, 'utf8')

    let sum = 0
    for (const byte of header) sum += byte
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii')

    blocks.push(header, data)
    const padding = (BLOCK - (data.length % BLOCK)) % BLOCK
    if (padding > 0) blocks.push(Buffer.alloc(padding, 0))
  }
  // Two zero blocks end an archive.
  blocks.push(Buffer.alloc(BLOCK * 2, 0))
  return Buffer.concat(blocks)
}

export function unpackTar(buffer: Buffer): TarEntry[] {
  const entries: TarEntry[] = []
  let offset = 0
  while (offset + BLOCK <= buffer.length) {
    const header = buffer.subarray(offset, offset + BLOCK)
    if (header.every((byte) => byte === 0)) break

    const stored = readOctal(header, 148, 8)
    const copy = Buffer.from(header)
    copy.write('        ', 148, 'ascii')
    let sum = 0
    for (const byte of copy) sum += byte
    if (sum !== stored) throw new Error('tar: header checksum mismatch; the archive is truncated or was edited')

    const size = readOctal(header, 124, 12)
    const type = String.fromCharCode(header[156] ?? 0)
    const prefix = readString(header, 345, 155)
    const name = prefix ? `${prefix}/${readString(header, 0, 100)}` : readString(header, 0, 100)
    offset += BLOCK
    if (offset + size > buffer.length) throw new Error(`tar: "${name}" claims ${size} bytes but the archive ends first`)
    const data = Buffer.from(buffer.subarray(offset, offset + size))
    offset += size + ((BLOCK - (size % BLOCK)) % BLOCK)
    if (type === '0' || type === '\0') entries.push({ name, data })
  }
  return entries
}
