import { useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { __t, formatNumber } from '../lib/i18n'
import type {
  PerformanceAuditReport,
  PerformanceDevice,
  PerformanceMetrics,
  PerformancePage,
  PerformanceSnapshot,
} from '../lib/r604-performance'

const METRICS: { key: PerformanceMetrics; label: 'r604.metric.lcp' | 'r604.metric.cls' | 'r604.metric.inp' | 'r604.metric.ttfb'; digits: number }[] = [
  { key: 'lcpMs', label: 'r604.metric.lcp', digits: 0 },
  { key: 'cls', label: 'r604.metric.cls', digits: 4 },
  { key: 'inpMs', label: 'r604.metric.inp', digits: 0 },
  { key: 'ttfbMs', label: 'r604.metric.ttfb', digits: 0 },
]

function metricValue(snapshot: PerformanceSnapshot, metric: PerformanceMetrics): number {
  return snapshot.field[metric]
}

function valueLabel(page: PerformancePage, kind: 'before' | 'after', device: PerformanceDevice, metric: PerformanceMetrics, digits: number): string {
  const snapshot = page[kind][device]
  if (metric === 'inpMs' && snapshot.field.inpBelow16ms) return '<16'
  return formatNumber(metricValue(snapshot, metric), { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

function shortKb(bytes: number): string {
  return formatNumber(Math.round(bytes / 1024))
}

function MetricChart({ pages, device, metric, digits }: { pages: PerformancePage[]; device: PerformanceDevice; metric: PerformanceMetrics; digits: number }) {
  const width = 360
  const height = 156
  const left = 6
  const right = 6
  const top = 22
  const baseline = 130
  const plotHeight = baseline - top
  const values = pages.flatMap((page) => [metricValue(page.before[device], metric), metricValue(page.after[device], metric)])
  const max = Math.max(...values, metric === 'cls' ? 0.002 : 1)
  const groupWidth = (width - left - right) / pages.length
  const barWidth = Math.min(14, groupWidth * 0.28)
  const gap = 3
  const title = __t('r604.chart.title')

  return (
    <figure className="min-w-0 rounded border border-line bg-canvas p-2">
      <figcaption className="mb-1 flex flex-wrap items-baseline justify-between gap-1 text-xs font-semibold text-ink">
        <span>{__t(METRICS.find((entry) => entry.key === metric)!.label)}</span>
        <span className="font-mono text-micro text-muted-ink">
          {valueLabel(pages[0]!, 'before', device, metric, digits)} → {valueLabel(pages[0]!, 'after', device, metric, digits)}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={`${title}: ${__t(METRICS.find((entry) => entry.key === metric)!.label)}`}>
        <title>{`${title}: ${__t(METRICS.find((entry) => entry.key === metric)!.label)} (${__t(device === 'mobile' ? 'r604.device.mobile' : 'r604.device.desktop')})`}</title>
        {pages.map((page, index) => {
          const x = left + index * groupWidth + groupWidth / 2
          const beforeValue = metricValue(page.before[device], metric)
          const afterValue = metricValue(page.after[device], metric)
          const beforeHeight = Math.max(1, (beforeValue / max) * plotHeight)
          const afterHeight = Math.max(1, (afterValue / max) * plotHeight)
          const beforeX = x - gap / 2 - barWidth
          const afterX = x + gap / 2
          return (
            <g key={page.lang}>
              <rect x={beforeX} y={baseline - beforeHeight} width={barWidth} height={beforeHeight} rx="1" style={{ fill: 'var(--chart-4)' }}>
                <title>{`${page.lang.toUpperCase()} ${__t('r604.legend.before')}: ${valueLabel(page, 'before', device, metric, digits)}`}</title>
              </rect>
              <rect x={afterX} y={baseline - afterHeight} width={barWidth} height={afterHeight} rx="1" style={{ fill: 'var(--chart-2)' }}>
                <title>{`${page.lang.toUpperCase()} ${__t('r604.legend.after')}: ${valueLabel(page, 'after', device, metric, digits)}`}</title>
              </rect>
              <text x={x} y={baseline + 15} textAnchor="middle" className="fill-muted-ink" style={{ fontSize: 9, fontFamily: 'var(--font-mono, monospace)' }}>
                {page.lang.toUpperCase()}
              </text>
            </g>
          )
        })}
        <line x1={left} y1={baseline} x2={width - right} y2={baseline} stroke="currentColor" strokeOpacity="0.25" />
      </svg>
    </figure>
  )
}

export function PerformanceChartsPanel() {
  const [data, setData] = useState<PerformanceAuditReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [device, setDevice] = useState<PerformanceDevice>('mobile')

  const load = () => {
    setLoading(true)
    setError(null)
    apiRequest<PerformanceAuditReport>('/api/performance/audit')
      .then((result) => setData(result))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  return (
    <section className="border border-line bg-surface p-4 space-y-3" data-r604-performance>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">{__t('r604.title')}</h3>
        {data && (
          <div className="flex flex-wrap gap-1" role="group" aria-label={__t('r604.device')}>
            {(['mobile', 'desktop'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setDevice(option)}
                aria-pressed={device === option}
                className={`rounded border px-2 py-0.5 font-mono text-xs cursor-pointer ${
                  device === option ? 'border-brand bg-raised text-ink' : 'border-line bg-canvas text-muted-ink'
                }`}
              >
                {__t(option === 'mobile' ? 'r604.device.mobile' : 'r604.device.desktop')}
              </button>
            ))}
          </div>
        )}
      </div>
      {loading && <p className="text-xs text-muted-ink">{__t('r604.loading')}</p>}
      {!loading && error && (
        <div className="space-y-1 text-xs">
          <p className="text-danger">{__t('r604.error')}: {error}</p>
          <button type="button" onClick={load} className="rounded border border-line bg-raised px-2 py-1 text-ink cursor-pointer">
            {__t('r604.retry')}
          </button>
        </div>
      )}
      {!loading && !error && data && (
        <>
          <p className="font-mono text-micro text-muted-ink break-all">
            {__t('r604.meta', {
              url: data.liveUrl,
              before: data.beforeBuildId,
              after: data.afterBuildId,
              when: formatTimestamp(data.generatedAt),
            })}
          </p>
          <p className="font-mono text-micro text-muted-ink break-words">{__t('r604.source', { source: data.source })}</p>
          <p className="text-xs text-muted-ink break-words">{__t('r604.chart.help')}</p>

          <div className="flex flex-wrap items-center gap-3 text-micro text-muted-ink">
            <span className="inline-flex items-center gap-1">
              <span aria-hidden className="inline-block h-2 w-3 rounded-sm" style={{ background: 'var(--chart-4)' }} />
              {__t('r604.legend.before')}
            </span>
            <span className="inline-flex items-center gap-1">
              <span aria-hidden className="inline-block h-2 w-3 rounded-sm" style={{ background: 'var(--chart-2)' }} />
              {__t('r604.legend.after')}
            </span>
          </div>

          <div className="space-y-1">
            <h4 className="text-xs font-semibold text-ink">{__t('r604.chart.title')}</h4>
            <div className="grid gap-2 sm:grid-cols-2">
              {METRICS.map((metric) => (
                <MetricChart key={metric.key} pages={data.pages} device={device} metric={metric.key} digits={metric.digits} />
              ))}
            </div>
          </div>

          <div className="space-y-1 border-t border-line pt-2">
            <h4 className="text-xs font-semibold text-ink">{__t('r604.breakdown.title')}</h4>
            <ul className="space-y-1 text-xs text-muted-ink">
              {data.pages.map((page) => (
                <li key={page.lang} className="break-words">
                  <span className="font-mono font-semibold text-ink">{page.lang.toUpperCase()}</span>{' '}
                  {__t('r604.breakdown.row', {
                    js: shortKb(page.before[device].field.jsBytes),
                    fonts: shortKb(page.before[device].field.fontBytes),
                    images: shortKb(page.before[device].field.imageBytes),
                    total: shortKb(page.before[device].field.totalBytes),
                  })}{' '}
                  → {shortKb(page.after[device].field.totalBytes)} kB
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-1 border-t border-line pt-2">
            <h4 className="text-xs font-semibold text-ink">{__t('r604.lighthouse.title')}</h4>
            <p className="text-micro text-muted-ink break-words">{__t('r604.lighthouse.help')}</p>
            <ul className="space-y-1 text-xs">
              {data.pages.map((page) => (
                <li key={page.lang} className="rounded border border-line bg-canvas p-2 space-y-0.5">
                  <p className="font-mono font-semibold text-ink">
                    {page.lang.toUpperCase()} · {__t('r604.metric.lighthouse')}: {page.before[device].lighthouse.performance} → {page.after[device].lighthouse.performance}
                  </p>
                  <p className="font-mono text-micro text-muted-ink break-words">
                    {__t('r604.lighthouse.row', {
                      perf: String(page.before[device].lighthouse.performance),
                      a11y: String(page.before[device].lighthouse.accessibility),
                      bp: String(page.before[device].lighthouse.bestPractices),
                      seo: String(page.before[device].lighthouse.seo),
                      lcp: String(page.before[device].lighthouse.lcpMs),
                      cls: formatNumber(page.before[device].lighthouse.cls, { minimumFractionDigits: 4, maximumFractionDigits: 4 }),
                      tbt: String(page.before[device].lighthouse.tbtMs),
                    })}
                  </p>
                  <p className="font-mono text-micro text-muted-ink break-words">
                    {__t('r604.lighthouse.row', {
                      perf: String(page.after[device].lighthouse.performance),
                      a11y: String(page.after[device].lighthouse.accessibility),
                      bp: String(page.after[device].lighthouse.bestPractices),
                      seo: String(page.after[device].lighthouse.seo),
                      lcp: String(page.after[device].lighthouse.lcpMs),
                      cls: formatNumber(page.after[device].lighthouse.cls, { minimumFractionDigits: 4, maximumFractionDigits: 4 }),
                      tbt: String(page.after[device].lighthouse.tbtMs),
                    })}
                  </p>
                </li>
              ))}
            </ul>
            <p className="font-mono text-micro text-muted-ink break-words">
              {__t('r604.ci.before', { run: String(data.ciRuns.before) })} · {__t('r604.ci.after', { run: String(data.ciRuns.after) })}
            </p>
            <p className="text-micro text-muted-ink break-words">
              {__t('r604.measurement.source', { detail: device === 'mobile' ? data.measurement.mobile : data.measurement.desktop })}
            </p>
          </div>
        </>
      )}
    </section>
  )
}
