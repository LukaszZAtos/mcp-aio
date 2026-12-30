/**
 * R567-006: osiris_report tool (audit group).
 * Fixture-only, no network and no secrets. Run from console/:
 *   npx tsx tests/osiris-report.test.ts
 */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server'
import {
  OSIRIS_ROUND_BRIEF_FILENAME,
  OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES,
  OSIRIS_ROUND_BRIEF_INDEX_FILENAME,
  OSIRIS_ROUND_BRIEF_INDEX_SCHEMA,
  OSIRIS_ROUND_BRIEF_SCHEMA,
  OSIRIS_ROUND_INPUT_FILENAME,
  OSIRIS_ROUND_INPUT_SCHEMA,
  buildAndSaveOsirisRoundBrief,
  buildOsirisRoundBrief,
  normalizeOsirisRoundBrief,
  normalizeOsirisRoundBriefIndex,
  osirisRoundBriefHistoryFilename,
  readOsirisRoundBrief,
  readOsirisRoundBriefHistory,
  readOsirisRoundInput,
} from '../agent-env-mcp-server/src/lib/osiris-round-results.js'
import { OsirisBriefHistory } from '../src/components/OsirisBriefHistory'
import { loadLang, setLang } from '../src/lib/i18n'
import { registerAuditTools } from '../agent-env-mcp-server/src/tools/audit.js'

const POLISH_ONLY_HISTORY = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/u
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

const server = new McpServer({ name: 'osiris-report-test', version: '0.1.76' })
registerAuditTools(server, {
  config: { home: root, tracesDir: root } as never,
  traces: {} as never,
  outcomes: {} as never,
  consents: {} as never,
  snapshots: {} as never,
})
const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
await server.connect(serverTransport)
const client = new Client({ name: 'osiris-report-client', version: '0.1.76' })
await client.connect(clientTransport)
try {
  const call = async (args: Record<string, unknown>, toolName = 'osiris_report'): Promise<{ payload: any; text: string; isError: boolean }> => {
    const result = (await client.callTool({ name: toolName, arguments: args })) as {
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

  // R576: osiris_round_results fetches R139 results from a fixture server,
  // validates the schema, saves round input material and never returns secrets.
  const tokenFile = join(root, 'osiris-token.txt')
  await writeFile(tokenFile, 'FIXTURE_TOKEN_NEVER_RETURN\n', { mode: 0o600 })
  const previousTokenFile = process.env.OSIRIS_MCP_REST_TOKEN_FILE
  process.env.OSIRIS_MCP_REST_TOKEN_FILE = tokenFile
  const seenRequests: Array<{ url?: string; authorization?: string }> = []
  const fixtureRecord = {
    id: 'R139:R139-failed.json:abc12345',
    stable_id: 'mcp-r139-abcdef0123456789',
    round: 'R139',
    file: 'R139-failed.json',
    kind: 'proof_json',
    size_bytes: 120,
    content_sha256: 'a'.repeat(64),
    content_sha256_bounded: false,
    status: 'FAILED',
    ok: false,
    schema: 'fixture',
    proof_id: 'R139-001',
    checks_count: 2,
    steps_count: 1,
    failed_count: 1,
    failure_detail: ['bad_check'],
    title: 'R139 failed fixture',
    oversize: false,
    parse_error: false,
    metrics: { checks: 2 },
    needs_attention: true,
    token: 'FIXTURE_RECORD_SECRET_NEVER_RETURN',
  }
  const nextInput = {
    stable_id: fixtureRecord.stable_id,
    id: fixtureRecord.id,
    round: 'R139',
    file: 'R139-failed.json',
    status: 'FAILED',
    failed_count: 1,
    failure_detail: ['bad_check'],
    reason: 'failed_result',
  }
  const fixtureResponse = {
    schema: 'osiris.r139-mcp-round-results/v1',
    id: 'R139-001',
    r139: true,
    ok: true,
    status: 'SUCCESS',
    locale: 'en',
    source_dir: 'docs/proof',
    filters: { round: ['R139'], kind: 'proof_json', next_round: true },
    total: 1,
    total_all: 1,
    limit: 10,
    offset: 0,
    has_more: false,
    truncated_files: false,
    scanned_files: 1,
    round_counts: { R139: { total: 1, ok: 0, failed: 1, documents: 0 } },
    records: [fixtureRecord],
    next_round: {
      after_round: 'R139',
      suggested_round: 'R140',
      ready: false,
      needs_attention_count: 1,
      failed_ids: [fixtureRecord.stable_id],
      next_inputs: [nextInput],
      rounds_present: ['R139'],
      selected_rounds: ['R139'],
      by_round: { R139: { needs_attention_count: 1, failed_ids: [fixtureRecord.stable_id], next_inputs: [nextInput], suggested_round: 'R140' } },
    },
    empty: false,
    warnings: [],
    duration_ms: 1.5,
    generated_at: '2026-12-30T00:00:00.000Z',
    secrets_included: false,
    secret_token: 'FIXTURE_RESPONSE_SECRET_NEVER_RETURN',
  }
  const fixtureRecordB = {
    ...fixtureRecord,
    id: 'R140:R140-failed.json:def67890',
    stable_id: 'mcp-r140-fedcba9876543210',
    round: 'R140',
    file: 'R140-failed.json',
    proof_id: 'R140-001',
    failed_count: 2,
    failure_detail: ['second_check', 'third_check'],
    title: 'R140 failed fixture',
    token: 'FIXTURE_RECORD_B_SECRET_NEVER_RETURN',
  }
  const nextInputB = {
    stable_id: fixtureRecordB.stable_id,
    id: fixtureRecordB.id,
    round: 'R140',
    file: 'R140-failed.json',
    status: 'FAILED',
    failed_count: 2,
    failure_detail: ['second_check', 'third_check'],
    reason: 'failed_result',
  }
  const fixtureResponseB = {
    ...fixtureResponse,
    id: 'R140-001',
    filters: { round: ['R140'], kind: 'proof_json', next_round: true },
    round_counts: { R140: { total: 1, ok: 0, failed: 1, documents: 0 } },
    records: [fixtureRecordB],
    next_round: {
      after_round: 'R140',
      suggested_round: 'R141',
      ready: false,
      needs_attention_count: 2,
      failed_ids: [fixtureRecordB.stable_id],
      next_inputs: [nextInputB],
      rounds_present: ['R140'],
      selected_rounds: ['R140'],
      by_round: { R140: { needs_attention_count: 2, failed_ids: [fixtureRecordB.stable_id], next_inputs: [nextInputB], suggested_round: 'R141' } },
    },
    secret_token: 'FIXTURE_RESPONSE_B_SECRET_NEVER_RETURN',
  }
  const fixtureServer = createServer((req, res) => {
    seenRequests.push({ url: req.url, authorization: typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined })
    if (req.url?.startsWith('/api/v1/mcp/r139/round-results')) {
      const body = req.url.includes('round=R140') ? fixtureResponseB : fixtureResponse
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: false, error: 'not_found' }))
  })
  try {
    await new Promise<void>((resolveListen) => fixtureServer.listen(0, '127.0.0.1', resolveListen))
    const address = fixtureServer.address()
    assert.ok(address && typeof address === 'object', 'fixture server has a port')
    const missingBrief = await call({ mode: 'brief' }, 'osiris_round_results')
    assert.equal(missingBrief.isError, true, 'brief mode needs saved R139 material first')
    assert.match(missingBrief.text, /OSIRIS_ROUND_INPUT_MISSING/)
    const roundResult = await call({
      url: `http://127.0.0.1:${address.port}`,
      round: ['R139'],
      kind: 'proof_json',
      limit: 10,
      next_round: true,
      locale: 'en',
    }, 'osiris_round_results')
    assert.equal(roundResult.isError, false, roundResult.text.slice(0, 500))
    assert.equal(roundResult.payload.ok, true)
    assert.equal(roundResult.payload.schema, 'osiris.r139-mcp-round-results/v1')
    assert.equal(roundResult.payload.material_saved, true)
    assert.equal(roundResult.payload.material_file, OSIRIS_ROUND_INPUT_FILENAME)
    assert.equal(roundResult.payload.next_round.suggested_round, 'R140')
    assert.equal(roundResult.payload.next_inputs[0].stable_id, fixtureRecord.stable_id)
    assert.equal(roundResult.payload.records[0].stable_id, fixtureRecord.stable_id)
    assert.equal('token' in roundResult.payload.records[0], false, 'unknown record fields are dropped')
    for (const secret of ['FIXTURE_TOKEN_NEVER_RETURN', 'FIXTURE_RECORD_SECRET_NEVER_RETURN', 'FIXTURE_RESPONSE_SECRET_NEVER_RETURN']) {
      assert.ok(!roundResult.text.includes(secret), `tool response must not include ${secret}`)
    }
    assert.equal(seenRequests.length, 1, 'one fixture request')
    assert.equal(
      seenRequests[0]!.url,
      '/api/v1/mcp/r139/round-results?round=R139&kind=proof_json&limit=10&next_round=true&locale=en',
      'filters are forwarded to the R139 endpoint',
    )
    assert.equal(seenRequests[0]!.authorization, 'Bearer FIXTURE_TOKEN_NEVER_RETURN', 'bearer token is read from the token file')
    const savedText = await readFile(join(root, OSIRIS_ROUND_INPUT_FILENAME), 'utf8')
    for (const secret of ['FIXTURE_TOKEN_NEVER_RETURN', 'FIXTURE_RECORD_SECRET_NEVER_RETURN', 'FIXTURE_RESPONSE_SECRET_NEVER_RETURN']) {
      assert.ok(!savedText.includes(secret), `saved material must not include ${secret}`)
    }
    const saved = JSON.parse(savedText) as any
    assert.equal(saved.schema, OSIRIS_ROUND_INPUT_SCHEMA)
    assert.equal(saved.next_round.suggested_round, 'R140')
    assert.equal(saved.next_inputs[0].stable_id, fixtureRecord.stable_id)
    const readBack = await readOsirisRoundInput(root)
    assert.equal(readBack.available, true)
    if (readBack.available) {
      assert.equal(readBack.material.round, 'R140')
      assert.equal(readBack.material.next_round.needs_attention_count, 1)
      assert.equal(readBack.material.result.records[0]!.stable_id, fixtureRecord.stable_id)
    }
    const remoteRejected = await call({ url: 'http://example.com' }, 'osiris_round_results')
    assert.equal(remoteRejected.isError, true)
    assert.match(remoteRejected.text, /OSIRIS_ROUND_RESULTS_URL_NOT_ALLOWED/)

    // R577: mode=brief turns the saved R139 next_round/next_inputs into a
    // validated next-round brief, then new osiris results change that brief.
    const briefA = await call({ mode: 'brief' }, 'osiris_round_results')
    assert.equal(briefA.isError, false, briefA.text.slice(0, 500))
    assert.equal(briefA.payload.ok, true)
    assert.equal(briefA.payload.schema, OSIRIS_ROUND_BRIEF_SCHEMA)
    assert.equal(briefA.payload.brief_saved, true)
    assert.equal(briefA.payload.brief_file, OSIRIS_ROUND_BRIEF_FILENAME)
    assert.equal(briefA.payload.secrets_included, false)
    assert.equal(briefA.payload.secrets_returned, false)
    assert.equal(briefA.payload.round, 'R140')
    assert.equal(briefA.payload.after_round, 'R139')
    assert.equal(briefA.payload.ready, false)
    assert.equal(briefA.payload.items.length, 1)
    assert.equal(briefA.payload.items[0].stable_id, fixtureRecord.stable_id)
    assert.equal(briefA.payload.items[0].source_id, fixtureRecord.id)
    assert.match(briefA.payload.items[0].action, /bad_check/)
    for (const secret of ['FIXTURE_TOKEN_NEVER_RETURN', 'FIXTURE_RECORD_SECRET_NEVER_RETURN', 'FIXTURE_RESPONSE_SECRET_NEVER_RETURN']) {
      assert.ok(!briefA.text.includes(secret), `brief response must not include ${secret}`)
    }
    const savedBriefTextA = await readFile(join(root, OSIRIS_ROUND_BRIEF_FILENAME), 'utf8')
    for (const secret of ['FIXTURE_TOKEN_NEVER_RETURN', 'FIXTURE_RECORD_SECRET_NEVER_RETURN', 'FIXTURE_RESPONSE_SECRET_NEVER_RETURN']) {
      assert.ok(!savedBriefTextA.includes(secret), `saved brief must not include ${secret}`)
    }
    const savedBriefA = JSON.parse(savedBriefTextA) as any
    assert.equal(savedBriefA.schema, OSIRIS_ROUND_BRIEF_SCHEMA)
    assert.equal(savedBriefA.round, 'R140')
    assert.equal(savedBriefA.items[0].stable_id, fixtureRecord.stable_id)
    const readBriefA = await readOsirisRoundBrief(root)
    assert.equal(readBriefA.available, true)
    if (readBriefA.available) {
      assert.equal(readBriefA.brief.round, 'R140')
      assert.equal(readBriefA.brief.items[0]!.action.includes('bad_check'), true)
      assert.equal(readBriefA.brief.comparison?.previous_round, null)
      assert.equal(readBriefA.brief.comparison?.added.length, 1)
      assert.equal(readBriefA.brief.comparison?.removed.length, 0)
    }
    assert.equal(briefA.payload.history_file, 'osiris-round-brief-R140.json')
    assert.equal(briefA.payload.history_index_file, OSIRIS_ROUND_BRIEF_INDEX_FILENAME)
    assert.equal(briefA.payload.history_entry_count, 1)
    assert.equal(briefA.payload.history_max_files, OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES)
    assert.equal(briefA.payload.comparison.previous_round, null)
    assert.equal(briefA.payload.comparison.added.length, 1)
    const numberedBriefA = JSON.parse(await readFile(join(root, 'osiris-round-brief-R140.json'), 'utf8')) as any
    assert.equal(numberedBriefA.round, 'R140')
    assert.equal(numberedBriefA.items[0].stable_id, fixtureRecord.stable_id)
    const indexA = JSON.parse(await readFile(join(root, OSIRIS_ROUND_BRIEF_INDEX_FILENAME), 'utf8')) as any
    assert.equal(indexA.schema, OSIRIS_ROUND_BRIEF_INDEX_SCHEMA)
    assert.equal(indexA.max_entries, OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES)
    assert.equal(indexA.entries.length, 1)
    assert.equal(indexA.entries[0].round, 'R140')
    assert.equal(indexA.entries[0].file, 'osiris-round-brief-R140.json')
    assert.equal(indexA.entries[0].comparison.previous_round, null)
    assert.equal(indexA.entries[0].comparison.added.length, 1)
    const historyA = await readOsirisRoundBriefHistory(root)
    assert.equal(historyA.available, true)
    if (historyA.available) {
      assert.equal(historyA.history.entries.length, 1)
      assert.equal(historyA.history.entries[0]!.round, 'R140')
    }

    const roundResultB = await call({
      url: `http://127.0.0.1:${address.port}`,
      round: ['R140'],
      limit: 10,
      locale: 'en',
    }, 'osiris_round_results')
    assert.equal(roundResultB.isError, false, roundResultB.text.slice(0, 500))
    assert.equal(roundResultB.payload.next_round.suggested_round, 'R141')
    assert.equal(roundResultB.payload.next_inputs[0].stable_id, fixtureRecordB.stable_id)
    assert.equal(seenRequests.length, 2, 'second fixture request for R140')
    assert.equal(
      seenRequests[1]!.url,
      '/api/v1/mcp/r139/round-results?round=R140&limit=10&locale=en',
      'round filter changes the osiris fixture response',
    )
    const briefB = await call({ mode: 'brief' }, 'osiris_round_results')
    assert.equal(briefB.isError, false, briefB.text.slice(0, 500))
    assert.equal(briefB.payload.round, 'R141')
    assert.equal(briefB.payload.after_round, 'R140')
    assert.equal(briefB.payload.needs_attention_count, 2)
    assert.equal(briefB.payload.items.length, 1)
    assert.equal(briefB.payload.items[0].stable_id, fixtureRecordB.stable_id)
    assert.match(briefB.payload.items[0].action, /second_check/)
    assert.equal(briefB.payload.failed_ids[0], fixtureRecordB.stable_id)
    const savedBriefB = JSON.parse(await readFile(join(root, OSIRIS_ROUND_BRIEF_FILENAME), 'utf8')) as any
    assert.equal(savedBriefB.round, 'R141', 'new osiris results change the next-round brief')
    assert.equal(savedBriefB.items[0].stable_id, fixtureRecordB.stable_id)
    assert.equal(savedBriefB.items[0].stable_id === fixtureRecord.stable_id, false, 'brief items follow the new next_inputs')
    assert.equal(briefB.payload.history_file, 'osiris-round-brief-R141.json')
    assert.equal(briefB.payload.history_entry_count, 2)
    assert.equal(briefB.payload.comparison.previous_round, 'R140')
    assert.equal(briefB.payload.comparison.previous_file, 'osiris-round-brief-R140.json')
    assert.equal(briefB.payload.comparison.added.length, 1)
    assert.equal(briefB.payload.comparison.added[0].stable_id, fixtureRecordB.stable_id)
    assert.equal(briefB.payload.comparison.removed.length, 1)
    assert.equal(briefB.payload.comparison.removed[0].stable_id, fixtureRecord.stable_id)
    assert.equal(briefB.payload.comparison.changed.length, 0)
    const indexB = JSON.parse(await readFile(join(root, OSIRIS_ROUND_BRIEF_INDEX_FILENAME), 'utf8')) as any
    assert.equal(indexB.entries.length, 2, 'index keeps each round brief')
    assert.equal(indexB.entries[0].round, 'R141')
    assert.equal(indexB.entries[1].round, 'R140')
    assert.equal(indexB.entries[0].comparison.previous_round, 'R140')
    assert.equal(indexB.entries[0].comparison.added[0].stable_id, fixtureRecordB.stable_id)
    assert.equal(indexB.entries[0].comparison.removed[0].stable_id, fixtureRecord.stable_id)
    const historyB = await readOsirisRoundBriefHistory(root)
    assert.equal(historyB.available, true)
    if (historyB.available) {
      assert.equal(historyB.history.entries.length, 2)
      assert.equal(historyB.history.entries[0]!.round, 'R141')
      assert.equal(historyB.history.entries[1]!.round, 'R140')
      assert.equal(historyB.history.entries[0]!.comparison.previous_round, 'R140')
    }
    const rotatedFiles = await readdir(root)
    assert.ok(rotatedFiles.includes('osiris-round-brief-R140.json'))
    assert.ok(rotatedFiles.includes('osiris-round-brief-R141.json'))
    for (const filename of ['osiris-round-brief-R140.json', 'osiris-round-brief-R141.json', OSIRIS_ROUND_BRIEF_INDEX_FILENAME]) {
      const text = await readFile(join(root, filename), 'utf8')
      for (const secret of ['FIXTURE_TOKEN_NEVER_RETURN', 'FIXTURE_RECORD_SECRET_NEVER_RETURN', 'FIXTURE_RESPONSE_SECRET_NEVER_RETURN', 'FIXTURE_RECORD_B_SECRET_NEVER_RETURN']) {
        assert.ok(!text.includes(secret), `history file ${filename} must not include ${secret}`)
      }
    }
    assert.throws(() => normalizeOsirisRoundBriefIndex({ schema: 'bad/index' }), /OSIRIS_ROUND_BRIEF_INDEX_SCHEMA_UNSUPPORTED/)

    // R578: compare changed and unchanged items as well as added/removed.
    const historyInput = (stableId: string, file: string, status: string, failedCount: number, detail: string[]) => ({
      stable_id: stableId,
      id: `src-${stableId}`,
      round: 'R299',
      file,
      status,
      failed_count: failedCount,
      failure_detail: detail,
      reason: 'failed_result',
    })
    const baseMaterial: any = readBack.available ? readBack.material : {}
    const previousBrief = buildOsirisRoundBrief({
      ...baseMaterial,
      next_round: {
        ...baseMaterial.next_round,
        suggested_round: 'R300',
        next_inputs: [
          historyInput('mcp-unchanged', 'same.json', 'FAILED', 1, ['check_a']),
          historyInput('mcp-changed', 'changed.json', 'FAILED', 1, ['check_a']),
          historyInput('mcp-removed', 'removed.json', 'FAILED', 1, ['check_a']),
        ],
      },
    })
    const currentBrief = buildOsirisRoundBrief({
      ...baseMaterial,
      next_round: {
        ...baseMaterial.next_round,
        suggested_round: 'R301',
        next_inputs: [
          historyInput('mcp-unchanged', 'same.json', 'FAILED', 1, ['check_a']),
          historyInput('mcp-changed', 'changed.json', 'ERROR', 2, ['check_b', 'check_c']),
          historyInput('mcp-added', 'added.json', 'FAILED', 1, ['check_a']),
        ],
      },
    }, { previousBrief })
    assert.equal(currentBrief.comparison?.previous_round, 'R300')
    assert.equal(currentBrief.comparison?.unchanged_count, 1)
    assert.equal(currentBrief.comparison?.added.length, 1)
    assert.equal(currentBrief.comparison?.added[0]!.stable_id, 'mcp-added')
    assert.equal(currentBrief.comparison?.removed.length, 1)
    assert.equal(currentBrief.comparison?.removed[0]!.stable_id, 'mcp-removed')
    assert.equal(currentBrief.comparison?.changed.length, 1)
    assert.equal(currentBrief.comparison?.changed[0]!.stable_id, 'mcp-changed')
    assert.ok(currentBrief.comparison?.changed[0]!.changed_fields.includes('status'))
    assert.ok(currentBrief.comparison?.changed[0]!.changed_fields.includes('failed_count'))
    assert.equal(currentBrief.comparison?.changed[0]!.before.status, 'FAILED')
    assert.equal(currentBrief.comparison?.changed[0]!.after.status, 'ERROR')

    // R578: history rotation keeps the newest files and index entries only.
    const historyHome = await mkdtemp(join(tmpdir(), 'osiris-brief-history-'))
    try {
      const materialRaw = JSON.parse(await readFile(join(root, OSIRIS_ROUND_INPUT_FILENAME), 'utf8')) as any
      for (let i = 1; i <= OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES + 5; i += 1) {
        materialRaw.round = `R${i}`
        materialRaw.next_round.suggested_round = `R${i}`
        materialRaw.next_round.next_inputs = [{ ...nextInputB, stable_id: `mcp-history-${i}`, id: `R${i}-item`, file: `R${i}.json` }]
        materialRaw.next_inputs = materialRaw.next_round.next_inputs
        materialRaw.result.next_round.suggested_round = `R${i}`
        materialRaw.result.next_round.next_inputs = materialRaw.next_round.next_inputs
        await writeFile(join(historyHome, OSIRIS_ROUND_INPUT_FILENAME), JSON.stringify(materialRaw))
        await buildAndSaveOsirisRoundBrief(historyHome, { generatedAt: `2026-12-30T12:00:${String(i).padStart(2, '0')}.000Z` })
      }
      const files = await readdir(historyHome)
      const numbered = files.filter((name) => /^osiris-round-brief-.+\.json$/.test(name) && name !== OSIRIS_ROUND_BRIEF_INDEX_FILENAME)
      assert.equal(numbered.length, OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES, 'rotation caps numbered brief files')
      assert.equal(files.includes(osirisRoundBriefHistoryFilename('R1')), false, 'oldest brief file is rotated out')
      assert.equal(files.includes(osirisRoundBriefHistoryFilename('R6')), true, 'newest limit briefs stay')
      assert.equal(files.includes(osirisRoundBriefHistoryFilename(`R${OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES + 5}`)), true)
      const rotated = await readOsirisRoundBriefHistory(historyHome)
      assert.equal(rotated.available, true)
      if (rotated.available) {
        assert.equal(rotated.history.entries.length, OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES)
        assert.equal(rotated.history.entries[0]!.round, `R${OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES + 5}`)
        assert.equal(rotated.history.entries.at(-1)!.round, 'R6')
        assert.equal(rotated.history.entries[0]!.comparison.added.length, 1)
        assert.equal(rotated.history.entries[0]!.comparison.removed.length, 1)
      }
    } finally {
      await rm(historyHome, { recursive: true, force: true })
    }

    // R577: schema validation and the 50-item cap match the R576 limits.
    assert.throws(() => normalizeOsirisRoundBrief({ schema: 'bad/v0' }), /OSIRIS_ROUND_BRIEF_SCHEMA_UNSUPPORTED/)
    const manyInputs = Array.from({ length: 60 }, (_, index) => ({
      ...nextInputB,
      stable_id: `mcp-many-${index}`,
      id: `R140-item-${index}`,
      file: `R140-${index}.json`,
      failure_detail: [`check_${index}`],
    }))
    const capped = buildOsirisRoundBrief({
      ...readBack.available ? readBack.material : ({} as any),
      next_round: { ...fixtureResponseB.next_round, next_inputs: manyInputs },
      next_inputs: manyInputs,
    })
    assert.equal(capped.items.length, 50, 'brief caps items at 50')
    assert.ok(capped.warnings.includes('next_inputs_truncated'))
    assert.equal(capped.secrets_included, false)

    // R577: route and console preview are wired for the saved brief.
    const routeSource = await readFile(fileURLToPath(new URL('../src/server/routes/r569-routes-19271.ts', import.meta.url)), 'utf8')
    assert.match(routeSource, /app\.get\('\/api\/audit\/osiris-round-brief', requireScope\('traces:read'\)/)
    assert.match(routeSource, /readOsirisRoundBrief\(stores\.config\.home\)/)
    assert.match(routeSource, /app\.get\('\/api\/audit\/osiris-round-brief-history', requireScope\('traces:read'\)/)
    assert.match(routeSource, /readOsirisRoundBriefHistory\(stores\.config\.home\)/)
    const viewSource = await readFile(fileURLToPath(new URL('../src/views/AuditView.tsx', import.meta.url)), 'utf8')
    for (const marker of [
      'data-osiris-next-action',
      'data-osiris-brief-preview',
      'data-osiris-brief-toggle',
      'data-osiris-brief-content',
      'data-osiris-brief-json',
      '/api/audit/osiris-round-brief',
      'audit.osiris.round.action.attention',
      'audit.osiris.round.brief.preview',
      '/api/audit/osiris-round-brief-history',
      'OsirisBriefHistory',
      'loadOsirisHistory',
    ]) {
      assert.ok(viewSource.includes(marker), `AuditView must include ${marker}`)
    }

    // R577: all six languages carry the action and brief keys; Polish has diacritics.
    const briefKeys = [
      'audit.osiris.round.action.title',
      'audit.osiris.round.action.attention',
      'audit.osiris.round.action.ready',
      'audit.osiris.round.brief.preview',
      'audit.osiris.round.brief.hide',
      'audit.osiris.round.brief.loading',
      'audit.osiris.round.brief.empty',
      'audit.osiris.round.brief.error',
      'audit.osiris.round.brief.summary',
      'audit.osiris.round.brief.jsonTitle',
      'audit.osiris.round.history.title',
      'audit.osiris.round.history.loading',
      'audit.osiris.round.history.error',
      'audit.osiris.round.history.empty',
      'audit.osiris.round.history.count',
      'audit.osiris.round.history.summary',
      'audit.osiris.round.history.added',
      'audit.osiris.round.history.removed',
      'audit.osiris.round.history.changed',
      'audit.osiris.round.history.unchanged',
      'audit.osiris.round.history.previous',
      'audit.osiris.round.history.noPrevious',
      'audit.osiris.round.history.addedTitle',
      'audit.osiris.round.history.removedTitle',
      'audit.osiris.round.history.changedTitle',
      'audit.osiris.round.history.changedFields',
    ]
    const baseEntries = JSON.parse(await readFile(fileURLToPath(new URL('../scripts/i18n-base.json', import.meta.url)), 'utf8')) as Array<{ key: string; pl?: string; en?: string }>
    const baseByKey = new Map(baseEntries.map((entry) => [entry.key, entry]))
    for (const key of briefKeys) {
      const entry = baseByKey.get(key)
      assert.ok(entry && entry.pl && entry.en, `i18n base must define ${key}`)
    }
    assert.match(baseByKey.get('audit.osiris.round.brief.preview')!.pl!, /następnej/)
    assert.match(baseByKey.get('audit.osiris.round.action.attention')!.pl!, /następnej|uwagi|zamknięcia/)
    for (const lang of ['de', 'es', 'fr', 'uk']) {
      const part = JSON.parse(await readFile(fileURLToPath(new URL(`../scripts/i18n-${lang}/part-99-audit.json`, import.meta.url)), 'utf8')) as Record<string, string>
      for (const key of briefKeys) assert.ok(part[key], `${lang} catalog must define ${key}`)
    }
  } finally {
    await new Promise<void>((resolveClose) => fixtureServer.close(() => resolveClose()))
    if (previousTokenFile === undefined) delete process.env.OSIRIS_MCP_REST_TOKEN_FILE
    else process.env.OSIRIS_MCP_REST_TOKEN_FILE = previousTokenFile
  }
  // R578: SSR tests for the brief history component in all six languages.
  const sampleHistory = {
    available: true,
    schema: 'mcp.osiris-round-brief-index/v1',
    max_entries: OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES,
    entries: [
      {
        round: 'R141',
        after_round: 'R140',
        file: 'osiris-round-brief-R141.json',
        generated_at: '2026-12-30T12:00:00.000Z',
        ready: false,
        needs_attention_count: 2,
        items_count: 2,
        comparison: {
          previous_round: 'R140',
          previous_file: 'osiris-round-brief-R140.json',
          added: [{ id: 'a', stable_id: 'mcp-new', file: 'R141-new.json', status: 'FAILED' }],
          removed: [{ id: 'r', stable_id: 'mcp-old', file: 'R140-old.json', status: 'FAILED' }],
          changed: [{ id: 'c', stable_id: 'mcp-change', file: 'R140-failed.json', changed_fields: ['status', 'failed_count'] }],
          unchanged_count: 1,
        },
      },
      {
        round: 'R140',
        after_round: 'R139',
        file: 'osiris-round-brief-R140.json',
        generated_at: '2026-12-30T11:59:00.000Z',
        ready: false,
        needs_attention_count: 1,
        items_count: 1,
        comparison: { previous_round: null, previous_file: null, added: [], removed: [], changed: [], unchanged_count: 0 },
      },
    ],
  }
  const expectedHistoryTitles: Record<string, string> = {
    pl: 'Historia briefów rund',
    en: 'Round brief history',
    de: 'Rundenbrief-Historie',
    es: 'Historial de briefs por ronda',
    fr: 'Historique des briefs par manche',
    uk: 'Історія брифів раундів',
  }
  for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) {
    await loadLang(lang)
    setLang(lang)
    const markup = renderToStaticMarkup(React.createElement(OsirisBriefHistory, { history: sampleHistory }))
    assert.ok(markup.includes(expectedHistoryTitles[lang]!), `${lang}: SSR renders localized history title`)
    assert.ok(markup.includes('data-osiris-brief-history'), `${lang}: SSR renders history container`)
    assert.ok(markup.includes('role="region"') && markup.includes('aria-labelledby="osiris-brief-history-heading"'), `${lang}: SSR history is a labelled region`)
    assert.ok(markup.includes('id="osiris-brief-history-heading"'), `${lang}: SSR history heading has the region id`)
    assert.ok(markup.includes('data-osiris-brief-history-row="R141"'), `${lang}: SSR renders newest history row`)
    assert.ok(markup.includes('data-osiris-brief-history-row="R140"'), `${lang}: SSR renders older history row`)
    assert.ok(markup.includes('data-osiris-brief-comparison-added'), `${lang}: SSR renders added comparison`)
    assert.ok(markup.includes('data-osiris-brief-comparison-removed'), `${lang}: SSR renders removed comparison`)
    assert.ok(markup.includes('data-osiris-brief-comparison-changed'), `${lang}: SSR renders changed comparison`)
    assert.ok(markup.includes('status, failed_count'), `${lang}: SSR renders changed fields`)
    assert.ok(!markup.includes('{count}') && !markup.includes('audit.osiris.round.history'), `${lang}: SSR leaves no raw placeholders or keys`)
    if (lang === 'pl') {
      assert.match(markup, /Dodane: 1/)
      assert.match(markup, /Usunięte: 1/)
      assert.match(markup, /Zmienione: 1/)
      assert.match(markup, /Bez zmian: 1/)
      assert.match(markup, /Porównanie z rundą R140/)
      assert.match(markup, /Pola: status, failed_count/)
    } else {
      assert.equal(POLISH_ONLY_HISTORY.test(markup), false, `${lang}: SSR history markup has no Polish-only diacritics`)
    }
  }
  await loadLang('en')
  setLang('en')
  const emptyHistoryMarkup = renderToStaticMarkup(React.createElement(OsirisBriefHistory, { history: { available: false, reason: 'missing' } }))
  assert.ok(emptyHistoryMarkup.includes('data-osiris-brief-history-empty'), 'SSR renders the empty history state')
  const errorHistoryMarkup = renderToStaticMarkup(React.createElement(OsirisBriefHistory, { history: null, error: 'load failed' }))
  assert.ok(errorHistoryMarkup.includes('data-osiris-brief-history-error'), 'SSR renders the history error state')

  console.log('PASS R567/R568/R570/R576/R577/R578 osiris: report filters/CSV/no network, R139 results fetch/save fixture, next-round brief changes with new results, route/console preview, brief history index/comparison/rotation, six-language SSR history, route wiring, six-language keys, schema/limit validation, token auth, SSRF guard and no secret leakage verified')
} finally {
  await client.close().catch(() => undefined)
  await server.close().catch(() => undefined)
  await rm(root, { recursive: true, force: true })
}
