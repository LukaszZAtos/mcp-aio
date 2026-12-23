export interface CronPreviewResult {
  ok: true
  expression: string
  fromIso: string
  nextRunsUtc: string[]
  downtimeWindow: {
    startIso: string
    endIso: string
    missedRunsCount: number
    missedRunsSample: string[]
    catchUpMissedRuns: boolean
    effectiveAction: 'none' | 'run_once_on_recovery' | 'skip_and_wait_for_next'
  } | null
}

export interface CronPreviewError {
  ok: false
  error: string
}

const MAX_DOWNTIME_DAYS = 31
const MAX_STEP_MINUTES = 60 * 24 * 366 // 1 year search cap

function parseField(raw: string, min: number, max: number): Set<number> | null {
  const out = new Set<number>()
  for (const part of raw.split(',')) {
    const trimmed = part.trim()
    if (!trimmed) return null
    const [rangePart, stepPart] = trimmed.split('/')
    if (trimmed.split('/').length > 2) return null
    const step = stepPart === undefined ? 1 : Number.parseInt(stepPart, 10)
    if (!Number.isInteger(step) || step < 1 || step > max - min + 1) return null

    let start = min
    let end = max
    if (rangePart === '*') {
      // full range
    } else if (rangePart!.includes('-')) {
      const [aStr, bStr] = rangePart!.split('-')
      if (rangePart!.split('-').length !== 2) return null
      start = Number.parseInt(aStr!, 10)
      end = Number.parseInt(bStr!, 10)
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < min || end > max || start > end) {
        return null
      }
    } else {
      const val = Number.parseInt(rangePart!, 10)
      if (!Number.isInteger(val) || val < min || val > max) return null
      start = val
      end = stepPart === undefined ? val : max
    }

    for (let v = start; v <= end; v += step) {
      out.add(v)
    }
  }
  return out.size > 0 ? out : null
}

interface ParsedCron {
  minutes: Set<number>
  hours: Set<number>
  dom: Set<number>
  months: Set<number>
  dow: Set<number>
  domWild: boolean
  dowWild: boolean
}

function parseCron(expression: string): ParsedCron | null {
  const parts = expression.trim().split(/\s+/)
  if (parts.length !== 5) return null
  const minutes = parseField(parts[0]!, 0, 59)
  const hours = parseField(parts[1]!, 0, 23)
  const dom = parseField(parts[2]!, 1, 31)
  const months = parseField(parts[3]!, 1, 12)
  const rawDow = parseField(parts[4]!, 0, 7)
  if (!minutes || !hours || !dom || !months || !rawDow) return null
  const dow = new Set<number>()
  for (const d of rawDow) dow.add(d === 7 ? 0 : d)
  return {
    minutes,
    hours,
    dom,
    months,
    dow,
    domWild: parts[2] === '*',
    dowWild: parts[4] === '*',
  }
}

function matchesCron(parsed: ParsedCron, date: Date): boolean {
  if (!parsed.months.has(date.getUTCMonth() + 1)) return false
  if (!parsed.hours.has(date.getUTCHours())) return false
  if (!parsed.minutes.has(date.getUTCMinutes())) return false
  const domOk = parsed.dom.has(date.getUTCDate())
  const dowOk = parsed.dow.has(date.getUTCDay())
  if (parsed.domWild && parsed.dowWild) return true
  if (parsed.domWild) return dowOk
  if (parsed.dowWild) return domOk
  return domOk || dowOk
}

/**
 * Zero-mutation UTC 5-field cron schedule preview with optional downtime
 * simulation matching PR #9's `catchUpMissedRuns` contract.
 */
export function previewCronSchedule(opts: {
  expression: string
  count?: number
  fromIso?: string
  downtimeStartIso?: string
  downtimeEndIso?: string
  catchUpMissedRuns?: boolean
}): CronPreviewResult | CronPreviewError {
  const expression = (opts.expression ?? '').trim()
  const parsed = parseCron(expression)
  if (!parsed) {
    return { ok: false, error: `Invalid 5-field cron expression "${expression}".` }
  }
  const count = Math.max(1, Math.min(Math.trunc(opts.count ?? 5), 25))
  const baseDate = opts.fromIso ? new Date(opts.fromIso) : new Date()
  if (Number.isNaN(baseDate.getTime())) {
    return { ok: false, error: 'Invalid fromIso timestamp.' }
  }

  // Advance to the next whole UTC minute strictly after baseDate.
  const cursor = new Date(baseDate.getTime())
  cursor.setUTCSeconds(0, 0)
  cursor.setUTCMinutes(cursor.getUTCMinutes() + 1)

  const nextRunsUtc: string[] = []
  for (let i = 0; i < MAX_STEP_MINUTES && nextRunsUtc.length < count; i++) {
    if (matchesCron(parsed, cursor)) {
      nextRunsUtc.push(cursor.toISOString())
    }
    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1)
  }

  let downtimeWindow: CronPreviewResult['downtimeWindow'] = null
  if (opts.downtimeStartIso || opts.downtimeEndIso) {
    if (!opts.downtimeStartIso || !opts.downtimeEndIso) {
      return { ok: false, error: 'Provide both downtimeStartIso and downtimeEndIso.' }
    }
    const start = new Date(opts.downtimeStartIso)
    const end = new Date(opts.downtimeEndIso)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return { ok: false, error: 'Invalid downtime timestamp.' }
    }
    if (end.getTime() <= start.getTime()) {
      return { ok: false, error: 'downtimeEndIso must be after downtimeStartIso.' }
    }
    const maxMs = MAX_DOWNTIME_DAYS * 86_400_000
    if (end.getTime() - start.getTime() > maxMs) {
      return { ok: false, error: `Downtime window cannot exceed ${MAX_DOWNTIME_DAYS} days.` }
    }

    const dc = new Date(start.getTime())
    dc.setUTCSeconds(0, 0)
    if (dc.getTime() <= start.getTime()) {
      dc.setUTCMinutes(dc.getUTCMinutes() + 1)
    }
    let missedRunsCount = 0
    const missedRunsSample: string[] = []
    while (dc.getTime() <= end.getTime()) {
      if (matchesCron(parsed, dc)) {
        missedRunsCount++
        if (missedRunsSample.length < 10) {
          missedRunsSample.push(dc.toISOString())
        }
      }
      dc.setUTCMinutes(dc.getUTCMinutes() + 1)
    }

    const catchUpMissedRuns = opts.catchUpMissedRuns === true
    const effectiveAction = missedRunsCount === 0
      ? 'none'
      : catchUpMissedRuns
        ? 'run_once_on_recovery'
        : 'skip_and_wait_for_next'

    downtimeWindow = {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      missedRunsCount,
      missedRunsSample,
      catchUpMissedRuns,
      effectiveAction,
    }
  }

  return {
    ok: true,
    expression,
    fromIso: baseDate.toISOString(),
    nextRunsUtc,
    downtimeWindow,
  }
}
