import { Clock, Copy, Globe, Play, Plus, RefreshCw, Trash2, Webhook } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { CriticalEventWebhooksPanel } from '../components/CriticalEventWebhooksPanel'
import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  AutomationExecutionRecord,
  BrowserInspectResult,
  BrowserSessionSummary,
  CronJobRecord,
  WebhookRecord,
} from '../types'

interface AutomationsBrowserViewProps {
  refreshSignal: number
}

interface AutomationsResponse {
  cronJobs: CronJobRecord[]
  webhooks: WebhookRecord[]
  executions: AutomationExecutionRecord[]
}

interface BrowserSessionsResponse {
  browserAvailable: boolean
  browserCommand: string
  browserVersion: string | null
  browserHint: string | null
  sessions: BrowserSessionSummary[]
}

export function AutomationsBrowserView({ refreshSignal }: AutomationsBrowserViewProps) {
  const [tab, setTab] = useState<
    'cron' | 'webhooks' | 'critical_webhooks' | 'history' | 'browser'
  >('cron')
  const [cronJobs, setCronJobs] = useState<CronJobRecord[]>([])
  const [webhooks, setWebhooks] = useState<WebhookRecord[]>([])
  const [executions, setExecutions] = useState<AutomationExecutionRecord[]>([])
  const [browserState, setBrowserState] = useState<BrowserSessionsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  // Cron form
  const [cronName, setCronName] = useState('')
  const [cronInterval, setCronInterval] = useState('30')
  const [cronExpr, setCronExpr] = useState('')
  const [cronActionType, setCronActionType] = useState<'mcp_tool' | 'agent_run'>('mcp_tool')
  const [cronToolName, setCronToolName] = useState('env_overview')
  const [cronPrompt, setCronPrompt] = useState('')

  // Webhook form
  const [whName, setWhName] = useState('')
  const [whSlug, setWhSlug] = useState('')
  const [whActionType, setWhActionType] = useState<'mcp_tool' | 'agent_run'>('mcp_tool')
  const [whToolName, setWhToolName] = useState('task_add')
  const [whPrompt, setWhPrompt] = useState('Przeanalizuj zdarzenie webhook: {{payload}}')
  const [createdWebhookSecret, setCreatedWebhookSecret] = useState<{ slug: string; secret: string } | null>(null)

  // Interactive browser state
  const [browserUrl, setBrowserUrl] = useState('https://example.com')
  const [activeSnapshot, setActiveSnapshot] = useState<BrowserInspectResult | null>(null)
  const [selectorInput, setSelectorInput] = useState('')
  const [typeTextInput, setTypeTextInput] = useState('')

  const loadAll = useCallback(async () => {
    try {
      const [autoRes, browserRes] = await Promise.all([
        apiRequest<AutomationsResponse>('/api/automations'),
        apiRequest<BrowserSessionsResponse>('/api/browser/sessions'),
      ])
      setCronJobs(Array.isArray(autoRes.cronJobs) ? autoRes.cronJobs : [])
      setWebhooks(Array.isArray(autoRes.webhooks) ? autoRes.webhooks : [])
      setExecutions(Array.isArray(autoRes.executions) ? autoRes.executions : [])
      setBrowserState(browserRes)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się załadować automatyzacji i sesji przeglądarki.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll, refreshSignal])

  async function handleCreateCron(e: React.FormEvent) {
    e.preventDefault()
    setBusy('cron-create')
    setError(null)
    setFeedback(null)
    try {
      await apiRequest('/api/automations/cron', {
        method: 'POST',
        body: {
          name: cronName.trim(),
          intervalMinutes: Number.parseInt(cronInterval, 10) || 60,
          cronExpr: cronExpr.trim() || null,
          actionType: cronActionType,
          toolName: cronActionType === 'mcp_tool' ? cronToolName.trim() : null,
          prompt: cronActionType === 'agent_run' ? cronPrompt.trim() : null,
        },
      })
      setCronName('')
      setCronExpr('')
      await loadAll()
      setFeedback('Utworzono nowe zadanie cykliczne cron.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się utworzyć zadania cron.')
    } finally {
      setBusy(null)
    }
  }

  async function handleToggleCron(job: CronJobRecord) {
    setBusy(job.id)
    setError(null)
    try {
      await apiRequest(`/api/automations/cron/${encodeURIComponent(job.id)}`, {
        method: 'PATCH',
        body: { enabled: !job.enabled },
      })
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić stanu zadania cron.')
    } finally {
      setBusy(null)
    }
  }

  async function handleRunCronNow(id: string) {
    setBusy(id)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ outcome: { status: string; summary: string } }>(
        `/api/automations/cron/${encodeURIComponent(id)}/run`,
        { method: 'POST' },
      )
      await loadAll()
      setFeedback(`Wykonano zadanie (${res.outcome.status}): ${res.outcome.summary.slice(0, 140)}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić zadania.')
    } finally {
      setBusy(null)
    }
  }

  async function handleDeleteCron(id: string) {
    setBusy(id)
    setError(null)
    try {
      await apiRequest(`/api/automations/cron/${encodeURIComponent(id)}`, { method: 'DELETE' })
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć zadania cron.')
    } finally {
      setBusy(null)
    }
  }

  async function handleCreateWebhook(e: React.FormEvent) {
    e.preventDefault()
    setBusy('wh-create')
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ webhook: WebhookRecord; oneTimeSecret: string }>('/api/automations/webhooks', {
        method: 'POST',
        body: {
          name: whName.trim(),
          slug: whSlug.trim().toLowerCase(),
          actionType: whActionType,
          toolName: whActionType === 'mcp_tool' ? whToolName.trim() : null,
          promptTemplate: whActionType === 'agent_run' ? whPrompt.trim() : null,
        },
      })
      setCreatedWebhookSecret({ slug: res.webhook.slug, secret: res.oneTimeSecret })
      setWhName('')
      setWhSlug('')
      await loadAll()
      setFeedback(`Utworzono webhook "/api/hooks/${res.webhook.slug}". Skopiuj jednorazowy token poniżej.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się utworzyć webhooka.')
    } finally {
      setBusy(null)
    }
  }

  async function handleDeleteWebhook(id: string) {
    setBusy(id)
    setError(null)
    try {
      await apiRequest(`/api/automations/webhooks/${encodeURIComponent(id)}`, { method: 'DELETE' })
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć webhooka.')
    } finally {
      setBusy(null)
    }
  }

  async function handleStartBrowserSession(e: React.FormEvent) {
    e.preventDefault()
    setBusy('browser-start')
    setError(null)
    try {
      const res = await apiRequest<{ snapshot: BrowserInspectResult }>('/api/browser/sessions', {
        method: 'POST',
        body: { url: browserUrl.trim() },
      })
      setActiveSnapshot(res.snapshot)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić sesji przeglądarki.')
    } finally {
      setBusy(null)
    }
  }

  async function handleBrowserAction(action: 'navigate' | 'click' | 'type' | 'inspect') {
    if (!activeSnapshot) return
    setBusy(`browser-${action}`)
    setError(null)
    try {
      const res = await apiRequest<{ snapshot: BrowserInspectResult }>(
        `/api/browser/sessions/${encodeURIComponent(activeSnapshot.sessionId)}/action`,
        {
          method: 'POST',
          body: {
            action,
            url: action === 'navigate' ? browserUrl.trim() : undefined,
            selector: action === 'click' || action === 'type' ? selectorInput.trim() : undefined,
            text: action === 'type' ? typeTextInput : undefined,
          },
        },
      )
      setActiveSnapshot(res.snapshot)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Akcja przeglądarki nie powiodła się.')
    } finally {
      setBusy(null)
    }
  }

  async function handleCloseBrowserSession(id: string) {
    setBusy(id)
    setError(null)
    try {
      await apiRequest(`/api/browser/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' })
      if (activeSnapshot?.sessionId === id) setActiveSnapshot(null)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zamknąć sesji przeglądarki.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">Automatyzacje (Cron &amp; Webhooki) i Interaktywna Przeglądarka</h2>
          <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
            Cron: {cronJobs.length} · Webhooki: {webhooks.length} · Historia: {executions.length} · Sesje CDP: {browserState?.sessions.length ?? 0}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-[#0B0F17]">
            {(
              [
                ['cron', `Cron (${cronJobs.length})`],
                ['webhooks', `Webhooki Wejściowe (${webhooks.length})`],
                ['critical_webhooks', 'Powiadomienia Krytyczne MCP'],
                ['history', `Historia (${executions.length})`],
                ['browser', `Przeglądarka (${browserState?.sessions.length ?? 0})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                  tab === id
                    ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="p-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Odśwież automatyzacje"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {tab === 'critical_webhooks' && (
        <CriticalEventWebhooksPanel refreshSignal={refreshSignal} />
      )}

      {tab === 'cron' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">Zaplanowane zadania cykliczne</h3>
            </div>
            {cronJobs.length === 0 ? (
              <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
                Brak zadań cron. Utwórz harmonogram po prawej stronie, aby okresowo uruchamiać narzędzia MCP lub agenta AI.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {cronJobs.map((job) => (
                  <div key={job.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="text-xs font-semibold">{job.name}</span>
                        <span className={`text-[11px] font-mono ${job.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                          {job.enabled ? 'aktywny' : 'wstrzymany'}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Harmonogram: {job.cronExpr || `co ${job.intervalMinutes} min`} · Cel: {job.actionType === 'mcp_tool' ? job.toolName : 'agent_run'} · Wykonań: {job.runCount}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Następne: {formatTimestamp(job.nextRunAt)} · Ostatnie: {formatTimestamp(job.lastRunAt)} ({job.lastStatus})
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busy === job.id}
                        onClick={() => void handleRunCronNow(job.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>Uruchom</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy === job.id}
                        onClick={() => void handleToggleCron(job)}
                        className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {job.enabled ? 'Pauza' : 'Wznów'}
                      </button>
                      <button
                        type="button"
                        disabled={busy === job.id}
                        onClick={() => void handleDeleteCron(job.id)}
                        className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        aria-label={`Usuń zadanie ${job.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <form
            onSubmit={(e) => void handleCreateCron(e)}
            className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold">Nowe zadanie cykliczne</h3>
            <div>
              <label htmlFor="cron-name" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                Nazwa zadania
              </label>
              <input
                id="cron-name"
                required
                value={cronName}
                onChange={(e) => setCronName(e.target.value)}
                placeholder="np. Audyt repozytorium co godzinę"
                className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cron-interval" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                  Interwał (minuty)
                </label>
                <input
                  id="cron-interval"
                  type="number"
                  min={1}
                  max={10080}
                  value={cronInterval}
                  onChange={(e) => setCronInterval(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label htmlFor="cron-expr" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                  Lub wyrażenie cron (5 pól)
                </label>
                <input
                  id="cron-expr"
                  value={cronExpr}
                  onChange={(e) => setCronExpr(e.target.value)}
                  placeholder="*/30 * * * *"
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>
            <div>
              <label htmlFor="cron-action" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                Typ akcji
              </label>
              <select
                id="cron-action"
                value={cronActionType}
                onChange={(e) => setCronActionType(e.target.value as 'mcp_tool' | 'agent_run')}
                className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="mcp_tool">Wywołanie narzędzia MCP</option>
                <option value="agent_run">Uruchomienie agenta AI (Gemini)</option>
              </select>
            </div>
            {cronActionType === 'mcp_tool' ? (
              <div>
                <label htmlFor="cron-tool" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                  Nazwa narzędzia MCP
                </label>
                <input
                  id="cron-tool"
                  required
                  value={cronToolName}
                  onChange={(e) => setCronToolName(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="cron-prompt" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                  Prompt dla agenta
                </label>
                <textarea
                  id="cron-prompt"
                  required
                  rows={3}
                  value={cronPrompt}
                  onChange={(e) => setCronPrompt(e.target.value)}
                  placeholder="Sprawdź status Git i zaktualizuj otwarte zadania…"
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            )}
            <button
              type="submit"
              disabled={busy === 'cron-create'}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Dodaj harmonogram</span>
            </button>
          </form>
        </div>
      )}

      {tab === 'webhooks' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            {createdWebhookSecret && (
              <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 space-y-2 text-xs">
                <p className="font-semibold text-amber-900 dark:text-amber-300">
                  Jednorazowy token webhooka /api/hooks/{createdWebhookSecret.slug}
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 p-2 rounded bg-slate-900 text-slate-100 font-mono break-all">
                    {createdWebhookSecret.secret}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyTextSafe(createdWebhookSecret.secret)}
                    className="px-2.5 py-2 rounded border border-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="font-mono text-[11px] text-amber-800 dark:text-amber-400 break-all">
                  curl -X POST &quot;{window.location.origin}/api/hooks/{createdWebhookSecret.slug}&quot; -H &quot;Content-Type: application/json&quot; -H &quot;X-Webhook-Token: {createdWebhookSecret.secret}&quot; -d &apos;&#123;&quot;title&quot;:&quot;Zdarzenie z webhooka&quot;&#125;&apos;
                </p>
              </div>
            )}

            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold">Aktywne punkty wejścia webhooków</h3>
              </div>
              {webhooks.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
                  Brak skonfigurowanych webhooków. Utwórz webhook po prawej stronie, aby zewnętrzne systemy mogły wyzwalać narzędzia MCP lub agenta.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {webhooks.map((wh) => (
                    <div key={wh.id} className="p-4 flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <Webhook className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="text-xs font-semibold">{wh.name}</span>
                        </div>
                        <p className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                          POST /api/hooks/{wh.slug}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          Cel: {wh.actionType === 'mcp_tool' ? wh.toolName : 'agent_run'} · Wywołań: {wh.triggerCount} · Prefiks tokenu: {wh.secretPrefix}… · Ostatnie: {formatTimestamp(wh.lastTriggeredAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy === wh.id}
                        onClick={() => void handleDeleteWebhook(wh.id)}
                        className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        aria-label={`Usuń webhook ${wh.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <form
            onSubmit={(e) => void handleCreateWebhook(e)}
            className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold">Nowy przychodzący webhook</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="wh-name" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                  Nazwa
                </label>
                <input
                  id="wh-name"
                  required
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  placeholder="np. Alerty CI/CD"
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label htmlFor="wh-slug" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                  Slug URL
                </label>
                <input
                  id="wh-slug"
                  required
                  value={whSlug}
                  onChange={(e) => setWhSlug(e.target.value)}
                  placeholder="ci-alerts"
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>
            <div>
              <label htmlFor="wh-action" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                Typ akcji
              </label>
              <select
                id="wh-action"
                value={whActionType}
                onChange={(e) => setWhActionType(e.target.value as 'mcp_tool' | 'agent_run')}
                className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="mcp_tool">Wywołanie narzędzia MCP</option>
                <option value="agent_run">Uruchomienie agenta AI</option>
              </select>
            </div>
            {whActionType === 'mcp_tool' ? (
              <div>
                <label htmlFor="wh-tool" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                  Nazwa narzędzia MCP
                </label>
                <input
                  id="wh-tool"
                  required
                  value={whToolName}
                  onChange={(e) => setWhToolName(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="wh-prompt" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                  Szablon promptu (użyj {'{{payload}}'})
                </label>
                <textarea
                  id="wh-prompt"
                  required
                  rows={3}
                  value={whPrompt}
                  onChange={(e) => setWhPrompt(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            )}
            <button
              type="submit"
              disabled={busy === 'wh-create'}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Wygeneruj webhook</span>
            </button>
          </form>
        </div>
      )}

      {tab === 'history' && (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold">Historia uruchomień automatyzacji</h3>
          </div>
          {executions.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">Brak zarejestrowanych wykonań cron lub webhooków.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-5 font-medium">Źródło</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium">Podsumowanie</th>
                    <th className="py-2.5 px-4 font-medium text-right">Czas</th>
                    <th className="py-2.5 px-5 font-medium text-right">Data</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {executions.map((ex) => (
                    <tr key={ex.id}>
                      <td className="py-2.5 px-5 font-mono">
                        {ex.sourceType} · {ex.sourceName}
                      </td>
                      <td className={`py-2.5 px-4 font-mono ${ex.status === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                        {ex.status}
                      </td>
                      <td className="py-2.5 px-4 max-w-md truncate text-slate-600 dark:text-slate-300">{ex.summary}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right">{ex.durationMs} ms</td>
                      <td className="py-2.5 px-5 font-mono tabular-nums text-right text-slate-500 dark:text-slate-400">
                        {formatTimestamp(ex.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'browser' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-4">
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h3 className="text-sm font-semibold">Silnik Przeglądarki CDP</h3>
              </div>
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                Status hosta:{' '}
                <span className={browserState?.browserAvailable ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                  {browserState?.browserAvailable ? `dostępny (${browserState.browserVersion ?? browserState.browserCommand})` : 'brak binarium Chromium'}
                </span>
              </p>
              {browserState?.browserHint && (
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{browserState.browserHint}</p>
              )}

              <form onSubmit={(e) => void handleStartBrowserSession(e)} className="pt-2 space-y-2.5">
                <label htmlFor="cdp-url" className="block text-xs text-slate-600 dark:text-slate-300">
                  Otwórz nową interaktywną sesję (http/https)
                </label>
                <div className="flex gap-2">
                  <input
                    id="cdp-url"
                    required
                    type="url"
                    value={browserUrl}
                    onChange={(e) => setBrowserUrl(e.target.value)}
                    className="flex-1 px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                  <button
                    type="submit"
                    disabled={busy === 'browser-start' || !browserState?.browserAvailable}
                    className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                  >
                    Start
                  </button>
                </div>
              </form>
            </section>

            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold">Aktywne sesje ({browserState?.sessions.length ?? 0})</h3>
              </div>
              {(browserState?.sessions.length ?? 0) === 0 ? (
                <p className="p-5 text-xs text-slate-500 dark:text-slate-400">Brak otwartych sesji przeglądarki.</p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {browserState!.sessions.map((s) => (
                    <div key={s.id} className="p-4 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-mono font-semibold truncate">{s.id}</p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">{s.url}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCloseBrowserSession(s.id)}
                        className="px-2.5 py-1 text-[11px] rounded border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 cursor-pointer"
                      >
                        Zamknij
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            {!activeSnapshot ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Uruchom sesję przeglądarki po lewej stronie lub wywołaj narzędzie <code className="font-mono">browser_session_start</code>, aby klikać elementy, wypełniać formularze i analizować strukturę DOM.
              </p>
            ) : (
              <>
                <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-semibold">{activeSnapshot.title || activeSnapshot.url}</h3>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">{activeSnapshot.url}</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={selectorInput}
                    onChange={(e) => setSelectorInput(e.target.value)}
                    placeholder="Selektor CSS (np. #submit)"
                    className="px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                  <input
                    type="text"
                    value={typeTextInput}
                    onChange={(e) => setTypeTextInput(e.target.value)}
                    placeholder="Tekst do wpisania (opcjonalnie)"
                    className="px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void handleBrowserAction('click')}
                    className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Kliknij selektor
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void handleBrowserAction('type')}
                    className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Wpisz tekst
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void handleBrowserAction('inspect')}
                    className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Odśwież DOM
                  </button>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-medium">Interaktywne elementy DOM ({activeSnapshot.interactiveElements.length})</p>
                  <div className="max-h-48 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                    {activeSnapshot.interactiveElements.map((el, i) => (
                      <button
                        key={`${el.selector}-${i}`}
                        type="button"
                        onClick={() => setSelectorInput(el.selector)}
                        className="w-full px-3 py-1.5 text-left text-[11px] hover:bg-slate-50 dark:hover:bg-slate-800/40 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="font-mono text-blue-600 dark:text-blue-400 truncate">{el.selector}</span>
                        <span className="text-slate-500 dark:text-slate-400 truncate">{el.text || el.tag}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-56 whitespace-pre-wrap">
                  {activeSnapshot.text}
                </pre>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
