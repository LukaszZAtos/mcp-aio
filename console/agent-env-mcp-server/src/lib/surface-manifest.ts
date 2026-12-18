import type { SurfacePin } from './surface-pin.js'

/**
 * R228 / T14: surface digests in the release/server manifest, warn-only.
 *
 * The manifest carries the SHA-256 digests of the built-in tool descriptions
 * and published skill texts (the same pair as `console/surface-pin.json`,
 * R219). A client, cache or bridge observation is compared with that entry.
 * A match is silent, a different digest produces a warning, and a missing
 * manifest entry produces a warning. Nothing here throws or blocks a call.
 */
export interface SurfaceDigestEntry {
  toolDescriptionsDigest: string
  skillsDigest: string
  toolCount?: number
  skillCount?: number
  bridgeDescriptionsDigest?: string
}

export type SurfaceDigestSurface = 'tools' | 'skills' | 'bridge'

export interface SurfaceDigestObservation {
  /** Where the observed digest came from, for example `client tools/list`. */
  source: string
  toolDescriptionsDigest?: string | null
  skillsDigest?: string | null
  bridgeDescriptionsDigest?: string | null
}

export interface SurfaceDigestWarning {
  code: 'digest_mismatch' | 'digest_missing'
  source: string
  surface: SurfaceDigestSurface
  expected: string | null
  actual: string | null
  message: string
}

export interface SurfaceDigestCheck {
  ok: boolean
  warnings: SurfaceDigestWarning[]
}

const HEX64 = /^[a-f0-9]{64}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function validDigest(value: unknown): string | null {
  return typeof value === 'string' && HEX64.test(value) ? value : null
}

/** Build the optional manifest surface entry from the R219 surface pin. */
export function surfaceDigestEntry(pin: SurfacePin | null | undefined): SurfaceDigestEntry | null {
  if (!pin) return null
  const tools = validDigest(pin.toolDescriptionsDigest)
  const skills = validDigest(pin.skillsDigest)
  if (!tools || !skills) return null
  return {
    toolDescriptionsDigest: tools,
    skillsDigest: skills,
    ...(typeof pin.toolCount === 'number' && Number.isInteger(pin.toolCount) ? { toolCount: pin.toolCount } : {}),
    ...(typeof pin.skillCount === 'number' && Number.isInteger(pin.skillCount) ? { skillCount: pin.skillCount } : {}),
  }
}

/**
 * Read the optional surface digest entry from a release manifest or signed
 * server manifest. Both `{ surface: { ... } }` and top-level digest fields are
 * accepted so older and newer documents can be compared.
 */
export function extractManifestSurface(document: unknown): Partial<SurfaceDigestEntry> | null {
  if (!isRecord(document)) return null
  const source = isRecord(document.surface) ? document.surface : document
  const out: Partial<SurfaceDigestEntry> = {}
  const tools = validDigest(source.toolDescriptionsDigest)
  const skills = validDigest(source.skillsDigest)
  const bridge = validDigest(source.bridgeDescriptionsDigest)
  if (tools) out.toolDescriptionsDigest = tools
  if (skills) out.skillsDigest = skills
  if (bridge) out.bridgeDescriptionsDigest = bridge
  if (typeof source.toolCount === 'number' && Number.isInteger(source.toolCount)) out.toolCount = source.toolCount
  if (typeof source.skillCount === 'number' && Number.isInteger(source.skillCount)) out.skillCount = source.skillCount
  return Object.keys(out).length > 0 ? out : null
}

/**
 * Compare observed client/cache/bridge digests with the manifest surface entry.
 * Returns warnings only; callers decide how to display them (never a block).
 */
export function compareSurfaceDigests(
  manifest: unknown,
  observations: SurfaceDigestObservation[],
): SurfaceDigestCheck {
  const surface = extractManifestSurface(manifest)
  const warnings: SurfaceDigestWarning[] = []
  const surfaces: Array<{ surface: SurfaceDigestSurface; key: keyof SurfaceDigestObservation }> = [
    { surface: 'tools', key: 'toolDescriptionsDigest' },
    { surface: 'skills', key: 'skillsDigest' },
    { surface: 'bridge', key: 'bridgeDescriptionsDigest' },
  ]
  for (const observation of observations) {
    const source = observation.source || 'observation'
    for (const { surface: name, key } of surfaces) {
      const actualRaw = observation[key]
      // Only compare a surface the observer actually reports. A bridge/cache
      // observation reports just its own surface; the tool and skill
      // observations report their own pair.
      if (actualRaw === undefined) continue
      const expected = surface ? validDigest(surface[key as keyof Partial<SurfaceDigestEntry>]) : null
      const actual = validDigest(actualRaw)
      if (!expected) {
        const detail = surface
          ? `release manifest has no ${name} digest entry`
          : 'release manifest has no surface digest entry'
        warnings.push({
          code: 'digest_missing',
          source,
          surface: name,
          expected: null,
          actual,
          message: `${source}: ${detail}`,
        })
        continue
      }
      if (!actual) {
        warnings.push({
          code: 'digest_missing',
          source,
          surface: name,
          expected,
          actual: null,
          message: `${source}: ${name} digest is missing or malformed`,
        })
        continue
      }
      if (actual !== expected) {
        warnings.push({
          code: 'digest_mismatch',
          source,
          surface: name,
          expected,
          actual,
          message: `${source}: ${name} digest differs from the release manifest (manifest ${expected.slice(0, 12)}…, observed ${actual.slice(0, 12)}…)`,
        })
      }
    }
  }
  return { ok: warnings.length === 0, warnings }
}
