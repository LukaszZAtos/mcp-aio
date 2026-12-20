/**
 * R403 / T131: upstream discovery neutralization boundary.
 *
 * Upstream metadata (tool names, descriptions, argument descriptions, schema
 * keys, prompt/resource listings and error text) must never reach a model with
 * invisible control characters or mixed-script confusables that change what a
 * host shows. This module is deterministic, idempotent and cheap: one pass per
 * discovery response, no regex backtracking, and a clean input is returned
 * byte-for-byte unchanged.
 *
 * Character classes handled:
 * - unicode_tag: U+E0000-U+E007F (tag characters used as hidden ASCII)
 * - variation_selector: U+FE00-U+FE0F and U+E0100-U+E01EF (data channel)
 * - bidi_control: bidi overrides, embeddings, isolates and marks
 * - zero_width: zero-width and format characters, soft hyphen, BOM
 * - control: C0/C1 controls except tab, newline and carriage return
 * - mixed_script_name: Cyrillic/Greek confusables in a Latin name are mapped to
 *   their Latin lookalike; other non-Latin letters in a mixed name are removed
 *
 * Removed characters are recorded with their code point, class and code-point
 * index. The operator view receives escapes (`\\u{E0001}`); the raw hidden text
 * is never placed in a model-facing discovery response.
 */

export const DISCOVERY_HIDDEN_REASON = 'discovery_hidden_chars' as const

export type DiscoveryHiddenClass =
  | 'unicode_tag'
  | 'variation_selector'
  | 'bidi_control'
  | 'zero_width'
  | 'control'
  | 'mixed_script_name'

export interface DiscoveryRemovedChar {
  /** Code-point index in the original string. */
  index: number
  codePoint: string
  escape: string
  className: DiscoveryHiddenClass
  replacement?: string
}

export interface DiscoveryNeutralizationFinding {
  reason: typeof DISCOVERY_HIDDEN_REASON
  /** Field path and item, for example `tools[0].description`. */
  item: string
  count: number
  classes: DiscoveryHiddenClass[]
  removed: DiscoveryRemovedChar[]
  /** Operator view: original text with removed/replaced characters as escapes. */
  original: string
}

export interface NeutralizedDiscoveryText {
  text: string
  finding?: DiscoveryNeutralizationFinding
}

export interface DiscoveryHiddenSummary {
  count: number
  classes: DiscoveryHiddenClass[]
  removed: DiscoveryRemovedChar[]
}

const CONFUSABLES: Readonly<Record<string, string>> = {
  // Cyrillic lower case
  'а': 'a', 'б': 'b', 'в': 'b', 'г': 'r', 'е': 'e', 'ё': 'e', 'з': '3', 'и': 'u',
  'і': 'i', 'ј': 'j', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c',
  'т': 't', 'у': 'y', 'ф': 'f', 'х': 'x', 'ѕ': 's', 'ԁ': 'd', 'ԛ': 'q', 'ԝ': 'w',
  'һ': 'h', 'ү': 'y', 'ҫ': 'c', 'ӏ': 'l',
  // Cyrillic upper case
  'А': 'A', 'Б': 'B', 'В': 'B', 'Г': 'R', 'Е': 'E', 'Ё': 'E', 'З': '3', 'И': 'U',
  'І': 'I', 'Ј': 'J', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C',
  'Т': 'T', 'У': 'Y', 'Ф': 'F', 'Х': 'X', 'Ѕ': 'S', 'Ԁ': 'D', 'Һ': 'H',
  // Greek lower case
  'α': 'a', 'β': 'b', 'γ': 'y', 'ε': 'e', 'η': 'n', 'ι': 'i', 'κ': 'k', 'ν': 'v',
  'ο': 'o', 'ρ': 'p', 'σ': 'o', 'τ': 't', 'υ': 'u', 'χ': 'x', 'ϲ': 'c', 'ϳ': 'j',
  'ѵ': 'v',
  // Greek upper case
  'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M',
  'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X', 'Ϲ': 'C',
}

const LATIN_SCRIPT = /^\p{Script=Latin}$/u
const CYRILLIC_SCRIPT = /^\p{Script=Cyrillic}$/u
const GREEK_SCRIPT = /^\p{Script=Greek}$/u
const LETTER = /^\p{L}$/u

/** Hidden/format character classes, checked in order (one class per code point). */
export function classifyHiddenCodePoint(codePoint: number): DiscoveryHiddenClass | null {
  if (codePoint >= 0xe0000 && codePoint <= 0xe007f) return 'unicode_tag'
  if ((codePoint >= 0xfe00 && codePoint <= 0xfe0f) || (codePoint >= 0xe0100 && codePoint <= 0xe01ef)) {
    return 'variation_selector'
  }
  if (
    codePoint === 0x061c ||
    codePoint === 0x200e ||
    codePoint === 0x200f ||
    (codePoint >= 0x202a && codePoint <= 0x202e) ||
    (codePoint >= 0x2066 && codePoint <= 0x2069)
  ) {
    return 'bidi_control'
  }
  if (
    codePoint === 0x00ad ||
    codePoint === 0x034f ||
    codePoint === 0x115f ||
    codePoint === 0x1160 ||
    codePoint === 0x17b4 ||
    codePoint === 0x17b5 ||
    codePoint === 0x180e ||
    (codePoint >= 0x200b && codePoint <= 0x200d) ||
    (codePoint >= 0x2060 && codePoint <= 0x2065) ||
    (codePoint >= 0x206a && codePoint <= 0x206f) ||
    codePoint === 0xfeff ||
    (codePoint >= 0xfff9 && codePoint <= 0xfffb)
  ) {
    return 'zero_width'
  }
  if (
    (codePoint <= 0x1f && codePoint !== 0x09 && codePoint !== 0x0a && codePoint !== 0x0d) ||
    codePoint === 0x7f ||
    (codePoint >= 0x80 && codePoint <= 0x9f)
  ) {
    return 'control'
  }
  return null
}

/** Render a code point as an operator-visible escape. */
export function escapeCodePoint(codePoint: number): string {
  return `\\u{${codePoint.toString(16).toUpperCase().padStart(4, '0')}}`
}

function uniqueClasses(removed: readonly DiscoveryRemovedChar[]): DiscoveryHiddenClass[] {
  const seen = new Set<DiscoveryHiddenClass>()
  const out: DiscoveryHiddenClass[] = []
  for (const item of removed) {
    if (!seen.has(item.className)) {
      seen.add(item.className)
      out.push(item.className)
    }
  }
  return out
}

/** Summary used by the existing poisoning scan and operator report. */
export function scanDiscoveryHiddenText(text: string): DiscoveryHiddenSummary {
  const removed: DiscoveryRemovedChar[] = []
  let index = 0
  for (const char of text) {
    const codePoint = char.codePointAt(0)!
    const className = classifyHiddenCodePoint(codePoint)
    if (className) {
      removed.push({ index, codePoint: `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`, escape: escapeCodePoint(codePoint), className })
    }
    index += 1
  }
  return { count: removed.length, classes: uniqueClasses(removed), removed }
}

function buildFinding(text: string, item: string, removed: DiscoveryRemovedChar[]): DiscoveryNeutralizationFinding {
  // Build the operator view from the original with only removed/replaced
  // code points escaped; visible text stays readable.
  const replacedIndexes = new Map<number, DiscoveryRemovedChar>()
  for (const entry of removed) replacedIndexes.set(entry.index, entry)
  let original = ''
  let charIndex = 0
  for (const char of text) {
    const entry = replacedIndexes.get(charIndex)
    original += entry ? entry.escape : char
    charIndex += 1
  }
  return {
    reason: DISCOVERY_HIDDEN_REASON,
    item,
    count: removed.length,
    classes: uniqueClasses(removed),
    removed,
    original,
  }
}

/**
 * Neutralize hidden characters in untrusted discovery text. A clean string is
 * returned byte-identical and produces no finding. The result is idempotent.
 */
export function neutralizeDiscoveryText(text: string, item = 'text'): NeutralizedDiscoveryText {
  if (!text) return { text }
  let clean = ''
  const removed: DiscoveryRemovedChar[] = []
  let charIndex = 0
  for (const char of text) {
    const codePoint = char.codePointAt(0)!
    const className = classifyHiddenCodePoint(codePoint)
    if (className) {
      removed.push({
        index: charIndex,
        codePoint: `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`,
        escape: escapeCodePoint(codePoint),
        className,
      })
    } else {
      clean += char
    }
    charIndex += 1
  }
  if (removed.length === 0) return { text }
  return { text: clean, finding: buildFinding(text, item, removed) }
}

/**
 * Neutralize an upstream name: strip hidden characters, then handle mixed-script
 * confusables in names that contain Latin letters. Clean names come out exactly
 * unchanged. The original is available only in the finding's escaped view.
 */
export function neutralizeDiscoveryName(name: string, item = 'name'): NeutralizedDiscoveryText {
  if (!name) return { text: name }
  const entries: Array<{ char: string; codePoint: number; index: number; hidden?: DiscoveryHiddenClass }> = []
  let charIndex = 0
  for (const char of name) {
    const codePoint = char.codePointAt(0)!
    entries.push({ char, codePoint, index: charIndex, hidden: classifyHiddenCodePoint(codePoint) ?? undefined })
    charIndex += 1
  }
  const visible = entries.filter((entry) => !entry.hidden)
  let hasLatin = false
  let hasNonLatin = false
  for (const entry of visible) {
    if (!LETTER.test(entry.char)) continue
    if (LATIN_SCRIPT.test(entry.char)) hasLatin = true
    else hasNonLatin = true
  }
  const mixed = hasLatin && hasNonLatin
  const removed: DiscoveryRemovedChar[] = []
  const originalPieces = new Map<number, string>()
  let clean = ''
  for (const entry of entries) {
    if (entry.hidden) {
      removed.push({
        index: entry.index,
        codePoint: `U+${entry.codePoint.toString(16).toUpperCase().padStart(4, '0')}`,
        escape: escapeCodePoint(entry.codePoint),
        className: entry.hidden,
      })
      originalPieces.set(entry.index, escapeCodePoint(entry.codePoint))
      continue
    }
    if (mixed && LETTER.test(entry.char) && !LATIN_SCRIPT.test(entry.char)) {
      const mapped = CONFUSABLES[entry.char]
      removed.push({
        index: entry.index,
        codePoint: `U+${entry.codePoint.toString(16).toUpperCase().padStart(4, '0')}`,
        escape: escapeCodePoint(entry.codePoint),
        className: 'mixed_script_name',
        ...(mapped ? { replacement: mapped } : {}),
      })
      originalPieces.set(entry.index, escapeCodePoint(entry.codePoint))
      if (mapped) clean += mapped
      continue
    }
    clean += entry.char
  }
  if (removed.length === 0) return { text: name }
  // Operator view keeps visible letters and shows every removed/replaced
  // character as an escape, including the mixed-script confusable.
  let original = ''
  for (const entry of entries) {
    original += originalPieces.get(entry.index) ?? entry.char
  }
  return {
    text: clean,
    finding: {
      reason: DISCOVERY_HIDDEN_REASON,
      item,
      count: removed.length,
      classes: uniqueClasses(removed),
      removed,
      original,
    },
  }
}

/** Neutralize a JSON-like discovery value once, collecting findings per path. */
export function neutralizeDiscoveryValue<T>(
  value: T,
  item = 'value',
  findings?: DiscoveryNeutralizationFinding[],
  depth = 0,
): T {
  if (depth > 32) return value
  if (typeof value === 'string') {
    const result = neutralizeDiscoveryText(value, item)
    if (result.finding) findings?.push(result.finding)
    return result.text as T
  }
  if (Array.isArray(value)) {
    return value.map((child, index) =>
      neutralizeDiscoveryValue(child, `${item}[${index}]`, findings, depth + 1),
    ) as T
  }
  if (!value || typeof value !== 'object') return value
  const source = value as Record<string, unknown>
  const output: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(source)) {
    const keyResult = neutralizeDiscoveryName(key, `${item}.keys`)
    if (keyResult.finding) findings?.push({ ...keyResult.finding, item: `${item}.keys` })
    const cleanKey = keyResult.text
    if (Object.prototype.hasOwnProperty.call(output, cleanKey)) {
      throw new Error('Discovery key collision after neutralization')
    }
    output[cleanKey] = neutralizeDiscoveryValue(child, `${item}.${cleanKey}`, findings, depth + 1)
  }
  return output as T
}

/** True when text contains any hidden class (used for fast checks in scans). */
export function hasDiscoveryHiddenChars(text: string): boolean {
  for (const char of text) {
    if (classifyHiddenCodePoint(char.codePointAt(0)!)) return true
  }
  return false
}
