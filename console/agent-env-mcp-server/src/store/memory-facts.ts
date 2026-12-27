/**
 * R344: offline fact comparison for memory saves.
 *
 * No model, no network and no rules keyed on specific text, ids or tool names.
 * The helpers tokenize text into general word/number tokens and apply three
 * rules:
 *
 * - same statement: the same words in the same order; only casing, spacing and
 *   sentence punctuation may differ. This is the only rule that lets a save
 *   skip writing, because anything looser drops real corrections.
 * - similar: the content-token multisets have Jaccard similarity at or above
 *   DUPLICATE_JACCARD_THRESHOLD. Used to suggest notes to consolidate.
 * - contradiction: both statements share the same leading frame (the attribute
 *   before a copula, a scalar verb, a preposition, or a prepositional frame),
 *   and their remaining tails are different value-like tokens (content-only
 *   singles/names, numeric values, or negation) rather than an added word.
 *
 * General grammar words (articles, prepositions, auxiliaries) are not facts;
 * they are a fixed general stopword list used by both rules.
 */

export const DUPLICATE_JACCARD_THRESHOLD = 0.85
export const CONTRADICTION_MIN_COPULA_FRAME_CONTENT_TOKENS = 1
export const CONTRADICTION_MIN_PREPOSITION_FRAME_CONTENT_TOKENS = 2

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'of', 'in', 'on', 'at', 'to', 'for',
  'with', 'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'has', 'have', 'had', 'do', 'does', 'did', 'it', 'its', 'this', 'that',
  'these', 'those', 'he', 'she', 'they', 'we', 'you', 'i', 'his', 'her',
  'their', 'our', 'your', 'my', 'me', 'him', 'them', 'us',
])

// Single-value linking frames. Verbs that commonly allow several compatible
// objects (for example "uses" or "has") are not here; pairs such as
// "uses OAuth" and "uses rate limiting" share a topic but do not contradict.
const COPULA_CUES = new Set([
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'equals', 'equal',
  'means', 'costs', 'cost', 'costing',
])

const PREPOSITIONS = new Set([
  'in', 'on', 'at', 'by', 'for', 'with', 'from', 'to', 'into', 'onto', 'over',
  'under', 'as', 'of',
])

/** Lowercase word/number tokens; all punctuation and spacing is removed. */
export function tokenizeFactText(text: string): string[] {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

/** Tokens that carry fact content; general grammar words are ignored. */
export function factContentTokens(text: string): string[] {
  return tokenizeFactText(text).filter((token) => !STOPWORDS.has(token))
}

function tokenCounts(tokens: string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1)
  return counts
}

/** Multiset Jaccard similarity in [0, 1]; order and duplicates are counted. */
export function tokenJaccard(a: string[], b: string[]): number {
  const left = tokenCounts(a)
  const right = tokenCounts(b)
  let intersection = 0
  let union = 0
  const keys = new Set([...left.keys(), ...right.keys()])
  for (const key of keys) {
    const l = left.get(key) ?? 0
    const r = right.get(key) ?? 0
    intersection += Math.min(l, r)
    union += Math.max(l, r)
  }
  return union === 0 ? 1 : intersection / union
}

export function factJaccard(oldValue: string, newValue: string): number {
  return tokenJaccard(factContentTokens(oldValue), factContentTokens(newValue))
}

/**
 * The same statement written again. Symbols inside a word stay significant, so
 * "a != b", "-5" and "v1.2" are never equal to "a == b", "5" and "v1 2".
 */
export function isSameStatement(oldValue: string, newValue: string): boolean {
  const words = (text: string) =>
    text
      .normalize('NFKC')
      .toLowerCase()
      .split(/\s+/)
      .map((word) => word.replace(/[.,;:!?]+$/u, ''))
      .filter(Boolean)
      .join(' ')
  return words(oldValue) === words(newValue)
}

/** Similar enough to review together: content tokens match at/above the threshold. */
export function areDuplicateFacts(
  oldValue: string,
  newValue: string,
  threshold = DUPLICATE_JACCARD_THRESHOLD,
): boolean {
  return factJaccard(oldValue, newValue) >= threshold
}

function commonPrefix(a: string[], b: string[]): string[] {
  const limit = Math.min(a.length, b.length)
  let index = 0
  while (index < limit && a[index] === b[index]) index += 1
  return a.slice(0, index)
}

function isValueTail(tail: string[]): boolean {
  if (tail.length === 0) return false
  return tail.every((token) => !STOPWORDS.has(token))
}

/**
 * Same leading frame with a different value-like tail. Both tails must be
 * content-only, so an added tail word, a different predicate or a topic-only
 * overlap does not count as a contradiction.
 */
export function isContradictingFact(oldValue: string, newValue: string): boolean {
  if (areDuplicateFacts(oldValue, newValue)) return false
  const oldTokens = tokenizeFactText(oldValue)
  const newTokens = tokenizeFactText(newValue)
  const prefix = commonPrefix(oldTokens, newTokens)
  if (prefix.length === 0) return false
  const oldTail = oldTokens.slice(prefix.length)
  const newTail = newTokens.slice(prefix.length)
  if (!isValueTail(oldTail) || !isValueTail(newTail)) return false

  const contentCount = prefix.filter((token) => !STOPWORDS.has(token)).length
  const last = prefix[prefix.length - 1]!
  if (COPULA_CUES.has(last)) {
    return contentCount >= CONTRADICTION_MIN_COPULA_FRAME_CONTENT_TOKENS
  }
  if (PREPOSITIONS.has(last)) {
    if (contentCount >= CONTRADICTION_MIN_PREPOSITION_FRAME_CONTENT_TOKENS) return true
    return contentCount >= 1 && prefix.some((token) => COPULA_CUES.has(token))
  }
  if (prefix.some((token) => PREPOSITIONS.has(token))) {
    return contentCount >= CONTRADICTION_MIN_PREPOSITION_FRAME_CONTENT_TOKENS
  }
  return false
}
