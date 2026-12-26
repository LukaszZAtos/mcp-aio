import { useEffect, useState } from 'react'
import { apiRequest } from '../lib/api'
import { __t } from '../lib/i18n'
import RecommendationEffectiveness from './RecommendationEffectiveness'

let activeQueueInstances = 0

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
    assignee?: string | null
    team?: string | null
    onCall?: string | null
    lastRegression: { link: string; measurementId: string; windowLabel: string | null; trigger: string | null } | null
  }
  onChanged: () => void
}

export default function CallHealthQueueActions({ task, onChanged }: Props) {
  const [error, setError] = useState<string | null>(null)
  const [showEffectiveness] = useState(() => activeQueueInstances++ === 0)
  useEffect(() => () => {
    activeQueueInstances = Math.max(0, activeQueueInstances - 1)
  }, [])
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
      {showEffectiveness && <RecommendationEffectiveness />}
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
          {ACTIONS.map((action) => (
            <button key={action.key} type="button" className="border px-1 text-ink" onClick={() => void queue(action.body)}>
              {__t(action.key)}
            </button>
          ))}
          <span className="text-muted-ink">
            {__t('learn.tasks.sla', { state: task.sla?.state ?? 'ok', age: task.sla?.ageMinutes ?? 0 })}
            {task.lastRegression?.trigger ? ` · ${task.lastRegression.trigger}` : ''}
          </span>
          <span className="text-muted-ink">
            {__t('learn.tasks.owner', {
              assignee: task.assignee ?? '—',
              team: task.team ?? '—',
              onCall: task.onCall ?? '—',
            })}
          </span>
        </>
      )}
      {error && <span role="alert" className="text-danger">{error}</span>}
      </div>
    </div>
  )
}
