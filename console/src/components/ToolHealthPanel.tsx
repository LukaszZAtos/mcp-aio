import { AlertTriangle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { __t, formatNumber, formatPercent, type CatalogKey } from '../lib/i18n'
import {
  TOOL_HEALTH_LIMIT,
  TOOL_HEALTH_SORTS,
  TOOL_HEALTH_WINDOW_MINUTES,
  parseToolHealth,
  toolHealthRequest,
  type ToolHealthReport,
  type ToolHealthRow,
  type ToolHealthSeverity,
} from '../lib/tool-health'
import { ListState, safeErrorMessage } from './ListState'

/*
  R609: per-tool health table fed by GET /api/observability/tools.

  The Quality view mounts this panel inside its tool health section. It uses
  only keys that already exist in the six locales: quality.table.tool,
  quality.table.calls and quality.table.lastCall for the shared column names,
  and toolObs.* for the filters, sorting, alerts, states and paging.
*/

interface ToolHealthPanelProps {
  refreshSignal?: number
  limit?: number
}

const ALERT_BOX: Record<ToolHealthSeverity, string> = {
  high: 'border-danger/70 bg-danger/20 text-danger',
  medium: 'border-warn/60 bg-warn/20 text-warn',
  low: 'border-ph-faint bg-ph/10 text-ph',
}

const ALERT_LABEL: Record<ToolHealthSeverity, CatalogKey> = {
  high: 'toolObs.alert.high',
  medium: 'toolObs.alert.medium',
  low: 'toolObs.alert.low',
}

function signedPct(value: number | null): string {
  if (value === null) return '—'
  return value > 0
    ? `+${formatNumber(value, { maximumFractionDigits: 1 })}%`
    : `${formatNumber(value, { maximumFractionDigits: 1 })}%`
}

function trendText(row: ToolHealthRow): string {
  if (row.trend.previousCalls <= 0) return '—'
  return `${signedPct(row.trend.callsDeltaPct)} / ${signedPct(row.trend.errorRateDeltaPts)} / ${signedPct(row.trend.avgPayloadDeltaPct)}`
}

export function ToolHealthPanel({ refreshSignal = 0, limit = TOOL_HEALTH_LIMIT }: ToolHealthPanelProps) {
  const [obs, setObs] = useState<ToolHealthReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [nameInput, setNameInput] = useState('')
  const [filters, setFilters] = useState({ name: '', group: '', sort: 'p95Ms', order: 'desc' as const, offset: 0 })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const raw = await apiRequest<unknown>(
        toolHealthRequest(
          {
            name: filters.name,
            group: filters.group,
            sort: filters.sort,
            order: filters.order,
            offset: filters.offset,
          },
          limit,
          TOOL_HEALTH_WINDOW_MINUTES,
        ),
      )
      setObs(parseToolHealth(raw))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('toolObs.loadError'))
    } finally {
      setLoading(false)
    }
  }, [filters, limit])

  useEffect(() => {
    void load()
  }, [load, refreshSignal])

  return (
    <div className="space-y-3" data-r609-tool-health>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-mono text-micro text-muted-ink">
          {obs
            ? __t('toolObs.window', { minutes: formatNumber(obs.windowMinutes) })
            : __t('toolObs.loading')}
        </span>
        {obs && (
          <span className="font-mono text-micro text-muted-ink">
            {__t('toolObs.alert.badge', { count: formatNumber(obs.alerts.length) })}
          </span>
        )}
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('toolObs.loadError'))}
          onAction={() => void load()}
        />
      )}

      {obs && obs.alerts.length > 0 && (
        <div className="space-y-1.5">
          <h4 className="font-mono text-micro uppercase tracking-wide text-ph">
            {__t('toolObs.alert.heading', { count: formatNumber(obs.alerts.length) })}
          </h4>
          <ul className="space-y-1">
            {obs.alerts.map((alert) => (
              <li
                key={alert.id}
                className={`flex flex-wrap items-baseline gap-x-2 border-l-2 px-2 py-1 text-micro ${ALERT_BOX[alert.severity]}`}
              >
                <span className="font-mono uppercase">{__t(ALERT_LABEL[alert.severity])}</span>
                <span className="font-mono text-ph">{alert.subject}</span>
                <span className="text-ink">{alert.summary}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {obs && obs.alerts.length === 0 && (
        <p className="font-mono text-micro text-muted-ink">{__t('toolObs.alert.none')}</p>
      )}

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          setFilters((current) => ({ ...current, name: nameInput.trim().slice(0, 120), offset: 0 }))
        }}
      >
        <label className="flex min-w-0 flex-col gap-1 font-mono text-micro text-muted-ink">
          <span>{__t('toolObs.filter.name')}</span>
          <input
            type="search"
            value={nameInput}
            onChange={(event) => setNameInput(event.target.value)}
            placeholder={__t('toolObs.filter.namePlaceholder')}
            className="min-h-8 w-40 border border-ph-faint bg-bg px-2 py-1 font-mono text-micro text-ink"
          />
        </label>
        <label className="flex flex-col gap-1 font-mono text-micro text-muted-ink">
          <span>{__t('toolObs.filter.group')}</span>
          <select
            value={filters.group}
            onChange={(event) =>
              setFilters((current) => ({ ...current, group: event.target.value, offset: 0 }))
            }
            className="min-h-8 border border-ph-faint bg-bg px-2 py-1 font-mono text-micro text-ink"
          >
            <option value="">{__t('toolObs.filter.allGroups')}</option>
            {(obs?.facets.groups ?? []).map((group) => (
              <option key={group} value={group}>
                {group}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-mono text-micro text-muted-ink">
          <span>{__t('toolObs.sort.label')}</span>
          <select
            value={filters.sort}
            onChange={(event) =>
              setFilters((current) => ({ ...current, sort: event.target.value, offset: 0 }))
            }
            className="min-h-8 border border-ph-faint bg-bg px-2 py-1 font-mono text-micro text-ink"
          >
            {TOOL_HEALTH_SORTS.map((option) => (
              <option key={option.value} value={option.value}>
                {__t(option.labelKey)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="inline-flex min-h-8 cursor-pointer items-center border-2 border-ph-faint px-3 py-1.5 text-micro text-ph hover:bg-ph/15"
        >
          {__t('toolObs.filter.apply')}
        </button>
      </form>

      <div className="overflow-x-auto" tabIndex={0} aria-label={__t('toolObs.title')}>
        <table className="w-full min-w-[54rem] border-collapse text-left text-micro">
          <thead>
            <tr className="border-b border-line text-muted-ink">
              <th scope="col" className="px-2 py-1.5 font-medium">{__t('quality.table.tool')}</th>
              <th scope="col" className="px-2 py-1.5 font-medium">{__t('toolObs.col.group')}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('quality.table.calls')}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('toolObs.col.errors')}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('toolObs.col.errorRate')}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('toolObs.col.latency')}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('toolObs.col.payload')}</th>
              <th scope="col" className="px-2 py-1.5 font-medium">{__t('quality.table.lastCall')}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('toolObs.col.trend')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && !obs && (
              <tr>
                <td colSpan={9} className="px-2 py-2 text-ink">{__t('toolObs.loading')}</td>
              </tr>
            )}
            {obs && obs.tools.length === 0 && !loading && (
              <tr>
                <td colSpan={9} className="px-2 py-2 text-ink">{__t('toolObs.noData')}</td>
              </tr>
            )}
            {(obs?.tools ?? []).map((row) => (
              <tr key={row.tool} className="border-b border-line align-top">
                <td className="px-2 py-1.5 font-mono text-ink">
                  <span>{row.tool}</span>
                  {row.alerts.length > 0 && (
                    <span className="ml-1 inline-flex items-center gap-1 border border-danger/70 bg-danger/20 px-1 text-micro text-danger">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      {__t('toolObs.alert.badge', { count: formatNumber(row.alerts.length) })}
                    </span>
                  )}
                </td>
                <td className="px-2 py-1.5 text-muted-ink">{row.group}</td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatNumber(row.calls)}</td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatNumber(row.errors)}</td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatPercent(row.errorRate, 1)}</td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                  <span title={__t('quality.table.p50')}>{formatNumber(row.p50Ms)}</span>
                  {' / '}
                  <span title={__t('quality.table.p95')}>{formatNumber(row.p95Ms)}</span>
                  {' / '}
                  {formatNumber(row.p99Ms)}
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                  {formatNumber(row.avgPayloadBytes)} / {formatNumber(row.maxPayloadBytes)}
                </td>
                <td className="px-2 py-1.5 font-mono text-micro text-ink">{formatTimestamp(row.lastCallAt)}</td>
                <td
                  className="px-2 py-1.5 text-right font-mono tabular-nums text-ink"
                  title={row.trend.previousCalls > 0 ? undefined : __t('toolObs.trendNone')}
                >
                  {trendText(row)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {obs && (
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-micro text-muted-ink">
          <span>
            {__t('toolObs.paging', {
              from: formatNumber(obs.paging.total === 0 ? 0 : obs.paging.offset + 1),
              to: formatNumber(obs.paging.offset + obs.paging.returned),
              total: formatNumber(obs.paging.total),
            })}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={obs.paging.offset <= 0}
              onClick={() =>
                setFilters((current) => ({ ...current, offset: Math.max(0, current.offset - limit) }))
              }
              className="border border-ph-faint px-2 py-1 text-micro text-ph disabled:opacity-40"
            >
              {__t('toolObs.prev')}
            </button>
            <button
              type="button"
              disabled={!obs.paging.hasMore}
              onClick={() =>
                setFilters((current) => ({ ...current, offset: obs.paging.nextOffset ?? current.offset }))
              }
              className="border border-ph-faint px-2 py-1 text-micro text-ph disabled:opacity-40"
            >
              {__t('toolObs.next')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
