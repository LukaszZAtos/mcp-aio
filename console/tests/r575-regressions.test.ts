/**
 * R575 regression checks: root site version is unified, the security-scan CI
 * job checks only security, caches are bounded, the task schema snapshot path is
 * independent of cwd, and responsive-images removes every stale output file.
 * Run from console/: npx tsx tests/r575-regressions.test.ts
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const read = (path: string) => readFileSync(join(repoRoot, path), 'utf8')

// Root site declares the same version as the product package.
const rootPkg = JSON.parse(read('package.json')) as { version: string; scripts?: Record<string, string> }
const consolePkg = JSON.parse(read('console/package.json')) as { version: string }
assert.equal(rootPkg.version, consolePkg.version, 'root site package.json must match console/package.json version')
assert.ok(read('scripts/check-facts.mjs').includes("site pkg"), 'check:facts reports the root site package version')

// The contributor guide must stay on the current version and its npx tsx
// commands must be picked up from the console test plan.
const guide = read('console/docs/contributing.md')
assert.ok(guide.includes('**0.1.76**'), 'contributing guide names the current console version')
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

// R577: root site installs from bun.lock, so it gets a bun audit gate in
// package.json and in the Root site CI job (after install, before build).
assert.equal(rootPkg.scripts?.['security:audit'], 'node scripts/root-audit.mjs', 'root package defines security:audit')
const siteJobStart = ci.indexOf('  site:')
const siteJobEnd = ci.indexOf('  site-browser:', siteJobStart)
assert.ok(siteJobStart >= 0 && siteJobEnd > siteJobStart, 'ci.yml has the Root site job')
const siteJob = ci.slice(siteJobStart, siteJobEnd)
const installAt = siteJob.indexOf('bun install --frozen-lockfile')
const auditAt = siteJob.indexOf('bun run security:audit')
const typecheckAt = siteJob.indexOf('bun run typecheck')
const buildAt = siteJob.indexOf('bun run build')
assert.ok(installAt >= 0 && auditAt > installAt, 'Root site job audits root dependencies after bun install')
assert.ok(typecheckAt > auditAt && buildAt > typecheckAt, 'Root site audit runs before typecheck and build')
const rootAuditSource = read('scripts/root-audit.mjs')
assert.ok(rootAuditSource.includes("['audit', '--json']"), 'root audit calls bun audit --json')
assert.ok(rootAuditSource.includes('process.env.BUN_BIN'), 'root audit supports BUN_BIN for regression tests')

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

// R577: root audit gate behavior with a fake bun binary.
const auditTemp = mkdtempSync(join(tmpdir(), 'r577-root-audit-'))
try {
  const auditScript = join(repoRoot, 'scripts', 'root-audit.mjs')
  const runAudit = (payload: string, exitCode: number) => {
    const fakeBun = join(auditTemp, `fake-bun-${exitCode}-${Math.random().toString(36).slice(2)}.sh`)
    writeFileSync(fakeBun, `#!/bin/sh\nprintf '%s' '${payload}'\nexit ${exitCode}\n`, { mode: 0o755 })
    chmodSync(fakeBun, 0o755)
    return spawnSync(process.execPath, [auditScript], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: { ...process.env, BUN_BIN: fakeBun },
    })
  }
  const clean = runAudit('{}', 0)
  assert.equal(clean.status, 0, clean.stderr || clean.stdout)
  assert.ok(clean.stdout.includes('0 advisories'), 'root audit reports zero advisories')
  const cleanNpmShape = runAudit(JSON.stringify({ auditReportVersion: 2, vulnerabilities: {}, metadata: {} }), 0)
  assert.equal(cleanNpmShape.status, 0, cleanNpmShape.stderr || cleanNpmShape.stdout)
  const advisory = runAudit(JSON.stringify({
    advisories: {
      hono: { name: 'hono', severity: 'high', title: 'fixture advisory', range: '<4.13.28', url: 'https://example.test/advisory' },
    },
  }), 1)
  assert.equal(advisory.status, 1, 'root audit fails on advisories')
  assert.ok(advisory.stderr.includes('1 known advisory'), 'root audit counts advisories')
  assert.ok(advisory.stderr.includes('hono@<4.13.28 [high]'), 'root audit names package, range and severity')
  assert.ok(!advisory.stderr.includes('FIXTURE_SECRET'), 'root audit prints no secret data')
  const nonzeroEmpty = runAudit('{}', 2)
  assert.equal(nonzeroEmpty.status, 1, 'root audit does not hide a nonzero bun exit')
  assert.ok(nonzeroEmpty.stderr.includes('without advisories'))
  const invalid = runAudit('not json', 1)
  assert.equal(invalid.status, 1, 'root audit fails on invalid output')
  assert.ok(invalid.stderr.includes('not valid JSON'))
  const missing = spawnSync(process.execPath, [auditScript], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, BUN_BIN: join(auditTemp, 'missing-bun') },
  })
  assert.equal(missing.status, 2, 'root audit reports a missing bun binary')
  assert.ok(missing.stderr.includes('command not found'))
} finally {
  rmSync(auditTemp, { recursive: true, force: true })
}

// R579: dependency review and TypeScript 7 config regression guards.
const rootManifest = JSON.parse(read('package.json')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
const majorOf = (range: string | undefined) => Number(String(range ?? '').replace(/^[^0-9]*/, '').split('.')[0])
assert.equal(majorOf(rootManifest.dependencies?.hono), 5, 'root hono major reviewed and enabled')
assert.equal(majorOf(rootManifest.dependencies?.motion), 15, 'root motion major reviewed and enabled')
assert.equal(majorOf(rootManifest.devDependencies?.typescript), 7, 'root TypeScript major reviewed and enabled')
assert.equal(majorOf(rootManifest.devDependencies?.['@cloudflare/vite-plugin']), 1, 'Cloudflare Vite plugin stays on 1.x until cloudflare.config migration')
const rootTsconfig = JSON.parse(read('tsconfig.json')) as { compilerOptions?: Record<string, unknown> }
assert.equal('baseUrl' in (rootTsconfig.compilerOptions ?? {}), false, 'root tsconfig has no removed baseUrl option for TypeScript 7')
assert.deepEqual(rootTsconfig.compilerOptions?.paths, { '@/*': ['./src/*'] }, 'root tsconfig paths are relative for TypeScript 7')
assert.equal(existsSync(join(repoRoot, 'wrangler.jsonc')), true, 'root Worker still uses wrangler.jsonc on plugin 1.x')
assert.equal(existsSync(join(repoRoot, 'cloudflare.config.ts')), false, 'plugin 2.x migration file is absent until the dedicated migration round')

// R577: the published context-cost model derives measured constants from
// tasks.json and its live-prefix table matches the README profile table.
const contextCostSource = read('console/scripts/context-cost-check.mts')
assert.ok(contextCostSource.includes("docs/proof-agent-ux/tasks.json"), 'context cost reads measured tasks.json')
assert.ok(contextCostSource.includes('measuredTasks('), 'context cost builds task rows from measured data')
assert.ok(!/export const T55_FULL_SCHEMA = 208_/.test(contextCostSource), 'full schema token constant is not hard-coded')
const readmeText = read('README.md')
const readmeProfiles = new Map(
  [...readmeText.matchAll(/\| `([a-z]+)` \| [^|]+ \| (\d+) entries \| ([\d,]+) \|/g)].map((match) => [
    match[1]!,
    { entries: Number(match[2]), tokens: Number(match[3]!.replace(/,/g, '')) },
  ]),
)
const costModelDoc = read('console/docs/context-cost-model.md')
const liveTable = costModelDoc.slice(costModelDoc.indexOf('## 5. Live prefix check'))
for (const profile of ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full']) {
  const row = liveTable.match(new RegExp(`\\| ${profile} \\| ([\\d,]+) \\| ([\\d,]+) \\| ([\\d,]+) \\| ([\\d,]+) \\|`))
  assert.ok(row, `context-cost live table has ${profile}`)
  const entries = Number(row[1]!.replace(/,/g, ''))
  const tokens = Number(row[3]!.replace(/,/g, ''))
  const tableTokens = Number(row[4]!.replace(/,/g, ''))
  const readmeRow = readmeProfiles.get(profile)
  assert.ok(readmeRow, `README profile table has ${profile}`)
  assert.equal(entries, readmeRow.entries, `context-cost table entries match README for ${profile}`)
  assert.equal(tokens, readmeRow.tokens, `context-cost table tokens match README for ${profile}`)
  assert.equal(tableTokens, readmeRow.tokens, `context-cost README table column matches README for ${profile}`)
}
for (const stale of ['| ops | 230 |', '| full | 398 |', '118554', '208,749 | 208,749']) {
  assert.ok(!liveTable.includes(stale), `context-cost live table has no stale value ${stale}`)
}

console.log('PASS R575/R577/R579 regressions: root version, scoped security job, root bun audit gate and CI step, dependency policy/TypeScript 7 config guards, context-cost doc/README consistency, cache bounds, cwd-independent catalog path, responsive cleanup')
