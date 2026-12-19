#!/usr/bin/env node
/**
 * Checks the documentation the way a reader uses it, without a build and
 * without a server, so the `docs` CI job can afford to run it on every push:
 *
 *  - every link between the Markdown files resolves to a file that exists;
 *  - every `#anchor` names a heading in the file it points at;
 *  - the absolute GitHub links the package README uses (npm renders only that
 *    one file, so a relative `docs/…` path would 404 on npmjs.com) point at
 *    files that exist in this repository, and that README carries no link
 *    without a scheme — a `docs/…` path or a `#anchor` has nothing to resolve
 *    against on npmjs.com, which is served from the package page, not a repo;
 *  - the operator console's own registry, catalogue, runbook, changelog and plan
 *    status agree with each other — its counts, its suite name, its newest
 *    changelog version and the plan point it marks done — because none of the
 *    checks above ever read a file under `console/` or `docs/`;
 *  - every tool registered in `src/tools/env.ts` has its `docs/tools.md` entry,
 *    and no entry describes a tool that no longer exists;
 *  - every number the docs state about the registry matches the registry, the
 *    "end-to-end checks" count agrees with itself wherever it is quoted, and
 *    the site's meta description in `index.html` names the same tool and group
 *    counts, because a search result is copy no Markdown check can see;
 *  - every link to a GitHub release or comparison names a tag origin publishes,
 *    because a URL with a scheme is otherwise invisible to a link walker and a
 *    404 release page reads exactly like a real one;
 *  - every `CHANGELOG.md` section that calls its version unpublished is held to
 *    the two services that would end that sentence: origin publishes no tag for
 *    the version and npm serves no version a client could install. A tag or a
 *    published version fails the run, because a changelog that still says "not
 *    published" after the release is the one a reader trusts.
 *
 * The services are asked only when a link or a claim needs them, and anything
 * that cannot be judged fails instead of passing.
 *
 * Exit code 1 on any problem, with `file:line: what is wrong`.
 */
import { spawnSync } from 'node:child_process'
import {
  checkChangelog,
  checkCitedPaths,
  checkGroupCatalog,
  checkLinksAndAnchors,
  checkNumericClaims,
  checkSuiteCatalog,
  checkTaskLoopRules,
  collectMarkdown,
} from './docs-contract.mjs'
import { readFileSync, statSync } from 'node:fs'
import { readdirSync } from 'node:fs'
import { dirname, extname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(scriptDir, '..')
const repoRoot = resolve(packageRoot, '..')
const REPO = 'LukaszZAtos/mcp-aio'
const BRANCH = 'main'

const problems = []
const counts = { files: 0, links: 0, anchors: 0, claims: 0 }

function fail(where, message) {
  problems.push(`${where}: ${message}`)
}

/** GitHub's heading slug: lowercase, tags and emphasis dropped, spaces to hyphens. */
function slugify(heading) {
  return heading
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    // Underscores stay: GitHub keeps them inside a name like `memory_set`.
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
}

/** Fenced blocks blanked out, newlines kept, so line numbers stay true. */
function stripFences(text) {
  return text.replace(/^[ \t]*```[\s\S]*?^[ \t]*```/gm, (block) => block.replace(/[^\n]/g, ''))
}

const headingCache = new Map()

function headingsOf(path) {
  const cached = headingCache.get(path)
  if (cached) return cached
  const text = stripFences(readFileSync(path, 'utf8'))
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
  headingCache.set(path, slugs)
  return slugs
}

function exists(path) {
  try {
    statSync(path)
    return true
  } catch {
    return false
  }
}

/** `docs/a.md#x` -> `{ path, anchor }`; `null` for a link this checker leaves alone. */
function resolveTarget(fromFile, rawTarget) {
  const target = rawTarget.replace(/^<|>$/g, '')
  if (!target) return null
  if (target.startsWith('#')) return { path: fromFile, anchor: target.slice(1) }

  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(target)
  if (scheme) {
    if (scheme[1].toLowerCase() !== 'https' && scheme[1].toLowerCase() !== 'http') return null
    const repository = new RegExp(`^https://github\\.com/${REPO}/(?:blob|tree)/${BRANCH}/(.+)$`).exec(target)
    if (!repository) return null
    const [pathPart, anchor] = splitAnchor(repository[1])
    return { path: resolve(repoRoot, decodeURIComponent(pathPart)), anchor }
  }

  const [pathPart, anchor] = splitAnchor(target)
  if (!pathPart) return { path: fromFile, anchor }
  return { path: resolve(dirname(fromFile), decodeURIComponent(pathPart)), anchor }
}

function splitAnchor(target) {
  const hash = target.indexOf('#')
  if (hash === -1) return [target, undefined]
  return [target.slice(0, hash), target.slice(hash + 1)]
}

const LINK = /(!?)\[[^\]]*\]\(\s*(<[^>]*>|[^\s)]+)(?:\s+"[^"]*")?\s*\)/g

function checkLinks(file) {
  const text = stripFences(readFileSync(file, 'utf8'))
  const short = file.slice(packageRoot.length + 1)
  for (const match of text.matchAll(LINK)) {
    const line = text.slice(0, match.index).split('\n').length
    const resolved = resolveTarget(file, match[2])
    if (!resolved) continue
    counts.links += 1
    const where = `${short}:${line}`
    if (short === 'README.md' && match[1] !== '!' && !/^[a-z][a-z0-9+.-]*:/i.test(match[2].replace(/^<|>$/g, ''))) {
      fail(where, `relative link in the package README, which npm renders alone: ${match[2]}`)
    }
    if (!exists(resolved.path)) {
      fail(where, `link target does not exist: ${match[2]}`)
      continue
    }
    if (resolved.anchor) {
      const targetPath = resolved.path
      if (extname(targetPath) !== '.md') {
        fail(where, `anchor "${resolved.anchor}" on a file that is not Markdown: ${match[2]}`)
        continue
      }
      counts.anchors += 1
      if (!headingsOf(targetPath).has(resolved.anchor)) {
        const near = [...headingsOf(targetPath)].slice(0, 8).join(', ')
        fail(where, `no heading "${resolved.anchor}" in ${targetPath.slice(packageRoot.length + 1)} (it has: ${near}, …)`)
      }
    }
  }
}

const NUMBER_WORDS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty',
]

function registry() {
  const source = readFileSync(resolve(packageRoot, 'src/tools/env.ts'), 'utf8')
  const start = source.indexOf('export const TOOL_GROUPS')
  if (start === -1) throw new Error('src/tools/env.ts no longer declares TOOL_GROUPS')
  const end = source.indexOf('\n]', start)
  const block = source.slice(start, end === -1 ? undefined : end)
  const groups = [...block.matchAll(/\{\s*group:\s*'([^']+)'/g)].map((match) => match[1])
  const tools = [...block.matchAll(/tools:\s*\[([^\]]*)\]/g)].flatMap((match) =>
    [...match[1].matchAll(/'([^']+)'/g)].map((name) => name[1]),
  )
  if (tools.length < 50) throw new Error(`only ${tools.length} tools parsed from TOOL_GROUPS; the parser is out of date`)
  return { groups, tools }
}

function checkClaims(file, toolCount, groupCount) {
  const text = stripFences(readFileSync(file, 'utf8'))
  const short = file.slice(packageRoot.length + 1)
  for (const match of text.matchAll(/(\d+)\s+tools\b/g)) {
    counts.claims += 1
    const line = text.slice(0, match.index).split('\n').length
    if (Number(match[1]) !== toolCount) {
      fail(`${short}:${line}`, `says ${match[1]} tools; the registry has ${toolCount}`)
    }
  }
  for (const match of text.matchAll(/\bin\s+([a-z]+)\s+groups\b/g)) {
    const word = match[1]
    const index = NUMBER_WORDS.indexOf(word)
    if (index === -1) continue
    counts.claims += 1
    const line = text.slice(0, match.index).split('\n').length
    if (index !== groupCount) fail(`${short}:${line}`, `says ${word} groups; the registry has ${groupCount}`)
  }
}

function checkToolReference(tools) {
  const path = resolve(packageRoot, 'docs/tools.md')
  const text = readFileSync(path, 'utf8')
  const documented = new Set([...text.matchAll(/^###\s+`?([a-z][a-z0-9_]*)`?/gm)].map((match) => match[1]))
  const registered = new Set(tools)
  for (const tool of registered) {
    if (!documented.has(tool)) fail('docs/tools.md', `no \`### ${tool}\` entry for a registered tool`)
  }
  for (const tool of documented) {
    if (!registered.has(tool)) fail('docs/tools.md', `documents \`${tool}\`, which is not registered in src/tools/env.ts`)
  }
  return documented.size
}

/**
 * The description a search result shows is read by no Markdown check, so it
 * drifted: it still named 70 tools in 18 groups after the registry grew to 88
 * in 22. Read the tag the browser reads, take both numbers from it, and name
 * the expectation and the found value in the failure so a bump is obvious.
 */
function checkMetaDescription(toolCount, groupCount) {
  const where = 'index.html'
  const path = resolve(repoRoot, where)
  if (!exists(path)) {
    fail(where, 'the site page is missing, so its meta description cannot be checked')
    return null
  }
  const text = readFileSync(path, 'utf8')
  const tag = /<meta\s+name="description"\s+content="([^"]*)"\s*\/?>/i.exec(text)
  if (!tag) {
    fail(where, 'no <meta name="description" content="…"> tag, so the search result states no counts')
    return null
  }
  const line = text.slice(0, tag.index).split('\n').length
  const content = tag[1]
  const tools = /(\d+)\s+tools\b/.exec(content)
  const groups = /\bin\s+(\d+)\s+groups\b/.exec(content)
  if (!tools || !groups) {
    fail(`${where}:${line}`, `the meta description states no "<n> tools in <n> groups"; the registry has ${toolCount} tools in ${groupCount} groups (found: "${content}")`)
    return null
  }
  counts.claims += 2
  const foundTools = Number(tools[1])
  const foundGroups = Number(groups[1])
  if (foundTools !== toolCount || foundGroups !== groupCount) {
    fail(
      `${where}:${line}`,
      `the meta description says ${foundTools} tools in ${foundGroups} groups; the registry has ${toolCount} tools in ${groupCount} groups`,
    )
    return { tools: foundTools, groups: foundGroups }
  }
  return { tools: foundTools, groups: foundGroups }
}

/** One number everywhere, so a bump cannot leave two files disagreeing. */
function checkCheckCounts(files) {
  const seen = new Map()
  for (const file of files) {
    const text = stripFences(readFileSync(file, 'utf8'))
    const short = file.slice(packageRoot.length + 1)
    for (const match of text.matchAll(/(\d+)\s+end-to-end checks/g)) {
      counts.claims += 1
      const line = text.slice(0, match.index).split('\n').length
      const value = Number(match[1])
      if (!seen.has(value)) seen.set(value, [])
      seen.get(value).push(`${short}:${line}`)
    }
  }
  if (seen.size > 1) {
    const groups = [...seen.entries()].map(([value, where]) => `${value} (${where.join(', ')})`)
    fail('end-to-end checks', `the documented count disagrees: ${groups.join(' vs ')}`)
  }
  return seen.size === 1 ? [...seen.keys()][0] : null
}

const RELEASE_URL = /https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/(releases\/tag|compare)\/([^\s)"'<>\]]+)/g

/**
 * A release page and a comparison only exist once the tag behind them was
 * pushed. Every other check leaves these alone: the walker only resolves links
 * that name a file, so an `https://…/releases/tag/v0.1.0` that 404s passed as
 * "resolved". The changelog is read here and nowhere else, which is where the
 * only two such links in the repository were.
 */
function releaseLinksIn(files) {
  const links = []
  for (const file of files) {
    const text = stripFences(readFileSync(file, 'utf8'))
    const short = relative(repoRoot, file)
    for (const match of text.matchAll(RELEASE_URL)) {
      const [, owner, repo, kind, target] = match
      if (`${owner}/${repo}` !== REPO) continue
      const line = text.slice(0, match.index).split('\n').length
      const wanted = kind === 'releases/tag' ? [target] : target.split('...').filter((part) => /^v?\d/.test(part))
      links.push({ where: `${short}:${line}`, kind, wanted })
    }
  }
  return links
}

/**
 * The tags origin has. Origin is asked rather than this clone, because a tag
 * that lives only here still resolves to a 404 on github.com — that is exactly
 * how a release link looked real while the repository published none. There is
 * no fallback to the local tags for the same reason: they are the illusion.
 */
function publishedTags() {
  const output = spawnSync('git', ['ls-remote', '--tags', '--refs', 'origin'], { cwd: repoRoot, encoding: 'utf8', timeout: 20000 })
  if (output.error || output.status !== 0) {
    const reason = (output.error?.message ?? output.stderr ?? '').trim() || `exit ${output.status}`
    fail('git ls-remote --tags origin', `could not read the tags origin publishes, so no release link or status claim can be judged: ${reason}`)
    return null
  }
  const tags = new Set()
  for (const line of output.stdout.split('\n')) {
    const ref = line.trim().split(/\s+/).pop()
    if (ref?.startsWith('refs/tags/')) tags.add(ref.slice('refs/tags/'.length))
  }
  return tags
}

function checkReleaseLinks(links, published) {
  for (const { where, kind, wanted } of links) {
    // `publishedTags` already failed with the reason it could not ask.
    if (!published) continue
    const missing = wanted.filter((tag) => !published.has(tag))
    if (missing.length === 0) continue
    const known = published.size === 0 ? 'none' : [...published].sort().join(', ')
    const verb = kind === 'releases/tag' ? 'links to the release' : 'compares the tags'
    fail(`${where}`, `${verb} ${missing.join(' and ')}, which origin does not publish, so the page answers 404 (tags there: ${known})`)
  }
}

/**
 * A section that calls its version unpublished is a claim about two services
 * rather than about the file: the tag origin would need to cut the release, and
 * the version npm would serve a client. Both are asked, because the sentence is
 * false the day either exists, and nothing else in the repository reads it.
 */
function unpublishedClaimsIn(file) {
  const short = relative(repoRoot, file)
  const claims = []
  const seen = new Set()
  let section = null
  for (const [index, line] of stripFences(readFileSync(file, 'utf8')).split('\n').entries()) {
    if (/^##\s/.test(line)) {
      const heading = /^##\s+\[?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)\]?\s*(?:-\s+.*)?$/.exec(line)
      section = heading ? heading[1] : null
      continue
    }
    if (!section) continue
    if (!/\b(?:not published|unpublished)\b/i.test(line)) continue
    // The line may name the version it is about; the section heading is only
    // the fallback, because a section can carry a note about another version.
    const named = /\b(\d+\.\d+\.\d+)\b/.exec(line)
    const version = named ? named[1] : section
    if (seen.has(version)) continue
    seen.add(version)
    claims.push({ version, where: `${short}:${index + 1}` })
  }
  return claims
}

/** What npm answers for one version: served, absent, or a reason it could not say. */
async function npmServes(name, version) {
  const url = `https://registry.npmjs.org/${encodeURIComponent(name)}/${encodeURIComponent(version)}`
  try {
    const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) })
    await response.arrayBuffer()
    if (response.status === 404) return { url, serves: false }
    if (response.status === 200) return { url, serves: true }
    return { url, error: `the registry answered HTTP ${response.status}` }
  } catch (error) {
    const reason = error?.name === 'TimeoutError' ? 'no answer within 15s' : (error?.message ?? String(error))
    return { url, error: reason }
  }
}

async function checkReleaseStatus(claims, published, packageName) {
  for (const claim of claims) {
    // `publishedTags` already failed with the reason it could not ask.
    if (!published) continue
    const tags = [`v${claim.version}`, claim.version].filter((tag) => published.has(tag))
    if (tags.length > 0) {
      fail(claim.where, `says ${claim.version} is not published, but origin publishes ${tags.join(' and ')}, so the release exists`)
    }
    const npm = await npmServes(packageName, claim.version)
    if (npm.error) {
      fail(claim.where, `cannot judge the ${claim.version} claim, so it would pass untested: ${npm.error} (${npm.url})`)
      continue
    }
    if (npm.serves) {
      fail(claim.where, `says ${claim.version} is not published, but npm serves ${packageName}@${claim.version} (${npm.url})`)
    }
  }
}


function lineOf(text, index) {
  return text.slice(0, index).split('\n').length
}

/**
 * The console keeps its own registry. The checks above read the packaged
 * server's `src/tools/env.ts`, so nothing noticed that the console README said
 * 305 tools while that registry registered 309, or that a tool was live in
 * `tools/list` but absent from the group list the profile filter uses.
 */
function consoleRegistry() {
  const where = 'console/agent-env-mcp-server/src/tools/env.ts'
  const path = resolve(repoRoot, where)
  if (!exists(path)) {
    fail(where, 'the console registry is missing, so its counts cannot be checked')
    return null
  }
  const source = readFileSync(path, 'utf8')
  const start = source.indexOf('export const TOOL_GROUPS')
  if (start === -1) {
    fail(where, 'no TOOL_GROUPS export, so the console counts cannot be checked')
    return null
  }
  const end = source.indexOf('\n]', start)
  const block = source.slice(start, end === -1 ? undefined : end)
  // A comment may sit between `{` and `group:`, so the pattern has to step over
  // one. Without that it skipped `agent_self` and reported 46 groups and 354
  // tools for a registry that holds 47 and 357.
  const entries = [...block.matchAll(/\{\s*(?:\/\/[^\n]*\n\s*)*group:\s*'([^']+)',\s*tools:\s*\[([\s\S]*?)\]/g)].map((match) => ({
    group: match[1],
    tools: [...match[2].matchAll(/'([A-Za-z0-9_]+)'/g)].map((tool) => tool[1]),
  }))
  if (entries.length < 20) {
    fail(where, `only ${entries.length} groups parsed from TOOL_GROUPS; the parser is out of date`)
    return null
  }
  // Three tools sit in two groups, so the flat list is longer than the number of
  // tools the product advertises. The count has to be distinct names.
  const flat = entries.flatMap((entry) => entry.tools)
  return { groups: entries.map((entry) => entry.group), tools: [...new Set(flat)], entries }
}

/**
 * The product metrics quote thresholds that live in code. The runbook repeats
 * them in one table row per metric and this check compares the two, so a target
 * that moves in `PRODUCT_SLO` without the page (or the other way round) fails.
 */
function productSlo() {
  const where = 'console/agent-env-mcp-server/src/product/metrics.ts'
  const path = resolve(repoRoot, where)
  if (!exists(path)) {
    fail(where, 'the product metrics module is missing, so its thresholds cannot be checked')
    return null
  }
  const source = readFileSync(path, 'utf8')
  const start = source.indexOf('export const PRODUCT_SLO = {')
  const end = start === -1 ? -1 : source.indexOf('\n}', start)
  if (start === -1 || end === -1) {
    fail(where, 'no PRODUCT_SLO table, so the documented thresholds cannot be checked')
    return null
  }
  const block = source.slice(start, end)
  const entries = [...block.matchAll(
    /(\w+):\s*\{\s*target:\s*(null|-?[\d.]+),\s*stretch:\s*(null|-?[\d.]+),\s*direction:\s*'([a-z_]+)',[^}]*scope:\s*'([\d.]+|none)'/g,
  )].map((match) => ({
    id: match[1],
    target: match[2],
    stretch: match[3],
    direction: match[4],
    scope: match[5],
  }))
  if (entries.length < 5) {
    fail(where, `only ${entries.length} metrics parsed from PRODUCT_SLO; the parser is out of date`)
    return null
  }
  return { entries, where }
}

/** How many MCP client profiles the server exposes. */
function mcpProfileCount() {
  const source = readFileSync(resolve(repoRoot, 'console/agent-env-mcp-server/src/tools/env.ts'), 'utf8')
  const start = source.indexOf('export const MCP_CLIENT_PROFILES')
  if (start === -1) {
    fail('console/agent-env-mcp-server/src/tools/env.ts', 'no MCP_CLIENT_PROFILES export, so a profile count cannot be checked')
    return null
  }
  const block = source.slice(start, source.indexOf('\n]', start))
  const count = [...block.matchAll(/\{\s*id:\s*'/g)].length
  if (count === 0) fail('console/agent-env-mcp-server/src/tools/env.ts', 'MCP_CLIENT_PROFILES parsed to zero profiles; the parser is out of date')
  return count
}

/** The suite prints its own name; every file that quotes a count has to match it. */
function consoleSuiteCount() {
  const where = 'console/tests/self-improvement.test.ts'
  const path = resolve(repoRoot, where)
  if (!exists(path)) {
    fail(where, 'the console suite is missing, so the documented count cannot be checked')
    return null
  }
  const match = /ALL (\d+) ALL-IN-ONE/.exec(readFileSync(path, 'utf8'))
  if (!match) {
    fail(where, 'the suite no longer prints "ALL <n> ALL-IN-ONE …", so the documented count cannot be checked')
    return null
  }
  return Number(match[1])
}

function checkConsoleDocs(registry, suiteTotal) {
  if (!registry) return null
  const toolCount = registry.tools.length
  const groupCount = registry.groups.length
  const readmeWhere = 'console/README.md'
  const readmePath = resolve(repoRoot, readmeWhere)
  if (!exists(readmePath)) {
    fail(readmeWhere, 'the console README is missing, so its catalogue cannot be checked')
    return null
  }
  const readme = readFileSync(readmePath, 'utf8')
  const heading = /MCP Tool Catalog \((\d+) Tools Across (\d+) Groups\)/.exec(readme)
  if (!heading) {
    fail(readmeWhere, `no "MCP Tool Catalog (<n> Tools Across <n> Groups)" heading; the console registry has ${toolCount} tools in ${groupCount} groups`)
  } else {
    counts.claims += 2
    if (Number(heading[1]) !== toolCount || Number(heading[2]) !== groupCount) {
      fail(
        `${readmeWhere}:${lineOf(readme, heading.index)}`,
        `says ${heading[1]} tools across ${heading[2]} groups; the console registry has ${toolCount} tools in ${groupCount} groups`,
      )
    }
  }

  // The catalogue row is what a reader uses to find a tool, so the three groups
  // this repository added last have to name every tool in the row.
  for (const entry of registry.entries) {
    if (!['test', 'outcomes', 'reflections'].includes(entry.group)) continue
    const row = readme.split('\n').find((line) => line.startsWith(`| \`${entry.group}\` |`))
    if (!row) {
      fail(readmeWhere, `no catalogue row for the \`${entry.group}\` group`)
      continue
    }
    for (const tool of entry.tools) {
      if (!row.includes(`\`${tool}\``)) fail(readmeWhere, `the \`${entry.group}\` row does not list \`${tool}\``)
    }
  }

  if (suiteTotal !== null) {
    const quoting = [
      ['README.md', resolve(repoRoot, 'README.md')],
      ['.github/workflows/ci.yml', resolve(repoRoot, '.github/workflows/ci.yml')],
      [readmeWhere, readmePath],
    ]
    for (const [label, path] of quoting) {
      if (!exists(path)) continue
      const text = readFileSync(path, 'utf8')
      for (const match of text.matchAll(/(\d+)\s+suites\b/g)) {
        counts.claims += 1
        if (Number(match[1]) !== suiteTotal) {
          fail(`${label}:${lineOf(text, match.index)}`, `says ${match[1]} suites; the console suite prints ${suiteTotal}`)
        }
      }
    }
  }

  const runbookWhere = 'console/docs/operator-runbook.md'
  const runbookPath = resolve(repoRoot, runbookWhere)
  if (!exists(runbookPath)) {
    fail(runbookWhere, 'the operator runbook is missing')
  } else {
    const runbook = readFileSync(runbookPath, 'utf8')
    if (!/^## \d+\. Refleksje z ugruntowaniem$/m.test(runbook)) {
      fail(runbookWhere, 'no "## <n>. Refleksje z ugruntowaniem" section, so the grounded reflections are not documented')
    }
    const reflections = registry.entries.find((entry) => entry.group === 'reflections')?.tools ?? []
    for (const tool of reflections) {
      if (!runbook.includes(`\`${tool}\``)) fail(runbookWhere, `does not document \`${tool}\``)
    }
  }

  const slo = productSlo()
  if (slo) {
    const runbook = exists(runbookPath) ? readFileSync(runbookPath, 'utf8') : ''
    for (const entry of slo.entries) {
      counts.claims += 1
      const cell = (value) => (value === 'null' ? '-' : value)
      const row = `| \`${entry.id}\` | \`${entry.direction}\` | \`${cell(entry.target)}\` | \`${cell(entry.stretch)}\` | \`${entry.scope}\` |`
      if (!runbook.includes(row)) {
        fail(runbookWhere, `no SLO row for ${entry.id}; the code says ${row}`)
      }
    }
  }

  const packagePath = resolve(repoRoot, 'console/package.json')
  const changelogWhere = 'console/CHANGELOG.md'
  const changelogPath = resolve(repoRoot, changelogWhere)
  if (exists(packagePath) && exists(changelogPath)) {
    const version = JSON.parse(readFileSync(packagePath, 'utf8')).version
    const changelog = readFileSync(changelogPath, 'utf8')
    const newest = /^##\s+(\d+\.\d+\.\d+)/m.exec(changelog)
    if (!newest) {
      fail(changelogWhere, 'no "## <version>" section, so the version cannot be read')
    } else if (newest[1] !== version) {
      fail(
        `${changelogWhere}:${lineOf(changelog, newest.index)}`,
        `newest section is ${newest[1]}; console/package.json is ${version}`,
      )
    }
    counts.claims += 1
  }

  const planWhere = 'docs/all-in-one-plan.md'
  const planPath = resolve(repoRoot, planWhere)
  if (!exists(planPath)) {
    fail(planWhere, 'the plan is missing, so a point marked done cannot be checked')
  } else {
    const plan = readFileSync(planPath, 'utf8')
    counts.claims += 1
    if (!new RegExp(`\\|\\s*Narzędzia\\s*\\|\\s*${toolCount}\\s+w\\s+${groupCount}\\s+grupach`).test(plan)) {
      fail(planWhere, `the tools row does not say "${toolCount} w ${groupCount} grupach"; the console registry has that count`)
    }
    const c2 = /^#### C2\.[^\n]*$/m.exec(plan)
    if (!c2) {
      fail(planWhere, 'no "#### C2." heading')
    } else {
      if (!c2[0].includes('✅')) fail(planWhere, 'the C2 heading is not marked done with ✅')
      const next = plan.indexOf('\n#### ', c2.index + 1)
      const body = plan.slice(c2.index, next === -1 ? undefined : next)
      if (!body.includes('**Otwarte:**')) {
        fail(planWhere, 'the C2 section names nothing under "**Otwarte:**", so what stays open is unstated')
      }
    }
  }

  return { tools: toolCount, groups: groupCount, suites: suiteTotal }
}

const markdown = [resolve(packageRoot, 'README.md')]
for (const name of readdirSync(resolve(packageRoot, 'docs')).sort()) {
  if (name.endsWith('.md')) markdown.push(resolve(packageRoot, 'docs', name))
}

const { groups, tools } = registry()
for (const file of markdown) {
  counts.files += 1
  checkLinks(file)
  checkClaims(file, tools.length, groups.length)
}
const documented = checkToolReference(tools)
const consoleCatalogue = consoleRegistry()
const consoleDocs = checkConsoleDocs(consoleCatalogue, consoleSuiteCount())
// The root page is the product page for the console (the 338-tool catalogue),
// not the packaged 88-tool server page it replaced, so its meta description is
// held to the console registry it actually advertises.
const meta = checkMetaDescription(
  consoleCatalogue ? consoleCatalogue.tools.length : tools.length,
  consoleCatalogue ? consoleCatalogue.groups.length : groups.length,
)
const checks = checkCheckCounts(markdown)
// Judging one of these means asking origin, so the remote is only asked when
// there is a link to judge: a run whose docs name no release stays offline, and
// a link that cannot be judged fails instead of passing.
const releaseLinks = releaseLinksIn([
  ...markdown,
  resolve(packageRoot, 'CHANGELOG.md'),
  resolve(repoRoot, 'README.md'),
  resolve(repoRoot, 'src/content.ts'),
])
const claims = unpublishedClaimsIn(resolve(packageRoot, 'CHANGELOG.md'))
const published = releaseLinks.length > 0 || claims.length > 0 ? publishedTags() : null
checkReleaseLinks(releaseLinks, published)
const packageName = JSON.parse(readFileSync(resolve(packageRoot, 'package.json'), 'utf8')).name
await checkReleaseStatus(claims, published, packageName)

const tagSource = published ? `the ${published.size} tags on origin` : 'tags origin could not be read'

console.log(`verify:docs  ${counts.files} files`)
console.log(`  links      ${counts.links} relative and repository links, ${counts.anchors} with an anchor`)
console.log(`  claims     ${counts.claims} numbers (${tools.length} tools, ${groups.length} groups${checks === null ? '' : `, ${checks} end-to-end checks`})`)
console.log(`  reference  ${documented} documented tools for ${tools.length} registered`)
console.log(
  consoleDocs === null
    ? '  console    the console catalogue could not be read'
    : `  console    ${consoleDocs.tools} tools in ${consoleDocs.groups} groups in console/README.md${consoleDocs.suites === null ? '' : `, ${consoleDocs.suites} suites in the suite name, the root README, ci.yml and the console README`}`,
)
console.log(
  meta === null
    ? '  meta       index.html has no counts to show'
    : `  meta       ${meta.tools} tools in ${meta.groups} groups in index.html meta description`,
)
console.log(
  releaseLinks.length === 0
    ? '  releases   no GitHub release or comparison link to judge'
    : `  releases   ${releaseLinks.length} GitHub release and comparison links, judged against ${tagSource}`,
)
console.log(
  claims.length === 0
    ? '  status     no section claims a version is unpublished'
    : `  status     ${claims.length === 1 ? '1 section claims' : `${claims.length} sections claim`} an unpublished version (${claims.map((claim) => claim.version).join(', ')}), judged against ${tagSource} and the npm registry`,
)

// The whole repository, not only the packaged README and docs: a stale path or
// a stale number under `console/` or `docs/` was invisible before this pass.
const repoMarkdown = collectMarkdown(repoRoot)
problems.push(...checkLinksAndAnchors(repoRoot, repoMarkdown))
const citedPathExceptions = [
  {
    file: 'agent-env-mcp-server/docs/assist.md',
    path: 'ai/assist-runner.ts',
    reason: 'quotes the layout of the AI SDK package, not a file of this repository',
  },
  {
    file: 'agent-env-mcp-server/docs/pages.md',
    path: 'packages/wrangler/src/pages/upload.ts',
    reason: 'quotes the Wrangler package source that defines the upload API',
  },
  {
    file: 'agent-env-mcp-server/docs/pages.md',
    path: 'api/pages/deploy.ts',
    reason: 'quotes the Wrangler package source that defines the deploy API',
  },
  {
    file: 'agent-env-mcp-server/docs/tools.md',
    path: 'docs/preview.png',
    reason: 'an example output path inside a user workspace, not a repository file',
  },
]
const history = repoMarkdown.filter((file) => /CHANGELOG\.md$/.test(file))
problems.push(...checkCitedPaths(repoRoot, repoMarkdown.filter((file) => !history.includes(file)), citedPathExceptions))
problems.push(
  ...checkNumericClaims(repoRoot, repoMarkdown.filter((file) => !history.includes(file)), {
    toolCounts: [tools.length, consoleCatalogue ? consoleCatalogue.tools.length : tools.length],
    groupCounts: [groups.length, consoleCatalogue ? consoleCatalogue.groups.length : groups.length],
    suiteCount: consoleSuiteCount(),
    profileCount: mcpProfileCount(),
    version: JSON.parse(readFileSync(resolve(repoRoot, 'console/package.json'), 'utf8')).version,
  }),
)
problems.push(
  ...checkChangelog(resolve(repoRoot, 'console/CHANGELOG.md'), {
    from: '0.1.0',
    to: JSON.parse(readFileSync(resolve(repoRoot, 'console/package.json'), 'utf8')).version,
  }),
)
const suiteCatalog = checkSuiteCatalog({
  catalogPath: resolve(repoRoot, 'console/docs/suite-catalog.md'),
  testFiles: [
    resolve(repoRoot, 'console/tests/self-improvement.test.ts'),
    resolve(repoRoot, 'console/tests/agent-control-suite.ts'),
  ],
  minSuite: 60,
})
problems.push(...suiteCatalog.problems)
if (consoleCatalogue) {
  problems.push(
    ...checkGroupCatalog({ readmePath: resolve(repoRoot, 'console/README.md'), groups: consoleCatalogue.groups }),
  )
}
problems.push(...checkTaskLoopRules(repoRoot))

if (problems.length > 0) {
  for (const problem of problems.slice(0, 60)) console.log(`FAIL ${problem}`)
  if (problems.length > 40) console.log(`… ${problems.length - 40} more`)
  console.log(`\n${problems.length} problem(s)`)
  process.exit(1)
}
console.log('\nEvery link resolves, every anchor exists, every number matches the registry, the console catalogue agrees with its own registry and every unpublished version is still unpublished.')
