/**
 * R473: text reads must never split a UTF-8 character or a surrogate pair.
 * Offsets and limits are measured in JavaScript code units, so slices that cut
 * between a high and low surrogate are adjusted to the nearest code point.
 */
export function safeSlice(text: string, start: number, end = text.length): string {
  const length = text.length
  let from = Math.max(0, Math.min(length, Number.isFinite(start) ? Math.trunc(start) : 0))
  let to = Math.max(from, Math.min(length, Number.isFinite(end) ? Math.trunc(end) : length))
  if (from > 0 && from < length && isLow(text.charCodeAt(from)) && isHigh(text.charCodeAt(from - 1))) {
    from += 1
  }
  if (to > from && to < length && isLow(text.charCodeAt(to)) && isHigh(text.charCodeAt(to - 1))) {
    to -= 1
  }
  return text.slice(from, to)
}

export function safeHead(text: string, maxChars: number): string {
  if (maxChars <= 0) return ''
  if (text.length <= maxChars) return text
  return safeSlice(text, 0, maxChars)
}

export function safeTail(text: string, maxChars: number): string {
  if (maxChars <= 0) return ''
  if (text.length <= maxChars) return text
  return safeSlice(text, text.length - maxChars, text.length)
}

export function isHigh(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff
}

export function isLow(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff
}

/**
 * Decode at most maxBytes of a UTF-8 buffer without cutting a code point in
 * half. When the cap lands inside a multibyte sequence, the incomplete tail is
 * left out and the caller can report both the real size and the cap.
 */
export function decodeUtf8Capped(
  buffer: Uint8Array,
  maxBytes: number,
): { text: string; truncated: boolean; returnedBytes: number; totalBytes: number } {
  const totalBytes = buffer.byteLength
  let end = Math.max(0, Math.min(totalBytes, Math.trunc(maxBytes)))
  const truncated = totalBytes > end
  if (truncated && end < totalBytes) {
    // A continuation byte at `end` means the cut is inside a character whose
    // lead byte came before it; move back to that lead byte and drop it.
    while (end > 0 && (buffer[end]! & 0xc0) === 0x80) end -= 1
  }
  const text = new TextDecoder('utf-8').decode(buffer.subarray(0, end))
  return { text, truncated, returnedBytes: end, totalBytes }
}
