/**
 * Static guard for regexes evaluated synchronously on the server event loop.
 *
 * This is a cheap first line against catastrophic backtracking (ReDoS); it
 * rejects constructs that make super-linear backtracking easy: backreferences,
 * repeated or nested quantifiers, and overlapping alternatives under a
 * quantifier. Callers with a hard latency
 * budget (for example `/api/utils/run` regex_test) additionally run the regex
 * in a worker with a timeout.
 */
export const MAX_SYNC_REGEX_PATTERN_CHARS = 200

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
  // A quantified group that itself contains a quantifier, e.g. (a+)+ or (\w*)*.
  if (/\((?:\?:)?[^()]*[+*][^()]*\)\s*(?:[+*]|\{\d+(?:,\d*)?\})/.test(pattern)) {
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
