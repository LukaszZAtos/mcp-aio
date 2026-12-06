import { Check, Copy, RefreshCw, RotateCcw, Save, Search, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  ArtifactGrepResult,
  ArtifactReadResult,
  ArtifactRecord,
  ContextGuardConfig,
  ContextGuardEventKind,
  ContextGuardStatus,
} from '../types'

interface ContextGuardArtifactsPanelProps {
  refreshSignal: number
}

const EVENT_KIND_LABEL: Record<ContextGuardEventKind, { label: string; className: string }> = {
  spill: { label: 'Przelanie do artefaktu', className: 'text-blue-600 dark:text-blue-400' },
  loop_break: { label: 'Przerwana pętla', className: 'text-red-600 dark:text-red-400' },
  cache_hit: { label: 'Cache odczytu', className: 'text-emerald-600 dark:text-emerald-400' },
  duplicate_read_warning: { label: 'Powtórzony odczyt', className: 'text-amber-600 dark:text-amber-400' },
}

export function ContextGuardArtifactsPanel({ refreshSignal }: ContextGuardArtifactsPanelProps) {
  const [status, setStatus] = useState<ContextGuardStatus | null>(null)
  const [artifacts, setArtifacts] = useState<ArtifactRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [draftConfig, setDraftConfig] = useState<ContextGuardConfig | null>(null)
  const [savingConfig, setSavingConfig] = useState(false)
  const [resetting, setResetting] = useState(false)

  const [selectedId, setSelectedId] = useState<string>('')
  const [slice, setSlice] = useState<ArtifactReadResult | null>(null)
  const [sliceLoading, setSliceLoading] = useState(false)
  const [offsetLine, setOffsetLine] = useState(1)

  const [grepPattern, setGrepPattern] = useState('')
  const [grepRegex, setGrepRegex] = useState(false)
  const [grepBusy, setGrepBusy] = useState(false)
  const [grepResult, setGrepResult] = useState<ArtifactGrepResult | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [guardRes, artRes] = await Promise.all([
        apiRequest<ContextGuardStatus>('/api/mcp/guards'),
        apiRequest<{ artifacts: ArtifactRecord[] }>('/api/artifacts?limit=80'),
      ])
      setStatus(guardRes)
      setDraftConfig(guardRes.config)
      setArtifacts(artRes.artifacts)
      setSelectedId((prev) => {
        if (prev && artRes.artifacts.some((a) => a.id === prev)) return prev
        return artRes.artifacts[0]?.id ?? ''
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się załadować Strażnika Kontekstu.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll, refreshSignal])

  const loadArtifactSlice = useCallback(async (artifactId: string, startLine: number) => {
    if (!artifactId) {
      setSlice(null)
      return
    }
    setSliceLoading(true)
    try {
      const res = await apiRequest<ArtifactReadResult>(
        `/api/artifacts/${encodeURIComponent(artifactId)}?offsetLine=${startLine}&limitLines=120`,
      )
      setSlice(res)
      setOffsetLine(res.offsetLine)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się odczytać artefaktu.')
    } finally {
      setSliceLoading(false)
    }
  }, [])

  useEffect(() => {
    setGrepResult(null)
    setGrepPattern('')
    if (selectedId) {
      void loadArtifactSlice(selectedId, 1)
    } else {
      setSlice(null)
    }
  }, [selectedId, loadArtifactSlice])

  const handleSaveConfig = async () => {
    if (!draftConfig) return
    setSavingConfig(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ config: ContextGuardConfig }>('/api/mcp/guards/config', {
        method: 'PATCH',
        body: JSON.stringify(draftConfig),
      })
      setDraftConfig(res.config)
      setStatus((prev) => (prev ? { ...prev, config: res.config } : prev))
      setFeedback('Zapisano ustawienia Strażnika Kontekstu.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd zapisu konfiguracji.')
    } finally {
      setSavingConfig(false)
    }
  }

  const handleResetTelemetry = async () => {
    setResetting(true)
    setError(null)
    setFeedback(null)
    try {
      const next = await apiRequest<ContextGuardStatus>('/api/mcp/guards/reset', {
        method: 'POST',
        body: JSON.stringify({}),
      })
      setStatus(next)
      setFeedback('Zresetowano stan pętli, cache odczytów oraz liczniki sesji.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd resetowania liczników.')
    } finally {
      setResetting(false)
    }
  }

  const handleGrep = async () => {
    if (!selectedId || !grepPattern.trim()) return
    setGrepBusy(true)
    setError(null)
    try {
      const res = await apiRequest<ArtifactGrepResult>(
        `/api/artifacts/${encodeURIComponent(selectedId)}/grep`,
        {
          method: 'POST',
          body: JSON.stringify({
            pattern: grepPattern.trim(),
            regex: grepRegex,
            ignoreCase: true,
            contextLines: 1,
            maxMatches: 40,
          }),
        },
      )
      setGrepResult(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wyszukiwania w artefakcie.')
    } finally {
      setGrepBusy(false)
    }
  }

  const handleDeleteArtifact = async (id: string) => {
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/artifacts/${encodeURIComponent(id)}`, { method: 'DELETE' })
      setFeedback(`Usunięto artefakt ${id}.`)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć artefaktu.')
    }
  }

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyTextSafe(text)
    if (ok) {
      setCopiedId(id)
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600)
    }
  }

  const telemetry = status?.telemetry
  const stats = status?.artifactStats

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Oszczędzone tokeny kontekstu</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            ~{(stats?.totalSavedEstimatedTokens ?? 0).toLocaleString('pl-PL')}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {(stats?.totalSavedChars ?? 0).toLocaleString('pl-PL')} znaków poza oknem LLM
          </p>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Artefakty na dysku (SHA-256)</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {stats?.totalArtifacts ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {((stats?.totalBytesStored ?? 0) / 1024).toFixed(1)} KB · {telemetry?.spillsTriggered ?? 0} przelań w tej sesji serwera
          </p>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Przerwane pętle błędów</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {telemetry?.loopBreaksTriggered ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Próg: {status?.config.loopBreakerThreshold ?? 3} identyczne błędy z rzędu
          </p>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Trafienia cache odczytów</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {telemetry?.readCacheHits ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {telemetry?.duplicateReadWarnings ?? 0} ostrzeżeń duplikacji · {telemetry?.activeSessions ?? 0} sesji
          </p>
        </div>
      </div>

      {/* Guard Policy Controls */}
      {draftConfig && (
        <section className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Polityka Strażnika Kontekstu i Ochrony Pętli
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Działa automatycznie dla wszystkich narzędzi MCP (w tym <span className="font-mono">gateway</span> i <span className="font-mono">bridge_*</span>). Zredagowane wyniki przekraczające próg trafiają do niezmiennych artefaktów z paginacją i wyszukiwaniem.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleResetTelemetry()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{resetting ? 'Resetowanie…' : 'Resetuj stan sesji'}</span>
              </button>
              <button
                type="button"
                disabled={savingConfig}
                onClick={() => void handleSaveConfig()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingConfig ? 'Zapisywanie…' : 'Zapisz politykę'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="space-y-2 text-xs">
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={draftConfig.enabled}
                  onChange={(e) => setDraftConfig({ ...draftConfig, enabled: e.target.checked })}
                />
                <span>Strażnik Kontekstu aktywny</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={draftConfig.spillEnabled}
                  onChange={(e) => setDraftConfig({ ...draftConfig, spillEnabled: e.target.checked })}
                />
                <span>Auto-Spill dużych wyników</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={draftConfig.loopBreakerEnabled}
                  onChange={(e) => setDraftConfig({ ...draftConfig, loopBreakerEnabled: e.target.checked })}
                />
                <span>Loop Breaker (blokada pętli)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={draftConfig.readCacheEnabled}
                  onChange={(e) => setDraftConfig({ ...draftConfig, readCacheEnabled: e.target.checked })}
                />
                <span>Cache odczytów read-only</span>
              </label>
            </div>

            <div>
              <label htmlFor="guard-max-inline" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                Próg Auto-Spill (znaki inline)
              </label>
              <input
                id="guard-max-inline"
                type="number"
                min={1000}
                max={200000}
                step={1000}
                value={draftConfig.maxInlineOutputChars}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, maxInlineOutputChars: Number(e.target.value) || 24000 })
                }
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Nadpisywalny per połączenie: <span className="font-mono">?maxOutputChars=6000</span>
              </p>
            </div>

            <div>
              <label htmlFor="guard-loop-threshold" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                Próg Loop Breaker (kolejne błędy)
              </label>
              <input
                id="guard-loop-threshold"
                type="number"
                min={2}
                max={10}
                value={draftConfig.loopBreakerThreshold}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, loopBreakerThreshold: Number(e.target.value) || 3 })
                }
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Bramka Zgód (<span className="font-mono">APPROVAL_REQUIRED</span>) nie zwiększa licznika.
              </p>
            </div>

            <div>
              <label htmlFor="guard-cache-ttl" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                TTL cache odczytów (ms)
              </label>
              <input
                id="guard-cache-ttl"
                type="number"
                min={1000}
                max={300000}
                step={5000}
                value={draftConfig.readCacheTtlMs}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, readCacheTtlMs: Number(e.target.value) || 30000 })
                }
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Każde narzędzie zapisujące natychmiast czyści cache sesji.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Main Split: Artifacts + Events (Left) | Artifact Inspector & Grep (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Przelane artefakty ({artifacts.length})
              </h3>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="p-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Odśwież artefakty"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {artifacts.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
                <p className="font-medium text-slate-700 dark:text-slate-300">Brak przelanych artefaktów</p>
                <p>
                  Gdy dowolne narzędzie MCP zwróci odpowiedź dłuższą niż próg inline, pełna zredagowana treść pojawi się tutaj wraz z oszczędnością tokenów.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
                {artifacts.map((art) => {
                  const isSelected = art.id === selectedId
                  return (
                    <div
                      key={art.id}
                      className={`px-4 py-3 flex items-start justify-between gap-3 transition-colors ${
                        isSelected
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(art.id)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 text-xs font-mono">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">{art.id}</span>
                          <span className="text-slate-400" aria-hidden="true">·</span>
                          <span className="text-blue-600 dark:text-blue-400 truncate">{art.tool}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>{art.totalLines.toLocaleString('pl-PL')} linii</span>
                          <span aria-hidden="true">·</span>
                          <span>{art.totalChars.toLocaleString('pl-PL')} zn.</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-600 dark:text-emerald-400">
                            −~{art.savedEstimatedTokens.toLocaleString('pl-PL')} tok.
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatTimestamp(art.createdAt)}</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteArtifact(art.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer shrink-0"
                        aria-label={`Usuń artefakt ${art.id}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Ostatnie interwencje Strażnika ({status?.recentEvents.length ?? 0})
              </h3>
            </div>
            {!status || status.recentEvents.length === 0 ? (
              <p className="p-4 text-xs text-slate-500 dark:text-slate-400">
                Brak zarejestrowanych interwencji od uruchomienia serwera.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto">
                {status.recentEvents.map((ev) => {
                  const meta = EVENT_KIND_LABEL[ev.kind]
                  return (
                    <div key={ev.id} className="px-4 py-2.5 text-xs space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className={`font-medium ${meta.className}`}>{meta.label}</span>
                        <span className="text-slate-400" aria-hidden="true">·</span>
                        <span className="font-mono text-slate-700 dark:text-slate-200">{ev.tool}</span>
                        <span className="text-slate-400" aria-hidden="true">·</span>
                        <span className="text-slate-500 dark:text-slate-400 tabular-nums">{formatTimestamp(ev.createdAt)}</span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{ev.detail}</p>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right: Artifact Inspector */}
        <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          {!selectedId || !slice ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <p className="font-medium text-slate-700 dark:text-slate-300">
                Wybierz artefakt z listy po lewej stronie
              </p>
              <p>
                Inspektor umożliwia paginowany podgląd linii oraz szybkie wyszukiwanie <span className="font-mono">artifact_grep</span> bez obciążania okna kontekstowego modelu.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold font-mono text-slate-900 dark:text-slate-100">
                    {slice.artifact.id}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span className="font-mono text-slate-700 dark:text-slate-300">{slice.artifact.tool}</span>
                    <span aria-hidden="true">·</span>
                    <span>{slice.totalLines.toLocaleString('pl-PL')} linii</span>
                    <span aria-hidden="true">·</span>
                    <span>{slice.artifact.totalChars.toLocaleString('pl-PL')} zn.</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">SHA-256: {slice.artifact.sha256.slice(0, 16)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy(slice.artifact.id, `agentenv://artifacts/${slice.artifact.id}`)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedId === slice.artifact.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === slice.artifact.id ? 'Skopiowano URI' : 'Kopiuj URI MCP'}</span>
                </button>
              </div>

              {/* Inline Grep Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={grepPattern}
                    onChange={(e) => setGrepPattern(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleGrep()
                    }}
                    placeholder="Szukaj w artefakcie (artifact_grep)…"
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={grepRegex}
                    onChange={(e) => setGrepRegex(e.target.checked)}
                  />
                  <span>RegExp</span>
                </label>
                <button
                  type="button"
                  disabled={grepBusy || !grepPattern.trim()}
                  onClick={() => void handleGrep()}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {grepBusy ? 'Szukanie…' : 'Szukaj'}
                </button>
                {grepResult && (
                  <button
                    type="button"
                    onClick={() => {
                      setGrepResult(null)
                      setGrepPattern('')
                    }}
                    className="px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                  >
                    Wyczyść
                  </button>
                )}
              </div>

              {grepResult && (
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                    Znaleziono <span className="font-semibold">{grepResult.totalMatches}</span> dopasowań dla{' '}
                    <span className="font-mono">{grepResult.pattern}</span>
                    {grepResult.truncated ? ' (pokazano pierwsze 40)' : ''}
                  </p>
                  {grepResult.matches.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">Brak dopasowań.</p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto rounded-md bg-slate-950 text-slate-100 p-3 font-mono text-[11px] space-y-2">
                      {grepResult.matches.map((m) => (
                        <div key={m.lineNumber} className="space-y-0.5">
                          <button
                            type="button"
                            onClick={() => void loadArtifactSlice(selectedId, Math.max(1, m.lineNumber - 5))}
                            className="text-blue-400 hover:underline cursor-pointer text-left"
                          >
                            Linia {m.lineNumber}:
                          </button>
                          <div className="whitespace-pre-wrap break-all text-emerald-300">{m.line}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Paginated Line Viewer */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>
                    Linie {slice.offsetLine}–{slice.offsetLine + Math.max(0, slice.returnedLines - 1)} z {slice.totalLines}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={sliceLoading || offsetLine <= 1}
                      onClick={() => void loadArtifactSlice(selectedId, Math.max(1, offsetLine - 120))}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      Poprzednie 120
                    </button>
                    <button
                      type="button"
                      disabled={sliceLoading || !slice.hasMore || !slice.nextOffsetLine}
                      onClick={() => {
                        if (slice.nextOffsetLine) void loadArtifactSlice(selectedId, slice.nextOffsetLine)
                      }}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      Następne 120
                    </button>
                  </div>
                </div>
                <pre className="p-3.5 rounded-md bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-[420px] whitespace-pre-wrap break-words leading-relaxed">
                  {sliceLoading ? 'Wczytywanie wycinka artefaktu…' : slice.content}
                </pre>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
