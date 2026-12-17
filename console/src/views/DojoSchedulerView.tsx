import { __t } from '../lib/i18n'
import {
  CalendarClock,
  Compass,
  Pause,
  Play,
  Plus,
  RefreshCw,
  TimerReset,
  Trash2,
  WifiOff,
  Zap,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  DojoScheduledTaskRecord,
  DojoScheduleLastStatus,
  DojoSchedulerListResponse,
  NavSection,
  WorkstreamPriority,
} from '../types'

interface DojoSchedulerViewProps {
  initialProjectId?: string | null
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

const CRON_PRESETS = [
  { label: __t('co-15-minut-15-3he6dy'), value: '*/15 * * * *' },
  { label: __t('co-godzine-0-qpn5eq'), value: '0 * * * *' },
  { label: __t('r130.cronDaily'), value: '0 2 * * *' },
  { label: __t('wlasny-interwal-minutowy-094bab'), value: '' },
]

const STATUS_META: Record<DojoScheduleLastStatus, { label: string; colorClass: string }> = {
  idle: { label: __t('oczekuje-50z1eb'), colorClass: 'text-ink' },
  running: { label: __t('w-toku-9dycib'), colorClass: 'text-accent' },
  succeeded: { label: __t('sukces-c1rt3f'), colorClass: 'text-ok' },
  failed: { label: __t('blad-nm8izw'), colorClass: 'text-danger' },
  skipped_paused: { label: __t('pominieto-wstrzymany-0olo2s'), colorClass: 'text-warn' },
  skipped_budget: { label: __t('pominieto-limit-governor-rtpfin'), colorClass: 'text-warn' },
}

export function DojoSchedulerView({
  initialProjectId,
  refreshSignal,
  onNavigate,
}: DojoSchedulerViewProps) {
  const [data, setData] = useState<DojoSchedulerListResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [projectFilter, setProjectFilter] = useState<string>(initialProjectId ?? '')
  const [showCreateForm, setShowCreateForm] = useState(false)

  // Create form state
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [cronPreset, setCronPreset] = useState('*/15 * * * *')
  const [cronExpr, setCronExpr] = useState('*/15 * * * *')
  const [intervalMinutes, setIntervalMinutes] = useState(30)
  const [prompt, setPrompt] = useState(
    __t('sprawdz-stan-przypisanego-workstreamu-przez-c5qppq'),
  )
  const [projectId, setProjectId] = useState(initialProjectId ?? '')
  const [workstreamId, setWorkstreamId] = useState('')
  const [skillSlug, setSkillSlug] = useState('')
  const [priority, setPriority] = useState<WorkstreamPriority>('normal')
  const [maxSteps, setMaxSteps] = useState(8)
  const [maxTokenBudget, setMaxTokenBudget] = useState(24000)
  const [creating, setCreating] = useState(false)
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null)
  const [tickBusy, setTickBusy] = useState(false)

  useEffect(() => {
    if (initialProjectId) {
      setProjectFilter(initialProjectId)
      setProjectId(initialProjectId)
    }
  }, [initialProjectId])

  const loadScheduler = useCallback(async () => {
    setLoading(true)
    try {
      const qs = projectFilter.trim() ? `?projectId=${encodeURIComponent(projectFilter.trim())}` : ''
      const res = await apiRequest<DojoSchedulerListResponse>(`/api/dojo-scheduler/tasks${qs}`)
      setData(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-harmonogramu-p924iw'))
    } finally {
      setLoading(false)
    }
  }, [projectFilter])

  useEffect(() => {
    void loadScheduler()
  }, [loadScheduler, refreshSignal])

  const selectedProjectWorkstreams = useMemo(() => {
    if (!projectId || !data) return []
    return data.orchestratorProjects.find((p) => p.id === projectId)?.workstreams ?? []
  }, [projectId, data])

  async function handleCreateTask(e: FormEvent) {
    e.preventDefault()
    if (!name.trim() || !prompt.trim()) return
    setCreating(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ task: DojoScheduledTaskRecord }>('/api/dojo-scheduler/tasks', {
        method: 'POST',
        body: {
          name: name.trim(),
          description: description.trim() || undefined,
          cronExpr: cronExpr.trim() ? cronExpr.trim() : null,
          intervalMinutes,
          prompt: prompt.trim(),
          skillSlug: skillSlug || null,
          projectId: projectId || null,
          workstreamId: workstreamId || null,
          priority,
          maxSteps,
          maxTokenBudget,
          enabled: true,
        },
      })
      setFeedback(__t('zarejestrowano-trwale-zadanie-dojo-0-hhjzv8', { 0: res.task.name, 1: res.task.id }))
      setName('')
      setDescription('')
      setShowCreateForm(false)
      await loadScheduler()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-utworzyc-zadania-wyzdvs'))
    } finally {
      setCreating(false)
    }
  }

  async function handleToggle(task: DojoScheduledTaskRecord) {
    setBusyTaskId(task.id)
    setError(null)
    try {
      await apiRequest(`/api/dojo-scheduler/tasks/${encodeURIComponent(task.id)}`, {
        method: 'PATCH',
        body: { enabled: !task.enabled },
      })
      await loadScheduler()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zmienic-stanu-espc3h'))
    } finally {
      setBusyTaskId(null)
    }
  }

  async function handleTriggerNow(task: DojoScheduledTaskRecord) {
    setBusyTaskId(task.id)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ runId: string | null; skipped: boolean; execution: { summary: string } }>(
        `/api/dojo-scheduler/tasks/${encodeURIComponent(task.id)}/trigger`,
        { method: 'POST' },
      )
      setFeedback(res.execution.summary)
      await loadScheduler()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-zaplanowanego-wxjuca'))
    } finally {
      setBusyTaskId(null)
    }
  }

  async function handleRunDueTick() {
    setTickBusy(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ triggered: Array<{ task: { name: string } | null }> }>(
        '/api/dojo-scheduler/tick',
        { method: 'POST' },
      )
      setFeedback(
        res.triggered.length > 0
          ? __t('orkiestrator-wyzwolil-0-zaleglych-naleznych-gat1ij', { 0: res.triggered.length })
          : __t('brak-zadan-z-przekroczonym-terminem-t21jj9'),
      )
      await loadScheduler()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-oceny-harmonogramu-k1ek1g'))
    } finally {
      setTickBusy(false)
    }
  }

  async function handleDelete(task: DojoScheduledTaskRecord) {
    setBusyTaskId(task.id)
    setError(null)
    try {
      await apiRequest(`/api/dojo-scheduler/tasks/${encodeURIComponent(task.id)}`, {
        method: 'DELETE',
      })
      setFeedback(__t('usunieto-zadanie-0-25bxtt', { 0: task.name }))
      await loadScheduler()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-zadania-nwfjrq'))
    } finally {
      setBusyTaskId(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-accent shrink-0" />
              <h2 className="text-sm font-semibold">
                {__t('harmonogram-zadan-dojo-trwale-zadania-vrdbwv')}</h2>
            </div>
            <p className="text-xs text-ink">
              {__t('agenty-przez-mcp-b7x40o')}{' '}<span className="font-mono">dojo_schedule_create</span>{__t('oraz-operator-moga-rejestrowac-cykliczne-29bkl9')}{' '}</p>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRunDueTick()}
              disabled={tickBusy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
            >
              <TimerReset className="w-3.5 h-3.5" />
              {tickBusy ? __t('r130.checking') : __t('sprawdz-nalezne-teraz-u011bx')}
            </button>
            <button
              type="button"
              onClick={() => void loadScheduler()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {__t('odswiez-rx68qi')}{' '}</button>
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {showCreateForm ? __t('zamknij-formularz-u5j0zn') : __t('nowe-zadanie-cykliczne-dojo-jkh7t4')}
            </button>
          </div>
        </div>

        {/* Service Status & Project Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-line text-xs">
          <div className="flex flex-wrap items-center gap-3 text-ink font-mono tabular-nums">
            <span>
              {__t('petla-tla-serwera-n3mzff')}{' '}
              <strong className={data?.schedulerLoopActive ? 'text-ok' : 'text-warn'}>
                {data?.schedulerLoopActive ? __t('aktywna-co-15s-5q6k2a') : __t('wstrzymana-b3vwhr')}
              </strong>
            </span>
            <span>·</span>
            <span>{__t('aktywne-zadania-pvj1ay')}{' '}{(data?.tasks ?? []).filter((t) => t.enabled).length}/{data?.tasks.length ?? 0}</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <WifiOff className="w-3.5 h-3.5" />
              {__t('wykonania-offline-s6tnwt')}{' '}
              {(data?.tasks ?? []).reduce((acc, t) => acc + t.offlineRunCount, 0)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="dsched-proj-filter" className="text-ink">
              {__t('projekt-orkiestratora-w9szb2')}</label>
            <select aria-label={__t('co-15-minut-15-3he6dy')}
              id="dsched-proj-filter"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
            >
              <option value="">{__t('wszystkie-zadania-i-projekty-qsl2sv')}</option>
              {(data?.orchestratorProjects ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.status})
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-danger-soft border border-danger-soft text-xs text-ink flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {/* Create Persistent Scheduled Dojo Task Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateTask}
          className="bg-surface border border-line rounded-lg p-5 space-y-4"
        >
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
            {__t('rejestracja-trwalego-zadania-dojo-w-drvzt4')}</h3>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-5">
              <label htmlFor="dsched-name" className="block text-xs font-medium mb-1">
                {__t('nazwa-zadania-laqumc')}</label>
              <input aria-label={__t('nazwa-zadania-laqumc')}
                id="dsched-name"
                type="text"
                required
                placeholder={__t('np-nocny-audyt-bezpieczenstwa-i-8k3v8h')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              />
            </div>

            <div className="md:col-span-4">
              <label htmlFor="dsched-preset" className="block text-xs font-medium mb-1">
                {__t('szablon-harmonogramu-ounr8u')}</label>
              <select aria-label={__t('szablon-harmonogramu-ounr8u')}
                id="dsched-preset"
                value={cronPreset}
                onChange={(e) => {
                  setCronPreset(e.target.value)
                  setCronExpr(e.target.value)
                }}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              >
                {CRON_PRESETS.map((p) => (
                  <option key={p.label} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              {cronExpr || cronPreset !== '' ? (
                <>
                  <label htmlFor="dsched-cron" className="block text-xs font-medium mb-1">
                    {__t('wyrazenie-cron-5-pol-utc-7i3ck6')}</label>
                  <input aria-label={__t('wyrazenie-cron-5-pol-utc-7i3ck6')}
                    id="dsched-cron"
                    type="text"
                    value={cronExpr}
                    onChange={(e) => setCronExpr(e.target.value)}
                    placeholder="*/15 * * * *"
                    className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                </>
              ) : (
                <>
                  <label htmlFor="dsched-interval" className="block text-xs font-medium mb-1">
                    {__t('interwal-minuty-8tol94')}</label>
                  <input aria-label={__t('interwal-minuty-8tol94')}
                    id="dsched-interval"
                    type="number"
                    min={1}
                    max={10080}
                    value={intervalMinutes}
                    onChange={(e) => setIntervalMinutes(Number.parseInt(e.target.value, 10) || 30)}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
                  />
                </>
              )}
            </div>

            <div className="md:col-span-4">
              <label htmlFor="dsched-project" className="block text-xs font-medium mb-1">
                {__t('powiazany-projekt-orkiestratora-opcjonalnie-rae29p')}</label>
              <select aria-label={__t('powiazany-projekt-orkiestratora-opcjonalnie-rae29p')}
                id="dsched-project"
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value)
                  setWorkstreamId('')
                }}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              >
                <option value="">{__t('brak-samodzielne-zadanie-dojo-g5sk1d')}</option>
                {(data?.orchestratorProjects ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label htmlFor="dsched-ws" className="block text-xs font-medium mb-1">
                {__t('docelowy-workstream-agent-fpq8by')}</label>
              <select aria-label={__t('docelowy-workstream-agent-fpq8by')}
                id="dsched-ws"
                value={workstreamId}
                onChange={(e) => setWorkstreamId(e.target.value)}
                disabled={!projectId}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line disabled:grayscale disabled:cursor-not-allowed"
              >
                <option value="">{__t('dowolny-w-ramach-projektu-1hal1q')}</option>
                {selectedProjectWorkstreams.map((w) => (
                  <option key={w.id} value={w.agentId}>
                    {w.agentName} ({w.agentId})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="dsched-priority" className="block text-xs font-medium mb-1">
                {__t('priorytet-governor-3j3rnb')}</label>
              <select aria-label={__t('priorytet-governor-3j3rnb')}
                id="dsched-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as WorkstreamPriority)}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              >
                <option value="critical">{__t('r130.priority.critical')}</option>
                <option value="high">{__t('r130.priority.high')}</option>
                <option value="normal">{__t('r130.priority.normal')}</option>
                <option value="low">{__t('r130.priority.low')}</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="dsched-skill" className="block text-xs font-medium mb-1">
                {__t('skill-dojo-6lww7c')}</label>
              <select
                id="dsched-skill"
                value={skillSlug}
                onChange={(e) => setSkillSlug(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              >
                <option value="">{__t('brak-skilla-qpm9bs')}</option>
                {(data?.skills ?? []).map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-12">
              <label htmlFor="dsched-prompt" className="block text-xs font-medium mb-1">
                {__t('instrukcja-prompt-zadania-dojo-gjdrkk')}</label>
              <textarea aria-label={__t('instrukcja-prompt-zadania-dojo-gjdrkk')}
                id="dsched-prompt"
                required
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              />
            </div>

            <div className="md:col-span-3">
              <label htmlFor="dsched-steps" className="block text-xs font-medium mb-1">
                {__t('limit-krokow-2-30-l3vv0c')}</label>
              <input aria-label={__t('limit-krokow-2-30-l3vv0c')}
                id="dsched-steps"
                type="number"
                min={2}
                max={30}
                value={maxSteps}
                onChange={(e) => setMaxSteps(Number.parseInt(e.target.value, 10) || 8)}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
              />
            </div>

            <div className="md:col-span-3">
              <label htmlFor="dsched-tokens" className="block text-xs font-medium mb-1">
                {__t('budzet-tokenow-yvnj6i')}</label>
              <input aria-label={__t('budzet-tokenow-yvnj6i')}
                id="dsched-tokens"
                type="number"
                min={1000}
                max={150000}
                step={1000}
                value={maxTokenBudget}
                onChange={(e) => setMaxTokenBudget(Number.parseInt(e.target.value, 10) || 24000)}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
              />
            </div>

            <div className="md:col-span-6">
              <label htmlFor="dsched-desc" className="block text-xs font-medium mb-1">
                {__t('notatka-operacyjna-opcjonalnie-ko2wiu')}</label>
              <input aria-label={__t('notatka-operacyjna-opcjonalnie-ko2wiu')}
                id="dsched-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={__t('cel-cyklicznego-zadania-w-tle-zodi7b')}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-3 py-2 text-xs rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              {__t('anuluj-kr93jw')}</button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              {creating ? __t('r130.registering') : __t('zapisz-trwale-zadanie-dojo-9du69j')}
            </button>
          </div>
        </form>
      )}

      {/* Registered Scheduled Tasks Table */}
      <section className="bg-surface border border-line rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2">
          <span className="text-xs font-semibold">{__t('zarejestrowane-cykliczne-zadania-dojo-7bjdg5')}</span>
          {loading && <span className="text-xs text-muted-ink">{__t('ladowanie-yhi63s')}</span>}
        </div>

        {!loading && (!data || data.tasks.length === 0) ? (
          <div className="p-8 text-center space-y-2">
            <CalendarClock className="w-5 h-5 text-muted-ink mx-auto" />
            <p className="text-xs font-medium text-ink">
              {__t('brak-zarejestrowanych-zadan-w-dojo-rr8nzt')}</p>
            <p className="text-xs text-muted-ink">
              {__t('dodaj-zadanie-cykliczne-powyzej-lub-3qc95y')}{' '}<span className="font-mono">dojo_schedule_create</span>.
            </p>
          </div>
        ) : (
          <div tabIndex={0} className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-raised border-b border-line text-xs uppercase tracking-wider text-muted-ink">
                <tr>
                  <th className="py-2.5 px-3 font-medium">{__t('zadanie-autor-gikd6f')}</th>
                  <th className="py-2.5 px-3 font-medium">{__t('harmonogram-exili0')}</th>
                  <th className="py-2.5 px-3 font-medium">{__t('orkiestrator-workstream-eoeyhk')}</th>
                  <th className="py-2.5 px-3 font-medium">{__t('ostatni-stan-ssepnb')}</th>
                  <th className="py-2.5 px-3 font-medium text-right">{__t('wykonania-hn6shq')}</th>
                  <th className="py-2.5 px-3 font-medium text-right">{__t('akcje-g30rfb')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(data?.tasks ?? []).map((task) => {
                  const statusMeta = STATUS_META[task.lastStatus] ?? STATUS_META.idle
                  const isBusy = busyTaskId === task.id
                  return (
                    <tr key={task.id} className="hover:bg-raised">
                      <td className="py-3 px-3 align-top max-w-[280px]">
                        <div className="font-medium text-ink">
                          {task.name}
                          {!task.enabled && (
                            <span className="ml-2 text-xs text-muted-ink">
                              {__t('wstrzymane-a0gjvs')}</span>
                          )}
                        </div>
                        <div className="text-xs font-mono text-muted-ink mt-0.5">
                          {task.id} {__t('rejestracja-3g4y9y')}{' '}{task.registeredByAgent} {__t('priorytet-wbqx80')}{' '}{task.priority}
                        </div>
                        <div className="text-xs text-ink truncate mt-1" title={task.prompt}>
                          {task.prompt}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top font-mono tabular-nums text-xs whitespace-nowrap">
                        <div className="text-ink">
                          {task.cronExpr ? `cron: ${task.cronExpr}` : __t('co-0-min-93il8t', { 0: task.intervalMinutes })}
                        </div>
                        <div className="text-muted-ink mt-0.5">
                          {__t('nastepne-pgi96n')}{' '}{task.nextRunAt ? formatTimestamp(task.nextRunAt) : __t('wylaczone-sua4ln')}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top text-xs">
                        {task.projectId ? (
                          <div className="space-y-0.5">
                            <button
                              type="button"
                              onClick={() => onNavigate('orchestrator', task.projectId!)}
                              className="inline-flex items-center gap-1 font-mono text-accent hover:underline cursor-pointer"
                            >
                              <Compass className="w-3 h-3" />
                              {task.projectId}
                            </button>
                            {task.workstreamId && (
                              <div className="font-mono text-muted-ink">
                                agent: {task.workstreamId}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-ink">{__t('samodzielne-dojo-n7ka60')}</span>
                        )}
                      </td>
                      <td className="py-3 px-3 align-top text-xs">
                        <div className={`font-medium ${statusMeta.colorClass}`}>{statusMeta.label}</div>
                        {task.lastRunId && (
                          <button
                            type="button"
                            onClick={() => onNavigate('dojo', task.lastRunId!)}
                            className="font-mono text-accent hover:underline mt-0.5 block cursor-pointer"
                          >
                            {task.lastRunId}
                          </button>
                        )}
                        {task.lastError && (
                          <div className="text-danger max-w-[200px] truncate mt-0.5" title={task.lastError}>
                            {task.lastError}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 align-top text-right font-mono tabular-nums text-xs whitespace-nowrap">
                        <div>{task.runCount} {__t('lacznie-5w6bwj')}</div>
                        <div className="text-muted-ink">{task.offlineRunCount} {__t('r130.offline')}</div>
                      </td>
                      <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleTriggerNow(task)}
                            title={__t('wykonaj-teraz-u6175k')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Zap className="w-3 h-3" />
                            {__t('uruchom-uzlkvi')}{' '}</button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggle(task)}
                            title={task.enabled ? __t('wstrzymaj-harmonogram-kp85mf') : __t('wznow-harmonogram-melzxb')}
                            className="p-1.5 rounded border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                          >
                            {task.enabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(task)}
                            title={__t('usun-zadanie-t29ubu')}
                            className="p-1.5 rounded border border-line text-ink hover:bg-danger-soft disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recent Execution Ledger */}
      <section className="bg-surface border border-line rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-line flex items-center justify-between">
          <span className="text-xs font-semibold">{__t('historia-wywolan-w-tle-w-3ql01n')}</span>
          <span className="text-xs font-mono tabular-nums text-muted-ink">
            {data?.executions.length ?? 0} {__t('ostatnich-zapisow-3fjaez')}{' '}</span>
        </div>

        {!data || data.executions.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-ink">
            {__t('brak-wykonanych-cykli-harmonogramu-dojo-dir50e')}</div>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-raised border-b border-line text-xs uppercase tracking-wider text-muted-ink">
                <tr>
                  <th className="py-2 px-3 font-medium">{__t('czas-xlq0t4')}</th>
                  <th className="py-2 px-3 font-medium">{__t('zadanie-j2q0f1')}</th>
                  <th className="py-2 px-3 font-medium">{__t('zrodlo-tryb-9mto58')}</th>
                  <th className="py-2 px-3 font-medium">{__t('status-03pd73')}</th>
                  <th className="py-2 px-3 font-medium">{__t('przebieg-dojo-podsumowanie-etfj83')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.executions.map((ex) => (
                  <tr key={ex.id}>
                    <td className="py-2 px-3 font-mono tabular-nums text-xs text-muted-ink whitespace-nowrap">
                      {formatTimestamp(ex.createdAt)}
                    </td>
                    <td className="py-2 px-3 font-medium text-ink whitespace-nowrap">
                      {ex.taskName}
                    </td>
                    <td className="py-2 px-3 font-mono text-xs whitespace-nowrap text-ink">
                      {ex.triggerSource} · {ex.offlineExecution ? 'offline (0 UI)' : __t('aktywne-ui-d9jaho')}
                    </td>
                    <td className="py-2 px-3 text-xs whitespace-nowrap font-medium">
                      <span
                        className={
                          ex.status === 'succeeded'
                            ? 'text-ok'
                            : ex.status === 'failed'
                              ? 'text-danger'
                              : ex.status === 'skipped_paused' || ex.status === 'skipped_budget'
                                ? 'text-warn'
                                : 'text-accent'
                        }
                      >
                        {ex.status}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-xs text-ink">
                      {ex.runId && (
                        <button
                          type="button"
                          onClick={() => onNavigate('dojo', ex.runId!)}
                          className="font-mono text-accent hover:underline mr-2 cursor-pointer"
                        >
                          {ex.runId}
                        </button>
                      )}
                      <span>{ex.summary}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
