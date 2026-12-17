/**
 * Lightweight fuzzy matcher for MCP tool names.
 * Combines Levenshtein edit distance with underscore-token overlap and prefix/substring affinity
 * so callers immediately receive actionable "Did you mean...?" suggestions on typos.
 */

function levenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m

  let prev = new Array<number>(n + 1)
  let curr = new Array<number>(n + 1)
  for (let j = 0; j <= n; j += 1) prev[j] = j

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i
    const ca = a.charCodeAt(i - 1)
    for (let j = 1; j <= n; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost)
    }
    const tmp = prev
    prev = curr
    curr = tmp
  }
  return prev[n]!
}

function tokenizeToolName(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length > 0)
}

export function suggestClosestToolNames(
  requested: string,
  candidates: readonly string[],
  limit = 3,
): string[] {
  const query = requested.trim().toLowerCase()
  if (!query || candidates.length === 0) return []

  const queryTokens = new Set(tokenizeToolName(query))
  const scored: Array<{ name: string; score: number }> = []

  for (const rawCandidate of candidates) {
    const cand = rawCandidate.trim()
    if (!cand) continue
    const lower = cand.toLowerCase()
    if (lower === query) continue

    const maxLen = Math.max(query.length, lower.length, 1)
    const dist = levenshtein(query, lower)
    const editSim = 1 - dist / maxLen

    const candTokens = tokenizeToolName(lower)
    let sharedTokens = 0
    for (const tok of candTokens) {
      if (queryTokens.has(tok)) sharedTokens += 1
    }
    const tokenUnion = new Set([...queryTokens, ...candTokens]).size || 1
    const tokenSim = sharedTokens / tokenUnion

    const prefixBonus =
      lower.startsWith(query.slice(0, Math.min(6, query.length))) ||
      query.startsWith(lower.slice(0, Math.min(6, lower.length)))
        ? 0.12
        : 0
    const substringBonus = lower.includes(query) || query.includes(lower) ? 0.15 : 0

    const score = editSim * 0.55 + tokenSim * 0.45 + prefixBonus + substringBonus
    if (score >= 0.34) {
      scored.push({ name: cand, score })
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, Math.max(1, limit))
    .map((entry) => entry.name)
}

export function formatDidYouMeanHint(requested: string, candidates: readonly string[], limit = 3): string | null {
  const suggestions = suggestClosestToolNames(requested, candidates, limit)
  if (suggestions.length === 0) return null
  return `Did you mean: ${suggestions.join(', ')}?`
}
