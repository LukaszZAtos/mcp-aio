import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

import { canonicalJson } from './canonical.js'

/**
 * R219 (G3 part 1): pin the published tool definitions and skill texts.
 *
 * The digest is a SHA-256 over the canonical list of tool definitions: name,
 * title, description, input schema, output schema, annotations and icons.
 * Pinning the whole definition (OWASP MCP Security Cheat Sheet, section 2)
 * means a flipped `destructiveHint`, a changed parameter schema, a renamed
 * title or a swapped icon URL also changes the digest. R499: `title` and
 * `icons` were missing, so the published wire title never matched the pin. It is
 * stored in `console/surface-pin.json`, so a release manifest (R211) can include
 * the file and its digest. A client or bridge that sees a different digest gets
 * a warning; nothing is blocked and no signature is enforced.
 */
export interface ToolDescriptionEntry {
  name: string
  title?: string
  description?: string
  inputSchema?: unknown
  outputSchema?: unknown
  annotations?: Record<string, unknown> | null
  /** R499: the published icon list is part of the tool definition. */
  icons?: unknown
}

export interface SkillDescriptionEntry {
  uri: string
  name: string
  description: string
  text: string
}

export interface SurfacePin {
  schemaVersion: 1
  algorithm: 'sha256'
  toolDescriptionsDigest: string
  skillsDigest: string
  toolCount: number
  skillCount: number
}

export interface SurfacePinMismatch {
  surface: 'tools' | 'skills'
  expected: string
  actual: string
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

export function computeToolDescriptionsDigest(entries: ToolDescriptionEntry[]): string {
  const canonical = entries
    .map((entry) => ({
      name: entry.name,
      title: entry.title ?? '',
      description: entry.description ?? '',
      inputSchema: entry.inputSchema ?? null,
      outputSchema: entry.outputSchema ?? null,
      annotations: entry.annotations ?? {},
      icons: entry.icons ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return sha256Hex(canonicalJson(canonical))
}

export function computeSkillsDigest(entries: SkillDescriptionEntry[]): string {
  const canonical = entries
    .map((entry) => ({
      uri: entry.uri,
      name: entry.name,
      description: entry.description,
      sha256: sha256Hex(entry.text),
    }))
    .sort((a, b) => a.uri.localeCompare(b.uri))
  return sha256Hex(canonicalJson(canonical))
}

export function buildSurfacePin(input: {
  tools: ToolDescriptionEntry[]
  skills: SkillDescriptionEntry[]
}): SurfacePin {
  return {
    schemaVersion: 1,
    algorithm: 'sha256',
    toolDescriptionsDigest: computeToolDescriptionsDigest(input.tools),
    skillsDigest: computeSkillsDigest(input.skills),
    toolCount: input.tools.length,
    skillCount: input.skills.length,
  }
}

export function verifySurfacePin(
  pin: SurfacePin,
  observed: { tools: ToolDescriptionEntry[]; skills: SkillDescriptionEntry[] },
): { ok: boolean; mismatches: SurfacePinMismatch[] } {
  const mismatches: SurfacePinMismatch[] = []
  const actualTools = computeToolDescriptionsDigest(observed.tools)
  if (actualTools !== pin.toolDescriptionsDigest) {
    mismatches.push({ surface: 'tools', expected: pin.toolDescriptionsDigest, actual: actualTools })
  }
  const actualSkills = computeSkillsDigest(observed.skills)
  if (actualSkills !== pin.skillsDigest) {
    mismatches.push({ surface: 'skills', expected: pin.skillsDigest, actual: actualSkills })
  }
  return { ok: mismatches.length === 0, mismatches }
}

export async function readSurfacePin(path: string): Promise<SurfacePin | null> {
  try {
    const raw = await readFile(path, 'utf8')
    const parsed = JSON.parse(raw) as Partial<SurfacePin>
    if (
      parsed.schemaVersion !== 1 ||
      parsed.algorithm !== 'sha256' ||
      typeof parsed.toolDescriptionsDigest !== 'string' ||
      typeof parsed.skillsDigest !== 'string' ||
      typeof parsed.toolCount !== 'number' ||
      typeof parsed.skillCount !== 'number'
    ) {
      return null
    }
    return parsed as SurfacePin
  } catch {
    return null
  }
}
