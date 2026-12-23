import { createHash } from 'node:crypto'

export interface SkillTriggerEntry {
  slug: string
  name: string
  description: string
  patterns: string[]
  source: 'hub' | 'local'
  updatedAt: string
}

export interface SkillTriggerManifest {
  schemaVersion: 1
  generatedAt: string
  skillCount: number
  triggeredSkillCount: number
  manifestSha256: string
  entries: SkillTriggerEntry[]
}

export interface SkillTriggerMatch {
  slug: string
  name: string
  description: string
  score: number
  matchedPatterns: string[]
  matchType: 'exact_phrase' | 'file_pattern' | 'keyword_match'
  source: 'hub' | 'local'
}

export interface SkillTriggerResolution {
  task: string
  matched: boolean
  matches: SkillTriggerMatch[]
  hint: string | null
  manifestSha256: string
}

const MAX_FRONTMATTER_BYTES = 16_384
const MAX_PATTERNS_PER_SKILL = 20
const MAX_PATTERN_CHARS = 120
const NO_MATCH_HINT = 'No deterministic skill trigger matched this task; fall back to skill_semantic_search or skill_list.'

function unquote(value: string): string {
  const trimmed = value.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

function addPattern(out: string[], raw: string): void {
  const clean = unquote(raw).slice(0, MAX_PATTERN_CHARS).trim()
  if (!clean) return
  if (out.length >= MAX_PATTERNS_PER_SKILL) return
  if (!out.some((existing) => existing.toLowerCase() === clean.toLowerCase())) {
    out.push(clean)
  }
}

/**
 * Parse `when:` and `triggers:` YAML frontmatter keys (inline `[a, b]` or
 * bullet list `- item`). Zero eval, bounded to 16 KiB and 20 patterns.
 */
export function parseSkillTriggerPatterns(markdown: string): string[] {
  if (!markdown || !markdown.startsWith('---')) return []
  const match = markdown.slice(0, MAX_FRONTMATTER_BYTES).match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!match) return []
  const lines = match[1]!.split(/\r?\n/)
  const out: string[] = []
  let active = false

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    if (active && trimmed.startsWith('-')) {
      addPattern(out, trimmed.slice(1))
      continue
    }

    const colon = rawLine.indexOf(':')
    if (colon <= 0) {
      active = false
      continue
    }
    const key = rawLine.slice(0, colon).trim().toLowerCase()
    const rawVal = rawLine.slice(colon + 1).trim()
    if (key !== 'when' && key !== 'triggers') {
      active = false
      continue
    }
    if (!rawVal) {
      active = true
      continue
    }
    active = false
    if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
      for (const item of rawVal.slice(1, -1).split(',')) {
        addPattern(out, item)
      }
    } else {
      addPattern(out, rawVal)
    }
  }
  return out
}

export function buildSkillTriggerManifest(
  skills: Array<{
    slug: string
    name: string
    description: string
    instructions: string
    rawMarkdown?: string
    source?: 'hub' | 'local'
    updatedAt?: string
  }>,
): SkillTriggerManifest {
  const entries: SkillTriggerEntry[] = skills
    .map((skill) => {
      const fromRaw = skill.rawMarkdown ? parseSkillTriggerPatterns(skill.rawMarkdown) : []
      const fromInstr = fromRaw.length > 0 ? [] : parseSkillTriggerPatterns(skill.instructions)
      const patterns = [...fromRaw, ...fromInstr]
      return {
        slug: skill.slug,
        name: skill.name,
        description: skill.description.slice(0, 240),
        patterns,
        source: skill.source ?? 'hub',
        updatedAt: skill.updatedAt ?? '',
      }
    })
    .sort((a, b) => a.slug.localeCompare(b.slug))

  const digestPayload = JSON.stringify({
    schemaVersion: 1,
    entries: entries.map((e) => ({ slug: e.slug, patterns: e.patterns })),
  })
  const manifestSha256 = createHash('sha256').update(digestPayload, 'utf8').digest('hex')

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    skillCount: entries.length,
    triggeredSkillCount: entries.filter((e) => e.patterns.length > 0).length,
    manifestSha256,
    entries,
  }
}

function isFileGlobPattern(pattern: string): boolean {
  return (
    pattern.includes('*') ||
    pattern.includes('/') ||
    /\.[a-z0-9]{1,8}$/i.test(pattern) ||
    pattern.toLowerCase() === 'dockerfile' ||
    pattern.toLowerCase() === 'makefile'
  )
}

function globMatchesTask(pattern: string, taskLower: string): boolean {
  const clean = pattern.toLowerCase().trim()
  if (!clean) return false
  if (clean.startsWith('*.')) {
    const ext = clean.slice(1) // e.g. ".sql"
    const escaped = ext.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`${escaped}(?:\\b|$|\\s|[,:;)])`, 'i').test(taskLower)
  }
  if (clean.endsWith('/*')) {
    const prefix = clean.slice(0, -1)
    return taskLower.includes(prefix)
  }
  if (clean.includes('*')) {
    const escaped = clean
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '[^\\s]*')
    return new RegExp(escaped, 'i').test(taskLower)
  }
  return taskLower.includes(clean)
}

function tokenizeSignificant(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9ąćęłńóśźż._-]+/i)
    .filter((tok) => tok.length >= 3)
}

export function resolveSkillTriggers(
  task: string,
  manifest: SkillTriggerManifest,
  opts?: { limit?: number },
): SkillTriggerResolution {
  const cleanTask = (task ?? '').trim()
  const taskLower = cleanTask.toLowerCase()
  const limit = Math.max(1, Math.min(opts?.limit ?? 10, 20))
  const taskTokens = tokenizeSignificant(taskLower)

  if (!cleanTask) {
    return {
      task: cleanTask,
      matched: false,
      matches: [],
      hint: NO_MATCH_HINT,
      manifestSha256: manifest.manifestSha256,
    }
  }

  const matches: SkillTriggerMatch[] = []

  for (const entry of manifest.entries) {
    if (entry.patterns.length === 0) continue
    let score = 0
    const matchedPatterns: string[] = []
    let bestType: SkillTriggerMatch['matchType'] = 'keyword_match'

    for (const pattern of entry.patterns) {
      const pLower = pattern.toLowerCase()
      if (isFileGlobPattern(pattern) && globMatchesTask(pattern, taskLower)) {
        score += 100
        matchedPatterns.push(pattern)
        bestType = 'file_pattern'
        continue
      }
      if (pLower.length >= 3 && taskLower.includes(pLower)) {
        score += 80
        matchedPatterns.push(pattern)
        if (bestType !== 'file_pattern') bestType = 'exact_phrase'
        continue
      }
      const pTokens = tokenizeSignificant(pLower)
      if (
        pTokens.length > 0 &&
        pTokens.every((pt) => taskTokens.some((tt) => tt === pt || tt.startsWith(pt) || pt.startsWith(tt)))
      ) {
        score += 50
        matchedPatterns.push(pattern)
      }
    }

    if (score > 0) {
      matches.push({
        slug: entry.slug,
        name: entry.name,
        description: entry.description,
        score,
        matchedPatterns,
        matchType: bestType,
        source: entry.source,
      })
    }
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return a.slug.localeCompare(b.slug)
  })

  const top = matches.slice(0, limit)
  return {
    task: cleanTask,
    matched: top.length > 0,
    matches: top,
    hint: top.length > 0 ? null : NO_MATCH_HINT,
    manifestSha256: manifest.manifestSha256,
  }
}
