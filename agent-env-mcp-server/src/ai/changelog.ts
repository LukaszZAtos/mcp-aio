/**
 * The local half of `changelog_draft`: parse the commits git printed, grouped by
 * conventional type, with breaking changes pulled out first.
 *
 * Grouping and rendering are pure functions of the log, so the facts a release
 * note states are always the facts in the repository; a model can reword them
 * but cannot add a commit that is not there.
 */

export interface CommitEntry {
  hash: string
  short: string
  author: string
  date: string
  /** The whole subject line as git printed it. */
  subject: string
  /** The subject without its `type(scope)!:` prefix. */
  description: string
  /** The conventional type, or `other` when the subject is free-form. */
  type: string
  scope: string | null
  breaking: boolean
  /** The `BREAKING CHANGE:` paragraph, when the commit body carried one. */
  breakNote: string | null
}

export interface ChangelogSection {
  type: string
  title: string
  entries: CommitEntry[]
}

export interface GroupedChangelog {
  breaking: CommitEntry[]
  sections: ChangelogSection[]
  counts: { commits: number; breaking: number; conventional: number }
}

const CONVENTIONAL = /^([A-Za-z]+)(?:\(([^)\n]+)\))?(!)?:\s+([\s\S]+)$/
const KNOWN_TYPES = new Set(['feat', 'fix', 'perf', 'refactor', 'docs', 'test', 'chore', 'build', 'ci', 'style', 'revert'])

// The order is the order a reader wants: what breaks first, then what is new,
// then what was repaired.
export const CHANGELOG_SECTIONS: Array<{ type: string; title: string }> = [
  { type: 'feat', title: 'Features' },
  { type: 'fix', title: 'Fixes' },
  { type: 'perf', title: 'Performance' },
  { type: 'refactor', title: 'Refactoring' },
  { type: 'docs', title: 'Documentation' },
  { type: 'test', title: 'Tests' },
  { type: 'chore', title: 'Chores' },
  { type: 'other', title: 'Other changes' },
]

// Types that are not a section of their own fold into `chore`, which is where a
// release note puts housekeeping.
const TYPE_SECTION: Record<string, string> = {
  build: 'chore',
  ci: 'chore',
  style: 'chore',
  revert: 'chore',
}

function cleanField(value: string | undefined): string {
  return (value ?? '').replace(/\s+$/, '')
}

/** Records are separated by `\x1e`, fields by `\x1f` (see the git call site). */
export function parseCommits(raw: string): CommitEntry[] {
  return raw
    .split('\u001e')
    .map((record) => record.replace(/^\n+/, '').replace(/\n+$/g, ''))
    .filter((record) => record.trim().length > 0)
    .map((record) => {
      const [hash = '', short = '', author = '', date = '', subject = '', body = ''] = record.split('\u001f')
      const line = cleanField(subject)
      const match = CONVENTIONAL.exec(line.trim())
      const breakMatch = /BREAKING[ -]CHANGE:\s*([^\n]+)/i.exec(body ?? '')
      if (!match) {
        return {
          hash: hash.trim(),
          short: short.trim(),
          author: cleanField(author),
          date: cleanField(date),
          subject: line,
          description: line,
          type: 'other',
          scope: null,
          breaking: /BREAKING[ -]CHANGE/i.test(body ?? ''),
          breakNote: breakMatch ? breakMatch[1].trim() : null,
        }
      }
      const type = match[1].toLowerCase()
      return {
        hash: hash.trim(),
        short: short.trim(),
        author: cleanField(author),
        date: cleanField(date),
        subject: line,
        description: match[4].trim(),
        type: KNOWN_TYPES.has(type) ? type : 'other',
        scope: match[2] ? match[2].trim() : null,
        breaking: Boolean(match[3]) || /BREAKING[ -]CHANGE/i.test(body ?? ''),
        breakNote: breakMatch ? breakMatch[1].trim() : null,
      }
    })
}

function sectionOf(entry: CommitEntry): string {
  if (entry.type === 'other') return 'other'
  return TYPE_SECTION[entry.type] ?? entry.type
}

/** Breaking changes first, then each section in release-note order. */
export function groupCommits(commits: CommitEntry[]): GroupedChangelog {
  const breaking = commits.filter((commit) => commit.breaking)
  const sections: ChangelogSection[] = []
  for (const { type, title } of CHANGELOG_SECTIONS) {
    const entries = commits.filter((commit) => !commit.breaking && sectionOf(commit) === type)
    if (entries.length > 0) sections.push({ type, title, entries })
  }
  return {
    breaking,
    sections,
    counts: {
      commits: commits.length,
      breaking: breaking.length,
      conventional: commits.filter((commit) => commit.type !== 'other').length,
    },
  }
}

export interface ChangelogRange {
  from: string | null
  to: string
  kind: 'explicit' | 'tag' | 'recent'
}

function entryLine(entry: CommitEntry): string {
  const scope = entry.scope ? `**${entry.scope}:** ` : ''
  const note = entry.breakNote ? ` — ${entry.breakNote}` : ''
  return `- ${scope}${entry.description}${note} (\`${entry.short || entry.hash.slice(0, 7)}\`)`
}

/**
 * Markdown from the grouped commits. Headings are level 2 so the result can be
 * pasted into a release body or a CHANGELOG entry.
 */
export function renderChangelog(grouped: GroupedChangelog, range: ChangelogRange): string {
  const source = range.kind === 'recent' ? `the last ${grouped.counts.commits} commit(s)` : `${range.from ?? ''}..${range.to}`
  if (grouped.counts.commits === 0) {
    return `## No commits in range\n\nNothing to release between ${source}.`
  }

  const lines: string[] = []
  if (grouped.breaking.length > 0) {
    lines.push('## Breaking changes', '')
    for (const entry of grouped.breaking) lines.push(entryLine(entry))
    lines.push('')
  }
  for (const section of grouped.sections) {
    lines.push(`### ${section.title}`, '')
    for (const entry of section.entries) lines.push(entryLine(entry))
    lines.push('')
  }
  lines.push(`_Range: ${source} · ${grouped.counts.commits} commit(s).`)
  return lines.join('\n')
}

export function summarizeGrouped(grouped: GroupedChangelog): string {
  if (grouped.counts.commits === 0) return 'No commits in the range, so there is nothing to release.'
  const parts = grouped.sections.map((section) => `${section.entries.length} ${section.title.toLowerCase()}`)
  const breaking = grouped.breaking.length > 0 ? `${grouped.breaking.length} breaking, ` : ''
  return `${grouped.counts.commits} commit(s): ${breaking}${parts.join(', ')}.`
}
