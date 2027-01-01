import { useCallback, useEffect, useState } from 'react'

import { ApiRequestError, apiRequest, formatTimestamp } from '../lib/api'
import { __t, formatNumber, plural, type CatalogKey } from '../lib/i18n'

type PeriodKey = '24h' | '7d' | '30d' | 'all'

interface ContextPackSectionInfo {
  id: 'handovers' | 'prompts' | 'traces'
  priority: number
  candidates: number
  included: number
  clipped: number
  tokens: number
  minTokens?: number
  budgetTokens?: number
  budgetSharePct?: number
  demand?: number
}

interface ContextPackBudgetRow {
  id: 'handovers' | 'prompts' | 'traces'
  priority: number
  candidates: number
  included: number
  clipped: number
  allocatedTokens: number
  usedTokens: number
  returnedTokens: number
  budgetSharePct: number
  demand: number
}

interface ContextPackSettlement {
  limitTokens: number
  rows: ContextPackBudgetRow[]
  total: {
    allocatedTokens: number
    sourceAllocatedTokens: number
    headerTokens: number
    unallocatedTokens: number
    usedTokens: number
    returnedTokens: number
  }
}

interface ContextPackClippedItem {
  section: 'handovers' | 'prompts' | 'traces'
  id: string
  title: string
  reason: 'budget' | 'trimmed-to-fit'
  originalTokens: number
  includedTokens: number
  droppedTokens: number
}

interface ContextPackPreview {
  hash: string
  bytes: number
  chars: number
  usedTokens: number
  limitTokens: number
  remainingTokens: number
  utilizationPct: number
  package: string
  sections: ContextPackSectionInfo[]
  clippedSections: number
  clippedItems: number
  clipped: ContextPackClippedItem[]
  projectId: string | null
  period: PeriodKey
  query: string
  sourceCounts: { handovers: number; prompts: number; traces: number }
  allocation?: { headerTokens: number; sectionBudgetTokens: number }
}

interface ContextPackRow extends ContextPackPreview {
  id: string
  createdAt: string
  limitSource: 'default' | 'project' | 'key' | 'request'
  keyId: string | null
  actor: string
  source: string
}

interface ContextPackLimits {
  defaultLimit: number
  keys: Record<string, number>
  projects: Record<string, number>
  activeLimit?: number
  activeLimitSource?: 'default' | 'project' | 'key' | 'request'
}

interface ContextPackAuditRow {
  id: string
  at: string
  actor: string
  action: string
  target: string
  after?: {
    hash?: string
    usedTokens?: number
    limitTokens?: number
    clippedItems?: number
    clippedSections?: number
  } | null
}

interface ContextPacksResponse {
  ok: boolean
  preview: ContextPackPreview
  settlement?: ContextPackSettlement
  packs: ContextPackRow[]
  limits: ContextPackLimits
  projects: string[]
  periods: PeriodKey[]
  audit: ContextPackAuditRow[]
}

const PERIODS: PeriodKey[] = ['24h', '7d', '30d', 'all']

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, value))
}

function limitSourceKey(source: string | undefined): CatalogKey {
  if (source === 'project') return 'r592.pack.limitSource.project'
  if (source === 'key') return 'r592.pack.limitSource.key'
  if (source === 'request') return 'r592.pack.limitSource.request'
  return 'r592.pack.limitSource.default'
}

function sectionLabel(id: string): string {
  if (id === 'handovers') return __t('r592.pack.section.handovers')
  if (id === 'prompts') return __t('r592.pack.section.prompts')
  return __t('r592.pack.section.traces')
}

function reasonLabel(reason: string): string {
  return reason === 'trimmed-to-fit' ? __t('r592.pack.reason.trimmed-to-fit') : __t('r592.pack.reason.budget')
}

function fallbackSettlement(preview: ContextPackPreview): ContextPackSettlement {
  const rows: ContextPackBudgetRow[] = preview.sections.map((section) => {
    const allocatedTokens = Math.max(0, Math.round(section.budgetTokens ?? 0))
    const usedTokens = Math.max(0, Math.round(section.tokens))
    return {
      id: section.id,
      priority: section.priority,
      candidates: section.candidates,
      included: section.included,
      clipped: section.clipped,
      allocatedTokens,
      usedTokens,
      returnedTokens: Math.max(0, allocatedTokens - usedTokens),
      budgetSharePct: section.budgetSharePct ?? 0,
      demand: section.demand ?? 0,
    }
  })
  const sourceAllocatedTokens = rows.reduce((sum, row) => sum + row.allocatedTokens, 0)
  const headerTokens = Math.max(0, Math.round(preview.allocation?.headerTokens ?? 0))
  const limitTokens = Math.max(0, Math.round(preview.limitTokens))
  return {
    limitTokens,
    rows,
    total: {
      allocatedTokens: limitTokens,
      sourceAllocatedTokens,
      headerTokens,
      unallocatedTokens: Math.max(0, limitTokens - headerTokens - sourceAllocatedTokens),
      usedTokens: Math.max(0, Math.round(preview.usedTokens)),
      returnedTokens: Math.max(0, Math.round(preview.remainingTokens)),
    },
  }
}

export default function ContextPackPanel() {
  const [period, setPeriod] = useState<PeriodKey>('all')
  const [project, setProject] = useState('all')
  const [queryInput, setQueryInput] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [data, setData] = useState<ContextPacksResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [forbidden, setForbidden] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [building, setBuilding] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ period })
      if (project !== 'all') params.set('project', project)
      if (appliedQuery.trim()) params.set('query', appliedQuery.trim())
      const result = await apiRequest<ContextPacksResponse>(`/api/context-packs?${params.toString()}`)
      setData(result)
      setForbidden(false)
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 403) {
        setForbidden(true)
        setData(null)
      } else {
        setError(err instanceof Error ? err.message : String(err))
      }
    } finally {
      setLoading(false)
    }
  }, [period, project, appliedQuery])

  useEffect(() => {
    void load()
  }, [load])

  async function buildPack(): Promise<void> {
    setBuilding(true)
    setNotice(null)
    setError(null)
    try {
      await apiRequest<{ ok: boolean }>('/api/context-packs/build', {
        method: 'POST',
        body: JSON.stringify({
          period,
          projectId: project === 'all' ? null : project,
          query: queryInput.trim(),
        }),
      })
      setAppliedQuery(queryInput.trim())
      setNotice(__t('r592.pack.buildDone'))
      await load()
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 403) {
        setForbidden(true)
        setData(null)
      } else {
        setError(`${__t('r592.pack.buildError')}: ${err instanceof Error ? err.message : String(err)}`)
      }
    } finally {
      setBuilding(false)
    }
  }

  if (forbidden) return null

  const preview = data?.preview ?? null
  const settlement = preview ? (data?.settlement ?? fallbackSettlement(preview)) : null
  const limits = data?.limits
  const projects = data?.projects ?? []
  const auditRows = (data?.audit ?? []).slice(0, 6)
  const activeLimitSource = limits?.activeLimitSource ?? 'default'
  const keyLimitCount = Object.keys(limits?.keys ?? {}).length
  const projectLimitCount = Object.keys(limits?.projects ?? {}).length
  const projectOptions = [...new Set([...(project !== 'all' ? [project] : []), ...projects])]

  return (
    <section
      data-r592-context-pack
      aria-labelledby="costs-context-pack-heading"
      className="space-y-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="space-y-1">
          <h3 id="costs-context-pack-heading" className="text-lead uppercase tracking-wide text-ink">
            {__t('r592.pack.title')}
          </h3>
          <p className="text-body text-ink">{__t('r592.pack.subtitle')}</p>
        </div>
        <span data-r592-count className="font-mono text-micro text-muted-ink">
          {plural('r592.pack.count', data?.packs.length ?? 0)}
        </span>
      </div>

      <div className="rounded-lg border border-line bg-surface p-4 font-mono text-xs text-ink space-y-4" data-r592-panel>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-muted-ink">
            {__t('r592.pack.periodLabel')}
            <select
              data-r592-period
              value={period}
              onChange={(event) => setPeriod(event.target.value as PeriodKey)}
              className="rounded border border-line bg-raised px-2 py-1 font-mono text-xs text-ink"
            >
              {PERIODS.map((value) => (
                <option key={value} value={value}>
                  {__t(`r592.pack.period.${value}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-muted-ink">
            {__t('r592.pack.projectLabel')}
            <select
              data-r592-project
              value={project}
              onChange={(event) => setProject(event.target.value)}
              className="rounded border border-line bg-raised px-2 py-1 font-mono text-xs text-ink"
            >
              <option value="all">{__t('r592.pack.projectAll')}</option>
              {projectOptions.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-[11px] uppercase tracking-wide text-muted-ink">
            {__t('r592.pack.queryLabel')}
            <input
              data-r592-query
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              placeholder={__t('r592.pack.queryPlaceholder')}
              className="rounded border border-line bg-raised px-2 py-1 font-mono text-xs text-ink"
            />
          </label>
          <button
            type="button"
            data-r592-apply
            onClick={() => setAppliedQuery(queryInput.trim())}
            className="rounded border border-line bg-raised px-3 py-1 font-mono text-xs uppercase tracking-wide text-ink hover:border-accent"
          >
            {__t('r592.pack.apply')}
          </button>
          <button
            type="button"
            data-r592-refresh
            onClick={() => void load()}
            disabled={loading}
            className="rounded border border-line bg-raised px-3 py-1 font-mono text-xs uppercase tracking-wide text-ink hover:border-accent disabled:opacity-50"
          >
            {loading ? __t('r592.pack.loading') : __t('r592.pack.refresh')}
          </button>
          <button
            type="button"
            data-r592-build
            onClick={() => void buildPack()}
            disabled={building}
            className="rounded border border-accent/70 bg-accent/15 px-3 py-1 font-mono text-xs uppercase tracking-wide text-ink hover:bg-accent/25 disabled:opacity-50"
          >
            {building ? __t('r592.pack.building') : __t('r592.pack.build')}
          </button>
        </div>

        {error && (
          <p role="alert" data-r592-error className="text-danger">
            {error}
          </p>
        )}
        {notice && (
          <p data-r592-notice className="text-ok">
            {notice}
          </p>
        )}
        {loading && !data && <p className="text-muted-ink">{__t('r592.pack.loading')}</p>}

        {preview && (
          <>
            <div className="space-y-2 border-t border-line pt-3" data-r592-meter>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-[11px] uppercase tracking-wide text-muted-ink">
                  {__t('r592.pack.tokenMeter')}
                </span>
                <span className="text-[11px] tabular-nums text-ink">
                  {__t('r592.pack.tokensUsed', {
                    used: formatNumber(preview.usedTokens),
                    limit: formatNumber(preview.limitTokens),
                  })}{' '}
                  · {formatNumber(preview.utilizationPct)}%
                </span>
              </div>
              <div
                data-r592-used-tokens={preview.usedTokens}
                data-r592-limit-tokens={preview.limitTokens}
                className="h-2 w-full overflow-hidden rounded border border-line bg-raised"
                role="meter"
                aria-valuemin={0}
                aria-valuemax={preview.limitTokens}
                aria-valuenow={preview.usedTokens}
                aria-label={__t('r592.pack.tokenMeter')}
              >
                <div
                  className="h-full bg-ph"
                  style={{ width: `${clampPct(preview.utilizationPct)}%` }}
                />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-ink">
                <span data-r592-remaining>
                  {__t('r592.pack.remaining', { remaining: formatNumber(preview.remainingTokens) })}
                </span>
                <span>
                  {__t('r592.pack.hash')}:{' '}
                  <span data-r592-hash title={preview.hash} className="text-ink">
                    {preview.hash.slice(0, 16)}
                  </span>
                </span>
                <span data-r592-size>
                  {__t('r592.pack.size')}:{' '}
                  {__t('r592.pack.sizeValue', {
                    bytes: formatNumber(preview.bytes),
                    chars: formatNumber(preview.chars),
                  })}
                </span>
                <span data-r592-limit-source>
                  {__t('r592.pack.limitSummary', {
                    limit: formatNumber(limits?.activeLimit ?? preview.limitTokens),
                    source: __t(limitSourceKey(activeLimitSource)),
                  })}
                </span>
              </div>
            </div>

            <div className="space-y-1.5 border-t border-line pt-3" data-r592-sections>
              <p className="text-[11px] uppercase tracking-wide text-muted-ink">
                {__t('r592.pack.sectionsTitle')}
              </p>
              <div className="grid gap-2 sm:grid-cols-3">
                {preview.sections.map((section) => (
                  <div
                    key={section.id}
                    data-r592-section={section.id}
                    className="rounded border border-line bg-raised/40 p-2 space-y-1"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold text-ink">{sectionLabel(section.id)}</span>
                      <span className="text-[10px] text-muted-ink">#{section.priority}</span>
                    </div>
                    <p className="text-[11px] text-muted-ink">
                      {__t('r592.pack.sectionLine', {
                        included: formatNumber(section.included),
                        candidates: formatNumber(section.candidates),
                        clipped: formatNumber(section.clipped),
                      })}
                    </p>
                    <p className="text-[11px] tabular-nums text-ink">
                      {__t('r592.pack.tokensSuffix')}: {formatNumber(section.tokens)}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {settlement && (
              <div
                className="space-y-1.5 border-t border-line pt-3"
                data-r600-settlement
                data-r600-settlement-limit={settlement.total.allocatedTokens}
              >
                <p className="text-[11px] uppercase tracking-wide text-muted-ink">
                  {__t('r592.pack.settlementTitle')}
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[11px] tabular-nums text-ink">
                    <thead className="text-muted-ink">
                      <tr>
                        <th scope="col" className="border-b border-line py-1 pr-2 font-normal uppercase tracking-wide">
                          {__t('r592.pack.colSource')}
                        </th>
                        <th scope="col" className="border-b border-line py-1 pr-2 text-right font-normal uppercase tracking-wide">
                          {__t('r592.pack.colAllocated')}
                        </th>
                        <th scope="col" className="border-b border-line py-1 pr-2 text-right font-normal uppercase tracking-wide">
                          {__t('r592.pack.colUsed')}
                        </th>
                        <th scope="col" className="border-b border-line py-1 text-right font-normal uppercase tracking-wide">
                          {__t('r592.pack.colReturned')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {settlement.rows.map((row) => (
                        <tr
                          key={row.id}
                          data-r600-settlement-row={row.id}
                          data-r600-allocated={row.allocatedTokens}
                          data-r600-used={row.usedTokens}
                          data-r600-returned={row.returnedTokens}
                        >
                          <th scope="row" className="border-b border-line py-1 pr-2 font-normal text-ink">
                            {sectionLabel(row.id)}
                          </th>
                          <td className="border-b border-line py-1 pr-2 text-right">{formatNumber(row.allocatedTokens)}</td>
                          <td className="border-b border-line py-1 pr-2 text-right">{formatNumber(row.usedTokens)}</td>
                          <td className="border-b border-line py-1 text-right">{formatNumber(row.returnedTokens)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr
                        data-r600-settlement-total
                        data-r600-allocated={settlement.total.allocatedTokens}
                        data-r600-used={settlement.total.usedTokens}
                        data-r600-returned={settlement.total.returnedTokens}
                        className="font-semibold"
                      >
                        <th scope="row" className="py-1 pr-2 font-semibold text-ink">
                          {__t('r592.pack.settlementTotal')}
                        </th>
                        <td className="py-1 pr-2 text-right">{formatNumber(settlement.total.allocatedTokens)}</td>
                        <td className="py-1 pr-2 text-right">{formatNumber(settlement.total.usedTokens)}</td>
                        <td className="py-1 text-right">{formatNumber(settlement.total.returnedTokens)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <p className="text-[11px] text-muted-ink" data-r600-settlement-note>
                  {__t('r592.pack.settlementNote', {
                    sources: formatNumber(settlement.total.sourceAllocatedTokens),
                    header: formatNumber(settlement.total.headerTokens),
                    limit: formatNumber(settlement.total.allocatedTokens),
                  })}
                </p>
                {settlement.total.unallocatedTokens > 0 && (
                  <p className="text-[11px] text-muted-ink" data-r600-settlement-unallocated>
                    {__t('r592.pack.settlementUnallocated', {
                      tokens: formatNumber(settlement.total.unallocatedTokens),
                    })}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1.5 border-t border-line pt-3" data-r592-clipped>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-[11px] uppercase tracking-wide text-muted-ink">
                  {__t('r592.pack.clippedTitle')}
                </p>
                <span data-r592-clipped-count className="text-[11px] tabular-nums text-muted-ink">
                  {plural('r592.pack.clipped', preview.clippedItems)} ·{' '}
                  {plural('r592.pack.sectionsClipped', preview.clippedSections)}
                </span>
              </div>
              {preview.clipped.length === 0 ? (
                <p className="text-[11px] text-muted-ink" data-r592-clipped-empty>
                  {__t('r592.pack.clippedEmpty')}
                </p>
              ) : (
                <ul className="space-y-1">
                  {preview.clipped.slice(0, 12).map((item, index) => (
                    <li
                      key={`${item.section}-${item.id}-${index}`}
                      data-r592-clipped-item
                      data-r592-reason={item.reason}
                      className="rounded border border-warn/40 bg-warn/10 px-2 py-1 text-[11px] text-ink"
                    >
                      {__t('r592.pack.clippedLine', {
                        section: sectionLabel(item.section),
                        id: item.id,
                        reason: reasonLabel(item.reason),
                        dropped: formatNumber(item.droppedTokens),
                      })}
                    </li>
                  ))}
                  {preview.clipped.length > 12 && (
                    <li className="text-[11px] text-muted-ink">
                      +{formatNumber(preview.clipped.length - 12)}
                    </li>
                  )}
                </ul>
              )}
            </div>

            <div className="space-y-1.5 border-t border-line pt-3">
              <p className="text-[11px] uppercase tracking-wide text-muted-ink">
                {__t('r592.pack.packageTitle')}
              </p>
              <pre
                data-r592-package
                className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded border border-line bg-raised/50 p-3 font-mono text-[11px] leading-relaxed text-ink"
              >
                {preview.package || __t('r592.pack.packageEmpty')}
              </pre>
            </div>
          </>
        )}

        {limits && (
          <div className="space-y-1 border-t border-line pt-3 text-[11px] text-muted-ink" data-r592-limits>
            <p className="uppercase tracking-wide">{__t('r592.pack.limitsTitle')}</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <span>{__t('r592.pack.limitsDefault', { limit: formatNumber(limits.defaultLimit) })}</span>
              <span data-r592-limit-keys>{plural('r592.pack.limitsKeys', keyLimitCount)}</span>
              <span data-r592-limit-projects>{plural('r592.pack.limitsProjects', projectLimitCount)}</span>
            </div>
          </div>
        )}

        <div className="space-y-1 border-t border-line pt-3 text-[11px] text-muted-ink" data-r592-audit>
          <p className="uppercase tracking-wide">{__t('r592.pack.auditTitle')}</p>
          {auditRows.length === 0 ? (
            <p>{__t('r592.pack.auditEmpty')}</p>
          ) : (
            <ul className="space-y-1">
              {auditRows.map((row) => (
                <li key={row.id} data-r592-audit-row className="break-words">
                  {__t('r592.pack.auditLine', {
                    actor: row.actor,
                    at: formatTimestamp(row.at),
                    hash: String(row.after?.hash ?? '').slice(0, 12),
                    used: formatNumber(row.after?.usedTokens ?? 0),
                    limit: formatNumber(row.after?.limitTokens ?? 0),
                    clipped: formatNumber(row.after?.clippedItems ?? 0),
                  })}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}
