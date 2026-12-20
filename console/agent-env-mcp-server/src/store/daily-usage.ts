// Keep only current-day totals for entries evicted from the detailed history.
// Persist in the same atomic write so a restart cannot count an entry twice.
export type DailyUsage = {
  day: string
  totals: Array<{ id: string; label: string; amount: number }>
}

export type ActivityHistory<T> = { records: T[]; evicted?: DailyUsage }

export function includeEvictions<T>(
  previous: DailyUsage | undefined,
  removed: T[],
  fields: (record: T) => [string, string, string, number],
  day = new Date().toISOString().slice(0, 10),
): DailyUsage | undefined {
  const totals = previous?.day === day && Array.isArray(previous.totals) ? previous.totals : []
  if (!removed.length) return totals.length ? { day, totals } : undefined
  const byIdentity = new Map(totals.map(item => [JSON.stringify([item.id, item.label]), item]))
  for (const record of removed) {
    const [stamp, id, label, amount] = fields(record)
    const time = Date.parse(stamp)
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== day || !Number.isFinite(amount)) continue
    const key = JSON.stringify([id, label])
    byIdentity.set(key, { id, label, amount: (byIdentity.get(key)?.amount ?? 0) + amount })
  }
  return byIdentity.size ? { day, totals: [...byIdentity.values()] } : undefined
}

export function evictedToday(usage: DailyUsage | undefined, now: number, owns: (id: string, label: string) => boolean) {
  if (usage?.day !== new Date(now).toISOString().slice(0, 10) || !Array.isArray(usage.totals)) return 0
  return usage.totals.reduce((sum, item) =>
    owns(item.id, item.label) && Number.isFinite(item.amount) ? sum + item.amount : sum, 0)
}
