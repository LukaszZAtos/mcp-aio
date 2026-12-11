#!/usr/bin/env node
/**
 * Live check for the `test` group against a running console.
 *
 *   PORT=3011 AGENT_ENV_HOME=/tmp/console-test-tools npx tsx server.ts &
 *   node scripts/verify-test-tools.mjs 3011 <passcode>
 *
 * It prints the real results: detection on this repository, a green fixture, a
 * red fixture with its failure, the stored failure list, a rerun of only the
 * failure, and a timeout. Exits 1 when an expectation does not hold.
 */
const port = process.argv[2] ?? '3011'
const passcode = process.argv[3] ?? 'tools-pass-123'
const base = `http://127.0.0.1:${port}`

const post = async (path, body, token) => {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}

let failures = 0
const check = (label, condition, detail) => {
  if (condition) {
    console.log(`ok   ${label}`)
  } else {
    failures += 1
    console.log(`FAIL ${label}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`)
  }
}

const claim = await post('/api/auth/claim', { passcode })
const token = claim.body?.sessionToken
check('claim returns a session token', claim.status === 201 && typeof token === 'string', claim.status)
if (!token) process.exit(1)

const invoke = async (tool, args) => {
  const res = await post('/api/tools/invoke', { tool, args }, token)
  check(`${tool} answers 200`, res.status === 200, res.status)
  let json = null
  try {
    json = JSON.parse(res.body.output)
  } catch {
    json = null
  }
  return { isError: res.body.isError, json, output: res.body.output }
}

// The MCP endpoint may answer JSON or an SSE stream, so the body is read as text.
const listedRaw = await fetch(`${base}/mcp`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${token}`,
  },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
})
const listedText = await listedRaw.text()
const listedJson = listedText.trim().startsWith('{') ? JSON.parse(listedText) : JSON.parse(listedText.split('\n').filter((l) => l.startsWith('data:')).pop().slice(5).trim())
const tools = listedJson?.result?.tools ?? []
console.log(`tools/list: ${tools.length} tools; test group: ${tools.filter((t) => t.name.startsWith('test_')).map((t) => t.name).join(', ')}`)
check('tools/list exposes the test group', tools.filter((t) => t.name.startsWith('test_')).length === 4, tools.length)

const detected = await invoke('test_detect', { cwd: '.' })
check('this repository is detected as its own test script', detected.json?.runner === 'script', detected.json)
console.log('     evidence:', detected.json?.evidence)

const pass = await invoke('test_run', { cwd: 'tests/fixtures/test-runner/node-pass' })
console.log('GREEN:', JSON.stringify({ ok: pass.json?.ok, runner: pass.json?.runner, summary: pass.json?.summary, explanation: pass.json?.explanation }))
check('the passing fixture reports two passes', pass.json?.ok === true && pass.json?.summary?.passed === 2 && pass.json?.summary?.failed === 0, pass.json?.summary)

const fail = await invoke('test_run', { cwd: 'tests/fixtures/test-runner/node-fail' })
console.log('RED:', JSON.stringify({ ok: fail.json?.ok, exitCode: fail.json?.exitCode, summary: fail.json?.summary, failures: fail.json?.failures }, null, 2))
check('the failing fixture reports one failure with a place', fail.json?.ok === false && fail.json?.failures?.length === 1 && typeof fail.json.failures[0].line === 'number', fail.json?.failures)

const stored = await invoke('test_failures', {})
check('the stored run matches the failing run', stored.json?.runId === fail.json?.runId && stored.json?.failureCount === 1, stored.json?.runId)

const rerun = await invoke('test_rerun_failed', { timeoutMs: 60000 })
console.log('RERUN:', JSON.stringify({ ok: rerun.json?.ok, rerunOf: rerun.json?.rerunOf, summary: rerun.json?.summary }))
check('the rerun narrows to the failing name', rerun.json?.summary?.total === 1 && rerun.json?.summary?.failed === 1, rerun.json?.summary)

const slow = await invoke('test_run', { cwd: 'tests/fixtures/test-runner/node-slow', timeoutMs: 1000 })
console.log('TIMEOUT:', JSON.stringify({ timedOut: slow.json?.timedOut, ok: slow.json?.ok, explanation: slow.json?.explanation }))
check('a slow suite is killed and reported', slow.json?.timedOut === true && slow.json?.ok === false, slow.json?.timedOut)

const own = await invoke('test_run', { cwd: '.', timeoutMs: 300000, maxOutputChars: 2000 })
console.log('THIS REPO:', JSON.stringify({ ok: own.json?.ok, runner: own.json?.runner, structured: own.json?.structured, exitCode: own.json?.exitCode, explanation: own.json?.explanation }))
check('this repository passes through its own script', own.json?.ok === true && own.json?.structured === false, own.json?.ok)

// The ledger written by the runs above: same run ids, same verdicts, plus a trend.
const ledger = await invoke('outcome_query', { source: 'test', limit: 20 })
const records = ledger.json?.records ?? []
const ledgerRunIds = records.map((record) => record.evidence?.runId)
console.log('LEDGER:', JSON.stringify({ total: ledger.json?.total, skippedLines: ledger.json?.skippedLines, outcomes: records.map((r) => [r.outcome, r.evidence?.runId]) }))
check('the ledger holds the runs from this session', records.some((r) => r.evidence?.runId === pass.json?.runId) && records.some((r) => r.evidence?.runId === fail.json?.runId), ledgerRunIds)

const greenEntry = records.find((r) => r.evidence?.runId === pass.json?.runId)
const redEntry = records.find((r) => r.evidence?.runId === fail.json?.runId)
check('the green run is stored as success with its counts', greenEntry?.outcome === 'success' && greenEntry?.evidence?.summary?.passed === 2, greenEntry?.outcome)
check('the red run is stored as failed with its failure', redEntry?.outcome === 'failed' && redEntry?.evidence?.failures?.[0]?.test === 'subtracts two numbers', redEntry?.outcome)

const trend = await invoke('outcome_summary', { source: 'test', limit: 20 })
console.log('TREND:', JSON.stringify({ runs: trend.json?.runs, green: trend.json?.green, red: trend.json?.red, successRate: trend.json?.successRate, lastFailure: trend.json?.lastFailure }))
check('the trend counts the green and the red run', (trend.json?.green ?? 0) >= 1 && (trend.json?.red ?? 0) >= 1 && trend.json?.successRate !== null, trend.json?.successRate)

const manual = await invoke('outcome_record', { outcome: 'partial', source: 'review', kind: 'human_review', note: 'recorded by the verification script' })
check('a verdict from outside the tests is recorded', manual.json?.recorded === true && typeof manual.json?.record?.id === 'string', manual.json)

console.log(failures === 0 ? '\nALL TEST-TOOL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
