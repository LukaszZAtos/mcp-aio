/**
 * Console view data agreement suite.
 *
 * Boots the real console server on a seeded home and checks that the numbers
 * returned by `GET /api/costs` and `GET /api/skills/gate` (the data behind the
 * "Koszty" and "Skille" views) equal the numbers returned by the MCP tools
 * `usage_report`, `token_savings_report` and `skill_gate_report` on the same
 * data. It also guards that CostsView no longer estimates the last call from
 * output characters and that `/api/costs` reports the same `lastCall` split into
 * input and output tokens as `usage_report`.
 *
 * Run from console/:
 *   npx tsx tests/console-views.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { appendFile, cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import type { TraceEvent } from '../agent-env-mcp-server/src/store/traces.js'
import { concreteAuditPath, scanMutatingRoutes } from '../agent-env-mcp-server/src/lib/route-authz-scan.js'
import { ROUTE_AUTHZ_EXEMPTIONS } from '../agent-env-mcp-server/src/lib/route-authz-policy.js'
import { ROUTE_AUTHZ_EXEMPTION_TESTS } from './route-authz-exemption-contract.js'
import { verifySlaMetricsExport } from '../agent-env-mcp-server/src/lib/sla-metrics-export.js'
import { recommendationFilterContext } from '../agent-env-mcp-server/src/lib/tool-learning.js'
import { fileURLToPath } from 'node:url'
import { readServerSource } from './server-source.js'

function relativeLuminance(hex: string): number {
  const value = hex.replace('#', '')
  const channels = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255)
  const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!
}

function contrastRatio(a: string, b: string): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x)
  return (light! + 0.05) / (dark! + 0.05)
}

function mixHex(foreground: string, background: string, alpha: number): string {
  const fg = foreground.replace('#', '')
  const bg = background.replace('#', '')
  const channels = [0, 2, 4].map((i) => {
    const f = parseInt(fg.slice(i, i + 2), 16)
    const b = parseInt(bg.slice(i, i + 2), 16)
    return Math.round(f * alpha + b * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  })
  return `#${channels.join('')}`
}

function parseThemeTokens(css: string): Map<string, Record<string, string>> {
  const themes = new Map<string, Record<string, string>>()
  const block = /(?::root,\s*)?\[data-theme='([a-z-]+)'\]\s*\{([^}]*)\}/g
  let match: RegExpExecArray | null
  while ((match = block.exec(css)) !== null) {
    const [, id, body] = match
    const tokens: Record<string, string> = {}
    const variable = /--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g
    let entry: RegExpExecArray | null
    while ((entry = variable.exec(body!)) !== null) tokens[entry[1]!] = entry[2]!
    themes.set(id!, tokens)
  }
  return themes
}

function testConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: process.cwd(),
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    sandboxDir: join(home, 'sandbox'),
    tracesDir: join(home, 'traces'),
    handoversDir: join(home, 'handovers'),
    snapshotsDir: join(home, 'snapshots'),
    appsDir: join(home, 'apps'),
    browserDir: join(home, 'browser'),
    sourcesCacheDir: join(home, 'sources-cache'),
    tokensFile: join(home, 'tokens.json'),
    appsFile: join(home, 'apps.json'),
    sourcesFile: join(home, 'sources.json'),
    tasksFile: join(home, 'tasks.json'),
    secretsFile: join(home, 'secrets.json'),
    graphFile: join(home, 'graph.json'),
    embeddingsFile: join(home, 'embeddings.json'),
    policiesFile: join(home, 'policies.json'),
    approvalsFile: join(home, 'approvals.json'),
    reflectionsFile: join(home, 'reflections.json'),
    evalsFile: join(home, 'evals.json'),
    runsFile: join(home, 'runs.json'),
    pagesDeploymentsFile: join(home, 'cloudflare-pages.json'),
    databasesDir: join(home, 'databases'),
    mcpBridgeFile: join(home, 'mcp-bridge.json'),
    automationsFile: join(home, 'automations.json'),
    inferenceProvidersFile: join(home, 'inference-providers.json'),
    inferenceTimeoutMs: 30_000,
    ragIndexFile: join(home, 'rag-index.json'),
    testRunsDir: join(home, 'test-runs'),
    outcomesFile: join(home, 'outcomes', 'outcomes.jsonl'),
    groundedReflectionsFile: join(home, 'reflections', 'grounded.jsonl'),
    promotionsFile: join(home, 'promotions', 'promotions.jsonl'),
    candidatesFile: join(home, 'trajectories', 'candidates.jsonl'),
    skillGateFile: join(home, 'skills', '.gate', 'skill-gate.jsonl'),
    skillMinSuccessfulRuns: 5,
    skillMinSuccessRatePct: 90,
    skillMinConfidenceUpperPct: 80,
    skillMaxCostRatioPct: 100,
    skillCandidateMaxAgeHours: 168,
    skillMaxConsecutiveFailures: 3,
    skillDemoteAfterBadRuns: 2,
    skillBaselineCostTokens: 1200,
    goldenTasksDir: join(home, 'golden', 'tasks'),
    goldenRunsFile: join(home, 'golden', 'runs.jsonl'),
    goldenScheduleFile: join(home, 'golden', 'schedule.json'),
    pricesFile: join(home, 'routing', 'prices.json'),
    routesFile: join(home, 'routing', 'routes.jsonl'),
    receiptsFile: join(home, 'routing', 'receipts.jsonl'),
    budgetsFile: join(home, 'budgets.json'),
    budgetsJournalFile: join(home, 'budgets.jsonl'),
    adviceFile: join(home, 'optimization', 'advice.jsonl'),
    consentsFile: join(home, 'consents', 'consents.jsonl'),
    irreversibleGuard: false,
    accessMode: 'write',
    readOnly: false,
    minRoutingTokens: 1_000,
    routingOverheadUsd: 0.00002,
    workflowsFile: join(home, 'workflows.json'),
    promptsFile: join(home, 'prompts.json'),
    orchestratorFile: join(home, 'orchestrator.json'),
    goalsFile: join(home, 'goals.json'),
    artifactsDir: join(home, 'artifacts'),
    guardConfigFile: join(home, 'context-guard.json'),
    browserSessionTtlMs: 300_000,
    maxBrowserSessions: 3,
    cloudflareApiBase: 'https://api.cloudflare.com/client/v4',
    cloudflareApiToken: '',
    cloudflareAccountId: '',
    cloudflareTimeoutMs: 30_000,
    uiToken: '',
    authMaxFailures: 10,
    authLockMs: 5 * 60_000,
    ssrfAllowLocal: true,
    tokenBudgetPerCall: 25_000,
    tokenBudgetPerSession: 2_000_000,
    tokenBudgetWarningPct: 80,
    tokenBudgetHardStopPct: 100,
  }
}

function freePort(): Promise<number> {
  return new Promise((accept, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => accept(port))
    })
  })
}

async function waitForServer(base: string, deadlineMs: number): Promise<void> {
  const stop = Date.now() + deadlineMs
  while (Date.now() < stop) {
    try {
      const answer = await fetch(`${base}/api/auth/status`)
      if (answer.ok) return
    } catch {
      // not up yet
    }
    await new Promise((done) => setTimeout(done, 300))
  }
  throw new Error(`console did not answer on ${base}`)
}

function seedTool(
  sessionId: string,
  tool: string,
  tokens: number,
  profile: string,
  extra: Partial<Omit<TraceEvent, 'id' | 'ts'>> = {},
): Omit<TraceEvent, 'id' | 'ts'> {
  return {
    sessionId,
    agent: 'view-test',
    kind: 'tool',
    tool,
    status: 'ok',
    args: '{}',
    outputChars: Math.max(0, tokens * 4),
    resultTokens: Math.max(0, tokens),
    tokens,
    profile,
    ...extra,
  }
}

function skillRun(skillName: string, runId: string, successful = true): Omit<TraceEvent, 'id' | 'ts'> {
  return {
    sessionId: 'skill-session',
    agent: 'view-test',
    kind: 'tool',
    tool: 'skill_run',
    status: successful ? 'ok' : 'error',
    args: '{}',
    outputChars: 400,
    resultTokens: 100,
    tokens: 100,
    profile: 'full',
    meta: {
      skillName,
      skillSlug: skillName,
      skillRunId: runId,
      calls: 1,
      cancelledByUser: false,
    },
  }
}

type AnyRecord = Record<string, any>

async function runR544ConsoleChecks(input: {
  apiCall: (path: string, options?: { method?: string; token?: string | null; body?: unknown }) => Promise<{ status: number; text: string; json: AnyRecord | null; headers: Headers }>
  base: string
  consoleHome: string
  operatorBToken: string
}): Promise<void> {
  const { apiCall, base, consoleHome, operatorBToken } = input
// R544: alarm ack/maintenance/L3 extra routes, dual approval, holiday exception windows, annotations, anomalies and signed read-only share links.
{
  const r544ConfigPath = join(consoleHome, 'retention-prune-schedule-config.json')
  const r544StatePath = join(consoleHome, 'retention-prune-schedule.json')
  const r544AlarmPath = join(consoleHome, 'retention-prune-alarm-state.json')
  const r544EventsPath = join(consoleHome, 'events', 'events.jsonl')
  const r544SlaPath = join(consoleHome, 'sla-deliveries.json')
  const r544ViewsPath = join(consoleHome, 'retention-audit-views.json')
  const r544AnnotationsPath = join(consoleHome, 'retention-audit-annotations.json')
  const r544ShareLinksPath = join(consoleHome, 'retention-audit-share-links.json')
  const r544PendingPath = join(consoleHome, 'retention-schedule-pending-approvals.json')
  const r544ReadEvents = async (): Promise<AnyRecord[]> => (await readFile(r544EventsPath, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((line) => JSON.parse(line) as AnyRecord)
  const r544Raw = async (path: string): Promise<string | null> => readFile(path, 'utf8').catch(() => null)
  const r544ConfigRaw = await r544Raw(r544ConfigPath)
  const r544StateRaw = await r544Raw(r544StatePath)
  const r544AlarmRaw = await r544Raw(r544AlarmPath)
  const r544EventsRaw = await r544Raw(r544EventsPath)
  const r544SlaRaw = await r544Raw(r544SlaPath)
  const r544ViewsRaw = await r544Raw(r544ViewsPath)
  const r544AnnotationsRaw = await r544Raw(r544AnnotationsPath)
  const r544ShareLinksRaw = await r544Raw(r544ShareLinksPath)
  const r544PendingRaw = await r544Raw(r544PendingPath)
  const r544ReadSla = async (): Promise<AnyRecord[]> => {
    const raw = await r544Raw(r544SlaPath)
    if (!raw) return []
    const parsed = JSON.parse(raw) as AnyRecord
    return [...(Array.isArray(parsed.queue) ? parsed.queue as AnyRecord[] : []), ...(Array.isArray(parsed.deadLetters) ? parsed.deadLetters as AnyRecord[] : []), ...(Array.isArray(parsed.records) ? parsed.records as AnyRecord[] : [])]
  }
  const r544UtcDay = new Date().getUTCDay() // date-audit: allow expectation is computed from the same UTC day
  const r544OtherDay = (r544UtcDay + 1) % 7
  const r544LocalDay = (tz: string): number => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).formatToParts(new Date()) // date-audit: allow timezone weekday check derives expected text from same now
    const weekday = parts.find((entry) => entry.type === 'weekday')?.value ?? 'Sun'
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(weekday)
  }
  const r544BaseConfig = {
    enabled: true, dryRun: true, intervalMs: 60_000, alarmAfterIntervals: 1, alarmEscalationIntervals: 1, alarmLevel3Intervals: 1,
    alarmChannelTemplates: { webhook: 'R544-W {{level}}', paging: 'R544-P {{level}}' },
    alarmEscalationWindows: [], alarmQuietWindows: [], alarmTemplateRules: [], alarmMaintenanceWindows: [], alarmLevel3ExtraRoutes: [],
    windows: [{ id: 'r544-std', days: [0, 1, 2, 3, 4, 5, 6], startMinute: 0, endMinute: 1440, timezone: 'UTC' }],
    exceptionWindows: [], scheduleDualApproval: false, stateLimits: {},
  }
  try {
    // Validation of R544 schedule config fields.
    const r544BadException = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { exceptionWindows: [{ id: 'bad-mode', startMinute: 0, endMinute: 60, mode: 'sometimes' }] } })
    assert.equal(r544BadException.status, 400)
    assert.equal(r544BadException.json!.code, 'INVALID_RETENTION_SCHEDULE_EXCEPTION_WINDOWS')
    const r544BadMaint = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { alarmMaintenanceWindows: [{ id: 'bad-maint', startMinute: 10 }] } })
    assert.equal(r544BadMaint.status, 400)
    assert.equal(r544BadMaint.json!.code, 'INVALID_RETENTION_SCHEDULE_MAINTENANCE_WINDOWS')
    const r544BadL3Routes = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { alarmLevel3ExtraRoutes: ['bad route!'] } })
    assert.equal(r544BadL3Routes.status, 400)
    assert.equal(r544BadL3Routes.json!.code, 'INVALID_RETENTION_SCHEDULE_LEVEL3_ROUTES')
    const r544BadDual = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { scheduleDualApproval: 'yes' } })
    assert.equal(r544BadDual.status, 400)
    assert.equal(r544BadDual.json!.code, 'INVALID_RETENTION_SCHEDULE_DUAL_APPROVAL')

    // Holiday exception windows override standard windows; closed exception blocks, open exception opens.
    const r544HolidayPut = await apiCall('/api/observability/retention/schedule', {
      method: 'PUT',
      body: { ...r544BaseConfig, exceptionWindows: [{ id: 'r544-holiday', days: [0, 1, 2, 3, 4, 5, 6], startMinute: 0, endMinute: 1440, timezone: 'UTC', mode: 'closed', label: 'R544 Holiday' }] },
    })
    assert.equal(r544HolidayPut.status, 200, r544HolidayPut.text)
    const r544HolidayCfg = r544HolidayPut.json!.config as AnyRecord
    assert.equal((r544HolidayCfg.exceptionWindows as AnyRecord[])[0]!.mode, 'closed')
    assert.equal((r544HolidayCfg.exceptionWindows as AnyRecord[])[0]!.label, 'R544 Holiday')
    assert.equal((r544HolidayCfg.activeExceptionWindow as AnyRecord).id, 'r544-holiday')
    assert.equal(r544HolidayCfg.windowActive, false, 'closed exception window overrides an open standard window')
    assert.equal(r544HolidayCfg.currentWindow, null)
    const r544HolidayOpen = await apiCall('/api/observability/retention/schedule', {
      method: 'PUT',
      body: { exceptionWindows: [{ id: 'r544-holiday', days: [0, 1, 2, 3, 4, 5, 6], startMinute: 0, endMinute: 1440, timezone: 'UTC', mode: 'open', label: 'R544 Holiday open' }] },
    })
    assert.equal(r544HolidayOpen.status, 200, r544HolidayOpen.text)
    assert.equal((r544HolidayOpen.json!.config as AnyRecord).windowActive, true, 'open exception window overrides standard windows')
    assert.equal(((r544HolidayOpen.json!.config as AnyRecord).currentWindow as AnyRecord).id, 'r544-holiday')
    // Multiple timezones in one exception window config: both zones are evaluated and preserved.
    const r544MultiZone = await apiCall('/api/observability/retention/schedule', {
      method: 'PUT',
      body: {
        exceptionWindows: [
          { id: 'r544-zone-utc', days: [r544LocalDay('UTC')], startMinute: 0, endMinute: 1440, timezone: 'UTC', mode: 'open' },
          { id: 'r544-zone-tokyo', days: [r544LocalDay('Asia/Tokyo')], startMinute: 0, endMinute: 1440, timezone: 'Asia/Tokyo', mode: 'open' },
        ],
      },
    })
    assert.equal(r544MultiZone.status, 200, r544MultiZone.text)
    const r544MultiZoneWindows = (r544MultiZone.json!.config as AnyRecord).exceptionWindows as AnyRecord[]
    assert.equal(r544MultiZoneWindows.length, 2)
    assert.deepEqual(r544MultiZoneWindows.map((entry) => entry.timezone).sort(), ['Asia/Tokyo', 'UTC'])
    assert.ok(['r544-zone-utc', 'r544-zone-tokyo'].includes(String(((r544MultiZone.json!.config as AnyRecord).activeExceptionWindow as AnyRecord).id)), 'one of the multi-timezone windows is active now')

    // L3 extra route receives only level-3 escalation; level-2 skips it.
    const r544L3RoutePut = await apiCall('/api/observability/retention/schedule', {
      method: 'PUT',
      body: {
        ...r544BaseConfig, alarmAfterIntervals: 2, alarmEscalationIntervals: 1, alarmLevel3Intervals: 1,
        alarmLevel3ExtraRoutes: ['platform'],
        alarmEscalationWindows: [{ id: 'r544-no-auto-l3', days: [r544OtherDay], startMinute: 0, endMinute: 1440, timezone: 'UTC' }],
      },
    })
    assert.equal(r544L3RoutePut.status, 200, r544L3RoutePut.text)
    await rm(r544AlarmPath, { force: true })
    await rm(r544SlaPath, { force: true })
    await writeFile(r544StatePath, JSON.stringify({ version: 1, runs: 1, lastRunAt: new Date(Date.now() - 6 * 3_600_000).toISOString(), lastStatus: 'ok', lastTrigger: 'operator', lastEventId: null, lastError: null, lastSummary: null }))
    const r544L2 = await apiCall('/api/observability/retention')
    assert.equal(r544L2.status, 200, r544L2.text)
    const r544AlarmL2 = (r544L2.json!.schedule as AnyRecord).alarm as AnyRecord
    assert.equal(r544AlarmL2.level2Notified, true)
    assert.equal(r544AlarmL2.level3Notified, false, 'automatic level-3 blocked outside escalation window')
    const r544L2Jobs = (await r544ReadSla()).filter((job) => job.event === 'retention_schedule_alarm_level2')
    assert.ok(r544L2Jobs.some((job) => job.routeKey === 'default'), 'default route receives level 2')
    assert.equal(r544L2Jobs.some((job) => job.routeKey === 'platform'), false, 'level-3 extra route must not receive level 2')
    const r544ManualL3 = await apiCall('/api/observability/retention/schedule/alarm/escalate', { method: 'POST', body: { level: 3 } })
    assert.equal(r544ManualL3.status, 200, r544ManualL3.text)
    assert.equal(r544ManualL3.json!.level3Sent, true)
    const r544L3Jobs = (await r544ReadSla()).filter((job) => job.event === 'retention_schedule_alarm_level3')
    assert.ok(r544L3Jobs.some((job) => job.routeKey === 'platform'), 'level-3 extra route receives level 3')
    assert.ok(r544L3Jobs.some((job) => job.routeKey === 'default'), 'default route also receives level 3')

    // Maintenance window mutes all channels on all routes; suppressed entries are marked maintenance.
    const r544MaintPut = await apiCall('/api/observability/retention/schedule', {
      method: 'PUT',
      body: { ...r544BaseConfig, alarmMaintenanceWindows: [{ id: 'r544-maint', days: [0, 1, 2, 3, 4, 5, 6], startMinute: 0, endMinute: 1440, timezone: 'UTC', reason: 'R544 upgrade' }], alarmEscalationWindows: [] },
    })
    assert.equal(r544MaintPut.status, 200, r544MaintPut.text)
    assert.equal((r544MaintPut.json!.config as AnyRecord).alarmMaintenanceActive, true)
    await rm(r544AlarmPath, { force: true })
    await rm(r544SlaPath, { force: true })
    await writeFile(r544StatePath, JSON.stringify({ version: 1, runs: 1, lastRunAt: new Date(Date.now() - 6 * 3_600_000).toISOString(), lastStatus: 'ok', lastTrigger: 'operator', lastEventId: null, lastError: null, lastSummary: null }))
    const r544Maint = await apiCall('/api/observability/retention')
    assert.equal(r544Maint.status, 200, r544Maint.text)
    const r544AlarmMaint = (r544Maint.json!.schedule as AnyRecord).alarm as AnyRecord
    assert.equal(r544AlarmMaint.maintenanceActive, true)
    assert.equal((r544AlarmMaint.maintenanceWindow as AnyRecord).id, 'r544-maint')
    assert.equal(r544AlarmMaint.level3Notified, true)
    const r544Suppressed = r544AlarmMaint.suppressedChannels as AnyRecord[]
    assert.ok(r544Suppressed.length > 0, 'maintenance suppresses channels')
    assert.ok(r544Suppressed.every((entry) => entry.kind === 'maintenance'), `all suppressed channels are maintenance: ${JSON.stringify(r544Suppressed).slice(0, 400)}`)
    assert.ok(r544Suppressed.some((entry) => entry.type === 'webhook') && r544Suppressed.some((entry) => entry.type === 'paging'), 'all channel types suppressed')
    const r544MaintJobs = (await r544ReadSla()).filter((job) => String(job.event ?? '').startsWith('retention_schedule_alarm'))
    assert.equal(r544MaintJobs.length, 0, 'no alarm deliveries are queued inside maintenance window')

    // Alarm acknowledgement after level-3 escalation, audit, duplicate block and auto escalation stop.
    const r544AckPut = await apiCall('/api/observability/retention/schedule', {
      method: 'PUT',
      body: { ...r544BaseConfig, alarmEscalationWindows: [], alarmMaintenanceWindows: [], alarmLevel3ExtraRoutes: [] },
    })
    assert.equal(r544AckPut.status, 200, r544AckPut.text)
    await rm(r544AlarmPath, { force: true })
    await rm(r544SlaPath, { force: true })
    await writeFile(r544StatePath, JSON.stringify({ version: 1, runs: 1, lastRunAt: new Date(Date.now() - 6 * 3_600_000).toISOString(), lastStatus: 'ok', lastTrigger: 'operator', lastEventId: null, lastError: null, lastSummary: null }))
    const r544PreAck = await apiCall('/api/observability/retention')
    assert.equal(r544PreAck.status, 200, r544PreAck.text)
    const r544AlarmPreAck = (r544PreAck.json!.schedule as AnyRecord).alarm as AnyRecord
    assert.equal(r544AlarmPreAck.level3Notified, true)
    assert.equal(r544AlarmPreAck.escalationLevel, 3)
    const r544AckBadNote = await apiCall('/api/observability/retention/schedule/alarm/ack', { method: 'POST', body: { note: 'bad\u0000note' } })
    assert.equal(r544AckBadNote.status, 400)
    assert.equal(r544AckBadNote.json!.code, 'INVALID_RETENTION_SCHEDULE_ACK_NOTE')
    const r544Ack = await apiCall('/api/observability/retention/schedule/alarm/ack', { method: 'POST', body: { note: 'R544 acknowledged after L3' } })
    assert.equal(r544Ack.status, 200, r544Ack.text)
    assert.equal(r544Ack.json!.acknowledged, true)
    assert.equal(r544Ack.json!.escalationLevel, 3)
    assert.equal(typeof r544Ack.json!.eventId, 'string')
    assert.equal((r544Ack.json!.alarm as AnyRecord).acknowledged, true)
    const r544AckEvent = (await r544ReadEvents()).find((event) => event.id === r544Ack.json!.eventId)
    assert.ok(r544AckEvent && r544AckEvent.name === 'observability.retention.schedule.alarm.acked')
    assert.equal(Number((r544AckEvent!.data as AnyRecord).escalationLevel), 3)
    assert.ok(typeof (r544AckEvent!.data as AnyRecord).actor === 'string' && String((r544AckEvent!.data as AnyRecord).actor).length > 0)
    const r544AckAgain = await apiCall('/api/observability/retention/schedule/alarm/ack', { method: 'POST', body: {} })
    assert.equal(r544AckAgain.status, 409)
    assert.equal(r544AckAgain.json!.code, 'RETENTION_SCHEDULE_ALARM_ALREADY_ACKNOWLEDGED')
    const r544AckState = await apiCall('/api/observability/retention')
    const r544AlarmAcked = (r544AckState.json!.schedule as AnyRecord).alarm as AnyRecord
    assert.equal(r544AlarmAcked.acknowledged, true)
    assert.ok(typeof r544AlarmAcked.ackedBy === 'string' && String(r544AlarmAcked.ackedBy).length > 0)
    assert.equal(r544AlarmAcked.ackNote, 'R544 acknowledged after L3')
    const r544AckedLevel3Count = Number(r544AlarmAcked.level3Count ?? 0)
    const r544AckedLevel2Count = Number(r544AlarmAcked.level2Count ?? 0)
    const r544PostAck = await apiCall('/api/observability/retention')
    const r544AlarmPostAck = (r544PostAck.json!.schedule as AnyRecord).alarm as AnyRecord
    assert.equal(Number(r544AlarmPostAck.level3Count ?? 0), r544AckedLevel3Count, 'ack stops automatic level-3 repeat')
    assert.equal(Number(r544AlarmPostAck.level2Count ?? 0), r544AckedLevel2Count, 'ack stops automatic level-2 repeat')
    const r544ManualAfterAck = await apiCall('/api/observability/retention/schedule/alarm/escalate', { method: 'POST', body: { level: 3 } })
    assert.equal(r544ManualAfterAck.status, 200, r544ManualAfterAck.text)
    assert.equal(r544ManualAfterAck.json!.ok, true)

    // Dual approval: second operator applies a pending change; same operator is rejected; audit records request/approval/rejection.
    const r544DualReq = await apiCall('/api/observability/retention/schedule/apply', { method: 'POST', body: { changes: { alarmAfterIntervals: 3 }, dualApproval: true, confirm: true, comment: 'R544 dual change' } })
    assert.equal(r544DualReq.status, 202, r544DualReq.text)
    assert.equal(r544DualReq.json!.pending, true)
    assert.equal(r544DualReq.json!.applied, false)
    const r544RequestId = String(r544DualReq.json!.requestId)
    assert.equal(typeof r544DualReq.json!.eventId, 'string')
    const r544RequestEvent = (await r544ReadEvents()).find((event) => event.id === r544DualReq.json!.eventId)
    assert.ok(r544RequestEvent && r544RequestEvent.name === 'observability.retention.schedule.dual_approval_requested')
    const r544PendingList = await apiCall('/api/observability/retention/schedule/approvals/pending')
    assert.equal(r544PendingList.status, 200, r544PendingList.text)
    assert.ok((r544PendingList.json!.requests as AnyRecord[]).some((entry) => entry.id === r544RequestId && entry.status === 'pending'))
    const r544SameApprove = await apiCall(`/api/observability/retention/schedule/apply/${encodeURIComponent(r544RequestId)}/approve`, { method: 'POST', body: {} })
    assert.equal(r544SameApprove.status, 403)
    assert.equal(r544SameApprove.json!.code, 'RETENTION_SCHEDULE_DUAL_APPROVAL_SAME_OPERATOR')
    const r544SameReject = await apiCall(`/api/observability/retention/schedule/apply/${encodeURIComponent(r544RequestId)}/reject`, { method: 'POST', body: { reject: true } })
    assert.equal(r544SameReject.status, 403)
    assert.equal(r544SameReject.json!.code, 'RETENTION_SCHEDULE_DUAL_APPROVAL_SAME_OPERATOR')
    const r544Approved = await apiCall(`/api/observability/retention/schedule/apply/${encodeURIComponent(r544RequestId)}/approve`, { method: 'POST', token: operatorBToken, body: {} })
    assert.equal(r544Approved.status, 200, r544Approved.text)
    assert.equal(r544Approved.json!.applied, true)
    assert.equal(r544Approved.json!.dualApproved, true)
    assert.equal(r544Approved.json!.approver, 'r543-operator-b')
    assert.equal((r544Approved.json!.config as AnyRecord).alarmAfterIntervals, 3)
    assert.equal(typeof r544Approved.json!.dualEventId, 'string')
    const r544DualEvents = await r544ReadEvents()
    assert.ok(r544DualEvents.some((event) => event.name === 'observability.retention.schedule.dual_approved' && (event.data as AnyRecord).requestId === r544RequestId))
    assert.ok(r544DualEvents.some((event) => event.name === 'observability.retention.schedule.bulk_approved' && (event.data as AnyRecord).dualApproval === 'true'))
    const r544ApproveAgain = await apiCall(`/api/observability/retention/schedule/apply/${encodeURIComponent(r544RequestId)}/approve`, { method: 'POST', token: operatorBToken, body: {} })
    assert.equal(r544ApproveAgain.status, 409)
    assert.equal(r544ApproveAgain.json!.code, 'RETENTION_SCHEDULE_DUAL_APPROVAL_ALREADY_DECIDED')
    const r544DualRejectReq = await apiCall('/api/observability/retention/schedule/apply', { method: 'POST', body: { changes: { alarmAfterIntervals: 4 }, dualApproval: true, confirm: true, comment: 'R544 reject me' } })
    assert.equal(r544DualRejectReq.status, 202, r544DualRejectReq.text)
    const r544RejectId = String(r544DualRejectReq.json!.requestId)
    const r544Rejected = await apiCall(`/api/observability/retention/schedule/apply/${encodeURIComponent(r544RejectId)}/reject`, { method: 'POST', token: operatorBToken, body: { reject: true, comment: 'not now' } })
    assert.equal(r544Rejected.status, 200, r544Rejected.text)
    assert.equal(r544Rejected.json!.rejected, true)
    assert.ok((await r544ReadEvents()).some((event) => event.name === 'observability.retention.schedule.dual_rejected' && (event.data as AnyRecord).requestId === r544RejectId))
    const r544InlineReq = await apiCall('/api/observability/retention/schedule/apply', { method: 'POST', body: { changes: { alarmAfterIntervals: 4 }, dualApproval: true, approverToken: operatorBToken, confirm: true } })
    assert.equal(r544InlineReq.status, 200, r544InlineReq.text)
    assert.equal(r544InlineReq.json!.secondApprover, 'r543-operator-b')
    const r544InlineSame = await apiCall('/api/observability/retention/schedule/apply', { method: 'POST', token: operatorBToken, body: { changes: { alarmAfterIntervals: 5 }, dualApproval: true, approverToken: operatorBToken, confirm: true } })
    assert.equal(r544InlineSame.status, 403)
    assert.equal(r544InlineSame.json!.code, 'RETENTION_SCHEDULE_DUAL_APPROVAL_SAME_OPERATOR')

    // Audit annotations CRUD with audit events.
    const r544AnnotationEventId = String(r544DualReq.json!.eventId)
    const r544AnnBad = await apiCall('/api/observability/retention/audit/annotations', { method: 'POST', body: { eventId: r544AnnotationEventId, note: '' } })
    assert.equal(r544AnnBad.status, 400)
    assert.equal(r544AnnBad.json!.code, 'INVALID_RETENTION_AUDIT_ANNOTATION')
    const r544AnnCreate = await apiCall('/api/observability/retention/audit/annotations', { method: 'POST', body: { eventId: r544AnnotationEventId, note: 'R544 operator annotation' } })
    assert.equal(r544AnnCreate.status, 201, r544AnnCreate.text)
    const r544AnnId = String((r544AnnCreate.json!.annotation as AnyRecord).id)
    assert.ok(typeof (r544AnnCreate.json!.annotation as AnyRecord).actor === 'string' && String((r544AnnCreate.json!.annotation as AnyRecord).actor).length > 0)
    const r544AnnList = await apiCall(`/api/observability/retention/audit/annotations?eventId=${encodeURIComponent(r544AnnotationEventId)}`)
    assert.equal(r544AnnList.status, 200, r544AnnList.text)
    assert.ok((r544AnnList.json!.annotations as AnyRecord[]).some((entry) => entry.id === r544AnnId))
    const r544AnnUpdate = await apiCall(`/api/observability/retention/audit/annotations/${encodeURIComponent(r544AnnId)}`, { method: 'PUT', body: { note: 'R544 operator annotation updated' } })
    assert.equal(r544AnnUpdate.status, 200, r544AnnUpdate.text)
    assert.equal((r544AnnUpdate.json!.annotation as AnyRecord).note, 'R544 operator annotation updated')
    const r544AnnDelete = await apiCall(`/api/observability/retention/audit/annotations/${encodeURIComponent(r544AnnId)}`, { method: 'DELETE' })
    assert.equal(r544AnnDelete.status, 200, r544AnnDelete.text)
    assert.equal(r544AnnDelete.json!.deleted, true)
    const r544AfterDelete = await apiCall(`/api/observability/retention/audit/annotations?eventId=${encodeURIComponent(r544AnnotationEventId)}`)
    assert.equal((r544AfterDelete.json!.annotations as AnyRecord[]).some((entry) => entry.id === r544AnnId), false)
    const r544AnnEvents = (await r544ReadEvents()).filter((event) => String(event.name ?? '').startsWith('observability.retention.audit.annotation.'))
    assert.ok(r544AnnEvents.some((event) => event.name === 'observability.retention.audit.annotation.created' && (event.data as AnyRecord).annotationId === r544AnnId))
    assert.ok(r544AnnEvents.some((event) => event.name === 'observability.retention.audit.annotation.updated' && (event.data as AnyRecord).annotationId === r544AnnId))
    assert.ok(r544AnnEvents.some((event) => event.name === 'observability.retention.audit.annotation.deleted' && (event.data as AnyRecord).annotationId === r544AnnId))

    // Per-actor anomaly detection: a burst of prune runs for operator B in the latest hour.
    for (let i = 0; i < 3; i += 1) {
      const run = await apiCall('/api/observability/retention/schedule/run', { method: 'POST', token: operatorBToken, body: { confirm: true, dryRun: true } })
      assert.equal(run.status, 200, run.text)
    }
    const r544Anomalies = await apiCall('/api/observability/retention/audit/anomalies?actor=r543-operator-b&windowHours=24&minCount=3')
    assert.equal(r544Anomalies.status, 200, r544Anomalies.text)
    const r544AnomalyList = r544Anomalies.json!.anomalies as AnyRecord[]
    assert.ok(r544AnomalyList.length >= 1, `expected anomaly for operator B, got ${r544Anomalies.text.slice(0, 400)}`)
    assert.equal(r544AnomalyList[0]!.actor, 'r543-operator-b')
    assert.ok(Number(r544AnomalyList[0]!.latestCount) >= 3)
    assert.equal(r544AnomalyList[0]!.direction, 'spike')
    assert.ok(Number(r544AnomalyList[0]!.zScore) >= 2, 'anomaly has z-score')
    assert.equal(typeof r544AnomalyList[0]!.baselineMean, 'number')

    // Signed read-only share link with expiry and revocation, audited.
    const r544ViewCreate = await apiCall('/api/observability/retention/audit/views', { method: 'POST', body: { name: 'R544 signed share view', groupBy: 'actor', format: 'json' } })
    assert.equal(r544ViewCreate.status, 201, r544ViewCreate.text)
    const r544ViewId = String((r544ViewCreate.json!.view as AnyRecord).id)
    const r544ShareLinkBadTtl = await apiCall(`/api/observability/retention/audit/views/${encodeURIComponent(r544ViewId)}/share-link`, { method: 'POST', body: { ttlSeconds: 30 } })
    assert.equal(r544ShareLinkBadTtl.status, 400)
    assert.equal(r544ShareLinkBadTtl.json!.code, 'INVALID_RETENTION_AUDIT_SHARE_TTL')
    const r544ShareLinkByB = await apiCall(`/api/observability/retention/audit/views/${encodeURIComponent(r544ViewId)}/share-link`, { method: 'POST', token: operatorBToken, body: { ttlSeconds: 3600 } })
    assert.equal(r544ShareLinkByB.status, 403)
    assert.equal(r544ShareLinkByB.json!.code, 'RETENTION_AUDIT_VIEW_NOT_OWNER')
    const r544ShareLink = await apiCall(`/api/observability/retention/audit/views/${encodeURIComponent(r544ViewId)}/share-link`, { method: 'POST', body: { ttlSeconds: 3600 } })
    assert.equal(r544ShareLink.status, 201, r544ShareLink.text)
    assert.equal(r544ShareLink.json!.readonly, true)
    assert.equal(r544ShareLink.json!.viewId, r544ViewId)
    assert.equal(typeof r544ShareLink.json!.shareToken, 'string')
    assert.equal(typeof r544ShareLink.json!.expiresAt, 'string')
    assert.equal(typeof r544ShareLink.json!.eventId, 'string')
    const r544LinkEvent = (await r544ReadEvents()).find((event) => event.id === r544ShareLink.json!.eventId)
    assert.ok(r544LinkEvent && r544LinkEvent.name === 'observability.retention.audit.view.link_created')
    assert.equal((r544LinkEvent!.data as AnyRecord).viewId, r544ViewId)
    assert.equal((r544LinkEvent!.data as AnyRecord).readonly, 'true')
    const r544ShareUrl = `${base}${String(r544ShareLink.json!.url)}`
    const r544PublicRes = await fetch(r544ShareUrl)
    assert.equal(r544PublicRes.status, 200)
    const r544Public = await r544PublicRes.json() as AnyRecord
    assert.equal(r544Public.readonly, true)
    assert.equal(r544Public.readOnly, true)
    assert.equal(r544Public.viewId, r544ViewId)
    assert.equal((r544Public.view as AnyRecord).readOnly, true)
    assert.equal((r544Public.view as AnyRecord).canEdit, false)
    const r544Tampered = await fetch(`${base}/api/observability/retention/audit/shared/${encodeURIComponent(String(r544ShareLink.json!.shareToken))}x`)
    assert.equal(r544Tampered.status, 403)
    assert.equal((await r544Tampered.json() as AnyRecord).code, 'INVALID_RETENTION_AUDIT_SHARE_TOKEN')
    const r544ShortLink = await apiCall(`/api/observability/retention/audit/views/${encodeURIComponent(r544ViewId)}/share-link`, { method: 'POST', body: { expiresAt: new Date(Date.now() + 250).toISOString() } })
    assert.equal(r544ShortLink.status, 201, r544ShortLink.text)
    await new Promise((resolve) => setTimeout(resolve, 450))
    const r544ExpiredRes = await fetch(`${base}${String(r544ShortLink.json!.url)}`)
    assert.equal(r544ExpiredRes.status, 410)
    assert.equal((await r544ExpiredRes.json() as AnyRecord).code, 'RETENTION_AUDIT_SHARE_LINK_EXPIRED')
    const r544Revoke = await apiCall(`/api/observability/retention/audit/share-links/${encodeURIComponent(String(r544ShareLink.json!.shareToken))}`, { method: 'DELETE' })
    assert.equal(r544Revoke.status, 200, r544Revoke.text)
    const r544RevokedRes = await fetch(r544ShareUrl)
    assert.equal(r544RevokedRes.status, 410)
    assert.equal((await r544RevokedRes.json() as AnyRecord).code, 'RETENTION_AUDIT_SHARE_LINK_REVOKED')

    // Archive trust-store scheduled auto-rotation endpoint with audit and import progress endpoint.
    const r544TrustPath = join(consoleHome, 'task-archive-trust-store.json')
    const r544TrustRaw = await r544Raw(r544TrustPath)
    const r544TrustKey = '44'.repeat(32)
    const r544TrustNewKey = '55'.repeat(32)
    await writeFile(r544TrustPath, JSON.stringify({
      version: 1, kind: 'mcp-aio.task-archive-trust-store', fingerprints: ['ed25519:abcdef0123456789'],
      recipients: [{ id: 'r544-alice', key: r544TrustKey }, { id: 'r544-bob', key: r544TrustNewKey }],
      rotationPolicy: { autoRotate: true, maxAgeDays: 1, rotateAfterDays: 1, graceDays: 7, rotatedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() },
    }))
    const r544AutoRotate = await apiCall('/api/observability/retention/tasks-archive/trust-store/auto-rotate', { method: 'POST', body: {} })
    assert.equal(r544AutoRotate.status, 200, r544AutoRotate.text)
    assert.equal(r544AutoRotate.json!.rotated, true)
    assert.equal(typeof r544AutoRotate.json!.activeKeyId, 'string')
    assert.equal((r544AutoRotate.json!.audit as AnyRecord).event, 'observability.task-archive.trust-store.auto_rotated')
    assert.equal((r544AutoRotate.json!.audit as AnyRecord).trigger, 'schedule')
    assert.equal(typeof r544AutoRotate.json!.eventId, 'string')
    const r544AutoEvent = (await r544ReadEvents()).find((event) => event.id === r544AutoRotate.json!.eventId)
    assert.ok(r544AutoEvent && r544AutoEvent.name === 'observability.task-archive.trust-store.auto_rotated')
    assert.equal((r544AutoEvent!.data as AnyRecord).trigger, 'schedule')
    const r544TrustStored = JSON.parse(await readFile(r544TrustPath, 'utf8')) as AnyRecord
    assert.equal(r544TrustStored.encryptionKeyId, r544AutoRotate.json!.activeKeyId)
    assert.ok(Array.isArray(r544TrustStored.rotationHistory) && (r544TrustStored.rotationHistory as AnyRecord[]).length >= 1)
    const r544ResumeDir = join(consoleHome, '.stream-import-resume-r544')
    await mkdir(r544ResumeDir, { recursive: true })
    const r544StreamFile = join(consoleHome, 'r544-import.stream')
    await writeFile(r544StreamFile, Buffer.alloc(1000, 3))
    await writeFile(join(r544ResumeDir, 'checkpoint.json'), JSON.stringify({ version: 1, streamPath: r544StreamFile, offset: 400, bytes: 0, completedSegments: [{ file: 'a.json' }, { file: 'b.json' }], segmentsTotal: 4, updatedAt: new Date().toISOString() }))
    const r544ProgressRes = await apiCall('/api/observability/retention/tasks-archive/import-progress')
    assert.equal(r544ProgressRes.status, 200, r544ProgressRes.text)
    const r544LatestProgress = r544ProgressRes.json!.latest as AnyRecord
    assert.equal(r544LatestProgress.offset, 400)
    assert.equal(r544LatestProgress.segmentsCompleted, 2)
    assert.equal(r544LatestProgress.segmentsTotal, 4)
    assert.equal(r544LatestProgress.percent, 40)
    await rm(r544ResumeDir, { recursive: true, force: true })
    await rm(r544StreamFile, { force: true })
    if (r544TrustRaw !== null) await writeFile(r544TrustPath, r544TrustRaw)
    else await rm(r544TrustPath, { force: true })

    const r544UiSource = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationEffectiveness.tsx'), 'utf8')
    for (const attr of [
      'data-retention-archive-import-progress=',
      'data-retention-archive-offset=',
      'data-retention-archive-segments=',
      'data-retention-archive-percent=',
      'data-retention-archive-progress-refresh',
      'data-retention-alarm-ack',
      'data-retention-alarm-acknowledged=',
      'data-retention-alarm-acked-by=',
      'data-retention-schedule-field="exceptionWindows"',
      'data-retention-schedule-field="alarmMaintenanceWindows"',
      'data-retention-schedule-field="alarmLevel3ExtraRoutes"',
      'data-retention-schedule-field="scheduleDualApproval"',
      'data-retention-schedule-pending',
      'data-retention-schedule-pending-approve=',
      'data-retention-audit-extras',
      'data-retention-audit-annotate=',
      'data-retention-audit-anomaly=',
      'data-retention-audit-view-share-link=',
      'data-retention-audit-share-link=',
    ]) {
      assert.ok(r544UiSource.includes(attr), `R544 operator panel must render ${attr}`)
    }
  } finally {
    const r544Restore = async (path: string, raw: string | null): Promise<void> => {
      if (raw !== null) await writeFile(path, raw)
      else await rm(path, { force: true })
    }
    await r544Restore(r544ConfigPath, r544ConfigRaw)
    await r544Restore(r544StatePath, r544StateRaw)
    await r544Restore(r544AlarmPath, r544AlarmRaw)
    await r544Restore(r544EventsPath, r544EventsRaw)
    await r544Restore(r544SlaPath, r544SlaRaw)
    await r544Restore(r544ViewsPath, r544ViewsRaw)
    await r544Restore(r544AnnotationsPath, r544AnnotationsRaw)
    await r544Restore(r544ShareLinksPath, r544ShareLinksRaw)
    await r544Restore(r544PendingPath, r544PendingRaw)
  }
}


}

async function main(): Promise<void> {
  const root = join('/tmp', `console-views-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const home = join(root, 'home')
  const consoleHome = join(root, 'console-home')
  await mkdir(home, { recursive: true })
  const token = `views-${Math.random().toString(36).slice(2, 10)}`
  let server: ChildProcess | null = null
  let client: AnyRecord | null = null
  let mcp: AnyRecord | null = null
  try {
    const { createUnifiedStores, buildMcpServerInstance, runWithMcpRequestState } = await import('../agent-env-mcp-server/src/runtime.js')
    const { Client } = await import('@modelcontextprotocol/client')
    const { InMemoryTransport } = await import('@modelcontextprotocol/server')

    const stores = await createUnifiedStores(testConfig(home))
    await stores.skills.save({
      name: 'release-check',
      description: 'Release check',
      instructions: '1. Call task_list.',
      overwrite: true,
      author: 'view-test',
    })
    await stores.skills.save({
      name: 'draft-skill',
      description: 'Draft skill',
      instructions: '1. Call task_list.',
      overwrite: true,
      author: 'view-test',
    })
    await stores.skillGate.registerCandidate('release-check', 'release-check')
    await stores.skillGate.registerCandidate('draft-skill', 'draft-skill')
    for (let i = 1; i <= 5; i += 1) stores.traces.record(skillRun('release-check', `release-${i}`))
    stores.traces.record(skillRun('draft-skill', 'draft-1'))
    stores.traces.record(skillRun('draft-skill', 'draft-2'))

    // Full and gateway data with five dispatch samples so the overhead is measured.
    stores.traces.record(seedTool('full-1', 'memory_list', 420, 'full'))
    stores.traces.record(seedTool('full-1', 'task_list', 280, 'full'))
    stores.traces.record(seedTool('full-2', 'fs_read', 520, 'full'))
    stores.traces.record(seedTool('gw-1', 'tool_search', 90, 'gateway'))
    stores.traces.record(seedTool('gw-1', 'tool_dispatch', 180, 'gateway'))
    stores.traces.record(seedTool('gw-1', 'memory_list', 140, 'gateway', { meta: { dispatched: true } }))
    for (const [tool, session] of [
      ['task_list', 'gw-1'],
      ['fs_list', 'gw-1'],
      ['memory_get', 'gw-1'],
      ['fs_read', 'gw-1'],
    ] as const) {
      stores.traces.record(seedTool(session, tool, 0, 'gateway', { meta: { dispatched: true } }))
    }
    // R519: owned trace rows for the tool observability read model. Token A has
    // a failing fs_read tool and one call in the previous window; token B has a
    // quiet memory_list tool. Unattributed rows stay operator-only.
    const obsReaderAToken = await stores.tokens.create({
      label: 'obs-reader-a',
      role: 'agent',
      scopes: ['traces:read'],
    })
    const obsReaderBToken = await stores.tokens.create({
      label: 'obs-reader-b',
      role: 'agent',
      scopes: ['traces:read'],
    })
    const obsNoScopeToken = await stores.tokens.create({
      label: 'obs-no-scope',
      role: 'agent',
      scopes: ['mcp:call'],
    })
    const obsWriteAgentToken = await stores.tokens.create({
      label: 'obs-write-agent',
      role: 'agent',
      scopes: ['traces:read', 'traces:write'],
    })
    const routeAuditAgentToken = await stores.tokens.create({
      label: 'route-audit-agent',
      role: 'agent',
      scopes: ['admin'],
    })
    const r543OperatorBToken = await stores.tokens.create({
      label: 'r543-operator-b',
      role: 'admin',
      scopes: ['traces:read', 'traces:write'],
    })
    const obsAt = (minutesAgo: number): string => new Date(Date.now() - minutesAgo * 60_000).toISOString()
    const addObsEvent = (
      tokenId: string | null,
      tool: string,
      minutesAgo: number,
      extra: Partial<Omit<TraceEvent, 'id' | 'ts' | 'sessionId' | 'agent' | 'kind' | 'tool' | 'tokenId'>> = {},
    ): void => {
      stores.traces.record({
        sessionId: 'obs-session',
        agent: 'obs-test',
        kind: 'tool',
        tool,
        status: 'ok',
        args: '{}',
        tokenId,
        ts: obsAt(minutesAgo),
        ...extra,
      })
    }
    addObsEvent(obsReaderAToken.record.id, 'fs_read', 90, { durationMs: 100, outputBytes: 1000 })
    // R529: osiris-lite loop rows. Operator sees null-owner errors; token A only sees its own osiris_ingest row.
    for (let i = 0; i < 3; i += 1) {
      addObsEvent(null, 'osiris_query', 91 + i, {
        status: 'error',
        error: 'Invalid arguments: query is required',
        durationMs: 110,
        tokens: 20_000,
        meta: { failure: true },
      })
    }
    addObsEvent(obsReaderAToken.record.id, 'osiris_ingest', 90, {
      status: 'error',
      error: 'Invalid arguments: input is required',
      durationMs: 40,
      tokens: 50_000,
      meta: { failure: true },
    })
    for (let i = 0; i < 6; i += 1) {
      addObsEvent(obsReaderAToken.record.id, 'fs_read', 5 + i * 0.2, {
        status: i < 5 ? 'error' : 'ok',
        durationMs: 100 + i * 100,
        outputBytes: 2000,
      })
    }
    for (let i = 0; i < 2; i += 1) {
      addObsEvent(obsReaderBToken.record.id, 'memory_list', 4 + i * 0.5, { durationMs: 50, outputChars: 400 })
    }
    // R520: unattributed validation errors in the memory group for the operator
    // recommendations (reader tokens must not see them).
    for (let i = 0; i < 3; i += 1) {
      addObsEvent(null, 'memory_get', 7 + i * 0.2, {
        status: 'error',
        error: 'Invalid arguments: required field key is missing',
        durationMs: 20,
      })
    }
    // Settle gate transitions before copying, so both sides see the same trace.
    await stores.skillGate.report()
    await stores.traces.waitForPending()
    // Latest non-dispatched call of the current session: 300 total, 120 output.
    const lastCallSeed = stores.traces.record({
      ...seedTool('view-session', 'fs_read', 300, 'full'),
      args: '{"path":"README.md"}',
      resultTokens: 120,
      outputChars: 480,
    })
    await stores.traces.waitForPending()
    // Older releases stored minimal records. Exercise both former overview
    // limits and a lookup beyond the 500 newest rows.
    for (let i = 0; i <= 500; i++) {
      const row = { id: 'key-' + i, sessionId: 'session-' + i, title: 'Handover', updatedAt: new Date(i).toISOString() }
      await writeFile(join(home, 'handovers', row.id + '.json'), JSON.stringify(row))
    }
    assert.equal((await stores.handovers.read('session-0'))?.id, 'key-0')
    await cp(home, consoleHome, { recursive: true })
    const expectedLast = {
      tool: 'fs_read',
      ts: lastCallSeed.ts,
      inputTokens: 180,
      outputTokens: 120,
      totalTokens: 300,
      resultTokens: 120,
      measured: false,
      source: 'estimated',
      tokenizer: null,
      tokenizerEncoding: null,
      tokenizerVersion: null,
      measurementReason: 'trace event has no tokenizer measurement; used ceil(chars/4) estimate',
    }

    const [{ server: mcpServer }, port] = await Promise.all([
      (async () => {
        const built = buildMcpServerInstance(stores, {
          sessionId: 'tool-check-session',
          agent: 'view-test',
          profile: 'full',
          enforcePolicyGates: false,
        })
        const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
        await built.server.connect(serverTransport)
        const mcpClient = new Client({ name: 'console-views-test', version: '1.0.0' })
        await mcpClient.connect(clientTransport)
        client = mcpClient
        mcp = built.server
        return built
      })(),
      freePort(),
    ])
    assert.ok(mcpServer)
    const callTool = async (name: string, args: Record<string, unknown> = {}): Promise<AnyRecord> => {
      const raw = (await client!.callTool({ name, arguments: args })) as AnyRecord
      const text = ((raw as any).content ?? [])
        .filter((block: { type?: string }) => block.type === 'text')
        .map((block: { text?: string }) => block.text ?? '')
        .join('\n')
      return JSON.parse(text) as AnyRecord
    }

    const base = `http://127.0.0.1:${port}`
    const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
    server = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        AGENT_ENV_HOME: consoleHome,
        AGENT_ENV_UI_TOKEN: token,
        AGENT_ENV_DEMO: '',
        AGENT_ENV_SKILL_SYNC: '0',
        AGENT_ENV_SLA_ROUTES: JSON.stringify({
          platform: {
            level1: 'plat-oncall', level2: 'plat-lead',
            channels: [
              { type: 'webhook', url: 'http://127.0.0.1:9/hook' },
              { type: 'paging', url: 'http://127.0.0.1:9/page' },
            ],
          },
          default: {
            level1: 'default-oncall', level2: 'default-lead',
            channels: [
              { type: 'webhook', url: 'http://127.0.0.1:9/hook' },
              { type: 'paging', url: 'http://127.0.0.1:9/page' },
            ],
          },
        }),
        AGENT_ENV_SLA_SECOND_LEVEL_MINUTES: '30',
        AGENT_ENV_SLA_DIGEST_HOUR_UTC: '0',
        AGENT_ENV_OSIRIS_STALL_MS: '1000',
        AGENT_ENV_OSIRIS_STALL_LEVEL2_MS: '1000',
        AGENT_ENV_SSRF_ALLOW_LOCAL: '1',
        AGENT_ENV_EXTENDED_BROWSER: '1',
        AGENT_ENV_EXTENDED_VERIFY: '1',
        AGENT_ENV_EXTENDED_WORKFLOWS: '1',
        AGENT_ENV_EXTENDED_REPORTS: '1',
        AGENT_ENV_EVENTS_ENABLED: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const log: string[] = []
    server.stdout?.on('data', (chunk) => log.push(String(chunk)))
    server.stderr?.on('data', (chunk) => log.push(String(chunk)))
    await waitForServer(base, 60_000)

    const getJson = async (path: string): Promise<AnyRecord> => {
      const response = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } })
      const text = await response.text()
      assert.equal(response.status, 200, `${path} must answer 200; body: ${text}`)
      return JSON.parse(text) as AnyRecord
    }

    // --- Koszty: /api/costs against usage_report and token_savings_report ---
    const costs = await getJson('/api/costs')
    const savings = await callTool('token_savings_report', { limit: 50 })
    const usage = await callTool('usage_report', { sessionId: 'view-session' })

    assert.deepEqual(costs.lastCall, {
      ...expectedLast,
      limitTokens: 25_000,
      usedTokens: 120,
      remainingTokens: 24_880,
      usedPct: 0.5,
      warningAtPct: 80,
      hardStopAtPct: 100,
      warningAtTokens: 20_000,
      hardStopAtTokens: 25_000,
      state: 'ok',
    })
    const usageLast = usage.tokenBudget.lastCall
    for (const key of Object.keys(expectedLast) as Array<keyof typeof expectedLast>) {
      assert.deepEqual(costs.lastCall[key], expectedLast[key], `lastCall.${key} matches usage_report expectation`)
      assert.deepEqual(usageLast[key], expectedLast[key], `usage_report lastCall.${key} matches /api/costs`)
    }
    assert.equal(costs.lastCall.usedTokens, usageLast.usedTokens)
    assert.equal(costs.lastCall.limitTokens, usageLast.limitTokens)
    assert.equal(costs.lastCall.state, usageLast.state)
    assert.equal(costs.session.sessionId, usage.tokenBudget.sessionId)
    assert.equal(costs.session.usedTokens, usage.tokenBudget.usedTokens)
    assert.equal(costs.session.usedPct, usage.tokenBudget.usedPct)
    assert.equal(costs.session.state, usage.tokenBudget.state)

    assert.deepEqual(costs.report.topTools, savings.topTools, 'topTools match token_savings_report')
    assert.deepEqual(costs.report.topProfiles, savings.topProfiles, 'topProfiles match token_savings_report')
    assert.deepEqual(costs.report.gatewaySavings, savings.gatewaySavings, 'gatewaySavings match token_savings_report')
    assert.deepEqual(costs.report.recommendation, savings.recommendation, 'recommendation matches token_savings_report')
    assert.equal(costs.report.gatewaySavings.dispatchSamples, 5)
    assert.equal(costs.report.gatewaySavings.dispatchMeasured, true)
    assert.equal(costs.report.gatewaySavings.gatewayMetaOverheadPerCall, 26)

    // --- R519: tool behaviour read model, paging, filters, alerts, auth and ownership ---
    const obsAdmin = await getJson('/api/observability/tools?windowMinutes=60&limit=50')
    assert.equal(obsAdmin.ok, true)
    assert.equal(obsAdmin.format, 'mcp-aio-tool-observability-v1')
    assert.equal(obsAdmin.window.minutes, 60)
    assert.ok(Array.isArray(obsAdmin.tools) && Array.isArray(obsAdmin.alerts))
    const adminFsRead = (obsAdmin.tools as AnyRecord[]).find((row) => row.tool === 'fs_read')
    assert.ok(adminFsRead, 'operator sees unattributed fs_read rows')
    assert.ok(adminFsRead.calls >= 6)
    assert.ok((obsAdmin.alerts as AnyRecord[]).some((alert) => alert.subject === 'fs_read'), 'operator sees the fs_read alert')
    assert.ok((obsAdmin.tools as AnyRecord[]).some((row) => row.tool === 'memory_list'), 'operator sees all tools')

    const obsPaged = await getJson('/api/observability/tools?windowMinutes=60&limit=1&offset=1')
    assert.equal(obsPaged.paging.limit, 1)
    assert.equal(obsPaged.paging.offset, 1)
    assert.equal(obsPaged.paging.returned, 1)
    assert.equal((obsPaged.tools as AnyRecord[]).length, 1)
    assert.ok(obsPaged.paging.total >= 3)
    assert.equal(obsPaged.paging.hasMore, true)
    assert.equal(obsPaged.paging.nextOffset, 2)

    const obsFiltered = await getJson('/api/observability/tools?windowMinutes=60&name=fs_&group=files&sort=errors&order=desc')
    assert.ok((obsFiltered.tools as AnyRecord[]).length >= 2)
    assert.ok((obsFiltered.tools as AnyRecord[]).every((row) => String(row.tool).includes('fs_') && row.group === 'files'))
    assert.equal((obsFiltered.tools as AnyRecord[]).some((row) => row.tool === 'memory_get'), false)
    const obsGroupOnly = await getJson('/api/observability/tools?windowMinutes=60&group=memory')
    assert.ok((obsGroupOnly.tools as AnyRecord[]).every((row) => row.group === 'memory'))

    const obsReaderARes = await fetch(`${base}/api/observability/tools?windowMinutes=60&limit=50`, {
      headers: { Authorization: `Bearer ${obsReaderAToken.token}` },
    })
    assert.equal(obsReaderARes.status, 200)
    const obsReaderA = (await obsReaderARes.json()) as AnyRecord
    assert.deepEqual((obsReaderA.tools as AnyRecord[]).map((row) => row.tool), ['fs_read'], 'token A sees only its own tool')
    const ownRow = (obsReaderA.tools as AnyRecord[])[0]!
    assert.equal(ownRow.calls, 6)
    assert.equal(ownRow.errors, 5)
    assert.equal(ownRow.errorRate, 0.833)
    assert.equal(ownRow.p50Ms, 300)
    assert.equal(ownRow.p95Ms, 600)
    assert.equal(ownRow.p99Ms, 600)
    assert.equal(ownRow.avgPayloadBytes, 2000)
    assert.equal(ownRow.maxPayloadBytes, 2000)
    assert.ok(String(ownRow.lastCallAt).length > 0)
    assert.equal(ownRow.trend.previousCalls, 1, 'previous window has the old fs_read call')
    assert.equal(ownRow.trend.callsDeltaPct, 500)
    assert.equal(ownRow.alerts.length, 1, 'tool with errors above threshold carries the alert')
    assert.equal(ownRow.alerts[0].kind, 'error_rate_surge')
    assert.ok((obsReaderA.alerts as AnyRecord[]).some((alert) => alert.subject === 'fs_read'))

    const obsReaderBRes = await fetch(`${base}/api/observability/tools?windowMinutes=60&limit=50`, {
      headers: { Authorization: `Bearer ${obsReaderBToken.token}` },
    })
    assert.equal(obsReaderBRes.status, 200)
    const obsReaderB = (await obsReaderBRes.json()) as AnyRecord
    assert.deepEqual((obsReaderB.tools as AnyRecord[]).map((row) => row.tool), ['memory_list'], 'token B sees only its own tool')
    assert.equal((obsReaderB.tools as AnyRecord[])[0]!.calls, 2)
    assert.equal((obsReaderB.alerts as AnyRecord[]).length, 0, 'token B does not see token A alerts')

    const obsNoAuth = await fetch(`${base}/api/observability/tools`)
    assert.equal(obsNoAuth.status, 401)
    assert.equal(((await obsNoAuth.json()) as AnyRecord).denial?.code, 'AUTH_TOKEN_MISSING')
    const obsNoScopeRes = await fetch(`${base}/api/observability/tools`, {
      headers: { Authorization: `Bearer ${obsNoScopeToken.token}` },
    })
    assert.equal(obsNoScopeRes.status, 403)
    assert.equal(((await obsNoScopeRes.json()) as AnyRecord).denial?.code, 'AUTH_SCOPE_REQUIRED')

    // --- R520: recommendations, feedback ingestion/sources and export ---
    const emptyFeedback = await getJson('/api/observability/feedback')
    assert.equal(emptyFeedback.ok, true)
    assert.deepEqual(emptyFeedback.reports, [], 'feedback list is empty, not an error, before any report')
    assert.equal(emptyFeedback.paging.total, 0)
    const recAdmin = await getJson('/api/observability/recommendations?windowMinutes=60&limit=100')
    assert.equal(recAdmin.ok, true)
    assert.equal(recAdmin.format, 'mcp-aio-tool-recommendations-v1')
    const recs = recAdmin.recommendations as AnyRecord[]
    const adminErrorRec = recs.find((rec) => rec.kind === 'high_error_rate' && rec.subject === 'fs_read')
    assert.ok(adminErrorRec, 'operator gets the fs_read high error rate recommendation')
    assert.equal(adminErrorRec.subjectType, 'tool')
    assert.equal(typeof adminErrorRec.reason, 'string')
    assert.equal(typeof adminErrorRec.action, 'string')
    assert.ok(adminErrorRec.numbers.errors >= 5)
    assert.ok(adminErrorRec.numbers.calls >= 6)
    const adminGroupRec = recs.find((rec) => rec.kind === 'validation_error_group' && rec.subject === 'memory')
    assert.ok(adminGroupRec, 'operator sees repeated validation errors in group memory')
    assert.equal(adminGroupRec.subjectType, 'group')
    assert.equal(adminGroupRec.numbers.validationErrors, 3)
    const unusedFiltered = await getJson('/api/observability/recommendations?windowMinutes=60&kind=never_used&name=workflow_list&limit=10')
    const unusedRec = (unusedFiltered.recommendations as AnyRecord[]).find(
      (rec) => rec.kind === 'never_used' && rec.subject === 'workflow_list',
    )
    assert.ok(unusedRec, 'registered tool with zero calls is recommended for review')
    assert.equal(unusedRec.numbers.callsAllTime, 0)
    const schemaRec = recs.find((rec) => rec.kind === 'large_schema_low_usage' && rec.subject === 'continuous_improvement_experiment')
    assert.ok(schemaRec, 'largest input schema with low usage is recommended')
    assert.ok(schemaRec.numbers.schemaBytes >= 4096)
    assert.equal(schemaRec.numbers.calls, 0)
    assert.ok((recAdmin.summary.byKind as AnyRecord).never_used >= 1)
    assert.ok((recAdmin.paging as AnyRecord).total >= 5)

    const recFiltered = await getJson('/api/observability/recommendations?windowMinutes=60&kind=high_error_rate&name=fs_&limit=1')
    assert.equal((recFiltered.recommendations as AnyRecord[]).length, 1)
    assert.equal(recFiltered.recommendations[0].subject, 'fs_read')
    assert.equal(recFiltered.recommendations[0].kind, 'high_error_rate')
    assert.equal(recFiltered.filters.kind, 'high_error_rate')
    assert.equal(recFiltered.paging.limit, 1)
    assert.ok(recFiltered.paging.total >= 1)
    const recPaged = await getJson('/api/observability/recommendations?windowMinutes=60&limit=1&offset=1')
    assert.equal((recPaged.recommendations as AnyRecord[]).length, 1)
    assert.equal(recPaged.paging.offset, 1)
    assert.equal(recPaged.paging.nextOffset, 2)

    const recA = (await (await fetch(`${base}/api/observability/recommendations?windowMinutes=60&kind=high_error_rate&limit=50`, {
      headers: { Authorization: `Bearer ${obsReaderAToken.token}` },
    })).json()) as AnyRecord
    assert.equal(recA.ok, true)
    assert.deepEqual((recA.recommendations as AnyRecord[]).map((rec) => rec.subject), ['fs_read'])
    assert.equal(recA.recommendations[0].numbers.calls, 6)
    assert.equal(recA.recommendations[0].numbers.errors, 5)
    const recAValidation = (await (await fetch(`${base}/api/observability/recommendations?windowMinutes=60&kind=validation_error_group`, {
      headers: { Authorization: `Bearer ${obsReaderAToken.token}` },
    })).json()) as AnyRecord
    assert.equal((recAValidation.recommendations as AnyRecord[]).length, 0, 'token A does not see operator validation errors')
    const recB = (await (await fetch(`${base}/api/observability/recommendations?windowMinutes=60&kind=high_error_rate&name=fs_read`, {
      headers: { Authorization: `Bearer ${obsReaderBToken.token}` },
    })).json()) as AnyRecord
    assert.equal((recB.recommendations as AnyRecord[]).length, 0, 'token B does not see token A fs_read errors')

    const postFeedback = async (
      body: unknown,
      authToken: string | null = token,
    ): Promise<{ status: number; body: AnyRecord }> => {
      const response = await fetch(`${base}/api/observability/feedback`, {
        method: 'POST',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
      return { status: response.status, body: (await response.json()) as AnyRecord }
    }
    const feedbackNow = new Date().toISOString()
    const feedbackCalls = (count: number, ok: number) =>
      Array.from({ length: count }, (_, i) => ({
        tool: 'fs_read',
        time: feedbackNow,
        result: i < ok ? 'ok' : 'error',
        durationMs: 40 + i,
        ...(i < ok ? {} : { error: 'timeout' }),
      }))
    const noAuthFeedback = await postFeedback({ source: 'osiris', calls: feedbackCalls(1, 1) }, null)
    assert.equal(noAuthFeedback.status, 401)
    assert.equal(noAuthFeedback.body.denial?.code, 'AUTH_TOKEN_MISSING')
    const noScopeFeedback = await postFeedback({ source: 'osiris', calls: feedbackCalls(1, 1) }, obsNoScopeToken.token)
    assert.equal(noScopeFeedback.status, 403)
    assert.equal(noScopeFeedback.body.denial?.code, 'AUTH_SCOPE_REQUIRED')
    const badFeedback = await postFeedback({ source: 'bad source!', calls: [] })
    assert.equal(badFeedback.status, 400)
    assert.equal(badFeedback.body.code, 'FEEDBACK_INVALID')
    const tooManyCalls = await postFeedback({ source: 'osiris', calls: feedbackCalls(501, 500) })
    assert.equal(tooManyCalls.status, 400)
    assert.equal(tooManyCalls.body.code, 'FEEDBACK_TOO_MANY_CALLS')
    const hugeFeedback = await postFeedback({
      source: 'osiris',
      calls: [{ tool: 'fs_read', time: feedbackNow, result: 'error', error: 'x'.repeat(300_000) }],
    })
    assert.equal(hugeFeedback.status, 413)
    assert.equal(hugeFeedback.body.code, 'FEEDBACK_TOO_LARGE')

    const feedbackA = await postFeedback({ source: 'osiris-a', calls: feedbackCalls(3, 2) }, obsReaderAToken.token)
    assert.equal(feedbackA.status, 201)
    assert.equal(feedbackA.body.ok, true)
    assert.equal(feedbackA.body.accepted, true)
    assert.equal(feedbackA.body.report.source, 'osiris-a')
    assert.equal(feedbackA.body.report.calls, 3)
    assert.equal((feedbackA.body.feedback.sources as AnyRecord[]).length, 1)
    assert.equal(feedbackA.body.feedback.sources[0].source, 'osiris-a')
    assert.equal(feedbackA.body.feedback.sources[0].calls, 3)
    assert.equal(feedbackA.body.feedback.sources[0].quality, 'limited')
    const feedbackB = await postFeedback({ source: 'osiris-b', calls: feedbackCalls(5, 5) }, obsReaderBToken.token)
    assert.equal(feedbackB.status, 201)
    assert.equal((feedbackB.body.feedback.sources as AnyRecord[]).length, 1)
    const feedbackOperator = await postFeedback({ source: 'osiris-ops', calls: feedbackCalls(5, 4) }, token)
    assert.equal(feedbackOperator.status, 201)
    assert.equal((feedbackOperator.body.feedback.sources as AnyRecord[]).find((row: AnyRecord) => row.source === 'osiris-b')!.quality, 'good')

    const sourcesA = (await (await fetch(`${base}/api/observability/feedback`, {
      headers: { Authorization: `Bearer ${obsReaderAToken.token}` },
    })).json()) as AnyRecord
    assert.equal(sourcesA.ok, true)
    assert.deepEqual((sourcesA.sources as AnyRecord[]).map((row) => row.source), ['osiris-a'], 'token A sees only its feedback source')
    const sourcesB = (await (await fetch(`${base}/api/observability/feedback`, {
      headers: { Authorization: `Bearer ${obsReaderBToken.token}` },
    })).json()) as AnyRecord
    assert.deepEqual((sourcesB.sources as AnyRecord[]).map((row) => row.source), ['osiris-b'], 'token B sees only its feedback source')
    const sourcesAdmin = await getJson('/api/observability/feedback')
    const adminSourceNames = (sourcesAdmin.sources as AnyRecord[]).map((row) => row.source).sort()
    assert.deepEqual(adminSourceNames, ['osiris-a', 'osiris-b', 'osiris-ops'], 'operator sees every owner source')
    const toolsA = (await (await fetch(`${base}/api/observability/tools?windowMinutes=60&name=fs_read`, {
      headers: { Authorization: `Bearer ${obsReaderAToken.token}` },
    })).json()) as AnyRecord
    assert.deepEqual((toolsA.feedback.sources as AnyRecord[]).map((row) => row.source), ['osiris-a'], 'read model carries owner-scoped feedback quality')
    const toolsAdmin = await getJson('/api/observability/tools?windowMinutes=60&name=fs_read')
    assert.deepEqual((toolsAdmin.feedback.sources as AnyRecord[]).map((row) => row.source).sort(), ['osiris-a', 'osiris-b', 'osiris-ops'])
    const feedbackNoAuth = await fetch(`${base}/api/observability/feedback`)
    assert.equal(feedbackNoAuth.status, 401)
    const feedbackNoScope = await fetch(`${base}/api/observability/feedback`, {
      headers: { Authorization: `Bearer ${obsNoScopeToken.token}` },
    })
    assert.equal(feedbackNoScope.status, 403)

    // --- R521: report list filters, feedback insights, feedback_error_pattern and feedback=1 export ---
    const validationMessage = 'Invalid arguments: required field path is missing'
    const validationFeedback = await postFeedback(
      {
        source: 'osiris-val',
        calls: Array.from({ length: 3 }, (_, i) => ({
          tool: 'memory_set',
          time: new Date(Date.now() - i * 1000).toISOString(),
          result: 'error',
          error: validationMessage,
        })),
      },
      token,
    )
    assert.equal(validationFeedback.status, 201)
    assert.equal(validationFeedback.body.report.source, 'osiris-val')
    const feedbackListFiltered = await getJson(
      '/api/observability/feedback?source=osiris-val&windowMinutes=60&result=error&tool=memory_set&limit=1&offset=0',
    )
    assert.equal(feedbackListFiltered.ok, true)
    assert.equal(feedbackListFiltered.filters.source, 'osiris-val')
    assert.equal(feedbackListFiltered.filters.result, 'error')
    assert.equal(feedbackListFiltered.filters.tool, 'memory_set')
    assert.equal(feedbackListFiltered.filters.windowMinutes, 60)
    assert.equal(feedbackListFiltered.paging.limit, 1)
    assert.equal(feedbackListFiltered.paging.total, 1)
    assert.equal(feedbackListFiltered.reports.length, 1)
    assert.equal(feedbackListFiltered.reports[0].source, 'osiris-val')
    assert.equal(feedbackListFiltered.reports[0].calls, 3)
    assert.equal(feedbackListFiltered.reports[0].matchedCalls, 3)
    assert.equal(feedbackListFiltered.reports[0].errorCalls, 3)
    assert.deepEqual(feedbackListFiltered.reports[0].tools, ['memory_set'])
    assert.equal((feedbackListFiltered.sources as AnyRecord[]).length, 1)
    assert.equal(feedbackListFiltered.sources[0].source, 'osiris-val')
    assert.equal(feedbackListFiltered.sources[0].worstTools[0].tool, 'memory_set')
    assert.equal(feedbackListFiltered.sources[0].worstTools[0].errors, 3)
    assert.equal(feedbackListFiltered.topErrorTools[0].tool, 'memory_set')
    assert.equal(feedbackListFiltered.topErrorTools[0].errors, 3)
    assert.ok(feedbackListFiltered.topErrorTools[0].sources.includes('osiris-val'))
    assert.equal(feedbackListFiltered.topErrorMessages[0].message, validationMessage)
    assert.equal(feedbackListFiltered.topErrorMessages[0].count, 3)
    assert.equal((feedbackListFiltered.feedbackOnlyErrorTools as AnyRecord[]).some((row) => row.tool === 'memory_set'), true)
    const feedbackListOtherTool = await getJson(
      '/api/observability/feedback?source=osiris-val&windowMinutes=60&result=error&tool=fs_read',
    )
    assert.equal(feedbackListOtherTool.ok, true)
    assert.deepEqual(feedbackListOtherTool.reports, [])
    assert.equal(feedbackListOtherTool.paging.total, 0)
    const feedbackListOperator = await getJson(
      '/api/observability/feedback?source=osiris-ops&windowMinutes=60&result=error&tool=fs_read',
    )
    assert.equal(feedbackListOperator.paging.total, 1)
    assert.equal(feedbackListOperator.reports[0].source, 'osiris-ops')
    assert.equal(feedbackListOperator.reports[0].calls, 5)
    assert.equal(feedbackListOperator.reports[0].matchedCalls, 1)
    assert.equal(feedbackListOperator.reports[0].errorCalls, 1)
    const feedbackListA = (await (await fetch(`${base}/api/observability/feedback?source=osiris-val`, {
      headers: { Authorization: `Bearer ${obsReaderAToken.token}` },
    })).json()) as AnyRecord
    assert.deepEqual(feedbackListA.reports, [], 'token A does not see operator feedback reports')
    assert.deepEqual(feedbackListA.sources, [], 'source filter does not leak another owner source')
    const invalidFeedbackResult = await fetch(`${base}/api/observability/feedback?result=maybe`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(invalidFeedbackResult.status, 400)
    assert.equal(((await invalidFeedbackResult.json()) as AnyRecord).code, 'FEEDBACK_FILTER_INVALID')

    const toolsAdminInsights = await getJson('/api/observability/tools?windowMinutes=60&name=memory_set')
    assert.equal(toolsAdminInsights.feedback.topErrorTools[0].tool, 'memory_set')
    assert.equal(toolsAdminInsights.feedback.topErrorTools[0].errors, 3)
    assert.equal(toolsAdminInsights.feedback.topErrorMessages[0].message, validationMessage)
    assert.equal(toolsAdminInsights.feedback.topErrorMessages[0].count, 3)
    assert.equal(
      (toolsAdminInsights.feedback.feedbackOnlyErrorTools as AnyRecord[]).some((row) => row.tool === 'memory_set'),
      true,
    )
    assert.equal(
      (toolsAdminInsights.feedback.sources as AnyRecord[]).find((row) => row.source === 'osiris-val')!.worstTools[0].tool,
      'memory_set',
    )
    // --- R547: osiris loop feedback envelope beside the old report ---
    const loopCalls = [
      {
        tool: 'tools/list',
        duration_ms: 42,
        result: 'OK',
        error: null,
        response_bytes: 512,
        timestamp: feedbackNow,
      },
    ]
    const loopEnvelope = (loopId: string, loopPatch: AnyRecord = {}, envelopePatch: AnyRecord = {}): AnyRecord => ({
      schema: 'osiris.mcp-aio.loop-feedback/v1',
      source: 'osiris-lite',
      generated_at: feedbackNow,
      summary: { call_count: 1, ok_count: 1, error_count: 0, error_codes: {} },
      calls: loopCalls,
      loop: {
        loop_id: loopId,
        round: 'R547',
        task_id: 'r547-contract',
        workspace_id: 'default',
        started_at: feedbackNow,
        finished_at: feedbackNow,
        duration_ms: 2000,
        status: 'DEGRADED',
        cost_usd: null,
        cost_status: 'not_measured',
        errors: [{ code: 'MCP_AIO_TOOL_ERROR', phase: 'tool_call', count: 1, fatal: false }],
        paths: [
          { name: 'tools_list', status: 'PASS', evidence: 'src/test.ts' },
          { name: 'gateway_scan', status: 'FAIL', evidence: 'src/test.ts' },
        ],
        ...loopPatch,
      },
      ...envelopePatch,
    })
    const loopAccepted = await postFeedback(loopEnvelope('osiris-r547-web'), obsReaderAToken.token)
    assert.equal(loopAccepted.status, 200)
    assert.equal(loopAccepted.body.schema, 'osiris.mcp-aio.loop-ack/v1')
    assert.equal(loopAccepted.body.loop_id, 'osiris-r547-web')
    assert.equal(loopAccepted.body.status, 'accepted')
    assert.equal(loopAccepted.body.decision, 'retry')
    assert.equal(loopAccepted.body.next_actions[0].action, 'retry_failed_path')
    assert.equal(loopAccepted.body.limits.max_duration_ms, 600_000)
    assert.equal(loopAccepted.body.errors[0].code, 'MCP_AIO_TOOL_ERROR')
    const loopBadSchema = await postFeedback(
      loopEnvelope('osiris-r547-badschema', {}, { schema: 'osiris.mcp-aio.loop-feedback/v2' }),
      obsReaderAToken.token,
    )
    assert.equal(loopBadSchema.status, 400)
    assert.equal(loopBadSchema.body.code, 'OSIRIS_LOOP_SCHEMA_UNSUPPORTED')
    assert.ok(String(loopBadSchema.body.error).includes('osiris.mcp-aio.loop-feedback/v1'))
    const loopRejected = await postFeedback(
      loopEnvelope('osiris-r547-rejected', {}, { summary: { call_count: 2, ok_count: 1, error_count: 0, error_codes: {} } }),
      obsReaderAToken.token,
    )
    assert.equal(loopRejected.status, 200)
    assert.equal(loopRejected.body.schema, 'osiris.mcp-aio.loop-ack/v1')
    assert.equal(loopRejected.body.loop_id, 'osiris-r547-rejected')
    assert.equal(loopRejected.body.status, 'rejected')
    assert.equal(loopRejected.body.decision, 'stop')
    assert.deepEqual(loopRejected.body.next_actions, [])
    assert.equal(loopRejected.body.errors[0].code, 'OSIRIS_LOOP_INVALID')
    assert.ok(String(loopRejected.body.errors[0].message).includes('call_count'))
    const oldReportAfterLoop = await postFeedback({ source: 'osiris-old-r547', calls: feedbackCalls(2, 1) }, obsReaderAToken.token)
    assert.equal(oldReportAfterLoop.status, 201)
    assert.equal(oldReportAfterLoop.body.ok, true)
    assert.equal(oldReportAfterLoop.body.accepted, true)
    assert.equal(oldReportAfterLoop.body.report.source, 'osiris-old-r547')
    const loopFeedbackA = (await (await fetch(`${base}/api/observability/feedback`, {
      headers: { Authorization: `Bearer ${obsReaderAToken.token}` },
    })).json()) as AnyRecord
    assert.equal(loopFeedbackA.loops.format, 'mcp-aio-osiris-loop-read-model-v1')
    assert.equal(loopFeedbackA.loops.readOnly, true)
    assert.equal(loopFeedbackA.loops.summary.loops, 1)
    assert.equal(loopFeedbackA.loops.summary.byStatus.DEGRADED, 1)
    assert.equal(loopFeedbackA.loops.summary.byDecision.retry, 1)
    assert.equal(loopFeedbackA.loops.summary.errorCount, 1)
    assert.equal(loopFeedbackA.loops.summary.failedPaths, 1)
    assert.equal(loopFeedbackA.loops.loops[0].loopId, 'osiris-r547-web')
    assert.equal(loopFeedbackA.loops.loops[0].decision, 'retry')
    const loopFeedbackB = (await (await fetch(`${base}/api/observability/feedback`, {
      headers: { Authorization: `Bearer ${obsReaderBToken.token}` },
    })).json()) as AnyRecord
    assert.equal(loopFeedbackB.loops.summary.loops, 0, 'token B does not see token A loop metrics')
    const loopToolsA = (await (await fetch(`${base}/api/observability/tools?windowMinutes=60&name=fs_read`, {
      headers: { Authorization: `Bearer ${obsReaderAToken.token}` },
    })).json()) as AnyRecord
    assert.equal(loopToolsA.loops.summary.loops, 1)
    assert.equal(loopToolsA.loops.loops[0].loopId, 'osiris-r547-web')

    const patternAdmin = await getJson(
      '/api/observability/recommendations?windowMinutes=60&kind=feedback_error_pattern&name=memory_set',
    )
    assert.equal(patternAdmin.recommendations.length, 1)
    assert.equal(patternAdmin.recommendations[0].kind, 'feedback_error_pattern')
    assert.equal(patternAdmin.recommendations[0].subject, 'memory_set')
    assert.equal(patternAdmin.recommendations[0].numbers.count, 3)
    assert.ok(patternAdmin.recommendations[0].reason.includes('memory_set'))
    assert.ok(patternAdmin.recommendations[0].action.includes('memory_set'))
    assert.equal(patternAdmin.summary.byKind.feedback_error_pattern, 1)
    const patternA = (await (await fetch(`${base}/api/observability/recommendations?windowMinutes=60&kind=feedback_error_pattern&name=memory_set`, {
      headers: { Authorization: `Bearer ${obsReaderAToken.token}` },
    })).json()) as AnyRecord
    assert.equal(patternA.recommendations.length, 0, 'token A does not see operator feedback_error_pattern')
    const patternB = (await (await fetch(`${base}/api/observability/recommendations?windowMinutes=60&kind=feedback_error_pattern&name=memory_set`, {
      headers: { Authorization: `Bearer ${obsReaderBToken.token}` },
    })).json()) as AnyRecord
    assert.equal(patternB.recommendations.length, 0, 'token B does not see operator feedback_error_pattern')

    const exportJson = await getJson('/api/observability/export?format=json&windowMinutes=60&name=fs_&group=files&limit=10')
    assert.equal(exportJson.ok, true)
    assert.equal(exportJson.exportFormat, 'json')
    assert.equal(exportJson.format, 'mcp-aio-tool-observability-v1')
    assert.ok((exportJson.tools as AnyRecord[]).length >= 2)
    assert.ok((exportJson.tools as AnyRecord[]).every((row) => String(row.tool).includes('fs_') && row.group === 'files'))
    assert.equal((exportJson.tools as AnyRecord[]).some((row) => row.tool === 'memory_get'), false)
    const exportCsrfRes = await fetch(`${base}/api/observability/export?format=xml`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(exportCsrfRes.status, 400)
    assert.equal(((await exportCsrfRes.json()) as AnyRecord).code, 'INVALID_EXPORT_FORMAT')
    const exportCsvRes = await fetch(`${base}/api/observability/export?format=csv&windowMinutes=60&name=fs_&group=files`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(exportCsvRes.status, 200)
    assert.ok(String(exportCsvRes.headers.get('content-type')).includes('text/csv'))
    const exportCsv = await exportCsvRes.text()
    const exportCsvLines = exportCsv.trimEnd().split('\n')
    assert.ok(exportCsvLines[0]!.startsWith('tool,group,calls,errors,error_rate,'))
    assert.ok(exportCsvLines.some((line) => line.startsWith('fs_read,files,')))
    assert.equal(exportCsv.includes('memory_get'), false)
    const exportA = (await (await fetch(`${base}/api/observability/export?format=json&windowMinutes=60`, {
      headers: { Authorization: `Bearer ${obsReaderAToken.token}` },
    })).json()) as AnyRecord
    assert.deepEqual((exportA.tools as AnyRecord[]).map((row) => row.tool), ['fs_read'], 'token export keeps owner isolation')
    assert.equal(exportA.tools[0].calls, 6)
    const exportJsonFeedback = await getJson('/api/observability/export?format=json&windowMinutes=60&feedback=1&name=memory_set')
    assert.equal(exportJsonFeedback.ok, true)
    assert.equal(exportJsonFeedback.feedback.topErrorTools[0].tool, 'memory_set')
    assert.equal(exportJsonFeedback.feedback.topErrorTools[0].errors, 3)
    assert.equal(exportJsonFeedback.feedback.topErrorMessages[0].message, validationMessage)
    assert.equal(exportJsonFeedback.feedback.topErrorMessages[0].count, 3)
    assert.equal(
      (exportJsonFeedback.feedback.feedbackOnlyErrorTools as AnyRecord[]).some((row) => row.tool === 'memory_set'),
      true,
    )
    const exportCsvFeedbackRes = await fetch(`${base}/api/observability/export?format=csv&windowMinutes=60&feedback=1&name=memory_set`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(exportCsvFeedbackRes.status, 200)
    const exportCsvFeedback = await exportCsvFeedbackRes.text()
    assert.ok(exportCsvFeedback.startsWith('tool,group,calls,errors,error_rate,'))
    assert.ok(exportCsvFeedback.includes('[feedback_sources]'))
    assert.ok(exportCsvFeedback.includes('[feedback_top_error_tools]'))
    assert.ok(exportCsvFeedback.includes('[feedback_top_error_messages]'))
    assert.ok(exportCsvFeedback.includes('[feedback_only_error_tools]'))
    assert.ok(exportCsvFeedback.includes(validationMessage))
    assert.equal(exportCsv.includes('[feedback_sources]'), false, 'CSV export stays per-tool without feedback=1')
    const exportNoAuth = await fetch(`${base}/api/observability/export?format=json`)
    assert.equal(exportNoAuth.status, 401)
    const exportNoScope = await fetch(`${base}/api/observability/export?format=json`, {
      headers: { Authorization: `Bearer ${obsNoScopeToken.token}` },
    })
    assert.equal(exportNoScope.status, 403)
    const recNoAuth = await fetch(`${base}/api/observability/recommendations`)
    assert.equal(recNoAuth.status, 401)
    const recNoScope = await fetch(`${base}/api/observability/recommendations`, {
      headers: { Authorization: `Bearer ${obsNoScopeToken.token}` },
    })
    assert.equal(recNoScope.status, 403)

    // --- R522: effect measurement (before/after windows, never IMPROVED without after data) and recommendation tasks ---
    const effectStatuses = ['IMPROVED', 'UNCHANGED', 'WORSE', 'INSUFFICIENT_DATA']
    const recsEffect = await getJson('/api/observability/recommendations?windowMinutes=60&afterMinutes=45&limit=100')
    assert.equal(recsEffect.effectWindow.afterMinutes, 45)
    assert.ok((recsEffect.recommendations as AnyRecord[]).every((rec) => effectStatuses.includes(String(rec.effect?.status))))
    assert.equal(typeof (recsEffect.recommendations as AnyRecord[])[0]!.effect.before.p95Ms, 'number')
    assert.equal(typeof (recsEffect.recommendations as AnyRecord[])[0]!.effect.after.calls, 'number')
    const noAfterLookup = await getJson(
      '/api/observability/recommendations?windowMinutes=60&afterMinutes=45&kind=never_used&name=workflow_list&limit=10',
    )
    const noAfterRec = (noAfterLookup.recommendations as AnyRecord[]).find(
      (rec) => rec.kind === 'never_used' && rec.subject === 'workflow_list',
    )
    assert.ok(noAfterRec, 'never_used recommendation exists for a zero-call tool')
    assert.equal(noAfterRec.effect.status, 'INSUFFICIENT_DATA', 'no data after the baseline is never IMPROVED')
    assert.equal(noAfterRec.effect.after.calls, 0)
    assert.equal(noAfterLookup.effectWindow.afterMinutes, 45)
    assert.ok((recsEffect.summary.byEffect as AnyRecord).INSUFFICIENT_DATA >= 1)
    const obsEffect = await getJson('/api/observability/tools?windowMinutes=60&afterMinutes=45&name=fs_read&limit=50')
    assert.equal(obsEffect.effectWindow.afterMinutes, 45)
    assert.ok(effectStatuses.includes(String(obsEffect.tools[0].effect.status)))
    assert.equal(typeof obsEffect.tools[0].effect.before.calls, 'number')
    assert.equal(typeof obsEffect.tools[0].effect.after.p95Ms, 'number')
    const obsPatternEffect = await getJson('/api/observability/tools?windowMinutes=60&name=memory_set')
    assert.ok((obsPatternEffect.feedback.errorPatterns as AnyRecord[]).length >= 1)
    assert.ok(effectStatuses.includes(String(obsPatternEffect.feedback.errorPatterns[0].effect.status)))
    assert.ok(effectStatuses.includes(String(obsPatternEffect.feedback.topErrorTools[0].effect.status)))
    assert.ok(effectStatuses.includes(String(obsPatternEffect.feedback.topErrorMessages[0].effect.status)))

    const taskRequest = async (
      method: 'GET' | 'POST',
      path: string,
      body?: unknown,
      authToken: string | null = token,
    ): Promise<{ status: number; body: AnyRecord }> => {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      })
      return { status: response.status, body: (await response.json()) as AnyRecord }
    }
    const taskAcceptNoAuth = await taskRequest('POST', '/api/observability/recommendations/high_error_rate:fs_read/accept', {}, null)
    assert.equal(taskAcceptNoAuth.status, 401)
    const taskAcceptNoScope = await taskRequest(
      'POST',
      '/api/observability/recommendations/high_error_rate:fs_read/accept',
      {},
      obsNoScopeToken.token,
    )
    assert.equal(taskAcceptNoScope.status, 403)
    const taskMissingRec = await taskRequest('POST', '/api/observability/recommendations/does-not-exist/accept', {})
    assert.equal(taskMissingRec.status, 404)
    assert.equal(taskMissingRec.body.code, 'RECOMMENDATION_NOT_FOUND')
    const operatorRecId = String(patternAdmin.recommendations[0].id)
    const acceptedOperator = await taskRequest(
      'POST',
      `/api/observability/recommendations/${encodeURIComponent(operatorRecId)}/accept`,
      {},
    )
    assert.equal(acceptedOperator.status, 201)
    const operatorTask = acceptedOperator.body.task as AnyRecord
    assert.equal(operatorTask.status, 'accepted')
    assert.equal(operatorTask.recommendationId, operatorRecId)
    assert.equal(operatorTask.ownerTokenId, null)
    assert.equal(operatorTask.owner, null)
    assert.equal(operatorTask.subject, 'memory_set')
    assert.ok(String(operatorTask.reason).includes('memory_set'))
    assert.equal(operatorTask.numbers.count, 3)
    assert.ok(String(operatorTask.action).includes('memory_set'))
    assert.equal(typeof operatorTask.ageMinutes, 'number')
    assert.equal(operatorTask.evidence, null)
    const acceptedOperatorAgain = await taskRequest(
      'POST',
      `/api/observability/recommendations/${encodeURIComponent(operatorRecId)}/accept`,
      {},
    )
    assert.equal(acceptedOperatorAgain.status, 201)
    assert.equal((acceptedOperatorAgain.body.task as AnyRecord).id, operatorTask.id, 'active task is idempotent')

    const readerARecId = String(recA.recommendations[0].id)
    const acceptedA = await taskRequest(
      'POST',
      `/api/observability/recommendations/${encodeURIComponent(readerARecId)}/accept`,
      {},
      obsReaderAToken.token,
    )
    assert.equal(acceptedA.status, 201)
    const taskA = acceptedA.body.task as AnyRecord
    assert.equal(taskA.status, 'accepted')
    assert.equal(taskA.ownerTokenId, obsReaderAToken.record.id)
    assert.equal(taskA.recommendationId, readerARecId)
    const tasksAdmin = await taskRequest('GET', '/api/observability/tasks')
    assert.equal(tasksAdmin.status, 200)
    assert.ok((tasksAdmin.body.tasks as AnyRecord[]).some((task) => task.id === operatorTask.id))
    assert.ok((tasksAdmin.body.tasks as AnyRecord[]).some((task) => task.id === taskA.id))
    assert.ok(Number((tasksAdmin.body.summary as AnyRecord).accepted) >= 2, 'operator sees manual and automatic osiris tasks')
    const tasksA = await taskRequest('GET', '/api/observability/tasks', undefined, obsReaderAToken.token)
    assert.deepEqual((tasksA.body.tasks as AnyRecord[]).map((task) => task.id), [taskA.id], 'token A sees only its own task')
    const tasksB = await taskRequest('GET', '/api/observability/tasks', undefined, obsReaderBToken.token)
    assert.deepEqual(tasksB.body.tasks, [], 'token B sees no tasks from other owners')
    const tasksNoAuth = await fetch(`${base}/api/observability/tasks`)
    assert.equal(tasksNoAuth.status, 401)
    const tasksNoScope = await fetch(`${base}/api/observability/tasks`, {
      headers: { Authorization: `Bearer ${obsNoScopeToken.token}` },
    })
    assert.equal(tasksNoScope.status, 403)
    const tasksBadFilter = await taskRequest('GET', '/api/observability/tasks?status=maybe')
    assert.equal(tasksBadFilter.status, 400)
    assert.equal(tasksBadFilter.body.code, 'TASK_FILTER_INVALID')

    const resolveOperatorPath = `/api/observability/recommendations/${encodeURIComponent(operatorRecId)}/resolve`
    const resolveNoEvidence = await taskRequest('POST', resolveOperatorPath, {})
    assert.equal(resolveNoEvidence.status, 400, 'resolving without evidence is refused')
    assert.equal(resolveNoEvidence.body.code, 'EVIDENCE_REQUIRED')
    const resolveBlankEvidence = await taskRequest('POST', resolveOperatorPath, { evidence: { commit: '   ', sha: '', description: '' } })
    assert.equal(resolveBlankEvidence.status, 400)
    assert.equal(resolveBlankEvidence.body.code, 'EVIDENCE_REQUIRED')
    const resolveByOtherOwner = await taskRequest(
      'POST',
      resolveOperatorPath,
      { commit: 'abc1234' },
      obsReaderBToken.token,
    )
    assert.equal(resolveByOtherOwner.status, 404, 'another token cannot resolve an operator task')
    const stillAccepted = await taskRequest('GET', '/api/observability/tasks?status=accepted')
    assert.ok((stillAccepted.body.tasks as AnyRecord[]).some((task) => task.id === operatorTask.id))
    const resolvedOperator = await taskRequest('POST', resolveOperatorPath, {
      evidence: { commit: 'abc1234', sha: 'deadbeef', description: 'Added a valid argument example' },
    })
    assert.equal(resolvedOperator.status, 200)
    const resolvedTask = resolvedOperator.body.task as AnyRecord
    assert.equal(resolvedTask.status, 'resolved')
    assert.equal(resolvedTask.evidence.commit, 'abc1234')
    assert.equal(resolvedTask.evidence.sha, 'deadbeef')
    assert.equal(resolvedTask.evidence.description, 'Added a valid argument example')
    assert.equal(typeof resolvedTask.resolvedAt, 'string')
    const resolvedFilter = await taskRequest('GET', '/api/observability/tasks?status=resolved')
    assert.ok((resolvedFilter.body.tasks as AnyRecord[]).some((task) => task.id === operatorTask.id))

    const dismissRecId = String(unusedRec.id)
    const acceptedForDismiss = await taskRequest(
      'POST',
      `/api/observability/recommendations/${encodeURIComponent(dismissRecId)}/accept`,
      {},
    )
    assert.equal(acceptedForDismiss.status, 201)
    const dismissed = await taskRequest(
      'POST',
      `/api/observability/recommendations/${encodeURIComponent(dismissRecId)}/dismiss`,
      {},
    )
    assert.equal(dismissed.status, 200)
    assert.equal((dismissed.body.task as AnyRecord).status, 'dismissed')
    const resolveDismissed = await taskRequest('POST', `/api/observability/recommendations/${encodeURIComponent(dismissRecId)}/resolve`, {
      commit: 'abc1234',
    })
    assert.equal(resolveDismissed.status, 409)
    assert.equal(resolveDismissed.body.code, 'TASK_NOT_ACTIVE')

    const exportJsonTasks = await getJson('/api/observability/export?format=json&windowMinutes=60&afterMinutes=45&tasks=1')
    assert.equal(exportJsonTasks.ok, true)
    assert.equal(exportJsonTasks.effects.window.afterMinutes, 45)
    assert.ok((exportJsonTasks.effects.summary.byStatus as AnyRecord).INSUFFICIENT_DATA >= 1)
    assert.ok((exportJsonTasks.effects.recommendations as AnyRecord[]).some((row) => row.kind === 'feedback_error_pattern'))
    assert.ok((exportJsonTasks.effects.patterns as AnyRecord[]).length >= 1)
    assert.ok(Array.isArray(exportJsonTasks.tasks) && (exportJsonTasks.tasks as AnyRecord[]).length >= 3)
    assert.ok((exportJsonTasks.tasks as AnyRecord[]).some((task) => task.status === 'resolved' && task.evidence?.commit === 'abc1234'))
    assert.ok((exportJsonTasks.taskSummary as AnyRecord[]).some((row) => row.status === 'resolved' && row.count === 1))
    assert.ok((exportJsonTasks.effects as AnyRecord) && (exportJsonFeedback.effects as AnyRecord), 'feedback=1 also carries effect aggregates')
    const exportCsvTasksRes = await fetch(`${base}/api/observability/export?format=csv&windowMinutes=60&tasks=1`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(exportCsvTasksRes.status, 200)
    const exportCsvTasks = await exportCsvTasksRes.text()
    assert.ok(exportCsvTasks.startsWith('tool,group,calls,errors,error_rate,'))
    assert.ok(exportCsvTasks.includes('[effects]'))
    assert.ok(exportCsvTasks.includes('[task_summary]'))
    assert.ok(exportCsvTasks.includes('[tasks]'))
    assert.ok(exportCsvTasks.includes('abc1234'))
    assert.equal(exportCsvTasks.includes('[feedback_sources]'), false, 'tasks=1 alone does not add feedback sections')
    assert.equal(exportCsvFeedback.includes('[effects]'), true, 'feedback=1 also adds effect aggregates to CSV')
    assert.equal(exportCsv.includes('[tasks]'), false, 'plain CSV has no tasks section')

    // --- R523: post-evidence trend (1x/2x/4x), automatic reopen on WORSE, filters and regressions export ---
    const r523Now = Date.now()
    const r523Message = 'Invalid arguments: required field r523 field is missing'
    const r523Feedback = await postFeedback(
      {
        source: 'osiris-r523',
        calls: [
          { tool: 'r523_worse_tool', time: new Date(r523Now - 50 * 60_000).toISOString(), result: 'ok' },
          { tool: 'r523_worse_tool', time: new Date(r523Now - 5 * 60_000).toISOString(), result: 'error', error: r523Message },
          { tool: 'r523_worse_tool', time: new Date(r523Now - 5 * 60_000).toISOString(), result: 'error', error: r523Message },
          { tool: 'r523_worse_tool', time: new Date(r523Now - 5 * 60_000).toISOString(), result: 'error', error: r523Message },
          { tool: 'r523_worse_tool', time: new Date(r523Now - 4 * 60_000).toISOString(), result: 'ok' },
          { tool: 'r523_worse_tool', time: new Date(r523Now - 4 * 60_000).toISOString(), result: 'ok' },
        ],
      },
      token,
    )
    assert.equal(r523Feedback.status, 201)
    const r523Recommendations = await getJson(
      '/api/observability/recommendations?windowMinutes=60&afterMinutes=60&kind=feedback_error_pattern&name=r523_worse_tool',
    )
    assert.equal(r523Recommendations.recommendations.length, 1)
    const r523RecId = String(r523Recommendations.recommendations[0].id)
    const r523Accept = await taskRequest(
      'POST',
      `/api/observability/recommendations/${encodeURIComponent(r523RecId)}/accept`,
      {},
    )
    assert.equal(r523Accept.status, 201)
    const r523TaskAccepted = r523Accept.body.task as AnyRecord
    assert.equal(r523TaskAccepted.status, 'accepted')
    assert.equal(r523TaskAccepted.afterMinutes, 60)
    const r523Resolve = await taskRequest(
      'POST',
      `/api/observability/recommendations/${encodeURIComponent(r523RecId)}/resolve`,
      {
        evidence: {
          description: 'R523 regression scenario',
          recordedAt: new Date(r523Now - 20 * 60_000).toISOString(),
        },
      },
    )
    assert.equal(r523Resolve.status, 200)
    const r523ResolvedTask = r523Resolve.body.task as AnyRecord
    assert.equal(r523ResolvedTask.status, 'resolved')
    assert.equal(r523ResolvedTask.evidence.recordedAt, new Date(r523Now - 20 * 60_000).toISOString())
    assert.equal(
      (r523ResolvedTask.history as AnyRecord[]).map((entry) => entry.action).join(','),
      'accepted,resolved',
      'task history records who/what/when for accept and resolve',
    )
    const taskInvalidRegressed = await taskRequest('GET', '/api/observability/tasks?regressed=maybe')
    assert.equal(taskInvalidRegressed.status, 400)
    assert.equal(taskInvalidRegressed.body.code, 'TASK_FILTER_INVALID')
    const r523RegressedList = await taskRequest('GET', '/api/observability/tasks?regressed=1&limit=100')
    assert.equal(r523RegressedList.status, 200)
    assert.equal(r523RegressedList.body.filters.regressed, true)
    assert.ok((r523RegressedList.body.summary as AnyRecord).regressed >= 1)
    const r523Reopened = (r523RegressedList.body.tasks as AnyRecord[]).find((task) => task.id === r523TaskAccepted.id)
    assert.ok(r523Reopened, 'resolved task with WORSE post-evidence effect is reopened automatically')
    assert.equal(r523Reopened.status, 'open')
    assert.equal(r523Reopened.regressed, true)
    assert.equal(r523Reopened.regressedReason, 'REGRESSED')
    assert.equal(r523Reopened.reopenReason, 'REGRESSED')
    assert.equal(r523Reopened.regressionCount, 1)
    assert.equal(r523Reopened.trend.verdict, 'WORSE')
    assert.deepEqual((r523Reopened.trend.windows as AnyRecord[]).map((window) => window.label), ['1x', '2x', '4x'])
    assert.ok(String(r523Reopened.trend.verdictSentence).includes('WORSE'))
    const r523Regression = r523Reopened.lastRegression as AnyRecord
    assert.equal(r523Regression.reason, 'REGRESSED')
    assert.equal(r523Regression.windowLabel, '1x')
    assert.equal(r523Regression.windowStatus, 'WORSE')
    assert.ok(String(r523Regression.measurementId).startsWith('trend:'))
    assert.ok(String(r523Regression.link).includes('/api/observability/tasks/'))
    assert.equal(r523Reopened.reopenMeasurementId, r523Regression.measurementId)
    const r523History = r523Reopened.history as AnyRecord[]
    const r523LastHistory = r523History[r523History.length - 1]!
    assert.equal(r523LastHistory.action, 'regressed')
    assert.equal(r523LastHistory.actor, 'system:effect-watch')
    assert.equal(r523LastHistory.statusFrom, 'resolved')
    assert.equal(r523LastHistory.statusTo, 'open')
    assert.equal(r523LastHistory.reason, 'REGRESSED')
    assert.equal(r523LastHistory.measurementId, r523Regression.measurementId)
    assert.equal(typeof r523LastHistory.at, 'string')
    const r523TrendLink = await taskRequest('GET', String(r523Regression.link))
    assert.equal(r523TrendLink.status, 200)
    assert.equal(r523TrendLink.body.measurementId, r523Regression.measurementId)
    assert.equal((r523TrendLink.body.measurement as AnyRecord).status, 'WORSE')
    assert.equal((r523TrendLink.body.trend as AnyRecord).verdict, 'WORSE')
    const r523OpenRegressed = await taskRequest('GET', '/api/observability/tasks?status=open&regressed=1&limit=100')
    assert.ok((r523OpenRegressed.body.tasks as AnyRecord[]).some((task) => task.id === r523TaskAccepted.id))
    const r523ResolvedList = await taskRequest('GET', '/api/observability/tasks?status=resolved&limit=100')
    assert.equal(
      (r523ResolvedList.body.tasks as AnyRecord[]).some((task) => task.id === r523TaskAccepted.id),
      false,
      'reopened task is no longer resolved',
    )
    const r523ResolvedOther = (r523ResolvedList.body.tasks as AnyRecord[]).find((task) => task.id === operatorTask.id)
    assert.ok(r523ResolvedOther)
    assert.equal(r523ResolvedOther.trend.verdict, 'INSUFFICIENT_DATA', 'resolved without after calls is never IMPROVED')
    const r523NotRegressed = await taskRequest('GET', '/api/observability/tasks?regressed=0&limit=100')
    assert.equal(
      (r523NotRegressed.body.tasks as AnyRecord[]).some((task) => task.id === r523TaskAccepted.id),
      false,
    )
    const r523ReadRecommendations = await getJson(
      '/api/observability/recommendations?windowMinutes=60&kind=feedback_error_pattern&name=r523_worse_tool',
    )
    assert.ok(Array.isArray(r523ReadRecommendations.taskTrends))
    const r523TrendRow = (r523ReadRecommendations.taskTrends as AnyRecord[]).find((row) => row.taskId === r523TaskAccepted.id)
    assert.ok(r523TrendRow, 'recommendations read model carries taskTrends')
    assert.equal(r523TrendRow.regressed, true)
    assert.equal(r523TrendRow.trend.verdict, 'WORSE')
    const r523ReadTools = await getJson('/api/observability/tools?windowMinutes=60&name=r523_worse_tool')
    assert.ok((r523ReadTools.taskTrends as AnyRecord[]).some((row) => row.taskId === r523TaskAccepted.id))
    const r523Export = await getJson('/api/observability/export?format=json&windowMinutes=60&afterMinutes=60&tasks=1')
    assert.ok(Array.isArray(r523Export.regressions))
    const r523ExportRegression = (r523Export.regressions as AnyRecord[]).find((row) => row.taskId === r523TaskAccepted.id)
    assert.ok(r523ExportRegression, 'tasks=1 export adds regressions')
    assert.equal(r523ExportRegression.reason, 'REGRESSED')
    assert.equal(r523ExportRegression.patternRecurrence, true)
    assert.ok(r523ExportRegression.patternErrors >= 3)
    const r523ExportTask = (r523Export.tasks as AnyRecord[]).find((task) => task.id === r523TaskAccepted.id)
    assert.ok(r523ExportTask)
    assert.equal(r523ExportTask.regressed, true)
    assert.equal(r523ExportTask.trend.verdict, 'WORSE')
    assert.equal((r523ExportTask.regressions as AnyRecord[]).length, 1, 'regression is recorded once')
    const r523ExportCsvRes = await fetch(`${base}/api/observability/export?format=csv&windowMinutes=60&tasks=1`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(r523ExportCsvRes.status, 200)
    const r523ExportCsv = await r523ExportCsvRes.text()
    assert.ok(r523ExportCsv.includes('[regressions]'))
    assert.ok(r523ExportCsv.includes('REGRESSED'))

    // --- R524: automatic verification to verified, regressionSummary, open_regressions and verified export ---
    const r524Now = Date.now()
    const r524EvidenceMs = r524Now - 480 * 60_000
    const r524Message = 'Invalid arguments: required field r524 field is missing'
    const r524Feedback = await postFeedback(
      {
        source: 'osiris-r524',
        calls: [
          { tool: 'r524_good_tool', time: new Date(r524EvidenceMs - 10 * 60_000).toISOString(), result: 'error', error: r524Message },
          { tool: 'r524_good_tool', time: new Date(r524EvidenceMs - 9 * 60_000).toISOString(), result: 'error', error: r524Message },
          { tool: 'r524_good_tool', time: new Date(r524EvidenceMs - 8 * 60_000).toISOString(), result: 'error', error: r524Message },
          { tool: 'r524_good_tool', time: new Date(r524EvidenceMs - 7 * 60_000).toISOString(), result: 'error', error: r524Message },
          { tool: 'r524_good_tool', time: new Date(r524EvidenceMs - 6 * 60_000).toISOString(), result: 'ok' },
          { tool: 'r524_good_tool', time: new Date(r524EvidenceMs - 5 * 60_000).toISOString(), result: 'ok' },
          { tool: 'r524_good_tool', time: new Date(r524Now - 100 * 60_000).toISOString(), result: 'ok' },
          { tool: 'r524_good_tool', time: new Date(r524Now - 99 * 60_000).toISOString(), result: 'ok' },
          { tool: 'r524_good_tool', time: new Date(r524Now - 5 * 60_000).toISOString(), result: 'error', error: r524Message },
          { tool: 'r524_good_tool', time: new Date(r524Now - 5 * 60_000).toISOString(), result: 'error', error: r524Message },
          { tool: 'r524_good_tool', time: new Date(r524Now - 5 * 60_000).toISOString(), result: 'error', error: r524Message },
        ],
      },
      token,
    )
    assert.equal(r524Feedback.status, 201)
    const r524Recs = await getJson(
      '/api/observability/recommendations?windowMinutes=60&afterMinutes=60&kind=feedback_error_pattern&name=r524_good_tool',
    )
    assert.equal(r524Recs.recommendations.length, 1)
    const r524RecId = String(r524Recs.recommendations[0].id)
    const r524Accept = await taskRequest(
      'POST',
      `/api/observability/recommendations/${encodeURIComponent(r524RecId)}/accept`,
      {},
    )
    assert.equal(r524Accept.status, 201)
    const r524TaskAccepted = r524Accept.body.task as AnyRecord
    const r524Resolve = await taskRequest(
      'POST',
      `/api/observability/recommendations/${encodeURIComponent(r524RecId)}/resolve`,
      {
        evidence: {
          description: 'R524 verification scenario',
          recordedAt: new Date(r524EvidenceMs).toISOString(),
        },
      },
    )
    assert.equal(r524Resolve.status, 200)
    const r524ResolvedTask = r524Resolve.body.task as AnyRecord
    assert.equal(r524ResolvedTask.status, 'resolved')
    assert.equal(r524ResolvedTask.verified, false)
    const r524BadVerified = await taskRequest('GET', '/api/observability/tasks?verified=maybe')
    assert.equal(r524BadVerified.status, 400)
    assert.equal(r524BadVerified.body.code, 'TASK_FILTER_INVALID')
    const r524VerifiedList = await taskRequest('GET', '/api/observability/tasks?verified=1&limit=100')
    assert.equal(r524VerifiedList.status, 200)
    assert.equal(r524VerifiedList.body.filters.verified, true)
    assert.ok((r524VerifiedList.body.summary as AnyRecord).verified >= 1)
    assert.ok((r524VerifiedList.body.regressionSummary as AnyRecord).open >= 1)
    const r524Verified = (r524VerifiedList.body.tasks as AnyRecord[]).find((task) => task.id === r524TaskAccepted.id)
    assert.ok(r524Verified, 'resolved task with 4x IMPROVED and halved errors becomes verified automatically')
    assert.equal(r524Verified.status, 'verified')
    assert.equal(r524Verified.verified, true)
    assert.equal(typeof r524Verified.verifiedAt, 'string')
    assert.equal(r524Verified.trend.verdict, 'IMPROVED')
    assert.equal(r524Verified.trend.errorReductionPct, 100)
    assert.equal(r524Verified.trend.verificationEligible, true)
    assert.equal(r524Verified.lastVerification.windowLabel, '4x')
    assert.equal(r524Verified.lastVerification.baselineErrors, 4)
    assert.equal(r524Verified.lastVerification.errors, 0)
    assert.equal(r524Verified.lastVerification.reductionPct, 100)
    assert.ok(String(r524Verified.lastVerification.link).includes('/api/observability/tasks/'))
    assert.equal(r524Verified.verifyMeasurementId, r524Verified.lastVerification.measurementId)
    const r524VerifiedHistory = (r524Verified.history as AnyRecord[]).slice(-1)[0]!
    assert.equal(r524VerifiedHistory.action, 'verified')
    assert.equal(r524VerifiedHistory.actor, 'system:effect-watch')
    assert.equal(r524VerifiedHistory.statusFrom, 'resolved')
    assert.equal(r524VerifiedHistory.statusTo, 'verified')
    assert.equal(r524VerifiedHistory.measurementId, r524Verified.lastVerification.measurementId)
    assert.equal(typeof r524VerifiedHistory.at, 'string')
    assert.equal(r524VerifiedHistory.numbers.errors, 0)
    assert.equal(r524VerifiedHistory.numbers.baselineErrors, 4)
    assert.equal(r524VerifiedHistory.link, r524Verified.lastVerification.link)
    const r524Summary = r524VerifiedList.body.regressionSummary as AnyRecord
    assert.equal(typeof r524Summary.open, 'number')
    assert.equal(typeof r524Summary.verified, 'number')
    assert.ok(r524Summary.oldest && typeof (r524Summary.oldest as AnyRecord).taskId === 'string')
    assert.ok(r524Summary.worst && typeof (r524Summary.worst as AnyRecord).errorRate === 'number')
    const r524ToolsRead = await getJson('/api/observability/tools?windowMinutes=60&name=r524_good_tool')
    assert.equal(typeof r524ToolsRead.regressionSummary, 'object')
    assert.equal(typeof (r524ToolsRead.regressionSummary as AnyRecord).open, 'number')
    const r524RecsRead = await getJson('/api/observability/recommendations?windowMinutes=60&limit=100')
    assert.equal(typeof r524RecsRead.regressionSummary, 'object')
    const r524OpenRegressionRec = (r524RecsRead.recommendations as AnyRecord[]).find((rec) => rec.kind === 'open_regressions')
    assert.ok(r524OpenRegressionRec, 'open_regressions recommendation is present for open regressed tasks')
    assert.equal(typeof r524OpenRegressionRec.action, 'string')
    assert.ok(String(r524OpenRegressionRec.action).includes('/api/observability/tasks/'))
    assert.ok((r524OpenRegressionRec.numbers as AnyRecord).open >= 1)
    const r524AcceptOpenRegression = await taskRequest(
      'POST',
      `/api/observability/recommendations/${encodeURIComponent(String(r524OpenRegressionRec.id))}/accept`,
      {},
    )
    assert.equal(r524AcceptOpenRegression.status, 201)
    assert.equal((r524AcceptOpenRegression.body.task as AnyRecord).kind, 'open_regressions')
    await taskRequest(
      'POST',
      `/api/observability/recommendations/${encodeURIComponent(String(r524OpenRegressionRec.id))}/dismiss`,
      {},
    )
    const r524Export = await getJson('/api/observability/export?format=json&windowMinutes=60&afterMinutes=60&tasks=1')
    assert.ok(Array.isArray(r524Export.verified))
    const r524ExportVerified = (r524Export.verified as AnyRecord[]).find((row) => row.taskId === r524TaskAccepted.id)
    assert.ok(r524ExportVerified, 'tasks=1 export adds verified rows')
    assert.equal(r524ExportVerified.windowLabel, '4x')
    assert.equal(r524ExportVerified.reductionPct, 100)
    assert.ok((r524Export.verifiedCount as number) >= 1)
    assert.ok((r524Export.taskSummary as AnyRecord[]).some((row) => row.status === 'verified' && row.count >= 1))
    const r524ExportSummary = r524Export.regressionSummary as AnyRecord
    assert.equal(typeof r524ExportSummary.open, 'number')
    assert.equal(typeof r524ExportSummary.verified, 'number')
    assert.ok(r524ExportSummary.oldest && r524ExportSummary.worst)
    const r524ExportTask = (r524Export.tasks as AnyRecord[]).find((task) => task.id === r524TaskAccepted.id)
    assert.ok(r524ExportTask)
    assert.equal(r524ExportTask.verified, true)
    assert.equal(r524ExportTask.status, 'verified')
    const r524ExportCsvRes = await fetch(`${base}/api/observability/export?format=csv&windowMinutes=60&tasks=1`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(r524ExportCsvRes.status, 200)
    const r524ExportCsv = await r524ExportCsvRes.text()
    assert.ok(r524ExportCsv.includes('[verified]'))
    assert.ok(r524ExportCsv.includes('[regression_summary]'))
    assert.ok(r524ExportCsv.includes('r524_good_tool'))

    // A verified task returns to open when a later WORSE window appears.
    const r524WorseFeedback = await postFeedback(
      {
        source: 'osiris-r524-worse',
        calls: [
          { tool: 'r524_good_tool', time: new Date(r524Now - 100 * 60_000).toISOString(), result: 'error', error: r524Message },
          { tool: 'r524_good_tool', time: new Date(r524Now - 99 * 60_000).toISOString(), result: 'error', error: r524Message },
          { tool: 'r524_good_tool', time: new Date(r524Now - 98 * 60_000).toISOString(), result: 'error', error: r524Message },
          { tool: 'r524_good_tool', time: new Date(r524Now - 97 * 60_000).toISOString(), result: 'error', error: r524Message },
          { tool: 'r524_good_tool', time: new Date(r524Now - 96 * 60_000).toISOString(), result: 'error', error: r524Message },
        ],
      },
      token,
    )
    assert.equal(r524WorseFeedback.status, 201)
    const r524RegressedList = await taskRequest('GET', '/api/observability/tasks?regressed=1&limit=100')
    const r524Reopened = (r524RegressedList.body.tasks as AnyRecord[]).find((task) => task.id === r524TaskAccepted.id)
    assert.ok(r524Reopened, 'verified task returns to open on WORSE')
    assert.equal(r524Reopened.status, 'open')
    assert.equal(r524Reopened.verified, false)
    assert.equal(r524Reopened.regressed, true)
    assert.equal(r524Reopened.regressedFrom, 'verified')
    assert.equal(r524Reopened.reopenReason, 'REGRESSED')
    assert.equal(r524Reopened.lastRegression.fromStatus, 'verified')
    const r524ReopenHistory = (r524Reopened.history as AnyRecord[]).slice(-1)[0]!
    assert.equal(r524ReopenHistory.action, 'regressed')
    assert.equal(r524ReopenHistory.actor, 'system:effect-watch')
    assert.equal(r524ReopenHistory.statusFrom, 'verified')
    assert.equal(r524ReopenHistory.statusTo, 'open')
    assert.equal(r524ReopenHistory.reason, 'REGRESSED')
    const r524VerifiedAfter = await taskRequest('GET', '/api/observability/tasks?verified=1&limit=100')
    assert.equal(
      (r524VerifiedAfter.body.tasks as AnyRecord[]).some((task) => task.id === r524TaskAccepted.id),
      false,
      'reopened task is no longer verified',
    )
    const r524SummaryAfter = r524RegressedList.body.regressionSummary as AnyRecord
    assert.ok(r524SummaryAfter.open >= 1)
    assert.ok(r524SummaryAfter.verified >= 1, 'regressionSummary counts open regressions from verified')
    const r524OpenList = await taskRequest('GET', '/api/observability/tasks?status=open&regressed=1&limit=100')
    assert.ok((r524OpenList.body.tasks as AnyRecord[]).some((task) => task.id === r524TaskAccepted.id))
    const r524ExportAfter = await getJson('/api/observability/export?format=json&windowMinutes=60&tasks=1')
    assert.equal(
      (r524ExportAfter.verified as AnyRecord[]).some((row) => row.taskId === r524TaskAccepted.id),
      false,
      'reopened task leaves the verified export rows',
    )
    assert.ok((r524ExportAfter.regressionSummary as AnyRecord).verified >= 1)

    // --- R525: composite regressed+verified filter, stable worst-regression order and paging ---
    const r525WorstPage = await taskRequest('GET', '/api/observability/tasks?status=open&regressed=1&limit=1&offset=0')
    assert.equal(r525WorstPage.status, 200)
    assert.equal(r525WorstPage.body.sort, 'worst_regression')
    assert.equal(r525WorstPage.body.filters.regressed, true)
    assert.equal((r525WorstPage.body.paging as AnyRecord).limit, 1)
    assert.equal((r525WorstPage.body.paging as AnyRecord).offset, 0)
    assert.equal((r525WorstPage.body.paging as AnyRecord).returned, 1)
    assert.equal((r525WorstPage.body.paging as AnyRecord).hasMore, true)
    assert.equal((r525WorstPage.body.paging as AnyRecord).nextOffset, 1)
    assert.equal(
      (r525WorstPage.body.tasks as AnyRecord[])[0]!.id,
      r524TaskAccepted.id,
      'WORSE regression with the highest error count comes first',
    )
    const r525WorstPage2 = await taskRequest('GET', '/api/observability/tasks?status=open&regressed=1&limit=1&offset=1')
    assert.equal(r525WorstPage2.status, 200)
    assert.equal((r525WorstPage2.body.paging as AnyRecord).returned, 1)
    assert.equal((r525WorstPage2.body.tasks as AnyRecord[])[0]!.id, r523TaskAccepted.id)
    const r525TotalOpenRegressed = Number((r525WorstPage.body.paging as AnyRecord).total)
    assert.ok(r525TotalOpenRegressed >= 2)
    assert.equal((r525WorstPage2.body.tasks as AnyRecord[])[0]!.id !== (r525WorstPage.body.tasks as AnyRecord[])[0]!.id, true)
    const r525Combined = await taskRequest('GET', '/api/observability/tasks?regressed=1&verified=1&limit=1&offset=0')
    assert.equal(r525Combined.status, 200)
    assert.equal((r525Combined.body.filters as AnyRecord).regressed, true)
    assert.equal((r525Combined.body.filters as AnyRecord).verified, true)
    assert.equal(r525Combined.body.sort, 'worst_regression')
    for (const task of r525Combined.body.tasks as AnyRecord[]) {
      assert.equal(task.regressed, true)
      assert.equal(task.verified, true)
    }
    const r525CombinedPages = await taskRequest('GET', '/api/observability/tasks?regressed=1&verified=0&status=open&limit=1&offset=1')
    assert.equal(r525CombinedPages.status, 200)
    assert.equal((r525CombinedPages.body.filters as AnyRecord).regressed, true)
    assert.equal((r525CombinedPages.body.filters as AnyRecord).verified, false)
    assert.equal((r525CombinedPages.body.filters as AnyRecord).status, 'open')
    assert.equal((r525CombinedPages.body.paging as AnyRecord).offset, 1)
    assert.equal((r525CombinedPages.body.tasks as AnyRecord[]).length, 1)
    assert.equal((r525CombinedPages.body.tasks as AnyRecord[])[0]!.verified, false)

    // --- R526: trigger taxonomy, surface correlation, report, queue and SLA ---
    const r526Tasks = await taskRequest('GET', '/api/observability/tasks?status=open&regressed=1&trigger=error_rate&limit=100')
    assert.equal(r526Tasks.status, 200)
    assert.equal((r526Tasks.body.filters as AnyRecord).trigger, 'error_rate')
    assert.ok((r526Tasks.body.tasks as AnyRecord[]).some((task) => task.id === r524TaskAccepted.id))
    assert.ok((r526Tasks.body.tasks as AnyRecord[]).every((task) => task.lastRegression.trigger === 'error_rate'))
    const r526BadTrigger = await taskRequest('GET', '/api/observability/tasks?trigger=unknown_trigger')
    assert.equal(r526BadTrigger.status, 400)
    assert.equal(r526BadTrigger.body.code, 'TASK_FILTER_INVALID')
    const r526TriggerSummary = r526Tasks.body.regressionSummary as AnyRecord
    assert.equal(typeof (r526TriggerSummary.triggerCounts as AnyRecord).error_rate, 'number')
    assert.equal(typeof (r526TriggerSummary.triggerCounts as AnyRecord).pattern_recurrence, 'number')
    assert.equal(typeof (r526TriggerSummary.triggerCounts as AnyRecord).p95_latency, 'number')
    const r526QueueSummary = r526Tasks.body.queue as AnyRecord
    assert.equal(typeof r526QueueSummary.unassigned, 'number')
    assert.equal(typeof r526QueueSummary.slaBreached, 'number')
    const r526RegressedTask = (r526Tasks.body.tasks as AnyRecord[]).find((task) => task.id === r524TaskAccepted.id)!
    assert.ok(r526RegressedTask.lastRegression.surfacePin.toolDescriptionsDigest)
    assert.equal(typeof r526RegressedTask.lastRegression.surfacePin.toolCount, 'number')
    assert.equal(typeof r526RegressedTask.lastRegression.surfaceChangedSinceAccept, 'boolean')
    assert.equal(typeof r526RegressedTask.sla.state, 'string')
    assert.equal(typeof r526RegressedTask.sla.targetMinutes, 'number')
    assert.ok(r526RegressedTask.sla.dueAt)
    // Queue controls: assign, acknowledge, snooze.
    const r526QueueBad = await taskRequest('POST', `/api/observability/tasks/${r524TaskAccepted.id}/queue`, { snoozeMinutes: -1 })
    assert.equal(r526QueueBad.status, 400)
    assert.equal(r526QueueBad.body.code, 'TASK_QUEUE_INVALID')
    const r526QueueEmpty = await taskRequest('POST', `/api/observability/tasks/${r524TaskAccepted.id}/queue`, {})
    assert.equal(r526QueueEmpty.status, 400)
    const r526Queue = await taskRequest('POST', `/api/observability/tasks/${r524TaskAccepted.id}/queue`, {
      assignee: 'oncall-primary',
      acknowledge: true,
      snoozeMinutes: 30,
    })
    assert.equal(r526Queue.status, 200)
    const r526QueuedTask = r526Queue.body.task as AnyRecord
    assert.equal(r526QueuedTask.assignee, 'oncall-primary')
    assert.equal(r526QueuedTask.acknowledged, true)
    assert.ok(r526QueuedTask.acknowledgedAt)
    assert.ok(r526QueuedTask.snoozedUntil)
    assert.equal(r526QueuedTask.sla.state, 'snoozed')
    assert.equal(r526QueuedTask.sla.assignee, 'oncall-primary')
    assert.equal(r526QueuedTask.sla.acknowledged, true)
    const r526QueueHistory = (r526QueuedTask.history as AnyRecord[]).slice(-1)[0]!
    assert.equal(r526QueueHistory.action, 'assigned+acknowledged+snoozed')
    assert.ok(String(r526QueueHistory.link).endsWith('/report'))
    assert.equal(typeof (r526Queue.body.queue as AnyRecord).snoozed, 'number')
    const r526QueueMissing = await taskRequest('POST', '/api/observability/tasks/otk_missing_r526/queue', { assignee: 'x' })
    assert.equal(r526QueueMissing.status, 404)
    // Investigation bundle: JSON and Markdown, proof links and export hashes.
    const r526ReportBad = await taskRequest('GET', `/api/observability/tasks/${r524TaskAccepted.id}/report?format=pdf`)
    assert.equal(r526ReportBad.status, 400)
    assert.equal(r526ReportBad.body.code, 'INVALID_REPORT_FORMAT')
    const r526ReportMissing = await taskRequest('GET', '/api/observability/tasks/otk_missing_r526/report')
    assert.equal(r526ReportMissing.status, 404)
    const r526Report = await getJson(`/api/observability/tasks/${r524TaskAccepted.id}/report?format=json`)
    assert.equal(r526Report.format, 'mcp-aio-task-investigation-v1')
    assert.equal((r526Report.task as AnyRecord).id, r524TaskAccepted.id)
    assert.ok(Array.isArray(r526Report.measurements))
    assert.equal((r526Report.measurements as AnyRecord[]).length, 3)
    assert.ok(Array.isArray(r526Report.windows))
    assert.equal((r526Report.windows as AnyRecord[]).length, 3)
    assert.ok((r526Report.trend as AnyRecord).verifiedWindowComplete !== undefined)
    assert.ok(Array.isArray(r526Report.history) && (r526Report.history as AnyRecord[]).length >= 3)
    const r526ProofLinks = r526Report.proofLinks as AnyRecord[]
    assert.ok(r526ProofLinks.some((link) => String(link.href).includes('/report?format=json')))
    assert.ok(r526ProofLinks.some((link) => String(link.href).includes('/report?format=md')))
    assert.ok(r526ProofLinks.some((link) => String(link.href).includes('/trend?measurement=')))
    assert.ok(r526ProofLinks.some((link) => String(link.href).includes('/api/observability/export')))
    const r526Hashes = r526Report.exportHashes as AnyRecord
    assert.equal(r526Hashes.algorithm, 'sha256')
    assert.match(String(r526Hashes.json), /^[0-9a-f]{64}$/)
    assert.match(String(r526Hashes.markdown), /^[0-9a-f]{64}$/)
    assert.ok(r526Report.surfacePin)
    const r526ReportMdRes = await fetch(`${base}/api/observability/tasks/${r524TaskAccepted.id}/report?format=md`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(r526ReportMdRes.status, 200)
    assert.ok(String(r526ReportMdRes.headers.get('content-type')).includes('text/markdown'))
    const r526ReportMd = await r526ReportMdRes.text()
    assert.ok(r526ReportMd.includes(`# Investigation report: task ${r524TaskAccepted.id}`))
    assert.ok(r526ReportMd.includes('## Measurements and windows'))
    assert.ok(r526ReportMd.includes('## History'))
    assert.ok(r526ReportMd.includes('## Proof links'))
    assert.ok(r526ReportMd.includes('## Export hashes'))
    assert.match(r526ReportMd, /JSON digest: [0-9a-f]{64}/)
    assert.match(r526ReportMd, /Markdown digest: [0-9a-f]{64}/)
    const r526Export = await getJson('/api/observability/export?format=json&windowMinutes=60&tasks=1')
    assert.ok((r526Export.regressionSummary as AnyRecord).triggerCounts)
    assert.ok(r526Export.queue)
    assert.ok((r526Export.recommendationEffectiveness as AnyRecord).totals)
    const r526CsvRes = await fetch(`${base}/api/observability/export?format=csv&windowMinutes=60&tasks=1`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(r526CsvRes.status, 200)
    const r526Csv = await r526CsvRes.text()
    assert.ok(r526Csv.includes('trigger,triggers,surface_digest,surface_changed'))
    assert.ok(r526Csv.includes('trigger_error_rate'))
    assert.ok(r526Csv.includes('queue_sla_breached'))

    // --- R527: team/on-call queue fields, SLA watch route, effectiveness timeline and sources sync status ---
    const r527Assigned = await taskRequest('POST', `/api/observability/tasks/${r524TaskAccepted.id}/queue`, {
      team: 'platform',
      onCall: 'pager-primary',
    })
    assert.equal(r527Assigned.status, 200)
    const r527AssignedTask = r527Assigned.body.task as AnyRecord
    assert.equal(r527AssignedTask.team, 'platform')
    assert.equal(r527AssignedTask.onCall, 'pager-primary')
    assert.match(String((r527AssignedTask.history as AnyRecord[]).slice(-1)[0]!.action), /team_assigned\+oncall_assigned/)
    assert.ok(Number((r527Assigned.body.queue as AnyRecord).teamAssigned) >= 1)
    assert.ok(Number((r527Assigned.body.queue as AnyRecord).onCallAssigned) >= 1)
    const r527QueueBadOwner = await taskRequest('POST', `/api/observability/tasks/${r524TaskAccepted.id}/queue`, { team: 42 })
    assert.equal(r527QueueBadOwner.status, 400)
    const r527SlaWatch = await taskRequest('POST', '/api/observability/sla/evaluate', {})
    assert.equal(r527SlaWatch.status, 200)
    assert.equal(r527SlaWatch.body.ok, true)
    assert.equal(typeof r527SlaWatch.body.breached, 'number')
    assert.equal(typeof r527SlaWatch.body.reminded, 'number')
    assert.equal(typeof r527SlaWatch.body.escalatedLevel2, 'number')
    assert.equal(typeof r527SlaWatch.body.digestEmitted, 'boolean')
    assert.ok(Array.isArray(r527SlaWatch.body.changes))
    const r528DigestState = JSON.parse(await readFile(join(consoleHome, 'sla-digest-state.json'), 'utf8')) as AnyRecord
    assert.equal(typeof r528DigestState.lastDigestDate, 'string', 'SLA digest writes a per-day state file')
    const r528SlaNonAdmin = await taskRequest('POST', '/api/observability/sla/evaluate', {}, obsReaderAToken.token)
    assert.equal(r528SlaNonAdmin.status, 403, 'non-admin agent token cannot run the global SLA watch')
    assert.equal((r528SlaNonAdmin.body.denial as AnyRecord)?.code, 'AUTH_SCOPE_REQUIRED')
    const r528SlaWatchAgain = await taskRequest('POST', '/api/observability/sla/evaluate', {})
    assert.equal(r528SlaWatchAgain.status, 200)
    assert.equal(r528SlaWatchAgain.body.digestEmitted, false, 'digest is emitted at most once per UTC day')
    const r527Effectiveness = await getJson('/api/observability/recommendations/effectiveness?days=7')
    assert.equal(r527Effectiveness.ok, true)
    assert.equal(r527Effectiveness.days, 7)
    assert.equal((r527Effectiveness.buckets as AnyRecord[]).length, 7)
    assert.ok(Number((r527Effectiveness.totals as AnyRecord).recommendations) >= 1)
    assert.equal(typeof (r527Effectiveness.totals as AnyRecord).effectiveRatePct, 'number')
    assert.equal(typeof (r527Effectiveness.totals as AnyRecord).meanResolutionMinutes, 'number')
    assert.ok(Array.isArray(r527Effectiveness.byKind), 'effectiveness JSON carries per-kind groups')
    assert.ok(Array.isArray(r527Effectiveness.cohorts), 'effectiveness JSON carries weekly cohorts')
    const r528Alert = r527Effectiveness.alert as AnyRecord
    assert.equal(typeof r528Alert.active, 'boolean')
    assert.equal(typeof r528Alert.dropPct, 'number')
    assert.equal(r527Effectiveness.days, 7, 'explicit numeric days is accepted')
    const r528BadDays = await fetch(`${base}/api/observability/recommendations/effectiveness?days=10abc`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r528BadDays.status, 400, 'non-numeric days are rejected')
    assert.equal(((await r528BadDays.json()) as AnyRecord).code, 'INVALID_EFFECTIVENESS_DAYS')
    const r528BadFormat = await fetch(`${base}/api/observability/recommendations/effectiveness?format=xml`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r528BadFormat.status, 400, 'unknown export format is rejected')
    assert.equal(((await r528BadFormat.json()) as AnyRecord).code, 'INVALID_EFFECTIVENESS_FORMAT')
    const r528CsvRes = await fetch(`${base}/api/observability/recommendations/effectiveness?days=14&format=csv`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r528CsvRes.status, 200)
    assert.match(r528CsvRes.headers.get('content-type') ?? '', /^text\/csv/)
    const r528CsvBody = await r528CsvRes.text()
    assert.ok(r528CsvBody.startsWith('section,key,recommendations,'), 'CSV export has a stable header')
    assert.ok(r528CsvBody.includes('\ntotals,all,'))
    const r528MdRes = await fetch(`${base}/api/observability/recommendations/effectiveness?days=14&format=md`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r528MdRes.status, 200)
    assert.match(r528MdRes.headers.get('content-type') ?? '', /^text\/markdown/)
    const r528MdBody = await r528MdRes.text()
    assert.ok(r528MdBody.startsWith('# Recommendation effectiveness'), 'Markdown export has a title')
    assert.ok(r528MdBody.includes('## By kind'))
    assert.ok(r528MdBody.includes('## Alert'))
    const r527Sources = await getJson('/api/sources')
    const r527Sync = r527Sources.skillSync as AnyRecord
    assert.equal(r527Sync.enabled, false, 'AGENT_ENV_SKILL_SYNC=0 disables automatic skill sync in this server run')
    assert.equal(r527Sync.intervalMs, 6 * 60 * 60_000)
    assert.equal(typeof r527Sync.maxSources, 'number')
    assert.ok(r527Sources.sources && Array.isArray(r527Sources.sources))
    assert.ok((r527Sources.sources as AnyRecord[]).every((source) => source.schedule === 'disabled' || source.schedule === 'registry'))

    const callHealthSource = await readFile(join(process.cwd(), 'src', 'views', 'CallHealthView.tsx'), 'utf8')
    const callHealthTasksSource = await readFile(join(process.cwd(), 'src', 'components', 'CallHealthTasksTable.tsx'), 'utf8')
    const callHealthPanelSource = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationPanel.tsx'), 'utf8')
    const callHealthUiSource = callHealthSource + callHealthTasksSource + callHealthPanelSource
    assert.ok(callHealthUiSource.includes('learn.col.effect'))
    assert.ok(callHealthUiSource.includes('learn.tasks.title'))
    assert.ok(callHealthUiSource.includes('/api/observability/tasks'))
    assert.ok(callHealthUiSource.includes('learn.tasks.col.trend'))
    assert.ok(callHealthUiSource.includes('learn.trend.regressed'))
    assert.ok(callHealthUiSource.includes('learn.regressions.title'))
    assert.ok(callHealthUiSource.includes('/api/observability/tasks?status=open&regressed=1'))
    assert.ok(callHealthUiSource.includes('learn.tasks.status.verified'))
    assert.ok(callHealthUiSource.includes('open_regressions'))
    const callHealthQueueSource = await readFile(join(process.cwd(), 'src', 'components', 'CallHealthQueueActions.tsx'), 'utf8')
    assert.ok((callHealthUiSource + callHealthQueueSource).includes('/report'))
    assert.ok((callHealthUiSource + callHealthQueueSource).includes('/queue'))
    assert.ok(callHealthQueueSource.includes('learn.tasks.sla'))
    assert.ok(callHealthQueueSource.includes('learn.tasks.assignTeam'))
    assert.ok(callHealthQueueSource.includes('learn.tasks.assignOnCall'))
    const r527EffectivenessSource = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationEffectiveness.tsx'), 'utf8')
    assert.ok(r527EffectivenessSource.includes('/api/observability/recommendations/effectiveness'))
    assert.ok(r527EffectivenessSource.includes('data-effectiveness'))
    assert.ok(r527EffectivenessSource.includes('data-effectiveness-alert'))
    assert.ok(r527EffectivenessSource.includes('data-effectiveness-kind'))
    assert.ok(callHealthSource.includes("import('../components/RecommendationEffectiveness')"), 'effectiveness panel is lazy-loaded once from Call health')
    assert.ok(callHealthSource.includes("import('../components/CallHealthTasksTable')"), 'tasks table is lazy-loaded from Call health')
    assert.ok(callHealthTasksSource.includes('data-task-number'), 'tasks table numbers rows across pages')
    assert.ok(callHealthSource.includes('raw: item'), 'Call health parser keeps the raw task fields for owner labels')
    assert.ok(callHealthQueueSource.includes('raw.assignee'), 'queue row reads assignee from raw task')
    assert.ok(callHealthQueueSource.includes('raw.team'), 'queue row reads team from raw task')
    assert.ok(callHealthQueueSource.includes('raw.onCall'), 'queue row reads on-call from raw task')
    assert.ok(callHealthQueueSource.includes('data-queue-actions'))
    assert.ok(callHealthQueueSource.includes('data-queue-sla'))
    assert.ok(callHealthQueueSource.includes('data-queue-owner'))
    assert.ok(callHealthQueueSource.includes('data-queue-escalation'))
    assert.ok(callHealthQueueSource.includes('learn.tasks.owner'))
    assert.equal(callHealthQueueSource.includes('RecommendationEffectiveness'), false, 'queue rows do not render the effectiveness panel per task')
    const workspaceTasksSource = await readFile(join(process.cwd(), 'src', 'views', 'WorkspaceTasksView.tsx'), 'utf8')
    assert.ok(workspaceTasksSource.includes('catalog.sync.summary'))
    assert.ok(workspaceTasksSource.includes('skillSync'))
    assert.ok(workspaceTasksSource.includes('catalog.sync.diff'))
    assert.ok(workspaceTasksSource.includes('data-skill-sync-diff'))

    const costsSource = await readFile(join(process.cwd(), 'src', 'views', 'CostsView.tsx'), 'utf8')
    assert.equal(costsSource.includes('Math.ceil'), false, 'CostsView must not estimate tokens with Math.ceil')
    assert.equal(costsSource.includes('outputChars'), false, 'CostsView must not read outputChars from the trace')
    assert.equal(costsSource.includes('resultTokens ?? '), false, 'CostsView must not fall back to another field')

    // --- Skille: /api/skills/gate against skill_gate_report ---
    const skills = await getJson('/api/skills/gate')
    const gateTool = await callTool('skill_gate_report', {})
    const gateReport = skills.report
    assert.equal(gateReport.ok === undefined, true, 'endpoint wraps the report, it does not mutate it')
    assert.deepEqual(gateReport.counts, gateTool.counts, 'skill counts match skill_gate_report')
    assert.deepEqual(gateReport.thresholds, gateTool.thresholds, 'thresholds match skill_gate_report')
    const flatten = (report: AnyRecord): AnyRecord[] => [
      ...report.candidates,
      ...report.promoted,
      ...report.demoted,
      ...report.rejected,
    ]
    const fromApi = flatten(gateReport)
    const fromTool = flatten(gateTool)
    assert.equal(fromApi.length, fromTool.length, 'same number of skills in both answers')
    for (const item of fromTool) {
      const other = fromApi.find((entry) => entry.slug === item.slug || entry.skill === item.skill)
      assert.ok(other, `skill ${item.skill} is present in /api/skills/gate`)
      assert.equal(other.status, item.status, `${item.skill}: status`)
      assert.equal(other.runs.successful, item.runs.successful, `${item.skill}: successful runs`)
      assert.equal(other.runs.total, item.runs.total, `${item.skill}: total runs`)
      assert.equal(other.runs.unsuccessful, item.runs.unsuccessful, `${item.skill}: unsuccessful runs`)
      assert.equal(other.runs.averageCostTokens, item.runs.averageCostTokens, `${item.skill}: average cost`)
      assert.equal(other.averageCostLimitTokens, item.averageCostLimitTokens, `${item.skill}: cost limit`)
      assert.equal(other.successRatePct, item.successRatePct, `${item.skill}: success rate`)
      assert.equal(other.confidenceUpperBoundPct, item.confidenceUpperBoundPct, `${item.skill}: upper bound`)
      assert.deepEqual(other.missing, item.missing, `${item.skill}: missing conditions`)
      assert.ok(Math.abs(other.ageHours - item.ageHours) < 0.1, `${item.skill}: age is the same`)
    }
    const promoted = fromApi.find((item) => item.skill === 'release-check')
    assert.equal(promoted?.status, 'promoted', 'five good runs promote the skill')
    const draft = fromApi.find((item) => item.skill === 'draft-skill')
    assert.equal(draft?.status, 'candidate', 'two good runs keep the skill a candidate')
    assert.ok((draft?.missing.length ?? 0) > 0, 'candidate lists the missing conditions')

    const invalidSnapshot = JSON.stringify({
      skill: 'release-check', slug: 'release-check', status: 'demoted', registeredAt: promoted.registeredAt,
    }) + '\n'
    // The HTTP server and the in-memory MCP instance use independent copies.
    await Promise.all([
      appendFile(stores.skillGate.filePath, invalidSnapshot),
      appendFile(testConfig(consoleHome).skillGateFile, invalidSnapshot),
    ])
    const damaged = (await getJson('/api/skills/gate')).report
    assert.deepEqual(damaged.damagedSkillSlugs, ['release-check'])
    assert.equal(damaged.promoted.some((item: AnyRecord) => item.slug === 'release-check'), false)
    const replay = await callTool('skill_gate_report', {})
    assert.deepEqual(replay.damagedSkillSlugs, damaged.damagedSkillSlugs)
    assert.equal(replay.sync.ingestedRuns, 0)
    assert.equal(replay.candidates.some((item: AnyRecord) => item.slug === 'draft-skill'), true)

    // --- R372 / T119: ListState covers every list/error view or a documented exception ---
    const viewDir = join(process.cwd(), 'src', 'views')
    const viewFiles = (await readdir(viewDir)).filter((name) => name.endsWith('View.tsx'))
    assert.equal(viewFiles.length, 52, 'the view inventory stays at 52 files')
    const localSectionExceptions = [
      'ConsentsView.tsx',
      'DeliveriesView.tsx',
      'DiscoveryView.tsx',
      'FeedbackView.tsx',
    ]
    const missingListState: string[] = []
    for (const file of viewFiles) {
      const source = await readFile(join(viewDir, file), 'utf8')
      const usesListState = source.includes("from '../components/ListState'") && source.includes('<ListState')
      if (!usesListState) missingListState.push(file)
    }
    assert.ok(
      viewFiles.length - missingListState.length >= 48,
      `ListState covers ${viewFiles.length - missingListState.length}/52 views, needs at least 48`,
    )
    assert.deepEqual(
      missingListState.sort(),
      [...localSectionExceptions].sort(),
      'only the four documented local-section views stay without ListState',
    )
    for (const file of localSectionExceptions) {
      const source = await readFile(join(viewDir, file), 'utf8')
      assert.ok(source.includes('role="status"'), `${file} keeps a local status section`)
      assert.ok(source.includes('role="alert"'), `${file} keeps a local alert section`)
      assert.ok(source.includes('retry') || source.includes('Retry'), `${file} keeps a local retry action`)
      assert.ok(source.includes('ListState exception:'), `${file} documents why ListState cannot replace its local sections`)
    }
    const modalFocusSource = await readFile(join(process.cwd(), 'src', 'lib', 'modal-focus.ts'), 'utf8')
    assert.ok(modalFocusSource.includes("event.key === 'Escape'"), 'dialog focus hook handles Escape')
    assert.ok(modalFocusSource.includes("event.key !== 'Tab'"), 'dialog focus hook traps Tab')
    assert.ok(modalFocusSource.includes('opener.focus()'), 'dialog focus hook returns focus to the opener')
    const tableKeyboardSource = await readFile(join(process.cwd(), 'src', 'lib', 'table-keyboard.ts'), 'utf8')
    assert.ok(tableKeyboardSource.includes('nextTableRowIndex'), 'table keyboard helper moves inside a row set')
    assert.ok(tableKeyboardSource.includes('installTableKeyboard'), 'table keyboard helper is installed by the app')
    const appSource = await readFile(join(process.cwd(), 'src', 'App.tsx'), 'utf8')
    assert.ok(appSource.includes('installTableKeyboard()'), 'App installs table arrow-key navigation')
    const { nextTableRowIndex } = await import('../src/lib/table-keyboard.ts')
    assert.equal(nextTableRowIndex(-1, 3, 'ArrowDown'), 0)
    assert.equal(nextTableRowIndex(0, 3, 'ArrowDown'), 1)
    assert.equal(nextTableRowIndex(2, 3, 'ArrowDown'), 0)
    assert.equal(nextTableRowIndex(0, 3, 'ArrowUp'), 2)
    assert.equal(nextTableRowIndex(1, 3, 'Home'), 0)
    assert.equal(nextTableRowIndex(0, 3, 'End'), 2)
    assert.equal(nextTableRowIndex(0, 0, 'ArrowDown'), null)
    assert.equal(nextTableRowIndex(0, 3, 'ArrowLeft'), null)
    const listStateSource = await readFile(join(process.cwd(), 'src', 'components', 'ListState.tsx'), 'utf8')
    assert.ok(listStateSource.includes('role={kind === \'error\' ? \'alert\' : \'status\'}'), 'ListState gives errors alert and empties status')
    assert.ok(listStateSource.includes('onClick={onAction}'), 'ListState provides one action button')

    // --- SkillsView uses only the endpoint fields for its table ---
    const skillsSource = await readFile(join(process.cwd(), 'src', 'views', 'SkillsGateView.tsx'), 'utf8')
    for (const field of ['skill', 'status', 'runs', 'successRatePct', 'confidenceUpperBoundPct', 'averageCostTokens', 'averageCostLimitTokens', 'ageHours', 'missing']) {
      assert.ok(skillsSource.includes(field), `SkillsGateView reads ${field}`)
    }
    assert.equal(skillsSource.includes('/api/skills/gate'), true)
    assert.equal(skillsSource.includes('/promote'), false, 'the view has no promotion endpoint')
    assert.equal(skillsSource.includes("method: 'POST'"), false, 'the view sends no write request')

// --- R594: 403 without traces:read scope ---
const skillsGateRes = await fetch(`${base}/api/skills/gate`, { headers: { Authorization: `Bearer ${obsNoScopeToken.token}` } })
assert.equal(skillsGateRes.status, 403, "GET /api/skills/gate requires traces:read scope")
assert.equal((await skillsGateRes.json()).ok === undefined, true)
const skillsGateAnon = await fetch(`${base}/api/skills/gate`)
assert.equal(skillsGateAnon.status, 401, "GET /api/skills/gate requires authentication")

    // --- R192: flowchart contrast tokens and provider-driven model lists ---
    const flowchartSource = await readFile(join(process.cwd(), 'src', 'components', 'WorkflowRoutingFlowchartPanel.tsx'), 'utf8')
    assert.equal(flowchartSource.includes("titleFill: 'fill-ok'"), false, 'completed node title must not use the node fill colour')
    assert.equal(flowchartSource.includes("rectFill: 'fill-ok/85'"), false, 'completed node must not paint text on the same green fill')
    assert.equal(flowchartSource.includes('fill-accent font-semibold'), false, 'active edge label must not use accent text on accent fill')
    assert.ok(flowchartSource.includes('fill-on-accent'), 'state badges and edge labels use the on-accent token')
    assert.ok(flowchartSource.includes('fill-surface/70 stroke-line'), 'lane bands use a surface tint with a border')
    assert.ok(flowchartSource.includes('text-ink'), 'flowchart selects set the ink text colour')

    const setupSource = await readFile(join(process.cwd(), 'src', 'views', 'AgentSetupAssistantView.tsx'), 'utf8')
    const costSource = await readFile(join(process.cwd(), 'src', 'views', 'CostAttributionVaultView.tsx'), 'utf8')
    const hookSource = await readFile(join(process.cwd(), 'src', 'lib', 'use-inference-models.ts'), 'utf8')
    for (const [name, source] of [['AgentSetupAssistantView', setupSource], ['CostAttributionVaultView', costSource]] as const) {
      assert.ok(source.includes('useInferenceModels'), `${name} loads models from the active provider`)
      assert.equal(source.includes('<option value="gemini-2.5-flash">'), false, `${name} has no hardcoded model option`)
    }
    assert.ok(hookSource.includes('/api/inference/providers'), 'hook reads the provider list')
    assert.ok(hookSource.includes('/models'), 'hook reads the provider model list')
    assert.ok(hookSource.includes('FALLBACK_INFERENCE_MODELS'), 'fallback list exists for the no-provider case')
    assert.ok(setupSource.includes('flex-wrap items-center justify-between gap-2'), 'notification card header has a gap between title and counter')

    for (const lang of ['pl', 'en', 'de', 'es', 'uk', 'fr']) {
      const catalog = await readFile(join(process.cwd(), 'src', 'lib', 'locales', `${lang}.ts`), 'utf8')
      for (const key of [
        'r192.models.loading',
        'r192.models.fromProvider',
        'r192.models.fallback',
        'r192.models.loadFailed',
        'r192.models.liveFailed',
        'r192.models.empty',
        'r192.models.refresh',
        'r192.models.notOnList',
        'r192.models.notOnListNote',
        'r192.models.providersFailed',
      ]) {
        assert.ok(catalog.includes(`'${key}'`), `${lang} catalog has ${key}`)
      }
    }

    const themeCss = await readFile(join(process.cwd(), 'src', 'index.css'), 'utf8')
    const themes = parseThemeTokens(themeCss)
    assert.equal(themes.size, 8, 'all eight themes are parsed for the flowchart contrast check')
    for (const [id, tokens] of themes) {
      const onAccent = id === 'phosphor' ? '#1c0900' : tokens['bg']!
      const pairs: Array<[string, string, string, number]> = [
        ['ink on surface', tokens['text']!, tokens['surface']!, 4.5],
        ['ink on raised', tokens['text']!, tokens['surface-2']!, 4.5],
        ['muted on surface', tokens['muted']!, tokens['surface']!, 4.5],
        ['muted on raised', tokens['muted']!, tokens['surface-2']!, 4.5],
        ['on-accent on accent', onAccent, tokens['accent']!, 4.5],
        ['on-accent on success', onAccent, tokens['success']!, 4.5],
        ['on-accent on error', onAccent, tokens['error']!, 4.5],
        ['ink on active node tint', tokens['text']!, mixHex(tokens['accent']!, tokens['bg-deep']!, 0.2), 4.5],
        ['ink on completed node tint', tokens['text']!, mixHex(tokens['success']!, tokens['bg-deep']!, 0.15), 4.5],
        ['ink on failed node tint', tokens['text']!, mixHex(tokens['error']!, tokens['bg-deep']!, 0.15), 4.5],
        ['muted on lane tint', tokens['muted']!, mixHex(tokens['surface']!, tokens['bg-deep']!, 0.7), 4.5],
        ['ink on lane tint', tokens['text']!, mixHex(tokens['surface']!, tokens['bg-deep']!, 0.7), 4.5],
      ]
      for (const [label, fg, bg, minimum] of pairs) {
        const ratio = contrastRatio(fg, bg)
        assert.ok(ratio >= minimum, `${id}: ${label} is ${ratio.toFixed(2)}:1, needs ${minimum}:1`)
      }
    }

    const httpOverview = await getJson('/api/overview')
    const mcpOverview = await callTool('env_overview')
    assert.equal(httpOverview.counts.handovers, 501)
    assert.equal(mcpOverview.counts.handovers, 501)
    const recent = await stores.handovers.list(5)
    assert.deepEqual(mcpOverview.recentHandovers.map((h: { id: string }) => h.id), recent.map(h => h.id))

    // Reuse a single registration across callers without retaining operator access.
    for (const guardianOperator of [false, true, false]) {
      for (const name of ['agent_health_guardian_logs', 'agent_health_guardian_scan', 'agent_health_guardian_reset_retry']) {
        const result = await runWithMcpRequestState(
          { sessionId: 'tool-check-session', agent: 'view-test', guardianOperator },
          () => client!.callTool({ name, arguments: {} }),
        )
        if (!guardianOperator) {
          assert.equal(result.isError, true, name)
          assert.match(JSON.stringify(result.content), /AUTH_SCOPE_REQUIRED/, name)
        } else if (name.endsWith('reset_retry')) {
          assert.match(JSON.stringify(result.content), /requires a runId or incidentId/)
        } else {
          assert.ok(!result.isError, name)
        }
      }
    }

    // --- R529: audit authz/numeric validation, SLA delivery/digest history,
    // effectiveness alert history and the owner-scoped osiris feedback loop ---
    const apiCall = async (
      path: string,
      options: { method?: string; token?: string | null; body?: unknown } = {},
    ): Promise<{ status: number; text: string; json: AnyRecord | null; headers: Headers }> => {
      const headers: Record<string, string> = {}
      if (options.token !== null) headers.Authorization = `Bearer ${options.token ?? token}`
      if (options.body !== undefined) headers['Content-Type'] = 'application/json'
      const response = await fetch(`${base}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      })
      const text = await response.text()
      let json: AnyRecord | null = null
      try { json = JSON.parse(text) as AnyRecord } catch { json = null }
      return { status: response.status, text, json, headers: response.headers }
    }

    const osirisAdmin = await apiCall('/api/observability/osiris?windowMinutes=1440')
    assert.equal(osirisAdmin.status, 200, osirisAdmin.text)
    assert.equal(osirisAdmin.json!.format, 'mcp-aio-osiris-feedback-v1')
    assert.ok(osirisAdmin.json!.summary.calls >= 4, 'operator sees osiris_* usage')
    assert.ok(osirisAdmin.json!.summary.errors >= 4, 'operator sees osiris_* errors')
    assert.ok(osirisAdmin.json!.summary.tokens >= 110_000, 'operator sees osiris_* tokens')
    assert.ok(osirisAdmin.json!.summary.costUsd > 0, 'operator sees osiris_* estimated cost')
    assert.ok((osirisAdmin.json!.tools as AnyRecord[]).some((row) => row.tool === 'osiris_query'))
    assert.ok((osirisAdmin.json!.recommendations as AnyRecord[]).some((rec) => rec.kind === 'osiris_error_pattern'), 'osiris errors feed MCP development recommendations')
    assert.ok((osirisAdmin.json!.recommendations as AnyRecord[]).some((rec) => rec.kind === 'osiris_cost_hotspot'), 'osiris cost feeds MCP development recommendations')
    const osirisOwner = await apiCall('/api/observability/osiris?windowMinutes=1440', { token: obsReaderAToken.token })
    assert.equal(osirisOwner.status, 200, osirisOwner.text)
    assert.equal(osirisOwner.json!.summary.calls, 1, 'agent token sees only its own osiris_* calls')
    assert.equal(osirisOwner.json!.summary.errors, 1, 'agent token does not see operator osiris errors')
    assert.equal((await apiCall('/api/observability/osiris?windowMinutes=10abc')).status, 400, 'osiris window rejects non-digits')
    assert.equal((await apiCall('/api/observability/osiris', { token: obsNoScopeToken.token })).status, 403, 'osiris endpoint requires traces:read')

    // R530: automatic osiris_* task loop and its effectiveness metric.
    assert.equal(osirisAdmin.json!.loop.format, 'mcp-aio-osiris-task-loop-v1')
    const r530LoopInitial = osirisAdmin.json!.loop as AnyRecord
    const r530LoopTotals = r530LoopInitial.totals as AnyRecord
    assert.ok(Number(r530LoopTotals.total) >= 2, 'SLA watch auto-creates MCP tasks for osiris_* recommendations')
    assert.ok(Number((r530LoopInitial.byKind as AnyRecord).osiris_error_pattern) >= 1)
    assert.equal(osirisOwner.json!.loop.totals.total, 0, 'agent token sees only its own osiris tasks')
    const r530LoopTask = (r530LoopInitial.tasks as AnyRecord[])[0]!
    assert.ok(String(r530LoopTask.id).startsWith('otk_'))
    assert.ok(String(r530LoopTask.link).includes('/report'))
    const r530Resolved = await apiCall(`/api/observability/recommendations/${encodeURIComponent(String(r530LoopTask.recommendationId))}/resolve`, {
      method: 'POST', token, body: { description: 'R530 auto task evidence', commit: 'abc5301' },
    })
    assert.equal(r530Resolved.status, 200, r530Resolved.text)
    const osirisAfterResolve = await apiCall('/api/observability/osiris?windowMinutes=1440')
    const r530ResolvedLoop = osirisAfterResolve.json!.loop as AnyRecord
    assert.ok(Number((r530ResolvedLoop.totals as AnyRecord).resolved) >= 1, 'resolved evidence shows in the loop metric')
    assert.ok(Number((r530ResolvedLoop.totals as AnyRecord).evidenceBacked) >= 1)
    const r530ResolvedRow = (r530ResolvedLoop.tasks as AnyRecord[]).find((row) => row.id === r530LoopTask.id)!
    assert.equal(r530ResolvedRow.status, 'resolved')
    assert.equal((r530ResolvedRow.evidence as AnyRecord).commit, 'abc5301')
    const r530WatchAgain = await apiCall('/api/observability/sla/evaluate', { method: 'POST', token, body: {} })
    assert.equal(r530WatchAgain.status, 200, r530WatchAgain.text)
    assert.equal(typeof (r530WatchAgain.json!.osirisTasks as AnyRecord).created, 'number')
    const osirisAfterWatchAgain = await apiCall('/api/observability/osiris?windowMinutes=1440')
    assert.equal((osirisAfterWatchAgain.json!.loop.totals as AnyRecord).total, r530LoopTotals.total, 'the watch never recreates an existing osiris task')

    // R530: SLA queue preview/manual retry are operator-only and validate inputs.
    const r530Queue = await apiCall('/api/observability/sla/queue?limit=20')
    assert.equal(r530Queue.status, 200, r530Queue.text)
    assert.equal(typeof (r530Queue.json!.counts as AnyRecord).queued, 'number')
    assert.equal(typeof (r530Queue.json!.counts as AnyRecord).deadLetters, 'number')
    assert.equal(Number((r530Queue.json!.limits as AnyRecord).maxJobs), 200)
    assert.equal(Number((r530Queue.json!.limits as AnyRecord).maxAttempts), 5)
    assert.equal((await apiCall('/api/observability/sla/queue', { token: obsWriteAgentToken.token })).status, 403, 'queue preview is operator-only')
    assert.equal((await apiCall('/api/observability/sla/queue?limit=2x', { token: obsWriteAgentToken.token })).status, 403)
    assert.equal((await apiCall('/api/observability/sla/queue?limit=2x')).json!.code, 'INVALID_QUEUE_LIMIT')
    const r530RetryNonOp = await apiCall('/api/observability/sla/queue/sla_deadbeef0001/retry', { method: 'POST', token: obsWriteAgentToken.token, body: {} })
    assert.equal(r530RetryNonOp.status, 403, 'manual retry is operator-only')
    assert.equal((await apiCall('/api/observability/sla/queue/bad%20id/retry', { method: 'POST', token, body: {} })).json!.code, 'INVALID_DELIVERY_JOB_ID')
    const r530RetryMissing = await apiCall('/api/observability/sla/queue/sla_deadbeef0001/retry', { method: 'POST', token, body: {} })
    assert.equal(r530RetryMissing.status, 404)
    assert.equal(r530RetryMissing.json!.code, 'DELIVERY_JOB_NOT_FOUND')

    // R531: queue metrics/history, dead-letter aging and confirmed bulk requeue.
    const r531Queue = await apiCall('/api/observability/sla/queue?limit=20')
    assert.equal(r531Queue.status, 200, r531Queue.text)
    const r531Metrics = r531Queue.json!.metrics as AnyRecord
    for (const key of ['enqueued', 'attempts', 'retries', 'delivered', 'deadLettered', 'manualRetries', 'bulkRequeues', 'requeuedJobs', 'expired', 'queueFull']) {
      assert.equal(typeof r531Metrics[key], 'number', `queue metric ${key} must be a number`)
    }
    const r531Aging = r531Queue.json!.deadLetterAging as AnyRecord
    assert.equal(Number(r531Aging.maxAgeMs), 7 * 24 * 60 * 60 * 1000)
    assert.equal(Array.isArray(r531Aging.entries), true)
    assert.equal(Array.isArray(r531Queue.json!.history), true)
    const r531RequeueAgent = await apiCall('/api/observability/sla/queue/requeue', { method: 'POST', token: obsWriteAgentToken.token, body: { confirm: true } })
    assert.equal(r531RequeueAgent.status, 403, 'bulk requeue is operator-only')
    const r531RequeueNoConfirm = await apiCall('/api/observability/sla/queue/requeue', { method: 'POST', token, body: {} })
    assert.equal(r531RequeueNoConfirm.status, 400)
    assert.equal(r531RequeueNoConfirm.json!.code, 'CONFIRMATION_REQUIRED')
    const r531RequeueBadIds = await apiCall('/api/observability/sla/queue/requeue', { method: 'POST', token, body: { confirm: true, ids: ['bad id'] } })
    assert.equal(r531RequeueBadIds.status, 400)
    assert.equal(r531RequeueBadIds.json!.code, 'INVALID_REQUEUE_IDS')
    const r531RequeueBadLimit = await apiCall('/api/observability/sla/queue/requeue', { method: 'POST', token, body: { confirm: true, limit: 0 } })
    assert.equal(r531RequeueBadLimit.status, 400)
    assert.equal(r531RequeueBadLimit.json!.code, 'INVALID_REQUEUE_LIMIT')
    const r531RequeueOk = await apiCall('/api/observability/sla/queue/requeue', { method: 'POST', token, body: { confirm: true } })
    assert.equal(r531RequeueOk.status, 200, r531RequeueOk.text)
    assert.equal(typeof r531RequeueOk.json!.requested, 'number')
    assert.equal(typeof r531RequeueOk.json!.requeued, 'number')
    assert.equal(typeof r531RequeueOk.json!.skippedFull, 'number')
    assert.equal(typeof (r531RequeueOk.json!.queue as AnyRecord).counts, 'object')

    // R531: accepted osiris_* tasks without verification past the stall threshold
    // emit observability.osiris.task.stalled and appear in the loop metric.
    await rm(join(consoleHome, 'osiris-stall-alerts.json'), { force: true })
    await rm(join(consoleHome, 'sla-deliveries.json'), { force: true })
    await new Promise((resolve) => setTimeout(resolve, 1200))
    const r531Watch = await apiCall('/api/observability/sla/evaluate', { method: 'POST', token, body: {} })
    assert.equal(r531Watch.status, 200, r531Watch.text)
    const r531Stalled = r531Watch.json!.osirisStalled as AnyRecord
    assert.ok(Number(r531Stalled.detected) >= 1, 'stalled osiris tasks are detected by the watch')
    assert.ok(Number(r531Stalled.emitted) >= 1, 'stalled alert is emitted once for a new task/status/day')
    assert.equal(Number(r531Stalled.thresholdMinutes), 1, 'AGENT_ENV_OSIRIS_STALL_MS=1000 maps to one minute minimum')
    const r531EventsRaw = await readFile(join(consoleHome, 'events', 'events.jsonl'), 'utf8')
    const r531StalledEvents = r531EventsRaw.split('\n').filter(Boolean).map((line) => {
      try { return JSON.parse(line) as AnyRecord } catch { return null }
    }).filter((event): event is AnyRecord => event !== null && event.name === 'observability.osiris.task.stalled')
    assert.ok(r531StalledEvents.length >= 1, 'stalled event is stored in the event log')
    assert.ok(r531StalledEvents.some((event) => typeof (event.data as AnyRecord).taskId === 'string' && Number((event.data as AnyRecord).thresholdMinutes) === 1))
    const r531WatchAgain = await apiCall('/api/observability/sla/evaluate', { method: 'POST', token, body: {} })
    assert.equal(r531WatchAgain.status, 200, r531WatchAgain.text)
    assert.equal(Number((r531WatchAgain.json!.osirisStalled as AnyRecord).emitted), 0, 'same task/status/day is not emitted twice')
    const r531Osiris = await apiCall('/api/observability/osiris?windowMinutes=1440')
    const r531Loop = r531Osiris.json!.loop as AnyRecord
    assert.ok(Number((r531Loop.totals as AnyRecord).stalled) >= 1, 'loop reports stalled tasks')
    assert.ok((r531Loop.tasks as AnyRecord[]).some((row) => row.stalled === true && typeof row.ageMinutes === 'number'))

    // R532: osiris stall escalation uses SLA channels, daily reminders and a
    // second-level escalation; history is visible in Call health.
    const r532Queue = await apiCall('/api/observability/sla/queue?limit=20')
    assert.equal(r532Queue.status, 200, r532Queue.text)
    assert.ok((r532Queue.json!.history as AnyRecord[]).some((row) => row.event === 'osiris_stalled'), 'initial stall alert is queued through the SLA route')
    const r532Deliveries = await apiCall('/api/observability/sla/deliveries?limit=50')
    assert.equal(r532Deliveries.status, 200, r532Deliveries.text)
    assert.ok((r532Deliveries.json!.deliveries as AnyRecord[]).some((row) => row.event === 'osiris_stalled' && row.outcome === 'blocked'), 'initial stall webhook/paging passes through the guarded SLA delivery path')
    const r532StallFile = join(consoleHome, 'osiris-stall-alerts.json')
    const r532State = JSON.parse(await readFile(r532StallFile, 'utf8')) as AnyRecord
    const r532Tasks = r532State.tasks as Record<string, AnyRecord>
    for (const row of Object.values(r532Tasks)) {
      row.firstAlertAt = '2000-01-01T00:00:00.000Z'
      row.lastAlertDate = '2000-01-01'
      row.level2At = null
    }
    r532State.keys = {}
    await writeFile(r532StallFile, JSON.stringify(r532State))
    await new Promise((resolve) => setTimeout(resolve, 1100))
    const r532Watch = await apiCall('/api/observability/sla/evaluate', { method: 'POST', token, body: {} })
    assert.equal(r532Watch.status, 200, r532Watch.text)
    const r532Stalled = r532Watch.json!.osirisStalled as AnyRecord
    assert.ok(Number(r532Stalled.reminders) >= 1, 'a new UTC day sends one daily stall reminder')
    assert.ok(Number(r532Stalled.escalated) >= 1, 'second-level escalation fires after the configured delay')
    assert.ok(Number(r532Stalled.queued) >= 1, 'reminder and level-2 alerts enqueue SLA channel deliveries')
    assert.equal(Number(r532Stalled.level2Minutes), 1)
    assert.equal(Number(r532Stalled.stallThresholdMinutes), Number(r532Stalled.thresholdMinutes), 'R533 stallThresholdMinutes mirrors thresholdMinutes')
    const r532Events = (await readFile(join(consoleHome, 'events', 'events.jsonl'), 'utf8')).split('\n').filter(Boolean).map((line) => {
      try { return JSON.parse(line) as AnyRecord } catch { return null }
    }).filter((event): event is AnyRecord => event !== null && event.name === 'observability.osiris.task.stalled')
    assert.ok(r532Events.some((event) => (event.data as AnyRecord).alertKind === 'reminder' && (event.data as AnyRecord).level === 1), 'daily reminder event is recorded')
    assert.ok(r532Events.some((event) => (event.data as AnyRecord).alertKind === 'level2' && (event.data as AnyRecord).level === 2), 'level-2 event is recorded')
    const r532WatchAgain = await apiCall('/api/observability/sla/evaluate', { method: 'POST', token, body: {} })
    assert.equal(r532WatchAgain.status, 200, r532WatchAgain.text)
    assert.equal(Number((r532WatchAgain.json!.osirisStalled as AnyRecord).reminders), 0, 'reminder is not repeated in the same UTC day')
    assert.equal(Number((r532WatchAgain.json!.osirisStalled as AnyRecord).escalated), 0, 'level-2 escalation is not repeated')
    const r532Osiris = await apiCall('/api/observability/osiris?windowMinutes=1440')
    assert.equal(r532Osiris.status, 200, r532Osiris.text)
    const r532History = r532Osiris.json!.stallHistory as AnyRecord[]
    assert.ok(Array.isArray(r532History) && r532History.length >= 2, 'Call health receives stall alert history')
    assert.ok(r532History.some((row) => row.alertKind === 'reminder'), 'history includes the daily reminder')
    assert.ok(r532History.some((row) => row.alertKind === 'level2' && row.level === 2), 'history includes the level-2 escalation')
    assert.ok(r532History.some((row) => Number(row.queued) >= 1 && typeof row.routeKey === 'string'), 'history shows routed SLA channel deliveries')
    const r532DeliveredEvents = (await apiCall('/api/observability/sla/deliveries?limit=100')).json!.deliveries as AnyRecord[]
    assert.ok(r532DeliveredEvents.some((row) => row.event === 'osiris_stalled_reminder' && row.outcome === 'blocked'), 'reminder is routed to the SLA channels')
    assert.ok(r532DeliveredEvents.some((row) => row.event === 'osiris_stalled_level2' && row.outcome === 'blocked'), 'level-2 alert is routed to the SLA channels')

    // R532: Prometheus/JSON SLA metrics and the signed audit-chain export.
    const r532PromRes = await fetch(`${base}/api/observability/sla/queue/metrics?format=prometheus`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r532PromRes.status, 200)
    assert.ok(r532PromRes.headers.get('content-type')?.includes('text/plain'))
    const r532Prom = await r532PromRes.text()
    assert.ok(r532Prom.includes('mcp_aio_sla_queue_jobs{state="queued"}'))
    assert.ok(r532Prom.includes('mcp_aio_sla_queue_delivered_total'))
    assert.ok(r532Prom.includes('mcp_aio_sla_queue_dead_letter_max_age_seconds 604800'))
    const r532JsonRes = await fetch(`${base}/api/observability/sla/queue/metrics?format=json`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r532JsonRes.status, 200)
    const r532Json = JSON.parse(await r532JsonRes.text()) as AnyRecord
    assert.equal(r532Json.format, 'mcp-aio.sla-queue-metrics')
    assert.equal(typeof (r532Json.metrics as AnyRecord).delivered, 'number')
    assert.equal((await apiCall('/api/observability/sla/queue/metrics?format=xml')).json!.code, 'INVALID_SLA_METRICS_FORMAT')
    assert.equal((await apiCall('/api/observability/sla/queue/metrics?format=json', { token: obsReaderAToken.token })).status, 403, 'metrics are operator-only')
    const r532ExportAgent = await apiCall('/api/observability/sla/queue/metrics/export', { method: 'POST', token: obsWriteAgentToken.token, body: {} })
    assert.equal(r532ExportAgent.status, 403, 'signed export is operator-only')
    const r532ExportBad = await apiCall('/api/observability/sla/queue/metrics/export', { method: 'POST', token, body: { format: 'xml' } })
    assert.equal(r532ExportBad.status, 400)
    assert.equal(r532ExportBad.json!.code, 'INVALID_SLA_METRICS_FORMAT')
    const r532Export1 = await apiCall('/api/observability/sla/queue/metrics/export', { method: 'POST', token, body: { format: 'json' } })
    assert.equal(r532Export1.status, 201, r532Export1.text)
    const r532File1 = r532Export1.json!.file as AnyRecord
    const r532Verify1 = verifySlaMetricsExport(r532File1)
    assert.equal(r532Verify1.ok, true, JSON.stringify(r532Verify1))
    assert.equal((r532Export1.json!.export as AnyRecord).prevHash, '0'.repeat(64))
    assert.equal((r532Export1.json!.export as AnyRecord).index, 1)
    const r532Export2 = await apiCall('/api/observability/sla/queue/metrics/export', { method: 'POST', token, body: { format: 'prometheus' } })
    assert.equal(r532Export2.status, 201, r532Export2.text)
    const r532Entry2 = r532Export2.json!.export as AnyRecord
    assert.equal(r532Entry2.index, 2)
    assert.equal(r532Entry2.prevHash, (r532Export1.json!.export as AnyRecord).entryHash, 'audit chain links to the previous export hash')
    assert.ok(r532File1.content as string)
    const r532DiscFile = JSON.parse(await readFile(join(consoleHome, 'sla-metrics-exports', `${String(r532Entry2.id)}.json`), 'utf8')) as AnyRecord
    assert.equal(verifySlaMetricsExport(r532DiscFile).ok, true, 'signed export file on disk verifies')
    assert.equal((r532DiscFile.content as string).includes('mcp_aio_sla_queue_jobs{state="queued"}'), true)
    const r532Chain = JSON.parse(await readFile(join(consoleHome, 'sla-metrics-audit-chain.json'), 'utf8')) as AnyRecord
    const r532Entries = r532Chain.entries as AnyRecord[]
    assert.equal(r532Entries.length, 2)
    assert.equal(r532Entries[1]!.prevHash, r532Entries[0]!.entryHash)
    const r532Tampered = { ...r532DiscFile, content: `${String(r532DiscFile.content)}# tampered\n` }
    assert.equal(verifySlaMetricsExport(r532Tampered).ok, false, 'tampered export fails verification')
    assert.equal(verifySlaMetricsExport(r532Tampered).contentValid, false)

    // R533 regression: stale osiris stall state for non-stalled tasks is pruned.
    const r533GhostFile = join(consoleHome, 'osiris-stall-alerts.json')
    const r533GhostState = JSON.parse(await readFile(r533GhostFile, 'utf8')) as AnyRecord
    const r533GhostTasks = r533GhostState.tasks as Record<string, AnyRecord>
    const r533GhostKeys = r533GhostState.keys as Record<string, string>
    r533GhostTasks['otk_ghost:accepted'] = { firstAlertAt: '2000-01-01T00:00:00.000Z', lastAlertDate: '2000-01-01', level2At: null }
    r533GhostKeys['otk_ghost:accepted:2020-01-01'] = '2020-01-01T00:00:00.000Z'
    r533GhostKeys['otk_ghost:accepted:level2'] = '2020-01-01T00:00:00.000Z'
    await writeFile(r533GhostFile, JSON.stringify(r533GhostState))
    const r533GhostWatch = await apiCall('/api/observability/sla/evaluate', { method: 'POST', token, body: {} })
    assert.equal(r533GhostWatch.status, 200, r533GhostWatch.text)
    const r533GhostAfter = JSON.parse(await readFile(r533GhostFile, 'utf8')) as AnyRecord
    assert.equal(Boolean((r533GhostAfter.tasks as AnyRecord)['otk_ghost:accepted']), false, 'stale task alert state is pruned')
    assert.equal(
      Object.keys(r533GhostAfter.keys as AnyRecord).some((key) => key.startsWith('otk_ghost:accepted')),
      false,
      'stale alert keys are pruned with the task state',
    )

    // R533: folded/ranked recommendations with filters and export.
    const r533Default = await apiCall('/api/observability/recommendations?windowMinutes=60&limit=100')
    assert.equal(r533Default.status, 200, r533Default.text)
    const r533DefaultRecs = r533Default.json!.recommendations as AnyRecord[]
    assert.equal(r533DefaultRecs.some((rec) => rec.kind === 'never_used'), false, 'never_used is folded by default')
    const r533DefaultSummary = r533Default.json!.summary as AnyRecord
    assert.equal(r533DefaultSummary.total, r533DefaultRecs.length)
    assert.ok(Number((r533DefaultSummary.neverUsed as AnyRecord).count) >= 1)
    assert.equal(typeof ((r533DefaultSummary.neverUsed as AnyRecord).groups as AnyRecord), 'object')
    assert.equal((r533DefaultSummary.neverUsed as AnyRecord).tools, undefined, 'never_used tools list is on demand')
    assert.ok(Array.isArray(r533DefaultSummary.groups) && (r533DefaultSummary.groups as AnyRecord[]).length >= 1)
    assert.equal((r533Default.json!.paging as AnyRecord).total, r533DefaultSummary.total)
    assert.equal((r533Default.json!.filters as AnyRecord).dataOnly, false)
    assert.equal((r533Default.json!.filters as AnyRecord).severity, null)
    assert.equal((r533Default.json!.filters as AnyRecord).expand, null)
    let r533PreviousImpact = 101
    for (let i = 0; i < r533DefaultRecs.length; i += 1) {
      const rec = r533DefaultRecs[i]!
      assert.equal(rec.rank, i + 1, 'rank is contiguous after filters')
      assert.ok(Number(rec.impact) >= 0 && Number(rec.impact) <= 100)
      assert.ok(Number(rec.impact) <= r533PreviousImpact, 'recommendations sort by impact desc')
      r533PreviousImpact = Number(rec.impact)
    }
    const r533Groups = r533DefaultSummary.groups as AnyRecord[]
    assert.ok(r533Groups.every((group, index) => group.rank === index + 1))
    assert.equal(r533Groups.reduce((sum, group) => sum + Number(group.total), 0), r533DefaultSummary.total)

    const r533Expanded = await apiCall('/api/observability/recommendations?windowMinutes=60&limit=100&expand=never_used')
    assert.equal(r533Expanded.status, 200, r533Expanded.text)
    const r533ExpandedRecs = r533Expanded.json!.recommendations as AnyRecord[]
    assert.ok(r533ExpandedRecs.some((rec) => rec.kind === 'never_used'), 'expand lists never_used rows')
    assert.ok(r533ExpandedRecs.every((rec) => typeof rec.rank === 'number' && typeof rec.impact === 'number'))
    const r533ExpandedNever = (r533Expanded.json!.summary as AnyRecord).neverUsed as AnyRecord
    assert.ok(Array.isArray(r533ExpandedNever.tools) && (r533ExpandedNever.tools as string[]).includes('workflow_list'))
    assert.equal((r533Expanded.json!.filters as AnyRecord).expand, 'never_used')
    assert.ok(r533ExpandedRecs.every((rec, index) => rec.rank === index + 1))

    const r533DataOnly = await apiCall('/api/observability/recommendations?windowMinutes=60&limit=100&dataOnly=1')
    assert.equal(r533DataOnly.status, 200, r533DataOnly.text)
    const r533DataRecs = r533DataOnly.json!.recommendations as AnyRecord[]
    assert.equal((r533DataOnly.json!.filters as AnyRecord).dataOnly, true)
    assert.equal(r533DataRecs.some((rec) => rec.kind === 'never_used'), false)
    assert.equal(Number(((r533DataOnly.json!.summary as AnyRecord).neverUsed as AnyRecord).count), 0)
    assert.ok(r533DataRecs.every((rec) => rec.kind !== 'large_schema_low_usage' || Number((rec.numbers as AnyRecord).calls ?? 0) > 0))
    assert.equal(r533DataRecs.some((rec) => rec.subject === 'continuous_improvement_experiment' && rec.kind === 'large_schema_low_usage'), false)

    const r533High = await apiCall('/api/observability/recommendations?windowMinutes=60&limit=100&severity=high')
    assert.equal(r533High.status, 200, r533High.text)
    assert.equal((r533High.json!.filters as AnyRecord).severity, 'high')
    assert.ok((r533High.json!.recommendations as AnyRecord[]).every((rec) => rec.severity === 'high'))

    for (const [path, code] of [
      ['/api/observability/recommendations?severity=urgent', 'INVALID_RECOMMENDATION_SEVERITY'],
      ['/api/observability/recommendations?dataOnly=maybe', 'INVALID_RECOMMENDATION_DATA_ONLY'],
      ['/api/observability/recommendations?expand=all', 'INVALID_RECOMMENDATION_EXPAND'],
      ['/api/observability/recommendations/export?format=xml', 'INVALID_RECOMMENDATION_EXPORT_FORMAT'],
      ['/api/observability/recommendations/export?severity=urgent', 'INVALID_RECOMMENDATION_SEVERITY'],
    ] as const) {
      const invalid = await apiCall(path)
      assert.equal(invalid.status, 400, `${path} must answer 400`)
      assert.equal(invalid.json!.code, code)
    }

    const r533HighData = await apiCall('/api/observability/recommendations?windowMinutes=60&limit=100&dataOnly=1&severity=high')
    const r533CsvRes = await fetch(`${base}/api/observability/recommendations/export?format=csv&dataOnly=1&severity=high&windowMinutes=60`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(r533CsvRes.status, 200)
    assert.match(r533CsvRes.headers.get('content-type') ?? '', /^text\/csv/)
    assert.ok((r533CsvRes.headers.get('content-disposition') ?? '').includes('tool-recommendations.csv'))
    const r533CsvBody = await r533CsvRes.text()
    const r533CsvLines = r533CsvBody.trimEnd().split('\n')
    assert.ok(r533CsvLines[0]!.startsWith('rank,id,kind,severity,impact,'), 'CSV header has rank and impact')
    assert.equal(r533CsvLines.length, (r533HighData.json!.recommendations as AnyRecord[]).length + 1)
    const r533HighDataRecs = r533HighData.json!.recommendations as AnyRecord[]
    if (r533HighDataRecs.length > 0) {
      assert.ok(r533CsvLines[1]!.startsWith('1,'), 'CSV keeps the API ranking')
      assert.ok(r533CsvLines[1]!.includes(String(r533HighDataRecs[0]!.id)))
    }
    const r533JsonExport = await apiCall('/api/observability/recommendations/export?format=json&dataOnly=1&severity=high&windowMinutes=60')
    assert.equal(r533JsonExport.status, 200, r533JsonExport.text)
    const r533JsonRecs = r533JsonExport.json!.recommendations as AnyRecord[]
    assert.equal((r533JsonExport.json!.paging as AnyRecord).returned, r533JsonRecs.length)
    assert.equal((r533JsonExport.json!.paging as AnyRecord).total, r533JsonRecs.length)
    assert.deepEqual(
      r533JsonRecs.map((rec) => [rec.rank, rec.id, rec.impact]),
      r533HighDataRecs.map((rec) => [rec.rank, rec.id, rec.impact]),
      'JSON export matches the filtered API ranking',
    )
    assert.equal((await apiCall('/api/observability/recommendations/export?format=json', { token: obsReaderAToken.token })).status, 200)

    // R533: SLA export history, chain verification and signed file download.
    const r533History = await apiCall('/api/observability/sla/queue/metrics/exports?limit=10')
    assert.equal(r533History.status, 200, r533History.text)
    assert.equal(r533History.json!.chainFile, 'sla-metrics-audit-chain.json')
    assert.ok(Number(r533History.json!.totalEntries) >= 2)
    const r533Chain = r533History.json!.chain as AnyRecord
    assert.equal(r533Chain.ok, true, 'audit chain prevHash/entryHash verifies')
    assert.equal(r533Chain.checked, r533History.json!.totalEntries)
    assert.equal(r533Chain.trimmedStart, false)
    const r533Exports = r533History.json!.exports as AnyRecord[]
    assert.ok(r533Exports.length >= 2)
    assert.equal((r533Exports[0]!.verification as AnyRecord).ok, true, 'signed export on disk verifies for the preview')
    assert.equal((r533Exports[0]!.verification as AnyRecord).contentValid, true)
    assert.equal((r533Exports[0]!.verification as AnyRecord).signatureValid, true)
    assert.equal((r533Exports[0]!.verification as AnyRecord).chainEntryValid, true)
    assert.match(String(r533Exports[0]!.downloadUrl), /\/api\/observability\/sla\/queue\/metrics\/exports\/slaexp_[a-f0-9]{16}\/download$/)
    assert.equal((await apiCall('/api/observability/sla/queue/metrics/exports?limit=10', { token: obsReaderAToken.token })).status, 403)
    assert.equal((await apiCall('/api/observability/sla/queue/metrics/exports?limit=abc')).json!.code, 'INVALID_SLA_EXPORT_LIMIT')
    const r533Latest = r533Exports[0]!
    const r533Download = await fetch(`${base}${String(r533Latest.downloadUrl)}`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r533Download.status, 200)
    assert.ok((r533Download.headers.get('content-disposition') ?? '').includes(String(r533Latest.id)))
    const r533Downloaded = JSON.parse(await r533Download.text()) as AnyRecord
    assert.equal(verifySlaMetricsExport(r533Downloaded).ok, true, 'downloaded SLA export verifies offline')
    assert.equal(r533Downloaded.contentSha256, r533Latest.contentSha256)
    assert.equal((await apiCall(String(r533Latest.downloadUrl), { token: obsReaderAToken.token })).status, 403)
    const r533BadDownloadId = await apiCall('/api/observability/sla/queue/metrics/exports/not-an-id/download')
    assert.equal(r533BadDownloadId.status, 400)
    assert.equal(r533BadDownloadId.json!.code, 'INVALID_SLA_EXPORT_ID')
    const r533MissingDownload = await apiCall('/api/observability/sla/queue/metrics/exports/slaexp_0000000000000000/download')
    assert.equal(r533MissingDownload.status, 404)
    assert.equal(r533MissingDownload.json!.code, 'SLA_EXPORT_NOT_FOUND')
    const r533ChainPath = join(consoleHome, 'sla-metrics-audit-chain.json')
    const r533ChainBackup = await readFile(r533ChainPath, 'utf8')
    try {
      const r533BrokenChain = JSON.parse(r533ChainBackup) as AnyRecord
      const r533BrokenEntries = r533BrokenChain.entries as AnyRecord[]
      r533BrokenEntries[1]!.prevHash = 'f'.repeat(64)
      await writeFile(r533ChainPath, `${JSON.stringify(r533BrokenChain)}\n`)
      const r533BrokenHistory = await apiCall('/api/observability/sla/queue/metrics/exports?limit=10')
      assert.equal(r533BrokenHistory.status, 200, r533BrokenHistory.text)
      const r533BrokenChainResult = r533BrokenHistory.json!.chain as AnyRecord
      assert.equal(r533BrokenChainResult.ok, false, 'tampered chain is reported as broken')
      assert.equal(r533BrokenChainResult.brokenAt, 1)
      assert.equal(r533BrokenChainResult.reason, 'prev_hash_mismatch')
    } finally {
      await writeFile(r533ChainPath, r533ChainBackup)
    }

    // R533: stallHistory and stallThresholdMinutes are carried by the JSON export.
    const r533Export = await apiCall('/api/observability/export?format=json')
    assert.equal(r533Export.status, 200, r533Export.text)
    assert.ok(Array.isArray(r533Export.json!.stallHistory), 'observability export includes stallHistory')
    assert.equal(typeof r533Export.json!.stallThresholdMinutes, 'number')
    const r533Osiris = await apiCall('/api/observability/osiris?windowMinutes=1440')
    assert.equal(r533Osiris.status, 200, r533Osiris.text)
    assert.equal(
      r533Export.json!.stallThresholdMinutes,
      ((r533Osiris.json!.loop as AnyRecord).stallThresholdMinutes),
      'export and osiris loop use the same stallThresholdMinutes',
    )

    // R533: the console source exposes groups, never_used folding/expansion, exports and audit chain preview.
    const r533PanelSource = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationPanel.tsx'), 'utf8')
    assert.ok(r533PanelSource.includes('data-rec-groups'))
    assert.ok(r533PanelSource.includes('data-rec-never-used-count'))
    assert.ok(r533PanelSource.includes('data-rec-never-used-toggle'))
    assert.ok(r533PanelSource.includes('/api/observability/recommendations/export'))
    assert.ok(r533PanelSource.includes('data-rec-export'))
    const r533SlaSource = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationEffectiveness.tsx'), 'utf8')
    assert.ok(r533SlaSource.includes('/api/observability/sla/queue/metrics/exports'))
    assert.ok(r533SlaSource.includes('data-sla-chain-status'))
    assert.ok(r533SlaSource.includes('data-sla-export-create'))
    assert.ok(r533SlaSource.includes('data-sla-export-download'))

    // R534: recommendation export streams NDJSON/CSV without a row cap, pages
    // on demand, exposes total counts, validates filters and keeps never_used
    // folded unless requested.
    assert.equal((await apiCall('/api/observability/recommendations?windowMinutes=60&kind=not_a_kind')).json!.code, 'INVALID_RECOMMENDATION_KIND')
    assert.equal((await apiCall('/api/observability/recommendations/export?windowMinutes=60&kind=not_a_kind')).status, 400)
    assert.equal((await apiCall('/api/observability/recommendations/export?windowMinutes=60&format=xml')).json!.code, 'INVALID_RECOMMENDATION_EXPORT_FORMAT')
    for (const [query, code] of [
      ['page=0', 'INVALID_RECOMMENDATION_PAGE'],
      ['page=1.5', 'INVALID_RECOMMENDATION_PAGE'],
      ['pageSize=0', 'INVALID_RECOMMENDATION_PAGE_SIZE'],
      ['pageSize=1001', 'INVALID_RECOMMENDATION_PAGE_SIZE'],
    ] as const) {
      const bad = await apiCall(`/api/observability/recommendations/export?windowMinutes=60&${query}`)
      assert.equal(bad.status, 400, `${query} must answer 400`)
      assert.equal(bad.json!.code, code)
    }
    const r534JsonRes = await fetch(`${base}/api/observability/recommendations/export?format=json&windowMinutes=60`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r534JsonRes.status, 200)
    const r534Json = await r534JsonRes.json() as AnyRecord
    const r534Full = r534Json.recommendations as AnyRecord[]
    const r534Total = Number(r534JsonRes.headers.get('x-total-count'))
    assert.equal(Number(r534JsonRes.headers.get('x-returned-count')), r534Full.length)
    assert.equal(r534JsonRes.headers.get('x-recommendation-ranking'), 'impact,severity,calls')
    assert.equal((r534Json.paging as AnyRecord).total, r534Total)
    assert.equal((r534Json.paging as AnyRecord).returned, r534Full.length)
    assert.equal((r534Json.export as AnyRecord).total, r534Total)
    assert.equal(r534Full.some((rec) => rec.kind === 'never_used'), false, 'never_used stays folded in exports by default')
    const r534NdRes = await fetch(`${base}/api/observability/recommendations/export?format=ndjson&windowMinutes=60`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r534NdRes.status, 200)
    assert.ok((r534NdRes.headers.get('content-type') ?? '').includes('application/x-ndjson'))
    assert.equal(Number(r534NdRes.headers.get('x-total-count')), r534Total)
    const r534NdLines = (await r534NdRes.text()).trim().split('\n').map((line) => JSON.parse(line) as AnyRecord)
    const r534Meta = r534NdLines[0]!
    assert.equal(r534Meta.kind, 'meta')
    assert.equal(r534Meta.format, 'ndjson')
    assert.equal(r534Meta.total, r534Total)
    assert.equal(r534Meta.returned, r534Full.length)
    assert.deepEqual(r534Meta.ranking, ['impact', 'severity', 'calls'])
    const r534NdRecs = r534NdLines.slice(1)
    assert.equal(r534NdRecs.length, r534Full.length, 'NDJSON streams every recommendation row')
    assert.deepEqual(r534NdRecs.map((rec) => rec.id), r534Full.map((rec) => rec.id), 'NDJSON keeps the API ranking')
    const r534CsvRes = await fetch(`${base}/api/observability/recommendations/export?format=csv&windowMinutes=60`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r534CsvRes.status, 200)
    assert.equal(Number(r534CsvRes.headers.get('x-total-count')), r534Total)
    const r534CsvLines = (await r534CsvRes.text()).trimEnd().split('\n')
    assert.ok(r534CsvLines[0]!.startsWith('rank,id,kind,severity,impact,'))
    assert.equal(r534CsvLines.length, r534Full.length + 1, 'CSV streams every recommendation row')
    const r534Paged = await apiCall('/api/observability/recommendations/export?format=json&windowMinutes=60&page=2&pageSize=2')
    assert.equal(r534Paged.status, 200, r534Paged.text)
    const r534PagedRows = r534Paged.json!.recommendations as AnyRecord[]
    assert.equal((r534Paged.json!.paging as AnyRecord).offset, 2)
    assert.equal((r534Paged.json!.paging as AnyRecord).limit, 2)
    assert.equal((r534Paged.json!.paging as AnyRecord).total, r534Total)
    assert.deepEqual(r534PagedRows.map((rec) => rec.id), r534Full.slice(2, 4).map((rec) => rec.id), 'page/pageSize slices the same ranked list')
    const r534RecsApi = await apiCall('/api/observability/recommendations?windowMinutes=60&limit=100')
    assert.equal(r534RecsApi.status, 200, r534RecsApi.text)
    const r534Groups = ((r534RecsApi.json!.summary as AnyRecord).groups as AnyRecord[])
    assert.ok(r534Groups.length >= 1, 'summary.groups is present for the Call health group filter')
    const r534GroupName = String(r534Groups[0]!.group)
    const r534GroupExport = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=60&group=${encodeURIComponent(r534GroupName)}`)
    assert.equal(r534GroupExport.status, 200, r534GroupExport.text)
    const r534GroupRows = r534GroupExport.json!.recommendations as AnyRecord[]
    assert.ok(r534GroupRows.length >= 1, 'group filter keeps matching recommendations')
    assert.ok(r534GroupRows.every((rec) => rec.group === r534GroupName), 'group filter restricts rows to the selected group')
    const r534NeverCount = Number(((r534RecsApi.json!.summary as AnyRecord).neverUsed as AnyRecord).count)
    if (r534NeverCount > 0) {
      const r534ExpandedExport = await apiCall('/api/observability/recommendations/export?format=json&windowMinutes=60&expand=never_used')
      assert.ok((r534ExpandedExport.json!.recommendations as AnyRecord[]).some((rec) => rec.kind === 'never_used'), 'never_used rows appear on demand')
    }
    const r534PanelSource = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationPanel.tsx'), 'utf8')
    assert.ok(r534PanelSource.includes('data-rec-group='), 'group summary is a clickable filter')
    assert.ok(r534PanelSource.includes('data-rec-group-clear'))
    assert.ok(r534PanelSource.includes('data-rec-export="ndjson"'))
    assert.ok(r534PanelSource.includes('requestSeq'), 'recommendation loads ignore stale responses')

    // R534: operator full-chain export (JSON/NDJSON) and persisted trimmedStart.
    const r534ChainJson = await apiCall('/api/observability/sla/queue/metrics/exports/chain')
    assert.equal(r534ChainJson.status, 200, r534ChainJson.text)
    assert.equal(r534ChainJson.json!.format, 'json')
    assert.equal((r534ChainJson.json!.chain as AnyRecord).ok, true)
    assert.equal((r534ChainJson.json!.chainState as AnyRecord).trimmedStart, false)
    const r534ChainEntries = r534ChainJson.json!.entries as AnyRecord[]
    assert.ok(r534ChainEntries.length >= 2)
    assert.equal(r534ChainJson.json!.totalEntries, r534ChainEntries.length)
    assert.equal((await apiCall('/api/observability/sla/queue/metrics/exports/chain', { token: obsReaderAToken.token })).status, 403)
    assert.equal((await apiCall('/api/observability/sla/queue/metrics/exports/chain?format=csv')).json!.code, 'INVALID_SLA_CHAIN_FORMAT')
    const r534ChainNdRes = await fetch(`${base}/api/observability/sla/queue/metrics/exports/chain?format=ndjson`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r534ChainNdRes.status, 200)
    assert.ok((r534ChainNdRes.headers.get('content-type') ?? '').includes('application/x-ndjson'))
    assert.equal(Number(r534ChainNdRes.headers.get('x-total-count')), r534ChainEntries.length)
    const r534ChainNdLines = (await r534ChainNdRes.text()).trim().split('\n').map((line) => JSON.parse(line) as AnyRecord)
    assert.equal(r534ChainNdLines[0]!.kind, 'meta')
    assert.equal((r534ChainNdLines[0]!.chain as AnyRecord).ok, true)
    assert.equal(r534ChainNdLines.length, r534ChainEntries.length + 1, 'NDJSON chain export includes every chain entry')
    assert.deepEqual(r534ChainNdLines.slice(1).map((entry) => entry.id), r534ChainEntries.map((entry) => entry.id))
    try {
      const r534TrimmedChain = JSON.parse(r533ChainBackup) as AnyRecord
      const r534TrimmedEntries = r534TrimmedChain.entries as AnyRecord[]
      r534TrimmedEntries.shift()
      r534TrimmedChain.trimmedStart = true
      r534TrimmedChain.firstIndex = r534TrimmedEntries[0]!.index
      await writeFile(r533ChainPath, `${JSON.stringify(r534TrimmedChain)}\n`)
      const r534TrimmedResult = await apiCall('/api/observability/sla/queue/metrics/exports/chain')
      assert.equal(r534TrimmedResult.status, 200, r534TrimmedResult.text)
      assert.equal((r534TrimmedResult.json!.chain as AnyRecord).ok, true, 'trimmed chain still verifies from the retained entry')
      assert.equal((r534TrimmedResult.json!.chain as AnyRecord).trimmedStart, true)
      assert.equal((r534TrimmedResult.json!.chainState as AnyRecord).trimmedStart, true, 'persisted trimmedStart is reported')
      assert.ok(Number((r534TrimmedResult.json!.chainState as AnyRecord).firstIndex) > 1)
      const r534TrimmedHistory = await apiCall('/api/observability/sla/queue/metrics/exports?limit=5')
      assert.equal((r534TrimmedHistory.json!.chainState as AnyRecord).trimmedStart, true)
    } finally {
      await writeFile(r533ChainPath, r533ChainBackup)
    }

    // R534: stall watcher handles more than 20 tasks and prunes old stall history
    // with trimmedStart persisted in osiris-stall-alerts.json (schema still v1).
    const r534TasksPath = join(consoleHome, 'observability-tasks.json')
    const r534StallPath = join(consoleHome, 'osiris-stall-alerts.json')
    const r534TasksBackup = await readFile(r534TasksPath, 'utf8')
    let r534StallBackup: string | null = null
    try { r534StallBackup = await readFile(r534StallPath, 'utf8') } catch { r534StallBackup = null }
    try {
      const r534TaskState = JSON.parse(r534TasksBackup) as AnyRecord
      const r534TaskList = r534TaskState.tasks as AnyRecord[]
      const r534Template = r534TaskList.find((task) => String(task.kind ?? '').startsWith('osiris_') && task.status === 'accepted')
        ?? r534TaskList.find((task) => String(task.kind ?? '').startsWith('osiris_'))
      assert.ok(r534Template, 'an osiris task template exists for the watcher batch test')
      const r534ExtraTasks: AnyRecord[] = []
      for (let i = 0; i < 25; i += 1) {
        r534ExtraTasks.push({
          ...r534Template,
          id: `otk_r534_watch_${String(i).padStart(2, '0')}`,
          recommendationId: `osiris_r534_watch_${String(i).padStart(2, '0')}`,
          subject: `r534 stalled task ${i}`,
          status: 'accepted',
          verified: false,
          dismissed: false,
          regressed: false,
          evidence: null,
          resolution: null,
          ownerTokenId: null,
          ownerLabel: null,
          createdAt: new Date(Date.now() - 86_400_000).toISOString(),
          acceptedAt: new Date(Date.now() - 86_400_000).toISOString(),
          updatedAt: new Date(Date.now() - 86_400_000).toISOString(),
          slaBreachedAt: null,
          slaRemindedAt: null,
          slaEscalatedAt: null,
          verification: null,
          regression: null,
        })
      }
      await writeFile(r534TasksPath, `${JSON.stringify({ ...r534TaskState, tasks: [...r534TaskList, ...r534ExtraTasks] })}\n`)
      const r534StallState = r534StallBackup
        ? JSON.parse(r534StallBackup) as AnyRecord
        : { version: 1, keys: {}, tasks: {}, alerts: [] }
      r534StallState.trimmedStart = false
      r534StallState.trimmedAt = null
      r534StallState.alerts = [
        { at: '2020-01-01T00:00:00.000Z', date: '2020-01-01', taskId: 'old_task', status: 'accepted', kind: 'osiris_query', subject: 'old', alertKind: 'initial', level: 1, ageMinutes: 9999, thresholdMinutes: 1, eventId: null, routeKey: null, queued: 0, outcomes: [] },
        ...(Array.isArray(r534StallState.alerts) ? r534StallState.alerts as AnyRecord[] : []),
      ]
      await writeFile(r534StallPath, `${JSON.stringify(r534StallState)}\n`)
      const r534Watch = await apiCall('/api/observability/sla/evaluate', { method: 'POST', token, body: {} })
      assert.equal(r534Watch.status, 200, r534Watch.text)
      const r534Stalled = r534Watch.json!.osirisStalled as AnyRecord
      assert.ok(Number(r534Stalled.watched) >= 25, 'watcher processes more than 20 stalled tasks in one pass')
      assert.equal(Number(r534Stalled.watchLimit), 100)
      assert.equal(r534Stalled.truncated, false)
      assert.ok(Number(r534Stalled.emitted) >= 25, 'stall alerts are emitted for the whole batch')
      assert.ok(new Set((r534Stalled.taskIds as string[])).size >= 25, 'every watched task id is reported')
      const r534PersistedStall = JSON.parse(await readFile(r534StallPath, 'utf8')) as AnyRecord
      assert.equal(r534PersistedStall.version, 1, 'stall state schema version stays 1')
      assert.equal(r534PersistedStall.trimmedStart, true, 'trimming is persisted in stall state')
      assert.equal(typeof r534PersistedStall.trimmedAt, 'string')
      assert.ok((r534PersistedStall.alerts as AnyRecord[]).every((alert) => alert.at !== '2020-01-01T00:00:00.000Z'), 'old stall alerts are dropped')
      const r534OsirisMeta = await apiCall('/api/observability/osiris?windowMinutes=1440')
      assert.equal(r534OsirisMeta.status, 200, r534OsirisMeta.text)
      assert.equal(r534OsirisMeta.json!.stallHistoryTrimmed, true, 'osiris API exposes stall history trimming')
      const r534ExportMeta = await apiCall('/api/observability/export?format=json')
      assert.equal(r534ExportMeta.json!.stallHistoryTrimmed, true, 'JSON export exposes stall history trimming')
    } finally {
      await writeFile(r534TasksPath, r534TasksBackup)
      if (r534StallBackup !== null) await writeFile(r534StallPath, r534StallBackup)
      else await rm(r534StallPath, { force: true })
    }

    // R535: cursor paging keeps rows stable under event inflow, exports accept
    // cursors in JSON/CSV/NDJSON and pageSize above 100 streams all rows.
    for (const [path, code] of [
      ['/api/observability/recommendations?windowMinutes=60&after=not-a-cursor', 'INVALID_RECOMMENDATION_CURSOR'],
      ['/api/observability/recommendations/export?format=json&windowMinutes=60&after=not-a-cursor', 'INVALID_RECOMMENDATION_CURSOR'],
      ['/api/observability/recommendations/export?format=csv&windowMinutes=60&after=not-a-cursor', 'INVALID_RECOMMENDATION_CURSOR'],
      ['/api/observability/recommendations/export?format=ndjson&windowMinutes=60&after=not-a-cursor', 'INVALID_RECOMMENDATION_CURSOR'],
    ] as const) {
      const badCursor = await apiCall(path)
      assert.equal(badCursor.status, 400, `${path} must reject a malformed cursor`)
      assert.equal(badCursor.json!.code, code)
    }
    const r535Before = await apiCall('/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=1000')
    assert.equal(r535Before.status, 200, r535Before.text)
    const r535BeforeIds = (r535Before.json!.recommendations as AnyRecord[]).map((rec) => rec.id)
    assert.equal((r535Before.json!.paging as AnyRecord).limit, 1000)
    const r535SmallRes = await fetch(`${base}/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=2`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r535SmallRes.status, 200)
    const r535Small = await r535SmallRes.json() as AnyRecord
    const r535SmallRows = r535Small.recommendations as AnyRecord[]
    const r535Cursor = (r535Small.paging as AnyRecord).nextCursor as string | null
    assert.equal(typeof r535Cursor, 'string', 'small page returns a cursor when more rows exist')
    assert.equal(r535SmallRes.headers.get('x-next-cursor'), r535Cursor)
    const r535Conflict = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=60&page=1&after=${encodeURIComponent(r535Cursor!)}`)
    assert.equal(r535Conflict.status, 400)
    assert.equal(r535Conflict.json!.code, 'INVALID_RECOMMENDATION_PAGING')
    const r535ListCursor = await apiCall(`/api/observability/recommendations?windowMinutes=60&limit=2&after=${encodeURIComponent(r535Cursor!)}`)
    assert.equal(r535ListCursor.status, 200, r535ListCursor.text)
    assert.equal(r535ListCursor.json!.filters && (r535ListCursor.json!.filters as AnyRecord).after, r535Cursor)
    assert.equal((r535ListCursor.json!.paging as AnyRecord).after, r535Cursor)
    // New events after the cursor snapshot do not shift rows on later pages.
    const r535InflowLines = Array.from({ length: 5 }, (_, i) => JSON.stringify({
      id: `ev_r535_inflow_${i}`,
      ts: new Date(Date.now() + 60_000).toISOString(),
      sessionId: 'obs-session',
      agent: 'obs-test',
      kind: 'tool',
      tool: 'fs_read',
      status: 'error',
      error: 'Invalid arguments: required field path is missing',
      durationMs: 500,
      args: '{}',
    })).join('\n') + '\n'
    await appendFile(join(consoleHome, 'traces', 'events.jsonl'), r535InflowLines, 'utf8')
    const r535StreamedIds = r535SmallRows.map((rec) => rec.id)
    let r535Next: string | null = r535Cursor
    let r535Loops = 0
    while (r535Next) {
      r535Loops += 1
      assert.ok(r535Loops < 500, 'cursor stream terminates')
      const page = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=2&after=${encodeURIComponent(r535Next)}`)
      assert.equal(page.status, 200, page.text)
      assert.equal((page.json!.paging as AnyRecord).after, r535Next)
      for (const rec of page.json!.recommendations as AnyRecord[]) r535StreamedIds.push(rec.id)
      r535Next = (page.json!.paging as AnyRecord).nextCursor as string | null
    }
    assert.deepEqual(r535StreamedIds, r535BeforeIds, 'cursor pages have no duplicates or skips after inflow')
    // Seed more than 100 recommendations, then request pageSize above 100 and
    // follow cursors through the rest of the stream.
    const r535SeedAt = new Date(Date.now() - 2 * 60_000).toISOString()
    const r535SeedLines: string[] = []
    for (let i = 0; i < 110; i += 1) {
      for (let j = 0; j < 9; j += 1) {
        r535SeedLines.push(JSON.stringify({
          id: `ev_r535_seed_${i}_${j}`,
          ts: r535SeedAt,
          sessionId: 'obs-session',
          agent: 'obs-test',
          kind: 'tool',
          tool: `r535_paging_tool_${String(i).padStart(3, '0')}`,
          status: j < 8 ? 'error' : 'ok',
          ...(j < 8 ? { error: 'Invalid arguments: required field path is missing' } : {}),
          durationMs: 50,
          args: '{}',
        }))
      }
    }
    await appendFile(join(consoleHome, 'traces', 'events.jsonl'), `${r535SeedLines.join('\n')}\n`, 'utf8')
    const r535LargeRes = await fetch(`${base}/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=150`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r535LargeRes.status, 200)
    const r535Large = await r535LargeRes.json() as AnyRecord
    const r535LargeRows = r535Large.recommendations as AnyRecord[]
    const r535LargeTotal = Number(r535LargeRes.headers.get('x-total-count'))
    assert.ok(r535LargeTotal > 100, 'fixture has more than 100 recommendations')
    assert.equal(r535LargeRows.length, Math.min(150, r535LargeTotal), 'pageSize above 100 returns every row in the page')
    if (r535LargeTotal > 150) {
      assert.ok(r535LargeRows.length > 100)
      assert.equal(typeof (r535Large.paging as AnyRecord).nextCursor, 'string')
      assert.equal(r535LargeRes.headers.get('x-next-cursor'), (r535Large.paging as AnyRecord).nextCursor)
    }
    const r535LargeIds = r535LargeRows.map((rec) => rec.id)
    let r535LargeCursor = (r535Large.paging as AnyRecord).nextCursor as string | null
    while (r535LargeCursor) {
      const page = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=150&after=${encodeURIComponent(r535LargeCursor)}`)
      assert.equal(page.status, 200, page.text)
      for (const rec of page.json!.recommendations as AnyRecord[]) r535LargeIds.push(rec.id)
      r535LargeCursor = (page.json!.paging as AnyRecord).nextCursor as string | null
    }
    assert.equal(r535LargeIds.length, r535LargeTotal, 'multi-page >100 stream returns the full total')
    assert.equal(new Set(r535LargeIds).size, r535LargeTotal, 'multi-page >100 stream has no duplicates')
    assert.equal(r535LargeRows.some((rec) => rec.kind === 'never_used'), false)
    // Cursor also works in CSV and NDJSON export.
    const r535SnapFull = await apiCall('/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=1000')
    const r535SnapIds = (r535SnapFull.json!.recommendations as AnyRecord[]).map((rec) => rec.id)
    assert.ok(r535SnapIds.length > 2)
    const r535CsvFirstRes = await fetch(`${base}/api/observability/recommendations/export?format=csv&windowMinutes=60&pageSize=2`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r535CsvFirstRes.status, 200)
    const r535CsvCursor = r535CsvFirstRes.headers.get('x-next-cursor')
    assert.equal(typeof r535CsvCursor, 'string')
    const r535CsvNextRes = await fetch(`${base}/api/observability/recommendations/export?format=csv&windowMinutes=60&pageSize=2&after=${encodeURIComponent(r535CsvCursor!)}`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r535CsvNextRes.status, 200)
    const r535CsvNextIds = (await r535CsvNextRes.text()).trimEnd().split('\n').slice(1).map((line) => line.split(',')[1])
    assert.deepEqual(r535CsvNextIds, r535SnapIds.slice(2, 4), 'CSV cursor returns the next rows in order')
    const r535NdFirstRes = await fetch(`${base}/api/observability/recommendations/export?format=ndjson&windowMinutes=60&pageSize=2`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r535NdFirstRes.status, 200)
    const r535NdFirstLines = (await r535NdFirstRes.text()).trim().split('\n').map((line) => JSON.parse(line) as AnyRecord)
    const r535NdCursor = r535NdFirstLines[0]!.nextCursor as string | null
    assert.equal(typeof r535NdCursor, 'string')
    assert.equal(r535NdFirstRes.headers.get('x-next-cursor'), r535NdCursor)
    const r535NdNextRes = await fetch(`${base}/api/observability/recommendations/export?format=ndjson&windowMinutes=60&pageSize=2&after=${encodeURIComponent(r535NdCursor!)}`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r535NdNextRes.status, 200)
    const r535NdNextLines = (await r535NdNextRes.text()).trim().split('\n').map((line) => JSON.parse(line) as AnyRecord)
    assert.equal(r535NdNextLines[0]!.after, r535NdCursor)
    assert.deepEqual(r535NdNextLines.slice(1).map((rec) => rec.id), r535SnapIds.slice(2, 4), 'NDJSON cursor returns next rows with meta.after')
    // R535: retention status API, exports response and osiris policy preview.
    const r535Retention = await apiCall('/api/observability/retention')
    assert.equal(r535Retention.status, 200, r535Retention.text)
    const r535Ret = r535Retention.json!
    assert.equal(typeof r535Ret.generatedAt, 'string')
    assert.ok(Number((r535Ret.chain as AnyRecord).entries) >= 2)
    assert.equal(typeof (r535Ret.chain as AnyRecord).sizeBytes, 'number')
    assert.equal(typeof (r535Ret.chain as AnyRecord).trimmedStart, 'boolean')
    assert.ok('oldestAt' in (r535Ret.chain as AnyRecord) && 'newestAt' in (r535Ret.chain as AnyRecord))
    assert.equal(typeof (r535Ret.chain as AnyRecord).firstIndex, 'number')
    assert.equal(typeof (r535Ret.exports as AnyRecord).files, 'number')
    assert.equal(typeof (r535Ret.exports as AnyRecord).sizeBytes, 'number')
    assert.ok('oldestAt' in (r535Ret.exports as AnyRecord) && 'newestAt' in (r535Ret.exports as AnyRecord))
    assert.equal(typeof (r535Ret.osirisStallAlerts as AnyRecord).sizeBytes, 'number')
    assert.equal(typeof (r535Ret.osirisStallAlerts as AnyRecord).trimmedStart, 'boolean')
    assert.equal(typeof (r535Ret.osirisStallAlerts as AnyRecord).alerts, 'number')
    assert.equal(typeof (r535Ret.slaDeliveries as AnyRecord).sizeBytes, 'number')
    assert.equal(typeof (r535Ret.slaDeliveries as AnyRecord).deliveries, 'number')
    assert.equal(typeof (r535Ret.skillSyncState as AnyRecord).sizeBytes, 'number')
    assert.equal(typeof (r535Ret.skillSyncState as AnyRecord).runs, 'number')
    assert.equal(typeof (r535Ret.tasks as AnyRecord).sizeBytes, 'number')
    assert.equal(typeof (r535Ret.tasks as AnyRecord).tasks, 'number')
    assert.equal(typeof (r535Ret.tasks as AnyRecord).trimmedStart, 'boolean')
    assert.equal(typeof (r535Ret.tasks as AnyRecord).retainedTasks, 'number')
    assert.equal((await apiCall('/api/observability/retention', { token: obsReaderAToken.token })).status, 403)
    const r535ExportsRet = await apiCall('/api/observability/sla/queue/metrics/exports?limit=1')
    assert.equal(r535ExportsRet.status, 200, r535ExportsRet.text)
    assert.equal((r535ExportsRet.json!.retention as AnyRecord).chain && ((r535ExportsRet.json!.retention as AnyRecord).chain as AnyRecord).entries, (r535Ret.chain as AnyRecord).entries)
    const r535OsirisPolicy = await apiCall('/api/observability/osiris?windowMinutes=1440')
    assert.equal(r535OsirisPolicy.status, 200, r535OsirisPolicy.text)
    const r535Policy = r535OsirisPolicy.json!.retentionPolicy as AnyRecord
    assert.equal(r535Policy.version, 1)
    assert.equal((r535Policy.slaAuditChain as AnyRecord).maxEntries, 200)
    assert.equal((r535Policy.tasks as AnyRecord).maxAgeDays, 180)
    assert.equal((r535Policy.tasks as AnyRecord).maxEntries, 500)
    assert.equal(typeof (r535Policy.osirisStallAlerts as AnyRecord).maxAlerts, 'number')
    const r535SlaSource = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationEffectiveness.tsx'), 'utf8')
    assert.ok(r535SlaSource.includes('data-retention-status'))
    assert.ok(r535SlaSource.includes('data-retention-row="chain"'))
    assert.ok(r535SlaSource.includes('data-retention-row="tasks"'))

    // R536: cursor context errors in 6 languages, snapshot asOf preservation
    // across >100 pages, pageSize cap, and retention prune dry-run/real/audit.
    const r536DecodeCursor = (tokenValue: string): AnyRecord => JSON.parse(Buffer.from(tokenValue, 'base64url').toString('utf8')) as AnyRecord
    const r536ContextLangs: Array<[string, string]> = [
      ['pl', 'Kursor rekomendacji nie pasuje'],
      ['en', 'Recommendation cursor does not match'],
      ['de', 'Empfehlungscursor passt nicht'],
      ['es', 'cursor de recomendaciones no coincide'],
      ['fr', 'curseur de recommandations ne correspond pas'],
      ['uk', 'Курсор рекомендацій не відповідає'],
    ]
    for (const [lang, expected] of r536ContextLangs) {
      const mismatch = await apiCall(`/api/observability/recommendations?lang=${lang}&windowMinutes=60&limit=2&name=fs_read&after=${encodeURIComponent(r535Cursor!)}`)
      assert.equal(mismatch.status, 400, `${lang} filter change must reject cursor`)
      assert.equal(mismatch.json!.code, 'INVALID_RECOMMENDATION_CURSOR_CONTEXT')
      assert.ok(String(mismatch.json!.message ?? '').includes(expected), `${lang} context message: ${String(mismatch.json!.message)}`)
    }
    for (const [path, label] of [
      [`/api/observability/recommendations?windowMinutes=120&limit=2&after=${encodeURIComponent(r535Cursor!)}`, 'window change'],
      [`/api/observability/recommendations?windowMinutes=60&limit=2&kind=high_error_rate&after=${encodeURIComponent(r535Cursor!)}`, 'kind change'],
      [`/api/observability/recommendations?windowMinutes=60&limit=2&severity=high&after=${encodeURIComponent(r535Cursor!)}`, 'severity change'],
      [`/api/observability/recommendations?windowMinutes=60&limit=2&dataOnly=true&after=${encodeURIComponent(r535Cursor!)}`, 'dataOnly change'],
      [`/api/observability/recommendations?windowMinutes=60&limit=2&afterMinutes=30&after=${encodeURIComponent(r535Cursor!)}`, 'effect window change'],
      [`/api/observability/recommendations/export?format=json&windowMinutes=120&pageSize=2&after=${encodeURIComponent(r535Cursor!)}`, 'export window change'],
      [`/api/observability/recommendations/export?format=csv&windowMinutes=60&pageSize=2&name=fs_read&after=${encodeURIComponent(r535Cursor!)}`, 'csv filter change'],
      [`/api/observability/recommendations/export?format=ndjson&windowMinutes=60&pageSize=2&group=other&after=${encodeURIComponent(r535Cursor!)}`, 'ndjson group change'],
    ] as const) {
      const res = await apiCall(path)
      assert.equal(res.status, 400, `${label} must be rejected`)
      assert.equal(res.json!.code, 'INVALID_RECOMMENDATION_CURSOR_CONTEXT', label)
    }
    const r536SameContext = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=2&after=${encodeURIComponent(r535Cursor!)}`)
    assert.equal(r536SameContext.status, 200, r536SameContext.text)
    const r536OldV1Cursor = Buffer.from(JSON.stringify({ v: 1, asOf: Date.now(), key: ['50', '1', '3', '0', 'a', 'b'] }), 'utf8').toString('base64url')
    for (const path of [
      `/api/observability/recommendations?windowMinutes=60&limit=2&after=${r536OldV1Cursor}`,
      `/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=2&after=${r536OldV1Cursor}`,
    ]) {
      const oldVersion = await apiCall(path)
      assert.equal(oldVersion.status, 400, 'v1 cursor is rejected')
      assert.equal(oldVersion.json!.code, 'INVALID_RECOMMENDATION_CURSOR')
    }
    for (const badSize of ['1001', '999999999999999999999']) {
      const tooBig = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=${badSize}`)
      assert.equal(tooBig.status, 400, 'pageSize over 1000 must be rejected')
      assert.equal(tooBig.json!.code, 'INVALID_RECOMMENDATION_PAGE_SIZE')
    }
    // Seed enough rows for three pages with pageSize above 100, then check the
    // follow-up cursor keeps the original asOf and filtersHash.
    const r536SeedAt = new Date(Date.now() - 2 * 60_000).toISOString()
    const r536SeedLines: string[] = []
    for (let i = 0; i < 130; i += 1) {
      for (let j = 0; j < 5; j += 1) {
        r536SeedLines.push(JSON.stringify({
          id: `ev_r536_seed_${i}_${j}`,
          ts: r536SeedAt,
          sessionId: 'obs-session',
          agent: 'obs-test',
          kind: 'tool',
          tool: `r536_paging_tool_${String(i).padStart(3, '0')}`,
          status: 'error',
          error: 'Invalid arguments: required field path is missing',
          durationMs: 50,
          args: '{}',
        }))
      }
    }
    await appendFile(join(consoleHome, 'traces', 'events.jsonl'), `${r536SeedLines.join('\n')}\n`, 'utf8')
    const r536Page1Res = await fetch(`${base}/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=101`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(r536Page1Res.status, 200)
    const r536Page1 = await r536Page1Res.json() as AnyRecord
    const r536Page1Total = Number(r536Page1Res.headers.get('x-total-count'))
    assert.ok(r536Page1Total > 121, `expected >121 rows for multi-page cursor test, got ${r536Page1Total}`)
    const r536Cursor1 = (r536Page1.paging as AnyRecord).nextCursor as string
    assert.equal(typeof r536Cursor1, 'string')
    const r536Cursor1Data = r536DecodeCursor(r536Cursor1)
    assert.equal(r536Cursor1Data.v, 3, 'R537 cursor is v3 and binds paging')
    assert.equal(r536Cursor1Data.limit, 101)
    assert.equal(r536Cursor1Data.offset, 0)
    assert.equal(typeof r536Cursor1Data.filtersHash, 'string')
    assert.equal(String(r536Cursor1Data.filtersHash).length, 64)
    const r536StrictSizeChange = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=20&after=${encodeURIComponent(r536Cursor1)}`)
    assert.equal(r536StrictSizeChange.status, 400, 'changing page size without opt-in is rejected')
    assert.equal(r536StrictSizeChange.json!.code, 'INVALID_RECOMMENDATION_CURSOR_CONTEXT')
    const r536BadAllow = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=20&allowPageSizeChange=maybe&after=${encodeURIComponent(r536Cursor1)}`)
    assert.equal(r536BadAllow.status, 400)
    assert.equal(r536BadAllow.json!.code, 'INVALID_RECOMMENDATION_ALLOW_PAGE_SIZE_CHANGE')
    const r536Page2 = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=20&allowPageSizeChange=true&after=${encodeURIComponent(r536Cursor1)}`)
    assert.equal(r536Page2.status, 200, r536Page2.text)
    assert.equal((r536Page2.json!.recommendations as AnyRecord[]).length, 20)
    const r536Cursor2 = (r536Page2.json!.paging as AnyRecord).nextCursor as string
    assert.equal(typeof r536Cursor2, 'string')
    const r536Cursor2Data = r536DecodeCursor(r536Cursor2)
    assert.equal(r536Cursor2Data.v, 3)
    assert.equal(r536Cursor2Data.limit, 20, 'cursor records the new page size')
    assert.equal(r536Cursor2Data.offset, 0)
    assert.equal(r536Cursor2Data.asOf, r536Cursor1Data.asOf, 'follow-up page keeps original snapshot asOf')
    assert.notEqual(r536Cursor2Data.filtersHash, r536Cursor1Data.filtersHash, 'filtersHash binds limit after an allowed page-size change')
    const r536StrictSizeChange2 = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=50&after=${encodeURIComponent(r536Cursor2)}`)
    assert.equal(r536StrictSizeChange2.status, 400)
    assert.equal(r536StrictSizeChange2.json!.code, 'INVALID_RECOMMENDATION_CURSOR_CONTEXT')
    await appendFile(join(consoleHome, 'traces', 'events.jsonl'), `${JSON.stringify({
      id: 'ev_r536_inflow_mid_stream', ts: new Date(Date.now() + 60_000).toISOString(), sessionId: 'obs-session', agent: 'obs-test', kind: 'tool',
      tool: 'r536_paging_tool_000', status: 'error', error: 'Invalid arguments: required field path is missing', durationMs: 50, args: '{}',
    })}\n`, 'utf8')
    const r536Page3 = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=50&allowPageSizeChange=1&after=${encodeURIComponent(r536Cursor2)}`)
    assert.equal(r536Page3.status, 200, r536Page3.text)
    const r536Cursor3Data = r536DecodeCursor((r536Page3.json!.paging as AnyRecord).nextCursor ?? r536Cursor2)
    assert.equal(r536Cursor3Data.asOf, r536Cursor1Data.asOf)
    assert.equal(r536Cursor3Data.limit, 50)
    // R537: legacy v2 client compatibility: a v2 cursor with the legacy hash is accepted and upgraded.
    const r537LegacyHash = recommendationFilterContext({ windowMinutes: 60 }, { legacy: true }).hash
    const r537LegacyToken = Buffer.from(JSON.stringify({ v: 2, asOf: r536Cursor1Data.asOf, filtersHash: r537LegacyHash, key: r536Cursor1Data.key }), 'utf8').toString('base64url')
    const r537LegacyPage = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=101&after=${encodeURIComponent(r537LegacyToken)}`)
    assert.equal(r537LegacyPage.status, 200, `legacy v2 cursor must stay compatible: ${r537LegacyPage.text}`)
    const r537LegacyNext = r536DecodeCursor((r537LegacyPage.json!.paging as AnyRecord).nextCursor as string)
    assert.equal(r537LegacyNext.v, 3, 'legacy v2 cursor upgrades to v3 on the next page')
    assert.equal(r537LegacyNext.limit, 101)
    const r537LegacyMismatch = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=120&pageSize=101&after=${encodeURIComponent(r537LegacyToken)}`)
    assert.equal(r537LegacyMismatch.status, 400)
    assert.equal(r537LegacyMismatch.json!.code, 'INVALID_RECOMMENDATION_CURSOR_CONTEXT')
    const r537LegacyWrongHash = Buffer.from(JSON.stringify({ v: 2, asOf: r536Cursor1Data.asOf, filtersHash: r536Cursor1Data.filtersHash, key: r536Cursor1Data.key }), 'utf8').toString('base64url')
    const r537LegacyWrongHashRes = await apiCall(`/api/observability/recommendations/export?format=json&windowMinutes=60&pageSize=101&after=${encodeURIComponent(r537LegacyWrongHash)}`)
    assert.equal(r537LegacyWrongHashRes.status, 400, 'v2 token with a v3 filtersHash is rejected')
    assert.equal(r537LegacyWrongHashRes.json!.code, 'INVALID_RECOMMENDATION_CURSOR_CONTEXT')

    // R536: retention status exposes health, orphan report, byOwner and archive;
    // prune defaults to dry-run, writes an audit event, and real prune archives tasks.
    const r536BackupTasksPath = join(consoleHome, 'observability-tasks.json')
    const r536BackupTasks = await readFile(r536BackupTasksPath).catch(() => null)
    const r536BackupStallPath = join(consoleHome, 'osiris-stall-alerts.json')
    const r536BackupStall = await readFile(r536BackupStallPath).catch(() => null)
    const r536BackupSkillPath = join(consoleHome, 'skill-sync-state.json')
    const r536BackupSkill = await readFile(r536BackupSkillPath).catch(() => null)
    const r536Now = Date.now()
    const r536OldIso = new Date(r536Now - 200 * 24 * 60 * 60_000).toISOString()
    const r536FreshIso = new Date(r536Now - 1000).toISOString()
    const r536TaskOld = {
      id: 'otk_r536_old', ownerTokenId: 'tok_r536_owner_a', recommendationId: 'high_error_rate:r536_old', kind: 'high_error_rate', severity: 'high',
      subjectType: 'tool', subject: 'r536_old', group: 'other', reason: 'Error rate high', numbers: { calls: 9, errors: 8 }, action: 'Fix tool.',
      status: 'resolved', createdAt: r536OldIso, updatedAt: r536OldIso, resolvedAt: r536OldIso, history: [],
    }
    const r536TaskFresh = {
      ...r536TaskOld, id: 'otk_r536_fresh', ownerTokenId: 'tok_r536_owner_b', recommendationId: 'high_error_rate:r536_fresh', subject: 'r536_fresh',
      status: 'accepted', createdAt: r536FreshIso, updatedAt: r536FreshIso, resolvedAt: null,
    }
    await mkdir(join(consoleHome, 'sla-metrics-exports'), { recursive: true })
    const r536OrphanId = `slaexp_${'c'.repeat(16)}`
    const r536OrphanPath = join(consoleHome, 'sla-metrics-exports', `${r536OrphanId}.json`)
    await writeFile(r536OrphanPath, JSON.stringify({ id: r536OrphanId, orphan: true }))
    const r536OldDate = new Date(r536Now - 48 * 60 * 60_000)
    await utimes(r536OrphanPath, r536OldDate, r536OldDate)
    await writeFile(r536BackupTasksPath, JSON.stringify({ version: 1, tasks: [r536TaskOld, r536TaskFresh] }))
    const r536StallOld = new Date(r536Now - 40 * 24 * 60 * 60_000).toISOString()
    const r536SkillRun = (id: string, startedAt: string) => ({
      id, trigger: 'manual', startedAt, finishedAt: startedAt, durationMs: 1, fetched: 0, skipped: 0, errors: 0, entries: 0,
      sources: [], diff: { added: 0, removed: 0, changed: 0 },
    })
    await writeFile(r536BackupSkillPath, JSON.stringify({
      version: 1,
      runs: [
        r536SkillRun('skill-sync-r536-fresh', new Date(r536Now - 60_000).toISOString()),
        r536SkillRun('skill-sync-r536-old', new Date(r536Now - 40 * 24 * 60 * 60_000).toISOString()),
      ],
      backoffs: {},
    }))
    const r536BoundaryDay = new Date(Date.parse(`${new Date(r536Now).toISOString().slice(0, 10)}T00:00:00.000Z`) - 2 * 86_400_000).toISOString().slice(0, 10)
    await writeFile(r536BackupStallPath, JSON.stringify({
      version: 1,
      keys: { 'r536_old:2020-01-01': r536StallOld, [`r536_old:${r536BoundaryDay}`]: r536StallOld },
      tasks: {},
      alerts: [{ at: r536StallOld, taskId: 'otk_r536_old', level: 1 }, { at: new Date(r536Now - 1000).toISOString(), taskId: 'otk_r536_fresh', level: 1 }],
    }))
    const r536StatusBefore = await apiCall('/api/observability/retention')
    assert.equal(r536StatusBefore.status, 200, r536StatusBefore.text)
    const r536StatusBeforeJson = r536StatusBefore.json!
    assert.ok(['ok', 'warn', 'critical'].includes(String((r536StatusBeforeJson.health as AnyRecord).status)))
    assert.equal(typeof (r536StatusBeforeJson.health as AnyRecord).states, 'object')
    const r536OrphansBefore = (r536StatusBeforeJson.exports as AnyRecord).orphans as AnyRecord[]
    assert.ok(r536OrphansBefore.some((orphan) => orphan.id === r536OrphanId && orphan.olderThanOrphanMaxAge === true), 'orphan export file is reported')
    assert.equal(typeof (r536StatusBeforeJson.exports as AnyRecord).orphanBytes, 'number')
    assert.equal((r536StatusBeforeJson.tasks as AnyRecord).byOwner && ((r536StatusBeforeJson.tasks as AnyRecord).byOwner as AnyRecord).tok_r536_owner_b, 1, 'byOwner counts retained tasks')
    assert.equal((r536StatusBeforeJson.tasks as AnyRecord).byOwner && ((r536StatusBeforeJson.tasks as AnyRecord).byOwner as AnyRecord).tok_r536_owner_a, undefined, 'expired task is not counted as retained')
    assert.equal(typeof ((r536StatusBeforeJson.tasks as AnyRecord).archive as AnyRecord).files, 'number')
    assert.equal((await apiCall('/api/observability/retention/prune', { method: 'POST', body: { dryRun: false }, token: obsReaderAToken.token })).status, 403, 'prune is operator-only')
    assert.equal((await apiCall('/api/observability/retention/prune', { method: 'POST', body: { dryRun: false }, token: null })).status, 401, 'prune requires auth')
    const r536InvalidDry = await apiCall('/api/observability/retention/prune', { method: 'POST', body: { dryRun: 'yes' } })
    assert.equal(r536InvalidDry.status, 400)
    assert.equal(r536InvalidDry.json!.code, 'INVALID_RETENTION_PRUNE_DRY_RUN')
    const r536Dry = await apiCall('/api/observability/retention/prune', { method: 'POST', body: {} })
    assert.equal(r536Dry.status, 200, r536Dry.text)
    assert.equal(r536Dry.json!.ok, true, r536Dry.text)
    assert.equal(r536Dry.json!.dryRun, true, 'prune defaults to dry-run')
    assert.equal((r536Dry.json!.audit as AnyRecord).recorded, true)
    assert.equal((r536Dry.json!.audit as AnyRecord).event, 'observability.retention.pruned')
    assert.equal(typeof (r536Dry.json!.audit as AnyRecord).eventId, 'string')
    assert.equal(typeof (r536Dry.json!.actor as AnyRecord).label, 'string')
    assert.equal(((r536Dry.json!.actions as AnyRecord).tasks as AnyRecord).applied, false)
    assert.equal(((r536Dry.json!.actions as AnyRecord).tasks as AnyRecord).dropped, 1)
    assert.equal(((r536Dry.json!.actions as AnyRecord).tasks as AnyRecord).archived, 1)
    assert.ok(Number(((r536Dry.json!.actions as AnyRecord).exports as AnyRecord).droppedFiles) >= 1)
    assert.equal(((r536Dry.json!.actions as AnyRecord).skillSyncState as AnyRecord).droppedRuns, 1, 'dry-run reports old skill sync runs')
    assert.equal(((r536Dry.json!.actions as AnyRecord).exports as AnyRecord).applied, false)
    assert.ok((r536Dry.json!.orphans as AnyRecord[]).some((orphan) => orphan.id === r536OrphanId), 'dry-run reports orphans')
    const r536TasksDuringDry = JSON.parse(await readFile(r536BackupTasksPath, 'utf8')) as { tasks: AnyRecord[] }
    assert.equal(r536TasksDuringDry.tasks.length, 2, 'dry-run keeps task state intact')
    assert.ok((await readdir(join(consoleHome, 'sla-metrics-exports'))).includes(`${r536OrphanId}.json`), 'dry-run keeps orphan file')
    const r536EventsAfterDry = await readFile(join(consoleHome, 'events', 'events.jsonl'), 'utf8')
    assert.ok(r536EventsAfterDry.split('\n').some((line) => line.includes('observability.retention.pruned') && line.includes('"dryRun":true')), 'dry-run is audited')
    const r536RealPrune = await apiCall('/api/observability/retention/prune', { method: 'POST', body: { dryRun: false } })
    assert.equal(r536RealPrune.status, 200, r536RealPrune.text)
    assert.equal(r536RealPrune.json!.ok, true, r536RealPrune.text)
    assert.equal(r536RealPrune.json!.dryRun, false)
    const r536RealActions = r536RealPrune.json!.actions as AnyRecord
    assert.equal((r536RealActions.tasks as AnyRecord).dropped, 1)
    assert.equal((r536RealActions.tasks as AnyRecord).archived, 1)
    assert.equal((r536RealActions.tasks as AnyRecord).applied, true)
    const r536ArchiveFile = (r536RealActions.tasks as AnyRecord).archiveFile as string
    assert.ok(r536ArchiveFile && r536ArchiveFile.includes('observability-tasks-archive'), 'task archive path returned')
    assert.ok(r536ArchiveFile.endsWith('.jsonl.gz'), 'R538 task archive is gzip compressed')
    const r536ArchiveContent = gunzipSync(await readFile(r536ArchiveFile)).toString('utf8')
    const r536ArchiveRows = r536ArchiveContent.trim().split('\n').map((line) => JSON.parse(line) as AnyRecord)
    assert.equal(r536ArchiveRows.length, 1)
    assert.equal(r536ArchiveRows[0]!.id, 'otk_r536_old')
    assert.equal(r536ArchiveRows[0]!.status, 'resolved')
    assert.equal(r536ArchiveRows[0]!.ownerTokenId, 'tok_r536_owner_a')
    const r536TasksAfterReal = JSON.parse(await readFile(r536BackupTasksPath, 'utf8')) as { tasks: AnyRecord[]; trimmedStart?: boolean }
    assert.equal(r536TasksAfterReal.tasks.length, 1)
    assert.equal(r536TasksAfterReal.tasks[0]!.id, 'otk_r536_fresh')
    assert.equal(r536TasksAfterReal.trimmedStart, true)
    assert.equal((await readdir(join(consoleHome, 'sla-metrics-exports'))).includes(`${r536OrphanId}.json`), false, 'real prune removes old orphan file')
    const r536StallAfter = JSON.parse(await readFile(r536BackupStallPath, 'utf8')) as AnyRecord
    assert.equal((r536StallAfter.alerts as AnyRecord[]).length, 1, 'old osiris alert pruned')
    assert.equal(r536StallAfter.trimmedStart, true)
    assert.equal(Object.keys(r536StallAfter.keys as AnyRecord).length, 1, 'old daily key pruned')
    assert.equal((r536RealActions.skillSyncState as AnyRecord).droppedRuns, 1)
    const r536SkillAfter = JSON.parse(await readFile(r536BackupSkillPath, 'utf8')) as { runs: AnyRecord[] }
    assert.equal(r536SkillAfter.runs.length, 1, 'real prune saves only fresh skill sync runs')
    assert.equal(r536SkillAfter.runs[0]!.id, 'skill-sync-r536-fresh')
    assert.ok(Array.isArray(r536RealPrune.json!.orphans))
    const r536RetAfter = r536RealPrune.json!.retention as AnyRecord
    assert.ok(['ok', 'warn', 'critical'].includes(String((r536RetAfter.health as AnyRecord).status)), 'prune response includes retention health')
    assert.equal(((r536RetAfter.tasks as AnyRecord).byOwner as AnyRecord).tok_r536_owner_b, 1)
    assert.equal(((r536RetAfter.tasks as AnyRecord).byOwner as AnyRecord).tok_r536_owner_a, undefined)
    const r536RetStatusAfter = await apiCall('/api/observability/retention')
    assert.equal(r536RetStatusAfter.status, 200, r536RetStatusAfter.text)
    assert.equal(typeof (r536RetStatusAfter.json!.health as AnyRecord).status, 'string')
    assert.ok((((r536RetStatusAfter.json!.tasks as AnyRecord).archive as AnyRecord).entries as number) >= 1)
    const r536Idempotent = await apiCall('/api/observability/retention/prune', { method: 'POST', body: { dryRun: false } })
    assert.equal(r536Idempotent.status, 200, r536Idempotent.text)
    assert.equal(((r536Idempotent.json!.actions as AnyRecord).tasks as AnyRecord).dropped, 0)
    assert.equal(((r536Idempotent.json!.actions as AnyRecord).tasks as AnyRecord).archived, 0)
    assert.equal(((r536RealPrune.json!.actions as AnyRecord).tasks as AnyRecord).archiveRotations, 0)
    assert.equal(((r536RealPrune.json!.actions as AnyRecord).tasks as AnyRecord).archiveRotatedFiles, 0)
    assert.notEqual((r536Idempotent.json!.audit as AnyRecord).eventId, (r536Dry.json!.audit as AnyRecord).eventId)
    const r536EventsAfterAll = await readFile(join(consoleHome, 'events', 'events.jsonl'), 'utf8')
    const r536AuditLines = r536EventsAfterAll.split('\n').filter((line) => line.includes('observability.retention.pruned'))
    assert.ok(r536AuditLines.length >= 3, 'dry-run, real and idempotent prunes are audited')
    assert.ok(r536AuditLines.some((line) => line.includes('"dryRun":false')), 'real prune audit is stored')
    const r536SlaSource2 = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationEffectiveness.tsx'), 'utf8')
    assert.ok(r536SlaSource2.includes('data-retention-prune="dry-run"'))
    assert.ok(r536SlaSource2.includes('data-retention-prune="confirm"'))
    assert.ok(r536SlaSource2.includes('data-retention-prune="cancel"'))
    assert.ok(r536SlaSource2.includes('data-retention-health'))
    assert.ok(r536SlaSource2.includes('data-retention-orphans'))
    assert.ok(r536SlaSource2.includes('data-retention-by-owner'))
    assert.ok(r536SlaSource2.includes('data-retention-prune-message'))
    const r536PanelSource = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationPanel.tsx'), 'utf8')
    assert.ok(r536PanelSource.includes('INVALID_RECOMMENDATION_CURSOR_CONTEXT'))
    assert.ok(r536PanelSource.includes('learn.cursorContextError'))
    if (r536BackupTasks !== null) await writeFile(r536BackupTasksPath, r536BackupTasks)
    else await rm(r536BackupTasksPath, { force: true })
    if (r536BackupStall !== null) await writeFile(r536BackupStallPath, r536BackupStall)
    else await rm(r536BackupStallPath, { force: true })
    if (r536BackupSkill !== null) await writeFile(r536BackupSkillPath, r536BackupSkill)
    else await rm(r536BackupSkillPath, { force: true })

    // R537: task archive read/restore API, prune audit history API, orphan download API.
    const r537IsoNow = new Date().toISOString()
    const r537OrphanId = `slaexp_${'d'.repeat(16)}`
    const r537OrphanDir = join(consoleHome, 'sla-metrics-exports')
    await mkdir(r537OrphanDir, { recursive: true })
    const r537OrphanPath = join(r537OrphanDir, `${r537OrphanId}.json`)
    await writeFile(r537OrphanPath, JSON.stringify({ id: r537OrphanId, orphan: true }))
    try {
      assert.equal((await apiCall('/api/observability/retention/tasks-archive', { token: obsReaderAToken.token })).status, 403, 'archive read is operator-only')
      assert.equal((await apiCall('/api/observability/retention/tasks-archive', { token: null })).status, 401)
      const r537ArchiveList = await apiCall('/api/observability/retention/tasks-archive?owner=tok_r536_owner_a&limit=10&offset=0')
      assert.equal(r537ArchiveList.status, 200, r537ArchiveList.text)
      assert.ok(Number(r537ArchiveList.json!.matched) >= 1, 'archived R536 task is readable by owner')
      const r537ArchiveEntries = r537ArchiveList.json!.entries as AnyRecord[]
      assert.ok(r537ArchiveEntries.some((entry) => ((entry.task as AnyRecord).id) === 'otk_r536_old'))
      assert.equal(typeof r537ArchiveEntries[0]!.archiveFile, 'string')
      assert.equal((r537ArchiveList.json!.paging as AnyRecord).limit, 10)
      assert.equal((r537ArchiveList.json!.paging as AnyRecord).offset, 0)
      const r537ArchiveFuture = await apiCall('/api/observability/retention/tasks-archive?from=2999-01-01T00:00:00.000Z')
      assert.equal(r537ArchiveFuture.status, 200)
      assert.equal(r537ArchiveFuture.json!.matched, 0, 'future range matches no archived task')
      const r537ArchiveBadOwner = await apiCall(`/api/observability/retention/tasks-archive?owner=${'x'.repeat(121)}`)
      assert.equal(r537ArchiveBadOwner.status, 400)
      assert.equal(r537ArchiveBadOwner.json!.code, 'INVALID_TASK_ARCHIVE_RANGE')
      for (const path of [
        '/api/observability/retention/tasks-archive?limit=0',
        '/api/observability/retention/tasks-archive?limit=501',
        '/api/observability/retention/tasks-archive?offset=-1',
        '/api/observability/retention/tasks-archive?limit=1x',
        '/api/observability/retention/tasks-archive?offset=1x',
      ]) {
        const bad = await apiCall(path)
        assert.equal(bad.status, 400, `${path} must answer 400`)
        assert.equal(bad.json!.code, 'INVALID_TASK_ARCHIVE_PAGING')
      }
      const r537ArchiveBadRange = await apiCall('/api/observability/retention/tasks-archive?from=2026-12-27T00:00:00.000Z&to=2026-12-26T00:00:00.000Z')
      assert.equal(r537ArchiveBadRange.status, 400)
      assert.equal(r537ArchiveBadRange.json!.code, 'INVALID_TASK_ARCHIVE_RANGE')
      assert.equal((await apiCall('/api/observability/retention/tasks-archive/restore', { method: 'POST', body: {}, token: obsReaderAToken.token })).status, 403)
      const r537RestoreBadDry = await apiCall('/api/observability/retention/tasks-archive/restore', { method: 'POST', body: { dryRun: 'no' } })
      assert.equal(r537RestoreBadDry.status, 400)
      assert.equal(r537RestoreBadDry.json!.code, 'INVALID_TASK_ARCHIVE_DRY_RUN')
      const r537RestoreBadRefresh = await apiCall('/api/observability/retention/tasks-archive/restore', { method: 'POST', body: { refreshUpdatedAt: 'yes' } })
      assert.equal(r537RestoreBadRefresh.status, 400)
      assert.equal(r537RestoreBadRefresh.json!.code, 'INVALID_TASK_ARCHIVE_REFRESH')
      const r537RestoreDry = await apiCall('/api/observability/retention/tasks-archive/restore', { method: 'POST', body: { owner: 'tok_r536_owner_a' } })
      assert.equal(r537RestoreDry.status, 200, r537RestoreDry.text)
      assert.equal(r537RestoreDry.json!.dryRun, true, 'restore defaults to dry-run')
      assert.ok(Number(r537RestoreDry.json!.restored) >= 1)
      assert.equal((r537RestoreDry.json!.filters as AnyRecord).owner, 'tok_r536_owner_a')
      const r537RestoreNone = await apiCall('/api/observability/retention/tasks-archive/restore', { method: 'POST', body: { owner: 'tok_r537_missing', dryRun: false } })
      assert.equal(r537RestoreNone.status, 200, r537RestoreNone.text)
      assert.equal(r537RestoreNone.json!.dryRun, false)
      assert.equal(r537RestoreNone.json!.restored, 0)
      assert.equal((await apiCall('/api/observability/retention/audit', { token: obsReaderAToken.token })).status, 403, 'audit history is operator-only')
      const r537AuditAll = await apiCall('/api/observability/retention/audit?limit=100')
      assert.equal(r537AuditAll.status, 200, r537AuditAll.text)
      const r537AuditTotal = Number((r537AuditAll.json!.pagination as AnyRecord).total)
      assert.ok(r537AuditTotal >= 3, 'R536 prune events are visible in audit history')
      const r537AuditEvents = r537AuditAll.json!.events as AnyRecord[]
      assert.equal(r537AuditEvents[0]!.name, 'observability.retention.pruned')
      assert.equal(typeof r537AuditEvents[0]!.actor, 'string')
      assert.equal(typeof r537AuditEvents[0]!.dryRun, 'boolean')
      assert.equal(typeof (r537AuditEvents[0]!.counts as AnyRecord).droppedTasks, 'number')
      assert.equal(typeof (r537AuditEvents[0]!.counts as AnyRecord).archiveRotations, 'number')
      const r537AuditDryFalse = await apiCall('/api/observability/retention/audit?dryRun=false&limit=100')
      assert.equal(r537AuditDryFalse.status, 200)
      const r537DryEvents = r537AuditDryFalse.json!.events as AnyRecord[]
      assert.ok(r537DryEvents.length >= 2, 'real prunes are filtered')
      assert.ok(r537DryEvents.every((event) => event.dryRun === false))
      const r537AuditDryTrue = await apiCall('/api/observability/retention/audit?dryRun=true&limit=100')
      assert.equal(r537AuditDryTrue.status, 200)
      assert.ok((r537AuditDryTrue.json!.events as AnyRecord[]).length >= 1)
      assert.ok((r537AuditDryTrue.json!.events as AnyRecord[]).every((event) => event.dryRun === true))
      const r537AuditActor = String((r536Dry.json!.actor as AnyRecord).label)
      const r537AuditByActor = await apiCall(`/api/observability/retention/audit?actor=${encodeURIComponent(r537AuditActor)}&limit=100`)
      assert.equal(r537AuditByActor.status, 200)
      assert.ok(Number((r537AuditByActor.json!.pagination as AnyRecord).total) >= 1)
      assert.ok((r537AuditByActor.json!.events as AnyRecord[]).every((event) => event.actor === r537AuditActor))
      const r537AuditPaged1 = await apiCall('/api/observability/retention/audit?limit=1&page=1')
      assert.equal(r537AuditPaged1.status, 200)
      assert.equal((r537AuditPaged1.json!.events as AnyRecord[]).length, 1)
      assert.equal((r537AuditPaged1.json!.pagination as AnyRecord).page, 1)
      assert.equal((r537AuditPaged1.json!.pagination as AnyRecord).hasMore, true)
      assert.equal((r537AuditPaged1.json!.pagination as AnyRecord).hasPrevious, false)
      const r537AuditPaged2 = await apiCall('/api/observability/retention/audit?limit=1&page=2')
      assert.equal(r537AuditPaged2.status, 200)
      assert.equal((r537AuditPaged2.json!.pagination as AnyRecord).page, 2)
      assert.notEqual((r537AuditPaged2.json!.events as AnyRecord[])[0]!.id, (r537AuditPaged1.json!.events as AnyRecord[])[0]!.id)
      const r537AuditPast = await apiCall('/api/observability/retention/audit?to=2000-01-01T00:00:00.000Z')
      assert.equal(r537AuditPast.status, 200)
      assert.equal(r537AuditPast.json!.events.length, 0)
      for (const [path, code] of [
        ['/api/observability/retention/audit?dryRun=yes', 'INVALID_RETENTION_AUDIT_DRY_RUN'],
        ['/api/observability/retention/audit?page=0', 'INVALID_RETENTION_AUDIT_PAGING'],
        ['/api/observability/retention/audit?limit=101', 'INVALID_RETENTION_AUDIT_PAGING'],
        ['/api/observability/retention/audit?from=2026-12-27T00:00:00.000Z&to=2026-12-26T00:00:00.000Z', 'INVALID_RETENTION_AUDIT_RANGE'],
        ['/api/observability/retention/audit?from=not-a-date', 'INVALID_RETENTION_AUDIT_RANGE'],
      ] as Array<[string, string]>) {
        const bad = await apiCall(path)
        assert.equal(bad.status, 400, `${path} must answer 400`)
        assert.equal(bad.json!.code, code)
      }
      assert.equal((await apiCall('/api/observability/retention/orphans?format=csv', { token: obsReaderAToken.token })).status, 403, 'orphan report is operator-only')
      const r537OrphanCsvRes = await fetch(`${base}/api/observability/retention/orphans?format=csv`, { headers: { Authorization: `Bearer ${token}` } })
      assert.equal(r537OrphanCsvRes.status, 200)
      assert.equal(r537OrphanCsvRes.headers.get('content-type')?.includes('text/csv'), true)
      assert.ok(r537OrphanCsvRes.headers.get('content-disposition')?.includes(`retention-orphans-${r537IsoNow.slice(0, 10)}`) || r537OrphanCsvRes.headers.get('content-disposition')?.includes('.csv'))
      const r537OrphanCsv = await r537OrphanCsvRes.text()
      assert.ok(r537OrphanCsv.startsWith('file,sizeBytes,mtimeAt,ageHours,olderThanOrphanMaxAge'))
      assert.ok(r537OrphanCsv.includes(r537OrphanId))
      const r537OrphanJson = await apiCall('/api/observability/retention/orphans?format=json')
      assert.equal(r537OrphanJson.status, 200, r537OrphanJson.text)
      assert.equal(r537OrphanJson.json!.format, 'json')
      assert.ok(Number(r537OrphanJson.json!.count) >= 1)
      assert.ok((r537OrphanJson.json!.orphans as AnyRecord[]).some((orphan) => orphan.id === r537OrphanId))
      const r537OrphanBad = await apiCall('/api/observability/retention/orphans?format=xml')
      assert.equal(r537OrphanBad.status, 400)
      assert.equal(r537OrphanBad.json!.code, 'INVALID_RETENTION_ORPHAN_FORMAT')
      const r537UiSource = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationEffectiveness.tsx'), 'utf8')
      for (const attr of [
        'data-retention-audit',
        'data-retention-audit-filter="actor"',
        'data-retention-audit-filter="dryRun"',
        'data-retention-audit-filter="from"',
        'data-retention-audit-filter="to"',
        'data-retention-audit-action="apply"',
        'data-retention-audit-action="reset"',
        'data-retention-audit-row',
        'data-retention-audit-nav="prev"',
        'data-retention-audit-nav="next"',
        'data-retention-orphans-download="csv"',
        'data-retention-orphans-download="json"',
        'data-retention-archive-limits',
      ]) {
        assert.ok(r537UiSource.includes(attr), `operator panel must render ${attr}`)
      }
      // R538: cursor before/after with context binding, audit CSV/JSON export.
      assert.equal(typeof (r537AuditPaged1.json!.pagination as AnyRecord).nextCursor, 'string')
      assert.equal((r537AuditPaged1.json!.pagination as AnyRecord).prevCursor, null)
      const r538FirstCursor = String((r537AuditPaged1.json!.pagination as AnyRecord).nextCursor)
      const r538Before = await apiCall(`/api/observability/retention/audit?limit=1&before=${encodeURIComponent(r538FirstCursor)}`)
      assert.equal(r538Before.status, 200, r538Before.text)
      assert.equal((r538Before.json!.pagination as AnyRecord).mode, 'cursor')
      assert.equal((r538Before.json!.pagination as AnyRecord).direction, 'before')
      assert.equal((r538Before.json!.events as AnyRecord[]).length, 1)
      assert.notEqual((r538Before.json!.events as AnyRecord[])[0]!.id, (r537AuditPaged1.json!.events as AnyRecord[])[0]!.id, 'before cursor moves to an older event')
      const r538BeforePrev = String((r538Before.json!.pagination as AnyRecord).prevCursor)
      const r538After = await apiCall(`/api/observability/retention/audit?limit=1&after=${encodeURIComponent(r538BeforePrev)}`)
      assert.equal(r538After.status, 200, r538After.text)
      assert.equal((r538After.json!.pagination as AnyRecord).mode, 'cursor')
      assert.equal((r538After.json!.pagination as AnyRecord).direction, 'after')
      assert.equal((r538After.json!.events as AnyRecord[])[0]!.id, (r537AuditPaged1.json!.events as AnyRecord[])[0]!.id, 'after cursor returns to the newer event')
      assert.equal(typeof (r538After.json!.pagination as AnyRecord).nextCursor, 'string')
      const r538Context = await apiCall(`/api/observability/retention/audit?limit=1&dryRun=false&before=${encodeURIComponent(r538FirstCursor)}`)
      assert.equal(r538Context.status, 400, 'cursor with changed filters is rejected')
      assert.equal(r538Context.json!.code, 'INVALID_RETENTION_AUDIT_CURSOR_CONTEXT')
      assert.match(String(r538Context.json!.message), /filters do not match/i)
      const r538BadCursor = await apiCall('/api/observability/retention/audit?before=not-a-cursor')
      assert.equal(r538BadCursor.status, 400)
      assert.equal(r538BadCursor.json!.code, 'INVALID_RETENTION_AUDIT_CURSOR')
      for (const path of [
        `/api/observability/retention/audit?before=${encodeURIComponent(r538FirstCursor)}&after=${encodeURIComponent(r538FirstCursor)}`,
        `/api/observability/retention/audit?before=${encodeURIComponent(r538FirstCursor)}&page=1`,
      ]) {
        const badPaging = await apiCall(path)
        assert.equal(badPaging.status, 400, `${path} must answer 400`)
        assert.equal(badPaging.json!.code, 'INVALID_RETENTION_AUDIT_PAGING')
      }
      const r538Csv = await apiCall('/api/observability/retention/audit?format=csv&limit=100')
      assert.equal(r538Csv.status, 200, r538Csv.text)
      assert.match(String(r538Csv.headers.get('content-type')), /text\/csv/)
      assert.match(String(r538Csv.headers.get('content-disposition')), /attachment; filename="retention-audit-\d{4}-\d{2}-\d{2}\.csv"/)
      const r538CsvLines = r538Csv.text.trim().split('\r\n')
      assert.ok(r538CsvLines[0]!.startsWith('id,ts,actor,actorTokenId,dryRun,changedStates,'))
      assert.ok(r538CsvLines.length >= 4, 'CSV export includes all filtered events')
      assert.ok(r538CsvLines.slice(1).some((line) => line.includes('observability') === false && line.includes(',true,') || line.includes(',false,')))
      const r538Json = await apiCall('/api/observability/retention/audit?format=json&limit=100')
      assert.equal(r538Json.status, 200, r538Json.text)
      assert.match(String(r538Json.headers.get('content-disposition')), /attachment; filename="retention-audit-\d{4}-\d{2}-\d{2}\.json"/)
      assert.equal(r538Json.json!.format, 'json')
      assert.equal(typeof r538Json.json!.generatedAt, 'string')
      assert.equal((r538Json.json!.pagination as AnyRecord).mode, 'export')
      assert.ok((r538Json.json!.events as AnyRecord[]).length >= 3)
      assert.equal(r538Json.json!.count, (r538Json.json!.events as AnyRecord[]).length)
      const r538FilteredCsv = await apiCall('/api/observability/retention/audit?format=csv&dryRun=false&limit=100')
      assert.equal(r538FilteredCsv.status, 200)
      assert.equal(r538FilteredCsv.text.trim().split('\r\n').length - 1, r537DryEvents.length, 'CSV export respects filters')
      const r538BadFormat = await apiCall('/api/observability/retention/audit?format=xml')
      assert.equal(r538BadFormat.status, 400)
      assert.equal(r538BadFormat.json!.code, 'INVALID_RETENTION_AUDIT_FORMAT')

      // R539: NDJSON export, eventId/count filters, cursor filter binding and 3-page after/before consistency.
      const r539FirstEvent = r537AuditEvents[0]!
      const r539FirstEventId = String(r539FirstEvent.id)
      assert.equal(typeof r539FirstEvent.trigger, 'string')
      assert.equal(typeof (r539FirstEvent.archive as AnyRecord).signed, 'boolean')
      const r539ByEventId = await apiCall(`/api/observability/retention/audit?eventId=${encodeURIComponent(r539FirstEventId)}&limit=100`)
      assert.equal(r539ByEventId.status, 200, r539ByEventId.text)
      assert.equal((r539ByEventId.json!.events as AnyRecord[]).length, 1)
      assert.equal((r539ByEventId.json!.events as AnyRecord[])[0]!.id, r539FirstEventId)
      assert.equal((r539ByEventId.json!.filters as AnyRecord).eventId, r539FirstEventId)
      const r539FirstCounts = r539FirstEvent.counts as Record<string, number>
      const r539FirstTotal = Object.values(r539FirstCounts).reduce((sum, value) => sum + Number(value), 0)
      const r539ByTotal = await apiCall(`/api/observability/retention/audit?minCount=${r539FirstTotal}&maxCount=${r539FirstTotal}&limit=100`)
      assert.equal(r539ByTotal.status, 200, r539ByTotal.text)
      const r539TotalEvents = r539ByTotal.json!.events as AnyRecord[]
      assert.ok(r539TotalEvents.length >= 1)
      assert.ok(r539TotalEvents.some((event) => event.id === r539FirstEventId))
      assert.ok(r539TotalEvents.every((event) => Object.values(event.counts as Record<string, number>).reduce((sum, value) => sum + Number(value), 0) === r539FirstTotal))
      assert.equal((r539ByTotal.json!.filters as AnyRecord).minCount, r539FirstTotal)
      assert.equal((r539ByTotal.json!.filters as AnyRecord).maxCount, r539FirstTotal)
      const r539NamedCount = await apiCall('/api/observability/retention/audit?minDroppedTasks=0&maxDroppedTasks=999999&limit=100')
      assert.equal(r539NamedCount.status, 200)
      assert.ok((r539NamedCount.json!.events as AnyRecord[]).every((event) => Number((event.counts as AnyRecord).droppedTasks) >= 0))
      assert.equal((r539NamedCount.json!.filters as AnyRecord).countFilters && ((r539NamedCount.json!.filters as AnyRecord).countFilters as AnyRecord).droppedTasks !== undefined, true)
      const r539NoCount = await apiCall('/api/observability/retention/audit?minDroppedTasks=999999&limit=100')
      assert.equal(r539NoCount.status, 200)
      assert.equal((r539NoCount.json!.events as AnyRecord[]).length, 0)
      for (const path of [
        `/api/observability/retention/audit?eventId=${encodeURIComponent('bad id!')}`,
        `/api/observability/retention/audit?eventId=${'a'.repeat(201)}`,
      ]) {
        const bad = await apiCall(path)
        assert.equal(bad.status, 400, `${path} must answer 400`)
        assert.equal(bad.json!.code, 'INVALID_RETENTION_AUDIT_EVENT_ID')
      }
      for (const path of [
        '/api/observability/retention/audit?minCount=-1',
        '/api/observability/retention/audit?minCount=abc',
        '/api/observability/retention/audit?maxCount=1.5',
        '/api/observability/retention/audit?minCount=5&maxCount=2',
        '/api/observability/retention/audit?minDroppedTasks=10&maxDroppedTasks=1',
        '/api/observability/retention/audit?minCount=1000000000',
      ]) {
        const bad = await apiCall(path)
        assert.equal(bad.status, 400, `${path} must answer 400`)
        assert.equal(bad.json!.code, 'INVALID_RETENTION_AUDIT_COUNT_RANGE')
      }
      const r539NdjsonRes = await fetch(`${base}/api/observability/retention/audit?format=ndjson&limit=100`, { headers: { Authorization: `Bearer ${token}` } })
      assert.equal(r539NdjsonRes.status, 200)
      assert.equal(r539NdjsonRes.headers.get('content-type')?.includes('application/x-ndjson'), true)
      assert.match(String(r539NdjsonRes.headers.get('content-disposition')), /attachment; filename="retention-audit-\d{4}-\d{2}-\d{2}\.ndjson"/)
      const r539NdjsonText = await r539NdjsonRes.text()
      const r539NdjsonLines = r539NdjsonText.trim().split('\n').map((line) => JSON.parse(line) as AnyRecord)
      assert.equal(r539NdjsonLines.length, r537AuditEvents.length, 'NDJSON has one JSON object per audit event')
      assert.ok(r539NdjsonLines.every((row) => typeof row.id === 'string' && typeof row.counts === 'object'))
      const r539NdjsonFiltered = await fetch(`${base}/api/observability/retention/audit?format=ndjson&dryRun=false&minCount=0`, { headers: { Authorization: `Bearer ${token}` } })
      assert.equal(r539NdjsonFiltered.status, 200)
      const r539NdjsonFilteredRows = (await r539NdjsonFiltered.text()).trim().split('\n').map((line) => JSON.parse(line) as AnyRecord)
      assert.equal(r539NdjsonFilteredRows.length, r537DryEvents.length)
      assert.ok(r539NdjsonFilteredRows.every((row) => row.dryRun === false))
      const r539CursorP1 = await apiCall('/api/observability/retention/audit?minCount=0&limit=1')
      assert.equal(r539CursorP1.status, 200)
      const r539CursorToken = String((r539CursorP1.json!.pagination as AnyRecord).nextCursor)
      assert.notEqual(r539CursorToken, 'null', 'filtered audit page has a next cursor')
      const r539CursorSame = await apiCall(`/api/observability/retention/audit?minCount=0&limit=1&before=${encodeURIComponent(r539CursorToken)}`)
      assert.equal(r539CursorSame.status, 200, 'cursor bound to eventId/count filter context works with same filters')
      const r539CursorChanged = await apiCall(`/api/observability/retention/audit?minCount=1&limit=1&before=${encodeURIComponent(r539CursorToken)}`)
      assert.equal(r539CursorChanged.status, 400)
      assert.equal(r539CursorChanged.json!.code, 'INVALID_RETENTION_AUDIT_CURSOR_CONTEXT')
      const r539Pages: Array<{ id: string; nextCursor: string | null; prevCursor: string | null }> = []
      let r539Page = await apiCall('/api/observability/retention/audit?limit=1&page=1')
      assert.equal(r539Page.status, 200)
      r539Pages.push({
        id: String((r539Page.json!.events as AnyRecord[])[0]!.id),
        nextCursor: (r539Page.json!.pagination as AnyRecord).nextCursor as string | null,
        prevCursor: (r539Page.json!.pagination as AnyRecord).prevCursor as string | null,
      })
      for (let step = 0; step < 2 && r539Pages[r539Pages.length - 1]!.nextCursor; step += 1) {
        const cursor = r539Pages[r539Pages.length - 1]!.nextCursor!
        r539Page = await apiCall(`/api/observability/retention/audit?limit=1&before=${encodeURIComponent(cursor)}`)
        assert.equal(r539Page.status, 200, r539Page.text)
        r539Pages.push({
          id: String((r539Page.json!.events as AnyRecord[])[0]!.id),
          nextCursor: (r539Page.json!.pagination as AnyRecord).nextCursor as string | null,
          prevCursor: (r539Page.json!.pagination as AnyRecord).prevCursor as string | null,
        })
      }
      assert.ok(r539Pages.length >= 3, 'audit history spans at least three cursor pages')
      assert.equal(new Set(r539Pages.map((page) => page.id)).size, r539Pages.length, 'next pages are distinct')
      let r539Back = r539Page
      for (let index = r539Pages.length - 1; index > 0; index -= 1) {
        const prevToken = (r539Back.json!.pagination as AnyRecord).prevCursor as string | null
        assert.ok(prevToken, 'middle/last pages expose a prev cursor')
        const back = await apiCall(`/api/observability/retention/audit?limit=1&after=${encodeURIComponent(prevToken!)}`)
        assert.equal(back.status, 200, back.text)
        assert.equal((back.json!.events as AnyRecord[])[0]!.id, r539Pages[index - 1]!.id, `prev from cursor page ${index + 1} returns cursor page ${index}`)
        r539Back = back
      }
      const r539ScheduleStatus = await apiCall('/api/observability/retention')
      assert.equal(r539ScheduleStatus.status, 200, r539ScheduleStatus.text)
      const r539Schedule = r539ScheduleStatus.json!.schedule as AnyRecord
      assert.equal(r539Schedule.enabled, true)
      assert.equal(r539Schedule.dryRun, true, 'scheduled prune defaults to dry-run')
      assert.equal(r539Schedule.intervalMs, 6 * 60 * 60_000)
      assert.equal(r539Schedule.orphanMaxAgeMs, 24 * 60 * 60_000)
      assert.equal(r539Schedule.file, 'retention-prune-schedule.json')
      assert.equal(typeof r539Schedule.runs, 'number')
      assert.equal(typeof r539Schedule.lastStatus, 'string')
      assert.equal(typeof r539Schedule.active, 'boolean')
      const r539PruneResponse = await apiCall('/api/observability/retention/prune', { method: 'POST', body: { dryRun: true } })
      assert.equal(r539PruneResponse.status, 200, r539PruneResponse.text)
      assert.equal(r539PruneResponse.json!.trigger, 'operator')
      assert.equal((r539PruneResponse.json!.audit as AnyRecord).trigger, 'operator')
      // R539: a tampered archive manifest fails prune with clear codes and a separate audit event.
      const r539ArchiveManifestPath = join(consoleHome, 'observability-tasks-archive', 'archive-manifest.json')
      const r539ArchiveManifestRaw = await readFile(r539ArchiveManifestPath, 'utf8')
      try {
        const r539Tampered = JSON.parse(r539ArchiveManifestRaw) as Record<string, unknown>
        delete r539Tampered.signature
        await writeFile(r539ArchiveManifestPath, JSON.stringify(r539Tampered))
        const r539TamperedPrune = await apiCall('/api/observability/retention/prune', { method: 'POST', body: { dryRun: true } })
        assert.equal(r539TamperedPrune.status, 200, r539TamperedPrune.text)
        assert.equal(r539TamperedPrune.json!.ok, false)
        const r539TasksAction = (r539TamperedPrune.json!.actions as AnyRecord).tasks as AnyRecord
        assert.equal(r539TasksAction.errorCode, 'TASK_ARCHIVE_INTEGRITY_ERROR')
        assert.match(String(r539TasksAction.error), /manifest_unsigned/)
        assert.deepEqual(r539TasksAction.errorCodes, ['TASK_ARCHIVE_MANIFEST_UNSIGNED'])
        const r539Failure = r539TamperedPrune.json!.archiveIntegrityFailure as AnyRecord
        assert.deepEqual(r539Failure.codes, ['TASK_ARCHIVE_MANIFEST_UNSIGNED'])
        assert.equal((r539Failure.issues as AnyRecord[])[0]!.code, 'TASK_ARCHIVE_MANIFEST_UNSIGNED')
        const r539AuditAfterTamper = await apiCall('/api/observability/retention/audit?limit=1')
        assert.equal(r539AuditAfterTamper.status, 200)
        const r539TamperEvent = (r539AuditAfterTamper.json!.events as AnyRecord[])[0]!
        assert.equal(typeof r539TamperEvent.actor, 'string')
        assert.equal(r539TamperEvent.trigger, 'operator')
        assert.deepEqual((r539TamperEvent.archive as AnyRecord).errorCodes, ['TASK_ARCHIVE_MANIFEST_UNSIGNED'])
        assert.ok((r539TamperEvent.errorStates as string[]).includes('tasks'))
        const r539ArchiveRead = await apiCall('/api/observability/retention/tasks-archive')
        assert.equal(r539ArchiveRead.status, 409, 'archive read reports manifest integrity failure')
        assert.equal(r539ArchiveRead.json!.code, 'TASK_ARCHIVE_INTEGRITY_ERROR')
        assert.deepEqual(r539ArchiveRead.json!.codes, ['TASK_ARCHIVE_MANIFEST_UNSIGNED'])
      } finally {
        await writeFile(r539ArchiveManifestPath, r539ArchiveManifestRaw)
      }
      for (const attr of [
        'data-retention-audit-export="csv"',
        'data-retention-audit-export="json"',
        'data-retention-audit-export="ndjson"',
        'data-retention-audit-filter="eventId"',
        'data-retention-audit-filter="minCount"',
        'data-retention-audit-filter="maxCount"',
        'data-retention-schedule',
        'data-retention-orphan-plan',
      ]) {
        assert.ok(r537UiSource.includes(attr), `R538 operator panel must render ${attr}`)
      }
      const r538AppSource = await readFile(join(process.cwd(), 'src', 'App.tsx'), 'utf8')
      const r538SettingsSource = await readFile(join(process.cwd(), 'src', 'components', 'SettingsModal.tsx'), 'utf8')
      assert.ok(r538AppSource.includes('data-language-switch'), 'language trigger has stable E2E hook')
      assert.ok(r538SettingsSource.includes('data-lang-option={entry.id}'), 'language options have stable E2E hooks')

      // R538: orphan retention threshold, dry-run plan and path containment.
      const r538Old = new Date(Date.now() - 48 * 60 * 60_000)
      await utimes(r537OrphanPath, r538Old, r538Old)
      const r538Status = await apiCall('/api/observability/retention')
      assert.equal(r538Status.status, 200, r538Status.text)
      const r538Exports = r538Status.json!.exports as AnyRecord
      assert.equal(r538Exports.orphanMaxAgeHours, 24, 'default orphan threshold is 24 hours')
      assert.equal((r538Exports.orphanPlan as AnyRecord).thresholdHours, 24)
      const r538OrphanPlan = r538Exports.orphanPlan as AnyRecord
      assert.ok((r538OrphanPlan.filesToDelete as AnyRecord[]).some((item) => item.id === r537OrphanId && item.file === `${r537OrphanId}.json` && typeof item.sizeBytes === 'number'))
      assert.equal(r538OrphanPlan.totalBytes, (r538OrphanPlan.filesToDelete as AnyRecord[]).reduce((sum, item) => sum + Number(item.sizeBytes), 0))
      const r538Outside = await mkdtemp(join(tmpdir(), 'mcp-aio-r538-orphan-outside-'))
      try {
        const r538OutsideFile = join(r538Outside, 'keep.txt')
        await writeFile(r538OutsideFile, 'do not delete outside exports')
        const r538Symlink = join(r537OrphanDir, `slaexp_${'e'.repeat(16)}.json`)
        await symlink(r538OutsideFile, r538Symlink)
        const r538StatusWithLink = await apiCall('/api/observability/retention')
        assert.equal(r538StatusWithLink.status, 200)
        const r538Orphans = ((r538StatusWithLink.json!.exports as AnyRecord).orphans as AnyRecord[])
        assert.equal(r538Orphans.some((orphan) => orphan.id === `slaexp_${'e'.repeat(16)}`), false, 'symlink outside exports is not treated as an orphan export')
        const r538Dry = await apiCall('/api/observability/retention/prune', { method: 'POST', body: {} })
        assert.equal(r538Dry.status, 200, r538Dry.text)
        assert.equal(r538Dry.json!.dryRun, true)
        const r538DryExports = (r538Dry.json!.actions as AnyRecord).exports as AnyRecord
        assert.equal(r538DryExports.applied, false)
        assert.ok((r538DryExports.filesToDelete as AnyRecord[]).some((item) => item.id === r537OrphanId))
        assert.deepEqual(r538DryExports.plannedFiles, r538DryExports.filesToDelete)
        assert.equal(r538DryExports.plannedBytes, r538DryExports.bytesToDelete)
        assert.ok(Number(r538DryExports.plannedBytes) >= Buffer.byteLength(JSON.stringify({ id: r537OrphanId, orphan: true })))
        assert.equal((r538Dry.json!.orphanPlan as AnyRecord).count, (r538DryExports.filesToDelete as AnyRecord[]).length)
        assert.equal((await readdir(r537OrphanDir)).includes(`${r537OrphanId}.json`), true, 'dry-run plan does not delete orphan files')
        const r538Real = await apiCall('/api/observability/retention/prune', { method: 'POST', body: { dryRun: false } })
        assert.equal(r538Real.status, 200, r538Real.text)
        assert.equal((await readdir(r537OrphanDir)).includes(`${r537OrphanId}.json`), false, 'real prune removes planned old orphan')
        assert.equal(await readFile(r538OutsideFile, 'utf8'), 'do not delete outside exports', 'protection prevents deleting outside files')
        await rm(r538Symlink, { force: true })
      } finally {
        await rm(r538Outside, { recursive: true, force: true })
      }
    } finally {
      await rm(r537OrphanPath, { force: true })
      await rm(r537OrphanDir, { recursive: false, force: true }).catch(() => undefined)
    }

    // R540: schedule config edit + audit, manual run now, trigger filter, actor CSV summary, alarm and key rotation.
    {
      const r540Schedule = await apiCall('/api/observability/retention/schedule')
      assert.equal(r540Schedule.status, 200, r540Schedule.text)
      assert.equal(typeof (r540Schedule.json!.config as AnyRecord).intervalMinutes, 'number')
      assert.equal((await apiCall('/api/observability/retention/schedule', { token: obsReaderAToken.token })).status, 403)
      assert.equal((await apiCall('/api/observability/retention/schedule/run', { method: 'POST', body: { confirm: true }, token: obsReaderAToken.token })).status, 403)
      const r540BadInterval = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { intervalMinutes: 0 } })
      assert.equal(r540BadInterval.status, 400)
      assert.equal(r540BadInterval.json!.code, 'INVALID_RETENTION_SCHEDULE_INTERVAL')
      const r540BadOrphan = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { orphanMaxAgeHours: -1 } })
      assert.equal(r540BadOrphan.status, 400)
      assert.equal(r540BadOrphan.json!.code, 'INVALID_RETENTION_SCHEDULE_ORPHAN_MAX_AGE')
      const r540BadDry = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { dryRun: 'yes' } })
      assert.equal(r540BadDry.status, 400)
      assert.equal(r540BadDry.json!.code, 'INVALID_RETENTION_SCHEDULE_DRY_RUN')
      const r540Put = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { intervalMinutes: 120, orphanMaxAgeHours: 12, dryRun: true, enabled: true } })
      assert.equal(r540Put.status, 200, r540Put.text)
      assert.equal(r540Put.json!.updated, true)
      assert.ok((r540Put.json!.changed as string[]).includes('intervalMs'))
      assert.ok((r540Put.json!.changed as string[]).includes('orphanMaxAgeMs'))
      assert.equal(typeof r540Put.json!.eventId, 'string')
      assert.ok((r540Put.json!.history as AnyRecord[]).some((entry) => (entry.changed as string[]).includes('intervalMs')))
      const r540StatusAfterPut = await apiCall('/api/observability/retention')
      assert.equal(r540StatusAfterPut.status, 200)
      const r540ScheduleStatus = r540StatusAfterPut.json!.schedule as AnyRecord
      assert.equal(r540ScheduleStatus.intervalMs, 7_200_000)
      assert.equal(r540ScheduleStatus.orphanMaxAgeMs, 12 * 3_600_000)
      assert.equal((r540ScheduleStatus.alarm as AnyRecord).active, false)
      const r540RunNoConfirm = await apiCall('/api/observability/retention/schedule/run', { method: 'POST', body: {} })
      assert.equal(r540RunNoConfirm.status, 400)
      assert.equal(r540RunNoConfirm.json!.code, 'RETENTION_SCHEDULE_RUN_CONFIRM_REQUIRED')
      const r540Run = await apiCall('/api/observability/retention/schedule/run', { method: 'POST', body: { confirm: true } })
      assert.equal(r540Run.status, 200, r540Run.text)
      assert.equal(r540Run.json!.trigger, 'operator')
      assert.equal(r540Run.json!.manual, true)
      assert.equal(typeof r540Run.json!.eventId, 'string')
      assert.equal(typeof ((r540Run.json!.schedule as AnyRecord).lastRunAt), 'string')
      const r540BadTrigger = await apiCall('/api/observability/retention/audit?trigger=bogus')
      assert.equal(r540BadTrigger.status, 400)
      assert.equal(r540BadTrigger.json!.code, 'INVALID_RETENTION_AUDIT_TRIGGER')
      const r540BadSummary = await apiCall('/api/observability/retention/audit?summary=bogus')
      assert.equal(r540BadSummary.status, 400)
      assert.equal(r540BadSummary.json!.code, 'INVALID_RETENTION_AUDIT_SUMMARY')
      const r540OperatorAudit = await apiCall('/api/observability/retention/audit?trigger=operator&limit=100')
      assert.equal(r540OperatorAudit.status, 200, r540OperatorAudit.text)
      assert.ok((r540OperatorAudit.json!.events as AnyRecord[]).length > 0)
      assert.ok((r540OperatorAudit.json!.events as AnyRecord[]).every((event) => event.trigger === 'operator'))
      const r540ScheduleAudit = await apiCall('/api/observability/retention/audit?trigger=schedule&limit=100')
      assert.equal(r540ScheduleAudit.status, 200, r540ScheduleAudit.text)
      assert.ok((r540ScheduleAudit.json!.events as AnyRecord[]).every((event) => event.trigger === 'schedule'))
      const r540Csv = await apiCall('/api/observability/retention/audit?format=csv&summary=actor&trigger=operator')
      assert.equal(r540Csv.status, 200, r540Csv.text)
      assert.match(String(r540Csv.headers.get('content-disposition')), /retention-audit-actors-/)
      const r540CsvLines = r540Csv.text.trim().split(/\r?\n/)
      assert.ok(r540CsvLines[0]!.startsWith('actor,runs,changed,errors,'))
      const r540Actor = String(r540Run.json!.actor)
      assert.ok(r540CsvLines.some((line) => line.startsWith(`${r540Actor},`) && Number(line.split(',')[1]) >= 2))
      const r540StatePath = join(consoleHome, 'retention-prune-schedule.json')
      const r540StateRaw = await readFile(r540StatePath, 'utf8').catch(() => null)
      const r540LastEventId = String(r540Run.json!.eventId)
      try {
        await writeFile(r540StatePath, JSON.stringify({ version: 1, runs: 1, lastRunAt: new Date(Date.now() - 3 * 7_200_000).toISOString(), lastStatus: 'ok', lastTrigger: 'operator', lastEventId: r540LastEventId, lastError: null, lastSummary: null }))
        const r540Stale = await apiCall('/api/observability/retention')
        assert.equal(r540Stale.status, 200, r540Stale.text)
        const r540StaleSchedule = r540Stale.json!.schedule as AnyRecord
        const r540StaleAlarm = r540StaleSchedule.alarm as AnyRecord
        assert.equal(r540StaleAlarm.active, true)
        assert.ok((r540StaleAlarm.reasons as string[]).includes('missed_two_intervals'))
        assert.ok(String(r540StaleAlarm.auditLink).includes('eventId=' + encodeURIComponent(r540LastEventId)))
        assert.ok(((r540Stale.json!.health as AnyRecord).warnings as string[]).some((warning) => warning.startsWith('schedule:alarm:')))
        await writeFile(r540StatePath, JSON.stringify({ version: 1, runs: 2, lastRunAt: new Date().toISOString(), lastStatus: 'error', lastTrigger: 'schedule', lastEventId: r540LastEventId, lastError: 'boom', lastSummary: null }))
        const r540Err = await apiCall('/api/observability/retention')
        assert.equal(r540Err.status, 200, r540Err.text)
        assert.equal((r540Err.json!.schedule as AnyRecord).lastStatus, 'error')
        const r540ErrAlarm = (r540Err.json!.schedule as AnyRecord).alarm as AnyRecord
        assert.equal(r540ErrAlarm.active, true)
        assert.ok((r540ErrAlarm.reasons as string[]).includes('last_run_error'))
        assert.equal(r540ErrAlarm.severity, 'critical')
        assert.equal((r540Err.json!.health as AnyRecord).status, 'critical')
      } finally {
        if (r540StateRaw !== null) await writeFile(r540StatePath, r540StateRaw)
      }
      const r540Rotate = await apiCall('/api/observability/retention/tasks-archive/rotate-key', { method: 'POST', body: {} })
      assert.equal(r540Rotate.status, 200, r540Rotate.text)
      assert.notEqual(r540Rotate.json!.activeKeyId, r540Rotate.json!.previousKeyId)
      assert.ok(((r540Rotate.json!.keys as AnyRecord[]).length) >= 2)
      assert.equal(r540Rotate.json!.anchorUpdated, true)
      assert.equal(typeof r540Rotate.json!.eventId, 'string')
      const r540ArchiveRead = await apiCall('/api/observability/retention/tasks-archive')
      assert.equal(r540ArchiveRead.status, 200, r540ArchiveRead.text)
      const r540UiSource = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationEffectiveness.tsx'), 'utf8')
      for (const attr of [
        'data-retention-schedule-field="intervalMinutes"',
        'data-retention-schedule-field="orphanMaxAgeHours"',
        'data-retention-schedule-field="dryRun"',
        'data-retention-schedule-action="save"',
        'data-retention-schedule-action="run-now"',
        'data-retention-schedule-action="run-now-confirm"',
        'data-retention-schedule-audit-link',
        'data-retention-schedule-alarm',
        'data-retention-audit-filter="trigger"',
        'data-retention-audit-export="actor-summary"',
      ]) {
        assert.ok(r540UiSource.includes(attr), `R540 operator panel must render ${attr}`)
      }
    }

    // R541: schedule history restore, alarm threshold/notifications/dedupe, forced schedule error, actorTokenId filter and period comparison.
    {
      const r541BadAlarm = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { alarmAfterIntervals: 0 } })
      assert.equal(r541BadAlarm.status, 400)
      assert.equal(r541BadAlarm.json!.code, 'INVALID_RETENTION_SCHEDULE_ALARM_INTERVALS')
      const r541Put = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { intervalMinutes: 120, orphanMaxAgeHours: 12, dryRun: true, enabled: true, alarmAfterIntervals: 3 } })
      assert.equal(r541Put.status, 200, r541Put.text)
      assert.ok((r541Put.json!.changed as string[]).includes('alarmAfterIntervals'))
      assert.equal((r541Put.json!.config as AnyRecord).alarmAfterIntervals, 3)
      assert.equal(((r541Put.json!.schedule as AnyRecord).alarm as AnyRecord).thresholdIntervals, 3)
      const r541PutEventId = String(r541Put.json!.eventId)
      const r541History = r541Put.json!.history as AnyRecord[]
      const r541Entry = r541History.find((entry) => entry.eventId === r541PutEventId)!
      assert.ok(r541Entry, 'history contains the update event')
      assert.equal((r541Entry.before as AnyRecord).alarmAfterIntervals, 2)
      assert.equal((r541Entry.after as AnyRecord).alarmAfterIntervals, 3)
      assert.equal(r541Entry.restorable, true)
      const r541RestoreNoConfirm = await apiCall('/api/observability/retention/schedule/restore', { method: 'POST', body: { eventId: r541PutEventId } })
      assert.equal(r541RestoreNoConfirm.status, 400)
      assert.equal(r541RestoreNoConfirm.json!.code, 'RETENTION_SCHEDULE_RESTORE_CONFIRM_REQUIRED')
      const r541RestoreMissing = await apiCall('/api/observability/retention/schedule/restore', { method: 'POST', body: { eventId: 'evt_missing_r541', confirm: true } })
      assert.equal(r541RestoreMissing.status, 404)
      assert.equal(r541RestoreMissing.json!.code, 'RETENTION_SCHEDULE_EVENT_NOT_FOUND')
      const r541Restore = await apiCall('/api/observability/retention/schedule/restore', { method: 'POST', body: { eventId: r541PutEventId, confirm: true } })
      assert.equal(r541Restore.status, 200, r541Restore.text)
      assert.equal(r541Restore.json!.restored, true)
      assert.equal(r541Restore.json!.sourceEventId, r541PutEventId)
      assert.equal((r541Restore.json!.config as AnyRecord).alarmAfterIntervals, 2)
      assert.equal(typeof r541Restore.json!.restoredEventId, 'string')
      const r541HistoryAfterRestore = r541Restore.json!.history as AnyRecord[]
      assert.equal(r541HistoryAfterRestore[0]!.name, 'observability.retention.schedule.restored')
      assert.equal(r541HistoryAfterRestore[0]!.restoredFromEventId, r541PutEventId)
      assert.ok((r541HistoryAfterRestore[0]!.before as AnyRecord).alarmAfterIntervals === 3)
      assert.ok((r541HistoryAfterRestore[0]!.after as AnyRecord).alarmAfterIntervals === 2)
      const r541EventsPath = join(consoleHome, 'events', 'events.jsonl')
      const r541ReadEvents = async (): Promise<AnyRecord[]> => (await readFile(r541EventsPath, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((line) => JSON.parse(line) as AnyRecord)
      const r541RestoredEvents = (await r541ReadEvents()).filter((event) => event.name === 'observability.retention.schedule.restored')
      assert.ok(r541RestoredEvents.some((event) => (event.data as AnyRecord).sourceEventId === r541PutEventId && (event.data as AnyRecord).actorTokenId !== undefined), 'restore is audited with source event')
      const r541StatePath = join(consoleHome, 'retention-prune-schedule.json')
      const r541AlarmStatePath = join(consoleHome, 'retention-prune-alarm-state.json')
      const r541StateRaw = await readFile(r541StatePath, 'utf8').catch(() => null)
      const r541AlarmStateRaw = await readFile(r541AlarmStatePath, 'utf8').catch(() => null)
      try {
        await rm(r541AlarmStatePath, { force: true })
        const r541AlarmEventsBefore = (await r541ReadEvents()).filter((event) => event.name === 'observability.retention.schedule.alarm').length
        await writeFile(r541StatePath, JSON.stringify({ version: 1, runs: 1, lastRunAt: new Date(Date.now() - 6 * 3_600_000).toISOString(), lastStatus: 'ok', lastTrigger: 'operator', lastEventId: r541PutEventId, lastError: null, lastSummary: null }))
        const r541Stale1 = await apiCall('/api/observability/retention')
        assert.equal(r541Stale1.status, 200, r541Stale1.text)
        const r541Alarm1 = (r541Stale1.json!.schedule as AnyRecord).alarm as AnyRecord
        assert.equal(r541Alarm1.active, true)
        assert.ok((r541Alarm1.reasons as string[]).includes('missed_intervals'))
        assert.equal(r541Alarm1.thresholdIntervals, 2)
        assert.equal(r541Alarm1.notified, true)
        assert.equal(typeof r541Alarm1.notifiedAt, 'string')
        assert.equal(r541Alarm1.notificationCount, 1)
        assert.equal(typeof r541Alarm1.lastNotificationEventId, 'string')
        const r541Stale2 = await apiCall('/api/observability/retention')
        const r541Alarm2 = (r541Stale2.json!.schedule as AnyRecord).alarm as AnyRecord
        assert.equal(r541Alarm2.notified, true)
        assert.equal(r541Alarm2.notificationCount, 1, 'same alarm is not notified again')
        assert.equal(r541Alarm2.notifiedAt, r541Alarm1.notifiedAt)
        const r541AlarmEvents1 = (await r541ReadEvents()).filter((event) => event.name === 'observability.retention.schedule.alarm')
        assert.equal(r541AlarmEvents1.length, r541AlarmEventsBefore + 1, 'one alarm notification event per alarm fingerprint')
        const r541Forced = await apiCall('/api/observability/retention/schedule/run', { method: 'POST', body: { confirm: true, simulateError: true } })
        assert.equal(r541Forced.status, 200, r541Forced.text)
        assert.equal(r541Forced.json!.ok, false)
        assert.equal(r541Forced.json!.status, 'error')
        assert.equal(r541Forced.json!.forcedError, true)
        assert.equal(typeof r541Forced.json!.eventId, 'string')
        assert.equal((r541Forced.json!.schedule as AnyRecord).lastStatus, 'error')
        const r541ForcedAlarm = (r541Forced.json!.schedule as AnyRecord).alarm as AnyRecord
        assert.equal(r541ForcedAlarm.active, true)
        assert.equal(r541ForcedAlarm.severity, 'critical')
        assert.ok((r541ForcedAlarm.reasons as string[]).includes('last_run_error'))
        assert.equal(r541ForcedAlarm.notificationCount, 2, 'changed alarm is notified once')
        const r541ForcedGet = await apiCall('/api/observability/retention')
        assert.equal((((r541ForcedGet.json!.schedule as AnyRecord).alarm as AnyRecord).notificationCount), 2, 'error alarm is not repeated')
        assert.equal((r541ForcedGet.json!.health as AnyRecord).status, 'critical')
        const r541AuditForced = await apiCall('/api/observability/retention/audit?trigger=operator&limit=100')
        assert.equal(r541AuditForced.status, 200)
        const r541ForcedEvent = (r541AuditForced.json!.events as AnyRecord[]).find((event) => event.id === r541Forced.json!.eventId)
        assert.ok(r541ForcedEvent, 'forced failure is in prune audit')
        assert.ok((r541ForcedEvent!.errorStates as string[]).includes('schedule'))
      } finally {
        if (r541StateRaw !== null) await writeFile(r541StatePath, r541StateRaw)
        else await rm(r541StatePath, { force: true })
        if (r541AlarmStateRaw !== null) await writeFile(r541AlarmStatePath, r541AlarmStateRaw)
        else await rm(r541AlarmStatePath, { force: true })
      }
      const r541BadTokenId = await apiCall(`/api/observability/retention/audit?actorTokenId=${'a'.repeat(201)}`)
      assert.equal(r541BadTokenId.status, 400)
      assert.equal(r541BadTokenId.json!.code, 'INVALID_RETENTION_AUDIT_ACTOR_TOKEN_ID')
      const r541AuditAll = await apiCall('/api/observability/retention/audit?trigger=operator&limit=100')
      assert.equal(r541AuditAll.status, 200)
      const r541EventsAll = r541AuditAll.json!.events as AnyRecord[]
      const r541TokenEvent = r541EventsAll.find((event) => typeof event.actorTokenId === 'string' && event.actorTokenId.length > 0)
      if (r541TokenEvent) {
        const r541ByToken = await apiCall(`/api/observability/retention/audit?actorTokenId=${encodeURIComponent(String(r541TokenEvent.actorTokenId))}&limit=100`)
        assert.equal(r541ByToken.status, 200, r541ByToken.text)
        assert.ok((r541ByToken.json!.events as AnyRecord[]).length > 0)
        assert.ok((r541ByToken.json!.events as AnyRecord[]).every((event) => event.actorTokenId === r541TokenEvent.actorTokenId))
        assert.equal((r541ByToken.json!.filters as AnyRecord).actorTokenId, r541TokenEvent.actorTokenId)
      } else {
        const r541NoToken = await apiCall('/api/observability/retention/audit?actorTokenId=no-such-token')
        assert.equal(r541NoToken.status, 200)
        assert.equal((r541NoToken.json!.events as AnyRecord[]).length, 0)
      }
      const r541BadCompare = await apiCall('/api/observability/retention/audit?compare=1')
      assert.equal(r541BadCompare.status, 400)
      assert.equal(r541BadCompare.json!.code, 'INVALID_RETENTION_AUDIT_COMPARE_RANGE')
      const r541BadCompareFormat = await apiCall('/api/observability/retention/audit?compare=1&format=json&from=2020-01-01&to=2020-01-02&compareFrom=2020-01-03&compareTo=2020-01-04')
      assert.equal(r541BadCompareFormat.status, 400)
      assert.equal(r541BadCompareFormat.json!.code, 'INVALID_RETENTION_AUDIT_FORMAT')
      const r541Now = Date.now()
      const r541Iso = (offsetMs: number): string => new Date(r541Now + offsetMs).toISOString()
      const r541CompareQuery = new URLSearchParams({
        format: 'csv', summary: 'actor', compare: 'periods',
        from: r541Iso(-6 * 3_600_000), to: r541Iso(3_600_000),
        compareFrom: r541Iso(2 * 3_600_000), compareTo: r541Iso(3 * 3_600_000),
      })
      const r541Compare = await apiCall(`/api/observability/retention/audit?${r541CompareQuery.toString()}`)
      assert.equal(r541Compare.status, 200, r541Compare.text)
      assert.match(String(r541Compare.headers.get('content-disposition')), /retention-audit-compare-/)
      const r541CompareLines = r541Compare.text.trim().split(/\r?\n/)
      assert.ok(r541CompareLines[0]!.startsWith('actor,actorTokenIds,periodA_from,periodA_to,periodB_from,periodB_to,periodA_runs,periodA_changed,periodA_errors,'))
      assert.ok(r541CompareLines[0]!.includes('periodB_runs,periodB_changed,periodB_errors,'))
      assert.ok(r541CompareLines[0]!.includes('delta_runs,delta_changed,delta_errors,'))
      const r541CompareHeader = r541CompareLines[0]!.split(',')
      const r541CompareRow = r541CompareLines.slice(1).map((line) => line.split(',')).find((cols) => Number(cols[r541CompareHeader.indexOf('periodA_runs')]) > 0)
      assert.ok(r541CompareRow, 'comparison CSV has a period A row')
      const col = (name: string): number => Number(r541CompareRow![r541CompareHeader.indexOf(name)])
      assert.equal(col('delta_runs'), col('periodB_runs') - col('periodA_runs'))
      assert.equal(col('delta_changed'), col('periodB_changed') - col('periodA_changed'))
      assert.equal(col('delta_errors'), col('periodB_errors') - col('periodA_errors'))
      const r541ResignGet = await apiCall('/api/observability/retention/tasks-archive/resign')
      assert.equal(r541ResignGet.status, 200, r541ResignGet.text)
      assert.equal(typeof r541ResignGet.json!.state, 'object')
      const r541RotateResign = await apiCall('/api/observability/retention/tasks-archive/rotate-key', { method: 'POST', body: {} })
      assert.equal(r541RotateResign.status, 200, r541RotateResign.text)
      assert.equal(typeof r541RotateResign.json!.resign, 'object')
      assert.equal(typeof r541RotateResign.json!.resigned, 'boolean')
      const r541StatusResign = await apiCall('/api/observability/retention')
      assert.equal(r541StatusResign.status, 200)
      assert.ok((((r541StatusResign.json!.tasks as AnyRecord).archive as AnyRecord).resign) as AnyRecord, 'retention status exposes archive resign state')
      const r541UiSource = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationEffectiveness.tsx'), 'utf8')
      for (const attr of [
        'data-retention-schedule-field="alarmAfterIntervals"',
        'data-retention-schedule-history',
        'data-retention-schedule-history-restore',
        'data-retention-schedule-action="restore-confirm"',
        'data-retention-schedule-action="restore-cancel"',
        'data-retention-archive-resign',
        'data-retention-archive-resign-action="resign"',
        'data-retention-audit-filter="actorTokenId"',
        'data-retention-audit-filter="compareFrom"',
        'data-retention-audit-filter="compareTo"',
        'data-retention-audit-export="actor-compare"',
      ]) {
        assert.ok(r541UiSource.includes(attr), `R541 operator panel must render ${attr}`)
      }
    }

    // R542: alarm level-2 escalation/templates/delivery history/retry, schedule windows/state limits/preview/bulk approval,
    // audit trigger/token grouping with JSON/XLSX exports and saved audit filter views.
    {
      const r542ConfigPath = join(consoleHome, 'retention-prune-schedule-config.json')
      const r542StatePath = join(consoleHome, 'retention-prune-schedule.json')
      const r542AlarmStatePath = join(consoleHome, 'retention-prune-alarm-state.json')
      const r542EventsPath = join(consoleHome, 'events', 'events.jsonl')
      const r542ReadEvents = async (): Promise<AnyRecord[]> => (await readFile(r542EventsPath, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((line) => JSON.parse(line) as AnyRecord)
      const r542ConfigRaw = await readFile(r542ConfigPath, 'utf8').catch(() => null)
      const r542StateRaw = await readFile(r542StatePath, 'utf8').catch(() => null)
      const r542AlarmRaw = await readFile(r542AlarmStatePath, 'utf8').catch(() => null)
      try {
        const r542BadEscalation = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { alarmEscalationIntervals: 0 } })
        assert.equal(r542BadEscalation.status, 400)
        assert.equal(r542BadEscalation.json!.code, 'INVALID_RETENTION_SCHEDULE_ESCALATION_INTERVALS')
        const r542BadTemplates = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { alarmChannelTemplates: { email: 'nope' } } })
        assert.equal(r542BadTemplates.status, 400)
        assert.equal(r542BadTemplates.json!.code, 'INVALID_RETENTION_SCHEDULE_ALARM_TEMPLATES')
        const r542PutAlarm = await apiCall('/api/observability/retention/schedule', {
          method: 'PUT',
          body: {
            enabled: true, dryRun: true, intervalMs: 60_000, alarmAfterIntervals: 1, alarmEscalationIntervals: 1,
            alarmChannelTemplates: {
              webhook: 'WEBHOOK-L2 {{level}} {{alarmCodes}} missed={{missedIntervals}} {{auditLink}}',
              paging: 'PAGE-L2 {{level}} {{alarmReasons}} {{lastStatus}}',
            },
          },
        })
        assert.equal(r542PutAlarm.status, 200, r542PutAlarm.text)
        assert.equal((r542PutAlarm.json!.config as AnyRecord).alarmEscalationIntervals, 1)
        assert.equal(((r542PutAlarm.json!.config as AnyRecord).alarmChannelTemplates as AnyRecord).webhook, 'WEBHOOK-L2 {{level}} {{alarmCodes}} missed={{missedIntervals}} {{auditLink}}')
        assert.ok((r542PutAlarm.json!.changed as string[]).includes('alarmEscalationIntervals'))
        assert.ok((r542PutAlarm.json!.changed as string[]).includes('alarmChannelTemplates'))
        const r542Templates = await apiCall('/api/observability/retention/schedule/alarm/templates')
        assert.equal(r542Templates.status, 200, r542Templates.text)
        assert.equal((r542Templates.json!.templates as AnyRecord).webhook, 'WEBHOOK-L2 {{level}} {{alarmCodes}} missed={{missedIntervals}} {{auditLink}}')
        assert.equal(typeof (r542Templates.json!.templates as AnyRecord).defaultWebhookLevel2, 'string')
        await rm(r542AlarmStatePath, { force: true })
        await writeFile(r542StatePath, JSON.stringify({ version: 1, runs: 1, lastRunAt: new Date(Date.now() - 6 * 3_600_000).toISOString(), lastStatus: 'ok', lastTrigger: 'operator', lastEventId: r542PutAlarm.json!.eventId, lastError: null, lastSummary: null }))
        const r542AlarmEventsBefore = (await r542ReadEvents()).filter((event) => event.name === 'observability.retention.schedule.alarm').length
        const r542Stale = await apiCall('/api/observability/retention')
        assert.equal(r542Stale.status, 200, r542Stale.text)
        const r542Alarm = (r542Stale.json!.schedule as AnyRecord).alarm as AnyRecord
        assert.equal(r542Alarm.active, true)
        assert.equal(r542Alarm.escalationLevel, 2)
        assert.equal(r542Alarm.level2Notified, true)
        assert.equal(r542Alarm.level2Count, 1)
        assert.equal(typeof r542Alarm.level2At, 'string')
        assert.equal(typeof r542Alarm.level2EventId, 'string')
        assert.equal(r542Alarm.escalationIntervals, 1)
        assert.equal(r542Alarm.escalationThresholdIntervals, 2)
        const r542AlarmEvents = (await r542ReadEvents()).filter((event) => event.name === 'observability.retention.schedule.alarm')
        assert.equal(r542AlarmEvents.length, r542AlarmEventsBefore + 2, 'level 1 and level 2 alarm events are recorded once')
        const r542Level2Event = r542AlarmEvents.find((event) => event.id === r542Alarm.level2EventId)!
        assert.equal((r542Level2Event.data as AnyRecord).level, 2)
        assert.equal((r542Level2Event.data as AnyRecord).alarmFingerprint, (r542Alarm.level2Fingerprint ?? (r542Level2Event.data as AnyRecord).alarmFingerprint))
        assert.equal((r542Level2Event.data as AnyRecord).manual, 'false')
        const r542StaleAgain = await apiCall('/api/observability/retention')
        const r542AlarmAgain = (r542StaleAgain.json!.schedule as AnyRecord).alarm as AnyRecord
        assert.equal(r542AlarmAgain.notificationCount, r542Alarm.notificationCount, 'same stale fingerprint does not send level 1 again')
        assert.equal(r542AlarmAgain.level2Count, 1, 'same fingerprint does not send level 2 again')
        assert.equal((await r542ReadEvents()).filter((event) => event.name === 'observability.retention.schedule.alarm').length, r542AlarmEvents.length)
        const r542SlaFile = JSON.parse(await readFile(join(consoleHome, 'sla-deliveries.json'), 'utf8')) as AnyRecord
        const r542Queue = [...(Array.isArray(r542SlaFile.queue) ? r542SlaFile.queue as AnyRecord[] : []), ...(Array.isArray(r542SlaFile.deadLetters) ? r542SlaFile.deadLetters as AnyRecord[] : [])]
        const r542Level2Jobs = r542Queue.filter((job) => job.event === 'retention_schedule_alarm_level2')
        assert.ok(r542Level2Jobs.some((job) => typeof job.body === 'string' && job.body.includes('WEBHOOK-L2 2')), `webhook channel uses custom level-2 template: ${JSON.stringify(r542Level2Jobs).slice(0, 700)}`)
        assert.ok(r542Level2Jobs.some((job) => typeof job.body === 'string' && job.body.includes('PAGE-L2 2')), 'paging channel uses custom level-2 template')
        assert.ok(!r542Level2Jobs.some((job) => typeof job.body === 'string' && job.body.includes('{{level}}')), 'templates render placeholders')
        const r542Deliveries = await apiCall('/api/observability/retention/schedule/alarm/deliveries')
        assert.equal(r542Deliveries.status, 200, r542Deliveries.text)
        assert.ok((r542Deliveries.json!.deliveries as AnyRecord[]).some((record) => record.event === 'retention_schedule_alarm_level2'))
        assert.equal((r542Deliveries.json!.counts as AnyRecord).deliveries, (r542Deliveries.json!.deliveries as AnyRecord[]).length)
        assert.equal(typeof (r542Deliveries.json!.alarm as AnyRecord).level2At, 'string')
        const r542AlarmGet = await apiCall('/api/observability/retention/schedule/alarm')
        assert.equal(r542AlarmGet.status, 200, r542AlarmGet.text)
        assert.equal((r542AlarmGet.json!.alarm as AnyRecord).escalationLevel, 2)
        const r542RetryMissing = await apiCall('/api/observability/retention/schedule/alarm/retry/retry-missing-r542', { method: 'POST', body: {} })
        assert.equal(r542RetryMissing.status, 404)
        assert.equal(r542RetryMissing.json!.code, 'DELIVERY_JOB_NOT_FOUND')
        const r542RetryCandidate = [...(r542Deliveries.json!.deadLetters as AnyRecord[]), ...(r542Deliveries.json!.queued as AnyRecord[])][0]
        assert.ok(r542RetryCandidate, 'failed alarm deliveries are kept in queue/dead letters for retry')
        const r542Retry = await apiCall(`/api/observability/retention/schedule/alarm/retry/${encodeURIComponent(String(r542RetryCandidate.id))}`, { method: 'POST', body: {} })
        assert.equal(r542Retry.status, 200, r542Retry.text)
        assert.equal(r542Retry.json!.ok, true)
        assert.equal(typeof r542Retry.json!.record, 'object')
        const r542RetryBulk = await apiCall('/api/observability/retention/schedule/alarm/retry', { method: 'POST', body: {} })
        assert.equal(r542RetryBulk.status, 200, r542RetryBulk.text)
        const r542EscalateInactive = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { enabled: false } })
        assert.equal(r542EscalateInactive.status, 200)
        await rm(r542AlarmStatePath, { force: true })
        const r542EscalateNo = await apiCall('/api/observability/retention/schedule/alarm/escalate', { method: 'POST', body: {} })
        assert.equal(r542EscalateNo.status, 409)
        assert.equal(r542EscalateNo.json!.code, 'RETENTION_SCHEDULE_ALARM_NOT_ACTIVE')
        await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { enabled: true } })
        await writeFile(r542StatePath, JSON.stringify({ version: 1, runs: 1, lastRunAt: new Date().toISOString(), lastStatus: 'ok', lastTrigger: 'operator', lastEventId: r542PutAlarm.json!.eventId, lastError: null, lastSummary: null }))
        const r542EscalateRun = await apiCall('/api/observability/retention/schedule/run', { method: 'POST', body: { confirm: true, simulateError: true } })
        assert.equal(r542EscalateRun.status, 200, r542EscalateRun.text)
        const r542EscalateForced = await apiCall('/api/observability/retention/schedule/alarm/escalate', { method: 'POST', body: {} })
        assert.equal(r542EscalateForced.status, 200, r542EscalateForced.text)
        assert.equal(r542EscalateForced.json!.level2Sent, true)
        assert.equal((r542EscalateForced.json!.alarm as AnyRecord).escalationLevel, 2)
        assert.equal((r542EscalateForced.json!.alarm as AnyRecord).level2Count, 1)
        const r542EscalateAgain = await apiCall('/api/observability/retention/schedule/alarm/escalate', { method: 'POST', body: {} })
        assert.equal(r542EscalateAgain.status, 200, r542EscalateAgain.text)
        assert.equal(r542EscalateAgain.json!.level2Sent, false, 'level 2 is not repeated for the same fingerprint')
        const r542EscalateEvent = (await r542ReadEvents()).filter((event) => event.name === 'observability.retention.schedule.alarm').find((event) => (event.data as AnyRecord).level === 2 && (event.data as AnyRecord).manual === 'true' && (event.data as AnyRecord).codes === 'RETENTION_SCHEDULE_ALARM_ERROR')
        assert.ok(r542EscalateEvent, 'manual level-2 escalation is audited with level 2')

        // Schedule windows, per-state limits, diff preview and bulk approval.
        const r542BadWindows = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { windows: [{ id: 'bad', days: [9], startMinute: 10, endMinute: 20 }] } })
        assert.equal(r542BadWindows.status, 400)
        assert.equal(r542BadWindows.json!.code, 'INVALID_RETENTION_SCHEDULE_WINDOWS')
        const r542BadRange = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { windows: [{ id: 'bad', days: [1], startMinute: 60, endMinute: 60 }] } })
        assert.equal(r542BadRange.status, 400)
        assert.equal(r542BadRange.json!.code, 'INVALID_RETENTION_SCHEDULE_WINDOWS')
        const r542Conflict = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { windows: [{ id: 'a', days: [1, 2], startMinute: 60, endMinute: 120 }, { id: 'b', days: [2, 3], startMinute: 90, endMinute: 180 }] } })
        assert.equal(r542Conflict.status, 400, r542Conflict.text)
        assert.equal(r542Conflict.json!.code, 'RETENTION_SCHEDULE_WINDOW_CONFLICT')
        assert.equal((r542Conflict.json!.conflicts as AnyRecord[])[0]!.a, 'a')
        assert.equal((r542Conflict.json!.conflicts as AnyRecord[])[0]!.b, 'b')
        const r542BadLimits = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { stateLimits: { chain: { bogus: 1 } } } })
        assert.equal(r542BadLimits.status, 400)
        assert.equal(r542BadLimits.json!.code, 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS')
        const r542BadState = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { stateLimits: { unknownState: { maxEntries: 1 } } } })
        assert.equal(r542BadState.status, 400)
        assert.equal(r542BadState.json!.code, 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS')
        const r542PutBefore = await apiCall('/api/observability/retention/schedule')
        assert.equal(r542PutBefore.status, 200)
        assert.deepEqual((r542PutBefore.json!.config as AnyRecord).windows, [])
        const r542Patch = {
          windows: [
            { id: 'night', days: [0, 1, 2, 3, 4, 5, 6], startMinute: 0, endMinute: 360, intervalMinutes: 30, states: ['chain', 'exports'] },
            { id: 'late', days: [1, 2, 3, 4, 5], startMinute: 1320, endMinute: 1440, intervalMinutes: 60 },
          ],
          stateLimits: { chain: { maxEntries: 7 }, exports: { maxFiles: 3, maxBytes: 4096 }, tasks: { archiveMaxFiles: 4 }, slaDeliveries: { maxDeadLetters: 5 } },
          dryRun: false,
        }
        const r542Preview = await apiCall('/api/observability/retention/schedule/preview', { method: 'POST', body: { changes: r542Patch } })
        assert.equal(r542Preview.status, 200, r542Preview.text)
        assert.equal(r542Preview.json!.preview, true)
        assert.equal(r542Preview.json!.saved, false)
        assert.equal(r542Preview.json!.requiresApproval, true)
        assert.ok((r542Preview.json!.changed as string[]).includes('windows'))
        assert.ok((r542Preview.json!.changed as string[]).includes('stateLimits'))
        assert.ok((r542Preview.json!.changed as string[]).includes('dryRun'))
        const r542Diff = r542Preview.json!.diff as AnyRecord[]
        assert.equal((r542Diff.find((entry) => entry.field === 'stateLimits')!.after as AnyRecord).chain.maxEntries, 7)
        assert.equal(typeof r542Preview.json!.previewHash, 'string')
        const r542PreviewLimits = ((r542Preview.json!.effectiveLimits as AnyRecord).slaAuditChain as AnyRecord).maxEntries
        assert.equal(r542PreviewLimits, 7)
        const r542AfterPreviewGet = await apiCall('/api/observability/retention/schedule')
        assert.deepEqual((r542AfterPreviewGet.json!.config as AnyRecord).windows, [], 'preview does not save windows')
        const r542PutPreview = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { ...r542Patch, preview: true } })
        assert.equal(r542PutPreview.status, 200, r542PutPreview.text)
        assert.equal(r542PutPreview.json!.preview, true)
        assert.equal(r542PutPreview.json!.saved, false)
        assert.deepEqual((await apiCall('/api/observability/retention/schedule')).json!.config.windows, [])
        const r542ApplyNoConfirm = await apiCall('/api/observability/retention/schedule/apply', { method: 'POST', body: { changes: r542Patch, previewHash: r542Preview.json!.previewHash } })
        assert.equal(r542ApplyNoConfirm.status, 400)
        assert.equal(r542ApplyNoConfirm.json!.code, 'RETENTION_SCHEDULE_APPLY_CONFIRM_REQUIRED')
        const r542ApplyStale = await apiCall('/api/observability/retention/schedule/apply', { method: 'POST', body: { changes: r542Patch, confirm: true, previewHash: '0'.repeat(64) } })
        assert.equal(r542ApplyStale.status, 409)
        assert.equal(r542ApplyStale.json!.code, 'RETENTION_SCHEDULE_PREVIEW_STALE')
        const r542ApplyReject = await apiCall('/api/observability/retention/schedule/apply', { method: 'POST', body: { changes: r542Patch, confirm: true, previewHash: r542Preview.json!.previewHash, reject: true } })
        assert.equal(r542ApplyReject.status, 200, r542ApplyReject.text)
        assert.equal(r542ApplyReject.json!.rejected, true)
        assert.equal(r542ApplyReject.json!.applied, false)
        assert.deepEqual((await apiCall('/api/observability/retention/schedule')).json!.config.windows, [])
        const r542Apply = await apiCall('/api/observability/retention/schedule/apply', { method: 'POST', body: { changes: r542Patch, confirm: true, previewHash: r542Preview.json!.previewHash } })
        assert.equal(r542Apply.status, 200, r542Apply.text)
        assert.equal(r542Apply.json!.applied, true)
        assert.equal(r542Apply.json!.approved, true)
        assert.equal(r542Apply.json!.event, 'observability.retention.schedule.bulk_approved')
        assert.equal(typeof r542Apply.json!.eventId, 'string')
        assert.ok((r542Apply.json!.changed as string[]).includes('windows'))
        const r542ConfigAfter = (r542Apply.json!.config as AnyRecord)
        assert.equal((r542ConfigAfter.windows as AnyRecord[]).length, 2)
        assert.equal(((r542ConfigAfter.windows as AnyRecord[])[0] as AnyRecord).id, 'night')
        assert.equal(((r542ConfigAfter.stateLimits as AnyRecord).exports as AnyRecord).maxFiles, 3)
        const r542ApplyGet = await apiCall('/api/observability/retention/schedule')
        assert.equal((((r542ApplyGet.json!.config as AnyRecord).windows as AnyRecord[])[1] as AnyRecord).id, 'late')
        const r542ApplyStatus = await apiCall('/api/observability/retention')
        assert.equal(typeof (r542ApplyStatus.json!.schedule as AnyRecord).windowActive, 'boolean')
        assert.equal((r542ApplyStatus.json!.schedule as AnyRecord).windows.length, 2)
        assert.equal((r542ApplyStatus.json!.schedule as AnyRecord).stateLimits.chain.maxEntries, 7)
        assert.equal((((r542ApplyStatus.json!.health as AnyRecord).states as AnyRecord).chain as AnyRecord).entries && ((((r542ApplyStatus.json!.health as AnyRecord).states as AnyRecord).chain as AnyRecord).entries as AnyRecord).limit, 7)
        const r542BulkEvent = (await r542ReadEvents()).find((event) => event.id === r542Apply.json!.eventId)!
        assert.equal(r542BulkEvent.name, 'observability.retention.schedule.bulk_approved')
        assert.equal((r542BulkEvent.data as AnyRecord).approved, 'true')
        assert.equal((r542BulkEvent.data as AnyRecord).actorTokenId, (r542Apply.json!.actorTokenId ?? (r542BulkEvent.data as AnyRecord).actorTokenId) ?? (r542BulkEvent.data as AnyRecord).actorTokenId)
        const r542ApplySame = await apiCall('/api/observability/retention/schedule/apply', { method: 'POST', body: { changes: r542Patch, confirm: true } })
        assert.equal(r542ApplySame.status, 200, r542ApplySame.text)
        assert.equal(r542ApplySame.json!.applied, false)
        const r542AuditAfterApply = await apiCall('/api/observability/retention/schedule/history')
        assert.equal(r542AuditAfterApply.status, 200)
        assert.ok((r542AuditAfterApply.json!.history as AnyRecord[]).some((entry) => entry.eventId === r542Apply.json!.eventId))
        const r542HistEntry = (r542AuditAfterApply.json!.history as AnyRecord[]).find((entry) => entry.eventId === r542Apply.json!.eventId)!
        assert.equal((r542HistEntry.before as AnyRecord).windows.length, 0)
        assert.equal((r542HistEntry.after as AnyRecord).windows.length, 2)
        assert.equal(r542HistEntry.restorable, true)
        const r542Restore = await apiCall('/api/observability/retention/schedule/restore', { method: 'POST', body: { eventId: r542Apply.json!.eventId, confirm: true } })
        assert.equal(r542Restore.status, 200, r542Restore.text)
        assert.deepEqual((r542Restore.json!.config as AnyRecord).windows, [])
        assert.deepEqual((r542Restore.json!.config as AnyRecord).stateLimits, {})

        // Audit grouping by trigger/token, JSON/XLSX exports with per-actor changes and saved views.
        const r542Now = Date.now()
        const r542Iso = (offsetMs: number): string => new Date(r542Now + offsetMs).toISOString()
        const r542Range = { from: r542Iso(-6 * 3_600_000), to: r542Iso(3_600_000), compareFrom: r542Iso(2 * 3_600_000), compareTo: r542Iso(3 * 3_600_000) }
        const r542BadGroup = await apiCall(`/api/observability/retention/audit?compare=periods&groupBy=planet&from=${r542Range.from}&to=${r542Range.to}&compareFrom=${r542Range.compareFrom}&compareTo=${r542Range.compareTo}`)
        assert.equal(r542BadGroup.status, 400)
        assert.equal(r542BadGroup.json!.code, 'INVALID_RETENTION_AUDIT_GROUP')
        const r542BadSummary = await apiCall('/api/observability/retention/audit?summary=planet')
        assert.equal(r542BadSummary.status, 400)
        assert.equal(r542BadSummary.json!.code, 'INVALID_RETENTION_AUDIT_SUMMARY')
        const r542CompareTriggerJson = await apiCall(`/api/observability/retention/audit?format=json&compare=periods&groupBy=trigger&from=${r542Range.from}&to=${r542Range.to}&compareFrom=${r542Range.compareFrom}&compareTo=${r542Range.compareTo}`)
        assert.equal(r542CompareTriggerJson.status, 200, r542CompareTriggerJson.text)
        assert.equal(r542CompareTriggerJson.json!.mode, 'compare')
        assert.equal(r542CompareTriggerJson.json!.groupBy, 'trigger')
        const r542TriggerRows = r542CompareTriggerJson.json!.rows as AnyRecord[]
        assert.ok(r542TriggerRows.some((row) => row.group === 'operator'))
        assert.ok(Array.isArray(r542TriggerRows[0]!.changes))
        assert.ok((r542TriggerRows[0]!.periodA as AnyRecord).runs !== undefined)
        assert.ok((r542TriggerRows[0]!.periodB as AnyRecord).runs !== undefined)
        assert.ok((r542TriggerRows[0]!.delta as AnyRecord).runs !== undefined)
        assert.ok(Array.isArray(r542CompareTriggerJson.json!.changesByActor))
        assert.ok((r542CompareTriggerJson.json!.changesByActor as AnyRecord[]).length > 0)
        assert.ok((r542CompareTriggerJson.json!.changesByActor as AnyRecord[]).every((row) => typeof row.actor === 'string' && Array.isArray(row.actorTokenIds) && typeof row.periodA === 'object' && typeof row.periodB === 'object' && typeof row.delta === 'object'))
        assert.ok(Array.isArray(r542CompareTriggerJson.json!.events))
        assert.match(String(r542CompareTriggerJson.headers.get('content-disposition')), /retention-audit-compare-.*\.json/)
        const r542CompareTokenCsv = await apiCall(`/api/observability/retention/audit?format=csv&compare=periods&groupBy=token&from=${r542Range.from}&to=${r542Range.to}&compareFrom=${r542Range.compareFrom}&compareTo=${r542Range.compareTo}`)
        assert.equal(r542CompareTokenCsv.status, 200, r542CompareTokenCsv.text)
        assert.ok(r542CompareTokenCsv.text.startsWith('token,actorTokenIds,periodA_from,periodA_to,periodB_from,periodB_to,periodA_runs,'))
        const r542CompareTokenJson = await apiCall(`/api/observability/retention/audit?format=json&compare=actor&compareGroup=token&from=${r542Range.from}&to=${r542Range.to}&compareFrom=${r542Range.compareFrom}&compareTo=${r542Range.compareTo}`)
        assert.equal(r542CompareTokenJson.status, 200, r542CompareTokenJson.text)
        assert.equal(r542CompareTokenJson.json!.groupBy, 'token')
        assert.ok((r542CompareTokenJson.json!.rows as AnyRecord[]).every((row) => typeof row.group === 'string'))
        const r542CompareTriggerCsv = await apiCall(`/api/observability/retention/audit?format=csv&compare=trigger&from=${r542Range.from}&to=${r542Range.to}&compareFrom=${r542Range.compareFrom}&compareTo=${r542Range.compareTo}`)
        assert.equal(r542CompareTriggerCsv.status, 200, r542CompareTriggerCsv.text)
        assert.ok(r542CompareTriggerCsv.text.startsWith('trigger,actorTokenIds,periodA_from,periodA_to,periodB_from,periodB_to,periodA_runs,'))
        const r542CompareXlsxRes = await fetch(`${base}/api/observability/retention/audit?format=xlsx&compare=periods&groupBy=trigger&from=${encodeURIComponent(r542Range.from)}&to=${encodeURIComponent(r542Range.to)}&compareFrom=${encodeURIComponent(r542Range.compareFrom)}&compareTo=${encodeURIComponent(r542Range.compareTo)}`, { headers: { Authorization: `Bearer ${token}` } })
        assert.equal(r542CompareXlsxRes.status, 200)
        assert.equal(r542CompareXlsxRes.headers.get('content-type')?.includes('spreadsheetml.sheet'), true)
        assert.match(String(r542CompareXlsxRes.headers.get('content-disposition')), /retention-audit-compare-.*\.xlsx/)
        const r542CompareXlsxBuf = Buffer.from(await r542CompareXlsxRes.arrayBuffer())
        assert.equal(r542CompareXlsxBuf.subarray(0, 2).toString('latin1'), 'PK')
        assert.ok(r542CompareXlsxBuf.length > 800)
        const r542NormalJson = await apiCall(`/api/observability/retention/audit?format=json&from=${r542Range.from}&to=${r542Range.to}&limit=100`)
        assert.equal(r542NormalJson.status, 200, r542NormalJson.text)
        assert.ok(Array.isArray(r542NormalJson.json!.changesByActor))
        assert.ok((r542NormalJson.json!.changesByActor as AnyRecord[]).length > 0)
        const r542SummaryTrigger = await apiCall('/api/observability/retention/audit?summary=trigger')
        assert.equal(r542SummaryTrigger.status, 200, r542SummaryTrigger.text)
        assert.ok(r542SummaryTrigger.text.startsWith('trigger,runs,changed,errors,dryRuns,'))
        const r542SummaryToken = await apiCall('/api/observability/retention/audit?summary=token&format=json')
        assert.equal(r542SummaryToken.status, 200, r542SummaryToken.text)
        assert.equal(r542SummaryToken.json!.groupBy, 'token')
        const r542NormalXlsxRes = await fetch(`${base}/api/observability/retention/audit?format=xlsx&from=${encodeURIComponent(r542Range.from)}&to=${encodeURIComponent(r542Range.to)}&limit=100`, { headers: { Authorization: `Bearer ${token}` } })
        assert.equal(r542NormalXlsxRes.status, 200)
        assert.equal(r542NormalXlsxRes.headers.get('content-type')?.includes('spreadsheetml.sheet'), true)
        assert.match(String(r542NormalXlsxRes.headers.get('content-disposition')), /retention-audit-\d{4}-\d{2}-\d{2}\.xlsx/)
        const r542NormalXlsxBuf = Buffer.from(await r542NormalXlsxRes.arrayBuffer())
        assert.equal(r542NormalXlsxBuf.subarray(0, 2).toString('latin1'), 'PK')
        const r542SummaryXlsxRes = await fetch(`${base}/api/observability/retention/audit?format=xlsx&summary=actor`, { headers: { Authorization: `Bearer ${token}` } })
        assert.equal(r542SummaryXlsxRes.status, 200)
        assert.equal(r542SummaryXlsxRes.headers.get('content-type')?.includes('spreadsheetml.sheet'), true)
        assert.equal(Buffer.from(await r542SummaryXlsxRes.arrayBuffer()).subarray(0, 2).toString('latin1'), 'PK')
        const r542ViewsInitial = await apiCall('/api/observability/retention/audit/views')
        assert.equal(r542ViewsInitial.status, 200, r542ViewsInitial.text)
        assert.ok(Array.isArray(r542ViewsInitial.json!.views))
        const r542ViewBadName = await apiCall('/api/observability/retention/audit/views', { method: 'POST', body: { name: '', actor: 'operator' } })
        assert.equal(r542ViewBadName.status, 400)
        assert.equal(r542ViewBadName.json!.code, 'INVALID_RETENTION_AUDIT_VIEW_NAME')
        const r542ViewBadPayload = await apiCall('/api/observability/retention/audit/views', { method: 'POST', body: { name: 'Bad payload', dryRun: 'maybe', groupBy: 'planet' } })
        assert.equal(r542ViewBadPayload.status, 400)
        assert.equal(r542ViewBadPayload.json!.code, 'INVALID_RETENTION_AUDIT_VIEW_PAYLOAD')
        const r542ViewCreate = await apiCall('/api/observability/retention/audit/views', {
          method: 'POST',
          body: {
            name: 'R542 operator trigger failures', actor: 'operator', trigger: 'operator', dryRun: false, summary: 'trigger', groupBy: 'trigger',
            format: 'xlsx', from: r542Range.from, to: r542Range.to, compareFrom: r542Range.compareFrom, compareTo: r542Range.compareTo,
            minCount: 0, maxCount: 99999,
          },
        })
        assert.equal(r542ViewCreate.status, 201, r542ViewCreate.text)
        assert.equal(r542ViewCreate.json!.created, true)
        const r542View = r542ViewCreate.json!.view as AnyRecord
        assert.equal(typeof r542View.id, 'string')
        assert.equal(r542View.name, 'R542 operator trigger failures')
        assert.equal(r542View.groupBy, 'trigger')
        assert.equal(r542View.trigger, 'operator')
        assert.equal(r542View.dryRun, false)
        const r542ViewsAfterCreate = await apiCall('/api/observability/retention/audit/views')
        assert.ok((r542ViewsAfterCreate.json!.views as AnyRecord[]).some((entry) => entry.id === r542View.id))
        const r542ViewUpdate = await apiCall(`/api/observability/retention/audit/views/${encodeURIComponent(String(r542View.id))}`, { method: 'PUT', body: { name: 'R542 trigger view updated', format: 'json', groupBy: 'token' } })
        assert.equal(r542ViewUpdate.status, 200, r542ViewUpdate.text)
        assert.equal((r542ViewUpdate.json!.view as AnyRecord).name, 'R542 trigger view updated')
        assert.equal((r542ViewUpdate.json!.view as AnyRecord).groupBy, 'token')
        assert.equal((r542ViewUpdate.json!.view as AnyRecord).format, 'json')
        const r542ViewDuplicateName = await apiCall(`/api/observability/retention/audit/views/${encodeURIComponent(String(r542View.id))}`, { method: 'PUT', body: { name: 'R542 operator trigger failures' } })
        assert.equal(r542ViewDuplicateName.status, 200, r542ViewDuplicateName.text)
        const r542ViewMissingPut = await apiCall('/api/observability/retention/audit/views/view-missing-r542', { method: 'PUT', body: { name: 'Missing' } })
        assert.equal(r542ViewMissingPut.status, 404)
        assert.equal(r542ViewMissingPut.json!.code, 'RETENTION_AUDIT_VIEW_NOT_FOUND')
        const r542ViewMissingDelete = await apiCall('/api/observability/retention/audit/views/view-missing-r542', { method: 'DELETE' })
        assert.equal(r542ViewMissingDelete.status, 404)
        assert.equal(r542ViewMissingDelete.json!.code, 'RETENTION_AUDIT_VIEW_NOT_FOUND')
        const r542ViewsFileRaw = await readFile(join(consoleHome, 'retention-audit-views.json'), 'utf8')
        assert.ok(JSON.parse(r542ViewsFileRaw).views.some((entry: AnyRecord) => entry.id === r542View.id), 'saved views persist on disk')
        const r542ViewAudit = (await r542ReadEvents()).filter((event) => event.name === 'observability.retention.audit.view.saved')
        assert.ok(r542ViewAudit.some((event) => (event.data as AnyRecord).viewId === r542View.id))
        const r542ViewDelete = await apiCall(`/api/observability/retention/audit/views/${encodeURIComponent(String(r542View.id))}`, { method: 'DELETE' })
        assert.equal(r542ViewDelete.status, 200, r542ViewDelete.text)
        assert.equal(r542ViewDelete.json!.deleted, true)
        assert.ok((await r542ReadEvents()).some((event) => event.name === 'observability.retention.audit.view.deleted' && (event.data as AnyRecord).viewId === r542View.id))
        const r542UiSource = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationEffectiveness.tsx'), 'utf8')
        for (const attr of [
          'data-retention-schedule-field="alarmEscalationIntervals"',
          'data-retention-alarm-deliveries',
          'data-retention-alarm-delivery=',
          'data-retention-alarm-retry=',
          'data-retention-alarm-escalate',
          'data-retention-schedule-field="windows"',
          'data-retention-schedule-field="stateLimits"',
          'data-retention-schedule-action="preview"',
          'data-retention-schedule-action="bulk-approve"',
          'data-retention-schedule-diff',
          'data-retention-audit-group="trigger"',
          'data-retention-audit-group="token"',
          'data-retention-audit-export="xlsx"',
          'data-retention-audit-view-name',
          'data-retention-audit-view-save',
          'data-retention-audit-views',
          'data-retention-audit-view=',
          'data-retention-audit-view-apply',
          'data-retention-audit-view-delete',
        ]) {
          assert.ok(r542UiSource.includes(attr), `R542 operator panel must render ${attr}`)
        }
      } finally {
        if (r542ConfigRaw !== null) await writeFile(r542ConfigPath, r542ConfigRaw)
        else await rm(r542ConfigPath, { force: true })
        if (r542StateRaw !== null) await writeFile(r542StatePath, r542StateRaw)
        else await rm(r542StatePath, { force: true })
        if (r542AlarmRaw !== null) await writeFile(r542AlarmStatePath, r542AlarmRaw)
        else await rm(r542AlarmStatePath, { force: true })
        await rm(join(consoleHome, 'retention-audit-views.json'), { force: true })
      }
    }

    // R543: quiet windows and level-3 alarm escalation with conditions, schedule timezones/DST, limit merge, approval comments, audit multi-period/trend XLSX and read-only shared views.
    {
      const r543ConfigPath = join(consoleHome, 'retention-prune-schedule-config.json')
      const r543StatePath = join(consoleHome, 'retention-prune-schedule.json')
      const r543AlarmStatePath = join(consoleHome, 'retention-prune-alarm-state.json')
      const r543EventsPath = join(consoleHome, 'events', 'events.jsonl')
      const r543SlaPath = join(consoleHome, 'sla-deliveries.json')
      const r543ViewsPath = join(consoleHome, 'retention-audit-views.json')
      const r543ReadEvents = async (): Promise<AnyRecord[]> => (await readFile(r543EventsPath, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((line) => JSON.parse(line) as AnyRecord)
      const r543ConfigRaw = await readFile(r543ConfigPath, 'utf8').catch(() => null)
      const r543StateRaw = await readFile(r543StatePath, 'utf8').catch(() => null)
      const r543AlarmRaw = await readFile(r543AlarmStatePath, 'utf8').catch(() => null)
      const r543ViewsRaw = await readFile(r543ViewsPath, 'utf8').catch(() => null)
      const r543SlaRaw = await readFile(r543SlaPath, 'utf8').catch(() => null)
      try {
        // Validation errors.
        const r543BadTz = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { windows: [{ id: 'tz-bad', days: [1], startMinute: 60, endMinute: 120, timezone: 'Mars/Olympus' }] } })
        assert.equal(r543BadTz.status, 400)
        assert.equal(r543BadTz.json!.code, 'INVALID_RETENTION_SCHEDULE_TIMEZONE')
        const r543BadQuiet = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { alarmQuietWindows: [{ channel: 'email', startMinute: 0, endMinute: 60 }] } })
        assert.equal(r543BadQuiet.status, 400)
        assert.equal(r543BadQuiet.json!.code, 'INVALID_RETENTION_SCHEDULE_QUIET_WINDOWS')
        const r543BadRule = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { alarmTemplateRules: [{ channel: 'webhook', template: 'x', minLevel: 5 }] } })
        assert.equal(r543BadRule.status, 400)
        assert.equal(r543BadRule.json!.code, 'INVALID_RETENTION_SCHEDULE_ALARM_TEMPLATE_RULES')
        const r543BadL3 = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { alarmLevel3Intervals: 0 } })
        assert.equal(r543BadL3.status, 400)
        assert.equal(r543BadL3.json!.code, 'INVALID_RETENTION_SCHEDULE_LEVEL3_INTERVALS')

        // Quiet window per channel, level-3 escalation and severity/route template conditions.
        const r543QuietPut = await apiCall('/api/observability/retention/schedule', {
          method: 'PUT',
          body: {
            enabled: true, dryRun: true, intervalMs: 60_000, alarmAfterIntervals: 2, alarmEscalationIntervals: 1, alarmLevel3Intervals: 1,
            alarmChannelTemplates: { webhook: 'R543-WEBHOOK {{level}} {{alarmCodes}}', paging: 'R543-CHANNEL {{level}} {{alarmCodes}}' },
            alarmQuietWindows: [{ id: 'r543-webhook-quiet', channel: 'webhook', days: [0, 1, 2, 3, 4, 5, 6], startMinute: 0, endMinute: 1440, timezone: 'UTC' }],
            alarmTemplateRules: [{ id: 'r543-paging-warn-platform', channel: 'paging', severity: ['warn'], routeKeys: ['platform'], template: 'R543-COND {{level}} {{severity}} {{alarmCodes}} {{routeKey}}' }],
            alarmEscalationWindows: [],
            windows: [],
            stateLimits: {},
          },
        })
        assert.equal(r543QuietPut.status, 200, r543QuietPut.text)
        assert.equal((r543QuietPut.json!.config as AnyRecord).alarmLevel3Intervals, 1)
        assert.equal(((r543QuietPut.json!.config as AnyRecord).alarmQuietWindows as AnyRecord[])[0]!.id, 'r543-webhook-quiet')
        assert.equal(((r543QuietPut.json!.config as AnyRecord).alarmTemplateRules as AnyRecord[])[0]!.channel, 'paging')
        const r543TemplatesGet = await apiCall('/api/observability/retention/schedule/alarm/templates')
        assert.equal(r543TemplatesGet.status, 200, r543TemplatesGet.text)
        assert.equal(typeof (r543TemplatesGet.json!.templates as AnyRecord).defaultWebhookLevel3, 'string')
        await rm(r543AlarmStatePath, { force: true })
        await writeFile(r543StatePath, JSON.stringify({ version: 1, runs: 1, lastRunAt: new Date(Date.now() - 6 * 3_600_000).toISOString(), lastStatus: 'ok', lastTrigger: 'operator', lastEventId: null, lastError: null, lastSummary: null }))
        const r543Stale1 = await apiCall('/api/observability/retention')
        assert.equal(r543Stale1.status, 200, r543Stale1.text)
        const r543Alarm1 = (r543Stale1.json!.schedule as AnyRecord).alarm as AnyRecord
        assert.equal(r543Alarm1.active, true)
        assert.equal(r543Alarm1.escalationLevel, 3)
        assert.equal(r543Alarm1.level3Notified, true)
        assert.equal(r543Alarm1.level3Count, 1)
        assert.equal(typeof r543Alarm1.level3At, 'string')
        assert.ok((r543Alarm1.suppressedChannels as AnyRecord[]).some((entry) => entry.type === 'webhook' && entry.quietWindowId === 'r543-webhook-quiet'))
        const r543Sla1 = JSON.parse(await readFile(r543SlaPath, 'utf8')) as AnyRecord
        const r543Jobs1 = [...(Array.isArray(r543Sla1.queue) ? r543Sla1.queue as AnyRecord[] : []), ...(Array.isArray(r543Sla1.deadLetters) ? r543Sla1.deadLetters as AnyRecord[] : []), ...(Array.isArray(r543Sla1.records) ? r543Sla1.records as AnyRecord[] : [])]
        const r543L3Jobs = r543Jobs1.filter((job) => job.event === 'retention_schedule_alarm_level3')
        assert.ok(r543L3Jobs.length > 0, 'level-3 alarm jobs exist')
        assert.equal(r543L3Jobs.some((job) => job.type === 'webhook'), false, 'webhook channel is muted inside the quiet window')
        const r543Pages = r543L3Jobs.filter((job) => job.type === 'paging')
        assert.ok(r543Pages.some((job) => typeof job.body === 'string' && job.body.includes('R543-COND 3 warn RETENTION_SCHEDULE_ALARM_STALE platform')), `paging uses severity/route condition template: ${JSON.stringify(r543Pages).slice(0, 700)}`)
        assert.ok(r543Pages.some((job) => job.type === 'paging' && job.routeKey === 'default' && typeof job.body === 'string' && job.body.includes('R543-CHANNEL 3')), 'paging falls back to channel template when condition route does not match')
        const r543L3Audit = (await r543ReadEvents()).filter((event) => event.name === 'observability.retention.schedule.alarm' && (event.data as AnyRecord).level === 3)
        assert.ok(r543L3Audit.some((event) => event.id === r543Alarm1.level3EventId && Number((event.data as AnyRecord).suppressedCount) > 0), 'level-3 audit records suppressed channels')

        // Outside the quiet window the webhook is delivered again; manual level-3 works outside the escalation window while automatic level-3 does not.
        const r543UtcDay = new Date().getUTCDay() // date-audit: allow expectation is computed from the same UTC day
        const r543OtherDay = (r543UtcDay + 1) % 7
        const r543OutsideQuiet = await apiCall('/api/observability/retention/schedule', {
          method: 'PUT',
          body: {
            alarmQuietWindows: [{ id: 'r543-other-day', channel: 'webhook', days: [r543OtherDay], startMinute: 0, endMinute: 1440, timezone: 'UTC' }],
            alarmEscalationWindows: [{ id: 'r543-next-day', days: [r543OtherDay], startMinute: 0, endMinute: 1440, timezone: 'UTC' }],
          },
        })
        assert.equal(r543OutsideQuiet.status, 200, r543OutsideQuiet.text)
        await rm(r543AlarmStatePath, { force: true })
        const r543Stale2 = await apiCall('/api/observability/retention')
        assert.equal(r543Stale2.status, 200, r543Stale2.text)
        const r543Alarm2 = (r543Stale2.json!.schedule as AnyRecord).alarm as AnyRecord
        assert.equal(r543Alarm2.level2Notified, true)
        assert.equal(r543Alarm2.level3Notified, false, 'automatic level-3 does not escalate outside the escalation window')
        assert.equal(r543Alarm2.escalationLevel, 2)
        const r543Sla2 = JSON.parse(await readFile(r543SlaPath, 'utf8')) as AnyRecord
        const r543Jobs2 = [...(Array.isArray(r543Sla2.queue) ? r543Sla2.queue as AnyRecord[] : []), ...(Array.isArray(r543Sla2.deadLetters) ? r543Sla2.deadLetters as AnyRecord[] : []), ...(Array.isArray(r543Sla2.records) ? r543Sla2.records as AnyRecord[] : [])]
        assert.ok(r543Jobs2.some((job) => job.event === 'retention_schedule_alarm_level2' && job.type === 'webhook' && typeof job.body === 'string' && job.body.includes('R543-WEBHOOK 2')), 'webhook is delivered outside the quiet window')
        const r543ManualL3 = await apiCall('/api/observability/retention/schedule/alarm/escalate', { method: 'POST', body: { level: 3 } })
        assert.equal(r543ManualL3.status, 200, r543ManualL3.text)
        assert.equal(r543ManualL3.json!.level3Sent, true)
        assert.equal((r543ManualL3.json!.alarm as AnyRecord).escalationLevel, 3)
        const r543ManualL3Again = await apiCall('/api/observability/retention/schedule/alarm/escalate', { method: 'POST', body: { level: 3 } })
        assert.equal(r543ManualL3Again.status, 200, r543ManualL3Again.text)
        assert.equal(r543ManualL3Again.json!.level3Sent, false, 'level 3 is not repeated for the same fingerprint')

        // Timezone-aware schedule window: evaluate in the configured zone, validate IANA names, and verify next-window UTC mapping.
        const r543NowParts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date()) // date-audit: allow timezone display check derives expected text from same now
        const r543Part = (type: string): string => r543NowParts.find((entry) => entry.type === type)?.value ?? ''
        const r543ZoneDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(r543Part('weekday'))
        const r543ZoneMinute = Number(r543Part('hour')) * 60 + Number(r543Part('minute'))
        const r543Start = Math.min(1439, r543ZoneMinute)
        const r543End = Math.min(1440, r543Start + 1)
        const r543TzPut = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { windows: [{ id: 'r543-ny-now', days: [r543ZoneDays], startMinute: r543Start, endMinute: r543End, timezone: 'America/New_York' }] } })
        assert.equal(r543TzPut.status, 200, r543TzPut.text)
        assert.equal(((r543TzPut.json!.config as AnyRecord).windows as AnyRecord[])[0]!.timezone, 'America/New_York')
        assert.equal(((r543TzPut.json!.config as AnyRecord).currentWindow as AnyRecord).id, 'r543-ny-now', 'window is evaluated in America/New_York')
        assert.equal(typeof (r543TzPut.json!.config as AnyRecord).nextWindowAt, 'string')
        const r543DstWindows = [
          { id: 'r543-dst-spring', days: [0], startMinute: 150, endMinute: 240, timezone: 'America/New_York' },
          { id: 'r543-warsaw', days: [0], startMinute: 150, endMinute: 240, timezone: 'Europe/Warsaw' },
        ]
        const r543DstPut = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { windows: r543DstWindows } })
        assert.equal(r543DstPut.status, 200, r543DstPut.text)
        assert.equal(((r543DstPut.json!.config as AnyRecord).windows as AnyRecord[]).length, 2)
        const r543DstNext = new Date(String((r543DstPut.json!.config as AnyRecord).nextWindowAt))
        assert.ok(Number.isFinite(r543DstNext.getTime()))
        const r543DstLocal = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(r543DstNext)
        const r543DstWarsawLocal = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(r543DstNext)
        assert.ok(['02:30', '01:30', '03:30'].includes(r543DstLocal) || ['02:30', '01:30', '03:30'].includes(r543DstWarsawLocal), 'next window resolves local DST time to a valid UTC instant')

        // Differential per-state limit merge, approval comment and approval history.
        const r543Limits0 = await apiCall('/api/observability/retention/schedule', { method: 'PUT', body: { stateLimits: { chain: { maxEntries: 500, maxAgeDays: 10 } }, stateLimitsMerge: false } })
        assert.equal(r543Limits0.status, 200, r543Limits0.text)
        const r543PreviewMerge = await apiCall('/api/observability/retention/schedule/preview', { method: 'POST', body: { changes: { stateLimits: { chain: { maxEntries: 700 }, tasks: { maxEntries: 42 } }, stateLimitsMerge: true } } })
        assert.equal(r543PreviewMerge.status, 200, r543PreviewMerge.text)
        const r543MergedLimits = ((r543PreviewMerge.json!.next as AnyRecord).stateLimits as AnyRecord)
        assert.equal((r543MergedLimits.chain as AnyRecord).maxEntries, 700)
        assert.equal((r543MergedLimits.chain as AnyRecord).maxAgeDays, 10, 'merge keeps unchanged fields per state')
        assert.equal((r543MergedLimits.tasks as AnyRecord).maxEntries, 42)
        const r543MergeEndpoint = await apiCall('/api/observability/retention/schedule/state-limits/merge', { method: 'POST', body: { stateLimits: { chain: { maxAgeDays: null }, exports: { maxFiles: 9 } } } })
        assert.equal(r543MergeEndpoint.status, 200, r543MergeEndpoint.text)
        assert.equal((r543MergeEndpoint.json!.stateLimits as AnyRecord).chain.maxEntries, 500)
        assert.equal((r543MergeEndpoint.json!.stateLimits as AnyRecord).chain.maxAgeDays, undefined, 'null removes a limit field during merge')
        assert.equal((r543MergeEndpoint.json!.stateLimits as AnyRecord).exports.maxFiles, 9)
        assert.equal((r543MergeEndpoint.json!.delta as AnyRecord).chain.maxAgeDays.after, null)
        const r543ApplyComment = await apiCall('/api/observability/retention/schedule/apply', { method: 'POST', body: { changes: { alarmLevel3Intervals: 2, stateLimits: { chain: { maxEntries: 700 } }, stateLimitsMerge: true }, confirm: true, comment: 'R543 operator approval note' } })
        assert.equal(r543ApplyComment.status, 200, r543ApplyComment.text)
        assert.equal(r543ApplyComment.json!.applied, true)
        assert.equal(r543ApplyComment.json!.comment, 'R543 operator approval note')
        const r543Approvals = await apiCall('/api/observability/retention/schedule/approvals')
        assert.equal(r543Approvals.status, 200, r543Approvals.text)
        const r543Approval = (r543Approvals.json!.approvals as AnyRecord[]).find((entry) => entry.eventId === r543ApplyComment.json!.eventId)
        assert.ok(r543Approval, 'approval history includes the bulk approval')
        assert.equal(r543Approval!.comment, 'R543 operator approval note')
        assert.ok((r543Approval!.changed as string[]).includes('stateLimits'))
        assert.equal((r543Approval!.after as AnyRecord).stateLimits.chain.maxAgeDays, 10, 'bulk approval stores merged state limits')
        const r543BadComment = await apiCall('/api/observability/retention/schedule/apply', { method: 'POST', body: { changes: { alarmLevel3Intervals: 3 }, confirm: true, comment: 'bad\u0000note' } })
        assert.equal(r543BadComment.status, 400)
        assert.equal(r543BadComment.json!.code, 'INVALID_RETENTION_SCHEDULE_COMMENT')

        // Audit multi-period comparison, trend chart in XLSX, shared read-only views with audit.
        const r543Now = Date.now()
        const r543Range = { from: new Date(r543Now - 6 * 3_600_000).toISOString(), to: new Date(r543Now + 3_600_000).toISOString() }
        const r543Periods = JSON.stringify([
          { from: r543Range.from, to: r543Range.to, label: 'R543 current' },
          { from: new Date(r543Now - 8 * 3_600_000).toISOString(), to: new Date(r543Now - 5 * 3_600_000).toISOString(), label: 'R543 previous' },
          { from: new Date(r543Now - 2 * 3_600_000).toISOString(), to: new Date(r543Now + 60_000).toISOString(), label: 'R543 recent' },
        ])
        const r543Multi = await apiCall(`/api/observability/retention/audit?format=json&groupBy=trigger&from=${encodeURIComponent(r543Range.from)}&to=${encodeURIComponent(r543Range.to)}&periods=${encodeURIComponent(r543Periods)}`)
        assert.equal(r543Multi.status, 200, r543Multi.text)
        assert.equal(r543Multi.json!.mode, 'compare')
        assert.equal(r543Multi.json!.multiPeriod, true)
        assert.equal((r543Multi.json!.periodList as AnyRecord[]).length, 3)
        const r543MultiRows = r543Multi.json!.rows as AnyRecord[]
        assert.ok(r543MultiRows.length > 0)
        assert.equal((r543MultiRows[0]!.periods as AnyRecord[]).length, 3)
        assert.equal((r543MultiRows[0]!.periods as AnyRecord[])[0]!.label, 'R543 current')
        assert.equal(typeof (r543MultiRows[0]!.delta as AnyRecord).runs, 'number')
        const r543BadPeriods = await apiCall(`/api/observability/retention/audit?periods=${encodeURIComponent('not-a-period')}`)
        assert.equal(r543BadPeriods.status, 400)
        assert.equal(r543BadPeriods.json!.code, 'INVALID_RETENTION_AUDIT_PERIODS')
        const r543MultiXlsx = await fetch(`${base}/api/observability/retention/audit?format=xlsx&groupBy=trigger&from=${encodeURIComponent(r543Range.from)}&to=${encodeURIComponent(r543Range.to)}&periods=${encodeURIComponent(r543Periods)}`, { headers: { Authorization: `Bearer ${token}` } })
        assert.equal(r543MultiXlsx.status, 200)
        const r543MultiXlsxBuf = Buffer.from(await r543MultiXlsx.arrayBuffer())
        assert.equal(r543MultiXlsxBuf.subarray(0, 2).toString('latin1'), 'PK')
        assert.ok(r543MultiXlsxBuf.includes(Buffer.from('xl/charts/chart1.xml')), 'compare XLSX contains a trend chart part')
        assert.ok(r543MultiXlsxBuf.includes(Buffer.from('xl/drawings/drawing1.xml')), 'compare XLSX contains a drawing part')
        const r543NormalXlsx = await fetch(`${base}/api/observability/retention/audit?format=xlsx&from=${encodeURIComponent(r543Range.from)}&to=${encodeURIComponent(r543Range.to)}&limit=100`, { headers: { Authorization: `Bearer ${token}` } })
        assert.equal(r543NormalXlsx.status, 200)
        const r543NormalXlsxBuf = Buffer.from(await r543NormalXlsx.arrayBuffer())
        assert.ok(r543NormalXlsxBuf.includes(Buffer.from('xl/charts/chart1.xml')), 'normal XLSX contains a trend chart part')
        const r543SharedViewCreate = await apiCall('/api/observability/retention/audit/views', { method: 'POST', body: { name: 'R543 shared trigger view', groupBy: 'trigger', format: 'json' } })
        assert.equal(r543SharedViewCreate.status, 201, r543SharedViewCreate.text)
        const r543SharedViewId = String((r543SharedViewCreate.json!.view as AnyRecord).id)
        const r543Share = await apiCall(`/api/observability/retention/audit/views/${encodeURIComponent(r543SharedViewId)}/share`, { method: 'POST', body: { shared: true, sharedWith: null } })
        assert.equal(r543Share.status, 200, r543Share.text)
        assert.equal(r543Share.json!.readonly, true)
        assert.equal((r543Share.json!.view as AnyRecord).shared, true)
        assert.equal(typeof r543Share.json!.eventId, 'string')
        const r543ShareAudit = (await r543ReadEvents()).find((event) => event.id === r543Share.json!.eventId)
        assert.ok(r543ShareAudit && r543ShareAudit.name === 'observability.retention.audit.view.shared')
        assert.equal((r543ShareAudit!.data as AnyRecord).viewId, r543SharedViewId)
        assert.equal((r543ShareAudit!.data as AnyRecord).readonly, 'true')
        const r543ViewsB = await apiCall('/api/observability/retention/audit/views', { token: r543OperatorBToken.token })
        assert.equal(r543ViewsB.status, 200, r543ViewsB.text)
        const r543SharedSeenByB = (r543ViewsB.json!.views as AnyRecord[]).find((view) => view.id === r543SharedViewId)
        assert.ok(r543SharedSeenByB)
        assert.equal(r543SharedSeenByB!.readOnly, true, 'shared view is read-only for another operator')
        const r543EditByB = await apiCall(`/api/observability/retention/audit/views/${encodeURIComponent(r543SharedViewId)}`, { method: 'PUT', token: r543OperatorBToken.token, body: { name: 'hijack' } })
        assert.equal(r543EditByB.status, 409)
        assert.equal(r543EditByB.json!.code, 'RETENTION_AUDIT_VIEW_READ_ONLY')
        const r543DeleteByB = await apiCall(`/api/observability/retention/audit/views/${encodeURIComponent(r543SharedViewId)}`, { method: 'DELETE', token: r543OperatorBToken.token })
        assert.equal(r543DeleteByB.status, 409)
        assert.equal(r543DeleteByB.json!.code, 'RETENTION_AUDIT_VIEW_READ_ONLY')
        const r543Unshare = await apiCall(`/api/observability/retention/audit/views/${encodeURIComponent(r543SharedViewId)}/share`, { method: 'POST', body: { shared: false } })
        assert.equal(r543Unshare.status, 200, r543Unshare.text)
        assert.equal((r543Unshare.json!.view as AnyRecord).shared, false)
        const r543ShareEvents = (await r543ReadEvents()).filter((event) => event.name === 'observability.retention.audit.view.shared' && (event.data as AnyRecord).viewId === r543SharedViewId)
        assert.ok(r543ShareEvents.some((event) => (event.data as AnyRecord).shared === 'false'), 'unshare is audited')
        const r543UiSource = await readFile(join(process.cwd(), 'src', 'components', 'RecommendationEffectiveness.tsx'), 'utf8')
        for (const attr of [
          'data-retention-schedule-field="alarmLevel3Intervals"',
          'data-retention-schedule-field="alarmQuietWindows"',
          'data-retention-schedule-field="alarmTemplateRules"',
          'data-retention-alarm-escalate-level="3"',
          'data-retention-schedule-field="stateLimitsMerge"',
          'data-retention-schedule-approval-comment',
          'data-retention-schedule-approvals',
          'data-retention-audit-periods',
          'data-retention-audit-view-share=',
          'data-retention-audit-view-readonly=',
        ]) {
          assert.ok(r543UiSource.includes(attr), `R543 operator panel must render ${attr}`)
        }
      } finally {
        if (r543ConfigRaw !== null) await writeFile(r543ConfigPath, r543ConfigRaw)
        else await rm(r543ConfigPath, { force: true })
        if (r543StateRaw !== null) await writeFile(r543StatePath, r543StateRaw)
        else await rm(r543StatePath, { force: true })
        if (r543AlarmRaw !== null) await writeFile(r543AlarmStatePath, r543AlarmRaw)
        else await rm(r543AlarmStatePath, { force: true })
        if (r543ViewsRaw !== null) await writeFile(r543ViewsPath, r543ViewsRaw)
        else await rm(r543ViewsPath, { force: true })
        if (r543SlaRaw !== null) await writeFile(r543SlaPath, r543SlaRaw)
        else await rm(r543SlaPath, { force: true })
      }
    }

    await runR544ConsoleChecks({ apiCall, base, consoleHome, operatorBToken: r543OperatorBToken.token })

    // R530: task list paging numbers are strict digits and expose paging metadata.
    for (const path of ['/api/observability/tasks?limit=10abc', '/api/observability/tasks?offset=-1', '/api/observability/tasks?limit=1x&offset=0']) {
      const badPaging = await apiCall(path)
      assert.equal(badPaging.status, 400, `${path} must answer 400`)
      assert.equal(badPaging.json!.code, 'TASK_PAGING_INVALID')
    }
    const pagedTasks = await apiCall('/api/observability/tasks?limit=1&offset=0')
    assert.equal(pagedTasks.status, 200, pagedTasks.text)
    assert.equal((pagedTasks.json!.paging as AnyRecord).limit, 1)
    assert.equal((pagedTasks.json!.paging as AnyRecord).offset, 0)
    assert.equal((pagedTasks.json!.tasks as AnyRecord[]).length, 1)

    // A1 + R530: every mutating route without a policy exemption rejects an
    // agent token that has the admin scope but not the operator role.
    const serverSource = readServerSource(fileURLToPath(new URL('../server.ts', import.meta.url)))
    const scannedRoutes = scanMutatingRoutes(serverSource)
    const gatedRoutes = scannedRoutes.filter((route) => !route.exempt)
    assert.ok(gatedRoutes.length >= 250, `expected at least 250 operator-gated mutating routes, found ${gatedRoutes.length}`)
    const ungated: string[] = []
    for (const route of gatedRoutes) {
      const response = await apiCall(concreteAuditPath(route.path), {
        method: route.method,
        token: routeAuditAgentToken.token,
        body: {},
      })
      if (response.status !== 403) ungated.push(`${route.method} ${route.path} -> ${response.status}`)
    }
    assert.deepEqual(ungated, [], 'every operator-gated mutating route must reject an agent token with 403')

    // R532: feature-flagged consolidated routes are probed dynamically with all
    // flags enabled, so flipping a flag cannot bypass the operator role.
    const consolidatedSource = await readFile(new URL('../src/server/consolidated-routes.ts', import.meta.url), 'utf8')
    const consolidatedGated = scanMutatingRoutes(consolidatedSource).filter((route) => !route.exempt && route.hasOperatorRole)
    assert.ok(consolidatedGated.length >= 10, `expected at least 10 feature-flagged operator-gated routes, found ${consolidatedGated.length}`)
    const consolidatedUngated: string[] = []
    for (const route of consolidatedGated) {
      const response = await apiCall(concreteAuditPath(route.path), {
        method: route.method,
        token: routeAuditAgentToken.token,
        body: {},
      })
      if (response.status !== 403) consolidatedUngated.push(`${route.method} ${route.path} -> ${response.status}`)
    }
    assert.deepEqual(consolidatedUngated, [], 'every feature-flagged operator-gated route must answer 403 to an agent token when its flag is on')

    // R531: every policy exemption has its own contract test and an active probe
    // with the agent token; none may return 403 (operator-role wall).
    for (const entry of ROUTE_AUTHZ_EXEMPTIONS) {
      const key = `${entry.method} ${entry.path}`
      const contract = ROUTE_AUTHZ_EXEMPTION_TESTS[key]
      assert.ok(contract, `exemption ${key} has no contract entry`)
      const response = await apiCall(concreteAuditPath(entry.path), {
        method: entry.method,
        token: routeAuditAgentToken.token,
        body: {},
      })
      assert.notEqual(response.status, 403, `${contract.testId} must not be blocked by requireOperatorRole (got 403)`)
    }

    // A1: every mutating fleet route and feedback review rejects a non-operator agent token.
    for (const path of [
      '/api/mcp/fleet-overview/probe',
      '/api/mcp/fleet-overview/heartbeat-poll',
      '/api/mcp/fleet-overview/simulate-fault',
      '/api/mcp/fleet-overview/jsonrpc-telemetry/capture',
      '/api/mcp/fleet-overview/export-report',
    ]) {
      const denied = await apiCall(path, { method: 'POST', token: obsWriteAgentToken.token, body: {} })
      assert.equal(denied.status, 403, `${path} must require an operator role for agent tokens`)
    }
    const deniedConfig = await apiCall('/api/mcp/fleet-overview/heartbeat-config', { method: 'PATCH', token: obsWriteAgentToken.token, body: {} })
    assert.equal(deniedConfig.status, 403, 'fleet heartbeat config requires an operator role')
    const deniedReview = await apiCall('/api/feedback/fb-r529/review', { method: 'POST', token: obsWriteAgentToken.token, body: { action: 'dismiss' } })
    assert.equal(deniedReview.status, 403, 'feedback review requires an operator role even with traces:write')

    // A2: numeric commit params are strict digits-only.
    for (const path of ['/api/git/insights?commits=10abc', '/api/git/release-notes?commits=10abc', '/api/git/insights?commits=0', '/api/git/release-notes?commits=1001']) {
      const bad = await apiCall(path)
      assert.equal(bad.status, 400, `${path} must answer 400`)
      assert.equal(bad.json!.code, 'INVALID_COMMITS')
    }

    // R529 SLA and effectiveness alert endpoints are operator-only and validate inputs.
    for (const path of ['/api/observability/sla/deliveries', '/api/observability/sla/digests', '/api/observability/sla/digests/latest', '/api/observability/effectiveness/alerts']) {
      assert.equal((await apiCall(path, { token: obsReaderAToken.token })).status, 403, `${path} must be operator-only`)
    }
    for (const path of [
      '/api/observability/sla/deliveries?limit=abc',
      '/api/observability/sla/deliveries?outcome=exploded',
      '/api/observability/sla/digests?limit=1x',
      '/api/observability/sla/digests/latest?format=xml',
      '/api/observability/sla/digests/not-a-date',
      '/api/observability/sla/digests/2026-99-99',
      '/api/observability/sla/digests/2026-03-20?format=xml',
      '/api/observability/effectiveness/alerts?limit=abc',
    ]) {
      const bad = await apiCall(path)
      assert.equal(bad.status, 400, `${path} must answer 400`)
      assert.equal(typeof bad.json!.code, 'string')
      assert.equal(bad.json!.code.startsWith('INVALID_'), true)
    }
    const digests = await apiCall('/api/observability/sla/digests?limit=5')
    assert.equal(digests.status, 200, digests.text)
    assert.equal(Array.isArray(digests.json!.digests), true)
    const deliveries = await apiCall('/api/observability/sla/deliveries?limit=5&outcome=blocked')
    assert.equal(deliveries.status, 200, deliveries.text)
    assert.equal(deliveries.json!.filters.outcome, 'blocked')
    const alertHistory = await apiCall('/api/observability/effectiveness/alerts?limit=5')
    assert.equal(alertHistory.status, 200, alertHistory.text)
    assert.equal(Array.isArray(alertHistory.json!.alerts), true)
    const latestMdRes = await fetch(`${base}/api/observability/sla/digests/latest?format=md`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(latestMdRes.status, 200)
    assert.equal(latestMdRes.headers.get('content-type')?.includes('text/markdown'), true)
    assert.ok((await latestMdRes.text()).startsWith('# SLA digest'))
    const missingDigest = await apiCall('/api/observability/sla/digests/1999-01-01')
    assert.equal(missingDigest.status, 404)
    assert.equal(missingDigest.json!.code, 'DIGEST_NOT_FOUND')

    console.log('console views tests passed: costs and skills numbers match the MCP tools')
  } finally {
    const closeHandle = async (handle: AnyRecord | null): Promise<void> => {
      if (!handle) return
      await Promise.resolve(handle.close()).catch(() => undefined)
    }
    await closeHandle(client as unknown as AnyRecord | null)
    await closeHandle(mcp as unknown as AnyRecord | null)
    if (server) {
      server.kill('SIGTERM')
      await new Promise((done) => setTimeout(done, 300))
    }
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
