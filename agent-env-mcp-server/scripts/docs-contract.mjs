/**
 * The documentation contract for the whole repository.
 *
 * `verify-docs.mjs` used to read only the packaged server's README and its
 * `docs/` folder. A stale path or a stale count in `console/` or `docs/` was
 * invisible. These checks read every Markdown file the repository tracks and
 * report `file:line: what is wrong`. They are plain functions so a test can
 * point them at a temporary folder.
 */
import { readFileSync, statSync } from 'node:fs'
import { existsSync } from 'node:fs'
import { readdirSync } from 'node:fs'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'

export const DEFAULT_IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'dist-server', '.wrangler', '.agent-env'])

/** Every Markdown file under the root, except build output and user state. */
export function collectMarkdown(root, dir = root, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.') && entry.name !== '.github') continue
    if (DEFAULT_IGNORED_DIRS.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) collectMarkdown(root, full, out)
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(full)
  }
  return out
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length
}

function short(root, file) {
  return relative(root, file).split(sep).join('/') || file
}

/** Blank fenced code so a command inside it is never read as a claim. */
export function stripFences(text) {
  return text.replace(/^[ \t]*```[\s\S]*?^[ \t]*```/gm, (block) => block.replace(/[^\n]/g, ''))
}

/** GitHub's heading slug. */
export function slugify(heading) {
  return heading
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    // GitHub turns each space into one hyphen, so "a & b" keeps a double
    // hyphen after the ampersand is dropped. Collapsing them misses real anchors.
    .replace(/\s/g, '-')
}

export function headingsOf(file) {
  const text = stripFences(readFileSync(file, 'utf8'))
  const seen = new Map()
  const slugs = new Set()
  for (const line of text.split('\n')) {
    const match = /^(#{1,6})\s+(.*?)\s*$/.exec(line)
    if (!match) continue
    const base = slugify(match[2].replace(/\s+#+\s*$/, ''))
    const times = (seen.get(base) ?? 0) + 1
    seen.set(base, times)
    slugs.add(times === 1 ? base : `${base}-${times - 1}`)
  }
  return slugs
}

const LINK = /(!?)\[[^\]]*\]\(\s*(<[^>]*>|[^\s)]+)(?:\s+"[^"]*")?\s*\)/g

/**
 * Links and anchors in every file. Only relative links and links to this
 * repository's own files are judged; an external URL is somebody else's page.
 */
export function checkLinksAndAnchors(root, files, repository = 'LukaszZAtos/mcp-aio') {
  const problems = []
  for (const file of files) {
    const text = stripFences(readFileSync(file, 'utf8'))
    for (const match of text.matchAll(LINK)) {
      const raw = match[2].replace(/^<|>$/g, '')
      if (!raw || raw.startsWith('#')) {
        const anchor = raw.slice(1)
        if (anchor && !headingsOf(file).has(anchor)) {
          problems.push(`${short(root, file)}:${lineOf(text, match.index)}: no heading "${anchor}" in this file`)
        }
        continue
      }
      let target = null
      let anchor
      const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(raw)
      if (scheme) {
        const repoLink = new RegExp(`^https://github\\.com/${repository}/(?:blob|tree)/main/(.+)$`).exec(raw)
        if (!repoLink) continue
        const [pathPart, hash] = splitAnchor(repoLink[1])
        target = resolve(root, decodeURIComponent(pathPart))
        anchor = hash
      } else {
        const [pathPart, hash] = splitAnchor(raw)
        if (!pathPart) continue
        target = resolve(dirname(file), decodeURIComponent(pathPart))
        anchor = hash
      }
      if (!existsSync(target)) {
        problems.push(`${short(root, file)}:${lineOf(text, match.index)}: link target does not exist: ${raw}`)
        continue
      }
      if (anchor) {
        if (extname(target) !== '.md') {
          problems.push(`${short(root, file)}:${lineOf(text, match.index)}: anchor "${anchor}" on a file that is not Markdown: ${raw}`)
        } else if (!headingsOf(target).has(anchor)) {
          problems.push(`${short(root, file)}:${lineOf(text, match.index)}: no heading "${anchor}" in ${short(root, target)}`)
        }
      }
    }
  }
  return problems
}

function splitAnchor(target) {
  const hash = target.indexOf('#')
  if (hash === -1) return [target, undefined]
  return [target.slice(0, hash), target.slice(hash + 1)]
}

const FILE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.md', '.yml', '.yaml', '.html', '.css',
  '.sh', '.py', '.go', '.rs', '.toml', '.lock', '.sql', '.png', '.svg',
])

/** Build output and user state are not files this repository keeps. */
function isGeneratedPath(path) {
  return /(^|\/)(node_modules|dist|dist-server|\.agent-env|\.wrangler)\//.test(`${path}/`)
}

/**
 * File paths a document cites in backticks. A path is checked only when it
 * names a file with a known extension and a folder, and it is not a URL, a
 * placeholder, a hidden user path or a build output. `allowlist` holds the few
 * deliberate examples, keyed by `file:path`, each with a reason.
 */
export function checkCitedPaths(root, files, allowlist = []) {
  const problems = []
  const allowed = new Map(allowlist.map((entry) => [`${entry.file}:${entry.path}`, entry.reason]))
  for (const file of files) {
    const text = stripFences(readFileSync(file, 'utf8'))
    const relativeFile = short(root, file)
    for (const match of text.matchAll(/`([^`\n]+)`/g)) {
      const raw = match[1].trim().replace(/[.,;:]+$/, '')
      if (!raw.includes('/') || !FILE_EXTENSIONS.has(extname(raw).toLowerCase())) continue
      if (/[ <>*?{}…$|]/.test(raw)) continue
      if (raw.startsWith('/') || raw.startsWith('.') || raw.startsWith('~') || raw.startsWith('@')) continue
      if (raw.includes('://') || isGeneratedPath(raw)) continue
      if (allowed.has(`${relativeFile}:${raw}`)) continue
      const roots = [
        dirname(file),
        root,
        join(root, 'agent-env-mcp-server'),
        join(root, 'console'),
        join(root, 'console', 'agent-env-mcp-server'),
        join(root, 'console', 'agent-env-mcp-server', 'src'),
        join(root, 'console', 'src'),
        join(root, 'docs'),
      ]
      if (roots.some((base) => existsSync(join(base, raw)))) continue
      problems.push(`${relativeFile}:${lineOf(text, match.index)}: cited file does not exist: ${raw}`)
    }
  }
  return problems
}

const NUMBER_WORDS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty',
]

/**
 * Numbers a document states about the product. A count is accepted when it
 * names one of the registries the repository holds (the packaged server and the
 * console), because both are real and the docs describe both. History files are
 * excluded by the caller: a changelog entry quotes the number of its release.
 */
export function checkNumericClaims(root, files, expected) {
  const problems = []
  const allowedCounts = (values) => values.filter((value) => Number.isInteger(value))
  const tools = allowedCounts([...(expected.toolCounts ?? [])])
  const groups = allowedCounts([...(expected.groupCounts ?? [])])
  for (const file of files) {
    const text = stripFences(readFileSync(file, 'utf8'))
    const where = short(root, file)
    const checks = [
      { pattern: /(\d+)\s+tools\b/g, values: tools, label: 'tools' },
      { pattern: /\bin\s+(\d+)\s+groups\b/g, values: groups, label: 'groups' },
      { pattern: /(\d+)\s+domain groups\b/g, values: groups, label: 'groups' },
      { pattern: /(\d+)\s+suites\b/g, values: expected.suiteCount ? [expected.suiteCount] : [], label: 'suites' },
      { pattern: /(\d+)\s+profiles\b/g, values: expected.profileCount ? [expected.profileCount] : [], label: 'profiles' },
    ]
    for (const check of checks) {
      if (check.values.length === 0) continue
      for (const match of text.matchAll(check.pattern)) {
        const value = Number(match[1])
        if (!check.values.includes(value)) {
          problems.push(
            `${where}:${lineOf(text, match.index)}: says ${value} ${check.label}; the repository has ${check.values.join(' or ')}`,
          )
        }
      }
    }
    for (const match of text.matchAll(/\bin\s+([a-z]+)\s+groups\b/g)) {
      const index = NUMBER_WORDS.indexOf(match[1])
      if (index === -1 || groups.length === 0) continue
      if (!groups.includes(index)) {
        problems.push(
          `${where}:${lineOf(text, match.index)}: says ${match[1]} groups; the repository has ${groups.join(' or ')}`,
        )
      }
    }
    // A version is a claim only when the line calls it the current one.
    for (const match of text.matchAll(/(?:current version|wersja bieżąca|current release)[^\n]*?(\d+\.\d+\.\d+)/gi)) {
      if (expected.version && match[1] !== expected.version) {
        problems.push(
          `${where}:${lineOf(text, match.index)}: says the current version is ${match[1]}; package.json says ${expected.version}`,
        )
      }
    }
  }
  return problems
}

const TASK_CLASSES = new Set(['defect-fix', 'guard/test', 'evidence/docs', 'process/CI', 'metadata/adopt'])

/**
 * R326 Continuous Improvement loop rules: the task table gives every task one
 * class and keys it by R-number; task IDs live in that one table. A proof
 * heading in the table's rounds must claim the task ID owned by its R-number.
 * One documented legacy label (R309/T85) stays in the old proof unchanged and
 * adds no failure; any other mismatch, or a task without a class label, fails.
 */
export function checkTaskLoopRules(root) {
  const problems = []
  const tableRel = 'console/docs/continuous-improvement-tasks.json'
  const tablePath = join(root, tableRel)
  if (!existsSync(tablePath)) return [`${tableRel}: task table does not exist`]
  let table
  try {
    table = JSON.parse(readFileSync(tablePath, 'utf8'))
  } catch (error) {
    return [`${tableRel}: invalid JSON: ${error.message}`]
  }

  const owners = new Map()
  const seenR = new Map()
  const legacy = new Map()
  for (const entry of table.legacyProofLabels ?? []) {
    if (!entry || typeof entry.r !== 'string' || typeof entry.taskId !== 'string') {
      problems.push(`${tableRel}: legacyProofLabels entry needs r and taskId`)
      continue
    }
    legacy.set(`${entry.r}:${entry.taskId}`, entry)
  }

  const rounds = Array.isArray(table.rounds) ? table.rounds : []
  if (rounds.length === 0) problems.push(`${tableRel}: no rounds in the task table`)
  for (const round of rounds) {
    const where = `${tableRel} round ${round.round}`
    const plannedTasks = (round.tasks ?? []).filter((task) => task.planned === true)
    const countIds = (tasks) => tasks.reduce((sum, task) => sum + (Array.isArray(task.taskIds) ? task.taskIds.length : 0), 0)
    const computedPlanned = countIds(plannedTasks)
    const computedLanded = countIds(plannedTasks.filter((task) => task.status === 'landed'))
    if (round.planned !== computedPlanned) problems.push(`${where}: planned is ${round.planned}, but planned task IDs count ${computedPlanned}`)
    if (round.landed !== computedLanded) problems.push(`${where}: landed is ${round.landed}, but landed task IDs count ${computedLanded}`)

    for (const task of round.tasks ?? []) {
      const label = `${where} ${task.r ?? '(no R-number)'}${task.taskIds?.length ? ` (${task.taskIds.join(', ')})` : ''}`
      if (typeof task.class !== 'string' || !TASK_CLASSES.has(task.class)) {
        problems.push(`${label}: task carries no valid class label ${JSON.stringify(task.class ?? null)}`)
      }
      const primary = typeof task.r === 'string' && /^R\d+$/.test(task.r) ? task.r : null
      if (!primary && task.status !== 'open') problems.push(`${label}: task has no R-number key`)
      if (primary) {
        if (seenR.has(primary)) problems.push(`${label}: R-number ${primary} appears more than once (also ${seenR.get(primary)})`)
        else seenR.set(primary, where)
      }
      const alsoR = Array.isArray(task.alsoR) ? task.alsoR : []
      for (const extra of alsoR) {
        if (typeof extra !== 'string' || !/^R\d+$/.test(extra)) problems.push(`${label}: invalid alsoR ${JSON.stringify(extra)}`)
        else if (seenR.has(extra)) problems.push(`${label}: R-number ${extra} appears more than once (also ${seenR.get(extra)})`)
        else seenR.set(extra, where)
      }
      const rSet = new Set([primary, ...alsoR].filter((r) => typeof r === 'string' && /^R\d+$/.test(r)))
      const ids = [
        ...(Array.isArray(task.taskIds) ? task.taskIds : []),
        ...(Array.isArray(task.proofAliases) ? task.proofAliases : []),
      ]
      for (const id of ids) {
        if (typeof id !== 'string' || !/^T\d+[a-z]?$/.test(id)) {
          problems.push(`${label}: invalid task id ${JSON.stringify(id)}`)
          continue
        }
        if (owners.has(id)) problems.push(`${label}: task id ${id} appears more than once (also ${owners.get(id).where})`)
        else owners.set(id, { rSet, where: label })
      }
    }
    for (const fix of round.fixes ?? []) {
      if (typeof fix !== 'string' || !seenR.has(fix)) {
        problems.push(`${where}: fix ${JSON.stringify(fix)} has no task entry keyed by that R-number`)
      }
    }
  }

  for (const entry of legacy.values()) {
    const owner = owners.get(entry.taskId)
    if (!owner) problems.push(`${tableRel}: legacy label ${entry.taskId} for ${entry.r} names a task ID with no owner`)
    else if (owner.rSet.has(entry.r)) problems.push(`${tableRel}: legacy label ${entry.r}/${entry.taskId} matches its own table entry, so it is not a legacy exception`)
  }

  const proofDir = join(root, 'console/docs/proof')
  if (!existsSync(proofDir)) {
    problems.push('console/docs/proof: proof directory does not exist')
    return problems
  }
  for (const name of readdirSync(proofDir).filter((file) => /^r\d+.*\.md$/i.test(file)).sort()) {
    const file = join(proofDir, name)
    const text = readFileSync(file, 'utf8')
    const heading = text.split(/\r?\n/).find((line) => line.trim().length > 0) ?? ''
    if (!heading.startsWith('#')) continue
    const claimedIds = [...heading.matchAll(/\bT(\d+[a-z]?)\b/g)].map((match) => `T${match[1]}`)
    if (claimedIds.length === 0) continue
    const rMatch = /\bR(\d+)\b/.exec(heading)
    const primaryR = rMatch ? `R${rMatch[1]}` : null
    const relevant = (primaryR && seenR.has(primaryR)) || claimedIds.some((id) => owners.has(id))
    if (!relevant) continue
    const where = `${short(root, file)}:1`
    if (!primaryR) {
      problems.push(`${where}: proof claims ${claimedIds.join(', ')} without an R-number in the heading`)
      continue
    }
    for (const claimed of claimedIds) {
      const owner = owners.get(claimed)
      if (!owner) {
        problems.push(`${where}: proof claims task id ${claimed}, which is not assigned in ${tableRel}`)
        continue
      }
      if (owner.rSet.has(primaryR)) continue
      if (legacy.has(`${primaryR}:${claimed}`)) continue
      problems.push(`${where}: proof claims task id ${claimed} for ${primaryR}, but the table maps ${claimed} to ${[...owner.rSet].join(', ')} (${owner.where})`)
    }
  }
  return problems
}

/**
 * The changelog contract: every release from `from` up, newest first, no
 * duplicate, each with a date. `to` is the version the package publishes now.
 */
export function checkChangelog(changelogPath, { from = '0.1.0', to } = {}) {
  const problems = []
  if (!existsSync(changelogPath)) return ['CHANGELOG.md: file does not exist']
  const text = stripFences(readFileSync(changelogPath, 'utf8'))
  const seen = new Map()
  const versions = []
  for (const [index, line] of text.split('\n').entries()) {
    const match = /^##\s+\[?(\d+\.\d+\.\d+)\]?\s*(?:-\s*(.+))?$/.exec(line)
    if (!match) continue
    const version = match[1]
    const date = (match[2] ?? '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      problems.push(`CHANGELOG.md:${index + 1}: version ${version} has no ISO date`)
    }
    if (seen.has(version)) {
      problems.push(`CHANGELOG.md:${index + 1}: version ${version} appears twice (first at line ${seen.get(version)})`)
    } else {
      seen.set(version, index + 1)
      versions.push(version)
    }
  }
  const parse = (value) => value.split('.').map(Number)
  for (let i = 1; i < versions.length; i += 1) {
    const [a, b] = [parse(versions[i - 1]), parse(versions[i])]
    const ordered = a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2]
    if (!ordered) {
      problems.push(`CHANGELOG.md: version ${versions[i]} comes after ${versions[i - 1]} instead of before it`)
    }
  }
  if (versions.length === 0) problems.push('CHANGELOG.md: no version section')
  if (to && versions[0] !== to) problems.push(`CHANGELOG.md: newest section is ${versions[0]}; package.json says ${to}`)
  if (from && !versions.includes(from)) problems.push(`CHANGELOG.md: no section for the first release ${from}`)
  return problems
}

/**
 * Every suite the test file announces with `// <n>.` or `// <n><letter>.` needs
 * a row in the suite catalogue: `| <n> | <title> |`.
 */
export function checkSuiteCatalog({ catalogPath, testFiles, minSuite = 60 }) {
  const problems = []
  if (!existsSync(catalogPath)) return [`${catalogPath}: suite catalogue does not exist`]
  const catalog = readFileSync(catalogPath, 'utf8')
  const rows = new Set()
  for (const match of catalog.matchAll(/^\|\s*(\d+)\s*\|/gm)) rows.add(match[1])
  const wanted = new Set()
  for (const file of testFiles) {
    if (!existsSync(file)) continue
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(/^\s*\/\/\s*(\d{1,2})([a-z]?)\.\s+/gm)) {
      const number = Number(match[1])
      if (number < minSuite) continue
      wanted.add(String(number))
    }
  }
  for (const suite of [...wanted].sort()) {
    if (!rows.has(suite)) problems.push(`suite catalogue: no row for suite ${suite}`)
  }
  return { problems, rows, wanted }
}

/** Every tool group has a row in the console catalogue table. */
export function checkGroupCatalog({ readmePath, groups }) {
  const problems = []
  if (!existsSync(readmePath)) return [`${readmePath}: catalogue does not exist`]
  const text = readFileSync(readmePath, 'utf8')
  const rows = text.split('\n').filter((line) => line.startsWith('|'))
  for (const group of groups) {
    // One row may name several small groups, e.g. `tasks` / `handovers` / `secrets`.
    if (!rows.some((row) => row.includes(`\`${group}\``))) {
      problems.push(`catalogue: no row for the \`${group}\` tool group`)
    }
  }
  return problems
}

export function statFile(path) {
  return statSync(path)
}
