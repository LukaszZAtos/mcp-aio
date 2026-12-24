/**
 * Deterministic skill resolution (SKILL-TRIGGERS-1, faza 4 planu `docs/ecc-parity-plan.md`).
 *
 * An agent that starts a task has to decide which SKILL.md to load. Today that is either the
 * whole list (too many tokens) or an embedding search (good recall, no explanation, and a
 * different answer on every model change). ECC solves it with per-skill trigger phrases and a
 * plain string matcher; that is cheap, inspectable and stable across restarts.
 *
 * Design rules, in order of importance:
 *   1. No model, no randomness: same task + same skills ⇒ same answer.
 *   2. Explain the score: every point is attributable to a matched phrase, so a wrong answer
 *      can be debugged by reading the output.
 *   3. Never invent a match: below the threshold the answer is an empty list plus a hint to
 *      use semantic search, because a wrong skill costs more than no skill.
 */
import type { SkillMeta } from '../store/skills.js'

/** Words that appear in almost every task and would rank everything equally. */
const STOPWORDS = new Set([
  'a',
  'aby',
  'albo',
  'oraz',
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'into',
  'na',
  'do',
  'dla',
  'jak',
  'jest',
  'sie',
  'sie',
  'to',
  'te',
  'ten',
  'ta',
  'w',
  'we',
  'z',
  'ze',
  'sie',
  'oraz',
  'nie',
  'po',
  'przez',
  'przy',
  'od',
  'za',
  'so',
  'ze',
  'bedzie',
])

export interface ResolvedSkill {
  slug: string
  name: string
  score: number
  /** Human-readable reasons, one per matched trigger or token; capped for output size. */
  matched: string[]
  triggers: string[]
  description: string
}

export interface ResolveResult {
  matches: ResolvedSkill[]
  /** Lowest score at which a skill is reported; makes the threshold explicit instead of magic. */
  threshold: number
  /** Set when nothing matched, so the caller knows to fall back to semantic search. */
  hint: string | null
}

/** A trigger or token worth reporting must carry at least this many characters. */
const MIN_TOKEN_CHARS = 3
/** Trigger phrase hit: the strongest signal, because an operator wrote it for exactly this. */
const TRIGGER_WEIGHT = 5
/** Skill name hit: the name is a summary of the procedure. */
const NAME_WEIGHT = 3
/** Description hit: weak signal, only breaks ties between skills already on the board. */
const DESCRIPTION_WEIGHT = 1

/**
 * Diacritics are folded to ASCII before matching so the same Polish word written with and
 * without diacritics lands on one token; the server keeps every agent-facing string plain
 * ASCII, so the stopword list is readable too.
 */
function foldAscii(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function tokenize(text: string): string[] {
  return foldAscii(text)
    .split(/[^a-z0-9._-]+/i)
    .map((token) => token.replace(/^[._-]+|[._-]+$/g, ''))
    .filter((token) => token.length >= MIN_TOKEN_CHARS && !STOPWORDS.has(token))
}

function containsPhrase(haystack: string, phrase: string): boolean {
  if (phrase.length < MIN_TOKEN_CHARS) return false
  const at = haystack.indexOf(phrase)
  if (at === -1) return false
  // Word-ish boundary: `git` must not match inside `digital`, but a trigger may contain spaces.
  const before = at === 0 ? '' : haystack[at - 1] ?? ''
  const afterIdx = at + phrase.length
  const after = afterIdx >= haystack.length ? '' : haystack[afterIdx] ?? ''
  const isBoundary = (ch: string): boolean => ch === '' || !/[a-z0-9]/i.test(ch)
  return isBoundary(before) && isBoundary(after)
}

/**
 * Score one skill against a task. Exported separately from `resolveSkills` so a test can pin
 * a single skill's score without building a whole registry.
 */
export function scoreSkill(skill: Pick<SkillMeta, 'name' | 'slug' | 'description' | 'triggers'>, task: string): {
  score: number
  matched: string[]
} {
  const haystack = ` ${foldAscii(task)} `
  const matched: string[] = []
  let score = 0

  for (const trigger of (skill.triggers ?? []).map(foldAscii)) {
    if (containsPhrase(haystack, trigger)) {
      score += TRIGGER_WEIGHT
      matched.push(`trigger:${trigger}`)
    }
  }

  const nameTokens = tokenize(skill.name)
  const slugTokens = tokenize(skill.slug.replace(/-/g, ' '))
  for (const token of new Set([...nameTokens, ...slugTokens])) {
    if (containsPhrase(haystack, token)) {
      score += NAME_WEIGHT
      matched.push(`name:${token}`)
    }
  }

  for (const token of new Set(tokenize(skill.description ?? ''))) {
    if (containsPhrase(haystack, token)) {
      score += DESCRIPTION_WEIGHT
      matched.push(`description:${token}`)
    }
  }

  return { score, matched }
}

export function resolveSkills(
  skills: Array<Pick<SkillMeta, 'name' | 'slug' | 'description' | 'triggers'>>,
  task: string,
  options: { limit?: number; minScore?: number } = {},
): ResolveResult {
  const limit = Math.max(1, Math.min(options.limit ?? 5, 20))
  const threshold = Math.max(1, options.minScore ?? TRIGGER_WEIGHT)
  const trimmed = task.trim()
  if (!trimmed) {
    return { matches: [], threshold, hint: 'Empty task: pass the actual task text so triggers can be matched.' }
  }

  const scored: ResolvedSkill[] = []
  for (const skill of skills) {
    const { score, matched } = scoreSkill(skill, trimmed)
    if (score < threshold) continue
    scored.push({
      slug: skill.slug,
      name: skill.name,
      score,
      matched: matched.slice(0, 8),
      triggers: skill.triggers ?? [],
      description: skill.description ?? '',
    })
  }

  // Ties are broken by name so the answer does not depend on directory order.
  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  const matches = scored.slice(0, limit)
  return {
    matches,
    threshold,
    hint:
      matches.length === 0
        ? 'No skill trigger matched. Use skill_semantic_search for a fuzzy lookup, or add `triggers:` to the relevant SKILL.md.'
        : null,
  }
}
