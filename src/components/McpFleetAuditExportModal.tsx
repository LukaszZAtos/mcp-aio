import {
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Layers,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  McpFleetAuditExportReceipt,
  McpFleetAuditReport,
  McpFleetBulkPdfExportReport,
  McpFleetBulkStatsExportResult,
  McpFleetServerNode,
} from '../types'

interface McpFleetAuditExportModalProps {
  isOpen: boolean
  initialServerId?: string
  initialMode?: 'bulk_pdf' | 'single_audit'
  availableServers: McpFleetServerNode[]
  onClose: () => void
}

export function downloadBase64Pdf(base64Data: string, fileName: string) {
  const binaryString = window.atob(base64Data)
  const bytes = new Uint8Array(binaryString.length)
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i)
  }
  const blob = new Blob([bytes], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function downloadCsvContent(csvContent: string, fileName: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function downloadMarkdownText(markdown: string, fileName: string) {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function McpFleetAuditExportModal({
  isOpen,
  initialServerId = 'all',
  initialMode = 'bulk_pdf',
  availableServers,
  onClose,
}: McpFleetAuditExportModalProps) {
  const [exportMode, setExportMode] = useState<'bulk_pdf' | 'single_audit'>(initialMode)

  // Bulk PDF Export State
  const [bulkProfile, setBulkProfile] = useState<
    'full_fleet_status' | 'custom_server_batch' | 'degraded_incident_pack'
  >('full_fleet_status')
  const [selectedBatchServerIds, setSelectedBatchServerIds] = useState<string[]>([])
  const [includeExecutiveKpis, setIncludeExecutiveKpis] = useState<boolean>(true)
  const [includePerServerStatusSheets, setIncludePerServerStatusSheets] = useState<boolean>(true)
  const [include24hLatencyTrends, setInclude24hLatencyTrends] = useState<boolean>(true)
  const [includeActiveAlertsAndIncidents, setIncludeActiveAlertsAndIncidents] = useState<boolean>(true)
  const [bulkIncludeRawJsonRpc, setBulkIncludeRawJsonRpc] = useState<boolean>(true)
  const [maxFramesPerServer, setMaxFramesPerServer] = useState<number>(6)
  const [bulkReport, setBulkReport] = useState<McpFleetBulkPdfExportReport | null>(null)
  const [bulkCompiling, setBulkCompiling] = useState<boolean>(false)
  const [bulkCsvDownloading, setBulkCsvDownloading] = useState<boolean>(false)

  // Single/Scoped Audit Export State
  const [selectedServerId, setSelectedServerId] = useState<string>(initialServerId)
  const [includeRawJsonRpcTraces, setIncludeRawJsonRpcTraces] = useState<boolean>(true)
  const [maxJsonRpcFrames, setMaxJsonRpcFrames] = useState<number>(16)
  const [activePreviewTab, setActivePreviewTab] = useState<'summary' | 'jsonrpc' | 'markdown'>('summary')

  const [compiling, setCompiling] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<McpFleetAuditReport | null>(null)
  const [history, setHistory] = useState<McpFleetAuditExportReceipt[]>([])
  const [copiedBanner, setCopiedBanner] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen) {
      setSelectedServerId(initialServerId || 'all')
      setExportMode(initialMode)
      if (availableServers.length > 0 && selectedBatchServerIds.length === 0) {
        setSelectedBatchServerIds(availableServers.map((s) => s.serverId))
      }
    }
  }, [isOpen, initialServerId, initialMode, availableServers, selectedBatchServerIds.length])

  const handleCompileBulkFleetPdf = useCallback(
    async (
      profileOverride?: 'full_fleet_status' | 'custom_server_batch' | 'degraded_incident_pack',
      serverIdsOverride?: string[],
    ) => {
      const targetProfile = profileOverride ?? bulkProfile
      const targetServerIds = serverIdsOverride ?? selectedBatchServerIds
      setBulkCompiling(true)
      setError(null)
      try {
        const res = await apiRequest<McpFleetBulkPdfExportReport>(
          '/api/mcp/fleet-overview/bulk-export-pdf',
          {
            method: 'POST',
            body: JSON.stringify({
              exportProfile: targetProfile,
              serverIds:
                targetProfile === 'custom_server_batch' && targetServerIds.length > 0
                  ? targetServerIds
                  : undefined,
              includeExecutiveKpis,
              includePerServerStatusSheets,
              include24hLatencyTrends,
              includeActiveAlertsAndIncidents,
              includeRawJsonRpcTraces: bulkIncludeRawJsonRpc,
              maxJsonRpcFramesPerServer: maxFramesPerServer,
            }),
          },
        )
        setBulkReport(res)
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Nie udało się wygenerować masowego raportu PDF ze stanu floty MCP.',
        )
      } finally {
        setBulkCompiling(false)
      }
    },
    [
      bulkProfile,
      selectedBatchServerIds,
      includeExecutiveKpis,
      includePerServerStatusSheets,
      include24hLatencyTrends,
      includeActiveAlertsAndIncidents,
      bulkIncludeRawJsonRpc,
      maxFramesPerServer,
    ],
  )

  const handleDownloadBulkFleetCsv = useCallback(async () => {
    setBulkCsvDownloading(true)
    setError(null)
    try {
      const mappedProfile =
        bulkProfile === 'full_fleet_status' ? 'full_fleet_stats' : bulkProfile
      const res = await apiRequest<{ report: McpFleetBulkStatsExportResult }>(
        '/api/mcp/fleet-overview/bulk-export-stats',
        {
          method: 'POST',
          body: {
            format: 'csv',
            exportProfile: mappedProfile,
            serverIds:
              mappedProfile === 'custom_server_batch' && selectedBatchServerIds.length > 0
                ? selectedBatchServerIds
                : undefined,
            includeServerAnalytics: includePerServerStatusSheets,
            includeActiveConnections: true,
            includeToolTelemetry: true,
            includeAlertsAndIncidents: includeActiveAlertsAndIncidents,
          },
        },
      )
      if (res.report.csv) {
        downloadCsvContent(res.report.csv.content, res.report.csv.fileName)
        setCopiedBanner(
          `Pobrano masowy raport CSV ze statystykami floty MCP (${res.report.csv.fileName} · ${res.report.csv.rowCount} wierszy · SHA-256: ${res.report.bundleSha256.slice(0, 16)}…).`,
        )
        window.setTimeout(() => setCopiedBanner(null), 4500)
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się wygenerować masowego raportu CSV ze statystykami floty MCP.',
      )
    } finally {
      setBulkCsvDownloading(false)
    }
  }, [
    bulkProfile,
    selectedBatchServerIds,
    includePerServerStatusSheets,
    includeActiveAlertsAndIncidents,
  ])

  const handleCompileAuditReport = useCallback(
    async (serverScopeOverride?: string) => {
      const targetScope = serverScopeOverride ?? selectedServerId
      setCompiling(true)
      setError(null)
      try {
        const res = await apiRequest<{
          report: McpFleetAuditReport
          history: McpFleetAuditExportReceipt[]
        }>('/api/mcp/fleet-overview/export-report', {
          method: 'POST',
          body: JSON.stringify({
            serverId: targetScope === 'all' ? null : targetScope,
            format: 'both',
            includeRawJsonRpcTraces,
            includeHeartbeatMetrics: true,
            includeServerAnalytics: true,
            maxJsonRpcFrames,
          }),
        })
        setReport(res.report)
        setHistory(res.history ?? [])
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Nie udało się skompilować raportu audytowego floty MCP.')
      } finally {
        setCompiling(false)
      }
    },
    [selectedServerId, includeRawJsonRpcTraces, maxJsonRpcFrames],
  )

  useEffect(() => {
    if (isOpen) {
      void handleCompileBulkFleetPdf()
      void handleCompileAuditReport(initialServerId || 'all')
    }
  }, [isOpen, initialServerId, handleCompileBulkFleetPdf, handleCompileAuditReport])

  if (!isOpen) return null

  const toggleBatchServer = (serverId: string) => {
    setBulkProfile('custom_server_batch')
    setSelectedBatchServerIds((prev) => {
      if (prev.includes(serverId)) {
        const next = prev.filter((id) => id !== serverId)
        return next.length > 0 ? next : [serverId]
      }
      return [...prev, serverId]
    })
  }

  const handleCopyMarkdown = async () => {
    if (!report) return
    try {
      await navigator.clipboard.writeText(report.markdownContent)
      setCopiedBanner('Skopiowano raport Markdown oraz pieczęć SHA-256 do schowka.')
      setTimeout(() => setCopiedBanner(null), 3000)
    } catch {
      setCopiedBanner('Nie udało się skopiować do schowka.')
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Masowy Eksport Raportu ze Stanu Floty MCP (PDF 1.4 & Markdown)"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-5xl rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-6">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <FileDown className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Masowy Eksport Raportu ze Stanu Floty MCP (Bulk Fleet Status PDF 1.4 & JSON-RPC Audit)
              </h2>
              <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30">
                Multi-Server Batch PDF 1.4 + SHA-256 Manifests
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Kompiluje zbiorczy wielostronicowy raport PDF 1.4 dla całej floty lub wybranej grupy serwerów MCP (podsumowanie KPI, karty statusu i pinningu per serwer, trendy 24h Ping RTT, alerty rozłączeń oraz ramki JSON-RPC 2.0).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-md border border-slate-300 dark:border-slate-700 overflow-hidden text-xs">
              <button
                type="button"
                onClick={() => setExportMode('bulk_pdf')}
                className={`px-3 py-1.5 font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
                  exportMode === 'bulk_pdf'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                Masowy Eksport Floty PDF (Bulk)
              </button>
              <button
                type="button"
                onClick={() => setExportMode('single_audit')}
                className={`px-3 py-1.5 font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
                  exportMode === 'single_audit'
                    ? 'bg-blue-600 text-white'
                    : 'bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5" />
                Audyt JSON-RPC & Markdown
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Zamknij okno eksportu raportu floty MCP"
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {error && (
          <div className="m-4 p-3 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {copiedBanner && (
          <div className="mx-4 mt-3 p-2.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>{copiedBanner}</span>
          </div>
        )}

        {exportMode === 'bulk_pdf' ? (
          <div className="p-5 space-y-4 max-h-[76vh] overflow-y-auto">
            {/* Bulk Configuration & Batch Server Selection */}
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Profil Masowego Eksportu PDF:
                  </span>
                  <div className="inline-flex flex-wrap gap-1.5">
                    {(
                      [
                        {
                          id: 'full_fleet_status',
                          label: `Cała Flota MCP (${availableServers.length} serwerów)`,
                        },
                        {
                          id: 'custom_server_batch',
                          label: `Wybrany Batch Serwerów (${selectedBatchServerIds.length})`,
                        },
                        {
                          id: 'degraded_incident_pack',
                          label: 'Pakiet Incydentów i Degradacji',
                        },
                      ] as const
                    ).map((prof) => (
                      <button
                        key={prof.id}
                        type="button"
                        onClick={() => {
                          setBulkProfile(prof.id)
                          if (prof.id === 'full_fleet_status') {
                            const allIds = availableServers.map((s) => s.serverId)
                            setSelectedBatchServerIds(allIds)
                          }
                          void handleCompileBulkFleetPdf(prof.id)
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                          bulkProfile === prof.id
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {prof.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={bulkCompiling}
                    onClick={() => void handleCompileBulkFleetPdf()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-800 hover:bg-slate-700 text-white disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${bulkCompiling ? 'animate-spin' : ''}`} />
                    {bulkCompiling ? 'Kompilacja PDF 1.4…' : 'Przelicz Masowy PDF'}
                  </button>

                  {bulkReport && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadBase64Pdf(
                          bulkReport.compiledPdfDocument.base64Pdf,
                          bulkReport.compiledPdfDocument.fileName,
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-md bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer shadow-sm whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Pobierz Masowy Raport PDF ({Math.max(1, Math.round(bulkReport.compiledPdfDocument.byteSize / 1024))} KB ·{' '}
                      {bulkReport.compiledPdfDocument.pageCount} str.)
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={bulkCsvDownloading}
                    onClick={() => void handleDownloadBulkFleetCsv()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md border border-emerald-600/40 bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    {bulkCsvDownloading ? 'Generowanie CSV…' : 'Pobierz Masowy Raport CSV'}
                  </button>
                </div>
              </div>

              {/* Multi-Server Batch Checkboxes */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>Zaznacz serwery MCP do ujęcia w masowym raporcie PDF:</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const allIds = availableServers.map((s) => s.serverId)
                        setSelectedBatchServerIds(allIds)
                        setBulkProfile('full_fleet_status')
                        void handleCompileBulkFleetPdf('full_fleet_status', allIds)
                      }}
                      className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Zaznacz wszystkie ({availableServers.length})
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {availableServers.map((srv) => {
                    const isChecked =
                      bulkProfile === 'full_fleet_status' ||
                      selectedBatchServerIds.includes(srv.serverId)
                    return (
                      <label
                        key={srv.serverId}
                        className={`p-2 rounded-md border flex items-center justify-between gap-2 text-xs cursor-pointer ${
                          isChecked
                            ? 'bg-indigo-500/10 border-indigo-500/40 text-slate-900 dark:text-slate-100'
                            : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-500'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleBatchServer(srv.serverId)}
                            className="rounded border-slate-300 dark:border-slate-700"
                          />
                          <div className="truncate">
                            <div className="font-medium truncate">{srv.serverName}</div>
                            <div className="text-[10px] font-mono text-slate-500 truncate">
                              {srv.serverId} · {srv.transport}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-mono rounded uppercase shrink-0 ${
                            srv.healthStatus === 'healthy'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : srv.healthStatus === 'degraded'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-red-500/15 text-red-700 dark:text-red-300'
                          }`}
                        >
                          {srv.healthStatus}
                        </span>
                      </label>
                    )
                  })}
                </div>
              </div>

              {/* Included PDF Sections Checkboxes */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
                <span className="font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Sekcje Raportu PDF:
                </span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeExecutiveKpis}
                    onChange={(e) => setIncludeExecutiveKpis(e.target.checked)}
                  />
                  <span>Podsumowanie Wykonawcze KPI</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includePerServerStatusSheets}
                    onChange={(e) => setIncludePerServerStatusSheets(e.target.checked)}
                  />
                  <span>Karty Statusu i Pinningu per Serwer</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={include24hLatencyTrends}
                    onChange={(e) => setInclude24hLatencyTrends(e.target.checked)}
                  />
                  <span>Trendy 24h Ping RTT</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeActiveAlertsAndIncidents}
                    onChange={(e) => setIncludeActiveAlertsAndIncidents(e.target.checked)}
                  />
                  <span>Alerty Rozłączeń i Incydenty</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkIncludeRawJsonRpc}
                    onChange={(e) => setBulkIncludeRawJsonRpc(e.target.checked)}
                  />
                  <span>Zbiorczy Zrzut JSON-RPC 2.0</span>
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <span>Ramek/serwer:</span>
                  <select
                    value={maxFramesPerServer}
                    onChange={(e) => setMaxFramesPerServer(Number.parseInt(e.target.value, 10) || 6)}
                    className="px-1.5 py-0.5 text-xs rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 font-mono"
                  >
                    <option value={4}>4</option>
                    <option value={6}>6</option>
                    <option value={10}>10</option>
                  </select>
                </label>
              </div>
            </div>

            {bulkCompiling && !bulkReport ? (
              <div className="py-12 text-center space-y-2">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto text-indigo-600 dark:text-indigo-400" />
                <p className="text-xs text-slate-500">
                  Kompilowanie masowego raportu ze stanu floty MCP do wielostronicowego dokumentu PDF 1.4…
                </p>
              </div>
            ) : bulkReport ? (
              <div className="space-y-4">
                {/* Executive Summary & Bundle SHA-256 Strip */}
                <div className="p-3.5 rounded-lg bg-indigo-500/5 border border-indigo-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {bulkReport.bundleTitle}
                    </span>
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                      Bundle SHA-256: {bulkReport.bundleSha256Seal.slice(0, 24)}…
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-500">
                    <span>
                      Serwery: {bulkReport.includedServersCount}/{bulkReport.totalFleetServersCount}
                    </span>
                    <span>SLA Uptime: {bulkReport.executiveSummary.fleetUptimePct}%</span>
                    <span>Śr. RTT 24h: {bulkReport.executiveSummary.avgFleetPingRttMs} ms</span>
                    <span>
                      PDF 1.4: {bulkReport.compiledPdfDocument.pageCount} str. ({Math.round(bulkReport.compiledPdfDocument.byteSize / 1024)} KB)
                    </span>
                  </div>
                </div>

                {/* Per-Server Manifests Table */}
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-[11px] text-slate-500">
                        <th className="py-2 px-3">Serwer MCP w Pakiecie PDF</th>
                        <th className="py-2 px-3 font-mono">Status / Połączenie</th>
                        <th className="py-2 px-3 font-mono text-right">24h Avg / P95 RTT</th>
                        <th className="py-2 px-3 font-mono text-right">Uptime 24h</th>
                        <th className="py-2 px-3 font-mono text-right">Wywołania (Err%)</th>
                        <th className="py-2 px-3 font-mono text-right">Ramki RPC</th>
                        <th className="py-2 px-3 font-mono">Manifest SHA-256 Karty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {bulkReport.serverManifests.map((m) => (
                        <tr key={m.serverId}>
                          <td className="py-2 px-3">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {m.serverName}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500">
                              {m.serverId} · {m.transport} ({m.exposedToolsCount} narz.)
                            </div>
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px]">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                m.healthStatus === 'healthy'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : m.healthStatus === 'degraded'
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : 'bg-red-500/15 text-red-700 dark:text-red-300'
                              }`}
                            >
                              {m.healthStatus}
                            </span>{' '}
                            <span className="text-slate-500">({m.pinStatus})</span>
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right">
                            {m.avg24hRttMs} ms / {m.p95Rtt24hMs} ms
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right text-emerald-600 dark:text-emerald-400 font-semibold">
                            {m.uptimePct}%
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right">
                            {m.totalToolCalls} ({m.errorRatePct}%)
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right text-indigo-600 dark:text-indigo-400">
                            {m.tracedJsonRpcFramesCount}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                            {m.serverSheetSha256.slice(0, 16)}…
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Compiled PDF Text Layout Excerpt Preview */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                      <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-500" />
                      Podgląd Struktury Dokumentu PDF 1.4 ({bulkReport.compiledPdfDocument.fileName})
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      MIME: {bulkReport.compiledPdfDocument.mimeType} · v{bulkReport.compiledPdfDocument.pdfVersion}
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] max-h-48 overflow-y-auto">
                    <pre className="whitespace-pre-wrap">{bulkReport.compiledPdfDocument.textPreviewExcerpt}</pre>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <>
            {/* Scope & Compilation Controls for Single/Detailed Audit Mode */}
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <Server className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span className="font-medium">Zakres serwerów MCP:</span>
                  <select
                    value={selectedServerId}
                    onChange={(e) => {
                      const next = e.target.value
                      setSelectedServerId(next)
                      void handleCompileAuditReport(next)
                    }}
                    className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 font-mono"
                  >
                    <option value="all">Cała flota MCP ({availableServers.length} serwerów)</option>
                    {availableServers.map((srv) => (
                      <option key={srv.serverId} value={srv.serverId}>
                        {srv.serverName} ({srv.transport})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeRawJsonRpcTraces}
                    onChange={(e) => setIncludeRawJsonRpcTraces(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700"
                  />
                  <span>Dołącz surowe ramki JSON-RPC 2.0</span>
                </label>

                <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                  <span>Limit ramek RPC:</span>
                  <select
                    value={maxJsonRpcFrames}
                    onChange={(e) => setMaxJsonRpcFrames(Number.parseInt(e.target.value, 10) || 16)}
                    className="px-2 py-1 text-xs rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 font-mono"
                  >
                    <option value={8}>8 ramek</option>
                    <option value={16}>16 ramek</option>
                    <option value={28}>28 ramek</option>
                  </select>
                </label>

                <button
                  type="button"
                  disabled={compiling}
                  onClick={() => void handleCompileAuditReport()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-800 hover:bg-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 text-white disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${compiling ? 'animate-spin' : ''}`} />
                  {compiling ? 'Kompilacja raportu…' : 'Przelicz Raport'}
                </button>
              </div>

              {report && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadBase64Pdf(report.pdfBase64, report.pdfFileName)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Pobierz PDF ({Math.max(1, Math.round(report.pdfByteSize / 1024))} KB · {report.pdfPageCount} str.)
                  </button>

                  <button
                    type="button"
                    onClick={() => downloadMarkdownText(report.markdownContent, report.markdownFileName)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    Pobierz Markdown (.md)
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyMarkdown()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Kopiuj
                  </button>
                </div>
              )}
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 max-h-[72vh] overflow-y-auto">
              {compiling && !report ? (
                <div className="py-12 text-center space-y-2">
                  <RefreshCw className="w-6 h-6 animate-spin mx-auto text-blue-600 dark:text-blue-400" />
                  <p className="text-xs text-slate-500">
                    Kompilowanie surowych śladów JSON-RPC 2.0 i metryk zdrowia serwerów MCP do dokumentu PDF 1.4…
                  </p>
                </div>
              ) : report ? (
                <>
                  {/* Cryptographic Verification Strip */}
                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        Raport Audytowy: {report.reportId}
                      </span>
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                        SHA-256: {report.reportSha256.slice(0, 24)}…
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-500">
                      <span>Serwery: {report.serverHealthMetrics.length}</span>
                      <span>Ramki JSON-RPC: {report.rawJsonRpcTraces.totalFramesCompiled}</span>
                      <span>Rozmiar PDF: {report.pdfByteSize} B ({report.pdfPageCount} str.)</span>
                      <span>Wygenerowano: {formatTimestamp(report.generatedAt)}</span>
                    </div>
                  </div>

                  {/* Preview Tabs */}
                  <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                    <button
                      type="button"
                      onClick={() => setActivePreviewTab('summary')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                        activePreviewTab === 'summary'
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Server className="w-3.5 h-3.5" />
                      Metryki Zdrowia i Analityka Serwerów ({report.serverHealthMetrics.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActivePreviewTab('jsonrpc')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                        activePreviewTab === 'jsonrpc'
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Terminal className="w-3.5 h-3.5" />
                      Skompilowane Ślady JSON-RPC 2.0 ({report.rawJsonRpcTraces.totalFramesCompiled})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActivePreviewTab('markdown')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                        activePreviewTab === 'markdown'
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <FileCode2 className="w-3.5 h-3.5" />
                      Podgląd Źródła Audytu Markdown
                    </button>
                  </div>

                  {activePreviewTab === 'summary' && (
                    <div className="space-y-4">
                      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-[11px] text-slate-500">
                              <th className="py-2 px-3">Serwer MCP</th>
                              <th className="py-2 px-3 font-mono">Transport</th>
                              <th className="py-2 px-3 font-mono">Zdrowie / Heartbeat</th>
                              <th className="py-2 px-3 font-mono text-right">Wywołania</th>
                              <th className="py-2 px-3 font-mono text-right">Częstotliwość</th>
                              <th className="py-2 px-3 font-mono text-right">Błędy (Error Rate)</th>
                              <th className="py-2 px-3 font-mono text-right">Śr. / p95 Latencja</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {report.serverHealthMetrics.map((srv) => (
                              <tr key={srv.serverId}>
                                <td className="py-2 px-3">
                                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                                    {srv.serverName}
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-500">
                                    {srv.serverId}
                                  </div>
                                </td>
                                <td className="py-2 px-3 font-mono text-[11px]">{srv.transport}</td>
                                <td className="py-2 px-3 font-mono text-[11px]">
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                      srv.healthStatus === 'healthy'
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                        : srv.healthStatus === 'degraded'
                                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                          : 'bg-red-500/15 text-red-700 dark:text-red-300'
                                    }`}
                                  >
                                    {srv.healthStatus}
                                  </span>{' '}
                                  <span className="text-slate-500">
                                    ({srv.lastHeartbeatRttMs ?? '-'} ms RTT · {srv.uptimePct}% up)
                                  </span>
                                </td>
                                <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold">
                                  {srv.totalInvocations}
                                </td>
                                <td className="py-2 px-3 font-mono tabular-nums text-right text-blue-600 dark:text-blue-400">
                                  {srv.invocationsPerMin}/min
                                </td>
                                <td className="py-2 px-3 font-mono tabular-nums text-right">
                                  <span
                                    className={
                                      srv.errorRatePct > 10
                                        ? 'text-red-600 dark:text-red-400 font-semibold'
                                        : 'text-slate-700 dark:text-slate-300'
                                    }
                                  >
                                    {srv.errorCalls} ({srv.errorRatePct}%)
                                  </span>
                                </td>
                                <td className="py-2 px-3 font-mono tabular-nums text-right">
                                  {srv.avgLatencyMs} / {srv.p95LatencyMs} ms
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {history.length > 0 && (
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            Ostatnie Pokwitowania Eksportu Audytu Floty MCP ({history.length})
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {history.slice(0, 4).map((item) => (
                              <div
                                key={item.reportId}
                                className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] font-mono"
                              >
                                <div className="truncate">
                                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                                    {item.reportId}
                                  </span>{' '}
                                  · <span className="text-slate-500">{item.scopeServerName}</span>
                                </div>
                                <span className="text-emerald-600 dark:text-emerald-400 shrink-0">
                                  {item.jsonRpcFramesCompiledCount} RPC · {item.reportSha256.slice(0, 10)}…
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {activePreviewTab === 'jsonrpc' && (
                    <div className="space-y-3">
                      {report.rawJsonRpcTraces.frames.map((frame) => (
                        <div
                          key={frame.frameId}
                          className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2 font-mono">
                              <span
                                className={`px-1.5 py-0.5 text-[10px] font-bold rounded uppercase ${
                                  frame.status === 'ok'
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-red-500/15 text-red-700 dark:text-red-300'
                                }`}
                              >
                                {frame.status}
                              </span>
                              <span className="font-semibold text-blue-600 dark:text-blue-400">
                                {frame.toolName}
                              </span>
                              <span className="text-slate-500">({frame.serverId})</span>
                              <span className="text-[11px] text-slate-500">
                                id={frame.jsonRpcId} · {frame.latencyMs} ms · SHA-256:{' '}
                                {frame.payloadSha256.slice(0, 16)}…
                              </span>
                            </div>
                            <span className="text-[11px] font-mono text-slate-500">
                              {formatTimestamp(frame.capturedAt)}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                            <div className="p-2.5 rounded bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
                              <div className="text-[10px] uppercase text-blue-400 mb-1">
                                JSON-RPC 2.0 Request (tools/call)
                              </div>
                              <pre className="whitespace-pre-wrap break-all">
                                {JSON.stringify(frame.rawRequestJsonRpc, null, 2)}
                              </pre>
                            </div>
                            <div className="p-2.5 rounded bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
                              <div className="text-[10px] uppercase text-emerald-400 mb-1">
                                JSON-RPC 2.0 Response
                              </div>
                              <pre className="whitespace-pre-wrap break-all">
                                {JSON.stringify(frame.rawResponseJsonRpc, null, 2)}
                              </pre>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {activePreviewTab === 'markdown' && (
                    <div className="p-3.5 rounded-lg bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto max-h-[420px]">
                      <pre className="whitespace-pre-wrap">{report.markdownContent}</pre>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
