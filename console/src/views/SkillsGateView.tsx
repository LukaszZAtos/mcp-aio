import { skillHistory } from '../lib/skill-history'
import { __t, formatNumber, type CatalogKey } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { ExternalLink, ListChecks, RefreshCw } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'

const SkillProvenancePanel = lazy(() => import('../components/SkillProvenancePanel'))
const SkillMarketplacePanel = lazy(() => import('../components/SkillMarketplacePanel'))

interface SkillsGateViewProps {
  refreshSignal: number
}

type SkillStatus = 'candidate' | 'promoted' | 'demoted' | 'rejected'
type StatusFilter = SkillStatus | 'all'
type SortKey =
  | 'skill'
  | 'status'
  | 'successful'
  | 'successRatePct'
  | 'confidenceUpperBoundPct'
  | 'averageCostTokens'
  | 'ageHours'
  | 'missingCount'
type SortDir = 'asc' | 'desc'

interface SkillGateRow {
  version: string | null
  history: ReturnType<typeof skillHistory>
  skill: string | null
  slug: string | null
  status: SkillStatus | null
  successful: number | null
  totalRuns: number | null
  successRatePct: number | null
  confidenceUpperBoundPct: number | null
  averageCostTokens: number | null
  averageCostLimitTokens: number | null
  ageHours: number | null
  missing: string[] | null
}

interface ReportInfo {
  damagedSkillSlugs: string[]
  rows: SkillGateRow[] | null
  counts: Record<SkillStatus, number> & { total: number }
  generatedAt: string | null
}

interface SkillsData {
  untracked: string[] | null
  report: ReportInfo | null
}

const STATUS_META: Record<SkillStatus, { labelKey: CatalogKey; box: string }> = {
  candidate: { labelKey: 'skills.status.candidate', box: 'border-warn/60 bg-warn/20 text-ink' },
  promoted: { labelKey: 'skills.status.promoted', box: 'border-ok/60 bg-ok/20 text-ink' },
  demoted: { labelKey: 'skills.status.demoted', box: 'border-ph-faint bg-ph/15 text-ink' },
  rejected: { labelKey: 'skills.status.rejected', box: 'border-danger/70 bg-danger/20 text-ink' },
}

const FILTERS: Array<{ id: StatusFilter; labelKey: CatalogKey }> = [
  { id: 'all', labelKey: 'skills.filter.all' },
  { id: 'candidate', labelKey: 'skills.status.candidate' },
  { id: 'promoted', labelKey: 'skills.status.promoted' },
  { id: 'demoted', labelKey: 'skills.status.demoted' },
  { id: 'rejected', labelKey: 'skills.status.rejected' },
]

const STATUS_ORDER: Record<SkillStatus, number> = { candidate: 0, promoted: 1, demoted: 2, rejected: 3 }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function statusOrNull(value: unknown): SkillStatus | null {
  return value === 'candidate' || value === 'promoted' || value === 'demoted' || value === 'rejected'
    ? value
    : null
}

function parseRow(value: unknown, fallbackStatus: SkillStatus): SkillGateRow | null {
  if (!isRecord(value)) return null
  const runs = isRecord(value.runs) ? value.runs : null
  const missing = Array.isArray(value.missing)
    ? value.missing.filter((item): item is string => typeof item === 'string')
    : null
  return {
    version: typeof value.skillVersion === 'string' && /^v[1-9]\d*$/.test(value.skillVersion) ? value.skillVersion : null,
    history: skillHistory(value.recent),
    skill: strOrNull(value.skill),
    slug: strOrNull(value.slug),
    status: statusOrNull(value.status) ?? fallbackStatus,
    successful: numOrNull(runs?.successful),
    totalRuns: numOrNull(runs?.total),
    successRatePct: numOrNull(value.successRatePct),
    confidenceUpperBoundPct: numOrNull(value.confidenceUpperBoundPct),
    averageCostTokens: numOrNull(runs?.averageCostTokens),
    averageCostLimitTokens: numOrNull(value.averageCostLimitTokens),
    ageHours: numOrNull(value.ageHours),
    missing,
  }
}

function parseReport(value: unknown): ReportInfo | null {
  if (!isRecord(value)) return null
  const countsRaw = isRecord(value.counts) ? value.counts : {}
  const counts = {
    total: numOrNull(countsRaw.total) ?? 0,
    candidate: numOrNull(countsRaw.candidate) ?? 0,
    promoted: numOrNull(countsRaw.promoted) ?? 0,
    demoted: numOrNull(countsRaw.demoted) ?? 0,
    rejected: numOrNull(countsRaw.rejected) ?? 0,
  }
  const groups: Array<[SkillStatus, string]> = [
    ['candidate', 'candidates'],
    ['promoted', 'promoted'],
    ['demoted', 'demoted'],
    ['rejected', 'rejected'],
  ]
  let rows: SkillGateRow[] | null = null
  let sawList = false
  for (const [status, key] of groups) {
    const list = value[key]
    if (!Array.isArray(list)) continue
    sawList = true
    rows = rows ?? []
    for (const item of list) {
      const row = parseRow(item, status)
      if (row) rows.push(row)
    }
  }
  return {
    damagedSkillSlugs: Array.isArray(value.damagedSkillSlugs)
      ? value.damagedSkillSlugs.filter((slug): slug is string => typeof slug === 'string' && slug.length > 0)
      : [],
    rows: sawList ? rows : null,
    counts,
    generatedAt: strOrNull(value.generatedAt),
  }
}

function parseSkills(raw: unknown, catalog: unknown): SkillsData {
  const root = isRecord(raw) ? raw : {}
  const report = parseReport(root.report)
  if (!report?.rows || !isRecord(catalog) || !Array.isArray(catalog.skills)) return { report, untracked: null }
  const tracked = new Set([...report.rows.map(row => row.slug), ...report.damagedSkillSlugs])
  const untracked = catalog.skills.flatMap(item =>
    isRecord(item) && typeof item.slug === 'string' && !tracked.has(item.slug) ? [item.slug] : [])
  return { report, untracked }
}

function sortRows(rows: SkillGateRow[], key: SortKey, dir: SortDir): SkillGateRow[] {
  const factor = dir === 'asc' ? 1 : -1
  const valueOf = (row: SkillGateRow): string | number | null => {
    if (key === 'status') return row.status === null ? null : STATUS_ORDER[row.status]
    if (key === 'skill') return row.skill
    if (key === 'missingCount') return row.missing === null ? null : row.missing.length
    return row[key]
  }
  return [...rows].sort((a, b) => {
    const left = valueOf(a)
    const right = valueOf(b)
    if (left === null && right === null) return 0
    if (left === null) return 1
    if (right === null) return -1
    if (typeof left === 'string' && typeof right === 'string') return left.localeCompare(right) * factor
    return (Number(left) - Number(right)) * factor
  })
}

export function SkillsGateView({ refreshSignal }: SkillsGateViewProps) {
  const [data, setData] = useState<SkillsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastReadAt, setLastReadAt] = useState<string | null>(null)
  const [filter, setFilter] = useState<StatusFilter>('all')
  const [sortKey, setSortKey] = useState<SortKey>('status')
  const [sortDir, setSortDir] = useState<SortDir>('asc')
  const inFlightRef = useRef(false)
  const refreshQueued = useRef(false)

  const load = useCallback(async () => {
    if (inFlightRef.current) {
      refreshQueued.current = true
      return
    }
    inFlightRef.current = true
    setLoading(true)
    try {
      do {
        refreshQueued.current = false
        try {
          // A caller with trace access may lack permission to list installed skills.
          const [raw, catalog] = await Promise.all([
            apiRequest<unknown>('/api/skills/gate'),
            apiRequest<unknown>('/api/skills').catch(() => null),
          ])
          setData(parseSkills(raw, catalog))
          setError(null)
          setLastReadAt(new Date().toISOString())
        } catch (err) {
          setError(err instanceof Error ? err.message : '')
        }
      } while (refreshQueued.current)
    } finally {
      inFlightRef.current = false
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshSignal])

  const report = data?.report ?? null
  const allRows = report?.rows ?? null
  const counts = report?.counts ?? null

  const visibleRows = useMemo(() => {
    if (!allRows) return null
    const filtered = filter === 'all' ? allRows : allRows.filter((row) => row.status === filter)
    return sortRows(filtered, sortKey, sortDir)
  }, [allRows, filter, sortKey, sortDir])

  const toggleSort = useCallback(
    (key: SortKey) => {
      if (sortKey === key) {
        setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'))
      } else {
        setSortKey(key)
        setSortDir(key === 'skill' || key === 'status' ? 'asc' : 'desc')
      }
    },
    [sortKey],
  )

  const sortHeader = (key: SortKey, labelKey: CatalogKey, align: 'left' | 'right' = 'right') => {
    const active = sortKey === key
    const ariaSort = active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'
    const justify = align === 'left' ? 'justify-start text-left' : 'justify-end text-right'
    return (
      <th scope="col" aria-sort={ariaSort} className={`px-2 py-1.5 font-medium ${align === 'left' ? 'text-left' : 'text-right'}`}>
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className={`inline-flex w-full cursor-pointer items-center gap-1 font-medium text-ink hover:text-ph ${justify}`}
        >
          <span>{__t(labelKey)}</span>
          <span aria-hidden="true" className="font-mono">
            {active ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
          </span>
        </button>
      </th>
    )
  }

  const banner = (
    <div className="tube phosphor">
      <div className="tube-content flex flex-col gap-4 p-5 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-2">
            <ListChecks className="h-4 w-4 shrink-0" aria-hidden="true" />
            <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('skills.title')}</h2>
          </div>
          <p className="text-body text-ink">{__t('skills.subtitle')}</p>
          <p className="font-mono text-micro tabular-nums text-ink">
            {lastReadAt
              ? __t('skills.lastRead', { when: formatTimestamp(lastReadAt) })
              : loading
                ? __t('skills.loading')
                : __t('skills.noData')}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <a
            href="https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/skills.md"
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${__t('skills.docs')} — ${__t('a11y.externalNewTab')}`}
            className="inline-flex min-h-8 items-center gap-1.5 border-2 border-line px-3 py-1.5 text-body text-ink hover:bg-raised"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{__t('skills.docs')}</span>
          </a>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 border-2 border-ph-faint px-3 py-1.5 text-body text-ph hover:bg-ph/15"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{__t('skills.refresh')}</span>
          </button>
        </div>
      </div>
      <div className="tube-layer tube-scanlines" aria-hidden="true" />
      <div className="tube-layer tube-vignette" aria-hidden="true" />
    </div>
  )

  if (!data) {
    return (
      <div className="space-y-4">
        {banner}
        {error ? (
          <div role="alert" className="border-2 border-danger/70 bg-danger/30 p-3.5 text-body text-ink">
            {__t('skills.loadError')} {error}
          </div>
        ) : (
          <p role="status" className="p-4 text-ph-dim">
            {__t('skills.loading')}
          </p>
        )}
      </div>
    )
  }

  const filterCount = (id: StatusFilter): number | null => {
    if (!counts) return null
    return id === 'all' ? counts.total : counts[id]
  }

  return (
    <div className="space-y-6">
      {banner}

      {data.untracked && data.untracked.length > 0 && (
        <details className="space-y-2 border border-line p-3.5 text-body text-ink">
          <summary className="cursor-pointer font-medium">
            {__t('skills.untracked', { count: formatNumber(data.untracked.length) })}
          </summary>
          <p>{__t('skills.untrackedHint')}</p>
          <ul className="list-inside list-disc break-all font-mono">
            {data.untracked.map(slug => <li key={slug}>{slug}</li>)}
          </ul>
        </details>
      )}

      {report && report.damagedSkillSlugs.length > 0 && (
        <div role="alert" className="space-y-2 border-2 border-warn/60 bg-warn/20 p-3.5 text-body text-ink">
          <p>{__t('skills.damagedRegistry')}</p>
          <ul className="list-inside list-disc break-all font-mono">
            {report.damagedSkillSlugs.map(slug => <li key={slug}>{slug}</li>)}
          </ul>
        </div>
      )}

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void load()}
        />
      )}

      <section aria-labelledby="skills-table-heading" className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h3 id="skills-table-heading" className="text-lead uppercase tracking-wide text-ink">
            {__t('skills.section.registry')}
          </h3>
          <div role="group" aria-label={__t('skills.filter.label')} className="flex flex-wrap gap-1.5">
            {FILTERS.map((item) => {
              const active = filter === item.id
              const count = filterCount(item.id)
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(item.id)}
                  className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 border px-2.5 py-1 font-mono text-micro ${
                    active ? 'border-ph bg-ph/20 text-ink' : 'border-line text-ink hover:bg-raised'
                  }`}
                >
                  <span>{__t(item.labelKey)}</span>
                  {count !== null && <span className="tabular-nums text-muted-ink">{formatNumber(count)}</span>}
                </button>
              )
            })}
          </div>
        </div>
        <p className="text-body text-ink">{__t('skills.sortHint')}</p>

        <div className="rounded-lg border border-line bg-surface p-4">
          {visibleRows === null ? (
            <p className="text-body text-ink">{__t('skills.noData')}</p>
          ) : allRows !== null && allRows.length === 0 ? (
            <ListState
              kind="empty"
              message={__t('r352.empty.none')}
              actionLabel={__t('r352.action.refresh')}
              onAction={() => void load()}
            />
          ) : visibleRows.length === 0 ? (
            <ListState
              kind="empty"
              message={__t('r352.empty.filtered')}
              actionLabel={__t('r352.action.clearFilters')}
              onAction={() => setFilter('all')}
            />
          ) : (
            <div className="w-full" style={{ overflowX: 'auto' }} tabIndex={0} aria-label={__t('skills.section.registry')}>
              <table className="w-full min-w-[58rem] border-collapse text-left text-micro">
                <thead>
                  <tr className="border-b border-line text-muted-ink">
                    <th scope="col" aria-sort={sortKey === 'skill' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'} className="px-2 py-1.5 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort('skill')}
                        className="inline-flex w-full cursor-pointer items-center gap-1 font-medium text-ink hover:text-ph"
                      >
                        <span>{__t('skills.table.skill')}</span>
                        <span aria-hidden="true" className="font-mono">
                          {sortKey === 'skill' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                        </span>
                      </button>
                    </th>
                    {sortHeader('status', 'skills.table.status', 'left')}
                    {sortHeader('successful', 'skills.table.successful')}
                    {sortHeader('successRatePct', 'skills.table.successRate')}
                    {sortHeader('confidenceUpperBoundPct', 'skills.table.upperBound')}
                    {sortHeader('averageCostTokens', 'skills.table.averageCost')}
                    {sortHeader('ageHours', 'skills.table.age')}
                    {sortHeader('missingCount', 'skills.table.missing', 'left')}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row, index) => (
                    <tr key={`${row.slug ?? row.skill ?? 'unknown'}-${index}`} className="border-b border-line align-top">
                      <td className="break-all px-2 py-1.5 font-mono text-ink">
                        {row.skill ?? __t('skills.noData')}
                        {row.version && <span className="ml-2 text-muted-ink">{row.version}</span>}
                        {row.slug && row.slug !== row.skill && (
                          <span className="block break-all text-muted-ink">{row.slug}</span>
                        )}
                        {row.history.length > 0 && (
                          <details className="mt-1 break-normal font-sans">
                            <summary className="cursor-pointer underline">
                              {__t('skills.history.title', { count: formatNumber(row.history.length) })}
                            </summary>
                            <ol className="mt-1 w-56 max-w-full space-y-2">
                              {row.history.map((run, i) => (
                                <li key={i}>
                                  <time className="block text-muted-ink" dateTime={run.at ?? undefined}>
                                    {formatTimestamp(run.at)}
                                  </time>
                                  {run.labels.map(key => __t(key)).join(' · ')}
                                </li>
                              ))}
                            </ol>
                          </details>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        {row.status ? (
                          <span className={`inline-flex items-center whitespace-nowrap border px-1.5 py-0.5 font-mono text-micro ${STATUS_META[row.status].box}`}>
                            {__t(STATUS_META[row.status].labelKey)}
                          </span>
                        ) : (
                          __t('skills.noData')
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.successful === null || row.totalRuns === null
                          ? __t('skills.noData')
                          : __t('skills.runs', {
                              successful: formatNumber(row.successful),
                              total: formatNumber(row.totalRuns),
                            })}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.successRatePct === null ? __t('skills.noData') : `${formatNumber(row.successRatePct)}%`}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.confidenceUpperBoundPct === null
                          ? __t('skills.noData')
                          : `${formatNumber(row.confidenceUpperBoundPct)}%`}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.averageCostTokens === null || row.averageCostLimitTokens === null
                          ? __t('skills.noData')
                          : __t('skills.costValue', {
                              average: formatNumber(row.averageCostTokens),
                              limit: formatNumber(row.averageCostLimitTokens),
                            })}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.ageHours === null ? __t('skills.noData') : __t('skills.ageHours', { hours: formatNumber(row.ageHours) })}
                      </td>
                      <td className="px-2 py-1.5 text-ink">
                        {row.missing === null ? (
                          __t('skills.noData')
                        ) : row.missing.length === 0 ? (
                          __t('skills.missingNone')
                        ) : (
                          <ul className="space-y-0.5">
                            {row.missing.map((item, missingIndex) => (
                              <li key={`${item}-${missingIndex}`} className="break-words">
                                {item}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <Suspense fallback={null}>
        <SkillMarketplacePanel refreshSignal={refreshSignal} />
      </Suspense>

      <Suspense fallback={null}>
        <SkillProvenancePanel refreshSignal={refreshSignal} />
      </Suspense>
    </div>
  )
}
