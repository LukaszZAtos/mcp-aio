/**
 * R571: import boundaries for the modules split out of server-core.ts and the
 * loose-any removal in server-core.ts. Run from console/:
 *   npx tsx tests/r571-module-boundaries.test.ts
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (relative: string) => readFileSync(join(consoleRoot, relative), 'utf8')

const core = read('server-core.ts')
const modules: Record<string, { exports: string[]; minLines: number }> = {
  'src/server/request-middleware.ts': {
    minLines: 300,
    exports: ['createRequestGuard', 'createRequestBodyParser', 'gzipAssets', 'contentTypeFor', 'startupDiag', 'SUPPORTED_REQUEST_ENCODINGS'],
  },
  'src/server/health-helpers.ts': {
    minLines: 80,
    exports: ['createMcpClient', 'markFeedbackEntryForRead', 'readProfileTokenCostArtifact', 'isValidChangedSinceRef', 'changedFilesForHealthRef', 'unavailableCodeHealthActions'],
  },
  'src/server/http-lifecycle.ts': {
    minLines: 60,
    exports: ['applyHttpServerRequestLimits', 'listenWithUpstreamReprobe', 'consoleBindHost', 'serveConsoleClient'],
  },
  'src/server/observability-helpers.ts': {
    minLines: 150,
    exports: ['createObservabilityHelpers', 'R569Deps'],
  },
  'src/server/task-stall-helpers.ts': {
    minLines: 250,
    exports: ['createTaskStallHelpers', 'R569Deps', 'OSIRIS_STALL_ALERTS_MAX', 'OSIRIS_STALL_DAILY_KEY_MAX_AGE_MS'],
  },
  'src/server/sla-metrics-helpers.ts': {
    minLines: 250,
    exports: ['createSlaMetricsHelpers', 'R569Deps', 'SlaMetricsChainState'],
  },
  'src/server/retention-helpers.ts': {
    minLines: 1500,
    exports: ['createRetentionHelpers', 'R569Deps', 'RetentionScheduleConfig', 'RetentionRuntimeState'],
  },
  'src/server/task-sla-helpers.ts': {
    minLines: 220,
    exports: ['createTaskSlaHelpers', 'R569Deps'],
  },
  'src/server/task-observability-helpers.ts': {
    minLines: 500,
    exports: ['createTaskObservabilityHelpers', 'R569Deps'],
  },
  'src/server/header-compatibility-helpers.ts': {
    minLines: 450,
    exports: ['createHeaderCompatibilityHelpers', 'R569Deps'],
  },
  'src/server/retention-audit-helpers.ts': {
    minLines: 300,
    exports: ['createRetentionAuditHelpers', 'R569Deps', 'RetentionAuditView'],
  },
  'src/server/token-budget-helpers.ts': {
    minLines: 90,
    exports: ['createTokenBudgetHelpers', 'R569Deps'],
  },
  'src/server/config-audit-helpers.ts': {
    minLines: 120,
    exports: ['createConfigAuditHelpers', 'R569Deps'],
  },
}

for (const [file, spec] of Object.entries(modules)) {
  assert.ok(existsSync(join(consoleRoot, file)), `${file} exists`)
  const source = read(file)
  const lines = source.split('\n').length
  assert.ok(lines >= spec.minLines, `${file} holds ${lines} lines, expected at least ${spec.minLines}`)
  assert.ok(!/@ts-nocheck/.test(source), `${file} must not use @ts-nocheck`)
  assert.ok(!/from ['"][^'"]*server-core(\.js)?['"]/.test(source), `${file} must not import server-core`)
  assert.ok(!/from ['"][^'"]*\/server(\.js)?['"]/.test(source), `${file} must not import server`)
  assert.ok(!/r569-routes-/.test(source), `${file} must not import route modules`)
  assert.ok(!/import\(\s*['"][^'"]*server-core/.test(source), `${file} must not dynamically import server-core`)
  for (const name of spec.exports) {
    assert.ok(new RegExp(`export\\s+(?:async\\s+)?(?:function|const|interface)\\s+${name}\\b`).test(source), `${file} exports ${name}`)
  }
  assert.ok(core.includes(`from './${file.replace(/\.ts$/, '.js')}'`), `server-core imports ${file}`)
}

// server-core must stay the coordinator, not carry any loose any.
const anyLines = core
  .split('\n')
  .map((line, index) => ({ line: index + 1, text: line.replace(/\/\/.*$/, '').replace(/'(?:[^'\\]|\\.)*'/g, "''").replace(/"(?:[^"\\]|\\.)*"/g, '""') }))
  .filter(({ text }) => /\bany\b/.test(text))
assert.deepEqual(anyLines, [], `server-core.ts has loose any types: ${anyLines.map((entry) => entry.line).join(', ')}`)
assert.ok(!/@ts-nocheck/.test(core), 'server-core.ts must not use @ts-nocheck')

const coreLines = core.split('\n').length
assert.ok(coreLines < 5000, `server-core.ts has ${coreLines} lines, expected below 5000 after the R574 split`)
const routeRegistrations = core.match(/await \(await import\('\.\/src\/server\/routes\/r569-routes-[^']+'\)\)\.register\(/g) ?? []
assert.equal(routeRegistrations.length, 43, 'all 43 route modules stay dynamic imports registered by server-core')

const entry = read('server.ts')
assert.ok(/const core = await import\('\.\/server-core\.js'\)/.test(entry), 'server.ts loads server-core dynamically')
assert.ok(!/^import\s+[^t].*server-core/m.test(entry), 'server.ts has no static value import of server-core')

// Retention prune callback is typed now (the last loose any in server-core).
assert.ok(core.includes('executeRetentionPruneRun: (...args: [RetentionPruneRunInput]) => executeRetentionPruneRun(...args)'), 'retention prune callback uses the typed input')
assert.ok(core.includes('interface RetentionPruneRunInput'), 'RetentionPruneRunInput type exists')

// R572: observability and task helpers are created with typed R569Deps objects.
for (const [file, factory, argNames] of [
  ['src/server/observability-helpers.ts', 'createObservabilityHelpers', ['stores', 'slaDelivery', 'maxHistoryFileBytes', 'listTasksWithTrends']],
  ['src/server/task-stall-helpers.ts', 'createTaskStallHelpers', ['stores', 'slaDelivery', 'maxHistoryFileBytes', 'osirisStallAlertFile']],
  ['src/server/sla-metrics-helpers.ts', 'createSlaMetricsHelpers', ['stores', 'slaDelivery', 'slaMetricsExportsDir', 'slaMetricsChainFile', 'maxHistoryFileBytes', 'loadSlaMetricsExport']],
  ['src/server/retention-helpers.ts', 'createRetentionHelpers', ['stores', 'slaDelivery', 'maxHistoryFileBytes', 'osirisStallAlertFile', 'readSlaMetricsChainState', 'readTaskArchiveResignState', 'retentionRuntime']],
  ['src/server/task-sla-helpers.ts', 'createTaskSlaHelpers', ['stores', 'slaDelivery', 'currentTaskSurfacePin', 'emitTaskOtel', 'maybeEmitSlaDigest', 'maybeEmitOsirisStalled']],
  ['src/server/task-observability-helpers.ts', 'createTaskObservabilityHelpers', ['stores', 'ownerAccessFor']],
  ['src/server/header-compatibility-helpers.ts', 'createHeaderCompatibilityHelpers', ['stores', 'externalMcpSessions']],
  ['src/server/retention-audit-helpers.ts', 'createRetentionAuditHelpers', ['stores', 'parseRetentionTimeValue']],
  ['src/server/token-budget-helpers.ts', 'createTokenBudgetHelpers', ['stores']],
  ['src/server/config-audit-helpers.ts', 'createConfigAuditHelpers', ['stores', 'notifyAlertResourceUpdated']],
] as const) {
  const source = read(file)
  const iface = source.slice(source.indexOf('export interface R569Deps'), source.indexOf('}', source.indexOf('export interface R569Deps')) + 1)
  for (const arg of argNames) assert.ok(iface.includes(arg), `${file} R569Deps declares ${arg}`)
  assert.ok(!/\bany\b/.test(iface.replace(/\/\/.*$/gm, '')), `${file} R569Deps has no loose any`)
  assert.ok(core.includes(`} = ${factory}(`) || core.includes(`} = ${factory}({`), `server-core calls ${factory}`)
}

console.log(`PASS R571/R572/R573/R574 module boundaries: server-core ${coreLines} lines, 13 helper/middleware modules, typed R569Deps, 43 dynamic route imports, no loose any`)
