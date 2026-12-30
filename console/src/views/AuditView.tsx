import { __t, formatNumber, type CatalogKey } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { OsirisBriefHistory, type OsirisBriefHistoryData } from '../components/OsirisBriefHistory'
import { Download, History, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { apiRequest, formatTimestamp, getMemoryBearerToken } from '../lib/api'

interface AuditViewProps {
  refreshSignal: number
  /** Entry chosen in the console search; opens its details on arrival. */
  initialEntryId?: string | null
}

type RangePreset = 'hour' | 'day' | 'week' | 'custom'
type ResultFilter = 'success' | 'error' | 'refusal'
type ResultKind = ResultFilter

interface AuditItem {
  id: string
  ts: string
  tool: string
  group: string
  sessionId: string
  agent: string
  profile: string | null
  result: ResultKind
  status: 'ok' | 'error'
  durationMs: number | null
  args: string
  resultChars: number | null
  resultBytes: number | null
  resultTokens: number | null
  errorCode: string | null
  error: string | null
  traceId: string | null
}

interface AuditFacets {
  tools: string[]
  groups: string[]
  profiles: string[]
  sessions: string[]
}

interface AuditResponse {
  items: AuditItem[]
  total: number
  nextCursor: string | null
  facets: AuditFacets
  installationCalls: number
  generatedAt: string | null
}

interface OsirisNextInput {
  stable_id?: string
  id?: string
  round?: string
  file?: string
  status?: string
  failed_count?: number | null
  failure_detail?: string[]
  reason?: string
}

interface OsirisRoundRecord {
  stable_id?: string
  id?: string
  round?: string
  file?: string
  status?: string
  needs_attention?: boolean
}

interface OsirisRoundResultsView {
  ok?: boolean
  available?: boolean
  reason?: string
  fetched_at?: string
  round?: string
  after_round?: string
  ready?: boolean
  next_round?: {
    after_round?: string
    suggested_round?: string
    ready?: boolean
    needs_attention_count?: number
    failed_ids?: string[]
    next_inputs?: OsirisNextInput[]
  }
  next_inputs?: OsirisNextInput[]
  result?: {
    total?: number
    records?: OsirisRoundRecord[]
    next_round?: OsirisRoundResultsView['next_round']
  }
}

interface OsirisRoundBriefItem {
  id?: string
  stable_id?: string
  file?: string
  reason?: string
  action?: string
}

interface OsirisRoundBriefView {
  ok?: boolean
  available?: boolean
  reason?: string
  schema?: string
  round?: string
  ready?: boolean
  needs_attention_count?: number
  next_inputs?: OsirisNextInput[]
  items?: OsirisRoundBriefItem[]
}

function validateOsirisMinZeroPct(raw: string): { ok: true; value: number | null } | { ok: false } {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, value: null }
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return { ok: false }
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < 0 || value > 100000) return { ok: false }
  return { ok: true, value }
}

const RANGE_OPTIONS: Array<{ id: RangePreset; labelKey: CatalogKey }> = [
  { id: 'hour', labelKey: 'audit.range.hour' },
  { id: 'day', labelKey: 'audit.range.day' },
  { id: 'week', labelKey: 'audit.range.week' },
  { id: 'custom', labelKey: 'audit.range.custom' },
]

const RESULT_META: Record<ResultKind, { labelKey: CatalogKey; box: string }> = {
  success: { labelKey: 'audit.result.success', box: 'border-ok/60 bg-ok/20 text-ink' },
  error: { labelKey: 'audit.result.error', box: 'border-danger/70 bg-danger/20 text-ink' },
  refusal: { labelKey: 'audit.result.refusal', box: 'border-warn/60 bg-warn/20 text-ink' },
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function resultOrNull(value: unknown): ResultKind | null {
  return value === 'success' || value === 'error' || value === 'refusal' ? value : null
}

function parseItem(value: unknown): AuditItem | null {
  if (!isRecord(value)) return null
  const id = strOrNull(value.id)
  const ts = strOrNull(value.ts)
  const tool = strOrNull(value.tool)
  const result = resultOrNull(value.result)
  if (!id || !ts || !tool || !result) return null
  return {
    id,
    ts,
    tool,
    group: strOrNull(value.group) ?? '',
    sessionId: strOrNull(value.sessionId) ?? '',
    agent: strOrNull(value.agent) ?? '',
    profile: strOrNull(value.profile),
    result,
    status: value.status === 'error' ? 'error' : 'ok',
    durationMs: numOrNull(value.durationMs),
    args: strOrNull(value.args) ?? '',
    resultChars: numOrNull(value.resultChars),
    resultBytes: numOrNull(value.resultBytes),
    resultTokens: numOrNull(value.resultTokens),
    errorCode: strOrNull(value.errorCode),
    error: strOrNull(value.error),
    traceId: strOrNull(value.traceId),
  }
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
}

function parseAudit(value: unknown): AuditResponse {
  const root = isRecord(value) ? value : {}
  const facetsRaw = isRecord(root.facets) ? root.facets : {}
  const items = Array.isArray(root.items)
    ? root.items.map(parseItem).filter((item): item is AuditItem => item !== null)
    : []
  return {
    items,
    total: numOrNull(root.total) ?? items.length,
    nextCursor: strOrNull(root.nextCursor),
    facets: {
      tools: stringList(facetsRaw.tools),
      groups: stringList(facetsRaw.groups),
      profiles: stringList(facetsRaw.profiles),
      sessions: stringList(facetsRaw.sessions),
    },
    installationCalls: numOrNull(root.installationCalls) ?? 0,
    generatedAt: strOrNull(root.generatedAt),
  }
}

function mergeItems(primary: AuditItem[], rest: AuditItem[]): AuditItem[] {
  const seen = new Set<string>()
  const merged: AuditItem[] = []
  for (const item of [...primary, ...rest]) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }
  return merged
}

function toIsoLocal(value: string): string | null {
  if (!value) return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

export function AuditView({ refreshSignal, initialEntryId }: AuditViewProps) {
  const [items, setItems] = useState<AuditItem[]>([])
  const [total, setTotal] = useState(0)
  const [installationCalls, setInstallationCalls] = useState<number | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [facets, setFacets] = useState<AuditFacets>({ tools: [], groups: [], profiles: [], sessions: [] })
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastReadAt, setLastReadAt] = useState<string | null>(null)
  const [loadedOnce, setLoadedOnce] = useState(false)

  const [range, setRange] = useState<RangePreset>('day')
  const [fromInput, setFromInput] = useState('')
  const [toInput, setToInput] = useState('')
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null)
  const [customError, setCustomError] = useState(false)
  const [tool, setTool] = useState('')
  const [group, setGroup] = useState('')
  const [profile, setProfile] = useState('')
  const [session, setSession] = useState('')
  const [result, setResult] = useState<'' | ResultKind>('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [live, setLive] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [osirisMinZeroPct, setOsirisMinZeroPct] = useState('')
  const [osirisExporting, setOsirisExporting] = useState(false)
  const [osirisError, setOsirisError] = useState<string | null>(null)
  const [osirisStatus, setOsirisStatus] = useState<string | null>(null)
  const [osirisRound, setOsirisRound] = useState<OsirisRoundResultsView | null>(null)
  const [osirisRoundLoading, setOsirisRoundLoading] = useState(true)
  const [osirisRoundError, setOsirisRoundError] = useState<string | null>(null)
  const [osirisBrief, setOsirisBrief] = useState<OsirisRoundBriefView | null>(null)
  const [osirisBriefOpen, setOsirisBriefOpen] = useState(false)
  const [osirisBriefLoading, setOsirisBriefLoading] = useState(false)
  const [osirisBriefError, setOsirisBriefError] = useState<string | null>(null)
  const [osirisHistory, setOsirisHistory] = useState<OsirisBriefHistoryData | null>(null)
  const [osirisHistoryLoading, setOsirisHistoryLoading] = useState(true)
  const [osirisHistoryError, setOsirisHistoryError] = useState<string | null>(null)
  const osirisPct = useMemo(() => validateOsirisMinZeroPct(osirisMinZeroPct), [osirisMinZeroPct])

  const requestSeq = useRef(0)
  const inFlightRef = useRef(false)

  const queryParams = useCallback(
    (options: { cursor?: string | null; limit?: number } = {}): URLSearchParams => {
      const params = new URLSearchParams()
      params.set('range', range)
      if (range === 'custom' && custom) {
        params.set('from', custom.from)
        params.set('to', custom.to)
      }
      if (tool) params.set('tool', tool)
      if (group) params.set('group', group)
      if (profile) params.set('profile', profile)
      if (session) params.set('session', session)
      if (result) params.set('result', result)
      if (options.limit) params.set('limit', String(options.limit))
      if (options.cursor) params.set('cursor', options.cursor)
      return params
    },
    [range, custom, tool, group, profile, session, result],
  )

  const loadFirst = useCallback(async () => {
    if (range === 'custom' && !custom) {
      setLoading(false)
      return
    }
    const seq = requestSeq.current + 1
    requestSeq.current = seq
    setLoading(true)
    try {
      const raw = await apiRequest<unknown>(`/api/audit?${queryParams({ limit: 50 }).toString()}`)
      if (requestSeq.current !== seq) return
      const parsed = parseAudit(raw)
      setItems(parsed.items)
      setTotal(parsed.total)
      setInstallationCalls(parsed.installationCalls)
      setNextCursor(parsed.nextCursor)
      setFacets(parsed.facets)
      setError(null)
      setLastReadAt(parsed.generatedAt ?? new Date().toISOString())
      setLoadedOnce(true)
    } catch (err) {
      if (requestSeq.current !== seq) return
      setError(err instanceof Error ? err.message : '')
      setLoadedOnce(true)
    } finally {
      if (requestSeq.current === seq) setLoading(false)
    }
  }, [queryParams, range, custom])

  useEffect(() => {
    void loadFirst()
  }, [loadFirst, refreshSignal])

  useEffect(() => {
    if (!initialEntryId) return
    setSelectedId(initialEntryId)
  }, [initialEntryId])

  useEffect(() => {
    if (!initialEntryId || selectedId !== initialEntryId) return
    document.getElementById('audit-details-heading')?.scrollIntoView?.({ block: 'nearest' })
  }, [initialEntryId, selectedId])

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore || inFlightRef.current) return
    inFlightRef.current = true
    setLoadingMore(true)
    try {
      const raw = await apiRequest<unknown>(`/api/audit?${queryParams({ limit: 50, cursor: nextCursor }).toString()}`)
      const parsed = parseAudit(raw)
      setItems((current) => mergeItems(current, parsed.items))
      setTotal(parsed.total)
      setInstallationCalls(parsed.installationCalls)
      setNextCursor(parsed.nextCursor)
      setFacets(parsed.facets)
      setError(null)
      setLastReadAt(parsed.generatedAt ?? new Date().toISOString())
    } catch (err) {
      setError(err instanceof Error ? err.message : '')
    } finally {
      inFlightRef.current = false
      setLoadingMore(false)
    }
  }, [nextCursor, loadingMore, queryParams])

  const pollLive = useCallback(async () => {
    if (range === 'custom' && !custom) return
    try {
      const raw = await apiRequest<unknown>(`/api/audit?${queryParams({ limit: 50 }).toString()}`)
      const parsed = parseAudit(raw)
      setItems((current) => mergeItems(parsed.items, current))
      setTotal(parsed.total)
      setInstallationCalls(parsed.installationCalls)
      setFacets(parsed.facets)
      setLastReadAt(parsed.generatedAt ?? new Date().toISOString())
    } catch (err) {
      setError(err instanceof Error ? err.message : '')
    }
  }, [queryParams, range, custom])

  useEffect(() => {
    if (!live) return
    void pollLive()
    const timer = window.setInterval(() => void pollLive(), 3000)
    return () => window.clearInterval(timer)
  }, [live, pollLive])

  const applyCustom = useCallback(() => {
    const from = toIsoLocal(fromInput)
    const to = toIsoLocal(toInput) ?? new Date().toISOString()
    if (!from || !to || Date.parse(from) > Date.parse(to)) {
      setCustomError(true)
      return
    }
    setCustomError(false)
    setCustom({ from, to })
  }, [fromInput, toInput])

  const clearFilters = useCallback(() => {
    setTool('')
    setGroup('')
    setProfile('')
    setSession('')
    setResult('')
    setRange('day')
    setCustom(null)
    setCustomError(false)
  }, [])

  const exportCsv = useCallback(async () => {
    setExporting(true)
    setExportError(null)
    try {
      const params = queryParams({})
      const token = getMemoryBearerToken()
      const response = await fetch(`/api/audit/export.csv?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const blob = await response.blob()
      const disposition = response.headers.get('content-disposition') ?? ''
      const filename = disposition.match(/filename="([^"]+)"/)?.[1] ?? 'audit.csv'
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setExportError(err instanceof Error ? err.message : '')
    } finally {
      setExporting(false)
    }
  }, [queryParams])

  const exportOsirisRegressions = useCallback(async () => {
    const parsed = validateOsirisMinZeroPct(osirisMinZeroPct)
    if (!parsed.ok) return
    setOsirisExporting(true)
    setOsirisError(null)
    setOsirisStatus(null)
    try {
      const params = new URLSearchParams()
      if (parsed.value !== null) params.set('minZeroRegressionPct', String(parsed.value))
      const token = getMemoryBearerToken()
      const response = await fetch(`/api/audit/osiris-regressions.csv?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!response.ok) {
        let detail = `HTTP ${response.status}`
        try {
          const body = (await response.json()) as { error?: unknown }
          if (typeof body?.error === 'string' && body.error) detail = body.error
        } catch {
          // keep the HTTP status as the detail
        }
        throw new Error(detail)
      }
      const blob = await response.blob()
      const disposition = response.headers.get('content-disposition') ?? ''
      const filename = disposition.match(/filename="([^"]+)"/)?.[1] ?? 'osiris-regressions.csv'
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      setOsirisStatus(__t('audit.osiris.downloaded'))
    } catch (err) {
      setOsirisError(err instanceof Error ? err.message : '')
    } finally {
      setOsirisExporting(false)
    }
  }, [osirisMinZeroPct])

  const loadOsirisRound = useCallback(async () => {
    setOsirisRoundLoading(true)
    try {
      const raw = await apiRequest<OsirisRoundResultsView>('/api/audit/osiris-round-results')
      setOsirisRound(raw && typeof raw === 'object' ? raw : null)
      setOsirisRoundError(null)
      setOsirisBrief(null)
      setOsirisBriefError(null)
      setOsirisBriefOpen(false)
    } catch (err) {
      setOsirisRoundError(err instanceof Error ? err.message : '')
    } finally {
      setOsirisRoundLoading(false)
    }
  }, [])

  const loadOsirisBrief = useCallback(async () => {
    setOsirisBriefLoading(true)
    try {
      const raw = await apiRequest<OsirisRoundBriefView>('/api/audit/osiris-round-brief')
      setOsirisBrief(raw && typeof raw === 'object' ? raw : null)
      setOsirisBriefError(null)
    } catch (err) {
      setOsirisBriefError(err instanceof Error ? err.message : '')
    } finally {
      setOsirisBriefLoading(false)
    }
  }, [])

  const toggleOsirisBrief = useCallback(() => {
    if (osirisBriefOpen) {
      setOsirisBriefOpen(false)
      return
    }
    setOsirisBriefOpen(true)
    if (!osirisBrief) void loadOsirisBrief()
  }, [osirisBriefOpen, osirisBrief, loadOsirisBrief])

  const loadOsirisHistory = useCallback(async () => {
    setOsirisHistoryLoading(true)
    try {
      const raw = await apiRequest<OsirisBriefHistoryData>('/api/audit/osiris-round-brief-history')
      setOsirisHistory(raw && typeof raw === 'object' ? raw : null)
      setOsirisHistoryError(null)
    } catch (err) {
      setOsirisHistoryError(err instanceof Error ? err.message : '')
    } finally {
      setOsirisHistoryLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadOsirisRound()
    void loadOsirisHistory()
  }, [loadOsirisRound, loadOsirisHistory, refreshSignal])

  const osirisMaterial = osirisRound?.available ? osirisRound : null
  const osirisNextRound = osirisMaterial?.next_round ?? osirisMaterial?.result?.next_round ?? null
  const osirisRecords = Array.isArray(osirisMaterial?.result?.records) ? osirisMaterial.result!.records! : []
  const osirisNextInputs = Array.isArray(osirisMaterial?.next_inputs)
    ? osirisMaterial.next_inputs!
    : Array.isArray(osirisNextRound?.next_inputs)
      ? osirisNextRound.next_inputs!
      : []
  const osirisBriefItems = Array.isArray(osirisBrief?.items) ? osirisBrief.items! : []

  const hasActiveFilters = Boolean(tool || group || profile || session || result)
  const selected = useMemo(() => items.find((item) => item.id === selectedId) ?? null, [items, selectedId])

  const selectClass =
    'min-h-8 w-full min-w-0 border-2 border-line bg-surface px-2 py-1 font-mono text-micro text-ink hover:border-ph-faint sm:w-auto sm:max-w-[14rem]'
  const inputClass =
    'min-h-8 w-full min-w-0 border-2 border-line bg-surface px-2 py-1 font-mono text-micro text-ink sm:w-auto'

  const showFreshEmpty =
    loadedOnce && !loading && !error && items.length === 0 && installationCalls === 0 && !hasActiveFilters
  const showFilterEmpty = loadedOnce && !loading && !error && items.length === 0 && !showFreshEmpty

  return (
    <div className="space-y-6">
      <div className="tube phosphor">
        <div className="tube-content flex flex-col gap-4 p-5 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 shrink-0" aria-hidden="true" />
              <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('audit.title')}</h2>
            </div>
            <p className="text-body text-ink">{__t('audit.subtitle')}</p>
            <p className="font-mono text-micro tabular-nums text-ink">
              {lastReadAt
                ? __t('audit.lastRead', { when: formatTimestamp(lastReadAt) })
                : loading
                  ? __t('audit.loading')
                  : __t('audit.noData')}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadFirst()}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 border-2 border-ph-faint px-3 py-1.5 text-body text-ph hover:bg-ph/15"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{__t('audit.refresh')}</span>
            </button>
            <button
              type="button"
              aria-pressed={live}
              onClick={() => setLive((value) => !value)}
              className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 border-2 px-3 py-1.5 text-body ${
                live ? 'border-ok bg-ok/20 text-ink' : 'border-line text-ink hover:bg-raised'
              }`}
            >
              <span aria-hidden="true" className={live ? 'text-ok' : 'text-muted-ink'}>
                ●
              </span>
              <span>{live ? __t('audit.liveActive') : __t('audit.live')}</span>
            </button>
            <button
              type="button"
              onClick={() => void exportCsv()}
              disabled={exporting}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 border-2 border-line px-3 py-1.5 text-body text-ink hover:bg-raised disabled:cursor-wait disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{exporting ? __t('audit.exporting') : __t('audit.export')}</span>
            </button>
          </div>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadFirst()}
        />
      )}
      {exportError && (
        <div role="alert" className="border-2 border-danger/70 bg-danger/30 p-3.5 text-body text-ink">
          {__t('audit.exportError')} {exportError}
        </div>
      )}
      <section aria-labelledby="audit-osiris-heading" className="space-y-3 rounded-lg border border-line bg-surface p-4">
        <h3 id="audit-osiris-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('audit.osiris.title')}
        </h3>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 font-mono text-micro text-ink">
            <span>{__t('audit.osiris.minZero')}</span>
            <input
              data-osiris-regressions-input
              type="text"
              inputMode="decimal"
              value={osirisMinZeroPct}
              onChange={(event) => {
                setOsirisMinZeroPct(event.target.value)
                setOsirisError(null)
                setOsirisStatus(null)
              }}
              aria-invalid={!osirisPct.ok}
              aria-describedby={!osirisPct.ok ? 'audit-osiris-pct-error' : undefined}
              className="min-h-8 w-36 border-2 border-line bg-surface px-2 py-1 font-mono text-micro text-ink focus:border-ph focus:outline-none"
            />
          </label>
          <button
            type="button"
            data-osiris-regressions-export
            onClick={() => void exportOsirisRegressions()}
            disabled={osirisExporting || !osirisPct.ok}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 border-2 border-line px-3 py-1.5 text-body text-ink hover:bg-raised disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{osirisExporting ? __t('audit.exporting') : __t('audit.osiris.export')}</span>
          </button>
        </div>
        {!osirisPct.ok && (
          <p id="audit-osiris-pct-error" data-osiris-regressions-error role="alert" className="text-body text-danger">
            {__t('audit.osiris.invalid')}
          </p>
        )}
        {osirisStatus && (
          <p data-osiris-regressions-status role="status" className="text-body text-ok">
            {osirisStatus}
          </p>
        )}
        {osirisError && (
          <p data-osiris-regressions-error-detail role="alert" className="text-body text-danger">
            {__t('audit.osiris.exportError')} {osirisError}
          </p>
        )}
      </section>

      <section aria-labelledby="audit-osiris-round-heading" data-osiris-round-results className="space-y-3 rounded-lg border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="audit-osiris-round-heading" className="text-lead uppercase tracking-wide text-ink">
            {__t('audit.osiris.round.title')}
          </h3>
          <button
            type="button"
            data-osiris-round-refresh
            onClick={() => {
              void loadOsirisRound()
              void loadOsirisHistory()
            }}
            disabled={osirisRoundLoading}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 border-2 border-line px-3 py-1.5 text-body text-ink hover:bg-raised disabled:cursor-wait disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${osirisRoundLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{__t('audit.osiris.round.refresh')}</span>
          </button>
        </div>
        {osirisRoundLoading && (
          <p role="status" className="text-body text-muted-ink">
            {__t('audit.osiris.round.loading')}
          </p>
        )}
        {osirisRoundError && (
          <p data-osiris-round-error role="alert" className="text-body text-danger">
            {__t('audit.osiris.round.loadError')} {osirisRoundError}
          </p>
        )}
        {!osirisRoundLoading && !osirisRoundError && !osirisMaterial && (
          <p data-osiris-round-empty className="text-body text-muted-ink">
            {__t('audit.osiris.round.empty')}
          </p>
        )}
        {osirisMaterial && (
          <div className="space-y-4">
            <p data-osiris-round-summary className="font-mono text-micro text-ink">
              {__t('audit.osiris.round.summary', {
                round: osirisNextRound?.after_round ?? osirisMaterial.after_round ?? osirisMaterial.round ?? '',
                next: osirisNextRound?.suggested_round ?? osirisMaterial.round ?? '',
                ready: osirisNextRound?.ready ? __t('audit.osiris.round.readyYes') : __t('audit.osiris.round.readyNo'),
                attention: formatNumber(osirisNextRound?.needs_attention_count ?? 0),
                total: formatNumber(osirisMaterial.result?.total ?? osirisRecords.length),
              })}
            </p>
            {osirisMaterial.fetched_at && (
              <p className="font-mono text-micro text-muted-ink">
                {__t('audit.osiris.round.fetched', { at: formatTimestamp(osirisMaterial.fetched_at) })}
              </p>
            )}
            <div data-osiris-next-action role="status" className="space-y-1 rounded border border-line bg-raised/40 p-3">
              <h4 className="text-body font-semibold text-ink">{__t('audit.osiris.round.action.title')}</h4>
              <p className={`text-body ${osirisNextRound?.ready ? 'text-ok' : 'text-warn'}`}>
                {osirisNextRound?.ready
                  ? __t('audit.osiris.round.action.ready', {
                      round: osirisNextRound?.suggested_round ?? osirisMaterial.round ?? '',
                    })
                  : __t('audit.osiris.round.action.attention', {
                      round: osirisNextRound?.suggested_round ?? osirisMaterial.round ?? '',
                      count: formatNumber(osirisNextRound?.needs_attention_count ?? 0),
                    })}
              </p>
            </div>
            <div data-osiris-next-round className="space-y-1">
              <h4 className="text-body font-semibold text-ink">{__t('audit.osiris.round.nextRoundTitle')}</h4>
              <p className="font-mono text-micro text-ink">
                {osirisNextRound?.after_round ?? ''} → {osirisNextRound?.suggested_round ?? ''}
              </p>
              {Array.isArray(osirisNextRound?.failed_ids) && osirisNextRound.failed_ids.length > 0 && (
                <p className="break-words font-mono text-micro text-warn">{osirisNextRound.failed_ids.join(', ')}</p>
              )}
            </div>
            <div data-osiris-next-inputs className="space-y-2">
              <h4 className="text-body font-semibold text-ink">{__t('audit.osiris.round.nextInputsTitle')}</h4>
              {osirisNextInputs.length === 0 ? (
                <p className="text-body text-muted-ink">{__t('audit.osiris.round.noRecords')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left font-mono text-micro">
                    <thead>
                      <tr className="border-b border-line text-muted-ink">
                        <th scope="col" className="py-1 pr-3">{__t('audit.osiris.round.col.id')}</th>
                        <th scope="col" className="py-1 pr-3">{__t('audit.osiris.round.col.file')}</th>
                        <th scope="col" className="py-1 pr-3">{__t('audit.osiris.round.col.round')}</th>
                        <th scope="col" className="py-1 pr-3">{__t('audit.osiris.round.col.status')}</th>
                        <th scope="col" className="py-1">{__t('audit.osiris.round.col.reason')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {osirisNextInputs.map((input, index) => (
                        <tr key={`${input.stable_id ?? input.id ?? index}`} data-osiris-next-input className="border-b border-line/60 text-ink">
                          <td className="py-1 pr-3 break-all">{input.stable_id ?? input.id ?? ''}</td>
                          <td className="py-1 pr-3 break-all">{input.file ?? ''}</td>
                          <td className="py-1 pr-3">{input.round ?? ''}</td>
                          <td className="py-1 pr-3">{input.status ?? ''}</td>
                          <td className="py-1 break-words">
                            {input.reason ?? ''}
                            {Array.isArray(input.failure_detail) && input.failure_detail.length > 0 ? ` (${input.failure_detail.join(', ')})` : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div data-osiris-brief-preview className="space-y-2 rounded border border-line bg-raised/30 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-body font-semibold text-ink">{__t('audit.osiris.round.brief.jsonTitle')}</h4>
                <button
                  type="button"
                  data-osiris-brief-toggle
                  onClick={toggleOsirisBrief}
                  disabled={osirisBriefLoading}
                  aria-expanded={osirisBriefOpen}
                  className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 border-2 border-line px-3 py-1.5 text-body text-ink hover:bg-raised disabled:cursor-wait disabled:opacity-60"
                >
                  <span>{osirisBriefOpen ? __t('audit.osiris.round.brief.hide') : __t('audit.osiris.round.brief.preview')}</span>
                </button>
              </div>
              {osirisBriefOpen && (
                <div data-osiris-brief-content className="space-y-2">
                  {osirisBriefLoading && (
                    <p role="status" className="text-body text-muted-ink">{__t('audit.osiris.round.brief.loading')}</p>
                  )}
                  {osirisBriefError && (
                    <p data-osiris-brief-error role="alert" className="text-body text-danger">
                      {__t('audit.osiris.round.brief.error')} {osirisBriefError}
                    </p>
                  )}
                  {!osirisBriefLoading && !osirisBriefError && !osirisBrief?.available && (
                    <p data-osiris-brief-empty className="text-body text-muted-ink">
                      {__t('audit.osiris.round.brief.empty')}
                    </p>
                  )}
                  {!osirisBriefLoading && !osirisBriefError && osirisBrief?.available === true && (
                    <div className="space-y-2">
                      <p data-osiris-brief-summary className="font-mono text-micro text-ink">
                        {__t('audit.osiris.round.brief.summary', {
                          round: osirisBrief.round ?? '',
                          items: formatNumber(osirisBriefItems.length),
                          ready: osirisBrief.ready ? __t('audit.osiris.round.readyYes') : __t('audit.osiris.round.readyNo'),
                        })}
                      </p>
                      <pre
                        data-osiris-brief-json
                        className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded border border-line bg-page p-3 font-mono text-micro text-ink"
                      >
                        {JSON.stringify(osirisBrief, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
            <OsirisBriefHistory
              history={osirisHistory}
              loading={osirisHistoryLoading}
              error={osirisHistoryError}
            />
            <div data-osiris-round-records className="space-y-2">
              <h4 className="text-body font-semibold text-ink">{__t('audit.osiris.round.recordsTitle')}</h4>
              {osirisRecords.length === 0 ? (
                <p className="text-body text-muted-ink">{__t('audit.osiris.round.noRecords')}</p>
              ) : (
                <ul className="space-y-1 font-mono text-micro text-ink">
                  {osirisRecords.map((record, index) => (
                    <li key={`${record.stable_id ?? record.id ?? index}`} data-osiris-round-record className="break-words">
                      {record.stable_id ?? record.id ?? ''} · {record.round ?? ''} · {record.file ?? ''} · {record.status ?? ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="audit-calls-heading" className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h3 id="audit-calls-heading" className="text-lead uppercase tracking-wide text-ink">
            {__t('audit.section.calls')}
          </h3>
          <p className="font-mono text-micro tabular-nums text-ink">
            {__t('audit.count', { shown: formatNumber(items.length), total: formatNumber(total) })}
          </p>
        </div>

        <div role="group" aria-label={__t('audit.filters.label')} className="space-y-3 rounded-lg border border-line bg-surface p-4">
          <div className="flex flex-wrap items-end gap-3">
            <div role="group" aria-label={__t('audit.filter.range')} className="flex min-w-0 flex-wrap gap-1.5">
              {RANGE_OPTIONS.map((option) => {
                const active = range === option.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setRange(option.id)
                      if (option.id !== 'custom') {
                        setCustomError(false)
                      }
                    }}
                    className={`inline-flex min-h-8 cursor-pointer items-center border px-2.5 py-1 font-mono text-micro ${
                      active ? 'border-ph bg-ph/20 text-ink' : 'border-line text-ink hover:bg-raised'
                    }`}
                  >
                    {__t(option.labelKey)}
                  </button>
                )
              })}
            </div>
            {range === 'custom' && (
              <div className="flex min-w-0 flex-wrap items-end gap-2">
                <label className="flex min-w-0 flex-col gap-1 text-micro text-ink">
                  <span>{__t('audit.range.from')}</span>
                  <input
                    type="datetime-local"
                    value={fromInput}
                    onChange={(event) => setFromInput(event.target.value)}
                    className={inputClass}
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1 text-micro text-ink">
                  <span>{__t('audit.range.to')}</span>
                  <input
                    type="datetime-local"
                    value={toInput}
                    onChange={(event) => setToInput(event.target.value)}
                    className={inputClass}
                  />
                </label>
                <button
                  type="button"
                  onClick={applyCustom}
                  className="inline-flex min-h-8 cursor-pointer items-center border-2 border-ph-faint px-3 py-1 text-body text-ph hover:bg-ph/15"
                >
                  {__t('audit.range.apply')}
                </button>
              </div>
            )}
          </div>
          {customError && (
            <p role="alert" className="text-micro text-danger">
              {__t('audit.range.invalid')}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="flex min-w-0 flex-col gap-1 text-micro text-ink">
              <span>{__t('audit.filter.tool')}</span>
              <select value={tool} onChange={(event) => setTool(event.target.value)} className={selectClass}>
                <option value="">{__t('audit.filter.all')}</option>
                {facets.tools.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
                {tool && !facets.tools.includes(tool) && <option value={tool}>{tool}</option>}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-micro text-ink">
              <span>{__t('audit.filter.group')}</span>
              <select value={group} onChange={(event) => setGroup(event.target.value)} className={selectClass}>
                <option value="">{__t('audit.filter.all')}</option>
                {facets.groups.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
                {group && !facets.groups.includes(group) && <option value={group}>{group}</option>}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-micro text-ink">
              <span>{__t('audit.filter.profile')}</span>
              <select value={profile} onChange={(event) => setProfile(event.target.value)} className={selectClass}>
                <option value="">{__t('audit.filter.all')}</option>
                {facets.profiles.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
                {profile && !facets.profiles.includes(profile) && <option value={profile}>{profile}</option>}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-micro text-ink">
              <span>{__t('audit.filter.session')}</span>
              <select value={session} onChange={(event) => setSession(event.target.value)} className={selectClass}>
                <option value="">{__t('audit.filter.all')}</option>
                {facets.sessions.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
                {session && !facets.sessions.includes(session) && <option value={session}>{session}</option>}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-micro text-ink">
              <span>{__t('audit.filter.result')}</span>
              <select
                value={result}
                onChange={(event) => setResult(event.target.value as '' | ResultKind)}
                className={selectClass}
              >
                <option value="">{__t('audit.filter.all')}</option>
                <option value="success">{__t('audit.result.success')}</option>
                <option value="error">{__t('audit.result.error')}</option>
                <option value="refusal">{__t('audit.result.refusal')}</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex min-h-8 cursor-pointer items-center border border-line px-2.5 py-1 font-mono text-micro text-ink hover:bg-raised"
            >
              {__t('audit.clearFilters')}
            </button>
            <p className="text-micro text-muted-ink">{__t('audit.rowHint')}</p>
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface p-4">
          {loading && !loadedOnce ? (
            <p role="status" className="p-2 text-ph-dim">
              {__t('audit.loading')}
            </p>
          ) : showFreshEmpty ? (
            <ListState
              kind="empty"
              message={__t('r352.empty.none')}
              actionLabel={__t('r352.action.refresh')}
              onAction={() => void loadFirst()}
            />
          ) : showFilterEmpty ? (
            <ListState
              kind="empty"
              message={__t('r352.empty.filtered')}
              actionLabel={__t('r352.action.clearFilters')}
              onAction={() => {
                setTool('')
                setGroup('')
                setProfile('')
                setSession('')
                setResult('')
              }}
            />
          ) : (
            <div
              className="w-full"
              style={{ overflowX: 'auto' }}
              tabIndex={0}
              aria-label={__t('audit.section.calls')}
            >
              <table className="w-full min-w-[40rem] border-collapse text-left text-micro">
                <thead>
                  <tr className="border-b border-line text-muted-ink">
                    <th scope="col" className="px-2 py-1.5 font-medium">{__t('audit.table.time')}</th>
                    <th scope="col" className="px-2 py-1.5 font-medium">{__t('audit.table.tool')}</th>
                    <th scope="col" className="px-2 py-1.5 font-medium">{__t('audit.table.session')}</th>
                    <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('audit.table.duration')}</th>
                    <th scope="col" className="px-2 py-1.5 font-medium">{__t('audit.table.result')}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const active = item.id === selectedId
                    return (
                      <tr
                        key={item.id}
                        tabIndex={0}
                        aria-selected={active}
                        onClick={() => setSelectedId(active ? null : item.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            setSelectedId(active ? null : item.id)
                          }
                        }}
                        className={`cursor-pointer border-b border-line align-top ${active ? 'bg-ph/15' : 'hover:bg-raised'}`}
                      >
                        <td className="whitespace-nowrap px-2 py-1.5 font-mono tabular-nums text-ink">
                          {formatTimestamp(item.ts)}
                        </td>
                        <td className="break-all px-2 py-1.5 font-mono text-ink">{item.tool}</td>
                        <td className="break-all px-2 py-1.5 font-mono text-ink">{item.sessionId}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                          {item.durationMs === null ? __t('audit.noData') : `${formatNumber(item.durationMs)} ms`}
                        </td>
                        <td className="px-2 py-1.5">
                          <span className={`inline-flex items-center border px-1.5 py-0.5 font-mono text-micro ${RESULT_META[item.result].box}`}>
                            {__t(RESULT_META[item.result].labelKey)}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {nextCursor && !showFreshEmpty && !showFilterEmpty && (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="inline-flex min-h-8 cursor-pointer items-center border-2 border-ph-faint px-3 py-1.5 text-body text-ph hover:bg-ph/15 disabled:opacity-60"
              >
                {loadingMore ? __t('audit.loading') : __t('audit.loadMore')}
              </button>
            </div>
          )}
        </div>
      </section>

      {selected && (
        <section aria-labelledby="audit-details-heading" className="rounded-lg border border-line bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="audit-details-heading" className="text-lead uppercase tracking-wide text-ink">
              {__t('audit.details.title')}
            </h3>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="inline-flex min-h-8 cursor-pointer items-center border border-line px-2.5 py-1 font-mono text-micro text-ink hover:bg-raised"
            >
              {__t('audit.details.close')}
            </button>
          </div>
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 text-micro sm:grid-cols-2 lg:grid-cols-3">
            {[
              ['audit.table.tool', selected.tool],
              ['audit.details.group', selected.group],
              ['audit.details.profile', selected.profile ?? __t('audit.noData')],
              ['audit.table.session', selected.sessionId],
              ['audit.details.agent', selected.agent],
              ['audit.table.time', formatTimestamp(selected.ts)],
              ['audit.table.duration', selected.durationMs === null ? __t('audit.noData') : `${formatNumber(selected.durationMs)} ms`],
              ['audit.table.result', __t(RESULT_META[selected.result].labelKey)],
              [
                'audit.details.resultLength',
                selected.resultChars === null
                  ? __t('audit.noData')
                  : __t('audit.details.resultLengthValue', {
                      chars: formatNumber(selected.resultChars),
                      bytes: formatNumber(selected.resultBytes ?? 0),
                    }),
              ],
              ['audit.details.errorCode', selected.errorCode ?? __t('audit.noData')],
              ['audit.details.trace', selected.traceId ?? __t('audit.noData')],
            ].map(([labelKey, value]) => (
              <div key={labelKey as string} className="min-w-0">
                <dt className="text-muted-ink">{__t(labelKey as CatalogKey)}</dt>
                <dd className="break-all font-mono text-ink">{value}</dd>
              </div>
            ))}
          </dl>
          {selected.error && (
            <div className="mt-3">
              <h4 className="text-micro text-muted-ink">{__t('audit.details.error')}</h4>
              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all border border-line bg-base p-2 font-mono text-micro text-ink">
                {selected.error}
              </pre>
            </div>
          )}
          <div className="mt-3">
            <h4 className="text-micro text-muted-ink">{__t('audit.details.args')}</h4>
            <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-all border border-line bg-base p-2 font-mono text-micro text-ink">
              {selected.args || '{}'}
            </pre>
          </div>
        </section>
      )}
    </div>
  )
}
