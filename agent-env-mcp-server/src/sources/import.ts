import type { Config } from '../config.js'
import type { SkillRecord, SkillStore } from '../store/skills.js'
import { fetchSkill } from './catalog.js'
import type { CatalogEntry, SourceRecord } from './types.js'

/** A local skill, or one from another source, is never replaced without a flag. */
export class ImportConflictError extends Error {
  constructor(
    readonly skillName: string,
    readonly existingSource: string | null,
  ) {
    super(
      `A skill named "${skillName}" already exists and ${existingSource ? `came from ${existingSource}` : 'was written here'}.`,
    )
    this.name = 'ImportConflictError'
  }
}

export interface ImportOutcome {
  status: 'created' | 'updated'
  record: SkillRecord
  provenance: string
  ref: string | null
  skippedFiles: string[]
}

/**
 * The one path from a catalog entry to a skill folder, shared by skill_import,
 * skill_sync and the dashboard's Sources tab. Provenance is written into the
 * frontmatter, which is what makes a later pull an update instead of a
 * silent overwrite.
 */
export async function importSkillEntry(input: {
  source: SourceRecord
  entry: CatalogEntry
  skills: SkillStore
  config: Config
  agent: string | null
  overwrite: boolean
}): Promise<ImportOutcome> {
  const remote = await fetchSkill(input.source, input.entry, input.config)
  const existing = await input.skills.read(remote.name)
  if (existing && existing.source !== remote.provenance && !input.overwrite) {
    throw new ImportConflictError(remote.name, existing.source)
  }
  const { record } = await input.skills.save({
    name: remote.name,
    description: remote.description || input.entry.description || `Imported from ${input.source.id}`,
    instructions: remote.instructions,
    files: remote.files,
    overwrite: true,
    ...(input.agent ? { author: input.agent } : {}),
    source: remote.provenance,
    sourceUrl: remote.sourceUrl ?? input.entry.url ?? undefined,
  })
  return {
    status: existing ? 'updated' : 'created',
    record,
    provenance: remote.provenance,
    ref: remote.ref,
    skippedFiles: remote.skippedFiles,
  }
}

/** Picks the entry a name refers to, refusing an ambiguous match instead of guessing. */
export function entryFor(entries: CatalogEntry[], name: string, path?: string): CatalogEntry | null {
  const wanted = name.trim().toLowerCase()
  const matches = entries.filter((entry) => {
    if (path && entry.path !== path) return false
    return entry.name.trim().toLowerCase() === wanted || entry.path.split('/').pop()?.toLowerCase() === wanted
  })
  if (matches.length === 1) return matches[0]!
  if (matches.length > 1) {
    const exact = matches.find((entry) => entry.name.trim().toLowerCase() === wanted)
    if (exact) return exact
  }
  return matches[0] ?? null
}
