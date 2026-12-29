// R573: single runner spike detection for tool-group latency samples.
// A retry is allowed only when exactly one sample exceeds the limit, all other
// samples are within the limit, and the spike is clearly isolated (more than
// twice the median and above the 25 ms floor).
export function shouldRetrySingleSpike(samples: number[], limitMs: number | null): boolean {
  if (samples.length < 5) return false
  const sorted = [...samples].sort((a, b) => a - b)
  const max = sorted[sorted.length - 1]!
  const rest = sorted.slice(0, -1)
  const mid = Math.floor(rest.length / 2)
  const median = rest.length % 2 === 1 ? rest[mid]! : (rest[mid - 1]! + rest[mid]!) / 2
  const restLimit = limitMs !== null ? limitMs : Math.max(2.5 * median, 25)
  if (limitMs !== null && max <= limitMs) return false
  if (rest.some((value) => value > restLimit)) return false
  return max > Math.max(2 * median, 25)
}
