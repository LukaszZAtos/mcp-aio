// R574: header compatibility metrics and runtime helpers moved out of server-core.ts.
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import { writeLog as writeStructuredLog } from '../../agent-env-mcp-server/src/lib/structured-log.js'

export interface R569Deps {
  stores: UnifiedStores
  externalMcpSessions: Map<string, unknown>
}

export function createHeaderCompatibilityHelpers(deps: R569Deps) {
  const { stores, externalMcpSessions } = deps


interface HeaderCompatibilityClient {
  client: string
  requests: number
  withHeaders: number
  headerless: number
  mismatches: number
  methodMismatches: number
  nameMismatches: number
  logOnlyAllowed: number
  rejected: number
  lastSeenAt: string
  lastMismatchAt: string | null
}
interface HeaderCompatibilityBreakdown {
  requests: number
  withHeaders: number
  headerless: number
  mismatches: number
  methodMismatches: number
  nameMismatches: number
  logOnlyAllowed: number
  rejected: number
  lastSeenAt: string
  lastMismatchAt: string | null
}
interface HeaderCompatibilityMethod extends HeaderCompatibilityBreakdown {
  method: string
}
interface HeaderCompatibilityTool extends HeaderCompatibilityBreakdown {
  tool: string
}
interface HeaderCompatibilityTrendBucket {
  bucketStart: string
  requests: number
  mismatches: number
}
interface HeaderCompatibilityMethodBucket extends HeaderCompatibilityBreakdown {
  method: string
  bucketStart: string
}
const headerCompatibilityMetrics = {
  startedAt: new Date().toISOString(),
  requests: 0,
  withHeaders: 0,
  headerless: 0,
  mismatches: 0,
  methodMismatches: 0,
  nameMismatches: 0,
  logOnlyAllowed: 0,
  rejected: 0,
  clients: new Map<string, HeaderCompatibilityClient>(),
  methods: new Map<string, HeaderCompatibilityMethod>(),
  tools: new Map<string, HeaderCompatibilityTool>(),
  trend: new Map<string, HeaderCompatibilityTrendBucket>(),
  methodBuckets: new Map<string, HeaderCompatibilityMethodBucket>(),
  toolBuckets: new Map<string, { tool: string; bucketStart: string; requests: number; mismatches: number }>(),
  clientBuckets: new Map<string, { client: string; bucketStart: string; requests: number; mismatches: number }>(),
  mismatchAlertedClients: new Set<string>(),
  clientAlerts: [] as Array<{ at: string; client: string; method: string | null; tool: string | null; mismatches?: number; threshold?: number; message: string }>,
}
function applyBreakdown(delta: {
  label: string
  map: Map<string, HeaderCompatibilityBreakdown>
  labelField: 'method' | 'tool'
  cap: number
  input: {
    hasHeaders: boolean
    mismatch: boolean
    methodMismatch?: boolean
    nameMismatch?: boolean
    logOnlyAllowed?: boolean
    rejected?: boolean
  }
  nowIso: string
}): void {
  const { map, label, input, nowIso } = delta
  let row = map.get(label) as (HeaderCompatibilityBreakdown & Record<string, unknown>) | undefined
  if (!row) {
    if (map.size >= delta.cap) return
    row = {
      requests: 0,
      withHeaders: 0,
      headerless: 0,
      mismatches: 0,
      methodMismatches: 0,
      nameMismatches: 0,
      logOnlyAllowed: 0,
      rejected: 0,
      lastSeenAt: nowIso,
      lastMismatchAt: null,
      [delta.labelField]: label,
    }
    map.set(label, row)
  }
  row.requests += 1
  if (input.hasHeaders) row.withHeaders += 1
  else row.headerless += 1
  row.lastSeenAt = nowIso
  if (input.mismatch) {
    row.mismatches += 1
    if (input.methodMismatch) row.methodMismatches += 1
    if (input.nameMismatch) row.nameMismatches += 1
    if (input.logOnlyAllowed) row.logOnlyAllowed += 1
    if (input.rejected) row.rejected += 1
    row.lastMismatchAt = nowIso
  }
}
function recordHeaderCompatibility(input: {
  client: string
  hasHeaders: boolean
  mismatch: boolean
  method?: string | null
  tool?: string | null
  methodMismatch?: boolean
  nameMismatch?: boolean
  logOnlyAllowed?: boolean
  rejected?: boolean
}): void {
  const nowMs = Date.now()
  const nowIso = new Date(nowMs).toISOString()
  const bucketStart = new Date(Math.floor(nowMs / 60_000) * 60_000).toISOString()
  headerCompatibilityMetrics.requests += 1
  if (input.hasHeaders) headerCompatibilityMetrics.withHeaders += 1
  else headerCompatibilityMetrics.headerless += 1
  if (input.mismatch) {
    headerCompatibilityMetrics.mismatches += 1
    if (input.methodMismatch) headerCompatibilityMetrics.methodMismatches += 1
    if (input.nameMismatch) headerCompatibilityMetrics.nameMismatches += 1
    if (input.logOnlyAllowed) headerCompatibilityMetrics.logOnlyAllowed += 1
    if (input.rejected) headerCompatibilityMetrics.rejected += 1
  }
  const name = (input.client || 'unknown').slice(0, 120)
  let client = headerCompatibilityMetrics.clients.get(name)
  if (!client) {
    if (headerCompatibilityMetrics.clients.size < 200) {
      client = {
        client: name,
        requests: 0,
        withHeaders: 0,
        headerless: 0,
        mismatches: 0,
        methodMismatches: 0,
        nameMismatches: 0,
        logOnlyAllowed: 0,
        rejected: 0,
        lastSeenAt: nowIso,
        lastMismatchAt: null,
      }
      headerCompatibilityMetrics.clients.set(name, client)
    }
  }
  if (client) {
    client.requests += 1
    if (input.hasHeaders) client.withHeaders += 1
    else client.headerless += 1
    client.lastSeenAt = nowIso
    if (input.mismatch) {
      client.mismatches += 1
      if (input.methodMismatch) client.methodMismatches += 1
      if (input.nameMismatch) client.nameMismatches += 1
      if (input.logOnlyAllowed) client.logOnlyAllowed += 1
      if (input.rejected) client.rejected += 1
      client.lastMismatchAt = nowIso
    }
  }
  const method = (input.method ?? 'unknown').trim().slice(0, 120) || 'unknown'
  applyBreakdown({
    label: method,
    map: headerCompatibilityMetrics.methods as unknown as Map<string, HeaderCompatibilityBreakdown>,
    labelField: 'method',
    cap: 100,
    input,
    nowIso,
  })
  if (input.tool && input.tool.trim()) {
    applyBreakdown({
      label: input.tool.trim().slice(0, 200),
      map: headerCompatibilityMetrics.tools as unknown as Map<string, HeaderCompatibilityBreakdown>,
      labelField: 'tool',
      cap: 200,
      input,
      nowIso,
    })
  }
  // R563: per-minute tool/client buckets feed compliance trend rows.
  if (input.tool && input.tool.trim()) {
    const toolName = input.tool.trim().slice(0, 200)
    const toolBucketKey = `${bucketStart}|${toolName}`
    let toolBucket = headerCompatibilityMetrics.toolBuckets.get(toolBucketKey)
    if (!toolBucket) {
      if (headerCompatibilityMetrics.toolBuckets.size >= 20000) {
        const oldestKeys = [...headerCompatibilityMetrics.toolBuckets.keys()].sort().slice(0, 5000)
        for (const key of oldestKeys) headerCompatibilityMetrics.toolBuckets.delete(key)
      }
      toolBucket = { tool: toolName, bucketStart, requests: 0, mismatches: 0 }
      headerCompatibilityMetrics.toolBuckets.set(toolBucketKey, toolBucket)
    }
    toolBucket.requests += 1
    if (input.mismatch) toolBucket.mismatches += 1
  }
  const clientBucketKey = `${bucketStart}|${name}`
  let clientBucket = headerCompatibilityMetrics.clientBuckets.get(clientBucketKey)
  if (!clientBucket) {
    if (headerCompatibilityMetrics.clientBuckets.size >= 20000) {
      const oldestKeys = [...headerCompatibilityMetrics.clientBuckets.keys()].sort().slice(0, 5000)
      for (const key of oldestKeys) headerCompatibilityMetrics.clientBuckets.delete(key)
    }
    clientBucket = { client: name, bucketStart, requests: 0, mismatches: 0 }
    headerCompatibilityMetrics.clientBuckets.set(clientBucketKey, clientBucket)
  }
  clientBucket.requests += 1
  if (input.mismatch) clientBucket.mismatches += 1
  // R558: per-minute method buckets keep the mode=methods CSV time filter exact.
  const methodBucketKey = `${bucketStart}|${method}`
  let methodBucket = headerCompatibilityMetrics.methodBuckets.get(methodBucketKey)
  if (!methodBucket) {
    if (headerCompatibilityMetrics.methodBuckets.size >= 20000) {
      const oldestKeys = [...headerCompatibilityMetrics.methodBuckets.keys()].sort().slice(0, 5000)
      for (const key of oldestKeys) headerCompatibilityMetrics.methodBuckets.delete(key)
    }
    methodBucket = {
      method,
      bucketStart,
      requests: 0,
      withHeaders: 0,
      headerless: 0,
      mismatches: 0,
      methodMismatches: 0,
      nameMismatches: 0,
      logOnlyAllowed: 0,
      rejected: 0,
      lastSeenAt: nowIso,
      lastMismatchAt: null,
    }
    headerCompatibilityMetrics.methodBuckets.set(methodBucketKey, methodBucket)
  }
  methodBucket.requests += 1
  if (input.hasHeaders) methodBucket.withHeaders += 1
  else methodBucket.headerless += 1
  methodBucket.lastSeenAt = nowIso
  if (input.mismatch) {
    methodBucket.mismatches += 1
    if (input.methodMismatch) methodBucket.methodMismatches += 1
    if (input.nameMismatch) methodBucket.nameMismatches += 1
    if (input.logOnlyAllowed) methodBucket.logOnlyAllowed += 1
    if (input.rejected) methodBucket.rejected += 1
    methodBucket.lastMismatchAt = nowIso
  }
  let trend = headerCompatibilityMetrics.trend.get(bucketStart)
  if (!trend) {
    trend = { bucketStart, requests: 0, mismatches: 0 }
    headerCompatibilityMetrics.trend.set(bucketStart, trend)
    if (headerCompatibilityMetrics.trend.size > 1440) {
      const oldest = [...headerCompatibilityMetrics.trend.keys()].sort()[0]
      if (oldest) headerCompatibilityMetrics.trend.delete(oldest)
    }
  }
  trend.requests += 1
  if (input.mismatch) trend.mismatches += 1
  const discrepancyThreshold = stores.runtimeSettings.getState().mcpNewClientDiscrepancyThreshold ?? 3
  if (
    input.mismatch &&
    client &&
    client.mismatches >= discrepancyThreshold &&
    !headerCompatibilityMetrics.mismatchAlertedClients.has(name)
  ) {
    headerCompatibilityMetrics.mismatchAlertedClients.add(name)
    const alert = {
      at: nowIso,
      client: name,
      method: input.method ?? null,
      tool: input.tool ?? null,
      mismatches: client.mismatches,
      threshold: discrepancyThreshold,
      message: `new client ${name} reached ${client.mismatches} header/body mismatch(es) (threshold ${discrepancyThreshold}) on ${input.method ?? 'unknown'}${input.tool ? ` (${input.tool})` : ''}`,
    }
    headerCompatibilityMetrics.clientAlerts.push(alert)
    if (headerCompatibilityMetrics.clientAlerts.length > 100) headerCompatibilityMetrics.clientAlerts.splice(0, headerCompatibilityMetrics.clientAlerts.length - 100)
    writeStructuredLog({
      level: 'warning',
      msg: `mcp header mismatch: new client alert client=${name} mismatches=${client.mismatches} threshold=${discrepancyThreshold} method=${input.method ?? 'unknown'} tool=${input.tool ?? 'none'} methodMismatch=${input.methodMismatch === true} nameMismatch=${input.nameMismatch === true}`,
      method: 'mcp',
    })
  }
}
function headerCompatibilitySnapshot(
  alertThresholdPct = 5,
  mode: 'error' | 'log-only' = 'error',
  newClientDiscrepancyThreshold = 3,
  trendMinutes = 60,
  methodAlertThresholds: Record<string, number> = {},
  methodMaxMismatchThresholds: Record<string, number> = {},
): Record<string, unknown> {
  const trendCutoff = Date.now() - trendMinutes * 60_000
  const rate = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 10000) / 100 : 0)
  const mismatchRatePct = rate(headerCompatibilityMetrics.mismatches, headerCompatibilityMetrics.requests)
  const hasRealMismatches = headerCompatibilityMetrics.mismatches > 0 && headerCompatibilityMetrics.requests > 0
  const methodAlerts = [...headerCompatibilityMetrics.methods.values()]
    .filter((entry) => entry.requests > 0)
    .map((entry) => {
      const thresholdPct = methodAlertThresholds[entry.method] ?? alertThresholdPct
      const maxMismatches = methodMaxMismatchThresholds[entry.method] ?? null
      const ratePct = rate(entry.mismatches, entry.requests)
      const pctOverride = Object.prototype.hasOwnProperty.call(methodAlertThresholds, entry.method)
      const maxOverride = Object.prototype.hasOwnProperty.call(methodMaxMismatchThresholds, entry.method)
      return {
        method: entry.method,
        thresholdPct,
        thresholdPctOverride: pctOverride,
        maxMismatches,
        override: pctOverride || maxOverride,
        mismatchRatePct: ratePct,
        mismatches: entry.mismatches,
        requests: entry.requests,
        active:
          entry.mismatches > 0 &&
          ((pctOverride && ratePct >= thresholdPct) || (maxOverride && maxMismatches !== null && entry.mismatches >= maxMismatches)),
      }
    })
    .filter((entry) => entry.active)
    .sort((a, b) => b.mismatchRatePct - a.mismatchRatePct || a.method.localeCompare(b.method))
  const globalAlertActive = hasRealMismatches && mismatchRatePct >= alertThresholdPct
  const alertActive = globalAlertActive || methodAlerts.length > 0
  const methodAlertText = methodAlerts
    .map((entry) => {
      const parts: string[] = []
      if (entry.thresholdPctOverride || entry.mismatchRatePct >= entry.thresholdPct) parts.push(`${entry.method} ${entry.mismatchRatePct}% >= ${entry.thresholdPct}%`)
      if (entry.maxMismatches !== null && entry.mismatches >= entry.maxMismatches) parts.push(`${entry.method} ${entry.mismatches} mismatches >= max ${entry.maxMismatches}`)
      return parts.length > 0 ? parts.join(' ') : `${entry.method} ${entry.mismatchRatePct}% >= ${entry.thresholdPct}%`
    })
    .join(', ')
  const affectedMethods = [...headerCompatibilityMetrics.methods.values()]
    .filter((entry) => entry.mismatches > 0)
    .sort((a, b) => b.mismatches - a.mismatches || b.requests - a.requests || a.method.localeCompare(b.method))
    .map((entry) => ({ method: entry.method, mismatches: entry.mismatches, requests: entry.requests }))
  const methodTrendByMethod = new Map<string, Array<{ bucketStart: string; requests: number; mismatches: number }>>()
  for (const bucket of headerCompatibilityMetrics.methodBuckets.values()) {
    const bucketMs = Date.parse(bucket.bucketStart)
    if (!Number.isFinite(bucketMs) || bucketMs < trendCutoff) continue
    const list = methodTrendByMethod.get(bucket.method) ?? []
    list.push({ bucketStart: bucket.bucketStart, requests: bucket.requests, mismatches: bucket.mismatches })
    methodTrendByMethod.set(bucket.method, list)
  }
  for (const list of methodTrendByMethod.values()) list.sort((a, b) => a.bucketStart.localeCompare(b.bucketStart))
  const toolTrendByTool = new Map<string, Array<{ bucketStart: string; requests: number; mismatches: number }>>()
  for (const bucket of headerCompatibilityMetrics.toolBuckets.values()) {
    const bucketMs = Date.parse(bucket.bucketStart)
    if (!Number.isFinite(bucketMs) || bucketMs < trendCutoff) continue
    const list = toolTrendByTool.get(bucket.tool) ?? []
    list.push({ bucketStart: bucket.bucketStart, requests: bucket.requests, mismatches: bucket.mismatches })
    toolTrendByTool.set(bucket.tool, list)
  }
  for (const list of toolTrendByTool.values()) list.sort((a, b) => a.bucketStart.localeCompare(b.bucketStart))
  const clientTrendByClient = new Map<string, Array<{ bucketStart: string; requests: number; mismatches: number }>>()
  for (const bucket of headerCompatibilityMetrics.clientBuckets.values()) {
    const bucketMs = Date.parse(bucket.bucketStart)
    if (!Number.isFinite(bucketMs) || bucketMs < trendCutoff) continue
    const list = clientTrendByClient.get(bucket.client) ?? []
    list.push({ bucketStart: bucket.bucketStart, requests: bucket.requests, mismatches: bucket.mismatches })
    clientTrendByClient.set(bucket.client, list)
  }
  for (const list of clientTrendByClient.values()) list.sort((a, b) => a.bucketStart.localeCompare(b.bucketStart))
  const reason = globalAlertActive
    ? `${headerCompatibilityMetrics.mismatches} mismatch(es) in ${headerCompatibilityMetrics.requests} request(s) (${mismatchRatePct}% >= ${alertThresholdPct}% threshold)${methodAlertText ? `; method alerts: ${methodAlertText}` : ''}`
    : methodAlerts.length > 0
      ? `Method alert: ${methodAlertText} (${headerCompatibilityMetrics.mismatches} mismatch(es) in ${headerCompatibilityMetrics.requests} request(s), global rate ${mismatchRatePct}% below ${alertThresholdPct}% threshold)`
      : hasRealMismatches
        ? `${headerCompatibilityMetrics.mismatches} mismatch(es) in ${headerCompatibilityMetrics.requests} request(s) (${mismatchRatePct}% below ${alertThresholdPct}% threshold)`
        : 'No header/body mismatches recorded.'
  return {
    startedAt: headerCompatibilityMetrics.startedAt,
    trackedSessions: externalMcpSessions.size,
    requests: headerCompatibilityMetrics.requests,
    withHeaders: headerCompatibilityMetrics.withHeaders,
    headerless: headerCompatibilityMetrics.headerless,
    mismatches: headerCompatibilityMetrics.mismatches,
    methodMismatches: headerCompatibilityMetrics.methodMismatches,
    nameMismatches: headerCompatibilityMetrics.nameMismatches,
    logOnlyAllowed: headerCompatibilityMetrics.logOnlyAllowed,
    rejected: headerCompatibilityMetrics.rejected,
    mismatchRatePct,
    headerlessRatePct: rate(headerCompatibilityMetrics.headerless, headerCompatibilityMetrics.requests),
    alertThresholdPct,
    newClientDiscrepancyThreshold,
    methodAlertThresholds,
    methodMaxMismatchThresholds,
    trendRangeMinutes: trendMinutes,
    alert: {
      active: alertActive,
      thresholdPct: alertThresholdPct,
      mismatchRatePct,
      mismatches: headerCompatibilityMetrics.mismatches,
      requests: headerCompatibilityMetrics.requests,
      reason,
      methodAlerts,
    },
    suggestion:
      alertActive
        ? {
            switchToLogOnly: mode !== 'log-only',
            recommendedMode: 'log-only',
            reason: `Real mismatches: ${headerCompatibilityMetrics.mismatches} of ${headerCompatibilityMetrics.requests} requests (${mismatchRatePct}%) exceed the ${alertThresholdPct}% threshold${methodAlerts.length ? `; method alerts: ${methodAlertText}` : ''}${affectedMethods.length ? `; affected methods: ${affectedMethods.map((item) => `${item.method} (${item.mismatches})`).join(', ')}` : ''}. Review clients before switching; mode is not changed automatically.`,
            thresholdPct: alertThresholdPct,
            mismatchRatePct,
            mismatches: headerCompatibilityMetrics.mismatches,
            requests: headerCompatibilityMetrics.requests,
            affectedMethods,
          }
        : null,
    clients: [...headerCompatibilityMetrics.clients.values()]
      .map((client) => ({
        ...client,
        mismatchRatePct: rate(client.mismatches, client.requests),
        trend: clientTrendByClient.get(client.client) ?? [],
      }))
      .sort((a, b) => b.mismatches - a.mismatches || b.requests - a.requests || a.client.localeCompare(b.client))
      .slice(0, 50),
    byMethod: [...headerCompatibilityMetrics.methods.values()]
      .map((entry) => ({
        ...entry,
        mismatchRatePct: rate(entry.mismatches, entry.requests),
        alertThresholdPct: methodAlertThresholds[entry.method] ?? alertThresholdPct,
        alertMaxMismatches: methodMaxMismatchThresholds[entry.method] ?? null,
        trend: methodTrendByMethod.get(entry.method) ?? [],
      }))
      .sort((a, b) => b.mismatches - a.mismatches || b.requests - a.requests || a.method.localeCompare(b.method)),
    byTool: [...headerCompatibilityMetrics.tools.values()]
      .map((entry) => ({
        ...entry,
        mismatchRatePct: rate(entry.mismatches, entry.requests),
        trend: toolTrendByTool.get(entry.tool) ?? [],
      }))
      .sort((a, b) => b.mismatches - a.mismatches || b.requests - a.requests || a.tool.localeCompare(b.tool))
      .slice(0, 100),
    trend: [...headerCompatibilityMetrics.trend.values()]
      .filter((bucket) => {
        const ms = Date.parse(bucket.bucketStart)
        return Number.isFinite(ms) && ms >= trendCutoff
      })
      .sort((a, b) => a.bucketStart.localeCompare(b.bucketStart)),
    clientAlerts: headerCompatibilityMetrics.clientAlerts.slice(-50),
    alertedClients: [...headerCompatibilityMetrics.mismatchAlertedClients],
  }
}
function headerMethodRowsInRange(fromMs: number | null, toMs: number | null): Array<Record<string, unknown>> {
  const rows = new Map<
    string,
    HeaderCompatibilityBreakdown & { method: string; trend: Array<{ bucketStart: string; requests: number; mismatches: number }> }
  >()
  for (const bucket of headerCompatibilityMetrics.methodBuckets.values()) {
    const bucketMs = Date.parse(bucket.bucketStart)
    if (!Number.isFinite(bucketMs)) continue
    // Minute buckets overlap the range when any part of the minute is inside it.
    if (fromMs !== null && bucketMs + 60_000 <= fromMs) continue
    if (toMs !== null && bucketMs > toMs) continue
    let row = rows.get(bucket.method)
    if (!row) {
      row = {
        method: bucket.method,
        requests: 0,
        withHeaders: 0,
        headerless: 0,
        mismatches: 0,
        methodMismatches: 0,
        nameMismatches: 0,
        logOnlyAllowed: 0,
        rejected: 0,
        lastSeenAt: bucket.lastSeenAt,
        lastMismatchAt: bucket.lastMismatchAt,
        trend: [],
      }
      rows.set(bucket.method, row)
    }
    row.trend.push({ bucketStart: bucket.bucketStart, requests: bucket.requests, mismatches: bucket.mismatches })
    row.requests += bucket.requests
    row.withHeaders += bucket.withHeaders
    row.headerless += bucket.headerless
    row.mismatches += bucket.mismatches
    row.methodMismatches += bucket.methodMismatches
    row.nameMismatches += bucket.nameMismatches
    row.logOnlyAllowed += bucket.logOnlyAllowed
    row.rejected += bucket.rejected
    if (bucket.lastSeenAt > row.lastSeenAt) row.lastSeenAt = bucket.lastSeenAt
    if (bucket.lastMismatchAt && (!row.lastMismatchAt || bucket.lastMismatchAt > row.lastMismatchAt)) {
      row.lastMismatchAt = bucket.lastMismatchAt
    }
  }
  const rate = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 10000) / 100 : 0)
  return [...rows.values()]
    .map((entry) => ({
      ...entry,
      trend: [...entry.trend].sort((a, b) => a.bucketStart.localeCompare(b.bucketStart)),
      mismatchRatePct: rate(entry.mismatches, entry.requests),
    }))
    .sort((a, b) => b.mismatches - a.mismatches || b.requests - a.requests || a.method.localeCompare(b.method))
}
function headerToolRowsInRange(fromMs: number | null, toMs: number | null): Array<Record<string, unknown>> {
  const rows = new Map<string, { tool: string; trend: Array<{ bucketStart: string; requests: number; mismatches: number }> }>()
  for (const bucket of headerCompatibilityMetrics.toolBuckets.values()) {
    const bucketMs = Date.parse(bucket.bucketStart)
    if (!Number.isFinite(bucketMs)) continue
    if (fromMs !== null && bucketMs + 60_000 <= fromMs) continue
    if (toMs !== null && bucketMs > toMs) continue
    let row = rows.get(bucket.tool)
    if (!row) {
      row = { tool: bucket.tool, trend: [] }
      rows.set(bucket.tool, row)
    }
    row.trend.push({ bucketStart: bucket.bucketStart, requests: bucket.requests, mismatches: bucket.mismatches })
  }
  return [...rows.values()].map((row) => ({ ...row, trend: [...row.trend].sort((a, b) => a.bucketStart.localeCompare(b.bucketStart)) }))
}
function headerClientRowsInRange(fromMs: number | null, toMs: number | null): Array<Record<string, unknown>> {
  const rows = new Map<string, { client: string; trend: Array<{ bucketStart: string; requests: number; mismatches: number }> }>()
  for (const bucket of headerCompatibilityMetrics.clientBuckets.values()) {
    const bucketMs = Date.parse(bucket.bucketStart)
    if (!Number.isFinite(bucketMs)) continue
    if (fromMs !== null && bucketMs + 60_000 <= fromMs) continue
    if (toMs !== null && bucketMs > toMs) continue
    let row = rows.get(bucket.client)
    if (!row) {
      row = { client: bucket.client, trend: [] }
      rows.set(bucket.client, row)
    }
    row.trend.push({ bucketStart: bucket.bucketStart, requests: bucket.requests, mismatches: bucket.mismatches })
  }
  return [...rows.values()].map((row) => ({ ...row, trend: [...row.trend].sort((a, b) => a.bucketStart.localeCompare(b.bucketStart)) }))
}
function envHeaderMismatchModeValue(): 'error' | 'log-only' | null {
  const raw = (process.env.MCP_HEADER_MISMATCH_MODE ?? process.env.AGENT_ENV_MCP_HEADER_MISMATCH_MODE ?? '').trim()
  if (!raw) return null
  const normalized = raw.toLowerCase().replace(/_/g, '-')
  return normalized === 'log-only' || normalized === 'log' || normalized === 'observe' ? 'log-only' : 'error'
}
function envLogOnlyUntilValue(): string | null | 'invalid' {
  const raw = (
    process.env.AGENT_ENV_MCP_HEADER_MISMATCH_LOG_ONLY_UNTIL ??
    process.env.MCP_HEADER_MISMATCH_LOG_ONLY_UNTIL ??
    ''
  ).trim()
  if (!raw) return null
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : 'invalid'
}
async function resolveHeaderMismatchRuntime(nowMs = Date.now()): Promise<{
  mode: 'error' | 'log-only'
  baseMode: 'error' | 'log-only'
  logOnlyUntil: string | null
  envOverride: 'error' | 'log-only' | null
  expired: boolean
  invalidEnvUntil: boolean
}> {
  const envMode = envHeaderMismatchModeValue()
  const state = stores.runtimeSettings.getState()
  const baseMode = envMode ?? state.mcpHeaderMismatchMode ?? 'error'
  const envUntil = envLogOnlyUntilValue()
  if (envUntil === 'invalid') {
    return { mode: 'error', baseMode, logOnlyUntil: null, envOverride: envMode, expired: false, invalidEnvUntil: true }
  }
  const until = envUntil ?? state.mcpHeaderMismatchLogOnlyUntil
  if (baseMode === 'log-only' && until && nowMs >= Date.parse(until)) {
    const expired = await stores.runtimeSettings
      .expireHeaderMismatchWindow(until, 'system:header-mismatch-window')
      .catch(() => null)
    if (expired?.audited) {
      await stores.configAudit
        .record({
          actor: 'system:header-mismatch-window',
          actorRole: 'system',
          category: 'flag',
          action: 'auto_expire',
          target: 'mcp-headers.mode',
          before: { mode: 'log-only', logOnlyUntil: expired.previousUntil ?? until },
          after: { mode: 'error', logOnlyUntil: null, reason: 'log-only window expired' },
          note: `log-only window ${until} expired`,
        })
        .catch(() => undefined)
      writeStructuredLog({
        level: 'warning',
        msg: `mcp header mismatch mode: log-only window expired until=${until} mode=error`,
        method: 'mcp',
      })
    }
    return { mode: 'error', baseMode, logOnlyUntil: null, envOverride: envMode, expired: true, invalidEnvUntil: false }
  }
  return {
    mode: baseMode,
    baseMode,
    logOnlyUntil: until,
    envOverride: envMode,
    expired: false,
    invalidEnvUntil: false,
  }
}

  return { applyBreakdown, recordHeaderCompatibility, headerCompatibilitySnapshot, headerMethodRowsInRange, headerToolRowsInRange, headerClientRowsInRange, envHeaderMismatchModeValue, envLogOnlyUntilValue, resolveHeaderMismatchRuntime, headerCompatibilityMetrics }
}
