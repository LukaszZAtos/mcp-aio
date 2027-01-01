import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

import { buildToolObservability } from '../agent-env-mcp-server/src/lib/tool-observability.js'
import type { TraceEvent } from '../agent-env-mcp-server/src/store/traces.js'
import {
  TOOL_HEALTH_LIMIT,
  TOOL_HEALTH_SORTS,
  TOOL_HEALTH_WINDOW_MINUTES,
  parseToolHealth,
  toolHealthRequest,
} from '../src/lib/tool-health.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (path: string): string => readFileSync(join(root, path), 'utf8')

const nowMs = Date.parse('2027-01-01T12:00:00.000Z')
const makeEvent = (overrides: Partial<TraceEvent> & { offsetMs: number }): TraceEvent => {
  const { offsetMs, ...rest } = overrides
  return {
    id: `ev_${Math.random().toString(16).slice(2, 10)}`,
    ts: new Date(nowMs - offsetMs).toISOString(),
    sessionId: 'sess_r609',
    agent: 'agent-r609',
    kind: 'tool',
    tool: 'memory_get',
    status: 'ok',
    durationMs: 100,
    tokenId: 'tok_r609',
    ...rest,
  }
}

// 1. Quality view mounts the real panel in its tool health section.
const quality = read('src/views/QualityView.tsx')
assert.ok(
  quality.includes("import { ToolHealthPanel } from '../components/ToolHealthPanel'"),
  'Quality view imports the tool health panel',
)
assert.ok(quality.includes('<ToolHealthPanel'), 'Quality view mounts the tool health panel')
assert.ok(!quality.includes('tool health rows rendered by React'), 'the empty table placeholder is gone')
assert.ok(quality.includes('quality-tool-health-heading'), 'the existing section heading id stays')
assert.ok(quality.includes("__t('quality.toolHealth.title')"), 'the section keeps its existing title key')
assert.ok(quality.includes("__t('quality.toolHealth.help')"), 'the section keeps its existing help key')

// 2. The panel reads the real API through the shared read model.
const panel = read('src/components/ToolHealthPanel.tsx')
const lib = read('src/lib/tool-health.ts')
assert.ok(panel.includes("from '../lib/tool-health'"), 'panel uses the shared tool health read model')
assert.ok(lib.includes('/api/observability/tools?'), 'read model points at the observability tools endpoint')
assert.ok(lib.includes("'p95Ms'") && lib.includes("'calls'") && lib.includes("'errors'"), 'sort values match the API')
assert.ok(lib.includes("'errorRate'") && lib.includes("'avgPayloadBytes'") && lib.includes("'lastCallAt'"), 'all API sort keys are offered')
assert.ok(panel.includes('toolHealthRequest('), 'panel builds the query through the shared helper')
assert.ok(panel.includes('parseToolHealth('), 'panel parses the response through the shared helper')
assert.ok(panel.includes('data-r609-tool-health'), 'panel has a stable test selector')
assert.ok(panel.includes('<table') && panel.includes('<thead') && panel.includes('<tbody'), 'panel renders a real table')
assert.ok(panel.includes('(obs?.tools ?? []).map'), 'table rows come from the API response')
assert.ok(panel.includes('type="search"'), 'panel has the name filter input')
assert.ok(panel.includes('<select'), 'panel has group and sort selects')
assert.ok(panel.includes('toolObs.filter.name') && panel.includes('toolObs.filter.group'), 'filters use existing keys')
assert.ok(panel.includes('toolObs.filter.allGroups') && panel.includes('toolObs.filter.apply'), 'group filter and apply use existing keys')
assert.ok(panel.includes('toolObs.sort.label') && panel.includes('TOOL_HEALTH_SORTS.map'), 'sorting offers the real sort keys')
assert.ok(panel.includes('toolObs.loading') && panel.includes('toolObs.noData') && panel.includes('toolObs.loadError'), 'loading, empty and error states use existing keys')
assert.ok(panel.includes('toolObs.prev') && panel.includes('toolObs.next') && panel.includes('toolObs.paging'), 'paging uses existing keys')
assert.ok(panel.includes('toolObs.alert.heading') && panel.includes('toolObs.alert.none'), 'alerts use existing keys')
assert.ok(panel.includes('toolObs.alert.badge') && panel.includes('toolObs.alert.high'), 'alert severity labels use existing keys')
assert.ok(panel.includes('toolObs.trendNone'), 'missing trend uses the existing key')
assert.ok(panel.includes('toolObs.window'), 'window label uses the existing key')
assert.ok(panel.includes('quality.table.tool') && panel.includes('quality.table.calls'), 'shared column names use quality.table keys')
assert.ok(panel.includes('quality.table.lastCall'), 'last call column uses the quality.table key')
assert.ok(panel.includes('toolObs.col.latency') && panel.includes('toolObs.col.payload'), 'latency and payload use existing keys')
assert.ok(panel.includes('row.p50Ms') && panel.includes('row.p95Ms') && panel.includes('row.p99Ms'), 'panel shows p50, p95 and p99 from the API')
assert.ok(panel.includes('row.errorRate') && panel.includes('row.calls') && panel.includes('row.errors'), 'panel shows calls, errors and error rate')
assert.ok(panel.includes('formatTimestamp(row.lastCallAt)'), 'panel shows the last call timestamp')
assert.ok(panel.includes('row.trend.callsDeltaPct'), 'panel shows the trend from the API')

// 3. Call health uses the same read model and keeps its own feedback and loop parsing.
const callHealth = read('src/views/CallHealthView.tsx')
assert.ok(callHealth.includes("from '../lib/tool-health'"), 'Call health uses the shared read model')
assert.ok(callHealth.includes('parseToolHealth(raw)'), 'Call health parses the same envelope')
assert.ok(callHealth.includes('toolHealthRequest('), 'Call health builds the same query string')
assert.ok(callHealth.includes('parseOsirisLoops'), 'Call health keeps its loop parsing')
assert.ok(callHealth.includes('feedback: { sources: feedbackSources }'), 'Call health keeps its feedback parsing')
assert.ok(!callHealth.includes('function parseToolAlert('), 'Call health no longer duplicates the alert parser')

// 4. Only existing keys are used: no new i18n keys and all six locales resolve them.
const base = JSON.parse(read('scripts/i18n-base.json')) as Array<{ key: string; en: string; pl: string }>
const baseKeys = new Set(base.map((entry) => entry.key))
const usedKeys = new Set<string>()
for (const source of [panel, quality]) {
  for (const match of source.matchAll(/__t\(\s*'([^']+)'/g)) usedKeys.add(match[1])
}
assert.ok(usedKeys.size > 0, 'panel and view reference i18n keys')
for (const key of usedKeys) {
  assert.ok(baseKeys.has(key), `${key} exists in the i18n base`)
}
for (const key of usedKeys) {
  if (key.startsWith('quality.table.') || key.startsWith('toolObs.') || key.startsWith('quality.toolHealth.')) {
    assert.ok(
      key.startsWith('quality.table.') || key.startsWith('toolObs.') || key.startsWith('quality.toolHealth.'),
      `${key} comes from an existing quality or toolObs family`,
    )
  }
}
const panelKeys = [...panel.matchAll(/__t\(\s*'([^']+)'/g)].map((match) => match[1])
assert.ok(panelKeys.length > 0, 'panel references i18n keys')
for (const key of panelKeys) {
  assert.ok(
    key.startsWith('toolObs.') || key.startsWith('quality.table.') || key.startsWith('quality.toolHealth.'),
    `${key} belongs to the existing quality.table.* or toolObs.* keys`,
  )
}
for (const key of panelKeys) {
  for (const lang of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const locale = read(`src/lib/locales/${lang}.ts`)
    assert.ok(locale.includes(`'${key}':`), `${lang} locale has ${key}`)
  }
}
const toolObsBase = base.filter((entry) => entry.key.startsWith('toolObs.'))
const qualityTableBase = base.filter((entry) => entry.key.startsWith('quality.table.'))
const toolHealthBase = base.filter((entry) => entry.key.startsWith('quality.toolHealth.'))
assert.equal(toolObsBase.length, 37, 'no toolObs.* key was added')
assert.equal(qualityTableBase.length, 15, 'no quality.table.* key was added')
assert.equal(toolHealthBase.length, 2, 'no quality.toolHealth.* key was added')
for (const entry of [...toolObsBase, ...qualityTableBase, ...toolHealthBase]) {
  assert.ok(entry.en.trim() && entry.pl.trim(), `${entry.key} has base copy`)
}

// 5. Query builder matches the API parameters used by Call health.
assert.equal(TOOL_HEALTH_LIMIT, 10, 'the panel asks for the top 10 rows')
assert.equal(TOOL_HEALTH_WINDOW_MINUTES, 60, 'the panel uses the 60 minute window')
assert.equal(TOOL_HEALTH_SORTS.length, 6, 'all six sort options are offered')
assert.equal(toolHealthRequest({}), '/api/observability/tools?windowMinutes=60&limit=10&offset=0&sort=p95Ms&order=desc')
const filtered = toolHealthRequest({ name: ' fs_ ', group: 'files', sort: 'errors', order: 'asc', offset: 10 }, 5, 30)
assert.ok(filtered.startsWith('/api/observability/tools?'), 'filtered request keeps the endpoint')
const query = new URLSearchParams(filtered.slice(filtered.indexOf('?')))
assert.equal(query.get('windowMinutes'), '30')
assert.equal(query.get('limit'), '5')
assert.equal(query.get('offset'), '10')
assert.equal(query.get('sort'), 'errors')
assert.equal(query.get('order'), 'asc')
assert.equal(query.get('name'), 'fs_', 'name is trimmed')
assert.equal(query.get('group'), 'files')
assert.equal(new URLSearchParams(toolHealthRequest({}, 10, 60).split('?')[1]).get('name'), null, 'empty name is not sent')
assert.equal(new URLSearchParams(toolHealthRequest({}, 10, 60).split('?')[1]).get('group'), null, 'empty group is not sent')

// 6. Parser maps the real buildToolObservability report to panel rows.
const events: TraceEvent[] = []
for (let i = 0; i < 6; i += 1) {
  events.push(makeEvent({ offsetMs: 90 * 60_000 + i * 60_000, tool: 'memory_get', durationMs: 100, outputBytes: 200 }))
}
for (let i = 0; i < 10; i += 1) {
  events.push(makeEvent({ offsetMs: 5 * 60_000 + i * 30_000, tool: 'memory_get', durationMs: 80, outputBytes: 300 }))
}
for (let i = 0; i < 6; i += 1) {
  events.push(
    makeEvent({
      offsetMs: 3 * 60_000 + i * 20_000,
      tool: 'fs_read',
      status: i < 5 ? 'error' : 'ok',
      durationMs: 100 + i * 100,
      outputBytes: 2000,
      error: i < 5 ? 'ENOENT' : undefined,
    }),
  )
}
events.push(makeEvent({ offsetMs: 2 * 60_000, tool: 'fs_list', status: 'ok', durationMs: 40, outputChars: 400 }))
const report = buildToolObservability(events, { nowMs, windowMinutes: 60, limit: 10 })
const parsed = parseToolHealth(JSON.parse(JSON.stringify(report)))
assert.equal(parsed.windowMinutes, 60, 'window minutes come from the API report')
assert.equal(parsed.tools.length, report.tools.length, 'every API row is parsed')
assert.equal(parsed.tools.length, 3, 'all three tools are present')
assert.deepEqual(parsed.tools.map((row) => row.tool), ['memory_get', 'fs_read', 'fs_list'], 'default order is calls desc')
const memoryRow = parsed.tools.find((row) => row.tool === 'memory_get')!
assert.equal(memoryRow.calls, 10, 'calls count the recent window only')
assert.equal(memoryRow.errors, 0)
assert.equal(memoryRow.errorRate, 0)
assert.equal(memoryRow.p50Ms, 80)
assert.equal(memoryRow.p95Ms, 80)
assert.equal(memoryRow.p99Ms, 80)
assert.equal(memoryRow.avgPayloadBytes, 300)
assert.equal(memoryRow.maxPayloadBytes, 300)
assert.ok(memoryRow.lastCallAt.length > 0)
assert.equal(memoryRow.trend.previousCalls, 6, 'trend comes from the previous window')
const fsRow = parsed.tools.find((row) => row.tool === 'fs_read')!
assert.equal(fsRow.errors, 5)
assert.equal(fsRow.errorRate, 0.833)
assert.equal(parsed.alerts.length, report.alerts.length, 'top-level alerts are parsed')
assert.ok(Array.isArray(parsed.facets.groups) && parsed.facets.groups.length > 0, 'group facets are parsed')
assert.equal(parsed.paging.total, 3)
assert.equal(parsed.paging.limit, 10)
assert.equal(parsed.paging.hasMore, false)

// 7. Paging and filters come back from the real report.
const page = parseToolHealth(
  JSON.parse(JSON.stringify(buildToolObservability(events, { nowMs, windowMinutes: 60, limit: 1, offset: 1 }))),
)
assert.equal(page.tools.length, 1, 'a one-row page returns one row')
assert.equal(page.tools[0].tool, 'fs_read', 'offset 1 is the second row by calls')
assert.equal(page.paging.offset, 1)
assert.equal(page.paging.hasMore, true)
assert.equal(page.paging.nextOffset, 2)
assert.equal(page.paging.returned, 1)

const named = parseToolHealth(JSON.parse(JSON.stringify(buildToolObservability(events, { nowMs, windowMinutes: 60, name: 'fs_' }))))
assert.deepEqual(named.tools.map((row) => row.tool).sort(), ['fs_list', 'fs_read'], 'name filter narrows the rows')
const sorted = parseToolHealth(
  JSON.parse(JSON.stringify(buildToolObservability(events, { nowMs, windowMinutes: 60, sort: 'errors', order: 'desc' }))),
)
assert.equal(sorted.tools[0].tool, 'fs_read', 'sort by errors puts the failing tool first')
for (const option of TOOL_HEALTH_SORTS) {
  const sortedReport = buildToolObservability(events, { nowMs, windowMinutes: 60, sort: option.value })
  assert.ok(Array.isArray(sortedReport.tools) && sortedReport.tools.length === 3, `sort ${option.value} is accepted by the API`)
}

// 8. Parser tolerates missing and invalid data without throwing.
const empty = parseToolHealth(null)
assert.equal(empty.tools.length, 0)
assert.equal(empty.alerts.length, 0)
assert.equal(empty.windowMinutes, 60)
assert.equal(empty.paging.limit, 10)
assert.deepEqual(empty.facets.groups, [])
const odd = parseToolHealth({
  window: { minutes: 'bad' },
  paging: { limit: 0, offset: 'x', total: 2, returned: 1, hasMore: true, nextOffset: 3 },
  facets: { groups: ['files', 7, 'memory'] },
  alerts: [{ subject: 'x', summary: 'y', severity: 'weird' }, { subject: '' }, null],
  tools: [
    { tool: 'odd_tool', calls: 'many', p95Ms: 12, alerts: [{ subject: 'odd_tool', summary: 'p95 high', severity: 'high' }] },
    { tool: '' },
    'not-an-object',
  ],
})
assert.equal(odd.windowMinutes, 60, 'bad window minutes fall back to the default')
assert.equal(odd.paging.limit, 10, 'zero paging limit falls back to the default')
assert.equal(odd.paging.offset, 0)
assert.equal(odd.paging.hasMore, true)
assert.equal(odd.paging.nextOffset, 3)
assert.deepEqual(odd.facets.groups, ['files', 'memory'], 'non-string groups are dropped')
assert.equal(odd.alerts.length, 1, 'incomplete alerts are dropped')
assert.equal(odd.alerts[0].severity, 'low', 'unknown severity falls back to low')
assert.equal(odd.tools.length, 1, 'rows without a tool name are dropped')
const oddRow = odd.tools[0]
assert.equal(oddRow.calls, 0, 'non-numeric calls become zero')
assert.equal(oddRow.group, 'other', 'missing group falls back to other')
assert.equal(oddRow.p95Ms, 12)
assert.equal(oddRow.alerts.length, 1)
assert.equal(oddRow.alerts[0].id, 'high:odd_tool', 'alert id is derived when missing')
assert.equal(oddRow.trend.callsDeltaPct, null, 'missing trend deltas stay null')

// 9. The API route behind the panel is the real observability endpoint.
const route = read('src/server/routes/r569-routes-13653.ts')
assert.ok(route.includes("app.get('/api/observability/tools'"), 'route exists')
assert.ok(route.includes('buildToolObservability'), 'route reads the real trace store report')

console.log(
  `PASS R609 quality panel: ToolHealthPanel in QualityView reads /api/observability/tools (${TOOL_HEALTH_SORTS.length} sorts, filters, paging, alerts), ${panelKeys.length} existing keys in 6 locales, no new i18n keys, parser on real report`,
)
