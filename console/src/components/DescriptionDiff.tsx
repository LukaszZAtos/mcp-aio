import { AlertTriangle } from 'lucide-react'

import { diffDescriptions } from '../lib/description-diff'
import { __t } from '../lib/i18n'

interface DescriptionDiffProps {
  previous: string | null
  current: string
}

export default function DescriptionDiff({ previous, current }: DescriptionDiffProps) {
  const diff = diffDescriptions(previous, current)
  const hasHidden = [...diff.oldSegments, ...diff.newSegments].some((segment) => segment.hidden)
  return (
    <div className="space-y-2" data-description-diff={diff.changed ? 'changed' : 'same'}>
      {hasHidden && (
        <p className="flex items-start gap-1 rounded border border-danger/60 bg-danger/10 px-2 py-1 text-danger">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{__t('r552.gate.hiddenNotice')}</span>
        </p>
      )}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        <div className="min-w-0">
          <p className="text-muted-ink">{__t('r550.guard.previousDescriptionLabel')}</p>
          <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-line bg-canvas p-2 text-muted-ink">
            {previous === null ? (
              <span className="italic">{__t('r552.gate.noPrevious')}</span>
            ) : (
              diff.oldSegments.map((segment, index) => (
                <span
                  key={`old-${index}`}
                  data-kind={segment.kind}
                  {...(segment.hidden ? { 'data-hidden-character': segment.label ?? 'hidden' } : {})}
                  className={
                    segment.hidden
                      ? 'rounded bg-danger/30 px-0.5 font-semibold text-danger'
                      : segment.kind === 'removed'
                        ? 'rounded bg-danger/15 text-danger line-through'
                        : ''
                  }
                >
                  {segment.text}
                </span>
              ))
            )}
          </pre>
        </div>
        <div className="min-w-0">
          <p className="text-muted-ink">{__t('r550.guard.descriptionLabel')}</p>
          <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-line bg-canvas p-2 text-ink">
            {diff.newSegments.map((segment, index) => (
              <span
                key={`new-${index}`}
                data-kind={segment.kind}
                {...(segment.hidden ? { 'data-hidden-character': segment.label ?? 'hidden' } : {})}
                className={
                  segment.hidden
                    ? 'rounded bg-danger/30 px-0.5 font-semibold text-danger'
                    : segment.kind === 'added'
                      ? 'rounded bg-ok/20 font-semibold text-ink'
                      : ''
                }
              >
                {segment.text}
              </span>
            ))}
          </pre>
        </div>
      </div>
    </div>
  )
}
