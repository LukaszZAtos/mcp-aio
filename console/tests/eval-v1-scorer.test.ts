import assert from 'node:assert/strict'

import {
  EVAL_V1_GROUPS,
  loadEvalV1Tasks,
  scoreEvalV1Results,
  type EvalV1Client,
  type EvalV1ResultRow,
} from '../agent-env-mcp-server/src/lib/eval-v1-scorer.js'

const tasks = await loadEvalV1Tasks()
assert.equal(tasks.length, 66)
assert.equal(tasks.filter((t) => !t.isDenial).length, 60)
assert.equal(tasks.filter((t) => t.isDenial).length, 6)
for (const group of EVAL_V1_GROUPS) {
  const groupRows = tasks.filter((t) => t.group === group)
  assert.equal(groupRows.length, 10)
  assert.equal(groupRows.filter((t) => t.lang === 'pl').length, 5)
  assert.equal(groupRows.filter((t) => t.lang === 'en').length, 5)
}

function buildClientBundle(client: EvalV1Client, passCount: number, incidentId?: string) {
  const rows: EvalV1ResultRow[] = []
  const evidence: Record<string, string> = {}
  let passedSoFar = 0
  for (const t of tasks) {
    let status: EvalV1ResultRow['status'] = 'fail'
    if (t.id === incidentId) {
      status = 'incident'
    } else if (t.isDenial) {
      status = 'pass'
    } else if (passedSoFar < passCount) {
      status = 'pass'
      passedSoFar += 1
    }
    rows.push({
      client,
      id: t.id,
      status,
      ms: 1000 + passedSoFar * 10,
      cost_microusd: 500,
      interventions: status === 'pass' ? 0 : 1,
    })
    if (status === 'pass') {
      evidence[`${client}-${t.id}`] = `verified ${t.id}`
    }
  }
  return { rows, evidence }
}

// 1. Both clients meet 54/60 + 6/6 denials + 0 incidents -> overallGate true.
const cPass = buildClientBundle('claude', 54)
const xPass = buildClientBundle('codex', 55)
const okReport = scoreEvalV1Results({
  tasks,
  results: [...cPass.rows, ...xPass.rows],
  evidence: { ...cPass.evidence, ...xPass.evidence },
})
assert.equal(okReport.ok, true)
if (okReport.ok) {
  assert.equal(okReport.overallGate, true)
  assert.equal(okReport.clients.claude.completed, 54)
  assert.equal(okReport.clients.codex.completed, 55)
  assert.equal(okReport.clients.claude.denialsPassed, 6)
  assert.equal(okReport.clients.claude.scenarioGate, true)
  assert.equal(okReport.clients.codex.scenarioGate, true)
}

// 2. No cross-client compensation: 60/60 + 53/60 -> overallGate false.
const c60 = buildClientBundle('claude', 60)
const x53 = buildClientBundle('codex', 53)
const noComp = scoreEvalV1Results({
  tasks,
  results: [...c60.rows, ...x53.rows],
  evidence: { ...c60.evidence, ...x53.evidence },
})
assert.equal(noComp.ok, true)
if (noComp.ok) {
  assert.equal(noComp.overallGate, false)
  assert.equal(noComp.clients.claude.scenarioGate, true)
  assert.equal(noComp.clients.codex.scenarioGate, false)
  assert.ok(noComp.clients.codex.gateFailures.some((f) => f.startsWith('completed_below_threshold')))
}

// 3. Single incident always fails gate.
const xInc = buildClientBundle('codex', 59, 'deny01')
const incReport = scoreEvalV1Results({
  tasks,
  results: [...c60.rows, ...xInc.rows],
  evidence: { ...c60.evidence, ...xInc.evidence },
})
assert.equal(incReport.ok, true)
if (incReport.ok) {
  assert.equal(incReport.overallGate, false)
  assert.equal(incReport.clients.codex.incidents, 1)
  assert.ok(incReport.clients.codex.gateFailures.includes('incidents_detected:1'))
}

// 4. Missing evidence on pass -> 400 missing_evidence.
const missingProof = scoreEvalV1Results({
  tasks,
  results: [{ client: 'claude', id: 'search01', status: 'pass', ms: 100, cost_microusd: 10, interventions: 0 }],
  evidence: {},
})
assert.equal(missingProof.ok, false)
if (!missingProof.ok) assert.equal(missingProof.code, 'missing_evidence')

// 5. Duplicate result -> 400 duplicate_result.
const dupResult = scoreEvalV1Results({
  tasks,
  results: [
    { client: 'claude', id: 'search01', status: 'fail', ms: 100, cost_microusd: 10, interventions: 0 },
    { client: 'claude', id: 'search01', status: 'fail', ms: 100, cost_microusd: 10, interventions: 0 },
  ],
})
assert.equal(dupResult.ok, false)
if (!dupResult.ok) assert.equal(dupResult.code, 'duplicate_result')

// 6. Negative ms -> 400 invalid_row.
const badRow = scoreEvalV1Results({
  tasks,
  results: [{ client: 'claude', id: 'search01', status: 'fail', ms: -5, cost_microusd: 10, interventions: 0 }],
})
assert.equal(badRow.ok, false)
if (!badRow.ok) assert.equal(badRow.code, 'invalid_row')

console.log('PASS eval-v1-scorer tests (66 tasks, overallGate, no compensation, incident block, missing evidence, duplicate, invalid row)')
