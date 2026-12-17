import { __t } from '../lib/i18n'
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
  spill: { label: __t('przelanie-do-artefaktu-5m9af1'), className: 'text-accent' },
  loop_break: { label: __t('przerwana-petla-pfw8xv'), className: 'text-danger' },
  cache_hit: { label: __t('cache-odczytu-l4lni7'), className: 'text-ok' },
  duplicate_read_warning: { label: __t('powtorzony-odczyt-4ugfjb'), className: 'text-warn' },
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaladowac-straznika-myppvq'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-odczytac-artefaktu-yh72vr'))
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
      setFeedback(__t('zapisano-ustawienia-straznika-kontekstu-x7ig7v'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-zapisu-konfiguracji-zh2b5w'))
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
      setFeedback(__t('zresetowano-stan-petli-cache-odczytow-0trf68'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-resetowania-licznikow-3e2ybs'))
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
      setError(err instanceof Error ? err.message : __t('blad-wyszukiwania-w-artefakcie-fkv53o'))
    } finally {
      setGrepBusy(false)
    }
  }

  const handleDeleteArtifact = async (id: string) => {
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/artifacts/${encodeURIComponent(id)}`, { method: 'DELETE' })
      setFeedback(__t('usunieto-artefakt-0-ohedtz', { 0: id }))
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-artefaktu-n0ro8v'))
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
          className="p-3.5 rounded-lg bg-danger-soft border border-danger-soft text-xs text-ink"
        >
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink">
          {feedback}
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-surface border border-line">
          <p className="text-xs text-muted-ink">{__t('oszczedzone-tokeny-kontekstu-f2g0ld')}</p>
          <p className="mt-1.5 text-2xl font-semibold text-ink font-mono tabular-nums">
            ~{(stats?.totalSavedEstimatedTokens ?? 0).toLocaleString('pl-PL')}
          </p>
          <p className="mt-1 text-xs text-muted-ink tabular-nums">
            {(stats?.totalSavedChars ?? 0).toLocaleString('pl-PL')} {__t('znakow-poza-oknem-llm-bc5ik4')}{' '}</p>
        </div>
        <div className="p-4 rounded-lg bg-surface border border-line">
          <p className="text-xs text-muted-ink">{__t('artefakty-na-dysku-sha-256-l91nqq')}</p>
          <p className="mt-1.5 text-2xl font-semibold text-ink font-mono tabular-nums">
            {stats?.totalArtifacts ?? 0}
          </p>
          <p className="mt-1 text-xs text-muted-ink tabular-nums">
            {((stats?.totalBytesStored ?? 0) / 1024).toFixed(1)} KB · {telemetry?.spillsTriggered ?? 0} {__t('przelan-w-tej-sesji-serwera-e0jtcy')}{' '}</p>
        </div>
        <div className="p-4 rounded-lg bg-surface border border-line">
          <p className="text-xs text-muted-ink">{__t('przerwane-petle-bledow-xr5cse')}</p>
          <p className="mt-1.5 text-2xl font-semibold text-ink font-mono tabular-nums">
            {telemetry?.loopBreaksTriggered ?? 0}
          </p>
          <p className="mt-1 text-xs text-muted-ink tabular-nums">
            {__t('prog-9btww1')}{' '}{status?.config.loopBreakerThreshold ?? 3} {__t('identyczne-bledy-z-rzedu-9rxptq')}{' '}</p>
        </div>
        <div className="p-4 rounded-lg bg-surface border border-line">
          <p className="text-xs text-muted-ink">{__t('trafienia-cache-odczytow-etq2ip')}</p>
          <p className="mt-1.5 text-2xl font-semibold text-ink font-mono tabular-nums">
            {telemetry?.readCacheHits ?? 0}
          </p>
          <p className="mt-1 text-xs text-muted-ink tabular-nums">
            {telemetry?.duplicateReadWarnings ?? 0} {__t('ostrzezen-duplikacji-eynec4')}{' '}{telemetry?.activeSessions ?? 0} {__t('sesji-5mecpv')}{' '}</p>
        </div>
      </div>

      {/* Guard Policy Controls */}
      {draftConfig && (
        <section className="p-4 rounded-lg bg-surface border border-line space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                {__t('polityka-straznika-kontekstu-i-ochrony-pfd03o')}</h3>
              <p className="text-xs text-muted-ink mt-0.5">
                {__t('dziala-automatycznie-dla-wszystkich-narzedzi-j3l41l')}{' '}<span className="font-mono">gateway</span> i <span className="font-mono">bridge_*</span>{__t('zredagowane-wyniki-przekraczajace-prog-trafiaja-v1fgta')}{' '}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleResetTelemetry()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer disabled:grayscale disabled:cursor-not-allowed"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{resetting ? __t('r130.resetting') : __t('resetuj-stan-sesji-gzdkyl')}</span>
              </button>
              <button
                type="button"
                disabled={savingConfig}
                onClick={() => void handleSaveConfig()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent whitespace-nowrap shrink-0 cursor-pointer disabled:grayscale disabled:cursor-not-allowed"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingConfig ? __t('zapisywanie-ara9b5') : __t('zapisz-polityke-of4myn')}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-line">
            <div className="space-y-2 text-xs">
              <label className="flex items-center gap-2 cursor-pointer text-ink">
                <input aria-label={__t('przelanie-do-artefaktu-5m9af1')}
                  type="checkbox"
                  checked={draftConfig.enabled}
                  onChange={(e) => setDraftConfig({ ...draftConfig, enabled: e.target.checked })}
                />
                <span>{__t('straznik-kontekstu-aktywny-g70ae2')}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-ink">
                <input
                  type="checkbox"
                  checked={draftConfig.spillEnabled}
                  onChange={(e) => setDraftConfig({ ...draftConfig, spillEnabled: e.target.checked })}
                />
                <span>{__t('auto-spill-duzych-wynikow-9wg660')}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-ink">
                <input
                  type="checkbox"
                  checked={draftConfig.loopBreakerEnabled}
                  onChange={(e) => setDraftConfig({ ...draftConfig, loopBreakerEnabled: e.target.checked })}
                />
                <span>{__t('loop-breaker-blokada-petli-g5zg9a')}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-ink">
                <input
                  type="checkbox"
                  checked={draftConfig.readCacheEnabled}
                  onChange={(e) => setDraftConfig({ ...draftConfig, readCacheEnabled: e.target.checked })}
                />
                <span>{__t('cache-odczytow-read-only-t1ho8r')}</span>
              </label>
            </div>

            <div>
              <label htmlFor="guard-max-inline" className="block text-xs text-ink mb-1">
                {__t('prog-auto-spill-znaki-inline-a9x82e')}</label>
              <input aria-label={__t('prog-auto-spill-znaki-inline-a9x82e')}
                id="guard-max-inline"
                type="number"
                min={1000}
                max={200000}
                step={1000}
                value={draftConfig.maxInlineOutputChars}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, maxInlineOutputChars: Number(e.target.value) || 24000 })
                }
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
              />
              <p className="mt-1 text-xs text-muted-ink">
                {__t('nadpisywalny-per-polaczenie-4boqw5')}{' '}<span className="font-mono">?maxOutputChars=6000</span>
              </p>
            </div>

            <div>
              <label htmlFor="guard-loop-threshold" className="block text-xs text-ink mb-1">
                {__t('prog-loop-breaker-kolejne-bledy-7tovti')}</label>
              <input aria-label={__t('prog-loop-breaker-kolejne-bledy-7tovti')}
                id="guard-loop-threshold"
                type="number"
                min={2}
                max={10}
                value={draftConfig.loopBreakerThreshold}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, loopBreakerThreshold: Number(e.target.value) || 3 })
                }
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
              />
              <p className="mt-1 text-xs text-muted-ink">
                {__t('bramka-zgod-96dm91')}<span className="font-mono">APPROVAL_REQUIRED</span>{__t('nie-zwieksza-licznika-a2jqlh')}{' '}</p>
            </div>

            <div>
              <label htmlFor="guard-cache-ttl" className="block text-xs text-ink mb-1">
                {__t('ttl-cache-odczytow-ms-vlnax9')}</label>
              <input aria-label={__t('ttl-cache-odczytow-ms-vlnax9')}
                id="guard-cache-ttl"
                type="number"
                min={1000}
                max={300000}
                step={5000}
                value={draftConfig.readCacheTtlMs}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, readCacheTtlMs: Number(e.target.value) || 30000 })
                }
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
              />
              <p className="mt-1 text-xs text-muted-ink">
                {__t('kazde-narzedzie-zapisujace-natychmiast-czysci-u0di6h')}</p>
            </div>
          </div>
        </section>
      )}

      {/* Main Split: Artifacts + Events (Left) | Artifact Inspector & Grep (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-surface border border-line rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-ink">
                {__t('przelane-artefakty-ityb01')}{artifacts.length})
              </h3>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="p-1.5 rounded border border-line hover:bg-raised cursor-pointer"
                aria-label={__t('odswiez-artefakty-vneckz')}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {artifacts.length === 0 ? (
              <div className="p-6 text-xs text-muted-ink space-y-1.5">
                <p className="font-medium text-ink">{__t('brak-przelanych-artefaktow-o1cmrr')}</p>
                <p>
                  {__t('gdy-dowolne-narzedzie-mcp-zwroci-0a4exu')}</p>
              </div>
            ) : (
              <div className="divide-y divide-line max-h-[380px] overflow-y-auto">
                {artifacts.map((art) => {
                  const isSelected = art.id === selectedId
                  return (
                    <div
                      key={art.id}
                      className={`px-4 py-3 flex items-start justify-between gap-3 transition-colors ${
                        isSelected
                          ? 'bg-accent-soft/70'
                          : 'hover:bg-raised'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(art.id)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 text-xs font-mono">
                          <span className="font-semibold text-ink truncate">{art.id}</span>
                          <span className="text-muted-ink" aria-hidden="true">·</span>
                          <span className="text-accent truncate">{art.tool}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-ink tabular-nums">
                          <span>{art.totalLines.toLocaleString('pl-PL')} {__t('linii-mrcf8e')}</span>
                          <span aria-hidden="true">·</span>
                          <span>{art.totalChars.toLocaleString('pl-PL')} zn.</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-ok">
                            −~{art.savedEstimatedTokens.toLocaleString('pl-PL')} tok.
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatTimestamp(art.createdAt)}</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteArtifact(art.id)}
                        className="p-1.5 text-muted-ink hover:text-danger cursor-pointer shrink-0"
                        aria-label={__t('usun-artefakt-0-5pnnj8', { 0: art.id })}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          <section className="bg-surface border border-line rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-line">
              <h3 className="text-xs font-semibold text-ink">
                {__t('ostatnie-interwencje-straznika-64glir')}{status?.recentEvents.length ?? 0})
              </h3>
            </div>
            {!status || status.recentEvents.length === 0 ? (
              <p className="p-4 text-xs text-muted-ink">
                {__t('brak-zarejestrowanych-interwencji-od-uruchomieni-q0aoqb')}</p>
            ) : (
              <div className="divide-y divide-line max-h-64 overflow-y-auto">
                {status.recentEvents.map((ev) => {
                  const meta = EVENT_KIND_LABEL[ev.kind]
                  return (
                    <div key={ev.id} className="px-4 py-2.5 text-xs space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className={`font-medium ${meta.className}`}>{meta.label}</span>
                        <span className="text-muted-ink" aria-hidden="true">·</span>
                        <span className="font-mono text-ink">{ev.tool}</span>
                        <span className="text-muted-ink" aria-hidden="true">·</span>
                        <span className="text-muted-ink tabular-nums">{formatTimestamp(ev.createdAt)}</span>
                      </div>
                      <p className="text-ink leading-relaxed">{ev.detail}</p>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right: Artifact Inspector */}
        <section className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-4">
          {!selectedId || !slice ? (
            <div className="py-12 text-center text-xs text-muted-ink space-y-2">
              <p className="font-medium text-ink">
                {__t('wybierz-artefakt-z-listy-po-fw9i2s')}</p>
              <p>
                {__t('inspektor-umozliwia-paginowany-podglad-linii-9rdi8x')}{' '}<span className="font-mono">artifact_grep</span> {__t('bez-obciazania-okna-kontekstowego-modelu-y85laa')}{' '}</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-line">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold font-mono text-ink">
                    {slice.artifact.id}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-ink tabular-nums">
                    <span className="font-mono text-ink">{slice.artifact.tool}</span>
                    <span aria-hidden="true">·</span>
                    <span>{slice.totalLines.toLocaleString('pl-PL')} {__t('linii-mrcf8e')}</span>
                    <span aria-hidden="true">·</span>
                    <span>{slice.artifact.totalChars.toLocaleString('pl-PL')} zn.</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">SHA-256: {slice.artifact.sha256.slice(0, 16)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy(slice.artifact.id, `agentenv://artifacts/${slice.artifact.id}`)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedId === slice.artifact.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === slice.artifact.id ? __t('skopiowano-uri-mmtdvl') : __t('kopiuj-uri-mcp-0auic1')}</span>
                </button>
              </div>

              {/* Inline Grep Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-muted-ink absolute left-3 top-1/2 -translate-y-1/2" />
                  <input aria-label={__t('odswiez-artefakty-vneckz')}
                    type="text"
                    value={grepPattern}
                    onChange={(e) => setGrepPattern(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleGrep()
                    }}
                    placeholder={__t('szukaj-w-artefakcie-artifact-grep-x50fb9')}
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                  />
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-ink cursor-pointer whitespace-nowrap">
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
                  className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {grepBusy ? __t('r130.searching') : __t('szukaj-43ywun')}
                </button>
                {grepResult && (
                  <button
                    type="button"
                    onClick={() => {
                      setGrepResult(null)
                      setGrepPattern('')
                    }}
                    className="px-2.5 py-1.5 text-xs text-ink hover:underline cursor-pointer"
                  >
                    {__t('wyczysc-oxf0it')}</button>
                )}
              </div>

              {grepResult && (
                <div className="space-y-2 pt-2 border-t border-line">
                  <p className="text-xs text-ink tabular-nums">
                    {__t('znaleziono-u5ezu0')}{' '}<span className="font-semibold">{grepResult.totalMatches}</span> {__t('dopasowan-dla-yk8ijg')}{' '}
                    <span className="font-mono">{grepResult.pattern}</span>
                    {grepResult.truncated ? __t('pokazano-pierwsze-40-v91626') : ''}
                  </p>
                  {grepResult.matches.length === 0 ? (
                    <p className="text-xs text-muted-ink">{__t('brak-dopasowan-kp7js9')}</p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto rounded-md bg-raised text-ink p-3 font-mono text-xs space-y-2">
                      {grepResult.matches.map((m) => (
                        <div key={m.lineNumber} className="space-y-0.5">
                          <button
                            type="button"
                            onClick={() => void loadArtifactSlice(selectedId, Math.max(1, m.lineNumber - 5))}
                            className="text-accent hover:underline cursor-pointer text-left"
                          >
                            {__t('linia-w6izae')}{' '}{m.lineNumber}:
                          </button>
                          <div className="whitespace-pre-wrap break-all text-ok">{m.line}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Paginated Line Viewer */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-ink tabular-nums">
                  <span>
                    {__t('linie-xahe2a')}{' '}{slice.offsetLine}–{slice.offsetLine + Math.max(0, slice.returnedLines - 1)} z {slice.totalLines}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={sliceLoading || offsetLine <= 1}
                      onClick={() => void loadArtifactSlice(selectedId, Math.max(1, offsetLine - 120))}
                      className="px-2.5 py-1 rounded border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                    >
                      {__t('poprzednie-120-kkgnjy')}</button>
                    <button
                      type="button"
                      disabled={sliceLoading || !slice.hasMore || !slice.nextOffsetLine}
                      onClick={() => {
                        if (slice.nextOffsetLine) void loadArtifactSlice(selectedId, slice.nextOffsetLine)
                      }}
                      className="px-2.5 py-1 rounded border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                    >
                      {__t('nastepne-120-rlh7nq')}</button>
                  </div>
                </div>
                <pre tabIndex={0} className="p-3.5 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto max-h-[420px] whitespace-pre-wrap break-words leading-relaxed">
                  {sliceLoading ? __t('wczytywanie-wycinka-artefaktu-nq8nka') : slice.content}
                </pre>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
