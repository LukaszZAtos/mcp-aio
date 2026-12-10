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
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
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
            : 'Nie udało się skompilować raportu audytowego sesji Dojo.',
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
    setDownloadedNotice(`Pobrano raport Markdown: ${report.markdownFileName}`)
  }

  function handleDownloadPdf() {
    if (!report) return
    const bytes = base64ToUint8Array(report.pdfBase64)
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' })
    triggerBrowserBlobDownload(blob, report.pdfFileName)
    setDownloadedNotice(
      `Pobrano raport PDF 1.4: ${report.pdfFileName} (${(report.pdfByteSize / 1024).toFixed(1)} KB, ${report.pdfPageCount} str.)`,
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
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-report-export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-5xl rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-[#0B0F17]">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2
                id="session-report-export-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Eksport Raportu Audytowego Sesji Dojo (PDF 1.4 / Markdown)
              </h2>
              <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30">
                SHA-256 Sealed Audit
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Kompiluje logi wykonania Dojo i ślady protokołu MCP, topologię grafu pamięci oraz punkty kontrolne ewolucji skilli do czystego pliku PDF lub Markdown.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij okno eksportu raportu sesji"
            className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Configuration Bar */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">Sesja / Przebieg Dojo:</span>
              <select
                value={targetRunId}
                onChange={(e) => {
                  setTargetRunId(e.target.value)
                  void compileReport(e.target.value)
                }}
                className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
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
                  className="rounded border-slate-300 dark:border-slate-700"
                />
                <span>Logi wykonania Dojo</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeMemoryGraph}
                  onChange={(e) => setIncludeMemoryGraph(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700"
                />
                <span>Graf pamięci</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSkillCheckpoints}
                  onChange={(e) => setIncludeSkillCheckpoints(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700"
                />
                <span>Checkpointy ewolucji skilli</span>
              </label>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void compileReport()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Przelicz raport
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!report || loading}
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Pobierz Markdown (.md)
            </button>

            <button
              type="button"
              disabled={!report || loading}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Pobierz Raport PDF (.pdf)
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {error && (
            <div className="p-3.5 rounded-md bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {downloadedNotice && (
            <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
              <span className="font-medium">{downloadedNotice}</span>
              <span className="font-mono text-[11px]">
                SHA-256: {report?.reportSha256.slice(0, 20)}…
              </span>
            </div>
          )}

          {loading && !report ? (
            <div className="space-y-3 py-6">
              <div className="h-16 rounded-md bg-slate-100 dark:bg-slate-800 animate-pulse" />
              <div className="h-56 rounded-md bg-slate-100 dark:bg-slate-800 animate-pulse" />
            </div>
          ) : report ? (
            <>
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500 block">Dziennik Wykonania Dojo</span>
                  <p className="text-sm font-semibold font-mono tabular-nums mt-0.5">
                    {report.executionLogs.stepsCount} kroków · {report.executionLogs.toolCallsCount} wywołań MCP
                  </p>
                  <span className="text-[11px] font-mono text-slate-500">
                    Ślady protokołu: {report.executionLogs.correlatedTraces.length} · Błędy: {report.executionLogs.errorStepsCount}
                  </span>
                </div>

                <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500 block">Topologia Grafu Pamięci</span>
                  <p className="text-sm font-semibold font-mono tabular-nums mt-0.5">
                    {report.memoryGraph.totalGraphNodesCount} węzłów · {report.memoryGraph.totalGraphEdgesCount} krawędzi
                  </p>
                  <span className="text-[11px] font-mono text-slate-500">
                    Notatki sesyjne: {report.memoryGraph.sessionMemoriesCount}
                  </span>
                </div>

                <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500 block">Checkpointy Ewolucji Skilli</span>
                  <p className="text-sm font-semibold font-mono tabular-nums mt-0.5 text-emerald-600 dark:text-emerald-400">
                    {report.skillEvolutionCheckpoints.totalCheckpointsCount} pkt · +{report.skillEvolutionCheckpoints.avgSuccessRateLiftPct}% lift
                  </p>
                  <span className="text-[11px] font-mono text-slate-500">
                    Redukcja tokenów: -{report.skillEvolutionCheckpoints.avgTokenReductionPct}%
                  </span>
                </div>

                <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500 block">Artefakty PDF 1.4 & SHA-256</span>
                  <p className="text-sm font-semibold font-mono tabular-nums mt-0.5">
                    {report.pdfPageCount} str. · {(report.pdfByteSize / 1024).toFixed(1)} KB
                  </p>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="text-[10px] font-mono text-slate-500 truncate">
                      {report.reportSha256.slice(0, 18)}…
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyText('sha', report.reportSha256)}
                      className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                    >
                      {copiedKey === 'sha' ? 'Skopiowano' : 'Kopiuj SHA'}
                    </button>
                  </div>
                </div>
              </div>

              {/* View Mode Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <div className="inline-flex p-1 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setActiveTab('structured')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                      activeTab === 'structured'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Przegląd Sekcji Audytowych
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('markdown')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                      activeTab === 'markdown'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    Kod źródłowy Markdown (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('pdf_meta')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                      activeTab === 'pdf_meta'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Specyfikacja Dokumentu PDF 1.4 & Historia ({history.length})
                  </button>
                </div>

                <div className="text-[11px] font-mono text-slate-500">
                  Pliki docelowe: <code className="text-slate-700 dark:text-slate-300">{report.markdownFileName}</code> /{' '}
                  <code className="text-slate-700 dark:text-slate-300">{report.pdfFileName}</code>
                </div>
              </div>

              {activeTab === 'structured' && (
                <div className="space-y-4">
                  {/* Section 1: Execution Logs */}
                  <div className="rounded-md border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Terminal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span>1. Dziennik Wykonania Dojo (Dojo Execution Logs & Protocol Traces)</span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500">
                        {report.executionLogs.steps.length} kroków · {report.tokensUsed} tok · {report.totalDurationMs} ms
                      </span>
                    </div>
                    <div className="overflow-x-auto max-h-60">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 text-[11px] text-slate-500">
                            <th className="py-2 px-3 font-mono">#</th>
                            <th className="py-2 px-3">Rodzaj</th>
                            <th className="py-2 px-3">Operacja / Krok</th>
                            <th className="py-2 px-3 font-mono">Narzędzie MCP</th>
                            <th className="py-2 px-3 font-mono text-right">Czas</th>
                            <th className="py-2 px-3 font-mono text-right">Tokeny</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {report.executionLogs.steps.map((step) => (
                            <tr key={step.stepIndex} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30">
                              <td className="py-2 px-3 font-mono tabular-nums text-slate-500">
                                {step.stepIndex}
                              </td>
                              <td className="py-2 px-3 font-mono text-[11px]">
                                <span
                                  className={
                                    step.kind === 'error'
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : step.kind === 'final_answer'
                                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                        : 'text-slate-700 dark:text-slate-300'
                                  }
                                >
                                  {step.kind}
                                </span>
                              </td>
                              <td className="py-2 px-3 max-w-md truncate" title={step.title}>
                                {step.title}
                              </td>
                              <td className="py-2 px-3 font-mono text-[11px] text-blue-600 dark:text-blue-400">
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
                  <div className="rounded-md border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <GitBranch className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        <span>2. Graf Pamięci i Relacje Semantyczne (Memory Graph Nodes & Edges)</span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500">
                        {report.memoryGraph.nodes.length} węzłów · {report.memoryGraph.edges.length} krawędzi
                      </span>
                    </div>
                    <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="space-y-1.5 max-h-48 overflow-y-auto">
                        <span className="text-[11px] font-semibold text-slate-500 block">
                          Węzły Grafu Pamięci (Memory & Entity Nodes)
                        </span>
                        {report.memoryGraph.nodes.map((node) => (
                          <div
                            key={`${node.kind}:${node.id}`}
                            className="p-2 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                [{node.kind}] {node.id}
                              </span>
                              <span className="text-slate-500 shrink-0">deg={node.degree}</span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-1">
                              {node.excerpt}
                            </p>
                          </div>
                        ))}
                      </div>

                      <div className="space-y-1.5 max-h-48 overflow-y-auto">
                        <span className="text-[11px] font-semibold text-slate-500 block">
                          Krawędzie Relacji Grafu Wiedzy (Semantic Edges)
                        </span>
                        {report.memoryGraph.edges.map((edge) => (
                          <div
                            key={edge.id}
                            className="p-2 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-0.5 font-mono text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate">
                                {edge.fromKind}:{edge.fromId} → {edge.toKind}:{edge.toId}
                              </span>
                              <span className="text-indigo-600 dark:text-indigo-400 font-semibold shrink-0">
                                {edge.relation}
                              </span>
                            </div>
                            {edge.note && (
                              <p className="text-[10px] font-sans text-slate-500 truncate">{edge.note}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Section 3: Skill Evolution Checkpoints */}
                  <div className="rounded-md border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>3. Punkty Kontrolne Ewolucji Skilli (Skill Evolution Checkpoints)</span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500">
                        {report.skillEvolutionCheckpoints.checkpoints.length} punktów kontrolnych
                      </span>
                    </div>
                    <div className="p-3.5 space-y-2.5 max-h-56 overflow-y-auto">
                      {report.skillEvolutionCheckpoints.checkpoints.map((cp) => (
                        <div
                          key={cp.checkpointId}
                          className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              #{cp.sessionNumber} · {cp.skillName} ({cp.fromVersion} → {cp.toVersion})
                            </div>
                            <div className="flex items-center gap-2 font-mono text-[11px]">
                              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                +{cp.successRateLiftPct}% skuteczności
                              </span>
                              <span className="text-blue-600 dark:text-blue-400">
                                -{cp.tokenReductionPct}% tokenów
                              </span>
                            </div>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            <strong>Root-Cause:</strong> {cp.rootCauseAnalysis}
                          </p>
                          {cp.parameterTweaksSummary.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {cp.parameterTweaksSummary.map((tw, idx) => (
                                <span
                                  key={idx}
                                  className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[10px]"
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
                    <span className="text-xs font-mono text-slate-500">
                      {report.markdownFileName} ({report.markdownContent.length} znaków)
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyText('md', report.markdownContent)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {copiedKey === 'md' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedKey === 'md' ? 'Skopiowano Markdown' : 'Kopiuj cały Markdown'}
                    </button>
                  </div>
                  <pre className="p-4 rounded-md bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto max-h-96 leading-relaxed whitespace-pre-wrap">
                    {report.markdownContent}
                  </pre>
                </div>
              )}

              {activeTab === 'pdf_meta' && (
                <div className="space-y-4 text-xs">
                  <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                        Weryfikacja Binarnego Dokumentu PDF 1.4
                      </h3>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono text-[11px]">
                        %PDF-1.4 Binary Stream Verified
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-[11px] pt-1">
                      <div>
                        <span className="text-slate-500 block">Nazwa pliku PDF:</span>
                        <strong>{report.pdfFileName}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Rozmiar i paginacja:</span>
                        <strong>
                          {report.pdfByteSize} bajtów ({report.pdfPageCount} stron A4)
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Bezpośredni URL pobierania:</span>
                        <a
                          href={`/api/dojo/session-report/download/${encodeURIComponent(report.runId)}?format=pdf`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-blue-600 dark:text-blue-400 underline"
                        >
                          /api/dojo/session-report/download/{report.runId}?format=pdf
                        </a>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h3 className="font-semibold text-slate-800 dark:text-slate-200">
                      Historia wyeksportowanych raportów audytowych sesji ({history.length})
                    </h3>
                    {history.length === 0 ? (
                      <p className="text-slate-500">Brak wcześniejszych eksportów.</p>
                    ) : (
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md max-h-56 overflow-y-auto">
                        {history.map((item) => (
                          <div
                            key={item.reportId}
                            className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]"
                          >
                            <div>
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {item.runTitle}
                              </span>{' '}
                              <span className="text-slate-500">({item.runId})</span>
                              <div className="text-[10px] text-slate-500">
                                Kroki: {item.stepsCount} · Węzły grafu: {item.memoryNodesCount} · Krawędzie:{' '}
                                {item.memoryEdgesCount} · Checkpointy: {item.checkpointsCount}
                              </div>
                            </div>
                            <div className="text-right">
                              <span className="block text-slate-700 dark:text-slate-300">
                                PDF: {(item.pdfByteSize / 1024).toFixed(1)} KB ({item.pdfPageCount} str.)
                              </span>
                              <span className="text-[10px] text-slate-500">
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
