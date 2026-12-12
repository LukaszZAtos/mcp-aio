import { createHash } from 'node:crypto'

/**
 * One serialization for everything that gets hashed or signed.
 *
 * Two machines that hold the same document must produce the same bytes, or a
 * digest means nothing. Keys are sorted, `undefined` is dropped, and arrays keep
 * their order. A document written with this function reads back to the same text
 * after `JSON.parse`, which is what lets the audit bundle prove that not one byte
 * of the file changed.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null'
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  }
  const record = value as Record<string, unknown>
  return `{${Object.keys(record)
    .sort()
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(',')}}`
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex')
}
