/**
 * R11 capability gaps: current time and timezone conversion without any
 * external service. IANA zones come from Intl, so no timezone database is
 * bundled and no API key is needed.
 */
export interface TimeResult {
  timezone: string
  fromTimezone: string | null
  input: string | null
  iso: string
  date: string
  time: string
  formatted: string
  weekday: string
  offsetMinutes: number
  offset: string
  epochMs: number
  isDst: boolean
  warnings: string[]
}

interface WallTime {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'long',
    hourCycle: 'h23',
  })
}

export function assertTimeZone(timezone: string): string {
  const zone = timezone.trim()
  if (!zone) throw new Error('Timezone is empty. Pass an IANA name like Europe/Warsaw or UTC.')
  try {
    formatterFor(zone).format(new Date())
    return zone
  } catch {
    throw new Error(`Unknown IANA timezone "${timezone}". Use a name like Europe/Warsaw, America/New_York or UTC.`)
  }
}

function zonedParts(date: Date, timezone: string): WallTime & { weekday: string } {
  const parts = formatterFor(timezone).formatToParts(date)
  const read = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((part) => part.type === type)?.value ?? 0)
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second'),
    weekday: parts.find((part) => part.type === 'weekday')?.value ?? '',
  }
}

function asUtcMs(parts: WallTime): number {
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
}

function offsetMinutesAt(date: Date, timezone: string): number {
  const parts = zonedParts(date, timezone)
  return Math.round((asUtcMs(parts) - date.getTime()) / 60_000)
}

function wallToInstant(wall: WallTime, timezone: string): number {
  const guess = asUtcMs(wall)
  let instant = guess
  for (let i = 0; i < 3; i += 1) {
    const next = guess - offsetMinutesAt(new Date(instant), timezone) * 60_000
    if (next === instant) break
    instant = next
  }
  return instant
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function formatOffset(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-'
  const abs = Math.abs(offsetMinutes)
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

function validDateParts(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const probe = new Date(Date.UTC(year, month - 1, day))
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
}

function allOffsets(timezone: string, year: number): number[] {
  return [0, 3, 6, 9].map((month) => offsetMinutesAt(new Date(Date.UTC(year, month, 15, 12)), timezone))
}

export function convertTime(input: {
  time?: string
  timezone?: string
  fromTimezone?: string
  now?: Date
}): TimeResult {
  const targetZone = assertTimeZone(input.timezone ?? 'UTC')
  const sourceZone = input.fromTimezone ? assertTimeZone(input.fromTimezone) : null
  const now = input.now ?? new Date()
  const warnings: string[] = []
  const raw = input.time?.trim()
  let instantMs: number
  let fromZone: string | null = sourceZone

  if (!raw) {
    instantMs = now.getTime()
  } else {
    const isoWithZone = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\s*(Z|[+-]\d{2}:?\d{2})$/i.exec(raw)
    const isoNaive = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw)
    const clockOnly = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw)
    if (isoWithZone) {
      const normalized = raw.replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
      instantMs = Date.parse(normalized)
      if (!Number.isFinite(instantMs)) throw new Error(`Could not parse time "${raw}".`)
      fromZone = sourceZone ?? (isoWithZone[8] === 'Z' || isoWithZone[8] === 'z' ? 'UTC' : (isoWithZone[8] as string))
    } else if (isoNaive) {
      const wall: WallTime = {
        year: Number(isoNaive[1]),
        month: Number(isoNaive[2]),
        day: Number(isoNaive[3]),
        hour: Number(isoNaive[4] ?? 0),
        minute: Number(isoNaive[5] ?? 0),
        second: Number(isoNaive[6] ?? 0),
      }
      if (!validDateParts(wall.year, wall.month, wall.day) || wall.hour > 23 || wall.minute > 59 || wall.second > 59) {
        throw new Error(`Invalid date or time "${raw}".`)
      }
      const source = sourceZone ?? targetZone
      fromZone = source
      instantMs = wallToInstant(wall, source)
      const check = zonedParts(new Date(instantMs), source)
      if (check.year !== wall.year || check.month !== wall.month || check.day !== wall.day || check.hour !== wall.hour || check.minute !== wall.minute) {
        warnings.push(`Local time ${raw} does not exist as written in ${source} (DST change); converted to the nearest valid instant.`)
      }
    } else if (clockOnly) {
      const hour = Number(clockOnly[1])
      const minute = Number(clockOnly[2])
      const second = Number(clockOnly[3] ?? 0)
      if (hour > 23 || minute > 59 || second > 59) throw new Error(`Invalid clock time "${raw}".`)
      const source = sourceZone ?? targetZone
      fromZone = source
      const today = zonedParts(now, source)
      instantMs = wallToInstant({ year: today.year, month: today.month, day: today.day, hour, minute, second }, source)
    } else {
      throw new Error(
        `Could not parse time "${raw}". Use ISO 8601 ("2026-12-16T14:30:00+01:00"), a local date/time ("2026-12-16 14:30") or HH:MM.`,
      )
    }
  }

  const instant = new Date(instantMs)
  const zone = zonedParts(instant, targetZone)
  const offsetMinutes = offsetMinutesAt(instant, targetZone)
  const offsets = allOffsets(targetZone, zone.year)
  const isDst = offsets.some((value) => value !== offsets[0]) && offsetMinutes === Math.max(...offsets)
  const date = `${String(zone.year).padStart(4, '0')}-${pad(zone.month)}-${pad(zone.day)}`
  const time = `${pad(zone.hour)}:${pad(zone.minute)}:${pad(zone.second)}`
  return {
    timezone: targetZone,
    fromTimezone: fromZone,
    input: raw ?? null,
    iso: instant.toISOString(),
    date,
    time,
    formatted: `${date} ${time} ${targetZone} (${formatOffset(offsetMinutes)})`,
    weekday: zone.weekday,
    offsetMinutes,
    offset: formatOffset(offsetMinutes),
    epochMs: instantMs,
    isDst,
    warnings,
  }
}
