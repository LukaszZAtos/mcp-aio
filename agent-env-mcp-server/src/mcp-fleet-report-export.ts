import { createHash, randomBytes } from 'node:crypto'

import { redactText } from './lib/redact.js'
import type {
  McpFleetActiveConnection,
  McpFleetDisconnectAlert,
  McpFleetOverviewReport,
  McpFleetPingLatency24hReport,
  McpFleetServerAnalyticsEntry,
  McpFleetServerHeartbeatSeries,
  McpFleetServerNode,
  McpFleetServerPingLatency24hSeries,
  McpFleetToolTelemetryItem,
} from './store/agent-coordination-hub.js'

export type McpFleetBulkExportFormat = 'pdf' | 'csv' | 'both'
export type McpFleetBulkExportProfile =
  | 'full_fleet_stats'
  | 'custom_server_batch'
  | 'degraded_incident_pack'

export interface McpFleetBulkStatsRequest {
  format: McpFleetBulkExportFormat
  exportProfile?: McpFleetBulkExportProfile
  serverIds?: string[]
  toolGroupFilter?: string | null
  toolSearchQuery?: string | null
  includeServerAnalytics?: boolean
  includeActiveConnections?: boolean
  includeToolTelemetry?: boolean
  includeAlertsAndIncidents?: boolean
}

export interface McpFleetBulkStatsServerRow {
  serverId: string
  serverName: string
  serverKind: string
  transport: string
  endpointOrCommand: string
  healthStatus: string
  connectionState: string
  pinStatus: string
  pinnedFingerprint: string | null
  activeConnectionsCount: number
  registeredToolsCount: number
  activeToolsInvokedCount: number
  toolUtilizationPct: number
  totalToolCalls: number
  successfulCalls: number
  failedCalls: number
  successRatePct: number
  errorRatePct: number
  invocationsPerMin: number
  peakInvocationsPerMin: number
  avgLatencyMs: number
  p95LatencyMs: number
  lastHeartbeatRttMs: number | null
  avg24hRttMs: number
  p9524hRttMs: number
  uptime24hPct: number
  rpcProtocolErrorsCount: number
  timeoutErrorsCount: number
  policyBlockErrorsCount: number
  validationErrorsCount: number
}

export interface McpFleetBulkStatsSummary {
  totalFleetServers: number
  includedServersCount: number
  healthyServersCount: number
  degradedServersCount: number
  offlineServersCount: number
  pinnedServersCount: number
  unpinnedOrDriftServersCount: number
  activeConnectionsCount: number
  totalRegisteredToolsCount: number
  matchedToolsCount: number
  activeToolsInvokedCount: number
  totalToolCalls: number
  totalSuccessCalls: number
  totalErrorCalls: number
  fleetSuccessRatePct: number
  fleetErrorRatePct: number
  fleetInvocationsPerMin: number
  avgToolLatencyMs: number
  p50ToolLatencyMs: number
  p95ToolLatencyMs: number
  avgHeartbeatRttMs: number
  maxHeartbeatRttMs: number
  avg24hRttMs: number
  p9524hRttMs: number
  fleetUptime24hPct: number
  activeAlertsCount: number
}

export interface McpFleetBulkStatsExportResult {
  exportId: string
  bundleTitle: string
  generatedAt: string
  generatedBy: string
  exportProfile: McpFleetBulkExportProfile
  appliedFilters: {
    selectedServerIds: string[]
    toolGroupFilter: string | null
    toolSearchQuery: string
    includeServerAnalytics: boolean
    includeActiveConnections: boolean
    includeToolTelemetry: boolean
    includeAlertsAndIncidents: boolean
  }
  statistics: McpFleetBulkStatsSummary
  serverRows: McpFleetBulkStatsServerRow[]
  bundleSha256: string
  pdf: {
    fileName: string
    mimeType: 'application/pdf'
    pdfVersion: '1.4'
    pageCount: number
    byteSize: number
    base64: string
  } | null
  csv: {
    fileName: string
    mimeType: 'text/csv;charset=utf-8'
    rowCount: number
    sectionCounts: {
      summaryRows: number
      serverRows: number
      connectionRows: number
      toolRows: number
      alertRows: number
    }
    byteSize: number
    content: string
  } | null
}

const DIACRITIC_MAP: Record<string, string> = {
  ą: 'a',
  ć: 'c',
  ę: 'e',
  ł: 'l',
  ń: 'n',
  ó: 'o',
  ś: 's',
  ź: 'z',
  ż: 'z',
  Ą: 'A',
  Ć: 'C',
  Ę: 'E',
  Ł: 'L',
  Ń: 'N',
  Ó: 'O',
  Ś: 'S',
  Ź: 'Z',
  Ż: 'Z',
  '·': '|',
  '—': '-',
  '–': '-',
  '→': '->',
  '±': '+/-',
  '„': '"',
  '”': '"',
  '…': '...',
}

function normalizePdfAsciiText(input: string): string {
  let out = ''
  for (const ch of input) {
    if (DIACRITIC_MAP[ch] !== undefined) {
      out += DIACRITIC_MAP[ch]
    } else {
      const code = ch.charCodeAt(0)
      out += code >= 32 && code <= 126 ? ch : ' '
    }
  }
  return out
}

function escapePdfStringLiteral(input: string): string {
  const ascii = normalizePdfAsciiText(input)
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

function wrapPdfLine(text: string, maxWidthChars: number): string[] {
  const cleaned = normalizePdfAsciiText(text).replace(/\r?\n/g, ' ')
  if (cleaned.length <= maxWidthChars) return [cleaned]
  const words = cleaned.split(' ')
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    if (!current) {
      if (word.length > maxWidthChars) {
        for (let i = 0; i < word.length; i += maxWidthChars) {
          lines.push(word.slice(i, i + maxWidthChars))
        }
      } else {
        current = word
      }
    } else if (current.length + 1 + word.length <= maxWidthChars) {
      current += ` ${word}`
    } else {
      lines.push(current)
      if (word.length > maxWidthChars) {
        for (let i = 0; i < word.length; i += maxWidthChars) {
          lines.push(word.slice(i, i + maxWidthChars))
        }
        current = ''
      } else {
        current = word
      }
    }
  }
  if (current) lines.push(current)
  return lines.length > 0 ? lines : ['']
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '""'
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  const redacted = redactText(value).replace(/\r?\n/g, ' ').trim()
  const safeFormula = /^[=+\-@\t\r]/.test(redacted) ? `'${redacted}` : redacted
  return `"${safeFormula.replace(/"/g, '""')}"`
}

function buildServerRow(params: {
  srv: McpFleetServerNode
  hb: McpFleetServerHeartbeatSeries | undefined
  analytics: McpFleetServerAnalyticsEntry | undefined
  trend24h: McpFleetServerPingLatency24hSeries | undefined
}): McpFleetBulkStatsServerRow {
  const { srv, hb, analytics, trend24h } = params
  const totalToolCalls = analytics?.totalInvocations ?? srv.totalToolCalls
  const failedCalls = analytics?.failedInvocations ?? srv.failedCalls
  const successfulCalls = analytics?.successfulInvocations ?? srv.successfulCalls
  const errorRatePct =
    analytics?.errorRatePct ??
    (totalToolCalls > 0 ? Number(((failedCalls / totalToolCalls) * 100).toFixed(2)) : 0)
  const successRatePct =
    analytics?.successRatePct ??
    (totalToolCalls > 0 ? Number(((successfulCalls / totalToolCalls) * 100).toFixed(2)) : 100)

  return {
    serverId: srv.serverId,
    serverName: redactText(srv.serverName),
    serverKind: srv.serverKind,
    transport: srv.transport,
    endpointOrCommand: redactText(srv.endpointOrCommand),
    healthStatus: srv.healthStatus,
    connectionState:
      hb?.connectionState ??
      (srv.healthStatus === 'healthy'
        ? 'connected'
        : srv.healthStatus === 'degraded'
          ? 'high_latency'
          : 'disconnected'),
    pinStatus: srv.pinStatus,
    pinnedFingerprint: srv.pinnedFingerprint,
    activeConnectionsCount: srv.activeConnectionsCount,
    registeredToolsCount: analytics?.registeredToolsCount ?? srv.registeredToolsCount,
    activeToolsInvokedCount: analytics?.activeToolsInvokedCount ?? 0,
    toolUtilizationPct: analytics?.toolUtilizationPct ?? 0,
    totalToolCalls,
    successfulCalls,
    failedCalls,
    successRatePct,
    errorRatePct,
    invocationsPerMin: analytics?.invocationsPerMin ?? 0,
    peakInvocationsPerMin: analytics?.peakInvocationsPerMin ?? 0,
    avgLatencyMs: analytics?.avgLatencyMs ?? srv.avgLatencyMs,
    p95LatencyMs: analytics?.p95LatencyMs ?? srv.p95LatencyMs,
    lastHeartbeatRttMs: hb?.lastRttMs ?? null,
    avg24hRttMs: trend24h?.avg24hRttMs ?? hb?.avgRttMs ?? srv.avgLatencyMs,
    p9524hRttMs: trend24h?.p9524hRttMs ?? srv.p95LatencyMs,
    uptime24hPct: trend24h?.availability24hPct ?? hb?.uptimePct ?? 100,
    rpcProtocolErrorsCount: analytics?.errorBreakdown.rpcProtocolErrorsCount ?? 0,
    timeoutErrorsCount: analytics?.errorBreakdown.timeoutErrorsCount ?? 0,
    policyBlockErrorsCount: analytics?.errorBreakdown.policyBlockErrorsCount ?? 0,
    validationErrorsCount: analytics?.errorBreakdown.validationErrorsCount ?? 0,
  }
}

function compileMcpFleetStatsPdf14Buffer(params: {
  exportId: string
  bundleTitle: string
  generatedAt: string
  generatedBy: string
  exportProfile: McpFleetBulkExportProfile
  bundleSha256: string
  appliedFilters: McpFleetBulkStatsExportResult['appliedFilters']
  statistics: McpFleetBulkStatsSummary
  serverRows: McpFleetBulkStatsServerRow[]
  connections: McpFleetActiveConnection[]
  tools: McpFleetToolTelemetryItem[]
  alerts: McpFleetDisconnectAlert[]
}): { buffer: Buffer; pageCount: number } {
  const structuredLines: Array<{ text: string; bold?: boolean; size?: number }> = []

  const addLine = (text: string, bold = false, size = 9) => {
    const wrapped = wrapPdfLine(text, bold ? 86 : 95)
    for (const w of wrapped) {
      structuredLines.push({ text: w, bold, size })
    }
  }

  const s = params.statistics
  const f = params.appliedFilters

  addLine('================================================================================', true, 10)
  addLine('MASOWY RAPORT STATYSTYK FLOTY SERWEROW MCP (PDF 1.4)', true, 12)
  addLine('================================================================================', true, 10)
  addLine(`Tytul pakietu:         ${params.bundleTitle}`, true, 9)
  addLine(`Identyfikator eksportu:${params.exportId} | Profil: ${params.exportProfile}`)
  addLine(`Data wygenerowania:    ${params.generatedAt} (Operator: ${params.generatedBy})`)
  addLine(
    `Zakres filtrow:        Serwery=${s.includedServersCount}/${s.totalFleetServers} | Grupa=${f.toolGroupFilter ?? 'WSZYSTKIE'} | Szukaj="${f.toolSearchQuery || '-'}"`,
  )
  addLine(`Pieczec SHA-256:       ${params.bundleSha256}`)
  addLine('--------------------------------------------------------------------------------')

  addLine('1. ZBIORCZE STATYSTYKI WYKONAWCZE FLOTY MCP (EXECUTIVE KPI)', true, 11)
  addLine(
    `Serwery w raporcie: ${s.includedServersCount}/${s.totalFleetServers} (Healthy: ${s.healthyServersCount} | Degraded: ${s.degradedServersCount} | Offline: ${s.offlineServersCount})`,
    true,
    9,
  )
  addLine(
    `Dostepnosc 24h (Uptime SLA): ${s.fleetUptime24hPct}% | Pinning SHA-256: ${s.pinnedServersCount} przypietych / ${s.unpinnedOrDriftServersCount} nieprzypietych lub drift`,
  )
  addLine(
    `Puls Heartbeat RTT: sr. ${s.avgHeartbeatRttMs} ms (max ${s.maxHeartbeatRttMs} ms) | Trend 24h Ping RTT: sr. ${s.avg24hRttMs} ms (p95 ${s.p9524hRttMs} ms)`,
  )
  addLine(
    `Wywolania narzedzi: ${s.totalToolCalls} (OK: ${s.totalSuccessCalls} | Bledy: ${s.totalErrorCalls}) | Success Rate: ${s.fleetSuccessRatePct}% | Error Rate: ${s.fleetErrorRatePct}%`,
  )
  addLine(
    `Czestotliwosc floty: ${s.fleetInvocationsPerMin} wyw./min | Latencja narzedzi: sr. ${s.avgToolLatencyMs} ms (p50: ${s.p50ToolLatencyMs} ms | p95: ${s.p95ToolLatencyMs} ms)`,
  )
  addLine(
    `Aktywne polaczenia sesji agentow: ${s.activeConnectionsCount} | Narzedzia w zakresie: ${s.matchedToolsCount}/${s.totalRegisteredToolsCount} | Aktywne alerty: ${s.activeAlertsCount}`,
  )
  addLine('--------------------------------------------------------------------------------')

  if (f.includeServerAnalytics) {
    addLine(`2. STATYSTYKI I ANALITYKA PER SERWER MCP (${params.serverRows.length} WEZLOW)`, true, 11)
    if (params.serverRows.length === 0) {
      addLine('Brak serwerow MCP w wybranym zakresie.')
    } else {
      params.serverRows.forEach((srv, idx) => {
        addLine(
          `${idx + 1}. [${srv.healthStatus.toUpperCase()}] ${srv.serverName} (${srv.serverId}) | ${srv.transport} | stan: ${srv.connectionState} | pin: ${srv.pinStatus}`,
          true,
          9,
        )
        addLine(
          `   Uptime 24h: ${srv.uptime24hPct}% | RTT Heartbeat: ${srv.lastHeartbeatRttMs !== null ? `${srv.lastHeartbeatRttMs} ms` : 'TIMEOUT'} | 24h RTT sr/p95: ${srv.avg24hRttMs}/${srv.p9524hRttMs} ms`,
          false,
          8,
        )
        addLine(
          `   Wywolania: ${srv.totalToolCalls} (${srv.invocationsPerMin}/min, peak ${srv.peakInvocationsPerMin}/min) | Success: ${srv.successRatePct}% | Error: ${srv.errorRatePct}% (${srv.failedCalls} err)`,
          false,
          8,
        )
        addLine(
          `   Rozklad bledow [RPC:${srv.rpcProtocolErrorsCount} | Timeout:${srv.timeoutErrorsCount} | Policy:${srv.policyBlockErrorsCount} | Valid:${srv.validationErrorsCount}] | Narzedzia: ${srv.activeToolsInvokedCount}/${srv.registeredToolsCount} (${srv.toolUtilizationPct}%)`,
          false,
          8,
        )
      })
    }
    addLine('--------------------------------------------------------------------------------')
  }

  if (f.includeActiveConnections) {
    addLine(`3. AKTYWNE POLACZENIA SESJI AGENTOW (${params.connections.length})`, true, 11)
    if (params.connections.length === 0) {
      addLine('Brak aktywnych sesji polaczeniowych dla wybranych serwerow MCP.')
    } else {
      params.connections.slice(0, 40).forEach((conn, idx) => {
        addLine(
          `${idx + 1}. ${redactText(conn.agentLabel)} (${conn.sessionId}) -> ${redactText(conn.serverName)} [${conn.transport}] | profil: ${conn.profileId} | wyw: ${conn.toolCallCount} (${conn.successRatePct}% OK, sr. ${conn.avgLatencyMs} ms) | ost: ${conn.lastTool ?? '-'}`,
          false,
          8,
        )
      })
    }
    addLine('--------------------------------------------------------------------------------')
  }

  if (f.includeToolTelemetry) {
    addLine(`4. TELEMETRIA SKUTECZNOSCI I OPOZNIEN NARZEDZI MCP (${params.tools.length} POZYCJI)`, true, 11)
    if (params.tools.length === 0) {
      addLine('Brak narzedzi pasujacych do wybranego filtra grupy lub wyszukiwania.')
    } else {
      params.tools.slice(0, 80).forEach((tool, idx) => {
        addLine(
          `${idx + 1}. ${tool.toolName} [${tool.toolGroup}] @ ${redactText(tool.serverName)} | wyw: ${tool.totalCalls} (${tool.successCount} ok / ${tool.errorCount} err, ${tool.successRatePct}%) | latencja sr/p50/p95/max: ${tool.avgLatencyMs}/${tool.p50LatencyMs}/${tool.p95LatencyMs}/${tool.maxLatencyMs} ms | sr. tok: ${tool.avgTokens}`,
          false,
          8,
        )
      })
    }
    addLine('--------------------------------------------------------------------------------')
  }

  if (f.includeAlertsAndIncidents) {
    addLine(`5. AKTYWNE ALERTY ROZLACZEN I PRZEKROCZENIA PROGU LATENCJI (${params.alerts.length})`, true, 11)
    if (params.alerts.length === 0) {
      addLine('Brak aktywnych alertow rozlaczen lub degradacji SLA we flocie MCP.')
    } else {
      params.alerts.slice(0, 30).forEach((al, idx) => {
        addLine(
          `${idx + 1}. [${al.severity.toUpperCase()} / ${al.status}] ${redactText(al.serverName)} (${al.serverId}) | ${al.alertKind} | utracone cykle: ${al.consecutiveMissedHeartbeats} | przyczyna: ${redactText(al.reason)}`,
          true,
          8,
        )
      })
    }
    addLine('--------------------------------------------------------------------------------')
  }

  const LINES_PER_PAGE = 44
  const pages: Array<Array<{ text: string; bold?: boolean; size?: number }>> = []
  for (let i = 0; i < structuredLines.length; i += LINES_PER_PAGE) {
    pages.push(structuredLines.slice(i, i + LINES_PER_PAGE))
  }
  if (pages.length === 0) {
    pages.push([{ text: 'MCP Fleet Bulk Statistics Report', bold: true, size: 12 }])
  }

  const objects: Array<{ id: number; body: string }> = []
  const pageObjIds: number[] = []
  for (let p = 0; p < pages.length; p++) {
    pageObjIds.push(5 + p * 2)
  }

  objects.push({ id: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' })
  objects.push({
    id: 2,
    body: `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
  })
  objects.push({ id: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' })
  objects.push({ id: 4, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>' })

  for (let p = 0; p < pages.length; p++) {
    const pageObjId = 5 + p * 2
    const contentObjId = 6 + p * 2
    const pageLines = pages[p]!

    const streamOps: string[] = ['BT']
    let currentY = 795
    for (const lineItem of pageLines) {
      const fontRef = lineItem.bold ? '/F2' : '/F1'
      const fontSize = lineItem.size ?? 9
      const escaped = escapePdfStringLiteral(lineItem.text)
      streamOps.push(`${fontRef} ${fontSize} Tf`)
      streamOps.push(`1 0 0 1 42 ${currentY} Tm`)
      streamOps.push(`(${escaped}) Tj`)
      currentY -= fontSize + 6
    }
    streamOps.push('/F1 8 Tf')
    streamOps.push('1 0 0 1 42 28 Tm')
    streamOps.push(
      `(${escapePdfStringLiteral(`Strona ${p + 1} z ${pages.length} | MCP Fleet Bulk Stats | SHA-256: ${params.bundleSha256.slice(0, 24)}...`)}) Tj`,
    )
    streamOps.push('ET')

    const streamContent = streamOps.join('\n')
    const streamByteLength = Buffer.byteLength(streamContent, 'utf8')

    objects.push({
      id: pageObjId,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>`,
    })
    objects.push({
      id: contentObjId,
      body: `<< /Length ${streamByteLength} >>\nstream\n${streamContent}\nendstream`,
    })
  }

  let pdfText = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'
  const offsets: number[] = [0]

  for (const obj of objects) {
    offsets[obj.id] = Buffer.byteLength(pdfText, 'utf8')
    pdfText += `${obj.id} 0 obj\n${obj.body}\nendobj\n`
  }

  const xrefOffset = Buffer.byteLength(pdfText, 'utf8')
  const totalObjCount = objects.length + 1
  pdfText += `xref\n0 ${totalObjCount}\n`
  pdfText += '0000000000 65535 f \n'
  for (let i = 1; i < totalObjCount; i++) {
    const off = String(offsets[i] ?? 0).padStart(10, '0')
    pdfText += `${off} 00000 n \n`
  }

  pdfText += `trailer\n<< /Size ${totalObjCount} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  return {
    buffer: Buffer.from(pdfText, 'utf8'),
    pageCount: pages.length,
  }
}

function compileMcpFleetStatsCsvContent(params: {
  exportId: string
  generatedAt: string
  exportProfile: McpFleetBulkExportProfile
  bundleSha256: string
  appliedFilters: McpFleetBulkStatsExportResult['appliedFilters']
  statistics: McpFleetBulkStatsSummary
  serverRows: McpFleetBulkStatsServerRow[]
  connections: McpFleetActiveConnection[]
  tools: McpFleetToolTelemetryItem[]
  alerts: McpFleetDisconnectAlert[]
}): {
  content: string
  rowCount: number
  sectionCounts: {
    summaryRows: number
    serverRows: number
    connectionRows: number
    toolRows: number
    alertRows: number
  }
} {
  const s = params.statistics
  const f = params.appliedFilters
  const lines: string[] = []

  lines.push(
    [
      'Sekcja',
      'ID Serwera',
      'Nazwa Serwera',
      'Transport',
      'Obiekt / Narzedzie / Sesja',
      'Grupa / Profil',
      'Status Zdrowia',
      'Stan Polaczenia / Pinning',
      'Uptime 24h (%)',
      'Wywolania Lacznie',
      'Wywolania OK',
      'Bledy',
      'Success Rate (%)',
      'Error Rate (%)',
      'Czestotliwosc (wyw/min)',
      'Sr Latencja / RTT (ms)',
      'p50 Latencja (ms)',
      'p95 Latencja / 24h RTT (ms)',
      'Max Latencja / Tokeny',
      'Szczegoly / Rozklad Bledow',
      'Znacznik Czasu',
    ]
      .map(escapeCsvCell)
      .join(','),
  )

  // 1. Summary KPI Row
  lines.push(
    [
      'PODSUMOWANIE_FLOTY',
      params.exportId,
      `Flota MCP (${s.includedServersCount}/${s.totalFleetServers} serwerow)`,
      params.exportProfile,
      `Narzedzia: ${s.matchedToolsCount}/${s.totalRegisteredToolsCount}`,
      `grupa:${f.toolGroupFilter ?? 'all'} | szukaj:${f.toolSearchQuery || '-'}`,
      s.offlineServersCount > 0 ? 'critical' : s.degradedServersCount > 0 ? 'degraded' : 'optimal',
      `Healthy:${s.healthyServersCount} | Degraded:${s.degradedServersCount} | Offline:${s.offlineServersCount}`,
      s.fleetUptime24hPct,
      s.totalToolCalls,
      s.totalSuccessCalls,
      s.totalErrorCalls,
      s.fleetSuccessRatePct,
      s.fleetErrorRatePct,
      s.fleetInvocationsPerMin,
      s.avgToolLatencyMs,
      s.p50ToolLatencyMs,
      s.p95ToolLatencyMs,
      `HB_RTT:${s.avgHeartbeatRttMs}ms | 24h_RTT:${s.avg24hRttMs}ms`,
      `Sesje:${s.activeConnectionsCount} | Alerty:${s.activeAlertsCount} | SHA256:${params.bundleSha256}`,
      params.generatedAt,
    ]
      .map(escapeCsvCell)
      .join(','),
  )
  const summaryRows = 1
  let serverRowsCount = 0
  let connectionRowsCount = 0
  let toolRowsCount = 0
  let alertRowsCount = 0

  // 2. Per-Server Statistics Rows
  if (f.includeServerAnalytics) {
    for (const srv of params.serverRows) {
      lines.push(
        [
          'SERWER_MCP',
          srv.serverId,
          srv.serverName,
          srv.transport,
          srv.endpointOrCommand,
          srv.serverKind,
          srv.healthStatus,
          `${srv.connectionState} | pin:${srv.pinStatus}`,
          srv.uptime24hPct,
          srv.totalToolCalls,
          srv.successfulCalls,
          srv.failedCalls,
          srv.successRatePct,
          srv.errorRatePct,
          srv.invocationsPerMin,
          srv.avgLatencyMs,
          srv.lastHeartbeatRttMs ?? '',
          srv.p9524hRttMs,
          `peak:${srv.peakInvocationsPerMin}/min | narz:${srv.activeToolsInvokedCount}/${srv.registeredToolsCount}`,
          `RPC:${srv.rpcProtocolErrorsCount} | Timeout:${srv.timeoutErrorsCount} | Policy:${srv.policyBlockErrorsCount} | Validation:${srv.validationErrorsCount}`,
          params.generatedAt,
        ]
          .map(escapeCsvCell)
          .join(','),
      )
      serverRowsCount += 1
    }
  }

  // 3. Active Agent Session Connections Rows
  if (f.includeActiveConnections) {
    for (const conn of params.connections) {
      lines.push(
        [
          'POLACZENIE_SESJI',
          conn.serverId,
          conn.serverName,
          conn.transport,
          `${conn.agentLabel} (${conn.sessionId})`,
          conn.profileId,
          conn.status,
          `ost_narzedzie:${conn.lastTool ?? '-'}`,
          '',
          conn.toolCallCount,
          Math.max(0, conn.toolCallCount - conn.errorCount),
          conn.errorCount,
          conn.successRatePct,
          conn.toolCallCount > 0 ? Number(((conn.errorCount / conn.toolCallCount) * 100).toFixed(2)) : 0,
          '',
          conn.avgLatencyMs,
          '',
          '',
          `zadania_rpc:${conn.requestCount}`,
          `polaczono:${conn.connectedAt}`,
          conn.lastSeenAt,
        ]
          .map(escapeCsvCell)
          .join(','),
      )
      connectionRowsCount += 1
    }
  }

  // 4. Per-Tool Telemetry Rows
  if (f.includeToolTelemetry) {
    for (const tool of params.tools) {
      lines.push(
        [
          'NARZEDZIE_MCP',
          tool.serverId,
          tool.serverName,
          tool.transport,
          tool.toolName,
          tool.toolGroup,
          tool.healthStatus,
          tool.lastStatus,
          '',
          tool.totalCalls,
          tool.successCount,
          tool.errorCount,
          tool.successRatePct,
          tool.totalCalls > 0 ? Number(((tool.errorCount / tool.totalCalls) * 100).toFixed(2)) : 0,
          '',
          tool.avgLatencyMs,
          tool.p50LatencyMs,
          tool.p95LatencyMs,
          `max:${tool.maxLatencyMs}ms | avg_tok:${tool.avgTokens}`,
          `suma_tokenow:${tool.totalTokens}`,
          tool.lastCalledAt ?? params.generatedAt,
        ]
          .map(escapeCsvCell)
          .join(','),
      )
      toolRowsCount += 1
    }
  }

  // 5. Active Alerts Rows
  if (f.includeAlertsAndIncidents) {
    for (const al of params.alerts) {
      lines.push(
        [
          'ALERT_FLOTY',
          al.serverId,
          al.serverName,
          al.transport,
          al.alertId,
          al.alertKind,
          al.severity,
          al.status,
          '',
          al.consecutiveFailures,
          0,
          al.consecutiveMissedHeartbeats,
          '',
          '',
          '',
          al.observedRttMs ?? al.lastKnownRttMs ?? '',
          '',
          '',
          '',
          al.reason,
          al.triggeredAt,
        ]
          .map(escapeCsvCell)
          .join(','),
      )
      alertRowsCount += 1
    }
  }

  const totalDataRows =
    summaryRows + serverRowsCount + connectionRowsCount + toolRowsCount + alertRowsCount

  return {
    content: `\uFEFF${lines.join('\n')}\n`,
    rowCount: totalDataRows,
    sectionCounts: {
      summaryRows,
      serverRows: serverRowsCount,
      connectionRows: connectionRowsCount,
      toolRows: toolRowsCount,
      alertRows: alertRowsCount,
    },
  }
}

export function generateMcpFleetBulkStatisticsReport(params: {
  request: McpFleetBulkStatsRequest
  generatedBy: string
  overview: McpFleetOverviewReport
  pingHistory: McpFleetPingLatency24hReport
}): McpFleetBulkStatsExportResult {
  const exportId = `mcp_stats_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
  const generatedAt = new Date().toISOString()
  const dateSlug = generatedAt.slice(0, 10)
  const exportProfile: McpFleetBulkExportProfile =
    params.request.exportProfile ?? 'full_fleet_stats'

  const requestedIds = Array.isArray(params.request.serverIds)
    ? params.request.serverIds.map((s) => s.trim()).filter(Boolean)
    : []

  let selectedServers = params.overview.servers
  if (exportProfile === 'degraded_incident_pack') {
    const degraded = params.overview.servers.filter((s) => s.healthStatus !== 'healthy')
    selectedServers = degraded.length > 0 ? degraded : params.overview.servers
  } else if (requestedIds.length > 0 && !requestedIds.includes('all')) {
    const matched = params.overview.servers.filter((s) => requestedIds.includes(s.serverId))
    if (matched.length > 0) {
      selectedServers = matched
    }
  }

  const selectedServerIdSet = new Set(selectedServers.map((s) => s.serverId))
  const hbMap = new Map(
    (params.overview.heartbeatMonitor?.serverHeartbeats ?? []).map((hb) => [hb.serverId, hb]),
  )
  const analyticsMap = new Map(
    (params.overview.serverAnalytics?.servers ?? []).map((sa) => [sa.serverId, sa]),
  )
  const trend24hMap = new Map(
    (params.pingHistory?.series ?? []).map((st) => [st.serverId, st]),
  )

  const serverRows = selectedServers.map((srv) =>
    buildServerRow({
      srv,
      hb: hbMap.get(srv.serverId),
      analytics: analyticsMap.get(srv.serverId),
      trend24h: trend24hMap.get(srv.serverId),
    }),
  )

  const rawGroup = params.request.toolGroupFilter?.trim() || null
  const toolGroupFilter = rawGroup && rawGroup !== 'all' ? rawGroup : null
  const toolSearchQuery = (params.request.toolSearchQuery ?? '').trim()
  const qLower = toolSearchQuery.toLowerCase()

  const filteredConnections = params.overview.activeConnections.filter((c) =>
    selectedServerIdSet.has(c.serverId),
  )

  const filteredTools = params.overview.toolMetrics
    .filter((t) => {
      if (!selectedServerIdSet.has(t.serverId)) return false
      if (toolGroupFilter && t.toolGroup !== toolGroupFilter) return false
      if (!qLower) return true
      return (
        t.toolName.toLowerCase().includes(qLower) ||
        t.toolGroup.toLowerCase().includes(qLower) ||
        t.serverName.toLowerCase().includes(qLower)
      )
    })
    .sort((a, b) => b.totalCalls - a.totalCalls || a.toolName.localeCompare(b.toolName))

  const filteredAlerts = (params.overview.heartbeatMonitor?.activeAlerts ?? []).filter((a) =>
    selectedServerIdSet.has(a.serverId),
  )

  const appliedFilters: McpFleetBulkStatsExportResult['appliedFilters'] = {
    selectedServerIds: selectedServers.map((s) => s.serverId),
    toolGroupFilter,
    toolSearchQuery,
    includeServerAnalytics: params.request.includeServerAnalytics !== false,
    includeActiveConnections: params.request.includeActiveConnections !== false,
    includeToolTelemetry: params.request.includeToolTelemetry !== false,
    includeAlertsAndIncidents: params.request.includeAlertsAndIncidents !== false,
  }

  const healthyServersCount = serverRows.filter((s) => s.healthStatus === 'healthy').length
  const degradedServersCount = serverRows.filter((s) => s.healthStatus === 'degraded').length
  const offlineServersCount = serverRows.filter((s) => s.healthStatus === 'offline').length
  const pinnedServersCount = serverRows.filter((s) => s.pinStatus === 'pinned').length
  const unpinnedOrDriftServersCount = serverRows.length - pinnedServersCount

  const totalToolCalls = serverRows.reduce((acc, s) => acc + s.totalToolCalls, 0)
  const totalSuccessCalls = serverRows.reduce((acc, s) => acc + s.successfulCalls, 0)
  const totalErrorCalls = serverRows.reduce((acc, s) => acc + s.failedCalls, 0)
  const fleetSuccessRatePct =
    totalToolCalls > 0 ? Number(((totalSuccessCalls / totalToolCalls) * 100).toFixed(2)) : 100
  const fleetErrorRatePct =
    totalToolCalls > 0 ? Number(((totalErrorCalls / totalToolCalls) * 100).toFixed(2)) : 0
  const fleetInvocationsPerMin = Number(
    serverRows.reduce((acc, s) => acc + s.invocationsPerMin, 0).toFixed(2),
  )

  const activeToolsWithCalls = filteredTools.filter((t) => t.totalCalls > 0)
  const avgToolLatencyMs =
    activeToolsWithCalls.length > 0
      ? Math.round(
          activeToolsWithCalls.reduce((acc, t) => acc + t.avgLatencyMs, 0) /
            activeToolsWithCalls.length,
        )
      : params.overview.fleetSummary.fleetAvgLatencyMs
  const p50ToolLatencyMs =
    activeToolsWithCalls.length > 0
      ? Math.round(
          activeToolsWithCalls.reduce((acc, t) => acc + t.p50LatencyMs, 0) /
            activeToolsWithCalls.length,
        )
      : params.overview.fleetSummary.fleetP50LatencyMs
  const p95ToolLatencyMs =
    activeToolsWithCalls.length > 0
      ? Math.max(...activeToolsWithCalls.map((t) => t.p95LatencyMs))
      : params.overview.fleetSummary.fleetP95LatencyMs

  const hbValues = serverRows
    .map((s) => s.lastHeartbeatRttMs)
    .filter((v): v is number => typeof v === 'number')
  const avgHeartbeatRttMs =
    hbValues.length > 0
      ? Math.round(hbValues.reduce((acc, v) => acc + v, 0) / hbValues.length)
      : (params.overview.heartbeatMonitor?.fleetAvgHeartbeatRttMs ?? 0)
  const maxHeartbeatRttMs =
    hbValues.length > 0
      ? Math.max(...hbValues)
      : (params.overview.heartbeatMonitor?.fleetMaxHeartbeatRttMs ?? 0)

  const avg24hRttMs =
    serverRows.length > 0
      ? Math.round(serverRows.reduce((acc, s) => acc + s.avg24hRttMs, 0) / serverRows.length)
      : 0
  const p9524hRttMs =
    serverRows.length > 0 ? Math.max(...serverRows.map((s) => s.p9524hRttMs)) : 0
  const fleetUptime24hPct =
    serverRows.length > 0
      ? Number(
          (serverRows.reduce((acc, s) => acc + s.uptime24hPct, 0) / serverRows.length).toFixed(2),
        )
      : 100

  const statistics: McpFleetBulkStatsSummary = {
    totalFleetServers: params.overview.servers.length,
    includedServersCount: serverRows.length,
    healthyServersCount,
    degradedServersCount,
    offlineServersCount,
    pinnedServersCount,
    unpinnedOrDriftServersCount,
    activeConnectionsCount: filteredConnections.length,
    totalRegisteredToolsCount: serverRows.reduce((acc, s) => acc + s.registeredToolsCount, 0),
    matchedToolsCount: filteredTools.length,
    activeToolsInvokedCount: activeToolsWithCalls.length,
    totalToolCalls,
    totalSuccessCalls,
    totalErrorCalls,
    fleetSuccessRatePct,
    fleetErrorRatePct,
    fleetInvocationsPerMin,
    avgToolLatencyMs,
    p50ToolLatencyMs,
    p95ToolLatencyMs,
    avgHeartbeatRttMs,
    maxHeartbeatRttMs,
    avg24hRttMs,
    p9524hRttMs,
    fleetUptime24hPct,
    activeAlertsCount: filteredAlerts.length,
  }

  const bundleTitle =
    exportProfile === 'degraded_incident_pack'
      ? `Masowy Raport Statystyk Floty MCP — Pakiet Degradacji i Incydentów (${serverRows.length} serw.)`
      : exportProfile === 'custom_server_batch'
        ? `Masowy Raport Statystyk Floty MCP — Wybrany Batch (${serverRows.length}/${params.overview.servers.length} serw.)`
        : `Masowy Raport Statystyk Całej Floty MCP (${serverRows.length} serwerów)`

  const bundleSha256 = createHash('sha256')
    .update(
      JSON.stringify({
        exportId,
        generatedAt,
        exportProfile,
        appliedFilters,
        statistics,
        servers: serverRows.map((r) => `${r.serverId}:${r.totalToolCalls}:${r.errorRatePct}`),
      }),
    )
    .digest('hex')

  const profileSlug =
    exportProfile === 'degraded_incident_pack'
      ? 'incydenty'
      : exportProfile === 'custom_server_batch'
        ? `batch-${serverRows.length}s`
        : 'cala-flota'

  let pdf: McpFleetBulkStatsExportResult['pdf'] = null
  if (params.request.format === 'pdf' || params.request.format === 'both') {
    const compiledPdf = compileMcpFleetStatsPdf14Buffer({
      exportId,
      bundleTitle,
      generatedAt,
      generatedBy: params.generatedBy,
      exportProfile,
      bundleSha256,
      appliedFilters,
      statistics,
      serverRows,
      connections: filteredConnections,
      tools: filteredTools,
      alerts: filteredAlerts,
    })
    pdf = {
      fileName: `mcp-flota-statystyki-${profileSlug}-${dateSlug}.pdf`,
      mimeType: 'application/pdf',
      pdfVersion: '1.4',
      pageCount: compiledPdf.pageCount,
      byteSize: compiledPdf.buffer.byteLength,
      base64: compiledPdf.buffer.toString('base64'),
    }
  }

  let csv: McpFleetBulkStatsExportResult['csv'] = null
  if (params.request.format === 'csv' || params.request.format === 'both') {
    const compiledCsv = compileMcpFleetStatsCsvContent({
      exportId,
      generatedAt,
      exportProfile,
      bundleSha256,
      appliedFilters,
      statistics,
      serverRows,
      connections: filteredConnections,
      tools: filteredTools,
      alerts: filteredAlerts,
    })
    csv = {
      fileName: `mcp-flota-statystyki-${profileSlug}-${dateSlug}.csv`,
      mimeType: 'text/csv;charset=utf-8',
      rowCount: compiledCsv.rowCount,
      sectionCounts: compiledCsv.sectionCounts,
      byteSize: Buffer.byteLength(compiledCsv.content, 'utf8'),
      content: compiledCsv.content,
    }
  }

  return {
    exportId,
    bundleTitle,
    generatedAt,
    generatedBy: params.generatedBy,
    exportProfile,
    appliedFilters,
    statistics,
    serverRows,
    bundleSha256,
    pdf,
    csv,
  }
}
