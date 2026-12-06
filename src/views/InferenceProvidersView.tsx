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
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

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

interface InferenceProvidersViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

type LatencyChartMetric = 'tokensPerSec' | 'latencyMs' | 'ttftMs'

export function InferenceProvidersView({ refreshSignal, onNavigate }: InferenceProvidersViewProps) {
  const [data, setData] = useState<InferenceProvidersResponse | null>(null)
  const [monitor, setMonitor] = useState<InferenceLatencyMonitorResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  // Real-time D3 Latency Monitor controls
  const [chartMetric, setChartMetric] = useState<LatencyChartMetric>('tokensPerSec')
  const [hiddenEndpoints, setHiddenEndpoints] = useState<Record<string, boolean>>({})
  const [hoveredSample, setHoveredSample] = useState<{
    endpoint: EndpointLatencySeriesSummary
    sample: InferenceLatencySample
  } | null>(null)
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
  const [playPrompt, setPlayPrompt] = useState('Przedstaw się jednym zdaniem i podaj nazwę modelu, na którym działasz.')
  const [playRunning, setPlayRunning] = useState(false)
  const [playOutput, setPlayOutput] = useState<{
    providerName: string
    model: string
    durationMs: number
    usageTokens: number
    text: string
  } | null>(null)

  const loadData = useCallback(async () => {
    try {
      const [res, monRes] = await Promise.all([
        apiRequest<InferenceProvidersResponse>('/api/inference/providers'),
        apiRequest<InferenceLatencyMonitorResponse>('/api/inference/latency-monitor'),
      ])
      setData(res)
      setMonitor(monRes)
      setError(null)
      setPlayProviderId((prev) => prev || res.defaultProviderId || res.providers[0]?.id || '')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać listy dostawców AI.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  const handleRunLatencyProbe = useCallback(async (silent = false) => {
    setProbingLatency(true)
    if (!silent) {
      setError(null)
    }
    try {
      const res = await apiRequest<{
        samples: InferenceLatencySample[]
        report: InferenceLatencyMonitorResponse
      }>('/api/inference/latency-monitor/probe', {
        method: 'POST',
        body: {},
      })
      setMonitor(res.report)
      if (!silent) {
        const avgTok =
          res.samples.length > 0
            ? (res.samples.reduce((sum, s) => sum + s.tokensPerSec, 0) / res.samples.length).toFixed(1)
            : '0.0'
        setFeedback(
          `Sonda benchmarkowa zakończona: zmierzono ${res.samples.length} endpoint(ów) modeli (średnio ${avgTok} tok/s).`,
        )
      }
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Nie udało się uruchomić sondy latencji.')
      }
    } finally {
      setProbingLatency(false)
    }
  }, [])

  useEffect(() => {
    if (!autoMonitorEnabled) return
    const timer = window.setInterval(() => {
      void handleRunLatencyProbe(true)
    }, 5000)
    return () => window.clearInterval(timer)
  }, [autoMonitorEnabled, handleRunLatencyProbe])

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
    const eps = monitor?.endpoints ?? []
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
      const pts = ep.samples
        .map((s) => {
          const date = new Date(s.ts)
          const value =
            chartMetric === 'tokensPerSec'
              ? s.tokensPerSec
              : chartMetric === 'latencyMs'
                ? s.latencyMs
                : s.ttftMs
          return { sample: s, date, value: Math.max(0, value) }
        })
        .filter((p) => !Number.isNaN(p.date.getTime()))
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
        setFeedback(`Zaktualizowano dostawcę "${res.provider.name}".`)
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
          `Dodano dostawcę "${res.provider.name}" (${res.provider.defaultModel}). Klucz został zaszyfrowany w Skarbcu MCP-AIO.`,
        )
        setPlayProviderId(res.provider.id)
      }
      setApiKeyInput('')
      setShowForm(false)
      setEditingId(null)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać dostawcy AI.')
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
      setFeedback(`Ustawiono "${res.provider.name}" jako domyślnego dostawcę AI dla Poligonu i Refleksji.`)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić domyślnego dostawcy.')
    }
  }

  async function handleUpdateBuiltinModel(provider: InferenceProviderView, nextModel: string) {
    setError(null)
    try {
      await apiRequest(`/api/inference/providers/${encodeURIComponent(provider.id)}`, {
        method: 'PATCH',
        body: { defaultModel: nextModel },
      })
      setFeedback(`Zmieniono domyślny model dla "${provider.name}" na ${nextModel}.`)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zaktualizować modelu.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić statusu dostawcy.')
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
          `Połączenie z ${res.result.providerName} (${res.result.model}) działa (${res.result.latencyMs} ms). Odpowiedź: "${res.result.replyExcerpt ?? 'OK'}"`,
        )
      } else {
        setError(`Test połączenia z ${res.result.providerName} nie powiódł się: ${res.result.error ?? 'nieznany błąd'}`)
      }
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd testu połączenia.')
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
      setFeedback(res.note || `Zsynchronizowano ${res.models.length} modeli.`)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać listy modeli z API dostawcy.')
    } finally {
      setFetchingModelsId(null)
    }
  }

  async function handleDeleteProvider(provider: InferenceProviderView) {
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/inference/providers/${encodeURIComponent(provider.id)}`, { method: 'DELETE' })
      setFeedback(`Usunięto konfigurację dostawcy "${provider.name}".`)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć dostawcy.')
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
      setError(err instanceof Error ? err.message : 'Błąd wywołania modelu AI.')
    } finally {
      setPlayRunning(false)
    }
  }

  const metricUnit = chartMetric === 'tokensPerSec' ? 'tok/s' : 'ms'
  const metricLabel =
    chartMetric === 'tokensPerSec'
      ? 'Przepustowość generowania (tokeny / sek)'
      : chartMetric === 'latencyMs'
        ? 'Całkowita latencja odpowiedzi (ms)'
        : 'Time-To-First-Token / TTFT (ms)'

  return (
    <div className="space-y-6">
      {/* Header & Quick Add Bar */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Cpu className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Router API Inferencji AI &amp; Monitor Przepustowości (D3.js)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              Podpinaj dowolne API modeli językowych: OpenRouter, Nous Research, UnoRouter, Mistral AI, Anthropic, OpenAI, Groq, DeepSeek, Together AI, xAI lub własny endpoint OpenAI-compatible i monitoruj w czasie rzeczywistym wydajność <code className="font-mono">tok/s</code> oraz latencję <code className="font-mono">p50/p95</code>.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Odśwież
            </button>
            <button
              type="button"
              onClick={() => onNavigate('access')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" /> Skarbiec sekretów
            </button>
          </div>
        </div>

        {/* Preset Quick-Add Grid */}
        <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
            Szybkie podpięcie dostawcy (kliknij szablon, aby skonfigurować):
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2">
            {externalPresets.map((preset) => (
              <button
                key={preset.presetId}
                type="button"
                onClick={() => openPresetForm(preset)}
                className="px-3 py-2 text-left rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] hover:border-blue-500 dark:hover:border-blue-500 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold truncate">{preset.name}</span>
                  <Plus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                </div>
                <span className="text-[11px] font-mono text-slate-500 truncate block mt-0.5">
                  {preset.defaultModel}
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-4">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-4">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {/* Real-Time D3.js Latency & Token-per-Second Monitor Dashboard */}
      {monitor && (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Gauge className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h3 className="text-sm font-semibold">
                  Monitor Latencji i Przepustowości w Czasie Rzeczywistym (D3.js Line Chart)
                </h3>
                {autoMonitorEnabled && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    <Radio className="w-3 h-3 animate-pulse" /> LIVE 5s
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Porównanie wydajności <span className="font-mono">tokeny/sekundę (tok/s)</span>, czasu pierwszego tokenu (<span className="font-mono">TTFT</span>) oraz całkowitego opóźnienia odpowiedzi dla wszystkich skonfigurowanych endpointów modeli.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md border border-slate-300 dark:border-slate-700 overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setChartMetric('tokensPerSec')}
                  className={`px-2.5 py-1.5 font-medium cursor-pointer ${
                    chartMetric === 'tokensPerSec'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Przepustowość (tok/s)
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('latencyMs')}
                  className={`px-2.5 py-1.5 font-medium border-l border-slate-300 dark:border-slate-700 cursor-pointer ${
                    chartMetric === 'latencyMs'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Latencja E2E (ms)
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('ttftMs')}
                  className={`px-2.5 py-1.5 font-medium border-l border-slate-300 dark:border-slate-700 cursor-pointer ${
                    chartMetric === 'ttftMs'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  TTFT (ms)
                </button>
              </div>

              <button
                type="button"
                disabled={probingLatency}
                onClick={() => void handleRunLatencyProbe(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                {probingLatency ? 'Sondowanie…' : 'Sonda Benchmarkowa'}
              </button>

              <button
                type="button"
                onClick={() => setAutoMonitorEnabled((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                  autoMonitorEnabled
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                {autoMonitorEnabled ? 'Auto-Monitor: WŁ.' : 'Auto-Monitor (5s)'}
              </button>
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                Średnia przepustowość (wszystkie endpointy)
              </span>
              <span className="text-lg font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                {monitor.totals.overallAvgTokensPerSec.toFixed(1)} tok/s
              </span>
              <span className="text-[11px] font-mono text-slate-500 block">
                Szczyt: {monitor.totals.overallPeakTokensPerSec.toFixed(1)} tok/s
              </span>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                Najszybszy endpoint modelu
              </span>
              <span className="text-sm font-semibold font-mono truncate block">
                {fastestEndpoint ? `${fastestEndpoint.providerName} (${fastestEndpoint.model})` : '—'}
              </span>
              <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 block">
                {fastestEndpoint ? `${fastestEndpoint.avgTokensPerSec.toFixed(1)} tok/s (śr.)` : '—'}
              </span>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                Latencja odpowiedzi p50 / p95
              </span>
              <span className="text-lg font-bold font-mono tabular-nums">
                {monitor.totals.overallP50LatencyMs} ms
              </span>
              <span className="text-[11px] font-mono text-slate-500 block">
                p95: {monitor.totals.overallP95LatencyMs} ms
              </span>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                Skuteczność i próbki telemetryczne
              </span>
              <span className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {monitor.totals.overallSuccessRatePct}%
              </span>
              <span className="text-[11px] font-mono text-slate-500 block">
                {monitor.totals.totalSamples} pomiarów · {monitor.totals.endpointsCount} modeli
              </span>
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
                        ? 'opacity-40 border-slate-300 dark:border-slate-800 bg-slate-100 dark:bg-slate-900'
                        : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: ep.color }}
                    />
                    <span className="font-semibold">{ep.providerName}</span>
                    <span className="text-slate-500">({ep.model})</span>
                    <span className="font-semibold text-blue-600 dark:text-blue-400">
                      {latestTok.toFixed(1)} tok/s
                    </span>
                  </button>
                )
              })}
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              Oś Y: {metricLabel}
            </span>
          </div>

          {/* D3.js Multi-Series Line Chart SVG */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] p-3">
            {d3ChartLayout ? (
              <div className="space-y-2">
                <svg
                  viewBox={`0 0 ${d3ChartLayout.width} ${d3ChartLayout.height}`}
                  className="w-full h-64 overflow-visible select-none"
                  role="img"
                  aria-label={`Wykres D3 wydajności modeli AI: ${metricLabel}`}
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
                          className="text-slate-200 dark:text-slate-800"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={-8}
                          y={4}
                          textAnchor="end"
                          className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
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
                          className="text-slate-300 dark:text-slate-700"
                        />
                        <text
                          x={0}
                          y={18}
                          textAnchor="middle"
                          className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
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
                            fill={pt.sample.status === 'error' ? '#ef4444' : s.endpoint.color}
                            stroke="#0B0F17"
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
                              {`${s.endpoint.providerName} (${s.endpoint.model}) — ${pt.sample.tokensPerSec} tok/s | ${pt.sample.latencyMs} ms | TTFT ${pt.sample.ttftMs} ms`}
                            </title>
                          </circle>
                        )
                      }),
                    )}
                  </g>
                </svg>

                {/* Hover Inspector Strip */}
                <div className="px-3 py-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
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
                        <span className="text-slate-400">·</span>
                        <span className="text-blue-600 dark:text-blue-400 font-semibold">
                          {hoveredSample.sample.tokensPerSec.toFixed(1)} tok/s
                        </span>
                        <span className="text-slate-400">·</span>
                        <span>Latencja: {hoveredSample.sample.latencyMs} ms</span>
                        <span className="text-slate-400">·</span>
                        <span>TTFT: {hoveredSample.sample.ttftMs} ms</span>
                        <span className="text-slate-400">·</span>
                        <span>
                          Tokeny: {hoveredSample.sample.promptTokens} in / {hoveredSample.sample.completionTokens} out
                        </span>
                      </div>
                      <span className="text-slate-500">
                        {formatTimestamp(hoveredSample.sample.ts)} · {hoveredSample.sample.source}
                      </span>
                    </>
                  ) : (
                    <span className="text-slate-500">
                      Najedź kursorem na punkt pomiarowy na wykresie D3, aby odczytać dokładny profil TTFT, tok/s i rozmiar wygenerowanego okna tokenów.
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-8 text-center">
                Brak widocznych serii na wykresie. Włącz przynajmniej jeden endpoint modelu powyżej.
              </p>
            )}
          </div>

          {/* Per-Endpoint Telemetry Comparison Table */}
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-[11px] font-mono text-slate-500">
                  <th className="py-2.5 px-3">Endpoint Modelu</th>
                  <th className="py-2.5 px-3 text-right">Aktualnie (tok/s)</th>
                  <th className="py-2.5 px-3 text-right">Średnio / p95 (tok/s)</th>
                  <th className="py-2.5 px-3 text-right">Latencja p50 / p95</th>
                  <th className="py-2.5 px-3 text-right">Śr. TTFT</th>
                  <th className="py-2.5 px-3 text-right">Skuteczność</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                {monitor.endpoints.map((ep) => {
                  const latestSample = ep.samples[ep.samples.length - 1]
                  const latestTok = latestSample?.tokensPerSec ?? ep.avgTokensPerSec
                  return (
                    <tr key={ep.endpointKey} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: ep.color }}
                          />
                          <span className="font-sans font-semibold text-slate-900 dark:text-slate-100">
                            {ep.providerName}
                          </span>
                          <span className="text-slate-500">{ep.model}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                        {latestTok.toFixed(1)} tok/s
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {ep.avgTokensPerSec.toFixed(1)} / {ep.p95TokensPerSec.toFixed(1)} tok/s
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {ep.p50LatencyMs} ms / {ep.p95LatencyMs} ms
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-500">
                        {ep.avgTtftMs} ms
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <span className={ep.successRatePct >= 95 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                          {ep.successRatePct}% ({ep.samplesCount} próbek)
                        </span>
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
          className="bg-white dark:bg-[#111827] border border-blue-300 dark:border-blue-800 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              {editingId ? `Edycja dostawcy: ${name}` : `Podłącz nowe API inferencji: ${name}`}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false)
                setEditingId(null)
              }}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              Zamknij
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="inf-name" className="block text-xs font-medium mb-1">
                Nazwa wyświetlana
              </label>
              <input
                id="inf-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <div>
              <label htmlFor="inf-format" className="block text-xs font-medium mb-1">
                Protokół API
              </label>
              <select
                id="inf-format"
                value={apiFormat}
                disabled={Boolean(editingId)}
                onChange={(e) => setApiFormat(e.target.value as 'openai-compatible' | 'anthropic')}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 disabled:opacity-60"
              >
                <option value="openai-compatible">openai-compatible (/chat/completions)</option>
                <option value="anthropic">anthropic (/v1/messages)</option>
              </select>
            </div>

            <div>
              <label htmlFor="inf-model" className="block text-xs font-medium mb-1">
                Domyślny model (ID modelu z API)
              </label>
              <input
                id="inf-model"
                type="text"
                required
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                placeholder="np. Hermes-4-70B, mistral-large-latest, anthropic/claude-sonnet-4"
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="inf-url" className="block text-xs font-medium mb-1">
                Bazowy adres URL (HTTPS)
              </label>
              <input
                id="inf-url"
                type="url"
                required
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://openrouter.ai/api/v1"
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <div>
              <label htmlFor="inf-models" className="block text-xs font-medium mb-1">
                Lista modeli do szybkiego wyboru (rozdzielone przecinkiem)
              </label>
              <input
                id="inf-models"
                type="text"
                value={modelsText}
                onChange={(e) => setModelsText(e.target.value)}
                placeholder="Hermes-4-70B, Hermes-4-405B"
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label htmlFor="inf-secret-name" className="block text-xs font-medium mb-1">
                Nazwa sekretu w Skarbcu (AES-256)
              </label>
              <input
                id="inf-secret-name"
                type="text"
                list="vault-secret-options"
                value={secretName}
                onChange={(e) => setSecretName(e.target.value)}
                placeholder="np. openrouter-api-key"
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <datalist id="vault-secret-options">
                {(data?.availableSecrets ?? []).map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="inf-apikey" className="block text-xs font-medium mb-1">
                Klucz API do zapisania w Skarbcu (opcjonalnie)
              </label>
              <input
                id="inf-apikey"
                type="password"
                autoComplete="off"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={editingId ? 'Zostaw puste, aby zachować obecny klucz' : 'Wklej klucz (zostanie zaszyfrowany)'}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <div>
              <label htmlFor="inf-env" className="block text-xs font-medium mb-1">
                Lub zmienna ENV serwera (fallback)
              </label>
              <input
                id="inf-env"
                type="text"
                value={envVarName}
                onChange={(e) => setEnvVarName(e.target.value.toUpperCase())}
                placeholder="np. OPENROUTER_API_KEY"
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="inf-referer" className="block text-xs font-medium mb-1">
                Opcjonalny nagłówek HTTP-Referer (np. dla OpenRouter)
              </label>
              <input
                id="inf-referer"
                type="text"
                value={refererHeader}
                onChange={(e) => setRefererHeader(e.target.value)}
                placeholder="https://twoja-domena.pl"
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label htmlFor="inf-title" className="block text-xs font-medium mb-1">
                Opcjonalny nagłówek X-Title
              </label>
              <input
                id="inf-title"
                type="text"
                value={titleHeader}
                onChange={(e) => setTitleHeader(e.target.value)}
                placeholder="MCP-AIO"
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={setAsDefault}
                onChange={(e) => setSetAsDefault(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>Ustaw jako domyślnego dostawcę AI dla Poligonu i Refleksji</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false)
                  setEditingId(null)
                }}
                className="px-4 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Zapisywanie…' : editingId ? 'Zapisz zmiany' : 'Dodaj dostawcę AI'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Main Grid: Configured Providers + Live Multi-Model Test Playground */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              Skonfigurowani dostawcy inferencji ({data?.providers.length ?? 0})
            </h3>
            <span className="text-xs font-mono text-slate-500">
              MCP: ai_provider_list · ai_complete
            </span>
          </div>

          {loading ? (
            <div className="p-5 space-y-3">
              {[1, 2].map((n) => (
                <div key={n} className="h-20 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {(data?.providers ?? []).map((p) => (
                <div key={p.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{p.name}</span>
                        {p.isDefault && (
                          <span className="text-[11px] font-mono font-semibold text-blue-600 dark:text-blue-400">
                            [DOMYŚLNY]
                          </span>
                        )}
                        {!p.enabled && (
                          <span className="text-[11px] font-mono text-slate-500">[WYŁĄCZONY]</span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400 break-all">
                        {p.apiFormat} · {p.baseUrl}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span className={p.configured ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-amber-600 dark:text-amber-400 font-medium'}>
                          {p.configured
                            ? p.credentialSource === 'secret_store'
                              ? `Klucz gotowy (Skarbiec: ${p.secretName})`
                              : `Klucz gotowy (ENV: ${p.envVarName})`
                            : p.builtin
                              ? 'Brak klucza serwera (Settings > Secrets)'
                              : `Brak klucza (${p.secretName || p.envVarName || 'nieprzypisany'})`}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-slate-600 dark:text-slate-300">
                          Model: {p.defaultModel}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-slate-500">{p.models.length} modeli</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {!p.isDefault && p.enabled && (
                        <button
                          type="button"
                          onClick={() => void handleSetDefault(p.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Star className="w-3.5 h-3.5" /> Domyślny
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={testingId === p.id || !p.configured}
                        onClick={() => void handleTestProvider(p.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        {testingId === p.id ? 'Test…' : 'Testuj'}
                      </button>
                      {p.apiFormat === 'openai-compatible' && (
                        <button
                          type="button"
                          disabled={fetchingModelsId === p.id || !p.configured}
                          onClick={() => void handleFetchModels(p.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                        >
                          <RefreshCw className={`w-3 h-3 ${fetchingModelsId === p.id ? 'animate-spin' : ''}`} />
                          Modele
                        </button>
                      )}
                      {!p.builtin && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditForm(p)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Edytuj konfigurację"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleEnabled(p)}
                            className="px-2 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            {p.enabled ? 'Wyłącz' : 'Włącz'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteProvider(p)}
                            className="p-1.5 text-xs rounded-md border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                            title="Usuń dostawcę"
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
                      <span className="text-slate-500">Domyślny model Gemini:</span>
                      <select
                        aria-label="Domyślny model Gemini"
                        value={p.defaultModel}
                        onChange={(e) => void handleUpdateBuiltinModel(p, e.target.value)}
                        className="px-2.5 py-1 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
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
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500">
                      {p.lastTestOk ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                      )}
                      <span className="truncate">
                        Ostatni test ({formatTimestamp(p.lastTestedAt)}):{' '}
                        {p.lastTestOk ? 'OK' : p.lastTestError ?? 'Błąd'}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Interactive Inference Test Console */}
        <section className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold">Szybki test modelu (Serwerowy proxy inferencji)</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Wyślij testowe zapytanie przez wybrany endpoint API. Każdy pomiar automatycznie zasila wykres D3 Monitora Latencji.
            </p>
          </div>

          <form onSubmit={handleRunPlayground} className="space-y-3">
            <div>
              <label htmlFor="play-provider" className="block text-xs font-medium mb-1">
                Dostawca AI
              </label>
              <select
                id="play-provider"
                value={playProviderId}
                onChange={(e) => {
                  setPlayProviderId(e.target.value)
                  setPlayModel('')
                }}
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                {(data?.providers ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.configured ? p.defaultModel : 'brak klucza'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="play-model" className="block text-xs font-medium mb-1">
                Nadpisanie modelu (opcjonalnie)
              </label>
              <input
                id="play-model"
                type="text"
                list="play-model-options"
                value={playModel}
                onChange={(e) => setPlayModel(e.target.value)}
                placeholder={selectedPlayProvider?.defaultModel || 'Domyślny model dostawcy'}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <datalist id="play-model-options">
                {(selectedPlayProvider?.models ?? []).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="play-prompt" className="block text-xs font-medium mb-1">
                Prompt testowy
              </label>
              <textarea
                id="play-prompt"
                rows={3}
                value={playPrompt}
                onChange={(e) => setPlayPrompt(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <button
              type="submit"
              disabled={playRunning || !selectedPlayProvider?.configured}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-4 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {playRunning ? 'Generowanie odpowiedzi…' : 'Wyślij zapytanie przez router AI'}
            </button>
          </form>

          {lastTestResult && !playOutput && (
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs space-y-1 font-mono">
              <p className="font-semibold">
                Wynik testu: {lastTestResult.providerName} · {lastTestResult.ok ? 'OK' : 'BŁĄD'} ({lastTestResult.latencyMs} ms)
              </p>
              {lastTestResult.replyExcerpt && <p className="text-slate-600 dark:text-slate-300">{lastTestResult.replyExcerpt}</p>}
              {lastTestResult.discoveredModelsCount !== null && (
                <p className="text-slate-500">Wykryto modeli z /models: {lastTestResult.discoveredModelsCount}</p>
              )}
            </div>
          )}

          {playOutput && (
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                {playOutput.providerName} · {playOutput.model} · {playOutput.durationMs} ms · ~{playOutput.usageTokens} tok
              </p>
              <pre className="p-3.5 rounded-md bg-slate-900 text-slate-100 text-xs font-mono whitespace-pre-wrap break-words max-h-72 overflow-y-auto">
                {playOutput.text}
              </pre>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
