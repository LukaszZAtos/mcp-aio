import { __t } from '../lib/i18n'
import {
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FileDown,
  FileText,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { useModalFocus } from '../lib/modal-focus'
import type {
  McpFleetAuditExportReceipt,
  McpFleetAuditReport,
  McpFleetServerNode,
} from '../types'

interface McpFleetAuditExportModalProps {
  isOpen: boolean
  initialServerId?: string
  availableServers: McpFleetServerNode[]
  onClose: () => void
}

function downloadBase64Pdf(base64Data: string, fileName: string) {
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
  availableServers,
  onClose,
}: McpFleetAuditExportModalProps) {
  const [selectedServerId, setSelectedServerId] = useState<string>(initialServerId)
  const [includeRawJsonRpcTraces, setIncludeRawJsonRpcTraces] = useState<boolean>(true)
  const [maxJsonRpcFrames, setMaxJsonRpcFrames] = useState<number>(16)
  const [activePreviewTab, setActivePreviewTab] = useState<'summary' | 'jsonrpc' | 'markdown'>('summary')

  const [compiling, setCompiling] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<McpFleetAuditReport | null>(null)
  const [history, setHistory] = useState<McpFleetAuditExportReceipt[]>([])
  const [copiedBanner, setCopiedBanner] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  useModalFocus(isOpen, onClose, dialogRef)

  useEffect(() => {
    if (isOpen) {
      setSelectedServerId(initialServerId || 'all')
    }
  }, [isOpen, initialServerId])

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
        setError(err instanceof Error ? err.message : __t('nie-udalo-sie-skompilowac-raportu-osl4dv'))
      } finally {
        setCompiling(false)
      }
    },
    [selectedServerId, includeRawJsonRpcTraces, maxJsonRpcFrames],
  )

  useEffect(() => {
    if (isOpen) {
      void handleCompileAuditReport(initialServerId || 'all')
    }
  }, [isOpen, initialServerId, handleCompileAuditReport])

  if (!isOpen) return null

  const handleCopyMarkdown = async () => {
    if (!report) return
    try {
      await navigator.clipboard.writeText(report.markdownContent)
      setCopiedBanner(__t('skopiowano-raport-markdown-oraz-pieczec-bio9re'))
      setTimeout(() => setCopiedBanner(null), 3000)
    } catch {
      setCopiedBanner(__t('nie-udalo-sie-skopiowac-do-c7ucmo'))
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={__t('fleet-audit-export-aria-q3v7wd')}
      className="fixed inset-0 z-50 flex items-center justify-center bg-raised/70 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-5xl rounded-lg bg-surface border border-line shadow-2xl overflow-hidden my-6">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-line bg-raised flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <FileDown className="w-4 h-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink">
                {__t('fleet-audit-export-title-x8k2mv')}
              </h2>
              <span className="px-2 py-0.5 text-micro font-mono rounded bg-accent/15 text-ink border border-accent/30">
                JSON-RPC 2.0 Traces + Server Health & Analytics
              </span>
            </div>
            <p className="text-xs text-muted-ink">
              {__t('kompiluje-surowe-ramki-json-rpc-36ccky')}{' '}<code className="font-mono">tools/call</code> {__t('i-odpowiedzi-metryki-zdrowia-i-gvajsk')}{' '}</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={__t('zamknij-okno-eksportu-raportu-floty-m3k6va')}
            className="p-1.5 rounded-md text-muted-ink hover:text-ink hover:bg-raised/60 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scope & Compilation Controls */}
        <div className="p-4 border-b border-line bg-surface flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-ink">
              <Server className="w-3.5 h-3.5 text-accent" />
              <span className="font-medium">{__t('zakres-serwerow-mcp-georip')}</span>
              <select aria-label={__t('fleet-audit-export-aria-q3v7wd')}
                value={selectedServerId}
                onChange={(e) => {
                  const next = e.target.value
                  setSelectedServerId(next)
                  void handleCompileAuditReport(next)
                }}
                className="px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line font-mono"
              >
                <option value="all">{__t('cala-flota-mcp-7tnfjw')}{availableServers.length} {__t('serwerow-k2fn5q')}</option>
                {availableServers.map((srv) => (
                  <option key={srv.serverId} value={srv.serverId}>
                    {srv.serverName} ({srv.transport})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={includeRawJsonRpcTraces}
                onChange={(e) => setIncludeRawJsonRpcTraces(e.target.checked)}
                className="rounded border-line"
              />
              <span>{__t('dolacz-surowe-ramki-json-rpc-8af8a1')}</span>
            </label>

            <label className="flex items-center gap-1.5 text-xs text-ink">
              <span>{__t('fleet-rpc-frame-limit-b6t1rn')}</span>
              <select
                value={maxJsonRpcFrames}
                onChange={(e) => setMaxJsonRpcFrames(Number.parseInt(e.target.value, 10) || 16)}
                className="px-2 py-1 text-xs rounded bg-raised border border-line font-mono"
              >
                <option value={8}>{__t('fleet-rpc-frames-0-j5p9cs', { 0: 8 })}</option>
                <option value={16}>{__t('fleet-rpc-frames-0-j5p9cs', { 0: 16 })}</option>
                <option value={28}>{__t('fleet-rpc-frames-0-j5p9cs', { 0: 28 })}</option>
              </select>
            </label>

            <button
              type="button"
              disabled={compiling}
              onClick={() => void handleCompileAuditReport()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-raised hover:bg-raised text-ink disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${compiling ? 'animate-spin' : ''}`} />
              {compiling ? __t('fleet-compiling-report-h2w4zy') : __t('przelicz-raport-hmheny')}
            </button>
          </div>

          {report && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => downloadBase64Pdf(report.pdfBase64, report.pdfFileName)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {__t('pobierz-pdf-0-kb-1-str-v7c2mx', {
                  0: Math.max(1, Math.round(report.pdfByteSize / 1024)),
                  1: report.pdfPageCount,
                })}
              </button>

              <button
                type="button"
                onClick={() => downloadMarkdownText(report.markdownContent, report.markdownFileName)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-line hover:bg-raised text-ink cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-ok" />
                {__t('pobierz-markdown-md-1ms0v7')}{' '}</button>

              <button
                type="button"
                onClick={() => void handleCopyMarkdown()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised text-ink cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                {__t('kopiuj-wvoq9f')}{' '}</button>
            </div>
          )}
        </div>

        {error && (
          <div className="m-4 p-3 rounded-md bg-danger-soft border border-danger text-xs text-ink">
            {error}
          </div>
        )}

        {copiedBanner && (
          <div className="mx-4 mt-3 p-2.5 rounded-md bg-ok-soft border border-ok text-xs text-ink flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-ok" />
            <span>{copiedBanner}</span>
          </div>
        )}

        {/* Modal Body */}
        <div className="p-5 space-y-4 max-h-[72vh] overflow-y-auto">
          {compiling && !report ? (
            <div className="py-12 text-center space-y-2">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto text-accent" />
              <p className="text-xs text-muted-ink">
                {__t('kompilowanie-surowych-sladow-json-rpc-ox3105')}</p>
            </div>
          ) : report ? (
            <>
              {/* Cryptographic Verification Strip */}
              <div className="p-3.5 rounded-lg bg-raised border border-line flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-ok" />
                  <span className="font-semibold text-ink">
                    {__t('raport-audytowy-matev9')}{' '}{report.reportId}
                  </span>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-ok/15 text-ink border border-ok/30">
                    SHA-256: {report.reportSha256.slice(0, 24)}…
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-muted-ink">
                  <span>{__t('fleet-servers-count-0-m7q3ld', { 0: report.serverHealthMetrics.length })}</span>
                  <span>{__t('fleet-json-rpc-frames-0-c4n8vx', { 0: report.rawJsonRpcTraces.totalFramesCompiled })}</span>
                  <span>{__t('fleet-pdf-size-0-b-1-str-s9r2pt', { 0: report.pdfByteSize, 1: report.pdfPageCount })}</span>
                  <span>{__t('fleet-generated-at-0-l3x6hb', { 0: formatTimestamp(report.generatedAt) })}</span>
                </div>
              </div>

              {/* Preview Tabs */}
              <div className="flex flex-wrap items-center gap-2 border-b border-line pb-2">
                <button
                  type="button"
                  onClick={() => setActivePreviewTab('summary')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    activePreviewTab === 'summary'
                      ? 'bg-accent text-on-accent'
                      : 'bg-raised text-ink'
                  }`}
                >
                  <Server className="w-3.5 h-3.5" />
                  {__t('metryki-zdrowia-i-analityka-serwerow-hhwsod')}{report.serverHealthMetrics.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActivePreviewTab('jsonrpc')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    activePreviewTab === 'jsonrpc'
                      ? 'bg-accent text-on-accent'
                      : 'bg-raised text-ink'
                  }`}
                >
                  <Terminal className="w-3.5 h-3.5" />
                  {__t('skompilowane-slady-json-rpc-2-2c4hye')}{report.rawJsonRpcTraces.totalFramesCompiled})
                </button>
                <button
                  type="button"
                  onClick={() => setActivePreviewTab('markdown')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    activePreviewTab === 'markdown'
                      ? 'bg-accent text-on-accent'
                      : 'bg-raised text-ink'
                  }`}
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  {__t('podglad-zrodla-audytu-markdown-6fkd2c')}{' '}</button>
              </div>

              {activePreviewTab === 'summary' && (
                <div className="space-y-4">
                  <div className="overflow-x-auto rounded-lg border border-line">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-line bg-raised text-xs text-muted-ink">
                          <th className="py-2 px-3">{__t('serwer-mcp-tabela-7gp3r')}</th>
                          <th className="py-2 px-3 font-mono">{__t('transport-13o52q')}</th>
                          <th className="py-2 px-3 font-mono">{__t('zdrowie-heartbeat-tabela-2kv9m')}</th>
                          <th className="py-2 px-3 font-mono text-right">{__t('wywolania-w5kfx2')}</th>
                          <th className="py-2 px-3 font-mono text-right">{__t('czestotliwosc-6uk9r4')}</th>
                          <th className="py-2 px-3 font-mono text-right">{__t('bledy-error-rate-k6thba')}</th>
                          <th className="py-2 px-3 font-mono text-right">{__t('sr-p95-latencja-2xwjbk')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {report.serverHealthMetrics.map((srv) => (
                          <tr key={srv.serverId}>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-ink">
                                {srv.serverName}
                              </div>
                              <div className="text-xs font-mono text-muted-ink">
                                {srv.serverId}
                              </div>
                            </td>
                            <td className="py-2 px-3 font-mono text-xs">{srv.transport}</td>
                            <td className="py-2 px-3 font-mono text-xs">
                              <span
                                className={`px-1.5 py-0.5 rounded text-micro font-bold uppercase ${
                                  srv.healthStatus === 'healthy'
                                    ? 'bg-ok/15 text-ok'
                                    : srv.healthStatus === 'degraded'
                                      ? 'bg-warn/15 text-warn'
                                      : 'bg-danger/15 text-danger'
                                }`}
                              >
                                {srv.healthStatus}
                              </span>{' '}
                              <span className="text-muted-ink">
                                ({srv.lastHeartbeatRttMs ?? '-'} ms RTT · {srv.uptimePct}% up)
                              </span>
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold">
                              {srv.totalInvocations}
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums text-right text-accent">
                              {srv.invocationsPerMin}/min
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums text-right">
                              <span
                                className={
                                  srv.errorRatePct > 10
                                    ? 'text-danger font-semibold'
                                    : 'text-ink'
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
                    <div className="p-3 rounded-lg bg-raised border border-line space-y-2">
                      <div className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                        {__t('ostatnie-pokwitowania-eksportu-audytu-floty-l46ry0')}{history.length})
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {history.slice(0, 4).map((item) => (
                          <div
                            key={item.reportId}
                            className="p-2 rounded bg-surface border border-line flex items-center justify-between gap-2 text-xs font-mono"
                          >
                            <div
                              className="min-w-0 flex-1 truncate"
                              title={`${item.reportId} · ${item.scopeServerName}`}
                            >
                              <span className="font-semibold text-ink">
                                {item.reportId}
                              </span>{' '}
                              · <span className="text-muted-ink">{item.scopeServerName}</span>
                            </div>
                            <span className="text-ok shrink-0">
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
                      className="p-3.5 rounded-lg bg-raised border border-line space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2 font-mono">
                          <span
                            className={`px-1.5 py-0.5 text-micro font-bold rounded uppercase ${
                              frame.status === 'ok'
                                ? 'bg-ok/15 text-ok'
                                : 'bg-danger/15 text-danger'
                            }`}
                          >
                            {frame.status}
                          </span>
                          <span className="font-semibold text-accent break-words" title={frame.toolName}>
                            {frame.toolName}
                          </span>
                          <span className="text-muted-ink">({frame.serverId})</span>
                          <span className="text-xs text-muted-ink">
                            id={frame.jsonRpcId} · {frame.latencyMs} ms · SHA-256:{' '}
                            {frame.payloadSha256.slice(0, 16)}…
                          </span>
                        </div>
                        <span className="text-xs font-mono text-muted-ink">
                          {formatTimestamp(frame.capturedAt)}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                        <div className="p-2.5 rounded bg-raised text-ink font-mono text-xs overflow-x-auto">
                          <div className="text-micro uppercase text-accent mb-1">
                            JSON-RPC 2.0 Request (tools/call)
                          </div>
                          <pre tabIndex={0} className="whitespace-pre-wrap break-all">
                            {JSON.stringify(frame.rawRequestJsonRpc, null, 2)}
                          </pre>
                        </div>
                        <div className="p-2.5 rounded bg-raised text-ink font-mono text-xs overflow-x-auto">
                          <div className="text-micro uppercase text-ok mb-1">
                            JSON-RPC 2.0 Response
                          </div>
                          <pre tabIndex={0} className="whitespace-pre-wrap break-all">
                            {JSON.stringify(frame.rawResponseJsonRpc, null, 2)}
                          </pre>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {activePreviewTab === 'markdown' && (
                <div className="p-3.5 rounded-lg bg-raised text-ink font-mono text-xs overflow-x-auto max-h-[420px]">
                  <pre tabIndex={0} className="whitespace-pre-wrap">{report.markdownContent}</pre>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}
