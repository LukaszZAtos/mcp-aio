/**
 * Static guard for regexes evaluated synchronously on the server event loop.
 *
 * This is a cheap first line against catastrophic backtracking (ReDoS); it
 * rejects constructs that make super-linear backtracking easy: backreferences,
 * repeated or nested quantifiers, adjacent overlapping quantified atoms such
 * as a*a*a* or .*.*, and overlapping alternatives under a quantifier.
 * Callers with a hard latency
 * budget (for example `/api/utils/run` regex_test) additionally run the regex
 * in a worker with a timeout.
 */
export const MAX_SYNC_REGEX_PATTERN_CHARS = 200

function parseRegexAtom(pattern: string, start: number): { atom: string; end: number } | null {
  const ch = pattern[start]
  if (ch === undefined) return null
  if (ch === '\\') {
    const next = pattern[start + 1]
    if (next === undefined) return { atom: '\\', end: start + 1 }
    if (next === 'x' && pattern[start + 2] === '{') {
      const close = pattern.indexOf('}', start + 3)
      if (close >= 0) return { atom: pattern.slice(start, close + 1), end: close + 1 }
    }
    return { atom: pattern.slice(start, start + 2), end: start + 2 }
  }
  if (ch === '[') {
    let i = start + 1
    if (pattern[i] === '^') i += 1
    if (pattern[i] === ']') i += 1
    while (i < pattern.length && pattern[i] !== ']') {
      if (pattern[i] === '\\') i += 1
      i += 1
    }
    const end = Math.min(pattern.length, i + 1)
    return { atom: pattern.slice(start, end), end }
  }
  if (ch === '(') {
    let depth = 1
    let i = start + 1
    let inClass = false
    while (i < pattern.length && depth > 0) {
      const c = pattern[i]
      if (c === '\\') {
        i += 2
        continue
      }
      if (c === '[') inClass = true
      else if (c === ']') inClass = false
      else if (!inClass && c === '(') depth += 1
      else if (!inClass && c === ')') depth -= 1
      i += 1
    }
    return { atom: pattern.slice(start, i), end: i }
  }
  if (ch === '*' || ch === '+' || ch === '?' || ch === '|' || ch === '^' || ch === '$' || ch === ')') {
    return null
  }
  return { atom: ch, end: start + 1 }
}

function parseRegexQuantifier(
  pattern: string,
  start: number,
): { end: number; risky: boolean; optional: boolean } | null {
  const ch = pattern[start]
  if (ch === '*') return { end: start + 1, risky: true, optional: false }
  if (ch === '+') return { end: start + 1, risky: true, optional: false }
  if (ch === '?') return { end: start + 1, risky: false, optional: true }
  if (ch !== '{') return null
  const match = /^\{(\d+)(?:,(\d*))?\}/.exec(pattern.slice(start))
  if (!match) return null
  const min = Number(match[1])
  const max = match[2] === undefined ? min : match[2] === '' ? undefined : Number(match[2])
  return {
    end: start + match[0].length,
    risky: max === undefined || max > 1,
    optional: min === 0 && max === 1,
  }
}

// Representative ASCII characters for comparing what two atoms can match.
const OVERLAP_PROBES = [
  'a', 'b', 'z', 'A', 'Z', '0', '9', '_', ' ', '\t', '\n', '-', '.', '/', ':', '@', '#', '!', '?', '[', ']', '{', '}', '(', ')', '+', '*',
]

const probeCache = new Map<string, boolean[] | null>()
const PROBE_CACHE_MAX = 1024

function cacheProbe(atom: string, value: boolean[] | null): boolean[] | null {
  if (probeCache.size >= PROBE_CACHE_MAX) probeCache.clear()
  probeCache.set(atom, value)
  return value
}

function atomProbeMatches(atom: string): boolean[] | null {
  if (probeCache.has(atom)) return probeCache.get(atom) ?? null
  // A quantified group can match several characters; compare it conservatively.
  if (atom.startsWith('(')) return cacheProbe(atom, null)
  let result: boolean[] | null
  try {
    const re = new RegExp(`^(?:${atom})$`)
    result = OVERLAP_PROBES.map((ch) => re.test(ch))
  } catch {
    result = null
  }
  return cacheProbe(atom, result)
}

function regexAtomsOverlap(left: string, right: string): boolean {
  if (left === right) return true
  if (left === '.' || right === '.') return true
  // Classes, escapes and literal characters overlap only when they share at
  // least one character, so `\w*[a-z]*` is risky while `\s*\w+` is allowed.
  const leftMatches = atomProbeMatches(left)
  const rightMatches = atomProbeMatches(right)
  if (leftMatches && rightMatches) {
    return leftMatches.some((matched, index) => matched && rightMatches[index])
  }
  // At least one side is a group (or an atom the probe compiler rejected).
  // Treat the pair as overlapping to stay on the safe side.
  return true
}

/** Detect adjacent quantified atoms that can split the same input, e.g. a*a*a* or .*.*. */
function overlappingQuantifiedRunReason(pattern: string): string | null {
  let previousAtom: string | null = null
  let i = 0
  while (i < pattern.length) {
    const atom = parseRegexAtom(pattern, i)
    if (!atom) {
      previousAtom = null
      i += 1
      continue
    }
    let end = atom.end
    // A quantifier immediately followed by ? is lazy and consumes both tokens.
    const quantifier = parseRegexQuantifier(pattern, end)
    if (quantifier) {
      end = quantifier.end
      if (pattern[end] === '?') end += 1
      if (quantifier.risky) {
        if (previousAtom && regexAtomsOverlap(previousAtom, atom.atom)) {
          return 'repeated overlapping quantified atoms are not allowed'
        }
        previousAtom = atom.atom
      } else if (quantifier.optional) {
        if (previousAtom === atom.atom) {
          return 'repeated optional quantified atoms are not allowed'
        }
        previousAtom = atom.atom
      } else {
        previousAtom = null
      }
    } else {
      previousAtom = null
    }
    i = end
  }
  return null
}

export function unsafeRegexPatternReason(pattern: string): string | null {
  if (pattern.length > MAX_SYNC_REGEX_PATTERN_CHARS) {
    return `pattern exceeds ${MAX_SYNC_REGEX_PATTERN_CHARS} characters`
  }
  if (/\\[1-9]/.test(pattern)) {
    return 'backreferences are not allowed'
  }
  if (/([+*?])\1/.test(pattern)) {
    return 'repeated quantifiers are not allowed'
  }
  const overlapping = overlappingQuantifiedRunReason(pattern)
  if (overlapping) return overlapping
  // A quantified group that itself contains a quantifier, e.g. (a+)+ or (\w*)*.
  if (/\((?:\?:)?[^()]*[+*?][^()]*\)\s*(?:[+*?]|\{\d+(?:,\d*)?\})/.test(pattern)) {
    return 'nested quantifiers are not allowed'
  }
  // Quantifying a group whose alternatives share a prefix (a|aa)+ or suffix.
  const quantifiedGroup = /\((?:\?:)?([^()]*)\)\s*(?:[+*]|\{\d+(?:,\d*)?\})/g
  let group: RegExpExecArray | null
  while ((group = quantifiedGroup.exec(pattern)) !== null) {
    const branches = group[1]!
      .split('|')
      .map((branch) => branch.replace(/\\(.)/g, '$1'))
      .filter((branch) => branch.length > 0)
    for (let i = 0; i < branches.length; i += 1) {
      for (let j = i + 1; j < branches.length; j += 1) {
        const a = branches[i]!
        const b = branches[j]!
        if (a.startsWith(b) || b.startsWith(a)) {
          return 'overlapping alternatives under a quantifier are not allowed'
        }
      }
    }
  }
  return null
}
