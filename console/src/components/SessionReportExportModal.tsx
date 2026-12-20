import { __t } from '../lib/i18n'
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FileText,
  GitBranch,
  Layers,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import { useModalFocus } from '../lib/modal-focus'
import type {
  AgentRunRecord,
  DojoSessionAuditReport,
  DojoSessionReportExportReceipt,
} from '../types'

interface SessionReportExportModalProps {
  open: boolean
  onClose: () => void
  selectedRunId: string | null
  availableRuns: AgentRunRecord[]
}

function triggerBrowserBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = window.atob(base64)
  const bytes = new Uint8Array(binaryString.length)
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i)
  }
  return bytes
}

export function SessionReportExportModal({
  open,
  onClose,
  selectedRunId,
  availableRuns,
}: SessionReportExportModalProps) {
  const [targetRunId, setTargetRunId] = useState<string>(selectedRunId ?? availableRuns[0]?.id ?? '')
  const [includeExecutionLogs, setIncludeExecutionLogs] = useState(true)
  const [includeMemoryGraph, setIncludeMemoryGraph] = useState(true)
  const [includeSkillCheckpoints, setIncludeSkillCheckpoints] = useState(true)

  const [report, setReport] = useState<DojoSessionAuditReport | null>(null)
  const [history, setHistory] = useState<DojoSessionReportExportReceipt[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'structured' | 'markdown' | 'pdf_meta'>('structured')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [downloadedNotice, setDownloadedNotice] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  useModalFocus(open, onClose, dialogRef)

  useEffect(() => {
    if (selectedRunId) {
      setTargetRunId(selectedRunId)
    } else if (!targetRunId && availableRuns[0]?.id) {
      setTargetRunId(availableRuns[0].id)
    }
  }, [selectedRunId, availableRuns, targetRunId])

  const compileReport = useCallback(
    async (overrideRunId?: string) => {
      const effectiveRunId = overrideRunId ?? targetRunId
      setLoading(true)
      setError(null)
      setDownloadedNotice(null)
      try {
        const res = await apiRequest<{
          report: DojoSessionAuditReport
          history: DojoSessionReportExportReceipt[]
        }>('/api/dojo/session-report/export', {
          method: 'POST',
          body: {
            runId: effectiveRunId || null,
            format: 'both',
            includeExecutionLogs,
            includeMemoryGraph,
            includeSkillCheckpoints,
          },
        })
        setReport(res.report)
        setHistory(res.history)
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : __t('nie-udalo-sie-skompilowac-raportu-sr1kb7'),
        )
      } finally {
        setLoading(false)
      }
    },
    [targetRunId, includeExecutionLogs, includeMemoryGraph, includeSkillCheckpoints],
  )

  useEffect(() => {
    if (open) {
      void compileReport(selectedRunId ?? targetRunId)
    }
  }, [open, selectedRunId, compileReport, targetRunId])

  if (!open) return null

  function handleDownloadMarkdown() {
    if (!report) return
    const blob = new Blob([report.markdownContent], { type: 'text/markdown;charset=utf-8' })
    triggerBrowserBlobDownload(blob, report.markdownFileName)
    setDownloadedNotice(__t('pobrano-raport-markdown-0-y1g13x', { 0: report.markdownFileName }))
  }

  function handleDownloadPdf() {
    if (!report) return
    const bytes = base64ToUint8Array(report.pdfBase64)
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' })
    triggerBrowserBlobDownload(blob, report.pdfFileName)
    setDownloadedNotice(
      __t('pobrano-raport-pdf-1-4-rtup3r', { 0: report.pdfFileName, 1: (report.pdfByteSize / 1024).toFixed(1), 2: report.pdfPageCount }),
    )
  }

  async function handleCopyText(key: string, text: string) {
    if (await copyTextSafe(text)) {
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(null), 1600)
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-report-export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-raised/75 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-5xl rounded-lg bg-surface border border-line shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3 bg-raised/70">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-accent" />
              <h2
                id="session-report-export-modal-title"
                className="text-sm font-semibold text-ink"
              >
                {__t('eksport-raportu-audytowego-sesji-dojo-m29gcy')}</h2>
              <span className="px-2 py-0.5 text-micro font-mono rounded bg-accent/15 text-ink border border-accent/30">
                SHA-256 Sealed Audit
              </span>
            </div>
            <p className="text-xs text-muted-ink">
              {__t('kompiluje-logi-wykonania-dojo-i-sx7t4k')}</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={__t('zamknij-okno-eksportu-raportu-sesji-9b51pa')}
            className="p-1.5 rounded-md border border-line text-muted-ink hover:text-ink hover:bg-raised cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Configuration Bar */}
        <div className="px-5 py-3.5 border-b border-line bg-surface flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs">
              <span className="font-medium text-ink">{__t('sesja-przebieg-dojo-kq5154')}</span>
              <select aria-label={__t('zamknij-okno-eksportu-raportu-sesji-9b51pa')}
                value={targetRunId}
                onChange={(e) => {
                  setTargetRunId(e.target.value)
                  void compileReport(e.target.value)
                }}
                className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
              >
                {availableRuns.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title.slice(0, 48)} ({r.id} · {r.status})
                  </option>
                ))}
              </select>
            </label>

            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeExecutionLogs}
                  onChange={(e) => setIncludeExecutionLogs(e.target.checked)}
                  className="rounded border-line"
                />
                <span>{__t('logi-wykonania-dojo-45opx5')}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeMemoryGraph}
                  onChange={(e) => setIncludeMemoryGraph(e.target.checked)}
                  className="rounded border-line"
                />
                <span>{__t('graf-pamieci-5irqmb')}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSkillCheckpoints}
                  onChange={(e) => setIncludeSkillCheckpoints(e.target.checked)}
                  className="rounded border-line"
                />
                <span>{__t('checkpointy-ewolucji-skilli-3kg368')}</span>
              </label>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void compileReport()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {__t('przelicz-raport-kxnsym')}{' '}</button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!report || loading}
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-raised text-ink hover:opacity-90 disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {__t('pobierz-markdown-md-1ms0v7')}{' '}</button>

            <button
              type="button"
              disabled={!report || loading}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {__t('pobierz-raport-pdf-pdf-dv2h27')}{' '}</button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {error && (
            <div className="p-3.5 rounded-md bg-danger-soft border border-danger-soft text-xs text-ink">
              {error}
            </div>
          )}

          {downloadedNotice && (
            <div className="p-3 rounded-md bg-ok-soft border border-ok-soft text-xs text-ink flex items-center justify-between gap-2">
              <span className="font-medium">{downloadedNotice}</span>
              <span className="font-mono text-xs">
                SHA-256: {report?.reportSha256.slice(0, 20)}…
              </span>
            </div>
          )}

          {loading && !report ? (
            <div className="space-y-3 py-6">
              <div className="h-16 rounded-md bg-raised animate-pulse" />
              <div className="h-56 rounded-md bg-raised animate-pulse" />
            </div>
          ) : report ? (
            <>
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-md bg-raised border border-line">
                  <span className="text-muted-ink block">{__t('dziennik-wykonania-dojo-39n3la')}</span>
                  <p className="text-sm font-semibold font-mono tabular-nums mt-0.5">
                    {report.executionLogs.stepsCount} {__t('krokow-u72vs1')}{' '}{report.executionLogs.toolCallsCount} {__t('wywolan-mcp-hkuqvy')}{' '}</p>
                  <span className="text-xs font-mono text-muted-ink">
                    {__t('slady-protokolu-nhdoj2')}{' '}{report.executionLogs.correlatedTraces.length} {__t('bledy-sqhgdg')}{' '}{report.executionLogs.errorStepsCount}
                  </span>
                </div>

                <div className="p-3 rounded-md bg-raised border border-line">
                  <span className="text-muted-ink block">{__t('topologia-grafu-pamieci-c506zq')}</span>
                  <p className="text-sm font-semibold font-mono tabular-nums mt-0.5">
                    {report.memoryGraph.totalGraphNodesCount} {__t('wezlow-7aln6m')}{' '}{report.memoryGraph.totalGraphEdgesCount} {__t('krawedzi-vxr7mo')}{' '}</p>
                  <span className="text-xs font-mono text-muted-ink">
                    {__t('notatki-sesyjne-a2o4gu')}{' '}{report.memoryGraph.sessionMemoriesCount}
                  </span>
                </div>

                <div className="p-3 rounded-md bg-raised border border-line">
                  <span className="text-muted-ink block">{__t('checkpointy-ewolucji-skilli-a165n4')}</span>
                  <p className="text-sm font-semibold font-mono tabular-nums mt-0.5 text-ok">
                    {report.skillEvolutionCheckpoints.totalCheckpointsCount} {__t('pkt-gxyv8k')}{__t('r130.liftPct', { pct: report.skillEvolutionCheckpoints.avgSuccessRateLiftPct })}
                  </p>
                  <span className="text-xs font-mono text-muted-ink">
                    {__t('redukcja-tokenow-4vrfaw')}{report.skillEvolutionCheckpoints.avgTokenReductionPct}%
                  </span>
                </div>

                <div className="p-3 rounded-md bg-raised border border-line">
                  <span className="text-muted-ink block">{__t('artefakty-pdf-1-4-sha-lb574p')}</span>
                  <p className="text-sm font-semibold font-mono tabular-nums mt-0.5">
                    {report.pdfPageCount} {__t('str-loibjv')}{' '}{(report.pdfByteSize / 1024).toFixed(1)} KB
                  </p>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="text-micro font-mono text-muted-ink truncate">
                      {report.reportSha256.slice(0, 18)}…
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyText('sha', report.reportSha256)}
                      className="text-micro text-accent hover:underline cursor-pointer shrink-0"
                    >
                      {copiedKey === 'sha' ? __t('skopiowano-qkqmur') : __t('kopiuj-sha-h82zgp')}
                    </button>
                  </div>
                </div>
              </div>

              {/* View Mode Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
                <div className="inline-flex p-1 rounded-md bg-raised border border-line">
                  <button
                    type="button"
                    onClick={() => setActiveTab('structured')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                      activeTab === 'structured'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    {__t('przeglad-sekcji-audytowych-7oap5a')}{' '}</button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('markdown')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                      activeTab === 'markdown'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink'
                    }`}
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    {__t('kod-zrodlowy-markdown-md-y1fihi')}{' '}</button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('pdf_meta')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                      activeTab === 'pdf_meta'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {__t('specyfikacja-dokumentu-pdf-1-4-uir10s')}{history.length})
                  </button>
                </div>

                <div className="text-xs font-mono text-muted-ink">
                  {__t('pliki-docelowe-cs6k0e')}{' '}<code className="text-ink">{report.markdownFileName}</code> /{' '}
                  <code className="text-ink">{report.pdfFileName}</code>
                </div>
              </div>

              {activeTab === 'structured' && (
                <div className="space-y-4">
                  {/* Section 1: Execution Logs */}
                  <div className="rounded-md border border-line overflow-hidden">
                    <div className="px-4 py-2.5 bg-raised border-b border-line flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Terminal className="w-3.5 h-3.5 text-accent" />
                        <span>{__t('1-dziennik-wykonania-dojo-dojo-qt5u79')}</span>
                      </div>
                      <span className="text-xs font-mono text-muted-ink">
                        {report.executionLogs.steps.length} {__t('krokow-u72vs1')}{' '}{report.tokensUsed} tok · {report.totalDurationMs} ms
                      </span>
                    </div>
                    <div className="overflow-x-auto max-h-60">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-line bg-raised/50 text-xs text-muted-ink">
                            <th className="py-2 px-3 font-mono">#</th>
                            <th className="py-2 px-3">{__t('rodzaj-welsav')}</th>
                            <th className="py-2 px-3">{__t('operacja-krok-0qfo8w')}</th>
                            <th className="py-2 px-3 font-mono">{__t('narzedzie-mcp-kw3ijv')}</th>
                            <th className="py-2 px-3 font-mono text-right">{__t('czas-xlq0t4')}</th>
                            <th className="py-2 px-3 font-mono text-right">{__t('tokeny-ld3rch')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {report.executionLogs.steps.map((step) => (
                            <tr key={step.stepIndex} className="hover:bg-raised/80">
                              <td className="py-2 px-3 font-mono tabular-nums text-muted-ink">
                                {step.stepIndex}
                              </td>
                              <td className="py-2 px-3 font-mono text-xs">
                                <span
                                  className={
                                    step.kind === 'error'
                                      ? 'text-danger font-semibold'
                                      : step.kind === 'final_answer'
                                        ? 'text-ok font-semibold'
                                        : 'text-ink'
                                  }
                                >
                                  {step.kind}
                                </span>
                              </td>
                              <td className="py-2 px-3 max-w-md truncate" title={step.title}>
                                {step.title}
                              </td>
                              <td className="py-2 px-3 font-mono text-xs text-accent">
                                {step.tool || '—'}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums text-right">
                                {step.durationMs} ms
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums text-right">
                                {step.tokens}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Section 2: Memory Graph */}
                  <div className="rounded-md border border-line overflow-hidden">
                    <div className="px-4 py-2.5 bg-raised border-b border-line flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <GitBranch className="w-3.5 h-3.5 text-accent" />
                        <span>{__t('2-graf-pamieci-i-relacje-778tyc')}</span>
                      </div>
                      <span className="text-xs font-mono text-muted-ink">
                        {report.memoryGraph.nodes.length} {__t('wezlow-7aln6m')}{' '}{report.memoryGraph.edges.length} {__t('krawedzi-vxr7mo')}{' '}</span>
                    </div>
                    <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="space-y-1.5 max-h-48 overflow-y-auto">
                        <span className="text-xs font-semibold text-muted-ink block">
                          {__t('wezly-grafu-pamieci-memory-entity-1zahrx')}</span>
                        {report.memoryGraph.nodes.map((node) => (
                          <div
                            key={`${node.kind}:${node.id}`}
                            className="p-2 rounded bg-raised border border-line space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-2 font-mono text-xs">
                              <span className="font-semibold text-ink truncate">
                                [{node.kind}] {node.id}
                              </span>
                              <span className="text-muted-ink shrink-0">deg={node.degree}</span>
                            </div>
                            <p className="text-xs text-ink line-clamp-1">
                              {node.excerpt}
                            </p>
                          </div>
                        ))}
                      </div>

                      <div className="space-y-1.5 max-h-48 overflow-y-auto">
                        <span className="text-xs font-semibold text-muted-ink block">
                          {__t('krawedzie-relacji-grafu-wiedzy-semantic-7rohhl')}</span>
                        {report.memoryGraph.edges.map((edge) => (
                          <div
                            key={edge.id}
                            className="p-2 rounded bg-raised border border-line space-y-0.5 font-mono text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate">
                                {edge.fromKind}:{edge.fromId} → {edge.toKind}:{edge.toId}
                              </span>
                              <span className="text-accent font-semibold shrink-0">
                                {edge.relation}
                              </span>
                            </div>
                            {edge.note && (
                              <p className="text-micro font-sans text-muted-ink truncate">{edge.note}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Section 3: Skill Evolution Checkpoints */}
                  <div className="rounded-md border border-line overflow-hidden">
                    <div className="px-4 py-2.5 bg-raised border-b border-line flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Sparkles className="w-3.5 h-3.5 text-ok" />
                        <span>{__t('3-punkty-kontrolne-ewolucji-skilli-x7hyib')}</span>
                      </div>
                      <span className="text-xs font-mono text-muted-ink">
                        {report.skillEvolutionCheckpoints.checkpoints.length} {__t('punktow-kontrolnych-biiq26')}{' '}</span>
                    </div>
                    <div className="p-3.5 space-y-2.5 max-h-56 overflow-y-auto">
                      {report.skillEvolutionCheckpoints.checkpoints.map((cp) => (
                        <div
                          key={cp.checkpointId}
                          className="p-3 rounded-md bg-raised border border-line space-y-1.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-mono font-semibold text-ink">
                              #{cp.sessionNumber} · {cp.skillName} ({cp.fromVersion} → {cp.toVersion})
                            </div>
                            <div className="flex items-center gap-2 font-mono text-xs">
                              <span className="text-ok font-semibold">
                                +{cp.successRateLiftPct}{__t('skutecznosci-3m4zh5')}{' '}</span>
                              <span className="text-accent">
                                -{cp.tokenReductionPct}{__t('tokenow-9h3gov')}{' '}</span>
                            </div>
                          </div>
                          <p className="text-xs text-ink">
                            <strong>{__t('r130.rootCause')}</strong> {cp.rootCauseAnalysis}
                          </p>
                          {cp.parameterTweaksSummary.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {cp.parameterTweaksSummary.map((tw, idx) => (
                                <span
                                  key={idx}
                                  className="px-2 py-0.5 rounded bg-surface border border-line font-mono text-micro"
                                >
                                  {tw.parameter}: {tw.beforeValue} → {tw.afterValue}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'markdown' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono text-muted-ink">
                      {report.markdownFileName} ({report.markdownContent.length} {__t('znakow-vbc552')}{' '}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyText('md', report.markdownContent)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-line hover:bg-raised cursor-pointer"
                    >
                      {copiedKey === 'md' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedKey === 'md' ? __t('skopiowano-markdown-g8243s') : __t('kopiuj-caly-markdown-hpfvil')}
                    </button>
                  </div>
                  <pre tabIndex={0} className="p-4 rounded-md bg-raised text-ink font-mono text-xs overflow-x-auto max-h-96 leading-relaxed whitespace-pre-wrap">
                    {report.markdownContent}
                  </pre>
                </div>
              )}

              {activeTab === 'pdf_meta' && (
                <div className="space-y-4 text-xs">
                  <div className="p-4 rounded-md bg-raised border border-line space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-ink">
                        {__t('weryfikacja-binarnego-dokumentu-pdf-1-85n4m9')}</h3>
                      <span className="px-2 py-0.5 rounded bg-ok/15 text-ink font-mono text-xs">
                        %PDF-1.4 Binary Stream Verified
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs pt-1">
                      <div>
                        <span className="text-muted-ink block">{__t('nazwa-pliku-pdf-s48ox3')}</span>
                        <strong>{report.pdfFileName}</strong>
                      </div>
                      <div>
                        <span className="text-muted-ink block">{__t('rozmiar-i-paginacja-kz3ttm')}</span>
                        <strong>
                          {report.pdfByteSize} {__t('bajtow-v5quv8')}{report.pdfPageCount} {__t('stron-a4-075h8l')}{' '}</strong>
                      </div>
                      <div>
                        <span className="text-muted-ink block">{__t('bezposredni-url-pobierania-ccvgy3')}</span>
                        <a
                          href={`/api/dojo/session-report/download/${encodeURIComponent(report.runId)}?format=pdf`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-accent underline"
                        >
                          /api/dojo/session-report/download/{report.runId}?format=pdf
                        </a>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h3 className="font-semibold text-ink">
                      {__t('historia-wyeksportowanych-raportow-audytowych-se-6jyn6w')}{history.length})
                    </h3>
                    {history.length === 0 ? (
                      <p className="text-muted-ink">{__t('brak-wczesniejszych-eksportow-avongc')}</p>
                    ) : (
                      <div className="divide-y divide-line border border-line rounded-md max-h-56 overflow-y-auto">
                        {history.map((item) => (
                          <div
                            key={item.reportId}
                            className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-xs"
                          >
                            <div>
                              <span className="font-semibold text-ink">
                                {item.runTitle}
                              </span>{' '}
                              <span className="text-muted-ink">({item.runId})</span>
                              <div className="text-micro text-muted-ink">
                                {__t('kroki-483se1')}{' '}{item.stepsCount} {__t('wezly-grafu-6z7lrm')}{' '}{item.memoryNodesCount} {__t('krawedzie-dfmzhw')}{' '}
                                {item.memoryEdgesCount} {__t('checkpointy-9ofsjb')}{' '}{item.checkpointsCount}
                              </div>
                            </div>
                            <div className="text-right">
                              <span className="block text-ink">
                                PDF: {(item.pdfByteSize / 1024).toFixed(1)} KB ({item.pdfPageCount} {__t('str-i96a89')}{' '}</span>
                              <span className="text-micro text-muted-ink">
                                {formatTimestamp(item.generatedAt)} · SHA: {item.reportSha256.slice(0, 12)}…
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}
