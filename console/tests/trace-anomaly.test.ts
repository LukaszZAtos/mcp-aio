import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, createPrivateKey, generateKeyPairSync, sign as cryptoSign } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

import { analyzeTraceAnomalies } from '../agent-env-mcp-server/src/lib/trace-anomaly.js'
import { EFFECT_STATUSES, measureEffect } from '../agent-env-mcp-server/src/lib/observability-effect.js'
import {
  buildTaskRegression,
  buildTaskTrend,
  buildTaskVerification,
  buildRecommendationEffectivenessTimeline,
  buildSlaDigest,
  renderRecommendationEffectivenessCsv,
  renderRecommendationEffectivenessMarkdown,
  renderTaskInvestigationMarkdown,
  sortTasksByRegression,
  taskQueueSla,
} from '../agent-env-mcp-server/src/lib/task-trend.js'
import { buildOtelObservabilityEventPayload, otelLogsUrl } from '../agent-env-mcp-server/src/lib/otel.js'
import {
  ObservabilityTaskStore,
  pruneObservabilityTasks,
  TASK_MAX_STORED,
  validateTaskEvidence,
  type ObservabilityTask,
} from '../agent-env-mcp-server/src/store/observability-tasks.js'
import { buildToolObservability, TOOL_OBSERVABILITY_FORMAT } from '../agent-env-mcp-server/src/lib/tool-observability.js'
import {
  buildFeedbackInsights,
  buildFeedbackReadModel,
  buildFeedbackSummary,
  buildRecommendationsCsv,
  buildRecommendationsCsvRows,
  RECOMMENDATION_CSV_HEADER,
  buildToolObservabilityCsv,
  buildToolRecommendations,
  compareRecommendations,
  listFeedbackReports,
  parseRecommendationCursor,
  recommendationFilterContext,
  validateFeedbackReport,
  TOOL_RECOMMENDATIONS_FORMAT,
} from '../agent-env-mcp-server/src/lib/tool-learning.js'
import type { TraceEvent } from '../agent-env-mcp-server/src/store/traces.js'
import { describeEvent, eventArgumentsFilter } from '../agent-env-mcp-server/src/store/events.js'
import { parseSlaRoutes, resolveSlaRoute, isSlaQuietHour } from '../agent-env-mcp-server/src/lib/sla-routing.js'
import { SlaDeliveryService, renderSlaTemplate, buildSlaDeliveryPayload } from '../agent-env-mcp-server/src/lib/sla-delivery.js'
import { buildSlaMetricsExport, renderSlaMetricsContent, slaMetricsSigningPayload, trimSlaMetricsChain, verifySlaMetricsChain, verifySlaMetricsExport } from '../agent-env-mcp-server/src/lib/sla-metrics-export.js'
import { parseSlaChainFile, signSlaVerificationReport, slaVerificationReportKeyIdentity, verifySignedSlaVerificationReport, verifySlaExportArtifact, verifySlaExportBatchFiles, verifySlaExportDirectory } from '../agent-env-mcp-server/src/lib/sla-export-verifier.js'
import { appendTaskArchive, ensureTaskArchiveSigningKey, listTaskArchiveFiles, readTaskArchiveEntries, readTaskArchiveManifest, resignTaskArchiveManifest, rotateAndResignTaskArchive, rotateTaskArchiveSigningKey, taskArchiveManifestHash, TaskArchiveIntegrityError, TASK_ARCHIVE_MANIFEST_ANCHOR_FILE, TASK_ARCHIVE_MANIFEST_BACKUP_FILE, TASK_ARCHIVE_MANIFEST_FILE, TASK_ARCHIVE_SIGNING_KEY_FILE, verifyTaskArchive } from '../agent-env-mcp-server/src/lib/task-archive.js'
import { buildTaskArchivePackage, importTaskArchivePackage, serializeTaskArchivePackage, taskArchivePackageContentHash, taskArchivePackageSigningPayload, validateTaskArchiveKeyChain, verifyTaskArchivePackage } from '../agent-env-mcp-server/src/lib/task-archive-package.js'
import type { TaskArchiveTrustStore } from '../agent-env-mcp-server/src/lib/task-archive-stream.js'
import { autoRotateTaskArchiveTrustStoreKey, checkTaskArchiveTrustStoreRotation, exportTaskArchiveStream, importTaskArchiveStream, importTaskArchiveStreamResumable, normalizeTaskArchiveTrustStore, rotateTaskArchiveTrustStoreKey, unwrapTaskArchiveEnvelopeDataKey, verifyTaskArchiveStream, wrapTaskArchiveEnvelopeDataKey } from '../agent-env-mcp-server/src/lib/task-archive-stream.js'
import { pruneSkillSyncRetention } from '../agent-env-mcp-server/src/sources/sync.js'
import { buildOsirisFeedbackReadModel, buildOsirisTaskLoop } from '../agent-env-mcp-server/src/lib/osiris-feedback.js'
import { renderSlaDigestMarkdown } from '../agent-env-mcp-server/src/lib/task-trend.js'

const createHashHex = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex')
const nowMs = Date.parse('2026-12-26T12:00:00.000Z')
const makeEvent = (overrides: Partial<TraceEvent> & { offsetMs: number }): TraceEvent => {
  const { offsetMs, ...rest } = overrides
  return {
    id: `ev_${Math.random().toString(16).slice(2, 10)}`,
    ts: new Date(nowMs - offsetMs).toISOString(),
    sessionId: 'sess_1',
    agent: 'agent-1',
    kind: 'tool',
    tool: 'memory_get',
    status: 'ok',
    durationMs: 100,
    tokenId: 'tok_alpha',
    ...rest,
  }
}

// 1. Healthy baseline produces 0 findings.
const healthyEvents: TraceEvent[] = []
for (let i = 0; i < 30; i += 1) {
  healthyEvents.push(makeEvent({ offsetMs: 30 * 60_000 + i * 60_000, durationMs: 100 }))
}
for (let i = 0; i < 5; i += 1) {
  healthyEvents.push(makeEvent({ offsetMs: 2 * 60_000 + i * 60_000, durationMs: 105 }))
}
const healthy = analyzeTraceAnomalies(healthyEvents, { nowMs })
assert.equal(healthy.status, 'healthy')
assert.equal(healthy.riskScore, 0)
assert.equal(healthy.counts.total, 0)

// 2. Call-rate spike detection.
const spikeEvents: TraceEvent[] = []
// Baseline: 14 calls over 105 min (~0.133/min).
for (let i = 0; i < 14; i += 1) {
  spikeEvents.push(makeEvent({ offsetMs: 25 * 60_000 + i * 6 * 60_000, tokenId: 'tok_spike' }))
}
// Recent: 20 calls over 15 min (~1.333/min -> 10x ratio -> high!).
for (let i = 0; i < 20; i += 1) {
  spikeEvents.push(makeEvent({ offsetMs: 30_000 + i * 30_000, tokenId: 'tok_spike' }))
}
const spikeReport = analyzeTraceAnomalies(spikeEvents, { nowMs })
const spikeFinding = spikeReport.findings.find((f) => f.kind === 'call_rate_spike' && f.subject === 'tok_spike')
assert.ok(spikeFinding)
assert.equal(spikeFinding.severity, 'high')
assert.ok(spikeFinding.metrics.ratio! >= 9.5)

// 3. Error-rate surge & policy-denial probe detection.
const securityEvents: TraceEvent[] = [
  makeEvent({ offsetMs: 10_000, tokenId: 'tok_probe', tool: 'bridge:ext:call', status: 'error', error: 'BRIDGE_POLICY_DENIED: tool not allowed' }),
  makeEvent({ offsetMs: 20_000, tokenId: 'tok_probe', tool: 'bridge:ext:call', status: 'error', error: 'forbidden: missing admin scope' }),
  makeEvent({ offsetMs: 30_000, tokenId: 'tok_probe', tool: 'bridge:ext:call', status: 'error', error: 'output_guardrail_blocked: indirect prompt injection' }),
  makeEvent({ offsetMs: 40_000, tokenId: 'tok_probe', tool: 'bridge:ext:call', status: 'error', error: 'Hard loop guard tripped' }),
  makeEvent({ offsetMs: 50_000, tokenId: 'tok_probe', tool: 'bridge:ext:call', status: 'error', error: 'BRIDGE_POLICY_TOOL_DENIED' }),
  makeEvent({ offsetMs: 60_000, tokenId: 'tok_probe', tool: 'bridge:ext:call', status: 'error', error: 'unauthorized token' }),
]
const secReport = analyzeTraceAnomalies(securityEvents, { nowMs })
assert.equal(secReport.status, 'critical')
assert.ok(secReport.findings.some((f) => f.kind === 'policy_denial_probe' && f.subject === 'tok_probe' && f.severity === 'high'))
assert.ok(secReport.findings.some((f) => f.kind === 'error_rate_surge' && f.subject === 'bridge:ext:call' && f.severity === 'high'))

// 4. Latency regression detection (baseline P95 ~100ms vs recent P95 ~900ms).
const latencyEvents: TraceEvent[] = []
for (let i = 0; i < 10; i += 1) {
  latencyEvents.push(makeEvent({ offsetMs: 40 * 60_000 + i * 60_000, tool: 'rag_search', durationMs: 90 + i * 2 }))
}
for (let i = 0; i < 10; i += 1) {
  latencyEvents.push(makeEvent({ offsetMs: 60_000 + i * 30_000, tool: 'rag_search', durationMs: 850 + i * 10 }))
}
const latReport = analyzeTraceAnomalies(latencyEvents, { nowMs })
const latFinding = latReport.findings.find((f) => f.kind === 'latency_regression' && f.subject === 'rag_search')
assert.ok(latFinding)
assert.equal(latFinding.severity, 'high')
assert.ok(latFinding.metrics.ratio! >= 8)

// 5. Filter isolation by tokenId and tool.
const filtered = analyzeTraceAnomalies([...securityEvents, ...latencyEvents], {
  nowMs,
  tool: 'rag_search',
})
assert.ok(filtered.findings.every((f) => f.subject === 'rag_search'))

// 6. R519 tool behaviour read model: paging, filters, payload sizes, trend and
// per-tool alert from the existing trace-anomaly engine.
const obsEvents: TraceEvent[] = []
for (let i = 0; i < 5; i += 1) {
  obsEvents.push(makeEvent({ offsetMs: 90 * 60_000 + i * 60_000, tool: 'memory_get', durationMs: 100, outputBytes: 200 }))
}
for (let i = 0; i < 10; i += 1) {
  obsEvents.push(makeEvent({ offsetMs: 5 * 60_000 + i * 30_000, tool: 'memory_get', durationMs: 80, outputBytes: 300 }))
}
for (let i = 0; i < 6; i += 1) {
  obsEvents.push(
    makeEvent({
      offsetMs: 3 * 60_000 + i * 20_000,
      tool: 'fs_read',
      status: i < 5 ? 'error' : 'ok',
      durationMs: 100 + i * 100,
      outputBytes: 2000,
    }),
  )
}
obsEvents.push(makeEvent({ offsetMs: 2 * 60_000, tool: 'fs_list', status: 'ok', durationMs: 40, outputChars: 400 }))

const obs = buildToolObservability(obsEvents, { nowMs, windowMinutes: 60 })
assert.equal(obs.format, TOOL_OBSERVABILITY_FORMAT)
assert.deepEqual(obs.tools.map((row) => row.tool), ['memory_get', 'fs_read', 'fs_list'], 'default sort is calls desc')
const memoryRow = obs.tools.find((row) => row.tool === 'memory_get')!
assert.equal(memoryRow.group, 'memory')
assert.equal(memoryRow.calls, 10)
assert.equal(memoryRow.errors, 0)
assert.equal(memoryRow.p50Ms, 80)
assert.equal(memoryRow.p95Ms, 80)
assert.equal(memoryRow.p99Ms, 80)
assert.equal(memoryRow.avgPayloadBytes, 300)
assert.equal(memoryRow.maxPayloadBytes, 300)
assert.equal(memoryRow.trend.previousCalls, 5)
assert.equal(memoryRow.trend.callsDeltaPct, 100)
assert.ok(memoryRow.lastCallAt.length > 0)
const fsReadRow = obs.tools.find((row) => row.tool === 'fs_read')!
assert.equal(fsReadRow.group, 'files')
assert.equal(fsReadRow.errors, 5)
assert.equal(fsReadRow.errorRate, 0.833)
assert.equal(fsReadRow.avgPayloadBytes, 2000)
assert.equal(fsReadRow.maxPayloadBytes, 2000)
assert.equal(fsReadRow.alerts.length, 1, 'fs_read carries its per-tool anomaly alert')
assert.equal(fsReadRow.alerts[0]!.kind, 'error_rate_surge')
assert.equal(fsReadRow.alerts[0]!.severity, 'high')
assert.ok(obs.alerts.some((alert) => alert.subject === 'fs_read' && alert.subjectType === 'tool'))
assert.equal(fsReadRow.trend.previousCalls, 0, 'no baseline call in the previous window')
assert.equal(fsReadRow.trend.callsDeltaPct, null)
const fsListRow = obs.tools.find((row) => row.tool === 'fs_list')!
assert.equal(fsListRow.avgPayloadBytes, 400, 'outputChars is the payload fallback')
assert.equal(obs.summary.tools, 3)
assert.equal(obs.summary.calls, 17)
assert.equal(obs.summary.errors, 5)
assert.equal(obs.summary.highAlerts, 1)

const pagedObs = buildToolObservability(obsEvents, { nowMs, windowMinutes: 60, limit: 1, offset: 1 })
assert.equal(pagedObs.paging.total, 3)
assert.equal(pagedObs.paging.returned, 1)
assert.equal(pagedObs.paging.hasMore, true)
assert.equal(pagedObs.paging.nextOffset, 2)
assert.equal(pagedObs.tools[0]!.tool, 'fs_read')

const byName = buildToolObservability(obsEvents, { nowMs, windowMinutes: 60, name: 'FS_' })
assert.deepEqual(byName.tools.map((row) => row.tool).sort(), ['fs_list', 'fs_read'])
const byGroup = buildToolObservability(obsEvents, { nowMs, windowMinutes: 60, group: 'files' })
assert.deepEqual(byGroup.tools.map((row) => row.tool).sort(), ['fs_list', 'fs_read'])
assert.equal(byGroup.alerts.length, 1)
const byMemory = buildToolObservability(obsEvents, { nowMs, windowMinutes: 60, group: 'memory' })
assert.deepEqual(byMemory.tools.map((row) => row.tool), ['memory_get'])
assert.equal(byMemory.alerts.length, 0)
const byErrors = buildToolObservability(obsEvents, { nowMs, windowMinutes: 60, sort: 'errors', order: 'desc' })
assert.equal(byErrors.tools[0]!.tool, 'fs_read')

// 7. R520 data-driven recommendations, feedback validation/quality and CSV export.
const recEvents: TraceEvent[] = [...obsEvents]
for (let i = 0; i < 3; i += 1) {
  recEvents.push(
    makeEvent({
      offsetMs: 60_000 + i * 1000,
      tool: 'fs_read',
      status: 'error',
      error: 'Invalid arguments: required field path is missing',
      durationMs: 50,
    }),
  )
}
const recCatalog = [
  { tool: 'memory_get', group: 'memory', schemaBytes: 120 },
  { tool: 'fs_read', group: 'files', schemaBytes: 300 },
  { tool: 'fs_list', group: 'files', schemaBytes: 3000 },
  { tool: 'unused_big', group: 'other', schemaBytes: 5000 },
  { tool: 'tiny_unused', group: 'other', schemaBytes: 100 },
]
const recs = buildToolRecommendations(recEvents, recCatalog, { nowMs, windowMinutes: 60, limit: 100, expand: 'never_used' })
assert.equal(recs.format, TOOL_RECOMMENDATIONS_FORMAT)
const recByKind = (kind: string) => recs.recommendations.filter((rec) => rec.kind === kind)
const errorRec = recByKind('high_error_rate').find((rec) => rec.subject === 'fs_read')!
assert.equal(errorRec.severity, 'high')
assert.equal(errorRec.subjectType, 'tool')
assert.equal(errorRec.group, 'files')
assert.equal(errorRec.numbers.errors, 8)
assert.equal(errorRec.numbers.calls, 9)
assert.ok(errorRec.reason.includes('fs_read') || errorRec.reason.includes('calls'))
assert.ok(errorRec.action.includes('fs_read'))
assert.equal(recByKind('p95_regression').length, 0, 'memory_get stayed at its baseline p95')
const largeRec = recByKind('large_schema_low_usage')
assert.ok(largeRec.some((rec) => rec.subject === 'fs_list' && rec.numbers.schemaBytes === 3000 && rec.numbers.calls === 1))
assert.ok(largeRec.some((rec) => rec.subject === 'unused_big' && rec.severity === 'medium' && rec.numbers.calls === 0))
assert.equal(largeRec.some((rec) => rec.subject === 'fs_read'), false, '6+ calls is not low usage')
const neverUsed = recByKind('never_used')
assert.deepEqual(neverUsed.map((rec) => rec.subject).sort(), ['tiny_unused', 'unused_big'])
const groupRec = recByKind('validation_error_group')
assert.equal(groupRec.length, 1)
assert.equal(groupRec[0]!.subject, 'files')
assert.equal(groupRec[0]!.subjectType, 'group')
assert.equal(groupRec[0]!.numbers.validationErrors, 3)
assert.equal(groupRec[0]!.numbers.toolsAffected, 1)
assert.equal(recs.summary.byKind.validation_error_group, 1)
assert.ok(recs.summary.high >= 1)

const pagedRecs = buildToolRecommendations(recEvents, recCatalog, { nowMs, windowMinutes: 60, limit: 1, offset: 0, expand: 'never_used' })
assert.equal(pagedRecs.recommendations.length, 1)
assert.equal(pagedRecs.paging.total, recs.paging.total)
assert.equal(pagedRecs.paging.hasMore, true)
assert.equal(pagedRecs.paging.nextOffset, 1)
const fsRecs = buildToolRecommendations(recEvents, recCatalog, { nowMs, windowMinutes: 60, name: 'fs_', limit: 100 })
assert.ok(fsRecs.recommendations.every((rec) => rec.subject.includes('fs_')))
assert.equal(fsRecs.recommendations.some((rec) => rec.kind === 'never_used'), false)
const groupFiltered = buildToolRecommendations(recEvents, recCatalog, { nowMs, windowMinutes: 60, group: 'other', limit: 100 })
assert.ok(groupFiltered.recommendations.every((rec) => rec.group === 'other'))
const kindFiltered = buildToolRecommendations(recEvents, recCatalog, { nowMs, windowMinutes: 60, kind: 'validation_error_group', limit: 100 })
assert.equal(kindFiltered.recommendations.length, 1)
assert.equal(kindFiltered.filters.kind, 'validation_error_group')

const csvReport = buildToolObservability(obsEvents, { nowMs, windowMinutes: 60 })
const csv = buildToolObservabilityCsv(csvReport)
const csvLines = csv.trimEnd().split('\n')
assert.equal(csvLines.length, 4, 'header plus three tools')
assert.ok(csvLines[0]!.startsWith('tool,group,calls,errors,error_rate,'))
const fsCsv = csvLines.find((line) => line.startsWith('fs_read,'))!
assert.ok(fsCsv.startsWith('fs_read,files,6,5,0.833,300,600,600,2000,2000,'))
assert.ok(fsCsv.endsWith(',1,error_rate_surge'))

const feedbackNow = Date.parse('2026-12-26T12:00:00.000Z')
const validFeedback = validateFeedbackReport({
  source: 'osiris',
  generatedAt: '2026-12-26T11:59:00.000Z',
  calls: [
    { tool: 'fs_read', time: '2026-12-26T11:58:00.000Z', result: 'error', error: 'Invalid arguments: token=supersecret123', durationMs: 120.4, tokens: 30 },
    { tool: 'fs_read', time: feedbackNow, result: 'ok', durationMs: 80 },
  ],
})
assert.equal(validFeedback.ok, true)
if (validFeedback.ok) {
  assert.equal(validFeedback.report.source, 'osiris')
  assert.equal(validFeedback.report.calls.length, 2)
  assert.equal(validFeedback.report.calls[0]!.time, '2026-12-26T11:58:00.000Z')
  assert.equal(validFeedback.report.calls[0]!.durationMs, 120)
  assert.equal(validFeedback.report.calls[0]!.error!.includes('supersecret123'), false, 'error text is redacted')
  assert.equal(validFeedback.report.calls[1]!.time, '2026-12-26T12:00:00.000Z')
}
const badFeedbackCases: Array<[unknown, number, string]> = [
  [null, 400, 'FEEDBACK_INVALID'],
  [{ source: 'bad source!', calls: [{ tool: 'fs_read', time: feedbackNow, result: 'ok' }] }, 400, 'FEEDBACK_INVALID'],
  [{ source: 'osiris', calls: [] }, 400, 'FEEDBACK_INVALID'],
  [{ source: 'osiris', calls: [{ tool: 'fs_read', time: 'not-a-date', result: 'ok' }] }, 400, 'FEEDBACK_INVALID'],
  [{ source: 'osiris', calls: [{ tool: 'fs_read', time: feedbackNow, result: 'maybe' }] }, 400, 'FEEDBACK_INVALID'],
  [
    { source: 'osiris', calls: Array.from({ length: 501 }, () => ({ tool: 'fs_read', time: feedbackNow, result: 'ok' })) },
    400,
    'FEEDBACK_TOO_MANY_CALLS',
  ],
  [{ source: 'osiris', generatedAt: 'bad', calls: [{ tool: 'fs_read', time: feedbackNow, result: 'ok' }] }, 400, 'FEEDBACK_INVALID'],
  [
    { source: 'osiris', calls: [{ tool: 'fs_read', time: feedbackNow, result: 'error', error: 'x'.repeat(300_000) }] },
    413,
    'FEEDBACK_TOO_LARGE',
  ],
]
for (const [input, status, code] of badFeedbackCases) {
  const checked = validateFeedbackReport(input)
  assert.equal(checked.ok, false)
  if (!checked.ok) {
    assert.equal(checked.status, status)
    assert.equal(checked.code, code)
  }
}
const feedbackSummary = buildFeedbackSummary(
  [
    {
      id: 'r1',
      source: 'osiris',
      receivedAt: '2026-12-26T11:00:00.000Z',
      ownerTokenId: 'tok-a',
      calls: [
        { tool: 'fs_read', time: '2026-12-26T10:50:00.000Z', result: 'ok', durationMs: 100 },
        { tool: 'fs_read', time: '2026-12-26T10:51:00.000Z', result: 'ok', durationMs: 100 },
        { tool: 'fs_read', time: '2026-12-26T10:52:00.000Z', result: 'ok', durationMs: 100 },
        { tool: 'fs_read', time: '2026-12-26T10:53:00.000Z', result: 'ok', durationMs: 100 },
        { tool: 'fs_list', time: '2026-12-26T10:54:00.000Z', result: 'error', error: 'timeout', durationMs: 300 },
      ],
    },
    {
      id: 'r2',
      source: 'other',
      receivedAt: '2026-12-26T11:30:00.000Z',
      ownerTokenId: 'tok-b',
      calls: [{ tool: 'memory_get', time: '2026-12-26T11:20:00.000Z', result: 'ok' }],
    },
  ],
  feedbackNow,
)
assert.equal(feedbackSummary.totals.sources, 2)
assert.equal(feedbackSummary.totals.reports, 2)
assert.equal(feedbackSummary.totals.calls, 6)
assert.equal(feedbackSummary.totals.tools, 3)
const osirisSource = feedbackSummary.sources.find((row) => row.source === 'osiris')!
assert.equal(osirisSource.calls, 5)
assert.equal(osirisSource.okCalls, 4)
assert.equal(osirisSource.errorCalls, 1)
assert.equal(osirisSource.tools, 2)
assert.equal(osirisSource.successRate, 0.8)
assert.equal(osirisSource.quality, 'fair')
assert.equal(osirisSource.avgDurationMs, 140)
assert.equal(osirisSource.lastCallAt, '2026-12-26T10:54:00.000Z')
assert.equal(feedbackSummary.sources.find((row) => row.source === 'other')!.quality, 'limited')

// R521: feedback report list, feedback insights, feedback-only error tools and feedback_error_pattern.
const feedbackReports = [
  {
    id: 'f1',
    source: 'osiris',
    receivedAt: '2026-12-26T11:50:00.000Z',
    ownerTokenId: 'tok-a',
    calls: [
      { tool: 'memory_set', time: '2026-12-26T11:40:00.000Z', result: 'error' as const, error: 'Invalid arguments: required field path is missing' },
      { tool: 'memory_set', time: '2026-12-26T11:41:00.000Z', result: 'error' as const, error: 'Invalid arguments: required field path is missing' },
      { tool: 'fs_list', time: '2026-12-26T11:42:00.000Z', result: 'error' as const, error: 'timeout' },
      { tool: 'memory_get', time: '2026-12-26T11:43:00.000Z', result: 'error' as const, error: 'Invalid arguments: required field path is missing' },
    ],
  },
  {
    id: 'f2',
    source: 'other',
    receivedAt: '2026-12-26T11:55:00.000Z',
    ownerTokenId: 'tok-b',
    calls: [
      { tool: 'memory_set', time: '2026-12-26T11:50:00.000Z', result: 'error' as const, error: 'Invalid arguments: required field path is missing' },
      { tool: 'fs_read', time: '2026-12-26T11:51:00.000Z', result: 'error' as const, error: 'Authorization: Bearer abcdefgh12345678' },
    ],
  },
]
const emptyFeedbackList = listFeedbackReports([], { nowMs, source: 'osiris', windowMinutes: 60, result: 'error', tool: 'fs_read', limit: 5, offset: 0 })
assert.deepEqual(emptyFeedbackList.reports, [])
assert.equal(emptyFeedbackList.paging.total, 0)
const allFeedbackList = listFeedbackReports(feedbackReports, { nowMs, limit: 10, offset: 0 })
assert.equal(allFeedbackList.paging.total, 2)
assert.deepEqual(allFeedbackList.reports.map((row) => row.id), ['f2', 'f1'])
assert.equal(allFeedbackList.reports[0]!.calls, 2)
const filteredFeedbackList = listFeedbackReports(feedbackReports, {
  nowMs,
  source: 'osiris',
  windowMinutes: 60,
  result: 'error',
  tool: 'memory_set',
  limit: 1,
  offset: 0,
})
assert.equal(filteredFeedbackList.paging.total, 1)
assert.equal(filteredFeedbackList.paging.hasMore, false)
assert.equal(filteredFeedbackList.reports[0]!.id, 'f1')
assert.equal(filteredFeedbackList.reports[0]!.matchedCalls, 2)
assert.equal(filteredFeedbackList.reports[0]!.errorCalls, 2)
const okFeedbackList = listFeedbackReports(feedbackReports, { nowMs, source: 'osiris', result: 'ok' })
assert.deepEqual(okFeedbackList.reports, [])
const oldFeedbackList = listFeedbackReports(feedbackReports, { nowMs, windowMinutes: 5 })
assert.deepEqual(oldFeedbackList.reports, [])
const pagedFeedbackList = listFeedbackReports(feedbackReports, { nowMs, limit: 1, offset: 1 })
assert.equal(pagedFeedbackList.paging.total, 2)
assert.equal(pagedFeedbackList.paging.returned, 1)
assert.equal(pagedFeedbackList.reports[0]!.id, 'f1')

const localFeedbackEvents = [
  makeEvent({ offsetMs: 120_000, tool: 'fs_read', status: 'error', error: 'Authorization: Bearer abcdefgh12345678' }),
]
const feedbackInsights = buildFeedbackInsights(feedbackReports, localFeedbackEvents, { nowMs, windowMinutes: 60 })
assert.equal(feedbackInsights.window.minutes, 60)
const topTool = feedbackInsights.topErrorTools[0]!
assert.equal(topTool.tool, 'memory_set')
assert.equal(topTool.errors, 3)
assert.equal(topTool.calls, 3)
assert.deepEqual(topTool.sources, ['osiris', 'other'])
const topMessage = feedbackInsights.topErrorMessages[0]!
assert.equal(topMessage.message, 'Invalid arguments: required field path is missing')
assert.equal(topMessage.count, 4)
assert.deepEqual(topMessage.tools, ['memory_get', 'memory_set'])
assert.deepEqual(topMessage.sources, ['osiris', 'other'])
assert.equal(feedbackInsights.topErrorMessages.some((row) => row.message.includes('abcdefgh12345678')), false, 'feedback messages are redacted')
const feedbackOnlyTools = feedbackInsights.feedbackOnlyErrorTools.map((row) => row.tool).sort()
assert.deepEqual(feedbackOnlyTools, ['fs_list', 'memory_get', 'memory_set'])
assert.equal(feedbackOnlyTools.includes('fs_read'), false, 'fs_read also has a local trace error')
const feedbackRead = buildFeedbackReadModel(feedbackReports, localFeedbackEvents, { nowMs, windowMinutes: 60 })
assert.equal(feedbackRead.sources.find((row) => row.source === 'osiris')!.worstTools[0]!.tool, 'memory_set')
assert.equal(feedbackRead.sources.find((row) => row.source === 'osiris')!.worstTools[0]!.errors, 2)
assert.equal(feedbackRead.topErrorTools[0]!.tool, 'memory_set')
const feedbackRecs = buildToolRecommendations(recEvents, recCatalog, {
  nowMs,
  windowMinutes: 60,
  limit: 100,
  reports: feedbackReports,
})
const patternRecs = feedbackRecs.recommendations.filter((rec) => rec.kind === 'feedback_error_pattern')
assert.equal(patternRecs.length, 1)
assert.equal(patternRecs[0]!.subject, 'memory_set')
assert.equal(patternRecs[0]!.subjectType, 'tool')
assert.equal(patternRecs[0]!.group, 'memory')
assert.equal(patternRecs[0]!.numbers.count, 3)
assert.equal(patternRecs[0]!.numbers.sources, 2)
assert.ok(patternRecs[0]!.reason.includes('memory_set'))
assert.ok(patternRecs[0]!.action.includes('memory_set'))
assert.equal(feedbackRecs.summary.byKind.feedback_error_pattern, 1)
const feedbackKindFiltered = buildToolRecommendations(recEvents, recCatalog, {
  nowMs,
  windowMinutes: 60,
  kind: 'feedback_error_pattern',
  reports: feedbackReports,
})
assert.equal(feedbackKindFiltered.recommendations.length, 1)
assert.equal(feedbackKindFiltered.recommendations[0]!.kind, 'feedback_error_pattern')
const csvWithFeedback = buildToolObservabilityCsv(csvReport, feedbackRead)
assert.ok(csvWithFeedback.startsWith('tool,group,calls,errors,error_rate,'))
assert.ok(csvWithFeedback.includes('[feedback_sources]'))
assert.ok(csvWithFeedback.includes('[feedback_top_error_tools]'))
assert.ok(csvWithFeedback.includes('[feedback_top_error_messages]'))
assert.ok(csvWithFeedback.includes('[feedback_only_error_tools]'))
assert.ok(csvWithFeedback.includes('memory_set'))

// R522: effect measurement (baseline before/after, statuses) and recommendation tasks with evidence.
const effectNow = Date.parse('2026-12-26T12:00:00.000Z')
const effectMinute = 60_000
const improvedEffect = measureEffect(
  [
    { tsMs: effectNow - 50 * effectMinute, error: true, durationMs: 300 },
    { tsMs: effectNow - 50 * effectMinute, error: true, durationMs: 280 },
    { tsMs: effectNow - 20 * effectMinute, error: false, durationMs: 90 },
    { tsMs: effectNow - 19 * effectMinute, error: false, durationMs: 110 },
  ],
  { baselineAt: effectNow - 50 * effectMinute, windowMinutes: 60, afterMinutes: 60 },
)
assert.equal(improvedEffect.status, 'IMPROVED')
assert.equal(improvedEffect.firstDetectedAt, improvedEffect.baselineAt)
assert.equal(improvedEffect.before.calls, 2)
assert.equal(improvedEffect.before.errors, 2)
assert.equal(improvedEffect.after.calls, 2)
assert.equal(improvedEffect.after.errors, 0)
assert.equal(improvedEffect.after.errorRate, 0)
assert.equal(improvedEffect.before.p95Ms, 300)
assert.equal(improvedEffect.after.p95Ms, 110)
const noAfterEffect = measureEffect(
  [{ tsMs: effectNow - 50 * effectMinute, error: true, durationMs: 300 }],
  { baselineAt: effectNow - 50 * effectMinute, windowMinutes: 60, afterMinutes: 60 },
)
assert.equal(noAfterEffect.status, 'INSUFFICIENT_DATA', 'no after data is never IMPROVED')
assert.equal(noAfterEffect.after.calls, 0)
const worseEffect = measureEffect(
  [
    { tsMs: effectNow - 50 * effectMinute, error: false, durationMs: 100 },
    { tsMs: effectNow - 10 * effectMinute, error: true, durationMs: 100 },
  ],
  { baselineAt: effectNow - 50 * effectMinute, windowMinutes: 60, afterMinutes: 60 },
)
assert.equal(worseEffect.status, 'WORSE')
const unchangedEffect = measureEffect(
  [
    { tsMs: effectNow - 50 * effectMinute, error: true, durationMs: 100 },
    { tsMs: effectNow - 10 * effectMinute, error: true, durationMs: 100 },
  ],
  { baselineAt: effectNow - 50 * effectMinute, windowMinutes: 60, afterMinutes: 60 },
)
assert.equal(unchangedEffect.status, 'UNCHANGED')
assert.equal(measureEffect([], { baselineAt: null }).status, 'INSUFFICIENT_DATA')
assert.deepEqual([...EFFECT_STATUSES], ['IMPROVED', 'UNCHANGED', 'WORSE', 'INSUFFICIENT_DATA'])

const effectReports = [
  {
    id: 'effect-f1',
    source: 'osiris-effect',
    receivedAt: new Date(effectNow - 10 * effectMinute).toISOString(),
    ownerTokenId: 'tok-effect',
    calls: [
      { tool: 'memory_set', time: new Date(effectNow - 50 * effectMinute).toISOString(), result: 'error' as const, error: 'Invalid arguments: required field path is missing', durationMs: 300 },
      { tool: 'memory_set', time: new Date(effectNow - 50 * effectMinute).toISOString(), result: 'error' as const, error: 'Invalid arguments: required field path is missing', durationMs: 300 },
      { tool: 'memory_set', time: new Date(effectNow - 50 * effectMinute).toISOString(), result: 'error' as const, error: 'Invalid arguments: required field path is missing', durationMs: 300 },
      { tool: 'memory_set', time: new Date(effectNow - 20 * effectMinute).toISOString(), result: 'ok' as const, durationMs: 90 },
      { tool: 'memory_set', time: new Date(effectNow - 19 * effectMinute).toISOString(), result: 'ok' as const, durationMs: 110 },
    ],
  },
]
const effectFeedbackRead = buildFeedbackReadModel(effectReports, [], { nowMs: effectNow, windowMinutes: 60, afterMinutes: 60 })
assert.equal(effectFeedbackRead.effectWindow.afterMinutes, 60)
assert.equal(effectFeedbackRead.errorPatterns.length, 1)
assert.equal(effectFeedbackRead.errorPatterns[0]!.effect.status, 'IMPROVED')
assert.equal(effectFeedbackRead.errorPatterns[0]!.effect.after.calls, 2)
assert.equal(effectFeedbackRead.topErrorTools[0]!.effect.status, 'IMPROVED')
assert.equal(effectFeedbackRead.topErrorMessages[0]!.effect.status, 'IMPROVED')
const effectRecs = buildToolRecommendations([], recCatalog, {
  nowMs: effectNow,
  windowMinutes: 60,
  afterMinutes: 60,
  limit: 100,
  expand: 'never_used',
  reports: effectReports,
})
const effectPatternRec = effectRecs.recommendations.find((rec) => rec.kind === 'feedback_error_pattern')!
assert.ok(effectPatternRec)
assert.equal(effectPatternRec.effect.status, 'IMPROVED')
assert.equal(effectPatternRec.effect.firstDetectedAt, new Date(effectNow - 50 * effectMinute).toISOString())
assert.equal(effectPatternRec.effect.before.errors, 3)
assert.equal(effectPatternRec.effect.after.errors, 0)
assert.equal(effectRecs.effectWindow.afterMinutes, 60)
assert.equal(effectRecs.summary.byEffect.IMPROVED >= 1, true)
for (const rec of effectRecs.recommendations) {
  assert.ok(EFFECT_STATUSES.includes(rec.effect.status))
  assert.equal(typeof rec.effect.before.calls, 'number')
  assert.equal(typeof rec.effect.after.p95Ms, 'number')
}
const neverEffect = effectRecs.recommendations.find((rec) => rec.kind === 'never_used' && rec.subject === 'tiny_unused')!
assert.equal(neverEffect.effect.status, 'INSUFFICIENT_DATA')
const obsWithEffect = buildToolObservability(recEvents, { nowMs, windowMinutes: 60, afterMinutes: 60 })
assert.equal(obsWithEffect.effectWindow.afterMinutes, 60)
assert.ok(obsWithEffect.tools.every((row) => EFFECT_STATUSES.includes(row.effect.status)))
const effectCsv = buildToolObservabilityCsv(csvReport, {
  effects: [{
    id: 'feedback_error_pattern:memory_set',
    scope: 'recommendation',
    kind: 'feedback_error_pattern',
    subject: 'memory_set',
    status: 'IMPROVED',
    baselineAt: improvedEffect.baselineAt,
    windowMinutes: 60,
    afterMinutes: 60,
    beforeCalls: 3,
    beforeErrors: 3,
    beforeErrorRate: 1,
    beforeP95Ms: 300,
    afterCalls: 2,
    afterErrors: 0,
    afterErrorRate: 0,
    afterP95Ms: 110,
  }],
})
assert.ok(effectCsv.includes('[effects]'))
assert.ok(effectCsv.includes('IMPROVED'))
assert.equal(effectCsv.includes('[feedback_sources]'), false, 'effects alone do not add feedback sections')

const missingEvidence = validateTaskEvidence({})
assert.equal(missingEvidence.ok, false)
if (!missingEvidence.ok) assert.equal(missingEvidence.code, 'EVIDENCE_REQUIRED')
assert.equal(validateTaskEvidence({ evidence: { commit: '   ' } }).ok, false)
const validCommitEvidence = validateTaskEvidence({ commit: 'abc1234' })
assert.equal(validCommitEvidence.ok, true)
const validNestedEvidence = validateTaskEvidence({ evidence: { sha: 'deadbeef', description: 'Fixed schema example token=supersecret123' } })
assert.equal(validNestedEvidence.ok, true)
if (validNestedEvidence.ok) {
  assert.ok(validNestedEvidence.evidence.sha)
  assert.equal(validNestedEvidence.evidence.description!.includes('supersecret123'), false, 'task evidence is redacted')
}
const taskDir = await mkdtemp(join(tmpdir(), 'mcp-aio-r522-tasks-'))
try {
  const taskStore = new ObservabilityTaskStore(join(taskDir, 'observability-tasks.json'))
  await taskStore.init()
  const taskInput = {
    recommendationId: 'feedback_error_pattern:memory_set:abc',
    kind: 'feedback_error_pattern',
    severity: 'medium',
    subjectType: 'tool',
    subject: 'memory_set',
    group: 'memory',
    reason: '3 feedback calls failed with the same validation error',
    numbers: { count: 3, errors: 3, sources: 1 },
    action: 'Add one valid argument example for memory_set.',
  }
  const accepted = await taskStore.accept(taskInput, 'tok-a', effectNow)
  assert.equal(accepted.status, 'accepted')
  assert.equal(accepted.ownerTokenId, 'tok-a')
  assert.equal(accepted.owner, 'tok-a')
  assert.equal(accepted.reason, taskInput.reason)
  assert.deepEqual(accepted.numbers, taskInput.numbers)
  assert.equal(accepted.action, taskInput.action)
  assert.equal(accepted.evidence, null)
  const acceptedAgain = await taskStore.accept(taskInput, 'tok-a', effectNow + 1000)
  assert.equal(acceptedAgain.id, accepted.id, 'active task is idempotent per owner and recommendation')
  assert.equal((await taskStore.list({ ownerId: 'tok-a', operator: false })).length, 1)
  assert.equal((await taskStore.list({ ownerId: 'tok-b', operator: false })).length, 0, 'tasks are owner-scoped')
  assert.equal((await taskStore.list({ operator: true })).length, 1, 'operator sees every task')
  const resolved = await taskStore.resolve('feedback_error_pattern:memory_set:abc', { ownerId: 'tok-a', operator: false }, { commit: 'abc1234' }, effectNow + 5000)
  assert.equal(resolved.ok, true)
  if (resolved.ok) {
    assert.equal(resolved.task.status, 'resolved')
    assert.equal(resolved.task.evidence?.commit, 'abc1234')
    assert.equal(typeof resolved.task.resolvedAt, 'string')
  }
  const missingTask = await taskStore.resolve('missing:task', { operator: true }, { commit: 'abc1234' }, effectNow + 6000)
  assert.equal(missingTask.ok, false)
  if (!missingTask.ok) assert.equal(missingTask.code, 'TASK_NOT_FOUND')
  const dismissedInput = { ...taskInput, recommendationId: 'never_used:tiny_unused', kind: 'never_used', subject: 'tiny_unused' }
  const dismissed = await taskStore.dismiss(dismissedInput, { ownerId: 'tok-a', operator: false }, effectNow + 7000)
  assert.equal(dismissed.ok, true)
  if (dismissed.ok) {
    assert.equal(dismissed.task.status, 'dismissed')
    const resolveDismissed = await taskStore.resolve('never_used:tiny_unused', { ownerId: 'tok-a', operator: false }, { description: 'nope' }, effectNow + 8000)
    assert.equal(resolveDismissed.ok, false)
    if (!resolveDismissed.ok) assert.equal(resolveDismissed.code, 'TASK_NOT_ACTIVE')
  }
  const csvWithTasks = buildToolObservabilityCsv(csvReport, {
    taskSummary: [{ status: 'accepted', count: 1 }],
    tasks: [{
      id: accepted.id,
      recommendationId: accepted.recommendationId,
      kind: accepted.kind,
      subject: accepted.subject,
      status: accepted.status,
      createdAt: accepted.createdAt,
      updatedAt: accepted.updatedAt,
      ageMinutes: 0,
      evidenceCommit: '',
      evidenceSha: '',
      evidenceDescription: '',
    }],
  })
  assert.ok(csvWithTasks.includes('[tasks]'))
  assert.ok(csvWithTasks.includes('[task_summary]'))
} finally {
  await rm(taskDir, { recursive: true, force: true })
}

// R523: post-evidence trend windows (1x/2x/4x), verdict sentence and automatic regressions.
const r523Evidence = effectNow - 40 * effectMinute
const r523Now = r523Evidence + 80 * effectMinute
const r523Task = (overrides: Partial<ObservabilityTask>): ObservabilityTask => ({
  id: 'otk_r523',
  ownerTokenId: null,
  owner: null,
  recommendationId: 'high_error_rate:r523_tool',
  kind: 'high_error_rate',
  severity: 'high',
  subjectType: 'tool',
  subject: 'r523_tool',
  group: 'other',
  reason: 'r523 test task',
  numbers: { errors: 2, calls: 2 },
  action: 'Fix the tool',
  status: 'resolved',
  createdAt: new Date(r523Evidence - 10 * effectMinute).toISOString(),
  updatedAt: new Date(r523Evidence).toISOString(),
  acceptedAt: new Date(r523Evidence - 10 * effectMinute).toISOString(),
  resolvedAt: new Date(r523Evidence).toISOString(),
  dismissedAt: null,
  evidence: { commit: 'r523abc', recordedAt: new Date(r523Evidence).toISOString() },
  windowMinutes: 60,
  afterMinutes: 10,
  history: [],
  regressions: [],
  regressed: false,
  regressionCount: 0,
  regressedAt: null,
  regressedReason: null,
  reopenedAt: null,
  reopenReason: null,
  reopenMeasurementId: null,
  regressedFrom: null,
  lastRegression: null,
  verified: false,
  verifiedAt: null,
  verifyMeasurementId: null,
  lastVerification: null,
  assignee: null,
  team: null,
  onCall: null,
  acknowledged: false,
  acknowledgedAt: null,
  snoozedUntil: null,
  slaBreachedAt: null,
  lastReminderAt: null,
  escalationLevel: 0,
  escalationTarget: null,
  secondLevelTarget: null,
  secondEscalatedAt: null,
  acceptedSurfacePin: null,
  ...overrides,
})
const r523ImprovedEvents: TraceEvent[] = [
  makeEvent({ offsetMs: effectNow - (r523Evidence - 5 * effectMinute), tool: 'r523_tool', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence - 4 * effectMinute), tool: 'r523_tool', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 5 * effectMinute), tool: 'r523_tool', status: 'ok' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 6 * effectMinute), tool: 'r523_tool', status: 'ok' }),
]
const r523ImprovedTrend = buildTaskTrend(r523Task({}), r523ImprovedEvents, [], { nowMs: r523Now })!
assert.ok(r523ImprovedTrend)
assert.deepEqual(r523ImprovedTrend.windows.map((window) => window.label), ['1x', '2x', '4x'])
assert.equal(r523ImprovedTrend.windows[0]!.status, 'IMPROVED')
assert.equal(r523ImprovedTrend.verdict, 'IMPROVED')
assert.equal(r523ImprovedTrend.windows[1]!.calls, 0, '2x window has no calls')
assert.ok(r523ImprovedTrend.verdictSentence.includes('IMPROVED'))
assert.equal(r523ImprovedTrend.regressionDetected, false)
assert.equal(buildTaskRegression(r523Task({}), r523ImprovedTrend, r523Now), null)
const r523NoAfterTrend = buildTaskTrend(r523Task({ subject: 'r523_quiet' }), [], [], { nowMs: r523Now })!
assert.equal(r523NoAfterTrend.verdict, 'INSUFFICIENT_DATA')
assert.ok(r523NoAfterTrend.verdictSentence.includes('INSUFFICIENT_DATA'))

const r523WorseEvents: TraceEvent[] = [
  makeEvent({ offsetMs: effectNow - (r523Evidence - 30 * effectMinute), tool: 'r523_worse', status: 'ok' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence - 29 * effectMinute), tool: 'r523_worse', status: 'ok' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence - 28 * effectMinute), tool: 'r523_worse', status: 'ok' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence - 27 * effectMinute), tool: 'r523_worse', status: 'ok' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence - 26 * effectMinute), tool: 'r523_worse', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 2 * effectMinute), tool: 'r523_worse', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 3 * effectMinute), tool: 'r523_worse', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 4 * effectMinute), tool: 'r523_worse', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 5 * effectMinute), tool: 'r523_worse', status: 'ok' }),
]
const r523WorseTask = r523Task({ subject: 'r523_worse', recommendationId: 'high_error_rate:r523_worse' })
const r523WorseTrend = buildTaskTrend(r523WorseTask, r523WorseEvents, [], { nowMs: r523Now })!
assert.equal(r523WorseTrend.windows[0]!.status, 'WORSE')
assert.equal(r523WorseTrend.verdict, 'WORSE')
assert.equal(r523WorseTrend.regressionDetected, true)
const r523WorseRegression = buildTaskRegression(r523WorseTask, r523WorseTrend, r523Now)
assert.ok(r523WorseRegression)
assert.equal(r523WorseRegression.reason ?? 'REGRESSED', 'REGRESSED')
assert.equal(r523WorseRegression.windowLabel, '1x')
assert.equal(r523WorseRegression.windowStatus, 'WORSE')
assert.ok(r523WorseRegression.link.includes('/api/observability/tasks/otk_r523/trend?measurement='))
assert.ok(r523WorseRegression.link.includes(encodeURIComponent(r523WorseTrend.windows[0]!.measurementId)))

// Pattern recurrence with the same error count reopens even when the error rate is not worse.
const r523PatternText = 'Invalid arguments: required field path is missing'
const r523RecurrenceReports = [
  {
    id: 'r523-f1',
    source: 'osiris-r523',
    receivedAt: new Date(r523Evidence).toISOString(),
    ownerTokenId: null,
    calls: [
      { tool: 'memory_set', time: new Date(r523Evidence - 5 * effectMinute).toISOString(), result: 'error' as const, error: r523PatternText },
      { tool: 'memory_set', time: new Date(r523Evidence - 4 * effectMinute).toISOString(), result: 'error' as const, error: r523PatternText },
      { tool: 'memory_set', time: new Date(r523Evidence + 5 * effectMinute).toISOString(), result: 'error' as const, error: r523PatternText },
      { tool: 'memory_set', time: new Date(r523Evidence + 6 * effectMinute).toISOString(), result: 'error' as const, error: r523PatternText },
    ],
  },
]
const r523PatternTask = r523Task({
  kind: 'feedback_error_pattern',
  subject: 'memory_set',
  recommendationId: 'feedback_error_pattern:memory_set:r523',
  numbers: { count: 2, errors: 2, message: r523PatternText },
})
const r523PatternTrend = buildTaskTrend(r523PatternTask, [], r523RecurrenceReports, { nowMs: r523Now })!
assert.equal(r523PatternTrend.windows[0]!.patternErrors, 2)
assert.equal(r523PatternTrend.windows[0]!.recurrence, true)
assert.equal(r523PatternTrend.patternRecurrence, true)
assert.equal(r523PatternTrend.verdict, 'UNCHANGED')
assert.equal(r523PatternTrend.regressionDetected, true)
const r523PatternRegression = buildTaskRegression(r523PatternTask, r523PatternTrend, r523Now)
assert.ok(r523PatternRegression)
assert.equal(r523PatternRegression.patternRecurrence, true)
assert.equal(r523PatternRegression.patternErrors, 2)
assert.ok(r523PatternRegression.detail.includes('pattern'))

const r523ReopenDir = await mkdtemp(join(tmpdir(), 'mcp-aio-r523-tasks-'))
try {
  const reopenStore = new ObservabilityTaskStore(join(r523ReopenDir, 'observability-tasks.json'))
  await reopenStore.init()
  const acceptedReopen = await reopenStore.accept({
    recommendationId: 'high_error_rate:r523_worse',
    kind: 'high_error_rate',
    severity: 'high',
    subjectType: 'tool',
    subject: 'r523_worse',
    group: 'other',
    reason: 'regression test',
    numbers: { errors: 2, calls: 5 },
    action: 'Fix it',
    windowMinutes: 60,
    afterMinutes: 10,
  }, null, r523Evidence - 10 * effectMinute)
  const resolvedReopen = await reopenStore.resolve(
    'high_error_rate:r523_worse',
    { operator: true },
    { commit: 'r523abc', recordedAt: new Date(r523Evidence).toISOString() },
    r523Evidence,
  )
  assert.equal(resolvedReopen.ok, true)
  if (resolvedReopen.ok) {
    assert.equal(resolvedReopen.task.resolvedAt, new Date(r523Evidence).toISOString(), 'evidence date is recordedAt')
    assert.equal(resolvedReopen.task.history.map((entry) => entry.action).join(','), 'accepted,resolved')
    assert.equal(resolvedReopen.task.history[1]!.actor, 'operator')
  }
  assert.ok(r523WorseRegression)
  const reopened = await reopenStore.reopenResolved(acceptedReopen.id, r523WorseRegression!, r523Now)
  assert.equal(reopened.ok, true)
  if (reopened.ok) {
    assert.equal(reopened.task.status, 'open')
    assert.equal(reopened.task.regressed, true)
    assert.equal(reopened.task.regressionCount, 1)
    assert.equal(reopened.task.reopenReason, 'REGRESSED')
    assert.equal(reopened.task.regressedReason, 'REGRESSED')
    assert.equal(reopened.task.reopenMeasurementId, r523WorseTrend.windows[0]!.measurementId)
    assert.equal(reopened.task.lastRegression?.reason, 'REGRESSED')
    assert.equal(reopened.task.regressions.length, 1)
    const lastHistory = reopened.task.history[reopened.task.history.length - 1]!
    assert.equal(lastHistory.action, 'regressed')
    assert.equal(lastHistory.actor, 'system:effect-watch')
    assert.equal(lastHistory.statusFrom, 'resolved')
    assert.equal(lastHistory.statusTo, 'open')
    assert.equal(lastHistory.reason, 'REGRESSED')
    assert.equal(lastHistory.measurementId, r523WorseTrend.windows[0]!.measurementId)
    assert.equal(typeof lastHistory.at, 'string')
  }
  const reopenAgain = await reopenStore.reopenResolved(acceptedReopen.id, r523WorseRegression!, r523Now + 1000)
  assert.equal(reopenAgain.ok, false)
  if (!reopenAgain.ok) assert.equal(reopenAgain.code, 'TASK_NOT_ACTIVE')
  const persisted = await reopenStore.list({ operator: true })
  assert.equal(persisted[0]!.status, 'open')
  assert.equal(persisted[0]!.history.length, 3)
} finally {
  await rm(r523ReopenDir, { recursive: true, force: true })
}
const r523Csv = buildToolObservabilityCsv(csvReport, {
  regressions: [{
    taskId: 'otk_r523',
    recommendationId: 'high_error_rate:r523_worse',
    subject: 'r523_worse',
    reason: 'REGRESSED',
    at: new Date(r523Now).toISOString(),
    actor: 'system:effect-watch',
    measurementId: 'm_1x',
    windowLabel: '1x',
    windowStatus: 'WORSE',
    calls: 4,
    errors: 3,
    patternErrors: '',
    patternRecurrence: false,
    link: '/api/observability/tasks/otk_r523/trend?measurement=m_1x',
    detail: 'worse',
  }],
})
assert.ok(r523Csv.includes('[regressions]'))
assert.ok(r523Csv.includes('REGRESSED'))
assert.equal(r523Csv.includes('[feedback_sources]'), false)

// R524: automatic verification (4x IMPROVED, 2x not WORSE, errors at least halved) and verified -> open regressions.
const r524VerifyEvents: TraceEvent[] = [
  makeEvent({ offsetMs: effectNow - (r523Evidence - 50 * effectMinute), tool: 'r524_good', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence - 49 * effectMinute), tool: 'r524_good', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence - 48 * effectMinute), tool: 'r524_good', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence - 47 * effectMinute), tool: 'r524_good', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence - 46 * effectMinute), tool: 'r524_good', status: 'ok' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence - 45 * effectMinute), tool: 'r524_good', status: 'ok' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 40 * effectMinute), tool: 'r524_good', status: 'ok' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 41 * effectMinute), tool: 'r524_good', status: 'ok' }),
]
const r524VerifyTask = r523Task({ subject: 'r524_good', recommendationId: 'high_error_rate:r524_good' })
const r524VerifyTrend = buildTaskTrend(r524VerifyTask, r524VerifyEvents, [], { nowMs: r523Now })!
assert.equal(r524VerifyTrend.windows.find((window) => window.label === '2x')!.status, 'INSUFFICIENT_DATA')
assert.equal(r524VerifyTrend.windows.find((window) => window.label === '4x')!.status, 'IMPROVED')
assert.equal(r524VerifyTrend.errorReductionPct, 100)
assert.equal(r524VerifyTrend.verificationEligible, true)
assert.equal(r524VerifyTrend.verificationWindow?.label, '4x')
const r524Verification = buildTaskVerification(r524VerifyTask, r524VerifyTrend, r523Now)
assert.ok(r524Verification)
assert.equal(r524Verification.windowLabel, '4x')
assert.equal(r524Verification.baselineErrors, 4)
assert.equal(r524Verification.errors, 0)
assert.equal(r524Verification.reductionPct, 100)
assert.ok(r524Verification.link.includes('/api/observability/tasks/otk_r523/trend?measurement='))
assert.ok(r524Verification.detail.includes(encodeURIComponent(r524VerifyTrend.windows.find((window) => window.label === '4x')!.measurementId)))

// 2x WORSE blocks verification even when 4x is IMPROVED and errors fell by half.
const r524Worse2xEvents: TraceEvent[] = [
  ...r524VerifyEvents,
  makeEvent({ offsetMs: effectNow - (r523Evidence + 20 * effectMinute), tool: 'r524_good', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 21 * effectMinute), tool: 'r524_good', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 22 * effectMinute), tool: 'r524_good', status: 'error' }),
]
const r524Worse2xTrend = buildTaskTrend(r524VerifyTask, r524Worse2xEvents, [], { nowMs: r523Now })!
assert.equal(r524Worse2xTrend.windows.find((window) => window.label === '2x')!.status, 'WORSE')
assert.equal(r524Worse2xTrend.windows.find((window) => window.label === '4x')!.status, 'IMPROVED')
assert.equal(r524Worse2xTrend.verificationEligible, false)
assert.equal(buildTaskVerification(r524VerifyTask, r524Worse2xTrend, r523Now), null)

// 4x IMPROVED with fewer errors but less than half of the baseline errors is not verified.
const r524HalfEvents: TraceEvent[] = [
  ...r524VerifyEvents.slice(0, 6),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 40 * effectMinute), tool: 'r524_good', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 41 * effectMinute), tool: 'r524_good', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 42 * effectMinute), tool: 'r524_good', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 43 * effectMinute), tool: 'r524_good', status: 'ok' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 44 * effectMinute), tool: 'r524_good', status: 'ok' }),
  makeEvent({ offsetMs: effectNow - (r523Evidence + 45 * effectMinute), tool: 'r524_good', status: 'ok' }),
]
const r524HalfTrend = buildTaskTrend(r524VerifyTask, r524HalfEvents, [], { nowMs: r523Now })!
assert.equal(r524HalfTrend.windows.find((window) => window.label === '4x')!.status, 'IMPROVED')
assert.equal(r524HalfTrend.verificationEligible, false)
assert.equal(buildTaskVerification(r524VerifyTask, r524HalfTrend, r523Now), null)

const r524VerifyDir = await mkdtemp(join(tmpdir(), 'mcp-aio-r524-tasks-'))
try {
  const verifyStore = new ObservabilityTaskStore(join(r524VerifyDir, 'observability-tasks.json'))
  await verifyStore.init()
  const acceptedVerify = await verifyStore.accept({
    recommendationId: 'high_error_rate:r524_good',
    kind: 'high_error_rate',
    severity: 'high',
    subjectType: 'tool',
    subject: 'r524_good',
    group: 'other',
    reason: 'verification test',
    numbers: { errors: 4, calls: 6 },
    action: 'Fix it',
    windowMinutes: 60,
    afterMinutes: 10,
  }, null, r523Evidence - 10 * effectMinute)
  const resolvedVerify = await verifyStore.resolve(
    'high_error_rate:r524_good',
    { operator: true },
    { commit: 'r524abc', recordedAt: new Date(r523Evidence).toISOString() },
    r523Evidence,
  )
  assert.equal(resolvedVerify.ok, true)
  assert.ok(r524Verification)
  const verified = await verifyStore.verifyResolved(acceptedVerify.id, r524Verification!, r523Now)
  assert.equal(verified.ok, true)
  if (verified.ok) {
    assert.equal(verified.task.status, 'verified')
    assert.equal(verified.task.verified, true)
    assert.equal(typeof verified.task.verifiedAt, 'string')
    assert.equal(verified.task.verifyMeasurementId, r524Verification!.measurementId)
    assert.equal(verified.task.lastVerification?.reductionPct, 100)
    assert.equal(verified.task.lastVerification?.link, r524Verification!.link)
    const lastHistory = verified.task.history[verified.task.history.length - 1]!
    assert.equal(lastHistory.action, 'verified')
    assert.equal(lastHistory.actor, 'system:effect-watch')
    assert.equal(lastHistory.statusFrom, 'resolved')
    assert.equal(lastHistory.statusTo, 'verified')
    assert.equal(lastHistory.measurementId, r524Verification!.measurementId)
    assert.equal(lastHistory.link, r524Verification!.link)
    assert.equal(lastHistory.numbers?.errors, 0)
    assert.equal(lastHistory.numbers?.baselineErrors, 4)
    assert.equal(typeof lastHistory.at, 'string')
  }
  const verifyAgain = await verifyStore.verifyResolved(acceptedVerify.id, r524Verification!, r523Now + 1000)
  assert.equal(verifyAgain.ok, false)
  if (!verifyAgain.ok) assert.equal(verifyAgain.code, 'TASK_NOT_ACTIVE')
  const verifyTrend = buildTaskTrend({ ...acceptedVerify, status: 'verified', evidence: { commit: 'r524abc', recordedAt: new Date(r523Evidence).toISOString() } }, r524VerifyEvents, [], { nowMs: r523Now })!
  const verifyWorse = buildTaskTrend(
    { ...acceptedVerify, status: 'verified', evidence: { commit: 'r524abc', recordedAt: new Date(r523Evidence).toISOString() } },
    r523WorseEvents.map((event) => ({ ...event, tool: 'r524_good' })),
    [],
    { nowMs: r523Now },
  )!
  assert.equal(verifyTrend.regressionDetected, false)
  const verifyRegression = buildTaskRegression({ ...acceptedVerify, status: 'verified' }, verifyWorse, r523Now)
  assert.ok(verifyRegression)
  const reopenedFromVerified = await verifyStore.reopenResolved(acceptedVerify.id, verifyRegression!, r523Now + 2000)
  assert.equal(reopenedFromVerified.ok, true)
  if (reopenedFromVerified.ok) {
    assert.equal(reopenedFromVerified.task.status, 'open')
    assert.equal(reopenedFromVerified.task.verified, false)
    assert.equal(reopenedFromVerified.task.regressedFrom, 'verified')
    assert.equal(reopenedFromVerified.task.lastRegression?.fromStatus, 'verified')
    const lastHistory = reopenedFromVerified.task.history[reopenedFromVerified.task.history.length - 1]!
    assert.equal(lastHistory.action, 'regressed')
    assert.equal(lastHistory.statusFrom, 'verified')
    assert.equal(lastHistory.statusTo, 'open')
    assert.equal(lastHistory.reason, 'REGRESSED')
    assert.equal(typeof lastHistory.numbers, 'object')
    assert.equal(typeof lastHistory.link, 'string')
  }
  const verifyAfterReopen = await verifyStore.verifyResolved(acceptedVerify.id, r524Verification!, r523Now + 3000)
  assert.equal(verifyAfterReopen.ok, false)
} finally {
  await rm(r524VerifyDir, { recursive: true, force: true })
}

const r524Csv = buildToolObservabilityCsv(csvReport, {
  verified: [{
    taskId: 'otk_r523',
    recommendationId: 'high_error_rate:r524_good',
    subject: 'r524_good',
    kind: 'high_error_rate',
    verifiedAt: new Date(r523Now).toISOString(),
    measurementId: 'm_4x',
    link: '/api/observability/tasks/otk_r523/trend?measurement=m_4x',
    windowLabel: '4x',
    calls: 2,
    errors: 0,
    baselineCalls: 6,
    baselineErrors: 4,
    reductionPct: 100,
  }],
  regressionSummary: {
    open: 1,
    verified: 1,
    fromResolved: 0,
    oldestTaskId: 'otk_r523',
    oldestSubject: 'r524_good',
    oldestAt: new Date(r523Now).toISOString(),
    worstTaskId: 'otk_r523',
    worstSubject: 'r524_good',
    worstErrorRate: 0.75,
    worstErrors: 3,
    worstCalls: 4,
  },
})
assert.ok(r524Csv.includes('[regression_summary]'))
assert.ok(r524Csv.includes('[verified]'))
assert.ok(r524Csv.includes('r524_good'))

// R525: composite task ordering, P95 and pattern recurrence reopen for verified tasks, and R519-R525 edge fixes.
// Exact error-rate comparison: 1/10000 vs 2/10000 both display 0.000, but the error count doubled.
const r525Before = Array.from({ length: 10_000 }, (_, i) => ({ tsMs: i, error: i === 0 }))
const r525After = Array.from({ length: 10_000 }, (_, i) => ({ tsMs: 60_000 + i, error: i < 2 }))
const r525LargeEffect = measureEffect([...r525Before, ...r525After], {
  baselineAt: 50_000,
  windowMinutes: 60,
  afterMinutes: 60,
})
assert.equal(r525LargeEffect.before.errorRate, 0)
assert.equal(r525LargeEffect.after.errorRate, 0)
assert.equal(r525LargeEffect.status, 'WORSE', 'exact counts detect a doubled error rate hidden by 3-decimal rounding')

// P95 latency growth in the 4x window reopens a verified task even when error rates do not change.
const r525P95BaselineEvents: TraceEvent[] = Array.from({ length: 5 }, (_, i) =>
  makeEvent({ offsetMs: effectNow - (r523Evidence - (5 - i) * effectMinute), tool: 'r525_p95', status: 'ok', durationMs: 100 }),
)
const r525P95AfterEvents: TraceEvent[] = Array.from({ length: 5 }, (_, i) =>
  makeEvent({ offsetMs: effectNow - (r523Evidence + (40 + i) * effectMinute), tool: 'r525_p95', status: 'ok', durationMs: 800 }),
)
const r525P95Task = r523Task({ subject: 'r525_p95', recommendationId: 'high_error_rate:r525_p95', status: 'verified', verified: true })
const r525P95Trend = buildTaskTrend(r525P95Task, [...r525P95BaselineEvents, ...r525P95AfterEvents], [], { nowMs: r523Now })!
const r525P95Window = r525P95Trend.windows.find((window) => window.label === '4x')!
assert.equal(r525P95Window.status, 'UNCHANGED')
assert.equal(r525P95Window.p95Regression, true)
assert.equal(r525P95Trend.p95RegressionDetected, true)
assert.equal(r525P95Trend.regressionDetected, true)
const r525P95Regression = buildTaskRegression(r525P95Task, r525P95Trend, r523Now)
assert.ok(r525P95Regression)
assert.equal(r525P95Regression.p95Regression, true)
assert.equal(r525P95Regression.p95Ms, 800)
assert.equal(r525P95Regression.baselineP95Ms, 100)
assert.equal(r525P95Regression.windowLabel, '4x')
assert.ok(r525P95Regression.detail.includes('P95 latency rose from 100 ms to 800 ms'))

// One post-evidence latency sample is not enough to declare a P95 regression.
const r525OnePointTrend = buildTaskTrend(
  r525P95Task,
  [...r525P95BaselineEvents, makeEvent({ offsetMs: effectNow - (r523Evidence + 41 * effectMinute), tool: 'r525_p95', status: 'ok', durationMs: 900 })],
  [],
  { nowMs: r523Now },
)!
assert.equal(r525OnePointTrend.windows.find((window) => window.label === '4x')!.p95Regression, false)
assert.equal(r525OnePointTrend.p95RegressionDetected, false)

// A sample dated after nowMs is ignored even if its timestamp falls inside a trend window.
const r525EarlyNow = r523Evidence + 20 * effectMinute
const r525FutureEvent = makeEvent({ offsetMs: effectNow - (r523Evidence + 40 * effectMinute), tool: 'r525_p95', status: 'ok', durationMs: 800 })
const r525NoFutureTrend = buildTaskTrend(r525P95Task, [...r525P95BaselineEvents, r525FutureEvent], [], { nowMs: r525EarlyNow })!
assert.equal(r525NoFutureTrend.windows.find((window) => window.label === '4x')!.calls, 0)
assert.equal(r525NoFutureTrend.p95RegressionDetected, false)

// Pattern recurrence reopens a verified task too.
const r525PatternVerifiedRegression = buildTaskRegression({ ...r523PatternTask, status: 'verified' }, r523PatternTrend, r523Now)
assert.ok(r525PatternVerifiedRegression)
assert.equal(r525PatternVerifiedRegression.patternRecurrence, true)

const r525Reg = (errors: number, calls: number, windowStatus: string, atMs: number) => ({
  ...r523WorseRegression!,
  actor: 'system:effect-watch' as const,
  reason: 'REGRESSED' as const,
  fromStatus: 'resolved' as const,
  errors,
  calls,
  windowStatus,
  at: new Date(atMs).toISOString(),
})
const r525SortTasks = [
  r523Task({ id: 'otk_a', status: 'open', regressed: true, lastRegression: r525Reg(2, 5, 'WORSE', r523Evidence + 70 * effectMinute) }),
  r523Task({ id: 'otk_b', status: 'open', regressed: true, lastRegression: r525Reg(5, 5, 'WORSE', r523Evidence + 40 * effectMinute) }),
  r523Task({ id: 'otk_c', status: 'open', regressed: true, createdAt: new Date(r523Evidence - 30 * effectMinute).toISOString(), lastRegression: r525Reg(9, 10, 'UNCHANGED', r523Evidence + 70 * effectMinute) }),
  r523Task({ id: 'otk_d', status: 'open', createdAt: new Date(r523Evidence - 55 * effectMinute).toISOString() }),
  r523Task({ id: 'otk_e', status: 'accepted', createdAt: new Date(r523Evidence - 90 * effectMinute).toISOString() }),
]
assert.deepEqual(
  sortTasksByRegression(r525SortTasks).map((task) => task.id),
  ['otk_b', 'otk_a', 'otk_d', 'otk_c', 'otk_e'],
  'WORSE with most errors first, then oldest open tasks, then non-open tasks',
)

// Time-zone offsets in stored timestamps are normalized to UTC and sorted by epoch, not by text.
const r525TzDir = await mkdtemp(join(tmpdir(), 'mcp-aio-r525-tz-'))
try {
  const r525TzPath = join(r525TzDir, 'observability-tasks.json')
  const r525TzDate = new Date(Date.now() - 2 * 24 * 60 * 60_000).toISOString().slice(0, 10) // date-audit: allow relative two-day-old timezone fixture
  await writeFile(r525TzPath, JSON.stringify({
    version: 1,
    tasks: [
      { id: 'otk_tz_old', recommendationId: 'r1', status: 'accepted', createdAt: `${r525TzDate}T10:00:00+02:00` },
      { id: 'otk_tz_new', recommendationId: 'r2', status: 'accepted', createdAt: `${r525TzDate}T09:00:00Z` },
    ],
  }))
  const r525TzStore = new ObservabilityTaskStore(r525TzPath)
  const r525TzList = await r525TzStore.list({ operator: true })
  assert.deepEqual(r525TzList.map((task) => task.id), ['otk_tz_new', 'otk_tz_old'], 'UTC 09:00 is newer than UTC 08:00')
  assert.equal(r525TzList[1]!.createdAt, `${r525TzDate}T08:00:00.000Z`)
} finally {
  await rm(r525TzDir, { recursive: true, force: true })
}

// Parallel writes on one task are serialized by the store lock: one verified and one reopen win.
const r525ParallelDir = await mkdtemp(join(tmpdir(), 'mcp-aio-r525-parallel-'))
try {
  const r525ParallelStore = new ObservabilityTaskStore(join(r525ParallelDir, 'observability-tasks.json'))
  const r525Accepted = await r525ParallelStore.accept({
    recommendationId: 'high_error_rate:r525_parallel',
    kind: 'high_error_rate',
    severity: 'high',
    subjectType: 'tool',
    subject: 'r525_parallel',
    group: 'other',
    reason: 'parallel test',
    numbers: { errors: 4, calls: 6 },
    action: 'Fix it',
  }, null, r523Evidence - 10 * effectMinute)
  const r525Resolved = await r525ParallelStore.resolve(
    'high_error_rate:r525_parallel',
    { operator: true },
    { description: 'parallel test', recordedAt: new Date(r523Evidence).toISOString() },
    r523Evidence,
  )
  assert.equal(r525Resolved.ok, true)
  assert.ok(r524Verification)
  const r525VerifiedResults = await Promise.all([
    r525ParallelStore.verifyResolved(r525Accepted.id, r524Verification!, r523Now),
    r525ParallelStore.verifyResolved(r525Accepted.id, r524Verification!, r523Now),
  ])
  assert.equal(r525VerifiedResults.filter((result) => result.ok).length, 1)
  assert.ok(r525P95Regression)
  const r525ReopenResults = await Promise.all([
    r525ParallelStore.reopenResolved(r525Accepted.id, r525P95Regression!, r523Now + 1000),
    r525ParallelStore.reopenResolved(r525Accepted.id, r525P95Regression!, r523Now + 1000),
  ])
  assert.equal(r525ReopenResults.filter((result) => result.ok).length, 1)
  const r525ParallelList = await r525ParallelStore.list({ operator: true })
  assert.equal(r525ParallelList.length, 1)
  assert.equal(r525ParallelList[0]!.status, 'open')
  assert.equal(r525ParallelList[0]!.regressionCount, 1)
  assert.equal(r525ParallelList[0]!.verified, false)
  assert.equal(r525ParallelList[0]!.regressedFrom, 'verified')
  const r525ParallelHistory = r525ParallelList[0]!.history
  assert.equal(r525ParallelHistory.filter((entry) => entry.action === 'verified').length, 1)
  const r525ParallelLast = r525ParallelHistory[r525ParallelHistory.length - 1]!
  assert.equal(r525ParallelLast.action, 'regressed')
  assert.equal(r525ParallelLast.numbers?.p95Regression, true)
  assert.equal(r525ParallelLast.numbers?.p95Ms, 800)
  assert.equal(r525ParallelLast.numbers?.baselineP95Ms, 100)
  const r525RawPersisted = await readFile(r525ParallelList[0] ? join(r525ParallelDir, 'observability-tasks.json') : '', 'utf8')
  assert.ok(r525RawPersisted.includes('"status":"open"'))
  const r525AcceptResults = await Promise.all([
    r525ParallelStore.accept({ recommendationId: 'high_error_rate:r525_same', kind: 'high_error_rate', severity: 'high', subjectType: 'tool', subject: 'r525_same', group: 'other', reason: 'same', numbers: {}, action: 'x' }, null, r523Now),
    r525ParallelStore.accept({ recommendationId: 'high_error_rate:r525_same', kind: 'high_error_rate', severity: 'high', subjectType: 'tool', subject: 'r525_same', group: 'other', reason: 'same', numbers: {}, action: 'x' }, null, r523Now),
  ])
  assert.equal(r525AcceptResults[0]!.id, r525AcceptResults[1]!.id, 'parallel accept of one recommendation creates one task')
} finally {
  await rm(r525ParallelDir, { recursive: true, force: true })
}

// R519 read model sorts lastCallAt by epoch, not by text across time-zone offsets.
const r525TzTools = buildToolObservability(
  [
    makeEvent({ offsetMs: 0, ts: '2026-12-26T13:30:00+02:00', tool: 'r525_tz_a' }),
    makeEvent({ offsetMs: 0, ts: '2026-12-26T11:45:00Z', tool: 'r525_tz_b' }),
  ],
  { nowMs, windowMinutes: 60, name: 'r525_tz', sort: 'lastCallAt', order: 'desc' },
)
assert.deepEqual(r525TzTools.tools.map((row) => row.tool), ['r525_tz_b', 'r525_tz_a'])

// CSV fallback task summary includes verified when only tasks are supplied.
const r525Csv = buildToolObservabilityCsv(csvReport, {
  tasks: [{
    id: 'otk_v', recommendationId: 'r', kind: 'high_error_rate', subject: 'r525_tool', status: 'verified',
    createdAt: new Date(nowMs).toISOString(), updatedAt: new Date(nowMs).toISOString(), ageMinutes: 0,
    evidenceCommit: '', evidenceSha: '', evidenceDescription: '', verified: true,
  }],
})
assert.ok(r525Csv.includes('[task_summary]'))
assert.ok(r525Csv.includes('verified,1'))

// R526: completed 4x window before automatic verification, trigger taxonomy,
// surface pin correlation, queue/SLA, investigation report and OTel events.
const r526Evidence = r523Evidence
const r526Base: TraceEvent[] = [
  makeEvent({ offsetMs: effectNow - (r526Evidence - 5 * effectMinute), tool: 'r526_tool', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r526Evidence - 4 * effectMinute), tool: 'r526_tool', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r526Evidence - 3 * effectMinute), tool: 'r526_tool', status: 'ok' }),
  makeEvent({ offsetMs: effectNow - (r526Evidence - 2 * effectMinute), tool: 'r526_tool', status: 'ok' }),
]
const r526After: TraceEvent[] = [
  makeEvent({ offsetMs: effectNow - (r526Evidence + 40 * effectMinute), tool: 'r526_tool', status: 'ok' }),
]
const r526Task = r523Task({ subject: 'r526_tool', recommendationId: 'high_error_rate:r526_tool', id: 'otk_r526' })
// The 4x window ends at evidence + 7*afterMinutes = evidence + 70 min. At 50 min
// the measured window is IMPROVED, but the complete-window gate stays closed.
const r526Incomplete = buildTaskTrend(r526Task, [...r526Base, ...r526After], [], { nowMs: r526Evidence + 50 * effectMinute })!
assert.equal(r526Incomplete.windows.find((window) => window.label === '4x')!.status, 'IMPROVED')
assert.equal(r526Incomplete.verifiedWindowComplete, false)
assert.equal(r526Incomplete.verificationEligible, false)
assert.equal(buildTaskVerification(r526Task, r526Incomplete, r526Evidence + 50 * effectMinute), null)
const r526Complete = buildTaskTrend(r526Task, [...r526Base, ...r526After], [], { nowMs: r526Evidence + 70 * effectMinute })!
assert.equal(r526Complete.verifiedWindowComplete, true)
assert.equal(r526Complete.verificationEligible, true)
assert.ok(buildTaskVerification(r526Task, r526Complete, r526Evidence + 70 * effectMinute))
// Trigger taxonomy: primary trigger and all matching triggers.
assert.equal(r523WorseRegression!.trigger, 'error_rate')
assert.deepEqual(r523WorseRegression!.triggers, ['error_rate'])
assert.equal(r523PatternRegression!.trigger, 'pattern_recurrence')
assert.deepEqual(r523PatternRegression!.triggers, ['pattern_recurrence'])
assert.equal(r525P95Regression!.trigger, 'p95_latency')
assert.deepEqual(r525P95Regression!.triggers, ['p95_latency'])
const r526MultiTask = r523Task({ subject: 'r526_multi', recommendationId: 'high_error_rate:r526_multi', numbers: { errors: 2, calls: 2 } })
const r526MultiEvents: TraceEvent[] = [
  makeEvent({ offsetMs: effectNow - (r526Evidence - 5 * effectMinute), tool: 'r526_multi', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r526Evidence - 4 * effectMinute), tool: 'r526_multi', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r526Evidence - 3 * effectMinute), tool: 'r526_multi', status: 'ok' }),
  makeEvent({ offsetMs: effectNow - (r526Evidence - 2 * effectMinute), tool: 'r526_multi', status: 'ok' }),
  makeEvent({ offsetMs: effectNow - (r526Evidence + 5 * effectMinute), tool: 'r526_multi', status: 'error' }),
  makeEvent({ offsetMs: effectNow - (r526Evidence + 6 * effectMinute), tool: 'r526_multi', status: 'error' }),
]
const r526MultiTrend = buildTaskTrend(r526MultiTask, r526MultiEvents, [], { nowMs: r523Now })!
assert.deepEqual(r526MultiTrend.regressionWindow!.triggers, ['error_rate'])
// Pattern task uses feedback reports; include both error-rate worsening and recurrence.
const r526PatternRecReports = r523RecurrenceReports
const r526PatternTrigger = buildTaskTrend(r523PatternTask, [], r526PatternRecReports, { nowMs: r523Now })!
assert.ok(r526PatternTrigger.regressionWindow!.triggers.includes('pattern_recurrence'))
assert.equal(buildTaskRegression(r523PatternTask, r526PatternTrigger, r523Now)!.trigger, 'pattern_recurrence')
// SLA aging: ok, at_risk, breached and snoozed.
const r526SlaTask = r523Task({ status: 'open', regressed: true, regressedAt: new Date(r523Evidence).toISOString(), lastRegression: { ...r523WorseRegression!, at: new Date(r523Evidence).toISOString(), actor: 'system:effect-watch', reason: 'REGRESSED', fromStatus: 'resolved', trigger: 'error_rate', triggers: ['error_rate'], surfacePin: null, surfaceChangedSinceAccept: null } })
assert.equal(taskQueueSla(r526SlaTask, r523Evidence + 10 * effectMinute)!.state, 'ok')
assert.equal(taskQueueSla(r526SlaTask, r523Evidence + 46 * effectMinute)!.state, 'at_risk')
const r526Breached = taskQueueSla(r526SlaTask, r523Evidence + 61 * effectMinute)!
assert.equal(r526Breached.state, 'breached')
assert.equal(r526Breached.targetMinutes, 60)
assert.equal(taskQueueSla({ ...r526SlaTask, snoozedUntil: new Date(r523Evidence + 120 * effectMinute).toISOString() }, r523Evidence + 61 * effectMinute)!.state, 'snoozed')
assert.equal(taskQueueSla({ ...r526SlaTask, status: 'verified' }, r523Evidence + 61 * effectMinute), null)
// Investigation report Markdown includes task, windows, history, links and hashes.
const r526Markdown = renderTaskInvestigationMarkdown({
  format: 'mcp-aio-task-investigation-v1', generatedAt: new Date(r523Now).toISOString(),
  task: { ...r526SlaTask, id: 'otk_r526', ageMinutes: 12 },
  trend: r526Complete, windows: r526Complete.windows, history: [{ at: new Date(r523Now).toISOString(), actor: 'operator', action: 'accepted', statusFrom: null, statusTo: 'accepted', detail: 'triage' }],
  proofLinks: [{ label: 'Report', href: '/api/observability/tasks/otk_r526/report' }],
  exportHashes: { algorithm: 'sha256', json: 'a'.repeat(64), markdown: 'b'.repeat(64) },
})
assert.ok(r526Markdown.includes('# Investigation report: task otk_r526'))
assert.ok(r526Markdown.includes('## Measurements and windows'))
assert.ok(r526Markdown.includes('## History'))
assert.ok(r526Markdown.includes('## Proof links'))
assert.ok(r526Markdown.includes('## Export hashes'))
assert.ok(r526Markdown.includes('4x'))
// OTel logs payload for task, effect and regression events.
assert.equal(otelLogsUrl('http://127.0.0.1:4318/v1/traces'), 'http://127.0.0.1:4318/v1/logs')
const r526OtelConfig = { enabled: true, endpoint: 'http://127.0.0.1:4318/v1/traces', serviceName: 'mcp-aio', timeoutMs: 1000 }
for (const [name, action] of [['mcp.observability.task', 'accepted'], ['mcp.observability.effect', 'evaluated'], ['mcp.observability.regression', 'opened']] as const) {
  const payload = buildOtelObservabilityEventPayload({ name, action, taskId: 'otk_r526', status: 'open', verdict: 'WORSE', effectStatus: 'IMPROVED', trigger: 'error_rate', surfaceDigest: 'digest', surfaceChanged: true, calls: 4, errors: 2, atMs: r523Now }, r526OtelConfig)
  const record = payload.resourceLogs[0].scopeLogs[0].logRecords[0]
  assert.ok(String(record.body.stringValue).includes(name))
  const attrs = Object.fromEntries(record.attributes.map((entry: any) => [entry.key, entry.value.stringValue ?? entry.value.boolValue ?? entry.value.intValue]))
  assert.equal(attrs['event.name'], name)
  assert.equal(attrs['mcp.task.id'], 'otk_r526')
  assert.equal(attrs['mcp.observability.trigger'], 'error_rate')
  assert.equal(attrs['mcp.observability.surface_changed'], true)
}
// Store queue controls, surface pin correlation and sanitisation.
const r526Dir = await mkdtemp(join(tmpdir(), 'r526-tasks-'))
try {
  const r526Store = new ObservabilityTaskStore(join(r526Dir, 'observability-tasks.json'))
  const r526Accepted = await r526Store.accept({
    recommendationId: 'high_error_rate:r526_multi', kind: 'high_error_rate', severity: 'high', subjectType: 'tool', subject: 'r526_multi', group: 'other', reason: 'r526', numbers: {}, action: 'Fix it',
    surfacePin: { toolDescriptionsDigest: 'pin-a', skillsDigest: 'skills-a', toolCount: 399, skillCount: 7, capturedAt: new Date(r526Evidence).toISOString() },
  }, 'tok-r526', r526Evidence)
  assert.equal(r526Accepted.acceptedSurfacePin?.toolDescriptionsDigest, 'pin-a')
  const r526Queued = await r526Store.queueUpdate(r526Accepted.id, { ownerId: 'tok-r526', operator: false }, { assignee: 'alice', acknowledge: true, snoozeMinutes: 30 }, r526Evidence + 5 * effectMinute)
  assert.equal(r526Queued.ok, true)
  if (r526Queued.ok) {
    assert.equal(r526Queued.task.assignee, 'alice')
    assert.equal(r526Queued.task.acknowledged, true)
    assert.ok(r526Queued.task.snoozedUntil)
    assert.equal(r526Queued.task.history.slice(-1)[0]!.action, 'assigned+acknowledged+snoozed')
    assert.equal(taskQueueSla({ ...r526Queued.task, status: 'open', regressed: true, regressedAt: new Date(r526Evidence).toISOString() }, r526Evidence + 10 * effectMinute)!.state, 'snoozed')
  }
  const r526WrongOwner = await r526Store.queueUpdate(r526Accepted.id, { ownerId: 'tok-other', operator: false }, { acknowledge: false }, r526Evidence + 6 * effectMinute)
  assert.equal(r526WrongOwner.ok, false)
  await r526Store.resolve('high_error_rate:r526_multi', { ownerId: 'tok-r526', operator: false }, { description: 'fixed' }, r526Evidence + 10 * effectMinute)
  const r526StoreEvents: TraceEvent[] = [
    makeEvent({ offsetMs: effectNow - (r526Evidence - 5 * effectMinute), tool: 'r526_multi', status: 'error' }),
    makeEvent({ offsetMs: effectNow - (r526Evidence - 4 * effectMinute), tool: 'r526_multi', status: 'error' }),
    makeEvent({ offsetMs: effectNow - (r526Evidence - 3 * effectMinute), tool: 'r526_multi', status: 'ok' }),
    makeEvent({ offsetMs: effectNow - (r526Evidence - 2 * effectMinute), tool: 'r526_multi', status: 'ok' }),
    makeEvent({ offsetMs: effectNow - (r526Evidence + 15 * effectMinute), tool: 'r526_multi', status: 'error' }),
    makeEvent({ offsetMs: effectNow - (r526Evidence + 16 * effectMinute), tool: 'r526_multi', status: 'error' }),
  ]
  const r526RegressionInput = buildTaskRegression(
    { ...r526Accepted, status: 'resolved', resolvedAt: new Date(r526Evidence + 10 * effectMinute).toISOString(), evidence: { description: 'fixed', recordedAt: new Date(r526Evidence + 10 * effectMinute).toISOString() } },
    buildTaskTrend({ ...r526Accepted, status: 'resolved', resolvedAt: new Date(r526Evidence + 10 * effectMinute).toISOString(), evidence: { description: 'fixed', recordedAt: new Date(r526Evidence + 10 * effectMinute).toISOString() } }, r526StoreEvents, [], { nowMs: r523Now }),
    r523Now,
  )
  assert.ok(r526RegressionInput)
  const r526Regressed = await r526Store.reopenResolved(r526Accepted.id, {
    ...r526RegressionInput!,
    surfacePin: { toolDescriptionsDigest: 'pin-b', skillsDigest: 'skills-a', toolCount: 399, skillCount: 7, capturedAt: new Date(r523Now).toISOString() },
    surfaceChangedSinceAccept: true,
  }, r523Now)
  assert.equal(r526Regressed.ok, true)
  if (r526Regressed.ok) {
    assert.equal(r526Regressed.task.lastRegression?.trigger, 'error_rate')
    assert.equal(r526Regressed.task.lastRegression?.surfacePin?.toolDescriptionsDigest, 'pin-b')
    assert.equal(r526Regressed.task.lastRegression?.surfaceChangedSinceAccept, true)
    assert.equal(r526Regressed.task.history.slice(-1)[0]!.numbers?.surfaceChanged, true)
  }
  const r526Csv = buildToolObservabilityCsv(csvReport, {
    regressions: [{ taskId: 'otk_r526', recommendationId: 'r', subject: 'r526_tool', reason: 'REGRESSED', at: new Date(r523Now).toISOString(), actor: 'system:effect-watch', measurementId: 'm', trigger: 'p95_latency', triggers: 'p95_latency', surfaceDigest: 'pin-b', surfaceChanged: true, windowLabel: '1x', windowStatus: 'WORSE', calls: 4, errors: 2, patternErrors: '', patternRecurrence: false, link: '/x', detail: 'd', fromStatus: 'resolved' }],
    regressionSummary: { open: 1, verified: 0, fromResolved: 1, oldestTaskId: 'otk_r526', oldestSubject: 'r526_tool', oldestAt: '', worstTaskId: 'otk_r526', worstSubject: 'r526_tool', worstErrorRate: 0.5, worstErrors: 2, worstCalls: 4, triggerCounts: { error_rate: 0, pattern_recurrence: 0, p95_latency: 1 }, queue: { unassigned: 0, acknowledged: 1, snoozed: 0, slaAtRisk: 0, slaBreached: 1 } },
  })
  assert.ok(r526Csv.includes('trigger,triggers,surface_digest,surface_changed'))
  assert.ok(r526Csv.includes('p95_latency'))
  assert.ok(r526Csv.includes('trigger_p95_latency,1'))
  assert.ok(r526Csv.includes('queue_sla_breached,1'))
} finally {
  await rm(r526Dir, { recursive: true, force: true })
}


// R527: team/on-call assignment, SLA breach escalation, snooze reminders,
// event payload/filter and recommendation effectiveness timeline.
{
  const r527Store = new ObservabilityTaskStore(join(r526Dir, 'r527-tasks.json'))
  const r527Access = { ownerId: 'tok-r527', operator: false }
  const r527Accepted = await r527Store.accept({
    recommendationId: 'high_error_rate:r527_tool',
    kind: 'high_error_rate',
    severity: 'high',
    subjectType: 'tool',
    subject: 'r527_tool',
    group: 'other',
    reason: 'r527 escalation test',
    numbers: { errors: 2, calls: 4 },
    action: 'Fix r527_tool',
  }, 'tok-r527', r526Evidence)
  const r527Assigned = await r527Store.queueUpdate(r527Accepted.id, r527Access, {
    assignee: 'alice',
    team: 'platform',
    onCall: 'pager-primary',
    acknowledge: true,
    snoozeMinutes: 30,
  }, r526Evidence + 5 * effectMinute)
  assert.equal(r527Assigned.ok, true)
  if (r527Assigned.ok) {
    assert.equal(r527Assigned.task.team, 'platform')
    assert.equal(r527Assigned.task.onCall, 'pager-primary')
    assert.match(r527Assigned.task.history.slice(-1)[0]!.action, /assigned\+team_assigned\+oncall_assigned\+acknowledged\+snoozed/)
  }
  await r527Store.resolve('high_error_rate:r527_tool', r527Access, { description: 'fixed' }, r526Evidence + 10 * effectMinute)
  const r527Reopened = await r527Store.reopenResolved(r527Accepted.id, {
    measurementId: 'm-r527',
    link: '/api/observability/tasks/' + r527Accepted.id + '/report',
    trigger: 'error_rate',
    triggers: ['error_rate'],
    windowLabel: '1x',
    windowStatus: 'WORSE',
    calls: 4,
    errors: 2,
    originalCount: 2,
    patternErrors: null,
    patternRecurrence: false,
    p95Ms: null,
    baselineP95Ms: null,
    p95Regression: false,
    detail: 'r527 regression',
  }, r526Evidence + 10 * effectMinute)
  assert.equal(r527Reopened.ok, true)
  if (r527Reopened.ok) {
    assert.equal(r527Reopened.task.team, 'platform', 'team survives a new regression cycle')
    assert.equal(r527Reopened.task.onCall, 'pager-primary', 'on-call survives a new regression cycle')
    assert.equal(r527Reopened.task.acknowledged, false, 'new regression cycle starts unacknowledged')
    assert.equal(r527Reopened.task.snoozedUntil, null, 'new regression cycle clears old snooze')
  }
  const r527Snoozed = await r527Store.queueUpdate(r527Accepted.id, r527Access, { snoozeMinutes: 20 }, r526Evidence + 15 * effectMinute)
  assert.equal(r527Snoozed.ok, true)
  const r527Reminded = await r527Store.evaluateSla(r526Evidence + 40 * effectMinute)
  assert.equal(r527Reminded.length, 1, 'expired snooze produces one reminder')
  assert.equal(r527Reminded[0]!.action, 'snooze_reminded')
  assert.equal(r527Reminded[0]!.task.history.slice(-1)[0]!.action, 'reminded')
  assert.ok(r527Reminded[0]!.task.lastReminderAt)
  assert.equal((await r527Store.evaluateSla(r526Evidence + 41 * effectMinute)).length, 0, 'snooze reminder is not repeated')
  const r527Breached = await r527Store.evaluateSla(r526Evidence + 75 * effectMinute)
  assert.equal(r527Breached.length, 1, 'SLA breach is escalated once')
  assert.equal(r527Breached[0]!.action, 'sla_breached')
  const r527BreachHistory = r527Breached[0]!.task.history.slice(-1)[0]!
  assert.equal(r527BreachHistory.action, 'sla_breached')
  assert.equal(r527BreachHistory.numbers?.team, 'platform')
  assert.equal(r527BreachHistory.numbers?.onCall, 'pager-primary')
  assert.ok(r527Breached[0]!.task.slaBreachedAt)
  assert.equal((await r527Store.evaluateSla(r526Evidence + 76 * effectMinute)).length, 0, 'SLA breach is not repeated')
  const r527BadTeam = await r527Store.queueUpdate(r527Accepted.id, { ownerId: 'tok-other', operator: false }, { team: 'other' }, r526Evidence + 77 * effectMinute)
  assert.equal(r527BadTeam.ok, false)

  // Event schema/filter/description for observability.sla.breached.
  const r527EventData = {
    taskId: r527Accepted.id, subject: 'r527_tool', subjectType: 'tool', group: 'other',
    trigger: 'error_rate', regressedAt: new Date(r526Evidence + 10 * effectMinute).toISOString(),
    dueAt: new Date(r526Evidence + 70 * effectMinute).toISOString(), ageMinutes: 65,
    targetMinutes: 60, assignee: 'alice', team: 'platform', onCall: 'pager-primary',
    link: `/api/observability/tasks/${r527Accepted.id}/report`,
  }
  const r527Description = describeEvent('observability.sla.breached', r527EventData)
  assert.ok(r527Description.includes('SLA breached'))
  assert.ok(r527Description.includes('pager-primary'))
  const r527Filter = eventArgumentsFilter('observability.sla.breached', { taskId: r527Accepted.id, trigger: 'error_rate' })
  assert.equal(r527Filter({ id: 'e1', seq: 1, name: 'observability.sla.breached', ts: new Date(r526Evidence).toISOString(), ownerId: 'tok-r527', data: r527EventData, description: r527Description }), true)
  assert.equal(r527Filter({ id: 'e2', seq: 2, name: 'observability.sla.breached', ts: new Date(r526Evidence).toISOString(), ownerId: 'tok-r527', data: { ...r527EventData, trigger: 'p95_latency' }, description: r527Description }), false)

  // Effectiveness timeline from real task records.
  const r527EffNow = Date.UTC(2026, 0, 10, 12, 0, 0)
  const dayMs = 24 * 60 * 60_000
  const r527EffTasks: ObservabilityTask[] = [
    r523Task({
      id: 'otk_eff_1', createdAt: new Date(r527EffNow - 2 * dayMs).toISOString(),
      status: 'verified', verified: true, regressed: false, regressionCount: 0,
      resolvedAt: new Date(r527EffNow - 2 * dayMs + 20 * effectMinute).toISOString(),
      verifiedAt: new Date(r527EffNow - 2 * dayMs + 30 * effectMinute).toISOString(),
    }),
    r523Task({
      id: 'otk_eff_2', createdAt: new Date(r527EffNow - dayMs).toISOString(),
      status: 'open', regressed: true, regressionCount: 1, verified: false,
      resolvedAt: null, verifiedAt: null, dismissedAt: null,
    }),
    r523Task({
      id: 'otk_eff_3', createdAt: new Date(r527EffNow).toISOString(),
      status: 'dismissed', verified: false, regressed: false, regressionCount: 0,
      resolvedAt: null, verifiedAt: null,
    }),
    r523Task({
      id: 'otk_eff_old', createdAt: new Date(r527EffNow - 10 * dayMs).toISOString(),
      status: 'verified', verified: true,
    }),
  ]
  const r527Timeline = buildRecommendationEffectivenessTimeline(r527EffTasks, { nowMs: r527EffNow, days: 3 })
  assert.equal(r527Timeline.days, 3)
  assert.equal(r527Timeline.buckets.length, 3)
  assert.equal(r527Timeline.buckets[0]!.date, '2026-01-08')
  assert.equal(r527Timeline.totals.recommendations, 3, 'out-of-window task is excluded')
  assert.equal(r527Timeline.totals.verified, 1)
  assert.equal(r527Timeline.totals.effective, 1)
  assert.equal(r527Timeline.totals.regressed, 1)
  assert.equal(r527Timeline.totals.dismissed, 1)
  assert.equal(r527Timeline.totals.effectiveRatePct, 33.3)
  assert.equal(r527Timeline.totals.meanResolutionMinutes, 20)
  assert.equal(r527Timeline.totals.meanVerificationMinutes, 30)
  assert.equal(r527Timeline.buckets[0]!.effectiveRatePct, 100)
  assert.equal(r527Timeline.buckets[1]!.regressed, 1)
  assert.equal(r527Timeline.buckets[2]!.dismissed, 1)
  const r527Empty = buildRecommendationEffectivenessTimeline([], { nowMs: r527EffNow, days: 2 })
  assert.equal(r527Empty.totals.recommendations, 0)
  assert.equal(r527Empty.totals.effectiveRatePct, 0)
}


// R528: SLA routing by team/on-call, second-level escalation, daily digest,
// effectiveness by kind/cohorts/alert with CSV/MD export, and event filters.
{
  const r528Dir = await mkdtemp(join(tmpdir(), 'r528-trace-'))
  try {
    const parsedRoutes = parseSlaRoutes(JSON.stringify({
      platform: { level1: 'plat-oncall', level2: 'plat-lead' },
      'pager-primary': { level1: 'pager-oncall', level2: 'pager-lead' },
      default: { level1: 'default-oncall', level2: 'default-lead' },
      'string-route': 'string-oncall',
    }))
    assert.deepEqual(parsedRoutes.platform, { level1: 'plat-oncall', level2: 'plat-lead', channels: [], quietHours: null })
    assert.deepEqual(parsedRoutes['string-route'], { level1: 'string-oncall', level2: 'sla-lead', channels: [], quietHours: null })
    assert.deepEqual(parseSlaRoutes('not-json'), {}, 'invalid route JSON falls back to empty routes')
    const manyRoutes: Record<string, string> = {}
    for (let i = 0; i < 80; i += 1) manyRoutes[`team-${i}`] = `target-${i}`
    assert.equal(Object.keys(parseSlaRoutes(JSON.stringify(manyRoutes))).length, 50, 'route map is capped at 50 entries')
    assert.equal(resolveSlaRoute({ team: 'platform', onCall: 'pager-primary', assignee: 'alice' }, parsedRoutes).routedBy, 'team', 'team route wins')
    const byOnCall = resolveSlaRoute({ team: 'unknown-team', onCall: 'pager-primary' }, parsedRoutes)
    assert.equal(byOnCall.routedBy, 'on-call')
    assert.equal(byOnCall.level1, 'pager-oncall')
    const byDefault = resolveSlaRoute({ team: 'unknown-team', onCall: 'unknown-pager' }, parsedRoutes)
    assert.equal(byDefault.routedBy, 'default')
    assert.equal(byDefault.level2, 'default-lead')
    const byFallback = resolveSlaRoute({ team: 'ops', onCall: null, assignee: 'bob' }, {})
    assert.equal(byFallback.routedBy, 'fallback')
    assert.equal(byFallback.level1, 'ops')
    assert.equal(byFallback.level2, 'sla-lead')

    const r528Store = new ObservabilityTaskStore(join(r528Dir, 'tasks.json'))
    const r528Access = { ownerId: 'tok-r528', operator: false }
    const r528Accepted = await r528Store.accept({
      recommendationId: 'high_error_rate:r528_tool',
      kind: 'high_error_rate',
      severity: 'high',
      subjectType: 'tool',
      subject: 'r528_tool',
      group: 'other',
      reason: 'r528 routing test',
      numbers: { errors: 2, calls: 4 },
      action: 'Fix r528_tool',
    }, 'tok-r528', r526Evidence)
    await r528Store.queueUpdate(r528Accepted.id, r528Access, { assignee: 'alice', team: 'platform', onCall: 'pager-primary' }, r526Evidence + 5 * effectMinute)
    await r528Store.resolve('high_error_rate:r528_tool', r528Access, { description: 'fixed' }, r526Evidence + 10 * effectMinute)
    const r528Reopened = await r528Store.reopenResolved(r528Accepted.id, {
      measurementId: 'm-r528',
      link: '/api/observability/tasks/' + r528Accepted.id + '/report',
      trigger: 'error_rate',
      triggers: ['error_rate'],
      windowLabel: '1x',
      windowStatus: 'WORSE',
      calls: 4,
      errors: 2,
      originalCount: 2,
      patternErrors: null,
      patternRecurrence: false,
      p95Ms: null,
      baselineP95Ms: null,
      p95Regression: false,
      detail: 'r528 regression',
    }, r526Evidence + 10 * effectMinute)
    assert.equal(r528Reopened.ok, true)
    if (r528Reopened.ok) {
      assert.equal(r528Reopened.task.escalationLevel, 0)
      assert.equal(r528Reopened.task.escalationTarget, null)
    }
    const r528Breach = await r528Store.evaluateSla(r526Evidence + 75 * effectMinute, 60, { routes: parsedRoutes, secondLevelMinutes: 30 })
    assert.equal(r528Breach.length, 1)
    assert.equal(r528Breach[0]!.action, 'sla_breached')
    assert.equal(r528Breach[0]!.escalation?.level, 1)
    assert.equal(r528Breach[0]!.escalation?.target, 'plat-oncall')
    assert.equal(r528Breach[0]!.escalation?.routedBy, 'team')
    assert.equal(r528Breach[0]!.task.escalationLevel, 1)
    assert.equal(r528Breach[0]!.task.escalationTarget, 'plat-oncall')
    assert.equal(r528Breach[0]!.task.secondLevelTarget, 'plat-lead')
    assert.equal(r528Breach[0]!.task.secondEscalatedAt, null)
    assert.equal((await r528Store.evaluateSla(r526Evidence + 104 * effectMinute, 60, { routes: parsedRoutes, secondLevelMinutes: 30 })).length, 0, 'second level waits for the configured delay')
    const r528Second = await r528Store.evaluateSla(r526Evidence + 105 * effectMinute, 60, { routes: parsedRoutes, secondLevelMinutes: 30 })
    assert.equal(r528Second.length, 1, 'second-level escalation fires once after the delay')
    assert.equal(r528Second[0]!.action, 'escalated_level2')
    assert.equal(r528Second[0]!.escalation?.level, 2)
    assert.equal(r528Second[0]!.escalation?.target, 'plat-lead')
    assert.equal(r528Second[0]!.task.escalationLevel, 2)
    assert.ok(r528Second[0]!.task.secondEscalatedAt)
    assert.equal(r528Second[0]!.task.history.slice(-1)[0]!.action, 'escalated_level2')
    assert.equal(r528Second[0]!.task.history.slice(-1)[0]!.numbers?.secondLevelTarget, 'plat-lead')
    assert.equal((await r528Store.evaluateSla(r526Evidence + 106 * effectMinute, 60, { routes: parsedRoutes, secondLevelMinutes: 30 })).length, 0, 'second-level escalation is not repeated')
    // Reopen resets level-1 and level-2 escalation state for a fresh cycle.
    await r528Store.resolve('high_error_rate:r528_tool', r528Access, { description: 'fixed again' }, r526Evidence + 110 * effectMinute)
    const r528Cycle2 = await r528Store.reopenResolved(r528Accepted.id, {
      measurementId: 'm-r528-2',
      link: '/api/observability/tasks/' + r528Accepted.id + '/report',
      trigger: 'error_rate',
      triggers: ['error_rate'],
      windowLabel: '1x',
      windowStatus: 'WORSE',
      calls: 4,
      errors: 2,
      originalCount: 2,
      patternErrors: null,
      patternRecurrence: false,
      p95Ms: null,
      baselineP95Ms: null,
      p95Regression: false,
      detail: 'r528 regression 2',
    }, r526Evidence + 115 * effectMinute)
    assert.equal(r528Cycle2.ok, true)
    if (r528Cycle2.ok) {
      assert.equal(r528Cycle2.task.escalationLevel, 0)
      assert.equal(r528Cycle2.task.escalationTarget, null)
      assert.equal(r528Cycle2.task.secondLevelTarget, null)
      assert.equal(r528Cycle2.task.secondEscalatedAt, null)
    }

    // Daily digest groups open regressed tasks by route and counts.
    const r528DigestTasks = (await r528Store.list()).map((task) => ({ ...task, status: 'open' as const, regressed: true, regressedAt: new Date(r526Evidence + 10 * effectMinute).toISOString(), escalationLevel: 2 as const, secondEscalatedAt: new Date(r526Evidence + 100 * effectMinute).toISOString() }))
    const r528Digest = buildSlaDigest(r528DigestTasks, { nowMs: r526Evidence + 120 * effectMinute, targetMinutes: 60, routes: parsedRoutes })
    assert.equal(r528Digest.date, new Date(r526Evidence + 120 * effectMinute).toISOString().slice(0, 10))
    assert.equal(r528Digest.openRegressions, 1)
    assert.equal(r528Digest.breached, 1)
    assert.equal(r528Digest.secondLevel, 1)
    assert.equal(r528Digest.groups.length, 1)
    assert.equal(r528Digest.groups[0]!.team, 'platform')
    assert.equal(r528Digest.groups[0]!.onCall, 'pager-primary')
    assert.equal(r528Digest.groups[0]!.level1Target, 'plat-oncall')
    assert.equal(r528Digest.groups[0]!.level2Target, 'plat-lead')
    assert.equal(r528Digest.groups[0]!.routedBy, 'team')
    assert.equal(r528Digest.groups[0]!.taskIds[0], r528Accepted.id)

    // Event filter/description for the three R528 events.
    const r528EscData = {
      taskId: r528Accepted.id, subject: 'r528_tool', subjectType: 'tool', group: 'other', trigger: 'error_rate',
      level: 2, target: 'plat-lead', escalationTarget: 'plat-oncall', secondLevelTarget: 'plat-lead', routedBy: 'team',
      ageMinutes: 95, secondLevelMinutes: 30, assignee: 'alice', team: 'platform', onCall: 'pager-primary',
      link: `/api/observability/tasks/${r528Accepted.id}/report`,
    }
    const r528EscDesc = describeEvent('observability.sla.escalated', r528EscData)
    assert.ok(r528EscDesc.includes('Second-level SLA escalation'))
    assert.ok(r528EscDesc.includes('plat-lead'))
    const r528EscFilter = eventArgumentsFilter('observability.sla.escalated', { taskId: r528Accepted.id, trigger: 'error_rate' })
    assert.equal(r528EscFilter({ id: 'e528-1', seq: 1, name: 'observability.sla.escalated', ts: new Date(r526Evidence).toISOString(), ownerId: 'tok-r528', data: r528EscData, description: r528EscDesc }), true)
    assert.equal(r528EscFilter({ id: 'e528-2', seq: 2, name: 'observability.sla.escalated', ts: new Date(r526Evidence).toISOString(), ownerId: 'tok-r528', data: { ...r528EscData, trigger: 'p95_latency' }, description: r528EscDesc }), false)
    const r528DiffData = { runId: 'run-1', trigger: 'interval', sourceId: 'src-1', sourceKind: 'url', sourceLabel: 'Cat', baseline: false, added: 1, removed: 1, changed: 1, addedSkills: ['gamma'], removedSkills: ['beta'], changedSkills: ['alpha'] }
    const r528DiffDesc = describeEvent('skills.sync.diff', r528DiffData)
    assert.ok(r528DiffDesc.includes('+1 added'))
    assert.ok(r528DiffDesc.includes('-1 removed'))
    const r528DiffFilter = eventArgumentsFilter('skills.sync.diff', { sourceId: 'src-1', change: 'added' })
    assert.equal(r528DiffFilter({ id: 'e528-3', seq: 3, name: 'skills.sync.diff', ts: new Date(r526Evidence).toISOString(), ownerId: null, data: r528DiffData, description: r528DiffDesc }), true)
    assert.equal(r528DiffFilter({ id: 'e528-4', seq: 4, name: 'skills.sync.diff', ts: new Date(r526Evidence).toISOString(), ownerId: null, data: { ...r528DiffData, added: 0 }, description: r528DiffDesc }), false)
    assert.equal(eventArgumentsFilter('skills.sync.diff', { sourceId: 'other' })({ id: 'e528-5', seq: 5, name: 'skills.sync.diff', ts: new Date(r526Evidence).toISOString(), ownerId: null, data: r528DiffData, description: r528DiffDesc }), false)
    const r528DigestData = {
      date: r528Digest.date, generatedAt: r528Digest.generatedAt, targetMinutes: 60, openRegressions: 1, breached: 1, secondLevel: 1,
      groups: [{ key: r528Digest.groups[0]!.key, team: 'platform', onCall: 'pager-primary', level1Target: 'plat-oncall', level2Target: 'plat-lead', routedBy: 'team', open: 1, breached: 1, atRisk: 0, secondLevel: 1, oldestAgeMinutes: 110 }],
    }
    const r528DigestDesc = describeEvent('observability.sla.digest', r528DigestData)
    assert.ok(r528DigestDesc.includes('Daily SLA digest'))
    const r528DigestFilter = eventArgumentsFilter('observability.sla.digest', { date: r528Digest.date, team: 'platform' })
    assert.equal(r528DigestFilter({ id: 'e528-6', seq: 6, name: 'observability.sla.digest', ts: new Date(r526Evidence).toISOString(), ownerId: null, data: r528DigestData, description: r528DigestDesc }), true)
    assert.equal(r528DigestFilter({ id: 'e528-7', seq: 7, name: 'observability.sla.digest', ts: new Date(r526Evidence).toISOString(), ownerId: null, data: { ...r528DigestData, date: '1999-01-01' }, description: r528DigestDesc }), false)
    assert.equal(eventArgumentsFilter('observability.sla.digest', { team: 'other' })({ id: 'e528-8', seq: 8, name: 'observability.sla.digest', ts: new Date(r526Evidence).toISOString(), ownerId: null, data: r528DigestData, description: r528DigestDesc }), false)

    // Effectiveness by kind, weekly cohorts, sustained-decline alert and exports.
    const r528DayMs = 24 * 60 * 60_000
    const r528BaseNow = Date.UTC(2026, 0, 10, 12, 0, 0)
    const r528BaseTimeline = buildRecommendationEffectivenessTimeline([
      r523Task({
        id: 'otk_r528_eff_1', createdAt: new Date(r528BaseNow - 2 * r528DayMs).toISOString(),
        status: 'verified', verified: true, regressed: false, regressionCount: 0,
        resolvedAt: new Date(r528BaseNow - 2 * r528DayMs + 20 * effectMinute).toISOString(),
        verifiedAt: new Date(r528BaseNow - 2 * r528DayMs + 30 * effectMinute).toISOString(),
      }),
      r523Task({
        id: 'otk_r528_eff_2', createdAt: new Date(r528BaseNow - r528DayMs).toISOString(),
        status: 'open', regressed: true, regressionCount: 1, verified: false,
        resolvedAt: null, verifiedAt: null, dismissedAt: null,
      }),
      r523Task({
        id: 'otk_r528_eff_3', createdAt: new Date(r528BaseNow).toISOString(),
        status: 'dismissed', verified: false, regressed: false, regressionCount: 0,
        resolvedAt: null, verifiedAt: null,
      }),
    ], { nowMs: r528BaseNow, days: 3 })
    assert.equal(r528BaseTimeline.byKind.length, 1)
    assert.equal(r528BaseTimeline.byKind[0]!.kind, 'high_error_rate')
    assert.equal(r528BaseTimeline.byKind[0]!.recommendations, 3)
    assert.equal(r528BaseTimeline.byKind[0]!.effectiveRatePct, 33.3)
    assert.equal(r528BaseTimeline.cohorts.length, 1, 'all three tasks belong to one UTC week')
    assert.equal(r528BaseTimeline.cohorts[0]!.cohort, '2026-01-05')
    assert.equal(r528BaseTimeline.alert.active, false, 'no alert for a short window')
    const r528AlertNow = Date.UTC(2026, 2, 20, 12, 0, 0)
    const r528AlertTasks: ObservabilityTask[] = []
    for (let day = 0; day < 14; day += 1) {
      const createdAt = new Date(r528AlertNow - (13 - day) * r528DayMs).toISOString()
      for (let i = 0; i < 2; i += 1) {
        const isRecent = day >= 7
        r528AlertTasks.push(r523Task({
          id: `otk_alert_${day}_${i}`,
          createdAt,
          resolvedAt: new Date(r528AlertNow - (13 - day) * r528DayMs + 10 * effectMinute).toISOString(),
          verifiedAt: isRecent ? null : new Date(r528AlertNow - (13 - day) * r528DayMs + 20 * effectMinute).toISOString(),
          status: isRecent ? 'resolved' : 'verified',
          verified: !isRecent,
          regressed: false,
          regressionCount: 0,
        }))
      }
    }
    const r528AlertTimeline = buildRecommendationEffectivenessTimeline(r528AlertTasks, { nowMs: r528AlertNow, days: 14 })
    assert.equal(r528AlertTimeline.alert.active, true, 'sustained decline over two full weeks triggers the alert')
    assert.equal(r528AlertTimeline.alert.reason, 'sustained_decline')
    assert.equal(r528AlertTimeline.alert.previousEffectiveRatePct, 100)
    assert.equal(r528AlertTimeline.alert.recentEffectiveRatePct, 0)
    assert.equal(r528AlertTimeline.alert.dropPct, 100)
    assert.equal(r528AlertTimeline.alert.consecutiveDecliningDays, 7)
    assert.ok(r528AlertTimeline.alert.detail.includes('Sustained decline'))
    const r528NoAlertTimeline = buildRecommendationEffectivenessTimeline(r528AlertTasks, { nowMs: r528AlertNow, days: 7 })
    assert.equal(r528NoAlertTimeline.alert.active, false, 'window shorter than 14 days never alerts')
    const r528SparseTimeline = buildRecommendationEffectivenessTimeline(r528AlertTasks.slice(0, 4), { nowMs: r528AlertNow, days: 14 })
    assert.equal(r528SparseTimeline.alert.active, false, 'too few recommendations suppress the alert')
    const r528Csv = renderRecommendationEffectivenessCsv(r528AlertTimeline)
    assert.ok(r528Csv.startsWith('section,key,recommendations,open,resolved,verified,regressed,dismissed,effective'))
    assert.ok(r528Csv.includes('\ntotals,all,'))
    assert.ok(r528Csv.includes('\nalert,sustained_decline,'))
    assert.ok(r528Csv.includes('\nkind,high_error_rate,'))
    assert.ok(r528Csv.includes('\ncohort,2026-03-16,'))
    const r528Md = renderRecommendationEffectivenessMarkdown(r528AlertTimeline)
    assert.ok(r528Md.startsWith('# Recommendation effectiveness'))
    assert.ok(r528Md.includes('## By kind'))
    assert.ok(r528Md.includes('## Cohorts (UTC weeks)'))
    assert.ok(r528Md.includes('## Alert'))
    assert.ok(r528Md.includes('Active: Sustained decline'))
    assert.ok(r528Md.includes('| high_error_rate |'))
  } finally {
    await rm(r528Dir, { recursive: true, force: true })
  }
}

// R529: SLA delivery channels, templates, quiet hours, dedupe, digest MD export,
// osiris feedback loop, effectiveness decline event and feedback cost validation.
{
  const r529Dir = await mkdtemp(join(tmpdir(), 'r529-delivery-'))
  try {
    const parsed = parseSlaRoutes(JSON.stringify({
      platform: {
        level1: 'plat-oncall', level2: 'plat-lead',
        channels: [
          { type: 'webhook', url: 'https://hooks.example.test/sla', template: 'SLA {{taskId}} {{team}} {{unknown}}' },
          { type: 'paging', url: 'https://page.example.test/p', template: 'PAGE {{taskId}} {{target}} {{ageMinutes}}' },
          { type: 'webhook', url: 'https://user:pass@bad.example.test/x' },
          { type: 'webhook', url: 'ftp://bad.example.test/x' },
        ],
        quietHours: { startUtc: 22, endUtc: 6 },
      },
    }))
    assert.equal(parsed.platform!.channels.length, 2, 'credential and non-http channels are dropped')
    assert.equal(parsed.platform!.quietHours!.startUtc, 22)
    assert.equal(parsed.platform!.channels[0]!.template, 'SLA {{taskId}} {{team}} {{unknown}}')
    assert.equal(resolveSlaRoute({ team: 'platform' }, parsed).routeKey, 'platform')
    const quietAt = Date.UTC(2026, 2, 20, 23, 0, 0)
    const quietDay = Date.UTC(2026, 2, 20, 12, 0, 0)
    assert.equal(isSlaQuietHour(parsed.platform!.quietHours, quietAt), true)
    assert.equal(isSlaQuietHour(parsed.platform!.quietHours, quietDay), false)
    const rendered = renderSlaTemplate(parsed.platform!.channels[0]!.template!, {
      event: 'sla_breached', taskId: 'otk_1', team: 'platform', target: 'plat-oncall',
    })
    assert.equal(rendered, 'SLA otk_1 platform ')
    assert.equal(renderSlaTemplate('x {{secret}}', { event: 'sla_breached' }), 'x ')
    const payload = buildSlaDeliveryPayload(parsed.platform!.channels[1]!, 'sla_breached', 'platform', {
      event: 'sla_breached', taskId: 'otk_1', target: 'plat-oncall', ageMinutes: 75,
    }, quietDay)
    assert.ok(payload.text.includes('PAGE otk_1 plat-oncall 75'))
    assert.equal(JSON.parse(payload.body).channel, 'paging')

    const calls: Array<{ url: string; body?: string }> = []
    const delivery = new SlaDeliveryService(join(r529Dir, 'sla-deliveries.json'), {
      ssrf: {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        transport: async (url, _pinned, init) => {
          calls.push({ url: url.toString(), body: init.body })
          return { status: 204, statusText: 'No Content', headers: {}, body: Buffer.alloc(0) }
        },
      },
    })
    const route = parsed.platform!
    const first = await delivery.deliver('platform', route, 'sla_breached', {
      event: 'sla_breached', taskId: 'otk_1', target: 'plat-oncall', ageMinutes: 75,
    }, quietDay)
    assert.equal(first.filter((r) => r.outcome === 'delivered').length, 2, 'webhook and paging both deliver outside quiet hours')
    assert.equal(calls.length, 2)
    const second = await delivery.deliver('platform', route, 'sla_breached', {
      event: 'sla_breached', taskId: 'otk_1', target: 'plat-oncall', ageMinutes: 75,
    }, quietDay)
    assert.equal(second.filter((r) => r.outcome === 'duplicate').length, 2, 'the same escalation is deduplicated')
    assert.equal(calls.length, 2, 'duplicates send no HTTP request')
    const quiet = await delivery.deliver('platform', route, 'escalated_level2', {
      event: 'escalated_level2', taskId: 'otk_2', target: 'plat-lead', ageMinutes: 105,
    }, quietAt)
    assert.equal(quiet.find((r) => r.type === 'webhook')!.outcome, 'suppressed_quiet_hours', 'webhook is suppressed in quiet hours')
    assert.equal(quiet.find((r) => r.type === 'paging')!.outcome, 'delivered', 'paging bypasses quiet hours')
    assert.equal(calls.length, 3)
    const history = await delivery.history()
    assert.ok(history.length >= 5)
    assert.ok(history.every((row) => !row.error || !row.error.includes('hooks.example.test')))
    const blocked = new SlaDeliveryService(join(r529Dir, 'blocked.json'), {
      ssrf: { resolveHost: async () => [{ address: '10.0.0.8', family: 4 }] },
    })
    const blockedRecords = await blocked.deliver('platform', { ...route, quietHours: null, channels: [route.channels[0]!] }, 'sla_digest', { event: 'sla_digest', date: '2026-03-20' }, quietDay)
    assert.equal(blockedRecords[0]!.outcome, 'blocked', 'private target is blocked by SSRF guard')

    const mdDigest = {
      date: '2026-03-20', generatedAt: new Date(quietDay).toISOString(), targetMinutes: 60,
      openRegressions: 1, breached: 1, secondLevel: 1,
      groups: [{ key: 'platform', team: 'platform', onCall: 'pager-primary', level1Target: 'plat-oncall', level2Target: 'plat-lead', routedBy: 'team' as const, open: 1, breached: 1, atRisk: 0, secondLevel: 1, oldestAgeMinutes: 75, taskIds: ['otk_1'] }],
    }
    const md = renderSlaDigestMarkdown(mdDigest)
    assert.ok(md.startsWith('# SLA digest 2026-03-20'))
    assert.ok(md.includes('| Team | On-call |'))
    assert.ok(md.includes('| platform | pager-primary | plat-oncall | plat-lead | team |'))

    // R529 osiris loop: usage, errors, cost and MCP development recommendations.
    const osirisNow = Date.UTC(2026, 2, 20, 12, 0, 0)
    const osirisEvents: TraceEvent[] = []
    for (let i = 0; i < 3; i += 1) {
      osirisEvents.push({
        id: `os-e${i}`, ts: new Date(osirisNow - (i + 1) * 60_000).toISOString(), sessionId: 'os-s', agent: 'osiris-lite',
        kind: 'tool', tool: 'osiris_query', status: 'error', durationMs: 120, tokens: 20_000,
        error: 'Invalid arguments: field query is required', meta: { failure: true },
      })
    }
    osirisEvents.push({
      id: 'os-e9', ts: new Date(osirisNow - 5 * 60_000).toISOString(), sessionId: 'os-s', agent: 'osiris-lite',
      kind: 'tool', tool: 'osiris_query', status: 'ok', durationMs: 80, tokens: 15_000,
    })
    const osirisReports = [{
      id: 'ofb_os', source: 'osiris-lite', receivedAt: new Date(osirisNow).toISOString(), ownerTokenId: null,
      calls: [{ tool: 'osiris_ingest', time: new Date(osirisNow - 2 * 60_000).toISOString(), result: 'error' as const, error: 'Invalid arguments: input is required', durationMs: 30, tokens: 40_000, costUsd: 0.05 }],
    }]
    const osirisModel = buildOsirisFeedbackReadModel(osirisEvents, osirisReports, { nowMs: osirisNow, windowMinutes: 60, costPerMillionTokensUsd: 1 })
    assert.equal(osirisModel.summary.calls, 5)
    assert.equal(osirisModel.summary.errors, 4)
    assert.equal(osirisModel.summary.tokens, 115_000)
    assert.ok(osirisModel.summary.costUsd > 0.1, 'cost combines explicit and estimated token cost')
    assert.equal(osirisModel.tools.find((row) => row.tool === 'osiris_query')!.calls, 4)
    assert.ok(osirisModel.recommendations.some((rec) => rec.kind === 'osiris_error_pattern' && rec.subject === 'osiris_query'))
    assert.ok(osirisModel.recommendations.some((rec) => rec.kind === 'osiris_cost_hotspot'))
    assert.ok(osirisModel.recommendations.every((rec) => rec.action.includes('MCP-AIO')))
    const osirisRecs = buildToolRecommendations(osirisEvents, [], { nowMs: osirisNow, windowMinutes: 60, reports: osirisReports, osirisCostPerMillionTokensUsd: 1 })
    assert.ok(osirisRecs.recommendations.some((rec) => rec.kind === 'osiris_error_pattern'))
    assert.ok(osirisRecs.summary.byKind.osiris_cost_hotspot >= 1)

    const badCost = validateFeedbackReport({ source: 'osiris-lite', calls: [{ tool: 'osiris_query', time: new Date(osirisNow).toISOString(), result: 'ok', costUsd: 1001 }] })
    assert.equal(badCost.ok, false)
    if (!badCost.ok) assert.equal(badCost.code, 'FEEDBACK_INVALID')
    const goodCost = validateFeedbackReport({ source: 'osiris-lite', calls: [{ tool: 'osiris_query', time: new Date(osirisNow).toISOString(), result: 'ok', costUsd: 0.0123 }] })
    assert.equal(goodCost.ok, true)
    if (goodCost.ok) assert.equal(goodCost.report.calls[0]!.costUsd, 0.0123)

    // R529 effectiveness decline event filter and description.
    const declineData = { date: '2026-03-20', reason: 'sustained_decline', recentEffectiveRatePct: 20, previousEffectiveRatePct: 80, dropPct: 60, consecutiveDecliningDays: 5, recentRecommendations: 10, previousRecommendations: 10, detail: 'Sustained decline in recommendation effectiveness.' }
    const declineDesc = describeEvent('observability.effectiveness.decline', declineData)
    assert.ok(declineDesc.includes('Recommendation effectiveness declined'))
    const declineFilter = eventArgumentsFilter('observability.effectiveness.decline', { reason: 'sustained_decline', date: '2026-03-20' })
    assert.equal(declineFilter({ id: 'e529-1', seq: 1, name: 'observability.effectiveness.decline', ts: new Date(osirisNow).toISOString(), ownerId: null, data: declineData, description: declineDesc }), true)
    assert.equal(declineFilter({ id: 'e529-2', seq: 2, name: 'observability.effectiveness.decline', ts: new Date(osirisNow).toISOString(), ownerId: null, data: { ...declineData, date: '1999-01-01' }, description: declineDesc }), false)
  } finally {
    await rm(r529Dir, { recursive: true, force: true })
  }
}

// R530: SLA delivery queue with retry/backoff/dead-letter/manual retry and
// backpressure caps, plus the osiris_* task loop effectiveness metric.
{
  const r530Dir = await mkdtemp(join(tmpdir(), 'r530-queue-'))
  try {
    const routeOf = (urls: string[]) => ({
      level1: 'oncall', level2: 'lead',
      channels: urls.map((url) => ({ type: 'webhook' as const, url })),
      quietHours: null,
    })
    const publicHost = async () => [{ address: '93.184.216.34', family: 4 as const }]
    let clock = Date.UTC(2026, 2, 21, 12, 0, 0)

    // Exponential backoff: 1s then 2s, then delivered; duplicate deduped.
    let mode: 'fail' | 'ok' = 'fail'
    const sends: string[] = []
    const backoff = new SlaDeliveryService(join(r530Dir, 'backoff.json'), {
      ssrf: {
        resolveHost: publicHost,
        transport: async (url, _pinned, init) => {
          sends.push(String(url))
          if (init.body) JSON.parse(String(init.body))
          const status = mode === 'fail' ? 503 : 204
          return { status, statusText: status === 503 ? 'Unavailable' : 'No Content', headers: {}, body: Buffer.alloc(0) }
        },
      },
      retryBaseMs: 1000, retryMaxMs: 8000, maxAttempts: 3, batchLimit: 5,
      now: () => clock,
    })
    const backoffRoute = routeOf(['https://hooks.example.test/backoff'])
    const queued = await backoff.enqueue('platform', backoffRoute, 'sla_breached', { event: 'sla_breached', taskId: 'otk_backoff', ageMinutes: 61 }, clock)
    assert.equal(queued.enqueued.length, 1)
    assert.equal(queued.records.length, 0, 'queueing does not send synchronously')
    assert.equal(sends.length, 0)
    const firstFail = await backoff.processQueue(clock)
    assert.equal(firstFail.length, 1)
    assert.equal(firstFail[0]!.outcome, 'http_error')
    let deb = await backoff.queueStatus()
    assert.equal(deb.counts.queued, 1)
    assert.equal(deb.queued[0]!.attempts, 1)
    assert.equal(Date.parse(deb.queued[0]!.nextAttemptAt), clock + 1000, 'first retry waits one base interval')
    assert.equal(deb.deadLetters.length, 0)
    assert.deepEqual(await backoff.processQueue(clock + 999), [], 'backoff delays the next attempt')
    const secondFail = await backoff.processQueue(clock + 1000)
    assert.equal(secondFail[0]!.outcome, 'http_error')
    deb = await backoff.queueStatus()
    assert.equal(deb.queued[0]!.attempts, 2)
    assert.equal(Date.parse(deb.queued[0]!.nextAttemptAt), clock + 1000 + 2000, 'second retry doubles the delay')
    mode = 'ok'
    assert.deepEqual(await backoff.processQueue(clock + 2999), [])
    const delivered = await backoff.processQueue(clock + 3000)
    assert.equal(delivered[0]!.outcome, 'delivered')
    deb = await backoff.queueStatus()
    assert.equal(deb.counts.queued, 0, 'delivered job leaves the queue')
    assert.equal(deb.deadLetters.length, 0)
    const dupAfter = await backoff.enqueue('platform', backoffRoute, 'sla_breached', { event: 'sla_breached', taskId: 'otk_backoff', ageMinutes: 61 }, clock + 3100)
    assert.equal(dupAfter.records[0]!.outcome, 'duplicate')
    assert.equal(dupAfter.enqueued.length, 0)

    // Exhausted attempts move to dead letters; manual retry resets and delivers.
    mode = 'fail'
    const dead = new SlaDeliveryService(join(r530Dir, 'dead.json'), {
      ssrf: {
        resolveHost: publicHost,
        transport: async () => {
          const status = mode === 'fail' ? 500 : 204
          return { status, statusText: 'x', headers: {}, body: Buffer.alloc(0) }
        },
      },
      retryBaseMs: 1000, maxAttempts: 2, batchLimit: 5,
      now: () => clock,
    })
    const deadRoute = routeOf(['https://hooks.example.test/dead'])
    await dead.enqueue('platform', deadRoute, 'escalated_level2', { event: 'escalated_level2', taskId: 'otk_dead', ageMinutes: 95 }, clock)
    assert.equal((await dead.processQueue(clock))[0]!.outcome, 'http_error')
    const exhausted = await dead.processQueue(clock + 1000)
    assert.equal(exhausted[0]!.outcome, 'http_error')
    let deadStatus = await dead.queueStatus()
    assert.equal(deadStatus.counts.queued, 0)
    assert.equal(deadStatus.counts.deadLetters, 1)
    assert.equal(deadStatus.deadLetters[0]!.attempts, 2)
    assert.equal(typeof deadStatus.deadLetters[0]!.lastError, 'string')
    assert.equal('url' in deadStatus.deadLetters[0]!, false, 'public queue views never expose channel URLs')
    assert.equal(JSON.stringify(deadStatus).includes('hooks.example.test'), false)
    mode = 'ok'
    const retried = await dead.retry(deadStatus.deadLetters[0]!.id, clock + 2000)
    assert.equal(retried.ok, true)
    if (retried.ok) {
      assert.equal(retried.record.outcome, 'delivered')
      assert.equal(retried.job.status, 'delivered')
      assert.equal(retried.job.attempts, 1, 'manual retry resets attempts')
      assert.equal(retried.queue.counts.deadLetters, 0)
    }
    assert.deepEqual(await dead.retry('sla_missing_0001', clock + 2001), { ok: false, code: 'DELIVERY_JOB_NOT_FOUND' })

    // Permanent SSRF block is dead-lettered after one attempt (no retry loop).
    const blocked = new SlaDeliveryService(join(r530Dir, 'blocked.json'), {
      ssrf: { resolveHost: async () => [{ address: '10.0.0.8', family: 4 }] },
      retryBaseMs: 1000, maxAttempts: 5, batchLimit: 5,
      now: () => clock,
    })
    await blocked.enqueue('platform', deadRoute, 'sla_digest', { event: 'sla_digest', date: '2026-03-21' }, clock)
    const blockedRecords = await blocked.processQueue(clock)
    assert.equal(blockedRecords[0]!.outcome, 'blocked')
    const blockedStatus = await blocked.queueStatus()
    assert.equal(blockedStatus.counts.deadLetters, 1)
    assert.equal(blockedStatus.deadLetters[0]!.attempts, 1, 'blocked delivery is permanent')
    assert.equal(blockedStatus.deadLetters[0]!.lastOutcome, 'blocked')

    // Backpressure: active queue caps at maxJobs and batch processing is bounded.
    let batchSends = 0
    const capped = new SlaDeliveryService(join(r530Dir, 'capped.json'), {
      ssrf: {
        resolveHost: publicHost,
        transport: async () => {
          batchSends += 1
          return { status: 204, statusText: 'No Content', headers: {}, body: Buffer.alloc(0) }
        },
      },
      maxJobs: 2, batchLimit: 1, maxAttempts: 3,
      now: () => clock,
    })
    const cappedRoute = routeOf([
      'https://hooks.example.test/c1',
      'https://hooks.example.test/c2',
      'https://hooks.example.test/c3',
    ])
    const cappedEnqueue = await capped.enqueue('platform', cappedRoute, 'sla_breached', { event: 'sla_breached', taskId: 'otk_cap', ageMinutes: 61 }, clock)
    assert.equal(cappedEnqueue.enqueued.length, 2, 'queue accepts only maxJobs')
    assert.equal(cappedEnqueue.records.filter((r) => r.outcome === 'queue_full').length, 1, 'overflow is recorded as queue_full')
    assert.equal((await capped.queueStatus()).counts.queued, 2)
    const batchOne = await capped.processQueue(clock)
    assert.equal(batchOne.length, 1, 'processQueue handles at most batchLimit jobs per call')
    assert.equal(batchSends, 1)
    assert.equal((await capped.queueStatus()).counts.queued, 1)
    const batchTwo = await capped.processQueue(clock)
    assert.equal(batchTwo.length, 1)
    assert.equal((await capped.queueStatus()).counts.queued, 0)

    // osiris task loop metric covers accepted -> evidence -> verification -> regression.
    const loopNow = Date.UTC(2026, 2, 21, 12, 0, 0)
    const baseTask = {
      id: 'otk_1', recommendationId: 'osiris_error_pattern:osiris_query', kind: 'osiris_error_pattern', subject: 'osiris_query',
      severity: 'medium', status: 'accepted', createdAt: new Date(loopNow - 5000).toISOString(),
      updatedAt: new Date(loopNow - 4000).toISOString(), resolvedAt: null, verifiedAt: null, verified: false,
      regressed: false, regressionCount: 0, verifyMeasurementId: null, evidence: null,
    }
    const loopTasks = [
      baseTask,
      { ...baseTask, id: 'otk_2', status: 'resolved', updatedAt: new Date(loopNow - 3000).toISOString(), resolvedAt: new Date(loopNow - 3000).toISOString(), evidence: { description: 'Fixed mapping', commit: 'abc5301', recordedAt: new Date(loopNow - 3000).toISOString() } },
      { ...baseTask, id: 'otk_3', recommendationId: 'osiris_cost_hotspot:osiris_query', kind: 'osiris_cost_hotspot', status: 'verified', updatedAt: new Date(loopNow - 2000).toISOString(), verified: true, verifiedAt: new Date(loopNow - 2000).toISOString(), verifyMeasurementId: 'm1' },
      { ...baseTask, id: 'otk_4', status: 'dismissed', updatedAt: new Date(loopNow - 1000).toISOString() },
      { ...baseTask, id: 'otk_5', recommendationId: 'tool_error_rate:fs_read', kind: 'tool_error_rate', status: 'verified', updatedAt: new Date(loopNow - 500).toISOString(), verified: true },
    ]
    const loop = buildOsirisTaskLoop(loopTasks as never, { nowMs: loopNow })
    assert.equal(loop.format, 'mcp-aio-osiris-task-loop-v1')
    assert.equal(loop.totals.total, 4, 'non-osiris tasks are excluded')
    assert.equal(loop.totals.accepted, 1)
    assert.equal(loop.totals.resolved, 1)
    assert.equal(loop.totals.verified, 1)
    assert.equal(loop.totals.dismissed, 1)
    assert.equal(loop.totals.effective, 1)
    assert.equal(loop.totals.evidenceBacked, 1)
    assert.equal(loop.totals.effectiveRatePct, 25)
    assert.equal(loop.totals.resolutionRatePct, 50)
    assert.equal(loop.byKind.osiris_error_pattern, 3)
    assert.equal(loop.byKind.osiris_cost_hotspot, 1)
    const resolvedRow = loop.tasks.find((row) => row.id === 'otk_2')!
    assert.equal(resolvedRow.evidence!.commit, 'abc5301')
    assert.ok(resolvedRow.link.includes('/api/observability/tasks/otk_2/report'))
    const regressedLoop = buildOsirisTaskLoop([...loopTasks, { ...baseTask, id: 'otk_6', status: 'verified', verified: true, regressed: true }] as never, { nowMs: loopNow })
    assert.equal(regressedLoop.totals.regressed, 1)
    assert.equal(regressedLoop.totals.effective, 1, 'a regressed verification is not effective')
    assert.equal(regressedLoop.totals.effectiveRatePct, 20)
  } finally {
    await rm(r530Dir, { recursive: true, force: true })
  }
}

// R531: SLA queue history/metrics, dead-letter aging/expiry and confirmed bulk
// requeue; osiris stalled task metric; stalled event filter.
{
  const r531Dir = await mkdtemp(join(tmpdir(), 'r531-queue-'))
  try {
    const routeOf = (urls: string[]) => ({
      level1: 'oncall', level2: 'lead',
      channels: urls.map((url) => ({ type: 'webhook' as const, url })),
      quietHours: null,
    })
    const publicHost = async () => [{ address: '93.184.216.34', family: 4 as const }]
    const clock = Date.UTC(2026, 2, 22, 12, 0, 0)
    let mode: 'fail' | 'ok' = 'fail'
    let svcNow = clock
    const svc = new SlaDeliveryService(join(r531Dir, 'metrics.json'), {
      ssrf: {
        resolveHost: publicHost,
        transport: async () => ({
          status: mode === 'ok' ? 204 : 500,
          statusText: mode === 'ok' ? 'No Content' : 'Error',
          headers: {},
          body: Buffer.alloc(0),
        }),
      },
      retryBaseMs: 1000, maxAttempts: 1, batchLimit: 10, maxJobs: 5, deadLetterMaxAgeMs: 10_000,
      now: () => svcNow,
    })
    const route = routeOf(['https://hooks.example.test/r531-a', 'https://hooks.example.test/r531-b'])
    const enq = await svc.enqueue('platform', route, 'sla_breached', { event: 'sla_breached', taskId: 'otk_r531', ageMinutes: 65 }, clock)
    assert.equal(enq.enqueued.length, 2)
    await svc.processQueue(clock)
    let status = await svc.queueStatus()
    assert.equal(status.counts.deadLetters, 2)
    assert.equal(status.metrics.enqueued, 2)
    assert.equal(status.metrics.attempts, 2)
    assert.equal(status.metrics.retries, 0, 'first attempt is not a retry')
    assert.equal(status.metrics.deadLettered, 2)
    assert.ok(status.history.some((entry) => entry.action === 'enqueued'))
    assert.ok(status.history.some((entry) => entry.action === 'dead_letter'))
    assert.equal(status.deadLetterAging.maxAgeMs, 10_000)
    assert.equal(status.deadLetterAging.entries.length, 2)
    assert.equal(status.deadLetters[0]!.ageMs, 0)
    assert.equal(status.deadLetters[0]!.expiresAt, new Date(clock + 10_000).toISOString())
    status = await svc.queueStatus(50)
    assert.equal(status.deadLetterAging.oldestAgeMs, 0)
    // Age advances with the injected clock, and confirmation is required.
    svcNow = clock + 2_500
    const later = await svc.queueStatus(50)
    assert.equal(later.deadLetterAging.oldestAgeMs, 2_500)
    assert.equal(later.deadLetters[0]!.ageMs, 2_500)
    const unconfirmed = await svc.bulkRequeue({}, clock + 2_500)
    assert.deepEqual(unconfirmed, { ok: false, code: 'CONFIRMATION_REQUIRED' })
    mode = 'ok'
    const bulk = await svc.bulkRequeue({ confirm: true }, clock + 2_500)
    assert.equal(bulk.ok, true)
    if (bulk.ok) {
      assert.equal(bulk.requested, 2)
      assert.equal(bulk.requeued, 2)
      assert.equal(bulk.skippedFull, 0)
      assert.equal(bulk.records.length, 2)
      assert.ok(bulk.records.every((record) => record.outcome === 'delivered'))
      assert.equal(bulk.queue.counts.queued, 0)
      assert.equal(bulk.queue.counts.deadLetters, 0)
      assert.equal(bulk.queue.metrics.bulkRequeues, 1)
      assert.equal(bulk.queue.metrics.requeuedJobs, 2)
      assert.equal(bulk.queue.metrics.delivered, 2)
      assert.ok(bulk.queue.history.some((entry) => entry.action === 'requeued'))
    }

    // Automatic expiry: old dead letters are removed and the expiry is recorded once.
    let expNow = clock
    const exp = new SlaDeliveryService(join(r531Dir, 'expire.json'), {
      ssrf: {
        resolveHost: publicHost,
        transport: async () => ({ status: 500, statusText: 'Error', headers: {}, body: Buffer.alloc(0) }),
      },
      maxAttempts: 1, batchLimit: 10, deadLetterMaxAgeMs: 5_000,
      now: () => expNow,
    })
    await exp.enqueue('platform', routeOf(['https://hooks.example.test/expire']), 'sla_digest', { event: 'sla_digest', date: '2026-03-22' }, clock)
    await exp.processQueue(clock)
    const expBefore = await exp.queueStatus(50)
    assert.equal(expBefore.counts.deadLetters, 1)
    assert.equal(expBefore.metrics.expired, 0)
    expNow = clock + 6_000
    const expAfter = await exp.queueStatus(50)
    assert.equal(expAfter.counts.deadLetters, 0, 'dead letters older than deadLetterMaxAgeMs expire automatically')
    assert.equal(expAfter.metrics.expired, 1)
    assert.ok(expAfter.history.some((entry) => entry.action === 'expired'))
    const expAgain = await exp.queueStatus(50)
    assert.equal(expAgain.metrics.expired, 1, 'expiry is counted once and persisted')

    // R533 regression: processQueue persists prune-only changes (expired dead letters).
    let pruneNow = clock
    const pruneSvc = new SlaDeliveryService(join(r531Dir, 'prune.json'), {
      ssrf: {
        resolveHost: publicHost,
        transport: async () => ({ status: 500, statusText: 'Error', headers: {}, body: Buffer.alloc(0) }),
      },
      maxAttempts: 1, batchLimit: 10, deadLetterMaxAgeMs: 5_000,
      now: () => pruneNow,
    })
    await pruneSvc.enqueue('platform', routeOf(['https://hooks.example.test/prune']), 'sla_digest', { event: 'sla_digest', date: '2026-03-22' }, clock)
    await pruneSvc.processQueue(clock)
    pruneNow = clock + 6_000
    assert.deepEqual(await pruneSvc.processQueue(pruneNow), [], 'no due jobs, only expired dead letters')
    const pruneDisk = JSON.parse(await readFile(join(r531Dir, 'prune.json'), 'utf8')) as { deadLetters?: unknown[]; metrics?: { expired?: number } }
    assert.equal(pruneDisk.deadLetters?.length, 0, 'prune-only expiry is written even with no due jobs')
    assert.equal(pruneDisk.metrics?.expired, 1, 'expiry metric is persisted by processQueue')

    // Bulk requeue respects the active queue cap.
    let capMode: 'fail' | 'ok' = 'fail'
    const cap = new SlaDeliveryService(join(r531Dir, 'cap.json'), {
      ssrf: {
        resolveHost: publicHost,
        transport: async () => ({
          status: capMode === 'ok' ? 204 : 500,
          statusText: capMode === 'ok' ? 'No Content' : 'Error',
          headers: {},
          body: Buffer.alloc(0),
        }),
      },
      maxAttempts: 1, batchLimit: 1, maxJobs: 1,
      now: () => clock,
    })
    await cap.enqueue('platform', routeOf(['https://hooks.example.test/cap-a']), 'sla_breached', { event: 'sla_breached', taskId: 'otk_cap531_a' }, clock)
    await cap.processQueue(clock)
    await cap.enqueue('platform', routeOf(['https://hooks.example.test/cap-b']), 'sla_breached', { event: 'sla_breached', taskId: 'otk_cap531_b' }, clock + 500)
    await cap.processQueue(clock + 500)
    const capDead = await cap.queueStatus(50)
    assert.equal(capDead.counts.deadLetters, 2)
    capMode = 'ok'
    const capBulk = await cap.bulkRequeue({ confirm: true }, clock + 2000)
    assert.equal(capBulk.ok, true)
    if (capBulk.ok) {
      assert.equal(capBulk.requested, 2)
      assert.equal(capBulk.requeued, 1)
      assert.equal(capBulk.skippedFull, 1)
      assert.equal(capBulk.queue.counts.deadLetters, 1)
    }

    // osiris stalled metric and event filter.
    const loopNow = Date.UTC(2026, 2, 22, 12, 0, 0)
    const oldAccepted = {
      id: 'otk_stall_1', recommendationId: 'osiris_error_pattern:osiris_query', kind: 'osiris_error_pattern',
      subject: 'osiris_query', severity: 'medium', status: 'accepted',
      createdAt: new Date(loopNow - 30 * 60_000).toISOString(), updatedAt: new Date(loopNow - 29 * 60_000).toISOString(),
      resolvedAt: null, verifiedAt: null, verified: false, regressed: false, regressionCount: 0,
      verifyMeasurementId: null, evidence: null,
    }
    const oldResolved = { ...oldAccepted, id: 'otk_stall_2', status: 'resolved', evidence: { description: 'done', recordedAt: new Date(loopNow - 10 * 60_000).toISOString() } }
    const oldVerified = { ...oldAccepted, id: 'otk_stall_3', status: 'verified', verified: true, verifiedAt: new Date(loopNow - 5 * 60_000).toISOString(), verifyMeasurementId: 'm2' }
    const stalledLoop = buildOsirisTaskLoop([oldAccepted, oldResolved, oldVerified] as never, { nowMs: loopNow, stallMs: 15 * 60_000 })
    assert.equal(stalledLoop.totals.stalled, 2, 'accepted and resolved without verification are stalled; verified is not')
    assert.equal(stalledLoop.totals.total, 3)
    assert.equal(stalledLoop.tasks.find((row) => row.id === 'otk_stall_1')!.stalled, true)
    assert.equal(stalledLoop.tasks.find((row) => row.id === 'otk_stall_1')!.ageMinutes, 30)
    assert.equal(stalledLoop.tasks.find((row) => row.id === 'otk_stall_3')!.stalled, false)
    const stalledData = { taskId: 'otk_stall_1', status: 'accepted', date: '2026-03-22', ageMinutes: 30, thresholdMinutes: 1440 }
    const stalledDesc = describeEvent('observability.osiris.task.stalled', stalledData)
    const stalledFilter = eventArgumentsFilter('observability.osiris.task.stalled', { taskId: 'otk_stall_1', status: 'accepted', date: '2026-03-22' })
    assert.equal(stalledFilter({ id: 'e531-1', seq: 1, name: 'observability.osiris.task.stalled', ts: new Date(loopNow).toISOString(), ownerId: null, data: stalledData, description: stalledDesc }), true)
    assert.equal(stalledFilter({ id: 'e531-2', seq: 2, name: 'observability.osiris.task.stalled', ts: new Date(loopNow).toISOString(), ownerId: null, data: { ...stalledData, taskId: 'otk_other' }, description: stalledDesc }), false)
  } finally {
    await rm(r531Dir, { recursive: true, force: true })
  }
}


// R532: osiris stall escalation events (webhook quiet hours, paging bypass,
// daily reminder dedupe, second-level template), Prometheus/JSON metrics
// export and the signed audit-chain file.
{
  const r532Dir = await mkdtemp(join(tmpdir(), 'r532-escalation-'))
  try {
    const publicHost = async () => [{ address: '93.184.216.34', family: 4 as const }]
    const transport = async () => ({ status: 204, statusText: 'No Content', headers: {}, body: Buffer.alloc(0) })
    const quietAt = Date.UTC(2026, 2, 22, 23, 0, 0) // 23:00 UTC
    const day2 = Date.UTC(2026, 2, 23, 12, 0, 0)
    const route = {
      level1: 'plat-oncall', level2: 'plat-lead',
      channels: [
        { type: 'webhook' as const, url: 'https://hooks.example.test/r532-hook' },
        { type: 'paging' as const, url: 'https://pager.example.test/r532-page' },
      ],
      quietHours: { startUtc: 22, endUtc: 6 },
    }
    const svc = new SlaDeliveryService(join(r532Dir, 'escalation.json'), { ssrf: { resolveHost: publicHost, transport } })
    const initial = await svc.enqueue('platform', route, 'osiris_stalled', {
      event: 'osiris_stalled', taskId: 'otk_r532', subject: 'osiris_query', ageMinutes: 1500, target: 'plat-oncall', team: 'platform', date: '2026-03-22',
    }, quietAt)
    assert.equal(initial.enqueued.length, 1, 'quiet hours suppress the stall webhook but keep paging')
    assert.equal(initial.enqueued[0]!.type, 'paging')
    assert.ok(initial.records.some((record) => record.outcome === 'suppressed_quiet_hours'))
    const storedState = JSON.parse(await readFile(join(r532Dir, 'escalation.json'), 'utf8')) as { queue: Array<{ body: string }> }
    assert.equal(JSON.parse(storedState.queue[0]!.body).event, 'osiris_stalled')
    const reminderData = {
      event: 'osiris_stalled_reminder' as const, taskId: 'otk_r532', subject: 'osiris_query', ageMinutes: 3000, target: 'plat-oncall', date: '2026-03-22',
    }
    const rem1 = await svc.enqueue('platform', route, 'osiris_stalled_reminder', reminderData, day2)
    assert.equal(rem1.enqueued.length, 2, 'first reminder of the day enqueues webhook and paging')
    const remDup = await svc.enqueue('platform', route, 'osiris_stalled_reminder', reminderData, day2)
    assert.equal(remDup.enqueued.length, 0, 'same reminder date is deduplicated')
    assert.ok(remDup.records.some((record) => record.outcome === 'duplicate'))
    const rem2 = await svc.enqueue('platform', route, 'osiris_stalled_reminder', { ...reminderData, date: '2026-03-23' }, day2 + 1200)
    assert.equal(rem2.enqueued.length, 2, 'a new UTC day allows one new reminder')
    const level2Enq = await svc.enqueue('platform', route, 'osiris_stalled_level2', {
      event: 'osiris_stalled_level2', taskId: 'otk_r532', subject: 'osiris_query', ageMinutes: 3100, level: 2, target: 'plat-lead', secondLevelTarget: 'plat-lead', date: '2026-03-23',
    }, day2 + 1500)
    assert.equal(level2Enq.enqueued.length, 2)
    const processed = await svc.processQueue(day2 + 5000, { limit: 20 })
    assert.equal(processed.filter((record) => record.outcome === 'delivered').length, 7, 'every osiris escalation job is delivered through the guarded transport')
    assert.ok(processed.some((record) => record.event === 'osiris_stalled_reminder' && record.outcome === 'delivered'))
    assert.ok(processed.some((record) => record.event === 'osiris_stalled_level2' && record.outcome === 'delivered'))
    const level2Payload = buildSlaDeliveryPayload(route.channels[1]!, 'osiris_stalled_level2', 'platform', {
      event: 'osiris_stalled_level2', taskId: 'otk_r532', subject: 'osiris_query', ageMinutes: 3100, level: 2, target: 'plat-lead', secondLevelTarget: 'plat-lead',
    }, day2)
    assert.ok(level2Payload.text.includes('Level 2 osiris stall escalation'))
    assert.ok(level2Payload.text.includes('plat-lead'))
    assert.equal(JSON.parse(level2Payload.body).title, 'MCP-AIO paging: osiris_stalled_level2')

    // Prometheus/JSON metrics and signed export file chain.
    const status = await svc.queueStatus(20)
    assert.equal(status.metrics.enqueued, 7)
    const prom = renderSlaMetricsContent(status, 'prometheus')
    assert.ok(prom.content.includes('mcp_aio_sla_queue_jobs{state="queued"}'))
    assert.ok(prom.content.includes('mcp_aio_sla_queue_enqueued_total 7'))
    assert.ok(prom.contentType.startsWith('text/plain'))
    const json = renderSlaMetricsContent(status, 'json')
    assert.equal(JSON.parse(json.content).format, 'mcp-aio.sla-queue-metrics')
    assert.equal(JSON.parse(json.content).metrics.enqueued, 7)
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
    const makeStamp = (payload: string) => ({
      algorithm: 'Ed25519' as const,
      keyId: 'r532-test-key',
      publicKeyFingerprint: 'sha256:r532test',
      publicKeyPem,
      signature: cryptoSign(null, Buffer.from(payload, 'utf8'), privateKey).toString('base64'),
      signedAt: '2026-03-22T12:00:00.000Z',
    })
    const zeros = '0'.repeat(64)
    const p1 = slaMetricsSigningPayload({ id: 'slaexp_1', createdAt: '2026-03-22T12:00:00.000Z', format: 'json', contentSha256: json.content ? createHashHex(json.content) : '', prevHash: zeros })
    const first = buildSlaMetricsExport({
      status, format: 'json', id: 'slaexp_1', index: 1, createdAt: '2026-03-22T12:00:00.000Z', prevHash: zeros,
      stamp: makeStamp(p1), filePath: 'sla-metrics-exports/slaexp_1.json',
    })
    assert.equal(verifySlaMetricsExport(first.file).ok, true)
    assert.equal(first.file.chain.entryHash, first.chainEntry.entryHash)
    assert.equal(first.chainEntry.prevHash, zeros)
    const tampered = { ...first.file, content: `${first.file.content}# tampered\n` }
    assert.equal(verifySlaMetricsExport(tampered).ok, false)
    assert.equal(verifySlaMetricsExport(tampered).contentValid, false)
    const promDigest = createHashHex(prom.content)
    const p2 = slaMetricsSigningPayload({ id: 'slaexp_2', createdAt: '2026-03-22T12:01:00.000Z', format: 'prometheus', contentSha256: promDigest, prevHash: first.chainEntry.entryHash })
    const second = buildSlaMetricsExport({
      status, format: 'prometheus', id: 'slaexp_2', index: 2, createdAt: '2026-03-22T12:01:00.000Z', prevHash: first.chainEntry.entryHash,
      stamp: makeStamp(p2), filePath: 'sla-metrics-exports/slaexp_2.json',
    })
    assert.equal(verifySlaMetricsExport(second.file).ok, true)
    assert.equal(second.chainEntry.prevHash, first.chainEntry.entryHash, 'second chain entry links to the first entry hash')
    assert.notEqual(second.chainEntry.entryHash, first.chainEntry.entryHash)
    assert.equal(typeof first.chainEntry.signature, 'string', 'R533 chain entry keeps signature to recompute entryHash')
    const chainOk = verifySlaMetricsChain([first.chainEntry, second.chainEntry])
    assert.equal(chainOk.ok, true)
    assert.equal(chainOk.checked, 2)
    assert.equal(chainOk.trimmedStart, false)
    const brokenPrev = verifySlaMetricsChain([first.chainEntry, { ...second.chainEntry, prevHash: zeros }])
    assert.equal(brokenPrev.ok, false)
    assert.equal(brokenPrev.reason, 'prev_hash_mismatch')
    const brokenHash = verifySlaMetricsChain([first.chainEntry, { ...second.chainEntry, entryHash: 'f'.repeat(64) }])
    assert.equal(brokenHash.ok, false)
    assert.equal(brokenHash.reason, 'entry_hash_mismatch')
    const trimmed = verifySlaMetricsChain([second.chainEntry])
    assert.equal(trimmed.ok, true)
    assert.equal(trimmed.trimmedStart, true)
    assert.equal(trimmed.firstIndex, 2)
    // R534: offline verification of a signed export against a JSON/NDJSON chain.
    const pair = verifySlaExportArtifact(first.file, [first.chainEntry, second.chainEntry])
    assert.equal(pair.ok, true, 'signed export matches its chain entry')
    assert.equal(pair.matchedEntry, true)
    assert.equal(pair.file.signatureValid, true)
    const missing = verifySlaExportArtifact(first.file, [second.chainEntry])
    assert.equal(missing.ok, false)
    assert.ok(missing.errors.includes('chain_entry_missing'))
    const tamperedPair = verifySlaExportArtifact(tampered, [first.chainEntry, second.chainEntry])
    assert.equal(tamperedPair.ok, false)
    assert.equal(tamperedPair.file.contentValid, false)
    const jsonChainFile = parseSlaChainFile(JSON.stringify({ version: 1, entries: [first.chainEntry, second.chainEntry], trimmedStart: false, firstIndex: 1 }))
    assert.equal(jsonChainFile.format, 'json')
    assert.equal(jsonChainFile.entries.length, 2)
    const ndjsonChainFile = parseSlaChainFile(`${JSON.stringify({ kind: 'meta', format: 'ndjson', trimmedStart: true, firstIndex: 2 })}\n${JSON.stringify(second.chainEntry)}\n`)
    assert.equal(ndjsonChainFile.format, 'ndjson')
    assert.equal(ndjsonChainFile.entries.length, 1)
    assert.equal(ndjsonChainFile.trimmedStart, true)
    assert.equal(verifySlaExportArtifact(second.file, ndjsonChainFile.entries).ok, true, 'NDJSON chain export verifies the file')
    // R535: batch CLI helper verifies several exports against one chain in one call.
    const r535Export1 = join(r532Dir, 'slaexp_1.json')
    const r535Export2 = join(r532Dir, 'slaexp_2.json')
    const r535Tampered = join(r532Dir, 'slaexp_bad.json')
    const r535Chain = join(r532Dir, 'chain.json')
    await writeFile(r535Export1, JSON.stringify(first.file))
    await writeFile(r535Export2, JSON.stringify(second.file))
    await writeFile(r535Tampered, JSON.stringify({ ...first.file, content: `${first.file.content} ` }))
    await writeFile(r535Chain, JSON.stringify({ version: 1, entries: [first.chainEntry, second.chainEntry], trimmedStart: false, firstIndex: 1 }))
    const r535BatchOk = verifySlaExportBatchFiles([r535Export1, r535Export2], r535Chain)
    assert.equal(r535BatchOk.ok, true)
    assert.equal(r535BatchOk.total, 2)
    assert.equal(r535BatchOk.passed, 2)
    assert.equal(r535BatchOk.failed, 0)
    assert.equal(r535BatchOk.usageErrors, 0)
    assert.equal(r535BatchOk.chainFormat, 'json')
    assert.ok(r535BatchOk.results.every((row) => row.ok && row.matchedEntry && row.chain?.ok === true))
    const r535BatchFail = verifySlaExportBatchFiles([r535Export1, r535Tampered], r535Chain)
    assert.equal(r535BatchFail.ok, false)
    assert.equal(r535BatchFail.passed, 1)
    assert.equal(r535BatchFail.failed, 1)
    assert.equal(r535BatchFail.usageErrors, 0)
    assert.ok(r535BatchFail.results[1]!.errors.length > 0)
    const r535BatchUsage = verifySlaExportBatchFiles([r535Export1, join(r532Dir, 'missing.json')], r535Chain)
    assert.equal(r535BatchUsage.ok, false)
    assert.equal(r535BatchUsage.passed, 1)
    assert.equal(r535BatchUsage.failed, 0)
    assert.equal(r535BatchUsage.usageErrors, 1)
    const r535BatchBadChain = verifySlaExportBatchFiles([r535Export1], join(r532Dir, 'missing-chain.json'))
    assert.equal(r535BatchBadChain.ok, false)
    assert.equal(typeof r535BatchBadChain.chainError, 'string')
    assert.equal(r535BatchBadChain.usageErrors, 1)
    // R535: CLI multi-file exits 0 all ok, 1 verification failure, 2 usage/read error.
    const r535Tsx = join(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx')
    const r535Cli = (...cliArgs: string[]) => spawnSync(r535Tsx, ['scripts/verify-sla-export.mts', ...cliArgs], { cwd: process.cwd(), encoding: 'utf8' })
    const r535CliOk = r535Cli(r535Export1, r535Export2, '--chain', r535Chain, '--json')
    assert.equal(r535CliOk.status, 0, r535CliOk.stderr)
    const r535CliJson = JSON.parse(r535CliOk.stdout) as { ok: boolean; passed: number; total: number }
    assert.equal(r535CliJson.ok, true)
    assert.equal(r535CliJson.passed, 2)
    const r535CliText = r535Cli(r535Export1, r535Export2, '--chain', r535Chain)
    assert.equal(r535CliText.status, 0, r535CliText.stderr)
    assert.ok(r535CliText.stdout.includes('SUMMARY: 2/2 verified'))
    const r535CliFail = r535Cli(r535Export1, r535Tampered, '--chain', r535Chain, '--json')
    assert.equal(r535CliFail.status, 1)
    const r535CliFailJson = JSON.parse(r535CliFail.stdout) as { ok: boolean; passed: number; failed: number; usageErrors: number }
    assert.equal(r535CliFailJson.ok, false)
    assert.equal(r535CliFailJson.passed, 1)
    assert.equal(r535CliFailJson.failed, 1)
    assert.equal(r535CliFailJson.usageErrors, 0)
    assert.equal(r535Cli().status, 2, 'no export path is a usage error')
    assert.equal(r535Cli(r535Export1, join(r532Dir, 'missing.json'), '--chain', r535Chain).status, 2, 'unreadable export is a usage error')
    // R534: trimming keeps the newest entries and reports the dropped prefix.
    const fakeEntries = Array.from({ length: 205 }, (_, index) => ({
      id: `slaexp_${String(index + 1).padStart(16, '0')}`,
      index: index + 1,
      createdAt: new Date(nowMs - (205 - index) * 60_000).toISOString(),
    }))
    const chainTrim = trimSlaMetricsChain(fakeEntries, nowMs, { maxEntries: 200, maxAgeMs: 365 * 24 * 60 * 60_000 })
    assert.equal(chainTrim.kept.length, 200)
    assert.equal(chainTrim.dropped.length, 5)
    assert.equal(chainTrim.kept[0]!.index, 6)
    assert.equal(chainTrim.trimmed, true)
    const ageTrim = trimSlaMetricsChain([
      { id: 'old', index: 1, createdAt: new Date(nowMs - 200 * 24 * 60 * 60_000).toISOString() },
      { id: 'new', index: 2, createdAt: new Date(nowMs).toISOString() },
    ], nowMs, { maxEntries: 200, maxAgeMs: 90 * 24 * 60 * 60_000 })
    assert.deepEqual(ageTrim.kept.map((entry) => entry.id), ['new'])
    assert.deepEqual(ageTrim.dropped.map((entry) => entry.id), ['old'])
  } finally {
    await rm(r532Dir, { recursive: true, force: true })
  }
}

// R533: recommendation ranking, impact, collapse, dataOnly/severity filters and CSV.
{
  const defaultRecs = buildToolRecommendations(recEvents, recCatalog, { nowMs, windowMinutes: 60, limit: 100 })
  assert.equal(defaultRecs.recommendations.some((rec) => rec.kind === 'never_used'), false, 'never_used is folded by default')
  assert.equal(defaultRecs.filters.expand, null)
  assert.equal(defaultRecs.summary.neverUsed.count, 2)
  assert.equal(defaultRecs.summary.neverUsed.groups.other, 2)
  assert.equal(defaultRecs.summary.neverUsed.tools, undefined, 'tools list only on demand')
  assert.equal(defaultRecs.paging.total, recs.paging.total - 2)
  assert.equal(defaultRecs.filters.dataOnly, false)
  assert.equal(defaultRecs.filters.severity, null)
  const expandedByKind = buildToolRecommendations(recEvents, recCatalog, { nowMs, windowMinutes: 60, kind: 'never_used', limit: 100 })
  assert.equal(expandedByKind.recommendations.length, 2)
  assert.equal(expandedByKind.summary.neverUsed.tools?.length, 2)
  assert.equal(expandedByKind.filters.expand, 'never_used')
  assert.ok(recs.recommendations.every((rec, index) => rec.rank === index + 1), 'ranks are contiguous after filters')
  assert.ok(recs.recommendations.every((rec) => rec.impact >= 0 && rec.impact <= 100))
  for (let i = 1; i < recs.recommendations.length; i += 1) {
    const previous = recs.recommendations[i - 1]!
    const current = recs.recommendations[i]!
    assert.ok(previous.impact >= current.impact, 'sorted by impact desc')
    if (previous.impact === current.impact) {
      const order: Record<string, number> = { high: 0, medium: 1, low: 2 }
      assert.ok(order[previous.severity]! <= order[current.severity]!, 'severity breaks impact ties')
    }
  }
  assert.equal(recs.summary.groups[0]?.group, recs.recommendations[0]?.group)
  assert.ok(recs.summary.groups.every((group, index) => group.rank === index + 1))
  assert.equal(recs.summary.groups.reduce((sum, group) => sum + group.total, 0), recs.paging.total)
  const highOnly = buildToolRecommendations(recEvents, recCatalog, { nowMs, windowMinutes: 60, severity: 'high', limit: 100 })
  assert.ok(highOnly.recommendations.every((rec) => rec.severity === 'high'))
  assert.equal(highOnly.filters.severity, 'high')
  const dataOnly = buildToolRecommendations(recEvents, recCatalog, { nowMs, windowMinutes: 60, dataOnly: true, limit: 100 })
  assert.equal(dataOnly.filters.dataOnly, true)
  assert.equal(dataOnly.recommendations.some((rec) => rec.kind === 'never_used'), false)
  assert.equal(dataOnly.summary.neverUsed.count, 0)
  assert.ok(dataOnly.recommendations.every((rec) => rec.kind !== 'large_schema_low_usage' || Number(rec.numbers.calls ?? 0) > 0))
  assert.equal(dataOnly.recommendations.some((rec) => rec.subject === 'unused_big' && rec.kind === 'large_schema_low_usage'), false)
  const highData = buildToolRecommendations(recEvents, recCatalog, { nowMs, windowMinutes: 60, dataOnly: true, severity: 'high', limit: 100 })
  assert.ok(highData.recommendations.every((rec) => rec.severity === 'high'))
  assert.ok(buildRecommendationsCsv([]).startsWith('rank,id,kind,severity,impact,'))
  const csv = buildRecommendationsCsv(recs.recommendations)
  const lines = csv.trimEnd().split('\n')
  assert.equal(lines.length, recs.recommendations.length + 1)
  assert.ok(lines[1]!.startsWith('1,'), 'CSV keeps the same rank order')
  assert.ok(lines[1]!.includes(recs.recommendations[0]!.kind))
  assert.ok(lines[1]!.includes(`,${recs.recommendations[0]!.impact},`))
  // R534: streamed CSV rows match the buffered CSV byte for byte.
  const half = Math.ceil(recs.recommendations.length / 2)
  assert.equal(RECOMMENDATION_CSV_HEADER + buildRecommendationsCsvRows(recs.recommendations.slice(0, half)) + buildRecommendationsCsvRows(recs.recommendations.slice(half)), csv)
  // R534: skill-sync state retention by age and count.
  const syncNow = nowMs
  const freshRun = { id: 'run-new', trigger: 'manual' as const, startedAt: new Date(syncNow - 60_000).toISOString(), finishedAt: new Date(syncNow - 30_000).toISOString(), durationMs: 30000, fetched: 1, skipped: 0, errors: 0, entries: 1, sources: [], diff: { added: 0, removed: 0, changed: 0 } }
  const oldRun = { ...freshRun, id: 'run-old', startedAt: new Date(syncNow - 40 * 24 * 60 * 60_000).toISOString() }
  const manyRuns = [freshRun, oldRun, ...Array.from({ length: 25 }, (_, i) => ({ ...freshRun, id: `run-${i}`, startedAt: new Date(syncNow - (i + 2) * 60_000).toISOString() }))]
  const syncPruned = pruneSkillSyncRetention(manyRuns, {
    active: { failures: 1, until: new Date(syncNow + 60_000).toISOString(), lastError: 'x' },
    expired: { failures: 2, until: new Date(syncNow - 10 * 24 * 60 * 60_000).toISOString(), lastError: 'y' },
  }, syncNow)
  assert.equal(syncPruned.changed, true)
  assert.equal(syncPruned.runs.length, 20, 'sync runs keep at most 20')
  assert.equal(syncPruned.runs.some((run) => run.id === 'run-old'), false, 'sync runs older than 30 days are dropped')
  assert.deepEqual(Object.keys(syncPruned.backoffs), ['active'])
}

// R534: SLA delivery record/history age retention.
{
  const r534Dir = await mkdtemp(join(tmpdir(), 'r534-delivery-'))
  try {
    const nowIso = new Date().toISOString()
    const oldIso = new Date(Date.now() - 400 * 24 * 60 * 60_000).toISOString()
    const statePath = join(r534Dir, 'sla-deliveries.json')
    const delivery = {
      at: nowIso, event: 'sla_digest', routeKey: 'default', type: 'webhook', urlHash: 'abc', dedupeKey: 'k',
      outcome: 'delivered', httpStatus: 204, error: null, taskId: null, date: nowIso.slice(0, 10),
    }
    await writeFile(statePath, JSON.stringify({
      version: 1,
      deliveries: [{ ...delivery, at: oldIso, dedupeKey: 'old' }, delivery],
      dedupe: {},
      queue: [],
      deadLetters: [],
      history: [
        { at: oldIso, jobId: 'old', action: 'enqueued', event: 'sla_digest', routeKey: 'default', attempts: null, detail: 'old' },
        { at: nowIso, jobId: 'new', action: 'enqueued', event: 'sla_digest', routeKey: 'default', attempts: null, detail: 'new' },
      ],
    }))
    const svc = new SlaDeliveryService(statePath, { now: () => Date.now() })
    const keptDeliveries = await svc.history()
    assert.equal(keptDeliveries.length, 1, 'delivery records older than 365 days are pruned')
    assert.equal(keptDeliveries[0]!.dedupeKey, 'k')
    const status = await svc.queueStatus(20)
    assert.equal(status.history.length, 1, 'queue history older than 365 days is pruned')
    assert.equal(status.history[0]!.jobId, 'new')
  } finally {
    await rm(r534Dir, { recursive: true, force: true })
  }
}

// R535: stable recommendation cursor, >100 pages and task retention.
{
  // Cursor parse validation and frozen snapshot across event inflow.
  assert.equal(parseRecommendationCursor('not-a-cursor').ok, false)
  const r535RankBase = { impact: 50, severity: 'high' as const, kind: 'high_error_rate' as const, subject: 'tool_a', id: 'high_error_rate:tool_a', numbers: { calls: 3 } }
  assert.ok(compareRecommendations(r535RankBase, { ...r535RankBase, subject: 'tool_b', id: 'high_error_rate:tool_b' }) < 0)
  assert.ok(compareRecommendations(r535RankBase, { ...r535RankBase, severity: 'low', id: 'high_error_rate:tool_a:low' }) < 0, 'high severity ranks before low on equal impact')
  assert.ok(compareRecommendations(r535RankBase, { ...r535RankBase, kind: 'never_used', id: 'never_used:tool_a' }) < 0, 'higher impact kind ranks before never_used')
  assert.ok(compareRecommendations(r535RankBase, { ...r535RankBase, numbers: { calls: 1 }, id: 'high_error_rate:tool_a:lowcalls' }) < 0, 'more calls rank first on equal impact and severity')
  const r535Base = { nowMs, windowMinutes: 60, limit: 2, expand: 'never_used' as const }
  const r535First = buildToolRecommendations(recEvents, recCatalog, r535Base)
  assert.ok(r535First.paging.nextCursor, 'first page exposes a cursor')
  const r535Parsed = parseRecommendationCursor(r535First.paging.nextCursor!)
  assert.equal(r535Parsed.ok, true)
  if (r535Parsed.ok) {
    assert.equal(r535Parsed.cursor.asOf, nowMs, 'cursor stores the snapshot timestamp')
    assert.equal(r535Parsed.cursor.v, 3)
    assert.equal(r535Parsed.cursor.filtersHash, recommendationFilterContext(r535Base).hash)
  }
  const r535Snapshot = buildToolRecommendations(recEvents, recCatalog, { ...r535Base, limit: 100 })
  const r535SnapshotIds = r535Snapshot.recommendations.map((rec) => rec.id)
  const r535InflowEvents: TraceEvent[] = [...recEvents]
  for (let i = 0; i < 6; i += 1) {
    r535InflowEvents.push(makeEvent({
      offsetMs: -30_000 - i * 1000,
      tool: 'fs_read',
      status: 'error',
      error: 'Invalid arguments: required field path is missing',
      durationMs: 900,
    }))
  }
  const r535Collected = r535First.recommendations.map((rec) => rec.id)
  let r535Cursor: string | null = r535First.paging.nextCursor
  let r535Guard = 0
  while (r535Cursor) {
    r535Guard += 1
    assert.ok(r535Guard < 100, 'cursor chain terminates')
    const page = buildToolRecommendations(r535InflowEvents, recCatalog, { ...r535Base, nowMs: nowMs + 120_000, after: r535Cursor })
    assert.equal(page.generatedAt, new Date(nowMs).toISOString(), 'cursor keeps the original snapshot time')
    assert.equal(page.filters.after, r535Cursor)
    assert.equal(page.paging.after, r535Cursor)
    for (const rec of page.recommendations) r535Collected.push(rec.id)
    r535Cursor = page.paging.nextCursor
  }
  assert.deepEqual(r535Collected, r535SnapshotIds, 'cursor pages are stable under event inflow: no duplicates or skips')
  assert.equal(new Set(r535Collected).size, r535Collected.length)
  const r535Fresh = buildToolRecommendations(r535InflowEvents, recCatalog, { ...r535Base, nowMs: nowMs + 120_000, limit: 100 })
  assert.equal(r535Fresh.generatedAt, new Date(nowMs + 120_000).toISOString())
  // A large recommendation set pages through the 100-row builder limit with cursors.
  const r535ManyEvents: TraceEvent[] = []
  const r535ManyCatalog = []
  for (let i = 0; i < 130; i += 1) {
    const tool = `r535_tool_${String(i).padStart(3, '0')}`
    r535ManyCatalog.push({ tool, group: 'other', schemaBytes: 100 })
    for (let j = 0; j < 9; j += 1) {
      r535ManyEvents.push(makeEvent({
        offsetMs: 60_000 + i * 100 + j * 1000,
        tool,
        status: j < 8 ? 'error' : 'ok',
        error: j < 8 ? 'Invalid arguments: required field path is missing' : undefined,
      }))
    }
  }
  const r535ManyFirst = buildToolRecommendations(r535ManyEvents, r535ManyCatalog, { nowMs, windowMinutes: 60, limit: 100 })
  assert.ok(r535ManyFirst.paging.total > 100, 'fixture yields more than 100 recommendations')
  assert.equal(r535ManyFirst.recommendations.length, 100)
  const r535ManyIds = r535ManyFirst.recommendations.map((rec) => rec.id)
  let r535ManyCursor = r535ManyFirst.paging.nextCursor
  while (r535ManyCursor) {
    const page = buildToolRecommendations(r535ManyEvents, r535ManyCatalog, { nowMs, windowMinutes: 60, limit: 100, after: r535ManyCursor })
    for (const rec of page.recommendations) r535ManyIds.push(rec.id)
    r535ManyCursor = page.paging.nextCursor
  }
  assert.equal(r535ManyIds.length, r535ManyFirst.paging.total)
  assert.equal(new Set(r535ManyIds).size, r535ManyFirst.paging.total, 'large cursor stream has no duplicates')
  // Task age/count retention keeps complete tasks and metadata persisted.
  const r535TaskDay = 24 * 60 * 60_000
  const r535RealNow = Date.now()
  const r535TaskDir = await mkdtemp(join(tmpdir(), 'mcp-aio-r535-tasks-'))
  try {
    const r535Store = new ObservabilityTaskStore(join(r535TaskDir, 'observability-tasks.json'))
    await r535Store.init()
    const r535Input = {
      recommendationId: 'high_error_rate:r535_tool', kind: 'high_error_rate', severity: 'high', subjectType: 'tool', subject: 'r535_tool', group: 'other',
      reason: 'Error rate high', numbers: { calls: 9, errors: 8 }, action: 'Fix tool.',
    }
    const r535Aged = await r535Store.accept(r535Input, 'tok-a', r535RealNow - 170 * r535TaskDay)
    const r535FreshTask = await r535Store.accept({ ...r535Input, recommendationId: 'high_error_rate:r535_tool_2' }, 'tok-a', r535RealNow - 1000)
    const r535Pruned = await r535Store.prune(r535RealNow + 20 * r535TaskDay)
    assert.equal(r535Pruned.trimmed, true)
    assert.equal(r535Pruned.dropped, 1)
    const r535StoredRaw = JSON.parse(await readFile(join(r535TaskDir, 'observability-tasks.json'), 'utf8')) as { version: number; tasks: ObservabilityTask[]; trimmedStart?: boolean; trimmedAt?: string }
    assert.equal(r535StoredRaw.version, 1)
    assert.equal(r535StoredRaw.tasks.length, 1)
    assert.equal(r535StoredRaw.tasks[0]!.id, r535FreshTask.id)
    assert.notEqual(r535StoredRaw.tasks[0]!.id, r535Aged.id)
    assert.equal(r535StoredRaw.trimmedStart, true)
    assert.equal(typeof r535StoredRaw.trimmedAt, 'string')
    assert.deepEqual(r535StoredRaw.tasks[0]!.numbers, r535FreshTask.numbers)
    assert.equal(r535StoredRaw.tasks[0]!.reason, r535FreshTask.reason)
    assert.equal(r535StoredRaw.tasks[0]!.action, r535FreshTask.action)
    assert.equal(r535StoredRaw.tasks[0]!.ownerTokenId, 'tok-a')
    assert.equal(typeof r535StoredRaw.tasks[0]!.createdAt, 'string')
    // Repeated prune is a no-op but keeps persisted metadata; pure prune enforces entry cap.
    const r535PruneAgain = await r535Store.prune(r535RealNow + 20 * r535TaskDay)
    assert.equal(r535PruneAgain.dropped, 0)
    const r535StoredAgain = JSON.parse(await readFile(join(r535TaskDir, 'observability-tasks.json'), 'utf8')) as { trimmedStart?: boolean; trimmedAt?: string; tasks: ObservabilityTask[] }
    assert.equal(r535StoredAgain.trimmedStart, true)
    assert.equal(typeof r535StoredAgain.trimmedAt, 'string')
    assert.equal(r535StoredAgain.tasks.length, 1)
    const r535ManyTasks: ObservabilityTask[] = Array.from({ length: TASK_MAX_STORED + 5 }, (_, index) => ({
      ...r535FreshTask,
      id: `otk_r535_${index}`,
      createdAt: new Date(r535RealNow - index * 1000).toISOString(),
      updatedAt: new Date(r535RealNow - index * 1000).toISOString(),
    }))
    const r535Capped = pruneObservabilityTasks(r535ManyTasks, r535RealNow)
    assert.equal(r535Capped.kept.length, TASK_MAX_STORED)
    assert.equal(r535Capped.dropped, 5)
    assert.equal(r535Capped.trimmed, true)
    assert.equal(r535Capped.kept[0]!.id, 'otk_r535_0', 'newest tasks are kept in original order')
    assert.deepEqual(r535Capped.kept[0]!.numbers, r535FreshTask.numbers)
    assert.equal(r535Capped.kept[0]!.action, r535FreshTask.action)
  } finally {
    await rm(r535TaskDir, { recursive: true, force: true })
  }
}

// R536: cursor context binding, directory verifier CLI/report, and task archive.
{
  // Cursor context binds filters and window; mismatched after and old versions are rejected.
  const r536Base = { nowMs, windowMinutes: 60, limit: 2, expand: 'never_used' as const }
  const r536First = buildToolRecommendations(recEvents, recCatalog, r536Base)
  const r536Token = r536First.paging.nextCursor
  assert.ok(r536Token, 'R536 fixture returns a cursor')
  const r536Parsed = parseRecommendationCursor(r536Token!)
  assert.equal(r536Parsed.ok, true)
  if (r536Parsed.ok) {
    assert.equal(r536Parsed.cursor.v, 3)
    assert.equal(r536Parsed.cursor.limit, 2)
    assert.equal(r536Parsed.cursor.offset, 0)
    assert.equal(r536Parsed.cursor.asOf, nowMs)
    assert.equal(r536Parsed.cursor.filtersHash, recommendationFilterContext(r536Base).hash)
  }
  const r536ContextError = (options: Record<string, unknown>): boolean => {
    try {
      buildToolRecommendations(recEvents, recCatalog, { ...r536Base, ...options, after: r536Token } as never)
      return false
    } catch (error) {
      return (error as { code?: string }).code === 'INVALID_RECOMMENDATION_CURSOR_CONTEXT'
    }
  }
  assert.equal(r536ContextError({ name: 'fs_read' }), true, 'name filter change rejects cursor')
  assert.equal(r536ContextError({ group: 'filesystem' }), true, 'group filter change rejects cursor')
  assert.equal(r536ContextError({ kind: 'high_error_rate' }), true, 'kind filter change rejects cursor')
  assert.equal(r536ContextError({ severity: 'high' }), true, 'severity filter change rejects cursor')
  assert.equal(r536ContextError({ dataOnly: true }), true, 'dataOnly filter change rejects cursor')
  assert.equal(r536ContextError({ windowMinutes: 120 }), true, 'window change rejects cursor')
  assert.equal(r536ContextError({ afterMinutes: 30 }), true, 'effect window change rejects cursor')
  assert.equal(r536ContextError({}), false, 'same filter context accepts cursor')
  const r536Key = ['50', '1', '3', '0', 'tool_a', 'high_error_rate:tool_a']
  const r536OldV1 = Buffer.from(JSON.stringify({ v: 1, asOf: nowMs, key: r536Key }), 'utf8').toString('base64url')
  const r536OldParsed = parseRecommendationCursor(r536OldV1)
  assert.equal(r536OldParsed.ok, false)
  if (!r536OldParsed.ok) assert.equal(r536OldParsed.error, 'invalid_cursor_version')
  const r536Future = Buffer.from(JSON.stringify({ v: 99, asOf: nowMs, filtersHash: recommendationFilterContext(r536Base).hash, key: r536Key }), 'utf8').toString('base64url')
  const r536FutureParsed = parseRecommendationCursor(r536Future)
  assert.equal(r536FutureParsed.ok, false)
  if (!r536FutureParsed.ok) assert.equal(r536FutureParsed.error, 'invalid_cursor_version')
  const r536MissingHash = Buffer.from(JSON.stringify({ v: 2, asOf: nowMs, key: r536Key }), 'utf8').toString('base64url')
  assert.equal(parseRecommendationCursor(r536MissingHash).ok, false, 'v2 token without filtersHash is rejected')
  // R537: v3 binds limit/offset unless allowPageSizeChange is explicit; legacy v2 upgrades on the next page.
  assert.equal(r536ContextError({ limit: 3 }), true, 'v3 page-size change without opt-in is rejected')
  assert.equal(r536ContextError({ allowPageSizeChange: true, limit: 3 }), false, 'explicit allowPageSizeChange accepts a new page size')
  const r537AllowPage = buildToolRecommendations(recEvents, recCatalog, { ...r536Base, limit: 3, allowPageSizeChange: true, after: r536Token } as never)
  assert.ok(r537AllowPage.recommendations.length <= 3)
  const r537AllowCursor = parseRecommendationCursor(r537AllowPage.paging.nextCursor!)
  assert.equal(r537AllowCursor.ok, true)
  if (r537AllowCursor.ok) {
    assert.equal(r537AllowCursor.cursor.v, 3)
    assert.equal(r537AllowCursor.cursor.limit, 3, 'upgraded cursor records the new page size')
    assert.equal(r537AllowCursor.cursor.asOf, nowMs)
  }
  const r537LegacyKey = r536Parsed.ok ? r536Parsed.cursor.key : r536Key
  const r537LegacyV2 = Buffer.from(JSON.stringify({
    v: 2,
    asOf: nowMs,
    filtersHash: recommendationFilterContext(r536Base, { legacy: true }).hash,
    key: r537LegacyKey,
  }), 'utf8').toString('base64url')
  const r537LegacyParsed = parseRecommendationCursor(r537LegacyV2)
  assert.equal(r537LegacyParsed.ok, true, 'legacy v2 cursor still parses')
  if (r537LegacyParsed.ok) assert.equal(r537LegacyParsed.cursor.v, 2)
  const r537LegacyPage = buildToolRecommendations(recEvents, recCatalog, { ...r536Base, after: r537LegacyV2 } as never)
  assert.equal(r537LegacyPage.filters.after, r537LegacyV2)
  const r537LegacyNext = parseRecommendationCursor(r537LegacyPage.paging.nextCursor!)
  assert.equal(r537LegacyNext.ok, true)
  if (r537LegacyNext.ok) assert.equal(r537LegacyNext.cursor.v, 3, 'legacy v2 cursor is upgraded to v3 on the next page')
  const r537LegacyMismatch = (() => {
    try {
      buildToolRecommendations(recEvents, recCatalog, { ...r536Base, name: 'fs_read', after: r537LegacyV2 } as never)
      return false
    } catch (error) {
      return (error as { code?: string }).code === 'INVALID_RECOMMENDATION_CURSOR_CONTEXT'
    }
  })()
  assert.equal(r537LegacyMismatch, true, 'legacy v2 cursor still checks filters')
  const r537BadPaging = Buffer.from(JSON.stringify({
    v: 3, asOf: nowMs, filtersHash: recommendationFilterContext(r536Base).hash, limit: 0, offset: 0, key: r536Key,
  }), 'utf8').toString('base64url')
  const r537BadPagingParsed = parseRecommendationCursor(r537BadPaging)
  assert.equal(r537BadPagingParsed.ok, false)
  if (!r537BadPagingParsed.ok) assert.equal(r537BadPagingParsed.error, 'invalid_cursor_paging')

  // R536: directory batch verifier and CLI artifact.
  const r536Dir = await mkdtemp(join(tmpdir(), 'mcp-aio-r536-verify-'))
  try {
    const r536ExpDir = join(r536Dir, 'exports')
    await mkdir(r536ExpDir)
    const r536ChainFile = join(r536Dir, 'chain.json')
    const r536Status = await new SlaDeliveryService(join(r536Dir, 'sla-deliveries.json')).queueStatus(20)
    const r536JsonContent = renderSlaMetricsContent(r536Status, 'json').content
    const r536PromContent = renderSlaMetricsContent(r536Status, 'prometheus').content
    const r536Keys = generateKeyPairSync('ed25519')
    const r536Pem = r536Keys.publicKey.export({ type: 'spki', format: 'pem' }).toString()
    const r536Stamp = (payload: string) => ({
      algorithm: 'Ed25519' as const,
      keyId: 'r536-test-key',
      publicKeyFingerprint: 'sha256:r536test',
      publicKeyPem: r536Pem,
      signature: cryptoSign(null, Buffer.from(payload, 'utf8'), r536Keys.privateKey).toString('base64'),
      signedAt: '2026-12-26T12:00:00.000Z',
    })
    const r536Zeros = '0'.repeat(64)
    const r536Id1 = `slaexp_${'a'.repeat(16)}`
    const r536Id2 = `slaexp_${'b'.repeat(16)}`
    const r536Payload1 = slaMetricsSigningPayload({ id: r536Id1, createdAt: '2026-12-26T12:00:00.000Z', format: 'json', contentSha256: createHashHex(r536JsonContent), prevHash: r536Zeros })
    const r536First = buildSlaMetricsExport({
      status: r536Status, format: 'json', id: r536Id1, index: 1, createdAt: '2026-12-26T12:00:00.000Z', prevHash: r536Zeros,
      stamp: r536Stamp(r536Payload1), filePath: `sla-metrics-exports/${r536Id1}.json`,
    })
    const r536Payload2 = slaMetricsSigningPayload({ id: r536Id2, createdAt: '2026-12-26T12:01:00.000Z', format: 'prometheus', contentSha256: createHashHex(r536PromContent), prevHash: r536First.chainEntry.entryHash })
    const r536Second = buildSlaMetricsExport({
      status: r536Status, format: 'prometheus', id: r536Id2, index: 2, createdAt: '2026-12-26T12:01:00.000Z', prevHash: r536First.chainEntry.entryHash,
      stamp: r536Stamp(r536Payload2), filePath: `sla-metrics-exports/${r536Id2}.json`,
    })
    const r536Export1 = join(r536ExpDir, `${r536First.file.id}.json`)
    const r536Export2 = join(r536ExpDir, `${r536Second.file.id}.json`)
    await writeFile(r536Export1, JSON.stringify(r536First.file))
    await writeFile(r536Export2, JSON.stringify(r536Second.file))
    await writeFile(join(r536ExpDir, 'notes.txt'), 'ignored')
    await writeFile(r536ChainFile, JSON.stringify({ version: 1, entries: [r536First.chainEntry, r536Second.chainEntry], trimmedStart: false, firstIndex: 1 }))
    const r536DirResult = verifySlaExportDirectory(r536ExpDir, r536ChainFile)
    assert.equal(r536DirResult.ok, true)
    assert.equal(r536DirResult.mode, 'dir')
    assert.equal(r536DirResult.scannedFiles, 2)
    assert.equal(r536DirResult.passed, 2)
    assert.equal(r536DirResult.failed, 0)
    const r536DirEmpty = await mkdtemp(join(tmpdir(), 'mcp-aio-r536-empty-'))
    try {
      const r536EmptyResult = verifySlaExportDirectory(r536DirEmpty, r536ChainFile)
      assert.equal(r536EmptyResult.ok, false)
      assert.equal(r536EmptyResult.usageErrors, 1)
      assert.equal(r536EmptyResult.error, 'directory_empty')
    } finally {
      await rm(r536DirEmpty, { recursive: true, force: true })
    }
    const r536MissingResult = verifySlaExportDirectory(join(r536Dir, 'missing-dir'), r536ChainFile)
    assert.equal(r536MissingResult.usageErrors, 1)
    assert.ok(r536MissingResult.error?.startsWith('directory_unreadable'))
    const r536Tsx = join(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx')
    const r536Cli = (...cliArgs: string[]) => spawnSync(r536Tsx, ['scripts/verify-sla-export.mts', ...cliArgs], { cwd: process.cwd(), encoding: 'utf8' })
    const r536CliOk = r536Cli('--dir', r536ExpDir, '--chain', r536ChainFile)
    assert.equal(r536CliOk.status, 0, r536CliOk.stderr)
    assert.ok(r536CliOk.stdout.includes('SUMMARY: 2/2 verified'))
    assert.ok(r536CliOk.stdout.includes('VERIFIED'))
    const r536ReportPath = join(r536ExpDir, 'sla-export-verification-report.json')
    const r536Report = JSON.parse(await readFile(r536ReportPath, 'utf8')) as { mode: string; ok: boolean; passed: number; total: number; scannedFiles: number; results: unknown[] }
    assert.equal(r536Report.mode, 'dir')
    assert.equal(r536Report.ok, true)
    assert.equal(r536Report.total, 2)
    assert.equal(r536Report.passed, 2)
    assert.equal(r536Report.scannedFiles, 2)
    assert.equal(r536Report.results.length, 2)
    const r536CustomReport = join(r536Dir, 'custom-report.json')
    const r536CliJson = r536Cli('--dir', r536ExpDir, '--chain', r536ChainFile, '--json', '--report', r536CustomReport)
    assert.equal(r536CliJson.status, 0, r536CliJson.stderr)
    const r536CliJsonReport = JSON.parse(r536CliJson.stdout) as { mode: string; ok: boolean; reportFile: string; passed: number }
    assert.equal(r536CliJsonReport.mode, 'dir')
    assert.equal(r536CliJsonReport.ok, true)
    assert.equal(r536CliJsonReport.reportFile, r536CustomReport)
    assert.equal(r536CliJsonReport.passed, 2)
    const r536CustomRead = JSON.parse(await readFile(r536CustomReport, 'utf8')) as { mode: string; total: number }
    assert.equal(r536CustomRead.mode, 'dir')
    assert.equal(r536CustomRead.total, 2)
    assert.equal(r536Cli('--dir', join(r536Dir, 'missing-dir'), '--chain', r536ChainFile).status, 2, 'missing dir exits 2')
    assert.equal(r536Cli('--dir', r536Dir, '--chain', r536ChainFile).status, 2, 'dir without exports exits 2')
    await writeFile(r536Export1, JSON.stringify({ ...r536First.file, content: `${r536First.file.content} ` }))
    const r536CliBad = r536Cli('--dir', r536ExpDir, '--chain', r536ChainFile, '--json')
    assert.equal(r536CliBad.status, 1, 'tampered export exits 1')
    const r536BadReport = JSON.parse(r536CliBad.stdout) as { ok: boolean; failed: number; passed: number }
    assert.equal(r536BadReport.ok, false)
    assert.equal(r536BadReport.failed, 1)
    assert.equal(r536BadReport.passed, 1)
    const r536ChainBad = join(r536Dir, 'broken-chain.json')
    await writeFile(r536ChainBad, JSON.stringify({ version: 1, entries: [{ ...r536First.chainEntry, entryHash: 'f'.repeat(64) }, r536First.chainEntry] }))
    await writeFile(r536Export1, JSON.stringify(r536First.file))
    const r536CliChainBad = r536Cli('--dir', r536ExpDir, '--chain', r536ChainBad)
    assert.equal(r536CliChainBad.status, 1, 'broken chain fails directory verification')
    assert.ok(await readdir(r536ExpDir))

    // R537: signed report, recursive/nonstandard scanning and symlink containment.
    const r537CliGood = r536Cli('--dir', r536ExpDir, '--chain', r536ChainFile, '--json')
    assert.equal(r537CliGood.status, 0, r537CliGood.stderr)
    const r537CliReport = JSON.parse(r537CliGood.stdout) as Record<string, unknown>
    const r537VerifiedReport = verifySignedSlaVerificationReport(r537CliReport)
    assert.equal(r537VerifiedReport.ok, true, r537VerifiedReport.reason)
    assert.equal(r537VerifiedReport.hashValid, true)
    assert.equal(r537VerifiedReport.signatureValid, true)
    assert.equal(typeof r537CliReport.reportFile, 'string')
    const r537WrittenReport = JSON.parse(await readFile(r536ReportPath, 'utf8')) as Record<string, unknown>
    assert.equal(verifySignedSlaVerificationReport(r537WrittenReport).ok, true, 'default report artifact is signed')
    const r537TamperedReport = { ...r537WrittenReport, passed: 999 }
    const r537TamperedCheck = verifySignedSlaVerificationReport(r537TamperedReport)
    assert.equal(r537TamperedCheck.ok, false)
    assert.equal(r537TamperedCheck.hashValid, false)
    assert.equal(r537TamperedCheck.reason, 'report_hash_mismatch')
    const r537Rows = r537WrittenReport.results as Array<{ exportFileSha256?: string | null; exportFile?: string }>
    assert.equal(r537Rows.length, 2)
    for (const row of r537Rows) {
      assert.match(String(row.exportFileSha256), /^[a-f0-9]{64}$/)
      const bytes = await readFile(String(row.exportFile))
      assert.equal(row.exportFileSha256, createHashHex(bytes.toString('utf8')))
    }
    const r537Sub = join(r536ExpDir, 'nested')
    await mkdir(r537Sub)
    await copyFile(r536Export2, join(r537Sub, 'nonstandard-sub.json'))
    await copyFile(r536Export2, join(r536ExpDir, 'renamed-export.json'))
    const r537Default = verifySlaExportDirectory(r536ExpDir, r536ChainFile)
    assert.equal(r537Default.scannedFiles, 2, 'default directory scan ignores non-standard names')
    const r537NonStandard = verifySlaExportDirectory(r536ExpDir, r536ChainFile, { includeNonstandard: true })
    assert.equal(r537NonStandard.scannedFiles, 3, 'include-nonstandard adds root renames')
    assert.equal(r537NonStandard.passed, 3)
    const r537Recursive = verifySlaExportDirectory(r536ExpDir, r536ChainFile, { recursive: true })
    assert.equal(r537Recursive.scannedFiles, 2, 'recursive default still ignores non-standard nested names')
    const r537RecursiveAll = verifySlaExportDirectory(r536ExpDir, r536ChainFile, { recursive: true, includeNonstandard: true })
    assert.equal(r537RecursiveAll.scannedFiles, 4, 'recursive + include-nonstandard scans nested renames')
    assert.equal(r537RecursiveAll.passed, 4)
    const r537Outside = await mkdtemp(join(tmpdir(), 'mcp-aio-r537-outside-'))
    try {
      const r537OutsideExport = join(r537Outside, 'slaexp_cccccccccccccccc.json')
      await copyFile(r536Export2, r537OutsideExport)
      const r537LinkPath = join(r536ExpDir, 'slaexp_cccccccccccccccc.json')
      await symlink(r537OutsideExport, r537LinkPath)
      const r537WithLink = verifySlaExportDirectory(r536ExpDir, r536ChainFile, { recursive: true, includeNonstandard: true })
      assert.equal(r537WithLink.scannedFiles, 4, 'symlink outside the root is not read as an export')
      assert.ok(r537WithLink.skipped.some((entry) => entry.file === 'slaexp_cccccccccccccccc.json' && entry.reason === 'symlink_outside_directory'))
      const r537CliAllReport = join(r536Dir, 'r537-all-report.json')
      const r537CliAll = r536Cli('--dir', r536ExpDir, '--chain', r536ChainFile, '--recursive', '--include-nonstandard', '--json', '--report', r537CliAllReport)
      assert.equal(r537CliAll.status, 0, r537CliAll.stderr)
      const r537CliAllJson = JSON.parse(r537CliAll.stdout) as { ok: boolean; scannedFiles: number; recursive: boolean; includeNonstandard: boolean; skipped: Array<{ file: string; reason: string }> }
      assert.equal(r537CliAllJson.ok, true)
      assert.equal(r537CliAllJson.recursive, true)
      assert.equal(r537CliAllJson.includeNonstandard, true)
      assert.equal(r537CliAllJson.scannedFiles, 4)
      assert.ok(r537CliAllJson.skipped.some((entry) => entry.reason === 'symlink_outside_directory'))
      assert.equal(verifySignedSlaVerificationReport(JSON.parse(await readFile(r537CliAllReport, 'utf8'))).ok, true)
      await rm(r537LinkPath, { force: true })
    } finally {
      await rm(r537Outside, { recursive: true, force: true })
    }
    // A caller-supplied signing key keeps the public identity stable across runs.
    const r537ReportKey = generateKeyPairSync('ed25519')
    const r537ReportKeyPath = join(r536Dir, 'report-key.pem')
    await writeFile(r537ReportKeyPath, r537ReportKey.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString())
    const r537KeyReportPath = join(r536Dir, 'r537-key-report.json')
    const r537CliKey = r536Cli('--dir', r536ExpDir, '--chain', r536ChainFile, '--key', r537ReportKeyPath, '--report', r537KeyReportPath)
    assert.equal(r537CliKey.status, 0, r537CliKey.stderr)
    const r537KeyReport = JSON.parse(await readFile(r537KeyReportPath, 'utf8')) as { integrity?: { signature?: { publicKeyPem?: string } } }
    assert.equal(verifySignedSlaVerificationReport(r537KeyReport).ok, true)
    assert.equal(r537KeyReport.integrity?.signature?.publicKeyPem, r537ReportKey.publicKey.export({ type: 'spki', format: 'pem' }).toString())
  } finally {
    await rm(r536Dir, { recursive: true, force: true })
  }

  // R536: task archive receives old resolved records before storage shrinks; dry-run writes nothing.
  const r536TaskDay = 24 * 60 * 60_000
  const r536RealNow = Date.now()
  const r536ArchiveDir = await mkdtemp(join(tmpdir(), 'mcp-aio-r536-archive-'))
  try {
    const r536TasksFile = join(r536ArchiveDir, 'observability-tasks.json')
    const r536ArchiveStore = new ObservabilityTaskStore(r536TasksFile)
    await r536ArchiveStore.init()
    const r536Input = {
      recommendationId: 'high_error_rate:r536_old', kind: 'high_error_rate', severity: 'high', subjectType: 'tool', subject: 'r536_old', group: 'other',
      reason: 'Error rate high', numbers: { calls: 9, errors: 8 }, action: 'Fix tool.',
    }
    const r536OldTask = await r536ArchiveStore.accept(r536Input, 'tok-owner-a', r536RealNow - 170 * r536TaskDay)
    const r536Resolved = await r536ArchiveStore.resolve(r536Input.recommendationId, { ownerId: 'tok-owner-a', operator: false }, { description: 'Fixed in r536', recordedAt: new Date(r536RealNow - 169 * r536TaskDay).toISOString() }, r536RealNow - 169 * r536TaskDay)
    assert.equal(r536Resolved.ok, true)
    const r536FreshTask = await r536ArchiveStore.accept({ ...r536Input, recommendationId: 'high_error_rate:r536_fresh', subject: 'r536_fresh' }, 'tok-owner-b', r536RealNow - 1000)
    const r536PruneAt = r536RealNow + 20 * r536TaskDay
    const r536Dry = await r536ArchiveStore.prune(r536PruneAt, { dryRun: true })
    assert.equal(r536Dry.dropped, 1)
    assert.equal(r536Dry.archived, 1)
    assert.equal(r536Dry.trimmed, true)
    assert.ok(r536Dry.archiveFile && /observability-tasks-archive[\\/]\d{4}-\d{2}-\d{2}\.jsonl\.gz$/.test(r536Dry.archiveFile))
    const r536BeforeReal = JSON.parse(await readFile(r536TasksFile, 'utf8')) as { tasks: ObservabilityTask[] }
    assert.equal(r536BeforeReal.tasks.length, 2, 'dry-run does not shrink task state')
    let r536ArchiveExists = true
    try { await readFile(r536Dry.archiveFile!) } catch { r536ArchiveExists = false }
    assert.equal(r536ArchiveExists, false, 'dry-run does not create archive')
    const r536Real = await r536ArchiveStore.prune(r536PruneAt)
    assert.equal(r536Real.dropped, 1)
    assert.equal(r536Real.archived, 1)
    assert.equal(r536Real.archiveFile, r536Dry.archiveFile)
    assert.ok(r536Real.archiveFile!.endsWith('.jsonl.gz'), 'R538 archive segments are gzip compressed')
    const r536ArchiveRaw = gunzipSync(await readFile(r536Real.archiveFile!)).toString('utf8')
    const r536ArchiveLines = r536ArchiveRaw.trim().split('\n').map((line) => JSON.parse(line) as ObservabilityTask)
    const r536TodayDir = join(r536ArchiveDir, 'observability-tasks-archive')
    const r536ManifestRead = await readTaskArchiveManifest(r536TodayDir)
    assert.equal(r536ManifestRead.present, true, 'R538 manifest is written with the archive')
    assert.equal(r536ManifestRead.manifest?.segments.length, 1)
    assert.equal(r536ManifestRead.manifest?.segments[0]?.compression, 'gzip')
    assert.equal(r536ManifestRead.manifest?.totals.entries, 1)
    assert.match(String(r536ManifestRead.manifest?.segments[0]?.sha256), /^[a-f0-9]{64}$/)
    assert.equal((await verifyTaskArchive(r536TodayDir)).ok, true)
    assert.equal(r536ArchiveLines.length, 1)
    assert.equal(r536ArchiveLines[0]!.id, r536OldTask.id)
    assert.equal(r536ArchiveLines[0]!.status, 'resolved')
    assert.equal(r536ArchiveLines[0]!.ownerTokenId, 'tok-owner-a')
    assert.equal(r536ArchiveLines[0]!.recommendationId, r536Input.recommendationId)
    const r536AfterReal = JSON.parse(await readFile(r536TasksFile, 'utf8')) as { tasks: ObservabilityTask[]; trimmedStart?: boolean }
    assert.equal(r536AfterReal.tasks.length, 1)
    assert.equal(r536AfterReal.tasks[0]!.id, r536FreshTask.id)
    assert.equal(r536AfterReal.trimmedStart, true)
    // Persist path also archives old tasks before trimming: seed an old task in state, then accept a fresh one.
    const r536Seeded = JSON.parse(await readFile(r536TasksFile, 'utf8')) as { version: number; tasks: ObservabilityTask[]; trimmedStart?: boolean; trimmedAt?: string }
    const r536OldPersistTask: ObservabilityTask = {
      ...(r536Resolved.ok ? r536Resolved.task : r536OldTask),
      id: 'otk_r536_old_persist',
      recommendationId: 'high_error_rate:r536_old_persist',
      subject: 'r536_old_persist',
      createdAt: new Date(r536PruneAt - 200 * r536TaskDay).toISOString(),
      updatedAt: new Date(r536PruneAt - 200 * r536TaskDay).toISOString(),
    }
    r536Seeded.tasks.push(r536OldPersistTask)
    await writeFile(r536TasksFile, JSON.stringify(r536Seeded))
    await r536ArchiveStore.accept({ ...r536Input, recommendationId: 'high_error_rate:r536_fresh_2', subject: 'r536_fresh_2' }, 'tok-owner-b', r536RealNow - 500)
    const r536ArchiveDirPath = join(r536ArchiveDir, 'observability-tasks-archive')
    const r536ArchiveFiles = await listTaskArchiveFiles(r536ArchiveDirPath)
    const r536ArchiveAfterPersist: ObservabilityTask[] = []
    for (const file of r536ArchiveFiles) {
      const bytes = await readFile(file.path)
      const raw = file.compressed ? gunzipSync(bytes).toString('utf8') : bytes.toString('utf8')
      for (const line of raw.trim().split('\n')) if (line.trim()) r536ArchiveAfterPersist.push(JSON.parse(line) as ObservabilityTask)
    }
    assert.equal(r536ArchiveAfterPersist.length, 2, 'persist archives the task it trims')
    const r536PersistEntry = r536ArchiveAfterPersist.find((task) => task.id === 'otk_r536_old_persist')
    assert.ok(r536PersistEntry, 'old seeded task is archived before deletion')
    assert.equal(r536PersistEntry!.ownerTokenId, 'tok-owner-a')
    assert.equal(r536PersistEntry!.status, 'resolved')
    const r536AfterPersist = JSON.parse(await readFile(r536TasksFile, 'utf8')) as { tasks: ObservabilityTask[] }
    assert.equal(r536AfterPersist.tasks.length, 2)
    assert.equal(r536AfterPersist.tasks.some((task) => task.id === 'otk_r536_old_persist'), false)
  } finally {
    await rm(r536ArchiveDir, { recursive: true, force: true })
  }
}

// R537: task archive rotation, filtered restore/read, and restore CLI.
{
  const r537Now = Date.parse('2026-12-27T12:00:00.000Z')
  const r537Day = 24 * 60 * 60_000
  const r537Dir = await mkdtemp(join(tmpdir(), 'mcp-aio-r537-archive-'))
  try {
    const r537ArchiveDir = join(r537Dir, 'observability-tasks-archive')
    await mkdir(r537ArchiveDir, { recursive: true })
    const r537Task = (id: string, owner: string, timeMs: number): ObservabilityTask => ({
      id,
      ownerTokenId: owner,
      owner,
      recommendationId: `high_error_rate:${id}`,
      kind: 'high_error_rate',
      severity: 'high',
      subjectType: 'tool',
      subject: id,
      group: 'other',
      reason: 'R537 archive rotation fixture',
      numbers: { errors: 2, calls: 4 },
      action: `Fix ${id}`,
      status: 'resolved',
      createdAt: new Date(timeMs).toISOString(),
      updatedAt: new Date(timeMs).toISOString(),
      acceptedAt: new Date(timeMs).toISOString(),
      resolvedAt: new Date(timeMs).toISOString(),
      dismissedAt: null,
      evidence: { commit: 'r537', recordedAt: new Date(timeMs).toISOString() },
      windowMinutes: 60,
      afterMinutes: 60,
      history: [],
      regressions: [],
      regressed: false,
      regressionCount: 0,
      regressedAt: null,
      regressedReason: null,
      reopenedAt: null,
      reopenReason: null,
      reopenMeasurementId: null,
      regressedFrom: null,
      lastRegression: null,
      verified: false,
      verifiedAt: null,
      verifyMeasurementId: null,
      lastVerification: null,
      assignee: null,
      team: null,
      onCall: null,
      acknowledged: false,
      acknowledgedAt: null,
      snoozedUntil: null,
      slaBreachedAt: null,
      escalationLevel: 0,
      escalationTarget: null,
      secondLevelTarget: null,
      secondEscalatedAt: null,
      lastReminderAt: null,
      acceptedSurfacePin: null,
    } as unknown as ObservabilityTask)
    for (const date of ['2026-12-20', '2026-12-21', '2026-12-22']) {
      const old = r537Task(`otk_r537_${date}`, 'tok-owner-a', Date.parse(`${date}T12:00:00.000Z`))
      await writeFile(join(r537ArchiveDir, `${date}.jsonl`), `${JSON.stringify(old)}\n`)
    }
    const r537RotationEvents: Array<{ reason: string; removedFiles: Array<{ file: string }> }> = []
    const r537TasksFile = join(r537Dir, 'observability-tasks.json')
    const r537Store = new ObservabilityTaskStore(r537TasksFile, {
      maxFiles: 2,
      maxBytes: 100_000,
      onRotate: (event) => { r537RotationEvents.push({ reason: event.reason, removedFiles: event.removedFiles.map((file) => ({ file: file.file })) }) },
    })
    await r537Store.init()
    const r537OldTask = r537Task('otk_r537_old', 'tok-owner-a', r537Now - 200 * r537Day)
    const r537FreshTask = r537Task('otk_r537_fresh', 'tok-owner-b', r537Now - 60_000)
    await writeFile(r537TasksFile, JSON.stringify({ version: 1, tasks: [r537OldTask, r537FreshTask] }))
    const r537Dry = await r537Store.prune(r537Now, { dryRun: true })
    assert.equal(r537Dry.archived, 1)
    assert.equal(r537Dry.archiveRotations.length, 0, 'dry-run reports no rotation')
    assert.equal((await readdir(r537ArchiveDir)).length, 3, 'dry-run leaves the archive untouched')
    const r537Real = await r537Store.prune(r537Now)
    assert.equal(r537Real.dropped, 1)
    assert.equal(r537Real.archived, 1)
    assert.ok(r537Real.archiveRotations.length >= 1, 'real prune returns archive rotation events')
    assert.equal(r537RotationEvents.length, r537Real.archiveRotations.length, 'rotation callback receives every rotation')
    const r537Remaining = (await listTaskArchiveFiles(r537ArchiveDir)).map((file) => file.name).sort()
    assert.equal(r537Remaining.length, 2, 'maxFiles keeps the newest two files')
    assert.equal(r537Remaining.includes('2026-12-20.jsonl'), false, 'oldest archive file is removed')
    assert.ok(r537Remaining.includes('2026-12-22.jsonl'), 'newest previous archive file is kept')
    assert.ok(r537Remaining.includes('2026-12-27.jsonl.gz'), 'today archive file is gzip compressed')
    const r537Removed = r537RotationEvents.flatMap((event) => event.removedFiles.map((file) => file.file))
    assert.deepEqual(r537Removed.sort(), ['2026-12-20.jsonl', '2026-12-21.jsonl'])
    assert.ok(r537RotationEvents.some((event) => event.reason === 'max_files'))
    const r537TodayRaw = gunzipSync(await readFile(join(r537ArchiveDir, '2026-12-27.jsonl.gz'))).toString('utf8')
    assert.ok(r537TodayRaw.includes('otk_r537_old'), 'dropped task is archived in the newest gzip file')
    const r537Manifest = JSON.parse(await readFile(join(r537ArchiveDir, TASK_ARCHIVE_MANIFEST_FILE), 'utf8')) as { version: number; segments: Array<{ file: string; compression: string; sha256: string }>; totals: { files: number; entries: number } }
    assert.equal(r537Manifest.version, 1)
    assert.equal(r537Manifest.totals.files, 2)
    assert.ok(r537Manifest.segments.some((segment) => segment.file === '2026-12-27.jsonl.gz' && segment.compression === 'gzip'))
    assert.equal((await verifyTaskArchive(r537ArchiveDir)).ok, true)
    const r537Read = await readTaskArchiveEntries(r537ArchiveDir, {
      ownerTokenId: 'tok-owner-a',
      fromMs: r537Now - 205 * r537Day,
      toMs: r537Now - 195 * r537Day,
    })
    assert.equal(r537Read.entries.length, 1, 'owner and time filters select the archived task')
    assert.equal(r537Read.entries[0]!.task.id, 'otk_r537_old')
    assert.equal(r537Read.filesScanned, 2)
    assert.equal(r537Read.manifestPresent, true)
    assert.equal(r537Read.integrity.ok, true)
    const r537Recent = await readTaskArchiveEntries(r537ArchiveDir, { ownerTokenId: 'tok-owner-a', fromMs: r537Now - 10 * r537Day, toMs: r537Now + r537Day })
    assert.equal(r537Recent.entries.length, 1, 'recent range includes the newer kept archive task')
    assert.equal(r537Recent.entries[0]!.task.id, 'otk_r537_2026-12-22')
    const r537WrongOwner = await readTaskArchiveEntries(r537ArchiveDir, { ownerTokenId: 'tok-owner-b' })
    assert.equal(r537WrongOwner.entries.length, 0)
    const r537OutOfRange = await readTaskArchiveEntries(r537ArchiveDir, { fromMs: r537Now - 2 * r537Day, toMs: r537Now })
    assert.equal(r537OutOfRange.entries.length, 0, 'time range excludes older archived tasks')
    // Byte limit: one batch splits into segments and drops the oldest file when the total is over.
    const r537ByteDir = join(r537Dir, 'byte-archive')
    const r537BigA = r537Task('otk_r537_big_a', 'tok-owner-a', r537Now - 3 * r537Day)
    const r537BigB = r537Task('otk_r537_big_b', 'tok-owner-a', r537Now - 3 * r537Day)
    const r537BigLineBytes = Buffer.byteLength(`${JSON.stringify(r537BigA)}\n`, 'utf8')
    const r537Append1 = await appendTaskArchive(r537ByteDir, 'observability-tasks-archive', [r537BigA, r537BigB], r537Now - 2 * r537Day, {
      maxBytes: 1,
      maxFiles: 5,
    })
    assert.ok(r537Append1.events.some((event) => event.reason === 'segment'), 'small byte limit creates a new segment')
    assert.ok(r537Append1.filesWritten.length >= 2, 'one batch splits across multiple segments')
    assert.equal((await listTaskArchiveFiles(r537ByteDir)).length, 1, 'total byte limit keeps only the newest split segment')
    assert.ok((await listTaskArchiveFiles(r537ByteDir))[0]!.compressed, 'byte-limited segments are gzip')
    const r537Append2 = await appendTaskArchive(r537ByteDir, 'observability-tasks-archive', [r537Task('otk_r537_big_c', 'tok-owner-a', r537Now - r537Day)], r537Now - r537Day, {
      maxBytes: 1,
      maxFiles: 5,
    })
    const r537ByteFiles = await listTaskArchiveFiles(r537ByteDir)
    assert.equal(r537ByteFiles.length, 1, 'total byte limit keeps only the newest segment')
    assert.ok(r537Append2.events.some((event) => event.removedFiles.length > 0), 'byte rotation reports removed files')
    const r537ByteTaskRaw = gunzipSync(await readFile(r537ByteFiles[0]!.path)).toString('utf8')
    assert.ok(r537ByteTaskRaw.includes('otk_r537_big_c'), 'newest byte-limited file is preserved')
    // Restore into an active store, including duplicate and invalid handling.
    const r537RestoreDry = await r537Store.restoreArchived([r537OldTask, { bad: true }], { dryRun: true })
    assert.equal(r537RestoreDry.restored, 1)
    assert.equal(r537RestoreDry.skippedInvalid, 1)
    const r537RestoreReal = await r537Store.restoreArchived([r537OldTask, { bad: true }], { dryRun: false })
    assert.equal(r537RestoreReal.restored, 1)
    const r537RestoredList = await r537Store.list()
    assert.ok(r537RestoredList.some((task) => task.id === 'otk_r537_old'), 'restored task is active')
    const r537RestoreAgain = await r537Store.restoreArchived([r537OldTask], { dryRun: false })
    assert.equal(r537RestoreAgain.restored, 0)
    assert.equal(r537RestoreAgain.skippedExisting, 1)
    // CLI restore with owner and time filters.
    const r537Tsx = join(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx')
    const r537CliTarget = join(r537Dir, 'cli-restored-tasks.json')
    const r537CliRestore = spawnSync(r537Tsx, [
      'scripts/restore-tasks-archive.mts',
      '--dir', r537ArchiveDir,
      '--owner', 'tok-owner-a',
      '--from', new Date(r537Now - 205 * r537Day).toISOString(),
      '--to', new Date(r537Now - 195 * r537Day).toISOString(),
      '--restore', r537CliTarget,
      '--json',
    ], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r537CliRestore.status, 0, r537CliRestore.stderr)
    const r537CliJson = JSON.parse(r537CliRestore.stdout) as { ok: boolean; matched: number; entries: Array<{ task: { id: string } }>; restore?: { restored: number; dryRun: boolean } }
    assert.equal(r537CliJson.ok, true)
    assert.equal(r537CliJson.matched, 1)
    assert.equal(r537CliJson.entries[0]!.task.id, 'otk_r537_old')
    assert.equal(r537CliJson.restore?.restored, 1)
    assert.equal(r537CliJson.restore?.dryRun, false)
    const r537CliStore = new ObservabilityTaskStore(r537CliTarget)
    assert.ok((await r537CliStore.list()).some((task) => task.id === 'otk_r537_old'))
    const r537CliBadRange = spawnSync(r537Tsx, ['scripts/restore-tasks-archive.mts', '--dir', r537ArchiveDir, '--from', 'not-a-date'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r537CliBadRange.status, 2, 'invalid time range exits 2')
    const r537CliNone = spawnSync(r537Tsx, ['scripts/restore-tasks-archive.mts', '--dir', r537ArchiveDir, '--owner', 'tok-none', '--json'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r537CliNone.status, 0, r537CliNone.stderr)
    assert.equal((JSON.parse(r537CliNone.stdout) as { matched: number }).matched, 0)
    // A dry-run restore target must not be written.
    const r537DryTarget = join(r537Dir, 'dry-only-tasks.json')
    const r537DryStore = new ObservabilityTaskStore(r537DryTarget)
    const r537DryRestore = await r537DryStore.restoreArchived([r537OldTask], { dryRun: true })
    assert.equal(r537DryRestore.restored, 1)
    assert.equal(existsSync(r537DryTarget), false, 'dry-run restore does not write the target file')
  } finally {
    await rm(r537Dir, { recursive: true, force: true })
  }
}


// R538: archive manifest/gzip integrity, restore after rotation, and batch signed report CLI.
{
  const r538Now = Date.parse('2026-12-27T12:00:00.000Z')
  const r538Day = 24 * 60 * 60_000
  const r538Dir = await mkdtemp(join(tmpdir(), 'mcp-aio-r538-'))
  try {
    const archiveDir = join(r538Dir, 'observability-tasks-archive')
    const task = (id: string, timeMs: number) => ({ id, ownerTokenId: 'tok-owner-a', recommendationId: `high_error_rate:${id}`, status: 'resolved', createdAt: new Date(timeMs).toISOString(), updatedAt: new Date(timeMs).toISOString() })
    const a1 = await appendTaskArchive(archiveDir, 'observability-tasks-archive', [task('otk_r538_a', r538Now - 3 * r538Day)], r538Now - 3 * r538Day, { maxFiles: 2, maxBytes: 100_000 })
    const a2 = await appendTaskArchive(archiveDir, 'observability-tasks-archive', [task('otk_r538_b', r538Now - 2 * r538Day)], r538Now - 2 * r538Day, { maxFiles: 2, maxBytes: 100_000 })
    const a3 = await appendTaskArchive(archiveDir, 'observability-tasks-archive', [task('otk_r538_c', r538Now - r538Day)], r538Now - r538Day, { maxFiles: 2, maxBytes: 100_000 })
    assert.ok(a1.manifest && a2.manifest && a3.manifest, 'manifest returned from append')
    assert.equal((await listTaskArchiveFiles(archiveDir)).length, 2, 'rotation kept two segments')
    const manifestBefore = JSON.parse(await readFile(join(archiveDir, TASK_ARCHIVE_MANIFEST_FILE), 'utf8')) as { segments: Array<{ file: string; sha256: string; entries: number }>; totals: { files: number; entries: number } }
    assert.equal(manifestBefore.totals.files, 2)
    assert.equal(manifestBefore.totals.entries, 2)
    assert.equal(manifestBefore.segments.length, 2)
    assert.ok(manifestBefore.segments.every((segment) => /^[a-f0-9]{64}$/.test(segment.sha256)))
    assert.equal((await verifyTaskArchive(archiveDir)).ok, true, 'manifest verifies after rotation')
    const rotatedRead = await readTaskArchiveEntries(archiveDir)
    assert.equal(rotatedRead.matched, 2, 'restore reads surviving gzip segments after rotation')
    assert.deepEqual(rotatedRead.entries.map((entry) => entry.task.id).sort(), ['otk_r538_b', 'otk_r538_c'])
    assert.equal(rotatedRead.manifestPresent, true)
    assert.equal(rotatedRead.integrity.ok, true)

    const missingDir = join(r538Dir, 'missing-segment')
    await mkdir(missingDir)
    const segment = manifestBefore.segments[0]!.file
    const survivingSegment = manifestBefore.segments[1]!.file
    await writeFile(join(missingDir, survivingSegment), await readFile(join(archiveDir, survivingSegment)))
    await writeFile(join(missingDir, TASK_ARCHIVE_MANIFEST_FILE), await readFile(join(archiveDir, TASK_ARCHIVE_MANIFEST_FILE)))
    const missingCheck = await verifyTaskArchive(missingDir)
    assert.equal(missingCheck.ok, false)
    assert.ok(missingCheck.issues.some((issue) => issue.reason === 'missing_segment' && issue.file === segment))
    await assert.rejects(() => readTaskArchiveEntries(missingDir), (error: unknown) => error instanceof TaskArchiveIntegrityError && error.code === 'TASK_ARCHIVE_INTEGRITY_ERROR' && error.issues.some((issue) => issue.reason === 'missing_segment'))

    const corruptDir = join(r538Dir, 'corrupt-segment')
    await mkdir(corruptDir)
    for (const seg of manifestBefore.segments) await copyFile(join(archiveDir, seg.file), join(corruptDir, seg.file))
    await copyFile(join(archiveDir, TASK_ARCHIVE_MANIFEST_FILE), join(corruptDir, TASK_ARCHIVE_MANIFEST_FILE))
    const corruptTarget = join(corruptDir, segment)
    const goodBytes = await readFile(corruptTarget)
    const brokenBytes = Buffer.from(goodBytes)
    brokenBytes[brokenBytes.length - 1] = brokenBytes[brokenBytes.length - 1]! ^ 0xff
    await writeFile(corruptTarget, brokenBytes)
    const corruptCheck = await verifyTaskArchive(corruptDir)
    assert.equal(corruptCheck.ok, false)
    assert.ok(corruptCheck.issues.some((issue) => issue.reason === 'corrupted_segment' && issue.file === segment))
    const r538Tsx = join(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx')
    const restoreBad = spawnSync(r538Tsx, ['scripts/restore-tasks-archive.mts', '--dir', corruptDir, '--json'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(restoreBad.status, 2, 'restore CLI exits 2 on archive integrity errors')
    assert.match(restoreBad.stderr, /TASK_ARCHIVE_INTEGRITY_ERROR/)
    assert.match(restoreBad.stderr, /corrupted_segment/)
    const restoreMissing = spawnSync(r538Tsx, ['scripts/restore-tasks-archive.mts', '--dir', missingDir, '--json'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(restoreMissing.status, 2, 'restore CLI detects missing segment')
    assert.match(restoreMissing.stderr, /missing_segment/)
    const restoreOk = spawnSync(r538Tsx, ['scripts/restore-tasks-archive.mts', '--dir', archiveDir, '--json'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(restoreOk.status, 0, restoreOk.stderr)
    const restoreOkJson = JSON.parse(restoreOk.stdout) as { matched: number; manifestPresent: boolean; integrity: { ok: boolean } }
    assert.equal(restoreOkJson.matched, 2)
    assert.equal(restoreOkJson.manifestPresent, true)
    assert.equal(restoreOkJson.integrity.ok, true)

    const unlistedDir = join(r538Dir, 'unlisted-segment')
    await mkdir(unlistedDir)
    await copyFile(join(archiveDir, segment), join(unlistedDir, segment))
    await copyFile(join(archiveDir, survivingSegment), join(unlistedDir, survivingSegment))
    await copyFile(join(archiveDir, TASK_ARCHIVE_MANIFEST_FILE), join(unlistedDir, TASK_ARCHIVE_MANIFEST_FILE))
    await copyFile(join(archiveDir, segment), join(unlistedDir, '2026-12-24.jsonl.gz'))
    const unlistedCheck = await verifyTaskArchive(unlistedDir)
    assert.ok(unlistedCheck.issues.some((issue) => issue.reason === 'unlisted_segment' && issue.file === '2026-12-24.jsonl.gz'), 'extra unlisted segment is reported')

    // R538 verifier CLI: batch multiple directories, signed aggregate report, --verify-report.
    const r538ExpA = join(r538Dir, 'exports-a')
    const r538ExpB = join(r538Dir, 'exports-b')
    await mkdir(r538ExpA)
    await mkdir(r538ExpB)
    const r538ChainFile = join(r538Dir, 'chain.json')
    const r538Status = await new SlaDeliveryService(join(r538Dir, 'sla-deliveries.json')).queueStatus(20)
    const r538JsonContent = renderSlaMetricsContent(r538Status, 'json').content
    const r538Keys = generateKeyPairSync('ed25519')
    const r538Pem = r538Keys.publicKey.export({ type: 'spki', format: 'pem' }).toString()
    const r538Stamp = (payload: string) => ({
      algorithm: 'Ed25519' as const,
      keyId: 'r538-test-key',
      publicKeyFingerprint: 'sha256:r538test',
      publicKeyPem: r538Pem,
      signature: cryptoSign(null, Buffer.from(payload, 'utf8'), r538Keys.privateKey).toString('base64'),
      signedAt: '2026-12-27T12:00:00.000Z',
    })
    const r538Zeros = '0'.repeat(64)
    const r538Id = `slaexp_${'a'.repeat(16)}`
    const r538Payload = slaMetricsSigningPayload({ id: r538Id, createdAt: '2026-12-27T12:00:00.000Z', format: 'json', contentSha256: createHashHex(r538JsonContent), prevHash: r538Zeros })
    const r538First = buildSlaMetricsExport({
      status: r538Status, format: 'json', id: r538Id, index: 1, createdAt: '2026-12-27T12:00:00.000Z', prevHash: r538Zeros,
      stamp: r538Stamp(r538Payload), filePath: `sla-metrics-exports/${r538Id}.json`,
    })
    await writeFile(join(r538ExpA, `${r538First.file.id}.json`), JSON.stringify(r538First.file))
    await writeFile(join(r538ExpB, `${r538First.file.id}.json`), JSON.stringify(r538First.file))
    await writeFile(r538ChainFile, JSON.stringify({ version: 1, entries: [r538First.chainEntry], trimmedStart: false, firstIndex: 1 }))
    const r538Cli = (...cliArgs: string[]) => spawnSync(r538Tsx, ['scripts/verify-sla-export.mts', ...cliArgs], { cwd: process.cwd(), encoding: 'utf8' })
    const r538BatchReport = join(r538Dir, 'batch-report.json')
    const r538DirReportA = join(r538ExpA, 'sla-export-verification-report.json')
    const r538DirReportB = join(r538ExpB, 'sla-export-verification-report.json')
    const r538Batch = r538Cli('--dir', r538ExpA, '--dir', r538ExpB, '--chain', r538ChainFile, '--report', r538BatchReport, '--json')
    assert.equal(r538Batch.status, 0, r538Batch.stderr || r538Batch.stdout)
    const r538BatchJson = JSON.parse(r538Batch.stdout) as { ok: boolean; mode: string; total: number; passed: number; directories: Array<{ ok: boolean; reportFile: string }>; reportFile: string; integrity?: Record<string, unknown> }
    assert.equal(r538BatchJson.mode, 'batch')
    assert.equal(r538BatchJson.ok, true)
    assert.equal(r538BatchJson.total, 2)
    assert.equal(r538BatchJson.passed, 2)
    assert.equal(r538BatchJson.directories.length, 2)
    assert.equal(r538BatchJson.reportFile, r538BatchReport)
    assert.ok(r538BatchJson.integrity, 'batch report is signed')
    assert.equal(verifySignedSlaVerificationReport(r538BatchJson).ok, true, 'printed batch JSON verifies against its signature')
    assert.equal(r538BatchJson.directories.every((entry) => entry.ok && entry.reportFile.endsWith('sla-export-verification-report.json')), true)
    assert.equal(verifySignedSlaVerificationReport(JSON.parse(await readFile(r538BatchReport, 'utf8'))).ok, true, 'signed batch report verifies')
    assert.equal(verifySignedSlaVerificationReport(JSON.parse(await readFile(r538DirReportA, 'utf8'))).ok, true)
    assert.equal(verifySignedSlaVerificationReport(JSON.parse(await readFile(r538DirReportB, 'utf8'))).ok, true)
    const r538Verify = r538Cli('--verify-report', r538BatchReport, '--verify-report', r538DirReportA, '--json')
    assert.equal(r538Verify.status, 0, r538Verify.stderr || r538Verify.stdout)
    const r538VerifyJson = JSON.parse(r538Verify.stdout) as { ok: boolean; mode: string; total: number; passed: number; results: Array<{ ok: boolean; hashValid: boolean; signatureValid: boolean }> }
    assert.equal(r538VerifyJson.mode, 'verify-report')
    assert.equal(r538VerifyJson.ok, true)
    assert.equal(r538VerifyJson.total, 2)
    assert.equal(r538VerifyJson.passed, 2)
    assert.equal(r538VerifyJson.results.every((row) => row.ok && row.hashValid && row.signatureValid), true)
    const r538BatchHuman = r538Cli('--dir', r538ExpA, '--dir', r538ExpB, '--chain', r538ChainFile, '--report', r538BatchReport)
    assert.equal(r538BatchHuman.status, 0, r538BatchHuman.stderr || r538BatchHuman.stdout)
    assert.match(r538BatchHuman.stdout, /BATCH SUMMARY: 2\/2 verified/)
    assert.match(r538BatchHuman.stdout, /batch report integrity: sha256=/)
    const r538TamperedPath = join(r538Dir, 'tampered-report.json')
    const r538BatchStored = JSON.parse(await readFile(r538BatchReport, 'utf8')) as Record<string, unknown>
    await writeFile(r538TamperedPath, JSON.stringify({ ...r538BatchStored, passed: 999 }))
    const r538Tampered = r538Cli('--verify-report', r538TamperedPath, '--json')
    assert.equal(r538Tampered.status, 1, 'tampered report exits 1')
    const r538TamperedJson = JSON.parse(r538Tampered.stdout) as { ok: boolean; failed: number; results: Array<{ reason: string }> }
    assert.equal(r538TamperedJson.ok, false)
    assert.equal(r538TamperedJson.failed, 1)
    assert.equal(r538TamperedJson.results[0]!.reason, 'report_hash_mismatch')
    const r538BadJsonPath = join(r538Dir, 'bad-report.json')
    await writeFile(r538BadJsonPath, '{not-json')
    const r538BadJson = r538Cli('--verify-report', r538BadJsonPath)
    assert.equal(r538BadJson.status, 2, 'unreadable/invalid report exits 2 with readable error')
    assert.match(r538BadJson.stdout, /verify-report: .* ERROR \(invalid JSON report\)/)
    const r538MissingReport = r538Cli('--verify-report', join(r538Dir, 'no-such-report.json'), '--json')
    assert.equal(r538MissingReport.status, 2, 'missing report file exits 2')
    const r538MultiHuman = r538Cli('--verify-report', r538BatchReport, '--verify-report', r538TamperedPath)
    assert.equal(r538MultiHuman.status, 1)
    assert.match(r538MultiHuman.stdout, /REPORT SUMMARY: 1\/2 verified, failed=1/)
    // Combined directory verification and report check.
    const r538Combined = r538Cli('--dir', r538ExpA, '--dir', r538ExpB, '--chain', r538ChainFile, '--verify-report', r538BatchReport, '--json')
    assert.equal(r538Combined.status, 0, r538Combined.stderr || r538Combined.stdout)
    const r538CombinedJson = JSON.parse(r538Combined.stdout) as { ok: boolean; reportVerification?: { ok: boolean; total: number } }
    assert.equal(r538CombinedJson.ok, true)
    assert.equal(r538CombinedJson.reportVerification?.ok, true)
    assert.equal(r538CombinedJson.reportVerification?.total, 1)
    const r538Usage = r538Cli('--dir', r538ExpA, '--dir', r538ExpB, '--report', 'not-json-path')
    assert.equal(r538Usage.status, 2, 'bad --report extension exits 2')
  } finally {
    await rm(r538Dir, { recursive: true, force: true })
  }
}

// R539: Ed25519 manifest signing, manifest+segment replacement detection, and
// --verify-report expected key/fingerprint plus batch error summaries.
{
  const r539Now = Date.now() + 3_600_000
  const r539Day = 24 * 60 * 60_000
  const r539Dir = await mkdtemp(join(tmpdir(), 'mcp-aio-r539-'))
  try {
    const r539Tsx = join(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx')
    const archiveDir = join(r539Dir, 'observability-tasks-archive')
    const task = (id: string, timeMs: number) => ({ id, ownerTokenId: 'tok-owner-a', recommendationId: `high_error_rate:${id}`, status: 'resolved', createdAt: new Date(timeMs).toISOString(), updatedAt: new Date(timeMs).toISOString() })
    await appendTaskArchive(archiveDir, 'observability-tasks-archive', [task('otk_r539_a', r539Now - 3 * r539Day)], r539Now - 3 * r539Day)
    await appendTaskArchive(archiveDir, 'observability-tasks-archive', [task('otk_r539_b', r539Now - 2 * r539Day)], r539Now - 2 * r539Day)
    const r539ManifestPath = join(archiveDir, TASK_ARCHIVE_MANIFEST_FILE)
    const r539ManifestRaw = await readFile(r539ManifestPath, 'utf8')
    const r539Manifest = JSON.parse(r539ManifestRaw) as { version: number; segments: Array<{ file: string }>; signature?: { algorithm: string; keyId: string; publicKeyFingerprint: string; publicKeyPem: string; signature: string; signedAt: string } }
    assert.equal(r539Manifest.version, 1)
    assert.equal(r539Manifest.signature?.algorithm, 'Ed25519')
    assert.match(String(r539Manifest.signature?.keyId), /^key_[a-f0-9]{12}$/)
    assert.match(String(r539Manifest.signature?.publicKeyFingerprint), /^ed25519:[a-f0-9]{24}$/)
    assert.ok(String(r539Manifest.signature?.publicKeyPem).includes('BEGIN PUBLIC KEY'))
    assert.match(String(r539Manifest.signature?.signature), /^[A-Za-z0-9+/=]+$/)
    const r539Verify = await verifyTaskArchive(archiveDir)
    assert.equal(r539Verify.ok, true, JSON.stringify(r539Verify.issues))
    assert.equal(r539Verify.signed, true)
    assert.equal(r539Verify.keyId, r539Manifest.signature!.keyId)
    assert.match(String(r539Verify.manifestHash), /^[a-f0-9]{64}$/)
    const r539KeyPath = join(r539Dir, TASK_ARCHIVE_SIGNING_KEY_FILE)
    const r539KeyFile = JSON.parse(await readFile(r539KeyPath, 'utf8')) as { publicKeyPem: string; privateKeyPem: string }
    const r539PubPath = join(r539Dir, 'archive-public-key.pem')
    await writeFile(r539PubPath, r539KeyFile.publicKeyPem)
    assert.equal((await verifyTaskArchive(archiveDir, { expectedPublicKeyPem: r539KeyFile.publicKeyPem })).ok, true, 'expected public key matches the signed manifest')
    const r539WrongKey = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString()
    const r539WrongKeyCheck = await verifyTaskArchive(archiveDir, { expectedPublicKeyPem: r539WrongKey })
    assert.equal(r539WrongKeyCheck.ok, false)
    assert.ok(r539WrongKeyCheck.issues.some((issue) => issue.code === 'TASK_ARCHIVE_MANIFEST_KEY_MISMATCH'))
    const r539WrongIdCheck = await verifyTaskArchive(archiveDir, { expectedKeyId: 'key_000000000000' })
    assert.equal(r539WrongIdCheck.ok, false)
    assert.ok(r539WrongIdCheck.issues.some((issue) => issue.code === 'TASK_ARCHIVE_MANIFEST_KEY_MISMATCH' && issue.reason === 'manifest_key_mismatch'))

    // A copy outside the key/anchor directory needs the expected key, an expected key id or allowEmbeddedKey.
    const movedRoot = join(r539Dir, 'moved-root')
    const movedArchive = join(movedRoot, 'observability-tasks-archive')
    await mkdir(movedArchive, { recursive: true })
    await copyFile(r539ManifestPath, join(movedArchive, TASK_ARCHIVE_MANIFEST_FILE))
    for (const seg of r539Manifest.segments) await copyFile(join(archiveDir, seg.file), join(movedArchive, seg.file))
    const movedDefault = await verifyTaskArchive(movedArchive)
    assert.equal(movedDefault.ok, false)
    assert.ok(movedDefault.issues.some((issue) => issue.code === 'TASK_ARCHIVE_MANIFEST_KEY_MISSING'))
    assert.equal((await verifyTaskArchive(movedArchive, { allowEmbeddedKey: true })).ok, true)
    assert.equal((await verifyTaskArchive(movedArchive, { expectedPublicKeyPem: r539KeyFile.publicKeyPem })).ok, true)
    assert.equal((await verifyTaskArchive(movedArchive, { expectedPublicKeyPem: r539WrongKey })).ok, false)

    // Unsigned manifest and content tampering without re-signing.
    const r539Unsigned = { ...JSON.parse(r539ManifestRaw) as Record<string, unknown> }
    delete r539Unsigned.signature
    await writeFile(r539ManifestPath, JSON.stringify(r539Unsigned))
    const r539UnsignedCheck = await verifyTaskArchive(archiveDir)
    assert.equal(r539UnsignedCheck.ok, false)
    assert.ok(r539UnsignedCheck.issues.some((issue) => issue.code === 'TASK_ARCHIVE_MANIFEST_UNSIGNED' && issue.reason === 'manifest_unsigned'))
    const r539TamperedManifest = JSON.parse(r539ManifestRaw) as Record<string, unknown>
    r539TamperedManifest.totals = { ...(r539TamperedManifest.totals as Record<string, unknown>), entries: 999 }
    await writeFile(r539ManifestPath, JSON.stringify(r539TamperedManifest))
    const r539TamperedCheck = await verifyTaskArchive(archiveDir)
    assert.equal(r539TamperedCheck.ok, false)
    assert.ok(r539TamperedCheck.issues.some((issue) => issue.code === 'TASK_ARCHIVE_MANIFEST_SIGNATURE_INVALID' && issue.reason === 'manifest_signature_invalid'))
    await writeFile(r539ManifestPath, r539ManifestRaw)
    assert.equal((await verifyTaskArchive(archiveDir)).ok, true)

    // Corrupt anchor file reports a clear code.
    const anchorPath = join(r539Dir, TASK_ARCHIVE_MANIFEST_ANCHOR_FILE)
    const anchorRaw = await readFile(anchorPath, 'utf8')
    await writeFile(anchorPath, '{broken')
    const anchorInvalidCheck = await verifyTaskArchive(archiveDir)
    assert.equal(anchorInvalidCheck.ok, false)
    assert.ok(anchorInvalidCheck.issues.some((issue) => issue.code === 'TASK_ARCHIVE_MANIFEST_ANCHOR_INVALID' && issue.reason === 'manifest_anchor_invalid'))
    await writeFile(anchorPath, anchorRaw)

    // Replace the whole manifest together with its segments using another key.
    const attackerRoot = join(r539Dir, 'attacker-root')
    const attackerArchive = join(attackerRoot, 'observability-tasks-archive')
    await appendTaskArchive(attackerArchive, 'observability-tasks-archive', [task('otk_attacker', r539Now - r539Day)], r539Now - r539Day)
    const attackerManifest = JSON.parse(await readFile(join(attackerArchive, TASK_ARCHIVE_MANIFEST_FILE), 'utf8')) as { segments: Array<{ file: string }> }
    for (const seg of r539Manifest.segments) await rm(join(archiveDir, seg.file), { force: true })
    for (const seg of attackerManifest.segments) await copyFile(join(attackerArchive, seg.file), join(archiveDir, seg.file))
    await copyFile(join(attackerArchive, TASK_ARCHIVE_MANIFEST_FILE), r539ManifestPath)
    const r539Replaced = await verifyTaskArchive(archiveDir)
    assert.equal(r539Replaced.ok, false, 'manifest replacement with segments is detected')
    assert.ok(r539Replaced.issues.some((issue) => issue.code === 'TASK_ARCHIVE_MANIFEST_KEY_MISMATCH' && issue.reason === 'manifest_key_mismatch'))
    assert.ok(r539Replaced.issues.some((issue) => issue.code === 'TASK_ARCHIVE_MANIFEST_REPLACED' && issue.reason === 'manifest_replaced' && issue.detail === 'anchor_mismatch'))
    await assert.rejects(
      () => readTaskArchiveEntries(archiveDir),
      (error: unknown) => error instanceof TaskArchiveIntegrityError && error.code === 'TASK_ARCHIVE_INTEGRITY_ERROR' && error.codes.includes('TASK_ARCHIVE_MANIFEST_REPLACED') && error.codes.includes('TASK_ARCHIVE_MANIFEST_KEY_MISMATCH'),
      'restore rejects a replaced manifest with detailed codes',
    )
    const r539RestoreCli = spawnSync(r539Tsx, ['scripts/restore-tasks-archive.mts', '--dir', archiveDir, '--json'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r539RestoreCli.status, 2)
    assert.match(r539RestoreCli.stderr, /codes: .*TASK_ARCHIVE_MANIFEST_REPLACED/)
    assert.match(r539RestoreCli.stderr, /TASK_ARCHIVE_MANIFEST_KEY_MISMATCH/)

    // Prune refuses to append to a replaced archive.
    const r539Store = new ObservabilityTaskStore(join(r539Dir, 'tasks-after-replace.json'))
    await assert.rejects(() => r539Store.prune(r539Now + 200 * r539Day), (error: unknown) => error instanceof TaskArchiveIntegrityError && error.codes.includes('TASK_ARCHIVE_MANIFEST_REPLACED'))

    // --verify-report expected key/fingerprint and CSV/JSON error summary.
    const reportKeys = generateKeyPairSync('ed25519')
    const reportPrivate = reportKeys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    const reportPublic = reportKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString()
    const report = signSlaVerificationReport({ version: 1, generatedAt: new Date(r539Now).toISOString(), ok: true, total: 0, passed: 0, failed: 0 }, { privateKeyPem: reportPrivate })
    const reportPath = join(r539Dir, 'signed-report.json')
    const reportPubPath = join(r539Dir, 'report-public-key.pem')
    const wrongPubPath = join(r539Dir, 'wrong-public-key.pem')
    const badReportPath = join(r539Dir, 'bad-report.json')
    await writeFile(reportPath, JSON.stringify(report))
    await writeFile(reportPubPath, reportPublic)
    await writeFile(wrongPubPath, r539WrongKey)
    await writeFile(badReportPath, '{not-json')
    const reportIdentity = slaVerificationReportKeyIdentity(reportPublic)
    const r539Cli = (...cliArgs: string[]) => spawnSync(r539Tsx, ['scripts/verify-sla-export.mts', ...cliArgs], { cwd: process.cwd(), encoding: 'utf8' })
    const r539VerifyOk = r539Cli('--verify-report', reportPath, '--expect-public-key', reportPubPath, '--expect-key-fingerprint', reportIdentity.publicKeyFingerprint, '--json')
    assert.equal(r539VerifyOk.status, 0, r539VerifyOk.stderr || r539VerifyOk.stdout)
    const r539VerifyOkJson = JSON.parse(r539VerifyOk.stdout) as { ok: boolean; results: Array<{ expectedKeyValid: boolean; publicKeyFingerprint: string }> }
    assert.equal(r539VerifyOkJson.ok, true)
    assert.equal(r539VerifyOkJson.results[0]!.expectedKeyValid, true)
    assert.equal(r539VerifyOkJson.results[0]!.publicKeyFingerprint, reportIdentity.publicKeyFingerprint)
    const r539VerifyFingerprintOnly = r539Cli('--verify-report', reportPath, '--expect-key-fingerprint', reportIdentity.fullFingerprint)
    assert.equal(r539VerifyFingerprintOnly.status, 0, r539VerifyFingerprintOnly.stderr || r539VerifyFingerprintOnly.stdout)
    const r539VerifyWrongFingerprint = r539Cli('--verify-report', reportPath, '--expect-key-fingerprint', 'ed25519:000000000000000000000000', '--json')
    assert.equal(r539VerifyWrongFingerprint.status, 1)
    const r539WrongFpJson = JSON.parse(r539VerifyWrongFingerprint.stdout) as { ok: boolean; results: Array<{ reason: string; expectedKeyValid: boolean }> }
    assert.equal(r539WrongFpJson.ok, false)
    assert.equal(r539WrongFpJson.results[0]!.reason, 'expected_key_mismatch')
    assert.equal(r539WrongFpJson.results[0]!.expectedKeyValid, false)
    const r539VerifyWrongKey = r539Cli('--verify-report', reportPath, '--expect-public-key', wrongPubPath, '--json')
    assert.equal(r539VerifyWrongKey.status, 1)
    assert.equal((JSON.parse(r539VerifyWrongKey.stdout) as { results: Array<{ reason: string }> }).results[0]!.reason, 'expected_key_mismatch')
    const r539InvalidExpectKey = join(r539Dir, 'not-a-key.pem')
    await writeFile(r539InvalidExpectKey, 'not a public key')
    assert.equal(r539Cli('--verify-report', reportPath, '--expect-public-key', r539InvalidExpectKey).status, 2, 'invalid expected key file exits 2')
    const summaryCsv = join(r539Dir, 'errors.csv')
    const summaryJson = join(r539Dir, 'errors.json')
    const r539Summary = r539Cli('--verify-report', reportPath, '--verify-report', badReportPath, '--error-summary-csv', summaryCsv, '--error-summary-json', summaryJson, '--json')
    assert.equal(r539Summary.status, 2, 'one invalid report is a usage error')
    const r539SummaryOut = JSON.parse(r539Summary.stdout) as { ok: boolean; errorSummary: { csv: string | null; json: string | null } }
    assert.equal(r539SummaryOut.ok, false)
    assert.equal(r539SummaryOut.errorSummary.csv, summaryCsv)
    assert.equal(r539SummaryOut.errorSummary.json, summaryJson)
    const csvText = await readFile(summaryCsv, 'utf8')
    assert.ok(csvText.startsWith('scope,id,status,code,reason,file,message,errors\r\n'))
    assert.equal(csvText.trim().split('\r\n').length, 2, 'error summary CSV has one row for the invalid report')
    assert.ok(csvText.includes('usage_error') && csvText.includes('INVALID_JSON'))
    const summary = JSON.parse(await readFile(summaryJson, 'utf8')) as { version: number; mode: string; ok: boolean; totalErrors: number; failed: number; usageErrors: number; errors: Array<{ scope: string; status: string; code: string; file: string; errors: string[] }> }
    assert.equal(summary.version, 1)
    assert.equal(summary.mode, 'verify-report')
    assert.equal(summary.ok, false)
    assert.equal(summary.totalErrors, 1)
    assert.equal(summary.failed, 0)
    assert.equal(summary.usageErrors, 1)
    assert.equal(summary.errors[0]!.scope, 'report')
    assert.equal(summary.errors[0]!.status, 'usage_error')
    assert.equal(summary.errors[0]!.code, 'INVALID_JSON')
    assert.equal(summary.errors[0]!.file, badReportPath)
    assert.equal(summary.errors[0]!.errors[0], 'invalid JSON report')
    const okSummaryCsv = join(r539Dir, 'errors-ok.csv')
    const okSummaryJson = join(r539Dir, 'errors-ok.json')
    const r539OkSummary = r539Cli('--verify-report', reportPath, '--error-summary-csv', okSummaryCsv, '--error-summary-json', okSummaryJson)
    assert.equal(r539OkSummary.status, 0, r539OkSummary.stderr || r539OkSummary.stdout)
    assert.equal((await readFile(okSummaryCsv, 'utf8')).trim().split('\r\n').length, 1, 'clean error summary CSV has only the header')
    const okSummary = JSON.parse(await readFile(okSummaryJson, 'utf8')) as { ok: boolean; totalErrors: number; errors: unknown[] }
    assert.equal(okSummary.ok, true)
    assert.equal(okSummary.totalErrors, 0)
    assert.deepEqual(okSummary.errors, [])

    // R540: key rotation keeps old keys in the ring/anchor history and archive package offline verification/import.
    const r540Dir = join(r539Dir, 'r540')
    const r540Archive = join(r540Dir, 'observability-tasks-archive')
    await appendTaskArchive(r540Archive, 'observability-tasks-archive', [task('otk_r540_a', r539Now - r539Day)], r539Now - r539Day)
    const r540Before = await verifyTaskArchive(r540Archive)
    assert.equal(r540Before.ok, true)
    assert.equal(r540Before.keyStatus, 'active')
    assert.equal(r540Before.warnings.length, 0)
    const r540OldKeyId = r540Before.keyId
    const r540Rotated = await rotateTaskArchiveSigningKey(r540Archive, { nowMs: r539Now })
    assert.notEqual(r540Rotated.activeKeyId, r540OldKeyId)
    assert.equal(r540Rotated.previousKeyId, r540OldKeyId)
    assert.equal(r540Rotated.keys.length, 2)
    assert.equal(r540Rotated.anchorUpdated, true)
    const r540AnchorRaw = JSON.parse(await readFile(join(r540Dir, TASK_ARCHIVE_MANIFEST_ANCHOR_FILE), 'utf8')) as { keys: Array<{ keyId: string; validFrom: string; validUntil: string | null }> }
    assert.equal(r540AnchorRaw.keys.length, 2)
    const r540Retired = r540AnchorRaw.keys.find((entry) => entry.keyId === r540OldKeyId)!
    assert.equal(r540Retired.validUntil, new Date(r539Now).toISOString())
    assert.equal(r540AnchorRaw.keys.find((entry) => entry.keyId === r540Rotated.activeKeyId)!.validUntil, null)
    const r540OldSignature = await verifyTaskArchive(r540Archive)
    assert.equal(r540OldSignature.ok, true, 'old manifest still verifies after rotation')
    assert.equal(r540OldSignature.keyStatus, 'retired')
    assert.match(String(r540OldSignature.keyNotice), /TASK_ARCHIVE_MANIFEST_OLD_KEY/)
    assert.equal(r540OldSignature.warnings.length, 1)
    assert.ok((r540OldSignature.trustedKeyIds ?? []).includes(r540OldKeyId ?? '') && (r540OldSignature.trustedKeyIds ?? []).includes(r540Rotated.activeKeyId))
    await appendTaskArchive(r540Archive, 'observability-tasks-archive', [task('otk_r540_b', r539Now - 1000)], r539Now + 1000, {}, new Date(r539Now + 1000).toISOString())
    const r540NewManifest = await verifyTaskArchive(r540Archive)
    assert.equal(r540NewManifest.ok, true)
    assert.equal(r540NewManifest.keyId, r540Rotated.activeKeyId)
    assert.equal(r540NewManifest.keyStatus, 'active')
    assert.equal(r540NewManifest.warnings.length, 0)
    const r540Package = await buildTaskArchivePackage(r540Archive)
    assert.ok(r540Package.segments.length >= 2, 'two archive days produce two segments')
    const r540SegmentCount = r540Package.segments.length
    assert.equal(r540Package.keys.length, 2)
    assert.equal(r540Package.anchor?.keys?.length, 2)
    const r540PackageBytes = serializeTaskArchivePackage(r540Package)
    const r540VerifyPkg = await verifyTaskArchivePackage(r540PackageBytes, { expectedKeyFingerprint: String(r540NewManifest.manifest?.signature?.publicKeyFingerprint ?? '') })
    assert.equal(r540VerifyPkg.ok, true, JSON.stringify(r540VerifyPkg.issues))
    assert.equal(r540VerifyPkg.keyStatus, 'active')
    const r540WrongFp = await verifyTaskArchivePackage(r540PackageBytes, { expectedKeyFingerprint: 'ed25519:000000000000000000000000' })
    assert.equal(r540WrongFp.ok, false)
    assert.ok(r540WrongFp.errorCodes.includes('TASK_ARCHIVE_MANIFEST_KEY_MISMATCH'))
    const r540TamperedPkg = JSON.parse(r540PackageBytes.toString('utf8')) as { segments: Array<{ data: string }> }
    r540TamperedPkg.segments[0]!.data = Buffer.from('tampered').toString('base64')
    const r540TamperedVerify = await verifyTaskArchivePackage(JSON.stringify(r540TamperedPkg))
    assert.equal(r540TamperedVerify.ok, false)
    assert.ok(r540TamperedVerify.errorCodes.includes('TASK_ARCHIVE_SEGMENT_CORRUPTED'))
    const r540MissingPkg = JSON.parse(r540PackageBytes.toString('utf8')) as { segments: unknown[] }
    r540MissingPkg.segments = []
    const r540MissingVerify = await verifyTaskArchivePackage(JSON.stringify(r540MissingPkg))
    assert.equal(r540MissingVerify.ok, false)
    assert.ok(r540MissingVerify.errorCodes.includes('TASK_ARCHIVE_SEGMENT_MISSING'))
    const r540NoAnchorPkg = JSON.parse(r540PackageBytes.toString('utf8')) as { anchor: unknown }
    r540NoAnchorPkg.anchor = null
    const r540NoAnchorVerify = await verifyTaskArchivePackage(JSON.stringify(r540NoAnchorPkg))
    assert.equal(r540NoAnchorVerify.ok, false)
    assert.ok(r540NoAnchorVerify.errorCodes.includes('TASK_ARCHIVE_MANIFEST_ANCHOR_MISSING'))
    const r540PackagePath = join(r540Dir, 'archive-package.json')
    await writeFile(r540PackagePath, r540PackageBytes)
    const r540CliVerify = spawnSync(r539Tsx, ['scripts/task-archive-package.mts', '--verify', r540PackagePath, '--expect-key-fingerprint', String(r540NewManifest.manifest?.signature?.publicKeyFingerprint), '--json'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r540CliVerify.status, 0, r540CliVerify.stderr || r540CliVerify.stdout)
    const r540CliVerifyJson = JSON.parse(r540CliVerify.stdout) as { ok: boolean; manifestHash: string; segments: { present: number } }
    assert.equal(r540CliVerifyJson.ok, true)
    assert.equal(r540CliVerifyJson.manifestHash, r540NewManifest.manifestHash)
    assert.equal(r540CliVerifyJson.segments.present, r540SegmentCount)
    const r540CliWrong = spawnSync(r539Tsx, ['scripts/task-archive-package.mts', '--verify', r540PackagePath, '--expect-key-fingerprint', 'ed25519:000000000000000000000000'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r540CliWrong.status, 1)
    const r540ImportDir = join(r540Dir, 'imported', 'observability-tasks-archive')
    const r540CliImport = spawnSync(r539Tsx, ['scripts/task-archive-package.mts', '--import', r540PackagePath, '--out', r540ImportDir, '--json'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r540CliImport.status, 0, r540CliImport.stderr || r540CliImport.stdout)
    const r540ImportedVerify = await verifyTaskArchive(r540ImportDir)
    assert.equal(r540ImportedVerify.ok, true)
    assert.equal(r540ImportedVerify.keyId, r540Rotated.activeKeyId)
    const r540ImportedEntries = await readTaskArchiveEntries(r540ImportDir, {}, {})
    assert.ok(r540ImportedEntries.entries.some((entry) => String(entry.task.id) === 'otk_r540_b'))

    // R541: automatic re-sign after rotation, old manifest backup, package signature and offline key chain.
    const r541KeyBefore = await ensureTaskArchiveSigningKey(join(r540Dir, TASK_ARCHIVE_SIGNING_KEY_FILE))
    const r541OldManifestRaw = await readFile(join(r540Archive, TASK_ARCHIVE_MANIFEST_FILE), 'utf8')
    const r541RotatedAgain = await rotateTaskArchiveSigningKey(r540Archive, { nowMs: r539Now + 2000 })
    assert.notEqual(r541RotatedAgain.activeKeyId, r540Rotated.activeKeyId)
    const r541RetiredManifest = await verifyTaskArchive(r540Archive)
    assert.equal(r541RetiredManifest.ok, true)
    assert.equal(r541RetiredManifest.keyStatus, 'retired')
    const r541Resign = await resignTaskArchiveManifest(r540Archive, { nowMs: r539Now + 3000 })
    assert.equal(r541Resign.resigned, true)
    assert.equal(r541Resign.status, 'resigned')
    assert.equal(r541Resign.previousKeyId, r541RotatedAgain.previousKeyId)
    assert.equal(r541Resign.activeKeyId, r541RotatedAgain.activeKeyId)
    assert.notEqual(r541Resign.manifestHashBefore, r541Resign.manifestHashAfter)
    assert.equal(r541Resign.backupFile, TASK_ARCHIVE_MANIFEST_BACKUP_FILE)
    assert.equal(await readFile(join(r540Archive, TASK_ARCHIVE_MANIFEST_BACKUP_FILE), 'utf8'), r541OldManifestRaw, 'old manifest kept as a copy')
    const r541ResignedVerify = await verifyTaskArchive(r540Archive)
    assert.equal(r541ResignedVerify.ok, true, JSON.stringify(r541ResignedVerify.issues))
    assert.equal(r541ResignedVerify.keyStatus, 'active')
    assert.equal(r541ResignedVerify.keyId, r541RotatedAgain.activeKeyId)
    assert.equal(r541ResignedVerify.warnings.length, 0)
    const r541ResignAgain = await resignTaskArchiveManifest(r540Archive)
    assert.equal(r541ResignAgain.resigned, false)
    assert.equal(r541ResignAgain.skipped, 'already_active')
    const r541RotateResign = await rotateAndResignTaskArchive(r540Archive, { nowMs: r539Now + 4000 })
    assert.equal(r541RotateResign.resign.resigned, true)
    assert.equal(r541RotateResign.resign.activeKeyId, r541RotateResign.activeKeyId)
    assert.equal(r541RotateResign.resign.backupFile, TASK_ARCHIVE_MANIFEST_BACKUP_FILE)
    const r541ActiveVerify = await verifyTaskArchive(r540Archive)
    assert.equal(r541ActiveVerify.ok, true)
    assert.equal(r541ActiveVerify.keyId, r541RotateResign.activeKeyId)
    const r541Package = await buildTaskArchivePackage(r540Archive)
    assert.ok(r541Package.packageSignature && r541Package.packageSignature.algorithm === 'Ed25519')
    const r541PkgBytes = serializeTaskArchivePackage(r541Package)
    const r541Verify = await verifyTaskArchivePackage(r541PkgBytes)
    assert.equal(r541Verify.ok, true, JSON.stringify(r541Verify.issues))
    assert.equal(r541Verify.packageSigned, true)
    assert.equal(r541Verify.packageSignatureValid, true)
    assert.equal(r541Verify.packageSignature.keyId, r541RotateResign.activeKeyId)
    assert.equal(r541Verify.keyChain.valid, true, JSON.stringify(r541Verify.keyChain.issues))
    assert.equal(r541Verify.keyChain.keyCount, 4)
    assert.equal(r541Verify.keyChain.activeKeyId, r541RotateResign.activeKeyId)
    assert.equal(r541Verify.keyChain.keys.filter((key) => key.status === 'active').length, 1)
    // Swapping the package content after signing must fail the second-level signature.
    const r541Swapped = JSON.parse(r541PkgBytes.toString('utf8')) as Record<string, unknown>
    r541Swapped.archiveName = 'other-archive'
    const r541SwappedVerify = await verifyTaskArchivePackage(JSON.stringify(r541Swapped))
    assert.equal(r541SwappedVerify.ok, false)
    assert.ok(r541SwappedVerify.errorCodes.includes('TASK_ARCHIVE_PACKAGE_SIGNATURE_INVALID'))
    // Replacing the whole package with another validly signed package is caught by expected fingerprint/hash.
    const r541OtherDir = join(r540Dir, 'r541-other', 'observability-tasks-archive')
    await appendTaskArchive(r541OtherDir, 'observability-tasks-archive', [task('otk_r541_other', r539Now - r539Day)], r539Now - r539Day)
    const r541OtherPkg = serializeTaskArchivePackage(await buildTaskArchivePackage(r541OtherDir))
    const r541Replaced = await verifyTaskArchivePackage(r541OtherPkg, {
      expectedKeyFingerprint: String(r541Package.packageSignature?.publicKeyFingerprint ?? ''),
      expectedManifestHash: r541Verify.manifestHash ?? undefined,
    })
    assert.equal(r541Replaced.ok, false)
    assert.ok(r541Replaced.errorCodes.includes('TASK_ARCHIVE_MANIFEST_KEY_MISMATCH') || r541Replaced.errorCodes.includes('TASK_ARCHIVE_MANIFEST_HASH_MISMATCH'))
    // Removing the package signature must be rejected.
    const r541Unsigned = JSON.parse(r541PkgBytes.toString('utf8')) as Record<string, unknown>
    delete r541Unsigned.packageSignature
    const r541UnsignedVerify = await verifyTaskArchivePackage(JSON.stringify(r541Unsigned))
    assert.equal(r541UnsignedVerify.ok, false)
    assert.ok(r541UnsignedVerify.errorCodes.includes('TASK_ARCHIVE_PACKAGE_SIGNATURE_MISSING'))
    // Expired key: package signed by the retired key after its validity ended.
    const r541KeyFile = await ensureTaskArchiveSigningKey(join(r540Dir, TASK_ARCHIVE_SIGNING_KEY_FILE))
    const r541OldRecord = (r541KeyFile.keys ?? []).find((entry) => entry.keyId === r541RotatedAgain.previousKeyId)
    assert.ok(r541OldRecord && typeof r541OldRecord.validUntil === 'string')
    const r541ExpiredPkg = JSON.parse(r541PkgBytes.toString('utf8')) as {
      packageSignature: { algorithm: 'Ed25519'; keyId: string; publicKeyFingerprint: string; publicKeyPem: string; signature: string; signedAt: string }
      keys: unknown[]
    }
    const r541ExpiredSignedAt = new Date(Date.parse(r541OldRecord!.validUntil!) + 60_000).toISOString()
    const r541ExpiredSigBase = {
      ...r541ExpiredPkg,
      packageSignature: {
        ...r541ExpiredPkg.packageSignature,
        keyId: r541OldRecord!.keyId,
        publicKeyFingerprint: r541OldRecord!.publicKeyFingerprint,
        publicKeyPem: r541OldRecord!.publicKeyPem,
        signedAt: r541ExpiredSignedAt,
      },
    }
    const r541ContentHash = taskArchivePackageContentHash(r541ExpiredSigBase as Parameters<typeof taskArchivePackageContentHash>[0])
    const r541ExpiredSignature = cryptoSign(
      null,
      Buffer.from(taskArchivePackageSigningPayload(r541ContentHash, r541OldRecord!.keyId, r541ExpiredSignedAt), 'utf8'),
      createPrivateKey(r541OldRecord!.privateKeyPem),
    ).toString('base64')
    r541ExpiredSigBase.packageSignature.signature = r541ExpiredSignature
    const r541ExpiredVerify = await verifyTaskArchivePackage(JSON.stringify(r541ExpiredSigBase))
    assert.equal(r541ExpiredVerify.ok, false)
    assert.ok(r541ExpiredVerify.errorCodes.includes('TASK_ARCHIVE_PACKAGE_KEY_EXPIRED'), `expected expired key code, got ${r541ExpiredVerify.errorCodes.join(',')}`)
    const r541Chain = validateTaskArchiveKeyChain(r541Package.keys, {
      manifestSignerKeyId: r541RotateResign.activeKeyId,
      manifestSignedAt: r541Package.manifest.signature?.signedAt ?? null,
      packageSignerKeyId: r541OldRecord!.keyId,
      packageSignedAt: r541ExpiredSignedAt,
    })
    assert.equal(r541Chain.valid, false)
    assert.ok(r541Chain.issues.some((issue) => issue.code === 'TASK_ARCHIVE_PACKAGE_KEY_EXPIRED'))
    // R542: streaming archive export/import with package signature, rotation history, trust store, corruption and interruption tests.
    const r542StreamPath = join(r540Dir, 'archive.stream')
    const r542Export = await exportTaskArchiveStream(r540Archive, r542StreamPath)
    assert.equal(r542Export.ok, true)
    assert.ok(r542Export.files >= 2)
    assert.ok(r542Export.bytes > 0)
    assert.ok(r542Export.streamBytes > r542Export.bytes)
    assert.match(r542Export.streamHash, /^[a-f0-9]{64}$/)
    const r542ActiveFingerprint = String((await verifyTaskArchive(r540Archive)).manifest?.signature?.publicKeyFingerprint ?? '')
    assert.ok(r542ActiveFingerprint.startsWith('ed25519:'))
    const r542TrustStorePath = join(r540Dir, 'r542-trust-store.json')
    await writeFile(r542TrustStorePath, JSON.stringify({ version: 1, kind: 'mcp-aio.task-archive-trust-store', fingerprints: [r542ActiveFingerprint] }))
    const r542Verify = await verifyTaskArchiveStream(r542StreamPath, { trustStore: r542TrustStorePath })
    assert.equal(r542Verify.ok, true, JSON.stringify(r542Verify.issues))
    assert.equal(r542Verify.files, r542Export.files)
    assert.equal(r542Verify.bytes, r542Export.bytes)
    assert.equal(r542Verify.packageSignatureValid, true)
    assert.equal(r542Verify.keyChain.valid, true, JSON.stringify(r542Verify.keyChain.issues))
    assert.equal(r542Verify.keyChain.keyCount, 4)
    assert.equal(r542Verify.trustStore.present, true)
    assert.equal(r542Verify.trustStore.matched, true)
    assert.equal(r542Verify.trustStore.valid, true)
    const r542WrongTrustPath = join(r540Dir, 'r542-wrong-trust.json')
    await writeFile(r542WrongTrustPath, JSON.stringify({ version: 1, fingerprints: ['ed25519:000000000000000000000000'] }))
    const r542WrongTrust = await verifyTaskArchiveStream(r542StreamPath, { trustStore: r542WrongTrustPath })
    assert.equal(r542WrongTrust.ok, false)
    assert.ok(r542WrongTrust.errorCodes.includes('TASK_ARCHIVE_TRUST_STORE_MISMATCH'))
    const r542BadTrustPath = join(r540Dir, 'r542-bad-trust.json')
    await writeFile(r542BadTrustPath, JSON.stringify({ version: 1, fingerprints: [] }))
    const r542BadTrust = await verifyTaskArchiveStream(r542StreamPath, { trustStore: r542BadTrustPath })
    assert.equal(r542BadTrust.ok, false)
    assert.ok(r542BadTrust.errorCodes.includes('TASK_ARCHIVE_TRUST_STORE_INVALID'))
    const r542CliVerify = spawnSync(r539Tsx, ['scripts/task-archive-stream.mts', '--verify', r542StreamPath, '--trust-store', r542TrustStorePath, '--json'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r542CliVerify.status, 0, r542CliVerify.stderr || r542CliVerify.stdout)
    const r542CliVerifyJson = JSON.parse(r542CliVerify.stdout) as { ok: boolean; files: number; trustStore: { matched: boolean } }
    assert.equal(r542CliVerifyJson.ok, true)
    assert.equal(r542CliVerifyJson.files, r542Export.files)
    assert.equal(r542CliVerifyJson.trustStore.matched, true)
    const r542StreamBytes = await readFile(r542StreamPath)
    const r542Corrupted = Buffer.from(r542StreamBytes)
    const r542CorruptAt = Math.min(r542Corrupted.length - 8, Math.max(64, Math.floor(r542Corrupted.length * 0.6)))
    r542Corrupted[r542CorruptAt] = (r542Corrupted[r542CorruptAt]! ^ 0xff) & 0xff
    const r542CorruptPath = join(r540Dir, 'archive-corrupted.stream')
    await writeFile(r542CorruptPath, r542Corrupted)
    const r542CorruptVerify = await verifyTaskArchiveStream(r542CorruptPath)
    assert.equal(r542CorruptVerify.ok, false)
    assert.ok(r542CorruptVerify.errorCodes.length > 0)
    assert.ok(r542CorruptVerify.errorCodes.some((code) => code.includes('TASK_ARCHIVE_STREAM_') || code.includes('TASK_ARCHIVE_PACKAGE_') || code.includes('TASK_ARCHIVE_SEGMENT_') || code.includes('TASK_ARCHIVE_MANIFEST_')), `unexpected codes ${r542CorruptVerify.errorCodes.join(',')}`)
    const r542TruncatedPath = join(r540Dir, 'archive-truncated.stream')
    await writeFile(r542TruncatedPath, r542StreamBytes.subarray(0, Math.floor(r542StreamBytes.length * 0.55)))
    const r542InterruptedTarget = join(r540Dir, 'r542-interrupted', 'observability-tasks-archive')
    const r542Interrupted = await importTaskArchiveStream(r542TruncatedPath, r542InterruptedTarget)
    assert.equal(r542Interrupted.ok, false)
    assert.ok(r542Interrupted.errorCodes.includes('TASK_ARCHIVE_STREAM_TRUNCATED'), `expected truncated code, got ${r542Interrupted.errorCodes.join(',')}`)
    assert.equal(r542Interrupted.imported, null)
    assert.equal(existsSync(r542InterruptedTarget), false, 'interrupted import must not leave a target directory')
    assert.equal(existsSync(join(r540Dir, 'r542-interrupted')), false, 'interrupted import must not leave files beside the target')
    const r542CliTruncated = spawnSync(r539Tsx, ['scripts/task-archive-stream.mts', '--import', r542TruncatedPath, '--out', r542InterruptedTarget, '--json'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r542CliTruncated.status, 1)
    assert.equal(existsSync(r542InterruptedTarget), false)
    const r542ImportTarget = join(r540Dir, 'r542-imported', 'observability-tasks-archive')
    const r542Imported = await importTaskArchiveStream(r542StreamPath, r542ImportTarget, { trustStore: r542TrustStorePath })
    assert.equal(r542Imported.ok, true, JSON.stringify(r542Imported.issues))
    assert.equal(r542Imported.imported?.imported, true)
    assert.equal(r542Imported.imported?.files, r542Export.files)
    const r542ImportedManifest = await readTaskArchiveManifest(r542ImportTarget)
    assert.ok(r542ImportedManifest.manifest)
    assert.equal(taskArchiveManifestHash(r542ImportedManifest.manifest!), r542Export.manifestHash)
    const r542ImportedEntries = await readTaskArchiveEntries(r542ImportTarget, {}, {})
    assert.ok(r542ImportedEntries.entries.some((entry) => String(entry.task.id) === 'otk_r540_b'))
    const r542ImportAgain = await importTaskArchiveStream(r542StreamPath, r542ImportTarget)
    assert.equal(r542ImportAgain.ok, false)
    assert.ok(r542ImportAgain.errorCodes.includes('TASK_ARCHIVE_STREAM_TARGET_EXISTS'))
    const r542CliImportTarget = join(r540Dir, 'r542-cli-imported', 'observability-tasks-archive')
    const r542CliImport = spawnSync(r539Tsx, ['scripts/task-archive-stream.mts', '--import', r542StreamPath, '--out', r542CliImportTarget, '--trust-store', r542TrustStorePath, '--json'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r542CliImport.status, 0, r542CliImport.stderr || r542CliImport.stdout)
    const r542CliImportJson = JSON.parse(r542CliImport.stdout) as { ok: boolean; imported: { imported: boolean; files: number } }
    assert.equal(r542CliImportJson.ok, true)
    assert.equal(r542CliImportJson.imported.imported, true)

    // R543: AES-256-GCM encrypted stream with trust-store key, wrong key, key rotation policy and resumable import from offset.
    const r543Now = Date.now()
    const r543Key1 = Buffer.from('11'.repeat(32), 'hex').toString('base64')
    const r543Key2 = Buffer.from('22'.repeat(32), 'hex').toString('base64')
    const r543Key3 = Buffer.from('33'.repeat(32), 'hex').toString('base64')
    const r543TrustPath = join(r540Dir, 'r543-trust-store.json')
    const r543Trust = {
      version: 1, kind: 'mcp-aio.task-archive-trust-store', fingerprints: [r542ActiveFingerprint],
      encryptionKeyId: 'enc-1', encryptionKey: r543Key1,
      rotationPolicy: { maxAgeDays: 30, rotateAfterDays: 30, graceDays: 7, requireRotation: false, rotatedAt: new Date(r543Now).toISOString() },
    }
    await writeFile(r543TrustPath, JSON.stringify(r543Trust))
    const r543StreamPath = join(r540Dir, 'archive-encrypted.stream')
    const r543Export = await exportTaskArchiveStream(r540Archive, r543StreamPath, { trustStore: r543TrustPath, nowMs: r543Now })
    assert.equal(r543Export.ok, true)
    assert.equal(r543Export.encrypted, true)
    assert.equal(r543Export.encryptionKeyId, 'enc-1')
    const r543RawBytes = await readFile(r543StreamPath)
    assert.equal(r543RawBytes.includes(Buffer.from('otk_r540_b')), false, 'encrypted stream must not leak archive payload bytes')
    const r543Verified = await verifyTaskArchiveStream(r543StreamPath, { trustStore: r543TrustPath, nowMs: r543Now })
    assert.equal(r543Verified.ok, true, JSON.stringify(r543Verified.issues))
    assert.equal(r543Verified.encrypted, true)
    assert.equal(r543Verified.encryptionKeyId, 'enc-1')
    assert.equal(r543Verified.trustStore.encryptionKeyFound, true)
    const r543WrongKeyPath = join(r540Dir, 'r543-wrong-key.json')
    await writeFile(r543WrongKeyPath, JSON.stringify({ ...r543Trust, encryptionKey: r543Key2 }))
    const r543WrongKey = await verifyTaskArchiveStream(r543StreamPath, { trustStore: r543WrongKeyPath, nowMs: r543Now })
    assert.equal(r543WrongKey.ok, false)
    assert.ok(r543WrongKey.errorCodes.includes('TASK_ARCHIVE_STREAM_DECRYPT_FAILED'), `expected decrypt failure, got ${r543WrongKey.errorCodes.join(',')}`)
    const r543NoKey = await verifyTaskArchiveStream(r543StreamPath, { trustStore: r542TrustStorePath, nowMs: r543Now })
    assert.equal(r543NoKey.ok, false)
    assert.ok(r543NoKey.errorCodes.includes('TASK_ARCHIVE_TRUST_STORE_ENCRYPTION_KEY_MISSING'))
    const r543NormalizedTrust = normalizeTaskArchiveTrustStore(r543Trust)
    assert.equal(r543NormalizedTrust.ok, true)
    if (!r543NormalizedTrust.ok) throw new Error('trust store failed')
    const r543RotationBefore = checkTaskArchiveTrustStoreRotation(r543NormalizedTrust.store, r543Now + 31 * 86_400_000)
    assert.equal(r543RotationBefore.due, true)
    const r543Rotated = rotateTaskArchiveTrustStoreKey(r543Trust, { nowMs: r543Now + 31 * 86_400_000, newKeyId: 'enc-2', newKey: r543Key2 })
    assert.equal(r543Rotated.ok, true)
    if (!r543Rotated.ok) throw new Error('rotation failed')
    assert.equal(r543Rotated.store.encryptionKeyId, 'enc-2')
    assert.equal(r543Rotated.store.encryptionKeys?.find((key) => key.id === 'enc-1')?.status, 'previous')
    const r543RotatedPath = join(r540Dir, 'r543-trust-rotated.json')
    await writeFile(r543RotatedPath, JSON.stringify(r543Rotated.store))
    const r543OldWithinGrace = await verifyTaskArchiveStream(r543StreamPath, { trustStore: r543RotatedPath, nowMs: r543Now + 31 * 86_400_000 })
    assert.equal(r543OldWithinGrace.ok, true, JSON.stringify(r543OldWithinGrace.issues))
    const r543OldAfterGrace = await verifyTaskArchiveStream(r543StreamPath, { trustStore: r543RotatedPath, nowMs: r543Now + 39 * 86_400_000 })
    assert.equal(r543OldAfterGrace.ok, false)
    assert.ok(r543OldAfterGrace.errorCodes.includes('TASK_ARCHIVE_TRUST_STORE_KEY_EXPIRED'), `expected expired key, got ${r543OldAfterGrace.errorCodes.join(',')}`)
    const r543Stream2Path = join(r540Dir, 'archive-encrypted-key2.stream')
    const r543Export2 = await exportTaskArchiveStream(r540Archive, r543Stream2Path, { trustStore: r543RotatedPath, nowMs: r543Now + 31 * 86_400_000 })
    assert.equal(r543Export2.ok, true)
    assert.equal(r543Export2.encryptionKeyId, 'enc-2')
    const r543Verify2 = await verifyTaskArchiveStream(r543Stream2Path, { trustStore: r543RotatedPath, nowMs: r543Now + 31 * 86_400_000 })
    assert.equal(r543Verify2.ok, true, JSON.stringify(r543Verify2.issues))
    const r543PolicyStore = { ...r543Trust, rotationPolicy: { ...r543Trust.rotationPolicy, requireRotation: true, rotatedAt: new Date(r543Now - 40 * 86_400_000).toISOString() } }
    const r543PolicyExport = await exportTaskArchiveStream(r540Archive, join(r540Dir, 'archive-policy.stream'), { trustStore: r543PolicyStore as unknown as TaskArchiveTrustStore, nowMs: r543Now }).catch((error: unknown) => error)
    assert.ok(r543PolicyExport instanceof Error && /rotation/i.test(String((r543PolicyExport as { message?: string }).message)), 'rotation policy blocks export with an old key')
    const r543ResumeTarget = join(r540Dir, 'r543-resumed', 'observability-tasks-archive')
    const r543Interrupted = await importTaskArchiveStreamResumable(r543StreamPath, r543ResumeTarget, { trustStore: r543TrustPath, nowMs: r543Now, simulateInterruptAfterBytes: 100 })
    assert.equal(r543Interrupted.ok, false)
    assert.equal(r543Interrupted.interrupted, true, JSON.stringify({ codes: r543Interrupted.errorCodes, issues: r543Interrupted.issues, next: r543Interrupted.nextOffset, streamBytes: r543Interrupted.streamBytes }))
    assert.ok(r543Interrupted.nextOffset > 0)
    assert.equal(existsSync(r543ResumeTarget), false)
    assert.ok(r543Interrupted.checkpointFile && existsSync(r543Interrupted.checkpointFile), 'interrupted import keeps its checkpoint')
    const r543Resumed = await importTaskArchiveStreamResumable(r543StreamPath, r543ResumeTarget, { trustStore: r543TrustPath, nowMs: r543Now, resume: true })
    assert.equal(r543Resumed.ok, true, JSON.stringify(r543Resumed.issues))
    assert.equal(r543Resumed.resumed, true)
    assert.equal(r543Resumed.resumedFromOffset, r543Interrupted.nextOffset)
    assert.ok(r543Resumed.bytesReadFromStream < r543Resumed.streamBytes, 'resume reads only the remaining bytes from the stream')
    assert.equal(r543Resumed.imported?.imported, true)
    const r543ResumedManifest = await readTaskArchiveManifest(r543ResumeTarget)
    assert.equal(taskArchiveManifestHash(r543ResumedManifest.manifest!), r543Export.manifestHash)
    assert.equal(existsSync(String(r543Interrupted.checkpointFile)), false, 'successful resume removes its checkpoint')
    // Resume after key rotation: stream encrypted with enc-2, interrupted, trust store rotated to enc-3, resume succeeds in grace period.
    const r543ResumeTarget2 = join(r540Dir, 'r543-resumed-rotated', 'observability-tasks-archive')
    const r543Interrupted2 = await importTaskArchiveStreamResumable(r543Stream2Path, r543ResumeTarget2, { trustStore: r543RotatedPath, nowMs: r543Now + 31 * 86_400_000, simulateInterruptAfterBytes: 100 })
    assert.equal(r543Interrupted2.interrupted, true)
    const r543RotatedAgain = rotateTaskArchiveTrustStoreKey(r543Rotated.store, { nowMs: r543Now + 32 * 86_400_000, newKeyId: 'enc-3', newKey: r543Key3 })
    assert.equal(r543RotatedAgain.ok, true)
    if (!r543RotatedAgain.ok) throw new Error('rotation 2 failed')
    const r543RotatedAgainPath = join(r540Dir, 'r543-trust-rotated2.json')
    await writeFile(r543RotatedAgainPath, JSON.stringify(r543RotatedAgain.store))
    const r543ResumedAfterRotation = await importTaskArchiveStreamResumable(r543Stream2Path, r543ResumeTarget2, { trustStore: r543RotatedAgainPath, nowMs: r543Now + 32 * 86_400_000, resume: true })
    assert.equal(r543ResumedAfterRotation.ok, true, JSON.stringify(r543ResumedAfterRotation.issues))
    assert.equal(r543ResumedAfterRotation.trustStore.encryptionKeyFound, true)

    // R544: envelope encryption with multiple recipients, unauthorized recipient, auto rotation with audit and progress during import/rotation.
    const r544KeyAlice = Buffer.from('44'.repeat(32), 'hex')
    const r544KeyBob = Buffer.from('55'.repeat(32), 'hex')
    const r544KeyMallory = Buffer.from('66'.repeat(32), 'hex')
    const r544Wrapped = wrapTaskArchiveEnvelopeDataKey(Buffer.alloc(32, 7), r544KeyAlice, 'alice')
    assert.equal(r544Wrapped.id, 'alice')
    assert.deepEqual(unwrapTaskArchiveEnvelopeDataKey(r544Wrapped.encryptedKey, r544KeyAlice), Buffer.alloc(32, 7))
    assert.equal(unwrapTaskArchiveEnvelopeDataKey(r544Wrapped.encryptedKey, r544KeyBob), null)
    const r544Trust = {
      version: 1, kind: 'mcp-aio.task-archive-trust-store', fingerprints: [r542ActiveFingerprint],
      encryptionKeyId: 'enc-a', encryptionKey: r544KeyAlice.toString('base64'),
      recipients: [{ id: 'alice', key: r544KeyAlice.toString('base64') }, { id: 'bob', key: r544KeyBob.toString('base64') }],
      rotationPolicy: { autoRotate: true, maxAgeDays: 7, rotateAfterDays: 7, graceDays: 7, rotatedAt: new Date(r543Now - 8 * 86_400_000).toISOString() },
    }
    const r544TrustPath = join(r540Dir, 'r544-trust.json')
    await writeFile(r544TrustPath, JSON.stringify(r544Trust))
    const r544AutoRotated = await autoRotateTaskArchiveTrustStoreKey(r544Trust, { nowMs: r543Now, newKeyId: 'enc-env-auto', newKey: '77'.repeat(32) })
    assert.equal(r544AutoRotated.ok, true)
    if (!r544AutoRotated.ok) throw new Error('auto rotate failed')
    assert.equal(r544AutoRotated.rotated, true)
    assert.equal(r544AutoRotated.audit?.event, 'observability.task-archive.trust-store.auto_rotated')
    assert.equal(r544AutoRotated.audit?.trigger, 'schedule')
    assert.equal(r544AutoRotated.activeKeyId, 'enc-env-auto')
    assert.ok((r544AutoRotated.store.rotationHistory ?? []).length >= 1, 'auto rotation must append rotationHistory')
    const r544AutoNotDue = await autoRotateTaskArchiveTrustStoreKey(r544AutoRotated.store, { nowMs: r543Now })
    assert.equal(r544AutoNotDue.ok, true)
    if (!r544AutoNotDue.ok) throw new Error('auto rotate check failed')
    assert.equal(r544AutoNotDue.rotated, false)
    const r544AutoDisabled = await autoRotateTaskArchiveTrustStoreKey({ ...r544Trust, rotationPolicy: { ...r544Trust.rotationPolicy, autoRotate: false } }, { nowMs: r543Now })
    assert.equal(r544AutoDisabled.ok, true)
    if (!r544AutoDisabled.ok) throw new Error('auto rotate disabled check failed')
    assert.equal(r544AutoDisabled.rotated, false)
    const r544StreamPath = join(r540Dir, 'archive-envelope.stream')
    const r544Export = await exportTaskArchiveStream(r540Archive, r544StreamPath, { trustStore: r544TrustPath, nowMs: r543Now })
    assert.equal(r544Export.ok, true)
    assert.equal(r544Export.encrypted, true)
    assert.equal(r544Export.envelope, true)
    assert.deepEqual(r544Export.envelopeRecipients, ['alice', 'bob'])
    const r544RawBytes = await readFile(r544StreamPath)
    assert.equal(r544RawBytes.includes(Buffer.from('otk_r540_b')), false, 'envelope stream must not leak plaintext')
    const r544AliceOnlyPath = join(r540Dir, 'r544-alice.json')
    const r544BobOnlyPath = join(r540Dir, 'r544-bob.json')
    const r544MalloryPath = join(r540Dir, 'r544-mallory.json')
    await writeFile(r544AliceOnlyPath, JSON.stringify({ version: 1, kind: 'mcp-aio.task-archive-trust-store', fingerprints: [r542ActiveFingerprint], recipients: [{ id: 'alice', key: r544KeyAlice.toString('base64') }] }))
    await writeFile(r544BobOnlyPath, JSON.stringify({ version: 1, kind: 'mcp-aio.task-archive-trust-store', fingerprints: [r542ActiveFingerprint], recipients: [{ id: 'bob', key: r544KeyBob.toString('base64') }] }))
    await writeFile(r544MalloryPath, JSON.stringify({ version: 1, kind: 'mcp-aio.task-archive-trust-store', fingerprints: [r542ActiveFingerprint], recipients: [{ id: 'mallory', key: r544KeyMallory.toString('base64') }] }))
    const r544VerifiedAlice = await verifyTaskArchiveStream(r544StreamPath, { trustStore: r544AliceOnlyPath, nowMs: r543Now })
    assert.equal(r544VerifiedAlice.ok, true, JSON.stringify(r544VerifiedAlice.issues))
    assert.equal(r544VerifiedAlice.envelope, true)
    assert.deepEqual(r544VerifiedAlice.envelopeRecipients, ['alice', 'bob'])
    const r544VerifiedBob = await verifyTaskArchiveStream(r544StreamPath, { trustStore: r544BobOnlyPath, nowMs: r543Now })
    assert.equal(r544VerifiedBob.ok, true, JSON.stringify(r544VerifiedBob.issues))
    assert.equal(r544VerifiedBob.envelope, true)
    const r544VerifiedMallory = await verifyTaskArchiveStream(r544StreamPath, { trustStore: r544MalloryPath, nowMs: r543Now })
    assert.equal(r544VerifiedMallory.ok, false)
    assert.ok(r544VerifiedMallory.errorCodes.includes('TASK_ARCHIVE_ENVELOPE_RECIPIENT_UNAUTHORIZED'), `expected unauthorized recipient, got ${r544VerifiedMallory.errorCodes.join(',')}`)
    const r544ImportTarget = join(r540Dir, 'r544-import-alice', 'observability-tasks-archive')
    const r544Imported = await importTaskArchiveStream(r544StreamPath, r544ImportTarget, { trustStore: r544AliceOnlyPath })
    assert.equal(r544Imported.ok, true, JSON.stringify(r544Imported.issues))
    assert.equal(r544Imported.imported?.imported, true)
    const r544ImportedManifest = await readTaskArchiveManifest(r544ImportTarget)
    assert.equal(taskArchiveManifestHash(r544ImportedManifest.manifest!), r544Export.manifestHash)
    const r544InterruptedTarget = join(r540Dir, 'r544-resume', 'observability-tasks-archive')
    const r544Interrupted = await importTaskArchiveStreamResumable(r544StreamPath, r544InterruptedTarget, { trustStore: r544AliceOnlyPath, nowMs: r543Now, simulateInterruptAfterBytes: 120 })
    assert.equal(r544Interrupted.interrupted, true)
    assert.ok(r544Interrupted.progress!.offset > 0 && r544Interrupted.progress!.offset < r544Interrupted.progress!.streamBytes, 'interrupted progress offset must be partial')
    assert.ok(r544Interrupted.progress!.percent > 0 && r544Interrupted.progress!.percent < 100, `interrupted percent must be partial, got ${r544Interrupted.progress!.percent}`)
    assert.ok(existsSync(String(r544Interrupted.checkpointFile)), 'interrupted import must keep checkpoint')
    // Rotate trust store key while import is interrupted; old recipient still works on resume.
    const r544RotatedDuring = await autoRotateTaskArchiveTrustStoreKey(r544Trust, { nowMs: r543Now, force: true, newKeyId: 'enc-during', newKey: '88'.repeat(32) })
    assert.equal(r544RotatedDuring.ok, true)
    if (!r544RotatedDuring.ok) throw new Error('rotation during import failed')
    assert.equal(r544RotatedDuring.audit?.trigger, 'manual')
    const r544RotatedDuringPath = join(r540Dir, 'r544-trust-rotated-during.json')
    await writeFile(r544RotatedDuringPath, JSON.stringify(r544RotatedDuring.store))
    const r544Resumed = await importTaskArchiveStreamResumable(r544StreamPath, r544InterruptedTarget, { trustStore: r544RotatedDuringPath, nowMs: r543Now, resume: true })
    assert.equal(r544Resumed.ok, true, JSON.stringify(r544Resumed.issues))
    assert.equal(r544Resumed.resumed, true)
    assert.equal(r544Resumed.imported?.imported, true)
    assert.equal(r544Resumed.progress!.percent, 100)
    assert.equal(r544Resumed.progress!.offset, r544Resumed.progress!.streamBytes)
    assert.ok(r544Resumed.progress!.segmentsTotal >= 1)
    assert.equal(r544Resumed.progress!.segmentsCompleted, r544Resumed.progress!.segmentsTotal)
    const r544CliEnvelopeTarget = join(r540Dir, 'r544-cli', 'observability-tasks-archive')
    const r544CliEnvelope = spawnSync(r539Tsx, ['scripts/task-archive-stream.mts', '--import', r544StreamPath, '--out', r544CliEnvelopeTarget, '--trust-store', r544BobOnlyPath, '--json'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(r544CliEnvelope.status, 0, r544CliEnvelope.stderr || r544CliEnvelope.stdout)
  } finally {
    await rm(r539Dir, { recursive: true, force: true })
  }
}

console.log('PASS trace-anomaly tests (healthy baseline, call-rate spike, error surge, policy denial probe, P95 latency regression, filters, R519 tool read model, R520 recommendations/feedback/export, R521 feedback list/insights/pattern, R522 effect measurement/tasks, R523 post-evidence trend/regressions, R524 verification/regression summary, R525 composite ordering/P95 reopen/edge fixes, R527 SLA escalation/reminders/effectiveness, R528 routing/level-2/digest/effectiveness alert/exports, R529 SLA channels/templates/quiet-hours/dedupe/digest MD, osiris feedback loop, effectiveness decline event, R530 SLA retry/backoff/dead-letter queue and osiris task loop metric, R531 queue metrics/history/aging/bulk requeue and osiris stalled alert, R532 stall escalation/day reminder/quiet-hours, signed metrics export chain, R534 offline verify/retention/streaming rows, R535 stable cursor, >100 pages, batch verifier and task retention, R536 cursor context binding, directory verifier report and task archive, R537 archive rotation/restore, recursive signed verifier and cursor v3 compatibility, R538 gzip archive manifest/integrity, batch signed report CLI/--verify-report, audit cursor/export and orphan plans, R539 Ed25519 manifest signing/replacement detection and --verify-report key/fingerprint with error summaries, R540 key rotation/anchor key history and offline archive package build/verify/import, R544 envelope multi-recipient/auto rotation/import progress)')
