/**
 * R567-006: osiris_report tool (audit group).
 * Fixture-only, no network and no secrets. Run from console/:
 *   npx tsx tests/osiris-report.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server'
import { registerAuditTools } from '../agent-env-mcp-server/src/tools/audit.js'

const root = await mkdtemp(join(tmpdir(), 'osiris-report-test-'))
const proof = join(root, 'docs', 'proof')
await mkdir(proof, { recursive: true })
await writeFile(join(proof, 'R10-bench.json'), JSON.stringify({
  round: 'R10', read5: 42, read50: 880, longestLoopGapMs: 1200, secret: 'FIXTURE_SECRET_NEVER_RETURN',
}))
await writeFile(join(proof, 'R11-bench.json'), JSON.stringify({
  round: 'R11', read5: 50, read50: 900, loop: { longestGapMs: 1500 }, token: 'FIXTURE_TOKEN_NEVER_RETURN',
}))
await writeFile(join(proof, 'R11-live-proof.json'), JSON.stringify({
  round: 11, read5: 50, read50: 900, longestLoopGapMs: 1500, password: 'FIXTURE_PASSWORD_NEVER_RETURN',
}))
await writeFile(join(proof, 'ci-runner-health.json'), JSON.stringify({
  runs: [
    { id: 101, name: 'CI', status: 'completed', conclusion: 'success', createdAt: '2026-12-29T01:00:00Z' },
    { id: 102, name: 'Startup gate', status: 'completed', conclusion: 'failure', createdAt: '2026-12-29T01:05:00Z' },
    { id: 103, name: 'Site images', status: 'in_progress', conclusion: null, createdAt: '2026-12-29T01:06:00Z' },
  ],
  token: 'FIXTURE_CI_TOKEN_NEVER_RETURN',
}))
const attached = join(root, 'attached-osiris.json')
await writeFile(attached, JSON.stringify({
  bench: [{ round: 'R20', read5: 30, read50: 500, longestLoopGapMs: 700 }],
  liveProof: [{ round: 'R21', read5: 25, read50: 450, longestLoopGapMs: 600 }],
  ciRunnerHealth: { runs: [{ id: 7, name: 'CI', status: 'completed', conclusion: 'success' }] },
}))

const server = new McpServer({ name: 'osiris-report-test', version: '0.1.75' })
registerAuditTools(server, {
  config: { home: root, tracesDir: root } as never,
  traces: {} as never,
  outcomes: {} as never,
  consents: {} as never,
  snapshots: {} as never,
})
const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
await server.connect(serverTransport)
const client = new Client({ name: 'osiris-report-client', version: '0.1.75' })
await client.connect(clientTransport)
try {
  const call = async (args: Record<string, unknown>): Promise<{ payload: any; text: string; isError: boolean }> => {
    const result = (await client.callTool({ name: 'osiris_report', arguments: args })) as {
      content: Array<{ type: string; text?: string }>
      isError?: boolean
    }
    const text = result.content.filter((part) => part.type === 'text').map((part) => part.text ?? '').join('\n')
    let payload: any = null
    try { payload = JSON.parse(text) } catch { payload = null }
    return { payload, text, isError: Boolean(result.isError) }
  }
  const dirResult = await call({ path: root })
  assert.equal(dirResult.isError, false, dirResult.text.slice(0, 500))
  assert.equal(dirResult.payload.ok, true)
  assert.equal(dirResult.payload.read5, 50, 'latest read5')
  assert.equal(dirResult.payload.read50, 900, 'latest read50')
  assert.equal(dirResult.payload.longestLoopGapMs, 1500, 'latest longest loop gap')
  assert.equal(dirResult.payload.latestRound.round, 11)
  assert.equal(dirResult.payload.ci.status, 'red', 'a failed CI run marks the recent runs red')
  assert.equal(dirResult.payload.ci.recentRuns.length, 3)
  assert.equal(dirResult.payload.ci.recentRuns[0].status, 'pending')
  assert.equal(dirResult.payload.regressions.length, 3, 'higher read/gap values regress against R10')
  assert.ok(dirResult.payload.regressions.some((row: any) => row.metric === 'read5' && row.before === 42 && row.after === 50))
  assert.equal(dirResult.payload.hasRegressions, true)
  assert.equal(dirResult.payload.networkUsed, false)
  assert.equal(dirResult.payload.secretsReturned, false)
  for (const secret of ['FIXTURE_SECRET_NEVER_RETURN', 'FIXTURE_TOKEN_NEVER_RETURN', 'FIXTURE_PASSWORD_NEVER_RETURN', 'FIXTURE_CI_TOKEN_NEVER_RETURN']) {
    assert.ok(!dirResult.text.includes(secret), `response must not include ${secret}`)
  }
  const fileResult = await call({ file: attached })
  assert.equal(fileResult.isError, false, fileResult.text.slice(0, 500))
  assert.equal(fileResult.payload.latestRound.round, 21, 'bundle newest round')
  assert.equal(fileResult.payload.read5, 25)
  assert.equal(fileResult.payload.read50, 450)
  assert.equal(fileResult.payload.longestLoopGapMs, 600)
  assert.equal(fileResult.payload.ci.status, 'green')
  assert.equal(fileResult.payload.hasRegressions, false)
  const singleFile = await call({ path: join(proof, 'R10-bench.json') })
  assert.equal(singleFile.isError, false)
  assert.equal(singleFile.payload.read5, 42)
  const filteredRange = await call({ path: root, fromRound: 'R10', toRound: 'R10' })
  assert.equal(filteredRange.isError, false)
  assert.equal(filteredRange.payload.latestRound.round, 10)
  assert.equal(filteredRange.payload.read5, 42)
  assert.equal(filteredRange.payload.roundFilter.selectedCount, 1)
  assert.equal(filteredRange.payload.trend.fromRound, 'R10')
  assert.equal(filteredRange.payload.trend.toRound, 'R10')
  assert.equal(filteredRange.payload.trend.metrics.read5.delta, 0)
  const filteredByList = await call({ file: attached, rounds: [20], roundLimit: 1 })
  assert.equal(filteredByList.isError, false)
  assert.equal(filteredByList.payload.latestRound.round, 20)
  assert.equal(filteredByList.payload.roundFilter.selectedCount, 1)
  assert.equal(filteredByList.payload.trend.metrics.read5.first, 30)
  const attachedTrend = await call({ file: attached })
  assert.equal(attachedTrend.payload.trend.fromRound, 'R20')
  assert.equal(attachedTrend.payload.trend.toRound, 'R21')
  assert.equal(attachedTrend.payload.trend.metrics.read5.first, 30)
  assert.equal(attachedTrend.payload.trend.metrics.read5.last, 25)
  assert.equal(attachedTrend.payload.trend.metrics.read5.delta, -5)
  assert.equal(attachedTrend.payload.trend.metrics.read5.steps.length, 1)
  assert.equal(attachedTrend.payload.trend.metrics.read5.steps[0].fromRound, 'R20')
  assert.equal(attachedTrend.payload.trend.metrics.read5.steps[0].toRound, 'R21')
  assert.equal(attachedTrend.payload.networkUsed, false)
  assert.equal(attachedTrend.payload.secretsReturned, false)
  // R570: regression CSV export and zero-base growth filter.
  const zeroDir = join(root, 'zero-proof')
  await mkdir(zeroDir, { recursive: true })
  await writeFile(join(zeroDir, 'R30-bench.json'), JSON.stringify({ round: 'R30', read5: 0, read50: 20, longestLoopGapMs: 100 }))
  await writeFile(join(zeroDir, 'R31-bench.json'), JSON.stringify({ round: 'R31', read5: 2, read50: 30, longestLoopGapMs: 150 }))
  const zeroDefault = await call({ path: zeroDir })
  assert.equal(zeroDefault.isError, false, zeroDefault.text.slice(0, 400))
  const read5Regression = zeroDefault.payload.regressions.find((row: any) => row.metric === 'read5')
  assert.equal(read5Regression.zeroBase, true, 'zero-base regression is marked')
  assert.equal(read5Regression.deltaPct, null, 'zero-base percentage is undefined')
  assert.equal(read5Regression.growthFromZeroPct, 200, '0 -> 2 is 200 percent growth from zero')
  assert.ok(zeroDefault.payload.regressionsCsv.includes('metric,previousRound,currentRound,before,after,delta,deltaPct,zeroBase,growthFromZeroPct,direction'))
  assert.ok(zeroDefault.payload.regressionsCsv.includes('read5,30,31,0,2,2,,true,200,higher-is-worse'))
  const zeroFiltered = await call({ path: zeroDir, minZeroRegressionPct: 250 })
  assert.equal(zeroFiltered.payload.regressions.some((row: any) => row.metric === 'read5'), false, 'zero-base growth below 250 percent is filtered out')
  assert.equal(zeroFiltered.payload.regressions.some((row: any) => row.metric === 'read50'), true, 'non-zero metric uses minRegressionPct path')
  assert.equal(zeroFiltered.payload.regressionFilter.minZeroRegressionPct, 250)
  const zeroKept = await call({ path: zeroDir, minZeroRegressionPct: 150 })
  assert.equal(zeroKept.payload.regressions.some((row: any) => row.metric === 'read5'), true, 'zero-base growth 200 >= 150 is kept')
  const regressionsCsvResult = await call({ path: zeroDir, format: 'regressions-csv', minZeroRegressionPct: 150 })
  assert.equal(regressionsCsvResult.isError, false)
  assert.ok(regressionsCsvResult.text.startsWith('metric,previousRound,currentRound,before,after,delta,deltaPct,zeroBase,growthFromZeroPct,direction\r\n'))
  assert.ok(regressionsCsvResult.text.includes('read5,30,31,0,2,2,,true,200,higher-is-worse'))
  assert.ok(!regressionsCsvResult.text.includes('FIXTURE_'), 'regressions CSV carries no secrets')
  const csvRounds = await call({ path: zeroDir, format: 'csv' })
  assert.ok(csvRounds.text.startsWith('round,label,read5,read50,longestLoopGapMs,regressions,regressionMetrics,sourceCount\r\n'))
  const missing = await call({ path: join(root, 'does-not-exist') })
  assert.equal(missing.isError, true)
  assert.match(missing.text, /OSIRIS_NOT_FOUND/)
  const noPath = await call({})
  assert.equal(noPath.isError, true)
  assert.match(noPath.text, /OSIRIS_PATH_REQUIRED/)
  console.log('PASS R567/R568/R570 osiris_report: read5/read50/longest loop gap, CI run states, regressions, round filters, multi-round trend, regression CSV, zero-base growth filter, directory/file input, no network and no secret leakage verified')
} finally {
  await client.close().catch(() => undefined)
  await server.close().catch(() => undefined)
  await rm(root, { recursive: true, force: true })
}
