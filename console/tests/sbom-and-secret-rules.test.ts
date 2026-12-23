/**
 * Stage 15 tests: expanded secret scanner rules (constructed dynamically so
 * this test file never trips secret scanners) and multi-ecosystem project SBOM.
 *
 * Run from console/:
 *   npx tsx tests/sbom-and-secret-rules.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config, type Config } from '../agent-env-mcp-server/src/config.js'
import { generateProjectSbom } from '../agent-env-mcp-server/src/lib/project-sbom.js'
import { ALL_SECRET_RULES, EXTENDED_SECRET_RULES, SECRET_RULES } from '../agent-env-mcp-server/src/lib/secret-scan.js'

function matchesRule(ruleId: string, sample: string): boolean {
  const rule = ALL_SECRET_RULES.find((r) => r.id === ruleId)
  assert.ok(rule, `missing rule ${ruleId}`)
  return rule.regex.test(sample)
}

async function run(): Promise<void> {
  assert.equal(SECRET_RULES.length, 9, 'R464-pinned SECRET_RULES must remain at 9')
  assert.equal(EXTENDED_SECRET_RULES.length, 8, 'EXTENDED_SECRET_RULES must contain 8 new rules')
  assert.equal(ALL_SECRET_RULES.length, 17, 'ALL_SECRET_RULES must combine all 17 rules')

  // 1. Dynamically assembled synthetic secret fixtures (zero literal tokens)
  const fixtures: Array<[string, string]> = [
    ['gitlab-pat', ['glpat', '-', 'aB12cD34eF56gH78iJ90kL'].join('')],
    ['stripe-secret-key', ['sk', '_', 'live', '_', '1234567890abcdefghij1234'].join('')],
    ['sendgrid-api-key', ['SG', '.', 'abcdefghijklmnopqrstuv', '.', '0123456789abcdefghijklmnopqrstuv'].join('')],
    ['npm-token', ['npm', '_', 'aBcDeFgHiJkLmNoPqRsTuVwXyZ012345'].join('')],
    ['pypi-token', ['pypi', '-', 'AgEIcHlwaS5vcmc', 'abcdefghijklmnopqrstuvwxyz012345'].join('')],
    ['huggingface-token', ['hf', '_', 'aBcDeFgHiJkLmNoPqRsTuVwXyZ012345'].join('')],
    [
      'discord-webhook',
      ['https://discord', '.com/api/webhooks/', '123456789012345678', '/', 'abcdefghijklmnopqrstuvwxyz0123456789abcdef'].join(''),
    ],
    ['cache-broker-uri', ['rediss', '://', 'default', ':', 'examplepass', '@', 'cache.example.com:6379'].join('')],
  ]
  for (const [id, sample] of fixtures) {
    assert.equal(matchesRule(id, sample), true, `expected rule ${id} to match synthetic fixture`)
  }
  const cleanSample = 'const answer = 42; console.log("hello world");'
  for (const [id] of fixtures) {
    assert.equal(matchesRule(id, cleanSample), false, `expected rule ${id} not to match clean code`)
  }

  // 2. Multi-ecosystem project SBOM
  const dir = await mkdtemp(join(tmpdir(), 'mcp-aio-stage15-'))
  try {
    await writeFile(
      join(dir, 'package.json'),
      JSON.stringify({
        name: 'demo',
        dependencies: { zod: '^4.0.0' },
        devDependencies: { typescript: '^5.7.0' },
      }),
      'utf8',
    )
    await writeFile(
      join(dir, 'package-lock.json'),
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          'node_modules/zod': { version: '4.0.0', license: 'MIT' },
          'node_modules/typescript': { version: '5.7.0', license: 'Apache-2.0' },
        },
      }),
      'utf8',
    )
    await writeFile(
      join(dir, 'pyproject.toml'),
      `[project]
name = "demo"
dependencies = [
  "fastapi>=0.115.0",
  "pydantic>=2.9.0",
]
[project.optional-dependencies]
dev = ["pytest>=8.0"]
`,
      'utf8',
    )
    await writeFile(join(dir, 'requirements.txt'), '# comment\n-r base.txt\nhttpx==0.27.2\n', 'utf8')
    await writeFile(
      join(dir, 'go.mod'),
      `module example.com/demo
require (
  github.com/spf13/cobra v1.8.1
  golang.org/x/sys v0.27.0 // indirect
)
`,
      'utf8',
    )
    await writeFile(
      join(dir, 'Cargo.toml'),
      `[package]
name = "demo"
[dependencies]
serde = "1.0"
tokio = { version = "1.40", features = ["full"] }
[dev-dependencies]
criterion = "0.5"
`,
      'utf8',
    )

    const testCfg: Config = { ...config, workspaceDir: dir, extraWorkspaceRoots: [] }
    const sbom = await generateProjectSbom(testCfg, { path: '.' })
    assert.equal(sbom.ok, true)
    assert.equal(sbom.format, 'mcp-aio-sbom-v1')
    assert.deepEqual(
      sbom.manifests,
      ['package.json', 'package-lock.json', 'pyproject.toml', 'requirements.txt', 'go.mod', 'Cargo.toml'],
    )
    assert.equal(sbom.ecosystems.npm, 2)
    assert.equal(sbom.ecosystems.pypi, 4)
    assert.equal(sbom.ecosystems.go, 2)
    assert.equal(sbom.ecosystems.cargo, 3)

    const zod = sbom.dependencies.find((d) => d.name === 'zod')
    assert.equal(zod?.license, 'MIT')
    const goSys = sbom.dependencies.find((d) => d.name === 'golang.org/x/sys')
    assert.equal(goSys?.scope, 'indirect')
    const tokio = sbom.dependencies.find((d) => d.name === 'tokio')
    assert.equal(tokio?.version, '1.40')

    // Traversal must be rejected
    await assert.rejects(() => generateProjectSbom(testCfg, { path: '../etc' }))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }

  console.log('PASS sbom-and-secret-rules tests (8 new secret rules, npm/pypi/go/cargo SBOM, lockfile licenses, traversal guard)')
}

await run()
