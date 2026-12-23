/**
 * Stage 20 tests: workspace config/Dockerfile/GitHub Actions validator and
 * JSONL/NDJSON/SVG document conversion.
 *
 * Run from console/:
 *   npx tsx tests/config-validate-and-docs.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config, type Config } from '../agent-env-mcp-server/src/config.js'
import { validateWorkspaceConfigs } from '../agent-env-mcp-server/src/lib/config-validate.js'
import { convertDocument } from '../agent-env-mcp-server/src/lib/document-convert.js'

async function run(): Promise<void> {
  // 1. JSONL / NDJSON / SVG conversion
  const jsonl = convertDocument(
    'events.jsonl',
    Buffer.from('{"id":1,"level":"info"}\n{"id":2,"level":"warn"}\nbad-json-line\n', 'utf8'),
  )
  assert.equal(jsonl.format, 'jsonl')
  assert.match(jsonl.markdown, /\| id \| level \|/)
  assert.match(jsonl.markdown, /\| 2 \| warn \|/)
  assert.ok(jsonl.warnings.some((w) => /malformed JSONL/i.test(w)))

  const ndjson = convertDocument(
    'logs.ndjson',
    Buffer.from('{"a":1}\n{"a":2}\n', 'utf8'),
  )
  assert.equal(ndjson.format, 'jsonl')
  assert.match(ndjson.markdown, /\| a \|/)

  const svg = convertDocument(
    'diagram.svg',
    Buffer.from(
      '<svg width="400" height="200" viewBox="0 0 400 200"><title>System Flow</title><desc>Architecture sketch</desc><text>API Gateway</text><text>Worker</text></svg>',
      'utf8',
    ),
  )
  assert.equal(svg.format, 'svg')
  assert.match(svg.markdown, /# System Flow/)
  assert.match(svg.markdown, /\*\*ViewBox:\*\* 0 0 400 200/)
  assert.match(svg.markdown, /API Gateway/)

  // 2. Config validation
  const dir = await mkdtemp(join(tmpdir(), 'mcp-aio-stage20-'))
  try {
    await mkdir(join(dir, '.github', 'workflows'), { recursive: true })
    await writeFile(join(dir, 'broken.json'), '{ invalid json', 'utf8')
    await writeFile(join(dir, 'tsconfig.json'), '{\n  // comment allowed in tsconfig\n  "compilerOptions": { "strict": true }\n}\n', 'utf8')
    await writeFile(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'demo', dependencies: { foo: '*' }, scripts: { postinstall: 'echo hi' } }),
      'utf8',
    )
    await writeFile(
      join(dir, 'Dockerfile'),
      'FROM node:latest\nRUN curl -fsSL https://example.com/install.sh | sh\n',
      'utf8',
    )
    await writeFile(
      join(dir, '.github', 'workflows', 'ci.yml'),
      `on: [push]
permissions: write-all
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@main
      - run: echo "\${{ github.event.issue.title }}"
`,
      'utf8',
    )

    const testCfg: Config = { ...config, workspaceDir: dir, extraWorkspaceRoots: [] }
    const res = await validateWorkspaceConfigs(testCfg, { path: '.' })
    assert.equal(res.ok, true)
    const rules = new Set(res.findings.map((f) => f.rule))
    assert.ok(rules.has('json-syntax'), 'expected json-syntax on broken.json')
    assert.ok(!res.findings.some((f) => f.file === 'tsconfig.json'), 'commented tsconfig.json must pass')
    assert.ok(rules.has('pkg-wildcard-version'))
    assert.ok(rules.has('pkg-install-script'))
    assert.ok(rules.has('docker-unpinned-from'))
    assert.ok(rules.has('docker-pipe-to-shell'))
    assert.ok(rules.has('docker-root-user'))
    assert.ok(rules.has('gha-unpinned-action'))
    assert.ok(rules.has('gha-write-all'))
    assert.ok(rules.has('gha-script-injection'))

    // Traversal rejection
    await assert.rejects(() => validateWorkspaceConfigs(testCfg, { path: '../etc' }))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }

  console.log('PASS config-validate-and-docs tests (JSON/JSONC, package.json, Dockerfile, GHA, JSONL/NDJSON/SVG)')
}

await run()
