import {
  CheckCircle2,
  Copy,
  Download,
  FileText,
  History,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  OptimizationJournalPdfExportReceipt,
  OptimizationJournalPdfExportReport,
  OptimizationJournalPdfExportSection,
} from '../types'

interface OptimizationJournalPdfExportModalProps {
  open: boolean
  initialSkillFilter?: string
  onClose: () => void
  onExportSuccess?: (report: OptimizationJournalPdfExportReport) => void
}

const SECTION_CATALOG: Array<{
  id: OptimizationJournalPdfExportSection
  label: string
  description: string
}> = [
  {
    id: 'executive_summary',
    label: 'Podsumowanie wykonawcze KPI',
    description: 'Zagregowane delty latencji, oszczędności tokenów i liczba zoptymalizowanych skilli.',
  },
  {
    id: 'refactorings_ledger',
    label: 'Dziennik refaktoryzacji Przed / Po',
    description: 'Pełne zestawienie zmian wersji skilli, metryk przed/po, autorów i identyfikatorów śladów.',
  },
  {
    id: 'macro_patterns',
    label: 'Wzorce sekwencji i aktywne Macro-Toole',
    description: 'Wykryte wieloetapowe sekwencje wywołań w Dojo oraz skonsolidowane narzędzia 1-Turn.',
  },
  {
    id: 'insight_findings',
    label: 'Zalecenia Agent Insight Engine',
    description: 'Diagnostyka nadmiarowych zrzutów narzędziowych i duplikatów zapytań w śladach.',
  },
  {
    id: 'finops_roi',
    label: 'Uzasadnienie biznesowe FinOps ROI',
    description: 'Oszczędność kosztów API w USD, godziny inżynierskie i okres zwrotu inwestycji.',
  },
]

function triggerBase64PdfDownload(base64Pdf: string, fileName: string): void {
  const binary = window.atob(base64Pdf)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  const blob = new Blob([bytes], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export function OptimizationJournalPdfExportModal({
  open,
  initialSkillFilter = '',
  onClose,
  onExportSuccess,
}: OptimizationJournalPdfExportModalProps) {
  const [reportTitle, setReportTitle] = useState(
    'Raport Audytowy Dziennika Optymalizacji Agentów MCP',
  )
  const [skillFilter, setSkillFilter] = useState(initialSkillFilter)
  const [selectedSections, setSelectedSections] = useState<OptimizationJournalPdfExportSection[]>([
    'executive_summary',
    'refactorings_ledger',
    'macro_patterns',
    'insight_findings',
    'finops_roi',
  ])
  const [includeDiffExcerpts, setIncludeDiffExcerpts] = useState(true)
  const [compiling, setCompiling] = useState(false)
  const [compiledReport, setCompiledReport] = useState<OptimizationJournalPdfExportReport | null>(
    null,
  )
  const [history, setHistory] = useState<OptimizationJournalPdfExportReceipt[]>([])
  const [copiedSha, setCopiedSha] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setSkillFilter(initialSkillFilter)
    }
  }, [open, initialSkillFilter])

  const loadExportHistory = useCallback(async () => {
    try {
      const res = await apiRequest<{ history: OptimizationJournalPdfExportReceipt[] }>(
        '/api/optimization-journal/export-pdf/history',
      )
      setHistory(res.history)
    } catch {
      // Keep previous history on transient error
    }
  }, [])

  const compilePdfReport = useCallback(
    async (autoDownload: boolean) => {
      if (selectedSections.length === 0) {
        setError('Wybierz co najmniej jedną sekcję raportu PDF.')
        return
      }
      setCompiling(true)
      setError(null)
      try {
        const res = await apiRequest<OptimizationJournalPdfExportReport>(
          '/api/optimization-journal/export-pdf',
          {
            method: 'POST',
            body: {
              reportTitle: reportTitle.trim() || undefined,
              skillSlug: skillFilter.trim() || undefined,
              includedSections: selectedSections,
              includeDiffExcerpts,
            },
          },
        )
        setCompiledReport(res)
        setHistory(res.recentExportsHistory)
        if (autoDownload) {
          triggerBase64PdfDownload(
            res.compiledPdfDocument.base64Pdf,
            res.compiledPdfDocument.fileName,
          )
          onExportSuccess?.(res)
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Nie udało się skompilować raportu PDF dziennika optymalizacji.',
        )
      } finally {
        setCompiling(false)
      }
    },
    [includeDiffExcerpts, onExportSuccess, reportTitle, selectedSections, skillFilter],
  )

  useEffect(() => {
    if (!open) return
    void loadExportHistory()
    void compilePdfReport(false)
  }, [open, loadExportHistory])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  function toggleSection(sec: OptimizationJournalPdfExportSection) {
    setSelectedSections((prev) =>
      prev.includes(sec)
        ? prev.length > 1
          ? prev.filter((s) => s !== sec)
          : prev
        : [...prev, sec],
    )
  }

  async function handleCopySha() {
    if (!compiledReport) return
    const ok = await copyTextSafe(compiledReport.reportSha256)
    if (ok) {
      setCopiedSha(true)
      window.setTimeout(() => setCopiedSha(false), 1800)
    }
  }

  function handleDownloadCurrent() {
    if (!compiledReport) return
    triggerBase64PdfDownload(
      compiledReport.compiledPdfDocument.base64Pdf,
      compiledReport.compiledPdfDocument.fileName,
    )
    onExportSuccess?.(compiledReport)
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="opt-journal-pdf-modal-title"
    >
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg max-w-4xl w-full overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-md bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="opt-journal-pdf-modal-title"
                className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                Eksport Dziennika Optymalizacji Agentów do PDF 1.4
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Wielostronicowy raport audytowy zmian Przed/Po, Macro-Tooli MCP oraz zaleceń Insight Engine z pieczęcią SHA-256.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            aria-label="Zamknij okno eksportu PDF"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {error && (
            <div className="p-3 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-200">
              {error}
            </div>
          )}

          {/* Configuration Controls */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block text-xs space-y-1">
              <span className="font-semibold text-slate-700 dark:text-slate-300 block">
                Tytuł raportu PDF
              </span>
              <input
                type="text"
                value={reportTitle}
                onChange={(e) => setReportTitle(e.target.value)}
                maxLength={150}
                className="w-full px-3 py-2 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="block text-xs space-y-1">
              <span className="font-semibold text-slate-700 dark:text-slate-300 block">
                Filtr skilla lub kategorii (opcjonalnie)
              </span>
              <input
                type="text"
                value={skillFilter}
                onChange={(e) => setSkillFilter(e.target.value)}
                placeholder="Wszystkie skille (np. core-agent-workflow)"
                maxLength={100}
                className="w-full px-3 py-2 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          {/* Section Checkboxes */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Zakres sekcji dokumentu PDF ({selectedSections.length} z {SECTION_CATALOG.length})
              </span>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDiffExcerpts}
                  onChange={(e) => setIncludeDiffExcerpts(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700"
                />
                <span>Dołącz fragmenty diffów Markdown w rejestrze Przed/Po</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {SECTION_CATALOG.map((sec) => {
                const checked = selectedSections.includes(sec.id)
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => toggleSection(sec.id)}
                    className={`p-3 rounded-md border text-left transition-colors cursor-pointer ${
                      checked
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-400 dark:border-indigo-700'
                        : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {sec.label}
                      </span>
                      <span className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400">
                        {checked ? 'Włączone' : 'Pominięte'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {sec.description}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Compiled PDF Summary & Integrity Preview */}
          {compiledReport ? (
            <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {compiledReport.compiledPdfDocument.fileName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {compiledReport.compiledPdfDocument.pageCount} str. PDF 1.4
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {(compiledReport.compiledPdfDocument.byteLength / 1024).toFixed(1)} KB
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Refaktoryzacje: {compiledReport.summaryMetrics.optimizationsCount}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Macro-Toole: {compiledReport.summaryMetrics.activeMacroToolsCount}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopySha()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedSha ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedSha
                      ? 'Skopiowano SHA-256'
                      : `SHA-256: ${compiledReport.reportSha256.slice(0, 16)}…`}
                  </span>
                </button>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-500 block">
                  Podgląd wygenerowanej treści dokumentu PDF:
                </span>
                <pre className="p-3 rounded-md bg-slate-950 text-slate-200 font-mono text-[11px] leading-relaxed max-h-48 overflow-auto whitespace-pre-wrap">
                  {compiledReport.compiledPdfDocument.textPreviewExcerpt}
                </pre>
              </div>
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate-500">
              Kompilowanie podglądu raportu PDF 1.4…
            </div>
          )}

          {/* Recent PDF Exports History */}
          {history.length > 0 && (
            <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <History className="w-3.5 h-3.5 text-slate-400" />
                <span>Ostatnie eksporty PDF dziennika optymalizacji ({history.length})</span>
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3 py-2">Plik / Data</th>
                      <th className="px-3 py-2">Filtr</th>
                      <th className="px-3 py-2 text-right">Wpisy / Strony</th>
                      <th className="px-3 py-2 text-right">Pieczęć SHA-256</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {history.slice(0, 4).map((item) => (
                      <tr key={item.exportId}>
                        <td className="px-3 py-2">
                          <span className="font-mono font-medium text-slate-900 dark:text-slate-100 block">
                            {item.fileName}
                          </span>
                          <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {formatTimestamp(item.generatedAt)}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                          {item.skillFilter ?? 'wszystkie'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {item.optimizationsCompiledCount} wpisów · {item.pageCount} str.
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-500">
                          {item.reportSha256.slice(0, 14)}…
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={compiling}
            onClick={() => void compilePdfReport(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${compiling ? 'animate-spin' : ''}`} />
            <span>{compiling ? 'Kompilowanie PDF…' : 'Przelicz Podgląd PDF'}</span>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Zamknij
            </button>

            {compiledReport ? (
              <button
                type="button"
                disabled={compiling}
                onClick={() => {
                  void compilePdfReport(true)
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Skompiluj i Pobierz PDF</span>
              </button>
            ) : null}

            {compiledReport ? (
              <button
                type="button"
                onClick={handleDownloadCurrent}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Pobierz Bieżący ({compiledReport.compiledPdfDocument.pageCount} str.)</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
