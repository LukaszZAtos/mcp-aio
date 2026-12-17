import {
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  History,
  RefreshCw,
  ShieldCheck,
  Table,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  AgentEfficiencyAuditExportBundle,
  AgentEfficiencyAuditExportReceipt,
  AgentEfficiencyAuditExportSection,
} from '../types'

interface AgentEfficiencyAuditExportModalProps {
  isOpen: boolean
  initialFormat?: 'json' | 'csv' | 'both'
  onClose: () => void
}

const SECTION_CATALOG: Array<{
  id: AgentEfficiencyAuditExportSection
  label: string
  description: string
}> = [
  {
    id: 'summary_kpis',
    label: 'Globalne KPI Audytu Efektywności',
    description: 'Zagregowane oszczędności tokenów, uniknięte awarie i skuteczność uziemienia.',
  },
  {
    id: 'pillars_matrix',
    label: 'Macierz 10 Filarów Efektywności MCP',
    description: 'Pełna telemetria wywołań, narzędzi MCP, endpointów i mierzalnego wpływu.',
  },
  {
    id: 'hypotheses_ledger',
    label: 'Rejestr Hipotez i Zablokowanych Ślepych Zaułków',
    description: 'Potwierdzone i obalone hipotezy badawcze wraz z dowodami referencyjnymi.',
  },
  {
    id: 'checkpoint_queues',
    label: 'Kursory Wznawialnych Zadań Wsadowych (Checkpoints)',
    description: 'Postęp kolejek sub-celów, ukończone kroki i następne elementy w kolejce.',
  },
  {
    id: 'idempotency_ledger',
    label: 'Księga Strażnika Idempotentności (SHA-256)',
    description: 'Zarejestrowane klucze operacji ze skutkami ubocznymi i liczba zablokowanych duplikatów.',
  },
  {
    id: 'recent_operations',
    label: 'Dziennik Ostatnich Operacji Narzędzi (7 modułów)',
    description: 'Fuzzy Patch, Szkielety Symboli, Dry-Run, Context Packer, Grounding, Model Router i Auto-Repair JSON.',
  },
]

export function downloadEfficiencyAuditFile(
  content: string,
  fileName: string,
  mimeType: 'application/json;charset=utf-8' | 'text/csv;charset=utf-8',
) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function AgentEfficiencyAuditExportModal({
  isOpen,
  initialFormat = 'both',
  onClose,
}: AgentEfficiencyAuditExportModalProps) {
  const [selectedSections, setSelectedSections] = useState<AgentEfficiencyAuditExportSection[]>(
    SECTION_CATALOG.map((s) => s.id),
  )
  const [includeUtf8Bom, setIncludeUtf8Bom] = useState<boolean>(true)
  const [previewTab, setPreviewTab] = useState<'table' | 'json' | 'csv' | 'history'>('table')
  const [bundle, setBundle] = useState<AgentEfficiencyAuditExportBundle | null>(null)
  const [history, setHistory] = useState<AgentEfficiencyAuditExportReceipt[]>([])
  const [compiling, setCompiling] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const compileExportBundle = useCallback(
    async (sectionsToExport: AgentEfficiencyAuditExportSection[], withBom: boolean) => {
      if (sectionsToExport.length === 0) {
        setError('Wybierz co najmniej jedną sekcję raportu audytu do wyeksportowania.')
        return null
      }
      setCompiling(true)
      setError(null)
      try {
        const res = await apiRequest<AgentEfficiencyAuditExportBundle>(
          '/api/agent-efficiency/export',
          {
            method: 'POST',
            body: {
              format: initialFormat,
              includedSections: sectionsToExport,
              includeUtf8Bom: withBom,
            },
          },
        )
        setBundle(res)
        setHistory(Array.isArray(res.recentExportsHistory) ? res.recentExportsHistory : [])
        return res
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Nie udało się skompilować raportu audytu efektywności AI.',
        )
        return null
      } finally {
        setCompiling(false)
      }
    },
    [initialFormat],
  )

  useEffect(() => {
    if (!isOpen) return
    if (initialFormat === 'json') setPreviewTab('json')
    else if (initialFormat === 'csv') setPreviewTab('csv')
    else setPreviewTab('table')
    void compileExportBundle(selectedSections, includeUtf8Bom)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialFormat])

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  function toggleSection(sectionId: AgentEfficiencyAuditExportSection) {
    setSelectedSections((prev) =>
      prev.includes(sectionId) ? prev.filter((id) => id !== sectionId) : [...prev, sectionId],
    )
  }

  async function handleDownloadFormat(targetFormat: 'json' | 'csv') {
    setFeedback(null)
    const activeBundle =
      bundle ?? (await compileExportBundle(selectedSections, includeUtf8Bom))
    if (!activeBundle) return
    if (targetFormat === 'json') {
      downloadEfficiencyAuditFile(
        activeBundle.jsonContent,
        activeBundle.jsonFileName,
        'application/json;charset=utf-8',
      )
      setFeedback(`Pobrano pełny raport JSON (${activeBundle.jsonFileName}).`)
    } else {
      downloadEfficiencyAuditFile(
        activeBundle.csvContent,
        activeBundle.csvFileName,
        'text/csv;charset=utf-8',
      )
      setFeedback(`Pobrano pełny raport CSV RFC 4180 (${activeBundle.csvFileName}).`)
    }
  }

  async function handleCopyContent(kind: 'json' | 'csv' | 'sha256') {
    if (!bundle) return
    const text =
      kind === 'json'
        ? bundle.jsonContent
        : kind === 'csv'
          ? bundle.csvContent
          : bundle.reportSha256
    const copied = await copyTextSafe(text)
    if (copied) {
      setFeedback(
        kind === 'sha256'
          ? 'Skopiowano skrót integralności SHA-256 do schowka.'
          : `Skopiowano zawartość ${kind.toUpperCase()} do schowka.`,
      )
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-efficiency-export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-6xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/80 dark:bg-[#0B0F17]">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h3
                id="ai-efficiency-export-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Eksport Pełnego Raportu Audytu Efektywności AI (JSON &amp; CSV RFC 4180)
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
               Kompiluje wszystkie 10 filarów efektywności, rejestr hipotez, checkpointy i księgę idempotentności ze skrótem SHA-256 oraz ochroną komórek arkusza.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij okno eksportu audytu efektywności AI"
            className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 max-h-[80vh] overflow-y-auto">
          {/* Left Configuration Column */}
          <div className="lg:col-span-4 space-y-4">
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Zakres sekcji raportu ({selectedSections.length}/6)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedSections(
                      selectedSections.length === SECTION_CATALOG.length
                        ? ['summary_kpis', 'pillars_matrix']
                        : SECTION_CATALOG.map((s) => s.id),
                    )
                  }
                  className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {selectedSections.length === SECTION_CATALOG.length
                    ? 'Tylko KPI + Filary'
                    : 'Zaznacz wszystkie'}
                </button>
              </div>

              <div className="space-y-2">
                {SECTION_CATALOG.map((sec) => {
                  const checked = selectedSections.includes(sec.id)
                  return (
                    <label
                      key={sec.id}
                      className={`flex items-start gap-2.5 p-2.5 rounded-md border text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-white dark:bg-[#111827] border-blue-500/50'
                          : 'bg-slate-100/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-75'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSection(sec.id)}
                        className="mt-0.5 rounded border-slate-400"
                      />
                      <span className="space-y-0.5">
                        <span className="font-medium text-slate-900 dark:text-slate-100 block">
                          {sec.label}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                          {sec.description}
                        </span>
                      </span>
                    </label>
                  )
                })}
              </div>

              <label className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeUtf8Bom}
                  onChange={(e) => setIncludeUtf8Bom(e.target.checked)}
                  className="rounded border-slate-400"
                />
                <span>Dołącz nagłówek UTF-8 BOM w pliku CSV (zgodność z polskimi znakami w Excelu)</span>
              </label>

              <button
                type="button"
                disabled={compiling || selectedSections.length === 0}
                onClick={() => void compileExportBundle(selectedSections, includeUtf8Bom)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${compiling ? 'animate-spin' : ''}`} />
                {compiling ? 'Kompilowanie raportu…' : 'Przelicz i odśwież paczkę eksportu'}
              </button>
            </div>

            {/* Download Action Buttons */}
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2.5">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
                Pobierz gotowy plik audytowy
              </span>
              <button
                type="button"
                disabled={compiling || selectedSections.length === 0}
                onClick={() => void handleDownloadFormat('json')}
                data-testid="modal-download-efficiency-json"
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                <span>Pobierz Raport JSON ({bundle ? `${(bundle.jsonByteSize / 1024).toFixed(1)} KB` : '…'})</span>
              </button>

              <button
                type="button"
                disabled={compiling || selectedSections.length === 0}
                onClick={() => void handleDownloadFormat('csv')}
                data-testid="modal-download-efficiency-csv"
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Pobierz Arkusz CSV ({bundle ? `${(bundle.csvByteSize / 1024).toFixed(1)} KB` : '…'})</span>
              </button>
            </div>
          </div>

          {/* Right Preview & Manifest Column */}
          <div className="lg:col-span-8 space-y-4 min-w-0">
            {error && (
              <div
                role="alert"
                className="p-3 rounded-md bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300"
              >
                {error}
              </div>
            )}

            {feedback && (
              <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{feedback}</span>
              </div>
            )}

            {bundle && (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      Manifest integralności SHA-256
                    </span>
                    <span className="px-2 py-0.5 text-[10px] font-mono tabular-nums rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      {bundle.totalRecordsExported} rekordów audytowych
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">
                      ID: {bundle.exportId}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400 break-all">
                    {bundle.reportSha256}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyContent('sha256')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <Copy className="w-3 h-3" />
                  Kopiuj SHA-256
                </button>
              </div>
            )}

            {/* Preview Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setPreviewTab('table')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                    previewTab === 'table'
                      ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Table className="w-3.5 h-3.5" />
                  Znormalizowane Rekordy ({bundle?.totalRecordsExported ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('json')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                    previewTab === 'json'
                      ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  Podgląd JSON
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('csv')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                    previewTab === 'csv'
                      ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Podgląd CSV (RFC 4180)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('history')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                    previewTab === 'history'
                      ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  Historia Eksportów ({history.length})
                </button>
              </div>

              {(previewTab === 'json' || previewTab === 'csv') && bundle && (
                <button
                  type="button"
                  onClick={() => void handleCopyContent(previewTab)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Kopiuj {previewTab.toUpperCase()}
                </button>
              )}
            </div>

            {/* Active Tab Body */}
            {previewTab === 'table' && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="max-h-96 overflow-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 sticky top-0">
                      <tr>
                        <th className="py-2 px-3 font-semibold text-slate-600 dark:text-slate-300">#</th>
                        <th className="py-2 px-3 font-semibold text-slate-600 dark:text-slate-300">Sekcja / Typ</th>
                        <th className="py-2 px-3 font-semibold text-slate-600 dark:text-slate-300">Obiekt / Filar</th>
                        <th className="py-2 px-3 font-semibold text-slate-600 dark:text-slate-300">Status</th>
                        <th className="py-2 px-3 font-semibold text-right text-slate-600 dark:text-slate-300">Tokeny / Budżet</th>
                        <th className="py-2 px-3 font-semibold text-right text-slate-600 dark:text-slate-300">Wynik / Awarie</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {(bundle?.normalizedRowsPreview ?? []).map((row) => (
                        <tr
                          key={`${row.section}-${row.recordId}-${row.rowNumber}`}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-500">
                            {row.rowNumber}
                          </td>
                          <td className="py-2 px-3">
                            <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400 block">
                              {row.section}
                            </span>
                            <span className="text-[11px] text-slate-500">{row.recordType}</span>
                          </td>
                          <td className="py-2 px-3 max-w-xs">
                            <span className="font-medium text-slate-900 dark:text-slate-100 block truncate">
                              {row.titleOrTarget}
                            </span>
                            <span className="text-[11px] font-mono text-slate-500 block truncate">
                              {row.pillarOrModule}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                            {row.statusOrStrategy}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">
                            {row.tokensSavedOrBudget.toLocaleString('pl-PL')}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                            {row.preventedFailuresOrScore}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {previewTab === 'json' && (
              <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono overflow-auto max-h-96 whitespace-pre">
                {bundle?.jsonContent ?? 'Trwa generowanie struktury JSON…'}
              </pre>
            )}

            {previewTab === 'csv' && (
              <pre className="p-4 rounded-lg bg-slate-950 text-emerald-200 text-[11px] font-mono overflow-auto max-h-96 whitespace-pre">
                {bundle?.csvContent ?? 'Trwa generowanie arkusza CSV RFC 4180…'}
              </pre>
            )}

            {previewTab === 'history' && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800 max-h-96 overflow-y-auto">
                {history.length === 0 ? (
                  <p className="p-5 text-xs text-slate-500">
                    Brak zapisanych pokwitowań eksportu audytu efektywności AI.
                  </p>
                ) : (
                  history.map((rec) => (
                    <div
                      key={rec.exportId}
                      className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2">
                          <Download className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                          <span className="font-mono font-semibold">{rec.exportId}</span>
                          <span className="px-1.5 py-0.5 text-[10px] font-mono uppercase rounded bg-slate-200 dark:bg-slate-800">
                            {rec.format}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-slate-500">
                            {rec.totalRecordsExported} wierszy
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-slate-500 truncate">
                          SHA-256: {rec.reportSha256}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500">
                        {formatTimestamp(rec.generatedAt)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
