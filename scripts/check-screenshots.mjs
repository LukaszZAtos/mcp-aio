/*
  R405: verifies the six localized hero screenshots against the page, the file
  on disk and the console UI history.

  A screenshot fails the build when:
  - its manifest language does not match the language of the page that uses
    the file (src/shell-content.ts SHOT_LANGS and console-overview-<lang>.png);
  - its manifest SHA-256 does not match the file on disk;
  - its recorded commit is older than the last commit touching the console UI
    it depicts (console/src excluding the server/ handlers, and console/index.html).

  The manifest must store the language code, page route, viewport, theme
  (phosphor), file hash and capture commit for each shot. Run from the
  repository root:

    node scripts/check-screenshots.mjs --check
    node scripts/check-screenshots.mjs --check --manifest <path>
*/
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CONSOLE_UI_PATHS = ['console/src', ':(exclude)console/src/server', 'console/index.html']
const EXPECTED_VIEWPORT = { width: 1440, height: 900, deviceScaleFactor: 2 }
const EXPECTED_ROUTE = 'overview'
const EXPECTED_THEME = 'phosphor'
const HERO_DIR = 'public/images/hero'

function parseArgs(argv) {
  let manifest = join(ROOT, 'src', 'hero.generated.json')
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--check') continue
    if (arg === '--manifest') {
      const value = argv[i + 1]
      if (!value) {
        console.error('check-screenshots: --manifest needs a path')
        process.exit(2)
      }
      manifest = resolve(value)
      i += 1
      continue
    }
    console.error(`check-screenshots: unknown argument ${arg}`)
    process.exit(2)
  }
  return { manifest }
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex')

function git(args, { allowFailure = false } = {}) {
  try {
    return execFileSync('git', args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  } catch (error) {
    if (allowFailure) return null
    throw error
  }
}

function isAncestor(older, newer) {
  return git(['merge-base', '--is-ancestor', older, newer], { allowFailure: true }) !== null
}

function ensureHistory() {
  if (git(['rev-parse', '--is-shallow-repository'], { allowFailure: true }) !== 'true') return
  for (const args of [
    ['fetch', '--unshallow', '--quiet', '--filter=blob:none', 'origin'],
    ['fetch', '--unshallow', '--quiet', 'origin'],
  ]) {
    try {
      execFileSync('git', args, {
        cwd: ROOT,
        stdio: ['ignore', 'ignore', 'pipe'],
      })
      if (git(['rev-parse', '--is-shallow-repository'], { allowFailure: true }) !== 'true') return
    } catch {
      // Try the next fetch form; if none succeeds the checks below report the
      // missing commit or UI history instead of hiding the problem.
    }
  }
}

function sameViewport(value) {
  return (
    value &&
    value.width === EXPECTED_VIEWPORT.width &&
    value.height === EXPECTED_VIEWPORT.height &&
    value.deviceScaleFactor === EXPECTED_VIEWPORT.deviceScaleFactor
  )
}

async function main() {
  const { manifest: manifestPath } = parseArgs(process.argv.slice(2))
  const problems = []

  const content = await readFile(join(ROOT, 'src', 'shell-content.ts'), 'utf8')
  const langList =
    content.match(/export const SHOT_LANGS:\s*ShotLang\[\]\s*=\s*\[([^\]]+)\]/)?.[1] ?? ''
  const pageLangs = [...langList.matchAll(/'([a-z]{2})'/g)].map((match) => match[1])
  if (pageLangs.length === 0) {
    problems.push('src/shell-content.ts does not declare SHOT_LANGS, so the page languages cannot be checked')
  }
  if (!content.includes('file: `${HERO_BASE}${lang}.png`')) {
    problems.push('src/shell-content.ts does not build language-specific hero file names from the language')
  }
  const pageByFile = new Map(
    pageLangs.map((lang) => [`console-overview-${lang}.png`, lang]),
  )

  let manifest
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  } catch (error) {
    problems.push(`cannot read ${manifestPath}: ${error instanceof Error ? error.message : String(error)}`)
  }

  if (!manifest) {
    report(problems)
    return
  }

  for (const key of ['generatedBy', 'version', 'viewport', 'theme', 'route', 'langs', 'commit', 'shots']) {
    if (manifest[key] === undefined) problems.push(`manifest is missing required field "${key}"`)
  }
  if (manifest.generatedBy !== 'scripts/capture-hero.mjs') {
    problems.push(`manifest generatedBy is ${manifest.generatedBy}, expected scripts/capture-hero.mjs`)
  }
  if (manifest.route !== EXPECTED_ROUTE) {
    problems.push(`manifest route is ${manifest.route}, expected ${EXPECTED_ROUTE}`)
  }
  if (manifest.theme !== EXPECTED_THEME) {
    problems.push(`manifest theme is ${manifest.theme}, expected ${EXPECTED_THEME}`)
  }
  if (!sameViewport(manifest.viewport)) {
    problems.push(
      `manifest viewport is ${JSON.stringify(manifest.viewport)}, expected ${JSON.stringify(EXPECTED_VIEWPORT)}`,
    )
  }
  if (!Array.isArray(manifest.langs)) {
    problems.push('manifest langs is not an array')
  } else {
    const shown = [...manifest.langs].sort()
    const expected = [...pageLangs].sort()
    if (JSON.stringify(shown) !== JSON.stringify(expected)) {
      problems.push(
        `manifest langs ${JSON.stringify(manifest.langs)} do not match page languages ${JSON.stringify(pageLangs)}`,
      )
    }
  }
  if (!/^[0-9a-f]{40}$/.test(manifest.commit ?? '')) {
    problems.push(`manifest commit ${manifest.commit ?? '(missing)'} is not a full commit SHA-1`)
  }

  ensureHistory()
  const uiRaw = git(['log', '-1', '--format=%H%x00%h%x00%s', '--', ...CONSOLE_UI_PATHS])
  const [uiCommit, uiShort, uiSubject] = uiRaw.split('\0')
  if (!uiCommit) {
    problems.push('cannot find the last console UI change in console/src (excluding server/) and console/index.html')
  }

  const shots = Array.isArray(manifest.shots) ? manifest.shots : []
  if (shots.length !== pageLangs.length) {
    problems.push(`manifest has ${shots.length} screenshots, expected ${pageLangs.length} (one per page language)`)
  }

  const seenFiles = new Set()
  const seenLangs = new Set()
  const seenHashes = new Set()

  for (const shot of shots) {
    const file = shot?.file ?? '(missing file)'
    const label = `screenshot ${file}`
    if (!shot || typeof shot !== 'object') {
      problems.push(`${label}: entry is not an object`)
      continue
    }
    if (seenFiles.has(shot.file)) problems.push(`${label}: duplicate manifest entry for this file`)
    seenFiles.add(shot.file)

    const pageLang = pageByFile.get(shot.file)
    if (!pageLang) {
      problems.push(`${label}: file does not match any page language in src/shell-content.ts`)
    } else if (shot.lang !== pageLang) {
      problems.push(
        `${label}: manifest language "${shot.lang ?? '(missing)'}" does not match page language "${pageLang}"`,
      )
    }
    if (pageLang) seenLangs.add(pageLang)

    if (shot.lang !== pageLang) {
      const expectedForLang = `console-overview-${shot.lang}.png`
      if (shot.file !== expectedForLang) {
        problems.push(`${label}: file is ${shot.file}, expected ${expectedForLang} for manifest language ${shot.lang}`)
      }
    }

    if (!pageLangs.includes(shot.lang)) {
      problems.push(`${label}: manifest language ${shot.lang ?? '(missing)'} is not a page language`)
    }
    if (shot.route !== EXPECTED_ROUTE) {
      problems.push(`${label}: route is ${shot.route}, expected ${EXPECTED_ROUTE}`)
    }
    if (shot.theme !== EXPECTED_THEME) {
      problems.push(`${label}: theme is ${shot.theme}, expected ${EXPECTED_THEME}`)
    }
    if (!sameViewport(shot.viewport)) {
      problems.push(
        `${label}: viewport is ${JSON.stringify(shot.viewport)}, expected ${JSON.stringify(EXPECTED_VIEWPORT)}`,
      )
    }
    if (shot.lang !== pageLang) {
      // The language mismatch above is the actionable failure; still check the
      // remaining fields so one run reports every problem in the manifest.
    }

    const expectedPath = `${HERO_DIR}/console-overview-${pageLang ?? shot.lang}.png`
    if (shot.path !== expectedPath) {
      problems.push(`${label}: path is ${shot.path ?? '(missing)'}, expected ${expectedPath}`)
    }

    const diskPath = join(ROOT, expectedPath)
    let bytes = null
    try {
      bytes = await readFile(diskPath)
    } catch {
      problems.push(`${label}: file ${expectedPath} is missing on disk`)
    }
    if (!/^[0-9a-f]{64}$/.test(shot.sha256 ?? '')) {
      problems.push(`${label}: manifest file hash is missing or not a SHA-256`)
    } else if (bytes) {
      const diskHash = sha256(bytes)
      if (diskHash !== shot.sha256) {
        problems.push(
          `${label}: file hash does not match the file on disk (manifest ${shot.sha256}, disk ${diskHash})`,
        )
      }
      if (seenHashes.has(shot.sha256)) {
        problems.push(`${label}: shares a file hash with another screenshot`)
      }
      seenHashes.add(shot.sha256)
    }
    if (bytes && Number.isInteger(shot.bytes) && shot.bytes !== bytes.length) {
      problems.push(`${label}: bytes is ${shot.bytes}, disk has ${bytes.length}`)
    }

    if (!/^[0-9a-f]{40}$/.test(shot.commit ?? '')) {
      problems.push(`${label}: commit ${shot.commit ?? '(missing)'} is not a full commit SHA-1`)
    } else if (git(['cat-file', '-e', `${shot.commit}^{commit}`], { allowFailure: true }) === null) {
      problems.push(`${label}: commit ${shot.commit} is not in this repository`)
    } else if (uiCommit && shot.commit !== uiCommit) {
      const olderByHistory = isAncestor(shot.commit, uiCommit)
      const newerByHistory = isAncestor(uiCommit, shot.commit)
      let older = olderByHistory
      if (!olderByHistory && !newerByHistory) {
        const shotTime = Number(git(['show', '-s', '--format=%ct', shot.commit]))
        const uiTime = Number(git(['show', '-s', '--format=%ct', uiCommit]))
        older = Number.isFinite(shotTime) && Number.isFinite(uiTime) && shotTime < uiTime
      }
      if (older) {
        problems.push(
          `${label}: commit ${shot.commit.slice(0, 12)} is older than the last console UI change ${uiShort} (${uiSubject})`,
        )
      }
    }
  }

  for (const lang of pageLangs) {
    if (!seenLangs.has(lang)) {
      problems.push(`manifest is missing a screenshot for page language "${lang}"`)
    }
  }

  report(problems, {
    count: shots.length,
    commit: manifest.commit,
    uiShort,
    uiSubject,
  })
}

function report(problems, summary = {}) {
  if (problems.length > 0) {
    console.error(`check-screenshots: ${problems.length} screenshot problem(s)`)
    for (const problem of problems) console.error(`  ${problem}`)
    console.error('check-screenshots: FAIL — screenshots do not match page languages, disk hashes or console UI history')
    process.exit(1)
  }
  const commit = String(summary.commit ?? '').slice(0, 12)
  console.log(
    `check-screenshots: PASS — ${summary.count} localized screenshots match page languages, disk SHA-256 hashes and console UI history (shots from ${commit}; last console UI change ${summary.uiShort} ${summary.uiSubject})`,
  )
}

main().catch((error) => {
  console.error(`check-screenshots: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
