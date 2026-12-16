/**
 * R69: small edit-distance helpers for unknown tool names and wrong field
 * names. A suggestion is returned only when the name is really close, so an
 * unrelated request (no tool) does not get a misleading name.
 */

/** Damerau-Levenshtein (optimal string alignment) distance, case-sensitive. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  const rows = a.length + 1
  const columns = b.length + 1
  const matrix: number[][] = Array.from({ length: rows }, () => Array(columns).fill(0) as number[])
  for (let i = 0; i < rows; i += 1) matrix[i]![0] = i
  for (let j = 0; j < columns; j += 1) matrix[0]![j] = j
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < columns; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let value = Math.min(
        matrix[i - 1]![j]! + 1,
        matrix[i]![j - 1]! + 1,
        matrix[i - 1]![j - 1]! + cost,
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, matrix[i - 2]![j - 2]! + 1)
      }
      matrix[i]![j] = value
    }
  }
  return matrix[a.length]![b.length]!
}

/** Maximum edit distance accepted as "close" for a name pair. */
export function closeNameLimit(a: string, b: string): number {
  const longest = Math.max(a.length, b.length)
  return Math.max(1, Math.min(3, Math.floor(longest * 0.25)))
}

/**
 * Up to `limit` names from `candidates` that are close to `name` by edit
 * distance. Unrelated names are not returned, so the hint stays absent.
 */
export function nearestToolNames(name: string, candidates: string[], limit = 2): string[] {
  const needle = name.trim().toLowerCase()
  if (!needle) return []
  const seen = new Set<string>()
  const rows: Array<{ name: string; distance: number }> = []
  for (const candidate of candidates) {
    const trimmed = candidate.trim()
    if (!trimmed || trimmed === name) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const distance = editDistance(needle, key)
    if (distance <= closeNameLimit(needle, key)) rows.push({ name: trimmed, distance })
  }
  return rows
    .sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name))
    .slice(0, Math.max(0, limit))
    .map((row) => row.name)
}

/** The closest schema field, or null when no field name is similar. */
export function nearestFieldName(field: string, candidates: string[]): string | null {
  const needle = field.trim().toLowerCase()
  if (!needle) return null
  const rows = candidates
    .map((candidate) => ({
      candidate,
      distance: editDistance(needle, candidate.toLowerCase()),
    }))
    .filter((row) => row.distance > 0 && row.distance <= closeNameLimit(needle, row.candidate))
    .sort((a, b) => a.distance - b.distance || a.candidate.localeCompare(b.candidate))
  return rows[0]?.candidate ?? null
}
