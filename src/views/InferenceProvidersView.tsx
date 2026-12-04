import {
  CheckCircle2,
  Cpu,
  Edit3,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  Send,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  InferenceApiFormat,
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

export function InferenceProvidersView({ refreshSignal, onNavigate }: InferenceProvidersViewProps) {
  const [data, setData] = useState<InferenceProvidersResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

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
      const res = await apiRequest<InferenceProvidersResponse>('/api/inference/providers')
      setData(res)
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

  const externalPresets = useMemo(
    () => (data?.presets ?? []).filter((p) => p.apiFormat !== 'gemini'),
    [data?.presets],
  )

  const selectedPlayProvider = useMemo(
    () => data?.providers.find((p) => p.id === playProviderId) ?? null,
    [data?.providers, playProviderId],
  )

  function openPresetForm(preset: InferenceProviderPreset) {
    setEditingId(null)
    setPresetId(preset.presetId)
    setName(preset.name)
    setApiFormat(preset.apiFormat === 'anthropic' ? 'anthropic' : 'openai-compatible')
    setBaseUrl(preset.baseUrl)
    setDefaultModel(preset.defaultModel)
    setModelsText(preset.suggestedModels.join(', '))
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
    setModelsText(provider.models.join(', '))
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wywołania modelu AI.')
    } finally {
      setPlayRunning(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Quick Add Bar */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Cpu className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Router API Inferencji AI (Multi-Provider)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              Podpinaj dowolne API modeli językowych: OpenRouter, Nous Research, UnoRouter, Mistral AI, Anthropic, OpenAI, Groq, DeepSeek, Together AI, xAI lub własny endpoint OpenAI-compatible. Wszystkie klucze zewnętrzne są szyfrowane w Skarbcu MCP-AIO i wstrzykiwane wyłącznie po stronie serwera.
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
              Wyślij testowe zapytanie przez wybrany endpoint API. Ten sam router obsługuje Poligon Agentowy, Refleksję oraz narzędzie MCP <code className="font-mono">ai_complete</code>.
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
