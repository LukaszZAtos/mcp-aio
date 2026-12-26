import { useState } from 'react'
import { apiRequest } from '../lib/api'
import { __t } from '../lib/i18n'

const ACTIONS = [
  { key: 'learn.tasks.assign', body: { assignee: 'oncall' } },
  { key: 'learn.tasks.assignTeam', body: { team: 'platform' } },
  { key: 'learn.tasks.assignOnCall', body: { onCall: 'oncall' } },
  { key: 'learn.tasks.ack', body: { acknowledge: true } },
  { key: 'learn.tasks.snooze', body: { snoozeMinutes: 30 } },
] as const

interface Props {
  task: {
    id: string
    status: string
    regressed: boolean
    sla: { state: string; ageMinutes: number } | null
    raw?: Record<string, unknown>
    lastRegression: { link: string; measurementId: string; windowLabel: string | null; trigger: string | null } | null
  }
  onChanged: () => void
}

export default function CallHealthQueueActions({ task, onChanged }: Props) {
  const [error, setError] = useState<string | null>(null)
  const raw = task.raw ?? {}
  const ownerValue = (value: unknown) => (typeof value === 'string' && value ? value : null)
  const assignee = ownerValue(raw.assignee)
  const team = ownerValue(raw.team)
  const onCall = ownerValue(raw.onCall)
  const escalationLevel = raw.escalationLevel === 2 ? 2 : raw.escalationLevel === 1 ? 1 : 0
  const escalationTarget = ownerValue(escalationLevel >= 2 ? raw.secondLevelTarget : raw.escalationTarget)
  const queue = async (body: Record<string, unknown>) => {
    try {
      await apiRequest<unknown>(`/api/observability/tasks/${encodeURIComponent(task.id)}/queue`, { method: 'POST', body })
      setError(null)
      onChanged()
    } catch {
      setError(__t('learn.tasks.queueError'))
    }
  }
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1 font-mono text-micro">
      {task.lastRegression && (
        <a className="text-ph underline" href={task.lastRegression.link}>
          {task.lastRegression.windowLabel ?? task.lastRegression.measurementId}
        </a>
      )}
      <a className="text-ph underline" href={`/api/observability/tasks/${encodeURIComponent(task.id)}/report`}>
        {__t('learn.tasks.report')}
      </a>
      {task.status === 'open' && task.regressed && (
        <>
          <span data-queue-actions className="inline-flex flex-wrap gap-1">
            {ACTIONS.map((action) => (
              <button key={action.key} type="button" className="border px-1 text-ink" onClick={() => void queue(action.body)}>
                {__t(action.key)}
              </button>
            ))}
          </span>
          <span data-queue-sla data-sla-state={task.sla?.state ?? 'ok'} className="text-muted-ink">
            {__t('learn.tasks.sla', { state: task.sla?.state ?? 'ok', age: task.sla?.ageMinutes ?? 0 })}
            {task.lastRegression?.trigger ? ` · ${task.lastRegression.trigger}` : ''}
          </span>
          <span data-queue-owner className="text-muted-ink">
            {__t('learn.tasks.owner', {
              assignee: assignee ?? '—',
              team: team ?? '—',
              onCall: onCall ?? '—',
            })}
          </span>
          {escalationLevel > 0 ? (
            <span data-queue-escalation={escalationLevel} className="text-danger">
              {__t('learn.tasks.escalation', { level: escalationLevel, target: escalationTarget ?? 'oncall' })}
            </span>
          ) : null}
        </>
      )}
      {error && <span role="alert" className="text-danger">{error}</span>}
      </div>
    </div>
  )
}
