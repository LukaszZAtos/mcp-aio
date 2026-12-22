import { readFile } from 'node:fs/promises'
import { POISONING_CLASSES } from '../../agent-env-mcp-server/src/lib/poisoning-scanner.js'
import type { PoisoningClass, PoisoningSurface } from '../../agent-env-mcp-server/src/lib/poisoning-scanner.js'
import type { SurfaceExemption } from '../../agent-env-mcp-server/src/lib/surface-scan.js'

const SURFACES = new Set<PoisoningSurface>(['tool', 'skill', 'bridge'])
const CLASSES = new Set<string>(POISONING_CLASSES)

/**
 * Loads exact, reasoned surface-scan exemptions from JSON. Every entry must
 * name one surface item, one class and a written reason; wildcards are not
 * supported, so an exemption cannot hide a new tool or a new finding class.
 */
export async function loadSurfaceExemptions(path: string): Promise<SurfaceExemption[]> {
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`surface exemption file is missing: ${path}`)
    }
    throw error
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new Error(`surface exemption file is not valid JSON: ${(error as Error).message}`)
  }
  const root = parsed as { schemaVersion?: unknown; exemptions?: unknown }
  if (!root || root.schemaVersion !== 1 || !Array.isArray(root.exemptions)) {
    throw new Error('surface exemption file must have schemaVersion 1 and an exemptions array')
  }
  const exemptions: SurfaceExemption[] = []
  const seen = new Set<string>()
  for (const [index, value] of root.exemptions.entries()) {
    const entry = value as Record<string, unknown>
    if (!entry || typeof entry !== 'object') {
      throw new Error(`surface exemption ${index} must be an object`)
    }
    const surface = entry.surface
    const name = entry.name
    const cls = entry.class
    const reason = entry.reason
    if (typeof surface !== 'string' || !SURFACES.has(surface as PoisoningSurface)) {
      throw new Error(`surface exemption ${index} has an unknown surface`)
    }
    if (typeof name !== 'string' || name.trim().length === 0) {
      throw new Error(`surface exemption ${index} needs a non-empty name`)
    }
    if (typeof cls !== 'string' || !CLASSES.has(cls)) {
      throw new Error(`surface exemption ${index} has an unknown class`)
    }
    if (typeof reason !== 'string' || reason.trim().length < 10) {
      throw new Error(`surface exemption ${index} needs a written reason of at least 10 characters`)
    }
    const key = `${surface}\n${name}\n${cls}`
    if (seen.has(key)) throw new Error(`surface exemption ${index} duplicates ${surface}/${name}/${cls}`)
    seen.add(key)
    exemptions.push({
      surface: surface as PoisoningSurface,
      name,
      class: cls as PoisoningClass,
      reason: reason.trim(),
    })
  }
  return exemptions
}
