import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Copy,
  Edit3,
  KeyRound,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Webhook,
  XCircle,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  CriticalEventSeverity,
  CriticalEventWebhookEndpoint,
  CriticalEventWebhooksOverview,
  CriticalSystemEventType,
  CriticalWebhookDeliveryRecord,
  CriticalWebhookPayloadFormat,
} from '../types'

interface CriticalEventWebhooksPanelProps {
  refreshSignal: number
}

const PAYLOAD_FORMAT_LABELS: Record<CriticalWebhookPayloadFormat, string> = {
  standard_json: 'Standard JSON (MCP-AIO v1)',
  slack_blocks: 'Slack Block Kit',
  discord_embed: 'Discord Rich Embed',
  pagerduty_v2: 'PagerDuty Events API v2',
}

export function CriticalEventWebhooksPanel({ refreshSignal }: CriticalEventWebhooksPanelProps) {
  const [overview, setOverview] = useState<CriticalEventWebhooksOverview | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [revealedSecretBanner, setRevealedSecretBanner] = useState<{
    webhookName: string
    secret: string
  } | null>(null)

  // Form state (supports both create & edit)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState<string>('')
  const [description, setDescription] = useState<string>('')
  const [targetUrl, setTargetUrl] = useState<string>('https://hooks.example.com/mcp-critical-alerts')
  const [enabled, setEnabled] = useState<boolean>(true)
  const [minSeverity, setMinSeverity] = useState<CriticalEventSeverity>('critical')
  const [payloadFormat, setPayloadFormat] = useState<CriticalWebhookPayloadFormat>('standard_json')
  const [subscribedEvents, setSubscribedEvents] = useState<CriticalSystemEventType[]>([
    'mcp_server_disconnected',
    'security_policy_blocked',
    'behavior_audit_critical_finding',
    'dojo_run_failed_or_stuck',
  ])
  const [timeoutMs, setTimeoutMs] = useState<number>(4500)
  const [maxRetries, setMaxRetries] = useState<number>(2)
  const [customHeaderName, setCustomHeaderName] = useState<string>('')
  const [customHeaderValue, setCustomHeaderValue] = useState<string>('')
  const [draftHeaders, setDraftHeaders] = useState<Array<{ name: string; value: string }>>([])

  // Selected delivery record for payload inspection
  const [selectedDeliveryId, setSelectedDeliveryId] = useState<string | null>(null)
  const [dispatchEventType, setDispatchEventType] =
    useState<CriticalSystemEventType>('mcp_server_disconnected')

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiRequest<CriticalEventWebhooksOverview>('/api/webhooks/critical-events')
      setOverview(res)
      setSelectedDeliveryId((prev) => prev ?? res.recentDeliveries[0]?.deliveryId ?? null)
      setError(null)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się pobrać konfiguracji powiadomień webhook dla zdarzeń krytycznych.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadOverview()
  }, [loadOverview, refreshSignal])

  function resetForm() {
    setEditingId(null)
    setName('')
    setDescription('')
    setTargetUrl('https://hooks.example.com/mcp-critical-alerts')
    setEnabled(true)
    setMinSeverity('critical')
    setPayloadFormat('standard_json')
    setSubscribedEvents([
      'mcp_server_disconnected',
      'security_policy_blocked',
      'behavior_audit_critical_finding',
      'dojo_run_failed_or_stuck',
    ])
    setTimeoutMs(4500)
    setMaxRetries(2)
    setDraftHeaders([])
    setCustomHeaderName('')
    setCustomHeaderValue('')
  }

  function startEditingEndpoint(ep: CriticalEventWebhookEndpoint) {
    setEditingId(ep.id)
    setName(ep.name)
    setDescription(ep.description)
    setTargetUrl(ep.targetUrl)
    setEnabled(ep.enabled)
    setMinSeverity(ep.minSeverity)
    setPayloadFormat(ep.payloadFormat)
    setSubscribedEvents([...ep.subscribedEvents])
    setTimeoutMs(ep.timeoutMs)
    setMaxRetries(ep.maxRetries)
    setDraftHeaders([])
    setFeedback(`Tryb edycji endpointu "${ep.name}".`)
  }

  function toggleSubscribedEvent(ev: CriticalSystemEventType) {
    setSubscribedEvents((prev) =>
      prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev],
    )
  }

  function handleAddDraftHeader() {
    const cleanName = customHeaderName.trim()
    const cleanVal = customHeaderValue.trim()
    if (!cleanName || !cleanVal) return
    setDraftHeaders((prev) => [
      ...prev.filter((h) => h.name.toLowerCase() !== cleanName.toLowerCase()),
      { name: cleanName, value: cleanVal },
    ])
    setCustomHeaderName('')
    setCustomHeaderValue('')
  }

  async function handleSubmitEndpoint(e: FormEvent) {
    e.preventDefault()
    if (subscribedEvents.length === 0) {
      setError('Zaznacz co najmniej jedno krytyczne zdarzenie MCP do subskrypcji.')
      return
    }
    setBusyId('form-submit')
    setError(null)
    setFeedback(null)
    try {
      const bodyPayload: Record<string, unknown> = {
        name: name.trim(),
        description: description.trim(),
        targetUrl: targetUrl.trim(),
        enabled,
        subscribedEvents,
        minSeverity,
        payloadFormat,
        timeoutMs,
        maxRetries,
      }
      if (draftHeaders.length > 0 || !editingId) {
        bodyPayload.customHeaders = draftHeaders
      }

      if (editingId) {
        const res = await apiRequest<{
          endpoint: CriticalEventWebhookEndpoint
          overview: CriticalEventWebhooksOverview
        }>(`/api/webhooks/critical-events/${encodeURIComponent(editingId)}`, {
          method: 'PATCH',
          body: bodyPayload,
        })
        setOverview(res.overview)
        setFeedback(`Zaktualizowano konfigurację endpointu webhook "${res.endpoint.name}".`)
        resetForm()
      } else {
        const res = await apiRequest<{
          endpoint: CriticalEventWebhookEndpoint
          oneTimeSigningSecret: string
          overview: CriticalEventWebhooksOverview
        }>('/api/webhooks/critical-events', {
          method: 'POST',
          body: bodyPayload,
        })
        setOverview(res.overview)
        setRevealedSecretBanner({
          webhookName: res.endpoint.name,
          secret: res.oneTimeSigningSecret,
        })
        setFeedback(`Utworzono nowy endpoint powiadomień krytycznych "${res.endpoint.name}".`)
        resetForm()
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się zapisać konfiguracji powiadomień webhook.',
      )
    } finally {
      setBusyId(null)
    }
  }

  async function handleToggleEnabled(ep: CriticalEventWebhookEndpoint) {
    setBusyId(`toggle:${ep.id}`)
    setError(null)
    try {
      const res = await apiRequest<{
        endpoint: CriticalEventWebhookEndpoint
        overview: CriticalEventWebhooksOverview
      }>(`/api/webhooks/critical-events/${encodeURIComponent(ep.id)}`, {
        method: 'PATCH',
        body: { enabled: !ep.enabled },
      })
      setOverview(res.overview)
      setFeedback(
        res.endpoint.enabled
          ? `Włączono aktywne powiadomienia dla "${res.endpoint.name}".`
          : `Wstrzymano wysyłkę powiadomień dla "${res.endpoint.name}".`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się przełączyć stanu webhooka.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleRotateSecret(ep: CriticalEventWebhookEndpoint) {
    setBusyId(`rotate:${ep.id}`)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        endpoint: CriticalEventWebhookEndpoint
        oneTimeSigningSecret: string
        overview: CriticalEventWebhooksOverview
      }>(`/api/webhooks/critical-events/${encodeURIComponent(ep.id)}/rotate-secret`, {
        method: 'POST',
        body: {},
      })
      setOverview(res.overview)
      setRevealedSecretBanner({
        webhookName: res.endpoint.name,
        secret: res.oneTimeSigningSecret,
      })
      setFeedback(`Wygenerowano nowy klucz podpisu HMAC-SHA256 dla "${res.endpoint.name}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zrotować klucza HMAC.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDeleteEndpoint(ep: CriticalEventWebhookEndpoint) {
    setBusyId(`delete:${ep.id}`)
    setError(null)
    try {
      const res = await apiRequest<{
        deletedId: string
        overview: CriticalEventWebhooksOverview
      }>(`/api/webhooks/critical-events/${encodeURIComponent(ep.id)}`, {
        method: 'DELETE',
      })
      setOverview(res.overview)
      if (editingId === ep.id) resetForm()
      setFeedback(`Usunięto endpoint webhook "${ep.name}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć endpointu webhook.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleTestDispatch(targetWebhookId: string | undefined, dryRunOnly: boolean) {
    const busyKey = `${dryRunOnly ? 'dry' : 'live'}:${targetWebhookId ?? 'all'}`
    setBusyId(busyKey)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        dispatchedCount: number
        deliveries: CriticalWebhookDeliveryRecord[]
        overview: CriticalEventWebhooksOverview
      }>('/api/webhooks/critical-events/dispatch', {
        method: 'POST',
        body: {
          eventType: dispatchEventType,
          severity: 'critical',
          targetWebhookId,
          dryRunOnly,
        },
      })
      setOverview(res.overview)
      if (res.deliveries[0]) {
        setSelectedDeliveryId(res.deliveries[0].deliveryId)
      }
      setFeedback(
        dryRunOnly
          ? `Zakończono symulację Dry-Run z podpisem HMAC-SHA256 (${res.dispatchedCount} dostarczeń w dzienniku).`
          : `Wykonano wysyłkę HTTP powiadomienia krytycznego (${res.dispatchedCount} odbiorców).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wysłać testowego powiadomienia.')
    } finally {
      setBusyId(null)
    }
  }

  const catalog = overview?.eventCatalog ?? []
  const endpoints = overview?.endpoints ?? []
  const deliveries = overview?.recentDeliveries ?? []
  const selectedDelivery =
    deliveries.find((d) => d.deliveryId === selectedDeliveryId) ?? deliveries[0] ?? null

  return (
    <div className="space-y-5" data-testid="critical-event-webhooks-panel">
      {/* Header & KPI Bar */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Konfiguracja Powiadomień Webhook dla Krytycznych Zdarzeń Systemu Agentów MCP
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-4xl">
              Wychodzące powiadomienia HTTP/HTTPS podpisywane kluczem HMAC-SHA256 (`X-MCP-AIO-Signature-256`) dla rozłączeń serwerów MCP, blokad bezpieczeństwa, naruszeń audytu zachowań, błędów Dojo oraz przeciążenia zasobów. Adresy lokalne i metadanych chmurowych są automatycznie blokowane.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Typ zdarzenia do testowej weryfikacji"
              value={dispatchEventType}
              onChange={(e) => setDispatchEventType(e.target.value as CriticalSystemEventType)}
              className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              {catalog.map((ev) => (
                <option key={ev.eventType} value={ev.eventType}>
                  {ev.eventType}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={busyId === 'dry:all'}
              onClick={() => void handleTestDispatch(undefined, true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-50 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Symuluj zdarzenie (Dry-Run aktywne)
            </button>

            <button
              type="button"
              onClick={() => void loadOverview()}
              aria-label="Odśwież panel powiadomień webhook"
              className="p-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {overview && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 block">Endpointy Webhook</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {overview.summary.totalEndpoints} skonfig.
              </span>
            </div>
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 block">Aktywne Subskrypcje</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                {overview.summary.enabledEndpoints} włączonych
              </span>
            </div>
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 block">Dostarczone HTTP 2xx</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                {overview.summary.deliveredCount}
              </span>
            </div>
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 block">Weryfikacje Dry-Run HMAC</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-indigo-600 dark:text-indigo-400">
                {overview.summary.simulatedDryRunCount}
              </span>
            </div>
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 block">Błędy Dostarczania</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-red-600 dark:text-red-400">
                {overview.summary.failedCount}
              </span>
            </div>
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 block">Średni czas wysyłki</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {overview.summary.averageLatencyMs} ms
              </span>
            </div>
          </div>
        )}
      </div>

      {/* One-Time Signing Secret Banner */}
      {revealedSecretBanner && (
        <div
          role="status"
          className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>
                Jednorazowy klucz podpisu HMAC-SHA256 dla „{revealedSecretBanner.webhookName}” (zapisz teraz — nie zostanie wyświetlony ponownie):
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyTextSafe(revealedSecretBanner.secret)
                  if (ok) setFeedback('Skopiowano klucz HMAC-SHA256 do schowka.')
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-amber-600 hover:bg-amber-500 text-white cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                Kopiuj sekret
              </button>
              <button
                type="button"
                onClick={() => setRevealedSecretBanner(null)}
                className="text-xs underline text-amber-800 dark:text-amber-300 cursor-pointer"
              >
                Ukryj
              </button>
            </div>
          </div>
          <code className="block p-2.5 rounded bg-slate-950 text-amber-200 text-xs font-mono break-all">
            {revealedSecretBanner.secret}
          </code>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Main 2-Column Workspace: Endpoints List (Left) + Form Configurator (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Configured Endpoints List */}
        <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              Skonfigurowane Kanały Webhook ({endpoints.length})
            </h3>
            <span className="text-[11px] font-mono text-slate-500">
              Podpis: X-MCP-AIO-Signature-256
            </span>
          </div>

          {endpoints.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Brak skonfigurowanych kanałów powiadomień webhook. Dodaj pierwszy odbiornik w formularzu po prawej stronie.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {endpoints.map((ep) => (
                <div key={ep.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Webhook className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {ep.name}
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded ${
                            ep.enabled
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {ep.enabled ? 'AKTYWNY' : 'WSTRZYMANY'}
                        </span>
                        <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-blue-500/10 text-blue-700 dark:text-blue-300">
                          {PAYLOAD_FORMAT_LABELS[ep.payloadFormat]}
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-mono rounded ${
                            ep.minSeverity === 'critical'
                              ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          min: {ep.minSeverity}
                        </span>
                      </div>

                      <p className="text-xs font-mono text-slate-600 dark:text-slate-300 break-all">
                        {ep.targetUrl}
                      </p>
                      {ep.description && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {ep.description}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === `toggle:${ep.id}`}
                        onClick={() => void handleToggleEnabled(ep)}
                        className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {ep.enabled ? 'Wstrzymaj' : 'Włącz'}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEditingEndpoint(ep)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        Edytuj
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `rotate:${ep.id}`}
                        onClick={() => void handleRotateSecret(ep)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <KeyRound className="w-3 h-3" />
                        Rotuj HMAC
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `delete:${ep.id}`}
                        onClick={() => void handleDeleteEndpoint(ep)}
                        aria-label={`Usuń webhook ${ep.name}`}
                        className="p-1.5 rounded border border-red-300 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Subscribed Event Badges */}
                  <div className="flex flex-wrap gap-1.5">
                    {ep.subscribedEvents.map((ev) => (
                      <span
                        key={ev}
                        className="px-2 py-0.5 text-[10px] font-mono rounded bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
                      >
                        {ev}
                      </span>
                    ))}
                  </div>

                  {/* Footer Metadata & Per-Endpoint Test Buttons */}
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500">
                    <div className="flex flex-wrap items-center gap-3">
                      <span>Sekret: {ep.signingSecretMasked}</span>
                      <span>Timeout: {ep.timeoutMs} ms</span>
                      <span>Ponowienia: {ep.maxRetries}x</span>
                      <span>
                        Dostarczenia: {ep.successfulDeliveries}/{ep.totalDeliveries}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === `dry:${ep.id}`}
                        onClick={() => void handleTestDispatch(ep.id, true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-sans font-medium rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 cursor-pointer"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        Test Dry-Run
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `live:${ep.id}`}
                        onClick={() => void handleTestDispatch(ep.id, false)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-sans font-medium rounded bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                      >
                        <Send className="w-3 h-3" />
                        Wyślij Test HTTP
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Create / Edit Endpoint Form */}
        <form
          onSubmit={(e) => void handleSubmitEndpoint(e)}
          className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              {editingId ? 'Edycja Kanału Webhook' : 'Nowy Kanał Powiadomień Krytycznych'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Anuluj edycję
              </button>
            )}
          </div>

          <div className="space-y-1">
            <label htmlFor="cwh-name" className="text-xs font-medium block">
              Nazwa kanału odbiorczego
            </label>
            <input
              id="cwh-name"
              type="text"
              required
              minLength={2}
              maxLength={140}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="np. Kanał Dyżurny SecOps (#mcp-critical)"
              className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="cwh-url" className="text-xs font-medium block">
              Docelowy adres URL (HTTPS / HTTP zewn.)
            </label>
            <input
              id="cwh-url"
              type="url"
              required
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="https://hooks.slack.com/services/..."
              className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            />
            <span className="text-[11px] text-slate-500 block">
              Adresy prywatne, localhost oraz metadane chmurowe są blokowane po stronie serwera.
            </span>
          </div>

          <div className="space-y-1">
            <label htmlFor="cwh-desc" className="text-xs font-medium block">
              Opis operacyjny (opcjonalnie)
            </label>
            <input
              id="cwh-desc"
              type="text"
              maxLength={400}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Przeznaczenie kanału i procedura eskalacji zespołu"
              className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="cwh-format" className="text-xs font-medium block">
                Format ładunku JSON
              </label>
              <select
                id="cwh-format"
                value={payloadFormat}
                onChange={(e) => setPayloadFormat(e.target.value as CriticalWebhookPayloadFormat)}
                className="w-full px-2.5 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="standard_json">Standard JSON (MCP-AIO v1)</option>
                <option value="slack_blocks">Slack Block Kit</option>
                <option value="discord_embed">Discord Rich Embed</option>
                <option value="pagerduty_v2">PagerDuty Events API v2</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="cwh-severity" className="text-xs font-medium block">
                Minimalny próg ważności
              </label>
              <select
                id="cwh-severity"
                value={minSeverity}
                onChange={(e) => setMinSeverity(e.target.value as CriticalEventSeverity)}
                className="w-full px-2.5 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="critical">Tylko Critical (krytyczne)</option>
                <option value="warning">Warning i Critical (wszystkie)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="cwh-timeout" className="text-xs font-medium block">
                Limit czasu HTTP (ms)
              </label>
              <input
                id="cwh-timeout"
                type="number"
                min={1000}
                max={10000}
                step={500}
                value={timeoutMs}
                onChange={(e) => setTimeoutMs(Number(e.target.value) || 4500)}
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="cwh-retries" className="text-xs font-medium block">
                Maks. ponowienia (0–3)
              </label>
              <input
                id="cwh-retries"
                type="number"
                min={0}
                max={3}
                value={maxRetries}
                onChange={(e) => setMaxRetries(Number(e.target.value) || 0)}
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          {/* Subscribed Events Matrix */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium">
                Subskrybowane Zdarzenia Krytyczne ({subscribedEvents.length}/{catalog.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setSubscribedEvents(
                    subscribedEvents.length === catalog.length
                      ? ['mcp_server_disconnected']
                      : catalog.map((c) => c.eventType),
                  )
                }
                className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {subscribedEvents.length === catalog.length ? 'Tylko rozłączenia' : 'Wybierz wszystkie'}
              </button>
            </div>

            <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
              {catalog.map((item) => {
                const checked = subscribedEvents.includes(item.eventType)
                return (
                  <label
                    key={item.eventType}
                    className={`flex items-start gap-2 p-2 rounded border text-xs cursor-pointer ${
                      checked
                        ? 'bg-slate-50 dark:bg-[#0B0F17] border-indigo-500/50'
                        : 'border-slate-200 dark:border-slate-800 opacity-75'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSubscribedEvent(item.eventType)}
                      className="mt-0.5 rounded border-slate-400"
                    />
                    <span className="space-y-0.5 min-w-0">
                      <span className="font-medium block">{item.label}</span>
                      <span className="text-[10px] font-mono text-slate-500 block">
                        {item.eventType} · {item.sourceSubsystem}
                      </span>
                    </span>
                  </label>
                )
              })}
            </div>
          </div>

          {/* Optional Custom HTTP Headers */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <span className="text-xs font-medium block">
              Dodatkowe nagłówki HTTP (opcjonalne, np. X-Routing-Team)
            </span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={customHeaderName}
                onChange={(e) => setCustomHeaderName(e.target.value)}
                placeholder="Nazwa nagłówka"
                aria-label="Nazwa dodatkowego nagłówka HTTP"
                className="w-2/5 px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <input
                type="text"
                value={customHeaderValue}
                onChange={(e) => setCustomHeaderValue(e.target.value)}
                placeholder="Wartość"
                aria-label="Wartość dodatkowego nagłówka HTTP"
                className="flex-1 px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <button
                type="button"
                onClick={handleAddDraftHeader}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Dodaj
              </button>
            </div>
            {draftHeaders.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {draftHeaders.map((h) => (
                  <span
                    key={h.name}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono rounded bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800"
                  >
                    <span>{h.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftHeaders((prev) => prev.filter((item) => item.name !== h.name))
                      }
                      className="text-red-500 cursor-pointer"
                      aria-label={`Usuń nagłówek ${h.name}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="rounded border-slate-400"
            />
            <span>Aktywuj automatyczną wysyłkę natychmiast po zapisaniu</span>
          </label>

          <button
            type="submit"
            disabled={busyId === 'form-submit'}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {busyId === 'form-submit'
              ? 'Zapisywanie…'
              : editingId
                ? 'Zapisz zmiany konfiguracji webhooka'
                : 'Zarejestruj kanał webhook i wygeneruj klucz HMAC'}
          </button>
        </form>
      </div>

      {/* Bottom Audit Trail: Delivery Log -> Selected Delivery Payload & Signature Proof */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">
            Dziennik Dostarczeń i Dowody Podpisów HMAC-SHA256 ({deliveries.length})
          </h3>
          <span className="text-[11px] font-mono text-slate-500">
            Wybierz wpis z listy, aby zbadać ładunek JSON i podpis kryptograficzny
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Left Deliveries Table */}
          <div className="lg:col-span-6 max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
            {deliveries.length === 0 ? (
              <p className="p-5 text-xs text-slate-500">
                Brak zarejestrowanych prób dostarczenia powiadomień webhook.
              </p>
            ) : (
              deliveries.map((del) => {
                const isSelected = selectedDelivery?.deliveryId === del.deliveryId
                return (
                  <button
                    key={del.deliveryId}
                    type="button"
                    onClick={() => setSelectedDeliveryId(del.deliveryId)}
                    className={`w-full p-3.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/25'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {del.status === 'delivered' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        ) : del.status === 'simulated_dry_run' ? (
                          <ShieldCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                        )}
                        <span className="text-xs font-semibold truncate">{del.webhookName}</span>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500">
                        {del.httpStatusCode ? `HTTP ${del.httpStatusCode}` : del.status} · {del.durationMs} ms
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                      <span>{del.eventType}</span>
                      <span>{formatTimestamp(del.deliveredAt)}</span>
                    </div>
                  </button>
                )
              })
            )}
          </div>

          {/* Right Selected Delivery Proof */}
          <div className="lg:col-span-6 p-4 space-y-3 bg-slate-50/60 dark:bg-[#0B0F17]">
            {selectedDelivery ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-semibold">{selectedDelivery.deliveryId}</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    Próby: {selectedDelivery.attemptCount}/{selectedDelivery.maxRetries + 1} · Wyzwolił: {selectedDelivery.triggeredBy}
                  </span>
                </div>

                <div className="p-2.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-[11px] font-mono space-y-1 break-all">
                  <div>
                    <span className="text-slate-500">X-MCP-AIO-Timestamp: </span>
                    <span>{selectedDelivery.timestampHeader}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">X-MCP-AIO-Signature-256: </span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {selectedDelivery.signatureHeader}
                    </span>
                  </div>
                </div>

                {selectedDelivery.errorReason && (
                  <div className="p-2.5 rounded bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{selectedDelivery.errorReason}</span>
                  </div>
                )}

                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-500 block">
                    Podgląd wysłanego ładunku ({PAYLOAD_FORMAT_LABELS[selectedDelivery.payloadFormat]}):
                  </span>
                  <pre className="p-3 rounded bg-slate-950 text-slate-100 text-[11px] font-mono overflow-auto max-h-44 whitespace-pre-wrap">
                    {selectedDelivery.requestBodyPreview}
                  </pre>
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-500">
                Wybierz dostarczenie z dziennika po lewej stronie, aby zobaczyć szczegóły podpisu HMAC-SHA256.
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
