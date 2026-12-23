/**
 * Stage 17 tests: secret-safe env-key drift audit and codebase metrics.
 *
 * Run from console/:
 *   npx tsx tests/env-audit-and-metrics.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config, type Config } from '../agent-env-mcp-server/src/config.js'
import { auditWorkspaceEnvKeys } from '../agent-env-mcp-server/src/lib/env-audit.js'
import { computeProjectMetrics } from '../agent-env-mcp-server/src/lib/project-metrics.js'

async function run(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'mcp-aio-stage17-'))
  try {
    await mkdir(join(dir, 'src'), { recursive: true })
    await mkdir(join(dir, 'tests'), { recursive: true })
    await mkdir(join(dir, '.github', 'workflows'), { recursive: true })

    await writeFile(join(dir, '.env.example'), 'DATABASE_URL=\nAPI_BASE_URL=\nOLD_UNUSED_FLAG=\n', 'utf8')
    await writeFile(join(dir, '.env'), 'DATABASE_URL=never_leak_this_value\n', 'utf8')
    await writeFile(
      join(dir, 'compose.yml'),
      `services:\n  api:\n    image: node:22\n    environment:\n      - COMPOSE_ONLY_KEY=secret\n`,
      'utf8',
    )
    await writeFile(
      join(dir, 'src', 'app.ts'),
      `// TODO: wire caching\nconst db = process.env.DATABASE_URL\nconst tok = process.env['MISSING_DOC_KEY']\n// FIXME: tighten timeout\n`,
      'utf8',
    )
    await writeFile(
      join(dir, 'src', 'worker.py'),
      `import os\nurl = os.getenv("API_BASE_URL")\n# HACK: retry loop\n`,
      'utf8',
    )
    await writeFile(
      join(dir, 'src', 'main.go'),
      `package main\nimport "os"\nfunc main() { _ = os.Getenv("GO_EXTRA_KEY") }\n`,
      'utf8',
    )
    await writeFile(
      join(dir, 'tests', 'app.test.ts'),
      `export const ok = true\n`,
      'utf8',
    )

    const testCfg: Config = { ...config, workspaceDir: dir, extraWorkspaceRoots: [] }

    // 1. Env audit
    const audit = await auditWorkspaceEnvKeys(testCfg, { path: '.' })
    assert.equal(audit.ok, true)
    assert.equal(audit.localEnvPresent, true)
    assert.deepEqual(audit.templates, ['.env.example'])
    assert.deepEqual(audit.documentedKeys, ['API_BASE_URL', 'DATABASE_URL', 'OLD_UNUSED_FLAG'])
    assert.ok(audit.referencedKeys.includes('MISSING_DOC_KEY'))
    assert.ok(audit.referencedKeys.includes('GO_EXTRA_KEY'))
    assert.ok(audit.composeKeys.includes('COMPOSE_ONLY_KEY'))
    assert.deepEqual(audit.missingFromTemplate, ['GO_EXTRA_KEY', 'MISSING_DOC_KEY'])
    assert.deepEqual(audit.unusedInCode, ['OLD_UNUSED_FLAG'])
    assert.deepEqual(audit.missingInLocalEnv, ['API_BASE_URL', 'OLD_UNUSED_FLAG'])
    assert.ok(!JSON.stringify(audit).includes('never_leak_this_value'), 'env value must NEVER leak')

    // 2. Project metrics
    const metrics = await computeProjectMetrics(testCfg, { path: '.' })
    assert.equal(metrics.ok, true)
    assert.ok(metrics.totalFiles >= 5)
    assert.ok(metrics.totalLines > 10)
    assert.equal(metrics.markers.todo, 1)
    assert.equal(metrics.markers.fixme, 1)
    assert.equal(metrics.markers.hack, 1)
    assert.equal(metrics.signals.hasDocker, true)
    assert.equal(metrics.signals.hasCi, true)
    assert.equal(metrics.signals.hasTests, true)
    assert.equal(metrics.signals.hasEnvExample, true)
    assert.ok(metrics.languages.some((l) => l.language === 'TypeScript'))
    assert.ok(metrics.languages.some((l) => l.language === 'Python'))
    assert.ok(metrics.languages.some((l) => l.language === 'Go'))

    // 3. Traversal guards
    await assert.rejects(() => auditWorkspaceEnvKeys(testCfg, { path: '../etc' }))
    await assert.rejects(() => computeProjectMetrics(testCfg, { path: '../etc' }))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }

  console.log('PASS env-audit-and-metrics tests (env drift, secret safety, language/marker/signal metrics, traversal guards)')
}

await run()
