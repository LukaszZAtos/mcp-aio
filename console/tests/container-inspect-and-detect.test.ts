/**
 * Stage 12 tests: read-only host Docker container & Compose inspector (with
 * strict env-value stripping) and `detectDiagnosticTools()`.
 *
 * Run from console/:
 *   npx tsx tests/container-inspect-and-detect.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { detectDiagnosticTools } from '../agent-env-mcp-server/src/lib/code-diagnostics.js'
import {
  discoverComposeFiles,
  listHostContainers,
  parseDockerPsJsonLines,
} from '../agent-env-mcp-server/src/lib/container-inspect.js'

async function run(): Promise<void> {
  // 1. parseDockerPsJsonLines
  const ndjson = [
    JSON.stringify({
      ID: 'abcdef1234567890fedcba',
      Names: 'web-app',
      Image: 'nginx:1.27',
      Status: 'Up 3 hours',
      State: 'running',
      Ports: '0.0.0.0:8080->80/tcp',
      CreatedAt: '2026-12-23 10:00:00 +0100 CET',
      Labels: 'com.docker.compose.project=demo,com.docker.compose.service=web',
    }),
    'not-json-skip-me',
  ].join('\n')
  const parsed = parseDockerPsJsonLines(ndjson)
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0]?.id, 'abcdef123456')
  assert.equal(parsed[0]?.name, 'web-app')
  assert.equal(parsed[0]?.composeProject, 'demo')
  assert.equal(parsed[0]?.composeService, 'web')

  // 2. listHostContainers missing binary fallback (never throws)
  const missing = await listHostContainers('definitely-nonexistent-docker-bin-xyz', 2_000)
  assert.equal(missing.available, false)
  assert.deepEqual(missing.containers, [])
  assert.ok(missing.error && missing.error.length > 0)

  // 3. discoverComposeFiles strips secret values while preserving env key names
  const dir = await mkdtemp(join(tmpdir(), 'mcp-aio-stage12-'))
  try {
    const composeContent = `services:
  api:
    image: node:22-alpine
    ports:
      - "3000:3000"
    environment:
      - DB_PASS=supersecret
      - PORT=3000
  worker:
    image: python:3.12-slim
    environment:
      API_KEY: "secret123"
      LOG_LEVEL: info
`
    await writeFile(join(dir, 'compose.yml'), composeContent, 'utf8')
    const files = await discoverComposeFiles(dir)
    assert.equal(files.length, 1)
    assert.equal(files[0]?.path, 'compose.yml')
    assert.equal(files[0]?.services.length, 2)
    assert.deepEqual(files[0]?.services[0], {
      name: 'api',
      image: 'node:22-alpine',
      ports: ['3000:3000'],
      envKeys: ['DB_PASS', 'PORT'],
    })
    assert.deepEqual(files[0]?.services[1], {
      name: 'worker',
      image: 'python:3.12-slim',
      ports: [],
      envKeys: ['API_KEY', 'LOG_LEVEL'],
    })
    const serialized = JSON.stringify(files)
    assert.ok(!serialized.includes('supersecret'), 'compose secret DB_PASS value leaked')
    assert.ok(!serialized.includes('secret123'), 'compose secret API_KEY value leaked')

    // 4. detectDiagnosticTools
    assert.deepEqual(await detectDiagnosticTools(dir), [])
    await writeFile(join(dir, 'tsconfig.json'), '{}', 'utf8')
    await writeFile(join(dir, 'pyproject.toml'), '[project]\nname="x"\n', 'utf8')
    await writeFile(join(dir, 'go.mod'), 'module example.com/x\n', 'utf8')
    await writeFile(join(dir, 'Cargo.toml'), '[package]\nname="x"\n', 'utf8')
    assert.deepEqual(await detectDiagnosticTools(dir), ['tsc', 'ruff', 'go', 'cargo'])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }

  console.log('PASS container-inspect-and-detect tests (docker ps parser, missing binary, compose secret stripping, detectDiagnosticTools)')
}

await run()
