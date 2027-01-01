import { Search } from 'lucide-react'

import { formatTimestamp } from '../lib/api'
import { ConformanceScorePanel } from '../components/ConformanceScorePanel'
import { PerformanceChartsPanel } from '../components/PerformanceChartsPanel'
import { SepVotingReadinessPanel } from '../components/SepVotingReadinessPanel'
import { ListState } from '../components/ListState'
import { __t, formatNumber, type CatalogKey } from '../lib/i18n'
import {
  TOOL_SEARCH_QUALITY_GENERATED_AT,
  TOOL_SEARCH_QUALITY_SETS,
  TOOL_SEARCH_QUALITY_SOURCE,
  type QualityMetrics,
  type QualitySet,
} from '../lib/tool-search-quality'

const SET_NAME_KEYS: Record<string, CatalogKey> = {
  control1: 'quality.set.control1',
  control2: 'quality.set.control2',
  control3: 'quality.set.control3',
  control4: 'quality.set.control4',
  control5: 'quality.set.control5',
  control6: 'quality.set.control6',
  control7: 'quality.set.control7',
  control8: 'quality.set.control8',
}

function setName(id: string): string {
  const key = SET_NAME_KEYS[id]
  return key ? __t(key) : id
}

function roleName(role: QualitySet['role']): string {
  return role === 'measurement' ? __t('quality.role.measurement') : __t('quality.role.tuning')
}

function decimal(value: number): string {
  return formatNumber(value, { minimumFractionDigits: 3, maximumFractionDigits: 3 })
}

function percent(value: number): string {
  return formatNumber(value, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
}

function noTool(metrics: QualityMetrics): string {
  return `${metrics.noToolCorrect}/${metrics.noToolTotal}`
}

function sameMetrics(a: QualityMetrics, b: QualityMetrics): boolean {
  return (
    a.top1 === b.top1 &&
    a.top3 === b.top3 &&
    a.mrr === b.mrr &&
    a.noToolCorrect === b.noToolCorrect &&
    a.noToolTotal === b.noToolTotal
  )
}

function scoreCells(metrics: QualityMetrics) {
  return (
    <>
      <td className="px-2 py-1.5 text-right font-mono tabular-nums">{decimal(metrics.top1)}</td>
      <td className="px-2 py-1.5 text-right font-mono tabular-nums">{decimal(metrics.top3)}</td>
      <td className="px-2 py-1.5 text-right font-mono tabular-nums">{decimal(metrics.mrr)}</td>
      <td className="px-2 py-1.5 text-right font-mono tabular-nums">{noTool(metrics)}</td>
    </>
  )
}

function SetLabel({ set }: { set: QualitySet }) {
  const name = setName(set.id)
  return (
    <th scope="row" className="px-2 py-1.5 text-left align-top font-normal">
      <span className="block font-mono text-xs font-semibold text-ink">{set.id}</span>
      {name !== set.id && <span className="block text-[11px] text-muted-ink">{name}</span>}
    </th>
  )
}

export function QualityView() {
  const tuning = TOOL_SEARCH_QUALITY_SETS.filter((set) => set.role === 'tuning')
  const measurement = TOOL_SEARCH_QUALITY_SETS.filter((set) => set.role === 'measurement')
  const points = measurement.filter((set) => set.firstRun !== null)
  const maxTop1 = 1

  return (
    <div className="space-y-4">
      <div className="tube phosphor">
        <div className="tube-content flex flex-col gap-3 p-5">
          <div className="flex min-w-0 items-center gap-2">
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('quality.title')}</h2>
          </div>
          <p className="text-body text-ink">{__t('quality.subtitle')}</p>
          <p className="font-mono text-micro tabular-nums text-ink">
            {__t('quality.generated', { when: formatTimestamp(TOOL_SEARCH_QUALITY_GENERATED_AT) })}
            <br />
            {__t('quality.sourceLabel', { source: TOOL_SEARCH_QUALITY_SOURCE })}
          </p>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>

      <ConformanceScorePanel />

      <SepVotingReadinessPanel />

      <PerformanceChartsPanel />

      <section className="border border-line bg-surface p-4" aria-labelledby="quality-tool-health-heading">
        <h3 id="quality-tool-health-heading" className="text-sm font-semibold text-ink">
          {__t('quality.toolHealth.title')}
        </h3>
        <p className="mt-1 text-xs text-muted-ink">
          {__t('quality.toolHealth.help')}
        </p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[800px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line text-muted-ink">
                <th scope="col" className="px-2 py-1.5 font-normal">{__t('quality.table.tool')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('quality.table.calls')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('quality.table.p50')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('quality.table.p95')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('quality.table.lastCall')}</th>
              </tr>
            </thead>
            <tbody>
              {/***** tool health rows rendered by React *****/}
            </tbody>
          </table>
        </div>
      </section>

      <section className="border border-line bg-surface p-4" aria-labelledby="quality-chart-heading">
        <h3 id="quality-chart-heading" className="text-sm font-semibold text-ink">
          {__t('quality.chart.title')}
        </h3>
        <p className="mt-1 text-xs text-muted-ink">{__t('quality.chart.help')}</p>
        {points.length === 0 ? (
          <div className="mt-4">
            <ListState
              kind="empty"
              message={__t('r352.empty.none')}
              actionLabel={__t('r352.action.refresh')}
              onAction={() => window.location.reload()}
            />
          </div>
        ) : (
        <ol className="mt-4 space-y-3">
          {points.map((set) => {
            const value = set.firstRun!.top1
            return (
              <li key={set.id} className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="min-w-0 text-xs text-ink">
                    <span className="font-mono font-semibold">{set.id}</span>
                    {' · '}
                    {setName(set.id)}
                  </span>
                  <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-ink">
                    {percent(value)}
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded bg-raised" aria-hidden="true">
                  <div
                    className="h-full rounded bg-accent"
                    style={{ width: `${Math.max(0, Math.min(100, (value / maxTop1) * 100))}%` }}
                  />
                </div>
              </li>
            )
          })}
        </ol>
        )}
      </section>

      <section className="border border-line bg-surface p-4" aria-labelledby="quality-why-heading">
        <h3 id="quality-why-heading" className="text-sm font-semibold text-ink">
          {__t('quality.why.title')}
        </h3>
        <div className="mt-2 space-y-2 text-xs text-ink">
          <p>{__t('quality.why.firstRun')}</p>
          <p>{__t('quality.why.afterFix')}</p>
          <p>{__t('quality.why.tuning')}</p>
        </div>
      </section>

      <section className="border border-line bg-surface p-4" aria-labelledby="quality-measurement-heading">
        <h3 id="quality-measurement-heading" className="text-sm font-semibold text-ink">
          {__t('quality.group.measurement.title')}
        </h3>
        <p className="mt-1 text-xs text-muted-ink">{__t('quality.group.measurement.help')}</p>
        {measurement.length === 0 ? (
          <div className="mt-3">
            <ListState
              kind="empty"
              message={__t('r352.empty.none')}
              actionLabel={__t('r352.action.refresh')}
              onAction={() => window.location.reload()}
            />
          </div>
        ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line text-muted-ink">
                <th scope="col" className="px-2 py-1.5 font-normal">{__t('quality.table.set')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('quality.table.queries')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('quality.table.firstTop1')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('quality.table.firstTop3')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('quality.table.firstMrr')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('quality.table.firstNoTool')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('quality.table.afterFix')}</th>
              </tr>
            </thead>
            <tbody>
              {measurement.map((set) => (
                <tr key={set.id} className="border-b border-line/70">
                  <SetLabel set={set} />
                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">{formatNumber(set.queries)}</td>
                  {scoreCells(set.firstRun!)}
                  <td className="px-2 py-1.5 text-right font-mono tabular-nums text-muted-ink">
                    {sameMetrics(set.afterFix, set.firstRun!) ? (
                      '—'
                    ) : (
                      <>
                        {decimal(set.afterFix.top1)} / {decimal(set.afterFix.top3)} / {decimal(set.afterFix.mrr)}
                        {' · '}
                        {noTool(set.afterFix)}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </section>

      <section className="border border-line bg-surface p-4" aria-labelledby="quality-tuning-heading">
        <h3 id="quality-tuning-heading" className="text-sm font-semibold text-ink">
          {__t('quality.group.tuning.title')}
        </h3>
        <p className="mt-1 text-xs text-muted-ink">{__t('quality.group.tuning.help')}</p>
        {tuning.length === 0 ? (
          <div className="mt-3">
            <ListState
              kind="empty"
              message={__t('r352.empty.none')}
              actionLabel={__t('r352.action.refresh')}
              onAction={() => window.location.reload()}
            />
          </div>
        ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line text-muted-ink">
                <th scope="col" className="px-2 py-1.5 font-normal">{__t('quality.table.set')}</th>
                <th scope="col" className="px-2 py-1.5 font-normal">{__t('quality.table.role')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('quality.table.queries')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('quality.table.current')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('quality.table.noTool')}</th>
              </tr>
            </thead>
            <tbody>
              {tuning.map((set) => (
                <tr key={set.id} className="border-b border-line/70">
                  <SetLabel set={set} />
                  <td className="px-2 py-1.5 align-top text-muted-ink">{roleName(set.role)}</td>
                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">{formatNumber(set.queries)}</td>
                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                    {decimal(set.afterFix.top1)} / {decimal(set.afterFix.top3)} / {decimal(set.afterFix.mrr)}
                  </td>
                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">{noTool(set.afterFix)}</td>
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
