import { Ban, ListTodo, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { __t } from '../lib/i18n'
import type { TaskJobView, TaskListResponse } from '../types'

const REQUEST_TIMEOUT_MS = 15_000
const FILTERS = ['all', 'active', 'working', 'input_required', 'completed', 'cancelled', 'failed', 'expired'] as const

const STATUS_CLASS: Record<TaskJobView['status'], string> = {
  working: 'border-accent/40 bg-accent/10 text-accent',
  input_required: 'border-warn/40 bg-warn/10 text-warn',
  completed: 'border-ok/40 bg-ok/10 text-ok',
  cancelled: 'border-line bg-raised text-muted-ink',
  failed: 'border-danger/40 bg-danger/10 text-danger',
}

const ACTIVE = new Set<TaskJobView['status']>(['working', 'input_required'])

function age(task: TaskJobView): string {
  const end = task.finishedAt ? Date.parse(task.finishedAt) : Date.now()
  const start = Date.parse(task.createdAt)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return '—'
  const seconds = Math.max(0, Math.round((end - start) / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  return `${minutes}m ${seconds % 60}s`
}

/**
 * Roadmap P5: the list of task records the 2026-07-28 Tasks extension keeps.
 *
 * The panel reads `GET /api/tasks` and stops a run with
 * `POST /api/tasks/:taskId/cancel` — the same store calls an MCP client uses
 * through `tasks/get` and `tasks/cancel`, so both views always agree.
 */
export function TaskQueuePanel({ refreshSignal }: { refreshSignal: number }) {
  const [result, setResult] = useState<{ path: string, data: TaskListResponse } | null>(null)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const [offset, setOffset] = useState(0)
  const [filter, setFilter] = useState<typeof FILTERS[number]>('all')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => {
      if (search.trim() !== query) {
        setOffset(0)
        setQuery(search.trim())
      }
    }, 250)
    return () => clearTimeout(timer)
  }, [search, query])
  const path = `/api/tasks?jobFilter=${filter}&jobOffset=${offset}&jobQuery=${encodeURIComponent(query)}`
  const data = result?.path === path ? result.data : null
  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision(value => value + 1)

  useEffect(() => {
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [])

  useEffect(() => {
    if (document.hidden) return
    let stopped = false
    let controller: AbortController | undefined
    let delay = 3_000
    let timer: ReturnType<typeof setTimeout>
    const load = async () => {
      const request = new AbortController()
      controller = request
      const deadline = setTimeout(() => request.abort(new DOMException(__t('tasks.requestTimedOut'), 'TimeoutError')), REQUEST_TIMEOUT_MS)
      try {
        const response = await apiRequest<TaskListResponse>(path, { signal: request.signal })
        if (stopped) return
        if (offset > 0 && !response.taskJobs.length) {
          setOffset(0)
          return
        }
        delay = 3_000
        setResult({ path, data: response })
        setError(null)
      } catch (err) {
        delay = Math.min(delay * 2, 30_000)
        if (!stopped) setError(err instanceof Error ? err.message : String(err))
      } finally {
        clearTimeout(deadline)
        if (!stopped) timer = setTimeout(load, delay)
      }
    }
    void load()
    return () => {
      stopped = true
      controller?.abort()
      clearTimeout(timer)
    }
  }, [path, offset, refreshSignal, revision])

  const cancel = async (taskId: string): Promise<void> => {
    setCancelError(null)
    setBusyId(taskId)
    const controller = new AbortController()
    const deadline = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
      await apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/cancel`, {
        method: 'POST', signal: controller.signal,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setCancelError(controller.signal.aborted
        ? __t('tasks.cancelUnconfirmed')
        : `${__t('tasks.cancelFailed')} ${message}`)
    } finally {
      clearTimeout(deadline)
      // The server may have applied the cancellation even if its response was lost.
      setResult(null)
      setBusyId(null)
      refresh()
    }
  }

  const tasks = data?.taskJobs ?? []
  const skipped = data?.taskDiagnostics?.skipped ?? 0
  const active = data?.taskSummary?.active ?? 0

  return (
    <section className="rounded-lg border border-line bg-surface p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
            <ListTodo className="h-4 w-4 text-accent" aria-hidden />
            {__t('tasks.title')}
            <span className="rounded-full border border-line bg-raised px-2 py-0.5 font-mono text-micro tabular-nums text-muted-ink">
              {active} {__t('tasks.active')}
            </span>
          </h3>
          <p className="mt-1 text-xs text-muted-ink">{__t('tasks.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={refresh}
          className="inline-flex items-center gap-1.5 rounded-md border border-line bg-raised px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent/70 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          {__t('tasks.refresh')}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <input type="search" value={search} maxLength={120}
          aria-label={__t('szukaj-43ywun')}
          placeholder={`${__t('szukaj-43ywun')} · ${__t('tasks.tool')} / ID`}
          onChange={event => setSearch(event.target.value)}
          className="min-w-0 w-full sm:w-52 rounded-md border border-line bg-surface px-2 py-1 text-ink focus:border-accent" />
        {FILTERS.map(key => (
          <button key={key} type="button" aria-pressed={filter === key}
            className="rounded-md border border-line px-2 py-1 text-muted-ink aria-pressed:bg-accent/10 aria-pressed:text-accent"
            onClick={() => {
              if (filter === key) return
              setFilter(key)
              setOffset(0)
            }}>
            {key === 'all' ? __t('wszystkie-h9h1as') : key === 'active' ? __t('tasks.active')
              : key === 'expired' ? __t('tasks.expired') : __t(`tasks.status.${key}`)}
          </button>
        ))}
        {data?.taskPage && data.taskPage.matched > data.taskPage.limit && (
          <div className="ml-auto flex items-center gap-3">
            <button type="button" disabled={!offset} className="disabled:opacity-50"
              onClick={() => setOffset(Math.max(0, offset - data.taskPage.limit))}>{__t('poprzednie-nwbqfr')}</button>
            <span className="tabular-nums">{data.taskPage.offset + 1}–{data.taskPage.offset + tasks.length} / {data.taskPage.matched}</span>
            <button type="button" disabled={data.taskPage.nextOffset === null} className="disabled:opacity-50"
              onClick={() => setOffset(data.taskPage.nextOffset ?? offset)}>{__t('nastepne-ixx7bz')}</button>
          </div>
        )}
      </div>

      {cancelError && (
        <div role="alert" className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
          {cancelError}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
          {__t('tasks.loadFailed')}: {error}
        </div>
      )}

      {skipped > 0 && (
        <div role="status" className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
          {__t('tasks.skipped')} {skipped}
        </div>
      )}

      {tasks.length === 0 ? (
        data && !skipped && !error &&
        <p className="rounded-md border border-dashed border-line px-3 py-6 text-center text-xs text-muted-ink">
          {filter !== 'all' || query ? __t('tasks.noMatches') : __t('tasks.empty')}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-line text-micro uppercase tracking-wide text-muted-ink">
                <th className="py-2 pr-3 font-medium">{__t('tasks.tool')}</th>
                <th className="py-2 pr-3 font-medium">{__t('tasks.status')}</th>
                <th className="py-2 pr-3 font-medium">{__t('tasks.duration')}</th>
                <th className="py-2 pr-3 font-medium">{__t('tasks.updated')}</th>
                <th className="py-2 pr-3 font-medium">{__t('tasks.progress')}</th>
                <th className="py-2 font-medium sr-only">{__t('tasks.cancel')}</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task) => (
                <tr key={task.taskId} className="border-b border-line/60 last:border-0">
                  <td className="py-2 pr-3">
                    <div className="font-mono text-xs text-ink">{task.tool}</div>
                    <div className="font-mono text-micro text-muted-ink">{task.taskId}</div>
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-micro font-medium ${STATUS_CLASS[task.status]}`}
                    >
                      {__t(`tasks.status.${task.status}`)}
                    </span>
                    {task.expired && (
                      <span className="ml-1 text-micro text-muted-ink">{__t('tasks.expired')}</span>
                    )}
                    {task.statusMessage && task.status !== 'working' && (
                      <div className="mt-1 max-w-[22rem] truncate text-micro text-muted-ink" title={task.statusMessage}>
                        {task.statusMessage}
                      </div>
                    )}
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums text-muted-ink">{age(task)}</td>
                  <td className="py-2 pr-3 font-mono tabular-nums text-muted-ink">
                    {formatTimestamp(task.lastUpdatedAt)}
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums text-muted-ink">
                    {task.progress === null || task.progress === undefined
                      ? '—'
                      : `${Math.round((task.progress > 1 ? task.progress : task.progress * 100))}%`}
                  </td>
                  <td className="py-2 text-right">
                    {!task.expired && ACTIVE.has(task.status) && (
                      <button
                        type="button"
                        aria-busy={busyId === task.taskId}
                        disabled={busyId !== null || error !== null}
                        onClick={() => void cancel(task.taskId)}
                        className="inline-flex items-center gap-1 rounded-md border border-line bg-raised px-2 py-1 text-micro font-medium text-ink transition-colors hover:border-danger/60 hover:text-danger disabled:opacity-50 cursor-pointer"
                      >
                        <Ban className="h-3 w-3" aria-hidden />
                        {__t('tasks.cancel')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
