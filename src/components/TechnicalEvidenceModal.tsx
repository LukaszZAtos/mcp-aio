import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileCode2,
  History,
  Search,
  Terminal,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type { ArtifactGrepResult, ArtifactReadResult, ArtifactRecord, TraceEvent } from '../types'

export interface TechnicalEvidenceSubject {
  title: string
  sessionId: string
  traceId?: string | null
  trace?: TraceEvent | null
  stepIndex?: number | null
  tool?: string | null
  status?: string | null
  ts?: string | null
  durationMs?: number | null
  tokens?: number | null
  argsText?: string | null
  rawOutputOrExcerpt?: string | null
  errorText?: string | null
  truncated?: boolean
  artifactId?: string | null
}

interface TechnicalEvidenceModalProps {
  subject: TechnicalEvidenceSubject | null
  onClose: () => void
  onOpenTimeline?: (sessionId: string) => void
}

export function extractArtifactIdsFromText(...texts: Array<string | null | undefined>): string[] {
  const found = new Set<string>()
  const regex = /\bart_[a-f0-9]{8,64}\b/gi
  for (const t of texts) {
    if (!t) continue
    const matches = t.match(regex)
    if (matches) {
      for (const m of matches) {
        found.add(m.toLowerCase())
      }
    }
  }
  return Array.from(found)
}

export function TechnicalEvidenceModal({ subject, onClose, onOpenTimeline }: TechnicalEvidenceModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)
  const [fetchedTrace, setFetchedTrace] = useState<TraceEvent | null>(null)
  const [sessionArtifacts, setSessionArtifacts] = useState<ArtifactRecord[]>([])
  const [loadingTrace, setLoadingTrace] = useState(false)
  const [traceError, setTraceError] = useState<string | null>(null)

  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null)
  const [artifactOffsetLine, setArtifactOffsetLine] = useState(1)
  const [artifactSlice, setArtifactSlice] = useState<ArtifactReadResult | null>(null)
  const [loadingArtifact, setLoadingArtifact] = useState(false)
  const [artifactError, setArtifactError] = useState<string | null>(null)

  const [grepPattern, setGrepPattern] = useState('')
  const [grepResult, setGrepResult] = useState<ArtifactGrepResult | null>(null)
  const [grepping, setGrepping] = useState(false)

  const [copiedField, setCopiedField] = useState<string | null>(null)

  // Focus management & Escape key handler
  useEffect(() => {
    if (!subject) return
    const previousActive = document.activeElement as HTMLElement | null
    closeButtonRef.current?.focus()

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      previousActive?.focus?.()
    }
  }, [subject, onClose])

  // Load trace details & session artifacts from server when opened
  useEffect(() => {
    if (!subject) {
      setFetchedTrace(null)
      setSessionArtifacts([])
      setSelectedArtifactId(null)
      setArtifactSlice(null)
      setGrepResult(null)
      setGrepPattern('')
      return
    }

    const inlineArtifactIds = extractArtifactIdsFromText(
      subject.artifactId,
      subject.rawOutputOrExcerpt,
      subject.argsText,
      subject.errorText,
      subject.trace?.args,
      subject.trace?.error,
    )
    if (inlineArtifactIds.length > 0) {
      setSelectedArtifactId(inlineArtifactIds[0]!)
      setArtifactOffsetLine(1)
    } else {
      setSelectedArtifactId(null)
    }

    const targetTraceId = subject.traceId || subject.trace?.id || null
    if (targetTraceId) {
      setLoadingTrace(true)
      setTraceError(null)
      apiRequest<{ event: TraceEvent; sessionArtifacts: ArtifactRecord[] }>(
        `/api/traces/${encodeURIComponent(targetTraceId)}`,
      )
        .then((res) => {
          setFetchedTrace(res.event)
          setSessionArtifacts(res.sessionArtifacts)
          const detected = extractArtifactIdsFromText(
            subject.artifactId,
            subject.rawOutputOrExcerpt,
            res.event.args,
            res.event.error,
          )
          if (detected.length > 0) {
            setSelectedArtifactId((prev) => prev ?? detected[0]!)
          } else if (res.sessionArtifacts.length > 0 && res.event.tool) {
            const matchingToolArt = res.sessionArtifacts.find((a) => a.tool === res.event.tool)
            if (matchingToolArt) {
              setSelectedArtifactId((prev) => prev ?? matchingToolArt.id)
            }
          }
        })
        .catch((err) => {
          if (!subject.trace) {
            setTraceError(err instanceof Error ? err.message : 'Nie udało się pobrać szczegółów śladu z serwera.')
          }
        })
        .finally(() => {
          setLoadingTrace(false)
        })
    } else if (subject.sessionId) {
      apiRequest<{ artifacts: ArtifactRecord[] }>(
        `/api/artifacts?sessionId=${encodeURIComponent(subject.sessionId)}&limit=30`,
      )
        .then((res) => {
          setSessionArtifacts(res.artifacts)
          if (inlineArtifactIds.length === 0 && res.artifacts.length > 0 && subject.tool) {
            const match = res.artifacts.find((a) => a.tool === subject.tool)
            if (match) setSelectedArtifactId(match.id)
          }
        })
        .catch(() => undefined)
    }
  }, [subject])

  const loadArtifactSlice = useCallback(async (artId: string, offsetLine: number) => {
    setLoadingArtifact(true)
    setArtifactError(null)
    try {
      const res = await apiRequest<ArtifactReadResult>(
        `/api/artifacts/${encodeURIComponent(artId)}?offsetLine=${offsetLine}&limitLines=150&maxChars=24000`,
      )
      setArtifactSlice(res)
    } catch (err) {
      setArtifactError(err instanceof Error ? err.message : 'Nie udało się odczytać zawartości artefaktu.')
    } finally {
      setLoadingArtifact(false)
    }
  }, [])

  useEffect(() => {
    if (!selectedArtifactId) {
      setArtifactSlice(null)
      return
    }
    void loadArtifactSlice(selectedArtifactId, artifactOffsetLine)
  }, [selectedArtifactId, artifactOffsetLine, loadArtifactSlice])

  async function handleGrepArtifact(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedArtifactId || !grepPattern.trim()) return
    setGrepping(true)
    setArtifactError(null)
    try {
      const res = await apiRequest<ArtifactGrepResult>(
        `/api/artifacts/${encodeURIComponent(selectedArtifactId)}/grep`,
        {
          method: 'POST',
          body: {
            pattern: grepPattern.trim(),
            ignoreCase: true,
            contextLines: 1,
            maxMatches: 40,
          },
        },
      )
      setGrepResult(res)
    } catch (err) {
      setArtifactError(err instanceof Error ? err.message : 'Błąd przeszukiwania artefaktu.')
    } finally {
      setGrepping(false)
    }
  }

  async function handleCopy(key: string, value: string) {
    if (await copyTextSafe(value)) {
      setCopiedField(key)
      window.setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1800)
    }
  }

  const effectiveTrace = fetchedTrace ?? subject?.trace ?? null
  const effectiveTool = effectiveTrace?.tool ?? subject?.tool ?? effectiveTrace?.kind ?? 'system'
  const effectiveStatus = effectiveTrace?.status ?? subject?.status ?? 'ok'
  const effectiveTs = effectiveTrace?.ts ?? subject?.ts ?? null
  const effectiveDurationMs = effectiveTrace?.durationMs ?? subject?.durationMs ?? null
  const effectiveTokens = effectiveTrace?.tokens ?? subject?.tokens ?? null
  const effectiveArgs = effectiveTrace?.args ?? subject?.argsText ?? null
  const effectiveError = effectiveTrace?.error ?? subject?.errorText ?? null
  const effectiveOutput = subject?.rawOutputOrExcerpt ?? effectiveTrace?.error ?? effectiveTrace?.args ?? null

  const availableArtifacts = useMemo(() => {
    if (!subject) return []
    const byId = new Map<string, { id: string; label: string }>()
    for (const id of extractArtifactIdsFromText(
      subject.artifactId,
      subject.rawOutputOrExcerpt,
      effectiveArgs,
      effectiveError,
    )) {
      byId.set(id, { id, label: `${id} (powiązany bezpośrednio)` })
    }
    for (const art of sessionArtifacts) {
      if (!byId.has(art.id)) {
        byId.set(art.id, {
          id: art.id,
          label: `${art.id} · ${art.tool} (${art.totalLines} linii, ${art.totalChars.toLocaleString('pl-PL')} zn.)`,
        })
      }
    }
    return Array.from(byId.values())
  }, [subject, effectiveArgs, effectiveError, sessionArtifacts])

  if (!subject) return null

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="technical-evidence-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Terminal className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 id="technical-evidence-modal-title" className="text-sm font-semibold break-words">
                Inspektor Dowodu Technicznego: {subject.title}
              </h2>
            </div>
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 break-all">
              Sesja: {subject.sessionId}
              {effectiveTrace?.id || subject.traceId ? ` · Ślad: ${effectiveTrace?.id ?? subject.traceId}` : ''}
              {subject.stepIndex !== undefined && subject.stepIndex !== null ? ` · Krok #${subject.stepIndex}` : ''}
              {effectiveTs ? ` · Czas: ${formatTimestamp(effectiveTs)}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenTimeline && subject.sessionId && (
              <button
                type="button"
                onClick={() => {
                  onOpenTimeline(subject.sessionId)
                  onClose()
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <History className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Oś czasu sesji
              </button>
            )}
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              aria-label="Zamknij inspektor dowodu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {/* Metadata Summary Grid with Full Copyable Identifiers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Identyfikator śladu / sesji</span>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      'ids',
                      `${effectiveTrace?.id ?? subject.traceId ?? 'step'} (${subject.sessionId})`,
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {copiedField === 'ids' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedField === 'ids' ? 'Skopiowano' : 'Kopiuj'}
                </button>
              </div>
              <p className="font-mono font-semibold break-all text-slate-900 dark:text-slate-100">
                {effectiveTrace?.id ?? subject.traceId ?? `Krok #${subject.stepIndex ?? 1}`}
              </p>
              <p className="font-mono text-[11px] text-slate-500 break-all">{subject.sessionId}</p>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="text-slate-500 block">Narzędzie / Komponent</span>
              <p className="font-mono font-semibold break-all text-slate-900 dark:text-slate-100">{effectiveTool}</p>
              <p className="font-mono text-[11px] text-slate-500">
                Agent: {effectiveTrace?.agent ?? 'mcp-runner'}
              </p>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="text-slate-500 block">Status weryfikacji śladu</span>
              <p
                className={`font-mono font-semibold ${
                  effectiveStatus === 'error'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {effectiveStatus === 'error' ? 'ERROR (błąd wykonania)' : `${effectiveStatus} (potwierdzony ślad)`}
              </p>
              <p className="font-mono text-[11px] text-slate-500">
                {subject.truncated ? 'Wyjście kroku skrócone inline' : 'Pełny zapis śladu'}
              </p>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="text-slate-500 block">Czas trwania i koszt wyjścia</span>
              <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {effectiveDurationMs !== null && effectiveDurationMs !== undefined ? `${effectiveDurationMs} ms` : '—'} ·{' '}
                {effectiveTokens !== null && effectiveTokens !== undefined ? `${effectiveTokens} tok` : '—'}
              </p>
              <p className="font-mono tabular-nums text-[11px] text-slate-500">
                Rozmiar wyjścia:{' '}
                {effectiveTrace?.outputChars !== undefined
                  ? `${effectiveTrace.outputChars.toLocaleString('pl-PL')} zn.`
                  : effectiveOutput
                    ? `${effectiveOutput.length.toLocaleString('pl-PL')} zn.`
                    : '—'}
              </p>
            </div>
          </div>

          {loadingTrace && (
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-500">
              Pobieranie pełnego rekordu śladu z rejestru <code className="font-mono">.agent-env/traces</code>…
            </div>
          )}

          {traceError && (
            <div className="p-3 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{traceError}</span>
            </div>
          )}

          {/* Full Input Arguments */}
          {effectiveArgs && (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-700 dark:text-slate-300">
                  Pełne argumenty wywołania (<code className="font-mono">args</code>)
                </h3>
                <button
                  type="button"
                  onClick={() => void handleCopy('args', effectiveArgs)}
                  className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {copiedField === 'args' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === 'args' ? 'Skopiowano argumenty' : 'Kopiuj argumenty'}
                </button>
              </div>
              <pre className="p-3.5 rounded-md bg-slate-900 text-blue-200 font-mono text-xs overflow-x-auto max-h-48 whitespace-pre-wrap break-all select-text">
                {effectiveArgs}
              </pre>
            </section>
          )}

          {/* Error Payload if present */}
          {effectiveError && (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-red-600 dark:text-red-400">
                  Zarejestrowany błąd wykonania (<code className="font-mono">error</code>)
                </h3>
                <button
                  type="button"
                  onClick={() => void handleCopy('error', effectiveError)}
                  className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {copiedField === 'error' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === 'error' ? 'Skopiowano błąd' : 'Kopiuj komunikat błędu'}
                </button>
              </div>
              <pre className="p-3.5 rounded-md bg-red-950/60 border border-red-800/60 text-red-200 font-mono text-xs overflow-x-auto max-h-56 whitespace-pre-wrap break-words select-text">
                {effectiveError}
              </pre>
            </section>
          )}

          {/* Raw Step / Evidence Output Excerpt */}
          {effectiveOutput && effectiveOutput !== effectiveError && (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-700 dark:text-slate-300">
                  Surowy materiał dowodowy z kroku / śladu ({effectiveOutput.length.toLocaleString('pl-PL')} zn.)
                </h3>
                <button
                  type="button"
                  onClick={() => void handleCopy('output', effectiveOutput)}
                  className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {copiedField === 'output' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === 'output' ? 'Skopiowano treść' : 'Kopiuj treść dowodu'}
                </button>
              </div>
              <pre className="p-3.5 rounded-md bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto max-h-64 whitespace-pre-wrap break-words select-text">
                {effectiveOutput}
              </pre>
            </section>
          )}

          {/* Spilled SHA-256 Artifact Inspector (when long outputs were spilled to art_<hex> or session has artifacts) */}
          {(availableArtifacts.length > 0 || selectedArtifactId) && (
            <section className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <FileCode2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <h3 className="font-semibold text-slate-800 dark:text-slate-200">
                    Pełny odczyt przelanego artefaktu SHA-256 (Strażnik Kontekstu)
                  </h3>
                </div>

                {availableArtifacts.length > 0 && (
                  <select
                    aria-label="Wybierz przelany artefakt do odczytu"
                    value={selectedArtifactId ?? ''}
                    onChange={(e) => {
                      setSelectedArtifactId(e.target.value || null)
                      setArtifactOffsetLine(1)
                      setGrepResult(null)
                    }}
                    className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                  >
                    <option value="">(Wybierz artefakt z sesji)</option>
                    {availableArtifacts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {artifactError && (
                <div className="p-2.5 rounded bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300">
                  {artifactError}
                </div>
              )}

              {loadingArtifact ? (
                <p className="text-slate-500">Odczytywanie pełnych linii artefaktu {selectedArtifactId}…</p>
              ) : artifactSlice ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    <span>
                      ID: <strong className="text-slate-900 dark:text-slate-100">{artifactSlice.artifact.id}</strong> ·
                      SHA-256: {artifactSlice.artifact.sha256.slice(0, 16)}… · Linie: {artifactSlice.offsetLine}–
                      {artifactSlice.offsetLine + artifactSlice.returnedLines - 1} z {artifactSlice.totalLines} (
                      {artifactSlice.artifact.totalChars.toLocaleString('pl-PL')} zn.)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={artifactSlice.offsetLine <= 1}
                        onClick={() => setArtifactOffsetLine((prev) => Math.max(1, prev - 150))}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-3 h-3" /> Poprzednie
                      </button>
                      <button
                        type="button"
                        disabled={!artifactSlice.hasMore}
                        onClick={() =>
                          setArtifactOffsetLine(
                            artifactSlice.nextOffsetLine ?? artifactSlice.offsetLine + artifactSlice.returnedLines,
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                      >
                        Następne <ChevronRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopy('artifact', artifactSlice.content)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-blue-600 dark:text-blue-400 cursor-pointer"
                      >
                        {copiedField === 'artifact' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedField === 'artifact' ? 'Skopiowano' : 'Kopiuj zakres'}
                      </button>
                    </div>
                  </div>

                  {/* Search within artifact */}
                  <form onSubmit={(e) => void handleGrepArtifact(e)} className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                      <input
                        type="search"
                        value={grepPattern}
                        onChange={(e) => setGrepPattern(e.target.value)}
                        placeholder="Przeszukaj pełną zawartość artefaktu (artifact_grep)…"
                        className="w-full pl-8 pr-3 py-1 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={grepping || !grepPattern.trim()}
                      className="px-3 py-1 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                    >
                      {grepping ? 'Szukanie…' : 'Szukaj w artefakcie'}
                    </button>
                    {grepResult && (
                      <button
                        type="button"
                        onClick={() => setGrepResult(null)}
                        className="px-2 py-1 text-xs text-slate-500 hover:underline cursor-pointer"
                      >
                        Pokaż linie
                      </button>
                    )}
                  </form>

                  {grepResult ? (
                    <div className="space-y-2">
                      <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                        Wyniki wyszukiwania wzorca &quot;{grepResult.pattern}&quot;: {grepResult.totalMatches} trafień
                      </p>
                      <div className="max-h-60 overflow-y-auto divide-y divide-slate-800 rounded-md bg-slate-900 text-slate-100 p-3 font-mono text-xs">
                        {grepResult.matches.length === 0 ? (
                          <p className="text-slate-400">Brak dopasowań w artefakcie.</p>
                        ) : (
                          grepResult.matches.map((m) => (
                            <div key={m.lineNumber} className="py-1.5">
                              <span className="text-amber-400">Linia {m.lineNumber}: </span>
                              <span className="whitespace-pre-wrap break-all">{m.line}</span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  ) : (
                    <pre className="p-3.5 rounded-md bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto max-h-72 whitespace-pre-wrap break-words select-text">
                      {artifactSlice.content}
                    </pre>
                  )}
                </div>
              ) : null}
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
