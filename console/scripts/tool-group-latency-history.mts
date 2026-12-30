// R574: persistent latency run history with spike/retry counts.
// The repo file is trimmed to LATENCY_HISTORY_MAX_ENTRIES entries; reports show
// the last 10 runs with their spike and retry counts.
export const LATENCY_HISTORY_MAX_ENTRIES = 50
export const LATENCY_HISTORY_REPORT_RUNS = 10

export interface LatencyHistoryEntry {
  run: string
  generatedAt: string
  environmentP95Ms: number | null
  verdict: 'PASS' | 'FAIL'
  failedChecks: number
  spikes: number
  retries: number
}

export interface LatencyHistoryFile {
  schemaVersion: 1
  maxEntries: number
  runs: LatencyHistoryEntry[]
}

function safeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function safeCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0
}

function normaliseEntry(raw: unknown): LatencyHistoryEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  if (typeof row.run !== 'string' && typeof row.run !== 'number') return null
  if (typeof row.generatedAt !== 'string' || !row.generatedAt) return null
  return {
    run: String(row.run),
    generatedAt: row.generatedAt,
    environmentP95Ms: safeNumber(row.environmentP95Ms),
    verdict: row.verdict === 'PASS' ? 'PASS' : 'FAIL',
    failedChecks: safeCount(row.failedChecks),
    spikes: safeCount(row.spikes),
    retries: safeCount(row.retries),
  }
}

export function parseLatencyHistory(input: unknown): LatencyHistoryFile {
  const raw = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const maxEntries = Math.max(1, Math.min(LATENCY_HISTORY_MAX_ENTRIES, safeCount(raw.maxEntries) || LATENCY_HISTORY_MAX_ENTRIES))
  const sourceRuns = Array.isArray(raw.runs) ? raw.runs : Array.isArray(raw.observations) ? raw.observations : []
  const runs = sourceRuns.map(normaliseEntry).filter((entry): entry is LatencyHistoryEntry => entry !== null)
  return { schemaVersion: 1, maxEntries, runs: runs.slice(-maxEntries) }
}

export function appendLatencyHistory(
  input: unknown,
  entry: LatencyHistoryEntry,
  maxEntries = LATENCY_HISTORY_MAX_ENTRIES,
): LatencyHistoryFile {
  const limit = Math.max(1, Math.min(LATENCY_HISTORY_MAX_ENTRIES, Math.trunc(maxEntries)))
  const history = parseLatencyHistory(input)
  const clean = normaliseEntry(entry)
  if (!clean) throw new Error('invalid latency history entry')
  const runs = [...history.runs, clean].slice(-limit)
  return { schemaVersion: 1, maxEntries: limit, runs }
}

export function latencyHistoryReport(history: LatencyHistoryFile): {
  runs: LatencyHistoryEntry[]
  totalSpikes: number
  totalRetries: number
  summaryLine: string
  lines: string[]
} {
  const recent = history.runs.slice(-LATENCY_HISTORY_REPORT_RUNS)
  const totalSpikes = recent.reduce((sum, row) => sum + row.spikes, 0)
  const totalRetries = recent.reduce((sum, row) => sum + row.retries, 0)
  const lines = recent.map(
    (row) =>
      `TOOL_GROUP_LATENCY_HISTORY_RUN run=${row.run} generatedAt=${row.generatedAt} environmentP95Ms=${row.environmentP95Ms ?? 'Infinity'} verdict=${row.verdict} failed=${row.failedChecks} spikes=${row.spikes} retries=${row.retries}`,
  )
  const summaryLine =
    `TOOL_GROUP_LATENCY_HISTORY runs=${recent.length} stored=${history.runs.length} maxEntries=${history.maxEntries} ` +
    `windowSpikes=${totalSpikes} windowRetries=${totalRetries} lastRun=${recent[recent.length - 1]?.run ?? 'none'}`
  return { runs: recent, totalSpikes, totalRetries, summaryLine, lines }
}
