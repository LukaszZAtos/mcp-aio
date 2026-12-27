import { lazy, Suspense } from 'react'
import { __t, formatNumber, type CatalogKey } from '../lib/i18n'
import type { EffectStatus, RecommendationTasksData, TaskStatus } from '../views/CallHealthView'

const QueueActions = lazy(() => import('./CallHealthQueueActions'))

const TASK_STATUS_LABEL: Record<TaskStatus, CatalogKey> = {
  open: 'learn.tasks.status.open',
  accepted: 'learn.tasks.status.accepted',
  resolved: 'learn.tasks.status.resolved',
  verified: 'learn.tasks.status.verified',
  dismissed: 'learn.tasks.status.dismissed',
}

const EFFECT_LABEL: Record<EffectStatus, CatalogKey> = {
  IMPROVED: 'learn.effect.improved',
  UNCHANGED: 'learn.effect.unchanged',
  WORSE: 'learn.effect.worse',
  INSUFFICIENT_DATA: 'learn.effect.insufficient',
}

const EFFECT_BOX: Record<EffectStatus, string> = {
  IMPROVED: 'border-ok/60 bg-ok/20 text-ok',
  UNCHANGED: 'border-ph-faint bg-ph/10 text-ph',
  WORSE: 'border-danger/70 bg-danger/20 text-danger',
  INSUFFICIENT_DATA: 'border-line bg-raised text-muted-ink',
}

const REC_KIND_LABEL: Record<string, CatalogKey> = {
  high_error_rate: 'learn.kind.high_error_rate',
  p95_regression: 'learn.kind.p95_regression',
  large_schema_low_usage: 'learn.kind.large_schema_low_usage',
  never_used: 'learn.kind.never_used',
  validation_error_group: 'learn.kind.validation_error_group',
  feedback_error_pattern: 'learn.kind.feedback_error_pattern',
  open_regressions: 'learn.kind.open_regressions',
}

interface Props {
  tasks: RecommendationTasksData | null
  loading: boolean
  onChanged: () => void
}

export default function CallHealthTasksTable({ tasks, loading, onChanged }: Props) {
  return (
<div className="overflow-x-auto border border-line">
  <table className="w-full border-collapse text-left text-micro">
    <thead>
      <tr className="border-b border-line text-muted-ink">
        <th scope="col" className="px-2 py-1.5 text-right font-medium">#</th>
        <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.tasks.col.status')}</th>
        <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.tasks.col.recommendation')}</th>
        <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.tasks.col.evidence')}</th>
        <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.tasks.col.trend')}</th>
        <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('learn.tasks.col.age')}</th>
      </tr>
    </thead>
    <tbody>
      {loading && !tasks && (
        <tr>
          <td colSpan={6} className="px-2 py-2 text-ink">{__t('learn.tasks.loading')}</td>
        </tr>
      )}
      {tasks && tasks.tasks.length === 0 && !loading && (
        <tr>
          <td colSpan={6} className="px-2 py-2 text-ink">{__t('learn.tasks.empty')}</td>
        </tr>
      )}
      {(tasks?.tasks ?? []).map((task, index) => {
        const rowNumber = (tasks?.paging.offset ?? 0) + index + 1
        const evidenceParts = task.evidence
          ? [
              task.evidence.commit ? `commit ${task.evidence.commit}` : null,
              task.evidence.sha ? `sha ${task.evidence.sha}` : null,
              task.evidence.description ? task.evidence.description : null,
            ].filter((part): part is string => Boolean(part))
          : []
        return (
          <tr key={task.id} className="border-b border-line align-top">
            <td
              data-task-number={rowNumber}
              className="px-2 py-1.5 text-right font-mono"
            >
              {rowNumber}
            </td>
            <td className="px-2 py-1.5">
              <span className="inline-flex border border-line bg-raised px-1 font-mono text-micro uppercase text-ink">
                {__t(TASK_STATUS_LABEL[task.status])}
              </span>
            </td>
            <td className="px-2 py-1.5">
              <div className="break-words font-mono text-ink">{task.subject}</div>
              <div className="text-micro text-muted-ink">
                {REC_KIND_LABEL[task.kind] ? __t(REC_KIND_LABEL[task.kind]!) : task.kind}
              </div>
              <div className="break-words text-micro text-muted-ink">{task.action}</div>
            </td>
            <td className="px-2 py-1.5 text-ink">
              {evidenceParts.length > 0 ? evidenceParts.join(' · ') : __t('learn.tasks.noEvidence')}
            </td>
            <td className="px-2 py-1.5 align-top">
              {task.trend ? (
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className={`inline-flex border px-1 font-mono text-micro uppercase ${EFFECT_BOX[task.trend.verdict]}`}>
                      {__t(EFFECT_LABEL[task.trend.verdict])}
                    </span>
                    {task.regressed && (
                      <span className="inline-flex border border-danger/70 bg-danger/20 px-1 font-mono text-micro uppercase text-danger">
                        {__t('learn.trend.regressed')}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {task.trend.windows.map((window) => (
                      <span
                        key={window.label}
                        className={`inline-flex border px-1 font-mono text-micro ${EFFECT_BOX[window.status]}`}
                      >
                        {window.label} {window.status === 'IMPROVED' ? '\u2191' : window.status === 'WORSE' ? '\u2193' : window.status === 'UNCHANGED' ? '=' : '\u00b7'}
                      </span>
                    ))}
                  </div>
                  {task.trend.verdictSentence && (
                    <div className="break-words text-micro text-muted-ink">{task.trend.verdictSentence}</div>
                  )}
                  <Suspense fallback={null}>
                    <QueueActions task={task} onChanged={onChanged} />
                  </Suspense>
                </div>
              ) : (
                <span className="text-micro text-muted-ink">{__t('learn.trend.noData')}</span>
              )}
            </td>
            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
              {__t('learn.tasks.ageMinutes', { minutes: formatNumber(task.ageMinutes) })}
            </td>
          </tr>
        )
      })}
    </tbody>
  </table>
</div>
  )
}
