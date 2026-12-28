/**
 * R552: description diff and visible hidden-character annotation.
 *
 * Approval decisions must show the operator what changed between the trusted
 * description and the pending one. Hidden controls are replaced with readable
 * labels such as [ZWSP U+200B] so they cannot hide in the diff.
 */
export interface AnnotatedPart {
  text: string
  hidden: boolean
  label?: string
}

export interface DiffSegment {
  kind: 'same' | 'added' | 'removed'
  text: string
  hidden: boolean
  label?: string
}

export interface DescriptionDiffResult {
  oldSegments: DiffSegment[]
  newSegments: DiffSegment[]
  changed: boolean
}

const HIDDEN_NAMES: Record<number, string> = {
  0x00ad: 'SHY',
  0x061c: 'ALM',
  0x200b: 'ZWSP',
  0x200c: 'ZWNJ',
  0x200d: 'ZWJ',
  0x200e: 'LRM',
  0x200f: 'RLM',
  0x202a: 'LRE',
  0x202b: 'RLE',
  0x202c: 'PDF',
  0x202d: 'LRO',
  0x202e: 'RLO',
  0x2060: 'WJ',
  0x2066: 'LRI',
  0x2067: 'RLI',
  0x2068: 'FSI',
  0x2069: 'PDI',
  0xfeff: 'BOM',
}

export function hiddenCodePointName(cp: number): string | null {
  if (cp in HIDDEN_NAMES) return `${HIDDEN_NAMES[cp]} U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
  if (cp >= 0xe0000 && cp <= 0xe007f) return `TAG U+${cp.toString(16).toUpperCase().padStart(5, '0')}`
  if (cp >= 0xfe00 && cp <= 0xfe0f) return `VS U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
  if (cp >= 0xe0100 && cp <= 0xe01ef) return `VS U+${cp.toString(16).toUpperCase().padStart(5, '0')}`
  if (cp >= 0x7f && cp <= 0x9f) return `CTRL U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
  if (cp < 0x20 && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) {
    return `CTRL U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
  }
  return null
}

export function annotateDescription(text: string): AnnotatedPart[] {
  const parts: AnnotatedPart[] = []
  let buffer = ''
  const flush = (): void => {
    if (!buffer) return
    parts.push({ text: buffer, hidden: false })
    buffer = ''
  }
  for (const char of Array.from(text)) {
    const cp = char.codePointAt(0) ?? 0
    const name = hiddenCodePointName(cp)
    if (name) {
      flush()
      parts.push({ text: `[${name}]`, hidden: true, label: name })
    } else {
      buffer += char
    }
  }
  flush()
  return parts
}

function tokenizeDescription(text: string): string[] {
  return text.match(/\s+|[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/gu) ?? (text ? [text] : [])
}

function appendParts(
  target: DiffSegment[],
  kind: DiffSegment['kind'],
  text: string,
): void {
  for (const part of annotateDescription(text)) {
    const last = target[target.length - 1]
    if (last && last.kind === kind && last.hidden === part.hidden && !part.hidden && !last.label) {
      last.text += part.text
    } else {
      target.push({ kind, text: part.text, hidden: part.hidden, ...(part.label ? { label: part.label } : {}) })
    }
  }
}

/** LCS word/whitespace diff with hidden chars visibly annotated in both sides. */
export function diffDescriptions(previous: string | null, current: string): DescriptionDiffResult {
  const oldText = previous ?? ''
  const a = tokenizeDescription(oldText)
  const b = tokenizeDescription(current)
  const maxCells = 160_000
  if (a.length * b.length > maxCells) {
    const oldSegments: DiffSegment[] = []
    const newSegments: DiffSegment[] = []
    if (oldText) appendParts(oldSegments, 'removed', oldText)
    if (current) appendParts(newSegments, 'added', current)
    return { oldSegments, newSegments, changed: oldText !== current }
  }
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      dp[i]![j] = a[i] === b[j] ? 1 + dp[i + 1]![j + 1]! : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
    }
  }
  const oldSegments: DiffSegment[] = []
  const newSegments: DiffSegment[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      appendParts(oldSegments, 'same', a[i]!)
      appendParts(newSegments, 'same', b[j]!)
      i += 1
      j += 1
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      appendParts(oldSegments, 'removed', a[i]!)
      i += 1
    } else {
      appendParts(newSegments, 'added', b[j]!)
      j += 1
    }
  }
  while (i < a.length) {
    appendParts(oldSegments, 'removed', a[i]!)
    i += 1
  }
  while (j < b.length) {
    appendParts(newSegments, 'added', b[j]!)
    j += 1
  }
  return { oldSegments, newSegments, changed: oldText !== current }
}
