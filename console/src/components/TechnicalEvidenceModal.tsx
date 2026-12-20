import { __t } from '../lib/i18n'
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
import { useModalFocus } from '../lib/modal-focus'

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
  const dialogRef = useRef<HTMLDivElement>(null)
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
            setTraceError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-szczegolow-8dwhxb'))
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
      setArtifactError(err instanceof Error ? err.message : __t('nie-udalo-sie-odczytac-zawartosci-3s19n0'))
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
      setArtifactError(err instanceof Error ? err.message : __t('blad-przeszukiwania-artefaktu-i9jwzs'))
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
      byId.set(id, { id, label: __t('0-powiazany-bezposrednio-4iuyju', { 0: id }) })
    }
    for (const art of sessionArtifacts) {
      if (!byId.has(art.id)) {
        byId.set(art.id, {
          id: art.id,
          label: __t('0-1-2-linii-3-1g213a', { 0: art.id, 1: art.tool, 2: art.totalLines, 3: art.totalChars.toLocaleString('pl-PL') }),
        })
      }
    }
    return Array.from(byId.values())
  }, [subject, effectiveArgs, effectiveError, sessionArtifacts])

  useModalFocus(Boolean(subject), onClose, dialogRef, closeButtonRef)

  if (!subject) return null

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 bg-bg/60 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="technical-evidence-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="bg-surface border border-line rounded-lg max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-line flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Terminal className="w-4 h-4 text-accent shrink-0" />
              <h2 id="technical-evidence-modal-title" className="text-sm font-semibold break-words">
                {__t('inspektor-dowodu-technicznego-nucr81')}{' '}{subject.title}
              </h2>
            </div>
            <p className="text-xs font-mono tabular-nums text-muted-ink break-all">
              {__t('sesja-bl52wj')}{' '}{subject.sessionId}
              {effectiveTrace?.id || subject.traceId ? __t('slad-0-839q8t', { 0: effectiveTrace?.id ?? subject.traceId }) : ''}
              {subject.stepIndex !== undefined && subject.stepIndex !== null ? __t('krok-0-opa0cw', { 0: subject.stepIndex }) : ''}
              {effectiveTs ? __t('czas-0-kfejpz', { 0: formatTimestamp(effectiveTs) }) : ''}
            </p>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {onOpenTimeline && subject.sessionId && (
              <button
                type="button"
                onClick={() => {
                  onOpenTimeline(subject.sessionId)
                  onClose()
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
              >
                <History className="w-3.5 h-3.5 text-accent" />
                {__t('os-czasu-sesji-9z5yjf')}{' '}</button>
            )}
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md border border-line text-muted-ink hover:text-ink cursor-pointer"
              aria-label={__t('zamknij-inspektor-dowodu-2b7p8g')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {/* Metadata Summary Grid with Full Copyable Identifiers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3 rounded-md bg-raised border border-line space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-ink">{__t('identyfikator-sladu-sesji-jejkva')}</span>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      'ids',
                      `${effectiveTrace?.id ?? subject.traceId ?? 'step'} (${subject.sessionId})`,
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs text-accent hover:underline cursor-pointer"
                >
                  {copiedField === 'ids' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedField === 'ids' ? __t('skopiowano-qkqmur') : __t('kopiuj-wvoq9f')}
                </button>
              </div>
              <p className="font-mono font-semibold break-all text-ink">
                {effectiveTrace?.id ?? subject.traceId ?? __t('krok-0-lgcn5v', { 0: subject.stepIndex ?? 1 })}
              </p>
              <p className="font-mono text-xs text-muted-ink break-all">{subject.sessionId}</p>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line space-y-1">
              <span className="text-muted-ink block">{__t('narzedzie-komponent-rylg0p')}</span>
              <p className="font-mono font-semibold break-all text-ink">{effectiveTool}</p>
              <p className="font-mono text-xs text-muted-ink">
                Agent: {effectiveTrace?.agent ?? 'mcp-runner'}
              </p>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line space-y-1">
              <span className="text-muted-ink block">{__t('status-weryfikacji-sladu-ocv3g2')}</span>
              <p
                className={`font-mono font-semibold ${
                  effectiveStatus === 'error'
                    ? 'text-danger'
                    : 'text-ok'
                }`}
              >
                {effectiveStatus === 'error' ? __t('error-blad-wykonania-66cr14') : __t('0-potwierdzony-slad-hm73zy', { 0: effectiveStatus })}
              </p>
              <p className="font-mono text-xs text-muted-ink">
                {subject.truncated ? __t('wyjscie-kroku-skrocone-inline-mv0nxk') : __t('pelny-zapis-sladu-3ehcej')}
              </p>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line space-y-1">
              <span className="text-muted-ink block">{__t('czas-trwania-i-koszt-wyjscia-oesgyu')}</span>
              <p className="font-mono tabular-nums font-semibold text-ink">
                {effectiveDurationMs !== null && effectiveDurationMs !== undefined ? `${effectiveDurationMs} ms` : '—'} ·{' '}
                {effectiveTokens !== null && effectiveTokens !== undefined ? `${effectiveTokens} tok` : '—'}
              </p>
              <p className="font-mono tabular-nums text-xs text-muted-ink">
                {__t('rozmiar-wyjscia-wtdkeb')}{' '}
                {effectiveTrace?.outputChars !== undefined
                  ? `${effectiveTrace.outputChars.toLocaleString('pl-PL')} ${__t('r130.charsShort')}`
                  : effectiveOutput
                    ? `${effectiveOutput.length.toLocaleString('pl-PL')} ${__t('r130.charsShort')}`
                    : '—'}
              </p>
            </div>
          </div>

          {loadingTrace && (
            <div className="p-3 rounded-md bg-raised border border-line text-muted-ink">
              {__t('pobieranie-pelnego-rekordu-sladu-z-xsgtj2')}{' '}<code className="font-mono">.agent-env/traces</code>…
            </div>
          )}

          {traceError && (
            <div className="p-3 rounded-md bg-warn-soft border border-warn-soft text-ink flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{traceError}</span>
            </div>
          )}

          {/* Full Input Arguments */}
          {effectiveArgs && (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-ink">
                  {__t('pelne-argumenty-wywolania-146suq')}<code className="font-mono">args</code>)
                </h3>
                <button
                  type="button"
                  onClick={() => void handleCopy('args', effectiveArgs)}
                  className="inline-flex items-center gap-1 text-accent hover:underline cursor-pointer"
                >
                  {copiedField === 'args' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === 'args' ? __t('skopiowano-argumenty-gq7649') : __t('kopiuj-argumenty-3uzhmh')}
                </button>
              </div>
              <pre tabIndex={0} className="p-3.5 rounded-md bg-raised text-accent font-mono text-xs overflow-x-auto max-h-48 whitespace-pre-wrap break-all select-text">
                {effectiveArgs}
              </pre>
            </section>
          )}

          {/* Error Payload if present */}
          {effectiveError && (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-danger">
                  {__t('zarejestrowany-blad-wykonania-d4uyn7')}<code className="font-mono">error</code>)
                </h3>
                <button
                  type="button"
                  onClick={() => void handleCopy('error', effectiveError)}
                  className="inline-flex items-center gap-1 text-accent hover:underline cursor-pointer"
                >
                  {copiedField === 'error' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === 'error' ? __t('skopiowano-blad-43gbhc') : __t('kopiuj-komunikat-bledu-8s7ddc')}
                </button>
              </div>
              <pre tabIndex={0} className="p-3.5 rounded-md bg-danger/80 border border-danger/60 text-ink font-mono text-xs overflow-x-auto max-h-56 whitespace-pre-wrap break-words select-text">
                {effectiveError}
              </pre>
            </section>
          )}

          {/* Raw Step / Evidence Output Excerpt */}
          {effectiveOutput && effectiveOutput !== effectiveError && (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-ink">
                  {__t('surowy-material-dowodowy-z-kroku-3sndth')}{effectiveOutput.length.toLocaleString('pl-PL')} zn.)
                </h3>
                <button
                  type="button"
                  onClick={() => void handleCopy('output', effectiveOutput)}
                  className="inline-flex items-center gap-1 text-accent hover:underline cursor-pointer"
                >
                  {copiedField === 'output' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === 'output' ? __t('skopiowano-tresc-i56thk') : __t('kopiuj-tresc-dowodu-0zarro')}
                </button>
              </div>
              <pre tabIndex={0} className="p-3.5 rounded-md bg-raised text-ink font-mono text-xs overflow-x-auto max-h-64 whitespace-pre-wrap break-words select-text">
                {effectiveOutput}
              </pre>
            </section>
          )}

          {/* Spilled SHA-256 Artifact Inspector (when long outputs were spilled to art_<hex> or session has artifacts) */}
          {(availableArtifacts.length > 0 || selectedArtifactId) && (
            <section className="p-4 rounded-lg bg-raised border border-line space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <FileCode2 className="w-4 h-4 text-ok shrink-0" />
                  <h3 className="font-semibold text-ink">
                    {__t('pelny-odczyt-przelanego-artefaktu-sha-qmwc1h')}</h3>
                </div>

                {availableArtifacts.length > 0 && (
                  <select
                    aria-label={__t('wybierz-przelany-artefakt-do-odczytu-58s949')}
                    value={selectedArtifactId ?? ''}
                    onChange={(e) => {
                      setSelectedArtifactId(e.target.value || null)
                      setArtifactOffsetLine(1)
                      setGrepResult(null)
                    }}
                    className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                  >
                    <option value="">{__t('wybierz-artefakt-z-sesji-2d6ji2')}</option>
                    {availableArtifacts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {artifactError && (
                <div className="p-2.5 rounded bg-danger-soft border border-danger-soft text-ink">
                  {artifactError}
                </div>
              )}

              {loadingArtifact ? (
                <p className="text-muted-ink">{__t('odczytywanie-pelnych-linii-artefaktu-y1ss36')}{' '}{selectedArtifactId}…</p>
              ) : artifactSlice ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-ink">
                    <span>
                      ID: <strong className="text-ink">{artifactSlice.artifact.id}</strong> ·
                      SHA-256: {artifactSlice.artifact.sha256.slice(0, 16)}{__t('linie-kpdfl9')}{' '}{artifactSlice.offsetLine}–
                      {artifactSlice.offsetLine + artifactSlice.returnedLines - 1} z {artifactSlice.totalLines} (
                      {artifactSlice.artifact.totalChars.toLocaleString('pl-PL')} zn.)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={artifactSlice.offsetLine <= 1}
                        onClick={() => setArtifactOffsetLine((prev) => Math.max(1, prev - 150))}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-line disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                      >
                        <ChevronLeft className="w-3 h-3" /> {__t('poprzednie-nwbqfr')}{' '}</button>
                      <button
                        type="button"
                        disabled={!artifactSlice.hasMore}
                        onClick={() =>
                          setArtifactOffsetLine(
                            artifactSlice.nextOffsetLine ?? artifactSlice.offsetLine + artifactSlice.returnedLines,
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-line disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                      >
                        {__t('nastepne-ixx7bz')}{' '}<ChevronRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopy('artifact', artifactSlice.content)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-line text-accent cursor-pointer"
                      >
                        {copiedField === 'artifact' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedField === 'artifact' ? __t('skopiowano-qkqmur') : __t('kopiuj-zakres-65v60d')}
                      </button>
                    </div>
                  </div>

                  {/* Search within artifact */}
                  <form onSubmit={(e) => void handleGrepArtifact(e)} className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-muted-ink absolute left-2.5 top-2 pointer-events-none" />
                      <input aria-label={__t('wybierz-przelany-artefakt-do-odczytu-58s949')}
                        type="search"
                        value={grepPattern}
                        onChange={(e) => setGrepPattern(e.target.value)}
                        placeholder={__t('przeszukaj-pelna-zawartosc-artefaktu-artifact-oh92bz')}
                        className="w-full pl-8 pr-3 py-1 text-xs rounded-md bg-surface border border-line"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={grepping || !grepPattern.trim()}
                      className="px-3 py-1 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                    >
                      {grepping ? __t('r130.searching') : __t('szukaj-w-artefakcie-rwzilz')}
                    </button>
                    {grepResult && (
                      <button
                        type="button"
                        onClick={() => setGrepResult(null)}
                        className="px-2 py-1 text-xs text-muted-ink hover:underline cursor-pointer"
                      >
                        {__t('pokaz-linie-kkiydh')}</button>
                    )}
                  </form>

                  {grepResult ? (
                    <div className="space-y-2">
                      <p className="text-xs font-mono text-ok">
                        {__t('wyniki-wyszukiwania-wzorca-01efge')}{grepResult.pattern}&quot;: {grepResult.totalMatches} {__t('trafien-umpabu')}{' '}</p>
                      <div className="max-h-60 overflow-y-auto divide-y divide-line-strong rounded-md bg-raised text-ink p-3 font-mono text-xs">
                        {grepResult.matches.length === 0 ? (
                          <p className="text-muted-ink">{__t('brak-dopasowan-w-artefakcie-e7sxq9')}</p>
                        ) : (
                          grepResult.matches.map((m) => (
                            <div key={m.lineNumber} className="py-1.5">
                              <span className="text-warn">{__t('linia-w6izae')}{' '}{m.lineNumber}: </span>
                              <span className="whitespace-pre-wrap break-all">{m.line}</span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  ) : (
                    <pre tabIndex={0} className="p-3.5 rounded-md bg-raised text-ink font-mono text-xs overflow-x-auto max-h-72 whitespace-pre-wrap break-words select-text">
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
