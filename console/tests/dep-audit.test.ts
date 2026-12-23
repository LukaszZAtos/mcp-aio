/**
 * Stage 19 tests: live package registry lookup (`pkg:`) across npm, PyPI,
 * crates.io, Go proxy (with uppercase escaping), Docker Hub, and bounded
 * workspace dependency outdated audit (`auditWorkspaceDependencies`).
 *
 * Run from console/:
 *   npx tsx tests/dep-audit.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config, type Config } from '../agent-env-mcp-server/src/config.js'
import {
  auditWorkspaceDependencies,
  classifyVersionLag,
  lookupPackageRegistry,
  type DepAuditHttpOptions,
} from '../agent-env-mcp-server/src/lib/dep-audit.js'
import { fetchWebIntel, isWebIntelTarget } from '../agent-env-mcp-server/src/lib/research-feeds.js'

type Responder = (url: URL) => { status: number; body: string }

function mockOpts(responder: Responder): DepAuditHttpOptions {
  return {
    timeoutMs: 4_000,
    userAgent: 'mcp-aio-test/1.0',
    resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (url) => {
      const res = responder(url)
      const headers: Record<string, string> = { 'content-type': 'application/json' }
      return {
        status: res.status,
        statusText: res.status >= 200 && res.status < 300 ? 'OK' : 'Error',
        headers,
        body: Buffer.from(res.body, 'utf8'),
      }
    },
  }
}

async function run(): Promise<void> {
  assert.equal(isWebIntelTarget('pkg:npm/zod'), true)
  assert.equal(classifyVersionLag('^1.2.3', '1.2.3'), 'up_to_date')
  assert.equal(classifyVersionLag('^1.2.3', '1.2.5'), 'patch_behind')
  assert.equal(classifyVersionLag('~1.2.3', '1.4.0'), 'minor_behind')
  assert.equal(classifyVersionLag('>=1.2.3', '2.0.0'), 'major_behind')
  assert.equal(classifyVersionLag('latest', '2.0.0'), 'unverified')

  // 1. Scoped npm
  let seenUrl = ''
  const npmRes = await lookupPackageRegistry(
    'npm/@modelcontextprotocol/sdk',
    mockOpts((url) => {
      seenUrl = url.toString()
      return {
        status: 200,
        body: JSON.stringify({ version: '1.20.0', license: 'MIT', description: 'MCP SDK', dependencies: { zod: '^3.0.0' } }),
      }
    }),
  )
  assert.equal(npmRes.ok, true)
  assert.match(seenUrl, /registry\.npmjs\.org\/%40modelcontextprotocol%2Fsdk\/latest/)
  if (npmRes.ok) {
    assert.equal(npmRes.latest, '1.20.0')
    assert.equal(npmRes.license, 'MIT')
    assert.equal(npmRes.extras.dependencyCount, 1)
  }

  // 2. PyPI
  const pypiRes = await fetchWebIntel(
    'pkg:pypi/fastapi',
    mockOpts(() => ({
      status: 200,
      body: JSON.stringify({ info: { version: '0.115.6', summary: 'FastAPI framework', license: 'MIT', requires_python: '>=3.8' }, releases: { '0.115.6': [] } }),
    })),
  )
  assert.equal(pypiRes.ok, true)
  assert.equal(pypiRes.mode, 'package_info')

  // 3. crates.io
  const cratesRes = await lookupPackageRegistry(
    'crates/serde',
    mockOpts(() => ({
      status: 200,
      body: JSON.stringify({ crate: { max_stable_version: '1.0.215', description: 'Serialization', downloads: 999 } }),
    })),
  )
  assert.equal(cratesRes.ok, true)
  if (cratesRes.ok) assert.equal(cratesRes.latest, '1.0.215')

  // 4. Go proxy uppercase escaping
  let goUrl = ''
  const goRes = await lookupPackageRegistry(
    'go/github.com/Org/Repo',
    mockOpts((url) => {
      goUrl = url.toString()
      return { status: 200, body: JSON.stringify({ Version: 'v1.8.1', Time: '2026-01-01T00:00:00Z' }) }
    }),
  )
  assert.equal(goRes.ok, true)
  assert.equal(goUrl, 'https://proxy.golang.org/github.com/!org/!repo/@latest')

  // 5. Docker Hub library normalization
  let dockerUrl = ''
  const dockerRes = await lookupPackageRegistry(
    'docker/nginx',
    mockOpts((url) => {
      dockerUrl = url.toString()
      if (url.pathname.endsWith('/tags')) {
        return { status: 200, body: JSON.stringify({ results: [{ name: '1.27-alpine' }, { name: 'latest' }] }) }
      }
      return { status: 200, body: JSON.stringify({ description: 'Official nginx', star_count: 100, pull_count: 99999 }) }
    }),
  )
  assert.equal(dockerRes.ok, true)
  assert.match(dockerUrl, /library\/nginx/)
  if (dockerRes.ok) assert.equal(dockerRes.latest, '1.27-alpine')

  // 6. Invalid ecosystem
  const badEco = await lookupPackageRegistry('gem/rails', mockOpts(() => ({ status: 200, body: '{}' })))
  assert.equal(badEco.ok, false)

  // 7. Workspace dependency outdated audit
  const dir = await mkdtemp(join(tmpdir(), 'mcp-aio-stage19-'))
  try {
    await writeFile(
      join(dir, 'package.json'),
      JSON.stringify({
        name: 'demo',
        dependencies: {
          exact: '1.0.0',
          patchpkg: '^1.0.0',
          minorpkg: '^1.0.0',
          majorpkg: '^1.0.0',
          offlinepkg: '^1.0.0',
        },
      }),
      'utf8',
    )
    const testCfg: Config = { ...config, workspaceDir: dir, extraWorkspaceRoots: [] }
    const audit = await auditWorkspaceDependencies(
      testCfg,
      { path: '.' },
      mockOpts((url) => {
        if (url.pathname.includes('exact')) return { status: 200, body: JSON.stringify({ version: '1.0.0' }) }
        if (url.pathname.includes('patchpkg')) return { status: 200, body: JSON.stringify({ version: '1.0.4' }) }
        if (url.pathname.includes('minorpkg')) return { status: 200, body: JSON.stringify({ version: '1.3.0' }) }
        if (url.pathname.includes('majorpkg')) return { status: 200, body: JSON.stringify({ version: '3.0.0' }) }
        return { status: 500, body: '{}' }
      }),
    )
    assert.equal(audit.checkedCount, 5)
    assert.equal(audit.outdatedCount, 3)
    assert.equal(audit.majorOutdatedCount, 1)
    assert.equal(audit.unverifiedCount, 1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }

  console.log('PASS dep-audit tests (npm/pypi/crates/go/docker lookup, semver lag, workspace dep-audit)')
}

await run()
