/**
 * Demo data is opt-in.
 *
 * Several stores ship a sample state so the console has something to show on a
 * first run. Those rows carry `_seed_` in their ids. A fresh home must not look
 * like a used one, so the rows are hidden unless `AGENT_ENV_DEMO=1`, and a
 * payload that still carries them says `demo: true`.
 */
export function demoMode(): boolean {
  const value = (process.env.AGENT_ENV_DEMO ?? '').trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes'
}

const SEED_MARKER = '_seed_'

function isSeedRow(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry !== 'string') continue
    if (!entry.includes(SEED_MARKER)) continue
    if (key === 'id' || key.endsWith('Id') || key.endsWith('Ids')) return true
    if (Array.isArray(entry) && entry.some((item) => typeof item === 'string' && item.includes(SEED_MARKER))) {
      return true
    }
  }
  return false
}

/**
 * Remove demo rows from a payload, at any depth. Arrays keep their order and
 * lose only the seed rows; objects lose only the seed keys.
 */
export function stripSeedEntries<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((entry) => !isSeedRow(entry))
      .map((entry) => stripSeedEntries(entry)) as unknown as T
  }
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'string' && entry.includes(SEED_MARKER) && (key === 'id' || key.endsWith('Id'))) {
      continue
    }
    out[key] = stripSeedEntries(entry)
  }
  return out as T
}

/** True when a payload still carries demo rows. */
export function hasSeedRows(value: unknown): boolean {
  return JSON.stringify(value ?? null).includes(SEED_MARKER)
}
