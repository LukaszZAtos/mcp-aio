export interface MemoryThresholdCheck {
  metric: string
  actual: number
  limit: number
  ok: boolean
  /** R561: comparison baseline used for the ratio check (e.g. GC baseline floor). */
  baselineMb?: number
  /** R561: unfloored ratio percentage for the gate log. */
  rawActual?: number
}

export interface MemorySpread {
  samples: number
  values?: number[]
  min: number
  median: number
  p95: number
  max: number
  spread: number
  stdev: number
}

export interface MemoryLoadReport {
  generatedAt: string
  environment: {
    node: string
    platform: string
    release: string
    arch: string
    cpus: number
    totalMemMb: number
  }
  methodology: {
    command: string
    calls: number
    sessions: number
    step: number
    tools: string[]
    serverCommand: string
    measurement: string
  }
  rssAfterStartMb: number
  rssByCall: Array<{ calls: number; rssMb: number }>
  rssAfter100Mb: number
  rssAfter500Mb: number | null
  rssAfter1000Mb: number | null
  rssAfterFinalCallsMb: number
  rssAfterSessionsMb: number
  rssAfterGcMb: number
  growthFinalVs100Pct: number
  checks: MemoryThresholdCheck[]
  sampleCount?: number
  samplePolicy?: string
  sampleSpread?: Record<string, MemorySpread>
}

export const MEMORY_SECTION_START = '<!-- memory-load:start -->'
export const MEMORY_SECTION_END = '<!-- memory-load:end -->'

function fmt(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toFixed(1)
}

export function renderMemorySection(report: MemoryLoadReport): string {
  const lines: string[] = []
  lines.push(MEMORY_SECTION_START)
  lines.push('## Memory load test (R14)')
  lines.push('')
  lines.push(
    `Generated ${report.generatedAt} by \`npx tsx scripts/memory-load.mts\` on Node ${report.environment.node} (${report.environment.platform} ${report.environment.arch}, ${report.environment.cpus} CPUs).`,
  )
  lines.push(
    `Server: \`${report.methodology.serverCommand}\`; ${report.methodology.calls} mixed calls (${report.methodology.tools.join(', ')}) and ${report.methodology.sessions} extra sessions. RSS is the child process RSS from \`/proc/<pid>/status\` (fallback \`ps\`).`,
    '',
  )
  if (report.sampleCount && report.sampleCount > 1) {
    lines.push(
      `Method: median of ${report.sampleCount} independent server processes (separate process per sample, fresh home and port). Thresholds are unchanged.`,
      '',
    )
    if (report.sampleSpread) {
      lines.push('| Metric | Samples | Min | Median | P95 | Max | Spread | Stdev |')
      lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
      for (const [metric, spread] of Object.entries(report.sampleSpread)) {
        lines.push(
          `| \`${metric}\` | ${spread.samples} | ${spread.min.toFixed(2)} | ${spread.median.toFixed(2)} | ${spread.p95.toFixed(2)} | ${spread.max.toFixed(2)} | ${spread.spread.toFixed(2)} | ${spread.stdev.toFixed(2)} |`,
        )
      }
      lines.push('')
    }
  }
  lines.push('| Point | RSS (MB) |')
  lines.push('| --- | ---: |')
  lines.push(`| After start (initialize) | ${fmt(report.rssAfterStartMb)} |`)
  for (const point of report.rssByCall) {
    lines.push(`| After ${point.calls} calls | ${fmt(point.rssMb)} |`)
  }
  lines.push(`| After ${report.methodology.sessions} extra sessions | ${fmt(report.rssAfterSessionsMb)} |`)
  lines.push(`| After forced GC | ${fmt(report.rssAfterGcMb)} |`)
  lines.push('')
  lines.push(`Growth from 100 calls to ${report.methodology.calls} calls: **${report.growthFinalVs100Pct.toFixed(1)}%** (limit ≤ 15%).`)
  lines.push('')
  lines.push('| Check | Actual | Limit | Result |')
  lines.push('| --- | ---: | ---: | --- |')
  for (const check of report.checks) {
    const unit = check.metric.endsWith('Pct') ? '%' : 'MB'
    lines.push(
      `| \`${check.metric}\` | ${check.actual.toFixed(1)} ${unit} | ≤ ${check.limit.toFixed(1)} ${unit} | ${check.ok ? 'PASS' : 'FAIL'} |`,
    )
  }
  const gcCheck = report.checks.find((check) => check.metric === 'rssAfterGcVsStartPct')
  if (gcCheck) {
    lines.push('')
    lines.push(`Memory trend: **${gcCheck.ok ? 'accepted' : 'rejected'}** (floored GC/start check ${gcCheck.ok ? 'PASS' : 'FAIL'}).`)
  }
  lines.push(MEMORY_SECTION_END)
  return `${lines.join('\n')}\n`
}

export function upsertMemorySection(markdown: string, section: string): string {
  const start = markdown.indexOf(MEMORY_SECTION_START)
  const end = markdown.indexOf(MEMORY_SECTION_END)
  if (start >= 0 && end > start) {
    return `${markdown.slice(0, start)}${section}${markdown.slice(end + MEMORY_SECTION_END.length)}`
  }
  return `${markdown.trimEnd()}\n\n${section}`
}
