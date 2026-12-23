/**
 * Stage 21 tests: live cloud service status checker (`status:`) and unified
 * workspace doctor (`GET /api/code/doctor`).
 *
 * Run from console/:
 *   npx tsx tests/status-and-doctor.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config, type Config } from '../agent-env-mcp-server/src/config.js'
import { fetchWebIntel, isWebIntelTarget } from '../agent-env-mcp-server/src/lib/research-feeds.js'
import { checkServiceStatus, type StatusCheckOptions } from '../agent-env-mcp-server/src/lib/status-check.js'
import { runWorkspaceDoctor } from '../agent-env-mcp-server/src/lib/workspace-doctor.js'

type Responder = (url: URL) => { status: number; body: string }

function mockStatusOpts(responder: Responder): StatusCheckOptions {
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
  assert.equal(isWebIntelTarget('status:github'), true)

  // 1. Operational status
  const okStatus = await checkServiceStatus(
    'github',
    mockStatusOpts(() => ({
      status: 200,
      body: JSON.stringify({
        page: { name: 'GitHub', updated_at: '2026-12-23T12:00:00Z' },
        status: { indicator: 'none', description: 'All Systems Operational' },
        components: [{ name: 'Actions', status: 'operational' }],
        incidents: [],
      }),
    })),
  )
  assert.equal(okStatus.ok, true)
  if (okStatus.ok) {
    assert.equal(okStatus.indicator, 'none')
    assert.equal(okStatus.degradedComponents.length, 0)
  }

  // 2. Degraded status via fetchWebIntel dispatch
  const deg = await fetchWebIntel(
    'status:cloudflare',
    mockStatusOpts(() => ({
      status: 200,
      body: JSON.stringify({
        page: { name: 'Cloudflare', updated_at: '2026-12-23T12:05:00Z' },
        status: { indicator: 'minor', description: 'Minor Service Outage' },
        components: [
          { name: 'DNS', status: 'operational' },
          { name: 'Workers', status: 'degraded_performance' },
        ],
        incidents: [
          { name: 'Elevated latency', status: 'investigating', impact: 'minor', updated_at: '2026-12-23T12:04:00Z', shortlink: 'https://stspg.io/x' },
        ],
      }),
    })),
  )
  assert.equal(deg.ok, true)
  assert.equal(deg.mode, 'service_status')
  if (deg.ok && deg.mode === 'service_status') {
    assert.equal(deg.degradedComponents.length, 1)
    assert.equal(deg.degradedComponents[0]?.name, 'Workers')
    assert.equal(deg.activeIncidents.length, 1)
  }

  // 3. Unknown alias
  const badAlias = await checkServiceStatus('unknown-cloud-xyz', mockStatusOpts(() => ({ status: 200, body: '{}' })))
  assert.equal(badAlias.ok, false)

  // 4. Unified Workspace Doctor
  const dir = await mkdtemp(join(tmpdir(), 'mcp-aio-stage21-'))
  try {
    await mkdir(join(dir, 'src'), { recursive: true })
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { zod: '^4.0.0' } }), 'utf8')
    await writeFile(join(dir, 'tsconfig.json'), '{}', 'utf8')
    await writeFile(join(dir, '.env.example'), 'PORT=\n', 'utf8')
    await writeFile(join(dir, 'src', 'index.ts'), '// FIXME: harden retry\nexport const v = process.env.UNDOC_VAR\n', 'utf8')

    const testCfg: Config = { ...config, workspaceDir: dir, extraWorkspaceRoots: [] }
    const report = await runWorkspaceDoctor(testCfg, { path: '.' })
    assert.equal(report.ok, true)
    assert.ok(report.score >= 0 && report.score <= 100)
    assert.ok(['A', 'B', 'C', 'D', 'F'].includes(report.grade))
    assert.deepEqual(report.diagnosticsTools, ['tsc'])
    assert.equal(report.sbom.totalCount, 1)
    assert.ok(report.envAudit.missingFromTemplate.includes('UNDOC_VAR'))
    assert.ok(report.recommendations.length > 0)

    await assert.rejects(() => runWorkspaceDoctor(testCfg, { path: '../etc' }))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }

  console.log('PASS status-and-doctor tests (status aliases/degraded/unknown, unified workspace doctor, traversal guard)')
}

await run()
