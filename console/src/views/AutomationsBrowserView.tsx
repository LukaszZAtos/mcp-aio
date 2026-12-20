import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { ROUTE_TABS, type AutomationTabId } from '../lib/view-tabs'
import { useUrlTab } from '../lib/view-state'
import { Clock, Copy, Globe, Play, Plus, RefreshCw, Trash2, Webhook } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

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
  // The open tab lives in `?tab=`; a click replaces the URL, so Back stays on
  // the route rather than walking through tabs.
  const [tab, setTab] = useUrlTab<AutomationTabId>(ROUTE_TABS.automations, 'cron')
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
  const [whPrompt, setWhPrompt] = useState(__t('przeanalizuj-zdarzenie-webhook-payload-ja3mx7'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaladowac-automatyzacji-n5k1s7'))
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
      setFeedback(__t('utworzono-nowe-zadanie-cykliczne-cron-9d64f9'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-utworzyc-zadania-y51j0u'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zmienic-stanu-ozmbz7'))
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
      setFeedback(__t('wykonano-zadanie-0-1-i5p6dr', { 0: res.outcome.status, 1: res.outcome.summary.slice(0, 140) }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-zadania-glowpe'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-zadania-0y7796'))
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
      setFeedback(__t('utworzono-webhook-api-hooks-0-nflf1h', { 0: res.webhook.slug }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-utworzyc-webhooka-uhnb8c'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-webhooka-g6zftk'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-sesji-pwiddq'))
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
      setError(err instanceof Error ? err.message : __t('akcja-przegladarki-nie-powiodla-sie-moq28p'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zamknac-sesji-87xs0e'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-surface border border-line rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">{__t('automatyzacje-cron-webhooki-i-interaktywna-3zkcfb')}</h2>
          <p className="text-xs font-mono tabular-nums text-muted-ink mt-0.5">
            {__t('cron-ux4iuh')}{' '}{cronJobs.length} {__t('webhooki-fzu9ek')}{' '}{webhooks.length} {__t('historia-7dcup5')}{' '}{executions.length} {__t('sesje-cdp-0vko9f')}{' '}{browserState?.sessions.length ?? 0}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-raised">
            {(
              [
                ['cron', `Cron (${cronJobs.length})`],
                ['webhooks', __t('webhooki-0-xli0rc', { 0: webhooks.length })],
                ['history', __t('historia-0-541uzb', { 0: executions.length })],
                ['browser', __t('przegladarka-0-h98ijq', { 0: browserState?.sessions.length ?? 0 })],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                  tab === id
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-ink hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="p-2 rounded-md border border-line hover:bg-raised cursor-pointer"
            aria-label={__t('odswiez-automatyzacje-ohynpj')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadAll()}
        />
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink">
          {feedback}
        </div>
      )}

      {tab === 'cron' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 bg-surface border border-line rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-line">
              <h3 className="text-sm font-semibold">{__t('zaplanowane-zadania-cykliczne-054nox')}</h3>
            </div>
            {cronJobs.length === 0 ? (
              <p className="p-6 text-xs text-muted-ink">
                {__t('brak-zadan-cron-utworz-harmonogram-tjlsqf')}</p>
            ) : (
              <div className="divide-y divide-line">
                {cronJobs.map((job) => (
                  <div key={job.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5 text-muted-ink shrink-0" />
                        <span className="text-xs font-semibold">{job.name}</span>
                        <span className={`text-xs font-mono ${job.enabled ? 'text-ok' : 'text-muted-ink'}`}>
                          {job.enabled ? __t('aktywny-tu7p0i') : __t('wstrzymany-0exgjr')}
                        </span>
                      </div>
                      <p className="text-xs font-mono tabular-nums text-muted-ink">
                        {__t('harmonogram-6rib7q')}{' '}{job.cronExpr || __t('co-0-min-93il8t', { 0: job.intervalMinutes })} {__t('cel-nbq6ds')}{' '}{job.actionType === 'mcp_tool' ? job.toolName : 'agent_run'} {__t('wykonan-g7d6i3')}{' '}{job.runCount}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-muted-ink">
                        {__t('nastepne-pgi96n')}{' '}{formatTimestamp(job.nextRunAt)} {__t('ostatnie-m9bsxb')}{' '}{formatTimestamp(job.lastRunAt)} ({job.lastStatus})
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busy === job.id}
                        onClick={() => void handleRunCronNow(job.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border border-line hover:bg-raised cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>{__t('uruchom-uzlkvi')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy === job.id}
                        onClick={() => void handleToggleCron(job)}
                        className="px-2.5 py-1.5 text-xs rounded border border-line hover:bg-raised cursor-pointer"
                      >
                        {job.enabled ? __t('pauza-eoh9zw') : __t('wznow-wwfy5c')}
                      </button>
                      <button
                        type="button"
                        disabled={busy === job.id}
                        onClick={() => void handleDeleteCron(job.id)}
                        className="p-1.5 rounded border border-line text-ink hover:bg-danger-soft cursor-pointer"
                        aria-label={__t('usun-zadanie-0-boaaao', { 0: job.name })}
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
            className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold">{__t('nowe-zadanie-cykliczne-7s3hue')}</h3>
            <div>
              <label htmlFor="cron-name" className="block text-xs text-ink mb-1">
                {__t('nazwa-zadania-laqumc')}</label>
              <input aria-label={__t('odswiez-automatyzacje-ohynpj')}
                id="cron-name"
                required
                value={cronName}
                onChange={(e) => setCronName(e.target.value)}
                placeholder={__t('np-audyt-repozytorium-co-godzine-xafd5h')}
                className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cron-interval" className="block text-xs text-ink mb-1">
                  {__t('interwal-minuty-8tol94')}</label>
                <input aria-label={__t('interwal-minuty-8tol94')}
                  id="cron-interval"
                  type="number"
                  min={1}
                  max={10080}
                  value={cronInterval}
                  onChange={(e) => setCronInterval(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>
              <div>
                <label htmlFor="cron-expr" className="block text-xs text-ink mb-1">
                  {__t('lub-wyrazenie-cron-5-pol-2lobsp')}</label>
                <input aria-label={__t('lub-wyrazenie-cron-5-pol-2lobsp')}
                  id="cron-expr"
                  value={cronExpr}
                  onChange={(e) => setCronExpr(e.target.value)}
                  placeholder="*/30 * * * *"
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>
            </div>
            <div>
              <label htmlFor="cron-action" className="block text-xs text-ink mb-1">
                {__t('typ-akcji-396xau')}</label>
              <select aria-label={__t('typ-akcji-396xau')}
                id="cron-action"
                value={cronActionType}
                onChange={(e) => setCronActionType(e.target.value as 'mcp_tool' | 'agent_run')}
                className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
              >
                <option value="mcp_tool">{__t('wywolanie-narzedzia-mcp-chb4ka')}</option>
                <option value="agent_run">{__t('uruchomienie-agenta-ai-gemini-qlp4ns')}</option>
              </select>
            </div>
            {cronActionType === 'mcp_tool' ? (
              <div>
                <label htmlFor="cron-tool" className="block text-xs text-ink mb-1">
                  {__t('nazwa-narzedzia-mcp-voeumm')}</label>
                <input aria-label={__t('nazwa-narzedzia-mcp-voeumm')}
                  id="cron-tool"
                  required
                  value={cronToolName}
                  onChange={(e) => setCronToolName(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="cron-prompt" className="block text-xs text-ink mb-1">
                  {__t('prompt-dla-agenta-8w5na0')}</label>
                <textarea aria-label={__t('prompt-dla-agenta-8w5na0')}
                  id="cron-prompt"
                  required
                  rows={3}
                  value={cronPrompt}
                  onChange={(e) => setCronPrompt(e.target.value)}
                  placeholder={__t('sprawdz-status-git-i-zaktualizuj-dkewvt')}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>
            )}
            <button
              type="submit"
              disabled={busy === 'cron-create'}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{__t('dodaj-harmonogram-frj8ss')}</span>
            </button>
          </form>
        </div>
      )}

      {tab === 'webhooks' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            {createdWebhookSecret && (
              <div className="p-4 rounded-lg bg-warn-soft border border-warn-soft space-y-2 text-xs">
                <p className="font-semibold text-warn">
                  {__t('jednorazowy-token-webhooka-api-hooks-kb5eap')}{createdWebhookSecret.slug}
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 p-2 rounded bg-raised text-ink font-mono break-all">
                    {createdWebhookSecret.secret}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyTextSafe(createdWebhookSecret.secret)}
                    className="px-2.5 py-2 rounded border border-warn hover:bg-warn-soft cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="font-mono text-xs text-warn break-all">
                  curl -X POST &quot;{window.location.origin}/api/hooks/{createdWebhookSecret.slug}&quot; -H &quot;Content-Type: application/json&quot; -H &quot;X-Webhook-Token: {createdWebhookSecret.secret}{__t('d-123-title-zdarzenie-z-uxwybc')}{' '}</p>
              </div>
            )}

            <section className="bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-line">
                <h3 className="text-sm font-semibold">{__t('aktywne-punkty-wejscia-webhookow-5r392s')}</h3>
              </div>
              {webhooks.length === 0 ? (
                <p className="p-6 text-xs text-muted-ink">
                  {__t('brak-skonfigurowanych-webhookow-utworz-webhook-w74vi2')}</p>
              ) : (
                <div className="divide-y divide-line">
                  {webhooks.map((wh) => (
                    <div key={wh.id} className="p-4 flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <Webhook className="w-3.5 h-3.5 text-muted-ink shrink-0" />
                          <span className="text-xs font-semibold">{wh.name}</span>
                        </div>
                        <p className="text-xs font-mono text-accent">
                          POST /api/hooks/{wh.slug}
                        </p>
                        <p className="text-xs font-mono tabular-nums text-muted-ink">
                          {__t('cel-4sqann')}{' '}{wh.actionType === 'mcp_tool' ? wh.toolName : 'agent_run'} {__t('wywolan-5czz8r')}{' '}{wh.triggerCount} {__t('prefiks-tokenu-g2kzvi')}{' '}{wh.secretPrefix}{__t('ostatnie-830p8d')}{' '}{formatTimestamp(wh.lastTriggeredAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy === wh.id}
                        onClick={() => void handleDeleteWebhook(wh.id)}
                        className="p-1.5 rounded border border-line text-ink hover:bg-danger-soft cursor-pointer"
                        aria-label={__t('usun-webhook-0-9mrfbj', { 0: wh.name })}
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
            className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold">{__t('nowy-przychodzacy-webhook-2sm45d')}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="wh-name" className="block text-xs text-ink mb-1">
                  {__t('nazwa-ofkwym')}</label>
                <input aria-label={__t('usun-webhook-0-9mrfbj')}
                  id="wh-name"
                  required
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  placeholder={__t('np-alerty-ci-cd-iutmtm')}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>
              <div>
                <label htmlFor="wh-slug" className="block text-xs text-ink mb-1">
                  {__t('slug-url-ktpkpv')}</label>
                <input
                  id="wh-slug"
                  required
                  value={whSlug}
                  onChange={(e) => setWhSlug(e.target.value)}
                  placeholder="ci-alerts"
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>
            </div>
            <div>
              <label htmlFor="wh-action" className="block text-xs text-ink mb-1">
                {__t('typ-akcji-396xau')}</label>
              <select aria-label={__t('typ-akcji-396xau')}
                id="wh-action"
                value={whActionType}
                onChange={(e) => setWhActionType(e.target.value as 'mcp_tool' | 'agent_run')}
                className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
              >
                <option value="mcp_tool">{__t('wywolanie-narzedzia-mcp-chb4ka')}</option>
                <option value="agent_run">{__t('uruchomienie-agenta-ai-jbkzo2')}</option>
              </select>
            </div>
            {whActionType === 'mcp_tool' ? (
              <div>
                <label htmlFor="wh-tool" className="block text-xs text-ink mb-1">
                  {__t('nazwa-narzedzia-mcp-voeumm')}</label>
                <input aria-label={__t('nazwa-narzedzia-mcp-voeumm')}
                  id="wh-tool"
                  required
                  value={whToolName}
                  onChange={(e) => setWhToolName(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="wh-prompt" className="block text-xs text-ink mb-1">
                  {__t('szablon-promptu-uzyj-i7eo2z')}{' '}{'{{payload}}'})
                </label>
                <textarea
                  id="wh-prompt"
                  required
                  rows={3}
                  value={whPrompt}
                  onChange={(e) => setWhPrompt(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>
            )}
            <button
              type="submit"
              disabled={busy === 'wh-create'}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{__t('wygeneruj-webhook-ibtto4')}</span>
            </button>
          </form>
        </div>
      )}

      {tab === 'history' && (
        <section className="bg-surface border border-line rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line">
            <h3 className="text-sm font-semibold">{__t('historia-uruchomien-automatyzacji-uujfk2')}</h3>
          </div>
          {executions.length === 0 ? (
            <p className="p-6 text-xs text-muted-ink">{__t('brak-zarejestrowanych-wykonan-cron-lub-kr793r')}</p>
          ) : (
            <div tabIndex={0} className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line text-muted-ink">
                    <th className="py-2.5 px-5 font-medium">{__t('zrodlo-xcky0e')}</th>
                    <th className="py-2.5 px-4 font-medium">{__t('status-03pd73')}</th>
                    <th className="py-2.5 px-4 font-medium">{__t('podsumowanie-qfyaeg')}</th>
                    <th className="py-2.5 px-4 font-medium text-right">{__t('czas-xlq0t4')}</th>
                    <th className="py-2.5 px-5 font-medium text-right">{__t('data-hki9qd')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {executions.map((ex) => (
                    <tr key={ex.id}>
                      <td className="py-2.5 px-5 font-mono">
                        {ex.sourceType} · {ex.sourceName}
                      </td>
                      <td className={`py-2.5 px-4 font-mono ${ex.status === 'ok' ? 'text-ok' : 'text-danger'}`}>
                        {ex.status}
                      </td>
                      <td className="py-2.5 px-4 max-w-md truncate text-ink">{ex.summary}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right">{ex.durationMs} ms</td>
                      <td className="py-2.5 px-5 font-mono tabular-nums text-right text-muted-ink">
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
            <section className="bg-surface border border-line rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-accent" />
                <h3 className="text-sm font-semibold">{__t('silnik-przegladarki-cdp-iyr63a')}</h3>
              </div>
              <p className="text-xs font-mono text-muted-ink">
                {__t('status-hosta-xfcr4o')}{' '}
                <span className={browserState?.browserAvailable ? 'text-ok' : 'text-warn'}>
                  {browserState?.browserAvailable ? __t('dostepny-0-v6bufa', { 0: browserState.browserVersion ?? browserState.browserCommand }) : __t('brak-binarium-chromium-bdo1s4')}
                </span>
              </p>
              {browserState?.browserHint && (
                <p className="text-xs text-muted-ink leading-relaxed">{browserState.browserHint}</p>
              )}

              <form onSubmit={(e) => void handleStartBrowserSession(e)} className="pt-2 space-y-2.5">
                <label htmlFor="cdp-url" className="block text-xs text-ink">
                  {__t('otworz-nowa-interaktywna-sesje-http-8q3mhn')}</label>
                <div className="flex gap-2">
                  <input aria-label={__t('otworz-nowa-interaktywna-sesje-http-8q3mhn')}
                    id="cdp-url"
                    required
                    type="url"
                    value={browserUrl}
                    onChange={(e) => setBrowserUrl(e.target.value)}
                    className="flex-1 px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                  <button
                    type="submit"
                    disabled={busy === 'browser-start' || !browserState?.browserAvailable}
                    className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                  >
                    {__t('uruchom-uzlkvi')}</button>
                </div>
              </form>
            </section>

            <section className="bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-line">
                <h3 className="text-sm font-semibold">{__t('aktywne-sesje-fi7niy')}{browserState?.sessions.length ?? 0})</h3>
              </div>
              {(browserState?.sessions.length ?? 0) === 0 ? (
                <p className="p-5 text-xs text-muted-ink">{__t('brak-otwartych-sesji-przegladarki-39brvu')}</p>
              ) : (
                <div className="divide-y divide-line">
                  {browserState!.sessions.map((s) => (
                    <div key={s.id} className="p-4 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-mono font-semibold truncate">{s.id}</p>
                        <p className="text-xs font-mono text-muted-ink truncate">{s.url}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCloseBrowserSession(s.id)}
                        className="px-2.5 py-1 text-xs rounded border border-danger text-danger cursor-pointer"
                      >
                        {__t('zamknij-0pdbt5')}</button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-4">
            {!activeSnapshot ? (
              <p className="text-xs text-muted-ink">
                {__t('uruchom-sesje-przegladarki-po-lewej-s4u3mq')}{' '}<code className="font-mono">browser_session_start</code>{__t('aby-klikac-elementy-wypelniac-formularze-952e3f')}{' '}</p>
            ) : (
              <>
                <div className="pb-3 border-b border-line">
                  <h3 className="text-sm font-semibold">{activeSnapshot.title || activeSnapshot.url}</h3>
                  <p className="text-xs font-mono text-muted-ink truncate">{activeSnapshot.url}</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={selectorInput}
                    onChange={(e) => setSelectorInput(e.target.value)}
                    placeholder={__t('selektor-css-np-submit-80hscb')}
                    className="px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                  <input
                    type="text"
                    value={typeTextInput}
                    onChange={(e) => setTypeTextInput(e.target.value)}
                    placeholder={__t('tekst-do-wpisania-opcjonalnie-ierczc')}
                    className="px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void handleBrowserAction('click')}
                    className="px-3 py-1.5 text-xs rounded border border-line hover:bg-raised cursor-pointer"
                  >
                    {__t('kliknij-selektor-wqgef4')}</button>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void handleBrowserAction('type')}
                    className="px-3 py-1.5 text-xs rounded border border-line hover:bg-raised cursor-pointer"
                  >
                    {__t('wpisz-tekst-e1cg2r')}</button>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void handleBrowserAction('inspect')}
                    className="px-3 py-1.5 text-xs rounded border border-line hover:bg-raised cursor-pointer"
                  >
                    {__t('odswiez-dom-x6ap1m')}</button>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-medium">{__t('interaktywne-elementy-dom-1qvrl9')}{activeSnapshot.interactiveElements.length})</p>
                  <div className="max-h-48 overflow-y-auto divide-y divide-line border border-line rounded-md">
                    {activeSnapshot.interactiveElements.map((el, i) => (
                      <button
                        key={`${el.selector}-${i}`}
                        type="button"
                        onClick={() => setSelectorInput(el.selector)}
                        className="w-full px-3 py-1.5 text-left text-xs hover:bg-raised flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="font-mono text-accent truncate">{el.selector}</span>
                        <span className="text-muted-ink truncate">{el.text || el.tag}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto max-h-56 whitespace-pre-wrap">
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
