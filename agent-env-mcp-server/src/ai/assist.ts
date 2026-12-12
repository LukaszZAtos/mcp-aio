/**
 * Assistance that turns raw material — a long text, a working-tree diff — into
 * something an agent can read once and act on: a summary, a review, a commit
 * message.
 *
 * Every helper here has a local mode: deterministic heuristics over the input,
 * with no provider, no key and no network, so the tool is useful before any
 * account exists. The tools in `tools/assist.ts` send the same input to a model
 * when one is named, which is why the prompts live here too.
 */

// Function words in English and Polish: a term that appears in every sentence
// says nothing about which sentence is worth keeping.
const STOPWORDS = new Set(
  // i18n-data: Polish stopwords matched against input text and never sent to the agent.
  `a an and are as at be been being but by can could did do does for from had has have he her here him his how i if in into is it its just like may me more most much must my no not of on one only or other our out over same she should so some than that the their them then there these they this those to too under up very was we were what when where which while who why will with would you your
  oraz ale jak jest nie się że dla tego tym przez od do na w z za po pod nad bez już tylko także lub albo czy gdy gdzie który która które które ten ta to te tych tym sam sama samo być miał miała mieć można trzeba`
    .split(/\s+/)
    .filter(Boolean),
  // i18n-data-end
)

export interface SummaryStats {
  chars: number
  words: number
  sentences: number
}

export interface Keyword {
  term: string
  count: number
}

export interface LocalSummary {
  summary: string
  points: string[]
  keywords: Keyword[]
  stats: SummaryStats
}

const POINT_CHARS = 400
const KEYWORD_LIMIT = 8

/** Sentences long enough to carry a statement, whitespace collapsed. */
export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 12)
}

function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}_'-]{3,}/gu) ?? []
}

function wordFrequency(text: string): Map<string, number> {
  const frequency = new Map<string, number>()
  for (const word of words(text)) {
    if (STOPWORDS.has(word)) continue
    frequency.set(word, (frequency.get(word) ?? 0) + 1)
  }
  return frequency
}

/**
 * A sentence scores on the summed frequency of its own words, normalised by its
 * length so a long sentence does not win by volume, plus a bonus for the start
 * of the text, where a document usually states its subject.
 */
function scoreSentence(sentence: string, frequency: Map<string, number>, index: number): number {
  const own = words(sentence).filter((word) => !STOPWORDS.has(word))
  if (own.length === 0) return 0
  const summed = own.reduce((total, word) => total + (frequency.get(word) ?? 0), 0)
  const position = index === 0 ? 2 : index === 1 ? 1 : 0
  return summed / Math.sqrt(own.length) + position
}

/** The most frequent content words, longest ties broken alphabetically. */
export function keywordsOf(text: string, limit = KEYWORD_LIMIT): Keyword[] {
  return [...wordFrequency(text).entries()]
    .filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([term, count]) => ({ term, count }))
}

/**
 * Extractive summary: pick the highest-scoring sentences, keep them in their
 * original order and join them. Nothing is rewritten, so the result cannot
 * invent a fact — it can only leave one out.
 */
export function summarizeLocally(text: string, maxPoints: number): LocalSummary {
  const stats = { chars: text.length, words: words(text).length, sentences: splitSentences(text).length }
  const sentences = splitSentences(text)

  if (sentences.length === 0) {
    const single = text.replace(/\s+/g, ' ').trim().slice(0, POINT_CHARS)
    return {
      summary: single,
      points: single ? [single] : [],
      keywords: keywordsOf(text),
      stats,
    }
  }

  const frequency = wordFrequency(text)
  const points = sentences
    .map((sentence, index) => ({ sentence, index, score: scoreSentence(sentence, frequency, index) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, Math.min(maxPoints, sentences.length))
    .sort((a, b) => a.index - b.index)
    .map((picked) => picked.sentence.slice(0, POINT_CHARS))

  return { summary: points.join(' '), points, keywords: keywordsOf(text), stats }
}

export type Severity = 'high' | 'medium' | 'low'

export interface Finding {
  severity: Severity
  rule: string
  file: string | null
  line: number | null
  detail: string
}

interface LineRule {
  rule: string
  severity: Severity
  pattern: RegExp
}

// Order matters: the first match on an added line wins, so a hardcoded key is
// reported as a key rather than as a debug line that happens to contain one.
const ADDED_LINE_RULES: LineRule[] = [
  { rule: 'merge-marker', severity: 'high', pattern: /^(<{7}|={7}|>{7})/ },
  { rule: 'private-key', severity: 'high', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  {
    rule: 'secret',
    severity: 'high',
    pattern: /\b(api[_-]?key|apikey|secret|token|password|passwd|access[_-]?key)\b\s*[:=]\s*['"`][^'"`\s]{8,}/i,
  },
  {
    rule: 'debug',
    severity: 'medium',
    pattern: /\bconsole\.(log|debug|trace)\(|\bdebugger\b|\bfmt\.Print(f|ln)?\(|^\s*print\(|\bSystem\.out\.print|\bdbg!\(/,
  },
  { rule: 'skipped-test', severity: 'medium', pattern: /\.(skip|only)\(|@pytest\.mark\.(skip|xfail)|#\[ignore\]/ },
  { rule: 'todo', severity: 'low', pattern: /\b(TODO|FIXME|XXX|HACK)\b/ },
]

const DETAIL_CHARS = 160

function fileNameFromHeader(header: string): string | null {
  const target = header.slice(4).trim()
  if (!target || target === '/dev/null') return null
  return target.replace(/^[ab]\//, '')
}

/** Added lines that a reviewer should look at, with their line in the new file. */
export function reviewDiffLocally(diff: string): Finding[] {
  const findings: Finding[] = []
  const seenEnvFile = new Set<string>()
  let file: string | null = null
  let line = 0

  for (const raw of diff.split('\n')) {
    if (raw.startsWith('+++ ')) {
      file = fileNameFromHeader(raw)
      continue
    }
    if (raw.startsWith('@@')) {
      const match = /\+(\d+)/.exec(raw)
      line = match ? Number(match[1]) : 0
      continue
    }
    if (raw.startsWith('+')) {
      const added = raw.slice(1)
      const detail = added.trim().slice(0, DETAIL_CHARS)
      const rule = ADDED_LINE_RULES.find((candidate) => candidate.pattern.test(added))
      if (rule) findings.push({ severity: rule.severity, rule: rule.rule, file, line: line || null, detail })
      if (file && /(^|\/)\.env(\.|$)/.test(file) && !file.endsWith('.env.example') && !seenEnvFile.has(file)) {
        seenEnvFile.add(file)
        findings.push({
          severity: 'medium',
          rule: 'env-file',
          file,
          line: null,
          detail: 'an environment file is part of the change; check it holds no real secret and no machine-specific path',
        })
      }
      line += 1
      continue
    }
    if (raw.startsWith('-') || raw.startsWith('---')) continue
    line += 1
  }

  return findings
}

export interface DiffFile {
  path: string
  additions: number
  deletions: number
}

/** `git diff --numstat` into records; a binary file has no line totals. */
export function parseNumstat(text: string): DiffFile[] {
  const files: DiffFile[] = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const [added, removed, ...rest] = line.split('\t')
    const path = rest.join('\t').trim()
    if (!path) continue
    files.push({
      path,
      additions: Number.isFinite(Number(added)) ? Number(added) : 0,
      deletions: Number.isFinite(Number(removed)) ? Number(removed) : 0,
    })
  }
  return files
}

const CI_PATH = /^\.github\/(workflows|actions)\//
const BUILD_PATH = /(^|\/)(package\.json|package-lock\.json|bun\.lock|pnpm-lock\.yaml|yarn\.lock|tsconfig\.json|\.npmrc|Dockerfile)$/i
const TEST_PATH = /(\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(__tests__|tests?|spec)\/)/i
const DOC_PATH = /(^docs\/|(^|\/)README(\.|$)|(^|\/)CHANGELOG(\.|$)|\.md$|(^|\/)LICENSE$)/i

/** The conventional-commit type the changed paths suggest. */
export function typeOf(files: DiffFile[]): string {
  if (files.length === 0) return 'chore'
  const every = (pattern: RegExp) => files.every((file) => pattern.test(file.path))
  if (every(CI_PATH)) return 'ci'
  if (every(BUILD_PATH)) return 'build'
  if (every(TEST_PATH)) return 'test'
  if (every(DOC_PATH)) return 'docs'
  const additions = files.reduce((total, file) => total + file.additions, 0)
  const deletions = files.reduce((total, file) => total + file.deletions, 0)
  if (additions === 0 && deletions > 0) return 'chore'
  if (deletions > additions * 2 && deletions > 20) return 'refactor'
  return 'feat'
}

function baseName(path: string): string {
  const name = path.split('/').pop() ?? path
  return name.replace(/\.[a-z0-9]+$/i, '') || name
}

/** The one top-level folder every file shares, if there is one. */
function commonScope(files: DiffFile[]): string {
  if (files.length < 2) return ''
  const tops = new Set(files.map((file) => (file.path.includes('/') ? file.path.split('/')[0] : '')))
  if (tops.size !== 1) return ''
  const [only] = [...tops]
  return only && /^[a-z0-9._-]+$/i.test(only) ? only : ''
}

export interface LocalCommitMessage {
  type: string
  subject: string
  body: string
}

/**
 * A commit message from the paths and the line counts: what changed and where,
 * with a conventional-commit type. It cannot describe intent, so the caller is
 * told to read it before committing.
 */
export function commitMessageLocally(files: DiffFile[], maxLength: number): LocalCommitMessage {
  const type = typeOf(files)
  const additions = files.reduce((total, file) => total + file.additions, 0)
  const deletions = files.reduce((total, file) => total + file.deletions, 0)
  const target = files.length === 1 ? baseName(files[0].path) : `${files.length} files`
  const scope = commonScope(files)
  const suffix = files.length > 1 && scope ? ` in ${scope}` : ''
  const subject = cut(`${type}: update ${target}${suffix}`, maxLength)
  const lines = files.slice(0, 20).map((file) => `- ${file.path} (+${file.additions}/-${file.deletions})`)
  if (files.length > 20) lines.push(`- … and ${files.length - 20} more files`)
  lines.push('', `Summary: ${files.length} file(s), +${additions}/-${deletions}.`)
  return { type, subject, body: lines.join('\n') }
}

/** Cuts at a word boundary so a subject stays readable at the limit. */
export function cut(text: string, maxLength: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLength) return clean
  const slice = clean.slice(0, maxLength)
  const boundary = slice.lastIndexOf(' ')
  return (boundary > maxLength / 2 ? slice.slice(0, boundary) : slice).trim()
}

/** Bullet or numbered lines of a model reply, without the markers. */
export function pointsOf(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^([-*•]|\d+[.)])\s+/.test(line))
    .map((line) => line.replace(/^([-*•]|\d+[.)])\s+/, '').trim())
    .filter(Boolean)
}

export interface ParsedReview {
  summary: string
  findings: Finding[]
}

function severityOf(value: unknown): Severity {
  return value === 'high' || value === 'medium' || value === 'low' ? value : 'medium'
}

/** The JSON a review prompt asks for, or null when the model wrote prose. */
export function parseReview(text: string): ParsedReview | null {
  const withoutFences = text.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim()
  const start = withoutFences.indexOf('{')
  const end = withoutFences.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(withoutFences.slice(start, end + 1))
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const record = parsed as Record<string, unknown>
  const findings = Array.isArray(record.findings)
    ? record.findings
        .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
        .slice(0, 100)
        .map((entry) => ({
          severity: severityOf(entry.severity),
          rule: String(entry.rule ?? entry.title ?? 'review').slice(0, 80),
          file: typeof entry.file === 'string' ? entry.file : null,
          line: typeof entry.line === 'number' && Number.isFinite(entry.line) ? entry.line : null,
          detail: String(entry.detail ?? entry.title ?? '').slice(0, 500),
        }))
    : []
  return { summary: typeof record.summary === 'string' ? record.summary : '', findings }
}

export function summarySystem(points: number): string {
  return `You summarize text for a coding agent that has to act on it. Reply with at most ${points} bullet points, one line each, no preamble and no closing remark. Keep numbers, names and paths exactly as they appear. If the text is too short to summarize, reply with the single most useful sentence.`
}

export function summaryPrompt(text: string, points: number): string {
  return `Summarize the text between the markers in at most ${points} bullet points.\n\n<<<TEXT\n${text}\nTEXT>>>`
}

export const REVIEW_SYSTEM = `You review a unified diff for a coding agent, the way a careful colleague would before a commit. Reply with JSON only, no code fences: {"summary": "one sentence", "findings": [{"severity": "high" | "medium" | "low", "rule": "short-name", "file": "path or null", "line": 12, "detail": "what is wrong and what to do"}]}. At most 20 findings, most severe first. Report only what the diff shows: no invented test results, no style opinions. An empty findings list is a valid answer when the change looks correct.`

export function reviewPrompt(diff: string): string {
  return `Review this diff.\n\n<<<DIFF\n${diff}\nDIFF>>>`
}

export function commitSystem(maxLength: number): string {
  return `You write one commit message for the diff between the markers. Reply with a conventional-commit subject line in the imperative mood, at most ${maxLength} characters, no trailing period, then optionally one blank line and a short body of "- " bullet points. No code fences, no quotes, no explanation of the message.`
}

export function commitPrompt(diff: string, files: DiffFile[]): string {
  const stat = files.map((file) => `${file.path} (+${file.additions}/-${file.deletions})`).join('\n')
  return `Write the commit message for this change.\n\nFiles:\n${stat}\n\n<<<DIFF\n${diff}\nDIFF>>>`
}

export const EXPLAIN_SYSTEM = `You explain a software failure to a developer who has the log but not the cause. You are given the extracted signal as JSON: the error, the frames resolved inside the repository, the command and the candidate causes. Reply with JSON only, no code fences: {"explanation": "2-4 sentences in plain language: what failed and why, using only the given facts", "next_step": "one concrete action to take next"}. Do not invent files, line numbers, tests or errors that are not in the signal. If the signal is too thin to explain, say so in explanation and make next_step the command that would show more.`

export function explainPrompt(signal: unknown): string {
  return `Explain this failure.\n\n<<<SIGNAL\n${JSON.stringify(signal, null, 2)}\nSIGNAL>>>`
}

export interface ParsedExplanation {
  explanation: string
  nextStep: string
}

/** The JSON the explain prompt asks for, or a prose reply kept as the explanation. */
export function parseExplanation(text: string): ParsedExplanation | null {
  const withoutFences = text.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim()
  const start = withoutFences.indexOf('{')
  const end = withoutFences.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(withoutFences.slice(start, end + 1))
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const record = parsed as Record<string, unknown>
  const explanation = typeof record.explanation === 'string' ? record.explanation.trim() : ''
  const nextStep = typeof record.next_step === 'string' ? record.next_step.trim() : ''
  if (!explanation && !nextStep) return null
  return { explanation, nextStep }
}

export const CHANGELOG_SYSTEM = `You rewrite release notes. You are given commits already grouped by type, with breaking changes first. Reply with Markdown only, no code fences and no preamble: keep every entry, keep the breaking-changes section first, keep the short hashes and the scopes, and improve only the wording of each line. Never add a commit, a feature or a breaking change that is not in the input.`

export function changelogPrompt(grouped: unknown, range: unknown): string {
  return `Rewrite these release notes.\n\n<<<NOTES\n${JSON.stringify({ range, grouped }, null, 2)}\nNOTES>>>`
}
