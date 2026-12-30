/**
 * R575 regression checks: root site version is unified, the security-scan CI
 * job checks only security, caches are bounded, the task schema snapshot path is
 * independent of cwd, and responsive-images removes every stale output file.
 * Run from console/: npx tsx tests/r575-regressions.test.ts
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const read = (path: string) => readFileSync(join(repoRoot, path), 'utf8')

// Root site declares the same version as the product package.
const rootPkg = JSON.parse(read('package.json')) as { version: string }
const consolePkg = JSON.parse(read('console/package.json')) as { version: string }
assert.equal(rootPkg.version, consolePkg.version, 'root site package.json must match console/package.json version')
assert.ok(read('scripts/check-facts.mjs').includes("site pkg"), 'check:facts reports the root site package version')

// The contributor guide must stay on the current version and its npx tsx
// commands must be picked up from the console test plan.
const guide = read('console/docs/contributing.md')
assert.ok(guide.includes('**0.1.75**'), 'contributing guide names the current console version')
assert.ok(!guide.includes('0.1.72'), 'contributing guide has no stale 0.1.72 version')
const guideCheck = spawnSync('npx', ['tsx', 'scripts/check-contributing-guide.mts'], { cwd: consoleRoot, encoding: 'utf8' })
assert.equal(guideCheck.status, 0, guideCheck.stderr || guideCheck.stdout)

// The Dependency and surface scan job must stay scoped to the scan report;
// stale site screenshots/build id belong to the root site and dedicated jobs.
const ci = read('.github/workflows/ci.yml')
const securityJobStart = ci.indexOf('  security-scan:')
const securityJobEnd = ci.indexOf('  console-image:', securityJobStart)
assert.ok(securityJobStart >= 0 && securityJobEnd > securityJobStart, 'ci.yml has the security-scan job')
const securityJob = ci.slice(securityJobStart, securityJobEnd)
assert.ok(securityJob.includes('npm run security:scan'), 'security job runs the scan')
assert.ok(securityJob.includes('git diff --exit-code -- docs/proof-security/dependency-scan.md'), 'security job checks the committed scan report')
assert.ok(!securityJob.includes('verify:generated'), 'security job does not fail on unrelated generated site artifacts')

// Bounded in-process caches (memory leak guards).
const cacheBounds: Array<[string, string[]]> = [
  ['console/agent-env-mcp-server/src/tools/tool-search.ts', ['FUZZY_CACHE_MAX = 4096', 'FUZZY_CACHE.size >= FUZZY_CACHE_MAX']],
  ['console/agent-env-mcp-server/src/lib/regex-safety.ts', ['PROBE_CACHE_MAX = 1024', 'probeCache.size >= PROBE_CACHE_MAX']],
  ['console/agent-env-mcp-server/src/lib/docs-lookup.ts', ['DOCS_CACHE_MAX = 256', 'cache.size >= DOCS_CACHE_MAX']],
  ['console/agent-env-mcp-server/src/lib/package-verify.ts', ['PACKAGE_VERIFY_CACHE_MAX = 1024', 'cache.size >= PACKAGE_VERIFY_CACHE_MAX']],
  ['console/agent-env-mcp-server/src/lib/capabilities.ts', ['TOOL_CATEGORIES_CACHE_MAX = 1024', 'toolCategoriesCache.size >= TOOL_CATEGORIES_CACHE_MAX']],
  ['console/agent-env-mcp-server/src/irreversible/mrtr.ts', ['MRTR_CACHE_MAX = 64', 'keyCache.size >= MRTR_CACHE_MAX', 'codecCache.size >= MRTR_CACHE_MAX']],
  ['console/agent-env-mcp-server/src/deploy/deployment.ts', ['DEPLOY_CI_CACHE_TTL_MS = 30_000', 'DEPLOY_CI_CACHE_MAX = 16', 'ciCache.size >= DEPLOY_CI_CACHE_MAX']],
]
for (const [file, needles] of cacheBounds) {
  const source = read(file)
  for (const needle of needles) assert.ok(source.includes(needle), `${file} includes ${needle}`)
}

// Tool schema catalog path must not depend on process.cwd().
const taskHelpers = read('console/src/server/task-observability-helpers.ts')
assert.ok(taskHelpers.includes("join(consoleRoot(), 'docs', 'proof-agent-ux', 'tools-snapshot.json')"), 'task schema catalog uses consoleRoot()')
assert.ok(!taskHelpers.includes("join(process.cwd(), 'docs'"), 'task schema catalog does not use process.cwd()')

// responsive-images must remove stale widths/languages, not only unknown bases.
const responsive = read('scripts/responsive-images.mjs')
assert.ok(responsive.includes('const expectedFiles = new Set()'), 'responsive-images builds the exact expected output set')
assert.ok(responsive.includes('if (expectedFiles.has(name)) continue'), 'responsive-images removes files outside the exact expected set')

const temp = mkdtempSync(join(tmpdir(), 'r575-responsive-'))
try {
  mkdirSync(join(temp, 'public/images/hero'), { recursive: true })
  mkdirSync(join(temp, 'public/images/resp'), { recursive: true })
  mkdirSync(join(temp, 'src'), { recursive: true })
  // 1x1 transparent PNG; width 1 means no responsive step is produced.
  writeFileSync(
    join(temp, 'public/images/hero/console-overview-en.png'),
    Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  )
  writeFileSync(join(temp, 'src/hero.generated.json'), JSON.stringify({ shots: [{ file: 'console-overview-en.png', width: 1, height: 1 }] }))
  for (const name of ['console-overview-en-9999.webp', 'console-overview-en-640.avif', 'console-overview-de-640.webp']) {
    writeFileSync(join(temp, 'public/images/resp', name), Buffer.from('stale'))
  }
  writeFileSync(join(temp, 'public/images/resp/keep.txt'), 'keep')
  const run = spawnSync(process.execPath, [join(repoRoot, 'scripts/responsive-images.mjs')], { cwd: temp, encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr || run.stdout)
  for (const name of ['console-overview-en-9999.webp', 'console-overview-en-640.avif', 'console-overview-de-640.webp']) {
    assert.equal(existsSync(join(temp, 'public/images/resp', name)), false, `responsive-images removes stale ${name}`)
  }
  assert.equal(existsSync(join(temp, 'public/images/resp/keep.txt')), true, 'responsive-images keeps unrelated files')
} finally {
  rmSync(temp, { recursive: true, force: true })
}

console.log('PASS R575 regressions: root version, scoped security job, cache bounds, cwd-independent catalog path, responsive cleanup')
