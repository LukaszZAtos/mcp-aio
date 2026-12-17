import { __t } from '../lib/i18n'
import { useViewSearchField } from '../lib/view-state'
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
  task_partition: { label: __t('podzial-zadan-g1e4fk'), colorClass: 'text-accent' },
  reasoning: { label: __t('dialog-rozumowanie-jwanxi'), colorClass: 'text-ink' },
  handoff: { label: __t('r130.handoff'), colorClass: 'text-warn' },
  contract_publish: { label: __t('kontrakt-api-1hvvtf'), colorClass: 'text-ok' },
  tool_call: { label: __t('wywolanie-mcp-yjflua'), colorClass: 'text-accent' },
  tool_result: { label: __t('wynik-narzedzia-4def0l'), colorClass: 'text-ink' },
  memory_share: { label: __t('pamiec-wspoldzielona-wt4nnz'), colorClass: 'text-ok' },
  approval_wait: { label: __t('bramka-zgod-l8l0ut'), colorClass: 'text-warn' },
  operator_note: { label: __t('dyrektywa-operatora-nd9vio'), colorClass: 'text-accent' },
  synthesis: { label: __t('synteza-koncowa-bfjukb'), colorClass: 'text-ok' },
  error: { label: __t('blad-bloker-crsxho'), colorClass: 'text-danger' },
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
  const [searchText, setSearchText] = useViewSearchField()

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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-logu-jui37g'))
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
      <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <MessageSquareText className="w-4 h-4 text-accent shrink-0" />
              <h2 className="text-sm font-semibold">
                {__t('log-interakcji-agentow-audyt-dialogow-ex7uvh')}</h2>
            </div>
            <p className="text-xs text-ink">
              {__t('przegladaj-slady-wymiany-rozumowania-wywolan-75cjpi')}</p>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('collaboration')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" />
              {__t('wspolpraca-agentow-fnet9m')}{' '}</button>
            <button
              type="button"
              onClick={() => void loadLogs()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {__t('odswiez-rx68qi')}{' '}</button>
          </div>
        </div>

        {/* Multi-filter grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-2 border-t border-line">
          <div className="lg:col-span-4">
            <label
              htmlFor="ilog-collab-select"
              className="block text-xs font-medium text-ink mb-1"
            >
              {__t('collaboration-id-sesja-alpha-beta-0zua3w')}</label>
            <div className="flex items-center gap-1.5">
              <select aria-label={__t('podzial-zadan-g1e4fk')}
                id="ilog-collab-select"
                value={collaborationIdFilter}
                onChange={(e) => setCollaborationIdFilter(e.target.value)}
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
              >
                <option value="">{__t('wszystkie-sesje-wspolpracy-1tt0rk')}{data?.collaborations.length ?? 0})</option>
                {(data?.collaborations ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.id} · {c.title.slice(0, 48)} ({c.status})
                  </option>
                ))}
              </select>
              <input
                type="text"
                aria-label={__t('wpisz-collaboration-id-zu2i6m')}
                placeholder="col_..."
                value={collaborationIdFilter}
                onChange={(e) => setCollaborationIdFilter(e.target.value)}
                className="w-28 px-2 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor="ilog-project-select"
              className="block text-xs font-medium text-ink mb-1"
            >
              {__t('projekt-orkiestratora-zi0oc0')}</label>
            <select aria-label={__t('wpisz-collaboration-id-zu2i6m')}
              id="ilog-project-select"
              value={projectIdFilter}
              onChange={(e) => setProjectIdFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
            >
              <option value="">{__t('wszystkie-projekty-bu1uhs')}</option>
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
              className="block text-xs font-medium text-ink mb-1"
            >
              {__t('typ-zdarzenia-c52rfm')}</label>
            <select aria-label={__t('typ-zdarzenia-c52rfm')}
              id="ilog-kind-select"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
            >
              <option value="">{__t('wszystkie-typy-w2jtsw')}</option>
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
              className="block text-xs font-medium text-ink mb-1"
            >
              {__t('r130.speakerLabel')}
            </label>
            <input
              id="ilog-speaker-input"
              type="text"
              placeholder={__t('r130.example', { example: 'Alpha, Beta, agent-backend' })}
              value={speakerFilter}
              onChange={(e) => setSpeakerFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
            />
          </div>

          <div className="lg:col-span-2 flex flex-col justify-end">
            <label
              htmlFor="ilog-search-input"
              className="block text-xs font-medium text-ink mb-1"
            >
              {__t('szukaj-w-tresci-i-kluczach-gar408')}</label>
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-muted-ink absolute left-2.5 top-2 pointer-events-none" />
                <input aria-label={__t('szukaj-w-tresci-i-kluczach-gar408')}
                  id="ilog-search-input"
                  type="text"
                  placeholder={__t('narzedzie-sciezka-klucz-i0yxrm')}
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  title={__t('wyczysc-filtry-m0tqlz')}
                  className="p-1.5 rounded-md border border-line text-ink hover:bg-raised cursor-pointer"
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
          className="p-3.5 rounded-lg bg-danger-soft border border-danger-soft text-xs text-ink flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button type="button" onClick={() => void loadLogs()} className="underline cursor-pointer">
            {__t('ponow-2u6en8')}</button>
        </div>
      )}

      {/* Selected Collaboration Context & Task Partitioning Audit Strip */}
      {data && (
        <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Split className="w-4 h-4 text-accent shrink-0" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                {__t('audyt-podzialu-zadan-i-wymiany-cy6pbw')}</h3>
            </div>
            <div className="text-xs font-mono tabular-nums text-ink">
              {data.summary.totalMatched} {__t('wpisow-g4vhf1')}{' '}{data.summary.totalTokens.toLocaleString()} tok. ·{' '}
              {data.summary.uniqueCollaborationsCount} {__t('sesji-wspolpracy-es6viw')}{' '}
              {data.summary.sharedMemoryKeys.length} {__t('kluczy-pamieci-pcl8hv')}{' '}</div>
          </div>

          {selectedCollabMeta && (
            <div className="p-3.5 rounded-md bg-raised border border-line space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-ink">
                  {selectedCollabMeta.title}
                </div>
                <div className="text-xs font-mono tabular-nums text-ink">
                  {selectedCollabMeta.id} {__t('status-et0hdu')}{' '}{selectedCollabMeta.status} {__t('runda-4gcga4')}{' '}
                  {selectedCollabMeta.currentRound}/{selectedCollabMeta.maxRounds} ·{' '}
                  {selectedCollabMeta.tokensUsed.toLocaleString()}/
                  {selectedCollabMeta.maxTokenBudget.toLocaleString()} tok.
                </div>
              </div>
              <div className="text-xs text-ink">
                {__t('alpha-7apqeb')}{' '}<span className="font-medium text-ink">{selectedCollabMeta.agentAlphaName}</span> ({selectedCollabMeta.agentAlphaRole}) ⇄ Beta:{' '}
                <span className="font-medium text-ink">{selectedCollabMeta.agentBetaName}</span> ({selectedCollabMeta.agentBetaRole})
              </div>
            </div>
          )}

          {data.summary.agentBreakdown.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {data.summary.agentBreakdown.map((ab) => (
                <div
                  key={ab.agent}
                  className="p-3 rounded-md bg-raised border border-line space-y-1"
                >
                  <div className="text-xs font-semibold truncate text-ink" title={ab.agent}>
                    {ab.agent}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-ink">
                    {ab.turns} {__t('tur-wf8flx')}{' '}{ab.toolCalls} {__t('narzedzi-ezhd11')}{' '}{ab.handoffs} {__t('podzialow-handoff-wq2ohh')}{' '}</div>
                  <div className="text-xs font-mono tabular-nums text-ink">
                    {ab.memoryShares} {__t('zapisow-pamieci-aopwcr')}{' '}{ab.tokens.toLocaleString()} tok.
                    {ab.errors > 0 ? __t('0-bledow-puhmz5', { 0: ab.errors }) : ''}
                  </div>
                </div>
              ))}
            </div>
          )}

          {(data.summary.sharedMemoryKeys.length > 0 || data.summary.partitionPaths.length > 0) && (
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-ink pt-1">
              {data.summary.sharedMemoryKeys.length > 0 && (
                <div className="min-w-0">
                  <span className="font-medium text-ink">{__t('wspoldzielone-klucze-pamieci-9pkbdg')}</span>
                  <span className="font-mono break-all">
                    {data.summary.sharedMemoryKeys.slice(0, 8).join(' · ')}
                  </span>
                </div>
              )}
              {data.summary.partitionPaths.length > 0 && (
                <div className="min-w-0">
                  <span className="font-medium text-ink">{__t('sciezki-podzialu-pracy-8xllg9')}</span>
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
        <section className="xl:col-span-7 bg-surface border border-line rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">{__t('chronologia-dialogow-i-przekazania-zadan-nhfnaf')}</span>
            {loading && <span className="text-xs text-muted-ink">{__t('ladowanie-yhi63s')}</span>}
          </div>

          {!loading && (!data || data.entries.length === 0) ? (
            <div className="p-8 text-center space-y-2">
              <Filter className="w-5 h-5 text-muted-ink mx-auto" />
              <p className="text-xs font-medium text-ink">
                {hasActiveFilter
                  ? __t('brak-wpisow-interakcji-spelniajacych-wybrane-uzrz8z')
                  : __t('brak-zarejestrowanych-dialogow-wieloagentowych-1jx0l5')}
              </p>
              <p className="text-xs text-muted-ink">
                {hasActiveFilter
                  ? __t('wyczysc-filtr-collaboration-id-lub-ljq8s9')
                  : __t('uruchom-sesje-we-wspolpracy-agentow-tg1gdi')}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[620px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-raised border-b border-line text-xs uppercase tracking-wider text-muted-ink">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">{__t('czas-xlq0t4')}</th>
                    <th className="py-2.5 px-3 font-medium">{__t('przeplyw-agentow-jdjj2n')}</th>
                    <th className="py-2.5 px-3 font-medium">{__t('zdarzenie-nita1b')}</th>
                    <th className="py-2.5 px-3 font-medium">{__t('id-sesji-projektu-ummerb')}</th>
                    <th className="py-2.5 px-3 font-medium text-right">{__t('tokeny-ld3rch')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {(data?.entries ?? []).map((entry) => {
                    const kindMeta = KIND_LABELS[entry.kind] ?? {
                      label: entry.kind,
                      colorClass: 'text-ink',
                    }
                    const isSelected = entry.id === selectedEntryId
                    return (
                      <tr
                        key={entry.id}
                        onClick={() => setSelectedEntryId(entry.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-accent-soft/70'
                            : 'hover:bg-raised'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono tabular-nums text-xs text-muted-ink whitespace-nowrap align-top">
                          {formatTimestamp(entry.ts)}
                        </td>
                        <td className="py-2.5 px-3 align-top max-w-[200px]">
                          <div className="font-medium text-ink truncate">
                            {entry.fromAgent}
                            {entry.toAgent ? (
                              <span className="text-muted-ink font-normal">
                                {' '}
                                → {entry.toAgent}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-xs text-muted-ink truncate mt-0.5">
                            {entry.content}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 align-top whitespace-nowrap">
                          <div className={`font-medium ${kindMeta.colorClass}`}>{kindMeta.label}</div>
                          {entry.tool && (
                            <div className="text-xs font-mono text-muted-ink">
                              {entry.tool}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-top font-mono text-xs whitespace-nowrap">
                          {entry.collaborationId ? (
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation()
                                setCollaborationIdFilter(entry.collaborationId!)
                              }}
                              className="text-accent hover:underline cursor-pointer"
                              title={__t('filtruj-po-tym-collaboration-id-b3p6fu')}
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
                              className="text-ink hover:underline cursor-pointer"
                            >
                              {entry.projectId}
                            </button>
                          ) : (
                            <span className="text-muted-ink">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-top text-right font-mono tabular-nums text-ink whitespace-nowrap">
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
        <section className="xl:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-4">
          {!selectedEntry ? (
            <div className="py-12 text-center text-xs text-muted-ink">
              {__t('wybierz-wpis-z-listy-aby-vs7sn2')}</div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-line">
                <div className="space-y-1 min-w-0">
                  <div className={`text-xs font-semibold ${KIND_LABELS[selectedEntry.kind]?.colorClass ?? ''}`}>
                    {KIND_LABELS[selectedEntry.kind]?.label ?? selectedEntry.kind}
                    {selectedEntry.round !== null ? __t('runda-0-2j3s3g', { 0: selectedEntry.round }) : ''}
                    {selectedEntry.turnIndex !== null ? ` ${__t('r130.turnNumber', { n: selectedEntry.turnIndex })}` : ''}
                  </div>
                  <div className="text-xs text-ink flex items-center gap-1.5 flex-wrap">
                    <span className="font-medium">{selectedEntry.fromAgent}</span>
                    {selectedEntry.toAgent && (
                      <>
                        <ArrowRight className="w-3 h-3 text-muted-ink shrink-0" />
                        <span className="font-medium">{selectedEntry.toAgent}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="text-right font-mono tabular-nums text-xs text-muted-ink">
                  <div>{formatTimestamp(selectedEntry.ts)}</div>
                  <div>
                    {selectedEntry.tokens > 0 ? `${selectedEntry.tokens.toLocaleString()} tok.` : '0 tok.'}
                    {selectedEntry.durationMs !== null ? ` · ${selectedEntry.durationMs} ms` : ''}
                  </div>
                </div>
              </div>

              {/* Identifiers & Quick Actions */}
              <div className="space-y-2 text-xs font-mono">
                {selectedEntry.collaborationId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-ink">{__t('r130.collaborationId')}</span>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-ink truncate">
                        {selectedEntry.collaborationId}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(selectedEntry.collaborationId!)}
                        className="text-muted-ink hover:text-ink cursor-pointer"
                        title={__t('kopiuj-collaboration-id-y1bfar')}
                      >
                        {copiedId === selectedEntry.collaborationId ? (
                          <Check className="w-3.5 h-3.5 text-ok" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {selectedEntry.sessionId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-ink">{__t('sesja-mcp-y5gegf')}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-ink">{selectedEntry.sessionId}</span>
                      <button
                        type="button"
                        onClick={() => onNavigate('timeline', selectedEntry.sessionId!)}
                        className="inline-flex items-center gap-1 text-accent hover:underline font-sans cursor-pointer"
                      >
                        <History className="w-3 h-3" />
                        {__t('navShort.timeline')}{' '}</button>
                    </div>
                  </div>
                )}

                {selectedEntry.projectId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-ink">{__t('projekt-orkiestratora-w9szb2')}</span>
                    <button
                      type="button"
                      onClick={() => onNavigate('orchestrator', selectedEntry.projectId!)}
                      className="text-accent hover:underline cursor-pointer"
                    >
                      {selectedEntry.projectId}
                    </button>
                  </div>
                )}
              </div>

              {/* Content */}
              <div className="space-y-1.5">
                <div className="text-xs font-medium uppercase tracking-wider text-muted-ink">
                  {__t('tresc-komunikatu-dowod-zrodlowy-e8z6bu')}</div>
                <pre tabIndex={0} className="p-3 rounded-md bg-raised border border-line text-xs whitespace-pre-wrap break-words max-h-72 overflow-y-auto font-sans leading-relaxed text-ink">
                  {selectedEntry.content}
                </pre>
              </div>

              {/* Tool args */}
              {selectedEntry.argsSummary && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium uppercase tracking-wider text-muted-ink">
                    {__t('parametry-narzedzia-2s2mem')}{selectedEntry.tool ?? 'MCP'})
                  </div>
                  <pre tabIndex={0} className="p-3 rounded-md bg-raised border border-line text-xs font-mono whitespace-pre-wrap break-all max-h-40 overflow-y-auto text-ink">
                    {selectedEntry.argsSummary}
                  </pre>
                </div>
              )}

              {/* Shared memory & partition paths */}
              {(selectedEntry.sharedMemoryKeys.length > 0 || selectedEntry.partitionPaths.length > 0) && (
                <div className="space-y-2 pt-2 border-t border-line text-xs">
                  {selectedEntry.sharedMemoryKeys.length > 0 && (
                    <div>
                      <span className="font-medium text-ink">{__t('klucze-pamieci-wspoldzielonej-wlbggg')}</span>
                      <span className="font-mono text-ink break-all">
                        {selectedEntry.sharedMemoryKeys.join(', ')}
                      </span>
                    </div>
                  )}
                  {selectedEntry.partitionPaths.length > 0 && (
                    <div>
                      <span className="font-medium text-ink">{__t('sciezki-podzialu-pracy-8xllg9')}</span>
                      <span className="font-mono text-ink break-all">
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
