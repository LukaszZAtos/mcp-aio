import {
  ArrowRight,
  Check,
  Copy,
  Filter,
  History,
  MessageSquareText,
  RefreshCw,
  Search,
  Split,
  Users,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  AgentInteractionEntry,
  InteractionLogKind,
  InteractionLogQueryResponse,
  NavSection,
} from '../types'

interface AgentInteractionLogViewProps {
  initialCollaborationId?: string | null
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

const KIND_LABELS: Record<InteractionLogKind, { label: string; colorClass: string }> = {
  task_partition: { label: 'Podział zadań', colorClass: 'text-blue-600 dark:text-blue-400' },
  reasoning: { label: 'Dialog / Rozumowanie', colorClass: 'text-slate-900 dark:text-slate-100' },
  handoff: { label: 'Handoff', colorClass: 'text-amber-700 dark:text-amber-400' },
  contract_publish: { label: 'Kontrakt API', colorClass: 'text-emerald-700 dark:text-emerald-400' },
  tool_call: { label: 'Wywołanie MCP', colorClass: 'text-indigo-700 dark:text-indigo-400' },
  tool_result: { label: 'Wynik narzędzia', colorClass: 'text-slate-600 dark:text-slate-300' },
  memory_share: { label: 'Pamięć współdzielona', colorClass: 'text-teal-700 dark:text-teal-400' },
  approval_wait: { label: 'Bramka zgód', colorClass: 'text-amber-700 dark:text-amber-300' },
  operator_note: { label: 'Dyrektywa operatora', colorClass: 'text-blue-700 dark:text-blue-300' },
  synthesis: { label: 'Synteza końcowa', colorClass: 'text-emerald-700 dark:text-emerald-300' },
  error: { label: 'Błąd / Bloker', colorClass: 'text-red-700 dark:text-red-400' },
}

export function AgentInteractionLogView({
  initialCollaborationId,
  refreshSignal,
  onNavigate,
}: AgentInteractionLogViewProps) {
  const [collaborationIdFilter, setCollaborationIdFilter] = useState<string>(initialCollaborationId ?? '')
  const [projectIdFilter, setProjectIdFilter] = useState<string>('')
  const [kindFilter, setKindFilter] = useState<string>('')
  const [speakerFilter, setSpeakerFilter] = useState<string>('')
  const [searchText, setSearchText] = useState<string>('')

  const [data, setData] = useState<InteractionLogQueryResponse | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  useEffect(() => {
    if (initialCollaborationId) {
      setCollaborationIdFilter(initialCollaborationId)
    }
  }, [initialCollaborationId])

  const loadLogs = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (collaborationIdFilter.trim()) params.set('collaborationId', collaborationIdFilter.trim())
      if (projectIdFilter.trim()) params.set('projectId', projectIdFilter.trim())
      if (kindFilter.trim()) params.set('kind', kindFilter.trim())
      if (speakerFilter.trim()) params.set('speaker', speakerFilter.trim())
      if (searchText.trim()) params.set('q', searchText.trim())
      params.set('limit', '250')

      const res = await apiRequest<InteractionLogQueryResponse>(
        `/api/interaction-logs?${params.toString()}`,
      )
      setData(res)
      setError(null)
      setSelectedEntryId((prev) => {
        if (prev && res.entries.some((e) => e.id === prev)) return prev
        return res.entries[0]?.id ?? null
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać logu interakcji agentów.')
    } finally {
      setLoading(false)
    }
  }, [collaborationIdFilter, projectIdFilter, kindFilter, speakerFilter, searchText])

  useEffect(() => {
    void loadLogs()
  }, [loadLogs, refreshSignal])

  const selectedCollabMeta = useMemo(() => {
    if (!collaborationIdFilter || !data) return null
    return data.collaborations.find((c) => c.id === collaborationIdFilter) ?? null
  }, [collaborationIdFilter, data])

  const selectedEntry: AgentInteractionEntry | null = useMemo(() => {
    if (!data || !selectedEntryId) return null
    return data.entries.find((e) => e.id === selectedEntryId) ?? null
  }, [data, selectedEntryId])

  async function handleCopy(value: string) {
    const ok = await copyTextSafe(value)
    if (ok) {
      setCopiedId(value)
      setTimeout(() => setCopiedId((prev) => (prev === value ? null : prev)), 1800)
    }
  }

  function resetFilters() {
    setCollaborationIdFilter('')
    setProjectIdFilter('')
    setKindFilter('')
    setSpeakerFilter('')
    setSearchText('')
  }

  const hasActiveFilter = Boolean(
    collaborationIdFilter || projectIdFilter || kindFilter || speakerFilter || searchText,
  )

  return (
    <div className="space-y-6">
      {/* Header & Filter Bar */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <MessageSquareText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 className="text-sm font-semibold">
                Log Interakcji Agentów — audyt dialogów wieloagentowych i podziału zadań
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Przeglądaj ślady wymiany rozumowania, wywołań MCP, współdzielonej pamięci oraz podziału pracy między agentami. Filtruj po Collaboration ID z widoku Współpracy Agentów.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('collaboration')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" />
              Współpraca Agentów
            </button>
            <button
              type="button"
              onClick={() => void loadLogs()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Odśwież
            </button>
          </div>
        </div>

        {/* Multi-filter grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="lg:col-span-4">
            <label
              htmlFor="ilog-collab-select"
              className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Collaboration ID (sesja Alpha ⇄ Beta)
            </label>
            <div className="flex items-center gap-1.5">
              <select
                id="ilog-collab-select"
                value={collaborationIdFilter}
                onChange={(e) => setCollaborationIdFilter(e.target.value)}
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="">Wszystkie sesje współpracy ({data?.collaborations.length ?? 0})</option>
                {(data?.collaborations ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.id} · {c.title.slice(0, 48)} ({c.status})
                  </option>
                ))}
              </select>
              <input
                type="text"
                aria-label="Wpisz Collaboration ID"
                placeholder="col_..."
                value={collaborationIdFilter}
                onChange={(e) => setCollaborationIdFilter(e.target.value)}
                className="w-28 px-2 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor="ilog-project-select"
              className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Projekt Orkiestratora
            </label>
            <select
              id="ilog-project-select"
              value={projectIdFilter}
              onChange={(e) => setProjectIdFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              <option value="">Wszystkie projekty</option>
              {(data?.projects ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor="ilog-kind-select"
              className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Typ zdarzenia
            </label>
            <select
              id="ilog-kind-select"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              <option value="">Wszystkie typy</option>
              {Object.entries(KIND_LABELS).map(([k, meta]) => (
                <option key={k} value={k}>
                  {meta.label}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor="ilog-speaker-input"
              className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Agent / Nadawca
            </label>
            <input
              id="ilog-speaker-input"
              type="text"
              placeholder="np. Alpha, Beta, agent-backend"
              value={speakerFilter}
              onChange={(e) => setSpeakerFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            />
          </div>

          <div className="lg:col-span-2 flex flex-col justify-end">
            <label
              htmlFor="ilog-search-input"
              className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Szukaj w treści i kluczach
            </label>
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                <input
                  id="ilog-search-input"
                  type="text"
                  placeholder="Narzędzie, ścieżka, klucz..."
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  title="Wyczyść filtry"
                  className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button type="button" onClick={() => void loadLogs()} className="underline cursor-pointer">
            Ponów
          </button>
        </div>
      )}

      {/* Selected Collaboration Context & Task Partitioning Audit Strip */}
      {data && (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Split className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Audyt podziału zadań i wymiany zasobów
              </h3>
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {data.summary.totalMatched} wpisów · {data.summary.totalTokens.toLocaleString()} tok. ·{' '}
              {data.summary.uniqueCollaborationsCount} sesji współpracy ·{' '}
              {data.summary.sharedMemoryKeys.length} kluczy pamięci
            </div>
          </div>

          {selectedCollabMeta && (
            <div className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {selectedCollabMeta.title}
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  {selectedCollabMeta.id} · status: {selectedCollabMeta.status} · runda{' '}
                  {selectedCollabMeta.currentRound}/{selectedCollabMeta.maxRounds} ·{' '}
                  {selectedCollabMeta.tokensUsed.toLocaleString()}/
                  {selectedCollabMeta.maxTokenBudget.toLocaleString()} tok.
                </div>
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400">
                Alpha: <span className="font-medium text-slate-900 dark:text-slate-100">{selectedCollabMeta.agentAlphaName}</span> ({selectedCollabMeta.agentAlphaRole}) ⇄ Beta:{' '}
                <span className="font-medium text-slate-900 dark:text-slate-100">{selectedCollabMeta.agentBetaName}</span> ({selectedCollabMeta.agentBetaRole})
              </div>
            </div>
          )}

          {data.summary.agentBreakdown.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {data.summary.agentBreakdown.map((ab) => (
                <div
                  key={ab.agent}
                  className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1"
                >
                  <div className="text-xs font-semibold truncate text-slate-900 dark:text-slate-100" title={ab.agent}>
                    {ab.agent}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {ab.turns} tur · {ab.toolCalls} narzędzi · {ab.handoffs} podziałów/handoff
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {ab.memoryShares} zapisów pamięci · {ab.tokens.toLocaleString()} tok.
                    {ab.errors > 0 ? ` · ${ab.errors} błędów` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}

          {(data.summary.sharedMemoryKeys.length > 0 || data.summary.partitionPaths.length > 0) && (
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-[11px] text-slate-600 dark:text-slate-400 pt-1">
              {data.summary.sharedMemoryKeys.length > 0 && (
                <div className="min-w-0">
                  <span className="font-medium text-slate-700 dark:text-slate-300">Współdzielone klucze pamięci: </span>
                  <span className="font-mono break-all">
                    {data.summary.sharedMemoryKeys.slice(0, 8).join(' · ')}
                  </span>
                </div>
              )}
              {data.summary.partitionPaths.length > 0 && (
                <div className="min-w-0">
                  <span className="font-medium text-slate-700 dark:text-slate-300">Ścieżki podziału pracy: </span>
                  <span className="font-mono break-all">
                    {data.summary.partitionPaths.slice(0, 8).join(' · ')}
                  </span>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Main Audit Split: Chronological Interaction Table + Selected Evidence Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">Chronologia dialogów i przekazania zadań</span>
            {loading && <span className="text-xs text-slate-500">Ładowanie…</span>}
          </div>

          {!loading && (!data || data.entries.length === 0) ? (
            <div className="p-8 text-center space-y-2">
              <Filter className="w-5 h-5 text-slate-400 mx-auto" />
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {hasActiveFilter
                  ? 'Brak wpisów interakcji spełniających wybrane kryteria filtra.'
                  : 'Brak zarejestrowanych dialogów wieloagentowych.'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {hasActiveFilter
                  ? 'Wyczyść filtr Collaboration ID lub zmień typ zdarzenia.'
                  : 'Uruchom sesję we Współpracy Agentów lub handoff w Orkiestratorze Projektów, aby zobaczyć audyt wymiany.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[620px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Czas</th>
                    <th className="py-2.5 px-3 font-medium">Przepływ agentów</th>
                    <th className="py-2.5 px-3 font-medium">Zdarzenie</th>
                    <th className="py-2.5 px-3 font-medium">ID Sesji / Projektu</th>
                    <th className="py-2.5 px-3 font-medium text-right">Tokeny</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(data?.entries ?? []).map((entry) => {
                    const kindMeta = KIND_LABELS[entry.kind] ?? {
                      label: entry.kind,
                      colorClass: 'text-slate-700 dark:text-slate-300',
                    }
                    const isSelected = entry.id === selectedEntryId
                    return (
                      <tr
                        key={entry.id}
                        onClick={() => setSelectedEntryId(entry.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-blue-50/70 dark:bg-blue-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap align-top">
                          {formatTimestamp(entry.ts)}
                        </td>
                        <td className="py-2.5 px-3 align-top max-w-[200px]">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                            {entry.fromAgent}
                            {entry.toAgent ? (
                              <span className="text-slate-500 dark:text-slate-400 font-normal">
                                {' '}
                                → {entry.toAgent}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {entry.content}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 align-top whitespace-nowrap">
                          <div className={`font-medium ${kindMeta.colorClass}`}>{kindMeta.label}</div>
                          {entry.tool && (
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {entry.tool}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-top font-mono text-[11px] whitespace-nowrap">
                          {entry.collaborationId ? (
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation()
                                setCollaborationIdFilter(entry.collaborationId!)
                              }}
                              className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                              title="Filtruj po tym Collaboration ID"
                            >
                              {entry.collaborationId}
                            </button>
                          ) : entry.projectId ? (
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation()
                                setProjectIdFilter(entry.projectId!)
                              }}
                              className="text-slate-700 dark:text-slate-300 hover:underline cursor-pointer"
                            >
                              {entry.projectId}
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-top text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {entry.tokens > 0 ? entry.tokens.toLocaleString() : '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right Detail Panel */}
        <section className="xl:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          {!selectedEntry ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Wybierz wpis z listy, aby zbadać pełny dialog, argumenty narzędzi MCP i artefakty podziału pracy.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="space-y-1 min-w-0">
                  <div className={`text-xs font-semibold ${KIND_LABELS[selectedEntry.kind]?.colorClass ?? ''}`}>
                    {KIND_LABELS[selectedEntry.kind]?.label ?? selectedEntry.kind}
                    {selectedEntry.round !== null ? ` · Runda ${selectedEntry.round}` : ''}
                    {selectedEntry.turnIndex !== null ? ` · Tura #${selectedEntry.turnIndex}` : ''}
                  </div>
                  <div className="text-xs text-slate-700 dark:text-slate-300 flex items-center gap-1.5 flex-wrap">
                    <span className="font-medium">{selectedEntry.fromAgent}</span>
                    {selectedEntry.toAgent && (
                      <>
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="font-medium">{selectedEntry.toAgent}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="text-right font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                  <div>{formatTimestamp(selectedEntry.ts)}</div>
                  <div>
                    {selectedEntry.tokens > 0 ? `${selectedEntry.tokens.toLocaleString()} tok.` : '0 tok.'}
                    {selectedEntry.durationMs !== null ? ` · ${selectedEntry.durationMs} ms` : ''}
                  </div>
                </div>
              </div>

              {/* Identifiers & Quick Actions */}
              <div className="space-y-2 text-[11px] font-mono">
                {selectedEntry.collaborationId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Collaboration ID:</span>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-slate-900 dark:text-slate-100 truncate">
                        {selectedEntry.collaborationId}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(selectedEntry.collaborationId!)}
                        className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                        title="Kopiuj Collaboration ID"
                      >
                        {copiedId === selectedEntry.collaborationId ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {selectedEntry.sessionId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Sesja MCP:</span>
                    <div className="flex items-center gap-2">
                      <span className="text-slate-900 dark:text-slate-100">{selectedEntry.sessionId}</span>
                      <button
                        type="button"
                        onClick={() => onNavigate('timeline', selectedEntry.sessionId!)}
                        className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-sans cursor-pointer"
                      >
                        <History className="w-3 h-3" />
                        Timeline
                      </button>
                    </div>
                  </div>
                )}

                {selectedEntry.projectId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Projekt Orkiestratora:</span>
                    <button
                      type="button"
                      onClick={() => onNavigate('orchestrator', selectedEntry.projectId!)}
                      className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {selectedEntry.projectId}
                    </button>
                  </div>
                )}
              </div>

              {/* Content */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Treść komunikatu / dowód źródłowy
                </div>
                <pre className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs whitespace-pre-wrap break-words max-h-72 overflow-y-auto font-sans leading-relaxed text-slate-800 dark:text-slate-200">
                  {selectedEntry.content}
                </pre>
              </div>

              {/* Tool args */}
              {selectedEntry.argsSummary && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Parametry narzędzia ({selectedEntry.tool ?? 'MCP'})
                  </div>
                  <pre className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-[11px] font-mono whitespace-pre-wrap break-all max-h-40 overflow-y-auto text-slate-700 dark:text-slate-300">
                    {selectedEntry.argsSummary}
                  </pre>
                </div>
              )}

              {/* Shared memory & partition paths */}
              {(selectedEntry.sharedMemoryKeys.length > 0 || selectedEntry.partitionPaths.length > 0) && (
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                  {selectedEntry.sharedMemoryKeys.length > 0 && (
                    <div>
                      <span className="font-medium text-slate-600 dark:text-slate-400">Klucze pamięci współdzielonej: </span>
                      <span className="font-mono text-slate-900 dark:text-slate-100 break-all">
                        {selectedEntry.sharedMemoryKeys.join(', ')}
                      </span>
                    </div>
                  )}
                  {selectedEntry.partitionPaths.length > 0 && (
                    <div>
                      <span className="font-medium text-slate-600 dark:text-slate-400">Ścieżki podziału pracy: </span>
                      <span className="font-mono text-slate-900 dark:text-slate-100 break-all">
                        {selectedEntry.partitionPaths.join(', ')}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
