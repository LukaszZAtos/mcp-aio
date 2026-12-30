import { __t, formatNumber } from '../lib/i18n'

export interface OsirisBriefHistoryDiffItem {
  id?: string
  stable_id?: string
  source_id?: string
  round?: string
  file?: string
  status?: string
  action?: string
}

export interface OsirisBriefHistoryChangedItem {
  id?: string
  stable_id?: string
  file?: string
  changed_fields?: string[]
}

export interface OsirisBriefHistoryComparison {
  previous_round?: string | null
  previous_file?: string | null
  added?: OsirisBriefHistoryDiffItem[]
  removed?: OsirisBriefHistoryDiffItem[]
  changed?: OsirisBriefHistoryChangedItem[]
  unchanged_count?: number
}

export interface OsirisBriefHistoryEntry {
  round: string
  after_round?: string
  file?: string
  generated_at?: string
  ready?: boolean
  needs_attention_count?: number
  items_count?: number
  comparison?: OsirisBriefHistoryComparison
}

export interface OsirisBriefHistoryData {
  ok?: boolean
  available?: boolean
  reason?: string
  schema?: string
  updated_at?: string
  max_entries?: number
  entries?: OsirisBriefHistoryEntry[]
}

interface OsirisBriefHistoryProps {
  history: OsirisBriefHistoryData | null
  loading?: boolean
  error?: string | null
  maxFiles?: number
}

function diffItemLabel(item: OsirisBriefHistoryDiffItem): string {
  return item.file || item.stable_id || item.source_id || item.id || ''
}

/**
 * R578: next-round brief history and round-to-round differences.
 * Pure presentational markup so the Audit view and SSR tests share one UI.
 */
export function OsirisBriefHistory({ history, loading = false, error = null, maxFiles = 20 }: OsirisBriefHistoryProps) {
  const entries = Array.isArray(history?.entries) ? history.entries : []
  const latest = entries[0] ?? null
  const comparison = latest?.comparison ?? null
  const added = Array.isArray(comparison?.added) ? comparison.added : []
  const removed = Array.isArray(comparison?.removed) ? comparison.removed : []
  const changed = Array.isArray(comparison?.changed) ? comparison.changed : []
  const limit = typeof history?.max_entries === 'number' ? history.max_entries : maxFiles
  return (
    <div
      data-osiris-brief-history
      role="region"
      aria-labelledby="osiris-brief-history-heading"
      className="space-y-3 rounded border border-line bg-raised/30 p-3"
    >
      <h4 id="osiris-brief-history-heading" className="text-body font-semibold text-ink">
        {__t('audit.osiris.round.history.title')}
      </h4>
      {loading && (
        <p role="status" className="text-body text-muted-ink">
          {__t('audit.osiris.round.history.loading')}
        </p>
      )}
      {error && (
        <p data-osiris-brief-history-error role="alert" className="text-body text-danger">
          {__t('audit.osiris.round.history.error')} {error}
        </p>
      )}
      {!loading && !error && entries.length === 0 && (
        <p data-osiris-brief-history-empty className="text-body text-muted-ink">
          {__t('audit.osiris.round.history.empty')}
        </p>
      )}
      {!loading && !error && entries.length > 0 && (
        <div className="space-y-3">
          <p data-osiris-brief-history-count className="font-mono text-micro text-muted-ink">
            {__t('audit.osiris.round.history.count', {
              count: formatNumber(entries.length),
              max: formatNumber(limit),
            })}
          </p>
          <ul className="space-y-1 font-mono text-micro text-ink">
            {entries.map((entry) => {
              const diff = entry.comparison
              const counts = {
                added: Array.isArray(diff?.added) ? diff.added.length : 0,
                removed: Array.isArray(diff?.removed) ? diff.removed.length : 0,
                changed: Array.isArray(diff?.changed) ? diff.changed.length : 0,
              }
              return (
                <li
                  key={entry.file || entry.round}
                  data-osiris-brief-history-row={entry.round}
                  data-osiris-brief-history-entry={entry.round}
                  className="space-y-0.5 border-b border-line/60 pb-1"
                >
                  <p className="break-words">
                    {__t('audit.osiris.round.history.summary', {
                      round: entry.round,
                      items: formatNumber(entry.items_count ?? 0),
                    })}{' '}
                    · {entry.ready ? __t('audit.osiris.round.readyYes') : __t('audit.osiris.round.readyNo')}
                    {entry.file ? ` · ${entry.file}` : ''}
                  </p>
                  <p data-osiris-brief-history-diff className="flex flex-wrap gap-x-3 text-muted-ink">
                    <span data-osiris-brief-diff-added>{__t('audit.osiris.round.history.added', { count: formatNumber(counts.added) })}</span>
                    <span data-osiris-brief-diff-removed>{__t('audit.osiris.round.history.removed', { count: formatNumber(counts.removed) })}</span>
                    <span data-osiris-brief-diff-changed>{__t('audit.osiris.round.history.changed', { count: formatNumber(counts.changed) })}</span>
                  </p>
                </li>
              )
            })}
          </ul>
          {latest && (
            <div data-osiris-brief-history-latest-comparison className="space-y-2 rounded border border-line bg-page p-3">
              <p className="font-mono text-micro text-ink">
                {comparison?.previous_round
                  ? __t('audit.osiris.round.history.previous', { round: comparison.previous_round })
                  : __t('audit.osiris.round.history.noPrevious')}
              </p>
              <p data-osiris-brief-diff-unchanged className="font-mono text-micro text-muted-ink">
                {__t('audit.osiris.round.history.unchanged', {
                  count: formatNumber(comparison?.unchanged_count ?? 0),
                })}
              </p>
              {added.length > 0 && (
                <div data-osiris-brief-comparison-added className="space-y-1">
                  <h5 className="text-micro font-semibold uppercase text-ok">{__t('audit.osiris.round.history.addedTitle')}</h5>
                  <ul className="space-y-0.5 font-mono text-micro text-ink">
                    {added.map((item, index) => (
                      <li key={`added-${item.stable_id ?? item.id ?? index}`} className="break-words">
                        + {diffItemLabel(item)}{item.status ? ` · ${item.status}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {removed.length > 0 && (
                <div data-osiris-brief-comparison-removed className="space-y-1">
                  <h5 className="text-micro font-semibold uppercase text-warn">{__t('audit.osiris.round.history.removedTitle')}</h5>
                  <ul className="space-y-0.5 font-mono text-micro text-ink">
                    {removed.map((item, index) => (
                      <li key={`removed-${item.stable_id ?? item.id ?? index}`} className="break-words">
                        − {diffItemLabel(item)}{item.status ? ` · ${item.status}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {changed.length > 0 && (
                <div data-osiris-brief-comparison-changed className="space-y-1">
                  <h5 className="text-micro font-semibold uppercase text-ink">{__t('audit.osiris.round.history.changedTitle')}</h5>
                  <ul className="space-y-0.5 font-mono text-micro text-ink">
                    {changed.map((item, index) => (
                      <li key={`changed-${item.stable_id ?? item.id ?? index}`} className="break-words">
                        ~ {diffItemLabel(item)} ·{' '}
                        {__t('audit.osiris.round.history.changedFields', {
                          fields: (item.changed_fields ?? []).join(', '),
                        })}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
