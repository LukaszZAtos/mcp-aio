import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import * as d3 from 'd3'
import {
  Activity,
  CheckCircle2,
  Cpu,
  Edit3,
  Gauge,
  KeyRound,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Star,
  Trash2,
  XCircle,
  Zap,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  EndpointLatencySeriesSummary,
  InferenceApiFormat,
  InferenceLatencyMonitorResponse,
  InferenceLatencySample,
  InferenceProviderPreset,
  InferenceProvidersResponse,
  InferenceProviderView,
  InferenceTestResult,
  NavSection,
} from '../types'

function hasMonitorData(report: InferenceLatencyMonitorResponse) {
  const totals = report?.totals
  return Array.isArray(report?.endpoints) && Number.isFinite(totals?.totalSamples) &&
    Number.isFinite(totals?.overallAvgTokensPerSec) && Number.isFinite(totals?.overallPeakTokensPerSec)
}

interface InferenceProvidersViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

function formatTtft(ms: number | null) {
  return ms == null ? '—' : `${ms} ms`
}

type LatencyChartMetric = 'tokensPerSec' | 'latencyMs' | 'ttftMs'

export function InferenceProvidersView({ refreshSignal, onNavigate }: InferenceProvidersViewProps) {
  const [data, setData] = useState<InferenceProvidersResponse | null>(null)
  const [monitor, setMonitor] = useState<InferenceLatencyMonitorResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [operationError, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const error = operationError ?? loadError
  const [feedback, setFeedback] = useState<string | null>(null)

  // Real-time D3 Latency Monitor controls
  const [chartMetric, setChartMetric] = useState<LatencyChartMetric>('tokensPerSec')
  const [hiddenEndpoints, setHiddenEndpoints] = useState<Record<string, boolean>>({})
  const [hoveredSample, setHoveredSample] = useState<{
    endpoint: EndpointLatencySeriesSummary
    sample: InferenceLatencySample
  } | null>(null)
  const probePending = useRef(false)
  const [probingLatency, setProbingLatency] = useState(false)
  const [autoMonitorEnabled, setAutoMonitorEnabled] = useState(false)

  // Add / Edit form state (external providers only)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [presetId, setPresetId] = useState<string | null>('openrouter')
  const [name, setName] = useState('OpenRouter')
  const [apiFormat, setApiFormat] = useState<Exclude<InferenceApiFormat, 'gemini'>>('openai-compatible')
  const [baseUrl, setBaseUrl] = useState('https://openrouter.ai/api/v1')
  const [defaultModel, setDefaultModel] = useState('anthropic/claude-sonnet-4')
  const [modelsText, setModelsText] = useState('')
  const [secretName, setSecretName] = useState('openrouter-api-key')
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [envVarName, setEnvVarName] = useState('OPENROUTER_API_KEY')
  const [refererHeader, setRefererHeader] = useState('')
  const [titleHeader, setTitleHeader] = useState('MCP-AIO')
  const [setAsDefault, setSetAsDefault] = useState(true)
  const [saving, setSaving] = useState(false)

  // Per-row busy indicators
  const [testingId, setTestingId] = useState<string | null>(null)
  const [fetchingModelsId, setFetchingModelsId] = useState<string | null>(null)
  const [lastTestResult, setLastTestResult] = useState<InferenceTestResult | null>(null)

  // Quick completion test playground
  const [playProviderId, setPlayProviderId] = useState<string>('')
  const [playModel, setPlayModel] = useState<string>('')
  const [playPrompt, setPlayPrompt] = useState(__t('przedstaw-sie-jednym-zdaniem-i-3vr30m'))
  const [playRunning, setPlayRunning] = useState(false)
  const [playOutput, setPlayOutput] = useState<{
    providerName: string
    model: string
    durationMs: number
    usageTokens: number
    text: string
  } | null>(null)

  const loadRevision = useRef(0)
  const monitorRevision = useRef(0)
  const monitorPending = useRef(false)
  const refreshMonitor = useCallback(async () => {
    if (probePending.current) return
    const revision = ++monitorRevision.current
    monitorPending.current = true
    try {
      const report = await apiRequest<InferenceLatencyMonitorResponse>('/api/inference/latency-monitor')
      if (revision === monitorRevision.current && hasMonitorData(report)) setMonitor(report)
    } catch {
      // A failed telemetry read must leave the provider form and last chart usable.
    } finally {
      if (revision === monitorRevision.current) monitorPending.current = false
    }
  }, [])

  const loadData = useCallback(async () => {
    const revision = ++loadRevision.current
    try {
      // R180: the provider list and the form must not depend on the latency
      // monitor. A monitor error leaves the previous chart and the provider
      // panel usable instead of rejecting the whole load.
      const res = await apiRequest<InferenceProvidersResponse>('/api/inference/providers')
      if (revision !== loadRevision.current) return
      if (!Array.isArray(res?.providers)) throw new Error(__t('r352.error.none'))
      setData(res)
      setLastTestResult(previous => previous && res.providers.some(p =>
        p.id === previous.providerId && p.defaultModel === previous.model &&
        p.lastTestedAt && p.lastTestOk === previous.ok
      ) ? previous : null)
      setLoadError(null)
      setPlayProviderId((prev) => res.providers.some(p => p.id === prev) ? prev : res.defaultProviderId || res.providers[0]?.id || '')
      await refreshMonitor()
    } catch (err) {
      if (revision !== loadRevision.current) return
      setLoadError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-listy-ld4hum'))
    } finally {
      if (revision === loadRevision.current) setLoading(false)
    }
  }, [refreshMonitor])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  const handleRunLatencyProbe = useCallback(async () => {
    if (probePending.current) return
    probePending.current = true
    // Invalidate any read started before the manual benchmark.
    monitorRevision.current++
    monitorPending.current = false
    setProbingLatency(true)
    setFeedback(null)
    setError(null)
    try {
      const res = await apiRequest<{
        samples: InferenceLatencySample[]
        report: InferenceLatencyMonitorResponse
      }>('/api/inference/latency-monitor/probe', {
        method: 'POST',
        body: {},
      })
      if (hasMonitorData(res.report)) setMonitor(res.report)
      const successful = res.samples.filter(sample => sample.status === 'ok')
      if (!res.samples.length) {
        setFeedback(__t('inference.noProbeTargets'))
      } else if (successful.length === 0) {
        setError(__t('nie-udalo-sie-uruchomic-sondy-sqml2x'))
      } else {
        const avgTok = (successful.reduce((sum, s) => sum + s.tokensPerSec, 0) / successful.length).toFixed(1)
        setFeedback(__t('sonda-benchmarkowa-zakonczona-zmierzono-0-iy8dyz', { 0: successful.length, 1: avgTok }))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-sondy-sqml2x'))
    } finally {
      probePending.current = false
      setProbingLatency(false)
    }
  }, [])

  useEffect(() => {
    if (!autoMonitorEnabled) return
    const timer = window.setInterval(() => {
      if (!document.hidden && !monitorPending.current) void refreshMonitor()
    }, 5000)
    return () => window.clearInterval(timer)
  }, [autoMonitorEnabled, refreshMonitor])

  const externalPresets = useMemo(
    () => (data?.presets ?? []).filter((p) => p.apiFormat !== 'gemini'),
    [data?.presets],
  )

  const selectedPlayProvider = useMemo(
    () => data?.providers.find((p) => p.id === playProviderId) ?? null,
    [data?.providers, playProviderId],
  )

  const visibleEndpoints = useMemo(
    () => (monitor?.endpoints ?? []).filter((ep) => !hiddenEndpoints[ep.endpointKey]),
    [monitor?.endpoints, hiddenEndpoints],
  )

  const fastestEndpoint = useMemo(() => {
    const eps = (monitor?.endpoints ?? []).filter(ep => ep.enabled && ep.configured && ep.avgTokensPerSec > 0)
    if (eps.length === 0) return null
    return [...eps].sort((a, b) => b.avgTokensPerSec - a.avgTokensPerSec)[0] ?? null
  }, [monitor?.endpoints])

  // D3 Line & Area Chart Geometry Calculation
  const d3ChartLayout = useMemo(() => {
    const width = 880
    const height = 270
    const margin = { top: 18, right: 24, bottom: 32, left: 56 }
    const innerWidth = width - margin.left - margin.right
    const innerHeight = height - margin.top - margin.bottom

    const allPoints: Array<{
      endpoint: EndpointLatencySeriesSummary
      sample: InferenceLatencySample
      date: Date
      value: number
    }> = []

    for (const ep of visibleEndpoints) {
      for (const s of ep.samples) {
        const d = new Date(s.ts)
        if (Number.isNaN(d.getTime())) continue
        const rawVal =
          chartMetric === 'tokensPerSec'
            ? s.tokensPerSec
            : chartMetric === 'latencyMs'
              ? s.latencyMs
              : s.ttftMs
        if (rawVal == null) continue
        allPoints.push({
          endpoint: ep,
          sample: s,
          date: d,
          value: Math.max(0, rawVal),
        })
      }
    }

    if (allPoints.length === 0) {
      return null
    }

    const timeExtent = d3.extent(allPoints, (p) => p.date) as [Date, Date]
    const minTime = timeExtent[0] ?? new Date(Date.now() - 60_000)
    const maxTime =
      timeExtent[1] && timeExtent[1].getTime() > minTime.getTime()
        ? timeExtent[1]
        : new Date(minTime.getTime() + 60_000)

    const maxVal = d3.max(allPoints, (p) => p.value) ?? 100
    const yUpper = maxVal <= 0 ? 100 : maxVal * 1.15

    const xScale = d3.scaleTime().domain([minTime, maxTime]).range([0, innerWidth])
    const yScale = d3.scaleLinear().domain([0, yUpper]).nice().range([innerHeight, 0])

    const lineGen = d3
      .line<{ date: Date; value: number }>()
      .x((d) => xScale(d.date))
      .y((d) => yScale(d.value))
      .curve(d3.curveMonotoneX)

    const areaGen = d3
      .area<{ date: Date; value: number }>()
      .x((d) => xScale(d.date))
      .y0(innerHeight)
      .y1((d) => yScale(d.value))
      .curve(d3.curveMonotoneX)

    const series = visibleEndpoints.map((ep, idx) => {
      const pts = allPoints.filter(point => point.endpoint === ep)
        .sort((a, b) => a.date.getTime() - b.date.getTime())

      return {
        endpoint: ep,
        isPrimary: idx === 0,
        pathD: lineGen(pts) ?? '',
        areaD: areaGen(pts) ?? '',
        points: pts.map((p) => ({
          ...p,
          cx: xScale(p.date),
          cy: yScale(p.value),
        })),
      }
    })

    const yTicks = yScale.ticks(5).map((val) => ({
      value: val,
      y: yScale(val),
    }))

    const xTicks = xScale.ticks(6).map((date) => ({
      date,
      x: xScale(date),
      label: date.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    }))

    return {
      width,
      height,
      margin,
      innerWidth,
      innerHeight,
      yTicks,
      xTicks,
      series,
    }
  }, [visibleEndpoints, chartMetric])

  function toggleEndpointVisibility(endpointKey: string) {
    setHiddenEndpoints((prev) => ({
      ...prev,
      [endpointKey]: !prev[endpointKey],
    }))
  }

  function openPresetForm(preset: InferenceProviderPreset) {
    setEditingId(null)
    setPresetId(preset.presetId)
    setName(preset.name)
    setApiFormat(preset.apiFormat === 'anthropic' ? 'anthropic' : 'openai-compatible')
    setBaseUrl(preset.baseUrl)
    setDefaultModel(preset.defaultModel)
    setModelsText(Array.isArray(preset.suggestedModels) ? preset.suggestedModels.join(', ') : '')
    setSecretName(preset.defaultSecretName)
    setApiKeyInput('')
    setEnvVarName(preset.defaultEnvVar)
    setRefererHeader('')
    setTitleHeader(preset.presetId === 'openrouter' ? 'MCP-AIO' : '')
    setSetAsDefault(true)
    setShowForm(true)
    requestAnimationFrame(() => document.getElementById('inf-apikey')?.focus())
    setError(null)
    setFeedback(null)
  }

  function openEditForm(provider: InferenceProviderView) {
    setEditingId(provider.id)
    setPresetId(provider.presetId)
    setName(provider.name)
    setApiFormat(provider.apiFormat === 'anthropic' ? 'anthropic' : 'openai-compatible')
    setBaseUrl(provider.baseUrl)
    setDefaultModel(provider.defaultModel)
    setModelsText(Array.isArray(provider.models) ? provider.models.join(', ') : '')
    setSecretName(provider.secretName ?? '')
    setApiKeyInput('')
    setEnvVarName(provider.envVarName ?? '')
    setRefererHeader(provider.extraHeaders['HTTP-Referer'] ?? '')
    setTitleHeader(provider.extraHeaders['X-Title'] ?? '')
    setSetAsDefault(provider.isDefault)
    setShowForm(true)
    requestAnimationFrame(() => document.getElementById('inf-apikey')?.focus())
    setError(null)
    setFeedback(null)
  }

  async function handleSaveProvider(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    setFeedback(null)
    try {
      const models = modelsText
        .split(/[\n,]/)
        .map((m) => m.trim())
        .filter(Boolean)
      const extraHeaders: Record<string, string> = {}
      if (refererHeader.trim()) extraHeaders['HTTP-Referer'] = refererHeader.trim()
      if (titleHeader.trim()) extraHeaders['X-Title'] = titleHeader.trim()

      if (editingId) {
        const res = await apiRequest<{ provider: InferenceProviderView }>(
          `/api/inference/providers/${encodeURIComponent(editingId)}`,
          {
            method: 'PATCH',
            body: {
              name: name.trim(),
              baseUrl: baseUrl.trim(),
              defaultModel: defaultModel.trim(),
              models,
              secretName: secretName.trim() || null,
              ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
              envVarName: envVarName.trim() || null,
              extraHeaders,
            },
          },
        )
        if (setAsDefault && !res.provider.isDefault) {
          await apiRequest(`/api/inference/providers/${encodeURIComponent(res.provider.id)}/default`, {
            method: 'POST',
          })
        }
        if (setAsDefault) setPlayProviderId(res.provider.id)
        if (setAsDefault || playProviderId === res.provider.id) setPlayModel('')
        setFeedback(__t('zaktualizowano-dostawce-0-zijiig', { 0: res.provider.name }))
      } else {
        const res = await apiRequest<{ provider: InferenceProviderView }>('/api/inference/providers', {
          method: 'POST',
          body: {
            presetId,
            name: name.trim(),
            apiFormat,
            baseUrl: baseUrl.trim(),
            defaultModel: defaultModel.trim(),
            models,
            secretName: secretName.trim() || null,
            ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
            envVarName: envVarName.trim() || null,
            extraHeaders,
            enabled: true,
            setAsDefault,
          },
        })
        setFeedback(
          apiKeyInput.trim()
            ? __t('dodano-dostawce-0-1-klucz-04i3op', { 0: res.provider.name, 1: res.provider.defaultModel })
            : __t('r130.providerAdded', { name: res.provider.name, model: res.provider.defaultModel }),
        )
        setPlayProviderId(res.provider.id)
        setPlayModel('')
      }
      setApiKeyInput('')
      setShowForm(false)
      setEditingId(null)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-dostawcy-3kdx22'))
    } finally {
      setSaving(false)
    }
  }

  async function handleSetDefault(id: string) {
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ provider: InferenceProviderView }>(
        `/api/inference/providers/${encodeURIComponent(id)}/default`,
        { method: 'POST' },
      )
      setPlayProviderId(id)
      setPlayModel('')
      setFeedback(__t('ustawiono-0-jako-domyslnego-dostawce-30kddk', { 0: res.provider.name }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zmienic-domyslnego-1ua8en'))
    }
  }

  async function handleUpdateBuiltinModel(provider: InferenceProviderView, nextModel: string) {
    setError(null)
    try {
      await apiRequest(`/api/inference/providers/${encodeURIComponent(provider.id)}`, {
        method: 'PATCH',
        body: { defaultModel: nextModel },
      })
      setFeedback(__t('zmieniono-domyslny-model-dla-0-4kbxzw', { 0: provider.name, 1: nextModel }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaktualizowac-modelu-rzbe5g'))
    }
  }

  async function handleToggleEnabled(provider: InferenceProviderView) {
    setError(null)
    try {
      await apiRequest(`/api/inference/providers/${encodeURIComponent(provider.id)}`, {
        method: 'PATCH',
        body: { enabled: !provider.enabled },
      })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zmienic-statusu-134qqt'))
    }
  }

  async function handleTestProvider(id: string) {
    setTestingId(id)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ result: InferenceTestResult }>(
        `/api/inference/providers/${encodeURIComponent(id)}/test`,
        { method: 'POST' },
      )
      setLastTestResult(res.result)
      if (res.result.ok) {
        setFeedback(
          __t('polaczenie-z-0-1-dziala-yqh92p', { 0: res.result.providerName, 1: res.result.model, 2: res.result.latencyMs, 3: res.result.replyExcerpt ?? 'OK' }),
        )
      } else {
        setError(__t('test-polaczenia-z-0-nie-t48bw1', { 0: res.result.providerName, 1: res.result.error ?? __t('nieznany-blad-iuf1dk') }))
      }
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-testu-polaczenia-i3ny59'))
    } finally {
      setTestingId(null)
    }
  }

  async function handleFetchModels(id: string) {
    setFetchingModelsId(id)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ models: string[]; liveFetched: boolean; note: string | null }>(
        `/api/inference/providers/${encodeURIComponent(id)}/models`,
      )
      setFeedback(res.note || __t('zsynchronizowano-0-modeli-v818cw', { 0: res.models.length }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-listy-ijo1sb'))
    } finally {
      setFetchingModelsId(null)
    }
  }

  async function handleDeleteProvider(provider: InferenceProviderView) {
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/inference/providers/${encodeURIComponent(provider.id)}`, { method: 'DELETE' })
      if (playProviderId === provider.id) setPlayModel('')
      setFeedback(__t('usunieto-konfiguracje-dostawcy-0-mfq3v1', { 0: provider.name }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-dostawcy-uqjc72'))
    }
  }

  async function handleRunPlayground(e: FormEvent) {
    e.preventDefault()
    if (!playPrompt.trim()) return
    setPlayRunning(true)
    setError(null)
    try {
      const res = await apiRequest<{
        providerName: string
        model: string
        durationMs: number
        usageTokens: number
        text: string
      }>('/api/inference/complete', {
        method: 'POST',
        body: {
          providerId: playProviderId || null,
          model: playModel.trim() || null,
          prompt: playPrompt.trim(),
        },
      })
      setPlayOutput(res)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-wywolania-modelu-ai-o9arhj'))
    } finally {
      setPlayRunning(false)
    }
  }

  const metricUnit = chartMetric === 'tokensPerSec' ? 'tok/s' : 'ms'
  const metricLabel =
    chartMetric === 'tokensPerSec'
      ? __t('przepustowosc-generowania-tokeny-sek-vk6tb4')
      : chartMetric === 'latencyMs'
        ? __t('calkowita-latencja-odpowiedzi-ms-g92gxf')
        : 'Time-To-First-Token / TTFT (ms)'

  return (
    <div className="space-y-6">
      {/* Header & Quick Add Bar */}
      <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Cpu className="w-4 h-4 text-accent" />
              {__t('router-api-inferencji-ai-monitor-3vgp3x')}{' '}</h2>
            <p className="text-xs text-ink max-w-2xl">
              {__t('podpinaj-dowolne-api-modeli-jezykowych-ag7aqh')}{' '}<code className="font-mono">tok/s</code> {__t('oraz-latencje-1wvhcj')}{' '}<code className="font-mono">p50/p95</code>.
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> {__t('odswiez-rx68qi')}{' '}</button>
            <button
              type="button"
              onClick={() => {
                // R180: the add form opens even when the provider list failed to
                // load, so an operator can always enter a provider by hand.
                const preset = externalPresets[0]
                if (preset) openPresetForm(preset)
                else {
                  setEditingId(null)
                  setShowForm(true)
                  setError(null)
                  setFeedback(null)
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> {__t('dodaj-dostawce-ai-foa3n3')}{' '}</button>
            <button
              type="button"
              onClick={() => onNavigate('access')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" /> {__t('skarbiec-sekretow-bv402p')}{' '}</button>
          </div>
        </div>

        {/* Preset Quick-Add Grid */}
        <div className="space-y-2 pt-2 border-t border-line">
          <p className="text-xs font-medium text-ink">
            {__t('szybkie-podpiecie-dostawcy-kliknij-szablon-h0v078')}</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2">
            {externalPresets.map((preset) => (
              <button
                key={preset.presetId}
                type="button"
                onClick={() => openPresetForm(preset)}
                className="px-3 py-2 text-left rounded-md border border-line bg-raised hover:border-accent transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold truncate" title={preset.name}>{preset.name}</span>
                  <Plus className="w-3.5 h-3.5 text-accent shrink-0" />
                </div>
                <span className="text-xs font-mono text-muted-ink truncate block mt-0.5" title={preset.defaultModel}>
                  {preset.defaultModel}
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {error && !showForm && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => { setError(null); void loadData() }}
        />
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink flex items-center justify-between gap-4">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {/* Real-Time D3.js Latency & Token-per-Second Monitor Dashboard */}
      {monitor && !showForm && (
        <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Gauge className="w-4 h-4 text-accent" />
                <h3 className="text-sm font-semibold">
                  {__t('monitor-latencji-i-przepustowosci-w-fqkp8k')}</h3>
                {autoMonitorEnabled && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-mono rounded bg-ok/15 text-ink">
                    <Radio className="w-3 h-3 animate-pulse" /> {__t('na-zywo-5-s-604xas')}{' '}</span>
                )}
              </div>
              <p className="text-xs text-ink">
                {__t('porownanie-wydajnosci-h7q9tw')}{' '}<span className="font-mono">{__t('tokeny-sekunde-tok-s-1zfhyg')}</span>{__t('czasu-pierwszego-tokenu-n031zk')}<span className="font-mono">TTFT</span>{__t('oraz-calkowitego-opoznienia-odpowiedzi-dla-o7yivr')}{' '}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md border border-line overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setChartMetric('tokensPerSec')}
                  className={`px-2.5 py-1.5 font-medium cursor-pointer ${
                    chartMetric === 'tokensPerSec'
                      ? 'bg-accent text-on-accent'
                      : 'bg-raised text-ink hover:bg-raised'
                  }`}
                >
                  {__t('przepustowosc-tok-s-p4jh2s')}</button>
                <button
                  type="button"
                  onClick={() => setChartMetric('latencyMs')}
                  className={`px-2.5 py-1.5 font-medium border-l border-line cursor-pointer ${
                    chartMetric === 'latencyMs'
                      ? 'bg-accent text-on-accent'
                      : 'bg-raised text-ink hover:bg-raised'
                  }`}
                >
                  {__t('latencja-e2e-ms-74k70o')}</button>
                <button
                  type="button"
                  onClick={() => setChartMetric('ttftMs')}
                  className={`px-2.5 py-1.5 font-medium border-l border-line cursor-pointer ${
                    chartMetric === 'ttftMs'
                      ? 'bg-accent text-on-accent'
                      : 'bg-raised text-ink hover:bg-raised'
                  }`}
                >
                  {__t('ttft-ms-73b99m')}</button>
              </div>

              <button
                type="button"
                disabled={probingLatency}
                onClick={() => void handleRunLatencyProbe()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                {probingLatency ? __t('sondowanie-shu3oc') : __t('sonda-benchmarkowa-wxkca8')}
              </button>

              <button
                type="button"
                onClick={() => setAutoMonitorEnabled((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                  autoMonitorEnabled
                    ? 'border-ok bg-ok/10 text-ok'
                    : 'border-line hover:bg-raised'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                {autoMonitorEnabled ? __t('auto-monitor-wl-vjk193') : __t('auto-monitor-5-s-lnt9bk')}
              </button>
            </div>
          </div>

          <p className="text-xs text-muted-ink">{__t('inference.probeCost')}</p>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">
                {__t('srednia-przepustowosc-wszystkie-endpointy-6ioa12')}</span>
              <span className="text-lg font-bold font-mono tabular-nums text-accent">
                {monitor.totals.totalSamples ? `${monitor.totals.overallAvgTokensPerSec.toFixed(1)} tok/s` : '—'}
              </span>
              <span className="text-xs font-mono text-muted-ink block">
                {__t('szczyt-9wjr0a')}{' '}{monitor.totals.totalSamples ? `${monitor.totals.overallPeakTokensPerSec.toFixed(1)} tok/s` : '—'}
              </span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">
                {__t('najszybszy-endpoint-modelu-em0vnr')}</span>
              <span className="text-sm font-semibold font-mono truncate block" title={fastestEndpoint ? `${fastestEndpoint.providerName} (${fastestEndpoint.model})` : '—'}>
                {fastestEndpoint ? `${fastestEndpoint.providerName} (${fastestEndpoint.model})` : '—'}
              </span>
              <span className="text-xs font-mono text-ok block">
                {fastestEndpoint ? __t('0-tok-s-sr-i0j2vp', { 0: fastestEndpoint.avgTokensPerSec.toFixed(1) }) : '—'}
              </span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">
                {__t('latencja-odpowiedzi-p50-p95-seynex')}</span>
              <span className="text-lg font-bold font-mono tabular-nums">
                {monitor.totals.totalSamples ? `${monitor.totals.overallP50LatencyMs} ms` : '—'}
              </span>
              <span className="text-xs font-mono text-muted-ink block">
                p95: {monitor.totals.totalSamples ? `${monitor.totals.overallP95LatencyMs} ms` : '—'}
              </span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">
                {__t('skutecznosc-i-probki-telemetryczne-a92eu2')}</span>
              <span className="text-lg font-bold font-mono tabular-nums text-ok">
                {monitor.totals.totalSamples ? `${monitor.totals.overallSuccessRatePct}%` : '—'}
              </span>
              <span className="text-xs font-mono text-muted-ink block">
                {monitor.totals.totalSamples} {__t('pomiarow-csow4i')}{' '}{monitor.totals.endpointsCount} {__t('modeli-8g3scp')}{' '}</span>
            </div>
          </div>

          {/* Endpoint Filter Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              {monitor.endpoints.map((ep) => {
                const hidden = Boolean(hiddenEndpoints[ep.endpointKey])
                const latestSample = ep.samples[ep.samples.length - 1]
                const latestTok = latestSample?.tokensPerSec ?? ep.avgTokensPerSec
                return (
                  <button
                    key={ep.endpointKey}
                    type="button"
                    onClick={() => toggleEndpointVisibility(ep.endpointKey)}
                    className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-md text-xs font-mono border transition-opacity cursor-pointer ${
                      hidden
                        ? 'opacity-40 border-line bg-raised'
                        : 'border-line bg-raised'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: ep.color }}
                    />
                    <span className="font-semibold">{ep.providerName}</span>
                    <span className="text-muted-ink">({ep.model})</span>
                    <span className="font-semibold text-accent">
                      {latestTok.toFixed(1)} tok/s
                    </span>
                  </button>
                )
              })}
            </div>
            <span className="text-xs font-mono text-muted-ink">
              {__t('os-y-9lmn3m')}{' '}{metricLabel}
            </span>
          </div>

          {/* D3.js Multi-Series Line Chart SVG */}
          <div className="rounded-lg border border-line bg-raised/70 p-3">
            {d3ChartLayout ? (
              <div className="space-y-2">
                <svg
                  viewBox={`0 0 ${d3ChartLayout.width} ${d3ChartLayout.height}`}
                  className="w-full h-64 overflow-visible select-none"
                  role="img"
                  aria-label={__t('wykres-d3-wydajnosci-modeli-ai-w56qlk', { 0: metricLabel })}
                >
                  <g transform={`translate(${d3ChartLayout.margin.left}, ${d3ChartLayout.margin.top})`}>
                    {/* Horizontal Y gridlines & labels */}
                    {d3ChartLayout.yTicks.map((tick) => (
                      <g key={tick.value} transform={`translate(0, ${tick.y})`}>
                        <line
                          x1={0}
                          x2={d3ChartLayout.innerWidth}
                          y1={0}
                          y2={0}
                          stroke="currentColor"
                          className="text-ink"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={-8}
                          y={4}
                          textAnchor="end"
                          className="fill-muted-ink text-micro font-mono"
                        >
                          {Math.round(tick.value)} {metricUnit}
                        </text>
                      </g>
                    ))}

                    {/* Vertical X time ticks */}
                    {d3ChartLayout.xTicks.map((tick, idx) => (
                      <g key={idx} transform={`translate(${tick.x}, ${d3ChartLayout.innerHeight})`}>
                        <line
                          x1={0}
                          x2={0}
                          y1={0}
                          y2={5}
                          stroke="currentColor"
                          className="text-ink"
                        />
                        <text
                          x={0}
                          y={18}
                          textAnchor="middle"
                          className="fill-muted-ink text-micro font-mono"
                        >
                          {tick.label}
                        </text>
                      </g>
                    ))}

                    {/* Subtle area fill for fastest/primary endpoint */}
                    {d3ChartLayout.series.map((s) =>
                      s.isPrimary ? (
                        <path
                          key={`area-${s.endpoint.endpointKey}`}
                          d={s.areaD}
                          fill={s.endpoint.color}
                          fillOpacity={0.08}
                        />
                      ) : null,
                    )}

                    {/* D3 Line Paths */}
                    {d3ChartLayout.series.map((s) => (
                      <path
                        key={`line-${s.endpoint.endpointKey}`}
                        d={s.pathD}
                        fill="none"
                        stroke={s.endpoint.color}
                        strokeWidth={s.isPrimary ? 2.5 : 1.9}
                      />
                    ))}

                    {/* Interactive Sample Data Points */}
                    {d3ChartLayout.series.map((s) =>
                      s.points.map((pt) => {
                        const isHovered = hoveredSample?.sample.id === pt.sample.id
                        return (
                          <circle
                            key={pt.sample.id}
                            cx={pt.cx}
                            cy={pt.cy}
                            r={isHovered ? 5.5 : 3.4}
                            style={{ fill: pt.sample.status === 'error' ? 'var(--chart-5)' : s.endpoint.color, stroke: 'var(--bg)' }}
                            strokeWidth={1.5}
                            className="cursor-pointer transition-transform"
                            onMouseEnter={() =>
                              setHoveredSample({
                                endpoint: s.endpoint,
                                sample: pt.sample,
                              })
                            }
                          >
                            <title>
                              {`${s.endpoint.providerName} (${s.endpoint.model}) — ${pt.sample.tokensPerSec} tok/s | ${pt.sample.latencyMs} ms | TTFT ${formatTtft(pt.sample.ttftMs)}`}
                            </title>
                          </circle>
                        )
                      }),
                    )}
                  </g>
                </svg>

                {/* Hover Inspector Strip */}
                <div className="px-3 py-2 rounded bg-surface border border-line flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  {hoveredSample ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: hoveredSample.endpoint.color }}
                        />
                        <span className="font-semibold">
                          {hoveredSample.endpoint.providerName} ({hoveredSample.endpoint.model})
                        </span>
                        <span className="text-muted-ink">·</span>
                        <span className="text-accent font-semibold">
                          {hoveredSample.sample.tokensPerSec.toFixed(1)} tok/s
                        </span>
                        <span className="text-muted-ink">·</span>
                        <span>{__t('latencja-vtg3y3')}{' '}{hoveredSample.sample.latencyMs} ms</span>
                        <span className="text-muted-ink">·</span>
                        <span>TTFT: {formatTtft(hoveredSample.sample.ttftMs)}</span>
                        <span className="text-muted-ink">·</span>
                        <span>
                          {__t('tokeny-i0bp01')}{' '}{hoveredSample.sample.promptTokens} in / {hoveredSample.sample.completionTokens} out
                        </span>
                      </div>
                      <span className="text-muted-ink">
                        {formatTimestamp(hoveredSample.sample.ts)} · {hoveredSample.sample.source}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-ink">
                      {__t('najedz-kursorem-na-punkt-pomiarowy-ud8euf')}</span>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-ink py-8 text-center">
                {chartMetric === 'ttftMs' ? `TTFT — ${__t('callHealth.noData')}` : __t('brak-widocznych-serii-na-wykresie-2setvo')}</p>
            )}
          </div>

          {/* Per-Endpoint Telemetry Comparison Table */}
          <div tabIndex={0} className="overflow-x-auto border border-line rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-line bg-raised text-xs font-mono text-muted-ink">
                  <th className="py-2.5 px-3">{__t('endpoint-modelu-lpn8vw')}</th>
                  <th className="py-2.5 px-3 text-right">{__t('aktualnie-tok-s-rsy6hi')}</th>
                  <th className="py-2.5 px-3 text-right">{__t('srednio-p95-tok-s-8uqjmy')}</th>
                  <th className="py-2.5 px-3 text-right">{__t('latencja-p50-p95-uiq7kd')}</th>
                  <th className="py-2.5 px-3 text-right">{__t('sr-ttft-hcp4ft')}</th>
                  <th className="py-2.5 px-3 text-right">{__t('skutecznosc-4xhu35')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono">
                {monitor.endpoints.map((ep) => {
                  const latestSample = ep.samples[ep.samples.length - 1]
                  const latestTok = latestSample?.tokensPerSec ?? ep.avgTokensPerSec
                  return (
                    <tr key={ep.endpointKey} className="hover:bg-raised/80">
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: ep.color }}
                          />
                          <span className="font-sans font-semibold text-ink">
                            {ep.providerName}
                          </span>
                          <span className="text-muted-ink">{ep.model}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-accent tabular-nums">
                        {latestTok.toFixed(1)} tok/s
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {ep.avgTokensPerSec.toFixed(1)} / {ep.p95TokensPerSec.toFixed(1)} tok/s
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {ep.p50LatencyMs} ms / {ep.p95LatencyMs} ms
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-muted-ink">
                        {formatTtft(ep.avgTtftMs)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <span className={ep.successRatePct >= 95 ? 'text-ok' : 'text-warn'}>
                          {ep.successRatePct}% ({ep.samplesCount} {__t('probek-5an2xt')}</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Add / Edit External Provider Form */}
      {showForm && (
        <form
          onSubmit={handleSaveProvider}
          className="bg-surface border border-accent rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              {editingId ? __t('edycja-dostawcy-0-4m4q13', { 0: name }) : __t('podlacz-nowe-api-inferencji-0-f76m1o', { 0: name })}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false)
                setEditingId(null)
              }}
              className="text-xs text-muted-ink hover:text-ink cursor-pointer"
            >
              {__t('zamknij-0pdbt5')}</button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="inf-name" className="block text-xs font-medium mb-1">
                {__t('nazwa-wyswietlana-toehsw')}</label>
              <input aria-label={__t('nazwa-wyswietlana-toehsw')}
                id="inf-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              />
            </div>

            <div>
              <label htmlFor="inf-format" className="block text-xs font-medium mb-1">
                {__t('protokol-api-dprepb')}</label>
              <select aria-label={__t('protokol-api-dprepb')}
                id="inf-format"
                value={apiFormat}
                disabled={Boolean(editingId)}
                onChange={(e) => setApiFormat(e.target.value as 'openai-compatible' | 'anthropic')}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line disabled:grayscale disabled:cursor-not-allowed"
              >
                <option value="openai-compatible">openai-compatible (/chat/completions)</option>
                <option value="anthropic">anthropic (/v1/messages)</option>
              </select>
            </div>

            <div>
              <label htmlFor="inf-model" className="block text-xs font-medium mb-1">
                {__t('domyslny-model-id-modelu-z-h7ulwx')}</label>
              <input aria-label={__t('domyslny-model-id-modelu-z-h7ulwx')}
                id="inf-model"
                type="text"
                required
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                placeholder={__t('r130.example', { example: 'Hermes-4-70B, mistral-large-latest, anthropic/claude-sonnet-4' })}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="inf-url" className="block text-xs font-medium mb-1">
                {__t('bazowy-adres-url-https-uurcx3')}</label>
              <input aria-label={__t('bazowy-adres-url-https-uurcx3')}
                id="inf-url"
                type="url"
                required
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://openrouter.ai/api/v1"
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>

            <div>
              <label htmlFor="inf-models" className="block text-xs font-medium mb-1">
                {__t('lista-modeli-do-szybkiego-wyboru-ngi4o9')}</label>
              <input aria-label={__t('lista-modeli-do-szybkiego-wyboru-ngi4o9')}
                id="inf-models"
                type="text"
                value={modelsText}
                onChange={(e) => setModelsText(e.target.value)}
                placeholder="Hermes-4-70B, Hermes-4-405B"
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-line">
            <div>
              <label htmlFor="inf-secret-name" className="block text-xs font-medium mb-1">
                {__t('nazwa-sekretu-w-skarbcu-aes-r8ptfn')}</label>
              <input aria-label={__t('nazwa-sekretu-w-skarbcu-aes-r8ptfn')}
                id="inf-secret-name"
                type="text"
                list="vault-secret-options"
                value={secretName}
                onChange={(e) => setSecretName(e.target.value)}
                placeholder={__t('r130.example', { example: 'openrouter-api-key' })}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
              <datalist id="vault-secret-options">
                {(data?.availableSecrets ?? []).map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="inf-apikey" className="block text-xs font-medium mb-1">
                {__t('klucz-api-do-zapisania-w-xewbya')}</label>
              <input aria-label={__t('klucz-api-do-zapisania-w-xewbya')}
                id="inf-apikey"
                type="password"
                autoComplete="off"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={editingId ? __t('zostaw-puste-aby-zachowac-obecny-tez7yz') : __t('wklej-klucz-zostanie-zaszyfrowany-uefog0')}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>

            <div>
              <label htmlFor="inf-env" className="block text-xs font-medium mb-1">
                {__t('lub-zmienna-env-serwera-fallback-7x1amr')}</label>
              <input aria-label={__t('lub-zmienna-env-serwera-fallback-7x1amr')}
                id="inf-env"
                type="text"
                value={envVarName}
                onChange={(e) => setEnvVarName(e.target.value.toUpperCase())}
                placeholder={__t('r130.example', { example: 'OPENROUTER_API_KEY' })}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="inf-referer" className="block text-xs font-medium mb-1">
                {__t('opcjonalny-naglowek-http-referer-np-wl1hm3')}</label>
              <input aria-label={__t('opcjonalny-naglowek-http-referer-np-wl1hm3')}
                id="inf-referer"
                type="text"
                value={refererHeader}
                onChange={(e) => setRefererHeader(e.target.value)}
                placeholder={__t('r130.exampleDomain')}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>
            <div>
              <label htmlFor="inf-title" className="block text-xs font-medium mb-1">
                {__t('opcjonalny-naglowek-x-title-2c4r3z')}</label>
              <input aria-label={__t('opcjonalny-naglowek-x-title-2c4r3z')}
                id="inf-title"
                type="text"
                value={titleHeader}
                onChange={(e) => setTitleHeader(e.target.value)}
                placeholder="MCP-AIO"
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={setAsDefault}
                onChange={(e) => setSetAsDefault(e.target.checked)}
                className="rounded border-line"
              />
              <span>{__t('ustaw-jako-domyslnego-dostawce-ai-0jbs7l')}</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false)
                  setEditingId(null)
                }}
                className="px-4 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
              >
                {__t('anuluj-kr93jw')}</button>
              {error && <span role="alert" className="text-xs text-danger">{error}</span>}
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
              >
                {saving ? __t('zapisywanie-ara9b5') : editingId ? __t('zapisz-zmiany-pgkr68') : __t('dodaj-dostawce-ai-foa3n3')}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Main Grid: Configured Providers + Live Multi-Model Test Playground */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-surface border border-line rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              {__t('skonfigurowani-dostawcy-inferencji-7gzdmm')}{data?.providers.length ?? '—'})
            </h3>
            <span className="text-xs font-mono text-muted-ink">
              MCP: ai_provider_list · ai_complete
            </span>
          </div>

          {loading ? (
            <div className="p-5 space-y-3">
              {[1, 2].map((n) => (
                <div key={n} className="h-20 rounded bg-raised animate-pulse" />
              ))}
            </div>
          ) : !data && loadError ? null : (data?.providers ?? []).length === 0 ? (
            <div className="p-4">
              <ListState
                kind="empty"
                message={__t('r352.empty.none')}
                actionLabel={__t('r352.action.refresh')}
                onAction={() => void loadData()}
              />
            </div>
          ) : (
            <div className="divide-y divide-line">
              {(data?.providers ?? []).map((p) => (
                <div key={p.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{p.name}</span>
                        {p.isDefault && (
                          <span className="text-xs font-mono font-semibold text-accent">
                            {__t('domyslny-ss3xgt')}</span>
                        )}
                        {!p.enabled && (
                          <span className="text-xs font-mono text-muted-ink">{__t('wylaczony-i6lkih')}</span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-muted-ink break-all">
                        {p.apiFormat} · {p.baseUrl}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span className={p.configured ? 'text-ok font-medium' : 'text-warn font-medium'}>
                          {p.configured
                            ? p.credentialSource === 'secret_store'
                              ? __t('klucz-gotowy-skarbiec-0-g14g5g', { 0: p.secretName })
                              : __t('klucz-gotowy-env-0-w1idll', { 0: p.envVarName })
                            : p.builtin
                              ? __t('brak-klucza-serwera-settings-secrets-iducbn')
                              : __t('brak-klucza-0-3byqv8', { 0: p.secretName || p.envVarName || 'nieprzypisany' })}
                        </span>
                        <span className="text-muted-ink">·</span>
                        <span className="font-mono text-ink">
                          {__t('model-frds1s')}{' '}{p.defaultModel}
                        </span>
                        <span className="text-muted-ink">·</span>
                        <span className="font-mono text-muted-ink">{p.models.length} {__t('modeli-8g3scp')}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {!p.isDefault && p.enabled && (
                        <button
                          type="button"
                          onClick={() => void handleSetDefault(p.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-line hover:bg-raised cursor-pointer"
                        >
                          <Star className="w-3.5 h-3.5" /> {__t('domyslny-atred8')}{' '}</button>
                      )}
                      <button
                        type="button"
                        disabled={testingId === p.id || !p.configured}
                        onClick={() => void handleTestProvider(p.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        {testingId === p.id ? __t('test-c6soih') : __t('testuj-b6hlji')}
                      </button>
                      {p.apiFormat === 'openai-compatible' && (
                        <button
                          type="button"
                          disabled={fetchingModelsId === p.id || !p.configured}
                          onClick={() => void handleFetchModels(p.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <RefreshCw className={`w-3 h-3 ${fetchingModelsId === p.id ? 'animate-spin' : ''}`} />
                          {__t('modele-6lqw5p')}{' '}</button>
                      )}
                      {!p.builtin && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditForm(p)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border border-line hover:bg-raised cursor-pointer"
                            title={__t('edytuj-konfiguracje-j7ru32')}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleEnabled(p)}
                            className="px-2 py-1 text-xs rounded-md border border-line hover:bg-raised cursor-pointer"
                          >
                            {p.enabled ? __t('wylacz-tcpl7l') : __t('wlacz-5by6k6')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteProvider(p)}
                            className="p-1.5 text-xs rounded-md border border-danger-soft text-ink hover:bg-danger-soft cursor-pointer"
                            title={__t('usun-dostawce-hgxgsq')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Built-in Gemini model selector (no API key input — managed strictly via server env) */}
                  {p.builtin && (
                    <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
                      <span className="text-muted-ink">{__t('domyslny-model-gemini-lxqm76')}</span>
                      <select
                        aria-label={__t('domyslny-model-gemini-m7d5v0')}
                        value={p.defaultModel}
                        onChange={(e) => void handleUpdateBuiltinModel(p, e.target.value)}
                        className="px-2.5 py-1 text-xs font-mono rounded-md bg-raised border border-line"
                      >
                        {p.models.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {p.lastTestedAt && (
                    <div className="flex items-center gap-1.5 text-xs font-mono text-muted-ink">
                      {p.lastTestOk ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-ok shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-danger shrink-0" />
                      )}
                      <span className="truncate">
                        {__t('ostatni-test-bv2ybf')}{formatTimestamp(p.lastTestedAt)}):{' '}
                        {p.lastTestOk ? 'OK' : p.lastTestError ?? __t('blad-nm8izw')}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Interactive Inference Test Console */}
        <section className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold">{__t('szybki-test-modelu-serwerowy-proxy-b3lz7o')}</h3>
            <p className="text-xs text-muted-ink">
              {__t('wyslij-testowe-zapytanie-przez-wybrany-nbjfb4')}</p>
          </div>

          <form onSubmit={handleRunPlayground} className="space-y-3">
            <div>
              <label htmlFor="play-provider" className="block text-xs font-medium mb-1">
                {__t('dostawca-ai-ubck5f')}</label>
              <select aria-label={__t('dostawca-ai-ubck5f')}
                id="play-provider"
                value={playProviderId}
                onChange={(e) => {
                  setPlayProviderId(e.target.value)
                  setPlayModel('')
                }}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              >
                {(data?.providers ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.configured ? p.defaultModel : __t('brak-klucza-521zy9')})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="play-model" className="block text-xs font-medium mb-1">
                {__t('nadpisanie-modelu-opcjonalnie-rbs4gm')}</label>
              <input aria-label={__t('nadpisanie-modelu-opcjonalnie-rbs4gm')}
                id="play-model"
                type="text"
                list="play-model-options"
                value={playModel}
                onChange={(e) => setPlayModel(e.target.value)}
                placeholder={selectedPlayProvider?.defaultModel || __t('domyslny-model-dostawcy-d0cdll')}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
              <datalist id="play-model-options">
                {(selectedPlayProvider?.models ?? []).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="play-prompt" className="block text-xs font-medium mb-1">
                {__t('prompt-testowy-nuhmci')}</label>
              <textarea aria-label={__t('prompt-testowy-nuhmci')}
                id="play-prompt"
                rows={3}
                value={playPrompt}
                onChange={(e) => setPlayPrompt(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              />
            </div>

            <button
              type="submit"
              disabled={playRunning || !selectedPlayProvider?.configured}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-4 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {playRunning ? __t('generowanie-odpowiedzi-jh6ul1') : __t('wyslij-zapytanie-przez-router-ai-nsz82c')}
            </button>
          </form>

          {lastTestResult && !playOutput && (
            <div className="p-3 rounded-md bg-raised border border-line text-xs space-y-1 font-mono">
              <p className="font-semibold">
                {__t('wynik-testu-ub6qno')}{' '}{lastTestResult.providerName} · {lastTestResult.ok ? 'OK' : __t('blad-9tg1qs')} ({lastTestResult.latencyMs} ms)
              </p>
              {lastTestResult.replyExcerpt && <p className="text-ink">{lastTestResult.replyExcerpt}</p>}
              {lastTestResult.discoveredModelsCount !== null && (
                <p className="text-muted-ink">{__t('wykryto-modeli-z-models-56oa07')}{' '}{lastTestResult.discoveredModelsCount}</p>
              )}
            </div>
          )}

          {playOutput && (
            <div className="space-y-2 pt-2 border-t border-line">
              <p className="text-xs font-mono text-muted-ink tabular-nums">
                {playOutput.providerName} · {playOutput.model} · {playOutput.durationMs} ms · ~{playOutput.usageTokens} tok
              </p>
              <pre tabIndex={0} className="p-3.5 rounded-md bg-raised text-ink text-xs font-mono whitespace-pre-wrap break-words max-h-72 overflow-y-auto">
                {playOutput.text}
              </pre>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
