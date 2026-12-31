/**
 * R573: proof freshness guard fails when the newest proof is older than the
 * newest functional commit and passes after a matching proof commit.
 * Run from console/: npx tsx tests/r573-proof-freshness.test.ts
 */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const consoleRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const script = join(consoleRoot, 'scripts', 'check-proof-freshness.mjs')
const root = mkdtempSync(join(tmpdir(), 'r573-proof-freshness-'))
const git = (args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
const run = () => spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' })
try {
  git(['init', '-q', '-b', 'main'])
  git(['config', 'user.email', 'r573@example.invalid'])
  git(['config', 'user.name', 'R573'])
  mkdirSync(join(root, 'console/src'), { recursive: true })
  mkdirSync(join(root, 'console/docs/proof'), { recursive: true })
  writeFileSync(join(root, 'console/src/app.ts'), 'export const a = 1\n')
  writeFileSync(join(root, 'console/docs/proof/R1-audit.md'), '# R1\n\nCI run: success\nDeploy: succeeded\n')
  git(['add', '.'])
  git(['commit', '-q', '-m', 'feat(R1): first change'])
  const first = run()
  assert.equal(first.status, 0, first.stderr || first.stdout)

  writeFileSync(join(root, 'console/src/app.ts'), 'export const a = 2\n')
  git(['add', '.'])
  git(['commit', '-q', '-m', 'feat(R2): second change'])
  const stale = run()
  assert.equal(stale.status, 1, 'code commit without matching proof fails')
  assert.ok(stale.stderr.includes('newest proof is R1-audit.md'), stale.stderr)
  const codeHash = git(['rev-parse', 'HEAD']).slice(0, 8)

  writeFileSync(join(root, 'console/docs/proof/R2-audit.md'), `# R2\n\nCode: ${codeHash}\n\nDeploy: succeeded\n`)
  git(['add', '.'])
  git(['commit', '-q', '-m', 'docs(R2): proof without CI result'])
  const missingCi = run()
  assert.equal(missingCi.status, 1, 'proof without CI result fails')
  assert.ok(missingCi.stderr.includes('no successful CI result'), missingCi.stderr)

  writeFileSync(join(root, 'console/docs/proof/R2-audit.md'), `# R2\n\nCode: ${codeHash}\n\nCI run: success\n`)
  git(['add', '.'])
  git(['commit', '-q', '-m', 'docs(R2): proof without deploy result'])
  const missingDeploy = run()
  assert.equal(missingDeploy.status, 1, 'proof without deploy result fails')
  assert.ok(missingDeploy.stderr.includes('no successful deploy result'), missingDeploy.stderr)

  writeFileSync(join(root, 'console/docs/proof/R2-audit.md'), `# R2\n\nCode: ${codeHash}\n\nCI run: success\nDeploy: succeeded\n`)
  git(['add', '.'])
  git(['commit', '-q', '-m', 'docs(R2): proof with CI and deploy results'])
  const fresh = run()
  assert.equal(fresh.status, 0, fresh.stderr || fresh.stdout)
  assert.ok(fresh.stdout.includes('PASS proof freshness: R2-audit.md'), fresh.stdout)

  // A parallel higher round already on main must not steal proof selection from
  // the round named by the newest functional commit.
  writeFileSync(join(root, 'console/docs/proof/R9-parallel.md'), '# R9\n\nCI run: success\nDeploy: succeeded\n')
  git(['add', '.'])
  git(['commit', '-q', '-m', 'docs(R9): parallel delivered proof'])
  writeFileSync(join(root, 'console/src/app.ts'), 'export const a = 3\n')
  git(['add', '.'])
  git(['commit', '-q', '-m', 'feat(R2): parallel follow-up'])
  const parallelCode = git(['rev-parse', 'HEAD']).slice(0, 8)
  writeFileSync(join(root, 'console/docs/proof/R2-audit.md'), `# R2\n\nCode: ${parallelCode}\n\nCI run: success\nDeploy: succeeded\n`)
  git(['add', '.'])
  git(['commit', '-q', '-m', 'docs(R2): refresh proof after parallel follow-up'])
  const parallelFresh = run()
  assert.equal(parallelFresh.status, 0, parallelFresh.stderr || parallelFresh.stdout)
  assert.ok(parallelFresh.stdout.includes('PASS proof freshness: R2-audit.md'), parallelFresh.stdout)

  mkdirSync(join(root, 'integrations/skill-catalog'), { recursive: true })
  writeFileSync(join(root, 'integrations/skill-catalog/tool.py'), 'value = 1\n')
  git(['add', '.'])
  git(['commit', '-q', '-m', 'chore: update skill catalog integration'])
  const integrationChange = run()
  assert.equal(integrationChange.status, 1, 'a functional change under integrations needs a fresh proof')
  assert.ok(integrationChange.stderr.includes('is older than functional commit'), integrationChange.stderr)
  console.log(`PASS R573/R574/R575 proof freshness: stale proof rejected; missing CI/deploy result rejected; integrations path tracked; R2 proof for ${codeHash} accepted`)
} finally {
  rmSync(root, { recursive: true, force: true })
}
