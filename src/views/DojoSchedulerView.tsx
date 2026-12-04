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
  { label: 'Co 15 minut (*/15 * * * *)', value: '*/15 * * * *' },
  { label: 'Co godzinę (0 * * * *)', value: '0 * * * *' },
  { label: 'Codziennie 02:00 UTC (0 2 * * *)', value: '0 2 * * *' },
  { label: 'Własny interwał minutowy', value: '' },
]

const STATUS_META: Record<DojoScheduleLastStatus, { label: string; colorClass: string }> = {
  idle: { label: 'Oczekuje', colorClass: 'text-slate-600 dark:text-slate-400' },
  running: { label: 'W toku', colorClass: 'text-blue-600 dark:text-blue-400' },
  succeeded: { label: 'Sukces', colorClass: 'text-emerald-700 dark:text-emerald-400' },
  failed: { label: 'Błąd', colorClass: 'text-red-700 dark:text-red-400' },
  skipped_paused: { label: 'Pominięto (wstrzymany)', colorClass: 'text-amber-700 dark:text-amber-400' },
  skipped_budget: { label: 'Pominięto (limit Governor)', colorClass: 'text-amber-700 dark:text-amber-400' },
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
    'Sprawdź stan przypisanego workstreamu przez orchestrator_sync, zweryfikuj otwarte zadania oraz testy w piaskownicy i zapisz raport w pamięci.',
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
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać harmonogramu zadań Dojo.')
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
      setFeedback(`Zarejestrowano trwałe zadanie Dojo "${res.task.name}" (${res.task.id}).`)
      setName('')
      setDescription('')
      setShowCreateForm(false)
      await loadScheduler()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się utworzyć zadania harmonogramu.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić stanu zadania.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić zaplanowanego zadania.')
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
          ? `Orkiestrator wyzwolił ${res.triggered.length} zaległych/należnych zadań Dojo.`
          : 'Brak zadań z przekroczonym terminem nextRunAt w tym cyklu.',
      )
      await loadScheduler()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd oceny harmonogramu.')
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
      setFeedback(`Usunięto zadanie "${task.name}".`)
      await loadScheduler()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć zadania.')
    } finally {
      setBusyTaskId(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 className="text-sm font-semibold">
                Harmonogram Zadań Dojo — trwałe zadania tła i wykonanie offline Orkiestratora
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Agenty (przez MCP <span className="font-mono">dojo_schedule_create</span>) oraz operator mogą rejestrować cykliczne zadania cron/interwałowe. Orkiestrator Projektów wyzwala je po stronie serwera nawet wtedy, gdy przeglądarka operatora jest offline.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleRunDueTick()}
              disabled={tickBusy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <TimerReset className="w-3.5 h-3.5" />
              {tickBusy ? 'Sprawdzanie…' : 'Sprawdź należne teraz'}
            </button>
            <button
              type="button"
              onClick={() => void loadScheduler()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Odśwież
            </button>
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {showCreateForm ? 'Zamknij formularz' : 'Nowe zadanie cykliczne Dojo'}
            </button>
          </div>
        </div>

        {/* Service Status & Project Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-400 font-mono tabular-nums">
            <span>
              Pętla tła serwera:{' '}
              <strong className={data?.schedulerLoopActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                {data?.schedulerLoopActive ? 'AKTYWNA (co 15s)' : 'WSTRZYMANA'}
              </strong>
            </span>
            <span>·</span>
            <span>Aktywne zadania: {(data?.tasks ?? []).filter((t) => t.enabled).length}/{data?.tasks.length ?? 0}</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <WifiOff className="w-3.5 h-3.5" />
              Wykonania offline:{' '}
              {(data?.tasks ?? []).reduce((acc, t) => acc + t.offlineRunCount, 0)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="dsched-proj-filter" className="text-slate-600 dark:text-slate-400">
              Projekt Orkiestratora:
            </label>
            <select
              id="dsched-proj-filter"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              <option value="">Wszystkie zadania i projekty</option>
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
          className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {/* Create Persistent Scheduled Dojo Task Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateTask}
          className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
        >
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            Rejestracja trwałego zadania Dojo w tle
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-5">
              <label htmlFor="dsched-name" className="block text-xs font-medium mb-1">
                Nazwa zadania
              </label>
              <input
                id="dsched-name"
                type="text"
                required
                placeholder="np. Nocny audyt bezpieczeństwa i ewaluacja skilli"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <div className="md:col-span-4">
              <label htmlFor="dsched-preset" className="block text-xs font-medium mb-1">
                Szablon harmonogramu
              </label>
              <select
                id="dsched-preset"
                value={cronPreset}
                onChange={(e) => {
                  setCronPreset(e.target.value)
                  setCronExpr(e.target.value)
                }}
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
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
                    Wyrażenie cron (5 pól UTC)
                  </label>
                  <input
                    id="dsched-cron"
                    type="text"
                    value={cronExpr}
                    onChange={(e) => setCronExpr(e.target.value)}
                    placeholder="*/15 * * * *"
                    className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </>
              ) : (
                <>
                  <label htmlFor="dsched-interval" className="block text-xs font-medium mb-1">
                    Interwał (minuty)
                  </label>
                  <input
                    id="dsched-interval"
                    type="number"
                    min={1}
                    max={10080}
                    value={intervalMinutes}
                    onChange={(e) => setIntervalMinutes(Number.parseInt(e.target.value, 10) || 30)}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </>
              )}
            </div>

            <div className="md:col-span-4">
              <label htmlFor="dsched-project" className="block text-xs font-medium mb-1">
                Powiązany Projekt Orkiestratora (opcjonalnie)
              </label>
              <select
                id="dsched-project"
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value)
                  setWorkstreamId('')
                }}
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="">Brak (samodzielne zadanie Dojo)</option>
                {(data?.orchestratorProjects ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label htmlFor="dsched-ws" className="block text-xs font-medium mb-1">
                Docelowy Workstream / Agent
              </label>
              <select
                id="dsched-ws"
                value={workstreamId}
                onChange={(e) => setWorkstreamId(e.target.value)}
                disabled={!projectId}
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 disabled:opacity-50"
              >
                <option value="">Dowolny w ramach projektu</option>
                {selectedProjectWorkstreams.map((w) => (
                  <option key={w.id} value={w.agentId}>
                    {w.agentName} ({w.agentId})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="dsched-priority" className="block text-xs font-medium mb-1">
                Priorytet Governor
              </label>
              <select
                id="dsched-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as WorkstreamPriority)}
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="critical">critical</option>
                <option value="high">high</option>
                <option value="normal">normal</option>
                <option value="low">low</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="dsched-skill" className="block text-xs font-medium mb-1">
                Skill Dojo
              </label>
              <select
                id="dsched-skill"
                value={skillSlug}
                onChange={(e) => setSkillSlug(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="">(brak skilla)</option>
                {(data?.skills ?? []).map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-12">
              <label htmlFor="dsched-prompt" className="block text-xs font-medium mb-1">
                Instrukcja / Prompt zadania Dojo
              </label>
              <textarea
                id="dsched-prompt"
                required
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <div className="md:col-span-3">
              <label htmlFor="dsched-steps" className="block text-xs font-medium mb-1">
                Limit kroków (2–30)
              </label>
              <input
                id="dsched-steps"
                type="number"
                min={2}
                max={30}
                value={maxSteps}
                onChange={(e) => setMaxSteps(Number.parseInt(e.target.value, 10) || 8)}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <div className="md:col-span-3">
              <label htmlFor="dsched-tokens" className="block text-xs font-medium mb-1">
                Budżet tokenów
              </label>
              <input
                id="dsched-tokens"
                type="number"
                min={1000}
                max={150000}
                step={1000}
                value={maxTokenBudget}
                onChange={(e) => setMaxTokenBudget(Number.parseInt(e.target.value, 10) || 24000)}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <div className="md:col-span-6">
              <label htmlFor="dsched-desc" className="block text-xs font-medium mb-1">
                Notatka operacyjna (opcjonalnie)
              </label>
              <input
                id="dsched-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Cel cyklicznego zadania w tle..."
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Anuluj
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
            >
              {creating ? 'Rejestrowanie…' : 'Zapisz trwałe zadanie Dojo'}
            </button>
          </div>
        </form>
      )}

      {/* Registered Scheduled Tasks Table */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold">Zarejestrowane cykliczne zadania Dojo</span>
          {loading && <span className="text-xs text-slate-500">Ładowanie…</span>}
        </div>

        {!loading && (!data || data.tasks.length === 0) ? (
          <div className="p-8 text-center space-y-2">
            <CalendarClock className="w-5 h-5 text-slate-400 mx-auto" />
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Brak zarejestrowanych zadań w Dojo Task Scheduler.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Dodaj zadanie cykliczne powyżej lub pozwól agentom zarejestrować je narzędziem MCP <span className="font-mono">dojo_schedule_create</span>.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Zadanie / Autor</th>
                  <th className="py-2.5 px-3 font-medium">Harmonogram</th>
                  <th className="py-2.5 px-3 font-medium">Orkiestrator / Workstream</th>
                  <th className="py-2.5 px-3 font-medium">Ostatni stan</th>
                  <th className="py-2.5 px-3 font-medium text-right">Wykonania</th>
                  <th className="py-2.5 px-3 font-medium text-right">Akcje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(data?.tasks ?? []).map((task) => {
                  const statusMeta = STATUS_META[task.lastStatus] ?? STATUS_META.idle
                  const isBusy = busyTaskId === task.id
                  return (
                    <tr key={task.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-3 align-top max-w-[280px]">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {task.name}
                          {!task.enabled && (
                            <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
                              (wstrzymane)
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                          {task.id} · rejestracja: {task.registeredByAgent} · priorytet: {task.priority}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate mt-1" title={task.prompt}>
                          {task.prompt}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top font-mono tabular-nums text-[11px] whitespace-nowrap">
                        <div className="text-slate-900 dark:text-slate-100">
                          {task.cronExpr ? `cron: ${task.cronExpr}` : `co ${task.intervalMinutes} min`}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                          Następne: {task.nextRunAt ? formatTimestamp(task.nextRunAt) : 'wyłączone'}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top text-[11px]">
                        {task.projectId ? (
                          <div className="space-y-0.5">
                            <button
                              type="button"
                              onClick={() => onNavigate('orchestrator', task.projectId!)}
                              className="inline-flex items-center gap-1 font-mono text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                            >
                              <Compass className="w-3 h-3" />
                              {task.projectId}
                            </button>
                            {task.workstreamId && (
                              <div className="font-mono text-slate-500 dark:text-slate-400">
                                agent: {task.workstreamId}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">Samodzielne Dojo</span>
                        )}
                      </td>
                      <td className="py-3 px-3 align-top text-[11px]">
                        <div className={`font-medium ${statusMeta.colorClass}`}>{statusMeta.label}</div>
                        {task.lastRunId && (
                          <button
                            type="button"
                            onClick={() => onNavigate('dojo', task.lastRunId!)}
                            className="font-mono text-blue-600 dark:text-blue-400 hover:underline mt-0.5 block cursor-pointer"
                          >
                            {task.lastRunId}
                          </button>
                        )}
                        {task.lastError && (
                          <div className="text-red-600 dark:text-red-400 max-w-[200px] truncate mt-0.5" title={task.lastError}>
                            {task.lastError}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 align-top text-right font-mono tabular-nums text-[11px] whitespace-nowrap">
                        <div>{task.runCount} łącznie</div>
                        <div className="text-slate-500 dark:text-slate-400">{task.offlineRunCount} offline</div>
                      </td>
                      <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleTriggerNow(task)}
                            title="Wykonaj teraz"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                          >
                            <Zap className="w-3 h-3" />
                            Uruchom
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggle(task)}
                            title={task.enabled ? 'Wstrzymaj harmonogram' : 'Wznów harmonogram'}
                            className="p-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                          >
                            {task.enabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(task)}
                            title="Usuń zadanie"
                            className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50 cursor-pointer"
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
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs font-semibold">Historia wywołań w tle (w tym wyzwolenia offline Orkiestratora)</span>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {data?.executions.length ?? 0} ostatnich zapisów
          </span>
        </div>

        {!data || data.executions.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Brak wykonanych cykli harmonogramu Dojo.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 px-3 font-medium">Czas</th>
                  <th className="py-2 px-3 font-medium">Zadanie</th>
                  <th className="py-2 px-3 font-medium">Źródło / Tryb</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 px-3 font-medium">Przebieg Dojo / Podsumowanie</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.executions.map((ex) => (
                  <tr key={ex.id}>
                    <td className="py-2 px-3 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatTimestamp(ex.createdAt)}
                    </td>
                    <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {ex.taskName}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {ex.triggerSource} · {ex.offlineExecution ? 'offline (0 UI)' : 'aktywne UI'}
                    </td>
                    <td className="py-2 px-3 text-[11px] whitespace-nowrap font-medium">
                      <span
                        className={
                          ex.status === 'succeeded'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : ex.status === 'failed'
                              ? 'text-red-700 dark:text-red-400'
                              : ex.status === 'skipped_paused' || ex.status === 'skipped_budget'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-blue-600 dark:text-blue-400'
                        }
                      >
                        {ex.status}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-[11px] text-slate-600 dark:text-slate-300">
                      {ex.runId && (
                        <button
                          type="button"
                          onClick={() => onNavigate('dojo', ex.runId!)}
                          className="font-mono text-blue-600 dark:text-blue-400 hover:underline mr-2 cursor-pointer"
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
