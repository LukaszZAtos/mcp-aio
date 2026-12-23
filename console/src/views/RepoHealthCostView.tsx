import { Activity, Coins, HeartPulse, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ListState, safeErrorMessage } from '../components/ListState'
import { apiRequest, formatTimestamp } from '../lib/api'
import { __t, formatNumber, type CatalogKey } from '../lib/i18n'

interface RepoHealthCostViewProps {
  refreshSignal: number
}

type ActionKey = 'dead_code' | 'duplication' | 'cycles' | 'complexity'

interface CostProfileRow {
  id: string
  tools: number
  pages: number | null
  jsonChars: number | null
  estimatedTokens: number
  descriptionChars: number | null
}

interface CostResponse {
  available: boolean
  reason: 'report-missing' | 'report-invalid' | null
  generatedAt: string | null
  source: string | null
  tokenEstimate: string | null
  currentProfile: string | null
  profiles: CostProfileRow[]
}

interface ActionCount {
  count: number | null
  truncated: boolean
  available: boolean
}

interface CommitInfo {
  hash: string
  shortHash: string
  date: string
  subject: string
}

type HealthReason =
  | 'not-a-git-repo'
  | 'invalid-changed-since'
  | 'changed-since-failed'
  | 'scan-failed'

type CommitReason = 'not-a-git-repo' | 'no-commits' | 'git-failed'

interface HealthResponse {
  available: boolean
  reason: HealthReason | null
  commit: CommitInfo | null
  commitReason: CommitReason | null
  generatedAt: string
  changedSince: string | null
  filesScanned: number | null
  changedFilesCount: number | null
  complexityThreshold: number | null
  actions: Record<ActionKey, ActionCount>
  truncated: boolean
  warnings: string[]
}

const DEFAULT_REF = 'HEAD~1'

const ACTION_ORDER: ActionKey[] = ['dead_code', 'duplication', 'cycles', 'complexity']

const ACTION_LABEL_KEYS: Record<ActionKey, CatalogKey> = {
  dead_code: 'healthCost.action.dead_code',
  duplication: 'healthCost.action.duplication',
  cycles: 'healthCost.action.cycles',
  complexity: 'healthCost.action.complexity',
}

const SUMMARY_COUNT_KEYS: Record<ActionKey, CatalogKey> = {
  dead_code: 'healthCost.summary.deadCode',
  duplication: 'healthCost.summary.duplication',
  cycles: 'healthCost.summary.cycles',
  complexity: 'healthCost.summary.complexity',
}

function costReasonText(reason: CostResponse['reason']): string {
  if (reason === 'report-missing') return __t('healthCost.cost.reason.missing')
  if (reason === 'report-invalid') return __t('healthCost.cost.reason.invalid')
  return __t('healthCost.reason.unknown')
}

function healthReasonText(reason: HealthReason | null, ref: string): string {
  if (reason === 'not-a-git-repo') return __t('healthCost.reason.notGit')
  if (reason === 'invalid-changed-since') return __t('healthCost.reason.invalidRef')
  if (reason === 'changed-since-failed') return __t('healthCost.reason.changedFailed', { ref: ref || DEFAULT_REF })
  if (reason === 'scan-failed') return __t('healthCost.reason.scanFailed')
  return __t('healthCost.reason.unknown')
}

function commitReasonText(reason: CommitReason | null): string {
  if (reason === 'not-a-git-repo') return __t('healthCost.commit.reason.notGit')
  if (reason === 'no-commits') return __t('healthCost.commit.reason.noCommits')
  return __t('healthCost.commit.reason.failed')
}

function countText(action: ActionCount | undefined): string {
  if (!action || !action.available || action.count === null) return '—'
  return `${formatNumber(action.count)}${action.truncated ? '+' : ''}`
}

function LoadingPanel({ label }: { label: string }) {
  return (
    <div
      data-testid="health-cost-loading"
      role="status"
      aria-busy="true"
      className="flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-3 text-body text-muted-ink"
    >
      <RefreshCw className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

function Separator() {
  return (
    <span aria-hidden="true" className="text-muted-ink">
      ·
    </span>
  )
}

export function RepoHealthCostView({ refreshSignal }: RepoHealthCostViewProps) {
  const [cost, setCost] = useState<CostResponse | null>(null)
  const [costLoading, setCostLoading] = useState(true)
  const [costError, setCostError] = useState<string | null>(null)

  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [healthLoading, setHealthLoading] = useState(true)
  const [healthError, setHealthError] = useState<string | null>(null)

  const [changedOnly, setChangedOnly] = useState(false)
  const [refInput, setRefInput] = useState(DEFAULT_REF)
  const [activeRef, setActiveRef] = useState(DEFAULT_REF)

  const costRequestRef = useRef(0)
  const healthRequestRef = useRef(0)

  const loadCost = useCallback(async () => {
    const requestId = costRequestRef.current + 1
    costRequestRef.current = requestId
    setCostLoading(true)
    setCostError(null)
    try {
      const data = await apiRequest<CostResponse>('/api/health-cost/profiles')
      if (costRequestRef.current !== requestId) return
      setCost(data)
    } catch (error) {
      if (costRequestRef.current !== requestId) return
      setCost(null)
      setCostError(safeErrorMessage(error, __t('healthCost.cost.error')))
    } finally {
      if (costRequestRef.current === requestId) setCostLoading(false)
    }
  }, [])

  const appliedRef = changedOnly ? activeRef || DEFAULT_REF : null

  const loadHealth = useCallback(async () => {
    const requestId = healthRequestRef.current + 1
    healthRequestRef.current = requestId
    setHealthLoading(true)
    setHealthError(null)
    try {
      const query = appliedRef ? `?changedSince=${encodeURIComponent(appliedRef)}` : ''
      const data = await apiRequest<HealthResponse>(`/api/health-cost/code${query}`)
      if (healthRequestRef.current !== requestId) return
      setHealth(data)
    } catch (error) {
      if (healthRequestRef.current !== requestId) return
      setHealth(null)
      setHealthError(safeErrorMessage(error, __t('healthCost.health.error')))
    } finally {
      if (healthRequestRef.current === requestId) setHealthLoading(false)
    }
  }, [appliedRef])

  useEffect(() => {
    void loadCost()
  }, [loadCost, refreshSignal])

  useEffect(() => {
    void loadHealth()
  }, [loadHealth, refreshSignal])

  const profiles = useMemo(
    () => [...(cost?.profiles ?? [])].sort((a, b) => a.estimatedTokens - b.estimatedTokens),
    [cost],
  )

  const currentRow = useMemo(
    () => profiles.find((row) => row.id === cost?.currentProfile) ?? null,
    [profiles, cost],
  )

  function applyRef() {
    setActiveRef(refInput.trim() || DEFAULT_REF)
  }

  const healthUsable = health !== null && health.available
  const truncated = Boolean(
    health?.truncated || ACTION_ORDER.some((action) => health?.actions[action]?.truncated),
  )

  const summaryCommit = health?.commit
    ? __t('healthCost.summary.commit', { commit: health.commit.shortHash })
    : healthLoading
      ? __t('healthCost.summary.loading')
      : __t('healthCost.summary.commitUnavailable')

  const summaryProfile = costLoading
    ? __t('healthCost.summary.loading')
    : cost && cost.available && currentRow
      ? __t('healthCost.summary.profile', {
          profile: currentRow.id,
          tools: formatNumber(currentRow.tools),
          tokens: formatNumber(currentRow.estimatedTokens),
        })
      : cost && cost.available
        ? __t('healthCost.summary.noProfile')
        : __t('healthCost.summary.costUnavailable')

  return (
    <div className="space-y-4">
      <div className="tube phosphor">
        <div className="tube-content flex flex-col gap-3 p-5">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Activity className="h-4 w-4 shrink-0" aria-hidden="true" />
              <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('healthCost.title')}</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                void loadCost()
                void loadHealth()
              }}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-sm border border-line bg-surface px-2.5 text-label font-medium text-ink hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {__t('healthCost.refresh')}
            </button>
          </div>
          <p className="text-body text-ink">{__t('healthCost.subtitle')}</p>
          <p
            data-testid="health-cost-summary"
            className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-sm border border-line bg-surface px-3 py-2 font-mono text-label tabular-nums text-ink"
          >
            <span data-testid="summary-commit">{summaryCommit}</span>
            <Separator />
            {healthUsable ? (
              ACTION_ORDER.map((action) => (
                <span key={action} className="inline-flex items-center gap-2">
                  <span>{__t(SUMMARY_COUNT_KEYS[action], { count: countText(health?.actions[action]) })}</span>
                  <Separator />
                </span>
              ))
            ) : (
              <>
                <span>
                  {healthLoading
                    ? __t('healthCost.summary.loading')
                    : __t('healthCost.summary.healthUnavailable')}
                </span>
                <Separator />
              </>
            )}
            <span data-testid="summary-profile">{summaryProfile}</span>
            {healthUsable && (
              <>
                <Separator />
                <span data-testid="summary-scope">
                  {health.changedSince
                    ? __t('healthCost.summary.changed', {
                        files: formatNumber(health.changedFilesCount ?? 0),
                        ref: health.changedSince,
                      })
                    : __t('healthCost.summary.scanned', {
                        files: formatNumber(health.filesScanned ?? 0),
                      })}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
        <section
          aria-labelledby="health-cost-profiles-heading"
          className="min-w-0 border border-line bg-surface p-4"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Coins className="h-4 w-4 shrink-0" aria-hidden="true" />
            <h3 id="health-cost-profiles-heading" className="min-w-0 text-sm font-semibold text-ink">
              {__t('healthCost.cost.title')}
            </h3>
          </div>
          <p className="mt-1 text-xs text-muted-ink">{__t('healthCost.cost.hint')}</p>
          <div className="mt-3">
            {costLoading ? (
              <LoadingPanel label={__t('healthCost.loading')} />
            ) : costError ? (
              <ListState
                kind="error"
                message={costError}
                actionLabel={__t('healthCost.retry')}
                onAction={() => void loadCost()}
              />
            ) : !cost || !cost.available ? (
              <ListState
                kind="empty"
                message={__t('healthCost.cost.unavailable', { reason: costReasonText(cost?.reason ?? null) })}
                actionLabel={__t('healthCost.retry')}
                onAction={() => void loadCost()}
              />
            ) : profiles.length === 0 ? (
              <ListState
                kind="empty"
                message={__t('healthCost.cost.empty')}
                actionLabel={__t('healthCost.retry')}
                onAction={() => void loadCost()}
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-body">
                    <thead>
                      <tr className="border-b border-line text-micro uppercase tracking-wide text-muted-ink">
                        <th scope="col" className="py-1.5 pr-2 font-medium">
                          {__t('healthCost.cost.col.profile')}
                        </th>
                        <th scope="col" className="px-2 py-1.5 text-right font-medium">
                          {__t('healthCost.cost.col.tools')}
                        </th>
                        <th scope="col" className="px-2 py-1.5 text-right font-medium">
                          {__t('healthCost.cost.col.tokens')}
                        </th>
                        <th scope="col" className="hidden py-1.5 pl-2 text-right font-medium sm:table-cell">
                          {__t('healthCost.cost.col.chars')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {profiles.map((row) => {
                        const isCurrent = row.id === cost.currentProfile
                        return (
                          <tr
                            key={row.id}
                            data-testid={`cost-row-${row.id}`}
                            data-current={isCurrent ? 'true' : 'false'}
                            className={`border-b border-line last:border-b-0 ${
                              isCurrent ? 'bg-accent-soft font-semibold text-ink' : 'text-ink'
                            }`}
                          >
                            <th scope="row" className="py-1.5 pr-2 font-mono font-normal">
                              <span className="inline-flex min-w-0 flex-wrap items-center gap-1.5">
                                <span className="font-mono">{row.id}</span>
                                {isCurrent && (
                                  <span className="rounded-sm border border-accent px-1.5 text-micro uppercase tracking-wide text-accent">
                                    {__t('healthCost.cost.current')}
                                  </span>
                                )}
                              </span>
                            </th>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                              {formatNumber(row.tools)}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                              {formatNumber(row.estimatedTokens)}
                            </td>
                            <td className="hidden py-1.5 pl-2 text-right font-mono tabular-nums sm:table-cell">
                              {row.jsonChars === null ? '—' : formatNumber(row.jsonChars)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="mt-3 space-y-1 font-mono text-micro text-muted-ink">
                  <p>
                    {__t('healthCost.cost.source', {
                      when: formatTimestamp(cost.generatedAt),
                      estimate: cost.tokenEstimate ?? '—',
                    })}
                  </p>
                  <p>
                    {cost.currentProfile
                      ? __t('healthCost.cost.currentNote', { profile: cost.currentProfile })
                      : __t('healthCost.cost.noCurrent')}
                  </p>
                </div>
              </>
            )}
          </div>
        </section>

        <section
          aria-labelledby="health-cost-code-heading"
          className="min-w-0 border border-line bg-surface p-4"
        >
          <div className="flex min-w-0 items-center gap-2">
            <HeartPulse className="h-4 w-4 shrink-0" aria-hidden="true" />
            <h3 id="health-cost-code-heading" className="min-w-0 text-sm font-semibold text-ink">
              {__t('healthCost.health.title')}
            </h3>
          </div>
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <label className="inline-flex items-center gap-2 text-label text-ink">
              <input
                type="checkbox"
                data-testid="changed-only-toggle"
                checked={changedOnly}
                onChange={(event) => setChangedOnly(event.target.checked)}
                className="h-4 w-4"
              />
              {__t('healthCost.health.changedOnly')}
            </label>
            <label className="inline-flex min-w-0 items-center gap-1.5 text-label text-muted-ink">
              <span>{__t('healthCost.health.ref')}</span>
              <input
                type="text"
                value={refInput}
                disabled={!changedOnly}
                onChange={(event) => setRefInput(event.target.value)}
                onBlur={applyRef}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    applyRef()
                  }
                }}
                className="w-24 rounded-sm border border-line bg-surface px-2 py-1 font-mono text-label text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-50"
              />
            </label>
          </div>
          <div className="mt-3">
            {healthLoading ? (
              <LoadingPanel label={__t('healthCost.loading')} />
            ) : healthError ? (
              <ListState
                kind="error"
                message={healthError}
                actionLabel={__t('healthCost.retry')}
                onAction={() => void loadHealth()}
              />
            ) : !health || !health.available ? (
              <ListState
                kind="empty"
                message={__t('healthCost.health.unavailable', {
                  reason: healthReasonText(health?.reason ?? null, appliedRef ?? ''),
                })}
                actionLabel={__t('healthCost.retry')}
                onAction={() => void loadHealth()}
              />
            ) : health.filesScanned === 0 ? (
              <ListState
                kind="empty"
                message={__t('healthCost.health.empty')}
                actionLabel={__t('healthCost.retry')}
                onAction={() => void loadHealth()}
              />
            ) : (
              <>
                <p data-testid="health-scope" className="font-mono text-label text-ink">
                  {health.changedSince
                    ? __t('healthCost.health.changedFiles', {
                        files: formatNumber(health.changedFilesCount ?? 0),
                        ref: health.changedSince,
                      })
                    : __t('healthCost.health.allFiles')}
                  <span className="text-muted-ink"> · </span>
                  {__t('healthCost.health.scanned', { files: formatNumber(health.filesScanned ?? 0) })}
                </p>
                <dl className="mt-3 grid grid-cols-2 gap-2">
                  {ACTION_ORDER.map((action) => {
                    const field = health.actions[action]
                    const available = Boolean(field?.available && field.count !== null)
                    return (
                      <div
                        key={action}
                        data-testid={`health-action-${action}`}
                        className="min-w-0 rounded-sm border border-line bg-surface px-3 py-2"
                      >
                        <dt className="text-micro uppercase tracking-wide text-muted-ink">
                          {__t(ACTION_LABEL_KEYS[action])}
                        </dt>
                        <dd className="mt-1 font-mono text-lead tabular-nums text-ink">
                          {available ? (
                            countText(field)
                          ) : (
                            <span className="flex flex-col gap-0.5 text-label">
                              <span>{__t('healthCost.field.unavailable')}</span>
                              <span className="font-sans text-micro text-muted-ink">
                                {__t('healthCost.reason.scanFailed')}
                              </span>
                            </span>
                          )}
                        </dd>
                      </div>
                    )
                  })}
                </dl>
                <div className="mt-3 space-y-1 font-mono text-micro text-muted-ink">
                  <p>
                    {__t('healthCost.health.updated', { when: formatTimestamp(health.generatedAt) })}
                  </p>
                  {health.complexityThreshold !== null && (
                    <p>
                      {__t('healthCost.health.threshold', {
                        threshold: formatNumber(health.complexityThreshold),
                      })}
                    </p>
                  )}
                  {truncated && <p>{__t('healthCost.health.truncated')}</p>}
                  {health.warnings.length > 0 && (
                    <p>{__t('healthCost.health.warnings', { count: formatNumber(health.warnings.length) })}</p>
                  )}
                  {!health.commit && (
                    <p>{__t('healthCost.commit.unavailable', { reason: commitReasonText(health.commitReason) })}</p>
                  )}
                </div>
                {health.warnings.length > 0 && (
                  <p className="mt-1 break-words font-mono text-micro text-muted-ink">{health.warnings[0]}</p>
                )}
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
