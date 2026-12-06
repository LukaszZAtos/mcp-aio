import type { Config } from '../config.js'
import type { SkillRecord, SkillStore } from '../store/skills.js'
import type { CatalogEntry, SourceRecord } from '../store/sources.js'

export function entryFor(entries: CatalogEntry[], name: string): CatalogEntry | null {
  const needle = name.trim().toLowerCase()
  return (
    entries.find((e) => e.name.toLowerCase() === needle) ??
    entries.find((e) => e.name.toLowerCase().includes(needle)) ??
    null
  )
}

export async function importSkillEntry(options: {
  source: SourceRecord
  entry: CatalogEntry
  skills: SkillStore
  config: Config
  agent?: string
  overwrite?: boolean
}): Promise<SkillRecord> {
  let instructions = options.entry.instructions ?? ''
  if (!instructions && options.entry.url) {
    const res = await fetch(options.entry.url, {
      headers: { 'user-agent': `${options.config.name}/${options.config.version}` },
      signal: AbortSignal.timeout(options.config.fetchTimeoutMs),
    })
    if (!res.ok) {
      throw new Error(`Failed to download skill "${options.entry.name}" (HTTP ${res.status}).`)
    }
    instructions = await res.text()
  }
  if (!instructions.trim()) {
    instructions = `# ${options.entry.name}\n\n${options.entry.description || 'Imported skill.'}`
  }

  const saved = await options.skills.save({
    name: options.entry.name,
    description: options.entry.description || `Imported from ${options.source.label}`,
    instructions,
    overwrite: options.overwrite ?? true,
    author: options.agent ?? options.config.agentLabel,
    source: options.source.id,
    sourceUrl: options.entry.url ?? options.source.target,
    reason: `Imported from source ${options.source.label}`,
  })
  return saved.record
}
